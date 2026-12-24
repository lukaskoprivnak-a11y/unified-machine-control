// Unimo Studio: model of the first-run setup wizard (new, 13 steps)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The state of the wizard, the board catalogue, calculations (steps/mm),
// port collision checks and the generators of machine.cfg (Unimo Core)
// and config.yaml (FluidNC). No DOM, no translations, no passwords: the
// module is shared by the browser and the unit tests
// (node test/studio/wizard_model_test.mjs). Reuses the drive maths of
// setup-model.js.
import { stepsPerMm, travelPerRev, round3 } from './setup-model.js';

export const STEP_COUNT = 13;
// Step numbers (the workspace step 4 was added in v0.3.0: saved progress
// of an older wizard (state v1) is shifted by one from step 4 on)
export const STEP = { welcome: 1, type: 2, board: 3, workspace: 4,
  axisX: 5, axisY: 6, axisZ: 7, axisA: 8, limits: 9, periph: 10,
  summary: 11, connect: 12, done: 13 };

// Work area presets in mm {x: [min, max], y: [...], z: [...]}; Z zero up
// means the Z axis homes on its upper end (position_endstop = max)
export const WORKSPACE_PRESETS = {
  plasma: { x: [0, 2700], y: [0, 1300], z: [-280, 0], zero: 'top' } };

export function applyWorkspace(s, p) {
  for (const a of ['x', 'y', 'z']) {
    s.axes[a].travel_min = p[a][0];
    s.axes[a].travel_max = p[a][1];
  }
  s.z.zero = p.zero;
  syncZeroDir(s);
}

// Z zero at the top: the axis homes up (endstop at position_max);
// zero at the bottom: homes down (endstop at position_min)
export function syncZeroDir(s) {
  s.axes.z.es.dir = s.z.zero === 'bottom' ? 'min' : 'max';
}
export const MACHINE_TYPES = [
  { id: 'plasma', ready: true }, { id: 'laser', ready: false },
  { id: 'lathe', ready: false }, { id: 'printer', ready: false },
  { id: 'mill', ready: false }, { id: 'arm', ready: false }];
export const MICROSTEPS = [1, 2, 4, 8, 16, 32, 64, 128, 256];

// ------------------------------------------------------------ catalogue
// core: boards-core.json (generated from config/generic-*.cfg),
// cur: boards-curated.json, mot: motors.json
export function buildCatalogue(core, cur, mot) {
  const boards = {};
  for (const [id, b] of Object.entries(core)) {
    boards[id] = Object.assign({ detail: false }, b, {
      id, name: (cur.name_overrides || {})[id] || b.name });
  }
  for (const [id, b] of Object.entries(cur.boards)) {
    boards[id] = Object.assign({}, boards[id] || {}, b, { id });
  }
  for (const id of cur.detail_ids || []) {
    if (boards[id]) boards[id].detail = true;
  }
  return { processors: cur.processors, boards, motors: mot };
}

export function boardsOf(cat, family) {
  return Object.values(cat.boards).filter((b) => b.family === family)
    .sort((a, b) => (b.detail - a.detail) || a.name.localeCompare(b.name));
}

// ------------------------------------------------------------ state
export function emptyAxis(axis) {
  const z = axis === 'z';
  const ax = {
    enabled: axis !== 'a', motors: 1, step_deg: 1.8, current: 2.8,
    driver_kind: 'external', driver: 'tb6600', microstep: 8, invert: false,
    drive: z ? 'screw' : 'rack', module: 1.5, teeth: 20, lead: 5, pitch: 2,
    belt_teeth: 20, ratio: 1, steps_per_mm_override: null,
    travel_min: 0, travel_max: z ? 150 : 1000, max_rate: z ? 600 : 6000,
    accel: z ? 100 : 500,
    ports: [null, null],          // slot ids or 'manual' (2nd: two motors)
    pins: [{}, {}],               // typed pins for port 'manual'
    squaring: { enabled: true, max_diff: 20 },
    es: {                          // endstop (step 8)
      kind: 'npn', contact: 'nc', dir: 'min', speed: 20, retract: 5,
      port: null, port2: null, pin: '', pin2: '' },
    // rotary axis A and auxiliary axes (v0.7.2)
    rotary: { gear: 1, workpiece_dia: 0 },
    name: '', home: 'none', backlash: 0,
  };
  return axis === 'a' ? rotaryDefaults(ax) : ax;
}

// The rotary axis A: degrees, a gearbox, no end switches by default
function rotaryDefaults(ax) {
  ax.drive = 'rotary';
  ax.max_rate = 1800;       // deg/min
  ax.accel = 360;           // deg/s2
  ax.home = 'none';
  return ax;
}

export function newState() {
  const st = newStateBase();
  applyWorkspace(st, WORKSPACE_PRESETS.plasma);
  return st;
}

function newStateBase() {
  return {
    v: 2, step: 1, machine: 'plasma', cpu: 'stm32', board: '',
    axes: { x: emptyAxis('x'), y: emptyAxis('y'), z: emptyAxis('z'),
            a: emptyAxis('a') },
    extra_axes: 'no',             // yes | no (derived from the roles)
    ws_edited: false,             // the work area was changed by the user
    z: { zero: 'top', probe: 'floating', probe_port: null, probe_pin: '',
         probe_offset: 0 },
    plasma: { torch: null, arc_ok: null, thc: null, lifter: null,
              torch_pin: '', arc_ok_pin: '', thc_pin: '', lifter_pin: '',
              arc_ok_invert: true },
    mcu_serial: '',
    fw_link: 'usb',               // usb | uart (board without CM4)
  };
}

// ------------------------------------------------------------ axis maths
export function axisDrive(ax) {
  const steps_rev = Math.round(360 / (Number(ax.step_deg) || 1.8));
  return Object.assign({}, ax, { steps_rev });
}

// Calculated steps/mm and the value in force (manual override wins)
export function axisSteps(ax) {
  const d = axisDrive(ax);
  const auto = ax.drive === 'rotary'
    ? d.steps_rev * d.microstep * (Number(ax.rotary.gear) || 1) / 360
    : stepsPerMm(d);
  const ov = Number(ax.steps_per_mm_override);
  const value = ov > 0 ? ov : auto;
  return { auto: round3(auto), value: round3(value), manual: ov > 0,
           raw: value };
}

