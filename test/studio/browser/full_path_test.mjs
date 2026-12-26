// Studio in a browser: the whole path of a profile job from real files and
// from the shapes card: import, material, layout, cuts, the program in the
// simulation. Nothing is prepared by hand: every record is made by Studio.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';

const FILE = (n) => new URL('../step/' + n + '.step', import.meta.url)
  .pathname;
const DXF = '0\nSECTION\n2\nENTITIES\n0\nLWPOLYLINE\n8\n0\n90\n4\n70\n1\n'
  + '10\n0\n20\n0\n10\n200\n20\n0\n10\n200\n20\n100\n10\n0\n20\n100\n0\n'
  + 'ENDSEC\n0\nEOF\n';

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
  page.setDefaultTimeout(30000);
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
  return { page, errors, close: () => ctx.close() };
}

async function stepIn(page, name) {
  await page.setInputFiles('#step-file', FILE(name), { timeout: 120000 });
  await page.waitForSelector('[data-cam=step-ok]');
  await page.selectOption('[data-k="step:material"]', 'S235');
  await page.waitForFunction(() => !document.querySelector(
    '[data-cam=step-ok]').disabled);
  await page.locator('[data-cam=step-ok]').tap();
  await page.waitForSelector('.imp-list tbody tr');
}

test('profiles: tube, slanted joker and a saddle go to the simulation',
  async () => {
    const u = await open();
    const { page } = u;
    await stepIn(page, '03-rura');
    await stepIn(page, '06-jokel-sikmy');
    // a tube with a saddle made in the shapes card
    await page.locator('#cam-body [data-sub=shapes]').tap();
    await page.locator('#cam-body [data-mode=profile]').tap();
    await page.waitForSelector('[data-k="pp:s:name"]');
    await page.fill('[data-k="pp:s:name"]', 'sedlo');
    await page.locator('[data-k="pp:s:name"]').press('Tab');
    await page.locator('[data-cam=pp-end-type][data-i="1"]'
      + '[data-type=saddle]').tap();
    await page.fill('[data-k="pp:s:p1"]', '60');
    await page.locator('[data-k="pp:s:p1"]').press('Tab');
    await page.locator('[data-cam=pp-shape-save]').tap();
    await page.waitForSelector('.imp-list');
    const list = await page.evaluate(() => window.fake.db.step_profiles
      .list);
    assert.equal(list.length, 3);
    assert.ok(list.some((r) => r.profile.ends.some((e) => e.saddle)));
    // the layout makes bars of the pieces, the cuts are planned
    await page.locator('#cam-body [data-sub=nest]').tap();
    await page.waitForSelector('#cam-body .cam-err, #cam-body '
      + '[data-cam=plan-pdf], #cam-body .plan-bar, #cam-body svg');
    assert.equal(await page.locator('#cam-body .cam-err').count(), 0);
    // the simulation of the program in the same view
    await page.locator('#cam-body [data-sub=export]').tap();
    await page.waitForSelector('#cam-body canvas.sim-cv');
    assert.match(await page.textContent('#cam-body'), /SIMULÁCIA/);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('sheet: a DXF goes to the layout, the plate, the summary, the '
  + 'program', async () => {
  const u = await open();
  const { page } = u;
  await page.setInputFiles('#cam-file', { name: 'a.dxf',
    mimeType: 'application/dxf', buffer: Buffer.from(DXF) });
  await page.waitForSelector('.imp-list select[data-k^="imp:mat:"]');
  await page.locator('.imp-list select[data-k^="imp:mat:"]').first()
    .selectOption({ index: 1 });
  await page.locator('#cam-body [data-sub=nest]').tap();
  await page.waitForSelector('#pl-svg');
  await page.locator('#cam-body [data-sub=export]').tap();
  await page.waitForSelector('.cam-sum');
  assert.match(await page.textContent('.cam-sum'), /Na zdroji nastav/);
  assert.match(await page.textContent('.cam-sum'), /na dorazoch/);
  assert.equal(await page.isDisabled('[data-cam=download]'), false);
  assert.deepEqual(u.errors, []);
  await u.close();
});
