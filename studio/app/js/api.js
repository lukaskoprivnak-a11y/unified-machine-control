// Unimo Studio: API client (Moonraker JSON-RPC over websocket)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

import { t } from './i18n.js';

const RETRY_MS = 2000;
// A tablet that was in the background, or a weak WiFi, can leave a
// websocket that looks open but carries nothing: a heartbeat call finds
// it, closes it and connects again, so requests do not hang silently
const BEAT_MS = 5000;              // heartbeat period
const BEAT_TIMEOUT_MS = 6000;      // no answer this long = connection dead
// The backup before an update keeps a small computer busy for a while
const BEAT_PATIENT_MS = 30000;

// The connection ended before the answer came: nobody knows whether the
// server did what was asked
export class ConnectionLost extends Error {}

// The answer of the server to a call that needs a login (either role)
export function needsLogin(msg) {
  return String(msg).includes('Log in with a PIN to do this');
}

export class Api extends EventTarget {
  constructor() {
    super();
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.status = {};
    this.objects = [];
    this.settings = {};
    this.info = {};
    this.serverInfo = {};
    this.patient = false;        // longer heartbeat (backup before an update)
    this.connected = false;
    this.wsId = null;              // websocket id, ties HTTP calls to it
    this.offlineSince = null;      // ms timestamp of the last drop
    this.retryAt = null;           // next connection attempt (ms)
    this.lastRx = 0;               // last message from the server (ms)
    this.retryTimer = null;
    this.beatTimer = null;
    this.beatBusy = false;
    const wake = () => {
      if (document.visibilityState === 'hidden') return;
      if (!this.connected) this.reconnectNow();
      else this.beat();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', wake);
      window.addEventListener('pageshow', wake);
      window.addEventListener('online', wake);
    }
  }

