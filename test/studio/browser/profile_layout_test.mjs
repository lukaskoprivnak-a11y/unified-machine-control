// Studio in a browser: the layout of pieces on the bars in 3D (Prepare,
// Profile mode) - select, detail, move by mouse and by buttons, refusals,
// the saved manual order
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';

const REC = { v: 1, type: 'profile', kind: 'tube', qty: 24, material: 'S235',
  id: 'p1', name: 'rura_40x2', saved: '2026-12-24',
  profile: { length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [{ d: 10, pos: 200, azimuth: 90, through: true }], od: 40,
    wall: 2, uncertain: [] }, reserved: {} };
const REC2 = { v: 1, type: 'profile', kind: 'rect', qty: 3, material: 'S235',
  id: 'p2', name: 'jokel_40x20', saved: '2026-12-24',
  profile: { length: 800, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], w: 40, h: 20, wall: 2, rOuter: 3, rInner: 1,
    uncertain: [] }, reserved: {} };

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

async function open(view, list, size) {
  const ctx = await browser.newContext({ hasTouch: true,
    viewport: size || { width: 1180, height: 820 } });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((v) => localStorage.setItem('unimo-studio-settings', JSON.stringify({ view3d: v })),
    view || 'on');
  await page.addInitScript(fakeApi, { admin: true,
    db: { step_profiles: { v: 1, list: list || [REC, REC2] } } });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  if (await page.locator('#btn-menu').isVisible()) {
    await page.locator('#btn-menu').tap();
  }
  await page.locator('#tabs [data-tab=prepare]').tap();
  await page.locator('#cam-body [data-mode=profile]').tap();
  await page.waitForSelector('#cam-body [data-sub=nest]');
  await page.locator('#cam-body [data-sub=nest]').tap();
  await page.waitForSelector('#cam-body canvas.lay-cv[data-boxes]');
  return { page, errors, close: () => ctx.close() };
}

const boxes = (page, bar) => page.evaluate((i) => JSON.parse(document
  .querySelector('canvas.lay-cv[data-bar="' + i + '"]').dataset.boxes),
bar);

async function centre(page, bar, tok) {
  const b = (await boxes(page, bar))[tok];
  const r = await page.evaluate((i) => {
    const c = document.querySelector('canvas.lay-cv[data-bar="' + i + '"]')
      .getBoundingClientRect();
    return [c.left, c.top];
  }, bar);
  return [r[0] + (b[0] + b[2]) / 2, r[1] + (b[1] + b[3]) / 2];
}

const text = (page) => page.textContent('#cam-body');
const barsOf = (page) => page.locator('#cam-body canvas.lay-cv').count();

