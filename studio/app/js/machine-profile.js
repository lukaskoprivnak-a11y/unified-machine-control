// Unimo Studio: the profile of the machine (axes, table, stops, chuck, model)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// No DOM, unit tested. Everything that depends on the layout of a machine
// (the ranges, the side of the chuck, the table, the stops, the heights) is
// read from here and never from a picture. Millimetres and degrees; X, Y, Z
// are the machine coordinates, Z0 is the top of the plate (the grate is
// below it at table.grate).
//
//   { v: 1, name,
//     axes: { x, y, z: { kind: 'linear', dir: 1|-1, min, max, home,
//                         carries: 'torch'|'table' },
//             a: { kind: 'rotary', dir, home, pivot: {y, z} } | null },
//     table: { x, y, top: 0, grate: -3 },      work area from the corner X0 Y0
//     stops: { height, margin, items: [{ edge: 'y0'|'x0', pos }], sample },
//     chuck: { side: 'x0'|'x1', jawEnd, gantryReach } | null,
//     safeZ, plateThickness,
//     model: { nodes: { x, y, z, a } } | null,
//     view: { yaw, pitch } }

export const MP_VERSION = 1;
export const AXES = ['x', 'y', 'z', 'a'];
export const KNOWN_NODES = {
  x: ['os_x', 'osx', 'axis_x', 'x'],
  y: ['os_y', 'osy', 'axis_y', 'y'],
  z: ['os_z', 'osz', 'axis_z', 'z'],
  a: ['os_a', 'osa', 'axis_a', 'a'] };

const num = (v, d) => (Number.isFinite(Number(v)) && v !== null
  && v !== '' ? Number(v) : d);
const clone = (o) => JSON.parse(JSON.stringify(o));

// a generic gantry plasma table (an example, not any real machine)
export function defaultProfile() {
  return {
    v: MP_VERSION, name: 'Portálový stôl',
    axes: {
      x: { kind: 'linear', dir: 1, min: 0, max: 2500, home: 0,
        carries: 'torch' },
      y: { kind: 'linear', dir: 1, min: 0, max: 1250, home: 0,
        carries: 'torch' },
      z: { kind: 'linear', dir: 1, min: -10, max: 150, home: 140,
        carries: 'torch' },
      a: { kind: 'rotary', dir: 1, home: 0, pivot: { y: 625, z: 130 } } },
    table: { x: 2500, y: 1250, top: 0, grate: -3 },
    stops: { height: 2, margin: 20, sample: true,
      items: [{ edge: 'y0', pos: 600 }, { edge: 'y0', pos: 1800 },
        { edge: 'x0', pos: 400 }] },
    chuck: { side: 'x1', jawEnd: 2650, gantryReach: 0 },
    safeZ: 5, plateThickness: 3,
    model: null, view: { yaw: -35, pitch: 28 } };
}

function normAxis(a, d) {
  const o = Object.assign({}, d, a || {});
  o.kind = d.kind;
  o.dir = Number(o.dir) < 0 ? -1 : 1;
  o.home = num(o.home, d.home);
  if (d.kind === 'linear') {
    o.min = num(o.min, d.min);
    o.max = num(o.max, d.max);
    o.carries = o.carries === 'table' ? 'table' : 'torch';
  } else {
    o.pivot = { y: num((o.pivot || {}).y, d.pivot.y),
      z: num((o.pivot || {}).z, d.pivot.z) };
  }
  return o;
}

// a profile of any origin (also an old or damaged one) -> a whole one
export function normalize(p) {
  const d = defaultProfile();
  const s = p && typeof p === 'object' ? p : {};
  const out = clone(d);
  out.name = String(s.name || d.name).slice(0, 80);
  const ax = s.axes || {};
  for (const k of ['x', 'y', 'z']) out.axes[k] = normAxis(ax[k], d.axes[k]);
  // a machine without the rotary axis: a === null (explicit)
  out.axes.a = ax.a === null ? null : normAxis(ax.a, d.axes.a);
  const t = s.table || {};
  out.table = { x: num(t.x, d.table.x), y: num(t.y, d.table.y),
    top: num(t.top, 0), grate: num(t.grate, d.table.grate) };
  const st = s.stops || {};
  const items = Array.isArray(st.items) ? st.items : d.stops.items;
  out.stops = { height: num(st.height, d.stops.height),
    margin: num(st.margin, d.stops.margin),
    sample: st.sample === undefined ? false : !!st.sample,
    items: items.map((i) => ({ edge: i.edge === 'x0' ? 'x0' : 'y0',
      pos: num(i.pos, 0) })) };
  out.chuck = s.chuck === null ? null : (() => {
    const c = s.chuck || d.chuck;
    return { side: c.side === 'x0' ? 'x0' : 'x1',
      jawEnd: num(c.jawEnd, d.chuck.jawEnd),
      gantryReach: num(c.gantryReach, 0) };
  })();
  if (!out.axes.a) out.chuck = out.chuck && s.chuck ? out.chuck : null;
  out.safeZ = num(s.safeZ, d.safeZ);
  out.plateThickness = num(s.plateThickness, d.plateThickness);
  const m = s.model;
  out.model = m && m.nodes ? { nodes: {
    x: String(m.nodes.x || ''), y: String(m.nodes.y || ''),
    z: String(m.nodes.z || ''), a: String(m.nodes.a || '') } } : null;
  const v = s.view || {};
  out.view = { yaw: num(v.yaw, d.view.yaw), pitch: num(v.pitch,
    d.view.pitch) };
  return out;
}

