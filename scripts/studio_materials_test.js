// Browser test of the material library with the orientation cut chart
// and the speed test program (simulated stack only, not CI): layout at
// 1280x1024 and 1920x1080, 44 px targets, SK/EN texts, sources of the
// values, "verified on my machine" with the date, the speed test program
// saved with the files, the edge start warning before the start (it is
// cancelled - nothing runs), merging the chart into an old library. At the
// end the library is reset and the test programs are deleted.
// Usage: node scripts/studio_materials_test.js [url] [screenshot-dir] [PIN]
// Simulation only - never run it against a real machine.
//
// Copyright (C) 2026  Lukáš Koprivňák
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
    const v = document.getElementById('view-materials');
    v.querySelectorAll('button, input, summary').forEach((el) => {
      if (!el.offsetParent) return;
      const b = el.getBoundingClientRect();
      if (b.width < 43.5 || b.height < 43.5) {
        out.small.push((el.textContent.trim() || el.id || el.tagName)
          .slice(0, 30) + ' ' + Math.round(b.width) + 'x'
          + Math.round(b.height));
      }
      if (b.right > W + 1) out.overflow.push(el.textContent.trim());
    });
    const raw = v.innerText.match(/\b(mat|matf|mt|mf|src|v_test)_[a-z0-9_]+\b/g);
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

// The API server refuses a null value: delete the key instead
const reset = (p) => p.evaluate(async () => {
  const s = window.studio.store;
  await window.studio.api.call('server.database.delete_item',
    { namespace: 'unimo_studio', key: 'materials' }).catch(() => {});
  await s.load();
});
const rows = (p) => p.$$eval('#mat-list .mat-row', (b) => b.length);
const listed = (p) => p.evaluate(() => window.studio.api.call(
  'server.files.list', { root: 'gcodes' }).then((f) => f.map((x) => x.path)));
const fileText = (p, name) => p.evaluate((n) => fetch(window.studio.api
  .withConn('/server/files/gcodes/' + n)).then((r) => r.text()), name);

