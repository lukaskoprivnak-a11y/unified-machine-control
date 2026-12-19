// Browser test of Studio with the FluidNC backend against the simulated
// stack (scripts/sim-machine-stack.sh fluidnc: FluidNC emulator + bridge,
// not CI): layout at 1280x1024 and 1920x1080, 44 px targets, SK/EN
// texts, homing from the alarm bar, step jog, zeroing, feed and rapid
// overrides, the core-only marking, touch-off with G38.2, a program
// uploaded to the board and run there (preview progress, hold, resume,
// completion), the program check, the feature table, the config.yaml
// editor with a backup, the console and the software stop.
// Usage: node scripts/studio_fluidnc_test.js [url] [screenshot-dir] [PIN]
//        [backup-dir]
// Talks to the EMULATOR only - never run it against a real board.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
'use strict';
const fs = require('fs');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:8083/studio/';
const SHOTS = process.argv[3] || '.';
const ADMIN_PIN = process.argv[4] || '1234';
const BACKUPS = process.argv[5]
  || '/tmp/unimo-fluidnc-sim/config/fluidnc_backups';
const SIZES = [[1280, 1024], [1920, 1080]];
const DEMO = 'fluidnc_demo.nc';

// Two plates 60 x 40 mm with a hole each, lead-ins, M3/M5 per contour
function demoProgram() {
  const L = ['(FluidNC demo)', 'G90 G21', 'F3000'];
  for (let i = 0; i < 2; i++) {
    const x = 40 + i * 100;
    const y = 40;
    L.push('G0 X' + (x + 35) + ' Y' + (y + 20), 'M3',
           'G1 X' + (x + 40), 'G3 X' + (x + 40) + ' Y' + (y + 20)
           + ' I-10 J0', 'M5');
    L.push('G0 X' + (x - 5) + ' Y' + (y - 5), 'M3', 'G1 X' + x + ' Y' + y,
           'G1 X' + (x + 60), 'G1 Y' + (y + 40), 'G1 X' + x, 'G1 Y' + y,
           'M5');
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

async function layoutChecks(p, ok, tag, view) {
  const r = await p.evaluate((viewId) => {
    const out = { overflow: [], small: [], missing: [] };
    const W = innerWidth;
    const H = innerHeight;
    if (document.documentElement.scrollWidth > W) out.overflow.push('doc-w');
    document.querySelectorAll('button, input, select').forEach((el) => {
      if (el.closest('[hidden]') || !el.offsetParent) return;
      // Rows of scrolled lists may lie below the visible part
      const sc = el.closest('.scroll, .list, .settings-body, .ft-table');
      const b = el.getBoundingClientRect();
      if (b.width < 43.5 || b.height < 43.5) {
        out.small.push((el.id || el.textContent.trim()) + ' '
          + Math.round(b.width) + 'x' + Math.round(b.height));
      }
      if (!sc && (b.right > W + 1 || b.bottom > H + 1)) {
        out.overflow.push(el.id || el.textContent.trim());
      }
    });
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      if (!el.closest('[hidden]') && !el.textContent.trim()) {
        out.missing.push(el.dataset.i18n);
      }
    });
    const view = document.getElementById(viewId);
    const text = (view ? view.innerText : '')
      + document.getElementById('tabs').innerText
      + document.querySelector('header').innerText;
    const raw = text.match(/\b(fnc|ft|cfg|set|mat|core)_[a-z_]+\b/g);
    if (raw) out.missing.push(...raw);
    return out;
  }, view);
  console.log(tag, JSON.stringify(r));
  ok[tag + '_no_overflow'] = r.overflow.length === 0;
  ok[tag + '_targets_44'] = r.small.length === 0;
  ok[tag + '_texts'] = r.missing.length === 0;
}

async function waitFor(p, fn, arg, timeout) {
  try {
    await p.waitForFunction(fn, arg, { timeout: timeout || 15000 });
    return true;
  } catch (e) {
    return false;
  }
}

const st = (p, expr) => p.evaluate(expr);

