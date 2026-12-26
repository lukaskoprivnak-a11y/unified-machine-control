// Unimo Studio: "Príprava" tab (drawing -> nested sheet -> G-code)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Sub tabs: Import, Shapes, Parts, Layout, Torch / nozzle, Export, Price,
// Remnants. Every sub tab has a Back button (the first one goes back to the Run tab). The
// program is only saved; it is never started from here. Geometry work
// is in cam-*.js (no DOM, unit tested).
import { icon } from './icons.js';
import { t } from './i18n.js';
import { parseDxf, buildParts } from './cam-dxf.js';
import { nest, layoutStats, moved, collisions, ROTATIONS } from './cam-nest.js';
import { buildCuts, toGcode, cutLength, DEFAULT_TORCH } from './cam-post.js';
import { orientationChart } from './cut-chart.js';
import * as G from './cam-geom.js';
import { buildShape, defaultShape, defaultHoleGroup, SHAPE_TYPES,
  HOLE_KINDS, shapeName } from './cam-shapes.js';
import { Remnants } from './prepare-rest.js';
import { Cost } from './prepare-cost.js';
import { previewSvg } from './cam-shape-view.js';
import { StepImport } from './step-import.js';
import { NozzleUI } from './nozzle-ui.js';
import { valuesFor } from './nozzle-sets.js';
import { PlatePlaceUI } from './plate-place-ui.js';
import { transformCuts, onStops } from './plate-place.js';
import { ImportList } from './import-list.js';
import { ProfilePrep } from './prepare-profile.js';
import { fix } from './fmt.js';

const $ = (id) => document.getElementById(id);
const SUBS = ['import', 'shapes', 'nest', 'torch', 'export', 'cost',
  'rest'];
const SHAPES_KEY = 'prep_shapes';
const INT_FIELDS = new Set(['n', 'nx', 'ny', 'qty']);
const PROJECT_KEY = 'unimo_prepare_project';
const TORCH_KEY = 'prep_torch';
const TORCH_VERSION = 1;

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

export class Prepare {
  // ctx: api, store, esc, setHtml, toast, log, selectFile(path),
  //      jobRunning(), goRun(), can(action)
  constructor(ctx) {
    this.ctx = ctx;
    this.sub = 'import';
    this.files = [];
    this.units = 'mm';
    this.parts = [];
    this.warnings = [];
    this.sheet = { w: 1250, h: 2500, margin: 10, gap: 6, rot: 90,
      in_holes: true, blocks: [], rest: '' };
    this.material = '';
    this.nozzle = '';
    this.torch = Object.assign({}, DEFAULT_TORCH);
    this.result = null;
    this.layout = null;        // {key, r, bad, undo, manual}: the finished one
    this.job = null;           // {key, worker}: the one being computed
    this.pick = -1;            // part chosen in the drawing
    this.whole = false;        // draw the whole sheet
    this.fname = 'unimo-cam';
    this.shape = defaultShape('rect');
    this.shapeEdit = null;
    this.tname = '';
    this.rest = new Remnants(this);
    this.cost = new Cost(this);
    this.step = new StepImport(this);
    this.profile = new ProfilePrep(this);
    this.imp = new ImportList(this);
    this.nz = new NozzleUI(this);
    this.pl = new PlatePlaceUI(this);
    this.restore();
    const root = $('view-prepare');
    root.addEventListener('click', (ev) => this.click(ev));
    root.addEventListener('change', (ev) => this.change(ev));
    root.addEventListener('dragover', (ev) => {
      if (this.sub === 'import') { ev.preventDefault(); }
    });
    root.addEventListener('drop', (ev) => {
      if (this.sub !== 'import') return;
      ev.preventDefault();
      const fl = ev.dataTransfer && ev.dataTransfer.files;
      if (fl && fl.length) this.loadMany(Array.from(fl));
    });
    root.addEventListener('pointerdown', (ev) => this.dragStart(ev));
    root.addEventListener('pointermove', (ev) => this.dragMove(ev));
    root.addEventListener('pointerup', (ev) => this.dragEnd(ev));
    root.addEventListener('pointercancel', (ev) => this.dragEnd(ev));
    // a finger on a part moves the part, anywhere else it scrolls the page
    root.addEventListener('touchstart', (ev) => {
      if (this.sub === 'nest' && !this.ctx.workMode.isProfile()
        && ev.touches.length === 1
        && this.hit(ev.touches[0]) >= 0) ev.preventDefault();
    }, { passive: false });
    ctx.store.addEventListener('change', () => {
      if (!root.hidden && this.sub !== 'torch') this.render();
    });
  }

  // ---- state ---------------------------------------------------------
  save() {
    try {
      localStorage.setItem(PROJECT_KEY, JSON.stringify({
        units: this.units,
        sheet: this.sheet, material: this.material, nozzle: this.nozzle,
        torch: this.torch, fname: this.fname, shape: this.shape }));
    } catch (e) { /* storage full or blocked: the project stays in memory */ }
  }

  restore() {
    try {
      const s = JSON.parse(localStorage.getItem(PROJECT_KEY) || 'null');
      if (!s) return;
      // drawings are never restored: the import starts empty
      Object.assign(this, { units: s.units || 'mm',
        material: s.material || '',
        nozzle: s.nozzle || '', fname: s.fname || 'unimo-cam' });
      Object.assign(this.sheet, s.sheet || {});
      if (this.sheet.rotate !== undefined) {   // before v0.4.0-rc.9
        this.sheet.rot = this.sheet.rotate ? 90 : 0;
        delete this.sheet.rotate;
      }
      Object.assign(this.torch, s.torch || {});
      if (s.shape && SHAPE_TYPES.includes(s.shape.type)) {
        this.shape = Object.assign(defaultShape(s.shape.type), s.shape);
      }
    } catch (e) { /* damaged data: start empty */ }
  }

  materials() {
    return this.ctx.store.get('materials', null) || orientationChart();
  }

  mat() {
    const l = this.materials();
    return l.find((m) => m.name === this.material) || l[0] || null;
  }

  sheetProfile() {
    const p = this.ctx.store.get(TORCH_KEY, null);
    return p && p.v === TORCH_VERSION ? p
      : { v: TORCH_VERSION, nozzles: [], extra: [] };
  }

  async saveProfile(p) {
    try { await this.ctx.store.set(TORCH_KEY, p); } catch (e) {
      this.ctx.log('!! ' + e.message);
    }
  }

  // ---- navigation ----------------------------------------------------
  open() {
    this.render();
    this.rest.load();
    if (this.sub === 'cost') this.cost.load();
  }

  go(sub) {
    this.sub = sub;
    if (sub === 'cost') this.cost.load();
    this.render();
    if (this.ctx.workMode.isProfile()) this.profile.enter(sub);
    $('views').scrollTop = 0;
  }

  back() {
    const i = SUBS.indexOf(this.sub);
    if (i <= 0) this.ctx.goRun();
    else this.go(SUBS[i - 1]);
  }

