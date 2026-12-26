// Unimo Studio: the Profile screen - 3D view of the bar, unrolled shell,
// length and the remainder of the bar. Used in Prepare and in Operation.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { dec, fix } from './fmt.js';
import { BAR_DEFAULTS, planBars, unrolled, holeOnShell, bar3d, barDims }
  from './cam-bar.js';

const PLAN_KEY = 'bar_plan';
const STEP_YAW = 30;

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

export class ProfileView {
  // ctx: store, esc, toast, log; again(): redraw the host
  constructor(ctx, again) {
    this.ctx = ctx;
    this.again = again;
    this.yaw = 35;
    this.pitch = 25;
    this.local = null;
  }

  plan() {
    const v = this.local || this.ctx.store.get(PLAN_KEY, null);
    return Object.assign({}, BAR_DEFAULTS, v && v.v === 1 ? v.plan : {});
  }

  async setPlan(key, value) {
    const p = this.plan();
    p[key] = Math.max(0, +value || 0);
    if (key === 'bar' && p.bar < 1) p.bar = BAR_DEFAULTS.bar;
    this.local = { v: 1, plan: p };
    try { await this.ctx.store.set(PLAN_KEY, this.local); } catch (e) {
      this.ctx.log('!! ' + e.message);    // the value still counts here
    }
    this.again();
  }

  // events of the host's root: plan fields and the rotating buttons
  click(a) {
    if (a === 'prof-left') this.yaw -= STEP_YAW;
    else if (a === 'prof-right') this.yaw += STEP_YAW;
    else return false;
    this.again();
    return true;
  }

  change(k, v) {
    if (!k.startsWith('plan:')) return false;
    this.setPlan(k.slice(5), v);
    return true;
  }

  piece(rec) {
    const p = rec.profile;
    return { length: p.length, lengthShort: p.lengthShort, ends: p.ends };
  }

  // the numbers: length (both when slanted), section, holes
  facts(rec) {
    const e = this.ctx.esc;
    const p = rec.profile;
    const len = p.lengthShort !== null
      ? dec(p.length, 2) + ' / ' + dec(p.lengthShort, 2) : dec(p.length, 2);
    const sec = rec.kind === 'tube'
      ? 'Ø' + dec(p.od, 2) + ' × ' + dec(p.wall, 2)
      : dec(p.w, 2) + ' × ' + dec(p.h, 2) + ' × ' + dec(p.wall, 2)
        + (p.rOuter ? ', R' + dec(p.rOuter, 2) : '');
    const cuts = p.ends.map((en, i) => (en.angle
      ? f('prof_end_cut', { n: i + 1, a: dec(en.angle, 1) })
      : f('prof_end_flat', { n: i + 1 })));
    return '<dl class="prof-facts"><div><dt>' + e(t('prof_type')) + '</dt><dd>'
      + e(t('step_kind_' + rec.kind)) + ' ' + e(sec) + '</dd></div>'
      + '<div><dt>' + e(t('prof_length')) + '</dt><dd><b>' + e(len)
      + ' mm</b>' + (p.lengthShort !== null
        ? ' <span class="muted">(' + e(t('prof_long_short')) + ')</span>'
        : '') + '</dd></div>'
      + '<div><dt>' + e(t('prof_ends')) + '</dt><dd>' + e(cuts.join(', '))
      + '</dd></div>'
      + '<div><dt>' + e(t('prof_holes')) + '</dt><dd>' + (p.holes.length
        ? e(p.holes.map((h) => 'Ø' + dec(h.d, 2) + ' @ ' + dec(h.pos, 1))
          .join(', ')) : e(t('prof_none'))) + '</dd></div>'
      + '<div><dt>' + e(t('prof_qty')) + '</dt><dd>' + e(String(rec.qty))
      + '×</dd></div></dl>';
  }

