# -*- coding: utf-8 -*-
# studio_power: when the system may be shut down, and the helper rule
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

    def test_operators_may_call_it(self):
        s = open(os.path.join(ROOT, 'link', 'components',
                              'studio_access.py')).read()
        self.assertIn("'/server/studio_power/action'", s)


if __name__ == '__main__':
    unittest.main()
