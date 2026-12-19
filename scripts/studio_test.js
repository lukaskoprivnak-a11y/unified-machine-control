// Browser test of the web interface (studio/app) against the simulated
// machine (not CI). Checks layout at 1280x1024 and 1920x1080, touch target
// sizes, translations, keypad + G10 L20, jog and the cycle buttons.
//
// Needs Playwright with Chromium and the sim stack with the interface at
// http://<host>/studio/ (scripts/install-studio.sh).
// Usage: node scripts/studio_test.js [url] [screenshot-dir] [PIN]
// With role protection on the server (studio_access) the test logs in
// with the admin PIN (default 1234).
// Moves the SIMULATED machine only - never run against a real machine.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
'use strict';
const { chromium, devices } = require('playwright');
const BASE = process.argv[2] || 'http://localhost/studio/';
const SHOTS = process.argv[3] || '.';
const ADMIN_PIN = process.argv[4] || '1234';
const SIZES = [[1280, 1024], [1920, 1080]];
const DEMO = 'studio_demo_nest.nc';

// Plasma nest: 3 x 2 plates 120 x 80 mm, each with a 30 mm hole
// (hole first, then the outline), lead-ins, M3/M5 per contour.
function demoProgram() {
  const L = ['(Studio preview demo nest)', 'G90 G21', 'F3000'];
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 3; i++) {
      const x = 40 + i * 160;
      const y = 40 + j * 120;
      const cx = x + 60;
      const cy = y + 40;
      L.push('(part ' + (j * 3 + i + 1) + ')');
      L.push('G0 X' + (cx + 5) + ' Y' + cy, 'M3', 'G1 X' + (cx + 15),
             'G3 X' + (cx + 15) + ' Y' + cy + ' I-15 J0', 'M5');
      L.push('G0 X' + (x - 5) + ' Y' + (y - 5), 'M3', 'G1 X' + x + ' Y' + y,
             'G1 X' + (x + 120), 'G1 Y' + (y + 80), 'G1 X' + x,
             'G1 Y' + y, 'M5');
    }
  }
  L.push('G0 X0 Y0', 'M30');
  return L.join('\n') + '\n';
}

// Admin token of the role protection (studio_access), null without it
let TOKEN = null;
function apiUrl(path, base) {
  const u = new URL(path, base);
  if (TOKEN) u.searchParams.set('studio_token', TOKEN);
  return u;
}

async function upload(base, name, text, root) {
  const fd = new FormData();
  if (root) fd.append('root', root);
  fd.append('file', new Blob([text]), name);
  const r = await fetch(apiUrl('/server/files/upload', base), {
    method: 'POST', body: fd });
  if (!r.ok) throw new Error('upload ' + r.status);
}

async function layoutChecks(p, ok, tag, cycle) {
  // Nothing may overflow the window and every control must be >= 44 px
  const r = await p.evaluate(() => {
    const out = { overflow: [], small: [], missing: [] };
    const W = innerWidth;
    const H = innerHeight;
    if (document.documentElement.scrollWidth > W) out.overflow.push('doc-w');
    document.querySelectorAll('button, input').forEach((el) => {
      if (el.closest('[hidden]') || !el.offsetParent) return;
      // Rows of scrolled lists may lie below the visible part
      if (el.closest('.file-list')) return;
      const b = el.getBoundingClientRect();
      if (b.width < 43.5 || b.height < 43.5) {
        out.small.push((el.id || el.textContent.trim()) + ' ' +
          Math.round(b.width) + 'x' + Math.round(b.height));
      }
      // Scrolled settings content may continue below the window
      const below = b.bottom > H + 1 && !el.closest('.settings-body');
      if (b.right > W + 1 || below) {
        out.overflow.push(el.id || el.textContent.trim());
      }
    });
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      if (!el.textContent.trim()) out.missing.push(el.dataset.i18n);
    });
    // Untranslated keys show up as the raw key (e.g. "set_machine")
    // User content (file names, G-code) is not interface text
    let text = document.body.innerText;
    for (const id of ['preview', 'files-list', 'file-info', 'console',
                      'cfg-hl', 'cfg-problems', 'cfg-status']) {
      text = text.replace(document.getElementById(id).innerText, '');
    }
    const raw = text.match(/\b[a-z]+_[a-z_]+\b/g);
    const allowed = ['unimo_backups', 'unimo_cfg_backups'];
    if (raw) out.missing.push(...raw.filter((w) => !allowed.includes(w)));
    out.cycleH = document.getElementById('btn-start')
      .getBoundingClientRect().height;
    const pv = document.getElementById('preview').getBoundingClientRect();
    out.preview = Math.round(pv.width) + 'x' + Math.round(pv.height);
    return out;
  });
  console.log(tag, 'preview', r.preview, 'cycle', r.cycleH,
              JSON.stringify({ overflow: r.overflow, small: r.small,
                               missing: r.missing }));
  ok[tag + '_no_overflow'] = r.overflow.length === 0;
  ok[tag + '_targets_44'] = r.small.length === 0;
  ok[tag + '_texts'] = r.missing.length === 0;
  if (cycle) ok[tag + '_cycle_' + cycle] = Math.round(r.cycleH) === cycle;
}

