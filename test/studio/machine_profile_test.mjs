// Unit test: the layout of the machine comes from machine.cfg (the status of
// [table], [chuck], [plate_stop N]) and from nowhere else
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as mp from '../../studio/app/js/machine-profile.js';

const status = (over) => Object.assign({
  toolhead: { axis_minimum: [0, 0, -20, 0], axis_maximum: [2540, 1290, 275, 0] },
  table: { size_x: 2500, size_y: 1250, grate_z: -3, plate_thickness: 3,
    safe_z: 5, stop_height: 2, stop_margin: 20, x_moves: 'torch',
    y_moves: 'torch' },
  'plate_stop 1': { name: '1', edge: 'y0', position: 833 },
  'plate_stop 2': { name: '2', edge: 'y0', position: 1666 },
  'plate_stop 10': { name: '10', edge: 'x0', position: 400 },
  chuck: { side: 'left', axis_y: 650, axis_z: 127, jaw_end: -112,
    max_radius: 85, work_min_x: 0, work_max_x: 2540,
    collision_check: false, keepout_gap: 25 },
  'cnc_axis a': { role: 'rotary_a', geometry: {} } }, over);

test('every value comes from the status of machine.cfg', () => {
  const p = mp.fromStatus(status());
  assert.equal(p.table.x, 2500);
  assert.equal(p.table.y, 1250);
  assert.equal(p.table.grate, -3);
  assert.equal(p.safeZ, 5);
  assert.equal(p.plateThickness, 3);
  assert.equal(p.stops.height, 2);
  assert.equal(p.stops.margin, 20);
  assert.deepEqual(p.stops.items.map((s) => [s.edge, s.pos]),
    [['y0', 833], ['y0', 1666], ['x0', 400]], 'natural order of names');
  assert.equal(p.chuck.side, 'x0');
  assert.equal(p.chuck.jawEnd, -112);
  assert.equal(p.chuck.workMin, 0);
  assert.equal(p.chuck.workMax, 2540);
  assert.equal(p.axes.a.pivot.y, 650);
  assert.equal(p.axes.a.pivot.z, 127);
  assert.equal(p.axes.x.max, 2540);
  assert.equal(p.axes.z.min, -20);
});

test('another config gives another machine (size, axis, side)', () => {
  const p = mp.fromStatus(status({
    table: { size_x: 3333, size_y: 1777, grate_z: -4, safe_z: 9,
      plate_thickness: 5, stop_height: 3, stop_margin: 30,
      x_moves: 'torch', y_moves: 'table' },
    chuck: { side: 'right', axis_y: 411, axis_z: 99, jaw_end: 3400,
      max_radius: 60, work_min_x: 5, work_max_x: 3300,
      collision_check: true, keepout_gap: 30 } }));
  assert.equal(p.table.x, 3333);
  assert.equal(p.table.y, 1777);
  assert.equal(p.axes.y.carries, 'table');
  assert.equal(p.chuck.side, 'x1');
  assert.equal(p.axes.a.pivot.y, 411);
  assert.equal(p.chuck.workMax, 3300);
  assert.equal(mp.barSide(p), 'right');
  assert.equal(mp.chuckXLimit(p), 3400 - 30);
});

test('a measured axis counts at once (until it is saved)', () => {
  const p = mp.fromStatus(status({ 'cnc_axis a': { role: 'rotary_a',
    geometry: { axis_y: 655.5, axis_height: 130, table_z: -3 } } }));
  assert.equal(p.axes.a.pivot.y, 655.5);
  assert.equal(p.axes.a.pivot.z, 127);
});

test('no [table]: no layout; no [chuck]: no bar, nothing of profiles', () => {
  const s = status();
  delete s.table;
  assert.equal(mp.fromStatus(s), null);
  const t = status();
  delete t.chuck;
  const p = mp.fromStatus(t);
  assert.equal(p.chuck, null);
  assert.equal(p.axes.a, null);
  assert.equal(mp.fromStatus(null), null);
});

test('where every value stands in machine.cfg', () => {
  const src = mp.sources(mp.fromStatus(status()));
  const at = (label) => src.find((s) => s.label === label);
  assert.deepEqual([at('table.x').section, at('table.x').key],
    ['table', 'size_x']);
  assert.deepEqual([at('chuck.y').section, at('chuck.y').key],
    ['chuck', 'axis_y']);
  assert.deepEqual([at('stop.10.pos').section, at('stop.10.pos').key],
    ['plate_stop 10', 'position']);
  assert.equal(at('chuck.side').value, 'left');
});

test('guessNodes finds the usual names', () => {
  assert.deepEqual(mp.guessNodes(['Body', 'os_X', 'os_Y', 'os_Z', 'os_A']),
    { x: 'os_X', y: 'os_Y', z: 'os_Z', a: 'os_A' });
  assert.deepEqual(mp.guessNodes(['p', 'q']), { x: '', y: '', z: '', a: '' });
});

test('the stops stand on the plate, 20 wide', () => {
  const p = mp.fromStatus(status());
  const b = mp.stopBoxes(p);
  assert.deepEqual(b[0], { i: 0, edge: 'y0', x0: 823, x1: 843, y0: -20,
    y1: 0 });
  assert.deepEqual(b[2], { i: 2, edge: 'x0', x0: -20, x1: 0, y0: 390,
    y1: 410 });
});

// A guard: the dimensions of a machine must not be written in the program
// of Studio. A number of a machine (a table size, a chuck position, the
// reach of a gantry) in a place that draws or checks must come from the
// layout; this finds the usual ones.
test('no dimension of a machine is written in Studio', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..',
    'studio', 'app', 'js');
  const bad = [];
  const words = /(?:table|chuck|jaw|gantry|plate)\w*\s*[:=]\s*(2500|1250|2650|2540|2700|1300)\b/i;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.js') || f.startsWith('i18n')) continue;
    const lines = readFileSync(join(dir, f), 'utf8').split('\n');
    lines.forEach((l, i) => {
      if (words.test(l) && !/^\s*(\/\/|\*)/.test(l)) bad.push(f + ':'
        + (i + 1) + ' ' + l.trim());
    });
  }
  assert.deepEqual(bad, []);
});
