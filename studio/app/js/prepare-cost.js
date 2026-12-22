// Unimo Studio: "Cena" (price calculation) in the "Príprava" tab
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Admin only: the server hands out rates and quotes to the admin alone
// (studio_access, /server/studio_history/cost_*), the tab only follows.
// The numbers come from the finished layout; a quote keeps a copy of the
// rates, so a later change of the rates does not change it.
import { t } from './i18n.js';
import { parse } from './gcode.js';
import { machineParams, toolParams, toolWithMaterial } from './job-time.js';
import { withDefaults, calculate, jobData, group, density, AREAS }
  from './cost.js';
import { quotePdf, quoteCsv, money, dec, symbol } from './quote.js';

const FONTS = ['regular', 'bold'].map((n) => new URL(
  '../fonts/inter-pdf-' + n + '.ttf', import.meta.url));

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

export function hms(sec) {
  const s = Math.round(sec || 0);
  return Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60))
    .padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

export function saveBlob(data, name, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// The files of a quote; used here and in the work log
export async function quoteFile(q, kind, logo) {
  const name = 'ponuka-' + String(q.job_no).replace(/[^\w.-]+/g, '_');
  if (kind === 'csv') {
    saveBlob(quoteCsv(q, q.lang), name + '.csv', 'text/csv;charset=utf-8');
    return;
  }
  const [regular, bold] = await Promise.all(FONTS.map(async (u) => {
    const r = await fetch(u);
    if (!r.ok) throw new Error('font ' + r.status);
    return r.arrayBuffer();
  }));
  saveBlob(quotePdf(q, q.lang, { regular, bold }, logo), name + '.pdf',
    'application/pdf');
}

// Any picture the browser can show as a small JPEG on white
export async function makeLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image();
    await new Promise((ok, bad) => {
      im.onload = ok;
      im.onerror = () => bad(new Error(t('cost_logo_bad')));
      im.src = url;
    });
    const w0 = im.naturalWidth || 800;
    const h0 = im.naturalHeight || 300;
    const k = Math.min(1, 800 / w0, 400 / h0);
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w0 * k));
    cv.height = Math.max(1, Math.round(h0 * k));
    const g = cv.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(im, 0, 0, cv.width, cv.height);
    return { w: cv.width, h: cv.height,
      jpeg: cv.toDataURL('image/jpeg', 0.9).split(',')[1] };
  } finally { URL.revokeObjectURL(url); }
}

export class Cost {
  constructor(p) {
    this.p = p;
    this.rates = null;         // from the server
    this.draft = null;         // rates being edited
    this.err = '';
    this.busy = false;
    this.form = { job_no: '', customer: '', note: '', repeat: 1, lang: 'sk' };
  }

  allowed() { return this.p.ctx.can('settings'); }

  // Called on every refresh of the login: only a change of the role may
  // redraw the form (a half typed number would be lost)
  accessChanged() {
    if (this.seen === this.allowed()) return;
    this.seen = this.allowed();
    if (!this.allowed()) { this.rates = null; this.draft = null; }
    if (this.p.sub !== 'cost') return;
    this.p.render();
    this.load();
  }

  async load() {
    if (!this.allowed()) return;
    if (this.draft || this.loading) return;
    this.loading = true;
    try {
      const r = await this.p.ctx.api.call(
        'server.studio_history.get_cost_rates');
      this.rates = withDefaults(r.rates);
      this.draft = withDefaults(r.rates);
      this.err = '';
    } catch (e) {
      this.err = /Method not found/i.test(e.message) ? t('cost_old_server')
        : e.message;
    }
    this.loading = false;
    if (!this.allowed()) { this.rates = null; this.draft = null; }
    this.p.render();
  }

  dirty() {
    return JSON.stringify(this.rates) !== JSON.stringify(this.draft);
  }

  // Time of the program of this layout with the torch set to this
  // material: the same estimate as in the header once it is loaded
  time(r, mat) {
    const { api } = this.p.ctx;
    const name = api.toolName();
    const conf = (api.settings || {})[String(name).toLowerCase()];
    const machine = machineParams(api.status, api.settings);
    // FluidNC has no pierce cycle, its heights and dwells are in the program
    const tool = this.p.torch.dialect === 'fluidnc' ? null
      : toolParams(toolWithMaterial(name ? api.status[name] : null, mat),
        conf);
    const key = JSON.stringify([machine, tool, mat.feed]);
    if (this.timed !== r || this.timedKey !== key) {
      this.timed = r;
      this.timedKey = key;
      this.timedAs = parse(this.p.gcode(), { machine, tool }).time;
    }
    return this.timedAs;
  }

