// Simulation of burning profiles: stages, timeline, checks
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../studio/app/js/cam-plan.js';
import { stagesOf, timeline, stateAt, checkSetup, radiusAt, maxRadius,
  parseSupports, supportHits }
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

test('smooth: the bar turns once round per cut, the torch follows the '
  + 'surface of a rectangular tube', () => {
  const bar = buildPlan([RECT], [], {}).bars[0];
  const tl = timeline(bar, [RECT], { rows: defaultRows(),
    setup: { jokerMode: 'smooth' } });
  const cut0 = tl.segs.filter((s) => s.type === 'burn' && s.cut === 0);
  assert.equal(cut0.length, 9, 'walls and corners');
  const t0 = cut0[0].t0;
  const t1 = cut0[cut0.length - 1].t1;
  const phis = [];
  const zs = [];
  const tys = [];
  for (let k = 0; k <= 60; k++) {
    const st = stateAt(tl, bar, [RECT], t0 + (t1 - t0) * k / 60 - 1e-6 * (k
      === 60 ? 1 : 0));
    phis.push(st.phi);
    zs.push(st.zLift);
    tys.push(st.ty);
  }
  // one full turn (the bar turns the other way round: the sign)
  assert.ok(Math.abs(Math.min(...phis) - Math.max(...phis)) > 340);
  // the torch is lifted by the corners and goes along the walls
  assert.ok(Math.max(...zs) - Math.min(...zs) > 3, 'z follows the surface');
  assert.ok(Math.max(...tys) - Math.min(...tys) > 15, 'y along the walls');
  const tube = buildPlan([REC], [], {}).bars[0];
  const t2 = timeline(tube, [REC], { rows: defaultRows() });
  const b2 = t2.segs.find((s) => s.type === 'burn');
  const r2 = [0, 0.3, 0.6].map((f) => stateAt(t2, tube, [REC],
    b2.t0 + b2.dur * f).zLift);
  assert.ok(Math.max(...r2) - Math.min(...r2) < 0.5, 'a tube: no lift');
  const y2 = [0, 0.3, 0.6].map((f) => stateAt(t2, tube, [REC],
    b2.t0 + b2.dur * f).ty);
  assert.ok(Math.max(...y2) - Math.min(...y2) < 0.5, 'a tube: no Y');
});

const JOKER = (n) => ({ v: 1, type: 'profile', kind: 'rect', qty: 2,
  material: 'S235', id: 'j' + n, name: 'j' + n,
  profile: { length: 500, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], w: n, h: n, wall: n === 40 ? 3 : 4, rOuter: 0,
    sideAzimuth: 0 } });

test('speed along the surface: the slowest axis decides, below 50 % warns',
  () => {
    const rows = defaultRows();
    const speed = (rec, o) => {
      const bar = buildPlan([rec], [], {}).bars[0];
      const tl = timeline(bar, [rec], { rows, setup: Object.assign(
        { jokerMode: 'smooth', aV: 90 }, o) });
      return tl.cutInfo[0];
    };
    // a tube: only A turns (134 deg/s needed at 2800 mm/min, 90 available)
    const tube = speed(REC, {});
    assert.equal(tube.by, 'A');
    assert.ok(tube.minK > 0.6 && tube.minK < 0.75);
    assert.ok(Math.abs(speed(REC, { aV: 134 }).minK - 1) < 0.02);
    // a joker 100 x 100 goes round the corners with Y and Z: far below
    // half, and the ball screw 1605 (5 mm) is faster than 1204 (4 mm)
    const j5 = speed(JOKER(100), {});
    const j4 = speed(JOKER(100), { zPitch: 4 });
    assert.equal(j5.by, 'Z');
    assert.ok(j5.minK < 0.2);
    assert.ok(Math.abs(j4.minK / j5.minK - 0.8) < 0.02);
    // the bigger the joker, the slower the corner
    assert.ok(speed(JOKER(120), {}).minK < speed(JOKER(40), {}).minK);
    // by the walls the corners are not a problem (Y is fast)
    const w = speed(JOKER(100), { jokerMode: 'walls' });
    assert.equal(w.minK, 1);
    assert.equal(w.mode, 'walls');
  });

