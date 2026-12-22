// Unimo Studio: a quote for the customer as PDF and CSV
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The quote shows parts and prices only. Rates, costs and the margin
// never get into these files. No DOM.
import { Pdf } from './pdf.js';

// [Slovak, English]
const T = {
  title: ['Cenová ponuka', 'Quotation'],
  job: ['Číslo zákazky', 'Job number'],
  date: ['Dátum', 'Date'],
  valid: ['Platí do', 'Valid until'],
  customer: ['Zákazník', 'Customer'],
  supplier: ['Dodávateľ', 'Supplier'],
  material: ['Materiál', 'Material'],
  part: ['Diel', 'Part'],
  size: ['Rozmer (mm)', 'Size (mm)'],
  kg: ['Hmotnosť/ks (kg)', 'Weight/pc (kg)'],
  qty: ['Kusov', 'Quantity'],
  unit: ['Cena/ks', 'Price/pc'],
  sum: ['Spolu', 'Total'],
  net: ['Cena bez DPH', 'Price without VAT'],
  vat: ['DPH {p} %', 'VAT {p} %'],
  total: ['Cena s DPH', 'Price with VAT'],
  total_no: ['Cena spolu', 'Total price'],
  novat: ['Dodávateľ nie je platiteľom DPH.',
    'The supplier is not registered for VAT.'],
  note: ['Poznámka', 'Note'],
  page: ['Strana {a} z {b}', 'Page {a} of {b}'],
};

function tr(lang, key, args) {
  let s = T[key][lang === 'en' ? 1 : 0];
  for (const [k, v] of Object.entries(args || {})) {
    s = s.replace('{' + k + '}', v);
  }
  return s;
}

export function money(v, lang) {
  const [a, b] = Math.abs(v).toFixed(2).split('.');
  const g = a.replace(/\B(?=(\d{3})+$)/g, lang === 'en' ? ',' : ' ');
  return (v < 0 ? '-' : '') + g + (lang === 'en' ? '.' : ',') + b;
}

export function dec(v, n, lang) {
  const s = v.toFixed(n);
  return lang === 'en' ? s : s.replace('.', ',');
}

const day = (ts) => {
  const d = new Date(ts * 1000);
  return d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear();
};
const size = (q, lang) => dec(q.w, 1, lang).replace(/[.,]0$/, '') + ' × '
  + dec(q.h, 1, lang).replace(/[.,]0$/, '');
export const symbol = (c) => (c === 'EUR' ? '€' : c);

