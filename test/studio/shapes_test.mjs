// Tests of the parametric shapes ("Tvary") of the Studio CAM
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShape, defaultShape, defaultHoleGroup, fillet, shapeName }
  from '../../studio/app/js/cam-shapes.js';
import { nest } from '../../studio/app/js/cam-nest.js';
import { buildCuts, toGcode } from '../../studio/app/js/cam-post.js';
import * as G from '../../studio/app/js/cam-geom.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol,
  (msg || '') + ' ' + a + ' vs ' + b);
const area = (p) => Math.abs(G.signedArea(p));

test('circle: diameter, area, origin in the corner of the bounding box', () => {
  const r = buildShape(Object.assign(defaultShape('circle'), { d: 100 }));
  assert.equal(r.error, null);
  near(r.part.bb.w, 100, 0.1);
  near(r.part.bb.h, 100, 0.1);
  near(r.part.bb.x0, 0, 1e-9);
  near(r.part.area, Math.PI * 2500, Math.PI * 2500 * 0.01);
  assert.equal(r.part.holes.length, 0);
});

test('ring: one inner hole of the right size, clockwise', () => {
  const r = buildShape(Object.assign(defaultShape('ring'), { d: 100, di: 40 }));
  assert.equal(r.part.holes.length, 1);
  near(area(r.part.holes[0]), Math.PI * 400, Math.PI * 400 * 0.02);
  assert.ok(G.signedArea(r.part.holes[0]) < 0);
  assert.ok(G.signedArea(r.part.outer) > 0);
});

test('ring: inner diameter must be smaller than the outer one', () => {
  const r = buildShape(Object.assign(defaultShape('ring'), { d: 40, di: 40 }));
  assert.equal(r.part, null);
  assert.equal(r.error.key, 'cam_sh_err_inner');
});

test('rectangle with sharp corners and corner holes', () => {
  const s = Object.assign(defaultShape('rect'), { w: 200, h: 100 });
  s.holes = [Object.assign(defaultHoleGroup('corners'), { d: 10, off: 15 })];
  const r = buildShape(s);
  assert.equal(r.part.holes.length, 4);
  near(r.part.area, 20000, 1e-6);
  const cs = r.holeInfo.map((h) => [h.x, h.y]).sort();
  assert.deepEqual(cs.map((c) => c.map((v) => Math.round(v))),
    [[15, 15], [15, 85], [185, 15], [185, 85]]);
  assert.equal(r.warnings.length, 0);
});

test('rounded and chamfered rectangle corners', () => {
  const rr = buildShape(Object.assign(defaultShape('rect'), { w: 100, h: 60,
    corner: { kind: 'round', size: 10 } }));
  near(rr.part.area, 6000 - (4 - Math.PI) * 100, 6000 * 0.003);
  near(rr.part.bb.w, 100, 1e-6);
  const ch = buildShape(Object.assign(defaultShape('rect'), { w: 100, h: 60,
    corner: { kind: 'chamfer', size: 10 } }));
  near(ch.part.area, 6000 - 4 * 50, 1e-6);
  assert.equal(ch.part.outer.length, 8);
});

test('corner larger than the side is refused', () => {
  const r = buildShape(Object.assign(defaultShape('rect'), { w: 100, h: 20,
    corner: { kind: 'round', size: 15 } }));
  assert.equal(r.part, null);
  assert.equal(r.error.key, 'cam_sh_err_corner');
  assert.equal(fillet([[0, 0], [10, 0], [10, 10], [0, 10]], 'chamfer', 6).error,
    'cam_sh_err_corner');
});

test('right triangle by legs', () => {
  const r = buildShape(Object.assign(defaultShape('triangle'),
    { mode: 'right', a: 30, b: 40 }));
  near(r.part.area, 600, 1e-6);
  near(r.part.bb.w, 30, 1e-9);
  near(r.part.bb.h, 40, 1e-9);
});

