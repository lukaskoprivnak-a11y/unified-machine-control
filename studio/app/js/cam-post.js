// Unimo Studio CAM: cut paths (kerf, lead-ins, order) and G-code
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// From the placed parts: what lies inside is cut first (a part in a hole,
// then the hole, then the outline), the parts in the order with short
// travel moves. The torch path is offset by half the kerf (outlines
// outward, holes inward), the pierce point is on a lead-in line in the
// scrap, away from corners and from other parts, a short lead-out
// overlaps the start. Two
// dialects: "core" (Unimo Core: M3 runs the whole pierce cycle from the
// material table) and "fluidnc" (explicit heights and delay). No DOM.
import * as G from './cam-geom.js';

export const DEFAULT_TORCH = {
  lead_in: 3, lead_out: 1.5, small_hole_ratio: 1.5, safe_z: 25,
  dialect: 'core', min_hole: 0,
};

const CORNER = Math.cos(20 * Math.PI / 180);   // a turn over 20 degrees

// Places where a contour can start: [{i, pt, normal, corner}] - the edge,
// the point on it, the normal to the outside of the polygon and the
// distance along the contour to the nearest corner. The middle of the
// longest edge is the first one.
function starts(poly) {
  const n = poly.length;
  const len = [];
  const at = [0];
  let long = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    len.push(Math.hypot(b[0] - a[0], b[1] - a[1]));
    at.push(at[i] + len[i]);
    if (len[i] > len[long] + 1e-6) long = i;
  }
  const total = at[n];
  const corners = [];
  for (let i = 0; i < n; i++) {
    const p = poly[(i + n - 1) % n];
    const q = poly[i];
    const r = poly[(i + 1) % n];
    const dot = (q[0] - p[0]) * (r[0] - q[0]) + (q[1] - p[1]) * (r[1] - q[1]);
    if (dot < CORNER * len[(i + n - 1) % n] * len[i]) corners.push(at[i]);
  }
  const side = G.signedArea(poly) > 0 ? 1 : -1;
  const make = (i, t) => {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const pos = at[i] + t * len[i];
    const corner = corners.reduce((m, c) => {
      const d = Math.abs(c - pos);
      return Math.min(m, d, total - d);
    }, total);
    return { i, pt: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
      normal: [side * (b[1] - a[1]) / len[i], side * (a[0] - b[0]) / len[i]],
      corner };
  };
  const out = [make(long, 0.5)];
  const step = Math.max(total / 72, 1);
  let i = 0;
  for (let pos = step / 2; pos < total; pos += step) {
    while (at[i + 1] < pos) i++;
    if (len[i] > 1e-6) out.push(make(i, (pos - at[i]) / len[i]));
  }
  return out;
}

