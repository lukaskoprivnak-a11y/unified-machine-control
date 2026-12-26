// Unimo Studio: the model of a machine from a GLB file - reading, making it
// simple, a compact form for the database. No DOM, unit tested.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// A user gives a GLB of the machine (a nested set of nodes: a frame, the axes
// X, Y, Z, A with the parts that move with them). A model of 70 000 triangles
// is too heavy for an iPad or a Raspberry Pi, so on upload every mesh is made
// simple (the vertices in the cells of a grid are merged) to a budget of
// triangles, and the result is kept as a small JSON in the database. The
// reading never needs the internet.
//
// Model (reading): { nodes: [{ name, parent, matrix (16, column major, as in
// glTF), meshes: [{ pos: Float32Array, idx: Uint32Array, color: [r,g,b] }]
// }] } in the units and the axes of the file (glTF: metres, Y up).
//
// Machine coordinates from glTF: X = x, Y = -z, Z = y, in millimetres
// (toMachine), the same as the way a CAD export puts a Z-up model into glTF.

const MAGIC = 0x46546C67;           // 'glTF'
const CH_JSON = 0x4E4F534A;
const CH_BIN = 0x004E4942;
const COMP = { 5120: [1, Int8Array], 5121: [1, Uint8Array],
  5122: [2, Int16Array], 5123: [2, Uint16Array], 5125: [4, Uint32Array],
  5126: [4, Float32Array] };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function fail(key) { throw new Error(key); }

// ---- 4x4 column major -----------------------------------------------------
export function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
}

export const IDENT = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function trs(t, q, s) {
  const [x, y, z, w] = q;
  const xx = x * x; const yy = y * y; const zz = z * z;
  const xy = x * y; const xz = x * z; const yz = y * z;
  const wx = w * x; const wy = w * y; const wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * s[0], 2 * (xy + wz) * s[0], 2 * (xz - wy) * s[0], 0,
    2 * (xy - wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz + wx) * s[1], 0,
    2 * (xz + wy) * s[2], 2 * (yz - wx) * s[2], (1 - 2 * (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1];
}

// ---- reading ------------------------------------------------------------
function accessor(gltf, bin, index) {
  const a = gltf.accessors[index];
  if (!a || a.sparse) fail('glb_e_sparse');
  const [size, Arr] = COMP[a.componentType] || fail('glb_e_type');
  const n = NCOMP[a.type] || fail('glb_e_type');
  const out = new Float32Array(a.count * n);
  if (a.bufferView === undefined) return out;
  const bv = gltf.bufferViews[a.bufferView];
  const stride = bv.byteStride || size * n;
  const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const get = {
    5120: (o) => dv.getInt8(o), 5121: (o) => dv.getUint8(o),
    5122: (o) => dv.getInt16(o, true), 5123: (o) => dv.getUint16(o, true),
    5125: (o) => dv.getUint32(o, true), 5126: (o) => dv.getFloat32(o, true)
  }[a.componentType];
  const norm = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767,
    5123: 65535 }[a.componentType] : 0;
  for (let i = 0; i < a.count; i++) {
    for (let k = 0; k < n; k++) {
      let v = get(base + i * stride + k * size);
      if (norm) v = Math.max(-1, v / norm);
      out[i * n + k] = v;
    }
  }
  return out;
}

