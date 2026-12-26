// Unimo Studio CAM: a bar (round or rectangular tube) - cutting length,
// remainder of the bar, unrolled shell and a 3D view. No DOM, unit tested.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// All lengths in mm, angles in degrees. The bar lies along x: x = 0 is the
// tip of the longest side of its low end, x = length the tip of the
// longest side of its high end. The cross section is drawn in a frame
// whose angle 0 is the reference direction of the record (the sideways
// direction of the first slanted end, see cam-step.js).

import { shiftAt } from './profile-saddle.js';

export const BAR_DEFAULTS = { bar: 6000, start: 5, kerf: 3, chuck: 150 };
const RAD = Math.PI / 180;

// ---- cutting plan: how many pieces go on a bar, what is left ----------
// The same rules as the approved cutting plan (v5):
//  - the start of the bar is squared first: `start` mm plus one kerf,
//  - the kerf is counted for every cut, also after the last piece; in a
//    slanted cut it is longer along the bar: kerf / cos(tilt),
//  - the chuck holds the last `chuck` mm of the bar, they cannot be cut,
//    they are part of the remainder,
//  - pieces with one slanted end lie turned against each other: a pair
//    shares one slanted cut and saves w = long - short per pair.
// A piece with two slanted ends is counted without any saving (the plan of
// step D will treat it).
export function kerfAlong(kerf, tilt) {
  return kerf / Math.cos((tilt || 0) * RAD);
}

// What one unit of the plan takes from the bar (the single source of the
// lengths: consumption() and the cutting plan of cam-plan.js use it).
// piece: {length, lengthShort|null, ends: [{angle}, {angle}]}
// kind: 'pair' (two pieces turned against each other, one slanted end
// each, they share one slanted cut), 'lone' (one piece with a slanted end)
// or 'single' (no slanted end, or two of them: no saving).
export function slant(piece) {
  return piece.ends.map((e) => e.angle || 0).filter((a) => a > 0);
}

// the saddle ends of a piece (each costs one more kerf: the sliver that
// stays on the next piece is cut off by a second cut)
export function saddles(piece) {
  return (piece.ends || []).filter((e) => e && e.saddle).length;
}

export function unitUse(piece, kind, o) {
  const k = o.kerf;
  const L = piece.length;
  const tilts = slant(piece);
  if (kind === 'single' && !tilts.length) return L + k * (1 + saddles(piece));
  if (kind === 'pair') {
    const w = piece.lengthShort ? L - piece.lengthShort : 0;
    return 2 * L - w + kerfAlong(k, tilts[0]) + k;
  }
  if (kind === 'lone') return L + kerfAlong(k, tilts[0]);
  if (!tilts.length) return L + k;
  return L + Math.max(...tilts.map((a) => kerfAlong(k, a)));
}

export function consumption(piece, n, o) {
  const k = o.kerf;
  const L = piece.length;
  const tilts = slant(piece);
  if (n <= 0) return { used: 0, pairs: 0, saved: 0, shared: false };
  if (!tilts.length) {
    return { used: n * unitUse(piece, 'single', o), pairs: 0, saved: 0,
      shared: false };
  }
  if (tilts.length === 1) {
    const w = piece.lengthShort ? L - piece.lengthShort : 0;
    const kS = kerfAlong(k, tilts[0]);
    const pairs = Math.floor(n / 2);
    const lone = n % 2;
    return { used: pairs * unitUse(piece, 'pair', o)
      + (lone ? unitUse(piece, 'lone', o) : 0),
    pairs, saved: pairs * w, shared: true, kerfSlant: kS };
  }
  const kS = Math.max(...tilts.map((a) => kerfAlong(k, a)));
  return { used: n * unitUse(piece, 'single', o), pairs: 0, saved: 0,
    shared: false, kerfSlant: kS, noSaving: true };
}

// remainder of one bar with n pieces on it
export function barRemainder(piece, n, opts) {
  const o = Object.assign({}, BAR_DEFAULTS, opts);
  const c = consumption(piece, n, o);
  const lead = o.start + o.kerf;
  const rest = o.bar - lead - c.used;
  return Object.assign({ n, lead, rest, chuck: o.chuck,
    usable: Math.max(0, rest - o.chuck), fits: rest >= o.chuck }, c);
}

// the most pieces that go on one bar (the rest must keep the chuck part)
export function piecesPerBar(piece, opts) {
  let n = 0;
  while (n < 5000 && barRemainder(piece, n + 1, opts).fits) n++;
  return n;
}

