// Tests of the true shape nesting and of the cutting order
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nest, moved, collisions, layoutStats }
  from '../../studio/app/js/cam-nest.js';
import { buildCuts, cutLength } from '../../studio/app/js/cam-post.js';
import * as G from '../../studio/app/js/cam-geom.js';

const part = (name, outer, holes, qty) => ({ name, outer, holes: holes || [],
  qty: qty || 1, bb: G.bbox(outer) });
const ring = (x, y, r) => G.arcPoints(x, y, r, 0, 2 * Math.PI, 0.05)
  .slice(0, -1);
const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const TRI = [[0, 0], [180, 0], [0, 120]];
const ELL = [[0, 0], [200, 0], [200, 50], [50, 50], [50, 200], [0, 200]];
const SHEET = { width: 1250, height: 2500, margin: 10, gap: 7.5, rot: 90 };
const MAT = { kerf: 1.5, thickness: 3, feed: 2000 };

// Independent of the grid: real distances between the shapes
function valid(r, o) {
  for (let i = 0; i < r.placed.length; i++) {
    const b = G.bbox(r.placed[i].outer);
    assert.ok(b.x0 >= o.margin - 1e-6 && b.y0 >= o.margin - 1e-6
      && b.x1 <= o.width - o.margin + 1e-6
      && b.y1 <= o.height - o.margin + 1e-6, 'off the sheet');
    for (let j = 0; j < i; j++) {
      const g = G.partGap(r.placed[i], r.placed[j], o.gap);
      assert.ok(g >= o.gap - 1e-3, `gap ${g} of ${i} and ${j}`);
    }
  }
}

test('partGap: apart, overlapping, inside a hole, on one line', () => {
  const at = (p, x, y) => moved(Object.assign({ rot: 0, x: 0, y: 0,
    w: p.bb.w, h: p.bb.h }, p), x, y, 0);
  const sq = part('s', rect(10, 10));
  assert.equal(G.partGap(at(sq, 0, 0), at(sq, 15, 0), 50), 5);
  assert.equal(G.partGap(at(sq, 0, 0), at(sq, 5, 5), 50), 0);
  assert.equal(G.partGap(at(sq, 0, 0), at(sq, 0, 0), 50), 0);
  assert.equal(G.partGap(at(sq, 0, 0), at(sq, 100, 0), 50), 50);
  const frame = part('f', rect(50, 50), [[[10, 10], [40, 10], [40, 40],
    [10, 40]]]);
  assert.equal(G.partGap(at(sq, 20, 20), at(frame, 0, 0), 50), 10);
  // edges on one common line, 7.2 mm apart (rounding must not cross them)
  const tri = part('t', TRI);
  assert.ok(G.partGap(at(tri, 0, 0), at(tri, 186.3, -124.2), 50) > 1);
});

test('mixed parts keep the gap and stay on the sheet at every rotation',
  () => {
    const parts = [part('L', ELL, [], 6), part('T', TRI, [], 6),
      part('R', ring(0, 0, 150), [ring(0, 0, 110)], 2),
      part('D', ring(0, 0, 40), [ring(0, 0, 10)], 8)];
    for (const rot of [0, 180, 90, 45, 15]) {
      const o = Object.assign({}, SHEET, { rot, tries: 1, budget: 500 });
      const r = nest(parts, o);
      assert.equal(r.used, 22);
      valid(r, o);
      if (rot === 0) assert.ok(r.placed.every((p) => p.rot === 0));
      if (rot === 180) assert.ok(r.placed.every((p) => p.rot % 180 === 0));
    }
  });

test('triangles share rows: far less sheet than bounding boxes', () => {
  const r = nest([part('T', TRI, [], 24)], SHEET);
  assert.equal(r.used, 24);
  valid(r, SHEET);
  // boxes: 6 in a row, 4 rows = 4 x 127.5 mm
  assert.ok(r.strip.h < 400, 'strip ' + r.strip.h);
});

test('small parts go into holes, unless it is switched off', () => {
  const parts = [part('R', ring(0, 0, 150), [ring(0, 0, 110)]),
    part('D', ring(0, 0, 40), [], 2)];
  const r = nest(parts, SHEET);
  valid(r, SHEET);
  const big = r.placed.find((p) => p.name === 'R');
  const inside = (q) => q.placed.filter((p) => p.name === 'D'
    && G.pointInPolygon(p.outer[0], q.placed.find((x) => x.name === 'R')
      .holes[0])).length;
  assert.ok(big && inside(r) === 2);
  assert.equal(inside(nest(parts, Object.assign({}, SHEET,
    { in_holes: false }))), 0);
  // a hole that is too small to be cut must stay empty
  assert.equal(inside(nest(parts, Object.assign({}, SHEET,
    { min_hole: 300 }))), 0);
});

test('a full sheet of rectangles is never worse than plain rows', () => {
  // exactly 5 x 4 with the gap; one lost grid cell would drop a column
  const o = { width: 5 * 200 + 4 * 7.5 + 20, height: 4 * 100 + 3 * 7.5 + 20,
    margin: 10, gap: 7.5, rot: 90 };
  const r = nest([part('P', rect(200, 100), [], 21)], o);
  assert.equal(r.used, 20);
  assert.deepEqual(r.missing, [{ name: 'P', n: 1 }]);
  valid(r, o);
});