test('by the walls: four walls, the torch goes out, A turns, pierces again',
  () => {
    const rec = JOKER(100);
    const bar = buildPlan([rec], [], {}).bars[0];
    const tl = timeline(bar, [rec], { rows: defaultRows(),
      setup: { jokerMode: 'walls' } });
    const of = (type) => tl.segs.filter((s) => s.cut === 0
      && s.type === type);
    assert.equal(of('burn').length, 4);
    assert.equal(of('turn').length, 3);
    assert.equal(of('pierce').length, 4);
    // while a wall is burned the bar does not turn; in a turn the torch is out
    for (const b of of('burn')) {
      const a = stateAt(tl, bar, [rec], b.t0 + 1e-6);
      const z = stateAt(tl, bar, [rec], b.t1 - 1e-6);
      assert.ok(Math.abs(a.phi - z.phi) < 1e-6);
      assert.equal(a.torchOn, true);
    }
    const turn = of('turn')[0];
    const mid = stateAt(tl, bar, [rec], (turn.t0 + turn.t1) / 2);
    assert.equal(mid.torchOn, false);
    const p0 = stateAt(tl, bar, [rec], turn.t0 + 1e-6).phi;
    const p1 = stateAt(tl, bar, [rec], turn.t1 - 1e-6).phi;
    assert.ok(Math.abs(Math.abs(p1 - p0) - 90) < 0.1, 'turns by 90 deg');
    // the torch is lifted in the middle of the turn
    const base = stateAt(tl, bar, [rec], turn.t0 + 1e-6).zLift;
    assert.ok(mid.zLift > base + 20);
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

test('supports: parsed, a cut through a support is reported', () => {
  assert.deepEqual(parseSupports('1200:60, 2200 x 80; zle, 5:'),
    [{ x: 1200, w: 60 }, { x: 2200, w: 80 }]);
  assert.deepEqual(parseSupports(''), []);
  const bar = buildPlan([REC], [], {}).bars[0];
  const tl = timeline(bar, [REC], { rows: defaultRows() });
  // the first slanted cut lies at the bar position 508 + 2.1, the free end
  // of the bar is at the margin 100 on the table: X 610
  const c = bar.cuts[1];
  const world = 100 + c.from + c.width / 2;
  const hit = supportHits(tl, bar, { supports: world.toFixed(0) + ':60' },
    { x: 3000 });
  assert.ok(hit.some((h) => h.cut === 1), 'cut 1 is on the support');
  const free = supportHits(tl, bar, { supports: '50:20' }, { x: 3000 });
  assert.equal(free.length, 0);
  assert.deepEqual(supportHits(tl, bar, {}, { x: 3000 }), []);
});

test('pause before separating: the torch is off and the cut goes on', () => {
  const bar = buildPlan([REC], [], {}).bars[0];
  const tl = timeline(bar, [REC], { rows: defaultRows(),
    setup: { hold: 1, holdTime: 4 } });
  const holds = tl.segs.filter((s) => s.type === 'hold');
  assert.equal(holds.length, bar.cuts.length);
  const h = holds[0];
  assert.equal(h.dur, 4);
  const st = stateAt(tl, bar, [REC], (h.t0 + h.t1) / 2);
  assert.equal(st.phase, 'hold');
  assert.equal(st.torchOn, false);
  // after the pause the same cut is burned to its end
  const next = tl.segs[tl.segs.indexOf(h) + 1];
  assert.equal(next.type, 'pierce');
  assert.equal(next.cut, h.cut);
  const none = timeline(bar, [REC], { rows: defaultRows() });
  assert.equal(none.segs.filter((s) => s.type === 'hold').length, 0);
});

test('defaults: a joker is burned by the walls, A turns 360 deg/s', () => {
  const rec = JOKER(100);
  const bar = buildPlan([rec], [], {}).bars[0];
  const tl = timeline(bar, [rec], { rows: defaultRows() });
  assert.equal(tl.cutInfo[0].mode, 'walls');
  assert.equal(tl.setup.aV, 360);
  // a tube at the table feed needs 134 deg/s: no limit by A now
  const tube = buildPlan([REC], [], {}).bars[0];
  const t2 = timeline(tube, [REC], { rows: defaultRows() });
  assert.equal(t2.cutInfo[0].minK, 1);
});
