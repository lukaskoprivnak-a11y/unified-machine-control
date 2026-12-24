// Studio in a browser: the extra axes (rotary A, auxiliary) in Operation
// and Settings
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

async function open(size, opt) {
  const ctx = await browser.newContext({ hasTouch: true, viewport: size });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeApi, Object.assign({ admin: true }, opt));
  await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=settings]');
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

const SIZES = [{ width: 820, height: 1180 }, { width: 1180, height: 820 },
  { width: 1280, height: 1024 }];
const IPAD = SIZES[1];
const pos = (page, name) => page.textContent('[data-xa-pos=' + name + ']');
const raise = (page, z) => page.evaluate((v) => {
  window.fakeStatus.toolhead.position = [10, 20, v, 0];
  window.fakeStatus['cnc_axis a'].torch_z = v;
  window.fake.notify('notify_status_update', [{ toolhead:
    window.fakeStatus.toolhead, 'cnc_axis a': window.fakeStatus['cnc_axis a']
  }, 1]);
}, z);

test('machine without extra axes: nothing new on the screen', async () => {
  const u = await open(IPAD);
  await u.page.waitForSelector('#dro-axes .axis');
  assert.equal(await u.page.locator('#extra-axes').isHidden(), true);
  assert.equal(await u.page.locator('#settings-menu [data-sec=axes]').count(),
    0);
  await u.close();
});

