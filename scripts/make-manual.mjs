// Pictures and PDF of the operator manual (studio/app/help)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Usage: node scripts/make-manual.mjs [sk|en]
// Runs the real Studio against the fake API of the browser tests (no core,
// no machine, invented data), takes a picture of every screen named in
// help/<lang>.md and prints the text with the pictures as
// help/manual-<lang>.pdf. Run it again after a change of the text, of the
// screens or of the product name. Needs PLAYWRIGHT_DIR and CHROME_PATH
// like the browser tests.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, launch, fakeApi } from '../test/studio/browser/studio_page.mjs';
import { chapters } from '../studio/app/js/help.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HELP = join(ROOT, 'studio/app/help');
const SIZE = { width: 1180, height: 820 };
const DAY = 86400;
const T0 = Date.UTC(2026, 0, 14, 8) / 1000;

const RUNS = [
  ['Z-101', 'priruba-160.nc', 'S235 10 mm', 8, 1460, 24, 9.8, 'completed'],
  ['Z-101', 'vystuha.nc', 'S235 10 mm', 24, 1980, 48, 14.2, 'completed'],
  ['Z-102', 'drziak-L.nc', 'S235 5 mm', 6, 640, 18, 5.1, 'aborted'],
  ['Z-102', 'drziak-L.nc', 'S235 5 mm', 12, 1210, 36, 10.3, 'completed'],
  ['Z-103', 'platna-400.nc', 'S355 8 mm', 4, 905, 20, 7.6, 'completed'],
].map(([job, file, mat, n, sec, prc, m, result], i) => ({ id: i + 1,
  start_ts: T0 + DAY - i * 5400, end_ts: T0 + DAY - i * 5400 + sec,
  duration_s: sec, cut_s: sec * 0.7, arc_s: sec * 0.75, paused_s: 0,
  operator: 'Peter', job_no: job, filename: file, parts: '', pieces: n,
  material: mat, thickness: parseFloat(mat.split(' ')[1]), result,
  cut_len_mm: m * 1000, pierces: prc, detail: '', note: '',
  machine_type: 'plasma', source: '' }));
const worn = (kind, pierces, arc, limit) => ({ kind, since: T0 - 9 * DAY,
  replaced_by: 'Peter', note: '', pierces, arc_s: arc * 60, runs: 14,
  limit_pierces: limit, limit_arc_min: 0, fraction: pierces / limit,
  warn: pierces / limit >= 0.8 ? 'near' : 'ok' });
const RATES = { hour: 60, setup: 15, pierce: 0.2, arc_min: 0.3, margin: 30,
  vat: 23, vat_payer: true, min_price: 50, kg: { s235: 1.2 } };
const COMPANY = { v: 1, name: 'Vzorová dielňa s. r. o.', address: 'Ukážková 1, '
  + '000 00 Vzorovo', ico: '00000000', dic: '0000000000',
icdph: 'SK0000000000', reg: 'OR OS Vzorovo, odd. Sro, vl. č. 0000/X',
phone: '+421 900 000 000', email: 'info@vzor.example', web: 'vzor.example',
iban: 'SK00 0000 0000 0000 0000 0000', logo: null, vat_payer: true, vat: 23,
prefix: 'CP', next_year: 2026, next_n: 1, valid_days: 14, issuers: { Test: {
  name: 'Ján Vzorový', phone: '+421 900 000 001',
  email: 'jan@vzor.example' } } };
const TEXTS = { sk: { delivery: 'do 10 prac. dní', note: '',
  pay: 'Prevodom, splatnosť 14 dní' }, en: { delivery: 'within 10 days',
  note: '', pay: 'Bank transfer, due in 14 days' } };
const CUSTOMER = { id: 1, name: 'Fiktívny odberateľ a. s.',
  person: 'Eva Príkladná', address: 'Skúšobná 25, 000 01 Testovo',
  ico: '11111111', dic: '1111111111', icdph: 'SK1111111111',
  email: 'nakup@odberatel.example' };

const ANSWERS = {
  'server.studio_history.get_runs': { runs: RUNS, total: RUNS.length },
  'server.studio_history.get_consumables': { consumables: [
    worn('electrode', 212, 96, 400), worn('nozzle', 338, 141, 400)],
  events: [{ id: 1, ts: T0 - 9 * DAY, kind: 'nozzle', operator: 'Peter',
    note: '' }] },
  'server.files.list': [['priruba-160.nc', 18400], ['vystuha.nc', 9200],
    ['platna-400.nc', 12100]].map(([path, size], i) => ({ path, size,
    modified: T0 - i * DAY })),
  'server.files.get_directory': { dirs: [], files: [T0, T0 - 7 * DAY].map(
    (ts, i) => ({ filename: 'unimo-backup-2026-01-' + (14 - i * 7)
      + '-080000.zip', size: 482000, modified: ts })) },
};

