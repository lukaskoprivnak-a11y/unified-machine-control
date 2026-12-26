// Unimo Studio: the Prepare tab in Profile mode - the same cards as for a
// sheet (Import, Tvary, Kusy, Rozloženie, Horák / tryska, Export / Páliť,
// Cena, Zvyšky), with tubes and rectangular tubes
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { dec, fix } from './fmt.js';
import { LayoutView } from './layout-view.js';
import { saddleSvg } from './profile-saddle.js';
import { emptyShape, emptyHole, recordOf, shapeOf } from './profile-shape.js';
import { defaultRows, rowFor, MATERIALS, FIELDS, TORCH_VERSION }
  from './profile-torch.js';
import { kgPerM } from './cost-profile.js';

const SUBS = ['import', 'shapes', 'nest', 'torch', 'export', 'cost',
  'rest'];
const TORCH_KEY = 'prof_torch';

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

export class ProfilePrep {
  constructor(prep) {
    this.prep = prep;
    this.cut = prep.step.plan;
    this.lay = new LayoutView(prep, this.cut);
    this.cut.lay = this.lay;
    this.sf = emptyShape('tube');
    this.sfId = '';                   // the record being changed
    this.sfErr = [];
    this.rows = null;
    this.sim = null;                  // the simulation (profile-run.js)
  }

  get step() { return this.prep.step; }

  // ---- stored cutting parameters ----------------------------------------
  torchRows() {
    if (this.rows) return this.rows;
    const v = this.prep.ctx.store.get(TORCH_KEY, null);
    this.rows = v && v.v === TORCH_VERSION && Array.isArray(v.rows)
      ? v.rows : defaultRows();
    return this.rows;
  }

  async saveTorch() {
    try {
      await this.prep.ctx.store.set(TORCH_KEY, { v: TORCH_VERSION,
        rows: this.rows });
    } catch (e) {
      this.prep.ctx.toast(f('pp_t_nosave', { err: e.message }));
    }
  }

  // ---- screen ------------------------------------------------------------
  screen() {
    const c = this.prep.ctx;
    const e = c.esc;
    if (this.step.phase === 'review' || this.step.phase === 'edit') {
      return this.step.review();
    }
    const sub = this.prep.sub;
    const tabs = SUBS.map((s) => '<button data-cam="sub" data-sub="' + s
      + '"' + (s === sub ? ' class="sel"' : '') + '>'
      + e(t('cam_s_' + s)) + '</button>').join('');
    const body = this['r_' + sub]();
    const last = sub === SUBS[SUBS.length - 1];
    const nav = '<div class="seg cam-nav"><button class="b-dim" '
      + 'data-cam="back">' + e(t('cam_back')) + '</button>'
      + (last ? '' : '<button class="b-accent" data-cam="next">'
        + e(t('cam_next')) + '</button>') + '</div>';
    return '<div class="seg cam-tabs">' + tabs
      + '</div>' + body + nav;
  }

  after() {
    const root = document.getElementById('cam-body');
    if (this.prep.sub === 'nest' && root) this.lay.afterRender(root);
    if (this.sim && this.prep.sub === 'export') this.sim.after(root);
  }

  // entering a card: what it needs loaded
  async enter(sub) {
    if (sub === 'nest' || sub === 'rest' || sub === 'export') {
      await this.cut.rests.load();
      this.prep.render();
    }
  }

  // ---- 1 Import ----------------------------------------------------------
  r_import() { return this.prep.importCard(); }

