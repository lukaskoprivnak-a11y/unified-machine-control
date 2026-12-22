// Unimo Studio: Files tab (programs on the machine)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { programName } from './resume.js';

const $ = (id) => document.getElementById(id);

export class Files {
  // ctx: api, esc, setHtml, fmtTime, toUnits, unitName, confirmBox,
  //      toast, log, jobRunning(), selectFile(path)
  constructor(ctx) {
    this.ctx = ctx;
    this.list = [];
    this.sel = null;
    this.filter = '';
    this.bind();
  }

  bind() {
    const c = this.ctx;
    $('files-refresh').onclick = () => this.load();
    $('files-upload').onclick = () => $('files-input').click();
    $('files-input').onchange = () => this.upload($('files-input').files);
    $('files-search').oninput = () => {
      this.filter = $('files-search').value.trim().toLowerCase();
      this.render();
    };
    $('files-list').addEventListener('click', (ev) => {
      const row = ev.target.closest('[data-file]');
      if (!row) return;
      this.sel = row.dataset.file;
      this.render();
    });
    $('files-list').addEventListener('dblclick', (ev) => {
      const row = ev.target.closest('[data-file]');
      if (row) c.selectFile(row.dataset.file);
    });
    $('file-load').onclick = () => {
      if (this.sel) c.selectFile(this.sel);
    };
    $('file-check-btn').onclick = () => {
      if (!this.sel) return;
      c.api.gcode('CNC_CHECK FILENAME=' + this.sel).catch(() => {});
    };
    $('file-delete').onclick = async () => {
      if (!this.sel) return;
      if (c.jobRunning()) { c.toast(t('busy_job')); return; }
      if (c.need && !await c.need('files_delete')) return;
      if (!await c.confirmBox(t('confirm_delete') + ' ' + this.sel + '?')) {
        return;
      }
      try {
        await c.api.call('server.files.delete_file',
                         { path: 'gcodes/' + this.sel });
        this.sel = null;
      } catch (e) {
        c.log('!! ' + e.message);
      }
      this.load();
    };
    c.api.addEventListener('files', () => this.load());
    c.api.addEventListener('ready', () => this.load());
  }

  async load() {
    try {
      const files = await this.ctx.api.call('server.files.list',
                                            { root: 'gcodes' });
      files.sort((a, b) => b.modified - a.modified);
      this.list = files;
      this.render();
    } catch (e) { /* not connected yet */ }
  }

  async upload(fileList) {
    const c = this.ctx;
    if (!await c.needLogin()) { $('files-input').value = ''; return; }
    for (const f of fileList) {
      const fd = new FormData();
      fd.append('file', f, f.name);
      try {
        const r = await fetch('/server/files/upload',
                              { method: 'POST', body: fd,
                                headers: c.api.authHeaders() });
        if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
        c.toast(t('uploaded') + ': ' + f.name);
        this.sel = f.name;
      } catch (e) {
        c.log('!! ' + f.name + ': ' + e.message);
      }
    }
    $('files-input').value = '';
    this.load();
  }

  render() {
    const c = this.ctx;
    const items = this.list.filter((f) => !this.filter
      || f.path.toLowerCase().includes(this.filter));
    const html = items.length ? items.map((f) => {
      const d = new Date(f.modified * 1000);
      return '<button class="file-row' + (f.path === this.sel ? ' sel' : '')
        + '" data-file="' + c.esc(f.path) + '"><span class="grow fname">'
        + c.esc(programName(f.path)) + '</span><span class="fcol">'
        + d.toLocaleDateString() + ' ' + d.toLocaleTimeString([],
          { hour: '2-digit', minute: '2-digit' }) + '</span><span '
        + 'class="fcol-s">' + fmtSize(f.size) + '</span></button>';
    }).join('') : '<p class="muted">' + c.esc(t('file_empty')) + '</p>';
    c.setHtml($('files-list'), html);
    this.renderDetail();
  }

  // The same estimate as in the header of the program
  time(f) {
    const key = f.path + '|' + f.modified + this.ctx.timingKey();
    if (this.timeKey !== key) {
      this.timeKey = key;
      this.timeS = null;
      this.ctx.programTime(f.path).then((s) => {
        if (this.timeKey !== key || s === null) return;
        this.timeS = s;
        this.renderDetail();
      });
    }
    return this.timeS === null ? '…' : this.ctx.fmtTime(this.timeS);
  }

  renderDetail() {
    const c = this.ctx;
    const f = this.list.find((x) => x.path === this.sel);
    for (const id of ['file-load', 'file-check-btn', 'file-delete']) {
      $(id).disabled = !f;
    }
    if (!f) {
      $('file-info').textContent = t('file_none');
      c.setHtml($('file-check'), '');
      return;
    }
    $('file-info').textContent = programName(f.path) + ' · ' + fmtSize(f.size);
    const lc = ((c.api.status.cnc_program || {}).last_check) || {};
    if (lc.filename !== f.path) {
      c.setHtml($('file-check'), '');
      return;
    }
    const st = lc.stats || {};
    let html = '<div class="check-state ' + (lc.ok ? 'ok' : 'bad') + '">'
      + c.esc(t(lc.ok ? 'check_ok' : 'check_err')) + '</div><div '
      + 'class="tiles">'
      + tile(c, 'check_cut', (c.toUnits(st.cut_mm || 0) / 1000).toFixed(2)
             + (c.unitName() === 'in' ? ' kin' : ' m'))
      + tile(c, 'check_pierces', String(st.pierces || 0))
      + tile(c, 'check_time', this.time(f)) + '</div>';
    for (const e of lc.errors || []) {
      html += '<div class="check-err">' + c.esc(e) + '</div>';
    }
    c.setHtml($('file-check'), html);
  }
}

function tile(c, key, value) {
  return '<div class="tile"><div class="k">' + c.esc(t(key)) + '</div>'
    + '<div class="v">' + c.esc(value) + '</div></div>';
}

function fmtSize(b) {
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' kB';
  return (b / 1024 / 1024).toFixed(1) + ' MB';
}
