// Unimo Studio CAM: simulation of burning profiles - stages (burn, push the
// bar inward, continue), the timeline, the state at a time, checks of the
// set-up. No DOM, unit tested. It only computes: nothing is sent to the
// machine.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Bar coordinates: x from the free end of the bar (as in the cutting plan).
// The bar lies along the machine X; its free end is over the table at
// `freeX`, the rest sticks out to the `side`. A stage burns every cut whose
// end lies within `window` of the free end, then the bar is pushed inward
// by the burned length, so that its new free end is where the old one was.
import { section, endShift } from './cam-bar.js';
import { rowFor } from './profile-torch.js';
import { cutPlan, moveTime, axisLimits } from './profile-path.js';

const RAD = Math.PI / 180;

export const SIM_DEFAULTS = { axisH: 150, tableZ: 0, yAxis: 0, window: 2500, side: 'right',
  clearance: 5, margin: 100, standoff: 3, rapid: 12000, pushSpeed: 6000,
  feed: 2000, pierce: 0.5, zTravel: 0, chuckBore: 0, chuckX: 0, chuckR: 0,
  gap: 25, xmax: 0,
  // the least X of the torch when the chuck is beyond X0 (0 = none)
  xmin: 0,
  // how a rectangular section is burned: 'walls' (default) | 'smooth'
  jokerMode: 'walls',
  // limits of the axes: ASSUMPTIONS until measured on the machine. Z: ball
  // screw 1605 (pitch 5 mm) and the motor speed give the speed; A (and A2)
  // in deg/s, Y, Z in mm/s
  yV: 200, yA: 3000, zPitch: 5, zRpm: 600, zA: 500, aV: 360, aA: 360,
  rMin: 3, lift: 25, slow: 50,
  // supports under the bar (X of the table and width, mm: "1200:60, 2200:60";
  // empty = none; the values are decided when the table is finished) and
  // the pause before a piece is separated (the torch is off)
  supports: '', hold: 0, holdTime: 4 };

// "1200:60, 2200:60" -> [{x, w}] (bad parts are left out)
export function parseSupports(str) {
  const out = [];
  for (const part of String(str || '').split(/[,;]/)) {
    const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*[:x×]\s*(\d+(?:[.,]\d+)?)\s*$/
      .exec(part);
    if (m) out.push({ x: Number(m[1].replace(',', '.')),
      w: Number(m[2].replace(',', '.')) });
  }
  return out;
}

export function setupOf(v) {
  return Object.assign({}, SIM_DEFAULTS, v || {});
}

// ---- stages --------------------------------------------------------------
// -> { stages: [{no, from, to, cuts: [bar cut indexes], s0, push}],
//      errors: [{key, args}] }
export function stagesOf(bar, window) {
  const cuts = bar.cuts;
  const stages = [];
  const errors = [];
  let s = 0;
  let i = 0;
  while (i < cuts.length) {
    const first = i;
    while (i < cuts.length && cuts[i].to <= s + window + 1e-9) i++;
    if (i === first) {
      const c = cuts[i];
      errors.push({ key: 'sim_e_window', args: { label: c.label || '0',
        need: c.to - s, window } });
      break;
    }
    const last = cuts[i - 1];
    // a stage ends with the bar pushed to the end of its last cut
    const push = i < cuts.length ? last.to - s : 0;
    stages.push({ no: stages.length + 1, from: first, to: i - 1, s0: s,
      cuts: cuts.slice(first, i).map((c, k) => first + k), push,
      end: last.to });
    s = last.to;
  }
  return { stages, errors };
}

// ---- the section at a rotation ---------------------------------------------
// distance from the axis of the section boundary in the direction alpha
// (deg, in the frame of the section)
export function radiusAt(pts, alpha) {
  const dx = Math.cos(alpha * RAD);
  const dy = Math.sin(alpha * RAD);
  let best = 0;
  const m = pts.length;
  for (let i = 0; i < m; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % m];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = (a[0] * ey - a[1] * ex) / den;
    const u = (a[0] * dy - a[1] * dx) / den;
    if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9) best = Math.max(best, t);
  }
  return best;
}

export function maxRadius(pts) {
  return Math.max(...pts.map((p) => Math.hypot(p[0], p[1])));
}

// ---- timeline ---------------------------------------------------------------
function perimeter(pts) {
  let l = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    l += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return l;
}

