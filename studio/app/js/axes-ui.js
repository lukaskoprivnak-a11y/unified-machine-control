// Unimo Studio: the extra axes (rotary axis A and auxiliary axes)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Operation: only the axes that are set up (the [cnc_axis] objects of the
// core): the position, Zero and manual moves; for the rotary axis A also
// the turns by 0.1 / 1 / 10 / 90 degrees, turning to 0 / 90 / 180 / 270 and
// the levelling of a bar by touching its top wall in two places.
// Settings: the geometry of the rotary axis (kept by the core), measuring
// the axis by touch and the calibration of the gearbox (turn by an angle,
// enter what really happened, the corrected rotation distance is written to
// the config after a backup).
// Every rule (login, limits, the torch above the bar) is checked in the
// core; this module only shows what the core says and why it refused.
import { t, loc } from './i18n.js';

const STEPS_ROT = [-90, -10, -1, -0.1, 0.1, 1, 10, 90];
const STEPS_LIN = [-10, -1, -0.1, 0.1, 1, 10];
const TURNS = [0, 90, 180, 270];
const GEO_FIELDS = [['Y', 'axis_y', 'xa_g_y'], ['HEIGHT', 'axis_height',
  'xa_g_h'], ['TABLE_Z', 'table_z', 'xa_g_tz'], ['CLEARANCE', 'clearance',
  'xa_g_cl'], ['RADIUS', 'max_radius', 'xa_g_r'], ['CHUCK_LEN',
  'chuck_length', 'xa_g_cl2'], ['CHUCK_DIA', 'chuck_dia', 'xa_g_cd']];

const f3 = (v) => (v === undefined || v === null || isNaN(v) ? '–'
  : Number(v).toFixed(3));
const f1 = (v) => (v === undefined || v === null || isNaN(v) ? '–'
  : Number(v).toFixed(1));
const num = (v) => Number(String(v).replace(',', '.'));

// New rotation distance after a calibration turn: the axis turned
// `real` degrees when `asked` was commanded. Less than asked means the
// steps per degree are too few, so one motor turn must be a shorter
// distance (and the other way round).
export function calibratedRotation(oldRd, asked, real) {
  if (!(oldRd > 0) || !(asked > 0) || !(real > 0)) return null;
  return Math.round(oldRd * real / asked * 1e4) / 1e4;
}

// Replace rotation_distance in the section [manual_stepper <name>] of a
// config text; null when the section or the line is not there
export function patchRotationDistance(text, name, value) {
  const eol = /\r\n/.test(text) ? '\r' : '';
  const lines = String(text).split('\n');
  const head = '[manual_stepper ' + name + ']';
  const start = lines.findIndex((l) => l.replace('\r', '').trim() === head);
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && !/^\[[^\]]+\]/.test(lines[end])) end++;
  for (let i = start + 1; i < end; i++) {
    if (/^rotation_distance\s*[:=]/.test(lines[i])) {
      lines[i] = 'rotation_distance: ' + value + eol;
      return lines.join('\n');
    }
  }
  return null;
}

export class AxesUi {
  // ctx: api, esc, can(action), toast(text), confirmBox(text), cfg(),
  //      mainConfig(), coreService(), ready(), askLogin()
  constructor(ctx) {
    this.ctx = ctx;
    this.note = {};          // last answer or refusal of the core, per axis
    this.cal = { asked: 90, real: '' };
    this.busy = false;
  }

  axes() {
    const api = this.ctx.api;
    return (api.objects || []).filter((o) => o.startsWith('cnc_axis '))
      .map((o) => ({ key: o, name: o.slice(9), st: api.status[o] || {} }));
  }

  has() { return this.axes().length > 0; }

  // Sends a G-code line and keeps the answer (or the refusal of the core
  // with its reason) in the note of the axis
  async run(name, script) {
    this.busy = true;
    this.note[name] = '';
    try {
      await this.ctx.api.gcode(script);
      return true;
    } catch (e) {
      this.note[name] = loc(e.message);
      this.ctx.toast(loc(e.message));
      return false;
    } finally {
      this.busy = false;
      if (this.after) this.after();
    }
  }

