// Unimo Studio: first-run setup wizard (12 steps)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Replaces the older wizard.js. Steps: 1 welcome + administrator,
// 2 machine type, 3 board, 4-6 axes X Y Z, 7 more axes, 8 limit
// switches, 9 peripherals, 10 summary + install to the board,
// 11 connect the board + firmware, 12 done. The state (wizard-model.js) is saved after every change in
// the machine database, so a power cut continues where it stopped; the
// administrator password is never saved, it goes to the API server once.
// Nothing is written to the machine or the board without a click on the
// button that says so and a confirmation.
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as W from './wizard-model.js';

const PROGRESS_KEY = 'setup_progress_v2';
const DONE_KEY = 'setup_done_v2';
const LOCAL_KEY = 'unimo-setup-progress';
// Steps with many fields: the form flows into two columns
// no multi-column forms any more: a long form scrolls instead of being cut
const DENSE = [];
const AXIS_STEP = { 5: 'x', 6: 'y', 7: 'z', 8: 'a' };
const $ = (id) => document.getElementById(id);

function fmt(v, d) {
  const n = Number(v);
  if (!isFinite(n)) return '–';
  return String(Math.round(n * 1000) / 1000).replace('.', ',');
}

function num(v) {
  const n = Number(String(v).replace(',', '.'));
  return isFinite(n) ? n : 0;
}

function sub(text, args) {
  return String(text).replace(/%(\w+)%/g, (m, k) => (args && k in args
    ? (Array.isArray(args[k]) ? args[k].join(', ') : args[k]) : m));
}

// ------------------------------------------------------------ board svg
function boardSvg(b, hi, pickable, roles) {
  const slots = (b && b.slots) || [];
  const ins = (b && b.inputs) || [];
  const outs = (b && b.outputs) || [];
  const R = roles || {};
  const cell = (x, y, w, id, kind, label, role) => {
    const on = hi.includes(kind + ':' + id) || !!role;
    return '<g' + (pickable ? ' data-pick="' + kind + ':' + id
      + '" style="cursor:pointer"' : '') + '><rect x="' + x + '" y="' + y
      + '" width="' + w + '" height="' + (role !== undefined ? 38 : 34)
      + '" rx="5" fill="' + (on ? 'var(--accent)' : 'var(--panel)')
      + '" stroke="' + (on ? 'var(--estop-frame)' : 'var(--ctrl)')
      + '" stroke-width="' + (on ? 3 : 1.5) + '"/><text x="' + (x + w / 2)
      + '" y="' + (y + (role ? 15 : 21)) + '" text-anchor="middle" '
      + 'font-size="10" font-weight="700" fill="' + (on ? 'var(--accent-ink)'
        : 'var(--text)') + '">' + label + '</text>' + (role
        ? '<text x="' + (x + w / 2) + '" y="' + (y + 30) + '" text-anchor='
          + '"middle" font-size="9" fill="var(--accent-ink)">' + role
          + '</text>' : '') + '</g>';
  };
  // every motor output of the board (the count is the board's, not fixed)
  const per = slots.length > 8 ? 5 : 4;
  const cw = per === 5 ? 54 : 60;
  const step = per === 5 ? 56 : 66;
  const rowsM = Math.ceil(slots.length / per);
  let g = '';
  slots.forEach((s, i) => {
    g += cell(18 + (i % per) * step, 18 + Math.floor(i / per) * 46, cw, s.id,
      'motor', s.id.replace('stepper_', 'M:').slice(0, 9), R[s.id]);
  });
  const row = 18 + rowsM * 46 + 4;
  ins.slice(0, 12).forEach((s, i) => {
    g += cell(18 + (i % 4) * 66, row + Math.floor(i / 4) * 40, 60, s.id,
              'in', s.id.slice(0, 9));
  });
  const row2 = row + (Math.ceil(Math.min(ins.length, 12) / 4)) * 40 + 4;
  outs.slice(0, 8).forEach((s, i) => {
    g += cell(18 + (i % 4) * 66, row2 + Math.floor(i / 4) * 40, 60, s.id,
              'out', s.id.slice(0, 9));
  });
  const h = Math.max(150, row2 + Math.ceil(Math.min(outs.length, 8) / 4) * 40
    + 30);
  return '<svg viewBox="0 0 300 ' + h + '" role="img" aria-label="'
    + (b ? b.name : '') + '"><rect x="4" y="4" width="292" height="'
    + (h - 8) + '" rx="12" fill="var(--il-frame)" stroke="var(--il-line)" '
    + 'stroke-width="2"/>' + g + '<text x="150" y="' + (h - 12)
    + '" text-anchor="middle" font-size="9" fill="var(--muted)">'
    + (b ? b.name + (b.mcu ? ' · ' + b.mcu : '') : '') + '</text></svg>';
}

export class SetupWizard {
  // ctx: api, esc, toast, confirmBox, store, access, cfg() (ConfigEditor),
  //      plasmaSvg (illustration markup), onDone()
  constructor(ctx) {
    this.ctx = ctx;
    this.el = $('setup');
    this.cat = null;
    this.s = W.newState();
    this.pw = { name: 'admin', a: '', b: '' };
    this.err = '';
    this.busy = '';
    this.fw = { state: 'idle', log: '', dfu: [], serial: [] };
    this.saved = null;       // {file, backup}
    this.cfgTab = 'cfg';
    this.el.addEventListener('click', (ev) => this.onClick(ev));
    this.el.addEventListener('change', (ev) => this.onChange(ev));
  }

  // ---------------------------------------------------------- data
  async loadCatalogue() {
    if (this.cat) return;
    const get = async (f) => (await fetch('data/' + f)).json();
    const [core, cur, mot] = await Promise.all([
      get('boards-core.json'), get('boards-curated.json'),
      get('motors.json')]);
    this.cat = W.buildCatalogue(core, cur, mot);
    try {
      const r = await fetch('img/boards/map.json');
      this.photos = r.ok ? await r.json() : {};
    } catch (e) { this.photos = {}; }
  }

  async open(opts) {
    const o = opts || {};
    await this.loadCatalogue();
    if (o.fresh) {
      this.s = W.newState();
    } else {
      const text = this.ctx.store.get(PROGRESS_KEY, null)
        || localStorage.getItem(LOCAL_KEY);
      const r = text ? W.restore(typeof text === 'string' ? text
        : JSON.stringify(text)) : null;
      if (r) this.s = r;
      if (o.step) this.s.step = o.step;
    }
    this.err = '';
    // standalone: only the firmware write (Updates -> Update firmware)
    this.standalone = !!o.standalone;
    // axes only: the list of axes (Settings -> Axes), no walk through steps
    this.axesOnly = !!o.axes;
    this.adding = null;
    if (this.axesOnly) {
      this.s.step = W.STEP.axisA; this.s.axis8 = ''; this.saved = null;
    }
    this.el.hidden = false;
    document.body.classList.add('wz-open');
    this.render();
  }

  close() {
    this.standalone = false;
    this.axesOnly = false;
    this.adding = null;
    this.el.hidden = true;
    document.body.classList.remove('wz-open');
  }

  needed() {
    return !this.ctx.store.get(DONE_KEY, false);
  }

  persist() {
    const text = W.serialize(this.s);
    try { localStorage.setItem(LOCAL_KEY, text); } catch (e) { /* none */ }
    this.ctx.store.set(PROGRESS_KEY, text).catch(() => {});
    // The chosen machine type decides the tabs before any core runs
    if (this.s.step >= 3
        && this.ctx.store.get('machine_type', '') !== this.s.machine) {
      this.ctx.store.set('machine_type', this.s.machine).catch(() => {});
    }
  }

  // ---------------------------------------------------------- state edit
  setPath(path, val) {
    const parts = path.split('.');
    let o = this.s;
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
    o[parts[parts.length - 1]] = val;
    this.persist();
  }

  getPath(path) {
    return path.split('.').reduce((o, k) => (o == null ? o : o[k]), this.s);
  }

  go(n, keepAxis) {
    this.s.step = Math.max(1, Math.min(W.STEP_COUNT, n));
    if (this.s.step === W.STEP.axisA && !keepAxis) this.s.axis8 = '';
    this.adding = null;
    this.err = '';
    this.persist();
    this.render();
    const body = this.el.querySelector('.su-body');
    if (body) body.scrollTop = 0;
  }

  axisOf() {
    return this.s.step === 8 ? (this.s.axis8 || '') : AXIS_STEP[this.s.step];
  }

  // ---------------------------------------------------------- events
  onChange(ev) {
    const el = ev.target;
    if (el.dataset.pw) {
      this.pw[el.dataset.pw] = el.value;
      return;
    }
    if (el.dataset.axmove) {
      const b = this.cat.boards[this.s.board];
      W.moveAxis(this.s, b, el.dataset.axmove, el.value);
      if (this.s.axis8 && !this.s.axes[this.s.axis8]) this.s.axis8 = '';
      this.persist();
      this.render();
      return;
    }
    if (el.dataset.add) {
      this.adding[el.dataset.add] = el.value;
      if (el.dataset.add === 'role') this.adding.err = '';
      this.render();
      return;
    }
    if (el.dataset.role) {
      W.setRole(this.s, el.dataset.role, el.value);
      this.persist();
      this.render();
      return;
    }
    const path = el.dataset.bind;
    if (!path) return;
    let v = el.value;
    if (el.dataset.num !== undefined) v = num(v);
    else if (el.type === 'checkbox') v = el.checked;
    this.setPath(path, v);
    this.afterEdit(path);
    this.render();
  }

  afterEdit(path) {
    const m = /^axes\.(\w)\./.exec(path);
    if (m && /\.(drive|step_deg|microstep)$/.test(path)) {
      // a new calculation replaces an old manual value only on request
    }
    if (/^axes\.[xyz]\.travel_(min|max)$/.test(path) || path === 'z.zero') {
      this.s.ws_edited = true;
      this.persist();
    }
    if (path === 'board') this.resetPorts();
    if (m && /\.driver_kind$/.test(path)) {
      const ax = this.s.axes[m[1]];
      ax.driver = ax.driver_kind === 'onboard' ? 'tmc2209' : 'tb6600';
    }
    if (path === 'cpu') this.s.board = '';
    if (path === 'z.zero') W.syncZeroDir(this.s);
    if (path === 'fw_link') this.mcuStale = !!this.saved;
  }

