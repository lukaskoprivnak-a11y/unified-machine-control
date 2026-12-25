// Programs of a bar (stages, order of cuts, holes first) vs the plan
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../studio/app/js/cam-plan.js';
import { buildBarPrograms, machineX }
  from '../../studio/app/js/profile-program.js';
import { parseProgram } from '../../studio/app/js/profile-nc.js';
import { defaultRows } from '../../studio/app/js/profile-torch.js';

const TUBE = { v: 1, type: 'profile', kind: 'tube', qty: 4,
  material: 'S235', id: 'p1', name: 'r',
  profile: { length: 500, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [{ d: 10, pos: 250, azimuth: 0, through: false }], od: 40,
    wall: 2 } };
const RECT = { v: 1, type: 'profile', kind: 'rect', qty: 2,
  material: 'S235', id: 'p2', name: 'j',
  profile: { length: 800, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], w: 40, h: 20, wall: 2, rOuter: 0, sideAzimuth: 0 } };
const opts = { rows: defaultRows(), table: 3000 };

test('machine X of a bar position', () => {
  const o = { side: 'right', margin: 100 };
  assert.equal(machineX(0, 0, o, 3000), 100);
  assert.equal(machineX(700, 500, o, 3000), 300);
  assert.equal(machineX(10, 0, { side: 'left', margin: 100 }, 3000), 2890);
});

test('tube: holes before the separation, one program per stage', () => {
  const plan = buildPlan([TUBE], [], {});
  const bar = plan.bars[0];
  const r = buildBarPrograms(bar, [TUBE], opts);
  assert.deepEqual(r.problems, []);
  assert.equal(r.stages.length, 1);
  const txt = r.stages[0].text;
  const labels = txt.split('\n').filter((l) => l.startsWith('; cut:'));
  // start square, then (hole, cut) for every piece
  assert.equal(labels.length, 1 + 2 * 4);
  assert.ok(labels[1].includes('hole'));
  assert.ok(!labels[2].includes('hole'));
  const head = parseProgram(txt).head;
  assert.equal(head.type, 'profile');
  assert.equal(head.kind, 'tube');
  assert.equal(head.stage, 1);
  assert.equal(head.dry, false);
  // the hole centre is at bar position start + pos
  const start = bar.cuts[0].to;
  const xs = [];
  for (const l of txt.split('\n')) {
    if (l.startsWith('; cut: hole')) { xs.length = 0; xs.hole = true; }
    if (l.startsWith('CNC_PATH') && l.includes(' S=') && xs.hole) {
      xs.push(Number(/X=([-\d.]+)/.exec(l)[1]));
    }
    if (l.startsWith('; cut:') && !l.includes('hole') && xs.hole) break;
  }
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  assert.ok(Math.abs(mid - machineX(start + 250, 0, { side: 'right',
    margin: 100 }, 3000)) < 0.3, 'hole centre ' + mid);
});

test('stages: the window cuts the bar, every cut burned once', () => {
  const plan = buildPlan([TUBE], [], {});
  const bar = plan.bars[0];
  const r = buildBarPrograms(bar, [TUBE], Object.assign({
    setup: { window: 1500 } }, opts));
  assert.ok(r.stages.length >= 2);
  assert.equal(r.stages[r.stages.length - 1].push, 0);
  const n = r.stages.reduce((t, s) => t + s.cuts.length, 0);
  assert.equal(n, bar.cuts.length);
  r.stages.forEach((s, i) => {
    assert.equal(parseProgram(s.text).head.stage, i + 1);
  });
});

test('joker: walls mode gives four cuts per separation; dry run', () => {
  const bar = buildPlan([RECT], [], {}).bars[0];
  const r = buildBarPrograms(bar, [RECT], Object.assign({ dry: true },
    opts));
  const txt = r.stages[0].text;
  assert.equal(txt.split('\n').filter((l) => l.startsWith('; cut:'))
    .length, 4 * bar.cuts.length);
  assert.ok(!/^M[35]$/m.test(txt));
  assert.equal(parseProgram(txt).head.dry, true);
  const smooth = buildBarPrograms(bar, [RECT], Object.assign({
    setup: { jokerMode: 'smooth' } }, opts));
  assert.equal(smooth.stages[0].text.split('\n')
    .filter((l) => l.startsWith('; cut:')).length, bar.cuts.length);
});

