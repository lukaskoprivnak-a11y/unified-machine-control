// Studio access: where the login token is kept ("stay logged in" survives
// closing the tab, a normal login does not) and what logout removes
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import assert from 'node:assert/strict';
import { test } from 'node:test';

function storage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k),
    keys: () => [...m.keys()] };
}

globalThis.sessionStorage = storage();
globalThis.localStorage = storage();
const { Access } = await import('../../studio/app/js/access.js');

function make(reply) {
  const calls = [];
  const api = { call: async (m, p) => { calls.push([m, p]); return reply(m, p); } };
  return { a: new Access({ get: () => true }, api), calls };
}

const status = (extra) => Object.assign({ role: 'admin', user: 'luko',
  logged_in: true, setup_mode: false, admin_timeout: 1800 }, extra);

test('normal login keeps the token in the tab only', async () => {
  sessionStorage.removeItem('studio_access_token');
  localStorage.removeItem('studio_access_token');
  const { a, calls } = make(() => status({ token: 't1' }));
  await a.login('1234', false);
  assert.equal(calls[0][1].remember, false);
  assert.equal(sessionStorage.getItem('studio_access_token'), 't1');
  assert.equal(localStorage.getItem('studio_access_token'), null);
  assert.equal(a.stayPreferred(), false);
});

test('stay logged in keeps the token on the device', async () => {
  const { a, calls } = make(() => status({ token: 't2', remember: true }));
  await a.login('1234', true);
  assert.equal(calls[0][1].remember, true);
  assert.equal(localStorage.getItem('studio_access_token'), 't2');
  assert.equal(sessionStorage.getItem('studio_access_token'), null);
  assert.equal(a.token(), 't2');
  assert.equal(a.stayPreferred(), true);
  assert.equal(a.remembered(), true);
});

test('logout removes the token everywhere', async () => {
  const { a } = make((m) => (m.endsWith('logout') || m.endsWith('status')
    ? { role: 'operator', logged_in: false } : status({ token: 't3' })));
  await a.login('1234', true);
  await a.logout();
  assert.equal(a.token(), '');
  assert.equal(localStorage.getItem('studio_access_token'), null);
  assert.equal(a.loggedIn(), false);
});

test('a refused token is dropped on connect', async () => {
  localStorage.setItem('studio_access_token', 'old');
  const { a } = make((m) => {
    if (m.endsWith('resume')) throw new Error('Session expired');
    return { role: 'operator', logged_in: false };
  });
  await a.connected();
  assert.equal(a.token(), '');
  assert.equal(a.role(), 'operator');
});

test('timeout setting is sent and read back', async () => {
  const { a, calls } = make((m) => (m.endsWith('post_settings')
    ? { admin_timeout: 0 } : status({ admin_timeout: 0 })));
  await a.setTimeoutSec(0);
  assert.deepEqual(calls[0], ['server.studio_access.post_settings',
    { admin_timeout: 0 }]);
  assert.equal(a.timeoutSec(), 0);
});

test('materials need an admin, operator and guest cannot edit', async () => {
  const { a } = make(() => ({ role: 'operator', logged_in: false,
    setup_mode: false }));
  await a.refresh();
  assert.equal(a.can('materials'), false);
  assert.equal(a.can('probe'), true);
  const { a: b } = make(() => status());
  await b.refresh();
  assert.equal(b.can('materials'), true);
});
