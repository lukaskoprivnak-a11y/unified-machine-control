// Unimo Studio: machine description of the setup wizard
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// One description of the machine (the answers of the setup wizard) and
// two outputs from it:
//   - FluidNC: the board's config.yaml is changed IN PLACE, only in the
//     values the wizard asks about (comments, order and unknown keys
//     stay), see docs/design/fluidnc-backend.md "jeden zdroj pravdy",
//   - Unimo core: machine.cfg sections for the axes, probe and torch.
// No DOM and no translations here: the module is shared by the browser
// and the unit tests (node test/studio/setup_model_test.mjs).

export const AXES = ['x', 'y', 'z', 'a'];
export const TYPES = ['plasma', 'mill', 'laser'];
export const MICROSTEPS = [1, 2, 4, 8, 16, 32, 64];

// Boards. FluidNC connectors: [step, dir, disable]; "assumed" marks a
// table that was not checked against the print of the board yet.
export const BOARDS = {
  dobermann_s3: {
    name: 'Dobermann S3', backend: 'fluidnc', assumed: true,
    connectors: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
      id: String(n), label: String(n),
      pins: [0, 1, 2].map((k) => 'I2SO.' + (3 * (n - 1) + k)) })),
    inputs: ['gpio.42', 'gpio.41', 'gpio.40', 'gpio.39', 'gpio.38',
             'gpio.37', 'gpio.36', 'gpio.48', 'gpio.47', 'gpio.3'],
    outputs: ['gpio.5', 'gpio.45', 'gpio.46', 'gpio.4'],
  },
  manta_m8p_v2: {
    name: 'BTT Manta M8P v2', backend: 'core', assumed: false,
    connectors: [
      ['M1', 'PE6', 'PE5', 'PC14', 'PF4'], ['M2', 'PE2', 'PE1', 'PE4', 'PF3'],
      ['M3', 'PB8', 'PB7', 'PE0', 'PF2'], ['M4', 'PB4', 'PB3', 'PB6', 'PF1'],
      ['M5', 'PG13', 'PG12', 'PG15', 'PF0'],
    ].map(([id, s, d, e, stop]) => ({ id, label: id, pins: [s, d, e],
                                     stop })),
    inputs: ['PF4', 'PF3', 'PF2', 'PF1', 'PF0', 'PC15', 'PD8', 'PE7', 'PG1',
             'PG0', 'PF15', 'PF14', 'PF13', 'PF12', 'PF11'],
    outputs: ['PF7', 'PF9', 'PF6', 'PF5'],
  },
};

// ------------------------------------------------------------ drives
// Travel of the axis for one turn of the motor (mm)
export function travelPerRev(d) {
  const ratio = Number(d.ratio) || 1;
  switch (d.drive) {
  case 'rack': return Math.PI * Number(d.module) * Number(d.teeth) / ratio;
  case 'screw': return Number(d.lead) / ratio;
  case 'belt': return Number(d.pitch) * Number(d.belt_teeth) / ratio;
  default: return 0;
  }
}

export function stepsPerMm(d) {
  if (d.drive === 'steps') return Number(d.steps_per_mm) || 0;
  const dist = travelPerRev(d);
  if (!(dist > 0)) return 0;
  return (Number(d.steps_rev) || 200) * (Number(d.microstep) || 1) / dist;
}

export function round3(v) {
  return Math.round(v * 1000) / 1000;
}

// Step rate of the driver at the maximum speed (steps/s)
export function stepRate(d) {
  return stepsPerMm(d) * (Number(d.max_rate) || 0) / 60;
}

// Common drives tried when config.yaml has no drive comment of the
// wizard: the first one that gives the same steps/mm (0.01 %) is
// proposed and marked as a guess
const GUESS_RACKS = [[1.5, 20], [1, 20], [1.5, 18], [1.5, 24], [2, 20],
                     [1.25, 20], [1, 30]];
const GUESS_SCREWS = [4, 5, 10, 8, 2, 16, 20];
const GUESS_BELTS = [[2, 20], [2, 16], [3, 20], [5, 15]];

