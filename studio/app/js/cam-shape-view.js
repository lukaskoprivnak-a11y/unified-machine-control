// Unimo Studio CAM: live preview of a parametric shape with dimensions
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Pure function: built shape -> SVG text (no DOM). Colours come from the
// CSS variables of the theme. Y points up like on the machine.
const f1 = (v) => String(Math.round(v * 10) / 10);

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
  const vx = -m;
  const vy = -m * 0.55;
  const vw = w + m * 1.5;
  const vh = h + m * 1.45;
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
  // first hole of every kind of group: diameter and position
  const labelled = new Set();
  (built.holeInfo || []).forEach((hi) => {
    if (hi.inner) return;
    const key = f1(hi.d);
    if (labelled.has(key)) return;
    labelled.add(key);
    text(hi.x, Y(hi.y) + fs * 0.35, 'Ø' + key);
  });
  const g0 = (shape.holes || []).find((g) => g.kind === 'corners'
    || g.kind === 'grid');
  const first = (built.holeInfo || []).find((q) => !q.inner);
  if (g0 && first) {
    const dyl = Y(first.y);
    line(0, dyl, first.x, dyl);
    text(first.x / 2, dyl - fs * 0.3, f1(first.x));
    line(first.x, dyl, first.x, h);
    text(first.x + fs * 0.3, (dyl + h) / 2, f1(first.y), 'start');
  }
  out.push('<g stroke="var(--accent-text)" fill="var(--accent-text)" '
    + 'stroke-width="1">' + dim.join('') + '</g>');
  out.push('</svg>');
  return out.join('');
}