  // ---- 2 Tvary -----------------------------------------------------------
  r_shapes() {
    const e = this.prep.ctx.esc;
    const s = this.sf;
    const tube = s.kind === 'tube';
    const fld = (key, label, extra) => '<label class="cam-f"><span>'
      + e(t(label)) + '</span><input ' + (extra || 'type="number" '
      + 'inputmode="decimal" min="0" step="any"') + ' data-k="pp:s:' + key
      + '" value="' + e(String(s[key])) + '"></label>';
    let h = this.step.modeBar() + '<h3>' + e(t('pp_sh_h'))
      + '</h3><p class="muted">'
      + e(t('pp_sh_intro')) + '</p><div class="seg">'
      + ['tube', 'rect'].map((k) => '<button class="' + (s.kind === k
        ? 'b-accent' : 'b-dim') + '" data-cam="pp-kind" data-kind="' + k
        + '">' + e(t('step_kind_' + k)) + '</button>').join('') + '</div>'
      + '<div class="cam-grid">'
      + fld('name', 'step_f_name', 'type="text" maxlength="60"')
      + fld('material', 'pp_material', 'type="text" maxlength="30"')
      + fld('qty', 'step_f_qty', 'type="number" inputmode="numeric" '
        + 'min="1" step="1"');
    if (tube) h += fld('od', 'step_f_od');
    else h += fld('w', 'step_f_w') + fld('h', 'step_f_h')
      + fld('rOuter', 'step_f_ro');
    h += fld('wall', 'step_f_wall') + fld('length', 'pp_len_long')
      + '</div>';
    const prev = recordOf(s, 'x');
    h += this.endEditor(0, tube, prev) + this.endEditor(1, tube, prev);
    if (!tube) {
      h += '<label class="cam-f"><span>' + e(t('pp_across')) + '</span>'
        + '<select data-k="pp:s:across"><option value="w"'
        + (s.across === 'w' ? ' selected' : '') + '>' + e(t('pp_across_w'))
        + '</option><option value="h"' + (s.across === 'h' ? ' selected'
          : '') + '>' + e(t('pp_across_h')) + '</option></select></label>';
    }
    h += '<p class="muted">' + e(t('sad_torch')) + '</p>'
      + '<h4>' + e(t('pp_holes_h')) + '</h4>';
    s.holes.forEach((hl, i) => {
      const hf = (k, label, extra) => '<label class="cam-f"><span>'
        + e(t(label)) + '</span><input type="number" inputmode="decimal" '
        + 'step="any" data-k="pp:h:' + i + ':' + k + '" value="'
        + e(String(hl[k])) + '"' + (extra || '') + '></label>';
      const sh = hl.shape || 'circle';
      h += '<div class="seg pp-hole-shape">' + ['circle', 'square', 'rect']
        .map((k) => '<button class="' + (sh === k ? 'b-accent' : 'b-dim')
          + '" data-cam="pp-hole-shape" data-i="' + i + '" data-shape="' + k
          + '">' + e(t('hole_' + k)) + '</button>').join('') + '</div>';
      h += '<div class="cam-grid pp-hole">'
        + hf('d', sh === 'circle' ? 'pp_hole_d' : 'hole_len')
        + (sh === 'rect' ? hf('b', 'hole_b') : '')
        + hf('pos', 'pp_hole_pos') + hf('azimuth', 'pp_hole_az')
        + '<label class="plan-incl"><input type="checkbox" '
        + 'data-k="pp:h:' + i + ':through"' + (hl.through ? ' checked' : '')
        + '> <span>' + e(t('step_hole_through')) + '</span></label>'
        + '<button class="b-dim" data-cam="pp-hole-rm" data-i="' + i + '">'
        + e(t('cam_remove')) + '</button></div>';
    });
    h += '<div class="seg"><button class="b-dim" data-cam="pp-hole-add">+ '
      + e(t('pp_hole_add')) + '</button></div>';
    if (this.sfErr.length) {
      h += '<ul class="cam-warn" role="alert">' + this.sfErr.map((x) =>
        '<li>' + e(f(x.key, x.args)) + '</li>').join('') + '</ul>';
    }
    if (prev.rec) {
      h += '<div class="pp-preview">' + this.prep.ctx.profileView
        .svg3d(prev.rec, true) + '</div>';
    }
    if (prev.rec && prev.rec.profile.lengthShort) {
      h += '<p class="muted">' + e(f('step_len_both', {
        a: dec(prev.rec.profile.length, 2),
        b: dec(prev.rec.profile.lengthShort, 2) })) + '</p>';
    }
    h += '<div class="seg"><button class="b-accent" data-cam="pp-shape-save">'
      + e(t(this.sfId ? 'prof_save' : 'pp_sh_add')) + '</button>'
      + (this.sfId ? '<button class="b-dim" data-cam="pp-shape-cancel">'
        + e(t('prof_close')) + '</button>' : '') + '</div>';
    return h;
  }

