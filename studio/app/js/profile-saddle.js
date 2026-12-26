// Unimo Studio CAM: the saddle (a "fish mouth") at the end of a tube: the end
// is cut so that it sits on another tube of a larger or equal diameter.
// 0 deg is the shape T (the tubes are perpendicular). No DOM, unit tested.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Geometry. The bar lies along X, its axis crosses the axis of the other
// tube in the point xc = 0. A point of the surface of the bar at the angle
// phi (round the bar) is (x, R cos(phi), R sin(phi)). The axis of the other
// tube has the direction (sin(a), cos(a), 0): a = 0 is perpendicular (T),
// a > 0 leans it away from the bar on the side phi = 0. The point lies on
// the other tube when its distance from the axis is r2. Solving for x:
//   x = [sin(a) R cos(phi) -+ sqrt(r2^2 - R^2 sin^2(phi))] / cos(a)
// The bar occupies x <= x_end(phi) (the smaller root). The torch is always
// vertical: the cut goes straight through the wall at the radius it follows.
// It follows the INNER radius of the wall, so that the bar sits on the other
// tube; on the outside a gap remains (the size is shown).
const RAD = Math.PI / 180;

export const MAX_ANGLE = 75;

// x of the end of the bar at the angle phi (deg) for a surface radius rr
export function endX(rr, r2, a, phi) {
  const ca = Math.cos(a * RAD);
  const sa = Math.sin(a * RAD);
  const cp = Math.cos(phi * RAD);
  const sp = Math.sin(phi * RAD);
  const d = r2 * r2 - rr * rr * sp * sp;
  if (d < 0 || ca <= 1e-9) return NaN;
  return (sa * rr * cp - Math.sqrt(d)) / ca;
}

// the saddle of a tube (od, wall) on the tube od2 at the tilt `angle`
// -> { ok, errors: [{key, args}], depth, gap, gapAt, xmax, xmin, rIn,
//      shift(phi) }: shift(phi) = how far the end at phi is behind the
//      longest point (>= 0); depth = the largest shift
export function saddle(o) {
  const od = Number(o.od);
  const wall = Number(o.wall);
  const od2 = Number(o.od2);
  const a = Number(o.angle === undefined || o.angle === '' ? 0 : o.angle);
  const errors = [];
  const bad = (key, args) => errors.push({ key, args: args || {} });
  if (!(od > 0) || !(wall > 0) || wall * 2 >= od) bad('sad_e_tube');
  if (!(od2 > 0)) bad('sad_e_od2_none');
  else if (od2 < od - 1e-9) {
    bad('sad_e_od2_small', { od, od2 });
  }
  if (!(a >= 0 && a <= MAX_ANGLE)) bad('sad_e_angle', { max: MAX_ANGLE });
  if (errors.length) return { ok: false, errors };
  const R = od / 2;
  const rIn = R - wall;
  const r2 = od2 / 2;
  const fn = (rr) => (phi) => endX(rr, r2, a, phi);
  const xIn = fn(rIn);
  const xOut = fn(R);
  let xmax = -Infinity;
  let xmin = Infinity;
  let gap = 0;
  let gapAt = 0;
  for (let p = 0; p < 360; p += 1) {
    const x = xIn(p);
    if (!Number.isFinite(x)) return { ok: false, errors: [{
      key: 'sad_e_none', args: {} }] };
    xmax = Math.max(xmax, x);
    xmin = Math.min(xmin, x);
    const g = xOut(p) - x;        // the outer edge of the wall is behind
    if (g > gap) { gap = g; gapAt = p; }
  }
  return { ok: true, errors, depth: xmax - xmin, gap, gapAt, xmax, xmin,
    rIn, shift: (phi) => xmax - xIn(phi) };
}

// the section angle (deg, frame of the bar) of the shortest point of the end
export function deepestAngle(s) {
  let best = 0;
  let bd = -1;
  for (let p = 0; p < 360; p += 0.5) {
    const d = s.shift(p);
    if (d > bd) { bd = d; best = p; }
  }
  return best;
}

// the shift of the end `end` ({azimuth, saddle: {od2, angle}}) of a tube
// (od, wall) at the point q = [y, z] of its section. azimuth is the angle
// (round the bar, in the frame where the holes are measured) of the
// direction to which the axis of the other tube leans.
const cache = new Map();
export function shiftAt(end, od, wall, q) {
  const key = [od, wall, end.saddle.od2, end.saddle.angle].join('|');
  let s = cache.get(key);
  if (!s) {
    s = saddle({ od, wall, od2: end.saddle.od2, angle: end.saddle.angle });
    if (cache.size > 50) cache.clear();
    cache.set(key, s);
  }
  if (!s.ok) return 0;
  const psi = Math.atan2(q[1], q[0]) / RAD;
  return s.shift(psi - (end.azimuth || 0));
}

// a small picture of the joint: the tube (horizontal) meets the other tube
// (a vertical band) at the angle; the angle is marked
export function saddleSvg(angle, size) {
  const w = size || 120;
  const a = Math.max(0, Math.min(MAX_ANGLE, Number(angle) || 0));
  const cx = w * 0.62;
  const cy = w * 0.5;
  const tilt = a * RAD;
  // the other tube: a band, tilted by `a` from the perpendicular
  const L = w * 0.8;
  const dx = Math.sin(tilt) * L / 2;
  const dy = Math.cos(tilt) * L / 2;
  const th = w * 0.16;
  const nx = Math.cos(tilt) * th / 2;
  const ny = -Math.sin(tilt) * th / 2;
  const band = [[cx - dx - nx, cy - dy - ny], [cx - dx + nx, cy - dy + ny],
    [cx + dx + nx, cy + dy + ny], [cx + dx - nx, cy + dy - ny]];
  const p = (q) => q[0].toFixed(1) + ',' + q[1].toFixed(1);
  const bar = 'M' + (w * 0.04) + ' ' + (cy - w * 0.09) + 'H' + (cx - th)
    + 'V' + (cy + w * 0.09) + 'H' + (w * 0.04) + 'Z';
  return '<svg class="sad-pic" viewBox="0 0 ' + w + ' ' + w + '" width="'
    + w + '" height="' + w + '" role="img" aria-label="' + a + '°">'
    + '<polygon points="' + band.map(p).join(' ') + '" fill="var(--field)" '
    + 'stroke="currentColor" stroke-width="1.5"/>'
    + '<path d="' + bar + '" fill="none" stroke="currentColor" '
    + 'stroke-width="1.5"/>'
    + '<line x1="' + cx + '" y1="' + (cy - w * 0.4) + '" x2="' + cx
    + '" y2="' + (cy + w * 0.4) + '" stroke="currentColor" '
    + 'stroke-dasharray="3 3" stroke-width="1" opacity=".6"/>'
    + '<text x="' + (cx + w * 0.05) + '" y="' + (w * 0.12)
    + '" font-size="' + (w * 0.11) + '" fill="currentColor">' + a
    + '°</text></svg>';
}
