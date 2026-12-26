// Unimo Studio: the layout of the machine (axes, table, stops, chuck)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// No DOM, unit tested. The ONE source of every dimension of the machine is
// machine.cfg: the core reads [table], [plate_stop N] and [chuck] and
// publishes them as the objects `table`, `plate_stop N` and `chuck`; this
// module only turns that status into the layout that the views use. Nothing
// here is a number of any machine: without [table] there is no layout
// (fromStatus -> null), without [chuck] no bar, nothing about profiles.
// Millimetres and degrees; X, Y, Z are the machine coordinates, Z0 is the
// top of the plate (the grate is below it at table.grate).
//
//   { name,
//     axes: { x, y, z: { kind: 'linear', dir: 1, min, max, home,
//                         carries: 'torch'|'table' },
//             a: { kind: 'rotary', dir, home, pivot: {y, z} } | null },
//     table: { x, y, top: 0, grate },       work area from the corner X0 Y0
//     stops: { height, margin, items: [{ edge: 'y0'|'x0', pos }] },
//     chuck: { side: 'x0'|'x1', jawEnd, gantryReach, workMin, workMax,
//              maxRadius, check } | null,
//     safeZ, plateThickness,
//     model: { nodes: { x, y, z, a } } | null }
// and the section and key of machine.cfg of every value: sources(p).

export const AXES = ['x', 'y', 'z', 'a'];
export const KNOWN_NODES = {
  x: ['os_x', 'osx', 'axis_x', 'x'],
  y: ['os_y', 'osy', 'axis_y', 'y'],
  z: ['os_z', 'osz', 'axis_z', 'z'],
  a: ['os_a', 'osa', 'axis_a', 'a'] };

const num = (v, d) => (Number.isFinite(Number(v)) && v !== null
  && v !== '' ? Number(v) : d);

// the default turn of the view (not a dimension of a machine)
export const DEFAULT_VIEW = { yaw: -35, pitch: 28 };

// the status of the core (printer.objects: table, chuck, plate_stop N,
// toolhead, cnc_axis a) -> the layout, or null when machine.cfg has no
// [table] (a machine without a plate table: nothing about plates)
export function fromStatus(st, nodes) {
  const t = st && st.table;
  if (!t || !(t.size_x > 0) || !(t.size_y > 0)) return null;
  const th = st.toolhead || {};
  const lo = th.axis_minimum || [];
  const hi = th.axis_maximum || [];
  const lin = (k, i, moves) => ({ kind: 'linear', dir: 1,
    min: num(lo[i], 0), max: num(hi[i], 0), home: num(lo[i], 0),
    carries: moves === 'table' ? 'table' : 'torch' });
  const a = Object.keys(st).find((k) => /^cnc_axis /.test(k)
    && st[k].role === 'rotary_a');
  const c = st.chuck && Object.keys(st.chuck).length ? st.chuck : null;
  const g = a ? (st[a].geometry || {}) : {};
  const p = {
    name: '',
    axes: { x: lin('x', 0, t.x_moves), y: lin('y', 1, t.y_moves),
      z: lin('z', 2, 'torch'), a: null },
    table: { x: num(t.size_x, 0), y: num(t.size_y, 0), top: 0,
      grate: num(t.grate_z, 0) },
    stops: { height: num(t.stop_height, 2), margin: num(t.stop_margin, 20),
      items: [] },
    chuck: null, safeZ: num(t.safe_z, 5),
    plateThickness: num(t.plate_thickness, 3), model: null };
  const names = Object.keys(st).filter((k) => /^plate_stop /.test(k))
    .sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
  for (const k of names) {
    const s = st[k];
    if (s && (s.edge === 'x0' || s.edge === 'y0')) {
      p.stops.items.push({ edge: s.edge, pos: num(s.position, 0),
        name: k.slice(11) });
    }
  }
  if (a && c) {
    // a measured value of the bar axis counts at once (until it is saved)
    const y = Number.isFinite(g.axis_y) ? g.axis_y : c.axis_y;
    const z = Number.isFinite(g.axis_height)
      ? g.axis_height + num(g.table_z, p.table.grate) : c.axis_z;
    p.axes.a = { kind: 'rotary', dir: 1, home: 0, pivot: { y: num(y, 0),
      z: num(z, 0) } };
    p.chuck = { side: c.side === 'left' ? 'x0' : 'x1',
      jawEnd: num(c.jaw_end, 0), gantryReach: 0,
      workMin: num(c.work_min_x, 0), workMax: num(c.work_max_x, p.table.x),
      maxRadius: num(c.max_radius, 0), check: !!c.collision_check,
      gap: num(c.keepout_gap, 25) };
  }
  if (nodes) {
    p.model = { nodes: { x: String(nodes.x || ''), y: String(nodes.y || ''),
      z: String(nodes.z || ''), a: String(nodes.a || '') } };
  }
  return p;
}