  // ---- events --------------------------------------------------------
  click(ev) {
    const b = ev.target.closest('[data-cam]');
    if (!b) return;
    const a = b.dataset.cam;
    if (a === 'back') this.back();
    else if (a === 'next') {
      if (this.sub === 'import' && this.imp.missing().length) {
        this.ctx.toast(t('imp_mat_first'));
        return;
      }
      this.go(SUBS[SUBS.indexOf(this.sub) + 1]);
    }
    else if (a === 'sub') this.go(b.dataset.sub);
    else if (a === 'pick') $('cam-file').click();
    else if (a === 'rm') {
      this.parts.splice(Number(b.dataset.i), 1);
      this.dirty();
    } else if (a === 'rm-file') this.removeFile(Number(b.dataset.i));
    else if (a === 'clear') this.clearAll(); else if (a === 'nozzle-add') this.addNozzle();
    else if (a === 'extra-add') this.addExtra();
    else if (a === 'extra-rm') this.rmExtra(Number(b.dataset.i));
    else if (a.startsWith('sh-') || a === 'num' || a === 'edit-part') {
      this.clickShape(a, b);
    } else if (a === 'download') this.download();
    else if (a.startsWith('imp-') && this.imp.click(a, b.dataset)) return;
    else if (a.startsWith('nz-') && this.nz.click(a, b.dataset)) return;
    else if (a.startsWith('pl-') && this.pl.click(a, b.dataset)) return;
    else if (a === 'step-rm') this.step.remove(b.dataset.id);
    else if (a === 'step-open') this.step.open(b.dataset.id);
    else if (a === 'mode') this.setMode(b.dataset.mode);
    else if (a.startsWith('prof-')) this.ctx.profileView.click(a);
    else if (a.startsWith('pp-') && this.profile.click(a, b.dataset)) return;
    else if (a.startsWith('sim-') && this.profile.sim) {
      this.profile.sim.click(a, b.dataset);
    }
    else if (a.startsWith('lay-') && this.ctx.workMode.isProfile()) {
      this.profile.lay.click(a, b.dataset);
    } else if (a.startsWith('plan-') || a.startsWith('br-')) {
      this.step.plan.click(a, b.dataset);
    }
    else if (a.startsWith('step-')) this.step.click(a);
    else if (a.startsWith('rest-')) this.rest.click(a, b.dataset);
    else if (a.startsWith('cost-')) this.cost.click(a);
    else if (a.startsWith('lay-')) this.clickLayout(a, b);
    else if (a === 'save') this.upload(false);
    else if (a === 'save-open') this.upload(true);
  }

  change(ev) {
    const el = ev.target;
    if (el.id === 'cam-file') {
      if (el.files.length) this.loadMany(Array.from(el.files));
      el.value = '';
      return;
    }
    if (el.id === 'step-file') {
      if (el.files.length) this.step.start(el.files[0]);
      el.value = '';
      return;
    }
    const k = el.dataset.k;
    if (!k) return;
    if (k.startsWith('imp:') && this.imp.change(k, el)) return;
    if (k.startsWith('step:')) { this.step.edit(k.slice(5), el.value); return; }
    if (k.startsWith('nz:') && this.nz.change(k, el.value)) return;
    if (k.startsWith('pl:') && this.pl.change(k, el.value)) return;
    if (k.startsWith('pp:') && this.profile.change(k, el.value, el)) return;
    if (k.startsWith('lay:') && this.profile.lay.change(k, el.value)) return;
    if (k.startsWith('sim:') && this.profile.sim) {
      this.profile.sim.change(k, el.value);
      return;
    }
    if (this.ctx.profileView.change(k, el.value)) return;
    if (this.step.plan.change(k, el.value, el)) return;
    if (k.startsWith('rest:')) { this.rest.change(k.slice(5), el.value); return; }
    if (k.startsWith('cost:')) { this.cost.change(k.slice(5), el); return; }
    if (k === 'rest-sheet') {
      if (el.value) this.rest.use(el.value); else this.rest.newSheet();
      return;
    }
    if (k === 'tname') { this.tname = el.value.slice(0, 40); return; }
    const v = el.type === 'checkbox' ? el.checked : el.value;
    if (k.startsWith('qty:')) {
      this.parts[Number(k.slice(4))].qty = Math.max(1, Math.floor(+v) || 1);
    } else if (k.startsWith('sheet.')) {
      // other sizes: it is not that remnant any more
      if (this.sheet.rest && (k === 'sheet.w' || k === 'sheet.h')) {
        this.rest.newSheet();
      }
      this.sheet[k.slice(6)] = el.type === 'checkbox' ? v : Math.max(0, +v);
    } else if (k.startsWith('torch.')) {
      const key = k.slice(6);
      this.torch[key] = key === 'dialect' ? v : Math.max(0, +v);
    } else if (k === 'material') this.material = v;
    else if (k === 'nozzle') this.nozzle = v;
    else if (k === 'fname') this.fname = v.replace(/[^\w.-]/g, '_') || 'unimo-cam';
    else if (k.startsWith('extra:')) {
      const p = this.sheetProfile();
      const [, i, part] = k.split(':');
      p.extra[Number(i)][part] = v;
      this.saveProfile(p);
      return;
    }
    this.dirty();
  }

  dirty() {
    this.result = null;
    this.save();
    this.render();
  }

  clearAll() {
    this.files = [];
    this.parts = [];
    this.warnings = [];
    this.err = '';
    this.fname = 'unimo-cam';
    this.dirty();
  }

  removeFile(i) {
    const fl = this.files[i];
    if (!fl) return;
    this.parts = this.parts.filter((p) => p.fid !== fl.id);
    this.files.splice(i, 1);
    this.fname = this.files.length === 1 ? this.files[0].prefix
      : (this.files.length ? 'unimo-cam' : 'unimo-cam');
    this.dirty();
  }

  async loadMany(list) {
    const steps = list.filter((x) => /\.(step|stp)$/i.test(x.name));
    for (const x of steps) this.step.enqueue(x);
    list = list.filter((x) => !steps.includes(x));
    if (!list.length) return;
    this.warnings = [];
    this.err = '';
    const errs = [];
    for (const file of list) {
      try {
        const r = parseDxf(await file.text());
        const base = file.name.replace(/\.[^.]*$/, '').replace(/\W+/g, '_')
          || 'dxf';
        let prefix = base;
        for (let k = 2; this.files.some((x) => x.prefix === prefix); k++) {
          prefix = base + '_' + k;
        }
        const parts = buildParts(r.contours, prefix);
        if (!parts.length) {
          errs.push(file.name + ': ' + t('cam_imp_empty'));
          continue;
        }
        const id = 'f' + Date.now() + '_' + this.files.length;
        parts.forEach((p) => { p.fid = id; });
        this.parts.push(...parts);
        this.files.push({ id, name: file.name, prefix, units: r.units,
          n: parts.length, material: '', on: true });
        this.ctx.workMode.set('sheet').then(() => {});
        this.units = r.units;
        this.warnings.push(...r.warnings);
      } catch (e) {
        errs.push(file.name + ': ' + f('cam_imp_fail', {
          err: /binary/.test(e.message) ? t('cam_imp_binary') : e.message }));
      }
    }
    this.err = errs.join(' | ');
    this.fname = this.files.length === 1 ? this.files[0].prefix : 'unimo-cam';
    this.dirty();
  }

