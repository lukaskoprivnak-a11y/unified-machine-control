// Unimo Studio CAM: a tube or rectangular tube entered by its dimensions
// (no STEP file) -> the same record that the STEP import saves. No DOM,
// unit tested.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { reservedProfileFields } from './cam-step.js';
import { saddle } from './profile-saddle.js';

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
    a0: '0', a1: '0', across: 'w', holes: [],
    // the end: 'straight' | 'slant' | 'saddle'; z = the turn of the end,
    // p = the diameter of the other tube, q = its angle (0 = T)
    t0: 'straight', t1: 'straight', z0: '0', z1: '0', p0: '', p1: '',
    q0: '0', q1: '0' };
}

export function emptyHole() {
  return { shape: 'circle', d: '10', b: '10', pos: '100', azimuth: '0',
    through: true };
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
  // the type of an end (old forms had only the angles)
  const typeOf = (i) => {
    const k = s['t' + i];
    if (k === 'saddle') return 'saddle';
    return num(s['a' + i] === '' ? 0 : s['a' + i]) > 0 ? 'slant'
      : 'straight';
  };
  const ty = [typeOf(0), typeOf(1)];
  const a0 = ty[0] === 'saddle' ? 0 : num(s.a0 === '' ? 0 : s.a0);
  const a1 = ty[1] === 'saddle' ? 0 : num(s.a1 === '' ? 0 : s.a1);
  const az = [0, 1].map((i) => num(s['z' + i] === undefined
    || s['z' + i] === '' ? 0 : s['z' + i]));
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
  // saddles (a tube only): the other tube, the angle; not with a slant
  const sad = [null, null];
  const info = { saddles: [] };
  if (ty.includes('saddle')) {
    if (!tube) need(false, 'sad_e_rect');
    else if (ty.includes('slant')) need(false, 'sad_e_mix');
    else {
      [0, 1].forEach((i) => {
        if (ty[i] !== 'saddle') return;
        const r = saddle({ od, wall, od2: num(s['p' + i]),
          angle: num(s['q' + i] === '' ? 0 : s['q' + i]) });
        if (!r.ok) {
          r.errors.forEach((e) => err.push({ key: e.key,
            args: Object.assign({ n: i + 1 }, e.args) }));
        } else {
          sad[i] = r;
          info.saddles.push({ end: i, depth: r2(r.depth), gap: r2(r.gap),
            gapAt: r.gapAt });
        }
      });
      if (sad.every((x, i) => ty[i] !== 'saddle' || x)) {
        const dsum = sad.reduce((a, x) => a + (x ? x.depth : 0), 0);
        need(L - dsum > 1, 'sad_e_len', { depth: r2(dsum) });
      }
    }
  }
  if (err.length === 0) {
    const sh = D * (Math.tan(a0 * RAD) + Math.tan(a1 * RAD));
    need(L - sh > 0.5, 'sh_e_angle_len');
  }
  const holes = [];
  (s.holes || []).forEach((hl, i) => {
    const shape = hl.shape === 'square' || hl.shape === 'rect' ? hl.shape
      : 'circle';
    const d = num(hl.d);
    const b = shape === 'square' ? d : (shape === 'rect' ? num(hl.b) : d);
    const pos = num(hl.pos);
    const az = num(hl.azimuth === '' ? 0 : hl.azimuth);
    need(d > 0 && d < small - 1e-6, 'sh_e_hole_d', { n: i + 1 });
    if (shape !== 'circle') need(b > 0 && b < small - 1e-6, 'sh_e_hole_b',
      { n: i + 1 });
    need(pos - d / 2 >= 0 && pos + d / 2 <= L, 'sh_e_hole_pos',
      { n: i + 1 });
    if (sad[0]) need(pos - d / 2 >= sad[0].depth, 'sad_e_hole', { n: i + 1 });
    if (sad[1]) {
      need(pos + d / 2 <= L - sad[1].depth, 'sad_e_hole', { n: i + 1 });
    }
    const out = { d: r2(d), pos: r2(pos), azimuth: ((az % 360) + 360) % 360
      % (hl.through ? 180 : 360), through: !!hl.through };
    if (shape !== 'circle') {
      out.shape = 'rect';
      out.b = r2(b);
      if (shape === 'square') out.square = true;
    }
    holes.push(out);
  });
  if (err.length) return { rec: null, errors: err, info };
  holes.sort((x, y) => x.pos - y.pos || x.azimuth - y.azimuth);
  const slanted = a0 > 0 || a1 > 0;
  const short = slanted ? r2(L - D * (Math.tan(a0 * RAD)
    + Math.tan(a1 * RAD))) : null;
  const wall2 = r2(wall);
  const profile = Object.assign({ length: r2(L), lengthShort: short,
    ends: [0, 1].map((i) => (sad[i] ? { angle: 0, azimuth: az[i] % 360,
      saddle: { od2: num(s['p' + i]), angle: num(s['q' + i] === ''
        ? 0 : s['q' + i]), od: r2(od), wall: r2(wall) } }
      : { angle: i ? a1 : a0, azimuth: (i ? a1 : a0) > 0 ? az[i] % 360
        : 0 })), holes,
    uncertain: [] }, tube ? { od: r2(od), wall: wall2 }
    : { w: r2(w), h: r2(h), wall: wall2, rOuter: r2(rO),
      rInner: r2(Math.max(0, rO - wall)),
      sideAzimuth: s.across === 'h' ? 90 : 0 });
  const rec = { v: 1, type: 'profile', kind: s.kind, id: id || '',
    name: String(s.name).trim().replace(/[^\w.-]/g, '_').slice(0, 60),
    qty, material: String(s.material || '').trim(), profile,
    reserved: reservedProfileFields(), source: 'dimensions' };
  return { rec, errors: [], info };
}

const endType = (e) => (e.saddle ? 'saddle' : (e.angle > 0 ? 'slant'
  : 'straight'));

// a saved record -> the form fields (to change it)
export function shapeOf(rec) {
  const p = rec.profile;
  const t = (v) => (v === null || v === undefined ? '' : String(v));
  return { kind: rec.kind, name: rec.name, material: rec.material || '',
    qty: t(rec.qty), od: t(p.od), w: t(p.w), h: t(p.h), wall: t(p.wall),
    rOuter: p.rOuter ? t(p.rOuter) : '', length: t(p.length),
    a0: t(p.ends[0].angle || 0), a1: t(p.ends[1].angle || 0),
    t0: endType(p.ends[0]), t1: endType(p.ends[1]),
    z0: t(p.ends[0].azimuth || 0), z1: t(p.ends[1].azimuth || 0),
    p0: p.ends[0].saddle ? t(p.ends[0].saddle.od2) : '',
    p1: p.ends[1].saddle ? t(p.ends[1].saddle.od2) : '',
    q0: p.ends[0].saddle ? t(p.ends[0].saddle.angle) : '0',
    q1: p.ends[1].saddle ? t(p.ends[1].saddle.angle) : '0',
    across: (p.sideAzimuth || 0) >= 45 ? 'h' : 'w',
    holes: (p.holes || []).map((x) => ({ d: t(x.d), pos: t(x.pos),
      shape: x.shape === 'rect' ? (x.square ? 'square' : 'rect')
        : 'circle', b: x.b ? t(x.b) : t(x.d),
      azimuth: t(x.azimuth), through: !!x.through })) };
}
