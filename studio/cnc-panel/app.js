// CNC panel: talks to the API server (Moonraker JSON-RPC over websocket)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
'use strict';

const AXES = ['X', 'Y', 'Z'];
const WCS = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59'];
const KEEPALIVE_MS = 100;
const STATE_TEXT = {
  ready: 'pripravený', needs_homing: 'treba referovať', estop: 'E-STOP',
  alarm: 'ALARM', idle: 'nečinný', run: 'beží', hold: 'zastavuje',
  held: 'HOLD', stopping: 'STOP…', jog: 'jog',
};
const PHASE_TEXT = {
  off: 'vypnutý', igniting: 'zapaľovanie', piercing: 'prepaľovanie',
  cutting: 'rez', held: 'hold',
};
const $ = (id) => document.getElementById(id);

let ws = null;
let rpcId = 1;
const pending = new Map();
let status = {};
let objects = [];
let toolName = null;
let settings = {};
let jogStep = 1;
let jogTimer = null;
let dragging = { feed: false, rapid: false };
let sim = { estop: 0, limit: 0, fail: 0 };

// ---------------------------------------------------------------- RPC
function wsUrl() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return proto + '//' + location.host + '/websocket';
}

function rpc(method, params) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      reject(new Error('not connected'));
      return;
    }
    const id = rpcId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ jsonrpc: '2.0', method, params: params || {},
                             id }));
  });
}

function gcode(script) {
  log('> ' + script, 'cmd');
  return rpc('printer.gcode.script', { script }).catch((e) => {
    log('!! ' + (e.message || e), 'err');
  });
}

function connect() {
  ws = new WebSocket(wsUrl());
  ws.onopen = () => { setConn(true); startup(); };
  ws.onclose = () => {
    setConn(false);
    stopJog();
    setTimeout(connect, 2000);
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id !== undefined && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
      return;
    }
    switch (msg.method) {
      case 'notify_status_update': merge(msg.params[0]); break;
      case 'notify_gcode_response': log(msg.params[0]); break;
      case 'notify_klippy_ready': startup(); break;
      case 'notify_klippy_shutdown':
      case 'notify_klippy_disconnected': refreshInfo(); break;
      case 'notify_filelist_changed': loadFiles(); break;
    }
  };
}

async function startup() {
  try {
    const info = await rpc('printer.info');
    status.webhooks = { state: info.state, state_message:
                        info.state_message };
    render();
    if (info.state !== 'ready' && info.state !== 'shutdown') {
      setTimeout(startup, 2000);
      return;
    }
    const list = await rpc('printer.objects.list');
    objects = list.objects;
    toolName = objects.find((o) => o.startsWith('cnc_tool ')) || null;
    const want = ['webhooks', 'toolhead', 'motion_report', 'gcode_move',
      'print_stats', 'virtual_sdcard', 'machine', 'cnc_motion', 'cnc_coords',
      'cnc_safety', 'cnc_program', 'cnc_probe', 'sim_io'];
    if (toolName) want.push(toolName);
    const subs = {};
    for (const o of want) if (objects.includes(o)) subs[o] = null;
    const res = await rpc('printer.objects.subscribe', { objects: subs });
    status = {};
    merge(res.status);
    const cfg = await rpc('printer.objects.query',
                          { objects: { configfile: ['settings'] } });
    settings = cfg.status.configfile.settings;
    $('sim-card').hidden = !objects.includes('sim_io');
    loadFiles();
  } catch (e) {
    setTimeout(startup, 2000);
  }
}

async function refreshInfo() {
  try {
    const info = await rpc('printer.info');
    status.webhooks = { state: info.state, state_message:
                        info.state_message };
    render();
  } catch (e) { /* reconnect handles it */ }
}

function merge(diff) {
  for (const [obj, val] of Object.entries(diff)) {
    status[obj] = Object.assign(status[obj] || {}, val);
  }
  render();
}

// ---------------------------------------------------------------- render
function fmt(v, d = 3) {
  return (v === undefined || v === null) ? '–' : Number(v).toFixed(d);
}

function setConn(on) {
  $('conn').textContent = on ? 'pripojené' : 'odpojené';
  $('conn').className = 'pill ' + (on ? 'ok' : 'danger');
}