// -> Model (see the head of the file)
export function parseGlb(buffer) {
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (u8.byteLength < 20) fail('glb_e_format');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== MAGIC) fail('glb_e_format');
  if (dv.getUint32(4, true) !== 2) fail('glb_e_version');
  let off = 12;
  let gltf = null;
  let bin = null;
  while (off + 8 <= u8.byteLength) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    const body = u8.subarray(off + 8, off + 8 + len);
    if (type === CH_JSON) gltf = JSON.parse(new TextDecoder().decode(body));
    else if (type === CH_BIN && !bin) bin = body;
    off += 8 + len + ((4 - (len % 4)) % 4);
  }
  if (!gltf || !bin) fail('glb_e_format');
  const used = (gltf.extensionsRequired || []).filter((e) => e !==
    'KHR_mesh_quantization');
  if (used.length) fail('glb_e_compressed');
  const nodes = [];
  const scene = (gltf.scenes || [])[gltf.scene || 0] || { nodes: [] };
  const roots = scene.nodes || (gltf.nodes || []).map((_, i) => i);
  const visit = (gi, parent) => {
    const g = gltf.nodes[gi];
    const m = g.matrix ? g.matrix.slice() : trs(g.translation || [0, 0, 0],
      g.rotation || [0, 0, 0, 1], g.scale || [1, 1, 1]);
    const me = { name: g.name || ('node' + gi), parent, matrix: m,
      meshes: [] };
    const idx = nodes.length;
    nodes.push(me);
    if (g.mesh !== undefined) {
      for (const pr of gltf.meshes[g.mesh].primitives || []) {
        if (pr.mode !== undefined && pr.mode !== 4) continue;
        if (pr.attributes.POSITION === undefined) continue;
        const pos = accessor(gltf, bin, pr.attributes.POSITION);
        let ix;
        if (pr.indices !== undefined) {
          const f = accessor(gltf, bin, pr.indices);
          ix = Uint32Array.from(f);
        } else {
          ix = new Uint32Array(pos.length / 3);
          for (let i = 0; i < ix.length; i++) ix[i] = i;
        }
        const mat = pr.material !== undefined ? gltf.materials[pr.material]
          : null;
        const c = (mat && mat.pbrMetallicRoughness
          && mat.pbrMetallicRoughness.baseColorFactor) || [0.7, 0.7, 0.72];
        me.meshes.push({ pos, idx: ix, color: [c[0], c[1], c[2]] });
      }
    }
    for (const c of g.children || []) visit(c, idx);
  };
  for (const r of roots) visit(r, -1);
  return { nodes };
}

export function triangles(model) {
  let n = 0;
  for (const nd of model.nodes) {
    for (const m of nd.meshes) n += m.idx.length / 3;
  }
  return n;
}

// ---- making it simple -----------------------------------------------------
// merges the vertices in the cells of a grid; the cell is as big as needed
// for the triangles to fit the budget
function cluster(pos, idx, cell, min) {
  const map = new Map();
  const sum = [];
  const remap = new Int32Array(pos.length / 3);
  for (let i = 0; i < remap.length; i++) {
    const cx = Math.floor((pos[i * 3] - min[0]) / cell);
    const cy = Math.floor((pos[i * 3 + 1] - min[1]) / cell);
    const cz = Math.floor((pos[i * 3 + 2] - min[2]) / cell);
    const key = cx + ',' + cy + ',' + cz;
    let g = map.get(key);
    if (g === undefined) {
      g = sum.length;
      map.set(key, g);
      sum.push([0, 0, 0, 0]);
    }
    const s = sum[g];
    s[0] += pos[i * 3]; s[1] += pos[i * 3 + 1]; s[2] += pos[i * 3 + 2];
    s[3] += 1;
    remap[i] = g;
  }
  const out = [];
  const seen = new Set();
  for (let t = 0; t < idx.length; t += 3) {
    const a = remap[idx[t]]; const b = remap[idx[t + 1]];
    const c = remap[idx[t + 2]];
    if (a === b || b === c || a === c) continue;
    // the same triangle twice (the two faces of a thin plate stay apart as
    // their order differs)
    const k = a < b ? (a < c ? a + ',' + b + ',' + c : c + ',' + a + ','
      + b) : (b < c ? b + ',' + c + ',' + a : c + ',' + a + ',' + b);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(a, b, c);
  }
  const p = new Float32Array(sum.length * 3);
  sum.forEach((s, i) => {
    p[i * 3] = s[0] / s[3]; p[i * 3 + 1] = s[1] / s[3];
    p[i * 3 + 2] = s[2] / s[3];
  });
  return { pos: p, idx: Uint32Array.from(out) };
}

function simplifyMesh(m, budget) {
  const tris = m.idx.length / 3;
  if (tris <= budget) return m;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (m.pos[i + k] < min[k]) min[k] = m.pos[i + k];
      if (m.pos[i + k] > max[k]) max[k] = m.pos[i + k];
    }
  }
  const diag = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2])
    || 1;
  let lo = diag / 4096;
  let hi = diag;
  let best = null;
  for (let it = 0; it < 14; it++) {
    const mid = Math.sqrt(lo * hi);
    const r = cluster(m.pos, m.idx, mid, min);
    if (r.idx.length / 3 > budget) lo = mid;
    else { hi = mid; best = r; }
  }
  if (!best) best = cluster(m.pos, m.idx, hi, min);
  return { pos: best.pos, idx: best.idx, color: m.color };
}

