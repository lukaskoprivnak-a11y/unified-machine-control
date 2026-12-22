// Unimo Studio: Probing tab (G38.2 cycles)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Cycles are built from existing commands: G38.2 relative to the current
// position (G91, back to G90 after it), then G10 L20 to set the work zero
// and a G0 retract. A probe is not a
// safety function: limits and E-stop stay in hardware.
import { t, loc } from './i18n.js';
import * as settings from './settings.js';

const $ = (id) => document.getElementById(id);
const PARAMS = [
  ['thickness', 'pp_thickness', 'mm'], ['diameter', 'pp_diameter', 'mm'],
  ['distance', 'pp_distance', 'mm'], ['feed', 'pp_feed', 'mm/min'],
  ['retract', 'pp_retract', 'mm']];
// id, title key, help key, axis, direction (towards the edge)
const CYCLES = [
  ['touch', 'pc_touch', 'pc_touch_h'],
  ['plate', 'pc_plate', 'pc_plate_h', 'Z', -1],
  ['xm', 'pc_edge', 'pc_edge_h', 'X', -1],
  ['xp', 'pc_edge', 'pc_edge_h', 'X', 1],
  ['ym', 'pc_edge', 'pc_edge_h', 'Y', -1],
  ['yp', 'pc_edge', 'pc_edge_h', 'Y', 1]];

