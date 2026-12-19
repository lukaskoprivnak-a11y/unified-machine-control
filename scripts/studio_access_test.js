// Browser test of the roles in the web interface against a simulated
// stack whose API server has the studio_access component (not CI):
// operator view, PIN login with the keypad, admin view, users added and
// removed in the settings, the server refusing an operator change, the
// E-STOP open without login, automatic admin logout, SK/EN texts,
// layout at 1280x1024 and 1920x1080 with 44 px targets.
// Usage:
//   SIM_API_DIR=<moonraker with the component> SIM_ADMIN_TIMEOUT=31 \
//       scripts/sim-machine-stack.sh mill start
//   node scripts/studio_access_test.js [url] [screenshot-dir] [admin PIN]
// Presses the E-STOP of the SIMULATED machine - never run it against a
// real machine.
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
const UI_USER = 'ui_test';
const UI_PIN = '4321';

async function layoutChecks(p, ok, tag) {
  const r = await p.evaluate(() => {
    const out = { overflow: [], small: [], missing: [] };
    const W = innerWidth;
    if (document.documentElement.scrollWidth > W) out.overflow.push('doc-w');
    document.querySelectorAll('button, input').forEach((el) => {
      if (el.closest('[hidden]') || !el.offsetParent) return;
      const b = el.getBoundingClientRect();
      if (b.width < 43.5 || b.height < 43.5) {
        out.small.push((el.id || el.textContent.trim()) + ' '
          + Math.round(b.width) + 'x' + Math.round(b.height));
      }
      if (b.right > W + 1) out.overflow.push(el.id || el.textContent.trim());
    });
    const text = document.getElementById('view-settings').innerText
      + document.getElementById('hdr-role').innerText;
    const raw = text.match(/\b(acc|sa|role|pin)_[a-z_]+\b/g);
    if (raw) out.missing.push(...raw);
    return out;
  });
  console.log(tag, JSON.stringify(r));
  ok[tag + '_no_overflow'] = r.overflow.length === 0;
  ok[tag + '_targets_44'] = r.small.length === 0;
  ok[tag + '_texts'] = r.missing.length === 0;
}

