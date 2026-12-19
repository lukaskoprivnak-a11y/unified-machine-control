// Browser test of the mill panels of the web interface against the
// simulated mill (scripts/sim-machine-stack.sh mill, not CI): layout at
// 1280x1024 and 1920x1080, 44 px targets, SK/EN texts, spindle M3/M4/M5
// with the keypad, spindle override, coolant toggles, the tool table
// (add, edit, delete), tool change banner with Continue, measuring on
// the tool setter.
// Usage: node scripts/studio_mill_test.js [url] [screenshot-dir] [PIN]
// With role protection on the server (studio_access) the test logs in
// with the admin PIN (default 1234) to edit the tool table.
// Moves the SIMULATED mill and runs its simulated spindle only - never
// run against a real machine.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
'use strict';
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:8082/studio/';
const SHOTS = process.argv[3] || '.';
const ADMIN_PIN = process.argv[4] || '1234';
const SIZES = [[1280, 1024], [1920, 1080]];

async function layoutChecks(p, ok, tag, view) {
  const r = await p.evaluate((viewId) => {
    const out = { overflow: [], small: [], missing: [] };
    const W = innerWidth;
    const H = innerHeight;
    if (document.documentElement.scrollWidth > W) out.overflow.push('doc-w');
    document.querySelectorAll('button, input').forEach((el) => {
      if (el.closest('[hidden]') || !el.offsetParent) return;
      const b = el.getBoundingClientRect();
      if (b.width < 43.5 || b.height < 43.5) {
        out.small.push((el.id || el.textContent.trim()) + ' '
          + Math.round(b.width) + 'x' + Math.round(b.height));
      }
      if (b.right > W + 1 || b.bottom > H + 1) {
        out.overflow.push(el.id || el.textContent.trim());
      }
    });
    // The spindle panel must fit without scrolling
    const panel = document.getElementById('tool-tiles').parentElement;
    if (viewId === 'view-run' && panel.scrollHeight > panel.clientHeight + 1) {
      out.overflow.push('tool-panel ' + panel.scrollHeight + '>'
                        + panel.clientHeight);
    }
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      if (!el.closest('[hidden]') && !el.textContent.trim()) {
        out.missing.push(el.dataset.i18n);
      }
    });
    const text = document.getElementById(viewId).innerText
      + document.getElementById('tabs').innerText
      + document.getElementById('tc-banner').innerText;
    const raw = text.match(/\b(ml|tab|tool)_[a-z_]+\b/g);
    if (raw) out.missing.push(...raw);
    return out;
  }, view);
  console.log(tag, JSON.stringify(r));
  ok[tag + '_no_overflow'] = r.overflow.length === 0;
  ok[tag + '_targets_44'] = r.small.length === 0;
  ok[tag + '_texts'] = r.missing.length === 0;
}

async function waitStatus(p, fn, arg, timeout) {
  try {
    await p.waitForFunction(fn, arg, { timeout: timeout || 15000 });
    return true;
  } catch (e) {
    return false;
  }
}

