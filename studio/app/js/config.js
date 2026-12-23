// Unimo Studio: machine configuration editor (Machine -> Configuration)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Edits the text configuration (machine.cfg and the files it includes)
// through the API server's file endpoints. Admin role only. Before every
// save the current file is copied to a timestamped backup; a quick check
// catches syntax errors before the core sees them, and after "Save and
// restart" the core's own verdict is shown with a one-click restore of
// the backup.
import { icon } from './icons.js';
import { t } from './i18n.js';

const BACKUP_DIR = 'unimo_cfg_backups';

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-'
    + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

function escHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const SECTION_RE = /^\[([^\]]+)\]\s*([#;].*)?$/;
const KEY_RE = /^([A-Za-z0-9_.\- ]+?)\s*([:=])(.*)$/;

// Syntax check of a configuration text, close to the core's parser
// (sections, "key: value" options, indented continuation lines,
// comments starting with # or ;). Returns [{line, level, msg}].
export function checkConfig(text, existing) {
  const out = [];
  const seenSec = new Set();
  let sec = null;
  let keys = null;
  let lastKey = false;
  text.split('\n').forEach((raw, i) => {
    const n = i + 1;
    const line = raw.replace(/\r$/, '');
    const trimmed = line.trim();
    if (!trimmed || /^[#;]/.test(trimmed)) return;
    if (/^\s/.test(line)) {
      // Continuation of the option above (multi line values, G-code)
      if (!lastKey) {
        out.push({ line: n, level: 'error', msg: t('cfg_e_cont') });
      }
      return;
    }
    if (line.startsWith('[')) {
      const m = SECTION_RE.exec(line);
      if (!m) {
        out.push({ line: n, level: 'error', msg: t('cfg_e_bracket') });
        sec = null;
        lastKey = false;
        return;
      }
      sec = m[1].trim();
      lastKey = false;
      if (seenSec.has(sec)) {
        out.push({ line: n, level: 'warn',
                   msg: t('cfg_w_dupsec').replace('{s}', sec) });
      }
      seenSec.add(sec);
      keys = new Set();
      const inc = /^include\s+(.+)$/.exec(sec);
      if (inc && existing && !/[*?]/.test(inc[1])
          && !existing.includes(inc[1].trim())) {
        out.push({ line: n, level: 'warn',
                   msg: t('cfg_w_include').replace('{f}', inc[1].trim()) });
      }
      return;
    }
    const m = KEY_RE.exec(line);
    if (!m) {
      out.push({ line: n, level: 'error', msg: t('cfg_e_syntax') });
      lastKey = false;
      return;
    }
    if (sec === null) {
      out.push({ line: n, level: 'error', msg: t('cfg_e_nosec') });
      lastKey = false;
      return;
    }
    const key = m[1].trim().toLowerCase();
    if (keys.has(key)) {
      out.push({ line: n, level: 'warn',
                 msg: t('cfg_w_dupkey').replace('{k}', key) });
    }
    keys.add(key);
    lastKey = true;
  });
  return out;
}

// Highlighted HTML of the text, line for line
export function highlightConfig(text, problems) {
  const bad = new Map();
  (problems || []).forEach((p) => {
    if (!bad.has(p.line) || p.level === 'error') bad.set(p.line, p.level);
  });
  return text.split('\n').map((raw, i) => {
    const line = raw.replace(/\r$/, '');
    let h;
    const tr = line.trim();
    if (/^[#;]/.test(tr)) {
      h = '<span class="c-com">' + escHtml(line) + '</span>';
    } else if (/^\s/.test(line)) {
      h = '<span class="c-gc">' + escHtml(line) + '</span>';
    } else if (line.startsWith('[')) {
      h = '<span class="c-sec">' + escHtml(line) + '</span>';
    } else {
      const m = KEY_RE.exec(line);
      h = m ? '<span class="c-key">' + escHtml(m[1]) + '</span>'
        + escHtml(line.slice(m[1].length, line.length - m[3].length))
        + '<span class="c-val">' + escHtml(m[3]) + '</span>'
        : escHtml(line);
    }
    const lv = bad.get(i + 1);
    return lv ? '<span class="c-' + lv + '">' + (h || ' ') + '</span>' : h;
  }).join('\n') + '\n';
}

// FluidNC config.yaml: two-space indentation, "key: value" or "key:"
// for a group, "- item" lists, # comments. Returns [{line, level, msg}].
const YAML_KEY_RE = /^(\s*)([A-Za-z0-9_./\-]+)\s*:(.*)$/;

export function checkYaml(text) {
  const out = [];
  let hasAxes = false;
  let prevIndent = 0;
  let prevGroup = true;
  text.split('\n').forEach((raw, i) => {
    const n = i + 1;
    const line = raw.replace(/\r$/, '');
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    if (/^\s*\t/.test(line)) {
      out.push({ line: n, level: 'error', msg: t('cfg_y_tab') });
      return;
    }
    const indent = line.length - line.trimStart().length;
    if (indent % 2) {
      out.push({ line: n, level: 'error', msg: t('cfg_y_indent') });
    }
    if (indent > prevIndent && !prevGroup) {
      out.push({ line: n, level: 'error', msg: t('cfg_y_deeper') });
    }
    if (trimmed.startsWith('- ')) {
      prevIndent = indent;
      prevGroup = false;
      return;
    }
    const m = YAML_KEY_RE.exec(line);
    if (!m) {
      out.push({ line: n, level: 'error', msg: t('cfg_y_syntax') });
      return;
    }
    if (indent === 0 && m[2] === 'axes') hasAxes = true;
    prevIndent = indent;
    prevGroup = m[3].split('#')[0].trim() === '';
  });
  if (!hasAxes) out.push({ line: 1, level: 'error', msg: t('cfg_y_axes') });
  return out;
}

export function highlightYaml(text, problems) {
  const bad = new Map();
  (problems || []).forEach((p) => {
    if (!bad.has(p.line) || p.level === 'error') bad.set(p.line, p.level);
  });
  return text.split('\n').map((raw, i) => {
    const line = raw.replace(/\r$/, '');
    let h;
    if (line.trim().startsWith('#')) {
      h = '<span class="c-com">' + escHtml(line) + '</span>';
    } else {
      const m = YAML_KEY_RE.exec(line);
      h = m ? escHtml(m[1]) + '<span class="' + (m[3].trim() ? 'c-key'
        : 'c-sec') + '">' + escHtml(m[2]) + '</span>:<span class="c-val">'
        + escHtml(m[3]) + '</span>' : escHtml(line);
    }
    const lv = bad.get(i + 1);
    return lv ? '<span class="c-' + lv + '">' + (h || ' ') + '</span>' : h;
  }).join('\n') + '\n';
}

// Files pulled in by [include x.cfg] lines of the main file (relative to the
// folder of the main file; wildcards are shown as written and skipped)
export function parseIncludes(text, main) {
  const dir = main.includes('/') ? main.slice(0, main.lastIndexOf('/') + 1) : '';
  const out = [];
  for (const line of String(text).split('\n')) {
    const m = /^\[include\s+([^\]]+)\]/.exec(line.trim());
    if (!m) continue;
    const f = m[1].trim();
    if (/[*?]/.test(f)) continue;
    const p = f.startsWith('/') ? f : dir + f;
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

export class ConfigEditor {
  // ctx: api, esc, confirmBox, toast, log, jobRunning(), can(),
  //      rerender()
  constructor(ctx) {
    this.ctx = ctx;
    this.files = [];
    this.loaded = false;
    this.path = '';
    this.orig = '';
    this.problems = [];
    this.lastBackup = '';
    this.busy = false;
    this.bound = false;
    this.mode = 'cfg';        // 'cfg' (core) or 'fluidnc' (config.yaml)
    this.includes = [];
    this.error = '';
    this.loading = false;
  }

  fluidnc() {
    return ((this.ctx.api.status.machine || {}).backend) === 'fluidnc';
  }

  $(id) { return document.getElementById(id); }

  // ------------------------------------------------------- files
  async loadFiles() {
    const c = this.ctx;
    const main = c.mainConfig();
    this.error = '';
    try {
      const list = await c.api.call('server.files.list', { root: 'config' });
      this.files = list.map((f) => f.path)
        .filter((p) => /\.cfg$/i.test(p) && !p.startsWith(BACKUP_DIR + '/'))
        // printer.cfg is only a link to machine.cfg after the migration
        .filter((p, i, all) => !(p === 'printer.cfg' && all.includes('machine.cfg')
          && main === 'machine.cfg'))
        .sort((a, b) => (a === main ? -1 : b === main ? 1 : a.localeCompare(b)));
      this.includes = [];
      try {
        const r = await fetch('/server/files/config/'
          + main.split('/').map(encodeURIComponent).join('/'), { cache: 'no-store' });
        if (r.ok) this.includes = parseIncludes(await r.text(), main);
      } catch (e) { /* the list works without the include info */ }
      this.loaded = true;
    } catch (e) {
      c.log('!! ' + e.message);
      this.error = e.message || String(e);
      this.loaded = false;
    }
    this.loading = false;
    c.rerender();
  }

  // Called when the Configuration section is opened: always read again
  refresh() {
    this.loaded = false;
    this.loading = false;
  }

  renderSection() {
    const c = this.ctx;
    if (this.fluidnc()) {
      const f = ((c.api.status.machine || {}).fluidnc || {});
      return '<p class="muted">' + c.esc(t('cfg_fnc_note')) + '</p>'
        + '<div class="set-row"><div class="lbl"><b class="mono">'
        + c.esc(f.config_file || 'config.yaml') + '</b><span>FluidNC '
        + c.esc(f.version || '') + '</span></div><button class="b-accent"'
        + ' data-act="cfg-open-fluidnc">' + c.esc(t('cfg_open'))
        + '</button></div>';
    }
    if (!this.loaded && !this.loading && !this.error) {
      this.loading = true;
      this.loadFiles();
    }
    const main = c.mainConfig();
    const row = (p, note) => '<div class="set-row"><div class="lbl">'
      + '<b class="mono">' + c.esc(p) + '</b>'
      + (note ? '<span>' + c.esc(note) + '</span>' : '') + '</div>'
      + '<button class="b-accent" data-act="cfg-open" data-path="' + c.esc(p)
      + '">' + c.esc(t('cfg_open')) + '</button></div>';
    // the main file is always offered, even when the list could not be read
    const inc = (this.includes || []).filter((p) => p !== main
      && this.files.includes(p));
    const other = this.files.filter((p) => p !== main && !inc.includes(p));
    let html = '<p class="muted">' + c.esc(t('cfg_note')) + '</p>'
      + (this.error ? '<div class="su-msg warn"><span>' + c.esc(t('cfg_list_err'))
        + ' (' + c.esc(this.error) + ')</span><button data-act="cfg-reload">'
        + c.esc(t('cfg_retry')) + '</button></div>' : '')
      + '<h3 class="lbl-caps">' + c.esc(t('cfg_main')) + '</h3>'
      + row(main, t('cfg_main_h'));
    if (inc.length) {
      html += '<h3 class="lbl-caps">' + c.esc(t('cfg_includes')) + '</h3>'
        + inc.map((p) => row(p)).join('');
    }
    if (other.length) {
      html += '<h3 class="lbl-caps">' + c.esc(t('cfg_other')) + '</h3>'
        + other.map((p) => row(p)).join('');
    }
    return html;
  }

  // ------------------------------------------------------ editor
  bind() {
    if (this.bound) return;
    this.bound = true;
    const ta = this.$('cfg-text');
    ta.addEventListener('input', () => this.update());
    ta.addEventListener('scroll', () => this.syncScroll());
    ta.addEventListener('keydown', (ev) => {
      // Tab inserts spaces (indented G-code lines) instead of leaving
      if (ev.key === 'Tab') {
        ev.preventDefault();
        ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end');
        this.update();
      }
    });
    this.$('cfg-check').onclick = () => this.update(true);
    this.$('cfg-save').onclick = () => this.save(false);
    this.$('cfg-save-restart').onclick = () => this.save(true);
    this.$('cfg-close').onclick = () => this.close();
    this.$('cfg-problems').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-line]');
      if (b) this.gotoLine(Number(b.dataset.line));
      if (ev.target.closest('[data-cfg="restore"]')) this.restore();
    });
  }

  async open(path) {
    const c = this.ctx;
    if (!await c.need('settings')) { c.toast(t('cfg_admin_only')); return; }
    this.bind();
    if (!this.loaded) await this.loadFiles();
    try {
      const r = await fetch('/server/files/config/'
        + path.split('/').map(encodeURIComponent).join('/'),
                            { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
      this.orig = await r.text();
    } catch (e) {
      c.toast(t('cfg_load_err') + ': ' + e.message);
      return;
    }
    this.mode = 'cfg';
    this.$('cfg-save-restart').hidden = false;
    this.path = path;
    this.lastBackup = '';
    this.$('cfg-file').textContent = path;
    this.$('cfg-text').value = this.orig;
    this.$('cfg-editor').hidden = false;
    this.status('');
    this.update();
    this.$('cfg-text').scrollTop = 0;
    this.syncScroll();
  }

  // config.yaml of the FluidNC board, through the bridge (admin only,
  // the API server checks it too)
  async openFluidnc() {
    const c = this.ctx;
    if (!c.can('settings')) { c.toast(t('cfg_admin_only')); return; }
    this.bind();
    let r;
    try {
      r = await c.api.call('printer.fluidnc.config_read');
    } catch (e) {
      c.toast(t('cfg_load_err') + ': ' + e.message);
      return;
    }
    this.mode = 'fluidnc';
    this.orig = r.text;
    this.path = r.filename;
    this.lastBackup = '';
    this.$('cfg-file').textContent = 'FluidNC: ' + r.filename;
    this.$('cfg-save-restart').hidden = true;
    this.$('cfg-text').value = this.orig;
    this.$('cfg-editor').hidden = false;
    this.status(t('cfg_fnc_hint'));
    this.update();
    this.$('cfg-text').scrollTop = 0;
    this.syncScroll();
  }

  async close() {
    const c = this.ctx;
    if (this.busy) return;
    if (this.$('cfg-text').value !== this.orig
        && !await c.confirmBox(t('cfg_unsaved'))) return;
    this.$('cfg-editor').hidden = true;
  }

  update(announce) {
    const text = this.$('cfg-text').value;
    const yaml = this.mode === 'fluidnc';
    this.problems = yaml ? checkYaml(text) : checkConfig(text, this.files);
    this.$('cfg-hl').innerHTML = yaml ? highlightYaml(text, this.problems)
      : highlightConfig(text, this.problems);
    const n = text.split('\n').length;
    let g = '';
    for (let i = 1; i <= n; i++) g += i + '\n';
    this.$('cfg-gutter').textContent = g;
    this.$('cfg-dirty').innerHTML = text !== this.orig
      ? icon('dot') + ' ' + t('cfg_changed') : '';
    this.renderProblems();
    this.syncScroll();
    if (announce) {
      this.ctx.toast(this.errors().length ? t('cfg_fix_first')
        : t('cfg_ok'));
    }
  }

  errors() { return this.problems.filter((p) => p.level === 'error'); }

  renderProblems(extra) {
    const c = this.ctx;
    const errs = this.errors().length;
    const warns = this.problems.length - errs;
    let html = '<div class="cfg-sum ' + (errs ? 'bad' : 'ok') + '">'
      + c.esc(errs || warns ? t('cfg_errors').replace('{e}', errs)
        .replace('{w}', warns) : t('cfg_ok')) + '</div>';
    html += this.problems.slice(0, 50).map((p) => '<button class="cfg-prob '
      + p.level + '" data-line="' + p.line + '"><b>' + c.esc(t('cfg_line'))
      + ' ' + p.line + '</b> ' + c.esc(p.msg) + '</button>').join('');
    this.$('cfg-problems').innerHTML = (extra || '') + html;
  }

  status(text, cls) {
    const s = this.$('cfg-status');
    s.textContent = text;
    s.className = 'cfg-status' + (cls ? ' ' + cls : '');
  }

  syncScroll() {
    const ta = this.$('cfg-text');
    this.$('cfg-hl').style.transform = 'translate(' + (-ta.scrollLeft)
      + 'px,' + (-ta.scrollTop) + 'px)';
    this.$('cfg-gutter').style.transform = 'translateY(' + (-ta.scrollTop)
      + 'px)';
  }

  gotoLine(n) {
    const ta = this.$('cfg-text');
    const lines = ta.value.split('\n');
    let pos = 0;
    for (let i = 0; i < n - 1 && i < lines.length; i++) {
      pos += lines[i].length + 1;
    }
    ta.focus();
    ta.setSelectionRange(pos, pos + (lines[n - 1] || '').length);
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
    ta.scrollTop = Math.max(0, (n - 4) * lh);
    this.syncScroll();
  }

  setBusy(b) {
    this.busy = b;
    ['cfg-save', 'cfg-save-restart', 'cfg-close', 'cfg-check']
      .forEach((id) => { this.$(id).disabled = b; });
  }

  async read(path) {
    const r = await fetch('/server/files/config/'
      + path.split('/').map(encodeURIComponent).join('/'),
                          { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
    return r.text();
  }

  async upload(path, text) {
    const fd = new FormData();
    const slash = path.lastIndexOf('/');
    fd.append('root', 'config');
    if (slash > 0) fd.append('path', path.slice(0, slash));
    fd.append('file', new Blob([text], { type: 'text/plain' }),
              path.slice(slash + 1));
    const r = await fetch('/server/files/upload',
                          { method: 'POST', body: fd,
                            headers: this.ctx.api.authHeaders() });
    if (!r.ok) throw new Error(r.status + ' ' + (await r.text()));
  }

  async backup(path) {
    const api = this.ctx.api;
    await api.call('server.files.post_directory',
                   { path: 'config/' + BACKUP_DIR }).catch(() => {});
    const base = path.replace(/\//g, '_').replace(/\.cfg$/i, '');
    const dest = BACKUP_DIR + '/' + base + '-' + stamp() + '.cfg';
    await api.call('server.files.copy', { source: 'config/' + path,
                                         dest: 'config/' + dest });
    return dest;
  }

  async save(restart) {
    const c = this.ctx;
    if (this.busy) return;
    if (!c.can('settings')) { c.toast(t('cfg_admin_only')); return; }
    this.update();
    if (this.errors().length) {
      c.toast(t('cfg_fix_first'));
      this.gotoLine(this.errors()[0].line);
      return;
    }
    if (restart && c.jobRunning()) { c.toast(t('busy_job')); return; }
    const text = this.$('cfg-text').value;
    if (this.mode === 'fluidnc') {
      await this.saveFluidnc(text);
      return;
    }
    const q = (restart ? t('cfg_confirm_restart') : t('cfg_confirm_save'))
      .replace('{f}', this.path);
    if (!await c.confirmBox(q)) return;
    this.setBusy(true);
    try {
      this.lastBackup = await this.backup(this.path);
      await this.upload(this.path, text);
      this.orig = text;
      this.update();
      this.status(t('cfg_saved').replace('{b}', this.lastBackup), 'ok');
      c.log(t('cfg_saved').replace('{b}', this.lastBackup));
      if (restart) await this.restartCore();
    } catch (e) {
      this.status(t('cfg_save_err') + ': ' + e.message, 'bad');
    }
    this.setBusy(false);
  }

  // The bridge backs the old file up and uploads the new one; FluidNC
  // reads it at its next start (restart of the board is up to the user)
  async saveFluidnc(text) {
    const c = this.ctx;
    if (c.jobRunning()) { c.toast(t('busy_job')); return; }
    if (!await c.confirmBox(t('cfg_fnc_confirm').replace('{f}', this.path))) {
      return;
    }
    this.setBusy(true);
    try {
      const r = await c.api.call('printer.fluidnc.config_write', { text });
      this.orig = text;
      this.lastBackup = r.backup;
      this.update();
      const b = String(r.backup).split('/').pop();
      this.status(t('cfg_fnc_saved').replace('{b}', b), 'ok');
      c.log(t('cfg_fnc_saved').replace('{b}', b));
    } catch (e) {
      this.status(t('cfg_save_err') + ': ' + e.message, 'bad');
    }
    this.setBusy(false);
  }

  // RESTART of the host software: reloads the configuration. Waits for
  // the core and shows its verdict (ready, or the configuration error).
  async restartCore() {
    const c = this.ctx;
    this.status(t('cfg_restarting'));
    await c.api.call('printer.restart').catch(() => {});
    let info = null;
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 500));
      try {
        info = await c.api.call('printer.info');
        if (i > 1 && info.state !== 'startup') break;
      } catch (e) { info = null; }
    }
    if (info && info.state === 'ready') {
      this.status(t('cfg_ready'), 'ok');
      this.renderProblems();
      return true;
    }
    const msg = info ? info.state_message : t('cfg_no_answer');
    this.status(t('cfg_srv_err'), 'bad');
    this.renderProblems('<div class="cfg-srv"><b>' + c.esc(t('cfg_srv_err'))
      + '</b><pre>' + c.esc(msg || '') + '</pre>'
      + (this.lastBackup ? '<button class="b-accent" data-cfg="restore">'
        + c.esc(t('cfg_restore')) + '</button>' : '') + '</div>');
    return false;
  }

  async restore() {
    const c = this.ctx;
    if (this.busy || !this.lastBackup) return;
    this.setBusy(true);
    try {
      await c.api.call('server.files.copy', {
        source: 'config/' + this.lastBackup, dest: 'config/' + this.path });
      const r = await fetch('/server/files/config/' + this.lastBackup,
                            { cache: 'no-store' });
      this.orig = await r.text();
      this.$('cfg-text').value = this.orig;
      this.update();
      c.log(t('cfg_restored') + ' ' + this.lastBackup);
      await this.restartCore();
    } catch (e) {
      this.status(t('cfg_save_err') + ': ' + e.message, 'bad');
    }
    this.setBusy(false);
  }
}
