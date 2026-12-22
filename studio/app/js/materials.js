// Unimo Studio: Materials tab (cut parameters per material)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The library is stored machine-wide (store.js). "Use" sends the torch
// parameters with SET_CNC_TOOL; the feed and current are for the CAM and
// the operator (the program sets F, the plasma source sets the current).
// Rows of the orientation chart (cut-chart.js) carry the source of each
// value; the operator tunes them with the speed test program and marks a
// row "verified on my machine" (with the date).
import { t } from './i18n.js';
import * as settings from './settings.js';
import { orientationChart, mergeChart, materialLabel, SOURCES }
  from './cut-chart.js';
import { DEFAULTS as TEST_DEFAULTS, speedTest, testFileName }
  from './speed-test.js';

const $ = (id) => document.getElementById(id);
// key, label, unit, decimals, is a length (unit conversion)
export const FIELDS = [
  ['thickness', 'mf_thickness', 'mm', 1, true],
  ['feed', 'mf_feed', 'mm/min', 0, true],
  ['amps', 'mf_amps', 'A', 0, false],
  ['pierce_height', 'mf_pierce_height', 'mm', 1, true],
  ['pierce_delay', 'mf_pierce_delay', 's', 2, false],
  ['cut_height', 'mf_cut_height', 'mm', 1, true],
  ['arc_voltage', 'mf_arc_voltage', 'V', 0, false],
  ['kerf', 'mf_kerf', 'mm', 2, true],
  ['air_bar', 'mf_air', 'bar', 1, false],
  // Pierce cycle with touch-off (empty = the setting of the machine)
  ['touch_speed', 'mf_touch_speed', 'mm/min', 0, true],
  ['safe_height', 'mf_safe_height', 'mm', 1, true],
  ['switch_travel', 'mf_switch_travel', 'mm', 1, true]];

const FILTERS = ['all', 's235', 's355', 'ss', 'own'];
const STEPS = [5, 10];
const RANGES = [20, 30];

