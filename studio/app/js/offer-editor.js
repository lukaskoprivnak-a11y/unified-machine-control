// Unimo Studio: editor and preview of a price offer
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Covers the page below the header, E-STOP stays visible. Typing changes
// the offer at once and only the computed texts are drawn again, so a
// field never loses the cursor. A sent offer opens as a preview only.
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as settings from './settings.js';
import { fill, hidden, hideButton, fileLinks } from './offer-store.js';
import * as O from './offer.js';

const SERVER = ['number', 'version', 'state', 'ts', 'user', 'actual'];
const OWN = [['of_own_transport', 'ks'], ['of_own_bend', 'ks'],
  ['of_own_weld', 'hod'], ['of_own_surface', 'm²'], ['', 'ks']];
const NUMBERS = ['qty', 'unit', 'cost', 'discount.value'];

export class OfferEditor {
  // ctx: esc, toast, confirmBox; el: #offer; store: OfferStore
  constructor(ctx, el, store) {
    this.ctx = ctx;
    this.el = el;
    this.store = store;
    this.o = null;
    this.onSaved = () => {};
    this.openCompany = () => {};
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-oa]');
      if (b) this.click(b.dataset.oa, b.dataset);
    });
    el.addEventListener('input', (ev) => this.input(ev.target));
    el.addEventListener('change', (ev) => this.change(ev.target));
  }

  isOpen() { return !this.el.hidden; }

  // o: a new offer without an id, or one of the server
  async open(o) {
    this.o = o;
    this.who = this.store.user();
    this.was = o.id ? this.content() : '';
    this.view = 'edit';
    this.files = null;
    this.el.hidden = false;
    if (this.fixed()) await this.preview(); else this.render();
  }

  // Everything away, also from the page: after a logout or a close
  wipe() {
    this.o = null;
    this.dropFiles();
    this.el.hidden = true;
    this.el.innerHTML = '';
  }

  // Logged out, maybe only by the time limit: nothing stays on the screen,
  // but unsaved work waits for the same user
  suspend() {
    if (!this.o) return;
    this.kept = this.dirty() ? { o: this.o, was: this.was,
      user: this.who } : null;
    this.wipe();
  }

  async resume() {
    const k = this.kept;
    if (!k) return;
    this.kept = null;
    if (this.o || k.user !== this.store.user()) return;
    try { await this.store.load(); } catch (e) { return; }
    await this.open(k.o);
    this.was = k.was;
  }

  async close() {
    if (this.dirty() && !await this.ctx.confirmBox(t('of_leave'))) return false;
    this.wipe();
    return true;
  }

  fixed() { return !!this.o.state && this.o.state !== 'draft'; }

  content() {
    const o = Object.assign({}, this.o);
    for (const k of SERVER) delete o[k];
    return JSON.stringify(o);
  }

  dirty() { return !!this.o && !this.fixed() && this.content() !== this.was; }

  dropFiles() {
    const f = this.files;
    this.files = null;
    // Safari reads the file after the click
    if (f) setTimeout(() => Object.values(f.urls).forEach((u) =>
      URL.revokeObjectURL(u)), 60000);
  }

  // ---- typing ----------------------------------------------------------
  input(el) {
    const k = el.dataset.o;
    if (!k || !this.o || el.tagName === 'SELECT') return;
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (NUMBERS.includes(k)) {
      v = k === 'cost' && v === '' ? null : Math.max(0, Number(v) || 0);
    }
    this.put(k, el.dataset.i, v);
    this.refresh();
  }

  put(k, i, v) {
    let d = i === undefined ? this.o : this.o.items[Number(i)];
    const path = k.split('.');
    for (const p of path.slice(0, -1)) d = d[p];
    if (d) d[path[path.length - 1]] = v;
  }

  change(el) {
    const k = el.dataset.o;
    if (!k || !this.o || el.tagName !== 'SELECT') return;
    if (k === 'pick-customer') {
      const c = this.store.customers.find((x) => String(x.id) === el.value);
      this.o.customer = Object.assign({}, O.CUSTOMER, c);
      this.render();
    } else if (k === 'pick-issuer') {
      this.o.issuer = O.issuerOf(this.store.company,
        el.value === '-' ? '' : el.value);
      this.render();
    } else {
      this.put(k, el.dataset.i, el.value);
      this.refresh();
    }
  }

  async click(a, d) {
    const c = this.ctx;
    const o = this.o;
    if (this.busy || !o) return;
    this.busy = true;
    try {
      if (a === 'close') await this.close();
      else if (a === 'hide') {
        settings.set('hide_costs', !hidden());
        this.onSaved();
        this.render();
      } else if (a === 'add') {
        const [key, mj] = OWN[Number(d.n)];
        o.items.push(O.ownItem(key ? t(key) : '', mj));
        this.render();
        const last = this.el.querySelector('[data-o=name][data-i="'
          + (o.items.length - 1) + '"]');
        if (last) last.scrollIntoView({ block: 'center' });
      } else if (a === 'add-prof') {
        await this.addProfiles();
      } else if (a === 'rm') {
        const it = o.items[Number(d.i)];
        if (await c.confirmBox(fill('of_rm_q', { n: it.name || '–' }))) {
          o.items.splice(o.items.indexOf(it), 1);
          this.render();
        }
      } else if (a === 'recalc') {
        for (const it of o.items) if (O.isManual(it)) it.unit = it.calc_unit;
        this.render();
      } else if (a === 'customer-save') {
        const id = await this.store.saveCustomer(o.customer);
        o.customer.id = id;
        this.render();
        c.toast(t('of_cu_saved'));
      } else if (a === 'company') {
        if (await this.close()) this.openCompany();
      } else if (a === 'save') {
        await this.save();
        this.render();
        c.toast(fill('of_saved', { n: this.o.number }));
      } else if (a === 'preview') {
        if (this.dirty()) await this.save();
        await this.preview();
      } else if (a === 'edit') {
        this.dropFiles();
        this.view = 'edit';
        this.render();
      } else if (a === 'send') await this.send();
      else if (a === 'state') await this.setState(d.s);
      else if (a === 'version') {
        const r = await this.store.call('cost_offer_state',
          { id: o.id, state: 'version' });
        this.onSaved();
        this.dropFiles();
        await this.open(r.offer);
      } else if (a === 'copy') {
        this.dropFiles();
        await this.open(O.copyOffer(o, this.store.company, Date.now()));
      }
    } catch (e) {
      c.toast(fill('of_fail', { err: e.message }));
    } finally { this.busy = false; }
  }

  // the tubes of the saved profiles with the cutting plan: they replace
  // the tube items of this offer, the sheets are not touched
  async addProfiles() {
    const o = this.o;
    const r = await this.ctx.profileItems(this.store.rates);
    if (!r.items.length) {
      this.ctx.toast(t(r.problem || 'of_prof_none'));
      return;
    }
    o.items = o.items.filter((it) => it.kind !== 'profile')
      .concat(r.items);
    o.profile_missing = r.missing;
    this.render();
    this.ctx.toast(fill('of_prof_added', { n: r.items.length }));
  }

  async save(send) {
    const offer = JSON.parse(this.content());
    if (send) offer.frozen = O.freeze(this.o, this.store.company);
    const r = await this.store.call('post_cost_offers',
      { offer, send: !!send });
    if (!this.o) return;                     // logged out meanwhile
    this.o = r.offer;
    this.was = this.content();
    this.onSaved();
  }

  async send() {
    const c = this.store.company;
    const gaps = O.gaps(this.o, c);
    if (gaps.includes('items') || gaps.includes('item_empty')) {
      this.ctx.toast(t('of_gap_' + (gaps.includes('items') ? 'items'
        : 'item_empty')));
      return;
    }
    const low = O.warnings(this.o, c).filter((k) => k.startsWith('below'));
    const ask = [fill('of_send_q', { n: O.fullNumber(this.o) }),
      ...gaps.map((k) => t('of_gap_' + k)),
      ...(hidden() && low.length ? [t('of_check_price')]
        : low.map((k) => t('of_w_' + k)))].join(' ');
    if (!await this.ctx.confirmBox(ask)) return;
    await this.save(true);
    if (this.o) await this.preview();
  }

  async setState(state) {
    const r = await this.store.call('cost_offer_state',
      { id: this.o.id, state });
    this.o = r.offer;
    this.onSaved();
    this.render();
  }

  async preview() {
    const o = this.o;
    const p = await this.store.paper(o);
    if (this.o !== o) return;
    this.dropFiles();
    const url = (data, type) => URL.createObjectURL(new Blob([data],
      { type }));
    this.files = { pages: p.pages, urls: {
      pdf: url(p.pdf, 'application/pdf'),
      csv: url(this.store.csv(o), 'text/csv;charset=utf-8') } };
    this.view = 'preview';
    this.render();
    this.el.querySelector('.of-body').scrollTop = 0;
  }

  // ---- drawing ---------------------------------------------------------
  render() {
    if (!this.o) return;
    const old = this.el.querySelector('.of-body');
    const top = old && this.drawn === this.view ? old.scrollTop : 0;
    this.drawn = this.view;
    this.el.innerHTML = this.view === 'edit' ? this.editHtml()
      : this.previewHtml();
    this.el.querySelector('.of-body').scrollTop = top;
    if (this.view === 'edit') this.refresh();
  }

  bar(title, extra) {
    const e = this.ctx.esc;
    const s = this.o.state;
    return '<div class="of-bar"><b>' + e(title) + '</b>' + (s ? '<span '
      + 'class="of-st of-' + s + '">' + e(t('of_st_' + s)) + '</span>' : '')
      + '<span class="grow"></span>' + extra + '<button class="b-dim" '
      + 'data-oa="close">' + e(t('close')) + '</button></div>';
  }

  field(k, val, o) {
    const e = this.ctx.esc;
    const p = o || {};
    const at = 'data-o="' + k + '"' + (p.i === undefined ? '' : ' data-i="'
      + p.i + '"');
    const open = '<label class="cam-f' + (p.cls ? ' ' + p.cls : '')
      + '"><span>' + e(p.label) + '</span>';
    if (p.area) {
      return open + '<textarea rows="2" maxlength="2000" ' + at + '>'
        + e(val || '') + '</textarea></label>';
    }
    if (p.list) {
      return open + '<select ' + at + '>' + p.list.map(([v, l]) =>
        '<option value="' + e(v) + '"' + (String(v) === String(val)
          ? ' selected' : '') + '>' + e(l) + '</option>').join('')
        + '</select></label>';
    }
    const n = NUMBERS.includes(k);
    return open + '<input ' + at + ' value="' + e(val === null
      || val === undefined ? '' : val) + '" ' + (n ? 'type="number" '
      + 'inputmode="decimal" min="0" step="any"' : 'type="' + (p.type
      || 'text') + '" maxlength="300"') + '></label>';
  }

  editHtml() {
    const e = this.ctx.esc;
    const o = this.o;
    const st = this.store;
    const c = o.customer;
    const f = (k, val, p) => this.field(k, val, p);
    const cu = (k, p) => f('customer.' + k, c[k], Object.assign({
      label: t('of_c_' + k) }, p));
    const i = o.issuer;
    const people = Array.from(new Set([i.key, st.user() || '-',
      ...Object.keys(st.company.issuers)]));
    const hasSign = !!(st.company.issuers[i.key] || {}).sign;
    const known = st.customers.find((x) => x.id === c.id);
    const panel = (h, body, cls) => '<section class="panel ' + (cls || '')
      + '"><h3>' + e(t(h)) + '</h3>' + body + '</section>';
    return this.bar(o.number ? fill('of_title', { n: O.fullNumber(o) })
      : t('of_new'), hideButton(e, 'data-oa="hide"'))
      + '<div class="of-body"><div class="of-lay"><div class="of-main">'
      + panel('of_customer', '<div class="cam-grid cost-grid">'
        + f('pick-customer', known ? c.id : '', { label: t('of_pick'),
          cls: 'of-wide', list: [['', t(known ? 'of_pick_none'
            : 'of_pick_hint')]].concat(st.customers.map((x) => [x.id,
            x.name])) })
        + cu('name', { cls: 'of-wide' }) + cu('person') + cu('email',
        { type: 'email' }) + cu('address', { cls: 'of-wide' }) + cu('ico')
        + cu('dic') + cu('icdph') + '</div><div class="seg of-act"><button '
        + 'class="b-dim" data-oa="customer-save">' + e(t(known
        ? 'of_cu_update' : 'of_cu_add')) + '</button></div>')
      + panel('of_terms', '<div class="cam-grid cost-grid">'
        + f('date', o.date, { label: t('of_date'), type: 'date' })
        + f('valid', o.valid, { label: t('of_valid'), type: 'date' })
        + f('delivery', o.delivery, { label: t('of_delivery') })
        + f('job_no', o.job_no, { label: t('of_job') })
        + f('lang', o.lang, { label: t('cost_lang'),
          list: [['sk', 'Slovensky'], ['en', 'English']] })
        + f('pick-issuer', i.key, { label: t('of_issued'),
          list: people.map((n) => [n, (st.company.issuers[n] || {}).name
            || (n === '-' ? t('of_nobody') : n)]) })
        + f('issuer.name', i.name, { label: t('of_i_name') })
        + f('issuer.phone', i.phone, { label: t('of_phone'), type: 'tel' })
        + f('issuer.email', i.email, { label: t('of_email'), type: 'email' })
        + (hasSign ? '<label class="of-check"><input type="checkbox" '
          + 'data-o="issuer.sign"' + (i.sign ? ' checked' : '') + '><span>'
          + e(t('of_sign_on')) + '</span></label>' : '')
        + f('pay', o.pay, { label: t('of_pay'), area: 1, cls: 'of-full' })
        + f('note', o.note, { label: t('of_note'), area: 1, cls: 'of-full' })
        + '</div>')
      + panel('of_items', '<div class="of-items">' + (o.items.length
        ? o.items.map((it, n) => this.itemHtml(it, n)).join('')
        : '<p class="muted">' + e(t('of_no_items')) + '</p>') + '</div>'
        + '<div class="seg of-act"><button class="b-accent" data-oa='
        + '"add-prof">+ ' + e(t('of_add_prof')) + '</button>'
        + OWN.map(([k], n) => '<button '
          + 'class="b-dim" data-oa="add" data-n="' + n + '">+ '
          + e(t(k || 'of_own_other')) + '</button>').join('') + '</div>'
        + '<label class="of-check"><input type="checkbox" data-o="show_kg"'
        + (o.show_kg ? ' checked' : '') + '><span>' + e(t('of_show_kg'))
        + '</span></label>')
      + '</div><div class="of-side">'
      + panel('of_price', '<div class="of-disc">'
        + f('discount.value', o.discount.value || '', { label: t('of_disc') })
        + f('discount.kind', o.discount.kind, { label: t('of_disc_in'),
          list: [['pct', '%'], ['eur', O.symbol(o.currency)]] })
        + '</div><div data-out="sums"></div>')
      + '<section class="panel of-admin" data-out="admin"></section>'
      + (st.saved ? '' : '<section class="panel"><p class="muted">'
        + e(t('of_no_company')) + '</p><button class="b-dim" data-oa='
        + '"company">' + e(t('set_offers')) + '</button></section>')
      + '</div></div></div><div class="of-foot"><span class="of-total" '
      + 'data-out="total"></span><span class="grow"></span><button '
      + 'class="b-dim" data-oa="save">' + e(t('of_save')) + '</button>'
      + '<button class="b-accent" data-oa="preview">' + e(t('of_preview'))
      + '</button></div>';
  }

  itemHtml(it, n) {
    const e = this.ctx.esc;
    const own = it.kind === 'own';
    const f = (k, label, p) => this.field(k, it[k], Object.assign({ i: n,
      label: t(label) }, p));
    const text = own ? '' : '<p class="muted of-text">' + e(O.itemText(it,
      Object.assign({}, this.o, { lang: settings.get('lang') }))) + '</p>';
    return '<div class="of-it"><div class="of-n">' + f('name', 'of_i_item')
      + text + (own ? f('note', 'of_i_note') : '') + '</div>'
      + f('qty', 'of_i_qty')
      + (own ? f('mj', 'of_i_mj', { list: O.UNITS.map((u) => [u,
        O.unitName(u, settings.get('lang'))]) })
        : '<span class="of-mj">' + e(O.unitName(it.mj, settings.get('lang'))) + '</span>')
      + f('unit', this.store.company.vat_payer ? 'of_i_unit_net'
        : 'of_i_unit') + (own && !hidden() ? f('cost', 'of_i_cost',
        { cls: 'of-cost' }) : '')
      + '<div class="of-sum"><b data-out="sum-' + n + '"></b><small '
      + 'data-out="m-' + n + '"></small></div><button class="b-dim of-x" '
      + 'data-oa="rm" data-i="' + n + '" aria-label="' + e(t('of_rm'))
      + '">' + icon('close') + '</button></div>';
  }

  // Only the computed texts
  refresh() {
    const o = this.o;
    const e = this.ctx.esc;
    if (!o || this.view !== 'edit') return;
    const out = (k) => this.el.querySelector('[data-out="' + k + '"]');
    const put = (k, html) => {
      const el = out(k);
      if (el && el.innerHTML !== html) el.innerHTML = html;
    };
    const eur = (v) => O.money(v, 'sk') + ' ' + O.symbol(o.currency);
    const pct = (v) => (v === null ? '–' : O.dec(v * 100, 1, 'sk') + ' %');
    const hide = hidden();
    o.items.forEach((it, n) => {
      put('sum-' + n, e(eur(O.lineTotal(it))));
      const m = O.itemMargin(it);
      put('m-' + n, hide ? '' : [O.isManual(it) ? '<i class="of-man">'
        + e(fill('of_manual', { p: eur(it.calc_unit) })) + '</i>' : '',
      m === null ? '' : '<span' + (m < 0 ? ' class="of-low"' : '') + '>'
        + e(fill('of_i_margin', { m: pct(m) })) + '</span>'].join(' '));
    });
    const s = O.totals(o, this.store.company);
    const kv = (k, v, cls) => '<div class="of-kv' + (cls ? ' ' + cls : '')
      + '"><span>' + e(k) + '</span><b>' + e(v) + '</b></div>';
    put('sums', kv(t('of_sub'), eur(s.sub)) + (s.disc ? kv(t('of_disc'),
      eur(-s.disc)) : '') + (s.payer ? kv(t('cost_price'), eur(s.net))
      + kv(fill('of_vat_p', { p: O.short(s.rate, 1, 'sk') }), eur(s.vat))
      + kv(t('cost_total'), eur(s.total), 'of-big')
      : kv(t('of_total_no'), eur(s.total), 'of-big')
        + '<p class="muted">' + e(t('of_novat')) + '</p>'));
    put('total', '<small>' + e(t(s.payer ? 'cost_total' : 'of_total_no'))
      + '</small><b>' + e(eur(s.total)) + '</b>');
    const w = O.warnings(o, this.store.company);
    const low = w.some((k) => k.startsWith('below'));
    const box = out('admin');
    box.classList.toggle('of-bad', low);
    box.hidden = hide && !low;
    if (hide) {
      put('admin', low ? '<p>' + e(t('of_check_price')) + '</p>' : '');
      return;
    }
    const args = { m: eur(o.min_price || 0) };
    put('admin', '<h3>' + e(t('of_admin')) + '</h3>'
      + (w.length ? '<ul class="cam-warn">' + w.map((k) => '<li>'
        + e(fill('of_w_' + k, args)) + '</li>').join('') + '</ul>' : '')
      + kv(t('of_cost_parts'), eur(s.parts))
      + (s.tubes ? kv(t('of_cost_tubes'), eur(s.tubes)) : '')
      + kv(t('of_cost_own'), eur(s.own)) + kv(t('cost_profit'), eur(s.profit),
      s.profit < 0 ? 'of-low' : '')
      + kv(t('cost_markup'), pct(s.markup))
      + kv(t('cost_margin'), pct(s.margin), 'of-big')
      + (o.markup ? kv(t('of_planned'), pct(o.markup / 100)) : '')
      + (o.items.some(O.isManual) ? '<button class="b-dim" data-oa="recalc">'
        + e(t('of_recalc')) + '</button>' : ''));
  }

  previewHtml() {
    const e = this.ctx.esc;
    const o = this.o;
    const btn = (a, label, cls, extra) => '<button class="' + (cls || 'b-dim')
      + '" data-oa="' + a + '"' + (extra || '') + '>' + e(label)
      + '</button>';
    const gaps = this.fixed() ? [] : O.gaps(o, this.store.company);
    const states = ['sent', 'accepted', 'rejected'];
    const acts = this.fixed()
      ? (states.includes(o.state) ? '<h3>' + e(t('of_state')) + '</h3><div '
        + 'class="seg">' + states.map((s) => btn('state', t('of_st_' + s),
        s === o.state ? 'sel' : 'b-dim', ' data-s="' + s + '"')).join('')
        + '</div>' : '')
        + btn('version', t('of_version')) + btn('copy', t('of_copy'))
        + '<p class="muted">' + e(t('of_fixed_h')) + '</p>'
      : btn('send', t('of_send')) + btn('edit', t('of_back'))
        + '<p class="muted">' + e(t('of_send_h')) + '</p>';
    return this.bar(fill('of_title', { n: O.fullNumber(o) }), '')
      + '<div class="of-body"><div class="of-lay of-pv"><div class="of-side">'
      + '<section class="panel">' + (gaps.length ? '<ul class="cam-warn">'
        + gaps.map((k) => '<li>' + e(t('of_gap_' + k)) + '</li>').join('')
        + '</ul>' : '') + fileLinks(e, o, this.files.urls) + acts
      + '</section></div><div class="of-main of-pages">'
      + this.files.pages.join('') + '</div></div></div>';
  }
}
