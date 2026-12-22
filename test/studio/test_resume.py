# -*- coding: utf-8 -*-
# studio_resume: the program that continues an interrupted job
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import importlib.util
import math
import os
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
spec = importlib.util.spec_from_file_location(
    'studio_resume_mod',
    os.path.join(ROOT, 'link', 'components', 'studio_resume.py'))
R = importlib.util.module_from_spec(spec)
spec.loader.exec_module(R)

PROG = '''(Unimo CAM)
G21 G90 G17 G40 G94
SET_CNC_TOOL TOOL=torch MATERIAL="s235 3"
G0 X10 Y10
M3
G1 X50 Y10 F1500
G3 X60 Y20 I0 J10
G1 X60 Y40
M5
G0 X100 Y10
M3 S900
G1 X150 Y10
G1 X150 Y50
M5
G0 X0 Y0
M30
'''


def pos_of(text, needle, nth=0):
    i = -1
    for _ in range(nth + 1):
        i = text.index(needle, i + 1)
    return len(text[:i].encode())


def rec(text, needle, work, nth=0, **kw):
    d = {'line_pos': pos_of(text, needle, nth), 'work': list(work),
         'safe_height': 25.}
    d.update(kw)
    return d


def lines(res):
    return res['text'].strip().split('\n')


class ParseTest(unittest.TestCase):
    def test_name_of_the_continuation(self):
        self.assertEqual(R.safe_name('/x/Príruba 5 mm (2).gcode'),
                         'Príruba 5 mm (2)_resume.gcode')
        self.assertEqual(R.safe_name('/x/a_resume.gcode'), 'a_resume.gcode')
        self.assertEqual(R.safe_name('/x/a"b;c#d*.nc'), 'a_b_c_d_resume.gcode')
        self.assertEqual(R.safe_name('/x/_._.nc'), 'program_resume.gcode')

    def test_positions_and_state(self):
        segs = R.parse_program(PROG)
        kinds = [s.kind for s in segs]
        self.assertEqual(kinds[3:9], ['rapid', 'm3', 'line', 'arc', 'line',
                                      'm5'])
        s = segs[5]
        self.assertEqual(s.start, (10., 10., 0.))
        self.assertEqual(s.end, (50., 10., 0.))
        self.assertTrue(s.torch is True)
        self.assertEqual(segs[6].feed, 1500.)
        self.assertEqual(segs[6].center, (50., 20.))

    def test_byte_offsets_with_utf8(self):
        text = '(žltý)\nG0 X1 Y1\nG1 X2 Y2\n'
        segs = R.parse_program(text)
        self.assertEqual(segs[2].pos, len('(žltý)\nG0 X1 Y1\n'.encode()))
        self.assertEqual(R.line_index_at(segs, segs[2].pos + 3), 2)

    def test_inches_and_relative(self):
        segs = R.parse_program('G20 G91\nG1 X1 Y1 F10\nG1 X1\n')
        self.assertAlmostEqual(segs[1].end[0], 25.4)
        self.assertAlmostEqual(segs[2].end[0], 50.8)
        self.assertAlmostEqual(segs[2].feed, 254.)
        self.assertFalse(segs[2].absolute)

    def test_r_arc_centre(self):
        segs = R.parse_program('G90\nG0 X0 Y0\nG2 X10 Y0 R5\n')
        c = segs[2].center
        self.assertAlmostEqual(c[0], 5.)
        self.assertAlmostEqual(c[1], 0., places=6)
        segs = R.parse_program('G90\nG0 X0 Y0\nG3 X0 Y10 R10\n')
        c = segs[2].center
        self.assertAlmostEqual(math.hypot(c[0], c[1]), 10.)
        self.assertAlmostEqual(math.hypot(c[0] - 0, c[1] - 0), 10.)
        self.assertAlmostEqual(math.hypot(c[0] - 0, c[1] - 10), 10.)
        # counter-clockwise from (0,0) to (0,10): the short arc bulges to +x
        mid = R.point_at(segs[2], R.seg_length(segs[2]) / 2)
        self.assertGreater(mid[0], 0.)