// opts: setup (setupOf), rows (torch parameters), recs (profile records)
// -> { segs, total, stages, errors, cuts: [{i, label, ...}] }
export function timeline(bar, recs, opts) {
  const o = setupOf(opts && opts.setup);
  const rows = (opts && opts.rows) || [];
  const byId = new Map(recs.map((r) => [r.id, r]));
  const st = stagesOf(bar, o.window);
  const segs = [];
  const cutInfo = {};
  let t = 0;
  let torch = 0;                   // bar position of the torch (relative)
  const add = (seg) => {
    seg.t0 = t;
    t += seg.dur;
    seg.t1 = t;
    segs.push(seg);
  };
  const first = recs[0];
  for (const stg of st.stages) {
    for (const ci of stg.cuts) {
      const c = bar.cuts[ci];
      const rec = byId.get(c.part) || first;
      const pr = rec.profile;
      const pts = section(pr, rec.kind, 72);
      const row = rowFor(rows, rec.material, pr.wall);
      const feed = row ? row.feed : o.feed;
      const pierce = row ? row.pierce : o.pierce;
      const tilt = Math.tan((c.angle || 0) * RAD);
      const slant = Math.sqrt(1 + tilt * tilt);
      const x = c.from + c.width / 2;
      const dist = Math.abs(x - torch);
      add({ type: 'rapid', stage: stg.no, cut: ci, dur: dist / (o.rapid / 60)
        + 0.2, x0: torch, x1: x });
      torch = x;
      // how the torch and the axes go round the section (speed model)
      const pl = cutPlan(pr, rec.kind, o.jokerMode, Object.assign({}, o,
        { pierce }), feed / 60, slant);
      cutInfo[ci] = { minK: pl.minK, by: pl.by, mode: pl.mode,
        feed: feed, dur: pl.dur, rec: rec.id };
      pl.parts.forEach((p, k) => {
        if (o.hold && k === pl.parts.length - 1) {
          // before the piece is separated: the torch is off, the operator
          // secures the piece, then the cut goes on
          add({ type: 'hold', stage: stg.no, cut: ci, dur: o.holdTime, x0: x,
            x1: x, pt: p.samples[0] });
          add({ type: 'pierce', stage: stg.no, cut: ci, dur: pierce, x0: x,
            x1: x, pt: p.samples[0] });
        } else if (k === 0 || pl.mode === 'walls') {
          add({ type: 'pierce', stage: stg.no, cut: ci, dur: pierce, x0: x,
            x1: x, pt: p.samples[0] });
        }
        add({ type: 'burn', stage: stg.no, cut: ci, dur: p.dur, x0: x, x1: x,
          samples: p.samples, k: p.k, by: p.by, v: p.v * 60, feed,
          last: k === pl.parts.length - 1 });
        if (pl.mode === 'walls' && k < pl.parts.length - 1) {
          const nx = pl.parts[k + 1].samples[0];
          add({ type: 'turn', stage: stg.no, cut: ci, dur: pl.turn, x0: x,
            x1: x, from: p.samples[p.samples.length - 1], to: nx,
            lift: pl.turnLift });
        }
      });
    }
    if (stg.push > 0) {
      add({ type: 'push', stage: stg.no, cut: -1, dur: stg.push
        / (o.pushSpeed / 60) + 1, push: stg.push, s0: stg.end - stg.push,
      s1: stg.end });
    }
  }
  return { segs, total: t, stages: st.stages, errors: st.errors, setup: o,
    cutInfo };
}

// the state at time T (s)
export function stateAt(tl, bar, recs, T) {
  const o = tl.setup;
  const time = Math.max(0, Math.min(tl.total, T));
  const seg = tl.segs.find((x) => time >= x.t0 && time < x.t1)
    || tl.segs[tl.segs.length - 1];
  const out = { time, seg, stage: seg ? seg.stage : 0, s: 0, phi: 0,
    burned: [], burning: -1, xb: 0, phase: seg ? seg.type : 'idle',
    zLift: 0, ty: 0, torchOn: false, speed: null };
  if (!seg) return out;
  const f = seg.dur > 0 ? (time - seg.t0) / seg.dur : 1;
  const byId = new Map(recs.map((r) => [r.id, r]));
  // the burned cuts: every earlier segment of type burn
  for (const sg of tl.segs) {
    if (sg.type === 'burn' && sg.last && sg.t1 <= time + 1e-9 && sg !== seg) {
      out.burned.push(sg.cut);
    }
  }
  const pushes = tl.segs.filter((x) => x.type === 'push' && x.t1
    <= time + 1e-9 && x !== seg);
  out.s = pushes.length ? pushes[pushes.length - 1].s1 : 0;
  if (seg.type === 'push') out.s = seg.s0 + (seg.s1 - seg.s0) * f;
  const c = seg.cut >= 0 ? bar.cuts[seg.cut] : null;
  const rec = c ? (byId.get(c.part) || recs[0]) : recs[0];
  out.xb = seg.type === 'rapid' ? seg.x0 + (seg.x1 - seg.x0) * f
    : (seg.x1 !== undefined ? seg.x1 : out.s);
  if (c && (seg.type === 'burn' || seg.type === 'pierce'
      || seg.type === 'turn' || seg.type === 'hold')) {
    let pt;
    if (seg.type === 'burn') {
      pt = sample(seg.samples, f);
      out.burning = seg.cut;
      out.torchOn = true;
      out.speed = { v: seg.v, pct: Math.round(100 * seg.k), by: seg.by,
        feed: seg.feed };
    } else if (seg.type === 'pierce') {
      pt = seg.pt;
      out.torchOn = true;
    } else if (seg.type === 'hold') {
      pt = seg.pt;
    } else {
      // the torch is out: up, A turns, down
      pt = sample([seg.from, seg.to], f);
      const up = f < 0.25 ? f / 0.25 : f > 0.75 ? (1 - f) / 0.25 : 1;
      pt = [pt[0], pt[1], pt[2] + seg.lift * up];
    }
    out.phi = pt[0];
    out.ty = pt[1];
    out.zLift = pt[2];
    if (c.angle) {
      // the cut plane is slanted: the torch follows it while the bar turns
      const pr = rec.profile;
      const pts = section(pr, rec.kind, 120);
      const end = { angle: c.angle, azimuth: 0 };
      const ph = pt[0] * RAD;
      const qu = pt[1] * Math.cos(ph) + pt[2] * Math.sin(ph);
      const qv = -pt[1] * Math.sin(ph) + pt[2] * Math.cos(ph);
      out.xb -= endShift(end, pts, [qu, qv]) - Math.tan(c.angle * RAD)
        * across(pts) / 2;
    }
  } else if (rec) {
    out.zLift = 0;
  }
  out.rec = rec;
  void o;
  return out;
}

