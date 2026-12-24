// Tests of the cutting plan of bars (the approved plan v5, CNC only)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, profileKey, RESERVED } from '../../studio/app/js/cam-plan.js';
import { barRemainder } from '../../studio/app/js/cam-bar.js';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= (tol || 0.005),
  (what || '') + ' ' + a + ' vs ' + b);
const slantRec = (qty, extra) => Object.assign({ v: 1, type: 'profile',
  kind: 'tube', id: 'p1', name: 'rura', qty, material: 'S235',
  profile: { od: 40, wall: 2, length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [] } }, extra);
const straightRec = (qty, len, id, name) => ({ v: 1, type: 'profile',
  kind: 'tube', id, name, qty, material: 'S235',
  profile: { od: 40, wall: 2, length: len, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }], holes: [] } });

test('check example: 12 pcs 40x2 500/460 45 deg on 6000 = 1 bar, 188.54 left',
  () => {
    const pl = buildPlan([slantRec(12)], [], {});
    assert.equal(pl.ok, true);
    assert.equal(pl.bars.length, 1);
    const b = pl.bars[0];
    near(b.rest, 188.54, 0.005);
    near(b.end, 5811.46, 0.005);               // the last cut ends here
    near(b.cuts[b.cuts.length - 1].to, 5811.4558, 0.0001);
    assert.equal(b.chuck, 150);
    near(b.usable, 38.54, 0.005);
    // the same number as the remainder of step C (one source)
    near(b.rest, barRemainder(slantRec(12).profile, 12).rest, 1e-9);
  });

test('all cuts are listed: cut 0 squares the start (0 to 8 mm)', () => {
  const b = buildPlan([slantRec(12)], [], {}).bars[0];
  assert.equal(b.cuts.length, 1 + 12);          // squaring + one per piece
  const c0 = b.cuts[0];
  assert.deepEqual([c0.no, c0.kind, c0.from, c0.width, c0.to],
    [0, 'square', 0, 8, 8]);
  assert.deepEqual(b.cuts.map((c) => c.no), [...Array(13).keys()]);
  // every cut starts where the previous one ended + the piece
  for (let i = 1; i < b.cuts.length; i++) {
    assert.ok(b.cuts[i].from > b.cuts[i - 1].to, 'cut ' + i);
    near(b.cuts[i].to - b.cuts[i].from, b.cuts[i].width, 1e-9);
  }
});

test('pieces A (0) and B (180) share one slanted cut of 4.24 mm', () => {
  const b = buildPlan([slantRec(12)], [], {}).bars[0];
  const [, c1, c2, c3, c4] = b.cuts;
  assert.deepEqual([c1.kind, c1.label, c1.turn, c1.angle],
    ['slant', 'A1', 0, 45]);
  near(c1.from, 508, 1e-9);                      // 8 + 500
  near(c1.width, 3 / Math.cos(Math.PI / 4), 1e-9);
  near(c1.width, 3 / Math.sin(Math.PI / 4), 1e-9);   // = 4.24 at 45 deg
  assert.deepEqual([c2.kind, c2.label, c2.turn, c2.angle, c2.width],
    ['straight', 'B1', 180, 0, 3]);
  near(c2.from, 508 + 4.2426 + 460, 0.0001);     // B is 460 on side 1
  assert.equal(c3.label, 'A2');
  assert.equal(c4.label, 'B2');
  near(c3.from, c2.to + 500, 1e-9);
  assert.deepEqual(c1.lens, { long: 500, short: 460 });
});

test('the kerf follows every piece, also the last one', () => {
  const pl = buildPlan([straightRec(3, 1000, 's', 'ploch')], [], {});
  const b = pl.bars[0];
  assert.deepEqual(b.cuts.map((c) => [c.from, c.to]),
    [[0, 8], [1008, 1011], [2011, 2014], [3014, 3017]]);
  near(b.rest, 6000 - 3017, 1e-9);
});

test('an odd piece is a lone slanted piece', () => {
  const b = buildPlan([slantRec(3)], [], {}).bars[0];
  assert.deepEqual(b.cuts.map((c) => c.label), ['', 'A1', 'B1', 'A2']);
  near(b.end, 8 + (960 + 4.2426 + 3) + (500 + 4.2426), 1e-3);
});

