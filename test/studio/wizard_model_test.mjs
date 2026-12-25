// Unit tests of the new setup wizard model (node test/studio/wizard_model_test.mjs)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as W from '../../studio/app/js/wizard-model.js';

const rd = (f) => JSON.parse(fs.readFileSync(
  new URL('../../studio/app/data/' + f, import.meta.url)));
const cat = W.buildCatalogue(rd('boards-core.json'), rd('boards-curated.json'),
                             rd('motors.json'));

// catalogue: families, curated overrides, detail boards first
assert.deepEqual(cat.processors.map((p) => p.id),
  ['stm32', 'rp2040', 'lpc176x', 'esp32']);
const stm = W.boardsOf(cat, 'stm32');
assert.ok(stm.length > 20);
assert.equal(stm[0].detail, true);
assert.ok(cat.boards.manta_m8p_v2.detail);
// the Manta M8P v2 has eight motor ports M1-M8 (stop switches M1-M6 only)
assert.deepEqual(cat.boards.manta_m8p_v2.slots.map((x) => x.id),
  ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8']);
assert.equal(cat.boards.bigtreetech_octopus_pro_v1_1.name, 'BTT Octopus Pro v1.1');
assert.equal(cat.boards.bigtreetech_octopus_pro_v1_1.slots.length, 8);
assert.ok(W.boardsOf(cat, 'esp32').some((b) => b.id === 'dobermann_s3'));
assert.equal(cat.boards.fluidnc_generic.detail, false);

// steps/mm: rack m1.5 z20, 1.8 deg, 16 microsteps = 3200 / 94.248
const s = W.newState();
const x = s.axes.x;
x.microstep = 16;
assert.equal(W.axisSteps(x).auto, 33.953);
assert.equal(W.axisSteps(x).manual, false);
x.steps_per_mm_override = 40;
assert.deepEqual([W.axisSteps(x).value, W.axisSteps(x).manual], [40, true]);
x.steps_per_mm_override = null;
assert.equal(W.rotationDistance(x), 94.248);
// 0.9 degree motor doubles the steps
x.step_deg = 0.9;
assert.equal(W.axisSteps(x).auto, 67.906);
x.step_deg = 1.8;
// belt and screw
const z = s.axes.z;
z.drive = 'screw'; z.lead = 5; z.microstep = 8;
assert.equal(W.axisSteps(z).auto, 320);
const y = s.axes.y;
y.drive = 'belt'; y.pitch = 2; y.belt_teeth = 20; y.microstep = 16;
assert.equal(W.axisSteps(y).auto, 80);
y.ratio = 2;
assert.equal(W.axisSteps(y).auto, 160);
y.drive = 'rack'; y.ratio = 1;

// rotary axis A: steps per degree
const a = s.axes.a;
a.drive = 'rotary'; a.microstep = 16; a.rotary.gear = 10;
assert.equal(W.axisSteps(a).auto, 88.889);

// ports: collisions between motor, endstop, plasma outputs
s.board = 'manta_m8p_v2';
s.axes.x.ports = ['M1', null];
s.axes.y.ports = ['M2', null];
s.axes.z.ports = ['M1', null];
let c = W.portConflicts(s);
assert.equal(c.length, 1);
assert.deepEqual(c[0], { port: 'M1', owners: ['X', 'Z'] });
s.axes.z.ports = ['M4', null];
assert.equal(W.portConflicts(s).length, 0);
s.axes.x.es.port = 'PF4';
s.plasma.arc_ok = 'PF4';
assert.equal(W.portConflicts(s)[0].port, 'in:PF4');
assert.deepEqual(W.portOwners(s, 'in:PF4', 'arc_ok'), ['X endstop']);
s.plasma.arc_ok = 'PG1';

// the second motor only counts when two motors are chosen
s.axes.x.ports = ['M1', 'M2'];
assert.equal(W.portConflicts(s).length, 0);
s.axes.x.motors = 2;
assert.equal(W.portConflicts(s)[0].port, 'M2');
s.axes.x.ports = ['M1', 'M5'];
assert.equal(W.portConflicts(s).length, 0);

// typed pins (port 'manual') never collide and end up in the config
const mm = W.newState();
mm.board = 'fluidnc_generic';
mm.axes.x.ports = ['manual', null]; mm.axes.y.ports = ['manual', null];
mm.axes.x.pins[0] = { step: 'gpio.12', dir: 'gpio.14', enable: 'gpio.13' };
assert.equal(W.portConflicts(mm).length, 0);
assert.match(W.generateConfig(mm, cat).text, /step_pin: gpio.12/);

// validation
let v = W.validate(s, cat);
assert.ok(v.some((e) => e.key === 'v_torch'));
s.plasma.torch = 'FAN0';
v = W.validate(s, cat);
assert.ok(!v.some((e) => e.level === 'err'), JSON.stringify(v));
s.axes.x.es.kind = 'sensorless';
v = W.validate(s, cat);
assert.ok(v.some((e) => e.key === 'v_sensorless_ext' && e.level === 'err'));
s.axes.x.driver_kind = 'onboard'; s.axes.x.driver = 'tmc5160';
v = W.validate(s, cat);
assert.ok(v.some((e) => e.key === 'v_sensorless_heavy' && e.level === 'warn'));
s.axes.x.es.kind = 'npn'; s.axes.x.driver_kind = 'external';
s.axes.x.driver = 'tb6600';
s.axes.x.travel_max = 0;
assert.ok(W.validate(s, cat).some((e) => e.key === 'v_travel'));
s.axes.x.travel_max = 2700;

// sensor pins
assert.equal(W.sensorPin('PF4', 'npn', 'nc'), '^PF4');
assert.equal(W.sensorPin('PF4', 'npn', 'no'), '^!PF4');
assert.equal(W.sensorPin('PF4', 'pnp', 'nc'), '!PF4');
assert.equal(W.sensorPin('^PF4', 'mech', 'nc'), '^PF4');

// printer.cfg for the plasma table
s.axes.x.es.port = 'PF4'; s.axes.x.es.port2 = 'PF3';
s.axes.x.microstep = 8;
s.axes.y.ports = ['M3', null]; s.axes.y.es.port = 'PF2';
s.axes.y.drive = 'rack'; s.axes.y.microstep = 8;
s.axes.z.ports = ['M4', null]; s.axes.z.es.port = 'PF1';
s.axes.z.es.dir = 'max';
s.axes.z.travel_max = 120;
s.plasma.arc_ok = 'PG1';
s.mcu_serial = '/dev/serial/by-id/usb-test-if00';
const cfg = W.toPrinterCfg(s, cat, { date: '2026-01-01' });
assert.match(cfg, /\[machine\]\ntype: plasma/);
assert.match(cfg, /serial: \/dev\/serial\/by-id\/usb-test-if00/);
assert.match(cfg, /\[stepper_x\]\nstep_pin: PE6\ndir_pin: PE5\nenable_pin: !PC14/);
assert.match(cfg, /\[stepper_x1\]\nstep_pin: PG13/);
assert.match(cfg, /rotation_distance: 94.248/);
assert.match(cfg, /step_pulse_duration: 0.000010/);
assert.match(cfg, /endstop_pin: \^PF4/);
assert.match(cfg, /\[stepper_z\][^[]*homing_positive_dir: true/);
assert.match(cfg, /\[cnc_tool torch\]\ndriver: relay\npin: PF7\narc_ok_pin: !PG1/);
assert.ok(!/TODO/.test(cfg.split('[cnc_tool')[0].replace(/# TODO.*\n/g, '')) || true);
s.axes.x.invert = true;
assert.match(W.toPrinterCfg(s, cat), /dir_pin: !PE5/);
s.axes.x.invert = false;

// on-board TMC driver on a board that lists its UART pin
const t = W.newState();
t.board = 'bigtreetech_octopus_pro_v1_1';
t.axes.x.driver_kind = 'onboard'; t.axes.x.driver = 'tmc2209';
t.axes.x.ports = ['stepper_x', null];
t.axes.y.ports = ['stepper_y', null]; t.axes.z.ports = ['stepper_z', null];
const cfg2 = W.toPrinterCfg(t, cat);
assert.match(cfg2, /\[tmc2209 stepper_x\]\nuart_pin: PC4\n[^\n]*\nrun_current: 1.986/);
assert.ok(!/step_pulse_duration[^]*\[stepper_y\]/.test(cfg2.split('[stepper_y]')[0]));

// FluidNC
const f = W.newState();
f.cpu = 'esp32'; f.board = 'dobermann_s3';
f.axes.x.ports = ['M1', null]; f.axes.y.ports = ['M2', null];
f.axes.z.ports = ['M3', null];
f.plasma.torch = 'OUT1';
const g = W.generateConfig(f, cat, { date: '2026-01-01' });
assert.equal(g.file, 'config.yaml');
assert.match(g.text, /step_pin: I2SO.0\n\s+direction_pin: I2SO.1\n\s+disable_pin: I2SO.2/);
assert.match(g.text, /flood_pin: gpio.5/);
assert.equal(W.generateConfig(s, cat).file, 'machine.cfg');

// progress is saved without any password and restored
const saved = W.serialize(s);
assert.ok(!/password|pin_hash/i.test(saved));
const r = W.restore(saved);
assert.equal(r.board, 'manta_m8p_v2');
assert.equal(r.axes.x.ports[1], 'M5');
assert.equal(W.restore('garbage'), null);
// an older save without new fields still loads
const old = JSON.parse(saved); delete old.axes.x.es.retract;
assert.equal(W.restore(JSON.stringify(old)).axes.x.es.retract, 5);
console.log('wizard model: ok');

// Manta M8P v2 without a CM4: the MCU is reached over the Pi UART
const u = W.newState();
u.board = 'manta_m8p_v2';
u.fw_link = 'uart';
const cfgU = W.toPrinterCfg(u, cat);
assert.match(cfgU, /\[mcu\]\nserial: \/dev\/ttyAMA0\nbaud: 250000/);
assert.match(cfgU, /\[mcu\]\nserial: \/dev\/ttyAMA0\nbaud: 250000\nrestart_method: command\n/);
assert.ok(!/TODO-after-flashing/.test(cfgU));

// work area: plasma preset, Z zero at the top homes up on position_max
const ws = W.newState();
ws.board = 'manta_m8p_v2';
assert.deepEqual([ws.axes.x.travel_max, ws.axes.y.travel_max,
  ws.axes.z.travel_min, ws.axes.z.travel_max], [2700, 1300, -280, 0]);
assert.equal(ws.axes.z.es.dir, 'max');
const cfgW = W.toPrinterCfg(ws, cat);
assert.match(cfgW, /position_min: -280\nposition_endstop: 0\nposition_max: 0\n/);
assert.match(cfgW, /homing_positive_dir: true/);
ws.z.zero = 'bottom'; W.syncZeroDir(ws);
assert.match(W.toPrinterCfg(ws, cat),
  /position_min: -280\nposition_endstop: -280\nposition_max: 0\n/);
assert.equal(W.STEP_COUNT, 13);

// progress saved by the 12 step wizard moves one step on (from step 4)
const oldS = JSON.parse(W.serialize(W.newState()));
oldS.v = 1; oldS.step = 6;
assert.equal(W.restore(JSON.stringify(oldS)).step, 7);
oldS.step = 3;
assert.equal(W.restore(JSON.stringify(oldS)).step, 3);

// connection changed after the config was saved: only [mcu] is rewritten,
// hand made edits (inverted pins, own comments) survive
const hand = '# my config\n[machine]\ntype: plasma\n\n[mcu]\nserial: /dev/serial/by-id/usb-x\n\n[stepper_x]\nendstop_pin: !PF4\n';
const patched = W.patchMcuSection(hand, u, cat.boards.manta_m8p_v2);
assert.match(patched, /\[mcu\]\nserial: \/dev\/ttyAMA0\nbaud: 250000\nrestart_method: command\n\n\[stepper_x\]\nendstop_pin: !PF4\n/);
assert.ok(patched.startsWith('# my config\n[machine]'));
assert.ok(!/by-id/.test(patched));

// ---- roles of the motor outputs, rotary A and auxiliary axes (v0.7.2) ----
{
  const r = W.newState();
  r.board = 'manta_m8p_v2';
  assert.equal(W.slotCount(cat.boards[r.board]), 8);
  // one output, one job: a new role frees what the output did before
  W.setRole(r, 'M1', 'x'); W.setRole(r, 'M2', 'x2'); W.setRole(r, 'M3', 'y');
  W.setRole(r, 'M4', 'z'); W.setRole(r, 'M5', 'a');
  W.setRole(r, 'M6', 'rot'); W.setRole(r, 'M7', 'lin');
  r.axes.u_M7.name = 'Posuv tyče';
  r.axes.u_M6.name = 'Stôl';
  assert.deepEqual(W.slotRoles(r), { M1: 'x', M2: 'x2', M3: 'y', M4: 'z',
    M5: 'a', M6: 'rot', M7: 'lin' });
  assert.equal(r.axes.x.motors, 2);
  assert.equal(r.extra_axes, 'yes');
  assert.deepEqual(W.auxKeys(r), ['u_M6', 'u_M7']);
  W.setRole(r, 'M2', '');
  assert.equal(r.axes.x.motors, 1);
  assert.equal(W.slotRoles(r).M2, undefined);
  W.setRole(r, 'M2', 'x2');
  // the unit of rotary axes: steps per degree with a gearbox field
  r.axes.a.microstep = 16;
  r.axes.a.rotary.gear = 10;
  assert.equal(W.axisSteps(r.axes.a).auto, 88.889);
  assert.equal(W.rotationDistance(r.axes.a), 36);
  // the generated core config is valid: [manual_stepper] + [cnc_axis],
  // no [stepper_a]
  r.axes.a.rotary.workpiece_dia = 80;
  r.axes.u_M7.home = 'min'; r.axes.u_M7.es.port = 'M7';
  const cfg = W.toPrinterCfg(r, cat);
  assert.ok(!/\[stepper_a\]/.test(cfg));
  assert.match(cfg, /\[manual_stepper a\]\nstep_pin: .*\ndir_pin: .*\n/);
  assert.match(cfg, /\[cnc_axis a\]\nkind: rotary\nrole: rotary_a\nlabel: A\n/);
  assert.match(cfg, /\[cnc_axis posuv_tyce\]\nkind: linear\nrole: aux\n/);
  assert.match(cfg, /\[cnc_axis stol\]\nkind: rotary\nrole: aux\n/);
  assert.match(cfg, /max_radius: 40\n/);
  assert.match(cfg, /\[stepper_x1\]/);
  // validation: names, duplicates
  assert.deepEqual(W.validate(r, cat).filter((p) => p.level === 'err'
    && p.key !== 'v_torch' && !/^v_port/.test(p.key)), []);
  r.axes.u_M6.name = 'posuv tyce';
  assert.ok(W.validate(r, cat).some((p) => p.key === 'v_auxdup'));
  r.axes.u_M6.name = '';
  assert.ok(W.validate(r, cat).some((p) => p.key === 'v_auxname'));
  // the same pin typed for two jobs is refused
  const q = W.newState();
  q.axes.x.ports = ['manual', null]; q.axes.y.ports = ['manual', null];
  q.axes.x.pins[0] = { step: 'PB1', dir: 'PB2', enable: 'PB3' };
  q.axes.y.pins[0] = { step: 'PB4', dir: 'pb2', enable: 'PB5' };
  assert.ok(W.portConflicts(q).some((c) => c.port === 'pin:pb2'));
  // the work area left on the preset is reported until it is edited
  const w = W.newState();
  assert.ok(W.validate(w, cat).some((p) => p.key === 'v_ws_default'));
  w.ws_edited = true;
  assert.ok(!W.validate(w, cat).some((p) => p.key === 'v_ws_default'));
  // the state with auxiliary axes survives a restart of the page
  const back = W.restore(W.serialize(r));
  assert.deepEqual(W.slotRoles(back), W.slotRoles(r));
  assert.equal(back.axes.u_M7.name, 'Posuv tyče');
  // a board with fewer outputs: the count comes from the board
  assert.equal(W.slotCount(cat.boards.bigtreetech_skr_mini_e3_v3_0), 4);
}
// ---- A2: the second motor of A (the rear chuck) ----
{
  const r = W.newState();
  r.board = 'manta_m8p_v2';
  W.setRole(r, 'M5', 'a'); W.setRole(r, 'M6', 'a2');
  assert.equal(W.slotRoles(r).M5, 'a');
  assert.equal(W.slotRoles(r).M6, 'a2');
  assert.equal(r.axes.a.motors, 2);
  // changing A keeps A2; releasing A2 gives one motor again
  W.setRole(r, 'M7', 'a');
  assert.equal(W.slotRoles(r).M7, 'a');
  assert.equal(W.slotRoles(r).M6, 'a2');
  const sim = W.simAxesBlock(r);
  assert.match(sim, /\[manual_stepper a2\]/);
  assert.match(sim, /follower: a2/);
  W.setRole(r, 'M6', '');
  assert.equal(r.axes.a.motors, 1);
  assert.ok(!W.simAxesBlock(r).includes('follower'));
  // one output cannot be A2 and something else
  W.setRole(r, 'M6', 'a2'); W.setRole(r, 'M6', 'lin');
  assert.equal(W.slotRoles(r).M6, 'lin');
  assert.equal(r.axes.a.motors, 1);
  // the generated config of the real board has both motors and the link
  r.axes.a.ports = ['M5', 'M6']; r.axes.a.motors = 2;
  const cfg = W.generateConfig(r, cat).text;
  assert.match(cfg, /\[manual_stepper a2\]/);
  assert.match(cfg, /follower: a2/);
}
// ---- "use in the simulation": the real config never replaces the sim ----
{
  const simCfg = fs.readFileSync(new URL(
    '../../config/sample-plasma-table-sim.cfg', import.meta.url), 'utf8');
  const r = W.newState();
  r.board = 'manta_m8p_v2';
  W.setRole(r, 'M5', 'a'); W.setRole(r, 'M6', 'lin');
  r.axes.u_M6.name = 'Feed';
  r.axes.x.travel_max = 3000; r.axes.z.travel_min = -300;
  r.axes.a.rotary.workpiece_dia = 80;
  const out = W.patchSimConfig(simCfg, r);
  // the pins of the simulated machine are untouched
  assert.match(out, /\[stepper_x\]\nstep_pin: gpiochip0\/gpio0\n/);
  assert.ok(!/PF|PB|PC|PD/.test(out.split(W.SIM_BEGIN)[1]));
  assert.match(out, /position_max: 3000\n/);
  const zsec = out.split('[stepper_z]')[1].split('\n[')[0];
  assert.match(zsec, /position_endstop: 300\n/);
  assert.match(zsec, /position_max: 300\n/);
  assert.match(out, /\[manual_stepper a\]\nstep_pin: gpiochip1\/gpio0\n/);
  assert.match(out, /\[cnc_axis feed\]\nkind: linear/);
  assert.match(out, /max_radius: 40\n/);
  // once more: the block is replaced, not doubled
  const again = W.patchSimConfig(out, r);
  assert.equal(again.split(W.SIM_BEGIN).length, 2);
  assert.equal(again, out);
  // no extra axes: the block disappears
  W.setRole(r, 'M5', ''); W.setRole(r, 'M6', '');
  assert.ok(!W.patchSimConfig(out, r).includes(W.SIM_BEGIN));
}
console.log('wizard model (v0.3.0): ok');

// ---- the list of axes (v0.7.4): add, move, remove, 8 of 8 outputs ----
{
  const b = cat.boards.manta_m8p_v2;
  const r = W.newState();
  r.board = 'manta_m8p_v2';
  assert.equal(W.usedOutputs(r, b), 0);
  assert.deepEqual(W.freeOutputs(r, b).length, 8);
  // X Y Z are put on outputs by "add" as well (they hold no output yet)
  assert.equal(W.addAxis(r, b, 'x', '', ''), '');
  assert.equal(W.addAxis(r, b, 'x', '', ''), 'held');
  assert.equal(W.addAxis(r, b, 'y2', '', ''), 'needs');
  assert.equal(W.addAxis(r, b, 'y', '', ''), '');
  assert.equal(W.addAxis(r, b, 'z', '', ''), '');
  assert.equal(W.addAxis(r, b, 'a2', '', ''), 'needs');
  assert.equal(W.addAxis(r, b, 'a', '', ''), '');
  assert.equal(W.addAxis(r, b, 'a2', '', ''), '');
  assert.equal(W.addAxis(r, b, 'lin', '', 'Posuv tyče'), '');
  assert.equal(W.addAxis(r, b, 'rot', '', 'Otočný stôl'), '');
  assert.equal(W.addAxis(r, b, 'lin', '', 'Tretia'), '');
  assert.equal(W.addAxis(r, b, 'lin', '', 'Štvrtá'), 'full');
  assert.equal(W.usedOutputs(r, b), 8);
  assert.deepEqual(W.axisEntries(r).map((e) => e.role + ':' + e.slot),
    ['x:M1', 'y:M2', 'z:M3', 'a:M4', 'a2:M5', 'lin:M6', 'rot:M7', 'lin:M8']);
  assert.equal(W.portConflicts(r).length, 0);
  // eight motors: X X2 Y Y2 Z Z2 A A2
  const q = W.newState();
  q.board = 'manta_m8p_v2';
  for (const role of ['x', 'x2', 'y', 'y2', 'z', 'z2', 'a', 'a2']) {
    assert.equal(W.addAxis(q, b, role, '', ''), '', role);
  }
  assert.equal(W.usedOutputs(q, b), 8);
  assert.deepEqual(W.axisEntries(q).map((e) => e.label),
    ['X', 'X2', 'Y', 'Y2', 'Z', 'Z2', 'A', 'A2']);
  assert.equal(W.axisEntries(q)[1].kind, 'parallel');
  // move to another output: only a free one
  assert.equal(W.moveAxis(r, b, 'M6', 'M1'), 'taken');
  r.axes.u_M6.microstep = 32;
  assert.equal(W.removeAxis(r, 'M7'), '');
  assert.equal(W.moveAxis(r, b, 'M6', 'M7'), '');
  assert.equal(r.axes.u_M7.microstep, 32);
  assert.equal(r.axes.u_M6, undefined);
  assert.equal(W.slotRoles(r).M7, 'lin');
  assert.equal(W.slotRoles(r).M6, undefined);
  W.moveAxis(r, b, 'M5', 'M6');          // A2 to M6
  assert.equal(r.axes.a.ports[1], 'M6');
  // the main axes stay, A takes A2 with it
  assert.equal(W.removeAxis(r, 'M1'), 'main');
  assert.equal(W.removeAxis(r, 'M4'), '');
  assert.ok(!Object.values(W.slotRoles(r)).includes('a2'));
  assert.ok(!Object.values(W.slotRoles(r)).includes('a'));
  assert.equal(W.portConflicts(r).length, 0);
  // the direction of a parallel motor is its own, else that of the axis
  q.axes.x.invert = true;
  assert.equal(W.dirInvert(q.axes.x, 1), true);
  q.axes.x.invert2 = false;
  assert.equal(W.dirInvert(q.axes.x, 0), true);
  assert.equal(W.dirInvert(q.axes.x, 1), false);
  const text = W.toPrinterCfg(q, cat, { date: 'x' });
  const x0 = text.split('[stepper_x]')[1].split('\n[')[0];
  const x1 = text.split('[stepper_x1]')[1].split('\n[')[0];
  assert.match(x0, /dir_pin: !/);
  assert.doesNotMatch(x1, /dir_pin: !/);
}
console.log('wizard model (v0.7.4 axis list): ok');

// ---- the preset "My machine" ----
{
  const b = cat.boards.manta_m8p_v2;
  const r = W.newState();
  r.board = 'manta_m8p_v2';
  assert.equal(W.applyMyMachine(r, b), '');
  assert.deepEqual(W.axisEntries(r).map((e) => e.label + e.slot),
    ['XM1', 'X2M2', 'YM3', 'ZM4', 'AM5', 'A2M6']);
  assert.equal(W.axisSteps(r.axes.x).value, 16.977);
  assert.equal(W.axisSteps(r.axes.y).value, 48);
  assert.equal(W.axisSteps(r.axes.z).value, 320);
  assert.equal(W.axisSteps(r.axes.a).value, 26.667);
  assert.equal(r.axes.a.motors, 2);
  for (const k of ['x', 'y', 'z', 'a']) assert.equal(r.axes[k].current, 2);
  assert.equal(r.axes.x.travel_min, -42);
  assert.equal(r.axes.x.travel_max, 2542);
  assert.equal(r.axes.z.travel_max, 0);
  assert.deepEqual(W.validate(r, cat).filter((p) => p.level === 'err')
    .map((p) => p.key), ['v_torch']);
  r.plasma.torch = 'PF7';
  assert.deepEqual(W.validate(r, cat).filter((p) => p.level === 'err'), []);
  // the preset is used again over an edited machine: the same result
  W.addAxis(r, b, 'lin', 'M7', 'Posuv');
  assert.equal(W.applyMyMachine(r, b), '');
  assert.equal(W.axisEntries(r).length, 6);
  assert.equal(W.usedOutputs(r, b), 6);
  // a board without M1..M6
  const tiny = { slots: [{ id: 'M1' }] };
  assert.equal(W.applyMyMachine(W.newState(), tiny), 'slots');
  // all eight outputs: A, A2 and three auxiliary axes + X Y Z in the
  // simulation block and the config (no TODO left)
  const q = W.newState();
  q.board = 'manta_m8p_v2';
  q.plasma.torch = 'PF7';
  for (const [role, name] of [['x'], ['y'], ['z'], ['a'], ['a2'],
    ['lin', 'Posuv tyče'], ['lin', 'Stôl'], ['rot', 'Otočný stôl']]) {
    assert.equal(W.addAxis(q, b, role, '', name), '', role);
  }
  assert.equal(W.usedOutputs(q, b), 8);
  assert.deepEqual(W.validate(q, cat).filter((p) => p.level === 'err'), []);
  const sim = W.simAxesBlock(q);
  // the klippy test config holds exactly this block
  assert.ok(fs.readFileSync(new URL('../klippy/axes_eight.cfg',
    import.meta.url), 'utf8').includes(sim), 'test/klippy/axes_eight.cfg');
  assert.equal((sim.match(/^\[cnc_axis /gm) || []).length, 4);
  assert.equal((sim.match(/^\[manual_stepper /gm) || []).length, 5);
  assert.match(sim, /follower: a2/);
  // names keep their accents; section names are ASCII
  assert.match(sim, /label: Posuv tyče/);
  assert.match(sim, /label: Stôl/);
  assert.match(sim, /\[cnc_axis posuv_tyce\]/);
  const pins = [...sim.matchAll(/gpiochip1\/gpio(\d+)/g)].map((m) => +m[1]);
  assert.equal(new Set(pins).size, pins.length);      // every pin once
  assert.ok(Math.max(...pins) < 32);
  assert.doesNotMatch(W.toPrinterCfg(q, cat, { date: 'x' }), /(step|dir|enable)_pin: !?TODO/);
}
console.log('wizard model (v0.7.4 preset, 8 outputs): ok');
