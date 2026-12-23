// Tests of the bar: remainder (the approved cutting plan v5), sine curve
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { barRemainder, piecesPerBar, planBars, consumption, unrolled,
  endShift, section, bar3d, holeOnShell, BAR_DEFAULTS }
  from '../../studio/app/js/cam-bar.js';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= (tol || 0.005),
  (what || '') + ' ' + a + ' vs ' + b);
// tube D40 x 2, 500 / 460, 45 deg at one end
const SLANT = { od: 40, wall: 2, length: 500, lengthShort: 460,
  ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
  holes: [{ d: 12, pos: 250, azimuth: 90, through: true }] };
const SQUARE = { od: 40, wall: 2, length: 500, lengthShort: null,
  ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }], holes: [] };

test('defaults of the plan v5', () => {
  assert.deepEqual(BAR_DEFAULTS, { bar: 6000, start: 5, kerf: 3, chuck: 150 });
});

test('12 pieces 500 / 460 on a 6000 bar: 188.54 left, 150 of it at the chuck',
  () => {
    assert.equal(piecesPerBar(SLANT), 12);
    const r = barRemainder(SLANT, 12);
    near(r.rest, 188.54, 0.005);
    assert.equal(r.chuck, 150);
    near(r.usable, 38.54, 0.005);
    assert.equal(r.pairs, 6);
    near(r.saved, 240, 1e-9);          // 6 pairs x 40
    assert.equal(r.fits, true);
    // the slanted kerf is longer along the bar: 3 / cos 45 = 4.24
    near(r.kerfSlant, 4.2426, 0.0001);
    // a 13th piece does not fit (the chuck part must stay)
    assert.equal(barRemainder(SLANT, 13).fits, false);
  });

test('pieces turned against each other save D tan(angle) per pair', () => {
  const pair = consumption(SLANT, 2, { kerf: 3 });
  const two = consumption(SLANT, 1, { kerf: 3 });
  // two single pieces: 2 x (500 + 4.24); a pair: 960 + 4.24 + 3
  near(pair.used, 960 + 3 / Math.cos(Math.PI / 4) + 3, 1e-9);
  near(pair.saved, 40, 1e-9);
  near(two.used, 500 + 3 / Math.cos(Math.PI / 4), 1e-9);
  // an odd piece is a lone one
  const three = consumption(SLANT, 3, { kerf: 3 });
  near(three.used, pair.used + two.used, 1e-9);
});

test('straight pieces: length + kerf each, kerf also after the last', () => {
  const r = barRemainder(SQUARE, 11);
  near(r.rest, 6000 - 8 - 11 * 503, 1e-9);
  assert.equal(r.saved, 0);
  assert.equal(piecesPerBar(SQUARE), 11);     // 12 would leave 0 at the chuck
  const o = barRemainder(SQUARE, 3, { start: 10, kerf: 2, bar: 3000 });
  near(o.rest, 3000 - 12 - 3 * 502, 1e-9);
});

test('adjustable bar, trim, kerf and chuck', () => {
  const r = barRemainder(SQUARE, 5, { bar: 3000, start: 0, kerf: 0,
    chuck: 0 });
  near(r.rest, 500, 1e-9);
  assert.equal(r.fits, true);
});

test('quantity over several bars', () => {
  const p = planBars(SLANT, 30);
  assert.equal(p.per, 12);
  assert.deepEqual(p.bars.map((b) => b.n), [12, 12, 6]);
  assert.equal(p.ok, true);
  assert.equal(planBars(SQUARE, 1, { bar: 100 }).ok, false);   // too short
});

test('two slanted ends: no saving is claimed', () => {
  const both = { od: 40, wall: 2, length: 500, lengthShort: 420,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 45, azimuth: 180 }],
    holes: [] };
  const c = consumption(both, 4, { kerf: 3 });
  assert.equal(c.noSaving, true);
  assert.equal(c.saved, 0);
});

test('the cut of a tube at 45 deg is a sine curve on the unrolled shell', () => {
  const u = unrolled(SLANT, 'tube', 0, 360);
  near(u.perimeter, Math.PI * 40, 0.05);            // pi x D
  const pts = u.points;
  const max = Math.max(...pts.map((p) => p[1]));
  near(max, 40, 0.05);                              // D tan 45 over half the way
  // a quarter of the way the shift is half of it, not a straight line
  const at = (f) => pts.reduce((b, p) => (Math.abs(p[0] - f * u.perimeter)
    < Math.abs(b[0] - f * u.perimeter) ? p : b))[1];
  near(at(0.25), 20, 0.3);
  near(at(0.75), 20, 0.3);
  // the cut starts at the short side (the cut turns away there): shift
  // 20 (1 + cos) - 34.14 at an eighth, a straight line would give 30
  near(at(0.125), 20 * (1 + Math.cos(Math.PI / 4)), 0.3);
  near(at(0), 40, 0.05);
  assert.ok(Math.abs(at(0.125) - 30) > 3, 'a straight line would give 30');
  // symmetric about the half
  near(at(0.1), at(0.9), 0.3);
  // the straight end stays straight
  const hi = unrolled(SLANT, 'tube', 1, 60).points;
  assert.ok(hi.every((p) => Math.abs(p[1] - 500) < 1e-9));
});

test('shift of the end: 0 at the long tip, D tan(angle) opposite', () => {
  const pts = section(SLANT, 'tube', 96);
  const sh = pts.map((q) => endShift(SLANT.ends[0], pts, q));
  near(Math.min(...sh), 0, 1e-9);
  near(Math.max(...sh), 40, 1e-6);
});

test('a rectangular tube: straight lines between its corners', () => {
  const rect = { w: 50, h: 40, wall: 3, rOuter: 0, rInner: 0, length: 400,
    lengthShort: 350, sideAzimuth: 0,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }], holes: [] };
  const u = unrolled(rect, 'rect', 0);
  near(u.perimeter, 180, 1e-9);
  near(Math.max(...u.points.map((p) => p[1])), 50, 1e-9);
});

test('3D view and holes on the shell', () => {
  const lines = bar3d(SLANT, 'tube', 30, 25);
  assert.ok(lines.filter((l) => l.cls === 'edge').length === 2);
  assert.equal(lines.filter((l) => l.cls === 'hole').length, 2);  // through
  assert.ok(lines.every((l) => l.pts.every((p) => p.every(Number.isFinite))));
  const h = holeOnShell(SLANT, 'tube', SLANT.holes[0]);
  near(h[1], 250, 1e-9);
  near(h[0], Math.PI * 40 / 4, 0.7);                // 90 deg = a quarter
});
