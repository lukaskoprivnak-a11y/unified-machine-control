// Unimo Studio CAM: what is left of a sheet (remnants)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// A remnant is a rectangle w x h with the origin in its lower left corner
// and optional "blocks": the openings that are already cut out of it. The
// nesting keeps off the blocks. Two ways to get one from a layout: the
// largest free rectangle (to be cut off), or the whole sheet with the
// openings of the parts. No DOM.
import * as G from './cam-geom.js';
import { raster } from './cam-nest.js';

export const STATES = ['free', 'used', 'scrap'];
const SIMPLE = 0.3;          // openings are stored with this tolerance

// Fewer points, never further than tol from the contour (Douglas-Peucker)
export function simplify(poly, tol) {
  if (poly.length < 5) return poly.slice();
  let far = 0;
  poly.forEach((p, i) => {
    if (Math.hypot(p[0] - poly[0][0], p[1] - poly[0][1])
      > Math.hypot(poly[far][0] - poly[0][0], poly[far][1] - poly[0][1])) {
      far = i;
    }
  });
  const line = poly.concat([poly[0]]);
  const keep = new Set([0, far]);
  const todo = [[0, far], [far, poly.length]];
  while (todo.length) {
    const [a, b] = todo.pop();
    let m = tol;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = G.pointSeg(line[i], line[a], line[b]);
      if (d > m) { m = d; at = i; }
    }
    if (at >= 0) {
      keep.add(at);
      todo.push([a, at], [at, b]);
    }
  }
  return poly.filter((p, i) => keep.has(i));
}

const r1 = (v) => Math.round(v * 10) / 10;

// The sheet with everything that was cut out of it. The openings are
// larger than the parts by the kerf and by the tolerance of the drawing.
export function skeleton(sheet, placed, blocks, kerf) {
  const out = (blocks || []).map((b) => b.map((p) => p.slice()));
  placed.forEach((p, i) => {
    // a part in a hole of another part leaves no opening of its own
    if (placed.some((q, j) => j !== i && G.pointInPolygon(p.outer[0],
      q.outer))) return;
    const grown = G.offsetPolygon(simplify(G.ensureCcw(p.outer), SIMPLE),
      kerf + SIMPLE + 0.1);
    out.push(grown.map(([x, y]) => [r1(x), r1(y)]));
  });
  return { w: sheet.w, h: sheet.h, blocks: out };
}

// Largest rectangle of the sheet without any opening, `space` mm away
// from them -> {x, y, w, h} in whole millimetres, or null
export function largestRect(sheet, placed, blocks, space) {
  const { w, h } = sheet;
  if (!(w > 0 && h > 0)) return null;
  const cell = Math.max(1, Math.max(w, h) / 500);
  const cols = Math.ceil(w / cell - 1e-9);
  const rows = Math.ceil(h / cell - 1e-9);
  const used = new Uint8Array(cols * rows);
  for (const o of placed.map((p) => p.outer).concat(blocks || [])) {
    const r = raster([o], space, cell);
    r.rows.forEach((s, i) => {
      const y = r.y0 + i;
      if (y < 0 || y >= rows) return;
      for (let k = 0; k < s.length; k += 2) {
        for (let x = Math.max(0, s[k]); x <= Math.min(cols - 1, s[k + 1]);
          x++) used[y * cols + x] = 1;
      }
    });
  }
  let best = null;
  const up = new Int32Array(cols + 1);       // free cells below this row
  for (let y = 0; y < rows; y++) {
    const stack = [];
    for (let x = 0; x <= cols; x++) {
      up[x] = x < cols && !used[y * cols + x] ? up[x] + 1 : 0;
      let from = x;
      while (stack.length && stack[stack.length - 1][1] >= up[x]) {
        const [s, n] = stack.pop();
        from = s;
        const x0 = Math.max(0, Math.ceil(s * cell - 1e-9));
        const y0 = Math.max(0, Math.ceil((y - n + 1) * cell - 1e-9));
        const c = { x: x0, y: y0,
          w: Math.floor(Math.min(w, x * cell) + 1e-9) - x0,
          h: Math.floor(Math.min(h, (y + 1) * cell) + 1e-9) - y0 };
        if (c.w > 0 && c.h > 0 && (!best || c.w * c.h > best.w * best.h)) {
          best = c;
        }
      }
      stack.push([from, up[x]]);
    }
  }
  return best;
}

// Area without the openings, m2
export function restArea(r) {
  return (r.w * r.h - (r.blocks || []).reduce((s, b) => s
    + Math.abs(G.signedArea(b)), 0)) / 1e6;
}

// The next free label: Z-001, Z-002...
export function nextLabel(list) {
  let n = 0;
  for (const r of list) {
    const m = /^Z-(\d+)$/.exec(r.label || '');
    if (m) n = Math.max(n, Number(m[1]));
  }
  return 'Z-' + String(n + 1).padStart(3, '0');
}

// Data read from the database: only what can be used, no surprises
export function clean(id, v) {
  if (!v || !(v.w > 0) || !(v.h > 0)) return null;
  const s = (x, n) => String(x === undefined || x === null ? '' : x)
    .slice(0, n);
  return { id, label: s(v.label, 20) || id, w: Number(v.w), h: Number(v.h),
    blocks: (Array.isArray(v.blocks) ? v.blocks : []).filter((b) =>
      Array.isArray(b) && b.length > 2 && b.every((p) => Array.isArray(p)
        && Number.isFinite(p[0]) && Number.isFinite(p[1]))),
    material: s(v.material, 60), thickness: Number(v.thickness) || 0,
    place: s(v.place, 40), note: s(v.note, 120),
    state: STATES.includes(v.state) ? v.state : 'free',
    created: Number(v.created) || 0, changed: Number(v.changed) || 0,
    user: s(v.user, 40), from: s(v.from, 60) };
}

// The remnants a job can use, the smallest first (use up small pieces)
export function usable(list, mat) {
  return list.filter((r) => r.state === 'free' && (!mat
    || (r.material === mat.name && Math.abs(r.thickness
      - (Number(mat.thickness) || 0)) < 0.01)))
    .sort((a, b) => restArea(a) - restArea(b));
}