  async addNozzle() {
    const name = ($('cam-nz-name').value || '').trim();
    if (!name) return;
    const p = this.sheetProfile();
    if (!p.nozzles.some((n) => n.name === name)) {
      p.nozzles.push({ name, note: $('cam-nz-note').value.trim() });
    }
    this.nozzle = name;
    await this.saveProfile(p);
    this.dirty();
  }

  async addExtra() {
    const p = this.sheetProfile();
    p.extra.push({ k: '', v: '' });
    await this.saveProfile(p);
    this.render();
  }

  async rmExtra(i) {
    const p = this.sheetProfile();
    p.extra.splice(i, 1);
    await this.saveProfile(p);
    this.render();
  }


  // ---- parametric shapes (Tvary) --------------------------------------
  thickness() {
    const m = this.mat();
    return m ? Number(m.thickness) || 0 : 0;
  }

  built() {
    return buildShape(this.shape, { thickness: this.thickness() });
  }

  shapeChanged() {
    this.save();
    this.render();
  }

  getPath(path) {
    return path.split('.').reduce((o, k) => (o == null ? o : o[k]),
      this.shape);
  }

  setPath(path, v) {
    const ks = path.split('.');
    const last = ks.pop();
    const o = ks.reduce((q, k) => q[k], this.shape);
    o[last] = v;
  }

  shapeTemplates() {
    const v = this.ctx.store.get(SHAPES_KEY, null);
    return v && v.v === 1 && Array.isArray(v.list) ? v.list : [];
  }

  async saveTemplates(list) {
    try { await this.ctx.store.set(SHAPES_KEY, { v: 1, list }); } catch (e) {
      this.ctx.log('!! ' + e.message);
    }
  }

  clickShape(a, b) {
    const d = b.dataset;
    const S = this.shape;
    if (a === 'sh-type') {
      this.shape = d.type === 'square'
        ? Object.assign(defaultShape('rect'), { sq: true, w: 100 })
        : defaultShape(d.type);
      this.shapeEdit = null;
      this.shapeChanged();
    } else if (a === 'num') {
      const path = d.path;
      const cur = this.getPath(path);
      const label = t(d.label);
      this.ctx.openKeypad({ label, title: label, hint: d.unit || '',
        anchor: b, units: false,
        start: cur === null || cur === undefined ? '0' : String(cur),
        onOk: (v) => {
          const last = path.split('.').pop();
          this.setPath(path, INT_FIELDS.has(last) ? Math.max(1,
            Math.round(v)) : Math.round(v * 1000) / 1000);
          this.shapeChanged();
        } });
    } else if (a === 'sh-sq') {
      S.sq = !S.sq;
      this.shapeChanged();
    } else if (a === 'sh-mode') {
      S.mode = d.mode;
      this.shapeChanged();
    } else if (a === 'sh-corner') {
      S.corner = S.corner || { kind: 'sharp', size: 10 };
      S.corner.kind = d.kind;
      this.shapeChanged();
    } else if (a === 'sh-hole-add') {
      S.holes.push(defaultHoleGroup(d.kind));
      this.shapeChanged();
    } else if (a === 'sh-hole-rm') {
      S.holes.splice(Number(d.i), 1);
      this.shapeChanged();
    } else if (a === 'sh-hole-center') {
      const g = S.holes[Number(d.i)];
      g.cx = g.cx === null ? 0 : null;
      g.cy = g.cx === null ? null : 0;
      this.shapeChanged();
    } else if (a === 'sh-add') this.addShape();
    else if (a === 'sh-cancel') {
      this.shapeEdit = null;
      this.shapeChanged();
    } else if (a === 'edit-part') {
      const p = this.parts[Number(d.i)];
      if (!p || !p.shape) return;
      this.shape = JSON.parse(JSON.stringify(p.shape));
      this.shape.qty = p.qty || 1;
      this.shapeEdit = Number(d.i);
      this.go('shapes');
    } else if (a === 'sh-tpl-save') this.saveTemplate();
    else if (a === 'sh-tpl-load') {
      const tpl = this.shapeTemplates()[Number(d.i)];
      if (!tpl) return;
      this.shape = JSON.parse(JSON.stringify(tpl.shape));
      this.shapeEdit = null;
      this.shapeChanged();
    } else if (a === 'sh-tpl-rm') {
      const list = this.shapeTemplates().slice();
      list.splice(Number(d.i), 1);
      this.saveTemplates(list).then(() => this.render());
    }
  }

  addShape() {
    const r = this.built();
    if (!r.part) return;
    const part = r.part;
    if (this.shapeEdit !== null && this.parts[this.shapeEdit]) {
      const old = this.parts[this.shapeEdit];
      part.material = old.material;
      part.on = old.on;
      this.parts[this.shapeEdit] = part;
      this.shapeEdit = null;
    } else {
      // a unique name when the same shape is added again
      let name = part.name;
      for (let k = 2; this.parts.some((q) => q.name === name); k++) {
        name = part.name + '_' + k;
      }
      part.name = name;
      this.parts.push(part);
    }
    this.ctx.toast(f('cam_sh_added', { n: part.name }));
    this.dirty();
  }

  async saveTemplate() {
    const name = (this.tname || '').trim() || shapeName(this.shape);
    const list = this.shapeTemplates().filter((x) => x.name !== name);
    list.push({ name, shape: JSON.parse(JSON.stringify(this.shape)) });
    await this.saveTemplates(list);
    this.tname = '';
    this.ctx.toast(f('cam_sh_tpl_saved', { n: name }));
    this.render();
  }

  numBtn(path, label, unit) {
    const v = this.getPath(path);
    const e = this.ctx.esc;
    return '<button class="cam-num" data-cam="num" data-path="'
      + e(path) + '" data-label="' + e(label) + '" data-unit="'
      + e(unit || '') + '"><span>' + e(t(label)) + '</span><b>'
      + e(v === null || v === undefined ? t('cam_sh_auto') : String(v))
      + '</b>' + (unit ? '<i>' + e(unit) + '</i>' : '') + '</button>';
  }

  segBtns(act, items, cur, attr) {
    const e = this.ctx.esc;
    return '<div class="seg">' + items.map(([val, label]) => '<button '
      + 'data-cam="' + act + '" data-' + attr + '="' + e(val) + '"'
      + (val === cur ? ' class="sel"' : '') + '>' + e(t(label))
      + '</button>').join('') + '</div>';
  }

