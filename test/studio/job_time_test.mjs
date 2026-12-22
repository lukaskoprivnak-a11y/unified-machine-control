// Tests of the time estimate: motion, pierce cycle, remaining time
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, setTiming, segAt, segNear } from '../../studio/app/js/gcode.js';
import { machineParams, toolParams, toolWithMaterial, moveTime, timeLeft }
  from '../../studio/app/js/job-time.js';

const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= (eps || 1e-3),
  a + ' != ' + b);
const M = { v: 100, a: 500, scv: 5, mcr: 0, zv: 10, za: 100 };
const TORCH = { touch: true, safe: 25, speed: 2, approach: 8, travel: 40,
  sw: 1, skip: 0, pierce: 4, delay: 0.5, cut: 1.5, down: 10, feed: 0 };
const time = (text, m, tool) => parse(text, { machine: m || M,
  tool: tool || null }).time;

test('a move from a stand to a stand', () => {
  near(moveTime(100, 50, 500), 2.1);             // 2 s + v / a
  near(moveTime(1, 50, 500), 2 * Math.sqrt(1 / 500));    // never at speed
  assert.equal(moveTime(0, 50, 500), 0);
});

test('a rapid and a cut with the acceleration', () => {
  const t = time('G0 X100\nM3\nG1 X200 F3000\nM5\n');
  near(t.rapid, 1 + 0.2);
  near(t.cut, 2 + 0.1);
  assert.equal(t.pierces, 1);
});

test('a straight line in pieces takes as long as in one piece', () => {
  const one = time('M3\nG1 X200 F3000\nM5\n').cut;
  let s = 'M3\nG1 F3000\n';
  for (let i = 1; i <= 200; i++) s += 'G1 X' + i + '\n';
  near(time(s + 'M5\n').cut, one, 0.01);
});

test('corners slow down, a reversal stops', () => {
  const straight = time('M3\nG1 X100 F6000\nG1 X200\nM5\n').cut;
  const corner = time('M3\nG1 X100 F6000\nG1 Y100\nM5\n').cut;
  const back = time('M3\nG1 X100 F6000\nG1 X0\nM5\n').cut;
  assert.ok(straight < corner && corner < back);
  near(back, 2 * moveTime(100, 100, 500));
  // through the corner at 5 mm/s (square corner velocity)
  near(back - corner, 2 * (2 * 5 / 500 - 25 / 500 / 100) / 2, 0.011);
});

test('slow Z axis limits a move with Z', () => {
  near(time('G0 Z20\n').rapid, moveTime(20, 10, 100));
});

test('the pierce cycle: touches, pierce delay, lifts', () => {
  const cut = (x) => 'G0 X' + x + '\nM3\nG1 X' + (x + 10) + ' F600\nM5\n';
  const z = (d) => moveTime(d, 10, 100);
  const one = time(cut(100), M, TORCH);
  // 25 mm above the sheet slowly down, the switch closes 1 mm deeper
  const first = 26 / 2 + z(5) + 0.5 + moveTime(2.5, 10, 100) + z(23.5);
  assert.ok(one.pierce > first && one.pierce < first + 2,
            one.pierce + ' ' + first);
  // the next touch goes fast to 8 mm above the known surface
  const two = time(cut(100) + cut(300), M, TORCH);
  near(two.pierce - one.pierce, one.pierce - 17 / 2 + z(17), 1e-6);
  // a pierce close to the last touch does not touch
  const skip = time(cut(100) + cut(110), M, Object.assign({}, TORCH,
    { skip: 30 }));
  assert.ok(skip.pierce - one.pierce < one.pierce - 9);
  near(one.arc, one.cut + 0.5);
  near(one.total, one.cut + one.rapid + one.pierce);
  // without a torch module there is no cycle
  assert.ok(time(cut(100)).pierce < 1);
});

test('dwells: seconds, after M3 only the rest above the pierce delay', () => {
  const t = (s) => time('G0 X10\n' + s + 'G1 X20 F600\nM5\n', M,
    Object.assign({}, TORCH, { touch: false })).pierce;
  near(t('M3\nG4 P2\n') - t('M3\nG4 P0.5\n'), 1.5);
  near(t('G4 P1\nM3\n') - t('G4 P0.5\nM3\n'), 0.5);
});

