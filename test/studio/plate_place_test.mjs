// Plate placement: stops, clearance, touch points, finding the corner
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { onStops, snap, toTable, transformCuts, stopHits, placeWarnings,
  touchPoints, fromEdgePoints } from '../../studio/app/js/plate-place.js';
import { stopBoxes, normalize as mp } from '../../studio/app/js/machine-profile.js';

const stops = stopBoxes(mp({ stops: { height: 2, margin: 20, items: [
  { edge: 'y0', pos: 300 }, { edge: 'y0', pos: 1500 },
  { edge: 'x0', pos: 400 }] } }));

test('on the stops, snapping, transform', () => {
  assert.ok(onStops({ x: 0, y: 0, rot: 0 }));
  assert.ok(!onStops({ x: 5, y: 0, rot: 0 }));
  assert.deepEqual(snap({ x: 7, y: 3, rot: 1 }), { x: 0, y: 0, rot: 0,
    verified: true });
  const p = toTable([100, 0], { x: 10, y: 20, rot: 90 });
  assert.ok(Math.abs(p[0] - 10) < 1e-9 && Math.abs(p[1] - 120) < 1e-9);
  const cuts = [{ pierce: [1, 1], pts: [[1, 1], [2, 1]] }];
  assert.equal(transformCuts(cuts, { x: 0, y: 0, rot: 0 }), cuts);
});

test('a cut near a stop is found, far is fine', () => {
  const near = [{ pierce: [305, 5], pts: [[305, 5], [305, 100]] }];
  const far = [{ pierce: [305, 60], pts: [[305, 60], [305, 100]] }];
  assert.equal(stopHits(near, stops, 20).length, 1);
  assert.equal(stopHits(far, stops, 20).length, 0);
});

test('plate outside the table or over a stop', () => {
  const table = { x: 2540, y: 1290 };
  assert.deepEqual(placeWarnings({ x: 0, y: 0, rot: 0 }, 2500, 1250, table,
    stops), []);
  assert.equal(placeWarnings({ x: 100, y: 100, rot: 0 }, 2500, 1250, table,
    stops)[0].key, 'pl_w_outside');
  assert.ok(placeWarnings({ x: 250, y: -15, rot: 0 }, 500, 500, table, stops)
    .some((w) => w.key === 'pl_w_over_stop'));
});

test('touch points are inside, away from the cuts and the stops', () => {
  const cuts = [{ pierce: [100, 100], pts: [[100, 100], [200, 100],
    [200, 200], [100, 200], [100, 100]] }];
  const pts = touchPoints(cuts, { x: 0, y: 0, rot: 0 }, 600, 400, stops, 30,
    3);
  assert.ok(pts.length >= 2);
  for (const q of pts) {
    assert.ok(q.pt[0] >= 30 && q.pt[0] <= 570 && q.pt[1] >= 30);
    const dx = Math.max(100 - q.pt[0], 0, q.pt[0] - 200);
    const dy = Math.max(100 - q.pt[1], 0, q.pt[1] - 200);
    assert.ok(Math.hypot(dx, dy) >= 29.9);
  }
});

test('corner and turn from three points', () => {
  const r = fromEdgePoints([100, 50], [400, 50 + 300 * Math.tan(0.1)],
    [90, 80]);
  assert.ok(Math.abs(r.rot - 0.1 * 180 / Math.PI) < 1e-6);
  assert.ok(Math.abs(r.x - 100) < 40);
  assert.equal(fromEdgePoints([0, 0], [5, 0], [0, 10]), null);
});

import { toGcode } from '../../studio/app/js/cam-post.js';

test('the program touches the height at the points before cutting', () => {
  const cuts = [{ pierce: [50, 50], pts: [[50, 50], [100, 50]], note: 'a' }];
  const g = toGcode(cuts, { name: 'S235', feed: 1000, kerf: 1.5,
    thickness: 3 }, { dialect: 'core', safe_z: 25 }, { touch: [[200, 300]] });
  assert.match(g, /G38\.2 Z-35 F120/);
  assert.ok(g.indexOf('G38.2') < g.indexOf('M3'));
  const plain = toGcode(cuts, { name: 'S235', feed: 1000, kerf: 1.5,
    thickness: 3 }, { dialect: 'core', safe_z: 25 }, {});
  assert.ok(!/G38/.test(plain));
});
