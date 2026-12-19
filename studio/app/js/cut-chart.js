// Unimo Studio: orientation cut chart for an air plasma source of ~105 A
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Starting values for a plasma source without its own CNC cut chart
// (first: Sherman Cutter/Proficut 110, 30-105 A, Trafimet A-101 torch,
// air 3-5 bar, 180 l/min), taken from the PUBLIC cut charts of sources
// with a similar current and air. Every value names its source. They are
// ORIENTATION values: the operator tunes them with the speed test
// program and marks the row "verified on my machine" with the date.
//
// Sources (numbers copied from the charts, not from their software):
//   PM45..PM105  Hypertherm Powermax65/85/105 SYNC Cut Charts Guide
//                810500MU rev. 1, tables "<material> - <A> A - Air",
//                metric, "Best Quality" speed, cut height, initial
//                pierce height, pierce delay, arc voltage, kerf
//   CM80, CM100  Thermal Dynamics CutMaster 102, manual 0-4997, SL100
//                mechanized torch, shielded tip, air, 80 A / 100 A
//                (speed for comparison, air pressure)
// Thicknesses between chart rows are interpolated linearly (marked).

export const SOURCES = {
  PM45: 'Hypertherm Powermax65/85/105 SYNC Cut Charts 810500MU r1, 45 A Air',
  PM65: 'Hypertherm Powermax65/85/105 SYNC Cut Charts 810500MU r1, 65 A Air',
  PM85: 'Hypertherm Powermax65/85/105 SYNC Cut Charts 810500MU r1, 85 A Air',
  PM105: 'Hypertherm Powermax65/85/105 SYNC Cut Charts 810500MU r1, '
    + '105 A Air',
  CM80: 'Thermal Dynamics CutMaster 102, manual 0-4997, SL100 shielded, '
    + '80 A Air',
  CM100: 'Thermal Dynamics CutMaster 102, manual 0-4997, SL100 shielded, '
    + '100 A Air',
};

export const MATERIALS = ['s235', 's355', 'ss'];

// thickness, A, source, speed mm/min, arc V, pierce delay s, pierce
// height mm, kerf mm, CutMaster speed for comparison (null: outside its
// chart), how the row was made: '' copied, 'i' interpolated between the
// neighbouring chart rows, 'x' estimate beyond the charts (no source)
const STEEL = [
  [1, 45, 'PM45', 8890, 138, 0.1, 3.8, 1.4, null, ''],
  [2, 45, 'PM45', 6600, 139, 0.2, 3.8, 1.7, 6460, ''],
  [3, 65, 'PM65', 5330, 133, 0.1, 3.8, 1.3, 5160, ''],
  [4, 65, 'PM65', 4220, 133, 0.1, 3.8, 1.4, 4130, ''],
  [5, 85, 'PM85', 4560, 135, 0.2, 3.8, 1.8, 3360, 'i'],
  [6, 85, 'PM85', 3560, 135, 0.2, 3.8, 1.9, 2780, ''],
  [8, 105, 'PM105', 3020, 144, 0.5, 6.4, 2.3, 2340, ''],
  [10, 105, 'PM105', 2240, 145, 0.8, 6.4, 2.4, 1810, ''],
  [12, 105, 'PM105', 1700, 146, 0.8, 6.4, 2.5, 1430, ''],
  [15, 105, 'PM105', 1240, 148, 1.0, 6.4, 2.7, 900, 'i'],
  [20, 105, 'PM105', 790, 153, 1.0, 6.4, 2.8, 420, ''],
  [25, 105, 'PM105', 530, 157, null, null, 2.9, 260, ''],
  [30, 105, 'PM105', 380, 162, null, null, 3.3, null, ''],
  [35, 105, 'PM105', 280, 167, null, null, 4.0, null, ''],
  [40, 105, 'PM105', 200, 172, null, null, 5.1, null, ''],
];