test('general triangle by sides (3-4-5 and an obtuse one)', () => {
  const r = buildShape(Object.assign(defaultShape('triangle'),
    { mode: 'general', a: 3, b: 4, c: 5 }));
  near(r.part.area, 6, 1e-6);
  const o = buildShape(Object.assign(defaultShape('triangle'),
    { mode: 'general', a: 10, b: 6, c: 5 }));      // obtuse at B
  assert.equal(o.error, null);
  near(o.part.bb.x0, 0, 1e-9);
  const s = (10 + 6 + 5) / 2;
  near(o.part.area, Math.sqrt(s * (s - 10) * (s - 6) * (s - 5)), 1e-6);
  near(G.bbox(o.part.outer).y0, 0, 1e-9);
});

test('impossible triangle is refused', () => {
  const r = buildShape(Object.assign(defaultShape('triangle'),
    { mode: 'general', a: 1, b: 2, c: 5 }));
  assert.equal(r.error.key, 'cam_sh_err_triangle');
});

test('triangle with chamfered corners and corner holes', () => {
  const s = Object.assign(defaultShape('triangle'), { mode: 'right',
    a: 100, b: 100, corner: { kind: 'chamfer', size: 8 } });
  s.holes = [Object.assign(defaultHoleGroup('corners'), { d: 6, off: 12 })];
  const r = buildShape(s);
  assert.equal(r.part.holes.length, 3);
  assert.equal(r.part.outer.length, 6);
  assert.equal(r.warnings.length, 0, JSON.stringify(r.warnings));
  // the holes stay 12 mm from both edges of their corner (right angle)
  const h = r.holeInfo.find((q) => q.x < 20 && q.y < 20);
  near(h.x, 12, 1e-6);
  near(h.y, 12, 1e-6);
});

test('flange: bolt circle, hole count and size', () => {
  const r = buildShape(Object.assign(defaultShape('flange'),
    { d: 160, di: 60, pcd: 110, n: 6, hd: 12 }));
  assert.equal(r.error, null);
  assert.equal(r.part.holes.length, 7);               // centre + 6 bolts
  const bolts = r.holeInfo.filter((h) => !h.inner);
  assert.equal(bolts.length, 6);
  for (const b of bolts) {
    near(Math.hypot(b.x - 80, b.y - 80), 55, 1e-6);
  }
  assert.equal(r.warnings.length, 0);
});

test('flange: bolt holes that do not fit are refused', () => {
  const r = buildShape(Object.assign(defaultShape('flange'),
    { d: 100, di: 60, pcd: 90, n: 4, hd: 20 }));
  assert.equal(r.error.key, 'cam_sh_err_bolt');
});

test('hole grid, circle and single hole by coordinates', () => {
  const s = Object.assign(defaultShape('rect'), { w: 200, h: 120 });
  s.holes = [
    Object.assign(defaultHoleGroup('grid'), { nx: 3, ny: 2, px: 50, py: 40,
      x0: 30, y0: 30, d: 8 }),
    Object.assign(defaultHoleGroup('circle'), { n: 5, pcd: 30, d: 6 }),
    Object.assign(defaultHoleGroup('single'), { x: 170, y: 100, d: 12 }),
  ];
  const r = buildShape(s);
  assert.equal(r.part.holes.length, 6 + 5 + 1);
  assert.equal(r.warnings.length, 0, JSON.stringify(r.warnings));
  const g = r.holeInfo.slice(0, 6).map((h) => [h.x, h.y]);
  assert.deepEqual(g[5].map(Math.round), [130, 70]);
  // the circle is centred on the part by default
  for (const h of r.holeInfo.slice(6, 11)) {
    near(Math.hypot(h.x - 100, h.y - 60), 15, 1e-6);
  }
});

test('slot is clockwise and has the right length and width', () => {
  const s = Object.assign(defaultShape('rect'), { w: 100, h: 60 });
  s.holes = [{ kind: 'slot', x: 50, y: 30, len: 40, w: 10, ang: 0 }];
  const r = buildShape(s);
  const sl = r.part.holes[0];
  assert.ok(G.signedArea(sl) < 0);
  const bb = G.bbox(sl);
  near(bb.w, 40, 0.1);
  near(bb.h, 10, 0.1);
  near(area(sl), 30 * 10 + Math.PI * 25, 1.5);
});

