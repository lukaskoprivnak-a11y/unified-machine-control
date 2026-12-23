// Test of the kiosk flag (pointer hiding) of Unimo Studio
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isKiosk, cursorGuard, cursorMode, GUARD }
  from '../../studio/app/js/kiosk.js';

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

test('dongle jitter does not show the pointer, a real mouse does', () => {
  const g = cursorGuard();
  // small moves of the touch dongle right after a touch
  g.other(1000);
  assert.equal(g.mouse(1100, 30, 30), false);
  assert.equal(g.mouse(2000, 1, 1), false);
  // a key press hides again
  g.other(3000);
  assert.equal(g.mouse(3200, 50, 50), false);
  // later a deliberate mouse move: several events adding up to the limit
  assert.equal(g.mouse(8000, 20, 0), false);
  assert.equal(g.mouse(8050, 25, 0), false);
  assert.equal(g.mouse(8100, 25, 0), true);
  // a single tiny jitter without any touch is not enough
  const h = cursorGuard();
  assert.equal(h.mouse(9000, 1, 1), false);
  assert.ok(GUARD.MIN_DIST > 2);
});

test('with a touch screen the pointer is never shown', () => {
  assert.equal(cursorMode('?kiosk=1', 10, true), 'never');
  assert.equal(cursorMode('', 0, true), 'never');
  assert.equal(cursorMode('?kiosk=1', 0, false), 'auto');
  assert.equal(cursorMode('?kiosk=1&cursor=1', 10, true), 'show');
});
