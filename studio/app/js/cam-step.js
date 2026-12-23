// Unimo Studio CAM: recognition of a STEP part (sheet, tube, rectangular tube)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Input: the result of occt-import-js ReadStepFile (meshes with positions,
// triangle indexes and brep_faces; the library gives no surface types, so
// every face is classified here from its triangles: plane, cylinder or
// other). Output: {ok: true, part} or {ok: false, reason: {key, args}}.
// Anything that is not clearly a flat sheet, a round tube or a rectangular
// tube is refused, never guessed. No DOM: shared by the browser worker and
// test/studio/step_test.mjs. All lengths are in mm, angles in degrees.
import * as G from './cam-geom.js';

export const STEP_MAX_BYTES = 25 * 1024 * 1024;
export const STEP_OPTIONS = {
  linearUnit: 'millimeter',
  linearDeflectionType: 'bounding_box_ratio',
  linearDeflection: 0.0001,   // coarser meshes give a 0.05 mm smaller diameter
  angularDeflection: 0.1,
};

const COS_PAR = Math.cos(0.3 * Math.PI / 180);   // "parallel" within 0.3 deg
const SIN_PERP = Math.sin(1 * Math.PI / 180);    // "perpendicular" within 1 deg
const LEN_TOL = 0.02;       // mm: same plane, same radius, same axis

// ---- small vector helpers ---------------------------------------------
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.sqrt(dot(a, a));
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const rad = (d) => d * Math.PI / 180;
const deg = (r) => r * 180 / Math.PI;
const round = (v, n) => { const k = Math.pow(10, n); return Math.round(v * k) / k; };

// Eigen decomposition of a symmetric 3x3 matrix (Jacobi), values descending
function eigSym(m) {
  const a = m.map((r) => r.slice());
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 50; it++) {
    let p = 0;
    let q = 1;
    let mx = Math.abs(a[0][1]);
    if (Math.abs(a[0][2]) > mx) { p = 0; q = 2; mx = Math.abs(a[0][2]); }
    if (Math.abs(a[1][2]) > mx) { p = 1; q = 2; mx = Math.abs(a[1][2]); }
    if (mx < 1e-15) break;
    const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
    const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
    const c = 1 / Math.sqrt(t * t + 1);
    const s = t * c;
    for (let k = 0; k < 3; k++) {
      const akp = a[k][p];
      const akq = a[k][q];
      a[k][p] = c * akp - s * akq;
      a[k][q] = s * akp + c * akq;
    }
    for (let k = 0; k < 3; k++) {
      const apk = a[p][k];
      const aqk = a[q][k];
      a[p][k] = c * apk - s * aqk;
      a[q][k] = s * apk + c * aqk;
    }
    for (let k = 0; k < 3; k++) {
      const vkp = v[k][p];
      const vkq = v[k][q];
      v[k][p] = c * vkp - s * vkq;
      v[k][q] = s * vkp + c * vkq;
    }
  }
  const e = [0, 1, 2].map((i) => ({ val: a[i][i],
    vec: [v[0][i], v[1][i], v[2][i]] }));
  e.sort((x, y) => y.val - x.val);
  return e;
}

