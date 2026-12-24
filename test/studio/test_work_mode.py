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


def make(root, mode='sheet', queue=()):
    s = A.StudioAccess.__new__(A.StudioAccess)
    s.server = FakeServer(root, queue)
    s.eventloop = Loop()
    s.work_mode = mode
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
        # right type, but the rotary axis is not set up: still no START
        self.assertIn('otočná os', A.mode_problem('profile', 'profile'))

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
        # does not either (no rotary axis yet)
        p = make(self.root, 'profile')
        for n in ('sheet.gcode', 'prof.gcode'):
            with self.assertRaises(Err):
                run(p.check_program('/printer/print/start', {'filename': n}))

    def test_profile_start_is_blocked_on_the_server_in_the_simulation_release(
            self):
        # 0.7.1: the simulation in Studio sends nothing; whatever else tries
        # to START a profile program (the API, the queue, the core's own
        # command) is refused by the server until the rotary axis is ready
        self.assertFalse(A.ROTARY_READY)
        self.write('prof.gcode', '(unimo-type: profile)\nG21\n')
        p = make(self.root, 'profile', queue=('prof.gcode',))
        with self.assertRaises(Err) as e:
            run(p.check_program('/printer/print/start',
                                {'filename': 'prof.gcode'}))
        self.assertEqual(e.exception.code, 409)
        with self.assertRaises(Err):
            run(p.check_program('/server/job_queue/start', {}))
        with self.assertRaises(Err):
            run(p.check_script_program(
                {'script': 'SDCARD_PRINT_FILE FILENAME=prof.gcode'}))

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
        self.assertFalse(r['rotary_ready'])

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
