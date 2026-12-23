// Unimo Studio: STEP import in the "Príprava" tab (file -> recognition screen)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The file is read and recognised by step-worker.js on this device (own
// thread, time limit, Cancel button, nothing freezes). The result is shown
// for the operator to confirm or correct. A sheet then goes on as a part to
// the layout; a tube or rectangular tube is saved (record only in 0.7.0).
import { t } from './i18n.js';
import { STEP_MAX_BYTES } from './cam-step.js';

const LIST_KEY = 'step_profiles';
const TIME_LIMIT_S = 180;

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

const num = (v) => (v === null || v === undefined ? '' : String(v));

export class StepImport {
  // prep: the Prepare tab (ctx, parts, files, render, dirty)
  constructor(prep) {
    this.prep = prep;
    this.phase = 'idle';      // idle | loading | review | reject | error
    this.stage = '';
    this.name = '';
    this.msg = '';
    this.rec = null;
    this.part = null;
    this.worker = null;
    this.timer = null;
  }

  // ---- reading ---------------------------------------------------------
  pick() {
    const el = document.getElementById('step-file');
    if (el) el.click();
  }

  fail(phase, text) {
    this.stop();
    this.phase = phase;
    this.msg = text;
    this.prep.render();
  }

  stop() {
    if (this.worker) { this.worker.terminate(); this.worker = null; }
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
  }

  start(file) {
    this.stop();
    this.name = file.name;
    this.rec = null;
    this.part = null;
    if (!/\.(step|stp)$/i.test(file.name)) {
      this.fail('error', t('step_err_ext')); return;
    }
    if (!file.size) { this.fail('error', t('step_err_empty')); return; }
    if (file.size > STEP_MAX_BYTES) {
      this.fail('error', f('step_err_size',
        { mb: (file.size / 1048576).toFixed(1) }));
      return;
    }
    if (typeof WebAssembly !== 'object' || typeof Worker !== 'function') {
      this.fail('error', t('step_err_wasm')); return;
    }
    this.phase = 'loading';
    this.stage = 'lib';
    this.prep.render();
    file.arrayBuffer().then((buf) => {
      if (this.phase !== 'loading') return;
      let w;
      try {
        w = new Worker(new URL('./step-worker.js', import.meta.url),
          { type: 'module' });
      } catch (e) {
        this.fail('error', t('step_err_wasm')); return;
      }
      this.worker = w;
      w.onmessage = (ev) => this.onMsg(ev.data);
      w.onerror = (ev) => {
        this.fail('error', f('step_err_worker',
          { err: (ev && ev.message) || '?' }));
      };
      this.timer = setTimeout(() => {
        this.fail('error', f('step_err_time', { s: TIME_LIMIT_S }));
      }, TIME_LIMIT_S * 1000);
      w.postMessage({ buf, source: { file: file.name, bytes: file.size } },
        [buf]);
    }).catch((e) => this.fail('error', f('step_err_worker',
      { err: e.message })));
  }

  cancel() {
    if (this.phase !== 'loading') return;
    this.fail('error', t('step_err_cancel'));
  }

  onMsg(d) {
    if (this.phase !== 'loading') return;
    if (d.stage) { this.stage = d.stage; this.prep.render(); return; }
    if (d.error) {
      const m = d.error;
      if (m === 'nowasm') this.fail('error', t('step_err_wasm'));
      else if (m.startsWith('lib:')) {
        this.fail('error', f('step_err_lib', { err: m.slice(4) }));
      } else if (m.startsWith('mem:') || /memory|abort|alloc/i.test(m)) {
        this.fail('error', t('step_err_mem'));
      } else this.fail('error', f('step_err_worker', { err: m }));
      return;
    }
    this.stop();
    const res = d.res;
    if (!res.ok) {
      this.phase = 'reject';
      this.msg = f(res.reason.key, res.reason.args);
    } else {
      this.phase = 'review';
      this.rec = res.record;
      this.part = res.part || null;
      this.rec.name = this.name.replace(/\.[^.]*$/, '').replace(/\W+/g, '_')
        || 'step';
      this.rec.qty = 1;
    }
    this.prep.render();
  }

