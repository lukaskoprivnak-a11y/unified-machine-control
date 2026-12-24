// Unimo Studio CAM: how the torch and the axes move along the section of a
// profile (tube, rectangular tube, joker). No DOM, unit tested. It only
// computes: nothing is sent to the machine.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Frame of the section: u (across), v (up), the bar turns by phi (deg) about
// its axis; the torch stands above the axis (machine Y offset ty, height z
// above the axis). A point of the surface with the outward normal at angle
// theta (from +u) is under the torch when phi = 90 - theta.
//
// Two ways to burn a rectangular section:
//   'smooth': the torch follows the surface, a wall is burned by moving Y,
//     at a corner A turns while Y and Z go round the corner (a circle about
//     the centre of the corner), so the surface speed is the feed unless an
//     axis (A, A2, Y, Z) cannot keep up: the real speed is then lower;
//   'walls': the bar stands, a wall is burned from edge to edge (corners
//     included), the torch goes out and up, A turns by 90 deg, the torch
//     goes down and pierces again.
// A tube is always burned smoothly (A turns, nothing else moves).
const RAD = Math.PI / 180;

// time of a move of distance d with a speed limit v and acceleration a
export function moveTime(d, v, a) {
  d = Math.abs(d);
  if (d < 1e-9) return 0;
  if (!(v > 0) || !(a > 0)) return d / (v > 0 ? v : 1);
  if (d >= v * v / a) return d / v + v / a;
  return 2 * Math.sqrt(d / a);
}

// the limits of the axes from the set-up: Y, Z in mm/s and mm/s2, A in
// deg/s and deg/s2 (A2 turns together with A, the same limits). Z: the speed
// follows from the screw (pitch) and the motor speed.
export function axisLimits(o) {
  return {
    y: { v: o.yV, a: o.yA },
    z: { v: (o.zRpm / 60) * o.zPitch, a: o.zA },
    a: { v: o.aV, a: o.aA } };
}

function samplesOf(fn, n) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(fn(i / n));
  return out;
}

// a point of the surface -> [phi, ty, z] (bar turned so that it faces up)
function at(cu, cv, theta, rad) {
  const pu = cu + rad * Math.cos(theta * RAD);
  const pv = cv + rad * Math.sin(theta * RAD);
  const phi = 90 - theta;
  const c = Math.cos(phi * RAD);
  const s = Math.sin(phi * RAD);
  return [phi, pu * c - pv * s, pu * s + pv * c];
}

// a straight wall: from (u0, v0) to (u1, v1) with the normal angle theta
function wall(u0, v0, u1, v1, theta, n) {
  const phi = 90 - theta;
  const c = Math.cos(phi * RAD);
  const s = Math.sin(phi * RAD);
  return samplesOf((f) => {
    const pu = u0 + (u1 - u0) * f;
    const pv = v0 + (v1 - v0) * f;
    return [phi, pu * c - pv * s, pu * s + pv * c];
  }, n);
}

function arc(cu, cv, th0, th1, rad, n) {
  return samplesOf((f) => at(cu, cv, th0 + (th1 - th0) * f, rad), n);
}

const dist = (a, b) => Math.hypot(b[1] - a[1], b[2] - a[2]);

// length of a polyline of samples on the SURFACE (not in the machine frame):
// the part knows it
function part(kind, samples, len) {
  return { kind, samples, len };
}

// -> the parts of one cut around the section, in the order they are burned:
// [{kind: 'wall'|'corner'|'circle', len, samples: [[phi, ty, z]...]}]
// profile: record profile, kind: 'tube' | 'rect'
export function sectionParts(profile, kind, mode, o) {
  const rMin = Math.max(0, o.rMin === undefined ? 3 : o.rMin);
  if (kind === 'tube') {
    const R = profile.od / 2;
    const s = samplesOf((f) => [-360 * f, 0, R], 72);
    return [part('circle', s, 2 * Math.PI * R)];
  }
  const W = profile.w / 2;
  const H = profile.h / 2;
  const rc = Math.max(Math.min(profile.rOuter || 0, W, H), 0);
  const re = Math.min(Math.max(rc, rMin), Math.min(W, H));
  if (mode === 'walls') {
    // from the edge to the edge, corners included
    const top = wall(W, H, -W, H, 90, 8);
    const left = wall(-W, H, -W, -H, 180, 8);
    const bottom = wall(-W, -H, W, -H, 270, 8);
    const right = wall(W, -H, W, H, 360, 8);
    return [part('wall', top, 2 * W), part('wall', left, 2 * H),
      part('wall', bottom, 2 * W), part('wall', right, 2 * H)];
  }
  const a = W - re;
  const b = H - re;
  const q = re * Math.PI / 2;
  return [
    part('wall', wall(0, H, -a, H, 90, 4), a),
    part('corner', arc(-a, b, 90, 180, re, 16), q),
    part('wall', wall(-W, b, -W, -b, 180, 8), 2 * b),
    part('corner', arc(-a, -b, 180, 270, re, 16), q),
    part('wall', wall(-a, -H, a, -H, 270, 8), 2 * a),
    part('corner', arc(a, -b, 270, 360, re, 16), q),
    part('wall', wall(W, -b, W, b, 360, 8), 2 * b),
    part('corner', arc(a, b, 0, 90, re, 16), q),
    part('wall', wall(a, H, 0, H, 90, 4), a)];
}

