// Studio: a tap on a number opens the keypad, on top, and saves the value
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, fakeApi, settle, calm } from './studio_page.mjs';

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
  const page = calm(await ctx.newPage());
  page.setDefaultTimeout(20000);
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
  await settle(page);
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
  await settle(u.page);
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
      await settle(u.page);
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
  await settle(u.page);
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
      await settle(page);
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
        await settle(page);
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
      await settle(page);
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
      await settle(page);
      assert.equal((await list()).find((x) => x.label === 'Z-002').state,
        'scrap');
      // back to a new sheet with the former size
      await u.press('[data-cam=sub][data-sub=nest]');
      await page.selectOption('[data-k="rest-sheet"]', '');
      assert.equal(await page.inputValue('[data-k="sheet.h"]'), '2500');
      assert.deepEqual(errors, []);
    });
}

// Nothing sticks out of the page and no two controls lie over each other
async function tidy(page, root, what) {
  const bad = await page.evaluate((sel) => {
    const out = [];
    const el = document.querySelector(sel);
    if (document.documentElement.scrollWidth > innerWidth) out.push('page');
    for (const b of [el, ...el.querySelectorAll('.of-body')]) {
      if (b.scrollWidth > b.clientWidth + 1) out.push('scroll ' + b.className);
    }
    const c = [...el.querySelectorAll('button, input:not([hidden]), select, '
      + 'textarea, a.btn')].filter((x) => x.offsetParent);
    const r = c.map((x) => x.getBoundingClientRect());
    r.forEach((q, i) => {
      const name = c[i].textContent.slice(0, 20) || c[i].dataset.o
        || c[i].dataset.f;
      if (q.left < -1 || q.right > innerWidth + 1) out.push('out ' + name);
      if (c[i].scrollWidth > c[i].clientWidth + 2
        && c[i].tagName === 'BUTTON') out.push('text ' + name);
      if (q.height < 24) out.push('low ' + name);
      // the page scrolls below these two
      if (c[i].closest('.of-foot, .of-bar')) return;
      r.slice(i + 1).forEach((w, j) => {
        if (c[i + 1 + j].closest('.of-foot, .of-bar')) return;
        if (Math.min(q.right, w.right) - Math.max(q.left, w.left) > 1
          && Math.min(q.bottom, w.bottom) - Math.max(q.top, w.top) > 1) {
          out.push('over ' + name + ' / ' + (c[i + 1 + j].textContent
            .slice(0, 20) || c[i + 1 + j].dataset.o));
        }
      });
    });
    return out;
  }, root);
  assert.deepEqual(bad, [], what);
}

