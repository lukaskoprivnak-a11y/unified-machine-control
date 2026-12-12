// Unimo Studio: API client (Moonraker JSON-RPC over websocket)
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.

const RETRY_MS = 2000;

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
    this.connected = false;
    this.wsId = null;              // websocket id, ties HTTP calls to it
  }

  url() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return proto + '//' + location.host + '/websocket';
  }

  connect() {
    this.ws = new WebSocket(this.url());
    this.ws.onopen = () => {
      this.connected = true;
      this.wsId = null;
      this.call('server.websocket.id').then((r) => {
        this.wsId = r.websocket_id;
        this.emit('wsid', this.wsId);
      }).catch(() => {});
      this.emit('connection', true);
      this.startup();
    };
    this.ws.onclose = () => {
      this.connected = false;
      for (const p of this.pending.values()) p.reject(new Error('closed'));
      this.pending.clear();
      this.emit('connection', false);
      setTimeout(() => this.connect(), RETRY_MS);
    };
    this.ws.onmessage = (ev) => this.onMessage(JSON.parse(ev.data));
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
      case 'notify_filelist_changed':
        this.emit('files', msg.params[0]);
        break;
    }
  }

  call(method, params) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('not connected'));
        return;
      }
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ jsonrpc: '2.0', method,
                                    params: params || {}, id }));
    });
  }

  // Query string that ties an HTTP request to this websocket, so the
  // API server checks it with the role logged in on this connection
  connQuery() {
    return this.wsId ? 'connection_id=' + this.wsId : '';
  }

  withConn(url) {
    const q = this.connQuery();
    if (!q) return url;
    return url + (url.includes('?') ? '&' : '?') + q;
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
    } catch (e) { /* reconnect handles it */ }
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
        'cnc_toolhead', 'extruder', 'heater_bed', 'fan', 'idle_timeout'];
      // 3D printer: every heater, sensor, fan and filament sensor
      const PREFIX = ['cnc_tool ', 'temperature_sensor ', 'temperature_fan ',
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
