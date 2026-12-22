// Studio: a tap on a number opens the keypad, on top, and saves the value
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi } from './studio_page.mjs';

const SCREENS = [
  { name: 'iPhone', width: 390, height: 844, touch: true },
  { name: 'iPad split view', width: 507, height: 1080, touch: true },
  { name: 'iPad', width: 820, height: 1180, touch: true },
  { name: 'iPad landscape', width: 1180, height: 820, touch: true },
  { name: 'kiosk', width: 1280, height: 1024, touch: true },
  { name: 'desktop mouse', width: 1280, height: 1024, touch: false },
];
const RESUME = { available: true, trusted: true, busy: false,
  file_exists: true, file_rel: 'a.gcode', line: 5, lines: 20,
  parts: [{ line: 3, no: 1, label: 'A' }, { line: 12, no: 2, label: 'B' }],
  record: { file: '/x/a.gcode', state: 'stopped', reason: '',
    work: [10, 10, 5], position_trusted: true } };

let srv;
let browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => {
  if (browser) await browser.close();
  if (srv) srv.close();
});

async function open(screen, opt) {
  const ctx = await browser.newContext({ hasTouch: screen.touch,
    viewport: { width: screen.width, height: screen.height } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(fakeApi, opt || {});
  await page.goto('http://127.0.0.1:' + srv.address().port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  const press = async (sel) => {
    const l = page.locator(sel).first();
    // The answer of the server may redraw the page right now: the button
    // is then a new element, look it up again
    for (let i = 0; ; i++) {
      try { await l.scrollIntoViewIfNeeded(); break; } catch (e) {
        if (i >= 5 || !/not attached/.test(e.message)) throw e;
      }
    }
    if (screen.touch) await l.tap(); else await l.click();
  };
  const tab = async (name) => {
    if (await page.locator('#btn-menu').isVisible()) await press('#btn-menu');
    await press('#tabs [data-tab=' + name + ']');
  };
  return { page, press, tab, errors, close: () => ctx.close() };
}

// The keypad is open and nothing lies above any of its buttons
async function keypadOnTop(page) {
  await page.waitForTimeout(150);
  assert.equal(await page.isVisible('#keypad'), true, 'keypad is open');
  const bad = await page.evaluate(() => [...document.querySelectorAll(
    '#keypad button')].filter((b) => b.offsetParent).filter((b) => {
    const r = b.getBoundingClientRect();
    const el = document.elementFromPoint(r.x + r.width / 2,
      r.y + r.height / 2);
    return !(el && el.closest('#keypad'));
  }).map((b) => b.textContent));
  assert.deepEqual(bad, [], 'covered or off-screen keypad buttons');
}

// next: another keypad follows this one (PIN, then the value)
async function enter(u, digits, next) {
  await keypadOnTop(u.page);
  for (const d of digits) {
    if (await u.page.isVisible('#kp-keys')) {
      await u.press('#kp-keys [data-key="' + d + '"]');
    } else await u.page.keyboard.press(d);
  }
  await u.press('#keypad [data-kp=ok]');
  await u.page.waitForTimeout(150);
  if (next) return;
  assert.equal(await u.page.isVisible('#keypad'), false, 'keypad closed');
}

for (const s of SCREENS) {
  for (const admin of [false, true]) {
    const who = s.name + (admin ? ', logged in' : ', not logged in');

    test('shapes: a tap on a dimension edits it (' + who + ')', async () => {
      const u = await open(s, { admin });
      await u.tab('prepare');
      await u.press('[data-cam=sub][data-sub=shapes]');
      await u.press('[data-cam=sh-type][data-type=rect]');
      const dim = '[data-cam=num][data-path=w]';
      await u.press(dim);
      await enter(u, '345');
      assert.equal(await u.page.textContent(dim + ' b'), '345');
      // and it is kept after a reload
      await u.page.reload();
      await u.page.waitForTimeout(500);
      await u.tab('prepare');
      await u.press('[data-cam=sub][data-sub=shapes]');
      assert.equal(await u.page.textContent(dim + ' b'), '345');
      assert.deepEqual(u.errors, []);
      await u.close();
    });

    test('materials: a tap on a field edits it (' + who + ')', async () => {
      const u = await open(s, { admin });
      await u.tab('materials');
      await u.press('#mat-list [data-mat]');
      const field = '#mat-fields [data-mf]';
      await u.press(field);
      if (!admin) await enter(u, '1234', true);
      await enter(u, '77');
      assert.match(await u.page.textContent(field), /77/);
      await u.close();
    });

    test('position: a tap on X opens the keypad (' + who + ')', async () => {
      const u = await open(s, { admin });
      await u.press('[data-axis=X]');
      if (!admin) {                     // PIN first, then a new tap
        await enter(u, '1234');
        await u.press('[data-axis=X]');
      }
      await keypadOnTop(u.page);
      await u.press('#keypad [data-kpmode=set]');
      await enter(u, '12');
      const sent = await u.page.evaluate(() => window.fake.calls
        .filter((c) => c[0] === 'printer.gcode.script')
        .map((c) => c[1].script));
      assert.ok(sent.includes('G10 L20 P0 X12'), sent.join('|'));
      await u.close();
    });

    test('resume window: "back by" above the window (' + who + ')',
      async () => {
        const u = await open(s, { admin, resume: RESUME });
        await u.press('#resume-open');
        if (!admin) {
          await enter(u, '1234');
          await u.press('#resume-open');
        }
        await u.press('[data-rs=mode][data-mode=back]');
        await u.press('[data-rs=back]');
        await enter(u, '8');
        assert.equal(await u.page.textContent('[data-rs=back] b'), '8');
        await u.close();
      });
  }

  test('E-STOP is whole on the screen (' + s.name + ')', async () => {
    const u = await open(s, {});
    const r = await u.page.evaluate(() => {
      const b = document.getElementById('btn-estop');
      const q = b.getBoundingClientRect();
      return { left: q.left, right: q.right, w: innerWidth,
        cut: b.scrollWidth > b.clientWidth + 1 };
    });
    assert.ok(r.left >= 0 && r.right <= r.w && !r.cut, JSON.stringify(r));
    await u.close();
  });

  test('history settings: a tap on a limit edits it (' + s.name + ')',
    async () => {
      const u = await open(s, { admin: true });
      await u.tab('history');
      await u.press('[data-h=sub][data-sub=set]');
      const b = '[data-h=num][data-key=shift_hours]';
      await u.press(b);
      await enter(u, '6');
      assert.equal(await u.page.textContent(b + ' b'), '6');
      await u.close();
    });
}

test('resume window: the chosen part is where it continues', async () => {
  const u = await open(SCREENS[4], { admin: true, resume: RESUME });
  await u.press('#resume-open');
  await u.press('[data-rs=mode][data-mode=line]');
  await u.page.selectOption('[data-rs=part]', '12');
  assert.match(await u.page.textContent('[data-rs=line]'), /12/);
  await u.press('[data-rs=prepare]');
  await u.page.waitForSelector('.rs-prep');
  const sent = await u.page.evaluate(() => window.fake.calls
    .filter((c) => c[0] === 'server.studio_resume.prepare')
    .map((c) => c[1]));
  assert.deepEqual(sent, [{ mode: 'line', line: 12 }]);
  await u.close();
});

test('a tap outside still closes the keypad', async () => {
  const u = await open(SCREENS[4], { admin: true });
  await u.press('[data-axis=X]');
  await keypadOnTop(u.page);
  await u.page.touchscreen.tap(5, 1000);
  await u.page.waitForTimeout(100);
  assert.equal(await u.page.isVisible('#keypad'), false);
  await u.close();
});

test('prepare: the Fusion post can be downloaded', async () => {
  const u = await open(SCREENS[0], {});
  await u.tab('prepare');
  const href = await u.page.getAttribute('#cam-fusion', 'href');
  const r = await u.page.request.get(new URL(href, u.page.url()).href);
  assert.equal(r.status(), 200);
  assert.match(await r.text(), /CAPABILITY_JET/);
});

for (const s of [SCREENS[0], SCREENS[SCREENS.length - 1]]) {
  test('layout: a part is moved by dragging, collisions (' + s.name + ')',
    async () => {
      const u = await open(s, {});
      const page = u.page;
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await u.tab('prepare');
      await u.press('[data-cam=sub][data-sub=shapes]');
      await u.press('[data-cam=sh-type][data-type=rect]');
      await u.press('[data-cam=sh-add]');
      await u.press('[data-cam=sh-add]');
      await u.press('[data-cam=sub][data-sub=nest]');
      const undo = '[data-cam=lay-undo]';
      await page.waitForSelector(undo);       // the worker has finished
      await page.locator('#cam-canvas').scrollIntoViewIfNeeded();
      await page.waitForTimeout(100);
      assert.equal(await page.isDisabled(undo), true);
      assert.equal(await page.isDisabled('[data-cam=lay-turn]'), true);
      // the default rectangles lie side by side from the corner 10, 10
      const drag = async (a, b) => {
        const box = await page.locator('#cam-canvas').boundingBox();
        const k = box.width / 1250;
        const [from, to] = [a, b].map(([x, y]) => [box.x + x * k,
          box.y + box.height - y * k]);
        await page.mouse.move(...from);
        await page.mouse.down();
        await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
        await page.mouse.move(...to, { steps: 4 });
        await page.mouse.up();
        await page.waitForTimeout(100);
      };
      const red = () => page.locator('.cam-warn').filter({
        hasText: /Červené|Red parts/ }).count();
      await drag([40, 40], [800, 40]);         // free sheet
      assert.equal(await page.isDisabled(undo), false);
      assert.equal(await page.isDisabled('[data-cam=lay-turn]'), false);
      assert.equal(await red(), 0);
      await drag([800, 40], [1240, 40]);       // over the border
      assert.equal(await red(), 1);
      await u.press('[data-cam=sub][data-sub=export]');
      assert.equal(await page.isDisabled('[data-cam=save]'), true);
      await u.press('[data-cam=sub][data-sub=nest]');
      await u.press(undo);
      assert.equal(await red(), 0);
      await u.press('[data-cam=lay-reset]');
      assert.equal(await page.isDisabled(undo), true);
      await u.press('[data-cam=sub][data-sub=export]');
      assert.equal(await page.isDisabled('[data-cam=save]'), false);
      assert.deepEqual(errors, []);
      if (process.env.SHOTS) {
        await u.press('[data-cam=sub][data-sub=nest]');
        await page.screenshot({ path: process.env.SHOTS + '/nest-'
          + s.name.replace(/\W/g, '') + '.png', fullPage: false });
      }
    });
}

for (const s of [SCREENS[0], SCREENS[SCREENS.length - 1]]) {
  test('remnants: store, use as the sheet, mark as used (' + s.name + ')',
    async () => {
      const u = await open(s, {});
      const page = u.page;
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const list = () => page.evaluate(() => Object.values(window.fake.rest));
      await u.tab('prepare');
      await u.press('[data-cam=sub][data-sub=shapes]');
      await u.press('[data-cam=sh-type][data-type=rect]');
      await u.press('[data-cam=sh-add]');
      await u.press('[data-cam=sub][data-sub=rest]');
      await page.waitForSelector('[data-kind=rect]');
      await page.fill('[data-k="rest:place"]', 'regál 2');
      await page.press('[data-k="rest:place"]', 'Tab');
      await u.press('[data-cam=rest-save]');
      await page.waitForSelector('[data-cam=rest-use]');
      let r = (await list())[0];
      assert.equal(r.label, 'Z-001');
      assert.equal(r.place, 'regál 2');
      assert.equal(r.w, 1250);
      assert.ok(r.h > 2300 && r.h < 2500, 'height ' + r.h);
      // it becomes the sheet of the next layout
      await u.press('[data-cam=rest-use]');
      await page.waitForSelector('[data-cam=lay-undo]');
      assert.equal(Number(await page.inputValue('[data-k="sheet.h"]')), r.h);
      if (process.env.SHOTS) {
        await page.screenshot({ path: process.env.SHOTS + '/rest-nest-'
          + s.name.replace(/\W/g, '') + '.png' });
      }
      // the whole sheet with the openings replaces the first remnant
      await u.press('[data-cam=sub][data-sub=rest]');
      await u.press('[data-kind=whole]');
      await u.press('[data-cam=rest-save]');
      await page.waitForFunction(() => Object.keys(window.fake.rest)
        .length === 2);
      await page.waitForTimeout(200);
      r = await list();
      assert.equal(r.find((x) => x.label === 'Z-001').state, 'used');
      const z2 = r.find((x) => x.label === 'Z-002');
      assert.equal(z2.blocks.length, 1);
      assert.equal(z2.from, 'Z-001');
      await u.press('[data-cam=rest-use]');
      await page.waitForSelector('[data-cam=lay-undo]');
      await u.press('[data-cam=sub][data-sub=export]');
      assert.equal(await page.isDisabled('[data-cam=save]'), false);
      await u.press('[data-cam=sub][data-sub=rest]');
      if (process.env.SHOTS) {
        await page.screenshot({ path: process.env.SHOTS + '/rest-'
          + s.name.replace(/\W/g, '') + '.png', fullPage: true });
      }
      await u.press('[data-cam=rest-state][data-state=scrap]');
      await page.waitForTimeout(200);
      assert.equal((await list()).find((x) => x.label === 'Z-002').state,
        'scrap');
      // back to a new sheet with the former size
      await u.press('[data-cam=sub][data-sub=nest]');
      await page.selectOption('[data-k="rest-sheet"]', '');
      assert.equal(await page.inputValue('[data-k="sheet.h"]'), '2500');
      assert.deepEqual(errors, []);
    });
}

for (const s of [SCREENS[0], SCREENS[SCREENS.length - 1]]) {
  test('price: operator refused, rates, quote, reality (' + s.name + ')',
    async () => {
      const u = await open(s, {});
      const page = u.page;
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const shot = async (n) => {
        if (process.env.SHOTS) {
          await page.screenshot({ path: process.env.SHOTS + '/' + n + '-'
            + s.name.replace(/\W/g, '') + '.png', fullPage: true });
        }
      };
      const fill = async (k, v) => {
        await page.fill('[data-k="cost:' + k + '"]', v);
        await page.press('[data-k="cost:' + k + '"]', 'Tab');
      };
      await u.tab('prepare');
      await u.press('[data-cam=sub][data-sub=shapes]');
      await u.press('[data-cam=sh-type][data-type=rect]');
      await u.press('[data-cam=sh-add]');
      await u.press('[data-cam=sub][data-sub=cost]');
      assert.equal(await page.locator('[data-k^="cost:"]').count(), 0);
      // log in on the same page
      await u.press('#hdr-role');
      await enter(u, '1234');
      await page.waitForSelector('[data-cam=cost-save]');
      assert.equal(await page.locator('.cam-warn li').count(), 3);
      await fill('r.hour', '60');
      await fill('r.pierce', '0.2');
      await fill('kg', '1.2');
      await fill('r.margin', '20');
      assert.equal(await page.locator('.cam-warn li').count(), 0);
      await page.setInputFiles('#cost-logo', new URL(
        '../../../branding/logo.svg', import.meta.url).pathname);
      await page.waitForSelector('.cost-logo');
      await u.press('[data-cam=cost-rates]');
      await page.waitForFunction(() => window.fake.rates
        && window.fake.rates.hour === 60);
      await page.waitForSelector('[data-cam=cost-rates][disabled]');
      // no job number: nothing is stored
      await u.press('[data-cam=cost-save]');
      assert.equal(await page.evaluate(() => Object.keys(
        window.fake.quotes).length), 0);
      await fill('job_no', 'Z-77');
      await fill('customer', 'Ján Žltý');
      await u.press('[data-cam=cost-save]');
      await page.waitForFunction(() => window.fake.quotes['Z-77']);
      const q = await page.evaluate(() => window.fake.quotes['Z-77']);
      assert.equal(q.rates.logo, null);     // kept once, with the rates
      assert.ok(await page.evaluate(() => window.fake.rates.logo.jpeg.length)
        > 100);
      assert.ok(q.calc.price > 0 && q.calc.price > q.calc.cost);
      const wide = await page.evaluate(() =>
        document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 0, 'page wider than the screen by ' + wide);
      await shot('cost');
      for (const kind of ['pdf', 'csv']) {
        const wait = page.waitForEvent('download');
        await u.press('[data-cam=cost-' + kind + ']');
        const d = await wait;
        assert.equal(d.suggestedFilename(), 'ponuka-Z-77.' + kind);
        if (process.env.SHOTS) {
          await d.saveAs(process.env.SHOTS + '/ponuka.' + kind);
        }
      }
      // twice as long as the estimate
      await page.evaluate((c) => { window.fake.actual = { runs: 1,
        duration_s: c.seconds * 2, pierces: c.pierces, arc_s: c.arc,
        cut_len_mm: c.cut, pieces: c.pieces }; }, q.calc);
      await u.tab('history');
      await u.press('[data-h=sub][data-sub=quotes]');
      await page.waitForSelector('[data-h=q-open]');
      await u.press('[data-h=q-open]');
      assert.match(await page.textContent('.cost-q .cost-table'), /\+100 %/);
      await shot('quotes');
      // after a logout nothing stays on the screen (a phone has no such
      // button in the header, the handler is the same)
      await page.evaluate(() => document.getElementById('hdr-role').click());
      await page.waitForFunction(() => !document.querySelector('.cost-q'));
      assert.deepEqual(errors, []);
    });
}

const PC = SCREENS[4];
const banner = (u) => u.page.textContent('#alarm-text');

test('connection lost: general text, no VM and no tablet', async () => {
  const u = await open(PC, {});
  await u.page.evaluate(() => window.fake.drop());
  await u.page.waitForTimeout(300);
  const text = await banner(u);
  assert.match(text, /na tej istej sieti a je riadiaca jednotka stroja zapnutá/);
  assert.doesNotMatch(text, /VM|tablet/i);
  assert.equal(await u.page.isVisible('#btn-alarm-retry'), true);
  await u.close();
});

for (const from of ['this panel', 'another panel']) {
  test('restart from ' + from + ': no connection warning', async () => {
    const u = await open(PC, { admin: true });
    if (from === 'this panel') {
      await u.press('#hdr-power');
      await u.press('.power-modal [data-a=reboot]');
      await u.press('.modal-back [data-a="1"]');
    } else {
      await u.page.evaluate(() => window.fake.notify(
        'notify_studio_power_going', [{ action: 'reboot' }]));
    }
    await u.page.waitForSelector('.power-screen');
    await u.page.evaluate(() => window.fake.drop());
    await u.page.waitForTimeout(300);
    assert.equal(await banner(u), 'Systém sa reštartuje…');
    assert.match(await u.page.textContent('.power-screen h3'),
                 /Systém sa reštartuje/);
    assert.equal(await u.page.isVisible('#btn-alarm-retry'), false);
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

const sent = (u) => u.page.evaluate(() => window.fake.calls.filter((c) =>
  /^printer[.](gcode|print|emergency)/.test(c[0]))
  .map((c) => (c[1] || {}).script || c[0]));

// A finger or the mouse button goes down on an element and stays there
async function down(u, s, sel) {
  const q = await u.page.locator(sel).first().boundingBox();
  const x = q.x + q.width / 2;
  const y = q.y + q.height / 2;
  if (!s.touch) {
    await u.page.mouse.move(x, y);
    await u.page.mouse.down();
    return () => u.page.mouse.up();
  }
  const cdp = await u.page.context().newCDPSession(u.page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart',
    touchPoints: [{ x, y }] });
  return () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd',
    touchPoints: [] });
}
const status = (u, diff) => u.page.evaluate((d) => window.fake.notify(
  'notify_status_update', [d]), diff);
const HELD = { cnc_motion: { state: 'held', hold: true },
  print_stats: { state: 'paused' } };
const RUNS = { cnc_motion: { state: 'run', hold: false },
  print_stats: { state: 'printing' } };
const asks = (u) => u.page.locator('.stop-ask').count();
const estops = async (u) => (await sent(u)).filter((c) =>
  c === 'printer.emergency_stop').length;

for (const s of SCREENS) {
  test('not logged in: E-STOP, STOP and Pause work (' + s.name + ')',
    async () => {
      const u = await open(s, { job: true });
      await u.press('#btn-pause');
      await u.press('#btn-stop');
      await u.press('.stop-ask [data-a=end]');
      await u.press('#btn-estop');
      await u.page.waitForTimeout(200);
      assert.equal(await u.page.isVisible('#keypad'), false);
      assert.deepEqual(await sent(u), ['CNC_HOLD', 'CNC_HOLD', 'CNC_STOP',
        'printer.emergency_stop']);
      assert.deepEqual(u.errors, []);
      await u.close();
    });

  test('E-STOP reacts to the first touch, before the finger is up ('
    + s.name + ')', async () => {
    const u = await open(s, { job: true });
    const http = [];
    u.page.on('request', (r) => {
      if (r.method() === 'POST') http.push(new URL(r.url()).pathname);
    });
    const up = await down(u, s, '#btn-estop');
    await u.page.waitForTimeout(100);
    assert.equal(await estops(u), 1);
    assert.deepEqual(http, ['/printer/emergency_stop']);
    assert.equal(await u.page.locator('.modal-back').count(), 0);
    await up();
    await u.page.waitForTimeout(100);
    assert.equal(await estops(u), 1);             // not once more
    assert.equal(await u.page.isVisible('#keypad'), false);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

  test('E-STOP works over any open window (' + s.name + ')', async () => {
    const u = await open(s, { admin: true, resume: RESUME });
    let n = 0;
    const hit = async (what) => {
      const up = await down(u, s, '#btn-estop');
      await up();
      assert.equal(await estops(u), ++n, what);
    };
    await u.press('#hdr-power');
    await u.page.waitForSelector('.power-modal');
    await hit('power menu');
    await u.page.evaluate(() => document.querySelectorAll('.modal-back')
      .forEach((x) => x.remove()));
    await u.press('#resume-open');
    await u.page.waitForSelector('.modal-back');
    await hit('resume window');
    await u.press('[data-rs=mode][data-mode=back]').catch(() => {});
    if (await u.page.locator('[data-rs=back]').count()) {
      await u.press('[data-rs=back]');
      await u.page.waitForSelector('#keypad:not([hidden])');
      await hit('keypad over a window');
    }
    await u.page.evaluate(() => { document.querySelectorAll('.modal-back')
      .forEach((x) => x.remove()); window.studio.sleep(); });
    await u.page.waitForSelector('.sleep');
    if (process.env.SHOTS) {
      await u.page.screenshot({ path: process.env.SHOTS + '/sleep-'
        + s.name.replace(/\W/g, '') + '.png' });
    }
    await hit('dark screen');
    assert.deepEqual(u.errors, []);
    await u.close();
  });

  test('STOP holds first, then asks (' + s.name + ')', async () => {
    const u = await open(s, { admin: true, job: true });
    await u.press('#btn-stop');
    assert.deepEqual(await sent(u), ['CNC_HOLD']);
    const state = () => u.page.textContent('.stop-state');
    assert.match(await state(), /Zastavujem/);
    assert.match(await u.page.textContent('.stop-ask'),
                 /Naozaj ukončiť program\?/);
    await status(u, HELD);
    assert.match(await state(), /Stroj stojí, horák je vypnutý/);
    if (process.env.SHOTS) {
      await u.page.screenshot({ path: process.env.SHOTS + '/stop-'
        + s.name.replace(/\W/g, '') + '.png' });
    }
    // a tap beside the window or Enter decides nothing
    await u.page.keyboard.press('Enter');
    await u.page.evaluate(() => document.querySelector('.stop-ask').click());
    assert.equal(await asks(u), 1);
    assert.deepEqual(await sent(u), ['CNC_HOLD']);
    await u.press('.stop-ask [data-a=on]');
    assert.deepEqual(await sent(u), ['CNC_HOLD', 'CNC_RESUME']);
    assert.equal(await asks(u), 0);
    await status(u, RUNS);
    await u.press('#btn-stop');
    await status(u, HELD);
    await u.press('.stop-ask [data-a=end]');
    assert.deepEqual(await sent(u), ['CNC_HOLD', 'CNC_RESUME', 'CNC_HOLD',
      'CNC_STOP']);
    assert.equal(await asks(u), 0);
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

test('STOP without a login: ending works, continuing asks for the PIN',
  async () => {
    const u = await open(PC, { job: true });
    await u.press('#btn-stop');
    await status(u, HELD);
    await u.press('.stop-ask [data-a=on]');
    await u.page.waitForSelector('#keypad:not([hidden])');
    await enter(u, '1234');
    await u.page.waitForTimeout(300);
    // nothing started by the PIN alone, the window is still there
    assert.deepEqual(await sent(u), ['CNC_HOLD']);
    assert.equal(await asks(u), 1);
    await u.press('.stop-ask [data-a=on]');
    assert.deepEqual(await sent(u), ['CNC_HOLD', 'CNC_RESUME']);
    await u.close();
  });

test('the STOP window goes away with the program or a resume elsewhere',
  async () => {
    for (const end of [RUNS, { print_stats: { state: 'cancelled' } },
      { webhooks: { state: 'shutdown', state_message: 'x' } }]) {
      const u = await open(PC, { admin: true, job: true });
      await u.press('#btn-stop');
      await status(u, HELD);
      assert.equal(await asks(u), 1);
      await status(u, end);
      assert.equal(await asks(u), 0);
      await u.close();
    }
  });

test('STOP without a program stops at once and asks nothing', async () => {
  const u = await open(PC, { admin: true });
  await u.press('#btn-stop');
  assert.deepEqual(await sent(u), ['CNC_STOP']);
  assert.equal(await asks(u), 0);
  await u.close();
});

test('the restart after an E-STOP asks first', async () => {
  const u = await open(PC, { admin: true });
  const n = () => u.page.evaluate(() => window.fake.calls.filter((c) =>
    c[0] === 'printer.firmware_restart').length);
  await status(u, { webhooks: { state: 'shutdown', state_message: 'x' } });
  await u.press('#btn-alarm-restart');
  await u.press('.modal-back [data-a="0"]');
  assert.equal(await n(), 0);
  await u.press('#btn-alarm-restart');
  await u.press('.modal-back [data-a="1"]');
  assert.equal(await n(), 1);
  await u.close();
});

test('E-STOP without a connection: HTTP, and a loud error if that fails',
  async () => {
    const u = await open(PC, { admin: true });
    await u.page.evaluate(() => window.fake.drop());
    let hits = 0;
    let code = 200;
    await u.page.route('**/printer/emergency_stop', (r) => {
      hits += 1;
      return r.fulfill({ status: code, body: '{}' });
    });
    await u.press('#btn-estop');
    await u.page.waitForTimeout(200);
    assert.equal(hits, 1);
    assert.equal(await u.page.locator('.toast-err').count(), 0);
    code = 502;
    await u.press('#btn-estop');
    await u.page.waitForSelector('.toast-err');
    assert.match(await u.page.textContent('.toast-err span'),
                 /hardvérové tlačidlo/);
    await u.close();
  });

for (const s of [SCREENS[0], PC]) {
  test('not logged in: a move asks for the PIN and does not start after it ('
    + s.name + ')', async () => {
    for (const sel of s === PC ? ['[data-jog=X]', '#btn-zero-all', '#btn-home']
      : ['[data-jog=X]:visible', '[data-axis=X]']) {
      const u = await open(s, {});
      await u.press(sel);
      await enter(u, '1234');
      await u.page.waitForFunction(() => window.fake.admin);
      await u.page.waitForTimeout(500);
      assert.equal(await u.page.locator('.modal-back').count(), 0, sel);
      assert.deepEqual(await sent(u), [], sel);
      assert.match(await u.page.textContent('.toast'), /novým ťuknutím/);
      if (sel === '#btn-zero-all') {       // the new tap does it
        await u.press(sel);
        await u.page.waitForTimeout(200);
        assert.deepEqual(await sent(u), ['G10 L20 P0 X0 Y0 Z0']);
      }
      assert.deepEqual(u.errors, []);
      await u.close();
    }
  });
}

test('not logged in: console and an unlisted control', async () => {
  const u = await open(PC, {});
  await u.tab('console');
  await u.page.fill('#console-input', 'G0 X10');
  await u.page.press('#console-input', 'Enter');
  await enter(u, '1234');
  await u.page.waitForTimeout(400);
  assert.deepEqual(await sent(u), []);
  assert.equal(await u.page.inputValue('#console-input'), 'G0 X10');
  await u.close();
  const v = await open(PC, {});
  // refused by the server right after a tap: the same dialog, no error
  await v.page.click('h1, header', { position: { x: 2, y: 2 } })
    .catch(() => {});
  await v.page.evaluate(() => window.studio.api.gcode('G28')
    .catch(() => {}));
  await v.page.waitForSelector('#keypad:not([hidden])');
  await v.close();
});

// The close button: big enough, nothing over it, one tap is enough
async function closeNote(u, sel) {
  const r = await u.page.evaluate((q) => {
    const b = document.querySelector(q);
    const box = b.getBoundingClientRect();
    const [w, h] = [box.width, box.height];     // round corners: the sides
    const over = [[w / 2, h / 2], [3, h / 2], [w - 3, h / 2], [w / 2, 3],
      [w / 2, h - 3]].map(([x, y]) =>
      document.elementFromPoint(box.x + x, box.y + y)).filter((e) => e !== b)
      .map((e) => e && (e.id || e.className || e.outerHTML.slice(0, 80)));
    return { w: box.width, h: box.height, over };
  }, sel);
  assert.ok(r.w >= 44 && r.h >= 44, JSON.stringify(r));
  assert.deepEqual(r.over, [], 'covered');
  await u.press(sel);
}

const NO_CONTACT = '!! Sonda sa nedotkla plechu na celej dráhe. || '
  + 'G38.2: No trigger on probe after full movement';

for (const s of SCREENS) {
  test('error message: stays, once, closed by one tap (' + s.name + ')',
    async () => {
      const u = await open(s, { admin: true });
      await u.tab('probe');
      const say = (text) => u.page.evaluate((x) => window.fake.notify(
        'notify_gcode_response', [x]), text);
      const errs = () => u.page.locator('.toast-err').count();
      await say(NO_CONTACT);
      await say(NO_CONTACT);
      assert.equal(await errs(), 1);
      const text = await u.page.textContent('.toast-err span');
      assert.match(text, /Sonda sa nedotkla plechu/);
      assert.doesNotMatch(text, /No trigger/);
      assert.match(await u.page.textContent('#console'), /No trigger on probe/);
      // a plain message comes and goes, the error stays
      await u.page.evaluate(() => window.studio.toast('Uložené'));
      assert.equal(await u.page.locator('.toast').count(), 2);
      await u.page.waitForTimeout(4300);
      assert.equal(await u.page.locator('.toast').count(), 1);
      // the buttons that stop the machine are not covered
      const cov = await u.page.evaluate(() => {
        const b = document.getElementById('btn-estop').getBoundingClientRect();
        return document.elementFromPoint(b.x + b.width / 2,
          b.y + b.height / 2).closest('#btn-estop') !== null;
      });
      assert.ok(cov);
      if (process.env.SHOTS) {
        await u.page.screenshot({ path: process.env.SHOTS + '/err-'
          + s.name.replace(/\W/g, '') + '.png' });
      }
      await closeNote(u, '.toast-err button');
      assert.equal(await errs(), 0);
      // the answer of the same command must not open it again ...
      await say(NO_CONTACT);
      assert.equal(await errs(), 0);
      // ... a new failure later does
      await u.page.waitForTimeout(2100);
      await say(NO_CONTACT);
      assert.equal(await errs(), 1);
      await u.close();
    });

  test('job message: closed by one tap, not again (' + s.name + ')',
    async () => {
      const u = await open(s, { admin: true, resume: RESUME });
      const status = (x) => u.page.evaluate((v) => window.fake.notify(
        'notify_status_update', [v]), x);
      const lost = { 'cnc_tool torch': { phase: 'off',
        pause_reason: 'arc_lost' } };
      await status(lost);
      await u.page.waitForTimeout(300);
      if (process.env.SHOTS) {
        await u.page.screenshot({ path: process.env.SHOTS + '/job-'
          + s.name.replace(/\W/g, '') + '.png' });
      }
      await closeNote(u, '#pv-msg-close');
      await status(Object.assign({ toolhead: { position: [1, 2, 3, 0] } },
        lost));
      await u.page.waitForTimeout(400);
      assert.equal(await u.page.isVisible('#pv-msg'), false);
      // the next loss of the arc is a new message
      await status({ 'cnc_tool torch': { pause_reason: '' } });
      await u.page.waitForTimeout(300);
      await status(lost);
      await u.page.waitForTimeout(300);
      assert.equal(await u.page.isVisible('#pv-msg'), true);
      await u.close();
    });
}

for (const s of SCREENS) {
  test('START, Pause and STOP are whole on the screen (' + s.name + ')',
    async () => {
      const u = await open(s, { job: 'printing' });
      const bad = await u.page.evaluate(() => ['btn-pause', 'btn-stop',
        'btn-start'].map((id) => document.getElementById(id))
        .filter((b) => b && b.offsetParent).filter((b) => {
          const r = b.getBoundingClientRect();
          const e = document.elementFromPoint(r.x + r.width / 2,
            r.y + r.height / 2);
          return r.width < 80 || r.height < 44 || r.x < 0
            || r.right > innerWidth || r.bottom > innerHeight
            || !b.contains(e);
        }).map((b) => b.id));
      assert.deepEqual(bad, []);
      await u.close();
    });
}

test('probing: refused without a probe, with the reason', async () => {
  const u = await open(PC, { admin: true, probe: 'none' });
  await u.press('#btn-touch');
  assert.match(await u.page.textContent('.toast-err'), /nie je sonda/);
  assert.match(await u.page.textContent('#probe-why'), /cnc_probe/);
  assert.equal(await u.page.isDisabled('[data-cycle=touch]'), true);
  assert.deepEqual(await sent(u), []);
  await u.close();
});

test('probing: an input that is not verified is checked by hand first',
  async () => {
    const u = await open(PC, { admin: true, probe: 'unverified' });
    await u.press('#btn-touch');
    assert.match(await u.page.textContent('.toast-err'), /nie je overený/);
    assert.equal(await u.page.isDisabled('[data-cycle=touch]'), true);
    await u.press('[data-probe-verify]');
    await u.page.waitForSelector('#pv-step');
    await u.page.waitForSelector('.modal-back', { state: 'detached' });
    await u.page.evaluate(() => window.fake.notify('notify_status_update',
      [{ cnc_probe: { input_verified: true } }]));
    await u.page.waitForTimeout(300);
    assert.equal(await u.page.isVisible('#probe-why'), false);
    assert.deepEqual(await sent(u), []);          // nothing moved
    await u.press('[data-cycle=touch]');
    assert.deepEqual(await sent(u), ['TOUCH_OFF']);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('power menu asks for the PIN first', async () => {
  const u = await open(PC, {});
  await u.press('#hdr-power');
  await u.page.waitForTimeout(200);
  assert.equal(await u.page.locator('.power-modal').count(), 0);
  await enter(u, '1234');
  await u.press('.power-modal [data-a=shutdown]');
  await u.press('.modal-back [data-a="1"]');
  await u.page.waitForSelector('.power-screen');
  assert.match(await u.page.textContent('.power-screen h3'), /vypína/);
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('update: the tap is answered at once, steps are Slovak', async () => {
  const u = await open(PC, { admin: true });
  await u.page.evaluate(() => { window.fake.slow = {
    'server.files.zip': 1500 }; });
  await u.tab('settings');
  await u.press('#settings-menu [data-sec=updates]');
  await u.press('[data-act=upd-uni-start]');
  await u.press('.modal-back [data-a="1"]');
  await u.page.waitForTimeout(200);
  // the backup still runs: the message is there, the button is gone
  assert.match(await u.page.textContent('.upd-prog'),
               /Pripravujem aktualizáciu…/);
  assert.equal(await u.page.locator('[data-act=upd-uni-start]').count(), 0);
  assert.equal(await u.page.isDisabled('[data-act=upd-uni-check]'), true);
  await u.page.waitForFunction(() => window.fake.run);
  await u.page.evaluate(() => { window.fake.run.percent = 70;
    window.fake.run.phase = 'Webové rozhranie || Web interface'; });
  await u.page.waitForFunction(() => /70 % *Webové rozhranie/.test(
    document.querySelector('.upd-pct').textContent));
  assert.doesNotMatch(await u.page.textContent('.upd-prog'), /Web interface/);
  await u.page.evaluate(() => window.fake.drop());
  await u.page.waitForTimeout(300);
  assert.match(await banner(u), /Unimo sa aktualizuje/);
  assert.equal(await u.page.evaluate(() => window.fake.calls.filter((c) =>
    c[0] === 'server.unimo_update.start').length), 1);
  assert.deepEqual(u.errors, []);
  await u.close();
});

test('the header and the remaining time are the same estimate', async () => {
  const u = await open(PC, { admin: true, job: true });
  const TEXT = 'G21 G90\nG0 X100 Y0\nM3\nG1 X400 F1200\nM5\nG0 X0 Y200\nM30\n';
  await u.page.route('**/server/files/gcodes/a.gcode', (r) =>
    r.fulfill({ status: 200, body: TEXT }));
  const tool = (sp) => ({ 'cnc_tool torch': { touch: true, safe_height: 20,
    touch_speed: sp, switch_travel: 0, pierce_height: 4, cut_height: 1.5,
    pierce_delay: 1, cycle: '' } });
  await status(u, Object.assign({ motion_report: { live_position: [0, 0, 20] },
    gcode_move: { position: [10, 20, 30, 0] },
    print_stats: { state: 'printing', filename: 'a.gcode' } }, tool(120)));
  await u.page.waitForFunction(() => /~/.test(document.getElementById(
    'pv-info').textContent));
  const sec = (s) => { const m = s.match(/(\d+):(\d\d)/);
    return m[1] * 60 + Number(m[2]); };
  const head = async () => sec((await u.page.textContent('#pv-info'))
    .split('~')[1]);
  const left = async () => sec(await u.page.textContent('#pg-remaining'));
  const a = await head();
  assert.ok(a > 15 + 10 + 1, String(a));      // cut, touch, pierce delay
  assert.ok(Math.abs(await left() - a) <= 1, a + ' ' + await left());
  // another torch setting: both change at once
  await status(u, tool(60));
  assert.ok(await head() >= a + 9);
  assert.ok(Math.abs(await left() - await head()) <= 1);
  // the middle of the cut
  await status(u, { motion_report: { live_position: [250, 0, 1.5] },
    virtual_sdcard: { file_position: TEXT.indexOf('M5') } });
  const mid = await left();
  assert.ok(mid > 7 && mid < 14, String(mid));
  assert.deepEqual(u.errors, []);
  await u.close();
});
