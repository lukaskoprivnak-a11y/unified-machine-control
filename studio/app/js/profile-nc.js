// Unimo Studio CAM: the program of a profile cut (tube, joker) as NC text.
// X, Y, Z and A move at once, the speed is the speed on the SURFACE of the
// bar; the torch is always vertical and cuts at the top of the bar.
// No DOM, unit tested against the analytic computation.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Axes (see docs/design/vedenie-horaka-rychlosti.md):
//  - X along the bar, Y sideways, Z up (height of the torch above the
//    table), A the turn of the bar (degrees, A2 follows it in the Core).
//  - a sample is { x, y, z, a, ds }: the position of the torch tip when the
//    cut point is on top (z is the height of the surface above the axis of
//    the bar) and ds the length on the surface from the previous sample.
// Program lines (Core extended commands, KEY=VALUE):
//  CNC_PATH X= Y= Z= A= S= F=   one piece of the path, S = surface length
// A line "; UNIMO-PROFILE {json}" is the header: type, dimensions, stages.
const RAD = Math.PI / 180;

export const PROGRAM_TYPE = 'profile';
export const STEP = 0.2;            // the longest piece of a path (mm)
export const LEAD_IN = 4;           // run-in on the waste (3 - 5 mm)
export const OVERLAP = 3;           // the overlap of the start (mm)

// coordinates of a path line: 5 decimals, so that a tiny move of X is not
// rounded away (a move of A alone is not kinematic: the speed falls to zero
// at its ends, the path would stop at every piece)
const f5 = (v) => (Math.round(v * 1e5) / 1e5).toFixed(5)
  .replace(/\.?0+$/, '').replace(/^-0$/, '0') || '0';
const f3 = (v) => (Math.round(v * 1000) / 1000).toFixed(3)
  .replace(/\.?0+$/, '').replace(/^-0$/, '0') || '0';

// ---- tube: a square cut, a slanted cut, a hole ---------------------------
// All cuts are lists of samples. x0: the cut plane at the tip of the
// longest side of the piece (the point of the plane that is nearest to the
// waste; the plane recedes from it by up to D tan towards the piece),
// waste: +1 / -1 = on which side along X the waste lies, kerf: the width
// of the cut (the torch goes kerf/2 to the waste side). The cut starts at
// the SHORT side of the piece (theta = 0, azimuth a0) and reaches the
// longest tip at theta = 180 deg.

// a cut round a tube: the angle theta (deg, 0 .. 360 + overlap) goes with
// the surface length R dtheta sqrt(1 + (dx/(R dtheta))^2). tan = 0: square.
export function tubeCut(o) {
  const R = o.od / 2;
  const tan = o.tan || 0;
  const waste = o.waste || 1;
  const kerf = o.kerf || 0;
  const cosT = 1 / Math.sqrt(1 + tan * tan);
  const half = waste * kerf / cosT / 2;
  const lead = o.leadIn === undefined ? LEAD_IN : o.leadIn;
  const over = (o.overlap === undefined ? OVERLAP : o.overlap) / R / RAD;
  const dir = o.dir === -1 ? -1 : 1;           // the sense of the turn of A
  const step = o.step || STEP;
  const a0 = o.a0 || 0;
  // a saddle: shiftFn(psi) = how far the end at the section angle psi is
  // behind the longest point; the point of the section on top is at
  // psi = psi0 + dir * th
  const xAt = o.shiftFn ? (th) => o.x0 + waste * kerf / 2
    - waste * o.shiftFn((o.psi0 || 0) + dir * th)
    : (th) => o.x0 + half - waste * R * tan * (1 + Math.cos(th * RAD));
  const pt = (th, x) => ({ x: x === undefined ? xAt(th) : x, y: 0, z: R,
    a: a0 - dir * th, ds: 0 });
  const out = [];
  // the run-in on the waste: pierce there, go to the start of the cut
  const start = pt(0);
  const pierce = pt(0, start.x + waste * lead);
  pierce.pierce = true;
  out.push(pierce);
  out.push(Object.assign({}, start, { ds: lead }));
  // the circle: pieces no longer than `step` on the surface
  const total = 360 + over;
  let th = 0;
  let prev = start;
  while (th < total - 1e-9) {
    // a square cut moves A alone: one long move (a move of A alone has no
    // speed at its ends, so it must not be cut into pieces); the run-out of
    // the overlap moves X and is cut
    let t1 = th + Math.min(step / R / RAD, total - th);
    if (!tan && !o.shiftFn && th < 360 - 1e-9) t1 = 360;
    const p = pt(t1);
    // the run-out of the overlap leaves the line on the waste side
    if (t1 > 360) {
      const f = (t1 - 360) / over;
      p.x += waste * Math.min(1, kerf || 1) * f;
    }
    p.ds = Math.hypot(R * (t1 - th) * RAD, p.x - prev.x);
    out.push(p);
    prev = p;
    th = t1;
  }
  return out;
}

