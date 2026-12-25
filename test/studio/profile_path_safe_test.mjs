// Every point of the programs of a profile against the bar: the tip of the
// torch is never inside it, the bar turns only with the torch up
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../studio/app/js/cam-plan.js';
import { buildBarPrograms } from '../../studio/app/js/profile-program.js';
import { defaultRows } from '../../studio/app/js/profile-torch.js';
import { walk } from './profile_geom.mjs';

const RAD = Math.PI / 180;
const GEO = { axisY: 625, axisZ: 130 };
const ENDS = (a1, az) => [{ angle: 0, azimuth: 0 }, { angle: a1,
  azimuth: az }];
const mk = (kind, qty, profile) => ({ v: 1, type: 'profile', kind, qty,
  material: 'S235', id: 'p', name: 'n', profile });
const CASES = {
  tube: mk('tube', 3, { length: 300, lengthShort: null, od: 60, wall: 2,
    ends: ENDS(0, 0), holes: [{ d: 12, pos: 150, azimuth: 40,
      through: true }] }),
  tubeSlant: mk('tube', 2, { length: 300, lengthShort: 300 - 60
    * Math.tan(30 * RAD), od: 60, wall: 2, ends: ENDS(30, 0),
  holes: [{ d: 12, pos: 150, azimuth: 90, through: false }] }),
  joker: mk('rect', 2, { length: 300, lengthShort: null, w: 80, h: 50,
    wall: 3, rOuter: 8, rInner: 5, sideAzimuth: 0, ends: ENDS(0, 0),
    holes: [{ d: 14, pos: 150, azimuth: 90, through: true },
      { d: 10, pos: 220, azimuth: 0, through: false }] }),
  jokerSlant: mk('rect', 2, { length: 300, lengthShort: 300 - 80
    * Math.tan(30 * RAD), w: 80, h: 50, wall: 3, rOuter: 0, rInner: 0,
  sideAzimuth: 0, ends: ENDS(30, 45), holes: [] }),
  jokerTall: mk('rect', 1, { length: 300, lengthShort: null, w: 80, h: 50,
    wall: 3, rOuter: 8, rInner: 5, sideAzimuth: 90, ends: ENDS(0, 0),
    holes: [] }),
};

for (const [name, rec] of Object.entries(CASES)) {
  for (const mode of ['walls', 'smooth']) {
    if (rec.kind === 'tube' && mode === 'smooth') continue;
    for (const dry of [false, true]) {
      test('safe path: ' + name + ' ' + mode + (dry ? ' dry' : ''), () => {
        const bar = buildPlan([rec], [], {}).bars[0];
        const r = buildBarPrograms(bar, [rec], { dry, rows: defaultRows(),
          table: 2500, setup: { axisH: GEO.axisZ, yAxis: GEO.axisY,
            jokerMode: mode, window: 2500, lift: 25 } });
        assert.deepEqual(r.problems, []);
        assert.ok(r.stages.length >= 1);
        for (const st of r.stages) {
          const w = walk(st.text, rec.profile, rec.kind, GEO, {});
          assert.deepEqual(w.problems, []);
          assert.ok(w.steps > 100);
          assert.ok(w.turns >= 1);
        }
      });
    }
  }
}

test('the walker finds a tip inside the bar and a turn with the torch low',
  () => {
    const rec = CASES.tube;
    const bad = 'CNC_PATH Z=170 F=1000\nCNC_PATH X=100 Y=625 Z=140 F=1000\n'
      + 'CNC_PATH Z=120 F=1000\n';
    assert.ok(walk(bad, rec.profile, 'tube', GEO, {}).problems.length >= 1);
    const turn = 'CNC_PATH X=100 Y=625 Z=165 F=1000\n'
      + 'CNC_PATH A=90 F=1000\n';
    const w = walk(turn, rec.profile, 'tube', GEO, {});
    assert.ok(w.problems.some((p) => /turns/.test(p)));
  });
