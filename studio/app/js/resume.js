// Unimo Studio: resume of an interrupted program
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The core keeps the resume point of an interrupted program (cnc_resume),
// the API server builds the continuation program (studio_resume). This
// module is the bar in the program view and the window where the operator
// chooses where to continue, sees the start point in the preview, and
// starts the continuation (after a confirmation).
import { t, loc } from './i18n.js';

const $ = (id) => document.getElementById(id);
const REASONS = ['paused', 'held', 'stopped', 'estop', 'error',
  'interrupted', 'running'];

// Name of a program for the operator: the continuation keeps the name of the
// interrupted program (the server writes _resume/<name>_resume.gcode)
export function programName(path) {
  const m = /^_resume\/(.+)_resume(\.\w+)$/.exec(String(path || ''));
  return m ? m[1] + ' (' + t('pr_resumed') + ')' : String(path || '');
}

// Why the program is not running: pause reasons of the torch first
export function reasonText(rec) {
  if (!rec) return '';
  if (rec.reason === 'no_arc' || rec.reason === 'arc_lost') {
    return t('rs_r_' + rec.reason);
  }
  const s = REASONS.includes(rec.state) ? rec.state : 'running';
  return t('rs_r_' + s) + (rec.reason && s === 'estop'
    && rec.reason !== 'E-STOP' ? ' (' + rec.reason + ')' : '');
}

export function marksFor(st, prepared) {
  const out = [];
  const stop = (prepared && prepared.stop)
    || (st && st.record && st.record.work
      && { x: st.record.work[0], y: st.record.work[1] });
  if (stop) out.push({ x: stop.x, y: stop.y, kind: 'stop',
                       label: t('rs_mark_stop') });
  if (prepared && prepared.start) {
    out.push({ x: prepared.start.x, y: prepared.start.y, kind: 'start',
               label: t('rs_mark_start') });
  }
  return out;
}

export class ResumePanel {
  // ctx: api, esc, confirmBox, toast, jobRunning, openKeypad, preview,
  //      showFile(rel), startFile(path), applyMaterial(name), homed(),
  //      toolMaterial(), need
  constructor(ctx) {
    this.ctx = ctx;
    this.st = null;
    this.prepared = null;
    this.mode = 'point';
    this.back = 5;
    this.line = 0;
    this.box = null;
    this.key = '';
  }

  core() {
    return this.ctx.api.status.cnc_resume || {};
  }

  // Called with every render: the bar is shown while a record exists and
  // nothing runs
  update() {
    const c = this.core();
    const show = !!c.available && !c.running && !this.ctx.jobRunning()
      && this.ctx.api.connected;
    const bar = $('resume-bar');
    if (!bar) return;
    bar.hidden = !show || !!this.box;
    if (!show) {
      if (this.key) { this.key = ''; this.ctx.preview.setMarks([]); }
      return;
    }
    const key = [c.state, c.reason].join('|');
    if (key !== this.key) {
      this.key = key;
      bar.querySelector('b').textContent = t('rs_bar') + ': '
        + reasonText({ state: c.state, reason: c.reason });
    }
  }

  async load() {
    try {
      this.st = await this.ctx.api.call('server.studio_resume.state');
    } catch (e) {
      this.st = null;
      this.ctx.toast(t('rs_err') + ': ' + e.message);
    }
    return this.st;
  }

  async open() {
    const st = await this.load();
    if (!st || !st.available) return;
    this.prepared = null;
    const rec = st.record || {};
    if (!st.file_exists) { this.ctx.toast(t('rs_gone')); return; }
    if (st.file_rel) this.ctx.showFile(st.file_rel);
    this.ctx.preview.setMarks(marksFor(st, null));
    this.line = st.line || 1;
    if (rec.reason === 'arc_lost' || rec.reason === 'no_arc') {
      this.mode = 'back';
    }
    this.draw();
  }

  close() {
    if (this.box) { this.box.remove(); this.box = null; }
  }

  warnText(w) {
    return t('rs_w_' + w);
  }

