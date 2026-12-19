// Browser test of the 3D printer tab of the web interface against the
// simulated Voron Tridex (scripts/sim-printer-stack.sh, not CI): layout at
// 1280x1024 and 1920x1080, 44 px targets, SK/EN texts, heaters with the
// keypad and presets, temperature graph, filament, fans, flow and speed,
// pressure advance, tool change, bed mesh from the simulated bed surface.
// Usage: node scripts/studio_print_test.js [url] [screenshot-dir]
// Heats and moves the SIMULATED printer only - never run against a real
// machine.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
'use strict';
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:8081/studio/';
const SHOTS = process.argv[3] || '.';
const SIZES = [[1280, 1024], [1920, 1080]];

async function layoutChecks(p, ok, tag) {
  const r = await p.evaluate(() => {
    const out = { overflow: [], small: [], missing: [] };
    const W = innerWidth;
    if (document.documentElement.scrollWidth > W) out.overflow.push('doc-w');
    document.querySelectorAll('button, input, a.pr-tl-file').forEach((el) => {
      if (el.closest('[hidden]') || !el.offsetParent) return;
      const b = el.getBoundingClientRect();
      if (b.width < 43.5 || b.height < 43.5) {
        out.small.push((el.id || el.textContent.trim()) + ' '
          + Math.round(b.width) + 'x' + Math.round(b.height));
      }
      // The printer page scrolls: only the width is checked
      if (b.right > W + 1) out.overflow.push(el.id || el.textContent.trim());
    });
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      if (!el.closest('[hidden]') && !el.textContent.trim()) {
        out.missing.push(el.dataset.i18n);
      }
    });
    // Untranslated keys show up as the raw key; config object names
    // (part_fan_t0, filament_t1 ...) are user content
    const names = window.studio.api.objects.map((o) => o.split(' ').pop());
    let text = document.getElementById('view-print').innerText
      + document.getElementById('tabs').innerText;
    for (const n of names) text = text.split(n).join('');
    const raw = text.match(/\b[a-z]+_[a-z_]+\b/g);
    if (raw) out.missing.push(...raw);
    return out;
  });
  console.log(tag, JSON.stringify(r));
  ok[tag + '_no_overflow'] = r.overflow.length === 0;
  ok[tag + '_targets_44'] = r.small.length === 0;
  ok[tag + '_texts'] = r.missing.length === 0;
}

async function waitStatus(p, fn, arg, timeout) {
  try {
    await p.waitForFunction(fn, arg, { timeout: timeout || 15000 });
    return true;
  } catch (e) {
    return false;
  }
}