test('different bar lengths, start squaring and kerf', () => {
  const a = buildPlan([slantRec(4)], [], { bar: 3000, start: 10, kerf: 2 });
  assert.equal(a.bars.length, 1);
  near(a.bars[0].cuts[0].to, 12, 1e-9);
  const k = 2 / Math.cos(Math.PI / 4);
  near(a.bars[0].end, 12 + 2 * (960 + k + 2), 1e-9);
  // 12 pieces do not fit on 3000: two bars
  const two = buildPlan([slantRec(12)], [], { bar: 3000 });
  assert.equal(two.bars.length, 3);
  assert.ok(two.bars.every((x) => x.rest >= x.chuck));
  // the pieces are all there
  assert.equal(two.bars.reduce((s, x) => s + x.pieces, 0), 12);
});

test('more bars: 30 pieces on 6000 bars, every piece once', () => {
  const pl = buildPlan([slantRec(30)], [], {});
  assert.equal(pl.bars.length, 3);
  assert.deepEqual(pl.bars.map((b) => b.pieces), [12, 12, 6]);
  const labels = pl.bars.flatMap((b) => b.cuts.map((c) => c.label))
    .filter((x) => x);
  assert.equal(new Set(labels).size, 30);
});

test('a remnant is used before a new bar, with start squaring and chuck',
  () => {
    const rests = [{ id: 'Z-001', key: profileKey(slantRec(1)),
      material: 'S235', length: 2500, state: 'free', label: 'Z-001' },
    { id: 'Z-002', key: profileKey(slantRec(1)), material: 'S235',
      length: 1500, state: 'used' }];
    const pl = buildPlan([slantRec(4)], rests, {});
    assert.equal(pl.bars.length, 1);
    assert.equal(pl.bars[0].restId, 'Z-001');
    assert.equal(pl.bars[0].length, 2500);
    near(pl.bars[0].cuts[0].to, 8, 1e-9);        // squaring also on a remnant
    near(pl.bars[0].rest, 2500 - 8 - 2 * (960 + 4.2426 + 3), 1e-3);
    // another material or profile: the remnant is not used
    const other = buildPlan([slantRec(4, { material: 'S355' })], rests, {});
    assert.equal(other.bars[0].restId, '');
    assert.equal(other.bars[0].length, 6000);
    // the remnant too short for the chuck + one pair: a new bar
    const tiny = buildPlan([slantRec(2)], [Object.assign({}, rests[0],
      { length: 700 })], {});
    assert.equal(tiny.bars[0].restId, '');
    // switched off
    const off = buildPlan([slantRec(4)], rests, { useRests: false });
    assert.equal(off.bars[0].restId, '');
  });

test('a remainder over the minimum is kept, below it is scrap', () => {
  const b = buildPlan([slantRec(12)], [], { minRest: 100 }).bars[0];
  assert.equal(b.keep, true);
  assert.equal(b.restLen, 188.5);
  assert.equal(buildPlan([slantRec(12)], [], {}).bars[0].keep, false);
});

test('a piece longer than the bar: a clear problem, no plan', () => {
  const pl = buildPlan([straightRec(1, 6000, 'x', 'dlhy')], [], {});
  assert.equal(pl.ok, false);
  assert.equal(pl.problems[0].key, 'too_long');
  assert.equal(pl.problems[0].args.name, 'dlhy');
  // it also does not fit with the squaring (8), the kerf (3) and the chuck
  assert.equal(buildPlan([straightRec(1, 5850, 'x', 'dlhy')], [], {}).ok,
    false);
  assert.equal(buildPlan([straightRec(1, 5839, 'x', 'dlhy')], [], {}).ok,
    true);                                  // 5839 + 3 + 8 + 150 = 6000
  assert.equal(buildPlan([straightRec(1, 5850, 'x', 'dlhy')], [],
    { bar: 7000 }).ok, true);
});

test('no plan without a saved profile', () => {
  const pl = buildPlan([], [], {});
  assert.equal(pl.ok, false);
  assert.equal(pl.problems[0].key, 'no_profiles');
  assert.equal(buildPlan([slantRec(0)], [], {}).problems[0].key,
    'no_profiles');
});

test('profiles of one section and material share bars, longest first', () => {
  const pl = buildPlan([straightRec(2, 1000, 'a', 'kratky'),
    straightRec(1, 2000, 'b', 'dlhy')], [], {});
  assert.equal(pl.groups.length, 1);
  assert.equal(pl.bars.length, 1);
  assert.deepEqual(pl.bars[0].cuts.map((c) => c.label), ['', 'dlhy 1',
    'kratky 1', 'kratky 2']);
  // another section: another group and another bar
  const rect = Object.assign(straightRec(1, 500, 'c', 'jokel'), { kind: 'rect',
    profile: { w: 40, h: 20, wall: 2, length: 500, lengthShort: null,
      ends: [{ angle: 0 }, { angle: 0 }], holes: [] } });
  const two = buildPlan([straightRec(1, 500, 'a', 'rura'), rect], [], {});
  assert.equal(two.groups.length, 2);
  assert.equal(two.bars.length, 2);
  assert.deepEqual(two.bars.map((b) => b.no), [1, 2]);
});