// Klipper rotation_distance for one motor turn (mm or degrees)
export function rotationDistance(ax) {
  const s = axisSteps(ax).raw;
  if (!(s > 0)) return 0;
  return round3(axisDrive(ax).steps_rev * ax.microstep / s);
}

// Step rate the driver has to deliver at the maximum speed (pulses/s)
export function maxStepRate(ax) {
  return Math.round(axisSteps(ax).value * ax.max_rate / 60);
}

export { travelPerRev };

// ------------------------------------------------------------ ports
export function activeAxes(s) {
  return ['x', 'y', 'z', 'a'].filter((a) => s.axes[a].enabled
    && (a !== 'a' || s.extra_axes === 'yes'));
}

// Auxiliary axes: one per motor output given the role "auxiliary linear /
// rotary axis" (axes u_<output id>), named by the user
export function auxKeys(s) {
  return Object.keys(s.axes).filter((k) => /^u_/.test(k));
}

// Every axis with a motor and its own set-up form
export function driveAxes(s) {
  return activeAxes(s).concat(auxKeys(s));
}

// Axes written as [manual_stepper] + [cnc_axis]: A and the auxiliary ones
export function extraAxes(s) {
  return driveAxes(s).filter((a) => a === 'a' || /^u_/.test(a));
}

export function isRotary(ax) { return ax.drive === 'rotary'; }

// Direction of the second (parallel) motor of an axis: its own choice when
// set, else the same as the main motor
export function dirInvert(ax, k) {
  if (k === 1 && ax.invert2 !== undefined && ax.invert2 !== null) {
    return !!ax.invert2;
  }
  return !!ax.invert;
}

// The name the user sees
export function axisLabel(s, a) {
  if (/^u_/.test(a)) return (s.axes[a].name || '').trim() || a.slice(2);
  return a.toUpperCase();
}

