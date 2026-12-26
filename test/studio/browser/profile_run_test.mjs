// Studio in a browser: the table with the bar in 3D and the simulation of
// burning profiles (Operation, Profile mode)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, settle, calm, toProfile } from './studio_page.mjs';

const REC = { v: 1, type: 'profile', kind: 'tube', qty: 12, material: 'S235',
  id: 'p1', name: 'rura_40x2', saved: '2026-12-24',
  profile: { length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], od: 40, wall: 2, uncertain: [] }, reserved: {} };
const CFG = { stepper_x: { position_max: 3000 },
  stepper_y: { position_max: 1500 }, stepper_z: { position_max: 300 } };

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

async function open(size, view, settings, axes, rec, machine) {
  const ctx = await browser.newContext({ hasTouch: true,
    viewport: size || { width: 1180, height: 820 } });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && /sim draw/.test(m.text())) {
      errors.push(m.text());
    }
  });
  await page.addInitScript((v) => localStorage.setItem('unimo-studio-settings', JSON.stringify({ view3d: v })),
    view || 'on');
  await page.addInitScript(fakeApi, { admin: true, axes: axes || 'machine',
    machine: machine || { table: { size_x: 3000, size_y: 1500 },
      chuck: { work_max_x: 2500 } },
    settings: settings || CFG,
    db: { step_profiles: { v: 1, list: [rec || REC] } } });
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
  await tab('prepare');
  await toProfile(page);
  await page.waitForSelector('#cam-body .mode-bar [data-mode=profile].sel');
  // the playback of the simulation is in Prepare (Export), not in Operation
  await page.locator('#cam-body [data-cam=sub][data-sub=export]').tap();
  await page.waitForSelector('#cam-body canvas.sim-cv');
  return { page, tab, errors, close: () => ctx.close() };
}

const painted = (page, cam) => page.evaluate((c) => {
  const cv = document.querySelector('#cam-body canvas[data-cam=' + c
    + ']');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
  return n;
}, cam);
const txt = (page) => page.textContent('#cam-body');

