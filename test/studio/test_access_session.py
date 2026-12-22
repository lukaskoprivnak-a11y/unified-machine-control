# -*- coding: utf-8 -*-
# studio_access: inactivity logout (default 30 min, 0 = never) and the
# "stay logged in" sessions that survive a restart of the server
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import asyncio
import importlib.util
import os
import sys
import tempfile
import types
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')


def load():
    # The component imports "..common" of Moonraker: give it a stub
    pkg = types.ModuleType('fakemr')
    pkg.__path__ = []
    comp = types.ModuleType('fakemr.components')
    comp.__path__ = []
    common = types.ModuleType('fakemr.common')

    class Any_:
        pass
    common.APIDefinition = Any_
    common.WebRequest = Any_
    common.RequestType = types.SimpleNamespace(GET=1, POST=2, DELETE=4)
    sys.modules.update({'fakemr': pkg, 'fakemr.components': comp,
                        'fakemr.common': common})
    spec = importlib.util.spec_from_file_location(
        'fakemr.components.studio_access',
        os.path.join(ROOT, 'link', 'components', 'studio_access.py'))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


A = load()


class Db(dict):
    pass


def make(timeout=1800.):
    s = A.StudioAccess.__new__(A.StudioAccess)
    s.admin_timeout = timeout
    s.db = Db()
    s.users = [{'name': 'luko', 'role': 'admin'},
               {'name': 'op', 'role': 'operator'}]
    s.sessions = {}
    s.conn_tokens = {}
    s.remembered = {}
    s.audit = []
    s.notified = []
    s._notify = lambda token, reason: s.notified.append((token, reason))
    return s


class CostAccess(unittest.TestCase):
    # The rates and quotes are the admin's, reading included
    def test_only_admin_reads_rates_and_quotes(self):
        s = make()
        R = A.RequestType
        for ep in ('cost_rates', 'cost_quotes'):
            for kind in (R.GET, R.POST, R.DELETE):
                self.assertEqual(s.required('/server/studio_history/' + ep,
                                            kind, {})[0], 'admin',
                                 (ep, kind))
        self.assertEqual(s.required('/server/studio_history/runs',
                                    R.GET, {})[0], 'open')

    def test_snapshots_of_the_work_log_are_private(self):
        f = A.StudioAccess.is_private_file
        self.assertTrue(f('config/unimo_backups/a.history.sqlite3'))
        self.assertTrue(f('config/unimo_backups/a.history.SQLite3'))
        self.assertFalse(f('config/machine.cfg'))
        self.assertFalse(f('gcodes/part.gcode'))


class TimeoutTest(unittest.TestCase):
    def test_default_is_never(self):
        src = open(os.path.join(ROOT, 'link', 'components',
                                'studio_access.py')).read()
        self.assertIn("config.getfloat('admin_timeout', 0.", src)

    def test_admin_expires_after_timeout(self):
        s = make(1800.)
        s.sessions['t'] = {'user': 'luko', 'role': 'admin',
                           'last': A.time.monotonic() - 1801}
        s.sessions['o'] = {'user': 'op', 'role': 'operator',
                           'last': A.time.monotonic() - 99999}
        s._expire(0.)
        self.assertNotIn('t', s.sessions)
        self.assertIn('o', s.sessions)
        self.assertEqual(s.notified, [('t', 'timeout')])

    def test_active_admin_stays(self):
        s = make(1800.)
        s.sessions['t'] = {'user': 'luko', 'role': 'admin',
                           'last': A.time.monotonic() - 1700}
        s._expire(0.)
        self.assertIn('t', s.sessions)

    def test_zero_means_never(self):
        s = make(0.)
        s.sessions['t'] = {'user': 'luko', 'role': 'admin',
                           'last': A.time.monotonic() - 10 ** 6}
        s._expire(0.)
        self.assertIn('t', s.sessions)
        st = s._status(s.sessions['t'])
        self.assertIsNone(st['remaining'])
        self.assertEqual(st['admin_timeout'], 0)

    def test_remaining_reported(self):
        s = make(1800.)
        sess = {'user': 'luko', 'role': 'admin',
                'last': A.time.monotonic() - 600}
        self.assertAlmostEqual(s._status(sess)['remaining'], 1200, delta=2)