test('the work log counts the separated pieces; a dry run none', () => {
  const bar = buildPlan([TUBE], [], {}).bars[0];
  const burn = buildBarPrograms(bar, [TUBE], opts).stages[0].text;
  const pieces = burn.split('\n').filter((l) => l.startsWith('; piece:'));
  assert.equal(pieces.length, 4);
  // the marker follows the separating cut, after its torch is off
  const lines = burn.split('\n');
  const i = lines.indexOf(pieces[0]);
  assert.ok(lines.slice(i - 3, i).some((l) => l === 'M5'));
  const dry = buildBarPrograms(bar, [TUBE], Object.assign({ dry: true },
    opts)).stages[0].text;
  assert.ok(!dry.includes('; piece:'));
});

// ---- 0.8.1: holes of a joker, through holes, slanted cuts in all
// orientations; everything compared with an independent computation ------
import { rowFor } from '../../studio/app/js/profile-torch.js';
import { endShift, section } from '../../studio/app/js/cam-bar.js';

const RAD = Math.PI / 180;
const ROWS = defaultRows();
const HEIGHT = (m) => Number(rowFor(ROWS, 'S235', m).height);
const ZERO = { axisH: 0 };
const mk = (kind, profile, id) => Object.assign({ v: 1, type: 'profile',
  kind, qty: 1, material: 'S235', id: id || 'pp', name: 'n' },
{ profile });
const rectP = (extra) => Object.assign({ length: 400, lengthShort: null,
  ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }], holes: [],
  w: 60, h: 40, wall: 2, rOuter: 0, sideAzimuth: 0 }, extra);
const prog = (rec, extra) => {
  const bar = buildPlan([rec], [], {}).bars[0];
  const r = buildBarPrograms(bar, [rec], Object.assign({
    setup: ZERO, rows: ROWS, table: 3000 }, extra));
  return { bar, r };
};
// the cuts of a program: [{label, pts: [{x, y, z, a, s}]}], z = the surface
function cutsOf(text, wall) {
  const out = [];
  let cur = null;
  const hgt = HEIGHT(wall);
  for (const l of text.split('\n')) {
    if (l.startsWith('; cut:')) {
      cur = { label: l.slice(7), pts: [] };
      out.push(cur);
    } else if (cur && l.startsWith('CNC_PATH') && / S=/.test(l)) {
      const m = {};
      for (const kv of l.slice(9).split(' ')) {
        const [k, v] = kv.split('='); m[k.toLowerCase()] = Number(v);
      }
      cur.pts.push({ x: m.x, y: m.y, z: m.z - hgt, a: m.a, s: m.s });
    }
  }
  return out;
}
const near2 = (a, b, e, msg) => assert.ok(Math.abs(a - b) <= e,
  msg + ': ' + a + ' vs ' + b);

test('joker: a hole in the top wall is a circle in X and Y at Z = h/2', () => {
  const rec = mk('rect', rectP({ holes: [{ d: 10, pos: 100, azimuth: 90,
    through: false }] }));
  const { bar, r } = prog(rec);
  assert.deepEqual(r.problems, []);
  const holes = cutsOf(r.stages[0].text, 2).filter((c) =>
    c.label.startsWith('hole'));
  assert.equal(holes.length, 1);
  const h = holes[0].pts.slice(1);
  const xc = machineX(bar.cuts[0].to + 100, 0, { side: 'right',
    margin: 100 }, 3000);
  const kerf = Number(rowFor(ROWS, 'S235', 2).kerf);
  h.forEach((p) => {
    near2(Math.hypot(p.x - xc, p.y), 5 - kerf / 2, 1e-4, 'radius');
    near2(p.z, 20, 1e-4, 'on the wall');      // h / 2
    near2(p.a, 0, 1e-9, 'the wall faces up');
  });
  let len = 0;
  h.forEach((p) => { len += p.s; });
  const rr = 5 - kerf / 2;
  near2(len, 2 * Math.PI * rr + rr * Math.min(3 / rr, 0.5), 0.3, 'length');
});

test('joker: a hole in the side wall; the wall faces up (A = 90 - az)', () => {
  const rec = mk('rect', rectP({ holes: [{ d: 10, pos: 100, azimuth: 0,
    through: false }] }));
  const h = cutsOf(prog(rec).r.stages[0].text, 2).find((c) =>
    c.label.startsWith('hole')).pts.slice(1);
  h.forEach((p) => {
    near2(p.a, 90, 1e-9, 'A');
    near2(p.z, 30, 1e-4, 'Z = w / 2');
  });
});

