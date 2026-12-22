// Unimo Studio: how long a program takes
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// One estimate for everything: the header of the program, the remaining
// time, the file check and the price calculation. It counts
//  - the motion with the acceleration of the axes: speed at the corners,
//    braking to a stand before every pierce (the same rules as the motion
//    planner of the core: square corner velocity, minimum cruise ratio),
//  - the whole cycle of M3 from the values of the torch: lift, touch-off,
//    pierce height, ignition, pierce delay, cut height, and the lift of M5,
//  - dwells (G4).
// Not known before the start and not counted: pauses of the operator,
// repeated ignitions, the head parked very high. No DOM.

const TOUCH_EXTRA = 0.6;   // s, start and evaluation of a probe move
const STOP_EXTRA = 0.35;   // s, the queue runs empty at M3 / M5 / G4
const IGNITE = 0.2;        // s, from the relay to Arc OK

const pos = (v, d) => (Number(v) > 0 ? Number(v) : d);

// The machine from the status and the configuration of the core
export function machineParams(status, settings) {
  const th = (status && status.toolhead) || {};
  const cf = (settings && settings.printer) || {};
  const v = pos(th.max_velocity, pos(cf.max_velocity, 150));
  const a = pos(th.max_accel, pos(cf.max_accel, 500));
  const mcr = th.minimum_cruise_ratio !== undefined
    ? th.minimum_cruise_ratio : cf.minimum_cruise_ratio;
  return { v, a, scv: pos(th.square_corner_velocity, 5),
    mcr: Math.min(0.99, Math.max(0, mcr === undefined ? 0.5 : Number(mcr))),
    zv: Math.min(v, pos(cf.max_z_velocity, v)),
    za: Math.min(a, pos(cf.max_z_accel, a)) };
}

// The torch (its status and section of the configuration), null without one
export function toolParams(tool, settings) {
  if (!tool) return null;
  const n = (v, d) => (v === null || v === undefined || v === ''
    || !Number.isFinite(Number(v)) ? d : Number(v));
  return { touch: !!tool.touch, safe: n(tool.safe_height, 25),
    speed: pos(tool.touch_speed, 120) / 60,
    approach: n((settings || {}).touch_approach, 8),
    travel: pos((settings || {}).touch_travel, 40),
    sw: n(tool.switch_travel, 0), skip: n(tool.touch_skip_distance, 0),
    pierce: n(tool.pierce_height, null), delay: n(tool.pierce_delay, 0),
    cut: n(tool.cut_height, null),
    down: pos(tool.cut_height_feed, 600) / 60,
    feed: n(tool.cut_feed, 0) / 60 };
}

// The same torch after a material was applied (Materials.apply)
export function toolWithMaterial(tool, mat) {
  const out = Object.assign({}, tool || { touch: false });
  const defs = out.touch_defaults || {};
  for (const [k, to] of [['pierce_delay'], ['pierce_height'], ['cut_height'],
    ['touch_speed'], ['safe_height'], ['switch_travel'],
    ['feed', 'cut_feed']]) {
    let v = mat[k];
    if (v === null || v === undefined || v === '') v = defs[k];
    if (v !== null && v !== undefined && v !== '' && Number(v) >= 0
        && !(k === 'touch_speed' && !Number(v))) out[to || k] = Number(v);
  }
  return out;
}

// One move from a stand to a stand
export function moveTime(len, v, a, mcr) {
  const d = Math.abs(len);
  if (!(d > 0)) return 0;
  const peak = Math.min(v, Math.sqrt(a * d * (1 - (mcr || 0))));
  return d / peak + peak / a;
}

