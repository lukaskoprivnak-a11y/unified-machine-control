// Studio in a browser: STEP import (recognition screen, refusals, no freeze)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';

const SCREENS = [
  { name: 'iPad', width: 1180, height: 820, touch: true },
  { name: 'kiosk', width: 1280, height: 1024, touch: true },
];
const FILE = (n) => new URL('../step/' + n + '.step', import.meta.url);

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

async function open(screen) {
  const ctx = await browser.newContext({ hasTouch: screen.touch,
    viewport: { width: screen.width, height: screen.height } });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeApi, { admin: true });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  if (await page.locator('#btn-menu').isVisible()) {
    await page.locator('#btn-menu').tap();
  }
  await page.locator('#tabs [data-tab=prepare]').tap();
  return { page, errors, close: () => ctx.close() };
}

// Waits until the text of an element matches (a file is read, a worker
// answers: nothing the page settles on by itself), then checks it
const said = async (u, sel, re) => {
  await u.page.waitForFunction(([q, src, fl]) => {
    const el = document.querySelector(q);
    return !!el && new RegExp(src, fl).test(el.textContent);
  }, [sel, re.source, re.flags], { timeout: 20000 });
  assert.match(await u.page.textContent(sel), re);
};

// (handing 26 MB to the page takes long on a loaded machine: a long limit)
const pick = (u, name, buffer) => u.page.setInputFiles('#step-file', buffer
  ? { name, mimeType: 'application/step', buffer }
  : FILE(name).pathname, { timeout: 120000 });

for (const s of SCREENS) {
  test('STEP: sheet is recognised, confirmed and goes to the parts ('
    + s.name + ')', async () => {
    const u = await open(s);
    await pick(u, '01-plech');
    await u.page.waitForSelector('[data-cam=step-ok]');
    const txt = await u.page.textContent('#view-prepare');
    assert.match(txt, /Plech/);
    assert.match(txt, /200 × 120/);
    assert.equal(await u.page.inputValue('[data-k="step:sheet.thickness"]'),
      '3');
    // 44 px buttons and nothing off the screen
    const h = await u.page.$eval('[data-cam=step-ok]',
      (b) => b.getBoundingClientRect().height);
    assert.ok(h >= 44, 'button height ' + h);
    await u.page.fill('[data-k="step:qty"]', '4');
    await u.page.locator('[data-k="step:qty"]').dispatchEvent('change');
    // the material is required for a sheet as well
    assert.equal(await u.page.isDisabled('[data-cam=step-ok]'), true);
    await u.page.selectOption('[data-k="step:material"]', 'S235');
    await u.page.waitForFunction(() => !document.querySelector(
      '[data-cam=step-ok]').disabled);
    await u.page.locator('[data-cam=step-ok]').tap();
    await u.page.waitForSelector('.imp-list tbody tr');
    await said(u, '.imp-list', /01-plech|01_plech/);
    await said(u, '.imp-list', /plech 3 mm, 200×120 mm/);
    assert.equal(await u.page.inputValue('.imp-qty input'), '4');
    assert.equal(await u.page.inputValue('.imp-list select'), 'S235');
    assert.deepEqual(u.errors, []);
    await u.close();
  });

  test('STEP: slanted tube shows both lengths and is saved ('
    + s.name + ')', async () => {
    const u = await open(s);
    await pick(u, '04-rura-sikma');
    await u.page.waitForSelector('[data-cam=step-ok]');
    const txt = await u.page.textContent('#view-prepare');
    assert.match(txt, /Rúra/);
    assert.match(txt, /500 \/ 460/);
    assert.equal(await u.page.inputValue('[data-k="step:profile.od"]'), '40');
    assert.equal(await u.page.inputValue('[data-k="step:profile.wall"]'), '2');
    // the material is required: nothing is saved without it
    assert.equal(await u.page.isDisabled('[data-cam=step-ok]'), true);
    assert.equal(await u.page.isDisabled('[data-cam=step-ok-go]'), true);
    await u.page.selectOption('[data-k="step:material"]', 'S235');
    await u.page.waitForFunction(() => !document.querySelector(
      '[data-cam=step-ok]').disabled);
    await u.page.locator('[data-cam=step-ok]').tap();
    await u.page.waitForSelector('[data-cam=imp-rm]');
    await said(u, '#view-prepare', /rúra 40×2, 500 \/ 460/);
    const saved = await u.page.evaluate(() => window.fake.db.step_profiles);
    assert.equal(saved.list.length, 1);
    assert.equal(saved.list[0].type, 'profile');
    assert.equal(saved.list[0].material, 'S235');
    assert.equal(saved.list[0].reserved.rotary_axis, null);
    assert.equal(saved.list[0].profile.holes[0].d, 12);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

  test('STEP: an assembly is refused with a reason (' + s.name + ')',
    async () => {
      const u = await open(s);
      await pick(u, '07-zostava');
      await u.page.waitForSelector('.cam-step-rej');
      await said(u, '.cam-step-rej', /2 samostatné telesá.*Jeden súbor STEP je jeden diel/);
      assert.equal(await u.page.locator('[data-cam=step-ok]').count(), 0);
      await u.close();
    });

  test('STEP: other shapes are refused, not guessed (' + s.name + ')',
    async () => {
      const u = await open(s);
      for (const [n, re] of [['08-uholnik', /uholník/],
        ['09-plna-tyc', /Plná tyč/], ['10-ohnuty-plech', /ohyb/]]) {
        await pick(u, n);
        await u.page.waitForFunction((r) => new RegExp(r).test(
          (document.querySelector('.cam-step-rej') || {}).textContent || ''),
        re.source);
        assert.equal(await u.page.locator('[data-cam=step-ok]').count(), 0);
      }
      await u.close();
    });

  test('STEP: too big, wrong type and broken file give a message and the '
    + 'page stays alive (' + s.name + ')', async () => {
    const u = await open(s);
    await pick(u, 'big.step', Buffer.alloc(26 * 1024 * 1024, 32));
    await u.page.waitForSelector('.cam-err');
    await said(u, '.cam-err', /26\.0 MB.*25 MB/);
    await pick(u, 'a.txt', Buffer.from('hello'));
    await said(u, '.cam-err', /\.step alebo \.stp/);
    await pick(u, 'empty.step', Buffer.alloc(0));
    await said(u, '.cam-err', /prázdny/);
    await pick(u, 'broken.step', Buffer.from('ISO-10303-21;\nHEADER;\n'
      + 'garbage garbage;\nENDSEC;\n'));
    await u.page.waitForSelector('.cam-step-rej, .cam-err:has-text("broken")');
    // still usable: the page answers a tap
    await u.page.locator('[data-cam=sub][data-sub=shapes]').tap();
    await said(u, '#view-prepare', /Tvary|Shapes/i);
    await u.close();
  });

  test('STEP: a tap on Cancel stops the reading (' + s.name + ')',
    async () => {
      const u = await open(s);
      // the worker is held back so that the busy screen can be seen
      await u.page.route('**/vendor/occt-import-js/occt-import-js.wasm',
        () => new Promise(() => {}));
      await pick(u, '01-plech');
      await u.page.waitForSelector('[data-cam=step-cancel]');
      await said(u, '.cam-step-busy', /knižnicu/);
      await u.page.locator('[data-cam=step-cancel]').tap();
      await u.page.waitForSelector('.cam-err');
      await said(u, '.cam-err', /zrušené/);
      assert.equal(await u.page.locator('[data-cam=pick]').count(), 1);
      await u.close();
    });
}
