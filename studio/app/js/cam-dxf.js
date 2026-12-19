// Unimo Studio CAM: DXF import (ASCII DXF, 2D)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Reads LINE, ARC, CIRCLE, LWPOLYLINE, POLYLINE/VERTEX (with bulges),
// SPLINE and ELLIPSE from the ENTITIES section, joins them into closed
// contours and groups contours into parts (outline + holes). Blocks
// (INSERT), text, dimensions and 3D entities are skipped with a warning.
// Curves become polylines (chord error 0.05 mm). Binary DXF is refused.
// No DOM: shared by the browser and test/studio/cam_test.mjs.
import * as G from './cam-geom.js';

const UNIT_MM = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 8: 0.0000254,
                  9: 0.0254, 10: 914.4, 13: 0.001, 14: 100 };
const SKIPPED = ['INSERT', 'TEXT', 'MTEXT', 'DIMENSION', 'HATCH', 'POINT',
                 'LEADER', 'SOLID', 'IMAGE', '3DFACE', 'MLINE'];
const JOIN_TOL = 0.01;

function pairs(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    out.push([parseInt(lines[i].trim(), 10), lines[i + 1].trim()]);
  }
  return out;
}

// B-spline point by de Boor
function deBoor(deg, ctrl, knots, u) {
  const n = ctrl.length - 1;
  let k = deg;
  while (k < n && u >= knots[k + 1]) k++;
  const d = [];
  for (let j = 0; j <= deg; j++) d.push(ctrl[j + k - deg].slice());
  for (let r = 1; r <= deg; r++) {
    for (let j = deg; j >= r; j--) {
      const den = knots[j + 1 + k - r] - knots[j + k - deg];
      const a = den ? (u - knots[j + k - deg]) / den : 0;
      d[j] = [(1 - a) * d[j - 1][0] + a * d[j][0],
        (1 - a) * d[j - 1][1] + a * d[j][1]];
    }
  }
  return d[deg];
}

function splinePoints(e) {
  if (e.ctrl.length >= e.deg + 1 && e.knots.length === e.ctrl.length
      + e.deg + 1) {
    const u0 = e.knots[e.deg];
    const u1 = e.knots[e.ctrl.length];
    const n = Math.max(24, e.ctrl.length * 12);
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const u = u0 + (u1 - u0) * i / n;
      pts.push(deBoor(e.deg, e.ctrl, e.knots, Math.min(u, u1 - 1e-9)));
    }
    return pts;
  }
  return e.fit.length ? e.fit : e.ctrl;
}

function parseEntities(pr, warn) {
  // Section ENTITIES -> list of {type, g: [[code, value]...]}
  const ents = [];
  let inEnt = false;
  let cur = null;
  for (let i = 0; i < pr.length; i++) {
    const [c, v] = pr[i];
    if (c === 0 && v === 'SECTION') {
      inEnt = pr[i + 1] && pr[i + 1][1] === 'ENTITIES';
      continue;
    }
    if (c === 0 && v === 'ENDSEC') { inEnt = false; cur = null; continue; }
    if (!inEnt) continue;
    if (c === 0) {
      cur = { type: v, g: [] };
      ents.push(cur);
    } else if (cur) {
      cur.g.push([c, v]);
    }
  }
  return ents;
}

function num(v) { return parseFloat(v); }