async function pictures(lang, browser, port) {
  const page = await (await browser.newContext({ viewport: SIZE,
    deviceScaleFactor: 1.25, locale: lang === 'en' ? 'en-GB' : 'sk-SK',
    timezoneId: 'Europe/Bratislava', reducedMotion: 'reduce' })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let program = '';
  await page.route('**/server/files/gcodes/*', (r) =>
    r.fulfill({ status: 200, body: program }));
  await page.addInitScript(fakeApi, { admin: true, answers: ANSWERS });
  await page.goto('http://127.0.0.1:' + port + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  });
  await page.evaluate(([l, rates]) => {
    window.studio.settings.set('lang', l);
    window.fake.rates = rates;
  }, [lang, RATES]);
  await page.reload();
  await page.waitForFunction(() => window.studio
    && !document.querySelector('.boot:not([hidden])')
    && !document.querySelector('#tabs [data-tab=prepare]').hidden);
  await page.evaluate(([r, c, k]) => Object.assign(window.fake, { rates: r,
    company: c, customers: [k] }), [RATES, Object.assign({}, COMPANY,
    TEXTS[lang]), CUSTOMER]);
  const dir = join(HELP, 'img', lang);
  await mkdir(dir, { recursive: true });
  const shot = async (name) => {
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(dir, name + '.jpg'), type: 'jpeg',
      quality: 62 });
  };
  const click = (sel) => page.locator(sel).first().click();
  const tab = (name) => click('#tabs [data-tab=' + name + ']');
  const sub = (name) => click('[data-cam=sub][data-sub=' + name + ']');
  // the way of a part through Prepare
  await tab('prepare');
  await shot('prep-import');
  await sub('shapes');
  await click('[data-cam=sh-type][data-type=flange]');
  await shot('prep-shapes');
  for (let i = 0; i < 6; i++) await click('[data-cam=sh-add]');
  await click('[data-cam=sh-type][data-type=rect]');
  for (let i = 0; i < 4; i++) await click('[data-cam=sh-add]');
  await sub('parts');
  await page.waitForTimeout(5000);
  await shot('prep-parts');
  await sub('nest');
  await page.waitForSelector('[data-cam=lay-undo]');
  await page.waitForTimeout(3000);           // the messages have gone
  await page.locator('#cam-canvas').evaluate((c) => c.scrollIntoView(
    { block: 'center' }));
  await shot('prep-nest');
  for (const s of ['torch', 'export', 'cost', 'rest']) {
    await sub(s);
    await shot('prep-' + s);
  }
  await sub('cost');
  await click('[data-cam=cost-offer]');
  await page.selectOption('[data-o=pick-customer]', '1');
  await click('[data-oa=add][data-n="0"]');
  const own = page.locator('.of-it').last();
  await own.locator('[data-o=unit]').fill('35');
  await own.locator('[data-o=cost]').fill('30');
  await page.fill('[data-o="discount.value"]', '5');
  await page.locator('.of-items').evaluate((x) => x.scrollIntoView());
  await shot('offer');
  await click('[data-oa=preview]');
  await page.waitForSelector('#offer .paper');
  await shot('offer-preview');
  await click('[data-oa=send]');
  await click('.modal-back [data-a="1"]');
  await page.waitForSelector('[data-oa=version]');
  await click('[data-oa=close]');
  program = await page.evaluate(() => window.studio.prepare.gcode());
  await page.evaluate(() => window.fake.notify('notify_status_update', [{
    print_stats: { state: 'printing', filename: 'priruba-160.nc' },
    cnc_motion: { state: 'run' }, motion_report: { live_velocity: 0,
      live_position: [0, 0, 25, 0] },
    'cnc_tool torch': { material: 'S235 10 mm' },
  }, 1]));
  await tab('run');
  await page.waitForFunction(() => /~/.test(document.getElementById(
    'pv-info').textContent));
  // loaded, not running: the buttons of the machine are not grey
  await page.evaluate(() => window.fake.notify('notify_status_update', [{
    print_stats: { state: 'standby' }, cnc_motion: { state: 'idle' } }, 2]));
  await shot('run');
  for (const x of ['files', 'probe', 'history']) {
    await tab(x);
    if (x === 'files') await click('[data-file]');
    await shot(x);
  }
  await click('[data-h=sub][data-sub=cons]');
  await shot('history-cons');
  await click('[data-h=sub][data-sub=quotes]');
  await click('[data-h=o-more]');
  await shot('history-quotes');
  await tab('materials');
  await click('[data-mat="7"]');
  await shot('materials');
  await tab('settings');
  await shot('settings');
  for (const [x, name] of [['offers', 'set-offers'], ['updates', 'updates'],
    ['backups', 'backups']]) {
    await click('[data-sec=' + x + ']');
    await shot(name);
  }
  if (errors.length) throw new Error(errors.join('\n'));
  await page.context().close();
}

