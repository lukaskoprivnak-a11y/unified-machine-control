// Studio in a browser: the plate in the machine (Layout of a sheet): on the
// stops, exact position, a cut near a stop, START asks for the corner
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';

const DXF = (w, h) => '0\nSECTION\n2\nENTITIES\n0\nLWPOLYLINE\n8\n0\n90\n4\n'
  + '70\n1\n10\n0\n20\n0\n10\n' + w + '\n20\n0\n10\n' + w + '\n20\n' + h
  + '\n10\n0\n20\n' + h + '\n0\nENDSEC\n0\nEOF\n';

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

async function open() {
  const ctx = await browser.newContext({ hasTouch: true,
    viewport: { width: 1280, height: 1024 } });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeApi, { admin: true, db: {} });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  await page.locator('#tabs [data-tab=prepare]').tap();
  await page.setInputFiles('#cam-file', { name: 'a.dxf',
    mimeType: 'application/dxf', buffer: Buffer.from(DXF(200, 100)) });
  await page.waitForSelector('.imp-list select[data-k^="imp:mat:"]');
  const sel = page.locator('.imp-list select[data-k^="imp:mat:"]').first();
  await sel.selectOption({ index: 1 });
  await page.locator('#cam-body [data-sub=nest]').tap();
  await page.waitForSelector('#pl-svg');
  return { page, errors, close: () => ctx.close() };
}

test('plate: on the stops by default, exact position moves it, back to '
  + 'the stops', async () => {
  const u = await open();
  const { page } = u;
  assert.match(await page.textContent('#cam-body'), /Plech je na dorazoch/);
  await page.fill('[data-k="pl:x"]', '300');
  await page.locator('[data-k="pl:x"]').dispatchEvent('change');
  await page.waitForFunction(() => /nie je na dorazoch/.test(
    document.querySelector('#cam-body').textContent));
  assert.equal(await page.evaluate(() => window.fake.db.plate_place.x), 300);
  await page.locator('[data-cam=pl-stops]').tap();
  await page.waitForFunction(() => /Plech je na dorazoch/.test(
    document.querySelector('#cam-body').textContent));
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('plate: a plate off the table is named, the corner can be found',
  async () => {
    const u = await open();
    const { page } = u;
    await page.fill('[data-k="pl:y"]', '500');
    await page.locator('[data-k="pl:y"]').dispatchEvent('change');
    await page.waitForFunction(() => /presahuje stôl/.test(
      document.querySelector('#cam-body').textContent));
    // three points of the machine give the corner and the turn
    await page.waitForSelector('[data-cam=pl-mark]');
    assert.deepEqual(u.errors, []);
    await u.close();
  });
