// Studio in a browser: Prepare in Profile mode - the same seven cards as for
// a sheet
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm, toProfile } from './studio_page.mjs';

const REC = { v: 1, type: 'profile', kind: 'tube', qty: 12, material: 'S235',
  id: 'p1', name: 'rura_40x2', saved: '2026-12-24',
  profile: { length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], od: 40, wall: 2, uncertain: [] }, reserved: {} };
const CFG = { stepper_x: { position_max: 3000 },
  stepper_y: { position_max: 1500 }, stepper_z: { position_max: 300 } };
const CARDS = ['Import', 'Tvary', 'Rozloženie', 'Horák / tryska',
  'Export / Páliť', 'Cena', 'Zvyšky'];

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

async function open(size, machine) {
  const ctx = await browser.newContext({ hasTouch: true,
    viewport: size || { width: 1180, height: 820 } });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('unimo-studio-settings', JSON.stringify({ view3d: 'on' })));
  await page.addInitScript(fakeApi, { admin: true, axes: 'machine', machine, settings: CFG,
    db: { step_profiles: { v: 1, list: [REC] } } });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  if (await page.locator('#btn-menu').isVisible()) {
    await page.locator('#btn-menu').tap();
  }
  await page.locator('#tabs [data-tab=prepare]').tap();
  const sheet = await page.$$eval('#cam-body .cam-tabs button',
    (b) => b.map((x) => x.textContent));
  await toProfile(page);
  await page.waitForSelector('#cam-body .mode-bar [data-mode=profile].sel');
  const go = async (sub) => {
    await page.locator('#cam-body [data-sub=' + sub + ']').tap();
    await page.waitForSelector('#cam-body .cam-tabs button.sel[data-sub='
      + sub + ']');
  };
  return { page, go, errors, sheet, close: () => ctx.close() };
}

const text = (p) => p.textContent('#cam-body');

