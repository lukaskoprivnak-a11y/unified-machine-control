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

// Profile mode of Operation (the extra axes have their controls there)
const profileMode = async (u) => {
  await u.tab('prepare');
  await u.page.locator('#cam-body [data-mode=profile]').tap();
  await u.page.waitForSelector('#cam-body .mode-bar [data-mode=profile].sel');
  await u.tab('run');
  await u.page.waitForSelector('#view-run.profile-mode');
  await u.page.waitForSelector('#extra-axes .xa');
};
const names = (page, sel) => page.locator(sel).allTextContents();

test('machine without extra axes: nothing new on the screen', async () => {
  const u = await open(IPAD);
  await u.page.waitForSelector('#dro-axes .axis');
  assert.equal(await u.page.locator('#extra-axes').isHidden(), true);
  assert.equal(await u.page.locator('#dro-xa .axis').count(), 0);
  assert.equal(await u.page.locator('#settings-menu [data-sec=axes]').count(),
    0);
  await u.close();
});

test('operation: every axis is in the position panel under Z, with its '
  + 'Zero, and the marks are small', async () => {
  const u = await open(IPAD, { axes: 'machine' });
  const { page } = u;
  await page.waitForSelector('#dro-xa .xa-row');
  // X, Y, Z, then A, Posuv tyče, Stôl: names with accents, one panel
  assert.deepEqual(await names(page, '#view-run .dro .axis .k'),
    ['X', 'Y', 'Z', 'A+ A2', 'Posuv tyčepoloha neznáma', 'Stôl']);
  assert.match(await pos(page, 'stol'), /^0[.,]000/);
  assert.equal(await page.locator('#dro-xa [data-xa=zero]').count(), 3);
  // the unit of Stôl is mm, not degrees
  assert.match(await page.textContent('#dro-xa [data-xa-axis=stol] .xa-val'),
    /mm/);
  assert.doesNotMatch(await page.textContent(
    '#dro-xa [data-xa-axis=stol] .xa-val'), /°/);
  assert.match(await page.textContent('#dro-xa [data-xa-axis=a] .xa-val'),
    /°/);
  // no separate panel on the right any more
  assert.equal(await page.locator('.col-right > .extra-axes').count(), 0);
  // the position is unknown only for Posuv tyče, as a small mark
  assert.equal(await page.locator('#dro-xa .xa-mark.warn').count(), 1);
  const fs = await page.evaluate(() => parseFloat(getComputedStyle(
    document.querySelector('#dro-xa .xa-mark')).fontSize));
  assert.ok(fs <= 12, 'small mark');
  // Zero of Stôl
  await page.locator('#dro-xa [data-xa-axis=stol] [data-xa=zero]').tap();
  await page.waitForFunction(() => window.fake.calls.some((c) =>
    /CNC_AXIS_ZERO AXIS=stol/.test(JSON.stringify(c[1] || {}))));
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('operation: sheet mode keeps the extra axes folded away', async () => {
  const u = await open(IPAD, { axes: 'machine' });
  const { page } = u;
  await page.waitForSelector('#extra-axes details.xa-fold');
  assert.equal(await page.locator('#extra-axes details.xa-fold').evaluate(
    (d) => d.open), false);
  assert.equal(await page.locator('.xa-align').count(), 0);
  await u.close();
});

test('operation: manual move of the chosen axis, steps by the type, one '
  + 'row of − / +', async () => {
  const u = await open(IPAD, { axes: true });
  const { page } = u;
  await profileMode(u);
  assert.equal(await page.locator('#extra-axes .xa-pm').count(), 1);
  assert.match(await pos(page, 'a'), /^0[.,]000/);
  // the rotary axis: steps 0,1 / 1 / 10 / 90 degrees and the quarter turns
  assert.deepEqual(await names(page, '.xa-steps button'),
    ['0,1°', '1°', '10°', '90°']);
  assert.deepEqual(await names(page, '.xa-to button'),
    ['0°', '90°', '180°', '270°']);
  // the auxiliary linear axis: its own steps in mm and no quarter turns
  await page.locator('[data-xa=sel][data-name=feed]').tap();
  await page.waitForSelector('.xa[data-xa-axis=feed]');
  assert.deepEqual(await names(page, '.xa-steps button'),
    ['0,1', '1', '10']);
  assert.equal(await page.locator('.xa-to').count(), 0);
  assert.equal(await page.locator('.xa-align').count(), 0);
  await page.locator('[data-xa=sel][data-name=a]').tap();
  await raise(page, 200);
  await page.waitForFunction(() => !document.querySelector('.xa-guard'));
  await page.locator('.xa-steps [data-d="90"]').tap();
  await page.locator('[data-xa=jog][data-sign="1"]').tap();
  await page.waitForFunction(() => /^90[.,]000/.test(document
    .querySelector('[data-xa-pos=a]').textContent));
  await page.locator('[data-xa=goto][data-p="270"]').tap();
  await page.waitForFunction(() => /^270[.,]000/.test(document
    .querySelector('[data-xa-pos=a]').textContent));
  await page.locator('#dro-xa [data-xa-axis=a] [data-xa=zero]').tap();
  await page.waitForFunction(() => /^0[.,]000/.test(document
    .querySelector('[data-xa-pos=a]').textContent));
  // the auxiliary axis stays within its range: -1 from 0 is refused
  await page.locator('[data-xa=sel][data-name=feed]').tap();
  await page.locator('.xa-steps [data-d="1"]').tap();
  await page.locator('[data-xa=jog][data-sign="-1"]').tap();
  await page.waitForSelector('.xa-note');
  assert.match(await page.textContent('.xa-note'), /mimo rozsahu/);
  await page.locator('.xa-steps [data-d="10"]').tap();
  await page.locator('[data-xa=jog][data-sign="1"]').tap();
  await page.waitForFunction(() => /^10[.,]000/.test(document
    .querySelector('[data-xa-pos=feed]').textContent));
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('operation: a turn with the torch low is refused with the reason',
  async () => {
    const u = await open(IPAD, { axes: true });
    const { page } = u;
    await profileMode(u);
    // the torch at Z 30: below the highest point of the bar (155)
    await page.waitForSelector('.xa-guard.warn');
    assert.match(await page.textContent('.xa-guard'), /otáčanie sa odmietne/);
    await page.locator('.xa-steps [data-d="10"]').tap();
    await page.locator('[data-xa=jog][data-sign="1"]').tap();
    await page.waitForSelector('.xa-note');
    assert.match(await page.textContent('.xa-note'), /horák je nízko/);
    assert.match(await pos(page, 'a'), /^0[.,]000/, 'it did not turn');
    await u.close();
  });

test('operation: without a login a move asks for the PIN and sends nothing',
  async () => {
    const u = await open(IPAD, { axes: true, admin: false });
    const { page } = u;
    await page.waitForSelector('#extra-axes');
    await page.locator('#extra-axes summary').tap();
    await page.locator('[data-xa=sel][data-name=feed]').tap();
    await page.locator('.xa-steps [data-d="10"]').tap();
    await page.locator('[data-xa=jog][data-sign="1"]').tap();
    await page.waitForSelector('#kp-keys');
    const calls = await page.evaluate(() => window.fake.calls.filter((c) =>
      /CNC_AXIS/.test(JSON.stringify(c[1] || {}))).length);
    assert.equal(calls, 0);
    await u.close();
  });

test('operation: levelling the jaw by two touches, only in Profile mode',
  async () => {
    const u = await open(IPAD, { axes: true });
    const { page } = u;
    await profileMode(u);
    await raise(page, 200);
    assert.match(await page.textContent('.xa-align summary'),
      /Zarovnanie jokla dotykom/);
    await page.locator('.xa-align summary').tap();
    await page.locator('[data-xa=calc]').isDisabled();
    assert.equal(await page.locator('[data-xa=apply]').isDisabled(), true);
    await page.locator('[data-xa=touch][data-mode=align1]').tap();
    await page.waitForFunction(() => /Y 290[.,]0/.test(document
      .querySelector('.xa-align').textContent));
    await page.locator('[data-xa=touch][data-mode=align2]').tap();
    await page.waitForFunction(() => /Y 310[.,]0/.test(document
      .querySelector('.xa-align').textContent));
    await page.locator('[data-xa=calc]').tap();
    await page.waitForFunction(() =>
      /Sklon 3[.,]000°, korekcia −?-?3[.,]000°/.test(document
        .querySelector('.xa-res') ? document.querySelector('.xa-res')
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
    await b.page.waitForSelector('#dro-xa .xa-row');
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

const REC = { v: 1, type: 'profile', kind: 'tube', qty: 12, material: 'S235',
  id: 'p1', name: 'rura_40x2', saved: '2026-12-24', profile: { length: 500,
    lengthShort: 460, ends: [{ angle: 45, azimuth: 0 }, { angle: 0,
      azimuth: 0 }], holes: [], od: 40, wall: 2, uncertain: [] },
  reserved: {} };
const CFG = { stepper_x: { position_max: 3000 },
  stepper_y: { position_max: 1500 }, stepper_z: { position_max: 300 } };

for (const size of SIZES) {
  test('operation, Profile mode, ' + size.width + '×' + size.height
    + ': nothing clipped, feed and torch in view, one time and stage, '
    + 'slider in view', async () => {
    const u = await open(size, { axes: 'machine', settings: CFG,
      db: { step_profiles: { v: 1, list: [REC] } } });
    const { page } = u;
    await profileMode(u);
    await page.waitForSelector('#profile-run canvas.sim-cv');
    const r = await page.evaluate(() => {
      const box = (s) => {
        const e = document.querySelector(s);
        if (!e) return null;
        const b = e.getBoundingClientRect();
        return { l: b.left, t: b.top, r: b.right, b: b.bottom };
      };
      const txt = document.querySelector('#profile-run').innerText;
      return { vw: innerWidth, vh: innerHeight,
        sw: document.documentElement.scrollWidth,
        right: box('.col-right'), feed: box('#feed-val'),
        tiles: box('#tool-tiles'), slider: box('#profile-run .sim-slider'),
        cycle: box('.cycle'), cv: box('#profile-run canvas.sim-cv'),
        estop: box('#btn-estop'), xa: box('#extra-axes'),
        clocks: (txt.match(/\d\d:\d\d \/ \d\d:\d\d/g) || []).length,
        stages: (txt.match(/Etapa 1\/3 · rez 0/g) || []).length };
    });
    assert.ok(r.sw <= r.vw, 'no sideways overflow ' + r.sw + ' ' + r.vw);
    assert.equal(r.clocks, 1, 'the time is shown once');
    assert.equal(r.stages, 1, 'the stage is shown once');
    assert.ok(r.xa.r <= r.vw && r.xa.l >= 0, 'axes controls inside');
    assert.ok(r.estop.t >= 0 && r.estop.b < 100, 'E-STOP at the top');
    if (size.width > size.height) {
      // landscape: the right column holds everything without scrolling
      assert.ok(r.feed.b <= r.right.b, 'feed override in view');
      assert.ok(r.tiles.b <= r.right.b + 1, 'torch panel in view');
      // the slider is above START / PAUSE / STOP and the picture is big
      assert.ok(r.slider.b <= r.cycle.t, 'slider in view');
      // (the panel of burning takes its rows: 150 is the least of the CSS)
      assert.ok(r.cv.b - r.cv.t >= 150,
        'picture ' + (r.cv.b - r.cv.t));
    } else {
      assert.ok(r.cv.b - r.cv.t >= 240, 'picture');
    }
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

test('START notice: axis A set (burning blocked on a real machine until the '
  + 'administrator allows it) and not '
  + 'set (button to Settings → Axes)', async () => {
  const a = await open(IPAD, { axes: 'machine', settings: CFG,
    db: { step_profiles: { v: 1, list: [REC] } } });
  await profileMode(a);
  await a.page.waitForSelector('#profile-run .sim-banner');
  const txt = await a.page.textContent('#profile-run .sim-banner');
  assert.match(txt, /Na skutočnom stroji je pálenie profilov zablokované, kým ho Správca nepovolí/);
  assert.equal(await a.page.locator('#profile-run [data-cam=goto-axes]')
    .count(), 0);
  await a.close();
  const b = await open(IPAD, { settings: CFG,
    db: { step_profiles: { v: 1, list: [REC] } } });
  await b.tab('prepare');
  await b.page.locator('#cam-body [data-mode=profile]').tap();
  await b.page.waitForSelector('#cam-body .mode-bar [data-mode=profile].sel');
  await b.tab('run');
  await b.page.waitForSelector('#profile-run .sim-banner');
  const txt2 = await b.page.textContent('#profile-run .sim-banner');
  assert.match(txt2, /Najprv nastav otočnú os/);
  assert.doesNotMatch(txt2, /Os A je nastavená/);
  await b.page.locator('#profile-run [data-cam=goto-axes]').tap();
  await b.page.waitForSelector('#btn-axes-add');
  await b.close();
});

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

test('settings: the axis A test on the table turns only A, by the chosen '
  + 'angle, without any other move', async () => {
  const u = await open(IPAD, { axes: true, settings: CFG });
  const { page } = u;
  await u.tab('settings');
  await page.locator('#settings-menu [data-sec=axes]').tap();
  await page.waitForSelector('[data-xa=bench][data-angle="45"]');
  assert.match(await page.textContent('.xa-bench'), /\+45°/);
  await page.locator('[data-xa=bench][data-angle="-10"]').tap();
  await page.waitForFunction(() => window.fake.calls.some((c) =>
    c[0] === 'printer.gcode.script'
    && c[1].script === 'CNC_AXIS_TEST AXIS=a ANGLE=-10'));
  const sent = await page.evaluate(() => window.fake.calls.filter((c) =>
    c[0] === 'printer.gcode.script').map((c) => c[1].script));
  assert.ok(sent.every((s) => /^CNC_AXIS_TEST AXIS=a ANGLE=/.test(s)),
    'nothing else was sent: ' + sent.join('|'));
  assert.equal(await page.evaluate(() => window.fakeStatus['cnc_axis a']
    .position), -10);
  assert.deepEqual(u.errors, []);
  await u.close();
});
