// Unimo Studio: a plate in the machine view: the plate (corner, turn) on
// the table with the stops, the cuts, the points of the touch and the torch
// where the machine is. Used by Layout (the plate is dragged and turned)
// and by Operation. It only draws; it sends NOTHING to the machine.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { MachineView } from './machine-view.js';
import { boxItems } from './machine-simple.js';
import { corners, transformCuts, snap } from './plate-place.js';

const COL_DONE = '#4cd964';
const COL_CUR = '#ffb020';
const COL_TODO = '#6aa9ff';

// the items of the scene: o = { sheet: {w, h, t}, place, stops, margin,
// stopH, cuts (plate frame), touch (table frame), progress (0..1), cur }
export function plateItems(o) {
  const items = [];
  const th = o.sheet.t || 3;
  const cs = corners(o.place, o.sheet.w, o.sheet.h);
  const top = cs.map((c) => [c[0], c[1], 0]);
  const bot = cs.map((c) => [c[0], c[1], -th]);
  items.push({ poly: top, fill: '#7d8896', stroke: '#c9d3df', w: 1.5 });
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    items.push({ poly: [top[i], top[j], bot[j], bot[i]], fill: '#59626e',
      stroke: 'rgba(0,0,0,.35)', w: 0.5 });
  }
  for (const b of o.stops) {
    items.push(...boxItems([b.x0, b.x1, b.y0, b.y1, -th, o.stopH], '#d6a23a'));
    const m = o.margin;
    items.push({ poly: [[b.x0 - m, b.y0 - m, 0.3], [b.x1 + m, b.y0 - m, 0.3],
      [b.x1 + m, b.y1 + m, 0.3], [b.x0 - m, b.y1 + m, 0.3]],
    fill: 'rgba(220,60,60,.25)', stroke: 'rgba(220,60,60,.7)', w: 1,
    bias: 5 });
  }
  // the cuts: the part of the length that is done is green
  const tc = transformCuts(o.cuts || [], o.place);
  let total = 0;
  const lens = tc.map((c) => {
    let l = 0;
    for (let i = 1; i < c.pts.length; i++) {
      l += Math.hypot(c.pts[i][0] - c.pts[i - 1][0],
        c.pts[i][1] - c.pts[i - 1][1]);
    }
    total += l;
    return l;
  });
  let acc = 0;
  tc.forEach((c, i) => {
    const mid = (acc + lens[i] / 2) / (total || 1);
    const end = (acc + lens[i]) / (total || 1);
    acc += lens[i];
    const done = o.progress !== undefined && end <= o.progress + 1e-9;
    const cur = !done && o.progress !== undefined && mid - lens[i]
      / (total || 1) / 2 < o.progress && o.progress > 0;
    items.push({ line: c.pts.map((p) => [p[0], p[1], 0.4]), stroke: done
      ? COL_DONE : cur ? COL_CUR : COL_TODO, w: cur ? 4 : done ? 3 : 2,
    dash: done || cur ? undefined : [4, 3], bias: 10 });
  });
  for (const p of o.touch || []) {
    const ring = [];
    for (let k = 0; k <= 16; k++) {
      const a = 2 * Math.PI * k / 16;
      ring.push([p[0] + 14 * Math.cos(a), p[1] + 14 * Math.sin(a), 0.5]);
    }
    items.push({ line: ring, stroke: '#ffffff', w: 2, bias: 12 });
  }
  return items;
}

// the view of Layout: the plate is dragged and turned
export class PlateLayoutView {
  // prep: the Prepare (ctx.assets, pl)
  constructor(prep) {
    this.prep = prep;
    this.mv = new MachineView({ assets: prep.ctx.assets,
      canvas: () => document.getElementById('pl-cv'),
      glCanvas: () => document.getElementById('pl-gl'),
      saved: prep.ctx.savedView });
    this.mv.hooks = { down: (p) => this.down(p), move: (p) => this.move(p),
      up: () => this.up() };
    this.grab = null;
    this.live = null;
  }

