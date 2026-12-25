# -*- coding: utf-8 -*-
# Work log: database, program analysis, run tracking, CSV, consumables
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import importlib.util
import os
import sqlite3
import tempfile
import time
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
spec = importlib.util.spec_from_file_location(
    'studio_history_mod',
    os.path.join(ROOT, 'link', 'components', 'studio_history.py'))
H = importlib.util.module_from_spec(spec)
spec.loader.exec_module(H)

PROFILE_PROGRAM = '''; UNIMO-PROFILE {"type": "profile", "kind": "tube"}
G21 G90 G17 G94
; cut: A1
M3
CNC_PATH X=1 Y=0 Z=5 A=1 S=10 F=3000
CNC_PATH X=2 Y=0 Z=5 A=2 S=5 F=3000
M5
; piece: rura 1
; cut: A2
CNC_PATH X=9 Z=9 F=9000
M3
CNC_PATH X=3 Y=0 Z=5 A=3 S=20 F=3000
M5
; piece: rura 2
M30
'''

PROGRAM = """(Unimo CAM 2026-12-21)
G21 G90 G17 G40 G94
(1: flange-160 outline)
G0 X10 Y10
M3
G1 X110 Y10 F1500
G1 X110 Y60
M5
(2: flange-160 hole 1)
G0 X20 Y20
M3
G2 X20 Y20 I10 J0
M5
(3: flange-160 outline)
G0 X200 Y10
M3
G1 X300 Y10
M5
G0 X0 Y0
M30
"""


class ProfileProgram(unittest.TestCase):
    def test_profile_pieces_and_length_on_the_surface(self):
        i = H.ProgramInfo(PROFILE_PROGRAM)
        self.assertTrue(i.profile)
        self.assertEqual(i.pieces, 2)
        self.assertEqual(i.parts_text(), 'rura 1, rura 2')
        self.assertEqual(i.cum_len[-1], 35.)      # the torch on only
        self.assertEqual(i.cum_pierce[-1], 2)
        # a stopped run: the pieces up to the position (the real ones)
        pos = sum(len(x.encode()) + 1 for x in
                  PROFILE_PROGRAM.split('\n')[:10])
        self.assertEqual(i.pieces_at(pos, False), 1)
        self.assertEqual(i.pieces_at(0, False), 0)
        self.assertEqual(i.pieces_at(pos, True), 2)


class Clock:
    def __init__(self, t=1_800_000_000.):
        self.t = t

    def __call__(self):
        return self.t

    def adv(self, s):
        self.t += s
        return self.t


def tracker(db=None, clock=None, program=PROGRAM):
    db = db or H.HistoryDB(':memory:')
    clock = clock or Clock()
    tr = H.RunTracker(db, clock, 'plasma')
    info = H.ProgramInfo(program) if program else None
    tr.load_program = lambda name: info
    return tr, db, clock


class Program(unittest.TestCase):
    def test_pieces_parts_lines(self):
        i = H.ProgramInfo(PROGRAM)
        self.assertEqual(i.pieces, 2)
        self.assertEqual(i.parts, {'flange-160': 2})
        self.assertEqual(i.parts_text(), 'flange-160 x2')
        self.assertEqual(i.total_lines, len(PROGRAM.splitlines()))

    def test_length_and_pierces(self):
        i = H.ProgramInfo(PROGRAM)
        p, ln = i.stats_at(None, True)
        self.assertEqual(p, 3)
        # 100 + 50 + full circle r=10 (62.83) + 100
        self.assertAlmostEqual(ln, 100 + 50 + 2 * 3.14159265 * 10 + 100, 2)

    def test_position_gives_line_and_partial_stats(self):
        i = H.ProgramInfo(PROGRAM)
        pos = PROGRAM.index('G1 X110 Y60')
        self.assertEqual(PROGRAM.splitlines()[i.line_at(pos) - 1],
                         'G1 X110 Y60')
        p, ln = i.stats_at(pos, False)
        self.assertEqual(p, 1)
        self.assertAlmostEqual(ln, 100, 3)

    def test_inches_and_relative(self):
        i = H.ProgramInfo('G20\nG91\nM3\nG1 X1\nG1 Y1\nM5\n')
        self.assertAlmostEqual(i.stats_at(None, True)[1], 50.8, 3)

    def test_unicode_offsets_are_bytes(self):
        text = '(Zákazka č. 5)\nG0 X0 Y0\nM3\nG1 X10\nM5\n'
        i = H.ProgramInfo(text)
        pos = len(text.encode('utf-8')) - len('M5\n')
        self.assertEqual(i.line_at(pos), 5)