  holeFields(g, i) {
    const p = 'holes.' + i + '.';
    const n = (k, l, u) => this.numBtn(p + k, l, u);
    switch (g.kind) {
      case 'corners': return n('d', 'cam_sh_f_hd', 'mm')
        + n('off', 'cam_sh_f_off', 'mm');
      case 'grid': return n('d', 'cam_sh_f_hd', 'mm')
        + n('nx', 'cam_sh_f_nx') + n('ny', 'cam_sh_f_ny')
        + n('px', 'cam_sh_f_px', 'mm') + n('py', 'cam_sh_f_py', 'mm')
        + n('x0', 'cam_sh_f_x0', 'mm') + n('y0', 'cam_sh_f_y0', 'mm');
      case 'circle': return n('d', 'cam_sh_f_hd', 'mm')
        + n('n', 'cam_sh_f_n') + n('pcd', 'cam_sh_f_pcd', 'mm')
        + n('a0', 'cam_sh_f_a0', '°')
        + '<button class="b-dim" data-cam="sh-hole-center" data-i="' + i
        + '">' + this.ctx.esc(g.cx === null ? t('cam_sh_center_own')
          : t('cam_sh_center_auto')) + '</button>'
        + (g.cx === null ? '' : n('cx', 'cam_sh_f_cx', 'mm')
          + n('cy', 'cam_sh_f_cy', 'mm'));
      case 'single': return n('d', 'cam_sh_f_hd', 'mm')
        + n('x', 'cam_sh_f_x', 'mm') + n('y', 'cam_sh_f_y', 'mm');
      default: return n('len', 'cam_sh_f_len', 'mm')
        + n('w', 'cam_sh_f_sw', 'mm') + n('x', 'cam_sh_f_x', 'mm')
        + n('y', 'cam_sh_f_y', 'mm') + n('ang', 'cam_sh_f_ang', '°');
    }
  }

  r_shapes() {
    const e = this.ctx.esc;
    const S = this.shape;
    const types = [['circle', 'cam_sh_circle'], ['ring', 'cam_sh_ring'],
      ['rect', 'cam_sh_rect'], ['square', 'cam_sh_square'],
      ['triangle', 'cam_sh_triangle'], ['flange', 'cam_sh_flange']];
    const curType = S.type === 'rect' && S.sq ? 'square' : S.type;
    let main = '';
    let pre = '';
    if (S.type === 'circle') main = this.numBtn('d', 'cam_sh_f_d', 'mm');
    else if (S.type === 'ring') {
      main = this.numBtn('d', 'cam_sh_f_d', 'mm')
        + this.numBtn('di', 'cam_sh_f_di', 'mm');
    } else if (S.type === 'rect') {
      main = this.numBtn('w', S.sq ? 'cam_sh_f_side' : 'cam_sh_f_w', 'mm')
        + (S.sq ? '' : this.numBtn('h', 'cam_sh_f_h', 'mm'));
    } else if (S.type === 'triangle') {
      pre = this.segBtns('sh-mode', [['right', 'cam_sh_tri_right'],
        ['general', 'cam_sh_tri_general']], S.mode, 'mode');
      main = (S.mode === 'general'
          ? this.numBtn('a', 'cam_sh_f_sa', 'mm')
            + this.numBtn('b', 'cam_sh_f_sb', 'mm')
            + this.numBtn('c', 'cam_sh_f_sc', 'mm')
          : this.numBtn('a', 'cam_sh_f_la', 'mm')
            + this.numBtn('b', 'cam_sh_f_lb', 'mm'));
    } else {
      main = this.numBtn('d', 'cam_sh_f_d', 'mm')
        + this.numBtn('di', 'cam_sh_f_di', 'mm')
        + this.numBtn('pcd', 'cam_sh_f_pcd', 'mm')
        + this.numBtn('n', 'cam_sh_f_n')
        + this.numBtn('hd', 'cam_sh_f_hd', 'mm')
        + this.numBtn('a0', 'cam_sh_f_a0', '°');
    }
    let corner = '';
    if (S.type === 'rect' || S.type === 'triangle') {
      const k = S.corner || { kind: 'sharp', size: 10 };
      corner = '<h4>' + e(t('cam_sh_corners')) + '</h4>'
        + this.segBtns('sh-corner', [['sharp', 'cam_sh_c_sharp'],
          ['round', 'cam_sh_c_round'], ['chamfer', 'cam_sh_c_chamfer']],
        k.kind, 'kind')
        + (k.kind === 'sharp' ? '' : '<div class="cam-nums">'
          + this.numBtn('corner.size', k.kind === 'round'
            ? 'cam_sh_f_r' : 'cam_sh_f_chamfer', 'mm') + '</div>');
    }
    const groups = S.holes.map((g, i) => '<div class="cam-hg"><div '
      + 'class="row-between"><b>' + e(t('cam_sh_h_' + g.kind)) + '</b>'
      + '<button class="b-dim" data-cam="sh-hole-rm" data-i="' + i + '">'
      + e(t('cam_remove')) + '</button></div><div class="cam-nums">'
      + this.holeFields(g, i) + '</div></div>').join('');
    const addBtns = HOLE_KINDS.filter((k) => !((S.type === 'circle'
      || S.type === 'ring' || S.type === 'flange') && k === 'corners'))
      .map((k) => '<button class="b-dim" data-cam="sh-hole-add" '
        + 'data-kind="' + k + '">+ ' + e(t('cam_sh_h_' + k)) + '</button>')
      .join('');
    const r = this.built();
    const warns = (r.error ? [{ key: r.error.key, args: r.error.args }]
      : []).concat(r.warnings);
    const tpls = this.shapeTemplates().map((x, i) => '<li><span>'
      + e(x.name) + '</span><span class="seg"><button class="b-dim" '
      + 'data-cam="sh-tpl-load" data-i="' + i + '">' + e(t('cam_sh_tpl_load'))
      + '</button><button class="b-dim" data-cam="sh-tpl-rm" data-i="' + i
      + '">' + e(t('cam_remove')) + '</button></span></li>').join('');
    const editing = this.shapeEdit !== null && this.parts[this.shapeEdit];
    return this.step.modeBar() + '<h3>' + e(t('cam_sh_h')) + '</h3>'
      + this.segBtns('sh-type', types, curType, 'type')
      + '<div class="cam-sh"><div class="cam-sh-in">' + pre
      + '<div class="cam-nums">' + main
      + this.numBtn('qty', 'cam_sh_f_qty') + '</div>'
      + (S.type === 'rect' ? '<div class="seg"><button data-cam="sh-sq"'
        + (S.sq ? ' class="sel"' : '') + '>' + e(t('cam_sh_square_lock'))
        + '</button></div>' : '')
      + corner
      + '<h4>' + e(t('cam_sh_holes')) + '</h4>' + groups
      + '<div class="seg cam-hadd">' + addBtns + '</div>'
      + '</div><div class="cam-sh-view">'
      + (r.part ? previewSvg(r, S, e) : '<p class="cam-err">'
        + e(t('cam_sh_nopreview')) + '</p>')
      + (r.part ? '<p class="muted">' + e(f('cam_sh_info', {
        w: fix(r.part.bb.w, 1), h: fix(r.part.bb.h, 1),
        holes: r.holeInfo.filter((q) => !q.inner).length,
        a: fix(r.part.area / 100, 1) })) + '</p>' : '')
      + this.warnList(warns) + '</div></div>'
      + '<div class="seg cam-sh-act"><button class="b-accent" '
      + 'data-cam="sh-add"' + (r.part ? '' : ' disabled') + '>'
      + e(editing ? t('cam_sh_save_edit') : t('cam_sh_add')) + '</button>'
      + (editing ? '<button class="b-dim" data-cam="sh-cancel">'
        + e(t('cancel')) + '</button>' : '') + '</div>'
      + '<p class="muted">' + e(t('cam_sh_note')) + '</p>'
      + '<h3>' + e(t('cam_sh_tpl_h')) + '</h3>'
      + '<div class="cam-extra"><input data-k="tname" maxlength="40" '
      + 'placeholder="' + e(t('cam_sh_tpl_name')) + '" value="'
      + e(this.tname) + '"><button class="b-dim" data-cam="sh-tpl-save">'
      + e(t('cam_sh_tpl_save')) + '</button></div>'
      + (tpls ? '<ul class="cam-files">' + tpls + '</ul>'
        : '<p class="muted">' + e(t('cam_sh_tpl_none')) + '</p>');
  }

