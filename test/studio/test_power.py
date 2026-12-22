# -*- coding: utf-8 -*-
# studio_power: when the system may be shut down, and the helper rule
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import asyncio
import importlib.util
import os
import sys
import types
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')


def load():
    pkg = types.ModuleType('fakepw')
    pkg.__path__ = []
    comp = types.ModuleType('fakepw.components')
    comp.__path__ = []
    common = types.ModuleType('fakepw.common')
    common.RequestType = types.SimpleNamespace(GET=1, POST=2)
    common.WebRequest = object
    sys.modules.update({'fakepw': pkg, 'fakepw.components': comp,
                        'fakepw.common': common})
    spec = importlib.util.spec_from_file_location(
        'fakepw.components.studio_power',
        os.path.join(ROOT, 'link', 'components', 'studio_power.py'))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


P = load()


class BusyTest(unittest.TestCase):
    def test_idle_machine_may_go_down(self):
        st = {'print_stats': {'state': 'standby'},
              'cnc_motion': {'state': 'idle'},
              'cnc_tool torch': {'phase': 'off'}}
        self.assertIsNone(P.busy_reason(st))

    def test_job_blocks(self):
        for s in ('printing', 'paused'):
            self.assertIn('úloha', P.busy_reason(
                {'print_stats': {'state': s}}))

    def test_motion_blocks(self):
        for s in ('run', 'jog', 'hold', 'held', 'stopping'):
            self.assertTrue(P.busy_reason({'cnc_motion': {'state': s}}))

    def test_torch_on_blocks(self):
        self.assertTrue(P.busy_reason(
            {'cnc_tool torch': {'phase': 'cutting'}}))

    def test_messages_are_bilingual(self):
        self.assertIn(' || ', P.busy_reason({'print_stats':
                                             {'state': 'printing'}}))


class HelperTest(unittest.TestCase):
    def test_helper_has_fixed_power_commands(self):
        h = open(os.path.join(ROOT, 'scripts', 'unimo-root-helper')).read()
        self.assertIn('poweroff|reboot)', h)
        self.assertIn('takes no arguments', h)
        i = open(os.path.join(ROOT, 'scripts',
                              'install-root-helper.sh')).read()
        self.assertIn('poweroff reboot', i)
        self.assertNotIn('NOPASSWD: ALL,', i)


class Err(Exception):
    def __init__(self, msg, code=400):
        super().__init__(msg)
        self.status_code = code


class Kapis:
    def __init__(self, status):
        self.status = status
        self.scripts = []

    async def get_object_list(self):
        if self.status is None:
            raise Err('timeout', 504)
        return list(self.status)

    async def query_objects(self, want):
        return self.status

    async def run_gcode(self, script):
        self.scripts.append(script)


class Server:
    error = Err

    def __init__(self, status, ready=True):
        self.kapis = Kapis(status)
        self.ready = ready
        self.events = []

    def lookup_component(self, name, default=None):
        if name == 'klippy_apis':
            return self.kapis
        if name == 'klippy_connection':
            return types.SimpleNamespace(is_ready=lambda: self.ready)
        return default

    def send_event(self, *a):
        self.events.append(a)


IDLE = {'print_stats': {'state': 'standby'}, 'cnc_motion': {'state': 'idle'},
        'motion_report': {'live_velocity': 0.}, 'toolhead': {
            'print_time': 10.2, 'estimated_print_time': 60.}}


class ActionTest(unittest.TestCase):
    def act(self, action, status, ready=True, simulate=False):
        s = P.StudioPower.__new__(P.StudioPower)
        s.server = Server(status, ready)
        s.helper, s.simulate = '/helper', simulate
        s.pending, s.pending_since = None, 0.
        self.calls = []

        def run(cmd, **kw):
            self.calls.append(cmd)
            return types.SimpleNamespace(returncode=0, stderr='')
        old, P.subprocess.run = P.subprocess.run, run
        req = types.SimpleNamespace(get_str=lambda k: action)
        try:
            return s, asyncio.run(s._handle_action(req))
        finally:
            P.subprocess.run = old

    def test_command_names(self):
        for action, cmd in (('shutdown', 'poweroff'), ('reboot', 'reboot')):
            s, r = self.act(action, IDLE)
            self.assertEqual(self.calls, [['sudo', '-n', '/helper', cmd]])
            self.assertEqual(s.server.kapis.scripts, ['M5', 'M84'])
            self.assertEqual(r['action'], action)
            self.assertEqual(s.pending, action)

    def refused(self, status, **kw):
        for sim in (False, True):       # a simulation refuses the same
            with self.assertRaises(Err) as e:
                self.act('reboot', status, simulate=sim, **kw)
            self.assertEqual(e.exception.status_code, 409)
            self.assertEqual(self.calls, [])

    def test_refused_while_cutting_or_moving(self):
        for change in ({'print_stats': {'state': 'printing'}},
                       {'print_stats': {'state': 'paused'}},
                       {'cnc_motion': {'state': 'jog'}},
                       {'motion_report': {'live_velocity': 12.5}},
                       {'toolhead': {'print_time': 63.,
                                     'estimated_print_time': 60.}},
                       {'cnc_tool torch': {'phase': 'pierce'}}):
            self.refused(dict(IDLE, **change))

    def test_refused_when_core_does_not_answer(self):
        self.refused(None)

    def test_allowed_when_core_is_down(self):
        self.act('reboot', None, ready=False)
        self.assertEqual(self.calls, [['sudo', '-n', '/helper', 'reboot']])


if __name__ == '__main__':
    unittest.main()
