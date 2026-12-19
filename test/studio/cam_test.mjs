// Tests of the Studio CAM modules (DXF, nesting, G-code)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDxf, buildParts } from '../../studio/app/js/cam-dxf.js';
import { nest } from '../../studio/app/js/cam-nest.js';
import { buildCuts, toGcode, cutLength } from '../../studio/app/js/cam-post.js';
import * as G from '../../studio/app/js/cam-geom.js';

function dxf(entities, units) {
  const h = units === undefined ? '' :
    `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n${units}\n0\nENDSEC\n`;
  return `${h}0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`;
}
function lw(pts) {
  let s = `0\nLWPOLYLINE\n8\n0\n90\n${pts.length}\n70\n1\n`;
  for (const p of pts) s += `10\n${p[0]}\n20\n${p[1]}\n${p[2] ? '42\n' + p[2] + '\n' : ''}`;
  return s;
}
const circle = (x, y, r) => `0\nCIRCLE\n8\n0\n10\n${x}\n20\n${y}\n40\n${r}\n`;
const line = (a, b) => `0\nLINE\n8\n0\n10\n${a[0]}\n20\n${a[1]}\n11\n${b[0]}\n21\n${b[1]}\n`;

test('rectangle with a hole gives one part', () => {
  const r = parseDxf(dxf(lw([[0, 0], [100, 0], [100, 50], [0, 50]])
    + circle(50, 25, 10)));
  assert.equal(r.contours.length, 2);
  const parts = buildParts(r.contours, 'p');
  assert.equal(parts.length, 1);
  assert.equal(parts[0].holes.length, 1);
  assert.ok(Math.abs(parts[0].bb.w - 100) < 1e-6);
});

test('open lines are chained into a contour', () => {
  const r = parseDxf(dxf(line([0, 0], [10, 0]) + line([10, 0], [10, 10])
    + line([10, 10], [0, 10]) + line([0, 10], [0, 0])));
  assert.equal(r.contours.length, 1);
  assert.ok(Math.abs(G.signedArea(r.contours[0]) - 100) < 1e-6);
});

test('inch units are converted to mm', () => {
  const r = parseDxf(dxf(lw([[0, 0], [1, 0], [1, 1], [0, 1]]), 1));
  assert.ok(Math.abs(Math.abs(G.signedArea(r.contours[0])) - 645.16) < 0.01);
});

test('bulge makes a half circle', () => {
  const r = parseDxf(dxf(lw([[0, 0, 1], [10, 0, 1]])));
  const a = Math.abs(G.signedArea(r.contours[0]));
  assert.ok(Math.abs(a - Math.PI * 25) < 1.5);
});

function sample() {
  const r = parseDxf(dxf(lw([[0, 0], [60, 0], [60, 40], [0, 40]])
    + circle(30, 20, 8)));
  return buildParts(r.contours, 'p');
}

test('nesting places all copies without overlap', () => {
  const parts = sample();
  parts[0].qty = 6;
  const n = nest(parts, { width: 300, height: 200, margin: 5, gap: 4,
    rotate: true });
  assert.equal(n.used, 6);
  assert.equal(n.missing.length, 0);
  for (let i = 0; i < n.placed.length; i++) {
    for (let j = i + 1; j < n.placed.length; j++) {
      const a = n.placed[i];
      const b = n.placed[j];
      const sep = a.x + a.w <= b.x || b.x + b.w <= a.x
        || a.y + a.h <= b.y || b.y + b.h <= a.y;
      assert.ok(sep, 'overlap');
    }
  }
  for (const p of n.placed) {
    assert.ok(p.x >= 5 - 1e-9 && p.x + p.w <= 295 + 1e-9);
    assert.ok(p.y >= 5 - 1e-9 && p.y + p.h <= 195 + 1e-9);
  }
});

test('nesting reports what did not fit', () => {
  const parts = sample();
  parts[0].qty = 10;
  const n = nest(parts, { width: 130, height: 60, margin: 5, gap: 4,
    rotate: false });
  assert.ok(n.used < 10);
  assert.equal(n.missing[0].n, 10 - n.used);
});

test('holes are cut before the outline, kerf offsets the path', () => {
  const parts = sample();
  const n = nest(parts, { width: 200, height: 100, margin: 5, gap: 4,
    rotate: false });
  const mat = { name: 'steel', thickness: 3, feed: 2000, kerf: 1.5,
    pierce_height: 3.8, cut_height: 1.5, pierce_delay: 0.5 };
  const { cuts, warnings } = buildCuts(n.placed, mat, {});
  assert.equal(warnings.length, 0);
  assert.equal(cuts[0].kind, 'hole');
  assert.equal(cuts[1].kind, 'outline');
  const ob = G.bbox(cuts[1].pts.slice(1, -1));
  assert.ok(Math.abs(ob.w - 61.5) < 0.05, 'outline grows by kerf: ' + ob.w);
  const hb = G.bbox(cuts[0].pts.slice(1, -1));
  assert.ok(hb.w < 16 && hb.w > 13.5, 'hole shrinks: ' + hb.w);
  // pierce point of the outline is outside the part
  const p = cuts[1].pierce;
  assert.ok(!G.pointInPolygon(p, n.placed[0].outer));
  // pierce point of the hole is inside the hole
  assert.ok(G.pointInPolygon(cuts[0].pierce, n.placed[0].holes[0]));
  assert.ok(cutLength(cuts).cut > 200);
});

test('G-code dialects', () => {
  const parts = sample();
  const n = nest(parts, { width: 200, height: 100, margin: 5, gap: 4,
    rotate: false });
  const mat = { name: 'steel', thickness: 3, feed: 2000, kerf: 1.5,
    pierce_height: 3.8, cut_height: 1.5, pierce_delay: 0.5 };
  const { cuts } = buildCuts(n.placed, mat, {});
  const core = toGcode(cuts, mat, { dialect: 'core' }, {});
  assert.match(core, /^G21 G90/m);
  assert.equal((core.match(/^M3$/gm) || []).length, cuts.length);
  assert.equal((core.match(/^M5$/gm) || []).length, cuts.length);
  assert.match(core, /F2000/);
  assert.match(core, /M30\n$/);
  const fl = toGcode(cuts, mat, { dialect: 'fluidnc' }, {});
  assert.match(fl, /G4 P0.5/);
  assert.match(fl, /G0 Z3.8/);
  assert.match(fl, /M3 S1000/);
});