// Sheet map: measure the simulated warped sheet in a 3 x 2 grid from the
// program area, colour map, header chip, limit warning, off from the
// header, keep under a name, new sheet, load again
async function sheetMapTest(p, ok) {
  const g = (script) => p.evaluate((x) => window.studio.api.gcode(x), script);
  const sm = () => p.evaluate(() => window.studio.api.status.cnc_sheet_map);
  await g('SHEET_MAP_CLEAR\nSIM_SHEET OFF=1\nG54\nG10 L2 P1 X0 Y0 Z0'
          + '\nG92.1\nG90\nG0 X100 Y100 Z40\nM400');
  await p.evaluate(() => {
    window.studio.settings.set('sm_nx', 3);
    window.studio.settings.set('sm_ny', 2);
  });
  await p.click('[data-tab="probe"]');
  ok.sm_card = await p.isVisible('[data-cycle="map"]');
  await p.click('#probe-sim-sheet');
  await p.waitForFunction(() => !!(window.studio.api.status.sim_io || {})
    .sheet, null, { timeout: 5000 });
  ok.sm_area_from_prog = (await p.textContent('#sm-area')).includes('X ');
  await p.click('[data-sma="measure"]');
  await p.click('.modal [data-a="1"]');
  await p.waitForSelector('#sm-progress:not([hidden])', { timeout: 10000 });
  ok.sm_progress = true;
  await p.waitForFunction(() => (window.studio.api.status.cnc_sheet_map
    || {}).active && !window.studio.sheetMap.busy, null,
  { timeout: 120000 });
  await p.waitForTimeout(500);
  ok.sm_map_cells = await p.locator('.sm-map svg rect').count() === 6;
  const st = await sm();
  ok.sm_range = st.map.range > 0.1 && st.map.range < 3;
  ok.sm_header_chip = await p.isVisible('#hdr-map');
  await layoutChecks(p, ok, 'sheet_map');
  await p.screenshot({ path: SHOTS + '/studio-sheet-map.png' });
  // Warning above the limit (keypad: 0,5)
  await p.click('[data-smf="limit"]');
  for (const k of ['0', ',', '5']) {
    await p.click('#kp-keys [data-key="' + k + '"]');
  }
  await p.click('[data-kp="ok"]');
  await p.waitForSelector('.sm-warn', { timeout: 5000 });
  ok.sm_warning = (await p.textContent('.sm-warn')).includes('limit');
  await p.screenshot({ path: SHOTS + '/studio-sheet-map-warn.png' });
  await p.click('[data-smf="limit"]');
  await p.click('#kp-keys [data-key="3"]');
  await p.click('[data-kp="ok"]');
  // Off from the header chip, on again
  await p.click('#hdr-map');
  await p.click('.modal [data-a="1"]');
  await p.waitForSelector('#hdr-map', { state: 'hidden', timeout: 5000 });
  ok.sm_off_header = (await sm()).active === false;
  await p.click('[data-sma="on"]');
  await p.waitForSelector('#hdr-map', { timeout: 5000 });
  // Keep it, new sheet, load it again, delete it
  await p.fill('#sm-name', 'studio test');
  await p.click('#sm-save');
  await p.waitForSelector('[data-sma="load"][data-name="studio test"]',
                          { timeout: 5000 });
  await p.click('[data-sma="clear"]');
  await p.click('.modal [data-a="1"]');
  await p.waitForFunction(() => !(window.studio.api.status.cnc_sheet_map
    || {}).map, null, { timeout: 5000 });
  ok.sm_cleared = !(await p.isVisible('#hdr-map'));
  await p.click('[data-sma="load"][data-name="studio test"]');
  await p.waitForFunction(() => (window.studio.api.status.cnc_sheet_map
    || {}).active, null, { timeout: 5000 });
  ok.sm_loaded = (await sm()).map.points.length === 2;
  await p.click('[data-sma="delete"][data-name="studio test"]');
  await p.click('.modal [data-a="1"]');
  await p.waitForSelector('[data-name="studio test"]',
                          { state: 'detached', timeout: 5000 });
  ok.sm_deleted = true;
  await g('SHEET_MAP_CLEAR\nSIM_SHEET OFF=1\nG90\nG0 Z40\nM400');
}

