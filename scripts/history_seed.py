#!/usr/bin/env python3
# Fills the work log ("História") with realistic test runs, or removes them.
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Usage: history_seed.py <history.sqlite3> [--remove] [--days N]
# Seeded rows carry source='seed' so they can be told apart and removed.
import importlib.util
import os
import random
import sys
import time

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
spec = importlib.util.spec_from_file_location(
    'studio_history_mod',
    os.path.join(ROOT, 'link', 'components', 'studio_history.py'))
H = importlib.util.module_from_spec(spec)
spec.loader.exec_module(H)

JOBS = [('Z-2026-101', 'Konzola 120x80', 'S235 5 mm', 5., 6, 32),
        ('Z-2026-102', 'Príruba 160', 'S235 10 mm', 10., 4, 20),
        ('Z-2026-103', 'Plech lemy', 'Nerez 3 mm', 3., 12, 48),
        ('Z-2026-104', 'Držiak L', 'S355 8 mm', 8., 8, 24)]
OPERATORS = ['Peter', 'Jana', 'LuKo']
RESULTS = ['completed'] * 7 + ['aborted', 'estop']


def seed(db, days):
    rnd = random.Random(7)
    now = time.time()
    n = 0
    for d in range(days, -1, -1):
        base = now - d * 86400
        day = time.localtime(base)
        if day.tm_wday >= 5:
            continue
        t = time.mktime((day.tm_year, day.tm_mon, day.tm_mday, 7, 30, 0,
                         0, 0, -1))
        for _ in range(rnd.randint(2, 5)):
            job = rnd.choice(JOBS)
            dur = rnd.uniform(600, 3000)
            cut = dur * rnd.uniform(0.55, 0.8)
            res = rnd.choice(RESULTS)
            frac = 1. if res == 'completed' else rnd.uniform(.2, .8)
            total = 120
            db.insert_run(
                start_ts=t, end_ts=t + dur, duration_s=dur,
                cut_s=cut * frac, arc_s=cut * frac * 1.08,
                paused_s=rnd.choice([0, 0, 35, 90]),
                operator=rnd.choice(OPERATORS), job_no=job[0],
                filename='%s.nc' % job[1].replace(' ', '_'), parts=job[1],
                pieces=job[4], material=job[2], thickness=job[3],
                cut_len_mm=job[5] * 1000 * frac * rnd.uniform(.9, 1.1) / 10,
                pierces=int(job[5] * frac), result=res,
                detail='' if res == 'completed' else (
                    'Núdzové zastavenie' if res == 'estop' else ''),
                end_line=int(total * frac), total_lines=total,
                machine_type='plasma', source='seed')
            t += dur + rnd.uniform(300, 1500)
            n += 1
    # an electrode replaced 9 days ago, a nozzle 3 days ago (counters then
    # start from those dates) and limits so that a warning can be seen
    db.replace(['electrode'], 'Peter', 'seed', now - 9 * 86400)
    db.replace(['nozzle'], 'Peter', 'seed', now - 3 * 86400)
    cur = db.settings()
    if not any(cur.get(k) for k in ('electrode_pierces', 'electrode_arc_min',
                                    'nozzle_pierces', 'nozzle_arc_min')):
        db.set_settings({'electrode_pierces': 400, 'electrode_arc_min': 300,
                         'nozzle_pierces': 600, 'nozzle_arc_min': 400})
    return n


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args:
        sys.exit(__doc__)
    db = H.HistoryDB(args[0])
    if '--remove' in sys.argv:
        ids = [r['id'] for r in db.conn.execute(
            "SELECT id FROM runs WHERE source='seed'")]
        print('removed', db.delete_runs(ids))
        db.conn.execute("DELETE FROM consumable_events WHERE note='seed'")
        db.conn.commit()
        return
    days = 30
    if '--days' in sys.argv:
        days = int(sys.argv[sys.argv.index('--days') + 1])
    print('seeded', seed(db, days))


if __name__ == '__main__':
    main()
