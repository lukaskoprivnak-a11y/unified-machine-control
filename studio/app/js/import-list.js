// Unimo Studio: the list of the imported files under the Import card (one
// list for sheets and profiles): a small picture, the type and the size,
// the material, the count, include, open and remove. The material is
// required. A task is a sheet OR a profile: when both are included there
// are two tasks and the user picks the one to work on.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { dec, fix } from './fmt.js';
import { section } from './cam-bar.js';
import { kgPerM } from './cost-profile.js';

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

// a small picture of a closed outline (points in mm, y up)
export function outlineSvg(polys, size) {
  const xs = [];
  const ys = [];
  for (const p of polys) for (const q of p) { xs.push(q[0]); ys.push(q[1]); }
  if (!xs.length) return '';
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const w = Math.max(1e-6, x1 - x0);
  const h = Math.max(1e-6, y1 - y0);
  const k = (size - 6) / Math.max(w, h);
  const X = (x) => (3 + (x - x0) * k).toFixed(1);
  const Y = (y) => (3 + (y1 - y) * k).toFixed(1);
  const d = polys.map((p) => 'M' + p.map((q) => X(q[0]) + ' ' + Y(q[1]))
    .join('L') + 'Z').join('');
  return '<svg class="imp-pic" viewBox="0 0 ' + size + ' ' + size
    + '" width="' + size + '" height="' + size + '" aria-hidden="true">'
    + '<path d="' + d + '" fill="var(--field)" stroke="currentColor" '
    + 'stroke-width="1.2" fill-rule="evenodd"/></svg>';
}

export class ImportList {
  constructor(prep) {
    this.prep = prep;
    this.open = '';               // the row with its bigger picture
  }

  get ctx() { return this.prep.ctx; }

  // the sheet files (DXF and STEP sheets) -> rows
  fileRows() {
    const p = this.prep;
    const shapes = p.parts.map((x, i) => ({ x, i })).filter((o) => !o.x.fid)
      .map((o) => ({ src: 'part', id: String(o.i), type: 'sheet',
        on: o.x.on !== false, name: o.x.name, material: o.x.material || '',
        qty: o.x.qty || 1, shape: !!o.x.shape,
        dim: t('imp_t_sheet') + ', ' + fix(o.x.bb.w, 0) + '×'
          + fix(o.x.bb.h, 0) + ' mm',
        pic: outlineSvg([o.x.outer].concat(o.x.holes), 44) }));
    return shapes.concat(p.files.map((fl) => {
      const parts = p.parts.filter((x) => x.fid === fl.id);
      const first = parts[0];
      const th = parts.map((x) => x.thickness).find((x) => x > 0);
      let bw = 0;
      let bh = 0;
      for (const x of parts) {
        bw = Math.max(bw, x.bb.w);
        bh = Math.max(bh, x.bb.h);
      }
      return { src: 'file', id: fl.id, type: 'sheet', on: fl.on !== false,
        name: fl.name, material: fl.material || '', qty: first
          ? (first.qty || 1) : 1,
        dim: t('imp_t_sheet') + (th ? ' ' + dec(th, 2) + ' mm' : '') + ', '
          + fix(bw, 0) + '×' + fix(bh, 0) + ' mm'
          + (parts.length > 1 ? ' (' + parts.length + '×)' : ''),
        pic: first ? outlineSvg([first.outer].concat(first.holes), 44) : '' };
    }));
  }

  // the saved profiles (tubes, rectangular tubes) -> rows
  recRows() {
    const st = this.prep.step;
    return st.list().map((r) => {
      const p = r.profile || {};
      const pts = section(p, r.kind, 40);
      return { src: 'rec', id: r.id, type: r.kind === 'tube' ? 'tube'
        : 'rect', on: !this.prep.profile.cut.off.has(r.id), name: r.name,
      material: r.material || '', qty: r.qty,
      dim: (r.kind === 'tube' ? t('imp_t_tube') + ' ' + dec(p.od, 2) + '×'
        + dec(p.wall, 2) : t('imp_t_rect') + ' ' + dec(p.w, 2) + '×'
        + dec(p.h, 2) + '×' + dec(p.wall, 2)) + ', ' + dec(p.length, 2)
        + (p.lengthShort ? ' / ' + dec(p.lengthShort, 2) : '') + ' mm',
      pic: outlineSvg([pts], 44), rec: r };
    });
  }

  rows() { return this.fileRows().concat(this.recRows()); }

  // included rows without a material
  missing() { return this.rows().filter((r) => r.on && !r.material); }

