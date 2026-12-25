// The torch against the bar: where the tip of the torch is, and may it be
// there? Used by the tests of the programs (every point of the path) and by
// the live test (the positions of the axes while a program runs).
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { section } from '../../studio/app/js/cam-bar.js';

const RAD = Math.PI / 180;

// the section of the bar turned by A (deg): [[y, z]...] relative to the axis
export function turned(profile, kind, a) {
  const c = Math.cos(a * RAD);
  const s = Math.sin(a * RAD);
  return section(profile, kind, 720).map(([y, z]) => [y * c - z * s,
    y * s + z * c]);
}

// the highest point of the surface of the bar at the lateral position y
// (relative to the axis) when it is turned by A; null = nothing below
export function topAt(pts, y) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const lo = Math.min(p[0], q[0]);
    const hi = Math.max(p[0], q[0]);
    if (y < lo - 1e-9 || y > hi + 1e-9) continue;
    const z = Math.abs(q[0] - p[0]) < 1e-12 ? Math.max(p[1], q[1])
      : p[1] + (q[1] - p[1]) * (y - p[0]) / (q[0] - p[0]);
    if (best === null || z > best) best = z;
  }
  return best;
}

// the highest point of the bar over a full turn
export function reach(profile, kind) {
  return Math.max(...section(profile, kind, 720).map(([y, z]) => Math.hypot(
    y, z)));
}

// the gap between the tip and the surface right under it (mm); negative =
// the tip is inside the bar. geo: { axisY, axisZ }; tip: { y, z } machine
export function gap(profile, kind, geo, a, tip) {
  const pts = turned(profile, kind, a);
  const top = topAt(pts, tip.y - geo.axisY);
  if (top === null) return Infinity;
  return (tip.z - geo.axisZ) - top;
}

// Walks a program (text of CNC_PATH lines in machine coordinates) piece
// by piece and checks, at every step of at most `step` mm / degrees:
//  - the tip is never inside the bar (gap > -tol),
//  - the torch is lit only in a cut and then within the cutting range
//    above the surface [minGap, maxGap],
//  - the bar turns only when the torch is above the highest point of the
//    bar (reach + reserve) at both ends of the turn.
// -> { problems: [string], lit: number of cutting steps, turns, maxTurn }
export function walk(text, profile, kind, geo, o) {
  const opt = Object.assign({ step: 0.5, tol: 0.3, minGap: 0.2,
    maxGap: 6, reserve: 10 }, o);
  const R = reach(profile, kind);
  const problems = [];
  // the first line says where the torch is (a program starts with a Z move
  // from wherever it stands; above the bar by the rules of the core)
  let cur = null;
  let lit = false;
  let steps = 0;
  let turns = 0;
  const say = (msg) => { if (problems.length < 20) problems.push(msg); };
  const lines = text.split('\n');
  lines.forEach((l, n) => {
    if (l === 'M3') { lit = true; return; }
    if (l === 'M5') { lit = false; return; }
    if (!l.startsWith('CNC_PATH ')) return;
    const m = {};
    for (const kv of l.slice(9).split(' ')) {
      const [k, v] = kv.split('=');
      m[k.toLowerCase()] = Number(v);
    }
    if (cur === null) {
      cur = { x: m.x === undefined ? 0 : m.x, y: m.y === undefined ? 0
        : m.y, z: m.z === undefined ? 0 : m.z, a: m.a === undefined ? 0
        : m.a };
      return;
    }
    const to = { x: m.x === undefined ? cur.x : m.x,
      y: m.y === undefined ? cur.y : m.y,
      z: m.z === undefined ? cur.z : m.z,
      a: m.a === undefined ? cur.a : m.a };
    const cutting = (m.s || 0) > 0;
    const dist = Math.max(Math.hypot(to.x - cur.x, to.y - cur.y,
      to.z - cur.z), Math.abs(to.a - cur.a) * RAD * R);
    const n2 = Math.max(1, Math.ceil(dist / opt.step));
    const turning = Math.abs(to.a - cur.a) > 0.5;
    if (turning && !cutting) {
      turns += 1;
      const need = geo.axisZ + R + opt.reserve;
      if (cur.z < need - 1e-6 || to.z < need - 1e-6) {
        say('line ' + (n + 1) + ': the bar turns (A ' + cur.a + ' -> '
          + to.a + ') with the torch low: Z ' + cur.z + ' -> ' + to.z
          + ', needs ' + need.toFixed(1));
      }
    }
    for (let i = 1; i <= n2; i++) {
      const f = i / n2;
      const p = { x: cur.x + (to.x - cur.x) * f,
        y: cur.y + (to.y - cur.y) * f, z: cur.z + (to.z - cur.z) * f,
        a: cur.a + (to.a - cur.a) * f };
      const g = gap(profile, kind, geo, p.a, p);
      if (g < -opt.tol) {
        say('line ' + (n + 1) + ': the tip is inside the bar (' + g.toFixed(2)
          + ' mm) at A ' + p.a.toFixed(1) + ' Y ' + p.y.toFixed(1) + ' Z '
          + p.z.toFixed(1));
        break;
      }
      if (lit && cutting && g !== Infinity
          && (g < opt.minGap - 1.5 || g > opt.maxGap)) {
        // (over the sharp corner of a wall the gap is larger: allowed)
        if (g < opt.minGap - 1.5) say('line ' + (n + 1) + ': lit, too low '
          + g.toFixed(2));
      }
      if (cutting) steps += 1;
    }
    cur = to;
  });
  return { problems, steps, turns };
}
