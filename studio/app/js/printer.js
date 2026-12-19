// Unimo Studio: 3D printer tab (temperatures, filament, fans, flow,
// bed mesh, timelapse)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Shown only for [machine] type: printer. Everything comes from the
// status objects of the core (extruder*, heater_bed, fans, bed_mesh,
// gcode_move ...); temperature history from the API server
// (server.temperature_store), timelapse from the optional
// moonraker-timelapse component (hidden when it is not installed).
import { t } from './i18n.js';

const $ = (id) => document.getElementById(id);
const HISTORY_S = 600;           // graph window: 10 minutes
const SAMPLE_MS = 1000;
// Fixed categorical order (never cycled): each sensor keeps its colour
const SERIES = 8;
const PRESETS = [['PLA', 210, 60], ['PETG', 240, 80], ['ABS', 255, 100],
                 ['ASA', 260, 105]];
const FAN_PREFIX = ['fan_generic ', 'heater_fan ', 'controller_fan ',
                    'temperature_fan '];

function round(v, d) {
  const f = Math.pow(10, d || 0);
  return Math.round(v * f) / f;
}

function shortName(obj) {
  const i = obj.indexOf(' ');
  return i < 0 ? obj : obj.slice(i + 1);
}

export class PrinterPanel {
  // ctx: api, esc, setHtml, ready(), openKeypad, confirmBox, toast, send,
  //      can(action)
  constructor(ctx) {
    this.ctx = ctx;
    this.hist = {};              // sensor -> {t: [], v: [], target: []}
    this.hover = null;           // x position of the crosshair (css px)
    this.extLen = 10;
    this.timelapse = null;       // settings or null (not installed)
    this.tlFiles = [];
    this.tlChecked = false;
    this.timer = setInterval(() => this.sample(), SAMPLE_MS);
    const cv = $('pr-graph');
    cv.addEventListener('pointermove', (ev) => {
      const r = cv.getBoundingClientRect();
      this.hover = ev.clientX - r.left;
      this.drawGraph();
    });
    cv.addEventListener('pointerleave', () => {
      this.hover = null;
      this.drawGraph();
    });
    $('view-print').addEventListener('click', (ev) => this.click(ev));
    window.addEventListener('resize', () => {
      if (this.visible()) { this.drawGraph(); this.drawMesh(); }
    });
  }

  visible() {
    return !$('view-print').hidden;
  }

  api() { return this.ctx.api; }

  // ------------------------------------------------------------ sensors
  heaters() {
    const objs = this.api().objects;
    const out = objs.filter((o) => /^extruder\d*$/.test(o)).sort();
    if (objs.includes('heater_bed')) out.push('heater_bed');
    for (const o of objs) {
      if (o.startsWith('heater_generic ')) out.push(o);
    }
    return out;
  }

  sensors() {
    const objs = this.api().objects;
    return objs.filter((o) => o.startsWith('temperature_sensor ')
      || o.startsWith('temperature_fan '));
  }

  // Colour slot of a sensor: heaters first, in fixed order
  slot(name) {
    const i = this.heaters().concat(this.sensors()).indexOf(name);
    return i < 0 ? SERIES : Math.min(i + 1, SERIES);
  }

  label(name) {
    if (name === 'heater_bed') return t('bed');
    const m = /^extruder(\d*)$/.exec(name);
    if (m) {
      const many = this.api().objects.includes('extruder1');
      return many ? t('nozzle') + ' T' + (m[1] || '0') : t('nozzle');
    }
    return shortName(name);
  }

  // Temperature history from the API server, then local samples
  async loadHistory() {
    try {
      const r = await this.api().call('server.temperature_store',
                                      { include_monitors: false });
      const now = Date.now() / 1000;
      for (const [name, d] of Object.entries(r || {})) {
        const v = (d.temperatures || []).slice(-HISTORY_S);
        const tg = (d.targets || []).slice(-HISTORY_S);
        const n = v.length;
        this.hist[name] = { t: v.map((_, i) => now - (n - 1 - i)), v,
                            target: tg.length === n ? tg : v.map(() => 0) };
      }
    } catch (e) { /* history is optional */ }
  }

