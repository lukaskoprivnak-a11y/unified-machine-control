// Unimo Studio CAM: geometry helpers (polygons, containment, offset)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Pure functions on arrays of points [[x, y], ...]; no DOM. Shared by
// the browser and the unit tests (test/studio/cam_test.mjs).

export const EPS = 1e-6;

export function signedArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

export function bbox(p) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of p) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

export function pointInPolygon(pt, poly) {
  let inside = false;
  const [x, y] = pt;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y)
        && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pathLength(p, closed) {
  let l = 0;
  const n = closed ? p.length : p.length - 1;
  for (let i = 0; i < n; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    l += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return l;
}

// Arc points from angle a0 to a1 (radians, signed sweep), chord error tol
export function arcPoints(cx, cy, r, a0, sweep, tol) {
  const t = tol || 0.05;
  const step = r > t ? 2 * Math.acos(1 - t / r) : Math.PI / 2;
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / step));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + sweep * i / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

// Polyline segment with a bulge (DXF): points p, q, bulge b
export function bulgeArc(p, q, b, tol) {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const d = Math.hypot(dx, dy);
  if (d < EPS || Math.abs(b) < EPS) return [p, q];
  const theta = 4 * Math.atan(b);            // included angle, signed
  const r = d / (2 * Math.sin(Math.abs(theta) / 2));
  const mx = (p[0] + q[0]) / 2;
  const my = (p[1] + q[1]) / 2;
  const h = r * Math.cos(Math.abs(theta) / 2);
  const sgn = b > 0 ? 1 : -1;
  const cx = mx - sgn * h * dy / d;
  const cy = my + sgn * h * dx / d;
  const a0 = Math.atan2(p[1] - cy, p[0] - cx);
  return arcPoints(cx, cy, r, a0, theta, tol);
}

export function dedupe(p, tol) {
  const t = tol === undefined ? 1e-6 : tol;
  const out = [];
  for (const pt of p) {
    const l = out[out.length - 1];
    if (!l || Math.hypot(pt[0] - l[0], pt[1] - l[1]) > t) out.push(pt);
  }
  if (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0],
    out[0][1] - out[out.length - 1][1]) <= t) out.pop();
  return out;
}

export function ensureCcw(p) {
  return signedArea(p) < 0 ? p.slice().reverse() : p;
}

export function ensureCw(p) {
  return signedArea(p) > 0 ? p.slice().reverse() : p;
}

// Offset of a CCW polygon by d (> 0 outward, < 0 inward) with mitred
// corners (limit 3 x d, then bevel). Good for cut paths of ordinary
// parts; very small details (smaller than |d|) can collapse: the caller
// checks the result with offsetOk().
export function offsetPolygon(poly, d) {
  const n = poly.length;
  if (n < 3 || Math.abs(d) < EPS) return poly.map((p) => p.slice());
  const normals = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    normals.push([dy / l, -dx / l]);          // outward for a CCW polygon
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const n1 = normals[(i + n - 1) % n];
    const n2 = normals[i];
    const dot = n1[0] * n2[0] + n1[1] * n2[1];
    const k = 1 + dot;
    const p = poly[i];
    if (k < 1 / 9) {                          // sharp: bevel
      out.push([p[0] + n1[0] * d, p[1] + n1[1] * d],
        [p[0] + n2[0] * d, p[1] + n2[1] * d]);
    } else {
      out.push([p[0] + (n1[0] + n2[0]) * d / k,
        p[1] + (n1[1] + n2[1]) * d / k]);
    }
  }
  return out;
}

// The offset did not collapse or flip
export function offsetOk(orig, off, d) {
  const a0 = signedArea(orig);
  const a1 = signedArea(off);
  if (off.length < 3 || a1 * a0 <= 0) return false;
  if (d < 0 && Math.abs(a1) >= Math.abs(a0)) return false;
  if (d > 0 && Math.abs(a1) <= Math.abs(a0)) return false;
  return true;
}

export function transform(p, rot90, dx, dy) {
  // rot90: 0 or 1 quarter turn counter clockwise about the origin
  return p.map(([x, y]) => (rot90 ? [-y + dx, x + dy] : [x + dx, y + dy]));
}

export function nearestIndex(points, pt) {
  let best = 0;
  let bd = Infinity;
  points.forEach((p, i) => {
    const d = Math.hypot(p[0] - pt[0], p[1] - pt[1]);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

export function rotate(p, deg) {
  // exact for quarter turns
  const q = ((deg % 360) + 360) % 360;
  const c = q === 90 || q === 270 ? 0 : Math.cos(q * Math.PI / 180);
  const s = q === 180 ? 0 : Math.sin(q * Math.PI / 180);
  return p.map(([x, y]) => [x * c - y * s, x * s + y * c]);
}

export function pointSeg(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx
    + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

export function segSeg(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1])
    - (q[1] - p[1]) * (r[0] - p[0]);
  // a real crossing; segments on one line are left to the distances below
  const cross = (u, v) => (u > EPS && v < -EPS) || (u < -EPS && v > EPS);
  if (cross(o(a, b, c), o(a, b, d)) && cross(o(c, d, a), o(c, d, b))) return 0;
  return Math.min(pointSeg(a, c, d), pointSeg(b, c, d), pointSeg(c, a, b),
    pointSeg(d, a, b));
}

// Distance of a segment to a closed polygon line, `limit` = far enough
export function segPoly(a, b, poly, limit) {
  let m = limit;
  const x0 = Math.min(a[0], b[0]);
  const x1 = Math.max(a[0], b[0]);
  const y0 = Math.min(a[1], b[1]);
  const y1 = Math.max(a[1], b[1]);
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[j];
    const q = poly[i];
    if (Math.min(p[0], q[0]) - x1 >= m || x0 - Math.max(p[0], q[0]) >= m
      || Math.min(p[1], q[1]) - y1 >= m
      || y0 - Math.max(p[1], q[1]) >= m) continue;
    m = Math.min(m, segSeg(a, b, p, q));
    if (m === 0) return 0;
  }
  return m;
}

// Is the point in the material of the part (inside, not in a hole)?
export function inPart(pt, part) {
  return pointInPolygon(pt, part.outer)
    && !part.holes.some((h) => pointInPolygon(pt, h));
}

// Smallest distance of the material of two parts up to `limit`, 0 = they
// overlap. A part in a hole of the other one does not overlap.
export function partGap(p, q, limit) {
  const a = bbox(p.outer);
  const b = bbox(q.outer);
  if (a.x0 - b.x1 >= limit || b.x0 - a.x1 >= limit || a.y0 - b.y1 >= limit
    || b.y0 - a.y1 >= limit) return limit;
  if (inPart(p.outer[0], q) || inPart(q.outer[0], p)) return 0;
  let m = limit;
  for (const u of [p.outer].concat(p.holes)) {
    for (let i = 0, j = u.length - 1; i < u.length && m > 0; j = i++) {
      for (const v of [q.outer].concat(q.holes)) {
        m = segPoly(u[j], u[i], v, m);
      }
    }
  }
  return m;
}