async function waitFor(p, fn, arg, timeout) {
  try {
    await p.waitForFunction(fn, arg, { timeout: timeout || 10000 });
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

async function login(p, pin) {
  await p.click('#hdr-role');
  await keypad(p, pin);
  return waitFor(p, () => window.studio.access.loggedIn());
}

async function logout(p) {
  await p.evaluate(() => window.studio.access.logout());
  return waitFor(p, () => !window.studio.access.loggedIn());
}

async function openAccess(p) {
  await p.click('#tabs [data-tab="settings"]');
  await p.click('[data-sec="access"]');
  await p.waitForTimeout(400);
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
      && window.studio.access.installed !== null
      && window.studio.api.status.webhooks
      && window.studio.api.status.webhooks.state === 'ready', null,
    { timeout: 30000 });
    await p.evaluate(() => window.studio.settings.set('lang', 'sk'));
    ok[tag + '_installed'] = await p.evaluate(() =>
      window.studio.access.installed === true
      && !window.studio.access.setupMode());
    // Operator: no settings sections, no tool table, chip offers login
    await logout(p);
    await openAccess(p);
    ok[tag + '_operator'] = await p.evaluate(() =>
      window.studio.access.role() === 'operator');
    ok[tag + '_op_chip'] = (await p.textContent('#hdr-role'))
      .includes('Prihlásiť');
    ok[tag + '_op_sections'] = await p.evaluate(() =>
      [...document.querySelectorAll('[data-sec]')].map((b) => b.dataset.sec)
        .join() === 'general,access,about');
    // The tool table is read-only for the operator
    await p.click('#tabs [data-tab="tools"]');
    await p.waitForTimeout(300);
    ok[tag + '_op_tools_readonly'] = await p.evaluate(() =>
      document.getElementById('tl-add').disabled);
    await openAccess(p);
    ok[tag + '_op_no_users'] = !(await p.isVisible('#acc-users'));
    await layoutChecks(p, ok, tag + '_operator');
    await p.screenshot({ path: SHOTS + '/studio-access-operator-' + tag
                        + '.png' });
    // Admin via the keypad
    ok[tag + '_admin_login'] = await login(p, ADMIN_PIN);
    ok[tag + '_admin'] = await waitFor(p, () =>
      window.studio.access.role() === 'admin'
      && !!document.querySelector('[data-sec="config"]'));
    await openAccess(p);
    ok[tag + '_users_list'] = await waitFor(p, () =>
      document.querySelectorAll('#acc-users .set-row').length >= 1
      && document.querySelectorAll('#acc-audit .acc-ev').length >= 1);
    await p.click('#tabs [data-tab="tools"]');
    await p.waitForTimeout(300);
    ok[tag + '_tools_editable'] = await p.evaluate(() =>
      !document.getElementById('tl-add').disabled);
    await openAccess(p);
    await layoutChecks(p, ok, tag + '_admin');
    await p.screenshot({ path: SHOTS + '/studio-access-admin-' + tag
                        + '.png' });
    if (w === 1280) {
      // New operator from the settings
      await p.fill('#acc-name', UI_USER);
      await p.click('[data-act="acc-role"][data-role="operator"]');
      await p.click('[data-act="acc-add"]');
      await keypad(p, UI_PIN);
      ok.user_added = await waitFor(p, (n) => [...document.querySelectorAll(
        '#acc-users b')].some((b) => b.textContent === n), UI_USER);
      // The operator logs in; the server refuses a tool table change
      await logout(p);
      ok.ui_user_login = await login(p, UI_PIN);
      ok.ui_user_operator = await p.evaluate((n) =>
        window.studio.access.role() === 'operator'
        && window.studio.access.user() === n, UI_USER);
      ok.server_refuses = await p.evaluate(() =>
        window.studio.api.call('printer.gcode.script',
          { script: 'CNC_TOOL_SET T=98 LENGTH=1' })
          .then(() => false, (e) => /administrator/.test(e.message)));
      // E-STOP and restart without any login
      await logout(p);
      await p.click('#btn-estop');
      await p.click('.modal [data-a="1"]');
      ok.estop_open = await waitFor(p, () =>
        window.studio.api.status.webhooks.state === 'shutdown');
      ok.restart_open = await p.evaluate(() =>
        window.studio.api.call('printer.firmware_restart')
          .then(() => true, () => false));
      ok.ready_again = await waitFor(p, () =>
        window.studio.api.status.webhooks.state === 'ready', null, 30000);
      // The admin removes the user again
      await login(p, ADMIN_PIN);
      await openAccess(p);
      await p.click('[data-act="acc-del"][data-name="' + UI_USER + '"]');
      await p.click('.modal [data-a="1"]');
      ok.user_deleted = await waitFor(p, (n) => ![...document
        .querySelectorAll('#acc-users b')].some((b) => b.textContent === n),
      UI_USER);
      // English texts
      await p.evaluate(() => window.studio.settings.set('lang', 'en'));
      await p.waitForTimeout(300);
      await openAccess(p);
      ok.english = (await p.textContent('#settings-rows'))
        .includes('Change log');
      await layoutChecks(p, ok, tag + '_admin_en');
      await p.evaluate(() => window.studio.settings.set('lang', 'sk'));
      // Automatic logout after inactivity (only with a short timeout)
      const limit = await p.evaluate(() =>
        window.studio.access.state.admin_timeout);
      if (limit <= 60) {
        ok.auto_logout = await waitFor(p, () =>
          !window.studio.access.loggedIn()
          && window.studio.access.role() === 'operator', null,
        limit * 1000 + 15000);
        ok.auto_logout_toast = await p.evaluate(() => [...document
          .querySelectorAll('.toast')].some((x) =>
          x.textContent.includes('nečinnosti')));
      } else {
        console.log('admin_timeout', limit, 's: auto logout not tested');
      }
    }
    await logout(p);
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