function render() {
  const wh = status.webhooks || {};
  const th = status.toolhead || {};
  const mr = status.motion_report || {};
  const gm = status.gcode_move || {};
  const cm = status.cnc_motion || {};
  const cc = status.cnc_coords || {};
  const cs = status.cnc_safety || {};
  // Machine state and alarm banner
  let state = cs.state || (wh.state === 'ready' ? 'ready' : wh.state);
  if (wh.state === 'shutdown') state = cs.state === 'estop' ? 'estop'
                                                            : 'alarm';
  if (state === 'ready' && cm.state) state = cm.state;
  const pill = $('machine-state');
  pill.textContent = STATE_TEXT[state] || state || '–';
  pill.className = 'pill ' + ({ estop: 'danger', alarm: 'danger',
    needs_homing: 'warn', held: 'warn', hold: 'warn', run: 'ok',
    jog: 'ok' }[state] || '');
  const alarm = $('alarm');
  if (wh.state === 'shutdown' || wh.state === 'error') {
    alarm.className = 'alarm';
    $('alarm-text').textContent = (cs.state === 'estop' ? 'E-STOP: '
      : 'ALARM: ') + (cs.reason || (wh.state_message || '').split('\n')[0]);
    $('btn-restart').hidden = false;
    $('btn-home').hidden = true;
  } else if (cs.state === 'needs_homing') {
    alarm.className = 'alarm needs';
    $('alarm-text').textContent = 'Stroj nie je zreferovaný.';
    $('btn-restart').hidden = true;
    $('btn-home').hidden = false;
  } else {
    alarm.className = 'alarm hidden';
  }
  // DRO
  const live = mr.live_position || th.position || [0, 0, 0];
  const pos = gm.position || [0, 0, 0];
  const gpos = gm.gcode_position || [0, 0, 0];
  const rows = AXES.map((a, i) => {
    const work = live[i] - (pos[i] - gpos[i]);
    return '<tr><td class="axis">' + a + '</td><td>' + fmt(work) +
      '</td><td class="mach">' + fmt(live[i]) + '</td><td><button ' +
      'class="ghost" data-zero="' + a + '">' + a + '=0</button></td></tr>';
  }).join('');
  if ($('dro').dataset.html !== rows) {
    $('dro').innerHTML = rows;
    $('dro').dataset.html = rows;
  }
  $('wcs-active').textContent = cc.active || '';
  const wcsHtml = WCS.map((w) => '<button class="ghost' +
    (w === cc.active ? ' sel' : '') + '" data-wcs="' + w + '">' + w +
    '</button>').join('');
  if ($('wcs-buttons').dataset.html !== wcsHtml) {
    $('wcs-buttons').innerHTML = wcsHtml;
    $('wcs-buttons').dataset.html = wcsHtml;
  }
  $('velocity').textContent = Math.round((mr.live_velocity || 0) * 60);
  $('motion-state').textContent = STATE_TEXT[cm.state] || cm.state || '–';
  // Overrides
  if (!dragging.feed && cm.feed_override !== undefined) {
    $('feed').value = cm.feed_override;
  }
  if (!dragging.rapid && cm.rapid_override !== undefined) {
    $('rapid').value = cm.rapid_override;
  }
  $('feed-val').textContent = $('feed').value + ' %';
  $('rapid-val').textContent = $('rapid').value + ' %';
  // Tool
  const t = toolName ? (status[toolName] || {}) : {};
  $('torch-out').textContent = t.output ? 'ZAP' : 'vyp';
  $('torch-out').style.color = t.output ? 'var(--warn)' : '';
  $('torch-arc').textContent = t.arc_ok ? 'áno' : 'nie';
  $('torch-phase').textContent = PHASE_TEXT[t.phase] || t.phase || '–';
  $('torch-pierces').textContent = t.pierce_count || 0;
  $('torch-lost').textContent = t.arc_lost_count || 0;
  $('torch-error').textContent = t.last_error || '';
  // Job
  const ps = status.print_stats || {};
  const sd = status.virtual_sdcard || {};
  $('job-file').textContent = ps.filename || '–';
  $('job-state').textContent = ps.state || '–';
  $('job-progress').textContent = Math.round((sd.progress || 0) * 100) +
    ' %';
  renderCheck((status.cnc_program || {}).last_check);
  // Buttons that need a ready machine
  const ready = wh.state === 'ready';
  for (const id of ['btn-hold', 'btn-resume', 'btn-stop', 'btn-check',
                    'btn-start']) {
    $(id).disabled = !ready;
  }
  document.querySelectorAll('[data-jog]').forEach((b) => {
    b.disabled = !ready;
  });
  if (!ready) {
    // No status updates arrive while shut down: do not show stale values
    $('velocity').textContent = '–';
    $('motion-state').textContent = '–';
    $('torch-arc').textContent = '–';
    $('torch-phase').textContent = '–';
  }
  // Simulation
  const s = status.sim_io || {};
  $('sim-state').textContent = 'E-stop ' + (sim.estop ? 'STLAČENÝ' : 'ok') +
    ', koncový spínač ' + (sim.limit ? 'ZOPNUTÝ' : 'ok') +
    ', zdroj: ' + (s.arc_fail ? 'nezapáli' : 'ok') +
    ', oblúk ' + (s.arc_on && ready ? 'horí' : '–');
}