  // ---- the confirmed part ------------------------------------------------
  close() {
    this.stop();
    this.phase = 'idle';
    this.rec = null;
    this.part = null;
    this.msg = '';
    this.prep.render();
  }

  list() {
    const v = this.prep.ctx.store.get(LIST_KEY, null);
    return v && v.v === 1 && Array.isArray(v.list) ? v.list : [];
  }

  async saveList(list) {
    try { await this.prep.ctx.store.set(LIST_KEY, { v: 1, list }); } catch (e) {
      this.prep.ctx.log('!! ' + e.message);
    }
  }

  async confirm() {
    const rec = this.rec;
    if (!rec) return;
    rec.qty = Math.max(1, Math.floor(+rec.qty) || 1);
    const p = this.prep;
    if (rec.type === 'sheet') {
      const part = this.part;
      let prefix = rec.name;
      for (let k = 2; p.files.some((x) => x.prefix === prefix); k++) {
        prefix = rec.name + '_' + k;
      }
      const id = 'f' + Date.now() + '_' + p.files.length;
      part.name = prefix;
      part.qty = rec.qty;
      part.fid = id;
      part.thickness = rec.sheet.thickness;
      p.parts.push(part);
      p.files.push({ id, name: this.name, prefix, units: 'mm', n: 1 });
      p.units = 'mm';
      p.fname = p.files.length === 1 ? prefix : 'unimo-cam';
      p.ctx.toast(f('step_added', { n: prefix }));
      this.close();
      p.dirty();
      return;
    }
    const list = this.list().slice();
    rec.id = 'p' + Date.now();
    rec.saved = new Date().toISOString().slice(0, 10);
    list.push(rec);
    await this.saveList(list.slice(-200));
    p.ctx.toast(f('step_saved', { n: rec.name }));
    this.close();
  }

  async remove(id) {
    await this.saveList(this.list().filter((x) => x.id !== id));
    this.prep.render();
  }

  // a field of the confirmation screen: "profile.od", "profile.ends.0.angle"
  edit(path, value) {
    const ks = path.split('.');
    const last = ks.pop();
    let o = this.rec;
    for (const k of ks) o = o[k];
    if (last === 'name') o[last] = String(value).replace(/[^\w.-]/g, '_')
      .slice(0, 60) || 'step';
    else if (last === 'qty') o[last] = Math.max(1, Math.floor(+value) || 1);
    else o[last] = value === '' ? null : Math.max(0, +value);
    this.prep.render();
  }

  // ---- events ------------------------------------------------------------
  click(a) {
    if (a === 'step-pick') this.pick();
    else if (a === 'step-cancel') this.cancel();
    else if (a === 'step-ok') this.confirm();
    else if (a === 'step-close') this.close();
  }

  // ---- screens -------------------------------------------------------------
  field(label, path, val, cls) {
    const e = this.prep.ctx.esc;
    return '<label class="cam-f' + (cls ? ' ' + cls : '') + '"><span>'
      + e(label) + '</span><input type="number" inputmode="decimal" '
      + 'data-k="step:' + e(path) + '" value="' + e(num(val))
      + '" step="any" min="0"></label>';
  }

