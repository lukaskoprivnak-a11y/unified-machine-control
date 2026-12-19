// Unit tests of the setup wizard model (studio/app/js/setup-model.js)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
//   node --test test/studio/setup_model_test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../studio/app/js/setup-model.js';

// A FluidNC config like the plasma table of the project (CRLF, comments,
// keys the wizard does not know, sensors not mounted yet)
const FIXTURE = [
  'board: Dobermann S3',
  'name: Test plasma 2700x1300',
  '# header comment stays',
  'stepping:',
  '  engine: I2S_STATIC',
  '  pulse_us: 5',
  'axes:',
  '  shared_stepper_disable_pin: NO_PIN',
  '  x:',
  '    steps_per_mm: 16.977',
  '    max_rate_mm_per_min: 5000.000',
  '    acceleration_mm_per_sec2: 100.000',
  '    max_travel_mm: 2700.000',
  '    soft_limits: true',
  '    homing:',
  '      cycle: 2',
  '      positive_direction: false',
  '      mpos_mm: 0.000',
  '    motor0:',
  '      # TODO sensor: limit_neg_pin: gpio.42:low:pu',
  '      limit_neg_pin: NO_PIN',
  '      limit_pos_pin: NO_PIN',
  '      limit_all_pin: NO_PIN',
  '      # TODO sensor: true after mounting',
  '      hard_limits: false',
  '      pulloff_mm: 2.000',
  '      standard_stepper:',
  '        step_pin: I2SO.0',
  '        direction_pin: I2SO.1',
  '        disable_pin: I2SO.2',
  '    motor1:',
  '      # TODO sensor: limit_neg_pin: gpio.41:low:pu',
  '      limit_neg_pin: NO_PIN',
  '      limit_pos_pin: NO_PIN',
  '      limit_all_pin: NO_PIN',
  '      # TODO sensor: true after mounting',
  '      hard_limits: false',
  '      standard_stepper:',
  '        step_pin: I2SO.3',
  '        direction_pin: I2SO.4:low',
  '        disable_pin: I2SO.5',
  '  y:',
  '    steps_per_mm: 16.977',
  '    max_rate_mm_per_min: 5000.000',
  '    acceleration_mm_per_sec2: 100.000',
  '    max_travel_mm: 1300.000',
  '    soft_limits: true',
  '    homing:',
  '      cycle: 2',
  '      positive_direction: false',
  '    motor0:',
  '      limit_neg_pin: gpio.40:low:pu',
  '      hard_limits: true',
  '      standard_stepper:',
  '        step_pin: I2SO.6',
  '        direction_pin: I2SO.7',
  '        disable_pin: I2SO.8',
  '  z:',
  '    steps_per_mm: 400.000',
  '    max_rate_mm_per_min: 1000.000',
  '    acceleration_mm_per_sec2: 50.000',
  '    max_travel_mm: 280.000',
  '    soft_limits: true',
  '    homing:',
  '      cycle: 1',
  '      positive_direction: true',
  '    motor0:',
  '      limit_pos_pin: NO_PIN',
  '      standard_stepper:',
  '        step_pin: I2SO.12',
  '        direction_pin: I2SO.13',
  '        disable_pin: I2SO.14',
  'probe:',
  '  pin: gpio.47:low',
  '  check_mode_start: true',
  'relay:',
  '  output_pin: gpio.5',
  '  off_on_alarm: true',
  'start:',
  '  must_home: true',
  '',
].join('\r\n');

test('steps per mm of the drives', () => {
  const rack = { drive: 'rack', module: 1.5, teeth: 20, ratio: 1,
                 steps_rev: 200, microstep: 8 };
  assert.equal(M.round3(M.stepsPerMm(rack)), 16.977);
  assert.equal(M.round3(M.travelPerRev(rack)), 94.248);
  assert.equal(M.stepsPerMm({ drive: 'screw', lead: 4, ratio: 1,
                              steps_rev: 200, microstep: 8 }), 400);
  assert.equal(M.stepsPerMm({ drive: 'belt', pitch: 2, belt_teeth: 20,
                              ratio: 1, steps_rev: 200, microstep: 16 }), 80);
  assert.equal(M.stepsPerMm({ drive: 'screw', lead: 5, ratio: 2,
                              steps_rev: 200, microstep: 1 }), 80);
  assert.equal(M.stepsPerMm({ drive: 'steps', steps_per_mm: 33.3 }), 33.3);
});

