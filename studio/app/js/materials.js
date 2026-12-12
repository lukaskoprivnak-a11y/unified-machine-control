// Unimo Studio: Materials tab (cut parameters per material)
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The library is stored machine-wide (store.js). "Use" sends the torch
// parameters with SET_CNC_TOOL; the feed and current are for the CAM and
// the operator (the program sets F, the plasma source sets the current).
import { t } from './i18n.js';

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
  ['kerf', 'mf_kerf', 'mm', 2, true]];

// Starting examples only: the cut chart of the plasma source decides
const EXAMPLES = [
  { name: 'Oceľ 3 mm', thickness: 3, feed: 2500, amps: 45,
    pierce_height: 3.8, pierce_delay: 0.4, cut_height: 1.5,
    arc_voltage: 120, kerf: 1.5 },
  { name: 'Oceľ 6 mm', thickness: 6, feed: 1700, amps: 65,
    pierce_height: 4.0, pierce_delay: 0.7, cut_height: 1.5,
    arc_voltage: 125, kerf: 1.8 },
  { name: 'Hliník 3 mm', thickness: 3, feed: 3000, amps: 45,
    pierce_height: 3.8, pierce_delay: 0.3, cut_height: 1.5,
    arc_voltage: 125, kerf: 1.6 }];

export class Materials {
  // ctx: api, store, esc, setHtml, openKeypad, confirmBox, toast, log,
  //      jobRunning(), ready(), can(action), unitName, toUnits
  constructor(ctx) {
    this.ctx = ctx;
    this.sel = null;       // index into the list
    this.edit = null;      // copy being edited
    $('mat-list').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-mat]');
      if (!b) return;
      this.sel = Number(b.dataset.mat);
      this.edit = Object.assign({}, this.list()[this.sel]);
      this.render();
    });
    $('mat-fields').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-mf]');
      if (!b || !this.edit) return;
      ev.stopPropagation();
      this.editField(b.dataset.mf, b);
    });
    $('mat-name').oninput = () => {
      if (this.edit) this.edit.name = $('mat-name').value;
    };
    $('mat-add').onclick = () => this.add();
    $('mat-save').onclick = () => this.save();
    $('mat-delete').onclick = () => this.remove();
    $('mat-use').onclick = () => this.use();
  }

  list() {
    return this.ctx.store.get('materials', null) || EXAMPLES;
  }

  async saveList(list) {
    try {
      await this.ctx.store.set('materials', list);
    } catch (e) {
      this.ctx.log('!! ' + e.message);
    }
  }

  add() {
    if (!this.ctx.can('materials')) return;
    const list = this.list().slice();
    list.push(Object.assign({}, EXAMPLES[0], { name: t('mat_new') }));
    this.sel = list.length - 1;
    this.edit = Object.assign({}, list[this.sel]);
    this.saveList(list);
  }

  async save() {
    if (!this.edit || !this.ctx.can('materials')) return;
    const list = this.list().slice();
    this.edit.name = (this.edit.name || '').trim().slice(0, 40)
      || t('mat_new');
    list[this.sel] = Object.assign({}, this.edit);
    await this.saveList(list);
    this.ctx.toast(t('saved'));
  }

  async remove() {
    if (this.sel === null || !this.ctx.can('materials')) return;
    const list = this.list().slice();
    if (!await this.ctx.confirmBox(t('mat_confirm_delete') + ' '
                                   + list[this.sel].name + '?')) return;
    list.splice(this.sel, 1);
    this.sel = null;
    this.edit = null;
    this.saveList(list);
  }

  async use() {
    const c = this.ctx;
    const m = this.edit;
    const tool = c.api.toolName();
    if (!m || !tool) return;
    if (c.jobRunning()) { c.toast(t('busy_job')); return; }
    const name = (m.name || '').replace(/"/g, "'");
    try {
      await c.api.gcode('SET_CNC_TOOL TOOL=' + tool.split(' ')[1]
        + ' PIERCE_DELAY=' + num(m.pierce_delay)
        + ' PIERCE_HEIGHT=' + num(m.pierce_height)
        + ' CUT_HEIGHT=' + num(m.cut_height) + ' MATERIAL="' + name + '"');
      c.toast(t('mat_applied') + ': ' + m.name);
    } catch (e) { /* in the console */ }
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
        this.render();
      },
    });
  }

  render() {
    const c = this.ctx;
    const list = this.list();
    const tool = c.api.toolName();
    const active = tool ? (c.api.status[tool] || {}).material : '';
    c.setHtml($('mat-list'), list.map((m, i) => '<button class="mat-row'
      + (i === this.sel ? ' sel' : '') + '" data-mat="' + i + '"><span '
      + 'class="grow"><b>' + c.esc(m.name) + '</b><small>'
      + fmt(c, m.feed, FIELDS[1]) + ' ' + unit(c, FIELDS[1]) + ' · '
      + (m.amps || 0) + ' A</small></span>' + (m.name === active
        ? '<span class="badge">' + c.esc(t('mat_active')) + '</span>' : '')
      + '</button>').join(''));
    const m = this.edit;
    const canEdit = c.can('materials');
    $('mat-editor').hidden = !m;
    $('mat-empty').hidden = !!m;
    $('mat-add').disabled = !canEdit;
    if (!m) return;
    if (document.activeElement !== $('mat-name')) $('mat-name').value = m.name;
    $('mat-name').disabled = !canEdit;
    c.setHtml($('mat-fields'), FIELDS.map((f) => '<button class="param" '
      + 'data-mf="' + f[0] + '"' + (canEdit ? '' : ' disabled') + '><small>'
      + c.esc(t(f[1])) + '</small><b>' + fmt(c, m[f[0]], f) + '</b><small>'
      + unit(c, f) + '</small></button>').join(''));
    $('mat-save').disabled = !canEdit;
    $('mat-delete').disabled = !canEdit;
    // FluidNC: the program carries its own heights and delays
    const apply = (((c.api.status.machine || {}).features || {})
      .materials_apply) !== false;
    $('mat-fnc').hidden = apply;
    $('mat-use').hidden = !apply;
    $('mat-use').disabled = !tool || !c.ready() || c.jobRunning();
  }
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