  // import tab: the picker, the state of the reading, the saved profiles
  html() {
    const e = this.prep.ctx.esc;
    let s = '<h3>' + e(t('cam_step_h')) + '</h3>'
      + '<input id="step-file" type="file" accept=".step,.stp,.STEP,.STP" '
      + 'hidden>';
    if (this.phase === 'loading') {
      const key = this.stage === 'lib' ? 'step_loading_lib'
        : (this.stage === 'recognise' ? 'step_loading_rec'
          : 'step_loading_read');
      s += '<p class="cam-step-busy">' + e(f(key, { name: this.name }))
        + '</p><button class="b-dim" data-cam="step-cancel">'
        + e(t('step_cancel')) + '</button>';
    } else {
      s += '<button class="b-accent" data-cam="step-pick">'
        + e(t('cam_step_pick')) + '</button>';
    }
    if (this.phase === 'error') {
      s += '<p class="cam-err" role="alert">' + e(this.name) + ': '
        + e(this.msg) + '</p>';
    }
    if (this.phase === 'reject') {
      s += '<div class="cam-step-rej" role="alert"><b>' + e(this.name)
        + ' – ' + e(t('step_rej_h')) + '</b><p>' + e(this.msg)
        + '</p><button class="b-dim" data-cam="step-close">OK</button></div>';
    }
    s += '<p class="muted">' + e(t('cam_step_note')) + '</p>';
    const list = this.list();
    s += '<h4>' + e(t('step_list_h')) + '</h4>';
    if (!list.length) s += '<p class="muted">' + e(t('step_list_none')) + '</p>';
    else {
      s += '<ul class="cam-files">' + list.map((r) => '<li><span>'
        + e(r.name) + ' <span class="muted">(' + e(this.summary(r)) + ', '
        + e(String(r.qty)) + '×)</span></span><button class="b-dim" '
        + 'data-cam="step-rm" data-id="' + e(r.id) + '">'
        + e(t('cam_remove')) + '</button></li>').join('') + '</ul>'
        + '<p class="muted">' + e(t('step_list_note')) + '</p>';
    }
    return s;
  }

  summary(r) {
    const p = r.profile;
    if (!p) return '';
    const len = p.lengthShort ? p.length + ' / ' + p.lengthShort : p.length;
    return r.kind === 'tube'
      ? t('step_kind_tube') + ' Ø' + p.od + '×' + p.wall + ', ' + len + ' mm'
      : t('step_kind_rect') + ' ' + p.w + '×' + p.h + '×' + p.wall + ', '
        + len + ' mm';
  }

  // the confirmation screen
  review() {
    const e = this.prep.ctx.esc;
    const r = this.rec;
    const unc = new Set(r.uncertain || []);
    const kind = t('step_kind_' + r.kind);
    let s = '<h3>' + e(t('step_rev_h')) + ': ' + e(kind) + '</h3>'
      + '<p class="muted">' + e(this.name) + ' – ' + e(t('step_rev_note'))
      + '</p>';
    s += '<div class="cam-step-pic">' + this.picture() + '</div>';
    s += '<div class="cam-grid">'
      + this.nameField() + this.field(t('step_f_qty'), 'qty', r.qty);
    if (r.type === 'sheet') {
      const sh = r.sheet;
      s += this.field(t('step_f_thick'), 'sheet.thickness', sh.thickness,
        unc.has('thickness') ? 'unc' : '');
      s += '</div><p>' + e(f('step_sheet_info', { w: sh.outline.w,
        h: sh.outline.h, n: sh.holeCount, c: sh.holes.length,
        o: sh.holeCount - sh.holes.length }))
        + (sh.holes.length ? ' Ø ' + e(sh.holes.map((h) => h.d).join(', '))
          : '') + '</p>';
    } else {
      const p = r.profile;
      if (r.kind === 'tube') {
        s += this.field(t('step_f_od'), 'profile.od', p.od,
          unc.has('diameter') ? 'unc' : '');
        s += this.field(t('step_f_wall'), 'profile.wall', p.wall,
          unc.has('wall') ? 'unc' : '');
      } else {
        s += this.field(t('step_f_w'), 'profile.w', p.w);
        s += this.field(t('step_f_h'), 'profile.h', p.h);
        s += this.field(t('step_f_wall'), 'profile.wall', p.wall,
          unc.has('wall') ? 'unc' : '');
        s += this.field(t('step_f_ro'), 'profile.rOuter', p.rOuter,
          unc.has('radius') ? 'unc' : '');
        s += this.field(t('step_f_ri'), 'profile.rInner', p.rInner,
          unc.has('radius') ? 'unc' : '');
      }
      s += this.field(t('step_f_len'), 'profile.length', p.length);
      if (p.lengthShort !== null) {
        s += this.field(t('step_f_short'), 'profile.lengthShort',
          p.lengthShort);
      }
      p.ends.forEach((en, i) => {
        s += this.field(f('step_f_end', { n: i + 1 }),
          'profile.ends.' + i + '.angle', en.angle);
      });
      p.holes.forEach((h, i) => {
        s += this.field(f('step_f_hd', { n: i + 1 }),
          'profile.holes.' + i + '.d', h.d);
        s += this.field(f('step_f_hp', { n: i + 1 }),
          'profile.holes.' + i + '.pos', h.pos);
      });
      s += '</div>';
      if (p.lengthShort !== null) {
        s += '<p><b>' + e(f('step_len_both',
          { a: p.length, b: p.lengthShort })) + '</b></p>';
      }
      if (p.holes.length) {
        s += '<p class="muted">' + p.holes.map((h, i) => (i + 1) + ': '
          + e(h.through ? t('step_hole_through') : t('step_hole_one'))
          + ', ' + h.azimuth + '°').join(' · ') + '</p>';
      }
      s += '<p class="muted">' + e(t('step_prof_info')) + '</p>';
    }
    for (const u of unc) {
      s += '<p class="cam-warn-line">' + e(t('step_unc_' + u)) + '</p>';
    }
    s += '<div class="cam-step-act"><button class="b-accent" '
      + 'data-cam="step-ok">' + e(t(r.type === 'sheet' ? 'step_confirm_sheet'
        : 'step_confirm_prof')) + '</button> <button class="b-dim" '
      + 'data-cam="step-close">' + e(t('step_discard')) + '</button></div>';
    return s;
  }

