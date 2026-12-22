// Unimo Studio: G-code parser for the preview
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Turns a program into flat XY segments with the byte offset of the line
// that produced them, cut/rapid flags, parts (one part = one tool-on
// period, M3..M5) and what the time estimate (job-time.js) needs.
import { jobTime, machineParams } from './job-time.js';

const ARC_MAX_SEG = 1.0;     // mm, chord length of arc segments
const MM_PER_IN = 25.4;

function words(line) {
  // Strip comments: (...) and ;...
  const code = line.replace(/\([^)]*\)/g, ' ').replace(/;.*$/, '')
    .toUpperCase();
  const out = {};
  const re = /([A-Z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g;
  let m;
  const g = [];
  const mc = [];
  while ((m = re.exec(code)) !== null) {
    const v = parseFloat(m[2]);
    if (m[1] === 'G') g.push(v);
    else if (m[1] === 'M') mc.push(v);
    else out[m[1]] = v;
  }
  out.G = g;
  out.M = mc;
  return out;
}

export function parse(text, opts) {
  // opts: {machine, tool} of job-time.js, printer: G0 has a feed too
  const o = opts || {};
  const cap = 1 << 16;
  let n = 0;
  let seg = new Float32Array(cap * 4);
  let segOff = new Uint32Array(cap);
  let segCut = new Uint8Array(cap);
  let segLen = new Float32Array(cap);
  let segDz = new Float32Array(cap);
  let segFeed = new Float32Array(cap);    // see jobTime()
  const events = [];
  let feedOld = false;                    // no F since the last M3
  let segPart = new Int32Array(cap);
  let segZ = new Float32Array(cap * 2);   // z0, z1 per segment
  const lineStarts = [];
  const parts = [];
  let x = 0;
  let y = 0;
  let z = 0;
  let za = 0;              // Z at the start and end of the current move
  let zb = 0;
  let abs = true;
  let scale = 1;
  let motion = 0;
  let feed = 1000 / 60;    // mm/s
  let toolOn = false;
  let part = -1;
  let cutLen = 0;
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const zRange = [Infinity, -Infinity];

  function grow() {
    const c = seg.length / 4 * 2;
    const g = (A, k) => { const b = new A.constructor(c * k); b.set(A);
                          return b; };
    seg = g(seg, 4); segOff = g(segOff, 1); segCut = g(segCut, 1);
    segLen = g(segLen, 1); segDz = g(segDz, 1); segFeed = g(segFeed, 1);
    segPart = g(segPart, 1); segZ = g(segZ, 2);
  }

  // f0, f1: fraction of the move at the segment ends (Z of helices)
  function add(x0, y0, x1, y1, off, cut, f0, f1) {
    if (n * 4 >= seg.length) grow();
    seg[n * 4] = x0; seg[n * 4 + 1] = y0;
    seg[n * 4 + 2] = x1; seg[n * 4 + 3] = y1;
    const z0 = za + (zb - za) * (f0 === undefined ? 0 : f0);
    const z1 = za + (zb - za) * (f1 === undefined ? 1 : f1);
    segZ[n * 2] = z0;
    segZ[n * 2 + 1] = z1;
    for (const v of [z0, z1]) {
      if (v < zRange[0]) zRange[0] = v;
      if (v > zRange[1]) zRange[1] = v;
    }
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    segOff[n] = off;
    segCut[n] = cut ? 1 : 0;
    segLen[n] = len;
    segDz[n] = z1 - z0;
    segFeed[n] = motion === 0 && !o.printer ? 0 : feedOld ? -feed : feed;
    segPart[n] = cut ? part : -1;
    if (cut) {
      cutLen += len;
      if (part >= 0) parts[part].len += len;
    }
    for (const [px, py] of [[x0, y0], [x1, y1]]) {
      if (px < bounds[0]) bounds[0] = px;
      if (py < bounds[1]) bounds[1] = py;
      if (px > bounds[2]) bounds[2] = px;
      if (py > bounds[3]) bounds[3] = py;
    }
    n++;
  }

  function startPart() {
    part = parts.length;
    parts.push({ first: n, last: n - 1, len: 0,
                 minX: Infinity, minY: Infinity, maxX: -Infinity,
                 maxY: -Infinity });
  }

  const enc = new TextEncoder();
  let off = 0;
  const lines = text.split('\n');
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    lineStarts.push(off);
    const bytes = /[^\x00-\x7f]/.test(line) ? enc.encode(line).length
      : line.length;
    const lineEnd = off + bytes + 1;
    const w = words(line);
    for (const g of w.G) {
      if (g === 90) abs = true;
      else if (g === 91) abs = false;
      else if (g === 20) scale = MM_PER_IN;
      else if (g === 21) scale = 1;
      else if (g === 0 || g === 1 || g === 2 || g === 3) motion = g;
    }
    for (const m of w.M) {
      if (m === 3 || m === 4) {
        if (!toolOn) {
          startPart();
          events.push({ at: n, type: 'on', x, y });
          feedOld = true;
        }
        toolOn = true;
      } else if (m === 5 || m === 2 || m === 30) {
        if (toolOn) events.push({ at: n, type: 'off' });
        toolOn = false;
      }
    }
    if (w.F !== undefined) {
      feed = Math.max(0.1, w.F * scale / 60);
      feedOld = false;
    }
    if (w.G.includes(4)) {
      // seconds in a CNC program (cnc_program.py), ms for a 3D printer
      const sec = w.P !== undefined ? (o.printer ? w.P / 1000 : w.P)
        : w.S !== undefined && o.printer ? w.S : w.X || 0;
      if (sec > 0) events.push({ at: n, type: 'dwell', sec });
      off = lineEnd;
      continue;
    }
    if (w.Z !== undefined && w.G.some((g) => g === 31
                                      || Math.floor(g) === 38)) {
      // A probe: ends on the sheet, where the program expects its Z0
      if (z > 0) events.push({ at: n, type: 'probe', z, speed: feed });
      z = Math.min(z, 0);
      off = lineEnd;
      continue;
    }
    const moves = w.X !== undefined || w.Y !== undefined
      || w.Z !== undefined;
    const isMoveG = w.G.some((g) => g <= 3 && g >= 0) || moves;
    if (moves && isMoveG && !w.G.some((g) => g === 92 || g === 10
                                       || g === 28 || g === 53)) {
      let nx = x;
      let ny = y;
      if (w.X !== undefined) nx = abs ? w.X * scale : x + w.X * scale;
      if (w.Y !== undefined) ny = abs ? w.Y * scale : y + w.Y * scale;
      let nz = z;
      if (w.Z !== undefined) nz = abs ? w.Z * scale : z + w.Z * scale;
      za = z;
      zb = nz;
      const cut = motion !== 0 && toolOn;
      if (cut && part < 0) startPart();
      if (motion === 2 || motion === 3) {
        arc(x, y, nx, ny, w, motion === 2, lineEnd, cut);
      } else if (nx !== x || ny !== y || nz !== z) {
        add(x, y, nx, ny, lineEnd, cut);
      }
      x = nx;
      y = ny;
      z = nz;
    }
    off = lineEnd;
  }

  function arc(x0, y0, x1, y1, w, cw, o, cut) {
    let cx;
    let cy;
    if (w.R !== undefined) {
      const r = w.R * scale;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const d = Math.hypot(dx, dy);
      if (!d || Math.abs(r) < d / 2) { add(x0, y0, x1, y1, o, cut); return; }
      const h = Math.sqrt(r * r - d * d / 4) * ((cw === (r > 0)) ? 1 : -1);
      cx = x0 + dx / 2 + h * dy / d;
      cy = y0 + dy / 2 - h * dx / d;
    } else {
      cx = x0 + (w.I || 0) * scale;
      cy = y0 + (w.J || 0) * scale;
    }
    const r = Math.hypot(x0 - cx, y0 - cy);
    let a0 = Math.atan2(y0 - cy, x0 - cx);
    let a1 = Math.atan2(y1 - cy, x1 - cx);
    let sweep = a1 - a0;
    if (cw && sweep >= 0) sweep -= 2 * Math.PI;
    if (!cw && sweep <= 0) sweep += 2 * Math.PI;
    const steps = Math.max(2, Math.ceil(Math.abs(sweep) * r / ARC_MAX_SEG));
    let px = x0;
    let py = y0;
    for (let i = 1; i <= steps; i++) {
      const a = a0 + sweep * i / steps;
      const qx = i === steps ? x1 : cx + r * Math.cos(a);
      const qy = i === steps ? y1 : cy + r * Math.sin(a);
      add(px, py, qx, qy, o, cut, (i - 1) / steps, i / steps);
      px = qx;
      py = qy;
    }
  }

  // Part extents and last segment
  for (let i = 0; i < n; i++) {
    const p = segPart[i];
    if (p < 0) continue;
    const pt = parts[p];
    pt.last = i;
    for (let k = 0; k < 4; k += 2) {
      const px = seg[i * 4 + k];
      const py = seg[i * 4 + k + 1];
      if (px < pt.minX) pt.minX = px;
      if (py < pt.minY) pt.minY = py;
      if (px > pt.maxX) pt.maxX = px;
      if (py > pt.maxY) pt.maxY = py;
    }
  }
  const raw = { n, seg, dz: segDz, len: segLen, feed: segFeed, cut: segCut,
    events };
  const prog = {
    n, seg, segOff, segCut, segPart, raw,
    parts: parts.filter((p) => p.last >= p.first),
    lines, lineStarts, cutLen,
    bounds: n ? bounds : null,
    segZ, zRange: n ? zRange : [0, 0],
  };
  setTiming(prog, o.machine || machineParams(), o.tool || null);
  return prog;
}

