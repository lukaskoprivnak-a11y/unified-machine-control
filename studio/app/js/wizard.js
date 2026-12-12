// Unimo Studio: setup wizard (Settings -> Machine -> Setup wizard)
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Steps: 1 find the board, 2 machine type, 3 questions about the
// machine, 4 review (changed config.yaml, diff, printer.cfg preview),
// 5 write and restart (only after an explicit confirmation), 6 check
// (live sensor state; axis direction test prepared, disabled until the
// motors are wired). Admin role only; the API server checks it again.
// The answers live in the board's config.yaml (one source of truth):
// the wizard reads it, changes only its own values and writes it back.
import { t } from './i18n.js';
import * as M from './setup-model.js';

const STEPS = ['board', 'type', 'machine', 'review', 'write', 'check'];
const $ = (id) => document.getElementById(id);

function fmt(v, d) {
  const n = Number(v);
  if (!isFinite(n)) return '–';
  let txt = n.toFixed(d === undefined ? 3 : d);
  if (txt.includes('.')) txt = txt.replace(/\.?0+$/, '');
  return txt.replace('.', ',');
}

export class Wizard {
  // ctx: api, esc, setHtml, confirmBox, openKeypad, toast, log, can,
  //      jobRunning
  constructor(ctx) {
    this.ctx = ctx;
    this.el = $('wizard');
    this.step = 0;
    this.reset();
    this.el.addEventListener('click', (ev) => this.onClick(ev));
    this.el.addEventListener('change', (ev) => this.onChange(ev));
  }

  reset() {
    this.text = '';
    this.model = null;
    this.loadErr = '';
    this.scan = null;
    this.manual = null;
    this.reviewTab = 'yaml';
    this.full = false;
    this.ack = false;
    this.busy = '';
    this.done = null;     // {backup, text} after a write
    this.restart = null;  // {state: 'wait'|'ok'|'bad', msg}
  }

  fnc() {
    const m = this.ctx.api.status.machine || {};
    return m.backend === 'fluidnc' ? (m.fluidnc || {}) : null;
  }

  // ---------------------------------------------------------- open
  async open() {
    const c = this.ctx;
    if (!c.can('settings')) { c.toast(t('wz_need_admin')); return; }
    this.reset();
    this.step = 0;
    this.el.hidden = false;
    document.body.classList.add('wz-open');
    this.render();
    await this.load();
  }

  close() {
    this.el.hidden = true;
    document.body.classList.remove('wz-open');
  }

  async load() {
    const c = this.ctx;
    if (!this.fnc()) {
      this.loadErr = t('wz_core_later');
      this.render();
      return;
    }
    this.busy = 'load';
    this.render();
    try {
      const r = await c.api.call('printer.fluidnc.config_read');
      this.text = r.text || '';
      this.model = M.fromFluidnc(this.text, {
        type: (c.api.status.machine || {}).type });
      this.loadErr = '';
    } catch (e) {
      this.loadErr = t('wz_load_err') + ': ' + e.message;
    }
    this.busy = '';
    this.render();
  }

  // ---------------------------------------------------------- actions
  async doScan() {
    const c = this.ctx;
    this.busy = 'scan';
    this.scan = null;
    this.render();
    try {
      this.scan = await c.api.call('server.studio_setup.scan');
    } catch (e) {
      this.scan = { error: e.message, boards: [], usb: [] };
    }
    this.busy = '';
    this.render();
  }

  manualIp(anchor) {
    this.ctx.openKeypad({
      label: 'IP', title: t('wz_manual'), anchor, raw: true, ip: true,
      start: (this.manual && this.manual.host) || '',
      onOk: (v) => this.doProbe(String(v || '').trim()),
    });
  }

  async doProbe(host) {
    const c = this.ctx;
    if (!host) return;
    this.manual = { host, busy: true };
    this.render();
    try {
      const r = await c.api.call('server.studio_setup.probe', { host });
      this.manual = { host, board: r.board };
    } catch (e) {
      this.manual = { host, error: e.message };
    }
    this.render();
  }

  async connectBoard(host) {
    const c = this.ctx;
    if (c.jobRunning()) { c.toast(t('busy_job')); return; }
    if (!await c.confirmBox(t('wz_connect_q').replace('{h}', host))) return;
    try {
      await c.api.call('printer.fluidnc.setup', { host });
      c.toast(t('wz_connecting'));
      await this.waitReady(30);
      await this.load();
    } catch (e) {
      c.toast(e.message);
    }
  }