  nameField() {
    const e = this.prep.ctx.esc;
    return '<label class="cam-f"><span>' + e(t('step_f_name'))
      + '</span><input type="text" data-k="step:name" value="'
      + e(this.rec.name) + '"></label>';
  }

  // small drawing: the outline of a sheet, the side view of a profile
  picture() {
    const r = this.rec;
    const W = 480;
    const H = 200;
    if (r.type === 'sheet') {
      const part = this.part;
      const bb = part.bb;
      const k = Math.min((W - 20) / bb.w, (H - 20) / bb.h);
      const path = [part.outer].concat(part.holes).map((pl) => 'M'
        + pl.map(([x, y]) => (10 + x * k).toFixed(1) + ' '
          + (H - 10 - y * k).toFixed(1)).join('L') + 'Z').join('');
      return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img">'
        + '<path d="' + path + '" fill="var(--field)" fill-rule="evenodd" '
        + 'stroke="var(--text)" stroke-width="1.5"/></svg>';
    }
    const p = r.profile;
    const dia = r.kind === 'tube' ? p.od : p.w;
    const L = p.length;
    const k = (W - 40) / L;
    const hh = Math.max(14, Math.min(H - 60, dia * k));
    const y0 = (H - hh) / 2;
    const slant = (en) => (en.angle ? Math.min(hh, hh * Math.tan(en.angle
      * Math.PI / 180)) : 0);
    // the long side is the upper edge; at a cut end the lower edge is shorter
    const s0 = slant(p.ends[0]);
    const s1 = slant(p.ends[1]);
    const x0 = 20;
    const x1 = W - 20;
    const pts = [[x0, y0], [x1, y0], [x1 - s1, y0 + hh], [x0 + s0, y0 + hh]];
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img"><polygon '
      + 'points="' + pts.map((q) => q.map((v) => v.toFixed(1)).join(','))
        .join(' ') + '" fill="var(--field)" stroke="var(--text)" '
      + 'stroke-width="1.5"/>';
    p.holes.forEach((h) => {
      const cx = x0 + h.pos * k;
      svg += '<circle cx="' + cx.toFixed(1) + '" cy="' + (y0 + hh / 2)
        + '" r="' + Math.max(3, h.d * k / 2).toFixed(1) + '" fill="none" '
        + 'stroke="var(--text)" stroke-width="1.5"/>';
    });
    return svg + '</svg>';
  }
}
