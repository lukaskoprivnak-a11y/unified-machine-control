// Tests of the price offer: totals, checks, PDF and CSV. Invented data only.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as O from '../../studio/app/js/offer.js';
import { withDefaults } from '../../studio/app/js/cost.js';

const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= (eps || 1e-6),
  a + ' != ' + b);
const NOW = new Date(2026, 11, 23, 23, 30).getTime();
const PIC = { w: 400, h: 100, jpeg: Buffer.from([0xff, 0xd8, 1, 2, 0xff,
  0xd9]).toString('base64') };
const FIRM = O.withCompany({ name: 'Vzorová dielňa s. r. o.',
  address: 'Ukážková 1, 000 00 Vzorovo', ico: '00000000', dic: '0000000000',
  icdph: 'SK0000000000', iban: 'SK00 0000', vat_payer: true, vat: 23,
  valid_days: 14, delivery: 'do 10 dní', pay: 'Prevodom', logo: PIC,
  issuers: { jan: { name: 'Ján Vzorový', phone: '+421 900 000 001',
    email: 'jan@vzor.example', sign: PIC } } });
const MAT = { name: 'S235 10 mm', material: 's235', thickness: 10 };
const CALC = { cost: 77.77, price: 100, missing: [], pieces: 10,
  costs: { material: 60, setup: 10, machine: 5.55, consumables: 2.22 },
  seconds: 333, pierces: 11, cut: 4444, items: [
    { name: 'Príruba', w: 200, h: 200, kg: 3.14159, qty: 8, unit: 10,
      total: 80, cost: 7.7711 },
    { name: 'Výstuha', w: 120.5, h: 80, kg: 0.7, qty: 2, unit: 10, total: 20,
      cost: 7.8005 }] };
const RATES = withDefaults({ hour: 61.23, setup: 10, margin: 28.58,
  min_price: 50, kg: { s235: 1.2345 } });
const make = (over, firm) => Object.assign(O.newOffer({ company: firm || FIRM,
  user: 'jan', now: NOW, lang: 'sk', calc: CALC, mat: MAT, rates: RATES }),
{ number: 'CP-2026-001', version: 1, customer: { name: 'Fiktívny a. s.',
  person: 'Eva Príkladná', address: 'Skúšobná 25', ico: '11111111',
  dic: '1111111111', icdph: 'SK1111111111', email: 'x@y.example' } }, over);
const FONTS = () => Object.fromEntries(['regular', 'bold'].map((n) => {
  const b = readFileSync(new URL('../../studio/app/fonts/inter-pdf-' + n
    + '.ttf', import.meta.url));
  return [n, b.buffer.slice(b.byteOffset, b.byteOffset + b.length)];
}));
// the text of the paper; the preview is drawn from the same calls
const text = (r) => r.pages.join('\n').replace(/<image[^>]*>/g, '')
  .replace(/<\/text>/g, '\n').replace(/<[^>]+>/g, '')
  .replace(/ /g, ' ');

