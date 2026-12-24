// Tests of the release version order used by the Updates section
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, releaseTag, versionsDiffer } from '../../studio/app/js/updates.js';

test('release candidates and releases are ordered', () => {
  assert.ok(compareVersions('v0.1.2-rc', 'v0.1.0-rc') > 0);
  assert.ok(compareVersions('v0.1.10-rc', 'v0.1.9-rc') > 0);
  assert.ok(compareVersions('v0.1.2', 'v0.1.2-rc') > 0);
  assert.equal(compareVersions('v0.1.2-rc', 'v0.1.2-rc'), 0);
  assert.ok(compareVersions('v0.7.1-rc', 'v0.7.0-rc.3') > 0);
  assert.ok(compareVersions('v0.7.1', 'v0.7.1-rc') > 0);
  assert.ok(compareVersions('v0.7.2-rc', 'v0.7.1') > 0);
  assert.ok(compareVersions('v0.7.1-rc', 'v0.7.2-rc') < 0);
  assert.equal(releaseTag('v0.7.1-rc-0-g1a2b3c4'), 'v0.7.1-rc');
  assert.equal(compareVersions('v0.11.0-11-g73e8d79', 'v0.1.0'), null);
});

test('parts of different releases are named, unknown ones do not count', () => {
  assert.equal(releaseTag('v0.5.0-0-g386b31788'), 'v0.5.0');
  assert.equal(releaseTag('v0.6.0-rc.10-3-g386b317-dirty'), 'v0.6.0-rc.10');
  assert.equal(releaseTag('fluidnc-bridge 0.1'), '');
  assert.equal(versionsDiffer({ Studio: 'v0.5.0', Link: 'v0.5.0',
    Core: 'v0.5.0-0-g386b31788' }), '');
  assert.equal(versionsDiffer({ Studio: 'v0.5.0', Link: 'v0.4.0',
    Core: 'v0.4.0-0-g386b31788' }), 'Studio v0.5.0, Link v0.4.0, Core v0.4.0');
  assert.equal(versionsDiffer({ Studio: '', Core: 'test', Link: 'v0.5.0' }),
               '');
});

test('candidate numbers are compared as numbers', () => {
  assert.ok(compareVersions('v0.4.0-rc.10', 'v0.4.0-rc.2') > 0);
  assert.ok(compareVersions('v0.4.0', 'v0.4.0-rc.10') > 0);
  assert.ok(compareVersions('v0.3.1-rc.1', 'v0.3.0') > 0);
});