  // ---- Operation ---------------------------------------------------------
  opHtml() {
    const e = this.ctx.esc;
    const list = this.axes();
    if (!list.length) return '';
    const off = !this.ctx.ready();
    let h = '<div class="panel-title">' + e(t('xa_title')) + '</div>';
    for (const { name, st } of list) {
      const rot = st.kind === 'rotary';
      const unit = rot ? '°' : ' mm';
      const dis = off || st.moving ? ' disabled' : '';
      h += '<div class="xa" data-xa-axis="' + e(name) + '"><div class="xa-top">'
        + '<b class="xa-name">' + e(st.label || name) + '</b>'
        + '<span class="xa-pos mono" data-xa-pos="' + e(name) + '">'
        + e(f3(st.position)) + e(unit) + '</span>'
        + '<span class="muted xa-state">' + e(this.stateText(st)) + '</span>'
        + '<button data-xa="zero" data-xa-move' + dis + '>' + e(t('xa_zero')
          + ' ' + (st.label || name)) + '</button>'
        + (st.can_home ? '<button data-xa="home" data-xa-move' + dis + '>'
          + e(t('xa_home')) + '</button>' : '') + '</div>'
        + '<div class="seg xa-jog" role="group" aria-label="'
        + e(t('xa_jog')) + '">' + (rot ? STEPS_ROT : STEPS_LIN).map((d) =>
          '<button data-xa="jog" data-xa-move data-d="' + d + '"' + dis + '>'
          + e((d > 0 ? '+' : '−') + String(Math.abs(d)).replace('.', ',')
            + (rot ? '°' : '')) + '</button>').join('') + '</div>';
      if (st.role === 'rotary_a') {
        h += '<div class="seg xa-to" role="group" aria-label="'
          + e(t('xa_to')) + '"><span class="muted">' + e(t('xa_to')) + '</span>'
          + TURNS.map((p) => '<button data-xa="goto" data-xa-move data-p="'
            + p + '"' + dis + '>' + p + '°</button>').join('') + '</div>'
          + this.guardHtml(st) + this.alignHtml(name, st, dis);
      }
      if (this.note[name]) {
        h += '<p class="xa-note cam-err" role="alert">'
          + e(this.note[name]) + '</p>';
      }
      h += '</div>';
    }
    return h;
  }

  stateText(st) {
    if (st.moving) return t('xa_moving');
    if (st.can_home && !st.homed) return t('xa_unhomed');
    if (!st.zeroed) return t('xa_unzeroed');
    return '';
  }

  // Why a turn would be refused: the torch must be above the bar
  guardHtml(st) {
    if (!st.guard) return '';
    const e = this.ctx.esc;
    const ok = st.torch_z !== null && st.torch_z !== undefined
      && st.torch_z + 1e-6 >= st.clear_z;
    return '<p class="xa-guard ' + (ok ? 'ok' : 'warn') + '" role="status">'
      + e(t(ok ? 'xa_guard_ok' : 'xa_guard_low').replace('%z%', f1(st.torch_z))
        .replace('%need%', f1(st.clear_z)).replace('%r%', f1(st.radius)))
      + '</p>';
  }

  alignHtml(name, st, dis) {
    const e = this.ctx.esc;
    const pts = st.align_points || {};
    const al = st.align;
    const pt = (k) => (pts[k] ? 'Y ' + f1(pts[k][0]) + ' · Z ' + f1(pts[k][1])
      : '–');
    return '<details class="xa-align"' + (this.alignOpen ? ' open' : '')
      + '><summary>' + e(t('xa_align')) + '</summary><p class="muted">'
      + e(t('xa_align_h')) + '</p><div class="seg">'
      + '<button data-xa="touch" data-xa-move data-mode="align1"' + dis + '>'
      + e(t('xa_touch1')) + '</button><button data-xa="touch" data-xa-move '
      + 'data-mode="align2"' + dis + '>' + e(t('xa_touch2')) + '</button>'
      + '<button data-xa="calc"' + (pts['1'] && pts['2'] ? dis : ' disabled')
      + '>' + e(t('xa_calc')) + '</button><button class="b-accent" '
      + 'data-xa="apply" data-xa-move' + (pts['1'] && pts['2'] ? dis
        : ' disabled') + '>' + e(t('xa_apply')) + '</button></div>'
      + '<p class="mono">1: ' + e(pt('1')) + '<br>2: ' + e(pt('2')) + '</p>'
      + (al ? '<p class="xa-res">' + e(t('xa_res').replace('%tilt%',
        f3(al.tilt)).replace('%fix%', f3(al.correction))
        + (al.applied ? ' ' + t('xa_applied') : '')) + '</p>' : '')
      + '</details>';
  }