  draw() {
    const c = this.ctx;
    const st = this.st;
    const rec = st.record || {};
    if (!this.box) {
      this.box = document.createElement('div');
      this.box.className = 'modal-back';
      this.box.addEventListener('click', (ev) => this.click(ev));
      this.box.addEventListener('change', (ev) => this.pickPart(ev));
      document.body.appendChild(this.box);
    }
    const w = rec.work || [0, 0, 0];
    const homed = c.homed();
    const trusted = st.trusted;
    const blocked = !trusted || !homed || st.busy;
    const p = this.prepared;
    const modes = ['point', 'back', 'line'];
    let h = '<div class="modal rs-modal" role="dialog" aria-modal="true">'
      + '<h3>' + c.esc(t('rs_title')) + '</h3>'
      + '<div class="rs-info"><div><span class="muted">' + c.esc(t('rs_file'))
      + '</span> <b>' + c.esc(programName(st.file_rel || rec.file)) + '</b> · '
      + c.esc(t('rs_at_line').replace('{n}', st.line).replace('{m}', st.lines))
      + '</div><div><span class="muted">' + c.esc(t('rs_why')) + '</span> <b>'
      + c.esc(reasonText(rec)) + '</b> · <span class="muted">'
      + c.esc(t('rs_pos')) + '</span> <b class="mono">X' + w[0].toFixed(2)
      + ' Y' + w[1].toFixed(2) + ' Z' + w[2].toFixed(2) + '</b></div>'
      + (rec.material ? '<div><span class="muted">' + c.esc(t('rs_material'))
        + '</span> <b>' + c.esc(rec.material) + '</b></div>' : '')
      + '</div>';
    if (!trusted) {
      h += '<p class="acc-warn">' + c.esc(t('rs_untrusted')) + '</p>'
        + '<div class="row"><button data-rs="trust">' + c.esc(t('rs_trust'))
        + '</button></div>';
    } else if (!homed) {
      h += '<p class="acc-warn">' + c.esc(t('rs_not_homed')) + '</p>';
    }
    h += '<div class="panel-title">' + c.esc(t('rs_mode')) + '</div>'
      + '<div class="seg">' + modes.map((m) => '<button data-rs="mode" '
        + 'data-mode="' + m + '" class="' + (this.mode === m ? 'sel' : '')
        + '">' + c.esc(t('rs_m_' + m)) + '</button>').join('') + '</div>'
      + '<p class="muted">' + c.esc(t('rs_h_' + this.mode)) + '</p>';
    if (this.mode === 'back') {
      h += '<div class="probe-params"><button class="param" data-rs="back">'
        + '<small>' + c.esc(t('rs_back_mm')) + '</small><b>' + this.back
        + '</b><small>mm</small></button></div>';
    } else if (this.mode === 'line') {
      h += '<div class="probe-params"><button class="param" '
        + 'data-rs="line"><small>' + c.esc(t('rs_line')) + '</small><b>'
        + this.line + '</b><small>/ ' + st.lines + '</small></button>'
        + (st.parts.length ? '<select data-rs="part"><option value="">'
          + c.esc(t('rs_part_none')) + '</option>' + st.parts.map((x) =>
          '<option value="' + x.line + '"' + (x.line === this.line
            ? ' selected' : '') + '>' + c.esc(x.no + ': ' + x.label)
          + '</option>').join('') + '</select>' : '') + '</div>';
    }
    h += '<div class="row"><button class="b-accent grow" data-rs="prepare"'
      + (st.busy ? ' disabled' : '') + '>' + c.esc(t('rs_prepare'))
      + '</button></div>';
    if (p) {
      h += '<div class="rs-prep"><b>' + c.esc(t('rs_prepared')) + '</b> · '
        + c.esc(t('rs_start_at')) + ' <span class="mono">X' + p.start.x
        + ' Y' + p.start.y + (p.start.safe_z !== null
          ? ' (Z' + p.start.safe_z + ')' : '') + '</span> · '
        + c.esc(t(p.torch ? 'rs_relight'
          : p.torch_later ? 'rs_light_cut' : 'rs_no_relight')) + ' · '
        + c.esc(t('rs_lines')) + ' ' + p.lines + '<br><span class="muted">'
        + c.esc(t('rs_file_out')) + ': ' + c.esc(programName(p.file))
        + '</span>'
        + p.warnings.map((x) => '<p class="acc-warn">'
          + c.esc(this.warnText(x)) + '</p>').join('') + '</div>';
    }
    h += '<div class="row"><button data-rs="discard">' + c.esc(t('rs_discard'))
      + '</button><span class="grow"></span><button data-rs="close">'
      + c.esc(t('close')) + '</button><button class="b-accent" '
      + 'data-rs="start"' + (p && !blocked ? '' : ' disabled') + '>'
      + c.esc(t('rs_start')) + '</button></div></div>';
    this.box.innerHTML = h;
  }

