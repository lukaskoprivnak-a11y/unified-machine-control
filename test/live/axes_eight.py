#!/usr/bin/env python3
# Live test in the simulation: the axes added in the wizard (eight outputs in
# use) move, one stop ends a move at once, E-STOP stops them all, and after
# a restart every axis is back. Starts its own simulated MCU and host:
#   UNIMO_SIM_MCU=path/to/klipper.elf python3 test/live/axes_eight.py
# (the simulated MCU is the one scripts/update-vm-studio.sh builds). Needs
# nothing else; it does not touch the machine of the VM.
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
TMP = tempfile.mkdtemp(prefix='axes8-')
SOCK = os.path.join(TMP, 'sock')
NAMES = ['a', 'posuv_tyce', 'stol', 'otocny_stol']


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


def pos(n):
    return status('cnc_axis ' + n).get('position')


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


def main():
    cfg = os.path.join(TMP, 'live.cfg')
    with open(cfg, 'w') as f:
        f.write('[include %s/test/klippy/axes_eight.cfg]\n\n[mcu]\n'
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
    axes = sorted(o for o in call('objects/list', {})['result']['objects']
                  if o.startswith('cnc_axis '))
    assert len(axes) == 4, axes
    assert gc('G28') == 'ok' and gc('G90') == 'ok'
    for n in NAMES:      # every axis moves
        assert gc('CNC_AXIS_JOG AXIS=%s DELTA=2' % n) == 'ok', n
        assert abs(pos(n) - 2.) < 1e-6, (n, pos(n))
    assert gc('CNC_AXIS_GOTO AXIS=a POS=0') == 'ok'
    for n in NAMES:      # one stop ends a long move at once
        out = {}

        def jog(n=n):
            out[n] = gc('CNC_AXIS_JOG AXIS=%s DELTA=300' % n)
        th = threading.Thread(target=jog)
        th.start()
        time.sleep(1.5)
        t0 = time.time()
        gc('CNC_AXIS_STOP AXIS=%s' % n, 20)
        th.join(20)
        assert time.time() - t0 < 3, n
        assert 0 < abs(pos(n)) < 250, (n, pos(n))
        print('stop %-12s ok in %.2f s at %.1f' % (
            n, time.time() - t0, pos(n)))
    # E-STOP with a move running and the others queued behind it
    out = {}
    ths = []
    for n in NAMES:
        def jog(n=n):
            out[n] = gc('CNC_AXIS_JOG AXIS=%s DELTA=300' % n)
        th = threading.Thread(target=jog)
        th.start()
        ths.append(th)
        time.sleep(0.2)
    time.sleep(2)
    t0 = time.time()
    call('emergency_stop', {}, 10)
    for th in ths:
        th.join(20)
    assert time.time() - t0 < 10, 'E-STOP too slow'
    assert status('webhooks')['state'] == 'shutdown'
    print('E-STOP: all moves ended after %.2f s' % (time.time() - t0))
    # restart: every axis is back
    gc('FIRMWARE_RESTART', 30)
    time.sleep(3)
    assert wait_ready(60), 'not ready after the restart'
    again = sorted(o for o in call('objects/list', {})['result']['objects']
                   if o.startswith('cnc_axis '))
    assert again == axes, again
    assert gc('G28') == 'ok'
    for n in NAMES:
        assert gc('CNC_AXIS_JOG AXIS=%s DELTA=1' % n) == 'ok', n
    print('after the restart: %d axes move' % len(again))
    print('OK')


if __name__ == '__main__':
    main()
