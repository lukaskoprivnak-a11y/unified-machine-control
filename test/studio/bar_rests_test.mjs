// Tests of the stock of bar remnants (clean data, new records, saving)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, nextLabel, fromBar, BarRests, NS }
  from '../../studio/app/js/bar-rests.js';
import { buildPlan } from '../../studio/app/js/cam-plan.js';

const rec = { v: 1, type: 'profile', kind: 'tube', id: 'p1', name: 'rura',
  qty: 12, material: 'S235',
  profile: { od: 40, wall: 2, length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }], holes: [] } };

function fakeApi() {
  const db = {};
  return { db, async call(m, p) {
    if (m === 'server.database.get_item') {
      if (p.namespace !== NS || !Object.keys(db).length) {
        throw new Error('Namespace not found');
      }
      return { value: Object.assign({}, db) };
    }
    if (m === 'server.database.post_item') {
      db[p.key] = JSON.parse(JSON.stringify(p.value)); return {};
    }
    if (m === 'server.database.delete_item') { delete db[p.key]; return {}; }
    throw new Error('? ' + m);
  } };
}

test('labels T-001, T-002...', () => {
  assert.equal(nextLabel([]), 'T-001');
  assert.equal(nextLabel([{ label: 'T-009' }, { label: 'Z-050' }]), 'T-010');
});

test('clean: no length or key = not a remnant; state falls back to free', () => {
  assert.equal(clean('x', { key: 'tube:40x2' }), null);
  assert.equal(clean('x', { length: 500 }), null);
  const c = clean('x', { key: 'tube:40x2', length: 812.5, state: 'weird',
    material: 'S235' });
  assert.equal(c.state, 'free');
  assert.equal(c.label, 'x');
  assert.deepEqual(c.reserved, {});
});

test('the remainder of a plan bar becomes a record, scrap when too short',
  () => {
    const pl = buildPlan([rec], [], { minRest: 100 });
    const bar = pl.bars[0];
    const g = pl.groups[0];
    const r = fromBar(bar, g, [], { user: 'Test', now: 1e12, rnd: 0.5 });
    assert.equal(r.length, 188.5);
    assert.equal(r.state, 'free');
    assert.equal(r.key, 'tube:40x2');
    assert.equal(r.material, 'S235');
    assert.equal(r.label, 'T-001');
    const short = buildPlan([rec], [], {});          // minimum 300 mm
    assert.equal(fromBar(short.bars[0], short.groups[0], [], {}).state,
      'scrap');
  });

test('saving one bar: stored, the source remnant is used up, next plan', async () => {
  const api = fakeApi();
  const st = new BarRests(api, () => 'Test');
  await st.load();
  assert.deepEqual(st.list, []);                 // no namespace yet is fine
  assert.equal(st.err, '');
  const pl = buildPlan([rec], [], { minRest: 100 });
  const saved = await st.saveBar(pl.bars[0], pl.groups[0], 'plan');
  assert.equal(st.list.length, 1);
  assert.equal(st.list[0].length, 188.5);
  assert.equal(saved.user, 'Test');
  // a new plan with 4 pieces uses a long remnant before a new bar
  await st.put(Object.assign({}, saved, { id: 'big', label: 'T-009',
    length: 2500 }));
  await st.load();
  const next = buildPlan([Object.assign({}, rec, { qty: 4 })], st.list, {});
  assert.equal(next.bars.length, 1);
  assert.equal(next.bars[0].restId, 'big');
  // saving its remainder uses the source up
  const out = await st.saveBar(next.bars[0], next.groups[0], 'plan');
  assert.equal(st.list.find((x) => x.id === 'big').state, 'used');
  assert.equal(out.label, 'T-010');
  await st.setState(out.id, 'used');
  assert.equal(st.list.find((x) => x.id === out.id).state, 'used');
  await st.remove(out.id);
  await st.load();
  assert.equal(st.list.some((x) => x.id === out.id), false);
});
