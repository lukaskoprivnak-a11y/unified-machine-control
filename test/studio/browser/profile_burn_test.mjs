// Studio in a browser: burning a bar by stages (Operation, Profile mode,
// simulated machine): checks, dry run, push by hand, touch, next stage
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';

const REC = { v: 1, type: 'profile', kind: 'tube', qty: 12,
  material: 'S235', id: 'p1', name: 'rura_40x2', saved: '2026-12-24',
  profile: { length: 500, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [{ d: 10, pos: 250, azimuth: 0, through: false }], od: 40,
    wall: 2, uncertain: [] }, reserved: {} };
const CFG = { stepper_x: { position_max: 3000 },
  stepper_y: { position_max: 1500 }, stepper_z: { position_max: 300 } };
const SIZES = [{ width: 1180, height: 820 }, { width: 1280, height: 1024 },
  { width: 1920, height: 1080 }];

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

async function open(size, opt) {
  const ctx = await browser.newContext({ hasTouch: true,
    viewport: size || SIZES[0] });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const uploads = [];
  await page.route('**/server/files/upload', (r) => {
    uploads.push(r.request().postData() || '');
    r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.addInitScript((v) => localStorage.setItem(
    'unimo-studio-settings', JSON.stringify({ view3d: v })), 'on');
  await page.addInitScript(fakeApi, Object.assign({ admin: true,
    axes: 'machine', sim: true, settings: CFG,
    db: { step_profiles: { v: 1, list: [(opt && opt.rec) || REC] } } },
    opt));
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
  await page.locator('#cam-body [data-mode=profile]').tap();
  await page.waitForSelector('#cam-body .mode-bar [data-mode=profile].sel');
  await tab('run');
  await page.waitForSelector('#profile-run [data-burn]');
  await page.waitForSelector('#view-run.profile-mode #plive-cv');
  return { page, tab, errors, uploads, close: () => ctx.close() };
}

const push = (page, state, extra) => page.evaluate(([s, x]) => {
  const ps = window.fakeStatus.print_stats;
  ps.state = s;
  window.fakeStatus.virtual_sdcard = Object.assign(
    window.fakeStatus.virtual_sdcard, x || {});
  window.fake.notify('notify_status_update', [{ print_stats: ps,
    virtual_sdcard: window.fakeStatus.virtual_sdcard }, 1]);
}, [state, extra]);

const burnTxt = (page) => page.textContent('#profile-run [data-burn]');
const START = '#btn-start';
const DRY = '#btn-dry';
const RUNNING = () => /Rez \d+\/\d+/.test(document.querySelector(
  '#profile-run [data-burn]').textContent);
// all the conditions open by a tap on the narrow line
const conditions = async (page) => {
  if (!await page.locator('#profile-run .pstrip-list').count()) {
    await page.locator('#profile-run [data-burn-act=checks]').tap();
  }
  await page.waitForSelector('#profile-run .pstrip-list li');
};
const touched = (page) => page.evaluate(() => {
  window.fakeStatus['cnc_axis a'].height_touched = true;
  window.fake.notify('notify_status_update', [{ 'cnc_axis a':
    window.fakeStatus['cnc_axis a'] }, 1]);
});

test('burn: the line shows the first condition and its button; START goes',
  async () => {
    const u = await open();
    const { page } = u;
    assert.match(await burnTxt(page), /Výška tyče zmeraná dotykom/);
    assert.equal(await page.locator('#profile-run .ps-go').count(), 1);
    await conditions(page);
    assert.equal(await page.locator('.burn-checks li.bad').count(), 1);
    assert.equal(await page.isDisabled(START), true);
    assert.equal(await page.isDisabled(DRY), true);
    await touched(page);
    await page.waitForFunction(() => !document.querySelector(
      '.burn-checks li.bad'));
    assert.equal(await page.isDisabled(DRY), false);
    // a new program: the dry run is offered first
    assert.match(await burnTxt(page), /najprv Suchý beh/);
    assert.equal(await page.locator('#profile-run [data-burn-act=start]')
      .count(), 0, 'one START only');
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('burn: a joker hole that cannot be burned blocks START and says why',
  async () => {
    const rect = { v: 1, type: 'profile', kind: 'rect', qty: 2,
      material: 'S235', id: 'p2', name: 'jokel', saved: '2026-12-25',
      profile: { length: 500, lengthShort: null,
        ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
        holes: [{ d: 10, pos: 250, azimuth: 45, through: false }], w: 60,
        h: 40, wall: 2, rOuter: 0, rInner: 0, sideAzimuth: 0,
        uncertain: [] }, reserved: {} };
    const u = await open(SIZES[0], { rec: rect });
    const { page } = u;
    await touched(page);
    await conditions(page);
    await page.waitForFunction(() => /azimut nie je kolmý/.test(
      document.querySelector('[data-burn]').textContent));
    assert.equal(await page.isDisabled(START), true);
    assert.equal(await page.isDisabled(DRY), true);
    await u.close();
  });

test('burn: a real machine without the permission says why', async () => {
  const u = await open(SIZES[0], { sim: false });
  assert.match(await burnTxt(u.page), /pálenie profilov zablokované/);
  await u.close();
});

test('burn: stage by stage with the push, touch and the dry run', async () => {
  const u = await open();
  const { page } = u;
  await touched(page);
  await page.waitForFunction(() => /najprv Suchý beh/.test(document
    .querySelector('[data-burn]').textContent));
  await page.locator(DRY).tap();
  await page.waitForFunction(RUNNING);
  assert.equal(u.uploads.length, 1);
  assert.match(u.uploads[0], /UNIMO-PROFILE/);
  assert.match(u.uploads[0], /"dry":true/);
  assert.ok(!/^M3$/m.test(u.uploads[0]), 'the dry run has no torch');
  const started = await page.evaluate(() => window.fake.calls.filter((c) =>
    c[0] === 'printer.gcode.script' && /SDCARD_PRINT_FILE/.test(c[1].script))
    .map((c) => c[1].script));
  assert.deepEqual(started, ['SDCARD_PRINT_FILE FILENAME="profil_1_dry_s1.nc"']);
  await push(page, 'printing', { file_position: 500, file_size: 1000 });
  await push(page, 'complete');
  await page.waitForSelector('.burn-push');
  assert.match(await page.textContent('.burn-push'),
    /Posuň tyč ručne dovnútra o \d[\d\s.,]*mm/);
  await page.locator('[data-burn-act=pushed]').tap();
  await page.waitForSelector('[data-burn-act=touch]');
  await page.locator('[data-burn-act=touch]').tap();
  await page.waitForSelector('[data-burn-act=accept]');
  const calls = await page.evaluate(() => window.fake.calls.filter((c) =>
    c[0] === 'printer.gcode.script').map((c) => c[1].script));
  assert.ok(calls.some((s) => /CNC_AXIS_TOUCH AXIS=a MODE=axis/.test(s)));
  await page.locator('[data-burn-act=accept]').tap();
  await page.waitForFunction(() => /Etapa 2\/3/.test(document
    .querySelector('[data-burn]').textContent));
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('burn: interrupted stage continues from the start of the cut',
  async () => {
    const u = await open();
    const { page } = u;
    await touched(page);
    await page.waitForFunction(() => /najprv Suchý beh/.test(document
      .querySelector('[data-burn]').textContent));
    await page.locator(START).tap();
    await page.waitForFunction(RUNNING);
    // the position of the machine: inside the 3rd cut of the program
    const body = u.uploads[0].split('\r\n\r\n')[1];
    const third = body.split('; cut:').slice(0, 3).join('; cut:').length;
    assert.ok(third > 0);
    await push(page, 'printing', { file_position: third + 40,
      file_size: body.length });
    await push(page, 'error');
    await page.waitForSelector('[data-burn-act=resume]');
    await page.locator('[data-burn-act=resume]').tap();
    await page.waitForFunction(RUNNING);
    assert.equal(u.uploads.length, 2);
    assert.match(u.uploads[1], /"resume":2/);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

for (const size of SIZES) {
  test('burn: the panel fits ' + size.width + 'x' + size.height, async () => {
    const u = await open(size);
    const ok = await u.page.evaluate(() => {
      const r = document.querySelector('#profile-run [data-burn]')
        .getBoundingClientRect();
      return r.width > 200 && r.right <= window.innerWidth + 1;
    });
    assert.ok(ok);
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

test('burn: a missing torch row names the part, material and wall and '
  + 'opens the table', async () => {
  const rec = JSON.parse(JSON.stringify(REC));
  rec.material = 'titán';
  const u = await open(SIZES[0], { rec });
  const { page } = u;
  await touched(page);
  await page.waitForFunction(() => /V tabuľke horáka chýba riadok/.test(
    document.querySelector('#profile-run [data-burn]').textContent));
  const txt = await burnTxt(page);
  assert.match(txt, /rura_40x2/);
  assert.match(txt, /titán/);
  assert.match(txt, /2 mm/);
  assert.equal(await page.isDisabled(START), true);
  await page.locator('#profile-run [data-burn-act=torch]').tap();
  await page.waitForSelector('#cam-body .pp-torch');
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('burn: the top bar shows the material and the wall of the profile',
  async () => {
    const u = await open();
    await u.page.waitForFunction(() => /^S235 2 mm$/.test(document
      .querySelector('#hdr-material').textContent));
    await u.close();
  });

const editTorch = async (u, row, field, value) => {
  const { page } = u;
  await u.tab('prepare');
  await page.locator('#cam-body [data-sub=torch]').tap();
  await page.waitForSelector('#cam-body .pp-torch');
  const k = '#cam-body [data-k="pp:t:' + row + ':' + field + '"]';
  await page.fill(k, value);
  await page.locator(k).dispatchEvent('change');
  await u.tab('run');
};

test('burn: a changed torch table is used at once (the error)', async () => {
  const rec = JSON.parse(JSON.stringify(REC));
  rec.material = 'S355';
  const u = await open(SIZES[0], { rec });
  const { page } = u;
  await touched(page);
  await page.waitForFunction(() => /najprv Suchý beh/.test(document
    .querySelector('[data-burn]').textContent));
  // the row no longer fits the wall: the error is there without a reload
  await editTorch(u, 3, 'to', '1');
  await page.waitForFunction(() => /V tabuľke horáka chýba riadok/.test(
    document.querySelector('#profile-run [data-burn]').textContent));
  assert.equal(await page.isDisabled(START), true);
  await editTorch(u, 3, 'to', '4');
  await page.waitForFunction(() => /najprv Suchý beh/.test(document
    .querySelector('[data-burn]').textContent));
  assert.equal(await page.isDisabled(DRY), false);
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('burn: a changed feed is in the program that is sent', async () => {
  const u = await open();
  const { page } = u;
  await touched(page);
  await page.waitForFunction(() => /najprv Suchý beh/.test(document
    .querySelector('[data-burn]').textContent));
  await editTorch(u, 0, 'feed', '1234');
  await page.waitForFunction(() => /najprv Suchý beh/.test(document
    .querySelector('[data-burn]').textContent));
  await page.locator(START).tap();
  await page.waitForFunction(RUNNING);
  assert.match(u.uploads[0], /F=1234/);
  assert.deepEqual(u.errors, []);
  await u.close();
});
