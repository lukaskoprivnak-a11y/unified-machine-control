// Unimo Studio: "Cena" (price calculation) in the "Príprava" tab
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Admin only: the server hands out rates and quotes to the admin alone
// (studio_access, /server/studio_history/cost_*), the tab only follows.
// The numbers come from the finished layout. "Vytvoriť ponuku" opens the
// offer in its editor (offer-editor.js); it keeps a copy of the rates, so
// a later change of the rates does not change it.
import { t } from './i18n.js';
import { parse } from './gcode.js';
import { machineParams, toolParams, toolWithMaterial } from './job-time.js';
import { withDefaults, calculate, jobData, group, density, AREAS }
  from './cost.js';
import { money, dec, symbol, newOffer } from './offer.js';
import { profileKey, dimsOf } from './cam-plan.js';
import * as settings from './settings.js';
import { hidden, hideButton } from './offer-store.js';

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

export class Cost {
  constructor(p) {
    this.p = p;
    this.rates = null;         // from the server
    this.draft = null;         // rates being edited
    this.err = '';
    this.busy = false;
    this.form = { job_no: '', repeat: 1 };
  }

  allowed() { return this.p.ctx.can('settings'); }

  // Called on every refresh of the login: only a change of the role may
  // redraw the form (a half typed number would be lost)
  accessChanged() {
    if (this.seen === this.allowed()) return;
    this.seen = this.allowed();
    if (!this.allowed()) {
      this.rates = null;
      this.draft = null;
      this.form = { job_no: '', repeat: 1 };
    }
    if (this.p.sub !== 'cost') return;
    this.p.render();
    this.load();
  }

  async load() {
    if (!this.allowed()) return;
    if (this.draft || this.loading) return;
    this.loading = true;
    try {
      await this.p.ctx.offers.load();
      this.take(this.p.ctx.offers.rates);
      this.err = '';
    } catch (e) { this.err = e.message; }
    this.loading = false;
    if (!this.allowed()) { this.rates = null; this.draft = null; }
    this.p.render();
  }

  // VAT belongs to the company (Settings), the rest are the rates
  take(rates) {
    const { company, saved } = this.p.ctx.offers;
    const own = { vat: company.vat, vat_payer: company.vat_payer };
    // the data of v0.5.0 live on in the company, once that is saved
    if (saved) Object.assign(own, { logo: null, firm: {} });
    this.rates = withDefaults(Object.assign({}, rates, own));
    this.draft = withDefaults(Object.assign({}, rates, own));
  }

