// Golden G-code of today's sheet cutting: the STEP import (0.7.0) must not
// change it. The expected files are in test/studio/golden/. To refresh them
// on purpose: UPDATE_GOLDEN=1 node --test test/studio/sheet_golden_test.mjs
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseDxf, buildParts } from '../../studio/app/js/cam-dxf.js';
import { buildCuts, toGcode } from '../../studio/app/js/cam-post.js';
import { buildShape, defaultShape } from '../../studio/app/js/cam-shapes.js';
import { nest } from '../../studio/app/js/cam-nest.js';
import * as G from '../../studio/app/js/cam-geom.js';

const DIR = new URL('./golden/', import.meta.url);
const MAT = { name: 'steel', thickness: 3, feed: 2000, kerf: 1.5,
  pierce_height: 3.8, cut_height: 1.5, pierce_delay: 0.5 };
const INFO = { date: '2026-01-01', title: 'golden' };

function dxf() {
  const e = [];
  const line = (x0, y0, x1, y1) => e.push('0\nLINE\n8\n0\n10\n' + x0 + '\n20\n'
    + y0 + '\n11\n' + x1 + '\n21\n' + y1);
  line(0, 0, 80, 0); line(80, 0, 80, 50); line(80, 50, 0, 50);
  line(0, 50, 0, 0);
  e.push('0\nCIRCLE\n8\n0\n10\n20\n20\n25\n40\n6');
  e.push('0\nCIRCLE\n8\n0\n10\n60\n20\n25\n40\n4');
  return '0\nSECTION\n2\nENTITIES\n' + e.join('\n') + '\n0\nENDSEC\n0\nEOF\n';
}

// parts at fixed places, no search: the output depends on the post only
function place(parts) {
  let x = 10;
  return parts.map((p) => {
    const q = { name: p.name, outer: p.outer.map(([a, b]) => [a + x, b + 10]),
      holes: p.holes.map((h) => h.map(([a, b]) => [a + x, b + 10])) };
    x += p.bb.w + 20;
    return q;
  });
}

function check(name, text) {
  const f = new URL(name, DIR);
  if (process.env.UPDATE_GOLDEN || !fs.existsSync(f)) {
    fs.writeFileSync(f, text);
  }
  assert.equal(text, fs.readFileSync(f, 'utf8'), name + ' changed');
}

test('golden: DXF part with holes, core and fluidnc dialect', () => {
  const parts = buildParts(parseDxf(dxf()).contours, 'g');
  const placed = place(parts);
  const { cuts } = buildCuts(placed, MAT, {}, { w: 300, h: 200 });
  check('dxf-core.gcode', toGcode(cuts, MAT, { dialect: 'core' }, INFO));
  check('dxf-fluidnc.gcode',
    toGcode(cuts, MAT, { dialect: 'fluidnc' }, INFO));
});

test('golden: shapes (flange, ring, rectangle)', () => {
  const parts = ['flange', 'ring', 'rect'].map((t) => {
    const r = buildShape(defaultShape(t), {});
    assert.ok(r.part, t);
    return r.part;
  });
  const placed = place(parts);
  const { cuts } = buildCuts(placed, MAT, {}, { w: 1250, h: 2500 });
  check('shapes-core.gcode', toGcode(cuts, MAT, { dialect: 'core' }, INFO));
});

test('nesting of a small job still places every piece', () => {
  const parts = buildParts(parseDxf(dxf()).contours, 'n');
  parts[0].qty = 3;
  const n = nest(parts, { width: 300, height: 200, margin: 5, gap: 4,
    rot: 0, tries: 1, budget: 1 });
  assert.equal(n.missing.length, 0);
  assert.ok(n.placed.length === 3);
});

test('the type mark is the only difference in the program', () => {
  const parts = buildParts(parseDxf(dxf()).contours, 'g');
  const { cuts } = buildCuts(place(parts), MAT, {}, { w: 300, h: 200 });
  const plain = toGcode(cuts, MAT, { dialect: 'core' }, INFO);
  const typed = toGcode(cuts, MAT, { dialect: 'core' },
    Object.assign({ type: 'sheet' }, INFO));
  assert.match(typed, /^\(unimo-type: sheet\)$/m);
  assert.equal(typed.replace('(unimo-type: sheet)\n', ''), plain);
});