test('sensor pin attributes', () => {
  assert.equal(M.sensorSuffix('npn', 'no'), ':low:pu');
  assert.equal(M.sensorSuffix('npn', 'nc'), ':pu');
  assert.equal(M.sensorSuffix('pnp', 'no'), ':pd');
  assert.equal(M.sensorSuffix('pnp', 'nc'), ':low:pd');
  for (const [kind, contact] of [['npn', 'no'], ['npn', 'nc'], ['pnp', 'no'],
                                 ['pnp', 'nc']]) {
    const s = M.sensorFromPin('gpio.40' + M.sensorSuffix(kind, contact));
    assert.deepEqual(s, { input: 'gpio.40', kind, contact });
  }
  assert.equal(M.sensorFromPin('NO_PIN'), null);
  assert.equal(M.corePin('PF4', 'npn', 'nc'), '^PF4');
  assert.equal(M.corePin('PF4', 'npn', 'no'), '^!PF4');
});

test('prefill from config.yaml', () => {
  const m = M.fromFluidnc(FIXTURE);
  assert.equal(m.name, 'Test plasma 2700x1300');
  assert.equal(m.must_home, true);
  const x = m.axes.x;
  assert.equal(x.enabled, true);
  assert.equal(x.travel, 2700);
  assert.equal(x.drive, 'rack');
  assert.equal(x.module, 1.5);
  assert.equal(x.teeth, 20);
  assert.equal(x.microstep, 8);
  assert.equal(x.guessed, true);
  assert.equal(x.homing, 'min');
  assert.equal(x.motors.length, 2);
  assert.equal(x.motors[0].connector, '1');
  assert.equal(x.motors[1].connector, '2');
  assert.equal(x.motors[1].invert_dir, true);
  assert.deepEqual(x.motors[0].sensor, { mounted: false, input: 'gpio.42',
                                         kind: 'npn', contact: 'no' });
  assert.equal(m.axes.y.motors[0].sensor.mounted, true);
  assert.equal(m.axes.z.drive, 'screw');
  assert.equal(m.axes.z.lead, 4);
  assert.equal(m.axes.z.homing, 'max');
  assert.equal(m.axes.a.enabled, false);
  assert.deepEqual(m.probe, { enabled: true, input: 'gpio.47', kind: 'npn',
                              contact: 'no' });
  assert.equal(m.torch.output, 'gpio.5');
});

test('unchanged answers change only the drive comments', () => {
  const m = M.fromFluidnc(FIXTURE);
  const out = M.applyToFluidnc(FIXTURE, m);
  assert.ok(out.includes('\r\n'), 'CRLF kept');
  const diff = M.lineDiff(FIXTURE, out).filter((d) => d.op !== ' ');
  assert.deepEqual(diff.map((d) => d.op + d.text.trim()), [
    '+# unimo-drive: rack module=1.5 teeth=20 ratio=1 steps=200 microstep=8',
    '+# unimo-drive: rack module=1.5 teeth=20 ratio=1 steps=200 microstep=8',
    '+# unimo-drive: screw lead=4 ratio=1 steps=200 microstep=8',
  ]);
  // Written again and read back: the drive is no guess any more
  const m2 = M.fromFluidnc(out);
  assert.equal(m2.axes.x.guessed, false);
  assert.equal(M.applyToFluidnc(out, m2), out);
});

