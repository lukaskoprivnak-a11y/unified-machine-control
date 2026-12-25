// Live test of the WHOLE path of burning a profile on the simulated machine:
// the program is made by Studio, uploaded as a file and started by the
// buttons of the real Studio in a real Chromium; nothing is typed in a
// console. Tube and joker, dry run, burning, two stages, PAUSE, STOP with
// the continuation from the start of the cut, E-STOP. All the time the
// positions of the axes (live, from the core) are compared with the
// geometry of the bar: the tip of the torch is never inside the bar and the
// torch burns only a cutting height above its surface.
//
// Needs the isolated simulated stack (it never touches the VM instance and
// never a real board):
//   ~/projekty/.work7/fp-stack.sh fresh      (API :7231, Studio :8231)
//   PLAYWRIGHT_DIR=... CHROME_PATH=... node test/live/profile_fullpath.mjs
// SCENARIO=tube|joker|estop|step runs only one part. "step" starts from an
// empty list of parts: it imports a STEP file in Prepare, chooses the
// material, looks at the layout, zeroes A, measures the height, makes the dry
// run and START of all stages (no record prepared by hand).
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { gap, reach } from '../studio/profile_geom.mjs';

const req = createRequire(process.env.PLAYWRIGHT_DIR + '/');
const { chromium } = req('playwright-core');
const WEB = process.env.FP_WEB || 'http://127.0.0.1:8231';
const API = process.env.FP_API || 'http://127.0.0.1:7231';
const ONLY = process.env.SCENARIO || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the machine through the API (set-up and the observer only) ---------
async function gcode(script) {
  const r = await fetch(API + '/printer/gcode/script', { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ script }) });
  const j = await r.json();
  if (j.error) throw new Error(script + ': ' + j.error.message);
  return j.result;
}
async function status(objs) {
  const r = await fetch(API + '/printer/objects/query?' + objs.map(
    encodeURIComponent).join('&'));
  return (await r.json()).result.status;
}
async function put(key, value) {
  await fetch(API + '/server/database/item', { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ namespace: 'unimo_studio', key, value }) });
}
async function until(what, fn, ms) {
  const end = Date.now() + (ms || 30000);
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout: ' + what);
    await sleep(100);
  }
}

// ---- the observer: the tip of the torch against the bar -------------------
class Watch {
  constructor(rec) {
    this.rec = rec;
    this.problems = [];
    this.samples = 0;
    this.lit = 0;
    this.maxA = 0;
    this.minGapLit = Infinity;
    this.maxGapLit = -Infinity;
    this.on = true;
    this.task = this.loop();
  }

  async loop() {
    const objs = ['motion_report', 'cnc_axis a', 'cnc_tool torch',
      'print_stats'];
    while (this.on) {
      try {
        const st = await status(objs);
        this.check(st);
      } catch (e) { /* the core restarts: no sample */ }
      await sleep(100);
    }
  }

  check(st) {
    const lp = st.motion_report.live_position;
    const ax = st['cnc_axis a'];
    if (!lp || lp.length < 5 || !ax.geometry) return;
    const geo = { axisY: ax.geometry.axis_y,
      axisZ: ax.geometry.table_z + ax.geometry.axis_height };
    // live A: in the path mode the fifth value, else the axis itself
    const a = ax.path ? lp[4] : ax.position;
    const p = this.rec.profile;
    const g = gap(p, this.rec.kind, geo, a, { y: lp[1], z: lp[2] });
    this.samples += 1;
    this.maxA = Math.max(this.maxA, Math.abs(a));
    const lit = st['cnc_tool torch'].output === 1;
    const msg = 'X ' + lp[0].toFixed(1) + ' Y ' + lp[1].toFixed(1) + ' Z '
      + lp[2].toFixed(1) + ' A ' + a.toFixed(1) + ' gap ' + g.toFixed(2)
      + ' ' + st.print_stats.state;
    if (g < -0.5) this.problems.push('tip inside the bar: ' + msg);
    if (lit) {
      this.lit += 1;
      if (g !== Infinity) {
        this.minGapLit = Math.min(this.minGapLit, g);
        this.maxGapLit = Math.max(this.maxGapLit, g);
        // the pierce height is the highest (5.3 mm in the simulation); over
        // a rounded corner the surface falls away by its radius
        if (g < 0 || g > 6 + (p.rOuter || 0)) this.problems.push('lit out of range: ' + msg);
      }
    }
  }

  async stop() {
    this.on = false;
    await this.task;
    return this;
  }
}

