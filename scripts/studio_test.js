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
const URL = process.argv[2] || 'http://localhost/studio/';
const SHOTS = process.argv[3] || '.';
const SIZES = [[1280, 1024], [1920, 1080]];

async function layoutChecks(p, ok, tag, cycle) {
  // Nothing may overflow the window and every control must be >= 44 px
  const r = await p.evaluate(() => {
    const out = { overflow: [], small: [], missing: [] };
    const W = innerWidth;
    const H = innerHeight;
    if (document.documentElement.scrollWidth > W) out.overflow.push('doc-w');
    document.querySelectorAll('button, input').forEach((el) => {
      if (el.closest('[hidden]') || !el.offsetParent) return;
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
    const raw = document.body.innerText.match(/\b[a-z]+_[a-z_]+\b/g);
    if (raw) out.missing.push(...raw);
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
    await p.goto(URL);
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
    await p.click('[data-tab="run"]');
    if (w === 1280) {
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
      // Feed override
      await p.click('#feed-down');
      await p.waitForTimeout(600);
      ok.feed_90 = (await p.textContent('#feed-val')) === '90 %';
      await p.click('#feed-up');
      // English and light theme
      await p.click('[data-tab="settings"]');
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
