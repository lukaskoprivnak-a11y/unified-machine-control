// Before a plasma program starts or goes on: is a material chosen, and (on a
// simulated machine) is there a sheet under the head
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';

// The simulated sheet of the switch on the Probe card and of the offer here
export const SIM_SHEET_ON = 'SIM_SHEET Z=20 WARP=3 SHAPE=bowl';

// What the torch would cut with: [[label, value]]. len(mm) and speed(mm/min)
// format a value in the units of the user
export function cutValues(tl, len, speed) {
  const v = (x, f) => (x === null || x === undefined ? '–' : f(x));
  return [
    [t('sc_pierce_h'), v(tl.pierce_height, len)],
    [t('sc_pierce_t'), v(tl.pierce_delay, (x) => Number(x).toFixed(2)
      + ' s')],
    [t('sc_cut_h'), v(tl.cut_height, len)],
    [t('sc_feed'), tl.cut_feed ? speed(tl.cut_feed) : t('sc_from_prog')],
    [t('sc_amps'), tl.amps ? Number(tl.amps) + ' A' : '–'],
  ];
}

// A torch of the core without a material
export function noMaterial(type, tl) {
  return type === 'plasma' && !!tl && tl.pierce_delay !== undefined
    && !tl.material;
}

// The simulated head would look for a sheet that is not there
export function sheetMissing(status, tl) {
  const sim = status.sim_io;
  return !!sim && sim.sheet === null && !!tl && !!tl.touch;
}

export class StartCheck {
  // ctx: api, esc, type(), len(mm), speed(mm/min), materials() - names,
  //      applyMaterial(name) -> bool, toast(text)
  constructor(ctx) {
    this.ctx = ctx;
    this.confirmed = '';         // values confirmed for the running program
  }

  tool() {
    const api = this.ctx.api;
    const name = api.toolName();
    return name ? api.status[name] || {} : null;
  }

  key(tl) {
    return JSON.stringify([tl.pierce_height, tl.pierce_delay, tl.cut_height,
      tl.cut_feed, tl.amps]);
  }

  // Before START: true = go on
  async start(pierces) {
    this.confirmed = '';
    const tl = this.tool();
    const nz = this.ctx.nozzleProblem ? this.ctx.nozzleProblem() : '';
    if (nz) { await this.askNozzle(nz); return false; }
    const pl = this.ctx.plateProblem ? this.ctx.plateProblem() : '';
    if (pl) { await this.askPlate(pl); return false; }
    if (pierces !== 0 && noMaterial(this.ctx.type(), tl)
        && !await this.askMaterial(true)) return false;
    if (pierces !== 0 && sheetMissing(this.ctx.api.status, this.tool())) {
      return this.askSheet();
    }
    return true;
  }

  // Before the resume of a held program: asked once for the same values
  async resume() {
    const tl = this.tool();
    if (!noMaterial(this.ctx.type(), tl)
        || this.confirmed === this.key(tl)) return true;
    return this.askMaterial(false);
  }

  askMaterial(choose) {
    const c = this.ctx;
    const e = c.esc;
    const tl = this.tool();
    const names = choose ? c.materials() : [];
    const rows = cutValues(tl, c.len, c.speed).map(([k, v]) =>
      '<div class="sc-row"><span class="muted">' + e(k) + '</span><b>'
      + e(v) + '</b></div>').join('');
    return this.ask('<h3>' + e(t('sc_none')) + '</h3><p>'
      + e(t(names.length ? 'sc_none_pick' : 'sc_none_vals')) + '</p>'
      + (names.length ? '<div class="row"><select class="grow" '
        + 'aria-label="' + e(t('sc_pick')) + '"><option value="">'
        + e(t('sc_pick')) + '</option>' + names.map((n) => '<option>' + e(n)
        + '</option>').join('') + '</select></div>' : '')
      + '<div class="sc-vals"><div class="panel-title">' + e(t('sc_vals'))
      + '</div>' + rows + '</div>'
      + '<div class="row"><button class="grow" data-a="no">'
      + e(t('cancel')) + '</button><button class="grow" data-a="vals">'
      + e(t('sc_with_vals')) + '</button>' + (names.length
        ? '<button class="grow b-accent" data-a="use" disabled>'
        + e(t('sc_use')) + '</button>' : '') + '</div>',
    async (a, box) => {
      if (a === 'vals') { this.confirmed = this.key(tl); return true; }
      if (a !== 'use') return false;
      const name = box.querySelector('select').value;
      if (await c.applyMaterial(name)) return true;
      c.toast(t('sc_failed'));
      return false;
    });
  }

  // the mounted assembly has no values for the job: START is blocked
  async askNozzle(text) {
    const e = this.ctx.esc;
    const fix = await this.ask('<h3>' + e(t('nz_h')) + '</h3><p>' + e(text)
      + '</p><div class="row"><button class="grow" data-a="no">'
      + e(t('cancel')) + '</button><button class="grow b-accent" '
      + 'data-a="fix">' + e(t('nz_fix')) + '</button></div>',
    async (a) => a === 'fix');
    if (fix && this.ctx.openNozzle) this.ctx.openNozzle();
  }

  // the plate is not on the stops and its corner and turn are not known
  async askPlate(text) {
    const e = this.ctx.esc;
    const fix = await this.ask('<h3>' + e(t('pl_h')) + '</h3><p>' + e(text)
      + '</p><div class="row"><button class="grow" data-a="no">'
      + e(t('cancel')) + '</button><button class="grow b-accent" '
      + 'data-a="fix">' + e(t('pl_fix')) + '</button></div>',
    async (a) => a === 'fix');
    if (fix && this.ctx.openPlate) this.ctx.openPlate();
  }

  askSheet() {
    const c = this.ctx;
    const e = c.esc;
    return this.ask('<h3>' + e(t('sc_sheet')) + '</h3><p>'
      + e(t('sc_sheet_h')) + '</p><div class="row"><button class="grow" '
      + 'data-a="no">' + e(t('cancel')) + '</button><button class="grow" '
      + 'data-a="vals">' + e(t('sc_sheet_no')) + '</button><button '
      + 'class="grow b-accent" data-a="on">' + e(t('sc_sheet_on'))
      + '</button></div>',
    async (a) => {
      if (a === 'on') {
        try { await c.api.gcode(SIM_SHEET_ON); } catch (err) { return false; }
      }
      return a !== 'no';
    });
  }

  ask(html, done) {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'modal-back start-check';
      box.innerHTML = '<div class="modal" role="dialog" aria-modal="true" '
        + 'tabindex="-1">' + html + '</div>';
      const sel = box.querySelector('select');
      if (sel) {
        sel.onchange = () => {
          box.querySelector('[data-a=use]').disabled = !sel.value;
        };
      }
      box.addEventListener('click', async (ev) => {
        const b = ev.target.closest('[data-a]');
        if (!b && ev.target !== box) return;
        if (b) b.disabled = true;
        const ok = await done(b ? b.dataset.a : 'no', box);
        box.remove();
        resolve(ok);
      });
      document.body.appendChild(box);
      // no button has the focus: Enter must not start the machine
      box.querySelector('.modal').focus();
    });
  }
}
