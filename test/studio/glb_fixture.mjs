// A small invented model of a gantry machine as a GLB (for the tests):
// a frame, a grate with many small bars, the axes os_X > os_Y > os_Z with a
// torch, a stand and os_A with a rotor. The root turns a CAD frame (Z up,
// millimetres) into glTF (Y up, metres), as an export does.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { writeGlb } from '../../studio/app/js/glb.js';

// a box with its centre c and the sizes s (a CAD frame, mm) -> a mesh
export function box(c, s, color) {
  const pos = [];
  for (const dx of [-1, 1]) {
    for (const dy of [-1, 1]) {
      for (const dz of [-1, 1]) {
        pos.push(c[0] + dx * s[0] / 2, c[1] + dy * s[1] / 2,
          c[2] + dz * s[2] / 2);
      }
    }
  }
  const f = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6],
    [0, 2, 6, 4], [1, 5, 7, 3]];
  const idx = [];
  for (const q of f) idx.push(q[0], q[1], q[2], q[0], q[2], q[3]);
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx), color };
}

const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
// CAD (x, y, z) mm -> glTF (x, z, -y) m: a turn of -90 deg about X, 0.001
const ROOT = [0.001, 0, 0, 0, 0, 0, -0.001, 0, 0, 0.001, 0, 0, 0, 0, 0, 1];

export function machineModel(o) {
  const op = Object.assign({ authoredZ: 200, pivotY: 400, pivotZ: 90,
    grateBars: 40, names: { x: 'os_X', y: 'os_Y', z: 'os_Z', a: 'os_A' } },
  o || {});
  const grate = [];
  for (let i = 0; i < op.grateBars; i++) {
    grate.push(box([i * 40, 400, -4], [4, 800, 6], [0.4, 0.4, 0.45]));
  }
  const n = op.names;
  return { nodes: [
    { name: 'CNC', parent: -1, matrix: ROOT, meshes: [] },
    { name: 'Plech', parent: 0, matrix: T(0, 0, 0), meshes:
      [box([750, 400, -1.5], [1500, 800, 3], [0.6, 0.6, 0.65])] },
    { name: 'Rošt', parent: 0, matrix: T(0, 0, 0), meshes: grate },
    { name: 'Rám', parent: 0, matrix: T(0, 0, 0), meshes:
      [box([750, 400, -40], [1560, 860, 60], [0.2, 0.2, 0.25])] },
    { name: n.x, parent: 0, matrix: T(0, 0, 0), meshes:
      [box([0, 400, 150], [60, 860, 40], [0.9, 0.5, 0.1])] },
    { name: n.y, parent: 4, matrix: T(0, 0, 0), meshes:
      [box([0, 0, 120], [120, 100, 80], [0.8, 0.8, 0.2])] },
    { name: n.z, parent: 5, matrix: T(0, 0, op.authoredZ), meshes:
      [box([0, 0, 0], [40, 40, 60], [0.5, 0.5, 0.9])] },
    { name: 'Horák', parent: 6, matrix: T(0, 0, -50), meshes:
      [box([0, 0, 0], [12, 12, 60], [0.9, 0.2, 0.2])] },
    { name: 'Skľučovadlo - stojan', parent: 0, matrix: T(-150, op.pivotY,
      op.pivotZ), meshes: [box([0, 0, 0], [80, 160, 160], [0.3, 0.3, 0.3])] },
    { name: n.a, parent: 0, matrix: T(0, op.pivotY, op.pivotZ), meshes: [] },
    { name: 'Skľučovadlo - rotor', parent: 9, matrix: T(-90, 0, 0), meshes:
      [box([0, 0, 0], [60, 150, 150], [0.7, 0.3, 0.3])] }] };
}

export const modelGlb = (o) => writeGlb(machineModel(o));

// a cylinder along X (CAD frame, mm) with segs x rings quads = 2*segs*rings
// triangles
export function cylinder(c, r, len, segs, rings, color) {
  const pos = [];
  for (let j = 0; j <= rings; j++) {
    const x = c[0] - len / 2 + len * j / rings;
    for (let i = 0; i < segs; i++) {
      const a = 2 * Math.PI * i / segs;
      pos.push(x, c[1] + r * Math.cos(a), c[2] + r * Math.sin(a));
    }
  }
  const idx = [];
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * segs + i;
      const b = j * segs + (i + 1) % segs;
      idx.push(a, b, a + segs, b, b + segs, a + segs);
    }
  }
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx), color };
}

// the size of the owner's real model: about 71 000 triangles, a rotor of
// 34 000 and a grate of 30 000, a frame, a plate, a torch and a stand
export function bigMachineModel() {
  const m = machineModel({ authoredZ: 280, pivotY: 650, pivotZ: 127,
    grateBars: 1 });
  const byName = (n) => m.nodes.find((x) => x.name === n);
  const grate = [];
  // 2500 bars of 12 triangles = 30 000
  for (let i = 0; i < 100; i++) {
    for (let j = 0; j < 25; j++) {
      grate.push(box([i * 25 + 5, j * 50 + 20, -4], [3, 40, 6],
        [0.4, 0.4, 0.45]));
    }
  }
  byName('Rošt').meshes = grate;
  byName('Skľučovadlo - rotor').meshes = [
    cylinder([0, 0, 0], 80, 150, 200, 85, [0.7, 0.3, 0.3])];
  // the rest: 6 000 triangles in a few ribs of the frame
  const rest = [];
  for (let i = 0; i < 480; i++) {
    rest.push(box([i * 5, -440, -40], [3, 20, 50], [0.2, 0.2, 0.25]));
  }
  byName('Rám').meshes.push(...rest);
  return m;
}

export const bigModelGlb = () => writeGlb(bigMachineModel());