test('export: the table and the bar in 3D, SIMULATION marked, START blocked',
  async () => {
    const u = await open();
    const { page } = u;
    assert.match(await txt(page), /SIMULÁCIA/);
    assert.match(await txt(page), /Do stroja sa nič nepošle/);
    assert.ok(await painted(page, 'over') > 2000);
    // one picture; the button switches whole bar <-> torch
    assert.equal(await page.locator('#cam-body canvas.sim-cv').count(), 1);
    await page.locator('#cam-body [data-cam=sim-switch]').tap();
    await page.waitForSelector('#cam-body canvas[data-cam=torch]');
    assert.equal(await page.locator('#cam-body canvas.sim-cv').count(), 1);
    assert.ok(await painted(page, 'torch') > 2000);
    await page.locator('#cam-body [data-cam=sim-switch]').tap();
    await page.waitForSelector('#cam-body canvas[data-cam=over]');
    // the table size comes from the configuration, nothing is hard-coded
    assert.match(await txt(page), /Rozmery stola z konfigurácie stroja: 3\D?000 × 1\D?500 mm/);
    // 12 pieces on a 6 m bar with a 2500 mm window: three stages
    assert.match(await txt(page), /Etapy: 3/);
    assert.equal(await page.locator('#cam-body .sim-stages tbody tr')
      .count(), 3);
    assert.equal(await page.isDisabled('#btn-start'), true);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('export: play, pause, speed, time slider, jump to a cut; nothing is '
  + 'sent to the machine', async () => {
  const u = await open();
  const { page } = u;
  const before = await page.evaluate(() => window.fake.calls.length);
  await page.locator('#cam-body [data-cam=sim-speed][data-v="100"]').tap();
  await page.locator('#cam-body [data-cam=sim-play]').tap();
  await page.waitForFunction(() => /^0[1-9]:|^[1-9]\d:/.test(
    document.querySelector('#cam-body .sim-time').textContent)
    || /^00:0[3-9]/.test(document.querySelector('#cam-body .sim-time')
      .textContent));
  await page.locator('#cam-body [data-cam=sim-play]').tap();
  const t1 = await page.textContent('#cam-body .sim-time');
  await settle(page);
  assert.equal(await page.textContent('#cam-body .sim-time'), t1,
    'paused');
  // the slider
  await page.evaluate(() => {
    const s = document.querySelector('#cam-body input.sim-slider');
    s.value = String(Math.round(s.max * 0.5));
    s.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.match(await page.textContent('#cam-body .sim-now'),
    /Etapa \d\/3/);
  // jump to a cut
  await page.selectOption('#cam-body [data-k="sim:cut"]', '5');
  assert.match(await page.textContent('#cam-body .sim-now'), /rez 5 /);
  await page.selectOption('#cam-body [data-k="sim:cut"]', '12');
  assert.match(await page.textContent('#cam-body .sim-now'),
    /Etapa 3\/3 · rez 12 /);
  await page.locator('#cam-body [data-cam=sim-switch]').tap();
  await page.waitForSelector('#cam-body canvas[data-cam=torch]');
  assert.ok(await painted(page, 'torch') > 2000);
  // no command left the page: only reads
  const calls = await page.evaluate((n) => window.fake.calls.slice(n)
    .map((c) => c[0]), before);
  assert.deepEqual(calls.filter((m) => /gcode|print\.|emergency|cnc|motion/i
    .test(m)), []);
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('export: the stages and the warnings follow machine.cfg, not the set-up',
  async () => {
    const mc = (c) => ({ table: { size_x: 3000, size_y: 1500 }, chuck: c });
    let u = await open(null, 'on', null, 'machine', null,
      mc({ work_max_x: 3100 }));
    await u.page.waitForFunction(() => /Etapy: 2/.test(
      document.querySelector('#cam-body').textContent));
    // the values of the machine cannot be typed into the set-up
    assert.equal(await u.page.isDisabled('#cam-body [data-k="sim:s:window"]'),
      true);
    assert.equal(await u.page.inputValue('#cam-body [data-k="sim:s:window"]'),
      '3000');
    await u.close();
    u = await open(null, 'on', null, 'machine', null, mc({ axis_z: 15 }));
    await u.page.waitForFunction(() => /dotkne stola/.test(
      document.querySelector('#cam-body').textContent));
    await u.close();
    u = await open(null, 'on', null, 'machine', null,
      mc({ work_max_x: 400 }));
    await u.page.waitForFunction(() => /okno pálenia má iba 300 mm/.test(
      document.querySelector('#cam-body').textContent));
    await u.close();
    u = await open(null, 'on', null, 'machine', null, mc({ side: 'left' }));
    assert.equal(await u.page.inputValue('#cam-body [data-k="sim:s:side"]'),
      'left');
    assert.ok(await painted(u.page, 'over') > 2000);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('operation: E-STOP, the four big buttons are whole and not covered',
  async () => {
    for (const size of [{ width: 1180, height: 820 },
      { width: 820, height: 1180 }, { width: 1280, height: 1024 }]) {
      const u = await open(size);
      const { page } = u;
      await u.tab('run');
      await page.waitForSelector('#view-run.profile-mode #plive-cv');
      for (const sel of ['#btn-estop', '#btn-dry', '#btn-start',
        '#btn-pause', '#btn-stop']) {
        const ok = await page.evaluate((s) => {
          const el = document.querySelector(s);
          if (!el) return 'missing';
          const r = el.getBoundingClientRect();
          if (r.width < 44 || r.height < 44) return 'small';
          if (r.bottom > innerHeight + 1 || r.right > innerWidth + 1) {
            return 'off screen';
          }
          const top = document.elementFromPoint(r.left + r.width / 2,
            r.top + r.height / 2);
          return el.contains(top) ? 'ok' : 'covered by ' + top.className;
        }, sel);
        assert.equal(ok, 'ok', size.width + ' ' + sel);
      }
      assert.deepEqual(u.errors, []);
      await u.close();
    }
  });

test('export: the simple 2D view on a weak device', async () => {
  const u = await open(undefined, 'off');
  assert.ok(await painted(u.page, 'over') > 1000);
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('export: a frame is drawn fast enough (3D)', async () => {
  const u = await open();
  const ms = await u.page.evaluate(() => new Promise((res) => {
    const cv = document.querySelector('#cam-body canvas[data-cam=over]');
    const s = document.querySelector('#cam-body input.sim-slider');
    const t0 = performance.now();
    let n = 0;
    const step = () => {
      s.value = String(Math.round(s.max * (n / 30)));
      s.dispatchEvent(new Event('input', { bubbles: true }));
      if (++n <= 30) requestAnimationFrame(step);
      else res((performance.now() - t0) / 30);
    };
    void cv;
    step();
  }));
  assert.ok(ms < 120, 'frame ' + ms.toFixed(1) + ' ms');
  await u.close();
});

for (const size of [{ width: 1180, height: 820 },
  { width: 1280, height: 1024 }]) {
  test('operation: only the live 3D view, one narrow line and four big '
    + 'buttons, no scrolling (' + size.width + '×' + size.height + ')',
  async () => {
    const u = await open(size);
    const { page } = u;
    await u.tab('run');
    await page.waitForSelector('#view-run.profile-mode #plive-cv');
    await page.waitForSelector('#profile-run .pstrip');
    // the simulation player, the tables and the set-up are not here
    for (const sel of ['#profile-run .sim-cv', '#profile-run .sim-bar',
      '#profile-run .sim-stages', '#profile-run [data-k^="sim:"]',
      '#profile-run .prof-more', '#profile-run [data-burn-act=start]',
      '#pv-canvas']) {
      assert.equal(await page.locator(sel).isVisible(), false, sel);
    }
    // the two buttons in the corner of the picture (+ the labels switch)
    assert.equal(await page.locator('#plive-all').isVisible(), true);
    assert.equal(await page.locator('#plive-follow').isVisible(), true);
    assert.equal(await page.getAttribute('#plive-all', 'aria-pressed'),
      'true');
    await page.locator('#plive-follow').tap();
    assert.equal(await page.getAttribute('#plive-follow', 'aria-pressed'),
      'true');
    // the whole page fits
    const fit = await page.evaluate(() => {
      const r = document.getElementById('view-run');
      const v = document.getElementById('views');
      const cv = document.getElementById('plive-cv').getBoundingClientRect();
      const pv = document.getElementById('pv-canvas').getBoundingClientRect();
      const line = document.querySelector('#profile-run .pstrip')
        .getBoundingClientRect();
      return { run: r.scrollHeight - r.clientHeight,
        views: v.scrollHeight - v.clientHeight, cvH: cv.height,
        cvW: cv.width, lineH: line.height, lineBottom: line.bottom,
        h: innerHeight, pvW: pv.width };
    });
    assert.ok(fit.run <= 1 && fit.views <= 1, JSON.stringify(fit));
    assert.ok(fit.cvH >= 300 && fit.cvW >= 400, 'the picture is big: '
      + JSON.stringify(fit));
    assert.ok(fit.lineH <= 100, 'the line is narrow: ' + fit.lineH);
    // before the start: the first condition (the axis comes from machine.cfg)
    assert.match(await page.textContent('#profile-run .pstrip'),
      /pálenie profilov zablokované/);
    // the conditions open by a tap on the line
    await page.locator('#profile-run [data-burn-act=checks]').tap();
    await page.waitForSelector('#profile-run .pstrip-list li');
    assert.ok(await page.locator('#profile-run .pstrip-list li').count()
      >= 3);
    await page.locator('#profile-run [data-burn-act=checks]').tap();
    assert.equal(await page.locator('#profile-run .pstrip-list').count(), 0);
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

test('export: the machine dimensions come from the core and stay '
  + 'adjustable', async () => {
  const u = await open(null, 'on', { stepper_x: { position_min: -42,
    position_max: 2542 }, stepper_y: { position_min: -10,
    position_max: 1260 }, stepper_z: { position_min: 0, position_max: 294 } },
  'machine', null, { chuck: {} });
  const { page } = u;
  // the work area 2500 x 1250 (not the travel), Z travel 294
  await page.waitForFunction(() => /2\D?500 × 1\D?250 mm/.test(
    document.querySelector('#cam-body').textContent));
  assert.match(await txt(page), /zdvih osi Z 294/);
  const val = (k) => page.inputValue('#cam-body [data-k="sim:s:' + k
    + '"]');
  assert.equal(await val('axisH'), '130');
  assert.equal(await val('y'), '625');
  // the window ends where the torch reaches (X 2500 by the heights)
  assert.equal(await val('window'), '2400');
  // the values of machine.cfg are not typed into the set-up
  assert.equal(await page.isDisabled('#cam-body [data-k="sim:s:axisH"]'),
    true);
  assert.ok(await painted(page, 'over') > 2000);
  assert.deepEqual(u.errors, []);
  await u.close();
});

const JOKER = { v: 1, type: 'profile', kind: 'rect', qty: 4, material: 'S235',
  id: 'j1', name: 'jokel_100x100x4', saved: '2026-12-24',
  profile: { length: 500, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], w: 100, h: 100, wall: 4, rOuter: 0, sideAzimuth: 0,
    uncertain: [] }, reserved: {} };

test('export: a joker goes slowly round the corners, "by the walls" '
  + 'does not', async () => {
  const u = await open(null, 'on', null, 'machine', JOKER);
  const { page } = u;
  // the default is "by the walls": no warning, the corners are not slowed
  assert.equal(await page.inputValue('#cam-body [data-k="sim:s:'
    + 'jokerMode"]'), 'walls');
  assert.doesNotMatch(await txt(page), /skutočná rýchlosť po povrchu na/);
  await page.selectOption('#cam-body [data-k="sim:s:jokerMode"]',
    'smooth');
  await page.waitForFunction(() => /skutočná rýchlosť po povrchu na \d+ %/
    .test(document.querySelector('#cam-body').textContent));
  const txt0 = await txt(page);
  assert.match(txt0, /obmedzuje os Z/);
  await page.selectOption('#cam-body [data-k="sim:s:jokerMode"]',
    'walls');
  await page.waitForFunction(() => !/skutočná rýchlosť po povrchu na/.test(
    document.querySelector('#cam-body').textContent));
  // the limits are adjustable: a faster Z screw lifts the speed
  await page.selectOption('#cam-body [data-k="sim:s:jokerMode"]',
    'smooth');
  await page.locator('#cam-body .sim-limits summary').click();
  await page.fill('#cam-body [data-k="sim:s:zRpm"]', '3000');
  await page.locator('#cam-body [data-k="sim:s:zRpm"]').blur();
  const pct0 = Number(/povrchu na (\d+) %/.exec(txt0)[1]);
  await page.waitForFunction((p0) => {
    const m = /povrchu na (\d+) %/.exec(document.querySelector(
      '#cam-body').textContent);
    return m && Number(m[1]) > p0;
  }, pct0);
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('export: a support in the way of a cut is reported; the pause '
  + 'before separating is a choice', async () => {
  const u = await open();
  const { page } = u;
  await page.fill('#cam-body [data-k="sim:s:supports"]', '610:60');
  await page.locator('#cam-body [data-k="sim:s:supports"]').blur();
  await page.waitForFunction(() => /prechádza podperou \(X 610\)/.test(
    document.querySelector('#cam-body').textContent));
  await page.fill('#cam-body [data-k="sim:s:supports"]', '1:10');
  await page.locator('#cam-body [data-k="sim:s:supports"]').blur();
  await page.waitForFunction(() => !/prechádza podperou/.test(
    document.querySelector('#cam-body').textContent));
  const t0 = await page.textContent('#cam-body .sim-time');
  await page.selectOption('#cam-body [data-k="sim:s:hold"]', '1');
  await page.waitForFunction((a) => document.querySelector(
    '#cam-body .sim-time').textContent !== a, t0);
  assert.equal(await page.inputValue('#cam-body [data-k="sim:s:hold"]'),
    '1');
  assert.match(await txt(page), /THC je pri profiloch vypnuté/);
  assert.deepEqual(u.errors, []);
  await u.close();
});