class PointTest(unittest.TestCase):
    def test_on_a_line(self):
        res = R.build_resume(PROG, rec(PROG, 'G1 X60 Y40', (60, 30, 0)),
                             'point')
        t = lines(res)
        self.assertEqual(res['start'], {'x': 60., 'y': 30., 'safe_z': 25.})
        self.assertEqual(t[t.index('M5')], 'M5')       # torch off first
        self.assertEqual(t[t.index('G0 X60 Y30') - 1], 'G0 Z25')
        i = t.index('M3')                              # then light again
        self.assertEqual(t[i + 2], 'G1 X60 Y40')
        self.assertEqual(t[i + 1], 'F1500')
        self.assertIn('G0 X0 Y0', t)
        self.assertEqual(res['resume_line'], 9)
        self.assertEqual(res['interrupted_line'], 8)

    def test_setup_lines_are_replayed_but_not_moves(self):
        res = R.build_resume(PROG, rec(PROG, 'G1 X150 Y50', (150, 30, 0)),
                             'point')
        t = lines(res)
        self.assertIn('G21 G90 G17 G40 G94', t)
        self.assertIn('SET_CNC_TOOL TOOL=torch MATERIAL="s235 3"', t)
        self.assertNotIn('G0 X10 Y10', t)
        self.assertNotIn('G1 X50 Y10 F1500', t)
        # the second cut lights with its own M3 line (spindle word kept)
        self.assertIn('M3 S900', t)
        self.assertNotIn('M3', t)

    def test_on_an_arc_keeps_the_centre(self):
        # half way on the arc from (50,10) to (60,20) around (50,20)
        a = math.radians(-45)
        p = (50 + 10 * math.cos(a), 20 + 10 * math.sin(a), 0)
        res = R.build_resume(PROG, rec(PROG, 'G3 X60 Y20', p), 'point')
        t = lines(res)
        arc = [x for x in t if x.startswith('G3')][0]
        words = dict((w[0], float(w[1:])) for w in arc.split()[1:])
        self.assertAlmostEqual(words['X'], 60.)
        self.assertAlmostEqual(words['Y'], 20.)
        # the centre is still (50, 20): relative to the new start
        self.assertAlmostEqual(p[0] + words['I'], 50., places=3)
        self.assertAlmostEqual(p[1] + words['J'], 20., places=3)

    def test_clockwise_arc_and_full_circle(self):
        prog = 'G90\nG0 X10 Y0\nM3\nG2 X10 Y0 I-10 J0 F800\nM5\n'
        segs = R.parse_program(prog)
        self.assertAlmostEqual(R.seg_length(segs[3]), 2 * math.pi * 10)
        res = R.build_resume(prog, rec(prog, 'G2 X10', (-10, 0, 0)), 'point')
        arc = [x for x in lines(res) if x.startswith('G2')][0]
        # started on the far side: the remaining half circle from (-10,0)
        self.assertIn('X10', arc)
        self.assertIn('I10', arc)

    def test_interrupted_in_the_pierce_repeats_the_m3_line(self):
        res = R.build_resume(PROG, rec(PROG, 'M3 S900', (100, 10, 3.8)),
                             'point')
        t = lines(res)
        self.assertEqual(res['start']['x'], 100.)
        self.assertEqual(t.count('M3 S900'), 1)
        self.assertTrue(res['torch'])
        self.assertEqual(res['resume_line'], 11)

    def test_interrupted_in_a_travel_move(self):
        res = R.build_resume(PROG, rec(PROG, 'G0 X100 Y10', (80, 10, 25)),
                             'point')
        t = lines(res)
        self.assertEqual(res['start']['x'], 60.)
        self.assertFalse(res['torch'])
        self.assertIn('G0 X100 Y10', t)

    def test_off_path_warns(self):
        res = R.build_resume(PROG, rec(PROG, 'G1 X60 Y40', (70, 30, 0)),
                             'point')
        self.assertIn('off_path', res['warnings'])
        self.assertEqual(res['start']['x'], 60.)       # projected


