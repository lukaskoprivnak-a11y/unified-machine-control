// Unimo Studio: the layout of pieces on the bars in 3D (Prepare, Profile
// mode, card "Rozloženie"): whole bars with the real parts, the detail of
// a piece, moving pieces by finger or mouse.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { dec, fix } from './fmt.js';
import { Camera, draw, meshItems } from './scene3d.js';
import { piecesOf, pieceMesh, plainMesh, across } from './bar-geo.js';
import { layoutOf, tryMove, unitsOfBar } from './bar-layout.js';
import { simpleView } from './view-mode.js';

const KEY = 'unimo_bar_layout';
export const COLORS = ['#3f8fd2', '#e0a030', '#4caf7a', '#c8587a', '#8a6fd1',
  '#2fb5b5', '#d8742e', '#8aa63a'];
const OVER_H = 128;
const DETAIL_H = 280;
const MOVE_PX = 7;

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

export class LayoutView {
  // cut: CutPlanView (records, rests, options, plan); prep: Prepare
  constructor(prep, cut) {
    this.prep = prep;
    this.cut = cut;
    this.layout = null;            // null: automatic order
    this.undo = [];
    this.sel = '';                 // token of the selected piece
    this.whole = false;            // the detail shows the whole bar
    this.mode = 'unit';            // unit | piece
    this.msg = null;               // {kind: 'err' | 'info', text}
    this.camP = new Camera({ yaw: 28, pitch: 20 });
    this.camW = new Camera({ yaw: 6, pitch: 22 });
    this.cvs = new Map();          // bar index -> {boxes, plan info}
    this.drag = null;
    this.load();
  }