async function confirm(p) {
  await p.click('.modal [data-a="1"]');
}

(async () => {
  const browser = await chromium.launch();
  const ok = {};
  const errors = [];
  for (const [w, h] of SIZES) {
    const tag = w + 'x' + h;
    const p = await browser.newPage({ viewport: { width: w, height: h } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(BASE);
    await p.waitForFunction(() => window.studio.api.connected
      && window.studio.api.status.machine
      && window.studio.api.status.webhooks.state === 'ready', null,
    { timeout: 30000 });
    await p.waitForFunction(() => window.studio.access.installed !== null);
    await p.evaluate((pin) => {
      const a = window.studio.access;
      return a.installed && a.role() !== 'admin' ? a.login(pin) : null;
    }, ADMIN_PIN);
    await p.evaluate(() => window.studio.settings.set('lang', 'sk'));
    ok[tag + '_header'] = (await p.textContent('#hdr-conn'))
      .includes('FluidNC');
    ok[tag + '_backend'] = await st(p, () =>
      window.studio.api.status.machine.backend === 'fluidnc');
    await p.click('#tabs [data-tab="run"]');
    if (w === 1280) {
      // Not homed after the start (must_home): home from the alarm bar
      const needs = await waitFor(p, () =>
        window.studio.api.status.cnc_safety.state === 'needs_homing',
      null, 5000);
      if (needs) {
        ok.alarm_bar = await p.isVisible('#btn-alarm-home');
        await p.screenshot({ path: SHOTS + '/studio-fnc-alarm.png' });
        await p.click('#btn-alarm-home');
      } else {
        await p.click('#btn-home');
      }
      ok.homed = await waitFor(p, () => {
        const s = window.studio.api.status;
        return s.toolhead.homed_axes === 'xyz'
          && s.cnc_motion.state === 'idle';
      }, null, 60000);
      ok.alarm_bar_gone = await waitFor(p, () =>
        document.getElementById('alarm').hidden);
      // Step jog Y+ 10 mm ($J=)
      const y0 = await st(p, () =>
        window.studio.api.status.motion_report.live_position[1]);
      await p.click('[data-step="10"]');
      await p.click('[data-jog="Y"][data-dir="1"]');
      ok.jog_step = await waitFor(p, (y) => {
        const s = window.studio.api.status;
        return Math.abs(s.motion_report.live_position[1] - y - 10) < 0.01
          && s.cnc_motion.state === 'idle';
      }, y0, 20000);
      // Zero X and all axes (G10 L20 P0)
      await p.click('[data-zero="X"]');
      ok.zero_x = await waitFor(p, () => document.querySelector(
        '[data-w="X"]').textContent === '0.000');
      // Feed override + 10 % and rapid 50 % (realtime bytes)
      await p.click('#feed-up');
      ok.feed_override = await waitFor(p, () =>
        window.studio.api.status.cnc_motion.feed_override === 110);
      await p.click('#feed-down');
      await p.click('[data-rapid="50"]');
      ok.rapid_override = await waitFor(p, () =>
        window.studio.api.status.cnc_motion.rapid_override === 50);
      await p.click('[data-rapid="100"]');
      ok.overrides_back = await waitFor(p, () => {
        const m = window.studio.api.status.cnc_motion;
        return m.feed_override === 100 && m.rapid_override === 100;
      });
    }
    // THC / Arc OK belong to the Unimo core: one clearly marked tile
    ok[tag + '_core_only_tile'] = await p.isVisible('#tool-tiles .core-only');
    await layoutChecks(p, ok, tag + '_run', 'view-run');
    await p.screenshot({ path: SHOTS + '/studio-fnc-run-' + tag + '.png' });
    if (w === 1280) {
      // Touch-off on the emulated sheet (Z -60): G38.2, Z0 on the sheet
      await p.evaluate(() => window.studio.api.gcode('G90\nG0 X100 Y100'));
      await p.click('#tabs [data-tab="probe"]');
      await p.waitForSelector('[data-cycle="touch"]:not([disabled])',
                              { timeout: 10000 });
      const n0 = await st(p, () =>
        window.studio.api.status.cnc_probe.probe_count || 0);
      await p.click('[data-cycle="touch"]');
      ok.touch_off = await waitFor(p, (n) => {
        const pr = window.studio.api.status.cnc_probe;
        return pr.probe_count === n + 1 && pr.last_result
          && pr.last_result.success && !window.studio.probe.busy;
      }, n0, 60000);
      ok.touch_result_tile = await waitFor(p, () =>
        !!document.querySelector('#probe-result .v.ok'));
      await layoutChecks(p, ok, tag + '_probe', 'view-probe');
      await p.screenshot({ path: SHOTS + '/studio-fnc-probe.png' });
      // Program: uploaded to the board and run there; preview follows
      await p.evaluate(() => window.studio.api.gcode(
        'G90\nG0 Z20\nG0 X0 Y0\nG10 L20 P0 X0 Y0'));
      await upload(BASE, DEMO, demoProgram());
      await p.click('#tabs [data-tab="files"]');
      await p.click('[data-file="' + DEMO + '"]');
      await p.click('#file-check-btn');
      ok.files_check = await waitFor(p, () =>
        !!document.querySelector('.check-state.ok'), null, 15000);
      await layoutChecks(p, ok, tag + '_files', 'view-files');
      await p.screenshot({ path: SHOTS + '/studio-fnc-files.png' });
      await p.click('#file-load');
      await waitFor(p, () =>
        window.studio.api.status.cnc_motion.state === 'idle', null, 30000);
      await p.waitForFunction((f) => window.studio.ui.prog &&
        window.studio.ui.progFile === f, DEMO, { timeout: 10000 });
      await p.click('#btn-start');
      ok.job_running = await waitFor(p, () =>
        window.studio.api.status.print_stats.state === 'printing', null,
      30000);
      ok.preview_progress = await waitFor(p, () =>
        window.studio.api.status.virtual_sdcard.file_position > 0
        && parseInt(document.getElementById('pg-pct').textContent) > 5
        && document.getElementById('gl-cur').textContent.length > 3,
      null, 60000);
      console.log('job:', await p.textContent('#pg-label'), '|',
                  await p.textContent('#pg-pct'), '|',
                  await p.textContent('#gl-cur'));
      await p.screenshot({ path: SHOTS + '/studio-fnc-running.png' });
      await p.click('#btn-pause');
      ok.hold = await waitFor(p, () =>
        window.studio.api.status.print_stats.state === 'paused'
        && window.studio.api.status.cnc_motion.state === 'held', null,
      15000);
      const pos = () => st(p, () => window.studio.api.status
        .motion_report.live_position.slice(0, 2).join('/'));
      const held0 = await pos();
      await p.waitForTimeout(1200);
      ok.hold_stands = held0 === await pos();
      await p.click('#btn-start');
      ok.resume = await waitFor(p, () =>
        window.studio.api.status.print_stats.state === 'printing'
        && window.studio.api.status.cnc_motion.state === 'run', null,
      15000);
      ok.job_complete = await waitFor(p, () =>
        window.studio.api.status.print_stats.state === 'complete', null,
      180000);
      ok.pierces = await st(p, () =>
        window.studio.api.status['cnc_tool torch'].pierce_count === 4);
      ok.complete_100 = await waitFor(p, () => document.getElementById(
        'pg-pct').textContent === '100 %');
      // Console: $I answers with the FluidNC version
      await p.click('#tabs [data-tab="console"]');
      await p.fill('#console-input', '$I');
      await p.press('#console-input', 'Enter');
      ok.console_version = await waitFor(p, () => document.getElementById(
        'console').textContent.includes('FluidNC'), null, 10000);
      await layoutChecks(p, ok, tag + '_console', 'view-console');
    }
    // Settings -> machine: backend info and the feature table
    await p.click('#tabs [data-tab="settings"]');
    await p.click('[data-sec="machine"]');
    ok[tag + '_feature_table'] = await p.isVisible('.ft-table')
      && (await p.$$('.ft-table .ft-row')).length >= 10;
    await layoutChecks(p, ok, tag + '_machine', 'view-settings');
    await p.screenshot({ path: SHOTS + '/studio-fnc-machine-' + tag
                        + '.png' });
    if (w === 1280) {
      // config.yaml editor (admin): edit, save with a confirmation,
      // backup of the previous file
      const before = fs.existsSync(BACKUPS) ? fs.readdirSync(BACKUPS) : [];
      await p.click('[data-sec="config"]');
      await p.click('[data-act="cfg-open-fluidnc"]');
      await p.waitForFunction(() => document.getElementById('cfg-text')
        .value.includes('axes:'), null, { timeout: 15000 });
      ok.cfg_restart_hidden = !(await p.isVisible('#cfg-save-restart'));
      await p.screenshot({ path: SHOTS + '/studio-fnc-config.png' });
      const orig = await p.inputValue('#cfg-text');
      await p.fill('#cfg-text', orig.replace(/\s*$/, '')
        + '\n# studio fluidnc test\n');
      await p.click('#cfg-save');
      await confirm(p);
      ok.cfg_backup = await waitFor(p, () => true, null, 100)
        && await (async () => {
          for (let i = 0; i < 50; i++) {
            const now = fs.existsSync(BACKUPS) ? fs.readdirSync(BACKUPS)
              : [];
            if (now.length > before.length) return true;
            await p.waitForTimeout(200);
          }
          return false;
        })();
      const back = await p.evaluate(() => window.studio.api.call(
        'printer.fluidnc.config_read'));
      ok.cfg_saved = back.text.includes('# studio fluidnc test');
      // Broken YAML (tab) is refused by the editor check
      await p.fill('#cfg-text', orig + '\n\tbad: 1\n');
      await p.click('#cfg-save');
      ok.cfg_tab_refused = !(await p.isVisible('.modal'));
      // Put the original back
      await p.fill('#cfg-text', orig);
      await p.click('#cfg-save');
      await confirm(p);
      await p.waitForTimeout(800);
      const again = await p.evaluate(() => window.studio.api.call(
        'printer.fluidnc.config_read'));
      ok.cfg_restored = !again.text.includes('# studio fluidnc test');
      await p.click('#cfg-close');
      // English texts
      await p.evaluate(() => window.studio.settings.set('lang', 'en'));
      await p.click('[data-sec="machine"]');
      await p.waitForTimeout(300);
      ok.english = (await p.textContent('#tabs [data-tab="settings"]'))
        === 'Settings' && (await p.textContent('.ft-table'))
        .includes('Unimo');
      await layoutChecks(p, ok, tag + '_machine_en', 'view-settings');
      await p.screenshot({ path: SHOTS + '/studio-fnc-machine-en.png' });
      await p.click('#tabs [data-tab="run"]');
      await layoutChecks(p, ok, tag + '_run_en', 'view-run');
      await p.evaluate(() => window.studio.settings.set('lang', 'sk'));
      // Software stop: FluidNC reset, then homing again
      await p.click('#btn-estop');
      await confirm(p);
      ok.estop_msg = await waitFor(p, () => (window.studio.api.status
        .machine.fluidnc || {}).state !== 'Run', null, 5000);
      await p.waitForTimeout(1000);
      await p.evaluate(() => window.studio.api.gcode('G28'));
      ok.homed_after_estop = await waitFor(p, () =>
        window.studio.api.status.toolhead.homed_axes === 'xyz'
        && window.studio.api.status.cnc_motion.state === 'idle', null,
      60000);
    }
    await p.close();
  }
  await browser.close();
  ok.no_page_errors = errors.length === 0;
  if (errors.length) console.log('page errors', errors);
  const failed = Object.entries(ok).filter(([, v]) => !v);
  console.log(failed.length ? 'FAILED: ' + failed.map(([k]) => k).join(', ')
    : 'OK ' + Object.keys(ok).length + ' checks');
  process.exit(failed.length ? 1 : 0);
})();
