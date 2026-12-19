#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Live tests of the CNC mill on the running simulated mill (via the API)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# ONLY for the simulated mill of scripts/sim-machine-stack.sh mill
# (config/sample-mill-1000x600-sim.cfg: simulated VFD on Modbus, tool
# setter on the simulated probe input). It moves the machine and runs
# the spindle: never point it at a real machine.
#
#   scripts/sim-machine-stack.sh mill start
#   ~/klippy-env/bin/python scripts/mill_live_test.py [tests]
#
# Each test prints one JSON line and the script exits non-zero on failure.
import argparse, json, sys, threading, time
import cnc_live_test as L

SETTER_Z = -60.          # simulated surface of the tool setter

def spindle():
    return L.query('cnc_spindle')['cnc_spindle']

def coolant():
    return L.query('cnc_coolant')['cnc_coolant']

def toolchange():
    return L.query('cnc_toolchange')['cnc_toolchange']

def coords():
    return L.query('cnc_coords')['cnc_coords']

def timed(script):
    t0 = time.time()
    L.gcode(script)
    return time.time() - t0

def near(a, b, tol):
    return abs(a - b) <= tol

def in_background(script):
    # M6 waits for the operator: send it from a thread
    out = {}
    def run():
        try:
            out['result'] = L.gcode(script)
        except Exception as e:
            out['error'] = str(e)
    th = threading.Thread(target=run, daemon=True)
    th.start()
    return th, out

def test_spindle():
    res = {'test': 'spindle'}
    sp = spindle()
    # M3: waits for the VFD to report the speed (0 -> 18000: 3/4 of 4 s)
    res['m3_s'] = round(timed('M3 S18000'), 2)
    sp = spindle()
    res['m3_at_speed'] = (sp['phase'] == 'at_speed' and sp['direction']
                          == 'cw' and near(sp['rpm_actual'], 18000., 540.))
    res['m3_time_ok'] = 2.5 < res['m3_s'] < 4.5
    # Override 50 %: no waiting (realtime), the VFD follows by itself
    res['ovr_s'] = round(timed('CNC_SPINDLE_OVERRIDE S=50'), 2)
    settled = L.wait_for(lambda: spindle()['phase'] == 'at_speed'
                         and near(spindle()['rpm_actual'], 9000., 270.), 6,
                         poll=0.1)
    res['ovr_ok'] = bool(settled) and res['ovr_s'] < 0.5
    L.gcode('CNC_SPINDLE_OVERRIDE S=100')
    L.wait_for(lambda: spindle()['phase'] == 'at_speed', 6, poll=0.1)
    # S alone (CNC_SPINDLE_SPEED) changes a running spindle
    L.gcode('CNC_SPINDLE_SPEED S=12000')
    res['s_alone_ok'] = near(spindle()['rpm_actual'], 12000., 360.)
    # Reverse: stops first, then up the other way
    res['m4_s'] = round(timed('M4 S12000'), 2)
    sp = spindle()
    res['m4_ok'] = (sp['direction'] == 'ccw' and sp['phase'] == 'at_speed'
                    and res['m4_s'] > 3.)
    # Below min_rpm is raised to min_rpm
    L.gcode('M4 S100')
    res['min_rpm_ok'] = near(spindle()['rpm_command'], sp['min_rpm'], 1.)
    res['m5_s'] = round(timed('M5'), 2)
    sp = spindle()
    res['m5_ok'] = (sp['direction'] == 'off' and sp['phase'] == 'off'
                    and sp['rpm_actual'] < 100.)
    res['no_error'] = not sp['last_error']
    res['ok'] = all(v for k, v in res.items() if isinstance(v, bool))
    return res

def test_coolant():
    res = {'test': 'coolant'}
    L.gcode('M7\nM8')
    c = coolant()
    res['both_on'] = c['mist'] and c['flood']
    L.gcode('M9')
    c = coolant()
    res['m9_off'] = not c['mist'] and not c['flood']
    # Cycle stop of a program: spindle and coolant off
    L.gcode('G90\nG0 X100 Y100 Z-10 F6000\nM400')
    L.start_job('mill_test_stop.gcode', ['M3 S12000', 'M8',
                                         'G1 X900 F1500', 'G1 Y500'])
    L.wait_for(lambda: L.query('cnc_motion')['cnc_motion']['state'] == 'run'
               and coolant()['flood'], 15, poll=0.1)
    time.sleep(1.)
    res['running'] = spindle()['direction'] == 'cw' and coolant()['flood']
    # Feed hold keeps the spindle running
    L.gcode('PAUSE')
    L.wait_for(lambda: L.query('cnc_motion')['cnc_motion']['state']
               == 'held', 5)
    res['hold_keeps_spindle'] = spindle()['direction'] == 'cw'
    L.gcode('CANCEL_PRINT')
    L.wait_for(lambda: L.query('cnc_motion')['cnc_motion']['state']
               == 'idle', 10)
    sp, c = spindle(), coolant()
    res['stop_spindle_off'] = sp['direction'] == 'off'
    res['stop_coolant_off'] = not c['flood'] and not c['mist']
    res['ok'] = all(v for k, v in res.items() if isinstance(v, bool))
    return res

def change(tool, resume=True):
    # M6 to <tool>; returns (waited, change result)
    th, out = in_background('CNC_TOOL_SELECT T=%d\nM6' % (tool,))
    waited = L.wait_for(lambda: toolchange()['waiting'], 60, poll=0.1)
    info = {'waited': bool(waited), 'pos': L.live_pos()}
    if waited and resume:
        time.sleep(0.3)
        L.gcode('CNC_RESUME')
    th.join(120 if resume else 0.1)
    info.update(out)
    return info, th

