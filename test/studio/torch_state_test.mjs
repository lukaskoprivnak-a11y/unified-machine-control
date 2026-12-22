// Tests of what the plasma card says: phase, standstill, reason of a stop
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { atPierce, isEstop, phaseKey, plainReason, standsStill }
  from '../../studio/app/js/torch-state.js';

test('the phase follows the torch, not only the step of the cycle', () => {
  const k = (phase, cycle, held) => phaseKey({ phase, cycle }, held);
  assert.equal(k('off', ''), 'ph_off');
  assert.equal(k('off', 'pierce_height'), 'cy_pierce_height');
  assert.equal(k('igniting', 'ignite'), 'ph_igniting');
  assert.equal(k('off', 'ignite'), 'ph_retry');
  assert.equal(k('piercing', 'ignite'), 'ph_piercing');
  assert.equal(k('cutting', 'cut_height'), 'cy_cut_height');
  assert.equal(k('cutting', 'cutting'), 'ph_cutting');
  assert.equal(k('held', 'ignite'), 'ph_held');
  assert.equal(k('off', 'pierce_height', true), 'ph_held');
  assert.equal(k('igniting', 'cutting'), 'ph_igniting');   // relight
  assert.equal(phaseKey({}), '');
});

test('the program stands at its M3 until the cut', () => {
  assert.equal(atPierce({ cycle: 'touch' }), true);
  assert.equal(atPierce({ cycle: 'cutting' }), false);
  assert.equal(atPierce({}), false);
  assert.equal(standsStill({ phase: 'piercing' }), true);
  assert.equal(standsStill({ phase: 'off' }), false);
});

test('which stops are an E-STOP', () => {
  for (const x of ['E-stop input active', 'Shutdown due to webhooks request',
    'Shutdown due to M112 command']) assert.equal(isEstop(x), true, x);
  for (const x of ['Hard limit switch triggered', 'Timer too close', '',
    undefined]) assert.equal(isEstop(x), false, x);
});

test('the reason of a stop has no firmware words', () => {
  const t = (k) => '<' + k + '>';
  assert.equal(plainReason('Hard limit switch triggered', t), '<why_limit>');
  assert.equal(plainReason("Lost communication with MCU 'mcu'", t),
               '<why_link>');
  assert.equal(plainReason("MCU 'mcu' shutdown: Timer too close", t),
               '<board> shutdown: Timer too close');
});