// Configuration editor: highlight, check, backup, save and restart, a
// configuration the core rejects and the one-click restore
async function configEditorTest(p, ok) {
  const orig = await (await fetch(new URL('/server/files/config/printer.cfg',
                                          BASE), { cache: 'no-store' }))
    .text();
  const typeAtEnd = async (text) => {
    await p.evaluate((x) => {
      const ta = document.getElementById('cfg-text');
      ta.value += x;
      ta.dispatchEvent(new Event('input'));
    }, text);
  };
  const cfgList = async () => (await (await fetch(new URL(
    '/server/files/list?root=config', BASE))).json()).result
    .map((f) => f.path);
  const before = await cfgList();
  const waitReady = () => p.waitForFunction(() => window.studio.api
    .connected && (window.studio.api.status.webhooks || {}).state ===
    'ready', null, { timeout: 40000 });
  try {
    await p.click('[data-sec="config"]');
    await p.waitForSelector('[data-act="cfg-open"][data-path="printer.cfg"]');
    await p.click('[data-act="cfg-open"][data-path="printer.cfg"]');
    await p.waitForSelector('#cfg-editor:not([hidden]) .c-sec');
    ok.cfg_open = (await p.inputValue('#cfg-text')) === orig;
    ok.cfg_estop_visible = await p.isVisible('#btn-estop');
    await typeAtEnd('\nthis is not valid\n');
    ok.cfg_error_found = await p.isVisible('.cfg-prob.error') &&
      await p.isVisible('#cfg-hl .c-error');
    await p.screenshot({ path: SHOTS + '/studio-config-error.png' });
    await layoutChecks(p, ok, 'config');
    await p.click('#cfg-save');
    await p.waitForTimeout(300);
    ok.cfg_save_blocked = !(await p.isVisible('.modal'));
    // Valid change: save and restart, the core comes back ready
    await p.fill('#cfg-text', orig + '\n# studio test\n');
    await p.click('#cfg-save-restart');
    await p.click('.modal [data-a="1"]');
    await p.waitForFunction(() => document.getElementById('cfg-status')
      .classList.contains('ok') && !window.studio.cfgEditor.busy, null,
      { timeout: 60000 });
    ok.cfg_saved_ready = (await p.textContent('#cfg-status'))
      .includes('novou');
    const bak = await p.evaluate(() => window.studio.cfgEditor.lastBackup);
    const bakText = await (await fetch(new URL('/server/files/config/' + bak,
                                               BASE))).text();
    ok.cfg_backup = bakText === orig;
    await waitReady();
    // Rejected by the core: error shown, restore brings the backup back
    await typeAtEnd('[unimo_bogus_section]\n');
    await p.click('#cfg-save-restart');
    await p.click('.modal [data-a="1"]');
    await p.waitForSelector('.cfg-srv [data-cfg="restore"]',
                            { timeout: 60000 });
    ok.cfg_core_error = (await p.textContent('.cfg-srv'))
      .includes('unimo_bogus_section');
    await p.screenshot({ path: SHOTS + '/studio-config-rejected.png' });
    await p.click('[data-cfg="restore"]');
    await p.waitForFunction(() => document.getElementById('cfg-status')
      .classList.contains('ok') && !window.studio.cfgEditor.busy, null,
      { timeout: 60000 });
    ok.cfg_restored = (await p.inputValue('#cfg-text'))
      .endsWith('# studio test\n');
    await waitReady();
    await p.click('#cfg-close');
    ok.cfg_closed = await p.isHidden('#cfg-editor');
  } finally {
    // Put the original configuration back and drop the test backups
    await upload(BASE, 'printer.cfg', orig, 'config');
    for (const f of await cfgList()) {
      if (f.startsWith('unimo_cfg_backups/') && !before.includes(f)) {
        await fetch(apiUrl('/server/files/config/' + f, BASE),
                    { method: 'DELETE' });
      }
    }
    await p.evaluate(() => window.studio.api.call('printer.restart'));
    await p.waitForTimeout(2000);
    await waitReady();
  }
}

// Phone: one scrolled page with status, position, preview, cycle
// buttons, E-STOP and jog; the other views behind the menu button
// Admin rights when the server protects the roles (studio_access)
async function admin(p) {
  await p.waitForFunction(() => window.studio.access.installed !== null,
                          null, { timeout: 15000 });
  await p.evaluate((pin) => {
    const a = window.studio.access;
    return a.installed && a.role() !== 'admin' ? a.login(pin) : null;
  }, ADMIN_PIN);
  TOKEN = await p.evaluate(() => window.studio.access.token());
}

