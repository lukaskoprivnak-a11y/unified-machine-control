// Unimo Studio: the whole table with the bar in 3D and the simulation of
// burning profiles (Operation and the Export card of Prepare, Profile
// mode). It only draws and computes on this device: it sends NOTHING to the
// machine.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { dec, fix } from './fmt.js';
import { Camera, draw, meshItems } from './scene3d.js';
import { piecesOf, pieceMesh, plainMesh, across } from './bar-geo.js';
import { section, endShift } from './cam-bar.js';
import { timeline, stateAt, checkSetup, setupOf, speedWarnings, supportHits,
  parseSupports, SIM_DEFAULTS }
  from './profile-sim.js';
import { simpleView } from './view-mode.js';
import { COLORS } from './layout-view.js';
import { barSide, chuckXLimit } from './machine-profile.js';

const KEY = 'prof_run';
const LOCAL = 'unimo_prof_run';
const SPEEDS = [1, 5, 20, 100];
const RAD = Math.PI / 180;
const CV_H = 300;

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

const clock = (s) => {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
};

export class ProfileRun {
  // ctx: esc, store, table() -> {x, y, z}; prep: Prepare (profile.cut)
  constructor(ctx, prep) {
    this.ctx = ctx;
    this.prep = prep;
    this.bi = 0;
    this.T = 0;
    this.playing = false;
    this.speed = 5;
    this.view = 'over'; // the one picture: 'over' = whole bar, 'torch'
    this.cams = { over: new Camera({ yaw: -24, pitch: 38 }),
      torch: new Camera({ yaw: -32, pitch: 24 }) };
    this.pans = { over: { x: 0, y: 0 }, torch: { x: 0, y: 0 } };
    this.caches = {};
    this.ov = {};              // the fields the user changed (kept)
    this.setup = this.loadSetup();
    this.tl = null;
    this.key = '';
    this.raf = 0;
    this.last = 0;
    this.pts = new Map();
  }

  // ---- stored set-up ------------------------------------------------------
  loadSetup() {
    let v = null;
    try { v = JSON.parse(localStorage.getItem(LOCAL) || 'null'); } catch (e) {
      v = null;
    }
    const s = this.ctx.store.get(KEY, null);
    if (s && s.v === 1) v = s.setup;
    // only what differs from the defaults is the user's own: the rest
    // follows the machine (geometry of the core)
    this.ov = {};
    for (const [k, x] of Object.entries(v || {})) {
      if (x !== SIM_DEFAULTS[k]) this.ov[k] = x;
    }
    return Object.assign({}, SIM_DEFAULTS, this.ov);
  }

  // The machine's own values (geometry of the rotary axis, kept by the
  // core) are the defaults of the set-up; a value the user changed stays
  applyGeo() {
    this.applyMachine();
    const g = this.ctx.geo ? this.ctx.geo() : null;
    if (!g) return;
    const map = { axisH: g.axis_height, y: g.axis_y,
      chuckBore: g.chuck_bore, chuckX: g.chuck_x, chuckR: g.chuck_radius,
      gap: g.keepout_gap };
    for (const [k, v] of Object.entries(map)) {
      if (this.ov[k] === undefined && Number.isFinite(v) && v > 0) {
        this.setup[k] = v;
      }
    }
    // the torch reaches X keepout_xmax: the burning window ends there
    if (g.keepout_xmax > 0) this.setup.xmax = g.keepout_xmax;
    if (this.ov.window === undefined && g.keepout_xmax > 0) {
      this.setup.window = Math.max(0, g.keepout_xmax
        - (this.ov.margin === undefined ? this.setup.margin
          : this.ov.margin));
    }
  }

  // The profile of the machine (Settings -> Machine), when the user saved
  // one: the side of the chuck, the pivot of the bar and the least X.
  // A value the user changed stays.
  applyMachine() {
    const m = this.ctx.machine ? this.ctx.machine() : null;
    if (!m || !m.saved) return;
    const p = m.profile;
    const a = p.axes.a;
    if (!a) return;
    if (this.ov.side === undefined) this.setup.side = barSide(p);
    if (this.ov.axisH === undefined) this.setup.axisH = a.pivot.z;
    if (this.ov.y === undefined) this.setup.y = a.pivot.y;
    const left = this.setup.side === 'left';
    this.setup.xmin = left ? chuckXLimit(p, this.setup.gap) || 0 : 0;
    if (left) {
      this.setup.xmax = 0;
      if (this.ov.window === undefined) {
        this.setup.window = Math.max(0, p.table.x - this.setup.margin
          - this.setup.xmin);
      }
    }
  }

  async saveSetup() {
    try {
      localStorage.setItem(LOCAL, JSON.stringify(Object.assign({},
        SIM_DEFAULTS, this.ov)));
    } catch (e) { /* this page only */ }
    try {
      await this.ctx.store.set(KEY, { v: 1, setup: Object.assign({},
        SIM_DEFAULTS, this.ov) });
    } catch (e) { /* an operator cannot write the store: kept locally */ }
  }

