// Unimo Studio: G-code preview (top view)
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Layers: a cached base image of the whole path (rapids + cuts to do), a
// cached overlay with the finished cuts (extended incrementally) and, per
// frame, the current part, the tool marker and the work origin.
import { segAt, segNear } from './gcode.js';

const PAD = 60;            // px around the fitted drawing
const FOLLOW_ZOOM = 4;     // zoom factor relative to "fit" when following
const NEAR_BACK = 400;     // segments searched back from the read position

export class Preview {
  constructor(canvas) {
    this.cv = canvas;
    this.prog = null;
    this.area = { xmax: 300, ymax: 300, offX: 0, offY: 0 };
    this.tool = null;          // work coordinates {x, y}
    this.filePos = 0;
    this.active = false;       // a job is running from this program
    this.finished = false;     // the job of this program has completed
    this.mode = 'fit';         // fit | follow
    this.zoom = 1;             // user zoom on top of the mode
    this.pan = [0, 0];         // user pan in px
    this.cur = -1;             // current segment index
    this.base = document.createElement('canvas');
    this.done = document.createElement('canvas');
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
    this.resetView();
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

  setMode(mode) {
    this.mode = mode;
    this.resetView();
  }

  resetView() {
    this.zoom = 1;
    this.pan = [0, 0];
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

  // World (work mm) -> screen px transform
  transform(w, h) {
    const a = this.area;
    const b = this.prog && this.prog.bounds;
    let x0;
    let y0;
    let x1;
    let y1;
    if (b) {
      [x0, y0, x1, y1] = b;
    } else {
      x0 = -a.offX; y0 = -a.offY; x1 = a.xmax - a.offX; y1 = a.ymax - a.offY;
    }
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
    if (this.mode === 'follow' && this.tool) {
      sc *= FOLLOW_ZOOM;
      cx = this.tool.x;
      cy = this.tool.y;
    }
    sc *= this.zoom;
    const ox = box[0] + box[2] / 2 - cx * sc + this.pan[0];
    const oy = box[1] + box[3] / 2 + cy * sc + this.pan[1];
    return { sc, ox, oy };
  }

  colors() {
    const s = getComputedStyle(document.documentElement);
    const c = (n) => s.getPropertyValue(n).trim();
    return { line: c('--line'), todo: c('--path-todo'), rapid: c('--path-rapid'),
             done: c('--path-done'), cur: c('--orange'), origin: c('--green'),
             text: c('--muted') };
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
    const key = [W, H, t.sc, t.ox, t.oy, col.todo, col.done,
                 this.prog ? this.prog.n : 0].join(',');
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
    this.drawTool(ctx, t, col);
  }

  pathSegs(ctx, t, from, to, cutOnly, rapidOnly) {
    const p = this.prog;
    const s = p.seg;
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

  drawArea(ctx, t, col) {
    const a = this.area;
    ctx.strokeStyle = col.line;
    ctx.lineWidth = 2;
    ctx.setLineDash([]);
    ctx.strokeRect(t.ox - a.offX * t.sc, t.oy - (a.ymax - a.offY) * t.sc,
                   a.xmax * t.sc, a.ymax * t.sc);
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
    // Frame around the part
    const m = 8;
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1;
    ctx.strokeRect(t.ox + pt.minX * t.sc - m, t.oy - pt.maxY * t.sc - m,
                   (pt.maxX - pt.minX) * t.sc + 2 * m,
                   (pt.maxY - pt.minY) * t.sc + 2 * m);
    ctx.setLineDash([]);
  }

  drawOrigin(ctx, t, col) {
    ctx.strokeStyle = col.origin;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(t.ox, t.oy);
    ctx.lineTo(t.ox + 30, t.oy);
    ctx.moveTo(t.ox, t.oy);
    ctx.lineTo(t.ox, t.oy - 30);
    ctx.stroke();
  }

  drawTool(ctx, t, col) {
    if (!this.tool) return;
    const x = t.ox + this.tool.x * t.sc;
    const y = t.oy - this.tool.y * t.sc;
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

  // Mouse wheel zoom, drag to pan, double click to reset; two-finger
  // pinch is left to a later part.
  bindPointer() {
    const cv = this.cv;
    let drag = null;
    cv.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const f = ev.deltaY < 0 ? 1.2 : 1 / 1.2;
      const r = cv.getBoundingClientRect();
      const t = this.transform(r.width, r.height);
      const mx = ev.clientX - r.left;
      const my = ev.clientY - r.top;
      // Keep the point under the cursor in place
      this.pan[0] += (mx - t.ox) * (1 - f);
      this.pan[1] += (my - t.oy) * (1 - f);
      this.zoom *= f;
      this.request();
    }, { passive: false });
    cv.addEventListener('pointerdown', (ev) => {
      drag = { x: ev.clientX, y: ev.clientY, pan: this.pan.slice() };
      cv.setPointerCapture(ev.pointerId);
    });
    cv.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      this.pan = [drag.pan[0] + ev.clientX - drag.x,
                  drag.pan[1] + ev.clientY - drag.y];
      this.request();
    });
    for (const n of ['pointerup', 'pointercancel']) {
      cv.addEventListener(n, () => { drag = null; });
    }
    cv.addEventListener('dblclick', () => this.resetView());
  }
}
