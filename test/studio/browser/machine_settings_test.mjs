// Studio in a browser: Settings -> Machine only READS machine.cfg (every
// value with its section and key), keeps the model, offers the move of the
// old dimensions to the administrator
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

async function open(opt) {
  const ctx = await browser.newContext({ hasTouch: true, acceptDownloads: true,
    viewport: { width: 1280, height: 1024 } });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeApi, Object.assign({ admin: true, axes:
    'machine' }, opt || {}));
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
  await page.waitForSelector('#set-machine-profile h3');
  return { page, errors, close: () => ctx.close() };
}

test('every value is read from machine.cfg and shows its section and key',
  async () => {
    const u = await open({ machine: {
      table: { size_x: 3333, size_y: 1777, grate_z: -4, safe_z: 7 },
      chuck: { side: 'left', axis_y: 411, axis_z: 99, jaw_end: -150,
        work_min_x: 12, work_max_x: 3300, collision_check: false },
      stops: [{ edge: 'y0', position: 701 }, { edge: 'x0', position: 333 }] } });
    const rows = await u.page.$$eval('#set-machine-profile .mp-values tr',
      (r) => r.map((x) => [...x.children].map((c) => c.textContent.trim())
        .join('|')));
    const has = (v, s, k) => assert.ok(rows.some((r) => r.includes('|' + v
      + '|') && r.endsWith('[' + s + '] ' + k)), v + ' [' + s + '] ' + k
      + ' in ' + rows.join(' // '));
    has('3333', 'table', 'size_x');
    has('1777', 'table', 'size_y');
    has('-4', 'table', 'grate_z');
    has('7', 'table', 'safe_z');
    has('left', 'chuck', 'side');
    has('411', 'chuck', 'axis_y');
    has('99', 'chuck', 'axis_z');
    has('-150', 'chuck', 'jaw_end');
    has('12', 'chuck', 'work_min_x');
    has('3300', 'chuck', 'work_max_x');
    has('701', 'plate_stop 1', 'position');
    has('x0', 'plate_stop 2', 'edge');
    // nothing can be typed or imported here
    const inputs = await u.page.$$eval('#set-machine-profile input:not([type=file])'
      + ', #set-machine-profile [data-mp=import], #set-machine-profile '
      + '[data-mp=export], #set-machine-profile [data-mp=core]',
    (e) => e.length);
    assert.equal(inputs, 0);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('a machine without [table] says so and shows nothing of plates',
  async () => {
    const u = await open({ machine: { table: null } });
    const txt = await u.page.textContent('#set-machine-profile');
    assert.match(txt, /nemá sekciu \[table\]/);
    assert.equal(await u.page.locator('#set-machine-profile .mp-values')
      .count(), 0);
    await u.close();
  });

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
    const size = await u.page.evaluate(() => JSON.stringify(
      window.fake.db.machine_model).length);
    assert.ok(size < 500000, 'size ' + size);
    await u.page.waitForFunction(() => window.fake.db.machine_model_nodes
      && window.fake.db.machine_model_nodes.a === 'os_A');
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('the administrator sees the old places side by side and moves them',
  async () => {
    const mig = { needed: true, migrated: false, file: 'machine.cfg',
      sources: { cfg: true, json: true, profile: true },
      rows: [
        { section: 'table', key: 'size_x', value: 2500, source: 'cfg',
          options: { cfg: 2500 }, conflict: false },
        { section: 'chuck', key: 'axis_y', value: 625, source: 'json',
          options: { cfg: 650, json: 625, profile: 600 }, conflict: true }] };
    const u = await open({ migration: mig });
    await u.page.waitForSelector('#set-machine-profile .mp-mig');
    const sel = u.page.locator('#set-machine-profile select[data-p='
      + '"mig.chuck.axis_y"]');
    assert.equal(await sel.inputValue(), 'json');
    await sel.selectOption('profile');
    await u.page.locator('[data-mp=migrate]').tap();
    await u.page.waitForFunction(() => window.fake.migrated);
    const sent = await u.page.evaluate(() => window.fake.migrated);
    assert.deepEqual(sent.choices, { 'chuck.axis_y': 'profile' });
    // the core is restarted to read the new machine.cfg
    await u.page.waitForFunction(() => window.fake.calls.some((c) => c[0]
      === 'printer.firmware_restart'));
    await u.close();
  });
