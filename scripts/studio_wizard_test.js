// Browser test of the setup wizard of Studio against the simulated
// FluidNC stack (scripts/sim-machine-stack.sh fluidnc: emulator + bridge,
// not CI): layout at 1280x1024 and 1920x1080, 44 px targets, SK/EN texts,
// board search (manual IP of the emulator, network and USB list),
// machine type, questions prefilled from config.yaml, steps/mm from a
// rack drive, review with the diff and the printer.cfg preview, write
// only after the confirmation (backup), restart of the board and the
// check of the loaded config, the check step. At the end the original
// config.yaml is written back.
// Usage: node scripts/studio_wizard_test.js [url] [screenshot-dir] [PIN]
// Talks to the EMULATOR only - never run it against a real board.
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
'use strict';
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:8083/studio/';
const SHOTS = process.argv[3] || '.';
const ADMIN_PIN = process.argv[4] || '1234';
const SIZES = [[1280, 1024], [1920, 1080]];

async function layout(p, ok, tag) {
  const r = await p.evaluate(() => {
    const out = { overflow: [], small: [], raw: [] };
    const W = innerWidth;
    if (document.documentElement.scrollWidth > W) out.overflow.push('doc-w');
    const wz = document.getElementById('wizard');
    wz.querySelectorAll('button, input, select').forEach((el) => {
      if (!el.offsetParent) return;
      const b = el.getBoundingClientRect();
      if (b.width < 43.5 || b.height < 43.5) {
        out.small.push((el.textContent.trim() || el.dataset.wz || el.tagName)
          + ' ' + Math.round(b.width) + 'x' + Math.round(b.height));
      }
      if (b.right > W + 1) out.overflow.push(el.textContent.trim());
    });
    const raw = wz.innerText.match(/\b(wz|v)_[a-z_]+\b/g);
    if (raw) out.raw.push(...raw);
    return out;
  });
  if (r.overflow.length || r.small.length || r.raw.length) {
    console.log(tag, JSON.stringify(r));
  }
  ok[tag + '_no_overflow'] = r.overflow.length === 0;
  ok[tag + '_targets_44'] = r.small.length === 0;
  ok[tag + '_texts'] = r.raw.length === 0;
}

async function waitFor(p, fn, arg, timeout) {
  try {
    await p.waitForFunction(fn, arg, { timeout: timeout || 15000 });
    return true;
  } catch (e) {
    return false;
  }
}

const step = (p, i) => p.click('#wizard [data-wz="step"][data-v="' + i
  + '"]');
const wzText = (p) => p.innerText('#wizard .wz-body');

async function keypad(p, text) {
  for (const ch of text) {
    await p.click('#kp-keys [data-key="' + (ch === '.' ? ',' : ch) + '"]');
  }
  await p.click('[data-kp="ok"]');
}

async function num(p, ax, key, value) {
  await p.click('#wizard [data-wz="num"][data-ax="' + ax + '"][data-field="'
    + key + '"]');
  await keypad(p, String(value));
}