  table() {
    const tb = this.ctx.table ? this.ctx.table() : { x: 0, y: 0, z: 0 };
    const m = this.ctx.machine ? this.ctx.machine() : null;
    if (m && m.saved) {
      // the ranges come from the machine settings, never from a picture
      const z = m.profile.axes.z;
      return { x: m.profile.table.x, y: m.profile.table.y,
        z: z.max - z.min, known: true };
    }
    return { x: tb.x || 0, y: tb.y || 0, z: tb.z || 0, known: !!(tb.x
      && tb.y) };
  }

  // ---- data -----------------------------------------------------------------
  planInfo() {
    const cut = this.prep.profile.cut;
    const plan = this.prep.profile.lay.current();
    if (!plan.ok || !plan.bars.length) return null;
    this.bi = Math.max(0, Math.min(this.bi, plan.bars.length - 1));
    const bar = plan.bars[this.bi];
    const recs = cut.records();
    const used = recs.filter((r) => bar.cuts.some((c) => c.part === r.id));
    return { plan, bar, recs: used.length ? used : recs };
  }

  prepare() {
    this.applyGeo();
    const pi = this.planInfo();
    if (!pi) { this.tl = null; return null; }
    const rows = this.prep.profile.torchRows();
    const tb = this.table();
    const setup = Object.assign({}, this.setup, tb.z ? { zTravel: tb.z }
      : {});
    const key = JSON.stringify([pi.bar.tokens, pi.bar.cuts.map((c) => c.to),
      setup, rows, tb]);
    if (key !== this.key) {
      this.key = key;
      this.tl = timeline(pi.bar, pi.recs, { setup, rows });
      this.warn = checkSetup(Object.assign({ y: tb.y / 2 }, setup,
        this.setup.y ? { y: this.setup.y } : {}), tb, pi.recs, pi.bar);
      this.warn = (this.warn || []).concat(speedWarnings(this.tl, setup));
      const hits = supportHits(this.tl, pi.bar, setup, tb);
      if (hits.length) {
        this.warn.push({ key: 'sim_w_support', args: {
          cuts: hits.map((h) => h.cut).join(', '),
          x: hits.map((h) => dec(h.support.x, 0)).filter((v, i, a) => a
            .indexOf(v) === i).join(', ') } });
      }
      this.caches = {};
      this.T = Math.min(this.T, this.tl.total);
    }
    return pi;
  }

  // ---- scene ----------------------------------------------------------------
  // the world position of a point of the bar frame
  mapper(setup, tb) {
    const dir = setup.side === 'left' ? -1 : 1;
    const xf0 = dir > 0 ? setup.margin : (tb.x || 3000) - setup.margin;
    const y0 = setup.y || (tb.y || 1500) / 2;
    const z0 = setup.axisH;
    return { dir, xf0, y0, z0,
      bar: (p, sAt, phi) => {
        const c = Math.cos(phi * RAD);
        const s = Math.sin(phi * RAD);
        return [xf0 + dir * (p[0] - sAt), y0 + p[1] * c - p[2] * s,
          z0 + p[1] * s + p[2] * c];
      } };
  }

  // the scene with other values of the set-up (the live view of Operation:
  // the geometry the core keeps)
  // layer: the table and the chuck are drawn by the machine view
  sceneWith(pi, ex, patch, layer) {
    const keep = this.setup;
    this.setup = Object.assign({}, keep, patch || {});
    this.layer = !!layer;
    try { return this.scene(pi, ex); } finally {
      this.setup = keep;
      this.layer = false;
    }
  }