test('joker: a through hole is burned in both walls, first walls first', () => {
  const rec = mk('rect', rectP({ holes: [
    { d: 10, pos: 100, azimuth: 90, through: true },
    { d: 8, pos: 200, azimuth: 90, through: true }] }));
  const { r } = prog(rec);
  assert.deepEqual(r.problems, []);
  const cuts = cutsOf(r.stages[0].text, 2).filter((c) =>
    c.label.startsWith('hole'));
  assert.equal(cuts.length, 4);
  // top wall (A = 0): both holes, then the bottom wall (A = -180): both
  assert.deepEqual(cuts.map((c) => Math.round(c.pts[3].a)),
    [0, 0, -180, -180]);
  assert.ok(/\(2\)/.test(cuts[2].label) && /\(2\)/.test(cuts[3].label));
  // the order of the position goes back and forth
  const xm = (c) => c.pts.reduce((t, p) => t + p.x, 0) / c.pts.length;
  assert.ok(xm(cuts[0]) < xm(cuts[1]));
  assert.ok(xm(cuts[2]) > xm(cuts[3]));
  // z of the second wall: the same distance from the axis (h / 2)
  cuts[2].pts.forEach((p) => near2(p.z, 20, 1e-4, 'second wall'));
  // the torch is lifted for the turn: above the whole section
  const lines = r.stages[0].text.split('\n');
  const i = lines.indexOf('; cut: hole ' + cuts[2].label.slice(5));
  const up = Number(/Z=([-\d.]+)/.exec(lines[i + 2])[1]) - HEIGHT(2);
  assert.ok(up >= Math.hypot(30, 20) + 4.9, 'lift ' + up);
});

test('tube: a through hole is burned in both walls', () => {
  const rec = mk('tube', { length: 500, lengthShort: null, od: 40,
    wall: 2, ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [{ d: 10, pos: 250, azimuth: 30, through: true }] });
  const { r } = prog(rec);
  const cuts = cutsOf(r.stages[0].text, 2).filter((c) =>
    c.label.startsWith('hole'));
  assert.equal(cuts.length, 2);
  // az 30: A = 60; the other wall (az 210): A = -120
  near2(cuts[0].pts[2].a, 60, 15, 'first wall');
  near2(cuts[1].pts[2].a, -120, 15, 'second wall');
  cuts.forEach((c) => c.pts.forEach((p) => near2(p.z, 20, 1e-4, 'z')));
  // at the same X
  const xm = (c) => c.pts.reduce((t, p) => t + p.x, 0) / c.pts.length;
  near2(xm(cuts[0]), xm(cuts[1]), 0.05, 'same X');
});

test('joker: wrong holes are reported, not burned', () => {
  const a = mk('rect', rectP({ holes: [{ d: 10, pos: 100, azimuth: 45,
    through: false }] }));
  assert.equal(prog(a).r.problems[0].key, 'rect_hole_az');
  const b = mk('rect', rectP({ rOuter: 8, holes: [{ d: 30, pos: 100,
    azimuth: 90, through: false }] }));    // flat 60 - 16 = 44 fits
  assert.deepEqual(prog(b).r.problems, []);
  const c = mk('rect', rectP({ rOuter: 8, holes: [{ d: 30, pos: 100,
    azimuth: 0, through: false }] }));     // flat 40 - 16 = 24 < 30
  assert.equal(prog(c).r.problems[0].key, 'rect_hole_corner');
});

test('joker turned by sideAzimuth 90: walls, holes and A follow', () => {
  const rec = mk('rect', rectP({ sideAzimuth: 90, holes: [
    { d: 10, pos: 100, azimuth: 90, through: false }] }));
  const { r } = prog(rec);
  assert.deepEqual(r.problems, []);
  // the wall of azimuth 90 is the wall of the side w: the section of the
  // frame turned by 90 deg: distance w / 2 = 30
  const hole = cutsOf(r.stages[0].text, 2).find((c) =>
    c.label.startsWith('hole')).pts.slice(1);
  hole.forEach((p) => {
    near2(p.z, 30, 1e-4, 'Z');
    near2(p.a, 0, 1e-9, 'A');
  });
  // the cut: on top, at the azimuth 90 of the profile, the A is 0 for
  // the wall of azimuth 90: first wall of the cut is the wall at az 180 of
  // the frame (A = -90 + 90 ...); every point is the top of the section
  const cut = cutsOf(r.stages[0].text, 2).filter((c) =>
    /^\d|^[A-Z]/.test(c.label) && !c.label.startsWith('hole'));
  assert.ok(cut.length >= 4);
  const pts = section(rec.profile, 'rect', 360);
  cut.slice(0, 4).forEach((c) => c.pts.forEach((p) => {
    // the section turned by A: top = max z of the rotated section
    let top = -Infinity;
    pts.forEach(([y, z]) => {
      top = Math.max(top, y * Math.sin(p.a * RAD) + z * Math.cos(p.a * RAD));
    });
    // the walls go to the sharp corner (no rounding here): z is the top
    near2(p.z, top, 0.02, 'on top at A = ' + p.a);
  }));
});