export class Materials {
  // ctx: api, store, esc, setHtml, openKeypad, confirmBox, toast, log,
  //      jobRunning(), ready(), can(action), unitName, toUnits
  constructor(ctx) {
    this.ctx = ctx;
    this.sel = null;       // index into the list
    this.edit = null;      // copy being edited
    this.filter = 'all';
    this.test = null;      // speed test options while the panel is open
    this.lastTest = null;  // result of the last generated test
    $('mat-list').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-mat]');
      if (!b) return;
      this.sel = Number(b.dataset.mat);
      this.edit = clone(this.list()[this.sel]);
      this.test = null;
      this.lastTest = null;
      this.render();
    });
    $('mat-filter').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-matf]');
      if (!b) return;
      this.filter = b.dataset.matf;
      this.render();
    });
    $('mat-fields').addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-mf]');
      if (!b || !this.edit) return;
      ev.stopPropagation();
      // Not logged in: ask for the PIN now, then go on with the field
      if (!await this.ctx.need('materials', b)) return;
      if (this.edit) this.editField(b.dataset.mf, b);
    });
    $('mat-test').addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-mt]');
      if (!b || !this.test) return;
      ev.stopPropagation();
      if (!await this.ctx.need('materials', b)) return;
      if (this.test) this.testAction(b.dataset.mt, b);
    });
    $('mat-name').oninput = () => {
      if (this.edit && this.ctx.can('materials')) {
        this.edit.name = $('mat-name').value;
      }
    };
    $('mat-name').onclick = async () => {
      if (!this.ctx.can('materials')) {
        if (await this.ctx.need('materials', $('mat-name'))) this.render();
      }
    };
    $('mat-add').onclick = () => this.add();
    $('mat-chart').onclick = () => this.addChart();
    $('mat-save').onclick = () => this.save();
    $('mat-delete').onclick = () => this.remove();
    $('mat-use').onclick = () => this.use();
    $('mat-verify').onclick = () => this.verify();
    $('mat-test-open').onclick = async () => {
      if (!await this.ctx.need('materials', $('mat-test-open'))) return;
      this.test = this.test ? null : Object.assign({}, TEST_DEFAULTS, {
        z: this.probeDefault() });
      this.render();
      if (this.test) $('mat-test').scrollIntoView({ block: 'nearest' });
    };
  }

  list() {
    return this.ctx.store.get('materials', null) || orientationChart();
  }

  // FluidNC programs carry their own heights: touch off in the program
  probeDefault() {
    const f = ((this.ctx.api.status.machine || {}).features || {});
    return f.materials_apply === false ? 'probe' : 'none';
  }

  async saveList(list) {
    try {
      await this.ctx.store.set('materials', list);
    } catch (e) {
      this.ctx.log('!! ' + e.message);
    }
  }

  async add() {
    if (!await this.ctx.need('materials', $('mat-add'))) return;
    const list = this.list().slice();
    const base = this.edit || list.find((m) => m.material === 's235'
      && m.thickness === 3) || list[0] || {};
    const m = clone(base);
    Object.assign(m, { name: t('mat_new'), material: null, status: 'own',
                       verified_on: null, src: {}, ref_feed: null,
                       ref_src: null, edge_start: false, limit: false });
    list.push(m);
    this.sel = list.length - 1;
    this.edit = clone(m);
    this.filter = 'all';
    this.saveList(list);
  }

  async addChart() {
    if (!await this.ctx.need('materials', $('mat-chart'))) return;
    const r = mergeChart(this.list());
    if (!r.added) { this.ctx.toast(t('mat_chart_none')); return; }
    await this.saveList(r.list);
    this.ctx.toast(t('mat_chart_added') + ': ' + r.added);
    this.render();
  }

  async save() {
    if (!this.edit) return;
    if (!await this.ctx.need('materials', $('mat-save'))) return;
    if (!this.edit) return;
    const list = this.list().slice();
    this.edit.name = (this.edit.name || '').trim().slice(0, 40)
      || t('mat_new');
    list[this.sel] = clone(this.edit);
    await this.saveList(list);
    this.ctx.toast(t('saved'));
  }

  // Verified on my machine (today), or back to the orientation values
  async verify() {
    if (!this.edit) return;
    if (!await this.ctx.need('materials', $('mat-verify'))) return;
    const m = this.edit;
    if (!m) return;
    if (m.status === 'verified') {
      if (!await this.ctx.confirmBox(t('mat_unverify_q'))) return;
      m.status = m.material ? 'orient' : 'own';
      m.verified_on = null;
    } else {
      if (!await this.ctx.confirmBox(t('mat_verify_q') + ' ' + m.name
                                     + '?')) return;
      m.status = 'verified';
      m.verified_on = today();
    }
    await this.save();
    this.render();
  }

  async remove() {
    if (this.sel === null) return;
    if (!await this.ctx.need('materials', $('mat-delete'))) return;
    if (this.sel === null) return;
    const list = this.list().slice();
    if (!await this.ctx.confirmBox(t('mat_confirm_delete') + ' '
                                   + list[this.sel].name + '?')) return;
    list.splice(this.sel, 1);
    this.sel = null;
    this.edit = null;
    this.test = null;
    this.saveList(list);
  }

  use() {
    return this.apply(this.edit);
  }

  // Material of the table by its name (resume of an interrupted job)
  applyByName(name) {
    const m = this.list().find((x) => x.name === name);
    if (!m) return Promise.resolve(false);
    return this.apply(m);
  }

  async apply(m) {
    const c = this.ctx;
    const tool = c.api.toolName();
    if (!m || !tool) return false;
    if (c.jobRunning()) { c.toast(t('busy_job')); return false; }
    const name = (m.name || '').replace(/"/g, "'");
    const args = ['SET_CNC_TOOL TOOL=' + tool.split(' ')[1]];
    // An edge start row has no pierce values: keep those of the torch
    if (m.pierce_delay !== null && m.pierce_delay !== undefined) {
      args.push('PIERCE_DELAY=' + num(m.pierce_delay));
    }
    if (m.pierce_height !== null && m.pierce_height !== undefined) {
      args.push('PIERCE_HEIGHT=' + num(m.pierce_height));
    }
    args.push('CUT_HEIGHT=' + num(m.cut_height), 'MATERIAL="' + name + '"');
    // Feed, current and kerf are kept by the core for the interface; the
    // pierce cycle takes the touch values (only the ones that are set)
    const defs = c.toolDefaults ? c.toolDefaults() : {};
    for (const [k, a] of [['feed', 'CUT_FEED'], ['amps', 'AMPS'],
      ['kerf', 'KERF'], ['touch_speed', 'TOUCH_SPEED'],
      ['safe_height', 'SAFE_HEIGHT'], ['switch_travel', 'SWITCH_TRAVEL']]) {
      let v = m[k];
      // A material without its own touch value uses the machine value, not
      // the one of the previously used material
      if ((v === null || v === undefined || v === '') && DEFAULTED.includes(k)) {
        v = defs[k];
      }
      if (v !== null && v !== undefined && v !== '' && Number(v) >= 0
          && !(a === 'TOUCH_SPEED' && !Number(v))) {
        args.push(a + '=' + num(v));
      }
    }
    try {
      await c.api.gcode(args.join(' '));
      c.toast(t('mat_applied') + ': ' + m.name);
      return true;
    } catch (e) { return false; /* in the console */ }
  }

  editField(key, anchor) {
    const c = this.ctx;
    const f = FIELDS.find((x) => x[0] === key);
    const len = f[4];
    c.openKeypad({
      label: t(f[1]), anchor, title: this.edit.name, hint: unit(c, f),
      start: fmt(c, this.edit[key], f), units: len,
      onOk: (v) => {
        if (v < 0) return;
        this.edit[key] = Number(v.toFixed(4));
        this.edit.src = Object.assign({}, this.edit.src, { [key]: 'user' });
        this.render();
      },
    });
  }

  testAction(act, anchor) {
    const c = this.ctx;
    const o = this.test;
    if (act.startsWith('range:')) {
      o.to = Number(act.slice(6));
      o.from = -o.to;
    } else if (act.startsWith('step:')) {
      o.step = Number(act.slice(5));
    } else if (act.startsWith('z:')) {
      o.z = act.slice(2);
    } else if (act === 'length' || act === 'switchOffset') {
      c.openKeypad({
        label: t(act === 'length' ? 'mt_length' : 'mt_switch'), anchor,
        title: this.edit.name, hint: 'mm', start: String(o[act]),
        onOk: (v) => {
          if (v <= 0 || v > (act === 'length' ? 500 : 20)) return;
          o[act] = Number(v.toFixed(2));
          this.render();
        },
      });
      return;
    } else if (act === 'make') {
      this.makeTest();
      return;
    }
    this.render();
  }

  async makeTest() {
    const c = this.ctx;
    if (!this.edit || !await c.need('materials', $('mat-test-open'))) return;
    const m = this.edit;
    const r = speedTest(m, this.test);
    if (r.errors.length) {
      c.toast(r.errors.map((e) => t(e)).join(' '));
      return;
    }
    const name = testFileName(m);
    const fd = new FormData();
    fd.append('file', new Blob([r.text], { type: 'text/plain' }), name);
    try {
      const res = await fetch('/server/files/upload',
                              { method: 'POST', body: fd,
                                headers: c.api.authHeaders() });
      if (!res.ok) throw new Error(res.status + ' ' + res.statusText);
      this.lastTest = Object.assign({ name }, r);
      c.toast(t('mt_made') + ': ' + name);
      this.render();
    } catch (e) {
      c.log('!! ' + name + ': ' + e.message);
    }
  }

  visible(list) {
    return list.map((m, i) => [m, i]).filter(([m]) => this.filter === 'all'
      || (this.filter === 'own' ? !m.material : m.material === this.filter));
  }

  render() {
    const c = this.ctx;
    const list = this.list();
    const tool = c.api.toolName();
    const active = tool ? (c.api.status[tool] || {}).material : '';
    c.setHtml($('mat-filter'), FILTERS.map((f) => '<button data-matf="'
      + f + '"' + (f === this.filter ? ' class="sel"' : '') + '>'
      + c.esc(t('matf_' + f)) + '</button>').join(''));
    c.setHtml($('mat-list'), this.visible(list).map(([m, i]) =>
      '<button class="mat-row' + (i === this.sel ? ' sel' : '')
      + '" data-mat="' + i + '"><span class="grow"><b>' + c.esc(m.name)
      + '</b><small>' + fmt(c, m.feed, FIELDS[1]) + ' '
      + unit(c, FIELDS[1]) + ' · ' + (m.amps || 0) + ' A'
      + (m.edge_start ? ' · ' + c.esc(t('mat_edge_short')) : '')
      + '</small></span>' + statusBadge(c, m)
      + (m.name === active ? '<span class="badge">'
        + c.esc(t('mat_active')) + '</span>' : '') + '</button>').join(''));
    const canEdit = c.can('materials');
    $('mat-lock').hidden = canEdit;
    $('mat-chart').hidden = !canEdit || !this.ctx.store.get('materials', null)
      || mergeChart(list).added === 0;
    const m = this.edit;
    $('mat-editor').hidden = !m;
    $('mat-empty').hidden = !!m;
    if (!m) return;
    if (document.activeElement !== $('mat-name')) $('mat-name').value = m.name;
    $('mat-name').readOnly = !canEdit;
    const src = m.src || {};
    c.setHtml($('mat-fields'), FIELDS.map((f) => '<button class="param" '
      + 'data-mf="' + f[0] + '"><small>'
      + c.esc(t(f[1])) + '</small><b>' + fieldValue(c, m, f) + '</b><small>'
      + unit(c, f) + (src[f[0]] ? ' · ' + c.esc(srcShort(src[f[0]]))
        : '') + '</small></button>').join(''));
    c.setHtml($('mat-state'), stateHtml(c, m));
    $('mat-verify').textContent = t(m.status === 'verified' ? 'mat_unverify'
      : 'mat_verify');
    $('mat-test-open').setAttribute('aria-pressed', String(!!this.test));
    this.renderTest();
    // FluidNC: the program carries its own heights and delays
    const apply = (((c.api.status.machine || {}).features || {})
      .materials_apply) !== false;
    $('mat-fnc').hidden = apply;
    $('mat-use').hidden = !apply;
    $('mat-use').disabled = !tool || !c.ready() || c.jobRunning();
  }

  renderTest() {
    const c = this.ctx;
    const o = this.test;
    const box = $('mat-test');
    box.hidden = !o;
    if (!o) return;
    const m = this.edit;
    const r = speedTest(m, o);
    const seg = (key, vals, cur, label) => '<div class="mt-row"><span>'
      + c.esc(t(label)) + '</span><div class="seg">' + vals.map((v) =>
        '<button data-mt="' + key + ':' + v + '"' + (String(v) === String(cur)
          ? ' class="sel"' : '') + '>' + c.esc(key === 'z' ? t('mt_z_' + v)
          : (key === 'range' ? '±' : '') + v + ' %') + '</button>').join('')
      + '</div></div>';
    let html = '<div class="panel-title">' + c.esc(t('mt_title')) + '</div>'
      + '<p class="muted">' + c.esc(t('mt_help')) + '</p>'
      + seg('range', RANGES, o.to, 'mt_range')
      + seg('step', STEPS, o.step, 'mt_step')
      + seg('z', ['none', 'probe'], o.z, 'mt_z')
      + '<div class="probe-params">'
      + '<button class="param" data-mt="length"><small>'
      + c.esc(t('mt_length')) + '</small><b>' + o.length + '</b><small>mm'
      + '</small></button>'
      + (o.z === 'probe' ? '<button class="param" data-mt="switchOffset">'
        + '<small>' + c.esc(t('mt_switch')) + '</small><b>' + o.switchOffset
        + '</b><small>mm</small></button>' : '')
      + '</div>';
    if (m.edge_start) {
      html += '<p class="acc-warn">' + c.esc(t('mt_edge')) + '</p>';
    }
    html += '<table class="mt-cuts"><thead><tr><th>' + c.esc(t('mt_cut'))
      + '</th><th>%</th><th>' + c.esc(t('mf_feed')) + ' ('
      + unit(c, FIELDS[1]) + ')</th></tr></thead><tbody>'
      + r.cuts.map((x, i) => '<tr><td>' + (i + 1) + (i === 0 ? ' ('
        + c.esc(t('mt_longer')) + ')' : '') + '</td><td>'
        + (x.percent > 0 ? '+' : '') + x.percent + '</td><td>'
        + fmt(c, x.feed, FIELDS[1]) + '</td></tr>').join('')
      + '</tbody></table><p class="muted">' + c.esc(t('mt_sheet')) + ': '
      + fmt(c, r.sheet[0], FIELDS[0]) + ' × ' + fmt(c, r.sheet[1], FIELDS[0])
      + ' ' + unit(c, FIELDS[0]) + '</p>'
      + (r.errors.length ? '<p class="acc-warn">' + c.esc(r.errors
        .map((e) => t(e)).join(' ')) + '</p>' : '')
      + '<div class="row"><button class="b-accent" data-mt="make"'
      + (r.errors.length ? ' disabled' : '') + '>' + c.esc(t('mt_make'))
      + '</button></div>';
    if (this.lastTest) {
      html += '<p class="mt-made">' + c.esc(t('mt_made')) + ': <b>'
        + c.esc(this.lastTest.name) + '</b></p>';
    }
    html += '<details class="mt-eval" open><summary>'
      + c.esc(t('mt_eval_h')) + '</summary><ol>'
      + ['mt_eval1', 'mt_eval2', 'mt_eval3', 'mt_eval4', 'mt_eval5',
         'mt_eval6'].map((k) => '<li>' + c.esc(t(k)) + '</li>').join('')
      + '</ol></details>';
    c.setHtml(box, html);
  }
}

