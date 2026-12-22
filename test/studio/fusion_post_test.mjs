// Fusion post processor (studio/app/post/unimo-plasma.cps): the programs
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The expected programs are in test/klippy/cnc_program/fusion_unimo_*.nc
// and the core runs the same files in cnc_program_fusion.test. After an
// intended change: UPDATE_GOLDEN=1 node --test test/studio/fusion_post_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runPost } from './fusion_kernel.mjs';

const POST = fileURLToPath(new URL(
  '../../studio/app/post/unimo-plasma.cps', import.meta.url));
const GOLD = new URL('../klippy/cnc_program/', import.meta.url);

const F = 2650;
const rapid = (x, y, z) => ({ t: 'rapid',
  to: z === undefined ? { x, y } : { x, y, z } });
const lift = (z) => ({ t: 'rapid', to: { z } });
const plunge = (z) => ({ t: 'line', to: { z }, feed: 1000 });
const line = (x, y, feed = F) => ({ t: 'line', to: { x, y }, feed });
const arc = (cw, cx, cy, x, y) => ({ t: 'arc', cw, c: [cx, cy],
  to: { x, y }, feed: F });
const on = { t: 'power', on: true };
const off = { t: 'power', on: false };
// One contour the way Fusion sends it: above, down, torch, path, torch, up
const cut = (x, y, ...path) => [rapid(x, y, 15), lift(5), plunge(1.5), on,
  ...path, off, plunge(5), lift(15)];

const K = 0.75;      // half of the kerf 1.5, Fusion has it in the path
const circle = (x, y, d) => {
  const r = d / 2 - K;               // inside, counterclockwise
  return cut(x, y, line(x + r, y), arc(false, x, y, x + r, y));
};
// Outside of a w x h plate with corners of radius c, clockwise
const plate = (x, y, w, h, c) => {
  const [l, b, r, t, R] = [x - K, y - K, x + w + K, y + h + K, c + K];
  return cut(l - 4, y + h / 2, line(l, y + h / 2), line(l, t - R),
    arc(true, l + R, t - R, l + R, t), line(r - R, t),
    arc(true, r - R, t - R, r, t - R), line(r, b + R),
    arc(true, r - R, b + R, r - R, b), line(l + R, b),
    arc(true, l + R, b + R, l, b + R), line(l, y + h / 2),
    line(l - 2, y + h / 2 + 2));
};

const JOBS = {
  plate: { name: '1001', stock: 3, properties: { material: 'S235 3 mm' },
    sections: [
      { name: 'Otvory Ø20 (vnútorné)', feed: F, moves: [
        { t: 'comp', mode: 0 }, ...circle(30, 30, 20),
        ...circle(170, 30, 20)] },
      { name: 'Obrys', feed: F, moves: plate(10, 10, 180, 100, 8) }] },
  parts: { name: 'Konzola', comment: 'Zákazka 42; kus (A)', stock: 0,
    properties: { material: 'Nerez 1.4301', thickness: 2,
      returnToZero: false },
    sections: [
      { name: 'Diel A', feed: F, workOffset: 1, moves: [
        ...circle(40, 40, 30), ...plate(10, 10, 60, 60, 5)] },
      { name: 'Diel B', feed: F, workOffset: 2, moves: [
        ...cut(100, 10, line(100, 60), line(160, 60, 1800),
          line(100, 10, 1800))] }] },
};

for (const [name, job] of Object.entries(JOBS)) {
  test('program ' + name + ' matches the stored G-code', () => {
    const url = new URL('fusion_unimo_' + name + '.nc', GOLD);
    const text = runPost(POST, job);
    if (process.env.UPDATE_GOLDEN) writeFileSync(url, text);
    assert.equal(text, readFileSync(url, 'utf8'));
  });
}

const one = (moves, extra) => Object.assign({ name: 'x', stock: 3,
  sections: [Object.assign({ name: 'Op', feed: F, moves }, extra)] });

