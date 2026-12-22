// Unimo Studio: Updates and Backups settings sections
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Software updates go through the update_manager of the API server
// (GitHub releases of the configured repositories). They are refused
// while a job runs, a backup is made first and the previous version can
// be restored (rollback). The board firmware is never flashed from here:
// that needs the explicit confirmation of the owner at the machine.
import { t, loc } from './i18n.js';
import * as settings from './settings.js';

const BACKUP_DIR = 'unimo_backups';

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-'
    + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

// Order of release versions like v0.1.2-rc, v0.1.2, v1.0.0-beta.2:
// > 0 when a is newer. A release candidate is older than its release.
// null when either one is not such a version (git describe strings)
export function compareVersions(a, b) {
  const p = (v) => {
    const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.]+))?$/
      .exec(String(v || ''));
    return m ? [+m[1], +m[2], +m[3], m[4] || null] : null;
  };
  const x = p(a);
  const y = p(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  if (x[3] === y[3]) return 0;
  if (!x[3]) return 1;
  if (!y[3]) return -1;
  const ax = x[3].split('.');
  const ay = y[3].split('.');
  for (let i = 0; i < Math.max(ax.length, ay.length); i++) {
    if (ax[i] === undefined) return -1;
    if (ay[i] === undefined) return 1;
    const nx = /^\d+$/.test(ax[i]);
    const ny = /^\d+$/.test(ay[i]);
    if (nx && ny && +ax[i] !== +ay[i]) return +ax[i] < +ay[i] ? -1 : 1;
    if (nx !== ny) return nx ? -1 : 1;
    if (ax[i] !== ay[i]) return ax[i] < ay[i] ? -1 : 1;
  }
  return 0;
}