export function parseDxf(text) {
  const warnings = [];
  if (/^SQLite|^AutoCAD Binary DXF/.test(text.slice(0, 30))) {
    throw new Error('binary DXF');
  }
  const pr = pairs(text);
  let unitFactor = 1;
  let unitName = 'mm';
  for (let i = 0; i < pr.length - 1; i++) {
    if (pr[i][0] === 9 && pr[i][1] === '$INSUNITS') {
      const code = parseInt(pr[i + 1][1], 10);
      if (UNIT_MM[code]) {
        unitFactor = UNIT_MM[code];
        unitName = code === 1 ? 'in' : code === 2 ? 'ft' : 'mm';
      }
    }
  }
  const raw = parseEntities(pr, warnings);
  const polys = [];                 // {pts, closed}
  const skipped = {};
  for (let i = 0; i < raw.length; i++) {
    const e = raw[i];
    const g = e.g;
    const first = (c) => { const f = g.find((x) => x[0] === c); return f ? num(f[1]) : undefined; };
    switch (e.type) {
    case 'LINE':
      polys.push({ pts: [[first(10), first(20)], [first(11), first(21)]],
                   closed: false });
      break;
    case 'CIRCLE': {
      const r = first(40);
      const pts = G.arcPoints(first(10), first(20), r, 0, 2 * Math.PI);
      pts.pop();
      polys.push({ pts, closed: true });
      break;
    }
    case 'ARC': {
      const a0 = first(50) * Math.PI / 180;
      let a1 = first(51) * Math.PI / 180;
      if (a1 <= a0) a1 += 2 * Math.PI;
      polys.push({ pts: G.arcPoints(first(10), first(20), first(40), a0,
        a1 - a0), closed: false });
      break;
    }
    case 'LWPOLYLINE': {
      const flag = first(70) || 0;
      const v = [];
      for (const [c, val] of g) {
        if (c === 10) v.push({ x: num(val), y: 0, b: 0 });
        else if (c === 20 && v.length) v[v.length - 1].y = num(val);
        else if (c === 42 && v.length) v[v.length - 1].b = num(val);
      }
      polys.push(polyFromVertices(v, !!(flag & 1)));
      break;
    }
    case 'POLYLINE': {
      const flag = first(70) || 0;
      const v = [];
      let j = i + 1;
      for (; j < raw.length && raw[j].type !== 'SEQEND'; j++) {
        if (raw[j].type !== 'VERTEX') continue;
        const vg = raw[j].g;
        const f = (c) => { const x = vg.find((q) => q[0] === c); return x ? num(x[1]) : 0; };
        v.push({ x: f(10), y: f(20), b: f(42) });
      }
      i = j;
      polys.push(polyFromVertices(v, !!(flag & 1)));
      break;
    }
    case 'SPLINE': {
      const s = { deg: first(71) || 3, ctrl: [], knots: [], fit: [] };
      let last = null;
      for (const [c, val] of g) {
        if (c === 10) { last = [num(val), 0]; s.ctrl.push(last); }
        else if (c === 20 && last && s.ctrl.length) {
          s.ctrl[s.ctrl.length - 1][1] = num(val);
        } else if (c === 40) s.knots.push(num(val));
        else if (c === 11) s.fit.push([num(val), 0]);
        else if (c === 21 && s.fit.length) s.fit[s.fit.length - 1][1] = num(val);
      }
      polys.push({ pts: splinePoints(s), closed: !!((first(70) || 0) & 1) });
      break;
    }
    case 'ELLIPSE': {
      const cx = first(10);
      const cy = first(20);
      const mx = first(11);
      const my = first(21);
      const ratio = first(40);
      const t0 = first(41) || 0;
      let t1 = first(42);
      if (t1 === undefined) t1 = 2 * Math.PI;
      if (t1 <= t0) t1 += 2 * Math.PI;
      const n = Math.max(24, Math.ceil((t1 - t0) / (Math.PI / 60)));
      const pts = [];
      for (let k = 0; k <= n; k++) {
        const t = t0 + (t1 - t0) * k / n;
        pts.push([cx + mx * Math.cos(t) - my * ratio * Math.sin(t),
          cy + my * Math.cos(t) + mx * ratio * Math.sin(t)]);
      }
      const full = Math.abs((t1 - t0) - 2 * Math.PI) < 1e-6;
      if (full) pts.pop();
      polys.push({ pts, closed: full });
      break;
    }
    default:
      if (SKIPPED.includes(e.type)) skipped[e.type] = (skipped[e.type] || 0) + 1;
    }
  }
  for (const [k, v] of Object.entries(skipped)) {
    warnings.push({ key: 'cam_w_skipped', args: { type: k, n: v } });
  }
  if (unitFactor !== 1) {
    for (const p of polys) {
      p.pts = p.pts.map(([x, y]) => [x * unitFactor, y * unitFactor]);
    }
  }
  const contours = chain(polys, warnings);
  return { contours, warnings, units: unitName,
           entities: polys.length };
}

