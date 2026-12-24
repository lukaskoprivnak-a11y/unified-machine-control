// Unimo Studio CAM: a tube or rectangular tube entered by its dimensions
// (no STEP file) -> the same record that the STEP import saves. No DOM,
// unit tested.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { reservedProfileFields } from './cam-step.js';

const RAD = Math.PI / 180;
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v) => {
  const n = Number(String(v === undefined || v === null ? '' : v)
    .replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

export function emptyShape(kind) {
  return { kind: kind || 'tube', name: '', material: 'S235', qty: '1',
    od: '40', w: '40', h: '20', wall: '2', rOuter: '', length: '500',
    a0: '0', a1: '0', across: 'w', holes: [] };
}

export function emptyHole() {
  return { d: '10', pos: '100', azimuth: '0', through: true };
}

// the shape fields -> { rec, errors: [{key, args}] } (rec only without errors)
export function recordOf(s, id) {
  const err = [];
  const need = (cond, key, args) => { if (!cond) err.push({ key,
    args: args || {} }); };
  const od = num(s.od);
  const w = num(s.w);
  const h = num(s.h);
  const wall = num(s.wall);
  const L = num(s.length);
  const a0 = num(s.a0 === '' ? 0 : s.a0);
  const a1 = num(s.a1 === '' ? 0 : s.a1);
  const qty = Math.floor(num(s.qty));
  const tube = s.kind === 'tube';
  const small = tube ? od : Math.min(w, h);
  need(String(s.name || '').trim().length > 0, 'sh_e_name');
  need(qty >= 1 && qty <= 9999, 'sh_e_qty');
  if (tube) need(od > 0, 'sh_e_od'); else need(w > 0 && h > 0, 'sh_e_wh');
  need(wall > 0 && wall * 2 < small, 'sh_e_wall');
  need(L > 0, 'sh_e_len');
  need(a0 >= 0 && a0 <= 75 && a1 >= 0 && a1 <= 75, 'sh_e_angle');
  let rO = 0;
  if (!tube && s.rOuter !== '') {
    rO = num(s.rOuter);
    need(rO >= 0 && rO <= small / 2, 'sh_e_radius');
  }
  const D = tube ? od : (s.across === 'h' ? h : w);
  if (err.length === 0) {
    const sh = D * (Math.tan(a0 * RAD) + Math.tan(a1 * RAD));
    need(L - sh > 0.5, 'sh_e_angle_len');
  }
  const holes = [];
  (s.holes || []).forEach((hl, i) => {
    const d = num(hl.d);
    const pos = num(hl.pos);
    const az = num(hl.azimuth === '' ? 0 : hl.azimuth);
    need(d > 0 && d < small - 1e-6, 'sh_e_hole_d', { n: i + 1 });
    need(pos - d / 2 >= 0 && pos + d / 2 <= L, 'sh_e_hole_pos',
      { n: i + 1 });
    holes.push({ d: r2(d), pos: r2(pos), azimuth: ((az % 360) + 360) % 360
      % (hl.through ? 180 : 360), through: !!hl.through });
  });
  if (err.length) return { rec: null, errors: err };
  holes.sort((x, y) => x.pos - y.pos || x.azimuth - y.azimuth);
  const slanted = a0 > 0 || a1 > 0;
  const short = slanted ? r2(L - D * (Math.tan(a0 * RAD)
    + Math.tan(a1 * RAD))) : null;
  const wall2 = r2(wall);
  const profile = Object.assign({ length: r2(L), lengthShort: short,
    ends: [{ angle: a0, azimuth: 0 }, { angle: a1, azimuth: 0 }], holes,
    uncertain: [] }, tube ? { od: r2(od), wall: wall2 }
    : { w: r2(w), h: r2(h), wall: wall2, rOuter: r2(rO),
      rInner: r2(Math.max(0, rO - wall)),
      sideAzimuth: s.across === 'h' ? 90 : 0 });
  const rec = { v: 1, type: 'profile', kind: s.kind, id: id || '',
    name: String(s.name).trim().replace(/[^\w.-]/g, '_').slice(0, 60),
    qty, material: String(s.material || '').trim(), profile,
    reserved: reservedProfileFields(), source: 'dimensions' };
  return { rec, errors: [] };
}

// a saved record -> the form fields (to change it)
export function shapeOf(rec) {
  const p = rec.profile;
  const t = (v) => (v === null || v === undefined ? '' : String(v));
  return { kind: rec.kind, name: rec.name, material: rec.material || '',
    qty: t(rec.qty), od: t(p.od), w: t(p.w), h: t(p.h), wall: t(p.wall),
    rOuter: p.rOuter ? t(p.rOuter) : '', length: t(p.length),
    a0: t(p.ends[0].angle || 0), a1: t(p.ends[1].angle || 0),
    across: (p.sideAzimuth || 0) >= 45 ? 'h' : 'w',
    holes: (p.holes || []).map((x) => ({ d: t(x.d), pos: t(x.pos),
      azimuth: t(x.azimuth), through: !!x.through })) };
}