// the slanted cut of a joker in all orientations: every point of the cut
// lies in the plane (compared with the plane built from the section)
for (const az of [0, 30, 45, 90, 135, 180, 225, 270, 315]) {
  for (const side of [0, 90]) {
    test('joker slanted cut, azimuth ' + az + ', section turned '
      + side, () => {
      const prof = rectP({ length: 500, lengthShort: 500 - 60 * Math.tan(
        30 * RAD), sideAzimuth: side, ends: [{ angle: 0, azimuth: 0 },
        { angle: 30, azimuth: az }], w: 60, h: 40 });
      const rec = mk('rect', prof);
      rec.qty = 1;
      const { bar, r } = prog(rec);
      assert.deepEqual(r.problems, []);
      const cut = bar.cuts.find((c) => c.kind === 'slant');
      const fromX = machineX(cut.from, 0, { side: 'right', margin: 100 },
        3000);
      const tan = Math.tan(30 * RAD);
      const pts = section(prof, 'rect', 360);
      const wx = Math.cos(az * RAD);
      const wy = Math.sin(az * RAD);
      const proj = (q) => q[0] * wx + q[1] * wy;
      const mn = Math.min(...pts.map(proj));
      const kerfX = Number(rowFor(ROWS, 'S235', 2).kerf)
        / Math.cos(30 * RAD) / 2;
      let maxX = -Infinity;
      let minX = Infinity;
      const cuts = cutsOf(r.stages[0].text, 2).filter((c) =>
        c.label.startsWith(cut.label));
      assert.equal(cuts.length, 4);
      cuts.forEach((c) => c.pts.forEach((p) => {
        // the point of the section on top at A: back to the frame of the
        // profile (the section is turned by A about the axis X)
        const sA = Math.sin(p.a * RAD);
        const cA = Math.cos(p.a * RAD);
        // y,z in the turned frame -> the frame of the profile
        const q = [p.y * cA + p.z * sA, -p.y * sA + p.z * cA];
        const want = fromX + kerfX - tan * (proj(q) - mn);
        near2(p.x, want, 1e-4, 'on the plane');
        maxX = Math.max(maxX, p.x);
        minX = Math.min(minX, p.x);
      }));
      // the longest tip of the piece is at the planned position
      assert.ok(maxX <= fromX + kerfX + 1e-4);
      // the plane recedes by the width of the section along its lean
      const wMax = Math.max(...pts.map(proj)) - mn;
      assert.ok(minX >= fromX + kerfX - tan * wMax - 1e-4);
    });
  }
}

test('a slanted tube: the longest tip is at the planned position', () => {
  const prof = { length: 500, lengthShort: 500 - 40 * Math.tan(30 * RAD),
    od: 40, wall: 2, holes: [], ends: [{ angle: 0, azimuth: 0 },
      { angle: 30, azimuth: 0 }] };
  const rec = mk('tube', prof);
  const { bar, r } = prog(rec);
  const cut = bar.cuts.find((c) => c.kind === 'slant');
  const fromX = machineX(cut.from, 0, { side: 'right', margin: 100 }, 3000);
  const c = cutsOf(r.stages[0].text, 2).find((k) => k.label === cut.label);
  const kerfX = Number(rowFor(ROWS, 'S235', 2).kerf)
    / Math.cos(30 * RAD) / 2;
  const xs = c.pts.map((p) => p.x);
  near2(Math.max(...xs), fromX + kerfX, 1e-3, 'longest tip');
  near2(Math.min(...xs), fromX + kerfX - 40 * Math.tan(30 * RAD), 0.05,
    'shortest side');
});