async function keypad(p, digits) {
  for (const k of digits) {
    await p.click('#kp-keys [data-key="' + k + '"]');
  }
  await p.click('[data-kp="ok"]');
}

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
      return a.role() === 'admin' ? null : a.login(pin);
    }, ADMIN_PIN);
    await p.evaluate(() => window.studio.settings.set('lang', 'sk'));
    const g = (s) => p.evaluate((x) => window.studio.api.gcode(x), s);
    await g('M5\nM9\nCNC_SPINDLE_OVERRIDE S=100\nSIM_SHEET OFF=1\nG28');
    await p.click('#tabs [data-tab="run"]');
    ok[tag + '_tools_tab'] = await p.isVisible('#tabs [data-tab="tools"]');
    ok[tag + '_no_print_tab'] = !(await p.isVisible(
      '#tabs [data-tab="print"]'));
    if (w === 1280) {
      // M3 via the keypad (rpm)
      await p.click('[data-sp="M3"]');
      await keypad(p, ['1', '5', '0', '0', '0']);
      ok.m3_keypad = await waitStatus(p, () => {
        const s = window.studio.api.status.cnc_spindle;
        return s.direction === 'cw' && s.phase === 'at_speed'
          && s.rpm_command === 15000;
      }, null, 20000);
      ok.m3_highlighted = await p.evaluate(() => document.querySelector(
        '[data-sp="M3"]').getAttribute('aria-pressed') === 'true');
      await p.click('[data-spovr="10"]');
      ok.spindle_override = await waitStatus(p, () => window.studio.api
        .status.cnc_spindle.override === 110);
      await p.click('[data-spovr="-10"]');
      await p.click('[data-cool="flood"]');
      ok.flood_on = await waitStatus(p, () =>
        window.studio.api.status.cnc_coolant.flood === true);
      await p.click('[data-cool="mist"]');
      ok.mist_on = await waitStatus(p, () =>
        window.studio.api.status.cnc_coolant.mist === true);
      // Mist off keeps the flood on (M9 + M8)
      await p.click('[data-cool="mist"]');
      ok.mist_off_flood_kept = await waitStatus(p, () => {
        const c = window.studio.api.status.cnc_coolant;
        return !c.mist && c.flood;
      });
      await p.click('[data-cool="flood"]');
      await p.waitForTimeout(500);
    }
    await layoutChecks(p, ok, tag + '_run', 'view-run');
    await p.screenshot({ path: SHOTS + '/studio-mill-run-' + tag + '.png' });
    if (w === 1280) {
      await p.click('[data-sp="M5"]');
      ok.m5 = await waitStatus(p, () =>
        window.studio.api.status.cnc_spindle.phase === 'off', null, 20000);
    }
    // Tools tab
    await p.click('#tabs [data-tab="tools"]');
    if (w === 1280) {
      // Add a tool, set its diameter, name it, save
      await p.click('#tl-add');
      const n = await p.evaluate(() => window.studio.mill.edit.tool);
      await p.fill('#tl-name', 'Fréza test');
      await p.click('[data-tf="diameter"]');
      await keypad(p, ['4']);
      await p.click('#tl-save');
      ok.tool_saved = await waitStatus(p, (num) => (window.studio.api.status
        .cnc_coords.tools || []).some((x) => x.tool === num
          && x.diameter === 4 && x.name === 'Fréza test'), n);
      // Load it (M6): banner, Continue
      await p.click('#tl-load');
      await confirm(p);
      ok.banner = await waitStatus(p, () =>
        !document.getElementById('tc-banner').hidden
        && window.studio.api.status.cnc_toolchange.waiting, null, 60000);
      ok.banner_names_tool = (await p.textContent('#tc-text'))
        .includes('Fréza test');
      await p.screenshot({ path: SHOTS + '/studio-mill-banner.png' });
      await p.click('#tc-resume');
      ok.tool_loaded = await waitStatus(p, (num) => {
        const tc = window.studio.api.status.cnc_toolchange;
        return tc.current === num && tc.phase === 'idle' && !tc.waiting;
      }, n, 60000);
      ok.banner_gone = await waitStatus(p, () =>
        document.getElementById('tc-banner').hidden);
      // Measure it as the reference on the simulated tool setter
      await g('SIM_SHEET Z=-60');
      await p.click('[data-tl="' + n + '"]');
      await p.click('#tl-reference');
      await confirm(p);
      ok.reference = await waitStatus(p, () => {
        const r = window.studio.api.status.cnc_coords.tool_reference;
        return typeof r === 'number' && Math.abs(r + 60) < 0.05;
      }, null, 60000);
      await g('SIM_SHEET OFF=1');
      await p.waitForTimeout(500);
    }
    await layoutChecks(p, ok, tag + '_tools', 'view-tools');
    await p.screenshot({ path: SHOTS + '/studio-mill-tools-' + tag
                        + '.png' });
    if (w === 1280) {
      // English texts
      await p.evaluate(() => window.studio.settings.set('lang', 'en'));
      await p.waitForTimeout(300);
      ok.english = (await p.textContent('#tabs [data-tab="tools"]'))
        === 'Tools';
      await layoutChecks(p, ok, tag + '_tools_en', 'view-tools');
      await p.click('#tabs [data-tab="run"]');
      await layoutChecks(p, ok, tag + '_run_en', 'view-run');
      // Delete the test tool again
      await p.evaluate(() => window.studio.settings.set('lang', 'sk'));
      await p.click('#tabs [data-tab="tools"]');
      const n = await p.evaluate(() => window.studio.mill.sel);
      await p.click('#tl-delete');
      await confirm(p);
      ok.tool_deleted = await waitStatus(p, (num) => !(window.studio.api
        .status.cnc_coords.tools || []).some((x) => x.tool === num), n);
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