  // {calc, mat} of the finished layout, or null
  result() {
    const p = this.p;
    const r = p.parts.length ? p.compute() : null;
    const mat = p.mat();
    if (!r || !mat || !r.cuts.length || !this.draft) return null;
    const job = jobData(r.nest.placed, r.cuts, r.len, p.sheet, r.nest.strip,
      this.time(r, mat));
    return { mat, calc: calculate(job, mat, this.draft, this.form) };
  }

  quote() {
    const r = this.result();
    if (!r) return null;
    const F = this.form;
    return { job_no: F.job_no.trim(), customer: F.customer.trim(),
      note: F.note.trim(), lang: F.lang, ts: Math.round(Date.now() / 1000),
      material: r.mat.name, thickness: Number(r.mat.thickness) || 0,
      // the logo is kept once, with the rates
      rates: Object.assign({}, this.draft, { logo: null }), calc: r.calc };
  }

  async pickLogo(el) {
    const file = el.files[0];
    el.value = '';
    if (!file) return;
    try {
      const logo = await makeLogo(file);
      if (this.draft) this.draft.logo = logo;
    } catch (e) { this.p.ctx.toast(f('cost_fail', { err: e.message })); }
    this.p.render();
  }

  change(k, el) {
    if (k === 'logo') { this.pickLogo(el); return; }
    const v = el.type === 'checkbox' ? el.checked : el.value;
    const pos = Math.max(0, Number(v) || 0);
    if (k in this.form) {
      this.form[k] = k === 'repeat' ? Math.min(1000, Math.max(1,
        Math.floor(pos))) : String(v).slice(0, k === 'job_no' ? 60 : 500);
    } else {
      const d = this.draft;
      const mat = this.p.mat();
      const [a, b] = k.split('.');
      if (a === 'r') {
        d[b] = b === 'currency' ? String(v).trim().slice(0, 5) || 'EUR'
          : (b === 'area' || b === 'vat_payer' ? v : pos);
      } else if (a === 'firm') d.firm[b] = String(v).slice(0, 200);
      else if (a === 'kg') d.kg[group(mat)] = pos;
      else if (a === 'density') d.density[group(mat)] = pos;
      else if (a === 'sheet') {
        const s = Object.assign({ price: 0, w: 1250, h: 2500 },
          d.sheets[mat.name], { [b]: pos });
        if (s.price > 0) d.sheets[mat.name] = s;
        else delete d.sheets[mat.name];
      }
    }
    this.p.render();
  }

  async click(a) {
    if (this.busy) return;
    const c = this.p.ctx;
    this.busy = true;
    try {
      if (a === 'cost-logo') document.getElementById('cost-logo').click();
      else if (a === 'cost-logo-rm') this.draft.logo = null;
      else if (a === 'cost-rates') await this.saveRates();
      else {
        const q = this.quote();
        if (!q) return;
        if (!q.job_no) { c.toast(t('cost_need_job')); return; }
        if (a === 'cost-save') await this.save(q);
        else await quoteFile(q, a === 'cost-csv' ? 'csv' : 'pdf',
          this.draft.logo);
      }
    } catch (e) {
      c.toast(f('cost_fail', { err: e.message }));
    } finally { this.busy = false; }
    this.p.render();
  }

  async saveRates() {
    const r = await this.p.ctx.api.call(
      'server.studio_history.post_cost_rates', { rates: this.draft });
    this.rates = withDefaults(r.rates);
    this.draft = withDefaults(r.rates);
    this.p.ctx.toast(t('cost_rates_saved'));
  }

  async save(q) {
    const c = this.p.ctx;
    const put = (overwrite) => c.api.call(
      'server.studio_history.post_cost_quotes', { quote: q, overwrite });
    let r = await put(false);
    if (r.exists) {
      if (!await c.confirmBox(f('cost_over_q', { j: q.job_no }))) return;
      r = await put(true);
    }
    c.toast(f('cost_saved', { j: q.job_no }));
  }

  // ---- rendering ---------------------------------------------------------
  num(k, label, val, extra) {
    return '<label class="cam-f"><span>' + this.p.ctx.esc(label)
      + '</span><input type="number" inputmode="decimal" min="0" step="any" '
      + 'data-k="cost:' + k + '" value="' + (val || 0) + '"' + (extra || '')
      + '></label>';
  }

