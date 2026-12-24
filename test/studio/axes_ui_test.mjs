// Unit tests of the helpers of the extra axes UI (node --test)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calibratedRotation, patchRotationDistance }
  from '../../studio/app/js/axes-ui.js';

test('calibration: turned less than asked -> shorter distance per turn', () => {
  assert.equal(calibratedRotation(120, 90, 88), 117.3333);
  assert.equal(calibratedRotation(120, 90, 90), 120);
  assert.ok(calibratedRotation(120, 90, 92) > 120);
  assert.equal(calibratedRotation(120, 0, 88), null);
  assert.equal(calibratedRotation(0, 90, 88), null);
  assert.equal(calibratedRotation(120, 90, NaN), null);
});

test('calibration: only the line of that axis is replaced', () => {
  const text = '[manual_stepper a]\nstep_pin: p1\nrotation_distance: 120\n\n'
    + '[manual_stepper feed]\nrotation_distance: 40\n';
  const out = patchRotationDistance(text, 'a', 117.3333);
  assert.match(out, /\[manual_stepper a\]\nstep_pin: p1\nrotation_distance: 117\.3333\n/);
  assert.match(out, /\[manual_stepper feed\]\nrotation_distance: 40\n/);
  assert.equal(patchRotationDistance(text, 'b', 1), null);
  assert.equal(patchRotationDistance('[manual_stepper a]\nstep_pin: p\n', 'a',
    1), null);
  // CRLF files keep their line ends
  const crlf = patchRotationDistance('[manual_stepper a]\r\nrotation_distance: 5\r\n',
    'a', 6);
  assert.equal(crlf, '[manual_stepper a]\r\nrotation_distance: 6\r\n');
});
