// Unimo Studio: the one 3D view of the machine for Layout and Operation:
// the model of the machine (WebGL, or a simple machine from the dimensions)
// with the plate or the bar and the torch in their real places. The view is
// turned by a finger or the mouse; every user can keep the view as their
// own. It only draws: it sends NOTHING to the machine.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { Camera, draw } from './scene3d.js';
import { ModelGL } from './gl-model.js';
import { simpleMachine } from './machine-simple.js';
import { unpack } from './glb.js';
import { normalize } from './machine-profile.js';

const RAD = Math.PI / 180;

// the profile and the model of the machine, shared by every view
export class MachineAssets extends EventTarget {
  constructor(store) {
    super();
    this.store = store;
    this.cache = null;
    this.packed = null;
  }

  // the profile of the machine (the default one until the user sets it)
  profile() {
    const raw = this.store.get('machine_profile', null);
    if (!this.pcache || this.praw !== raw) {
      this.praw = raw;
      this.pcache = normalize(raw);
    }
    return this.pcache;
  }

  saved() { return !!this.store.get('machine_profile', null); }

  // the model made ready for drawing (null when there is none)
  model() {
    const packed = this.store.get('machine_model', null);
    if (!packed) { this.cache = null; this.packed = null; return null; }
    if (packed !== this.packed) {
      this.packed = packed;
      try { this.cache = unpack(packed); } catch (e) { this.cache = null; }
    }
    return this.cache;
  }
}

export class MachineView {
  // o: { assets, key, glCanvas(), canvas(), saved() -> {yaw,pitch}|null }
  constructor(o) {
    this.o = o;
    this.follow = false;
    this.labels = false;
    this.cams = { all: new Camera({ yaw: -24, pitch: 38 }),
      torch: new Camera({ yaw: -32, pitch: 28 }) };
    this.pans = { all: { x: 0, y: 0 }, torch: { x: 0, y: 0 } };
    this.pts = new Map();
    this.gl = null;
    this.glFor = null;
    this.modelFor = null;
    this.last = null;
    this.hooks = null;          // { down, move, up } of the user of the view
    this.userView = false;
    this.applySaved();
  }

  applySaved() {
    const s = this.o.saved ? this.o.saved() : null;
    if (s && Number.isFinite(s.yaw) && Number.isFinite(s.pitch)) {
      this.cams.all.yaw = s.yaw;
      this.cams.all.pitch = s.pitch;
    }
  }

  kind() { return this.follow ? 'torch' : 'all'; }

  // ---- the model --------------------------------------------------------
  ensureGL(w, h, dpr) {
    const cv = this.o.glCanvas ? this.o.glCanvas() : null;
    const model = this.o.assets.model();
    const prof = this.o.assets.profile();
    if (!cv || !model) { this.gl = null; return null; }
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    if (this.glFor !== cv || this.modelFor !== model || !this.gl) {
      if (this.gl) this.gl.dispose();
      this.gl = new ModelGL(cv);
      this.glFor = cv;
      this.modelFor = model;
      if (this.gl.ok) {
        this.gl.setModel(model, (prof.model || {}).nodes || {});
      }
    }
    return this.gl.ok && !this.gl.lost ? this.gl : null;
  }

  // true when the model is drawn by WebGL (else the simple machine)
  usesModel() { return !!(this.gl && this.gl.ok && !this.gl.lost); }

  // ---- screen -> the plane Z = z (the camera is orthographic) -------------
  unproject(px, py, z, cam, w, h) {
    const s = cam.scale * cam.zoom;
    const X = (px - w / 2 - cam.panX) / s + cam.cx;
    const v1 = cam.cy - (py - h / 2 - cam.panY) / s;
    const cp = Math.cos(cam.pitch * RAD);
    const sp = Math.sin(cam.pitch * RAD);
    if (Math.abs(sp) < 1e-3) return null;
    const Y = (v1 - z * cp) / sp;
    const cy = Math.cos(cam.yaw * RAD);
    const sy = Math.sin(cam.yaw * RAD);
    // X = x cy - y sy, Y = x sy + y cy
    return [X * cy + Y * sy, -X * sy + Y * cy];
  }

