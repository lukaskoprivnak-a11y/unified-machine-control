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
  return {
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
    // rotary axis A
    rotary: { gear: 1, workpiece_dia: 0 },
  };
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
    extra_axes: 'no',             // yes | no | skip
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

// Every claimed port: [{port, owner}] (owner = text key for the UI)
export function portClaims(s) {
  const out = [];
  for (const a of activeAxes(s)) {
    const ax = s.axes[a];
    for (let k = 0; k < (ax.motors === 2 ? 2 : 1); k++) {
      if (ax.ports[k] && ax.ports[k] !== 'manual') {
        out.push({ port: ax.ports[k], kind: 'motor',
                                  owner: a.toUpperCase() + (k ? '2' : '') });
      }
    }
    for (const key of ['port', 'port2']) {
      if (ax.es[key]) out.push({ port: 'in:' + ax.es[key], kind: 'input',
                                 owner: a.toUpperCase() + ' endstop' });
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
  for (const a of activeAxes(s)) {
    const ax = s.axes[a];
    const step = { x: STEP.axisX, y: STEP.axisY, z: STEP.axisZ,
                   a: STEP.axisA }[a];
    if (!(axisSteps(ax).value > 0)) {
      out.push({ step, key: 'v_steps', level: 'err', args: { axis: a } });
    }
    if (!(Number(ax.travel_max) > Number(ax.travel_min))) {
      out.push({ step: STEP.workspace, key: 'v_travel', level: 'err', args: { axis: a } });
    }
    if (b && !ax.ports[0]) {
      out.push({ step, key: 'v_port', level: 'err', args: { axis: a } });
    }
    if (ax.motors === 2 && b && !ax.ports[1]) {
      out.push({ step, key: 'v_port2', level: 'err', args: { axis: a } });
    }
    if (ax.driver_kind === 'external' && maxStepRate(ax) > 200000) {
      out.push({ step, key: 'v_rate', level: 'warn', args: { axis: a,
        rate: maxStepRate(ax) } });
    }
    if (ax.es.kind === 'sensorless') {
      const onboard = ax.driver_kind === 'onboard';
      if (!onboard) out.push({ step: STEP.limits, key: 'v_sensorless_ext',
                               level: 'err', args: { axis: a } });
      else if (s.machine === 'plasma') {
        out.push({ step: STEP.limits, key: 'v_sensorless_heavy', level: 'warn',
                   args: { axis: a } });
      }
    }
  }
  for (const c of portConflicts(s)) {
    out.push({ step: 0, key: 'v_conflict', level: 'err', args: c });
  }
  if (s.machine === 'plasma') {
    if (!s.plasma.torch && !s.plasma.torch_pin) {
      out.push({ step: STEP.periph, key: 'v_torch', level: 'err' });
    }
  }
  return out;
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
  for (const a of activeAxes(s)) {
    const ax = s.axes[a];
    const n = ax.motors === 2 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const slot = slotOf(b, ax.ports[k], ax, k);
      const name = 'stepper_' + a + (k ? '1' : '');
      L.push('# ' + a.toUpperCase() + (n > 1 ? (k + 1) : '')
        + (slot ? ' on ' + slot.id : ' (TODO port)'));
      L.push('[' + name + ']');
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
    s.z = Object.assign(base.z, o.z);
    s.plasma = Object.assign(base.plasma, o.plasma);
    return s;
  } catch (e) {
    return null;
  }
}
