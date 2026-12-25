# -*- coding: utf-8 -*-
# studio_access: the work mode (Sheet / Profile) and the type of a program
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import asyncio
import importlib.util
import os
import sys
import tempfile
import time
import types
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')


def load():
    pkg = types.ModuleType('fakemr2')
    pkg.__path__ = []
    comp = types.ModuleType('fakemr2.components')
    comp.__path__ = []
    common = types.ModuleType('fakemr2.common')

    class Any_:
        pass
    common.APIDefinition = Any_
    common.WebRequest = Any_
    common.RequestType = types.SimpleNamespace(GET=1, POST=2, DELETE=4)
    sys.modules.update({'fakemr2': pkg, 'fakemr2.components': comp,
                        'fakemr2.common': common})
    spec = importlib.util.spec_from_file_location(
        'fakemr2.components.studio_access',
        os.path.join(ROOT, 'link', 'components', 'studio_access.py'))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


A = load()


class Err(Exception):
    def __init__(self, msg, code):
        super().__init__(msg)
        self.code = code


class FakeServer:
    def __init__(self, root, queue=()):
        self.root = root
        self.events = []
        self.queue = queue

    def error(self, msg, code=400):
        return Err(msg, code)

    def lookup_component(self, name, default=None):
        if name == 'file_manager':
            return types.SimpleNamespace(
                get_directory=lambda r: self.root)
        if name == 'job_queue':
            return types.SimpleNamespace(queued_jobs={
                i: types.SimpleNamespace(filename=n)
                for i, n in enumerate(self.queue)})
        return default

    def send_event(self, name, data):
        self.events.append((name, data))


class Loop:
    async def run_in_thread(self, fn, *a):
        return fn(*a)


def make(root, mode='sheet', queue=(), sim=False, dry=False, burn=False):
    s = A.StudioAccess.__new__(A.StudioAccess)
    s.server = FakeServer(root, queue)
    s.eventloop = Loop()
    s.work_mode = mode
    s.allow_dry = dry
    s.allow_burn = burn
    s._sim_cache = (time.monotonic(), sim)
    return s


def run(coro):
    return asyncio.run(coro)