for (const s of SCREENS) {
  test('price and offer: rates, company, editor, PDF, list (' + s.name + ')',
    { timeout: 120000 }, async () => {
      const u = await open(s, {});
      const page = u.page;
      const shot = async (n) => {
        if (process.env.SHOTS) {
          await settle(page);
          await page.screenshot({ path: process.env.SHOTS + '/' + n + '-'
            + s.name.replace(/\W/g, '') + '.png' });
        }
      };
      const fill = async (k, v) => {
        await page.fill('[data-k="cost:' + k + '"]', v);
        await page.press('[data-k="cost:' + k + '"]', 'Tab');
      };
      const say = (sel) => page.locator(sel).first().textContent();
      const yes = () => u.press('.modal-back [data-a="1"]');
      const fake = (f) => page.evaluate(f);
      await u.tab('prepare');
      await u.press('[data-cam=sub][data-sub=shapes]');
      await u.press('[data-cam=sh-type][data-type=rect]');
      await u.press('[data-cam=sh-add]');
      await u.press('[data-cam=sub][data-sub=cost]');
      assert.equal(await page.locator('[data-k^="cost:"]').count(), 0);
      // log in on the same page
      await u.press('#hdr-role');
      await enter(u, '1234');
      await page.waitForSelector('[data-cam=cost-offer]');
      assert.equal(await page.locator('.cam-warn li').count(), 3);
      await fill('r.hour', '60');
      await fill('r.pierce', '0.2');
      await fill('kg', '1.2');
      await fill('r.margin', '25');
      assert.equal(await page.locator('.cam-warn li').count(), 0);
      await fill('r.min_price', '900');
      assert.match(await say('.cam-warn li'), /minimálnou cenou/);
      await fill('r.min_price', '0');
      await u.press('[data-cam=cost-rates]');
      await page.waitForFunction(() => window.fake.rates
        && window.fake.rates.hour === 60);
      await page.waitForSelector('[data-cam=cost-rates][disabled]');
      // markup 25 % of the costs is a margin of 20 % of the price
      const table = await say('.cost-table');
      assert.match(table, /Prirážka25,0 % z nákladov/);
      assert.match(table, /Marža(20,0|19,9|20,1) % z ceny bez DPH/);
      await tidy(page, '#view-prepare', 'price');
      await shot('cost');
      await u.press('[data-cam=cost-hide]');
      await page.waitForFunction(() => !document.querySelector(
        '[data-k="cost:r.hour"]'));
      assert.ok(!/Náklady|Marža|Prirážka/.test(await say('.cost-table')));
      await shot('cost-hidden');
      await u.press('[data-cam=cost-hide]');
      // company data
      await u.press('[data-cam=cost-company]');
      await page.waitForSelector('[data-f=name]');
      for (const [k, v] of [['name', 'Vzorová dielňa s. r. o.'],
        ['address', 'Ukážková 1, 000 00 Vzorovo'], ['ico', '00000000'],
        ['icdph', 'SK0000000000'], ['i.name', 'Ján Vzorový'],
        ['pay', 'Prevodom']]) {
        await page.fill('[data-f="' + k + '"]', v);
      }
      const logo = new URL('../../../branding/logo.svg', import.meta.url)
        .pathname;
      await page.setInputFiles('[data-f=logo]', logo);
      await page.waitForSelector('[data-co=logo-rm]');
      await page.setInputFiles('[data-f=sign]', logo);
      await page.waitForSelector('[data-co=sign-rm]');
      await tidy(page, '#view-settings', 'company');
      await page.locator('#set-company').evaluate((x) => x.scrollIntoView());
      await shot('company');
      await u.press('[data-co=save]');
      await page.waitForFunction(() => window.fake.company);
      assert.equal(await fake(() => window.fake.company.issuers.Test.name),
        'Ján Vzorový');
      // the offer
      await u.tab('prepare');
      await fill('job_no', 'Z-77');
      await u.press('[data-cam=cost-offer]');
      await page.waitForSelector('#offer [data-oa=preview]');
      await page.fill('[data-o="customer.name"]', 'Fiktívny a. s.');
      await page.fill('[data-o="customer.address"]', 'Skúšobná 25');
      await u.press('[data-oa=customer-save]');
      await page.waitForFunction(() => window.fake.customers.length === 1);
      assert.equal(await page.inputValue('[data-o="issuer.name"]'),
        'Ján Vzorový');
      const part = '[data-i="0"]';
      const before = await say('[data-out=total] b');
      await page.fill('[data-o=qty]' + part, '10');
      assert.notEqual(await say('[data-out=total] b'), before);
      assert.match(await say('[data-out=admin]'), /iný ako v rozložení/);
      await page.fill('[data-o=unit]' + part, '0.01');
      assert.match(await say('[data-out=admin]'), /pod nákladmi/);
      assert.match(await say('[data-out=m-0]'), /upravené ručne.*marža -/s);
      await shot('offer-low');
      // costs hidden: only a neutral note
      await u.press('[data-oa=hide]');
      assert.equal(await say('[data-out=admin]'), 'Skontroluj cenu.');
      assert.ok(!/náklad|marža|prirážka/i.test(await page.evaluate(() =>
        document.querySelector('#offer .of-lay').innerText)));
      await u.press('[data-oa=hide]');
      await u.press('[data-oa=recalc]');
      await page.fill('[data-o=qty]' + part, '1');
      await u.press('[data-oa=add][data-n="0"]');
      await page.fill('[data-o=unit][data-i="1"]', '35');
      assert.match(await say('[data-out=admin]'), /nemá zadaný/);
      await page.fill('[data-o=cost][data-i="1"]', '30');
      await page.fill('[data-o="discount.value"]', '5');
      assert.equal(await page.locator('[data-out=admin] li').count(), 0);
      await tidy(page, '#offer', 'editor');
      await page.evaluate(() => { document.querySelector('.of-body')
        .scrollTop = 0; });
      await shot('offer-top');
      await page.locator('.of-items').evaluate((x) => x.scrollIntoView());
      await shot('offer-items');
      // the time limit of the login: nothing on the screen, work kept
      const total = await say('[data-out=total] b');
      await fake(() => { window.fake.admin = false;
        window.fake.notify('notify_studio_access_changed', []); });
      await page.evaluate(() => window.studio.access.refresh());
      await page.waitForFunction(() => document.querySelector('#offer')
        .innerHTML === '');
      await u.press('#hdr-role');
      await enter(u, '1234');
      await page.waitForSelector('#offer [data-oa=preview]');
      assert.equal(await say('[data-out=total] b'), total);
      // preview = file
      await u.press('[data-oa=preview]');
      await page.waitForSelector('#offer .paper');
      const paper = await say('#offer .of-pages');
      for (const k of ['CP-2026-001', 'Z-77', 'Fiktívny a. s.', 'Doprava',
        'Zľava 5 %', 'Vzorová dielňa']) assert.ok(paper.includes(k), k);
      assert.ok(!/marža|náklad|prirážka/i.test(paper));
      await tidy(page, '#offer', 'preview');
      await shot('preview');
      for (const kind of ['pdf', 'csv']) {
        const wait = page.waitForEvent('download');
        await u.press('[data-file=' + kind + ']');
        const d = await wait;
        assert.equal(d.suggestedFilename(), 'ponuka-CP-2026-001.' + kind);
        if (process.env.SHOTS) {
          await d.saveAs(process.env.SHOTS + '/ponuka.' + kind);
        }
      }
      // sent: locked, a change makes version 2
      await u.press('[data-oa=send]');
      await yes();
      await page.waitForSelector('[data-oa=version]');
      assert.equal(await page.locator('[data-oa=edit]').count(), 0);
      assert.equal(await fake(() => window.fake.offers[0].frozen.name),
        'Vzorová dielňa s. r. o.');
      await tidy(page, '#offer', 'sent');
      await shot('sent');
      await u.press('[data-oa=version]');
      await page.waitForSelector('#offer [data-o="customer.name"]');
      assert.match(await say('.of-bar b'), /CP-2026-001 · verzia 2/);
      await page.fill('[data-o="note"]', 'zmena');
      await u.press('[data-oa=close]');           // asks: not saved
      await yes();
      await page.waitForFunction(() => document.querySelector('#offer')
        .hidden);
      // the list and the reality twice as long as the estimate
      await page.evaluate(() => { const c = window.fake.offers[0].calc;
        window.fake.actual = { runs: 1, duration_s: c.seconds * 2,
          pierces: c.pierces, arc_s: c.arc, cut_len_mm: c.cut,
          pieces: c.pieces }; });
      await u.tab('history');
      await u.press('[data-h=sub][data-sub=quotes]');
      await page.waitForFunction(() => document.querySelectorAll('.of-row')
        .length === 2);
      await page.selectOption('[data-of=state]', 'sent');
      assert.equal(await page.locator('.of-row').count(), 1);
      await page.fill('[data-of=q]', 'fiktivny');  // without the accents
      assert.equal(await page.locator('.of-row').count(), 1);
      await page.fill('[data-of=q]', 'nič také');
      assert.equal(await page.locator('.of-row').count(), 0);
      await page.fill('[data-of=q]', '');
      await u.press('[data-h=o-more]');
      assert.match(await say('.of-row .cost-table'), /\+100 %/);
      await tidy(page, '#view-history', 'list');
      await shot('offers');
      await u.press('[data-h=o-state][data-s=accepted]');
      await page.waitForFunction(() => window.fake.offers[1].state
        === 'accepted');
      await page.selectOption('[data-of=state]', '');
      await u.press('.of-row:nth-child(2) [data-h=o-open]');
      await page.waitForSelector('#offer .paper');
      await u.press('[data-oa=copy]');
      await page.waitForSelector('#offer [data-oa=save]');
      await u.press('[data-oa=save]');
      await page.waitForFunction(() => window.fake.offers.length === 3);
      assert.equal(await fake(() => window.fake.offers[0].number),
        'CP-2026-002');
      await u.press('[data-oa=close]');
      await u.press('[data-h=sub][data-sub=customers]');
      await page.waitForSelector('[data-h=k-edit]');
      await u.press('[data-h=k-edit]');
      await page.fill('[data-ok=ico]', '11111111');
      await tidy(page, '#view-history', 'customer');
      await shot('customer');
      await u.press('[data-h=k-save]');
      await page.waitForFunction(() => window.fake.customers[0].ico
        === '11111111');
      // after a logout nothing stays on the screen
      await u.press('#hdr-role');
      if (await page.locator('.modal-back').count()) await yes();
      await page.waitForFunction(() => !document.querySelector(
        '#hist-body .cost-q'));
      assert.ok(!/Fiktívny/.test(await page.textContent('#hist-body')));
      assert.deepEqual(u.errors, []);
    });
}

