// Unit test: the saddle at the end of a tube
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { saddle, endX, shiftAt, deepestAngle, saddleSvg }
  from '../../studio/app/js/profile-saddle.js';

test('T joint of two equal tubes: the end is a half of the other tube', () => {
  // equal diameters, perpendicular: x = -sqrt(r^2 - R^2 sin^2) = -R|cos|
  const R = 20;
  for (const phi of [0, 30, 90, 150, 270]) {
    const want = -Math.sqrt(R * R - R * R * Math.sin(phi * Math.PI / 180)
      ** 2);
    assert.ok(Math.abs(endX(R, R, 0, phi) - want) < 1e-9);
  }
});

test('the depth and the gap of a T joint come from the wall', () => {
  const s = saddle({ od: 40, wall: 2, od2: 60, angle: 0 });
  assert.ok(s.ok);
  // inner radius 18, other radius 30: deep = 30 - sqrt(900 - 324)
  const depth = 30 - Math.sqrt(30 * 30 - 18 * 18);
  assert.ok(Math.abs(s.depth - depth) < 0.02, s.depth + ' ' + depth);
  // the gap at the top: sqrt(900-324) - sqrt(900-400)
  const gap = Math.sqrt(900 - 324) - Math.sqrt(900 - 400);
  assert.ok(Math.abs(s.gap - gap) < 0.02, s.gap + ' ' + gap);
  assert.equal(Math.round(s.gapAt / 90) * 90 % 180, 90);
});

test('a thin wall gives a small gap, a thick one a bigger one', () => {
  const thin = saddle({ od: 40, wall: 1, od2: 50, angle: 0 });
  const thick = saddle({ od: 40, wall: 5, od2: 50, angle: 0 });
  assert.ok(thin.gap < thick.gap);
});

test('impossible shapes are refused with a reason', () => {
  assert.equal(saddle({ od: 40, wall: 2, od2: 30, angle: 0 }).errors[0].key,
    'sad_e_od2_small');
  assert.equal(saddle({ od: 40, wall: 2, od2: 50, angle: 80 }).errors[0].key,
    'sad_e_angle');
  assert.equal(saddle({ od: 40, wall: 2, od2: 0, angle: 0 }).errors[0].key,
    'sad_e_od2_none');
  assert.equal(saddle({ od: 40, wall: 25, od2: 50, angle: 0 }).errors[0].key,
    'sad_e_tube');
});

test('a tilted tube makes the end lopsided', () => {
  const t = saddle({ od: 40, wall: 2, od2: 50, angle: 0 });
  const s = saddle({ od: 40, wall: 2, od2: 50, angle: 40 });
  assert.ok(s.ok);
  // the two sides at phi = 0 and 180 are no longer the same
  assert.ok(Math.abs(s.shift(0) - s.shift(180)) > 1);
  assert.ok(Math.abs(t.shift(0) - t.shift(180)) < 1e-6);
  assert.ok(s.depth > t.depth);
});

test('shiftAt turns with the azimuth and is zero at the longest point', () => {
  const end = { azimuth: 0, saddle: { od2: 60, angle: 0 } };
  const s = saddle({ od: 40, wall: 2, od2: 60, angle: 0 });
  const deep = deepestAngle(s);
  const q = (deg) => [20 * Math.cos(deg * Math.PI / 180),
    20 * Math.sin(deg * Math.PI / 180)];
  assert.ok(Math.abs(shiftAt(end, 40, 2, q(deep)) - s.depth) < 0.05);
  assert.ok(shiftAt(end, 40, 2, q(deep + 90)) < 0.1);
  const turned = Object.assign({}, end, { azimuth: 90 });
  assert.ok(Math.abs(shiftAt(turned, 40, 2, q(deep + 90)) - s.depth) < 0.05);
});

test('the picture shows the angle', () => {
  assert.match(saddleSvg(30), /30°/);
  assert.match(saddleSvg(0), /0°/);
});

// ---- the whole way: Shapes -> record -> plan -> program ------------------
import { recordOf, emptyShape } from '../../studio/app/js/profile-shape.js';
import { buildPlan } from '../../studio/app/js/cam-plan.js';
import { buildBarPrograms } from '../../studio/app/js/profile-program.js';
import { parseProgram } from '../../studio/app/js/profile-nc.js';
import { defaultRows } from '../../studio/app/js/profile-torch.js';

