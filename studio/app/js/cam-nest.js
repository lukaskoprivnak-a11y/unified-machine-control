// Unimo Studio CAM: nesting of parts on one sheet by their true shape
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The sheet is a grid of small cells. Every part has, for each allowed
// angle, two sets of cells: the "body" (all cells the part touches) and
// the "halo" (all cells closer to the part than the gap). A part goes to
// the lowest, then leftmost place where its body meets no halo. Both sets
// are on the safe side, so parts are never closer than the gap; the price
// is up to one cell of sheet per part. Holes of parts are free
// cells and are filled first, they cost no sheet. Several orders of the parts
// are tried and the best sheet wins; the old rows of bounding boxes are
// one of the candidates, so the result is never worse than they were.
// Own code, see docs/design/cam-nesting.md. No DOM.
import * as G from './cam-geom.js';

const MAX_CELLS = 1600000;
const MIN_CELL = 0.5;
const EPS = 1e-6;
const SLACKS = [0, 0.15, 0.4];

export const ROTATIONS = [0, 180, 90, 45, 15];

// parts: [{name, outer, holes, bb, qty}]
// opts: {width, height, margin, gap (part to part), rot (step of the
//   angle in degrees, 0 = as drawn), in_holes, min_hole, tries, budget,
//   blocks: [[[x, y], ...], ...] openings the sheet already has}
// -> {placed: [{name, src, index, rot, x, y, w, h, outer, holes}],
//     missing: [{name, n}], used, utilization, strip}
export function nest(parts, opts) {
  const o = Object.assign({ margin: 5, gap: 4, rot: 90, in_holes: true,
    min_hole: 0, blocks: [], tries: 60, budget: 4000 }, opts);
  o.rotate = o.rot > 0 && 90 % o.rot === 0;
  const t0 = Date.now();
  // plain rows know nothing about openings in the sheet
  let best = o.blocks.length ? { placed: [], missing: {} }
    : shelfNest(parts, o);
  if (o.blocks.length) {
    parts.forEach((p) => { best.missing[p.name] = p.qty || 1; });
  }
  score(best);
  const job = prepare(parts, o);
  if (job) {
    const items = [];
    job.parts.forEach((p, i) => {
      for (let k = 0; k < (parts[i].qty || 1); k++) items.push({ i, k });
    });
    const by = (fn) => items.slice().sort((a, b) => fn(b.i) - fn(a.i)
      || a.i - b.i || a.k - b.k);
    const bb = (i) => parts[i].bb;
    const orders = [by((i) => job.parts[i].area),
      by((i) => Math.max(bb(i).w, bb(i).h)),
      by((i) => Math.min(bb(i).w, bb(i).h)),
      by((i) => bb(i).w * bb(i).h)];
    const rnd = random(items.length + 1);
    // plan = order of the parts + how much higher a place may be when it
    // is more to the left (a part of the height; keeps rows together)
    const kinds = new Set(items.map((q) => q.i)).size;
    const plans = [];
    orders.slice(0, kinds > 1 ? 4 : 1).forEach((order) => SLACKS.forEach(
      (slack) => plans.push({ order, slack })));
    let top = plans[0];
    const tries = kinds > 1 ? Math.max(plans.length, o.tries) : plans.length;
    for (let n = 0; n < tries; n++) {
      if (n && Date.now() - t0 > o.budget) break;
      let { order, slack } = plans[n] || top;
      if (n >= plans.length) {            // a small change of the best plan
        order = order.slice();
        if (rnd() < 0.2) slack = SLACKS[Math.floor(rnd() * SLACKS.length)];
        for (let m = 1 + Math.floor(rnd() * 3); m > 0; m--) {
          const a = Math.floor(rnd() * order.length);
          const q = order.splice(a, 1)[0];
          order.splice(Math.floor(rnd() * (order.length + 1)), 0, q);
        }
      }
      const r = fill(job, order, slack, parts, o);
      score(r);
      if (better(r, best)) { best = r; top = { order, slack }; }
    }
  }
  return {
    placed: best.placed, used: best.placed.length,
    missing: Object.entries(best.missing).map(([name, n]) => ({ name, n })),
    utilization: best.area / (o.width * o.height),
    strip: stripOf(best.placed, best.area, o),
  };
}

