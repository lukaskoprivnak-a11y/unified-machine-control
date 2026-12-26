// Studio in a browser: work mode Sheet / Profile, saved profile, Profile panel
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';

const SCREENS = [
  { name: 'iPad', width: 1180, height: 820, touch: true },
  { name: 'kiosk', width: 1280, height: 1024, touch: true },
];
// tube D40 x 2, 500 / 460, 45 deg, a hole D12 at 250 (as recognised)
const REC = { v: 1, type: 'profile', kind: 'tube', qty: 12, material: '',
  id: 'p1', name: 'rura_40x2', saved: '2026-12-23',
  profile: { length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [{ d: 12, pos: 250, azimuth: 90, through: true }],
    od: 40, wall: 2, uncertain: [] },
  reserved: { rotary_axis: null, window_mm: null, feed_per_burn: null,
    touch_new_end: null, stages: null } };

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

async function open(screen, opt) {
  const ctx = await browser.newContext({ hasTouch: screen.touch,
    viewport: { width: screen.width, height: screen.height } });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeApi, Object.assign({ admin: true, axes: 'machine' }, opt));
  // the server answers the mode switch late on purpose: a test that does not
  // wait for the real state change fails here every time, not only on a slow
  // CI machine
  await page.addInitScript(() => {
    const iv = setInterval(() => {
      if (!window.fake) return;
      window.fake.slow = { 'server.studio_access.post_mode': 500 };
      clearInterval(iv);
    }, 1);
  });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  const tab = async (name) => {
    if (await page.locator('#btn-menu').isVisible()) {
      await page.locator('#btn-menu').tap();
    }
    await page.locator('#tabs [data-tab=' + name + ']').tap();
  };
  return { page, tab, errors, close: () => ctx.close() };
}

const box = async (page, sel) => page.$eval(sel, (e) => {
  const r = e.getBoundingClientRect();
  return [Math.round(r.x), Math.round(r.y), Math.round(r.width),
    Math.round(r.height)];
});

