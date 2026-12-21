// Unimo Studio CAM: parametric parts ("Tvary") without a DXF drawing
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// A shape is a plain object (it is stored as a template as it is):
//   {type, qty, ...size, corner: {kind, size}, holes: [group, ...]}
// buildShape() turns it into a part {name, outer, holes, bb, area, qty}
// exactly like buildParts() of the DXF import, so the layout, the kerf
// compensation (outline outwards, holes inwards) and the lead-ins treat
// it like any drawing. The part origin is the lower left corner of the
// outline's bounding box; hole coordinates use the same origin.
// No DOM. Unit tests: test/studio/shapes_test.mjs.
import * as G from './cam-geom.js';

export const SHAPE_TYPES = ['circle', 'ring', 'rect', 'triangle', 'flange'];
export const HOLE_KINDS = ['corners', 'grid', 'circle', 'single', 'slot'];
const TOL = 0.04;                 // chord error of circles, mm

const num = (v) => (Number.isFinite(+v) ? +v : NaN);
const pos = (v) => num(v) > 0;

export function defaultShape(type) {
  const base = { type, qty: 1, holes: [] };
  switch (type) {
    case 'circle': return Object.assign(base, { d: 100 });
    case 'ring': return Object.assign(base, { d: 100, di: 50 });
    case 'rect': return Object.assign(base, { w: 200, h: 100, sq: false,
      corner: { kind: 'sharp', size: 10 } });
    case 'triangle': return Object.assign(base, { mode: 'right',
      a: 150, b: 100, c: 120, corner: { kind: 'sharp', size: 10 } });
    case 'flange': return Object.assign(base, { d: 160, di: 60,
      pcd: 110, n: 6, hd: 12, a0: 0 });
    default: throw new Error('unknown shape type ' + type);
  }
}

export function defaultHoleGroup(kind) {
  switch (kind) {
    case 'corners': return { kind, d: 10, off: 15 };
    case 'grid': return { kind, d: 8, nx: 3, ny: 2, px: 40, py: 40,
      x0: 20, y0: 20 };
    case 'circle': return { kind, d: 8, n: 6, pcd: 60, cx: null, cy: null,
      a0: 0 };
    case 'single': return { kind, d: 10, x: 50, y: 50 };
    case 'slot': return { kind, x: 50, y: 50, len: 30, w: 8, ang: 0 };
    default: throw new Error('unknown hole group ' + kind);
  }
}

function circlePoly(cx, cy, r) {
  const p = G.arcPoints(cx, cy, r, 0, 2 * Math.PI, TOL);
  p.pop();                                    // the last point repeats
  return p;
}

// Slot: centre, overall length, width, angle (deg), clockwise (hole)
function slotPoly(cx, cy, len, w, angDeg) {
  const r = w / 2;
  const half = Math.max(0, len / 2 - r);
  const a = angDeg * Math.PI / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const c1 = [cx - ux * half, cy - uy * half];
  const c2 = [cx + ux * half, cy + uy * half];
  const pts = [];
  // CCW: half circle round c2 (from -90 to +90 deg of the slot axis),
  // then the half circle round c1
  pts.push(...G.arcPoints(c2[0], c2[1], r, a - Math.PI / 2, Math.PI, TOL));
  pts.push(...G.arcPoints(c1[0], c1[1], r, a + Math.PI / 2, Math.PI, TOL));
  return G.dedupe(pts, 1e-9);
}

