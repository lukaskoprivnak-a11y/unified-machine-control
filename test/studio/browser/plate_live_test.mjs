// Studio in a browser: a plate in the machine view (Layout: drag, snap;
// Operation: the same view and layout as for a profile), a machine with
// another layout of the axes
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';
import { bigModelGlb } from '../glb_fixture.mjs';
import { parseGlb, simplify, pack } from '../../../studio/app/js/glb.js';
import { fixtureProfile, machineOpt } from '../machine_fixture.mjs';

const DXF = '0\nSECTION\n2\nENTITIES\n0\nLWPOLYLINE\n8\n0\n90\n4\n70\n1\n'
  + '10\n0\n20\n0\n10\n200\n20\n0\n10\n200\n20\n100\n10\n0\n20\n100\n0\n'
  + 'ENDSEC\n0\nEOF\n';
let srv;
let browser;
let packed;
before(async () => {
  srv = await serve();
  browser = await launch({ gl: true });
  packed = pack(simplify(parseGlb(bigModelGlb()), 15000));
});
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

function profile(kind) {
  const p = fixtureProfile();
  p.name = 'Test';
  p.table = { x: 2500, y: 1250, top: 0, grate: -3 };
  if (kind === 'noA') { p.axes.a = null; p.chuck = null; }
  else if (kind === 'right') p.chuck = { side: 'x1', jawEnd: 2650,
    gantryReach: 0 };
  else if (kind === 'movingTable') p.axes.y.carries = 'table';
  else p.chuck = { side: 'x0', jawEnd: -112, gantryReach: 0 };
  p.model = { nodes: { x: 'os_X', y: 'os_Y', z: 'os_Z', a: 'os_A' } };
  return p;
}

async function open(kind, model) {
  const ctx = await browser.newContext({ hasTouch: false,
    viewport: { width: 1280, height: 1024 } });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const mo = machineOpt(profile(kind));
  const db = { machine_model_nodes: mo.nodes };
  if (model) db.machine_model = packed;
  await page.addInitScript(fakeApi, { admin: true, axes: 'machine', db,
    machine: mo.machine });
  await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  await page.locator('#tabs [data-tab=prepare]').click();
  await page.setInputFiles('#cam-file', { name: 'a.dxf',
    mimeType: 'application/dxf', buffer: Buffer.from(DXF) });
  await page.waitForSelector('.imp-list select[data-k^="imp:mat:"]');
  await page.locator('.imp-list select[data-k^="imp:mat:"]').first()
    .selectOption({ index: 1 });
  await page.locator('#cam-body [data-sub=nest]').click();
  await page.waitForSelector('#pl-cv');
  for (const k of ['sheet.w', 'sheet.h']) {
    await page.fill('[data-k="' + k + '"]', k === 'sheet.w' ? '2500'
      : '1250');
    await page.locator('[data-k="' + k + '"]').press('Tab');
  }
  await page.waitForSelector('#pl-cv');
  // the new size of the plate is in the picture
  await page.waitForFunction(() => !/presahuje stôl/.test(
    document.querySelector('#cam-body').textContent));
  return { page, errors, close: () => ctx.close() };
}

