// Unimo Studio: where the plate lies on the table (corner, turn), the stops,
// the checks of the cut against the stops, the points of the touch, finding
// the corner and the turn. No DOM, unit tested. Frame of the table: origin
// = the corner of the stops (X0 Y0), the plate on the stops has x = y = 0.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
const RAD = Math.PI / 180;

export const ON_STOPS = { x: 0, y: 0, rot: 0, verified: true };
const TOL_MM = 0.5;
const TOL_DEG = 0.05;

export function normalize(p) {
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const rot = ((n(p && p.rot) % 360) + 540) % 360 - 180;
  return { x: n(p && p.x), y: n(p && p.y), rot,
    verified: !p || p.verified !== false };
}

export function onStops(p) {
  const q = normalize(p);
  return Math.abs(q.x) < TOL_MM && Math.abs(q.y) < TOL_MM
    && Math.abs(q.rot) < TOL_DEG;
}

// pulls the position to the stops when it is near them (the plate being
// dragged): within `tol` mm of an edge and `tolDeg` of the straight turn
export function snap(p, tol, tolDeg) {
  const q = normalize(p);
  const t = tol === undefined ? 12 : tol;
  const td = tolDeg === undefined ? 2 : tolDeg;
  if (Math.abs(q.rot) <= td) q.rot = 0;
  if (Math.abs(q.x) <= t) q.x = 0;
  if (Math.abs(q.y) <= t) q.y = 0;
  return q;
}

// a point of the plate frame -> the table frame (the plate turns about its
// own corner)
export function toTable(pt, p) {
  const q = normalize(p);
  const c = Math.cos(q.rot * RAD);
  const s = Math.sin(q.rot * RAD);
  return [q.x + pt[0] * c - pt[1] * s, q.y + pt[0] * s + pt[1] * c];
}

export function corners(p, w, h) {
  return [[0, 0], [w, 0], [w, h], [0, h]].map((c) => toTable(c, p));
}

// the cuts of the plate frame -> the table frame
export function transformCuts(cuts, p) {
  if (onStops(p)) return cuts;
  return cuts.map((c) => Object.assign({}, c, {
    pierce: toTable(c.pierce, p), pts: c.pts.map((q) => toTable(q, p)) }));
}

function distPtBox(pt, b) {
  const dx = Math.max(b.x0 - pt[0], 0, pt[0] - b.x1);
  const dy = Math.max(b.y0 - pt[1], 0, pt[1] - b.y1);
  return Math.hypot(dx, dy);
}

// the shortest distance of a segment to a box (sampled: boxes are small)
function distSegBox(a, b, box) {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
  let d = Infinity;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    d = Math.min(d, distPtBox([a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t], box));
  }
  return d;
}

// the cuts (already in the table frame) that come nearer than `margin` to a
// stop: [{ cut, stop, dist }]
export function stopHits(cuts, stops, margin) {
  const out = [];
  cuts.forEach((c, ci) => {
    const pts = [c.pierce].concat(c.pts);
    for (const box of stops) {
      let d = Infinity;
      for (let i = 1; i < pts.length; i++) {
        d = Math.min(d, distSegBox(pts[i - 1], pts[i], box));
      }
      if (d < margin) out.push({ cut: ci + 1, stop: box.i + 1,
        dist: Math.round(d * 10) / 10 });
    }
  });
  return out;
}

// the plate: inside the table, not over a stop -> [{ key, args }]
export function placeWarnings(p, w, h, table, stops) {
  const out = [];
  const cs = corners(p, w, h);
  const bad = cs.some((c) => c[0] < -1e-6 || c[1] < -1e-6
    || c[0] > table.x + 1e-6 || c[1] > table.y + 1e-6);
  if (bad) out.push({ key: 'pl_w_outside', args: {} });
  if (!onStops(p)) {
    // a stop stands on the table: the plate may not lie over it
    const inside = (pt) => {
      const q = normalize(p);
      const c = Math.cos(-q.rot * RAD);
      const s = Math.sin(-q.rot * RAD);
      const dx = pt[0] - q.x;
      const dy = pt[1] - q.y;
      const u = dx * c - dy * s;
      const v = dx * s + dy * c;
      return u > 0.01 && u < w - 0.01 && v > 0.01 && v < h - 0.01;
    };
    for (const b of stops) {
      const mid = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
      if (inside(mid)) out.push({ key: 'pl_w_over_stop',
        args: { n: b.i + 1 } });
    }
  }
  return out;
}

// points for the touch of the height: inside the plate, away from the edges,
// the cuts, the stops (>= keep mm); up to `n`, spread. Points are in the
// plate frame; { pt, table } .
export function touchPoints(cuts, p, w, h, stops, keep, n) {
  const k = keep || 30;
  const tab = (pt) => toTable(pt, p);
  const segs = [];
  for (const c of cuts) {
    const pts = [c.pierce].concat(c.pts);
    for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1], pts[i]]);
  }
  const distSeg = (pt) => {
    let d = Infinity;
    for (const [a, b] of segs) {
      const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
      let t = l2 ? ((pt[0] - a[0]) * (b[0] - a[0]) + (pt[1] - a[1])
        * (b[1] - a[1])) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      d = Math.min(d, Math.hypot(pt[0] - (a[0] + t * (b[0] - a[0])),
        pt[1] - (a[1] + t * (b[1] - a[1]))));
    }
    return d;
  };
  const cand = [];
  const step = Math.max(10, Math.min(w, h) / 20);
  for (let x = k; x <= w - k; x += step) {
    for (let y = k; y <= h - k; y += step) {
      const pt = [x, y];
      const q = tab(pt);
      if (stops.some((b) => distPtBox(q, b) < k)) continue;
      const d = Math.min(distSeg(pt), x, y, w - x, h - y);
      if (d >= k) cand.push({ pt, table: q, d });
    }
  }
  if (!cand.length) return [];
  // the first: the most free; the next: far from the chosen
  const out = [];
  cand.sort((a, b) => b.d - a.d);
  out.push(cand[0]);
  while (out.length < (n || 3) && out.length < cand.length) {
    let best = null;
    let bd = -1;
    for (const c of cand) {
      const m = Math.min(...out.map((o) => Math.hypot(o.pt[0] - c.pt[0],
        o.pt[1] - c.pt[1])));
      if (m > bd) { bd = m; best = c; }
    }
    if (bd < k) break;
    out.push(best);
  }
  return out;
}

// from points found by the machine: a1, a2 on the front edge (Y0 side of
// the plate), b on the left edge -> the position of the corner and the turn
export function fromEdgePoints(a1, a2, b) {
  const dx = a2[0] - a1[0];
  const dy = a2[1] - a1[1];
  const len = Math.hypot(dx, dy);
  if (len < 20) return null;
  const ux = dx / len;
  const uy = dy / len;
  const s = (b[0] - a1[0]) * ux + (b[1] - a1[1]) * uy;
  return normalize({ x: a1[0] + ux * s, y: a1[1] + uy * s,
    rot: Math.atan2(dy, dx) / RAD, verified: true });
}
