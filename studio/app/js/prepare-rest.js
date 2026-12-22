// Unimo Studio: "Zvyšky" (sheet remnants) in the "Príprava" tab
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The library is shared by every panel of the machine: one entry of the
// API server database per remnant (namespace below), so two panels never
// overwrite each other's list. Operators may add remnants and change
// their state, deleting is offered to the admin only.
import { t } from './i18n.js';
import { largestRect, skeleton, restArea, nextLabel, clean, usable }
  from './cam-rest.js';

const NS = 'unimo_remnants';
const MIN_SIDE = 50;          // smaller pieces are not worth storing

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

export class Remnants {
  // p: the Prepare panel (sheet, layout, materials, render)
  constructor(p) {
    this.p = p;
    this.list = [];
    this.err = '';
    this.kind = '';           // rect | whole | manual
    this.cur = null;          // the form: {key, kind, sizes, form}
    this.show = 'free';
    this.busy = false;
  }

  async load() {
    try {
      const r = await this.p.ctx.api.call('server.database.get_item',
        { namespace: NS });
      this.list = Object.entries(r.value || {}).map(([id, v]) =>
        clean(id, v)).filter((x) => x);
      this.err = '';
    } catch (e) {
      this.list = [];
      // the namespace exists only after the first remnant
      this.err = /not found/i.test(e.message) ? '' : e.message;
    }
    this.p.render();
  }

  async put(r) {
    const v = Object.assign({}, r);
    delete v.id;
    await this.p.ctx.api.call('server.database.post_item',
      { namespace: NS, key: r.id, value: v });
  }

  user() { return this.p.ctx.user ? this.p.ctx.user() : ''; }

  // ---- what can be stored ---------------------------------------------
  // The finished layout without collisions
  layout() {
    const p = this.p;
    if (!p.parts.length) return null;
    const L = p.getLayout();
    return L && !L.bad.length && L.r.placed.length ? L.r.placed : null;
  }

  proposal(kind) {
    const s = this.p.sheet;
    const mat = this.p.mat();
    const placed = kind === 'manual' ? null : this.layout();
    if (kind === 'manual' || !placed) return { w: 1000, h: 500, blocks: [] };
    if (kind === 'whole') {
      return skeleton(s, placed, s.blocks, Number(mat && mat.kerf) || 0);
    }
    const r = largestRect(s, placed, s.blocks, this.p.gap());
    return r && Math.min(r.w, r.h) >= MIN_SIDE
      ? { w: r.w, h: r.h, x: r.x, y: r.y, blocks: [] } : null;
  }

  // The form follows the layout until something is typed in
  current() {
    const placed = this.layout();
    let kind = this.kind;
    if (!kind || (kind !== 'manual' && !placed)) {
      kind = placed ? 'rect' : 'manual';
    }
    const key = kind + (kind === 'manual' ? '' : this.p.layout.key
      + '|' + this.p.layout.undo.length);
    if (this.cur && this.cur.key === key) return this.cur;
    const mat = this.p.mat();
    this.cur = { key, kind, sizes: this.proposal(kind),
      form: Object.assign({ place: '', note: '' }, this.cur ? {
        place: this.cur.form.place } : {}, {
        label: nextLabel(this.list), material: mat ? mat.name : '' }) };
    return this.cur;
  }

  // ---- events ----------------------------------------------------------
  change(k, v) {
    const c = this.current();
    if (k === 'show') this.show = v;
    else if (k === 'w' || k === 'h') {
      const max = c.kind === 'manual' ? 20000 : this.proposal(c.kind)[k];
      c.sizes = Object.assign({}, c.sizes, { [k]: Math.max(1,
        Math.min(max, Number(v) || 0)) });
    } else c.form[k] = String(v).slice(0, k === 'note' ? 120 : 40);
    this.p.render();
  }

  async click(a, d) {
    if (this.busy) return;
    const c = this.p.ctx;
    this.busy = true;
    try {
      if (a === 'rest-kind') { this.kind = d.kind; this.cur = null; }
      else if (a === 'rest-save') await this.save();
      else if (a === 'rest-use') this.use(d.id);
      else if (a === 'rest-new') this.newSheet();
      else if (a === 'rest-state') await this.state(d.id, d.state);
      else if (a === 'rest-del') {
        const r = this.list.find((x) => x.id === d.id);
        if (r && await c.confirmBox(f('rest_del_q', { l: r.label }))) {
          await c.api.call('server.database.delete_item',
            { namespace: NS, key: r.id });
          await this.load();
        }
      }
    } catch (e) {
      c.toast(f('rest_fail', { err: e.message }));
    } finally { this.busy = false; }
    this.p.render();
  }