test('the data of step 0.8.0 are in the plan, empty', () => {
  assert.deepEqual(buildPlan([slantRec(2)], [], {}).reserved, RESERVED);
  assert.ok(Object.values(RESERVED).every((v) => v === null));
});

// ---- the PDF -----------------------------------------------------------
import fs from 'node:fs';
import { cutPlanPdf } from '../../studio/app/js/cut-plan-pdf.js';

const font = (n) => {
  const b = fs.readFileSync(new URL('../../studio/app/fonts/inter-pdf-' + n
    + '.ttf', import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const pages = (bytes) => (Buffer.from(bytes).toString('latin1')
  .match(/\/Type\/Page\//g) || []).length;

test('PDF: a valid file, one page for the check example', () => {
  const pdf = cutPlanPdf(buildPlan([slantRec(12)], [], {}),
    { regular: font('regular'), bold: font('bold') },
    { date: '2026-12-24', lang: 'sk' });
  assert.equal(Buffer.from(pdf).subarray(0, 5).toString(), '%PDF-');
  assert.equal(pages(pdf), 1);
  assert.match(Buffer.from(pdf).toString('latin1'), /%%EOF\s*$/);
});

test('PDF: a long plan goes on more pages, every cut is there', () => {
  const plan = buildPlan([slantRec(120)], [], {});
  assert.equal(plan.bars.length, 10);
  const pdf = cutPlanPdf(plan, { regular: font('regular'),
    bold: font('bold') }, { date: '2026-12-24', lang: 'en' });
  assert.ok(pages(pdf) >= 5, 'pages ' + pages(pdf));
});

// ---- a slanted cut leans through the wall: "the piece fits without an
// overhang" moves the cut by t * tan(angle) ----
test('overhang: the cut moves by wall * tan(angle) towards the chosen piece',
  () => {
    const rec = { v: 1, type: 'profile', kind: 'tube', qty: 2,
      material: 'S235', id: 'o1', name: 'o',
      profile: { length: 500, lengthShort: 460,
        ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
        holes: [], od: 40, wall: 3 } };
    const base = buildPlan([rec], [], {}).bars[0];
    const a = buildPlan([rec], [], { overhang: 'a' }).bars[0];
    const b = buildPlan([rec], [], { overhang: 'b' }).bars[0];
    const s0 = base.cuts.find((c) => c.kind === 'slant');
    const sa = a.cuts.find((c) => c.kind === 'slant');
    const sb = b.cuts.find((c) => c.kind === 'slant');
    // wall 3 mm at 45 deg: 3 mm
    assert.ok(Math.abs(sa.shift + 3) < 1e-9);
    assert.ok(Math.abs(sb.shift - 3) < 1e-9);
    assert.ok(Math.abs(sa.from - (s0.from - 3)) < 1e-9);
    assert.ok(Math.abs(sb.from - (s0.from + 3)) < 1e-9);
    // the lengths 500 / 460 change by the shift, the originals stay known
    assert.ok(Math.abs(sa.lens.long - 497) < 1e-9);
    assert.ok(Math.abs(sa.lens.short - 457) < 1e-9);
    assert.deepEqual(sa.nom, { long: 500, short: 460 });
    // the pair: A shorter, B longer by the same, the bar is used the same
    const bb = a.cuts.find((c) => c.label.startsWith('B'));
    assert.ok(Math.abs(bb.lens.long - 503) < 1e-9);
    assert.equal(a.end, base.end);
    // no overhang option: nothing moves; a square cut never moves
    assert.equal(s0.shift, 0);
    assert.equal(base.cuts[0].shift, undefined);
    // the azimuth of the slanted end: a wall seen from the side leans less
    const side = JSON.parse(JSON.stringify(rec));
    side.profile.ends[0].azimuth = 60;
    const sd = buildPlan([side], [], { overhang: 'a' }).bars[0]
      .cuts.find((c) => c.kind === 'slant');
    assert.ok(Math.abs(sd.shift + 1.5) < 1e-6);
  });