function clone(m) {
  return JSON.parse(JSON.stringify(m || {}));
}

function today() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function fmtDate(iso) {
  if (!iso) return '';
  if (settings.get('lang') === 'en') return iso;
  const [y, mo, d] = iso.split('-').map(Number);
  return d + '. ' + mo + '. ' + y;
}

function statusBadge(c, m) {
  if (m.status === 'verified') {
    return '<span class="badge">' + c.esc(t('mat_verified') + ' '
      + fmtDate(m.verified_on)) + '</span>';
  }
  if (m.status === 'orient') {
    return '<span class="badge badge-warn">' + c.esc(t('mat_orient'))
      + '</span>';
  }
  return '';
}

// Status, warnings and sources of the edited row
function stateHtml(c, m) {
  let h = '<div class="mat-status">' + statusBadge(c, m)
    + (m.material ? '<span class="muted">' + c.esc(materialLabel(m.material))
      + ' · ' + m.thickness + ' mm</span>' : '') + '</div>';
  if (m.status === 'orient') {
    h += '<p class="acc-warn">' + c.esc(t('mat_orient_h')) + '</p>';
  }
  if (m.edge_start) {
    h += '<p class="acc-warn">' + c.esc(t('mat_edge')) + '</p>';
  }
  if (m.limit) {
    h += '<p class="acc-warn">' + c.esc(t('mat_limit')) + '</p>';
  }
  const used = new Set(Object.values(m.src || {})
    .map((s) => String(s).split(' ')[0]).filter((s) => SOURCES[s]));
  if (m.ref_src) used.add(m.ref_src);
  if (used.size || m.ref_feed) {
    h += '<div class="mat-src"><b>' + c.esc(t('mat_sources')) + '</b><ul>'
      + [...used].sort().map((s) => '<li><code>' + s + '</code> '
        + c.esc(SOURCES[s]) + '</li>').join('')
      + '</ul>' + (m.ref_feed ? '<p class="muted">' + c.esc(t('mat_ref')
        .replace('{src}', m.ref_src)) + ': ' + fmt(c, m.ref_feed, FIELDS[1])
        + ' ' + unit(c, FIELDS[1]) + '</p>' : '')
      + ((m.src || {}).feed === 'estimate' ? '<p class="muted">'
        + c.esc(t('mat_estimate')) + '</p>' : '') + '</div>';
  }
  return h;
}

