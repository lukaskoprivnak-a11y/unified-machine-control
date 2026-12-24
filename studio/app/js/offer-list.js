// Unimo Studio: "Ponuky" and "Zákazníci" in the "História" tab
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Admin only, like the endpoints they read. The work log draws itself
// again every few seconds: the texts typed here are therefore put into the
// fields after the drawing (after()) and are not a part of its HTML.
import { t } from './i18n.js';
import * as settings from './settings.js';
import { fill, hidden, hideButton } from './offer-store.js';
import { compareTable } from './history-cost.js';
import * as O from './offer.js';
import { dec, fix } from './fmt.js';

const norm = (s) => String(s || '').normalize('NFD')
  .replace(/[̀-ͯ]/g, '').toLowerCase();

export class OfferList {
  // ctx: esc, toast, confirmBox, setHtml; quotes: those of v0.5.0
  constructor(ctx, store, editor, quotes, render) {
    Object.assign(this, { ctx, store, editor, quotes, render });
    this.clear();
  }

  clear() {
    this.list = null;
    this.sel = null;
    this.err = '';
    this.flt = { q: '', state: '', year: '', kind: '' };
  }

  async load() {
    if (!this.store.allowed()) return;
    try {
      await this.store.load();
      this.list = (await this.store.call('get_cost_offers')).offers;
      this.err = '';
    } catch (e) { this.err = e.message; }
    if (!this.store.allowed()) this.clear();
    this.render();
  }

  years() {
    return Array.from(new Set((this.list || []).map((o) =>
      String(o.date || '').slice(0, 4)))).sort().reverse();
  }

  shown() {
    const f = this.flt;
    const q = norm(f.q.trim());
    return this.list.filter((o) => (!f.state || o.state === f.state)
      && (!f.kind || hasKind(o, f.kind))
      && (!f.year || String(o.date).startsWith(f.year))
      && (!q || norm([o.number, o.job_no, (o.customer || {}).name,
        ...o.items.map((i) => i.name)].join(' ')).includes(q)));
  }

  input(el) {
    this.flt[el.dataset.of] = el.value;
    this.after();
  }

  async click(a, d) {
    const c = this.ctx;
    const o = (this.list || []).find((x) => String(x.id) === d.id);
    if (this.busy) return;
    this.busy = true;
    try {
      const full = async (args) => (await this.store.call('get_cost_offers',
        args)).offer;
      if (a === 'o-hide') {
        settings.set('hide_costs', !hidden());
        this.render();
      } else if (a === 'o-new') {
        await this.store.load();
        await this.editor.open(O.newOffer({ company: this.store.company,
          user: this.store.user(), now: Date.now(), rates: this.store.rates,
          lang: settings.get('lang') }));
      } else if (!o) return;
      else if (a === 'o-more') {
        this.sel = this.sel === o.id ? null : o.id;
        this.after();
      } else if (a === 'o-open') await this.editor.open(await full({
        id: o.id }));
      else if (a === 'o-copy') {
        await this.editor.open(O.copyOffer(await full({ id: o.id }),
          this.store.company, Date.now()));
      } else if (a === 'o-version') {
        const r = await this.store.call('cost_offer_state', { id: o.id,
          state: 'version' });
        await this.load();
        await this.editor.open(r.offer);
      } else if (a === 'o-state') {
        await this.store.call('cost_offer_state', { id: o.id, state: d.s });
        await this.load();
      } else if (a === 'o-del') {
        if (!await c.confirmBox(fill('of_del_q', { n: O.fullNumber(o) }))) {
          return;
        }
        await this.store.call('delete_cost_offers', { id: o.id });
        await this.load();
      }
    } catch (e) {
      c.toast(fill('of_fail', { err: e.message }));
    } finally { this.busy = false; }
  }

  html() {
    const e = this.ctx.esc;
    const p = (cls, s) => '<p class="' + cls + '">' + e(s) + '</p>';
    if (!this.store.allowed()) return p('muted', t('cost_admin'));
    if (this.err) return p('cam-err', this.err);
    if (!this.list) return p('muted', t('cost_load'));
    const opt = (list) => list.map(([v, l]) => '<option value="' + e(v) + '">'
      + e(l) + '</option>').join('');
    return '<div class="seg of-act"><button class="b-accent" data-h="o-new">'
      + e(t('of_new')) + '</button>' + hideButton(e, 'data-h="o-hide"')
      + '</div>' + (this.list.length ? '<div class="cam-grid cost-grid">'
        + '<label class="cam-f of-wide"><span>' + e(t('of_search'))
        + '</span><input type="search" data-of="q"></label><label '
        + 'class="cam-f"><span>' + e(t('of_state')) + '</span><select '
        + 'data-of="state">' + opt([['', t('of_all')]].concat(O.STATES.map(
        (s) => [s, t('of_st_' + s)]))) + '</select></label><label '
        + 'class="cam-f"><span>' + e(t('of_year')) + '</span><select '
        + 'data-of="year">' + opt([['', t('of_all')]].concat(this.years()
        .map((y) => [y, y]))) + '</select></label><label class="cam-f">'
        + '<span>' + e(t('of_kind')) + '</span><select data-of="kind">'
        + opt([['', t('of_k_all')], ['sheet', t('of_k_sheet')],
          ['profile', t('of_k_profile')]]) + '</select></label></div>'
        + '<div id="of-sum" class="muted"></div><div id="of-rows">'
        + '</div>' : p('muted', t('of_none')))
      + this.quotes.html();
  }