test('the program has only words the core knows', () => {
  for (const job of Object.values(JOBS)) {
    const text = runPost(POST, job);
    assert.match(text, /^[\x20-\x7e\n]*$/);
    const code = text.split('\n').filter((l) => l && l[0] !== '(');
    for (const l of code) {
      assert.match(l, new RegExp('^(G21 G90 G17 G40 G94|G5[4-9]|M3|M5|M30'
        + '|G[01] X-?[\\d.]+ Y-?[\\d.]+( F\\d+)?'
        + '|G[23] X-?[\\d.]+ Y-?[\\d.]+ I-?[\\d.]+ J-?[\\d.]+( F\\d+)?)$'));
    }
    assert.equal(code.at(-1), 'M30');
  }
});

test('the torch goes on only after a rapid, and always off again', () => {
  for (const job of Object.values(JOBS)) {
    let lit = false;
    let cuts = 0;
    let prev = '';
    for (const l of runPost(POST, job).split('\n')) {
      if (l === 'M3') {
        assert.ok(!lit && prev.startsWith('G0'));
        lit = true;
        cuts++;
      } else if (l === 'M5') {
        assert.ok(lit);
        lit = false;
      } else if (lit) {
        assert.match(l, /^G[123] /);
        if (prev === 'M3') assert.match(l, / F\d+$/);
      } else assert.doesNotMatch(l, /^G[123] /);
      prev = l;
    }
    assert.ok(!lit && cuts > 0);
  }
});

test('full circle = two halves, the end is the start', () => {
  const l = runPost(POST, one(circle(30, 30, 20))).split('\n')
    .filter((x) => x.startsWith('G3'));
  assert.deepEqual(l, ['G3 X20.75 Y30 I-9.25 J0',
    'G3 X39.25 Y30 I9.25 J0']);
});

test('the thickness comes from the property or from the stock', () => {
  const j = one(circle(30, 30, 20));
  assert.match(runPost(POST, j), /\(material: \? thickness 3 mm, /);
  j.properties = { thickness: 4.5 };
  assert.match(runPost(POST, j), /thickness 4\.5 mm/);
});

test('a torch left on is switched off at the end of the operation', () => {
  const text = runPost(POST, one([rapid(5, 5, 15), on, line(20, 5)]));
  assert.match(text, /G1 X20 Y5 F2650\nM5\nG0 X0 Y0\nM30\n$/);
});

test('an arc in another plane or with Z becomes lines', () => {
  const text = runPost(POST, one([rapid(5, 5, 5), on, { t: 'arc', cw: false,
    c: [10, 5], to: { x: 15, y: 5, z: 2 }, feed: F }, off]));
  assert.doesNotMatch(text, /G[23] /);
  assert.match(text, /G1 X15 Y5\nM5/);
});

const REFUSED = {
  'compensation in control': [[{ t: 'comp', mode: 1 },
    ...circle(30, 30, 20)], {}, /In computer/],
  'etching': [circle(30, 30, 20), { jetMode: 1 }, /Through/],
  'milling': [circle(30, 30, 20), { type: 0 }, /2D Profile/],
  'laser tool': [circle(30, 30, 20), { tool: { type: 51 } }, /plasma/],
  'tilted plane': [circle(30, 30, 20), { forward: { x: 1, y: 0, z: 0 } },
    /plane/],
  'work offset 7': [circle(30, 30, 20), { workOffset: 7 }, /Work offset 7/],
  'feed 0': [cut(5, 5, line(20, 5, 0)), {}, /feedrate/],
  'rapid with the torch on': [[rapid(5, 5, 15), on, rapid(9, 9)], {},
    /Rapid/],
  'program stop in a cut': [[rapid(5, 5, 15), on,
    { t: 'command', c: 'STOP' }], {}, /stop/],
  'nothing to cut': [[rapid(5, 5, 15)], {}, /nothing/],
};
for (const [name, [moves, extra, re]] of Object.entries(REFUSED)) {
  test('refused: ' + name, () => {
    assert.throws(() => runPost(POST, one(moves, extra)), re);
  });
}
