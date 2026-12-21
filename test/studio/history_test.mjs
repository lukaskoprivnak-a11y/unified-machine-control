// Tests of the pure helpers of the work log ("História") of the Studio
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtDur, fmtNum, periodRange, dateToTs } from '../../studio/app/js/history.js';

test('fmtDur formats h:mm:ss', () => {
  assert.equal(fmtDur(0), '0:00:00');
  assert.equal(fmtDur(3725), '1:02:05');
  assert.equal(fmtDur(null), '0:00:00');
  assert.equal(fmtDur(59.6), '0:01:00');
});

test('fmtNum uses fixed digits', () => {
  assert.match(fmtNum(1.5, 2), /^1[.,]50$/);
  assert.match(fmtNum(undefined, 1), /^0[.,]0$/);
});

test('dateToTs parses only ISO dates and handles end of day', () => {
  assert.equal(dateToTs('', false), null);
  assert.equal(dateToTs('21.12.2026', false), null);
  const a = dateToTs('2026-12-21', false);
  const b = dateToTs('2026-12-21', true);
  assert.ok(b > a);
  assert.ok(b - a >= 23 * 3600 && b - a <= 25 * 3600);
});

test('periodRange: today starts at local midnight, week on Monday', () => {
  const now = new Date(2026, 11, 23, 15, 30).getTime() / 1000; // Wednesday
  const t = periodRange('today', now);
  assert.equal(t.from, new Date(2026, 11, 23).getTime() / 1000);
  const w = periodRange('week', now);
  assert.equal(w.from, new Date(2026, 11, 21).getTime() / 1000);
  const m = periodRange('month', now);
  assert.equal(m.from, new Date(2026, 11, 1).getTime() / 1000);
  assert.deepEqual(periodRange('all', now), { from: null, to: null });
});
