// Unimo Studio: the panel "Burning the profile" in Operation (Profile
// mode): checks before START, dry run, stages, pushing the bar by hand,
// touch, the live state of the torch and of the bar. The server decides
// what may start (simulation, real machine, permissions).
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { icon } from './icons.js';
import { fix } from './fmt.js';
import { buildBarPrograms, radiusOf, rangeOf } from './profile-program.js';
import { ProfileBurn, preChecks, checksOk, cutAt, measureLines }
  from './profile-burn.js';
import { section } from './cam-bar.js';
import { setupOf } from './profile-sim.js';

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

const clock = (s) => {
  const m = Math.floor(s / 60);
  return String(m).padStart(2, '0') + ':' + String(Math.floor(s % 60))
    .padStart(2, '0');
};

export class BurnPanel {
  // ctx: esc, api, workMode, sim (ProfileRun), needLogin(), toast(),
  //      material() -> name, host() draws the screen again
  constructor(ctx) {
    this.ctx = ctx;
    this.burn = null;
    this.key = '';
    this.problems = [];
    this.ranges = null;
    this.open = false;        // the list of the conditions is open
    this.texts = {};          // the program text of every stage that was sent
  }

  info() {
    const sim = this.ctx.sim;
    const pi = sim.planInfo();
    if (!pi) return null;
    return { pi, sim, setup: setupOf(sim.setup) };
  }

  // the rotary axis of the core (its status) and its geometry
  axis() {
    const st = this.ctx.api.status || {};
    const k = Object.keys(st).find((n) => /^cnc_axis /.test(n)
      && st[n].role === 'rotary_a');
    return k ? st[k] : null;
  }

  // The program is made in MACHINE coordinates for the geometry that the
  // core keeps (found by the touch): the axis height, the Z of the table,
  // the Y of the axis. A value of the set-up of the simulation does not
  // change it.
  options(extra) {
    const { sim } = this.info();
    const g = (this.axis() || {}).geometry;
    const setup = Object.assign({}, sim.setup);
    if (g && Number.isFinite(g.axis_height)) {
      setup.axisH = g.axis_height;
      setup.tableZ = g.table_z || 0;
      setup.yAxis = g.axis_y || 0;
    }
    return Object.assign({ setup,
      rows: sim.prep.profile.torchRows(), table: sim.table().x }, extra);
  }

  // the key of what the programs depend on
  geoKey() {
    const g = (this.axis() || {}).geometry || {};
    return [g.axis_height, g.table_z, g.axis_y];
  }

  // the controller of the plan on the screen; a new one when the bar or the
  // set-up changes (a running burn is not touched)
  ensure() {
    const inf = this.info();
    if (!inf) { this.burn = null; return null; }
    // (the height of the axis follows the geometry: it is in geoKey)
    const su = Object.assign({}, inf.sim.setup);
    delete su.axisH;
    delete su.y;
    // the torch table, the material and the data of the parts are in the
    // key: a changed current, feed or row builds the checks and the
    // program again, and an old dry run is not valid any more
    const key = JSON.stringify([inf.pi.bar.tokens, inf.pi.bar.cuts.map(
      (c) => c.to), su, this.options().rows, inf.pi.recs.map((r) => [r.id,
        r.material, r.qty, r.profile])]);
    // the height measured between two stages changes the geometry: the
    // bar goes on with its next stage (the programs are built on demand)
    const geo = JSON.stringify(this.geoKey());
    const geoChanged = this.geo !== geo && this.burn && this.burn.stage <= 1;
    if (this.burn && (this.key !== key || geoChanged) && ['idle', 'ready']
      .includes(this.burn.phase)) this.burn = null;
    if (!this.burn) {
      const built = buildBarPrograms(inf.pi.bar, inf.pi.recs,
        this.options());
      const n = built.stages.length;
      // problems of the program (a hole that cannot be burned ...) block
      // the START like the other checks
      this.problems = built.problems;
      this.ranges = rangeOf(built.stages.map((x) => x.text));
      const kind = inf.pi.recs[0].kind;
      const c = this.ctx;
      this.burn = new ProfileBurn({
        upload: (name, text) => this.upload(name, text),
        start: (name) => c.api.gcode('SDCARD_PRINT_FILE FILENAME="' + name
          + '"'),
        gcode: (s) => c.api.gcode(s),
        history: () => (c.history ? c.history() : null) },
      n, (stage, o) => this.build(stage, o), { kind,
        base: 'profil_' + inf.pi.bar.no });
      this.key = key;
      this.geo = geo;
    }
    return this.burn;
  }