class BackTest(unittest.TestCase):
    def test_back_on_the_same_line(self):
        res = R.build_resume(PROG, rec(PROG, 'G1 X60 Y40', (60, 30, 0)),
                             'back', back_mm=5)
        self.assertEqual((res['start']['x'], res['start']['y']), (60., 25.))
        self.assertEqual(res['back_used'], 5.)
        self.assertTrue(res['torch'])

    def test_back_over_an_arc(self):
        res = R.build_resume(PROG, rec(PROG, 'G1 X60 Y40', (60, 30, 0)),
                             'back', back_mm=30)
        t = lines(res)
        self.assertAlmostEqual(res['start']['x'], 45.708, places=3)
        self.assertEqual(res['start']['y'], 10.)
        i = t.index('G1 X50 Y10')
        self.assertIn('G3 X60 Y20 I0 J10', t[i:])
        self.assertIn('G1 X60 Y40', t[i:])

    def test_back_ends_at_the_pierce_point(self):
        res = R.build_resume(PROG, rec(PROG, 'G1 X60 Y40', (60, 30, 0)),
                             'back', back_mm=500)
        t = lines(res)
        self.assertEqual((res['start']['x'], res['start']['y']), (10., 10.))
        self.assertAlmostEqual(res['back_used'], 65.708, places=3)
        self.assertEqual(t.count('M3'), 1)
        self.assertIn('G1 X50 Y10 F1500', t)

    def test_back_never_crosses_into_the_previous_cut(self):
        res = R.build_resume(PROG, rec(PROG, 'G1 X150 Y10', (120, 10, 0)),
                             'back', back_mm=200)
        self.assertEqual((res['start']['x'], res['start']['y']), (100., 10.))
        self.assertAlmostEqual(res['back_used'], 20.)

    def test_zero_back_is_point(self):
        a = R.build_resume(PROG, rec(PROG, 'G1 X60 Y40', (60, 30, 0)),
                           'back', back_mm=0)
        b = R.build_resume(PROG, rec(PROG, 'G1 X60 Y40', (60, 30, 0)),
                           'point')
        self.assertEqual(a['text'].split('\n')[1:], b['text'].split('\n')[1:])


class LineTest(unittest.TestCase):
    def test_start_of_a_part(self):
        res = R.build_resume(PROG, {'line_pos': 0, 'safe_height': 25.},
                             'line', line=11)
        t = lines(res)
        self.assertEqual(res['start']['x'], 100.)
        self.assertIn('M3 S900', t)
        self.assertEqual(res['resume_line'], 11)
        self.assertNotIn('G1 X50 Y10 F1500', t)

    def test_part_goes_straight_to_its_pierce(self):
        prog = ('G21 G90\n(1: A)\nG0 X10 Y10\nM3\nG1 X50 Y10 F900\nM5\n'
                '(2: B)\nG0 X100 Y20\nM3\nG1 X150 Y20\nM5\n')
        res = R.build_resume(prog, {'line_pos': 0, 'safe_height': 25.},
                             'line', line=7)
        t = lines(res)
        self.assertEqual((res['start']['x'], res['start']['y']), (100., 20.))
        self.assertNotIn('G0 X50 Y10', t)
        self.assertEqual(t.count('M3'), 1)
        self.assertTrue(res['torch_later'])

    def test_part_in_relative_mode_keeps_the_real_start(self):
        prog = 'G91\nG0 X10 Y10\nM5\n(2: B)\nG0 X5 Y0\nM3\nG1 X9\nM5\n'
        res = R.build_resume(prog, {'line_pos': 0, 'safe_height': 25.},
                             'line', line=4)
        self.assertEqual((res['start']['x'], res['start']['y']), (10., 10.))

    def test_in_the_middle_of_a_cut_lights_the_torch_again(self):
        res = R.build_resume(PROG, {'line_pos': 0, 'safe_height': 25.},
                             'line', line=8)
        t = lines(res)
        self.assertEqual((res['start']['x'], res['start']['y']), (60., 20.))
        self.assertIn('M3', t)
        self.assertLess(t.index('M3'), t.index('G1 X60 Y40'))

    def test_out_of_range(self):
        with self.assertRaises(ValueError):
            R.build_resume(PROG, {'line_pos': 0}, 'line', line=999)


