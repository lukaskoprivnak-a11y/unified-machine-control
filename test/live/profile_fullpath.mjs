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
// SCENARIO=tube|joker|estop runs only one part.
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
  let st = await status(['webhooks']);
  if (st.webhooks.state !== 'ready') {
    await fetch(API + '/printer/firmware_restart', { method: 'POST' });
    await until('core ready', async () => (await status(['webhooks']))
      .webhooks.state === 'ready', 90000);
  }
  await gcode('CNC_AXIS_PATH AXIS=a ON=0').catch(() => {});
  await gcode('SIM_PROFILE OFF=1').catch(() => {});
  await gcode('G28');
  await gcode('CNC_AXIS_ZERO AXIS=a');
}

async function openStudio(browser, rec, setup) {
  await put('step_profiles', { v: 1, list: [rec] });
  await put('machine_type', 'plasma');
  await put('setup_done_v2', true);
  await put('prof_run', { v: 1, setup: Object.assign({}, setup) });
  const ctx = await browser.newContext({ viewport: { width: 1280,
    height: 1024 }, hasTouch: true });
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
  await page.waitForSelector('#profile-run [data-burn]', { timeout: 30000 });
  return { page, errors, close: () => ctx.close() };
}

const panel = (page) => page.textContent('#profile-run [data-burn]');
async function click(page, act) {
  await page.waitForSelector('[data-burn-act=' + act + ']:not([disabled])',
    { timeout: 30000 });
  await page.locator('[data-burn-act=' + act + ']').click();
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
  await waitText(page, /Výška tyče zmeraná dotykom/);
  await until('no bad check', async () => await page.locator(
    '.burn-checks li.bad').count() === 0, 30000);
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
  await waitText(page, /Beží etapa/);
}

async function runStage(page, act, o) {
  await begin(page, act);
  if (o && o.during) await o.during();
  await until('stage ends', async () => ['complete', 'error',
    'cancelled', 'standby'].includes(await printState()), 240000);
  await until('panel follows', async () => !/Beží etapa/.test(await panel(
    page)), 30000);
}

async function nextStage(page) {
  await page.waitForSelector('.burn-push', { timeout: 60000 }).catch(
    async (e) => {
      console.log('PANEL: ' + (await panel(page)).replace(/\s+/g, ' '));
      throw e;
    });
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
  await waitText(page, /ŠTART etapy 2|Etapa 2 z 2/).catch(async (e) => {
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
    await waitText(page, /Výška tyče zmeraná dotykom/);
    assert.equal(await page.isDisabled('[data-burn-act=dry]'), true);
    assert.equal(await page.isDisabled('[data-burn-act=start]'), true);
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
    await waitText(page, /ŠTART etapy 1/).catch(async (e) => {
      console.log('PANEL3: ' + (await panel(page)).replace(/\s+/g, ' '));
      throw e;
    });
    // 2. burning with PAUSE in the middle of a cut
    await begin(page, 'start');
    await until('the torch is lit', async () => (await status([
      'cnc_tool torch']))['cnc_tool torch'].output === 1, 60000);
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

const br = await chromium.launch({ executablePath: process.env.CHROME_PATH,
  args: ['--no-sandbox'] });
try {
  if (!ONLY || ONLY === 'tube') await scenarioBar(br, TUBE, 'tube');
  if (!ONLY || ONLY === 'joker') await scenarioBar(br, JOKER, 'joker');
  if (!ONLY || ONLY === 'estop') await scenarioEstop(br);
  console.log('profile_fullpath OK');
} finally {
  await br.close();
}