class RememberTest(unittest.TestCase):
    def remember(self, s, token='tok'):
        s.sessions[token] = {'user': 'luko', 'role': 'admin',
                             'last': A.time.monotonic(), 'remember': True}
        s.remembered[s._token_key(token)] = {'user': 'luko',
                                             'role': 'admin'}

    def test_remembered_never_expires(self):
        s = make(60.)
        self.remember(s)
        s.sessions['tok']['last'] -= 10 ** 6
        s._expire(0.)
        self.assertIn('tok', s.sessions)
        self.assertIsNone(s._status(s.sessions['tok'])['remaining'])
        self.assertTrue(s._status(s.sessions['tok'])['remember'])

    def test_survives_restart(self):
        s = make()
        self.remember(s)
        s.sessions.clear()                 # the server restarted
        sess = s._session('tok')
        self.assertEqual(sess['user'], 'luko')
        self.assertTrue(sess['remember'])

    def test_unknown_token_refused(self):
        s = make()
        self.assertIsNone(s._session('nope'))
        self.assertIsNone(s._session(''))

    def test_removed_user_loses_session(self):
        s = make()
        self.remember(s)
        s.sessions.clear()
        s.users = [u for u in s.users if u['name'] != 'luko']
        self.assertIsNone(s._session('tok'))
        self.assertEqual(s.remembered, {})

    def test_changed_role_loses_session(self):
        s = make()
        self.remember(s)
        s.sessions.clear()
        s.users[0]['role'] = 'operator'
        self.assertIsNone(s._session('tok'))

    def test_logout_forgets(self):
        s = make()
        self.remember(s)
        s._end('tok')
        self.assertEqual(s.remembered, {})
        self.assertIsNone(s._session('tok'))

    def test_token_not_stored_in_clear(self):
        s = make()
        self.remember(s, 'secret-token')
        self.assertNotIn('secret-token', repr(s.remembered))


class Err(Exception):
    def __init__(self, msg, code=400):
        super().__init__(msg)
        self.status_code = code


