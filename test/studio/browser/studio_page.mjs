// Browser tests of Unimo Studio: static server, fake API and a page
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The real Studio runs in a real Chromium; only the websocket is replaced
// by a small fake of the API (no core, no machine). Needs playwright-core
// (PLAYWRIGHT_DIR = folder with its node_modules) and a Chrome/Chromium
// (CHROME_PATH, or an installed Google Chrome).
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.md': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf', '.woff2': 'font/woff2',
  '.wasm': 'application/wasm' };

export function serve() {
  const srv = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(
      new URL(req.url, 'http://x').pathname));
    const m = path.match(/^\/studio\/(.*)$/);
    try {
      if (!m) throw new Error('not found');
      const file = m[1].startsWith('branding/') ? join(ROOT, m[1])
        : join(ROOT, 'studio/app', m[1] || 'index.html');
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)]
        || 'application/octet-stream' });
      res.end(data);
    } catch (e) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{"error":{"message":"Not Found"}}');
    }
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

// the type of the task is chosen in the Shapes card (the only switch)
export async function toProfile(page) {
  await page.locator('#cam-body [data-sub=shapes]').tap();
  await page.locator('#cam-body [data-mode=profile]').tap();
  await page.waitForSelector('#cam-body .mode-bar [data-mode=profile].sel');
}

// gl: true = software WebGL (swiftshader) for the tests of the 3D model;
// the others run without it (the page then draws in 2D, which is cheaper)
export async function launch(opt) {
  const base = process.env.PLAYWRIGHT_DIR;
  const require = createRequire(base ? join(base, 'x.js')
    : import.meta.url);
  const { chromium } = require('playwright-core');
  const args = ['--no-sandbox'];
  if (opt && opt.gl) {
    args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist');
  }
  return chromium.launch(Object.assign({ args },
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH }
      : { channel: 'chrome' }));
}