async function phoneTest(b, ok, errs) {
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE);
  await p.waitForFunction(() => window.studio.api.connected &&
    window.studio.api.status.machine, null, { timeout: 15000 });
  await admin(p);
  await p.waitForTimeout(1500);
  const check = () => p.evaluate(() => {
    const W = innerWidth;
    const out = { wide: [], small: [] };
    if (document.documentElement.scrollWidth > W) out.wide.push('doc');
    document.querySelectorAll('button, input').forEach((el) => {
      if (el.closest('[hidden]') || !el.offsetParent) return;
      const r = el.getBoundingClientRect();
      if (r.right > W + 1 || r.left < -1) {
        out.wide.push(el.id || el.textContent.trim());
      }
      if (r.width < 43.5 || r.height < 43.5) {
        out.small.push((el.id || el.textContent.trim()) + ' '
          + Math.round(r.width) + 'x' + Math.round(r.height));
      }
    });
    return out;
  });
  const r = await check();
  console.log('phone', JSON.stringify(r));
  ok.phone_fits = r.wide.length === 0;
  ok.phone_targets_44 = r.small.length === 0;
  ok.phone_parts = await p.evaluate(() => {
    const vis = (id) => {
      const el = document.getElementById(id);
      return !!el && !!el.offsetParent;
    };
    return vis('btn-estop') && vis('state-pill') && vis('dro-axes') &&
      vis('preview') && vis('btn-start') && vis('btn-pause') &&
      vis('btn-stop') && !!document.querySelector('[data-jog="X"]')
      .offsetParent && !vis('tabs') && vis('btn-menu');
  });
  // E-STOP is the most prominent control in the header
  ok.phone_estop_big = await p.evaluate(() => {
    const e = document.getElementById('btn-estop').getBoundingClientRect();
    return [...document.querySelectorAll('.topbar button')].every((x) =>
      x.id === 'btn-estop' || x.getBoundingClientRect().width *
      x.getBoundingClientRect().height < e.width * e.height);
  });
  await p.screenshot({ path: SHOTS + '/studio-phone-run.png' });
  // The cycle buttons stay reachable while scrolling to the jog panel
  await p.evaluate(() => { document.getElementById('views').scrollTop = 1e5; });
  await p.waitForTimeout(300);
  ok.phone_cycle_sticky = await p.evaluate(() => {
    const r = document.getElementById('btn-start').getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight;
  });
  await p.screenshot({ path: SHOTS + '/studio-phone-jog.png' });
  await p.click('#btn-menu');
  ok.phone_menu = await p.isVisible('[data-tab="files"]');
  await p.screenshot({ path: SHOTS + '/studio-phone-menu.png' });
  await p.click('[data-tab="settings"]');
  ok.phone_menu_closes = !(await p.isVisible('[data-tab="files"]')) &&
    await p.isVisible('#view-settings');
  const r2 = await check();
  ok.phone_settings_fits = r2.wide.length === 0;
  await p.screenshot({ path: SHOTS + '/studio-phone-settings.png' });
  await ctx.close();
}

