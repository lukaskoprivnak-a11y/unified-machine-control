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
import { dec, bodies } from './fmt.js';
import { modeBarHtml } from './work-mode.js';
import { CutPlanView } from './cut-plan-view.js';

const LIST_KEY = 'step_profiles';
const ACTIVE_KEY = 'profile_active';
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
    this.editId = '';
    this.queue = [];          // files waiting for their turn
    this.batch = null;        // { material }: confirm the next ones alone
    this.plan = new CutPlanView(prep, this, prep.ctx.profileView);
  }

  // ---- reading ---------------------------------------------------------
  // one file now, the rest in turn (one file is shown at a time)
  enqueue(file) {
    if (this.phase === 'idle') this.start(file);
    else this.queue.push(file);
  }

  next() {
    if (this.phase === 'idle' && this.queue.length) {
      this.start(this.queue.shift());
    } else if (!this.queue.length) this.batch = null;
  }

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
      this.msg = f(res.reason.key, Object.assign({}, res.reason.args,
        { bodies: bodies(res.reason.args.n || 0) }));
    } else {
      this.phase = 'review';
      this.rec = res.record;
      this.part = res.part || null;
      this.rec.name = this.name.replace(/\.[^.]*$/, '').replace(/\W+/g, '_')
        || 'step';
      this.rec.qty = 1;
      if (this.batch && this.batch.material) {
        // "confirm the rest with this material": nothing to look at
        this.rec.material = this.batch.material;
        this.confirm(false);
        return;
      }
    }
    this.prep.render();
  }

  // ---- the confirmed part ------------------------------------------------
  close() {
    this.stop();
    this.phase = 'idle';
    this.rec = null;
    this.part = null;
    this.editId = '';
    this.msg = '';
    this.next();
    this.prep.render();
  }

  list() {
    const v = this.prep.ctx.store.get(LIST_KEY, null);
    return v && v.v === 1 && Array.isArray(v.list) ? v.list : [];
  }

  async saveList(list) {
    try {
      await this.prep.ctx.store.set(LIST_KEY, { v: 1, list });
      return true;
    } catch (e) {
      this.prep.ctx.log('!! ' + e.message);
      this.prep.ctx.toast(f('prof_no_save', { err: e.message }));
      return false;
    }
  }

  activeId() {
    const v = this.prep.ctx.store.get(ACTIVE_KEY, null);
    return v && v.v === 1 ? v.id : '';
  }

  async setActive(id) {
    try {
      await this.prep.ctx.store.set(ACTIVE_KEY, { v: 1, id });
    } catch (e) { this.prep.ctx.log('!! ' + e.message); }
  }

  // the record that the Profile screen of Operation shows
  active() {
    const list = this.list();
    return list.find((r) => r.id === this.activeId()) || list[list.length - 1]
      || null;
  }

  async confirm(goOn) {
    const rec = this.rec;
    if (!rec || !rec.material) return;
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
      p.files.push({ id, name: this.name, prefix, units: 'mm', n: 1,
        material: rec.material, on: true });
      p.imp.syncSheetMaterial();
      p.ctx.workMode.set('sheet').then((why) => {
        if (why) p.ctx.toast(f('mode_switch_err', { err: why }));
      });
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
    if (!await this.saveList(list.slice(-200))) return;
    await this.setActive(rec.id);
    p.ctx.toast(f('step_saved', { n: rec.name }));
    if (!goOn) {
      const why = await p.ctx.workMode.set('profile');
      if (why) p.ctx.toast(f('mode_switch_err', { err: why }));
    }
    this.close();
    if (goOn) await this.continueToProfile();
  }

  // open a saved profile for changes
  open(id) {
    const rec = this.list().find((r) => r.id === id);
    if (!rec) return;
    this.rec = JSON.parse(JSON.stringify(rec));
    this.part = null;
    this.editId = id;
    this.name = rec.name;
    this.phase = 'edit';
    this.prep.render();
  }

  async saveEdit(goOn) {
    const rec = this.rec;
    if (rec.type === 'profile' && !rec.material) return;
    rec.qty = Math.max(1, Math.floor(+rec.qty) || 1);
    const list = this.list().map((r) => (r.id === this.editId ? rec : r));
    if (!await this.saveList(list)) return;
    await this.setActive(rec.id);
    this.prep.ctx.toast(f('prof_saved_changes', { n: rec.name }));
    this.close();
    if (goOn) await this.continueToProfile();
  }

  // Profile mode on the machine, then the Operation tab
  async continueToProfile() {
    const wm = this.prep.ctx.workMode;
    const why = await wm.set('profile');
    if (why) {
      this.prep.ctx.toast(f('mode_switch_err', { err: why }));
      return;
    }
    this.prep.ctx.goRun();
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
    if (last === 'material') o[last] = String(value).trim().slice(0, 30);
    else if (last === 'name') o[last] = String(value).replace(/[^\w.-]/g, '_')
      .slice(0, 60) || 'step';
    else if (last === 'qty') o[last] = Math.max(1, Math.floor(+value) || 1);
    else o[last] = value === '' ? null : Math.max(0, +value);
    this.prep.render();
  }

  // ---- events ------------------------------------------------------------
  click(a) {
    if (a === 'step-pick') this.pick();
    else if (a === 'step-ok-go') this.confirm(true);
    else if (a === 'step-save') this.saveEdit(false);
    else if (a === 'step-save-go') this.saveEdit(true);
    else if (a === 'step-cancel') this.cancel();
    else if (a === 'step-ok') this.confirm();
    else if (a === 'step-close') this.close();
    else if (a === 'step-batch') {
      this.batch = { material: this.rec.material };
      this.confirm(false);
    }
  }

  // ---- screens -------------------------------------------------------------
  field(label, path, val, cls) {
    const e = this.prep.ctx.esc;
    return '<label class="cam-f' + (cls ? ' ' + cls : '') + '"><span>'
      + e(label) + '</span><input type="number" inputmode="decimal" '
      + 'data-k="step:' + e(path) + '" value="' + e(num(val))
      + '" step="any" min="0"></label>';
  }

  // import tab: the state of the reading (the picker and the list of the
  // files are in the Import card, import-list.js)
  html() {
    const e = this.prep.ctx.esc;
    let s = '<input id="step-file" type="file" accept=".step,.stp,.STEP,.STP"'
      + ' hidden>';
    if (this.phase === 'loading') {
      const key = this.stage === 'lib' ? 'step_loading_lib'
        : (this.stage === 'recognise' ? 'step_loading_rec'
          : 'step_loading_read');
      s += '<p class="cam-step-busy">' + e(f(key, { name: this.name }))
        + (this.queue.length ? ' ' + e(f('step_queue', {
          n: this.queue.length })) : '') + '</p><button class="b-dim" '
        + 'data-cam="step-cancel">' + e(t('step_cancel')) + '</button>';
    }
    if (this.phase === 'error') {
      s += '<p class="cam-err" role="alert">' + e(this.name) + ': '
        + e(this.msg) + '</p><button class="b-dim" data-cam="step-close">'
        + 'OK</button>';
    }
    if (this.phase === 'reject') {
      s += '<div class="cam-step-rej" role="alert"><b>' + e(this.name)
        + ' – ' + e(t('step_rej_h')) + '</b><p>' + e(this.msg)
        + '</p><button class="b-dim" data-cam="step-close">OK</button></div>';
    }
    return s;
  }

  summary(r) {
    const p = r.profile;
    if (!p) return '';
    const len = p.lengthShort ? dec(p.length, 2) + ' / '
      + dec(p.lengthShort, 2) : dec(p.length, 2);
    return r.kind === 'tube'
      ? t('step_kind_tube') + ' Ø' + dec(p.od, 2) + '×' + dec(p.wall, 2)
        + ', ' + len + ' mm'
      : t('step_kind_rect') + ' ' + dec(p.w, 2) + '×' + dec(p.h, 2) + '×'
        + dec(p.wall, 2) + ', ' + len + ' mm';
  }

  // the confirmation screen
  review() {
    const e = this.prep.ctx.esc;
    const r = this.rec;
    const unc = new Set(r.uncertain || []);
    const kind = t('step_kind_' + r.kind);
    let s = this.batchBar() + '<h3>' + e(t('step_rev_h')) + ': ' + e(kind)
      + '</h3><p class="muted">' + e(this.name) + ' – '
      + e(t('step_rev_note')) + '</p>';
    if (r.type === 'sheet') {
      s += '<div class="cam-step-pic">' + this.picture() + '</div>';
    }
    s += '<div class="cam-grid">'
      + this.nameField() + this.field(t('step_f_qty'), 'qty', r.qty)
      + this.materialField();
    if (r.type === 'sheet') {
      const sh = r.sheet;
      s += this.field(t('step_f_thick'), 'sheet.thickness', sh.thickness,
        unc.has('thickness') ? 'unc' : '');
      s += '</div><p>' + e(f('step_sheet_info', { w: dec(sh.outline.w, 2),
        h: dec(sh.outline.h, 2), n: sh.holeCount, c: sh.holes.length,
        o: sh.holeCount - sh.holes.length }))
        + (sh.holes.length ? ' Ø ' + e(sh.holes.map((h) => dec(h.d, 2))
          .join(', ')) : '') + '</p>';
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
        s += '<p><b>' + e(f('step_len_both', { a: dec(p.length, 2),
          b: dec(p.lengthShort, 2) })) + '</b></p>';
      }
      if (p.holes.length) {
        s += '<p class="muted">' + p.holes.map((h, i) => (i + 1) + ': '
          + e(h.through ? t('step_hole_through') : t('step_hole_one'))
          + ', ' + dec(h.azimuth, 1) + '°').join(' · ') + '</p>';
      }
      s += this.prep.ctx.profileView.html(r);
    }
    for (const u of unc) {
      s += '<p class="cam-warn-line">' + e(t('step_unc_' + u)) + '</p>';
    }
    s += '<div class="cam-step-act">' + this.actions(r) + '</div>';
    return s;
  }

  actions(r) {
    const e = this.prep.ctx.esc;
    // a profile cannot be saved without a material (nothing is filled in
    // silently: the part is burned with the row of its material)
    const need = !r.material;
    const btn = (a, key, cls) => '<button class="' + cls + '" data-cam="'
      + a + '"' + (need && /^step-(ok|save)/.test(a) ? ' disabled' : '')
      + '>' + e(t(key)) + '</button> ';
    if (this.phase === 'edit') {
      return btn('step-save', 'prof_save', 'b-accent')
        + btn('step-save-go', 'prof_continue', 'b-green')
        + btn('step-close', 'prof_close', 'b-dim');
    }
    if (r.type === 'sheet') {
      return btn('step-ok', 'step_confirm_sheet', 'b-accent')
        + btn('step-close', 'step_discard', 'b-dim');
    }
    return btn('step-ok', 'step_confirm_prof', 'b-accent')
      + btn('step-ok-go', 'prof_continue', 'b-green')
      + btn('step-close', 'step_discard', 'b-dim');
  }

  // "the same material for the files that wait"
  batchBar() {
    if (this.phase !== 'review' || !this.queue.length) return '';
    const e = this.prep.ctx.esc;
    return '<p class="cam-step-batch muted">' + e(f('step_queue', {
      n: this.queue.length })) + ' <button class="b-dim" '
      + 'data-cam="step-batch"' + (this.rec && this.rec.material ? ''
        : ' disabled') + '>' + e(t('step_batch')) + '</button></p>';
  }

  modeBar() {
    const c = this.prep.ctx;
    // no [chuck] in machine.cfg: no bars, so no switch either
    if (c.hasChuck && !c.hasChuck()) return '';
    return modeBarHtml(c.workMode, c.esc, c.jobRunning());
  }

  // the materials of the torch table (the part is burned with the row of
  // its material and wall); a material that is not in the table is kept
  materialNames() {
    const names = [];
    for (const r of this.prep.profile.torchRows()) {
      if (r.material && !names.includes(r.material)) names.push(r.material);
    }
    const cur = this.rec && this.rec.material;
    if (cur && !names.includes(cur)) names.push(cur);
    return names;
  }

  materialField() {
    const e = this.prep.ctx.esc;
    const cur = this.rec.material || '';
    return '<label class="cam-f' + (cur ? '' : ' unc') + '"><span>'
      + e(t('step_f_material')) + '</span><select data-k="step:material" '
      + 'required aria-required="true"><option value="">'
      + e(t('step_material_pick')) + '</option>' + this.materialNames()
        .map((m) => '<option' + (m === cur ? ' selected' : '') + '>' + e(m)
          + '</option>').join('') + '</select>'
      + (cur ? '' : '<small class="cam-err" role="alert">'
        + e(t('step_material_need')) + '</small>') + '</label>';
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