  resetPorts() {
    // another board: every output is free again
    for (const k of W.auxKeys(this.s)) delete this.s.axes[k];
    this.s.extra_axes = 'no';
    for (const a of ['x', 'y', 'z', 'a']) {
      const ax = this.s.axes[a];
      ax.ports = [null, null];
      ax.es.port = null; ax.es.port2 = null;
    }
    this.s.z.probe_port = null;
    Object.assign(this.s.plasma, { torch: null, arc_ok: null, thc: null,
                                   lifter: null });
  }

  async onClick(ev) {
    const pick = ev.target.closest('[data-pick]');
    if (pick) { this.pickPort(pick.dataset.pick); return; }
    const el = ev.target.closest('[data-set],[data-act]');
    if (!el) return;
    if (el.dataset.set) {
      const val = el.dataset.val === 'true' ? true
        : el.dataset.val === 'false' ? false
          : (el.dataset.num !== undefined ? num(el.dataset.val)
            : el.dataset.val);
      this.setPath(el.dataset.set, val);
      this.afterEdit(el.dataset.set);
      this.render();
      return;
    }
    const act = el.dataset.act;
    const a = el.dataset.arg;
    if (act === 'next') await this.next();
    else if (act === 'back') this.go(this.s.step - 1);
    else if (act === 'goto') {
      if (el.dataset.ax) this.s.axis8 = el.dataset.ax;
      this.go(Number(a), !!el.dataset.ax);
    } else if (act === 'nema') {
      const [ax, id] = a.split(':');
      const pr = this.cat.motors.presets.find((x) => x.id === id);
      if (pr && this.s.axes[ax]) {
        this.s.axes[ax].current = pr.current;
        this.s.axes[ax].step_deg = pr.step_deg;
        this.persist(); this.render();
      }
    }
    else if (act === 'ax-preset') await this.applyPreset();
    else if (act === 'ax-add') this.openAdd();
    else if (act === 'ax-add-cancel') { this.adding = null; this.render(); }
    else if (act === 'ax-add-do') this.doAdd();
    else if (act === 'ax-remove') await this.removeAx(a);
    else if (act === 'ax-edit') {
      this.s.axis8 = a; this.persist(); this.render();
    } else if (act === 'ax-edit-close') {
      this.s.axis8 = ''; this.persist(); this.render();
    } else if (act === 'ax-summary') this.go(W.STEP.summary);
    else if (act === 'close') this.close();
    else if (act === 'lang') this.ctx.setLang(a);
    else if (act === 'override') {
      const ax = this.s.axes[a];
      ax.steps_per_mm_override = W.axisSteps(ax).auto;
      this.persist(); this.render();
    } else if (act === 'auto') {
      this.s.axes[a].steps_per_mm_override = null;
      this.persist(); this.render();
    } else if (act === 'ws-preset') {
      W.applyWorkspace(this.s, W.WORKSPACE_PRESETS.plasma);
      this.s.ws_edited = true; this.persist(); this.render();
    } else if (act === 'save-cfg') await this.saveConfig();
    else if (act === 'use-sim') await this.useInSim();
    else if (act === 'copy') this.copyCfg();
    else if (act === 'restart') await this.restartCore();
    else if (act === 'fw-scan') await this.fwScan();
    else if (act === 'fw-build') await this.fwBuild();
    else if (act === 'fw-flash') await this.fwFlash();
    else if (act === 'fw-probe') await this.fwProbe();
    else if (act === 'serial') await this.findSerial();
    else if (act === 'check') await this.checkOnline();
    else if (act === 'tab') { this.cfgTab = a; this.render(); }
    else if (act === 'finish') await this.finish();
  }

  // Port picked on the diagram: goes to the field the step is editing
  pickPort(id) {
    const [kind, port] = id.split(':');
    const s = this.s;
    const ax = this.axisOf() && s.axes[this.axisOf()];
    if (s.step <= 8 && s.step >= 5 && kind === 'motor' && ax) {
      const k = ax.motors === 2 && ax.ports[0] && !ax.ports[1] ? 1 : 0;
      // one output, one motor: an output that has a job is not taken over
      if (W.slotRoles(s)[port] && ax.ports[k] !== port) return;
      ax.ports[k] = port;
    } else if (s.step === W.STEP.limits && kind === 'in') {
      const e = s.axes[s.es_axis || 'x'].es;
      e.port = port; e.pin = '';
    } else return;
    this.persist(); this.render();
  }

  async next() {
    const s = this.s;
    if (s.step === 1) {
      const ok = await this.createAdmin();
      if (!ok) { this.render(); return; }
    }
    if (s.step === 3 && !s.board) {
      this.err = t('v_board'); this.render(); return;
    }
    if (s.step === W.STEP_COUNT) { await this.finish(); return; }
    this.go(s.step + 1);
  }

  // ---------------------------------------------------------- admin
  async createAdmin() {
    if (this.adminDone) return true;
    const { name, a, b } = this.pw;
    if (this.ctx.access && this.ctx.access.state
        && !this.ctx.access.state.setup_mode) {
      this.adminDone = true;     // an administrator exists already
      return true;
    }
    if (!name.trim()) { this.err = t('su1_name_empty'); return false; }
    if (!/^\d{8,12}$/.test(a)) { this.err = t('su1_pw_short'); return false; }
    if (a !== b) { this.err = t('su1_pw_diff'); return false; }
    try {
      await this.ctx.api.call('server.studio_access.post_users', {
        name: name.trim(), role: 'admin', password: a });
      // Setup mode ends with the first administrator: log in at once so
      // the rest of the wizard (database, config files) still has rights
      const r = await this.ctx.api.call('server.studio_access.login',
                                        { pin: a });
      if (r && r.token) this.ctx.access.setToken(r.token);
      this.pw.a = ''; this.pw.b = '';     // never kept
      this.adminDone = true;
      this.ctx.access.refresh();
      return true;
    } catch (e) {
      // POST via JSON-RPC is "server.studio_access.post_users" for the API
      // server; its error text says what is wrong
      this.err = t('su1_failed') + ': ' + e.message;
      return false;
    }
  }

  // ---------------------------------------------------------- config
  generated() {
    return W.generateConfig(this.s, this.cat, { file: this.ctx.mainConfig() });
  }

  async saveConfig() {
    const c = this.ctx;
    const g = this.generated();
    const probs = W.validate(this.s, this.cat).filter((p) => p.level === 'err');
    if (probs.length) return;
    if (g.file === 'config.yaml') { c.toast(t('su10_no_core')); return; }
    // never over a simulated machine (the button is not shown there either)
    if (c.isSim && c.isSim()) { c.toast(t('su10_sim')); return; }
    if (!(await c.confirmBox(sub(t('su10_confirm_cfg').replace('%s', '%file%'),
      { file: g.file })))) return;
    this.busy = 'save'; this.render();
    try {
      const cfg = c.cfg();
      let backup = '';
      try { backup = await cfg.backup(g.file); } catch (e) { /* new file */ }
      await cfg.upload(g.file, g.text);
      this.saved = { file: g.file, backup, restarted: false };
      await c.store.set('machine_type', this.s.machine).catch(() => {});
      c.log(t('su10_save_ok') + ' ' + (backup || '–'));
    } catch (e) {
      this.err = e.message;
    }
    this.busy = ''; this.render();
  }

  // On a simulated machine: take over the work area and the extra axes into
  // the simulated config (a backup first); the board config is not written
  async useInSim() {
    const c = this.ctx;
    const probs = W.validate(this.s, this.cat).filter((p) => p.level === 'err');
    if (probs.length || !(c.isSim && c.isSim())) return;
    if (!(await c.confirmBox(t('su10_sim_confirm')))) return;
    this.busy = 'save'; this.render();
    try {
      const cfg = c.cfg();
      const file = c.mainConfig();
      const text = await cfg.read(file);
      const backup = await cfg.backup(file);
      await cfg.upload(file, W.patchSimConfig(text, this.s));
      this.saved = { file, backup, restarted: false, sim: true };
      c.log(t('su10_save_ok') + ' ' + (backup || '–'));
    } catch (e) {
      this.err = e.message;
    }
    this.busy = ''; this.render();
  }

  // The connection of the board changed after the config was saved:
  // rewrite only the [mcu] section of the saved file (backup first)
  async patchMcu() {
    const c = this.ctx;
    const g = this.generated();
    if (!this.saved || g.file !== this.saved.file) return;
    if (!(await c.confirmBox(sub(t('su12_patch_confirm'),
      { file: g.file })))) return;
    this.busy = 'save'; this.render();
    try {
      const cfg = c.cfg();
      const text = await cfg.read(g.file);
      const b = this.cat.boards[this.s.board];
      await cfg.backup(g.file);
      await cfg.upload(g.file, W.patchMcuSection(text, this.s, b));
      this.mcuStale = false;
      c.log(t('su10_save_ok'));
    } catch (e) {
      this.err = e.message;
    }
    this.busy = ''; this.render();
  }

  // The config is read at the start of the core: restart its service
  async restartCore() {
    const c = this.ctx;
    this.busy = 'restart'; this.render();
    try {
      await c.api.call('machine.services.restart', {
        service: c.coreService() });
      this.saved.restarted = true;
    } catch (e) {
      this.err = e.message;
    }
    this.busy = ''; this.render();
  }

  copyCfg() {
    const g = this.generated();
    if (navigator.clipboard) {
      navigator.clipboard.writeText(g.text).catch(() => {});
    }
  }

  // ---------------------------------------------------------- firmware
  async fwScan() {
    this.busy = 'scan'; this.render();
    try {
      const r = await this.ctx.api.call('server.studio_setup.dfu_list');
      this.fw.dfu = r.devices || [];
    } catch (e) { this.fw.dfu = []; this.fw.log = e.message; }
    this.busy = ''; this.render();
  }

