// Small stand-in for the post processor kernel of Autodesk Fusion
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Written from the public documentation of the post processor. It calls
// the entry functions of a .cps in the order Fusion does and has only the
// functions the Unimo post uses. It is NOT Fusion: a real program from
// Fusion is still needed to confirm the post.
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const EPS = 1e-9;

export function runPost(file, job) {
  const out = [];
  let pos = { x: 0, y: 0, z: 0 };
  let arc = null;                    // the arc onCircular is asked to write
  const params = {};
  const g = {
    MM: 1, IN: 0, PLANE_XY: 0, PLANE_ZX: 1, PLANE_YZ: 2,
    CAPABILITY_JET: 4, TYPE_MILLING: 0, TYPE_TURNING: 1, TYPE_JET: 2,
    JET_MODE_THROUGH: 0, JET_MODE_ETCHING: 1, JET_MODE_VAPORIZE: 2,
    TOOL_PLASMA_CUTTER: 50, TOOL_LASER_CUTTER: 51,
    RADIUS_COMPENSATION_OFF: 0, RADIUS_COMPENSATION_LEFT: 1,
    radiusCompensation: 0,
    programName: job.name || '1001', programComment: job.comment || '',
    Vector: function Vector(x, y, z) { Object.assign(this, { x, y, z }); },
    isSameDirection: (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
      + Math.abs(a.z - b.z) < 1e-6,
    spatial: (v) => v,
    toRad: (d) => d * Math.PI / 180,
    setCodePage: () => {},
    createFormat: (o) => ({
      format: (v) => {
        const s = Number(v.toFixed(o.decimals));
        return String(Object.is(s, -0) ? 0 : s);
      } }),
    writeln: (s) => out.push(s),
    error: (m) => { throw new Error(m); },
    getProperty: (n) => (job.properties && n in job.properties
      ? job.properties[n] : ctx.properties[n].value),
    hasParameter: (n) => n in params,
    getParameter: (n, d) => (n in params ? params[n] : d),
    getWorkpiece: () => ({ lower: { x: 0, y: 0, z: -(job.stock || 0) },
      upper: { x: 0, y: 0, z: 0 } }),
    getCurrentPosition: () => pos,
    getCircularPlane: () => arc.plane || 0,
    isHelical: () => Math.abs(arc.z - pos.z) > 1e-6,
    isFullCircle: () => Math.hypot(arc.x - pos.x, arc.y - pos.y) < 1e-6,
    linearize: (tol) => {
      const a = arc;
      const from = pos;
      arcPoints(from, a, tol).forEach((p) => {
        ctx.onLinear(p.x, p.y, p.z, a.feed);
        pos = p;
      });
    },
    onUnsupportedCommand: (c) => { throw new Error('command ' + c); },
  };
  ['STOP', 'OPTIONAL_STOP', 'POWER_ON', 'POWER_OFF', 'LOCK_MULTI_AXIS',
    'UNLOCK_MULTI_AXIS', 'BREAK_CONTROL', 'TOOL_MEASURE', 'ALARM']
    .forEach((n, i) => { g['COMMAND_' + n] = i + 1; });
  g.createFormat = g.createFormat.bind(null);
  const ctx = vm.createContext(g);
  vm.runInContext(readFileSync(file, 'utf8'), ctx, { filename: file });

  function sweep(a) {
    const a0 = Math.atan2(pos.y - a.cy, pos.x - a.cx);
    let s = Math.atan2(a.y - a.cy, a.x - a.cx) - a0;
    if (a.cw) { while (s > -EPS) s -= 2 * Math.PI; }
    else { while (s < EPS) s += 2 * Math.PI; }
    return [a0, s];
  }
  function arcPoints(from, a, tol) {
    const [a0, s] = sweep(a);
    const r = Math.hypot(from.x - a.cx, from.y - a.cy);
    const n = Math.max(2, Math.ceil(Math.abs(s)
      / (2 * Math.acos(1 - tol / r))));
    return Array.from({ length: n }, (_, i) => {
      const k = (i + 1) / n;
      return i === n - 1 ? { x: a.x, y: a.y, z: a.z }
        : { x: a.cx + r * Math.cos(a0 + s * k),
          y: a.cy + r * Math.sin(a0 + s * k),
          z: from.z + (a.z - from.z) * k };
    });
  }
  // The kernel splits arcs over maximumCircularSweep
  function circular(a) {
    const [a0, s] = sweep(a);
    const r = Math.hypot(pos.x - a.cx, pos.y - a.cy);
    const n = Math.ceil(Math.abs(s) / ctx.maximumCircularSweep - 1e-6);
    const z0 = pos.z;
    for (let i = 1; i <= n; i++) {
      const ang = a0 + s * i / n;
      arc = Object.assign({}, a, i === n ? {}
        : { x: a.cx + r * Math.cos(ang), y: a.cy + r * Math.sin(ang),
          z: z0 + (a.z - z0) * i / n });
      const end = { x: arc.x, y: arc.y, z: arc.z };
      ctx.onCircular(a.cw, a.cx, a.cy, z0, end.x, end.y, end.z, a.feed);
      pos = end;
    }
  }

  ctx.onOpen();
  if (ctx.unit !== g.MM) throw new Error('unit is not mm');
  job.sections.forEach((s, i) => {
    params['operation-comment'] = s.name;
    if (s.feed) params['operation:tool_feedCutting'] = s.feed;
    ctx.tool = Object.assign({ type: g.TOOL_PLASMA_CUTTER, kerfWidth: 1.5 },
      s.tool);
    const mode = s.jetMode || 0;
    ctx.currentSection = {
      workOffset: s.workOffset || 0,
      workPlane: { forward: s.forward || { x: 0, y: 0, z: 1 } },
      getType: () => (s.type === undefined ? g.TYPE_JET : s.type),
      getJetMode: () => mode,
      isMultiAxis: () => !!s.multiAxis,
    };
    ctx.isFirstSection = () => i === 0;
    ctx.onSection();
    s.moves.forEach((m) => {
      const to = Object.assign({}, pos, m.to);
      if (m.t === 'rapid') ctx.onRapid(to.x, to.y, to.z);
      else if (m.t === 'line') ctx.onLinear(to.x, to.y, to.z, m.feed);
      else if (m.t === 'arc') {
        circular(Object.assign({ feed: m.feed, cw: m.cw, cx: m.c[0],
          cy: m.c[1], plane: m.plane }, to));
      } else if (m.t === 'power') ctx.onPower(m.on);
      else if (m.t === 'comp') {
        ctx.radiusCompensation = m.mode;
        ctx.onRadiusCompensation();
      } else if (m.t === 'dwell') ctx.onDwell(m.s);
      else if (m.t === 'command') ctx.onCommand(g['COMMAND_' + m.c]);
      if (m.to) pos = to;
    });
    ctx.onSectionEnd();
  });
  ctx.onClose();
  return out.join('\n') + '\n';
}
