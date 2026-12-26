// Unit test: the profile of the machine (defaults, normalising, the layouts
// of other machines, export and import, the file of an owner)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as mp from '../../studio/app/js/machine-profile.js';

// an invented machine in the format of an owner's description: a chuck on
// the left, a moving table (Y), no limit of the A axis
const OWNER = { nazov: 'Skúšobný stôl 1500x800', jednotky: 'mm, stupne',
  domov: { X: 0, Y: 0, Z: 190, A: 0 },
  osi: {
    X: { typ: 'posuvná', smer_kladny: [1, 0, 0], domov: 0,
      zelany_rozsah: [0, 1500], hybe_dielmi: ['Horák'], uzol_glb: 'os_X' },
    Y: { typ: 'posuvná', smer_kladny: [0, 1, 0], domov: 0,
      zelany_rozsah: [0, 800], hybe_dielmi: ['Stôl'], uzol_glb: 'os_Y' },
    Z: { typ: 'posuvná', smer_kladny: [0, 0, 1], domov: 190,
      zelany_rozsah: [-10, 200], hybe_dielmi: ['Horák'], uzol_glb: 'os_Z' },
    A: { typ: 'rotačná', zelany_rozsah: null, bod_na_osi: [0, 400, 90],
      uzol_glb: 'os_A' } },
  plech: { X: [0, 1500], Y: [0, 800], Z: [-4, 0] }, rost_vrch_Z: -4,
  pozor: 'Mimo plechu držať horák aspoň na Z 8.',
  dorazy_plechu: { roh: [0, 0], na_hrane_Y0: 2, na_hrane_X0: 1,
    vyska_nad_plechom_3mm: 2, presne_polohy: null },
  sklucovadlo: { strana: 'X0, vľavo', celuste_konciace_na_X: -90 },
  model: { glb: 'x.glb', uzly: { X: 'os_X', Y: 'os_Y', Z: 'os_Z',
    A: 'os_A' } } };

test('default profile is whole and valid', () => {
  const p = mp.defaultProfile();
  assert.deepEqual(mp.validate(p), []);
  assert.equal(mp.hasA(p), true);
  assert.deepEqual(mp.normalize(p), p);
});

test('normalize repairs damaged data and keeps a machine without A', () => {
  const p = mp.normalize({ axes: { x: { max: 'abc', dir: -5 },
    a: null }, table: { x: '1800' }, stops: { items: [{ edge: 'q',
    pos: 'x' }] } });
  assert.equal(p.axes.x.dir, -1);
  assert.equal(p.axes.x.max, 2500);
  assert.equal(p.axes.a, null);
  assert.equal(p.table.x, 1800);
  assert.equal(p.stops.items[0].edge, 'y0');
  assert.equal(p.chuck, null, 'no chuck without the axis A');
  assert.equal(mp.normalize(null).name, mp.defaultProfile().name);
});

test('validate finds impossible values', () => {
  const p = mp.defaultProfile();
  p.axes.x.max = -5;
  p.axes.z.home = 999;
  p.table.y = 0;
  const keys = mp.validate(p).map((e) => e.key);
  assert.ok(keys.includes('mp_e_range'));
  assert.ok(keys.includes('mp_e_home'));
  assert.ok(keys.includes('mp_e_table'));
});

test('owner file: the layout is read from it, not assumed', () => {
  const { profile: p, note } = mp.importJson(JSON.stringify(OWNER));
  assert.equal(note, 'owner');
  assert.equal(p.name, 'Skúšobný stôl 1500x800');
  assert.deepEqual(mp.range(p, 'x'), [0, 1500]);
  assert.deepEqual(mp.range(p, 'z'), [-10, 200]);
  assert.equal(p.axes.z.home, 190);
  assert.equal(p.axes.y.carries, 'table');
  assert.equal(p.axes.x.carries, 'torch');
  assert.deepEqual(p.axes.a.pivot, { y: 400, z: 90 });
  assert.equal(p.table.grate, -4);
  assert.equal(p.chuck.side, 'x0');
  assert.equal(p.chuck.jawEnd, -90);
  assert.equal(mp.barSide(p), 'left');
  assert.equal(p.safeZ, 8);
  assert.equal(p.stops.items.filter((s) => s.edge === 'y0').length, 2);
  assert.equal(p.stops.items.filter((s) => s.edge === 'x0').length, 1);
  assert.equal(p.stops.sample, true, 'the places are samples until set');
  assert.deepEqual(p.model.nodes, { x: 'os_X', y: 'os_Y', z: 'os_Z',
    a: 'os_A' });
  assert.deepEqual(mp.validate(p), []);
});

test('a machine without A has no chuck and no core geometry', () => {
  const o = JSON.parse(JSON.stringify(OWNER));
  delete o.osi.A;
  const { profile: p } = mp.importJson(JSON.stringify(o));
  assert.equal(p.axes.a, null);
  assert.equal(p.chuck, null);
  assert.deepEqual(mp.coreGeometry(p), []);
  assert.equal(mp.barSide(p), 'right');
});

test('core geometry: chuck side, table and the axis from the profile', () => {
  const { profile: p } = mp.importJson(JSON.stringify(OWNER));
  const [cmd] = mp.coreGeometry(p);
  assert.match(cmd, /^CNC_AXIS_GEOMETRY AXIS=a /);
  assert.match(cmd, /Y=400 /);
  assert.match(cmd, /HEIGHT=94 /);       // 90 above the grate at -4
  assert.match(cmd, /TABLE_Z=-4 /);
  assert.match(cmd, /CHUCK_SIDE=1 KEEPOUT=0$/);
  const q = mp.defaultProfile();
  assert.match(mp.coreGeometry(q)[0], /CHUCK_SIDE=0$/);
});

test('export and import round trip', () => {
  const p = mp.defaultProfile();
  p.name = 'Druhý';
  p.chuck.side = 'x0';
  p.axes.y.carries = 'table';
  const r = mp.importJson(mp.exportJson(mp.normalize(p)));
  assert.equal(r.note, 'own');
  assert.deepEqual(r.profile, mp.normalize(p));
  assert.throws(() => mp.importJson('nonsense'), /mp_e_json/);
  assert.throws(() => mp.importJson('{"a":1}'), /mp_e_format/);
});

test('guessNodes finds the known names by themselves', () => {
  assert.deepEqual(mp.guessNodes(['Rám', 'os_X', 'OS_Y', 'os_z', 'os_A',
    'Horák']), { x: 'os_X', y: 'OS_Y', z: 'os_z', a: 'os_A' });
  assert.deepEqual(mp.guessNodes(['Body']), { x: '', y: '', z: '', a: '' });
});

test('chuck limit and stop boxes follow the profile', () => {
  const { profile: p } = mp.importJson(JSON.stringify(OWNER));
  assert.equal(mp.chuckXLimit(p, 25), -65);
  p.chuck.side = 'x1';
  p.chuck.jawEnd = 1700;
  assert.equal(mp.chuckXLimit(p, 25), 1675);
  const b = mp.stopBoxes(p, 20);
  assert.equal(b.length, 3);
  assert.equal(b[0].y1, 0);
  assert.equal(b[2].x1, 0);
});
