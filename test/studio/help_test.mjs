// Test: operator manual, both languages and the links to the screens
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { chapters, chapterFor } from '../../studio/app/js/help.js';

const HELP = new URL('../../studio/app/help/', import.meta.url);
const pics = [];
const book = async (l) => chapters(await readFile(new URL(l + '.md', HELP),
  'utf8'), (n) => { pics.push(l + '/' + n); return n; }, 'Studio');

test('both languages have the same chapters and pictures', async () => {
  const [sk, en] = [await book('sk'), await book('en')];
  assert.ok(sk.length > 20);
  assert.deepEqual(sk.map((c) => c.id), en.map((c) => c.id));
  for (const [i, c] of sk.entries()) {
    for (const tag of ['<li>', '<tr>', '<img ', '<blockquote>']) {
      assert.equal(c.html.split(tag).length, en[i].html.split(tag).length,
        c.id + ' ' + tag);
    }
    assert.ok(!/\*\*|\{studio\}|\{#/.test(c.html + en[i].html), c.id);
  }
  for (const p of pics) await stat(new URL('img/' + p + '.jpg', HELP));
  for (const l of ['sk', 'en']) {
    const pdf = await readFile(new URL('manual-' + l + '.pdf', HELP));
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  }
});

test('every screen has its chapter', async () => {
  const ids = new Set((await book('sk')).map((c) => c.id));
  const where = [{}, { estop: true }];
  for (const tab of ['run', 'print', 'files', 'tools', 'probe', 'materials',
    'console']) where.push({ tab });
  for (const sub of ['import', 'shapes', 'parts', 'nest', 'torch', 'export',
    'cost', 'rest']) where.push({ tab: 'prepare', sub });
  for (const sub of ['runs', 'summary', 'cons', 'quotes', 'customers',
    'settings']) {
    where.push({ tab: 'history', sub });
  }
  for (const sec of ['general', 'updates', 'backups', 'access', 'about']) {
    where.push({ tab: 'settings', sec });
  }
  assert.equal(chapterFor({ tab: 'settings', sec: 'offers' }), 'set-offers');
  assert.equal(chapterFor({ tab: 'prepare', sub: 'cost', offer: true }),
    'offer');
  where.push({ offer: true }, { tab: 'settings', sec: 'offers' });
  for (const w of where) assert.ok(ids.has(chapterFor(w)), JSON.stringify(w));
});

test('text of the manual cannot become markup', () => {
  const c = chapters('## A <b> {#a}\n\n<script>x</script> **y**\n',
    (n) => n)[0];
  assert.equal(c.html, '<p>&lt;script&gt;x&lt;/script&gt; <b>y</b></p>');
});