// Utilization of a layout that was changed by hand
export function layoutStats(placed, o) {
  const area = placed.reduce((s, q) => s + netArea(q), 0);
  return { utilization: area / (o.width * o.height),
    strip: stripOf(placed, area, o) };
}

// A placed part moved by dx, dy and turned about its middle
export function moved(p, dx, dy, deg) {
  const c = [p.x + p.w / 2, p.y + p.h / 2];
  const mv = (pts) => G.rotate(pts.map(([x, y]) => [x - c[0], y - c[1]]),
    deg).map(([x, y]) => [x + c[0] + dx, y + c[1] + dy]);
  const outer = mv(p.outer);
  const bb = G.bbox(outer);
  return Object.assign({}, p, { outer, holes: p.holes.map(mv),
    rot: ((p.rot + deg) % 360 + 360) % 360, x: bb.x0, y: bb.y0,
    w: bb.w, h: bb.h });
}

// Numbers of the parts that are too close to another one or off the
// sheet; `only` = check just this part
export function collisions(placed, o, only) {
  const bad = new Set();
  placed.forEach((p, i) => {
    if (only !== undefined && i !== only) return;
    if (p.x < o.margin - 0.01 || p.y < o.margin - 0.01
      || p.x + p.w > o.width - o.margin + 0.01
      || p.y + p.h > o.height - o.margin + 0.01
      || (o.blocks || []).some((b) => G.partGap(p, { outer: b, holes: [] },
        o.gap) < o.gap - 0.01)) bad.add(i);
    placed.forEach((q, j) => {
      if (i === j || (only === undefined && j < i)) return;
      if (G.partGap(p, q, o.gap) < o.gap - 0.01) { bad.add(i); bad.add(j); }
    });
  });
  return Array.from(bad);
}

// The part of the sheet that is used (from Y 0 up) and how well
function stripOf(placed, area, o) {
  const top = placed.reduce((m, q) => Math.max(m, q.y + q.h), 0);
  const h = Math.min(o.height, top ? top + o.gap : 0);
  return { h, utilization: h ? area / (o.width * h) : 0,
    rest: Math.max(0, o.height - h) };
}

function netArea(p) {
  return Math.abs(G.signedArea(p.outer))
    - p.holes.reduce((s, h) => s + Math.abs(G.signedArea(h)), 0);
}

function score(r) {
  r.area = r.placed.reduce((s, q) => s + netArea(q), 0);
  r.top = r.placed.reduce((m, q) => Math.max(m, q.y + q.h), 0);
  // a part in a hole takes no sheet
  r.sum = r.placed.reduce((s, q, i) => s + (r.inside && r.inside.has(i) ? 0
    : q.y + q.h), 0);
}

function better(a, b) {
  if (Math.abs(a.area - b.area) > 0.01) return a.area > b.area;
  if (Math.abs(a.top - b.top) > 0.01) return a.top < b.top;
  return a.sum < b.sum - 0.01;
}

