// Simulation of burning profiles: stages, timeline, checks
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../studio/app/js/cam-plan.js';
import { stagesOf, timeline, stateAt, checkSetup, radiusAt, maxRadius }
  from '../../studio/app/js/profile-sim.js';
import { section } from '../../studio/app/js/cam-bar.js';
import { defaultRows } from '../../studio/app/js/profile-torch.js';

const REC = { v: 1, type: 'profile', kind: 'tube', qty: 12, material: 'S235',
  id: 'p1', name: 'r',
  profile: { length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], od: 40, wall: 2 } };
const RECT = { v: 1, type: 'profile', kind: 'rect', qty: 3, material: 'S235',
  id: 'p2', name: 'j',
  profile: { length: 800, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], w: 40, h: 20, wall: 2, rOuter: 0, sideAzimuth: 0 } };

test('a 6 m bar with a 2500 mm window burns in three stages', () => {
  const bar = buildPlan([REC], [], {}).bars[0];
  const r = stagesOf(bar, 2500);
  assert.deepEqual(r.errors, []);
  assert.equal(r.stages.length, 3);
  // every cut is burned once, in order
  const all = r.stages.flatMap((s) => s.cuts);
  assert.deepEqual(all, bar.cuts.map((c, i) => i));
  // the bar is pushed by the burned length: the pushes add up to the last
  // stage start
  const pushes = r.stages.map((s) => s.push);
  assert.equal(pushes[2], 0);
  assert.ok(pushes[0] > 2300 && pushes[0] <= 2500);
  // within the window
  for (const s of r.stages) {
    for (const ci of s.cuts) assert.ok(bar.cuts[ci].to <= s.s0 + 2500 + 1e-6);
  }
});

test('a window that is large enough needs one stage; a small one fails', () => {
  const bar = buildPlan([REC], [], {}).bars[0];
  assert.equal(stagesOf(bar, 6000).stages.length, 1);
  const r = stagesOf(bar, 400);
  assert.equal(r.errors[0].key, 'sim_e_window');
});

test('the timeline: rapid, pierce, burn per cut, push between stages', () => {
  const bar = buildPlan([REC], [], {}).bars[0];
  const tl = timeline(bar, [REC], { rows: defaultRows() });
  const types = tl.segs.map((s) => s.type);
  assert.equal(types.filter((x) => x === 'burn').length, bar.cuts.length);
  assert.equal(types.filter((x) => x === 'push').length, 2);
  assert.ok(tl.total > 60);
  // times are continuous
  tl.segs.forEach((s, i) => {
    if (i) assert.ok(Math.abs(s.t0 - tl.segs[i - 1].t1) < 1e-9);
  });
  const a = stateAt(tl, bar, [REC], 0);
  assert.equal(a.burned.length, 0);
  const z = stateAt(tl, bar, [REC], tl.total);
  assert.equal(z.burned.length >= bar.cuts.length - 1, true);
  assert.equal(z.s > 0, true);
});

test('the bar turns once per cut and the torch lifts on a rectangular tube',
  () => {
    const bar = buildPlan([RECT], [], {}).bars[0];
    const tl = timeline(bar, [RECT], { rows: defaultRows() });
    const burn = tl.segs.find((s) => s.type === 'burn');
    const mid = stateAt(tl, bar, [RECT], (burn.t0 + burn.t1) / 2);
    assert.ok(Math.abs(mid.phi - 180) < 1);
    const radii = [];
    for (let k = 0; k <= 20; k++) {
      radii.push(stateAt(tl, bar, [RECT], burn.t0 + burn.dur * k / 20)
        .zLift);
    }
    assert.ok(Math.max(...radii) - Math.min(...radii) > 3, 'lifts');
    const tube = buildPlan([REC], [], {}).bars[0];
    const t2 = timeline(tube, [REC], { rows: defaultRows() });
    const b2 = t2.segs.find((s) => s.type === 'burn');
    const r2 = [0, 0.3, 0.6].map((f) => stateAt(t2, tube, [REC],
      b2.t0 + b2.dur * f).zLift);
    assert.ok(Math.max(...r2) - Math.min(...r2) < 0.5, 'a tube: no lift');
  });

test('radius of the section in a direction', () => {
  const pts = section(RECT.profile, 'rect', 72);
  assert.ok(Math.abs(radiusAt(pts, 90) - 10) < 0.01);
  assert.ok(Math.abs(radiusAt(pts, 0) - 20) < 0.01);
  assert.ok(Math.abs(maxRadius(pts) - Math.hypot(20, 10)) < 0.01);
});

test('the checks warn about the table, the width and the window', () => {
  const bar = buildPlan([RECT], [], {}).bars[0];
  const ok = checkSetup({ axisH: 150 }, { x: 3000, y: 1500 }, [RECT], bar);
  assert.deepEqual(ok, []);
  const low = checkSetup({ axisH: 20 }, { x: 3000, y: 1500 }, [RECT], bar);
  assert.equal(low[0].key, 'sim_w_table');
  const win = checkSetup({ axisH: 150, window: 2500 },
    { x: 2000, y: 1500 }, [RECT], bar);
  assert.ok(win.some((w) => w.key === 'sim_w_window'));
  const y = checkSetup({ axisH: 150, y: 5 }, { x: 3000, y: 1500 }, [RECT],
    bar);
  assert.ok(y.some((w) => w.key === 'sim_w_y'));
});
