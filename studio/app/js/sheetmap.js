// Unimo Studio: sheet map panel (Probing tab, plasma / laser)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Front end of [cnc_sheet_map] in the core: the number of points and the
// area (typed in, or the loaded program plus a margin), measuring with
// the floating head, a colour map of the warp with its range and a
// warning above an adjustable limit, on / off, a new sheet (delete) and
// named maps. The compensation itself runs in the core.
import { t } from './i18n.js';
import { SIM_SHEET_ON } from './start-check.js';
import * as settings from './settings.js';

const $ = (id) => document.getElementById(id);
// key, title, unit (mm values follow the unit setting)
const FIELDS = {
  nx: ['sm_nx', ''], ny: ['sm_ny', ''], margin: ['sm_margin', 'mm'],
  x0: ['sm_x0', 'mm'], y0: ['sm_y0', 'mm'], x1: ['sm_x1', 'mm'],
  y1: ['sm_y1', 'mm'], limit: ['sm_limit', 'mm']};

function mix(a, b, f) {
  const p = (h, i) => parseInt(h.substr(1 + 2 * i, 2), 16);
  const c = [0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i))
    * f).toString(16).padStart(2, '0'));
  return '#' + c.join('');
}

// Diverging colour: low (blue) - flat (grey) - high (red)
export function devColor(d, scale) {
  const f = Math.max(-1, Math.min(1, d / (scale || 1)));
  return f < 0 ? mix('#6B7480', '#2F7BEA', -f) : mix('#6B7480', '#E5483B', f);
}

