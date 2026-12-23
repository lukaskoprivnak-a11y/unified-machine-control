// Unimo Studio: data of the price offers (company, customers, offers)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Everything lives on the machine and only the admin gets it: the server
// decides (studio_access, /server/studio_history/cost_*), this only keeps
// a copy while the admin is logged in.
import { t } from './i18n.js';
import * as settings from './settings.js';
import { withDefaults } from './cost.js';
import { withCompany, offerPdf, offerCsv, fileName } from './offer.js';

const API = 'server.studio_history.';
const FONTS = ['regular', 'bold'].map((n) => new URL(
  '../fonts/inter-pdf-' + n + '.ttf', import.meta.url));

export function fill(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

export const hidden = () => !!settings.get('hide_costs');
// The switch "Skryť náklady" of this screen
export const hideButton = (e, attr) => '<button class="toggle-text'
  + (hidden() ? ' sel' : ' b-dim') + '" ' + attr + ' aria-pressed="'
  + hidden() + '">' + e(t(hidden() ? 'of_costs_show' : 'of_costs_hide'))
  + '</button>';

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

export class OfferStore {
  // ctx: api, can(what), user()
  constructor(ctx) {
    this.ctx = ctx;
    this.clear();
  }

  clear() {
    this.saved = null;         // company data as stored, null = never
    this.company = null;       // with the defaults
    this.customers = [];
    this.rates = null;
    this.next = '';
  }

  allowed() { return this.ctx.can('settings'); }

  user() { return this.ctx.user() || ''; }

  async call(name, args) {
    try {
      const r = await this.ctx.api.call(API + name, args);
      if (!this.allowed()) throw new Error(t('cost_admin'));
      return r;
    } catch (e) {
      if (/Method not found/i.test(e.message)) {
        throw new Error(t('cost_old_server'));
      }
      throw e;
    }
  }

  async load() {
    const [c, k, r] = await Promise.all([this.call('get_cost_company'),
      this.call('get_cost_customers'), this.call('get_cost_rates')]);
    this.rates = withDefaults(r.rates);
    this.customers = k.customers;
    this.takeCompany(c);
  }

  takeCompany(r) {
    this.saved = r.company;
    this.next = r.next_number;
    this.company = withCompany(r.company, this.rates);
  }

  async saveCompany(company) {
    this.takeCompany(await this.call('post_cost_company', { company }));
  }

  async saveCustomer(customer) {
    const r = await this.call('post_cost_customers', { customer });
    this.customers = r.customers;
    return r.id;
  }

  async deleteCustomer(id) {
    this.customers = (await this.call('delete_cost_customers', { id }))
      .customers;
  }

  // -> {pdf: Uint8Array, pages: [svg]}
  async paper(offer) {
    const [regular, bold] = await Promise.all(FONTS.map(async (u) => {
      const r = await fetch(u);
      if (!r.ok) throw new Error('font ' + r.status);
      return r.arrayBuffer();
    }));
    if (!this.fonts) {         // the preview uses the letters of the file
      this.fonts = Promise.all([[regular, '400'], [bold, '700']].map(
        async ([b, weight]) => document.fonts.add(
          await new FontFace('UnimoPaper', b.slice(0), { weight }).load())));
    }
    await this.fonts;
    return offerPdf(offer, this.company, { regular, bold });
  }

  csv(offer) { return offerCsv(offer, this.company); }
}

// Links to the files of an offer. Real links, not a click made by the
// script: Safari may refuse to save a file it was not asked for.
export function fileLinks(e, offer, urls) {
  const name = e(fileName(offer));
  return '<a class="btn b-accent" data-file="pdf" href="' + urls.pdf
    + '" download="' + name + '.pdf">' + e(t('of_get_pdf')) + '</a>'
    + '<a class="btn b-dim" data-file="csv" href="' + urls.csv
    + '" download="' + name + '.csv">' + e(t('of_get_csv')) + '</a>'
    + '<a class="btn b-dim" data-file="open" href="' + urls.pdf
    + '" target="_blank" rel="noopener">' + e(t('of_open_pdf')) + '</a>';
}