// ---- the plan ---------------------------------------------------------------
const TUBE = { v: 1, type: 'profile', kind: 'tube', qty: 3,
  material: 'S235', id: 'p1', name: 'rura_40x2', saved: '2026-12-25',
  profile: { length: 500, lengthShort: null, ends: [{ angle: 0,
    azimuth: 0 }, { angle: 0, azimuth: 0 }], holes: [{ d: 10, pos: 250,
    azimuth: 90, through: true }], od: 40, wall: 2, uncertain: [] },
  reserved: {} };
const JOKER = { v: 1, type: 'profile', kind: 'rect', qty: 3,
  material: 'S235', id: 'p2', name: 'jokel_60x40', saved: '2026-12-25',
  profile: { length: 500, lengthShort: null, ends: [{ angle: 0,
    azimuth: 0 }, { angle: 0, azimuth: 0 }], holes: [{ d: 10, pos: 250,
    azimuth: 90, through: true }], w: 60, h: 40, wall: 2, rOuter: 6,
  rInner: 4, sideAzimuth: 0, uncertain: [] }, reserved: {} };

async function prepareMachine() {
  // every scenario starts from a fresh core (no virtual bar, no geometry
  // of the scenario before)
  await fetch(API + '/printer/firmware_restart', { method: 'POST' });
  await until('core ready', async () => {
    try { return (await status(['webhooks'])).webhooks.state === 'ready'; }
    catch (e) { return false; }      // the core is restarting
  }, 90000);
  await gcode('CNC_AXIS_PATH AXIS=a ON=0').catch(() => {});
  await gcode('SIM_PROFILE OFF=1').catch(() => {});
  await gcode('G28');
  await gcode('CNC_AXIS_ZERO AXIS=a');
}

async function openStudio(browser, rec, setup) {
  await put('step_profiles', { v: 1, list: rec ? [rec] : [] });
  await put('profile_active', { v: 1, id: rec ? rec.id : '' });
  await put('machine_type', 'plasma');
  await put('setup_done_v2', true);
  await put('prof_run', { v: 1, setup: Object.assign({}, setup) });
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, hasTouch: true });
  await ctx.addInitScript((v) => localStorage.setItem('unimo_prof_run', v),
    JSON.stringify(setup));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(WEB + '/studio/');
  await page.waitForFunction(() => {
    const b = document.querySelector('#tabs [data-tab=prepare]');
    return b && !b.hidden && !document.querySelector('.boot:not([hidden])');
  }, null, { timeout: 60000 });
  await page.locator('#tabs [data-tab=prepare]').click();
  await page.locator('#cam-body [data-mode=profile]').click();
  await page.waitForSelector('#cam-body .mode-bar [data-mode=profile].sel');
  await page.locator('#tabs [data-tab=run]').click();
  await page.waitForSelector(rec ? '#profile-run [data-burn]'
    : '#profile-run .pstrip', { timeout: 30000 });
  return { page, errors, close: () => ctx.close() };
}

// a picture of the screen (SHOTS=dir) and the proof that it fits without
// scrolling the page
const SHOTS = process.env.SHOTS || '';
async function shot(page, name) {
  const fit = await page.evaluate(() => {
    const v = document.getElementById('views');
    return { views: v.scrollHeight - v.clientHeight,
      doc: document.documentElement.scrollHeight - window.innerHeight,
      run: document.getElementById('view-run').scrollHeight
        - document.getElementById('view-run').clientHeight };
  });
  assert.ok(fit.views <= 1 && fit.doc <= 1 && fit.run <= 1,
    'the screen scrolls at ' + name + ': ' + JSON.stringify(fit));
  if (SHOTS) {
    await page.screenshot({ path: SHOTS + '/' + (process.env.VIEW
      || '1280x1024') + '-' + name + '.png' });
  }
}
const [VW, VH] = (process.env.VIEW || '1280x1024').split('x').map(Number);
// the orange body of the torch is somewhere in the picture
const torchVisible = (page) => page.evaluate(() => {
  const cv = document.getElementById('plive-cv');
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] > 235 && d[i + 1] > 135 && d[i + 1] < 175 && d[i + 2] < 60
      && d[i + 3] > 200) return true;
  }
  return false;
});
const panel = (page) => page.textContent('#profile-run [data-burn]');
// the two big buttons of Operation, the others are in the narrow line
const BIG = { dry: '#btn-dry', start: '#btn-start' };
async function click(page, act) {
  const sel = BIG[act] || '[data-burn-act=' + act + ']';
  await page.waitForSelector(sel + ':not([disabled])', { timeout: 30000 });
  await page.locator(sel).click();
}
const waitText = (page, re, ms) => page.waitForFunction((s) => new RegExp(s)
  .test(document.querySelector('#profile-run [data-burn]').textContent),
re.source, { timeout: ms || 60000 });
const printState = async () => (await status(['print_stats'])).print_stats
  .state;

