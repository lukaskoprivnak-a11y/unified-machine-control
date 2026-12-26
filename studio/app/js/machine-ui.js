// Unimo Studio: Settings -> Machine, the profile of the machine (axes,
// table, stops, chuck, model, default view; export and import)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Lives in its own element: a redraw of the settings page must not take
// the text being typed. Only the administrator saves. The profile is data
// of the program; "Apply to the core" is a separate, confirmed step.
import { t } from './i18n.js';
import { normalize, validate, exportJson, importJson, guessNodes,
  coreGeometry, AXES } from './machine-profile.js';
import { parseGlb, simplify, triangles, pack, nodeNames } from './glb.js';

const MODEL_TRIS = 15000;
const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;',
  '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class MachineForm {
  // ctx: toast(text), can(action), download(name, text), gcode(script)
  // assets: MachineAssets; store: Store
  constructor(ctx, assets, store) {
    this.ctx = ctx;
    this.assets = assets;
    this.store = store;
    this.d = null;
    this.names = [];
    this.info = null;
    this.msg = '';
    this.err = '';
  }

  mount(el) {
    this.el = el;
    if (!el.dataset.ready) {
      el.dataset.ready = '1';
      el.addEventListener('input', (ev) => this.input(ev.target));
      el.addEventListener('change', (ev) => this.change(ev.target));
      el.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-mp]');
        if (b && b.type !== 'file') this.click(b.dataset.mp, b);
      });
    }
    if (!this.d) this.take();
    this.render();
  }

  take() {
    this.d = clone(this.assets.profile());
    this.was = JSON.stringify(this.d);
    const m = this.assets.model();
    this.names = m ? nodeNames(m) : [];
    this.info = m ? { tris: triangles(m), from: this.store.get(
      'machine_model_info', null) } : null;
  }

  dirty() { return !!this.d && JSON.stringify(this.d) !== this.was; }
  admin() { return this.ctx.can('settings'); }

  get(path) {
    return path.split('.').reduce((o, k) => (o ? o[k] : undefined), this.d);
  }

  set(path, v) {
    const k = path.split('.');
    const last = k.pop();
    const o = k.reduce((x, key) => x[key], this.d);
    o[last] = v;
  }

  input(el) {
    const p = el.dataset.p;
    if (!p || !this.d || el.tagName === 'SELECT' || el.type === 'checkbox') {
      return;
    }
    this.set(p, el.dataset.t === 'n' ? Number(el.value) : el.value);
    this.status();
  }

  change(el) {
    if (el.type === 'file') {
      const f = el.files && el.files[0];
      el.value = '';
      if (f) this.file(el.dataset.mp, f);
      return;
    }
    const p = el.dataset.p;
    if (!p || !this.d) return;
    let v;
    if (el.type === 'checkbox') v = el.checked;
    else if (el.dataset.t === 'n') v = Number(el.value);
    else v = el.value;
    if (p === 'axes.a.on') {
      this.d.axes.a = v ? normalize({ axes: { a: {} } }).axes.a : null;
      if (!v) this.d.chuck = null;
    } else if (p === 'chuck.on') {
      this.d.chuck = v ? normalize({ chuck: {} }).chuck : null;
    } else if (p === 'stops.sample') {
      this.d.stops.sample = v;
    } else if (p.startsWith('nodes.')) {
      if (!this.d.model) this.d.model = { nodes: { x: '', y: '', z: '',
        a: '' } };
      this.d.model.nodes[p.slice(6)] = v;
    } else {
      this.set(p, p.endsWith('.dir') ? Number(v) : v);
    }
    this.msg = '';
    this.render();
  }

  async file(what, f) {
    this.err = '';
    this.msg = '';
    try {
      if (what === 'model') {
        const full = parseGlb(await f.arrayBuffer());
        const from = triangles(full);
        const small = simplify(full, MODEL_TRIS);
        await this.store.set('machine_model', pack(small));
        await this.store.set('machine_model_info', { from });
        this.names = nodeNames(small);
        this.info = { tris: triangles(small), from: { from } };
        const g = guessNodes(this.names);
        if (!this.d.model) this.d.model = { nodes: g };
        else {
          for (const k of AXES) {
            if (!this.names.includes(this.d.model.nodes[k])) {
              this.d.model.nodes[k] = g[k];
            }
          }
        }
        this.assets.dispatchEvent(new Event('change'));
      } else if (what === 'import') {
        const r = importJson(await f.text());
        this.d = r.profile;
        this.msg = t('mp_imported');
      }
    } catch (e) {
      this.err = t(e.message) !== e.message ? t(e.message) : e.message;
    }
    this.render();
  }

  async click(what, b) {
    this.err = '';
    this.msg = '';
    if (what === 'save') {
      if (!this.admin() || validate(this.d).length) return;
      const p = normalize(this.d);
      try {
        await this.store.set('machine_profile', p);
        this.take();
        this.msg = t('mp_saved');
        this.assets.dispatchEvent(new Event('change'));
      } catch (e) { this.err = e.message; }
    } else if (what === 'revert') {
      this.take();
    } else if (what === 'export') {
      this.ctx.download('machine-profile.json', exportJson(normalize(
        this.d)));
    } else if (what === 'model-rm') {
      if (!this.admin()) return;
      await this.store.set('machine_model', null);
      await this.store.set('machine_model_info', null);
      this.names = [];
      this.info = null;
      if (this.d.model) this.d.model = null;
      this.assets.dispatchEvent(new Event('change'));
    } else if (what === 'stop-add') {
      this.d.stops.items.push({ edge: 'y0', pos: 0 });
    } else if (what === 'stop-del') {
      this.d.stops.items.splice(Number(b.dataset.i), 1);
    } else if (what === 'core') {
      if (!this.admin()) return;
      try {
        for (const g of coreGeometry(normalize(this.d))) {
          await this.ctx.gcode(g);
        }
        this.msg = t('mp_saved');
      } catch (e) { this.err = e.message; }
    }
    this.render();
  }

  status() {
    const el = this.el && this.el.querySelector('.mp-status');
    if (!el) return;
    el.innerHTML = this.statusHtml();
    const sv = this.el.querySelector('[data-mp="save"]');
    if (sv) sv.disabled = !this.admin() || !!validate(this.d).length;
  }

  statusHtml() {
    const errs = validate(this.d).map((e) => {
      let s = t(e.key);
      for (const k of Object.keys(e.args)) s = s.replace('{' + k + '}',
        e.args[k]);
      return '<div class="err">' + esc(s) + '</div>';
    });
    return errs.join('') + (this.err ? '<div class="err">' + esc(this.err)
      + '</div>' : '') + (this.msg ? '<div class="ok">' + esc(this.msg)
      + '</div>' : '') + (this.dirty() ? '<div class="muted">'
      + esc(t('mp_dirty')) + '</div>' : '');
  }

  num(label, path, extra) {
    const v = this.get(path);
    return '<label class="mp-f"><span>' + esc(label) + '</span><input '
      + 'type="number" inputmode="decimal" step="any" data-t="n" data-p="'
      + path + '" value="' + (Number.isFinite(v) ? v : '') + '"'
      + (extra || '') + '></label>';
  }

  sel(label, path, opts) {
    const v = String(this.get(path));
    return '<label class="mp-f"><span>' + esc(label) + '</span><select '
      + 'data-p="' + path + '">' + opts.map((o) => '<option value="' + o[0]
      + '"' + (String(o[0]) === v ? ' selected' : '') + '>' + esc(o[1])
      + '</option>').join('') + '</select></label>';
  }

  check(label, path, on) {
    return '<label class="mp-c"><input type="checkbox" data-p="' + path
      + '"' + (on ? ' checked' : '') + '> ' + esc(label) + '</label>';
  }

  axisHtml(k) {
    const a = this.d.axes[k];
    const K = k.toUpperCase();
    if (!a) return '';
    let h = '<fieldset class="mp-axis"><legend>' + esc(t('mp_axis') + ' '
      + K + ' – ' + t(a.kind === 'rotary' ? 'mp_rotary' : 'mp_linear'))
      + '</legend>';
    h += this.sel(t('mp_dir'), 'axes.' + k + '.dir', [[1, t('mp_dir_p')],
      [-1, t('mp_dir_n')]]);
    if (a.kind === 'linear') {
      h += this.num(t('mp_min'), 'axes.' + k + '.min')
        + this.num(t('mp_max'), 'axes.' + k + '.max')
        + this.num(t('mp_home'), 'axes.' + k + '.home')
        + this.sel(t('mp_carries'), 'axes.' + k + '.carries',
          [['torch', t('mp_c_torch')], ['table', t('mp_c_table')]]);
    } else {
      h += this.num(t('mp_home'), 'axes.a.home')
        + this.num(t('mp_pivot_y'), 'axes.a.pivot.y')
        + this.num(t('mp_pivot_z'), 'axes.a.pivot.z');
    }
    return h + '</fieldset>';
  }

  render() {
    if (!this.el || !this.d) return;
    const d = this.d;
    const dis = this.admin() ? '' : ' disabled';
    let h = '<h3>' + esc(t('mp_h')) + '</h3><p class="muted">'
      + esc(t('mp_note')) + '</p>';
    if (!this.admin()) h += '<p class="muted">' + esc(t('mp_admin'))
      + '</p>';
    h += '<fieldset' + dis + '><label class="mp-f wide"><span>'
      + esc(t('mp_name')) + '</span><input type="text" data-p="name" '
      + 'value="' + esc(d.name) + '"></label>';
    h += '<h4>' + esc(t('mp_axes')) + '</h4>' + this.axisHtml('x')
      + this.axisHtml('y') + this.axisHtml('z')
      + this.check(t('mp_a_on'), 'axes.a.on', !!d.axes.a)
      + this.axisHtml('a');
    h += '<h4>' + esc(t('mp_table')) + '</h4>'
      + this.num(t('mp_table_x'), 'table.x')
      + this.num(t('mp_table_y'), 'table.y')
      + this.num(t('mp_grate'), 'table.grate')
      + this.num(t('mp_thick'), 'plateThickness')
      + this.num(t('mp_safez'), 'safeZ')
      + '<p class="muted">' + esc(t('mp_zero_note')) + '</p>';
    h += '<h4>' + esc(t('mp_stops')) + '</h4>'
      + this.num(t('mp_stop_h'), 'stops.height')
      + this.num(t('mp_stop_m'), 'stops.margin')
      + this.check(t('mp_stop_sample'), 'stops.sample', d.stops.sample);
    d.stops.items.forEach((s, i) => {
      h += '<div class="mp-stop">'
        + this.sel(t('mp_stop_edge'), 'stops.items.' + i + '.edge',
          [['y0', 'Y0'], ['x0', 'X0']])
        + this.num(t('mp_stop_pos'), 'stops.items.' + i + '.pos')
        + '<button data-mp="stop-del" data-i="' + i + '">'
        + esc(t('mp_stop_del')) + '</button></div>';
    });
    h += '<button data-mp="stop-add">' + esc(t('mp_stop_add'))
      + '</button>';
    if (d.axes.a) {
      h += '<h4>' + esc(t('mp_chuck')) + '</h4>'
        + this.check(t('mp_chuck_on'), 'chuck.on', !!d.chuck);
      if (d.chuck) {
        h += this.sel(t('mp_chuck_side'), 'chuck.side',
          [['x0', t('mp_side_x0')], ['x1', t('mp_side_x1')]])
          + this.num(t('mp_jaw'), 'chuck.jawEnd')
          + this.num(t('mp_reach'), 'chuck.gantryReach');
      }
    }
    h += '<h4>' + esc(t('mp_model')) + '</h4>';
    if (this.info) {
      h += '<p>' + esc(t('mp_model_info').replace('{tris}', this.info.tris)
        .replace('{from}', (this.info.from || {}).from || '?')) + '</p>';
      for (const k of AXES) {
        if (k === 'a' && !d.axes.a) continue;
        const cur = d.model ? d.model.nodes[k] : '';
        h += '<label class="mp-f"><span>' + esc(t('mp_node').replace(
          '{axis}', k.toUpperCase())) + '</span><select data-p="nodes.' + k
          + '"><option value="">' + esc(t('mp_node_none')) + '</option>'
          + this.names.map((n) => '<option value="' + esc(n) + '"'
            + (n === cur ? ' selected' : '') + '>' + esc(n) + '</option>')
            .join('') + '</select></label>';
      }
      h += '<button data-mp="model-rm">' + esc(t('mp_model_rm'))
        + '</button>';
    } else {
      h += '<p class="muted">' + esc(t('mp_model_none')) + '</p>';
    }
    h += '<label class="b-file"><input type="file" accept=".glb" '
      + 'data-mp="model" id="mp-model"> ' + esc(t('mp_model_load'))
      + '</label>';
    h += '<h4>' + esc(t('mp_view')) + '</h4>'
      + this.num(t('mp_yaw'), 'view.yaw')
      + this.num(t('mp_pitch'), 'view.pitch') + '</fieldset>';
    h += '<div class="mp-status">' + this.statusHtml() + '</div>';
    h += '<div class="row"><button class="b-accent" data-mp="save"'
      + (!this.admin() || validate(d).length ? ' disabled' : '') + '>'
      + esc(t('mp_save')) + '</button><button data-mp="revert">'
      + esc(t('mp_revert')) + '</button><button data-mp="export">'
      + esc(t('mp_export')) + '</button><label class="b-file"><input '
      + 'type="file" accept=".json" data-mp="import" id="mp-import"> '
      + esc(t('mp_import')) + '</label>'
      + (d.axes.a ? '<button data-mp="core"' + dis + '>'
        + esc(t('mp_core')) + '</button>' : '') + '</div>';
    this.el.innerHTML = h;
  }
}