  sample() {
    const st = this.api().status;
    if (!this.api().connected) return;
    const now = Date.now() / 1000;
    for (const name of this.heaters().concat(this.sensors())) {
      const o = st[name];
      if (!o || typeof o.temperature !== 'number') continue;
      const h = this.hist[name] || (this.hist[name] = { t: [], v: [],
                                                        target: [] });
      h.t.push(now);
      h.v.push(o.temperature);
      h.target.push(o.target || 0);
      while (h.t.length && h.t[0] < now - HISTORY_S) {
        h.t.shift(); h.v.shift(); h.target.shift();
      }
    }
    if (this.visible()) this.drawGraph();
  }

  // ------------------------------------------------------------ render
  render() {
    if (!this.visible()) return;
    const { esc, setHtml, ready } = this.ctx;
    const st = this.api().status;
    const ok = ready();
    // Temperatures: one row per heater / sensor (legend + table view)
    let html = '';
    for (const name of this.heaters().concat(this.sensors())) {
      const o = st[name] || {};
      const heater = this.heaters().includes(name);
      const temp = typeof o.temperature === 'number'
        ? round(o.temperature, 1).toFixed(1) + ' °C' : '–';
      html += '<div class="pr-heat"><i class="sw s' + this.slot(name)
        + '"></i><span class="grow">' + esc(this.label(name)) + '</span>'
        + '<b class="mono">' + temp + '</b>';
      if (heater) {
        html += '<button class="b-dim pr-target" data-pr-heat="' + name
          + '"' + (ok ? '' : ' disabled') + ' aria-label="'
          + esc(t('heat_target') + ' ' + this.label(name)) + '">'
          + Math.round(o.target || 0) + ' °C</button><span class="muted '
          + 'pr-pow mono">' + Math.round((o.power || 0) * 100) + ' %</span>';
      } else {
        html += '<span class="pr-target"></span><span class="pr-pow"></span>';
      }
      html += '</div>';
    }
    setHtml($('pr-heaters'), html);
    const ex = this.heaters().filter((h) => h.startsWith('extruder'));
    setHtml($('pr-presets'), PRESETS.map(([n, e, b]) =>
      '<button class="b-dim" data-pr-preset="' + n + '"' + (ok ? ''
        : ' disabled') + '>' + n + '<small>' + e + ' / ' + b
        + ' °C</small></button>').join('')
      + '<button class="b-dim" data-pr-off="1"' + (ok ? '' : ' disabled')
      + '>' + esc(t('heat_off')) + '</button>');
    this.renderFilament(ok, ex);
    this.renderFans(ok);
    this.renderFlow(ok);
    this.renderMesh(ok);
    this.renderTimelapse(ok);
    this.drawGraph();
  }