  // Waits until the bridge is connected to the board again
  async waitReady(seconds, sawDown) {
    const c = this.ctx;
    const end = Date.now() + seconds * 1000;
    let down = !!sawDown;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, 500));
      const f = this.fnc();
      const ok = c.api.connected && f && f.connected
        && (c.api.status.webhooks || {}).state === 'ready';
      if (!ok) down = true;
      if (ok && down) return true;
    }
    return false;
  }

  newText() {
    return this.model ? M.applyToFluidnc(this.text, this.model) : '';
  }

  async doWrite() {
    const c = this.ctx;
    const text = this.newText();
    if (c.jobRunning()) { c.toast(t('busy_job')); return; }
    if (!await c.confirmBox(t('wz_write_q'))) return;
    this.busy = 'write';
    this.render();
    try {
      const r = await c.api.call('printer.fluidnc.config_write', { text });
      this.done = { backup: r.backup || '', text };
      c.log('// ' + t('wz_written') + ' ' + (r.backup || ''));
      const type = (c.api.status.machine || {}).type;
      if (this.model.type !== type) {
        await c.api.call('printer.fluidnc.setup',
                         { machine_type: this.model.type });
        await this.waitReady(30);
      }
    } catch (e) {
      c.toast(t('wz_write_err') + ': ' + e.message);
    }
    this.busy = '';
    this.render();
  }

  async doRestart() {
    const c = this.ctx;
    if (!await c.confirmBox(t('wz_restart_q'))) return;
    this.restart = { state: 'wait', msg: t('wz_restarting') };
    this.render();
    try {
      await c.api.call('printer.fluidnc.restart_board');
    } catch (e) {
      this.restart = { state: 'bad', msg: e.message };
      this.render();
      return;
    }
    const back = await this.waitReady(60);
    if (!back) {
      this.restart = { state: 'bad', msg: t('wz_restart_timeout') };
      this.render();
      return;
    }
    // The board reads config.yaml at start: compare it with what was
    // written and report the state of the board
    try {
      const r = await c.api.call('printer.fluidnc.config_read');
      const norm = (x) => x.replace(/\r\n/g, '\n').split('\n')
        .map((l) => l.trimEnd()).filter(Boolean).join('\n');
      const same = this.done && norm(r.text) === norm(this.done.text);
      const f = this.fnc() || {};
      this.restart = {
        state: same ? 'ok' : 'bad',
        msg: (same ? t('wz_restart_ok') : t('wz_restart_diff'))
          + ' · FluidNC ' + (f.version || '?') + ' · ' + (f.state || '?'),
      };
      this.text = r.text;
    } catch (e) {
      this.restart = { state: 'bad', msg: e.message };
    }
    this.render();
  }

  // ---------------------------------------------------------- events
  onClick(ev) {
    const b = ev.target.closest('[data-wz]');
    if (!b || b.disabled) return;
    // The keypad of Studio closes on clicks outside of it
    ev.stopPropagation();
    const act = b.dataset.wz;
    const m = this.model;
    const ax = b.dataset.ax ? m.axes[b.dataset.ax] : null;
    const mot = ax && b.dataset.mot !== undefined
      ? ax.motors[Number(b.dataset.mot)] : null;
    const v = b.dataset.v;
    switch (act) {
    case 'close': this.close(); return;
    case 'step': this.step = Number(v); break;
    case 'next': this.step = Math.min(STEPS.length - 1, this.step + 1); break;
    case 'back': this.step = Math.max(0, this.step - 1); break;
    case 'scan': this.doScan(); return;
    case 'manual': this.manualIp(b); return;
    case 'connect': this.connectBoard(v); return;
    case 'type': m.type = v; break;
    case 'must-home': m.must_home = !m.must_home; break;
    case 'ax-on': ax.enabled = !ax.enabled; break;
    case 'motors':
      if (Number(v) === 2 && ax.motors.length < 2) {
        ax.motors.push(M.emptyMotor());
      } else if (Number(v) === 1) ax.motors = ax.motors.slice(0, 1);
      break;
    case 'drive': ax.drive = v; ax.guessed = false; break;
    case 'micro': ax.microstep = Number(v); ax.guessed = false; break;
    case 'homing': ax.homing = v; break;
    case 'soft': ax.soft_limits = !ax.soft_limits; break;
    case 'hard': ax.hard_limits = !ax.hard_limits; break;
    case 'inv': mot.invert_dir = !mot.invert_dir; break;
    case 's-kind': mot.sensor.kind = v; break;
    case 's-contact': mot.sensor.contact = v; break;
    case 's-mounted': mot.sensor.mounted = !mot.sensor.mounted; break;
    case 'probe-on': m.probe.enabled = !m.probe.enabled; break;
    case 'p-kind': m.probe.kind = v; break;
    case 'p-contact': m.probe.contact = v; break;
    case 'num': this.editNum(b); return;
    case 'tab': this.reviewTab = v; break;
    case 'full': this.full = !this.full; break;
    case 'ack': this.ack = !this.ack; break;
    case 'write': this.doWrite(); return;
    case 'restart': this.doRestart(); return;
    case 'reload': this.load(); return;
    default: return;
    }
    this.render();
  }

  onChange(ev) {
    const el = ev.target;
    const m = this.model;
    if (!m || !el.dataset.wzSel) return;
    const ax = el.dataset.ax ? m.axes[el.dataset.ax] : null;
    const mot = ax && el.dataset.mot !== undefined
      ? ax.motors[Number(el.dataset.mot)] : null;
    switch (el.dataset.wzSel) {
    case 'connector': mot.connector = el.value; break;
    case 's-input': mot.sensor.input = el.value; break;
    case 'p-input': m.probe.input = el.value; break;
    case 'torch': m.torch.output = el.value; break;
    case 'name': m.name = el.value.trim(); break;
    default: return;
    }
    this.render();
  }

  // Numeric fields through the keypad of Studio (touch friendly)
  editNum(b) {
    const m = this.model;
    const ax = b.dataset.ax ? m.axes[b.dataset.ax] : null;
    const key = b.dataset.field;
    const obj = ax || m;
    this.ctx.openKeypad({
      label: t('wz_f_' + key), anchor: b, units: false,
      title: ax ? t('wz_axis') + ' ' + b.dataset.ax.toUpperCase() : '',
      start: String(obj[key]).replace('.', ','),
      onOk: (v) => {
        if (!(v > 0) && key !== 'ratio') return;
        obj[key] = Number(v);
        if (ax) ax.guessed = false;
        this.render();
      },
    });
  }

  // Live sensor state of the check step (at most 4 times a second)
  onStatus() {
    if (this.el.hidden || STEPS[this.step] !== 'check' || !this.model) return;
    const now = Date.now();
    if (now - (this.lastLive || 0) < 250) return;
    this.lastLive = now;
    this.render();
  }

  // ---------------------------------------------------------- render
  render() {
    if (this.el.hidden) return;
    const c = this.ctx;
    const esc = c.esc;
    const bar = '<div class="wz-bar"><b>' + esc(t('wz_title')) + '</b>'
      + '<div class="wz-steps">' + STEPS.map((s, i) => '<button data-wz='
        + '"step" data-v="' + i + '" class="' + (i === this.step ? 'sel' : '')
        + '"' + (this.model || i === 0 ? '' : ' disabled') + '><i>' + (i + 1)
        + '</i>' + esc(t('wz_s_' + s)) + '</button>').join('') + '</div>'
      + '<button class="b-dim" data-wz="close">' + esc(t('close'))
      + '</button></div>';
    let body;
    if (this.busy === 'load') body = '<p class="muted">' + esc(t('wz_loading'))
      + '</p>';
    else if (this.loadErr && this.step > 0) body = this.errBox(this.loadErr);
    else body = this['r_' + STEPS[this.step]]();
    const nav = '<div class="wz-nav"><button data-wz="back"'
      + (this.step === 0 ? ' disabled' : '') + '>' + esc(t('wz_back'))
      + '</button><span class="grow"></span><button class="b-accent" '
      + 'data-wz="next"' + (this.step === STEPS.length - 1 || !this.model
        ? ' disabled' : '') + '>' + esc(t('wz_next')) + '</button></div>';
    c.setHtml(this.el, bar + '<div class="wz-body">' + body + '</div>'
      + nav);
  }

  errBox(msg) {
    return '<div class="wz-err">' + this.ctx.esc(msg) + '</div>'
      + '<button data-wz="reload">' + this.ctx.esc(t('wz_reload'))
      + '</button>';
  }

  num(key, value, unit, ax, digits) {
    return '<button class="wz-num" data-wz="num" data-field="' + key + '"'
      + (ax ? ' data-ax="' + ax + '"' : '') + '><span>'
      + this.ctx.esc(t('wz_f_' + key)) + '</span><b>' + fmt(value, digits)
      + (unit ? ' <small>' + unit + '</small>' : '') + '</b></button>';
  }

  seg(act, cur, options, extra) {
    return '<div class="seg">' + options.map(([v, label]) => '<button '
      + 'data-wz="' + act + '" data-v="' + v + '"' + (extra || '')
      + ' class="' + (String(cur) === String(v) ? 'sel' : '') + '">'
      + this.ctx.esc(label) + '</button>').join('') + '</div>';
  }

  toggle(act, on, label, extra) {
    return '<button class="toggle' + (on ? ' on' : '') + '" data-wz="' + act
      + '"' + (extra || '') + ' role="switch" aria-checked="' + on
      + '" aria-label="' + this.ctx.esc(label) + '"><i></i></button>';
  }

  select(kind, cur, options, extra) {
    const esc = this.ctx.esc;
    return '<select data-wz-sel="' + kind + '"' + (extra || '') + '>'
      + options.map(([v, label]) => '<option value="' + esc(v) + '"'
        + (v === cur ? ' selected' : '') + '>' + esc(label) + '</option>')
        .join('') + '</select>';
  }

  row(label, control, hint) {
    const esc = this.ctx.esc;
    return '<div class="wz-row"><div class="lbl"><b>' + esc(label) + '</b>'
      + (hint ? '<span>' + esc(hint) + '</span>' : '') + '</div>' + control
      + '</div>';
  }

  // Step 1: find the board
  r_board() {
    const c = this.ctx;
    const esc = c.esc;
    const f = this.fnc();
    if (!f) return '<p class="muted">' + esc(t('wz_core_later')) + '</p>';
    const cur = f.host || '';
    const card = (b, current) => '<div class="wz-board' + (current
      ? ' cur' : '') + '"><div class="grow"><b>' + esc(b.machine
        || b.hostname || b.host) + '</b><span class="mono">' + esc(b.host)
      + (b.hostname ? ' · ' + esc(b.hostname) : '') + '</span><span>'
      + 'FluidNC ' + esc(b.version || '?') + ' · ' + esc(t('wz_cfg')) + ': '
      + esc(b.config || '?') + (b.axes ? ' · ' + esc(t('wz_axes_n'))
        .replace('{n}', b.axes) : '') + '</span></div>' + (current
        ? '<em>' + esc(t('wz_current')) + '</em>' : '<button data-wz='
          + '"connect" data-v="' + esc(b.host) + '">' + esc(t('wz_connect'))
          + '</button>') + '</div>';
    let html = '<p class="muted">' + esc(t('wz_board_h')) + '</p>'
      + '<h3>' + esc(t('wz_connected')) + '</h3>'
      + card({ machine: (this.model && this.model.name) || '', host: cur
               || f.link, version: f.version, config: f.config_file,
               hostname: f.connected ? t('connected') : t('disconnected') },
             true)
      + '<div class="row"><button class="b-accent" data-wz="scan"'
      + (this.busy === 'scan' ? ' disabled' : '') + '>' + esc(this.busy
        === 'scan' ? t('wz_scanning') : t('wz_scan')) + '</button>'
      + '<button data-wz="manual">' + esc(t('wz_manual')) + '</button></div>';
    if (this.manual) {
      const mm = this.manual;
      html += '<h3>' + esc(t('wz_manual')) + ': ' + esc(mm.host) + '</h3>';
      if (mm.busy) html += '<p class="muted">' + esc(t('wz_scanning'))
        + '</p>';
      else if (mm.error) html += '<div class="wz-err">' + esc(mm.error)
        + '</div>';
      else if (!mm.board) html += '<p class="muted">' + esc(t('wz_not_fnc'))
        + '</p>';
      else html += card(mm.board, mm.board.host === cur);
    }
    if (this.scan) {
      const s = this.scan;
      html += '<h3>' + esc(t('wz_net')) + (s.networks ? ' (' + esc(s.networks
        .join(', ')) + ')' : '') + '</h3>';
      if (s.error) html += '<div class="wz-err">' + esc(s.error) + '</div>';
      html += s.boards.length ? s.boards.map((b) => card(b, b.host === cur))
        .join('') : '<p class="muted">' + esc(t('wz_none')) + '</p>';
      html += '<h3>USB</h3><p class="muted">' + esc(t('wz_usb_h')) + '</p>';
      html += s.usb.length ? s.usb.map((u) => '<div class="wz-board"><div '
        + 'class="grow"><b>' + esc(u.kind || u.product || t('wz_usb_dev'))
        + '</b><span class="mono">' + esc(u.path.split('/').pop())
        + '</span><span class="mono">' + esc(u.tty) + ' · ' + esc(u.vid)
        + ':' + esc(u.pid) + '</span></div>' + (u.esp32 ? '<em>'
          + esc(t('wz_usb_esp')) + '</em>' : '') + '</div>').join('')
        : '<p class="muted">' + esc(t('wz_none')) + '</p>';
    }
    return html;
  }

  // Step 2: machine type
  r_type() {
    const esc = this.ctx.esc;
    const m = this.model;
    const tile = (v, on) => '<button class="wz-tile' + (m.type === v
      ? ' sel' : '') + '"' + (on ? ' data-wz="type" data-v="' + v + '"'
        : ' disabled') + '><b>' + esc(t('type_' + v)) + '</b><span>'
      + esc(t(on ? 'wz_type_' + v : 'wz_type_no')) + '</span></button>';
    return '<p class="muted">' + esc(t('wz_type_h')) + '</p>'
      + '<div class="wz-tiles">' + tile('plasma', true) + tile('mill', true)
      + tile('laser', true) + tile('printer', false) + tile('arm', false)
      + '</div>';
  }

  // Step 3: questions about the machine
  r_machine() {
    const c = this.ctx;
    const esc = c.esc;
    const m = this.model;
    const b = M.BOARDS[m.board];
    let html = '<p class="muted">' + esc(t('wz_machine_h')) + '</p>'
      + this.row(t('wz_name'), '<input type="text" data-wz-sel="name" value="'
        + esc(m.name) + '" maxlength="60">')
      + this.row(t('wz_board'), '<span class="set-val">' + esc(b.name)
        + '</span>', b.assumed ? t('wz_board_assumed') : '')
      + this.row(t('wz_must_home'), this.toggle('must-home', m.must_home,
        t('wz_must_home')), t('wz_must_home_h'));
    for (const a of M.AXES) html += this.axisCard(a);
    const inputs = [['', t('wz_none_pin')]].concat(b.inputs.map((p) => [p, p]));
    const outs = [['', t('wz_none_pin')]].concat(b.outputs.map((p) => [p, p]));
    const p = m.probe;
    html += '<div class="wz-card"><h3>' + esc(t(m.type === 'plasma'
      ? 'wz_probe_plasma' : 'wz_probe')) + '</h3>'
      + this.row(t('wz_used'), this.toggle('probe-on', p.enabled,
        t('wz_used')));
    if (p.enabled) {
      html += this.row(t('wz_input'), this.select('p-input', p.input, inputs))
        + this.row(t('wz_s_kind'), this.seg('p-kind', p.kind, [
          ['npn', 'NPN'], ['pnp', 'PNP'], ['mech', t('wz_mech')]]))
        + this.row(t('wz_s_contact'), this.seg('p-contact', p.contact, [
          ['no', 'NO'], ['nc', 'NC']]));
    }
    html += '</div><div class="wz-card"><h3>' + esc(t('wz_out_'
      + m.type)) + '</h3>' + this.row(t('wz_output'), this.select('torch',
      m.torch.output, outs), t('wz_out_h_' + m.type)) + '</div>';
    return html;
  }

  axisCard(a) {
    const c = this.ctx;
    const esc = c.esc;
    const m = this.model;
    const ax = m.axes[a];
    const A = a.toUpperCase();
    const b = M.BOARDS[m.board];
    let html = '<div class="wz-card"><div class="wz-card-h"><h3>'
      + esc(t('wz_axis')) + ' ' + A + '</h3>' + (a === 'x' || a === 'y'
        || a === 'z' ? '' : this.toggle('ax-on', ax.enabled, A,
          ' data-ax="' + a + '"')) + '</div>';
    if (!ax.enabled) return html + '<p class="muted">' + esc(t('wz_ax_off'))
      + '</p></div>';
    const d = ' data-ax="' + a + '"';
    const spm = M.stepsPerMm(ax);
    html += '<div class="wz-grid">'
      + this.num('travel', ax.travel, 'mm', a, 1)
      + this.num('max_rate', ax.max_rate, 'mm/min', a, 0)
      + this.num('accel', ax.accel, 'mm/s²', a, 0) + '</div>'
      + this.row(t('wz_motors'), this.seg('motors', ax.motors.length, [
        ['1', '1'], ['2', '2']], d), ax.motors.length > 1
        ? t('wz_square_h') : '')
      + this.row(t('wz_drive'), this.seg('drive', ax.drive, [
        ['rack', t('wz_rack')], ['screw', t('wz_screw')],
        ['belt', t('wz_belt')], ['steps', t('wz_steps_direct')]], d));
    html += '<div class="wz-grid">';
    if (ax.drive === 'rack') html += this.num('module', ax.module, '', a)
      + this.num('teeth', ax.teeth, '', a, 0);
    if (ax.drive === 'screw') html += this.num('lead', ax.lead, 'mm', a);
    if (ax.drive === 'belt') html += this.num('pitch', ax.pitch, 'mm', a)
      + this.num('belt_teeth', ax.belt_teeth, '', a, 0);
    if (ax.drive === 'steps') {
      html += this.num('steps_per_mm', ax.steps_per_mm, '', a);
    } else {
      html += this.num('ratio', ax.ratio, ':1', a)
        + this.num('steps_rev', ax.steps_rev, '', a, 0);
    }
    html += '</div>';
    if (ax.drive !== 'steps') {
      html += this.row(t('wz_micro'), this.seg('micro', ax.microstep,
        M.MICROSTEPS.slice(0, 6).map((x) => [String(x), String(x)]), d),
      t('wz_micro_h'));
    }
    html += '<div class="wz-calc' + (ax.guessed ? ' guess' : '') + '"><b>'
      + fmt(spm) + '</b> ' + esc(t('wz_spm')) + (ax.drive !== 'steps'
        ? ' · ' + fmt(M.travelPerRev(ax), 2) + ' ' + esc(t('wz_per_rev'))
        : '') + ' · ' + esc(t('wz_rate')).replace('{r}',
        Math.round(M.stepRate(ax))) + (ax.guessed ? '<br>'
        + esc(t('wz_guessed')) : '') + '</div>';
    html += this.row(t('wz_homing'), this.seg('homing', ax.homing, [
      ['min', t('wz_h_min')], ['max', t('wz_h_max')],
      ['none', t('wz_h_none')]], d))
      + this.row(t('wz_soft'), this.toggle('soft', ax.soft_limits,
        t('wz_soft'), d), t('wz_soft_h'))
      + this.row(t('wz_hard'), this.toggle('hard', ax.hard_limits,
        t('wz_hard'), d), t('wz_hard_h'));
    const conns = [['', '–']].concat(b.connectors.map((x) => [x.id,
      t('wz_conn') + ' ' + x.label + ' (' + x.pins.join(', ') + ')']));
    const inputs = [['', t('wz_none_pin')]].concat(b.inputs.map((p) => [p, p]));
    ax.motors.forEach((mot, k) => {
      const dm = d + ' data-mot="' + k + '"';
      html += '<div class="wz-motor"><h4>' + esc(t('wz_motor')) + ' ' + A
        + (ax.motors.length > 1 ? k + 1 : '') + '</h4>'
        + this.row(t('wz_conn'), this.select('connector', mot.connector,
          conns, dm))
        + this.row(t('wz_dir'), this.toggle('inv', mot.invert_dir,
          t('wz_dir'), dm), t('wz_dir_h'));
      if (ax.homing !== 'none') {
        const s = mot.sensor;
        html += this.row(t('wz_sensor') + ' (' + (ax.homing === 'max'
          ? 'max' : 'min') + ')', this.select('s-input', s.input, inputs, dm))
          + this.row(t('wz_s_kind'), this.seg('s-kind', s.kind, [
            ['npn', 'NPN'], ['pnp', 'PNP'], ['mech', t('wz_mech')]], dm))
          + this.row(t('wz_s_contact'), this.seg('s-contact', s.contact, [
            ['no', 'NO'], ['nc', 'NC']], dm))
          + this.row(t('wz_mounted'), this.toggle('s-mounted', s.mounted,
            t('wz_mounted'), dm), t('wz_mounted_h'));
      }
      html += '</div>';
    });
    return html + '</div>';
  }

  problems() {
    return M.validate(this.model);
  }

  probText(p) {
    let s = t(p.key);
    (p.args || []).forEach((v, i) => { s = s.replace('{' + i + '}', v); });
    return s;
  }

  // Step 4: review
  r_review() {
    const c = this.ctx;
    const esc = c.esc;
    const probs = this.problems();
    const newText = this.newText();
    const diff = M.lineDiff(this.text, newText);
    const changed = diff.filter((x) => x.op !== ' ').length;
    let html = '<p class="muted">' + esc(t('wz_review_h')) + '</p>';
    html += probs.length ? '<div class="wz-probs">' + probs.map((p) => '<div '
      + 'class="wz-prob ' + p.level + '">' + esc(this.probText(p)) + '</div>')
      .join('') + '</div>' : '<div class="wz-ok">' + esc(t('wz_no_probs'))
      + '</div>';
    const type = (c.api.status.machine || {}).type;
    if (type !== this.model.type) {
      html += '<div class="wz-prob warn">' + esc(t('wz_type_change')
        .replace('{a}', t('type_' + type)).replace('{b}',
          t('type_' + this.model.type))) + '</div>';
    }
    html += '<div class="seg wz-tabs">' + [['yaml', t('wz_tab_yaml')],
      ['cfg', t('wz_tab_cfg')]].map(([v, l]) => '<button data-wz="tab" '
      + 'data-v="' + v + '" class="' + (this.reviewTab === v ? 'sel' : '')
      + '">' + esc(l) + '</button>').join('') + '</div>';
    if (this.reviewTab === 'yaml') {
      html += '<div class="row-between"><span>' + esc(t('wz_changes')
        .replace('{n}', changed)) + ' · ' + esc(t('wz_backup_auto'))
        + '</span><button data-wz="full">' + esc(t(this.full ? 'wz_only_diff'
          : 'wz_full')) + '</button></div>';
      html += '<pre class="wz-diff">' + this.diffHtml(diff) + '</pre>';
    } else {
      html += '<p class="muted">' + esc(t('wz_cfg_h')) + '</p>'
        + '<pre class="wz-diff">' + esc(M.toPrinterCfg(Object.assign({},
          this.model, { board: 'manta_m8p_v2', axes: this.coreAxes() })))
        + '</pre>';
    }
    return html;
  }

  // The same answers on a Manta M8P v2: motors on M1, M2... in order
  coreAxes() {
    const out = {};
    let n = 1;
    for (const a of M.AXES) {
      const ax = this.model.axes[a];
      out[a] = Object.assign({}, ax, { motors: ax.motors.map((mot) => {
        const id = ax.enabled && a !== 'a' ? 'M' + n++ : '';
        return Object.assign({}, mot, { connector: id, sensor: Object.assign(
          {}, mot.sensor, { input: id ? (M.BOARDS.manta_m8p_v2.connectors
            .find((x) => x.id === id) || {}).stop || '' : '' }) });
      }) });
    }
    return out;
  }

  diffHtml(diff) {
    const esc = this.ctx.esc;
    const keep = diff.map(() => this.full);
    if (!this.full) {
      diff.forEach((x, i) => {
        if (x.op === ' ') return;
        for (let j = Math.max(0, i - 2); j <= Math.min(diff.length - 1,
          i + 2); j++) keep[j] = true;
      });
    }
    let out = '';
    let gap = false;
    diff.forEach((x, i) => {
      if (!keep[i]) {
        if (!gap) out += '<span class="gap">⋯</span>\n';
        gap = true;
        return;
      }
      gap = false;
      out += '<span class="' + (x.op === '+' ? 'add' : x.op === '-' ? 'del'
        : '') + '">' + x.op + ' ' + esc(x.text) + '</span>\n';
    });
    return out || esc(t('wz_no_changes'));
  }

  // Step 5: write and restart
  r_write() {
    const c = this.ctx;
    const esc = c.esc;
    const probs = this.problems();
    const errors = probs.filter((p) => p.level === 'error');
    const newText = this.newText();
    // Nothing to write: no change against the board, or written already
    const same = this.done ? newText === this.done.text
      : newText === this.text;
    const f = this.fnc() || {};
    let html = '<p class="muted">' + esc(t('wz_write_h')) + '</p>';
    if (errors.length) {
      html += '<div class="wz-err">' + esc(t('wz_fix_first')) + '</div>';
    }
    html += '<div class="wz-card">'
      + this.row(t('wz_target'), '<span class="set-val mono">'
        + esc((f.host || f.link || '?') + ' · ' + (f.config_file || '?'))
        + '</span>')
      + '<label class="wz-ack"><button class="toggle' + (this.ack ? ' on'
        : '') + '" data-wz="ack" role="switch" aria-checked="' + this.ack
      + '"><i></i></button><span>' + esc(t('wz_ack')) + '</span></label>'
      + '<div class="row"><button class="b-accent" data-wz="write"'
      + (this.ack && !errors.length && !same && this.busy !== 'write'
        && !c.jobRunning() ? '' : ' disabled') + '>' + esc(this.busy
        === 'write' ? t('wz_writing') : t('wz_write')) + '</button></div>';
    if (same && !this.done) {
      html += '<p class="muted">' + esc(t('wz_no_changes')) + '</p>';
    }
    if (this.done) {
      html += '<div class="wz-ok">' + esc(t('wz_written')) + ' '
        + esc(t('wz_backup')) + ': <span class="mono">' + esc(this.done.backup
          .split('/').pop()) + '</span></div>'
        + '<p class="muted">' + esc(t('wz_restart_h')) + '</p>'
        + '<div class="row"><button class="b-accent" data-wz="restart"'
        + (this.restart && this.restart.state === 'wait' ? ' disabled' : '')
        + '>' + esc(t('wz_restart')) + '</button></div>';
    }
    if (this.restart) {
      html += '<div class="' + (this.restart.state === 'ok' ? 'wz-ok'
        : this.restart.state === 'bad' ? 'wz-err' : 'muted') + '">'
        + esc(this.restart.msg) + '</div>';
    }
    return html + '</div>';
  }

  // Step 6: check (live sensors; motion test prepared, disabled)
  r_check() {
    const c = this.ctx;
    const esc = c.esc;
    const m = this.model;
    const pins = String((c.api.status.cnc_safety || {}).pins || '');
    const rows = [];
    for (const a of M.AXES) {
      const ax = m.axes[a];
      if (!ax.enabled || ax.homing === 'none') continue;
      ax.motors.forEach((mot, k) => {
        const s = mot.sensor;
        const name = a.toUpperCase() + (ax.motors.length > 1 ? k + 1 : '');
        let st = t('wz_live_none');
        let cls = 'off';
        if (s.input && s.mounted) {
          const on = pins.toUpperCase().includes(a.toUpperCase());
          st = on ? t('wz_live_on') : t('wz_live_off');
          cls = on ? 'on' : 'ok';
        } else if (s.input) st = t('wz_live_unmounted');
        rows.push('<div class="wz-live ' + cls + '"><b>' + esc(t('wz_sensor'))
          + ' ' + esc(name) + '</b><span class="mono">' + esc(s.input || '–')
          + '</span><em>' + esc(st) + '</em></div>');
      });
    }
    if (m.probe.enabled) {
      const on = pins.toUpperCase().includes('P');
      rows.push('<div class="wz-live ' + (on ? 'on' : 'ok') + '"><b>'
        + esc(t(m.type === 'plasma' ? 'wz_probe_plasma' : 'wz_probe'))
        + '</b><span class="mono">' + esc(m.probe.input || '–') + '</span>'
        + '<em>' + esc(on ? t('wz_live_on') : t('wz_live_off')) + '</em></div>');
    }
    let html = '<p class="muted">' + esc(t('wz_check_h')) + '</p>'
      + '<h3>' + esc(t('wz_live')) + '</h3>' + (rows.join('')
        || '<p class="muted">' + esc(t('wz_none')) + '</p>')
      + '<h3>' + esc(t('wz_dirtest')) + '</h3><p class="muted">'
      + esc(t('wz_dirtest_h')) + '</p><div class="wz-grid">';
    for (const a of M.AXES) {
      if (!m.axes[a].enabled) continue;
      html += '<button disabled>' + a.toUpperCase() + ' +5 mm</button>';
    }
    return html + '</div>';
  }
}
