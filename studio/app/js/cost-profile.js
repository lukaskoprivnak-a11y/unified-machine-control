// Unimo Studio: price of tubes for an offer (step E)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Pure functions, no DOM. The material is charged by the length of bar a
// piece takes in the cutting plan (the remainder that goes back to the
// stock is not charged, a scrap remainder is), by the metre or by the
// kilogram (the weight from the cross section and the density). The cuts
// are charged per cut, a straight cut and a slanted cut separately (the
// shared slanted cut of a pair counts once), and the handling per piece.
// The markup is a percentage of the costs, like for sheets (rates.margin).
// Nothing here goes to a paper: the offer gets only the unit price.
import { cents, withDefaults, DENSITY } from './cost.js';
import { profileKey, dimsOf } from './cam-plan.js';

const num = (v) => Math.max(0, Number(v) || 0);
const matKey = (m) => String(m || '').toLowerCase().replace(/\s+/g, '');

// cross section in mm2
export function areaOf(rec) {
  const p = rec.profile;
  if (rec.kind === 'tube') {
    const i = Math.max(0, p.od - 2 * p.wall);
    return Math.PI / 4 * (p.od * p.od - i * i);
  }
  const rO = Math.min(num(p.rOuter), p.w / 2, p.h / 2);
  const rI = Math.max(0, rO - p.wall);
  return p.w * p.h - Math.max(0, p.w - 2 * p.wall) * Math.max(0, p.h
    - 2 * p.wall) - (4 - Math.PI) * (rO * rO - rI * rI);
}

export function densityOf(material, rates) {
  const k = matKey(material);
  return num(rates.density[k]) || DENSITY[k] || 7850;
}

// kg of one metre of the profile
export const kgPerM = (rec, rates) => areaOf(rec) / 1e6
  * densityOf(rec.material, rates);

// What a plan costs, part by part.
// plan: buildPlan(); recs: the records of the plan; ratesIn: the rates
// -> {items, missing, parts}; items are the lines of an offer
export function profileItems(plan, recs, ratesIn) {
  const rates = withDefaults(ratesIn);
  const R = rates.profile;
  const k = 1 + num(rates.margin) / 100;
  const byId = new Map(recs.map((r) => [r.id, r]));
  const acc = new Map();
  const of = (id) => {
    if (!acc.has(id)) {
      acc.set(id, { mm: 0, straight: 0, slant: 0, bars: new Set() });
    }
    return acc.get(id);
  };
  for (const bar of plan.bars) {
    const pieces = bar.cuts.filter((c) => c.label && c.part);
    const W = pieces.reduce((s, c) => s + c.lens.long, 0);
    if (!pieces.length || !(W > 0)) continue;
    // the stored remainder goes back to the stock, it is not charged
    const charged = bar.length - (bar.keep ? bar.restLen : 0);
    for (const c of pieces) {
      const a = of(c.part);
      const share = c.lens.long / W;
      a.mm += charged * share;
      a.bars.add(bar.no);
      if (c.kind === 'slant') a.slant += 1; else a.straight += 1;
    }
    // the squaring cut is shared by the pieces of the bar by length
    for (const c of pieces) of(c.part).straight += c.lens.long / W;
  }
  const items = [];
  const missing = new Set();
  const parts = [];
  for (const [id, a] of acc) {
    const rec = byId.get(id);
    if (!rec) continue;
    const key = profileKey(rec);
    const by = R.by[key] === 'm' ? 'm' : 'kg';
    const metres = a.mm / 1000;
    const kgm = kgPerM(rec, rates);
    let price = 0;
    let material;
    if (by === 'm') {
      price = num(R.price[key]);
      material = metres * price;
    } else {
      price = num(rates.kg[matKey(rec.material)]);
      material = metres * kgm * price;
    }
    if (!(price > 0)) missing.add('profile_price');
    if (!(num(R.cut_straight) > 0) && !(num(R.cut_slant) > 0)) {
      missing.add('profile_cut');
    }
    const cuts = a.straight * num(R.cut_straight) + a.slant
      * num(R.cut_slant);
    const handling = rec.qty * num(R.handling);
    const cost = material + cuts + handling;
    const qty = Math.floor(rec.qty);
    const unit = cents(cost * k / qty);
    const p = rec.profile;
    items.push({ kind: 'profile', name: rec.name, note: '', key,
      kindOf: rec.kind, dims: dimsOf(rec), material: rec.material || '',
      steel: ['s235', 's355'].includes(matKey(rec.material)),
      length: p.length, lengthShort: p.lengthShort,
      m: p.length / 1000, kg: kgm * p.length / 1000, qty,
      calc_qty: qty, mj: 'ks', unit, calc_unit: unit, cost: cost / qty,
      by, bars: a.bars.size });
    parts.push({ id, by, metres, kg: metres * kgm, material, cuts, handling,
      straight: a.straight, slant: a.slant, cost });
  }
  return { items, missing: Array.from(missing), parts };
}