  // how many tasks the included rows make: ['sheet'], ['profile'], both
  tasks() {
    const rows = this.rows().filter((r) => r.on);
    const out = [];
    if (rows.some((r) => r.type === 'sheet')) out.push('sheet');
    if (rows.some((r) => r.type !== 'sheet')) out.push('profile');
    return out;
  }

  materialNames() {
    const names = [];
    for (const m of this.prep.materials()) {
      if (m.name && !names.includes(m.name)) names.push(m.name);
    }
    for (const r of this.prep.profile.torchRows()) {
      if (r.material && !names.includes(r.material)) names.push(r.material);
    }
    return names;
  }

  html() {
    const e = this.ctx.esc;
    const rows = this.rows();
    if (!rows.length) return '<p class="muted">' + e(t('imp_none')) + '</p>';
    const names = this.materialNames();
    const opt = (cur) => '<option value="">' + e(t('imp_mat_pick'))
      + '</option>' + names.map((n) => '<option' + (n === cur ? ' selected'
        : '') + '>' + e(n) + '</option>').join('')
      + (cur && !names.includes(cur) ? '<option selected>' + e(cur)
        + '</option>' : '');
    let h = '<h4>' + e(t('imp_list_h')) + '</h4>';
    const tasks = this.tasks();
    if (tasks.length > 1) {
      const cur = this.ctx.workMode.isProfile() ? 'profile' : 'sheet';
      h += '<div class="imp-tasks" role="group"><span class="muted">'
        + e(t('imp_two_tasks')) + '</span><div class="seg">'
        + tasks.map((k) => '<button data-cam="imp-task" data-mode="' + k
          + '" class="' + (k === cur ? 'b-accent' : 'b-dim') + '"'
          + (this.ctx.jobRunning() ? ' disabled' : '') + '>'
          + e(t('imp_task_' + k) + ' ('
            + rows.filter((r) => r.on && (k === 'sheet') === (r.type
              === 'sheet')).length + ')') + '</button>').join('')
        + '</div></div>';
    }
    h += '<div class="imp-bulk"><label>' + e(t('imp_bulk')) + ' <select '
      + 'data-k="imp:bulk">' + opt('') + '</select></label> '
      + '<button class="b-dim" data-cam="imp-bulk">' + e(t('imp_apply'))
      + '</button></div>';
    h += '<div class="plan-scroll"><table class="cam-table imp-list"><thead>'
      + '<tr><th>' + e(t('imp_incl')) + '</th><th></th><th>'
      + e(t('imp_type')) + '</th><th>' + e(t('pp_material')) + '</th><th>'
      + e(t('cam_qty')) + '</th><th></th></tr></thead><tbody>';
    let pcs = 0;
    let m = 0;
    let kg = 0;
    for (const r of rows) {
      const key = r.src + ':' + r.id;
      const need = r.on && !r.material;
      if (r.on && r.src === 'rec') {
        const len = r.rec.profile.length * r.qty / 1000;
        m += len;
        kg += kgPerM(r.rec, { density: {} }) * len;
        pcs += r.qty;
      }
      h += '<tr class="' + (r.on ? '' : 'imp-off ') + (need ? 'imp-need'
        : '') + '"><td><input type="checkbox" data-k="imp:on:' + e(key)
        + '"' + (r.on ? ' checked' : '') + ' aria-label="' + e(t(
          'imp_incl')) + '"></td><td>' + r.pic + '</td><td><b>' + e(r.name)
        + '</b><br><span class="muted">' + e(r.dim) + '</span></td>'
        + '<td><select data-k="imp:mat:' + e(key) + '" aria-label="'
        + e(t('pp_material')) + '">' + opt(r.material) + '</select>'
        + (need ? '<div class="cam-err">' + e(t('imp_need_mat')) + '</div>'
          : '') + '</td><td class="imp-qty"><button class="b-dim" '
        + 'data-cam="imp-qty" data-src="' + r.src + '" data-id="' + e(r.id)
        + '" data-d="-1" aria-label="−">−</button><input type="number" '
        + 'inputmode="numeric" min="1" step="1" data-k="imp:qty:' + e(key)
        + '" value="' + e(String(r.qty)) + '" aria-label="' + e(t(
          'cam_qty')) + '"><button class="b-dim" data-cam="imp-qty" '
        + 'data-src="' + r.src + '" data-id="' + e(r.id) + '" data-d="1" '
        + 'aria-label="+">+</button></td><td class="imp-act"><button '
        + 'class="b-accent" data-cam="imp-open" data-src="' + r.src
        + '" data-id="' + e(r.id) + '">' + e(t('prof_open')) + '</button>'
        + '<button class="b-dim" data-cam="imp-rm" data-src="' + r.src
        + '" data-id="' + e(r.id) + '">' + e(t('cam_remove'))
        + '</button></td></tr>';
    }
    h += '</tbody></table></div>';
    if (pcs) {
      h += '<p><b>' + e(f('pp_parts_sum', { n: pcs, m: fix(m, 2),
        kg: fix(kg, 1) })) + '</b></p>';
    }
    return h;
  }

