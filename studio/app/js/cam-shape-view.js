// Unimo Studio CAM: live preview of a parametric shape with dimensions
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Pure function: built shape -> SVG text (no DOM). Colours come from the
// CSS variables of the theme. Y points up like on the machine.
import { dec } from './fmt.js';
const f1 = (v) => dec(v, 1);

function pathOf(pts, X, Y) {
  return 'M' + pts.map(([x, y]) => X(x).toFixed(2) + ' ' + Y(y).toFixed(2))
    .join('L') + 'Z';
}

// built: result of buildShape() (part, holeInfo, anchors); shape: the
// shape object; esc: HTML escape of the caller
export function previewSvg(built, shape, esc) {
  const e = esc || ((x) => String(x));
  const part = built && built.part;
  if (!part) return '';
  const { w, h } = part.bb;
  const big = Math.max(w, h);
  const m = big * 0.16;               // room for the dimension lines
  const fs = big * 0.05;
  const X = (x) => x;
  const Y = (y) => h - y;
  const vx = -m * 1.15 - fs * 1.5;
  const vy = -m * 0.55;
  const vw = w + m * 0.5 - vx;
  const vh = h + m * 1.05 + fs * 1.8 - vy;
  const out = [];
  out.push('<svg class="cam-shape-svg" xmlns="http://www.w3.org/2000/svg" '
    + 'viewBox="' + [vx, vy, vw, vh].map((v) => v.toFixed(2)).join(' ')
    + '" role="img" font-size="' + fs.toFixed(2) + '">');
  const st = 'vector-effect="non-scaling-stroke"';
  const d = [pathOf(part.outer, X, Y)];
  part.holes.forEach((p) => d.push(pathOf(p, X, Y)));
  out.push('<path d="' + d.join('') + '" fill="var(--field)" '
    + 'fill-rule="evenodd" stroke="var(--text)" stroke-width="2" ' + st
    + '/>');
  const dim = [];
  const line = (x1, y1, x2, y2) => dim.push('<line x1="' + x1.toFixed(2)
    + '" y1="' + y1.toFixed(2) + '" x2="' + x2.toFixed(2) + '" y2="'
    + y2.toFixed(2) + '" ' + st + '/>');
  const text = (x, y, s, anchor, rot) => dim.push('<text x="'
    + x.toFixed(2) + '" y="' + y.toFixed(2) + '" stroke="none" text-anchor="'
    + (anchor || 'middle') + '"' + (rot ? ' transform="rotate(-90 '
      + x.toFixed(2) + ' ' + y.toFixed(2) + ')"' : '') + '>' + e(s)
    + '</text>');
  // overall size: below and left of the part
  const yb = h + m * 0.45;
  line(0, yb, w, yb);
  line(0, h + m * 0.3, 0, h + m * 0.6);
  line(w, h + m * 0.3, w, h + m * 0.6);
  text(w / 2, yb + fs * 1.15, f1(w));
  const xl = -m * 0.45;
  line(xl, 0, xl, h);
  line(-m * 0.6, 0, -m * 0.3, 0);
  line(-m * 0.6, h, -m * 0.3, h);
  text(xl - fs * 0.4, h / 2, f1(h), 'middle', true);
  // diameters of round shapes and the bolt circle
  const cx = w / 2;
  const cy = h / 2;
  if (shape.type === 'circle') {
    text(cx, Y(cy) + fs * 0.35, 'Ø' + f1(shape.d));
  } else if (shape.type === 'ring') {
    text(cx, Y(cy) + fs * 0.35, 'Ø' + f1(shape.di));
    text(cx, Y(shape.d * 0.5 - fs * 1.2) + fs * 0.35,
      'Ø' + f1(shape.d));
  } else if (shape.type === 'flange') {
    out.push('<circle cx="' + cx.toFixed(2) + '" cy="' + Y(cy).toFixed(2)
      + '" r="' + (shape.pcd / 2).toFixed(2) + '" fill="none" '
      + 'stroke="var(--muted)" stroke-dasharray="6 4" ' + st + '/>');
    text(cx, Y(cy) + fs * 0.35, +shape.di > 0 ? 'Ø' + f1(shape.di)
      : '');
    text(cx, Y(cy + shape.pcd / 2 + shape.hd / 2 + fs * 0.4),
      'PCD ' + f1(shape.pcd) + ', ' + Math.floor(shape.n) + '×Ø'
      + f1(shape.hd));
  }
  // sides of a general triangle
  if (shape.type === 'triangle' && built.anchors) {
    const a = built.anchors;
    const names = shape.mode === 'general' ? [shape.c, shape.a, shape.b]
      : [shape.a, Math.hypot(shape.a, shape.b), shape.b];
    a.forEach((p, i) => {
      const q = a[(i + 1) % a.length];
      text((p[0] + q[0]) / 2 + 0, Y((p[1] + q[1]) / 2) - fs * 0.4,
        f1(names[i]), 'middle');
    });
  }
  // first hole of every size: diameter on a leader line that points
  // inwards, so that the labels never sit on top of each other
  const labelled = new Set();
  const dash = (x1, y1, x2, y2) => dim.push('<line x1="' + x1.toFixed(2)
    + '" y1="' + y1.toFixed(2) + '" x2="' + x2.toFixed(2) + '" y2="'
    + y2.toFixed(2) + '" stroke-dasharray="3 3" stroke-width="0.6" ' + st
    + '/>');
  let slot = 0;
  (built.holeInfo || []).forEach((hi) => {
    if (hi.inner) return;
    const key = f1(hi.d);
    if (labelled.has(key)) return;
    labelled.add(key);
    const r = hi.d / 2;
    const sx = hi.x < cx ? 1 : -1;
    const sy = hi.y < cy ? -1 : 1;       // up on the screen = -y
    const x1 = hi.x + sx * r * 0.7071;
    const y1 = Y(hi.y) + sy * r * 0.7071;
    const len = fs * (1.6 + slot * 1.4);
    const x2 = x1 + sx * len;
    const y2 = y1 + sy * len;
    line(x1, y1, x2, y2);
    text(x2 + sx * fs * 0.2, y2 + (sy < 0 ? -fs * 0.25 : fs * 0.95),
      'Ø' + key, sx > 0 ? 'start' : 'end');
    slot += 1;
  });
  // offset of the first hole of a corner/grid group from the edges: both
  // dimension lines run outside the part, below and left of the overall
  // size, with dashed extension lines from the hole
  const g0 = (shape.holes || []).find((g) => g.kind === 'corners'
    || g.kind === 'grid');
  const first = (built.holeInfo || []).find((q) => !q.inner);
  if (g0 && first) {
    const dyl = Y(first.y);
    const yo = h + m * 1.05;
    line(0, yo, first.x, yo);
    line(0, yo - m * 0.12, 0, yo + m * 0.12);
    line(first.x, yo - m * 0.12, first.x, yo + m * 0.12);
    dash(first.x, dyl, first.x, yo);
    text(first.x / 2, yo + fs * 1.15, f1(first.x));
    const xo = -m * 1.15;
    line(xo, dyl, xo, h);
    line(xo - m * 0.12, dyl, xo + m * 0.12, dyl);
    line(xo - m * 0.12, h, xo + m * 0.12, h);
    dash(first.x, dyl, xo, dyl);
    text(xo - fs * 0.4, (dyl + h) / 2, f1(first.y), 'middle', true);
  }
  out.push('<g stroke="var(--accent-text)" fill="var(--accent-text)" '
    + 'stroke-width="1">' + dim.join('') + '</g>');
  out.push('</svg>');
  return out.join('');
}