// Rounded or chamfered corners of a CCW polygon. `size` = radius or the
// length of the chamfer legs. Returns {poly} or {error}.
export function fillet(poly, kind, size) {
  if (kind === 'sharp' || !(size > 0)) return { poly: poly.slice() };
  const n = poly.length;
  const info = [];
  for (let i = 0; i < n; i++) {
    const p = poly[(i + n - 1) % n];
    const v = poly[i];
    const q = poly[(i + 1) % n];
    const l1 = Math.hypot(p[0] - v[0], p[1] - v[1]);
    const l2 = Math.hypot(q[0] - v[0], q[1] - v[1]);
    const u1 = [(p[0] - v[0]) / l1, (p[1] - v[1]) / l1];
    const u2 = [(q[0] - v[0]) / l2, (q[1] - v[1]) / l2];
    const cos = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1]));
    const th = Math.acos(cos);                // interior angle
    const take = kind === 'round' ? size / Math.tan(th / 2) : size;
    info.push({ v, u1, u2, th, take });
  }
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (info[i].take + info[(i + 1) % n].take > len + 1e-9) {
      return { error: 'cam_sh_err_corner' };
    }
  }
  const out = [];
  for (const c of info) {
    const t1 = [c.v[0] + c.u1[0] * c.take, c.v[1] + c.u1[1] * c.take];
    const t2 = [c.v[0] + c.u2[0] * c.take, c.v[1] + c.u2[1] * c.take];
    if (kind === 'chamfer') {
      out.push(t1, t2);
      continue;
    }
    const bx = c.u1[0] + c.u2[0];
    const by = c.u1[1] + c.u2[1];
    const bl = Math.hypot(bx, by) || 1;
    const dist = size / Math.sin(c.th / 2);
    const cx = c.v[0] + bx / bl * dist;
    const cy = c.v[1] + by / bl * dist;
    const a1 = Math.atan2(t1[1] - cy, t1[0] - cx);
    const a2 = Math.atan2(t2[1] - cy, t2[0] - cx);
    let sweep = a2 - a1;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    out.push(...G.arcPoints(cx, cy, size, a1, sweep, TOL));
  }
  return { poly: G.dedupe(out, 1e-9) };
}

// Base polygon (sharp corners) of rect / triangle, CCW
function basePolygon(s) {
  if (s.type === 'rect') {
    return [[0, 0], [s.w, 0], [s.w, s.h], [0, s.h]];
  }
  if (s.mode === 'general') {
    const x = (s.b * s.b + s.c * s.c - s.a * s.a) / (2 * s.c);
    const y2 = s.b * s.b - x * x;
    if (!(y2 > 1e-9)) return null;
    return [[0, 0], [s.c, 0], [x, Math.sqrt(y2)]];
  }
  return [[0, 0], [s.a, 0], [0, s.b]];
}

function shift(pts, dx, dy) { return pts.map(([x, y]) => [x + dx, y + dy]); }

// Hole centres next to the corners of the base polygon, `off` away from
// both edges that meet there
function cornerCentres(base, off) {
  const n = base.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = base[(i + n - 1) % n];
    const v = base[i];
    const q = base[(i + 1) % n];
    const l1 = Math.hypot(p[0] - v[0], p[1] - v[1]);
    const l2 = Math.hypot(q[0] - v[0], q[1] - v[1]);
    const u1 = [(p[0] - v[0]) / l1, (p[1] - v[1]) / l1];
    const u2 = [(q[0] - v[0]) / l2, (q[1] - v[1]) / l2];
    const th = Math.acos(Math.max(-1, Math.min(1,
      u1[0] * u2[0] + u1[1] * u2[1])));
    const bx = u1[0] + u2[0];
    const by = u1[1] + u2[1];
    const bl = Math.hypot(bx, by) || 1;
    const k = off / Math.sin(th / 2);
    out.push([v[0] + bx / bl * k, v[1] + by / bl * k]);
  }
  return out;
}

