// Studio in a browser: an update from v0.8.2 keeps the old data (saved
// parts, the torch table, materials, the task type) and shows them in the
// new screens
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';

const REC = { v: 1, type: 'profile', kind: 'tube', qty: 7, material: 'S355',
  id: 'p1', name: 'stara_rura', saved: '2026-12-20',
  profile: { length: 800, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], od: 50, wall: 3, uncertain: [] }, reserved: {} };
const OLD_TORCH = { v: 1, rows: [{ material: 'S355', from: 2, to: 4,
  amps: 65, feed: 1500, pierce: 0.7, height: 3, kerf: 1.9 }] };
const MATS = [{ name: 'Moje S355 3 mm', thickness: 3, feed: 1700,
  amps: 65, kerf: 1.8 }];

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

test('update from v0.8.2: old data stay and appear in the new cards',
  async () => {
    const ctx = await browser.newContext({ hasTouch: true,
      viewport: { width: 1180, height: 820 } });
    const page = calm(await ctx.newPage());
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(fakeApi, { admin: true, axes: 'machine',
      sim: true, db: { step_profiles: { v: 1, list: [REC] },
        prof_torch: OLD_TORCH, materials: MATS,
        task_type: 'profile' } });
    await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
    await page.waitForFunction(() => {
      const b = document.querySelector('#tabs [data-tab=prepare]');
      return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
    });
    if (await page.locator('#btn-menu').isVisible()) {
      await page.locator('#btn-menu').tap();
    }
    await page.locator('#tabs [data-tab=prepare]').tap();
    // the saved part is in the import list (no Parts card any more)
    await page.locator('#cam-body [data-sub=import]').tap();
    await page.waitForSelector('.imp-list tbody tr');
    assert.match(await page.textContent('.imp-list'), /stara_rura/);
    assert.equal(await page.locator('#cam-body [data-sub=parts]').count(), 0);
    // the old torch table is the mounted assembly "from the previous version"
    await page.locator('#cam-body [data-sub=torch]').tap();
    await page.waitForSelector('[data-k="nz:sel"]');
    assert.match(await page.textContent('#cam-body'), /Z predošlej verzie/);
    assert.match(await page.textContent('#cam-body'), /Na zdroji nastav 65 A/);
    // nothing was lost in the database
    const db = await page.evaluate(() => window.fake.db);
    assert.equal(db.step_profiles.list.length, 1);
    assert.deepEqual(db.materials, MATS);
    assert.deepEqual(db.prof_torch, OLD_TORCH);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
