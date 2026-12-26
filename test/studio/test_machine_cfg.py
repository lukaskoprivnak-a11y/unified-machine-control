# -*- coding: utf-8 -*-
# machine.cfg is the one place of the dimensions of the machine: the move of
# the old places into it (v0.8.2 and v0.8.4-rc data), the messages of a wrong
# config (section, key, line, Slovak and English, typos)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import json
import os
import sys
import tempfile
import types
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(
    os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'link', 'studio'))
sys.path.insert(0, os.path.join(ROOT, 'klippy'))
import machine_cfg as M  # noqa: E402
import configfile  # noqa: E402

# a v0.8.2 config: the dimensions in [cnc_axis a], the chuck beyond X max
CFG_082 = """# my machine
[stepper_x]
position_max: 2700   # the travel

[cnc_axis a]   # the rotary axis
kind: rotary
role: rotary_a
# the dimensions of the bar axis
axis_y: 625
axis_height: 130
table_z: 0
max_radius: 85
chuck_parts: 308:2650, 345:2701
gantry: 308:125, 370:230
keepout: 1
table_x: 2500
table_y: 1250

[cnc_axis feed]
kind: linear

#*# <---- SAVE_CONFIG ---->
#*# DO NOT EDIT THIS BLOCK OR BELOW. The contents are auto-generated.
"""

# v0.8.4-rc: the chuck at X0 in the config, the JSON is stale (v0.8.2 values)
CFG_084 = CFG_082.replace('axis_y: 625', 'axis_y: 650').replace(
    'chuck_parts: 308:2650, 345:2701', 'chuck_side: 1\nchuck_parts: '
    '308:-112, 345:-60').replace('keepout: 1', 'keepout: 0')
JSON_OLD = {"axis_y": 625.0, "axis_height": 129.95, "table_z": 0.0,
            "keepout": 1.0, "gantry": "308:125, 370:230",
            "chuck_parts": "308:2650, 345:2701", "table_x": 2500.0}
PROFILE = {'table': {'x': 2500, 'y': 1250, 'grate': -3}, 'safeZ': 5,
           'plateThickness': 3,
           'axes': {'a': {'pivot': {'y': 650, 'z': 127}}},
           'chuck': {'side': 'x0', 'jawEnd': -112},
           'stops': {'height': 2, 'margin': 20, 'items': [
               {'edge': 'y0', 'pos': 833}, {'edge': 'x0', 'pos': 400}]}}


def row(rows, section, key):
    for r in rows:
        if r['section'] == section and r['key'] == key:
            return r
    raise AssertionError('no row %s.%s' % (section, key))