  // A part (contour) chosen from the list: continue at its first line
  pickPart(ev) {
    if (ev.target.dataset.rs !== 'part' || !ev.target.value) return;
    this.line = Number(ev.target.value);
    this.prepared = null;
    this.ctx.preview.setMarks(marksFor(this.st, null));
    this.draw();
  }

  async click(ev) {
    const c = this.ctx;
    const b = ev.target.closest('[data-rs]');
    if (!b) {
      if (ev.target === this.box) this.close();
      return;
    }
    const act = b.dataset.rs;
    if (act === 'close') { this.close(); return; }
    if (act === 'mode') {
      this.mode = b.dataset.mode;
      this.prepared = null;
      c.preview.setMarks(marksFor(this.st, null));
      this.draw();
    } else if (act === 'back') {
      c.openKeypad({ label: t('rs_back_mm'), anchor: b, units: true,
        title: t('rs_m_back'), hint: 'mm', start: String(this.back),
        onOk: (v) => {
          if (v < 0 || v > 1000) return;
          this.back = Number(v.toFixed(1));
          this.prepared = null;
          this.draw();
        } });
    } else if (act === 'line') {
      c.openKeypad({ label: t('rs_line'), anchor: b, units: false,
        title: t('rs_m_line'), start: String(this.line),
        onOk: (v) => {
          const n = Math.round(v);
          if (n < 1 || n > this.st.lines) return;
          this.line = n;
          this.prepared = null;
          this.draw();
        } });
    } else if (act === 'trust') {
      if (!await c.confirmBox(t('rs_trust_q'))) return;
      try {
        await c.api.call('server.studio_resume.trust', {});
        await this.load();
      } catch (e) { c.toast(t('rs_err') + ': ' + loc(e.message)); }
      this.draw();
    } else if (act === 'prepare') {
      await this.prepare();
    } else if (act === 'start') {
      await this.start();
    } else if (act === 'discard') {
      if (!await c.confirmBox(t('rs_discard_q'))) return;
      try {
        await c.api.call('server.studio_resume.clear', {});
      } catch (e) { c.toast(loc(e.message)); return; }
      c.preview.setMarks([]);
      this.close();
    }
  }

  async prepare() {
    const c = this.ctx;
    const p = { mode: this.mode };
    if (this.mode === 'back') p.back_mm = this.back;
    if (this.mode === 'line') p.line = this.line;
    try {
      this.prepared = await c.api.call('server.studio_resume.prepare', p);
    } catch (e) {
      this.prepared = null;
      c.toast(t('rs_err') + ': ' + loc(e.message));
    }
    c.preview.setMarks(marksFor(this.st, this.prepared));
    this.draw();
  }

  async start() {
    const c = this.ctx;
    const rec = (this.st && this.st.record) || {};
    if (!this.prepared) return;
    if (!await c.confirmBox(t('rs_confirm_start'))) return;
    // The material of the interrupted job (lost after a restart)
    if (rec.material && c.toolMaterial() !== rec.material) {
      const done = await c.applyMaterial(rec.material);
      c.toast(t(done ? 'rs_material_set' : 'rs_material_missing')
        .replace('{m}', rec.material));
    }
    this.close();
    c.preview.setMarks([]);
    c.startFile(this.prepared.file);
  }
}