  renderFilament(ok, ex) {
    const { esc, setHtml } = this.ctx;
    const st = this.api().status;
    const active = (st.toolhead || {}).extruder || 'extruder';
    const cur = st[active] || {};
    const minT = (this.api().settings[active] || {}).min_extrude_temp || 170;
    const cold = !ok || !(cur.temperature >= minT);
    let html = '';
    if (ex.length > 1) {
      html += '<div class="row pr-tools">' + ex.map((e, i) =>
        '<button data-pr-tool="' + i + '" class="' + (e === active ? 'sel'
          : 'b-dim') + '"' + (ok ? '' : ' disabled') + '>T' + i
        + '</button>').join('') + '</div>';
    }
    // Filament sensors
    const sens = this.api().objects.filter((o) =>
      o.startsWith('filament_switch_sensor ')
      || o.startsWith('filament_motion_sensor '));
    html += '<div class="tiles">';
    html += '<div class="tile"><div class="k">' + esc(t('pr_state'))
      + '</div><div class="v ' + (cold ? '' : 'ok') + '">'
      + esc(t(cold ? 'fil_cold' : 'fil_ready')) + '</div></div>';
    for (const s of sens) {
      const o = st[s] || {};
      const present = o.filament_detected;
      html += '<div class="tile"><div class="k">' + esc(shortName(s))
        + '</div><div class="v ' + (present ? 'ok' : 'bad') + '">'
        + esc(o.enabled === false ? t('pr_sensor_off')
          : t(present ? 'pr_fil_yes' : 'pr_fil_no')) + '</div></div>';
    }
    html += '</div>';
    html += '<div class="row pr-steps">' + [5, 10, 50, 100].map((l) =>
      '<button data-pr-len="' + l + '" class="' + (l === this.extLen
        ? 'sel' : 'b-dim') + '">' + l + ' mm</button>').join('') + '</div>';
    html += '<div class="row pr-actions"><button class="b-dim" '
      + 'data-pr-extrude="-1"' + (cold ? ' disabled' : '') + '>'
      + esc(t('pr_retract')) + '</button><button class="b-dim" '
      + 'data-pr-extrude="1"' + (cold ? ' disabled' : '') + '>'
      + esc(t('pr_extrude')) + '</button></div>';
    const macros = this.api().objects;
    if (macros.includes('gcode_macro LOAD_FILAMENT')) {
      html += '<div class="row pr-actions"><button class="b-accent" '
        + 'data-pr-load="LOAD_FILAMENT"' + (ok ? '' : ' disabled') + '>'
        + esc(t('pr_load')) + '</button><button class="b-dim" '
        + 'data-pr-load="UNLOAD_FILAMENT"' + (ok ? '' : ' disabled') + '>'
        + esc(t('pr_unload')) + '</button></div>';
    }
    setHtml($('pr-filament'), html);
  }

  fans() {
    const objs = this.api().objects;
    const out = objs.includes('fan') ? ['fan'] : [];
    for (const p of FAN_PREFIX) {
      for (const o of objs) if (o.startsWith(p)) out.push(o);
    }
    return out;
  }

  renderFans(ok) {
    const { esc, setHtml } = this.ctx;
    const st = this.api().status;
    let html = '';
    for (const f of this.fans()) {
      const o = st[f] || {};
      const pct = Math.round((o.speed || 0) * 100);
      const ctl = f === 'fan' || f.startsWith('fan_generic ');
      html += '<div class="pr-fan"><span class="grow">'
        + esc(f === 'fan' ? t('pr_part_fan') : shortName(f))
        + (o.rpm ? ' <small class="muted">' + Math.round(o.rpm)
          + ' rpm</small>' : '') + '</span><span class="bar pr-fan-bar">'
        + '<i style="width:' + pct + '%"></i></span><b class="mono">' + pct
        + ' %</b>';
      if (ctl) {
        html += [0, 50, 100].map((v) => '<button class="b-dim" '
          + 'data-pr-fan="' + esc(f) + '" data-v="' + v + '"'
          + (ok ? '' : ' disabled') + '>' + v + '</button>').join('');
      } else {
        html += '<span class="muted pr-auto">' + esc(t('pr_auto'))
          + '</span>';
      }
      html += '</div>';
    }
    setHtml($('pr-fans'), html || '<p class="muted">–</p>');
  }

  renderFlow(ok) {
    const { esc, setHtml } = this.ctx;
    const st = this.api().status;
    const gm = st.gcode_move || {};
    const active = (st.toolhead || {}).extruder || 'extruder';
    const pa = (st[active] || {}).pressure_advance;
    const row = (key, val, id, step) => '<div class="ovr"><button '
      + 'data-pr-ovr="' + id + '" data-v="-' + step + '"' + (ok ? ''
        : ' disabled') + ' aria-label="' + esc(t(key)) + ' −">−</button>'
      + '<div class="ovr-val"><b>' + val + '</b><span class="muted">'
      + esc(t(key)) + '</span></div><button data-pr-ovr="' + id
      + '" data-v="' + step + '"' + (ok ? '' : ' disabled')
      + ' aria-label="' + esc(t(key)) + ' +">+</button></div>';
    setHtml($('pr-flow'),
      row('pr_flow', Math.round((gm.extrude_factor || 1) * 100) + ' %',
          'flow', 1)
      + row('pr_speed', Math.round((gm.speed_factor || 1) * 100) + ' %',
            'speed', 5)
      + '<button class="b-dim pr-pa" data-pr-pa="1"' + (ok ? ''
        : ' disabled') + '>' + esc(t('pr_pa')) + ': <b class="mono">'
      + (typeof pa === 'number' ? pa.toFixed(3) : '–') + '</b></button>');
  }

