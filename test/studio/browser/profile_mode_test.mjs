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
  await page.addInitScript(fakeApi, Object.assign({ admin: true }, opt));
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
  test('mode: switch in Prepare and Operation, one mode for both ('
    + s.name + ')', async () => {
    const u = await open(s);
    await u.tab('prepare');
    assert.equal(await u.page.locator('#cam-body .mode-bar').count(), 1);
    await u.page.locator('#cam-body [data-mode=profile]').tap();
    // wait for the real state change (the server answers, the screen is
    // redrawn): the sheet tabs disappear; step-pick exists in both modes
    await u.page.waitForFunction(() => document.querySelector(
      '#cam-body .mode-bar [data-mode=profile].sel')
      && document.querySelector('#cam-body [data-cam=step-pick]'));
    assert.match(await u.page.textContent('#cam-body'), /Profil/);
    // Profile mode has the same eight cards as the sheet
    assert.equal(await u.page.locator('#cam-body .cam-tabs button').count(),
      8);
    await u.tab('run');
    await u.page.waitForSelector('#view-run.profile-mode');
    assert.equal(await u.page.locator('#mode-run [data-mode=profile].sel')
      .count(), 1);
    assert.equal(await u.page.isVisible('#profile-run'), true);
    assert.equal(await u.page.isVisible('#pv-canvas'), false);
    await u.page.locator('#mode-run [data-mode=sheet]').tap();
    await u.page.waitForFunction(() => !document.querySelector(
      '#view-run.profile-mode'));
    assert.equal(await u.page.isVisible('#pv-canvas'), true);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

  test('mode: E-STOP, STOP, START and PAUSE keep their place ('
    + s.name + ')', async () => {
    const u = await open(s);
    const ids = ['#btn-estop', '#btn-start', '#btn-pause', '#btn-stop'];
    const before = [];
    for (const id of ids) before.push(await box(u.page, id));
    await u.page.locator('#mode-run [data-mode=profile]').tap();
    await u.page.waitForSelector('#view-run.profile-mode');
    for (let i = 0; i < ids.length; i++) {
      assert.deepEqual(await box(u.page, ids[i]), before[i], ids[i]);
    }
    assert.equal(await u.page.isEnabled('#btn-estop'), true);
    assert.equal(await u.page.isEnabled('#btn-stop'), true);
    // START is blocked, with the reason on the screen
    assert.equal(await u.page.isEnabled('#btn-start'), false);
    assert.match(await u.page.textContent('#profile-run .prof-block'),
      /Najprv nastav otočnú os/);
    await u.close();
  });

  test('mode: not switchable while a program runs (' + s.name + ')',
    async () => {
      const u = await open(s, { job: true });
      assert.equal(await u.page.locator('#mode-run [data-mode=profile]')
        .isDisabled(), true);
      assert.match(await u.page.textContent('#mode-run'), /nedá prepnúť/);
      await u.close();
    });

  test('profile: a saved profile is opened, changed and goes to Profile mode ('
    + s.name + ')', async () => {
    const u = await open(s, { db: { step_profiles: { v: 1, list: [REC] } } });
    await u.tab('prepare');
    // in Sheet mode the list is there too, with Open
    await u.page.locator('[data-cam=sub][data-sub=import]').tap();
    await u.page.waitForSelector('[data-cam=step-open]');
    await u.page.locator('[data-cam=step-open]').tap();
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
    await u.page.locator('[data-cam=step-save-go]').tap();
    await u.page.waitForSelector('#view-run.profile-mode');
    await u.page.waitForFunction(() => /600 \/ 460/.test(
      document.querySelector('#profile-run').textContent));
    const saved = await u.page.evaluate(() => window.fake.db.step_profiles);
    assert.equal(saved.list[0].qty, 5);
    assert.equal(saved.list[0].profile.length, 600);
    assert.equal(await u.page.evaluate(() => window.fake.mode), 'profile');
    const run = await u.page.textContent('#profile-run');
    assert.match(run, /rura_40x2/);
    assert.match(run, /600 \/ 460/);
    assert.match(run, /5×/);
    assert.equal(await u.page.isEnabled('#btn-start'), false);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

  test('profile: the plan fields change the remainder (' + s.name + ')',
    async () => {
      const u = await open(s, { db: { step_profiles: { v: 1, list: [REC] },
        profile_active: { v: 1, id: 'p1' } } });
      await u.page.locator('#mode-run [data-mode=profile]').tap();
      await u.page.waitForSelector('#profile-run .prof-more');
      const more = () => u.page.evaluate(() => {
        document.querySelector('#profile-run .prof-more').open = true;
      });
      await more();
      await u.page.waitForSelector('#profile-run .prof-bars');
      assert.match(await u.page.textContent('#profile-run'), /188,54 mm/);
      await u.page.fill('#profile-run [data-k="plan:chuck"]', '100');
      await u.page.locator('#profile-run [data-k="plan:chuck"]')
        .dispatchEvent('change');
      await u.page.waitForFunction(() => /Na jednu tyč vyjde 12 ks/.test(
        document.querySelector('#profile-run').textContent));
      // the remainder is the same, the chuck is only a part of it
      assert.match(await u.page.textContent('#profile-run'), /188,54 mm/);
      assert.match(await u.page.textContent('#profile-run'), /88,54 mm/);
      await u.close();
    });
}