test('a new offer: dates, texts of the company, person by the login', () => {
  const o = make();
  assert.equal(o.date, '2026-12-23');               // the local day
  assert.equal(o.valid, '2027-01-06');
  assert.deepEqual([o.delivery, o.pay], ['do 10 dní', 'Prevodom']);
  assert.equal(o.issuer.name, 'Ján Vzorový');
  assert.equal(o.issuer.sign, true);
  assert.equal(O.issuerOf(FIRM, 'eva').name, 'eva');
  assert.equal(O.issuerOf(FIRM, '').name, '');
  assert.equal(O.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(O.addDays('2026-03-28', 2), '2026-03-30');
  assert.equal(o.rates.logo, null);
  assert.deepEqual(o.rates.firm.name, undefined);
});

test('totals: discount, VAT, markup and margin', () => {
  const o = make();
  let s = O.totals(o, FIRM);
  assert.deepEqual([s.sub, s.disc, s.net, s.vat, s.total],
    [100, 0, 100, 23, 123]);
  near(s.cost, 8 * 7.7711 + 2 * 7.8005);
  near(s.markup, 100 / s.cost - 1);
  near(s.margin, 1 - s.cost / 100);
  assert.ok(s.margin < s.markup);
  o.discount = { kind: 'pct', value: 7.5 };
  s = O.totals(o, FIRM);
  assert.deepEqual([s.disc, s.net, s.vat, s.total], [7.5, 92.5, 21.28,
    113.78]);
  o.discount = { kind: 'eur', value: 12.34 };
  assert.equal(O.totals(o, FIRM).net, 87.66);
  o.discount.value = 500;                           // never below zero
  assert.equal(O.totals(o, FIRM).net, 0);
  assert.equal(O.totals(o, FIRM).margin, null);
  o.discount = { kind: 'pct', value: 0 };
  o.items.push(Object.assign(O.ownItem('Doprava'), { unit: 35, cost: 30 }));
  s = O.totals(o, FIRM);
  assert.equal(s.net, 135);
  near(s.own, 30);
  near(s.profit, 135 - s.cost);
  // not registered for VAT
  s = O.totals(o, Object.assign({}, FIRM, { vat_payer: false }));
  assert.deepEqual([s.vat, s.total], [0, 135]);
});

test('a price changed by hand shows the margin that is left', () => {
  const o = make();
  assert.equal(o.items.some(O.isManual), false);
  o.items[0].unit = 8;
  assert.equal(O.isManual(o.items[0]), true);
  near(O.itemMargin(o.items[0]), (8 - 7.7711) / 8);
  assert.equal(O.itemMargin(O.ownItem('x')), null);
});

test('warnings: below the costs, below the minimum, unknown costs', () => {
  const o = make();
  assert.deepEqual(O.warnings(o, FIRM), []);
  o.discount = { kind: 'eur', value: 22.22 };       // 77.78 > cost 77.77
  assert.deepEqual(O.warnings(o, FIRM), []);
  o.discount.value = 22.5;
  assert.deepEqual(O.warnings(o, FIRM), ['below_cost']);
  o.discount.value = 60;
  assert.deepEqual(O.warnings(o, FIRM), ['below_cost', 'below_min']);
  o.min_price = 40;                                 // exactly the minimum
  assert.deepEqual(O.warnings(o, FIRM), ['below_cost']);
  o.discount.value = 0;
  o.items.push(O.ownItem('Zváranie', 'hod'));
  o.items[0].qty = 9;
  assert.deepEqual(O.warnings(o, FIRM), ['own_cost', 'qty']);
  o.items[2].cost = 0;                              // zero is a known cost
  assert.deepEqual(O.warnings(o, FIRM), ['qty']);
});

test('what is missing on the paper', () => {
  assert.deepEqual(O.gaps(make(), FIRM), []);
  assert.deepEqual(O.gaps(make({ customer: {}, items: [] }),
    O.withCompany(null)), ['company', 'customer', 'items']);
  assert.deepEqual(O.gaps(make({ items: [O.ownItem('')],
    customer: { name: 'x' } }), FIRM), ['customer_address', 'item_empty']);
});

test('the paper: customer data, no costs, rates, markup or margin', () => {
  const o = make({ note: 'Ďakujeme', job_no: 'Z-7',
    discount: { kind: 'pct', value: 5 } });
  o.items[0].unit = 9.99;
  o.items.push(Object.assign(O.ownItem('Doprava'), { unit: 35,
    cost: 31.17, note: 'Testovo' }));
  const s = O.totals(o, FIRM);
  const csv = O.offerCsv(o, FIRM);
  const r = O.offerPdf(o, FIRM, FONTS());
  for (const x of [text(r), csv]) {
    for (const k of ['CP-2026-001', 'Z-7', 'Vzorová dielňa', 'IČO: 00000000',
      'IČ DPH: SK0000000000', 'IČ DPH: SK1111111111', 'Eva Príkladná',
      '23. 12. 2026', '6. 1. 2027', 'Príruba',
      'Oceľ S235, 10 mm, 200 × 200 mm', '120,5 × 80 mm', 'Testovo',
      'Medzisúčet', 'Zľava 5 %', 'Základ dane', 'DPH 23 %',
      'Cena spolu s DPH', 'Prevodom', 'Ďakujeme']) {
      assert.ok(x.includes(k), k);
    }
    assert.ok(!/marž|prirážk|náklad|sadzb|zisk|margin|markup|cost/i.test(x));
    for (const v of [s.cost, s.profit, 7.7711, 7.8005, 31.17, 61.23, 1.2345,
      28.58, s.margin * 100, s.markup * 100, 77.77]) {
      for (const d of [1, 2, 4]) {
        const q = v.toFixed(d).replace('.', ',');
        assert.ok(!x.includes(q), 'internal number ' + q);
      }
    }
    assert.ok(!x.includes('kg/ks'));
  }
  assert.ok(text(r).includes('Ján Vzorový'));
  o.show_kg = true;
  assert.ok(text(O.offerPdf(o, FIRM, FONTS())).includes('3,14 kg/ks'));
  o.lang = 'en';
  const en = text(O.offerPdf(o, FIRM, FONTS()));
  assert.ok(/Quotation/.test(en) && /Steel S235/.test(en)
    && /8 pcs/.test(en) && !/DPH|Dodávateľ|Cena/.test(en));
});

test('not registered for VAT: one sentence, no VAT anywhere', () => {
  const firm = Object.assign({}, FIRM, { vat_payer: false });
  const o = make({}, firm);
  for (const x of [text(O.offerPdf(o, firm, FONTS())), O.offerCsv(o, firm)]) {
    assert.ok(x.includes('Nie som platiteľ DPH'));
    assert.equal(x.match(/DPH/g).length, 1);
    assert.ok(!/SK0000000000|SK1111111111|Základ dane/.test(x));
    assert.ok(x.includes('Cena spolu'));
  }
});

test('a sent offer keeps the company data and VAT of its day', () => {
  const o = make();
  o.frozen = O.freeze(o, FIRM);
  assert.equal(o.frozen.sign, PIC);
  assert.equal(o.frozen.issuers, undefined);
  const later = Object.assign({}, FIRM, { name: 'Nový názov', vat: 25,
    vat_payer: false });
  assert.equal(O.totals(o, later).vat, 23);
  const x = text(O.offerPdf(o, later, FONTS()));
  assert.ok(x.includes('Vzorová dielňa') && !x.includes('Nový názov'));
  o.issuer.sign = false;
  assert.equal(O.freeze(o, FIRM).sign, null);
});

test('PDF: valid, pictures, every Slovak letter', () => {
  const o = make({ note: 'áäčďéíĺľňóôŕšťúýžÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ€×–²' });
  const s = Buffer.from(O.offerPdf(o, FIRM, FONTS()).pdf).toString('latin1');
  assert.ok(s.startsWith('%PDF-1.') && s.trimEnd().endsWith('%%EOF'));
  const at = Number(s.match(/startxref\s+(\d+)/)[1]);
  assert.equal(s.slice(at, at + 4), 'xref');
  s.slice(at).match(/\d{10} \d{5} n/g).forEach((r, i) => assert.ok(
    s.startsWith((i + 1) + ' 0 obj', Number(r.slice(0, 10)))));
  for (const ch of o.note) {
    const hex = ch.codePointAt(0).toString(16).toUpperCase()
      .padStart(4, '0');
    assert.ok(new RegExp('<' + hex + '>', 'i').test(s), ch);
  }
  assert.equal(s.match(/\/Width 400\/Height 100/g).length, 2);
});

test('a long offer: head of the table and page numbers on every page', () => {
  const items = Array.from({ length: 70 }, (x, i) => Object.assign({},
    make().items[0], { name: 'Diel ' + (i + 1) }));
  const r = O.offerPdf(make({ items, note: 'slovo '.repeat(400) }), FIRM,
    FONTS());
  const n = r.pages.length;
  assert.ok(n >= 4, String(n));
  assert.equal(Buffer.from(r.pdf).toString('latin1')
    .match(/\/Type\s*\/Page\b/g).length, n);
  r.pages.forEach((p, i) => {
    const x = text({ pages: [p] });
    assert.ok(x.includes('Strana ' + (i + 1) + ' z ' + n));
    assert.ok(x.includes('CP-2026-001'));
    if (/Diel \d/.test(x)) assert.ok(x.includes('Spolu bez DPH'));
    // nothing runs into the line above the page number
    for (const m of p.matchAll(/<text x="[^"]+" y="([\d.]+)"/g)) {
      assert.ok(Number(m[1]) <= 276 || Number(m[1]) === 284.5, m[1]);
    }
  });
  const all = text(r);
  for (let i = 1; i <= 70; i++) assert.ok(all.includes('Diel ' + i + '\n'));
  // a very long note of one item does not get lost either
  const own = Object.assign(O.ownItem('Práca'), { note: 'text '.repeat(1500) });
  const l = O.offerPdf(make({ items: [own] }), FIRM, FONTS());
  assert.ok(l.pages.length >= 3);
  assert.equal(text(l).match(/text/g).length, 1500);
});

test('the preview cannot run code from a name', () => {
  const o = make();
  o.items[0].name = '<script>x()</script>"&';
  const p = O.offerPdf(o, FIRM, FONTS()).pages.join('');
  assert.ok(!p.includes('<script') && p.includes('&lt;script&gt;'));
  o.items[0].name = '=HYPERLINK("x")';
  assert.ok(O.offerCsv(o, FIRM).includes("'=HYPERLINK"));
  assert.ok(O.offerCsv(o, FIRM).startsWith('﻿'));
});

test('copy and versions', () => {
  const o = Object.assign(make({ job_no: 'Z-7' }), { id: 4, state: 'sent',
    frozen: {}, version: 2 });
  assert.equal(O.fileName(o), 'ponuka-CP-2026-001-v2');
  assert.ok(text(O.offerPdf(Object.assign({}, o, { frozen: FIRM }), FIRM,
    FONTS())).includes('CP-2026-001 · verzia 2'));
  const c = O.copyOffer(o, FIRM, NOW + 30 * 86400e3);
  for (const k of ['id', 'number', 'state', 'version', 'frozen']) {
    assert.equal(c[k], undefined, k);
  }
  assert.deepEqual([c.job_no, c.date, c.valid], ['', '2027-01-22',
    '2027-02-05']);
  assert.equal(c.customer.name, 'Fiktívny a. s.');
});

test('estimate against reality with own items and a discount', () => {
  const o = make({ discount: { kind: 'eur', value: 10 },
    actual: { runs: 1, duration_s: 666, pierces: 11, arc_s: 0,
      cut_len_mm: 4444, pieces: 10 } });
  o.items.push(Object.assign(O.ownItem('Doprava'), { unit: 35, cost: 30 }));
  const r = O.compareOffer(o);
  near(r.plan.cost, 107.77);
  near(r.plan.profit, 125 - 107.77);
  near(r.real.cost, 60 + 10 + 666 / 3600 * 61.23 + 30);
  near(r.real.profit, 125 - r.real.cost);
  near(r.real.time, 1);
  o.actual = { runs: 0 };
  assert.equal(O.compareOffer(o).real, null);
  assert.equal(O.compareOffer(make({ calc: null })), null);
});

test('data of v0.5.0: company taken over, an old quote on the new paper',
  () => {
    const rates = { vat_payer: false, vat: 23, valid_days: 7, logo: PIC,
      firm: { name: 'Stará dielňa', address: 'Ulica 2',
        ids: 'IČO: 12 345 678, DIČ: 1234567890, IČ DPH: SK1234567890',
        contact: '+421 900 111 222, a@b.example' } };
    const c = O.withCompany(null, rates);
    assert.deepEqual([c.name, c.ico, c.dic, c.icdph, c.phone, c.email,
      c.vat_payer, c.valid_days], ['Stará dielňa', '12 345 678',
      '1234567890', 'SK1234567890', '+421 900 111 222', 'a@b.example', false,
      7]);
    const q = O.fromQuote({ job_no: 'Z-5', ts: NOW / 1000, note: '',
      customer: 'Ján Žltý\nKošice', material: MAT.name, thickness: 10,
      calc: CALC, rates });
    const x = text(O.offerPdf(q, c, FONTS()));
    assert.ok(x.includes('Z-5') && x.includes('Ján Žltý')
      && x.includes('Košice') && !x.includes('SK1234567890'));
    const e = O.withCompany(null);
    assert.deepEqual([e.name, e.ico, e.logo], ['', '', null]);
  });

test('money', () => {
  assert.equal(O.money(1234567.5, 'sk'), '1 234 567,50');
  assert.equal(O.money(1234.5, 'en'), '1,234.50');
  assert.equal(O.money(-0.001, 'sk'), '0,00');
  assert.equal(O.short(5, 2, 'sk') + O.short(2.5, 2, 'sk')
    + O.short(100, 2, 'sk'), '52,5100');
});
