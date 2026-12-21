// Unimo Studio: CNC mill (spindle, coolant, tool table, tool change)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// For [machine] type: mill. The Operation tab gets the spindle and
// coolant panel, every tab the tool change banner (M6 waits for the
// operator), the Tools tab the tool table with measuring on the tool
// setter. Everything comes from the status objects cnc_spindle,
// cnc_coolant, cnc_toolchange and cnc_coords of the core.
import { t } from './i18n.js';

const $ = (id) => document.getElementById(id);
const RPM_DEFAULT = 12000;

function fmtRpm(v) {
  if (typeof v !== 'number' || isNaN(v)) return '–';
  // Thin space as the thousands separator, the same in SK and EN
  return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function quote(s) {
  return '"' + String(s || '').replace(/"/g, "'").slice(0, 40) + '"';
}

export class MillPanel {
  // ctx: api, esc, setHtml, ready(), jobRunning(), openKeypad, confirmBox,
  //      toast, send, can(action), fmtLen, toUnits, unitName
  constructor(ctx) {
    this.ctx = ctx;
    this.sel = null;             // tool number being edited
    this.edit = null;            // {tool, name, diameter, length}
    $('tool-tiles').addEventListener('click', (ev) => this.runClick(ev));
    $('tc-banner').addEventListener('click', (ev) => {
      if (ev.target.closest('#tc-resume')) this.ctx.send('CNC_RESUME');
    });
    $('tl-list').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-tl]');
      if (!b) return;
      this.select(Number(b.dataset.tl));
    });
    $('tl-fields').addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-tf]');
      if (!b || !this.edit) return;
      ev.stopPropagation();
      if (!await this.ctx.need('tools', b)) return;
      if (this.edit) this.editField(b.dataset.tf, b);
    });
    $('tl-name').onclick = async () => {
      if (!this.ctx.can('tools')) await this.ctx.need('tools', $('tl-name'));
    };
    $('tl-name').oninput = () => {
      if (this.edit && this.ctx.can('tools')) this.edit.name = $('tl-name').value;
    };
    $('tl-add').onclick = () => this.add();
    $('tl-save').onclick = () => this.save();
    $('tl-delete').onclick = () => this.remove();
    $('tl-load').onclick = () => this.load();
    $('tl-measure').onclick = () => this.measure(false);
    $('tl-reference').onclick = () => this.measure(true);
  }

  st(name) {
    return this.ctx.api.status[name] || {};
  }

  tools() {
    return this.st('cnc_coords').tools || [];
  }

  toolLabel(n) {
    if (!n) return t('ml_no_tool');
    const tl = this.tools().find((x) => x.tool === n);
    return 'T' + n + (tl && tl.name ? ' · ' + tl.name : '');
  }

  // ---------------------------------------------------- Operation tab
  title() {
    return t('tool_mill');
  }

  tiles(ok) {
    const c = this.ctx;
    const sp = this.st('cnc_spindle');
    const cl = this.st('cnc_coolant');
    const cc = this.st('cnc_coords');
    const tc = this.st('cnc_toolchange');
    const has = (o) => c.api.objects.includes(o);
    const busy = !ok || c.jobRunning() || tc.waiting;
    let html = '';
    if (has('cnc_spindle')) {
      const dir = sp.direction || 'off';
      const ph = sp.phase || 'off';
      html += tile(t('ml_spindle'), ok ? t('ml_ph_' + ph) : '–',
                   !ok ? '' : ph === 'at_speed' ? 'ok' : dir !== 'off'
                     || ph === 'spin_down' ? 'on' : '')
        + tile(t('ml_rpm'), ok ? fmtRpm(sp.rpm_actual) + ' / '
               + fmtRpm(sp.rpm_command) : '–')
        + tile(t('ml_tool'), ok ? this.toolLabel(tc.current || cc.tool)
               : '–', '', true);
      // The running direction is the highlighted button
      html += '<div class="tile-wide sp-btns"><button class="'
        + (dir === 'cw' ? 'b-green' : 'b-dim') + '" data-sp="M3" '
        + 'aria-pressed="' + (dir === 'cw') + '"' + (busy ? ' disabled' : '')
        + ' aria-label="' + c.esc(t('ml_cw')) + '">' + c.esc(t('ml_cw_s'))
        + '</button><button class="' + (dir === 'ccw' ? 'b-green' : 'b-dim')
        + '" data-sp="M4" aria-pressed="' + (dir === 'ccw') + '"'
        + (busy || !sp.has_dir
          ? ' disabled' : '') + ' aria-label="' + c.esc(t('ml_ccw')) + '">'
        + c.esc(t('ml_ccw_s')) + '</button>'
        + '<button class="b-dim" data-sp="M5"' + (ok && dir !== 'off'
          && !c.jobRunning() ? '' : ' disabled') + ' aria-label="'
        + c.esc(t('ml_stop')) + '">' + c.esc(t('ml_stop_s'))
        + '</button></div>';
      const ovr = Math.round(sp.override || 100);
      html += '<div class="ovr tile-wide sp-ovr"><button data-spovr="-10"'
        + (ok ? '' : ' disabled') + ' aria-label="' + c.esc(t('ml_ovr_down'))
        + '">−</button><div class="ovr-val"><b>' + ovr + ' %</b><span '
        + 'class="muted">' + c.esc(t('ml_ovr')) + '</span></div><button '
        + 'data-spovr="10"' + (ok ? '' : ' disabled') + ' aria-label="'
        + c.esc(t('ml_ovr_up')) + '">+</button></div>';
    }
    if (has('cnc_coolant')) {
      for (const [key, code] of [['mist', 'M7'], ['flood', 'M8']]) {
        if (!cl['has_' + key]) continue;
        const on = !!cl[key];
        html += '<button class="' + (on ? 'b-accent' : 'b-dim') + '" '
          + 'data-cool="' + key + '" aria-pressed="' + on + '"'
          + (ok ? '' : ' disabled') + '>' + c.esc(t('ml_' + key)) + ' '
          + code + '</button>';
      }
    }
    if (sp.last_error) {
      html += '<div class="tile tile-wide"><div class="v bad">'
        + c.esc(sp.last_error) + '</div></div>';
    }
    return html;
  }

  runClick(ev) {
    const b = ev.target.closest('button');
    if (!b || b.disabled) return;
    const c = this.ctx;
    const d = b.dataset;
    if (d.sp === 'M5') c.send('M5');
    else if (d.sp) {
      ev.stopPropagation();
      const sp = this.st('cnc_spindle');
      c.openKeypad({ label: t(d.sp === 'M3' ? 'ml_cw' : 'ml_ccw'),
        title: t('ml_rpm_set'), hint: 'ot/min', anchor: b, units: false,
        start: String(Math.round(sp.rpm_programmed || RPM_DEFAULT)),
        onOk: (v) => {
          const max = sp.max_rpm || 24000;
          if (!(v > 0) || v > max) {
            c.toast(t('ml_rpm_range') + ' ' + fmtRpm(max));
            return;
          }
          c.send(d.sp + ' S' + Math.round(v));
        } });
    } else if (d.spovr) {
      const cur = this.st('cnc_spindle').override || 100;
      const v = Math.min(200, Math.max(10, Math.round(cur / 10) * 10
                                       + Number(d.spovr)));
      c.send('CNC_SPINDLE_OVERRIDE S=' + v);
    } else if (d.cool) {
      const cl = this.st('cnc_coolant');
      const other = d.cool === 'mist' ? 'flood' : 'mist';
      if (!cl[d.cool]) c.send(d.cool === 'mist' ? 'M7' : 'M8');
      else {
        // M9 switches both off: switch the other one on again
        c.send('M9' + (cl[other] ? '\n' + (other === 'mist' ? 'M7' : 'M8')
                       : ''));
      }
    }
  }

  // Tool change banner (every tab)
  renderBanner() {
    const tc = this.st('cnc_toolchange');
    const el = $('tc-banner');
    const show = !!tc.waiting;
    el.hidden = !show;
    if (!show) return;
    const n = tc.selected !== null && tc.selected !== undefined
      ? tc.selected : tc.current;
    $('tc-text').textContent = t('ml_tc_insert') + ' ' + this.toolLabel(n)
      + '. ' + t('ml_tc_press');
  }

  // ------------------------------------------------------- Tools tab
  select(n) {
    const tl = this.tools().find((x) => x.tool === n);
    this.sel = n;
    this.edit = tl ? { tool: n, name: tl.name || '', diameter: tl.diameter,
                       length: tl.length }
      : { tool: n, name: '', diameter: 0, length: 0 };
    this.render();
  }

  async add() {
    if (!await this.ctx.need('tools')) return;
    const used = this.tools().map((x) => x.tool);
    let n = 1;
    while (used.includes(n)) n++;
    this.sel = n;
    this.edit = { tool: n, name: '', diameter: 6, length: 0, isNew: true };
    this.render();
  }

  editField(key, anchor) {
    const c = this.ctx;
    const e = this.edit;
    const len = key !== 'tool';
    c.openKeypad({ label: t('ml_f_' + key), anchor, units: len,
      title: 'T' + e.tool, hint: len ? (c.unitName() === 'in' ? 'in' : 'mm')
        : '', start: len ? c.fmtLen(e[key]) : String(e.tool),
      onOk: (v) => {
        if (key === 'tool') {
          if (!(v >= 1 && v <= 999) || Math.round(v) !== v) return;
          e.tool = v;
        } else if (key === 'diameter') {
          if (v < 0) return;
          e.diameter = Number(v.toFixed(4));
        } else {
          e.length = Number(v.toFixed(4));
        }
        this.render();
      } });
  }

  async save() {
    const c = this.ctx;
    const e = this.edit;
    if (!e || !await c.need('tools')) return;
    try {
      await c.api.gcode('CNC_TOOL_SET T=' + e.tool + ' LENGTH='
        + Number(e.length || 0).toFixed(4) + ' DIAMETER='
        + Number(e.diameter || 0).toFixed(4) + ' NAME=' + quote(e.name));
      this.sel = e.tool;
      e.isNew = false;
      c.toast(t('saved'));
    } catch (err) { /* in the console */ }
  }

  async remove() {
    const c = this.ctx;
    const e = this.edit;
    if (!e || e.isNew || !await c.need('tools')) return;
    if (!await c.confirmBox(t('ml_confirm_delete') + ' T' + e.tool + '?')) {
      return;
    }
    try {
      await c.api.gcode('CNC_TOOL_DELETE T=' + e.tool);
      this.sel = null;
      this.edit = null;
      this.render();
    } catch (err) { /* in the console */ }
  }

  async load() {
    const c = this.ctx;
    const e = this.edit;
    if (!e) return;
    if (c.jobRunning()) { c.toast(t('busy_job')); return; }
    if (!await c.confirmBox(t('ml_confirm_load') + ' T' + e.tool + '?')) {
      return;
    }
    // M6 waits for Start: do not wait for the reply here
    c.send('CNC_TOOL_SELECT T=' + e.tool + '\nM6');
  }

  async measure(reference) {
    const c = this.ctx;
    const tc = this.st('cnc_toolchange');
    const e = this.edit;
    const n = tc.current || 0;
    if (!e || !n) { c.toast(t('ml_load_first')); return; }
    if (c.jobRunning()) { c.toast(t('busy_job')); return; }
    if (!await c.confirmBox(t(reference ? 'ml_confirm_ref'
                                        : 'ml_confirm_measure')
                            + ' (T' + n + ')')) return;
    c.send('CNC_TOOL_MEASURE T=' + n + (reference ? ' REFERENCE=1' : ''));
  }

  render() {
    const c = this.ctx;
    const tools = this.tools();
    const cc = this.st('cnc_coords');
    const tc = this.st('cnc_toolchange');
    const current = tc.current || cc.tool || 0;
    const canEdit = c.can('tools');
    c.setHtml($('tl-list'), tools.length ? tools.map((x) => '<button '
      + 'class="mat-row' + (x.tool === this.sel ? ' sel' : '') + '" data-tl="'
      + x.tool + '"><span class="tl-num">T' + x.tool + '</span><span '
      + 'class="grow"><b>' + c.esc(x.name || t('ml_unnamed')) + '</b><small>Ø '
      + c.fmtLen(x.diameter) + ' · ' + c.esc(t('ml_f_length')) + ' '
      + c.fmtLen(x.length) + '</small></span>' + (x.tool === current
        ? '<span class="badge">' + c.esc(t('ml_in_spindle')) + '</span>' : '')
      + '</button>').join('') : '<p class="muted">' + c.esc(t('ml_empty'))
      + '</p>');
    const ref = cc.tool_reference;
    const lm = tc.last_measure;
    c.setHtml($('tl-info'), tile(t('ml_tool'), this.toolLabel(current))
      + tile(t('ml_offset'), cc.tool ? 'H' + cc.tool + ' · '
             + c.fmtLen(cc.tool_offset) : t('ml_offset_none'))
      + tile(t('ml_reference'), ref === null || ref === undefined
             ? t('ml_ref_none') : 'Z ' + c.fmtLen(ref),
             ref === null || ref === undefined ? 'warn' : '')
      + tile(t('ml_last_measure'), lm ? 'T' + lm.tool + ': '
             + (lm.reference ? t('ml_reference') : c.fmtLen(lm.length))
             : '–'));
    const e = this.edit;
    $('tl-editor').hidden = !e;
    $('tl-empty').hidden = !!e;
    if (!e) return;
    if (document.activeElement !== $('tl-name')) $('tl-name').value = e.name;
    $('tl-name').readOnly = !canEdit;
    // The number of a stored tool is fixed (a new number = a new tool)
    const f = (key, val) => '<button class="param" data-tf="' + key + '"'
      + (key !== 'tool' || e.isNew ? '' : ' disabled') + '><small>' + c.esc(t('ml_f_' + key))
      + '</small><b>' + val + '</b><small>' + (key === 'tool' ? ''
        : (c.unitName() === 'in' ? 'in' : 'mm')) + '</small></button>';
    c.setHtml($('tl-fields'), f('tool', 'T' + e.tool)
      + f('diameter', c.fmtLen(e.diameter)) + f('length', c.fmtLen(e.length)));
    const ok = c.ready() && !c.jobRunning() && !tc.waiting;
    $('tl-delete').disabled = !!e.isNew;
    $('tl-load').disabled = !ok || e.isNew || e.tool === current;
    $('tl-measure').disabled = !ok || !tc.has_setter || !current
      || e.tool !== current;
    $('tl-reference').disabled = !ok || !tc.has_setter || !current
      || e.tool !== current;
  }
}

function tile(key, value, cls, wide) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;',
    '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  return '<div class="tile' + (wide ? ' tile-wide tile-row' : '')
    + '"><div class="k">' + esc(key) + '</div>'
    + '<div class="v ' + (cls || '') + '">' + esc(value) + '</div></div>';
}