// a hole in the top wall of a tube: the centre is turned up, the torch
// goes round the circle of the radius r - kerf/2: X = Xc + r cos(phi),
// A = A0 + r sin(phi) / R. The pierce is inside the hole (lead-in line).
export function tubeHole(o) {
  const R = o.od / 2;
  const r = o.d / 2 - (o.kerf || 0) / 2;
  const dir = o.dir === -1 ? -1 : 1;
  const lead = Math.min(o.leadIn === undefined ? LEAD_IN : o.leadIn,
    0.4 * r);
  const step = o.step || STEP;
  const over = Math.min(OVERLAP / r, 0.5);
  const total = 2 * Math.PI + over;
  const n = Math.max(8, Math.ceil(total * r / step));
  const a0 = o.a0 || 0;
  const pt = (phi) => ({ x: o.xc + r * Math.cos(phi),
    y: 0, z: R, a: a0 - dir * (r * Math.sin(phi) / R) / RAD, ds: 0 });
  const out = [];
  // lead-in: from the inside of the hole to the point of the circle at
  // phi = -90 deg is tangent to it
  const p0 = pt(-Math.PI / 2);
  const pierce = Object.assign({}, p0, { x: p0.x, pierce: true });
  const inward = (p, f) => Object.assign({}, p, {
    a: p.a + dir * f * (lead / R / RAD) });
  const ip = inward(pierce, 1);
  ip.pierce = true;
  out.push(ip);
  out.push(Object.assign({}, p0, { ds: lead }));
  let prev = p0;
  for (let i = 1; i <= n; i++) {
    const phi = -Math.PI / 2 + total * i / n;
    const p = pt(phi);
    p.ds = Math.hypot(p.x - prev.x, (p.a - prev.a) * RAD * R);
    out.push(p);
    prev = p;
  }
  return out;
}

// a closed rectangle (half sizes ax along the bar, bs across) as points
// [u, v] from the middle of the first side, then a little beyond the start
// (the overlap); the pieces are no longer than `step`
function rectLoop(ax, bs, step, over) {
  const c = [[0, -bs], [ax, -bs], [ax, bs], [-ax, bs], [-ax, -bs], [0, -bs]];
  const pts = [c[0]];
  for (let i = 1; i < c.length; i++) {
    const [x0, y0] = c[i - 1];
    const [x1, y1] = c[i];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= n; k++) {
      pts.push([x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n]);
    }
  }
  // the overlap runs on along the first side
  const m = Math.max(1, Math.ceil(over / step));
  for (let k = 1; k <= m; k++) pts.push([Math.min(ax, over * k / m), -bs]);
  return pts;
}

// a rectangular (or square) hole in the top wall of a tube: the centre is
// turned up; the torch goes round the rectangle d (along the bar) by b
// (round the tube, measured on the surface), kerf/2 inside the edge.
export function tubeRectHole(o) {
  const R = o.od / 2;
  const ax = o.d / 2 - (o.kerf || 0) / 2;
  const bs = o.b / 2 - (o.kerf || 0) / 2;
  const dir = o.dir === -1 ? -1 : 1;
  const lead = Math.min(o.leadIn === undefined ? LEAD_IN : o.leadIn,
    0.4 * bs);
  const a0 = o.a0 || 0;
  const pt = (u, v) => ({ x: o.xc + u, y: 0, z: R,
    a: a0 - dir * (v / R) / RAD, ds: 0 });
  const loop = rectLoop(ax, bs, o.step || STEP, Math.min(OVERLAP, ax));
  const out = [];
  const p0 = pt(loop[0][0], loop[0][1]);
  const pierce = pt(loop[0][0], loop[0][1] + lead);
  pierce.pierce = true;
  out.push(pierce);
  out.push(Object.assign({}, p0, { ds: lead }));
  let prev = p0;
  for (let i = 1; i < loop.length; i++) {
    const p = pt(loop[i][0], loop[i][1]);
    p.ds = Math.hypot(p.x - prev.x, (p.a - prev.a) * RAD * R);
    out.push(p);
    prev = p;
  }
  return out;
}

