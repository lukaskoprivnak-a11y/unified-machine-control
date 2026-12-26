// Unimo Studio CAM: the cutting plan of bars (tubes) - which piece lies on
// which bar and every cut with its position. No DOM, unit tested.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The rules are those of the approved cutting plan v5 (CNC only):
//  - positions are measured from the original free end of the bar (zero),
//    along one straight line on "side 1": the side where the pieces A are
//    longer,
//  - cut 0 squares the start of the bar: `start` mm plus one kerf,
//  - pieces with a slanted end lie turned against each other: A (turned
//    0 deg) and B (turned 180 deg) share one slanted cut,
//  - a kerf follows EVERY piece, also the last one; a slanted cut takes
//    kerf / cos(angle) along the bar (angle from the square cut),
//  - a slanted cut through a wall of thickness t leans by t * tan(angle) *
//    cos(azimuth) from the outer to the inner face. With `overhang` 'a' or
//    'b' the cut is moved by that much so that the material of piece A (or
//    B) does not pass the plane of the cut: the lengths of the pieces change
//    by the shift (shown in the plan), the bar needs the same length,
//  - the chuck holds the last `chuck` mm of the bar: they cannot be cut and
//    belong to the remainder.
// The lengths come from cam-bar.js (unitUse), the same code as the
// remainder shown on the Profile screen (step C): one source.
import { BAR_DEFAULTS, slant, unitUse, kerfAlong } from './cam-bar.js';
import { dec } from './fmt.js';

export const MIN_REST_DEFAULT = 300;

// what step 0.8.0 will fill in (rotary axis, window, bar feed, finding the
// new end by touch, stages with overlap): kept in the plan as empty data
export const RESERVED = { rotary_axis: null, window_mm: null,
  feed_per_burn: null, touch_new_end: null, stages: null };

const r2 = (v) => Math.round(v * 100) / 100;

// the section of a record: same key = same profile (bars can be shared)
export function profileKey(rec) {
  const p = rec.profile;
  if (rec.kind === 'tube') return 'tube:' + r2(p.od) + 'x' + r2(p.wall);
  return 'rect:' + r2(p.w) + 'x' + r2(p.h) + 'x' + r2(p.wall);
}

// "Ø40×2" or "40×20×2" (the name of the kind is added by the screen)
export function dimsOf(rec) {
  const p = rec.profile;
  return rec.kind === 'tube'
    ? 'Ø' + dec(p.od, 2) + '×' + dec(p.wall, 2)
    : dec(p.w, 2) + '×' + dec(p.h, 2) + '×' + dec(p.wall, 2);
}

export function optionsOf(opts) {
  return Object.assign({ minRest: MIN_REST_DEFAULT }, BAR_DEFAULTS, opts);
}

function pieceOf(rec) {
  const p = rec.profile;
  return { length: p.length, lengthShort: p.lengthShort, ends: p.ends };
}

// units of one part: a pair of pieces, a lone slanted piece, a single piece
function unitsOf(part, o) {
  const tilts = slant(part.piece);
  const out = [];
  let n = 0;
  const tok = () => part.id + '#' + (++n);
  if (tilts.length === 1) {
    for (let i = 0; i < Math.floor(part.qty / 2); i++) {
      out.push({ part, kind: 'pair', tokens: [tok(), tok()],
        use: unitUse(part.piece, 'pair', o) });
    }
    if (part.qty % 2) {
      out.push({ part, kind: 'lone', tokens: [tok()],
        use: unitUse(part.piece, 'lone', o) });
    }
  } else {
    for (let i = 0; i < part.qty; i++) {
      out.push({ part, kind: 'single', tokens: [tok()],
        use: unitUse(part.piece, 'single', o) });
    }
  }
  return out;
}

// the units that a bar's ordered pieces (tokens "partId#n") make: two
// neighbouring pieces of a part with one slanted end share a cut (a pair)
function unitsFromTokens(parts, tokens, o, seen) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const ok = [];
  for (const tk of tokens) {
    const i = tk.lastIndexOf('#');
    const part = byId.get(tk.slice(0, i));
    const k = Number(tk.slice(i + 1));
    if (!part || !(k >= 1 && k <= part.qty) || seen.has(tk)) continue;
    seen.add(tk);
    ok.push({ tk, part });
  }
  const out = [];
  for (let i = 0; i < ok.length; i++) {
    const { tk, part } = ok[i];
    const one = slant(part.piece).length === 1;
    if (one && ok[i + 1] && ok[i + 1].part === part) {
      out.push({ part, kind: 'pair', tokens: [tk, ok[i + 1].tk],
        use: unitUse(part.piece, 'pair', o) });
      i++;
    } else {
      out.push({ part, kind: one ? 'lone' : 'single', tokens: [tk],
        use: unitUse(part.piece, one ? 'lone' : 'single', o) });
    }
  }
  return out;
}