for (const s of SCREENS) {
  test('mode: no switch in Prepare and Operation, only Shapes has one ('
    + s.name + ')', async () => {
    const u = await open(s);
    await u.tab('prepare');
    // the cards: Import, Shapes, Layout, Torch / nozzle, Export, Price,
    // Remnants (no Parts card)
    const names = await u.page.$$eval('#cam-body .cam-tabs button',
      (b) => b.map((x) => x.textContent));
    assert.deepEqual(names, ['Import', 'Tvary', 'Rozloženie',
      'Horák / tryska', 'Export / Páliť', 'Cena', 'Zvyšky']);
    assert.equal(await u.page.locator('#cam-body .mode-bar').count(), 0);
    assert.equal(await u.page.locator('#mode-run [data-mode]').count(), 0);
    await u.page.locator('#cam-body [data-sub=shapes]').tap();
    await u.page.waitForSelector('#cam-body .mode-bar');
    await u.page.locator('#cam-body [data-mode=profile]').tap();
    // wait for the real state change (the server answers, the screen is
    // redrawn)
    await u.page.waitForFunction(() => document.querySelector(
      '#cam-body .mode-bar [data-mode=profile].sel'));
    assert.equal(await u.page.locator('#cam-body .cam-tabs button').count(),
      7);
    // the program remembers the type of the task
    await u.page.waitForFunction(() => window.fake.db.task_type
      === 'profile');
    await u.tab('run');
    await u.page.waitForSelector('#view-run.profile-mode');
    assert.equal(await u.page.locator('#mode-run [data-mode]').count(), 0);
    assert.equal(await u.page.isVisible('#profile-run'), true);
    assert.equal(await u.page.isVisible('#pv-canvas'), false);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

  test('mode: the type of the last task is restored after a restart ('
    + s.name + ')', async () => {
    const u = await open(s, { db: { task_type: 'profile' } });
    await u.page.waitForFunction(() => window.fake.mode === 'profile');
    await u.tab('run');
    await u.page.waitForSelector('#view-run.profile-mode');
    assert.deepEqual(u.errors, []);
    await u.close();
  });

  test('mode: E-STOP, STOP, START and PAUSE stay in the same place ('
    + s.name + ')', async () => {
    const u = await open(s);
    const ids = ['#btn-estop', '#btn-start', '#btn-pause', '#btn-stop'];
    const before = [];
    for (const id of ids) before.push(await box(u.page, id));
    // the server (another panel) changes the mode
    await u.page.evaluate(() => window.fake.notify(
      'notify_studio_mode_changed', [{ mode: 'profile' }]));
    await u.page.waitForSelector('#view-run.profile-mode');
    // the row of buttons has the Dry run too, but every button is whole
    // and the buttons stay on the same row
    for (let i = 0; i < ids.length; i++) {
      const b = await box(u.page, ids[i]);
      assert.ok(b[2] > 40 && b[3] > 30, ids[i]);
      assert.equal(b[1], before[i][1], ids[i] + ' row');
    }
    assert.equal(await u.page.isEnabled('#btn-estop'), true);
    assert.equal(await u.page.isEnabled('#btn-stop'), true);
    // START is blocked, with the reason on the narrow line
    assert.equal(await u.page.isEnabled('#btn-start'), false);
    assert.match(await u.page.textContent('#profile-run .pstrip'),
      /Nie je vybraný žiadny profil/);
    await u.close();
  });

  test('profile: a saved profile is opened, changed and goes to Profile mode ('
    + s.name + ')', async () => {
    const u = await open(s, { db: { step_profiles: { v: 1, list: [REC] } } });
    await u.tab('prepare');
    // in Sheet mode the list is there too, with Open
    await u.page.locator('[data-cam=sub][data-sub=import]').tap();
    await u.page.waitForSelector('[data-cam=imp-open]');
    await u.page.locator('[data-cam=imp-open]').tap();
    await u.page.waitForSelector('[data-cam=step-save-go]');
    const txt = await u.page.textContent('#cam-body');
    assert.match(txt, /500 \/ 460/);
    assert.match(txt, /3D náhľad tyče/);
    assert.match(txt, /Rozvinutý plášť/);
    // 12 pieces: the remainder of the approved plan
    assert.match(txt, /188,54 mm/);
    assert.match(txt, /Na jednu tyč vyjde 12 ks/);
    // change the quantity and the length
    await u.page.fill('[data-k="step:qty"]', '5');
    await u.page.locator('[data-k="step:qty"]').dispatchEvent('change');
    await u.page.fill('[data-k="step:profile.length"]', '600');
    await u.page.locator('[data-k="step:profile.length"]')
      .dispatchEvent('change');
    // an old part without a material: it is asked for, not filled in
    assert.equal(await u.page.isDisabled('[data-cam=step-save-go]'), true);
    assert.equal(await u.page.isDisabled('[data-cam=step-save]'), true);
    assert.match(await u.page.textContent('#cam-body'),
      /Vyber materiál/);
    await u.page.selectOption('[data-k="step:material"]', 'S235');
    await u.page.waitForFunction(() => !document.querySelector(
      '[data-cam=step-save-go]').disabled);
    await u.page.locator('[data-cam=step-save-go]').tap();
    await u.page.waitForSelector('#view-run.profile-mode');
    await u.page.waitForFunction(() => /rura_40x2/.test(
      document.querySelector('#profile-run').textContent));
    const saved = await u.page.evaluate(() => window.fake.db.step_profiles);
    assert.equal(saved.list[0].material, 'S235');
    assert.equal(saved.list[0].qty, 5);
    assert.equal(saved.list[0].profile.length, 600);
    assert.equal(await u.page.evaluate(() => window.fake.mode), 'profile');
    const run = await u.page.textContent('#profile-run');
    assert.match(run, /rura_40x2/);
    assert.equal(await u.page.isEnabled('#btn-start'), false);
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}