function srcShort(s) {
  if (s === 'user') return t('src_user');
  if (s === 'edge') return t('src_edge');
  if (s === 'estimate') return t('src_estimate');
  return String(s).replace(' (interp)', ' ' + t('src_interp'))
    .replace(' (estimate)', ' ' + t('src_estimate'))
    .replace(/ \d.*$/, '');
}

// Machine defaults (Settings -> Plasma) for fields a material leaves empty
const DEFAULTED = ['touch_speed', 'safe_height', 'switch_travel'];

function fieldValue(c, m, f) {
  if (DEFAULTED.includes(f[0]) && (m[f[0]] === null || m[f[0]] === undefined
      || m[f[0]] === '')) {
    const d = (c.toolDefaults ? c.toolDefaults() : {})[f[0]];
    if (d !== undefined && d !== null) {
      return fmt(c, d, f) + ' (' + c.esc(t('mat_default')) + ')';
    }
  }
  if ((f[0] === 'pierce_height' || f[0] === 'pierce_delay')
      && m.edge_start && (m[f[0]] === null || m[f[0]] === undefined)) {
    return c.esc(t('mat_edge_short'));
  }
  return fmt(c, m[f[0]], f);
}

function num(v) {
  return Number(Number(v || 0).toFixed(3));
}

function fmt(c, v, f) {
  if (v === undefined || v === null || v === '') return '–';
  const val = f[4] ? c.toUnits(Number(v)) : Number(v);
  const inch = f[4] && c.unitName() === 'in';
  return val.toFixed(inch ? Math.max(2, f[3] + 1) : f[3]);
}

function unit(c, f) {
  if (!f[4] || c.unitName() !== 'in') return f[2];
  return f[2].replace('mm', 'in');
}