class ProtectionTest(unittest.TestCase):
    """What the server refuses, also when the interface is by-passed."""
    def setUp(self):
        s = self.s = make()
        s.server = types.SimpleNamespace(error=Err)
        s.admin_gcode = set(A.DEFAULT_ADMIN_GCODE)
        s.gcode_re = A.gcode_pattern(s.admin_gcode)
        s.sessions['adm'] = {'user': 'luko', 'role': 'admin', 'last': 0.}
        s.sessions['op'] = {'user': 'op', 'role': 'operator', 'last': 0.}

    def code(self, path, token=None, rtype=2, **args):
        try:
            self.s.check(path, rtype, args, None, token, '10.0.0.9')
        except Err as e:
            return e.status_code
        return 200

    def test_power_needs_a_login(self):
        p = '/server/studio_power/action'
        self.assertEqual(self.code(p, action='shutdown'), 403)
        self.assertEqual(self.code(p, 'wrong', action='reboot'), 403)
        self.assertEqual(self.s.audit[-1]['kind'], 'refused')
        self.assertEqual(self.code(p, 'op', action='reboot'), 200)
        self.assertEqual(self.code(p, 'adm', action='reboot'), 200)
        self.assertEqual(self.s.audit[-1]['user'], 'luko')
        self.assertIn('action=reboot', self.s.audit[-1]['what'])

    CORE = '/printer/'
    ALWAYS = ('emergency_stop', 'print/pause', 'print/cancel',
              'pause_resume/pause', 'pause_resume/cancel', 'cnc/hold',
              'cnc/stop', 'cnc/jog_stop', 'info', 'objects/list',
              'objects/query', 'objects/subscribe')
    MOVES = ('print/start', 'print/resume', 'pause_resume/resume',
             'cnc/resume', 'cnc/jog_start', 'cnc/jog_step',
             'cnc/jog_keepalive', 'some/new_call')

    def test_stop_and_watch_without_login(self):
        for token in (None, 'expired', 'op', 'adm'):
            for p in self.ALWAYS:
                for rtype in (1, 2):
                    self.assertEqual(
                        self.code(self.CORE + p, token, rtype), 200, p)
            for g in ('M112', 'CNC_HOLD', 'cnc_stop', ' CNC_JOG_STOP ',
                      'PAUSE', 'CANCEL_PRINT'):
                self.assertEqual(self.code('/printer/gcode/script', token,
                                           script=g), 200, g)
        self.assertEqual(self.s.audit, [])

    def test_moves_need_a_login(self):
        for p in self.MOVES:
            for rtype in (1, 2):            # a GET is no way around
                self.assertEqual(self.code(self.CORE + p, None, rtype), 403)
                self.assertEqual(self.code(self.CORE + p, 'op', rtype), 200)
        for g in ('G28', 'G0 X1', 'M3', 'TOUCH_OFF', 'CNC_RESUME', 'RESUME',
                  'G10 L20 P0 X0', 'CNC_JOG X=1 F=100', 'G38.2 Z-5 F100',
                  'CNC_JOG_START AXIS=X DIR=1 F=100', 'M5', 'M220 S150',
                  'PAUSE\nG28', 'CNC_HOLD X=1', 'PAUSE;\nM3',
                  'SDCARD_PRINT_FILE FILENAME=a.nc'):
            for rtype in (1, 2):
                p = '/printer/gcode/script'
                self.assertEqual(self.code(p, None, rtype, script=g), 403, g)
                self.assertEqual(self.code(p, 'op', rtype, script=g), 200, g)

    def test_other_calls_without_login(self):
        for p in ('/server/studio_resume/prepare', '/server/files/metascan',
                  '/server/studio_history/prepare', '/server/job_queue/job',
                  '/server/job_queue/start'):
            self.assertEqual(self.code(p), 403, p)
            self.assertEqual(self.code(p, 'op'), 200, p)
        self.assertEqual(self.code('/server/database/item',
                                   namespace='other'), 403)
        self.assertEqual(self.code('/server/files/list', rtype=1), 200)

    def test_not_logged_out_during_a_job(self):
        s = self.s
        s.admin_timeout = 60.
        s.sessions['adm']['last'] = A.time.monotonic() - 100
        s._job_active = lambda: True
        s._expire(0.)
        self.assertIn('adm', s.sessions)
        s._job_active = lambda: False
        s._expire(0.)
        self.assertIn('adm', s.sessions)    # counts from the end of the job
        s.sessions['adm']['last'] -= 100
        s._expire(0.)
        self.assertNotIn('adm', s.sessions)

    def test_wait_after_wrong_pins(self):
        s = self.s
        s.failed = {}
        for i in range(4):
            s._login_failed('a', 100.)
        self.assertEqual(s._login_wait('a', 100.), 0)
        s._login_failed('a', 100.)
        self.assertEqual(s._login_wait('a', 100.), 30)
        self.assertEqual(s._login_wait('b', 100.), 0)
        self.assertEqual(s._login_wait('a', 131.), 0)
        for i in range(5):
            s._login_failed('a', 131.)
        self.assertEqual(s._login_wait('a', 131.), 60)
        # another address each time does not help
        for i in range(10):
            s._login_failed('x%d' % i, 200.)
        self.assertEqual(s._login_wait('new', 200.), 30)

    def test_setup_mode_is_open(self):
        self.s.users = []
        self.assertEqual(self.code('/server/studio_power/action'), 200)

    def test_admin_calls(self):
        for p in ('/machine/reboot', '/machine/shutdown',
                  '/machine/services/restart', '/server/restart',
                  '/server/unimo_update/start',
                  '/server/unimo_update/rollback',
                  '/server/studio_setup/fw_flash',
                  '/server/files/move', '/server/files/copy',
                  '/server/files/zip', '/server/files/delete_file',
                  '/server/files/directory', '/server/database/restore',
                  '/server/studio_history/restore', '/machine/update/full'):
            self.assertEqual(self.code(p), 403, p)
            self.assertEqual(self.code(p, 'op'), 403, p)
            self.assertEqual(self.code(p, 'adm'), 200, p)

    def test_gcode_read_like_the_core(self):
        p = '/printer/gcode/script'
        for g in ('SAVE_CONFIG', 'save_config', 'N10 SAVE_CONFIG',
                  'N10SAVE_CONFIG', 'SAVE_CONFIG*71', 'G1 X1\n FORCE_MOVE X=1',
                  'CNC_TOOL_SET T=1', 'CNC_TOOL_SET;x', '\xa0SAVE_CONFIG'):
            self.assertEqual(self.code(p, script=g), 403, g)
            self.assertEqual(self.code(p, 'adm', script=g), 200, g)
        for g in ('G1 X10', '; SAVE_CONFIG', 'M117 SAVE_CONFIG',
                  'CNC_TOOL_SETTLE', 'SAVE_CONFIG_X', ''):
            self.assertEqual(self.code(p, 'op', script=g), 200, g)

    def program(self, name, text):
        with tempfile.NamedTemporaryFile('w', encoding='utf-8') as f:
            f.write(text)
            f.flush()

            async def thread(fn, *args):
                return fn(*args)
            self.s.eventloop = types.SimpleNamespace(run_in_thread=thread)
            return asyncio.run(self.s.program_needs_admin(name, f.name))

    def test_program_content(self):
        g = 'G1 X1 Y2\n' * 200000
        self.assertIsNone(self.program('a.nc', g))
        self.assertIn('FORCE_MOVE', self.program(
            'a.nc', g + 'N5 force_move STEPPER=x\n' + g))
        self.assertTrue(self.program('a.ufp', ''))

    def test_backup_folder(self):
        for p in ('unimo_backups/a.zip', '/unimo_backups/a.history.sqlite3',
                  'x/../unimo_backups/a.zip', 'Unimo_Backups/a.zip'):
            self.assertTrue(A.is_backup_path('/data/config', p), p)
        for p in ('machine.cfg', 'unimo_cfg_backups/a.cfg'):
            self.assertFalse(A.is_backup_path('/data/config', p), p)

    def test_busy_blocks_machine_calls(self):
        async def busy():
            return 'x || moving'
        power = types.SimpleNamespace(busy=busy)
        self.s.server.lookup_component = lambda n, d=None: power
        with self.assertRaises(Err) as e:
            asyncio.run(self.s.check_idle())
        self.assertEqual(e.exception.status_code, 409)
        self.assertIn('/machine/reboot', A.IDLE_CALLS)


if __name__ == '__main__':
    unittest.main()