const CSS = `@page { size: A4; margin: 16mm 16mm 18mm; }
@font-face { font-family: Inter; src: url(../fonts/inter-variable.woff2);
  font-weight: 100 900; }
body { font: 10.5pt/1.5 Inter, sans-serif; color: #111; margin: 0; }
.cover { height: 240mm; display: flex; flex-direction: column;
  justify-content: center; break-after: page; }
.cover h1 { font-size: 34pt; margin: 0 0 6mm; }
.cover p { color: #555; margin: 1mm 0; }
.toc { break-after: page; } .toc a { display: block; color: #111;
  text-decoration: none; padding: 1.2mm 0; border-bottom: .2mm solid #ddd; }
h2 { font-size: 16pt; margin: 9mm 0 3mm; break-after: avoid; }
img { width: 100%; max-height: 105mm; object-fit: contain;
  object-position: left; break-inside: avoid; margin: 1mm 0; }
blockquote { margin: 3mm 0; padding: 3mm 4mm; background: #fdf0d5;
  border-left: 1.2mm solid #d08a00; break-inside: avoid; }
table { width: 100%; border-collapse: collapse; }
tr { break-inside: avoid; } th, td { text-align: left; vertical-align: top;
  padding: 2mm; border-bottom: .2mm solid #ccc; }
li { margin: 1mm 0; }
.ic { width: 1.2em; height: 1.2em; vertical-align: -.25em; }`;

async function pdf(lang, browser, port) {
  const brand = JSON.parse(await readFile(join(ROOT,
    'branding/branding.json'), 'utf8'));
  const base = 'http://127.0.0.1:' + port + '/studio/help/';
  const list = chapters(await readFile(join(HELP, lang + '.md'), 'utf8'),
    (n) => 'img/' + lang + '/' + n + '.jpg', brand.studio_name);
  const en = lang === 'en';
  const title = en ? 'Operator manual' : 'Návod pre operátora';
  const html = '<!DOCTYPE html><html lang="' + lang + '"><meta '
    + 'charset="utf-8"><base href="' + base + '"><title>' + brand.studio_name
    + ' - ' + title + '</title><style>' + CSS + '</style><div class="cover">'
    + '<p>' + brand.studio_name + '</p><h1>' + title + '</h1><p>'
    + (en ? 'Plasma cutting table' : 'Plazmový rezací stôl')
    + '</p></div><div class="toc"><h2>' + (en ? 'Contents' : 'Obsah')
    + '</h2>' + list.map((c) => '<a href="#' + c.id + '">' + c.title
      + '</a>').join('') + '</div>' + list.map((c) => '<h2 id="' + c.id
      + '">' + c.title + '</h2>' + c.html.replaceAll(' loading="lazy"', ''))
    .join('');
  const page = await browser.newPage();
  // a page of the same server, so that fonts and pictures load
  await page.route('**/help/print.html', (r) => r.fulfill({ status: 200,
    contentType: 'text/html', body: html }));
  await page.goto(base + 'print.html', { waitUntil: 'networkidle' });
  const bad = await page.evaluate(() => [...document.images].filter((i) =>
    !i.naturalWidth).map((i) => i.src));
  if (bad.length) throw new Error('missing pictures: ' + bad.join(', '));
  await writeFile(join(HELP, 'manual-' + lang + '.pdf'), await page.pdf({
    preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true,
    headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;'
      + 'text-align:center;font-size:8px;color:#777"><span '
      + 'class="pageNumber"></span> / <span class="totalPages"></span></div>',
  }));
  await page.close();
}

const srv = await serve();
const browser = await launch();
try {
  for (const lang of process.argv[2] ? [process.argv[2]] : ['sk', 'en']) {
    await pictures(lang, browser, srv.address().port);
    await pdf(lang, browser, srv.address().port);
    console.log('manual-' + lang + '.pdf');
  }
} finally {
  await browser.close();
  srv.close();
}