  async save() {
    const cur = this.current();
    if (!cur.sizes) return;
    const p = this.p;
    const mat = p.materials().find((m) => m.name === cur.form.material);
    const label = cur.form.label.trim() || nextLabel(this.list);
    await this.load();
    if (this.list.some((r) => r.label === label && r.state === 'free')) {
      p.ctx.toast(f('rest_dup', { l: label }));
      return;
    }
    const now = Math.round(Date.now() / 1000);
    const from = cur.kind === 'manual' ? '' : (p.sheet.rest_label || '');
    await this.put({ id: 'r' + Date.now().toString(36)
      + Math.floor(Math.random() * 1296).toString(36), label,
    w: cur.sizes.w, h: cur.sizes.h, blocks: cur.sizes.blocks,
    material: cur.form.material, thickness: Number(mat && mat.thickness) || 0,
    place: cur.form.place.trim(), note: cur.form.note.trim(), state: 'free',
    created: now, changed: now, user: this.user(), from });
    // the piece this one was cut from is not there any more
    const old = cur.kind !== 'manual' && this.list.find((r) =>
      r.id === p.sheet.rest);
    if (old && old.state === 'free') {
      await this.put(Object.assign({}, old, { state: 'used', changed: now }));
    }
    this.cur = null;
    this.show = 'free';
    p.ctx.toast(f('rest_saved', { l: label }));
    await this.load();
  }

  async state(id, state) {
    await this.load();
    const r = this.list.find((x) => x.id === id);
    if (!r) return;
    await this.put(Object.assign({}, r, { state,
      changed: Math.round(Date.now() / 1000) }));
    await this.load();
  }

  // The remnant becomes the sheet of the layout, with its material
  use(id) {
    const r = this.list.find((x) => x.id === id);
    const p = this.p;
    if (!r) return;
    const s = p.sheet;
    if (!s.rest) s.full = { w: s.w, h: s.h };
    Object.assign(s, { w: r.w, h: r.h, blocks: r.blocks, rest: r.id,
      rest_label: r.label, rest_mat: r.material });
    if (p.materials().some((m) => m.name === r.material)) {
      p.material = r.material;
    }
    this.cur = null;
    p.dirty();
    p.go('nest');
  }

  newSheet() {
    const s = this.p.sheet;
    Object.assign(s, s.full || {}, { blocks: [], rest: '', rest_label: '',
      rest_mat: '' });
    this.cur = null;
    this.p.dirty();
  }

  // ---- rendering --------------------------------------------------------
  // The choice of the sheet above the layout
  sheetSelect() {
    const e = this.p.ctx.esc;
    const s = this.p.sheet;
    const fit = usable(this.list, this.p.mat());
    const cur = s.rest && !fit.some((r) => r.id === s.rest)
      ? '<option value="' + e(s.rest) + '" selected>' + e(s.rest_label)
        + '</option>' : '';
    return '<label class="cam-f"><span>' + e(t('rest_sheet')) + '</span>'
      + '<select data-k="rest-sheet"><option value="">'
      + e(t('rest_new_sheet')) + '</option>' + cur + fit.map((r) =>
        '<option value="' + e(r.id) + '"' + (r.id === s.rest ? ' selected'
          : '') + '>' + e(r.label + ' – ' + r.w + ' × ' + r.h + ' mm'
          + (r.place ? ', ' + r.place : '')) + '</option>').join('')
      + '</select></label>';
  }

  warns() {
    const s = this.p.sheet;
    const m = this.p.mat();
    return s.rest && m && s.rest_mat !== m.name ? [{ key: 'rest_w_mat',
      args: { l: s.rest_label, m: s.rest_mat } }] : [];
  }

  // Picture of a remnant: the sheet and its openings
  svg(r, big) {
    const pts = (b) => 'M' + b.map((q) => (+q[0]).toFixed(0) + ' '
      + (r.h - q[1]).toFixed(0)).join('L') + 'Z';
    return '<svg class="rest-pic' + (big ? ' big' : '') + '" viewBox="' + [-r.w * 0.02, -r.h * 0.02,
      r.w * 1.04, r.h * 1.04].map((v) => v.toFixed(1)).join(' ')
      + '" aria-hidden="true"><path fill-rule="evenodd" d="M0 0H' + r.w
      + 'V' + r.h + 'H0Z' + r.blocks.map(pts).join('') + '"/></svg>';
  }