test('the same input gives the same layout, utilization is net', () => {
  const parts = [part('F', rect(100, 100), [ring(50, 50, 30)], 3),
    part('T', TRI, [], 5)];
  const a = nest(parts, Object.assign({ budget: 1e9, tries: 14 }, SHEET));
  const b = nest(parts, Object.assign({ budget: 1e9, tries: 14 }, SHEET));
  assert.deepEqual(a, b);
  const area = 3 * (10000 - Math.abs(G.signedArea(ring(50, 50, 30))))
    + 5 * 10800;
  assert.ok(Math.abs(a.utilization - area / (1250 * 2500)) < 1e-9);
  assert.deepEqual(layoutStats(a.placed, SHEET),
    { utilization: a.utilization, strip: a.strip });
});

test('moving by hand: collisions, sheet border, turning', () => {
  const r = nest([part('P', rect(200, 100), [], 2)], SHEET);
  assert.deepEqual(collisions(r.placed, SHEET), []);
  const [a, b] = r.placed;
  const over = [a, moved(b, a.x - b.x + 50, a.y - b.y, 0)];
  assert.deepEqual(collisions(over, SHEET).sort(), [0, 1]);
  assert.deepEqual(collisions([a, moved(b, -500, 0, 0)], SHEET), [1]);
  const t = moved(a, 0, 0, 90);
  assert.ok(Math.abs(t.w - a.h) < 1e-9 && t.rot === (a.rot + 90) % 360);
  assert.ok(Math.abs(t.x + t.w / 2 - a.x - a.w / 2) < 1e-9);
});

function check(r, cuts, need) {
  const seen = new Set();
  for (const c of cuts) {
    seen.add(c);
    // the slot of the lead-in stays off all other parts
    for (const p of r.placed) {
      const own = c.note.startsWith(p.name + ' ')
        && [p.outer].concat(p.holes).some((l) => G.segPoly(c.pts[1], c.pts[1],
          l, 5) < 0.8);
      if (own) continue;
      let m = 99;
      for (const l of [p.outer].concat(p.holes)) {
        m = G.segPoly(c.pts[0], c.pts[1], l, m);
      }
      assert.ok(m >= need - 1e-6 && !G.inPart(c.pierce, p), c.note + ' ' + m);
    }
  }
}

test('order: a part in a hole, then the hole, then the outline', () => {
  const r = nest([part('R', ring(0, 0, 150), [ring(0, 0, 110)]),
    part('D', ring(0, 0, 40), [ring(0, 0, 10)], 2)], SHEET);
  const { cuts, warnings } = buildCuts(r.placed, MAT, {},
    { w: 1250, h: 2500 });
  assert.deepEqual(warnings, []);
  assert.deepEqual(cuts.map((c) => c.note), ['D hole 1', 'D outline',
    'D hole 1', 'D outline', 'R hole 1', 'R outline']);
  check(r, cuts, 2);
});

test('lead-ins: away from corners and from the neighbours', () => {
  const r = nest([part('L', ELL, [], 8), part('T', TRI, [], 8)],
    Object.assign({ tries: 1 }, SHEET));
  const { cuts } = buildCuts(r.placed, MAT, {}, { w: 1250, h: 2500 });
  assert.equal(cuts.length, 16);
  check(r, cuts, 2);
  for (const c of cuts) assert.ok(c.corner >= 9, 'corner ' + c.corner);
});

test('no room for the lead-in: shorter, and it is reported', () => {
  const sq = part('P', rect(40, 40));
  const placed = [];
  for (let i = 0; i < 9; i++) {
    placed.push(moved(Object.assign({ rot: 0, x: 0, y: 0, w: 40, h: 40 },
      sq), 10 + (i % 3) * 43, 10 + Math.floor(i / 3) * 43, 0));
  }
  const { cuts, warnings } = buildCuts(placed, MAT, {}, { w: 200, h: 200 });
  assert.ok(warnings.some((w) => w.key === 'cam_w_lead'));
  for (const c of cuts) {
    assert.ok(!placed.some((p) => G.inPart(c.pierce, p)));
  }
});

test('the contour is closed: the end overlaps the start', () => {
  const r = nest([part('P', rect(100, 60))], SHEET);
  const { cuts } = buildCuts(r.placed, MAT, { lead_out: 2 });
  const p = cuts[0].pts;
  const last = p[p.length - 1];
  const start = p[1];
  assert.ok(Math.abs(Math.hypot(last[0] - start[0], last[1] - start[1])
    - 2) < 1e-6);
  assert.ok(p.slice(2, -1).some((q) => Math.hypot(q[0] - start[0],
    q[1] - start[1]) < 1e-9));
});

test('travel moves are shorter than always taking the nearest part', () => {
  // two rows; the parts are given in a poor order
  const sq = part('P', rect(30, 30));
  const placed = [0, 7, 3, 5, 1, 6, 2, 4].flatMap((c) => [0, 1].map((y) => {
    const q = moved(Object.assign({ rot: 0, x: 0, y: 0, w: 30, h: 30 }, sq),
      10 + c * 100 + (y ? 37 : 0), 10 + y * 90, 0);
    return q;
  }));
  const { cuts } = buildCuts(placed, MAT, {});
  assert.equal(new Set(cuts.map((c) => c.pierce.join())).size, 16);
  let pos = [0, 0];
  let greedy = 0;
  const left = cuts.slice();
  while (left.length) {
    const i = G.nearestIndex(left.map((c) => c.pierce), pos);
    const c = left.splice(i, 1)[0];
    greedy += Math.hypot(c.pierce[0] - pos[0], c.pierce[1] - pos[1]);
    pos = c.pts[c.pts.length - 1];
  }
  assert.ok(cutLength(cuts).rapid <= greedy + 1e-6);
});
