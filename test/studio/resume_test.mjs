// Studio resume: reasons and preview marks
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import assert from 'node:assert/strict';
import { test } from 'node:test';

Object.defineProperty(globalThis, 'localStorage', { configurable: true,
  value: { getItem: () => null, setItem: () => {} } });
const { reasonText, marksFor } = await import(
  '../../studio/app/js/resume.js');

test('the reason is the torch pause reason first', () => {
  assert.match(reasonText({ state: 'paused', reason: 'arc_lost' }),
               /oblúka/);
  assert.match(reasonText({ state: 'paused', reason: 'no_arc' }), /Arc OK/);
  assert.equal(reasonText({ state: 'stopped', reason: '' }), 'STOP');
  assert.match(reasonText({ state: 'estop', reason: 'E-stop pin' }),
               /E-STOP \(E-stop pin\)/);
  assert.match(reasonText({ state: 'weird' }), /Neznámy/);
  assert.equal(reasonText(null), '');
});

test('marks: stop point, and the start once prepared', () => {
  const st = { record: { work: [74.5, 10, 1.5] } };
  assert.deepEqual(marksFor(st, null).map((m) => m.kind), ['stop']);
  const m = marksFor(st, { stop: { x: 74.5, y: 10 },
                           start: { x: 69.5, y: 10 } });
  assert.deepEqual(m.map((x) => [x.kind, x.x]), [['stop', 74.5],
                                                  ['start', 69.5]]);
  assert.deepEqual(marksFor(null, null), []);
});