async function main() {
  const b = await chromium.launch();
  const ok = {};
  const errs = [];
  for (const [w, h] of SIZES) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(BASE);
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await p.waitForFunction(() => window.studio.api.connected &&
      window.studio.api.status.machine, null, { timeout: 15000 });
    await admin(p);
    await p.waitForTimeout(1500);
    // No virtual sheet or sheet map left over from an earlier run
    await p.evaluate(() => window.studio.api.gcode(
      'SHEET_MAP_CLEAR\nSIM_SHEET OFF=1'));
    const tag = w + 'x' + h;
    await layoutChecks(p, ok, tag, 80);
    await p.screenshot({ path: SHOTS + '/studio-run-' + tag + '.png' });
    await p.click('[data-tab="settings"]');
    await layoutChecks(p, ok, tag + '_settings');
    await p.screenshot({ path: SHOTS + '/studio-settings-' + tag + '.png' });
    for (const tab of ['files', 'probe', 'materials']) {
      await p.click('[data-tab="' + tab + '"]');
      await p.waitForTimeout(400);
      await layoutChecks(p, ok, tag + '_' + tab);
      await p.screenshot({ path: SHOTS + '/studio-' + tab + '-' + tag
                           + '.png' });
    }
    await p.click('[data-tab="run"]');
    // Panels by [machine] type: the sim machine is a plasma table, the
    // printer and arm views are shown with injected status (layout only)
    for (const type of ['printer', 'arm']) {
      await p.evaluate((ty) => {
        const api = window.studio.api;
        if (ty === 'printer') {
          api.objects = api.objects.filter((o) => o !== 'cnc_motion');
          api.merge({ machine: { type: 'printer', cnc_mode: false },
            extruder: { temperature: 212.4, target: 215, can_extrude: true },
            heater_bed: { temperature: 59.8, target: 60 },
            fan: { speed: 0.5 } });
        } else {
          api.merge({ machine: { type: 'arm', cnc_mode: true },
            arm: { joints: [0, 45, -30, 0, 60, 90] } });
        }
      }, type);
      await p.waitForTimeout(300);
      await layoutChecks(p, ok, tag + '_' + type, 80);
      await p.screenshot({ path: SHOTS + '/studio-' + type + '-' + tag
                           + '.png' });
      if (type === 'printer') {
        ok[tag + '_printer_panel'] = (await p.textContent('#tool-tiles'))
          .includes('212 / 215 °C') && await p.isHidden('[data-zero="X"]')
          && await p.isHidden('[data-step="0"]');
        // Printer: own tab, no plasma materials and CNC probing
        ok[tag + '_printer_tabs'] = await p.isVisible('[data-tab="print"]')
          && await p.isHidden('[data-tab="materials"]')
          && await p.isHidden('[data-tab="probe"]');
      } else {
        ok[tag + '_arm_panel'] = (await p.textContent('#tool-tiles'))
          .includes('45.00°');
        ok[tag + '_arm_tabs'] = await p.isHidden('[data-tab="print"]')
          && await p.isHidden('[data-tab="materials"]');
      }
    }
    await p.reload();
    await p.waitForFunction(() => window.studio.api.connected &&
      window.studio.api.status.machine, null, { timeout: 15000 });
    await admin(p);
    await p.waitForTimeout(1000);
    if (w === 1280) {
      // Known start: homed, G54 without offsets
      await p.evaluate(() => window.studio.api.gcode(
        'G28\nG54\nG10 L2 P1 X0 Y0 Z0\nG92.1'));
      await p.waitForTimeout(800);
      // Keypad next to the X field sets X via G10 L20
      await p.click('[data-axis="X"]');
      ok.keypad_open = await p.isVisible('#keypad');
      for (const k of ['1', '2', ',', '5']) {
        await p.click('#kp-keys [data-key="' + k + '"]');
      }
      ok.keypad_display = (await p.textContent('#kp-display')) === 'X = 12,5';
      ok.keypad_default_move = await p.evaluate(() =>
        window.studio.ui.kp.mode === 'move');
      await p.click('[data-kpmode="set"]');
      await p.screenshot({ path: SHOTS + '/studio-keypad.png' });
      await p.click('[data-kp="ok"]');
      await p.waitForTimeout(800);
      ok.g10_x = (await p.textContent('[data-w="X"]')) === '12.500';
      await p.click('[data-zero="X"]');
      await p.waitForTimeout(800);
      ok.zero_x = (await p.textContent('[data-w="X"]')) === '0.000';
      // "Move to": confirmed G0 to the typed work coordinate
      await p.click('[data-axis="X"]');
      for (const k of ['5', '0']) {
        await p.click('#kp-keys [data-key="' + k + '"]');
      }
      await p.click('[data-kp="ok"]');
      await p.click('.modal [data-a="1"]');
      await p.waitForFunction(() => document.querySelector('[data-w="X"]')
        .textContent === '50.000', null, { timeout: 15000 });
      ok.keypad_move = true;
      // Outside the travel: refused with a message, no move
      await p.click('[data-axis="X"]');
      for (const k of ['±', '5', '0', '0']) {
        await p.click('#kp-keys [data-key="' + k + '"]');
      }
      await p.click('[data-kp="ok"]');
      await p.waitForSelector('.toast', { timeout: 3000 });
      ok.keypad_move_limits = !(await p.isVisible('.modal'));
      // Home (sim), then step jog Y+ by 10
      await p.evaluate(() => window.studio.api.gcode('G28'));
      await p.waitForTimeout(800);
      const y0 = Number(await p.textContent('[data-m="Y"]'));
      await p.click('[data-step="10"]');
      await p.click('[data-jog="Y"][data-dir="1"]');
      await p.waitForTimeout(2000);
      const y1 = Number(await p.textContent('[data-m="Y"]'));
      ok.jog_step = Math.abs(y1 - y0 - 10) < 0.01;
      // Preview of a running job: parts, current line, progress, time
      await upload(BASE, DEMO, demoProgram());
      await p.evaluate(() => window.studio.api.gcode(
        'G90\nG0 X0 Y0 Z20\nG10 L20 P0 X0 Y0 Z0'));
      await p.evaluate((f) => { window.studio.ui.file = f; }, DEMO);
      await p.waitForFunction((f) => window.studio.ui.prog &&
        window.studio.ui.progFile === f, DEMO, { timeout: 10000 });
      ok.preview_parsed = await p.evaluate(() =>
        window.studio.ui.prog.parts.length === 12);
      ok.preview_info = (await p.textContent('#pv-info')).includes('12');
      await p.screenshot({ path: SHOTS + '/studio-preview-loaded.png' });
      await p.click('#btn-start');
      await p.waitForFunction(() => document.getElementById('pg-label')
        .textContent.match(/ [3-9] \/ 12/), null, { timeout: 90000 });
      await p.waitForTimeout(1500);
      ok.preview_line = (await p.textContent('#gl-cur')).length > 3;
      ok.preview_pct = parseInt(await p.textContent('#pg-pct')) > 5;
      ok.preview_remaining = /\d:\d\d/.test(
        await p.textContent('#pg-remaining'));
      console.log('job:', await p.textContent('#pg-label'), '|',
                  await p.textContent('#pg-pct'), '|',
                  await p.textContent('#pg-remaining'), '|',
                  await p.textContent('#gl-cur'));
      await p.screenshot({ path: SHOTS + '/studio-preview-running.png' });
      await layoutChecks(p, ok, 'running', 80);
      ok.lock_tabs = await p.isDisabled('[data-tab="files"]') &&
        await p.isDisabled('[data-jog="X"][data-dir="1"]');
      await p.click('#pv-follow');
      await p.waitForTimeout(500);
      await p.screenshot({ path: SHOTS + '/studio-preview-follow.png' });
      await p.click('#pv-top');
      await p.click('#btn-pause');
      await p.waitForFunction(() => document.getElementById(
        'btn-start-text').textContent === 'POKRAČOVAŤ', null,
        { timeout: 10000 });
      ok.pause_resume_label = true;
      // Paused: banner says so and the machine really stands still
      await p.waitForFunction(() => !document.getElementById('pv-msg')
        .hidden && document.getElementById('pv-msg-title').textContent
        === 'Pozastavené', null, { timeout: 10000 });
      ok.pause_banner = true;
      const posXY = async () => (await p.textContent('[data-m="X"]')) +
        '/' + (await p.textContent('[data-m="Y"]'));
      await p.waitForTimeout(1000);
      const held0 = await posXY();
      await p.waitForTimeout(1500);
      ok.pause_stands = held0 === await posXY();
      await p.click('#btn-start');
      await p.waitForFunction(() => (window.studio.api.status
        .print_stats || {}).state === 'printing' && document.getElementById(
        'btn-start-text').textContent !== 'POKRAČOVAŤ', null,
        { timeout: 10000 });
      await p.waitForTimeout(2500);
      ok.resume_moves = held0 !== await posXY();
      await p.click('#btn-stop');
      await p.waitForFunction(() => !['printing', 'paused'].includes(
        (window.studio.api.status.print_stats || {}).state), null,
        { timeout: 20000 });
      ok.stopped = true;
      ok.stopped_no_banner = await p.evaluate(() =>
        document.getElementById('pv-msg').hidden ||
        !document.getElementById('pv-msg').classList.contains('bad'));
      // No Arc OK: waiting is shown, then an error with a hint
      await p.evaluate(() => window.studio.api.gcode('SIM_ARC FAIL=1'));
      await p.click('#btn-start');
      await p.waitForFunction(() => document.getElementById('pv-msg-title')
        .textContent.includes('Arc OK') && !document.getElementById(
        'pv-msg').hidden, null, { timeout: 30000 });
      ok.arc_wait_banner = true;
      await p.waitForFunction(() => document.getElementById('pv-msg')
        .classList.contains('bad') && document.getElementById(
        'pv-msg-hint').textContent.length > 5, null, { timeout: 20000 });
      ok.arc_fail_banner = true;
      console.log('arc fail:', await p.textContent('#pv-msg'));
      await p.screenshot({ path: SHOTS + '/studio-arc-fail.png' });
      await p.evaluate(() => window.studio.api.gcode('SIM_ARC FAIL=0'));
      if (await p.isEnabled('#btn-stop')) await p.click('#btn-stop');
      await p.waitForFunction(() => !['printing', 'paused'].includes(
        (window.studio.api.status.print_stats || {}).state), null,
        { timeout: 20000 });
      await p.click('#pv-msg-close');
      // Work Z0 at the top: the start is refused with an explanation
      await p.evaluate(() => window.studio.api.gcode(
        'G90\nG53 G0 Z278\nG10 L20 P0 Z0'));
      await p.click('#btn-start');
      await p.waitForFunction(() => document.getElementById('pv-msg')
        .classList.contains('bad') && !document.getElementById('pv-msg')
        .hidden, null, { timeout: 20000 });
      console.log('z0 err:', await p.textContent('#pv-msg'));
      ok.z0_error_banner = (await p.textContent('#pv-msg-text'))
        .includes('Z0');
      await p.screenshot({ path: SHOTS + '/studio-z0-error.png' });
      await p.click('#pv-msg-close');
      await p.evaluate(() => window.studio.api.gcode(
        'G90\nG53 G0 Z20\nG10 L20 P0 Z0'));
      // Files: upload, check, load, delete
      await p.click('[data-tab="files"]');
      await p.setInputFiles('#files-input', { name: 'studio_upload.nc',
        mimeType: 'text/plain', buffer: Buffer.from(demoProgram()) });
      await p.waitForSelector('[data-file="studio_upload.nc"].sel',
                              { timeout: 10000 });
      ok.files_upload = true;
      await p.click('#file-check-btn');
      await p.waitForSelector('.check-state.ok', { timeout: 15000 });
      ok.files_check = (await p.textContent('#file-check'))
        .includes('Prepálení');
      await p.screenshot({ path: SHOTS + '/studio-files-check.png' });
      await p.click('#file-delete');
      await p.click('.modal [data-a="1"]');
      await p.waitForSelector('[data-file="studio_upload.nc"]',
                              { state: 'detached', timeout: 10000 });
      ok.files_delete = true;
      await p.click('[data-file="' + DEMO + '"]');
      await p.click('#file-load');
      ok.files_load = await p.isVisible('#view-run') &&
        (await p.textContent('#pv-file')) === DEMO;
      // Probing with the simulated contact (1 s after the start)
      await p.evaluate(() => window.studio.api.gcode(
        'G90\nG0 X100 Y100 Z50\nM400'));
      await p.click('[data-tab="probe"]');
      ok.probe_plasma_only_touch = await p.evaluate(() =>
        !!document.querySelector('[data-cycle="touch"]') &&
        !document.querySelector('[data-cycle="plate"]'));
      // The edge and plate cycles belong to a mill
      await p.evaluate(() => window.studio.api.merge(
        { machine: { type: 'mill', cnc_mode: true } }));
      await p.waitForSelector('[data-cycle="plate"]');
      await p.click('[data-cycle="plate"]');
      await p.waitForFunction(() => !window.studio.probe.busy &&
        document.querySelector('#probe-result .v.ok'), null,
        { timeout: 20000 }).catch(async (e) => {
        console.log('probe:', await p.evaluate(() => JSON.stringify([
          window.studio.access.role(), window.studio.probe.busy,
          window.studio.api.status.print_stats.state,
          window.studio.api.status.cnc_motion,
          document.getElementById('toast') &&
          document.getElementById('toast').textContent])));
        throw e;
      });
      await p.waitForTimeout(800);
      const wz = await p.evaluate(() =>
        window.studio.api.status.cnc_probe.last_result.code);
      const pz = await p.evaluate(() =>
        window.studio.api.status.gcode_move.gcode_position[2]);
      ok.probe_plate = wz === 'G38.2' && Math.abs(pz - 8) < 0.01;
      if (!ok.probe_plate) {
        console.log('probe plate:', wz, pz, await p.evaluate(() =>
          JSON.stringify([window.studio.api.status.cnc_probe,
            document.body.innerText.slice(-600)])));
      }
      await p.click('[data-cycle="xp"]');
      await p.waitForFunction(() => !window.studio.probe.busy, null,
                              { timeout: 20000 });
      await p.waitForTimeout(800);
      ok.probe_edge_xp = Math.abs(await p.evaluate(() =>
        window.studio.api.status.gcode_move.gcode_position[0]) + 6) < 0.01;
      await p.screenshot({ path: SHOTS + '/studio-probe-done.png' });
      await p.evaluate(() => window.studio.api.merge(
        { machine: { type: 'plasma', cnc_mode: true } }));
      await sheetMapTest(p, ok);
      // Materials: edit a value, save, use for cutting (SET_CNC_TOOL)
      // The API server refuses a null value: delete the key
      await p.evaluate(async () => {
        await window.studio.api.call('server.database.delete_item',
          { namespace: 'unimo_studio', key: 'materials' }).catch(() => {});
        await window.studio.store.load();
      });
      await p.click('[data-tab="materials"]');
      await p.click('[data-mat="5"]');
      await p.click('[data-mf="pierce_delay"]');
      for (const k of ['0', ',', '9']) {
        await p.click('#kp-keys [data-key="' + k + '"]');
      }
      await p.click('[data-kp="ok"]');
      await p.click('#mat-save');
      await p.click('#mat-use');
      await p.waitForFunction(() => {
        const s = window.studio.api.status['cnc_tool torch'] || {};
        return s.material === 'S235 6 mm' && Math.abs(s.pierce_delay - 0.9)
          < 1e-6 && s.pierce_height === 3.8;
      }, null, { timeout: 10000 });
      ok.material_use = true;
      ok.material_header = (await p.textContent('#hdr-material'))
        === 'S235 6 mm';
      ok.material_saved = await p.evaluate(() => {
        const m = window.studio.store.get('materials')[5];
        return m.pierce_delay === 0.9 && m.src.pierce_delay === 'user';
      });
      await p.screenshot({ path: SHOTS + '/studio-materials.png' });
      // Access: without the studio_access component the panel says the
      // server is unprotected and keeps full access; with it the test is
      // logged in as admin (the roles themselves are tested by
      // studio_access_test.py / .js)
      await p.click('[data-tab="settings"]');
      await p.click('[data-sec="access"]');
      await p.waitForTimeout(300);
      ok.access_panel = await p.evaluate(() => {
        const a = window.studio.access;
        const warn = !!document.querySelector('#settings-rows .acc-warn');
        return a.role() === 'admin' && (a.installed ? !warn : warn);
      });
      await p.screenshot({ path: SHOTS + '/studio-access-open.png' });
      for (const sec of ['machine', 'plasma', 'network']) {
        await p.click('[data-sec="' + sec + '"]');
        await p.waitForTimeout(sec === 'network' ? 1200 : 300);
        await layoutChecks(p, ok, 'settings_' + sec);
        await p.screenshot({ path: SHOTS + '/studio-settings-' + sec
                             + '.png' });
      }
      ok.settings_machine_values = true;
      // Updates: status of the components (nothing is upgraded here)
      await p.click('[data-sec="updates"]');
      await p.waitForFunction(() => document.querySelectorAll(
        '#settings-rows [data-act="upd-upgrade"]').length >= 2, null,
        { timeout: 15000 });
      ok.updates_list = (await p.textContent('#settings-rows'))
        .includes('moonraker');
      ok.updates_fw_note = (await p.textContent('#settings-rows'))
        .includes('Firmvér dosky');
      await layoutChecks(p, ok, 'settings_updates');
      await p.screenshot({ path: SHOTS + '/studio-settings-updates.png' });
      // Backups: create (config zip + database), then delete it again
      await p.click('[data-sec="backups"]');
      await p.waitForTimeout(500);
      const before = await p.locator('[data-act="bak-delete"]').count();
      await p.click('[data-act="bak-create"]');
      await p.waitForFunction((n) => document.querySelectorAll(
        '[data-act="bak-delete"]').length === n + 1, before,
        { timeout: 20000 });
      ok.backup_created = (await p.textContent('#settings-rows'))
        .includes('s databázou');
      await layoutChecks(p, ok, 'settings_backups');
      await p.screenshot({ path: SHOTS + '/studio-settings-backups.png' });
      await p.locator('[data-act="bak-delete"]').first().click();
      await p.click('.modal [data-a="1"]');
      await p.waitForFunction((n) => document.querySelectorAll(
        '[data-act="bak-delete"]').length === n, before, { timeout: 10000 });
      ok.backup_deleted = true;
      await configEditorTest(p, ok);
      await p.click('[data-tab="run"]');
      // Feed override
      await p.click('#feed-down');
      await p.waitForTimeout(600);
      ok.feed_90 = (await p.textContent('#feed-val')) === '90 %';
      await p.click('#feed-up');
      // English and light theme
      await p.click('[data-tab="settings"]');
      await p.click('[data-sec="general"]');
      await p.click('[data-set="lang"][data-v="en"]');
      await p.click('[data-set="theme"][data-v="light"]');
      ok.english = (await p.textContent('[data-tab="run"]')) === 'Operation';
      await p.click('[data-sec="about"]');
      const about = await p.textContent('#settings-rows');
      ok.about = about.includes('GNU General Public License v3') &&
        about.includes('Klipper') && about.includes('Moonraker') &&
        about.includes('Mainsail');
      await p.screenshot({ path: SHOTS + '/studio-about-light.png' });
      await p.click('[data-tab="run"]');
      await p.screenshot({ path: SHOTS + '/studio-run-light-en.png' });
      // Leave the sim machine as other tests expect it
      await p.evaluate(() => window.studio.api.gcode(
        'G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nSET_CNC_TOOL TOOL=torch '
        + 'PIERCE_DELAY=0.5 PIERCE_HEIGHT=3.8 CUT_HEIGHT=1.5 MATERIAL=""'));
      // Compact size still keeps 44 px targets
      await p.evaluate(() => window.studio.settings.set('size', 'compact'));
      await layoutChecks(p, ok, 'compact', 64);
      await p.screenshot({ path: SHOTS + '/studio-compact.png' });
      await p.evaluate(() => localStorage.clear());
    }
    await p.close();
  }
  await phoneTest(b, ok, errs);
  ok.no_page_errors = errs.length === 0;
  if (errs.length) console.log('page errors:', errs);
  console.log(JSON.stringify(ok, null, 1));
  await b.close();
  process.exit(Object.values(ok).every((v) => v) ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(2); });