  // ---- events ---------------------------------------------------------
  async setMaterial(src, id, mat) {
    const p = this.prep;
    if (src === 'part') {
      p.parts[Number(id)].material = mat;
      p.dirty();
      return;
    }
    if (src === 'file') {
      const fl = p.files.find((x) => x.id === id);
      if (!fl) return;
      fl.material = mat;
      this.syncSheetMaterial();
      p.dirty();
      return;
    }
    const list = p.step.list().map((r) => (r.id === id
      ? Object.assign({}, r, { material: mat }) : r));
    await p.step.saveList(list);
    p.render();
  }

  // the sheet is cut from the material of the first included file
  syncSheetMaterial() {
    const p = this.prep;
    const fl = p.files.find((x) => x.on !== false && x.material)
      || p.parts.find((x) => !x.fid && x.on !== false && x.material);
    if (fl && this.prep.materials().some((m) => m.name === fl.material)) {
      p.material = fl.material;
    }
  }

  async setQty(src, id, qty) {
    const p = this.prep;
    const q = Math.max(1, Math.min(9999, Math.floor(+qty) || 1));
    if (src === 'part') {
      p.parts[Number(id)].qty = q;
      p.dirty();
      return;
    }
    if (src === 'file') {
      for (const x of p.parts) if (x.fid === id) x.qty = q;
      p.dirty();
      return;
    }
    await p.profile.setQty(id, q);
  }

  setOn(src, id, on) {
    const p = this.prep;
    if (src === 'part') {
      p.parts[Number(id)].on = on;
      p.dirty();
    } else if (src === 'file') {
      const fl = p.files.find((x) => x.id === id);
      if (fl) fl.on = on;
      this.syncSheetMaterial();
      p.dirty();
    } else {
      const off = p.profile.cut.off;
      if (on) off.delete(id); else off.add(id);
      p.render();
    }
  }

  async setTask(mode) {
    const why = await this.ctx.workMode.set(mode);
    if (why) this.ctx.toast(f('mode_switch_err', { err: why }));
    this.prep.render();
  }

  async bulk(mat) {
    if (!mat) return;
    const p = this.prep;
    for (const fl of p.files) if (fl.on !== false && !fl.material) {
      fl.material = mat;
    }
    for (const x of p.parts) if (!x.fid && x.on !== false && !x.material) {
      x.material = mat;
    }
    const list = p.step.list().map((r) => (!p.profile.cut.off.has(r.id)
      && !r.material ? Object.assign({}, r, { material: mat }) : r));
    await p.step.saveList(list);
    this.syncSheetMaterial();
    p.dirty();
  }

  click(a, d) {
    if (a === 'imp-qty') {
      const rows = this.rows();
      const r = rows.find((x) => x.src === d.src && x.id === d.id);
      if (r) this.setQty(d.src, d.id, r.qty + Number(d.d));
    } else if (a === 'imp-rm') {
      if (d.src === 'part') {
        this.prep.parts.splice(Number(d.id), 1);
        this.prep.dirty();
      } else if (d.src === 'file') {
        this.prep.removeFile(this.prep.files.findIndex((x) => x.id
          === d.id));
      } else this.prep.step.remove(d.id);
    } else if (a === 'imp-open') {
      if (d.src === 'rec') this.prep.step.open(d.id);
      else if (d.src === 'part' && this.prep.parts[Number(d.id)].shape) {
        this.prep.clickShape('edit-part', { dataset: { i: d.id } });
      } else this.prep.go('nest');
    } else if (a === 'imp-task') this.setTask(d.mode);
    else if (a === 'imp-bulk') {
      const el = document.querySelector('[data-k="imp:bulk"]');
      this.bulk(el ? el.value : '');
    } else return false;
    return true;
  }

  change(k, el) {
    if (k === 'imp:bulk') return true;
    const m = /^imp:(on|mat|qty):(file|rec|part):(.*)$/.exec(k);
    if (!m) return false;
    if (m[1] === 'on') this.setOn(m[2], m[3], el.checked);
    else if (m[1] === 'mat') this.setMaterial(m[2], m[3], el.value);
    else this.setQty(m[2], m[3], el.value);
    return true;
  }
}