export class Probe {
  // ctx: api, esc, setHtml, error(text), needLogin, positions(), fmtLen, ready(), jobRunning(),
  //      openKeypad(opts), toast, unitName
  constructor(ctx) {
    this.ctx = ctx;
    this.busy = false;
    $('probe-cycles').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-cycle]');
      if (b && b.dataset.cycle === 'map') {
        $('sheet-map').scrollIntoView({ behavior: 'smooth' });
      } else if (b) {
        this.run(b.dataset.cycle);
      }
    });
    $('probe-why').addEventListener('click', (ev) => {
      if (ev.target.closest('[data-probe-verify]')) this.verify();
    });
    $('probe-params').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-param]');
      if (!b) return;
      ev.stopPropagation();
      this.editParam(b.dataset.param, b);
    });
    $('probe-sim-auto').onclick = () =>
      settings.set('sim_probe', !settings.get('sim_probe'));
  }

  // Why no probe move may start ('' = it may). The core refuses the same;
  // a bridge without the input check (FluidNC) does not report it
  blocked() {
    const api = this.ctx.api;
    if (!api.objects.includes('cnc_probe')) return t('pr_no_probe');
    const st = api.status.cnc_probe || {};
    return st.input_verified === false ? t('pr_unverified') : '';
  }

  // Before a probe move from any tab: explains and opens this tab
  allowed() {
    const why = this.blocked();
    if (why) this.ctx.error(why);
    return !why;
  }

  // Input check by hand, nothing moves: open, pressed, open again
  async verify() {
    const c = this.ctx;
    if (!c.ready() || !await c.needLogin()) return;
    if (c.jobRunning()) { c.toast(t('busy_job')); return; }
    const sim = this.simPin();
    const box = document.createElement('div');
    box.className = 'modal-back';
    box.innerHTML = '<div class="modal" role="dialog" aria-modal="true"><h3>'
      + c.esc(t('pv_title')) + '</h3><p>' + c.esc(t('pv_note')) + '</p>'
      + '<p id="pv-step" class="acc-warn"></p><p id="pv-state"></p>'
      + '<div class="col">' + (sim ? '<button data-a="sim">'
        + c.esc(t('pv_sim')) + '</button>' : '')
      + '<button data-a="close">' + c.esc(t('cancel')) + '</button></div>'
      + '</div>';
    document.body.appendChild(box);
    let open = true;
    box.addEventListener('click', (ev) => {
      const a = ev.target.dataset ? ev.target.dataset.a : '';
      if (a === 'close') open = false;
      if (a !== 'sim') return;
      const set = (v) => c.api.gcode('SIM_INPUT PIN=' + sim + ' VALUE=' + v,
                                     true).catch(() => {});
      set(1);
      setTimeout(() => set(0), 1200);
    });
    let restart = 1;
    let done = false;
    while (open && !done && c.api.connected) {
      let r;
      try {
        r = await c.api.call('printer.cnc.probe_check', { restart });
      } catch (e) {
        c.error(loc(e.message));
        break;
      }
      restart = 0;
      done = r.step === 3;
      box.querySelector('#pv-step').textContent = t('pv_step' + r.step);
      box.querySelector('#pv-state').textContent = t('pv_now') + ' '
        + t(r.contact ? 'pr_contact' : 'pr_none');
      if (!done) await new Promise((ok) => setTimeout(ok, 250));
    }
    box.remove();
    if (done) c.toast(t('pv_step3'));
    this.render();
  }

  p(name) {
    return Number(settings.get('probe_' + name));
  }

  editParam(name, anchor) {
    const def = PARAMS.find((x) => x[0] === name);
    const isFeed = name === 'feed';
    this.ctx.openKeypad({
      label: t(def[1]), anchor, title: t('set_value'), hint: def[2],
      start: isFeed ? String(this.p(name)) : this.ctx.fmtLen(this.p(name)),
      units: !isFeed,
      onOk: (v) => {
        if (v < 0 || (isFeed && v <= 0)) return;
        settings.set('probe_' + name, Number(v.toFixed(4)));
      },
    });
  }

  cycleScript(id) {
    const c = CYCLES.find((x) => x[0] === id);
    if (id === 'touch') return 'TOUCH_OFF';
    const ax = c[3];
    const dir = c[4];
    const f = (v) => Number(v.toFixed(4));
    // Relative probe move: right even if a previous move is still queued
    const dist = f(dir * this.p('distance'));
    const feed = 'F' + f(this.p('feed'));
    if (ax === 'Z') {
      const thk = this.p('thickness');
      return ['G91', 'G38.2 Z' + dist + ' ' + feed, 'G90',
              'G10 L20 P0 Z' + f(thk),
              'G0 Z' + f(thk + this.p('retract'))].join('\n');
    }
    // Edge: the tip centre stops one radius before the edge
    const r = this.p('diameter') / 2;
    return ['G91', 'G38.2 ' + ax + dist + ' ' + feed, 'G90',
            'G10 L20 P0 ' + ax + f(-dir * r),
            'G0 ' + ax + f(-dir * (r + this.p('retract')))].join('\n');
  }

  async run(id) {
    const c = this.ctx;
    if (this.busy || !c.ready() || !c.can('probe')) return;
    if (c.jobRunning()) { c.toast(t('busy_job')); return; }
    if (!this.allowed()) return;
    this.busy = true;
    this.render();
    // A virtual sheet (SIM_SHEET) closes the contact by itself
    const sim = (c.api.status.sim_io || {}).sheet ? null : this.simPin();
    let timer = null;
    if (sim && settings.get('sim_probe')) {
      // A contact left closed (interrupted cycle) would refuse G38.2
      await c.api.gcode('SIM_INPUT PIN=' + sim + ' VALUE=0', true)
        .catch(() => {});
      timer = setTimeout(() => c.api.gcode('SIM_INPUT PIN=' + sim
                                           + ' VALUE=1', true), 1000);
    }
    try {
      await c.api.gcode(this.cycleScript(id));
    } catch (e) { /* shown in the console and the result */ }
    clearTimeout(timer);
    if (sim && settings.get('sim_probe')) {
      await c.api.gcode('SIM_INPUT PIN=' + sim + ' VALUE=0', true)
        .catch(() => {});
    }
    this.busy = false;
    this.render();
  }

  simPin() {
    const st = this.ctx.api.status;
    if (!st.sim_io) return null;
    const pin = ((this.ctx.api.settings || {}).cnc_probe || {}).pin;
    return pin ? pin.replace(/^[\^~!]+/, '') : null;
  }

  render() {
    const c = this.ctx;
    const api = c.api;
    const hasTouch = !!(api.settings || {})['gcode_macro touch_off'];
    const hasProbe = api.objects.includes('cnc_probe');
    const why = c.ready() ? this.blocked() : '';
    const ok = c.ready() && hasProbe && !why && !this.busy
      && c.can('probe');
    // Only cycles that make sense for the machine type
    const type = (api.status.machine || {}).type || 'printer';
    let ids = [];
    const hasMap = api.objects.includes('cnc_sheet_map');
    if (type === 'plasma' || type === 'laser') {
      ids = ['touch', hasMap ? 'map' : 'level'];
    }
    else if (type === 'mill') ids = ['plate', 'xm', 'xp', 'ym', 'yp'];
    ids = ids.filter((id) => id !== 'touch' || hasTouch);
    const cards = ids.map((id) => {
      if (id === 'map') {
        return '<button class="cycle-card" data-cycle="map">' + icon('map')
          + '<span><b>' + c.esc(t('sm_title')) + '</b><small>'
          + c.esc(t('pc_map_h')) + '</small></span></button>';
      }
      if (id === 'level') {
        return '<button class="cycle-card" disabled>' + icon('touch')
          + '<span><b>' + c.esc(t('pc_level')) + '</b><small>'
          + c.esc(t('pc_level_h')) + '</small></span></button>';
      }
      const x = CYCLES.find((y) => y[0] === id);
      const dir = x[3] && x[3] !== 'Z' ? x[3] + (x[4] > 0 ? '+' : '−') : '';
      return '<button class="cycle-card" data-cycle="' + id + '"'
        + (ok ? '' : ' disabled') + '>' + icon(id) + '<span><b>'
        + c.esc(t(x[1])) + (dir ? ' ' + dir : '') + '</b><small>'
        + c.esc(t(x[2]).replace(/\{d\}/g, dir)
          .replace(/\{a\}/g, x[3] || ''))
        + '</small></span></button>';
    });
    $('probe-why').hidden = !why || !ids.length;
    c.setHtml($('probe-why'), why ? '<p>' + c.esc(why) + '</p>'
      + (hasProbe ? '<button class="b-accent" data-probe-verify="1">'
        + c.esc(t('pv_open')) + '</button>' : '') : '');
    c.setHtml($('probe-cycles'), cards.length ? cards.join('')
      : '<p class="muted">' + c.esc(t('probe_none')) + '</p>');
    $('probe-params').hidden = type !== 'mill';
    $('probe-params').previousElementSibling.hidden = type !== 'mill';
    c.setHtml($('probe-params'), PARAMS.map((x) => '<button class="param" '
      + 'data-param="' + x[0] + '"><small>' + c.esc(t(x[1]))
      + '</small><b>' + (x[0] === 'feed' ? this.p(x[0])
        : c.fmtLen(this.p(x[0]))) + '</b><small>'
      + (x[2] === 'mm' && c.unitName() === 'in' ? 'in' : x[2])
      + '</small></button>').join(''));
    const r = ((api.status.cnc_probe || {}).last_result) || {};
    const pr = (api.status.cnc_probe || {}).probe_count || 0;
    const w = r.work_position;
    c.setHtml($('probe-result'), tile(c, 'pr_code', r.code || '–')
      + tile(c, 'pr_result', r.code ? t(r.success ? 'pr_contact'
        : 'pr_none') : '–', r.code ? (r.success ? 'ok' : 'bad') : '')
      + tile(c, 'pr_work', w ? 'X' + c.fmtLen(w[0]) + ' Y' + c.fmtLen(w[1])
        + ' Z' + c.fmtLen(w[2]) : '–', '', true)
      + tile(c, 'pr_count', String(pr)));
    const sim = !!this.simPin();
    $('probe-sim').hidden = !sim;
    const on = !!settings.get('sim_probe');
    $('probe-sim-auto').setAttribute('aria-checked', String(on));
    $('probe-sim-auto').querySelector('.toggle').classList.toggle('on', on);
  }
}

