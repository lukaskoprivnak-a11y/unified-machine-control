// Unit tests for number and plural formatting helpers.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dec, bodies } from '../../studio/app/js/fmt.js';

test('bodies uses correct Slovak plural', () => {
  assert.match(bodies(2), /samostatné telesá/);
  assert.match(bodies(337), /samostatných telies/);
});
test('dec returns a string with the requested digits', () => {
  assert.equal(typeof dec(1.5, 1), 'string');
  assert.match(dec(500, 0), /^500$/);
});