class Db(unittest.TestCase):
    def test_filters_search_and_paging(self):
        db = H.HistoryDB(':memory:')
        for k in range(5):
            db.insert_run(start_ts=1000 + k, job_no='J%d' % (k % 2),
                          operator='anna' if k % 2 else 'peter',
                          filename='f%d.nc' % k, result='completed',
                          note='100% ok_' if k == 0 else '')
        rows, total = db.list_runs({}, 2, 0)
        self.assertEqual((len(rows), total), (2, 5))
        self.assertEqual(rows[0]['start_ts'], 1004)        # newest first
        self.assertEqual(db.list_runs({'job': 'J1'})[1], 2)
        self.assertEqual(db.list_runs({'operator': 'peter'})[1], 3)
        self.assertEqual(db.list_runs({'from': 1002, 'to': 1004})[1], 2)
        self.assertEqual(db.list_runs({'q': 'f3'})[1], 1)
        self.assertEqual(db.list_runs({'q': '100%'})[1], 1)    # no wildcard
        self.assertEqual(db.list_runs({'q': '%'})[1], 1)
        self.assertEqual(db.list_runs({'q': 'nothing'})[1], 0)

    def test_delete_keeps_running(self):
        db = H.HistoryDB(':memory:')
        a = db.insert_run(start_ts=1, result='completed')
        b = db.insert_run(start_ts=2, result='running')
        self.assertEqual(db.delete_runs([a, b]), 1)
        self.assertIsNotNone(db.get_run(b))

    def test_interrupted_after_restart(self):
        db = H.HistoryDB(':memory:')
        b = db.insert_run(start_ts=10, duration_s=5, result='running')
        self.assertEqual(db.mark_interrupted(), 1)
        r = db.get_run(b)
        self.assertEqual(r['result'], 'interrupted')
        self.assertEqual(r['end_ts'], 15)

    def test_settings_validation(self):
        db = H.HistoryDB(':memory:')
        self.assertTrue(db.settings()['ask_job'])
        s = db.set_settings({'electrode_pierces': 1000, 'ask_job': False,
                             'shift_hours': 7.5})
        self.assertEqual((s['electrode_pierces'], s['ask_job'],
                          s['shift_hours']), (1000, False, 7.5))
        with self.assertRaises(ValueError):
            db.set_settings({'nozzle_pierces': -1})
        with self.assertRaises(ValueError):
            db.set_settings({'evil': 1})

    def test_persistent_file_and_backup_snapshot(self):
        with tempfile.TemporaryDirectory() as d:
            db = H.HistoryDB(os.path.join(d, 'h', 'history.sqlite3'))
            db.insert_run(start_ts=1, job_no='A', result='completed')
            dest = os.path.join(d, 'config', 'unimo_backups', 'x.sqlite3')
            db.backup_to(dest)
            c = sqlite3.connect(dest)
            self.assertEqual(c.execute('SELECT job_no FROM runs')
                             .fetchone()[0], 'A')
            c.close()
            db2 = H.HistoryDB(os.path.join(d, 'h', 'history.sqlite3'))
            self.assertEqual(db2.list_runs({})[1], 1)

    def test_restore_from_snapshot(self):
        with tempfile.TemporaryDirectory() as d:
            db = H.HistoryDB(os.path.join(d, 'h.sqlite3'))
            db.insert_run(start_ts=1, job_no='A', result='completed')
            db.insert_run(start_ts=2, job_no='B', result='completed')
            snap = os.path.join(d, 's.sqlite3')
            db.backup_to(snap)
            db.insert_run(start_ts=3, job_no='C', result='completed')
            db.replace(['nozzle'], 'x', '', 5.)
            self.assertEqual(db.restore_from(snap), 2)
            self.assertEqual(db.list_runs({})[1], 2)
            self.assertEqual(db.consumable_events(), [])
            db.insert_run(start_ts=4, result='completed')   # still usable
            bad = os.path.join(d, 'bad.sqlite3')
            c = sqlite3.connect(bad)
            c.execute('CREATE TABLE x(a)')
            c.commit()
            c.close()
            with self.assertRaises(ValueError):
                db.restore_from(bad)

    def test_quotes_and_rates(self):
        db = H.HistoryDB(':memory:')
        self.assertIsNone(db.rates())
        db.set_rates({'hour': 60})
        db.set_rates({'hour': 70, 'firm': {'name': 'Dielňa'}})
        self.assertEqual(db.rates()['hour'], 70)
        q = {'job_no': 'Z-1', 'calc': {'price': 10}, 'actual': 'x'}
        self.assertTrue(db.save_quote(q, 'Admin', 100.))
        q2 = dict(q, calc={'price': 20})
        self.assertFalse(db.save_quote(q2, 'Admin', 200.))
        self.assertEqual(db.quotes()[0]['calc']['price'], 10)
        self.assertTrue(db.save_quote(q2, 'Admin', 200., True))
        self.assertEqual(len(db.quotes()), 1)
        self.assertEqual(db.quotes()[0]['calc']['price'], 20)
        for bad in (None, [], {}, {'job_no': ' ', 'calc': {}},
                    {'job_no': 'a'}, {'job_no': 'a' * 61, 'calc': {}},
                    {'job_no': 'a', 'calc': {'x': float('nan')}},
                    {'job_no': 'a', 'calc': {}, 'note': 'x' * 200000}):
            with self.assertRaises(ValueError):
                db.save_quote(bad, '', 1.)
        self.assertEqual(len(db.quotes()), 1)
        self.assertTrue(db.delete_quote('Z-1'))
        self.assertFalse(db.delete_quote('Z-1'))

    def test_quote_against_the_runs_of_its_job(self):
        db = H.HistoryDB(':memory:')
        db.save_quote({'job_no': 'Z-1', 'calc': {}}, '', 1.)
        db.save_quote({'job_no': 'Z-2', 'calc': {}}, '', 2.)
        run = dict(start_ts=1, duration_s=100, arc_s=40, pierces=5,
                   pieces=2, cut_len_mm=1000)
        db.insert_run(job_no='Z-1', result='completed', **run)
        db.insert_run(job_no='Z-1', result='aborted', **run)
        db.insert_run(job_no='Z-1', result='running', **run)
        db.insert_run(job_no='Z-1', result='completed', source='seed',
                      **run)
        db.insert_run(job_no='other', result='completed', **run)
        got = {q['job_no']: q['actual'] for q in db.quotes()}
        self.assertEqual(got['Z-1']['runs'], 2)
        self.assertEqual(got['Z-1']['duration_s'], 200)
        self.assertEqual(got['Z-1']['pierces'], 10)
        self.assertEqual(got['Z-1']['pieces'], 2)    # only the finished run
        self.assertEqual(got['Z-2']['runs'], 0)
        self.assertEqual(got['Z-2']['duration_s'], 0)

    def test_quotes_are_in_the_snapshot_and_old_snapshots_restore(self):
        with tempfile.TemporaryDirectory() as d:
            db = H.HistoryDB(os.path.join(d, 'h.sqlite3'))
            db.save_quote({'job_no': 'Z-1', 'calc': {}}, '', 1.)
            db.set_rates({'hour': 5})
            snap = os.path.join(d, 's.sqlite3')
            db.backup_to(snap)
            db.delete_quote('Z-1')
            db.set_rates({'hour': 6})
            db.restore_from(snap)
            self.assertEqual(len(db.quotes()), 1)
            self.assertEqual(db.rates(), {'hour': 5})
            c = sqlite3.connect(snap)       # made before the quotes came
            c.execute('DROP TABLE cost_quotes')
            c.execute('DROP TABLE cost_rates')
            c.commit()
            c.close()
            db.restore_from(snap)
            self.assertEqual(db.quotes(), [])
            self.assertIsNone(db.rates())
            db.save_quote({'job_no': 'Z-2', 'calc': {}}, '', 1.)

    def test_offer_numbers_are_never_given_twice(self):
        t26 = time.mktime((2026, 12, 31, 23, 0, 0, 0, 0, -1))
        t27 = time.mktime((2027, 1, 1, 1, 0, 0, 0, 0, -1))
        with tempfile.TemporaryDirectory() as d:
            db = H.HistoryDB(os.path.join(d, 'h.sqlite3'))
            num = lambda i: db.offer(i)['number']
            new = lambda ts: db.save_offer({'items': []}, 'A', ts)
            a = new(t26)
            self.assertEqual(num(a), 'CP-2026-001')
            snap = os.path.join(d, 's.sqlite3')
            db.backup_to(snap)
            b = new(t26)
            self.assertEqual(num(b), 'CP-2026-002')
            self.assertTrue(db.delete_offer(b))        # the number is gone
            c = new(t26)
            self.assertEqual(num(c), 'CP-2026-003')
            self.assertEqual(num(new(t27)), 'CP-2027-001')   # a new year
            # an older backup does not bring the numbers back
            db.restore_from(snap)
            self.assertEqual(len(db.offers()), 1)
            self.assertEqual(num(new(t26)), 'CP-2026-004')
            # a changed prefix, the first number set by the admin
            db.set_company({'prefix': 'P/N ', 'next_year': 2026,
                            'next_n': 20})
            self.assertEqual(num(new(t26)), 'PN-2026-020')
            self.assertEqual(num(new(t26)), 'PN-2026-021')
            self.assertEqual(num(new(t27)), 'PN-2027-002')
            db.set_company({'prefix': 'CP', 'next_year': 2026, 'next_n': 1})
            self.assertEqual(num(new(t26)), 'CP-2026-022')

    def test_sent_offer_is_fixed_and_changes_make_versions(self):
        db = H.HistoryDB(':memory:')
        o = {'items': [{'name': 'x'}], 'note': 'one'}
        i = db.save_offer(o, 'A', 1.)
        self.assertEqual(db.offer(i)['state'], 'draft')
        self.assertEqual(db.offer(i)['job_no'], db.offer(i)['number'])
        db.save_offer(dict(o, id=i, note='two', job_no='Z-1',
                           number='CP-1', state='accepted'), 'A', 2.)
        got = db.offer(i)
        self.assertEqual((got['note'], got['job_no'], got['state']),
                         ('two', 'Z-1', 'draft'))
        self.assertNotEqual(got['number'], 'CP-1')
        for bad in ('sent', 'accepted'):       # only through save_offer
            with self.assertRaises(ValueError):
                db.set_offer_state(i, bad)
        with self.assertRaises(ValueError):
            db.save_offer(dict(o, id=i), 'A', 3., send=True)
        self.assertEqual(db.offer(i)['state'], 'draft')
        f = {'name': 'Firma', 'logo': {'jpeg': 'AAA'}}
        db.save_offer(dict(o, id=i, frozen=f), 'A', 3., send=True)
        with self.assertRaises(ValueError):
            db.save_offer(dict(o, id=i, note='x'), 'A', 4.)
        self.assertFalse(db.delete_offer(i))
        self.assertEqual(db.offer(i)['frozen'], f)
        self.assertNotIn('logo', db.offers()[0]['frozen'])
        db.set_offer_state(i, 'accepted')
        for bad in ('draft', 'replaced', 'x'):
            with self.assertRaises(ValueError):
                db.set_offer_state(i, bad)
        v = db.new_offer_version(i, 'A', 5.)
        self.assertEqual(db.new_offer_version(i, 'A', 5.), v)
        n = db.offer(v)
        self.assertEqual((n['version'], n['state'], n['number']),
                         (2, 'draft', got['number']))
        self.assertNotIn('frozen', n)
        self.assertEqual(db.offer(i)['state'], 'accepted')
        db.save_offer(dict(o, id=v, frozen=f), 'A', 6., send=True)
        self.assertEqual(db.offer(i)['state'], 'replaced')
        self.assertEqual(db.offer(i)['frozen'], f)
        self.assertEqual([x['version'] for x in db.offers()], [2, 1])
        for bad in (None, [], {}, {'items': 1}, {'items': [], 'id': 999}):
            with self.assertRaises(ValueError):
                db.save_offer(bad, 'A', 7.)

    def test_customers_company_and_an_older_snapshot(self):
        with tempfile.TemporaryDirectory() as d:
            db = H.HistoryDB(os.path.join(d, 'h.sqlite3'))
            b = db.save_customer({'name': 'Beta'})
            a = db.save_customer({'name': 'alfa', 'ico': '1'})
            self.assertEqual([c['name'] for c in db.customers()],
                             ['alfa', 'Beta'])
            db.save_customer({'id': a, 'name': 'Alfa', 'ico': '2'})
            self.assertEqual(db.customers()[0], {'id': a, 'name': 'Alfa',
                                                 'ico': '2'})
            for bad in ({}, {'name': ' '}, {'name': 'x', 'id': 99}, None):
                with self.assertRaises(ValueError):
                    db.save_customer(bad)
            self.assertTrue(db.delete_customer(b))
            db.set_company({'name': 'Firma'})
            db.save_offer({'items': []}, 'A', 1.)
            snap = os.path.join(d, 's.sqlite3')
            db.backup_to(snap)
            db.set_company({'name': 'x'})
            db.delete_customer(a)
            db.restore_from(snap)
            self.assertEqual(db.company(), {'name': 'Firma'})
            self.assertEqual(len(db.customers()), 1)
            self.assertEqual(len(db.offers()), 1)
            c = sqlite3.connect(snap)         # made before the offers came
            for t in ('company', 'customers', 'offers', 'numbers'):
                c.execute('DROP TABLE cost_' + t)
            c.commit()
            c.close()
            db.restore_from(snap)
            self.assertEqual((db.company(), db.offers()), (None, []))
            i = db.save_offer({'items': []}, 'A', 1.)
            self.assertTrue(db.offer(i)['number'].endswith('-002'))

    def test_rates_and_quotes_stay_out_of_a_verbose_log(self):
        for n in ('server.studio_history.post_cost_rates',
                  'server.studio_history.get_cost_quotes',
                  '/server/studio_history/cost_rates',
                  'server.studio_history.post_cost_offers',
                  'server.studio_history.cost_offer_state',
                  'server.studio_history.get_cost_customers',
                  'server.studio_history.post_cost_company',
                  'server.studio_access.login'):
            self.assertTrue(H.is_private_call(n), n)
        for n in ('server.studio_history.runs', 'printer.info', None):
            self.assertFalse(H.is_private_call(n), n)
        req = {'method': 'server.studio_history.post_cost_rates', 'id': 1,
               'params': {'rates': {'hour': 77}}}
        self.assertNotIn('77', str(H.private_request(req)))
        self.assertEqual(req['params']['rates']['hour'], 77)   # a copy
        for r in ({'rates': {'hour': 77}}, {'quotes': [77]}, {'token': 77},
                  {'company': 77, 'next_number': 'x'}, {'customers': [77]},
                  {'offers': [77]}, {'offer': {'x': 77}}):
            self.assertNotIn('77', str(H.private_response(
                {'id': 1, 'result': r})))
        plain = {'id': 1, 'result': {'runs': [77]}}
        self.assertIs(H.private_response(plain), plain)

    def test_summaries(self):
        db = H.HistoryDB(':memory:')
        day = 1_800_000_000.
        for k, (job, mat, th, dur, cut, pcs) in enumerate([
                ('A', 'S235', 5, 600, 400, 3), ('A', 'S235', 5, 300, 200, 2),
                ('A', 'S355', 8, 100, 60, 1), ('', 'S235', 5, 50, 30, 1)]):
            db.insert_run(start_ts=day + k * 86400 * 0 + k, job_no=job,
                          material=mat, thickness=th, duration_s=dur,
                          cut_s=cut, pieces=pcs, cut_len_mm=1000 * pcs,
                          result='completed')
        rows = db.summary_jobs({})
        a = [r for r in rows if r['job_no'] == 'A'][0]
        self.assertEqual((a['runs'], a['duration_s'], a['pieces']),
                         (3, 1000, 6))
        self.assertEqual({(m['material'], m['thickness'])
                          for m in a['materials']},
                         {('S235', 5), ('S355', 8)})
        per = db.summary_period({}, 'day')
        self.assertEqual(sum(r['runs'] for r in per), 4)