class ProgramType(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.root = self.dir.name

    def tearDown(self):
        self.dir.cleanup()

    def write(self, name, text):
        with open(os.path.join(self.root, name), 'w') as f:
            f.write(text)

    def test_type_of_a_program(self):
        self.write('a.gcode', '(Unimo CAM 2026)\nG21\n')
        self.write('b.gcode', '(Unimo CAM 2026)\n(unimo-type: profile)\nG21\n')
        self.write('c.gcode', '; unimo-type: sheet\nG21\n')
        self.write('d.gcode', 'G21\nG1 X1 ; unimo-type: profile\n')
        p = lambda n: A.program_type(os.path.join(self.root, n))
        self.assertEqual(p('a.gcode'), 'sheet')       # no mark = sheet
        self.assertEqual(p('b.gcode'), 'profile')
        self.assertEqual(p('c.gcode'), 'sheet')
        self.assertEqual(p('d.gcode'), 'sheet')       # only a line of its own
        self.assertEqual(p('missing.gcode'), 'sheet')

    def test_rules(self):
        self.assertIsNone(A.mode_problem('sheet', 'sheet'))
        self.assertIn('režime Plech', A.mode_problem('sheet', 'profile'))
        self.assertIn('typu Plech', A.mode_problem('profile', 'sheet'))
        self.assertIsNone(A.mode_problem('profile', 'profile'))

    def test_start_is_checked_by_the_server(self):
        self.write('sheet.gcode', 'G21\n')
        self.write('prof.gcode', '(unimo-type: profile)\nG21\n')
        s = make(self.root, 'sheet')
        run(s.check_program('/printer/print/start',
                            {'filename': 'sheet.gcode'}))
        with self.assertRaises(Err) as e:
            run(s.check_program('/printer/print/start',
                                {'filename': 'prof.gcode'}))
        self.assertEqual(e.exception.code, 409)
        # profile mode: a sheet program does not start, a profile program
        # without the header does not either
        p = make(self.root, 'profile')
        for n in ('sheet.gcode', 'prof.gcode'):
            with self.assertRaises(Err):
                run(p.check_program('/printer/print/start', {'filename': n}))

    HEAD = '; UNIMO-PROFILE {"type": "profile", "kind": "tube"%s}\n'

    def start(self, name, **kw):
        p = make(self.root, 'profile', **kw)
        return run(p.check_program('/printer/print/start',
                                   {'filename': name}))

    def test_profile_program_on_a_real_machine_needs_two_permissions(self):
        # 0.8.0: a real machine: burning and a dry run are blocked on the
        # server until the administrator allows each of them, separately
        self.write('burn.gcode', self.HEAD % '' + 'CNC_PATH X=1 F=100\nM3\n')
        self.write('dry.gcode', self.HEAD % ', "dry": true'
                   + 'CNC_PATH X=1 F=100\n')
        for name in ('burn.gcode', 'dry.gcode'):
            with self.assertRaises(Err) as e:
                self.start(name)
            self.assertEqual(e.exception.code, 409)
        self.start('dry.gcode', dry=True)
        with self.assertRaises(Err):
            self.start('burn.gcode', dry=True)      # a dry run is not burning
        self.start('burn.gcode', burn=True)
        with self.assertRaises(Err):
            self.start('dry.gcode', burn=True)      # separate permission

    def test_profile_program_in_the_simulation_needs_none(self):
        self.write('burn.gcode', self.HEAD % '' + 'M3\n')
        self.write('dry.gcode', self.HEAD % ', "dry": true' + 'G1 X1\n')
        self.start('burn.gcode', sim=True)
        self.start('dry.gcode', sim=True)

    def test_dry_run_with_a_torch_command_is_always_refused(self):
        self.write('dry.gcode', self.HEAD % ', "dry": true' + 'M3\n')
        for kw in ({'sim': True}, {'dry': True}, {'burn': True}):
            with self.assertRaises(Err):
                self.start('dry.gcode', **kw)
        # commented torch words are no command
        self.write('ok.gcode', self.HEAD % ', "dry": true'
                   + '; M3 is not here\n(M5)\nG1 X1\n')
        self.start('ok.gcode', dry=True)

    def test_profile_program_in_sheet_mode_is_refused(self):
        self.write('burn.gcode', self.HEAD % '' + 'M3\n')
        s = make(self.root, 'sheet', sim=True)
        with self.assertRaises(Err):
            run(s.check_program('/printer/print/start',
                                {'filename': 'burn.gcode'}))

    def test_axis_test_only_turns_a(self):
        ok = 'CNC_AXIS_TEST AXIS=a ANGLE=45'
        self.assertIsNone(A.axis_test_problem(ok))
        self.assertIsNone(A.axis_test_problem('cnc_axis_test axis=A angle=-90'))
        for bad in ('CNC_AXIS_TEST AXIS=a ANGLE=400',
                    'CNC_AXIS_TEST AXIS=a ANGLE=45 F=6000',
                    'CNC_AXIS_TEST AXIS=a ANGLE=45 X=10',
                    'CNC_AXIS_TEST AXIS=y ANGLE=45',
                    'CNC_AXIS_TEST ANGLE=45'):
            self.assertIsNotNone(A.axis_test_problem(bad), bad)
        s = make(self.root, 'sheet', sim=True)
        run(s.check_script_program({'script': ok}))
        with self.assertRaises(Err):
            run(s.check_script_program({'script': ok + ' X=1'}))

    def test_simulation_is_told_by_the_configuration(self):
        sim = {'mcu': {'serial': '/tmp/klipper_host_mcu'}}
        self.assertTrue(A.is_simulated(sim))
        self.assertFalse(A.is_simulated(
            {'mcu': {'serial': '/dev/serial/by-id/usb-Klipper'}}))
        # one real board among simulated ones is a real machine
        self.assertFalse(A.is_simulated({
            'mcu': {'serial': '/tmp/klipper_host_mcu'},
            'mcu head': {'canbus_uuid': 'abc'}}))
        self.assertFalse(A.is_simulated({}))
        self.assertFalse(A.is_simulated(None))

    def test_other_ways_to_start(self):
        self.write('prof.gcode', '(unimo-type: profile)\nG21\n')
        s = make(self.root, 'sheet', queue=('prof.gcode',))
        with self.assertRaises(Err):
            run(s.check_program('/server/job_queue/start', {}))
        # the core's own command, any case, with or without quotes
        for script in ('SDCARD_PRINT_FILE FILENAME=prof.gcode',
                       'sdcard_print_file filename="prof.gcode"'):
            with self.assertRaises(Err):
                run(s.check_script_program({'script': script}))
        run(s.check_script_program({'script': 'G28\nM84'}))

    def test_no_way_out_of_the_folder(self):
        s = make(self.root)
        self.assertIsNone(s._gcodes_path('../etc/passwd'))
        self.assertTrue(s._gcodes_path('a/b.gcode').startswith(self.root)
                        or s._gcodes_path('a/b.gcode').startswith(
                            os.path.realpath(self.root)))


class ModeSwitch(unittest.TestCase):
    def web(self, mode):
        return types.SimpleNamespace(
            get_request_type=lambda: A.RequestType.POST,
            get_str=lambda k: mode)

    def make(self, active=False, busy=None):
        s = make('/tmp')
        s.db = {}
        s._job_active = lambda: active
        s._req_caller = lambda w: {'user': 'x', 'role': 'operator'}
        s._ip = lambda w: '1.2.3.4'
        s.log = lambda *a: None

        async def idle():
            if busy:
                raise Err(busy, 409)
        s.check_idle = idle
        return s

    def test_switch_and_notify(self):
        s = self.make()
        r = run(s._handle_mode(self.web('profile')))
        self.assertEqual(r['mode'], 'profile')
        self.assertEqual(s.db['work_mode'], 'profile')
        self.assertEqual(s.server.events[-1][1], {'mode': 'profile'})
        self.assertFalse(r['rotary_ready'])    # a real machine, no permission

    def test_not_while_running(self):
        s = self.make(active=True)
        with self.assertRaises(Err) as e:
            run(s._handle_mode(self.web('profile')))
        self.assertEqual(e.exception.code, 409)
        self.assertEqual(s.work_mode, 'sheet')
        s = self.make(busy='moving')
        with self.assertRaises(Err):
            run(s._handle_mode(self.web('profile')))

    def test_unknown_mode(self):
        with self.assertRaises(Err) as e:
            run(self.make()._handle_mode(self.web('laser')))
        self.assertEqual(e.exception.code, 400)

    def test_needs_a_login(self):
        s = A.StudioAccess.__new__(A.StudioAccess)
        R = A.RequestType
        self.assertEqual(s.required(A.OWN_PREFIX + 'mode', R.GET, {})[0],
                         'open')
        self.assertEqual(s.required(A.OWN_PREFIX + 'mode', R.POST, {})[0],
                         'login')


if __name__ == '__main__':
    unittest.main()