class MigrationTest(unittest.TestCase):
    def test_v082_values_move_into_the_new_sections(self):
        rows = M.build_rows(CFG_082)
        self.assertEqual(row(rows, 'table', 'size_x')['value'], 2500.)
        self.assertEqual(row(rows, 'chuck', 'axis_y')['value'], 625.)
        self.assertEqual(row(rows, 'chuck', 'axis_z')['value'], 130.)
        self.assertEqual(row(rows, 'chuck', 'side')['value'], 'right')
        self.assertEqual(row(rows, 'chuck', 'jaw_end')['value'], 2650.)
        self.assertEqual(row(rows, 'chuck', 'collision_check')['value'],
                         'True')

    def test_v084_stale_json_does_not_beat_the_config(self):
        # what the core really used in v0.8.4-rc: the config (the old JSON
        # has no chuck_side, so its chuck data were dropped)
        rows = M.build_rows(CFG_084, JSON_OLD)
        self.assertEqual(row(rows, 'chuck', 'side')['value'], 'left')
        self.assertEqual(row(rows, 'chuck', 'jaw_end')['value'], -60.)
        self.assertEqual(row(rows, 'chuck', 'collision_check')['value'],
                         'False')
        # but a value only the JSON has (measured) is the default and the
        # difference is shown
        r = row(rows, 'chuck', 'axis_y')
        self.assertEqual(r['value'], 625.)
        self.assertEqual(r['source'], 'json')
        self.assertTrue(r['conflict'])
        self.assertEqual(r['options']['cfg'], 650.)

    def test_profile_fills_what_the_core_never_knew(self):
        rows = M.build_rows(CFG_084, JSON_OLD, PROFILE)
        self.assertEqual(row(rows, 'plate_stop 1', 'position')['value'], 833.)
        self.assertEqual(row(rows, 'plate_stop 2', 'edge')['value'], 'x0')
        self.assertEqual(row(rows, 'table', 'grate_z')['options']['profile'],
                         -3.)
        self.assertTrue(row(rows, 'table', 'grate_z')['conflict'])

    def test_choice_picks_another_source(self):
        rows = M.build_rows(CFG_084, JSON_OLD, PROFILE)
        text = M.apply_to_text(CFG_084, rows, {'chuck.axis_y': 'cfg'})
        self.assertIn('axis_y: 650\n', text.split('[chuck]')[1])

    def test_apply_keeps_comments_and_comments_out_old_keys(self):
        rows = M.build_rows(CFG_082)
        new = M.apply_to_text(CFG_082, rows)
        self.assertIn('# my machine', new)
        self.assertIn('# the dimensions of the bar axis', new)
        self.assertIn('position_max: 2700   # the travel', new)
        self.assertIn('# moved to [table] / [chuck] by Unimo', new)
        sec = dict((n, new.split('\n')[a:b]) for n, a, b
                   in M.split_sections(new))
        # no live legacy key is left in [cnc_axis a]
        live = M.section_options(sec['cnc_axis a'])
        for k in M.MOVED_KEYS:
            self.assertNotIn(k, live)
        self.assertIn('table', sec)
        self.assertIn('chuck', sec)
        # the new sections stand before the SAVE_CONFIG block
        self.assertLess(new.index('[chuck]'), new.index('#*# <----'))
        self.assertTrue(M.migrated(new))

    def test_machine_without_axis_or_profile_has_nothing_to_move(self):
        self.assertEqual(M.build_rows('[stepper_x]\nposition_max: 10\n'), [])

    def test_files_backup_then_write_and_second_run_refused(self):
        with tempfile.TemporaryDirectory() as d:
            cfg = os.path.join(d, 'machine.cfg')
            js = os.path.join(d, 'cnc_axis_a.json')
            with open(cfg, 'w') as f:
                f.write(CFG_084)
            with open(js, 'w') as f:
                json.dump(JSON_OLD, f)
            a = M.analyse(cfg, js, PROFILE)
            self.assertTrue(a['needed'])
            self.assertTrue(a['sources']['json'])
            res = M.migrate(cfg, js, PROFILE, {}, os.path.join(d, 'bk'))
            with open(res['backup']) as f:
                self.assertEqual(f.read(), CFG_084)   # the backup is whole
            with open(cfg) as f:
                self.assertIn('[plate_stop 1]', f.read())
            self.assertTrue(os.path.exists(js), 'old files are not deleted')
            self.assertFalse(M.analyse(cfg, js, PROFILE)['needed'])
            with self.assertRaises(ValueError):
                M.migrate(cfg, js, PROFILE, {}, os.path.join(d, 'bk'))


class Printer:
    def __init__(self, path):
        self.path = path

    def get_start_args(self):
        return {'config_file': self.path}


class ConfigMessageTest(unittest.TestCase):
    def setUp(self):
        fd, self.path = tempfile.mkstemp(suffix='.cfg')
        with os.fdopen(fd, 'w') as f:
            f.write("[stepper_x]\nstep_pin: a\n\n[chuck]\nside: left\n"
                    "axis_yy: 650\n")

    def tearDown(self):
        os.unlink(self.path)

    def test_line_of_a_key_and_a_section(self):
        p = Printer(self.path)
        self.assertEqual(configfile.find_config_line(p, 'chuck'), 4)
        self.assertEqual(configfile.find_config_line(p, 'chuck', 'axis_yy'),
                         6)
        self.assertEqual(configfile.find_config_line(p, 'chuck', 'axis_y'),
                         None)

    def test_message_names_section_key_line_in_both_languages(self):
        e = configfile.config_error(
            Printer(self.path), 'chuck', 'axis_yy', "Neznámy kľúč",
            "Unknown option", configfile.close_name(
                'axis_yy', ['axis_y', 'axis_z', 'side']))
        msg = str(e)
        sk, en = msg.split(' || ')
        self.assertIn('[chuck] axis_yy', sk)
        self.assertIn('riadok 6', sk)
        self.assertIn('Možno: axis_y?', sk)
        self.assertIn('line 6', en)
        self.assertIn('Did you mean: axis_y?', en)


class RightsTest(unittest.TestCase):
    def test_operator_cannot_change_machine_cfg_or_update(self):
        import test_access_session as T
        t = T.ProtectionTest('test_admin_calls')
        t.setUp()
        for p in ('/server/studio_machine/migrate',
                  '/server/studio_machine/migration',
                  '/server/files/config/machine.cfg',
                  '/server/unimo_update/start',
                  '/server/studio_setup/scan'):
            self.assertIn(t.code(p, 'op'), (403,), p)
            self.assertEqual(t.code(p, 'adm'), 200, p)
        for g in ('CNC_AXIS_SAVE AXIS=a', 'CNC_AXIS_GEOMETRY AXIS=a Y=1',
                  'SAVE_CONFIG'):
            self.assertEqual(t.code('/printer/gcode/script', 'op',
                                    script=g), 403, g)


if __name__ == '__main__':
    unittest.main()