  // ------------------------------------------------------------ bed mesh
  meshMatrix() {
    const bm = this.api().status.bed_mesh || {};
    const m = bm.probed_matrix && bm.probed_matrix.length
      && bm.probed_matrix[0].length ? bm.probed_matrix : null;
    return m;
  }

  renderMesh(ok) {
    const { esc, setHtml } = this.ctx;
    const objs = this.api().objects;
    $('pr-mesh-panel').hidden = !objs.includes('bed_mesh');
    if (!objs.includes('bed_mesh')) return;
    const bm = this.api().status.bed_mesh || {};
    const m = this.meshMatrix();
    let info;
    if (m) {
      const flat = [].concat(...m);
      const lo = Math.min(...flat);
      const hi = Math.max(...flat);
      info = esc(t('pr_mesh_profile')) + ': <b>' + esc(bm.profile_name
        || '–') + '</b> · ' + esc(t('pr_mesh_range')) + ': <b class="mono">'
        + (hi - lo).toFixed(3) + ' mm</b> (' + lo.toFixed(3) + ' … '
        + hi.toFixed(3) + ')';
    } else {
      info = esc(t('pr_mesh_none'));
    }
    setHtml($('pr-mesh-info'), info);
    const profiles = Object.keys(bm.profiles || {});
    setHtml($('pr-mesh-actions'), '<button class="b-accent" '
      + 'data-pr-mesh="cal"' + (ok ? '' : ' disabled') + '>'
      + esc(t('pr_mesh_cal')) + '</button>'
      + (objs.includes('z_tilt') ? '<button class="b-dim" '
        + 'data-pr-mesh="tilt"' + (ok ? '' : ' disabled') + '>'
        + esc(t('pr_z_tilt')) + '</button>' : '')
      + profiles.map((p) => '<button class="b-dim" data-pr-mesh="load" '
        + 'data-v="' + esc(p) + '"' + (ok ? '' : ' disabled') + '>'
        + esc(t('pr_mesh_load')) + ' ' + esc(p) + '</button>').join('')
      + '<button class="b-dim" data-pr-mesh="clear"' + (ok && m ? ''
        : ' disabled') + '>' + esc(t('pr_mesh_clear')) + '</button>');
    this.drawMesh();
  }

  // Diverging blue - gray - red around 0 (lower / higher than average)
  meshColor(v, span, css) {
    const f = Math.max(-1, Math.min(1, span ? v / span : 0));
    const mid = css.getPropertyValue('--div-mid').trim();
    const end = css.getPropertyValue(f < 0 ? '--div-low' : '--div-high')
      .trim();
    const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const a = p(mid);
    const b = p(end);
    const k = Math.abs(f);
    return 'rgb(' + a.map((x, i) => Math.round(x + (b[i] - x) * k))
      .join(',') + ')';
  }

