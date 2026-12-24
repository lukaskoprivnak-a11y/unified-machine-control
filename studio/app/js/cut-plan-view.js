// Unimo Studio: the screen "Rezný plán" (Prepare, Profile mode) - the
// cutting plan of bars, the stock of bar remnants and the PDF
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { dec, fix } from './fmt.js';
import { buildPlan, optionsOf, profileKey, dimsOf, overhangOf }
  from './cam-plan.js';
import { BarRests } from './bar-rests.js';
import { cutPlanPdf } from './cut-plan-pdf.js';
import { profileItems } from './cost-profile.js';
import { newOffer } from './offer.js';
import * as settings from './settings.js';

const FONTS = ['regular', 'bold'].map((n) => new URL(
  '../fonts/inter-pdf-' + n + '.ttf', import.meta.url));

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

export class CutPlanView {
  // prep: the Prepare tab (ctx, render); step: StepImport (the saved
  // profiles); pv: ProfileView (the options of the plan are shared)
  constructor(prep, step, pv) {
    this.prep = prep;
    this.step = step;
    this.pv = pv;
    this.view = 'profiles';          // profiles | plan
    this.off = new Set();            // profile ids left out of the plan
    this.useRests = true;
    this.overhang = 'off';           // off | a | b: slanted cut shift
    this.show = 'free';
    this.form = { profile: '', length: '', place: '', note: '' };
    this.pdf = null;                 // {sig, url, name}
    this.busy = false;
    this.rests = new BarRests(prep.ctx.api, () => (prep.ctx.user
      ? prep.ctx.user() : ''));
    this.lay = null;                 // LayoutView: the manual order
  }

  async open(view) {
    this.view = view;
    if (view === 'plan') await this.rests.load();
    this.prep.render();
  }

  records() {
    return this.step.list().filter((r) => !this.off.has(r.id));
  }

  options() {
    const o = Object.assign(optionsOf(this.pv.plan()),
      { useRests: this.useRests, overhang: this.overhang });
    if (this.lay && this.lay.layout) o.layout = this.lay.layout;
    return o;
  }

  plan() {
    return buildPlan(this.records(), this.rests.list, this.options());
  }

  // ---- events ---------------------------------------------------------
  async click(a, d) {
    if (this.busy) return;
    const c = this.prep.ctx;
    this.busy = true;
    try {
      if (a === 'plan-tab') { await this.open(d.tab); return; }
      if (a === 'plan-pdf') await this.makePdf();
      else if (a === 'plan-save') await this.saveBar(Number(d.i));
      else if (a === 'plan-offer') await this.makeOffer();
      else if (a === 'plan-src') {
        await this.rests.setState(d.id, 'used');
      } else if (a === 'br-state') await this.rests.setState(d.id, d.state);
      else if (a === 'br-del') {
        const r = this.rests.list.find((x) => x.id === d.id);
        if (r && await c.confirmBox(f('plan_del_q', { l: r.label }))) {
          await this.rests.remove(r.id);
          await this.rests.load();
        }
      } else if (a === 'br-add') await this.addByHand();
    } catch (e) {
      c.toast(f('plan_fail', { err: e.message }));
    } finally { this.busy = false; }
    this.prep.render();
  }

  change(k, v, el) {
    if (k === 'cp:use') this.useRests = !!el.checked;
    else if (k === 'cp:overhang') {
      this.overhang = v === 'a' || v === 'b' ? v : 'off';
    }
    else if (k.startsWith('cp:incl:')) {
      const id = k.slice(8);
      if (el.checked) this.off.delete(id); else this.off.add(id);
    } else if (k === 'br:show') this.show = v;
    else if (k.startsWith('br:')) this.form[k.slice(3)] = v;
    else return false;
    this.prep.render();
    return true;
  }

  // the lines of an offer: the tubes of the plan with their prices
  async offerItems(rates) {
    await this.rests.load();
    const plan = this.plan();
    if (!plan.ok) return { items: [], missing: [], problem: 'of_prof_none' };
    return profileItems(plan, this.records(), rates);
  }

  async makeOffer() {
    const c = this.prep.ctx;
    const { offers, editor } = c;
    await offers.load();
    const r = await this.offerItems(offers.rates);
    if (!r.items.length) {
      c.toast(t(r.problem || 'of_prof_none'));
      return;
    }
    const o = newOffer({ company: offers.company, user: offers.user(),
      now: Date.now(), lang: settings.get('lang'), job_no: '', calc: null,
      mat: null, rates: offers.rates });
    o.items = r.items;
    o.profile_missing = r.missing;
    await editor.open(o);
  }