// the model made simple to about `target` triangles (every mesh keeps its
// share, at least 12 triangles so that a box stays a box)
function mergeSame(meshes) {
  const by = new Map();
  for (const m of meshes) {
    const k = m.color.map((c) => Math.round(c * 255)).join(',');
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(m);
  }
  const out = [];
  for (const list of by.values()) {
    if (list.length === 1) { out.push(list[0]); continue; }
    let np = 0; let ni = 0;
    for (const m of list) { np += m.pos.length; ni += m.idx.length; }
    const pos = new Float32Array(np);
    const idx = new Uint32Array(ni);
    let po = 0; let io = 0;
    for (const m of list) {
      pos.set(m.pos, po);
      for (let i = 0; i < m.idx.length; i++) idx[io + i] = m.idx[i] + po / 3;
      po += m.pos.length;
      io += m.idx.length;
    }
    out.push({ pos, idx, color: list[0].color });
  }
  return out;
}

export function simplify(model, target) {
  // the meshes of a node with the same colour are one (a grate of many
  // small bars is one piece for the budget)
  model = { nodes: model.nodes.map((nd) => Object.assign({}, nd,
    { meshes: mergeSame(nd.meshes) })) };
  const total = triangles(model) || 1;
  const k = Math.min(1, target / total);
  return { nodes: model.nodes.map((nd) => ({ name: nd.name,
    parent: nd.parent, matrix: nd.matrix.slice(), meshes: nd.meshes.map(
      (m) => simplifyMesh(m, Math.max(12, Math.floor(m.idx.length / 3
        * k)))) })) };
}

// ---- the compact form (database) -------------------------------------------
function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function unb64(s) {
  const t = atob(s);
  const u = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
  return u;
}

export function pack(model) {
  return { v: 1, nodes: model.nodes.map((nd) => ({ n: nd.name,
    p: nd.parent, m: nd.matrix.map((x) => Math.round(x * 1e6) / 1e6),
    g: nd.meshes.map((m) => {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < m.pos.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          if (m.pos[i + k] < min[k]) min[k] = m.pos[i + k];
          if (m.pos[i + k] > max[k]) max[k] = m.pos[i + k];
        }
      }
      const q = new Int16Array(m.pos.length);
      for (let i = 0; i < m.pos.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const span = max[k] - min[k];
          q[i + k] = span > 0 ? Math.round((m.pos[i + k] - min[k]) / span
            * 65535 - 32768) : -32768;
        }
      }
      const big = m.pos.length / 3 > 65535;
      const ix = big ? Uint32Array.from(m.idx) : Uint16Array.from(m.idx);
      return { c: m.color.map((x) => Math.round(x * 255)), lo: min, hi: max,
        q: b64(new Uint8Array(q.buffer)), i: b64(new Uint8Array(ix.buffer)),
        w: big ? 4 : 2 };
    }) })) };
}

export function unpack(d) {
  if (!d || d.v !== 1) fail('glb_e_format');
  return { nodes: d.nodes.map((nd) => ({ name: nd.n, parent: nd.p,
    matrix: nd.m, meshes: nd.g.map((m) => {
      const qb = unb64(m.q);
      const q = new Int16Array(qb.buffer, qb.byteOffset, qb.length / 2);
      const pos = new Float32Array(q.length);
      for (let i = 0; i < q.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          pos[i + k] = m.lo[k] + (q[i + k] + 32768) / 65535
            * (m.hi[k] - m.lo[k]);
        }
      }
      const ib = unb64(m.i);
      const idx = m.w === 4 ? new Uint32Array(ib.buffer, ib.byteOffset,
        ib.length / 4) : Uint32Array.from(new Uint16Array(ib.buffer,
        ib.byteOffset, ib.length / 2));
      return { pos, idx, color: m.c.map((x) => x / 255) };
    }) })) };
}

// ---- the machine from the model ------------------------------------------
// world matrices of the nodes (glTF frame)
export function worldMatrices(model) {
  const w = [];
  model.nodes.forEach((nd, i) => {
    w[i] = nd.parent >= 0 ? mul(w[nd.parent], nd.matrix) : nd.matrix.slice();
  });
  return w;
}

