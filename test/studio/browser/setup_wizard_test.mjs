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

// ---- v0.7.4: the list of axes, the preset, nothing clipped ----
const countText = (page) => page.textContent('#setup .su-count b');

async function layoutProblems(page, size) {
  return page.evaluate((w) => {
    const bad = [];
    const form = document.querySelector('#setup .su-form').getBoundingClientRect();
    for (const c of document.querySelectorAll('#setup .su-axc')) {
      const r = c.getBoundingClientRect();
      if (r.left < form.left - 1 || r.right > form.right + 1) {
        bad.push('card out: ' + c.dataset.axslot);
      }
      for (const el of c.querySelectorAll('button, select')) {
        const e = el.getBoundingClientRect();
        if (e.right > r.right + 1 || e.left < r.left - 1) {
          bad.push('control out: ' + c.dataset.axslot + ' ' + el.textContent);
        }
      }
    }
    for (const el of document.querySelectorAll(
      '#setup .su-form input, #setup .su-form select, #setup .su-form '
      + 'button')) {
      const e = el.getBoundingClientRect();
      if (e.width && (e.right > form.right + 1 || e.left < form.left - 1)) {
        bad.push('field out: ' + (el.getAttribute('aria-label') || el.dataset
          .bind || el.textContent));
      }
    }
    const es = document.querySelector('#setup .estop').getBoundingClientRect();
    if (es.right > w + 1 || es.left < 0) bad.push('E-STOP out of the screen');
    const body = document.querySelector('#setup .su-body');
    if (body.scrollWidth > body.clientWidth + 1) bad.push('body scrolls sideways');
    return bad;
  }, size.width);
}

async function addAxis(page, role, name) {
  await page.locator('#setup [data-act=ax-add]').tap();
  await page.waitForSelector('#setup .su-axadd');
  await page.selectOption('#setup [data-add=role]', role);
  if (name) {
    await page.waitForSelector('#setup [data-addname]');
    await page.fill('#setup [data-addname]', name);
  }
  await page.locator('#setup [data-act=ax-add-do]').tap();
  await page.waitForFunction(() => !document.querySelector('#setup .su-axadd'));
}