  // The click on a button of the panel (Operation)
  async opClick(btn) {
    const name = btn.closest('[data-xa-axis]').dataset.xaAxis;
    const act = btn.dataset.xa;
    const A = ' AXIS=' + name;
    if (act === 'jog') {
      await this.run(name, 'CNC_AXIS_JOG' + A + ' DELTA=' + btn.dataset.d);
    } else if (act === 'goto') {
      await this.run(name, 'CNC_AXIS_GOTO' + A + ' POS=' + btn.dataset.p);
    } else if (act === 'zero') {
      await this.run(name, 'CNC_AXIS_ZERO' + A);
    } else if (act === 'home') {
      await this.run(name, 'CNC_AXIS_HOME' + A);
    } else if (act === 'touch') {
      this.alignOpen = true;
      await this.run(name, 'CNC_AXIS_TOUCH' + A + ' MODE=' + btn.dataset.mode);
    } else if (act === 'calc') {
      this.alignOpen = true;
      await this.run(name, 'CNC_AXIS_ALIGN' + A);
    } else if (act === 'apply') {
      this.alignOpen = true;
      if (!(await this.ctx.confirmBox(t('xa_apply_q')))) return;
      await this.run(name, 'CNC_AXIS_ALIGN' + A + ' APPLY=1');
    }
  }

  // ---- Settings -------------------------------------------------------------
  setHtml() {
    const e = this.ctx.esc;
    const list = this.axes();
    const admin = this.ctx.can('settings');
    let h = '<p class="muted">' + e(t('xa_set_h')) + '</p>'
      + '<div class="row"><button class="b-accent" data-act="axes-add" '
      + 'id="btn-axes-add"' + (admin ? '' : ' disabled') + '>'
      + e(t('xa_add')) + '</button><button data-act="wizard-open">'
      + e(t('su_open_btn')) + '</button></div>'
      + '<p class="muted">' + e(t('xa_add_h')) + '</p>';
    if (!list.length) return h + '<p>' + e(t('xa_none')) + '</p>';
    for (const { name, st } of list) {
      const rot = st.kind === 'rotary';
      h += '<div class="panel xa-set" data-xa-axis="' + e(name) + '">'
        + '<h3>' + e(st.label || name) + ' · ' + e(t(rot ? 'xa_k_rot'
          : 'xa_k_lin')) + '</h3><p class="mono muted">'
        + e(t('xa_info').replace('%v%', f1(st.max_speed)).replace('%a%',
          f1(st.accel)).replace('%b%', f3(st.backlash))
          + (st.min !== null && st.min !== undefined ? ' · ' + f1(st.min)
            + '…' + f1(st.max) + ' mm' : '')) + '</p>';
      if (st.guard) h += this.geoHtml(name, st, admin);
      if (rot) h += this.calHtml(name, st, admin);
      if (this.note[name]) {
        h += '<p class="cam-err" role="alert">' + e(this.note[name]) + '</p>';
      }
      h += '</div>';
    }
    return h;
  }

  geoHtml(name, st, admin) {
    const e = this.ctx.esc;
    const g = st.geometry || {};
    return '<h4>' + e(t('xa_geo')) + '</h4><p class="muted">' + e(t('xa_geo_h'))
      + '</p><div class="cam-grid">' + GEO_FIELDS.map(([, key, label]) =>
        '<label class="cam-f"><span>' + e(t(label)) + '</span><input '
        + 'data-xa-geo="' + key + '" inputmode="decimal" value="'
        + e(g[key] === undefined ? '' : String(g[key]).replace('.', ','))
        + '"' + (admin ? '' : ' disabled') + '></label>').join('')
      + '</div><div class="row"><button class="b-accent" data-xa="geo-save"'
      + (admin ? '' : ' disabled') + '>' + e(t('xa_geo_save')) + '</button>'
      + '<label class="cam-f"><span>' + e(t('xa_prof_h')) + '</span><input '
      + 'data-xa-ph inputmode="decimal" value="40"></label>'
      + '<button data-xa="measure" data-xa-move>' + e(t('xa_measure'))
      + '</button></div><p class="muted">' + e(t('xa_measure_h')) + '</p>';
  }