  scene(pi, ex) {
    const o = setupOf(Object.assign({}, this.setup));
    const tb = this.table();
    const simple = simpleView();
    const mp = this.mapper(o, tb);
    const items = [];
    const recs = pi.recs;
    const bar = pi.bar;
    const col = new Map();
    pi.plan.groups.forEach((g) => g.parts.forEach((p, i) => col.set(p.id,
      COLORS[i % COLORS.length])));
    // the table
    const TX = tb.x || 3000;
    const TY = tb.y || 1500;
    if (!this.layer) {
      items.push({ poly: [[0, 0, 0], [TX, 0, 0], [TX, TY, 0], [0, TY, 0]],
        fill: '#2f343c', stroke: '#6b7280', w: 1.5, flat: true,
        bias: -1e9 });
      const slat = simple ? 0 : Math.max(1, Math.round(TY / 60 / 10) * 10);
      for (let y = slat; slat && y < TY; y += 60) {
        items.push({ line: [[0, y, 0.2], [TX, y, 0.2]], stroke: '#3c424b',
          w: 1 });
      }
      items.push({ text: f('sim_table', { x: dec(TX, 0), y: dec(TY, 0) }),
        at: [TX / 2, TY + 80, 0], size: 12, color: '#9aa3ae' });
    }
    // the burn window
    const wx0 = mp.xf0;
    const wx1 = mp.xf0 + mp.dir * o.window;
    items.push({ line: [[wx0, mp.y0 - 160, 4], [wx1, mp.y0 - 160, 4]],
      stroke: '#ffd23f', w: 3, lbl: true });
    items.push({ line: [[wx0, mp.y0 - 175, 4], [wx0, mp.y0 - 145, 4]],
      stroke: '#ffd23f', w: 3, lbl: true });
    items.push({ line: [[wx1, mp.y0 - 175, 4], [wx1, mp.y0 - 145, 4]],
      stroke: '#ffd23f', w: 3, lbl: true });
    items.push({ text: f('sim_window', { w: dec(o.window, 0) }),
      at: [(wx0 + wx1) / 2, mp.y0 - 160, 4], size: 12, color: '#ffd23f',
      dy: -12 });
    // supports under the bar (set by hand): a box across the table
    for (const sp of parseSupports(o.supports)) {
      const x0 = sp.x - sp.w / 2;
      const x1 = sp.x + sp.w / 2;
      const zt = Math.max(0, mp.z0 - across(recs[0]) / 2 - 4);
      const b = [[x0, mp.y0 - 90, 0], [x1, mp.y0 - 90, 0],
        [x1, mp.y0 + 90, 0], [x0, mp.y0 + 90, 0],
        [x0, mp.y0 - 90, zt], [x1, mp.y0 - 90, zt],
        [x1, mp.y0 + 90, zt], [x0, mp.y0 + 90, zt]];
      for (const q of [[4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6],
        [1, 2, 6, 5], [0, 3, 7, 4]]) {
        items.push({ poly: q.map((i) => b[i]), fill: '#8a6d3b',
          stroke: '#5c4624', w: 1 });
      }
      items.push({ text: f('sim_sup_lbl', { x: dec(sp.x, 0), w: dec(sp.w, 0)
      }), at: [sp.x, mp.y0 + 110, 0], size: 11, color: '#d9b26f' });
    }
    // the fixed front chuck of the machine and the reach of the gantry
    if (!this.layer && o.chuckX > 0 && o.chuckR > 0 && mp.dir > 0) {
      const ring = (x, r, col, w) => {
        const pts = [];
        for (let k = 0; k <= 36; k++) {
          const a = k * 10 * RAD;
          pts.push([x, mp.y0 + r * Math.cos(a), mp.z0 + r * Math.sin(a)]);
        }
        items.push({ line: pts, stroke: col, w, tok: '' });
      };
      const x0c = o.chuckX;
      const x1c = o.chuckX + 150;
      ring(x0c, o.chuckR, '#7a8591', 2);
      ring(x1c, o.chuckR, '#4f5963', 1.5);
      if (o.chuckBore > 0) ring(x0c, o.chuckBore / 2, '#c0392b', 1.5);
      for (const a of [0, 90, 180, 270]) {
        const c = Math.cos(a * RAD);
        const sn = Math.sin(a * RAD);
        items.push({ line: [[x0c, mp.y0 + o.chuckR * c, mp.z0 + o.chuckR * sn],
          [x1c, mp.y0 + o.chuckR * c, mp.z0 + o.chuckR * sn]],
        stroke: '#4f5963', w: 1.5, tok: '' });
      }
      items.push({ text: f('sim_chuck_front', { x: dec(x0c, 0) }),
        at: [x0c + 75, mp.y0, mp.z0 + o.chuckR + 30], size: 12,
        color: '#c8ced6' });
      if (o.xmax > 0) {
        // the furthest X of the torch: by height the carriage and the
        // beam of the gantry stay a gap away from the parts of the chuck
        const lim = o.xmax;
        items.push({ line: [[lim, 0, 3], [lim, TY, 3]], stroke: '#e74c3c',
          w: 2, dash: [6, 4], lbl: true });
        items.push({ text: f('sim_reach', { x: dec(lim, 0) }),
          at: [lim, TY + 5, 3], size: 11, color: '#e74c3c', dy: -4 });
      }
    }
    // the bar: its pieces, the scrap at the start, the remainder, the chuck
    const sc = ex;
    const n = simple ? 10 : 24;
    const rec0 = recs[0];
    const solid = rec0.profile;
    const barIt = (extra) => Object.assign({ bar: true }, extra);
    const addMesh = (mesh, color, tok, free) => {
      for (const it of meshItems(mesh, color, undefined)) {
        items.push(Object.assign(it, barIt({ tok, free })));
      }
    };
    addMesh(plainMesh(solid, rec0.kind, 0, Math.min(bar.lead, bar.end), sc,
      n), '#7d848d', '');
    const pieces = piecesOf(bar, recs);
    for (const p of pieces) {
      addMesh(pieceMesh(p, sc, n), col.get(p.id) || COLORS[0], p.tok);
    }
    const x1 = bar.length - bar.chuck;
    addMesh(plainMesh(solid, rec0.kind, bar.end, Math.max(bar.end, x1), sc,
      n), '#9aa1aa', '');
    addMesh(plainMesh(solid, rec0.kind, Math.max(bar.end, x1), bar.length, sc,
      n), '#555b63', '');
    // the chuck: a block at the far end of the bar
    const R = across(rec0) / 2 * ex;
    const cx0 = bar.length;
    const cx1 = bar.length + 160;
    const H = Math.max(70, R * 3);
    const box = [[cx0, -H, -H], [cx1, -H, -H], [cx1, H, -H], [cx0, H, -H],
      [cx0, -H, H], [cx1, -H, H], [cx1, H, H], [cx0, H, H]];
    for (const q of this.layer ? [] : [[0, 1, 2, 3], [4, 5, 6, 7],
      [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 3, 7, 4]]) {
      items.push(barIt({ poly: q.map((i) => box[i]), fill: '#3d444d',
        stroke: '#222', w: 1, tok: '' }));
    }
    if (!this.layer) items.push(barIt({ text: t('sim_chuck'), at: [cx0 + 80, 0, H + 40],
      size: 12, color: '#c8ced6', tok: '', nospin: true }));
    // planned cuts (rings in the bar frame)
    const rec = (c) => recs.find((r) => r.id === c.part) || rec0;
    bar.cuts.forEach((c, ci) => {
      const r = rec(c);
      const pts = section(r.profile, r.kind, simple ? 24 : 48);
      const tilt = Math.tan((c.angle || 0) * RAD);
      const ring = pts.concat([pts[0]]).map((q) => [c.from + c.width / 2
        - (tilt ? endShift({ angle: c.angle, azimuth: 0 }, pts, q) : 0),
      q[0] * 1.02 * ex, q[1] * 1.02 * ex]);
      items.push(barIt({ line: ring, stroke: '#aeb7c2', w: 1, dash: [4, 3],
        cutIdx: ci, kind: 'plan', bias: 0, tok: '' }));
    });
    return { items, mp, pieces, bar, o, tb, simple, ex };
  }

