// Programs of a bar (stages, order of cuts, holes first) vs the plan
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../studio/app/js/cam-plan.js';
import { buildBarPrograms, machineX }
  from '../../studio/app/js/profile-program.js';
import { parseProgram } from '../../studio/app/js/profile-nc.js';
import { defaultRows } from '../../studio/app/js/profile-torch.js';

const TUBE = { v: 1, type: 'profile', kind: 'tube', qty: 4,
  material: 'S235', id: 'p1', name: 'r',
  profile: { length: 500, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [{ d: 10, pos: 250, azimuth: 0, through: false }], od: 40,
    wall: 2 } };
const RECT = { v: 1, type: 'profile', kind: 'rect', qty: 2,
  material: 'S235', id: 'p2', name: 'j',
  profile: { length: 800, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], w: 40, h: 20, wall: 2, rOuter: 0, sideAzimuth: 0 } };
const opts = { rows: defaultRows(), table: 3000 };

test('machine X of a bar position', () => {
  const o = { side: 'right', margin: 100 };
  assert.equal(machineX(0, 0, o, 3000), 100);
  assert.equal(machineX(700, 500, o, 3000), 300);
  assert.equal(machineX(10, 0, { side: 'left', margin: 100 }, 3000), 2890);
});

test('tube: holes before the separation, one program per stage', () => {
  const plan = buildPlan([TUBE], [], {});
  const bar = plan.bars[0];
  const r = buildBarPrograms(bar, [TUBE], opts);
  assert.deepEqual(r.problems, []);
  assert.equal(r.stages.length, 1);
  const txt = r.stages[0].text;
  const labels = txt.split('\n').filter((l) => l.startsWith('; cut:'));
  // start square, then (hole, cut) for every piece
  assert.equal(labels.length, 1 + 2 * 4);
  assert.ok(labels[1].includes('hole'));
  assert.ok(!labels[2].includes('hole'));
  const head = parseProgram(txt).head;
  assert.equal(head.type, 'profile');
  assert.equal(head.kind, 'tube');
  assert.equal(head.stage, 1);
  assert.equal(head.dry, false);
  // the hole centre is at bar position start + pos
  const start = bar.cuts[0].to;
  const xs = [];
  for (const l of txt.split('\n')) {
    if (l.startsWith('; cut: hole')) { xs.length = 0; xs.hole = true; }
    if (l.startsWith('CNC_PATH') && l.includes(' S=') && xs.hole) {
      xs.push(Number(/X=([-\d.]+)/.exec(l)[1]));
    }
    if (l.startsWith('; cut:') && !l.includes('hole') && xs.hole) break;
  }
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  assert.ok(Math.abs(mid - machineX(start + 250, 0, { side: 'right',
    margin: 100 }, 3000)) < 0.3, 'hole centre ' + mid);
});

test('stages: the window cuts the bar, every cut burned once', () => {
  const plan = buildPlan([TUBE], [], {});
  const bar = plan.bars[0];
  const r = buildBarPrograms(bar, [TUBE], Object.assign({
    setup: { window: 1500 } }, opts));
  assert.ok(r.stages.length >= 2);
  assert.equal(r.stages[r.stages.length - 1].push, 0);
  const n = r.stages.reduce((t, s) => t + s.cuts.length, 0);
  assert.equal(n, bar.cuts.length);
  r.stages.forEach((s, i) => {
    assert.equal(parseProgram(s.text).head.stage, i + 1);
  });
});

test('joker: walls mode gives four cuts per separation; dry run', () => {
  const bar = buildPlan([RECT], [], {}).bars[0];
  const r = buildBarPrograms(bar, [RECT], Object.assign({ dry: true },
    opts));
  const txt = r.stages[0].text;
  assert.equal(txt.split('\n').filter((l) => l.startsWith('; cut:'))
    .length, 4 * bar.cuts.length);
  assert.ok(!/^M[35]$/m.test(txt));
  assert.equal(parseProgram(txt).head.dry, true);
  const smooth = buildBarPrograms(bar, [RECT], Object.assign({
    setup: { jokerMode: 'smooth' } }, opts));
  assert.equal(smooth.stages[0].text.split('\n')
    .filter((l) => l.startsWith('; cut:')).length, bar.cuts.length);
});

test('the work log counts the separated pieces; a dry run none', () => {
  const bar = buildPlan([TUBE], [], {}).bars[0];
  const burn = buildBarPrograms(bar, [TUBE], opts).stages[0].text;
  const pieces = burn.split('\n').filter((l) => l.startsWith('; piece:'));
  assert.equal(pieces.length, 4);
  // the marker follows the separating cut, after its torch is off
  const lines = burn.split('\n');
  const i = lines.indexOf(pieces[0]);
  assert.ok(lines.slice(i - 3, i).some((l) => l === 'M5'));
  const dry = buildBarPrograms(bar, [TUBE], Object.assign({ dry: true },
    opts)).stages[0].text;
  assert.ok(!dry.includes('; piece:'));
});