  async saveBar(i) {
    const plan = this.plan();
    const bar = plan.bars[i];
    if (!bar) return;
    const g = plan.groups.find((x) => x.key === bar.group);
    const r = await this.rests.saveBar(bar, g, 'plan');
    this.prep.ctx.toast(f('plan_saved', { l: r.label,
      s: t('rest_s_' + r.state) }));
  }

  async addByHand() {
    const rec = this.step.list().find((r) => r.id === this.form.profile)
      || this.step.list()[0];
    const len = Number(String(this.form.length).replace(',', '.'));
    if (!rec || !(len > 0)) return;
    await this.rests.load();
    const now = Math.round(Date.now() / 1000);
    const o = this.options();
    await this.rests.put({ id: 'b' + Date.now().toString(36)
      + Math.floor(Math.random() * 1296).toString(36),
    label: this.nextLabel(), key: profileKey(rec), kind: rec.kind,
    dims: dimsOf(rec), material: rec.material || '', length: len,
    place: this.form.place.trim(), note: this.form.note.trim(),
    state: len >= o.minRest ? 'free' : 'scrap', created: now, changed: now,
    user: this.prep.ctx.user ? this.prep.ctx.user() : '', from: '',
    reserved: {} });
    this.form.length = '';
    await this.rests.load();
  }

  nextLabel() {
    let n = 0;
    for (const r of this.rests.list) {
      const m = /^T-(\d+)$/.exec(r.label || '');
      if (m) n = Math.max(n, Number(m[1]));
    }
    return 'T-' + String(n + 1).padStart(3, '0');
  }

  // ---- the PDF ----------------------------------------------------------
  signature(plan) {
    return JSON.stringify([plan.opts, plan.bars.map((b) => [b.no, b.length,
      b.cuts.map((c) => [c.from, c.to, c.label])])]);
  }

  async makePdf() {
    const c = this.prep.ctx;
    const plan = this.plan();
    if (!plan.ok) return;
    try {
      const [regular, bold] = await Promise.all(FONTS.map(async (u) => {
        const r = await fetch(u);
        if (!r.ok) throw new Error('font ' + r.status);
        return r.arrayBuffer();
      }));
      const day = new Date().toISOString().slice(0, 10);
      const bytes = cutPlanPdf(plan, { regular, bold }, { date: day });
      if (this.pdf) URL.revokeObjectURL(this.pdf.url);
      this.pdf = { sig: this.signature(plan), name: 'rezny-plan-' + day,
        url: URL.createObjectURL(new Blob([bytes],
          { type: 'application/pdf' })) };
    } catch (e) {
      c.toast(f('plan_pdf_fail', { err: e.message }));
    }
  }

  // ---- screens -------------------------------------------------------
  num(key, label, val) {
    const e = this.prep.ctx.esc;
    return '<label class="cam-f"><span>' + e(t(label)) + '</span><input '
      + 'type="number" inputmode="decimal" data-k="plan:' + key + '" value="'
      + e(String(val)) + '" step="any" min="0"></label>';
  }

  inclHtml(list) {
    const e = this.prep.ctx.esc;
    return '<h4>' + e(t('plan_profiles_h')) + '</h4><ul class="cam-files">'
      + list.map((r) => '<li><label class="plan-incl"><input type="checkbox" '
        + 'data-k="cp:incl:' + e(r.id) + '"'
        + (this.off.has(r.id) ? '' : ' checked') + '> <span>' + e(r.name)
        + ' <span class="muted">(' + e(this.step.summary(r)) + ', '
        + e(String(r.qty)) + '×' + (r.material ? ', ' + e(r.material) : '')
        + ')</span></span></label></li>').join('') + '</ul>';
  }

  optionsHtml() {
    const e = this.prep.ctx.esc;
    const o = this.options();
    return '<h4>' + e(t('plan_options_h')) + '</h4><div class="cam-grid">'
      + this.num('bar', 'prof_bar', o.bar)
      + this.num('start', 'prof_start', o.start)
      + this.num('kerf', 'prof_kerf', o.kerf)
      + this.num('chuck', 'prof_chuck', o.chuck)
      + this.num('minRest', 'plan_min_rest', o.minRest) + '</div>'
      + '<label class="plan-incl"><input type="checkbox" data-k="cp:use"'
      + (this.useRests ? ' checked' : '') + '> <span>'
      + e(t('plan_use_rests')) + '</span></label>' + this.overhangHtml();
  }

