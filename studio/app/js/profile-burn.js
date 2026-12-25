// Unimo Studio: burning a bar by stages (the controller). No DOM, unit
// tested with a fake machine. It prepares the check list before the START,
// sends the program of one stage at a time, waits for the end of it, tells
// how far to push the bar by hand, waits for the confirmation, finds the new
// end of the bar by touch, levels a joker (two touches) and goes on.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The server is the judge of what may start (work mode, real machine,
// permissions); this module only keeps the order of the steps.

// io: { upload(name, text), start(name), gcode(script), history(prepare) }
// builder(stage, o) -> { text, push, cuts, labels } where o = { dry,
//   freeX, resumeOp }; nStages: number of stages
export const PHASES = ['idle', 'ready', 'burning', 'push', 'touch',
  'level', 'interrupted', 'done'];

// the list of what must be right before START; each item { key, ok, args }
// s: { material, homed: {x, y, z}, aZeroed, heightTouched, kind,
//      leveled, setupErrors: [{key, args}], rangeErrors: [...] }
export function preChecks(s) {
  const out = [];
  const add = (key, ok, args) => out.push({ key, ok: !!ok, args: args || {} });
  add('chk_material', s.material);
  add('chk_homed', s.homed && s.homed.x && s.homed.y && s.homed.z);
  add('chk_a_zero', s.aZeroed);
  add('chk_height', s.heightTouched);
  if (s.kind === 'rect') add('chk_leveled', s.leveled);
  for (const e of (s.setupErrors || [])) add(e.key, false, e.args);
  for (const e of (s.rangeErrors || [])) add(e.key, false, e.args);
  return out;
}

export const checksOk = (list) => list.every((c) => c.ok);

// The lines that find the height of the bar by a touch (and, for a joker,
// level it from two touches). The torch goes to the clear height first
// and moves over the bar in MACHINE coordinates (G53): a work offset must
// not move it. o: { kind, radius, ph (the height of the top wall over the
// whole axis = twice the distance of the wall from the axis), axisZ (the
// machine Z of the axis), x, y (over the bar), clear (the lowest Z above
// the bar), flat (the width of the flat top wall), sim (a virtual bar),
// level }
export function measureLines(o) {
  const f = (v) => (Math.round(v * 1000) / 1000).toString();
  const top = o.axisZ + o.ph / 2;
  const dist = Math.min(400, Math.max(10, o.clear - top + 20));
  const lines = ['CNC_AXIS_PROFILE AXIS=a RADIUS=' + f(o.radius)];
  if (o.sim) {
    lines.push('SIM_PROFILE AXIS=a Y=' + f(o.y) + ' Z=' + f(top)
      + ' TILT=0 WIDTH=' + f(Math.max(10, o.flat || 40)));
  }
  lines.push('G53 G0 Z' + f(o.clear));
  // the flat top wall of a joker is touched at A = 0 (the nearest turn:
  // the bar is not unwound)
  if (o.kind === 'rect') {
    lines.push('CNC_AXIS_GOTO AXIS=a POS='
      + f(Math.round((o.a || 0) / 360) * 360));
  }
  lines.push('G53 G0 X' + f(o.x) + ' Y' + f(o.y));
  lines.push('CNC_AXIS_TOUCH AXIS=a MODE=axis PROFILE_H=' + f(o.ph)
    + ' DIST=' + f(dist));
  if (o.level && o.kind === 'rect') {
    const dy = Math.max(3, 0.3 * (o.flat || 40));
    lines.push('G53 G0 Y' + f(o.y - dy));
    lines.push('CNC_AXIS_TOUCH AXIS=a MODE=align1 DIST=' + f(dist));
    lines.push('G53 G0 Y' + f(o.y + dy));
    lines.push('CNC_AXIS_TOUCH AXIS=a MODE=align2 DIST=' + f(dist));
    lines.push('CNC_AXIS_ALIGN AXIS=a APPLY=1');
    lines.push('G53 G0 Y' + f(o.y));
  }
  return lines;
}

export class ProfileBurn {
  constructor(io, nStages, builder, opts) {
    this.io = io;
    this.n = nStages;
    this.builder = builder;
    this.o = Object.assign({ base: 'profil', kind: 'tube' }, opts);
    this.phase = 'idle';
    this.stage = 1;
    this.dry = false;
    this.freeX = null;
    this.cur = null;            // the program that runs: {name, ...}
    this.err = '';
    this.log = [];
  }

  name(stage, dry, resume) {
    return this.o.base + (dry ? '_dry' : '') + '_s' + stage
      + (resume ? '_r' + resume : '') + '.nc';
  }

  // a new program is offered a dry run first
  offerDry() { return this.phase === 'idle' && !this.dryDone; }

  async startStage(dry, resumeOp) {
    if (!['idle', 'ready', 'interrupted'].includes(this.phase)) return false;
    this.err = '';
    this.dry = !!dry;
    const prog = this.builder(this.stage, { dry: this.dry,
      freeX: this.freeX, resumeOp: resumeOp || 0 });
    const name = this.name(this.stage, this.dry, resumeOp);
    try {
      await this.io.upload(name, prog.text);
      if (this.io.history) await this.io.history();
      await this.io.start(name);
    } catch (e) {
      this.err = e.message || String(e);
      this.phase = 'ready';
      return false;
    }
    this.cur = Object.assign({ name }, prog);
    this.phase = 'burning';
    return true;
  }

  // the state of the machine (print_stats.state) while a stage runs
  onState(state) {
    if (this.phase !== 'burning') return this.phase;
    if (state === 'complete') {
      if (this.dry && this.stage === this.n) this.dryDone = true;
      if (this.stage < this.n) this.phase = 'push';
      else this.phase = 'done';
    } else if (state === 'cancelled' || state === 'error'
      || state === 'standby') {
      this.phase = 'interrupted';
    }
    return this.phase;
  }

  // how far to push the bar by hand (mm) after the stage
  pushText() { return this.cur ? this.cur.push : 0; }

  // the stage is done, the operator pushed the bar and confirms
  confirmPush() {
    if (this.phase !== 'push') return false;
    this.phase = 'touch';
    return true;
  }

  // touches: the end of the bar, height; a joker: levelling; then ready
  async touch(lines) {
    if (this.phase !== 'touch') return false;
    this.err = '';
    try {
      for (const l of lines) {
        await this.io.gcode(l);
        this.log.push(l);
      }
    } catch (e) {
      this.err = e.message || String(e);
      return false;
    }
    this.phase = 'level';
    return true;
  }

  // the check after the touches (the operator or the measured tilt)
  accept(freeX) {
    if (this.phase !== 'level') return false;
    if (freeX !== undefined && freeX !== null) this.freeX = freeX;
    this.stage += 1;
    this.phase = 'ready';
    return true;
  }

  // the stage was interrupted: the index of the cut that was running (from
  // the position in the file) and the program that continues from its start
  resumeFrom(cutNo) {
    if (this.phase !== 'interrupted') return false;
    this.phase = 'ready';
    return cutNo;
  }
}

// the cuts of a stage program that lie before the position in the file
// (bytes): which cut was running -> its index, 0-based
export function cutAt(text, pos) {
  let off = 0;
  let n = -1;
  for (const l of text.split('\n')) {
    if (off > pos) break;
    if (l.startsWith('; cut:')) n += 1;
    off += l.length + 1;
  }
  return Math.max(0, n);
}