// -> [{ key, args }]: what cannot work (the i18n keys are mp_e_*)
export function validate(p) {
  const e = [];
  const add = (key, args) => e.push({ key, args: args || {} });
  for (const k of ['x', 'y', 'z']) {
    const a = p.axes[k];
    if (!(a.max > a.min)) add('mp_e_range', { axis: k.toUpperCase() });
    if (a.home < a.min - 1e-9 || a.home > a.max + 1e-9) {
      add('mp_e_home', { axis: k.toUpperCase() });
    }
  }
  if (!(p.table.x > 0) || !(p.table.y > 0)) add('mp_e_table');
  if (p.chuck && !p.axes.a) add('mp_e_chuck_noa');
  if (p.axes.a) {
    const g = p.axes.a.pivot;
    if (g.z < p.table.grate) add('mp_e_pivot');
  }
  if (p.stops.margin < 0 || p.stops.height <= 0) add('mp_e_stops');
  return e;
}

// ---- the layout of the machine ------------------------------------------
export const hasA = (p) => !!p.axes.a;
export const chuckSide = (p) => (p.chuck ? p.chuck.side : null);

// the side where the rest of a bar sticks out of the table ('left' when
// the chuck is beyond X0); the simulation of a bar uses it
export const barSide = (p) => (p.chuck && p.chuck.side === 'x0' ? 'left'
  : 'right');

// the range of the torch in X, Y, Z: [lo, hi] (from the profile only)
export function range(p, k) {
  const a = p.axes[k];
  return [a.min, a.max];
}

// the work area of the plate: X0..table.x, Y0..table.y
export function plateArea(p) {
  return { x0: 0, y0: 0, x1: p.table.x, y1: p.table.y };
}

// the least X of the torch when the chuck is beyond X0: the jaws end plus
// the reach of the carriage plus nothing (the gap is a setting of the core)
export function chuckXLimit(p, gap) {
  if (!p.chuck) return null;
  const g = gap === undefined ? 25 : gap;
  if (p.chuck.side === 'x0') return p.chuck.jawEnd + g + p.chuck.gantryReach;
  return p.chuck.jawEnd - g - p.chuck.gantryReach;
}

// the stops as rectangles standing on the plate: 20 mm wide, `height` over
// the plate; pos is the X (edge y0) or the Y (edge x0) of the centre
export function stopBoxes(p, w) {
  const sw = w || 20;
  return p.stops.items.map((s, i) => (s.edge === 'y0'
    ? { i, edge: 'y0', x0: s.pos - sw / 2, x1: s.pos + sw / 2,
      y0: -sw, y1: 0 }
    : { i, edge: 'x0', x0: -sw, x1: 0, y0: s.pos - sw / 2,
      y1: s.pos + sw / 2 }));
}

// the commands that put the geometry of the profile into the core (a
// rotary axis A must exist); the administrator confirms them in Studio
export function coreGeometry(p) {
  if (!p.axes.a) return [];
  const g = p.axes.a.pivot;
  const grate = p.table.grate;
  const parts = [];
  parts.push('Y=' + g.y);
  parts.push('HEIGHT=' + (g.z - grate));
  parts.push('TABLE_Z=' + grate);
  parts.push('TABLE_X=' + p.table.x);
  parts.push('TABLE_Y=' + p.table.y);
  const x0 = !!(p.chuck && p.chuck.side === 'x0');
  parts.push('CHUCK_SIDE=' + (x0 ? 1 : 0));
  // a chuck beyond X0 has no heights in the profile: the core would use
  // the parts of an older geometry, so its check is left to Studio (the
  // window from chuckXLimit), as in the simulated machine
  if (x0) parts.push('KEEPOUT=0');
  return ['CNC_AXIS_GEOMETRY AXIS=a ' + parts.join(' ')];
}

// ---- the model: which node moves with which axis ------------------------
// names of the nodes of a model -> the nodes of the axes (the known names
// are found by themselves, the rest stays empty for the user)
export function guessNodes(names) {
  const out = { x: '', y: '', z: '', a: '' };
  const low = names.map((n) => String(n).toLowerCase());
  for (const k of AXES) {
    const i = low.findIndex((n) => KNOWN_NODES[k].includes(n));
    if (i >= 0) out[k] = names[i];
  }
  return out;
}