test('hole outside the part and overlapping holes give warnings', () => {
  const s = Object.assign(defaultShape('rect'), { w: 50, h: 50 });
  s.holes = [{ kind: 'single', x: 48, y: 25, d: 10 },
    { kind: 'single', x: 20, y: 20, d: 10 },
    { kind: 'single', x: 24, y: 20, d: 10 }];
  const r = buildShape(s);
  const keys = r.warnings.map((w) => w.key);
  assert.ok(keys.includes('cam_sh_w_outside'));
  assert.ok(keys.includes('cam_sh_w_overlap'));
});

test('hole in the central hole of a ring is flagged', () => {
  const s = Object.assign(defaultShape('ring'), { d: 100, di: 60 });
  s.holes = [{ kind: 'single', x: 50, y: 50, d: 10 }];
  assert.ok(buildShape(s).warnings.some((w) => w.key === 'cam_sh_w_outside'));
});

test('hole smaller than the thickness warns (shape and cut paths)', () => {
  const s = Object.assign(defaultShape('rect'), { w: 100, h: 100 });
  s.holes = [{ kind: 'single', x: 50, y: 50, d: 6 }];
  const w = buildShape(s, { thickness: 10 }).warnings;
  assert.ok(w.some((x) => x.key === 'cam_w_thinhole2'));
  assert.ok(!buildShape(s, { thickness: 4 }).warnings.length);
  const part = buildShape(s).part;
  const n = nest([part], { width: 500, height: 500, margin: 5, gap: 5 });
  const c = buildCuts(n.placed, { kerf: 1.5, thickness: 10, feed: 1000 }, {});
  assert.ok(c.warnings.some((x) => x.key === 'cam_w_thinhole'));
});

test('invalid hole groups are reported, the shape stays usable', () => {
  const s = Object.assign(defaultShape('circle'), { d: 80 });
  s.holes = [Object.assign(defaultHoleGroup('corners'), {})];
  const r = buildShape(s);
  assert.ok(r.part);
  assert.equal(r.warnings[0].key, 'cam_sh_err_corners_na');
});

test('kerf: outline grows, holes shrink by half the kerf', () => {
  const s = Object.assign(defaultShape('rect'), { w: 100, h: 60 });
  s.holes = [{ kind: 'single', x: 50, y: 30, d: 20 }];
  const part = buildShape(s).part;
  const n = nest([part], { width: 400, height: 400, margin: 5, gap: 5 });
  const r = buildCuts(n.placed, { kerf: 2, thickness: 3, feed: 1000 }, {});
  const hole = r.cuts.find((c) => c.kind === 'hole');
  const out = r.cuts.find((c) => c.kind === 'outline');
  // the pierce point is on the lead-in; the path itself is offset
  const hb = G.bbox(hole.pts.slice(1));
  near(hb.w, 20 - 2, 0.2);
  const ob = G.bbox(out.pts.slice(1));
  near(ob.w, 100 + 2, 0.2);
  near(ob.h, 60 + 2, 0.2);
  // the hole is cut before the outline and the pierce point of the
  // outline lies outside the part, the one of the hole inside the hole
  assert.equal(r.cuts[0].kind, 'hole');
  const p0 = n.placed[0];
  const inside = (pt, poly) => G.pointInPolygon(pt, poly);
  assert.ok(!inside(out.pierce, p0.outer));
  assert.ok(inside(hole.pierce, p0.holes[0]));
});

test('G-code of a shape (both dialects) has the cuts and no NaN', () => {
  const s = Object.assign(defaultShape('flange'), { qty: 3 });
  const part = buildShape(s).part;
  assert.equal(part.qty, 3);
  const n = nest([part], { width: 1000, height: 600, margin: 10, gap: 6 });
  assert.equal(n.used, 3);
  const mat = { name: 'S235 5', kerf: 1.6, thickness: 5, feed: 1800 };
  const r = buildCuts(n.placed, mat, {});
  for (const d of ['core', 'fluidnc']) {
    const g = toGcode(r.cuts, mat, { dialect: d }, { date: '2026-12-21' });
    assert.ok(!/NaN|undefined/.test(g));
    assert.equal((g.match(/M5/g) || []).length, r.cuts.length);
  }
  assert.equal(r.cuts.length, 3 * 8);
});

test('shape names', () => {
  assert.equal(shapeName(Object.assign(defaultShape('rect'),
    { w: 80, h: 80 })), 'square-80');
  assert.equal(shapeName(defaultShape('circle')), 'circle-100');
});