  row(r) {
    const e = this.p.ctx.esc;
    const btn = (act, label, extra, cls) => '<button class="'
      + (cls || 'b-dim') + '" data-cam="' + act + '" data-id="' + e(r.id)
      + '"' + (extra || '') + '>' + e(t(label)) + '</button>';
    const st = (s, label) => btn('rest-state', label,
      ' data-state="' + s + '"');
    const day = r.created ? new Date(r.created * 1000).toLocaleDateString()
      : '';
    return '<li class="rest-row">' + this.svg(r) + '<div class="rest-txt">'
      + '<b>' + e(r.label) + '</b> <span>' + e(r.w + ' × ' + r.h + ' mm')
      + '</span><span class="muted">' + e([r.material, f('rest_area',
        { a: restArea(r).toFixed(2) }), r.blocks.length
        ? f('rest_openings', { n: r.blocks.length }) : ''].filter((x) => x)
        .join(' · ')) + '</span><span class="muted">' + e([r.place
        ? t('rest_place') + ': ' + r.place : '', r.note, day, r.user]
        .filter((x) => x).join(' · ')) + '</span></div><div class="seg">'
      + (r.state === 'free' ? btn('rest-use', 'rest_use', '', 'b-accent')
        + st('used', 'rest_to_used') + st('scrap', 'rest_to_scrap')
        : st('free', 'rest_to_free') + (this.p.ctx.can('settings')
          ? btn('rest-del', 'cam_remove') : '')) + '</div></li>';
  }

  render() {
    const e = this.p.ctx.esc;
    const p = this.p;
    const c = this.current();
    const has = !!this.layout();
    const waiting = !has && p.job && p.parts.length;
    const seg = (act, items, cur, attr) => p.segBtns(act, items, cur, attr);
    const fld = (k, label, type) => '<label class="cam-f"><span>'
      + e(t(label)) + '</span><input ' + (type === 'num'
      ? 'type="number" inputmode="decimal" min="1" value="'
        + (c.sizes ? c.sizes[k] : '') + '"' : 'maxlength="'
        + (k === 'note' ? 120 : 40) + '" value="' + e(c.form[k]) + '"')
      + ' data-k="rest:' + k + '"></label>';
    const mats = p.materials().map((m) => '<option' + (m.name
      === c.form.material ? ' selected' : '') + '>' + e(m.name)
      + '</option>').join('');
    let form = '';
    if (!c.sizes) {
      form = '<p class="muted">' + e(t('rest_small')) + '</p>';
    } else {
      form = '<p class="muted">' + e(t('rest_h_' + c.kind)) + (c.sizes.x
        === undefined ? '' : ' ' + e(f('rest_at', { x: c.sizes.x,
        y: c.sizes.y }))) + '</p><div class="cam-grid">'
        + (c.kind === 'whole' ? '' : fld('w', 'rest_w', 'num')
          + fld('h', 'rest_hh', 'num'))
        + '<label class="cam-f"><span>' + e(t('cam_material')) + '</span>'
        + '<select data-k="rest:material"' + (c.kind === 'manual' ? ''
          : ' disabled') + '>' + mats + '</select></label>'
        + fld('label', 'rest_label') + fld('place', 'rest_place')
        + fld('note', 'rest_note') + '</div>'
        + (c.kind === 'whole' ? this.svg(c.sizes, true) : '')
        + (c.kind !== 'manual' && p.sheet.rest ? '<p class="muted">'
          + e(f('rest_old', { l: p.sheet.rest_label })) + '</p>' : '')
        + '<div class="seg"><button class="b-accent" data-cam="rest-save">'
        + e(t('rest_save')) + '</button></div>';
    }
    const kinds = (has ? [['rect', 'rest_k_rect'], ['whole', 'rest_k_whole']]
      : []).concat([['manual', 'rest_k_manual']]);
    const rows = this.list.filter((r) => r.state === this.show)
      .sort((a, b) => b.changed - a.changed);
    const n = (s) => this.list.filter((r) => r.state === s).length;
    return '<h3>' + e(t('rest_add')) + '</h3>'
      + (waiting ? '<p class="muted">' + e(t('cam_busy')) + '</p>' : '')
      + seg('rest-kind', kinds, c.kind, 'kind') + form
      + '<h3>' + e(t('rest_lib')) + '</h3>'
      + (this.err ? '<p class="cam-err">' + e(this.err) + '</p>' : '')
      + '<label class="cam-f rest-show"><span>' + e(t('rest_show'))
      + '</span><select data-k="rest:show">' + ['free', 'used', 'scrap']
        .map((s) => '<option value="' + s + '"' + (s === this.show
          ? ' selected' : '') + '>' + e(t('rest_s_' + s)) + ' (' + n(s)
          + ')</option>').join('') + '</select></label>'
      + (rows.length ? '<ul class="cam-files">' + rows.map((r) =>
        this.row(r)).join('') + '</ul>' : '<p class="muted">'
        + e(t('rest_none')) + '</p>');
  }
}
