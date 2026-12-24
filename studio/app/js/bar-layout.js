// Unimo Studio CAM: the manual order of pieces on the bars - moving a piece
// or a pair, checking the fit, the cost of splitting a slanted pair. No DOM,
// unit tested.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// A layout is { [group id]: [{ src, tokens: ['partId#1', ...] }, ...] }:
// for every group of identical profiles the bars (src = id of a stored
// remnant or '') and the order of their pieces. cam-plan.js turns it into
// cuts; two neighbouring pieces of a part with one slanted end share one
// cut (a pair).
import { buildPlan } from './cam-plan.js';

const clone = (v) => JSON.parse(JSON.stringify(v));

// the layout that a plan stands for
export function layoutOf(plan) {
  const out = {};
  for (const b of plan.bars) {
    (out[b.gid] = out[b.gid] || []).push({ src: b.restId || '',
      tokens: b.tokens.slice() });
  }
  return out;
}

// the units of one bar as arrays of tokens (a pair = two tokens)
export function unitsOfBar(bar) {
  const out = [];
  const cuts = bar.cuts.filter((c) => c.tok);
  for (let i = 0; i < cuts.length; i++) {
    if (cuts[i].shared && cuts[i + 1]) {
      out.push([cuts[i].tok, cuts[i + 1].tok]);
      i++;
    } else out.push([cuts[i].tok]);
  }
  return out;
}

export function findToken(plan, token) {
  for (let bi = 0; bi < plan.bars.length; bi++) {
    if (plan.bars[bi].tokens.includes(token)) return bi;
  }
  return -1;
}

// the pieces of a group: used / pairs, to show what a move costs
function stats(plan, gid) {
  let used = 0;
  let pairs = 0;
  let bars = 0;
  for (const b of plan.bars) {
    if (b.gid !== gid) continue;
    bars++;
    used += b.used;
    pairs += b.cuts.filter((c) => c.shared).length;
  }
  return { used, pairs, bars };
}

// Move `tokens` (one piece, or both of a pair) to the bar `toBar` (index in
// the group, == number of bars: a new bar) before position `toIdx`.
// -> { ok, layout, plan, reason: {key, args} | null, split: {pairs, mm} }
export function tryMove(recs, rests, opts, plan, bi, tokens, toBar, toIdx) {
  const src = plan.bars[bi];
  const gid = src.gid;
  const lay = clone(layoutOf(plan));
  // bars of the group, in plan order
  const idx = [];
  plan.bars.forEach((b, i) => { if (b.gid === gid) idx.push(i); });
  const gl = lay[gid];
  const from = idx.indexOf(bi);
  const keep = gl[from].tokens.filter((x) => !tokens.includes(x));
  const at = gl[from].tokens.indexOf(tokens[0]);
  gl[from].tokens = keep;
  let to = toBar;
  if (to >= gl.length) gl.push({ src: '', tokens: [] });
  let pos = Math.max(0, Math.min(toIdx, gl[to].tokens.length));
  // the same bar: the position counts without the moved pieces
  if (to === from && toIdx > at) {
    pos = Math.max(0, Math.min(toIdx - tokens.length,
      gl[to].tokens.length));
  }
  gl[to].tokens.splice(pos, 0, ...tokens);
  for (let i = gl.length - 1; i >= 0; i--) {
    if (!gl[i].tokens.length) { gl.splice(i, 1); if (i < to) to--; }
  }
  const next = buildPlan(recs, rests, Object.assign({}, opts,
    { layout: lay }));
  const before = stats(plan, gid);
  const after = stats(next, gid);
  const res = { ok: true, layout: lay, plan: next, reason: null,
    split: null };
  const over = next.problems.find((p) => p.key === 'overfull');
  if (over) {
    const b = next.bars.filter((x) => x.gid === gid)[Math.min(to,
      next.bars.filter((x) => x.gid === gid).length - 1)];
    const room = b ? b.length - b.lead - b.chuck : 0;
    res.ok = false;
    res.reason = { key: 'move_nofit', args: { need: b ? b.used : 0,
      room } };
    return res;
  }
  if (!next.ok) {
    res.ok = false;
    res.reason = { key: 'move_bad', args: {} };
    return res;
  }
  if (after.pairs < before.pairs) {
    res.split = { pairs: before.pairs - after.pairs,
      mm: after.used - before.used,
      bars: after.bars - before.bars };
  }
  return res;
}