function slug(name) {
  return String(name || '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

// Section name of an extra axis in machine.cfg (unique, [a-z0-9_])
export function axisNames(s) {
  const used = new Set(['x', 'y', 'z']);
  const out = {};
  for (const a of extraAxes(s)) {
    let n = a === 'a' ? 'a' : slug(s.axes[a].name);
    if (!n || (a !== 'a' && used.has(n))) n = 'aux_' + a.slice(2).toLowerCase();
    while (used.has(n)) n += '_';
    used.add(n);
    out[a] = n;
  }
  return out;
}

// ---- roles of the motor outputs (M1..Mn of the chosen board) ----------
// What each output does, derived from the ports of the axes (so the old
// per-axis choice and the table of roles are one and the same data)
export const ROLES = ['x', 'x2', 'y', 'y2', 'z', 'z2', 'a', 'a2', 'lin',
  'rot'];

export function slotRoles(s) {
  const out = {};
  for (const a of ['x', 'y', 'z']) {
    const ax = s.axes[a];
    if (ax.ports[0] && ax.ports[0] !== 'manual') out[ax.ports[0]] = a;
    if (ax.motors === 2 && ax.ports[1] && ax.ports[1] !== 'manual') {
      out[ax.ports[1]] = a + '2';
    }
  }
  if (activeAxes(s).includes('a') && s.axes.a.ports[0]
      && s.axes.a.ports[0] !== 'manual') out[s.axes.a.ports[0]] = 'a';
  // A2: the second motor of A (the rear chuck), turns together with A
  if (activeAxes(s).includes('a') && s.axes.a.motors === 2
      && s.axes.a.ports[1] && s.axes.a.ports[1] !== 'manual') {
    out[s.axes.a.ports[1]] = 'a2';
  }
  for (const k of auxKeys(s)) {
    const p = s.axes[k].ports[0];
    if (p && p !== 'manual') out[p] = isRotary(s.axes[k]) ? 'rot' : 'lin';
  }
  return out;
}

// Number of motor outputs of the board (not a fixed 8)
export function slotCount(b) { return ((b && b.slots) || []).length; }

function freeSlot(s, slot) {
  for (const a of ['x', 'y', 'z', 'a']) {
    const ax = s.axes[a];
    ax.ports.forEach((p, k) => {
      if (p === slot) {
        ax.ports[k] = null;
        if (k === 1) ax.motors = 1;
      }
    });
  }
  delete s.axes['u_' + slot];
  if (!s.axes.a.ports[0] && !auxKeys(s).length) s.extra_axes = 'no';
}

// Give an output a role ('' = unused). A role of the fixed axes can be held
// by one output only: the previous holder is released.
export function setRole(s, slot, role) {
  freeSlot(s, slot);
  if (!role) return;
  if (role === 'lin' || role === 'rot') {
    const ax = emptyAxis('u');
    ax.enabled = true;
    ax.travel_min = 0;
    ax.travel_max = 1000;
    ax.max_rate = 1200;
    ax.accel = 200;
    if (role === 'rot') rotaryDefaults(ax); else ax.drive = 'screw';
    ax.ports = [slot, null];
    s.axes['u_' + slot] = ax;
    s.extra_axes = 'yes';
    return;
  }
  const base = role[0];
  const second = role.length === 2;
  if (base === 'a') {
    const keep = second ? s.axes.a.ports[0] : null;
    const second2 = second ? null : s.axes.a.ports[1];
    rotaryDefaults(s.axes.a);
    s.axes.a.enabled = true;
    if (second) {
      s.axes.a.ports = [keep, slot];
      s.axes.a.motors = 2;
    } else {
      s.axes.a.ports = [slot, second2];
      s.axes.a.motors = second2 ? 2 : 1;
    }
    s.extra_axes = 'yes';
    return;
  }
  const ax = s.axes[base];
  if (second) { ax.ports[1] = slot; ax.motors = 2; } else ax.ports[0] = slot;
}

// ---- the list of axes (v0.7.4): add, move to another output, remove ----
// Order of the list: the main axes first, the parallel motor right after
// its axis, then A, A2 and the auxiliary axes in the order of the outputs.
const LIST_ORDER = ['x', 'x2', 'y', 'y2', 'z', 'z2', 'a', 'a2'];

// -> [{role, slot, label, kind, axis, parent}]; kind: main | parallel |
// rotary | aux; axis = key in s.axes; parent = the role it follows (x2 -> x)
export function axisEntries(s) {
  const roles = slotRoles(s);
  const out = [];
  for (const r of LIST_ORDER) {
    const slot = Object.keys(roles).find((k) => roles[k] === r);
    if (!slot) continue;
    const base = r[0];
    out.push({ role: r, slot, axis: base,
      label: r === 'a' ? 'A' : r.toUpperCase(),
      kind: r.length === 2 ? 'parallel' : (base === 'a' ? 'rotary' : 'main'),
      parent: r.length === 2 ? base : '' });
  }
  for (const k of auxKeys(s)) {
    const slot = k.slice(2);
    out.push({ role: isRotary(s.axes[k]) ? 'rot' : 'lin', slot, axis: k,
      label: axisLabel(s, k), kind: 'aux', parent: '' });
  }
  return out;
}

// Outputs of the board that have a job / that are free
export function usedOutputs(s, b) {
  const roles = slotRoles(s);
  return ((b && b.slots) || []).filter((sl) => roles[sl.id]).length;
}

export function freeOutputs(s, b) {
  const roles = slotRoles(s);
  return ((b && b.slots) || []).filter((sl) => !roles[sl.id])
    .map((sl) => sl.id);
}

// Roles that can be added now -> [{role, why}] (why = '' when possible;
// else a key of the reason: held | needs)
export function addableRoles(s) {
  const roles = slotRoles(s);
  const has = (r) => Object.values(roles).includes(r);
  const out = [];
  for (const r of LIST_ORDER.concat(['lin', 'rot'])) {
    let why = '';
    if (r !== 'lin' && r !== 'rot' && has(r)) why = 'held';
    else if (r.length === 2 && !has(r[0])) why = 'needs';
    out.push({ role: r, why });
  }
  return out;
}

// Add an axis: role on an output (the first free one when `slot` is
// empty), the name for an auxiliary axis. -> '' or a key of the problem
export function addAxis(s, b, role, slot, name) {
  const free = freeOutputs(s, b);
  const sl = slot || free[0];
  if (!sl) return 'full';
  if (!free.includes(sl)) return 'taken';
  const r = addableRoles(s).find((x) => x.role === role);
  if (!r) return 'role';
  if (r.why) return r.why;
  setRole(s, sl, role);
  if (role === 'lin' || role === 'rot') {
    s.axes['u_' + sl].name = String(name || '').trim();
  }
  return '';
}

// Move the motor of an entry to another free output
export function moveAxis(s, b, slot, to) {
  if (!freeOutputs(s, b).includes(to)) return 'taken';
  const roles = slotRoles(s);
  const r = roles[slot];
  if (!r) return 'role';
  if (r === 'lin' || r === 'rot') {
    const ax = s.axes['u_' + slot];
    delete s.axes['u_' + slot];
    ax.ports[0] = to;
    s.axes['u_' + to] = ax;
    return '';
  }
  const ax = s.axes[r[0]];
  const k = r.length === 2 ? 1 : 0;
  ax.ports[k] = to;
  return '';
}

// Remove an axis. The main axes X Y Z stay (a machine needs them): only
// their parallel motors can go. Removing A takes A2 with it.
export function removeAxis(s, slot) {
  const roles = slotRoles(s);
  const r = roles[slot];
  if (!r) return 'role';
  if (r === 'x' || r === 'y' || r === 'z') return 'main';
  if (r === 'a') {
    s.axes.a.ports = [null, null];
    s.axes.a.motors = 1;
    s.axes.a.enabled = false;
    s.extra_axes = auxKeys(s).length ? 'yes' : 'no';
    return '';
  }
  setRole(s, slot, '');
  return '';
}

// ---- the preset "My machine": the axes of the 3D model (v0.7.4) ---------
// X (+X2) rack module 1.5 / 20 teeth, 16.977 steps/mm; Y 48 steps/mm;
// Z screw 1605 (lead 5), 320 steps/mm; A (+A2) with a 6:1 gearbox,
// 26.667 steps/deg, all at 1/8 microstep, motors 2.0 A. The dimensions are
// those of the simulation: measure the real machine before using them.
export const MY_MACHINE = {
  board: 'manta_m8p_v2',
  roles: [['M1', 'x'], ['M2', 'x2'], ['M3', 'y'], ['M4', 'z'], ['M5', 'a'],
    ['M6', 'a2']],
  area: { x: [-42, 2542], y: [-10, 1260], z: [-294, 0] },
};

export function applyMyMachine(s, b) {
  const slots = ((b && b.slots) || []).map((x) => x.id);
  if (MY_MACHINE.roles.some(([slot]) => !slots.includes(slot))) return 'slots';
  for (const id of slots) setRole(s, id, '');
  for (const [slot, role] of MY_MACHINE.roles) setRole(s, slot, role);
  for (const a of ['x', 'y', 'z', 'a']) {
    const ax = s.axes[a];
    ax.current = 2.0; ax.step_deg = 1.8; ax.microstep = 8;
    ax.invert = false; ax.invert2 = null;
  }
  const x = s.axes.x;
  Object.assign(x, { drive: 'rack', module: 1.5, teeth: 20, ratio: 1,
    steps_per_mm_override: null });
  const y = s.axes.y;
  Object.assign(y, { drive: 'belt', pitch: 2, belt_teeth: 20, ratio: 1,
    steps_per_mm_override: 48 });
  const z = s.axes.z;
  Object.assign(z, { drive: 'screw', lead: 5, ratio: 1,
    steps_per_mm_override: null });
  s.axes.a.rotary.gear = 6;
  s.axes.a.max_rate = 360 * 60;     // 360 deg/s
  s.axes.a.accel = 360;
  s.axes.x.motors = 2; s.axes.x.ports = ['M1', 'M2'];
  for (const k of ['x', 'y', 'z']) {
    s.axes[k].travel_min = MY_MACHINE.area[k][0];
    s.axes[k].travel_max = MY_MACHINE.area[k][1];
  }
  s.ws_edited = true;
  s.z.zero = 'top';
  syncZeroDir(s);
  return '';
}

function rawPin(p) {
  return String(p || '').replace(/^[\^!~\s]+/, '').trim().toLowerCase();
}

// Every claimed port: [{port, owner}] (owner = text key for the UI)
export function portClaims(s) {
  const out = [];
  for (const a of driveAxes(s)) {
    const ax = s.axes[a];
    const who = axisLabel(s, a);
    for (let k = 0; k < (ax.motors === 2 ? 2 : 1); k++) {
      if (ax.ports[k] && ax.ports[k] !== 'manual') {
        out.push({ port: ax.ports[k], kind: 'motor',
                                  owner: who + (k ? '2' : '') });
      } else if (ax.ports[k] === 'manual' && ax.pins[k]) {
        // pins typed by hand count as well: one pin, one job
        for (const key of ['step', 'dir', 'enable']) {
          const pin = rawPin(ax.pins[k][key]);
          if (pin) out.push({ port: 'pin:' + pin, kind: 'pin',
            owner: who + (k ? '2' : '') });
        }
      }
    }
    for (const [key, pkey] of [['port', 'pin'], ['port2', 'pin2']]) {
      if (ax.es[key]) out.push({ port: 'in:' + ax.es[key], kind: 'input',
                                 owner: who + ' endstop' });
      else if (rawPin(ax.es[pkey])) {
        out.push({ port: 'pin:' + rawPin(ax.es[pkey]), kind: 'pin',
          owner: who + ' endstop' });
      }
    }
  }
  if (s.z.probe_port) {
    out.push({ port: 'in:' + s.z.probe_port, kind: 'input', owner: 'probe' });
  }
  const p = s.plasma;
  if (s.machine === 'plasma') {
    if (p.torch) out.push({ port: 'out:' + p.torch, kind: 'output',
                            owner: 'torch' });
    if (p.arc_ok) out.push({ port: 'in:' + p.arc_ok, kind: 'input',
                             owner: 'arc_ok' });
    if (p.thc) out.push({ port: 'in:' + p.thc, kind: 'input', owner: 'thc' });
    if (p.lifter) out.push({ port: 'out:' + p.lifter, kind: 'output',
                             owner: 'lifter' });
  }
  return out;
}

// -> [{port, owners: [...]}] for ports used more than once
export function portConflicts(s) {
  const by = {};
  for (const c of portClaims(s)) (by[c.port] = by[c.port] || []).push(c.owner);
  return Object.entries(by).filter(([, o]) => o.length > 1)
    .map(([port, owners]) => ({ port, owners }));
}

// Conflict of one proposed port: owner names that already use it
export function portOwners(s, port, except) {
  return portClaims(s).filter((c) => c.port === port && c.owner !== except)
    .map((c) => c.owner);
}

// ------------------------------------------------------------ validation
// -> [{step, key, level: 'err'|'warn', args}] (keys are translated by UI)
export function validate(s, cat) {
  const out = [];
  const b = cat && cat.boards[s.board];
  if (!s.board) out.push({ step: 3, key: 'v_board', level: 'err' });
  const seen = {};
  for (const a of driveAxes(s)) {
    const ax = s.axes[a];
    const label = axisLabel(s, a);
    const step = { x: STEP.axisX, y: STEP.axisY, z: STEP.axisZ,
                   a: STEP.axisA }[a] || STEP.axisA;
    const rot = isRotary(ax);
    if (!(axisSteps(ax).value > 0)) {
      out.push({ step, key: 'v_steps', level: 'err', args: { axis: label } });
    }
    if (!rot && !(Number(ax.travel_max) > Number(ax.travel_min))) {
      out.push({ step: /^u_/.test(a) ? STEP.axisA : STEP.workspace,
        key: 'v_travel', level: 'err', args: { axis: label } });
    }
    if (b && !ax.ports[0]) {
      out.push({ step, key: 'v_port', level: 'err', args: { axis: label } });
    }
    if (ax.motors === 2 && b && !ax.ports[1]) {
      out.push({ step, key: 'v_port2', level: 'err', args: { axis: label } });
    }
    if (ax.driver_kind === 'external' && maxStepRate(ax) > 200000) {
      out.push({ step, key: 'v_rate', level: 'warn', args: { axis: label,
        rate: maxStepRate(ax) } });
    }
    if (/^u_/.test(a)) {
      // an auxiliary axis needs a name of its own
      const nm = (ax.name || '').trim();
      if (!nm) out.push({ step, key: 'v_auxname', level: 'err',
        args: { axis: label } });
      else if (seen[slug(nm)] || ['x', 'y', 'z', 'a'].includes(slug(nm))) out.push({ step, key: 'v_auxdup', level: 'err',
        args: { axis: label } });
      seen[slug(nm)] = true;
    }
    if (ax.es.kind === 'sensorless') {
      const onboard = ax.driver_kind === 'onboard';
      if (a === 'a' || /^u_/.test(a)) {
        if (ax.home !== 'none') out.push({ step, key: 'v_sensorless_aux',
          level: 'err', args: { axis: label } });
      } else if (!onboard) out.push({ step: STEP.limits,
        key: 'v_sensorless_ext', level: 'err', args: { axis: label } });
      else if (s.machine === 'plasma') {
        out.push({ step: STEP.limits, key: 'v_sensorless_heavy', level: 'warn',
                   args: { axis: label } });
      }
    }
  }
  for (const a of ['x', 'y', 'z', 'a']) {
    const ax = s.axes[a];
    // a second motor needs the first one (X2 without X is meaningless)
    if (ax.motors === 2 && !ax.ports[0] && ax.ports[1]) {
      out.push({ step: 3, key: 'v_pair', level: 'err',
        args: { axis: a.toUpperCase() } });
    }
  }
  for (const c of portConflicts(s)) {
    out.push({ step: 3, key: 'v_conflict', level: 'err', args: c });
  }
  if (s.machine === 'plasma') {
    if (!s.plasma.torch && !s.plasma.torch_pin) {
      out.push({ step: STEP.periph, key: 'v_torch', level: 'err' });
    }
  }
  if (workspaceIsDefault(s)) {
    out.push({ step: STEP.workspace, key: 'v_ws_default', level: 'warn' });
  }
  return out;
}

// The work area was never changed from the preset: a plasma table of a
// different size would be limited wrongly
export function workspaceIsDefault(s) {
  const p = WORKSPACE_PRESETS[s.machine];
  if (!p) return false;
  return ['x', 'y', 'z'].every((a) => Number(s.axes[a].travel_min) === p[a][0]
    && Number(s.axes[a].travel_max) === p[a][1]) && !s.ws_edited;
}

// ------------------------------------------------------------ Klipper pin
// Pin of a sensor: NPN and mechanical switches are pulled up, PNP is not;
// "!" when the logical level is inverted (see setup-model corePin)
export function sensorPin(pin, kind, contact) {
  const pnp = kind === 'pnp';
  const activeLow = pnp ? contact === 'nc' : contact !== 'nc';
  const raw = String(pin || '').replace(/^[\^!~]+/, '');
  return (pnp ? '' : '^') + (activeLow ? '!' : '') + raw;
}

// Slot of a motor: from the board catalogue, or the pins typed by hand
// (port 'manual', for boards without a detailed port map)
function slotOf(b, id, ax, k) {
  if (id === 'manual') {
    const p = (ax && ax.pins && ax.pins[k]) || {};
    return p.step ? { id: 'manual', step: p.step, dir: p.dir || '',
                      enable: p.enable || '' } : null;
  }
  return b && (b.slots || []).find((x) => x.id === id);
}

function inputPin(b, port, manual) {
  if (manual) return String(manual).trim();
  const p = port && (b.inputs || []).find((x) => x.id === port);
  return p ? p.pin.replace(/^[\^!~]+/, '') : '';
}

function outputPin(b, port, manual) {
  if (manual) return String(manual).trim();
  const p = port && (b.outputs || []).find((x) => x.id === port);
  return p ? p.pin : '';
}

// ------------------------------------------------------------ machine.cfg
function f(v) { return String(round3(Number(v))); }

// Lines of the [mcu] section for the chosen connection of the board
export function mcuSection(s, b) {
  const ub = b && b.firmware && b.firmware.uart;
  if (s.fw_link === 'uart' && ub) {
    return ['[mcu]', 'serial: ' + (ub.device || '/dev/ttyAMA0'),
      'baud: ' + (ub.baud || 250000), 'restart_method: command'];
  }
  return ['[mcu]', 'serial: ' + (s.mcu_serial
    || '/dev/serial/by-id/TODO-after-flashing')];
}

// Replace ONLY the [mcu] section of an existing config text (the user's
// own edits elsewhere stay untouched). Without such a section it is
// added at the top. Returns the new text.
export function patchMcuSection(text, s, b) {
  const lines = String(text).split('\n');
  const eol = /\r\n/.test(text) ? '\r' : '';
  const fresh = mcuSection(s, b).map((x) => x + eol);
  const start = lines.findIndex((l) => /^\[mcu\]\s*$/.test(l.replace('\r', '')));
  if (start < 0) return fresh.join('\n') + '\n' + eol + '\n' + lines.join('\n');
  let end = start + 1;
  while (end < lines.length && !/^\[[^\]]+\]/.test(lines[end])) end++;
  // keep comment lines and blank lines that trail the section
  let last = end;
  while (last > start + 1 && /^\s*(#.*)?$/.test(lines[last - 1].replace('\r', ''))) last--;
  // keys other than the ones the wizard owns survive (e.g. canbus_uuid
  // is not kept: the connection changes)
  const keep = lines.slice(start + 1, last).filter((l) => /^\s*#/.test(l));
  return lines.slice(0, start).concat(fresh, keep, lines.slice(last))
    .join('\n');
}

export function toPrinterCfg(s, cat, opts) {
  const o = opts || {};
  const b = cat.boards[s.board];
  const L = [];
  const date = o.date || new Date().toISOString().slice(0, 10);
  L.push('# Generated by the Unimo setup wizard ' + date
    + (b ? ' (' + b.name + ')' : ''), '');
  L.push('[machine]', 'type: ' + (s.machine === 'plasma' ? 'plasma'
    : s.machine === 'mill' ? 'mill' : s.machine === 'laser' ? 'laser'
      : 'printer'), '');
  L.push(...mcuSection(s, b), '');
  const ax3 = ['x', 'y', 'z'].filter((a) => s.axes[a].enabled);
  const xy = ax3.filter((a) => a !== 'z').map((a) => s.axes[a]);
  const vel = Math.min(...xy.map((x) => x.max_rate / 60));
  const acc = Math.min(...xy.map((x) => x.accel));
  L.push('[printer]', 'kinematics: cartesian',
    'max_velocity: ' + Math.round(isFinite(vel) ? vel : 100),
    'max_accel: ' + Math.round(isFinite(acc) ? acc : 500),
    'max_z_velocity: ' + Math.round(s.axes.z.max_rate / 60),
    'max_z_accel: ' + Math.round(s.axes.z.accel), '');
  const tmc = [];
  for (const a of activeAxes(s).filter((x) => x !== 'a')) {
    const ax = s.axes[a];
    const n = ax.motors === 2 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const slot = slotOf(b, ax.ports[k], ax, k);
      const name = 'stepper_' + a + (k ? '1' : '');
      L.push('# ' + a.toUpperCase() + (n > 1 ? (k + 1) : '')
        + (slot ? ' on ' + slot.id : ' (TODO port)'));
      L.push('[' + name + ']');
      L.push('step_pin: ' + (slot ? slot.step : 'TODO'));
      L.push('dir_pin: ' + (dirInvert(ax, k) ? '!' : '')
        + (slot ? slot.dir.replace(/^!/, '') : 'TODO'));
      L.push('enable_pin: ' + (slot ? slot.enable : '!TODO'));
      L.push('microsteps: ' + ax.microstep,
        'rotation_distance: ' + f(rotationDistance(ax)),
        'full_steps_per_rotation: ' + axisDrive(ax).steps_rev);
      if (ax.driver_kind === 'external') {
        const d = (cat.motors.drivers.external.find((x) => x.id === ax.driver)
          || { pulse_us: 10 });
        L.push('step_pulse_duration: ' + (d.pulse_us / 1e6).toFixed(6));
      }
      const es = ax.es;
      const port = k ? es.port2 : es.port;
      const manual = k ? es.pin2 : es.pin;
      if (es.kind === 'sensorless') {
        L.push('endstop_pin: tmc' + ax.driver.replace(/^tmc/, '')
          + '_' + name + ':virtual_endstop');
      } else {
        const pin = inputPin(b, port, manual);
        L.push('endstop_pin: ' + (pin ? sensorPin(pin, es.kind, es.contact)
          : '# TODO endstop pin'));
      }
      const max = es.dir === 'max';
      L.push('position_min: ' + f(ax.travel_min),
        'position_endstop: ' + f(max ? ax.travel_max : ax.travel_min),
        'position_max: ' + f(ax.travel_max));
      if (max && es.kind !== 'sensorless') L.push('homing_positive_dir: true');
      L.push('homing_speed: ' + Math.max(1, Math.round(es.speed)),
        'homing_retract_dist: ' + f(es.retract));
      L.push('');
      if (ax.driver_kind === 'onboard') {
        tmc.push({ name, ax, slot });
      }
    }
    if (n === 2 && ax.squaring.enabled) {
      // Squaring needs no extra section: every motor of the axis has its
      // own endstop_pin and homes on it (see stepper_x1 in
      // config/sample-plasma-table-manta-m8p-v2.cfg)
      L.push('# ' + a.toUpperCase() + ' squaring: both motors home on their '
        + 'own endstop, check the difference after homing (max '
        + f(ax.squaring.max_diff) + ' mm)', '');
    }
  }
  // rotary axis A and auxiliary axes: a motor ([manual_stepper]) wrapped by
  // [cnc_axis] (limits, speed, backlash, torch guard); moved by hand only
  const names = axisNames(s);
  for (const a of extraAxes(s)) {
    const ax = s.axes[a];
    const nm = names[a];
    const label = axisLabel(s, a);
    const rot = isRotary(ax);
    const slot = slotOf(b, ax.ports[0], ax, 0);
    const sect = 'manual_stepper ' + nm;
    L.push('# ' + label + (slot ? ' on ' + slot.id : ' (TODO port)')
      + (rot ? ' (rotary, degrees)' : ' (auxiliary, mm)'));
    L.push('[' + sect + ']');
    L.push('step_pin: ' + (slot ? slot.step : 'TODO'));
    L.push('dir_pin: ' + (ax.invert ? '!' : '')
      + (slot ? slot.dir.replace(/^!/, '') : 'TODO'));
    L.push('enable_pin: ' + (slot ? slot.enable : '!TODO'));
    L.push('microsteps: ' + ax.microstep,
      'rotation_distance: ' + f(rotationDistance(ax)),
      'full_steps_per_rotation: ' + axisDrive(ax).steps_rev);
    if (ax.driver_kind === 'external') {
      const d = (cat.motors.drivers.external.find((x) => x.id === ax.driver)
        || { pulse_us: 10 });
      L.push('step_pulse_duration: ' + (d.pulse_us / 1e6).toFixed(6));
    }
    if (ax.home !== 'none' && ax.es.kind !== 'sensorless') {
      const pin = inputPin(b, ax.es.port, ax.es.pin);
      L.push('endstop_pin: ' + (pin ? sensorPin(pin, ax.es.kind, ax.es.contact)
        : '# TODO endstop pin'));
    }
    L.push('');
    const two = a === 'a' && ax.motors === 2;
    if (two) {
      // the rear chuck: its own motor, the same set-up as A
      const slot2 = slotOf(b, ax.ports[1], ax, 1);
      L.push('# A2 (the second motor of A, turns together with it)'
        + (slot2 ? ' on ' + slot2.id : ' (TODO port)'),
      '[manual_stepper ' + nm + '2]',
      'step_pin: ' + (slot2 ? slot2.step : 'TODO'),
      'dir_pin: ' + (dirInvert(ax, 1) ? '!' : '')
        + (slot2 ? slot2.dir.replace(/^!/, '') : 'TODO'),
      'enable_pin: ' + (slot2 ? slot2.enable : '!TODO'),
      'microsteps: ' + ax.microstep,
      'rotation_distance: ' + f(rotationDistance(ax)),
      'full_steps_per_rotation: ' + axisDrive(ax).steps_rev, '');
      if (ax.driver_kind === 'onboard') {
        tmc.push({ name: 'manual_stepper ' + nm + '2', ax, slot: slot2 });
      }
    }
    L.push('[cnc_axis ' + nm + ']', 'kind: ' + (rot ? 'rotary' : 'linear'),
      'role: ' + (a === 'a' ? 'rotary_a' : 'aux'), 'label: ' + label);
    if (two) L.push('follower: ' + nm + '2');
    if (!rot) {
      L.push('position_min: ' + f(ax.travel_min),
        'position_max: ' + f(ax.travel_max));
    }
    L.push('max_speed: ' + f(ax.max_rate / 60), 'accel: ' + f(ax.accel),
      'backlash: ' + f(Math.max(0, Number(ax.backlash) || 0)));
    if (ax.home !== 'none') {
      L.push('home: ' + ax.home, 'home_speed: '
        + Math.max(1, Math.round(ax.es.speed)));
    }
    if (a === 'a' && Number(ax.rotary.workpiece_dia) > 0) {
      L.push('max_radius: ' + f(Number(ax.rotary.workpiece_dia) / 2));
    }
    L.push('');
    if (ax.driver_kind === 'onboard') {
      tmc.push({ name: sect, ax, slot });
    }
  }
  for (const { name, ax, slot } of tmc) {
    const d = cat.motors.drivers.onboard.find((x) => x.id === ax.driver);
    const bus = d ? d.bus : 'uart';
    L.push('[' + ax.driver + ' ' + name + ']');
    if (bus === 'uart') {
      // Driver sockets of BTT boards use the same pin for CS (SPI
      // drivers) and UART (2209), so a sample that lists cs_pin serves
      const upin = slot && (slot.uart_pin || slot.cs_pin);
      L.push('uart_pin: ' + (upin || 'TODO'));
      if (slot && !slot.uart_pin && slot.cs_pin) {
        L.push('# pin taken from the CS pin of the socket, verify on the board');
      }
    } else {
      L.push('cs_pin: ' + ((slot && slot.cs_pin) || 'TODO'),
        '# TODO spi_bus / spi pins of the board');
    }
    L.push('run_current: ' + f(Math.min(ax.current / 1.41,
      d ? d.max_current : 2)),
      'stealthchop_threshold: 0', '');
  }
  const z = s.z;
  const zpin = inputPin(b, z.probe_port, z.probe_pin);
  if (zpin) {
    L.push('[cnc_probe]', 'pin: ' + (z.probe === 'ohmic' ? '' : '')
      + zpin.replace(/^[\^!~]+/, ''), '');
  }
  if (s.machine === 'plasma') {
    const p = s.plasma;
    const torch = outputPin(b, p.torch, p.torch_pin);
    L.push('[cnc_tool torch]', 'driver: relay',
      'pin: ' + (torch || 'TODO'));
    const arc = inputPin(b, p.arc_ok, p.arc_ok_pin);
    if (arc) {
      L.push('arc_ok_pin: ' + (p.arc_ok_invert ? '!' : '') + arc);
    }
    L.push('');
    const thc = inputPin(b, p.thc, p.thc_pin);
    if (thc) L.push('# THC input: ' + thc, '');
  }
  return L.join('\n');
}

// ------------------------------------------------------------ simulation
// "Use in the simulation": the simulated machine (virtual pins, no board)
// must never get the config of a real board. Only what the user set up is
// taken over: the work area of X Y Z and the extra axes, as a block with
// markers that is replaced the next time. Everything else (pins, drivers)
// of the simulated machine stays as it is.
export const SIM_BEGIN = '# --- unimo wizard (simulation) begin ---';
export const SIM_END = '# --- unimo wizard (simulation) end ---';

function sectionRange(lines, name) {
  const re = new RegExp('^\\[' + name + '\\]\\s*$');
  const start = lines.findIndex((l) => re.test(l.replace('\r', '')));
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && !/^\[[^\]]+\]/.test(lines[end])) end++;
  return [start, end];
}

export function simAxesBlock(s) {
  const names = axisNames(s);
  const L = [SIM_BEGIN, '# Written by the setup wizard for the simulation: '
    + 'virtual pins, nothing goes to a board.', ''];
  const n = extraAxes(s).length;
  extraAxes(s).forEach((a, i) => {
    const ax = s.axes[a];
    const nm = names[a];
    const rot = isRotary(ax);
    const base = 3 * i;
    if (a === 'a' && ax.motors === 2) {
      // A2 on virtual pins after those of all the axes
      L.push('[manual_stepper ' + nm + '2]',
        'step_pin: gpiochip1/gpio' + (3 * n),
        'dir_pin: ' + (dirInvert(ax, 1) ? '!' : '') + 'gpiochip1/gpio'
          + (3 * n + 1),
        'enable_pin: !gpiochip1/gpio' + (3 * n + 2),
        'microsteps: ' + ax.microstep,
        'rotation_distance: ' + f(rotationDistance(ax)),
        'full_steps_per_rotation: ' + axisDrive(ax).steps_rev, '');
    }
    L.push('[manual_stepper ' + nm + ']',
      'step_pin: gpiochip1/gpio' + base,
      'dir_pin: ' + (ax.invert ? '!' : '') + 'gpiochip1/gpio' + (base + 1),
      'enable_pin: !gpiochip1/gpio' + (base + 2),
      'microsteps: ' + ax.microstep,
      'rotation_distance: ' + f(rotationDistance(ax)),
      'full_steps_per_rotation: ' + axisDrive(ax).steps_rev, '',
      '[cnc_axis ' + nm + ']', 'kind: ' + (rot ? 'rotary' : 'linear'),
      'role: ' + (a === 'a' ? 'rotary_a' : 'aux'),
      'label: ' + axisLabel(s, a));
    if (a === 'a' && ax.motors === 2) L.push('follower: ' + nm + '2');
    if (!rot) {
      L.push('position_min: ' + f(ax.travel_min),
        'position_max: ' + f(ax.travel_max));
    }
    L.push('max_speed: ' + f(ax.max_rate / 60), 'accel: ' + f(ax.accel),
      'backlash: ' + f(Math.max(0, Number(ax.backlash) || 0)));
    if (a === 'a' && Number(ax.rotary.workpiece_dia) > 0) {
      L.push('max_radius: ' + f(Number(ax.rotary.workpiece_dia) / 2));
    }
    L.push('');
  });
  L.push(SIM_END);
  return L.join('\n');
}

// Returns the new text of the simulated machine's config
export function patchSimConfig(text, s) {
  const eol = /\r\n/.test(text) ? '\r' : '';
  let lines = String(text).split('\n');
  // an earlier block of the wizard goes away first
  const b0 = lines.findIndex((l) => l.replace('\r', '') === SIM_BEGIN);
  const b1 = lines.findIndex((l) => l.replace('\r', '') === SIM_END);
  if (b0 >= 0 && b1 > b0) lines.splice(b0, b1 - b0 + 1);
  // travel of X, Y, Z: the simulated machine runs from 0 to the length
  for (const a of ['x', 'y', 'z']) {
    const r = sectionRange(lines, 'stepper_' + a);
    if (!r) continue;
    const len = f(Number(s.axes[a].travel_max) - Number(s.axes[a].travel_min));
    let old = null;
    for (let i = r[0] + 1; i < r[1]; i++) {
      const m = /^position_max\s*[:=]\s*(\S+)/.exec(lines[i]);
      if (m) { old = m[1]; lines[i] = 'position_max: ' + len + eol; }
    }
    for (let i = r[0] + 1; i < r[1]; i++) {
      // a sensor at the top (Z) moves with the end of the travel
      const m = /^position_endstop\s*[:=]\s*(\S+)/.exec(lines[i]);
      if (m && old !== null && m[1] === old) {
        lines[i] = lines[i].replace(/^(position_endstop\s*[:=]\s*)\S+/,
          '$1' + len);
      }
    }
  }
  while (lines.length && lines[lines.length - 1].replace('\r', '') === '') {
    lines.pop();
  }
  if (extraAxes(s).length) {
    lines.push(eol, ...simAxesBlock(s).split('\n').map((x) => x + eol));
  }
  return lines.join('\n') + '\n';
}

// ------------------------------------------------------------ config.yaml
export function toFluidncYaml(s, cat, opts) {
  const o = opts || {};
  const b = cat.boards[s.board];
  const date = o.date || new Date().toISOString().slice(0, 10);
  const L = ['# Generated by the Unimo setup wizard ' + date
    + (b ? ' (' + b.name + ')' : ''),
  'name: ' + (b ? b.name : 'machine'), 'board: ' + (b ? b.name : 'unknown'),
  'meta: Unimo setup wizard', '', 'axes:'];
  L.push('  shared_stepper_disable_pin: NO_PIN');
  for (const a of ['x', 'y', 'z', 'a']) {
    if (!activeAxes(s).includes(a)) continue;
    const ax = s.axes[a];
    L.push('  ' + a + ':',
      '    steps_per_mm: ' + f(axisSteps(ax).value),
      '    max_rate_mm_per_min: ' + Math.round(ax.max_rate),
      '    acceleration_mm_per_sec2: ' + Math.round(ax.accel),
      '    max_travel_mm: ' + f(ax.travel_max - ax.travel_min),
      '    soft_limits: false', '    homing:',
      '      cycle: ' + ({ z: 1, x: 2, y: 2, a: 3 }[a]),
      '      positive_direction: ' + (ax.es.dir === 'max'),
      '      mpos_mm: ' + f(ax.es.dir === 'max' ? ax.travel_max
        : ax.travel_min),
      '      feed_mm_per_min: ' + Math.round(ax.es.speed * 6),
      '      seek_mm_per_min: ' + Math.round(ax.es.speed * 60),
      '      settle_ms: 500', '      seek_scaler: 1.1',
      '      feed_scaler: 1.1');
    const n = ax.motors === 2 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const slot = slotOf(b, ax.ports[k], ax, k);
      const es = k ? ax.es.port2 : ax.es.port;
      const pin = inputPin(b, es, k ? ax.es.pin2 : ax.es.pin);
      L.push('    motor' + k + ':');
      if (pin && ax.es.kind !== 'sensorless') {
        const sfx = sensorSuffixFnc(ax.es.kind, ax.es.contact);
        L.push('      limit_' + (ax.es.dir === 'max' ? 'all' : 'neg')
          + '_pin: ' + pin + sfx);
      }
      L.push('      standard_stepper:',
        '        step_pin: ' + (slot ? slot.step : 'NO_PIN'),
        '        direction_pin: ' + (slot ? slot.dir : 'NO_PIN')
          + (ax.invert ? ':low' : ''),
        '        disable_pin: ' + (slot ? slot.enable : 'NO_PIN'));
    }
  }
  L.push('');
  if (s.machine === 'plasma') {
    const torch = outputPin(b, s.plasma.torch, s.plasma.torch_pin);
    L.push('coolant:', '  flood_pin: ' + (torch || 'NO_PIN'));
    const arc = inputPin(b, s.plasma.arc_ok, s.plasma.arc_ok_pin);
    L.push('control:', '  # Arc OK input: ' + (arc || 'TODO'));
  }
  return L.join('\n') + '\n';
}