// (Re)computes the times, also after a change of the torch parameters
export function setTiming(prog, machine, tool) {
  prog.time = jobTime(prog.raw, machine, tool);
  prog.totalTime = prog.time.total;
}

// How much of the segment i lies behind the tool (0..1)
export function segDone(prog, i, x, y) {
  const s = prog.seg;
  const dx = s[i * 4 + 2] - s[i * 4];
  const dy = s[i * 4 + 3] - s[i * 4 + 1];
  const d = dx * dx + dy * dy;
  if (!(d > 0)) return 0;
  return Math.min(1, Math.max(0, ((x - s[i * 4]) * dx
    + (y - s[i * 4 + 1]) * dy) / d));
}

// Index of the first segment whose line ends after byte offset pos
export function segAt(prog, pos) {
  let lo = 0;
  let hi = prog.n;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (prog.segOff[mid] <= pos) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Line index containing byte offset pos
export function lineAt(prog, pos) {
  const s = prog.lineStarts;
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// Segment near index k (searching back from the read-ahead position) that
// lies closest to the tool position.
export function segNear(prog, k, x, y, back) {
  // an arc is one line with many segments: all of them can be running
  let last = Math.min(k, prog.n - 1);
  while (last + 1 < prog.n && prog.segOff[last + 1] === prog.segOff[k]) {
    last += 1;
  }
  let best = last;
  let bestD = Infinity;
  for (let i = last; i >= 0 && i >= k - back; i--) {
    const d = distToSeg(prog.seg, i, x, y);
    if (d < bestD - 1e-6) { bestD = d; best = i; }
  }
  return { index: best, dist: bestD };
}

function distToSeg(s, i, x, y) {
  const x0 = s[i * 4];
  const y0 = s[i * 4 + 1];
  const dx = s[i * 4 + 2] - x0;
  const dy = s[i * 4 + 3] - y0;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((x - x0) * dx + (y - y0) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x0 + t * dx - x, y0 + t * dy - y);
}
