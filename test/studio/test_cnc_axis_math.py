# Unit tests of the pure math of the extra axes (klippy/extras/cnc_axis.py)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from klippy.extras import cnc_axis  # noqa: E402


class TiltTest(unittest.TestCase):
    def test_level_wall(self):
        self.assertAlmostEqual(cnc_axis.tilt_of(0, 10, 20, 10), 0.)

    def test_rising_wall(self):
        t = cnc_axis.tilt_of(0, 10, 20, 10 + 20 * 0.0524078)
        self.assertAlmostEqual(t, 3.0, places=2)

    def test_points_too_close(self):
        with self.assertRaises(ValueError):
            cnc_axis.tilt_of(0, 0, 2, 1)


class ClearTest(unittest.TestCase):
    GEO = {'table_z': 0., 'axis_height': 100., 'clearance': 15.,
           'max_radius': 40.}

    def test_profile_radius(self):
        self.assertAlmostEqual(cnc_axis.clear_z(self.GEO, 22.4), 137.4)

    def test_default_radius(self):
        self.assertAlmostEqual(cnc_axis.clear_z(self.GEO, 0.), 155.)


class RampTest(unittest.TestCase):
    def test_reaches_goal_without_overshoot(self):
        pos, v, goal = 0., 0., 50.
        for _ in range(100000):
            if goal - pos < 1e-9:
                break
            v, step = cnc_axis.ramp_step(v, goal - pos, 30., 100., 0.04)
            self.assertLessEqual(step, goal - pos + 1e-9)
            self.assertLessEqual(v, 30. + 1e-9)
            pos += step
        self.assertAlmostEqual(pos, goal, places=6)


if __name__ == '__main__':
    unittest.main()
