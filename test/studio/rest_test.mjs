// Tests of the sheet remnants (what is left, nesting on a used sheet)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { simplify, skeleton, largestRect, restArea, nextLabel, clean, usable }
  from '../../studio/app/js/cam-rest.js';
import { nest, collisions } from '../../studio/app/js/cam-nest.js';
import { buildCuts } from '../../studio/app/js/cam-post.js';
import * as G from '../../studio/app/js/cam-geom.js';

const part = (name, outer, holes, qty) => ({ name, outer, holes: holes || [],
  qty: qty || 1, bb: G.bbox(outer) });
const ring = (x, y, r) => G.arcPoints(x, y, r, 0, 2 * Math.PI, 0.05)
  .slice(0, -1);
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const on = (outer, holes) => ({ outer, holes: holes || [] });

test('largest rectangle: above the parts, beside them, none', () => {
  const s = { w: 1250, h: 2500 };
  const top = largestRect(s, [on(rect(10, 10, 1200, 490))], [], 5);
  assert.ok(top.x === 0 && top.w === 1250, JSON.stringify(top));
  assert.ok(top.y >= 505 && top.y <= 511 && top.y + top.h === 2500);
  const side = largestRect(s, [on(rect(10, 10, 300, 2480))], [], 5);
  assert.ok(side.y === 0 && side.h === 2500 && side.x >= 315
    && side.x <= 321 && side.x + side.w === 1250, JSON.stringify(side));
  assert.equal(largestRect(s, [on(rect(-10, -10, 1300, 2600))], [], 5), null);
  assert.deepEqual(largestRect({ w: 800, h: 333 }, [], [], 5),
    { x: 0, y: 0, w: 800, h: 333 });
});

test('the rectangle never touches a part nor an old opening', () => {
  const parts = [on(ring(300, 300, 200)), on(ring(900, 250, 150))];
  const old = [ring(500, 900, 80)];
  const r = largestRect({ w: 1200, h: 1500 }, parts, old, 6);
  const q = { outer: rect(r.x, r.y, r.w, r.h), holes: [] };
  for (const p of parts.concat(on(old[0]))) {
    assert.ok(G.partGap(q, p, 50) >= 6 - 1e-3);
  }
});

test('simplify keeps the shape within the tolerance', () => {
  const c = ring(0, 0, 100);
  const s = simplify(c, 0.3);
  assert.ok(s.length < c.length / 1.5, s.length + ' of ' + c.length);
  for (const p of c) assert.ok(G.segPoly(p, p, s, 5) <= 0.3 + 1e-9);
  assert.deepEqual(simplify(rect(0, 0, 9, 9), 0.3), rect(0, 0, 9, 9));
});

test('whole sheet: openings cover the cut parts with the kerf', () => {
  const ringPart = on(ring(200, 200, 150), [ring(200, 200, 110)]);
  const inner = on(ring(200, 200, 40));
  const s = skeleton({ w: 600, h: 400 }, [ringPart, inner,
    on(rect(400, 50, 100, 100))], [rect(500, 300, 50, 50)], 1.5);
  assert.equal(s.blocks.length, 3);        // the inner part is in the ring
  for (const p of ringPart.outer) {
    assert.ok(G.pointInPolygon(p, s.blocks[1]));
    assert.ok(G.segPoly(p, p, s.blocks[1], 5) >= 1.4);
  }
  assert.ok(restArea(s) < 0.24 - Math.PI * 0.15 ** 2 - 0.01);
});

test('a second job on a used sheet keeps off the openings', () => {
  const o = { width: 700, height: 500, margin: 10, gap: 7.5, rot: 90,
    tries: 4 };
  const mat = { kerf: 1.5, thickness: 3, feed: 2000 };
  const a = nest([part('A', ring(0, 0, 100), [], 4)], o);
  const s = skeleton({ w: 700, h: 500 }, a.placed, [], mat.kerf);
  const o2 = Object.assign({}, o, { blocks: s.blocks });
  const b = nest([part('B', rect(0, 0, 60, 40), [], 60)], o2);
  assert.ok(b.used > 5 && b.used < 60);
  assert.equal(b.used + b.missing[0].n, 60);
  assert.deepEqual(collisions(b.placed, o2), []);
  for (const p of b.placed) {
    for (const h of s.blocks) assert.ok(G.partGap(p, on(h), 9) >= 7.5 - 1e-3);
    for (const q of a.placed) assert.ok(G.partGap(p, q, 9) >= 7.5 - 1e-3);
  }
  // no lead-in reaches an opening: the torch would lose the arc
  const { cuts } = buildCuts(b.placed, mat, {}, { w: 700, h: 500,
    blocks: s.blocks });
  for (const c of cuts) {
    for (const h of s.blocks) {
      assert.ok(!G.pointInPolygon(c.pierce, h)
        && G.segPoly(c.pts[0], c.pts[1], h, 9) >= 1.9);
    }
  }
  // a part moved into an opening is refused
  const over = [Object.assign({}, a.placed[0], { rot: 0 })];
  assert.deepEqual(collisions(over, o2), [0]);
});

test('labels, damaged data and the choice for a material', () => {
  assert.equal(nextLabel([]), 'Z-001');
  assert.equal(nextLabel([{ label: 'Z-009' }, { label: 'roh' }]), 'Z-010');
  assert.equal(clean('a', null), null);
  assert.equal(clean('a', { w: 0, h: 5 }), null);
  const c = clean('a', { w: '100', h: 50, blocks: [[[1, 2]], 'x',
    [[0, 0], [1, 0], [1, 'q']], rect(0, 0, 5, 5)], state: 'zzz' });
  assert.equal(c.w, 100);
  assert.equal(c.blocks.length, 1);
  assert.equal(c.state, 'free');
  assert.equal(c.label, 'a');
  const mk = (id, w, material, thickness, state) => clean(id, { w, h: 100,
    material, thickness, state });
  const list = [mk('1', 900, 'S235 3 mm', 3), mk('2', 300, 'S235 3 mm', 3),
    mk('3', 200, 'S235 3 mm', 3, 'used'), mk('4', 100, 'S235 4 mm', 4)];
  assert.deepEqual(usable(list, { name: 'S235 3 mm', thickness: 3 })
    .map((r) => r.id), ['2', '1']);
});
