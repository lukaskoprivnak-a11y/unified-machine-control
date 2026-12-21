// Unimo Studio: G-code preview (top view and rotatable 3D view)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The path is projected with a yaw/pitch orthographic view: yaw 0 and
// pitch 0 is the plain top view, the 3D view tilts it so Z (torch height,
// plunges, rapids) becomes visible. Layers: a cached base image of the
// whole path, a cached overlay with the finished cuts (extended
// incrementally) and, per frame, the current part, the tool and the
// work origin.
import { segAt, segNear } from './gcode.js';

const PAD = 60;            // px around the fitted drawing
const FOLLOW_ZOOM = 4;     // zoom factor relative to "fit" when following
const NEAR_BACK = 400;     // segments searched back from the read position
const DEG = Math.PI / 180;
const VIEW_3D = { yaw: -30 * DEG, pitch: 55 * DEG };

export class Preview {
  constructor(canvas) {
    this.cv = canvas;
    this.prog = null;
    this.area = { xmax: 300, ymax: 300, offX: 0, offY: 0 };
    this.tool = null;          // work coordinates {x, y, z}
    this.filePos = 0;
    this.active = false;       // a job is running from this program
    this.finished = false;     // the job of this program has completed
    this.view = 'top';         // top | 3d
    this.yaw = 0;
    this.pitch = 0;
    this.follow = false;
    this.zoom = 1;             // user zoom on top of the fit
    this.pan = [0, 0];         // user pan in px
    this.cur = -1;             // current segment index
    this.marks = [];           // resume marks [{x, y, kind, label}]
    this.base = document.createElement('canvas');
    this.done = document.createElement('canvas');
    this.proj = null;          // projected segment ends (cached per view)
    this.projKey = '';
    this.baseKey = '';
    this.doneTo = 0;
    this.raf = 0;
    // Room left free for the header row, the ring and the line box
    this.margin = { top: 70, bottom: 110, right: 190, ringBottom: 250 };
    this.bindPointer();
  }

  setProgram(prog) {
    this.prog = prog;
    this.cur = -1;
    this.projKey = '';
    this.resetView();
  }

  setMarks(marks) {
    this.marks = marks || [];
    this.request();
  }

  setArea(xmax, ymax, offX, offY) {
    const a = this.area;
    if (a.xmax === xmax && a.ymax === ymax && a.offX === offX
        && a.offY === offY) return;
    this.area = { xmax, ymax, offX, offY };
    this.request();
  }

  setState(tool, filePos, active, finished) {
    this.finished = !!finished;
    this.tool = tool;
    this.filePos = filePos;
    this.active = active;
    this.cur = this.currentSeg();
    this.request();
  }

  setView(view) {
    this.view = view;
    const v = view === '3d' ? VIEW_3D : { yaw: 0, pitch: 0 };
    this.yaw = v.yaw;
    this.pitch = v.pitch;
    this.resetView();
  }

  setFollow(on) {
    this.follow = on;
    this.resetView();
  }

  resetView() {
    this.zoom = 1;
    this.pan = [0, 0];
    this.request();
  }

  // Zoom by factor f keeping the screen point (mx, my) in place
  zoomBy(f, mx, my) {
    const r = this.cv.getBoundingClientRect();
    if (mx === undefined) { mx = r.width / 2; my = r.height / 2; }
    const t = this.transform(r.width, r.height);
    const nz = Math.min(200, Math.max(0.2, this.zoom * f));
    f = nz / this.zoom;
    this.pan[0] += (mx - t.ox) * (1 - f);
    this.pan[1] += (my - t.oy) * (1 - f);
    this.zoom = nz;
    this.request();
  }

  // Index of the segment being executed, -1 before the start
  currentSeg() {
    const p = this.prog;
    if (!p || !p.n) return -1;
    if (this.finished) return p.n;
    if (!this.active) return -1;
    const k = segAt(p, this.filePos);
    if (!this.tool) return Math.min(k, p.n - 1);
    return segNear(p, k, this.tool.x, this.tool.y, NEAR_BACK).index;
  }

  // Current part index (or the last finished one), -1 if none
  currentPart() {
    const p = this.prog;
    if (!p || this.cur < 0 || this.cur >= p.n) return -1;
    const sp = p.segPart[this.cur];
    if (sp >= 0) return sp;
    // On a rapid: the next part to cut
    for (let i = 0; i < p.parts.length; i++) {
      if (p.parts[i].first > this.cur) return i;
    }
    return p.parts.length - 1;
  }