// Runs in the page before Studio: a fake API behind window.WebSocket
/* eslint-disable no-undef */
export function fakeApi(opt) {
  const role = () => (window.fake.admin
    ? { role: 'admin', user: 'Test', logged_in: true }
    : { role: 'operator', user: '', logged_in: false });
  const access = () => Object.assign({ remember: false, setup_mode: false,
    admin_timeout: 0, remaining: null, users: 1 }, role());
  const status = {
    webhooks: { state: 'ready', state_message: '' },
    machine: { type: 'plasma', cnc_mode: true, kinematics: 'cartesian' },
    toolhead: { homed_axes: 'xyz', position: [10, 20, 30, 0],
      axis_minimum: [0, 0, 0, 0], axis_maximum: [2700, 1300, 280, 0] },
    motion_report: { live_position: [10, 20, 30, 0], live_velocity: 0 },
    gcode_move: { speed_factor: 1, speed: 1000,
      gcode_position: [10, 20, 30, 0], homing_origin: [0, 0, 0, 0] },
    print_stats: { state: opt.job ? 'printing' : opt.resume ? 'cancelled'
      : 'standby',
      filename: '', message: '' },
    virtual_sdcard: { progress: 0, is_active: false, file_position: 0 },
    cnc_motion: { state: opt.job ? 'run' : 'idle', feed_override: 100,
      rapid_override: 100 },
    cnc_coords: { active: 'G54', offsets: { G54: [0, 0, 0] },
      wcs: { G54: [0, 0, 0] }, g92: [0, 0, 0], tool: 0, tool_offset: 0 },
    cnc_safety: { state: 'ok', reason: '' },
    cnc_probe: { last_result: {}, probe_count: 0,
      input_verified: opt.probe !== 'unverified' },
    'cnc_tool torch': { phase: 'off', output: 0, material: '' },
    cnc_resume: opt.resume ? { available: true, running: false,
      state: 'stopped', reason: '', position_trusted: true,
      record: opt.resume.record }
      : { available: false, running: false, record: null },
  };
  if (opt.probe === 'none') delete status.cnc_probe;
  // extra axes: rotary A (torch guard) and an auxiliary linear axis
  if (opt.axes) {
    status['cnc_axis a'] = { name: 'a', label: 'A', kind: 'rotary',
      role: 'rotary_a', unit: 'deg', position: 0, moving: false,
      homed: false, zeroed: true, can_home: false, min: null, max: null,
      max_speed: 90, accel: 360, backlash: 0.2, last_stop: '', guard: true,
      geometry: opt.axes === 'machine' ? { axis_y: 625, axis_height: 130,
        table_z: 0, clearance: 15, max_radius: 85, chuck_length: 150,
        chuck_dia: 174, chuck_bore: 174, chuck_x: 2650, chuck_radius: 215,
        gantry: '308:125, 370:230', chuck_parts: '308:2650, 345:2701',
        keepout_gap: 25, keepout: 1, table_x: 2500,
        table_y: 1250 } : { axis_y: 300, axis_height: 100, table_z: 0,
        clearance: 15, max_radius: 40, chuck_length: 150, chuck_dia: 120 },
      keepout_xmax: opt.axes === 'machine' ? 2500 : null,
      profile_radius: 0, radius: 40, clear_z: 155, torch_z: 30,
      align: null, align_points: {} };
    status['cnc_axis feed'] = { name: 'feed', label: 'Feed', kind: 'linear',
      role: 'aux', unit: 'mm', position: 0, moving: false, homed: false,
      zeroed: false, can_home: false, min: 0, max: 500, max_speed: 100,
      accel: 500, backlash: 0, last_stop: '' };
    if (opt.axes === 'machine') {
      status['cnc_axis a'].follower = 'a2';
      delete status['cnc_axis feed'];
      status['cnc_axis posuv_tyce'] = { name: 'posuv_tyce',
        label: 'Posuv tyče', kind: 'linear', role: 'aux', unit: 'mm',
        position: 0, moving: false, homed: false, zeroed: false,
        can_home: false, min: 0, max: 1000, max_speed: 20, accel: 200,
        backlash: 0, last_stop: '', follower: '' };
      status['cnc_axis stol'] = { name: 'stol', label: 'Stôl',
        kind: 'linear', role: 'aux', unit: 'mm', position: 0,
        moving: false, homed: false, zeroed: true, can_home: false,
        min: 0, max: 500, max_speed: 20, accel: 200, backlash: 0,
        last_stop: '', follower: '' };
    }
    // the travel of the axes follows the settings of the steppers
    ['x', 'y', 'z'].forEach((a, i) => {
      const c = (opt.settings || {})['stepper_' + a];
      if (c && c.position_max !== undefined) {
        status.toolhead.axis_maximum[i] = c.position_max;
        status.toolhead.axis_minimum[i] = c.position_min || 0;
      }
    });
    // machine.cfg as the core publishes it: [table], [chuck], [plate_stop N]
    // (opt.machine = { table, chuck, stops, noChuck }; the defaults are a
    // table with the chuck of the axis geometry, as for opt.axes)
    {
      const ax = status['cnc_axis a'];
      const g = ax.geometry;
      const m = opt.machine || {};
      if (m.table !== null) {
        status.table = Object.assign({ size_x: g.table_x || 2500,
          size_y: g.table_y || 1250, grate_z: g.table_z || 0,
          plate_thickness: 3, safe_z: 5, stop_height: 2, stop_margin: 20,
          x_moves: 'torch', y_moves: 'torch' }, m.table || {});
        (m.stops || []).forEach((st, i) => {
          status['plate_stop ' + (i + 1)] = { name: String(i + 1),
            edge: st.edge, position: st.position };
        });
        if (m.chuck !== null && !m.noChuck) {
          status.chuck = Object.assign({ side: 'right', axis_y: g.axis_y,
            axis_z: g.axis_height + (g.table_z || 0), jaw_end: g.chuck_x || 2650,
            max_radius: g.max_radius, work_min_x: 0,
            work_max_x: ax.keepout_xmax || status.table.size_x,
            collision_check: true, keepout_gap: 25 }, m.chuck || {});
          // the geometry the core keeps follows the config
          g.axis_y = status.chuck.axis_y;
          g.axis_height = status.chuck.axis_z - status.table.grate_z;
          g.table_z = status.table.grate_z;
          g.table_x = status.table.size_x;
          g.table_y = status.table.size_y;
          g.chuck_side = status.chuck.side === 'left' ? 1 : 0;
          g.keepout_gap = status.chuck.keepout_gap;
        }
      }
      if (m.axisA === false) {
        delete status['cnc_axis a'];
        delete status.chuck;
      }
    }
    // what the core does with a command of an extra axis (the rules of
    // cnc_axis.py: limits of a linear axis, the torch above the bar)
    window.fakeAxis = (script) => {
      const m = /^CNC_AXIS_(\w+)\s+AXIS=(\w+)(.*)$/.exec(script.trim());
      if (!m) return false;
      const ax = status['cnc_axis ' + m[2]];
      const par = (k) => { const r = new RegExp('\\b' + k + '=(\\S+)')
        .exec(m[3]); return r ? Number(r[1]) : null; };
      const diff = {};
      const tz = status.toolhead.position[2];
      if (ax.guard) ax.torch_z = tz;
      const move = (to) => {
        if (ax.kind === 'linear' && (to < ax.min || to > ax.max)) {
          throw new Error('Os ' + ax.label + ': cieľ mimo rozsahu. || '
            + 'Axis ' + ax.label + ': target out of range.');
        }
        if (ax.guard && tz < ax.clear_z) {
          throw new Error('Otáčanie osi A odmietnuté: horák je nízko. || '
            + 'Rotation of axis A refused: the torch is too low.');
        }
        ax.position = Math.round(to * 1e3) / 1e3;
      };
      const cmd = m[1];
      if (cmd === 'JOG') move(ax.position + par('DELTA'));
      else if (cmd === 'GOTO') move(par('POS'));
      else if (cmd === 'ZERO') { ax.position = 0; ax.zeroed = true; }
      else if (cmd === 'TEST') ax.position += par('ANGLE');   // no guard
      else if (cmd === 'TOUCH') {
        const mode = /MODE=(\w+)/.exec(m[3])[1];
        const k = mode === 'align1' ? '1' : '2';
        // a wall tilted by 3 degrees: Z rises with Y
        const y = 300 + (k === '1' ? -10 : 10);
        ax.align_points = Object.assign({}, ax.align_points,
          { [k]: [y, 140 + (y - 300) * Math.tan(3 * Math.PI / 180)] });
      } else if (cmd === 'ALIGN') {
        const p = ax.align_points;
        if (!p['1'] || !p['2']) {
          throw new Error('Najprv sprav dva dotyky. || Touch twice first.');
        }
        const tilt = Math.atan2(p['2'][1] - p['1'][1], p['2'][0] - p['1'][0])
          * 180 / Math.PI;
        ax.align = { tilt: Math.round(tilt * 1e3) / 1e3,
          correction: -Math.round(tilt * 1e3) / 1e3, applied: false };
        if (par('APPLY')) {
          move(ax.position + ax.align.correction);
          ax.align.applied = true;
          ax.align_points = {};
        }
      } else if (cmd === 'GEOMETRY') {
        const names = { Y: 'axis_y', HEIGHT: 'axis_height',
          TABLE_Z: 'table_z', CLEARANCE: 'clearance', RADIUS: 'max_radius',
          CHUCK_LEN: 'chuck_length', CHUCK_DIA: 'chuck_dia' };
        for (const [par1, key] of Object.entries(names)) {
          if (par(par1) !== null) ax.geometry[key] = par(par1);
        }
        ax.clear_z = ax.geometry.table_z + ax.geometry.axis_height
          + ax.geometry.max_radius + ax.geometry.clearance;
      }
      diff['cnc_axis ' + m[2]] = ax;
      setTimeout(() => window.fake.notify('notify_status_update',
        [diff, 1]), 0);
      return true;
    };
    window.fakeStatus = status;
  }
  // a simulated machine (virtual pins, no board)
  if (opt.sim) status.sim_io = { arc_fail: false, arc_on: false,
    torch_on: false, sheet: null };
  const settings = Object.assign({ 'gcode_macro touch_off': {} },
    opt.settings);
  window.fake = { admin: !!opt.admin, calls: [], rest: {}, barRests: Object.assign({}, opt.barRests), rates: null,
    quotes: {}, company: null, customers: [], offers: [], given: 0,
    db: Object.assign({
    machine_type: 'plasma', setup_done: true }, opt.db) };
  const hist = { settings: { ask_job: false, shift_hours: 8,
    limit_nozzle: 0, limit_electrode: 0 } };
  // what the server says about the mode: a real machine needs a permission
  const modeState = (mode) => ({ mode, simulated: !!opt.sim,
    allow_dry: !!window.fake.allowDry, allow_burn: !!window.fake.allowBurn,
    rotary_ready: !!(opt.sim || window.fake.allowDry
      || window.fake.allowBurn) });
  const answer = (method, p) => {
    if (opt.answers && method in opt.answers) return opt.answers[method];
    switch (method) {
    case 'server.studio_machine.migration':
      return opt.migration || { needed: false, migrated: true, rows: [] };
    case 'server.studio_machine.migrate':
      window.fake.migrated = p;
      return { backup: '/cfg/machine.cfg.bak', sections: ['table'] };
    case 'server.websocket.id': return { websocket_id: 1 };
    case 'server.info': return { klippy_state: 'ready', components: [],
      warnings: [], failed_components: [] };
    case 'printer.info': return { state: 'ready', state_message: '',
      software_version: window.fake.core || 'test' };
    case 'printer.objects.list': return { objects: Object.keys(status) };
    case 'printer.objects.subscribe': return { status };
    case 'printer.objects.query': return { status: Object.assign({
      configfile: { settings } }, status) };
    case 'printer.print.start':
    case 'printer.gcode.script':
      if (window.fakeAxis && window.fake.admin
          && window.fakeAxis(p.script)) return 'ok';
      // the rule of studio_access.py
      if (!window.fake.admin && !['CNC_HOLD', 'CNC_STOP', 'CNC_JOG_STOP']
        .includes(p.script)) {
        throw new Error('Na toto sa treba prihlásiť PIN-om. || '
          + 'Log in with a PIN to do this.');
      }
      return 'ok';
    case 'printer.emergency_stop': return 'ok';
    case 'printer.cnc.probe_check': {
      // open, pressed, open: one step for each look
      const n = window.fake.check = p.restart ? 1 : window.fake.check + 1;
      if (n === 3) status.cnc_probe.input_verified = true;
      return { contact: n === 2, step: n };
    }
    case 'server.database.get_item':
      if (p.namespace === 'unimo_remnants') {
        if (!Object.keys(window.fake.rest).length) {
          throw new Error("Namespace 'unimo_remnants' not found");
        }
        return { value: window.fake.rest };
      }
      if (p.namespace === 'unimo_bar_rests') {
        if (!Object.keys(window.fake.barRests).length) {
          throw new Error("Namespace 'unimo_bar_rests' not found");
        }
        return { value: window.fake.barRests };
      }
      return { value: window.fake.db };
    case 'server.database.delete_item':
      delete (p.namespace === 'unimo_bar_rests' ? window.fake.barRests
        : window.fake.rest)[p.key];
      return {};
    case 'server.database.post_item':
      if (p.namespace === 'unimo_remnants') {
        window.fake.rest[p.key] = p.value;
        return { value: p.value };
      }
      if (p.namespace === 'unimo_bar_rests') {
        window.fake.barRests[p.key] = p.value;
        return { value: p.value };
      }
      window.fake.db[p.key] = p.value;
      return { value: p.value };
    case 'server.studio_history.get_cost_rates':
      return { rates: window.fake.rates };
    case 'server.studio_history.post_cost_rates':
      window.fake.rates = p.rates;
      return { rates: p.rates };
    case 'server.studio_history.post_cost_quotes':
      if (window.fake.quotes[p.quote.job_no] && !p.overwrite) {
        return { saved: false, exists: true };
      }
      window.fake.quotes[p.quote.job_no] = p.quote;
      return { saved: true, exists: false };
    case 'server.studio_history.get_cost_quotes':
      return { quotes: Object.values(window.fake.quotes).map((q) =>
        Object.assign({}, q, { actual: window.fake.actual || { runs: 0 } })) };
    case 'server.studio_history.delete_cost_quotes':
      delete window.fake.quotes[p.job_no];
      return { deleted: true };
    case 'server.studio_history.post_cost_company':
      window.fake.company = p.company;
      // falls through
    case 'server.studio_history.get_cost_company':
      return { company: window.fake.company, next_number: 'CP-2026-'
        + String(window.fake.given + 1).padStart(3, '0') };
    case 'server.studio_history.post_cost_customers': {
      const l = window.fake.customers;
      const i = l.findIndex((c) => c.id === p.customer.id);
      const c = Object.assign({ id: l.length + 1 }, p.customer);
      if (i < 0) l.push(c); else l[i] = c;
      return { id: c.id, customers: l };
    }
    case 'server.studio_history.delete_cost_customers':
      window.fake.customers = window.fake.customers.filter((c) =>
        c.id !== p.id);
      // falls through
    case 'server.studio_history.get_cost_customers':
      return { customers: window.fake.customers };
    case 'server.studio_history.post_cost_offers': {
      // the rules of studio_history.py
      const l = window.fake.offers;
      let o = l.find((x) => x.id === p.offer.id);
      if (o && o.state !== 'draft') throw new Error('locked');
      if (!o) {
        window.fake.given += 1;
        o = { id: l.length + 1, version: 1, number: 'CP-2026-'
          + String(window.fake.given).padStart(3, '0') };
        l.unshift(o);
      }
      Object.assign(o, p.offer, { id: o.id, ts: 1, user: 'Test',
        state: p.send ? 'sent' : 'draft',
        job_no: p.offer.job_no || o.number });
      if (p.send) {
        l.filter((x) => x.number === o.number && x !== o).forEach((x) => {
          x.state = 'replaced';
        });
      }
      return { offer: o };
    }
    case 'server.studio_history.get_cost_offers':
      if (p && p.id) {
        return { offer: window.fake.offers.find((x) => x.id === p.id) };
      }
      return { offers: window.fake.offers.map((o) => Object.assign({}, o,
        { actual: window.fake.actual || { runs: 0 } })) };
    case 'server.studio_history.delete_cost_offers':
      window.fake.offers = window.fake.offers.filter((o) => o.id !== p.id);
      return { deleted: true };
    case 'server.studio_history.cost_offer_state': {
      const l = window.fake.offers;
      let o = l.find((x) => x.id === p.id);
      if (p.state === 'version') {
        o = Object.assign({}, o, { id: l.length + 1, state: 'draft',
          version: o.version + 1 });
        delete o.frozen;
        l.unshift(o);
      } else o.state = p.state;
      return { offer: o };
    }
    case 'server.studio_access.get_profile_settings':
      return { allow_dry: !!window.fake.allowDry,
        allow_burn: !!window.fake.allowBurn, simulated: !!opt.sim };
    case 'server.studio_access.post_profile_settings':
      if (!window.fake.admin) throw new Error('Only an administrator');
      if ('allow_dry' in p) window.fake.allowDry = !!p.allow_dry;
      if ('allow_burn' in p) window.fake.allowBurn = !!p.allow_burn;
      return { allow_dry: !!window.fake.allowDry,
        allow_burn: !!window.fake.allowBurn, simulated: !!opt.sim };
    case 'server.studio_access.get_mode':
      return modeState(window.fake.mode || 'sheet');
    case 'server.studio_access.post_mode':
      // the rules of studio_access.py: not while a program runs
      if (opt.job) {
        throw new Error('Počas behu sa režim nedá prepnúť. || The mode '
          + 'cannot be switched while a program runs.');
      }
      window.fake.mode = p.mode;
      return modeState(p.mode);
    case 'server.studio_access.get_users':
      return { users: [{ name: 'Test', role: 'admin' }] };
    case 'server.studio_access.status': return access();
    case 'server.studio_access.login':
      if (p.pin !== '1234') throw new Error('Wrong PIN');
      window.fake.admin = true;
      return Object.assign(access(), { token: 'tok' });
    case 'server.studio_access.logout':
      window.fake.admin = false;
      return access();
    case 'server.studio_history.status':
    case 'server.studio_history.get_settings': return hist;
    case 'server.studio_history.post_settings':
      Object.assign(hist.settings, p);
      return hist;
    case 'server.studio_resume.state': return opt.resume;
    case 'server.studio_resume.prepare': return { file: '_resume/a.gcode',
      start: { x: 1, y: 2, safe_z: 25 }, torch: true, lines: 9,
      warnings: [] };
    case 'server.files.list': return [];
    case 'server.studio_power.status':
      return { busy: null, helper: true, simulate: false };
    case 'server.studio_power.action':
      if (!window.fake.admin) throw new Error('x || login');
      return { action: p.action, simulated: false };
    case 'server.unimo_update.status':
      if (window.fake.noStatus) throw new Error('timeout');
      return { current: 'v0.4.0', loaded: window.fake.link || 'v0.4.0',
        previous: '', helper: { ok: true },
        available: [{ tag: 'v0.5.0', notes: '' }],
        run: window.fake.run || { state: 'idle' } };
    case 'server.unimo_update.start':
      window.fake.run = { state: 'running', kind: 'update', tag: p.tag,
        percent: 0, phase: 'start', started: 7 };
      return { started: true };
    case 'server.files.get_directory': return { files: [], dirs: [] };
    case 'server.files.post_directory':
    case 'server.files.copy':
    case 'server.files.zip':
    case 'server.database.post_backup':
    case 'server.studio_history.backup': return {};
    default: throw new Error('Method not found');
    }
  };
  window.WebSocket = class {
    constructor() {
      this.readyState = 0;
      window.fake.ws = this;
      // the server is gone: every new connection fails too
      if (window.fake.down) {
        setTimeout(() => { this.readyState = 3; this.onclose(); }, 0);
      } else setTimeout(() => { this.readyState = 1; this.onopen(); }, 0);
    }
    send(text) {
      const m = JSON.parse(text);
      window.fake.calls.push([m.method, m.params]);
      const r = { jsonrpc: '2.0', id: m.id };
      try { r.result = answer(m.method, m.params); }
      catch (e) { r.error = { code: -32601, message: e.message }; }
      const slow = (window.fake.slow || {})[m.method] || 0;
      setTimeout(() => this.onmessage({ data: JSON.stringify(r) }), slow);
    }
    close() { this.readyState = 3; }
  };
  window.WebSocket.OPEN = 1;
  // What the page is still going to do by itself: timers shorter than a
  // second, requests, animation frames. settle() waits for nothing left.
  const busy = { ids: new Set(), fetches: 0 };
  const setT = window.setTimeout.bind(window);
  const clearT = window.clearTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => {
    if (typeof fn !== 'function' || ms > 800) return setT(fn, ms, ...args);
    const id = setT((...a) => { busy.ids.delete(id); return fn(...a); }, ms,
      ...args);
    busy.ids.add(id);
    return id;
  };
  window.clearTimeout = (id) => { busy.ids.delete(id); clearT(id); };
  const raf = window.requestAnimationFrame.bind(window);
  const caf = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => {
    const id = raf((t) => { busy.ids.delete('f' + id); fn(t); });
    busy.ids.add('f' + id);
    return id;
  };
  window.cancelAnimationFrame = (id) => { busy.ids.delete('f' + id); caf(id); };
  const fetchOf = window.fetch.bind(window);
  window.fetch = (...args) => {
    busy.fetches++;
    const done = () => { busy.fetches--; };
    const r = fetchOf(...args);
    r.then(done, done);
    return r;
  };
  window.fake.quiet = () => busy.ids.size === 0 && busy.fetches === 0;
  window.fake.drop = () => { window.fake.down = true;
    window.fake.ws.readyState = 3; window.fake.ws.onclose(); };
  // the connection is lost and comes back by itself
  window.fake.blink = () => { window.fake.drop(); window.fake.down = false; };
  window.fake.notify = (method, params) => window.fake.ws.onmessage({
    data: JSON.stringify({ jsonrpc: '2.0', method, params }) });
}