// ---- file: export and import -------------------------------------------
export function exportJson(p) {
  return JSON.stringify({ unimo: 'machine-profile', profile: p }, null, 2);
}

// the file of this program or the file "stroj_plazma.json" of a machine
// described by its maker/owner (see fromOwnerJson); -> { profile, note }
export function importJson(text) {
  let j;
  try { j = JSON.parse(text); } catch (e) {
    throw new Error('mp_e_json');
  }
  if (j && j.unimo === 'machine-profile' && j.profile) {
    return { profile: normalize(j.profile), note: 'own' };
  }
  if (j && j.osi && (j.plech || j.nazov)) {
    return { profile: fromOwnerJson(j), note: 'owner' };
  }
  throw new Error('mp_e_format');
}

// the description of a machine in Slovak keys (nazov, osi, plech,
// sklucovadlo, dorazy_plechu, domov, model.uzly) -> a profile
export function fromOwnerJson(j) {
  const d = defaultProfile();
  const p = clone(d);
  p.name = String(j.nazov || d.name).slice(0, 80);
  const osi = j.osi || {};
  const home = j.domov || {};
  const lin = (k, K) => {
    const o = osi[K] || {};
    const r = o.zelany_rozsah || o.fyzicky_rozsah_v_modeli_stroja
      || [d.axes[k].min, d.axes[k].max];
    const sm = o.smer_kladny || [];
    const parts = (o.hybe_dielmi || []).map((s) => String(s).toLowerCase());
    return { kind: 'linear',
      dir: (sm[0] || sm[1] || sm[2]) < 0 ? -1 : 1,
      min: num(r[0], d.axes[k].min), max: num(r[1], d.axes[k].max),
      home: num(home[K], num(o.domov, d.axes[k].home)),
      carries: parts.some((s) => /st[oô]l|plech/.test(s)) ? 'table'
        : 'torch' };
  };
  p.axes.x = lin('x', 'X');
  p.axes.y = lin('y', 'Y');
  p.axes.z = lin('z', 'Z');
  if (osi.A) {
    const pt = osi.A.bod_na_osi || [0, d.axes.a.pivot.y, d.axes.a.pivot.z];
    p.axes.a = { kind: 'rotary', dir: 1, home: num(home.A, 0),
      pivot: { y: num(pt[1], d.axes.a.pivot.y),
        z: num(pt[2], d.axes.a.pivot.z) } };
  } else {
    p.axes.a = null;
  }
  const pl = j.plech || {};
  p.table = { x: num((pl.X || [])[1], d.table.x),
    y: num((pl.Y || [])[1], d.table.y), top: 0,
    grate: num(j.rost_vrch_Z, num((pl.Z || [])[0], d.table.grate)) };
  p.plateThickness = Math.abs(p.table.grate - 0) || d.plateThickness;
  const dz = j.dorazy_plechu || {};
  const hasPos = Array.isArray(dz.presne_polohy) && dz.presne_polohy.length;
  const items = [];
  for (let i = 0; i < num(dz.na_hrane_Y0, 2); i++) items.push({ edge: 'y0',
    pos: 0 });
  for (let i = 0; i < num(dz.na_hrane_X0, 1); i++) items.push({ edge: 'x0',
    pos: 0 });
  // the exact places are not known yet: samples, to be set by the user
  const sy = items.filter((i) => i.edge === 'y0');
  sy.forEach((s, i) => { s.pos = Math.round(p.table.x * (i + 1)
    / (sy.length + 1)); });
  items.filter((i) => i.edge === 'x0').forEach((s, i, a) => {
    s.pos = Math.round(p.table.y * (i + 1) / (a.length + 1) / 2);
  });
  p.stops = { height: num(dz.vyska_nad_plechom_3mm, 2), margin: 20,
    sample: !hasPos, items };
  const sk = j.sklucovadlo;
  if (osi.A && sk) {
    const left = /X0|v[lľ]avo/i.test(String(sk.strana || ''));
    p.chuck = { side: left ? 'x0' : 'x1',
      jawEnd: num(sk.celuste_konciace_na_X, left ? 0 : p.table.x),
      gantryReach: 0 };
  } else {
    p.chuck = null;
  }
  const m = j.pozor ? /Z\s*(\d+(?:[.,]\d+)?)/.exec(String(j.pozor)) : null;
  p.safeZ = m ? num(m[1].replace(',', '.'), d.safeZ) : d.safeZ;
  const nodes = (j.model && j.model.uzly) || {};
  p.model = { nodes: { x: String(nodes.X || ''), y: String(nodes.Y || ''),
    z: String(nodes.Z || ''), a: String(nodes.A || '') } };
  return normalize(p);
}