// the measured height of the bar by the button, a virtual bar in the
// simulation
async function measure(page, w) {
  await click(page, 'measure');
  await until('height touched', async () => (await status(['cnc_axis a']))[
    'cnc_axis a'].height_touched === true, 120000);
  await waitText(page, /Pripravené|Ready/);
  await until('no bad check', async () => await page.locator(
    '.ps-msg.bad').count() === 0, 30000);
  const ax = (await status(['cnc_axis a']))['cnc_axis a'];
  assert.ok(ax.geometry.axis_height > 0);
  w.log.push('measured: axis_height ' + ax.geometry.axis_height + ' y '
    + ax.geometry.axis_y);
}

// one stage to its end; returns the state of the stage after it
async function begin(page, act) {
  await click(page, act);
  // the optional question about the job number
  const ask = await page.waitForSelector('.hist-ask [data-a=skip]',
    { timeout: 15000 }).catch(() => null);
  if (ask) await ask.click();
  await waitText(page, /Rez \d+\/\d+/);
}

async function runStage(page, act, o) {
  await begin(page, act);
  if (o && o.during) await o.during();
  await until('stage ends', async () => ['complete', 'error',
    'cancelled', 'standby'].includes(await printState()), 240000);
  await until('panel follows', async () => !/Rez \d+\/\d+/.test(await panel(
    page)), 30000);
}

async function nextStage(page, to) {
  await page.waitForSelector('.burn-push', { timeout: 60000 }).catch(
    async (e) => {
      console.log('PANEL: ' + (await panel(page)).replace(/\s+/g, ' '));
      throw e;
    });
  await shot(page, 'between-stages');
  await click(page, 'pushed');
  await click(page, 'touch');
  await until('touched', async () => {
    const err = await page.locator('#profile-run .cam-err')
      .allTextContents();
    assert.deepEqual(err, [], 'the panel reports an error');
    return (await status(['cnc_axis a']))['cnc_axis a'].height_touched
      === true;
  }, 180000);
  await page.waitForSelector('[data-burn-act=accept]', { timeout: 60000 })
    .catch(async (e) => {
      console.log('PANEL4: ' + (await panel(page)).replace(/\s+/g, ' '));
      throw e;
    });
  await click(page, 'accept');
  await waitText(page, to || /Etapa 2\/2/).catch(async (e) => {
    console.log('PANEL2: ' + (await panel(page)).replace(/\s+/g, ' '));
    throw e;
  });
}

async function checkOver(w, name, o) {
  await w.stop();
  const ax = (await status(['cnc_axis a']))['cnc_axis a'];
  assert.deepEqual(w.problems, [], name + ': ' + w.problems.slice(0, 5)
    .join('\n'));
  assert.ok(w.samples > 50, name + ': too few samples ' + w.samples);
  if (!o || !o.dry) assert.ok(w.lit > 3, name + ': the torch was not lit');
  console.log('  ok %s: %d samples, lit %d, gap lit %s..%s, max |A| %s',
    name, w.samples, w.lit, w.minGapLit === Infinity ? '-' : w.minGapLit
      .toFixed(2), w.maxGapLit === -Infinity ? '-' : w.maxGapLit.toFixed(2),
    w.maxA.toFixed(0));
  return ax;
}