// the point of glTF (metres, Y up) in the machine frame (mm, Z up)
export const toMachine = (p) => [p[0] * 1000, -p[2] * 1000, p[1] * 1000];

export function nodeNames(model) {
  return model.nodes.map((n) => n.name);
}

// the position of the node (its origin) in machine coordinates, mm
export function nodeOrigin(model, name) {
  const i = model.nodes.findIndex((n) => n.name === name);
  if (i < 0) return null;
  const w = worldMatrices(model)[i];
  return toMachine([w[12], w[13], w[14]]);
}

// the index of the node and of all that hang below it
export function subtree(model, name) {
  const i = model.nodes.findIndex((n) => n.name === name);
  if (i < 0) return new Set();
  const s = new Set([i]);
  model.nodes.forEach((nd, k) => {
    if (nd.parent >= 0 && s.has(nd.parent)) s.add(k);
  });
  return s;
}

// ---- a GLB writer (for the tests and for a simplified copy) ---------------
export function writeGlb(model) {
  const bins = [];
  let len = 0;
  const views = [];
  const accessors = [];
  const meshes = [];
  const mats = [];
  const add = (u8) => {
    const pad = (4 - (len % 4)) % 4;
    if (pad) { bins.push(new Uint8Array(pad)); len += pad; }
    views.push({ buffer: 0, byteOffset: len, byteLength: u8.byteLength });
    bins.push(u8);
    len += u8.byteLength;
    return views.length - 1;
  };
  const gnodes = model.nodes.map((nd, i) => {
    const g = { name: nd.name, matrix: nd.matrix };
    if (nd.meshes.length) {
      const prims = nd.meshes.map((m) => {
        const pv = add(new Uint8Array(Float32Array.from(m.pos).buffer));
        const iv = add(new Uint8Array(Uint32Array.from(m.idx).buffer));
        const mn = [Infinity, Infinity, Infinity];
        const mxx = [-Infinity, -Infinity, -Infinity];
        for (let k = 0; k < m.pos.length; k += 3) {
          for (let c = 0; c < 3; c++) {
            mn[c] = Math.min(mn[c], m.pos[k + c]);
            mxx[c] = Math.max(mxx[c], m.pos[k + c]);
          }
        }
        accessors.push({ bufferView: pv, componentType: 5126,
          count: m.pos.length / 3, type: 'VEC3', min: mn, max: mxx });
        accessors.push({ bufferView: iv, componentType: 5125,
          count: m.idx.length, type: 'SCALAR' });
        return { attributes: { POSITION: accessors.length - 2 },
          indices: accessors.length - 1, mode: 4, color: m.color };
      });
      const mi = meshes.length;
      meshes.push({ primitives: prims.map((p) => ({ attributes:
        p.attributes, indices: p.indices, mode: 4, material:
        gltfMat(p.color) })) });
      g.mesh = mi;
    }
    const kids = [];
    model.nodes.forEach((c, k) => { if (c.parent === i) kids.push(k); });
    if (kids.length) g.children = kids;
    return g;
  });
  function gltfMat(c) {
    mats.push({ pbrMetallicRoughness: { baseColorFactor: [c[0], c[1], c[2],
      1] } });
    return mats.length - 1;
  }
  const rootIdx = [];
  model.nodes.forEach((n, i) => { if (n.parent < 0) rootIdx.push(i); });
  const gltf = { asset: { version: '2.0' }, scene: 0,
    scenes: [{ nodes: rootIdx }], nodes: gnodes, meshes, materials: mats,
    accessors, bufferViews: views, buffers: [{ byteLength: len }] };
  const jt = new TextEncoder().encode(JSON.stringify(gltf));
  const jpad = (4 - (jt.length % 4)) % 4;
  const jlen = jt.length + jpad;
  const bpad = (4 - (len % 4)) % 4;
  const blen = len + bpad;
  const out = new Uint8Array(12 + 8 + jlen + 8 + blen);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, out.length, true);
  dv.setUint32(12, jlen, true);
  dv.setUint32(16, CH_JSON, true);
  out.set(jt, 20);
  out.fill(0x20, 20 + jt.length, 20 + jlen);
  const bo = 20 + jlen;
  dv.setUint32(bo, blen, true);
  dv.setUint32(bo + 4, CH_BIN, true);
  let o = bo + 8;
  for (const b of bins) { out.set(b, o); o += b.byteLength; }
  return out;
}
