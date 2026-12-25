#!/usr/bin/env python3
# Live test in the simulation: the path mode of axis A. X Y Z and A (with A2)
# move in one queue, the speed is along the surface and every axis keeps to
# its own limit. Starts its own simulated MCU and host:
#   UNIMO_SIM_MCU=path/to/klipper.elf python3 test/live/profile_path.py
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import json, os, signal, socket, subprocess, sys, tempfile, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
MCU = os.environ.get('UNIMO_SIM_MCU') or os.path.expanduser(
    '~/unimo-vm-build/out-linux/klipper.elf')
PY = os.environ.get('UNIMO_PY') or sys.executable
TMP = tempfile.mkdtemp(prefix='path-')
SOCK = os.path.join(TMP, 'sock')


def call(method, params, wait=60):
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(wait)
    s.connect(SOCK)
    s.sendall(json.dumps({'id': 1, 'method': method,
                          'params': params}).encode() + b'\x03')
    buf = b''
    while not buf.endswith(b'\x03'):
        buf += s.recv(65536)
    s.close()
    return json.loads(buf[:-1])


def gc(script, wait=120):
    r = call('gcode/script', {'script': script}, wait)
    return r.get('error', {}).get('message', 'ok')


def status(obj):
    return call('objects/query', {'objects': {obj: None}}, 5)[
        'result']['status'][obj]


def wait_ready(limit=60):
    end = time.time() + limit
    while time.time() < end:
        try:
            st = status('webhooks')['state']
            if st == 'ready':
                return True
            if st == 'shutdown':
                return False
        except Exception:
            pass
        time.sleep(0.5)
    return False


def timed(script):
    t0 = time.time()
    assert gc(script) == 'ok', script
    assert gc('M400') == 'ok'
    return time.time() - t0


def main():
    cfg = os.path.join(TMP, 'live.cfg')
    with open(cfg, 'w') as f:
        f.write('[include %s/test/klippy/cnc_axis.cfg]\n\n[mcu]\n'
                'serial: %s/mcu_pty\n' % (ROOT, TMP))
    procs = [subprocess.Popen([MCU, '-I', TMP + '/mcu_pty'],
                              stdout=open(TMP + '/mcu.log', 'w'),
                              stderr=subprocess.STDOUT)]
    time.sleep(1)
    procs.append(subprocess.Popen(
        [PY, ROOT + '/klippy/klippy.py', cfg, '-a', SOCK, '-l',
         TMP + '/klippy.log', '-I', TMP + '/tty'],
        stdout=open(TMP + '/klippy.out', 'w'), stderr=subprocess.STDOUT))
    try:
        run()
    finally:
        for p in procs:
            p.send_signal(signal.SIGTERM)
        print('logs in', TMP)


def run():
    assert wait_ready(), 'host did not get ready'
    assert gc('G28') == 'ok' and gc('G90') == 'ok'
    assert gc('G0 Z250 Y300 X100 F30000') == 'ok'
    assert gc('CNC_AXIS_ZERO AXIS=a') == 'ok'
    assert gc('CNC_AXIS_PATH AXIS=a ON=1') == 'ok'
    assert status('cnc_axis a')['path'] is True
    # by hand the axis does not move in the path mode
    assert 'path' in gc('CNC_AXIS_JOG AXIS=a DELTA=1').lower()
    # 1. A is the slow axis: 180 deg along 100 mm at 100 mm/s would need
    #    180 deg/s, the limit is 90 deg/s -> about 2 s (not 1 s)
    t = timed('CNC_PATH Y=400 A=180 S=100 F=6000')
    print('A limits the path: %.2f s (1 s without the limit)' % t)
    assert 1.9 < t < 3.2, t
    # 2. 300 mm at 500 mm/s are asked; the machine allows 150 mm/s with an
    #    acceleration of 500 mm/s2 -> about 2.3 s
    t = timed('CNC_PATH Y=100 S=300 F=30000')
    print('the machine limit of the path: %.2f s (0.6 s without)' % t)
    assert 2.15 < t < 3.0, t
    # 3. a program lowers the limit: Y 50 mm/s -> 300 mm takes about 6 s
    assert gc('CNC_PATH_LIMITS YV=50') == 'ok'
    t = timed('CNC_PATH Y=400 S=300 F=30000')
    print('lowered limit of Y: %.2f s' % t)
    assert 5.8 < t < 7.2, t
    assert gc('CNC_PATH_LIMITS RESET=1') == 'ok'
    # 4. A alone along the surface (a tube of radius 20, one turn)
    t = timed('CNC_PATH A=540 S=125.66 F=3000')
    print('one turn of A: %.2f s (2.5 s without the limit)' % t)
    assert 3.8 < t < 5.0, t
    st = status('cnc_axis a')
    assert abs(st['position'] - 540) < 1e-3, st['position']
    # 5. X Y Z and A together end where they were told
    assert gc('CNC_PATH X=150 Y=350 Z=240 A=600 S=80 F=3000') == 'ok'
    assert gc('M400') == 'ok'
    th = status('toolhead')['position']
    assert abs(th[0] - 150) < 1e-3 and abs(th[1] - 350) < 1e-3
    assert abs(status('cnc_axis a')['position'] - 600) < 1e-3
    # 6. a feed hold in the middle of a path: it stops (A and A2 with the
    #    gantry, in one queue), and the rest goes on after the resume
    out = {}

    def part():
        out['r'] = gc('CNC_PATH Y=250 A=780 S=150 F=3000')
    th_ = threading.Thread(target=part)
    t0 = time.time()
    th_.start()
    time.sleep(1.0)
    call('gcode/script', {'script': 'CNC_HOLD'}, 20)
    time.sleep(2.0)
    assert th_.is_alive(), 'the path ended in the hold'
    held = status('cnc_motion')
    assert held['hold'] is True, held
    call('gcode/script', {'script': 'CNC_RESUME'}, 20)
    th_.join(30)
    assert out['r'] == 'ok', out
    assert gc('M400') == 'ok'
    assert abs(status('cnc_axis a')['position'] - 780) < 1e-3
    assert abs(status('toolhead')['position'][1] - 250) < 1e-3
    print('feed hold in a path: ok (%.1f s in all)' % (time.time() - t0))
    # 7. E-STOP in the middle of a path: everything stops
    out = {}

    def long():
        out['r'] = gc('CNC_PATH Y=100 A=3000 S=250 F=3000')
    th_ = threading.Thread(target=long)
    th_.start()
    time.sleep(1.5)
    t0 = time.time()
    call('emergency_stop', {}, 10)
    th_.join(20)
    assert time.time() - t0 < 5
    assert status('webhooks')['state'] == 'shutdown'
    print('E-STOP: ended after %.2f s' % (time.time() - t0))
    print('OK')


if __name__ == '__main__':
    main()
