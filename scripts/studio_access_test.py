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

def main():
    global URL
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default=URL)
    ap.add_argument('--admin-pin', default='1234')
    ap.add_argument('--timeout', action='store_true',
                    help='also wait for the admin inactivity logout')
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