const shape = (o) => Object.assign(emptyShape('tube'), { name: 'sed',
  material: 'S235', qty: '3', od: '40', wall: '2', length: '300' }, o);

test('Shapes: a saddle on both ends makes a record with the data of the '
  + 'saddles and the gap', () => {
  const r = recordOf(shape({ t0: 'saddle', p0: '60', q0: '0', t1: 'saddle',
    p1: '60', q1: '30', z1: '90' }));
  assert.deepEqual(r.errors, []);
  assert.equal(r.rec.profile.ends[0].saddle.od2, 60);
  assert.equal(r.rec.profile.ends[1].saddle.angle, 30);
  assert.equal(r.rec.profile.ends[1].azimuth, 90);
  assert.equal(r.rec.profile.ends[0].angle, 0);
  assert.equal(r.info.saddles.length, 2);
  assert.ok(r.info.saddles[0].gap > 0.5);
});

test('Shapes: impossible saddles are refused with a reason', () => {
  const keys = (o) => recordOf(shape(o)).errors.map((e) => e.key);
  assert.ok(keys({ t0: 'saddle', p0: '30' }).includes('sad_e_od2_small'));
  assert.ok(keys({ t0: 'saddle', p0: '' }).includes('sad_e_od2_none'));
  assert.ok(keys({ t0: 'saddle', p0: '60', q0: '85' })
    .includes('sad_e_angle'));
  assert.ok(keys({ t0: 'saddle', p0: '60', t1: 'slant', a1: '30' })
    .includes('sad_e_mix'));
  assert.ok(keys({ kind: 'rect', t0: 'saddle', p0: '60' })
    .includes('sad_e_rect'));
  assert.ok(keys({ t0: 'saddle', p0: '60', length: '5' })
    .includes('sad_e_len'));
});

test('the plan counts one more kerf for each saddle end', () => {
  const plain = recordOf(shape({})).rec;
  const sad = recordOf(shape({ t0: 'saddle', p0: '60', t1: 'saddle',
    p1: '60' })).rec;
  const opts = { bar: 6000 };
  const a = buildPlan([plain], [], opts).bars[0];
  const b = buildPlan([sad], [], opts).bars[0];
  // 3 pieces with 2 saddle ends: 6 more kerfs of 3 mm
  assert.ok(Math.abs((b.cuts[b.cuts.length - 1].to
    - a.cuts[a.cuts.length - 1].to) - 6 * 3) < 1e-6,
  b.cuts[b.cuts.length - 1].to + ' ' + a.cuts[a.cuts.length - 1].to);
});

test('the program of a tube with saddles follows the curve of the end', () => {
  const rec = recordOf(shape({ t0: 'saddle', p0: '60', t1: 'saddle',
    p1: '60' })).rec;
  rec.id = 'p1';
  const plan = buildPlan([rec], [], { bar: 6000 });
  const bar = plan.bars[0];
  const r = buildBarPrograms(bar, [rec], { rows: defaultRows(),
    table: 3000 });
  assert.deepEqual(r.problems, []);
  const txt = r.stages[0].text;
  const labels = txt.split('\n').filter((l) => l.startsWith('; cut:'));
  // the start (a pass), then two passes for each piece
  assert.ok(labels.length >= 1 + 2 * 3, labels.join('|'));
  // a saddle cut: X changes by the depth of the saddle while A turns round
  const lines = parseProgram(txt).path;
  const first = [];
  let on = false;
  for (const l of txt.split('\n')) {
    if (l.startsWith('; cut: 1 1')) on = true;
    else if (l.startsWith('; cut:') && on) break;
    else if (on && l.startsWith('CNC_PATH') && l.includes(' S=')) {
      first.push({ x: Number(/X=([-\d.]+)/.exec(l)[1]),
        a: Number(/A=([-\d.]+)/.exec(l)[1]) });
    }
  }
  assert.ok(first.length > 100, 'samples ' + first.length);
  const xs = first.map((p) => p.x);
  const depth = Math.max(...xs) - Math.min(...xs);
  assert.ok(depth > 5 && depth < 12, 'depth ' + depth);
  const as = first.map((p) => p.a);
  assert.ok(Math.abs(Math.max(...as) - Math.min(...as)) > 355);
  assert.ok(lines.length > 0);
});
