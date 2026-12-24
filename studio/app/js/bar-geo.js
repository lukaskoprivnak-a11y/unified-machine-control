// Unimo Studio CAM: where the pieces of a cutting plan lie on the bar and
// their 3D mesh. No DOM, unit tested.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Scene axes: X along the bar (0 = the free end), Y sideways, Z up. A piece
// is modelled in the frame of cam-bar.js (x = 0 the tip of the longest side
// of its low end); `flip` turns it end for end (a half turn about the
// axis across the bar and across the slanted end), so that a slanted end
// faces the cut it was made at.
import { section, endShift } from './cam-bar.js';

const RAD = Math.PI / 180;

// where a piece lies: { tok, id (part), label, x0, len, flip, from, to,
// pair: 'A' | 'B' | '' }. Positions from the cuts of the bar.
export function piecesOf(bar, recs, opts) {
  const byId = new Map(recs.map((r) => [r.id, r]));
  const out = [];
  const cuts = bar.cuts;
  for (let i = 0; i < cuts.length; i++) {
    const c = cuts[i];
    if (!c.tok) continue;
    const rec = byId.get(c.part);
    if (!rec) continue;
    const pr = rec.profile;
    const L = pr.length;
    const e0 = (pr.ends[0].angle || 0) > 0;
    const e1 = (pr.ends[1].angle || 0) > 0;
    const one = e0 !== e1;
    const lowSlant = one && e0;
    const prev = cuts[i - 1];
    let x0;
    let flip = false;
    let pair = '';
    if (c.shared) {            // A of a pair: its slanted end is the cut
      x0 = prev.to;
      flip = lowSlant;
      pair = 'A';
    } else if (c.turn === 180 && prev && prev.shared) {   // B of the pair
      const w = pr.lengthShort ? L - pr.lengthShort : 0;
      x0 = prev.from - w + (prev.width);
      flip = !lowSlant;
      pair = 'B';
    } else {
      x0 = prev.to;
      flip = one && lowSlant;
    }
    out.push({ tok: c.tok, id: c.part, label: c.label, x0, len: L,
      flip, pair, rec, cut: c.no, from: x0, to: x0 + L });
  }
  void opts;
  return out;
}

// the point of a piece frame in the scene (sc: cross-section scale, used to
// make a thin tube readable)
function mover(piece, sc) {
  const pr = piece.rec.profile;
  const L = pr.length;
  let wx = 1;
  let wy = 0;
  if (piece.flip) {
    const se = (pr.ends[0].angle || 0) > 0 ? pr.ends[0] : pr.ends[1];
    const a = (se.azimuth || 0) * RAD;
    wx = Math.cos(a);
    wy = Math.sin(a);
  }
  return (x, y, z) => {
    if (!piece.flip) return [piece.x0 + x, y * sc, z * sc];
    const k = y * wx + z * wy;
    return [piece.x0 + L - x, (y - 2 * k * wx) * sc, (z - 2 * k * wy) * sc];
  };
}

function innerProfile(rec) {
  const p = rec.profile;
  const w = p.wall || 0;
  if (rec.kind === 'tube') return Object.assign({}, p, { od: p.od - 2 * w });
  return Object.assign({}, p, { w: p.w - 2 * w, h: p.h - 2 * w,
    rOuter: Math.max(0, (p.rOuter || 0) - w) });
}

// the mesh of a piece: quads of the wall, the rim rings of the ends, hole
// rings. n: points around the section (fewer = faster)
export function pieceMesh(piece, sc, n) {
  const rec = piece.rec;
  const pr = rec.profile;
  const L = pr.length;
  const mv = mover(piece, sc || 1);
  const pts = section(pr, rec.kind, n || 36);
  const inn = section(innerProfile(rec), rec.kind, n || 36);
  const quads = [];
  const m = pts.length;
  const xs = (q, idx) => (idx === 0 ? endShift(pr.ends[0], pts, q)
    : L - endShift(pr.ends[1], pts, q));
  for (let i = 0; i < m; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % m];
    quads.push([mv(xs(a, 0), a[0], a[1]), mv(xs(a, 1), a[0], a[1]),
      mv(xs(b, 1), b[0], b[1]), mv(xs(b, 0), b[0], b[1])]);
  }
  const rim = (idx) => ({
    outer: pts.map((q) => mv(xs(q, idx), q[0], q[1])),
    inner: inn.map((q) => mv(xs(q, idx), q[0], q[1])) });
  const holes = [];
  for (const h of pr.holes || []) {
    const a0 = (h.azimuth || 0) * RAD;
    for (const az of h.through ? [a0, a0 + Math.PI] : [a0]) {
      const dir = [Math.cos(az), Math.sin(az)];
      let q = pts[0];
      let qi = 0;
      let bd = -Infinity;
      pts.forEach((p, k) => {
        const d = p[0] * dir[0] + p[1] * dir[1];
        if (d > bd) { bd = d; q = p; qi = k; }
      });
      const tg = [-dir[1], dir[0]];
      const ring = [];
      for (let i = 0; i < 20; i++) {
        const t = 2 * Math.PI * i / 20;
        const r = h.d / 2;
        const off = r * Math.sin(t);
        ring.push(mv(h.pos + r * Math.cos(t), q[0] + tg[0] * off,
          q[1] + tg[1] * off));
      }
      holes.push({ ring, qi });
    }
  }
  return { quads, rims: [rim(0), rim(1)], holes };
}

// a plain piece of the bar (start scrap, remainder, chuck): square ends
export function plainMesh(profile, kind, x0, x1, sc, n) {
  const rec = { kind, profile: Object.assign({}, profile, { length: x1 - x0,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [] }) };
  return pieceMesh({ rec, x0, flip: false }, sc, n);
}

// the table of tolerances of a hole etc. is not needed here; the size of
// the section across (for scaling): the larger side
export function across(rec) {
  const p = rec.profile;
  return rec.kind === 'tube' ? p.od : Math.max(p.w, p.h);
}