  drawMesh() {
    const cv = $('pr-mesh');
    if (!cv || cv.offsetParent === null) return;
    const m = this.meshMatrix();
    const css = getComputedStyle(cv);
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);
    g.clearRect(0, 0, w, h);
    if (!m) return;
    const rows = m.length;
    const cols = m[0].length;
    const flat = [].concat(...m);
    const avg = flat.reduce((s, x) => s + x, 0) / flat.length;
    const span = Math.max(...flat.map((x) => Math.abs(x - avg)), 0.01);
    const cw = w / cols;
    const ch = h / rows;
    g.font = '600 12px "JetBrains Mono", monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = m[r][c];
        // Row 0 is the front of the bed (Y min): draw it at the bottom
        const x = c * cw;
        const y = h - (r + 1) * ch;
        g.fillStyle = this.meshColor(v - avg, span, css);
        g.fillRect(x + 1, y + 1, cw - 2, ch - 2);
        if (cw > 40 && ch > 18) {
          g.fillStyle = css.getPropertyValue('--text').trim();
          g.fillText(v.toFixed(3), x + cw / 2, y + ch / 2);
        }
      }
    }
  }

  // ------------------------------------------------------------ graph
  drawGraph() {
    const cv = $('pr-graph');
    if (!cv || cv.offsetParent === null) return;
    const css = getComputedStyle(cv);
    const col = (n) => css.getPropertyValue(n).trim();
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);
    g.clearRect(0, 0, w, h);
    const names = this.heaters().concat(this.sensors())
      .filter((n) => this.hist[n] && this.hist[n].t.length);
    const now = Date.now() / 1000;
    let max = 50;
    for (const n of names) {
      const hs = this.hist[n];
      max = Math.max(max, ...hs.v, ...hs.target);
    }
    max = Math.ceil((max + 10) / 50) * 50;
    const L = 44;
    const R = 8;
    const T = 8;
    const B = 24;
    const pw = w - L - R;
    const ph = h - T - B;
    const X = (ts) => L + pw * (1 - (now - ts) / HISTORY_S);
    const Y = (v) => T + ph * (1 - v / max);
    // Recessive grid and axis labels
    g.font = '12px Inter, sans-serif';
    g.fillStyle = col('--muted');
    g.strokeStyle = col('--grid');
    g.lineWidth = 1;
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    const stepY = max > 200 ? 100 : 50;
    for (let v = 0; v <= max; v += stepY) {
      g.beginPath();
      g.moveTo(L, Math.round(Y(v)) + 0.5);
      g.lineTo(w - R, Math.round(Y(v)) + 0.5);
      g.stroke();
      g.fillText(v + ' °', L - 6, Y(v));
    }
    g.textAlign = 'center';
    g.textBaseline = 'top';
    for (let m = 0; m <= 10; m += 2) {
      const x = L + pw * (1 - m * 60 / HISTORY_S);
      g.fillText(m ? '−' + m + ' min' : t('pr_now'), Math.min(Math.max(x,
        L + 20), w - R - 20), h - B + 6);
    }
    g.save();
    g.beginPath();
    g.rect(L, T, pw, ph);
    g.clip();
    for (const n of names) {
      const hs = this.hist[n];
      const c = col('--series-' + this.slot(n));
      // Target: thin dashed line in the same colour
      if (hs.target.some((x) => x > 0)) {
        g.setLineDash([5, 4]);
        g.lineWidth = 1;
        g.strokeStyle = c;
        g.beginPath();
        hs.t.forEach((ts, i) => {
          if (i) g.lineTo(X(ts), Y(hs.target[i]));
          else g.moveTo(X(ts), Y(hs.target[i]));
        });
        g.stroke();
        g.setLineDash([]);
      }
      g.lineWidth = 2;
      g.strokeStyle = c;
      g.lineJoin = 'round';
      g.beginPath();
      hs.t.forEach((ts, i) => {
        if (i) g.lineTo(X(ts), Y(hs.v[i]));
        else g.moveTo(X(ts), Y(hs.v[i]));
      });
      g.stroke();
    }
    g.restore();
    // Crosshair + tooltip
    const tip = $('pr-tip');
    if (this.hover === null || this.hover < L || this.hover > w - R
        || !names.length) {
      tip.hidden = true;
      return;
    }
    const ts = now - (1 - (this.hover - L) / pw) * HISTORY_S;
    g.strokeStyle = col('--muted');
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(Math.round(this.hover) + 0.5, T);
    g.lineTo(Math.round(this.hover) + 0.5, T + ph);
    g.stroke();
    const { esc } = this.ctx;
    let html = '<div class="muted">−' + Math.round(now - ts) + ' s</div>';
    for (const n of names) {
      const hs = this.hist[n];
      let best = 0;
      for (let i = 0; i < hs.t.length; i++) {
        if (Math.abs(hs.t[i] - ts) < Math.abs(hs.t[best] - ts)) best = i;
      }
      if (Math.abs(hs.t[best] - ts) > 5) continue;
      g.fillStyle = col('--series-' + this.slot(n));
      g.beginPath();
      g.arc(X(hs.t[best]), Y(hs.v[best]), 4, 0, Math.PI * 2);
      g.fill();
      html += '<div><i class="sw s' + this.slot(n) + '"></i>'
        + esc(this.label(n)) + ' <b>' + hs.v[best].toFixed(1) + ' °C</b>'
        + (hs.target[best] ? ' / ' + Math.round(hs.target[best]) : '')
        + '</div>';
    }
    tip.innerHTML = html;
    tip.hidden = false;
    const left = this.hover + 14 + tip.offsetWidth > w
      ? this.hover - 14 - tip.offsetWidth : this.hover + 14;
    tip.style.left = left + 'px';
  }

  // ------------------------------------------------------------ timelapse
  async loadTimelapse() {
    this.tlChecked = true;
    const comps = (this.api().serverInfo || {}).components || [];
    if (!comps.includes('timelapse')) {
      this.timelapse = null;
      this.render();
      return;
    }
    try {
      this.timelapse = await this.api().call(
        'machine.timelapse.get_settings');
      const files = await this.api().call('server.files.list',
                                          { root: 'timelapse' });
      this.tlFiles = (files || []).filter((f) => /\.(mp4|webm)$/i
        .test(f.path)).sort((a, b) => b.modified - a.modified).slice(0, 5);
    } catch (e) {
      this.timelapse = null;
    }
    this.render();
  }

  renderTimelapse(ok) {
    const { esc, setHtml } = this.ctx;
    const tl = this.timelapse;
    if (!tl) {
      setHtml($('pr-timelapse'), '<p class="muted">'
        + esc(t(this.tlChecked ? 'pr_tl_missing' : 'pr_tl_loading'))
        + '</p>');
      return;
    }
    const sw = (key, on, lbl) => '<button class="toggle-row" role="switch"'
      + ' aria-checked="' + (on ? 'true' : 'false') + '" data-pr-tl="'
      + key + '"' + (ok ? '' : ' disabled') + '><span>' + esc(t(lbl))
      + '</span><span class="toggle"><i></i></span></button>';
    let html = sw('enabled', tl.enabled, 'pr_tl_enabled')
      + '<div class="row pr-steps">' + ['layermacro', 'hyperlapse'].map((m) =>
        '<button data-pr-tl-mode="' + m + '" class="' + (tl.mode === m
          ? 'sel' : 'b-dim') + '"' + (ok ? '' : ' disabled') + '>'
        + esc(t('pr_tl_' + m)) + '</button>').join('') + '</div>'
      + sw('autorender', tl.autorender, 'pr_tl_autorender')
      + '<button class="b-dim" data-pr-tl-render="1"' + (ok ? ''
        : ' disabled') + '>' + esc(t('pr_tl_render')) + '</button>';
    if (this.tlFiles.length) {
      html += '<div class="pr-tl-files">' + this.tlFiles.map((f) =>
        '<a class="b-dim pr-tl-file" target="_blank" rel="noopener" '
        + 'href="/server/files/timelapse/' + encodeURIComponent(f.path)
        + '">' + esc(f.path) + '</a>').join('') + '</div>';
    }
    setHtml($('pr-timelapse'), html);
  }

  async setTimelapse(key, value) {
    try {
      this.timelapse = await this.api().call(
        'machine.timelapse.post_settings', { [key]: value });
    } catch (e) {
      this.ctx.toast(t('msg_cmd_err') + ': ' + e.message);
    }
    this.render();
  }

  // ------------------------------------------------------------ actions
  click(ev) {
    const b = ev.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    const send = this.ctx.send;
    const st = this.api().status;
    if (d.prHeat) {
      ev.stopPropagation();
      this.heatKeypad(d.prHeat, b);
    } else if (d.prPreset) {
      const p = PRESETS.find((x) => x[0] === d.prPreset);
      const ex = this.heaters().filter((h) => h.startsWith('extruder'));
      const active = (st.toolhead || {}).extruder || 'extruder';
      const lines = [ex.includes(active) ? active : ex[0]]
        .filter(Boolean).map((e) => 'SET_HEATER_TEMPERATURE HEATER=' + e
          + ' TARGET=' + p[1]);
      if (this.heaters().includes('heater_bed')) {
        lines.push('SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET='
                   + p[2]);
      }
      send(lines.join('\n'));
    } else if (d.prOff) {
      send('TURN_OFF_HEATERS');
    } else if (d.prTool !== undefined) {
      send('T' + d.prTool);
    } else if (d.prLen) {
      this.extLen = Number(d.prLen);
      this.render();
    } else if (d.prExtrude) {
      const e = Number(d.prExtrude) * this.extLen;
      send('SAVE_GCODE_STATE NAME=studio_ext\nM83\nG1 E' + e + ' F300\n'
           + 'RESTORE_GCODE_STATE NAME=studio_ext');
    } else if (d.prLoad) {
      const active = (st.toolhead || {}).extruder || 'extruder';
      const tool = (/\d+$/.exec(active) || ['0'])[0];
      send(d.prLoad + ' TOOL=' + tool);
    } else if (d.prFan) {
      const v = Number(d.v) / 100;
      if (d.prFan === 'fan') send('M106 S' + Math.round(v * 255));
      else send('SET_FAN_SPEED FAN=' + shortName(d.prFan) + ' SPEED=' + v);
    } else if (d.prOvr) {
      const gm = st.gcode_move || {};
      const step = Number(d.v);
      if (d.prOvr === 'flow') {
        const cur = Math.round((gm.extrude_factor || 1) * 100);
        send('M221 S' + Math.min(150, Math.max(50, cur + step)));
      } else {
        const cur = Math.round((gm.speed_factor || 1) * 100);
        send('M220 S' + Math.min(300, Math.max(10, cur + step)));
      }
    } else if (d.prPa) {
      ev.stopPropagation();
      this.paKeypad(b);
    } else if (d.prMesh) {
      if (d.prMesh === 'cal') send('BED_MESH_CALIBRATE');
      else if (d.prMesh === 'tilt') send('Z_TILT_ADJUST');
      else if (d.prMesh === 'clear') send('BED_MESH_CLEAR');
      else if (d.prMesh === 'load') {
        send('BED_MESH_PROFILE LOAD="' + d.v.replace(/"/g, '') + '"');
      }
    } else if (d.prTl) {
      this.setTimelapse(d.prTl, !(this.timelapse || {})[d.prTl]);
    } else if (d.prTlMode) {
      this.setTimelapse('mode', d.prTlMode);
    } else if (d.prTlRender) {
      this.api().call('machine.timelapse.render').then(() =>
        this.ctx.toast(t('pr_tl_rendering'))).catch((e) =>
        this.ctx.toast(t('msg_cmd_err') + ': ' + e.message));
    }
  }

  heatKeypad(heater, anchor) {
    const obj = this.api().status[heater] || {};
    this.ctx.openKeypad({ label: this.label(heater), title: t('heat_target'),
      hint: '°C', anchor, units: false,
      start: String(Math.round(obj.target || 0)),
      onOk: (v) => {
        const max = (this.api().settings[heater] || {}).max_temp || 300;
        if (v < 0 || v > max) {
          this.ctx.toast(t('heat_range') + ' ' + max + ' °C');
          return;
        }
        this.ctx.send('SET_HEATER_TEMPERATURE HEATER=' + heater
                      + ' TARGET=' + Math.round(v));
      } });
  }

  paKeypad(anchor) {
    const st = this.api().status;
    const active = (st.toolhead || {}).extruder || 'extruder';
    const pa = (st[active] || {}).pressure_advance || 0;
    this.ctx.openKeypad({ label: t('pr_pa'), title: t('pr_pa'), hint: 's',
      anchor, units: false, start: pa.toFixed(3).replace('.', ','),
      onOk: (v) => {
        if (v < 0 || v > 1) { this.ctx.toast(t('pr_pa_range')); return; }
        this.ctx.send('SET_PRESSURE_ADVANCE EXTRUDER=' + active
                      + ' ADVANCE=' + round(v, 4));
      } });
  }
}
