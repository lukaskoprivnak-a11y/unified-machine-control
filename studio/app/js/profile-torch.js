// Unimo Studio CAM: cutting parameters of the torch for profiles, by
// material and wall thickness. No DOM, unit tested.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The default values are MADE UP examples for the screen: the operator
// changes them to what his plasma source and consumables need. Nothing
// here is sent to the machine in 0.7.1.
export const TORCH_VERSION = 1;

export const MATERIALS = ['S235', 'S355', 'nerez', 'hliník'];

export function defaultRows() {
  const row = (material, from, to, amps, feed, pierce, height, kerf) => ({
    material, from, to, amps, feed, pierce, height, kerf });
  return [
    row('S235', 1, 2, 30, 2800, 0.3, 3, 1.4),
    row('S235', 2, 4, 45, 2200, 0.5, 3, 1.6),
    row('S235', 4, 6, 65, 1600, 0.8, 3.5, 1.9),
    row('S355', 2, 4, 45, 2000, 0.6, 3, 1.6),
    row('nerez', 1, 3, 45, 1800, 0.6, 3, 1.7),
    row('hliník', 1, 3, 45, 2400, 0.5, 3, 1.8),
  ];
}

export const FIELDS = ['from', 'to', 'amps', 'feed', 'pierce', 'height',
  'kerf'];

// the row for a material and a wall (the first that matches), or null
export function rowFor(rows, material, wall) {
  const m = String(material || '').trim().toLowerCase();
  const b = m.split(/[\s,;(]/)[0];
  return (rows || []).find((r) => (r.material.toLowerCase() === m
    || r.material.toLowerCase() === b) && wall >= r.from - 1e-9 && wall <= r.to + 1e-9) || null;
}