  build(stage, o) {
    const inf = this.info();
    const r = buildBarPrograms(inf.pi.bar, inf.pi.recs, this.options({
      only: stage, dry: o.dry, freeX: o.freeX, resumeOp: o.resumeOp }));
    const st = r.stages[0];
    this.texts[st.no] = st.text;
    return st;
  }

  async upload(name, text) {
    const c = this.ctx;
    if (!await c.needLogin()) throw new Error(t('login'));
    const fd = new FormData();
    fd.append('file', new Blob([text], { type: 'text/plain' }), name);
    const r = await fetch('/server/files/upload', { method: 'POST',
      body: fd, headers: c.api.authHeaders() });
    if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
  }

  // the state of the machine for the checks
  checkState() {
    const st = this.ctx.api.status || {};
    const a = Object.keys(st).filter((k) => /^cnc_axis /.test(k)
      && st[k].role === 'rotary_a').map((k) => st[k])[0] || {};
    const th = st.toolhead || {};
    const kind = (this.info() || { pi: { recs: [{}] } }).pi.recs[0].kind;
    return { material: this.ctx.material(),
      homed: { x: /x/.test(th.homed_axes || ''),
        y: /y/.test(th.homed_axes || ''), z: /z/.test(th.homed_axes || '') },
      aZeroed: !!a.zeroed, heightTouched: !!a.height_touched, kind,
      leveled: !!a.align,
      setupErrors: this.problems || [], rangeErrors: this.rangeErrors() };
  }

  // the program against the travel of the machine (Z, Y, X)
  rangeErrors() {
    const th = (this.ctx.api.status || {}).toolhead || {};
    const lo = th.axis_minimum;
    const hi = th.axis_maximum;
    if (!this.ranges || !Array.isArray(lo) || !Array.isArray(hi)) return [];
    const out = [];
    ['x', 'y', 'z'].forEach((k, i) => {
      const r = this.ranges[k];
      if (!r) return;
      if (r[0] < lo[i] - 1e-6 || r[1] > hi[i] + 1e-6) {
        out.push({ key: 'chk_range', args: { axis: k.toUpperCase(),
          from: fix(r[0], 1), to: fix(r[1], 1), lo: fix(lo[i], 1),
          hi: fix(hi[i], 1) } });
      }
    });
    return out;
  }

  // the lines that find the height of the bar by a touch (and level a
  // joker): over the bar, in machine coordinates
  touchLines(level) {
    const inf = this.info();
    const rec = inf.pi.recs[0];
    const ax = this.axis() || {};
    const g = ax.geometry || {};
    const setup = inf.setup;
    const pts = section(rec.profile, rec.kind, 360);
    const top = Math.max(...pts.map(([, z]) => z));
    const tb = inf.sim.table();
    const radius = radiusOf(rec);
    const axisZ = (g.table_z || 0) + (g.axis_height || 0);
    // the flat top wall at A = 0: the points of the section near the top
    const topPts = pts.filter(([, z]) => z > top - 0.5);
    const flat = Math.max(0, Math.max(...topPts.map(([y]) => y))
      - Math.min(...topPts.map(([y]) => y)));
    const dir = setup.side === 'left' ? -1 : 1;
    const x = dir > 0 ? setup.margin + 50 : (tb.x || 0) - setup.margin - 50;
    const y = g.axis_y > 0 ? g.axis_y : (tb.y || 1500) / 2;
    const clear = axisZ + radius + (g.clearance || 15) + 5;
    return measureLines({ kind: rec.kind, radius, ph: 2 * top, axisZ, x, y,
      clear, flat, a: Number.isFinite(ax.position) ? ax.position : 0, sim: !!this.ctx.workMode.simulated, level });
  }

