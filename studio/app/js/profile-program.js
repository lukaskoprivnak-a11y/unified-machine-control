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
import { saddle, deepestAngle } from './profile-saddle.js';
import { rowFor } from './profile-torch.js';
import { setupOf, stagesOf } from './profile-sim.js';
import { tubeCut, tubeHole, tubeRectHole, rectHole, rectRectHole, rectCuts,
  turnRise, toProgram, PROGRAM_TYPE } from './profile-nc.js';

const RAD = Math.PI / 180;


// the end of a piece that has the slanted cut (1 = the far end)
function slantEnd(pr) {
  const e = pr.ends || [];
  return (e[0] && e[0].angle > ((e[1] && e[1].angle) || 0)) ? 0 : 1;
}

const norm360 = (a) => ((a % 360) + 360) % 360;
// a square or rectangular hole (b = the size across)
const isRect = (h) => h.shape === 'rect' && h.b > 0;

// The holes of one piece as operations: first the walls that face the
// torch at the start, then the walls on the other side (holes "through
// both walls"), the bar turns between the groups only, every group in the
// order of the position (back and forth). The frame of the piece is turned
// to the frame of the bar: a piece that lies reversed (the pair B of a
// slanted cut, or a piece with the slanted end at its start) is measured
// from the other end and its azimuths are mirrored.
// -> { ops, problems }
function holeOps(r, pr, c, start, X, kerf, feed, margin) {
  const holes = pr.holes || [];
  const out = { ops: [], problems: [] };
  if (!holes.length) return out;
  const slanted = (pr.ends || []).some((e) => (e.angle || 0) > 0);
  const se = slantEnd(pr);
  const turned = c.turn === 180;
  const reversed = turned !== (slanted && se === 0);
  const azp = slanted ? (((pr.ends || [])[se] || {}).azimuth || 0) : 0;
  const jobs = [];
  for (const h of holes) {
    const pos = reversed ? c.from - h.pos : start + h.pos;
    const base = reversed
      ? 2 * azp + (turned ? 180 : 0) - (h.azimuth || 0)
      : (h.azimuth || 0) + (turned ? 180 : 0);
    const walls = h.through ? [norm360(base), norm360(base + 180)]
      : [norm360(base)];
    walls.forEach((az, k) => jobs.push({ h, pos, az, second: k === 1 }));
  }
  if (r.kind === 'rect') {
    const side = pr.sideAzimuth || 0;
    const W = pr.w / 2;
    const H = pr.h / 2;
    const ro = Math.min(pr.rOuter || 0, W, H);
    for (const j of jobs) {
      // the hole axis is the normal of a flat wall: the azimuth in the
      // frame of the bar, the profile is turned by sideAzimuth
      const rel = j.az;
      const along = norm360(rel - side) % 180;      // 0: wall of w
      const near = (v) => Math.min(v, 180 - v) < 0.5;
      if (!near(along) && Math.abs(along - 90) > 0.5) {
        out.problems.push({ key: 'rect_hole_az', args: { label: c.label } });
        return { ops: [], problems: out.problems };
      }
      j.dist = near(along) ? W : H;
      j.flat = (near(along) ? pr.h : pr.w) - 2 * ro;
      if (Math.max(j.h.d, isRect(j.h) ? j.h.b : 0) > j.flat + 1e-6) {
        out.problems.push({ key: 'rect_hole_corner',
          args: { label: c.label } });
        return { ops: [], problems: out.problems };
      }
    }
  }
  // the groups by azimuth, the turn in the sense of A (azimuth grows)
  const azs = Array.from(new Set(jobs.map((j) => j.az))).sort((a, b) => a - b);
  const kids = azs.map((a) => jobs.filter((j) => j.az === a));
  // through holes: the first walls come first (in all groups), then the
  // other walls; a group that holds both kinds is split
  const order = [];
  for (const second of [false, true]) {
    kids.forEach((g) => {
      const part = g.filter((j) => j.second === second);
      if (part.length) order.push(part);
    });
  }
  order.forEach((g, gi) => {
    g.sort((a, b) => (gi % 2 ? b.pos - a.pos : a.pos - b.pos));
    for (const j of g) {
      const label = 'hole ' + c.label + (j.second ? ' (2)' : '');
      const aMach = 90 - j.az;
      if (r.kind === 'tube') {
        out.ops.push({ op: 'cut', feed, label, samples: isRect(j.h)
          ? tubeRectHole({ od: pr.od, d: j.h.d, b: j.h.b, xc: X(j.pos),
            a0: aMach, kerf })
          : tubeHole({ od: pr.od, d: j.h.d, xc: X(j.pos), a0: aMach,
            kerf }) });
      } else {
        const side = pr.sideAzimuth || 0;
        const ro = Math.min(pr.rOuter || 0, pr.w / 2, pr.h / 2);
        out.ops.push({ op: 'cut', feed, label,
          lift: turnRise(pr.w, pr.h, ro, aMach + side, margin, 180),
          samples: isRect(j.h)
            ? rectRectHole({ d: j.h.d, b: j.h.b, xc: X(j.pos),
              dist: j.dist, a: aMach, kerf })
            : rectHole({ d: j.h.d, xc: X(j.pos), dist: j.dist, a: aMach,
              kerf }) });
      }
    }
  });
  return out;
}

