// Unimo Studio: the live 3D view of Operation in the Profile mode. It shows
// the table, the bar, the chuck and the torch where the MACHINE is (manual
// move, dry run and burning); the bar turns with axis A. It only reads the
// state of the machine and draws: it sends NOTHING.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { Camera, draw } from './scene3d.js';
import { across } from './bar-geo.js';
import { setupOf } from './profile-sim.js';

const RAD = Math.PI / 180;
const COL_DONE = '#4cd964';
const COL_CUR = '#ffb020';
const COL_TODO = '#6aa9ff';

// the index of the plan cut (the line "; plan: N") that the position in the
// text of the program lies in; -1 before the first one
export function planAt(text, pos) {
  let off = 0;
  let cur = -1;
  for (const l of String(text || '').split('\n')) {
    if (off > pos) break;
    if (l.startsWith('; plan: ')) cur = Number(l.slice(8));
    off += l.length + 1;
  }
  return cur;
}

export class ProfileLive {
  // ctx: api, sim (ProfileRun), burn() -> BurnPanel
  constructor(ctx) {
    this.ctx = ctx;
    this.follow = false;     // follow the torch (on while a program runs)
    this.labels = false;     // the labels of the scene (off by default)
    this.cams = { all: new Camera({ yaw: -24, pitch: 38 }),
      torch: new Camera({ yaw: -32, pitch: 28 }) };
    this.pans = { all: { x: 0, y: 0 }, torch: { x: 0, y: 0 } };
    this.cache = null;
    this.pts = new Map();
    this.wasBurning = false;
    this.last = null;
  }

  axis() {
    const st = this.ctx.api.status || {};
    const k = Object.keys(st).find((n) => /^cnc_axis /.test(n)
      && st[n].role === 'rotary_a');
    return k ? st[k] : null;
  }

  // what the machine does now: torch, A, the bar offset, the cuts
  state(pi) {
    const st = this.ctx.api.status || {};
    const th = st.toolhead || {};
    const mr = st.motion_report || {};
    const lp = mr.live_position || th.position || [0, 0, 0];
    const ax = this.axis() || {};
    const a = ax.path && lp.length > 4 ? lp[4] : (ax.position || 0);
    const tl = st[this.ctx.api.toolName ? this.ctx.api.toolName() : ''] || {};
    const sim = this.ctx.sim;
    const b = (this.ctx.burn() || {}).burn;
    const stages = sim.tl ? sim.tl.stages : [];
    const phase = b ? b.phase : 'idle';
    const stageNo = b ? b.stage : 1;
    // the bar was pushed before the touch of the next stage
    const idx = Math.max(0, Math.min(stages.length - 1,
      phase === 'touch' || phase === 'level' ? stageNo : stageNo - 1));
    const s0 = stages[idx] ? stages[idx].s0 : 0;
    // the cuts that are done and the one that burns
    const done = new Set();
    let cur = -1;
    const cutsOf = (no) => (stages.find((x) => x.no === no) || { cuts: [] })
      .cuts;
    const last = pi.bar.cuts.length;
    if (phase === 'done') for (let i = 0; i < last; i++) done.add(i);
    else {
      const upto = phase === 'push' || phase === 'touch' || phase === 'level'
        ? stageNo : stageNo - 1;
      stages.filter((x) => x.no <= upto).forEach((x) => x.cuts.forEach(
        (i) => done.add(i)));
      if (phase === 'burning' || phase === 'interrupted') {
        const sd = st.virtual_sdcard || {};
        const text = ((this.ctx.burn() || {}).texts || {})[stageNo] || '';
        cur = planAt(text, sd.file_position || 0);
        for (const i of cutsOf(stageNo)) if (i < cur) done.add(i);
        if (phase === 'interrupted') cur = -1;
      }
    }
    return { x: lp[0] || 0, y: lp[1] || 0, z: lp[2] || 0, a, s: s0, done,
      cur, lit: !!(tl && tl.output === 1), burning: phase === 'burning' };
  }

  // the machine geometry that the program was made for
  geo() {
    const g = (this.axis() || {}).geometry || {};
    const patch = {};
    if (Number.isFinite(g.axis_height)) {
      patch.axisH = g.axis_height + (g.table_z || 0);
    }
    if (Number.isFinite(g.axis_y) && g.axis_y > 0) patch.y = g.axis_y;
    return patch;
  }

  scene(pi, ex) {
    const patch = this.geo();
    const sim = this.ctx.sim;
    const key = JSON.stringify([sim.key, patch, Math.round(ex * 5),
      this.labels]);
    if (this.cache && this.cache.key === key) return this.cache;
    const sc = sim.sceneWith(pi, ex, patch);
    sc.items = sc.items.filter((it) => this.labels || (!it.text && !it.lbl));
    sc.key = key;
    this.cache = sc;
    return sc;
  }

