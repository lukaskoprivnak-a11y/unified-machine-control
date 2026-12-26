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


class KeepoutTest(unittest.TestCase):
    GANTRY = cnc_axis.parse_parts("308:125, 370:230")
    CHUCK = cnc_axis.parse_parts("308:2650, 345:2701")

    def test_parse(self):
        self.assertEqual(cnc_axis.parse_parts("308:125, 370:230"),
                         [(308., 125.), (370., 230.)])
        self.assertEqual(cnc_axis.parse_parts("bad, 1:x; 5:6"), [(5., 6.)])
        self.assertEqual(cnc_axis.parse_parts(""), [])

    def test_limit_by_height(self):
        # the carriage (from 308) meets the rollers (up to 308) because of
        # the gap: 2650 - 25 - 125; the beam (from 370) is above the chuck
        self.assertEqual(
            cnc_axis.keepout_limit(self.GANTRY, self.CHUCK, 25.), 2500.)

    def test_higher_carriage_is_only_stopped_by_the_upper_parts(self):
        g = cnc_axis.parse_parts("340:125, 370:230")
        # 340 is above the rollers (308 + 25) but within the upper parts
        self.assertEqual(cnc_axis.keepout_limit(g, self.CHUCK, 25.),
                         2701. - 25. - 125.)

    def test_everything_above_the_chuck_is_free(self):
        g = cnc_axis.parse_parts("400:300")
        self.assertIsNone(cnc_axis.keepout_limit(g, self.CHUCK, 25.))

    def test_the_gap_counts_in_height_too(self):
        g = cnc_axis.parse_parts("370:230")
        self.assertIsNone(cnc_axis.keepout_limit(g, self.CHUCK, 25.))
        # a wider gap puts the beam within reach of the highest point
        self.assertEqual(cnc_axis.keepout_limit(g, self.CHUCK, 30.),
                         2701. - 30. - 230.)

    def test_pairs_by_height_with_a_vertical_clearance(self):
        c = cnc_axis.parse_parts("308:125")
        b = cnc_axis.parse_parts("370:230")
        # carriage vs rollers: heights touch (308 = 308), overlap with 5
        self.assertEqual(cnc_axis.keepout_limit(
            c, [(308., 2650.)], 25., 5.), 2650. - 25. - 125.)
        # without any vertical clearance they do not overlap
        self.assertIsNone(cnc_axis.keepout_limit(
            c, [(308., 2650.)], 25., 0.))
        # carriage vs the upper parts (up to 345): always overlap
        self.assertEqual(cnc_axis.keepout_limit(
            c, [(345., 2701.)], 25., 0.), 2701. - 25. - 125.)
        # beam vs the highest point 345: clear at 5 mm, meets at 30 mm
        self.assertIsNone(cnc_axis.keepout_limit(
            b, [(345., 2701.)], 25., 5.))
        self.assertEqual(cnc_axis.keepout_limit(
            b, [(345., 2701.)], 25., 30.), 2701. - 25. - 230.)

    def test_measured_clearance_lets_the_carriage_pass_the_rollers(self):
        # zgap 0: only the upper parts limit (2551), beyond X 2542
        self.assertEqual(cnc_axis.keepout_limit(
            self.GANTRY, self.CHUCK, 25., 0.), 2551.)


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


class LegacyGeometryTest(unittest.TestCase):
    OLD = {"axis_y": 625.0, "keepout": 1.0,
           "gantry": "308:125, 370:230",
           "chuck_parts": "308:2650, 345:2701"}

    def test_old_file_with_chuck_at_x0_loses_chuck_data(self):
        out = cnc_axis.drop_legacy_chuck(self.OLD, 1.0)
        self.assertEqual(out, {"axis_y": 625.0})

    def test_old_file_with_chuck_at_xmax_stays(self):
        self.assertEqual(cnc_axis.drop_legacy_chuck(self.OLD, 0.0), self.OLD)

    def test_new_file_stays(self):
        new = dict(self.OLD, chuck_side=1.0)
        self.assertEqual(cnc_axis.drop_legacy_chuck(new, 1.0), new)


if __name__ == '__main__':
    unittest.main()
