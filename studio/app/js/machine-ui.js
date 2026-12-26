// Unimo Studio: Settings -> Machine. Only READS machine.cfg: every value of
// the machine with the section and the key it comes from, the 3D model of
// the machine (not a description of the machine, it is uploaded here) and,
// for the administrator, the one-time move of the dimensions from the old
// places (profile in the database, cnc_axis_a.json) into machine.cfg.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Lives in its own element: a redraw of the settings page must not take
// the text being typed. To change a value, edit machine.cfg (Settings ->
// Configuration) and restart.
import { t } from './i18n.js';
import { sources, guessNodes, AXES } from './machine-profile.js';
import { parseGlb, simplify, triangles, pack, nodeNames } from './glb.js';

const MODEL_TRIS = 15000;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;',
  '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class MachineForm {
  // ctx: toast(text), can(action), call(method, params), gcode(script),
  // restart() ; assets: MachineAssets; store: Store
  constructor(ctx, assets, store) {
    this.ctx = ctx;
    this.assets = assets;
    this.store = store;
    this.names = [];
    this.info = null;
    this.mig = null;
    this.msg = '';
    this.err = '';
    this.choices = {};
  }

  mount(el) {
    this.el = el;
    if (!el.dataset.ready) {
      el.dataset.ready = '1';
      el.addEventListener('change', (ev) => this.change(ev.target));
      el.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-mp]');
        if (b && b.type !== 'file') this.click(b.dataset.mp, b);
      });
    }
    this.take();
    this.render();
    this.loadMigration();
  }

  take() {
    const m = this.assets.model();
    this.names = m ? nodeNames(m) : [];
    this.info = m ? { tris: triangles(m), from: this.store.get(
      'machine_model_info', null) } : null;
  }

  admin() { return this.ctx.can('settings'); }

  async loadMigration() {
    if (!this.admin() || !this.ctx.call) return;
    try {
      this.mig = await this.ctx.call('server.studio_machine.migration');
    } catch (e) {
      this.mig = null;
    }
    this.render();
  }

  nodes() {
    return this.store.get('machine_model_nodes', null) || { x: '', y: '',
      z: '', a: '' };
  }

  async change(el) {
    if (el.type === 'file') {
      const f = el.files && el.files[0];
      el.value = '';
      if (f) await this.file(f);
      return;
    }
    const p = el.dataset.p;
    if (p && p.startsWith('nodes.')) {
      const n = Object.assign({}, this.nodes());
      n[p.slice(6)] = el.value;
      await this.store.set('machine_model_nodes', n);
      this.assets.dispatchEvent(new Event('change'));
    } else if (p && p.startsWith('mig.')) {
      this.choices[p.slice(4)] = el.value;
    }
  }

  async file(f) {
    this.err = '';
    this.msg = '';
    try {
      const full = parseGlb(await f.arrayBuffer());
      const from = triangles(full);
      const small = simplify(full, MODEL_TRIS);
      await this.store.set('machine_model', pack(small));
      await this.store.set('machine_model_info', { from });
      this.names = nodeNames(small);
      this.info = { tris: triangles(small), from: { from } };
      const g = guessNodes(this.names);
      const cur = this.nodes();
      const n = {};
      for (const k of AXES) n[k] = this.names.includes(cur[k]) ? cur[k]
        : g[k];
      await this.store.set('machine_model_nodes', n);
      this.assets.dispatchEvent(new Event('change'));
    } catch (e) {
      this.err = e.message;
    }
    this.render();
  }

  async click(what) {
    this.err = '';
    this.msg = '';
    if (what === 'model-rm') {
      if (!this.admin()) return;
      await this.store.set('machine_model', null);
      await this.store.set('machine_model_info', null);
      this.names = [];
      this.info = null;
      this.assets.dispatchEvent(new Event('change'));
    } else if (what === 'save-axis') {
      if (!this.admin()) return;
      try {
        await this.ctx.gcode('CNC_AXIS_SAVE AXIS=a');
        this.msg = t('mp_axis_saving');
      } catch (e) { this.err = e.message; }
    } else if (what === 'migrate') {
      if (!this.admin()) return;
      try {
        const r = await this.ctx.call('server.studio_machine.migrate',
          { choices: this.choices });
        this.msg = t('mp_migrated').replace('{file}', r.backup);
        this.mig = null;
        if (this.ctx.restart) await this.ctx.restart();
      } catch (e) { this.err = e.message; }
    }
    this.render();
  }

  migHtml() {
    const m = this.mig;
    if (!m || !m.needed) return '';
    let h = '<h4>' + esc(t('mp_mig_h')) + '</h4><p class="muted">'
      + esc(t('mp_mig_note')) + '</p><table class="mp-mig"><thead><tr><th>'
      + esc(t('mp_mig_key')) + '</th><th>' + esc(t('mp_mig_value'))
      + '</th><th>' + esc(t('mp_mig_from')) + '</th></tr></thead><tbody>';
    for (const r of m.rows) {
      const id = r.section + '.' + r.key;
      const names = Object.keys(r.options);
      h += '<tr' + (r.conflict ? ' class="mp-conflict"' : '') + '><td>['
        + esc(r.section) + '] ' + esc(r.key) + '</td><td>'
        + esc(String(r.value)) + '</td><td>';
      if (r.conflict) {
        h += '<select data-p="mig.' + esc(id) + '">' + names.map((n) =>
          '<option value="' + n + '"' + (n === r.source ? ' selected' : '')
          + '>' + esc(t('mp_src_' + n) + ': ' + r.options[n]) + '</option>')
          .join('') + '</select>';
      } else {
        h += esc(t('mp_src_' + r.source));
      }
      h += '</td></tr>';
    }
    return h + '</tbody></table><p class="muted">' + esc(t('mp_mig_keep'))
      + '</p><button class="b-accent" data-mp="migrate">'
      + esc(t('mp_mig_go')) + '</button>';
  }

  valuesHtml() {
    const lay = this.assets.layout();
    if (!lay) return '<p class="muted">' + esc(t('mp_no_table')) + '</p>';
    let h = '<table class="mp-values"><tbody>';
    for (const r of sources(lay)) {
      h += '<tr><th>' + esc(t('mp_v_' + r.label.replace(/^stop\.[^.]+\./, 'stop.')
        .replace(/\./g, '_'))) + '</th><td>' + esc(String(r.value)) + '</td><td '
        + 'class="muted">[' + esc(r.section) + '] ' + esc(r.key)
        + '</td></tr>';
    }
    h += '</tbody></table>';
    if (!lay.chuck) h += '<p class="muted">' + esc(t('mp_no_chuck')) + '</p>';
    return h;
  }

  render() {
    if (!this.el) return;
    const dis = this.admin() ? '' : ' disabled';
    let h = '<h3>' + esc(t('mp_h')) + '</h3><p class="muted">'
      + esc(t('mp_note')) + '</p>';
    h += this.valuesHtml();
    const a = this.assets.api && this.assets.api.status
      ? Object.keys(this.assets.api.status).find((k) => /^cnc_axis /
        .test(k) && this.assets.api.status[k].role === 'rotary_a') : null;
    const un = a ? this.assets.api.status[a].unsaved : null;
    if (un && Object.keys(un).length) {
      h += '<p class="mp-unsaved">' + esc(t('mp_axis_unsaved')) + '</p>'
        + '<button data-mp="save-axis"' + dis + '>' + esc(t('mp_axis_save'))
        + '</button>';
    }
    h += this.migHtml();
    h += '<h4>' + esc(t('mp_model')) + '</h4>';
    const nodes = this.nodes();
    if (this.info) {
      h += '<p>' + esc(t('mp_model_info').replace('{tris}', this.info.tris)
        .replace('{from}', (this.info.from || {}).from || '?')) + '</p>';
      const lay = this.assets.layout();
      for (const k of AXES) {
        if (k === 'a' && !(lay && lay.axes.a)) continue;
        h += '<label class="mp-f"><span>' + esc(t('mp_node').replace(
          '{axis}', k.toUpperCase())) + '</span><select data-p="nodes.' + k
          + '"' + dis + '><option value="">' + esc(t('mp_node_none'))
          + '</option>' + this.names.map((n) => '<option value="' + esc(n)
            + '"' + (n === nodes[k] ? ' selected' : '') + '>' + esc(n)
            + '</option>').join('') + '</select></label>';
      }
      h += '<button data-mp="model-rm"' + dis + '>' + esc(t('mp_model_rm'))
        + '</button>';
    } else {
      h += '<p class="muted">' + esc(t('mp_model_none')) + '</p>';
    }
    h += '<label class="b-file"><input type="file" accept=".glb" '
      + 'data-mp="model" id="mp-model"' + dis + '> '
      + esc(t('mp_model_load')) + '</label>';
    h += '<div class="mp-status">' + (this.err ? '<div class="err">'
      + esc(this.err) + '</div>' : '') + (this.msg ? '<div class="ok">'
      + esc(this.msg) + '</div>' : '') + '</div>';
    this.el.innerHTML = h;
  }
}