(async () => {
  const browser = await chromium.launch();
  const ok = {};
  const errors = [];
  const made = new Set();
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
    await p.evaluate(() => window.studio.settings.set('kbd', 'always'));
    await reset(p);
    await p.click('#tabs [data-tab="materials"]');
    await p.waitForTimeout(300);
    ok[tag + '_45_rows'] = await rows(p) === 45;
    await p.click('[data-matf="ss"]');
    ok[tag + '_filter_ss'] = await rows(p) === 15;
    await p.click('[data-matf="all"]');
    ok[tag + '_no_chart_button'] = await p.isHidden('#mat-chart');

    // S235 6 mm: orientation values with their sources
    await p.click('[data-mat="5"]');
    const st = await p.innerText('#mat-state');
    ok[tag + '_orient'] = st.includes('orientačné')
      && st.includes('810500MU') && st.includes('CutMaster 102')
      && st.includes('2780');
    const fields = await p.innerText('#mat-fields');
    ok[tag + '_field_sources'] = fields.includes('PM85')
      && fields.includes('CM80') && fields.includes('Tlak vzduchu');

    // Speed test: ±20 % in 5 % steps, touch-off of the FluidNC default
    await p.click('#mat-test-open');
    ok[tag + '_test_7'] = await p.$$eval('.mt-cuts tbody tr',
                                         (r) => r.length) === 7;
    await p.click('[data-mt="range:20"]');
    await p.click('[data-mt="step:5"]');
    ok[tag + '_test_9'] = await p.$$eval('.mt-cuts tbody tr',
                                         (r) => r.length) === 9;
    await layout(p, ok, tag + '_test');
    await p.screenshot({ path: SHOTS + '/mat-' + tag + '-test.png' });
    await p.click('[data-mt="make"]');
    await p.waitForSelector('.mt-made', { timeout: 10000 });
    made.add('test-rychlosti-S235-6-mm.nc');
    ok[tag + '_test_saved'] = (await listed(p))
      .includes('test-rychlosti-S235-6-mm.nc');
    const text = await fileText(p, 'test-rychlosti-S235-6-mm.nc');
    ok[tag + '_test_text'] = text.includes('(Cut 1: -20 % = 2848 mm/min)')
      && text.includes('(Cut 9: +20 % = 4272 mm/min)')
      && text.includes('ORIENTATION') && !text.includes('unimo-edge-start');

    // Verified on my machine, with today's date
    await p.click('#mat-verify');
    await p.click('.modal [data-a="1"]');
    await p.waitForTimeout(300);
    const today = await p.evaluate(() => {
      const d = new Date();
      return d.getDate() + '. ' + (d.getMonth() + 1) + '. ' + d.getFullYear();
    });
    ok[tag + '_verified'] = (await p.innerText('#mat-list .mat-row.sel'))
      .includes('overené ' + today) && await p.evaluate(() => {
      const m = window.studio.store.get('materials')[5];
      return m.status === 'verified' && /^\d{4}-\d\d-\d\d$/.test(m.verified_on);
    });
    ok[tag + '_s355_still_orient'] = await p.evaluate(() =>
      window.studio.store.get('materials')[20].status === 'orient');

    // S355 30 mm: edge start, source limit at 40 mm
    await p.click('[data-matf="s355"]');
    await p.click('[data-mat="27"]');
    ok[tag + '_edge'] = (await p.innerText('#mat-state'))
      .includes('Štart z okraja') && (await p.innerText('#mat-fields'))
      .includes('štart z okraja');
    await p.click('#mat-test-open');
    await p.click('[data-mt="make"]');
    await p.waitForSelector('.mt-made', { timeout: 10000 });
    made.add('test-rychlosti-S355-30-mm.nc');
    ok[tag + '_edge_marker'] = (await fileText(p,
      'test-rychlosti-S355-30-mm.nc')).includes('unimo-edge-start');
    await layout(p, ok, tag + '_edge');
    await p.screenshot({ path: SHOTS + '/mat-' + tag + '-edge.png' });
    await p.click('[data-mat="29"]');
    ok[tag + '_limit'] = (await p.innerText('#mat-state'))
      .includes('Hranica zdroja');

    // Edge start warning before the start: cancelled, nothing runs
    await p.click('#tabs [data-tab="files"]');
    await p.waitForSelector('[data-file="test-rychlosti-S355-30-mm.nc"]');
    await p.click('[data-file="test-rychlosti-S355-30-mm.nc"]');
    await p.click('#file-load');
    await p.waitForTimeout(500);
    await p.click('#btn-start');
    const modal = await p.waitForSelector('.modal', { timeout: 5000 })
      .catch(() => null);
    ok[tag + '_edge_warn'] = !!modal && (await modal.innerText())
      .includes('začína z okraja');
    if (modal) await p.click('.modal [data-a="0"]');
    await p.waitForTimeout(1500);
    ok[tag + '_not_started'] = await p.evaluate(() =>
      (window.studio.api.status.print_stats || {}).state !== 'printing');

    // Old library: the chart is added, the own row stays
    await p.evaluate(() => window.studio.store.set('materials',
      [{ name: 'Starý', feed: 1000, amps: 40 }]));
    await p.click('#tabs [data-tab="materials"]');
    await p.click('[data-matf="all"]');
    await p.waitForTimeout(300);
    ok[tag + '_chart_button'] = await p.isVisible('#mat-chart');
    await p.click('#mat-chart');
    await p.waitForTimeout(500);
    ok[tag + '_merged'] = await rows(p) === 46
      && await p.isHidden('#mat-chart');
    await p.click('[data-matf="own"]');
    ok[tag + '_own'] = await rows(p) === 1;
    await layout(p, ok, tag + '_list');

    // English
    await p.evaluate(() => window.studio.settings.set('lang', 'en'));
    await p.click('#tabs [data-tab="settings"]');
    await p.click('#tabs [data-tab="materials"]');
    await p.click('[data-matf="ss"]');
    await p.click('#mat-list .mat-row');
    ok[tag + '_english'] = (await p.innerText('#mat-filter'))
      .includes('Stainless') && (await p.innerText('#mat-state'))
      .includes('orientation');
    await layout(p, ok, tag + '_en');
    await p.evaluate(() => window.studio.settings.set('lang', 'sk'));
    await reset(p);
    await p.close();
  }
  // Clean up
  const p = await browser.newPage();
  await p.goto(BASE);
  await p.waitForFunction(() => window.studio.api.connected, null,
                          { timeout: 30000 });
  for (const f of made) {
    await p.evaluate((n) => window.studio.api.call(
      'server.files.delete_file', { path: 'gcodes/' + n }).catch(() => {}), f);
  }
  ok.no_page_errors = errors.length === 0;
  if (errors.length) console.log('page errors', errors);
  await browser.close();
  const bad = Object.entries(ok).filter(([, v]) => !v).map(([k]) => k);
  console.log(JSON.stringify(ok, null, 1));
  console.log(bad.length ? 'FAILED: ' + bad.join(', ')
    : 'ALL OK (' + Object.keys(ok).length + ')');
  process.exit(bad.length ? 1 : 0);
})();