// ---- faces -----------------------------------------------------------
// One triangle list per brep face -> {type, ...}
function analyzeFace(pos, idx, first, last) {
  const tris = [];
  let area = 0;
  const cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const sumN = [0, 0, 0];
  const pts = [];
  for (let t = first; t <= last; t++) {
    const P = [0, 1, 2].map((k) => {
      const i = idx[3 * t + k] * 3;
      return [pos[i], pos[i + 1], pos[i + 2]];
    });
    const nn = cross(sub(P[1], P[0]), sub(P[2], P[0]));
    const a2 = len(nn);
    if (a2 < 1e-12) continue;
    const n = mul(nn, 1 / a2);
    const a = a2 / 2;
    area += a;
    tris.push({ P, n, a });
    for (let i = 0; i < 3; i++) {
      sumN[i] += n[i] * a;
      for (let j = 0; j < 3; j++) cov[i][j] += n[i] * n[j] * a;
    }
    pts.push(P[0], P[1], P[2]);
  }
  if (!tris.length || area <= 0) return { type: 'other', area: 0, pts };
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) cov[i][j] /= area;
  }
  const e = eigSym(cov);
  const face = { area, pts, tris };
  if (e[1].val < 1e-7) {      // all normals the same: a plane
    const n = unit(sumN);
    let d = 0;
    for (const p of pts) d += dot(p, n);
    face.type = 'plane';
    face.n = n;
    face.d = d / pts.length;
    return face;
  }
  if (e[2].val < 1e-7 && e[1].val > 1e-3) {   // normals in a plane: cylinder
    const axis = unit(e[2].vec);
    // circle in the plane normal to the axis (Kasa fit)
    const ref = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const b1 = unit(cross(axis, ref));
    const b2 = cross(axis, b1);
    const q = pts.map((p) => [dot(p, b1), dot(p, b2), dot(p, axis)]);
    const m0 = [q.reduce((s, p) => s + p[0], 0) / q.length,
      q.reduce((s, p) => s + p[1], 0) / q.length];
    let sxx = 0; let sxy = 0; let syy = 0; let sxz = 0; let syz = 0;
    for (const p of q) {
      const x = p[0] - m0[0];
      const y = p[1] - m0[1];
      const z = x * x + y * y;
      sxx += x * x; sxy += x * y; syy += y * y; sxz += x * z; syz += y * z;
    }
    const det = sxx * syy - sxy * sxy;
    if (Math.abs(det) < 1e-12) { face.type = 'other'; return face; }
    const cx = (sxz * syy - syz * sxy) / (2 * det);
    const cy = (syz * sxx - sxz * sxy) / (2 * det);
    const r = Math.sqrt(cx * cx + cy * cy + (sxx + syy) / q.length);
    let rms = 0;
    for (const p of q) {
      const dd = Math.hypot(p[0] - m0[0] - cx, p[1] - m0[1] - cy) - r;
      rms += dd * dd;
    }
    rms = Math.sqrt(rms / q.length);
    const cxy = [m0[0] + cx, m0[1] + cy];
    const center = add(mul(b1, cxy[0]), mul(b2, cxy[1]));   // axis point
    // convex: the normals point away from the axis
    let outward = 0;
    for (const t of tris) {
      const c = mul(add(add(t.P[0], t.P[1]), t.P[2]), 1 / 3);
      const rad2 = sub(c, add(center, mul(axis, dot(sub(c, center), axis))));
      outward += dot(rad2, t.n) * t.a;
    }
    let t0 = Infinity;
    let t1 = -Infinity;
    for (const p of pts) {
      const s = dot(p, axis);
      if (s < t0) t0 = s;
      if (s > t1) t1 = s;
    }
    // the axis point at the middle of the face (stable to report)
    const mid = (t0 + t1) / 2;
    const ap = add(center, mul(axis, mid - dot(center, axis)));
    Object.assign(face, { type: 'cylinder', axis, point: ap, r, rms,
      convex: outward > 0, t0, t1 });
    return face;
  }
  face.type = 'other';
  return face;
}

// ---- helpers over faces ---------------------------------------------
const parallel = (a, b) => Math.abs(dot(a, b)) >= COS_PAR;
const perpendicular = (a, b) => Math.abs(dot(a, b)) <= SIN_PERP;

// distance between two lines given by points and unit directions (parallel
// directions: distance of the axes)
function lineDistance(p1, d1, p2, d2) {
  const c = cross(d1, d2);
  const cl = len(c);
  if (cl < 1e-6) {
    const w = sub(p2, p1);
    return len(sub(w, mul(d1, dot(w, d1))));
  }
  return Math.abs(dot(sub(p2, p1), c)) / cl;
}

// point of the line p + t*d1 that is nearest to the line (p2, d2)
function nearestOnLine(p1, d1, p2, d2) {
  const w = sub(p1, p2);
  const a = dot(d1, d1);
  const b = dot(d1, d2);
  const c = dot(d2, d2);
  const d = dot(d1, w);
  const e = dot(d2, w);
  const den = a * c - b * b;
  const t = Math.abs(den) < 1e-12 ? 0 : (b * e - c * d) / den;
  return add(p1, mul(d1, t));
}