class Tracking(unittest.TestCase):
    def feed_start(self, tr, clock, tool_phase='off'):
        tr.feed({'print_stats': {'state': 'printing',
                                 'filename': 'job.nc'},
                 'virtual_sdcard': {'file_position': 0},
                 'cnc_tool plasma': {'phase': tool_phase,
                                     'pierce_count': 100,
                                     'material': 'S235 5 mm'},
                 'cnc_safety': {'state': 'ready', 'reason': None}})

    def test_complete_run_with_times(self):
        tr, db, clock = tracker()
        tr.prepare({'job_no': 'Z-42', 'operator': 'anna', 'thickness': 5})
        self.feed_start(tr, clock)
        self.assertTrue(tr.running())
        clock.adv(10)
        tr.feed({'cnc_tool plasma': {'phase': 'piercing'}})
        clock.adv(2)
        tr.feed({'cnc_tool plasma': {'phase': 'cutting',
                                     'pierce_count': 101}})
        clock.adv(30)
        tr.feed({'print_stats': {'state': 'paused'},
                 'cnc_tool plasma': {'phase': 'held'}})
        clock.adv(20)
        tr.feed({'print_stats': {'state': 'printing'},
                 'cnc_tool plasma': {'phase': 'cutting'}})
        clock.adv(8)
        tr.feed({'cnc_tool plasma': {'phase': 'off', 'pierce_count': 103}})
        clock.adv(5)
        tr.feed({'print_stats': {'state': 'complete'}})
        self.assertFalse(tr.running())
        r = db.list_runs({})[0][0]
        self.assertEqual(r['result'], 'completed')
        self.assertEqual((r['operator'], r['job_no']), ('anna', 'Z-42'))
        self.assertEqual(r['duration_s'], 75)
        self.assertEqual(r['cut_s'], 38)
        self.assertEqual(r['arc_s'], 60)
        self.assertEqual(r['paused_s'], 20)
        self.assertEqual(r['pierces'], 3)               # 103 - 100
        self.assertEqual(r['pieces'], 2)
        self.assertEqual(r['parts'], 'flange-160 x2')
        self.assertEqual(r['filename'], 'job.nc')
        self.assertEqual(r['material'], 'S235 5 mm')
        self.assertEqual(r['thickness'], 5)
        self.assertAlmostEqual(r['cut_len_mm'], 312.83, 1)
        self.assertEqual(r['end_line'], r['total_lines'])

    def test_material_thickness_from_library(self):
        tr, db, clock = tracker()
        tr.materials = lambda: [{'name': 'S235 5 mm', 'thickness': 5.0}]
        self.feed_start(tr, clock)
        tr.feed({'print_stats': {'state': 'complete'}})
        self.assertEqual(db.list_runs({})[0][0]['thickness'], 5.0)

    def test_aborted(self):
        tr, db, clock = tracker()
        self.feed_start(tr, clock)
        clock.adv(7)
        tr.feed({'print_stats': {'state': 'cancelled'}})
        r = db.list_runs({})[0][0]
        self.assertEqual((r['result'], r['duration_s']), ('aborted', 7))

    def test_estop_records_time_and_line(self):
        tr, db, clock = tracker()
        self.feed_start(tr, clock)
        pos = PROGRAM.index('G1 X110 Y60')
        clock.adv(12)
        tr.feed({'virtual_sdcard': {'file_position': pos},
                 'cnc_tool plasma': {'phase': 'cutting'}})
        clock.adv(3)
        tr.shutdown('Emergency stop requested (E-stop)')
        r = db.list_runs({})[0][0]
        self.assertEqual(r['result'], 'estop')
        self.assertEqual(r['duration_s'], 15)
        self.assertEqual(PROGRAM.splitlines()[r['end_line'] - 1],
                         'G1 X110 Y60')
        self.assertIn('E-stop', r['detail'])
        self.assertEqual(r['cut_s'], 3)

    def test_estop_of_the_interface(self):
        # the core only says "webhooks request": no fault, and no such words
        tr, db, clock = tracker()
        self.feed_start(tr, clock)
        clock.adv(3)
        tr.shutdown('Shutdown due to webhooks request\nOnce the underlying')
        r = db.list_runs({})[0][0]
        self.assertEqual((r['result'], r['detail']), ('estop', 'E-STOP'))

    def test_error_state_with_estop_alarm(self):
        tr, db, clock = tracker()
        self.feed_start(tr, clock)
        tr.feed({'cnc_safety': {'state': 'estop', 'reason': 'E-stop pin'},
                 'print_stats': {'state': 'error'}})
        self.assertEqual(db.list_runs({})[0][0]['result'], 'estop')
        tr, db, clock = tracker()
        self.feed_start(tr, clock)
        tr.feed({'print_stats': {'state': 'error', 'message': 'Move out'}})
        r = db.list_runs({})[0][0]
        self.assertEqual((r['result'], r['detail']), ('error', 'Move out'))

    def test_shutdown_without_run_is_ignored(self):
        tr, db, clock = tracker()
        tr.shutdown('x')
        self.assertEqual(db.list_runs({})[1], 0)

    def test_checkpoint_and_live(self):
        tr, db, clock = tracker()
        self.feed_start(tr, clock, 'cutting')
        clock.adv(20)
        tr.checkpoint()
        r = db.list_runs({})[0][0]
        self.assertEqual((r['result'], r['duration_s'], r['cut_s']),
                         ('running', 20, 20))
        clock.adv(5)
        self.assertEqual(tr.live()['duration_s'], 25)

    def test_pending_prepare_expires(self):
        tr, db, clock = tracker()
        tr.prepare({'job_no': 'OLD', 'operator': 'x'})
        clock.adv(H.PENDING_TTL + 1)
        self.feed_start(tr, clock)
        self.assertEqual(db.list_runs({})[0][0]['job_no'], '')

    def test_without_tool_pierces_from_program(self):
        tr, db, clock = tracker()
        tr.feed({'print_stats': {'state': 'printing', 'filename': 'a.nc'}})
        tr.feed({'print_stats': {'state': 'complete'}})
        self.assertEqual(db.list_runs({})[0][0]['pierces'], 3)

    def test_program_not_found_still_records(self):
        tr, db, clock = tracker(program=None)
        tr.feed({'print_stats': {'state': 'printing', 'filename': 'a.nc'}})
        clock.adv(4)
        tr.feed({'print_stats': {'state': 'complete'}})
        r = db.list_runs({})[0][0]
        self.assertEqual((r['result'], r['duration_s'], r['pieces']),
                         ('completed', 4, 0))


