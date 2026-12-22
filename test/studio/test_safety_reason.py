# cnc_safety: which reasons of a shutdown are an E-STOP
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import importlib, os, sys, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
sys.path.insert(0, os.path.join(ROOT, 'klippy'))
cnc_safety = importlib.import_module('extras.cnc_safety')

class TestReason(unittest.TestCase):
    def test_estop(self):
        for text in ('E-stop input active', 'Shutdown due to M112 command',
                     'Shutdown due to webhooks request'):
            self.assertTrue(cnc_safety.is_estop(text), text)
    def test_fault(self):
        for text in ('Hard limit switch triggered', 'Timer too close',
                     "Lost communication with MCU 'mcu'"):
            self.assertFalse(cnc_safety.is_estop(text), text)
    def test_texts_of_the_core(self):
        # the texts come from other modules: they must still be there
        for name, text in (('webhooks.py', 'due to webhooks request'),
                           ('gcode.py', 'due to M112')):
            with open(os.path.join(ROOT, 'klippy', name)) as f:
                self.assertIn(text, f.read())

if __name__ == '__main__':
    unittest.main()