  // ---- frame ------------------------------------------------------------------
  frame(cv, pi) {
    const w = cv.clientWidth;
    if (!w) return null;
    const kind = cv.dataset.cam || 'over';
    const cam = this.cams[kind];
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    // as tall as the screen allows (the controls stay in view as well)
    // (in Operation the picture takes what the flex layout leaves)
    const flexed = !!cv.closest('#profile-run');
    const h = flexed ? Math.max(120, cv.clientHeight)
      : Math.max(240, Math.min(520, Math.round(
        (window.innerHeight || 700) * 0.45)));
    if (!flexed) cv.style.height = h + 'px';
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const tb0 = this.table();
    const o0 = setupOf(this.setup);
    const dir0 = o0.side === 'left' ? -1 : 1;
    const xf00 = dir0 > 0 ? o0.margin : (tb0.x || 3000) - o0.margin;
    const TX = tb0.x || 3000;
    const TY = tb0.y || 1500;
    const barEnd = xf00 + dir0 * (pi.bar.length + 160);
    const x0 = Math.min(0, TX, barEnd);
    const x1 = Math.max(0, TX, barEnd);
    // the cross size is enlarged in the overview so that the bar can be
    // seen; marked on the picture. The torch view is to scale.
    const ppm = (w - 24) / ((x1 - x0) * Math.cos(cam.yaw * RAD));
    const D = across(pi.recs[0]);
    const exWant = simpleView() || kind === 'torch' ? 1 : Math.max(1,
      Math.min(8, 13 / (ppm * D * cam.zoom)));
    let cache = this.caches[kind];
    if (!cache || Math.abs(cache.ex - exWant) > 0.2 * exWant) {
      cache = this.scene(pi, exWant);
      cache.pts = [[x0, 0, 0], [x1, 0, 0], [x0, TY, 0], [x1, TY, 0],
        [xf00, TY / 2, o0.axisH + 260], [barEnd + dir0 * 420, TY / 2, 0],
        // the far end of the bar and the chuck, high and wide: not clipped
        [o0.chuckX > 0 ? o0.chuckX + 160 : barEnd, TY / 2 - (o0.chuckR || 260),
          o0.axisH + (o0.chuckR || 260)],
        [barEnd, TY / 2 - 260, o0.axisH + 260],
        [barEnd, TY / 2 + 260, o0.axisH - 260],
        [xf00, TY / 2 - 260, o0.axisH - 260]];
      this.caches[kind] = cache;
    }
    const sc = cache;
    const simple = sc.simple;
    const pan = this.pans[kind];
    const st = stateAt(this.tl, pi.bar, pi.recs, this.T);
    this.state = st;
    const mp = sc.mp;
    if (simple) { cam.yaw = 0; cam.pitch = 90; }
    if (kind === 'torch') {
      const X = mp.xf0 + mp.dir * (st.xb - st.s);
      const R = D / 2;
      cam.fit([[X - 260, mp.y0 - 220, 0], [X + 260, mp.y0 + 220, 0],
        [X, mp.y0, mp.z0 + R + 230]], w, h, 8, false);
    } else cam.fit(sc.pts, w, h, 12, false);
    cam.panX = pan.x;
    cam.panY = pan.y;
    const burnedSet = new Set(st.burned);
    const tokCut = new Map();
    pi.bar.cuts.forEach((c, ci) => { if (c.tok) tokCut.set(c.tok, ci); });
    const stageS = (ci) => {
      const stg = this.tl.stages.find((x) => x.cuts.includes(ci));
      return stg ? stg.s0 : 0;
    };
    const rmax = across(pi.recs[0]) / 2 * sc.ex;
    const phi = st.phi;
    const xf = (p, it) => {
      if (!it.bar) return p;
      if (it.tok && burnedSet.has(tokCut.get(it.tok))) {
        // a burned piece lies on the table where it fell
        const q = mp.bar(p, stageS(tokCut.get(it.tok)), 0);
        return [q[0], q[1], q[2] - (mp.z0 - rmax)];
      }
      if (it.nospin) return mp.bar(p, st.s, 0);
      return mp.bar(p, st.s, phi);
    };
    const items = sc.items.slice();
    // burned and burning cuts
    pi.bar.cuts.forEach((c, ci) => {
      const done = burnedSet.has(ci);
      const cur = st.burning === ci;
      if (!done && !cur) return;
      const r = pi.recs.find((x) => x.id === c.part) || pi.recs[0];
      const pts = section(r.profile, r.kind, 72);
      const tilt = Math.tan((c.angle || 0) * RAD);
      const base = pts.map((q) => ({ a: (Math.atan2(q[1], q[0]) / RAD + 360)
        % 360, q }));
      let sel = base;
      if (cur) {
        const lo = ((90 - phi) % 360 + 360) % 360;
        sel = base.filter((b) => ((90 - b.a + 360) % 360) <= phi + 1e-6
          || phi >= 359.9);
        sel.sort((a, b) => ((a.a - lo + 360) % 360) - ((b.a - lo + 360)
          % 360));
        void lo;
      }
      if (sel.length < 2) return;
      const line = sel.map(({ q }) => [c.from + c.width / 2
        - (tilt ? endShift({ angle: c.angle, azimuth: 0 }, pts, q) : 0),
      q[0] * 1.03 * sc.ex, q[1] * 1.03 * sc.ex]);
      if (done) line.push(line[0]);
      items.push({ line, stroke: '#ff5a4d', w: 3, bar: true, bias: 0,
        tok: '' });
    });
    // the torch
    const X = mp.xf0 + mp.dir * (st.xb - st.s);
    const Zs = mp.z0 + st.zLift * sc.ex;
    const Zt = Zs + sc.o.standoff;
    const Y0 = mp.y0 + st.ty * sc.ex;
    const tip = [X, Y0, Zt];
    const ring = [];
    for (let k = 0; k < 10; k++) {
      const a = 2 * Math.PI * k / 10;
      ring.push([X + 13 * Math.cos(a), Y0 + 13 * Math.sin(a), Zt + 70]);
    }
    const nozzle = [];
    for (let k = 0; k < 10; k++) {
      const a = 2 * Math.PI * k / 10;
      nozzle.push([X + 3 * Math.cos(a), Y0 + 3 * Math.sin(a), Zt]);
    }
    for (let k = 0; k < 10; k++) {
      const k2 = (k + 1) % 10;
      items.push({ poly: [nozzle[k], nozzle[k2], ring[k2], ring[k]],
        fill: '#d8dde4', stroke: '#9aa3ae', w: 0.5 });
    }
    items.push({ line: [[X, Y0, Zt + 70], [X, Y0, Zt + 190]],
      stroke: '#d8dde4', w: 6 });
    if (st.torchOn) {
      items.push({ line: [tip, [X, Y0, Zs - 8]], stroke: '#8fd0ff',
        w: 3, bias: 1e-2 });
    }
    items.push({ text: f('sim_torch', {}), at: [X, Y0, Zt + 215],
      size: 11, color: '#d8dde4' });
    const hit = draw(ctx, w, h, cam, items, { simple, xf });
    void hit;
    // the mark SIMULATION on the picture itself
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillStyle = '#ffd23f';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(t('sim_mark'), 10, 8);
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillStyle = '#e6eaf0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(this.nowText(st), 10, h - 8);
    ctx.textBaseline = 'top';
    if (kind === 'torch') {
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillStyle = '#aeb7c2';
      ctx.textAlign = 'right';
      ctx.fillText(t('sim_torch_view'), w - 10, 8);
    } else if (sc.ex > 1.05) {
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillStyle = '#aeb7c2';
      ctx.textAlign = 'right';
      ctx.fillText(f('sim_exag', { k: dec(sc.ex, 1) }), w - 10, 8);
    }
    return st;
  }