  // one end: type, the turn, the angle or the other tube
  endEditor(i, tube, prev) {
    const e = this.prep.ctx.esc;
    const s = this.sf;
    const ty = s['t' + i] === 'saddle' ? 'saddle'
      : (s['t' + i] === 'slant' || Number(s['a' + i]) > 0 ? 'slant'
        : 'straight');
    const inp = (key, label) => '<label class="cam-f"><span>'
      + e(t(label)) + '</span><input type="number" inputmode="decimal" '
      + 'step="any" data-k="pp:s:' + key + i + '" value="'
      + e(String(s[key + i] === undefined ? '' : s[key + i]))
      + '"></label>';
    const types = tube ? ['straight', 'slant', 'saddle']
      : ['straight', 'slant'];
    let h = '<div class="pp-end"><h4>' + e(f('sad_end', { n: i + 1 }))
      + '</h4><div class="seg">' + types.map((k) => '<button class="'
        + (ty === k ? 'b-accent' : 'b-dim') + '" data-cam="pp-end-type" '
        + 'data-i="' + i + '" data-type="' + k + '">' + e(t('sad_t_' + k))
        + '</button>').join('') + '</div>';
    if (ty === 'slant') {
      h += '<div class="cam-grid">' + inp('a', 'pp_angle' + i)
        + inp('z', 'sad_turn') + '</div>';
    } else if (ty === 'saddle') {
      const sd = prev.info && prev.info.saddles.find((x) => x.end === i);
      h += '<div class="cam-grid">' + inp('p', 'sad_od2')
        + inp('q', 'sad_angle') + inp('z', 'sad_turn') + '</div>'
        + '<div class="sad-pic-box">' + saddleSvg(s['q' + i], 110)
        + (sd ? '<p class="muted">' + e(f('sad_info', { depth: dec(sd.depth,
          1), gap: dec(sd.gap, 1), at: Math.round(sd.gapAt) })) + '</p>'
          : '') + '</div>';
    }
    return h + '</div>';
  }

  async saveShape() {
    const r = recordOf(this.sf, this.sfId || 'p' + Date.now());
    this.sfErr = r.errors;
    if (!r.rec) { this.prep.render(); return; }
    const list = this.step.list().slice();
    r.rec.saved = new Date().toISOString().slice(0, 10);
    const at = list.findIndex((x) => x.id === this.sfId);
    if (at >= 0) list[at] = r.rec; else list.push(r.rec);
    if (!await this.step.saveList(list.slice(-200))) return;
    await this.step.setActive(r.rec.id);
    this.prep.ctx.toast(f('step_saved', { n: r.rec.name }));
    this.sf = emptyShape(this.sf.kind);
    this.sfId = '';
    this.prep.sub = 'import';
    this.prep.render();
  }

  async setQty(id, qty) {
    const q = Math.max(1, Math.min(9999, Math.floor(+qty) || 1));
    const list = this.step.list().map((r) => (r.id === id
      ? Object.assign({}, r, { qty: q }) : r));
    await this.step.saveList(list);
    this.prep.render();
  }

  // ---- 4 Rozloženie ------------------------------------------------------
  r_nest() {
    const e = this.prep.ctx.esc;
    const list = this.step.list();
    if (!list.length) {
      return '<h3>' + e(t('lay_h')) + '</h3><p class="cam-err">'
        + e(t('plan_none')) + '</p>';
    }
    let h = this.lay.html();
    const plan = this.lay.current();
    h += this.cut.optionsHtml();
    if (plan.ok) {
      const o = plan.opts;
      h += '<h4>' + e(t('pp_cuts_h')) + '</h4><p class="muted">'
        + e(f('plan_how', { start: dec(o.start, 2), kerf: dec(o.kerf, 2),
          chuck: dec(o.chuck, 2) })) + '</p>';
      plan.bars.forEach((bar, i) => { h += this.cut.barHtml(plan, bar, i); });
      h += this.cut.pdfHtml(plan);
    }
    return h;
  }