const STAINLESS = [
  [1, 45, 'PM45', 8890, 134, 0.1, 3.8, 0.8, null, ''],
  [2, 45, 'PM45', 6220, 140, 0.2, 3.8, 0.8, 7830, ''],
  [3, 65, 'PM65', 7650, 132, 0.1, 3.8, 1.1, 6500, ''],
  [4, 65, 'PM65', 5160, 133, 0.1, 3.8, 1.3, 5390, ''],
  [5, 85, 'PM85', 4920, 134, 0.2, 3.8, 1.8, 3980, 'i'],
  [6, 85, 'PM85', 3630, 135, 0.2, 3.8, 2.0, 2660, ''],
  [8, 105, 'PM105', 3250, 142, 0.5, 6.4, 2.1, 2130, ''],
  [10, 105, 'PM105', 2180, 144, 0.5, 6.4, 2.2, 1410, ''],
  [12, 105, 'PM105', 1550, 147, 0.5, 6.4, 2.4, 1030, ''],
  [15, 105, 'PM105', 1090, 150, 0.8, 7.9, 2.6, 610, 'i'],
  [20, 105, 'PM105', 660, 155, 1.3, 7.9, 2.8, 370, ''],
  [25, 105, 'PM105', 460, 159, null, null, 2.9, 210, ''],
  [30, 105, 'PM105', 330, 162, null, null, 2.8, null, ''],
  [35, 105, 'PM105', 250, 165, null, null, null, null, 'x'],
  [40, 105, 'PM105', 180, 168, null, null, null, null, 'x'],
];

// Piercing is not recommended from here up: the program starts at the
// sheet edge and Studio warns before the start. Steel: the Powermax105
// chart starts at the edge from 25 mm (its mechanized pierce rating is
// 22 mm); stainless: from 20 mm (LuKo: stainless earlier than steel)
export const EDGE_START_FROM = { s235: 25, s355: 25, ss: 20 };
// The upper limit of the source (LuKo)
export const SOURCE_LIMIT = 40;
// Cut height of the Powermax charts (all rows, ohmic shield)
const CUT_HEIGHT = 3.2;

const LABEL = { s235: 'S235', s355: 'S355', ss: 'Nerez' };

export function materialLabel(m) {
  return LABEL[m] || m || '';
}

// One library entry; src names the source of each value
function entry(material, row) {
  const [th, amps, pm, feed, volts, delay, ph, kerf, cmFeed, how] = row;
  const edge = th >= EDGE_START_FROM[material];
  const cm = amps > 85 ? 'CM100' : 'CM80';
  const note = how === 'i' ? 'interp' : how === 'x' ? 'estimate' : '';
  const src = {};
  for (const k of ['feed', 'arc_voltage', 'pierce_delay', 'pierce_height',
                   'kerf', 'cut_height', 'amps']) {
    src[k] = pm + (note && k !== 'cut_height' && k !== 'amps'
      ? ' (' + note + ')' : '');
  }
  if (how === 'x') {
    src.feed = src.arc_voltage = 'estimate';
  }
  src.air_bar = cm + (amps > 85 ? ' 5.2 bar, max. 5 bar of the source'
    : ' 4.5 bar');
  const e = {
    name: LABEL[material] + ' ' + th + ' mm',
    material, thickness: th, amps, feed, cut_height: CUT_HEIGHT,
    pierce_height: edge ? null : ph, pierce_delay: edge ? null : delay,
    arc_voltage: volts, kerf, air_bar: amps > 85 ? 5.0 : 4.5,
    edge_start: edge, limit: th >= SOURCE_LIMIT,
    status: 'orient', verified_on: null, src,
    ref_feed: cmFeed, ref_src: cmFeed === null ? null : cm,
  };
  if (edge) {
    src.pierce_height = src.pierce_delay = 'edge';
  }
  return e;
}

// The whole orientation chart: S235 and S355 from the same steel values
// (tuned separately), stainless steel
export function orientationChart() {
  const out = [];
  for (const m of ['s235', 's355']) {
    for (const r of STEEL) out.push(entry(m, r));
  }
  for (const r of STAINLESS) out.push(entry('ss', r));
  return out;
}

// Adds the chart rows missing in a library (same material and
// thickness); never changes a row that is already there
export function mergeChart(list) {
  const have = new Set(list.filter((m) => m.material)
    .map((m) => m.material + '/' + m.thickness));
  const add = orientationChart()
    .filter((e) => !have.has(e.material + '/' + e.thickness));
  return { list: list.concat(add), added: add.length };
}
