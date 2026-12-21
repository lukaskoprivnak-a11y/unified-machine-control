// Tests of the multi-line paste of the Studio console
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitLines } from '../../studio/app/js/console-input.js';

test('splitLines gives one command per non-empty line', () => {
  assert.deepEqual(splitLines('G90\r\nG0 X10\n\n  M3  \rM5\n'),
    ['G90', 'G0 X10', 'M3', 'M5']);
  assert.deepEqual(splitLines(''), []);
  assert.deepEqual(splitLines(null), []);
  assert.deepEqual(splitLines('G0 X1'), ['G0 X1']);
});