for (const size of SIZES) {
  test('axes list: all 8 outputs without going back, nothing clipped ('
    + size.width + '×' + size.height + ')', async () => {
    const u = await open(size, state(8));
    const { page } = u;
    await page.waitForSelector('#setup .su-axl');
    assert.match(await countText(page), /^4 z 8 /);
    await addAxis(page, 'a');
    await addAxis(page, 'a2');
    await addAxis(page, 'lin', 'Posuv tyče');
    assert.match(await countText(page), /^7 z 8 /);
    // a name is required, a taken name is refused
    await page.locator('#setup [data-act=ax-add]').tap();
    await page.selectOption('#setup [data-add=role]', 'rot');
    await page.locator('#setup [data-act=ax-add-do]').tap();
    await page.waitForSelector('#setup .su-axadd .su-msg.err');
    await page.fill('#setup [data-addname]', 'posuv tyče');
    await page.locator('#setup [data-act=ax-add-do]').tap();
    await page.waitForFunction(() => /už má iná os/.test(document
      .querySelector('#setup .su-axadd').textContent));
    await page.fill('#setup [data-addname]', 'Otočný stôl');
    await page.locator('#setup [data-act=ax-add-do]').tap();
    await page.waitForFunction(() => !document.querySelector('#setup .su-axadd'));
    assert.match(await countText(page), /^8 z 8 /);
    assert.equal(await page.locator('#setup [data-act=ax-add]').isDisabled(),
      true);
    assert.equal(await page.locator('#setup .su-axc').count(), 8);
    assert.deepEqual(await layoutProblems(page, size), []);
    // the axis A opens its form: every field once, nothing cut off
    await page.locator('#setup .su-axc [data-act=ax-edit][data-arg=a]').tap();
    await page.waitForSelector('#setup .su-axedit');
    const labels = await page.$$eval('#setup .su-form label', (l) => l.map((x) =>
      x.textContent.trim()));
    for (const name of ['Krok motora', 'Menovitý prúd (A)',
      'Pomocný výber', 'Priemer obrobku (mm, nepovinné)']) {
      assert.equal(labels.filter((x) => x === name).length, 1, name);
    }
    assert.match(await page.textContent('#setup .su-axedit'),
      /bezpečná výška horáka/);
    assert.deepEqual(await layoutProblems(page, size), []);
    // the main axes cannot be removed, a parallel motor and an auxiliary one can
    assert.equal(await page.locator('#setup .su-axc[data-axslot=M1] '
      + '[data-act=ax-remove]').isDisabled(), true);
    await page.locator('#setup .su-axc[data-axslot=M6] [data-act=ax-remove]')
      .tap();
    await page.locator('.modal-back [data-a="1"]').tap();
    await page.waitForFunction(() => /^7 z 8 /.test(document.querySelector(
      '#setup .su-count b').textContent));
    // an output can be moved to a free one, not to a used one
    const opts = await page.$$eval('#setup select[data-axmove=M7] option',
      (o) => o.map((x) => x.value));
    assert.deepEqual(opts, ['M7', 'M6']);
    await page.selectOption('#setup select[data-axmove=M7]', 'M6');
    await page.waitForSelector('#setup .su-axc[data-axslot=M6]');
    assert.equal(await page.locator('#setup .su-axc[data-axslot=M7]').count(), 0);
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

test('preset "My machine": X X2 Y Z A A2, steps from the model', async () => {
  const u = await open(SIZES[2], state(8));
  const { page } = u;
  await page.waitForSelector('#ax-preset');
  await page.locator('#ax-preset').tap();
  await page.locator('.modal-back [data-a="1"]').tap();
  await page.waitForFunction(() => /^6 z 8 /.test(document.querySelector(
    '#setup .su-count b').textContent));
  const heads = await page.$$eval('#setup .su-axc .su-axh b', (b) => b.map((x) =>
    x.textContent));
  assert.deepEqual(heads, ['X', 'X2', 'Y', 'Z', 'A', 'A2']);
  // the steps of the A axis: 26,667 per degree (6:1 gearbox)
  await page.locator('#setup .su-axc [data-act=ax-edit][data-arg=a]').tap();
  await page.waitForSelector('#setup .su-axedit .su-calc');
  assert.match(await page.textContent('#setup .su-axedit .su-calc'), /26,667/);
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('Settings -> Axes: add an axis without the wizard, use it in the '
  + 'simulation', async () => {
  const u = await open(SIZES[2], state(8), { sim: true });
  const { page } = u;
  await page.locator('#setup [data-act=close]').first().tap();
  await page.waitForFunction(() => document.querySelector('#setup').hidden);
  await page.locator('#settings-menu [data-sec=axes]').tap();
  await page.locator('#btn-axes-add').tap();
  await page.waitForSelector('#setup .su-axl');
  assert.match(await page.textContent('#setup .su-hdr'), /Osi stroja/);
  assert.equal(await page.locator('#setup .su-ftr [data-act=next]').count(), 0);
  await addAxis(page, 'a');
  await addAxis(page, 'lin', 'Posuv tyče');
  await page.locator('#setup .su-ftr [data-act=use-sim]').tap();
  await page.locator('.modal-back [data-a="1"]').tap();
  await page.waitForSelector('#setup .su-form .su-msg.ok');
  assert.equal(u.uploads.length, 1);
  assert.match(u.uploads[0], /\[cnc_axis a\]/);
  assert.match(u.uploads[0], /label: Posuv tyče/);
  assert.deepEqual(u.errors, []);
  await u.close();
});

// every step of the wizard on the three screens: nothing runs out of the
// form, nothing sits in a hidden second column, the E-STOP stays on screen
for (const size of SIZES) {
  test('all steps fit the screen (' + size.width + '×' + size.height + ')',
    async () => {
      for (let step = 3; step <= 12; step++) {
        const u = await open(size, state(step, (s) => {
          W.setRole(s, 'M5', 'a'); W.setRole(s, 'M6', 'a2');
          W.setRole(s, 'M7', 'lin'); s.axes.u_M7.name = 'Posuv tyče';
          s.ws_edited = true;
        }));
        const { page } = u;
        await page.waitForSelector('#setup .su-form');
        const bad = await page.evaluate((w) => {
          const out = [];
          const form = document.querySelector('#setup .su-form')
            .getBoundingClientRect();
          for (const el of document.querySelectorAll('#setup .su-form '
            + 'input, #setup .su-form select, #setup .su-form button, '
            + '#setup .su-form label, #setup .su-form h2, #setup .su-form '
            + 'h3, #setup .su-form p')) {
            const e = el.getBoundingClientRect();
            if (!e.width || !e.height) continue;
            if (e.right > form.right + 1 || e.left < form.left - 1) {
              out.push((el.tagName + ' ' + (el.textContent || '').slice(0, 30)
                + ' sideways'));
            }
            if (el.scrollWidth > el.clientWidth + 2
                && !['SELECT', 'BUTTON'].includes(el.tagName)
                && getComputedStyle(el).overflowX !== 'visible') {
              out.push(el.tagName + ' cut');
            }
          }
          const es = document.querySelector('#setup .estop')
            .getBoundingClientRect();
          if (es.right > w + 1) out.push('E-STOP out of the screen');
          const body = document.querySelector('#setup .su-body');
          if (body.scrollWidth > body.clientWidth + 1) out.push('body sideways');
          const fm = document.querySelector('#setup .su-form');
          if (fm.scrollWidth > fm.clientWidth + 1) out.push('form sideways');
          return out;
        }, size.width);
        assert.deepEqual(bad, [], 'step ' + step);
        assert.deepEqual(u.errors, []);
        await u.close();
      }
    });
}