test('layout: the plate in the machine view is dragged, snaps, can be '
  + 'turned', async () => {
  const u = await open('x0', true);
  const { page } = u;
  await page.waitForFunction(() => {
    const c = document.getElementById('pl-gl');
    return c && c.dataset.gl === 'model';
  });
  // one step in the page: the layout may be drawn again when the model
  // arrives, so the element is found, scrolled to and measured together
  const box = await page.evaluate(() => {
    const c = document.getElementById('pl-cv');
    c.scrollIntoView({ block: 'center' });
    const b = c.getBoundingClientRect();
    return { x: b.left, y: b.top, width: b.width, height: b.height };
  });
  // somewhere on the plate (the view is fitted to the machine and its
  // model): try a few places until the plate follows the mouse
  let moved = false;
  for (const [fx, fy] of [[.5, .55], [.45, .65], [.4, .5], [.55, .7],
    [.35, .6], [.6, .6]]) {
    const cx = box.x + box.width * fx;
    const cy = box.y + box.height * fy;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 60, cy + 10, { steps: 4 });
    await page.mouse.move(cx + 140, cy + 20, { steps: 4 });
    await page.mouse.up();
    moved = await page.evaluate(() => !!window.fake.db.plate_place
      && Math.abs(window.fake.db.plate_place.x) > 12);
    if (moved) break;
  }
  assert.ok(moved, 'the plate did not follow the mouse');
  assert.match(await page.textContent('#cam-body'), /nie je na dorazoch/);
  // a turn by 90 degrees and back to the stops
  await page.locator('[data-cam=pl-turn][data-deg="90"]').click();
  await page.waitForFunction(() => window.fake.db.plate_place.rot === 90);
  await page.locator('[data-cam=pl-stops]').click();
  await page.waitForFunction(() => window.fake.db.plate_place.x === 0
    && window.fake.db.plate_place.rot === 0);
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('operation: a sheet has the machine view like a profile', async () => {
  const u = await open('x0', true);
  const { page } = u;
  await page.locator('#tabs [data-tab=run]').click();
  await page.waitForSelector('#view-run.plate-live #plive-cv');
  await page.waitForFunction(() => {
    const c = document.getElementById('gl-cv');
    return c && c.dataset.gl === 'model';
  });
  const r = await page.evaluate(() => {
    const b = document.getElementById('plive-cv').getBoundingClientRect();
    return { w: b.width, h: b.height, over: document.documentElement
      .scrollWidth - window.innerWidth };
  });
  assert.ok(r.w > 200 && r.h > 150);
  assert.ok(r.over <= 0);
  // the buttons of the view must not cover the progress or the time
  for (const vp of [{ width: 1280, height: 1024 },
    { width: 1180, height: 820 }]) {
    await page.setViewportSize(vp);
    const hit = await page.evaluate(() => {
      const tools = [...document.querySelectorAll('#view-run .plive-tools '
        + 'button')].map((b) => b.getBoundingClientRect());
      const box = [...document.querySelectorAll('#view-run .progress-box, '
        + '#view-run .preview-bottom *')].map((e) => e.getBoundingClientRect())
        .filter((b) => b.width > 0 && b.height > 0);
      const cut = (a, b) => a.left < b.right && b.left < a.right
        && a.top < b.bottom && b.top < a.bottom;
      return tools.length > 0 && tools.some((a) => box.some((b) => cut(a, b)));
    });
    assert.equal(hit, false, 'view buttons overlap the progress ' + vp.width);
  }
  // PAUSE and STOP are the same buttons as for a profile and work; E-STOP
  // is whole and not covered by the view
  await page.locator('#btn-pause').click();
  await page.waitForFunction(() => window.fake.calls.some((c) => /CNC_HOLD|PAUSE/
    .test(JSON.stringify(c[1] || ''))));
  await page.locator('#btn-stop').click();
  await page.waitForFunction(() => window.fake.calls.some((c) => /CNC_STOP|CANCEL_PRINT/
    .test(JSON.stringify(c[1] || ''))));
  const top = await page.evaluate(() => {
    const b = document.getElementById('btn-estop').getBoundingClientRect();
    const el = document.elementFromPoint(b.left + b.width / 2,
      b.top + b.height / 2);
    return !!el && !!el.closest('#btn-estop');
  });
  assert.ok(top, 'E-STOP is covered');
  assert.deepEqual(u.errors, []);
  await u.close();
});

for (const kind of ['right', 'noA', 'movingTable']) {
  test('another machine (' + kind + '): the plate is in the view',
    async () => {
      const u = await open(kind, false);
      const { page } = u;
      await page.locator('#tabs [data-tab=run]').click();
      await page.waitForSelector('#view-run.plate-live #plive-cv');
      assert.match(await page.evaluate(() => document.getElementById('gl-cv')
        .dataset.gl || 'simple'), /simple/);
      assert.deepEqual(u.errors, []);
      await u.close();
    });
}
