// Studio in a browser: the cutting plan of bars (Prepare, Profile mode)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';

const SCREENS = [
  { name: 'iPad', width: 1180, height: 820, touch: true },
  { name: 'iPhone', width: 390, height: 844, touch: true },
];
const REC = { v: 1, type: 'profile', kind: 'tube', qty: 12, material: 'S235',
  id: 'p1', name: 'rura_40x2', saved: '2026-12-24',
  profile: { length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], od: 40, wall: 2, uncertain: [] }, reserved: {} };

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

async function open(screen, opt, ready) {
  const ctx = await browser.newContext({ hasTouch: screen.touch,
    viewport: { width: screen.width, height: screen.height } });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeApi, Object.assign({ admin: true,
    db: { step_profiles: { v: 1, list: [REC] } } }, opt));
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
  await page.waitForSelector('#cam-body [data-sub=nest]');
  await page.locator('#cam-body [data-sub=nest]').tap();
  await page.waitForSelector(ready || '#cam-body .plan-cuts');
  return { page, tab, errors, close: () => ctx.close() };
}

const body = (u) => u.page.textContent('#cam-body');

for (const s of SCREENS) {
  test('plan: all cuts of the check example are listed (' + s.name + ')',
    async () => {
      const u = await open(s);
      const txt = await body(u);
      // 12 pcs 500 / 460, 45 deg: one bar, the remainder 188,54 mm
      assert.match(txt, /Tyč 1/);
      assert.equal(await u.page.locator('.plan-bar').count(), 1);
      assert.match(txt, /188,54 mm/);
      assert.match(txt, /5811,46/);
      // squaring is cut 0: 0 to 8
      const first = await u.page.$$eval('.plan-cuts tbody tr:first-child td',
        (tds) => tds.map((x) => x.textContent));
      assert.deepEqual(first.slice(0, 6), ['0', 'Zarovnanie', '', '0,00',
        '8,00', '8,00']);
      // every cut: squaring + 12 pieces; nothing is abbreviated
      assert.equal(await u.page.locator('.plan-cuts tbody tr').count(), 13);
      assert.doesNotMatch(txt, /\.\.\.|…/);
      const second = await u.page.$$eval('.plan-cuts tbody tr:nth-child(2) td',
        (tds) => tds.map((x) => x.textContent));
      assert.deepEqual(second, ['1', 'Šikmý rez', '45°', '508,00', '4,24',
        '512,24', '500,00 / 460,00', 'A1', '0°']);
      const third = await u.page.$$eval('.plan-cuts tbody tr:nth-child(3) td',
        (tds) => tds.map((x) => x.textContent));
      assert.equal(third[7], 'B1');
      assert.equal(third[8], '180°');
      assert.match(txt, /odrezať/);
      assert.deepEqual(u.errors, []);
      await u.close();
    });

  test('plan: a shorter bar gives more bars (' + s.name + ')', async () => {
    const u = await open(s);
    await u.page.fill('#cam-body [data-k="plan:bar"]', '3000');
    await u.page.locator('#cam-body [data-k="plan:bar"]').dispatchEvent('change');
    await u.page.waitForFunction(() => document.querySelectorAll(
      '.plan-bar').length === 3);
    await u.close();
  });

  test('plan: the remainder goes to the stock and the next plan uses it ('
    + s.name + ')', async () => {
    const u = await open(s);
    // 188,5 mm is under the minimum of 300 mm: recorded as scrap
    const b = u.page.locator('[data-cam=plan-save]');
    assert.match(await b.textContent(), /odpad/);
    await b.tap();
    await u.page.waitForFunction(() => Object.keys(window.fake.barRests)
      .length === 1);
    let rec = await u.page.evaluate(() => Object.values(
      window.fake.barRests)[0]);
    assert.equal(rec.state, 'scrap');
    assert.equal(rec.length, 188.5);
    assert.equal(rec.key, 'tube:40x2');
    // a smaller minimum: kept as free
    await u.page.fill('#cam-body [data-k="plan:minRest"]', '100');
    await u.page.locator('#cam-body [data-k="plan:minRest"]').dispatchEvent('change');
    await u.page.waitForFunction(() => /Uložiť zvyšok do evidencie/.test(
      document.querySelector('.plan-act').textContent));
    await u.page.locator('[data-cam=plan-save]').tap();
    await u.page.waitForFunction(() => Object.keys(window.fake.barRests)
      .length === 2);
    assert.deepEqual((await u.page.evaluate(() => Object.values(
      window.fake.barRests).map((x) => x.state))).sort(), ['free', 'scrap']);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

  test('plan: a remnant of the stock is used before a new bar (' + s.name
    + ')', async () => {
    const u = await open(s, { barRests: { b1: { label: 'T-001',
      key: 'tube:40x2', kind: 'tube', dims: 'Ø40×2', material: 'S235',
      length: 2500, state: 'free', place: 'polica 3', created: 1,
      changed: 1 } }, db: { step_profiles: { v: 1,
      list: [Object.assign({}, REC, { qty: 4 })] } } });
    const txt = await body(u);
    assert.match(txt, /zvyšok T-001, 2500,00 mm/);
    // squaring and chuck count on a remnant too
    const first = await u.page.$$eval('.plan-cuts tbody tr:first-child td',
      (tds) => tds.map((x) => x.textContent));
    assert.equal(first[5], '8,00');
    // the stock card shows the place of the remnant
    await u.page.locator('#cam-body [data-sub=rest]').tap();
    await u.page.waitForSelector('.rest-row');
    assert.match(await body(u), /polica 3/);
    await u.page.locator('#cam-body [data-sub=nest]').tap();
    await u.page.waitForSelector('#cam-body .plan-cuts');
    // switched off: a new bar
    await u.page.locator('[data-k="cp:use"]').uncheck();
    await u.page.waitForFunction(() => /nová tyč 6000,00 mm/.test(
      document.querySelector('#cam-body').textContent));
    await u.close();
  });

  test('plan: a piece longer than the bar is explained, no plan (' + s.name
    + ')', async () => {
    const u = await open(s, { db: { step_profiles: { v: 1, list: [
      Object.assign({}, REC, { profile: Object.assign({}, REC.profile,
        { length: 7000, lengthShort: null, ends: [{ angle: 0, azimuth: 0 },
          { angle: 0, azimuth: 0 }] }) })] } } }, '#cam-body .cam-err');
    // the screen shows the explanation instead of a bar
    assert.match(await body(u), /rura_40x2: kus potrebuje 7003 mm/);
    assert.equal(await u.page.locator('.plan-bar').count(), 0);
    await u.close();
  });

  test('plan: the PDF is made (A4, %PDF) (' + s.name + ')', async () => {
    const u = await open(s);
    await u.page.locator('[data-cam=plan-pdf]').tap();
    await u.page.waitForSelector('a[data-file=pdf]');
    const href = await u.page.getAttribute('a[data-file=pdf]', 'href');
    assert.match(href, /^blob:/);
    assert.match(await u.page.getAttribute('a[data-file=pdf]', 'download'),
      /^rezny-plan-\d{4}-\d\d-\d\d\.pdf$/);
    const head = await u.page.evaluate(async (h) => {
      const b = await (await fetch(h)).arrayBuffer();
      return String.fromCharCode(...new Uint8Array(b).slice(0, 5));
    }, href);
    assert.equal(head, '%PDF-');
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

test('plan: without a saved profile it says why', async () => {
  const ctx = await browser.newContext({ hasTouch: true,
    viewport: { width: 1180, height: 820 } });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  await page.addInitScript(fakeApi, { admin: true });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  await page.locator('#tabs [data-tab=prepare]').tap();
  await page.locator('#cam-body [data-mode=profile]').tap();
  await page.waitForSelector('#cam-body [data-sub=nest]');
  await page.locator('#cam-body [data-sub=nest]').tap();
  await page.waitForSelector('#cam-body .cam-err');
  assert.match(await page.textContent('#cam-body'),
    /nedá zostaviť bez uloženého profilu/);
  assert.equal(await page.locator('.plan-bar').count(), 0);
  await ctx.close();
});

test('stock: a remnant is added by hand and changes state', async () => {
  const u = await open(SCREENS[0]);
  await u.page.locator('#cam-body [data-sub=rest]').tap();
  await u.page.waitForSelector('[data-k="br:length"]');
  await u.page.fill('[data-k="br:length"]', '1200');
  await u.page.locator('[data-k="br:length"]').dispatchEvent('change');
  await u.page.fill('[data-k="br:place"]', 'polica 1');
  await u.page.locator('[data-k="br:place"]').dispatchEvent('change');
  await u.page.locator('[data-cam=br-add]').tap();
  await u.page.waitForFunction(() => Object.keys(window.fake.barRests)
    .length === 1);
  const rec = await u.page.evaluate(() => Object.values(
    window.fake.barRests)[0]);
  assert.deepEqual([rec.length, rec.state, rec.place, rec.label,
    rec.key], [1200, 'free', 'polica 1', 'T-001', 'tube:40x2']);
  // the plan takes it (the remainder of 12 pieces needs more: new bar first)
  await u.page.waitForSelector('.rest-row');
  await u.page.locator('.rest-row [data-state=used]').tap();
  await u.page.waitForFunction(() => Object.values(window.fake.barRests)[0]
    .state === 'used');
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('plan: "piece fits without overhang" moves the slanted cuts and shows '
  + 'the change', async () => {
  const u = await open(SCREENS[0]);
  const { page } = u;
  // wall 2 mm at 45 deg: the deviation is shown for the profile
  assert.match(await body(u), /stena 2 mm, 45° → odchýlka až 2,00 mm/);
  await page.selectOption('#cam-body [data-k="cp:overhang"]', 'a');
  await page.waitForFunction(() => /Posunutých šikmých rezov: \d+/.test(
    document.querySelector('#cam-body').textContent));
  const second = await page.$$eval('.plan-cuts tbody tr:nth-child(2) td',
    (tds) => tds.map((x) => x.textContent));
  // the first slanted cut: 2 mm towards piece A, the lengths follow
  assert.equal(second[3], '506,00');
  assert.equal(second[6], '498,00 / 458,00 (500,00 / 460,00)');
  await page.selectOption('#cam-body [data-k="cp:overhang"]', 'off');
  await page.waitForFunction(() => !/Posunutých šikmých/.test(
    document.querySelector('#cam-body').textContent));
  assert.deepEqual(u.errors, []);
  await u.close();
});