  // the choice for a slanted cut and what the wall thickness does to it
  overhangHtml() {
    const e = this.prep.ctx.esc;
    const recs = this.records().filter((r) => r.profile
      && (r.profile.ends || []).some((x) => x && Number(x.angle) > 0));
    if (!recs.length) return '';
    const opt = (v, key) => '<option value="' + v + '"' + (this.overhang
      === v ? ' selected' : '') + '>' + e(t(key)) + '</option>';
    return '<h4>' + e(t('plan_oh_h')) + '</h4><label class="cam-f"><span>'
      + e(t('plan_oh_l')) + '</span><select data-k="cp:overhang">'
      + opt('off', 'plan_oh_off') + opt('a', 'plan_oh_a')
      + opt('b', 'plan_oh_b') + '</select></label><p class="muted">'
      + e(t('plan_oh_p')) + '</p><ul class="cam-files">' + recs.map((r) => {
        const lean = overhangOf(Number(r.profile.wall) || 0, r.profile.ends);
        return '<li>' + e(f('plan_oh_row', { name: r.name,
          wall: dec(Number(r.profile.wall) || 0, 2),
          angle: dec(Math.max(...r.profile.ends.map((x) => Number(x && x
            .angle) || 0)), 0), d: fix(lean, 2) })) + '</li>';
      }).join('') + '</ul>';
  }

  pargs(p) {
    const a = Object.assign({}, p.args);
    for (const k of ['need', 'cap', 'bar', 'lead', 'chuck']) {
      if (a[k] !== undefined) a[k] = dec(a[k], 2);
    }
    return a;
  }

  barHtml(plan, bar, i) {
    const e = this.prep.ctx.esc;
    const g = plan.groups.find((x) => x.key === bar.group);
    const src = bar.restId ? f('plan_rest_bar', { l: bar.restLabel
      || bar.restId, len: fix(bar.length, 2) })
      : f('plan_new_bar', { len: fix(bar.length, 2) });
    const head = [f('plan_bar', { n: bar.no }), t('step_kind_' + g.kind) + ' '
      + g.dims, src].concat(g.material ? [g.material] : []).join(' · ');
    const cols = ['no', 'what', 'angle', 'from', 'width', 'to', 'len',
      'piece', 'turn'];
    const rows = bar.cuts.map((c) => {
      const lenOf = (l) => (l.short !== null && l.short !== undefined
        ? fix(l.long, 2) + ' / ' + fix(l.short, 2) : fix(l.long, 2));
      let len = c.label ? lenOf(c.lens) : '';
      // a shifted cut: the change against the nominal lengths is shown
      if (c.label && c.shift && c.nom) len += ' (' + lenOf(c.nom) + ')';
      const cells = [c.no, t('plan_w_' + c.kind), c.kind === 'square' ? ''
        : fix(c.angle, 0) + '°', fix(c.from, 2), fix(c.width, 2),
      fix(c.to, 2), len, c.label, c.turn === null || c.turn === undefined
        ? '' : c.turn + '°'];
      return '<tr>' + cells.map((x, j) => '<td' + (j > 1 && j < 7
        ? ' class="num"' : '') + '>' + e(String(x)) + '</td>').join('')
        + '</tr>';
    }).join('');
    const shifted = bar.cuts.filter((c) => c.shift && c.kind === 'slant');
    let act = '';
    const o = plan.opts;
    if (bar.restLen > 0) {
      act += '<button class="' + (bar.keep ? 'b-accent' : 'b-dim')
        + '" data-cam="plan-save" data-i="' + i + '">' + e(bar.keep
        ? f('plan_save_rest', { len: fix(bar.restLen, 1) })
        : f('plan_save_scrap', { len: fix(bar.restLen, 1),
          min: dec(o.minRest, 0) })) + '</button> ';
    }
    const srcRec = bar.restId && this.rests.list.find((x) =>
      x.id === bar.restId);
    if (srcRec && srcRec.state === 'free') {
      act += '<button class="b-dim" data-cam="plan-src" data-id="'
        + e(srcRec.id) + '">' + e(f('plan_src_used', { l: srcRec.label }))
        + '</button>';
    }
    return '<section class="plan-bar"><h4>' + e(head) + '</h4>'
      + '<div class="plan-scroll"><table class="cam-table plan-cuts"><thead>'
      + '<tr>' + cols.map((k, j) => '<th' + (j > 1 && j < 7 ? ' class="num"'
        : '') + '>' + e(t('plan_c_' + k)) + '</th>').join('') + '</tr>'
      + '</thead><tbody>' + rows + '</tbody></table></div>'
      + (shifted.length ? '<p class="muted">' + e(f('plan_oh_shift', { n: shifted
        .length, d: fix(Math.max(...shifted.map((c) => Math.abs(c.shift))),
        2) })) + '</p>' : '')
      + '<p><b>' + e(f('plan_rest_line', { rest: fix(bar.rest, 2),
        chuck: dec(bar.chuck, 0) })) + '</b></p>'
      + (act ? '<div class="seg plan-act">' + act + '</div>' : '')
      + '</section>';
  }