(async () => {
  const browser = await chromium.launch();
  const ok = {};
  const errors = [];
  for (const [w, h] of SIZES) {
    const tag = w + 'x' + h;
    const p = await browser.newPage({ viewport: { width: w, height: h } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(BASE);
    await p.waitForFunction(() => window.studio.api.connected
      && window.studio.api.status.machine
      && window.studio.api.status.webhooks.state === 'ready', null,
    { timeout: 30000 });
    await p.evaluate(() => window.studio.settings.set('lang', 'sk'));
    const g = (s) => p.evaluate((x) => window.studio.api.gcode(x), s);
    await g('TURN_OFF_HEATERS\nBED_MESH_CLEAR\nSIM_SHEET OFF=1\nM221 S100'
            + '\nM220 S100\nG28\nT0');
    // Tabs by machine type
    ok[tag + '_tabs'] = await p.isVisible('[data-tab="print"]')
      && await p.isHidden('[data-tab="materials"]')
      && await p.isHidden('[data-tab="probe"]');
    // Run view: both nozzles and the bed
    const tiles = await p.textContent('#tool-tiles');
    ok[tag + '_run_tiles'] = tiles.includes('Tryska T0')
      && tiles.includes('Tryska T1') && tiles.includes('Podložka');
    await p.click('[data-tab="print"]');
    await p.waitForTimeout(800);
    ok[tag + '_heaters'] = (await p.$$('#pr-heaters .pr-heat')).length === 3;
    // Cold nozzle: extrude is disabled (first size, before heating)
    if (w === 1280) {
      ok.cold_no_extrude = await p.isDisabled('[data-pr-extrude="1"]');
    }
    ok[tag + '_timelapse_note'] = (await p.textContent('#pr-timelapse'))
      .includes('moonraker-timelapse');
    await layoutChecks(p, ok, tag + '_print');
    if (w === 1280) {
      // Target via the keypad next to the heater
      await p.click('[data-pr-heat="extruder1"]');
      for (const k of ['1', '9', '0']) {
        await p.click('#kp-keys [data-key="' + k + '"]');
      }
      await p.click('[data-kp="ok"]');
      ok.keypad_target = await waitStatus(p, () =>
        window.studio.api.status.extruder1.target === 190);
      // Preset: active nozzle + bed
      await p.click('[data-pr-preset="PLA"]');
      ok.preset_pla = await waitStatus(p, () =>
        window.studio.api.status.extruder.target === 210
        && window.studio.api.status.heater_bed.target === 60);
      // Heating shows up in the status and in the graph history
      ok.heating = await waitStatus(p, () =>
        window.studio.api.status.extruder.temperature > 60, null, 40000);
      ok.graph_history = await p.evaluate(() =>
        window.studio.printer.hist.extruder.t.length > 10);
      const box = await p.$('#pr-graph');
      const b = await box.boundingBox();
      await p.mouse.move(b.x + b.width - 30, b.y + 60);
      ok.graph_tooltip = await p.isVisible('#pr-tip')
        && (await p.textContent('#pr-tip')).includes('°C');
      await p.mouse.move(5, 5);
      // Wait until the nozzle can extrude, then extrude 5 mm
      ok.can_extrude = await waitStatus(p, () =>
        window.studio.api.status.extruder.temperature > 172, null, 60000);
      await p.waitForTimeout(1200);
      await p.click('[data-pr-len="5"]');
      const e0 = await p.evaluate(() =>
        window.studio.api.status.toolhead.position[3]);
      await p.click('[data-pr-extrude="1"]');
      ok.extrude_5 = await waitStatus(p, (x) => Math.abs(
        window.studio.api.status.toolhead.position[3] - x - 5) < 0.01, e0);
      // Fans
      await p.click('[data-pr-fan="fan_generic part_fan_t0"][data-v="50"]');
      ok.fan_50 = await waitStatus(p, () => Math.abs(window.studio.api
        .status['fan_generic part_fan_t0'].speed - 0.5) < 0.01);
      await p.click('[data-pr-fan="fan_generic part_fan_t0"][data-v="0"]');
      // Flow and speed
      await p.click('[data-pr-ovr="flow"][data-v="1"]');
      ok.flow_101 = await waitStatus(p, () => Math.abs(window.studio.api
        .status.gcode_move.extrude_factor - 1.01) < 1e-6);
      await p.click('[data-pr-ovr="speed"][data-v="5"]');
      ok.speed_105 = await waitStatus(p, () => Math.abs(window.studio.api
        .status.gcode_move.speed_factor - 1.05) < 1e-6);
      // Pressure advance via the keypad
      await p.click('[data-pr-pa="1"]');
      await p.click('#kp-keys [data-key="0"]');
      await p.click('#kp-keys [data-key=","]');
      for (const k of ['0', '4']) {
        await p.click('#kp-keys [data-key="' + k + '"]');
      }
      await p.click('[data-kp="ok"]');
      ok.pressure_advance = await waitStatus(p, () => Math.abs(window.studio
        .api.status.extruder.pressure_advance - 0.04) < 1e-6);
      // Tool change T1 and back
      await p.click('[data-pr-tool="1"]');
      ok.tool_t1 = await waitStatus(p, () =>
        window.studio.api.status.toolhead.extruder === 'extruder1', null,
      30000);
      await p.click('[data-pr-tool="0"]');
      ok.tool_t0 = await waitStatus(p, () =>
        window.studio.api.status.toolhead.extruder === 'extruder', null,
      30000);
      // Bed mesh from the simulated (saddle shaped) bed surface
      await g('SIM_SHEET Z=0.5 WARP=0.3 SHAPE=saddle');
      await p.click('[data-pr-mesh="cal"]');
      ok.mesh = await waitStatus(p, () => {
        const m = (window.studio.api.status.bed_mesh || {}).probed_matrix;
        return m && m.length === 5 && m[0].length === 5;
      }, null, 180000);
      await p.waitForTimeout(800);
      ok.mesh_info = (await p.textContent('#pr-mesh-info'))
        .includes('default');
      ok.mesh_drawn = await p.evaluate(() => {
        const c = document.getElementById('pr-mesh');
        const d = c.getContext('2d').getImageData(c.width / 2,
          c.height / 2, 1, 1).data;
        return d[3] > 0;
      });
      await p.evaluate(() => {
        document.getElementById('view-print').scrollTop = 0;
      });
      await p.screenshot({ path: SHOTS + '/studio-print-' + tag + '.png' });
      // English
      await p.evaluate(() => window.studio.settings.set('lang', 'en'));
      await p.waitForTimeout(400);
      ok.english = (await p.textContent('[data-tab="print"]')) === 'Print'
        && (await p.textContent('#pr-mesh-actions')).includes('Calibrate');
      await layoutChecks(p, ok, tag + '_print_en');
      await p.evaluate(() => window.studio.settings.set('lang', 'sk'));
      await g('TURN_OFF_HEATERS\nM221 S100\nM220 S100\n'
              + 'SET_PRESSURE_ADVANCE ADVANCE=0\nSIM_SHEET OFF=1');
    } else {
      await p.screenshot({ path: SHOTS + '/studio-print-' + tag + '.png' });
    }
    await p.evaluate(() => {
      document.getElementById('view-print').scrollTop = 100000;
    });
    await p.waitForTimeout(300);
    await p.screenshot({ path: SHOTS + '/studio-print-' + tag
                         + '-bottom.png' });
    await p.close();
  }
  ok.no_page_errors = errors.length === 0;
  if (errors.length) console.log('page errors', errors);
  await browser.close();
  console.log(JSON.stringify(ok, null, 1));
  const failed = Object.entries(ok).filter(([, v]) => !v);
  console.log(failed.length ? 'FAILED: ' + failed.map(([k]) => k).join(', ')
    : 'ALL PASSED (' + Object.keys(ok).length + ')');
  process.exit(failed.length ? 1 : 0);
})();
