// Writes a sample cutting plan PDF with made-up data (for people to see).
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// usage: node scripts/make_cut_plan_sample.mjs <out.pdf>
import fs from 'node:fs';
import { buildPlan } from '../studio/app/js/cam-plan.js';
import { cutPlanPdf } from '../studio/app/js/cut-plan-pdf.js';

const font = (n) => {
  const b = fs.readFileSync(new URL('../studio/app/fonts/inter-pdf-' + n
    + '.ttf', import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const rec = { v: 1, type: 'profile', kind: 'tube', id: 'p1', name: 'rura_40x2',
  qty: 12, material: 'S235',
  profile: { od: 40, wall: 2, length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }], holes: [] } };
const plan = buildPlan([rec], [], {});
const pdf = cutPlanPdf(plan, { regular: font('regular'), bold: font('bold') },
  { date: '2026-12-24', lang: 'sk' });
fs.writeFileSync(process.argv[2], pdf);
console.log('written', process.argv[2], pdf.length, 'bytes');
