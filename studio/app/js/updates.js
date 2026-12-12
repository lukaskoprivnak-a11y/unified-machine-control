// Unimo Studio: Updates and Backups settings sections
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Software updates go through the update_manager of the API server
// (GitHub releases of the configured repositories). They are refused
// while a job runs, a backup is made first and the previous version can
// be restored (rollback). The board firmware is never flashed from here:
// that needs the explicit confirmation of the owner at the machine.
import { t } from './i18n.js';

const BACKUP_DIR = 'unimo_backups';

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-'
    + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

export class Updates {
  // ctx: api, esc, confirmBox, toast, log, jobRunning(), rerender()
  constructor(ctx) {
    this.ctx = ctx;
    this.status = null;
    this.backups = [];
    this.dbBackups = [];
    this.mcu = null;
    this.busy = '';
    this.loadedUpd = false;
    this.loadedBak = false;
  }

  // ---------------------------------------------------------- data
  async loadStatus(refresh) {
    const c = this.ctx;
    try {
      if (refresh) {
        this.busy = 'refresh';
        c.rerender();
        await c.api.call('machine.update.refresh');
      }
      this.status = await c.api.call('machine.update.status');
      const q = await c.api.call('printer.objects.query',
                                 { objects: { mcu: ['mcu_version'] } });
      this.mcu = (q.status.mcu || {}).mcu_version || null;
    } catch (e) {
      c.log('!! ' + e.message);
      if (refresh) c.toast(t('upd_check') + ': ' + e.message);
    }
    this.busy = '';
    c.rerender();
  }

  async loadBackups() {
    const c = this.ctx;
    try {
      const d = await c.api.call('server.files.get_directory',
                                 { path: 'config/' + BACKUP_DIR });
      this.backups = (d.files || []).filter((f) => f.filename
        .endsWith('.zip')).sort((a, b) => b.modified - a.modified);
    } catch (e) {
      this.backups = [];
    }
    try {
      const l = await c.api.call('server.database.list');
      this.dbBackups = l.backups || [];
    } catch (e) {
      this.dbBackups = [];
    }
    c.rerender();
  }

  // Configuration files (zip in config/unimo_backups) and the API server
  // database (machine-wide data: materials, access, history)
  async createBackup(reason) {
    const c = this.ctx;
    const name = 'unimo-' + stamp() + (reason ? '-' + reason : '');
    try {
      await c.api.call('server.files.post_directory',
                       { path: 'config/' + BACKUP_DIR });
    } catch (e) { /* exists already */ }
    const dir = await c.api.call('server.files.get_directory',
                                 { path: 'config' });
    const items = [];
    for (const f of dir.files || []) items.push('config/' + f.filename);
    for (const d of dir.dirs || []) {
      if (d.dirname !== BACKUP_DIR && !d.dirname.startsWith('.')) {
        items.push('config/' + d.dirname);
      }
    }
    await c.api.call('server.files.zip', {
      items, dest: 'config/' + BACKUP_DIR + '/' + name + '.zip' });
    await c.api.call('server.database.post_backup',
                     { filename: name + '.db' });
    await this.loadBackups();
    return name;
  }

  // ---------------------------------------------------------- actions
  async action(act, el) {
    const c = this.ctx;
    const [kind, name] = [act.split(':')[0], el.dataset.name];
    if (kind === 'upd-refresh') return this.loadStatus(true);
    if (kind === 'bak-create') {
      this.busy = 'backup';
      c.rerender();
      try {
        await this.createBackup('');
        c.toast(t('bak_done'));
      } catch (e) {
        c.log('!! ' + e.message);
      }
      this.busy = '';
      return c.rerender();
    }
    if (kind === 'bak-delete') {
      if (!await c.confirmBox(t('bak_confirm_delete') + ' ' + name + '?')) {
        return;
      }
      await c.api.call('server.files.delete_file', {
        path: 'config/' + BACKUP_DIR + '/' + name + '.zip' })
        .catch(() => {});
      await c.api.call('server.database.delete_backup',
                       { filename: name + '.db' }).catch(() => {});
      return this.loadBackups();
    }
    if (kind === 'bak-restore-db') {
      if (c.jobRunning()) { c.toast(t('busy_job')); return; }
      if (!await c.confirmBox(t('bak_confirm_restore'))) return;
      try {
        await c.api.call('server.database.restore',
                         { filename: name + '.db' });
        c.toast(t('bak_restored'));
      } catch (e) {
        c.log('!! ' + e.message);
      }
      return;
    }
    if (kind === 'upd-upgrade' || kind === 'upd-rollback') {
      if (c.jobRunning()) { c.toast(t('busy_job')); return; }
      const up = kind === 'upd-upgrade';
      if (!await c.confirmBox(t(up ? 'upd_confirm' : 'upd_confirm_back')
                              + ' ' + name + '?')) return;
      this.busy = name;
      c.rerender();
      try {
        await this.createBackup((up ? 'pred-' : 'spat-') + name);
        await c.api.call(up ? 'machine.update.upgrade'
          : 'machine.update.rollback', { name });
        c.toast(t(up ? 'upd_done' : 'upd_back_done') + ': ' + name);
      } catch (e) {
        c.log('!! ' + name + ': ' + e.message);
        c.toast(name + ': ' + e.message);
      }
      this.busy = '';
      return this.loadStatus(false);
    }
  }