// a point of a list of samples at the fraction f (0..1) of its length
function sample(list, f) {
  const n = list.length - 1;
  const x = Math.max(0, Math.min(1, f)) * n;
  const i = Math.min(n - 1, Math.floor(x));
  const r = x - i;
  const a = list[i];
  const b = list[i + 1];
  return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r,
    a[2] + (b[2] - a[2]) * r];
}

function across(pts) {
  const xs = pts.map((p) => p[0]);
  return Math.max(...xs) - Math.min(...xs);
}

// ---- checks of the set-up ----------------------------------------------------
// table: {x, y} from the machine configuration (0 = unknown); recs: records
// on the bar. -> [{key, args}]
export function checkSetup(setup, table, recs, bar) {
  const o = setupOf(setup);
  const out = [];
  let rmax = 0;
  for (const rec of recs) {
    const pts = section(rec.profile, rec.kind, 120);
    rmax = Math.max(rmax, maxRadius(pts));
  }
  if (o.axisH - rmax < o.clearance) {
    out.push({ key: 'sim_w_table', args: { axis: o.axisH, r: rmax,
      c: o.clearance } });
  }
  if (table && table.y > 0) {
    const y0 = o.y === undefined ? table.y / 2 : o.y;
    if (y0 - rmax < 0 || y0 + rmax > table.y) {
      out.push({ key: 'sim_w_y', args: { y: y0, r: rmax, w: table.y } });
    }
  }
  // the torch reaches o.xmax (the machine), else the work area
  const reachX = o.xmax > 0 ? o.xmax : (table && table.x) || 0;
  if (o.side === 'left') {
    // the chuck is beyond X0: the free end is at the far side and the
    // torch reaches down to xmin
    const free = ((table && table.x) || 0) - o.margin - Math.max(0, o.xmin);
    if (table && table.x > 0 && o.window > free + 1e-9) {
      out.push({ key: 'sim_w_window', args: { w: o.window,
        x: Math.max(0, free) } });
    }
  } else if (reachX > 0 && o.margin + o.window > reachX + 1e-9) {
    out.push({ key: 'sim_w_window', args: { w: o.window,
      x: reachX - o.margin } });
  }
  if (o.zTravel > 0 && o.axisH + rmax + o.standoff > o.zTravel) {
    out.push({ key: 'sim_w_z', args: { need: o.axisH + rmax + o.standoff,
      z: o.zTravel } });
  }
  if (bar) {
    const st = stagesOf(bar, o.window);
    for (const e of st.errors) out.push(e);
  }
  return out;
}

// A warning when an axis cannot keep up and the real speed along the
// surface falls under `slow` % of the wanted one (one for the worst cut)
export function speedWarnings(tl, setup) {
  const o = setupOf(setup);
  let worst = null;
  for (const info of Object.values(tl.cutInfo || {})) {
    if (!worst || info.minK < worst.minK) worst = info;
  }
  if (!worst || worst.minK * 100 >= o.slow - 1e-9) return [];
  return [{ key: o.jokerMode === 'walls' ? 'sim_w_slow_w' : 'sim_w_slow',
    args: { pct: Math.round(worst.minK * 100), by: worst.by,
      v: Math.round(worst.feed * worst.minK), feed: worst.feed,
      slow: o.slow } }];
}

// The cuts that pass through a support: [{cut, x, support}] (x = X of the
// cut on the table). The torch does not cut through a support.
// xf0/dir: where the free end of the bar is and to which side it lies.
export function supportHits(tl, bar, setup, table) {
  const o = setupOf(setup);
  const sup = parseSupports(o.supports);
  if (!sup.length) return [];
  const dir = o.side === 'left' ? -1 : 1;
  const xf0 = dir > 0 ? o.margin : ((table && table.x) || 0) - o.margin;
  const out = [];
  for (const stg of tl.stages) {
    for (const ci of stg.cuts) {
      const c = bar.cuts[ci];
      const world = xf0 + dir * (c.from + c.width / 2 - stg.s0);
      for (const sp of sup) {
        // the kerf and the torch reach: half a support and half the cut
        if (Math.abs(world - sp.x) < sp.w / 2 + c.width / 2) {
          out.push({ cut: ci, x: world, support: sp });
        }
      }
    }
  }
  return out;
}