function reject(key, args) { return { ok: false, reason: { key, args: args || {} } }; }

// connected bodies of one mesh (faces touching in a point are one body)
function bodyCount(pos, idx, ntri) {
  const key = (i) => Math.round(pos[3 * i] * 1000) + ',' + Math.round(pos[3 * i + 1] * 1000)
    + ',' + Math.round(pos[3 * i + 2] * 1000);
  const id = new Map();
  const parent = [];
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const vid = (i) => {
    const k = key(i);
    let v = id.get(k);
    if (v === undefined) { v = parent.length; id.set(k, v); parent.push(v); }
    return v;
  };
  for (let t = 0; t < ntri; t++) {
    const a = find(vid(idx[3 * t]));
    const b = find(vid(idx[3 * t + 1]));
    const c = find(vid(idx[3 * t + 2]));
    parent[b] = a;
    parent[find(c)] = a;
  }
  const roots = new Set();
  for (let v = 0; v < parent.length; v++) roots.add(find(v));
  return roots.size;
}

// ---- sheet -----------------------------------------------------------
// Outline loops of the top planes: edges that belong to one triangle only
function boundaryLoops(planes) {
  const key = (p) => Math.round(p[0] * 1000) + ',' + Math.round(p[1] * 1000)
    + ',' + Math.round(p[2] * 1000);
  const pts = new Map();
  const edges = new Map();
  const add1 = (a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka === kb) return;
    pts.set(ka, a);
    pts.set(kb, b);
    const k = ka < kb ? ka + '|' + kb : kb + '|' + ka;
    const e = edges.get(k);
    if (e) e.n++; else edges.set(k, { a: ka, b: kb, n: 1 });
  };
  for (const f of planes) {
    for (const t of f.tris) {
      add1(t.P[0], t.P[1]); add1(t.P[1], t.P[2]); add1(t.P[2], t.P[0]);
    }
  }
  const next = new Map();
  for (const e of edges.values()) {
    if (e.n !== 1) continue;
    if (!next.has(e.a)) next.set(e.a, []);
    if (!next.has(e.b)) next.set(e.b, []);
    next.get(e.a).push(e.b);
    next.get(e.b).push(e.a);
  }
  const used = new Set();
  const loops = [];
  for (const start of next.keys()) {
    if (used.has(start)) continue;
    const loop = [];
    let cur = start;
    let prev = null;
    let ok = true;
    while (cur !== null && !used.has(cur)) {
      used.add(cur);
      loop.push(pts.get(cur));
      const nb = next.get(cur);
      if (nb.length !== 2) { ok = false; }
      const nx = nb.find((k) => k !== prev && !used.has(k));
      prev = cur;
      cur = nx === undefined ? null : nx;
    }
    if (!ok || loop.length < 3) return null;
    loops.push(loop);
  }
  return loops;
}

// drop vertices that lie on the line of their neighbours (0.002 mm)
function simplify(poly) {
  let out = poly.slice();
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    const res = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length];
      const b = out[i];
      const c = out[(i + 1) % out.length];
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const dist = l < 1e-9 ? 0 : Math.abs((c[0] - a[0]) * (a[1] - b[1])
        - (a[0] - b[0]) * (c[1] - a[1])) / l;
      if (dist < 0.002 && res.length < out.length) { changed = true; continue; }
      res.push(b);
    }
    out = res;
  }
  return out;
}