// One closed cut: pierce point, lead-in, contour, overlap. scrapSide 1 =
// outside of the contour, -1 = inside. free(a, b) = how far the lead-in
// from a to b is from everything that must stay whole (up to `need`).
function closedCut(poly, scrapSide, torch, note, free, need) {
  const bbs = G.bbox(poly);
  let L = torch.lead_in;
  if (scrapSide < 0) {                      // hole: scrap is inside
    L = Math.min(L, 0.4 * Math.min(bbs.w, bbs.h));
  }
  const list = starts(poly);
  const far = Math.max(10, 3 * L);          // far enough from a corner
  let s = null;
  let pierce = null;
  let tight = false;
  for (const k of [1, 0.6, 0.35, 0]) {      // shorter only when it must be
    let best = -1;
    for (const c of list) {
      const p = [c.pt[0] + c.normal[0] * scrapSide * L * k,
        c.pt[1] + c.normal[1] * scrapSide * L * k];
      const room = free ? Math.min(need, free(p, c.pt)) : need;
      if (k && room < need - 1e-6) continue;
      const v = Math.min(c.corner, far) + (k ? 0 : room * 1000);
      if (v > best + 1e-6) { best = v; s = c; pierce = p; }
    }
    if (s) { tight = k < 1; break; }
  }
  const pts = [pierce, s.pt];
  const n = poly.length;
  for (let k = 1; k <= n; k++) pts.push(poly[(s.i + k) % n]);
  pts.push(s.pt);
  // lead-out overlap: continue along the contour past the start
  let rest = torch.lead_out;
  let prev = s.pt;
  for (let k = 1; k <= n && rest > 0; k++) {
    const q = poly[(s.i + k) % n];
    const l = Math.hypot(q[0] - prev[0], q[1] - prev[1]);
    if (l >= rest) {
      pts.push([prev[0] + (q[0] - prev[0]) * rest / l,
        prev[1] + (q[1] - prev[1]) * rest / l]);
      rest = 0;
    } else {
      pts.push(q);
      rest -= l;
      prev = q;
    }
  }
  return { pierce, pts, note, tight, corner: s.corner };
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lastPt = (c) => c.pts[c.pts.length - 1];

// A unit = one part with everything inside it. groups: one per hole, the
// parts in the hole and then the hole; the outline is the last cut.
// Returns the cuts in the order with short moves from `pos`.
function unitCuts(u, pos) {
  const out = [];
  let p = pos;
  const left = u.groups.slice();
  while (left.length) {
    let bi = 0;
    let bd = Infinity;
    left.forEach((g, i) => {
      const first = g.units.length ? g.units.map(entry) : [g.cut.pierce];
      const d = Math.min(...first.map((e) => dist(e, p)));
      if (d < bd - 1e-9) { bd = d; bi = i; }
    });
    const g = left.splice(bi, 1)[0];
    const inner = orderUnits(g.units, p);
    out.push(...inner);
    if (inner.length) p = lastPt(inner[inner.length - 1]);
    if (g.cut) { out.push(g.cut); p = lastPt(g.cut); }
  }
  out.push(u.outline);
  return out;
}

function entry(u) {
  return u.groups.length ? [u.x, u.y] : u.outline.pierce;
}

// Travel moves of the units in this order; the inside of a unit does not
// change much, so its middle is good enough as the way in
function routeLen(units, pos) {
  let l = 0;
  let p = pos;
  for (const u of units) {
    l += dist(p, entry(u));
    p = lastPt(u.outline);
  }
  return l;
}

function orderUnits(units, pos) {
  const flat = (list) => {
    const out = [];
    let p = pos;
    for (const u of list) {
      const c = unitCuts(u, p);
      out.push(...c);
      p = lastPt(c[c.length - 1]);
    }
    return out;
  };
  if (units.length < 2) return flat(units);
  const near = [];                         // the nearest one next
  const left = units.slice();
  let p = pos;
  while (left.length) {
    const i = G.nearestIndex(left.map(entry), p);
    const u = left.splice(i, 1)[0];
    near.push(u);
    p = lastPt(u.outline);
  }
  // better: turn a piece of the route around or move it elsewhere
  let list = near.slice();
  let len = routeLen(list, pos);
  const n = list.length;
  let left_ = Math.max(4000, Math.min(60000, 4e6 / n));
  let again = true;
  const attempt = (next) => {
    left_--;
    const l = routeLen(next, pos);
    if (l < len - 1e-6) { list = next; len = l; again = true; }
  };
  while (again && left_ > 0) {
    again = false;
    for (let i = 0; i < n && left_ > 0; i++) {
      for (let j = i + 1; j < n && left_ > 0; j++) {
        attempt(list.slice(0, i).concat(list.slice(i, j + 1).reverse(),
          list.slice(j + 1)));
        for (let m = 1; m <= 3 && i + m <= n; m++) {
          const piece = list.slice(i, i + m);
          const others = list.slice(0, i).concat(list.slice(i + m));
          if (j <= others.length) {
            attempt(others.slice(0, j).concat(piece, others.slice(j)));
          }
        }
      }
    }
  }
  const a = flat(near);
  const b = flat(list);
  return travel(b, pos) < travel(a, pos) ? b : a;
}

function travel(cuts, pos) {
  let l = 0;
  let p = pos;
  for (const c of cuts) { l += dist(p, c.pierce); p = lastPt(c); }
  return l;
}

// placed: output of nest(); mat: {kerf, feed, ...}; torch: options
// sheet: {w, h, blocks}, the lead-ins stay on it and off its openings
// (optional)
export function buildCuts(placed, mat, torchOpts, sheet) {
  const torch = Object.assign({}, DEFAULT_TORCH, torchOpts);
  const kerf = Number(mat.kerf) || 0;
  const warnings = [];
  const all = placed.concat(((sheet && sheet.blocks) || []).map((b) => ({
    outer: b, holes: [] })));
  const boxes = all.map((p) => G.bbox(p.outer));
  // The slot of the pierce must not touch another part nor its own part
  const need = kerf + 0.5;
  const freeOf = (own, hole) => (a, b) => {
    if (sheet && (a[0] < 0 || a[1] < 0 || a[0] > sheet.w
      || a[1] > sheet.h)) return 0;
    let m = need;
    all.forEach((q, i) => {
      if (i === own) return;
      const o = boxes[i];
      if (Math.min(a[0], b[0]) - o.x1 >= m || o.x0 - Math.max(a[0], b[0]) >= m
        || Math.min(a[1], b[1]) - o.y1 >= m
        || o.y0 - Math.max(a[1], b[1]) >= m) return;
      if (G.inPart(a, q)) { m = 0; return; }
      for (const l of [q.outer].concat(q.holes)) m = G.segPoly(a, b, l, m);
    });
    // the pierce (not the whole lead-in) against the own contour
    const own_ = hole || placed[own].outer;
    const d = G.segPoly(a, a, own_, need);
    const lead = Math.min(need, dist(a, b) + kerf / 2);
    return d < lead - 0.05 ? Math.min(m, d) : m;
  };
  // the smallest hole a part lies in: [part, hole]
  const home = placed.map((q, qi) => {
    let best = null;
    placed.forEach((p, pi) => {
      const o = boxes[pi];
      const b = boxes[qi];
      if (pi === qi || b.x0 < o.x0 || b.x1 > o.x1 || b.y0 < o.y0
        || b.y1 > o.y1) return;
      p.holes.forEach((h, hi) => {
        const a = Math.abs(G.signedArea(h));
        if (G.pointInPolygon(q.outer[0], h) && (!best || a < best.a)) {
          best = { pi, hi, a };
        }
      });
    });
    return best;
  });
  const units = placed.map((p, pi) => {
    const groups = p.holes.map(() => ({ units: [], cut: null }));
    p.holes.forEach((h, hi) => {
      const hb = G.bbox(h);
      const th = Number(mat.thickness) || 0;
      if (th > 0 && Math.min(hb.w, hb.h) < th) {
        warnings.push({ key: 'cam_w_thinhole', args: { part: p.name,
          d: Math.min(hb.w, hb.h).toFixed(1), t: th } });
      }
      if (torch.min_hole && Math.min(hb.w, hb.h) < torch.min_hole) {
        warnings.push({ key: 'cam_w_smallhole', args: { part: p.name } });
        return;
      }
      let path = G.ensureCcw(h);                // work on a CCW copy
      if (kerf > 0) {
        const off = G.offsetPolygon(path, -kerf / 2);
        if (G.offsetOk(path, off, -kerf / 2)) path = off;
        else {
          warnings.push({ key: 'cam_w_kerf', args: { part: p.name } });
          return;
        }
      }
      // cut holes counter clockwise as seen from above is a choice;
      // plasma cuts holes against the outline direction (CW), so the
      // good edge is on the part side
      const cw = G.ensureCw(path);
      const c = closedCut(cw, -1, torch, p.name + ' hole ' + (hi + 1),
        freeOf(pi, h), need);
      c.kind = 'hole';
      groups[hi].cut = c;
    });
    let outer = G.ensureCcw(p.outer);
    if (kerf > 0) {
      const off = G.offsetPolygon(outer, kerf / 2);
      if (G.offsetOk(outer, off, kerf / 2)) outer = off;
    }
    const oc = closedCut(outer, 1, torch, p.name + ' outline',
      freeOf(pi, null), need);
    oc.kind = 'outline';
    if (groups.some((g) => g.cut && g.cut.tight) || oc.tight) {
      warnings.push({ key: 'cam_w_lead', args: { part: p.name } });
    }
    return { groups, outline: oc, x: (boxes[pi].x0 + boxes[pi].x1) / 2,
      y: (boxes[pi].y0 + boxes[pi].y1) / 2 };
  });
  const roots = [];
  units.forEach((u, i) => {
    if (home[i]) units[home[i].pi].groups[home[i].hi].units.push(u);
    else roots.push(u);
  });
  units.forEach((u) => {
    u.groups = u.groups.filter((g) => g.cut || g.units.length);
  });
  return { cuts: orderUnits(roots, [0, 0]), warnings };
}

export function cutLength(cuts) {
  let l = 0;
  let rapid = 0;
  let pos = [0, 0];
  for (const c of cuts) {
    rapid += Math.hypot(c.pierce[0] - pos[0], c.pierce[1] - pos[1]);
    l += G.pathLength(c.pts, false);
    pos = c.pts[c.pts.length - 1];
  }
  return { cut: l, rapid };
}

function f3(v) { return (Math.round(v * 1000) / 1000).toFixed(3).replace(/\.?0+$/, ''); }

export function toGcode(cuts, mat, torchOpts, info) {
  const torch = Object.assign({}, DEFAULT_TORCH, torchOpts);
  const out = [];
  const feed = Math.round(Number(mat.feed) || 1000);
  out.push('(Unimo CAM ' + ((info && info.date) || '') + ')');
  // the type of the program: the server starts it only in that work mode
  if (info && info.type) out.push('(unimo-type: ' + info.type + ')');
  if (info && info.title) out.push('(' + String(info.title).replace(/[()]/g, '') + ')');
  out.push('(material: ' + String(mat.name || '').replace(/[()]/g, '')
    + ' thickness ' + (mat.thickness || '?') + ' mm, feed ' + feed
    + ' mm/min, kerf ' + (mat.kerf || 0) + ' mm)');
  out.push('(cuts: ' + cuts.length + ', dialect: ' + torch.dialect + ')');
  out.push('G21 G90 G17 G40 G94');
  // the height of the plate is touched at points inside the plate (away
  // from the cuts, edges and stops); no contact stops the program
  if (info && info.touch && info.touch.length && torch.dialect === 'core') {
    out.push('(touch: ' + info.touch.length + ' points of the plate)');
    for (const p of info.touch) {
      out.push('G0 Z' + f3(torch.safe_z));
      out.push('G0 X' + f3(p[0]) + ' Y' + f3(p[1]));
      out.push('G38.2 Z-' + f3(torch.safe_z + 10) + ' F120');
      out.push('G0 Z' + f3(torch.safe_z));
    }
  }
  if (torch.dialect === 'fluidnc') {
    const ph = Number(mat.pierce_height) || 3.8;
    const ch = Number(mat.cut_height) || 1.5;
    const pd = Number(mat.pierce_delay) || 0.5;
    cuts.forEach((c, i) => {
      out.push('(' + (i + 1) + ': ' + c.note + ')');
      out.push('G0 X' + f3(c.pierce[0]) + ' Y' + f3(c.pierce[1]));
      out.push('G0 Z' + f3(ph));
      out.push('M3 S1000');
      out.push('G4 P' + f3(pd));
      out.push('G1 Z' + f3(ch) + ' F' + Math.round(feed / 2));
      out.push('G1 F' + feed);
      c.pts.slice(1).forEach((p) => out.push('G1 X' + f3(p[0]) + ' Y' + f3(p[1])));
      out.push('M5');
      out.push('G0 Z' + f3(torch.safe_z));
    });
  } else {
    cuts.forEach((c, i) => {
      out.push('(' + (i + 1) + ': ' + c.note + ')');
      out.push('G0 X' + f3(c.pierce[0]) + ' Y' + f3(c.pierce[1]));
      out.push('M3');
      out.push('G1 X' + f3(c.pts[1][0]) + ' Y' + f3(c.pts[1][1]) + ' F' + feed);
      c.pts.slice(2).forEach((p) => out.push('G1 X' + f3(p[0]) + ' Y' + f3(p[1])));
      out.push('M5');
    });
  }
  out.push('G0 X0 Y0');
  out.push('M30');
  return out.join('\n') + '\n';
}
