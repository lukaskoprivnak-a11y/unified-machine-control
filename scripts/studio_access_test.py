#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# API tests of the roles (link/components/studio_access.py)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# ONLY for a simulated stack whose API server has the studio_access
# component, e.g.:
#
#   SIM_API_DIR=<moonraker with the component> SIM_ADMIN_TIMEOUT=31 \
#       scripts/sim-machine-stack.sh mill start
#   python3 scripts/studio_access_test.py --admin-pin 1234 [--timeout]
#
# It presses the emergency stop of the simulated machine and restarts
# it: never point it at a real machine. When the server has no admin
# yet (setup mode) the test creates one with --admin-pin.
#
# Each check prints one line and the script exits non-zero on failure.
import argparse, json, sys, time, uuid
import urllib.error, urllib.parse, urllib.request

URL = 'http://localhost:7127'
OP_NAME = 'test_operator'
OP_PIN = '5678'
results = []

def call(method, path, args=None, token=None, body=None, ctype=None):
    """Returns (http status, parsed json or text)."""
    args = dict(args or {})
    if token:
        args['studio_token'] = token
    url = URL + path
    data = None
    headers = {}
    if body is not None:
        data = body
        headers['Content-Type'] = ctype
        if args:
            url += '?' + urllib.parse.urlencode(args)
    elif method == 'POST':
        data = json.dumps(args).encode()
        headers['Content-Type'] = 'application/json'
    elif args:
        url += '?' + urllib.parse.urlencode(args)
    req = urllib.request.Request(url, data=data, method=method,
                                 headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            code, raw = r.status, r.read()
    except urllib.error.HTTPError as e:
        code, raw = e.code, e.read()
    try:
        return code, json.loads(raw)
    except ValueError:
        return code, raw.decode(errors='replace')

def check(name, ok, detail=''):
    results.append(ok)
    print('%s %s %s' % ('OK  ' if ok else 'FAIL', name, detail))

def login(pin):
    code, r = call('POST', '/server/studio_access/login', {'pin': pin})
    return r['result']['token'] if code == 200 else None

def gcode(script, token=None):
    return call('POST', '/printer/gcode/script', {'script': script},
                token)[0]

def upload(root, name, text, token=None):
    bnd = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="root"\r\n\r\n'
            '%s\r\n--%s\r\nContent-Disposition: form-data; name="file"; '
            'filename="%s"\r\nContent-Type: text/plain\r\n\r\n%s\r\n'
            '--%s--\r\n' % (bnd, root, bnd, name, text, bnd)).encode()
    return call('POST', '/server/files/upload', None, token, body,
                'multipart/form-data; boundary=' + bnd)[0]

def wait_ready(limit=30.):
    end = time.time() + limit
    while time.time() < end:
        code, r = call('GET', '/printer/info')
        if code == 200 and r['result']['state'] == 'ready':
            return True
        time.sleep(1.)
    return False

# Move, torch and work zero: a login on the server
MOVES = ('G28', 'G0 X10', 'G1 X10 F600', 'G92 X0', 'G10 L20 P1 X0',
         'M3 S1000', 'M106 S255', 'TOUCH_OFF', 'G38.2 Z-5 F100',
         'CNC_JOG X=1 SPEED=10', 'CNC_RESUME', 'RESUME', 'TORCH_TEST',
         'SET_PIN PIN=x VALUE=1', 'M112\nG0 X10', 'CNC_HOLD\nG0 X10',
         'M112 G0 X10')

