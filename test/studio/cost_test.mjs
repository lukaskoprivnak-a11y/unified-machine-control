// Tests of the price calculation and of the quote (PDF, CSV)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculate, compare, jobData, withDefaults }
  from '../../studio/app/js/cost.js';
import { quotePdf, quoteCsv, money } from '../../studio/app/js/quote.js';

const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= (eps || 1e-6),
  a + ' != ' + b);
const MAT = { name: 'S235 10 mm', material: 's235', thickness: 10,
  feed: 2000, pierce_delay: 0.5 };
// 1000 x 500 mm charged, 4 parts of 200 x 200 mm
const JOB = { parts: [{ name: 'príruba', qty: 4, area: 40000, line: 800,
  w: 200, h: 200 }], pierces: 4, cut: 4000, rapid: 3000,
sheet_area: 1000 * 2000, strip_area: 1000 * 500, sheet_w: 1000,
sheet_h: 2000,
time: { cut: 120, rapid: 30, pierce: 16, total: 166, arc: 122 } };
const RATES = { hour: 60, setup: 10, pierce: 0.1, arc_min: 0.5, margin: 25,
  vat: 23, vat_payer: true, kg: { s235: 1 },
  firm: { name: 'Dielňa s.r.o.' } };

test('hand calculated price', () => {
  const c = calculate(JOB, MAT, RATES);
  near(c.kg, 0.5 * 0.01 * 7850);                    // 39.25 kg
  near(c.kg_net, 0.16 * 0.01 * 7850);
  near(c.waste, 1 - 0.16 / 0.5);
  near(c.time.cut, 120);
  near(c.time.rapid, 30);
  near(c.time.pierce, 16);
  near(c.costs.material, 39.25);
  near(c.costs.machine, 166 / 60);
  near(c.costs.consumables, 0.4 + 122 / 60 * 0.5);
  near(c.costs.setup, 10);
  const cost = 39.25 + 166 / 60 + 0.4 + 61 / 60 + 10;
  near(c.cost, cost);
  near(c.price, cost * 1.25, 0.03);                 // rounded per part
  assert.equal(c.price, Math.round(c.items[0].unit * 400) / 100);
  near(c.vat, c.price * 0.23, 0.0051);
  near(c.total, c.price + c.vat, 1e-9);
  assert.deepEqual(c.missing, []);
});

test('setup is charged once, the rest for every sheet', () => {
  const a = calculate(JOB, MAT, RATES);
  const b = calculate(JOB, MAT, RATES, { repeat: 3 });
  near(b.costs.setup, 10);
  near(b.costs.material, 3 * a.costs.material);
  near(b.costs.machine, 3 * a.costs.machine);
  assert.equal(b.pieces, 12);
  assert.ok(b.items[0].unit < a.items[0].unit);
});

test('charged area and the price of a whole sheet', () => {
  const kg = (area) => calculate(JOB, MAT, Object.assign({ }, RATES,
    { area })).kg;
  near(kg('sheet'), 2 * 78.5);
  near(kg('net'), 0.16 * 78.5);
  near(kg('strip'), 0.5 * 78.5);
  const c = calculate(JOB, MAT, Object.assign({}, RATES, {
    sheets: { 'S235 10 mm': { price: 200, w: 1000, h: 2000 } } }));
  near(c.costs.material, 50);
  assert.equal(c.by, 'sheet');
});

test('missing prices are named, nothing is invented', () => {
  const c = calculate(JOB, MAT, {});
  assert.deepEqual(c.missing, ['material', 'hour', 'consumables']);
  assert.equal(c.price, 0);
  const d = calculate(JOB, Object.assign({}, MAT, { feed: 0 }), RATES);
  assert.ok(d.missing.includes('feed') && Number.isFinite(d.total));
});

test('not registered for VAT', () => {
  const c = calculate(JOB, MAT, Object.assign({}, RATES,
    { vat_payer: false }));
  assert.equal(c.vat, 0);
  assert.equal(c.total, c.price);
});