  // ---- 5 Horák / tryska -------------------------------------------------
  r_torch() {
    const e = this.prep.ctx.esc;
    const rows = this.torchRows();
    let h = '<h3>' + e(t('pp_t_h')) + '</h3><p class="muted">'
      + e(t('pp_t_intro')) + '</p><div class="plan-scroll">'
      + '<table class="cam-table pp-torch"><thead><tr><th>'
      + e(t('pp_material')) + '</th>' + FIELDS.map((k) => '<th class="num">'
      + e(t('pp_t_' + k)) + '</th>').join('') + '<th></th></tr></thead>'
      + '<tbody>';
    rows.forEach((r, i) => {
      h += '<tr><td><input list="pp-mats" data-k="pp:tm:' + i + '" value="'
        + e(r.material) + '" maxlength="20" aria-label="'
        + e(t('pp_material')) + '"></td>' + FIELDS.map((k) => '<td><input '
        + 'type="number" inputmode="decimal" step="any" min="0" '
        + 'data-k="pp:t:' + i + ':' + k + '" value="' + e(String(r[k]))
        + '" aria-label="' + e(t('pp_t_' + k)) + '"></td>').join('')
        + '<td><button class="b-dim" data-cam="pp-t-rm" data-i="' + i
        + '">' + e(t('cam_remove')) + '</button></td></tr>';
    });
    h += '</tbody></table></div><datalist id="pp-mats">' + MATERIALS.map(
      (m) => '<option value="' + e(m) + '">').join('') + '</datalist>'
      + '<div class="seg"><button class="b-dim" data-cam="pp-t-add">+ '
      + e(t('pp_t_add')) + '</button><button class="b-dim" '
      + 'data-cam="pp-t-reset">' + e(t('pp_t_reset')) + '</button></div>'
      + '<h4>' + e(t('pp_t_use_h')) + '</h4><ul class="cam-files">';
    const list = this.step.list();
    h += list.map((r) => {
      const row = rowFor(rows, r.material, r.profile.wall);
      return '<li><span>' + e(r.name) + ' <span class="muted">('
        + e(r.material || '–') + ', ' + e(t('pp_wall')) + ' '
        + e(dec(r.profile.wall, 2)) + ')</span></span><span>'
        + (row ? e(f('pp_t_row', { a: row.amps, v: row.feed, p: dec(
          row.pierce, 2), h: dec(row.height, 1) }))
          : '<b class="cam-err">' + e(t('pp_t_none')) + '</b>')
        + '</span></li>';
    }).join('') + '</ul>';
    return h;
  }

  // ---- 6 Export / Páliť --------------------------------------------------
  r_export() {
    const e = this.prep.ctx.esc;
    let h = '<h3>' + e(t('pp_ex_h')) + '</h3><div class="seg">'
      + '<button class="b-dim" data-cam="pp-nc" disabled>'
      + e(t('cam_download')) + '</button><button class="b-dim" '
      + 'data-cam="pp-nc2" disabled>' + e(t('cam_save')) + '</button>'
      + '<button class="b-dim" data-cam="pp-nc3" disabled>'
      + e(t('cam_save_open')) + '</button></div><p class="muted">'
      + e(t('pp_ex_info')) + '</p>';
    h += this.sim ? this.sim.html(true, false) : '<p class="muted">'
      + e(this.prep.ctx.workMode.blockedText()) + this.prep.ctx.workMode
        .setupButton(e) + '</p>';
    return h;
  }