  // Fields and rows; called after every drawing of the tab
  after() {
    const root = document.getElementById('of-rows');
    if (!root || !this.list) return;
    for (const el of document.querySelectorAll('#hist-body [data-of]')) {
      if (el.value !== this.flt[el.dataset.of]) {
        el.value = this.flt[el.dataset.of];
      }
    }
    const l = this.shown();
    const sum = document.getElementById('of-sum');
    if (sum) {
      this.ctx.setHtml(sum, l.length ? this.ctx.esc(fill('of_sum', {
        n: l.length, s: statsText(sumStats(l, this.flt.kind)) })) : '');
    }
    this.ctx.setHtml(root, l.length ? l.map((o) => this.row(o)).join('')
      : '<p class="muted">' + this.ctx.esc(t('of_nothing')) + '</p>');
  }

  row(o) {
    const e = this.ctx.esc;
    const s = O.totals(o, this.store.company);
    const eur = O.money(s.net, 'sk') + ' ' + O.symbol(o.currency);
    const open = this.sel === o.id;
    const btn = (a, label, extra, cls) => '<button class="' + (cls || 'b-dim')
      + '" data-h="' + a + '" data-id="' + o.id + '"' + (extra || '') + '>'
      + e(label) + '</button>';
    const sent = ['sent', 'accepted', 'rejected'].includes(o.state);
    const st = statsText(sumStats([o], ''));
    return '<div class="cost-q of-row"><div class="cost-q-h"><span><b>'
      + e(O.fullNumber(Object.assign({}, o, { lang: settings.get('lang') })))
      + '</b><br><span class="muted">' + e([(o.customer || {}).name || '–',
        O.showDay(o.date), o.job_no !== o.number ? o.job_no : '']
        .filter((x) => x).join(' · ')) + (st ? '<br><span class="muted '
        + 'of-stats">' + e(st) + '</span>' : '') + '</span><span '
        + 'class="of-st of-'
      + o.state + '">' + e(t('of_st_' + o.state)) + '</span><b>' + e(eur)
      + (hidden() ? '' : '<small' + (s.margin < 0 ? ' class="of-low"' : '')
        + '>' + e(fill('of_i_margin', { m: s.margin === null ? '–'
          : O.dec(s.margin * 100, 1, 'sk') + ' %' })) + '</small>') + '</b>'
      + btn('o-open', t(o.state === 'draft' ? 'of_edit' : 'of_open'))
      + btn('o-more', t(open ? 'cost_q_hide' : 'of_more')) + '</div>'
      + (open ? (hidden() ? '' : this.compare(o)) + '<div class="seg of-act">'
        + (sent ? ['sent', 'accepted', 'rejected'].map((x) => btn('o-state',
          t('of_st_' + x), ' data-s="' + x + '"', x === o.state ? 'sel'
            : 'b-dim')).join('') : '') + '</div><div class="seg of-act">'
        + btn('o-copy', t('of_copy')) + (o.state === 'draft'
        ? btn('o-del', t('cost_q_del')) : btn('o-version', t('of_version')))
        + '</div>' : '') + '</div>';
  }

  compare(o) {
    const r = O.compareOffer(o);
    if (!r) return '';
    return compareTable(this.ctx.esc, o.calc, o.actual, r.plan, r.real,
      ' ' + O.symbol(o.currency));
  }
}

// sheets and tubes of an offer, for the filter and the sums
function hasKind(o, kind) {
  const s = O.offerStats(o);
  return kind === 'profile' ? s.profile.pcs > 0 : s.sheet.pcs > 0;
}

// kind: '' (all), 'sheet' or 'profile': what is counted
function sumStats(list, kind) {
  const r = { sheet: { pcs: 0, kg: 0, m: 0 }, profile: { pcs: 0, kg: 0, m: 0 } };
  for (const o of list) {
    const s = O.offerStats(o);
    for (const k of ['sheet', 'profile']) {
      if (kind && kind !== k) continue;
      for (const q of ['pcs', 'kg', 'm']) r[k][q] += s[k][q];
    }
  }
  return r;
}

