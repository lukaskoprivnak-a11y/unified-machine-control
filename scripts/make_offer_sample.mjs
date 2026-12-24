// Writes a sample offer PDF with tubes; every name and number is made up.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// usage: node scripts/make_offer_sample.mjs <out.pdf>
import fs from 'node:fs';
import { buildPlan } from '../studio/app/js/cam-plan.js';
import { profileItems } from '../studio/app/js/cost-profile.js';
import { newOffer, offerPdf, withCompany } from '../studio/app/js/offer.js';

const font = (n) => {
  const b = fs.readFileSync(new URL('../studio/app/fonts/inter-pdf-' + n
    + '.ttf', import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const rec = { v: 1, type: 'profile', kind: 'tube', id: 'p1', name: 'rura_40x2',
  qty: 12, material: 'S235',
  profile: { od: 40, wall: 2, length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }], holes: [] } };
const rect = { v: 1, type: 'profile', kind: 'rect', id: 'p2',
  name: 'jokel_40x20', qty: 8, material: 'S235',
  profile: { w: 40, h: 20, wall: 2, rOuter: 3, length: 800,
    lengthShort: null, ends: [{ angle: 0 }, { angle: 0 }], holes: [] } };
const rates = { currency: 'EUR', margin: 10, vat: 23, vat_payer: true,
  kg: { s235: 1.2 }, profile: { by: {}, price: {}, cut_straight: 1,
    cut_slant: 2, handling: 0.5 } };
const company = withCompany({ name: 'Vzorová dielňa s. r. o.',
  address: 'Ukážková 1, 000 00 Vzorovo', ico: '00000000',
  icdph: 'SK0000000000', vat_payer: true, vat: 23, issuers: {} });
const recs = [rec, rect];
const r = profileItems(buildPlan(recs, [], {}), recs, rates);
const o = newOffer({ company, user: '', now: Date.UTC(2026, 11, 24, 12),
  lang: 'sk', job_no: '', calc: null, mat: null, rates });
o.items = r.items;
o.number = 'CP-2026-001';
o.version = 1;
o.show_kg = true;
o.customer = { name: 'Fiktívny a. s.', address: 'Skúšobná 25, 000 00 Skúšobno',
  ico: '11111111' };
const out = offerPdf(o, company, { regular: font('regular'), bold: font('bold') });
fs.writeFileSync(process.argv[2], out.pdf);
console.log('written', process.argv[2], out.pdf.length, 'bytes');