test('the lines of the quote add up to the cent', () => {
  let seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 500; i++) {
    const parts = Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => ({
      name: 'x', qty: 1 + Math.floor(rnd() * 9), area: 1e3 + rnd() * 1e5,
      line: 100 + rnd() * 3000, w: 1, h: 1 }));
    const c = calculate(Object.assign({}, JOB, { parts }), MAT, RATES);
    const sum = c.items.reduce((s, q) => s + Math.round(q.total * 100), 0);
    assert.equal(sum, Math.round(c.price * 100));
    assert.equal(Math.round(c.total * 100),
      Math.round(c.price * 100) + Math.round(c.vat * 100));
    c.items.forEach((q) => assert.equal(Math.round(q.total * 100),
      Math.round(q.unit * 100) * q.qty));
    // rounding the price of a piece shifts the sum by half a cent a piece
    near(c.price, c.cost * 1.25, 0.005 * c.pieces + 0.01);
  }
});

test('data of the layout: the same parts together, openings not charged',
  () => {
    const sq = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
    const p = (x, src) => ({ outer: sq(x, 0, 100), holes: [sq(x + 40, 40, 20)],
      src, name: 'p' + src, w: 100, h: 100, rot: 0 });
    const j = jobData([p(0, 0), p(200, 0), p(400, 1)], [1, 2, 3, 4, 5, 6],
      { cut: 1440, rapid: 500 }, { w: 1000, h: 1000,
        blocks: [sq(800, 800, 100)] }, { h: 110 }, JOB.time);
    assert.deepEqual(j.time, JOB.time);
    assert.deepEqual(j.parts.map((x) => [x.name, x.qty, x.area, x.line]),
      [['p0', 2, 9600, 480], ['p1', 1, 9600, 480]]);
    assert.equal(j.sheet_area, 990000);
    assert.equal(j.strip_area, 110000);
    assert.equal(j.pierces, 6);
  });

test('a used sheet: only the used strip without the openings', () => {
  const sq = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const placed = [{ outer: sq(10, 10, 200, 90), holes: [], src: 0, name: 'p',
    w: 200, h: 90, rot: 0 }];
  // one opening half in the strip (Y 0..100), one above it
  const sheet = { w: 1000, h: 800, blocks: [sq(500, 50, 200, 100),
    sq(0, 400, 300, 300)] };
  const j = jobData(placed, [1], { cut: 580, rapid: 0 }, sheet, { h: 100 },
    JOB.time);
  assert.equal(j.strip_area, 1000 * 100 - 200 * 50);
  assert.equal(j.sheet_area, 800000 - 20000 - 90000);
  const price = (area) => calculate(j, MAT, Object.assign({}, RATES,
    { area, sheets: { 'S235 10 mm': { price: 100, w: 1000, h: 1000 } } }))
    .costs.material;
  near(price('strip'), 9);                          // 0.09 of 1 m2
  near(price('net'), 1.8);
  near(price('sheet'), 69);
});

test('no company data, logo or prices are built in', () => {
  const r = withDefaults(null);
  assert.deepEqual(Object.values(r.firm), ['', '', '', '']);
  assert.equal(r.logo, null);
  for (const k of ['hour', 'setup', 'pierce', 'arc_min', 'margin']) {
    assert.equal(r[k], 0, k);
  }
  assert.deepEqual([r.kg, r.sheets], [{}, {}]);
});

const quote = (over) => {
  const rates = withDefaults(RATES);
  return Object.assign({ job_no: 'Z-2026/014', ts: 1798000000,
    customer: 'Ján Žltý\nKošice', note: 'Ďakujeme', material: MAT.name,
    calc: calculate(JOB, MAT, rates), rates }, over);
};