// q: {job_no, ts, customer, note, material, calc, rates}
// logo: {w, h, jpeg: base64} or nothing
export function quotePdf(q, lang, fonts, logo) {
  const c = q.calc;
  const r = q.rates;
  const firm = r.firm || {};
  const cur = ' ' + symbol(r.currency);
  const t = (k, a) => tr(lang, k, a);
  const p = new Pdf(fonts, { title: t('title') + ' ' + q.job_no,
    author: firm.name });
  const L = 18;
  const R = 192;
  const gray = [0.4, 0.4, 0.4];
  let top = 0;
  if (logo && logo.jpeg && logo.w > 0 && logo.h > 0) {
    const k = Math.min(70 / logo.w, 20 / logo.h);
    p.jpeg(Uint8Array.from(atob(logo.jpeg), (ch) => ch.charCodeAt(0)),
      logo.w, logo.h, L, 12, logo.w * k, logo.h * k);
    top = Math.max(0, logo.h * k - 4);
  }
  p.text(L, 26 + top, t('title'), { size: 20, bold: true });
  p.text(R, 26 + top, q.job_no, { size: 14, bold: true, align: 'right' });
  p.line(L, 31 + top, R, 31 + top, 0.5);
  // two addresses side by side
  let y = 39 + top;
  const column = (x, head, lines, first) => {
    let v = y;
    if (lines.length) p.text(x, v, head, { size: 8, color: gray });
    v += 5;
    for (const l of lines) {
      for (const s of p.wrap(l, 82, 10, l === first)) {
        p.text(x, v, s, { size: 10, bold: l === first });
        v += 4.8;
      }
    }
    return v;
  };
  const a = column(L, t('supplier'), [firm.name, firm.address, firm.ids,
    firm.contact].filter((x) => x), firm.name);
  const b = column(108, t('customer'), [q.customer || '–'], '');
  y = Math.max(a, b) + 4;
  const valid = q.ts + (Number(r.valid_days) || 0) * 86400;
  [[t('job'), q.job_no], [t('date'), day(q.ts)], [t('valid'), day(valid)],
    [t('material'), q.material]].forEach(([k, v], i) => {
    const x = L + i * 43.5;
    p.text(x, y, k, { size: 8, color: gray });
    p.wrap(v, 41, 10, true).slice(0, 2).forEach((s, j) =>
      p.text(x, y + 5 + j * 4.6, s, { size: 10, bold: true }));
  });
  y += 16;
  const cols = [[L + 1, 'left', 'part'], [92, 'right', 'size'],
    [122, 'right', 'kg'], [142, 'right', 'qty'], [166, 'right', 'unit'],
    [R - 1, 'right', 'sum']];
  const head = () => {
    p.box(L, y - 5, R - L, 7.5, 0.92);
    cols.forEach(([x, align, k]) => p.text(x, y, t(k), { size: 8.5, align,
      bold: true }));
    y += 8;
  };
  const room = (h) => {
    if (y + h <= 275) return false;
    p.newPage();
    y = 25;
    return true;
  };
  head();
  for (const it of c.items) {
    const name = p.wrap(it.name, 46, 9.5);
    if (room(name.length * 4.6 + 3)) head();
    name.forEach((s, j) => p.text(L + 1, y + j * 4.6, s, { size: 9.5 }));
    [size(it, lang), dec(it.kg, 2, lang), String(it.qty),
      money(it.unit, lang) + cur, money(it.total, lang) + cur]
      .forEach((s, j) => p.text(cols[j + 1][0], y, s, { size: 9.5,
        align: 'right' }));
    y += name.length * 4.6 + 1;
    p.line(L, y - 2.4, R, y - 2.4, 0.1, 0.75);
    y += 2;
  }
  room(34);
  y += 4;
  const sum = (k, v, bold) => {
    p.text(150, y, k, { size: bold ? 12 : 10, bold, align: 'right' });
    p.text(R - 1, y, money(v, lang) + cur, { size: bold ? 12 : 10, bold,
      align: 'right' });
    y += bold ? 8 : 6;
  };
  if (r.vat_payer) {
    sum(t('net'), c.price);
    sum(t('vat', { p: String(r.vat).replace('.', lang === 'en' ? '.' : ',') }),
      c.vat);
    y += 1;
    sum(t('total'), c.total, true);
  } else {
    sum(t('total_no'), c.total, true);
    p.text(R - 1, y - 2, t('novat'), { size: 8.5, color: gray,
      align: 'right' });
    y += 4;
  }
  if (q.note) {
    y += 3;
    room(14);
    p.text(L, y, t('note'), { size: 8, color: gray });
    y += 5;
    for (const s of p.wrap(q.note, R - L, 10)) {
      room(5);
      p.text(L, y, s, { size: 10 });
      y += 4.8;
    }
  }
  p.pages.forEach((ops, i) => {
    p.out = ops;
    p.text(R, 287, t('page', { a: i + 1, b: p.pages.length }), { size: 8,
      color: gray, align: 'right' });
  });
  return p.save();
}

// Like the CSV of the work log: BOM, ";", decimal comma - opens correctly
// in Excel and Numbers with the Slovak settings
export function quoteCsv(q, lang) {
  const c = q.calc;
  const r = q.rates;
  const t = (k, a) => tr(lang, k, a);
  const n = (v, d) => v.toFixed(d).replace('.', ',');
  const cell = (v) => {
    let s = String(v === undefined || v === null ? '' : v);
    // a name must not run as a formula in the table
    if (/^[=+\-@\t\r]/.test(s) && !/^-?[\d,]+$/.test(s)) s = "'" + s;
    return /[";\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const rows = [[t('title'), q.job_no], [t('date'), day(q.ts)],
    [t('customer'), q.customer || ''], [t('material'), q.material], [],
    [t('part'), t('size'), t('kg'), t('qty'), t('unit') + ' ('
      + r.currency + ')', t('sum') + ' (' + r.currency + ')']];
  for (const it of c.items) {
    rows.push([it.name, size(it, 'sk'), n(it.kg, 2), it.qty, n(it.unit, 2),
      n(it.total, 2)]);
  }
  rows.push([]);
  if (r.vat_payer) {
    rows.push([t('net'), '', '', '', '', n(c.price, 2)],
      [t('vat', { p: n(Number(r.vat) || 0, 1).replace(/,0$/, '') }), '', '',
        '', '', n(c.vat, 2)], [t('total'), '', '', '', '', n(c.total, 2)]);
  } else rows.push([t('total_no'), '', '', '', '', n(c.total, 2)]);
  if (q.note) rows.push([], [t('note'), q.note]);
  return '﻿' + rows.map((x) => x.map(cell).join(';')).join('\r\n')
    + '\r\n';
}