test('operation: only the axes that are set up, position, Zero, moves',
  async () => {
    const u = await open(IPAD, { axes: true });
    const { page } = u;
    await page.waitForSelector('#extra-axes .xa');
    assert.equal(await page.locator('#extra-axes .xa').count(), 2);
    assert.match(await pos(page, 'a'), /^0[.,]000°/);
    // the rotary axis has its steps 0,1 / 1 / 10 / 90 and the quarter turns
    const rot = await page.locator('[data-xa-axis=a] .xa-jog button')
      .allTextContents();
    assert.deepEqual(rot, ['−90°', '−10°', '−1°', '−0,1°', '+0,1°', '+1°',
      '+10°', '+90°']);
    assert.deepEqual(await page.locator('[data-xa-axis=a] .xa-to button')
      .allTextContents(), ['0°', '90°', '180°', '270°']);
    // the auxiliary linear axis has its own steps and no quarter turns
    assert.equal(await page.locator('[data-xa-axis=feed] .xa-to').count(), 0);
    await raise(page, 200);
    await page.waitForSelector('.xa-guard.ok');
    await page.locator('[data-xa-axis=a] [data-d="90"]').tap();
    await page.waitForFunction(() => /^90[.,]000/.test(document
      .querySelector('[data-xa-pos=a]').textContent));
    await page.locator('[data-xa-axis=a] [data-xa=goto][data-p="270"]').tap();
    await page.waitForFunction(() => /^270[.,]000/.test(document
      .querySelector('[data-xa-pos=a]').textContent));
    await page.locator('[data-xa-axis=a] [data-xa=zero]').tap();
    await page.waitForFunction(() => /^0[.,]000/.test(document
      .querySelector('[data-xa-pos=a]').textContent));
    // the auxiliary axis stays within its range: -1 from 0 is refused
    await page.locator('[data-xa-axis=feed] [data-d="-1"]').tap();
    await page.waitForSelector('[data-xa-axis=feed] .xa-note');
    assert.match(await page.textContent('[data-xa-axis=feed] .xa-note'),
      /mimo rozsahu/);
    await page.locator('[data-xa-axis=feed] [data-d="10"]').tap();
    await page.waitForFunction(() => /^10[.,]000/.test(document
      .querySelector('[data-xa-pos=feed]').textContent));
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('operation: a turn with the torch low is refused with the reason',
  async () => {
    const u = await open(IPAD, { axes: true });
    const { page } = u;
    await page.waitForSelector('#extra-axes .xa');
    // the torch at Z 30: below the highest point of the bar (155)
    await page.waitForSelector('.xa-guard.warn');
    assert.match(await page.textContent('.xa-guard'), /otáčanie sa odmietne/);
    await page.locator('[data-xa-axis=a] [data-d="10"]').tap();
    await page.waitForSelector('[data-xa-axis=a] .xa-note');
    assert.match(await page.textContent('[data-xa-axis=a] .xa-note'),
      /horák je nízko/);
    assert.match(await pos(page, 'a'), /^0[.,]000/, 'it did not turn');
    await u.close();
  });

test('operation: without a login a move asks for the PIN and sends nothing',
  async () => {
    const u = await open(IPAD, { axes: true, admin: false });
    const { page } = u;
    await page.waitForSelector('#extra-axes .xa');
    await page.locator('[data-xa-axis=feed] [data-d="10"]').tap();
    await page.waitForSelector('#kp-keys');
    const calls = await page.evaluate(() => window.fake.calls.filter((c) =>
      /CNC_AXIS/.test(JSON.stringify(c[1] || {}))).length);
    assert.equal(calls, 0);
    await u.close();
  });

test('operation: levelling the joker by two touches', async () => {
  const u = await open(IPAD, { axes: true });
  const { page } = u;
  await page.waitForSelector('#extra-axes .xa');
  await raise(page, 200);
  await page.locator('[data-xa-axis=a] .xa-align summary').tap();
  await page.locator('[data-xa=calc]').isDisabled();
  assert.equal(await page.locator('[data-xa=apply]').isDisabled(), true);
  await page.locator('[data-xa=touch][data-mode=align1]').tap();
  await page.waitForFunction(() => /Y 290[.,]0/.test(document
    .querySelector('.xa-align').textContent));
  await page.locator('[data-xa=touch][data-mode=align2]').tap();
  await page.waitForFunction(() => /Y 310[.,]0/.test(document
    .querySelector('.xa-align').textContent));
  await page.locator('[data-xa=calc]').tap();
  await page.waitForFunction(() => /Sklon 3[.,]000°, korekcia −?-?3[.,]000°/
    .test(document.querySelector('.xa-res') ? document.querySelector('.xa-res')
      .textContent : ''));
  await page.locator('[data-xa=apply]').tap();
  await page.locator('.modal-back [data-a="1"]').tap();
  await page.waitForFunction(() => /^-3[.,]000/.test(document
    .querySelector('[data-xa-pos=a]').textContent));
  assert.match(await page.textContent('.xa-res'), /Zarovnané/);
  await u.close();
});

for (const size of SIZES) {
  test('operation: E-STOP, START, PAUSE and STOP keep their place with '
    + 'extra axes (' + size.width + '×' + size.height + ')', async () => {
    const ids = ['#btn-estop', '#btn-start', '#btn-pause', '#btn-stop'];
    const box = (page) => page.evaluate((list) => list.map((id) => {
      const b = document.querySelector(id).getBoundingClientRect();
      return [id, Math.round(b.left), Math.round(b.top), Math.round(b.width),
        Math.round(b.height)];
    }), ids);
    const a = await open(size);
    await a.page.waitForSelector('#dro-axes .axis');
    const plain = await box(a.page);
    await a.close();
    const b = await open(size, { axes: true });
    await b.page.waitForSelector('#extra-axes .xa');
    const withAxes = await box(b.page);
    assert.deepEqual(withAxes, plain);
    // and they are whole and on the screen
    for (const [, l, tp, w, h] of withAxes) {
      assert.ok(l >= 0 && w > 40 && h > 40, 'visible');
      void tp;
    }
    await b.close();
  });
}

test('settings: the geometry of axis A is saved by the core and the gear '
  + 'is calibrated by reality', async () => {
  const u = await open(IPAD, { axes: true,
    settings: { 'manual_stepper a': { rotation_distance: 120 } } });
  const { page } = u;
  const uploads = [];
  await page.route('**/server/files/config/**', (r) => r.fulfill({
    status: 200, contentType: 'text/plain', body: '[mcu]\nserial: x\n\n'
      + '[manual_stepper a]\nstep_pin: p1\nrotation_distance: 120\n' }));
  await page.route('**/server/files/upload', (r) => {
    uploads.push(r.request().postData() || '');
    r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await u.tab('settings');
  await page.locator('#settings-menu [data-sec=axes]').tap();
  await page.waitForSelector('[data-xa-geo=axis_y]');
  await page.fill('[data-xa-geo=axis_height]', '110,5');
  await page.locator('[data-xa=geo-save]').tap();
  await page.waitForFunction(() => window.fake.calls.some((c) =>
    c[0] === 'printer.gcode.script' && /CNC_AXIS_GEOMETRY AXIS=a.*HEIGHT=110\.5/
      .test(c[1].script)));
  // calibration: asked 90, really 88 -> a shorter distance per motor turn
  await page.fill('[data-xa-cal=real]', '88');
  await page.locator('[data-xa=cal-turn]').tap();
  await page.waitForFunction(() => /Nové: 117[.,]3333/.test(document
    .querySelector('#settings-rows').textContent));
  await page.locator('[data-xa=cal-save]').tap();
  await page.locator('.modal-back [data-a="1"]').tap();
  await page.waitForFunction(() => document.querySelector('.modal-back'));
  await page.locator('.modal-back [data-a="0"]').tap();     // no restart now
  assert.equal(uploads.length, 1);
  assert.match(uploads[0], /rotation_distance: 117\.3333/);
  assert.ok(!/rotation_distance: 120/.test(uploads[0]));
  assert.match(uploads[0], /serial: x/, 'the rest of the config is kept');
  const copies = await page.evaluate(() => window.fake.calls.filter((c) =>
    c[0] === 'server.files.copy').length);
  assert.equal(copies, 1, 'a backup first');
  assert.deepEqual(u.errors, []);
  await u.close();
});