  // ---- 7 Cena ------------------------------------------------------------
  r_cost() {
    const e = this.prep.ctx.esc;
    const c = this.prep.ctx;
    let h = '<h3>' + e(t('pp_cost_h')) + '</h3><p class="muted">'
      + e(t('pp_cost_intro')) + '</p>';
    if (!this.step.list().length) {
      return h + '<p class="cam-err">' + e(t('plan_none')) + '</p>';
    }
    if (c.can('settings')) {
      h += '<div class="seg plan-act"><button class="b-accent" data-cam='
        + '"plan-offer">' + e(t('plan_offer')) + '</button></div>'
        + this.prep.cost.profileForm(this.cut.records());
    } else h += '<p class="muted">' + e(t('pp_cost_rights')) + '</p>';
    return h;
  }

  // ---- 8 Zvyšky ----------------------------------------------------------
  r_rest() {
    return this.cut.stock(this.step.list());
  }

  // ---- events ------------------------------------------------------------
  click(a, d) {
    if (a === 'pp-kind') {
      this.sf = Object.assign(emptyShape(d.kind), { name: this.sf.name,
        material: this.sf.material, qty: this.sf.qty });
    } else if (a === 'pp-hole-add') this.sf.holes.push(emptyHole());
    else if (a === 'pp-hole-rm') this.sf.holes.splice(Number(d.i), 1);
    else if (a === 'pp-end-type') {
      const i = Number(d.i);
      this.sf['t' + i] = d.type;
      if (d.type !== 'slant') this.sf['a' + i] = '0';
      if (d.type === 'saddle' && !this.sf['p' + i]) {
        this.sf['p' + i] = String(this.sf.od);
      }
    } else if (a === 'pp-hole-shape') {
      const hl = this.sf.holes[Number(d.i)];
      hl.shape = d.shape;
      if (d.shape === 'rect' && !hl.b) hl.b = hl.d;
    }
    else if (a === 'pp-shape-save') { this.saveShape(); return true; }
    else if (a === 'pp-shape-cancel') {
      this.sf = emptyShape(this.sf.kind);
      this.sfId = '';
      this.sfErr = [];
    } else if (a === 'pp-qty') {
      const r = this.step.list().find((x) => x.id === d.id);
      if (r) this.setQty(d.id, r.qty + Number(d.d));
      return true;
    } else if (a === 'pp-t-add') {
      this.torchRows().push({ material: 'S235', from: 1, to: 3, amps: 45,
        feed: 2000, pierce: 0.5, height: 3, kerf: 1.6 });
      this.saveTorch();
    } else if (a === 'pp-t-rm') {
      this.torchRows().splice(Number(d.i), 1);
      this.saveTorch();
    } else if (a === 'pp-t-reset') {
      this.rows = defaultRows();
      this.saveTorch();
    } else return false;
    this.prep.render();
    return true;
  }

  change(k, v, el) {
    if (k.startsWith('pp:s:')) {
      this.sf[k.slice(5)] = v;
    } else if (k.startsWith('pp:h:')) {
      const [, , i, key] = k.split(':');
      const h = this.sf.holes[Number(i)];
      h[key] = key === 'through' ? !!el.checked : v;
      if (key === 'd' && h.shape === 'square') h.b = v;
    } else if (k.startsWith('pp:q:')) {
      this.setQty(k.slice(5), v);
      return true;
    } else if (k.startsWith('pp:tm:')) {
      this.torchRows()[Number(k.slice(6))].material = v.trim();
      this.saveTorch();
    } else if (k.startsWith('pp:t:')) {
      const [, , i, key] = k.split(':');
      this.torchRows()[Number(i)][key] = Math.max(0, +String(v)
        .replace(',', '.') || 0);
      this.saveTorch();
    } else return false;
    this.prep.render();
    return true;
  }

  // a saved record into the form of the shapes card
  edit(rec) {
    this.sf = shapeOf(rec);
    this.sfId = rec.id;
    this.prep.sub = 'shapes';
    this.prep.render();
  }
}

export { SUBS as PROFILE_SUBS, fix };