  // ---- one frame ---------------------------------------------------------
  frame(cv) {
    const sim = this.ctx.sim;
    const pi = sim.prepare();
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
    if (!pi || !sim.tl) {
      ctx.clearRect(0, 0, w, h);
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillStyle = '#9aa3ae';
      ctx.textAlign = 'center';
      ctx.fillText(t('sim_none'), w / 2, h / 2);
      return;
    }
    const kind = this.follow ? 'torch' : 'all';
    const cam = this.cams[kind];
    const st = this.state(pi);
    const tb = sim.table();
    const o = setupOf(Object.assign({}, sim.setup));
    const D = across(pi.recs[0]);
    const dir = o.side === 'left' ? -1 : 1;
    const TX = tb.x || 3000;
    const TY = tb.y || 1500;
    const xf0 = dir > 0 ? o.margin : TX - o.margin;
    const barEnd = xf0 + dir * (pi.bar.length + 160);
    const x0 = Math.min(0, TX, barEnd);
    const x1 = Math.max(0, TX, barEnd);
    const g = this.geo();
    const z0 = g.axisH !== undefined ? g.axisH : o.axisH;
    const y0 = g.y !== undefined ? g.y : (sim.setup.y || TY / 2);
    // the cross size is enlarged on the whole table so that the bar and its
    // turning can be seen (marked on the picture); near the torch it is true
    let ex = 1;
    if (!this.follow) {
      const ppm = (w - 24) / ((x1 - x0) * Math.max(0.2,
        Math.cos(cam.yaw * RAD)));
      ex = Math.max(1, Math.min(8, 13 / (ppm * D * cam.zoom)));
    }
    const sc = this.scene(pi, ex);
    const mp = sc.mp;
    // the torch where the machine is (the heights above the axis are
    // enlarged together with the bar)
    const tipX = st.x;
    const tipY = y0 + (st.y - y0) * ex;
    const tipZ = z0 + (st.z - z0) * ex;
    if (this.follow) {
      cam.fit([[tipX - 300, y0 - 240, 0], [tipX + 300, y0 + 240, 0],
        [tipX, y0, Math.max(tipZ + 140, z0 + D / 2 + 140)]], w, h, 10,
      false);
    } else {
      cam.fit([[x0, 0, 0], [x1, 0, 0], [x0, TY, 0], [x1, TY, 0],
        [xf0, TY / 2, z0 + 260], [barEnd, TY / 2 - 260, z0 + 260],
        [tipX, tipY, tipZ + 150]], w, h, 12, false);
    }
    const pan = this.pans[kind];
    cam.panX = pan.x;
    cam.panY = pan.y;
    // the cuts: done (green), the one that burns (orange), the rest (blue)
    const items = sc.items.map((it) => {
      if (it.kind !== 'plan') return it;
      const d = st.done.has(it.cutIdx);
      const c = st.cur === it.cutIdx;
      return Object.assign({}, it, { stroke: d ? COL_DONE : c ? COL_CUR
        : COL_TODO, w: c ? 4 : d ? 3 : 2, dash: d || c ? undefined : [4, 3] });
    });
    const tokCut = new Map();
    pi.bar.cuts.forEach((c, ci) => { if (c.tok) tokCut.set(c.tok, ci); });
    const stageS = (ci) => {
      const stg = sim.tl.stages.find((x) => x.cuts.includes(ci));
      return stg ? stg.s0 : 0;
    };
    const rmax = D / 2 * ex;
    const xf = (p, it) => {
      if (!it.bar) return p;
      if (it.tok && st.done.has(tokCut.get(it.tok))) {
        // a burned piece lies on the table where it fell
        const q = mp.bar(p, stageS(tokCut.get(it.tok)), 0);
        return [q[0], q[1], q[2] - (mp.z0 - rmax)];
      }
      if (it.nospin) return mp.bar(p, st.s, 0);
      return mp.bar(p, st.s, st.a);
    };
    // on the whole table the torch is enlarged so that it can be seen
    const tk = Math.max(1, Math.min(14, 7 / (20 * cam.scale * cam.zoom)));
    this.torchItems(items, tipX, tipY, tipZ, st.lit, tk);
    draw(ctx, w, h, cam, items, { simple: false, xf });
    this.last = { x: tipX, y: tipY, z: tipZ };
    if (ex > 1.05) {
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillStyle = '#aeb7c2';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(t('sim_exag').replace('{k}', ex.toFixed(1)), 10, h - 8);
    }
  }

