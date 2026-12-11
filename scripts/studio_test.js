// Browser test of the web interface (studio/app) against the simulated
// machine (not CI). Checks layout at 1280x1024 and 1920x1080, touch target
// sizes, translations, keypad + G10 L20, jog and the cycle buttons.
//
// Needs Playwright with Chromium and the sim stack with the interface at
// http://<host>/studio/ (scripts/install-studio.sh).
// Usage: node scripts/studio_test.js [url] [screenshot-dir]
// Moves the SIMULATED machine only - never run against a real machine.
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
'use strict';
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost/studio/';
const SHOTS = process.argv[3] || '.';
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

async function upload(base, name, text) {
  const fd = new FormData();
  fd.append('file', new Blob([text]), name);
  const r = await fetch(new URL('/server/files/upload', base), {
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
      if (b.right > W + 1 || b.bottom > H + 1) {
        out.overflow.push(el.id || el.textContent.trim());
      }
    });
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      if (!el.textContent.trim()) out.missing.push(el.dataset.i18n);
    });
    // Untranslated keys show up as the raw key (e.g. "set_machine")
    // User content (file names, G-code) is not interface text
    let text = document.body.innerText;
    for (const id of ['preview', 'files-list', 'file-info', 'console']) {
      text = text.replace(document.getElementById(id).innerText, '');
    }
    const raw = text.match(/\b[a-z]+_[a-z_]+\b/g);
    const allowed = ['unimo_backups'];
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
    await p.waitForTimeout(1500);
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
      } else {
        ok[tag + '_arm_panel'] = (await p.textContent('#tool-tiles'))
          .includes('45.00°');
      }
    }
    await p.reload();
    await p.waitForFunction(() => window.studio.api.connected &&
      window.studio.api.status.machine, null, { timeout: 15000 });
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
      await p.screenshot({ path: SHOTS + '/studio-keypad.png' });
      await p.click('[data-kp="ok"]');
      await p.waitForTimeout(800);
      ok.g10_x = (await p.textContent('[data-w="X"]')) === '12.500';
      await p.click('[data-zero="X"]');
      await p.waitForTimeout(800);
      ok.zero_x = (await p.textContent('[data-w="X"]')) === '0.000';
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
      await p.click('#btn-start');
      await p.waitForTimeout(1500);
      await p.click('#btn-stop');
      await p.waitForFunction(() => !['printing', 'paused'].includes(
        (window.studio.api.status.print_stats || {}).state), null,
        { timeout: 20000 });
      ok.stopped = true;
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
      await p.evaluate(() => window.studio.api.gcode('G90\nG0 X100 Y100 Z50'));
      await p.click('[data-tab="probe"]');
      await p.click('[data-cycle="plate"]');
      await p.waitForFunction(() => !window.studio.probe.busy &&
        document.querySelector('#probe-result .v.ok'), null,
        { timeout: 20000 });
      await p.waitForTimeout(800);
      const wz = await p.evaluate(() =>
        window.studio.api.status.cnc_probe.last_result.code);
      ok.probe_plate = wz === 'G38.2' && Math.abs(await p.evaluate(() => {
        const gm = window.studio.api.status.gcode_move;
        return gm.gcode_position[2];
      }) - 8) < 0.01;
      await p.click('[data-cycle="xp"]');
      await p.waitForFunction(() => !window.studio.probe.busy, null,
                              { timeout: 20000 });
      await p.waitForTimeout(800);
      ok.probe_edge_xp = Math.abs(await p.evaluate(() =>
        window.studio.api.status.gcode_move.gcode_position[0]) + 6) < 0.01;
      await p.screenshot({ path: SHOTS + '/studio-probe-done.png' });
      // Materials: edit a value, save, use for cutting (SET_CNC_TOOL)
      await p.evaluate(() => window.studio.store.set('materials', null));
      await p.click('[data-tab="materials"]');
      await p.click('[data-mat="1"]');
      await p.click('[data-mf="pierce_delay"]');
      for (const k of ['0', ',', '9']) {
        await p.click('#kp-keys [data-key="' + k + '"]');
      }
      await p.click('[data-kp="ok"]');
      await p.click('#mat-save');
      await p.click('#mat-use');
      await p.waitForFunction(() => {
        const s = window.studio.api.status['cnc_tool torch'] || {};
        return s.material === 'Oceľ 6 mm' && Math.abs(s.pierce_delay - 0.9)
          < 1e-6 && s.pierce_height === 4;
      }, null, { timeout: 10000 });
      ok.material_use = true;
      ok.material_header = (await p.textContent('#hdr-material'))
        === 'Oceľ 6 mm';
      ok.material_saved = await p.evaluate(() =>
        window.studio.store.get('materials')[1].pierce_delay === 0.9);
      await p.screenshot({ path: SHOTS + '/studio-materials.png' });
      // Access: set PIN, panel becomes operator, unlock again, remove PIN
      await p.click('[data-tab="settings"]');
      await p.click('[data-sec="access"]');
      await p.click('[data-act="pin-set"]');
      for (const k of ['1', '2', '3', '4']) {
        await p.click('#kp-keys [data-key="' + k + '"]');
      }
      await p.click('[data-kp="ok"]');
      await p.waitForTimeout(500);
      await p.click('[data-act="lock"]');
      await p.waitForTimeout(300);
      ok.access_operator = await p.evaluate(() =>
        window.studio.access.role() === 'operator') &&
        !(await p.isVisible('[data-sec="machine"]'));
      await p.screenshot({ path: SHOTS + '/studio-access-locked.png' });
      await p.click('[data-act="unlock"]');
      for (const k of ['1', '2', '3', '4']) {
        await p.click('#kp-keys [data-key="' + k + '"]');
      }
      await p.click('[data-kp="ok"]');
      await p.waitForTimeout(300);
      ok.access_unlock = await p.evaluate(() =>
        window.studio.access.role() === 'admin');
      await p.click('[data-act="pin-remove"]');
      await p.waitForTimeout(300);
      ok.access_no_pin = await p.evaluate(() =>
        !window.studio.access.hasPin());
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
  ok.no_page_errors = errs.length === 0;
  if (errs.length) console.log('page errors:', errs);
  console.log(JSON.stringify(ok, null, 1));
  await b.close();
  process.exit(Object.values(ok).every((v) => v) ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(2); });
