// Unimo Studio: the model of the machine in WebGL (own code, no library, no
// internet). The camera is the one of scene3d.js (a turn, a tilt, an
// orthographic scale), so that the lines, the plate and the bar drawn above
// it on a 2D canvas fit it exactly.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The parts that move with an axis get the shift of the axis as a matrix:
// the nodes below the node of the axis (os_X, os_Y, os_Z) are shifted, those
// below the node of A are turned about the line of the axis A. The authored
// position of a node (where it stands in the file) is the zero of its
// shift: a torch authored at Z 280 shows at Z 265 shifted by -15.
import { worldMatrices, toMachine, subtree, nodeOrigin } from './glb.js';

const RAD = Math.PI / 180;
const LIGHT = (() => {
  const v = [-0.4, -0.6, 0.7];
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
})();

const VS = `
attribute vec3 a_pos;
attribute vec3 a_nrm;
uniform mat4 u_model;
uniform vec4 u_view;      // yaw, pitch (rad), cx, cy
uniform vec4 u_scr;       // scale (px/mm), panX, panY, 1/depth range
uniform vec2 u_size;      // css size of the canvas
varying float v_k;
void main() {
  vec4 p = u_model * vec4(a_pos, 1.0);
  vec3 n = mat3(u_model) * a_nrm;
  float cy = cos(u_view.x); float sy = sin(u_view.x);
  float cp = cos(u_view.y); float sp = sin(u_view.y);
  float X = p.x * cy - p.y * sy;
  float Y = p.x * sy + p.y * cy;
  float vy = p.z * cp + Y * sp;
  float depth = Y * cp - p.z * sp;
  gl_Position = vec4(((X - u_view.z) * u_scr.x + u_scr.y) * 2.0 / u_size.x,
    ((vy - u_view.w) * u_scr.x - u_scr.z) * 2.0 / u_size.y,
    depth * u_scr.w, 1.0);
  float d = abs(dot(normalize(n), vec3(${LIGHT.map((x) => x.toFixed(4))
    .join(',')})));
  v_k = 0.55 + 0.5 * d;
}`;

const FS = `
precision mediump float;
uniform vec3 u_color;
varying float v_k;
void main() { gl_FragColor = vec4(u_color * v_k, 1.0); }`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(s) || 'shader');
  }
  return s;
}

function translation(v) {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, v[0], v[1], v[2], 1];
}

// a turn by `deg` about the line through the point (0, py, pz) along +X
function turnAboutX(deg, py, pz) {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  // p' = R (p - P) + P with R about X: y' = c y - s z, z' = s y + c z
  return [1, 0, 0, 0,
    0, c, s, 0,
    0, -s, c, 0,
    0, py - c * py + s * pz, pz - s * py - c * pz, 1];
}

function mul4(a, b) {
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

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl') || c.getContext('experimental-webgl'));
  } catch (e) { return false; }
}