class Consumables(unittest.TestCase):
    def run_with(self, db, clock, pierces, arc):
        tr = H.RunTracker(db, clock, 'plasma')
        tr.load_program = lambda n: None
        tr.feed({'print_stats': {'state': 'printing', 'filename': 'a'},
                 'cnc_tool plasma': {'phase': 'cutting',
                                     'pierce_count': 0}})
        clock.adv(arc)
        tr.feed({'cnc_tool plasma': {'phase': 'off',
                                     'pierce_count': pierces},
                 'print_stats': {'state': 'complete'}})

    def test_counters_limits_and_replacement(self):
        db = H.HistoryDB(':memory:')
        clock = Clock()
        db.set_settings({'electrode_pierces': 100, 'electrode_arc_min': 10})
        self.run_with(db, clock, 40, 120)
        c = db.consumable_status('electrode', clock())
        self.assertEqual((c['pierces'], c['arc_s'], c['warn']),
                         (40, 120, 'ok'))
        clock.adv(1)
        self.run_with(db, clock, 45, 60)
        c = db.consumable_status('electrode', clock())
        self.assertEqual((c['pierces'], c['warn']), (85, 'near'))
        clock.adv(1)
        self.run_with(db, clock, 20, 30)
        self.assertEqual(db.consumable_status('electrode', clock())['warn'],
                         'over')
        # the nozzle has no limit
        self.assertEqual(db.consumable_status('nozzle', clock())['warn'],
                         'ok')
        clock.adv(5)
        db.replace(['electrode'], 'anna', 'nová', clock())
        c = db.consumable_status('electrode', clock())
        self.assertEqual((c['pierces'], c['arc_s'], c['warn'],
                          c['replaced_by']), (0, 0, 'ok', 'anna'))
        n = db.consumable_status('nozzle', clock())
        self.assertEqual(n['pierces'], 105)     # not replaced
        self.assertEqual(len(db.consumable_events()), 1)
        with self.assertRaises(ValueError):
            db.replace(['shield'], '', '', clock())

    def test_arc_limit_alone(self):
        db = H.HistoryDB(':memory:')
        clock = Clock()
        db.set_settings({'nozzle_arc_min': 2})
        self.run_with(db, clock, 1, 150)
        self.assertEqual(db.consumable_status('nozzle', clock())['warn'],
                         'over')