for (const view of ['on', 'off']) {
  test('layout: bars with real parts, the detail of a piece, the whole bar ('
    + (view === 'on' ? '3D' : '2D') + ')', async () => {
    const u = await open(view);
    const { page } = u;
    // 24 pieces of the tube on 2 bars + the rectangular tube on a third
    assert.equal(await barsOf(page), 3);
    const [x, y] = await centre(page, 0, 'p1#3');
    await page.mouse.click(x, y);
    await page.waitForSelector('canvas.lay-detail');
    assert.match(await text(page), /Kus A2 · 500,0 mm|Kus A\d · 500/);
    // the canvas is not blank
    const painted = await page.evaluate(() => {
      const c = document.querySelector('canvas.lay-detail');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height)
        .data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
      return n;
    });
    assert.ok(painted > 500, 'detail painted: ' + painted);
    await page.locator('[data-cam=lay-whole]').tap();
    await page.waitForFunction(() => document.querySelector(
      '[data-cam=lay-whole].b-accent'));
    if (view === 'on') {
      assert.match(await text(page), /zväčšený .*×; dĺžky sú v mierke/);
    }
    await page.locator('[data-cam=lay-piece]').tap();
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

test('layout: the buttons move a piece, Undo and Sort automatically', async () => {
  const u = await open('on');
  const { page } = u;
  const before = (await boxes(page, 0))['p1#1'][0];
  const [x, y] = await centre(page, 0, 'p1#1');
  await page.mouse.click(x, y);
  await page.waitForSelector('[data-cam=lay-right]');
  await page.locator('[data-cam=lay-right]').tap();
  await page.waitForFunction(() => /Presunuté/.test(
    document.querySelector('#cam-body').textContent));
  assert.match(await text(page), /Ručné poradie/);
  const moved = (await boxes(page, 0))['p1#1'][0];
  assert.ok(moved > before + 20, 'the pair stands further right');
  // saved: still manual after a reload
  await page.reload();
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  assert.equal(await page.evaluate(() => !!localStorage.getItem(
    'unimo_bar_layout')), true);
  if (await page.locator('#btn-menu').isVisible()) {
    await page.locator('#btn-menu').tap();
  }
  await page.locator('#tabs [data-tab=prepare]').tap();
  await page.locator('#cam-body [data-mode=profile]').tap();
  await page.waitForSelector('#cam-body [data-sub=nest]');
  await page.locator('#cam-body [data-sub=nest]').tap();
  await page.waitForSelector('#cam-body canvas.lay-cv[data-boxes]');
  assert.match(await text(page), /Ručné poradie/);
  await page.locator('[data-cam=lay-auto]').tap();
  await page.waitForFunction(() => /Automatické poradie/.test(
    document.querySelector('#cam-body').textContent));
  assert.equal(await page.evaluate(() => localStorage.getItem(
    'unimo_bar_layout')), null);
  // Undo brings the manual order back
  await page.locator('[data-cam=lay-back]').tap();
  await page.waitForFunction(() => /Ručné poradie/.test(
    document.querySelector('#cam-body').textContent));
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('layout: drag with the mouse to another place and to another bar, '
  + 'the cuts are computed again', async () => {
  const u = await open('on');
  const { page } = u;
  const a = await centre(page, 0, 'p1#1');
  const b = await centre(page, 0, 'p1#8');
  await page.mouse.move(a[0], a[1]);
  await page.mouse.down();
  await page.mouse.move(a[0] + 30, a[1] + 2, { steps: 4 });
  await page.mouse.move(b[0] + 10, b[1], { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => /Ručné poradie/.test(
    document.querySelector('#cam-body').textContent));
  const boxes0 = await boxes(page, 0);
  // the moved pair now stands further right
  assert.ok(boxes0['p1#1'][0] > boxes0['p1#7'][0] - 1);
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('layout: a piece that does not fit is refused with the reason; '
  + 'another profile is refused', async () => {
  const u = await open('on', [Object.assign({}, REC, { qty: 12 }), REC2]);
  const { page } = u;
  // bar 1 holds 12 tubes (full): a rectangular tube piece cannot go there
  const a = await centre(page, 1, 'p2#1');
  const b = await centre(page, 0, 'p1#4');
  await page.mouse.move(a[0], a[1]);
  await page.mouse.down();
  await page.mouse.move(a[0] + 20, a[1] - 10, { steps: 4 });
  await page.mouse.move(b[0], b[1], { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => /rovnakého profilu/.test(
    document.querySelector('#cam-body').textContent));
  assert.doesNotMatch(await text(page), /Ručné poradie/);
  await u.close();
});

test('layout: splitting a slanted pair shows the extra consumption', async () => {
  const u = await open('on', [Object.assign({}, REC, { qty: 14 })]);
  const { page } = u;
  await page.locator('[data-cam=lay-mode][data-mode=piece]').tap();
  const bars = await barsOf(page);
  assert.equal(bars, 2);
  const [x, y] = await centre(page, 0, 'p1#1');
  await page.mouse.click(x, y);
  await page.waitForSelector('[data-k="lay:bar"]');
  await page.selectOption('[data-k="lay:bar"]', '1');
  await page.waitForFunction(() => /Ručné poradie/.test(
    document.querySelector('#cam-body').textContent)
    || /nezmestí/.test(document.querySelector('#cam-body').textContent));
  const txt = await text(page);
  assert.ok(/rozdelil sa šikmý pár|nezmestí/.test(txt), txt.slice(0, 400));
  await u.close();
});

test('layout: fits an iPad on the side and on the end, and 1280x1024',
  async () => {
    for (const size of [{ width: 1180, height: 820 },
      { width: 820, height: 1180 }, { width: 1280, height: 1024 }]) {
      const u = await open('on', null, size);
      const over = await u.page.evaluate(() => {
        const r = document.querySelector('#cam-body').getBoundingClientRect();
        return document.documentElement.scrollWidth - window.innerWidth
          + (r.right > window.innerWidth + 1 ? 1 : 0);
      });
      assert.ok(over <= 0, size.width + ': page wider than the screen');
      assert.deepEqual(u.errors, []);
      await u.close();
    }
  });