  // the company was changed in the settings
  companyChanged() {
    if (this.draft) {
      const { vat, vat_payer } = this.p.ctx.offers.company;
      Object.assign(this.rates, { vat, vat_payer });
      Object.assign(this.draft, { vat, vat_payer });
    }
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

  change(k, el) {
    const v = el.value;
    const pos = Math.max(0, Number(v) || 0);
    if (k in this.form) {
      this.form[k] = k === 'repeat' ? Math.min(1000, Math.max(1,
        Math.floor(pos))) : String(v).slice(0, 60);
    } else if (k.startsWith('pf|')) {
      this.profileChange(k.slice(3), v, pos);
    } else {
      const d = this.draft;
      const mat = this.p.mat();
      const [a, b] = k.split('.');
      if (a === 'r') {
        d[b] = b === 'currency' ? String(v).trim().slice(0, 5) || 'EUR'
          : (b === 'area' ? v : pos);
      } else if (a === 'kg') d.kg[group(mat)] = pos;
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

  // the rates of tubes (step E), edited on the screen of the cutting plan
  // keys: by|<key>, price|<key>, kg|<material>, cut_straight, cut_slant,
  // handling
  profileChange(k, v, pos) {
    const R = this.draft.profile;
    const [a, b] = [k.split('|')[0], k.split('|').slice(1).join('|')];
    if (a === 'by') {
      if (v === 'm') R.by[b] = 'm'; else delete R.by[b];
    } else if (a === 'price') R.price[b] = pos;
    else if (a === 'kg') this.draft.kg[b] = pos;
    else if (['cut_straight', 'cut_slant', 'handling'].includes(a)) R[a] = pos;
  }

  profileForm(recs) {
    const e = this.p.ctx.esc;
    if (!this.allowed()) return '';
    if (!this.draft) {
      this.load();
      return '<p class="muted">' + e(t('cost_load')) + '</p>';
    }
    const d = this.draft;
    const R = d.profile;
    const cur = symbol(d.currency);
    const keys = new Map();
    const mats = new Map();
    for (const r of recs) {
      keys.set(profileKey(r), t('step_kind_' + r.kind) + ' ' + dimsOf(r));
      if (r.material) {
        mats.set(String(r.material).toLowerCase().replace(/\s+/g, ''),
          r.material);
      }
    }
    const n = (k, label, val) => this.num(k, label, val);
    let s = '<h4>' + e(t('pf_h')) + '</h4>';
    if (this.dirty()) s += '<p class="cam-warn">' + e(t('cost_unsaved')) + '</p>';
    s += '<div class="cam-grid cost-grid">';
    for (const [key, label] of keys) {
      s += '<label class="cam-f"><span>' + e(label + ': ' + t('pf_by'))
        + '</span><select data-k="cost:pf|by|' + e(key) + '"><option '
        + 'value="kg"' + (R.by[key] === 'm' ? '' : ' selected') + '>'
        + e(t('pf_by_kg')) + '</option><option value="m"'
        + (R.by[key] === 'm' ? ' selected' : '') + '>' + e(t('pf_by_m'))
        + '</option></select></label>';
      if (R.by[key] === 'm') {
        s += n('pf|price|' + key, f('pf_price_m', { c: cur, l: label }),
          R.price[key]);
      }
    }
    for (const [mk, name] of mats) {
      s += n('pf|kg|' + mk, f('pf_price_kg', { c: cur, m: name }), d.kg[mk]);
    }
    s += n('pf|cut_straight', f('pf_cut_straight', { c: cur }),
      R.cut_straight) + n('pf|cut_slant', f('pf_cut_slant', { c: cur }),
      R.cut_slant) + n('pf|handling', f('pf_handling', { c: cur }),
      R.handling) + '</div><p class="muted">' + e(t('pf_note')) + '</p>'
      + '<div class="seg"><button class="b-accent" data-cam="cost-rates"'
      + (this.dirty() ? '' : ' disabled') + '>' + e(t('cost_rates_save'))
      + '</button></div>';
    return s;
  }

  async click(a) {
    if (this.busy) return;
    const c = this.p.ctx;
    this.busy = true;
    try {
      if (a === 'cost-rates') await this.saveRates();
      else if (a === 'cost-hide') settings.set('hide_costs', !hidden());
      else if (a === 'cost-company') c.openCompany();
      else if (a === 'cost-offer') await this.offer();
    } catch (e) {
      c.toast(f('cost_fail', { err: e.message }));
    } finally { this.busy = false; }
    this.p.render();
  }

  async saveRates() {
    const r = await this.p.ctx.api.call(
      'server.studio_history.post_cost_rates', { rates: this.draft });
    this.take(r.rates);
    this.p.ctx.toast(t('cost_rates_saved'));
  }

  async offer() {
    const r = this.result();
    if (!r) return;
    const { offers, editor } = this.p.ctx;
    await offers.load();
    await editor.open(newOffer({ company: offers.company,
      user: offers.user(), now: Date.now(), lang: settings.get('lang'),
      job_no: this.form.job_no.trim(), calc: r.calc, mat: r.mat,
      rates: this.draft }));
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
      body = '<div class="cam-grid cost-grid">' + this.txt('job_no',
        t('hist_c_job'), F.job_no, 60) + this.num('repeat', t('cost_repeat'),
        F.repeat) + '</div>' + this.table(r.calc) + '<div class="seg '
        + 'cost-act"><button class="b-accent" data-cam="cost-offer">'
        + e(t('of_make')) + '</button>' + hideButton(e,
        'data-cam="cost-hide"') + '</div><p class="muted">'
        + e(t('cost_hint')) + '</p>';
    }
    return '<h3>' + e(t('cost_h')) + '</h3>' + body
      + (hidden() ? '' : this.ratesForm());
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
    const low = c.price < Number(this.draft.min_price || 0);
    const pc = (v) => dec(v, 1, 'sk') + ' %';
    const min = !low ? '' : '<ul class="cam-warn"><li>' + e(hidden()
      ? t('of_check_price') : f('of_w_below_min',
        { m: money(this.draft.min_price, 'sk') + cur })) + '</li></ul>';
    return (hidden() ? '' : warn) + min + '<div class="hist-scroll"><table class="cam-table '
      + 'cost-table">' + (hidden() ? '' : row(t('cost_material'), f('cost_material_n', {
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
      + row(t('cost_markup'), f('cost_markup_n', { p: pc(this.draft.margin) }),
        c.margin)
      + row(t('cost_margin'), f('cost_margin_n', { p: pc(c.price > 0
        ? c.margin / c.price * 100 : 0) }), c.margin))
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
      + n('min_price', 'cost_r_min')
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
      + '<p class="muted">' + e(t('cost_local')) + '</p>'
      + '<div class="seg"><button class="b-accent" data-cam="cost-rates"'
      + (this.dirty() ? '' : ' disabled') + '>' + e(t('cost_rates_save'))
      + '</button><button class="b-dim" data-cam="cost-company">'
      + e(t('set_offers')) + '</button></div>';
  }
}
