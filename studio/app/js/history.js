// Unimo Studio: "História" tab (work log of every program run)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The runs are recorded by the API server (link/components/studio_history.py,
// SQLite on the host): this tab only shows them, filters, summarises,
// exports CSV and keeps the consumables counters. Sub tabs: Records,
// Summaries, Consumables, Offers, Customers, Settings. askStart() is the optional question for
// the job number before a program starts. Formatting helpers are pure
// (test/studio/history_test.mjs).
import { icon } from './icons.js';
import { t } from './i18n.js';
import { programName } from './resume.js';
import * as settings from './settings.js';
import { Quotes } from './history-cost.js';
import { OfferList, CustomerList } from './offer-list.js';

const $ = (id) => document.getElementById(id);
const SUBS = ['runs', 'summary', 'cons', 'quotes', 'customers', 'set'];
const POLL_MS = 10000;

function lang() { return settings.get('lang') === 'en' ? 'en-GB' : 'sk-SK'; }

export function fmtDur(sec) {
  const s = Math.round(Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s % 3600 / 60);
  const x = s % 60;
  return h + ':' + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0');
}

export function fmtNum(v, digits) {
  return (Number(v) || 0).toLocaleString(lang(),
    { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtDate(ts) {
  if (!ts) return '';
  return new Date(ts * 1000).toLocaleString(lang(),
    { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit',
      minute: '2-digit', second: '2-digit' });
}

// Start of the period (epoch seconds, local time) for the quick filters
export function periodRange(kind, now) {
  const d = new Date((now || Date.now() / 1000) * 1000);
  d.setHours(0, 0, 0, 0);
  if (kind === 'today') return { from: d.getTime() / 1000, to: null };
  if (kind === 'week') {
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return { from: d.getTime() / 1000, to: null };
  }
  if (kind === 'month') {
    d.setDate(1);
    return { from: d.getTime() / 1000, to: null };
  }
  return { from: null, to: null };
}

// Value of an <input type=date> (local midnight) -> epoch seconds
export function dateToTs(value, endOfDay) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const [y, m, d] = value.split('-').map(Number);
  const x = new Date(y, m - 1, d + (endOfDay ? 1 : 0), 0, 0, 0, 0);
  return x.getTime() / 1000;
}

// Weeks (Monday first) of a month as arrays of 7 day numbers or null
export function monthGrid(year, month) {
  const first = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const weeks = [];
  let row = new Array(first).fill(null);
  for (let d = 1; d <= days; d++) {
    row.push(d);
    if (row.length === 7) { weeks.push(row); row = []; }
  }
  if (row.length) { while (row.length < 7) row.push(null); weeks.push(row); }
  return weeks;
}
const iso = (y, m, d) => y + '-' + String(m + 1).padStart(2, '0') + '-'
  + String(d).padStart(2, '0');
export function isoToText(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
  return m ? m[3] + '. ' + m[2] + '. ' + m[1] : '';
}

// Material with the thickness, once: the name often has it already
// ("S235 10 mm"), then it is not repeated
export function matText(name, thickness) {
  const n = String(name || '');
  const th = Number(thickness) || 0;
  if (!n) return '–';
  if (!th) return n;
  const re = new RegExp('(^|[^\\d.,])' + String(th).replace('.', '[.,]')
    + '\\s*mm', 'i');
  return re.test(n) ? n : n + ' · ' + fmtNum(th, 1) + ' mm';
}

// Events of a run (lost arc, failed ignition) as a list with time and line
export function eventsHtml(e, raw) {
  let ev = [];
  try { ev = raw ? JSON.parse(raw) : []; } catch (x) { ev = []; }
  if (!ev.length) return '';
  return '<div class="hist-events"><b>' + e(t('hist_d_events')) + '</b><ul>'
    + ev.map((x) => '<li>' + e(new Date(x.ts * 1000).toLocaleTimeString(
      lang()) + ' · ' + t('hist_ev_' + x.type) + (x.line ? ' · '
      + t('hist_d_line').toLowerCase() + ' ' + x.line : '')) + '</li>')
      .join('') + '</ul></div>';
}

export class History {
  // ctx: api, esc, setHtml, toast, can, confirmBox, openKeypad, log, user()
  constructor(ctx) {
    this.ctx = ctx;
    this.sub = 'runs';
    this.flt = { period: 'month', q: '', result: '', from: '', to: '' };
    this.by = 'job';
    this.runs = [];
    this.total = 0;
    this.sel = null;
    this.rows = [];
    this.status = null;
    this.cons = null;
    this.timer = null;
    this.err = '';
    const redraw = (sub) => () => { if (this.sub === sub) this.render(); };
    this.quotes = new Quotes(ctx, ctx.offers, redraw('quotes'));
    this.offers = new OfferList(ctx, ctx.offers, ctx.editor, this.quotes,
      redraw('quotes'));
    this.customers = new CustomerList(ctx, ctx.offers, redraw('customers'));
    const root = $('view-history');
    root.addEventListener('click', (ev) => this.click(ev));
    root.addEventListener('change', (ev) => this.change(ev));
    root.addEventListener('input', (ev) => {
      if (ev.target.dataset.of) this.offers.input(ev.target);
      if (ev.target.dataset.ok) this.customers.input(ev.target);
      if (ev.target.dataset.hk === 'q') {
        this.flt.q = ev.target.value;
        clearTimeout(this.qTimer);
        this.qTimer = setTimeout(() => this.load(true), 350);
      }
    });
  }

  // ---- lifecycle -------------------------------------------------------
  open() {
    this.load();
    this.loadOffers();
    this.refreshStatus();
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      if ($('view-history').hidden) { clearInterval(this.timer); return; }
      this.refreshStatus().then(() => {
        if (this.status && this.status.running && this.sub === 'runs') {
          this.load(true);
        }
      });
    }, POLL_MS);
  }

  loadOffers() {
    if (this.sub === 'quotes') { this.offers.load(); this.quotes.load(); }
    if (this.sub === 'customers') this.customers.load();
  }

  // Prices are the admin's: nothing of them stays after a logout
  accessChanged() {
    const now = this.ctx.can('settings');
    if (this.seen === now) return;
    this.seen = now;
    if (!now) {
      for (const x of [this.quotes, this.offers, this.customers]) x.clear();
    }
    if ($('view-history').hidden) return;
    this.render();
    this.loadOffers();
  }

  async refreshStatus() {
    try {
      this.status = await this.ctx.api.call('server.studio_history.status');
      this.err = '';
    } catch (e) {
      this.status = null;
      this.err = /Method not found/i.test(e.message)
        ? t('hist_no_component') : e.message;
    }
    if (this.onStatus) this.onStatus(this.status);
    if (!$('view-history').hidden) this.render();
    return this.status;
  }

  params() {
    const f = this.flt;
    const r = f.period === 'custom'
      ? { from: dateToTs(f.from, false), to: dateToTs(f.to, true) }
      : periodRange(f.period);
    const p = {};
    if (r.from) p.from = r.from;
    if (r.to) p.to = r.to;
    if (f.q) p.q = f.q;
    if (f.result) p.result = f.result;
    if (f.job) p.job = f.job;
    return p;
  }

  async load(keepFocus) {
    try {
      const r = await this.ctx.api.call('server.studio_history.get_runs',
        Object.assign({ limit: 300 }, this.params()));
      this.runs = r.runs || [];
      this.total = r.total || 0;
      this.err = '';
    } catch (e) {
      this.runs = [];
      this.err = /Method not found/i.test(e.message)
        ? t('hist_no_component') : e.message;
    }
    if (this.sub === 'summary') await this.loadSummary();
    this.render(keepFocus);
  }

  async loadSummary() {
    try {
      const r = await this.ctx.api.call('server.studio_history.summary',
        Object.assign({ by: this.by }, this.params()));
      this.rows = r.rows || [];
      this.shift = r.shift_hours;
    } catch (e) { this.rows = []; }
  }

  async loadCons() {
    try {
      this.cons = await this.ctx.api.call(
        'server.studio_history.get_consumables');
    } catch (e) { this.cons = null; }
    this.render();
  }

  // ---- events ----------------------------------------------------------
  async click(ev) {
    const b = ev.target.closest('[data-h]');
    if (!b) return;
    const c = this.ctx;
    const a = b.dataset.h;
    if (a === 'sub') {
      this.sub = b.dataset.sub;
      if (this.sub === 'cons') this.loadCons();
      else if (['quotes', 'customers'].includes(this.sub)) {
        this.render();
        this.loadOffers();
      }
      else if (this.sub === 'summary') { await this.loadSummary(); this.render(); }
      else this.render();
    } else if (a.startsWith('q-')) {
      await this.quotes.click(a, b.dataset);
    } else if (a.startsWith('o-')) {
      await this.offers.click(a, b.dataset);
    } else if (a.startsWith('k-')) {
      await this.customers.click(a, b.dataset);
    } else if (a === 'pickdate') {
      this.pickDate(b.dataset.k);
    } else if (a === 'period') {
      this.flt.period = b.dataset.p;
      this.load();
    } else if (a === 'by') {
      this.by = b.dataset.by;
      await this.loadSummary();
      this.render();
    } else if (a === 'row') {
      const id = Number(b.dataset.id);
      this.sel = this.sel === id ? null : id;
      this.render();
    } else if (a === 'save') {
      await this.saveRun(b.dataset.id);
    } else if (a === 'del') {
      await this.deleteRun(Number(b.dataset.id));
    } else if (a === 'csv') {
      await this.exportCsv(b.dataset.job || '');
    } else if (a === 'job') {
      this.flt.job = b.dataset.job;
      this.flt.period = 'all';
      this.sub = 'runs';
      this.load();
    } else if (a === 'clearjob') {
      delete this.flt.job;
      this.load();
    } else if (a === 'replace') {
      await this.replace(b.dataset.kind);
    } else if (a === 'num') {
      c.openKeypad({ label: t(b.dataset.label), title: t(b.dataset.label),
        anchor: b, units: false, start: b.dataset.val || '0',
        onOk: (v) => this.setSetting(b.dataset.key, v) });
    } else if (a === 'toggle') {
      this.setSetting(b.dataset.key, !(this.status.settings[b.dataset.key]));
    }
  }

  change(ev) {
    const el = ev.target;
    const k = el.dataset.hk;
    if (!k) return;
    if (k === 'result') { this.flt.result = el.value; this.load(); }
    else if (k === 'from' || k === 'to') {
      this.flt[k] = el.value;
      this.flt.period = 'custom';
      this.load();
    }
  }

  // ---- actions ---------------------------------------------------------
  async saveRun(id) {
    const c = this.ctx;
    const g = (n) => document.querySelector('[data-hf="' + n + '"]');
    try {
      await c.api.call('server.studio_history.update', {
        id: Number(id), note: g('note').value, job_no: g('job').value,
        pieces: Number(g('pieces').value) || 0 });
      c.toast(t('hist_saved'));
      await this.load();
    } catch (e) { c.toast(t('hist_err') + ' ' + e.message); }
  }

  async deleteRun(id) {
    const c = this.ctx;
    if (!await c.need('settings')) return;
    if (!await c.confirmBox(t('hist_confirm_delete'))) return;
    try {
      await c.api.call('server.studio_history.delete_runs',
        { ids: [id] });
      this.sel = null;
      await this.load();
    } catch (e) { c.toast(t('hist_err') + ' ' + e.message); }
  }

  async exportCsv(job) {
    const c = this.ctx;
    const p = this.params();
    if (job) p.job = job;
    try {
      const r = await c.api.call('server.studio_history.export', p);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([r.csv],
        { type: 'text/csv;charset=utf-8' }));
      const d = new Date();
      a.download = 'historia-' + (job ? job.replace(/[^\w.-]/g, '_') + '-' : '')
        + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0')
        + String(d.getDate()).padStart(2, '0') + '.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      c.toast(t('hist_exported').replace('{n}', r.rows));
    } catch (e) { c.toast(t('hist_err') + ' ' + e.message); }
  }

  async replace(kind) {
    const c = this.ctx;
    const note = (document.querySelector('[data-hf="cnote"]') || {}).value
      || '';
    if (!await c.confirmBox(t('hist_confirm_replace_' + kind))) return;
    try {
      await c.api.call('server.studio_history.post_consumables',
        { kind, note });
      c.toast(t('hist_replaced'));
      await this.refreshStatus();
      await this.loadCons();
    } catch (e) { c.toast(t('hist_err') + ' ' + e.message); }
  }

  async setSetting(key, value) {
    if (!this.ctx.can('settings')) return;
    try {
      await this.ctx.api.call('server.studio_history.post_settings',
        { [key]: value });
      await this.refreshStatus();
    } catch (e) { this.ctx.toast(t('hist_err') + ' ' + e.message); }
  }

  // ---- question before a start -----------------------------------------
  // Resolves to false when the start is cancelled; the job number is
  // sent to the server before the program starts.
  async askStart() {
    const c = this.ctx;
    let st = this.status;
    try { st = await c.api.call('server.studio_history.status'); } catch (e) {
      return true;                         // no work log: just start
    }
    this.status = st;
    if (!st.settings.ask_job) {
      await this.prepare('');
      return true;
    }
    const e = c.esc;
    const recent = (st.recent_jobs || []).map((j) => '<button class="b-dim" '
      + 'data-j="' + e(j) + '">' + e(j) + '</button>').join('');
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'modal-back';
      box.innerHTML = '<div class="modal hist-ask" role="dialog" '
        + 'aria-modal="true"><h3>' + e(t('hist_ask_title')) + '</h3>'
        + '<label class="cam-f"><span>' + e(t('hist_ask_label')) + '</span>'
        + '<input name="job" maxlength="60" autocomplete="off"></label>'
        + '<div class="seg hist-recent">' + (recent ? '<span class="muted">'
          + e(t('hist_ask_recent')) + '</span>' + recent : '') + '</div>'
        + '<div class="row"><button class="grow" data-a="0">'
        + e(t('cancel')) + '</button><button class="grow" data-a="skip">'
        + e(t('hist_ask_skip')) + '</button><button class="grow b-accent" '
        + 'data-a="1">' + e(t('hist_ask_start')) + '</button></div></div>';
      const input = box.querySelector('input');
      box.addEventListener('click', async (ev) => {
        const d = ev.target.dataset || {};
        if (d.j !== undefined) { input.value = d.j; return; }
        if (d.a === undefined) return;
        box.remove();
        if (d.a === '0') { resolve(false); return; }
        await this.prepare(d.a === '1' ? input.value : '');
        resolve(true);
      });
      document.body.appendChild(box);
      input.focus();
    });
  }

  async prepare(job) {
    const tool = this.ctx.material ? this.ctx.material() : {};
    try {
      await this.ctx.api.call('server.studio_history.prepare', {
        job_no: job.trim(), material: tool.name || '',
        thickness: tool.thickness || 0 });
    } catch (e) { /* recording is best effort, the start goes on */ }
  }

  // ---- rendering -------------------------------------------------------
  render(keepFocus) {
    const e = this.ctx.esc;
    const warn = this.status && this.status.warn;
    const tabs = SUBS.map((s) => '<button data-h="sub" data-sub="' + s + '"'
      + (s === this.sub ? ' class="sel"' : '') + '>' + e(t('hist_s_' + s))
      + (s === 'cons' && warn ? ' ' + icon('warn') : '') + '</button>').join('');
    let body = '';
    if (this.err) body = '<p class="cam-err">' + e(this.err) + '</p>';
    else body = this['r_' + this.sub]();
    const banner = warn ? '<p class="hist-warn" role="status">'
      + icon('warn') + ' ' + e(t('hist_warn')) + '</p>' : '';
    const active = document.activeElement;
    const keep = keepFocus && active && active.dataset
      && active.dataset.hk === 'q' ? active.selectionStart : null;
    this.ctx.setHtml($('hist-body'), '<div class="seg cam-tabs">' + tabs
      + '</div>' + banner + body);
    if (this.sub === 'quotes') this.offers.after();
    if (this.sub === 'customers') this.customers.after();
    if (keep !== null) {
      const q = document.querySelector('[data-hk="q"]');
      if (q) { q.focus(); q.setSelectionRange(keep, keep); }
    }
  }

  r_quotes() { return this.offers.html(); }

  r_customers() { return this.customers.html(); }

  resultBadge(r) {
    const e = this.ctx.esc;
    const cls = r === 'completed' ? 'ok' : (r === 'running' ? 'run' : 'bad');
    return '<span class="hist-res hist-' + cls + '">'
      + e(t('hist_r_' + r)) + '</span>';
  }

  filterBar() {
    const e = this.ctx.esc;
    const f = this.flt;
    const per = [['today', 'hist_p_today'], ['week', 'hist_p_week'],
      ['month', 'hist_p_month'], ['all', 'hist_p_all']]
      .map(([k, l]) => '<button data-h="period" data-p="' + k + '"'
        + (f.period === k ? ' class="sel"' : '') + '>' + e(t(l))
        + '</button>').join('');
    const res = ['', 'completed', 'aborted', 'estop', 'error', 'interrupted']
      .map((r) => '<option value="' + r + '"' + (f.result === r
        ? ' selected' : '') + '>' + e(r ? t('hist_r_' + r)
        : t('hist_all_results')) + '</option>').join('');
    return '<div class="seg hist-per">' + per + '</div>'
      + '<div class="cam-grid hist-flt">'
      + '<label class="cam-f"><span>' + e(t('hist_search')) + '</span>'
      + '<input type="search" data-hk="q" value="' + e(f.q)
      + '" placeholder="' + e(t('hist_search_ph')) + '"></label>'
      + '<label class="cam-f"><span>' + e(t('hist_result')) + '</span>'
      + '<select data-hk="result">' + res + '</select></label>'
      + '<label class="cam-f"><span>' + e(t('hist_from')) + '</span>'
      + this.dateBtn('from') + '</label>'
      + '<label class="cam-f"><span>' + e(t('hist_to')) + '</span>'
      + this.dateBtn('to') + '</label>'
      + '</div>'
      + (f.job ? '<p>' + e(t('hist_job_filter')) + ' <b>' + e(f.job)
        + '</b> <button class="b-dim" data-h="clearjob">'
        + e(t('hist_clear')) + '</button></p>' : '');
  }

  dateBtn(k) {
    const v = this.flt[k];
    return '<button type="button" class="hist-date' + (v ? '' : ' empty')
      + '" data-h="pickdate" data-k="' + k + '">' + this.ctx.esc(v
        ? isoToText(v) : t('hist_pick_date')) + '</button>';
  }

  // Calendar for touch screens (the native picker is missing in kiosks)
  pickDate(k) {
    const e = this.ctx.esc;
    const cur = /^\d{4}-\d{2}-\d{2}$/.test(this.flt[k]) ? this.flt[k]
      : null;
    const base = cur ? new Date(cur + 'T00:00:00') : new Date();
    let y = base.getFullYear();
    let m = base.getMonth();
    const loc = lang();
    const wd = [1, 2, 3, 4, 5, 6, 7].map((d) => new Date(2024, 0, d)
      .toLocaleDateString(loc, { weekday: 'short' }));
    const box = document.createElement('div');
    box.className = 'modal-back';
    const draw = () => {
      const title = new Date(y, m, 1).toLocaleDateString(loc,
        { month: 'long', year: 'numeric' });
      const today = new Date();
      const grid = monthGrid(y, m).map((w) => '<tr>' + w.map((d) => {
        if (!d) return '<td></td>';
        const v = iso(y, m, d);
        const cls = (v === cur ? 'sel ' : '') + (v === iso(today
          .getFullYear(), today.getMonth(), today.getDate()) ? 'today' : '');
        return '<td><button class="' + cls + '" data-d="' + v + '">' + d
          + '</button></td>';
      }).join('') + '</tr>').join('');
      box.innerHTML = '<div class="modal hist-cal" role="dialog" '
        + 'aria-modal="true"><div class="hist-cal-head">'
        + '<button data-n="-1" aria-label="-">‹</button><b>' + e(title)
        + '</b><button data-n="1" aria-label="+">›</button></div>'
        + '<table><thead><tr>' + wd.map((x) => '<th>' + e(x) + '</th>')
          .join('') + '</tr></thead><tbody>' + grid + '</tbody></table>'
        + '<div class="row"><button class="grow" data-a="close">'
        + e(t('cancel')) + '</button><button class="grow" data-a="clear">'
        + e(t('hist_clear_date')) + '</button><button class="grow" '
        + 'data-a="today">' + e(t('hist_today')) + '</button></div></div>';
    };
    const done = (v) => {
      box.remove();
      if (v === undefined) return;
      this.flt[k] = v;
      this.flt.period = 'custom';
      this.load();
    };
    box.addEventListener('click', (ev) => {
      const bt = ev.target.closest('button');
      if (!bt) { if (ev.target === box) done(); return; }
      if (bt.dataset.n) {
        m += Number(bt.dataset.n);
        if (m < 0) { m = 11; y--; } else if (m > 11) { m = 0; y++; }
        draw();
      } else if (bt.dataset.d) done(bt.dataset.d);
      else if (bt.dataset.a === 'clear') done('');
      else if (bt.dataset.a === 'today') {
        const n = new Date();
        done(iso(n.getFullYear(), n.getMonth(), n.getDate()));
      } else if (bt.dataset.a === 'close') done();
    });
    draw();
    document.body.appendChild(box);
  }

  r_runs() {
    const e = this.ctx.esc;
    let sum = { dur: 0, cut: 0, pieces: 0, len: 0 };
    for (const r of this.runs) {
      sum.dur += r.duration_s || 0;
      sum.cut += r.cut_s || 0;
      sum.pieces += r.pieces || 0;
      sum.len += r.cut_len_mm || 0;
    }
    const rows = this.runs.map((r) => {
      const idle = Math.max(0, (r.duration_s || 0) - (r.cut_s || 0));
      let h = '<tr data-h="row" data-id="' + r.id + '"'
        + (this.sel === r.id ? ' class="sel"' : '') + '><td>'
        + e(fmtDate(r.start_ts)) + '</td><td>' + e(r.job_no || '–')
        + '</td><td>' + e(programName(r.filename)) + (r.parts ? '<br><span '
          + 'class="muted">' + e(r.parts) + '</span>' : '') + '</td><td>'
        + e(matText(r.material, r.thickness)) + '</td><td>' + fmtDur(r.duration_s)
        + (r.cut_s ? '<br><span class="muted">' + e(t('hist_cut_short')) + ' '
          + fmtDur(r.cut_s) + ' · ' + e(t('hist_idle_short')) + ' '
          + fmtDur(idle) + '</span>' : '') + '</td><td>' + (r.pieces || 0)
        + '</td><td>' + fmtNum((r.cut_len_mm || 0) / 1000, 2) + ' m</td><td>'
        + (r.pierces || 0) + '</td><td>' + this.resultBadge(r.result)
        + '</td><td>' + e(r.operator || '–') + '</td></tr>';
      if (this.sel === r.id) h += this.detail(r);
      return h;
    }).join('');
    const head = ['hist_c_start', 'hist_c_job', 'hist_c_prog', 'hist_c_mat',
      'hist_c_time', 'hist_c_pieces', 'hist_c_len', 'hist_c_pierces',
      'hist_c_result', 'hist_c_op'].map((k) => '<th>' + e(t(k)) + '</th>')
      .join('');
    return this.filterBar()
      + '<div class="seg"><button class="b-accent" data-h="csv">'
      + e(t('hist_csv')) + '</button></div>'
      + '<p class="muted">' + e(t('hist_count').replace('{n}',
        this.runs.length).replace('{total}', this.total)) + ' · '
      + e(t('hist_sum').replace('{time}', fmtDur(sum.dur)).replace('{cut}',
        fmtDur(sum.cut)).replace('{pieces}', sum.pieces).replace('{len}',
        fmtNum(sum.len / 1000, 2))) + '</p>'
      + (this.runs.length ? '<div class="hist-scroll"><table class="cam-table '
        + 'hist-table"><tr>' + head + '</tr>' + rows + '</table></div>'
        : '<p class="muted">' + e(t('hist_empty')) + '</p>');
  }

  detail(r) {
    const e = this.ctx.esc;
    const kv = (k, v) => '<div><span class="muted">' + e(t(k)) + '</span> <b>'
      + e(v) + '</b></div>';
    const line = r.end_line ? r.end_line + ' / ' + (r.total_lines || '?') : '–';
    const end = r.end_ts ? fmtDate(r.end_ts) : '–';
    const canDel = this.ctx.can('settings') && r.result !== 'running';
    return '<tr class="hist-detail"><td colspan="10"><div class="hist-kv">'
      + kv('hist_d_end', end) + kv('hist_d_arc', fmtDur(r.arc_s))
      + kv('hist_d_paused', fmtDur(r.paused_s)) + kv('hist_d_line', line)
      + kv('hist_d_machine', r.machine_type || '–')
      + (r.arc_lost ? kv('hist_d_lost', String(r.arc_lost)) : '')
      + (r.ignite_fails ? kv('hist_d_ignfail', String(r.ignite_fails)) : '')
      + eventsHtml(e, r.events)
      + (r.detail ? kv('hist_d_detail', r.detail) : '')
      + (r.source === 'seed' ? kv('hist_d_source', t('hist_seed')) : '')
      + '</div><div class="cam-grid">'
      + '<label class="cam-f"><span>' + e(t('hist_c_job')) + '</span>'
      + '<input data-hf="job" maxlength="60" value="' + e(r.job_no || '')
      + '"></label><label class="cam-f"><span>' + e(t('hist_c_pieces'))
      + '</span><input data-hf="pieces" type="number" min="0" '
      + 'inputmode="numeric" value="' + (r.pieces || 0) + '"></label>'
      + '<label class="cam-f hist-note"><span>' + e(t('hist_note'))
      + '</span><textarea data-hf="note" rows="2" maxlength="400">'
      + e(r.note || '') + '</textarea></label></div><div class="seg">'
      + '<button class="b-accent" data-h="save" data-id="' + r.id + '">'
      + e(t('hist_save')) + '</button>'
      + (r.job_no ? '<button class="b-dim" data-h="job" data-job="'
        + e(r.job_no) + '">' + e(t('hist_job_runs')) + '</button>' : '')
      + (canDel ? '<button class="b-dim hist-del" data-h="del" data-id="'
        + r.id + '">' + e(t('hist_delete')) + '</button>' : '')
      + '</div></td></tr>';
  }

  r_summary() {
    const e = this.ctx.esc;
    const by = [['job', 'hist_by_job'], ['day', 'hist_by_day'],
      ['week', 'hist_by_week'], ['month', 'hist_by_month']]
      .map(([k, l]) => '<button data-h="by" data-by="' + k + '"'
        + (this.by === k ? ' class="sel"' : '') + '>' + e(t(l))
        + '</button>').join('');
    let table = '';
    if (!this.rows.length) {
      table = '<p class="muted">' + e(t('hist_empty')) + '</p>';
    } else if (this.by === 'job') {
      table = '<div class="hist-scroll"><table class="cam-table"><tr><th>'
        + e(t('hist_c_job')) + '</th><th>' + e(t('hist_sm_runs')) + '</th><th>'
        + e(t('hist_c_time')) + '</th><th>' + e(t('hist_cut_short'))
        + '</th><th>' + e(t('hist_c_pieces')) + '</th><th>'
        + e(t('hist_c_len')) + '</th><th>' + e(t('hist_sm_mat')) + '</th><th>'
        + '</th></tr>' + this.rows.map((r) => '<tr><td>'
          + e(r.job_no || t('hist_no_job')) + '</td><td>' + r.runs + '</td><td>'
          + fmtDur(r.duration_s) + '</td><td>' + fmtDur(r.cut_s) + '</td><td>'
          + (r.pieces || 0) + '</td><td>' + fmtNum((r.cut_len_mm || 0) / 1000,
            2) + ' m</td><td>' + (r.materials || []).map((m) => e(matText(m.material, m.thickness)
            + ' ×' + m.runs)).join('<br>') + '</td><td><div class="seg">'
          + '<button class="b-dim" data-h="job" data-job="' + e(r.job_no)
          + '"' + (r.job_no ? '' : ' disabled') + '>' + e(t('hist_job_runs'))
          + '</button><button class="b-dim" data-h="csv" data-job="'
          + e(r.job_no) + '"' + (r.job_no ? '' : ' disabled') + '>CSV'
          + '</button></div></td></tr>').join('') + '</table></div>';
    } else {
      const util = this.by === 'day';
      table = '<div class="hist-scroll"><table class="cam-table"><tr><th>'
        + e(t('hist_sm_period')) + '</th><th>' + e(t('hist_sm_runs'))
        + '</th><th>' + e(t('hist_c_time')) + '</th><th>'
        + e(t('hist_cut_short')) + '</th><th>' + e(t('hist_idle_short'))
        + '</th><th>' + e(t('hist_c_pieces')) + '</th><th>'
        + e(t('hist_c_len')) + '</th>' + (util ? '<th>'
          + e(t('hist_sm_util')) + '</th>' : '') + '</tr>'
        + this.rows.map((r) => '<tr><td>' + e(r.period) + '</td><td>' + r.runs
          + '</td><td>' + fmtDur(r.duration_s) + '</td><td>'
          + fmtDur(r.cut_s) + '</td><td>' + fmtDur(Math.max(0,
            (r.duration_s || 0) - (r.cut_s || 0))) + '</td><td>'
          + (r.pieces || 0) + '</td><td>' + fmtNum((r.cut_len_mm || 0) / 1000,
            2) + ' m</td>' + (util ? '<td>' + (r.utilization === null ? '–'
            : '<div class="hist-bar"><i style="width:'
              + Math.min(100, Math.round(r.utilization * 100)) + '%"></i></div>'
              + Math.round(r.utilization * 100) + ' %') + '</td>' : '')
          + '</tr>').join('') + '</table></div>'
        + (util ? '<p class="muted">' + e(t('hist_util_note').replace('{h}',
          this.shift || 8)) + '</p>' : '');
    }
    return this.filterBar() + '<div class="seg">' + by + '</div>' + table;
  }

  r_cons() {
    const e = this.ctx.esc;
    if (!this.cons) {
      this.loadCons();
      return '<p class="muted">' + e(t('hist_loading')) + '</p>';
    }
    const cards = this.cons.consumables.map((c) => {
      const pct = Math.min(100, Math.round(c.fraction * 100));
      const lim = (c.limit_pierces || c.limit_arc_min);
      return '<div class="hist-card hist-w-' + c.warn + '"><h3>'
        + e(t('hist_k_' + c.kind)) + '</h3><p class="muted">'
        + e(c.since ? t('hist_since').replace('{d}', fmtDate(c.since))
          .replace('{u}', c.replaced_by || '–') : t('hist_since_none'))
        + '</p><div class="hist-kv"><div><span class="muted">'
        + e(t('hist_c_pierces')) + '</span> <b>' + c.pierces
        + (c.limit_pierces ? ' / ' + c.limit_pierces : '') + '</b></div>'
        + '<div><span class="muted">' + e(t('hist_d_arc')) + '</span> <b>'
        + fmtDur(c.arc_s) + (c.limit_arc_min ? ' / ' + fmtDur(c.limit_arc_min
          * 60) : '') + '</b></div><div><span class="muted">'
        + e(t('hist_sm_runs')) + '</span> <b>' + c.runs + '</b></div></div>'
        + (lim ? '<div class="hist-bar"><i style="width:' + pct + '%"></i>'
          + '</div><p class="hist-w-text">' + e(t('hist_w_' + c.warn))
          + '</p>' : '<p class="muted">' + e(t('hist_no_limit')) + '</p>')
        + '<button class="b-accent" data-h="replace" data-kind="' + c.kind
        + '">' + e(t('hist_replaced_btn')) + '</button></div>';
    }).join('');
    const ev = (this.cons.events || []).map((x) => '<li>' + e(fmtDate(x.ts))
      + ' · <b>' + e(t('hist_k_' + x.kind)) + '</b> · ' + e(x.operator || '–')
      + (x.note ? ' · ' + e(x.note) : '') + '</li>').join('');
    return '<div class="hist-cards">' + cards + '</div>'
      + '<label class="cam-f"><span>' + e(t('hist_cnote')) + '</span>'
      + '<input data-hf="cnote" maxlength="200"></label>'
      + '<div class="seg"><button class="b-dim" data-h="replace" '
      + 'data-kind="both">' + e(t('hist_replaced_both')) + '</button></div>'
      + '<h3>' + e(t('hist_events')) + '</h3>'
      + (ev ? '<ul class="hist-events">' + ev + '</ul>'
        : '<p class="muted">' + e(t('hist_no_events')) + '</p>');
  }

  numBtn(key, label, unit) {
    const s = this.status.settings;
    const can = this.ctx.can('settings');
    const e = this.ctx.esc;
    return '<button class="cam-num" data-h="num" data-key="' + key
      + '" data-label="' + label + '" data-val="' + s[key] + '"'
      + (can ? '' : ' disabled') + '><span>' + e(t(label)) + '</span><b>'
      + e(s[key] || t('hist_off')) + '</b><i>' + e(unit || '') + '</i></button>';
  }

  r_set() {
    const e = this.ctx.esc;
    if (!this.status) return '<p class="muted">' + e(t('hist_loading')) + '</p>';
    const s = this.status.settings;
    const can = this.ctx.can('settings');
    return '<h3>' + e(t('hist_set_h')) + '</h3>'
      + (can ? '' : '<p class="muted">' + e(t('hist_admin_only')) + '</p>')
      + '<div class="seg"><button data-h="toggle" data-key="ask_job"'
      + (s.ask_job ? ' class="sel"' : '') + (can ? '' : ' disabled') + '>'
      + e(t('hist_ask_setting')) + ': ' + e(s.ask_job ? t('hist_on')
        : t('hist_off')) + '</button></div>'
      + '<div class="cam-nums">' + this.numBtn('shift_hours', 'hist_shift',
        'h') + '</div><h3>' + e(t('hist_limits_h')) + '</h3>'
      + '<div class="cam-nums">'
      + this.numBtn('electrode_pierces', 'hist_lim_el_p', '')
      + this.numBtn('electrode_arc_min', 'hist_lim_el_a', 'min')
      + this.numBtn('nozzle_pierces', 'hist_lim_nz_p', '')
      + this.numBtn('nozzle_arc_min', 'hist_lim_nz_a', 'min') + '</div>'
      + '<p class="muted">' + e(t('hist_limits_note')) + '</p>';
  }
}
