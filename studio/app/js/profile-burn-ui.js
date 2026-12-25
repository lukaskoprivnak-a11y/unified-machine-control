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
import { buildBarPrograms } from './profile-program.js';
import { ProfileBurn, preChecks, checksOk, cutAt } from './profile-burn.js';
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
    this.texts = {};          // the program text of every stage that was sent
  }

  info() {
    const sim = this.ctx.sim;
    const pi = sim.planInfo();
    if (!pi) return null;
    return { pi, sim, setup: setupOf(sim.setup) };
  }

  options(extra) {
    const { sim } = this.info();
    return Object.assign({ setup: sim.setup,
      rows: sim.prep.profile.torchRows(), table: sim.table().x }, extra);
  }

  // the controller of the plan on the screen; a new one when the bar or the
  // set-up changes (a running burn is not touched)
  ensure() {
    const inf = this.info();
    if (!inf) { this.burn = null; return null; }
    const key = JSON.stringify([inf.pi.bar.tokens, inf.pi.bar.cuts.map(
      (c) => c.to), inf.sim.setup]);
    if (this.burn && this.key !== key && ['idle', 'ready']
      .includes(this.burn.phase)) this.burn = null;
    if (!this.burn) {
      const built = buildBarPrograms(inf.pi.bar, inf.pi.recs,
        this.options());
      const n = built.stages.length;
      // problems of the program (a hole that cannot be burned ...) block
      // the START like the other checks
      this.problems = built.problems;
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
      aZeroed: !!a.zeroed, heightTouched: (a.profile_radius || 0) > 0
        || !!a.height_touched, kind, leveled: !!a.align,
      setupErrors: this.problems || [], rangeErrors: [] };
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

  html() {
    const e = this.ctx.esc;
    const inf = this.info();
    if (!inf) return '<div class="burn"><p class="muted">'
      + e(t('burn_none')) + '</p></div>';
    const chk = preChecks(this.checkState());
    const bad = chk.filter((c) => !c.ok);
    const b = this.ensure();
    let h = '<div class="burn" data-burn><p class="burn-top"><b>'
      + e(t('burn_h')) + '</b> <b class="burn-stage" role="status">'
      + e(f('burn_stage', { n: b.stage, m: b.n })) + '</b> <span '
      + 'class="muted burn-banner">' + e(t(this.banner())) + '</span></p>';
    h += '<details class="burn-checks-box"'
      + '><summary>' + e(t('burn_checks')) + ': ' + (bad.length
        ? e(f(bad[0].key, bad[0].args)) + (bad.length > 1 ? ' (+'
          + (bad.length - 1) + ')' : '') : e(t('burn_checks_ok')))
      + '</summary><ul class="burn-checks">' + chk.map((c) => '<li class="'
        + (c.ok ? 'ok' : 'bad') + '">' + icon(c.ok ? 'check' : 'warn')
        + ' ' + e(f(c.key, c.args)) + '</li>').join('')
      + '</ul></details>';
    const go = (a, label, cls, dis) => '<button class="' + (cls || 'b-accent')
      + '" data-burn-act="' + a + '"' + (dis ? ' disabled' : '') + '>'
      + e(label) + '</button>';
    const ok = checksOk(chk);
    if (b.phase === 'idle' || b.phase === 'ready') {
      h += '<div class="seg">' + go('dry', t('burn_dry'), b.offerDry()
        ? 'b-accent' : 'b-dim', !ok) + go('start', f('burn_start',
        { n: b.stage }), b.offerDry() ? 'b-dim' : 'b-accent', !ok)
        + (b.offerDry() ? '<span class="muted">' + e(t('burn_dry_first'))
          + '</span>' : '') + '</div>';
    } else if (b.phase === 'burning') {
      const p = this.progress();
      h += '<p class="burn-run" role="status">' + e(f('burn_running', {
        n: b.stage, c: p ? p.cut : 1, m: p ? p.cuts : 1,
        r: clock(p ? p.left : 0) })) + '</p>';
    } else if (b.phase === 'push') {
      h += '<p class="burn-push" role="alert"><b>' + e(f('burn_push', {
        d: fix(b.pushText(), 1) })) + '</b></p>' + go('pushed',
        t('burn_pushed'));
    } else if (b.phase === 'touch') {
      h += '<p>' + e(t('burn_touch_h')) + '</p>' + go('touch',
        t('burn_touch'));
    } else if (b.phase === 'level') {
      h += '<p>' + e(t('burn_level_h')) + '</p>' + go('accept',
        t('burn_accept'));
    } else if (b.phase === 'interrupted') {
      h += '<p class="cam-err" role="alert">' + e(t('burn_interrupted'))
        + '</p>' + go('resume', t('burn_resume'));
    } else if (b.phase === 'done') {
      h += '<p class="ok" role="status">' + e(t('burn_done')) + '</p>';
    }
    if (b.err) h += '<p class="cam-err" role="alert">' + e(f('burn_err',
      { err: b.err })) + '</p>';
    h += '<p class="mono burn-live" aria-live="off">' + e(this.live())
      + '</p></div>';
    return h;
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
    if (a === 'dry' || a === 'start') await b.startStage(a === 'dry');
    else if (a === 'pushed') b.confirmPush();
    else if (a === 'touch') {
      const inf = this.info();
      const r = inf.pi.recs[0].profile;
      const ph = r.od || Math.max(r.w || 0, r.h || 0) || 0;
      await b.touch('', ph);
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