  // Build config of the chosen connection (USB, or UART without CM4)
  fwConfig(b) {
    const f = b.firmware || {};
    if (this.s.fw_link === 'uart' && f.uart) return f.uart.config;
    return f.config || '';
  }

  async fwProbe() {
    const b = this.cat.boards[this.s.board];
    const dev = ((b.firmware || {}).uart || {}).device || '/dev/ttyAMA0';
    this.busy = 'probe'; this.fw.probe = {}; this.render();
    try {
      const r = await this.ctx.api.call('server.studio_setup.uart_probe',
                                        { port: dev });
      this.fw.probe = { ok: true, text: r.text || '' };
    } catch (e) { this.fw.probe = { err: e.message }; }
    this.busy = ''; this.render();
  }

  async fwBuild() {
    const b = this.cat.boards[this.s.board];
    this.fw.state = 'building'; this.fw.log = ''; this.render();
    try {
      await this.ctx.api.call('server.studio_setup.fw_build', {
        board: b.id, config: this.fwConfig(b) });
      this.pollFw();
    } catch (e) {
      this.fw.state = 'error'; this.fw.log = e.message; this.render();
    }
  }

  async pollFw() {
    for (;;) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const r = await this.ctx.api.call('server.studio_setup.fw_status');
        this.fw.state = r.state; this.fw.log = r.log || '';
        this.fw.progress = r.progress; this.fw.phase = r.phase || '';
        if (r.state === 'built') this.fw.wasBuilt = true;
        this.render();
        if (!['building', 'flashing'].includes(r.state)) return;
      } catch (e) {
        this.fw.state = 'error'; this.fw.log = e.message; this.render();
        return;
      }
    }
  }

  async fwFlash() {
    const uart = this.s.fw_link === 'uart';
    if (!(await this.ctx.confirmBox(t(uart ? 'su11u_confirm'
      : 'su10_fw_confirm')))) {
      this.fw.cancelled = true; this.render(); return;
    }
    this.fw.cancelled = false; this.fw.tried = true;
    this.fw.state = 'flashing'; this.render();
    try {
      const b = this.cat.boards[this.s.board];
      const dev = ((b.firmware || {}).uart || {}).device || '/dev/ttyAMA0';
      await this.ctx.api.call('server.studio_setup.fw_flash', uart ? {
        confirm: true, method: 'uart', port: dev } : {
        confirm: true, device: (this.fw.dfu[0] || {}).id || '' });
      this.pollFw();
    } catch (e) {
      this.fw.state = 'error'; this.fw.log = e.message; this.render();
    }
  }

  async findSerial() {
    this.busy = 'serial'; this.render();
    try {
      const r = await this.ctx.api.call('server.studio_setup.serial_ids');
      this.fw.serial = r.ids || [];
      const hit = this.fw.serial.find((x) => /klipper|unimo/i.test(x));
      if (hit) { this.s.mcu_serial = hit; this.persist(); }
    } catch (e) { this.fw.serial = []; }
    this.busy = ''; this.render();
  }

  async checkOnline() {
    this.busy = 'check'; this.render();
    try {
      await this.ctx.api.call('printer.info');
      const st = this.ctx.api.status || {};
      this.online = !!(this.ctx.api.info
        && this.ctx.api.info.state === 'ready') || !!st.machine;
    } catch (e) { this.online = false; }
    this.busy = ''; this.render();
  }

  async finish() {
    await this.ctx.store.set(DONE_KEY, true).catch(() => {});
    this.close();
    if (this.ctx.onDone) this.ctx.onDone();
  }

  // ---------------------------------------------------------- render
  render() {
    const s = this.s;
    const N = W.STEP_COUNT;
    const det = this.el.querySelector('[data-fwdet]');
    if (det) this.fwOpen = det.open;
    const old = this.el.querySelector('.su-form');
    const oldBody = this.el.querySelector('.su-body');
    this.keepScroll = old ? { step: s.step, top: old.scrollTop,
      body: oldBody ? oldBody.scrollTop : 0 } : null;
    const body = this['step' + s.step]();
    const alone = !!this.standalone;
    const first = !alone && !this.axesOnly && s.step === 1;
    const last = s.step === N;
    const logo = '<svg class="su-logo" viewBox="0 0 56 56" aria-hidden="true">'
      + '<path d="M28 6a22 22 0 1 1-15.6 6.4" fill="none" stroke="#E8606A" '
      + 'stroke-width="5" stroke-linecap="round"/><path d="M19 20v10a9 9 0 '
      + '0 0 18 0V20" fill="none" stroke="#F2F2F4" stroke-width="5" '
      + 'stroke-linecap="round"/></svg>';
    this.el.innerHTML = '<div class="su">'
      + '<div class="su-hdr">' + logo + '<b class="su-title">' + t('su_title')
      + '</b>' + (this.axesOnly ? '<span class="su-stepinfo grow">'
        + t('su8l_only') + '</span>' : alone ? '<span class="su-stepinfo grow">'
        + t('su_fw_alone') + '</span>' : '<span class="su-stepinfo">' + t('su_step') + ' '
      + s.step + ' ' + t('su_of') + ' ' + N + ' · ' + t('su_saved')
      + '</span><div class="su-bar" role="progressbar" aria-valuemin="0" '
      + 'aria-valuemax="' + N + '" aria-valuenow="' + s.step + '"><i style="'
      + 'width:' + (s.step / N * 100) + '%"></i></div>')
      + '<div class="su-lang" role="group" aria-label="Language">'
      + ['sk', 'en'].map((l) => '<button data-act="lang" data-arg="' + l
        + '" aria-pressed="' + (this.ctx.lang() === l) + '">'
        + l.toUpperCase() + '</button>').join('') + '</div>'
      + (first ? '' : '<button data-act="close" aria-label="'
        + this.ctx.esc(t('su_close')) + '">' + icon('close') + '</button>')
      + '<button class="estop">' + t('estop') + '</button>'
      + '</div>'
      + '<div class="su-body"><div class="su-form' + (DENSE.includes(s.step)
        ? ' dense' : '') + '">' + body.form
      + (this.err ? this.msg('err', this.err) : '') + '</div>'
      + '<div class="su-art">' + body.art + '</div></div>'
      + '<div class="su-ftr">' + (this.axesOnly ? this.axesOnlyFooter(body)
      : alone ? '<button class="su-go" '
      + 'data-act="close">' + t('su_fw_done') + '</button>'
      : (first ? '' : '<button class="su-back" '
      + 'data-act="back">← ' + t('su_back') + '</button>')
      + '<button class="su-go" data-act="next"' + (body.nonext ? ' disabled'
        : '') + '>' + (body.label || (first ? t('su_start')
        : t('su_next'))) + ' →</button>') + '</div></div>';
    // The page must not jump while a build or a flash runs: keep the
    // scroll position of the form between two renders
    const f = this.el.querySelector('.su-form');
    if (f && this.keepScroll && this.keepScroll.step === s.step) {
      f.scrollTop = this.keepScroll.top;
      const bd = this.el.querySelector('.su-body');
      if (bd) bd.scrollTop = this.keepScroll.body;
    }
  }

  // Axes-only mode: the list is the one screen, the form of X Y Z comes
  // with a way back to the list
  axesOnlyFooter(body) {
    if (this.s.step === W.STEP.axisA) return body.footer || '';
    return '<button class="su-back" data-act="goto" data-arg="8">← '
      + t('su8l_back') + '</button>';
  }

  msg(kind, text) {
    const ic = icon({ err: 'warn', warn: 'dot', ok: 'check' }[kind]);
    return '<div class="su-msg ' + kind + '" role="' + (kind === 'err'
      ? 'alert' : 'status') + '"><b aria-hidden="true">' + ic + '</b><span>'
      + this.ctx.esc(text) + '</span></div>';
  }

  // ---------- small builders
  esc(x) { return this.ctx.esc(String(x == null ? '' : x)); }

  field(label, path, o) {
    const op = o || {};
    const v = this.getPath(path);
    return '<div class="su-f"><label>' + label + '</label><input '
      + (op.num ? 'data-num ' : '') + 'data-bind="' + path + '" value="'
      + this.esc(op.num ? fmt(v) : v) + '" inputmode="'
      + (op.num ? 'decimal' : 'text') + '"' + (op.ph ? ' placeholder="'
        + this.esc(op.ph) + '"' : '') + '></div>';
  }

  select(label, path, opts, o) {
    const v = String(this.getPath(path));
    return '<div class="su-f"><label>' + label + '</label><select '
      + ((o && o.num) ? 'data-num ' : '') + 'data-bind="' + path + '">'
      + opts.map(([val, name]) => '<option value="' + this.esc(val) + '"'
        + (String(val) === v ? ' selected' : '') + '>' + this.esc(name)
        + '</option>').join('') + '</select></div>';
  }

  chips(label, path, opts, o) {
    const v = String(this.getPath(path));
    return '<div class="su-f"><label>' + label + '</label><div '
      + 'class="su-chips">' + opts.map(([val, name]) => '<button '
      + 'class="su-chip' + (String(val) === v ? ' sel' : '')
      + '" data-set="' + path + '" data-val="' + this.esc(val) + '"'
      + ((o && o.num) ? ' data-num' : '') + ' aria-pressed="'
      + (String(val) === v) + '">' + name + '</button>').join('')
      + '</div></div>';
  }

  art(inner, cap) {
    return '<div class="su-artbox">' + inner + '<p class="muted">'
      + (cap || '') + '</p></div>';
  }

  // ---------------------------------------------------------- steps
  step1() {
    const known = this.ctx.access && this.ctx.access.state
      && !this.ctx.access.state.setup_mode;
    return { art: this.art(this.ctx.plasmaSvg(), t('su_art1')),
      form: '<h2>' + t('su1_h') + '</h2><p>' + t('su1_p') + '</p><h3>'
        + t('su1_admin') + '</h3>' + (known ? this.msg('ok', t('su1_exists'))
        : '<div class="su-f"><label>' + t('su1_name') + '</label><input '
          + 'data-pw="name" value="' + this.esc(this.pw.name) + '" '
          + 'autocomplete="username"></div><div class="su-f"><label>'
          + t('su1_pw') + '</label><input type="password" data-pw="a" '
          + 'inputmode="numeric" pattern="[0-9]*" maxlength="12" '
          + 'autocomplete="new-password"></div><div class="su-f"><label>'
          + t('su1_pw2') + '</label><input type="password" data-pw="b" '
          + 'inputmode="numeric" pattern="[0-9]*" maxlength="12" '
          + 'autocomplete="new-password"></div>')
        + this.msg('warn', t('su1_pin')) };
  }

  step2() {
    const cards = W.MACHINE_TYPES.map((m) => '<button class="su-card'
      + (this.s.machine === m.id ? ' sel' : '') + (m.ready ? '' : ' dis')
      + '" data-set="machine" data-val="' + m.id + '"' + (m.ready ? ''
        : ' aria-disabled="true"') + '><b>' + t('mt_' + m.id) + '</b>'
      + '<span class="su-badge' + (m.ready ? ' ok' : '') + '">'
      + (m.ready ? t('su2_ready') : t('su2_soon')) + '</span></button>')
      .join('');
    return { art: this.art(this.ctx.plasmaSvg(), t('su2_art')),
      form: '<h2>' + t('su2_h') + '</h2><div class="su-cards">' + cards
        + '</div>' };
  }

  // Photo of a board (img/boards/<file> from img/boards/map.json, photos
  // can be added later without touching the code) or the neutral drawing
  boardPhoto(b, big) {
    const f = this.photos && b && this.photos[b.id];
    const cls = 'board-photo' + (f ? '' : ' neutral') + (big ? ' big' : '');
    if (f) {
      return '<img class="' + cls + '" src="img/boards/' + this.esc(f)
        + '" alt="' + this.esc(b.name) + '" loading="lazy">';
    }
    return '<img class="' + cls + '" src="img/boards/neutral.svg" alt="">';
  }

  step3() {
    const s = this.s;
    const procs = this.cat.processors.map((p) => [p.id, p.name + ' ('
      + (p.backend === 'fluidnc' ? t('su3_back_fnc') : t('su3_back_core'))
      + ')']);
    const all = W.boardsOf(this.cat, s.cpu);
    const top = all.filter((b) => b.detail);
    const rest = all.filter((b) => !b.detail);
    const tile = (b) => '<button class="su-tile' + (s.board === b.id
      ? ' sel' : '') + '" data-set="board" data-val="' + b.id + '">'
      + this.boardPhoto(b) + '<b>' + this.esc(b.name) + '</b><small '
      + 'class="muted">' + this.esc(b.mcu || '') + '</small></button>';
    const b = this.cat.boards[s.board];
    const chips = '<div class="su-f"><label>' + t('su3_cpu') + '</label>'
      + '<div class="su-chips">' + procs.map(([id, name]) => '<button '
      + 'class="su-chip' + (s.cpu === id ? ' sel' : '') + '" data-set="cpu" '
      + 'data-val="' + id + '">' + name + '</button>').join('')
      + '</div></div>';
    let note = '';
    if (b && b.firmware && b.firmware.uart) {
      note += this.chips(t('su11u_link'), 'fw_link', [
        ['usb', t('su11u_usb')], ['uart', t('su11u_uart')]]);
    }
    if (b && b.assumed) note += this.msg('warn', t('su3_assumed'));
    if (b && !b.detail) note += this.msg('warn', t('su3_nodetail'));
    const pick = rest.length ? '<div class="su-f"><label>' + t('su3_other')
      + ' (' + rest.length + ')</label><select data-bind="board"><option '
      + 'value="">–</option>' + rest.map((x) => '<option value="' + x.id
        + '"' + (s.board === x.id ? ' selected' : '') + '>' + this.esc(x.name)
        + '</option>').join('') + '</select></div>' : '';
    const roles = W.slotRoles(s);
    return { art: this.art((b ? this.boardPhoto(b, true) : '')
      + (b ? boardSvg(b, [], false, this.roleLabels(roles)) : this.ctx
        .plasmaSvg()), b ? t('su3_diag') : ''),
    form: '<h2>' + t('su3_h') + '</h2>' + chips + '<div class="su-f"><label>'
      + t('su3_board') + '</label></div><div class="su-tiles">'
      + top.map(tile).join('') + '</div>' + pick + note + this.rolesHtml(b) };
  }

  // short names of the roles on the drawn board
  roleLabels(roles) {
    const out = {};
    for (const [slot, r] of Object.entries(roles)) {
      out[slot] = this.roleName(r, slot, true);
    }
    return out;
  }

  roleName(r, slot, short) {
    if (r === 'lin' || r === 'rot') {
      const ax = this.s.axes['u_' + slot];
      return (ax && ax.name) || t(short ? 'su3r_' + r + '_s' : 'su3r_' + r);
    }
    return r === 'a' ? 'A' : r.toUpperCase();
  }

  // What each motor output (M1..Mn of the chosen board) does. A role of
  // X, Y, Z, A can be held by one output only: the others are greyed with
  // the reason, an output with a job cannot be given a second one.
  rolesHtml(b) {
    const n = W.slotCount(b);
    if (!b || !n) return b ? this.msg('warn', t('su3r_nomap')) : '';
    const roles = W.slotRoles(this.s);
    const holder = {};
    for (const [slot, r] of Object.entries(roles)) holder[r] = slot;
    let h = '<h3>' + t('su3r_h') + ' (' + n + ')</h3><p class="muted">'
      + t('su3r_p') + '</p><div class="su-roles">';
    for (const sl of b.slots) {
      const cur = roles[sl.id] || '';
      const opts = [['', t('su3r_none')]].concat(W.ROLES.map((r) => [r,
        r === 'lin' ? t('su3r_lin') : r === 'rot' ? t('su3r_rot')
          : r === 'a2' ? t('su3r_a2') : r === 'a' ? t('su3r_a') : r.toUpperCase()
            + (r.length === 2 ? ' (' + t('su3r_second') + ')' : '')]));
      h += '<div class="su-role"><b>' + this.esc(sl.id) + '</b><select '
        + 'data-role="' + this.esc(sl.id) + '" aria-label="' + this.esc(sl.id)
        + '">' + opts.map(([v, name]) => {
          const taken = v && v !== 'lin' && v !== 'rot' && holder[v]
            && holder[v] !== sl.id;
          return '<option value="' + v + '"' + (v === cur ? ' selected' : '')
            + (taken ? ' disabled' : '') + '>' + this.esc(name + (taken
              ? ' — ' + sub(t('su3r_used'), { port: holder[v] }) : ''))
            + '</option>';
        }).join('') + '</select>';
      if (cur === 'lin' || cur === 'rot') {
        h += '<input data-bind="axes.u_' + this.esc(sl.id) + '.name" value="'
          + this.esc(this.s.axes['u_' + sl.id].name) + '" placeholder="'
          + this.esc(t('su3r_name')) + '" aria-label="' + this.esc(t(
            'su3r_name')) + '" maxlength="24">';
      }
      h += '</div>';
    }
    h += '</div><p class="muted">' + t('su3r_why') + '</p>';
    for (const c of W.portConflicts(this.s)) {
      h += this.msg('err', sub(t('v_conflict'), c));
    }
    return h;
  }

  // Work area: ranges of X Y Z (mm) and where Z zero is
  step4() {
    const s = this.s;
    const rows = ['x', 'y', 'z'].map((a) => '<div class="su-ws"><b>'
      + a.toUpperCase() + '</b>' + this.field(t('su4w_min'), 'axes.' + a
      + '.travel_min', { num: true }) + this.field(t('su4w_max'), 'axes.'
      + a + '.travel_max', { num: true }) + '<span class="mono muted">'
      + fmt(s.axes[a].travel_max - s.axes[a].travel_min) + ' mm</span>'
      + '</div>').join('');
    const bad = ['x', 'y', 'z'].filter((a) => !(Number(s.axes[a].travel_max)
      > Number(s.axes[a].travel_min)));
    const zdir = s.z.zero === 'bottom' ? 'min' : 'max';
    return { art: this.art(this.ctx.plasmaSvg(), t('su4w_art')),
      form: '<h2>' + t('su4w_h') + '</h2><p>' + t('su4w_p') + '</p>' + rows
        + this.chips(t('su4w_zzero'), 'z.zero', [
          ['top', t('su8_top')], ['bottom', t('su8_bottom')]])
        + '<p class="muted">' + sub(t('su4w_zinfo'), { dir: zdir === 'max'
          ? t('su8_max') : t('su8_min'), pos: fmt(zdir === 'max'
            ? s.axes.z.travel_max : s.axes.z.travel_min) }) + '</p>'
        + '<button data-act="ws-preset">' + t('su4w_preset') + '</button>'
        + (bad.length ? this.msg('err', t('v_travel_all')) : '') };
  }

  portOptions(a, label, k) {
    // Motor port chooser (chips of the catalogue ports + manual). An output
    // that already drives another motor cannot be chosen: one output, one
    // motor (it would be driven by two drivers at once).
    const s = this.s;
    const ax = s.axes[a];
    const b = this.cat.boards[s.board];
    const slots = (b && b.slots) || [];
    const cur = ax.ports[k];
    const roles = W.slotRoles(s);
    let why = '';
    const chips = slots.map((sl) => {
      const taken = roles[sl.id] && cur !== sl.id;
      if (taken) {
        why = sub(t('su4_taken'), { port: sl.id, who: this.roleName(
          roles[sl.id], sl.id) });
      }
      return '<button class="su-chip' + (cur === sl.id ? ' sel' : '')
        + (taken ? ' used' : '') + '" data-set="axes.' + a + '.ports.' + k
        + '" data-val="' + this.esc(sl.id) + '" aria-pressed="'
        + (cur === sl.id) + '"' + (taken ? ' disabled title="' + this.esc(
          sub(t('su4_taken'), { port: sl.id, who: this.roleName(
            roles[sl.id], sl.id) })) + '"' : '') + '>' + this.esc(sl.id
          .replace('stepper_', 'M:')) + (roles[sl.id] ? ' · ' + this
          .esc(this.roleName(roles[sl.id], sl.id, true)) : '')
        + '</button>';
    }).join('');
    const manual = '<button class="su-chip' + (cur === 'manual' ? ' sel' : '')
      + '" data-set="axes.' + a + '.ports.' + k + '" data-val="manual">'
      + t('su_manual') + '</button>';
    let pins = '';
    if (cur === 'manual') {
      pins = '<div class="su-g3">' + ['step', 'dir', 'enable'].map((p) => this
        .field(p, 'axes.' + a + '.pins.' + k + '.' + p)).join('') + '</div>';
    }
    return '<div class="su-f"><label>' + label + '</label><div '
      + 'class="su-chips">' + chips + manual + '</div></div>' + (why
        ? '<p class="muted">' + this.esc(why) + '</p>' : '') + pins;
  }

  // The form of one axis: X Y Z, the rotary A and the auxiliary axes
  axisForm(a) {
    const s = this.s;
    const ax = s.axes[a];
    const rot = W.isRotary(ax);
    const aux = a === 'a' || /^u_/.test(a);
    const label = W.axisLabel(s, a);
    const b = this.cat.boards[s.board];
    const M = this.cat.motors;
    const calc = W.axisSteps(ax);
    const hi = [];
    ax.ports.slice(0, ax.motors === 2 ? 2 : 1).forEach((p) => {
      if (p) hi.push('motor:' + p);
    });
    const drv = ax.driver_kind === 'onboard' ? M.drivers.onboard
      : M.drivers.external;
    const rate = W.maxStepRate(ax);
    const P = 'axes.' + a;
    let form = '<h2>' + t('su4_h') + ' ' + this.esc(label) + (aux ? ' ('
      + t(rot ? 'su4_unit_deg' : 'su4_unit_mm') + ')' : '') + '</h2>'
      + (aux ? '' : this.chips(t('su4_motors'), P + '.motors', [
        [1, t('su4_one')], [2, t('su4_two')]], { num: true }))
      + '<div class="su-g2">' + this.select(t('su4_step'), P
        + '.step_deg', [[1.8, '1,8°'], [0.9, '0,9°']], { num: true })
      + this.field(t('su4_current'), P + '.current', { num: true })
      + '</div><div class="su-f"><label>' + t('su4_nema') + '</label>'
      + '<div class="su-chips">' + M.presets.map((p) => '<button '
        + 'class="su-chip" data-act="nema" data-arg="' + a + ':' + p.id
        + '">' + p.name + ' · ' + p.current + ' A</button>').join('')
      + '</div></div>'
      + this.chips(t('su4_driver'), P + '.driver_kind', [
        ['onboard', t('su4_onboard')], ['external', t('su4_external')]])
      + '<div class="su-g2">' + this.select(t('su4_driver'), P
        + '.driver', drv.map((d) => [d.id, d.name + (d.bus ? ' ('
          + d.bus.toUpperCase() + ')' : '')]))
      + this.select(t('su4_micro'), P + '.microstep',
        W.MICROSTEPS.map((m) => [m, String(m)]), { num: true }) + '</div>'
      + this.chips(t('su4_dir'), P + '.invert', [
        [false, t('su4_normal')], [true, t('su4_inv')]]);
    if (rot) {
      // a rotary axis: steps per DEGREE, a field for the gearbox
      form += this.field(t('su7_gear'), P + '.rotary.gear', { num: true });
      if (a === 'a') {
        // used for the safe height of the torch when A turns
        form += this.field(t('su7_dia'), 'axes.a.rotary.workpiece_dia',
          { num: true }) + '<p class="muted">' + t('su7_dia_why') + '</p>';
      }
    } else {
      form += this.chips(t('su4_drive'), P + '.drive', [
        ['belt', t('su4_belt')], ['rack', t('su4_rack')],
        ['screw', t('su4_screw')]]);
      if (ax.drive === 'rack') {
        form += '<div class="su-g2">' + this.field(t('su4_module'), P
          + '.module', { num: true }) + this.field(t('su4_teeth'), P
          + '.teeth', { num: true }) + '</div>';
      } else if (ax.drive === 'screw') {
        form += this.field(t('su4_lead'), P + '.lead', { num: true });
      } else if (ax.drive === 'belt') {
        form += '<div class="su-g2">' + this.field(t('su4_pitch'), P
          + '.pitch', { num: true }) + this.field(t('su4_bteeth'), P
          + '.belt_teeth', { num: true }) + '</div>';
      }
      form += this.field(t('su4_ratio'), P + '.ratio', { num: true });
    }
    form += '<div class="su-calc"><span>' + (calc.manual ? t(rot
      ? 'su4_spd_man' : 'su4_spm_man') : t(rot ? 'su4_spd' : 'su4_spm'))
      + '</span><b class="mono">' + fmt(calc.value) + '</b>' + (calc.manual
        ? '<button data-act="auto" data-arg="' + a + '">' + t('su4_auto')
          + '</button>' : '<button data-act="override" data-arg="' + a
          + '">' + t('su4_override') + '</button>') + '</div>';
    if (calc.manual) {
      form += this.field(t(rot ? 'su4_spd_man' : 'su4_spm_man'), P
        + '.steps_per_mm_override', { num: true });
    }
    form += '<div class="su-g2">' + this.field(t(rot ? 'su4_vmax_deg'
      : 'su4_vmax'), P + '.max_rate', { num: true }) + this.field(t(rot
      ? 'su4_acc_deg' : 'su4_acc'), P + '.accel', { num: true }) + '</div>'
      + '<p class="muted">' + t('su4_rate') + ': <b class="mono">' + rate
      + ' /s</b></p>';
    if (aux) {
      form += this.field(t(rot ? 'su4_backlash_deg' : 'su4_backlash'), P
        + '.backlash', { num: true });
      if (!rot) {
        form += '<div class="su-g2">' + this.field(t('su4w_min'), P
          + '.travel_min', { num: true }) + this.field(t('su4w_max'), P
          + '.travel_max', { num: true }) + '</div>';
      }
      form += this.chips(t('su4_home'), P + '.home', [
        ['none', t('su4_home_none')], ['min', t('su8_min')],
        ['max', t('su8_max')]]);
      if (ax.home !== 'none') form += this.msg('ok', t('su4_home_es'));
    }
    form += this.portOptions(a, t('su4_port'), 0);
    if (ax.motors === 2 && !aux) {
      form += this.portOptions(a, t('su4_port2'), 1);
      form += this.chips(t('su4_sq'), P + '.squaring.enabled', [
        [true, t('su_yes')], [false, t('su_no')]]);
      if (ax.squaring.enabled) {
        form += this.field(t('su4_sqmax'), P + '.squaring.max_diff',
          { num: true });
      }
    }
    for (const c of W.portConflicts(s)) {
      if (c.owners.some((o) => o.startsWith(label))) {
        form += this.msg('err', sub(t('v_conflict'), c));
      }
    }
    return { form, art: this.art(boardSvg(b, hi, true, this.roleLabels(
      W.slotRoles(s))), t('su4_diag')) };
  }

  step5() { return this.axisForm('x'); }
  step6() { return this.axisForm('y'); }
  step7() { return this.axisForm('z'); }

  // ---- the list of axes (step 8 and Settings -> Axes) ----------------
  // Every axis with a motor is one card: its output, its direction, edit,
  // remove. "+ Add axis" gives an output a job without going back to the
  // board step. Parallel motors (X2, Y2, Z2, A2) follow their main axis.
  roleOptName(r) {
    if (r === 'lin') return t('su3r_lin');
    if (r === 'rot') return t('su3r_rot');
    if (r === 'a') return t('su3r_a');
    if (r === 'a2') return t('su3r_a2');
    return r.length === 2 ? r.toUpperCase() + ' (' + t('su3r_second') + ')'
      : t('su8l_axis') + ' ' + r.toUpperCase();
  }

  openAdd() {
    const b = this.cat.boards[this.s.board];
    const free = W.freeOutputs(this.s, b);
    const first = W.addableRoles(this.s).find((r) => !r.why);
    this.adding = { role: first ? first.role : 'lin', slot: free[0] || '',
      name: '', err: '' };
    this.render();
  }

  doAdd() {
    const ad = this.adding;
    if (!ad) return;
    const b = this.cat.boards[this.s.board];
    const inp = this.el.querySelector('[data-addname]');
    const name = inp ? inp.value : ad.name;
    const aux = ad.role === 'lin' || ad.role === 'rot';
    const taken = aux && W.auxKeys(this.s).some((k) => W.axisLabel(this.s, k)
      .toLowerCase() === name.trim().toLowerCase());
    if (aux && !name.trim()) { ad.name = name; ad.err = t('su8l_noname'); }
    else if (taken) { ad.name = name; ad.err = t('su8l_dupname'); }
    else {
      const why = W.addAxis(this.s, b, ad.role, ad.slot, name);
      if (why) ad.err = t('su8l_e_' + why);
      else {
        this.adding = null;
        this.persist();
        this.render();
        return;
      }
    }
    this.render();
  }

  // The preset "My machine": the axes of the 3D model on M1..M6
  async applyPreset() {
    const s = this.s;
    if (W.axisEntries(s).some((e) => e.kind !== 'main' || s.axes[e.axis]
        .ports[0]) && !(await this.ctx.confirmBox(t('su8l_preset_q')))) return;
    if (!s.board) { s.board = W.MY_MACHINE.board; this.resetPorts(); }
    const r = W.applyMyMachine(s, this.cat.boards[s.board]);
    this.err = r ? t('su8l_preset_slots') : '';
    this.adding = null;
    this.persist();
    this.render();
  }

  presetHtml() {
    return '<div class="su-preset"><button data-act="ax-preset" id="ax-preset">'
      + t('su8l_preset') + '</button><span class="muted">' + t('su8l_preset_h')
      + '</span></div>';
  }

  async removeAx(slot) {
    const roles = W.slotRoles(this.s);
    const r = roles[slot];
    if (!r) return;
    const label = this.roleName(r, slot);
    if (!(await this.ctx.confirmBox(sub(t('su8l_rm_q'), { axis: label,
      port: slot })))) return;
    if (W.removeAxis(this.s, slot)) return;
    if (this.s.axis8 && !this.s.axes[this.s.axis8]) this.s.axis8 = '';
    this.persist();
    this.render();
  }

  axCard(e, b) {
    const s = this.s;
    const roles = W.slotRoles(s);
    const free = W.freeOutputs(s, b);
    const ax = s.axes[e.axis];
    const par = e.kind === 'parallel';
    const k = par ? 1 : 0;
    const inv = W.dirInvert(ax, k);
    const path = 'axes.' + e.axis + (par ? '.invert2' : '.invert');
    const outs = [e.slot].concat(free).map((id) => '<option value="'
      + this.esc(id) + '"' + (id === e.slot ? ' selected' : '') + '>'
      + this.esc(id) + '</option>').join('');
    const main = e.kind === 'main';
    const edit = !par && e.axis === s.axis8;
    const stepOf = { x: 5, y: 6, z: 7 }[e.axis];
    let h = '<div class="su-axc' + (edit ? ' open' : '') + '" data-axslot="'
      + this.esc(e.slot) + '"><div class="su-axh"><b>' + this.esc(e.label)
      + '</b><small class="muted">' + this.esc(this.roleOptName(e.role))
      + '</small></div><div class="su-axo"><label>' + t('su8l_out')
      + '<select data-axmove="' + this.esc(e.slot) + '" aria-label="'
      + this.esc(t('su8l_out') + ' ' + e.label) + '">' + outs
      + '</select></label><span class="su-axd" role="group" aria-label="'
      + this.esc(t('su4_dir') + ' ' + e.label) + '"><button class="su-chip'
      + (!inv ? ' sel' : '') + '" data-set="' + path + '" data-val="false"'
      + ' aria-pressed="' + !inv + '">' + t('su4_normal') + '</button>'
      + '<button class="su-chip' + (inv ? ' sel' : '') + '" data-set="'
      + path + '" data-val="true" aria-pressed="' + inv + '">'
      + t('su4_inv') + '</button></span></div>';
    if (par) {
      h += '<p class="muted su-axn">' + this.esc(sub(t('su8l_inherit'),
        { axis: e.parent.toUpperCase() })) + '</p>';
    }
    h += '<div class="su-axb">';
    if (!par) {
      h += stepOf
        ? '<button data-act="goto" data-arg="' + stepOf + '">'
          + t('su_edit') + '</button>'
        : '<button data-act="' + (edit ? 'ax-edit-close' : 'ax-edit')
          + '" data-arg="' + this.esc(e.axis) + '" aria-expanded="' + edit
          + '">' + (edit ? t('su8l_edit_close') : t('su_edit')) + '</button>';
    }
    h += '<button data-act="ax-remove" data-arg="' + this.esc(e.slot) + '"'
      + (main ? ' disabled title="' + this.esc(t('su8l_main')) + '"' : '')
      + '>' + t('su8l_rm') + '</button></div>';
    return h + '</div>';
  }

  addPanel(b) {
    const ad = this.adding;
    const s = this.s;
    const free = W.freeOutputs(s, b);
    const aux = ad.role === 'lin' || ad.role === 'rot';
    const opts = W.addableRoles(s).map((r) => '<option value="' + r.role
      + '"' + (r.role === ad.role ? ' selected' : '') + (r.why ? ' disabled'
        : '') + '>' + this.esc(this.roleOptName(r.role) + (r.why === 'held'
        ? ' — ' + t('su8l_held') : r.why === 'needs' ? ' — ' + sub(t(
          'su8l_needs'), { axis: r.role[0].toUpperCase() }) : ''))
      + '</option>').join('');
    const outs = free.map((id) => '<option value="' + this.esc(id) + '"'
      + (id === ad.slot ? ' selected' : '') + '>' + this.esc(id)
      + '</option>').join('');
    return '<div class="su-axadd" role="group" aria-label="' + this.esc(t(
      'su8l_add')) + '"><div class="su-g2"><div class="su-f"><label>'
      + t('su8l_role') + '</label><select data-add="role">' + opts
      + '</select></div><div class="su-f"><label>' + t('su8l_out')
      + '</label><select data-add="slot">' + outs + '</select></div></div>'
      + (aux ? '<div class="su-f"><label>' + t('su3r_name') + '</label>'
        + '<input data-addname maxlength="24" value="' + this.esc(ad.name)
        + '" placeholder="' + this.esc(t('su3r_name')) + '"></div>' : '')
      + (ad.err ? this.msg('err', ad.err) : '')
      + '<div class="row"><button class="su-go2 grow" data-act="ax-add-do">'
      + t('su8l_do') + '</button><button data-act="ax-add-cancel">'
      + t('su8l_cancel') + '</button></div></div>';
  }

  // The axes: list, counter, add button, the form of the opened axis
  step8() {
    const s = this.s;
    const b = this.cat.boards[s.board];
    const only = this.axesOnly;
    let form = '<h2>' + t('su8l_h') + '</h2>';
    if (!b) {
      return { art: this.art(this.ctx.plasmaSvg(), ''), form: form
        + '<p>' + t('su8l_noboard') + '</p>' + this.presetHtml()
        + '<button data-act="goto" data-arg="3">' + t('su8x_goto')
        + '</button>',
      footer: only ? this.axesFooter(true) : '' };
    }
    const n = W.slotCount(b);
    form += this.presetHtml();
    if (!n) form += this.msg('warn', t('su3r_nomap'));
    const used = W.usedOutputs(s, b);
    form += '<div class="su-count" role="status"><b>' + sub(t('su8l_count'),
      { used, n }) + '</b><span class="su-cbar" aria-hidden="true"><i '
      + 'style="width:' + (n ? used / n * 100 : 0) + '%"></i></span></div>'
      + '<div class="su-axl">' + W.axisEntries(s).map((e) => this.axCard(e, b))
        .join('') + '</div>';
    if (!W.axisEntries(s).length) form += '<p class="muted">' + t('su8l_none')
      + '</p>';
    else form += '<p class="muted su-axn">' + t('su8l_main') + '</p>';
    const full = n > 0 && used >= n;
    if (this.adding) form += this.addPanel(b);
    else {
      form += '<div class="row"><button class="su-go2" data-act="ax-add"'
        + (full || !n ? ' disabled' : '') + '>' + t('su8l_add') + '</button>'
        + '</div>' + (full ? '<p class="muted">' + sub(t('su8l_full'), { n })
          + '</p>' : '');
    }
    for (const c of W.portConflicts(s)) {
      form += this.msg('err', sub(t('v_conflict'), c));
    }
    if (only && this.saved) {
      form += this.msg('ok', t('su10_save_ok') + ' ' + (this.saved.backup
        || '–')) + (this.saved.restarted ? this.msg('ok', t(
        'su10_restarted')) : '<button data-act="restart"' + (this.busy
        === 'restart' ? ' disabled' : '') + '>' + t('su10_restart')
        + '</button>');
    }
    // the open axis (A or an auxiliary one): its whole form
    const keys = W.driveAxes(s).filter((x) => x === 'a' || /^u_/.test(x));
    if (s.axis8 && keys.includes(s.axis8)) {
      const f = this.axisForm(s.axis8);
      form += '<div class="su-axedit">' + f.form
        + this.msg('warn', t('su8x_manual')) + '</div>';
      return { art: f.art, form, footer: only ? this.axesFooter() : '' };
    }
    const hi = Object.keys(W.slotRoles(s)).map((p) => 'motor:' + p);
    return { art: this.art(boardSvg(b, hi, false, this.roleLabels(
      W.slotRoles(s))), t('su3_diag')), form,
    footer: only ? this.axesFooter() : '' };
  }

  // Footer of the axes-only mode: close, use in the simulation / summary
  axesFooter(noBoard) {
    if (noBoard) {
      return '<button class="su-back" data-act="close">' + t('su8l_close')
        + '</button>';
    }
    const errs = W.validate(this.s, this.cat).filter((p) => p.level === 'err');
    const sim = this.ctx.isSim && this.ctx.isSim();
    let h = '<button class="su-back" data-act="close">' + t('su8l_close')
      + '</button>';
    if (sim) {
      h += '<button class="su-go" data-act="use-sim"' + (errs.length
        || this.busy === 'save' ? ' disabled' : '') + '>' + t('su10_use_sim')
        + '</button>';
    } else {
      h += '<button class="su-go" data-act="ax-summary">' + t('su8l_to_sum')
        + ' →</button>';
    }
    return h;
  }

  step9() {
    const s = this.s;
    // axes with end switches: X Y Z and those auxiliary axes that home
    const homing = W.driveAxes(s).filter((x) => x !== 'a'
      && (!/^u_/.test(x) || s.axes[x].home !== 'none'));
    s.es_axis = s.es_axis && homing.includes(s.es_axis) ? s.es_axis : 'x';
    const a = s.es_axis;
    const ax = s.axes[a];
    const es = ax.es;
    const b = this.cat.boards[s.board];
    const ins = ((b && b.inputs) || []).map((i) => [i.id, i.id]);
    const sel = (path, cur) => '<div class="su-f"><label>' + (path.endsWith(
      'port2') ? t('su8_port2') : t('su8_port')) + '</label><select '
      + 'data-bind="' + path + '"><option value="">–</option>'
      + ins.map(([v, n]) => '<option value="' + v + '"' + (cur === v
        ? ' selected' : '') + '>' + n + '</option>').join('')
      + '</select></div>';
    let form = '<h2>' + t('su8_h') + '</h2><div class="su-f"><div '
      + 'class="su-chips">' + homing.map((x) => '<button '
      + 'class="su-chip' + (x === a ? ' sel' : '') + '" data-set="es_axis" '
      + 'data-val="' + x + '">' + this.esc(W.axisLabel(s, x)) + '</button>')
      .join('')
      + '</div></div>'
      + '<div class="su-g2">' + this.select(t('su8_type'), 'axes.' + a
        + '.es.kind', [['mech', t('su8_mech')], ['npn', t('su8_npn')],
          ['pnp', t('su8_pnp')], ['optical', t('su8_opt')],
          ['sensorless', t('su8_sless')]])
      + this.select('NO / NC', 'axes.' + a + '.es.contact',
        [['nc', t('su8_nc')], ['no', t('su8_no')]]) + '</div>'
      + this.chips(t('su8_dir'), 'axes.' + a + '.es.dir', [
        ['min', t('su8_min')], ['max', t('su8_max')]])
      + '<div class="su-g2">' + this.field(t('su8_speed'), 'axes.' + a
        + '.es.speed', { num: true }) + this.field(t('su8_retract'), 'axes.'
        + a + '.es.retract', { num: true }) + '</div>';
    if (es.kind !== 'sensorless') {
      form += sel('axes.' + a + '.es.port', es.port)
        + this.field(t('su8_pin'), 'axes.' + a + '.es.pin', { ph: 'PF4' });
      if (ax.motors === 2) {
        form += sel('axes.' + a + '.es.port2', es.port2) + this.field(
          t('su8_pin'), 'axes.' + a + '.es.pin2', { ph: 'PF3' });
      }
    }
    if (es.kind === 'npn' || es.kind === 'pnp') {
      form += this.msg('warn', t('su8_volt'));
    }
    for (const p of W.validate(s, this.cat)) {
      if (p.step === W.STEP.limits && p.args && p.args.axis
          === W.axisLabel(s, a)) {
        form += this.msg(p.level === 'err' ? 'err' : 'warn',
          sub(t(p.key), p.args));
      }
    }
    if (a === 'z') {
      form += this.chips(t('su8_probe'), 'z.probe', [
          ['floating', t('su8_float')], ['ohmic', t('su8_ohmic')],
          ['other', t('su8_other')]])
        + sel('z.probe_port', s.z.probe_port)
        + this.field(t('su8_poff'), 'z.probe_offset', { num: true });
    }
    const hi = [];
    if (es.port) hi.push('in:' + es.port);
    return { form, art: this.art(boardSvg(b, hi, true), t('su4_diag')) };
  }

  step10() {
    const s = this.s;
    const b = this.cat.boards[s.board];
    const outs = ((b && b.outputs) || []).map((o) => [o.id, o.id]);
    const ins = ((b && b.inputs) || []).map((o) => [o.id, o.id]);
    const sel = (label, path, opts, cur) => '<div class="su-f"><label>'
      + label + '</label><select data-bind="' + path + '"><option value="">'
      + '–</option>' + opts.map(([v, n]) => '<option value="' + v + '"'
        + (cur === v ? ' selected' : '') + '>' + n + '</option>').join('')
      + '</select></div>';
    const p = s.plasma;
    let form = '<h2>' + t('su9_h') + '</h2>'
      + sel(t('su9_torch'), 'plasma.torch', outs, p.torch)
      + this.field('pin', 'plasma.torch_pin', { ph: 'PF7' })
      + sel(t('su9_arc'), 'plasma.arc_ok', ins, p.arc_ok)
      + this.field('pin', 'plasma.arc_ok_pin', { ph: 'PG1' })
      + this.chips(t('su9_arc_inv'), 'plasma.arc_ok_invert', [
        [true, t('su_yes')], [false, t('su_no')]])
      + sel(t('su9_thc'), 'plasma.thc', ins, p.thc)
      + sel(t('su9_lift'), 'plasma.lifter', outs, p.lifter);
    const conf = W.portConflicts(s);
    form += conf.length ? conf.map((c) => this.msg('err', sub(t('v_conflict'),
      c))).join('') : this.msg('ok', t('su9_ok'));
    form += '<p class="muted">' + t('su9_prep') + '</p>';
    const hi = [];
    if (p.torch) hi.push('out:' + p.torch);
    if (p.arc_ok) hi.push('in:' + p.arc_ok);
    if (p.thc) hi.push('in:' + p.thc);
    return { form, art: this.art(boardSvg(b, hi, false), '') };
  }

  step11() {
    const s = this.s;
    const b = this.cat.boards[s.board];
    const g = this.generated();
    const probs = W.validate(s, this.cat);
    const errs = probs.filter((p) => p.level === 'err');
    const roles = W.slotRoles(s);
    const rows = [
      [t('su2_h'), t('mt_' + s.machine), 2],
      [t('su3_h'), b ? b.name : '–', 3],
      [t('su3r_h'), Object.keys(roles).length ? Object.entries(roles).map(
        ([slot, r]) => slot + ' ' + this.roleName(r, slot, true)).join(' · ')
        : '–', 3],
      [t('su4w_h'), ['x', 'y', 'z'].map((a) => a.toUpperCase() + ' '
        + fmt(s.axes[a].travel_min) + '…' + fmt(s.axes[a].travel_max))
        .join(', '), W.STEP.workspace]].concat(W.driveAxes(s).map((a) => {
      const ax = s.axes[a];
      const rot = W.isRotary(ax);
      return [W.axisLabel(s, a), ax.driver + ' · ' + fmt(W.axisSteps(ax)
        .value) + (rot ? ' st/°' : ' st/mm') + (rot ? '' : ' · ' + fmt(
        ax.travel_max - ax.travel_min) + ' mm'),
      { x: 5, y: 6, z: 7 }[a] || 8, a];
    })).concat([[t('su8_h'), W.driveAxes(s).filter((a) => a !== 'a'
      && (!/^u_/.test(a) || s.axes[a].home !== 'none')).map((a) => W
      .axisLabel(s, a) + ' ' + s.axes[a].es.kind + '/' + s.axes[a].es.contact)
      .join(', ') || '–', W.STEP.limits],
    [t('su9_h'), [s.plasma.torch || s.plasma.torch_pin || '–',
      s.plasma.arc_ok || s.plasma.arc_ok_pin || '–'].join(' · '),
      W.STEP.periph]]);
    let form = '<h2>' + t('su10_h') + '</h2><div class="su-sum">'
      + rows.map(([a, v, st, ax]) => '<div class="su-sumc"><span><small class='
        + '"muted">' + this.esc(a) + '</small><b>' + this.esc(v) + '</b>'
        + '</span><button data-act="goto" data-arg="' + st + '"'
        + (ax ? ' data-ax="' + this.esc(ax) + '"' : '') + ' aria-label="'
        + this.esc(t('su_edit') + ': ' + a) + '">'
        + t('su_edit') + '</button></div>').join('') + '</div>';
    if (errs.length) {
      form += '<h3>' + t('su10_probs') + '</h3><div class="su-probs">'
        + errs.map((p) => '<div class="su-msg err" role="alert"><b>'
          + icon('warn') + '</b>'
          + '<span>' + this.esc(sub(t(p.key), p.args)) + '</span>'
          + (p.step ? '<button data-act="goto" data-arg="' + p.step + '">'
            + t('su10_goto') + ' ' + p.step + '</button>' : '')
          + '</div>').join('') + '</div>';
    }
    for (const p of probs.filter((x) => x.level === 'warn')) {
      form += this.msg('warn', sub(t(p.key), p.args))
        + (p.key === 'v_ws_default' ? '<button data-act="goto" data-arg="'
          + p.step + '">' + t('su_edit') + ': ' + t('su4w_h') + '</button>'
          : '');
    }
    const sim = this.ctx.isSim && this.ctx.isSim();
    if (sim) {
      // the machine here is a simulation: the config of a real board must
      // not replace it
      form += this.msg('warn', t('su10_sim'))
        + '<div class="row su-save"><button data-act="copy">'
        + t('su10_copy') + '</button><button class="grow su-go2" '
        + 'data-act="use-sim"' + (errs.length || this.busy === 'save'
          ? ' disabled' : '') + '>' + t('su10_use_sim') + '</button></div>';
    } else {
      form += '<div class="row su-save"><button data-act="copy">'
        + t('su10_copy') + '</button>'
        + '<button class="grow su-go2" data-act="save-cfg"' + (errs.length
          || this.busy === 'save' ? ' disabled' : '') + '>'
        + t('su10_save') + '</button></div>';
    }
    if (this.saved) {
      form += this.msg('ok', t('su10_save_ok') + ' ' + (this.saved.backup
        || '–')) + (this.saved.restarted ? this.msg('ok', t('su10_restarted'))
        : '<button data-act="restart"' + (this.busy === 'restart'
          ? ' disabled' : '') + '>' + t('su10_restart') + '</button>');
    }
    if (g.file === 'config.yaml') form += this.msg('warn', t('su10_no_core'));
    const cfgView = '<details class="fw-det"><summary>' + t('su10_cfg')
      + ': ' + g.file + '</summary><pre class="su-pre" tabindex="0">'
      + this.esc(g.text) + '</pre></details>';
    return { form, art: this.art(boardSvg(b, [], false), t('su10_conn'))
      + cfgView, label: t('su_next') };
  }

  // Connect the control board (e.g. BTT Manta M8P v2) and write firmware
  step12() {
    const s = this.s;
    const b = this.cat.boards[s.board];
    const uart = !!(b && b.firmware && b.firmware.uart);
    const mode = uart && s.fw_link === 'uart' ? 'uart' : 'usb';
    let form = '<h2>' + t('su11b_h') + '</h2>';
    if (this.mcuStale) {
      form += this.msg('warn', t('su12_stale')) + '<button data-act='
        + '"mcu-patch">' + t('su12_patch') + '</button>';
    }
    if (uart) {
      form += this.chips(t('su11u_link'), 'fw_link', [
        ['usb', t('su11u_usb')], ['uart', t('su11u_uart')]]);
    }
    if (mode === 'uart') {
      return { form: form + this.fwUartHtml(b), art: this.art(
        this.wiringSvg(), '') + this.fwUartAside(), label: t('su_next') };
    }
    form += '<ol class="su-list">'
      + '<li>' + t('su11b_1') + '</li><li>' + t('su11b_2') + '</li>'
      + '<li>' + t('su11b_3') + '</li><li>' + t('su11b_4') + '</li></ol>'
      + this.msg('warn', t('su11b_safe'))
      + (s.board === 'manta_m8p_v2' ? this.msg('warn', t('su11b_m8p'))
        : '');
    // firmware (Unimo Core boards)
    if (b && b.backend === 'core' && ['stm32', 'rp2040'].includes(b.family)) {
      form += this.fwUsbHtml(b);
    } else {
      form += this.msg('warn', t('su11b_nofw'));
    }
    return { form, art: this.art('<div class="su-usb">USB</div>'
      + boardSvg(b, [], false), t('su10_conn')), label: t('su_next') };
  }

  // Common: steps with state, one progress bar with the name of the phase
  // (0-100 %), the raw output only under "Details"
  fwStateHtml() {
    const fw = this.fw;
    const uart = this.s.fw_link === 'uart';
    const built = ['built', 'flashing', 'done'].includes(fw.state)
      || (fw.state === 'error' && fw.wasBuilt);
    const linked = uart ? !!(fw.probe && fw.probe.ok) : fw.dfu.length > 0;
    const phase = fw.phase || '';
    const writing = fw.state === 'flashing';
    const steps = [
      [t('fwp_s_compile'), fw.state === 'building' ? 'now' : (built ? 'done'
        : ''), built ? t('fwp_done') : ''],
      [t(uart ? 'fwp_s_link_uart' : 'fwp_s_link_dfu'), linked ? 'done'
        : (built && !writing && fw.state !== 'done' ? 'now' : ''),
      linked ? t('fwp_linked') : ''],
      [t('fwp_s_write'), writing && ['write', ''].includes(phase) ? 'now'
        : (fw.state === 'done' || (writing && phase) ? 'done' : ''), ''],
      [t('fwp_s_verify'), writing && ['verify', 'start'].includes(phase)
        ? 'now' : (fw.state === 'done' ? 'done' : ''), '']];
    if (fw.state === 'error') {
      const at = steps.findIndex((x) => x[1] === 'now');
      if (at >= 0) steps[at][1] = 'err';
    }
    let form = '<div class="fw-steps">' + steps.map(([n, c, note], k) =>
      '<div class="fw-step ' + c + '"><span class="dot">' + (c === 'done'
        ? icon('check') : k + 1) + '</span><span class="grow">' + n + '</span>'
      + (note ? '<small>' + this.esc(note) + '</small>' : '') + '</div>')
      .join('') + '</div>';
    const active = ['building', 'flashing'].includes(fw.state);
    if (active || fw.state === 'done') {
      const pct = active ? Math.max(0, Math.min(100, fw.progress || 0)) : 100;
      form += '<div class="fw-prog"><div class="head"><b>'
        + t('fwp_ph_' + (active ? (phase || (fw.state === 'building'
          ? 'prepare' : 'write')) : 'done')) + '</b><span class="pct">' + pct
        + ' %</span></div><div class="su-bar" role="progressbar" '
        + 'aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct
        + '"><i style="width:' + pct + '%"></i></div><div class="foot"><span>'
        + '0 %</span><span style="flex:1"></span><span>100 %</span></div>'
        + (writing ? this.msg('warn', t('su10_fw_warn')) : '')
        + this.fwDetails() + '</div>';
    }
    if (fw.state === 'error') {
      form += this.msg('err', t('su10_fw_fail') + ': '
        + (fw.log || '').split('\n').filter(Boolean).pop()) + this.fwDetails();
    }
    // A write that failed or was cancelled can leave the board in the
    // bootloader: tell what to do
    if ((fw.state === 'error' && fw.tried) || fw.cancelled) {
      form += this.msg('warn', t('su_fw_boot'));
    }
    return form;
  }

  fwDetails() {
    const fw = this.fw;
    if (!fw.log) return '';
    // <details> keeps its open state across renders (see render())
    return '<details class="fw-det"' + (this.fwOpen ? ' open' : '')
      + ' data-fwdet><summary>' + t('fwp_details') + '</summary>'
      + '<pre class="su-pre small">' + this.esc(fw.log.slice(-1500))
      + '</pre></details>';
  }

  fwUsbHtml(b) {
    const fw = this.fw;
    const s = this.s;
    let form = '<h3>' + t('su10_fw') + '</h3><p>' + t('su10_fw_p') + '</p>'
      + this.msg('warn', t('su10_fw_dfu'))
      + '<div class="row"><button data-act="fw-build"' + (fw.state
        === 'building' ? ' disabled' : '') + '>' + t('su10_fw_build')
      + '</button><button data-act="fw-scan">' + t('su10_fw_scan')
      + '</button><button class="su-go2" data-act="fw-flash"'
      + (fw.state === 'built' && fw.dfu.length ? '' : ' disabled') + '>'
      + t('su10_fw_flash') + '</button></div><p class="muted">'
      + t('su10_fw_dev') + ' ' + (fw.dfu.length ? fw.dfu.map((d) => this
        .esc(d.name || d.id)).join(', ') : t('su10_fw_nodev')) + '</p>'
      + this.fwStateHtml();
    if (fw.state === 'error') {
      form += '<p>' + t('su10_fw_hint') + '</p><button data-act="fw-flash">'
        + t('su10_fw_retry') + '</button>';
    }
    form += '<p class="muted">' + t('su10_sd') + '</p>'
      + '<div class="row"><button data-act="serial">'
      + t('su10_serial_find') + '</button><span class="mono">'
      + this.esc(s.mcu_serial || (fw.serial.length ? t('su10_serial_none')
        : '–')) + '</span></div>';
    return form;
  }

  // Board without CM4 on an external Raspberry Pi: UART + stm32flash.
  // Left: the actions and the progress, right: the how-to (see fwUartAside)
  fwUartHtml(b) {
    const fw = this.fw;
    const probe = fw.probe || {};
    const built = fw.state === 'built' || fw.state === 'done';
    const busy = ['building', 'flashing'].includes(fw.state);
    let form = this.msg('warn', t('su11u_erase')) + this.fwStateHtml()
      + '<div class="row fw-actions"><button data-act="fw-build"'
      + (busy ? ' disabled' : '') + '>' + t('su10_fw_build') + '</button>'
      + '<button data-act="fw-probe"' + (this.busy === 'probe' || busy
        ? ' disabled' : '') + '>' + t('su11u_probe') + '</button>'
      + '<button class="su-go2" data-act="fw-flash"' + (built && probe.ok
        && !busy ? '' : ' disabled') + '>' + t('su10_fw_flash')
      + '</button></div>';
    if (probe.ok) form += this.msg('ok', t('su11u_probe_ok') + ' '
      + (probe.text || '').split('\n').filter(Boolean).slice(-1)[0]);
    else if (probe.err) form += this.msg('err', t('su11u_probe_fail') + ': '
      + this.esc(probe.err));
    form += '<p class="muted">' + t('su11u_flash_hint') + '</p>'
      + this.msg('ok', t('su11u_cfg').replace('%dev%', b.firmware.uart.device
        || '/dev/ttyAMA0').replace('%baud%', b.firmware.uart.baud || 250000));
    return form;
  }

  // The how-to next to the wiring drawing, short
  fwUartAside() {
    const li = (keys) => '<ol class="fw-how">' + keys.map((k) => '<li>'
      + t(k) + '</li>').join('') + '</ol>';
    return '<h3>' + t('su11u_h1') + '</h3>' + li(['su11u_w1', 'su11u_w2',
      'su11u_w3']) + '<p class="warn-note">' + t('su11u_w4') + '</p>'
      + '<h3>' + t('su11u_h2') + '</h3><pre class="su-pre small">~/unified-'
      + 'machine-control/scripts/enable-pi-uart.sh &amp;&amp; sudo reboot'
      + '</pre><h3>' + t('su11u_h4') + '</h3>' + li(['su11u_b2', 'su11u_b3',
        'su11u_b4']);
  }

  // Own drawing: Pi header pins 6, 8, 10 to the TFT header of the board
  wiringSvg() {
    const L = (x, y, text, cls) => '<text x="' + x + '" y="' + y
      + '" class="' + (cls || 'ts') + '" font-size="11" fill="currentColor">'
      + text + '</text>';
    const pin = (y, label) => '<circle cx="118" cy="' + y + '" r="5" fill='
      + '"var(--accent)"/>' + L(20, y + 4, label);
    const tft = (y, label, on) => '<circle cx="232" cy="' + y + '" r="5" '
      + 'fill="' + (on ? 'var(--accent)' : 'var(--ctrl)') + '"/>' + L(246,
      y + 4, label);
    return '<svg viewBox="0 0 330 190" role="img" aria-label="'
      + t('su11u_art') + '" style="color:var(--text)">'
      + '<rect x="6" y="22" width="124" height="130" rx="8" fill="none" '
      + 'stroke="var(--ctrl)" stroke-width="1.5"/>'
      + '<rect x="220" y="22" width="106" height="150" rx="8" fill="none" '
      + 'stroke="var(--ctrl)" stroke-width="1.5"/>'
      + L(10, 15, 'Raspberry Pi 4') + L(224, 15, 'Manta M8P v2 – TFT')
      + pin(52, 'pin 6 GND') + pin(88, 'pin 8 GPIO14 TX')
      + pin(124, 'pin 10 GPIO15 RX')
      + tft(40, '+5V ×', false) + tft(70, 'GND', true)
      + tft(100, 'PA9 (TX)', true) + tft(130, 'PA10 (RX)', true)
      + tft(160, 'Reset', false)
      + '<path d="M123 52 L227 70" stroke="var(--accent)" stroke-width="2" '
      + 'fill="none"/><path d="M123 88 L227 130" stroke="var(--accent)" '
      + 'stroke-width="2" fill="none"/><path d="M123 124 L227 100" '
      + 'stroke="var(--accent)" stroke-width="2" fill="none"/></svg>';
  }

  step13() {
    const s = this.s;
    const homing = W.activeAxes(s).every((a) => s.axes[a].es.port
      || s.axes[a].es.pin || s.axes[a].es.kind === 'sensorless');
    const form = '<h2>' + t('su11_h') + '</h2>'
      + (this.online === undefined ? '' : this.msg(this.online ? 'ok'
        : 'warn', this.online ? t('su11_online') : t('su11_offline')))
      + '<button data-act="check">' + t('su11_check') + '</button>'
      + this.msg(homing ? 'ok' : 'warn', homing ? t('su11_home_ok')
        : t('su11_home_no')) + '<p class="muted">' + t('su11_cfg') + '</p>';
    return { form, art: this.art(this.ctx.plasmaSvg(), ''),
      label: t('su11_finish') };
  }
}