export class SheetMap {
  // ctx: api, esc, setHtml, fmtLen, toUnits, ready(), jobRunning(),
  //      openKeypad(opts), toast, confirmBox, unitName, program(), can()
  constructor(ctx) {
    this.ctx = ctx;
    this.busy = false;
    $('sheet-map').addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      if (d.smf) { ev.stopPropagation(); this.edit(d.smf, b); }
      else if (d.smarea) settings.set('sm_area', d.smarea);
      else if (d.sma) this.action(d.sma, d.name);
      this.render();
    });
    $('sm-save').onclick = () => this.save();
    $('probe-sim-sheet').onclick = () => {
      const on = !!(this.ctx.api.status.sim_io || {}).sheet;
      this.ctx.api.gcode(on ? 'SIM_SHEET OFF=1'
        : SIM_SHEET_ON);
    };
  }

  st() { return this.ctx.api.status.cnc_sheet_map || null; }

  v(key) { return Number(settings.get('sm_' + key)); }

  available() {
    const api = this.ctx.api;
    const type = (api.status.machine || {}).type;
    return (type === 'plasma' || type === 'laser')
      && api.objects.includes('cnc_sheet_map');
  }

  edit(key, anchor) {
    const c = this.ctx;
    const [label, unit] = FIELDS[key];
    const isLen = unit === 'mm';
    c.openKeypad({
      label: t(label), anchor, title: t('set_value'), hint: '',
      start: isLen ? c.fmtLen(this.v(key)) : String(this.v(key)),
      units: isLen,
      onOk: (v) => {
        if (key === 'nx' || key === 'ny') {
          v = Math.round(v);
          if (v < 2 || v > 30) { c.toast(t('sm_count_range')); return; }
        } else if ((key === 'limit' || key === 'margin') && v < 0) {
          return;
        }
        settings.set('sm_' + key, Number(v.toFixed(3)));
        if (key === 'limit' && v > 0) {
          c.api.gcode('SHEET_MAP_LIMIT VALUE=' + v.toFixed(3), true)
            .catch(() => {});
        }
        this.render();
      },
    });
  }

  // Area in work coordinates: typed in, or the program plus a margin
  area() {
    if (settings.get('sm_area') === 'manual') {
      return [this.v('x0'), this.v('y0'), this.v('x1'), this.v('y1')];
    }
    const prog = this.ctx.program();
    if (!prog || !prog.parts || !prog.parts.length) return null;
    // Cut contours only (not the rapids to the origin), plus the margin,
    // inside the travel of the machine
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const pt of prog.parts) {
      b[0] = Math.min(b[0], pt.minX);
      b[1] = Math.min(b[1], pt.minY);
      b[2] = Math.max(b[2], pt.maxX);
      b[3] = Math.max(b[3], pt.maxY);
    }
    const m = this.v('margin');
    const a = [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
    const cfg = this.ctx.api.settings || {};
    const pos = this.ctx.positions();
    ['x', 'y'].forEach((ax, i) => {
      const sc = cfg['stepper_' + ax] || {};
      const off = pos[i].mach - pos[i].work;
      if (sc.position_min !== undefined) {
        a[i] = Math.max(a[i], sc.position_min - off);
      }
      if (sc.position_max !== undefined) {
        a[i + 2] = Math.min(a[i + 2], sc.position_max - off);
      }
    });
    return a;
  }

  async action(act, name) {
    const c = this.ctx;
    const api = c.api;
    if (!c.can('probe')) { c.toast(t('no_right')); return; }
    if (act === 'measure') {
      if (c.jobRunning()) { c.toast(t('busy_job')); return; }
      if (!c.probeAllowed()) return;
      const a = this.area();
      if (!a) { c.toast(t('sm_no_prog')); return; }
      const nx = this.v('nx');
      const ny = this.v('ny');
      const q = t('sm_confirm').replace('{n}', nx * ny)
        .replace('{nx}', nx).replace('{ny}', ny)
        .replace('{a}', 'X' + c.fmtLen(a[0]) + '…' + c.fmtLen(a[2])
                 + ' Y' + c.fmtLen(a[1]) + '…' + c.fmtLen(a[3]));
      if (!await c.confirmBox(q)) return;
      const f = (v) => Number(v.toFixed(3));
      this.busy = true;
      this.render();
      try {
        await api.gcode('SHEET_MAP_LIMIT VALUE=' + f(this.v('limit')), true);
        await api.gcode('SHEET_MAP_MEASURE X0=' + f(a[0]) + ' Y0=' + f(a[1])
          + ' X1=' + f(a[2]) + ' Y1=' + f(a[3]) + ' NX=' + nx + ' NY=' + ny);
      } catch (e) { /* the error stays on the screen until closed */ }
      this.busy = false;
    } else if (act === 'on') {
      await api.gcode('SHEET_MAP_ON').catch((e) => c.toast(e.message));
    } else if (act === 'off') {
      await api.gcode('SHEET_MAP_OFF').catch((e) => c.toast(e.message));
    } else if (act === 'clear') {
      if (!await c.confirmBox(t('sm_clear_q'))) return;
      await api.gcode('SHEET_MAP_CLEAR').catch((e) => c.toast(e.message));
    } else if (act === 'load') {
      await api.gcode('SHEET_MAP_LOAD NAME="' + name + '"')
        .catch((e) => c.toast(e.message));
    } else if (act === 'delete') {
      if (!await c.confirmBox(t('sm_delete_q').replace('{n}', name))) return;
      await api.gcode('SHEET_MAP_DELETE NAME="' + name + '"')
        .catch((e) => c.toast(e.message));
    }
    this.render();
  }

  async save() {
    const c = this.ctx;
    if (!c.can('probe')) { c.toast(t('no_right')); return; }
    const name = $('sm-name').value.trim();
    if (!/^[\w .-]{1,40}$/u.test(name) || name.startsWith('.')) {
      c.toast(t('sm_bad_name'));
      return;
    }
    try {
      await c.api.gcode('SHEET_MAP_SAVE NAME="' + name + '"');
      $('sm-name').value = '';
      c.toast(t('saved') + ': ' + name);
    } catch (e) { c.toast(e.message); }
  }

  fieldBtn(key) {
    const c = this.ctx;
    const [label, unit] = FIELDS[key];
    const val = unit === 'mm' ? c.fmtLen(this.v(key)) : String(this.v(key));
    return '<button class="param" data-smf="' + key + '"><small>'
      + c.esc(t(label)) + '</small><b>' + val + '</b><small>'
      + (unit === 'mm' && c.unitName() === 'in' ? 'in' : unit)
      + '</small></button>';
  }

  render() {
    const c = this.ctx;
    const box = $('sheet-map');
    box.hidden = !this.available();
    if (box.hidden) return;
    const st = this.st() || {};
    const map = st.map;
    const manual = settings.get('sm_area') === 'manual';
    const measuring = st.measuring || null;
    const can = c.ready() && !this.busy && !measuring && c.can('probe');
    c.setHtml($('sm-params'),
      this.fieldBtn('nx') + this.fieldBtn('ny')
      + (manual ? this.fieldBtn('x0') + this.fieldBtn('y0')
        + this.fieldBtn('x1') + this.fieldBtn('y1')
        : this.fieldBtn('margin'))
      + this.fieldBtn('limit'));
    const a = this.area();
    c.setHtml($('sm-area'), '<div class="seg">'
      + '<button data-smarea="prog" class="' + (manual ? '' : 'sel') + '">'
      + c.esc(t('sm_area_prog')) + '</button><button data-smarea="manual"'
      + ' class="' + (manual ? 'sel' : '') + '">' + c.esc(t('sm_area_manual'))
      + '</button></div><span class="muted">' + c.esc(a
        ? t('sm_area_is').replace('{a}', 'X ' + c.fmtLen(a[0]) + ' … '
          + c.fmtLen(a[2]) + ', Y ' + c.fmtLen(a[1]) + ' … '
          + c.fmtLen(a[3]))
        : t('sm_no_prog')) + '</span>');
    c.setHtml($('sm-actions'),
      '<button class="b-accent" data-sma="measure"'
      + (can ? '' : ' disabled') + '>' + c.esc(t('sm_measure'))
      + '</button>'
      + (map ? (st.active
        ? '<button data-sma="off">' + c.esc(t('sm_off')) + '</button>'
        : '<button class="b-green" data-sma="on">' + c.esc(t('sm_on'))
          + '</button>')
        + '<button class="b-dim" data-sma="clear">'
        + c.esc(t('sm_clear')) + '</button>' : ''));
    $('sm-progress').hidden = !measuring;
    if (measuring) {
      $('sm-progress').innerHTML = '<div class="row-between"><span>'
        + c.esc(t('sm_measuring').replace('{i}', measuring[0] + 1 >
          measuring[1] ? measuring[1] : measuring[0] + 1)
          .replace('{n}', measuring[1])) + '</span><span>'
        + Math.round(100 * measuring[0] / measuring[1]) + ' %</span></div>'
        + '<div class="bar"><i style="width:' + (100 * measuring[0]
          / measuring[1]) + '%"></i></div>';
    }
    c.setHtml($('sm-result'), map ? this.renderMap(st) : '<p class="muted">'
      + c.esc(t('sm_none')) + '</p>');
    $('sm-save-row').hidden = !map;
    const saved = st.saved || [];
    c.setHtml($('sm-saved'), saved.length ? '<div class="panel-title">'
      + c.esc(t('sm_saved')) + '</div>' + saved.map((n) => '<div '
      + 'class="row sm-saved-row"><b class="grow">' + c.esc(n) + '</b>'
      + '<button data-sma="load" data-name="' + c.esc(n) + '">'
      + c.esc(t('sm_load')) + '</button><button class="b-dim" data-sma='
      + '"delete" data-name="' + c.esc(n) + '">' + c.esc(t('file_delete'))
      + '</button></div>').join('') : '');
    const simOn = !!(c.api.status.sim_io || {}).sheet;
    $('probe-sim-sheet').hidden = !c.api.status.sim_io;
    $('probe-sim-sheet').setAttribute('aria-checked', String(simOn));
    $('probe-sim-sheet').querySelector('.toggle').classList
      .toggle('on', simOn);
  }

  renderMap(st) {
    const c = this.ctx;
    const map = st.map;
    const [nx, ny] = map.count;
    const dev = map.deviation;
    let scale = 0.05;
    dev.forEach((r) => r.forEach((d) => { scale = Math.max(scale,
                                                           Math.abs(d)); }));
    const cw = Math.max(34, Math.min(90, Math.floor(560 / nx)));
    const ch = Math.max(30, Math.min(60, Math.floor(300 / ny)));
    const w = nx * cw;
    const h = ny * ch;
    let cells = '';
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const d = dev[j][i];
        // Y grows upwards like on the machine
        const x = i * cw;
        const y = (ny - 1 - j) * ch;
        cells += '<rect x="' + x + '" y="' + y + '" width="' + (cw - 2)
          + '" height="' + (ch - 2) + '" rx="4" fill="' + devColor(d, scale)
          + '"/>';
        if (cw >= 44) {
          cells += '<text x="' + (x + cw / 2 - 1) + '" y="' + (y + ch / 2 + 4)
            + '" text-anchor="middle">' + (d >= 0 ? '+' : '−')
            + Math.abs(c.toUnits(d)).toFixed(2) + '</text>';
        }
      }
    }
    const warn = st.warn;
    const range = c.toUnits(map.range).toFixed(2);
    const unit = c.unitName() === 'in' ? 'in' : 'mm';
    return (warn ? '<div class="sm-warn">' + c.esc(t('sm_warn')
      .replace('{r}', range + ' ' + unit)
      .replace('{l}', c.toUnits(st.warn_limit).toFixed(2) + ' ' + unit))
      + '</div>' : '')
      + '<div class="sm-map"><svg viewBox="0 0 ' + w + ' ' + h + '" width="'
      + w + '" height="' + h + '" role="img" aria-label="'
      + c.esc(t('sm_title')) + '">' + cells + '</svg>'
      + '<div class="sm-legend"><span><i style="background:'
      + devColor(-1, 1) + '"></i>' + c.esc(t('sm_low')) + '</span><span><i '
      + 'style="background:' + devColor(1, 1) + '"></i>' + c.esc(t('sm_high'))
      + '</span><span class="muted">± ' + c.toUnits(scale).toFixed(2) + ' '
      + unit + '</span></div></div>'
      + '<div class="tiles sm-tiles">'
      + tile(c, 'sm_range', range + ' ' + unit, warn ? 'bad' : 'ok')
      + tile(c, 'sm_state', t(st.active ? 'sm_active' : 'sm_inactive'),
             st.active ? 'ok' : '')
      + tile(c, 'sm_points', nx + ' × ' + ny + (map.name ? ' · ' + map.name
        : ''))
      + tile(c, 'sm_ref', st.reference ? 'X' + c.fmtLen(st.reference[0])
        + ' Y' + c.fmtLen(st.reference[1]) + (st.reference_auto
        ? ' (' + t('sm_ref_auto') + ')' : '') : t('sm_ref_none'))
      + '</div>';
  }
}

function tile(c, key, value, cls) {
  return '<div class="tile"><div class="k">' + c.esc(t(key))
    + '</div><div class="v ' + (cls || '') + '">' + c.esc(value)
    + '</div></div>';
}
