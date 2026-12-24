// Unimo Studio: price calculation of a nested sheet
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Pure functions, no DOM. Money is in the currency of the rates, lengths
// in mm, areas in mm2, times in seconds. No price has a built-in value:
// what the admin did not fill in is 0 and is reported.
import * as G from './cam-geom.js';

export const DEFAULT_RATES = {
  v: 1, currency: 'EUR',
  hour: 0,                 // machine and operator, per hour
  setup: 0,                // once per job
  pierce: 0, arc_min: 0,   // consumables: per pierce, per minute of arc
  margin: 0,               // markup on top of the costs, %
  min_price: 0,            // lowest price of a job without VAT, a warning
  vat: 23, vat_payer: true,
  area: 'strip',           // which sheet area is charged, see AREAS
  kg: {},                  // price per kg: {s235: 1.2, ...}
  density: {},             // kg/m3 when other than DENSITY
  sheets: {},              // price of a whole sheet: {name: {price, w, h}}
  profile: {               // tubes (step E): by: {key: 'm'|'kg'}, price: {key:
    by: {}, price: {},     // price per m}; cuts and handling in money
    cut_straight: 0, cut_slant: 0, handling: 0 },
  valid_days: 14,
  logo: null,              // {w, h, jpeg: base64}, on the machine only
  firm: { name: '', address: '', ids: '', contact: '' },
};
export const AREAS = ['strip', 'sheet', 'net'];
export const DENSITY = { s235: 7850, s355: 7850, ss: 7900 };

export function withDefaults(r) {
  const o = Object.assign({}, DEFAULT_RATES, r || {});
  for (const k of ['kg', 'density', 'sheets', 'firm', 'profile']) {
    o[k] = Object.assign({}, DEFAULT_RATES[k], (r && r[k]) || {});
  }
  // before v0.5.0-rc.3 the time was guessed from these two
  delete o.rapid;
  delete o.extra_s;
  return o;
}

// The group a price per kg belongs to; own materials by their name
export function group(mat) {
  return DENSITY[mat.material] ? mat.material : (mat.name || 'other');
}

export function density(mat, rates) {
  return Number(rates.density[group(mat)]) || DENSITY[mat.material] || 7850;
}

const num = (v) => Math.max(0, Number(v) || 0);
export const cents = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

// The part of a closed outline under the line y = top
function below(poly, top) {
  const out = [];
  poly.forEach((b, i) => {
    const a = poly[(i + poly.length - 1) % poly.length];
    if ((a[1] <= top) !== (b[1] <= top)) {
      out.push([a[0] + (b[0] - a[0]) * (top - a[1]) / (b[1] - a[1]), top]);
    }
    if (b[1] <= top) out.push(b);
  });
  return out;
}

// What the price is made of, from the layout and its cuts. time = jobTime()
// of the program, the one the header of the program shows as well.
export function jobData(placed, cuts, len, sheet, strip, time) {
  const types = new Map();
  placed.forEach((p) => {
    const area = Math.abs(G.signedArea(p.outer)) - p.holes.reduce((s, h) =>
      s + Math.abs(G.signedArea(h)), 0);
    const line = [p.outer].concat(p.holes).reduce((s, l) => s
      + G.pathLength(l, true), 0);
    const t = types.get(p.src) || { name: p.name, qty: 0, area, line,
      w: p.w, h: p.h, bbox: p.rot % 180 === 0 ? 0 : 1 };
    // the size of the part as it was drawn, when it is on the sheet so
    if (t.bbox && p.rot % 180 === 0) {
      Object.assign(t, { w: p.w, h: p.h, bbox: 0 });
    }
    t.qty += 1;
    types.set(p.src, t);
  });
  // openings of a used sheet are neither charged nor paid again
  const open = (top) => (sheet.blocks || []).reduce((s, b) => s
    + Math.abs(G.signedArea(below(b, top))), 0);
  const top = Math.min(sheet.h, strip.h);
  return {
    parts: Array.from(types.values()).map(({ name, qty, area, line, w, h }) =>
      ({ name, qty, area, line, w, h })),
    pierces: cuts.length, cut: len.cut, rapid: len.rapid,
    time: { cut: time.cut, rapid: time.rapid, pierce: time.pierce,
      total: time.total, arc: time.arc },
    sheet_area: Math.max(0, sheet.w * sheet.h - open(sheet.h)),
    strip_area: Math.max(0, sheet.w * top - open(top)),
    sheet_w: sheet.w, sheet_h: sheet.h,
  };
}

