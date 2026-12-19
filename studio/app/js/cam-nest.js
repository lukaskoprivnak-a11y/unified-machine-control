// Unimo Studio CAM: nesting of parts on one sheet (phase 1: shelves)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Phase 1 places the bounding boxes of the parts in rows (shelves), the
// tallest first, with an optional quarter turn. It is fast and never
// overlaps, but wastes space around parts that are not rectangular.
// True shape nesting (no-fit polygons) is planned, see
// docs/design/cam-nesting.md. No DOM.
import * as G from './cam-geom.js';

// parts: [{name, outer, holes, bb, qty}]
// opts: {width, height, margin, gap, rotate}
// -> {placed: [{part, index, rot, x, y, w, h}], missing: [{name, n}],
//     used, utilization}
export function nest(parts, opts) {
  const o = Object.assign({ margin: 5, gap: 4, rotate: true }, opts);
  const items = [];
  parts.forEach((p, pi) => {
    for (let k = 0; k < (p.qty || 1); k++) items.push({ p, pi, k });
  });
  const dims = (it, rot) => (rot ? [it.p.bb.h, it.p.bb.w]
    : [it.p.bb.w, it.p.bb.h]);
  // tallest side first (after the better orientation: long side along X)
  items.forEach((it) => {
    const [w0, h0] = dims(it, 0);
    it.rot = o.rotate && h0 > w0 ? 1 : 0;
  });
  items.sort((a, b) => Math.max(b.p.bb.w, b.p.bb.h)
    - Math.max(a.p.bb.w, a.p.bb.h));
  const W = o.width - 2 * o.margin;
  const H = o.height - 2 * o.margin;
  const shelves = [];     // {y, h, x}
  const placed = [];
  const missing = {};
  for (const it of items) {
    let done = false;
    const tries = o.rotate ? [it.rot, 1 - it.rot] : [0];
    for (const rot of tries) {
      const [w, h] = dims(it, rot);
      for (const s of shelves) {
        if (h <= s.h && s.x + w <= W + 1e-9) {
          placed.push(place(it, rot, s.x, s.y, w, h, o));
          s.x += w + o.gap;
          done = true;
          break;
        }
      }
      if (done) break;
      const y = shelves.length
        ? shelves[shelves.length - 1].y + shelves[shelves.length - 1].h + o.gap
        : 0;
      if (y + h <= H + 1e-9 && w <= W + 1e-9) {
        const s = { y, h, x: w + o.gap };
        shelves.push(s);
        placed.push(place(it, rot, 0, y, w, h, o));
        done = true;
        break;
      }
    }
    if (!done) missing[it.p.name] = (missing[it.p.name] || 0) + 1;
  }
  const area = placed.reduce((s, q) => s + Math.abs(G.signedArea(q.outer)), 0);
  return {
    placed, used: placed.length,
    missing: Object.entries(missing).map(([name, n]) => ({ name, n })),
    utilization: area / (o.width * o.height),
  };
}

function place(it, rot, x, y, w, h, o) {
  const dx = x + o.margin;
  const dy = y + o.margin;
  // rotate about the origin, then move the bounding box corner to dx, dy
  const outer0 = G.transform(it.p.outer, rot, 0, 0);
  const bb = G.bbox(outer0);
  const mv = (pts) => G.transform(pts, rot, dx - bb.x0, dy - bb.y0);
  return {
    name: it.p.name, index: it.k + 1, rot, x: dx, y: dy, w, h,
    outer: mv(it.p.outer), holes: it.p.holes.map(mv),
  };
}