(async () => {
  const browser = await chromium.launch();
  const ok = {};
  const errors = [];
  let original = null;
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
    // On-screen keypad with keys (touch panel)
    await p.evaluate(() => window.studio.settings.set('kbd', 'always'));
    if (!original) {
      original = (await p.evaluate(() => window.studio.api.call(
        'printer.fluidnc.config_read'))).text;
    }
    await p.click('#tabs [data-tab="settings"]');
    await p.click('[data-sec="machine"]');
    ok[tag + '_button'] = await p.isVisible('#btn-wizard');
    await p.click('#btn-wizard');
    await waitFor(p, () => window.studio.wizard.model !== null);
    ok[tag + '_open'] = await p.isVisible('#wizard');

    // 1 Board: manual IP of the emulator, then the search
    await step(p, 0);
    await p.click('#wizard [data-wz="manual"]');
    await keypad(p, '127.0.0.1');
    ok[tag + '_manual'] = await waitFor(p, () => document
      .querySelector('#wizard .wz-body').innerText
      .includes('Unimo emulator plasma'), null, 10000);
    if (w === 1280) {
      await p.click('#wizard [data-wz="scan"]');
      ok.scan = await waitFor(p, () => window.studio.wizard.scan
        && window.studio.wizard.scan.networks, null, 30000);
      const s = await p.evaluate(() => window.studio.wizard.scan);
      console.log('scan: networks', s.networks, 'boards', s.boards.length,
                  'usb', s.usb.length);
      ok.scan_no_error = !s.error;
    }
    await layout(p, ok, tag + '_board');
    await p.screenshot({ path: SHOTS + '/wz-' + tag + '-1-board.png' });

    // 2 Type
    await step(p, 1);
    ok[tag + '_types'] = (await p.$$('#wizard .wz-tile[data-wz="type"]'))
      .length === 3 && (await p.$$('#wizard .wz-tile[disabled]')).length
      === 2;
    await layout(p, ok, tag + '_type');
    await p.screenshot({ path: SHOTS + '/wz-' + tag + '-2-type.png' });

    // 3 Machine: prefilled from the emulator config.yaml
    await step(p, 2);
    const m0 = await p.evaluate(() => window.studio.wizard.model);
    if (w === 1280) ok[tag + '_prefill'] = m0.axes.x.travel === 1500
      && m0.axes.y.travel === 3000 && m0.axes.z.travel === 100
      && m0.axes.z.homing === 'max' && m0.must_home === true;
    if (w === 1280) {
      ok[tag + '_guess'] = m0.axes.x.drive === 'belt' && m0.axes.x.guessed
        && m0.axes.z.drive === 'screw';
    } else {
      // Written by the first round: the drive comes from the comment
      ok[tag + '_prefill_written'] = m0.axes.x.drive === 'rack'
        && !m0.axes.x.guessed && m0.axes.x.motors.length === 2
        && m0.axes.y.travel === 1300;
    }
    if (w === 1280) {
      // X: rack module 1.5, 20 teeth, microstep 8, two motors
      await p.click('#wizard [data-wz="drive"][data-ax="x"][data-v="rack"]');
      await num(p, 'x', 'module', '1.5');
      await num(p, 'x', 'teeth', '20');
      await p.click('#wizard [data-wz="micro"][data-ax="x"][data-v="8"]');
      ok.steps_calc = (await p.innerText('#wizard .wz-calc'))
        .includes('16,977');
      await p.click('#wizard [data-wz="motors"][data-ax="x"][data-v="2"]');
      await p.selectOption('#wizard select[data-wz-sel="connector"]'
        + '[data-ax="x"][data-mot="0"]', '1');
      await p.selectOption('#wizard select[data-wz-sel="connector"]'
        + '[data-ax="x"][data-mot="1"]', '2');
      await p.selectOption('#wizard select[data-wz-sel="s-input"]'
        + '[data-ax="x"][data-mot="0"]', 'gpio.42');
      await p.selectOption('#wizard select[data-wz-sel="s-input"]'
        + '[data-ax="x"][data-mot="1"]', 'gpio.41');
      for (const [a, c, s] of [['y', '3', 'gpio.40'], ['z', '5',
        'gpio.38']]) {
        await p.selectOption('#wizard select[data-wz-sel="connector"]'
          + '[data-ax="' + a + '"][data-mot="0"]', c);
        await p.selectOption('#wizard select[data-wz-sel="s-input"]'
          + '[data-ax="' + a + '"][data-mot="0"]', s);
      }
      await p.selectOption('#wizard select[data-wz-sel="torch"]', 'gpio.5');
      await num(p, 'y', 'travel', '1300');
    }
    await layout(p, ok, tag + '_machine');
    await p.screenshot({ path: SHOTS + '/wz-' + tag + '-3-machine.png',
                        fullPage: false });

    // 4 Review
    await step(p, 3);
    const rv = await wzText(p);
    if (w === 1280) {
      ok.review_diff = rv.includes('+     steps_per_mm: 16.977')
        && rv.includes('+     max_travel_mm: 1300.000')
        && rv.includes('unimo-drive: rack module=1.5');
      ok.review_motor1 = /\+\s+step_pin: I2SO\.3/.test(rv);
      ok.review_warn = rv.includes('snímače nie sú namontované');
      await p.click('#wizard [data-wz="tab"][data-v="cfg"]');
      const cfg = await wzText(p);
      ok.review_cfg = cfg.includes('[stepper_x1]')
        && cfg.includes('rotation_distance: 94.248');
      await p.screenshot({ path: SHOTS + '/wz-' + tag + '-4b-cfg.png' });
      await p.click('#wizard [data-wz="tab"][data-v="yaml"]');
    } else {
      ok[tag + '_review_nochange'] = rv.includes('Zmenených riadkov: 0');
    }
    await layout(p, ok, tag + '_review');
    await p.screenshot({ path: SHOTS + '/wz-' + tag + '-4-review.png' });

    // 5 Write: refused without the confirmation switch
    await step(p, 4);
    ok[tag + '_write_locked'] = await p.isDisabled(
      '#wizard [data-wz="write"]');
    if (w === 1280) {
      await p.click('#wizard [data-wz="ack"]');
      ok.write_enabled = !(await p.isDisabled('#wizard [data-wz="write"]'));
      await p.click('#wizard [data-wz="write"]');
      // Cancel first: nothing is written
      await p.click('.modal [data-a="0"]');
      ok.write_cancel = (await p.evaluate(() => window.studio.wizard.done))
        === null;
      await p.click('#wizard [data-wz="write"]');
      await p.click('.modal [data-a="1"]');
      ok.written = await waitFor(p, () => window.studio.wizard.done
        && window.studio.wizard.done.backup, null, 15000);
      const txt = (await p.evaluate(() => window.studio.api.call(
        'printer.fluidnc.config_read'))).text;
      ok.board_has_new = txt.includes('steps_per_mm: 16.977')
        && txt.includes('motor1:');
      await p.screenshot({ path: SHOTS + '/wz-' + tag + '-5-written.png' });
      await p.click('#wizard [data-wz="restart"]');
      await p.click('.modal [data-a="1"]');
      ok.restarted = await waitFor(p, () => window.studio.wizard.restart
        && window.studio.wizard.restart.state === 'ok', null, 70000);
      if (!ok.restarted) {
        console.log('restart', await p.evaluate(() => window.studio.wizard
          .restart));
      }
      ok.write_done_locked = await p.isDisabled('#wizard [data-wz="write"]');
      const lim = await p.evaluate(() => window.studio.api.status.toolhead
        .axis_maximum);
      ok.new_travel_used = lim[1] === 1300;
      await layout(p, ok, tag + '_write');
      await p.screenshot({ path: SHOTS + '/wz-' + tag + '-5-restart.png' });
    } else {
      await layout(p, ok, tag + '_write');
    }

    // 6 Check
    await step(p, 5);
    ok[tag + '_check_disabled'] = (await p.$$('#wizard .wz-grid button'))
      .length > 0 && (await p.$$('#wizard .wz-grid button:not([disabled])'))
      .length === 0;
    await layout(p, ok, tag + '_check');
    await p.screenshot({ path: SHOTS + '/wz-' + tag + '-6-check.png' });

    // English
    await p.evaluate(() => window.studio.settings.set('lang', 'en'));
    await p.evaluate(() => window.studio.wizard.render());
    ok[tag + '_english'] = (await p.innerText('#wizard')).includes(
      'Setup wizard');
    await layout(p, ok, tag + '_en');
    await p.evaluate(() => window.studio.settings.set('lang', 'sk'));
    await p.click('#wizard [data-wz="close"]');
    ok[tag + '_closed'] = !(await p.isVisible('#wizard'));
    await p.close();
  }
  // Back to the original config of the emulator
  const p = await browser.newPage();
  await p.goto(BASE);
  await p.waitForFunction(() => window.studio.api.connected
    && window.studio.api.status.webhooks
    && window.studio.api.status.webhooks.state === 'ready', null,
  { timeout: 30000 });
  await p.evaluate(async (args) => {
    const a = window.studio.access;
    if (a.installed && a.role() !== 'admin') await a.login(args.pin);
    await window.studio.api.call('printer.fluidnc.config_write',
                                 { text: args.text });
    await window.studio.api.call('printer.fluidnc.restart_board');
  }, { pin: ADMIN_PIN, text: original });
  ok.restored = await waitFor(p, () => window.studio.api.status.toolhead
    && window.studio.api.status.toolhead.axis_maximum[1] === 3000, null,
  60000);
  await browser.close();
  ok.no_page_errors = errors.length === 0;
  if (errors.length) console.log('page errors', errors);
  const bad = Object.entries(ok).filter(([, v]) => !v);
  for (const [k, v] of Object.entries(ok)) console.log(v ? 'OK  ' : 'FAIL',
                                                       k);
  console.log(bad.length ? 'FAILED ' + bad.length : 'ALL OK ('
    + Object.keys(ok).length + ')');
  process.exit(bad.length ? 1 : 0);
})();