  // a big bright torch, drawn after everything else (never behind the bar)
  torchItems(items, X, Y, Z, lit, k) {
    const B = 1e6;
    const ring = (r, z, n) => {
      const out = [];
      for (let j = 0; j < n; j++) {
        const a = 2 * Math.PI * j / n;
        out.push([X + r * k * Math.cos(a), Y + r * k * Math.sin(a), z]);
      }
      return out;
    };
    const lo = ring(4, Z, 12);
    const hi = ring(20, Z + 90 * k, 12);
    for (let i = 0; i < 12; i++) {
      const i2 = (i + 1) % 12;
      items.push({ poly: [lo[i], lo[i2], hi[i2], hi[i]], fill: '#ff9a1f',
        stroke: '#fff2cc', w: 1, bias: B });
    }
    items.push({ line: [[X, Y, Z + 90 * k], [X, Y, Z + 260 * k]],
      stroke: '#ff9a1f', w: 14, bias: B });
    items.push({ line: [[X, Y, Z + 90 * k], [X, Y, Z + 260 * k]],
      stroke: '#fff2cc', w: 3, bias: B + 1 });
    items.push({ line: ring(16, Z, 24).concat([[X + 16 * k, Y, Z]]),
      stroke: '#ffe14d', w: 3, bias: B + 2 });
    if (lit) {
      items.push({ line: [[X, Y, Z], [X, Y, Z - 10]], stroke: '#8fd0ff',
        w: 5, bias: B + 3 });
    }
  }

  // ---- loop and events ------------------------------------------------------
  canvas() { return document.getElementById('plive-cv'); }

  draw() {
    const cv = this.canvas();
    if (!cv || !cv.clientWidth) return;
    // a running program turns the tracking on
    const b = (this.ctx.burn() || {}).burn;
    const burning = !!b && b.phase === 'burning';
    if (burning && !this.wasBurning) this.follow = true;
    this.wasBurning = burning;
    try { this.frame(cv); } catch (e) {
      // a drawing problem must never break the screen
      console.error('live draw: ' + e.message);
    }
    this.buttons();
  }

  buttons() {
    const set = (id, on) => {
      const el = document.getElementById(id);
      if (el) {
        el.classList.toggle('b-accent', on);
        el.classList.toggle('b-dim', !on);
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    };
    set('plive-all', !this.follow);
    set('plive-follow', this.follow);
    set('plive-labels', this.labels);
  }

  bind() {
    const cv = this.canvas();
    if (!cv || cv.dataset.bound) return;
    cv.dataset.bound = '1';
    const kind = () => (this.follow ? 'torch' : 'all');
    let pinch = 0;
    const dist = () => {
      const a = [...this.pts.values()];
      return a.length < 2 ? 0 : Math.hypot(a[0][0] - a[1][0],
        a[0][1] - a[1][1]);
    };
    cv.addEventListener('pointerdown', (ev) => {
      this.pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
      cv.setPointerCapture(ev.pointerId);
      pinch = this.pts.size === 2 ? dist() : 0;
      ev.preventDefault();
    });
    cv.addEventListener('pointermove', (ev) => {
      if (!this.pts.has(ev.pointerId)) return;
      const old = this.pts.get(ev.pointerId);
      this.pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
      const cam = this.cams[kind()];
      const pan = this.pans[kind()];
      if (this.pts.size >= 2) {
        const d = dist();
        pan.x += (ev.clientX - old[0]) / 2;
        pan.y += (ev.clientY - old[1]) / 2;
        if (pinch > 0) cam.zoom = Math.max(0.4, Math.min(8, cam.zoom * d
          / pinch));
        pinch = d;
      } else if (ev.buttons & 6) {
        pan.x += ev.clientX - old[0];
        pan.y += ev.clientY - old[1];
      } else {
        cam.yaw += (ev.clientX - old[0]) * 0.4;
        cam.pitch = Math.max(5, Math.min(89, cam.pitch
          + (ev.clientY - old[1]) * 0.3));
      }
      this.cache = null;
      this.draw();
    });
    const up = (ev) => { this.pts.delete(ev.pointerId); pinch = 0; };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('contextmenu', (ev) => ev.preventDefault());
    cv.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const cam = this.cams[kind()];
      cam.zoom = Math.max(0.4, Math.min(8, cam.zoom
        * (ev.deltaY < 0 ? 1.15 : 0.87)));
      this.cache = null;
      this.draw();
    }, { passive: false });
    for (const [id, fn] of [['plive-all', () => { this.follow = false; }],
      ['plive-follow', () => { this.follow = true; }],
      ['plive-labels', () => { this.labels = !this.labels; }]]) {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('click', () => {
          fn();
          this.pans = { all: { x: 0, y: 0 }, torch: { x: 0, y: 0 } };
          for (const c of Object.values(this.cams)) c.zoom = 1;
          this.cache = null;
          this.draw();
        });
      }
    }
  }
}