// top of the plate = the side where the first non-zero component of the
// normal (z, then y, then x) is positive; u, v then follow the model axes
function sheetFrame(n) {
  let nd = n;
  for (const k of [2, 1, 0]) {
    if (Math.abs(nd[k]) > 1e-6) { if (nd[k] < 0) nd = mul(nd, -1); break; }
  }
  const ref = Math.abs(nd[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = unit(sub(ref, mul(nd, dot(ref, nd))));
  const v = cross(nd, u);
  return { nd, u, v };
}

// angle (rad) that turns the outline to its smallest bounding rectangle;
// an outline already square to the axes stays as it is
function flatAngle(poly) {
  const pts = poly.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cr(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cr(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  const areaAt = (ang) => {
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
    for (const [x, y] of hull) {
      const X = x * c + y * s;
      const Y = -x * s + y * c;
      if (X < x0) x0 = X; if (X > x1) x1 = X;
      if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
    }
    return (x1 - x0) * (y1 - y0);
  };
  let best = 0;
  let ba = areaAt(0);
  for (let i = 0; i < hull.length; i++) {
    const q = hull[(i + 1) % hull.length];
    const ang = Math.atan2(q[1] - hull[i][1], q[0] - hull[i][0]);
    const a = areaAt(ang);
    if (a < ba * (1 - 1e-6)) { ba = a; best = ang; }
  }
  return best;
}

// a hole loop that is a full circle -> {d, cx, cy}
function circleOf(poly) {
  let a = 0; let cx = 0; let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const w = p[0] * q[1] - q[0] * p[1];
    a += w; cx += (p[0] + q[0]) * w; cy += (p[1] + q[1]) * w;
  }
  if (Math.abs(a) < 1e-9) return null;
  cx /= 3 * a; cy /= 3 * a;
  const rs = poly.map((p) => Math.hypot(p[0] - cx, p[1] - cy));
  const r = rs.reduce((x, y) => x + y, 0) / rs.length;
  if (Math.max(...rs.map((x) => Math.abs(x - r))) > 0.01 + r * 1e-3) return null;
  // closed all the way round: the area of a polygon in a circle of r
  if (Math.abs(a / 2) < Math.PI * r * r * 0.97) return null;
  return { d: round(2 * r, 3), cx, cy };
}

function recognizeSheet(faces) {
  const planes = faces.filter((f) => f.type === 'plane');
  if (planes.length < 3) return null;
  const big = planes.reduce((a, b) => (b.area > a.area ? b : a));
  const { nd, u, v } = sheetFrame(big.n);
  const top = [];
  const bottom = [];
  for (const f of faces) {
    if (f.type === 'plane') {
      const c = dot(f.n, nd);
      if (c >= COS_PAR) top.push(f);
      else if (c <= -COS_PAR) bottom.push(f);
      else if (Math.abs(c) > SIN_PERP) return null;      // a bevel
    } else if (f.type === 'cylinder') {
      if (!parallel(f.axis, nd)) return null;            // a bend, a boss
    } else return null;
  }
  if (!top.length || !bottom.length) return null;
  const sTop = top.map((f) => dot(f.n, nd) * f.d);
  const sBot = bottom.map((f) => dot(f.n, nd) * f.d);
  const spread = (a) => Math.max(...a) - Math.min(...a);
  if (spread(sTop) > LEN_TOL * 2 || spread(sBot) > LEN_TOL * 2) {
    return { reason: reject('step_rej_stepped') };
  }
  const thick = sTop[0] - sBot[0];
  if (thick <= 0) return null;
  const loops = boundaryLoops(top);
  if (!loops || !loops.length) return null;
  const polys = loops.map((l) => simplify(l.map((p) => [dot(p, u), dot(p, v)])));
  const info = polys.map((p, i) => ({ i, p, area: Math.abs(G.signedArea(p)) }));
  info.sort((a, b) => b.area - a.area);
  const outer = info[0];
  const holes = info.slice(1);
  for (const h of holes) {
    if (!G.pointInPolygon(h.p[0], outer.p)) {
      return { reason: reject('step_rej_islands') };
    }
  }
  const bb = G.bbox(outer.p);
  const minDim = Math.min(bb.w, bb.h);
  if (thick > minDim / 2) return { reason: reject('step_rej_solid_bar') };
  // turn to the smallest bounding rectangle, start at 0,0, outline
  // counter-clockwise, holes clockwise
  const ang = flatAngle(outer.p);
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  const turn = (p) => p.map(([x, y]) => [x * c + y * sn, -x * sn + y * c]);
  const to = turn(outer.p);
  let bb2 = G.bbox(to);
  let swap = ang !== 0 && bb2.h > bb2.w;   // a turned part: long side on x
  const fin = (p) => {
    let q = p.map(([x, y]) => [x - bb2.x0, y - bb2.y0]);
    if (swap) q = q.map(([x, y]) => [y, bb2.w - x]);
    return q;
  };
  let o = fin(to);
  if (G.signedArea(o) < 0) o = o.slice().reverse();
  const hs = holes.map((h) => G.ensureCw(fin(turn(h.p))));
  const circles = [];
  for (const h of hs) {
    const ci = circleOf(h);
    if (ci) circles.push({ d: ci.d, cx: round(ci.cx, 3), cy: round(ci.cy, 3) });
  }
  const fb = G.bbox(o);
  const uncertain = [];
  if (thick * 5 > minDim) uncertain.push('thickness');
  const part = {
    outer: o, holes: hs, area: outer.area, bb: G.bbox(o), qty: 1 };
  return { part, thickness: round(thick, 3), outline: { w: round(fb.w, 2),
    h: round(fb.h, 2) }, holeCount: hs.length, circles, uncertain,
  frame: { normal: nd.map((x) => round(x, 6)) } };
}

// ---- tubes -----------------------------------------------------------
function groupPlanes(planes) {
  const groups = [];
  for (const f of planes) {
    const g = groups.find((q) => dot(q.n, f.n) >= COS_PAR
      && Math.abs(q.d - f.d) < LEN_TOL * 5);
    if (g) { g.faces.push(f); g.area += f.area; } else {
      groups.push({ n: f.n, d: f.d, faces: [f], area: f.area });
    }
  }
  return groups;
}

// the two end planes of a profile along the axis a
// An end cut by less than FLAT_DEG is a square end: the noise of the mesh
// (+-0.03 mm) must not show up as a second length. Its place is that of the
// plane on the axis (center), not of the mesh points.
const FLAT_DEG = 0.5;

function endsOf(planes, a, center) {
  const groups = groupPlanes(planes);
  const ends = groups.filter((g) => Math.abs(dot(g.n, a)) > SIN_PERP);
  if (ends.length !== 2) return null;
  const lo = ends.find((g) => dot(g.n, a) < 0);
  const hi = ends.find((g) => dot(g.n, a) > 0);
  if (!lo || !hi) return null;
  const ext = (g) => {
    const ang = deg(Math.acos(Math.min(1, Math.abs(dot(g.n, a)))));
    if (ang < FLAT_DEG) {
      const k = dot(g.n, a);
      const t = (g.d - dot(g.n, center)) / k;
      const s = dot(center, a) + t;
      return [s, s];
    }
    let mn = Infinity;
    let mx = -Infinity;
    for (const f of g.faces) {
      for (const p of f.pts) {
        const s = dot(p, a);
        if (s < mn) mn = s;
        if (s > mx) mx = s;
      }
    }
    return [mn, mx];
  };
  return { lo, hi, loExt: ext(lo), hiExt: ext(hi) };
}

// any vector normal to a, deterministic
function normalTo(a) {
  const ref = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return unit(cross(a, ref));
}

// angle of w around a, measured from ref (both normal to a), 0..360
function azimuth(a, ref, w) {
  const y = cross(a, ref);
  let d = deg(Math.atan2(dot(w, y), dot(w, ref)));
  if (d < 0) d += 360;
  if (d > 359.95) d = 0;
  return round(d, 1);
}

function endInfo(a, ends) {
  const tilt = (g, sign) => {
    const c = Math.min(1, Math.abs(dot(g.n, a)));
    const ang = deg(Math.acos(c));
    // the sideways part of the outward normal: where the cut faces
    const w = sub(g.n, mul(a, dot(g.n, a)));
    return { angle: ang < FLAT_DEG ? 0 : round(ang, 2),
      w: len(w) < 1e-6 ? null : unit(w), sign };
  };
  const lo = tilt(ends.lo, -1);
  const hi = tilt(ends.hi, 1);
  const long = ends.hiExt[1] - ends.loExt[0];
  const short = ends.hiExt[0] - ends.loExt[1];
  return { lo, hi, long, short };
}

function profileCommon(a, planes, holes, ends, uncertain, extra, sideDir) {
  const e = endInfo(a, ends);
  // reference direction: the slant of an end, else the first hole
  let ref = (e.lo.w || e.hi.w) ? (e.lo.w || e.hi.w) : null;
  if (!ref && holes.length) ref = holes[0].dir;
  if (!ref) ref = normalTo(a);
  ref = unit(sub(ref, mul(a, dot(ref, a))));
  const endOut = (t) => ({ angle: t.angle,
    azimuth: t.w ? azimuth(a, ref, t.w) : 0 });
  const origin = ends.loExt[0];
  const out = holes.map((h) => ({
    d: round(h.d, 3), pos: round(h.pos - origin, 2),
    azimuth: azimuth(a, ref, h.dir) % (h.through ? 180 : 360),
    through: h.through }));
  out.sort((x, y) => x.pos - y.pos || x.azimuth - y.azimuth);
  const slanted = e.lo.angle > 0 || e.hi.angle > 0;
  if (sideDir) {      // a rectangular tube: where its wider side points
    extra = Object.assign({}, extra,
      { sideAzimuth: azimuth(a, ref, sideDir) % 180 });
  }
  const short = !slanted || Math.abs(e.long - e.short) < 0.05 ? null
    : round(e.short, 2);
  return Object.assign({
    length: round(e.long, 2), lengthShort: short,
    ends: [endOut(e.lo), endOut(e.hi)], holes: out }, extra, { uncertain });
}

// holes normal to the axis a: faces -> merged list
function collectHoles(cyls, a, center, fits) {
  const list = [];
  for (const f of cyls) {
    if (f.convex) return null;
    if (!perpendicular(f.axis, a)) return null;
    if (lineDistance(center, a, f.point, f.axis) > Math.max(0.1, f.r * 0.05)) {
      return null;     // a hole off the axis
    }
    const near = nearestOnLine(center, a, f.point, f.axis);
    const pos = dot(near, a);
    // direction from the axis to the wall of this face
    let c = [0, 0, 0];
    for (const p of f.pts) c = add(c, p);
    c = mul(c, 1 / f.pts.length);
    let dir = sub(c, near);
    dir = sub(dir, mul(a, dot(dir, a)));
    if (len(dir) < 1e-6) return null;
    dir = unit(dir);
    const same = list.find((h) => Math.abs(h.d - 2 * f.r) < 0.05
      && Math.abs(h.pos - pos) < 0.05 && Math.abs(dot(h.dir, dir)) > 0.999);
    if (same) { same.through = true; same.n++; } else {
      list.push({ d: 2 * f.r, pos, dir, through: false, n: 1 });
    }
    if (fits) fits.push(f.rms);
  }
  // a through hole: two faces opposite each other; more than two = refuse
  for (const h of list) if (h.n > 2) return null;
  return list;
}

function recognizeTube(faces) {
  const cyls = faces.filter((f) => f.type === 'cylinder');
  if (!cyls.length) return null;
  // the long coaxial pair: the axis of the tube
  const main = cyls.reduce((x, y) => ((y.t1 - y.t0) > (x.t1 - x.t0) ? y : x));
  const a = main.axis;
  // a short cylinder (a fillet, a hole) is not the body of a tube or a bar
  if (main.t1 - main.t0 < 2 * main.r) return null;
  const coax = cyls.filter((f) => parallel(f.axis, a)
    && lineDistance(main.point, a, f.point, f.axis) < 0.05);
  const outers = coax.filter((f) => f.convex);
  const inners = coax.filter((f) => !f.convex);
  if (!outers.length) return null;
  const wavg = (l) => (l.length ? l.reduce((q, f) => q + f.r * f.area, 0)
    / l.reduce((q, f) => q + f.area, 0) : 0);
  const rO = wavg(outers);
  const rI = wavg(inners);
  if (outers.some((f) => Math.abs(f.r - rO) > LEN_TOL)
      || inners.some((f) => Math.abs(f.r - rI) > LEN_TOL)) {
    return { reason: reject('step_rej_stepped') };
  }
  const planes = faces.filter((f) => f.type === 'plane');
  if (faces.some((f) => f.type === 'other')) return null;
  if (!inners.length) return { reason: reject('step_rej_solid_bar') };
  if (rI >= rO) return null;
  if (planes.some((f) => perpendicular(f.n, a))) return null;   // a flat on it
  const ends = endsOf(planes, a, main.point);
  if (!ends) return null;
  const others = cyls.filter((f) => !coax.includes(f));
  const fits = [];
  const holes = collectHoles(others, a, main.point, fits);
  if (!holes) return { reason: reject('step_rej_hole') };
  const uncertain = [];
  if (Math.max(...coax.map((f) => f.rms), ...fits, 0) > 0.02) {
    uncertain.push('diameter');
  }
  if (rO - rI < 0.5) uncertain.push('wall');
  const od = round(2 * rO, 3);
  const wall = round(rO - rI, 3);
  return { kind: 'tube', part: profileCommon(a, planes, holes, ends,
    uncertain, { od, wall }) };
}

function recognizeRect(faces) {
  const planes = faces.filter((f) => f.type === 'plane');
  if (planes.length < 10) return null;
  if (faces.some((f) => f.type === 'other')) return null;
  // two direction clusters with exactly 4 planes each: the sides
  const clusters = [];
  for (const f of planes) {
    const c = clusters.find((q) => parallel(q.n, f.n));
    if (c) c.faces.push(f); else clusters.push({ n: f.n, faces: [f] });
  }
  const sides = clusters.filter((c) => c.faces.length === 4);
  let a = null;
  let c1 = null;
  let c2 = null;
  for (let i = 0; i < sides.length && !a; i++) {
    for (let j = i + 1; j < sides.length; j++) {
      if (perpendicular(sides[i].n, sides[j].n)) {
        a = unit(cross(sides[i].n, sides[j].n));
        c1 = sides[i];
        c2 = sides[j];
        break;
      }
    }
  }
  if (!a) return null;
  const dims = (c) => {
    const s = c.faces.map((f) => dot(f.n, c.n) * f.d).sort((x, y) => x - y);
    // 4 planes: -out, -in, +in, +out
    const outerN = c.faces.filter((f) => dot(f.n, c.n) > 0);
    const outerP = c.faces.filter((f) => dot(f.n, c.n) < 0);
    if (outerN.length !== 2 || outerP.length !== 2) return null;
    return { size: s[3] - s[0], w1: s[1] - s[0], w2: s[3] - s[2],
      mid: (s[0] + s[3]) / 2, n: c.n };
  };
  const d1 = dims(c1);
  const d2 = dims(c2);
  if (!d1 || !d2) return null;
  const wall1 = (d1.w1 + d1.w2 + d2.w1 + d2.w2) / 4;
  const spreadW = Math.max(d1.w1, d1.w2, d2.w1, d2.w2)
    - Math.min(d1.w1, d1.w2, d2.w1, d2.w2);
  if (wall1 <= 0 || d1.size <= 2 * wall1 || d2.size <= 2 * wall1) return null;
  const center = add(mul(c1.n, d1.mid), mul(c2.n, d2.mid));
  // the centre must lie on the axis line: any point of it is enough
  const cyls = faces.filter((f) => f.type === 'cylinder');
  const corner = cyls.filter((f) => parallel(f.axis, a));
  const outerC = corner.filter((f) => f.convex);
  const innerC = corner.filter((f) => !f.convex);
  if (!((outerC.length === 4 && innerC.length === 4)
      || (outerC.length === 0 && innerC.length === 0))) {
    return { reason: reject('step_rej_corners') };
  }
  const radiusOf = (l) => (l.length ? l.reduce((s, f) => s + f.r, 0) / l.length : 0);
  const rO = radiusOf(outerC);
  const rI = radiusOf(innerC);
  if (outerC.some((f) => Math.abs(f.r - rO) > LEN_TOL * 2)
      || innerC.some((f) => Math.abs(f.r - rI) > LEN_TOL * 2)) {
    return { reason: reject('step_rej_corners') };
  }
  const ends = endsOf(planes.filter((f) => !c1.faces.includes(f)
    && !c2.faces.includes(f)), a, center);
  if (!ends) return null;
  // nothing but sides and two ends
  const rest = planes.filter((f) => !c1.faces.includes(f) && !c2.faces.includes(f));
  const endFaces = ends.lo.faces.concat(ends.hi.faces);
  if (rest.some((f) => !endFaces.includes(f))) return null;
  // the axis line: through the centre of the section, direction a
  const axisPoint = center;
  const others = cyls.filter((f) => !corner.includes(f));
  const fits = [];
  const holes = collectHoles(others, a, axisPoint, fits);
  if (!holes) return { reason: reject('step_rej_hole') };
  for (const h of holes) {       // holes go through the sides only
    if (!(Math.abs(dot(h.dir, c1.n)) > 0.999 || Math.abs(dot(h.dir, c2.n)) > 0.999)) {
      return { reason: reject('step_rej_hole') };
    }
  }
  const uncertain = [];
  if (spreadW > 0.05) uncertain.push('wall');
  if (rO > 0 && Math.abs((rO - wall1) - rI) > 0.1) uncertain.push('radius');
  if (Math.max(...corner.map((f) => f.rms), ...fits, 0) > 0.02) {
    uncertain.push('radius');
  }
  const w = Math.max(d1.size, d2.size);
  const h = Math.min(d1.size, d2.size);
  return { kind: 'rect', part: profileCommon(a, planes, holes, ends,
    Array.from(new Set(uncertain)), { w: round(w, 3), h: round(h, 3),
      wall: round(wall1, 3), rOuter: round(rO, 3), rInner: round(rI, 3) },
    d1.size >= d2.size ? c1.n : c2.n) };
}

// ---- data model ------------------------------------------------------
// The part as it is kept (v1). The fields marked "0.8.0" are reserved for
// cutting profiles (rotary axis, burning in a window of at most 2500 mm
// from the free end, feeding the bar, finding the new end by touch, long
// parts in stages with an overlap). They are empty now and nothing reads
// them in 0.7.0; the type tells the sheet from the profile.
export function reservedProfileFields() {
  return {
    rotary_axis: null,       // 0.8.0
    window_mm: null,         // 0.8.0: 2500
    feed_per_burn: null,     // 0.8.0: bar moved by the burnt length
    touch_new_end: null,     // 0.8.0
    stages: null,            // 0.8.0: [{from, to}] with an overlap
  };
}

export function makeRecord(type, kind, data, source) {
  return Object.assign({ v: 1, type, kind, qty: 1, material: '',
    source: source || {} }, data,
  type === 'profile' ? { reserved: reservedProfileFields() } : {});
}

// ---- entry point -----------------------------------------------------
// result: what occt-import-js ReadStepFile returned
export function recognize(result, source) {
  if (!result || !result.success) return reject('step_rej_read');
  const meshes = result.meshes || [];
  if (!meshes.length) return reject('step_rej_empty');
  if (meshes.length > 1) return reject('step_rej_assembly', { n: meshes.length });
  const m = meshes[0];
  const pos = m.attributes.position.array;
  const idx = m.index.array;
  const nTri = idx.length / 3;
  const bodies = bodyCount(pos, idx, nTri);
  if (bodies > 1) return reject('step_rej_assembly', { n: bodies });
  const bf = m.brep_faces || [];
  if (!bf.length) return reject('step_rej_empty');
  const faces = bf.map((b) => analyzeFace(pos, idx, b.first, b.last));
  const nPlane = faces.filter((f) => f.type === 'plane').length;
  const nCyl = faces.filter((f) => f.type === 'cylinder').length;
  const nOther = faces.length - nPlane - nCyl;
  const attempts = [
    () => recognizeTube(faces),
    () => recognizeRect(faces),
    () => recognizeSheet(faces),
  ];
  let why = null;
  for (let i = 0; i < attempts.length; i++) {
    const r = attempts[i]();
    if (!r) continue;
    if (r.reason) { why = why || r.reason; continue; }
    if (i === 2) {
      return { ok: true, record: makeRecord('sheet', 'sheet', {
        sheet: { thickness: r.thickness, outline: r.outline,
          holes: r.circles, holeCount: r.holeCount, frame: r.frame },
        uncertain: r.uncertain }, source), part: r.part };
    }
    return { ok: true, record: makeRecord('profile', r.kind, {
      profile: r.part, uncertain: r.part.uncertain }, source) };
  }
  if (why) return why;
  return reject('step_rej_unknown', { plane: nPlane, cyl: nCyl, other: nOther });
}