function renderCheck(lc) {
  const el = $('check');
  if (!lc || !lc.filename) { el.textContent = ''; return; }
  const st = lc.stats || {};
  let html = '<b>' + lc.filename + '</b>: ' + (lc.ok ? 'OK' :
    '<span class="err">chyby</span>') + ' – rez ' + Math.round(
    st.cut_mm || 0) + ' mm, prepálenia ' + (st.pierces || 0) +
    ', odhad ' + ((st.time_s || 0) / 60).toFixed(1) + ' min';
  for (const e of (lc.errors || [])) {
    html += '<div class="err">' + escapeHtml(e) + '</div>';
  }
  el.innerHTML = html;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;',
    '>': '&gt;', '"': '&quot;' }[c]));
}

function log(text, cls) {
  const el = $('console');
  const line = document.createElement('div');
  line.textContent = text;
  if (cls === 'err' || String(text).startsWith('!!')) {
    line.style.color = '#ff7b72';
  } else if (cls === 'cmd') {
    line.style.color = 'var(--muted)';
  }
  el.appendChild(line);
  while (el.childNodes.length > 300) el.removeChild(el.firstChild);
  el.scrollTop = el.scrollHeight;
}

// ---------------------------------------------------------------- files
async function loadFiles() {
  try {
    const files = await rpc('server.files.list', { root: 'gcodes' });
    const sel = $('files');
    const cur = sel.value;
    files.sort((a, b) => b.modified - a.modified);
    sel.innerHTML = files.map((f) => '<option>' + escapeHtml(f.path) +
      '</option>').join('');
    if (cur) sel.value = cur;
  } catch (e) { /* not connected */ }
}

// ---------------------------------------------------------------- jog
function jogFeed() {
  return Math.max(10, Number($('jog-feed').value) || 1200);
}

function startJog(axis, dir) {
  if (jogStep > 0) {
    gcode('CNC_JOG ' + axis + '=' + (dir * jogStep) + ' F=' + jogFeed());
    return;
  }
  stopJog();
  gcode('CNC_JOG_START AXIS=' + axis + ' DIR=' + dir + ' F=' + jogFeed());
  // Keep-alive: the jog stops by itself when these stop arriving
  jogTimer = setInterval(() => {
    rpc('printer.gcode.script', { script: 'CNC_JOG_KEEPALIVE' })
      .catch(() => stopJog());
  }, KEEPALIVE_MS);
}

function stopJog() {
  if (jogTimer === null) return;
  clearInterval(jogTimer);
  jogTimer = null;
  rpc('printer.gcode.script', { script: 'CNC_JOG_STOP' }).catch(() => {});
}

// ---------------------------------------------------------------- simulation
function simPin(section, option) {
  const s = settings[section] || {};
  return s[option];
}

function simInput(pin, value) {
  if (!pin) { log('!! pin nie je v konfigu', 'err'); return; }
  return gcode('SIM_INPUT PIN=' + pin.replace(/^[\^~!]+/, '') +
               ' VALUE=' + value);
}