  pdfHtml(plan) {
    const e = this.prep.ctx.esc;
    const ok = this.pdf && this.pdf.sig === this.signature(plan);
    if (!ok) {
      return '<div class="seg plan-act"><button class="b-accent" '
        + 'data-cam="plan-pdf">' + e(t('plan_pdf_make')) + '</button></div>';
    }
    return '<div class="seg plan-act"><a class="btn b-accent" '
      + 'data-file="pdf" href="' + this.pdf.url + '" download="'
      + e(this.pdf.name) + '.pdf">' + e(t('plan_pdf_get')) + '</a>'
      + '<a class="btn b-dim" data-file="open" href="' + this.pdf.url
      + '" target="_blank" rel="noopener">' + e(t('plan_pdf_open'))
      + '</a></div>';
  }

  stock(list) {
    const e = this.prep.ctx.esc;
    const c = this.prep.ctx;
    const rows = this.rests.list.filter((r) => r.state === this.show)
      .sort((a, b) => b.changed - a.changed);
    const n = (s) => this.rests.list.filter((r) => r.state === s).length;
    const btn = (act, label, id, extra, cls) => '<button class="'
      + (cls || 'b-dim') + '" data-cam="' + act + '" data-id="' + e(id)
      + '"' + (extra || '') + '>' + e(t(label)) + '</button>';
    const li = (r) => '<li class="rest-row"><div class="rest-txt"><b>'
      + e(r.label) + '</b> <span>' + e(t('step_kind_' + r.kind) + ' '
      + r.dims + ' · ' + f('plan_len', { len: fix(r.length, 1) }))
      + '</span><span class="muted">' + e([r.material, r.place
        ? t('rest_place') + ': ' + r.place : '', r.note, r.user]
        .filter((x) => x).join(' · ')) + '</span></div><div class="seg">'
      + (r.state === 'free'
        ? btn('br-state', 'rest_to_used', r.id, ' data-state="used"')
          + btn('br-state', 'rest_to_scrap', r.id, ' data-state="scrap"')
        : btn('br-state', 'rest_to_free', r.id, ' data-state="free"')
          + (c.can('settings') ? btn('br-del', 'cam_remove', r.id) : ''))
      + '</div></li>';
    const opts = list.map((r) => '<option value="' + e(r.id) + '"'
      + (r.id === this.form.profile ? ' selected' : '') + '>' + e(r.name
      + ' (' + this.step.summary(r) + ')') + '</option>').join('');
    const fld = (k, label, mode) => '<label class="cam-f"><span>'
      + e(t(label)) + '</span><input ' + (mode ? 'type="number" '
      + 'inputmode="decimal" min="1" step="any" ' : 'maxlength="'
      + (k === 'note' ? 120 : 40) + '" ') + 'data-k="br:' + k + '" value="'
      + e(this.form[k]) + '"></label>';
    return '<h3>' + e(t('plan_stock_h')) + '</h3><p class="muted">'
      + e(t('plan_stock_note')) + '</p>'
      + (this.rests.err ? '<p class="cam-err">' + e(this.rests.err) + '</p>'
        : '')
      + '<label class="cam-f rest-show"><span>' + e(t('rest_show'))
      + '</span><select data-k="br:show">' + ['free', 'used', 'scrap']
        .map((s) => '<option value="' + s + '"' + (s === this.show
          ? ' selected' : '') + '>' + e(t('rest_s_' + s)) + ' (' + n(s)
          + ')</option>').join('') + '</select></label>'
      + (rows.length ? '<ul class="cam-files">' + rows.map(li).join('')
        + '</ul>' : '<p class="muted">' + e(t('rest_none')) + '</p>')
      + (list.length ? '<h4>' + e(t('plan_add_h')) + '</h4><div '
        + 'class="cam-grid"><label class="cam-f"><span>'
        + e(t('plan_f_profile')) + '</span><select data-k="br:profile">'
        + opts + '</select></label>' + fld('length', 'plan_f_length', true)
        + fld('place', 'rest_place') + fld('note', 'rest_note') + '</div>'
        + '<div class="seg"><button class="b-accent" data-cam="br-add">'
        + e(t('plan_add')) + '</button></div>' : '');
  }
}