  // The probe input must be verified before the first probe move (Probing →
  // Verify the input). On a simulated machine the panel does it by itself
  // with the simulated input; a real machine says what to do (the core
  // refuses the touch).
  async simVerify() {
    const c = this.ctx;
    const st = c.api.status || {};
    if (!c.workMode.simulated || !st.cnc_probe || !st.sim_io
        || st.cnc_probe.input_verified) return;
    const pin = (((c.api.settings || {}).cnc_probe || {}).pin || '')
      .replace(/^[\^~!]+/, '');
    if (!pin) return;
    const step = async (restart) => (await c.api.call(
      'printer.cnc.probe_check', { restart })).step;
    // each move of the check waits for the state of the input, not time
    const reach = async (want) => {
      for (let i = 0; i < 100; i++) {
        if (await step(0) >= want) return;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      throw new Error('probe input check');
    };
    await step(1);
    await c.api.gcode('SIM_INPUT PIN=' + pin + ' VALUE=1', true);
    await reach(2);
    await c.api.gcode('SIM_INPUT PIN=' + pin + ' VALUE=0', true);
    await reach(3);
  }

  async measure(level) {
    const c = this.ctx;
    const b = this.burn;
    if (!await c.needLogin()) return false;
    b.err = '';
    try {
      await this.simVerify();
      for (const l of this.touchLines(level)) await c.api.gcode(l);
    } catch (e) {
      b.err = e.message || String(e);
      return false;
    }
    return true;
  }

  banner() {
    const wm = this.ctx.workMode;
    if (wm.simulated) return 'burn_sim';
    if (wm.allowBurn) return 'burn_real_on';
    return wm.allowDry ? 'burn_real_dry' : 'burn_real_off';
  }

  // progress of the stage that runs: cut number, fraction, seconds left
  progress() {
    const b = this.burn;
    const inf = this.info();
    if (!b || !b.cur || !inf) return null;
    const st = this.ctx.api.status || {};
    const sd = st.virtual_sdcard || {};
    const pos = sd.file_position || 0;
    const size = sd.file_size || b.cur.text.length;
    const text = this.texts[b.stage] || b.cur.text;
    const tl = inf.sim.tl;
    let total = 0;
    let t0 = 0;
    if (tl) {
      const segs = tl.segs.filter((s) => s.stage === b.stage);
      total = segs.reduce((x, s) => x + s.dur, 0);
      t0 = segs.length ? segs[0].t0 : 0;
    }
    const frac = size ? Math.min(1, pos / size) : 0;
    return { cut: cutAt(text, pos) + 1, cuts: b.cur.cuts.length, frac,
      left: total * (1 - frac), T: t0 + total * frac };
  }

  // all the conditions before START are met (the program is known)
  ready() {
    return !!this.info() && checksOk(preChecks(this.checkState()));
  }

  // the first condition that is not met (the text), '' when all are met
  why() {
    if (!this.info()) return t('burn_none');
    const bad = preChecks(this.checkState()).filter((c) => !c.ok)[0];
    return bad ? f(bad.key, bad.args) : '';
  }

  // the one narrow line of Operation: the part, the stage, the cut, the
  // time; before the start only the first condition that is not met and
  // the button that solves it (or "Ready"); between the stages the push
  // of the bar. Tapping the line opens all the conditions.
  html() {
    const e = this.ctx.esc;
    const inf = this.info();
    if (!inf) return '<div class="pstrip" data-burn><span class="muted">'
      + e(t('burn_none')) + '</span></div>';
    const chk = preChecks(this.checkState());
    const bad = chk.filter((c) => !c.ok);
    const b = this.ensure();
    const rec = inf.pi.recs[0];
    const prof = rec.profile || {};
    const go = (a, label, cls) => '<button class="' + (cls || 'b-accent')
      + ' ps-go" data-burn-act="' + a + '">' + e(label) + '</button>';
    const info = '<span class="ps-name">' + e(rec.name || '') + '</span>'
      + '<span class="ps-mat muted">' + e((rec.material || '') + (prof.wall
        ? ' · ' + f('ps_wall', { w: fix(prof.wall, 1) }) : '')) + '</span>'
      + '<span class="ps-stage">' + e(f('ps_stage', { n: b.stage, m: b.n }))
      + '</span>';
    let mid = '';
    let act = '';
    const why = this.ctx.workMode.startProblem();
    if (b.phase === 'idle' || b.phase === 'ready') {
      const first = bad[0];
      if (why) {
        mid = '<span class="ps-msg bad">' + e(why) + '</span>';
        act = this.ctx.workMode.setupButton(e);
      } else if (first) {
        mid = '<span class="ps-msg bad">' + icon('warn') + ' '
          + e(f(first.key, first.args)) + '</span>';
        const btn = { chk_height: 'measure', chk_leveled: 'measure',
          chk_homed: 'home', chk_a_zero: 'zeroa', chk_material: 'material',
          no_torch_row: 'torch' }[first.key];
        const label = { measure: 'ps_measure', home: 'ps_home',
          zeroa: 'ps_zero_a', material: 'ps_material', torch: 'ps_torch' }
          [btn];
        if (btn) act = go(btn, t(label));
      } else {
        mid = '<span class="ps-msg ok">' + icon('check') + ' '
          + e(t('ps_ready')) + (b.offerDry() ? ' · ' + e(t('burn_dry_first'))
          : '') + '</span>';
      }
    } else if (b.phase === 'burning') {
      const p = this.progress();
      mid = '<span class="ps-cut">' + e(f('ps_cut', { c: p ? p.cut : 1,
        m: p ? p.cuts : 1 })) + '</span><span class="ps-time">'
        + e(clock(p ? p.left : 0)) + '</span><span class="ps-bar" '
        + 'role="progressbar"><i style="width:' + Math.round((p ? p.frac : 0)
          * 100) + '%"></i></span>';
    } else if (b.phase === 'push') {
      mid = '<span class="ps-msg burn-push" role="alert"><b>' + e(f(
        'burn_push', { d: fix(b.pushText(), 1) })) + '</b></span>';
      act = go('pushed', t('burn_pushed'));
    } else if (b.phase === 'touch') {
      mid = '<span class="ps-msg">' + e(t('burn_touch_h')) + '</span>';
      act = go('touch', t('burn_touch'));
    } else if (b.phase === 'level') {
      mid = '<span class="ps-msg">' + e(t('burn_level_h')) + '</span>';
      act = go('accept', t('burn_accept'));
    } else if (b.phase === 'interrupted') {
      mid = '<span class="ps-msg bad" role="alert">' + e(t(
        'burn_interrupted')) + '</span>';
      act = go('resume', t('burn_resume'));
    } else if (b.phase === 'done') {
      mid = '<span class="ps-msg ok" role="status">' + icon('check') + ' '
        + e(t('burn_done')) + '</span>';
    }
    if (b.err) mid += '<span class="ps-msg bad" role="alert">' + e(f(
      'burn_err', { err: b.err })) + '</span>';
    const list = this.open ? '<ul class="pstrip-list burn-checks">'
      + chk.map((c) => '<li class="' + (c.ok ? 'ok' : 'bad') + '">'
        + icon(c.ok ? 'check' : 'warn') + ' ' + e(f(c.key, c.args))
        + '</li>').join('') + '</ul>' : '';
    return '<div class="pstrip" data-burn>' + list
      + '<button class="pstrip-main" data-burn-act="checks" '
      + 'aria-expanded="' + (this.open ? 'true' : 'false')
      + '" aria-label="' + e(t('ps_conditions')) + '">' + info + mid
      + '</button>' + act + '</div>';
  }

  live() {
    const st = this.ctx.api.status || {};
    const p = (st.toolhead || {}).position || [0, 0, 0];
    const a = Object.keys(st).filter((k) => /^cnc_axis /.test(k)
      && st[k].role === 'rotary_a').map((k) => st[k].position)[0] || 0;
    return f('burn_live', { x: fix(p[0], 1), y: fix(p[1], 1),
      z: fix(p[2], 1), a: fix(a, 1) });
  }

  // print_stats / virtual_sdcard changes
  onStatus() {
    const b = this.burn;
    if (!b) return false;
    const was = b.phase;
    const state = ((this.ctx.api.status || {}).print_stats || {}).state;
    if (b.phase === 'burning' && state) b.onState(state);
    const p = this.progress();
    if (p && b.phase === 'burning') this.ctx.sim.T = p.T;
    return b.phase !== was || b.phase === 'burning';
  }

  async click(a) {
    const b = this.burn;
    if (!b) return false;
    const c = this.ctx;
    if (a === 'checks') { this.open = !this.open; c.host(); return true; }
    if (a === 'home') { c.home(); return true; }
    if (a === 'zeroa') {
      try { await c.api.gcode('CNC_AXIS_ZERO AXIS=a'); } catch (e) {
        b.err = e.message || String(e);
      }
    } else if (a === 'material') { await c.chooseMaterial(); }
    else if (a === 'torch') { c.openTorch(); }
    else if (a === 'dry' || a === 'start') await b.startStage(a === 'dry');
    else if (a === 'measure') {
      await this.measure(this.info().pi.recs[0].kind === 'rect');
    }
    else if (a === 'pushed') {
      b.confirmPush();
      // the bar was pushed: its height is not known any more
      const rec = this.info().pi.recs[0];
      try {
        await c.api.gcode('CNC_AXIS_PROFILE AXIS=a RADIUS='
          + Math.round(radiusOf(rec) * 1000) / 1000 + ' CLEAR=1');
      } catch (e) { b.err = e.message || String(e); }
    } else if (a === 'touch') {
      await b.touch(this.touchLines(true));
    } else if (a === 'accept') b.accept();
    else if (a === 'resume') {
      const pos = (((c.api.status || {}).virtual_sdcard || {})
        .file_position) || 0;
      const text = this.texts[b.stage] || '';
      const n = b.resumeFrom(cutAt(text, pos));
      await b.startStage(b.dry, n);
    } else return false;
    c.host();
    return true;
  }
}
