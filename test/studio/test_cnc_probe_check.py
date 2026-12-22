# cnc_probe: input check by hand, texts of the errors
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import contextlib, importlib, os, sys, tempfile, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
sys.path.insert(0, os.path.join(ROOT, 'klippy'))
cnc_probe = importlib.import_module('extras.cnc_probe')
cnc_text = importlib.import_module('extras.cnc_text')

class Refused(Exception):
    pass

class Gcode:
    def get_mutex(self):
        return contextlib.nullcontext()

class Card:
    active = False
    def is_active(self):
        return self.active

class Printer:
    command_error = Refused
    def __init__(self):
        self.objects = {'gcode': Gcode(), 'virtual_sdcard': Card()}
    def lookup_object(self, name, default=None):
        return self.objects.get(name, default)

class Request:
    error = Refused
    def __init__(self, restart=0):
        self.restart = restart
    def get_int(self, name, default):
        return self.restart
    def send(self, res):
        self.res = res

def make(folder, pin='PF3'):
    p = cnc_probe.CncProbe.__new__(cnc_probe.CncProbe)
    p.printer = Printer()
    p.pin_desc = pin
    p.batch = False
    p.input_file = os.path.join(folder, 'cnc_probe_input.json')
    p.verify_step = 3 if p._load_verified() else 0
    p.contact = False
    p._query = lambda: p.contact
    return p

def look(p, contact, restart=0):
    p.contact = contact
    req = Request(restart)
    p._handle_check(req)
    return req.res['step']

class ProbeCheckTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name
    def test_open_pressed_open(self):
        p = make(self.dir)
        with self.assertRaises(Refused) as e:
            p.check_input()
        self.assertIn('nie je overený', str(e.exception))
        self.assertEqual([look(p, c) for c in (False, False, True, True,
                                               False)], [1, 1, 2, 2, 3])
        p.check_input()
        make(self.dir).check_input()         # kept after a restart
        with self.assertRaises(Refused):     # another pin: again
            make(self.dir, 'PF4').check_input()
    def test_inverted_or_dead_input_never_passes(self):
        p = make(self.dir)
        self.assertEqual([look(p, True) for i in range(4)], [0] * 4)
        p = make(self.dir)
        self.assertEqual([look(p, False) for i in range(4)], [1] * 4)
    def test_new_check_forgets_the_old_one(self):
        p = make(self.dir)
        for c in (False, True, False):
            look(p, c)
        look(p, False, restart=1)
        with self.assertRaises(Refused):
            p.check_input()
        with self.assertRaises(Refused):
            make(self.dir).check_input()
    def test_not_while_a_program_runs(self):
        p = make(self.dir)
        for c in (False, True, False):
            look(p, c)
        p.printer.objects['virtual_sdcard'].active = True
        with self.assertRaises(Refused):
            look(p, False, restart=1)
        p.check_input()
    def test_texts(self):
        p = make(self.dir)
        miss = 'No trigger on probe after full movement'
        sk, en = cnc_text.parts(p._move_error('G38.2', True, miss))
        self.assertEqual(sk, 'Sonda sa nedotkla plechu na celej dráhe.'
                         ' Skontroluj plech, výšku hlavy a zapojenie snímača.')
        self.assertEqual(en, 'G38.2: ' + miss)
        text = cnc_text.wrap('Mapa: %s', 'Map: %s', sk + ' || ' + en)
        self.assertEqual(text.count(' || '), 1)

if __name__ == '__main__':
    unittest.main()