  // ---- one frame --------------------------------------------------------
  // job: { items, xf, pos: {x,y,z,a}, fitAll: [pts], fitTorch: [pts],
  //        after(ctx, w, h, cam) }
  frame(job) {
    const cv = this.o.canvas();
    if (!cv) return;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const prof = this.o.assets.profile();
    const kind = this.kind();
    const cam = this.cams[kind];
    const fit = this.follow ? job.fitTorch : job.fitAll;
    const mach = this.machinePoints(prof, job);
    cam.fit(this.follow ? fit : (fit || []).concat(mach), w, h,
      this.follow ? 10 : 14, false);
    const pan = this.pans[kind];
    cam.panX = pan.x;
    cam.panY = pan.y;
    this.size = { w, h };
    this.cam = cam;
    const items = (job.items || []).slice();
    const gl = this.ensureGL(w, h, dpr);
    const glCv = this.o.glCanvas ? this.o.glCanvas() : null;
    let usedModel = false;
    if (gl) {
      const piv = prof.axes.a ? prof.axes.a.pivot : { y: 0, z: 0 };
      usedModel = gl.render(cam, w, h, job.pos, piv);
    } else if (glCv) {
      const g = glCv.getContext('webgl');
      if (g) { g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); }
    }
    if (glCv) glCv.dataset.gl = usedModel ? 'model' : 'simple';
    if (!usedModel) items.push(...simpleMachine(prof, job.pos));
    draw(ctx, w, h, cam, items, { simple: false, xf: job.xf });
    if (job.after) job.after(ctx, w, h, cam);
    this.last = job;
  }

  // the corners of the machine (to fit the whole view)
  machinePoints(prof, job) {
    const T = prof.table;
    const pts = [[0, 0, 0], [T.x, 0, 0], [0, T.y, 0], [T.x, T.y, 0],
      [0, 0, prof.axes.z.max], [T.x, T.y, prof.axes.z.max]];
    if (prof.chuck) {
      const piv = prof.axes.a ? prof.axes.a.pivot : { y: T.y / 2, z: 100 };
      const x = prof.chuck.side === 'x0' ? prof.chuck.jawEnd - 220
        : prof.chuck.jawEnd + 220;
      pts.push([x, piv.y - 140, piv.z - 140], [x, piv.y + 140, piv.z + 140]);
    }
    if (this.gl && this.gl.ok) {
      const b = this.gl.bounds();
      if (b) {
        pts.push(b.lo, b.hi, [b.lo[0], b.hi[1], b.lo[2]],
          [b.hi[0], b.lo[1], b.hi[2]]);
      }
    }
    return pts;
  }

  // ---- the buttons: the whole table, follow the torch --------------------
  setFollow(on) {
    this.follow = !!on;
    this.pans = { all: { x: 0, y: 0 }, torch: { x: 0, y: 0 } };
    for (const c of Object.values(this.cams)) c.zoom = 1;
  }

  // keep the present turn of the view as the user's own
  saveView() {
    return { yaw: this.cams.all.yaw, pitch: this.cams.all.pitch };
  }

  resetView() {
    this.cams.all.yaw = -24;
    this.cams.all.pitch = 38;
    this.applySaved();
    this.setFollow(this.follow);
  }

  // ---- fingers and mouse ---------------------------------------------------
  bind(redraw) {
    const cv = this.o.canvas();
    if (!cv || cv.dataset.bound) return;
    cv.dataset.bound = '1';
    let pinch = 0;
    const dist = () => {
      const a = [...this.pts.values()];
      return a.length < 2 ? 0 : Math.hypot(a[0][0] - a[1][0],
        a[0][1] - a[1][1]);
    };
    const local = (ev) => {
      const r = cv.getBoundingClientRect();
      return [ev.clientX - r.left, ev.clientY - r.top];
    };
    cv.addEventListener('pointerdown', (ev) => {
      this.pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
      cv.setPointerCapture(ev.pointerId);
      pinch = this.pts.size === 2 ? dist() : 0;
      this.grab = this.pts.size === 1 && this.hooks && this.hooks.down
        && this.hooks.down(local(ev), ev);
      ev.preventDefault();
    });
    cv.addEventListener('pointermove', (ev) => {
      if (!this.pts.has(ev.pointerId)) return;
      const old = this.pts.get(ev.pointerId);
      this.pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
      if (this.grab && this.hooks.move) {
        this.hooks.move(local(ev), ev);
        redraw();
        return;
      }
      const cam = this.cams[this.kind()];
      const pan = this.pans[this.kind()];
      if (this.pts.size >= 2) {
        const d = dist();
        pan.x += (ev.clientX - old[0]) / 2;
        pan.y += (ev.clientY - old[1]) / 2;
        if (pinch > 0) {
          cam.zoom = Math.max(0.4, Math.min(8, cam.zoom * d / pinch));
        }
        pinch = d;
      } else if (ev.buttons & 6) {
        pan.x += ev.clientX - old[0];
        pan.y += ev.clientY - old[1];
      } else {
        cam.yaw += (ev.clientX - old[0]) * 0.4;
        cam.pitch = Math.max(5, Math.min(89, cam.pitch
          + (ev.clientY - old[1]) * 0.3));
        this.userView = true;
      }
      redraw();
    });
    const up = (ev) => {
      if (this.grab && this.hooks.up) this.hooks.up(local(ev), ev);
      this.grab = false;
      this.pts.delete(ev.pointerId);
      pinch = 0;
      redraw();
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('contextmenu', (ev) => ev.preventDefault());
    cv.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const cam = this.cams[this.kind()];
      cam.zoom = Math.max(0.4, Math.min(8, cam.zoom
        * (ev.deltaY < 0 ? 1.15 : 0.87)));
      redraw();
    }, { passive: false });
  }
}