  load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (v && v.v === 1 && v.layout) this.layout = v.layout;
    } catch (e) { this.layout = null; }
  }

  save() {
    try {
      if (this.layout) {
        localStorage.setItem(KEY, JSON.stringify({ v: 1,
          layout: this.layout }));
      } else localStorage.removeItem(KEY);
    } catch (e) { /* the order then lives until the page is closed */ }
  }

  get cam() { return this.whole ? this.camW : this.camP; }

  simple() { return simpleView(); }

  // ---- model ----------------------------------------------------------
  plan() { return this.cut.plan(); }

  setLayout(lay, push) {
    if (push) this.undo.push(this.layout ? JSON.parse(JSON.stringify(
      this.layout)) : null);
    this.layout = lay;
    this.save();
  }

  recs() { return this.cut.records(); }

  // the plan, with the choice of piece that still exists
  current() {
    const plan = this.plan();
    if (this.sel && plan.ok && !plan.bars.some((b) =>
      b.tokens.includes(this.sel))) this.sel = '';
    return plan;
  }

  barIndexOf(plan, tok) { return plan.bars.findIndex((b) =>
    b.tokens.includes(tok)); }

  unitOf(plan, tok) {
    const bi = this.barIndexOf(plan, tok);
    if (bi < 0) return [tok];
    const u = unitsOfBar(plan.bars[bi]).find((x) => x.includes(tok));
    return this.mode === 'unit' && u ? u : [tok];
  }

  // position within the group (the layout counts bars per group)
  groupPos(plan, bi) {
    const g = plan.bars[bi].gid;
    let n = 0;
    for (let i = 0; i < bi; i++) if (plan.bars[i].gid === g) n++;
    return n;
  }

  move(tok, toBar, toIdx) {
    const plan = this.current();
    const bi = this.barIndexOf(plan, tok);
    if (bi < 0) return;
    const gid = plan.bars[bi].gid;
    // toBar: plan index; must be in the same group (or a new bar of it)
    let tg;
    if (toBar === 'new') {
      tg = plan.bars.filter((b) => b.gid === gid).length;
    } else {
      if (plan.bars[toBar].gid !== gid) {
        this.msg = { kind: 'err', text: t('lay_other_group') };
        return;
      }
      tg = this.groupPos(plan, toBar);
    }
    const toks = this.unitOf(plan, tok);
    // the group's position of the source bar
    const r = tryMove(this.recs(), this.cut.rests.list, this.cut.options(),
      this.withLayout(plan), bi, toks, tg, toIdx);
    if (!r.ok) {
      this.msg = { kind: 'err', text: r.reason.key === 'move_nofit'
        ? f('lay_nofit', { need: fix(r.reason.args.need, 1),
          room: fix(r.reason.args.room, 1) }) : t('lay_bad') };
      return;
    }
    this.setLayout(r.layout, true);
    const base = f('lay_moved', { n: toks.length });
    this.msg = r.split && r.split.mm > 0.005 ? { kind: 'warn',
      text: base + ' ' + f('lay_split', { mm: fix(r.split.mm, 2),
        n: r.split.pairs }) } : { kind: 'info', text: base };
  }

  // the plan that the moves are computed from = the one on the screen
  withLayout(plan) { return plan; }

  auto() {
    this.setLayout(null, true);
    this.msg = { kind: 'info', text: t('lay_auto_done') };
  }

  back() {
    if (!this.undo.length) return;
    this.layout = this.undo.pop();
    this.save();
    this.msg = { kind: 'info', text: t('lay_undone') };
  }

  // ---- events (from the root of the Prepare tab) ----------------------
  click(a, d) {
    const plan = this.current();
    if (a === 'lay-auto') this.auto();
    else if (a === 'lay-back') this.back();
    else if (a === 'lay-whole') { this.whole = true; this.camW.zoom = 1; }
    else if (a === 'lay-piece') { this.whole = false; this.camP.zoom = 1; }
    else if (a === 'lay-mode') this.mode = d.mode;
    else if (a === 'lay-left' || a === 'lay-right') this.nudge(plan,
      a === 'lay-right' ? 1 : -1);
    else if (a === 'lay-bar') this.toBar(plan, Number(d.i));
    else if (a === 'lay-new') this.toBar(plan, 'new');
    else return false;
    this.prep.render();
    return true;
  }

  change(k, v) {
    if (k !== 'lay:bar') return false;
    this.toBar(this.current(), v === 'new' ? 'new' : Number(v));
    this.prep.render();
    return true;
  }

  // one place to the left / right within the bar (a unit at a time)
  nudge(plan, dir) {
    const bi = this.barIndexOf(plan, this.sel);
    if (bi < 0) return;
    const toks = plan.bars[bi].tokens;
    const unit = this.unitOf(plan, this.sel);
    const at = toks.indexOf(unit[0]);
    const units = this.mode === 'unit' ? unitsOfBar(plan.bars[bi])
      : toks.map((x) => [x]);
    const ui = units.findIndex((u) => u.includes(unit[0]));
    const nu = ui + dir;
    if (nu < 0 || nu >= units.length) {
      this.msg = { kind: 'err', text: t('lay_edge') };
      return;
    }
    const idx = units[nu][0] === undefined ? at : toks.indexOf(units[nu][0]);
    // dropping after the neighbour = before the one behind it
    const target = dir > 0 ? idx + units[nu].length : idx;
    this.move(this.sel, bi, target);
  }

  toBar(plan, i) {
    if (!this.sel) return;
    this.move(this.sel, i, i === 'new' ? 0 : plan.bars[i].tokens.length);
  }

  // ---- pointer: select, drag a piece, rotate the detail ----------------
  attach(root) {
    if (this.root === root) return;
    this.root = root;
    root.addEventListener('pointerdown', (ev) => this.down(ev));
    root.addEventListener('pointermove', (ev) => this.moveEv(ev));
    root.addEventListener('pointerup', (ev) => this.up(ev));
    root.addEventListener('pointercancel', (ev) => this.cancel(ev));
    root.addEventListener('wheel', (ev) => {
      const cv = ev.target.closest && ev.target.closest('.lay-detail');
      if (!cv) return;
      ev.preventDefault();
      this.cam.zoom = Math.max(0.3, Math.min(10, this.cam.zoom
        * (ev.deltaY < 0 ? 1.15 : 0.87)));
      this.drawDetail();
    }, { passive: false });
  }

  hit(cv, ev) {
    const rc = cv.getBoundingClientRect();
    const x = ev.clientX - rc.left;
    const y = ev.clientY - rc.top;
    const info = this.cvs.get(Number(cv.dataset.bar));
    if (!info) return null;
    let best = null;
    let ba = Infinity;
    for (const [tok, b] of info.boxes) {
      if (x >= b[0] - 3 && x <= b[2] + 3 && y >= b[1] - 6 && y <= b[3] + 6) {
        const a = (b[2] - b[0]) * (b[3] - b[1]);
        if (a < ba) { ba = a; best = tok; }
      }
    }
    return best;
  }

  down(ev) {
    const det = ev.target.closest && ev.target.closest('.lay-detail');
    if (det) {
      this.pts = this.pts || new Map();
      this.pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
      det.setPointerCapture(ev.pointerId);
      this.rot = { id: ev.pointerId };
      this.pinch = this.pts.size === 2 ? this.pinchDist() : 0;
      ev.preventDefault();
      return;
    }
    const cv = ev.target.closest && ev.target.closest('.lay-cv');
    if (!cv) return;
    const tok = this.hit(cv, ev);
    if (!tok) {
      if (this.sel) { this.sel = ''; this.prep.render(); }
      return;
    }
    ev.preventDefault();
    cv.setPointerCapture(ev.pointerId);
    this.drag = { tok, id: ev.pointerId, x: ev.clientX, y: ev.clientY,
      on: false, cv };
  }

  pinchDist() {
    const a = [...this.pts.values()];
    return a.length < 2 ? 0 : Math.hypot(a[0][0] - a[1][0],
      a[0][1] - a[1][1]);
  }

  moveEv(ev) {
    if (this.pts && this.pts.has(ev.pointerId)) {
      const old = this.pts.get(ev.pointerId);
      this.pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
      if (this.pts.size >= 2) {
        const d = this.pinchDist();
        if (this.pinch > 0 && d > 0) {
          this.cam.zoom = Math.max(0.3, Math.min(10, this.cam.zoom
            * d / this.pinch));
        }
        this.pinch = d;
      } else if (!this.simple()) {
        this.cam.yaw += (ev.clientX - old[0]) * 0.5;
        this.cam.pitch = Math.max(-85, Math.min(85, this.cam.pitch
          + (ev.clientY - old[1]) * 0.4));
      }
      this.drawDetail();
      return;
    }
    const d = this.drag;
    if (!d || d.id !== ev.pointerId) return;
    if (!d.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < MOVE_PX) {
      return;
    }
    if (!d.on) {
      d.on = true;
      this.sel = d.tok;
      this.ghost = document.createElement('div');
      this.ghost.className = 'lay-ghost';
      this.ghost.textContent = this.labelOf(d.tok);
      document.body.appendChild(this.ghost);
    }
    this.ghost.style.left = ev.clientX + 'px';
    this.ghost.style.top = ev.clientY + 'px';
    this.target(ev);
  }

  labelOf(tok) {
    const plan = this.current();
    for (const b of plan.bars) {
      const c = b.cuts.find((x) => x.tok === tok);
      if (c) return c.label;
    }
    return tok;
  }

  // the bar under the pointer and the place in it
  target(ev) {
    if (this.ghost) this.ghost.hidden = true;
    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    if (this.ghost) this.ghost.hidden = false;
    const old = this.drag.drop;
    this.drag.drop = null;
    document.querySelectorAll('.lay-over').forEach((n) =>
      n.classList.remove('lay-over'));
    if (!el) { this.clearMark(old); return; }
    const nw = el.closest('.lay-new');
    if (nw) {
      nw.classList.add('lay-over');
      this.drag.drop = { bar: 'new', idx: 0 };
      this.clearMark(old);
      return;
    }
    const cv = el.closest('.lay-cv');
    if (!cv) { this.clearMark(old); return; }
    const bi = Number(cv.dataset.bar);
    const rc = cv.getBoundingClientRect();
    const x = ev.clientX - rc.left;
    const plan = this.current();
    const info = this.cvs.get(bi);
    const bar = plan.bars[bi];
    const moving = new Set(this.unitOf(plan, this.drag.tok));
    const units = this.mode === 'unit' ? unitsOfBar(bar)
      : bar.tokens.map((k) => [k]);
    let idx = bar.tokens.length;
    let markX = null;
    for (const u of units) {
      if (u.every((k) => moving.has(k))) continue;
      const cs = u.map((k) => info.boxes.get(k)).filter((b) => b);
      if (!cs.length) continue;
      const c = cs.reduce((a, b) => a + (b[0] + b[2]) / 2, 0) / cs.length;
      if (x < c) {
        idx = bar.tokens.indexOf(u[0]);
        markX = Math.min(...cs.map((b) => b[0]));
        break;
      }
      markX = Math.max(...cs.map((b) => b[2]));
    }
    cv.classList.add('lay-over');
    this.drag.drop = { bar: bi, idx, markX };
    if (old && old.bar !== bi) this.clearMark(old);
    this.drawBar(bi, markX);
  }

  clearMark(old) {
    if (old && old.bar !== 'new' && old.bar !== undefined) {
      this.drawBar(old.bar);
    }
  }

  up(ev) {
    if (this.pts && this.pts.has(ev.pointerId)) {
      this.pts.delete(ev.pointerId);
      this.pinch = 0;
      return;
    }
    const d = this.drag;
    if (!d || d.id !== ev.pointerId) return;
    this.endDrag();
    if (d.on) {
      if (d.drop) this.move(d.tok, d.drop.bar, d.drop.idx);
      this.prep.render();
    } else {
      this.sel = d.tok;
      this.prep.render();
    }
  }

  cancel(ev) {
    if (this.pts) this.pts.delete(ev.pointerId);
    if (this.drag && this.drag.id === ev.pointerId) {
      this.endDrag();
      this.prep.render();
    }
  }

  endDrag() {
    if (this.ghost) { this.ghost.remove(); this.ghost = null; }
    document.querySelectorAll('.lay-over').forEach((n) =>
      n.classList.remove('lay-over'));
    this.drag = this.drag && Object.assign(this.drag, { done: true });
    const d = this.drag;
    this.drag = null;
    this.lastDrag = d;
  }

  // ---- drawing ---------------------------------------------------------
  bind() { return this.lastDrag; }

  // group colours: one per part
  colorOf(plan) {
    const ids = [];
    for (const g of plan.groups) for (const p of g.parts) ids.push(p.id);
    const m = new Map(ids.map((id, i) => [id, COLORS[i % COLORS.length]]));
    return (id) => m.get(id) || COLORS[0];
  }

  setup(cv, w, h) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height
      !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  // the exaggeration of the cross section in the overview (px per mm)
  exaggeration(rec, w, yaw, len) {
    const px = (w - 20) / (len * Math.cos(yaw * Math.PI / 180));
    return Math.max(1, Math.min(14, 30 / (across(rec) * px)));
  }

  barScene(plan, bi, sc, simple) {
    const bar = plan.bars[bi];
    const recs = this.recs();
    const g = plan.groups.find((x) => x.key === bar.group);
    const rec = recs.find((r) => bar.cuts.some((c) => c.part === r.id))
      || recs[0];
    const col = this.colorOf(plan);
    const n = simple ? 12 : 28;
    const items = [];
    const pieces = piecesOf(bar, recs);
    const prof = rec.profile;
    const solid = Object.assign({}, prof);
    const plain = (x0, x1, color, hit) => {
      if (x1 - x0 < 0.5) return;
      items.push(...meshItems(plainMesh(solid, rec.kind, x0, x1, sc, n),
        color, hit));
    };
    plain(0, Math.min(bar.lead, bar.end), '#7d848d');
    for (const p of pieces) {
      items.push(...meshItems(pieceMesh(p, sc, n), p.tok === this.sel
        ? '#ffd23f' : col(p.id), p.tok));
    }
    const x1 = bar.length - bar.chuck;
    plain(bar.end, Math.max(bar.end, x1), '#9aa1aa', 'rest');
    plain(Math.max(bar.end, x1), bar.length, '#555b63', 'chuck');
    void g;
    return { items, pieces, rec };
  }

  bounds(bar, rec, sc) {
    const R = across(rec) / 2 * sc;
    const pts = [];
    for (const x of [0, bar.length]) {
      for (const y of [-R, R]) for (const z of [-R, R]) pts.push([x, y, z]);
    }
    return pts;
  }

  drawBar(bi, markX) {
    const info = this.cvs.get(bi);
    if (!info) return;
    const cv = info.cv;
    const w = cv.clientWidth || 600;
    const simple = this.simple();
    const ctx = this.setup(cv, w, OVER_H);
    const plan = info.plan;
    const bar = plan.bars[bi];
    const yaw = simple ? 0 : 4;
    const rec0 = info.rec;
    const sc = this.exaggeration(rec0, w, yaw, bar.length);
    const sceneObj = this.barScene(plan, bi, sc, simple);
    const cam = new Camera({ yaw, pitch: simple ? 0 : 22 });
    cam.fit(this.bounds(bar, rec0, sc), w, OVER_H, 10, true);
    cam.panY = 12;
    const items = sceneObj.items;
    const boxes = draw(ctx, w, OVER_H, cam, items, { simple });
    // labels only where the piece is wide enough
    for (const p of sceneObj.pieces) {
      const px = p.len * cam.scale;
      const b = boxes.get(p.tok);
      if (!b) continue;
      const cx = (b[0] + b[2]) / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e8edf3';
      ctx.font = 'bold 11px system-ui, sans-serif';
      if (px > 26) ctx.fillText(p.label.replace(/^.* /, ''), cx, b[1] - 15);
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillStyle = '#aeb7c2';
      if (px > 38) ctx.fillText(fix(p.len, 0), cx, b[1] - 4);
    }
    if (markX !== null && markX !== undefined) {
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(markX, 4);
      ctx.lineTo(markX, OVER_H - 4);
      ctx.stroke();
    }
    info.boxes = new Map([...boxes].filter(([k]) => typeof k === 'string'
      && k !== 'rest' && k !== 'chuck'));
    cv.dataset.boxes = JSON.stringify(Object.fromEntries([...info.boxes]
      .map(([k, b]) => [k, b.map((v) => Math.round(v))])));
    info.sc = sc;
    info.cam = cam;
    info.pieces = sceneObj.pieces;
  }

  drawDetail() {
    const cv = this.root && this.root.querySelector('.lay-detail');
    if (!cv) return;
    const plan = this.current();
    const bi = this.barIndexOf(plan, this.sel);
    if (bi < 0) return;
    const w = cv.clientWidth || 600;
    const ctx = this.setup(cv, w, DETAIL_H);
    const info = this.cvs.get(bi);
    const bar = plan.bars[bi];
    const simple = this.simple();
    const rec0 = info ? info.rec : this.recs()[0];
    const items = [];
    const col = this.colorOf(plan);
    const pieces = piecesOf(bar, this.recs());
    let cam = this.cam;
    if (simple) cam = new Camera({ yaw: 0, pitch: 0, zoom: cam.zoom });
    const pan = { x: cam.panX, y: cam.panY };
    void pan;
    if (this.whole) {
      const sc = this.exaggeration(rec0, w, cam.yaw, bar.length);
      const sObj = this.barScene(plan, bi, sc, simple);
      items.push(...sObj.items);
      cam.fit(this.bounds(bar, rec0, sc), w, DETAIL_H, 10, true);
      this.detailSc = sc;
    } else {
      const p = pieces.find((x) => x.tok === this.sel);
      if (!p) return;
      items.push(...meshItems(pieceMesh(p, 1, simple ? 16 : 48),
        col(p.id), p.tok));
      const R = across(p.rec) / 2;
      const x0 = p.x0 - (p.flip ? 0 : 0);
      const pts = [];
      for (const x of [x0, x0 + p.len]) {
        for (const y of [-R, R]) for (const z of [-R, R]) pts.push([x, y, z]);
      }
      cam.fit(pts, w, DETAIL_H, 16, false);
      this.detailSc = 1;
    }
    // the keep zoom/pan of the user: fit resets pan, zoom stays
    draw(ctx, w, DETAIL_H, cam, items, { simple });
    const note = this.root.querySelector('.lay-sc');
    if (note) {
      note.textContent = this.whole && this.detailSc > 1.05
        ? f('lay_exag', { k: dec(this.detailSc, 1) }) : '';
    }
  }

  afterRender(root) {
    this.attach(root);
    const plan = this.current();
    this.cvs = new Map();
    if (!plan.ok) return;
    const recs = this.recs();
    root.querySelectorAll('.lay-cv').forEach((cv) => {
      const bi = Number(cv.dataset.bar);
      const bar = plan.bars[bi];
      if (!bar) return;
      const rec = recs.find((r) => bar.cuts.some((c) => c.part === r.id))
        || recs[0];
      this.cvs.set(bi, { cv, plan, rec, boxes: new Map() });
      this.drawBar(bi);
    });
    this.drawDetail();
  }

  // ---- markup ----------------------------------------------------------
  html() {
    const c = this.prep.ctx;
    const e = c.esc;
    const plan = this.current();
    let s = '<h3>' + e(t('lay_h')) + '</h3><p class="muted">'
      + e(t('lay_intro')) + '</p>';
    if (!plan.ok) {
      return s + plan.problems.map((p) => '<p class="cam-err" role="alert">'
        + e(f('plan_p_' + p.key, this.cut.pargs(p))) + '</p>').join('');
    }
    const btn = (a, label, on, extra) => '<button class="' + (on ? 'b-accent'
      : 'b-dim') + '" data-cam="' + a + '"' + (extra || '') + '>'
      + e(t(label)) + '</button>';
    s += '<div class="seg lay-bar-act">'
      + btn('lay-auto', 'lay_auto', false, this.layout ? '' : ' disabled')
      + btn('lay-back', 'lay_back', false, this.undo.length ? ''
        : ' disabled')
      + '<span class="lay-state muted">' + e(this.layout ? t('lay_manual')
        : t('lay_automatic')) + '</span></div>'
      + '<div class="seg lay-mode"><button class="'
      + (this.mode === 'unit' ? 'b-accent' : 'b-dim')
      + '" data-cam="lay-mode" data-mode="unit">' + e(t('lay_m_unit'))
      + '</button><button class="' + (this.mode === 'piece' ? 'b-accent'
        : 'b-dim') + '" data-cam="lay-mode" data-mode="piece">'
      + e(t('lay_m_piece')) + '</button></div>'
      + (this.simple() ? '<p class="muted">' + e(t('lay_simple')) + '</p>'
        : '');
    if (this.msg) {
      s += '<p class="lay-msg lay-' + this.msg.kind + '" role="status">'
        + e(this.msg.text) + '</p>';
    }
    plan.bars.forEach((bar, i) => {
      const g = plan.groups.find((x) => x.key === bar.group);
      const src = bar.restId ? f('plan_rest_bar', { l: bar.restLabel
        || bar.restId, len: fix(bar.length, 2) })
        : f('plan_new_bar', { len: fix(bar.length, 2) });
      s += '<section class="lay-bar"><h4>' + e(f('plan_bar', { n: bar.no })
        + ' · ' + t('step_kind_' + g.kind) + ' ' + g.dims + ' · ' + src)
        + '</h4><canvas class="lay-cv" data-bar="' + i + '" role="img" '
        + 'aria-label="' + e(f('plan_bar', { n: bar.no })) + '"></canvas>'
        + '<p class="muted lay-rest">' + e(f('lay_rest', {
          rest: fix(bar.rest, 1), chuck: dec(bar.chuck, 0),
          n: bar.pieces })) + '</p></section>';
    });
    s += '<div class="lay-new" role="group">' + e(t('lay_new_zone'))
      + '</div>';
    s += this.detailHtml(plan);
    return s;
  }

  detailHtml(plan) {
    const e = this.prep.ctx.esc;
    const tok = this.sel;
    if (!tok) return '<p class="muted lay-hint">' + e(t('lay_pick'))
      + '</p>';
    const bi = this.barIndexOf(plan, tok);
    const bar = plan.bars[bi];
    const cut = bar.cuts.find((c) => c.tok === tok);
    const rec = this.recs().find((r) => r.id === cut.part);
    const p = rec.profile;
    const len = p.lengthShort ? dec(p.length, 2) + ' / '
      + dec(p.lengthShort, 2) : dec(p.length, 2);
    const ang = p.ends.map((x) => (x.angle ? dec(x.angle, 1) + '°' : '0°'))
      .join(' / ');
    const holes = p.holes.length ? p.holes.map((h) => 'Ø' + dec(h.d, 1)
      + ' @ ' + dec(h.pos, 1)).join(', ') : t('prof_none');
    const tabBtn = (a, key, on) => '<button class="' + (on ? 'b-accent'
      : 'b-dim') + '" data-cam="' + a + '">' + e(t(key)) + '</button>';
    const opts = plan.bars.map((b, i) => (b.gid === bar.gid ? '<option '
      + 'value="' + i + '"' + (i === bi ? ' selected' : '') + '>'
      + e(f('plan_bar', { n: b.no })) + '</option>' : '')).join('');
    return '<section class="lay-det"><h4>' + e(f('lay_det_h', { l: cut.label,
      len: fix(rec.profile.length, 1) })) + '</h4>'
      + '<p>' + e(f('lay_det_facts', { len, ang, holes, name: rec.name }))
      + '</p><div class="seg">'
      + tabBtn('lay-piece', 'lay_d_piece', !this.whole)
      + tabBtn('lay-whole', 'lay_d_whole', this.whole) + '</div>'
      + '<canvas class="lay-detail" role="img" aria-label="'
      + e(t('lay_det_aria')) + '"></canvas><p class="muted lay-sc"></p>'
      + '<p class="muted">' + e(t(this.simple() ? 'lay_det_simple'
        : 'lay_det_help')) + '</p>'
      + '<div class="seg lay-move"><button class="b-dim" data-cam="lay-left">'
      + e(t('lay_left')) + '</button><button class="b-dim" '
      + 'data-cam="lay-right">' + e(t('lay_right')) + '</button>'
      + '<label class="cam-f lay-tobar"><span>' + e(t('lay_to_bar'))
      + '</span><select data-k="lay:bar">' + opts + '<option value="new">'
      + e(t('lay_new_bar')) + '</option></select></label></div></section>';
  }
}
