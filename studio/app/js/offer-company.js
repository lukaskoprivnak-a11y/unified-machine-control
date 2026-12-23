// Unimo Studio: Settings, "Firma a ponuky" (company data of the offers)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Lives in its own element: a redraw of the settings page must not take
// the text being typed. Admin only.
import { t } from './i18n.js';
import { fill, makeLogo } from './offer-store.js';

const NUMBERS = ['vat', 'valid_days', 'next_n'];

export class CompanyForm {
  // ctx: esc, toast, setHtml, users()
  constructor(ctx, store) {
    this.ctx = ctx;
    this.store = store;
    this.clear();
  }

  clear() {
    this.d = null;
    this.err = '';
    this.names = [];
    this.who = null;
  }

  // el: the empty element of the settings page
  async mount(el) {
    this.el = el;
    if (!el.dataset.ready) {
      el.dataset.ready = '1';
      el.addEventListener('input', (ev) => this.input(ev.target));
      el.addEventListener('change', (ev) => this.change(ev.target));
      el.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-co]');
        if (b) this.click(b.dataset.co);
      });
      this.render();
    }
    if (this.d || this.loading) return;
    this.loading = true;
    try {
      await this.store.load();
      let users = [];
      try { users = await this.ctx.users(); } catch (e) { /* no PINs yet */ }
      this.take(users.map((u) => u.name));
      this.err = '';
    } catch (e) { this.err = e.message; }
    this.loading = false;
    this.render();
  }

  take(names) {
    const c = this.store.company;
    const d = this.d = JSON.parse(JSON.stringify(c));
    if (names) {
      this.names = Array.from(new Set([this.store.user() || '-', ...names,
        ...Object.keys(d.issuers)]));
    }
    if (!this.names.includes(this.who)) this.who = this.names[0];
    d.next_year = new Date().getFullYear();
    d.next_n = Number((this.store.next.match(/(\d+)$/) || [])[1]) || 1;
    this.was = JSON.stringify(d);
  }

  dirty() { return !!this.d && JSON.stringify(this.d) !== this.was; }

  issuer() {
    const i = this.d.issuers;
    if (!i[this.who]) i[this.who] = { name: '', phone: '', email: '' };
    return i[this.who];
  }

  input(el) {
    const k = el.dataset.f;
    if (!k || !this.d || el.type === 'file' || el.tagName === 'SELECT') {
      return;
    }
    const v = NUMBERS.includes(k) ? Math.max(0, Number(el.value) || 0)
      : el.value;
    if (k.startsWith('i.')) this.issuer()[k.slice(2)] = v;
    else this.d[k] = k === 'next_n' ? Math.max(1, Math.floor(v)) : v;
    this.mark();
  }

  async change(el) {
    const k = el.dataset.f;
    if (!k || !this.d) return;
    if (k === 'who') this.who = el.value;
    else if (k === 'vat_payer') this.d.vat_payer = el.value === '1';
    else if (el.type === 'file') {
      const file = el.files[0];
      el.value = '';
      if (!file) return;
      try {
        const m = await makeLogo(file);
        if (!this.d) return;
        if (k === 'logo') this.d.logo = m; else this.issuer().sign = m;
      } catch (e) { this.ctx.toast(e.message); }
    } else return;
    this.render();
  }

  async click(a) {
    if (!this.d) return;
    if (a === 'logo' || a === 'sign') {
      this.el.querySelector('[data-f=' + a + ']').click();
      return;
    }
    if (a === 'logo-rm') this.d.logo = null;
    else if (a === 'sign-rm') delete this.issuer().sign;
    else if (a === 'save') {
      if (this.busy) return;
      this.busy = true;
      try {
        await this.store.saveCompany(this.d);
        this.take();
        this.ctx.saved();
        this.ctx.toast(t('of_co_saved'));
      } catch (e) { this.ctx.toast(e.message); }
      this.busy = false;
    }
    this.render();
  }

  // the note about unsaved changes, without a redraw of the fields
  mark() {
    const on = this.dirty() || (!!this.d && !this.store.saved);
    const b = this.el.querySelector('[data-co=save]');
    if (b) b.disabled = !on;
    const n = this.el.querySelector('.of-unsaved');
    if (n) n.hidden = !this.dirty();
  }

  render() {
    if (!this.el) return;
    const e = this.ctx.esc;
    if (!this.d) {
      this.el.innerHTML = '<p class="' + (this.err ? 'cam-err' : 'muted')
        + '">' + e(this.err || t('cost_load')) + '</p>';
      return;
    }
    const d = this.d;
    const f = (k, val, o) => {
      const p = o || {};
      const label = '<label class="cam-f' + (p.wide ? ' of-wide' : '')
        + '"><span>' + e(p.label || t('of_' + k.replace('i.', '')))
        + '</span>';
      if (p.area) {
        return label + '<textarea rows="2" maxlength="1000" data-f="' + k
          + '">' + e(val || '') + '</textarea></label>';
      }
      const n = NUMBERS.includes(k);
      return label + '<input data-f="' + k + '" value="' + e(n ? val
        : val || '') + '" ' + (n ? 'type="number" inputmode="decimal" '
        + 'min="0" step="any"' : 'maxlength="200"' + (p.type ? ' type="'
          + p.type + '"' : '')) + '></label>';
    };
    const pic = (k, m) => '<div class="cam-f of-wide"><span>'
      + e(t('of_' + k)) + '</span><input type="file" accept="image/*" hidden '
      + 'data-f="' + k + '"><div class="seg of-pic">' + (m ? '<img class="'
        + 'cost-logo" alt="' + e(t('of_' + k)) + '" src="data:image/jpeg;'
        + 'base64,' + e(m.jpeg) + '">' : '') + '<button class="b-dim" '
      + 'data-co="' + k + '">' + e(t(m ? 'of_pic_new' : 'of_pic_add'))
      + '</button>' + (m ? '<button class="b-dim" data-co="' + k + '-rm">'
        + e(t('of_pic_rm')) + '</button>' : '') + '</div></div>';
    const sel = (k, list, cur) => '<label class="cam-f"><span>'
      + e(t('of_' + k)) + '</span><select data-f="' + k + '">' + list.map(
      ([v, l]) => '<option value="' + e(v) + '"' + (v === cur ? ' selected'
        : '') + '>' + e(l) + '</option>').join('') + '</select></label>';
    const i = this.issuer();
    const h = (k) => '<h3>' + e(t(k)) + '</h3>';
    const grid = (s) => '<div class="cam-grid cost-grid">' + s + '</div>';
    this.el.innerHTML = '<p class="muted">' + e(t('of_co_local')) + '</p>'
      + h('of_co') + grid(f('name', d.name, { wide: 1 })
        + f('address', d.address, { wide: 1 }) + f('ico', d.ico)
        + f('dic', d.dic) + sel('vat_payer', [['1', t('of_yes')],
        ['0', t('of_no')]], d.vat_payer ? '1' : '0')
        + (d.vat_payer ? f('icdph', d.icdph) + f('vat', d.vat) : '')
        + f('reg', d.reg, { wide: 1 }) + f('iban', d.iban, { wide: 1 })
        + f('phone', d.phone, { type: 'tel' })
        + f('email', d.email, { type: 'email' }) + f('web', d.web)
        + pic('logo', d.logo))
      + h('of_issued') + '<p class="muted">' + e(t('of_issued_h')) + '</p>'
      + grid(sel('who', this.names.map((n) => [n, n === '-' ? t('of_nobody')
        : n]), this.who) + f('i.name', i.name, { label: t('of_i_name') })
        + f('i.phone', i.phone, { type: 'tel' })
        + f('i.email', i.email, { type: 'email' }) + pic('sign', i.sign))
      + h('of_defaults') + grid(f('prefix', d.prefix) + f('next_n', d.next_n,
        { label: fill('of_next_n', { y: d.next_year }) })
        + f('valid_days', d.valid_days) + f('delivery', d.delivery)
        + f('pay', d.pay, { wide: 1, area: 1 })
        + f('note', d.note, { wide: 1, area: 1 }))
      + '<p class="muted">' + e(fill('of_next_h', { n: this.store.next }))
      + '</p><p class="cam-warn of-unsaved" hidden>' + e(t('of_unsaved'))
      + '</p><div class="seg"><button class="b-accent" data-co="save">'
      + e(t('of_co_save')) + '</button></div>';
    this.mark();
  }
}