  svg3d(rec, dims) {
    const lines = bar3d(rec.profile, rec.kind, this.yaw, this.pitch);
    const dl = dims ? barDims(rec.profile, rec.kind, this.yaw, this.pitch)
      : [];
    for (const d of dl) {
      lines.push({ cls: 'dim', pts: [d.a, d.b] });
    }
    let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
    for (const l of lines) {
      for (const [x, y] of l.pts) {
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    const pad = Math.max(x1 - x0, y1 - y0) * 0.04;
    const vb = [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
    const body = lines.map((l) => '<polyline class="b3-' + l.cls + '" points="'
      + l.pts.map(([x, y]) => x.toFixed(1) + ',' + (-y).toFixed(1))
        .join(' ')
      + '" fill="none" vector-effect="non-scaling-stroke"/>').join('');
    // (y is up on the screen; the viewBox is turned over with -y)
    const fs = Math.max(x1 - x0, y1 - y0) * 0.045;
    const labels = dl.map((d) => '<text class="b3-dimtxt" x="'
      + ((d.a[0] + d.b[0]) / 2).toFixed(1) + '" y="'
      + (-(d.a[1] + d.b[1]) / 2 - fs * 0.35).toFixed(1)
      + '" font-size="' + fs.toFixed(1) + '" text-anchor="middle">'
      + this.ctx.esc(d.text) + '</text>').join('');
    return '<svg class="prof-3d" viewBox="' + [vb[0], -(vb[1] + vb[3]), vb[2],
      vb[3]].map((v) => (+v).toFixed(1)).join(' ')
      + '" role="img" aria-label="' + this.ctx.esc(t('prof_3d')) + '">'
      + body + labels + '</svg>';
  }

  svgShell(rec) {
    const p = rec.profile;
    const e = this.ctx.esc;
    const a = unrolled(p, rec.kind, 0, 180);
    const b = unrolled(p, rec.kind, 1, 180);
    const W = a.perimeter;
    const H = p.length;
    const m = 0;
    const path = (pts) => 'M' + pts.map(([u, x]) => u.toFixed(1) + ' '
      + x.toFixed(1)).join('L');
    // axial position runs down the page: x = 0 (the long tip) on top
    let holes = '';
    for (const h of p.holes) {
      for (const az of h.through ? [h.azimuth, h.azimuth + 180]
        : [h.azimuth]) {
        const [u, x] = holeOnShell(p, rec.kind, { azimuth: az % 360,
          pos: h.pos });
        holes += h.shape === 'rect'
          ? '<rect x="' + (u - (h.b || h.d) / 2).toFixed(1) + '" y="'
            + (x - h.d / 2).toFixed(1) + '" width="'
            + (h.b || h.d).toFixed(1) + '" height="' + h.d.toFixed(1)
            + '"/>'
          : '<circle cx="' + u.toFixed(1) + '" cy="' + x.toFixed(1)
            + '" r="' + (h.d / 2).toFixed(1) + '"/>';
      }
    }
    const lab = rec.kind === 'tube' ? 'π·D = ' + dec(W, 1) + ' mm'
      : dec(W, 1) + ' mm';
    return '<svg class="prof-shell" viewBox="' + [-m - 4, -4, W + 8 + m,
      H + 8].map((v) => v.toFixed(1)).join(' ')
      + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="'
      + e(t('prof_shell')) + '">'
      + '<rect x="0" y="0" width="' + W.toFixed(1) + '" height="'
      + H.toFixed(1) + '" class="sh-body"/>'
      + '<path d="' + path(a.points) + '" class="sh-cut" fill="none"/>'
      + '<path d="' + path(b.points) + '" class="sh-cut" fill="none"/>'
      + holes + '<title>' + e(lab) + '</title></svg>'
      + '<p class="muted prof-cap">' + e(t('prof_shell_cap')) + ' ' + e(lab)
      + '</p>';
  }

  planHtml(rec) {
    const e = this.ctx.esc;
    const o = this.plan();
    const pl = planBars(this.piece(rec), rec.qty, o);
    const inp = (key, label, val) => '<label class="cam-f"><span>'
      + e(t(label)) + '</span><input type="number" inputmode="decimal" '
      + 'data-k="plan:' + key + '" value="' + e(String(val))
      + '" step="any" min="0"></label>';
    let s = '<h4>' + e(t('prof_plan_h')) + '</h4><div class="cam-grid">'
      + inp('bar', 'prof_bar', o.bar) + inp('start', 'prof_start', o.start)
      + inp('kerf', 'prof_kerf', o.kerf) + inp('chuck', 'prof_chuck', o.chuck)
      + '</div>';
    if (!pl.ok) {
      return s + '<p class="cam-err">' + e(t('prof_nofit')) + '</p>';
    }
    const b0 = pl.bars[0];
    s += '<p><b>' + e(f('prof_per_bar', { n: pl.per })) + '</b> '
      + e(f('prof_bars', { q: rec.qty, n: pl.bars.length })) + '</p>';
    s += '<table class="cam-table prof-bars"><thead><tr><th>'
      + e(t('prof_bar_no')) + '</th><th>' + e(t('prof_bar_n')) + '</th><th>'
      + e(t('prof_used')) + '</th><th>' + e(t('prof_rest')) + '</th><th>'
      + e(t('prof_usable')) + '</th></tr></thead><tbody>'
      + pl.bars.map((b, i) => '<tr><td>' + (i + 1) + '</td><td>' + b.n
        + '</td><td>' + fix(o.bar - b.rest, 2) + ' mm</td><td><b>'
        + fix(b.rest, 2) + ' mm</b></td><td>' + fix(b.usable, 2)
        + ' mm</td></tr>').join('') + '</tbody></table>';
    s += '<p class="muted">' + e(f('prof_rest_help', { chuck: dec(o.chuck, 0),
      start: dec(o.start, 1), kerf: dec(o.kerf, 1) })) + '</p>';
    if (b0.shared) {
      s += '<p class="muted">' + e(f('prof_pairs', { n: b0.pairs,
        s: dec(b0.saved / (b0.pairs || 1), 1), k: dec(b0.kerfSlant, 2) }))
        + '</p>';
    }
    if (b0.noSaving) s += '<p class="muted">' + e(t('prof_nosave')) + '</p>';
    return s;
  }

  // the whole screen of one profile record
  html(rec) {
    const e = this.ctx.esc;
    const arrow = (flip) => '<svg viewBox="0 0 24 24" width="24" height="24" '
      + 'aria-hidden="true"' + (flip ? ' style="transform:scaleX(-1)"' : '')
      + '><path d="M5 12a7 7 0 1 0 2.2-5.1M5 4v4h4" fill="none" '
      + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" '
      + 'stroke-linejoin="round"/></svg>';
    const turn = '<div class="prof-turn"><button class="b-dim" '
      + 'data-cam="prof-left" aria-label="' + e(t('prof_turn_l')) + '">'
      + arrow(false) + '</button><button class="b-dim" '
      + 'data-cam="prof-right" aria-label="' + e(t('prof_turn_r')) + '">'
      + arrow(true) + '</button></div>';
    return '<div class="prof-view"><div class="prof-top">' + this.facts(rec)
      + '<div class="prof-pic"><h4>' + e(t('prof_3d')) + '</h4>'
      + this.svg3d(rec) + turn + '</div></div>'
      + '<h4>' + e(t('prof_shell')) + '</h4>' + this.svgShell(rec)
      + this.planHtml(rec) + '</div>';
  }
}