// The same sheet gives the same result every time
function random(seed) {
  let a = seed * 2654435761 >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function prepare(parts, o) {
  const W = o.width - 2 * o.margin;
  const H = o.height - 2 * o.margin;
  if (!(W > 0 && H > 0)) return null;
  const cell = Math.max(MIN_CELL, Math.sqrt(W * H / MAX_CELLS));
  const cols = Math.floor(W / cell + EPS);
  const rows = Math.floor(H / cell + EPS);
  if (cols < 1 || rows < 1) return null;
  const blocks = o.blocks.map((b) => raster([b.map(([x, y]) => [x - o.margin,
    y - o.margin])], o.gap, cell));
  return { W, H, cell, cols, rows, blocks, parts: parts.map((p) => ({
    area: netArea(p),
    turns: angles(p, o.rot).map((ang) => turn(p, ang, cell, W, H, o))
      .filter((x) => x) })) };
}

function angles(p, step) {
  const out = [];
  if (!step) return [0];
  for (let a = 0; a < 360 - EPS; a += step) out.push(a);
  if (step <= 45) {
    // a part drawn at an angle: also with its longest edge along the axes
    let best = 0;
    let dir = 0;
    p.outer.forEach((a, i) => {
      const b = p.outer[(i + 1) % p.outer.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > best + EPS) {
        best = l;
        dir = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
      }
    });
    for (let q = 0; q < 4; q++) {
      const a = ((q * 90 - dir) % 360 + 360) % 360;
      if (!out.some((x) => Math.abs(x - a) < 0.01
        || Math.abs(x - a) > 359.99)) out.push(a);
    }
  }
  return out;
}

// One part at one angle with its lower left corner in 0, 0
function turn(p, ang, cell, W, H, o) {
  const r0 = G.rotate(p.outer, ang);
  const bb = G.bbox(r0);
  if (bb.w > W + EPS || bb.h > H + EPS) return null;
  const mv = (pts) => G.rotate(pts, ang).map(([x, y]) => [x - bb.x0,
    y - bb.y0]);
  const outer = mv(p.outer);
  const holes = p.holes.map(mv);
  // a hole that will not be cut must stay empty
  const open = o.in_holes ? holes.filter((h) => {
    const hb = G.bbox(h);
    return Math.min(hb.w, hb.h) >= o.min_hole;
  }) : [];
  return { ang, w: bb.w, h: bb.h, outer, holes, open,
    body: raster([outer].concat(holes), 0, cell),
    halo: raster([outer].concat(open), o.gap, cell) };
}

// Distance of a segment to a cell (a square); 0 = they touch
function segCell(a, b, x0, y0, x1, y1) {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let cut = true;
  for (const [d, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]],
    [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
    if (d === 0) { if (q < 0) { cut = false; break; } continue; }
    const r = q / d;
    if (d < 0) { if (r > t0) t0 = r; } else if (r < t1) t1 = r;
    if (t0 > t1) { cut = false; break; }
  }
  if (cut) return 0;
  const out = (p) => Math.hypot(Math.max(x0 - p[0], 0, p[0] - x1),
    Math.max(y0 - p[1], 0, p[1] - y1));
  return Math.min(out(a), out(b), G.pointSeg([x0, y0], a, b),
    G.pointSeg([x1, y0], a, b), G.pointSeg([x0, y1], a, b),
    G.pointSeg([x1, y1], a, b));
}

// Cells closer than gap to the shape (gap 0: cells the shape covers).
// -> {y0, rows: [[from, to, from, to, ...], ...]}, inclusive cell numbers
export function raster(polys, gap, cell) {
  const bb = G.bbox(polys[0]);
  const x0 = Math.floor((bb.x0 - gap) / cell) - 1;
  const y0 = Math.floor((bb.y0 - gap) / cell) - 1;
  const nx = Math.ceil((bb.x1 + gap) / cell) + 1 - x0;
  const ny = Math.ceil((bb.y1 + gap) / cell) + 1 - y0;
  const m = new Uint8Array(nx * ny);
  // inside, by the centres of the cells
  for (let r = 0; r < ny; r++) {
    const y = (y0 + r + 0.5) * cell;
    const xs = [];
    for (const p of polys) {
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const [xi, yi] = p[i];
        const [xj, yj] = p[j];
        if ((yi > y) !== (yj > y)) {
          xs.push((xj - xi) * (y - yi) / (yj - yi) + xi);
        }
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const a = Math.max(0, Math.ceil(xs[i] / cell - 0.5) - x0);
      const b = Math.min(nx - 1, Math.floor(xs[i + 1] / cell - 0.5) - x0);
      for (let c = a; c <= b; c++) m[r * nx + c] = 1;
    }
  }
  // along the edges, exactly
  const e = 1e-5;
  const reach = gap + cell;
  for (const p of polys) {
    for (let i = 0; i < p.length; i++) {
      const a = p[i];
      const b = p[(i + 1) % p.length];
      const lo = Math.min(a[1], b[1]);
      const hi = Math.max(a[1], b[1]);
      const r0 = Math.max(0, Math.floor((lo - gap) / cell) - y0);
      const r1 = Math.min(ny - 1, Math.floor((hi + gap) / cell) - y0);
      const dy = b[1] - a[1];
      for (let r = r0; r <= r1; r++) {
        const cy = (y0 + r) * cell;
        // the piece of the edge near this row
        let xa = a[0];
        let xb = b[0];
        if (Math.abs(dy) > EPS) {
          const f = (y) => Math.min(1, Math.max(0, (y - a[1]) / dy));
          xa = a[0] + (b[0] - a[0]) * f(cy - reach);
          xb = a[0] + (b[0] - a[0]) * f(cy + cell + reach);
        }
        const c0 = Math.max(0, Math.floor((Math.min(xa, xb) - gap) / cell)
          - x0);
        const c1 = Math.min(nx - 1, Math.floor((Math.max(xa, xb) + gap)
          / cell) - x0);
        for (let c = c0; c <= c1; c++) {
          if (m[r * nx + c]) continue;
          const cx = (x0 + c) * cell;
          const d = segCell(a, b, cx + e, cy + e, cx + cell - e,
            cy + cell - e);
          if (d === 0 || d < gap) m[r * nx + c] = 1;
        }
      }
    }
  }
  const rows = [];
  for (let r = 0; r < ny; r++) {
    const s = [];
    for (let c = 0; c < nx; c++) {
      if (!m[r * nx + c]) continue;
      const from = c;
      while (c + 1 < nx && m[r * nx + c + 1]) c++;
      s.push(from + x0, c + x0);
    }
    rows.push(s);
  }
  return { y0, rows };
}

function fill(job, order, slack, parts, o) {
  const { cols, rows, cell } = job;
  const used = new Uint8Array(cols * rows);
  // the nearest used cell at or left of a cell, -1 = none
  const left = new Int32Array(cols * rows).fill(-1);
  const from = new Map();                // where the last search ended
  const placed = [];
  const missing = {};
  const pits = [];                       // holes of the placed parts
  const inside = new Set();
  const mark = (halo, x, y0) => halo.rows.forEach((s, r) => {
    const y = y0 + halo.y0 + r;
    if (y < 0 || y >= rows || !s.length) return;
    const row = y * cols;
    for (let i = 0; i < s.length; i += 2) {
      const b = Math.min(cols - 1, x + s[i + 1]);
      for (let c = Math.max(0, x + s[i]); c <= b; c++) used[row + c] = 1;
    }
    let last = -1;
    for (let c = 0; c < cols; c++) {
      if (used[row + c]) last = c;
      left[row + c] = last;
    }
  });
  job.blocks.forEach((b) => mark(b, 0, 0));
  for (const it of order) {
    let best = inPit(job, it.i, pits, left);
    if (best) inside.add(placed.length);
    else job.parts[it.i].turns.forEach((T, ti) => {
      const key = it.i * 1000 + ti;
      const start = from.get(key);
      if (start === null) return;
      let at = findPlace(T, start || [0, 0], job, left,
        best ? best.top - T.h : Infinity);
      if (at === undefined) return;      // possible, but not better
      from.set(key, at);
      if (!at) return;
      const more = slack * T.h;
      for (let y = at[1] + 1, y1 = at[1] + more / cell; y <= y1
        && at[0] > 0; y++) {
        const q = findPlace(T, [0, y], job, left, y * cell, at[0] - 1);
        if (q) at = q;
      }
      const top = at[1] * cell + T.h;
      if (!best || top < best.top - EPS || (top < best.top + EPS
        && at[0] < best.at[0])) best = { T, at, top };
    });
    if (!best) {
      const name = parts[it.i].name;
      missing[name] = (missing[name] || 0) + 1;
      continue;
    }
    const { T, at } = best;
    mark(T.halo, at[0], at[1]);
    const dx = o.margin + at[0] * cell;
    const dy = o.margin + at[1] * cell;
    const mv = (pts) => pts.map(([x, y]) => [x + dx, y + dy]);
    T.open.forEach((h) => pits.push({ at, hole: h, bb: G.bbox(h),
      area: Math.abs(G.signedArea(h)), full: new Set() }));
    placed.push({ name: parts[it.i].name, src: it.i, index: it.k + 1,
      rot: T.ang, x: dx, y: dy, w: T.w, h: T.h,
      outer: mv(T.outer), holes: T.holes.map(mv) });
  }
  return { placed, missing, inside };
}

// A place in a hole of a part that is already on the sheet: it costs no
// sheet at all, so it goes before every other place
function inPit(job, i, pits, left) {
  const { cell } = job;
  for (const pit of pits) {
    if (pit.area < job.parts[i].area) continue;
    for (let ti = 0; ti < job.parts[i].turns.length; ti++) {
      const T = job.parts[i].turns[ti];
      const key = i * 1000 + ti;
      const b = pit.bb;
      if (pit.full.has(key) || T.w > b.w || T.h > b.h) continue;
      const x0 = pit.at[0] + Math.floor(b.x0 / cell);
      const x1 = pit.at[0] + Math.ceil((b.x1 - T.w) / cell);
      const y1 = (pit.at[1] + Math.ceil((b.y1 - T.h) / cell)) * cell;
      let at = [x0, pit.at[1] + Math.floor(b.y0 / cell)];
      while (at) {
        at = findPlace(T, at, job, left, y1, x1, x0);
        // free, but beside the part (the box of a hole has corners)
        if (!at || G.pointInPolygon([
          T.outer[0][0] + (at[0] - pit.at[0]) * cell,
          T.outer[0][1] + (at[1] - pit.at[1]) * cell], pit.hole)) break;
        at = [at[0] + 1, at[1]];
      }
      if (at) return { T, at, top: 0 };
      pit.full.add(key);
    }
  }
  return null;
}

// The first free place, row by row from `start`. The sheet only fills up,
// so an earlier place can never become free. -> [x, y] in cells, null =
// none, undefined = none up to the height `limit`; xlimit = the last
// column that is of interest, xmin = the first one
function findPlace(T, start, job, left, limit, xlimit, xmin) {
  const { cols, rows, cell, W, H } = job;
  const spans = [];
  T.body.rows.forEach((s, r) => {
    for (let i = 0; i < s.length; i += 2) {
      spans.push([r + T.body.y0, s[i], s[i + 1]]);
    }
  });
  const ymax = Math.min(rows, Math.floor((H - T.h) / cell + EPS));
  const xmax = Math.min(xlimit === undefined ? cols : xlimit,
    Math.floor((W - T.w) / cell + EPS));
  let hot = 0;                           // the span that failed last
  for (let y = start[1]; y <= ymax; y++) {
    if (y * cell > limit + EPS) return undefined;
    let x = y === start[1] ? start[0] : (xmin || 0);
    let ok = 0;
    let i = hot;
    while (ok < spans.length && x <= xmax) {
      const s = spans[i];
      const r = y + s[0];
      // the last cell may stick out of the grid by a part of a cell
      const c = r < rows ? left[r * cols + Math.min(cols - 1, x + s[2])]
        : -1;
      if (c >= x + s[1]) {
        x = c - s[1] + 1;
        ok = 0;
        hot = i;
      } else ok++;
      i = i + 1 === spans.length ? 0 : i + 1;
    }
    if (x <= xmax) return [x, y];
  }
  return null;
}

// Bounding boxes in rows, the tallest first, with a quarter turn
function shelfNest(parts, o) {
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
  return { placed, missing };
}

function place(it, rot, x, y, w, h, o) {
  const dx = x + o.margin;
  const dy = y + o.margin;
  // rotate about the origin, then move the bounding box corner to dx, dy
  const outer0 = G.transform(it.p.outer, rot, 0, 0);
  const bb = G.bbox(outer0);
  const mv = (pts) => G.transform(pts, rot, dx - bb.x0, dy - bb.y0);
  return {
    name: it.p.name, src: it.pi, index: it.k + 1, rot: rot * 90,
    x: dx, y: dy, w, h,
    outer: mv(it.p.outer), holes: it.p.holes.map(mv),
  };
}