export function guessDrive(spm, axis) {
  const fam = {
    rack: GUESS_RACKS.map(([module, teeth]) => ({ drive: 'rack', module,
                                                  teeth })),
    belt: GUESS_BELTS.map(([pitch, belt_teeth]) => ({ drive: 'belt', pitch,
                                                      belt_teeth })),
    screw: GUESS_SCREWS.map((lead) => ({ drive: 'screw', lead })),
  };
  const order = axis === 'z' ? ['screw', 'rack', 'belt']
    : ['rack', 'belt', 'screw'];
  for (const f of order) {
    for (const microstep of [8, 16, 4, 32, 2, 1]) {
      for (const tr of fam[f]) {
        const d = Object.assign(defaultDrive(axis), tr, { microstep });
        if (Math.abs(stepsPerMm(d) - spm) <= spm * 1e-4) return d;
      }
    }
  }
  return null;
}

export function defaultDrive(axis) {
  return axis === 'z'
    ? { drive: 'screw', lead: 4, module: 1.5, teeth: 20, pitch: 2,
        belt_teeth: 20, ratio: 1, steps_rev: 200, microstep: 8,
        steps_per_mm: 400 }
    : { drive: 'rack', lead: 5, module: 1.5, teeth: 20, pitch: 2,
        belt_teeth: 20, ratio: 1, steps_rev: 200, microstep: 8,
        steps_per_mm: 80 };
}

// "# unimo-drive: rack module=1.5 teeth=20 ratio=1 steps=200 microstep=8"
const DRIVE_KEYS = { module: 'module', teeth: 'teeth', lead: 'lead',
                     pitch: 'pitch', belt_teeth: 'belt_teeth',
                     ratio: 'ratio', steps: 'steps_rev',
                     microstep: 'microstep' };

export function driveComment(d) {
  const parts = ['unimo-drive:', d.drive];
  const keys = { rack: ['module', 'teeth'], screw: ['lead'],
                 belt: ['pitch', 'belt_teeth'], steps: [] }[d.drive] || [];
  for (const k of keys) parts.push(k + '=' + Number(d[k]));
  if (d.drive !== 'steps') {
    parts.push('ratio=' + (Number(d.ratio) || 1),
               'steps=' + (Number(d.steps_rev) || 200),
               'microstep=' + (Number(d.microstep) || 1));
  }
  return parts.join(' ');
}

export function parseDriveComment(text) {
  const m = /unimo-drive:\s*(rack|screw|belt|steps)\b(.*)$/.exec(text || '');
  if (!m) return null;
  const d = { drive: m[1] };
  for (const kv of m[2].trim().split(/\s+/)) {
    const [k, v] = kv.split('=');
    if (DRIVE_KEYS[k] && v !== undefined && !isNaN(Number(v))) {
      d[DRIVE_KEYS[k]] = Number(v);
    }
  }
  return d;
}

// ------------------------------------------------------------ sensors
// Pin attributes of FluidNC for a sensor type:
//   npn  (inductive, switches to GND), mech (switch to GND): pull-up
//   pnp  (switches to +V): pull-down
//   no = active when triggered closes, nc = opens
export function sensorSuffix(kind, contact) {
  const pnp = kind === 'pnp';
  const activeLow = pnp ? contact === 'nc' : contact !== 'nc';
  return (activeLow ? ':low' : '') + (pnp ? ':pd' : ':pu');
}

export function sensorFromPin(pin) {
  const m = /^(gpio\.\d+)((?::\w+)*)$/i.exec((pin || '').trim());
  if (!m) return null;
  const attrs = m[2].toLowerCase().split(':').filter(Boolean);
  const low = attrs.includes('low');
  const pnp = attrs.includes('pd');
  const contact = pnp ? (low ? 'nc' : 'no') : (low ? 'no' : 'nc');
  return { input: m[1], kind: pnp ? 'pnp' : 'npn', contact };
}