test('price: a quote saved by v0.5.0 stays readable', async () => {
  const u = await open(SCREENS[2], { admin: true });
  await u.page.evaluate(() => {
    window.fake.rates = { vat_payer: false, firm: { name: 'Stará dielňa',
      ids: 'IČO: 12345678' } };
    window.fake.quotes = { 'Z-5': { job_no: 'Z-5', ts: 1790000000,
      customer: 'Ján Vymyslený', material: 'S235 10 mm', thickness: 10,
      rates: { currency: 'EUR', vat_payer: false },
      calc: { price: 20, cost: 15, margin: 5, seconds: 60, pierces: 1,
        cut: 100, pieces: 2, costs: {}, items: [{ name: 'Diel', w: 1, h: 1,
          kg: 1, qty: 2, unit: 10, total: 20 }] } } };
  });
  await u.tab('history');
  await u.press('[data-h=sub][data-sub=quotes]');
  await u.press('[data-h=q-open]');
  const wait = u.page.waitForEvent('download');
  await u.press('.cost-q [data-file=pdf]');
  assert.equal((await wait).suggestedFilename(), 'ponuka-Z-5.pdf');
  assert.deepEqual(u.errors, []);
  await u.close();
});

const PC = SCREENS[4];
const banner = (u) => u.page.textContent('#alarm-text');