// largest first and second derivative of the axes along a part, per mm of
// the surface: { a: deg/mm, y, z: mm/mm, a2, y2, z2: per mm2 }
function derivs(p) {
  const n = p.samples.length - 1;
  const ds = p.len / n;
  const d = { a: 0, y: 0, z: 0, a2: 0, y2: 0, z2: 0 };
  let prev = null;
  for (let i = 0; i < n; i++) {
    const s0 = p.samples[i];
    const s1 = p.samples[i + 1];
    const v = [(s1[0] - s0[0]) / ds, (s1[1] - s0[1]) / ds,
      (s1[2] - s0[2]) / ds];
    d.a = Math.max(d.a, Math.abs(v[0]));
    d.y = Math.max(d.y, Math.abs(v[1]));
    d.z = Math.max(d.z, Math.abs(v[2]));
    if (prev) {
      d.a2 = Math.max(d.a2, Math.abs(v[0] - prev[0]) / ds);
      d.y2 = Math.max(d.y2, Math.abs(v[1] - prev[1]) / ds);
      d.z2 = Math.max(d.z2, Math.abs(v[2] - prev[2]) / ds);
    }
    prev = v;
  }
  return d;
}

// the real speed (mm/s on the surface) of a part for the wanted feed v
// (mm/s): the slowest axis decides. -> { v, k, by }
export function partSpeed(p, v, lim) {
  const d = derivs(p);
  let k = 1;
  let by = '';
  const test = (key, kk) => {
    if (kk < k - 1e-9) { k = kk; by = key; }
  };
  if (d.a > 1e-9) test('A', lim.a.v / (v * d.a));
  if (d.y > 1e-9) test('Y', lim.y.v / (v * d.y));
  if (d.z > 1e-9) test('Z', lim.z.v / (v * d.z));
  // acceleration: going round with a speed v needs v^2 times the second
  // derivative; the turn of A must also be reached within its arc
  if (d.y2 > 1e-9) test('Y', Math.sqrt(lim.y.a / d.y2) / v);
  if (d.z2 > 1e-9) test('Z', Math.sqrt(lim.z.a / d.z2) / v);
  if (p.kind === 'corner') {
    const dphi = Math.abs(p.samples[p.samples.length - 1][0] - p.samples[0][0]);
    // reach the rate of turn within the angle: w^2 <= a * dphi
    const wMax = Math.sqrt(lim.a.a * dphi);
    if (d.a > 1e-9) test('A', wMax / (v * d.a));
  }
  return { v: v * k, k, by };
}

// The whole cut. feed in mm/s, slant = 1/cos of the angle of the cut plane
// (the cut is longer), o: the set-up (limits, mode, rMin, lift, pierce).
// -> { parts: [{kind, len, dur, k, v, by, samples}], minK, by, dur }
export function cutPlan(profile, kind, mode, o, feed, slant) {
  const lim = axisLimits(o);
  const sp = slant || 1;
  const m = kind === 'tube' ? 'smooth' : (mode === 'walls' ? 'walls'
    : 'smooth');
  const parts = sectionParts(profile, kind, m, o);
  let minK = 1;
  let by = '';
  let dur = 0;
  for (const p of parts) {
    if (m === 'walls') {
      // a wall: the torch moves along it in Y only (and in X with a slant)
      const r = partSpeed({ kind: 'wall', len: p.len,
        samples: p.samples.map((s, i) => [0, p.len * i
          / (p.samples.length - 1), 0]) }, feed, lim);
      p.v = r.v;
      p.k = r.k;
      p.by = r.by;
    } else {
      const r = partSpeed(p, feed, lim);
      p.v = r.v;
      p.k = r.k;
      p.by = r.by;
    }
    p.dur = (p.len * sp) / p.v;
    dur += p.dur;
    if (p.k < minK - 1e-9) { minK = p.k; by = p.by; }
  }
  const out = { parts, minK, by, dur, mode: m };
  if (m === 'walls') {
    // between the walls: out, up, A turns by 90 deg, down (A2 with it)
    const lift = Math.max(0, o.lift === undefined ? 25 : o.lift);
    const tLift = moveTime(lift, lim.z.v, lim.z.a);
    const tTurn = moveTime(90, lim.a.v, lim.a.a);
    out.turn = 2 * tLift + tTurn;
    out.turnLift = lift;
    out.dur = dur + (parts.length - 1) * (out.turn + (o.pierce || 0));
  }
  return out;
}
