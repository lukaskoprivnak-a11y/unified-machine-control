# -*- coding: utf-8 -*-
# Reason of the interruption written by klippy/extras/cnc_resume.py
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import os, sys, tempfile, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
sys.path.insert(0, os.path.join(ROOT, 'klippy'))
from extras import cnc_resume

class Obj:
    def __init__(self, **kw):
        self.__dict__.update(kw)

class FakePrinter:
    def __init__(self, folder):
        self.down = False
        self.pstate = 'printing'
        self.mstate = 'run'
        self.active = True
        self.tool = {'phase': 'cutting', 'pause_reason': ''}
        cfg = os.path.join(folder, 'machine.cfg')
        gm = Obj(base_position=[0.] * 4, homing_position=[0.] * 4,
                 get_status=lambda: {'absolute_coordinates': True,
                                     'speed': 1500., 'speed_factor': 1.})
        sd = Obj(current_file=object(), file_position=42,
                 is_active=lambda: self.active,
                 file_path=lambda: '/g/a.gcode')
        self.objects = {
            'gcode': Obj(register_command=lambda *a, **k: None),
            'gcode_move': gm, 'virtual_sdcard': sd,
            'print_stats': Obj(
                get_status=lambda e: {'state': self.pstate}),
            'toolhead': Obj(get_position=lambda: [10., 20., 5., 0.]),
            'cnc_safety': Obj(get_alarm=lambda: ('alarm', 'shutdown'))}
        self.start_args = {'config_file': cfg}
    def get_reactor(self): return Obj(NEVER='never')
    def get_start_args(self): return self.start_args
    def register_event_handler(self, name, cb): pass
    def lookup_object(self, name, default=None):
        return self.objects.get(name, default)
    def lookup_objects(self, name):
        return [(name, Obj(get_status=lambda e: self.tool))]
    def is_shutdown(self): return self.down

class RecordTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.p = FakePrinter(self.dir.name)
        config = Obj(get_printer=lambda: self.p, get=lambda k, d: d)
        self.r = cnc_resume.CncResume(
            config, Obj(get_state=lambda e: self.p.mstate))
        self.r.trusted = True
        self.now = 0.
        self.poll()
    def poll(self):
        self.now += .1
        self.r._poll_inner(self.now)
    def stop(self):
        # STOP: held, paused (file no longer active), then cancelled
        self.p.mstate = 'held'
        self.poll()
        self.p.active, self.p.pstate = False, 'paused'
        self.poll()
        self.p.pstate = 'cancelled'
        self.poll()
    def test_stop_is_not_a_pause(self):
        self.stop()
        self.assertEqual(self.r.record['state'], 'stopped')
        self.r._load()                       # and so in the file
        self.assertEqual(self.r.record['state'], 'stopped')
    def test_pause_stays_a_pause(self):
        self.p.active, self.p.pstate = False, 'paused'
        self.p.mstate = 'held'
        self.poll()
        self.poll()
        self.assertNotEqual(self.r.record['state'], 'stopped')
    def test_stop_after_a_lost_arc_keeps_the_reason(self):
        self.p.tool['pause_reason'] = 'arc_lost'
        self.p.mstate = 'held'
        self.poll()
        self.stop()
        self.assertEqual(self.r.record['reason'], 'arc_lost')
    def shutdown(self, msg, details):
        self.p.down = True
        self.r._handle_shutdown()
        self.r._handle_reason(msg, details)
        # the program still looks active for a moment: no new record
        self.assertEqual(self.r._poll(self.now + .1), 'never')
        self.p.down = False
    def test_estop(self):
        # the button of the interface, M112, the input of the machine
        for msg, details in (
                ('Shutdown due to webhooks request', {}),
                ('Shutdown due to M112 command', {}),
                ('MCU shutdown', {'reason': 'E-stop input active'})):
            self.r.active = True
            self.shutdown(msg, details)
            self.assertEqual(self.r.record['state'], 'estop')
            self.assertEqual(self.r.record['reason'], 'E-STOP')
            self.assertFalse(self.r.record['position_trusted'])
    def test_fault_is_an_error(self):
        self.shutdown('MCU shutdown', {'reason': 'Timer too close'})
        self.assertEqual(self.r.record['state'], 'error')
        self.assertEqual(self.r.record['reason'], 'Timer too close')
    def test_shutdown_without_a_program(self):
        self.stop()
        self.shutdown('Shutdown due to webhooks request', {})
        self.assertEqual(self.r.record['state'], 'stopped')
    def test_power_loss(self):
        self.r._save()
        self.r._handle_connect()
        self.assertEqual(self.r.record['state'], 'interrupted')

if __name__ == '__main__':
    unittest.main()
