// Test fixture: a generic plasma table in the shape of the layout that
// Studio draws, and its machine.cfg as the core publishes it (status of
// [table], [chuck], [plate_stop N]). Not a real machine.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

export function fixtureProfile() {
  return {
    name: 'Test',
    axes: {
      x: { kind: 'linear', dir: 1, min: 0, max: 2500, home: 0,
        carries: 'torch' },
      y: { kind: 'linear', dir: 1, min: 0, max: 1250, home: 0,
        carries: 'torch' },
      z: { kind: 'linear', dir: 1, min: -10, max: 150, home: 140,
        carries: 'torch' },
      a: { kind: 'rotary', dir: 1, home: 0, pivot: { y: 625, z: 130 } } },
    table: { x: 2500, y: 1250, top: 0, grate: -3 },
    stops: { height: 2, margin: 20,
      items: [{ edge: 'y0', pos: 600 }, { edge: 'y0', pos: 1800 },
        { edge: 'x0', pos: 400 }] },
    chuck: { side: 'x1', jawEnd: 2650, gantryReach: 0 },
    safeZ: 5, plateThickness: 3, model: null };
}

// -> { machine, nodes } for fakeApi (opt.machine) and the database
export function machineOpt(p) {
  const t = p.table;
  const m = { table: { size_x: t.x, size_y: t.y, grate_z: t.grate,
    plate_thickness: p.plateThickness || 3, safe_z: p.safeZ || 5,
    stop_height: p.stops.height, stop_margin: p.stops.margin,
    x_moves: p.axes.x.carries, y_moves: p.axes.y.carries },
  stops: p.stops.items.map((i) => ({ edge: i.edge, position: i.pos })) };
  if (p.axes.a && p.chuck) {
    const left = p.chuck.side === 'x0';
    m.chuck = { side: left ? 'left' : 'right', axis_y: p.axes.a.pivot.y,
      axis_z: p.axes.a.pivot.z, jaw_end: p.chuck.jawEnd, max_radius: 85,
      work_min_x: left ? p.chuck.jawEnd + 25 : 0,
      work_max_x: left ? t.x : p.chuck.jawEnd - 25, collision_check: false };
  } else {
    m.axisA = false;
  }
  return { machine: m, nodes: p.model ? p.model.nodes : null };
}
