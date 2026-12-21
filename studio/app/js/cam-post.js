// Unimo Studio CAM: cut paths (kerf, lead-ins, order) and G-code
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// From the placed parts: holes first (small to large), then the outline,
// part by part in nearest-neighbour order. The torch path is offset by
// half the kerf (outlines outward, holes inward), the pierce point is on
// a lead-in line in the scrap, a short lead-out overlaps the start. Two
// dialects: "core" (Unimo Core: M3 runs the whole pierce cycle from the
// material table) and "fluidnc" (explicit heights and delay). No DOM.
import * as G from './cam-geom.js';

export const DEFAULT_TORCH = {
  lead_in: 3, lead_out: 1.5, small_hole_ratio: 1.5, safe_z: 25,
  dialect: 'core', min_hole: 0,
};

// Start of a contour: middle of the longest edge, normal pointing to
// the outside of the polygon (CCW) or to the inside (CW)
function startOf(poly) {
  let bi = 0;
  let bl = -1;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > bl) { bl = l; bi = i; }
  }
  const a = poly[bi];
  const b = poly[(bi + 1) % poly.length];
  const dx = (b[0] - a[0]) / bl;
  const dy = (b[1] - a[1]) / bl;
  return { i: bi, pt: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
           normal: [dy, -dx] };              // right-hand normal
}

// One closed cut: pierce point, lead-in, contour, overlap
function closedCut(poly, scrapSide, torch, note) {
  const s = startOf(poly);
  const bbs = G.bbox(poly);
  let L = torch.lead_in;
  if (scrapSide < 0) {                      // hole: scrap is inside
    L = Math.min(L, 0.4 * Math.min(bbs.w, bbs.h));
  }
  // normal of a CCW polygon points outward; for the cut path we want
  // the lead-in on the scrap side
  const nx = s.normal[0] * scrapSide * (G.signedArea(poly) > 0 ? 1 : -1);
  const ny = s.normal[1] * scrapSide * (G.signedArea(poly) > 0 ? 1 : -1);
  const pierce = [s.pt[0] + nx * L, s.pt[1] + ny * L];
  const pts = [pierce, s.pt];
  const n = poly.length;
  for (let k = 1; k <= n; k++) pts.push(poly[(s.i + k) % n]);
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
  return { pierce, pts, note };
}

// placed: output of nest(); mat: {kerf, feed, ...}; torch: options
export function buildCuts(placed, mat, torchOpts) {
  const torch = Object.assign({}, DEFAULT_TORCH, torchOpts);
  const kerf = Number(mat.kerf) || 0;
  const warnings = [];
  const parts = placed.map((p) => {
    const cuts = [];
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
      const c = closedCut(cw, -1, torch, p.name + ' hole ' + (hi + 1));
      c.area = Math.abs(G.signedArea(path));
      c.kind = 'hole';
      cuts.push(c);
    });
    cuts.sort((a, b) => a.area - b.area);
    let outer = G.ensureCcw(p.outer);
    if (kerf > 0) {
      const off = G.offsetPolygon(outer, kerf / 2);
      if (G.offsetOk(outer, off, kerf / 2)) outer = off;
    }
    const oc = closedCut(outer, 1, torch, p.name + ' outline');
    oc.kind = 'outline';
    cuts.push(oc);
    return { part: p, cuts };
  });
  // nearest neighbour over the parts from the sheet origin
  const order = [];
  let pos = [0, 0];
  const left = parts.slice();
  while (left.length) {
    const i = G.nearestIndex(left.map((q) => q.cuts[0].pierce), pos);
    const q = left.splice(i, 1)[0];
    order.push(q);
    const lastCut = q.cuts[q.cuts.length - 1];
    pos = lastCut.pts[lastCut.pts.length - 1];
  }
  const cuts = [];
  order.forEach((q) => q.cuts.forEach((c) => cuts.push(c)));
  return { cuts, warnings };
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
  if (info && info.title) out.push('(' + String(info.title).replace(/[()]/g, '') + ')');
  out.push('(material: ' + String(mat.name || '').replace(/[()]/g, '')
    + ' thickness ' + (mat.thickness || '?') + ' mm, feed ' + feed
    + ' mm/min, kerf ' + (mat.kerf || 0) + ' mm)');
  out.push('(cuts: ' + cuts.length + ', dialect: ' + torch.dialect + ')');
  out.push('G21 G90 G17 G40 G94');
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
