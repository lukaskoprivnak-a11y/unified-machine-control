// Unimo Studio: the Torch / nozzle card: "what is mounted" (named
// assemblies), the table of values, what applies to the job.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { dec } from './fmt.js';
import { MATERIALS } from './profile-torch.js';
import { NOZZLE_KEY, normalize, current, valuesFor, rowsOf, addSet,
  copySet, removeSet } from './nozzle-sets.js';

const COLS = ['from', 'to', 'feed', 'pierce', 'height', 'kerf'];
const OLD_KEY = 'prof_torch';

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

export class NozzleUI {
  // prep: the Prepare (ctx.store, ctx.esc, ctx.toast, render(), sub)
  constructor(prep) {
    this.prep = prep;
    this.st = null;
  }

  state() {
    if (this.st) return this.st;
    const s = this.prep.ctx.store;
    const old = s.get(OLD_KEY, null);
    this.st = normalize(s.get(NOZZLE_KEY, null), old && Array.isArray(
      old.rows) ? old.rows : null);
    return this.st;
  }

  async save() {
    try {
      await this.prep.ctx.store.set(NOZZLE_KEY, this.state());
    } catch (e) {
      this.prep.ctx.toast(f('pp_t_nosave', { err: e.message }));
    }
  }

  rows() { return rowsOf(this.state()); }

  name() { return current(this.state()).name; }

  // the problem of the job: '' = the mounted assembly has values for all
  // the jobs [{ name, material, thickness }]
  problem(jobs) {
    const st = this.state();
    const bad = (jobs || []).filter((j) => !valuesFor(st, j.material,
      j.thickness));
    if (!bad.length) return '';
    const j = bad[0];
    return f('nz_missing', { set: current(st).name, material: j.material
      || '?', t: dec(j.thickness, 1) });
  }

  html(jobs) {
    const e = this.prep.ctx.esc;
    const st = this.state();
    const set = current(st);
    let h = '<h3>' + e(t('nz_h')) + '</h3><p class="muted">'
      + e(t('nz_intro')) + '</p><div class="cam-grid"><label class="cam-f">'
      + '<span>' + e(t('nz_mounted')) + '</span><select data-k="nz:sel">'
      + st.sets.map((s) => '<option value="' + e(s.id) + '"'
        + (s.id === set.id ? ' selected' : '') + '>' + e(s.name
          + (s.sample ? ' · ' + t('nz_sample') : '')) + '</option>')
        .join('') + '</select></label></div>'
      + '<div class="seg"><button class="b-dim" data-cam="nz-add">+ '
      + e(t('nz_add')) + '</button><button class="b-dim" data-cam="nz-copy">'
      + e(t('nz_copy')) + '</button>' + (st.sets.length > 1
        ? '<button class="b-dim" data-cam="nz-rm">' + e(t('nz_rm'))
          + '</button>' : '') + '</div>';
    h += '<div class="cam-grid"><label class="cam-f"><span>'
      + e(t('nz_name')) + '</span><input data-k="nz:name" maxlength="50" '
      + 'value="' + e(set.name) + '"></label><label class="cam-f"><span>'
      + e(t('nz_amps')) + '</span><input type="number" inputmode="decimal" '
      + 'step="any" min="0" data-k="nz:amps" value="' + e(String(set.amps))
      + '"></label></div>';
    if (set.sample) {
      h += '<p class="cam-warn" role="note">' + e(t('nz_sample_note'))
        + '</p><div class="seg"><button class="b-accent" '
        + 'data-cam="nz-confirm">' + e(t('nz_confirm')) + '</button></div>';
    }
    // what applies to the current job
    if (jobs && jobs.length) {
      h += '<h4>' + e(t('nz_job_h')) + '</h4><ul class="nz-job">'
        + jobs.map((j) => {
          const v = valuesFor(st, j.material, j.thickness);
          const head = e(j.name + ' · ' + (j.material || '?') + ' '
            + dec(j.thickness, 1) + ' mm');
          if (!v) {
            return '<li class="bad" role="alert">' + head + ': '
              + e(f('nz_none_row', { set: set.name })) + '</li>';
          }
          return '<li>' + head + ': <b>' + e(f('nz_set_amps',
            { a: dec(v.amps, 0) })) + '</b>, ' + e(f('pp_t_row', {
            a: dec(v.amps, 0), v: dec(v.row.feed, 0), p: dec(v.row.pierce, 2),
            h: dec(v.row.height, 1) })) + '</li>';
        }).join('') + '</ul>';
    }
    h += '<div class="plan-scroll"><table class="cam-table pp-torch">'
      + '<thead><tr><th>' + e(t('pp_material')) + '</th>' + COLS.map((k) =>
        '<th class="num">' + e(t('pp_t_' + k)) + '</th>').join('')
      + '<th></th></tr></thead><tbody>';
    set.rows.forEach((r, i) => {
      h += '<tr><td><input list="pp-mats" data-k="nz:tm:' + i + '" value="'
        + e(r.material) + '" maxlength="20" aria-label="'
        + e(t('pp_material')) + '"></td>' + COLS.map((k) => '<td><input '
        + 'type="number" inputmode="decimal" step="any" min="0" '
        + 'data-k="nz:t:' + i + ':' + k + '" value="' + e(String(r[k]))
        + '" aria-label="' + e(t('pp_t_' + k)) + '"></td>').join('')
        + '<td><button class="b-dim" data-cam="nz-row-rm" data-i="' + i
        + '">' + e(t('cam_remove')) + '</button></td></tr>';
    });
    h += '</tbody></table></div><datalist id="pp-mats">' + MATERIALS.map(
      (m) => '<option value="' + e(m) + '">').join('') + '</datalist>'
      + '<div class="seg"><button class="b-dim" data-cam="nz-row-add">+ '
      + e(t('pp_t_add')) + '</button></div>';
    return h;
  }

  click(a, d) {
    const st = this.state();
    if (a === 'nz-add') addSet(st, '');
    else if (a === 'nz-copy') copySet(st);
    else if (a === 'nz-rm') removeSet(st);
    else if (a === 'nz-confirm') current(st).sample = false;
    else if (a === 'nz-row-add') {
      current(st).rows.push({ material: 'S235', from: 1, to: 3, feed: 2000,
        pierce: 0.5, height: 3, kerf: 1.6 });
    } else if (a === 'nz-row-rm') current(st).rows.splice(Number(d.i), 1);
    else return false;
    this.save();
    this.prep.render();
    return true;
  }

  change(k, v) {
    const st = this.state();
    const set = current(st);
    if (k === 'nz:sel') st.selected = v;
    else if (k === 'nz:name') { set.name = v.trim().slice(0, 50) || set.name; }
    else if (k === 'nz:amps') {
      set.amps = Math.max(0, +String(v).replace(',', '.') || 0);
      set.sample = false;
    } else if (k.startsWith('nz:tm:')) {
      set.rows[Number(k.slice(6))].material = v.trim();
    } else if (k.startsWith('nz:t:')) {
      const [, , i, key] = k.split(':');
      set.rows[Number(i)][key] = Math.max(0, +String(v).replace(',', '.')
        || 0);
    } else return false;
    this.save();
    this.prep.render();
    return true;
  }
}