// A newer remote version can be installed; an older one cached from an
// earlier check is not offered as an update
export function isNewer(remote, local) {
  if (!remote || remote === '?' || remote === local) return false;
  const c = compareVersions(remote, local);
  return c === null ? true : c > 0;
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
    // Result of the last check or update, always shown under the button
    this.result = null;
    // Unimo update component (Core, Link and Studio together)
    this.unimo = null;
    this.unimoErr = '';
    this.unimoPoll = 0;
    this.lostSince = 0;
    // 'update' | 'rollback' from the tap until the updater runs (a backup
    // is made first, that takes a while)
    this.preparing = '';
    this.checking = false;
    this.finishedAt = 0;
  }

  // An update runs, or its last step restarts the services right now
  updating() {
    return !!this.preparing || ((this.unimo || {}).run || {}).state
      === 'running' || Date.now() - this.finishedAt < 60000;
  }

  setResult(ok, text) {
    const d = new Date();
    const hm = String(d.getHours()).padStart(2, '0') + ':'
      + String(d.getMinutes()).padStart(2, '0');
    this.result = { ok, text: hm + ' – ' + text };
    this.ctx.toast(text);
  }

  // Components that can be updated: entries without any version (for
  // example a core the API server cannot manage) are left out
  components() {
    const vi = (this.status || {}).version_info || {};
    return Object.keys(vi).filter((n) => n !== 'system'
      && (vi[n].version || vi[n].remote_version)).sort();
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
      // Board firmware version: only information, the core may be down
      try {
        const q = await c.api.call('printer.objects.query',
                                   { objects: { mcu: ['mcu_version'] } });
        this.mcu = (q.status.mcu || {}).mcu_version || null;
      } catch (e) {
        this.mcu = null;
      }
      if (refresh) {
        const vi = this.status.version_info || {};
        const found = this.components().filter((n) =>
          isNewer(vi[n].remote_version, vi[n].version))
          .map((n) => n + ' ' + vi[n].remote_version);
        this.setResult(true, found.length
          ? t('upd_found') + ' ' + found.join(', ')
          : t('upd_all_current'));
      }
    } catch (e) {
      c.log('!! ' + e.message);
      if (refresh) {
        this.setResult(false, /Method not found/i.test(e.message)
          ? t('upd_no_manager') : t('upd_failed') + ' ' + loc(e.message));
      }
    }
    this.busy = '';
    c.rerender();
  }

  // ---------------------------------------------------- Unimo update
  async loadUnimo(refresh) {
    const c = this.ctx;
    try {
      this.unimo = await c.api.call('server.unimo_update.status', {
        testing: !!settings.get('testing'), refresh: !!refresh });
      this.unimoErr = '';
      this.lostSince = 0;
    } catch (e) {
      if (/Method not found/i.test(e.message)) {
        this.unimo = null;          // older server: the old list is shown
        this.unimoErr = '';
      } else if (this.unimo && this.unimo.run
                 && this.unimo.run.state === 'running') {
        // The services restart during the update: keep waiting
        this.lostSince = this.lostSince || Date.now();
      } else {
        this.unimoErr = loc(e.message);
      }
    }
    this.unimoChecked = true;
    const run = (this.unimo || {}).run || {};
    if (run.state === 'running' && !this.unimoPoll) {
      this.unimoPoll = setInterval(() => this.loadUnimo(false), 2000);
    }
    if (run.state !== 'running' && this.unimoPoll
        && !(this.lostSince && Date.now() - this.lostSince < 600000)) {
      clearInterval(this.unimoPoll);
      this.unimoPoll = 0;
      this.unimoFinished(run);
    }
    c.rerender();
  }

  unimoFinished(run) {
    if (!run || !run.tag) return;
    if (run.state === 'done') this.finishedAt = Date.now();
    if (run.state === 'done') {
      this.setResult(true, t(run.kind === 'rollback' ? 'upd_back_done'
        : 'upd_done') + ': ' + run.tag + (run.message ? ' – ' + loc(run.message)
        : ''));
      setTimeout(() => location.reload(), 3000);
    } else if (run.state === 'failed') {
      this.setResult(false, t('upd_failed') + ' ' + (loc(run.message) || '?'));
    }
  }

  // The notes of a release hold a Slovak and an English part
  notes(text) {
    const parts = String(text || '').split(/^##\s+/m).filter(Boolean);
    const want = settings.get('lang') === 'en' ? 'english' : 'slovensky';
    const hit = parts.find((p) => p.toLowerCase().startsWith(want));
    const body = hit ? hit.replace(/^[^\n]*\n/, '') : text;
    return String(body || '').trim();
  }

  renderUnimo(off) {
    const c = this.ctx;
    if (!this.unimoChecked && !this.unimoLoading) {
      this.unimoLoading = true;
      this.loadUnimo(false);
    }
    const u = this.unimo;
    if (!u) return '';
    const run = u.run || {};
    const prep = this.preparing;
    const running = run.state === 'running' || !!prep;
    const noHelper = !!(u.helper && u.helper.ok === false);
    const jobBusy = c.jobRunning() || !!u.busy || noHelper;
    let html = '<div class="upd-card"><div class="upd-head"><div><b>Unimo</b>'
      + '<span class="mono">' + c.esc(t('upd_current_ver')) + ': '
      + c.esc(u.current || '?') + '</span></div>'
      + '<button data-act="upd-uni-check"' + (running || off
        || this.checking ? ' disabled' : '')
      + '>' + c.esc(t(this.checking ? 'upd_checking' : 'upd_check')) + '</button></div>';
    if (settings.get('testing')) {
      html += '<p class="muted">' + c.esc(t('upd_testing_on')) + '</p>';
    }
    if (u.error) {
      html += '<p class="acc-warn">' + c.esc(t('upd_failed') + ' ' + loc(u.error))
        + '</p>';
    }
    if (noHelper) {
      html += '<p class="acc-warn" role="status">' + c.esc(t('upd_helper_missing'))
        + '</p><pre class="upd-notes mono">' + c.esc(u.helper.fix || '') + '</pre>';
    }
    if (running) {
      const pct = prep ? 0
        : Math.max(0, Math.min(100, run.percent || 0));
      // 'start': the server started the updater, it has not reported yet
      const phase = prep || run.phase === 'start' || !run.phase
        ? t((prep || run.kind) === 'rollback' ? 'upd_prep_back' : 'upd_prep')
        : loc(run.phase);
      html += '<div class="upd-prog' + (prep ? ' prep' : '')
        + '" role="progressbar" aria-valuenow="' + pct
        + '"><div class="upd-bar"><i style="width:' + pct + '%"></i></div>'
        + '<div class="upd-pct"><b>' + pct + ' %</b> ' + c.esc(phase)
        + (this.lostSince ? ' – ' + c.esc(t('upd_restarting')) : '')
        + '</div><p class="muted">' + c.esc(t('upd_dont_close')) + '</p></div>';
    } else if (run.state === 'failed') {
      html += '<p class="acc-warn" role="status">' + c.esc(t('upd_failed')
        + ' ' + (loc(run.message) || '')) + '</p><div class="row">'
        + '<button class="b-dim" data-act="upd-uni-dismiss">'
        + c.esc(t('upd_close')) + '</button></div>';
    } else if (run.state === 'done' && run.tag) {
      html += '<p class="muted" role="status">' + c.esc(t(run.kind
        === 'rollback' ? 'upd_back_done' : 'upd_done') + ': ' + run.tag
        + (run.message ? ' – ' + loc(run.message) : '')) + '</p><div class="row">'
        + '<button class="b-dim" data-act="upd-uni-dismiss">'
        + c.esc(t('upd_close')) + '</button></div>';
    }
    if (!running) {
      const av = u.available || [];
      if (!av.length) {
        html += '<p class="st-ok">' + c.esc(t('upd_all_current')) + '</p>';
      }
      for (const r of av) {
        const notes = this.notes(r.notes);
        html += '<div class="upd-rel"><div class="upd-head"><div><b>'
          + c.esc(t('upd_available_ver')) + ' ' + c.esc(r.tag)
          + (r.prerelease ? ' <span class="upd-rc">' + c.esc(t('upd_test_tag'))
            + '</span>' : '') + '</b></div>'
          + '<button class="b-accent" data-act="upd-uni-start" data-tag="'
          + c.esc(r.tag) + '"' + (off || jobBusy ? ' disabled' : '') + '>'
          + c.esc(t('upd_do')) + ' ' + c.esc(r.tag) + '</button></div>'
          + (notes ? '<details><summary>' + c.esc(t('upd_notes'))
            + '</summary><pre class="upd-notes">' + c.esc(notes)
            + '</pre></details>' : '') + '</div>';
      }
      if (jobBusy && !noHelper) {
        html += '<p class="warn-text">' + c.esc(t('busy_job')) + '</p>';
      }
      if (u.previous && u.previous !== u.current) {
        html += '<div class="upd-head"><span>' + c.esc(t('upd_prev_ver'))
          + ': <b class="mono">' + c.esc(u.previous) + '</b></span>'
          + '<button class="b-dim" data-act="upd-uni-back"'
          + (off || jobBusy ? ' disabled' : '') + '>' + c.esc(t('upd_back_btn'))
          + '</button></div>';
      }
    }
    return html + '</div>';
  }

  async loadBackups() {
    const c = this.ctx;
    try {
      const d = await c.api.call('server.files.get_directory',
                                 { path: 'config/' + BACKUP_DIR });
      this.backups = (d.files || []).filter((f) => f.filename
        .endsWith('.zip')).sort((a, b) => b.modified - a.modified);
      this.histBackups = (d.files || []).map((f) => f.filename)
        .filter((n) => n.endsWith('.history.sqlite3'));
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
    // work log (SQLite): a consistent snapshot next to the zip
    await c.api.call('server.studio_history.backup', { name })
      .catch(() => { /* component not installed */ });
    await this.loadBackups();
    return name;
  }

  // ---------------------------------------------------------- actions
  async action(act, el) {
    const c = this.ctx;
    const [kind, name] = [act.split(':')[0], el.dataset.name];
    if (kind === 'upd-refresh') return this.loadStatus(true);
    if (kind === 'upd-fw') { c.openFlash(); return; }
    if (kind === 'upd-uni-check') {
      if (this.checking) return;
      this.checking = true;
      c.rerender();
      try { await this.loadUnimo(true); } finally { this.checking = false; }
      const av = ((this.unimo || {}).available || []).map((r) => r.tag);
      this.setResult(!(this.unimo || {}).error,
        loc((this.unimo || {}).error) || (av.length ? t('upd_found') + ' ' + av[0] : t('upd_all_current')));
      return;
    }
    if (kind === 'upd-uni-dismiss') {
      try { await c.api.call('server.unimo_update.dismiss', {}); } catch (e) { /* ignore */ }
      await this.loadUnimo(false);
      c.rerender();
      return;
    }
    if (kind === 'upd-uni-start' || kind === 'upd-uni-back') {
      if (this.preparing) return;
      if (c.jobRunning()) { c.toast(t('busy_job')); return; }
      const up = kind === 'upd-uni-start';
      const tag = up ? el.dataset.tag : (this.unimo || {}).previous;
      if (!await c.confirmBox(t(up ? 'upd_confirm_uni' : 'upd_confirm_back_uni')
                              + ' ' + tag + '?')) return;
      // At once: the backup and the start of the updater take a while
      this.preparing = up ? 'update' : 'rollback';
      this.result = null;
      c.rerender();
      try {
        // Backup of the configuration and of the database first
        await this.createBackup((up ? 'pred-' : 'spat-') + tag);
        await c.api.call(up ? 'server.unimo_update.start'
          : 'server.unimo_update.rollback', up ? { tag } : {});
        this.result = null;
        await this.loadUnimo(false);
      } catch (e) {
        c.log('!! ' + e.message);
        this.setResult(false, t('upd_failed') + ' ' + loc(e.message));
      }
      this.preparing = '';
      c.rerender();
      return;
    }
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
    if (kind === 'bak-download') {
      // not a plain link: only a logged in admin gets a backup
      try {
        const r = await fetch('/server/files/config/' + BACKUP_DIR + '/'
          + encodeURIComponent(name + '.zip'),
        { headers: c.api.authHeaders(), cache: 'no-store' });
        if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(await r.blob());
        a.download = name + '.zip';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      } catch (e) {
        c.toast(t('bak_download_fail') + ' ' + e.message);
      }
      return;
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
      await c.api.call('server.files.delete_file', {
        path: 'config/' + BACKUP_DIR + '/' + name + '.history.sqlite3' })
        .catch(() => {});
      return this.loadBackups();
    }
    if (kind === 'bak-restore-hist') {
      if (c.jobRunning()) { c.toast(t('busy_job')); return; }
      if (!await c.confirmBox(t('bak_confirm_restore_hist'))) return;
      try {
        const r = await c.api.call('server.studio_history.restore',
                                   { name });
        c.toast(t('bak_hist_restored').replace('{n}', r.runs));
      } catch (e) {
        c.log('!! ' + e.message);
        c.toast(t('upd_failed') + ' ' + loc(e.message));
      }
      return;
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
        this.setResult(true, t(up ? 'upd_done' : 'upd_back_done') + ': '
                       + name);
        if (name === 'unimo-studio') {
          // The files of this page were replaced: load the new ones
          this.setResult(true, t('upd_reload'));
          setTimeout(() => location.reload(), 2500);
        }
      } catch (e) {
        c.log('!! ' + name + ': ' + e.message);
        this.setResult(false, name + ': ' + t('upd_failed') + ' '
                       + loc(e.message));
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
    const uni = this.renderUnimo(off);
    let html = '<p class="muted">' + c.esc(t('upd_note')) + '</p>'
      + (why ? '<p class="acc-warn">' + c.esc(why) + '</p>' : '')
      + (this.unimo ? '' : '<div class="row"><button class="b-accent" data-act="upd-refresh"'
      + (this.busy || off ? ' disabled' : '') + '>'
      + c.esc(this.busy === 'refresh' ? t('upd_checking') : t('upd_check'))
      + '</button>'
      + (running ? '<span class="warn-text">' + c.esc(t('busy_job'))
        + '</span>' : '') + '</div>')
      + (this.busy && this.busy !== 'refresh' && this.busy !== 'backup'
        ? '<p class="acc-warn" role="status">' + c.esc(t('upd_running')
          + ' ' + this.busy) + '</p>' : '')
      + (this.result ? '<p class="' + (this.result.ok ? 'muted' : 'acc-warn')
        + '" role="status">' + c.esc(this.result.text) + '</p>' : '');
    html += uni;
    // The Unimo block above updates Studio too: no second entry for it
    // Unimo (Core, Link and Studio) is one item: no klipper, moonraker or
    // unimo-studio rows of the older update manager
    // (without the Unimo block an older server still shows Studio only)
    const names = this.unimo ? [] : this.components().filter((n) =>
      n !== 'klipper' && n !== 'moonraker');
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
      } else if (isNewer(remote, ver)) {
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
    if (this.status && !names.length && !this.unimo) {
      html += '<p class="muted">' + c.esc(t('upd_none')) + '</p>';
    }
    // Board firmware: information only, never flashed from here
    const host = (c.api.info || {}).software_version || '?';
    // needs: true = MCU code changed since the last write, false = same
    // code, null = unknown (nothing written from here yet): no warning
    const fw = (this.unimo || {}).firmware || {};
    const same = !!this.mcu && this.mcu === host;
    const needs = fw.needs === true;
    const ok = !needs;
    const canFw = needs && !!this.mcu && !running && !off && !this.busy;
    const stKey = needs ? 'upd_fw_diff'
      : (same || fw.needs === false) ? 'upd_fw_same' : 'upd_fw_nochg';
    html += '<div class="set-row"><div class="lbl"><b>'
      + c.esc(t('upd_fw')) + '</b><span class="mono">' + c.esc(this.mcu
        || '?') + ' · <span class="st-' + (ok ? 'ok' : 'warn') + '">'
      + c.esc(t(stKey)) + '</span></span>'
      + '<span>' + c.esc(t(needs ? 'upd_fw_warn' : 'upd_fw_note'))
      + '</span></div>'
      + (needs && this.mcu ? '<button class="b-accent" '
        + 'data-act="upd-fw"' + (canFw ? '' : ' disabled') + '>'
        + c.esc(t('upd_fw_btn')) + '</button>' : '') + '</div>';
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
      const hasHist = (this.histBackups || [])
        .includes(name + '.history.sqlite3');
      const d = new Date(f.modified * 1000);
      html += '<div class="set-row"><div class="lbl"><b class="mono">'
        + c.esc(name) + '</b><span>' + c.esc(d.toLocaleString()) + ' · '
        + (f.size / 1024).toFixed(0) + ' kB' + (hasDb ? ' · '
          + c.esc(t('bak_with_db')) : '') + (hasHist ? ' · '
          + c.esc(t('bak_with_hist')) : '') + '</span></div><div class="seg">'
        + '<button data-act="bak-download" data-name="' + c.esc(name) + '">'
        + c.esc(t('bak_download')) + '</button>'
        + (hasDb ? '<button data-act="bak-restore-db" data-name="'
          + c.esc(name) + '">' + c.esc(t('bak_restore_db')) + '</button>'
          : '')
        + (hasHist ? '<button data-act="bak-restore-hist" data-name="'
          + c.esc(name) + '">' + c.esc(t('bak_restore_hist')) + '</button>'
          : '')
        + '<button class="b-dim" data-act="bak-delete" data-name="'
        + c.esc(name) + '">' + c.esc(t('file_delete')) + '</button>'
        + '</div></div>';
    }
    return html;
  }
}