// qty pieces on as many bars as needed
export function planBars(piece, qty, opts) {
  const o = Object.assign({}, BAR_DEFAULTS, opts);
  const per = piecesPerBar(piece, o);
  const bars = [];
  if (per < 1) return { per, bars, qty, ok: false };
  let left = Math.max(1, Math.floor(qty) || 1);
  while (left > 0) {
    const n = Math.min(per, left);
    bars.push(barRemainder(piece, n, o));
    left -= n;
  }
  return { per, bars, qty, ok: true };
}

// ---- cross section and cut shapes ---------------------------------------
// The section polygon [[y, z]...] in the reference frame (angle 0 = the
// reference direction) and the cumulative length along it. Tube: a circle,
// rectangular tube: a rounded rectangle turned by sideAzimuth.
export function section(profile, kind, n) {
  const pts = [];
  if (kind === 'tube') {
    const R = profile.od / 2;
    const m = n || 96;
    for (let i = 0; i < m; i++) {
      const a = 2 * Math.PI * i / m;
      pts.push([R * Math.cos(a), R * Math.sin(a)]);
    }
    return pts;
  }
  const W = profile.w / 2;
  const H = profile.h / 2;
  const r = Math.min(profile.rOuter || 0, W, H);
  const rot = (profile.sideAzimuth || 0) * RAD;
  const arc = (cx, cy, a0) => {
    const out = [];
    const steps = r > 0 ? 8 : 1;
    for (let i = 0; i <= (r > 0 ? steps : 0); i++) {
      const a = (a0 + 90 * i / steps) * RAD;
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return out;
  };
  let raw;
  if (r > 0) {
    raw = [].concat(arc(W - r, H - r, 0), arc(-W + r, H - r, 90),
      arc(-W + r, -H + r, 180), arc(W - r, -H + r, 270));
  } else raw = [[W, H], [-W, H], [-W, -H], [W, -H]];
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return raw.map(([x, y]) => [x * c - y * s, x * s + y * c]);
}

// where the cut plane of an end lies at the section point q: how far the
// end is moved from the tip of its longest side (>= 0)
export function endShift(end, pts, q) {
  if (end && end.saddle) {
    return shiftAt(end, end.saddle.od, end.saddle.wall, q);
  }
  const tan = Math.tan((end.angle || 0) * RAD);
  if (!tan) return 0;
  const az = (end.azimuth || 0) * RAD;
  const wx = Math.cos(az);
  const wy = Math.sin(az);
  let mn = Infinity;
  for (const p of pts) mn = Math.min(mn, p[0] * wx + p[1] * wy);
  return tan * (q[0] * wx + q[1] * wy - mn);
}

// The sine curve: the unrolled shell of a tube cut at an angle. Points
// [u, x] along the perimeter u (0 .. perimeter), x = axial position of the
// end. idx 0 = low end (x grows with the shift), 1 = high end.
export function unrolled(profile, kind, idx, n) {
  const pts = section(profile, kind, n || 120);
  const end = profile.ends[idx];
  const out = [];
  let u = 0;
  for (let i = 0; i <= pts.length; i++) {
    const q = pts[i % pts.length];
    if (i > 0) {
      const p = pts[i - 1];
      u += Math.hypot(q[0] - p[0], q[1] - p[1]);
    }
    const sh = endShift(end, pts, q);
    out.push([u, idx === 0 ? sh : profile.length - sh]);
  }
  return { points: out, perimeter: u };
}

// position of a hole on the unrolled shell: [u, x] of its centre
export function holeOnShell(profile, kind, h) {
  const pts = section(profile, kind, 360);
  // the point of the section in the direction of the hole
  const a = (h.azimuth || 0) * RAD;
  let best = 0;
  let bd = -Infinity;
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  // the wall point in that direction: largest projection on the direction
  pts.forEach((p, i) => {
    const d = (p[0] * dx + p[1] * dy) - 1e6 * Math.abs(
      Math.atan2(p[0] * dy - p[1] * dx, p[0] * dx + p[1] * dy));
    if (d > bd) { bd = d; best = i; }
  });
  let u = 0;
  for (let i = 1; i <= best; i++) {
    u += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return [u, h.pos];
}

// ---- 3D view ---------------------------------------------------------
// Wire frame of the bar with its cut ends and holes, projected on a plane
// (yaw / pitch in degrees): lines of 2D points.
// the projection of bar3d (x along the bar, (y, z) the section)
export function projector(yaw, pitch) {
  const cy = Math.cos((yaw || 0) * RAD);
  const sy = Math.sin((yaw || 0) * RAD);
  const cp = Math.cos((pitch === undefined ? 25 : pitch) * RAD);
  const sp = Math.sin((pitch === undefined ? 25 : pitch) * RAD);
  return (x, y, z) => {
    const X = x * cy - y * sy;
    const Y = x * sy + y * cy;
    return [X, z * cp - Y * sp];
  };
}

// the dimension lines of the 3D view: the length of the bar and the places
// of the holes: [{ a, b, text, at }] (points of the picture, y up)
export function barDims(profile, kind, yaw, pitch) {
  const proj = projector(yaw, pitch);
  const R = kind === 'tube' ? profile.od / 2 : Math.max(profile.w,
    profile.h) / 2;
  const L = profile.length;
  const out = [{ a: proj(0, 0, -R * 1.5), b: proj(L, 0, -R * 1.5),
    text: String(Math.round(L * 100) / 100), main: true }];
  const holes = (profile.holes || []).slice().sort((p, q) => p.pos - q.pos);
  holes.forEach((h, i) => {
    out.push({ a: proj(0, 0, R * (1.5 + 0.4 * i)),
      b: proj(h.pos, 0, R * (1.5 + 0.4 * i)),
      text: String(Math.round(h.pos * 100) / 100) });
  });
  return out;
}

export function bar3d(profile, kind, yaw, pitch) {
  const pts = section(profile, kind, 48);
  const L = profile.length;
  const cy = Math.cos((yaw || 0) * RAD);
  const sy = Math.sin((yaw || 0) * RAD);
  const cp = Math.cos((pitch === undefined ? 25 : pitch) * RAD);
  const sp = Math.sin((pitch === undefined ? 25 : pitch) * RAD);
  // x along the bar, (y, z) the section; turn about z by yaw, about the
  // screen x by pitch
  const proj = (x, y, z) => {
    const X = x * cy - y * sy;
    const Y = x * sy + y * cy;
    return [X, z * cp - Y * sp];
  };
  const ends = [0, 1].map((idx) => pts.map((q) => {
    const sh = endShift(profile.ends[idx], pts, q);
    const x = idx === 0 ? sh : L - sh;
    return proj(x, q[0], q[1]);
  }));
  const lines = [];
  const rim = (loop) => loop.concat([loop[0]]);
  lines.push({ cls: 'edge', pts: rim(ends[0]) });
  lines.push({ cls: 'edge', pts: rim(ends[1]) });
  const step = Math.max(1, Math.floor(pts.length / 16));
  for (let i = 0; i < pts.length; i += step) {
    const q = pts[i];
    const x0 = endShift(profile.ends[0], pts, q);
    const x1 = L - endShift(profile.ends[1], pts, q);
    lines.push({ cls: 'side', pts: [proj(x0, q[0], q[1]),
      proj(x1, q[0], q[1])] });
  }
  for (const h of profile.holes || []) {
    const a = (h.azimuth || 0) * RAD;
    for (const az of h.through ? [a, a + Math.PI] : [a]) {
      // the hole axis is radial: a circle on the wall in the plane normal
      // to it, flattened onto the section
      const dir = [Math.cos(az), Math.sin(az)];
      let q = pts[0];
      let bd = -Infinity;
      for (const p of pts) {
        const d = p[0] * dir[0] + p[1] * dir[1];
        if (d > bd) { bd = d; q = p; }
      }
      const tang = [-dir[1], dir[0]];
      const ring = [];
      if (h.shape === 'rect') {
        // a rectangle: d along the bar, b across (on the surface)
        const ax = h.d / 2;
        const bs = (h.b || h.d) / 2;
        for (const [u, v] of [[-ax, -bs], [ax, -bs], [ax, bs], [-ax, bs],
          [-ax, -bs]]) {
          ring.push(proj(h.pos + u, q[0] + tang[0] * v, q[1] + tang[1] * v));
        }
      } else {
        for (let i = 0; i <= 24; i++) {
          const t = 2 * Math.PI * i / 24;
          const r = h.d / 2;
          const x = h.pos + r * Math.cos(t);
          const off = r * Math.sin(t);
          ring.push(proj(x, q[0] + tang[0] * off, q[1] + tang[1] * off));
        }
      }
      lines.push({ cls: 'hole', pts: ring });
    }
  }
  return lines;
}
