#!/usr/bin/env python3
# Live test in the simulation: a program made by Studio (profile-program.js)
# for a tube runs on the core: the torch follows the path, A turns with X Y Z,
# the time matches the speed on the surface, every line is accepted.
#   UNIMO_PY=path/to/python python3 test/live/profile_program.py
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import json, os, re, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import profile_path as P

ROOT = P.ROOT
GEN = r"""
import { buildPlan } from '%s/studio/app/js/cam-plan.js';
import { buildBarPrograms } from '%s/studio/app/js/profile-program.js';
import { defaultRows } from '%s/studio/app/js/profile-torch.js';
const REC = { v: 1, type: 'profile', kind: 'tube', qty: 1, material: 'S235',
  id: 'p1', name: 'rura', profile: { length: 100, lengthShort: null,
  ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
  holes: [{ d: 10, pos: 50, azimuth: 0, through: false }], od: 40,
  wall: 2 } };
const bar = buildPlan([REC], [], {}).bars[0];
const rows = defaultRows().map((r) => Object.assign({}, r, { feed: 1200 }));
const r = buildBarPrograms(bar, [REC], { rows, table: 3000, dry: true,
  setup: { axisH: 100, lift: 25, margin: 100 } });
process.stdout.write(r.stages[0].text);
""" % (ROOT, ROOT, ROOT)


def program():
    out = subprocess.run(['node', '--input-type=module', '-e', GEN],
                         check=True, capture_output=True, text=True)
    return out.stdout


def predicted(text):
    """Seconds of the cutting lines (S along the surface at F)."""
    t = 0.
    for l in text.split('\n'):
        m = re.match(r'CNC_PATH .* S=([\d.]+) F=([\d.]+)', l)
        if m:
            t += float(m.group(1)) / (float(m.group(2)) / 60.)
    return t


def run():
    text = program()
    assert '"dry":true' in text
    assert not re.search(r'^M[345]$', text, re.M)
    pred = predicted(text)
    print('lines: %d, predicted cutting time %.1f s'
          % (text.count('\n'), pred))
    assert P.wait_ready(), 'host did not get ready'
    assert P.gc('G28') == 'ok' and P.gc('G90') == 'ok'
    assert P.gc('G0 Z250 Y300 X100 F30000') == 'ok'
    assert P.gc('CNC_AXIS_ZERO AXIS=a') == 'ok'
    t0 = time.time()
    for line in text.split('\n'):
        line = line.strip()
        if not line or line.startswith(';') or line == 'M30':
            continue
        r = P.gc(line)
        assert r == 'ok', (line, r)
    assert P.gc('M400') == 'ok'
    took = time.time() - t0
    print('took %.1f s' % took)
    # the surface speed is kept: not faster than predicted (the limits only
    # slow it down), and not much slower
    assert took > pred * 0.95, (took, pred)
    assert took < pred * 1.6 + 25, (took, pred)
    st = P.status('cnc_axis a')
    assert st['path'] is False, st
    print('OK')


def main():
    sys.argv = sys.argv[:1]
    P.run = run
    P.main()


if __name__ == '__main__':
    main()