// ---- the scenarios -------------------------------------------------------
async function scenarioBar(browser, rec, label) {
  console.log('== ' + label);
  await prepareMachine();
  // a work offset must not matter: the program is in machine coordinates
  await gcode('G10 L2 P1 X123 Y-45 Z-30');
  await gcode('G54');
  const u = await openStudio(browser, rec, { window: 1100 });
  const w = new Watch(rec);
  w.log = [];
  const { page } = u;
  try {
    // 0. the checks list what is missing; nothing starts before
    // before the start: the first condition that is not met and its button
    await waitText(page, /Výška tyče zmeraná dotykom/);
    await page.waitForSelector('[data-burn-act=measure]');
    assert.equal(await page.isDisabled('#btn-dry'), true);
    assert.equal(await page.isDisabled('#btn-start'), true);
    await shot(page, 'before-start');
    await measure(page, w);
    // 1. dry run of both stages (the torch never lit)
    await runStage(page, 'dry');
    assert.equal(w.lit, 0, 'the dry run must not light the torch');
    assert.equal((await status(['cnc_axis a']))['cnc_axis a'].path, false,
      'the path mode is off after a program');
    await nextStage(page);
    await runStage(page, 'dry');
    await waitText(page, /Hotovo/);
    await checkOver(w, label + ' dry run', { dry: true });
    // new stage 1 again (a new bar): the panel is rebuilt by the plan
    await page.reload();
    await page.waitForSelector('#profile-run [data-burn]', { timeout: 30000 });
    // geometry stays, the height touched stays
    const w2 = new Watch(rec);
    w2.log = [];
    await waitText(page, /Etapa 1\/2/).catch(async (e) => {
      console.log('PANEL3: ' + (await panel(page)).replace(/\s+/g, ' '));
      throw e;
    });
    // 2. burning with PAUSE in the middle of a cut
    await begin(page, 'start');
    await until('the torch is lit', async () => (await status([
      'cnc_tool torch']))['cnc_tool torch'].output === 1, 60000);
    assert.equal(await page.getAttribute('#plive-follow', 'aria-pressed'),
      'true', 'the follow of the torch is on while the program runs');
    await until('the torch is in the picture', () => torchVisible(page), 15000);
    await shot(page, 'burning');
    await page.locator('#btn-pause').click();
    await until('held', async () => (await status(['cnc_tool torch']))[
      'cnc_tool torch'].output === 0, 30000);
    await sleep(1500);
    const a0 = (await status(['motion_report'])).motion_report
      .live_position;
    await sleep(1000);
    const a1 = (await status(['motion_report'])).motion_report
      .live_position;
    for (let i = 0; i < 5; i++) {
      assert.ok(Math.abs(a0[i] - a1[i]) < 0.2, 'axis ' + i
        + ' still moves while held: ' + a0 + ' ' + a1);
    }
    await page.locator('#btn-start').click();      // Resume
    // the question about the cutting values (no material chosen)
    const ask = await page.waitForSelector('[data-a=vals]', { timeout:
      5000 }).catch(() => null);
    if (ask) await ask.click();
    await until('lit again', async () => (await status(['cnc_tool torch']))[
      'cnc_tool torch'].output === 1, 60000);
    await until('stage ends', async () => (await printState()) ===
      'complete', 300000);
    await nextStage(page);
    // 3. stage 2: STOP in the middle of a cut, then the continuation
    await begin(page, 'start');
    await until('lit', async () => (await status(['cnc_tool torch']))[
      'cnc_tool torch'].output === 1, 60000);
    await sleep(1500);
    await page.locator('#btn-stop').click();
    await page.locator('.stop-box [data-a=end], [data-a=end]').first()
      .click();
    await waitText(page, /Prerušené|Interrupted/i, 60000);
    await until('path mode off after STOP', async () => (await status([
      'cnc_axis a']))['cnc_axis a'].path === false, 30000);
    assert.equal((await status(['cnc_tool torch']))['cnc_tool torch']
      .output, 0);
    // the bar turns by hand again
    await gcode('G53 G0 Z280');
    await gcode('CNC_AXIS_JOG AXIS=a DELTA=5');
    await gcode('CNC_AXIS_JOG AXIS=a DELTA=-5');
    await begin(page, 'resume');
    await until('stage ends', async () => (await printState()) ===
      'complete', 300000);
    await waitText(page, /Hotovo/);
    await checkOver(w2, label + ' burning', {});
    assert.equal((await status(['cnc_axis a']))['cnc_axis a'].path, false);
    console.log('  ok %s: PAUSE, STOP + continuation, two stages', label);
  } finally {
    if (w.on) await w.stop();
    assert.deepEqual(u.errors, []);
    await u.close();
  }
}

async function scenarioEstop(browser) {
  console.log('== E-STOP in the middle of a cut');
  await prepareMachine();
  const u = await openStudio(browser, TUBE, { window: 1100 });
  const w = new Watch(TUBE);
  w.log = [];
  try {
    await measure(u.page, w);
    await begin(u.page, 'start');
    await until('lit', async () => (await status(['cnc_tool torch']))[
      'cnc_tool torch'].output === 1, 60000);
    await sleep(1000);
    await u.page.locator('#btn-estop').click();
    await until('shutdown', async () => (await status(['webhooks']))
      .webhooks.state === 'shutdown', 30000).catch(() => {});
    await w.stop();
    assert.deepEqual(w.problems, []);
    // the torch is off after the shutdown
    await fetch(API + '/printer/firmware_restart', { method: 'POST' });
    await until('core ready', async () => {
      try {
        return (await status(['webhooks'])).webhooks.state === 'ready';
      } catch (e) { return false; }      // the core is restarting
    }, 90000);
    assert.equal((await status(['cnc_tool torch']))['cnc_tool torch']
      .output, 0);
    console.log('  ok E-STOP: stopped, the torch is off, restart works');
  } finally {
    if (w.on) await w.stop();
    await u.close();
  }
}

