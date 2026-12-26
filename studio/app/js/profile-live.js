// Unimo Studio: the live 3D view of Operation in the Profile mode. It shows
// the table, the bar, the chuck and the torch where the MACHINE is (manual
// move, dry run and burning); the bar turns with axis A. It only reads the
// state of the machine and draws: it sends NOTHING.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { MachineView } from './machine-view.js';
import { across } from './bar-geo.js';
import { setupOf } from './profile-sim.js';
import { plateFrame } from './plate-live.js';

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
    this.mv = new MachineView({ assets: ctx.assets,
      canvas: () => document.getElementById('plive-cv'),
      glCanvas: () => document.getElementById('gl-cv'),
      saved: ctx.savedView });
    this.labels = false;     // the labels of the scene (off by default)
    this.cache = null;
    this.wasBurning = false;
    this.last = null;
  }

  // follow the torch (on while a program runs)
  get follow() { return this.mv.follow; }

  set follow(on) { if (on !== this.mv.follow) this.mv.setFollow(on); }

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
    const m = this.ctx.machine ? this.ctx.machine() : null;
    if (m && m.saved && m.profile.axes.a) {
      // the machine settings, not the core, say where the axis of the bar is
      return { axisH: m.profile.axes.a.pivot.z, y: m.profile.axes.a.pivot.y };
    }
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
    const sc = sim.sceneWith(pi, ex, patch, true);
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
    if (!pi || !sim.tl) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(w * dpr)
          || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillStyle = '#9aa3ae';
      ctx.textAlign = 'center';
      ctx.fillText(t('sim_none'), w / 2, h / 2);
      return;
    }
    const st = this.state(pi);
    const tb = sim.table();
    const o = setupOf(Object.assign({}, sim.setup));
    const D = across(pi.recs[0]);
    const dir = o.side === 'left' ? -1 : 1;
    const TX = tb.x || 3000;
    const TY = tb.y || 1500;
    const xf0 = dir > 0 ? o.margin : TX - o.margin;
    let barEnd = xf0 + dir * (pi.bar.length + 160);
    const jaw = this.ctx.machine ? this.ctx.machine() : null;
    if (dir < 0 && jaw && jaw.saved && jaw.profile.chuck) {
      // the part of the bar beyond the chuck is not shown
      barEnd = Math.max(barEnd, jaw.profile.chuck.jawEnd - 250);
    }
    const g = this.geo();
    const z0 = g.axisH !== undefined ? g.axisH : o.axisH;
    const y0 = g.y !== undefined ? g.y : (sim.setup.y || TY / 2);
    // everything is to scale (the machine is drawn with the bar)
    const ex = 1;
    const sc = this.scene(pi, ex);
    const mp = sc.mp;
    const tipX = st.x;
    const tipY = st.y;
    const tipZ = st.z;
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
    const cam = this.mv.cams[this.mv.kind()];
    const tk = this.mv.usesModel() && !this.follow ? 1
      : Math.max(1, Math.min(14, 7 / (20 * cam.scale * cam.zoom)));
    this.torchItems(items, tipX, tipY, tipZ, st.lit, tk);
    this.mv.frame({ items, xf, pos: { x: tipX, y: tipY, z: tipZ, a: st.a },
      fitAll: [[xf0, y0, z0 + 260], [barEnd, y0 - 260, z0 + 260],
        [tipX, tipY, tipZ + 150]],
      fitTorch: [[tipX - 300, y0 - 240, 0], [tipX + 300, y0 + 240, 0],
        [tipX, y0, Math.max(tipZ + 140, z0 + D / 2 + 140)]] });
    this.last = { x: tipX, y: tipY, z: tipZ };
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
    try {
      if (this.ctx.plateMode && this.ctx.plateMode()) plateFrame(this, cv);
      else this.frame(cv);
    } catch (e) {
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
    this.mv.bind(() => this.draw());
    for (const [id, fn] of [['plive-all', () => this.mv.setFollow(false)],
      ['plive-follow', () => this.mv.setFollow(true)],
      ['plive-labels', () => { this.labels = !this.labels; }],
      ['plive-saveview', () => this.saveView()],
      ['plive-resetview', () => this.mv.resetView()]]) {
      const el = document.getElementById(id);
      if (el && !el.dataset.bound) {
        el.dataset.bound = '1';
        el.addEventListener('click', () => {
          fn();
          this.cache = null;
          this.draw();
        });
      }
    }
  }

  saveView() {
    const v = this.mv.saveView();
    if (this.ctx.saveView) this.ctx.saveView(v);
  }
}
