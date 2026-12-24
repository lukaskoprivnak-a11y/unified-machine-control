// Tests of the price of tubes (step E): weight, material, cuts, handling
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { areaOf, kgPerM, profileItems } from '../../studio/app/js/cost-profile.js';
import { buildPlan } from '../../studio/app/js/cam-plan.js';
import { withDefaults, DEFAULT_RATES } from '../../studio/app/js/cost.js';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= (tol || 0.005),
  (what || '') + ' ' + a + ' vs ' + b);
const tube = (qty, extra) => Object.assign({ v: 1, type: 'profile',
  kind: 'tube', id: 'p1', name: 'rura', qty, material: 'S235',
  profile: { od: 40, wall: 2, length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [] } }, extra);
const RATES = { margin: 10, kg: { s235: 1.2 },
  profile: { by: {}, price: {}, cut_straight: 1, cut_slant: 2,
    handling: 0.5 } };

test('cross section and weight: tube 40x2 = 238.76 mm2, 1.87 kg/m', () => {
  near(areaOf(tube(1)), Math.PI / 4 * (1600 - 1296), 1e-9);   // 238.76 mm2
  near(kgPerM(tube(1), withDefaults({})), 1.874, 0.001);
  // own density
  near(kgPerM(tube(1), withDefaults({ density: { s235: 8000 } })),
    238.761e-6 * 8000, 0.001);
  // rectangular tube 40x20x2, sharp corners: 2t(w+h-2t) = 4*(56)=224
  const r = { kind: 'rect', material: 'S235', profile: { w: 40, h: 20,
    wall: 2, rOuter: 0 } };
  near(areaOf(r), 224, 1e-9);
  // rounded corners take away (4 - pi)(rO2 - rI2)
  r.profile.rOuter = 4;
  near(areaOf(r), 224 - (4 - Math.PI) * (16 - 4), 1e-9);
});

test('material by the kilogram, the length taken from the plan', () => {
  const rec = tube(12);
  const plan = buildPlan([rec], [], { minRest: 100 });       // remainder kept
  const r = profileItems(plan, [rec], RATES);
  assert.equal(r.items.length, 1);
  const it = r.items[0];
  // the stored remainder (188.5 mm) is not charged: 6000 - 188.5
  const metres = (6000 - 188.5) / 1000;
  near(r.parts[0].metres, metres, 1e-9);
  const kg = metres * kgPerM(rec, withDefaults(RATES));
  near(r.parts[0].material, kg * 1.2, 1e-9);
  // 12 slanted + straight cuts: A (slant) x6, B (straight) x6, squaring 1
  assert.equal(r.parts[0].slant, 6);
  near(r.parts[0].straight, 7, 1e-9);
  near(r.parts[0].cuts, 7 * 1 + 6 * 2, 1e-9);
  near(r.parts[0].handling, 12 * 0.5, 1e-9);
  const cost = kg * 1.2 + 19 + 6;
  near(r.parts[0].cost, cost, 1e-9);
  // the markup is a percentage of the costs; the price is per piece
  assert.equal(it.unit, Math.round(cost * 1.1 / 12 * 100) / 100);
  assert.equal(it.qty, 12);
  assert.equal(it.mj, 'ks');
  near(it.m, 0.5, 1e-9);
  near(it.kg, 0.5 * kgPerM(rec, withDefaults(RATES)), 1e-9);
  assert.deepEqual(r.missing, []);
});

test('a scrap remainder is charged, a kept one is not', () => {
  const rec = tube(12);
  const kept = profileItems(buildPlan([rec], [], { minRest: 100 }), [rec],
    RATES).parts[0].metres;
  const scrap = profileItems(buildPlan([rec], [], { minRest: 300 }), [rec],
    RATES).parts[0].metres;
  near(scrap - kept, 0.1885, 1e-6);
  near(scrap, 6, 1e-9);
});

test('material by the metre when the profile has such a price', () => {
  const rec = tube(12);
  const rates = Object.assign({}, RATES, { profile: Object.assign({},
    RATES.profile, { by: { 'tube:40x2': 'm' }, price: { 'tube:40x2': 4.5 } }) });
  const r = profileItems(buildPlan([rec], [], {}), [rec], rates);
  near(r.parts[0].material, 6 * 4.5, 1e-9);       // scrap remainder charged
  assert.equal(r.parts[0].by, 'm');
});

test('missing prices are reported, nothing is invented', () => {
  const rec = tube(2);
  const r = profileItems(buildPlan([rec], [], {}), [rec], {});
  assert.deepEqual(r.missing.sort(), ['profile_cut', 'profile_price']);
  assert.equal(r.items[0].unit, 0);
});

test('two parts of one bar share it by length, the sum is the bar', () => {
  const a = tube(2, { id: 'a', name: 'a' });
  const b = Object.assign(tube(2, { id: 'b', name: 'b' }),
    { profile: Object.assign({}, tube(1).profile, { length: 1000,
      lengthShort: null, ends: [{ angle: 0 }, { angle: 0 }] }) });
  const plan = buildPlan([a, b], [], { minRest: 100 });
  assert.equal(plan.bars.length, 1);
  const r = profileItems(plan, [a, b], RATES);
  near(r.parts.reduce((s, p) => s + p.metres, 0),
    (6000 - plan.bars[0].restLen) / 1000, 1e-9);
  near(r.parts.reduce((s, p) => s + p.straight, 0),
    plan.bars[0].cuts.filter((c) => c.kind !== 'slant').length, 1e-9);
});

test('the rates of sheets are untouched by the profile rates', () => {
  const w = withDefaults({ hour: 60, kg: { s235: 1.1 } });
  assert.equal(w.hour, 60);
  assert.deepEqual(w.profile, DEFAULT_RATES.profile);
  assert.deepEqual(DEFAULT_RATES.kg, {});
});
