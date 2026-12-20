// Tests of the release version order used by the Updates section
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, isNewer } from '../../studio/app/js/updates.js';

test('release candidates and releases are ordered', () => {
  assert.ok(compareVersions('v0.1.2-rc', 'v0.1.0-rc') > 0);
  assert.ok(compareVersions('v0.1.10-rc', 'v0.1.9-rc') > 0);
  assert.ok(compareVersions('v0.1.2', 'v0.1.2-rc') > 0);
  assert.equal(compareVersions('v0.1.2-rc', 'v0.1.2-rc'), 0);
  assert.equal(compareVersions('v0.11.0-11-g73e8d79', 'v0.1.0'), null);
});

test('an older cached remote version is not an update', () => {
  assert.equal(isNewer('v0.1.0-rc', 'v0.1.2-rc'), false);
  assert.equal(isNewer('v0.1.3-rc', 'v0.1.2-rc'), true);
  assert.equal(isNewer('?', 'v0.1.2-rc'), false);
  assert.equal(isNewer('v0.1.2-rc', 'v0.1.2-rc'), false);
  // Not release versions (git): any difference is offered
  assert.equal(isNewer('v0.11.0-12', 'v0.11.0-11'), true);
});

test('candidate numbers are compared as numbers', () => {
  assert.ok(compareVersions('v0.4.0-rc.10', 'v0.4.0-rc.2') > 0);
  assert.ok(compareVersions('v0.4.0', 'v0.4.0-rc.10') > 0);
  assert.ok(compareVersions('v0.3.1-rc.1', 'v0.3.0') > 0);
});
