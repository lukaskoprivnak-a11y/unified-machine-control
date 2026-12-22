// Tests of the checks before START and of the name of a continuation
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cutValues, noMaterial, sheetMissing }
  from '../../studio/app/js/start-check.js';
import { programName } from '../../studio/app/js/resume.js';

const TL = { pierce_height: 3.8, pierce_delay: 0.5, cut_height: null,
  cut_feed: 0, amps: 45, touch: true, material: '' };

test('a plasma torch without a material has to be confirmed', () => {
  assert.equal(noMaterial('plasma', TL), true);
  assert.equal(noMaterial('plasma', { ...TL, material: 'S235 5 mm' }), false);
  assert.equal(noMaterial('mill', TL), false);
  assert.equal(noMaterial('plasma', null), false);
  assert.equal(noMaterial('plasma', { output: 0 }), false);   // FluidNC
});

test('the values the torch would cut with', () => {
  const v = cutValues(TL, (x) => x + ' mm', (x) => x + ' mm/min')
    .map((x) => x[1]);
  assert.deepEqual(v, ['3.8 mm', '0.50 s', '–', 'podľa programu', '45 A']);
  assert.equal(cutValues({ ...TL, cut_feed: 2400 }, String,
    (x) => x + ' mm/min')[3][1], '2400 mm/min');
});

test('the simulated sheet matters only for a touch in the simulation', () => {
  assert.equal(sheetMissing({ sim_io: { sheet: null } }, TL), true);
  assert.equal(sheetMissing({ sim_io: { sheet: { z: 20 } } }, TL), false);
  assert.equal(sheetMissing({ sim_io: { sheet: null } },
                            { ...TL, touch: false }), false);
  assert.equal(sheetMissing({}, TL), false);
});

test('a continuation has the name of its program', () => {
  assert.equal(programName('_resume/Príruba 5 mm_resume.gcode'),
               'Príruba 5 mm (pokračovanie)');
  assert.equal(programName('diely/a_resume.gcode'), 'diely/a_resume.gcode');
  assert.equal(programName('a.gcode'), 'a.gcode');
  assert.equal(programName(''), '');
});