// raw: {n, seg (x0 y0 x1 y1 per segment), dz, len, feed (mm/s, 0 = rapid,
// negative = no F since M3, the value is the last one), cut (flags),
// events [{at: before this segment, type, sec | z | x, y}]}
export function jobTime(raw, m, tool) {
  const { n, seg, dz, len } = raw;
  const move = new Float64Array(n);     // s of the segment itself
  const pre = new Float64Array(n + 1);  // s of what happens before it
  const stop = new Uint8Array(n + 1);
  // --- cycles and dwells
  let piercing = 0;
  let pierces = 0;
  let head = tool ? tool.safe : 0;      // tip above the sheet
  let touched = null;
  const zt = (d) => moveTime(d, m.zv, m.za, m.mcr);
  let e = 0;
  let i = 0;
  let afterM3 = 0;
  for (; i <= n; i++) {
    for (; e < raw.events.length && raw.events[e].at === i; e++) {
      const ev = raw.events[e];
      let s = STOP_EXTRA;
      if (ev.type === 'on') {
        pierces += 1;
        if (tool) {
          const pierce = tool.pierce === null ? 3.8 : tool.pierce;
          if (tool.touch) {
            s += zt(head - tool.safe);
            const near = touched && tool.skip > 0
              && Math.hypot(ev.x - touched[0], ev.y - touched[1])
                <= tool.skip;
            if (near) s += zt(tool.safe - pierce);
            else {
              const slow = touched ? Math.min(tool.approach, tool.safe)
                : tool.safe;
              s += zt(tool.safe - slow) + TOUCH_EXTRA
                + Math.min(slow + tool.sw, tool.travel) / tool.speed
                + zt(tool.sw + pierce);
              touched = [ev.x, ev.y];
            }
            head = pierce;
          } else if (tool.pierce !== null) {
            s += zt(head - pierce);
            head = pierce;
          }
          s += IGNITE + tool.delay;
          if (tool.cut !== null) {
            s += moveTime(head - tool.cut, tool.down, m.za, m.mcr);
            head = tool.cut;
          }
          afterM3 = tool.delay;
        }
      } else if (ev.type === 'off') {
        if (tool && tool.touch) {
          s += zt(tool.safe - head);
          head = tool.safe;
        }
      } else if (ev.type === 'dwell') {
        // M3 has waited the pierce delay already: only the rest
        s += Math.max(0, ev.sec - afterM3);
      } else if (ev.type === 'probe') {
        s += TOUCH_EXTRA + ev.z / ev.speed;
      }
      if (ev.type !== 'on') afterM3 = 0;
      pre[i] += s;
      piercing += s;
      stop[i] = 1;
    }
    if (i < n) {
      afterM3 = 0;
      if (dz[i]) head = Math.max(0, head + dz[i]);
    }
  }
  // --- motion: the highest speed at every joint, then braking distances
  const vmax2 = new Float64Array(n);
  const acc = new Float64Array(n);
  const joint = new Float64Array(n + 1);        // v^2 at the start of i
  const jd = m.scv * m.scv * (Math.SQRT2 - 1) / m.a;
  let ux = 0;
  let uy = 0;
  let uz = 0;
  for (i = 0; i < n; i++) {
    const d = len[i] || 1e-9;
    const x = (seg[i * 4 + 2] - seg[i * 4]) / d;
    const y = (seg[i * 4 + 3] - seg[i * 4 + 1]) / d;
    const z = dz[i] / d;
    let v = m.v;
    let a = m.a;
    if (Math.abs(z) > 1e-9) {
      v = Math.min(v, m.zv / Math.abs(z));
      a = Math.min(a, m.za / Math.abs(z));
    }
    let f = raw.feed[i];
    if (f < 0) f = tool && tool.feed > 0 ? tool.feed : -f;
    if (f > 0) v = Math.min(v, f);
    vmax2[i] = v * v;
    acc[i] = a;
    if (i && !stop[i]) {
      const cos = -(x * ux + y * uy + z * uz);
      const sin2 = Math.sqrt(Math.max(0, 0.5 * (1 - cos)));
      const cos2 = Math.sqrt(Math.max(0, 0.5 * (1 + cos)));
      let j = Math.min(vmax2[i], vmax2[i - 1]);
      if (1 - sin2 > 1e-9 && cos2 > 1e-9) {
        const r = sin2 / (1 - sin2);
        const tan = 0.5 * sin2 / cos2;
        j = Math.min(j, r * jd * a, r * jd * acc[i - 1], tan * a * len[i],
          tan * acc[i - 1] * len[i - 1]);
      }
      joint[i] = j;
    }
    ux = x;
    uy = y;
    uz = z;
  }
  for (i = n - 1; i >= 0; i--) {
    joint[i] = Math.min(joint[i], joint[i + 1] + 2 * acc[i] * len[i]);
  }
  let cut = 0;
  let rapid = 0;
  for (i = 0; i < n; i++) {
    const a = acc[i];
    const d = len[i];
    joint[i + 1] = Math.min(joint[i + 1], joint[i] + 2 * a * d);
    const v0 = Math.sqrt(joint[i]);
    const v1 = Math.sqrt(joint[i + 1]);
    const peak = Math.sqrt(Math.max(joint[i], joint[i + 1],
      Math.min(vmax2[i], (joint[i] + joint[i + 1]) / 2
        + a * d * (1 - m.mcr))));
    if (d > 0 && peak > 0) {
      const ramps = (2 * peak * peak - joint[i] - joint[i + 1]) / (2 * a);
      move[i] = (2 * peak - v0 - v1) / a + Math.max(0, d - ramps) / peak;
    }
    if (raw.cut[i]) cut += move[i];
    else rapid += move[i];
  }
  // what is left from the start of the segment i (without pre[i]); the
  // moves with a feed separately, the feed override changes only them
  const left = new Float64Array(n + 1);
  const leftFeed = new Float64Array(n + 1);
  left[n] = 0;
  for (i = n - 1; i >= 0; i--) {
    left[i] = left[i + 1] + pre[i + 1] + (raw.feed[i] ? 0 : move[i]);
    leftFeed[i] = leftFeed[i + 1] + (raw.feed[i] ? move[i] : 0);
  }
  const total = left[0] + leftFeed[0] + pre[0];
  return { total, cut, rapid, pierce: piercing, pierces,
    arc: cut + pierces * (tool ? tool.delay : 0), move, pre, left, leftFeed };
}

// Seconds left: cur = current segment, part = how much of it is done
// (0..1), waiting = seconds spent in the cycle before this segment, or
// null when none runs, feed = override (1 = 100 %)
export function timeLeft(jt, cur, part, waiting, feed) {
  const n = jt.move.length;
  const k = Math.max(0.1, feed || 1);
  if (cur >= n) return 0;
  if (cur < 0) return jt.left[0] + jt.pre[0] + jt.leftFeed[0] / k;
  const i = cur;
  const p = Math.min(1, Math.max(0, part || 0));
  const own = jt.move[i] * p;
  const isFeed = jt.leftFeed[i] > jt.leftFeed[i + 1];
  const wait = waiting !== null && waiting !== undefined && p < 0.01
    ? Math.max(0, jt.pre[i] - waiting) : 0;
  return wait + jt.left[i] - (isFeed ? 0 : own)
    + (jt.leftFeed[i] - (isFeed ? own : 0)) / k;
}