  request() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  }

  // World (work mm) -> view plane (mm)
  project(x, y, z) {
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    const xr = x * c - y * s;
    const yr = x * s + y * c;
    return [xr, yr * Math.cos(this.pitch) + z * Math.sin(this.pitch)];
  }

  // Projected bounds of the program (or the machine area)
  viewBounds() {
    const a = this.area;
    const b = this.prog && this.prog.bounds;
    let box;
    let zr = [0, 0];
    if (b) {
      box = b;
      zr = this.prog.zRange;
    } else {
      box = [-a.offX, -a.offY, a.xmax - a.offX, a.ymax - a.offY];
    }
    const out = [Infinity, Infinity, -Infinity, -Infinity];
    for (const x of [box[0], box[2]]) {
      for (const y of [box[1], box[3]]) {
        for (const z of zr) {
          const [px, py] = this.project(x, y, z);
          out[0] = Math.min(out[0], px); out[1] = Math.min(out[1], py);
          out[2] = Math.max(out[2], px); out[3] = Math.max(out[3], py);
        }
      }
    }
    return out;
  }

  // View plane -> screen px transform
  transform(w, h) {
    const [x0, y0, x1, y1] = this.viewBounds();
    // Fit either beside the ring or below it, whichever is larger
    const m = this.margin;
    const dw = Math.max(1, x1 - x0);
    const dh = Math.max(1, y1 - y0);
    const boxes = [
      [PAD, m.top, w - 2 * PAD - m.right, h - m.top - m.bottom - PAD / 2],
      [PAD, m.ringBottom, w - 2 * PAD, h - m.ringBottom - m.bottom - PAD / 2],
    ];
    let box = boxes[0];
    let sc = 0;
    for (const bx of boxes) {
      const s = Math.min(Math.max(50, bx[2]) / dw, Math.max(50, bx[3]) / dh);
      if (s > sc) { sc = s; box = bx; }
    }
    let cx = (x0 + x1) / 2;
    let cy = (y0 + y1) / 2;
    if (this.follow && this.tool) {
      sc *= FOLLOW_ZOOM;
      [cx, cy] = this.project(this.tool.x, this.tool.y, this.tool.z || 0);
    }
    sc *= this.zoom;
    const ox = box[0] + box[2] / 2 - cx * sc + this.pan[0];
    const oy = box[1] + box[3] / 2 + cy * sc + this.pan[1];
    return { sc, ox, oy };
  }

  colors() {
    const s = getComputedStyle(document.documentElement);
    const c = (n) => s.getPropertyValue(n).trim();
    return { line: c('--line'), todo: c('--path-todo'),
             rapid: c('--path-rapid'), done: c('--path-done'),
             cur: c('--orange'), origin: c('--green'), z: c('--accent'),
             text: c('--muted') };
  }

  // Projected segment ends, recomputed when the view angles change
  projected() {
    const p = this.prog;
    const key = this.yaw + ',' + this.pitch + ',' + (p ? p.n : 0);
    if (key === this.projKey) return this.proj;
    this.projKey = key;
    if (!p) { this.proj = null; return null; }
    const out = new Float32Array(p.n * 4);
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    for (let i = 0; i < p.n; i++) {
      for (let k = 0; k < 2; k++) {
        const x = p.seg[i * 4 + k * 2];
        const y = p.seg[i * 4 + k * 2 + 1];
        const z = p.segZ[i * 2 + k];
        out[i * 4 + k * 2] = x * c - y * s;
        out[i * 4 + k * 2 + 1] = (x * s + y * c) * cp + z * sp;
      }
    }
    this.proj = out;
    return out;
  }

  draw() {
    const cv = this.cv;
    const r = cv.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(r.width * dpr);
    const H = Math.round(r.height * dpr);
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const t = this.transform(r.width, r.height);
    const col = this.colors();
    this.projected();
    const key = [W, H, t.sc, t.ox, t.oy, col.todo, col.done, this.projKey]
      .join(',');
    if (key !== this.baseKey) {
      this.baseKey = key;
      this.renderBase(W, H, dpr, t, col);
      this.doneTo = 0;
      this.clearDone(W, H);
    }
    this.renderDone(dpr, t, col);
    const ctx = cv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(this.base, 0, 0);
    ctx.drawImage(this.done, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawArea(ctx, t, col);
    this.drawCurrentPart(ctx, t, col);
    this.drawOrigin(ctx, t, col);
    this.drawMarks(ctx, t, col);
    this.drawTool(ctx, t, col);
  }

  // Resume point: the place where the machine stopped (cross) and where the
  // continuation starts (diamond)
  drawMarks(ctx, t, col) {
    ctx.font = '13px "JetBrains Mono", monospace';
    for (const m of this.marks) {
      const [x, y] = this.pt(t, m.x, m.y, 0);
      ctx.lineWidth = 3;
      ctx.strokeStyle = m.kind === 'stop' ? '#ff9f1a' : '#2ecc71';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      if (m.kind === 'stop') {
        ctx.moveTo(x - 9, y - 9); ctx.lineTo(x + 9, y + 9);
        ctx.moveTo(x + 9, y - 9); ctx.lineTo(x - 9, y + 9);
      } else {
        ctx.moveTo(x, y - 11); ctx.lineTo(x + 11, y);
        ctx.lineTo(x, y + 11); ctx.lineTo(x - 11, y);
        ctx.closePath();
      }
      ctx.stroke();
      if (m.label) ctx.fillText(m.label, x + 15, y - 10);
    }
  }

  pathSegs(ctx, t, from, to, cutOnly, rapidOnly) {
    const p = this.prog;
    const s = this.proj;
    if (!s) return;
    ctx.beginPath();
    let lx = NaN;
    let ly = NaN;
    for (let i = from; i < to; i++) {
      const cut = p.segCut[i];
      if ((cutOnly && !cut) || (rapidOnly && cut)) continue;
      const x0 = t.ox + s[i * 4] * t.sc;
      const y0 = t.oy - s[i * 4 + 1] * t.sc;
      if (x0 !== lx || y0 !== ly) ctx.moveTo(x0, y0);
      lx = t.ox + s[i * 4 + 2] * t.sc;
      ly = t.oy - s[i * 4 + 3] * t.sc;
      ctx.lineTo(lx, ly);
    }
    ctx.stroke();
  }

  renderBase(W, H, dpr, t, col) {
    const b = this.base;
    b.width = W;
    b.height = H;
    const ctx = b.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!this.prog || !this.prog.n) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = col.rapid;
    ctx.lineWidth = 1;
    this.pathSegs(ctx, t, 0, this.prog.n, false, true);
    ctx.setLineDash([]);
    ctx.strokeStyle = col.todo;
    ctx.lineWidth = 2;
    this.pathSegs(ctx, t, 0, this.prog.n, true, false);
  }

  clearDone(W, H) {
    this.done.width = W;
    this.done.height = H;
  }

  renderDone(dpr, t, col) {
    const p = this.prog;
    const to = (p && this.cur >= 0) ? this.cur : 0;
    if (to < this.doneTo) {
      this.clearDone(this.done.width, this.done.height);
      this.doneTo = 0;
    }
    if (!p || to <= this.doneTo) return;
    const ctx = this.done.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = col.done;
    ctx.lineWidth = 3;
    this.pathSegs(ctx, t, this.doneTo, to, true, false);
    this.doneTo = to;
  }

  pt(t, x, y, z) {
    const [px, py] = this.project(x, y, z || 0);
    return [t.ox + px * t.sc, t.oy - py * t.sc];
  }

  drawArea(ctx, t, col) {
    const a = this.area;
    const x0 = -a.offX;
    const y0 = -a.offY;
    const x1 = a.xmax - a.offX;
    const y1 = a.ymax - a.offY;
    ctx.strokeStyle = col.line;
    ctx.lineWidth = 2;
    ctx.setLineDash([]);
    ctx.beginPath();
    const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(
      ([x, y]) => this.pt(t, x, y, 0));
    ctx.moveTo(c[0][0], c[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(c[i][0], c[i][1]);
    ctx.closePath();
    ctx.stroke();
  }

  drawCurrentPart(ctx, t, col) {
    const pi = this.currentPart();
    if (pi < 0) return;
    const pt = this.prog.parts[pi];
    ctx.strokeStyle = col.cur;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.35;
    this.pathSegs(ctx, t, pt.first, pt.last + 1, true, false);
    ctx.globalAlpha = 1;
    // Cut part so far in full colour
    const upto = Math.min(this.cur, pt.last + 1);
    if (upto > pt.first) this.pathSegs(ctx, t, pt.first, upto, true, false);
    // Frame around the part (top view only)
    if (this.pitch !== 0 || this.yaw !== 0) return;
    const m = 8;
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1;
    ctx.strokeRect(t.ox + pt.minX * t.sc - m, t.oy - pt.maxY * t.sc - m,
                   (pt.maxX - pt.minX) * t.sc + 2 * m,
                   (pt.maxY - pt.minY) * t.sc + 2 * m);
    ctx.setLineDash([]);
  }

  drawOrigin(ctx, t, col) {
    const len = 30 / t.sc;
    const o = this.pt(t, 0, 0, 0);
    ctx.lineWidth = 2;
    ctx.strokeStyle = col.origin;
    ctx.beginPath();
    for (const [x, y] of [[len, 0], [0, len]]) {
      const e = this.pt(t, x, y, 0);
      ctx.moveTo(o[0], o[1]);
      ctx.lineTo(e[0], e[1]);
    }
    ctx.stroke();
    if (this.pitch > 0) {
      const e = this.pt(t, 0, 0, len);
      ctx.strokeStyle = col.z;
      ctx.beginPath();
      ctx.moveTo(o[0], o[1]);
      ctx.lineTo(e[0], e[1]);
      ctx.stroke();
    }
  }

  drawTool(ctx, t, col) {
    if (!this.tool) return;
    const z = this.tool.z || 0;
    const [x, y] = this.pt(t, this.tool.x, this.tool.y, z);
    // 3D: height of the torch above the work zero
    if (this.pitch > 0) {
      const [bx, by] = this.pt(t, this.tool.x, this.tool.y, 0);
      ctx.strokeStyle = col.cur;
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.ellipse(bx, by, 8, 8 * Math.cos(this.pitch), 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = col.text;
      ctx.font = '12px "JetBrains Mono", monospace';
      ctx.fillText('Z ' + z.toFixed(1), x + 16, y - 10);
    }
    ctx.fillStyle = col.cur;
    ctx.strokeStyle = col.cur;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 20, y); ctx.lineTo(x - 15, y);
    ctx.moveTo(x + 15, y); ctx.lineTo(x + 20, y);
    ctx.moveTo(x, y - 20); ctx.lineTo(x, y - 15);
    ctx.moveTo(x, y + 15); ctx.lineTo(x, y + 20);
    ctx.stroke();
  }

  // Mouse: wheel zoom, drag = pan (top view) or rotate (3D view; right
  // button or Shift pans), double click = fit. Touch: one finger like the
  // mouse drag, two fingers pinch zoom and pan.
  bindPointer() {
    const cv = this.cv;
    const pts = new Map();
    let last = null;
    cv.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const r = cv.getBoundingClientRect();
      this.zoomBy(ev.deltaY < 0 ? 1.2 : 1 / 1.2, ev.clientX - r.left,
                  ev.clientY - r.top);
    }, { passive: false });
    cv.addEventListener('contextmenu', (ev) => ev.preventDefault());
    const gesture = () => {
      const a = [...pts.values()];
      if (a.length >= 2) {
        return { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2,
                 d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) };
      }
      return a.length ? { x: a[0].x, y: a[0].y, d: 0 } : null;
    };
    cv.addEventListener('pointerdown', (ev) => {
      cv.setPointerCapture(ev.pointerId);
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      last = gesture();
      last.pan = ev.button === 2 || ev.shiftKey;
    });
    cv.addEventListener('pointermove', (ev) => {
      if (!pts.has(ev.pointerId)) return;
      pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const g = gesture();
      if (!g || !last) return;
      const dx = g.x - last.x;
      const dy = g.y - last.y;
      if (pts.size >= 2) {
        const r = cv.getBoundingClientRect();
        if (last.d > 0 && g.d > 0) {
          this.zoomBy(g.d / last.d, g.x - r.left, g.y - r.top);
        }
        this.pan[0] += dx;
        this.pan[1] += dy;
      } else if (this.view === '3d' && !last.pan) {
        this.yaw += dx * 0.008;
        this.pitch = Math.min(89 * DEG, Math.max(0, this.pitch + dy * 0.008));
      } else {
        this.pan[0] += dx;
        this.pan[1] += dy;
      }
      last = Object.assign(g, { pan: last.pan });
      this.request();
    });
    const up = (ev) => {
      pts.delete(ev.pointerId);
      last = gesture();
      if (last) last.pan = false;
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('dblclick', () => this.resetView());
  }
}