// the largest distance of the surface of the profile from its axis (mm):
// what the core needs for the guard of the torch
export function radiusOf(rec) {
  const p = rec.profile;
  if (rec.kind === 'tube') return p.od / 2;
  return Math.max(...section(p, rec.kind, 360).map(([y, z]) => Math.hypot(
    y, z)));
}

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
  if (!row) {
    problems.push({ key: 'no_torch_row', args: { name: rec.name || '',
      material: rec.material || '–', wall: p.wall } });
  }
  const feed = (row && Number(row.feed)) || o.feed;
  const kerf = (row && Number(row.kerf)) || 0;
  const height = (row && Number(row.height)) || o.standoff;
  const dir = o.side === 'left' ? -1 : 1;
  const st = stagesOf(bar, o.window);
  problems.push(...st.errors);
  const stages = [];
  for (const stage of st.stages) {
    if (opts && opts.only && opts.only !== stage.no) continue;
    const ops = [];
    const X = (b) => machineX(b, stage.s0, o, table, opts && opts.freeX);
    for (const ci of stage.cuts) {
      const c = bar.cuts[ci];
      // every operation of this cut of the plan knows it (the display of
      // the running cut)
      const mark = ops.length;
      const tag = () => ops.slice(mark).forEach((op) => { op.ci = ci; });
      const r = byId.get(c.part) || rec;
      const pr = r.profile;
      const sq = c.kind !== 'slant';
      const start = ci > 0 ? bar.cuts[ci - 1].to : 0;
      // the holes of the piece first
      if (c.part) {
        const hr = holeOps(r, pr, c, start, X, kerf, feed, o.lift);
        problems.push(...hr.problems);
        ops.push(...hr.ops);
      }
      // a saddle at an end of this cut: the piece on the left and the
      // piece on the right are cut by a pass of their own (the sliver of
      // the one stays on the other and is cut off by the second pass)
      const nextC = bar.cuts[ci + 1];
      const rightRec = nextC && nextC.part ? byId.get(nextC.part) : null;
      const endL = c.part && r.kind === 'tube' ? (pr.ends || [])[1] : null;
      const endR = rightRec && rightRec.kind === 'tube'
        ? (rightRec.profile.ends || [])[0] : null;
      if ((endL && endL.saddle) || (endR && endR.saddle)) {
        const turn0 = c.turn || 0;
        const pass = (pp, end, x0s, waste, label) => {
          const sad = end && end.saddle ? saddle({ od: pp.od, wall: pp.wall,
            od2: end.saddle.od2, angle: end.saddle.angle }) : null;
          if (sad && sad.ok) {
            const az = end.azimuth || 0;
            const psi0 = deepestAngle(sad) + az;
            return tubeCut({ od: pp.od, x0: x0s, waste, kerf, tan: 0,
              a0: 90 - psi0 + turn0, psi0, dir: 1,
              shiftFn: (psi) => sad.shift(psi - az) });
          }
          return tubeCut({ od: pp.od, x0: x0s, waste, kerf, tan: 0,
            a0: 90 + turn0 });
        };
        if (c.part) {
          ops.push({ op: 'cut', feed, label: (c.label || 'cut') + ' 1',
            samples: pass(pr, endL, X(c.from), dir) });
          if (c.label) ops.push({ op: 'piece', name: r.name || c.label });
        }
        ops.push({ op: 'cut', feed, label: (c.label || 'start') + ' 2',
          samples: pass((rightRec || r).profile, endR, X(c.to), -dir) });
        tag();
        continue;
      }
      // the separating cut
      const lead = !c.part;                  // squaring the start: waste low
      const waste = lead ? -dir : dir;
      const x0 = X(lead ? c.to : c.from);
      const turn = c.turn || 0;
      const se = slantEnd(pr);
      const end = (pr.ends || [])[se] || {};
      let samples;
      if (r.kind === 'tube') {
        const tan = sq ? 0 : Math.tan((c.angle || 0) * RAD);
        const az = (end.azimuth || 0);
        samples = tubeCut({ od: pr.od, x0, waste, kerf, tan,
          a0: 90 - az + turn });
      } else {
        const tan = sq ? 0 : Math.tan((c.angle || 0) * RAD);
        const pts = section(pr, r.kind, 360);
        const side = pr.sideAzimuth || 0;
        // the point of the section (frame of the bar: w along u) in the
        // frame of the profile (turned by sideAzimuth), where the angle
        // of the end and the holes are measured
        const sc = Math.cos(side * RAD);
        const sn = Math.sin(side * RAD);
        const shiftAt = tan ? (u, v) => endShift(
          { angle: c.angle, azimuth: end.azimuth }, pts,
          [u * sc - v * sn, u * sn + v * sc]) / tan : null;
        const cuts = rectCuts({ w: pr.w, h: pr.h, ro: pr.rOuter || 0, x0,
          waste, kerf, tan, mode: o.jokerMode, shiftAt, aOff: -side,
          margin: o.lift });
        cuts.forEach((k, i) => ops.push({ op: 'cut', feed, lift: k.lift,
          label: c.label + ' ' + (i + 1), samples: k.samples }));
        if (c.label) ops.push({ op: 'piece', name: r.name || c.label });
        tag();
        continue;
      }
      ops.push({ op: 'cut', feed, label: c.label || 'start', samples });
      if (c.label) ops.push({ op: 'piece', name: r.name || c.label });
      tag();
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
    const head = { type: PROGRAM_TYPE, kind, radius: radiusOf(rec), dims: kind === 'tube'
      ? { od: p.od, wall: p.wall } : { w: p.w, h: p.h, wall: p.wall,
        ro: p.rOuter || 0 },
    material: rec.material || '', stage: stage.no, stages: st.stages.length,
    push: stage.push, window: o.window, dry, mode: o.jokerMode,
    resume: skip || undefined };
    const text = toProgram(ops, { axisH: o.axisH, tableZ: o.tableZ,
      yAxis: o.yAxis, radius: radiusOf(rec), height, lift: o.lift,
      rapid: o.rapid, head, dry, limits: { yV: o.yV, yA: o.yA,
        zV: (o.zRpm / 60) * o.zPitch, zA: o.zA, aV: o.aV, aA: o.aA } });
    stages.push({ no: stage.no, push: stage.push, text,
      cuts: stage.cuts.map((i) => bar.cuts[i].label) });
  }
  return { stages, problems };
}

// the ranges of X, Y and Z of the programs (texts): { x: [min, max], ... }
export function rangeOf(texts) {
  const r = {};
  for (const text of texts) {
    for (const l of text.split('\n')) {
      if (!l.startsWith('CNC_PATH ')) continue;
      for (const kv of l.slice(9).split(' ')) {
        const [k, v] = kv.split('=');
        const key = k.toLowerCase();
        if (key !== 'x' && key !== 'y' && key !== 'z') continue;
        const n = Number(v);
        if (!r[key]) r[key] = [n, n];
        else {
          r[key][0] = Math.min(r[key][0], n);
          r[key][1] = Math.max(r[key][1], n);
        }
      }
    }
  }
  return r;
}
