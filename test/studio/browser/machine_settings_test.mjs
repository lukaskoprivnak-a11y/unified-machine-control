// Studio in a browser: Settings -> Machine (profile, model, export/import)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';
import { bigModelGlb } from '../glb_fixture.mjs';

let srv;
let browser;
let dir;
before(async () => {
  srv = await serve();
  browser = await launch({ gl: true });
  dir = await mkdtemp(join(tmpdir(), 'unimo-mp-'));
});
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

async function open(size, db) {
  const ctx = await browser.newContext({ hasTouch: true, acceptDownloads: true,
    viewport: size || { width: 1280, height: 1024 } });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeApi, { admin: true, db: db || {} });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=settings]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  if (await page.locator('#btn-menu').isVisible()) {
    await page.locator('#btn-menu').tap();
  }
  await page.locator('#tabs [data-tab=settings]').tap();
  await page.locator('#settings-menu [data-sec=machine]').tap();
  await page.waitForSelector('#set-machine-profile [data-mp=save]');
  return { page, errors, close: () => ctx.close() };
}

test('a model of 70 000 triangles is uploaded, made simple, nodes found',
  async () => {
    const u = await open();
    const f = join(dir, 'big.glb');
    await writeFile(f, bigModelGlb());
    await u.page.setInputFiles('#mp-model', f);
    await u.page.waitForSelector('#set-machine-profile select[data-p='
      + '"nodes.x"]');
    const sel = await u.page.$$eval('#set-machine-profile [data-p^=nodes]',
      (s) => s.map((x) => x.dataset.p + '=' + x.value));
    assert.deepEqual(sel, ['nodes.x=os_X', 'nodes.y=os_Y', 'nodes.z=os_Z',
      'nodes.a=os_A']);
    const info = await u.page.textContent('#set-machine-profile');
    assert.match(info, /Model: \d+ trojuholn/);
    const tris = await u.page.evaluate(() => {
      const m = window.fake.db.machine_model;
      return m && m.nodes.length;
    });
    assert.ok(tris > 5);
    const size = await u.page.evaluate(() => JSON.stringify(
      window.fake.db.machine_model).length);
    assert.ok(size < 500000, 'size ' + size);
    await u.page.locator('[data-mp=save]').tap();
    await u.page.waitForFunction(() => window.fake.db.machine_profile
      && window.fake.db.machine_profile.model);
    const p = await u.page.evaluate(() => window.fake.db.machine_profile);
    assert.equal(p.model.nodes.a, 'os_A');
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('wrong values are named and cannot be saved; import reads a profile',
  async () => {
    const u = await open();
    await u.page.fill('[data-p="axes.x.max"]', '-5');
    await u.page.waitForFunction(() => /Os X/.test(document.querySelector(
      '#set-machine-profile .mp-status').textContent));
    assert.ok(await u.page.locator('[data-mp=save]').isDisabled());
    await u.page.evaluate(() => document.activeElement.blur());
    const f = join(dir, 'm.json');
    await writeFile(f, JSON.stringify({ unimo: 'machine-profile',
      profile: { name: 'Druhý stroj', axes: { a: null },
        chuck: null } }));
    await u.page.setInputFiles('#mp-import', f);
    await u.page.waitForFunction(() => document.querySelector(
      '[data-p=name]').value === 'Druhý stroj');
    assert.equal(await u.page.locator('[data-p="chuck.on"]').count(), 0);
    await u.page.locator('[data-mp=save]').tap();
    await u.page.waitForFunction(() => window.fake.db.machine_profile
      && window.fake.db.machine_profile.axes.a === null);
    assert.deepEqual(u.errors, []);
    await u.close();
  });