// a rectangular hole in a flat wall (rectangular tube): the wall faces up
// (A = o.a), the torch goes round d (X) by b (Y)
export function rectRectHole(o) {
  const ax = o.d / 2 - (o.kerf || 0) / 2;
  const bs = o.b / 2 - (o.kerf || 0) / 2;
  const lead = Math.min(o.leadIn === undefined ? LEAD_IN : o.leadIn,
    0.4 * bs);
  const pt = (u, v) => ({ x: o.xc + u, y: v, z: o.dist, a: o.a, ds: 0 });
  const loop = rectLoop(ax, bs, o.step || STEP, Math.min(OVERLAP, ax));
  const out = [];
  const p0 = pt(loop[0][0], loop[0][1]);
  const pierce = pt(loop[0][0], loop[0][1] + lead);
  pierce.pierce = true;
  out.push(pierce);
  out.push(Object.assign({}, p0, { ds: lead }));
  let prev = p0;
  for (let i = 1; i < loop.length; i++) {
    const p = pt(loop[i][0], loop[i][1]);
    p.ds = Math.hypot(p.x - prev.x, p.y - prev.y);
    out.push(p);
    prev = p;
  }
  return out;
}

// ---- joker (rectangular tube) -----------------------------------------------
// The section in the frame of the bar: a rounded rectangle w x h, the
// normal angle theta of a point (0 = +u side). Turned by A = 90 - theta
// the point is on top: y = u cos(A) - v sin(A), z = u sin(A) + v cos(A).
function surf(u, v, a) {
  const c = Math.cos(a * RAD);
  const s = Math.sin(a * RAD);
  return { y: u * c - v * s, z: u * s + v * c };
}

// a straight wall from (u0, v0) to (u1, v1), the bar stands at the angle a
function wallSamples(u0, v0, u1, v1, a, step) {
  const len = Math.hypot(u1 - u0, v1 - v0);
  const n = Math.max(1, Math.ceil(len / step));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const q = surf(u0 + (u1 - u0) * f, v0 + (v1 - v0) * f, a);
    out.push({ u: u0 + (u1 - u0) * f, v: v0 + (v1 - v0) * f, y: q.y,
      z: q.z, a, ds: i ? len / n : 0 });
  }
  return out;
}

// a corner of the radius re round (cu, cv), the normal turns th0 -> th1:
// A = 90 - theta, the torch stays above the point (Y, Z follow)
function cornerSamples(cu, cv, re, th0, th1, step) {
  const len = re * Math.abs(th1 - th0) * RAD;
  // a sharp corner (no radius): the bar turns while the torch stays over
  // the corner, which goes round the axis on a circle - pieces of 2 deg,
  // the speed is that of the torch over that circle
  const sharp = re < 0.05;
  const n = sharp ? Math.max(1, Math.ceil(Math.abs(th1 - th0) / 2))
    : Math.max(1, Math.ceil(len / step));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const th = th0 + (th1 - th0) * i / n;
    const a = 90 - th;
    const u = cu + re * Math.cos(th * RAD);
    const v = cv + re * Math.sin(th * RAD);
    const q = surf(u, v, a);
    const prev = out[i - 1];
    const ds = !i ? 0 : sharp ? Math.hypot(q.y - prev.y, q.z - prev.z)
      : len / n;
    out.push({ u, v, y: q.y, z: q.z, a, ds });
  }
  return out;
}

// how far the torch must go up when the bar turns by 90 degrees at the
// angle a (all the points of the section are checked): -> mm above the
// height of the wall that was burned
export function turnRise(w, h, ro, a0, margin, span) {
  const W = w / 2;
  const H = h / 2;
  const r = Math.min(ro || 0, W, H);
  const all = [];
  [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([qu, qv], i) => {
    for (let t = 0; t <= 90; t += 5) {
      const th = (i * 90 + t) * RAD;
      all.push([qu * (W - r) + r * Math.cos(th),
        qv * (H - r) + r * Math.sin(th)]);
    }
  });
  const top = (a) => Math.max(...all.map(([u, v]) => surf(u, v, a).z));
  let best = 0;
  for (let t = 0; t <= (span || 90); t++) {
    best = Math.max(best, top(a0 - t));
  }
  return Math.max(0, best - top(a0))
    + (margin === undefined ? 5 : margin);
}

