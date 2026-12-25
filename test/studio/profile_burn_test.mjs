// The controller of burning by stages with a fake machine
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ProfileBurn, preChecks, checksOk, measureLines, cutAt }
  from '../../studio/app/js/profile-burn.js';
import { buildPlan } from '../../studio/app/js/cam-plan.js';
import { buildBarPrograms } from '../../studio/app/js/profile-program.js';
import { defaultRows } from '../../studio/app/js/profile-torch.js';

const TUBE = { v: 1, type: 'profile', kind: 'tube', qty: 4,
  material: 'S235', id: 'p1', name: 'rura',
  profile: { length: 500, lengthShort: null,
    ends: [{ angle: 0, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [], od: 40, wall: 2 } };

function machine() {
  const m = { files: {}, started: [], scripts: [], fail: null };
  m.io = {
    upload: async (n, t) => { m.files[n] = t; },
    start: async (n) => { m.started.push(n); },
    gcode: async (s) => {
      if (m.fail) throw new Error(m.fail);
      m.scripts.push(s);
    } };
  return m;
}

const bar = buildPlan([TUBE], [], {}).bars[0];
const build = (stage, o) => {
  const r = buildBarPrograms(bar, [TUBE], { rows: defaultRows(),
    table: 3000, setup: { window: 1100 }, only: stage, dry: o.dry,
    freeX: o.freeX, resumeOp: o.resumeOp });
  return r.stages[0];
};
const nStages = buildBarPrograms(bar, [TUBE], { rows: defaultRows(),
  table: 3000, setup: { window: 1100 } }).stages.length;

test('checks before START list what is missing', () => {
  const ok = { material: 'S235', homed: { x: 1, y: 1, z: 1 },
    aZeroed: true, heightTouched: true, kind: 'tube' };
  assert.ok(checksOk(preChecks(ok)));
  const bad = preChecks(Object.assign({}, ok, { aZeroed: false,
    kind: 'rect', leveled: false }));
  assert.deepEqual(bad.filter((c) => !c.ok).map((c) => c.key),
    ['chk_a_zero', 'chk_leveled']);
  assert.ok(!checksOk(preChecks(Object.assign({}, ok, { homed: { x: 1,
    y: 0, z: 1 } }))));
});

test('stages: burn, push, confirm, touch, accept, next stage', async () => {
  const m = machine();
  const b = new ProfileBurn(m.io, nStages, build, { base: 'job' });
  assert.ok(nStages >= 2);
  assert.ok(b.offerDry());
  assert.ok(await b.startStage(false));
  assert.equal(b.phase, 'burning');
  assert.deepEqual(m.started, ['job_s1.nc']);
  assert.ok(m.files['job_s1.nc'].includes('UNIMO-PROFILE'));
  // not in the middle of a stage
  assert.equal(await b.startStage(false), false);
  assert.equal(b.onState('printing'), 'burning');
  assert.equal(b.onState('complete'), 'push');
  assert.ok(b.pushText() > 900 && b.pushText() <= 1100);
  assert.equal(b.confirmPush(), true);
  assert.equal(b.phase, 'touch');
  assert.equal(b.confirmPush(), false);
  assert.ok(await b.touch(['G38.2 X1 F300',
    'CNC_AXIS_TOUCH AXIS=a MODE=axis PROFILE_H=40']));
  assert.deepEqual(m.scripts, ['G38.2 X1 F300',
    'CNC_AXIS_TOUCH AXIS=a MODE=axis PROFILE_H=40']);
  assert.equal(b.phase, 'level');
  assert.ok(b.accept(123.5));
  assert.equal(b.stage, 2);
  assert.ok(await b.startStage(false));
  // the second stage starts from the measured end of the bar
  assert.ok(m.files['job_s2.nc'].includes('X=') );
  let last = b;
  while (last.stage < nStages) {
    last.onState('complete');
    last.confirmPush();
    await last.touch(['CNC_AXIS_TOUCH AXIS=a MODE=axis PROFILE_H=40']);
    last.accept();
    await last.startStage(false);
  }
  assert.equal(b.onState('complete'), 'done');
});

test('the touch goes over the bar in machine coordinates; a joker is '
  + 'levelled by two touches', () => {
  const o = { kind: 'rect', radius: 36, ph: 40, axisZ: 150, x: 150, y: 600,
    clear: 210, flat: 60, level: true, sim: true };
  const l = measureLines(o);
  assert.equal(l[0], 'CNC_AXIS_PROFILE AXIS=a RADIUS=36');
  assert.ok(l[1].startsWith('SIM_PROFILE AXIS=a Y=600 Z=170 TILT=0'));
  // up first, then A to the flat top wall (the nearest turn), then over
  assert.deepEqual(l.slice(2, 5), ['G53 G0 Z210', 'CNC_AXIS_GOTO AXIS=a '
    + 'POS=0', 'G53 G0 X150 Y600']);
  // a bar left at A = -270 turns the short way: to -360
  assert.ok(measureLines(Object.assign({}, o, { a: -270 })).includes(
    'CNC_AXIS_GOTO AXIS=a POS=-360'));
  const words = l.map((x) => x.split(' ').slice(0, 3).join(' '));
  assert.deepEqual(words.filter((x) => /TOUCH|ALIGN/.test(x)), [
    'CNC_AXIS_TOUCH AXIS=a MODE=axis', 'CNC_AXIS_TOUCH AXIS=a MODE=align1',
    'CNC_AXIS_TOUCH AXIS=a MODE=align2', 'CNC_AXIS_ALIGN AXIS=a APPLY=1']);
  // the two touches are at least 5 mm apart in Y (the core needs it)
  const ys = l.filter((x) => /^G53 G0 Y/.test(x)).map((x) => Number(
    x.slice(8)));
  assert.ok(Math.abs(ys[1] - ys[0]) >= 5);
  // a tube: one touch, no virtual bar on a real machine
  const t = measureLines(Object.assign({}, o, { kind: 'tube', sim: false,
    level: true }));
  assert.ok(!t.some((x) => /SIM_PROFILE|align/.test(x)));
});

test('a failed touch stays in the touch phase with the error', async () => {
  const m = machine();
  const b = new ProfileBurn(m.io, 3, build);
  b.phase = 'touch';
  m.fail = 'no contact';
  assert.equal(await b.touch(['X']), false);
  assert.equal(b.phase, 'touch');
  assert.equal(b.err, 'no contact');
});

test('an interrupted stage continues from the start of the cut', async () => {
  const m = machine();
  const b = new ProfileBurn(m.io, nStages, build, { base: 'job' });
  await b.startStage(false);
  const text = m.files['job_s1.nc'];
  assert.equal(b.onState('error'), 'interrupted');
  // the file position inside the 3rd cut
  const marks = [];
  let off = 0;
  for (const l of text.split('\n')) {
    if (l.startsWith('; cut:')) marks.push(off);
    off += l.length + 1;
  }
  const n = cutAt(text, marks[2] + 50);
  assert.equal(n, 2);
  b.resumeFrom(n);
  assert.ok(await b.startStage(false, n));
  const r = m.files['job_s1_r2.nc'];
  const cuts = (x) => x.split('\n').filter((l) => l.startsWith('; cut:'));
  assert.equal(cuts(r).length, cuts(text).length - 2);
  assert.equal(cuts(r)[0], cuts(text)[2]);
  assert.ok(r.includes('"resume":2'));
  // the pieces burned before the interruption are not counted again
  assert.ok(r.split('\n').findIndex((l) => l.startsWith('; piece:'))
    > r.split('\n').findIndex((l) => l.startsWith('; cut:')));
  const pieces = (x) => x.split('\n').filter((l) => l.startsWith('; piece:'));
  const before = text.split('\n').slice(0, text.split('\n').indexOf(
    cuts(text)[2])).filter((l) => l.startsWith('; piece:')).length;
  assert.equal(pieces(r).length, pieces(text).length - before);
});
