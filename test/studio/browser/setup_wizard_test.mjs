// Studio in a browser: the setup wizard - roles of the motor outputs,
// the summary on iPad and 1280x1024, "Use in the simulation"
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serve, launch, fakeApi, calm } from './studio_page.mjs';
import * as W from '../../../studio/app/js/wizard-model.js';

const rd = (f) => JSON.parse(fs.readFileSync(new URL(
  '../../../studio/app/data/' + f, import.meta.url)));
const cat = W.buildCatalogue(rd('boards-core.json'),
  rd('boards-curated.json'), rd('motors.json'));
const SIMCFG = fs.readFileSync(new URL(
  '../../../config/sample-plasma-table-sim.cfg', import.meta.url), 'utf8');

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

// the state of a wizard that is at step `step` with a configured machine
function state(step, extra) {
  const s = W.newState();
  s.board = 'manta_m8p_v2';
  s.step = step;
  W.setRole(s, 'M1', 'x'); W.setRole(s, 'M2', 'x2'); W.setRole(s, 'M3', 'y');
  W.setRole(s, 'M4', 'z');
  s.plasma.torch = 'PF7';
  if (extra) extra(s);
  return W.serialize(s);
}

async function open(size, saved, opt) {
  const ctx = await browser.newContext({ hasTouch: true, viewport: size });
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const uploads = [];
  await page.route('**/server/files/config/**', (r) => r.fulfill({
    status: 200, contentType: 'text/plain', body: SIMCFG }));
  await page.route('**/server/files/upload', (r) => {
    uploads.push(r.request().postData() || '');
    r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.addInitScript((text) => localStorage.setItem(
    'unimo-setup-progress', text), saved);
  await page.addInitScript(fakeApi, Object.assign({ admin: true }, opt));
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
  await page.locator('#btn-wizard').tap();
  await page.waitForSelector('#setup .su-form');
  return { page, errors, uploads, close: () => ctx.close() };
}

const SIZES = [{ width: 820, height: 1180 }, { width: 1180, height: 820 },
  { width: 1280, height: 1024 }];

for (const size of SIZES) {
  test('summary: buttons Edit inside their cards, texts whole ('
    + size.width + '×' + size.height + ')', async () => {
    const u = await open(size, state(11, (s) => {
      W.setRole(s, 'M5', 'a'); W.setRole(s, 'M6', 'lin');
      s.axes.u_M6.name = 'Posuv tyče, dlhý názov pomocnej osi';
      s.ws_edited = true;
    }));
    const { page } = u;
    await page.waitForSelector('#setup .su-sumc');
    const r = await page.evaluate(() => [...document.querySelectorAll(
      '#setup .su-sumc')].map((c) => {
      const cb = c.getBoundingClientRect();
      const bt = c.querySelector('button').getBoundingClientRect();
      const b = c.querySelector('b');
      const sp = c.querySelector('span').getBoundingClientRect();
      return { l: bt.left >= cb.left, r: bt.right <= cb.right,
        t: bt.top >= cb.top - 1, b: bt.bottom <= cb.bottom + 1,
        cut: b.scrollWidth > b.clientWidth + 1,
        gap: sp.right <= bt.left + 1, h: bt.height,
        text: b.textContent };
    }));
    assert.ok(r.length >= 8, 'cards: ' + r.length);
    for (const c of r) {
      assert.ok(c.l && c.r && c.t && c.b, 'button inside: ' + JSON.stringify(c));
      assert.ok(!c.cut, 'text whole: ' + JSON.stringify(c));
      assert.ok(c.gap, 'text does not run under the button');
      assert.ok(c.h >= 44, 'touch size');
    }
    // the cards do not overlap each other
    const boxes = await page.evaluate(() => [...document.querySelectorAll(
      '#setup .su-sumc')].map((c) => {
      const b = c.getBoundingClientRect();
      return [b.left, b.top, b.right, b.bottom];
    }));
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        assert.ok(a[2] <= b[0] + 1 || b[2] <= a[0] + 1 || a[3] <= b[1] + 1
          || b[3] <= a[1] + 1, 'cards ' + i + ' and ' + j + ' overlap');
      }
    }
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

test('roles: every output of the board has a job, a used one is refused',
  async () => {
    const u = await open(SIZES[2], state(3));
    const { page } = u;
    await page.waitForSelector('#setup .su-role');
    // the number of outputs comes from the board (M8P: 8)
    assert.equal(await page.locator('#setup .su-role').count(), 8);
    assert.equal(await page.locator('#setup .su-role select[data-role=M7]')
      .inputValue(), '');
    // the X role is held by M1: M7 cannot get it, and says why
    const opt = page.locator('#setup select[data-role=M7] option[value=x]');
    assert.equal(await opt.isDisabled(), true);
    assert.match(await opt.textContent(), /už používa M1/);
    // M7 becomes an auxiliary linear axis with a name of its own
    await page.selectOption('#setup select[data-role=M7]', 'lin');
    await page.waitForSelector('#setup .su-role input');
    await page.fill('#setup .su-role input', 'Posuv tyče');
    await page.press('#setup .su-role input', 'Tab');
    await page.waitForFunction(() => /Posuv tyče/.test(document
      .querySelector('#setup .su-art').textContent));
    // M7 is taken: the axis form of Y cannot take it either
    await page.selectOption('#setup select[data-role=M8]', 'rot');
    assert.equal(await page.locator('#setup select[data-role=M8]')
      .inputValue(), 'rot');
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('sim: "Use in the simulation" replaces nothing of the board and keeps '
  + 'a backup; a real machine saves as before', async () => {
  const u = await open(SIZES[2], state(11, (s) => {
    W.setRole(s, 'M5', 'a');
    s.axes.x.travel_max = 3000;
    s.ws_edited = true;
  }), { sim: true });
  const { page } = u;
  await page.waitForSelector('#setup .su-save');
  // no button that writes the config of a real board
  assert.equal(await page.locator('#setup [data-act=save-cfg]').count(), 0);
  assert.match(await page.textContent('#setup .su-form'), /simulácia/i);
  await page.locator('#setup [data-act=use-sim]').tap();
  await page.locator('.modal-back [data-a="1"]').tap();
  await page.waitForSelector('#setup .su-form .su-msg.ok');
  assert.equal(u.uploads.length, 1);
  const body = u.uploads[0];
  assert.match(body, /position_max: 3000/);
  assert.match(body, /\[cnc_axis a\]/);
  assert.match(body, /gpiochip0\/gpio0/);       // the simulated pins stay
  assert.ok(!/PF4|PB1/.test(body), 'no pin of the real board');
  const copies = await page.evaluate(() => window.fake.calls.filter((c) =>
    c[0] === 'server.files.copy').length);
  assert.equal(copies, 1, 'backup first');
  await u.close();
});

test('workspace left at the default is reported', async () => {
  const u = await open(SIZES[2], state(11));
  await u.page.waitForSelector('#setup .su-msg.warn');
  assert.match(await u.page.textContent('#setup .su-form'),
    /predvolenej hodnote/);
  await u.page.locator('#setup [data-act=goto][data-arg="4"]').first().tap();
  await u.page.waitForSelector('#setup .su-ws');
  await u.close();
});
