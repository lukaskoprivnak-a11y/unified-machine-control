// Test of the kiosk flag (pointer hiding) of Unimo Studio
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isKiosk } from '../../studio/app/js/kiosk.js';

function mem() {
  const d = {};
  return { getItem: (k) => (k in d ? d[k] : null),
    setItem: (k, v) => { d[k] = v; } };
}

test('kiosk flag from the query is remembered', () => {
  const st = mem();
  assert.equal(isKiosk('', st), false);
  assert.equal(isKiosk('?kiosk=1', st), true);
  assert.equal(isKiosk('', st), true);
});

test('other queries do not enable the kiosk', () => {
  assert.equal(isKiosk('?x=kiosk=1', mem()), false);
  assert.equal(isKiosk('?kiosk=0', mem()), false);
});

test('localhost is the kiosk, a remote address is not', () => {
  assert.equal(isKiosk('', mem(), 'localhost'), true);
  assert.equal(isKiosk('', mem(), '127.0.0.1'), true);
  assert.equal(isKiosk('', mem(), '192.168.1.188'), false);
});