  html() {
    const e = this.prep.ctx.esc;
    return '<div class="pl-live"><canvas id="pl-gl" class="gl-cv pl-gl" '
      + 'aria-hidden="true"></canvas><canvas id="pl-cv" class="plive-cv '
      + 'pl-cv" role="img" aria-label="' + e(t('pl_h')) + '"></canvas>'
      + '</div>';
  }

  data() {
    const pl = this.prep.pl;
    const r = this.prep.parts.length ? this.prep.compute() : null;
    return { sheet: { w: this.prep.sheet.w, h: this.prep.sheet.h,
      t: this.prep.thickness() || 3 }, place: pl.place(), stops: pl.stops(),
    margin: pl.margin(), stopH: pl.stopHeight(),
    cuts: r ? r.cuts : [], touch: pl.touchOn() && r ? pl.touchTable(r.cuts)
      : [] };
  }

  draw() {
    const cv = document.getElementById('pl-cv');
    if (!cv || !cv.clientWidth) return;
    this.mv.bind(() => this.draw());
    const d = this.live = this.data();
    if (this.grab) d.place = this.grab.place;
    const prof = this.prep.ctx.assets.profile();
    const home = { x: prof.axes.x.home, y: prof.axes.y.home,
      z: prof.axes.z.home, a: 0 };
    const items = plateItems(d);
    const T = prof.table;
    this.mv.frame({ items, pos: home, fitAll: [[0, 0, 0], [T.x, T.y, 0]],
      fitTorch: [[0, 0, 0], [T.x, T.y, 0]] });
  }

  // ---- dragging the plate ------------------------------------------------
  at(p) {
    if (!this.mv.cam || !this.mv.size) return null;
    return this.mv.unproject(p[0], p[1], 0, this.mv.cam, this.mv.size.w,
      this.mv.size.h);
  }

  inside(q, place) {
    const pl = this.live;
    const cs = corners(place, pl.sheet.w, pl.sheet.h);
    let ok = false;
    for (let i = 0, j = 3; i < 4; j = i++) {
      const a = cs[i];
      const b = cs[j];
      if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < (b[0] - a[0])
        * (q[1] - a[1]) / (b[1] - a[1]) + a[0]) ok = !ok;
    }
    return ok;
  }

  down(p) {
    const q = this.at(p);
    const place = this.prep.pl.place();
    if (!q || !this.live || !this.inside(q, place)) return false;
    this.grab = { dx: q[0] - place.x, dy: q[1] - place.y,
      rot: place.rot, place };
    return true;
  }

  move(p) {
    const q = this.at(p);
    if (!q || !this.grab) return;
    this.grab.place = snap({ x: q[0] - this.grab.dx, y: q[1] - this.grab.dy,
      rot: this.grab.rot, verified: true });
  }

  up() {
    if (!this.grab) return;
    const place = this.grab.place;
    this.grab = null;
    this.prep.pl.set(place).then(() => this.prep.render());
  }
}

// the live view of Operation for a plate (drawn by the ProfileLive object)
export function plateFrame(live, cv) {
  const ctx = live.ctx;
  const d = ctx.plate();
  if (!d) return;
  const st = ctx.api.status || {};
  const th = st.toolhead || {};
  const mr = st.motion_report || {};
  const lp = mr.live_position || th.position || [0, 0, 0];
  const sd = st.virtual_sdcard || {};
  const burning = sd.is_active === true || (st.print_stats || {}).state
    === 'printing';
  d.progress = burning ? (sd.progress || 0) : undefined;
  const items = plateItems(d);
  const tk = live.mv.usesModel() && !live.follow ? 1 : 3;
  live.torchItems(items, lp[0] || 0, lp[1] || 0, lp[2] || 0, false, tk);
  const prof = ctx.assets.profile();
  const T = prof.table;
  const tipZ = lp[2] || 0;
  live.mv.frame({ items, pos: { x: lp[0] || 0, y: lp[1] || 0, z: tipZ,
    a: 0 }, fitAll: [[0, 0, 0], [T.x, T.y, 0]],
  fitTorch: [[(lp[0] || 0) - 300, (lp[1] || 0) - 240, 0],
    [(lp[0] || 0) + 300, (lp[1] || 0) + 240, Math.max(tipZ + 140, 140)]] });
}