// how far the cut plane leans through the wall (mm): t * tan * cos(az)
export function overhangOf(wall, ends) {
  let best = 0;
  for (const e of ends || []) {
    const a = Math.abs(Number(e && e.angle) || 0);
    if (!a) continue;
    const az = (Number(e.azimuth) || 0) * Math.PI / 180;
    best = Math.max(best, wall * Math.tan(a * Math.PI / 180)
      * Math.abs(Math.cos(az)));
  }
  return best;
}

// the cuts of one bar, in the order they are made
function cutsOf(bar, o, label) {
  const cuts = [];
  // a saddle end is cut by its own pass: the slot of a cut is one kerf
  // wider for each saddle end at it
  const leftSaddle = (u) => !!(u && u.part.piece.ends[0]
    && u.part.piece.ends[0].saddle);
  const rightSaddle = (u) => !!(u && u.part.piece.ends[1]
    && u.part.piece.ends[1].saddle);
  const extraAfter = (i) => (rightSaddle(bar.units[i]) ? 1 : 0)
    + (leftSaddle(bar.units[i + 1]) ? 1 : 0);
  const lead = o.start + o.kerf + (leftSaddle(bar.units[0]) ? o.kerf : 0);
  cuts.push({ kind: 'square', angle: 0, from: 0, width: lead, to: lead,
    label: '', turn: null });
  let p = lead;
  for (let ui = 0; ui < bar.units.length; ui++) {
    const u = bar.units[ui];
    const part = u.part;
    const pc = part.piece;
    const L = pc.length;
    const tilt = Math.max(0, ...slant(pc));
    const lens = { long: L, short: pc.lengthShort };
    const n = ++part.count;
    const kS = kerfAlong(o.kerf, tilt);
    // the cut plane leans through the wall: move the cut so that the
    // chosen piece does not pass the plane (A: towards A, B: towards B)
    const lean = tilt ? overhangOf(part.wall, pc.ends) : 0;
    const sh = o.overhang === 'a' ? -lean : o.overhang === 'b' ? lean : 0;
    const note = tilt ? { lean, shift: sh, nom: lens } : {};
    const sl = (x) => (x === null || x === undefined ? x : x + sh);
    const add = (c) => cuts.push(Object.assign({ part: part.id,
      lens }, note, c));
    const tk = u.tokens || [];
    if (u.kind === 'pair') {
      const short = pc.lengthShort || L;
      add({ kind: 'slant', angle: tilt, from: p + L + sh, width: kS,
        to: p + L + sh + kS, label: label(part, 'A' + n), turn: 0,
        shared: true, tok: tk[0],
        lens: { long: L + sh, short: sl(pc.lengthShort) } });
      const end = p + L + kS + short;
      add({ kind: 'straight', angle: 0, from: end, width: o.kerf,
        to: end + o.kerf, label: label(part, 'B' + n), turn: 180, tok: tk[1],
        lens: { long: L - sh, short: pc.lengthShort === null
          || pc.lengthShort === undefined ? pc.lengthShort
            : pc.lengthShort - sh } });
      p = end + o.kerf;
    } else if (u.kind === 'lone') {
      add({ kind: 'slant', angle: tilt, from: p + L + sh, width: kS,
        to: p + L + sh + kS, label: label(part, 'A' + n), turn: 0,
        tok: tk[0], lens: { long: L + sh, short: sl(pc.lengthShort) } });
      p += L + sh + kS;
    } else if (!tilt) {
      const wd = o.kerf * (1 + extraAfter(ui));
      add({ kind: 'straight', angle: 0, from: p + L, width: wd,
        to: p + L + wd, label: label(part, String(n)), turn: null,
        tok: tk[0] });
      p += L + wd;
    } else {
      add({ kind: 'slant', angle: tilt, from: p + L + sh, width: kS,
        to: p + L + sh + kS, label: label(part, String(n)), turn: null,
        tok: tk[0], lens: { long: L + sh, short: sl(pc.lengthShort) } });
      p += L + sh + kS;
    }
  }
  cuts.forEach((c, i) => { c.no = i; });
  return { cuts, end: p };
}