function sensorSuffixFnc(kind, contact) {
  const pnp = kind === 'pnp';
  const activeLow = pnp ? contact === 'nc' : contact !== 'nc';
  return (activeLow ? ':low' : '') + (pnp ? ':pd' : ':pu');
}

export const MAIN_CONFIG = 'machine.cfg';

// opts.file: name of the main config the running core loads (an older
// install may still load printer.cfg), default machine.cfg
export function generateConfig(s, cat, opts) {
  const b = cat.boards[s.board];
  if (b && b.backend === 'fluidnc') {
    return { file: 'config.yaml', text: toFluidncYaml(s, cat, opts) };
  }
  return { file: (opts && opts.file) || MAIN_CONFIG,
    text: toPrinterCfg(s, cat, opts) };
}

// Progress persisted between visits. Never contains passwords: the
// administrator password goes to the API server only.
export function serialize(s) {
  return JSON.stringify(s);
}

export function restore(text) {
  try {
    const o = JSON.parse(text);
    if (!o || (o.v !== 1 && o.v !== 2)) return null;
    if (o.v === 1) {
      // before v0.3.0: the workspace step did not exist
      if (o.step >= 4) o.step += 1;
      o.v = 2;
    }
    const base = newState();
    const s = Object.assign(base, o);
    for (const a of ['x', 'y', 'z', 'a']) {
      s.axes[a] = Object.assign(emptyAxis(a), (o.axes || {})[a] || {});
      s.axes[a].es = Object.assign(emptyAxis(a).es, ((o.axes || {})[a] || {}).es);
    }
    for (const k of Object.keys(o.axes || {})) {
      if (/^u_/.test(k)) {
        s.axes[k] = Object.assign(emptyAxis('u'), o.axes[k]);
        s.axes[k].es = Object.assign(emptyAxis('u').es, o.axes[k].es);
      }
    }
    s.z = Object.assign(base.z, o.z);
    s.plasma = Object.assign(base.plasma, o.plasma);
    return s;
  } catch (e) {
    return null;
  }
}