def test_toolchange():
    res = {'test': 'toolchange'}
    L.gcode('SIM_SHEET Z=%.3f' % (SETTER_Z,))
    try:
        L.gcode('G28\nCNC_TOOL_SET T=1 LENGTH=0 DIAMETER=6 NAME="Test 6"\n'
                'CNC_TOOL_SET T=2 LENGTH=0 DIAMETER=3 NAME="Test 3"')
        if toolchange()['current'] == 1:
            change(2)            # T1 must be a real change below
        L.gcode('M3 S12000\nM8')
        info, _ = change(1)
        res['t1_waited'] = info['waited']
        res['t1_at_change_pos'] = (near(info['pos'][0], 500., 0.01)
                                   and near(info['pos'][1], 20., 0.01))
        res['t1_done'] = 'result' in info and toolchange()['current'] == 1
        res['spindle_stopped'] = spindle()['direction'] == 'off'
        res['coolant_off'] = not coolant()['flood']
        # Reference tool on the setter
        L.gcode('CNC_TOOL_MEASURE T=1 REFERENCE=1')
        c = coords()
        res['reference_z'] = c['tool_reference']
        res['reference_ok'] = near(c['tool_reference'], SETTER_Z, 0.05)
        # T2 is 5 mm longer: measured automatically after M6
        L.gcode('SIM_SHEET Z=%.3f' % (SETTER_Z + 5.,))
        info, _ = change(2)
        c = coords()
        t2 = [t for t in c['tools'] if t['tool'] == 2][0]
        res['t2_length'] = round(t2['length'], 3)
        res['t2_length_ok'] = near(t2['length'], 5., 0.05)
        res['g43_ok'] = c['tool'] == 2 and near(c['tool_offset'], 5., 0.05)
        # Cycle stop while waiting: change cancelled, tool unchanged
        info, th = change(1, resume=False)
        L.gcode('CANCEL_PRINT')
        th.join(20)
        res['stop_info'] = [info.get('waited'), info.get('error', '')[:80],
                            toolchange()['current']]
        res['stop_cancels'] = (info['waited'] and not toolchange()['waiting']
                               and toolchange()['current'] == 2)
        L.wait_for(lambda: L.query('cnc_motion')['cnc_motion']['state']
                   == 'idle', 10)
    finally:
        L.gcode('SIM_SHEET OFF=1\nM5\nM9')
    res['ok'] = all(v for k, v in res.items() if isinstance(v, bool))
    return res

def test_program():
    # A mill program: tool change (operator presses Start), spindle with
    # S, coolant, a few cuts, G43 from the tool change
    res = {'test': 'program'}
    L.gcode('SIM_SHEET Z=%.3f' % (SETTER_Z + 5.,))
    try:
        L.gcode('G28\nG54\nG10 L2 P1 X100 Y100 Z-100')
        if toolchange()['current'] == 1:
            change(2)            # T1 M6 of the program must wait
        prog = ['%', '(mill test)', 'G21 G90 G17', 'T1 M6', 'S15000 M3',
                'M8', 'G43 H1', 'G0 X0 Y0 Z10', 'G1 Z-1 F300',
                'G1 X50 F1200', 'G2 X60 Y10 I0 J10', 'G1 Y50', 'S9000',
                'G1 X0', 'G0 Z10', 'M9', 'M5', 'M30', '%']
        L.upload('mill_live.nc', '\n'.join(prog) + '\n')
        check = L.check_file('mill_live.nc')
        res['check_ok'] = not check['errors']
        if not res['check_ok']:
            res['check_errors'] = check['errors']
        L.api('POST', '/printer/print/start', {'filename': 'mill_live.nc'})
        waited = L.wait_for(lambda: toolchange()['waiting'], 60, poll=0.1)
        res['waited_for_tool'] = bool(waited)
        time.sleep(0.3)
        L.gcode('CNC_RESUME')
        seen = {'max_rpm': 0.}
        def watch():
            s = spindle()
            seen['max_rpm'] = max(seen['max_rpm'], s['rpm_command'])
            return L.job_state() in ('complete', 'error', 'cancelled')
        L.wait_for(watch, 180, poll=0.2)
        res['complete'] = L.job_state() == 'complete'
        res['spindle_15000'] = near(seen['max_rpm'], 15000., 1.)
        res['tool_1'] = toolchange()['current'] == 1
        res['end_off'] = (spindle()['direction'] == 'off'
                          and not coolant()['flood'])
    finally:
        L.gcode('SIM_SHEET OFF=1\nM5\nM9')
    res['ok'] = all(v for k, v in res.items() if isinstance(v, bool))
    return res

TESTS = {'spindle': test_spindle,
         'coolant': test_coolant,
         'toolchange': test_toolchange,
         'program': test_program}

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--url', default='http://localhost:7127')
    ap.add_argument('tests', nargs='*', default=list(TESTS))
    args = ap.parse_args()
    L.BASE = args.url
    L.check_ready()
    if L.query('machine')['machine'].get('type') != 'mill':
        raise Exception('not a simulated mill: ' + args.url)
    L.gcode('G28')
    ok = True
    for name in args.tests:
        res = TESTS[name]()
        print(json.dumps(res))
        sys.stdout.flush()
        ok = ok and res['ok']
    sys.exit(0 if ok else 1)

if __name__ == '__main__':
    main()