class Csv(unittest.TestCase):
    def test_slovak_format(self):
        run = dict(start_ts=1_800_000_000., end_ts=1_800_003_725.,
                   duration_s=3725, cut_s=3000, arc_s=3100,
                   operator='Ján', job_no='Z;1', filename='a.nc',
                   parts='x', pieces=4, material='S235', thickness=5.0,
                   cut_len_mm=12345.6, pierces=7, result='estop',
                   detail='E-stop "now"', end_line=12, total_lines=99,
                   note='riadok\nviac')
        text = H.csv_export([run])
        self.assertTrue(text.startswith('\ufeffZačiatok;Koniec;'))
        lines = text.lstrip('\ufeff').split('\r\n')
        self.assertEqual(len(lines[0].split(';')), len(H.CSV_HEAD))
        self.assertIn('1:02:05', text)            # duration
        self.assertIn('0:12:05', text)            # stops: 3725 - 3000 = 725
        self.assertIn('12,35', text)              # metres, decimal comma
        self.assertIn('5,0', text)
        self.assertIn('"Z;1"', text)              # quoted separator
        self.assertIn('"E-stop ""now"""', text)
        self.assertIn('E-STOP', text)
        self.assertRegex(text, r'\d\d\.\d\d\.\d{4} \d\d:\d\d:\d\d')
        self.assertIn('"riadok\nviac"', text)

    def test_empty_values(self):
        text = H.csv_export([dict(start_ts=0)])
        self.assertEqual(len(text.splitlines()), 2)