// a hole in a flat wall (rectangular tube): the wall faces up (A = o.a),
// the torch goes round a circle of the radius r - kerf/2 in X and Y, Z is
// the distance of the wall from the axis. The pierce is inside the hole.
export function rectHole(o) {
  const r = o.d / 2 - (o.kerf || 0) / 2;
  const lead = Math.min(o.leadIn === undefined ? LEAD_IN : o.leadIn,
    0.4 * r);
  const step = o.step || STEP;
  const over = Math.min(OVERLAP / r, 0.5);
  const total = 2 * Math.PI + over;
  const n = Math.max(8, Math.ceil(total * r / step));
  const pt = (phi) => ({ x: o.xc + r * Math.cos(phi), y: r * Math.sin(phi),
    z: o.dist, a: o.a, ds: 0 });
  const out = [];
  const p0 = pt(-Math.PI / 2);
  const pierce = Object.assign({}, p0, { y: p0.y + lead, pierce: true });
  out.push(pierce);
  out.push(Object.assign({}, p0, { ds: lead }));
  let prev = p0;
  for (let i = 1; i <= n; i++) {
    const p = pt(-Math.PI / 2 + total * i / n);
    p.ds = Math.hypot(p.x - prev.x, p.y - prev.y);
    out.push(p);
    prev = p;
  }
  return out;
}

// the cuts round a joker. mode 'walls': four cuts (the bar stands, the
// wall is burned from edge to edge, the torch goes off and up, A turns by
// 90 deg), 'smooth': one cut, corners burned while A turns (Y, Z, A at
// once). o: {w, h, ro, x0, waste, kerf, tan, mode, rMin, step, leadIn}
// -> [{samples, label, lift}]
export function rectCuts(o) {
  const W = o.w / 2;
  const H = o.h / 2;
  const ro = Math.min(o.ro || 0, W, H);
  const step = o.step || STEP;
  const waste = o.waste || 1;
  const tan = o.tan || 0;
  const cosT = 1 / Math.sqrt(1 + tan * tan);
  const half = waste * (o.kerf || 0) / cosT / 2;
  const lead = o.leadIn === undefined ? LEAD_IN : o.leadIn;
  // the plane recedes from the tip of the longest side towards the piece
  const xOf = (u, v) => o.x0 + half - waste * tan * ((o.shiftAt
    ? o.shiftAt(u, v) : 0));
  const aOff = o.aOff || 0;           // the section frame -> the axis A
  const fin = (sm) => sm.map((p) => ({ x: xOf(p.u, p.v), y: p.y, z: p.z,
    a: p.a + aOff, ds: p.ds, u: p.u, v: p.v }));
  const mode = o.mode === 'smooth' ? 'smooth' : 'walls';
  const wallDs = (sm, f) => {
    // the slanted cut is longer on the surface: ds from the real motion
    for (let i = 1; i < f.length; i++) {
      f[i].ds = Math.hypot(sm[i].ds, f[i].x - f[i - 1].x);
    }
    return f;
  };
  const mk = (sm) => wallDs(sm, fin(sm));
  const runIn = (cut) => {
    const first = cut[0];
    const pierce = Object.assign({}, first, { x: first.x + waste * lead,
      ds: 0, pierce: true });
    cut[0].ds = lead;
    return [pierce].concat(cut);
  };
  if (mode === 'walls') {
    const walls = [
      [W, H, -W, H, 0],             // top
      [-W, H, -W, -H, -90],         // left
      [-W, -H, W, -H, -180],        // bottom
      [W, -H, W, H, -270]];         // right
    // u, v are the section coordinates; the bar is turned by a so that
    // the wall faces up (a = 0: top wall, u from W to -W)
    return walls.map(([u0, v0, u1, v1, a], i) => {
      const sm = wallSamples(u0, v0, u1, v1, a, step);
      const cut = runIn(mk(sm));
      return { samples: cut, label: 'wall ' + (i + 1),
        lift: turnRise(o.w, o.h, ro, a, o.margin, 180) };
    });
  }
  // smooth: top (second half last) ... one closed cut
  const a = W - ro;
  const b = H - ro;
  const parts = [
    wallSamples(0, H, -a, H, 0, step),
    cornerSamples(-a, b, ro, 90, 180, step),
    wallSamples(-W, b, -W, -b, -90, step),
    cornerSamples(-a, -b, ro, 180, 270, step),
    wallSamples(-a, -H, a, -H, -180, step),
    cornerSamples(a, -b, ro, 270, 360, step),
    wallSamples(W, -b, W, b, -270, step),
    cornerSamples(a, b, ro, 360, 450, step),
    wallSamples(a, H, 0, H, -360, step)];
  return [{ samples: runIn(mk([].concat(...parts.map((p, i) => {
    return i ? p.slice(1) : p; })))), label: 'smooth',
    lift: turnRise(o.w, o.h, ro, 0, o.margin, 180) }];
}

