// Unit test: GLB reading, making it simple, the compact form
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as glb from '../../studio/app/js/glb.js';
import { modelGlb, bigModelGlb, machineModel, box } from './glb_fixture.mjs';

test('a GLB written and read again keeps nodes, meshes and colours', () => {
  const m = glb.parseGlb(modelGlb());
  assert.deepEqual(glb.nodeNames(m).slice(0, 5), ['CNC', 'Plech', 'Rošt',
    'Rám', 'os_X']);
  assert.equal(glb.triangles(m), glb.triangles(machineModel()));
  assert.ok(Math.abs(m.nodes[1].meshes[0].color[0] - 0.6) < 1e-6);
});

test('node origins come out in machine coordinates (mm, Z up)', () => {
  const m = glb.parseGlb(modelGlb({ authoredZ: 200 }));
  const z = glb.nodeOrigin(m, 'os_Z');
  assert.ok(Math.abs(z[0]) < 1e-6 && Math.abs(z[1]) < 1e-6);
  assert.ok(Math.abs(z[2] - 200) < 1e-6, 'authored Z: ' + z[2]);
  const a = glb.nodeOrigin(m, 'os_A');
  assert.ok(Math.abs(a[1] - 400) < 1e-6 && Math.abs(a[2] - 90) < 1e-6);
  assert.equal(glb.nodeOrigin(m, 'nope'), null);
});

test('subtree holds the node and everything under it', () => {
  const m = glb.parseGlb(modelGlb());
  const s = glb.subtree(m, 'os_Y');
  const names = [...s].map((i) => m.nodes[i].name).sort();
  assert.deepEqual(names, ['Horák', 'os_Y', 'os_Z']);
});

test('simplify brings a heavy model near the budget and keeps boxes', () => {
  // a grate of 600 bars is the heavy part
  const m = glb.parseGlb(modelGlb({ grateBars: 600 }));
  const before = glb.triangles(m);
  assert.ok(before > 7000);
  const s = glb.simplify(m, 1500);
  const after = glb.triangles(s);
  assert.ok(after < before / 2, before + ' -> ' + after);
  assert.ok(after >= 12 * m.nodes.filter((n) => n.meshes.length).length);
  // a small box stays whole
  const small = glb.parseGlb(modelGlb());
  const k = glb.simplify(small, 100000);
  assert.equal(glb.triangles(k), glb.triangles(small));
});

test('pack and unpack are close to the original (quantised)', () => {
  const m = glb.parseGlb(modelGlb());
  const p = glb.pack(m);
  const json = JSON.stringify(p);
  assert.ok(json.length < 60000, 'size ' + json.length);
  const u = glb.unpack(JSON.parse(json));
  assert.equal(u.nodes.length, m.nodes.length);
  const a = m.nodes[4].meshes[0].pos;
  const b = u.nodes[4].meshes[0].pos;
  for (let i = 0; i < a.length; i++) {
    assert.ok(Math.abs(a[i] - b[i]) < 2e-5, i + ': ' + a[i] + ' ' + b[i]);
  }
  assert.deepEqual([...u.nodes[4].meshes[0].idx],
    [...m.nodes[4].meshes[0].idx]);
});

test('a 70 000 triangle model is made small enough for the database', () => {
  // many small boxes as a grate and a rotor
  const nodes = [{ name: 'root', parent: -1, matrix: glb.IDENT(),
    meshes: [] }];
  const meshes = [];
  for (let i = 0; i < 5800; i++) {
    meshes.push(box([(i % 100) * 10, Math.floor(i / 100) * 10, 0],
      [6, 6, 6], [0.5, 0.5, 0.5]));
  }
  // one mesh of all the boxes (as an export gives it)
  let pos = []; let idx = []; let off = 0;
  for (const b of meshes) {
    pos.push(...b.pos);
    idx.push(...Array.from(b.idx, (x) => x + off));
    off += b.pos.length / 3;
  }
  nodes.push({ name: 'Rošt', parent: 0, matrix: glb.IDENT(), meshes:
    [{ pos: Float32Array.from(pos), idx: Uint32Array.from(idx),
      color: [0.5, 0.5, 0.5] }] });
  const m = { nodes };
  assert.ok(glb.triangles(m) > 69000);
  const s = glb.simplify(m, 15000);
  assert.ok(glb.triangles(s) <= 16000, 'tris ' + glb.triangles(s));
  const size = JSON.stringify(glb.pack(s)).length;
  assert.ok(size < 400000, 'size ' + size);
});

test('damaged and unsupported files give a key, not a crash', () => {
  assert.throws(() => glb.parseGlb(new Uint8Array(30)), /glb_e_format/);
  const g = modelGlb();
  g[4] = 1;                                    // version 1
  assert.throws(() => glb.parseGlb(g), /glb_e_version/);
});

test('the size of a real machine: 70 000 triangles, fast and small', () => {
  const g = bigModelGlb();
  const m = glb.parseGlb(g);
  const n = glb.triangles(m);
  assert.ok(n > 68000 && n < 74000, 'tris ' + n);
  const t0 = Date.now();
  const s = glb.simplify(m, 15000);
  const ms = Date.now() - t0;
  assert.ok(glb.triangles(s) <= 16000);
  assert.ok(ms < 5000, 'simplify ' + ms + ' ms');
  const names = glb.nodeNames(s);
  for (const k of ['os_X', 'os_Y', 'os_Z', 'os_A']) {
    assert.ok(names.includes(k), k);
  }
  assert.ok(JSON.stringify(glb.pack(s)).length < 500000);
});