// ---- from the STEP file to the last cut, nothing prepared by hand ---------
async function scenarioStep(browser) {
  console.log('== STEP import to the end');
  // a fresh core: the axis A is not zeroed, the height is not known
  await fetch(API + '/printer/firmware_restart', { method: 'POST' });
  await until('core ready', async () => {
    try { return (await status(['webhooks'])).webhooks.state === 'ready'; }
    catch (e) { return false; }
  }, 90000);
  await gcode('SIM_PROFILE OFF=1').catch(() => {});
  await gcode('G28');
  const u = await openStudio(browser, null, { window: 1100 });
  const { page } = u;
  const w = { log: [] };
  let watch = null;
  try {
    // the import: the file, the material (required), the quantity
    await page.locator('#tabs [data-tab=prepare]').click();
    await page.locator('#cam-body [data-sub=import]').click();
    await page.setInputFiles('#step-file', new URL('../studio/step/03-rura.step',
      import.meta.url).pathname, { timeout: 120000 });
    await page.waitForSelector('[data-cam=step-ok]', { timeout: 120000 });
    assert.equal(await page.isDisabled('[data-cam=step-ok]'), true,
      'the part is not saved without a material');
    await page.fill('[data-k="step:qty"]', '3');
    await page.locator('[data-k="step:qty"]').dispatchEvent('change');
    await page.selectOption('[data-k="step:material"]', 'S235');
    await page.waitForFunction(() => !document.querySelector(
      '[data-cam=step-ok]').disabled);
    await page.locator('[data-cam=step-ok]').click();
    await page.waitForSelector('[data-cam=step-rm]');
    const list = await (await fetch(API + '/server/database/item?namespace='
      + 'unimo_studio&key=step_profiles')).json();
    const rec = list.result.value.list[0];
    assert.equal(rec.material, 'S235');
    watch = new Watch(rec);
    // the layout of the cuts on the bar
    await page.locator('#cam-body [data-sub=nest]').click();
    await page.waitForSelector('#cam-body .plan-cuts', { timeout: 30000 });
    // Operation: the conditions one by one, each solved by its button
    await page.locator('#tabs [data-tab=run]').click();
    await page.waitForSelector('#profile-run [data-burn]');
    await waitText(page, /Nula osi A|Zmeraj|Domov/);
    if (/Nula osi A/.test(await panel(page))) await click(page, 'zeroa');
    await until('A zeroed', async () => (await status(['cnc_axis a']))[
      'cnc_axis a'].zeroed === true, 30000);
    await waitText(page, /Výška tyče zmeraná dotykom/);
    await measure(page, w);
    const stages = Number((/Etapa 1\/(\d+)/.exec(await panel(page)) || [])[1]);
    assert.ok(stages >= 1, 'the number of stages is shown');
    // the dry run of all stages, then START of all stages
    for (let i = 1; i <= stages; i++) {
      await runStage(page, 'dry');
      if (i < stages) await nextStage(page, new RegExp('Etapa ' + (i + 1)
        + '/' + stages));
    }
    await waitText(page, /Hotovo/);
    assert.equal(watch.lit, 0, 'the dry run must not light the torch');
    await page.reload();
    await page.waitForSelector('#profile-run [data-burn]', { timeout: 30000 });
    await waitText(page, new RegExp('Etapa 1/' + stages));
    for (let i = 1; i <= stages; i++) {
      await runStage(page, 'start');
      if (i < stages) await nextStage(page, new RegExp('Etapa ' + (i + 1)
        + '/' + stages));
    }
    await waitText(page, /Hotovo/);
    await checkOver(watch, 'step import', {});
    console.log('  ok STEP import: %d stages, dry run and burning', stages);
  } finally {
    if (watch && watch.on) await watch.stop();
    assert.deepEqual(u.errors, []);
    await u.close();
  }
}

const br = await chromium.launch({ executablePath: process.env.CHROME_PATH,
  args: ['--no-sandbox'] });
try {
  if (!ONLY || ONLY === 'tube') await scenarioBar(br, TUBE, 'tube');
  if (!ONLY || ONLY === 'joker') await scenarioBar(br, JOKER, 'joker');
  if (!ONLY || ONLY === 'estop') await scenarioEstop(br);
  if (!ONLY || ONLY === 'step') await scenarioStep(br);
  console.log('profile_fullpath OK');
} finally {
  await br.close();
}