  txt(k, label, val, max) {
    const e = this.p.ctx.esc;
    return '<label class="cam-f"><span>' + e(label) + '</span><input '
      + 'data-k="cost:' + k + '" maxlength="' + max + '" value="' + e(val)
      + '"></label>';
  }

  render() {
    const e = this.p.ctx.esc;
    if (!this.allowed()) {
      return '<h3>' + e(t('cost_h')) + '</h3><p class="muted">'
        + e(t('cost_admin')) + '</p>';
    }
    if (!this.draft) {
      return '<h3>' + e(t('cost_h')) + '</h3><p class="'
        + (this.err ? 'cam-err' : 'muted') + '">' + e(this.err
          || t('cost_load')) + '</p>';
    }
    const r = this.result();
    const F = this.form;
    const p = this.p;
    let body = '<p class="muted">' + e(t(p.job && p.parts.length ? 'cam_busy'
      : 'cost_none')) + '</p>';
    if (r) {
      body = '<div class="cam-grid cost-grid">' + this.txt('job_no', t('hist_c_job'),
        F.job_no, 60) + '<label class="cam-f"><span>' + e(t('cost_customer'))
        + '</span><textarea rows="2" maxlength="500" data-k="cost:customer">'
        + e(F.customer) + '</textarea></label>'
        + this.num('repeat', t('cost_repeat'), F.repeat)
        + '<label class="cam-f"><span>' + e(t('cost_note')) + '</span>'
        + '<textarea rows="2" maxlength="500" data-k="cost:note">'
        + e(F.note) + '</textarea></label><label class="cam-f"><span>'
        + e(t('cost_lang')) + '</span><select data-k="cost:lang">'
        + [['sk', 'Slovensky'], ['en', 'English']].map(([v, l]) =>
          '<option value="' + v + '"' + (F.lang === v ? ' selected' : '')
          + '>' + l + '</option>').join('') + '</select></label></div>'
        + this.table(r.calc) + '<div class="seg cost-act"><button class="b-accent" '
        + 'data-cam="cost-save">' + e(t('cost_save')) + '</button>'
        + '<button class="b-dim" data-cam="cost-pdf">PDF</button><button '
        + 'class="b-dim" data-cam="cost-csv">CSV</button></div><p '
        + 'class="muted">' + e(t('cost_hint')) + '</p>';
    }
    return '<h3>' + e(t('cost_h')) + '</h3>' + body + this.ratesForm();
  }

  table(c) {
    const e = this.p.ctx.esc;
    const cur = ' ' + symbol(this.draft.currency);
    const row = (label, note, v, cls) => '<tr' + (cls ? ' class="' + cls
      + '"' : '') + '><td>' + e(label) + '</td><td class="muted">' + e(note)
      + '</td><td class="cost-n">' + e(money(v, 'sk') + cur) + '</td></tr>';
    const T = c.time;
    const warn = c.missing.length ? '<ul class="cam-warn">' + c.missing.map(
      (k) => '<li>' + e(t('cost_miss_' + k)) + '</li>').join('') + '</ul>'
      : '';
    return warn + '<div class="hist-scroll"><table class="cam-table '
      + 'cost-table">'
      + row(t('cost_material'), f('cost_material_n', {
        a: dec(c.area / 1e6, 3, 'sk'), kg: dec(c.kg, 1, 'sk'),
        net: dec(c.kg_net, 1, 'sk'), w: dec(c.waste * 100, 0, 'sk') }),
      c.costs.material)
      + row(t('cost_machine'), f('cost_machine_n', { t: hms(c.seconds),
        c: hms(T.cut * c.repeat), r: hms(T.rapid * c.repeat),
        p: hms(T.pierce * c.repeat) }), c.costs.machine)
      + row(t('cost_consum'), f('cost_consum_n', { p: c.pierces,
        m: dec(c.arc / 60, 1, 'sk') }), c.costs.consumables)
      + row(t('cost_setup'), '', c.costs.setup)
      + row(t('cost_costs'), '', c.cost, 'cost-sum')
      + row(t('cost_margin'), dec(this.draft.margin, 1, 'sk') + ' %',
        c.margin)
      + row(t('cost_price'), '', c.price, 'cost-sum')
      + (this.draft.vat_payer ? row(t('cost_vat'), dec(this.draft.vat, 1,
        'sk') + ' %', c.vat) + row(t('cost_total'), '', c.total, 'cost-sum')
        : '')
      + '</table></div><div class="hist-scroll"><table class="cam-table '
      + 'cost-table"><tr>' + ['cost_part', 'cost_qty', 'cost_unit',
      'cost_sum'].map((k) => '<th' + (k === 'cost_part' ? '' : ' class="cost-n"') + '>'
      + e(t(k)) + '</th>').join('') + '</tr>'
      + c.items.map((q) => '<tr><td>' + e(q.name) + '</td><td class="cost-n">' + q.qty
        + '</td><td class="cost-n">' + e(money(q.unit, 'sk') + cur)
        + '</td><td class="cost-n">' + e(money(q.total, 'sk') + cur)
        + '</td></tr>').join('') + '</table></div>';
  }

