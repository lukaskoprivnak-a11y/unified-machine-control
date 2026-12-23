// Tests of the STEP recognition (the real occt-import-js on small STEP files)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
// The files in test/studio/step/ are made by scripts/make_step_fixtures.py
// (invented parts).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { recognize, STEP_OPTIONS, STEP_MAX_BYTES }
  from '../../studio/app/js/cam-step.js';
import { nest } from '../../studio/app/js/cam-nest.js';
import * as G from '../../studio/app/js/cam-geom.js';

const require = createRequire(import.meta.url);
const LIB = new URL('../../studio/app/vendor/occt-import-js/', import.meta.url)
  .pathname;
const occt = await require(LIB + 'occt-import-js.js')({
  locateFile: (n) => LIB + n });

function load(name) {
  const f = new URL('./step/' + name + '.step', import.meta.url);
  const r = occt.ReadStepFile(new Uint8Array(fs.readFileSync(f)), STEP_OPTIONS);
  return recognize(r, { file: name });
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= (tol || 0.01),
  (what || '') + ' ' + a + ' vs ' + b);

test('limit and options', () => {
  assert.equal(STEP_MAX_BYTES, 25 * 1024 * 1024);
  assert.equal(STEP_OPTIONS.linearDeflection, 0.0001);
  assert.equal(STEP_OPTIONS.angularDeflection, 0.1);
});

test('sheet with two holes and a rounded corner', () => {
  const r = load('01-plech');
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.record.type, 'sheet');
  const s = r.record.sheet;
  near(s.thickness, 3);
  assert.deepEqual(s.outline, { w: 200, h: 120 });
  assert.equal(s.holeCount, 2);
  assert.deepEqual(s.holes.map((h) => h.d), [10, 10]);
  const xs = s.holes.map((h) => h.cx).sort((a, b) => a - b);
  near(xs[0], 40, 0.05); near(xs[1], 160, 0.05);
  // the outline and the holes go to today's nesting
  assert.equal(r.part.holes.length, 2);
  // the outline only: 200 x 120 without the corner outside R10
  near(r.part.area, 200 * 120 - (100 - Math.PI * 100 / 4), 1);
  assert.ok(G.signedArea(r.part.outer) > 0);
  const n = nest([Object.assign({ name: 'p' }, r.part, { qty: 3 })],
    { width: 1250, height: 2500, margin: 10, gap: 6, rot: 90 });
  assert.equal(n.missing.length, 0);
  assert.equal(n.placed.length, 3);
});

test('L sheet lying in space: outline turned flat, slot is not a circle', () => {
  const r = load('02-plech-L');
  assert.ok(r.ok, JSON.stringify(r));
  const s = r.record.sheet;
  near(s.thickness, 5);
  assert.deepEqual(s.outline, { w: 150, h: 100 });
  assert.equal(s.holeCount, 2);
  assert.equal(s.holes.length, 1);
  assert.equal(s.holes[0].d, 12);
});

test('round tube', () => {
  const r = load('03-rura');
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.record.type, 'profile');
  assert.equal(r.record.kind, 'tube');
  const p = r.record.profile;
  assert.equal(p.od, 40);
  assert.equal(p.wall, 2);
  assert.equal(p.length, 500);
  assert.equal(p.lengthShort, null);
  assert.deepEqual(p.ends.map((e) => e.angle), [0, 0]);
  assert.equal(p.holes.length, 0);
  assert.equal(r.record.reserved.rotary_axis, null);   // 0.8.0 data model
});

test('tube with a 45 degree end and a cross hole: 500 / 460', () => {
  const r = load('04-rura-sikma');
  assert.ok(r.ok, JSON.stringify(r));
  const p = r.record.profile;
  assert.equal(p.od, 40);
  assert.equal(p.wall, 2);
  assert.equal(p.length, 500);
  assert.equal(p.lengthShort, 460);
  assert.deepEqual(p.ends.map((e) => e.angle), [45, 0]);
  assert.equal(p.holes.length, 1);
  assert.equal(p.holes[0].d, 12);
  near(p.holes[0].pos, 250, 0.05);
  assert.equal(p.holes[0].through, true);
});

test('rectangular tube with a hole', () => {
  const r = load('05-jokel');
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.record.kind, 'rect');
  const p = r.record.profile;
  assert.equal(p.w, 40);
  assert.equal(p.h, 30);
  assert.equal(p.wall, 2);
  assert.equal(p.rOuter, 3);
  assert.equal(p.rInner, 1);
  assert.equal(p.length, 400);
  assert.equal(p.holes.length, 1);
  assert.equal(p.holes[0].d, 8);
  near(p.holes[0].pos, 250, 0.05);
});

test('square tube, sharp corners, both ends cut', () => {
  const r = load('06-jokel-sikmy');
  assert.ok(r.ok, JSON.stringify(r));
  const p = r.record.profile;
  assert.equal(p.w, 50);
  assert.equal(p.h, 50);
  assert.equal(p.wall, 3);
  assert.equal(p.rOuter, 0);
  // the cut planes are x = 30 - y tan30 and x = 570 - y tan30, y = -25..25
  const h = 25 * Math.tan(Math.PI / 6);
  near(p.length, 570 + h - (30 - h), 0.05, 'long');
  near(p.lengthShort, 570 - h - (30 + h), 0.05, 'short');
  assert.deepEqual(p.ends.map((e) => e.angle), [30, 30]);
  near(Math.abs(p.ends[0].azimuth - p.ends[1].azimuth), 180, 0.2);
});

test('a nearly square end is square: one length, no slanted end', () => {
  // 0.2 deg is the noise of the mesh, not a cut
  const r = load('12-rura-skoro-rovna');
  assert.ok(r.ok, JSON.stringify(r));
  const p = r.record.profile;
  assert.equal(p.length, 480);
  assert.equal(p.lengthShort, null);
  assert.deepEqual(p.ends.map((e) => e.angle), [0, 0]);
});

test('the straight tube is exactly as long as drawn (no 0.03 mm noise)', () => {
  const p = load('03-rura').record.profile;
  assert.equal(p.length, 500);
  assert.equal(p.lengthShort, null);
});

test('refused: an assembly with an explanation', () => {
  const r = load('07-zostava');
  assert.equal(r.ok, false);
  assert.equal(r.reason.key, 'step_rej_assembly');
  assert.equal(r.reason.args.n, 2);
});

test('refused: angle, solid bar, bent sheet, turned part', () => {
  assert.equal(load('08-uholnik').reason.key, 'step_rej_stepped');
  assert.equal(load('09-plna-tyc').reason.key, 'step_rej_solid_bar');
  assert.equal(load('10-ohnuty-plech').reason.key, 'step_rej_stepped');
  assert.equal(load('11-sustruzeny').reason.key, 'step_rej_stepped');
});

test('refused: a failed read and an empty file', () => {
  assert.equal(recognize({ success: false }).reason.key, 'step_rej_read');
  assert.equal(recognize({ success: true, meshes: [] }).reason.key,
    'step_rej_empty');
  assert.equal(recognize(null).reason.key, 'step_rej_read');
});
