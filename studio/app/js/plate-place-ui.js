// Unimo Studio: the plate in the machine (Layout card of a sheet): the
// table with the stops, the plate on it (drag, turn, exact numbers, snap to
// the stops), the checks, finding the corner and the turn.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { t } from './i18n.js';
import { dec } from './fmt.js';
import { stopBoxes } from './machine-profile.js';
import { ON_STOPS, normalize, onStops, snap, corners, stopHits,
  placeWarnings, touchPoints, fromEdgePoints, transformCuts } from './plate-place.js';

const KEY = 'plate_place';

function f(key, args) {
  let s = t(key);
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

export class PlatePlaceUI {
  // prep: the Prepare (ctx.store, ctx.esc, ctx.api, ctx.machineProfile())
  constructor(prep) {
    this.prep = prep;
    this.p = null;
    this.found = [];            // points found by the machine (corner find)
    this.drag = null;
  }

  place() {
    if (!this.p) {
      this.p = normalize(this.prep.ctx.store.get(KEY, null) || ON_STOPS);
    }
    return this.p;
  }

  async set(p, keep) {
    this.p = normalize(p);
    if (!keep) this.found = [];
    this.prep.result = null;           // the G-code changes
    try { await this.prep.ctx.store.set(KEY, this.p); } catch (e) {
      this.prep.ctx.log('!! ' + e.message);
    }
  }

  profile() {
    const c = this.prep.ctx;
    return c.machineProfile ? c.machineProfile() : null;
  }

  table() {
    const m = this.profile();
    return m ? { x: m.table.x, y: m.table.y } : { x: 2500, y: 1250 };
  }

  stops() {
    const m = this.profile();
    return m ? stopBoxes(m) : [];
  }

  margin() {
    const m = this.profile();
    return m ? m.stops.margin : 20;
  }

  // the problems of the plate itself (outside the table, over a stop)
  warnList() {
    const s = this.prep.sheet;
    return placeWarnings(this.place(), s.w, s.h, this.table(), this.stops());
  }

  // the cuts in the table frame: the torch must not come to a stop
  hits(tableCuts) {
    return stopHits(tableCuts, this.stops(), this.margin());
  }

  // a message that stops START: '' = go on
  problem() {
    const p = this.place();
    if (onStops(p) || p.verified) return '';
    return t('pl_not_verified');
  }

  html(cuts) {
    const e = this.prep.ctx.esc;
    const tb = this.table();
    const s = this.prep.sheet;
    const p = this.place();
    const pad = 80;
    const vb = [-pad, -pad, tb.x + 2 * pad, tb.y + 2 * pad];
    const cs = corners(p, s.w, s.h);
    const stops = this.stops();
    const warn = placeWarnings(p, s.w, s.h, tb, stops);
    const hits = cuts ? this.hits(transformCuts(cuts, p)) : [];
    const touch = cuts ? touchPoints(cuts, p, s.w, s.h, stops, 30, 3) : [];
    let svg = '<svg id="pl-svg" class="pl-svg" viewBox="' + vb.join(' ')
      + '" role="img" aria-label="' + e(t('pl_h')) + '"><g transform="'
      + 'translate(0 ' + (tb.y) + ') scale(1 -1)">'
      + '<rect class="pl-table" x="0" y="0" width="' + tb.x + '" height="'
      + tb.y + '"/>';
    for (const b of stops) {
      svg += '<rect class="pl-stop" x="' + b.x0 + '" y="' + b.y0
        + '" width="' + (b.x1 - b.x0) + '" height="' + (b.y1 - b.y0)
        + '"/><rect class="pl-keep" x="' + (b.x0 - this.margin()) + '" y="'
        + (b.y0 - this.margin()) + '" width="' + (b.x1 - b.x0 + 2
          * this.margin()) + '" height="' + (b.y1 - b.y0 + 2
          * this.margin()) + '"/>';
    }
    svg += '<polygon class="pl-plate' + (warn.length ? ' bad' : '')
      + '" points="' + cs.map((c) => c[0].toFixed(1) + ',' + c[1].toFixed(1))
        .join(' ') + '"/>';
    for (const q of touch) {
      svg += '<circle class="pl-touch" cx="' + q.table[0].toFixed(1)
        + '" cy="' + q.table[1].toFixed(1) + '" r="12"/>';
    }
    for (const q of this.found) {
      svg += '<circle class="pl-found" cx="' + q[0].toFixed(1) + '" cy="'
        + q[1].toFixed(1) + '" r="10"/>';
    }
    svg += '</g></svg>';
    const inp = (k, label) => '<label class="cam-f"><span>' + e(t(label))
      + '</span><input type="number" inputmode="decimal" step="any" '
      + 'data-k="pl:' + k + '" value="' + e(String(Math.round(p[k] * 100)
        / 100)) + '"></label>';
    let h = '<h4>' + e(t('pl_h')) + '</h4><p class="muted">'
      + e(t('pl_intro')) + '</p><div class="pl-wrap" id="pl-wrap">' + svg
      + '</div><div class="cam-grid">' + inp('x', 'pl_x') + inp('y', 'pl_y')
      + inp('rot', 'pl_rot') + '</div><div class="seg">'
      + '<button class="b-accent" data-cam="pl-stops">' + e(t('pl_to_stops'))
      + '</button><button class="b-dim" data-cam="pl-turn" data-deg="90">'
      + e(t('pl_turn90')) + '</button><button class="b-dim" '
      + 'data-cam="pl-turn" data-deg="-90">' + e(t('pl_turn90m'))
      + '</button></div>';
    h += '<p class="' + (onStops(p) ? 'muted' : 'cam-warn') + '">'
      + e(t(onStops(p) ? 'pl_on_stops' : 'pl_off_stops')) + '</p>';
    for (const w of warn) {
      h += '<p class="cam-err" role="alert">' + e(f(w.key, w.args)) + '</p>';
    }
    for (const x of hits) {
      h += '<p class="cam-err" role="alert">' + e(f('pl_w_stop_hit', {
        cut: x.cut, stop: x.stop, d: dec(x.dist, 1), m: this.margin() }))
        + '</p>';
    }
    if (touch.length) {
      h += '<p class="muted">' + e(f('pl_touch', { n: touch.length }))
        + '</p>';
    }
    if (!onStops(p)) h += this.findHtml();
    h += '<p class="muted">' + e(t('pl_bar_note')) + '</p>';
    return h;
  }

  findHtml() {
    const e = this.prep.ctx.esc;
    const n = this.found.length;
    const steps = ['pl_find1', 'pl_find2', 'pl_find3'];
    let h = '<h4>' + e(t('pl_find_h')) + '</h4><p class="muted">'
      + e(t('pl_find_intro')) + '</p><ol class="pl-find">'
      + steps.map((k, i) => '<li class="' + (i < n ? 'done' : '') + '">'
        + e(t(k)) + (i < n ? ' (' + dec(this.found[i][0], 1) + '; '
          + dec(this.found[i][1], 1) + ')' : '') + '</li>').join('')
      + '</ol><div class="seg">' + (n < 3 ? '<button class="b-accent" '
        + 'data-cam="pl-mark">' + e(f('pl_mark', { n: n + 1 }))
        + '</button>' : '') + (n ? '<button class="b-dim" data-cam="pl-find-'
        + 'reset">' + e(t('pl_find_reset')) + '</button>' : '')
      + '</div>';
    return h;
  }

  click(a, d) {
    const p = this.place();
    if (a === 'pl-stops') {
      this.set(ON_STOPS);
    } else if (a === 'pl-turn') {
      // a turn by 90 about the corner, then the corner on the table again
      this.set(Object.assign({}, p, { rot: p.rot + Number(d.deg),
        verified: true }));
    } else if (a === 'pl-mark') {
      const th = (this.prep.ctx.api.status.toolhead || {}).position || [];
      if (th.length < 2) { this.prep.ctx.toast(t('pl_no_pos')); return true; }
      this.found.push([Number(th[0]), Number(th[1])]);
      if (this.found.length === 3) {
        const r = fromEdgePoints(this.found[0], this.found[1],
          this.found[2]);
        if (r) this.set(r, true);
        else {
          this.found = [];
          this.prep.ctx.toast(t('pl_find_bad'));
        }
      }
    } else if (a === 'pl-find-reset') {
      this.found = [];
    } else return false;
    this.prep.render();
    return true;
  }

  change(k, v) {
    if (!k.startsWith('pl:')) return false;
    const p = Object.assign({}, this.place());
    p[k.slice(3)] = Number(String(v).replace(',', '.')) || 0;
    // numbers typed by hand are what the operator measured
    p.verified = true;
    this.set(p);
    this.prep.render();
    return true;
  }

  // ---- dragging the plate in the picture ----------------------------------
  pt(ev) {
    const svg = document.getElementById('pl-svg');
    if (!svg) return null;
    const m = svg.getScreenCTM();
    if (!m) return null;
    const q = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(
      m.inverse());
    return [q.x, this.table().y - q.y];
  }

  down(ev) {
    if (!ev.target.closest || !ev.target.closest('.pl-plate')) return false;
    const q = this.pt(ev);
    if (!q) return false;
    const p = this.place();
    this.drag = { dx: q[0] - p.x, dy: q[1] - p.y };
    ev.preventDefault();
    return true;
  }

  move(ev) {
    if (!this.drag) return false;
    const q = this.pt(ev);
    if (!q) return true;
    this.p = snap({ x: q[0] - this.drag.dx, y: q[1] - this.drag.dy,
      rot: this.place().rot, verified: true });
    const w = document.getElementById('pl-wrap');
    if (w) {
      const poly = w.querySelector('.pl-plate');
      const cs = corners(this.p, this.prep.sheet.w, this.prep.sheet.h);
      if (poly) poly.setAttribute('points', cs.map((c) => c[0].toFixed(1)
        + ',' + c[1].toFixed(1)).join(' '));
    }
    return true;
  }

  up() {
    if (!this.drag) return false;
    this.drag = null;
    this.set(this.p);
    this.prep.render();
    return true;
  }
}