test('estimate against reality', () => {
  const q = quote();
  assert.equal(compare(Object.assign({ actual: { runs: 0 } }, q)), null);
  const r = compare(Object.assign({ actual: { runs: 1, duration_s: 332,
    pierces: 5, arc_s: 122, cut_len_mm: 4000, pieces: 4 } }, q));
  near(r.time, 1);                                  // twice as long
  near(r.pierces, 0.25);
  near(r.cut, 0);
  near(r.costs.machine, 332 / 60);
  near(r.cost, 39.25 + 10 + 332 / 60 + 0.5 + 61 / 60);
  near(r.profit, q.calc.price - r.cost);
  assert.equal(r.done, true);
});

test('CSV: Slovak format, no costs, no formulas', () => {
  const q = quote({ customer: '=HYPERLINK("x")' });
  const s = quoteCsv(q, 'sk');
  assert.ok(s.startsWith('﻿'));
  assert.ok(s.includes('Číslo zákazky') || s.includes('Z-2026/014'));
  assert.ok(s.includes("'=HYPERLINK"));
  assert.ok(s.includes('príruba;200 × 200;'));
  assert.ok(s.includes(q.calc.total.toFixed(2).replace('.', ',')));
  assert.ok(!/marž|náklad|margin/i.test(s));
  assert.ok(!s.includes(q.calc.cost.toFixed(2).replace('.', ',')));
});

test('money', () => {
  assert.equal(money(1234567.5, 'sk').replace(/\s/g, ' '), '1 234 567,50');
  assert.equal(money(1234.5, 'en'), '1,234.50');
});

test('PDF: valid structure and fonts with every Slovak letter', () => {
  const load = (n) => {
    const b = readFileSync(new URL('../../studio/app/fonts/inter-pdf-' + n
      + '.ttf', import.meta.url));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  };
  const fonts = () => ({ regular: load('regular'), bold: load('bold') });
  const pdf = Buffer.from(quotePdf(quote(), 'sk', fonts()));
  const s = pdf.toString('latin1');
  assert.ok(s.startsWith('%PDF-1.'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  // every entry of the table of objects points at its object
  const at = Number(s.match(/startxref\s+(\d+)/)[1]);
  assert.equal(s.slice(at, at + 4), 'xref');
  const rows = s.slice(at).match(/\d{10} \d{5} n/g);
  rows.forEach((r, i) => assert.ok(s.startsWith((i + 1) + ' 0 obj',
    Number(r.slice(0, 10))), 'object ' + (i + 1)));
  for (const ch of 'áäčďéíĺľňóôŕšťúýžÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ€×–') {
    const one = Buffer.from(quotePdf(quote({ note: ch }), 'sk', fonts()))
      .toString('latin1');
    const hex = ch.codePointAt(0).toString(16).toUpperCase()
      .padStart(4, '0');
    assert.ok(new RegExp('<' + hex + '>', 'i').test(one), ch);
  }
  // with a logo: the picture is in the file as it is
  const jpeg = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  const l = Buffer.from(quotePdf(quote(), 'sk', fonts(), { w: 400, h: 100,
    jpeg: jpeg.toString('base64') })).toString('latin1');
  assert.ok(/\/Width 400\/Height 100/.test(l) && /\/I1 Do/.test(l));
  assert.ok(l.includes(jpeg.toString('latin1')));
  const ref = Number(l.match(/\/I1 (\d+) 0 R/)[1]);
  assert.ok(l.includes('\n' + ref + ' 0 obj\n<</Type/XObject'));
  // many parts: more pages
  const items = Array.from({ length: 90 }, (x, i) => Object.assign({},
    quote().calc.items[0], { name: 'diel ' + i }));
  const long = quote();
  long.calc = Object.assign({}, long.calc, { items });
  const pages = Buffer.from(quotePdf(long, 'en', fonts()))
    .toString('latin1').match(/\/Type\s*\/Page\b/g);
  assert.ok(pages.length >= 3, String(pages.length));
});