  // ---------------------------------------------------------- views
  renderUpdates() {
    const c = this.ctx;
    if (!this.loadedUpd) {
      this.loadedUpd = true;
      this.loadStatus(false);
    }
    const running = c.jobRunning();
    const vi = (this.status || {}).version_info || {};
    // Why the buttons cannot be used: said, not silent
    const why = !c.api.connected ? t('conn_server_short')
      : (c.can && !c.can('settings')) ? t('upd_admin') : '';
    const off = !!why;
    let html = '<p class="muted">' + c.esc(t('upd_note')) + '</p>'
      + (why ? '<p class="acc-warn">' + c.esc(why) + '</p>' : '')
      + '<div class="row"><button class="b-accent" data-act="upd-refresh"'
      + (this.busy || off ? ' disabled' : '') + '>'
      + c.esc(this.busy === 'refresh' ? t('upd_checking') : t('upd_check'))
      + '</button>'
      + (running ? '<span class="warn-text">' + c.esc(t('busy_job'))
        + '</span>' : '') + '</div>';
    const names = Object.keys(vi).filter((n) => n !== 'system').sort();
    for (const n of names) {
      const v = vi[n];
      const ver = v.version || v.full_version_string || '?';
      const remote = v.remote_version || '?';
      const back = v.rollback_version;
      let state;
      let cls = '';
      if (v.is_valid === false || v.corrupt) {
        state = t('upd_invalid'); cls = 'bad';
      } else if (v.is_dirty) {
        state = t('upd_dirty'); cls = 'warn';
      } else if (remote !== '?' && remote !== ver) {
        state = t('upd_available') + ' ' + remote; cls = 'accent';
      } else {
        state = t('upd_current'); cls = 'ok';
      }
      const canUp = cls === 'accent' && !running && !this.busy && !off;
      const hasBack = back && back !== '?' && back !== ver && !v.is_dirty;
      const canBack = hasBack && !running && !this.busy && !off;
      html += '<div class="set-row"><div class="lbl"><b>' + c.esc(n)
        + '</b><span class="mono">' + c.esc(ver) + ' · <span class="st-'
        + cls + '">' + c.esc(state) + '</span></span></div><div class="seg">'
        + (hasBack ? '<button data-act="upd-rollback" data-name="'
          + c.esc(n) + '"' + (canBack ? '' : ' disabled') + '>'
          + c.esc(t('upd_back')) + ' ' + c.esc(back) + '</button>' : '')
        + '<button class="b-accent" data-act="upd-upgrade" data-name="'
        + c.esc(n) + '"' + (canUp ? '' : ' disabled') + '>'
        + c.esc(this.busy === n ? t('upd_running') : t('upd_do'))
        + '</button></div></div>';
    }
    if (this.status && !names.length) {
      html += '<p class="muted">' + c.esc(t('upd_none')) + '</p>';
    }
    // Board firmware: information only, never flashed from here
    const host = (c.api.info || {}).software_version || '?';
    const same = this.mcu && this.mcu === host;
    html += '<div class="set-row"><div class="lbl"><b>'
      + c.esc(t('upd_fw')) + '</b><span class="mono">' + c.esc(this.mcu
        || '?') + ' · <span class="st-' + (same ? 'ok' : 'warn') + '">'
      + c.esc(t(same ? 'upd_fw_same' : 'upd_fw_diff')) + '</span></span>'
      + '<span>' + c.esc(t('upd_fw_note')) + '</span></div></div>';
    return html;
  }

  renderBackups() {
    const c = this.ctx;
    if (!this.loadedBak) {
      this.loadedBak = true;
      this.loadBackups();
    }
    let html = '<p class="muted">' + c.esc(t('bak_note')) + '</p>'
      + '<div class="row"><button class="b-accent" data-act="bak-create"'
      + (this.busy ? ' disabled' : '') + '>' + c.esc(this.busy === 'backup'
        ? t('bak_creating') : t('bak_create')) + '</button></div>';
    if (!this.backups.length) {
      html += '<p class="muted">' + c.esc(t('bak_none')) + '</p>';
    }
    for (const f of this.backups) {
      const name = f.filename.replace(/\.zip$/, '');
      const hasDb = this.dbBackups.includes(name + '.db');
      const d = new Date(f.modified * 1000);
      html += '<div class="set-row"><div class="lbl"><b class="mono">'
        + c.esc(name) + '</b><span>' + c.esc(d.toLocaleString()) + ' · '
        + (f.size / 1024).toFixed(0) + ' kB' + (hasDb ? ' · '
          + c.esc(t('bak_with_db')) : '') + '</span></div><div class="seg">'
        + '<a class="btn-link" href="/server/files/config/' + BACKUP_DIR
        + '/' + encodeURIComponent(f.filename) + '" download>'
        + c.esc(t('bak_download')) + '</a>'
        + (hasDb ? '<button data-act="bak-restore-db" data-name="'
          + c.esc(name) + '">' + c.esc(t('bak_restore_db')) + '</button>'
          : '')
        + '<button class="b-dim" data-act="bak-delete" data-name="'
        + c.esc(name) + '">' + c.esc(t('file_delete')) + '</button>'
        + '</div></div>';
    }
    return html;
  }
}
