// Studio in a browser: an offer with tubes from the cutting plan, History
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
// All names, prices and data here are made up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, settle, calm } from './studio_page.mjs';
import { buildPlan } from '../../../studio/app/js/cam-plan.js';
import { profileItems } from '../../../studio/app/js/cost-profile.js';

const SCREENS = [
  { name: 'iPad', width: 1180, height: 820, touch: true },
  { name: 'kiosk', width: 1280, height: 1024, touch: true },
];
const REC = { v: 1, type: 'profile', kind: 'tube', qty: 12, material: 'S235',
  id: 'p1', name: 'rura_40x2', saved: '2026-12-24',
  profile: { length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], od: 40, wall: 2, uncertain: [] }, reserved: {} };
const RATES = { v: 1, currency: 'EUR', margin: 10, vat: 23, vat_payer: true,
  kg: { s235: 1.2 }, profile: { by: {}, price: {}, cut_straight: 1,
    cut_slant: 2, handling: 0.5 } };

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
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeApi, { admin: true,
    db: { step_profiles: { v: 1, list: [REC] } } });
  await page.addInitScript((r) => {
    const iv = setInterval(() => {
      if (!window.fake) return;
      window.fake.rates = r;
      clearInterval(iv);
    }, 1);
  }, RATES);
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
  return { page, tab, errors, close: () => ctx.close() };
}

for (const s of SCREENS) {
  test('offer with tubes: from the plan, the price, the paper, History ('
    + s.name + ')', async () => {
    const u = await open(s);
    const { page } = u;
    await u.tab('prepare');
    await page.locator('#cam-body [data-mode=profile]').tap();
    await page.locator('#cam-body [data-sub=cost]').tap();
    await page.waitForSelector('[data-cam=plan-offer]');
    // the rates of tubes are on this screen (admin), loaded after the button
    await page.waitForFunction(() => /Cenník profilov/.test(
      document.querySelector('#cam-body').textContent));
    assert.match(await page.textContent('#cam-body'), /Cenník profilov/);
    assert.match(await page.textContent('#cam-body'), /Cena za rovný rez/);
    // what the price should be: the same functions, the same inputs
    const want = profileItems(buildPlan([REC], [], {}), [REC], RATES);
    await page.locator('[data-cam=plan-offer]').tap();
    await page.waitForSelector('#offer [data-oa=preview]');
    assert.equal(await page.inputValue('#offer [data-o=name][data-i="0"]'),
      'rura_40x2');
    assert.equal(await page.inputValue('#offer [data-o=qty][data-i="0"]'),
      '12');
    assert.equal(Number(await page.inputValue(
      '#offer [data-o=unit][data-i="0"]')), want.items[0].unit);
    const text = await page.textContent('#offer .of-text');
    assert.match(text, /Rúra Ø40×2/);
    assert.match(text, /S235/);
    assert.match(text, /500 \/ 460 mm/);
    assert.match(await page.textContent('#offer [data-out=admin]'),
      /Náklady na profily/);
    await page.fill('#offer [data-o="customer.name"]', 'Fiktívny a. s.');
    // the paper: names, numbers, never costs, rates or margin
    await page.locator('#offer [data-oa=preview]').tap();
    await page.waitForSelector('#offer .paper');
    const paper = await page.textContent('#offer .of-pages');
    assert.match(paper, /Rúra Ø40×2/);
    assert.match(paper, /rura_40x2/);
    assert.ok(!/marža|náklad|prirážka|sadzb|cenník/i.test(paper));
    // saved offer, then the History: filter Sheet / Tube / All
    const saved = await page.evaluate(() => window.fake.offers.length);
    assert.equal(saved, 1);
    await page.locator('#offer [data-oa=close]').tap();
    await page.waitForFunction(() => document.querySelector('#offer').hidden);
    await u.tab('history');
    await page.locator('[data-h=sub][data-sub=quotes]').tap();
    await page.waitForSelector('#of-rows .of-row');
    const row = await page.textContent('#of-rows');
    assert.match(row, /profil 12 ks, 6,00 m, 11,2 kg/);
    await page.selectOption('[data-of=kind]', 'sheet');
    await page.waitForFunction(() => !document.querySelector('#of-rows .of-row'));
    await page.selectOption('[data-of=kind]', 'profile');
    await page.waitForSelector('#of-rows .of-row');
    assert.match(await page.textContent('#of-sum'), /Spolu 1 ponúk: profil 12 ks/);
    await page.selectOption('[data-of=kind]', '');
    await page.waitForSelector('#of-rows .of-row');
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

test('a tube item can be added to an existing offer, sheets stay', async () => {
  const u = await open(SCREENS[0]);
  const { page } = u;
  await u.tab('history');
  await page.locator('[data-h=sub][data-sub=quotes]').tap();
  await page.locator('[data-h=o-new]').tap();
  await page.waitForSelector('#offer [data-oa=add-prof]');
  await page.locator('#offer [data-oa=add][data-n="0"]').tap();
  await page.locator('#offer [data-oa=add-prof]').tap();
  await page.waitForFunction(() => document.querySelectorAll(
    '#offer .of-it').length === 2);
  // again: the tube items are replaced, not doubled
  await page.locator('#offer [data-oa=add-prof]').tap();
  await settle(page);
  assert.equal(await page.locator('#offer .of-it').count(), 2);
  assert.deepEqual(u.errors, []);
  await u.close();
});
