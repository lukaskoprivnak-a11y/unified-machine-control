// Studio in a browser: the shapes card of a profile: saddle end, impossible
// saddle, rectangular hole, live 3D preview
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm, toProfile } from './studio_page.mjs';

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
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeApi, { admin: true, axes: 'machine',
    sim: true, db: {} });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  await page.locator('#tabs [data-tab=prepare]').tap();
  await toProfile(page);
  return { page, errors };
}

test('saddle end: picture, depth and gap, impossible, rect hole',
  async () => {
    const { page, errors } = await open();
    await page.locator('[data-k="pp:s:name"]').fill('sedlo');
    await page.locator('[data-k="pp:s:name"]').press('Tab');
    await page.locator('[data-cam=pp-end-type][data-i="1"]'
      + '[data-type=saddle]').tap();
    await page.waitForSelector('.sad-pic');
    // the other tube smaller than this one -> a clear message
    await page.locator('[data-k="pp:s:p1"]').fill('30');
    await page.locator('[data-k="pp:s:p1"]').press('Tab');
    await page.locator('[data-cam=pp-shape-save]').tap();
    await page.waitForSelector('.cam-warn');
    assert.match(await page.locator('.cam-warn').innerText(), /druhá rúra/);
    await page.locator('[data-k="pp:s:p1"]').fill('60');
    await page.locator('[data-k="pp:s:p1"]').press('Tab');
    await page.locator('[data-k="pp:s:q1"]').fill('30');
    await page.locator('[data-k="pp:s:p1"]').press('Tab');
    await page.waitForFunction(() => /medzera/.test(
      document.querySelector('.sad-pic-box').innerText));
    assert.ok(await page.locator('.pp-preview .prof-3d').count());
    // a rectangular hole
    await page.locator('[data-cam=pp-hole-add]').tap();
    await page.locator('[data-cam=pp-hole-shape][data-shape=rect]').tap();
    await page.waitForSelector('[data-k="pp:h:0:b"]');
    await page.locator('[data-cam=pp-shape-save]').tap();
    await page.waitForSelector('.imp-list');
    assert.deepEqual(errors, []);
    await page.context().close();
  });
