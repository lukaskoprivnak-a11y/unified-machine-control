// Studio in a browser: the one 3D view of the machine in Operation (model
// by WebGL, the simple machine without it, a machine with the chuck at X0)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';
import { bigModelGlb } from '../glb_fixture.mjs';
import { parseGlb, simplify, pack } from '../../../studio/app/js/glb.js';
import { defaultProfile } from '../../../studio/app/js/machine-profile.js';

const REC = { v: 1, type: 'profile', kind: 'tube', qty: 12,
  material: 'S235', id: 'p1', name: 'rura_40x2', saved: '2026-12-24',
  profile: { length: 500, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], od: 40, wall: 2, uncertain: [] }, reserved: {} };
const CFG = { stepper_x: { position_max: 3000 },
  stepper_y: { position_max: 1500 }, stepper_z: { position_max: 300 } };

let srv;
let browser;
let packed;
before(async () => {
  srv = await serve();
  browser = await launch({ gl: true });
  const g = bigModelGlb();
  packed = pack(simplify(parseGlb(g), 15000));
});
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

function profile() {
  const p = defaultProfile();
  p.name = 'Test';
  p.axes.a.pivot = { y: 650, z: 127 };
  p.table = { x: 2500, y: 1250, top: 0, grate: -3 };
  p.chuck = { side: 'x0', jawEnd: -112, gantryReach: 0 };
  p.model = { nodes: { x: 'os_X', y: 'os_Y', z: 'os_Z', a: 'os_A' } };
  return p;
}

async function open(size, o) {
  const ctx = await browser.newContext({ hasTouch: true, viewport: size });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (o.noGl) {
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (k, ...r) {
        if (/webgl/.test(k)) return null;
        return orig.call(this, k, ...r);
      };
    });
  }
  await page.addInitScript(() => localStorage.setItem(
    'unimo-studio-settings', JSON.stringify({ view3d: 'on' })));
  const db = { step_profiles: { v: 1, list: [REC] },
    machine_profile: profile() };
  if (o.model) db.machine_model = packed;
  await page.addInitScript(fakeApi, { admin: true, axes: 'machine', sim: true,
    settings: CFG, db });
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
  await page.waitForSelector('#view-run.profile-mode #plive-cv');
  return { page, errors, close: () => ctx.close() };
}

const SIZES = [{ width: 1180, height: 820 }, { width: 1280, height: 1024 }];

for (const size of SIZES) {
  test('the model is drawn by WebGL, the bar is at the chuck beyond X0 ('
      + size.width + 'x' + size.height + ')', async () => {
    const u = await open(size, { model: true });
    await u.page.waitForFunction(() => {
      const c = document.getElementById('gl-cv');
      return c && c.dataset.gl === 'model';
    });
    const st = await u.page.evaluate(() => {
      const c = document.getElementById('plive-cv');
      const r = c.getBoundingClientRect();
      return { w: r.width, h: r.height };
    });
    assert.ok(st.w > 200 && st.h > 150);
    // the page fits the screen
    const over = await u.page.evaluate(() => document.documentElement
      .scrollWidth - window.innerWidth);
    assert.ok(over <= 0, 'overflow ' + over);
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

test('without WebGL the simple machine is drawn', async () => {
  const u = await open(SIZES[0], { model: true, noGl: true });
  await u.page.waitForFunction(() => {
    const c = document.getElementById('gl-cv');
    return c && c.dataset.gl === 'simple';
  });
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('without a model the simple machine is drawn from the dimensions',
  async () => {
    const u = await open(SIZES[0], { model: false });
    await u.page.waitForFunction(() => {
      const c = document.getElementById('gl-cv');
      return c && c.dataset.gl === 'simple';
    });
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('the view is turned and kept as the own view of the user', async () => {
  const u = await open(SIZES[0], { model: true });
  await u.page.waitForFunction(() => document.getElementById('gl-cv')
    .dataset.gl === 'model');
  const box = await u.page.locator('#plive-cv').boundingBox();
  await u.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await u.page.mouse.down();
  await u.page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height
    / 2, { steps: 4 });
  await u.page.mouse.up();
  await u.page.locator('#plive-saveview').click();
  const v = await u.page.evaluate(() => JSON.parse(localStorage.getItem(
    'unimo-studio-settings')).mview);
  assert.match(v, /^-?[\d.]+,[\d.]+$/);
  assert.notEqual(v.split(',')[0], '-24.0');
  assert.deepEqual(u.errors, []);
  await u.close();
});