  // ---- layout on the sheet --------------------------------------------
  // Part to part = the width of the cut + the chosen spacing
  gap() {
    const m = this.mat();
    return this.sheet.gap + (m ? Number(m.kerf) || 0 : 0);
  }

  nestInput() {
    const s = this.sheet;
    return { parts: this.activeParts().map((p) => ({ name: p.name,
      outer: p.outer,
      holes: p.holes, bb: p.bb, qty: p.qty || 1 })),
    opts: { width: s.w, height: s.h, margin: s.margin, gap: this.gap(),
      rot: s.rot, in_holes: s.in_holes, blocks: s.blocks,
      min_hole: this.torch.min_hole } };
  }

  // the parts of the included files and shapes (the rest is left out)
  activeParts() {
    const off = new Set(this.files.filter((x) => x.on === false)
      .map((x) => x.id));
    return this.parts.filter((p) => p.on !== false && !off.has(p.fid));
  }

  // The finished layout, or null while it is computed in the background
  getLayout() {
    const input = this.nestInput();
    const key = JSON.stringify(input);
    if (this.layout && this.layout.key === key) return this.layout;
    if (this.job && this.job.key === key) return null;
    if (this.job && this.job.worker) this.job.worker.terminate();
    if (this.layout && this.layout.manual) {
      this.ctx.toast(t('cam_lay_lost'));
    }
    this.layout = null;
    this.pick = -1;
    const job = { key, worker: null };
    this.job = job;
    const done = (r) => {
      if (this.job !== job) return;
      if (job.worker) job.worker.terminate();
      this.job = null;
      this.layout = { key, r, bad: [], undo: [], manual: false };
      this.result = null;
      if (!$('view-prepare').hidden) this.render();
    };
    const here = () => setTimeout(() => {      // no workers: shorter search
      if (this.job === job) {
        input.opts.budget = 1000;
        done(nest(input.parts, input.opts));
      }
    }, 30);
    try {
      job.worker = new Worker(new URL('./cam-nest-worker.js',
        import.meta.url), { type: 'module' });
      job.worker.onmessage = (ev) => done(ev.data);
      job.worker.onerror = () => here();
      job.worker.postMessage(input);
    } catch (e) { here(); }
    return null;
  }

  // A change made by hand; parts that collide stay red until moved away
  setPlaced(placed, undo) {
    const L = this.layout;
    const o = this.nestInput().opts;
    if (undo) {
      L.undo.push(undo);
      if (L.undo.length > 50) L.undo.shift();
    }
    L.manual = L.undo.length > 0;
    L.r = Object.assign({}, L.r, { placed }, layoutStats(placed, o));
    L.bad = collisions(placed, o);
    this.result = null;
    this.render();
  }

  clickLayout(a, b) {
    if (a === 'lay-whole') {
      this.whole = !this.whole;
      this.render();
      return;
    }
    const L = this.layout;
    if (!L) return;
    if (a === 'lay-undo') {
      if (L.undo.length) this.setPlaced(L.undo.pop());
    } else if (a === 'lay-reset') {
      if (L.undo.length) {
        const first = L.undo[0];
        L.undo = [];
        this.pick = -1;
        this.setPlaced(first);
      }
    } else if (a === 'lay-turn' && L.r.placed[this.pick]) {
      const placed = L.r.placed.slice();
      placed[this.pick] = moved(placed[this.pick], 0, 0,
        Number(b.dataset.deg));
      this.setPlaced(placed, L.r.placed);
    }
  }

  // Part under a finger or the mouse, -1 = none
  hit(ev) {
    const cv = $('cam-canvas');
    const v = this.view;
    if (!cv || !v || ev.target !== cv || !this.layout) return -1;
    const [x, y] = this.sheetPoint(ev);
    const list = this.layout.r.placed;
    let best = -1;                            // the smallest one wins
    list.forEach((p, i) => {
      if (!G.inPart([x, y], p)) return;
      if (best < 0 || p.w * p.h < list[best].w * list[best].h) best = i;
    });
    return best;
  }

  sheetPoint(ev) {
    const r = $('cam-canvas').getBoundingClientRect();
    const v = this.view;
    return [(ev.clientX - r.left - 1) / v.k + v.vx,
      (v.ch - (ev.clientY - r.top - 1)) / v.k + v.vy];
  }

  dragStart(ev) {
    if (this.sub !== 'nest' || ev.button || !ev.isPrimary
      || ev.target.id !== 'cam-canvas') return;
    const i = this.hit(ev);
    this.drag = { i, id: ev.pointerId, at: this.sheetPoint(ev),
      x: ev.clientX, y: ev.clientY, moved: false, placed: null, bad: false };
    if (i >= 0) {
      this.pick = i;
      try { ev.target.setPointerCapture(ev.pointerId); } catch (e) { /* gone */ }
      this.draw();
    }
  }

  dragMove(ev) {
    const d = this.drag;
    if (!d || d.id !== ev.pointerId || d.i < 0) return;
    if (!d.moved && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 4) return;
    d.moved = true;
    const [x, y] = this.sheetPoint(ev);
    const list = this.layout.r.placed;
    d.placed = list.slice();
    d.placed[d.i] = moved(list[d.i], x - d.at[0], y - d.at[1], 0);
    if (d.frame) return;
    d.frame = requestAnimationFrame(() => {
      d.frame = 0;
      if (this.drag !== d) return;
      d.bad = collisions(d.placed, this.nestInput().opts, d.i).length > 0;
      this.draw();
    });
  }

  dragEnd(ev) {
    const d = this.drag;
    if (!d || d.id !== ev.pointerId) return;
    this.drag = null;
    if (ev.type === 'pointercancel') { this.render(); return; }
    if (d.i < 0) this.pick = -1;
    if (d.placed) this.setPlaced(d.placed, this.layout.r.placed);
    else this.render();
  }

