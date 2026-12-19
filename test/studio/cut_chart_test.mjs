// Tests of the orientation cut chart and the speed test program
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { orientationChart, mergeChart, SOURCES, EDGE_START_FROM }
  from '../../studio/app/js/cut-chart.js';
import { speedTest, testFeeds, testFileName, isEdgeStartProgram, DEFAULTS }
  from '../../studio/app/js/speed-test.js';

const THICK = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40];

test('chart has S235, S355 and stainless in all thicknesses', () => {
  const c = orientationChart();
  for (const m of ['s235', 's355', 'ss']) {
    assert.deepEqual(c.filter((e) => e.material === m)
      .map((e) => e.thickness), THICK);
  }
  assert.equal(c.length, 45);
});

test('S235 and S355 start from the same values, separate rows', () => {
  const c = orientationChart();
  for (const th of THICK) {
    const a = c.find((e) => e.material === 's235' && e.thickness === th);
    const b = c.find((e) => e.material === 's355' && e.thickness === th);
    assert.notEqual(a, b);
    for (const k of ['feed', 'amps', 'arc_voltage', 'kerf', 'pierce_delay']) {
      assert.equal(a[k], b[k], th + ' ' + k);
    }
    assert.notEqual(a.name, b.name);
  }
});

test('every value names a known source, all rows orientation', () => {
  for (const e of orientationChart()) {
    assert.equal(e.status, 'orient');
    assert.equal(e.verified_on, null);
    for (const k of ['feed', 'amps', 'cut_height', 'arc_voltage', 'kerf',
                     'air_bar', 'pierce_height', 'pierce_delay']) {
      const s = e.src[k];
      assert.ok(s, e.name + ' ' + k);
      const id = s.split(' ')[0];
      assert.ok(SOURCES[id] || ['edge', 'estimate'].includes(id),
                e.name + ' ' + k + ' ' + s);
    }
  }
});

test('thin sheets use a lower current, air within the source range', () => {
  const c = orientationChart();
  const steel = (th) => c.find((e) => e.material === 's235'
    && e.thickness === th);
  assert.equal(steel(1).amps, 45);
  assert.equal(steel(3).amps, 65);
  assert.equal(steel(6).amps, 85);
  assert.equal(steel(10).amps, 105);
  for (const e of c) {
    assert.ok(e.amps >= 30 && e.amps <= 105, e.name);
    assert.ok(e.air_bar >= 3 && e.air_bar <= 5, e.name);
  }
});

test('edge start above the pierce limit, 40 mm is the source limit', () => {
  const c = orientationChart();
  for (const e of c) {
    const edge = e.thickness >= EDGE_START_FROM[e.material];
    assert.equal(e.edge_start, edge, e.name);
    if (edge) {
      assert.equal(e.pierce_height, null);
      assert.equal(e.pierce_delay, null);
    } else {
      assert.ok(e.pierce_height > 0 && e.pierce_delay >= 0, e.name);
    }
    assert.equal(e.limit, e.thickness === 40, e.name);
  }
  assert.equal(EDGE_START_FROM.ss, 20);
  assert.equal(EDGE_START_FROM.s235, 25);
});

test('feeds fall with the thickness at the same current', () => {
  const c = orientationChart();
  for (const m of ['s235', 'ss']) {
    const f = c.filter((e) => e.material === m);
    for (let i = 1; i < f.length; i++) {
      if (f[i].amps !== f[i - 1].amps) continue;
      assert.ok(f[i].feed < f[i - 1].feed, f[i].name);
    }
  }
});

test('merge adds only missing rows and keeps verified ones', () => {
  const own = { name: 'Moje', feed: 1000 };
  const v = Object.assign(orientationChart()[5], { feed: 1234,
    status: 'verified', verified_on: '2026-12-12' });
  const r = mergeChart([own, v]);
  assert.equal(r.added, 44);
  assert.equal(r.list[1].feed, 1234);
  assert.equal(mergeChart(r.list).added, 0);
});

test('speed test feeds -30 .. +30 % in 10 % steps', () => {
  const f = testFeeds(1000, DEFAULTS);
  assert.deepEqual(f.map((x) => x.percent), [-30, -20, -10, 0, 10, 20, 30]);
  assert.deepEqual(f.map((x) => x.feed), [700, 800, 900, 1000, 1100, 1200,
                                          1300]);
});

test('speed test program, machine heights', () => {
  const m = orientationChart().find((e) => e.material === 's235'
    && e.thickness === 6);
  const r = speedTest(m, {});
  assert.deepEqual(r.errors, []);
  assert.equal(r.cuts.length, 7);
  const lines = r.text.split('\n');
  assert.equal(lines.filter((l) => l === 'M3').length, 7);
  assert.equal(lines.filter((l) => l === 'M5').length, 7);
  assert.ok(!/Z/.test(lines.filter((l) => !l.startsWith('(')).join('\n')));
  assert.ok(r.text.includes('G1 X110 F2492'));   // cut 1, 20 mm longer
  assert.ok(r.text.includes('G1 X90 F4628'));
  assert.ok(r.text.includes('G4 P0.2'));
  assert.ok(r.text.includes('ORIENTATION'));
  assert.ok(r.text.trim().endsWith('M30'));
  assert.ok(!isEdgeStartProgram(r.text));
  // 7 cuts 12 mm apart + kerf 1.9
  assert.ok(r.text.includes('Y' + (10 + 6 * 13.9)));
  assert.deepEqual(r.sheet, [120, 20 + 6 * 13.9]);
});

test('speed test program, touch-off and edge start', () => {
  const c = orientationChart();
  const thin = c.find((e) => e.material === 'ss' && e.thickness === 3);
  let r = speedTest(thin, { z: 'probe', switchOffset: 2 });
  assert.ok(r.text.includes('G38.2 Z-30 F300\nG92 Z-2\nG0 Z3.8\nM3\n'
                            + 'G4 P0.1\nG1 Z3.2 F1000'));
  assert.ok(r.text.includes('G92.1'));
  const thick = c.find((e) => e.material === 's355' && e.thickness === 30);
  r = speedTest(thick, { z: 'probe', from: -20, to: 20, step: 5 });
  assert.equal(r.cuts.length, 9);
  assert.ok(isEdgeStartProgram(r.text));
  // touch-off inside the sheet, then to the edge at cut height
  assert.ok(r.text.includes('G0 X10 Y10\nG38.2 Z-30 F300\nG92 Z-1.5\n'
                            + 'G0 Z3.2\nG0 X-1\nM3\nG4 P0.5\nG1 X100 F304'));
  r = speedTest(thick, {});
  assert.ok(r.text.includes('G0 X-1 Y10\nM3\nG4 P0.5\nG1 X100 F266'));
});

test('speed test refuses bad input, file names are plain', () => {
  assert.deepEqual(speedTest({ feed: 0 }, {}).errors, ['v_test_feeds']);
  assert.ok(speedTest({ feed: 1000 }, { from: -50, to: 50, step: 5 })
    .errors.includes('v_test_many'));
  assert.ok(speedTest({ feed: 1000 }, { z: 'probe' })
    .errors.includes('v_test_heights'));
  assert.equal(testFileName({ name: 'Nerez 1,5 mm' }),
               'test-rychlosti-Nerez-1-5-mm.nc');
  assert.equal(testFileName({ name: 'Oceľ 3 mm' }),
               'test-rychlosti-Ocel-3-mm.nc');
});