function statsText(r) {
  const out = [];
  if (r.sheet.pcs) {
    out.push(fill('of_stat_sheet', { n: dec(r.sheet.pcs, 0),
      kg: fix(r.sheet.kg, 1) }));
  }
  if (r.profile.pcs) {
    out.push(fill('of_stat_profile', { n: dec(r.profile.pcs, 0),
      m: fix(r.profile.m, 2), kg: fix(r.profile.kg, 1) }));
  }
  return out.join(' · ');
}

const FIELDS = ['name', 'person', 'address', 'ico', 'dic', 'icdph', 'email'];

export class CustomerList {
  constructor(ctx, store, render) {
    Object.assign(this, { ctx, store, render });
    this.clear();
  }

  clear() {
    this.ready = false;
    this.err = '';
    this.q = '';
    this.d = null;             // the one being edited
  }

  async load() {
    if (!this.store.allowed()) return;
    try {
      await this.store.load();
      this.ready = true;
      this.err = '';
    } catch (e) { this.err = e.message; }
    if (!this.store.allowed()) this.clear();
    this.render();
  }

  input(el) {
    const k = el.dataset.ok;
    if (k === 'q') { this.q = el.value; this.after(); }
    else if (this.d) this.d[k] = el.value;
  }

  async click(a, d) {
    const c = this.ctx;
    const x = this.store.customers.find((y) => String(y.id) === d.id);
    try {
      if (a === 'k-new') this.d = Object.assign({}, O.CUSTOMER);
      else if (a === 'k-edit') this.d = Object.assign({}, O.CUSTOMER, x);
      else if (a === 'k-cancel') this.d = null;
      else if (a === 'k-save') {
        await this.store.saveCustomer(this.d);
        this.d = null;
        c.toast(t('of_cu_saved'));
      } else if (a === 'k-del') {
        if (!await c.confirmBox(fill('of_cu_del_q', { n: x.name }))) return;
        await this.store.deleteCustomer(x.id);
      }
    } catch (e) { c.toast(e.message); }
    this.render();
  }

  html() {
    const e = this.ctx.esc;
    const p = (cls, s) => '<p class="' + cls + '">' + e(s) + '</p>';
    if (!this.store.allowed()) return p('muted', t('cost_admin'));
    if (this.err) return p('cam-err', this.err);
    if (!this.ready) return p('muted', t('cost_load'));
    if (this.d) {
      return '<h3>' + e(t(this.d.id ? 'of_cu_edit' : 'of_cu_new')) + '</h3>'
        + '<div class="cam-grid cost-grid">' + FIELDS.map((k) => '<label '
          + 'class="cam-f' + (k === 'name' || k === 'address' ? ' of-wide'
          : '') + '"><span>' + e(t('of_c_' + k)) + '</span><input data-ok="'
          + k + '" maxlength="300"' + (k === 'email' ? ' type="email"' : '')
          + '></label>').join('') + '</div><div class="seg of-act"><button '
        + 'class="b-accent" data-h="k-save">' + e(t('of_cu_save'))
        + '</button><button class="b-dim" data-h="k-cancel">'
        + e(t('cancel')) + '</button></div>';
    }
    return '<div class="seg of-act"><button class="b-accent" data-h="k-new">'
      + e(t('of_cu_new')) + '</button></div>' + (this.store.customers.length
      ? '<label class="cam-f"><span>' + e(t('of_search_cu')) + '</span>'
        + '<input type="search" data-ok="q"></label><div id="ok-rows"></div>'
      : p('muted', t('of_cu_none')));
  }

  after() {
    for (const el of document.querySelectorAll('#hist-body [data-ok]')) {
      const v = el.dataset.ok === 'q' ? this.q : (this.d
        || {})[el.dataset.ok] || '';
      if (el.value !== v) el.value = v;
    }
    const root = document.getElementById('ok-rows');
    if (!root) return;
    const e = this.ctx.esc;
    const q = norm(this.q.trim());
    const l = this.store.customers.filter((c) => !q
      || norm(FIELDS.map((k) => c[k]).join(' ')).includes(q));
    const btn = (a, id, label) => '<button class="b-dim" data-h="' + a
      + '" data-id="' + id + '">' + e(label) + '</button>';
    this.ctx.setHtml(root, l.length ? l.map((c) => '<div class="cost-q">'
      + '<div class="cost-q-h"><span><b>' + e(c.name) + '</b><br><span '
      + 'class="muted">' + e([c.person, c.address, c.ico ? t('of_c_ico')
        + ' ' + c.ico : '', c.email].filter((x) => x).join(' · '))
      + '</span></span>' + btn('k-edit', c.id, t('of_edit'))
      + btn('k-del', c.id, t('cost_q_del')) + '</div></div>').join('')
      : '<p class="muted">' + e(t('of_nothing')) + '</p>');
  }
}