function polyFromVertices(v, closed) {
  const pts = [];
  const n = closed ? v.length : v.length - 1;
  for (let i = 0; i < n; i++) {
    const a = v[i];
    const b = v[(i + 1) % v.length];
    const seg = G.bulgeArc([a.x, a.y], [b.x, b.y], a.b || 0);
    seg.pop();
    pts.push(...seg);
  }
  if (!closed && v.length) pts.push([v[v.length - 1].x, v[v.length - 1].y]);
  return { pts, closed };
}

// Join open pieces by their end points; returns closed contours (CCW)
function chain(polys, warnings) {
  const closed = [];
  let open = [];
  for (const p of polys) {
    if (p.pts.length < 2) continue;
    if (p.closed) closed.push(G.dedupe(p.pts));
    else open.push(p.pts.slice());
  }
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= JOIN_TOL;
  let openLeft = 0;
  while (open.length) {
    let cur = open.pop();
    let grew = true;
    while (grew) {
      grew = false;
      if (near(cur[0], cur[cur.length - 1]) && cur.length > 2) break;
      for (let i = 0; i < open.length; i++) {
        const o = open[i];
        const e = cur[cur.length - 1];
        const s = cur[0];
        if (near(e, o[0])) cur = cur.concat(o.slice(1));
        else if (near(e, o[o.length - 1])) cur = cur.concat(o.slice(0, -1).reverse());
        else if (near(s, o[o.length - 1])) cur = o.concat(cur.slice(1));
        else if (near(s, o[0])) cur = o.slice(1).reverse().concat(cur);
        else continue;
        open.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (cur.length > 2 && near(cur[0], cur[cur.length - 1])) {
      closed.push(G.dedupe(cur));
    } else {
      openLeft++;
    }
  }
  if (openLeft) warnings.push({ key: 'cam_w_open', args: { n: openLeft } });
  return closed.filter((c) => c.length >= 3
    && Math.abs(G.signedArea(c)) > 1e-6).map(G.ensureCcw);
}

// Contours -> parts. Even nesting depth = outline, odd = hole of the
// outline just around it.
export function buildParts(contours, namePrefix) {
  const info = contours.map((c, i) => ({
    i, pts: c, area: Math.abs(G.signedArea(c)), bb: G.bbox(c) }));
  info.sort((a, b) => b.area - a.area);
  for (const c of info) {
    c.parent = -1;
    c.depth = 0;
    for (const o of info) {
      if (o === c || o.area <= c.area) continue;
      if (G.pointInPolygon(c.pts[0], o.pts)
          && G.pointInPolygon(c.pts[Math.floor(c.pts.length / 2)], o.pts)) {
        if (c.parent < 0 || o.area < info.find((x) => x.i === c.parent).area) {
          c.parent = o.i;
        }
      }
    }
  }
  const byI = {};
  info.forEach((c) => { byI[c.i] = c; });
  for (const c of info) {
    let d = 0;
    let p = c.parent;
    while (p >= 0) { d++; p = byI[p].parent; }
    c.depth = d;
  }
  const parts = [];
  for (const c of info) {
    if (c.depth % 2) continue;
    const holes = info.filter((h) => h.parent === c.i && h.depth % 2 === 1)
      .map((h) => G.ensureCw(h.pts));
    parts.push({ outer: c.pts, holes, area: c.area, bb: c.bb });
  }
  parts.sort((a, b) => a.bb.y0 - b.bb.y0 || a.bb.x0 - b.bb.x0);
  parts.forEach((p, k) => {
    p.name = (namePrefix || 'part') + '-' + (k + 1);
    p.qty = 1;
    // move to the origin: outline bounding box starts at 0,0
    const dx = -p.bb.x0;
    const dy = -p.bb.y0;
    p.outer = p.outer.map(([x, y]) => [x + dx, y + dy]);
    p.holes = p.holes.map((h) => h.map(([x, y]) => [x + dx, y + dy]));
    p.bb = G.bbox(p.outer);
  });
  return parts;
}