// ---------------------------------------------------------------- events
function bind() {
  $('btn-hold').onclick = () => gcode('CNC_HOLD');
  $('btn-resume').onclick = () => gcode('CNC_RESUME');
  $('btn-stop').onclick = () => gcode('CNC_STOP');
  $('btn-restart').onclick = () => rpc('printer.firmware_restart')
    .catch(() => {});
  $('btn-home').onclick = () => gcode('G28');
  $('btn-about').onclick = () => $('about').showModal();
  for (const [id, cmd, key] of [['feed', 'M220 S', 'feed'],
                                ['rapid', 'CNC_RAPID_OVERRIDE S=', 'rapid']]) {
    const el = $(id);
    el.oninput = () => {
      dragging[key] = true;
      $(id + '-val').textContent = el.value + ' %';
    };
    el.onchange = () => {
      dragging[key] = false;
      gcode(cmd + el.value);
    };
  }
  document.querySelectorAll('[data-ovr]').forEach((b) => {
    b.onclick = () => gcode('M220 S' + b.dataset.ovr);
  });
  document.querySelectorAll('[data-rovr]').forEach((b) => {
    b.onclick = () => gcode('CNC_RAPID_OVERRIDE S=' + b.dataset.rovr);
  });
  document.querySelectorAll('.step').forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll('.step').forEach((x) =>
        x.classList.remove('sel'));
      b.classList.add('sel');
      jogStep = Number(b.dataset.step);
    };
  });
  document.querySelectorAll('[data-jog]').forEach((b) => {
    b.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      b.setPointerCapture(ev.pointerId);
      startJog(b.dataset.jog, Number(b.dataset.dir));
    });
    for (const evName of ['pointerup', 'pointercancel',
                          'lostpointercapture']) {
      b.addEventListener(evName, stopJog);
    }
  });
  window.addEventListener('blur', stopJog);
  document.addEventListener('visibilitychange', stopJog);
  // Delegated clicks for generated buttons
  document.body.addEventListener('click', (ev) => {
    const t = ev.target;
    if (t.dataset.wcs) gcode(t.dataset.wcs);
    if (t.dataset.zero) gcode('G10 L20 P0 ' + t.dataset.zero + '0');
  });
  $('btn-refresh').onclick = loadFiles;
  $('btn-check').onclick = () => {
    if ($('files').value) gcode('CNC_CHECK FILENAME=' + $('files').value);
  };
  $('btn-start').onclick = () => {
    const f = $('files').value;
    if (!f) return;
    log('> štart ' + f, 'cmd');
    rpc('printer.print.start', { filename: f })
      .catch((e) => log('!! ' + e.message, 'err'));
  };
  $('console-form').onsubmit = (ev) => {
    ev.preventDefault();
    const v = $('console-input').value.trim();
    if (v) gcode(v);
    $('console-input').value = '';
  };
  // Simulation controls
  $('sim-estop').onclick = () => {
    sim.estop = sim.estop ? 0 : 1;
    simInput(simPin('cnc_safety', 'estop_pin'), sim.estop);
    render();
  };
  $('sim-limit').onclick = () => {
    sim.limit = sim.limit ? 0 : 1;
    simInput(simPin('cnc_safety', 'limit_pin'), sim.limit);
    render();
  };
  const probe = $('sim-probe');
  probe.addEventListener('pointerdown', () =>
    simInput(simPin('cnc_probe', 'pin'), 1));
  for (const evName of ['pointerup', 'pointerleave']) {
    probe.addEventListener(evName, () =>
      simInput(simPin('cnc_probe', 'pin'), 0));
  }
  $('sim-arc-loss').onclick = () => gcode('SIM_ARC LOSS=1');
  $('sim-arc-fail').onclick = () => {
    sim.fail = (status.sim_io || {}).arc_fail ? 0 : 1;
    gcode('SIM_ARC FAIL=' + sim.fail);
  };
}

async function loadBranding() {
  try {
    const resp = await fetch('branding/branding.json', { cache: 'no-store' });
    const b = await resp.json();
    document.title = b.studio_name + ' – CNC';
    $('product').textContent = b.studio_name + ' · CNC';
    $('logo').src = 'branding/' + b.logo;
    $('about-title').textContent = 'O aplikácii / Licencie – ' + b.name;
    $('about-name').textContent = b.full_name;
    $('about-source').href = b.source_url;
    $('about-source').textContent = b.source_url;
  } catch (e) { /* keep defaults */ }
}

bind();
loadBranding();
connect();