// opts: {repeat: how many sheets like this}
export function calculate(job, mat, ratesIn, opts) {
  const rates = withDefaults(ratesIn);
  const n = Math.max(1, Math.floor(Number(opts && opts.repeat) || 1));
  const net = job.parts.reduce((s, p) => s + p.area * p.qty, 0);
  let area = net;
  if (rates.area === 'sheet') area = job.sheet_area;
  else if (rates.area === 'strip') {
    area = Math.max(net, Math.min(job.sheet_area, job.strip_area));
  }
  const kgOf = (a) => a * num(mat.thickness) * density(mat, rates) / 1e9;
  const missing = [];
  const need = (v, key) => { if (!(v > 0)) missing.push(key); return num(v); };
  const whole = rates.sheets[mat.name];
  let material;
  let by;
  if (whole && whole.price > 0 && whole.w > 0 && whole.h > 0) {
    material = whole.price * area / (whole.w * whole.h);
    by = 'sheet';
  } else {
    material = kgOf(area) * need(rates.kg[group(mat)], 'material');
    by = 'kg';
  }
  const { time } = job;                     // seconds of one run
  if (!(mat.feed > 0)) missing.push('feed');
  const costs = {
    material: material * n,
    machine: time.total * n / 3600 * need(rates.hour, 'hour'),
    consumables: (job.pierces * num(rates.pierce)
      + time.arc / 60 * num(rates.arc_min)) * n,
    setup: num(rates.setup),
  };
  if (!rates.pierce && !rates.arc_min) missing.push('consumables');
  const cost = costs.material + costs.machine + costs.consumables
    + costs.setup;
  const k = 1 + num(rates.margin) / 100;
  // The price goes to the parts: material by area, the rest by the length
  // of the cut. The total is the sum of the rounded prices of the parts,
  // so the quote adds up to the cent.
  const line = job.parts.reduce((s, p) => s + p.line * p.qty, 0);
  const items = job.parts.map((p) => {
    const share = (net ? costs.material * p.area / net : 0)
      + (line ? (cost - costs.material) * p.line / line : 0);
    const unit = cents(share * k / n);         // share = n sheets, 1 piece
    const qty = p.qty * n;
    return { name: p.name, w: p.w, h: p.h, qty, unit, cost: share / n,
      kg: kgOf(p.area), total: cents(unit * qty) };
  });
  const price = cents(items.reduce((s, q) => s + q.total, 0));
  const vat = rates.vat_payer ? cents(price * num(rates.vat) / 100) : 0;
  return { repeat: n, time, seconds: time.total * n, costs, cost, by,
    margin: price - cost, price, vat, total: cents(price + vat), items,
    missing, kg_net: kgOf(net) * n, kg: kgOf(area) * n, area: area * n,
    waste: area > 0 ? 1 - net / area : 0,
    pieces: items.reduce((s, q) => s + q.qty, 0),
    cut: job.cut * n, pierces: job.pierces * n, arc: time.arc * n };
}

// The saved quote against the runs with the same job number. The
// material and the setup are taken as calculated, time and consumables
// as they really were; the rates are those of the quote.
export function compare(q) {
  const a = q.actual;
  if (!a || !a.runs) return null;
  const r = withDefaults(q.rates);
  const c = q.calc;
  const costs = { material: c.costs.material, setup: c.costs.setup,
    machine: num(a.duration_s) / 3600 * num(r.hour),
    consumables: num(a.pierces) * num(r.pierce)
      + num(a.arc_s) / 60 * num(r.arc_min) };
  const cost = costs.material + costs.setup + costs.machine
    + costs.consumables;
  const diff = (now, plan) => (plan > 0 ? now / plan - 1 : null);
  return { costs, cost, profit: c.price - cost,
    time: diff(num(a.duration_s), c.seconds),
    pierces: diff(num(a.pierces), c.pierces),
    cut: diff(num(a.cut_len_mm), c.cut), money: diff(cost, c.cost),
    done: num(a.pieces) >= c.pieces };
}