  // ---- computation ---------------------------------------------------
  compute() {
    if (this.result) return this.result;
    const mat = this.mat();
    const warns = [];
    if (!this.activeParts().length) return null;
    const L = this.getLayout();
    if (!L) return null;                      // still being computed
    const n = L.r;
    let cuts = [];
    if (L.bad.length) {
      warns.push({ key: 'cam_w_collide', args: { n: L.bad.length } });
    } else if (!mat) warns.push({ key: 'cam_w_nomat' });
    else {
      if (mat.edge_start) warns.push({ key: 'cam_w_edge' });
      const r = buildCuts(n.placed, mat, this.torch,
        { w: this.sheet.w, h: this.sheet.h, blocks: this.sheet.blocks });
      cuts = r.cuts;
      warns.push(...this.rest.warns());
      warns.push(...r.warnings);
    }
    // the plate is where the operator says: the torch must keep away from
    // the stops, the plate must fit the table
    if (cuts.length) {
      const place = this.pl.place();
      for (const h of this.pl.hits(transformCuts(cuts, place))) {
        warns.push({ key: 'pl_w_stop_hit', args: { cut: h.cut, stop: h.stop,
          d: Math.round(h.dist * 10) / 10, m: this.pl.margin() } });
      }
      warns.push(...this.pl.warnList());
      if (this.pl.touchOn()) {
        if (!this.pl.touchTable(cuts).length) {
          warns.push({ key: 'pl_w_no_touch', args: {} });
        }
        if (this.torch.safe_z < this.pl.stopHeight() + 5) {
          warns.push({ key: 'pl_w_safez', args: { h: this.pl.stopHeight() } });
        }
      }
    }
    this.result = { nest: n, cuts, warns, len: cutLength(cuts) };
    return this.result;
  }

  gcode() {
    const r = this.compute();
    const mat = this.mat();
    if (!r || !r.cuts.length || !mat) return '';
    const p = this.sheetProfile();
    const info = { date: new Date().toISOString().slice(0, 10),
      type: 'sheet',
      title: this.files.map((x) => x.name).join(', ') };
    const place = this.pl.place();
    if (this.pl.touchOn()) info.touch = this.pl.touchTable(r.cuts);
    let g = toGcode(transformCuts(r.cuts, place), mat, this.torch, info);
    const extra = [];
    if (this.sheet.rest) {
      extra.push('(sheet: ' + this.sheet.rest_label.replace(/[()]/g, '')
        + ')');
    }
    if (this.nz.name()) extra.push('(nozzle: ' + this.nz.name().replace(/[()]/g, '') + ')');
    for (const e of p.extra) {
      if (e.k) extra.push('(' + (e.k + ': ' + e.v).replace(/[()]/g, '') + ')');
    }
    if (!onStops(place)) {
      extra.push('(plate: X' + Math.round(place.x * 100) / 100 + ' Y'
        + Math.round(place.y * 100) / 100 + ' turn '
        + Math.round(place.rot * 100) / 100 + ')');
    }
    if (extra.length) {
      const lines = g.split('\n');
      lines.splice(4, 0, ...extra);
      g = lines.join('\n');
    }
    return g;
  }

  fileName() { return this.fname + '.gcode'; }

