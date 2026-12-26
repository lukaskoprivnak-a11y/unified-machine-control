// Unimo Studio CAM: what is mounted on the torch. A named assembly (nozzle,
// shield, electrode) has the current of the source and a table of the
// cutting values by material and thickness. No DOM, unit tested.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The program never sets the current: it only says what to set on the
// source. The values of the starting set are MADE UP examples (sample: true)
// until the operator confirms them.
import { defaultRows } from './profile-torch.js';

export const NOZZLE_VERSION = 1;
export const NOZZLE_KEY = 'nozzle_sets';

let seq = 0;
function newId() {
  seq += 1;
  return 'n' + Date.now().toString(36) + seq;
}

// the rows of the starting set without the current (it is of the set)
function plainRows() {
  return defaultRows().map((r) => {
    const o = Object.assign({}, r);
    delete o.amps;
    return o;
  });
}

export function sampleSet() {
  return { id: 'sample', name: 'Ukážková zostava 45 A', amps: 45,
    sample: true, rows: plainRows() };
}

// the stored value (or the old table of 0.8.2: rows with amps) -> state
export function normalize(v, oldRows) {
  if (v && v.v === NOZZLE_VERSION && Array.isArray(v.sets)
      && v.sets.length) {
    const sets = v.sets.map((s) => ({ id: String(s.id || newId()),
      name: String(s.name || ''), amps: Number(s.amps) || 0,
      sample: !!s.sample, rows: (s.rows || []).map((r) => Object.assign({},
        r)) }));
    const sel = sets.some((s) => s.id === v.selected) ? v.selected
      : sets[0].id;
    return { v: NOZZLE_VERSION, selected: sel, sets };
  }
  const sets = [sampleSet()];
  if (Array.isArray(oldRows) && oldRows.length) {
    // the table of the older version: its own rows (each with a current)
    sets.unshift({ id: 'old', name: 'Z predošlej verzie', amps:
      Number(oldRows[0].amps) || 45, sample: false,
    rows: oldRows.map((r) => Object.assign({}, r)) });
  }
  return { v: NOZZLE_VERSION, selected: sets[0].id, sets };
}

export function current(state) {
  return state.sets.find((s) => s.id === state.selected) || state.sets[0];
}

// the row for a material and a thickness in a set, or null
// "S235 3 mm" of the material library -> "s235"
export function baseMaterial(name) {
  return String(name || '').trim().toLowerCase().split(/[\s,;(]/)[0];
}

export function rowIn(set, material, thickness) {
  const m = String(material || '').trim().toLowerCase();
  const b = baseMaterial(material);
  return (set && set.rows || []).find((r) => (String(r.material)
    .toLowerCase() === m || String(r.material).toLowerCase() === b)
    && thickness >= r.from - 1e-9
    && thickness <= r.to + 1e-9) || null;
}

// what applies to the job: { row (with amps), amps } or null
export function valuesFor(state, material, thickness) {
  const set = current(state);
  const row = rowIn(set, material, thickness);
  if (!row) return null;
  return { set, row: Object.assign({}, row, { amps: row.amps || set.amps }),
    amps: row.amps || set.amps };
}

// the rows as the program builder wants them (with the current)
export function rowsOf(state) {
  const set = current(state);
  return set.rows.map((r) => Object.assign({ amps: set.amps }, r));
}

export function addSet(state, name) {
  const s = { id: newId(), name: name || 'Nová zostava', amps: 45,
    sample: false, rows: plainRows() };
  state.sets.push(s);
  state.selected = s.id;
  return s;
}

export function copySet(state) {
  const c = current(state);
  const s = { id: newId(), name: c.name + ' (kópia)', amps: c.amps,
    sample: false, rows: c.rows.map((r) => Object.assign({}, r)) };
  state.sets.push(s);
  state.selected = s.id;
  return s;
}

export function removeSet(state) {
  if (state.sets.length < 2) return false;
  const at = state.sets.findIndex((s) => s.id === state.selected);
  state.sets.splice(at, 1);
  state.selected = state.sets[Math.max(0, at - 1)].id;
  return true;
}