// recs: the saved profile records; rests: the bar remnants of the stock
// ({id, key, material, length, state}); opts: bar, start, kerf, chuck,
// minRest, useRests.
// -> {ok, problems: [{key, args}], groups, bars, opts, reserved}
export function buildPlan(recs, rests, opts) {
  const o = optionsOf(opts);
  const problems = [];
  const lead = o.start + o.kerf;
  const list = (recs || []).filter((r) => r && r.profile && r.qty > 0);
  const plan = { ok: false, problems, groups: [], bars: [], opts: o,
    reserved: Object.assign({}, RESERVED) };
  if (!list.length) {
    problems.push({ key: 'no_profiles', args: {} });
    return plan;
  }
  if (!(o.bar > lead + o.chuck)) {
    problems.push({ key: 'bar_short', args: { bar: o.bar, lead, chuck:
      o.chuck } });
    return plan;
  }
  const byKey = new Map();
  for (const rec of list) {
    const key = profileKey(rec) + '|' + (rec.material || '');
    if (!byKey.has(key)) {
      byKey.set(key, { id: key, key: profileKey(rec), material: rec.material || '',
        kind: rec.kind, dims: dimsOf(rec), parts: [], bars: [] });
    }
    byKey.get(key).parts.push({ id: rec.id, name: rec.name,
      qty: Math.floor(rec.qty), piece: pieceOf(rec), count: 0,
      wall: Number(rec.profile.wall) || 0 });
  }
  const free = (o.useRests === false ? [] : (rests || [])).filter((r) =>
    r.state === 'free' && r.length > 0).map((r) => Object.assign({}, r));
  let no = 0;
  for (const g of byKey.values()) {
    const cap = o.bar - lead - o.chuck;
    let bad = false;
    for (const part of g.parts) {
      const min = slant(part.piece).length === 1
        ? unitUse(part.piece, 'lone', o) : unitUse(part.piece, 'single', o);
      if (min > cap + 1e-9) {
        bad = true;
        problems.push({ key: 'too_long', args: { name: part.name,
          need: min, cap } });
      }
    }
    plan.groups.push(g);
    if (bad) continue;
    const units = [];
    g.parts.forEach((part) => units.push(...unitsOf(part, o)));
    // the longest first: a reasonable layout, the measures are what counts
    units.sort((a, b) => b.use - a.use);
    const matching = free.filter((r) => r.key === g.key
      && (r.material || '') === g.material && !r.taken);
    const bars = [];
    const open = (len, rest) => {
      const b = { len, rest, room: len - lead - o.chuck, units: [] };
      bars.push(b);
      return b;
    };
    const lay = o.layout && o.layout[g.id];
    if (lay && lay.length) {
      // a manual arrangement: the order of the pieces on every bar
      const seen = new Set();
      for (const lb of lay) {
        const rest = lb.src ? matching.find((r) => r.id === lb.src
          && !r.taken) : null;
        if (rest) rest.taken = true;
        const b = open(rest ? rest.length : o.bar, rest);
        b.units = unitsFromTokens(g.parts, lb.tokens || [], o, seen);
        for (const u of b.units) b.room -= u.use;
      }
      // pieces that the arrangement does not know (more pieces now)
      const extra = [];
      for (const part of g.parts) {
        for (let k = 1; k <= part.qty; k++) {
          const tk = part.id + '#' + k;
          if (!seen.has(tk)) extra.push(tk);
        }
      }
      for (const u of unitsFromTokens(g.parts, extra, o, seen)) {
        let b = bars.find((x) => x.room >= u.use - 1e-9);
        if (!b) b = open(o.bar, null);
        b.units.push(u);
        b.room -= u.use;
      }
      for (let i = bars.length - 1; i >= 0; i--) {
        if (!bars[i].units.length) {
          if (bars[i].rest) bars[i].rest.taken = false;
          bars.splice(i, 1);
        }
      }
    } else {
      for (const u of units) {
        let b = bars.find((x) => x.room >= u.use - 1e-9);
        if (!b) {
          const cand = matching.filter((r) => !r.taken
            && r.length - lead - o.chuck >= u.use - 1e-9)
            .sort((x, y) => x.length - y.length)[0];
          if (cand) { cand.taken = true; b = open(cand.length, cand); }
          else b = open(o.bar, null);
        }
        b.units.push(u);
        b.room -= u.use;
      }
    }
    const label = (part, mark) => (g.parts.length > 1
      ? part.name + ' ' : '') + mark;
    for (const b of bars) {
      const { cuts, end } = cutsOf(b, o, label);
      const rest = b.len - end;
      const restLen = Math.floor(rest * 10) / 10;
      const over = b.room < -1e-9;
      if (over) problems.push({ key: 'overfull', args: { no: no + 1 } });
      const bar = { no: ++no, group: g.key, gid: g.id, over,
        tokens: b.units.flatMap((u) => u.tokens), length: b.len,
        restId: b.rest ? b.rest.id : '', restLabel: b.rest ? b.rest.label
          || '' : '', cuts, end, lead, rest, chuck: o.chuck,
        usable: Math.max(0, rest - o.chuck), restLen,
        keep: restLen >= o.minRest,
        pieces: cuts.filter((c) => c.label !== '').length,
        used: b.units.reduce((a, u) => a + u.use, 0) };
      g.bars.push(bar);
      plan.bars.push(bar);
    }
  }
  plan.ok = !problems.length;
  return plan;
}