  download() {
    const g = this.gcode();
    if (!g) { this.ctx.toast(t(this.job ? 'cam_busy' : 'cam_nothing')); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([g], { type: 'text/plain' }));
    a.download = this.fileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async upload(openRun) {
    const g = this.gcode();
    if (!g) { this.ctx.toast(t(this.job ? 'cam_busy' : 'cam_nothing')); return; }
    const c = this.ctx;
    if (!await c.needLogin()) return;
    const fd = new FormData();
    fd.append('file', new Blob([g], { type: 'text/plain' }),
      this.fileName());
    try {
      const r = await fetch('/server/files/upload',
        { method: 'POST', body: fd,
          headers: c.api.authHeaders() });
      if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
      c.toast(f('cam_saved', { f: this.fileName() }));
      if (openRun) c.selectFile(this.fileName());
    } catch (e) {
      c.toast(f('cam_save_fail', { err: e.message }));
    }
  }

  // ---- rendering -----------------------------------------------------
  async setMode(mode) {
    const why = await this.ctx.workMode.set(mode);
    if (why) this.ctx.toast(f('mode_switch_err', { err: why }));
    this.render();
  }

  render() {
    if (this.drag) return;                    // the drawing is in use
    const c = this.ctx;
    if (c.workMode.isProfile()) {
      c.setHtml($('cam-body'), this.profile.screen());
      this.profile.after();
      return;
    }
    const tabs = SUBS.map((s) => '<button data-cam="sub" data-sub="' + s
      + '"' + (s === this.sub ? ' class="sel"' : '') + '>'
      + c.esc(t('cam_s_' + s)) + '</button>').join('');
    const body = this['r_' + this.sub]();
    const last = this.sub === SUBS[SUBS.length - 1];
    const nav = '<div class="seg cam-nav"><button class="b-dim" '
      + 'data-cam="back">' + c.esc(t('cam_back')) + '</button>'
      + (last ? '' : '<button class="b-accent" data-cam="next">'
        + c.esc(t('cam_next')) + '</button>') + '</div>';
    c.setHtml($('cam-body'), '<div class="seg cam-tabs">' + tabs
      + '</div>' + body + nav);
    if (this.sub === 'nest' || this.sub === 'export') this.draw();
    if (this.sub === 'nest') this.pl.after();
  }

  warnList(list) {
    return list.length ? '<ul class="cam-warn">' + list.map((w) => '<li>'
      + this.ctx.esc(f(w.key, w.args)) + '</li>').join('') + '</ul>' : '';
  }

  field(label, key, val, step) {
    return '<label class="cam-f"><span>' + this.ctx.esc(t(label))
      + '</span><input type="number" inputmode="decimal" data-k="' + key
      + '" value="' + val + '" step="' + (step || 'any') + '" min="0">'
      + '</label>';
  }

  // The Import card (sheet and profile): one picker, the state of the
  // reading, the list of the files
  importCard() {
    const e = this.ctx.esc;
    if (this.step.phase === 'review' || this.step.phase === 'edit') {
      return this.step.review();
    }
    const sheet = !this.ctx.workMode.isProfile();
    return '<h3>' + e(t('imp_h')) + '</h3>'
      + '<input id="cam-file" type="file" accept=".dxf,.DXF,.step,.stp,'
      + '.STEP,.STP" multiple hidden>'
      + '<div class="cam-drop"><button class="b-accent" data-cam="pick">'
      + e(t('imp_pick')) + '</button> '
      + (this.files.length ? '<button class="b-dim" data-cam="clear">'
        + e(t('cam_imp_clear')) + '</button>' : '')
      + '<p class="muted">' + e(t('imp_drop')) + '</p></div>'
      + this.step.html()
      + (this.err ? '<p class="cam-err">' + e(this.err) + '</p>' : '')
      + this.warnList(this.warnings)
      + this.imp.html()
      + (sheet ? '<p class="muted">' + e(t('cam_imp_note')) + '</p>'
        + '<h3>' + e(t('cam_fusion_h')) + '</h3>'
        + '<p><a id="cam-fusion" href="post/unimo-plasma.cps" download>'
        + e(t('cam_fusion_dl')) + '</a></p>'
        + '<p class="muted">' + e(t('cam_fusion_note')) + '</p>' : '');
  }

  r_import() { return this.importCard(); }

  r_rest() { return this.rest.render(); }

  r_cost() { return this.cost.render(); }

  r_nest() {
    const e = this.ctx.esc;
    const s = this.sheet;
    const mats = this.materials();
    const cur = this.mat();
    const opts = mats.map((m) => '<option' + (cur && m.name === cur.name
      ? ' selected' : '') + '>' + e(m.name) + '</option>').join('');
    let info = '';
    const r = this.parts.length ? this.compute() : null;
    if (r) {
      const st = r.nest.strip;
      info = '<p>' + e(f('cam_result', { n: r.nest.used,
        u: (r.nest.utilization * 100).toFixed(1) })) + ' '
        + e(f('cam_strip', { h: st.h.toFixed(0), rest: st.rest.toFixed(0),
          u: (st.utilization * 100).toFixed(1) })) + '</p>';
      if (r.nest.missing.length) {
        info += '<p class="cam-err">' + e(f('cam_missing', {
          list: r.nest.missing.map((m) => m.name + ' ×' + m.n).join(', ') }))
          + '</p>';
      }
      info += '<p>' + e(f('cam_len', { cut: r.len.cut.toFixed(0),
        rapid: r.len.rapid.toFixed(0) })) + '</p>' + this.warnList(r.warns);
    } else {
      info = '<p class="muted">' + e(t(this.job && this.parts.length
        ? 'cam_busy' : 'cam_parts_empty')) + '</p>';
    }
    const L = r && this.layout;
    const p = L && L.r.placed[this.pick];
    const btn = (act, label, on, extra, ic) => '<button class="b-dim" data-cam="'
      + act + '"' + (extra || '') + (on ? '' : ' disabled') + '>'
      + (ic ? icon(ic) + ' ' : '') + e(label) + '</button>';
    const tools = L ? '<div class="seg cam-lay">'
      + btn('lay-turn', '90°', p, ' data-deg="90"', 'turnLeft')
      + btn('lay-turn', '90°', p, ' data-deg="-90"', 'restart')
      + btn('lay-turn', '15°', p, ' data-deg="15"', 'turnLeft')
      + btn('lay-turn', '15°', p, ' data-deg="-15"', 'restart')
      + btn('lay-undo', t('cam_lay_undo'), L.undo.length)
      + btn('lay-reset', t('cam_lay_reset'), L.undo.length)
      + btn('lay-whole', t(this.whole ? 'cam_lay_zoom' : 'cam_lay_whole'), 1)
      + '</div><p class="muted">' + e(p ? f('cam_lay_sel', { n: p.name + ' #'
        + p.index }) : t('cam_lay_note')) + '</p>' : '';
    const rots = ROTATIONS.map((a) => '<option value="' + a + '"'
      + (a === s.rot ? ' selected' : '') + '>' + e(t('cam_rot_' + a))
      + '</option>').join('');
    return '<h3>' + e(t('cam_nest_h')) + '</h3><div class="cam-grid">'
      + this.rest.sheetSelect()
      + this.field('cam_sheet_w', 'sheet.w', s.w) + this.field('cam_sheet_h',
        'sheet.h', s.h) + this.field('cam_margin', 'sheet.margin', s.margin)
      + this.field('cam_gap', 'sheet.gap', s.gap)
      + '<label class="cam-f"><span>' + e(t('cam_rotate')) + '</span>'
      + '<select data-k="sheet.rot">' + rots + '</select></label>'
      + '<label class="cam-f"><span>' + e(t('cam_in_holes')) + '</span>'
      + '<input type="checkbox" data-k="sheet.in_holes"'
      + (s.in_holes ? ' checked' : '') + '></label>'
      + '<label class="cam-f"><span>' + e(t('cam_material')) + '</span>'
      + '<select data-k="material">' + opts + '</select></label></div>'
      + '<p class="muted">' + e(f('cam_gap_sum', { k: cur ? Number(cur.kerf)
        || 0 : 0, s: s.gap, g: Math.round(this.gap() * 100) / 100 }))
      + '</p>' + info + tools + '<canvas id="cam-canvas" class="cam-canvas"></canvas>'
      + this.pl.html(r ? r.cuts : null);
  }

  // the plate job for the live view of Operation (null = no plate)
  plateLive() {
    const r = this.parts.length ? this.compute() : null;
    const pl = this.pl;
    return { sheet: { w: this.sheet.w, h: this.sheet.h,
      t: this.thickness() || 3 }, place: pl.place(), stops: pl.stops(),
    margin: pl.margin(), stopH: pl.stopHeight(), cuts: r ? r.cuts : [],
    touch: [] };
  }

  // the jobs the assembly must have values for
  torchJobs() {
    if (this.ctx.workMode.isProfile()) {
      return this.step.list().filter((r) => r.on !== false).map((r) => ({
        name: r.name, material: r.material, thickness: r.profile.wall }));
    }
    return this.parts.length ? [{ name: t('nz_sheet_job'),
      material: this.material, thickness: this.thickness() }] : [];
  }

  r_torch() {
    const e = this.ctx.esc;
    const p = this.sheetProfile();
    const extra = p.extra.map((x, i) => '<div class="cam-extra">'
      + '<input data-k="extra:' + i + ':k" value="' + e(x.k)
      + '" maxlength="40"><input data-k="extra:' + i + ':v" value="'
      + e(x.v) + '" maxlength="60"><button class="b-dim" '
      + 'data-cam="extra-rm" data-i="' + i + '">×</button></div>').join('');
    const T = this.torch;
    return '<h3>' + e(t('cam_torch_h')) + '</h3><div class="cam-grid">'
      + this.field('cam_lead_in', 'torch.lead_in', T.lead_in)
      + this.field('cam_lead_out', 'torch.lead_out', T.lead_out)
      + this.field('cam_safe_z', 'torch.safe_z', T.safe_z)
      + this.field('cam_min_hole', 'torch.min_hole', T.min_hole)
      + '</div>' + this.nz.html(this.torchJobs())
      + '<h3>' + e(t('cam_extra_h')) + '</h3>' + extra
      + '<button class="b-dim" data-cam="extra-add">'
      + e(t('cam_extra_add')) + '</button>'
      + '<p class="muted">' + e(t('cam_extra_note')) + '</p>'
      + '<p class="muted">' + e(t('cam_torch_note')) + '</p>';
  }

  // the summary of the job: what is cut, how long, what to set on the source
  summaryHtml(r) {
    const e = this.ctx.esc;
    if (!r || !r.cuts.length) return '';
    const mat = this.mat() || {};
    const feed = Number(mat.feed) || 1000;
    const pd = Number(mat.pierce_delay) || 0.5;
    const secs = r.len.cut / feed * 60 + r.len.rapid / 6000 * 60
      + r.cuts.length * (pd + 1);
    const mm = Math.round(secs / 60);
    const v = valuesFor(this.nz.state(), this.material, this.thickness());
    const row = (k, val) => '<div><dt>' + e(t(k)) + '</dt><dd>' + e(val)
      + '</dd></div>';
    return '<dl class="cam-sum">'
      + row('sum_parts', String(this.activeParts().reduce((a, p) => a
        + (Number(p.qty) || 1), 0)))
      + row('sum_material', (mat.name || '') + ', ' + this.thickness()
        + ' mm')
      + row('sum_cut', Math.round(r.len.cut / 10) / 100 + ' m, '
        + r.cuts.length + ' ' + t('sum_pierces'))
      + row('sum_time', '~' + mm + ' min')
      + row('sum_nozzle', this.nz.name() + (v ? ': ' + f('nz_set_amps',
        { a: Math.round(v.amps) }) : ': ' + t('nz_none_short')))
      + row('sum_place', t(onStops(this.pl.place()) ? 'pl_on_stops_short'
        : 'pl_off_stops_short')) + '</dl>';
  }

  r_export() {
    const e = this.ctx.esc;
    const r = this.parts.length ? this.compute() : null;
    const d = this.torch.dialect;
    const can = r && r.cuts.length;
    return '<h3>' + e(t('cam_exp_h')) + '</h3>' + this.summaryHtml(r)
      + '<div class="cam-grid">'
      + '<label class="cam-f"><span>' + e(t('cam_dialect')) + '</span>'
      + '<select data-k="torch.dialect"><option value="core"'
      + (d === 'core' ? ' selected' : '') + '>' + e(t('cam_d_core'))
      + '</option><option value="fluidnc"' + (d === 'fluidnc' ? ' selected'
        : '') + '>' + e(t('cam_d_fluidnc')) + '</option></select></label>'
      + '<label class="cam-f"><span>' + e(t('cam_fname')) + '</span>'
      + '<input data-k="fname" value="' + e(this.fname)
      + '" maxlength="60"></label></div>'
      + (r ? this.warnList(r.warns) : '<p class="muted">'
        + e(t(this.job && this.parts.length ? 'cam_busy' : 'cam_parts_empty')) + '</p>')
      + '<div class="seg"><button class="b-dim" data-cam="download"'
      + (can ? '' : ' disabled') + '>' + e(t('cam_download')) + '</button>'
      + '<button class="b-dim" data-cam="save"' + (can ? '' : ' disabled')
      + '>' + e(t('cam_save')) + '</button><button class="b-accent" '
      + 'data-cam="save-open"' + (can ? '' : ' disabled') + '>'
      + e(t('cam_save_open')) + '</button></div>'
      + '<p class="muted">' + e(t('cam_exp_safe')) + '</p>'
      + '<h3>' + e(t('cam_preview_h')) + '</h3>'
      + '<canvas id="cam-canvas" class="cam-canvas"></canvas>';
  }

  // Sheet, parts, cutting order (numbers), lead-ins
  draw() {
    const cv = $('cam-canvas');
    if (!cv || !this.parts.length) return;
    const r = this.compute();
    if (!r) return;
    const nestTab = this.sub === 'nest';
    const drag = nestTab && this.drag && this.drag.placed ? this.drag : null;
    const placed = drag ? drag.placed : r.nest.placed;
    const bad = new Set(this.layout.bad);
    if (drag) {
      if (drag.bad) bad.add(drag.i); else bad.delete(drag.i);
    }
    const css = getComputedStyle(document.documentElement);
    const col = (n) => css.getPropertyValue(n).trim() || '#888';
    // zoom to the placed parts (the sheet is much larger than the work)
    const all = [];
    r.nest.placed.forEach((q) => q.outer.forEach((pt) => all.push(pt)));
    const bb = all.length ? G.bbox(all) : { x0: 0, y0: 0, w: 100, h: 100 };
    const pad = 12;
    const cw = Math.max(280, cv.clientWidth || 600);
    let vx = Math.max(0, bb.x0 - pad);
    let vy = Math.max(0, bb.y0 - pad);
    let vw = Math.min(this.sheet.w, bb.x0 + bb.w + pad) - vx;
    let vh = Math.min(this.sheet.h, bb.y0 + bb.h + pad) - vy;
    if (nestTab) {
      // full width and some free sheet above, so that parts can be moved
      vx = 0;
      vy = 0;
      vw = this.sheet.w;
      vh = this.whole ? this.sheet.h : Math.min(this.sheet.h,
        Math.max((bb.y0 + bb.h) * 1.25 + pad, 240 * vw / cw));
    }
    if (this.drag && this.view) ({ vx, vy, vw, vh } = this.view);
    const k = Math.min(cw / vw, (nestTab ? Math.max(520,
      window.innerHeight * 0.75) : 520) / vh);
    const ch = vh * k;
    this.view = { vx, vy, vw, vh, k, ch };
    const dpr = window.devicePixelRatio || 1;
    cv.width = cw * dpr;
    cv.height = ch * dpr;
    cv.style.height = ch + 'px';
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = col('--grid-bg');
    g.fillRect(0, 0, cw, ch);
    const X = (x) => (x - vx) * k;
    const Y = (y) => ch - (y - vy) * k;        // Y up like the machine
    g.strokeStyle = col('--line');
    g.strokeRect(X(0) + 0.5, Y(this.sheet.h) + 0.5, this.sheet.w * k - 1,
      this.sheet.h * k - 1);
    const poly = (pts) => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y))
        : g.moveTo(X(x), Y(y))));
      g.closePath();
    };
    // openings a remnant already has
    g.fillStyle = col('--line');
    this.sheet.blocks.forEach((b) => { poly(b); g.fill(); });
    g.lineWidth = 1;
    g.strokeStyle = col('--muted');
    placed.forEach((p, i) => {
      const sel = nestTab && i === this.pick;
      g.lineWidth = sel || bad.has(i) ? 2 : 1;
      g.strokeStyle = col(bad.has(i) ? '--err' : (sel ? '--text'
        : '--muted'));
      poly(p.outer);
      g.stroke();
      p.holes.forEach((h) => { poly(h); g.stroke(); });
    });
    g.lineWidth = 1;
    if (drag) return;                         // the cuts follow the new place
    // cut paths and order
    g.font = '12px sans-serif';
    r.cuts.forEach((c, i) => {
      g.strokeStyle = col(c.kind === 'hole' ? '--path-done' : '--accent');
      g.beginPath();
      c.pts.forEach(([x, y], j) => (j ? g.lineTo(X(x), Y(y))
        : g.moveTo(X(x), Y(y))));
      g.stroke();
      if (k < 0.5 && c.kind === 'hole') return;   // too small to read
      g.fillStyle = col('--text');
      g.fillText(String(i + 1), X(c.pierce[0]) + 3, Y(c.pierce[1]) - 3);
    });
  }
}
