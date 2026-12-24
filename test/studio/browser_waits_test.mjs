// Browser tests must wait for a state of the page, never for a time
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// A fixed pause passes on a fast machine and fails on a loaded one. Every
// action of a test page already waits until the page has settled (calm()
// in browser/studio_page.mjs); to wait for a result use waitForSelector /
// waitForFunction. A pause is allowed only where real time is the thing
// under test and carries the comment "real-time:" on its line or above it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'browser');

test('browser tests have no fixed pauses except marked real-time ones', () => {
  const bad = [];
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('_test.mjs'))) {
    const lines = readFileSync(join(DIR, f), 'utf8').split('\n');
    lines.forEach((l, i) => {
      if (!/waitForTimeout\(|\bsetTimeout\(/.test(l)) return;
      if (/real-time:/.test(l) || /real-time:/.test(lines[i - 1] || '')) return;
      bad.push(f + ':' + (i + 1) + ': ' + l.trim());
    });
  }
  assert.deepEqual(bad, []);
});

test('every browser test page is made calm', () => {
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('_test.mjs'))) {
    const t = readFileSync(join(DIR, f), 'utf8');
    const n = (t.match(/ctx\.newPage\(\)/g) || []).length;
    const c = (t.match(/calm\(await ctx\.newPage\(\)\)/g) || []).length;
    assert.equal(c, n, f + ': a page is not made calm');
  }
});
