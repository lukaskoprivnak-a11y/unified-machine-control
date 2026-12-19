// Browser test of the CNC panel against the simulated machine (not CI).
//
// Needs Playwright with Chromium (npm i playwright; npx playwright install
// chromium) and the sim stack with the panel at http://<host>/cnc/.
// Usage: node scripts/cnc_panel_test.js [url] [screenshot-dir]
// Uses torch_job.gcode uploaded by "scripts/cnc_live_test.py torch".
// Moves the SIMULATED machine only - never run against a real machine.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
'use strict';
const { chromium } = require('playwright');
const URL = process.argv[2] || 'http://localhost/cnc/';
const SHOTS = process.argv[3] || '.';
async function main() {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  const txt = async (id) => (await p.textContent('#' + id))
    .replace(/\s+/g, ' ');
  const textIs = (id, value, timeout) => p.waitForFunction(
    ([i, v]) => document.getElementById(i).textContent === v, [id, value],
    { timeout: timeout || 20000 });
  const send = async (cmd) => {
    await p.fill('#console-input', cmd);
    await p.press('#console-input', 'Enter');
  };
  const machX = async () => Number(await p.textContent('#dro td.mach'));
  const show = async (label, ...ids) => {
    const vals = [];
    for (const id of ids) vals.push(await txt(id));
    console.log(label, vals.join(' | '));
  };
  const ok = {};
  await p.goto(URL);
  await textIs('conn', 'pripojené', 15000);
  await p.waitForTimeout(2000);
  // Continuous jog X+ while the button is held
  const x0 = await machX();
  await p.click('[data-step="0"]');
  const box = await p.locator('[data-jog="X"][data-dir="1"]')
    .boundingBox();
  await p.mouse.move(box.x + 10, box.y + 10);
  await p.mouse.down();
  await p.waitForTimeout(1500);
  ok.jog_running = (await txt('machine-state')) === 'jog';
  await p.mouse.up();
  await p.waitForTimeout(1200);
  ok.jog_stopped = (await txt('machine-state')) === 'nečinný';
  ok.jog_moved = (await machX()) > x0 + 5;
  // Program with a cut: check, start, hold, resume
  await send('G0 X100 Y100 Z20');
  await send('G10 L20 P1 Z0');
  await p.waitForTimeout(4000);
  await p.selectOption('#files', 'torch_job.gcode');
  await p.click('#btn-check');
  await p.waitForTimeout(1500);
  await show('check:', 'check');
  await p.click('#btn-start');
  await textIs('torch-phase', 'rez');
  await p.waitForTimeout(1500);
  ok.cutting = (await txt('torch-out')) === 'ZAP';
  await show('cutting:', 'machine-state', 'torch-out', 'job-state');
  await p.click('#btn-hold');
  await p.waitForTimeout(1500);
  ok.hold_torch_off = (await txt('torch-out')) === 'vyp';
  await show('hold:', 'machine-state', 'torch-out');
  await p.screenshot({ path: SHOTS + '/panel_hold.png' });
  await p.click('#btn-resume');
  await p.waitForTimeout(2500);
  ok.resume_relit = (await txt('torch-out')) === 'ZAP';
  await show('resume:', 'machine-state', 'torch-out', 'torch-phase');
  // Simulated E-stop, restart, homing
  await p.click('#sim-estop');
  await p.waitForTimeout(2000);
  ok.estop = (await txt('machine-state')) === 'E-STOP'
    && (await txt('torch-out')) === 'vyp';
  await show('estop:', 'machine-state', 'alarm-text', 'torch-out');
  await p.screenshot({ path: SHOTS + '/panel_estop.png' });
  await p.click('#sim-estop');
  await p.waitForTimeout(500);
  await p.click('#btn-restart');
  await p.waitForTimeout(12000);
  ok.needs_homing = await p.isVisible('#btn-home');
  await show('restart:', 'machine-state', 'alarm-text');
  await p.click('#btn-home');
  await p.waitForTimeout(25000);
  ok.homed = !(await p.isVisible('#alarm'));
  await show('homed:', 'machine-state');
  await send('G10 L2 P1 X0 Y0 Z0');
  ok.no_page_errors = errs.length === 0;
  console.log(JSON.stringify(ok), 'errors', errs);
  await b.close();
  process.exit(Object.values(ok).every(Boolean) ? 0 : 1);
}

main();
