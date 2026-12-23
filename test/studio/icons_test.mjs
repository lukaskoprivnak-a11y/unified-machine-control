// The interface draws its pictograms itself: no emoji or symbol characters
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The panel of the machine has no font for them and shows empty boxes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { icon, ICONS } from '../../studio/app/js/icons.js';

const APP = new URL('../../studio/app/', import.meta.url);
// arrows in texts (in every text font) are fine
const SYMBOL = /(?![←→])[\u2190-\u21ff\u2300-\u2bff\u{1f000}-\u{1faff}\ufe0f]/u;

const files = readdirSync(APP, { recursive: true })
  .filter((f) => /\.(js|html|css|md)$/.test(f));

test('no emoji or symbol characters in the interface', () => {
  assert.ok(files.length > 40);
  const bad = [];
  for (const f of files) {
    readFileSync(new URL(f, APP), 'utf8').split('\n').forEach((l, i) => {
      if (SYMBOL.test(l)) bad.push(f + ':' + (i + 1) + ' ' + l.trim());
    });
  }
  assert.deepEqual(bad, []);
});

test('every icon that is used exists', () => {
  const used = new Set();
  for (const f of files) {
    const text = readFileSync(new URL(f, APP), 'utf8');
    if (/^function icon\(/m.test(text)) continue;    // pictures of its own
    for (const m of text.matchAll(/(?<![\w.])icon\('(\w+)'\)|data-ic="(\w+)"|\*:(\w+):/g)) {
      used.add(m[1] || m[2] || m[3]);
    }
  }
  assert.ok(used.has('lock') && used.has('power'));
  assert.deepEqual([...used].filter((n) => !ICONS.includes(n)), []);
  assert.match(icon('user'), /^<svg .*aria-hidden="true".*<\/svg>$/);
});