class ModalTest(unittest.TestCase):
    def test_relative_mode_is_restored(self):
        prog = ('G90\nG0 X0 Y0\nM3\nG91\nG1 X10 Y0 F500\nG1 X10 Y0\n'
                'G1 X10 Y0\nM5\n')
        res = R.build_resume(prog, rec(prog, 'G1 X10 Y0', (15, 0, 0), 1),
                             'point')
        t = lines(res)
        # the partial move is absolute, then G91 before the next line
        last = len(t) - 1 - t[::-1].index('G91')
        self.assertIn('G1 X20 Y0', t)
        self.assertLess(t.index('G1 X20 Y0'), last)
        self.assertEqual(t[last + 1], 'G1 X10 Y0')

    def test_modal_g_word_is_added_when_missing(self):
        prog = 'G90\nG0 X0 Y0\nM3\nG1 X10 Y0 F500\nX20 Y0\nX30 Y0\nM5\n'
        res = R.build_resume(prog, rec(prog, 'X20 Y0', (15, 0, 0)), 'line',
                             line=6)
        t = lines(res)
        self.assertIn('G1 X30 Y0', t)

    def test_inch_program_emits_inches(self):
        prog = 'G20 G90\nG0 X0 Y0\nM3\nG1 X4 Y0 F20\nM5\n'
        res = R.build_resume(prog, rec(prog, 'G1 X4', (50.8, 0, 0)),
                             'point')
        t = lines(res)
        self.assertIn('G0 X2 Y0', t)
        self.assertIn('G1 X4 Y0', t)

    def test_no_safe_z_is_reported(self):
        res = R.build_resume(PROG, {'line_pos': pos_of(PROG, 'G1 X60 Y40'),
                                    'work': [60, 30, 0]}, 'point')
        self.assertIn('no_safe_z', res['warnings'])
        self.assertFalse(any(x.startswith('G0 Z') for x in lines(res)))

    def test_program_safe_z_is_used(self):
        prog = 'G90\nG0 Z30\nG0 X0 Y0\nM3\nG1 X10 Y0 F500\nM5\n'
        res = R.build_resume(prog, rec(prog, 'G1 X10', (5, 0, 0)), 'point')
        self.assertIn('G0 Z30', lines(res))

    def test_given_safe_z_wins(self):
        res = R.build_resume(PROG, rec(PROG, 'G1 X60 Y40', (60, 30, 0)),
                             'point', safe_z=40)
        self.assertIn('G0 Z40', lines(res))


class RoundTripTest(unittest.TestCase):
    def test_remaining_path_is_the_original_one(self):
        # the resumed program ends where the original does, with the same
        # cutting segments after the start point
        for mode, kw in (('point', {}), ('back', {'back_mm': 12})):
            res = R.build_resume(PROG, rec(PROG, 'G1 X60 Y40', (60, 30, 0)),
                                 mode, **kw)
            new = R.parse_program(res['text'])
            old = R.parse_program(PROG)
            self.assertEqual(new[-2].end[:2], old[-2].end[:2])
            ends_new = [s.end[:2] for s in new if s.kind in ('line', 'arc')]
            ends_old = [s.end[:2] for s in old if s.kind in ('line', 'arc')]
            self.assertEqual(ends_new[-2:], ends_old[-2:])


class FusionProgramTest(unittest.TestCase):
    # programs of the Fusion post (studio/app/post/unimo-plasma.cps)
    def setUp(self):
        with open(os.path.join(ROOT, 'test', 'klippy', 'cnc_program',
                               'fusion_unimo_plate.nc')) as f:
            self.prog = f.read()

    def test_every_cut_is_in_the_list_of_parts(self):
        self.assertEqual([(p['no'], p['label'])
                          for p in R.list_parts(self.prog)],
                         [(1, 'Otvory D20 vnutorne cut 1'),
                          (2, 'Otvory D20 vnutorne cut 2'),
                          (3, 'Obrys cut 1')])

    def test_resume_inside_an_arc(self):
        # the second half of the second hole, a quarter turn before its end
        res = R.build_resume(self.prog, rec(
            self.prog, 'G3 X179.25 Y30', (170, 20.75, 0)), 'point')
        out = lines(res)
        self.assertIn('G3 X179.25 Y30 I0 J9.25',
                      [' '.join(w for w in x.split() if w[0] != 'F')
                       for x in out])
        self.assertEqual(out.count('M3'), 2)


if __name__ == '__main__':
    unittest.main()