test('probe of a CAM post: from the current height to the sheet', () => {
  const p = parse('G0 Z20\nG31 Z-100 F600\nG92 Z0\nG0 Z4\n', { machine: M });
  near(p.time.pierce, 20 / 10, 1.5);
  assert.ok(p.zRange[0] >= 0);                    // no move to Z-100
});

test('the feed of the material counts until the program sets F', () => {
  const T = Object.assign({}, TORCH, { feed: 20 });
  near(time('M3\nG1 X100\nM5\n', M, T).cut, moveTime(100, 20, 500));
  near(time('M3\nG1 X100 F600\nM5\n', M, T).cut, moveTime(100, 10, 500));
});

test('remaining time falls to zero and starts at the total', () => {
  const p = parse('G0 X100\nM3\nG1 X200 F600\nM5\nG0 X0\nM30\n',
    { machine: M, tool: TORCH });
  const t = p.time;
  near(timeLeft(t, -1, 0, null, 1), t.total);
  let last = t.total + 1e-9;
  const at = [[0, 0], [0, 0.5], [0, 1], [1, 0, 0], [1, 0, 5], [1, 0, 9],
    [1, 0], [1, 0.5], [1, 1], [2, 0], [2, 1], [3, 0]];
  for (const [i, f, w] of at) {
    const left = timeLeft(t, i, f, w === undefined ? null : w, 1);
    assert.ok(left <= last + 1e-9 && left >= 0, JSON.stringify([i, f, w]));
    last = left;
  }
  assert.equal(last, 0);
  // the override changes the cut only
  near(timeLeft(t, -1, 0, null, 1) - timeLeft(t, -1, 0, null, 2), t.cut / 2);
});

test('other torch parameters change the time of the same program', () => {
  const p = parse('G0 X100\nM3\nG1 X200 F600\nM5\n', { machine: M,
    tool: TORCH });
  const before = p.totalTime;
  setTiming(p, M, Object.assign({}, TORCH, { speed: 4 }));
  near(before - p.totalTime, 26 / 2 - 26 / 4);
});

test('machine and torch from the status of the core', () => {
  const m = machineParams({ toolhead: { max_velocity: 150, max_accel: 500,
    minimum_cruise_ratio: 0.5, square_corner_velocity: 5 } },
  { printer: { max_z_velocity: 15, max_z_accel: 100 } });
  assert.deepEqual(m, { v: 150, a: 500, scv: 5, mcr: 0.5, zv: 15, za: 100 });
  assert.equal(machineParams({}, {}).v, 150);
  const st = { touch: true, safe_height: 25, touch_speed: 120,
    switch_travel: 0, pierce_height: 3.8, cut_height: 1.5, pierce_delay: 0.5,
    cut_height_feed: 600, cut_feed: 0, touch_skip_distance: 0,
    touch_defaults: { touch_speed: 120 } };
  const mat = { feed: 2000, pierce_delay: 1.2, cut_height: 2,
    touch_speed: null };
  const t = toolParams(toolWithMaterial(Object.assign(st,
    { touch_speed: 300 }), mat), { touch_approach: 6 });
  assert.equal(t.delay, 1.2);
  assert.equal(t.speed, 2);              // the value of the machine
  assert.equal(t.approach, 6);
  near(t.feed, 2000 / 60);
  assert.equal(toolParams(null), null);
});

test('the tool is found on a long arc of one line', () => {
  const text = 'G0 X100\nM3\nG2 X200 Y0 I50 J0 F600\nM5\nG0 Y-90\n';
  const p = parse(text, { machine: M });
  const k = segAt(p, text.indexOf('G2'));
  const { index, dist } = segNear(p, k, 150, 50, 400);
  assert.ok(dist < 0.1);
  near(timeLeft(p.time, index, 0.5, null, 1) - timeLeft(p.time, p.n - 1, 0,
    null, 1), p.time.cut / 2, 1.5);
});