function tile(c, key, value, cls, wide) {
  return '<div class="tile"' + (wide ? ' style="grid-column: span 2"' : '')
    + '><div class="k">' + c.esc(t(key)) + '</div><div class="v '
    + (cls || '') + '">' + c.esc(value) + '</div></div>';
}

// Small pictograms of the cycles (probe tip and the surface it finds)
function icon(id) {
  const tip = (x, y) => '<circle cx="' + x + '" cy="' + y + '" r="5" '
    + 'fill="currentColor"/>';
  const arrow = (x1, y1, x2, y2) => '<path d="M' + x1 + ' ' + y1 + 'L' + x2
    + ' ' + y2 + '" stroke="currentColor" stroke-width="2" '
    + 'stroke-dasharray="3 3"/>';
  let body;
  if (id === 'map') {
    body = '<path d="M4 34 Q16 26 24 32 T44 30" fill="none" '
      + 'stroke="var(--accent)" stroke-width="4"/>';
    for (let i = 0; i < 4; i++) {
      body += '<circle cx="' + (8 + 11 * i) + '" cy="14" r="3" '
        + 'fill="currentColor"/>' + arrow(8 + 11 * i, 18, 8 + 11 * i, 26);
    }
  } else if (id === 'touch' || id === 'plate') {
    body = '<rect x="6" y="34" width="36" height="6" fill="var(--accent)"/>'
      + (id === 'plate' ? '<rect x="16" y="28" width="16" height="6" '
         + 'fill="var(--orange)"/>' : '')
      + tip(24, 10) + arrow(24, 16, 24, id === 'plate' ? 27 : 33);
  } else {
    const v = id[0] === 'x';
    const plus = id[1] === 'p';
    const wall = plus ? 38 : 4;
    body = (v ? '<rect x="' + wall + '" y="6" width="6" height="36" '
      : '<rect x="6" y="' + wall + '" width="36" height="6" ')
      + 'fill="var(--accent)"/>'
      + tip(24, 24) + (v ? arrow(plus ? 30 : 18, 24, plus ? 37 : 11, 24)
        : arrow(24, plus ? 30 : 18, 24, plus ? 37 : 11));
    if (!v) body = '<g transform="scale(1,-1) translate(0,-48)">' + body
      + '</g>';
  }
  return '<svg class="cycle-icon" viewBox="0 0 48 48" aria-hidden="true">'
    + body + '</svg>';
}