  // ---- loop -------------------------------------------------------------------
  draw() {
    try { this.drawNow(); } catch (e) {
      // a drawing problem must never break the screen
      console.error('sim draw: ' + e.message);
    }
  }

  drawNow() {
    const pi = this.prepare();
    if (!pi || !this.tl) return;
    let st = null;
    document.querySelectorAll('canvas.sim-cv').forEach((cv) => {
      if (cv.clientWidth) st = this.frame(cv, pi) || st;
    });
    this.readout(st);
  }

  readout(st) {
    if (!st || !this.tl) return;
    const set = (sel, v) => document.querySelectorAll(sel).forEach((n) => {
      if (n.tagName === 'INPUT') n.value = v; else n.textContent = v;
    });
    set('.sim-time', clock(st.time) + ' / ' + clock(this.tl.total));
    set('input.sim-slider', String(Math.round(st.time * 10)));
    set('.sim-now', this.nowText(st));
  }

  // the stage and the cut being burned, also drawn on the picture
  nowText(st) {
    const nst = this.tl.stages.length;
    const cutNo = st.seg && st.seg.cut >= 0 ? st.seg.cut : -1;
    let line = f('sim_now', { stage: st.stage, n: nst,
      cut: cutNo < 0 ? '–' : cutNo, phase: t('sim_p_' + st.phase) });
    if (st.speed) {
      // the real speed along the surface (the slowest axis decides)
      line += ' · ' + f('sim_speed', { v: dec(st.speed.v, 0),
        pct: st.speed.pct, by: st.speed.by || '–' });
    }
    return line;
  }

