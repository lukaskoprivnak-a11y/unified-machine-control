// Unimo Studio: quotes saved by v0.5.0 in the "História" tab
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The estimate of every saved quote against the runs recorded with the
// same job number. Admin only, like the endpoints it reads. New price
// offers are in offer-list.js; the old ones stay here, only to read.
import { t } from './i18n.js';
import { compare } from './cost.js';
import { money, symbol, fromQuote } from './offer.js';
import { hms } from './prepare-cost.js';
import { hidden, fileLinks } from './offer-store.js';

export function pct(v) {
  if (v === null || !Number.isFinite(v)) return '';
  const p = Math.round(v * 100);
  return (p > 0 ? '+' : '') + (p || 0) + ' %';
}

// Estimate and reality side by side. plan, real: {cost, profit}, real is
// null before the first run
export function compareTable(e, c, a, plan, real, cur) {
  const m = (v) => money(v, 'sk') + cur;
  const line = (k, est, now, diff) => '<tr><td>' + e(t(k)) + '</td><td '
    + 'class="cost-n">' + e(est) + '</td><td class="cost-n">'
    + e(real ? now() : '–') + '</td><td class="cost-n">'
    + e(real && diff !== undefined ? pct(diff) : '') + '</td></tr>';
  const d = real || {};
  const len = (v) => (v / 1000).toFixed(1).replace('.', ',') + ' m';
  return '<div class="hist-scroll"><table class="cam-table cost-table">'
    + '<tr><th></th>' + ['cost_plan', 'cost_real', 'cost_diff'].map((k) =>
      '<th class="cost-n">' + e(t(k)) + '</th>').join('') + '</tr>'
    + line('cost_c_time', hms(c.seconds), () => hms(a.duration_s), d.time)
    + line('cost_c_pierces', String(c.pierces), () => String(a.pierces),
      d.pierces)
    + line('cost_c_cut', len(c.cut), () => len(a.cut_len_mm), d.cut)
    + line('cost_costs', m(plan.cost), () => m(d.cost), d.money)
    + line('cost_profit', m(plan.profit), () => m(d.profit))
    + '</table></div><p class="muted">' + e(t('cost_cmp_note')) + '</p>';
}

export class Quotes {
  constructor(ctx, store, render) {
    this.ctx = ctx;
    this.store = store;
    this.render = render;
    this.list = null;
    this.sel = null;
    this.err = '';
  }

  clear() { this.list = null; this.sel = null; this.files = null; }

  async load() {
    if (!this.ctx.can('settings')) return;
    try {
      const r = await this.ctx.api.call(
        'server.studio_history.get_cost_quotes');
      if (!this.ctx.can('settings')) return;       // logged out meanwhile
      this.list = r.quotes;
      this.err = '';
    } catch (e) {
      this.err = /Method not found/i.test(e.message) ? t('cost_old_server')
        : e.message;
    }
    this.render();
  }

  async click(a, d) {
    const c = this.ctx;
    const q = (this.list || []).find((x) => x.job_no === d.job);
    if (!q) return;
    try {
      if (a === 'q-open') {
        this.sel = this.sel === q.job_no ? null : q.job_no;
        this.files = null;
        this.render();
        if (this.sel) await this.makeFiles(q);
      } else if (a === 'q-del') {
        if (!await c.confirmBox(t('cost_del_q').replace('{j}', q.job_no))) {
          return;
        }
        await c.api.call('server.studio_history.delete_cost_quotes',
          { job_no: q.job_no });
        await this.load();
      }
    } catch (e) {
      c.toast(t('cost_fail').replace('{err}', e.message));
    }
  }

  async makeFiles(q) {
    const o = fromQuote(q);
    const p = await this.store.paper(o);
    if (this.sel !== q.job_no) return;
    const url = (d, type) => URL.createObjectURL(new Blob([d], { type }));
    this.files = { o, urls: { pdf: url(p.pdf, 'application/pdf'),
      csv: url(this.store.csv(o), 'text/csv;charset=utf-8') } };
    this.render();
  }

  html() {
    const e = this.ctx.esc;
    const p = (cls, s) => '<p class="' + cls + '">' + e(s) + '</p>';
    if (this.err) return p('cam-err', this.err);
    if (!this.list || !this.list.length) return '';
    return '<h3>' + e(t('of_old')) + '</h3>' + p('muted', t('cost_q_hint'))
      + this.list.map((q) => this.row(q))
      .join('');
  }

  row(q) {
    const e = this.ctx.esc;
    const cur = ' ' + symbol(q.rates && q.rates.currency || '');
    const r = compare(q);
    const open = this.sel === q.job_no;
    const btn = (a, label, cls) => '<button class="' + (cls || 'b-dim')
      + '" data-h="' + a + '" data-job="' + e(q.job_no) + '">' + e(label)
      + '</button>';
    const who = String(q.customer || '').split('\n')[0];
    const state = !r ? t('cost_q_norun') : t(r.done ? 'cost_q_done'
      : 'cost_q_part').replace('{a}', q.actual.pieces)
      .replace('{b}', q.calc.pieces);
    return '<div class="cost-q"><div class="cost-q-h"><span><b>'
      + e(q.job_no) + '</b>' + (who ? ' · ' + e(who) : '') + '<br><span '
      + 'class="muted">' + e(new Date(q.ts * 1000).toLocaleDateString())
      + ' · ' + e(q.material || '') + ' · ' + e(state) + '</span></span><b>'
      + e(money(q.calc.price, 'sk') + cur) + '</b>'
      + btn('q-open', t(open ? 'cost_q_hide' : 'cost_q_show')) + '</div>'
      + (open ? (hidden() ? '' : compareTable(e, q.calc, q.actual,
        { cost: q.calc.cost, profit: q.calc.margin }, r, cur))
        + '<div class="seg of-act">'
        + (this.files ? fileLinks(e, this.files.o, this.files.urls) : '')
        + btn('q-del', t('cost_q_del')) + '</div>' : '') + '</div>';
  }
}