// Hole groups -> list of {poly (CW), d (smallest size), label}
function holeGroup(g, ctx) {
  const res = [];
  const circ = (x, y, d) => {
    res.push({ poly: G.ensureCw(circlePoly(x, y, d / 2)), d, x, y });
  };
  const bad = (key) => ({ error: key });
  switch (g.kind) {
    case 'corners': {
      if (!pos(g.d) || !(num(g.off) >= 0)) return bad('cam_sh_err_value');
      if (!ctx.base) return bad('cam_sh_err_corners_na');
      for (const [x, y] of cornerCentres(ctx.base, +g.off)) {
        circ(x + ctx.dx, y + ctx.dy, +g.d);
      }
      break;
    }
    case 'grid': {
      const nx = Math.floor(+g.nx);
      const ny = Math.floor(+g.ny);
      if (!pos(g.d) || !(nx >= 1) || !(ny >= 1) || nx * ny > 400
          || !(num(g.px) >= 0) || !(num(g.py) >= 0)
          || !Number.isFinite(num(g.x0)) || !Number.isFinite(num(g.y0))) {
        return bad('cam_sh_err_value');
      }
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          circ(+g.x0 + i * g.px, +g.y0 + j * g.py, +g.d);
        }
      }
      break;
    }
    case 'circle': {
      const n = Math.floor(+g.n);
      if (!pos(g.d) || !(n >= 1) || n > 200 || !pos(g.pcd)) {
        return bad('cam_sh_err_value');
      }
      const cx = g.cx === null || g.cx === undefined ? ctx.cx : +g.cx;
      const cy = g.cy === null || g.cy === undefined ? ctx.cy : +g.cy;
      const a0 = (+g.a0 || 0) * Math.PI / 180;
      for (let i = 0; i < n; i++) {
        const a = a0 + 2 * Math.PI * i / n;
        circ(cx + g.pcd / 2 * Math.cos(a), cy + g.pcd / 2 * Math.sin(a),
          +g.d);
      }
      break;
    }
    case 'single': {
      if (!pos(g.d) || !Number.isFinite(num(g.x))
          || !Number.isFinite(num(g.y))) return bad('cam_sh_err_value');
      circ(+g.x, +g.y, +g.d);
      break;
    }
    case 'slot': {
      if (!pos(g.w) || !pos(g.len) || +g.len < +g.w
          || !Number.isFinite(num(g.x)) || !Number.isFinite(num(g.y))) {
        return bad('cam_sh_err_value');
      }
      res.push({ poly: G.ensureCw(slotPoly(+g.x, +g.y, +g.len, +g.w,
        +g.ang || 0)), d: +g.w, x: +g.x, y: +g.y });
      break;
    }
    default: return bad('cam_sh_err_value');
  }
  return { holes: res };
}

export function shapeName(s) {
  const f = (v) => String(Math.round(v * 100) / 100);
  switch (s.type) {
    case 'circle': return 'circle-' + f(s.d);
    case 'ring': return 'ring-' + f(s.d) + 'x' + f(s.di);
    case 'rect': return (s.w === s.h || s.sq ? 'square-' + f(s.w)
      : 'rect-' + f(s.w) + 'x' + f(s.h));
    case 'triangle': return s.mode === 'general'
      ? 'triangle-' + f(s.a) + '-' + f(s.b) + '-' + f(s.c)
      : 'triangle-' + f(s.a) + 'x' + f(s.b);
    default: return 'flange-' + f(s.d) + 'x' + f(s.di);
  }
}