class ToolPrefixTest(unittest.TestCase):
    def test_toolhead_object_is_not_the_torch(self):
        db = H.HistoryDB(':memory:')
        t = H.RunTracker(db, machine_type='plasma')
        t.feed({'cnc_toolhead': {'x': 1}, 'cnc_tool torch': {'phase': 'off'}},
               now=100)
        t.feed({'print_stats': {'state': 'printing'}}, now=100)
        t.feed({'cnc_tool torch': {'phase': 'cutting'}}, now=101.5)
        t.feed({'print_stats': {'state': 'complete'},
                'cnc_tool torch': {'phase': 'off'}}, now=104.3)
        r = db.get_run(1)
        self.assertAlmostEqual(r['cut_s'], 2.8)
        self.assertAlmostEqual(r['arc_s'], 2.8)


class ArcEventsTest(unittest.TestCase):
    def test_lost_arc_and_failed_ignitions_become_events(self):
        db = H.HistoryDB(':memory:')
        t = H.RunTracker(db, machine_type='plasma')
        t.status = {'cnc_tool torch': {'phase': 'off', 'arc_lost_count': 4,
                                       'ignite_fail_count': 7}}
        t.feed({'print_stats': {'state': 'printing'}}, now=100)
        t.feed({'cnc_tool torch': {'ignite_fail_count': 9}}, now=101)
        t.feed({'cnc_tool torch': {'arc_lost_count': 5, 'phase': 'held'}},
               now=105)
        t.feed({'print_stats': {'state': 'complete'}}, now=110)
        r = db.get_run(1)
        self.assertEqual(r['arc_lost'], 1)
        self.assertEqual(r['ignite_fails'], 2)
        ev = H.json.loads(r['events'])
        self.assertEqual([e['type'] for e in ev],
                         ['ignite_fail', 'ignite_fail', 'arc_lost'])
        txt = H.events_text(r['events'])
        self.assertIn('strata oblúka', txt)
        self.assertIn('zapálenie zlyhalo', txt)
        self.assertIn('Straty oblúka', H.csv_export([r]).split('\r\n')[0])

    def test_old_database_gets_the_new_columns(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, 'h.sqlite3')
            c = sqlite3.connect(path)
            old = H.SCHEMA.replace(
                "    source TEXT DEFAULT 'auto',\n    arc_lost INTEGER DEFAULT"
                " 0,\n    ignite_fails INTEGER DEFAULT 0,\n    events TEXT"
                " DEFAULT ''\n", "    source TEXT DEFAULT 'auto'\n")
            self.assertNotIn('arc_lost', old)
            c.executescript(old)
            c.execute("INSERT INTO runs(start_ts, result) VALUES (1, 'done')")
            c.commit()
            c.close()
            db = H.HistoryDB(path)
            r = db.get_run(1)
            self.assertIn('arc_lost', r)
            self.assertEqual(r['arc_lost'], 0)


if __name__ == '__main__':
    unittest.main()