// Klipper pin of a sensor ("^PF4", "!PD8"): pull-up for NPN / switches,
// "!" when the input is active low
export function corePin(pin, kind, contact) {
  const pnp = kind === 'pnp';
  const activeLow = pnp ? contact === 'nc' : contact !== 'nc';
  return (pnp ? '' : '^') + (activeLow ? '!' : '') + pin;
}

// ------------------------------------------------------------ YAML
// Indentation based line model of a FluidNC config.yaml. Not a general
// YAML parser: FluidNC configs are nested maps of "key: value" lines.
function splitLine(raw) {
  // -> {indent, key, value, comment} or null for blank / comment lines
  const s = raw.replace(/\s+$/, '');
  if (!s.trim() || s.trim().startsWith('#')) return null;
  const indent = s.length - s.trimStart().length;
  const m = /^(\s*)([^:#]+?):(.*)$/.exec(s);
  if (!m) return null;
  let rest = m[3];
  let comment = '';
  const hash = rest.search(/\s#/);
  if (hash >= 0) {
    comment = rest.slice(hash);
    rest = rest.slice(0, hash);
  }
  return { indent, key: m[2].trim(), value: rest.trim(), comment };
}

export class YamlDoc {
  constructor(text) {
    this.crlf = /\r\n/.test(text || '');
    this.lines = (text || '').replace(/\r\n/g, '\n').split('\n');
    if (this.lines.length && this.lines[this.lines.length - 1] === '') {
      this.lines.pop();
    }
  }

  toString() {
    const s = this.lines.join('\n') + '\n';
    return this.crlf ? s.replace(/\n/g, '\r\n') : s;
  }

  // [{i, path, indent, value}] of every key line
  entries() {
    const out = [];
    const stack = [];
    this.lines.forEach((raw, i) => {
      const p = splitLine(raw);
      if (!p) return;
      while (stack.length && stack[stack.length - 1].indent >= p.indent) {
        stack.pop();
      }
      stack.push({ indent: p.indent, key: p.key });
      out.push({ i, path: stack.map((x) => x.key).join('/'),
                 indent: p.indent, value: p.value });
    });
    return out;
  }

  find(path) {
    return this.entries().find((e) => e.path === path) || null;
  }

  get(path) {
    const e = this.find(path);
    return e ? e.value : undefined;
  }

  has(path) {
    return !!this.find(path);
  }

  // Last line of the block of the key at entry e (children and comments
  // inside the block)
  blockEnd(e) {
    let end = e.i;
    for (let j = e.i + 1; j < this.lines.length; j++) {
      const raw = this.lines[j];
      if (!raw.trim()) continue;
      const ind = raw.length - raw.trimStart().length;
      if (ind <= e.indent) break;
      end = j;
    }
    return end;
  }

  childIndent(e) {
    const kids = this.entries().filter((x) => x.path.startsWith(e.path + '/')
      && x.path.split('/').length === e.path.split('/').length + 1);
    return kids.length ? kids[0].indent : e.indent + 2;
  }

  // Sets the value of path; missing parents are created at the end of
  // their parent block. Returns true when the text changed.
  set(path, value) {
    value = String(value);
    const e = this.find(path);
    if (e) {
      const p = splitLine(this.lines[e.i]);
      if (p.value === value) return false;
      this.lines[e.i] = ' '.repeat(p.indent) + p.key + ': ' + value
        + p.comment;
      return true;
    }
    const parts = path.split('/');
    const key = parts.pop();
    let indent = 0;
    let at = this.lines.length;
    if (parts.length) {
      this.ensure(parts.join('/'));
      const pe = this.find(parts.join('/'));
      indent = this.childIndent(pe);
      at = this.blockEnd(pe) + 1;
    } else {
      // A new top level section: after a blank line
      if (this.lines.length && this.lines[this.lines.length - 1].trim()) {
        this.lines.push('');
      }
      at = this.lines.length;
    }
    this.lines.splice(at, 0, ' '.repeat(indent) + key + ': ' + value);
    return true;
  }

  // Numbers: an equal value stays as it is written (80 vs 80.000)
  setNum(path, value, digits) {
    const old = parseFloat(this.get(path));
    if (!isNaN(old) && Math.abs(old - value) < 1e-9) return false;
    return this.set(path, Number(value).toFixed(digits === undefined ? 3
      : digits));
  }

  // Makes sure a map key exists ("key:" without value)
  ensure(path) {
    if (this.find(path)) return;
    const parts = path.split('/');
    const key = parts.pop();
    if (parts.length) {
      this.ensure(parts.join('/'));
      const pe = this.find(parts.join('/'));
      const at = this.blockEnd(pe) + 1;
      this.lines.splice(at, 0, ' '.repeat(this.childIndent(pe)) + key + ':');
    } else {
      if (this.lines.length && this.lines[this.lines.length - 1].trim()) {
        this.lines.push('');
      }
      this.lines.push(key + ':');
    }
  }

  // Removes the key and its whole block. Returns true when removed.
  remove(path) {
    const e = this.find(path);
    if (!e) return false;
    const end = this.blockEnd(e);
    let start = e.i;
    // Comment lines directly above at the same indentation belong to it
    while (start > 0 && /^\s*#/.test(this.lines[start - 1])
           && this.lines[start - 1].length
             - this.lines[start - 1].trimStart().length === e.indent) {
      start--;
    }
    this.lines.splice(start, end - start + 1);
    return true;
  }

  // Comment line directly above the key that contains marker
  commentAbove(path, marker) {
    const e = this.find(path);
    if (!e) return null;
    for (let j = e.i - 1; j >= 0 && /^\s*#/.test(this.lines[j]); j--) {
      if (this.lines[j].includes(marker)) return { i: j, text: this.lines[j] };
    }
    return null;
  }

  // Puts (or replaces) a comment with marker directly above the key;
  // text null removes it
  setCommentAbove(path, marker, text) {
    const old = this.commentAbove(path, marker);
    if (old) this.lines.splice(old.i, 1);
    if (text === null) return;
    const e = this.find(path);
    if (!e) return;
    this.lines.splice(e.i, 0, ' '.repeat(e.indent) + '# ' + text);
  }

  // First comment line inside the block of path (before its first key)
  // that contains marker
  commentIn(path, marker) {
    const e = this.find(path);
    if (!e) return null;
    for (let j = e.i + 1; j < this.lines.length; j++) {
      const raw = this.lines[j];
      if (!raw.trim()) continue;
      if (!/^\s*#/.test(raw)) break;
      if (raw.includes(marker)) return { i: j, text: raw.trim() };
    }
    return null;
  }

  setCommentIn(path, marker, text) {
    const old = this.commentIn(path, marker);
    const e = this.find(path);
    if (!e) return;
    const line = ' '.repeat(this.childIndent(e)) + '# ' + text;
    if (old) this.lines[old.i] = line;
    else this.lines.splice(e.i + 1, 0, line);
  }
}

// ------------------------------------------------------------ model
const num = (v, d) => {
  const n = parseFloat(v);
  return isNaN(n) ? d : n;
};
const bool = (v) => String(v).toLowerCase() === 'true';
const pinBase = (p) => String(p || '').split(':')[0].trim();

function connectorOf(board, stepPin) {
  const b = BOARDS[board];
  if (!b) return '';
  const c = b.connectors.find((x) => x.pins[0] === pinBase(stepPin));
  return c ? c.id : '';
}

export function emptyMotor(connector) {
  return { connector: connector || '', invert_dir: false,
           sensor: { mounted: false, input: '', kind: 'npn',
                     contact: 'no' } };
}

export function emptyAxis(axis) {
  return Object.assign(defaultDrive(axis), {
    enabled: axis !== 'a', travel: axis === 'z' ? 100 : 1000,
    max_rate: axis === 'z' ? 1000 : 5000,
    accel: axis === 'z' ? 50 : 100, homing: axis === 'z' ? 'max' : 'min',
    soft_limits: true, hard_limits: true, guessed: false,
    motors: [emptyMotor()],
  });
}

// Model from the board's config.yaml (prefill of the wizard)
export function fromFluidnc(text, opts) {
  const o = opts || {};
  const y = new YamlDoc(text);
  const boardName = y.get('board') || '';
  const board = o.board || (/dobermann|doberman/i.test(boardName)
    ? 'dobermann_s3' : 'dobermann_s3');
  const m = {
    backend: 'fluidnc', board, type: o.type || 'plasma',
    name: y.get('name') || '', board_name: boardName,
    must_home: bool(y.get('start/must_home')), axes: {},
    probe: { enabled: false, input: '', kind: 'npn', contact: 'no' },
    torch: { output: '' },
  };
  for (const a of AXES) {
    const base = 'axes/' + a;
    if (!y.has(base)) {
      m.axes[a] = Object.assign(emptyAxis(a), { enabled: false });
      continue;
    }
    const ax = emptyAxis(a);
    ax.enabled = true;
    const spm = num(y.get(base + '/steps_per_mm'), 80);
    const dc = y.commentIn(base, 'unimo-drive:');
    const parsed = dc ? parseDriveComment(dc.text) : null;
    const guess = parsed ? null : guessDrive(spm, a);
    Object.assign(ax, parsed || guess || { drive: 'steps' });
    ax.steps_per_mm = spm;
    ax.guessed = !parsed && !!guess;
    if (parsed && round3(stepsPerMm(ax)) !== round3(spm)) {
      // The comment is older than a manual change of steps_per_mm
      Object.assign(ax, { drive: 'steps', steps_per_mm: spm });
    }
    ax.travel = num(y.get(base + '/max_travel_mm'), ax.travel);
    ax.max_rate = num(y.get(base + '/max_rate_mm_per_min'), ax.max_rate);
    ax.accel = num(y.get(base + '/acceleration_mm_per_sec2'), ax.accel);
    ax.soft_limits = bool(y.get(base + '/soft_limits'));
    ax.homing = !y.has(base + '/homing') ? 'none'
      : (bool(y.get(base + '/homing/positive_direction')) ? 'max' : 'min');
    ax.motors = [];
    for (const mn of ['motor0', 'motor1']) {
      const mp = base + '/' + mn;
      if (!y.has(mp)) continue;
      const step = y.get(mp + '/standard_stepper/step_pin')
        || y.get(mp + '/stepstick/step_pin') || '';
      const dir = y.get(mp + '/standard_stepper/direction_pin')
        || y.get(mp + '/stepstick/direction_pin') || '';
      const mot = emptyMotor(connectorOf(board, step));
      mot.invert_dir = /:low/i.test(dir);
      const key = ax.homing === 'max' ? 'limit_pos_pin' : 'limit_neg_pin';
      const pin = y.get(mp + '/' + key) || 'NO_PIN';
      let s = sensorFromPin(pin);
      if (s) {
        mot.sensor = Object.assign({ mounted: true }, s);
      } else {
        const todo = y.commentAbove(mp + '/' + key, 'TODO sensor:');
        const pm = todo && /(gpio\.\d+(?::\w+)*)/.exec(todo.text);
        s = pm ? sensorFromPin(pm[1]) : null;
        if (s) mot.sensor = Object.assign({ mounted: false }, s);
      }
      if (mn === 'motor0') {
        ax.hard_limits = bool(y.get(mp + '/hard_limits'))
          || !mot.sensor.mounted;
      }
      ax.motors.push(mot);
    }
    if (!ax.motors.length) ax.motors.push(emptyMotor());
    m.axes[a] = ax;
  }
  const probe = y.get('probe/pin');
  const ps = sensorFromPin(probe);
  if (ps) m.probe = Object.assign({ enabled: true }, ps);
  for (const sp of ['relay', 'PWM', 'Laser', '10V']) {
    const out = y.get(sp + '/output_pin');
    if (out && out !== 'NO_PIN') {
      m.torch.output = pinBase(out);
      m.spindle_section = sp;
      break;
    }
  }
  return m;
}

// Checks of the answers: [{level: 'error'|'warn', key, args}]
export function validate(m) {
  const out = [];
  const used = {};
  const b = BOARDS[m.board] || { connectors: [] };
  const mark = (pin, who) => {
    if (!pin) return;
    if (used[pin]) out.push({ level: 'error', key: 'v_pin_twice',
                              args: [pin, used[pin], who] });
    else used[pin] = who;
  };
  for (const a of AXES) {
    const ax = m.axes[a];
    if (!ax || !ax.enabled) continue;
    const A = a.toUpperCase();
    if (!(stepsPerMm(ax) > 0)) out.push({ level: 'error', key: 'v_steps',
                                          args: [A] });
    if (!(ax.travel > 0)) out.push({ level: 'error', key: 'v_travel',
                                     args: [A] });
    const rate = stepRate(ax);
    if (rate > 80000) out.push({ level: 'warn', key: 'v_rate',
                                 args: [A, Math.round(rate)] });
    if (!ax.soft_limits) out.push({ level: 'warn', key: 'v_soft',
                                    args: [A] });
    ax.motors.forEach((mot, k) => {
      const who = A + (ax.motors.length > 1 ? k + 1 : '');
      const c = b.connectors.find((x) => x.id === mot.connector);
      if (!c) out.push({ level: 'error', key: 'v_connector', args: [who] });
      else mark('M' + c.id, who);
      if (mot.sensor.input) mark(mot.sensor.input, who);
      if (ax.homing !== 'none' && !mot.sensor.input) {
        out.push({ level: 'warn', key: 'v_sensor', args: [who] });
      }
    });
    if (ax.motors.length > 1 && ax.homing !== 'none' && ax.motors
      .some((mot) => !mot.sensor.input)) {
      out.push({ level: 'warn', key: 'v_square', args: [A] });
    }
    if (!ax.motors.some((mot) => mot.sensor.mounted) && ax.homing !== 'none'
        && m.must_home) {
      out.push({ level: 'warn', key: 'v_unmounted', args: [A] });
    }
  }
  if (m.probe.enabled) mark(m.probe.input, 'probe');
  mark(m.torch.output, 'torch');
  return out;
}

// ------------------------------------------------------------ FluidNC
export function steppersOf(m, ax) {
  const b = BOARDS[m.board];
  return ax.motors.map((mot) => {
    const c = b && b.connectors.find((x) => x.id === mot.connector);
    return c ? c.pins : null;
  });
}

// The changed config.yaml text for the model. Only the keys of the
// wizard change; everything else stays as it is on the board.
export function applyToFluidnc(text, m) {
  const y = new YamlDoc(text);
  if (m.name) y.set('name', m.name);
  y.set('start/must_home', m.must_home ? 'true' : 'false');
  for (const a of AXES) {
    const ax = m.axes[a];
    const base = 'axes/' + a;
    if (!ax || !ax.enabled) {
      y.remove(base);
      continue;
    }
    y.ensure(base);
    y.setCommentIn(base, 'unimo-drive:', driveComment(ax));
    y.setNum(base + '/steps_per_mm', round3(stepsPerMm(ax)));
    y.setNum(base + '/max_rate_mm_per_min', Number(ax.max_rate));
    y.setNum(base + '/acceleration_mm_per_sec2', Number(ax.accel));
    y.setNum(base + '/max_travel_mm', Number(ax.travel));
    y.set(base + '/soft_limits', ax.soft_limits ? 'true' : 'false');
    if (ax.homing === 'none') {
      if (y.has(base + '/homing/cycle')) y.set(base + '/homing/cycle', '0');
    } else {
      if (!y.has(base + '/homing')) {
        y.set(base + '/homing/cycle', a === 'z' ? '1' : '2');
        y.set(base + '/homing/mpos_mm', '0.000');
        y.set(base + '/homing/feed_mm_per_min', a === 'z' ? '100.000'
          : '200.000');
        y.set(base + '/homing/seek_mm_per_min', a === 'z' ? '600.000'
          : '2000.000');
      } else if (y.get(base + '/homing/cycle') === '0') {
        y.set(base + '/homing/cycle', a === 'z' ? '1' : '2');
      }
      y.set(base + '/homing/positive_direction',
            ax.homing === 'max' ? 'true' : 'false');
    }
    const pins = steppersOf(m, ax);
    ['motor0', 'motor1'].forEach((mn, k) => {
      const mp = base + '/' + mn;
      const mot = ax.motors[k];
      if (!mot) {
        y.remove(mp);
        return;
      }
      const p = pins[k];
      const drv = y.has(mp + '/stepstick') ? 'stepstick' : 'standard_stepper';
      if (p) {
        y.set(mp + '/' + drv + '/step_pin', p[0]);
        y.set(mp + '/' + drv + '/direction_pin',
              p[1] + (mot.invert_dir ? ':low' : ''));
        y.set(mp + '/' + drv + '/disable_pin', p[2]);
      }
      const want = ax.homing === 'max' ? 'limit_pos_pin' : 'limit_neg_pin';
      const s = mot.sensor;
      const pin = s.input ? s.input + sensorSuffix(s.kind, s.contact) : '';
      for (const key of ['limit_neg_pin', 'limit_pos_pin', 'limit_all_pin']) {
        // Keys missing in the file are FluidNC defaults (NO_PIN): only
        // the input of a mounted sensor is added
        const path = mp + '/' + key;
        if (key === want && ax.homing !== 'none' && pin) {
          if (s.mounted) {
            y.set(path, pin);
            y.setCommentAbove(path, 'TODO sensor:', null);
          } else {
            y.set(path, 'NO_PIN');
            y.setCommentAbove(path, 'TODO sensor:',
                              'TODO sensor: ' + key + ': ' + pin);
          }
        } else if (y.has(path)) {
          y.set(path, 'NO_PIN');
          y.setCommentAbove(path, 'TODO sensor:', null);
        }
      }
      const hard = ax.hard_limits && !!s.mounted && !!s.input
        && ax.homing !== 'none';
      if (hard || y.has(mp + '/hard_limits')) {
        y.set(mp + '/hard_limits', hard ? 'true' : 'false');
        y.setCommentAbove(mp + '/hard_limits', 'TODO sensor:',
                          !s.mounted && s.input && ax.homing !== 'none'
                            ? 'TODO sensor: true after mounting' : null);
      }
    });
  }
  if (m.probe.enabled && m.probe.input) {
    y.set('probe/pin', m.probe.input + sensorSuffix(m.probe.kind,
                                                    m.probe.contact)
      .replace(':pu', '').replace(':pd', ''));
  } else if (y.has('probe/pin')) {
    y.set('probe/pin', 'NO_PIN');
  }
  if (m.torch.output) {
    const want = m.type === 'laser' ? 'Laser' : 'relay';
    for (const sp of ['relay', 'PWM', 'Laser', '10V']) {
      if (sp !== want && y.has(sp)) y.remove(sp);
    }
    y.set(want + '/output_pin', m.torch.output);
    if (want === 'Laser' && !y.has('Laser/pwm_hz')) {
      y.set('Laser/pwm_hz', '5000');
    }
  }
  return y.toString();
}

// ------------------------------------------------------------ core
// machine.cfg sections for the Unimo core from the same answers
// (same questions, other output). Pins from the board table.
export function toPrinterCfg(m) {
  const b = BOARDS[m.board] || BOARDS.manta_m8p_v2;
  const out = [];
  const date = new Date().toISOString().slice(0, 10);
  out.push('# Generated by the Unimo setup wizard ' + date + ' ('
    + b.name + ')', '');
  out.push('[machine]', 'type: ' + m.type, '');
  const ax3 = ['x', 'y', 'z'].map((a) => m.axes[a] || {});
  const vel = Math.min(...ax3.filter((x) => x.enabled && x !== m.axes.z)
    .map((x) => x.max_rate / 60));
  const acc = Math.min(...ax3.filter((x) => x.enabled && x !== m.axes.z)
    .map((x) => x.accel));
  out.push('[printer]', 'kinematics: cartesian',
           'max_velocity: ' + Math.round(isFinite(vel) ? vel : 100),
           'max_accel: ' + Math.round(isFinite(acc) ? acc : 500),
           'max_z_velocity: ' + Math.round((m.axes.z.max_rate || 600) / 60),
           'max_z_accel: ' + Math.round(m.axes.z.accel || 100), '');
  for (const a of AXES) {
    const ax = m.axes[a];
    if (!ax || !ax.enabled || a === 'a') continue;
    ax.motors.forEach((mot, k) => {
      const c = b.connectors.find((x) => x.id === mot.connector);
      const name = 'stepper_' + a + (k ? String(k) : '');
      out.push('# ' + (c ? c.label : 'TODO connector') + ': '
        + a.toUpperCase() + (ax.motors.length > 1 ? k + 1 : ''));
      out.push('[' + name + ']');
      out.push('step_pin: ' + (c ? c.pins[0] : 'TODO'));
      out.push('dir_pin: ' + (mot.invert_dir ? '!' : '')
        + (c ? c.pins[1] : 'TODO'));
      out.push('enable_pin: !' + (c ? c.pins[2] : 'TODO'));
      const d = ax.drive === 'steps'
        ? { rot: round3(200 * 8 / ax.steps_per_mm), micro: 8, full: 200 }
        : { rot: round3(travelPerRev(ax)), micro: ax.microstep,
            full: ax.steps_rev };
      out.push('microsteps: ' + d.micro,
               'rotation_distance: ' + d.rot,
               'full_steps_per_rotation: ' + d.full);
      const s = mot.sensor;
      const sp = s.input && s.mounted && ax.homing !== 'none'
        ? corePin(s.input, s.kind, s.contact) : null;
      if (sp) out.push('endstop_pin: ' + sp);
      else if (k === 0 || ax.homing !== 'none') {
        out.push('# TODO sensor: endstop_pin: '
          + (s.input ? corePin(s.input, s.kind, s.contact) : '?'));
      }
      if (k === 0) {
        const max = ax.homing === 'max';
        out.push('position_min: 0',
                 'position_endstop: ' + (max ? ax.travel : 0),
                 'position_max: ' + ax.travel);
        if (max) out.push('homing_positive_dir: true');
        out.push('homing_speed: ' + Math.max(1, Math.round(
          (a === 'z' ? 600 : 2000) / 60)));
      }
      out.push('');
    });
  }
  if (m.probe.enabled && m.probe.input) {
    out.push('[cnc_probe]', 'pin: ' + corePin(m.probe.input, m.probe.kind,
                                              m.probe.contact)
      .replace('^', ''), '');
  }
  if (m.torch.output && m.type === 'plasma') {
    out.push('[cnc_tool torch]', 'driver: relay', 'pin: ' + m.torch.output,
             '');
  }
  return out.join('\n');
}

// ------------------------------------------------------------ diff
// Line diff (LCS) for the review step: [{op: ' '|'+'|'-', text}]
export function lineDiff(a, b) {
  const x = a.replace(/\r\n/g, '\n').split('\n');
  const y = b.replace(/\r\n/g, '\n').split('\n');
  const n = x.length;
  const mm = y.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(mm + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = mm - 1; j >= 0; j--) {
      dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < mm) {
    if (x[i] === y[j]) { out.push({ op: ' ', text: x[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ op: '-', text: x[i++] });
    else out.push({ op: '+', text: y[j++] });
  }
  while (i < n) out.push({ op: '-', text: x[i++] });
  while (j < mm) out.push({ op: '+', text: y[j++] });
  return out;
}