def raw_ways(admin):
    """Websocket and core socket; None without tornado."""
    try:
        from tornado import httpclient, ioloop, websocket
    except ImportError:
        return None
    base = URL.replace('http', 'ws', 1)
    async def ask(ws, method, params, end=''):
        msg = {'id': 77, 'method': method, 'params': params}
        if not end:
            msg['jsonrpc'] = '2.0'
        await ws.write_message(json.dumps(msg) + end)
        stop = time.time() + 10.
        while time.time() < stop:
            r = await ws.read_message()
            if r is None:
                return 'closed'
            r = json.loads(r.strip('\x03'))
            if r.get('id') == 77:
                e = r.get('error')
                return (e.get('code') or e.get('message')) if e else 'ok'
        return 'no answer'
    async def run():
        res = {}
        ws = await websocket.websocket_connect(base + '/websocket')
        for g in MOVES:
            res['ws ' + g] = await ask(ws, 'printer.gcode.script',
                                       {'script': g})
        for m, par in (('printer.print.start', {'filename': 'a.nc'}),
                       ('printer.print.resume', {}),
                       ('printer.cnc.jog_step', {'axis': 'X'}),
                       ('printer.cnc.resume', {}),
                       ('machine.reboot', {}), ('machine.shutdown', {})):
            res['ws ' + m] = await ask(ws, m, par)
        ok = await ask(ws, 'printer.objects.query',
                       {'objects': {'toolhead': None}})
        ws.close()
        try:
            ks = await websocket.websocket_connect(base + '/klippysocket')
            res['klippysocket'] = await ask(
                ks, 'gcode/script', {'script': 'G0 X10'}, '\x03')
            ks.close()
        except httpclient.HTTPError as e:
            res['klippysocket'] = e.code
        return res, ok
    return ioloop.IOLoop.current().run_sync(run)

def login_checks(op, adm):
    for g in MOVES:
        code = gcode(g)
        check('anon_no_gcode', code == 403, '%r %s' % (g, code))
    for path, args in (('/printer/print/start', {'filename': 'a.nc'}),
                       ('/printer/print/resume', {}),
                       ('/printer/cnc/resume', {}),
                       ('/printer/cnc/jog_start', {'axis': 'X'}),
                       ('/printer/cnc/jog_step', {'axis': 'X'}),
                       ('/printer/cnc/probe_check', {})):
        for m in ('GET', 'POST'):
            code = call(m, path, args)[0]
            check('anon_no_call', code in (403, 405),
                  '%s %s %s' % (m, path, code))
    check('anon_no_program_upload',
          upload('gcodes', 'access_test.nc', 'G0 X1\n') == 403)
    for g in ('CNC_HOLD', 'CNC_STOP', 'PAUSE'):
        code = gcode(g)
        check('anon_may_stop', code != 403, '%s %s' % (g, code))
    for path in ('/printer/print/pause', '/printer/print/cancel',
                 '/printer/cnc/hold', '/printer/cnc/stop',
                 '/printer/cnc/jog_stop'):
        code = call('POST', path)[0]
        check('anon_may_stop', code != 403, '%s %s' % (path, code))
    check('anon_may_watch', call(
        'GET', '/printer/objects/query', {'toolhead': ''})[0] == 200)
    raw = raw_ways(adm)
    if raw is None:
        print('SKIP websocket (no tornado)')
        return
    res, ok = raw
    for k, v in res.items():
        check('anon_no_' + k.split()[0], v == 403, '%r %s' % (k, v))
    check('ws_may_watch', ok == 'ok', str(ok))

