// Unimo Studio CAM: the programs of one bar - one program per stage (the
// bar is pushed by hand between the stages). No DOM, unit tested.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// A program carries the header "; UNIMO-PROFILE {json}" (type "profile",
// kind, dimensions, material, stage, number of stages, the push before the
// next stage, dry run). The server starts it only in the work mode
// Profile and refuses a program of another profile (see studio_access.py).
// Order in a stage: the holes of a piece first, then the separation of the
// piece, in the order of the cutting plan.
import { section, endShift } from './cam-bar.js';
import { rowFor } from './profile-torch.js';
import { setupOf, stagesOf } from './profile-sim.js';
import { tubeCut, tubeHole, rectCuts, toProgram, PROGRAM_TYPE }
  from './profile-nc.js';

const RAD = Math.PI / 180;

// the machine X of the bar position b (mm from the free end) in a stage
// that started at s0: the free end of the bar is over the table at xf0
export function machineX(b, s0, o, table, freeX) {
  const dir = o.side === 'left' ? -1 : 1;
  const xf0 = freeX !== undefined && freeX !== null ? freeX
    : (dir > 0 ? o.margin : (table || 0) - o.margin);
  return xf0 + dir * (b - s0);
}

// -> { head, stages: [{no, push, text, cuts: [labels]}], problems }
// opts: { setup, rows, table: X size of the table, dry, feedScale }
export function buildBarPrograms(bar, recs, opts) {
  const o = setupOf(opts && opts.setup);
  const byId = new Map(recs.map((r) => [r.id, r]));
  const table = (opts && opts.table) || 0;
  const dry = !!(opts && opts.dry);
  const problems = [];
  const first = byId.get(bar.cuts.find((c) => c.part).part);
  const rec = first || recs[0];
  const kind = rec.kind;
  const p = rec.profile;
  const row = rowFor((opts && opts.rows) || [], rec.material, p.wall);
  if (!row) problems.push({ key: 'no_torch_row' });
  const feed = (row && Number(row.feed)) || o.feed;
  const kerf = (row && Number(row.kerf)) || 0;
  const height = (row && Number(row.height)) || o.standoff;
  const dir = o.side === 'left' ? -1 : 1;
  const st = stagesOf(bar, o.window);
  problems.push(...st.errors);
  const pts = section(p, kind, 360);
  const stages = [];
  for (const stage of st.stages) {
    if (opts && opts.only && opts.only !== stage.no) continue;
    const ops = [];
    const X = (b) => machineX(b, stage.s0, o, table, opts && opts.freeX);
    for (const ci of stage.cuts) {
      const c = bar.cuts[ci];
      const r = byId.get(c.part) || rec;
      const pr = r.profile;
      const sq = c.kind !== 'slant';
      const start = ci > 0 ? bar.cuts[ci - 1].to : 0;
      // the holes of the piece first (tube: in the wall facing the torch)
      if (r.kind === 'tube' && c.part) {
        const flipped = c.turn === 180;
        for (const h of pr.holes || []) {
          const pos = flipped ? c.from - h.pos : start + h.pos;
          ops.push({ op: 'cut', feed, label: 'hole ' + c.label,
            samples: tubeHole({ od: pr.od, d: h.d, xc: X(pos),
              a0: 90 - (h.azimuth || 0), kerf }) });
        }
      } else if (c.part && (pr.holes || []).length) {
        problems.push({ key: 'rect_holes', args: { label: c.label } });
      }
      // the separating cut
      const lead = !c.part;                  // squaring the start: waste low
      const waste = lead ? -dir : dir;
      const x0 = X(lead ? c.to : c.from);
      const turn = c.turn || 0;
      const end = (pr.ends || [])[0] || {};
      let samples;
      let lift = 0;
      if (r.kind === 'tube') {
        const tan = sq ? 0 : Math.tan((c.angle || 0) * RAD);
        const az = (end.azimuth || 0);
        samples = tubeCut({ od: pr.od, x0, waste, kerf, tan,
          a0: 90 - az + turn });
      } else {
        const tan = sq ? 0 : Math.tan((c.angle || 0) * RAD);
        const shiftAt = tan ? (u, v) => endShift(
          { angle: c.angle, azimuth: end.azimuth }, pts, [u, v]) / tan : null;
        const cuts = rectCuts({ w: pr.w, h: pr.h, ro: pr.rOuter || 0, x0,
          waste, kerf, tan, mode: o.jokerMode, shiftAt });
        cuts.forEach((k, i) => ops.push({ op: 'cut', feed, lift: k.lift,
          label: c.label + ' ' + (i + 1), samples: k.samples }));
        if (c.label) ops.push({ op: 'piece', name: r.name || c.label });
        continue;
      }
      void lift;
      ops.push({ op: 'cut', feed, label: c.label || 'start', samples });
      if (c.label) ops.push({ op: 'piece', name: r.name || c.label });
    }
    // continue from the start of an interrupted operation
    const skip = Math.max(0, (opts && opts.resumeOp) || 0);
    let cutNo = 0;
    const kept = ops.filter((op) => {
      if (op.op === 'cut') { cutNo += 1; return cutNo > skip; }
      return cutNo > skip;      // a piece of a cut that was burned
    });
    ops.length = 0;
    ops.push(...kept);
    const head = { type: PROGRAM_TYPE, kind, dims: kind === 'tube'
      ? { od: p.od, wall: p.wall } : { w: p.w, h: p.h, wall: p.wall,
        ro: p.rOuter || 0 },
    material: rec.material || '', stage: stage.no, stages: st.stages.length,
    push: stage.push, window: o.window, dry, mode: o.jokerMode,
    resume: skip || undefined };
    const text = toProgram(ops, { axisH: o.axisH, height, lift: o.lift,
      rapid: o.rapid, head, dry, limits: { yV: o.yV, yA: o.yA,
        zV: (o.zRpm / 60) * o.zPitch, zA: o.zA, aV: o.aV, aA: o.aA } });
    stages.push({ no: stage.no, push: stage.push, text,
      cuts: stage.cuts.map((i) => bar.cuts[i].label) });
  }
  return { stages, problems };
}