test('connection lost: general text, no VM and no tablet', async () => {
  const u = await open(PC, {});
  await u.page.evaluate(() => window.fake.drop());
  await settle(u.page);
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
    await settle(u.page);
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
      await settle(u.page);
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
    await settle(u.page);
    assert.equal(await estops(u), 1);
    assert.deepEqual(http, ['/printer/emergency_stop']);
    assert.equal(await u.page.locator('.modal-back').count(), 0);
    await up();
    await settle(u.page);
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
    await settle(u.page);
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
    await settle(u.page);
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
      await settle(u.page);
      assert.equal(await u.page.locator('.modal-back').count(), 0, sel);
      assert.deepEqual(await sent(u), [], sel);
      assert.match(await u.page.textContent('.toast'), /novým ťuknutím/);
      if (sel === '#btn-zero-all') {       // the new tap does it
        await u.press(sel);
        await settle(u.page);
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
  await settle(u.page);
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
      await u.page.waitForFunction(() => document.querySelectorAll(
        '.toast').length === 1, null, { timeout: 15000 });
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
      // real-time: the same error is told again only after 2 s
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
      await settle(u.page);
      if (process.env.SHOTS) {
        await u.page.screenshot({ path: process.env.SHOTS + '/job-'
          + s.name.replace(/\W/g, '') + '.png' });
      }
      await closeNote(u, '#pv-msg-close');
      await status(Object.assign({ toolhead: { position: [1, 2, 3, 0] } },
        lost));
      await settle(u.page);
      assert.equal(await u.page.isVisible('#pv-msg'), false);
      // the next loss of the arc is a new message
      await status({ 'cnc_tool torch': { pause_reason: '' } });
      await settle(u.page);
      await status(lost);
      await settle(u.page);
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
    // the check runs by itself in the fake and closes with a message
    await u.page.waitForSelector('.modal-back', { state: 'detached' });
    await u.page.evaluate(() => window.fake.notify('notify_status_update',
      [{ cnc_probe: { input_verified: true } }]));
    await settle(u.page);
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
  await settle(u.page);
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
  await settle(u.page);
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
  await settle(u.page);
  assert.match(await banner(u), /Unimo sa aktualizuje/);
  assert.equal(await u.page.evaluate(() => window.fake.calls.filter((c) =>
    c[0] === 'server.unimo_update.start').length), 1);
  assert.deepEqual(u.errors, []);
  await u.close();
});

const openUpdates = async (u) => {
  await u.tab('settings');
  await u.press('#settings-menu [data-sec=updates]');
};

test('updates: a failed first question is asked again, no old list',
  async () => {
    const u = await open(PC, { admin: true });
    await u.page.evaluate(() => { window.fake.noStatus = true;
      window.fake.blink(); });
    // like a kiosk that has just started
    await u.page.evaluate(() => { window.studio.updates.unimo = null; });
    await openUpdates(u);
    await u.page.waitForFunction(() => /Načítavam…/.test(
      document.querySelector('.upd-card').textContent));
    assert.doesNotMatch(await u.page.textContent('#settings-rows'),
                        /unimo-studio/);
    await u.page.evaluate(() => { window.fake.noStatus = false; });
    await u.page.waitForSelector('[data-act=upd-uni-start]',
                                 { timeout: 12000 });
    assert.equal(await u.page.evaluate(() => window.fake.calls.some((c) =>
      c[0].startsWith('machine.update'))), false);
    assert.deepEqual(u.errors, []);
    await u.close();
  });

for (const started of [false, true]) {
  test('update: the connection is lost during the start, it '
    + (started ? 'runs' : 'did not start'), async () => {
    const u = await open(PC, { admin: true });
    await u.page.evaluate(() => { window.fake.slow = {
      'server.files.zip': 60000 }; });
    await openUpdates(u);
    await u.press('[data-act=upd-uni-start]');
    await u.press('.modal-back [data-a="1"]');
    await settle(u.page);
    await u.page.evaluate((on) => {
      window.fake.blink();
      if (on) {
        window.fake.run = { state: 'running', kind: 'update', tag: 'v0.5.0',
          percent: 40, phase: 'Služba jadra || Core service', started: 7 };
      }
    }, started);
    if (started) {
      await u.page.waitForFunction(() => /40 % *Služba jadra/.test(
        (document.querySelector('.upd-pct') || {}).textContent));
      // the other pages say it too, and no program can be started
      await u.tab('run');
      await u.page.waitForFunction(() => /Aktualizácia beží: 40 %/.test(
        (document.getElementById('upd-note') || {}).textContent));
      await u.page.evaluate(() => { window.fake.run = { state: 'failed',
        kind: 'update', tag: 'v0.5.0', started: 7,
        message: 'málo miesta || no space' }; });
      await u.page.waitForFunction(() => /málo miesta/.test(
        document.getElementById('notes').textContent));
      await openUpdates(u);
      assert.match(await u.page.textContent('.upd-card'), /málo miesta/);
    } else {
      await u.page.waitForFunction(() => /nespustila a nič sa nezmenilo/.test(
        document.getElementById('settings-rows').textContent));
      await u.page.waitForSelector('[data-act=upd-uni-start]');
    }
    assert.doesNotMatch(await u.page.textContent('body'), /server lost/);
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

test('parts of different versions: warning and no START', async () => {
  const u = await open(PC, { admin: true, job: true });
  await u.page.evaluate(() => { window.fake.link = 'v0.5.0';
    window.fake.run = null; window.fake.core = 'v0.4.0-0-g386b31788'; window.fake.blink(); });
  await u.page.waitForFunction(() => window.studio.updates.mismatch());
  // The answer of the reconnect (blink) may arrive after the status and
  // overwrite it, so send the status until the page has taken it: START
  // needs the file name from it (otherwise it asks for a program, not for
  // the versions)
  for (let n = 0; ; n++) {
    await status(u, { print_stats: { state: 'standby', filename: 'a.gcode' },
      cnc_motion: { state: 'idle' } });
    const ps = await u.page.evaluate(() => window.studio.api.status
      .print_stats || {});
    if (ps.filename === 'a.gcode' && ps.state === 'standby') break;
    assert.ok(n < 50, 'the page did not take the status');
    await settle(u.page);
  }
  await u.press('#btn-start');
  await u.page.waitForSelector('.toast-err');
  assert.match(await u.page.textContent('.toast-err'),
    /ŠTART je zablokovaný.*Core v0\.4\.0, Link v0\.5\.0/);
  assert.equal(await u.page.evaluate(() => window.fake.calls.some((c) =>
    c[0] === 'printer.print.start')), false);
  await openUpdates(u);
  assert.match(await u.page.textContent('#upd-diff'), /rôzne verzie/);
  if (process.env.SHOTS) {
    await u.page.screenshot({ path: process.env.SHOTS + '/ver-diff.png' });
  }
  assert.equal(await u.page.getAttribute('[data-act=upd-uni-start]',
                                         'data-tag'), 'v0.5.0');
  assert.deepEqual(u.errors, []);
  await u.close();
});

for (const s of [SCREENS[4], SCREENS[5]]) {
  test('icons are drawn and the pointer follows the kind of screen ('
    + s.name + ')', async () => {
    const u = await open(s, {});
    const shot = async (n) => { if (process.env.SHOTS) {
      await u.page.screenshot({ path: process.env.SHOTS + '/icons-' + n + '-'
        + s.name.replace(/\W/g, '') + '.png' }); } };
    const sizes = () => u.page.evaluate(() => ['hdr-role', 'hdr-power']
      .map((id) => {
        const r = document.querySelector('#' + id + ' svg.ic')
          .getBoundingClientRect();
        return r.width > 12 && r.height > 12;
      }));
    assert.deepEqual(await sizes(), [true, true]);
    await shot('login');
    await u.press('#hdr-role');
    await enter(u, '1234');
    await u.page.waitForFunction(() => window.studio.access.loggedIn());
    assert.deepEqual(await sizes(), [true, true]);
    // a touch screen that also acts as a mouse must not show the pointer
    for (let i = 0; i < 8; i++) {
      await u.page.mouse.move(200 + i * 40, 300);
      await u.page.waitForTimeout(20);   // real-time: the pointer guard
    }
    // real-time: the guard ignores a mouse for a while after a touch
    if (!s.touch) await u.page.waitForTimeout(4200);
    await u.page.mouse.move(300, 500);
    await u.page.mouse.move(600, 700, { steps: 4 });
    assert.equal(await u.page.evaluate(() => document.documentElement
      .classList.contains('no-cursor')), s.touch);
    await u.press('#hdr-power');
    await u.page.waitForSelector('.power-modal svg.ic');
    await shot('power');
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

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

// ------------------------------------------- plasma card and E-STOP texts
const tileText = (u, key) => u.page.evaluate((k) => {
  const x = [...document.querySelectorAll('#tool-tiles .tile')]
    .find((e) => e.querySelector('.k') && e.querySelector('.k').textContent
      .trim() === k);
  return x ? x.querySelector('.v').textContent.trim() : null;
}, key);

test('while the torch ignites the phase, torch, line and speed agree',
  async () => {
    const u = await open(PC, { admin: true, job: true });
    const TEXT = 'G21 G90\nG0 X100 Y0\nM3\nG1 X400 F1200\nM5\nM30\n';
    await u.page.route('**/server/files/gcodes/a.gcode', (r) =>
      r.fulfill({ status: 200, body: TEXT }));
    const at = async (tl, v, more) => {
      await status(u, Object.assign({ 'cnc_tool torch': tl,
        motion_report: { live_position: [100, 0, 20], live_velocity: v },
        gcode_move: { position: [0, 0, 0, 0], gcode_position: [0, 0, 0, 0] },
        virtual_sdcard: { file_position: TEXT.indexOf('M3'),
          is_active: true } }, more));
      await settle(u.page);
      return { phase: await tileText(u, 'Fáza'),
        torch: await tileText(u, 'Horák'),
        line: await u.page.textContent('#gl-cur'),
        speed: await u.page.textContent('#feed-sub') };
    };
    await status(u, { print_stats: { state: 'printing',
      filename: 'a.gcode' } });
    await u.page.waitForFunction(() => /~/.test(document.getElementById(
      'pv-info').textContent));
    const B = { program_on: true, output: 0, arc_ok: false,
      ignite_attempts: 3, ignite_attempt: 0 };
    let r = await at({ ...B, phase: 'off', cycle: 'pierce_height' }, 13.2);
    assert.equal(r.phase, 'výška prepálenia');
    assert.equal(r.torch, 'vypnutý');
    assert.match(r.line, /M3/);
    assert.equal(r.speed, '792 mm/min (Z)');
    r = await at({ ...B, phase: 'igniting', cycle: 'ignite', output: 1,
      ignite_attempt: 1 }, 13.2);
    assert.match(r.phase, /^zapaľuje/);
    assert.equal(r.torch, 'ZAPNUTÝ');
    assert.match(r.line, /M3/);
    assert.equal(r.speed, '0 mm/min');
    r = await at({ ...B, phase: 'off', cycle: 'ignite', ignite_attempt: 1 },
                 0);
    assert.equal(r.phase, 'čaká na ďalší pokus');
    r = await at({ ...B, phase: 'piercing', cycle: 'ignite', output: 1,
      arc_ok: true }, 0);
    assert.equal(r.phase, 'prepaľuje');
    assert.match(r.line, /M3/);
    r = await at({ ...B, phase: 'held', cycle: 'ignite' }, 0,
                 { cnc_motion: { state: 'held', hold: true } });
    assert.equal(r.phase, 'pozastavený');
    r = await at({ ...B, phase: 'cutting', cycle: 'cutting', output: 1,
      arc_ok: true }, 20, { cnc_motion: { state: 'run', hold: false },
      motion_report: { live_position: [200, 0, 20], live_velocity: 20 } });
    assert.equal(r.phase, 'rez');
    assert.match(r.line, /G1 X400/);
    assert.equal(r.speed, '1200 mm/min');
    assert.deepEqual(u.errors, []);
    await u.close();
  });

test('an old error goes away with a new start or a resume', async () => {
  const say = (u, x) => u.page.evaluate((v) => window.fake.notify(
    'notify_gcode_response', [v]), x);
  for (const from of ['error', 'paused']) {
    const u = await open(PC, { admin: true, job: true });
    await say(u, '!! Hlava nedosadla na plech do 40 mm. || No touch');
    await status(u, { print_stats: { state: from, filename: 'a.gcode',
      message: from === 'error' ? 'Hlava nedosadla na plech do 40 mm.' : '' },
    'cnc_tool torch': { last_error: 'Hlava nedosadla na plech do 40 mm.' } });
    await settle(u.page);
    const seen = () => u.page.evaluate(() => /nedosadla/.test(
      document.getElementById('tool-tiles').textContent
      + (document.getElementById('pv-msg').hidden ? ''
        : document.getElementById('pv-msg').textContent)
      + document.getElementById('notes').textContent));
    assert.equal(await seen(), true, from);
    await status(u, { print_stats: { state: 'printing', message: '' },
      'cnc_tool torch': { last_error: '' } });
    await settle(u.page);
    assert.equal(await seen(), false, from);
    await u.close();
  }
});

for (const s of SCREENS) {
  test('E-STOP says what happened and what to do, without firmware words ('
    + s.name + ')', async () => {
    const u = await open(s, { admin: true });
    for (const why of ['Shutdown due to webhooks request',
      'E-stop input active']) {
      await status(u, { webhooks: { state: 'shutdown',
        state_message: "MCU 'mcu' shutdown: " + why + '\nOnce the underlying'
          + ' issue is corrected, use the FIRMWARE_RESTART command' },
      cnc_safety: { state: 'estop', reason: why } });
      await settle(u.page);
      assert.equal(await u.page.textContent('#alarm-text'),
                   'Núdzové zastavenie: stroj stojí, horák je vypnutý');
      assert.equal(await u.page.isVisible('#alarm-steps'), true);
      const all = await u.page.textContent('#alarm');
      assert.match(all, /Reštartovať riadenie/);
      assert.match(all, /Zreferuj stroj/);
      assert.doesNotMatch(await u.page.evaluate(() =>
        document.body.innerText), /MCU|firmware_restart|webhooks/i);
    }
    // the button to go on is whole on the screen
    const b = await u.page.locator('#btn-alarm-restart').boundingBox();
    const vp = u.page.viewportSize();
    assert.ok(b.x >= 0 && b.x + b.width <= vp.width && b.height >= 44,
              JSON.stringify(b));
    if (process.env.SHOTS) {
      await u.page.screenshot({ path: process.env.SHOTS + '/estop-text-'
        + s.name.replace(/\W/g, '') + '.png' });
    }
    // another stop is no E-STOP and has no firmware words either
    await status(u, { cnc_safety: { state: 'alarm',
      reason: "Lost communication with MCU 'mcu'" }, webhooks: {
      state: 'shutdown', state_message: 'x' } });
    await settle(u.page);
    assert.equal(await u.page.textContent('#alarm-text'),
                 'ALARM: Stratilo sa spojenie s riadiacou doskou.');
    assert.equal(await u.page.isVisible('#alarm-steps'), false);
    await u.close();
  });
}

// ----------------------------------------------- iPad in a split window
const WIDTHS = [390, 507, 678, 820, 981, 1112, 1194, 1280, 1366, 1600];

test('header: no button lies over another in any width', async () => {
  const u = await open({ name: 'w', width: 1366, height: 1024, touch: true },
                       { admin: true });
  for (const w of WIDTHS) {
    await u.page.setViewportSize({ width: w, height: 1024 });
    await settle(u.page);
    const r = await u.page.evaluate(() => {
      const el = [...document.querySelectorAll('.topbar > *')].filter((x) =>
        x.offsetWidth && !x.classList.contains('grow'));
      const b = el.map((x) => [x.id || x.className, x.getBoundingClientRect(),
        x.scrollWidth - x.clientWidth]);
      const bad = [];
      b.forEach(([n, a, over], i) => {
        if (a.right > innerWidth + 0.5) bad.push(n + ' outside');
        if (/role-chip|estop/.test(el[i].className) && over > 1) {
          bad.push(n + ' cut');
        }
        b.slice(i + 1).forEach(([m, c]) => {
          if (a.right > c.left + 0.5) bad.push(n + ' over ' + m);
        });
      });
      const chip = document.getElementById('hdr-role');
      const ic = chip.querySelector('svg.ic');
      return { bad, icon: !!ic && ic.getBoundingClientRect().width >= 16 };
    });
    assert.deepEqual(r.bad, [], w + ' px');
    assert.equal(r.icon, true, w + ' px');
    if (process.env.SHOTS) {
      await u.page.screenshot({ path: process.env.SHOTS + '/hdr-' + w
        + '.png' });
    }
  }
  await u.close();
});

for (const s of SCREENS.concat([{ name: 'iPad half', width: 678,
  height: 1024, touch: true }])) {
  test('error message: one line over the full width, covers nothing ('
    + s.name + ')', async () => {
    const u = await open(s, { admin: true, resume: RESUME });
    const msg = 'Hlava nedosadla na plech do 40 mm. Skontroluj plech, nulu Z '
      + 'a spínač plávajúcej hlavy.';
    await u.page.evaluate((m) => window.fake.notify('notify_gcode_response',
      ['!! ' + m]), msg);
    await status(u, { print_stats: { state: 'error', filename: 'a.gcode',
      message: msg }, 'cnc_tool torch': { phase: 'off', last_error: msg } });
    await settle(u.page);
    const look = () => u.page.evaluate(() => {
      const R = (q) => document.querySelector(q).getBoundingClientRect();
      const m = R('#pv-msg');
      const col = R('.col-center');
      const hit = [];
      const cross = (n, a, b) => {
        if (a.width && b.width && a.left < b.right && b.left < a.right
            && a.top < b.bottom && b.top < a.bottom) hit.push(n);
      };
      for (const q of ['#pv-zin', '#pv-zout', '#pv-fit', '#pv-top',
        '#pv-follow', '#ring', '#btn-start']) {
        cross(q, m, R(q));
        cross('resume ' + q, R('#resume-bar'), R(q));
      }
      const b = document.getElementById('resume-open');
      return { w: m.width / col.width, h: m.height, hit,
        over: b.scrollWidth - b.clientWidth,
        n: document.body.innerText.split('Hlava nedosadla').length - 1,
        notes: document.querySelectorAll('.toast-err').length,
        hint: document.getElementById('pv-msg-hint').offsetWidth };
    });
    let r = await look();
    assert.ok(r.w > 0.98, JSON.stringify(r));
    assert.ok(r.h <= 70, JSON.stringify(r));
    assert.deepEqual(r.hit, []);
    assert.ok(r.over <= 0, JSON.stringify(r));
    assert.equal(r.notes, 0);
    assert.equal(r.hint, 0);
    assert.equal(await tileText(u, 'Fáza'), 'chyba');
    if (process.env.SHOTS) {
      await u.page.screenshot({ path: process.env.SHOTS + '/msg-'
        + s.name.replace(/\W/g, '') + '.png' });
    }
    await u.press('#pv-msg-more');
    r = await look();
    assert.ok(r.hint > 0);
    assert.deepEqual(r.hit, []);
    assert.deepEqual(u.errors, []);
    await u.close();
  });
}

const TORCH = { touch: true, pierce_height: 3.8, pierce_delay: 0.5,
  cut_height: 1.5, cut_feed: 0, amps: 0, material: '', phase: 'off' };
const starts = async (u) => (await sent(u)).filter((c) =>
  c === 'printer.print.start').length;

for (const s of [SCREENS[1], PC]) {
  test('START of plasma without a material asks first (' + s.name + ')',
    async () => {
      const u = await open(s, { admin: true });
      await status(u, { 'cnc_tool torch': TORCH,
        print_stats: { filename: 'a.gcode' } });
      await u.press('#btn-start');
      await u.page.waitForSelector('.start-check');
      assert.equal(await starts(u), 0);
      assert.match(await u.page.textContent('.sc-vals'), /3\.8 mm/);
      if (process.env.SHOTS) {
        await u.page.screenshot({ path: process.env.SHOTS + '/mat-'
          + s.name.replace(/\W/g, '') + '.png' });
      }
      await u.press('.start-check [data-a=no]');
      await settle(u.page);
      assert.equal(await starts(u), 0);
      // confirmed values: starts, and the resume of this run does not ask
      await u.press('#btn-start');
      await u.press('.start-check [data-a=vals]');
      await settle(u.page);
      assert.equal(await starts(u), 1);
      await status(u, HELD);
      await settle(u.page);
      await u.press('#btn-start');
      await settle(u.page);
      assert.equal(await u.page.locator('.start-check').count(), 0);
      assert.ok((await sent(u)).includes('CNC_RESUME'));
      await u.close();
    });
}

test('a material chosen before START is set and then it starts', async () => {
  const u = await open(PC, { admin: true });
  await status(u, { 'cnc_tool torch': TORCH,
    print_stats: { filename: 'a.gcode' } });
  await u.press('#btn-start');
  assert.equal(await u.page.isDisabled('.start-check [data-a=use]'), true);
  await u.page.selectOption('.start-check select', { index: 1 });
  const name = await u.page.inputValue('.start-check select');
  // the page now waits for the core to report the material: a plain click
  // (press() would wait until that waiting is over)
  await u.page.evaluate(() => document.querySelector(
    '.start-check [data-a=use]').click());
  await u.page.waitForFunction(() => window.fake.calls.some((c) =>
    c[0] === 'printer.gcode.script' && /SET_CNC_TOOL/.test(c[1].script)),
  null, { timeout: 15000 });
  assert.equal(await starts(u), 0);              // waits for the core
  await status(u, { 'cnc_tool torch': { material: name } });
  await u.page.waitForFunction(() => window.fake.calls.some((c) => c[0]
    === 'printer.print.start'), null, { timeout: 15000 });
  assert.ok((await sent(u)).some((c) => c.startsWith('SET_CNC_TOOL')
    && c.includes('MATERIAL="' + name + '"')));
  assert.equal(await starts(u), 1);
  await u.close();
});

test('resume without a material asks, START button and STOP window',
  async () => {
    const u = await open(PC, { admin: true, job: true });
    await status(u, Object.assign({ 'cnc_tool torch': TORCH }, HELD));
    await u.press('#btn-start');
    await u.press('.start-check [data-a=no]');
    await u.press('#btn-stop');
    await u.press('.stop-ask [data-a=on]');
    await u.page.waitForSelector('.start-check');
    assert.ok(!(await sent(u)).includes('CNC_RESUME'));
    assert.equal(await u.page.locator('.start-check select').count(), 0);
    await u.press('.start-check [data-a=vals]');
    await settle(u.page);
    assert.ok((await sent(u)).includes('CNC_RESUME'));
    assert.equal(await asks(u), 0);
    await u.close();
  });

test('simulated sheet off: offers to switch it on', async () => {
  const u = await open(PC, { admin: true });
  await status(u, { 'cnc_tool torch': Object.assign({}, TORCH,
    { material: 'S235' }), sim_io: { sheet: null },
  print_stats: { filename: 'a.gcode' } });
  await u.press('#btn-start');
  await u.page.waitForSelector('.start-check');
  assert.equal(await starts(u), 0);
  await u.press('.start-check [data-a=on]');
  await settle(u.page);
  assert.ok((await sent(u)).some((c) => c.startsWith('SIM_SHEET Z=')));
  assert.equal(await starts(u), 1);
  await u.close();
});

// --------------------------------------------------- operator manual
for (const s of SCREENS) {
  test('manual: opens at the screen in use, E-STOP stays (' + s.name + ')',
    async () => {
      const u = await open(s, {});
      const page = u.page;
      const openHelp = async () => {
        if (await page.locator('#hdr-help').isVisible()) {
          await u.press('#hdr-help');
        } else { await u.press('#btn-menu'); await u.press('#menu-help'); }
        await page.waitForSelector('#help-text h2');
      };
      await u.tab('history');
      await openHelp();
      assert.equal(await page.inputValue('#help-pick'), 'history');
      await page.waitForFunction(() => {
        const i = document.querySelector('#help-text img');
        return i && i.complete && i.naturalWidth > 0;
      });
      const wide = await page.evaluate(() => {
        const x = document.getElementById('help-text');
        return x.scrollWidth - x.clientWidth;
      });
      assert.ok(wide <= 0, 'text wider than the screen: ' + wide);
      if (process.env.SHOTS) {
        await page.screenshot({ path: process.env.SHOTS + '/help-'
          + s.name.replace(/\W/g, '') + '.png' });
      }
      // another chapter from the list
      if (await page.locator('#help-toc').isVisible()) {
        await u.press('#help-toc [data-ch=trouble]');
      } else await page.selectOption('#help-pick', 'trouble');
      assert.equal(await page.locator('#help-text table').count(), 1);
      assert.match(await page.getAttribute('#help-pdf', 'href'),
        /manual-sk\.pdf$/);
      // E-STOP works above the manual
      await u.press('#btn-estop');
      assert.ok(await page.evaluate(() => window.fake.calls.some((c) =>
        c[0] === 'printer.emergency_stop')));
      await u.press('#help-close');
      assert.equal(await page.isVisible('#help'), false);
      assert.deepEqual(u.errors, []);
      await u.close();
    });
}