def job_checks(op):
    """A program of the simulated plasma table (--job): stopping it needs
    no login, a logout does not stop it."""
    def state():
        r = call('GET', '/printer/objects/query',
                 {'print_stats': '', 'cnc_motion': ''})[1]['result']
        return (r['status']['print_stats']['state'],
                r['status']['cnc_motion']['state'])
    def start(tok):
        gcode('G28', tok)
        gcode('G90\nG0 X100 Y100 Z20 F9000\nM400', tok)
        up = upload('gcodes', 'access_job.gcode', '\n'.join(
            'G1 X%d F1500' % (x,) for x in (400, 100) * 4) + '\n', tok)
        code = call('POST', '/printer/print/start',
                    {'filename': 'access_job.gcode'}, tok)[0]
        time.sleep(3.)
        return up == 201 and code == 200 and state()[0] == 'printing'
    tok = login(OP_PIN)
    check('job_runs', start(tok), str(state()))
    code = call('POST', '/server/studio_access/logout', {}, tok)[0]
    time.sleep(1.)
    check('job_goes_on_after_logout', code == 200
          and state() == ('printing', 'run'), str(state()))
    check('job_anon_no_power', call(
        'POST', '/server/studio_power/action', {'action': 'shutdown'})[0]
          == 403)
    check('job_op_no_power', call(
        'POST', '/server/studio_power/action', {'action': 'shutdown'},
        op)[0] == 409)
    code = call('POST', '/printer/cnc/hold')[0]
    time.sleep(1.5)
    check('job_anon_pause', code == 200 and state()[1] == 'held',
          str(state()))
    check('job_anon_no_resume', call('POST', '/printer/cnc/resume')[0]
          == 403 and gcode('CNC_RESUME') == 403)
    check('job_op_resume', gcode('CNC_RESUME', op) == 200)
    time.sleep(1.)
    code = call('POST', '/printer/cnc/stop')[0]
    time.sleep(3.)
    check('job_anon_stop', code == 200 and state()[0] != 'printing',
          str(state()))
    check('job_again', start(op))
    code = call('POST', '/printer/emergency_stop')[0]
    time.sleep(1.)
    check('job_anon_estop', code == 200 and call(
        'GET', '/printer/info')[1]['result']['state'] == 'shutdown')
    call('POST', '/printer/firmware_restart')
    check('job_ready_again', wait_ready())
    call('DELETE', '/server/files/gcodes/access_job.gcode', {}, op)

