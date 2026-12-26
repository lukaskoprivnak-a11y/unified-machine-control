// Unimo Studio: a simple machine drawn from the dimensions of its profile
// (used when no model is uploaded or WebGL does not work). No DOM.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Items for scene3d.js (machine coordinates, mm): the grate under the plate,
// the rails, the beam of the gantry with the carriage and the torch (they
// follow the positions of the axes), the chuck on the side the profile says.
// A machine whose table moves (Y carries the table) shifts the grate and the
// plate with Y instead of the carriage.

// the six faces of a box [x0, x1, y0, y1, z0, z1]
export function boxItems(b, fill, stroke, extra) {
  const [x0, x1, y0, y1, z0, z1] = b;
  const f = [
    [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]],
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
    [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]],
    [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]],
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]];
  return f.map((poly) => Object.assign({ poly, fill, stroke: stroke
    || 'rgba(0,0,0,0.35)', w: 0.5 }, extra || {}));
}

// a chuck: an octagonal drum along X from x0 to x1, radius r, axis at (y, z)
export function drumItems(x0, x1, y, z, r, fill, turn) {
  const n = 12;
  const ring = (x) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + (turn || 0) * Math.PI / 180;
    return [x, y + r * Math.cos(a), z + r * Math.sin(a)];
  });
  const A = ring(x0);
  const B = ring(x1);
  const out = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    out.push({ poly: [A[i], A[j], B[j], B[i]], fill, stroke:
      'rgba(0,0,0,0.3)', w: 0.5 });
  }
  out.push({ poly: B, fill, stroke: 'rgba(0,0,0,0.4)', w: 0.5 });
  out.push({ poly: A, fill, stroke: 'rgba(0,0,0,0.4)', w: 0.5 });
  return out;
}

// pos: { x, y, z, a } the axes now
export function simpleMachine(p, pos) {
  const items = [];
  const T = p.table;
  const tableMoves = p.axes.y.carries === 'table';
  // a moving table shifts the grate, the plate and the stops with Y; the
  // coordinate of the torch against the table is the same, so the gantry
  // stays at its place and the table goes the other way
  const ty = tableMoves ? pos.y - p.axes.y.home : 0;
  const gy = tableMoves ? 0 : pos.y;
  const g0 = T.grate;
  items.push(...boxItems([-30, T.x + 30, -30 - ty, T.y + 30 - ty, g0 - 60,
    g0], '#3a3f48', null, { bias: 2 }));
  // rails along X on both sides
  const rail = (y) => boxItems([-60, T.x + 60, y - 12, y + 12, g0 - 60,
    g0 + 30], '#2b3038');
  items.push(...rail(-60 - ty), ...rail(T.y + 60 - ty));
  // the beam of the gantry across Y at the X of the torch, its carriage
  // and the torch
  const gx = pos.x;
  const zTop = p.axes.z.max + 60;
  items.push(...boxItems([gx - 40, gx + 40, -80 - 0, T.y + 80, zTop - 90,
    zTop], '#d98a2b'));
  items.push(...boxItems([gx - 45, gx + 45, -80, -50, g0 - 20, zTop],
    '#c47a22'));
  items.push(...boxItems([gx - 45, gx + 45, T.y + 50, T.y + 80, g0 - 20,
    zTop], '#c47a22'));
  items.push(...boxItems([gx - 55, gx + 55, gy - 55, gy + 55, pos.z + 70,
    zTop - 90], '#e0b33a'));
  items.push(...boxItems([gx - 6, gx + 6, gy - 6, gy + 6, pos.z,
    pos.z + 70], '#d94a3a', null, { bias: 4 }));
  // the chuck on its side
  if (p.chuck && p.axes.a) {
    const piv = p.axes.a.pivot;
    const left = p.chuck.side === 'x0';
    const je = p.chuck.jawEnd;
    const r = 110;
    const x0 = left ? je - 150 : je;
    const x1 = left ? je : je + 150;
    items.push(...drumItems(x0, x1, piv.y, piv.z, r, '#6b4b4b', pos.a));
    items.push(...boxItems([left ? x0 - 70 : x1, left ? x0 : x1 + 70,
      piv.y - 90, piv.y + 90, g0 - 60, piv.z - r], '#4a4f58'));
  }
  return items;
}
