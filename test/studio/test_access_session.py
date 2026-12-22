# -*- coding: utf-8 -*-
# studio_access: inactivity logout (default 30 min, 0 = never) and the
# "stay logged in" sessions that survive a restart of the server
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import importlib.util
import os
import sys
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
                self.assertTrue(s.required('/server/studio_history/' + ep,
                                           kind, {}), (ep, kind))
        self.assertIsNone(s.required('/server/studio_history/runs', R.GET,
                                     {}))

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


if __name__ == '__main__':
    unittest.main()