def main():
    global URL
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default=URL)
    ap.add_argument('--admin-pin', default='1234')
    ap.add_argument('--timeout', action='store_true',
                    help='also wait for the admin inactivity logout')
    ap.add_argument('--job', action='store_true',
                    help='run programs on the simulated plasma table')
    a = ap.parse_args()
    URL = a.url.rstrip('/')

    code, st = call('GET', '/server/studio_access/status')
    check('status_open', code == 200, str(st)[:80])
    if code != 200:
        return 1
    st = st['result']
    if st['setup_mode']:
        code, _ = call('POST', '/server/studio_access/users',
                       {'name': 'admin', 'role': 'admin',
                        'pin': a.admin_pin})
        check('setup_first_admin', code == 200)
    check('wrong_pin_refused', login('0000') is None)
    adm = login(a.admin_pin)
    check('admin_login', adm is not None)
    if adm is None:
        return 1
    code, _ = call('POST', '/server/studio_access/users',
                   {'name': OP_NAME, 'role': 'operator', 'pin': OP_PIN}, adm)
    check('admin_creates_operator', code == 200)
    op = login(OP_PIN)
    check('operator_login', op is not None)
    code, r = call('GET', '/server/studio_access/status', {}, op)
    check('operator_role', code == 200
          and r['result']['role'] == 'operator')

    # What an operator may not do, also by calling the API directly
    check('op_no_tool_table', gcode('CNC_TOOL_SET T=99 LENGTH=1', op) == 403)
    check('op_no_save_config', gcode('SAVE_CONFIG', op) == 403)
    check('op_no_ui_settings', call(
        'POST', '/server/database/item', {'namespace': 'unimo_studio',
        'key': 'materials', 'value': []}, op)[0] == 403)
    check('op_no_config_upload',
          upload('config', 'access_test.cfg', '# test\n', op) == 403)
    check('op_no_config_delete', call(
        'DELETE', '/server/files/config/printer.cfg', {}, op)[0] == 403)
    check('op_no_api_key',
          call('GET', '/access/api_key', {}, op)[0] == 403)
    check('op_no_users',
          call('GET', '/server/studio_access/users', {}, op)[0] == 403)
    check('op_no_audit',
          call('GET', '/server/studio_access/audit', {}, op)[0] == 403)
    check('anon_no_tool_table', gcode('CNC_TOOL_SET T=99 LENGTH=1') == 403)
    # ... and what an operator may do
    check('op_gcode', gcode('M400', op) == 200)
    check('op_program_upload',
          upload('gcodes', 'access_test.nc', 'G0 X1\n', op) == 201)
    check('op_ui_layout', call(
        'POST', '/server/database/item', {'namespace': 'mainsail',
        'key': 'access_test', 'value': 1}, op)[0] == 200)

    login_checks(op, adm)
    if a.job:
        job_checks(op)

    # Ways around the interface, with an operator and without a login
    code, r = call('GET', '/server/studio_power/status')
    sim = code == 200 and r['result']['simulate']
    for who, tok in (('op', op), ('anon', None)):
        check(who + '_gcode_no_space', gcode('N1SAVE_CONFIG', tok) == 403
              and gcode('CNC_TOOL_SET*1 T=99', tok) == 403)
        check(who + '_program_with_admin_gcode', upload(
            'gcodes', 'access_bad.nc', 'G0 X1\nSAVE_CONFIG\n', tok) == 403)
        check(who + '_no_backup_download', call(
            'GET', '/server/files/config/unimo_backups/x.zip', {},
            tok)[0] == 403)
        check(who + '_no_reboot_of_api', all(
            call('POST', '/machine/' + x, {}, tok)[0] == 403
            for x in ('reboot', 'shutdown', 'services/restart')))
        check(who + '_no_update', all(
            call('POST', '/server/unimo_update/' + x, {}, tok)[0] == 403
            for x in ('start', 'rollback', 'dismiss')))
    # (only where the server would not really switch anything off)
    if sim:
        for act in ('shutdown', 'reboot'):
            check('anon_no_' + act, call(
                'POST', '/server/studio_power/action', {'action': act})[0]
                  == 403)
            check('op_' + act, call(
                'POST', '/server/studio_power/action', {'action': act},
                op)[0] == 200)

    # The admin may change the settings
    check('admin_tool_table', gcode('CNC_TOOL_SET T=99 LENGTH=1', adm) == 200
          and gcode('CNC_TOOL_DELETE T=99', adm) == 200)
    check('admin_config_upload',
          upload('config', 'access_test.cfg', '# test\n', adm) == 201)
    check('admin_config_delete', call(
        'DELETE', '/server/files/config/access_test.cfg', {}, adm)[0]
          == 200)
    call('DELETE', '/server/files/gcodes/access_test.nc', {}, adm)

    # The change log names who did what
    code, r = call('GET', '/server/studio_access/audit', {'limit': 100},
                   adm)
    entries = r['result']['entries'] if code == 200 else []
    check('audit_refused', any(e['kind'] == 'refused'
                               and e['user'] == OP_NAME for e in entries))
    check('audit_change', any(e['kind'] == 'change'
                              and 'CNC_TOOL_SET' in e['what']
                              for e in entries))
    check('audit_failed_login', any(e['kind'] == 'login_failed'
                                    for e in entries))

    # E-STOP is open for everybody, without any login
    check('estop_open', call('POST', '/printer/emergency_stop')[0] == 200)
    time.sleep(1.)
    check('restart_open',
          call('POST', '/printer/firmware_restart')[0] == 200)
    check('ready_again', wait_ready())

    # The last admin cannot be removed; the operator is removed
    code, r = call('GET', '/server/studio_access/users', {}, adm)
    admins = [u['name'] for u in r['result']['users']
              if u['role'] == 'admin']
    if len(admins) == 1:
        check('keep_last_admin', call(
            'DELETE', '/server/studio_access/users', {'name': admins[0]},
            adm)[0] == 400)
    check('admin_deletes_operator', call(
        'DELETE', '/server/studio_access/users', {'name': OP_NAME},
        adm)[0] == 200)
    check('deleted_session_ends', call(
        'GET', '/server/studio_access/status', {}, op)[1]['result']['role']
          == 'operator' and gcode('CNC_TOOL_SET T=99 LENGTH=1', op) == 403)

    if a.timeout:
        limit = st['admin_timeout']
        time.sleep(limit + 7.)
        check('admin_inactivity_logout',
              gcode('CNC_TOOL_SET T=99 LENGTH=1', adm) == 403,
              '(%.0f s)' % (limit,))
        adm = login(a.admin_pin)
    call('POST', '/server/studio_access/logout', {}, adm)
    failed = results.count(False)
    print('%d checks, %d failed' % (len(results), failed))
    return 1 if failed else 0

if __name__ == '__main__':
    sys.exit(main())