  ratesForm() {
    const e = this.p.ctx.esc;
    const d = this.draft;
    const m = this.p.mat();
    const cur = symbol(d.currency);
    const sh = (m && d.sheets[m.name]) || { price: 0, w: 1250, h: 2500 };
    const n = (k, label, args) => this.num('r.' + k, f(label,
      Object.assign({ c: cur }, args)), d[k]);
    return '<h3>' + e(t('cost_rates')) + '</h3>'
      + (this.dirty() ? '<p class="cam-warn">' + e(t('cost_unsaved'))
        + '</p>' : '')
      + '<div class="cam-grid cost-grid">' + n('hour', 'cost_r_hour')
      + n('setup', 'cost_r_setup') + n('pierce', 'cost_r_pierce')
      + n('arc_min', 'cost_r_arc') + n('margin', 'cost_r_margin')
      + n('vat', 'cost_r_vat') + '<label class="cam-f"><span>'
      + e(t('cost_r_payer')) + '</span><input type="checkbox" '
      + 'data-k="cost:r.vat_payer"' + (d.vat_payer ? ' checked' : '')
      + '></label>' + n('valid_days', 'cost_r_valid')
      + '<label class="cam-f"><span>' + e(t('cost_r_area')) + '</span>'
      + '<select data-k="cost:r.area">' + AREAS.map((a) => '<option value="'
        + a + '"' + (a === d.area ? ' selected' : '') + '>'
        + e(t('cost_a_' + a)) + '</option>').join('') + '</select></label>'
      + this.txt('r.currency', t('cost_r_cur'), d.currency, 5) + '</div>'
      + (m ? '<h4>' + e(f('cost_mat_h', { m: m.name })) + '</h4><div '
        + 'class="cam-grid cost-grid">' + this.num('kg', f('cost_r_kg', { c: cur }),
        d.kg[group(m)]) + this.num('density', t('cost_r_density'),
        density(m, d)) + this.num('sheet.price', f('cost_r_sheet',
        { c: cur }), sh.price) + this.num('sheet.w', t('cam_sheet_w'), sh.w)
        + this.num('sheet.h', t('cam_sheet_h'), sh.h) + '</div><p '
        + 'class="muted">' + e(t('cost_mat_n')) + '</p>' : '')
      + '<h4>' + e(t('cost_firm')) + '</h4><div class="cam-grid cost-grid">'
      + ['name', 'address', 'ids', 'contact'].map((k) => this.txt('firm.' + k,
        t('cost_f_' + k), d.firm[k], 200)).join('') + '</div>'
      + '<input id="cost-logo" type="file" accept="image/*" hidden '
      + 'data-k="cost:logo"><div class="seg cost-act">'
      + (d.logo ? '<img class="cost-logo" alt="' + e(t('cost_logo'))
        + '" src="data:image/jpeg;base64,' + e(d.logo.jpeg) + '">' : '')
      + '<button class="b-dim" data-cam="cost-logo">'
      + e(t(d.logo ? 'cost_logo_new' : 'cost_logo_add')) + '</button>'
      + (d.logo ? '<button class="b-dim" data-cam="cost-logo-rm">'
        + e(t('cost_logo_rm')) + '</button>' : '') + '</div><p class="muted">'
      + e(t('cost_local')) + '</p>'
      + '<div class="seg"><button class="b-accent" data-cam="cost-rates"'
      + (this.dirty() ? '' : ' disabled') + '>' + e(t('cost_rates_save'))
      + '</button></div>';
  }
}