test('changed answers: sensors mounted, one motor, new axis, laser', () => {
  const m = M.fromFluidnc(FIXTURE);
  const x = m.axes.x;
  x.motors[0].sensor.mounted = true;
  x.motors = x.motors.slice(0, 1);
  x.microstep = 16;
  m.axes.a = Object.assign(M.emptyAxis('a'), {
    enabled: true, drive: 'steps', steps_per_mm: 10, travel: 360,
    homing: 'none', motors: [M.emptyMotor('7')] });
  m.type = 'laser';
  const out = M.applyToFluidnc(FIXTURE, m).replace(/\r\n/g, '\n');
  const y = new M.YamlDoc(out);
  assert.equal(y.get('axes/x/steps_per_mm'), '33.953');
  assert.equal(y.get('axes/x/motor0/limit_neg_pin'), 'gpio.42:low:pu');
  assert.equal(y.get('axes/x/motor0/hard_limits'), 'true');
  assert.equal(y.has('axes/x/motor1'), false);
  assert.ok(!/TODO sensor: limit_neg_pin: gpio\.42/.test(out));
  assert.ok(!/gpio\.41/.test(out), 'motor1 block and its comment removed');
  assert.equal(y.get('axes/a/motor0/standard_stepper/step_pin'), 'I2SO.18');
  assert.equal(y.get('axes/a/max_travel_mm'), '360.000');
  assert.equal(y.has('relay'), false);
  assert.equal(y.get('Laser/output_pin'), 'gpio.5');
  assert.equal(y.get('stepping/pulse_us'), '5', 'unknown keys stay');
  assert.ok(out.includes('# header comment stays'));
});

test('sensor not mounted keeps the input off with a TODO', () => {
  const m = M.fromFluidnc(FIXTURE);
  m.axes.y.motors[0].sensor.mounted = false;
  const y = new M.YamlDoc(M.applyToFluidnc(FIXTURE, m));
  assert.equal(y.get('axes/y/motor0/limit_neg_pin'), 'NO_PIN');
  assert.equal(y.get('axes/y/motor0/hard_limits'), 'false');
  assert.ok(y.commentAbove('axes/y/motor0/limit_neg_pin', 'TODO sensor:')
    .text.includes('gpio.40:low:pu'));
});

test('checks of the answers', () => {
  const m = M.fromFluidnc(FIXTURE);
  assert.equal(M.validate(m).filter((p) => p.level === 'error').length, 0);
  m.axes.y.motors[0].connector = '1';
  m.axes.z.travel = 0;
  const keys = M.validate(m).filter((p) => p.level === 'error')
    .map((p) => p.key).sort();
  assert.deepEqual(keys, ['v_pin_twice', 'v_travel']);
});

test('the same answers give printer.cfg for the Unimo core', () => {
  const m = Object.assign(M.fromFluidnc(FIXTURE), { board: 'manta_m8p_v2' });
  m.axes.x.motors[0].connector = 'M1';
  m.axes.x.motors[1].connector = 'M2';
  m.axes.y.motors[0].connector = 'M3';
  m.axes.z.motors[0].connector = 'M4';
  m.axes.y.motors[0].sensor.input = 'PF2';
  const cfg = M.toPrinterCfg(m);
  assert.ok(cfg.includes('[machine]\ntype: plasma'));
  assert.ok(cfg.includes('[stepper_x1]\nstep_pin: PE2\ndir_pin: !PE1'));
  assert.ok(cfg.includes('rotation_distance: 94.248'));
  assert.ok(cfg.includes('[stepper_y]\nstep_pin: PB8'));
  assert.ok(cfg.includes('endstop_pin: ^!PF2'));
  assert.ok(cfg.includes('position_endstop: 280'));
  assert.ok(cfg.includes('homing_positive_dir: true'));
  assert.ok(cfg.includes('[cnc_tool torch]\ndriver: relay\npin: gpio.5'));
});

test('line diff', () => {
  const d = M.lineDiff('a\nb\nc', 'a\nx\nc');
  assert.deepEqual(d.map((x) => x.op + x.text), [' a', '-b', '+x', ' c']);
});

test('equal numbers keep their notation', () => {
  const text = 'axes:\n  x:\n    steps_per_mm: 80\n    max_rate_mm_per_min: '
    + '12000\n    acceleration_mm_per_sec2: 800\n    max_travel_mm: 1500\n'
    + '    soft_limits: true\n';
  const m = M.fromFluidnc(text);
  const out = M.applyToFluidnc(text, m);
  assert.ok(out.includes('steps_per_mm: 80\n'));
  assert.ok(out.includes('max_rate_mm_per_min: 12000\n'));
  m.axes.x.travel = 1400;
  assert.ok(M.applyToFluidnc(text, m).includes('max_travel_mm: 1400.000'));
});
