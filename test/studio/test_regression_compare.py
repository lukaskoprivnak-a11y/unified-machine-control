# -*- coding: utf-8 -*-
# Tests of the comparison rules of scripts/regression_compare.py
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', 'scripts'))
import regression_compare as R  # noqa: E402

STEPS = ['queue_step oid=3 interval=100 count=5 add=0'] * 300


class CompareTest(unittest.TestCase):
    def cmp(self, base, head):
        return R.compare_outputs({'o': base}, {'o': head})

    def test_equal(self):
        base = ['config_stepper oid=3'] + STEPS
        self.assertEqual(self.cmp(base, list(base))[:2], (True, False))

    def test_missing_late_pin_off_is_tolerated(self):
        off = 'queue_digital_out oid=18 clock=2557012208 on_ticks=0'
        base = ['config_digital_out oid=18 pin=PG2', off] + STEPS
        head = ['config_digital_out oid=18 pin=PG2'] + STEPS
        eq, tail, msg = self.cmp(base, head)
        self.assertTrue(eq, msg)
        self.assertTrue(tail)

    def test_changed_pin_value_fails(self):
        a = 'queue_digital_out oid=18 clock=100 on_ticks=0'
        b = 'queue_digital_out oid=18 clock=100 on_ticks=1'
        self.assertFalse(self.cmp([a] + STEPS, [b] + STEPS)[0])

    def test_missing_step_command_fails(self):
        base = ['config_stepper oid=3'] + STEPS
        head = ['config_stepper oid=3'] + STEPS[:-1]
        # a missing step in the middle of the stream, not in the tail
        base = base + ['x'] * 150
        head = head + ['x'] * 150
        self.assertFalse(self.cmp(base, head)[0])


if __name__ == '__main__':
    unittest.main()