// Waits until the page has nothing left to do by itself (short timers,
// requests, animation frames) for three frames in a row. Use it instead of a
// pause before a check that something did NOT happen.
export async function settle(page) {
  await page.waitForFunction(() => new Promise((ok) => {
    let calm = 0;
    const tick = () => {
      calm = window.fake.quiet() ? calm + 1 : 0;
      if (calm >= 3) ok(true);
      else requestAnimationFrame(tick);
    };
    tick();
  }), null, { timeout: 15000 });
}

// Every action on the page (tap, click, fill, ...) returns only when the
// page has settled, so that the next check sees the finished result and no
// test has to guess a pause.
export function calm(page) {
  const act = new Set(['tap', 'click', 'dblclick', 'press', 'fill', 'check',
    'uncheck', 'selectOption', 'dispatchEvent']);
  const nav = new Set(['first', 'last', 'nth', 'locator', 'filter']);
  const wrap = (loc) => new Proxy(loc, { get(t, k) {
    const v = t[k];
    if (typeof v !== 'function') return v;
    if (act.has(k)) {
      return async (...a) => { const r = await v.apply(t, a); await settle(page);
        return r; };
    }
    if (nav.has(k)) return (...a) => wrap(v.apply(t, a));
    return v.bind(t);
  } });
  const loc = page.locator.bind(page);
  page.locator = (...a) => wrap(loc(...a));
  for (const k of ['fill', 'press', 'click', 'selectOption', 'check',
    'dispatchEvent']) {
    const f = page[k].bind(page);
    page[k] = async (...a) => { const r = await f(...a); await settle(page);
      return r; };
  }
  const tap = page.touchscreen.tap.bind(page.touchscreen);
  page.touchscreen.tap = async (...a) => { await tap(...a); await settle(page); };
  const up = page.mouse.up.bind(page.mouse);
  page.mouse.up = async (...a) => { await up(...a); await settle(page); };
  return page;
}
