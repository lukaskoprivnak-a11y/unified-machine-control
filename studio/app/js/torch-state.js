// What the plasma card says about the torch: one source for the phase, the
// program line and the speed, so that they never contradict each other
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

// The program stands at its M3: touch, pierce height, ignition, pierce, cut
// height. The next cut has not started yet
export function atPierce(tl) {
  return !!tl.cycle && tl.cycle !== 'cutting';
}

// The machine stands still while the torch ignites or pierces
export function standsStill(tl) {
  return tl.phase === 'igniting' || tl.phase === 'piercing';
}

// Text key of the phase tile
export function phaseKey(tl, held) {
  if (!tl.phase) return '';
  if (held || tl.phase === 'held') return 'ph_held';
  if (standsStill(tl)) return 'ph_' + tl.phase;
  if (tl.cycle === 'ignite') return 'ph_retry';     // torch off, next try
  if (atPierce(tl)) return 'cy_' + tl.cycle;
  return 'ph_' + tl.phase;
}

// Stops of the core that are an E-STOP: the hardware button and the button
// of this interface (or M112)
export function isEstop(reason) {
  return /e-?stop|webhooks request|M112/i.test(String(reason || ''));
}

// Reason of a stop without the words of the firmware
export function plainReason(reason, t) {
  const m = String(reason || '');
  if (/limit switch/i.test(m)) return t('why_limit');
  if (/lost communication|timeout with|spontaneous restart/i.test(m)) {
    return t('why_link');
  }
  return m.replace(/MCU '[^']*'/g, t('board')).replace(/\bMCU\b/g, t('board'));
}
