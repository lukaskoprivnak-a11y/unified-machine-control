// Nozzle assemblies: the table by material and thickness, the old data
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, current, valuesFor, rowsOf, addSet, copySet, removeSet,
  rowIn } from '../../studio/app/js/nozzle-sets.js';

test('starting set is a sample; values by material and thickness', () => {
  const st = normalize(null, null);
  assert.equal(current(st).sample, true);
  const v = valuesFor(st, 'S235', 3);
  assert.equal(v.amps, 45);
  assert.ok(v.row.feed > 0);
  assert.equal(valuesFor(st, 'S235', 40), null);
  assert.equal(valuesFor(st, 'titan', 3), null);
});

test('old table of 0.8.2 is kept as its own set and selected', () => {
  const old = [{ material: 'S235', from: 1, to: 3, amps: 65, feed: 1500,
    pierce: 1, height: 3, kerf: 2 }];
  const st = normalize(null, old);
  assert.equal(st.sets.length, 2);
  assert.equal(current(st).name, 'Z predošlej verzie');
  assert.equal(valuesFor(st, 'S235', 2).amps, 65);
});

test('add, copy, remove; stored value survives normalize', () => {
  const st = normalize(null, null);
  const a = addSet(st, 'Rúry 65 A');
  a.amps = 65;
  const c = copySet(st);
  assert.equal(c.amps, 65);
  assert.equal(st.sets.length, 3);
  const again = normalize(JSON.parse(JSON.stringify(st)), null);
  assert.equal(again.selected, c.id);
  assert.equal(rowsOf(again)[0].amps, 65);
  assert.ok(removeSet(again));
  assert.equal(again.sets.length, 2);
  assert.ok(rowIn(current(again), 'S235', 2));
});

test('a name of the material library matches by its first word', () => {
  const st = normalize(null, null);
  assert.ok(valuesFor(st, 'S235 3 mm', 3));
  assert.equal(valuesFor(st, 'S235 3 mm', 30), null);
});