  tick(now) {
    if (!this.playing) return;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    this.T += dt * this.speed;
    if (this.T >= this.tl.total) {
      this.T = this.tl.total;
      this.playing = false;
      this.draw();
      document.querySelectorAll('[data-cam=sim-play]').forEach((b) => {
        b.textContent = t('sim_play');
      });
      return;
    }
    this.draw();
    this.raf = requestAnimationFrame((n) => this.tick(n));
  }

  play() {
    if (!this.tl) return;
    if (this.T >= this.tl.total) this.T = 0;
    this.playing = true;
    this.last = 0;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame((n) => this.tick(n));
  }

  pause() {
    this.playing = false;
    cancelAnimationFrame(this.raf);
  }

  // ---- markup -------------------------------------------------------------------
  // blocked: the one notice also says START is blocked (Operation, Export)
  html(blocked, withBurn) {
    const e = this.ctx.esc;
    const pi = this.prepare();
    let s = '<div class="sim"><div class="sim-banner' + (blocked
      ? ' prof-block' : '') + '" role="status"><b>' + e(t('sim_banner'))
      + '</b> ' + e(t('sim_banner2')) + (blocked ? ' ' + e(this.ctx.blocked()) + this.ctx.blockedBtn()
        : '') + '</div>';
    if (!pi) {
      return s + '<p class="muted">' + e(t('sim_none')) + '</p></div>';
    }
    const tb = this.table();
    const plan = pi.plan;
    const tv = this.view === 'torch';
    s += '<canvas class="sim-cv" '
      + 'data-cam="' + this.view + '" role="img" aria-label="'
      + e(t(tv ? 'sim_aria2' : 'sim_aria')) + '"></canvas>';
    s += '<div class="seg sim-bar"><button class="b-accent" '
      + 'data-cam="sim-play">' + e(t(this.playing ? 'sim_pause' : 'sim_play'))
      + '</button><button class="b-dim" data-cam="sim-reset">'
      + e(t('sim_reset')) + '</button><button class="b-accent" '
      + 'data-cam="sim-switch" aria-label="' + e(t('sim_switch')) + '">'
      + e(t(tv ? 'sim_all' : 'sim_torchv')) + '</button><button class="b-dim" '
      + 'data-cam="sim-view">' + e(t('sim_view')) + '</button>'
      + '<span class="seg sim-speed" role="group" aria-label="'
      + e(t('sim_speed')) + '">' + SPEEDS.map((v) => '<button class="'
        + (v === this.speed ? 'b-accent' : 'b-dim') + '" data-cam="sim-speed" '
        + 'data-v="' + v + '">' + v + '×</button>').join('') + '</span></div>'
      + '<label class="cam-f sim-sl"><span class="sim-line"><span '
      + 'class="sim-time"></span> · <span class="sim-now" '
      + 'aria-live="off"></span></span>'
      + '<input class="sim-slider" type="range" min="0" max="'
      + Math.round(this.tl.total * 10) + '" step="1" value="0" '
      + 'data-k="sim:t" aria-label="'
      + e(t('sim_time')) + '"></label>';
    s += this.burn && withBurn !== false ? this.burn.html() : '';
    // jump to a cut
    const cuts = pi.bar.cuts;
    s += '<div class="sim-more"><label class="cam-f"><span>' + e(t('sim_jump')) + '</span>'
      + '<select data-k="sim:cut"><option value="">–</option>'
      + cuts.map((c, i) => '<option value="' + i + '">' + e(f('sim_cut', {
        n: i, l: c.label || t('plan_w_square'), at: fix(c.from, 1) }))
        + '</option>').join('') + '</select></label>';
    // stages
    const st = this.tl.stages;
    s += '<h4>' + e(f('sim_stages_h', { n: st.length })) + '</h4>';
    if (this.tl.errors.length) {
      s += this.tl.errors.map((x) => '<p class="cam-err" role="alert">'
        + e(f(x.key, { label: x.args.label, need: fix(x.args.need, 1),
          window: dec(x.args.window, 0) })) + '</p>').join('');
    }
    s += '<div class="plan-scroll"><table class="cam-table sim-stages"><thead>'
      + '<tr><th>' + e(t('sim_st_no')) + '</th><th>' + e(t('sim_st_cuts'))
      + '</th><th class="num">' + e(t('sim_st_burn')) + '</th><th class="num">'
      + e(t('sim_st_push')) + '</th></tr></thead><tbody>' + st.map((x) => {
        const a = x.cuts[0];
        const b = x.cuts[x.cuts.length - 1];
        return '<tr><td>' + x.no + '</td><td>' + e(a + '–' + b) + '</td>'
          + '<td class="num">' + e(fix(cuts[a].from, 1) + ' – '
          + fix(cuts[b].to, 1)) + '</td><td class="num">' + (x.push
            ? e(f('sim_push_to', { d: fix(x.push, 1), p: fix(x.end, 1) }))
            : e(t('sim_push_none'))) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    // warnings
    if (this.warn && this.warn.length) {
      s += '<ul class="cam-warn" role="alert">' + this.warn.map((w) => '<li>'
        + e(f(w.key, this.wargs(w))) + '</li>').join('') + '</ul>';
    }
    // set-up
    const fld = (k, label, v, step) => '<label class="cam-f"><span>'
      + e(t(label)) + '</span><input type="number" inputmode="decimal" '
      + 'min="0" step="' + (step || 'any') + '" data-k="sim:s:' + k
      + '" value="' + e(String(v)) + '"></label>';
    s += '<h4>' + e(t('sim_setup_h')) + '</h4><p class="muted">'
      + e(tb.known ? f('sim_table_cfg', { x: dec(tb.x, 0), y: dec(tb.y, 0),
        z: dec(tb.z || 0, 0) })
        : t('sim_table_unknown')) + '</p><div class="cam-grid">'
      + fld('axisH', 'sim_axis', this.setup.axisH)
      + fld('y', 'sim_y', this.setup.y || (tb.y ? tb.y / 2 : 0))
      + fld('window', 'sim_win', this.setup.window)
      + '<label class="cam-f"><span>' + e(t('sim_side')) + '</span><select '
      + 'data-k="sim:s:side"><option value="right"' + (this.setup.side
        === 'left' ? '' : ' selected') + '>' + e(t('sim_side_r'))
      + '</option><option value="left"' + (this.setup.side === 'left'
        ? ' selected' : '') + '>' + e(t('sim_side_l')) + '</option>'
      + '</select></label>'
      + '<label class="cam-f"><span>' + e(t('sim_jmode')) + '</span><select '
      + 'data-k="sim:s:jokerMode"><option value="smooth"' + (this.setup
        .jokerMode === 'walls' ? '' : ' selected') + '>' + e(t('sim_jm_s'))
      + '</option><option value="walls"' + (this.setup.jokerMode === 'walls'
        ? ' selected' : '') + '>' + e(t('sim_jm_w')) + '</option></select>'
      + '</label></div>'
      + '<details class="sim-limits"><summary>' + e(t('sim_lim_h'))
      + '</summary><p class="muted">' + e(t('sim_lim_p')) + '</p>'
      + '<div class="cam-grid">'
      + fld('yV', 'sim_l_yv', this.setup.yV) + fld('yA', 'sim_l_ya',
        this.setup.yA) + fld('zPitch', 'sim_l_zp', this.setup.zPitch)
      + fld('zRpm', 'sim_l_zr', this.setup.zRpm) + fld('zA', 'sim_l_za',
        this.setup.zA) + fld('aV', 'sim_l_av', this.setup.aV)
      + fld('aA', 'sim_l_aa', this.setup.aA) + fld('rMin', 'sim_l_rm',
        this.setup.rMin) + fld('lift', 'sim_l_lf', this.setup.lift)
      + '</div></details>'
      + '<div class="cam-grid"><label class="cam-f"><span>' + e(t('sim_sup'))
      + '</span><input type="text" data-k="sim:s:supports" placeholder="'
      + e(t('sim_sup_ph')) + '" value="' + e(String(this.setup.supports
        || '')) + '"></label><label class="cam-f"><span>' + e(t('sim_hold'))
      + '</span><select data-k="sim:s:hold"><option value="0"' + (this.setup
        .hold ? '' : ' selected') + '>' + e(t('sim_hold_off'))
      + '</option><option value="1"' + (this.setup.hold ? ' selected' : '')
      + '>' + e(t('sim_hold_on')) + '</option></select></label></div>'
      + '<p class="muted">' + e(t('sim_help')) + ' ' + e(t('sim_thc'))
      + '</p></div></div>';
    return s;
  }

  wargs(w) {
    const a = {};
    for (const [k, v] of Object.entries(w.args)) {
      a[k] = typeof v === 'number' ? dec(v, 1) : v;
    }
    return a;
  }

  after(root) {
    this.root = root;
    document.querySelectorAll('canvas.sim-cv').forEach((cv) => {
      if (cv.dataset.bound) return;
      cv.dataset.bound = '1';
      cv.addEventListener('pointerdown', (ev) => this.down(ev, cv));
      cv.addEventListener('pointermove', (ev) => this.move(ev));
      cv.addEventListener('pointerup', (ev) => this.up(ev));
      cv.addEventListener('pointercancel', (ev) => this.up(ev));
      cv.addEventListener('contextmenu', (ev) => ev.preventDefault());
      cv.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        const cm = this.cams[cv.dataset.cam || 'over'];
        cm.zoom = Math.max(0.4, Math.min(8, cm.zoom
          * (ev.deltaY < 0 ? 1.15 : 0.87)));
        this.caches = {};
        this.draw();
      }, { passive: false });
    });
    this.draw();
  }