// a layout of any origin -> a whole one (drawing needs every field)
export function normalize(p) {
  const s = p && typeof p === 'object' ? p : {};
  const ax = s.axes || {};
  const lin = (a) => Object.assign({ kind: 'linear', dir: 1, min: 0,
    max: 0, home: 0, carries: 'torch' }, a || {});
  const t = s.table || {};
  const st = s.stops || {};
  return Object.assign({}, s, {
    name: String(s.name || ''),
    axes: { x: lin(ax.x), y: lin(ax.y), z: lin(ax.z), a: ax.a || null },
    table: { x: num(t.x, 0), y: num(t.y, 0), top: 0, grate: num(t.grate, 0) },
    stops: { height: num(st.height, 2), margin: num(st.margin, 20),
      items: Array.isArray(st.items) ? st.items : [] },
    chuck: s.chuck || null, safeZ: num(s.safeZ, 5),
    plateThickness: num(s.plateThickness, 3),
    model: s.model || null });
}

// where in machine.cfg every value stands: [{ value, section, key }]
export function sources(p) {
  if (!p) return [];
  const out = [];
  const add = (label, value, section, key) => out.push({ label, value,
    section, key });
  add('table.x', p.table.x, 'table', 'size_x');
  add('table.y', p.table.y, 'table', 'size_y');
  add('table.grate', p.table.grate, 'table', 'grate_z');
  add('plateThickness', p.plateThickness, 'table', 'plate_thickness');
  add('safeZ', p.safeZ, 'table', 'safe_z');
  add('stops.height', p.stops.height, 'table', 'stop_height');
  add('stops.margin', p.stops.margin, 'table', 'stop_margin');
  p.stops.items.forEach((s, i) => {
    const n = s.name || String(i + 1);
    add('stop.' + n + '.edge', s.edge, 'plate_stop ' + n, 'edge');
    add('stop.' + n + '.pos', s.pos, 'plate_stop ' + n, 'position');
  });
  if (p.chuck) {
    add('chuck.side', p.chuck.side === 'x0' ? 'left' : 'right', 'chuck',
      'side');
    add('chuck.y', p.axes.a.pivot.y, 'chuck', 'axis_y');
    add('chuck.z', p.axes.a.pivot.z, 'chuck', 'axis_z');
    add('chuck.jawEnd', p.chuck.jawEnd, 'chuck', 'jaw_end');
    add('chuck.maxRadius', p.chuck.maxRadius, 'chuck', 'max_radius');
    add('chuck.workMin', p.chuck.workMin, 'chuck', 'work_min_x');
    add('chuck.workMax', p.chuck.workMax, 'chuck', 'work_max_x');
    add('chuck.check', p.chuck.check ? 'True' : 'False', 'chuck',
      'collision_check');
  }
  return out;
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
  const g = gap === undefined ? (p.chuck.gap || 0) : gap;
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