// ---- text of the program -----------------------------------------------------
// ops: [{ op: 'cut', samples, feed (mm/min), label } | { op: 'stage', ...}]
// -> NC text. Heights: z of a sample + axisH + cutHeight; the torch lifts
// to `safe` between the cuts.
export function toProgram(ops, o) {
  const out = [];
  const head = Object.assign({ type: PROGRAM_TYPE }, o.head || {});
  const dry = !!o.dry;
  if (dry) head.dry = true;
  const rapid = o.rapid || 12000;
  const lim = o.limits || null;
  out.push('; UNIMO-PROFILE ' + JSON.stringify(head));
  out.push('G21 G90 G17 G94');
  // the radius of the bar: the torch guard of the core uses it (turning
  // only above the highest point of the bar); the same value as before
  // keeps the height that was found by a touch
  if (o.radius) out.push('CNC_AXIS_PROFILE AXIS=a RADIUS=' + f3(o.radius));
  out.push('CNC_AXIS_PATH AXIS=a ON=1');
  if (lim) {
    out.push('CNC_PATH_LIMITS YV=' + f3(lim.yV) + ' YA=' + f3(lim.yA)
      + ' ZV=' + f3(lim.zV) + ' ZA=' + f3(lim.zA) + ' AV=' + f3(lim.aV)
      + ' AA=' + f3(lim.aA));
  }
  // MACHINE coordinates: Z = table_z + the height of the axis + the surface
  // + the cutting height, Y = the Y of the axis + the lateral position
  const zAxis = o.axisH + (o.tableZ || 0);
  const yAxis = o.yAxis || 0;
  const h = (s) => f5(s.z + zAxis + o.height);
  const move = (s, z, f, ds) => 'CNC_PATH X=' + f5(s.x) + ' Y=' + f5(s.y
    + yAxis)
    + ' Z=' + z + ' A=' + f5(s.a) + (ds ? ' S=' + f5(ds) : '')
    + ' F=' + f3(f);
  for (const op of ops) {
    if (op.op === 'piece') {
      // a piece is separated: the work log counts it (not in a dry run)
      if (!dry) out.push('; piece: ' + String(op.name).replace(/[\r\n]/g,
        ' '));
      continue;
    }
    if (op.op !== 'cut') continue;
    const s = op.samples;
    // up above the highest point of the turn (computed from the profile)
    const up = f3(s[0].z + zAxis + (op.lift || o.lift || 0) + o.height);
    if (op.ci !== undefined) out.push('; plan: ' + op.ci);
    out.push('; cut: ' + (op.label || ''));
    if (!dry) out.push('M5');
    out.push('CNC_PATH Z=' + up + ' F=' + f3(rapid));
    out.push(move(s[0], up, rapid));
    out.push('CNC_PATH Z=' + h(s[0]) + ' F=' + f3(rapid));
    if (!dry) out.push('M3');
    for (let i = 1; i < s.length; i++) {
      out.push(move(s[i], h(s[i]), op.feed, s[i].ds));
    }
    if (!dry) out.push('M5');
    out.push('CNC_PATH Z=' + up + ' F=' + f3(rapid));
  }
  out.push('CNC_AXIS_PATH AXIS=a ON=0');
  out.push('M30');
  return out.join('\n') + '\n';
}

// ---- reading the program back (tests, the display) --------------------------
export function parseProgram(text) {
  const lines = String(text).split('\n');
  let head = null;
  const path = [];
  for (const l of lines) {
    if (l.startsWith('; UNIMO-PROFILE ')) {
      head = JSON.parse(l.slice('; UNIMO-PROFILE '.length));
    } else if (l.startsWith('CNC_PATH ')) {
      const m = {};
      for (const kv of l.slice(9).split(' ')) {
        const [k, v] = kv.split('=');
        m[k.toLowerCase()] = Number(v);
      }
      path.push(m);
    }
  }
  return { head, path };
}