  down(ev, cv) {
    this.pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
    this.kind = cv.dataset.cam || 'over';
    cv.setPointerCapture(ev.pointerId);
    this.pinch = this.pts.size === 2 ? this.dist() : 0;
    ev.preventDefault();
  }

  dist() {
    const a = [...this.pts.values()];
    return a.length < 2 ? 0 : Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]);
  }

  move(ev) {
    if (!this.pts.has(ev.pointerId)) return;
    const old = this.pts.get(ev.pointerId);
    this.pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
    const cam = this.cams[this.kind || 'over'];
    const pan = this.pans[this.kind || 'over'];
    if (this.pts.size >= 2) {
      const d = this.dist();
      pan.x += (ev.clientX - old[0]) / 2;
      pan.y += (ev.clientY - old[1]) / 2;
      if (this.pinch > 0) {
        cam.zoom = Math.max(0.4, Math.min(8, cam.zoom * d / this.pinch));
        this.caches = {};
      }
      this.pinch = d;
    } else if (ev.buttons & 6) {
      pan.x += ev.clientX - old[0];
      pan.y += ev.clientY - old[1];
    } else if (!simpleView()) {
      cam.yaw += (ev.clientX - old[0]) * 0.4;
      cam.pitch = Math.max(5, Math.min(89, cam.pitch
        + (ev.clientY - old[1]) * 0.3));
      this.caches = {};
    }
    if (!this.playing) this.draw();
  }

  up(ev) { this.pts.delete(ev.pointerId); this.pinch = 0; }

  // ---- events ----------------------------------------------------------------------
  click(a, d) {
    if (a === 'sim-play') {
      if (this.playing) this.pause(); else this.play();
    } else if (a === 'sim-reset') { this.pause(); this.T = 0; }
    else if (a === 'sim-speed') this.speed = Number(d.v);
    else if (a === 'sim-switch') {
      this.view = this.view === 'torch' ? 'over' : 'torch';
      this.caches = {};
    }
    else if (a === 'sim-view') {
      this.cams.over.yaw = -24;
      this.cams.over.pitch = 38;
      this.cams.torch.yaw = -32;
      this.cams.torch.pitch = 24;
      for (const c of Object.values(this.cams)) c.zoom = 1;
      this.pans = { over: { x: 0, y: 0 }, torch: { x: 0, y: 0 } };
      this.caches = {};
    }
    else return false;
    this.rerender();
    return true;
  }

  change(k, v) {
    if (k === 'sim:bar') { this.bi = Number(v); this.key = ''; this.T = 0; }
    else if (k === 'sim:t') { this.T = Number(v) / 10; this.pause(); }
    else if (k === 'sim:cut') {
      if (v === '' || !this.tl) return true;
      const seg = this.tl.segs.find((x) => x.type === 'rapid'
        && x.cut === Number(v));
      if (seg) this.T = seg.t0;
      this.pause();
    } else if (k.startsWith('sim:s:')) {
      const key = k.slice(6);
      if (key === 'side') this.setup.side = v === 'left' ? 'left' : 'right';
      else if (key === 'supports') this.setup.supports = String(v);
      else if (key === 'hold') this.setup.hold = String(v) === '1' ? 1 : 0;
      else if (key === 'jokerMode') {
        this.setup.jokerMode = v === 'walls' ? 'walls' : 'smooth';
      }
      else this.setup[key] = Math.max(0, Number(String(v).replace(',', '.'))
        || 0);
      this.ov[key] = this.setup[key];
      this.key = '';
      this.saveSetup();
    } else return false;
    this.rerender();
    return true;
  }

  // draws the host again (the markup depends on the state)
  rerender() {
    if (this.host) this.host();
    this.draw();
  }
}
