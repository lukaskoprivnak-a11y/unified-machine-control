// Unimo Studio: "Príprava" tab (drawing -> nested sheet -> G-code)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Sub tabs: Import, Parts, Layout, Torch / nozzle, Export. Every sub tab
// has a Back button (the first one goes back to the Run tab). The
// program is only saved; it is never started from here. Geometry work
// is in cam-*.js (no DOM, unit tested).
import { t } from './i18n.js';
import { parseDxf, buildParts } from './cam-dxf.js';
import { nest } from './cam-nest.js';
import { buildCuts, toGcode, cutLength, DEFAULT_TORCH } from './cam-post.js';
import { orientationChart } from './cut-chart.js';
import * as G from './cam-geom.js';

const $ = (id) => document.getElementById(id);
const SUBS = ['import', 'parts', 'nest', 'torch', 'export'];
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
    this.sheet = { w: 1250, h: 2500, margin: 10, gap: 6, rotate: true };
    this.material = '';
    this.nozzle = '';
    this.torch = Object.assign({}, DEFAULT_TORCH);
    this.result = null;
    this.fname = 'unimo-cam';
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
        torch: this.torch, fname: this.fname }));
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
      Object.assign(this.torch, s.torch || {});
    } catch (e) { /* damaged data: start empty */ }
  }

  materials() {
    return this.ctx.store.get('materials', null) || orientationChart();
  }

  mat() {
    const l = this.materials();
    return l.find((m) => m.name === this.material) || l[0] || null;
  }

  profile() {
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
  open() { this.render(); }

  go(sub) {
    this.sub = sub;
    this.render();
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
    else if (a === 'next') this.go(SUBS[SUBS.indexOf(this.sub) + 1]);
    else if (a === 'sub') this.go(b.dataset.sub);
    else if (a === 'pick') $('cam-file').click();
    else if (a === 'rm') {
      this.parts.splice(Number(b.dataset.i), 1);
      this.dirty();
    } else if (a === 'rm-file') this.removeFile(Number(b.dataset.i));
    else if (a === 'clear') this.clearAll(); else if (a === 'nozzle-add') this.addNozzle();
    else if (a === 'extra-add') this.addExtra();
    else if (a === 'extra-rm') this.rmExtra(Number(b.dataset.i));
    else if (a === 'download') this.download();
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
    const k = el.dataset.k;
    if (!k) return;
    const v = el.type === 'checkbox' ? el.checked : el.value;
    if (k.startsWith('qty:')) {
      this.parts[Number(k.slice(4))].qty = Math.max(1, Math.floor(+v) || 1);
    } else if (k.startsWith('sheet.')) {
      this.sheet[k.slice(6)] = el.type === 'checkbox' ? v : Math.max(0, +v);
    } else if (k.startsWith('torch.')) {
      const key = k.slice(6);
      this.torch[key] = key === 'dialect' ? v : Math.max(0, +v);
    } else if (k === 'material') this.material = v;
    else if (k === 'nozzle') this.nozzle = v;
    else if (k === 'fname') this.fname = v.replace(/[^\w.-]/g, '_') || 'unimo-cam';
    else if (k.startsWith('extra:')) {
      const p = this.profile();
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
          n: parts.length });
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
    const p = this.profile();
    if (!p.nozzles.some((n) => n.name === name)) {
      p.nozzles.push({ name, note: $('cam-nz-note').value.trim() });
    }
    this.nozzle = name;
    await this.saveProfile(p);
    this.dirty();
  }

  async addExtra() {
    const p = this.profile();
    p.extra.push({ k: '', v: '' });
    await this.saveProfile(p);
    this.render();
  }

  async rmExtra(i) {
    const p = this.profile();
    p.extra.splice(i, 1);
    await this.saveProfile(p);
    this.render();
  }

  // ---- computation ---------------------------------------------------
  compute() {
    if (this.result) return this.result;
    const mat = this.mat();
    const warns = [];
    if (!this.parts.length) return null;
    const n = nest(this.parts, { width: this.sheet.w, height: this.sheet.h,
      margin: this.sheet.margin, gap: this.sheet.gap,
      rotate: this.sheet.rotate });
    let cuts = [];
    if (!mat) warns.push({ key: 'cam_w_nomat' });
    else {
      if (mat.edge_start) warns.push({ key: 'cam_w_edge' });
      const r = buildCuts(n.placed, mat, this.torch);
      cuts = r.cuts;
      warns.push(...r.warnings);
    }
    this.result = { nest: n, cuts, warns, len: cutLength(cuts) };
    return this.result;
  }

  gcode() {
    const r = this.compute();
    const mat = this.mat();
    if (!r || !r.cuts.length || !mat) return '';
    const p = this.profile();
    const info = { date: new Date().toISOString().slice(0, 10),
      title: this.files.map((x) => x.name).join(', ') };
    let g = toGcode(r.cuts, mat, this.torch, info);
    const extra = [];
    if (this.nozzle) extra.push('(nozzle: ' + this.nozzle.replace(/[()]/g, '') + ')');
    for (const e of p.extra) {
      if (e.k) extra.push('(' + (e.k + ': ' + e.v).replace(/[()]/g, '') + ')');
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
    if (!g) { this.ctx.toast(t('cam_nothing')); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([g], { type: 'text/plain' }));
    a.download = this.fileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async upload(openRun) {
    const g = this.gcode();
    if (!g) { this.ctx.toast(t('cam_nothing')); return; }
    const c = this.ctx;
    const fd = new FormData();
    fd.append('file', new Blob([g], { type: 'text/plain' }),
      this.fileName());
    try {
      const r = await fetch(c.api.withConn('/server/files/upload'),
        { method: 'POST', body: fd });
      if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
      c.toast(f('cam_saved', { f: this.fileName() }));
      if (openRun) c.selectFile(this.fileName());
    } catch (e) {
      c.toast(f('cam_save_fail', { err: e.message }));
    }
  }

  // ---- rendering -----------------------------------------------------
  render() {
    const c = this.ctx;
    const tabs = SUBS.map((s) => '<button data-cam="sub" data-sub="' + s
      + '"' + (s === this.sub ? ' class="sel"' : '') + '>'
      + c.esc(t('cam_s_' + s)) + '</button>').join('');
    const body = this['r_' + this.sub]();
    const last = this.sub === SUBS[SUBS.length - 1];
    const nav = '<div class="seg cam-nav"><button class="b-dim" '
      + 'data-cam="back">' + c.esc(t('cam_back')) + '</button>'
      + (last ? '' : '<button class="b-accent" data-cam="next">'
        + c.esc(t('cam_next')) + '</button>') + '</div>';
    c.setHtml($('cam-body'), '<div class="seg cam-tabs">' + tabs + '</div>'
      + body + nav);
    if (this.sub === 'nest' || this.sub === 'export') this.draw();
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

  r_import() {
    const e = this.ctx.esc;
    const list = this.files.length ? '<ul class="cam-files">'
      + this.files.map((x, i) => '<li><span>' + e(x.name) + ' <span '
        + 'class="muted">(' + e(x.units) + ', ' + e(f('cam_imp_pieces',
          { n: x.n })) + ')</span></span><button class="b-dim" '
        + 'data-cam="rm-file" data-i="' + i + '">' + e(t('cam_remove'))
        + '</button></li>').join('') + '</ul>'
      : '<p class="muted">' + e(t('cam_imp_none')) + '</p>';
    return '<h3>' + e(t('cam_imp_h')) + '</h3>'
      + '<input id="cam-file" type="file" accept=".dxf,.DXF" multiple hidden>'
      + '<div class="cam-drop"><button class="b-accent" data-cam="pick">'
      + e(t('cam_imp_pick')) + '</button> '
      + (this.files.length ? '<button class="b-dim" data-cam="clear">'
        + e(t('cam_imp_clear')) + '</button>' : '')
      + '<p class="muted">' + e(t('cam_imp_drop')) + '</p></div>'
      + list
      + (this.files.length ? '<p>' + e(f('cam_imp_total', {
        files: this.files.length, n: this.parts.length })) + '</p>' : '')
      + (this.err ? '<p class="cam-err">' + e(this.err) + '</p>' : '')
      + this.warnList(this.warnings)
      + '<p class="muted">' + e(t('cam_imp_note')) + '</p>'
      + '<h3>' + e(t('cam_step_h')) + '</h3>'
      + '<button class="b-dim" disabled>' + e(t('cam_step_pick'))
      + '</button>'
      + '<p class="muted">' + e(t('cam_step_note')) + '</p>';
  }

  r_parts() {
    const e = this.ctx.esc;
    if (!this.parts.length) {
      return '<h3>' + e(t('cam_parts_h')) + '</h3><p class="muted">'
        + e(t('cam_parts_empty')) + '</p>';
    }
    const rows = this.parts.map((p, i) => '<tr><td>' + e(p.name) + '</td>'
      + '<td>' + p.bb.w.toFixed(1) + ' × ' + p.bb.h.toFixed(1) + ' mm</td>'
      + '<td>' + p.holes.length + '</td>'
      + '<td><input type="number" min="1" step="1" class="cam-qty" '
      + 'data-k="qty:' + i + '" value="' + (p.qty || 1) + '"></td>'
      + '<td><button class="b-dim" data-cam="rm" data-i="' + i + '">'
      + e(t('cam_remove')) + '</button></td></tr>').join('');
    return '<h3>' + e(t('cam_parts_h')) + '</h3><table class="cam-table">'
      + '<tr><th></th><th>' + e(t('cam_size')) + '</th><th>'
      + e(t('cam_holes')) + '</th><th>' + e(t('cam_qty')) + '</th><th></th>'
      + '</tr>' + rows + '</table>';
  }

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
      info = '<p>' + e(f('cam_result', { n: r.nest.used,
        u: (r.nest.utilization * 100).toFixed(1) })) + '</p>';
      if (r.nest.missing.length) {
        info += '<p class="cam-err">' + e(f('cam_missing', {
          list: r.nest.missing.map((m) => m.name + ' ×' + m.n).join(', ') }))
          + '</p>';
      }
      info += '<p>' + e(f('cam_len', { cut: r.len.cut.toFixed(0),
        rapid: r.len.rapid.toFixed(0) })) + '</p>' + this.warnList(r.warns);
    } else info = '<p class="muted">' + e(t('cam_parts_empty')) + '</p>';
    return '<h3>' + e(t('cam_nest_h')) + '</h3><div class="cam-grid">'
      + this.field('cam_sheet_w', 'sheet.w', s.w) + this.field('cam_sheet_h',
        'sheet.h', s.h) + this.field('cam_margin', 'sheet.margin', s.margin)
      + this.field('cam_gap', 'sheet.gap', s.gap)
      + '<label class="cam-f"><span>' + e(t('cam_rotate')) + '</span>'
      + '<input type="checkbox" data-k="sheet.rotate"'
      + (s.rotate ? ' checked' : '') + '></label>'
      + '<label class="cam-f"><span>' + e(t('cam_material')) + '</span>'
      + '<select data-k="material">' + opts + '</select></label></div>'
      + info + '<canvas id="cam-canvas" class="cam-canvas"></canvas>';
  }

  r_torch() {
    const e = this.ctx.esc;
    const p = this.profile();
    const nz = '<option value="">' + e(t('cam_nozzle_none')) + '</option>'
      + p.nozzles.map((n) => '<option' + (n.name === this.nozzle
        ? ' selected' : '') + ' value="' + e(n.name) + '">' + e(n.name
        + (n.note ? ' – ' + n.note : '')) + '</option>').join('');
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
      + '<label class="cam-f"><span>' + e(t('cam_nozzle')) + '</span>'
      + '<select data-k="nozzle">' + nz + '</select></label></div>'
      + '<div class="cam-extra"><input id="cam-nz-name" placeholder="'
      + e(t('cam_nozzle_name')) + '" maxlength="40"><input id="cam-nz-note"'
      + ' placeholder="' + e(t('cam_nozzle_note')) + '" maxlength="60">'
      + '<button class="b-accent" data-cam="nozzle-add">'
      + e(t('cam_nozzle_add')) + '</button></div>'
      + '<h3>' + e(t('cam_extra_h')) + '</h3>' + extra
      + '<button class="b-dim" data-cam="extra-add">'
      + e(t('cam_extra_add')) + '</button>'
      + '<p class="muted">' + e(t('cam_extra_note')) + '</p>'
      + '<p class="muted">' + e(t('cam_torch_note')) + '</p>';
  }

  r_export() {
    const e = this.ctx.esc;
    const r = this.parts.length ? this.compute() : null;
    const d = this.torch.dialect;
    const can = r && r.cuts.length;
    return '<h3>' + e(t('cam_exp_h')) + '</h3><div class="cam-grid">'
      + '<label class="cam-f"><span>' + e(t('cam_dialect')) + '</span>'
      + '<select data-k="torch.dialect"><option value="core"'
      + (d === 'core' ? ' selected' : '') + '>' + e(t('cam_d_core'))
      + '</option><option value="fluidnc"' + (d === 'fluidnc' ? ' selected'
        : '') + '>' + e(t('cam_d_fluidnc')) + '</option></select></label>'
      + '<label class="cam-f"><span>' + e(t('cam_fname')) + '</span>'
      + '<input data-k="fname" value="' + e(this.fname)
      + '" maxlength="60"></label></div>'
      + (r ? this.warnList(r.warns) : '<p class="muted">'
        + e(t('cam_parts_empty')) + '</p>')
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
    const css = getComputedStyle(document.documentElement);
    const col = (n) => css.getPropertyValue(n).trim() || '#888';
    // zoom to the placed parts (the sheet is much larger than the work)
    const all = [];
    r.nest.placed.forEach((q) => q.outer.forEach((pt) => all.push(pt)));
    const bb = all.length ? G.bbox(all) : { x0: 0, y0: 0, w: 100, h: 100 };
    const pad = 12;
    const vx = Math.max(0, bb.x0 - pad);
    const vy = Math.max(0, bb.y0 - pad);
    const vw = Math.min(this.sheet.w, bb.x0 + bb.w + pad) - vx;
    const vh = Math.min(this.sheet.h, bb.y0 + bb.h + pad) - vy;
    const cw = Math.max(280, cv.clientWidth || 600);
    const k = Math.min(cw / vw, 520 / vh);
    const ch = vh * k;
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
    g.lineWidth = 1;
    g.strokeStyle = col('--muted');
    for (const p of r.nest.placed) {
      poly(p.outer);
      g.stroke();
      p.holes.forEach((h) => { poly(h); g.stroke(); });
    }
    // cut paths and order
    g.font = '12px sans-serif';
    r.cuts.forEach((c, i) => {
      g.strokeStyle = col(c.kind === 'hole' ? '--path-done' : '--accent');
      g.beginPath();
      c.pts.forEach(([x, y], j) => (j ? g.lineTo(X(x), Y(y))
        : g.moveTo(X(x), Y(y))));
      g.stroke();
      g.fillStyle = col('--text');
      g.fillText(String(i + 1), X(c.pierce[0]) + 3, Y(c.pierce[1]) - 3);
    });
  }
}