  calHtml(name, st, admin) {
    const e = this.ctx.esc;
    const cfg = (this.ctx.api.settings || {})['manual_stepper ' + name] || {};
    const rd = Number(cfg.rotation_distance);
    const next = calibratedRotation(rd, num(this.cal.asked),
      num(this.cal.real));
    return '<h4>' + e(t('xa_cal')) + '</h4><p class="muted">' + e(t('xa_cal_h'))
      + '</p><div class="row"><label class="cam-f"><span>' + e(t('xa_cal_ask'))
      + '</span><input data-xa-cal="asked" inputmode="decimal" value="'
      + e(String(this.cal.asked)) + '"></label><button data-xa="cal-turn" '
      + 'data-xa-move>' + e(t('xa_cal_turn')) + '</button></div><div '
      + 'class="row"><label class="cam-f"><span>' + e(t('xa_cal_real'))
      + '</span><input data-xa-cal="real" inputmode="decimal" value="'
      + e(String(this.cal.real)) + '"></label></div><p class="mono">'
      + e(t('xa_cal_now').replace('%rd%', rd > 0 ? String(rd) : '–')
        .replace('%gear%', rd > 0 ? f3(360 / rd) : '–'))
      + (next ? '<br>' + e(t('xa_cal_new').replace('%rd%', String(next))
        .replace('%gear%', f3(360 / next))) : '') + '</p><button '
      + 'class="b-accent" data-xa="cal-save"' + (next && admin ? '' : ' disabled')
      + '>' + e(t('xa_cal_save')) + '</button>';
  }

  async setClick(btn) {
    const host = btn.closest('[data-xa-axis]');
    const name = host.dataset.xaAxis;
    const act = btn.dataset.xa;
    const A = ' AXIS=' + name;
    if (act === 'geo-save') {
      let line = 'CNC_AXIS_GEOMETRY' + A;
      for (const [par, key] of GEO_FIELDS) {
        const el = host.querySelector('[data-xa-geo=' + key + ']');
        const v = el ? num(el.value) : NaN;
        if (!isNaN(v)) line += ' ' + par + '=' + v;
      }
      if (await this.run(name, line)) this.ctx.toast(t('xa_geo_saved'));
    } else if (act === 'measure') {
      const ph = num(host.querySelector('[data-xa-ph]').value);
      await this.run(name, 'CNC_AXIS_TOUCH' + A + ' MODE=axis PROFILE_H=' + ph);
    } else if (act === 'cal-turn') {
      this.readCal(host);
      await this.run(name, 'CNC_AXIS_JOG' + A + ' DELTA=' + num(
        this.cal.asked));
    } else if (act === 'cal-save') {
      this.readCal(host);
      await this.saveCal(name);
    }
  }

  readCal(host) {
    host.querySelectorAll('[data-xa-cal]').forEach((el) => {
      this.cal[el.dataset.xaCal] = el.value;
    });
  }

  // Writes the corrected rotation distance (after a backup) and offers to
  // restart the core: it reads the config only at its start
  async saveCal(name) {
    const c = this.ctx;
    const cfg = (c.api.settings || {})['manual_stepper ' + name] || {};
    const next = calibratedRotation(Number(cfg.rotation_distance),
      num(this.cal.asked), num(this.cal.real));
    if (!next) return;
    if (!(await c.confirmBox(t('xa_cal_q').replace('%rd%', String(next))))) {
      return;
    }
    try {
      const file = c.mainConfig();
      const ed = c.cfg();
      const text = await ed.read(file);
      const out = patchRotationDistance(text, name, next);
      if (out === null) throw new Error(t('xa_cal_nolines'));
      const backup = await ed.backup(file);
      await ed.upload(file, out);
      this.note[name] = '';
      c.toast(t('xa_cal_done') + ' ' + backup);
      if (await c.confirmBox(t('xa_cal_restart'))) {
        await c.api.call('machine.services.restart',
          { service: c.coreService() });
      }
    } catch (e) {
      this.note[name] = loc(e.message);
    }
    if (this.after) this.after();
  }
}