export class ModelGL {
  // canvas: the WebGL canvas below the 2D one. ok === false: no WebGL (the
  // caller draws the simple machine instead)
  constructor(canvas) {
    this.cv = canvas;
    this.ok = false;
    this.meshes = [];
    this.axisNodes = { x: new Set(), y: new Set(), z: new Set(),
      a: new Set() };
    this.authored = { x: 0, y: 0, z: 0 };
    this.tris = 0;
    this.lost = false;
    try {
      const gl = canvas.getContext('webgl', { antialias: true, alpha: true,
        premultipliedAlpha: true }) || canvas.getContext(
        'experimental-webgl');
      if (!gl) return;
      this.gl = gl;
      const pr = gl.createProgram();
      gl.attachShader(pr, compile(gl, gl.VERTEX_SHADER, VS));
      gl.attachShader(pr, compile(gl, gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
      this.pr = pr;
      this.loc = {
        pos: gl.getAttribLocation(pr, 'a_pos'),
        nrm: gl.getAttribLocation(pr, 'a_nrm'),
        model: gl.getUniformLocation(pr, 'u_model'),
        view: gl.getUniformLocation(pr, 'u_view'),
        scr: gl.getUniformLocation(pr, 'u_scr'),
        size: gl.getUniformLocation(pr, 'u_size'),
        color: gl.getUniformLocation(pr, 'u_color') };
      canvas.addEventListener('webglcontextlost', (ev) => {
        ev.preventDefault();
        this.lost = true;
        this.ok = false;
      });
      this.ok = true;
    } catch (e) {
      this.ok = false;
    }
  }

  // model: from glb.js (unpack / parseGlb); nodes: { x, y, z, a } names
  setModel(model, nodes) {
    this.model = model;
    this.nodes = nodes || {};
    this.meshes = [];
    this.tris = 0;
    if (!this.ok) return;
    const gl = this.gl;
    const W = worldMatrices(model);
    // the node of an axis and everything below it moves with the axis
    const inSub = {};
    for (const k of ['x', 'y', 'z', 'a']) {
      inSub[k] = nodes && nodes[k] ? subtree(model, nodes[k]) : new Set();
      this.axisNodes[k] = inSub[k];
    }
    // where the node of an axis stands in the file (its zero)
    for (const k of ['x', 'y', 'z']) {
      const o = nodes && nodes[k] ? nodeOrigin(model, nodes[k]) : null;
      this.authored[k] = o ? o['xyz'.indexOf(k)] : 0;
    }
    model.nodes.forEach((nd, ni) => {
      for (const m of nd.meshes) {
        const n = m.idx.length / 3;
        const data = new Float32Array(n * 18);
        const w = W[ni];
        const P = (i) => {
          const x = m.pos[i * 3]; const y = m.pos[i * 3 + 1];
          const z = m.pos[i * 3 + 2];
          return toMachine([w[0] * x + w[4] * y + w[8] * z + w[12],
            w[1] * x + w[5] * y + w[9] * z + w[13],
            w[2] * x + w[6] * y + w[10] * z + w[14]]);
        };
        for (let t = 0; t < n; t++) {
          const a = P(m.idx[t * 3]); const b = P(m.idx[t * 3 + 1]);
          const c = P(m.idx[t * 3 + 2]);
          const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
          const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
          let nx = u[1] * v[2] - u[2] * v[1];
          let ny = u[2] * v[0] - u[0] * v[2];
          let nz = u[0] * v[1] - u[1] * v[0];
          const l = Math.hypot(nx, ny, nz) || 1;
          nx /= l; ny /= l; nz /= l;
          [a, b, c].forEach((p, k) => {
            const o = t * 18 + k * 6;
            data[o] = p[0]; data[o + 1] = p[1]; data[o + 2] = p[2];
            data[o + 3] = nx; data[o + 4] = ny; data[o + 5] = nz;
          });
        }
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        this.meshes.push({ buf, count: n * 3, color: m.color, node: ni });
        this.tris += n;
      }
    });
  }

  // the matrix of a node for the positions of the axes
  matrixFor(ni, pos, pivot) {
    let dx = 0; let dy = 0; let dz = 0;
    if (this.axisNodes.x.has(ni)) dx += pos.x - this.authored.x;
    if (this.axisNodes.y.has(ni)) dy += pos.y - this.authored.y;
    if (this.axisNodes.z.has(ni)) dz += pos.z - this.authored.z;
    let m = translation([dx, dy, dz]);
    if (this.axisNodes.a.has(ni) && pos.a) {
      m = mul4(m, turnAboutX(pos.a, pivot.y, pivot.z));
    }
    return m;
  }

  // cam: Camera of scene3d.js; pos: { x, y, z, a } of the axes; pivot:
  // { y, z } of the axis A
  render(cam, w, h, pos, pivot) {
    if (!this.ok || this.lost) return false;
    const gl = this.gl;
    const cv = this.cv;
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.useProgram(this.pr);
    gl.uniform4f(this.loc.view, cam.yaw * RAD, cam.pitch * RAD, cam.cx,
      cam.cy);
    gl.uniform4f(this.loc.scr, cam.scale * cam.zoom, cam.panX, cam.panY,
      1 / 40000);
    gl.uniform2f(this.loc.size, w, h);
    gl.enableVertexAttribArray(this.loc.pos);
    gl.enableVertexAttribArray(this.loc.nrm);
    for (const m of this.meshes) {
      gl.bindBuffer(gl.ARRAY_BUFFER, m.buf);
      gl.vertexAttribPointer(this.loc.pos, 3, gl.FLOAT, false, 24, 0);
      gl.vertexAttribPointer(this.loc.nrm, 3, gl.FLOAT, false, 24, 12);
      gl.uniformMatrix4fv(this.loc.model, false, this.matrixFor(m.node,
        pos, pivot));
      gl.uniform3f(this.loc.color, m.color[0], m.color[1], m.color[2]);
      gl.drawArrays(gl.TRIANGLES, 0, m.count);
    }
    return true;
  }

  // the points of the model at the home pose (to fit the camera)
  bounds() {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    if (!this.model) return null;
    const W = worldMatrices(this.model);
    this.model.nodes.forEach((nd, ni) => {
      const w = W[ni];
      for (const m of nd.meshes) {
        for (let i = 0; i < m.pos.length; i += 3) {
          const x = m.pos[i]; const y = m.pos[i + 1]; const z = m.pos[i + 2];
          const p = toMachine([w[0] * x + w[4] * y + w[8] * z + w[12],
            w[1] * x + w[5] * y + w[9] * z + w[13],
            w[2] * x + w[6] * y + w[10] * z + w[14]]);
          for (let k = 0; k < 3; k++) {
            if (p[k] < lo[k]) lo[k] = p[k];
            if (p[k] > hi[k]) hi[k] = p[k];
          }
        }
      }
    });
    return { lo, hi };
  }

  dispose() {
    if (!this.ok) return;
    for (const m of this.meshes) this.gl.deleteBuffer(m.buf);
    this.meshes = [];
  }
}