// opts: {thickness} for the "hole smaller than the material" warning.
// -> {part, warnings, error}   (part is null when error is set)
export function buildShape(s0, opts) {
  const o = opts || {};
  // a square is a rectangle with the second side equal to the first
  const s = s0.type === 'rect' && s0.sq ? Object.assign({}, s0, { h: s0.w })
    : s0;
  const warnings = [];
  const fail = (key, args) => ({ part: null, warnings, error: { key, args } });
  let outer;
  let base = null;
  const own = [];                  // holes of the base shape (ring, flange)
  switch (s.type) {
    case 'circle': {
      if (!pos(s.d)) return fail('cam_sh_err_value');
      outer = circlePoly(s.d / 2, s.d / 2, s.d / 2);
      break;
    }
    case 'ring': case 'flange': {
      if (!pos(s.d)) return fail('cam_sh_err_value');
      if (!(num(s.di) >= 0) || s.di >= s.d) {
        return fail('cam_sh_err_inner');
      }
      outer = circlePoly(s.d / 2, s.d / 2, s.d / 2);
      if (s.type === 'ring' || +s.di > 0) {
        if (s.type === 'ring' && !pos(s.di)) return fail('cam_sh_err_inner');
        if (+s.di > 0) {
          own.push({ poly: G.ensureCw(circlePoly(s.d / 2, s.d / 2,
            s.di / 2)), d: +s.di, x: s.d / 2, y: s.d / 2, inner: true });
        }
      }
      break;
    }
    case 'rect': case 'triangle': {
      if (s.type === 'rect' && (!pos(s.w) || !pos(s.h))) {
        return fail('cam_sh_err_value');
      }
      if (s.type === 'triangle') {
        const ok = s.mode === 'general'
          ? pos(s.a) && pos(s.b) && pos(s.c) : pos(s.a) && pos(s.b);
        if (!ok) return fail('cam_sh_err_value');
        if (s.mode === 'general' && (s.a + s.b <= s.c + 1e-9
            || s.a + s.c <= s.b + 1e-9 || s.b + s.c <= s.a + 1e-9)) {
          return fail('cam_sh_err_triangle');
        }
      }
      base = basePolygon(s);
      if (!base) return fail('cam_sh_err_triangle');
      const k = s.corner || { kind: 'sharp', size: 0 };
      const r = fillet(base, k.kind, +k.size);
      if (r.error) return fail(r.error);
      outer = r.poly;
      break;
    }
    default: return fail('cam_sh_err_value');
  }
  if (G.signedArea(outer) < 0) outer = outer.slice().reverse();
  // move the bounding box corner to the origin
  const bb0 = G.bbox(outer);
  const dx = -bb0.x0;
  const dy = -bb0.y0;
  outer = shift(outer, dx, dy);
  if (base) base = shift(base, dx, dy);
  const bb = G.bbox(outer);
  const ctx = { base, dx: 0, dy: 0, cx: bb.w / 2, cy: bb.h / 2 };
  const holes = own.slice();
  if (s.type === 'flange') {
    const n = Math.floor(+s.n);
    if (!pos(s.hd) || !(n >= 1) || !pos(s.pcd)) {
      return fail('cam_sh_err_value');
    }
    if (s.pcd / 2 + s.hd / 2 >= s.d / 2 - 1e-9
        || (+s.di > 0 && s.pcd / 2 - s.hd / 2 <= s.di / 2 + 1e-9)) {
      return fail('cam_sh_err_bolt');
    }
    const r = holeGroup({ kind: 'circle', d: +s.hd, n, pcd: +s.pcd,
      a0: +s.a0 || 0 }, ctx);
    holes.push(...r.holes);
  }
  (s.holes || []).forEach((g, gi) => {
    const r = holeGroup(g, ctx);
    if (r.error) {
      warnings.push({ key: r.error, args: { n: gi + 1 } });
    } else holes.push(...r.holes);
  });
  // checks: inside the outline, not in the central hole, not touching
  let outside = 0;
  const forbidden = own.map((h) => h.poly);
  holes.forEach((h, hi) => {
    if (h.inner) return;
    const inOuter = h.poly.every((p) => G.pointInPolygon(p, outer));
    const inInner = forbidden.some((f) => h.poly.some((p) =>
      G.pointInPolygon(p, f)));
    if (!inOuter || inInner) outside++;
    // overlapping holes: a point of one inside another one
    for (let k = hi + 1; k < holes.length; k++) {
      if (holes[k].inner) continue;
      if (holes[k].poly.some((p) => G.pointInPolygon(p, h.poly))
          || h.poly.some((p) => G.pointInPolygon(p, holes[k].poly))) {
        warnings.push({ key: 'cam_sh_w_overlap' });
        break;
      }
    }
  });
  if (outside) warnings.push({ key: 'cam_sh_w_outside', args: { n: outside } });
  if (o.thickness > 0) {
    const small = holes.filter((h) => !h.inner && h.d < o.thickness);
    if (small.length) {
      warnings.push({ key: 'cam_w_thinhole2', args: {
        n: small.length, d: Math.min(...small.map((h) => h.d)).toFixed(1),
        t: o.thickness } });
    }
  }
  const part = {
    name: s.name || shapeName(s), outer,
    holes: holes.map((h) => h.poly), area: Math.abs(G.signedArea(outer)),
    bb, qty: Math.max(1, Math.floor(+s.qty) || 1),
    shape: JSON.parse(JSON.stringify(s0)),
  };
  return { part, warnings, error: null, holeInfo: holes, anchors: base };
}