  url() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return proto + '//' + location.host + '/websocket';
  }

  connect() {
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retryAt = null;
    const ws = new WebSocket(this.url());
    this.ws = ws;
    ws.onopen = () => {
      if (ws !== this.ws) return;
      this.connected = true;
      this.offlineSince = null;
      this.lastRx = Date.now();
      this.wsId = null;
      this.call('server.websocket.id').then((r) => {
        this.wsId = r.websocket_id;
        this.emit('wsid', this.wsId);
      }).catch(() => {});
      this.emit('connection', true);
      this.startup();
      clearInterval(this.beatTimer);
      this.beatTimer = setInterval(() => this.beat(), BEAT_MS);
    };
    ws.onclose = () => {
      if (ws !== this.ws) return;
      this.dropped();
    };
    ws.onmessage = (ev) => {
      if (ws !== this.ws) return;
      this.lastRx = Date.now();
      this.onMessage(JSON.parse(ev.data));
    };
  }

  // The connection is gone: fail what waits, try again shortly
  dropped() {
    const was = this.connected || this.offlineSince === null;
    this.connected = false;
    clearInterval(this.beatTimer);
    this.beatTimer = null;
    if (this.offlineSince === null) this.offlineSince = Date.now();
    for (const p of this.pending.values()) {
      p.reject(new ConnectionLost(t('conn_lost')));
    }
    this.pending.clear();
    if (was) this.emit('connection', false);
    clearTimeout(this.retryTimer);
    this.retryAt = Date.now() + RETRY_MS;
    this.retryTimer = setTimeout(() => this.connect(), RETRY_MS);
    this.emit('retry', this.retryAt);
  }

  // Drop the current socket (if any) and connect at once
  reconnectNow() {
    const old = this.ws;
    this.ws = null;
    if (old) {
      old.onopen = old.onclose = old.onmessage = null;
      try { old.close(); } catch (e) { /* already closed */ }
    }
    if (this.connected) this.dropped();
    this.connect();
  }

  // Heartbeat: a small call; no answer in time = dead connection
  async beat() {
    if (!this.connected || this.beatBusy) return;
    this.beatBusy = true;
    const ws = this.ws;
    const timer = setTimeout(() => {
      if (ws === this.ws && this.connected) {
        this.lastError = 'heartbeat';
        this.reconnectNow();
      }
    }, this.patient ? BEAT_PATIENT_MS : BEAT_TIMEOUT_MS);
    try {
      await this.call('server.info');
    } catch (e) { /* the timer or onclose handles it */ }
    clearTimeout(timer);
    this.beatBusy = false;
  }

  emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  onMessage(msg) {
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
      return;
    }
    switch (msg.method) {
      case 'notify_status_update':
        this.merge(msg.params[0]);
        break;
      case 'notify_gcode_response':
        this.emit('gcode', msg.params[0]);
        break;
      case 'notify_klippy_ready':
        this.startup();
        break;
      case 'notify_klippy_shutdown':
      case 'notify_klippy_disconnected':
        this.refreshInfo();
        break;
      case 'notify_studio_access_changed':
        this.emit('access', msg.params && msg.params[0]);
        break;
      case 'notify_studio_mode_changed':
        this.emit('mode', msg.params && msg.params[0]);
        break;
      case 'notify_studio_power_going':
        this.emit('power', msg.params && msg.params[0]);
        break;
      case 'notify_filelist_changed':
        this.emit('files', msg.params[0]);
        break;
    }
  }

  call(method, params) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new ConnectionLost(t('conn_server_short')));
        return;
      }
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject: (e) => {
        if (needsLogin(e.message)) this.emit('login-needed');
        reject(e);
      } });
      this.ws.send(JSON.stringify({ jsonrpc: '2.0', method,
                                    params: params || {}, id }));
    });
  }

  // Emergency stop on both ways at once: a websocket can look open and be
  // dead. Needs no login. Fails only when neither got through.
  emergencyStop() {
    const http = fetch('/printer/emergency_stop', { method: 'POST',
      cache: 'no-store', keepalive: true }).then((r) => {
      if (!r.ok) throw new Error(r.status);
    });
    return Promise.any([this.call('printer.emergency_stop'), http]);
  }

  // Header with the login of this panel for an HTTP request (upload,
  // download of a backup): the API server checks it like a websocket call
  authHeaders() {
    const tok = this.token ? this.token() : '';
    return tok ? { 'X-Studio-Token': tok } : {};
  }

  gcode(script, quiet) {
    if (!quiet) this.emit('sent', script);
    return this.call('printer.gcode.script', { script }).catch((e) => {
      this.emit('gcode', '!! ' + e.message);
      throw e;
    });
  }

  async refreshInfo() {
    try {
      this.info = await this.call('printer.info');
      this.status.webhooks = { state: this.info.state,
                               state_message: this.info.state_message };
      this.emit('status', this.status);
    } catch (e) {
      // The server answers, the core / bridge behind it does not
      if (this.connected) {
        this.status.webhooks = { state: 'disconnected',
                                 state_message: e.message };
        this.emit('status', this.status);
      }
    }
  }

  async startup() {
    try {
      await this.refreshInfo();
      const st = this.info.state;
      if (st !== 'ready' && st !== 'shutdown') {
        setTimeout(() => this.startup(), RETRY_MS);
        return;
      }
      const list = await this.call('printer.objects.list');
      this.objects = list.objects;
      const want = ['webhooks', 'toolhead', 'motion_report', 'gcode_move',
        'print_stats', 'virtual_sdcard', 'machine', 'cnc_motion',
        'cnc_coords', 'cnc_safety', 'cnc_program', 'cnc_probe', 'sim_io',
        'cnc_sheet_map', 'cnc_spindle', 'cnc_coolant', 'cnc_toolchange',
        'cnc_toolhead', 'cnc_resume', 'extruder', 'heater_bed', 'fan', 'idle_timeout',
        'table', 'chuck'];
      // 3D printer: every heater, sensor, fan and filament sensor
      const PREFIX = ['cnc_tool ', 'cnc_axis ', 'plate_stop ', 'temperature_sensor ', 'temperature_fan ',
        'heater_generic ', 'fan_generic ', 'heater_fan ', 'controller_fan ',
        'filament_switch_sensor ', 'filament_motion_sensor '];
      for (const o of this.objects) {
        if (PREFIX.some((p) => o.startsWith(p)) || /^extruder\d+$/.test(o)) {
          want.push(o);
        }
      }
      want.push('bed_mesh', 'z_tilt', 'dual_carriage', 'exclude_object');
      const subs = {};
      for (const o of want) if (this.objects.includes(o)) subs[o] = null;
      const res = await this.call('printer.objects.subscribe',
                                  { objects: subs });
      this.status = {};
      this.merge(res.status);
      const cfg = await this.call('printer.objects.query',
                                  { objects: { configfile: ['settings'] } });
      this.settings = cfg.status.configfile.settings;
      try {
        this.serverInfo = await this.call('server.info');
      } catch (e) { this.serverInfo = {}; }
      this.emit('ready', this);
    } catch (e) {
      setTimeout(() => this.startup(), RETRY_MS);
    }
  }

  merge(diff) {
    for (const [obj, val] of Object.entries(diff)) {
      this.status[obj] = Object.assign(this.status[obj] || {}, val);
    }
    this.emit('status', this.status);
  }

  toolName() {
    return this.objects.find((o) => o.startsWith('cnc_tool ')) || null;
  }
}