test('cards: the same seven cards in the same order as for a sheet',
  async () => {
    const u = await open();
    const prof = await u.page.$$eval('#cam-body .cam-tabs button',
      (b) => b.map((x) => x.textContent));
    assert.deepEqual(prof, CARDS);
    assert.deepEqual(u.sheet, CARDS);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('cards: Shapes - a tube by its dimensions, errors are named', async () => {
  const u = await open();
  const { page } = u;
  await u.go('shapes');
  // nothing is entered: the reasons
  await page.locator('[data-cam=pp-shape-save]').tap();
  await page.waitForSelector('#cam-body .cam-warn');
  assert.match(await text(page), /Zadaj názov/);
  await page.fill('[data-k="pp:s:name"]', 'rura 50x3');
  await page.locator('[data-k="pp:s:name"]').dispatchEvent('change');
  await page.fill('[data-k="pp:s:od"]', '50');
  await page.locator('[data-k="pp:s:od"]').dispatchEvent('change');
  await page.fill('[data-k="pp:s:wall"]', '3');
  await page.locator('[data-k="pp:s:wall"]').dispatchEvent('change');
  await page.fill('[data-k="pp:s:length"]', '700');
  await page.locator('[data-k="pp:s:length"]').dispatchEvent('change');
  await page.locator('[data-k="pp:s:length"]').press('Tab');
  await page.locator('[data-cam=pp-end-type][data-i="0"][data-type=slant]')
    .tap();
  await page.fill('[data-k="pp:s:a0"]', '30');
  await page.locator('[data-k="pp:s:a0"]').dispatchEvent('change');
  await page.locator('[data-cam=pp-hole-add]').tap();
  await page.waitForSelector('[data-k="pp:h:0:d"]');
  await page.locator('[data-cam=pp-shape-save]').tap();
  await page.waitForSelector('#cam-body .imp-list');
  // saved like an imported one
  const list = await page.evaluate(() => window.fake.db.step_profiles.list);
  assert.equal(list.length, 2);
  const rec = list[1];
  assert.equal(rec.name, 'rura_50x3');
  assert.equal(rec.profile.od, 50);
  assert.equal(rec.profile.holes.length, 1);
  assert.equal(rec.profile.ends[0].angle, 30);
  assert.ok(rec.profile.lengthShort < 700);
  assert.match(await text(page), /rura_50x3/);
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('cards: Import list - count, open, remove', async () => {
  const u = await open();
  const { page } = u;
  await u.go('import');
  await page.waitForSelector('#cam-body .imp-list');
  await page.locator('[data-cam=imp-qty][data-d="1"]').tap();
  await page.waitForFunction(() => window.fake.db.step_profiles.list[0]
    .qty === 13);
  await page.fill('[data-k="imp:qty:rec:p1"]', '4');
  await page.locator('[data-k="imp:qty:rec:p1"]').dispatchEvent('change');
  await page.waitForFunction(() => window.fake.db.step_profiles.list[0]
    .qty === 4);
  await page.locator('[data-cam=imp-open]').tap();
  await page.waitForSelector('[data-cam=step-save]');
  await page.locator('[data-cam=step-close]').tap();
  await page.waitForSelector('#cam-body .imp-list');
  await page.locator('[data-cam=imp-rm]').tap();
  await page.waitForFunction(() => !document.querySelector(
    '#cam-body .imp-list tr'));
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('cards: Torch - assembly mounted, what applies, values kept',
  async () => {
    const u = await open();
    const { page } = u;
    await u.go('torch');
    assert.match(await text(page), /ukážkové/);
    assert.match(await text(page), /Na zdroji nastav 45 A/);
    await page.fill('[data-k="nz:t:1:feed"]', '3000');
    await page.locator('[data-k="nz:t:1:feed"]').dispatchEvent('change');
    await page.waitForFunction(() => window.fake.db.nozzle_sets
      && window.fake.db.nozzle_sets.sets[0].rows[1].feed === 3000);
    // a copy with its own name and current; the old one stays
    await page.locator('[data-cam=nz-copy]').tap();
    await page.waitForFunction(() => window.fake.db.nozzle_sets.sets
      .length === 2);
    await page.fill('[data-k="nz:amps"]', '65');
    await page.locator('[data-k="nz:amps"]').dispatchEvent('change');
    await page.waitForFunction(() => /Na zdroji nastav 65 A/.test(
      document.querySelector('#cam-body').textContent));
    // no row for the thickness: the reason is shown
    for (const i of [0, 1]) {
      const k = '[data-k="nz:t:' + i + ':' + (i ? 'to' : 'to') + '"]';
      await page.fill(k, '1.5');
      await page.locator(k).dispatchEvent('change');
    }
    await page.waitForSelector('.nz-job .bad');
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('cards: Export has no axis notice, the simulation is there, '
  + 'Price and Remnants are there', async () => {
  const u = await open();
  const { page } = u;
  await u.go('export');
  // the axis comes from machine.cfg [chuck]: nothing to set first
  assert.doesNotMatch(await text(page), /Najprv nastav otočnú os/);
  await page.waitForSelector('#cam-body canvas.sim-cv');
  const n = await page.evaluate(() => {
    const cv = document.querySelector('#cam-body canvas.sim-cv');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height)
      .data;
    let k = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]) k++;
    return k;
  });
  assert.ok(n > 2000);
  assert.match(await text(page), /SIMULÁCIA/);
  await u.go('cost');
  await page.waitForSelector('[data-cam=plan-offer]');
  await page.waitForFunction(() => /Cenník profilov/.test(
    document.querySelector('#cam-body').textContent));
  assert.match(await text(page), /Cenník profilov/);
  await u.go('rest');
  await page.waitForSelector('[data-k="br:length"]');
  assert.match(await text(page), /Evidencia zvyškov tyčí|zvyšk/i);
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('cards: fit iPad on the side and on the end and 1280x1024', async () => {
  for (const size of [{ width: 1180, height: 820 },
    { width: 820, height: 1180 }, { width: 1280, height: 1024 }]) {
    const u = await open(size);
    for (const sub of ['import', 'shapes', 'nest', 'torch', 'export']) {
      await u.go(sub);
      const over = await u.page.evaluate(() => {
        const b = document.querySelector('#cam-body');
        return b.scrollWidth - b.clientWidth;
      });
      assert.ok(over <= 1, size.width + ' ' + sub + ' overflow ' + over);
    }
    // targets of at least 44 px
    const small = await u.page.$$eval('#cam-body button', (bs) => bs.filter(
      (b) => b.offsetParent && (b.offsetHeight < 44)).map((b) => b.textContent));
    assert.deepEqual(small, []);
    assert.deepEqual(u.errors, []);
    await u.close();
  }
});

test('cards: a changed machine.cfg shows in Preparation (size, axis, side)',
  async () => {
    const u = await open(null, { table: { size_x: 3333, size_y: 1777 },
      chuck: { side: 'left', axis_y: 777 } });
    const { page } = u;
    await u.go('export');
    await page.waitForFunction(() => /3333 × 1777/.test(
      document.querySelector('#cam-body').textContent));
    const vals = await page.$$eval('#cam-body input', (i) =>
      i.map((x) => x.value));
    assert.ok(vals.includes('777'), vals.join(','));
    assert.deepEqual(u.errors, []);
    await u.close();
  });
