#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Live tests of CNC mode on the running simulated machine (via Moonraker)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# ONLY for the simulated machine (Linux process MCU with simulated GPIO).
# It moves the machine: never point it at a real machine.
#
# Each test prints one JSON line and the script exits non-zero on failure.
import argparse, json, math, os, random, re, socket, sys, threading, time
import uuid
import urllib.error, urllib.parse, urllib.request

BASE = 'http://localhost:7125'
TOKEN = None                 # login of the Studio (--pin)
SOCK = None                  # API socket of the core (--sock)
ARC_FUZZ = 12
ARC_CASE = ''                # only these cases of arc_before_cut (regex)

def api(method, path, params=None, body=None, headers=None):
    url = BASE + path
    if TOKEN:
        params = dict(params or {}, studio_token=TOKEN)
    if params:
        url += '?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, data=body, method=method,
                                 headers=headers or {})
    with urllib.request.urlopen(req, timeout=600) as resp:
        data = json.loads(resp.read().decode())
        return data.get('result', data)

def gcode(script):
    return api('POST', '/printer/gcode/script', {'script': script})

def query(*objs):
    return api('GET', '/printer/objects/query', {o: '' for o in objs})['status']

def upload(name, text):
    boundary = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file";'
            ' filename="%s"\r\nContent-Type: text/plain\r\n\r\n%s\r\n--%s--'
            '\r\n' % (boundary, name, text, boundary)).encode()
    api('POST', '/server/files/upload', body=body, headers={
        'Content-Type': 'multipart/form-data; boundary=%s' % boundary})

def live_pos():
    return query('motion_report')['motion_report']['live_position'][:3]

def wait_for(cond, timeout, poll=0.02):
    end = time.time() + timeout
    while time.time() < end:
        res = cond()
        if res:
            return res
        time.sleep(poll)
    return None

def check_ready():
    st = query('webhooks', 'machine')
    if st['webhooks']['state'] != 'ready':
        raise Exception('printer not ready: ' + st['webhooks']['state'])
    if not st.get('machine', {}).get('cnc_mode'):
        raise Exception('machine is not in CNC mode')

def start_job(name, lines):
    upload(name, '\n'.join(lines) + '\n')
    api('POST', '/printer/print/start', {'filename': name})

def job_state():
    return query('print_stats')['print_stats']['state']

def test_feed_hold(feed=3000., accel=500.):
    # Long straight cut, hold in the middle, resume, check end position
    gcode('G90\nG0 X100 Y100 Z20 F9000\nM400')
    start_job('cnc_test_hold.gcode', ['G1 X1000 Y100 F%d' % (feed,)])
    wait_for(lambda: query('cnc_motion')['cnc_motion']['state'] == 'run', 10)
    time.sleep(3.)
    p_hold = live_pos()
    t0 = time.time()
    gcode('PAUSE')
    t_api = time.time() - t0
    held = wait_for(
        lambda: query('cnc_motion')['cnc_motion']['state'] == 'held', 10)
    t_held = time.time() - t0
    p_stop = live_pos()
    time.sleep(2.)
    p_after = live_pos()
    drift = abs(p_after[0] - p_stop[0])
    ps_paused = job_state()
    gcode('RESUME')
    done = wait_for(lambda: job_state() == 'complete', 60, poll=0.2)
    wait_for(lambda: query('cnc_motion')['cnc_motion']['state'] == 'idle',
             30, poll=0.2)
    p_end = live_pos()
    v = feed / 60.
    stop_dist = p_stop[0] - p_hold[0]
    res = {
        'test': 'feed_hold', 'api_s': round(t_api, 3),
        'hold_to_standstill_s': round(t_held, 3),
        'reported_latency_s':
            query('cnc_motion')['cnc_motion']['last_hold_latency'],
        'stop_distance_mm': round(stop_dist, 2),
        'pure_decel_mm': round(v * v / (2. * accel), 2),
        'drift_while_held_mm': round(drift, 4),
        'print_state_while_held': ps_paused,
        'end_x': round(p_end[0], 3),
    }
    res['ok'] = bool(held and done and drift < 0.001
                     and abs(p_end[0] - 1000.) < 0.01
                     and ps_paused == 'paused')
    return res

def dist_to_rect(p, x0, y0, x1, y1):
    # Distance of point p from the outline of rectangle x0,y0 - x1,y1
    x, y = p[0], p[1]
    dx = min(abs(x - x0), abs(x - x1)) if y0 <= y <= y1 else None
    dy = min(abs(y - y0), abs(y - y1)) if x0 <= x <= x1 else None
    cands = [d for d in (dx, dy) if d is not None]
    if not cands:
        return min(math.hypot(x - cx, y - cy)
                   for cx in (x0, x1) for cy in (y0, y1))
    return min(cands)

def test_hold_on_path(holds=8, feed=3000.):
    # Repeated holds on a rectangle (including near corners); every
    # sampled position must stay on the programmed outline.
    import random
    rnd = random.Random(42)
    x0, y0, x1, y1 = 200., 200., 300., 260.
    gcode('G90\nG0 X%.1f Y%.1f Z20 F9000\nM400' % (x0, y0))
    lines = []
    for _ in range(4):
        lines += ['G1 X%.1f Y%.1f F%d' % (x1, y0, feed),
                  'G1 X%.1f Y%.1f' % (x1, y1), 'G1 X%.1f Y%.1f' % (x0, y1),
                  'G1 X%.1f Y%.1f' % (x0, y0)]
    start_job('cnc_test_hold_path.gcode', lines)
    wait_for(lambda: query('cnc_motion')['cnc_motion']['state'] == 'run', 10)
    max_dev = 0.
    held_ok = 0
    t_next = time.time() + rnd.uniform(0.5, 2.)
    while True:
        st = query('cnc_motion', 'print_stats', 'motion_report', 'webhooks')
        if st['webhooks']['state'] != 'ready':
            return {'test': 'hold_on_path', 'ok': False,
                    'error': st['webhooks']['state_message'][:120]}
        p = st['motion_report']['live_position']
        max_dev = max(max_dev, dist_to_rect(p, x0, y0, x1, y1))
        if (st['print_stats']['state'] == 'complete'
                and st['cnc_motion']['state'] == 'idle'):
            break
        if held_ok < holds and time.time() >= t_next:
            gcode('PAUSE')
            if wait_for(lambda: query('cnc_motion')['cnc_motion']['state']
                        == 'held', 5):
                held_ok += 1
            p = live_pos()
            max_dev = max(max_dev, dist_to_rect(p, x0, y0, x1, y1))
            time.sleep(rnd.uniform(0.2, 1.))
            gcode('RESUME')
            t_next = time.time() + rnd.uniform(0.3, 2.)
        time.sleep(0.03)
    p_end = live_pos()
    res = {'test': 'hold_on_path', 'holds': held_ok,
           'max_deviation_mm': round(max_dev, 4),
           'end': [round(v, 3) for v in p_end[:2]]}
    res['ok'] = (held_ok == holds and max_dev < 0.05
                 and abs(p_end[0] - x0) < 0.01 and abs(p_end[1] - y0) < 0.01)
    return res

def _stop_check(name, hold_first):
    gcode('G90\nG0 X100 Y100 Z20 F9000\nM400')
    start_job('cnc_test_stop.gcode', ['G1 X1000 Y100 F3000',
                                      'G1 X1000 Y500', 'G1 X100 Y500'])
    wait_for(lambda: query('cnc_motion')['cnc_motion']['state'] == 'run', 10)
    time.sleep(2.)
    if hold_first:
        gcode('PAUSE')
        wait_for(lambda: query('cnc_motion')['cnc_motion']['state']
                 == 'held', 5)
        time.sleep(0.5)
    p_req = live_pos()
    t0 = time.time()
    gcode('CANCEL_PRINT')
    idle = wait_for(lambda: query('cnc_motion')['cnc_motion']['state']
                    == 'idle', 10)
    t_idle = time.time() - t0
    p_stop = live_pos()
    st = query('print_stats', 'webhooks', 'gcode_move')
    gpos = st['gcode_move']['gcode_position']
    # Machine must still accept moves and know where it is
    gcode('G90\nG1 X150 Y150 F6000\nM400')
    p_next = live_pos()
    res = {'test': name, 'stop_to_idle_s': round(t_idle, 3),
           'travel_after_request_mm': round(p_stop[0] - p_req[0], 2),
           'print_state': st['print_stats']['state'],
           'gcode_pos_matches': abs(gpos[0] - p_stop[0]) < 0.01,
           'next_move_ok': abs(p_next[0] - 150.) < 0.01
                           and abs(p_next[1] - 150.) < 0.01}
    res['ok'] = bool(idle and st['webhooks']['state'] == 'ready'
                     and res['print_state'] == 'cancelled'
                     and res['gcode_pos_matches'] and res['next_move_ok']
                     and p_stop[0] < 999.)
    if hold_first:
        res['ok'] = res['ok'] and abs(res['travel_after_request_mm']) < 0.01
    return res

def test_cycle_stop():
    return _stop_check('cycle_stop', False)

def test_stop_while_held():
    return _stop_check('stop_while_held', True)

def live_velocity():
    return query('motion_report')['motion_report']['live_velocity']

def wait_velocity(target, timeout=3., tol=0.03):
    t0 = time.time()
    ok = wait_for(lambda: abs(live_velocity() - target) <= target * tol,
                  timeout)
    return (time.time() - t0) if ok else None

def test_overrides():
    gcode('G90\nG0 X100 Y100 Z20\nM400\nCNC_RAPID_OVERRIDE S=100\nM220 S100')
    start_job('cnc_test_override.gcode', ['G1 X1200 Y100 F3000'])
    res = {'test': 'overrides'}
    res['t_100pct'] = wait_velocity(50., 5.)
    gcode('M220 S50')
    res['t_50pct'] = wait_velocity(25.)
    gcode('M220 S200')
    res['t_200pct'] = wait_velocity(100.)
    gcode('M220 S5')
    res['clamped_to_10pct'] = wait_velocity(5.) is not None
    gcode('M220 S100')
    wait_for(lambda: job_state() == 'complete', 120, poll=0.2)
    wait_for(lambda: query('cnc_motion')['cnc_motion']['state'] == 'idle',
             30, poll=0.2)
    end_ok = abs(live_pos()[0] - 1200.) < 0.01
    # Rapid override on a long G0 (rapid = max_velocity, 150 mm/s)
    gcode('CNC_RAPID_OVERRIDE S=50')
    start_job('cnc_test_rapid.gcode', ['G0 X100 Y100'])
    res['t_rapid_50pct'] = wait_velocity(75., 8.)
    wait_for(lambda: query('cnc_motion')['cnc_motion']['state'] == 'idle',
             60, poll=0.2)
    gcode('CNC_RAPID_OVERRIDE S=100')
    st = query('webhooks')
    res['end_ok'] = end_ok
    res['ok'] = bool(res['t_100pct'] is not None and res['t_50pct']
                     and res['t_200pct'] and res['clamped_to_10pct']
                     and res['t_rapid_50pct'] and end_ok
                     and st['webhooks']['state'] == 'ready')
    for k in list(res):
        if isinstance(res[k], float):
            res[k] = round(res[k], 3)
    return res

def gcode_err(script):
    try:
        gcode(script)
        return None
    except urllib.error.HTTPError as e:
        return e.read().decode()[:200]

def wait_idle(timeout=30):
    return wait_for(lambda: query('cnc_motion')['cnc_motion']['state']
                    == 'idle', timeout)

def test_jog():
    res = {'test': 'jog'}
    gcode('G90\nG0 X500 Y500 Z20\nM400')
    wait_idle()
    # Step jogs 10 / 1 / 0.1 mm
    for d in (10., 1., 0.1):
        gcode('CNC_JOG X=%s F=1200' % (d,))
    wait_idle()
    p = live_pos()
    res['step_ok'] = abs(p[0] - 511.1) < 0.001
    # Step jog outside the limits is refused, nothing moves
    err = gcode_err('CNC_JOG Y=-600')
    wait_idle()
    res['limit_refused'] = err is not None and 'outside limits' in err
    res['no_move_on_refuse'] = abs(live_pos()[1] - 500.) < 0.001
    # Mainsail style relative jog outside limits is refused as a whole
    err = gcode_err('G91\nG1 Y-600 F3000\nG90')
    gcode('G90')
    wait_idle()
    res['g1_limit_refused'] = (err is not None
                               and abs(live_pos()[1] - 500.) < 0.001)
    # Continuous jog with keep-alive, then stop
    gcode('CNC_JOG_START AXIS=X DIR=1 F=1800')
    t_end = time.time() + 1.5
    while time.time() < t_end:
        gcode('CNC_JOG_KEEPALIVE')
        time.sleep(0.2)
    moving = live_velocity() > 25.
    gcode('CNC_JOG_STOP')
    t0 = time.time()
    wait_idle(5)
    res['cont_stop_s'] = round(time.time() - t0, 3)
    res['cont_ok'] = moving and live_pos()[0] > 540.
    # Continuous jog without keep-alive must stop by itself
    p0 = live_pos()[0]
    gcode('CNC_JOG_START AXIS=X DIR=-1 F=1800')
    t0 = time.time()
    wait_for(lambda: query('cnc_jog')['cnc_jog']['active'] is False, 5)
    wait_idle(5)
    res['timeout_stop_s'] = round(time.time() - t0, 3)
    res['timeout_reason'] = query('cnc_jog')['cnc_jog']['last_stop_reason']
    res['timeout_travel_mm'] = round(p0 - live_pos()[0], 2)
    # Continuous jog to the limit stops exactly at the limit
    gcode('G0 Z270\nM400')
    gcode('CNC_JOG_START AXIS=Z DIR=1 F=600')
    t_end = time.time() + 5
    while time.time() < t_end and query('cnc_jog')['cnc_jog']['active']:
        gcode('CNC_JOG_KEEPALIVE')
        time.sleep(0.2)
    wait_idle(5)
    res['limit_z'] = round(live_pos()[2], 3)
    res['ok'] = bool(res['step_ok'] and res['limit_refused']
                     and res['no_move_on_refuse'] and res['g1_limit_refused']
                     and res['cont_ok']
                     and res['timeout_reason'] == 'keep-alive timeout'
                     and res['timeout_stop_s'] < 1.5
                     and abs(res['limit_z'] - 280.) < 0.001
                     and query('webhooks')['webhooks']['state'] == 'ready')
    gcode('G0 Z20')
    return res

def near(p, x, y, tol=0.001):
    return abs(p[0] - x) < tol and abs(p[1] - y) < tol

def test_coords():
    res = {'test': 'coords'}
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG10 L2 P2 X0 Y0 Z0\nG92.1')
    gcode('G90\nG0 X100 Y200 Z20\nG10 L20 P1 X0 Y0\nG54\n'
          'G0 X10 Y10\nM400')
    res['g54'] = near(live_pos(), 110., 210.)
    gp = query('gcode_move')['gcode_move']['gcode_position']
    res['g54_gcode_pos'] = near(gp, 10., 10.)
    gcode('G10 L2 P2 X1000 Y500\nG55\nG0 X0 Y0\nM400')
    res['g55'] = near(live_pos(), 1000., 500.)
    gcode('G53 G0 X50 Y50\nM400')
    res['g53'] = near(live_pos(), 50., 50.)
    gcode('G0 X0 Y0\nM400')
    res['g53_non_modal'] = near(live_pos(), 1000., 500.)
    gcode('G92 X0 Y0\nG0 X5 Y0\nM400')
    res['g92'] = near(live_pos(), 1005., 500.)
    gcode('G92.1\nG0 X0 Y0\nM400')
    res['g92_1'] = near(live_pos(), 1000., 500.)
    # Offsets survive a restart
    api('POST', '/printer/firmware_restart')
    time.sleep(3.)
    wait_for(lambda: query('webhooks')['webhooks']['state'] == 'ready', 60,
             poll=0.5)
    st = query('cnc_coords')['cnc_coords']
    res['persist_active'] = st['active']
    res['persist_g54'] = st['wcs']['G54'][:2]
    gcode('G28\nG0 Z20\nG0 X0 Y0\nM400')
    res['after_restart'] = near(live_pos(), 1000., 500.)
    # Leave the machine in G54 with zero offsets
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG10 L2 P2 X0 Y0 Z0')
    res['ok'] = bool(res['g54'] and res['g54_gcode_pos'] and res['g55']
                     and res['g53'] and res['g53_non_modal'] and res['g92']
                     and res['g92_1'] and res['persist_active'] == 'G55'
                     and near(res['persist_g54'], 100., 200.)
                     and res['after_restart'])
    return res

CAM_PROGRAM = """%
(CAM dialect test: comments, modal moves, arcs, M0)
N10 G90 G21 G40 G17
N20 G54
N30 G00 X50 Y50 Z10
N40 G01 Z2 F1200
N50 X150 F6000
N60 Y150
N70 G02 X150 Y250 I0 J50
N80 M00 (operator stop)
N90 G02 X50 Y150 I-100 J0
N100 G01 X050.0 Y050.0
N110 G00 Z10
N120 M30
%"""

def test_program():
    res = {'test': 'program'}
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 Z20\nM400')
    gcode('G10 L20 P1 Z0')
    upload('live_cam.nc', CAM_PROGRAM + '\n')
    api('POST', '/printer/print/start', {'filename': 'live_cam.nc'})
    # M0 holds the program at the end of the first arc
    res['held_at_m0'] = bool(wait_for(lambda: query('cnc_motion')[
        'cnc_motion']['state'] == 'held', 30))
    res['m0_pos'] = [round(v, 3) for v in live_pos()]
    gcode('CNC_RESUME')
    res['complete'] = bool(wait_for(lambda: job_state() == 'complete', 60))
    res['end_pos'] = [round(v, 3) for v in live_pos()]
    st = query('cnc_program')['cnc_program']['last_check']
    res['check_ok'] = st['ok']
    # A program outside the limits is refused at start
    upload('live_bad.nc', 'G90\nG0 X10 Y10\nG1 X9000 F2000\nM30\n')
    try:
        api('POST', '/printer/print/start', {'filename': 'live_bad.nc'})
        res['refused'] = False
    except urllib.error.HTTPError:
        res['refused'] = True
    res['not_started'] = job_state() != 'printing'
    gcode('G10 L2 P1 X0 Y0 Z0')
    res['ok'] = bool(res['held_at_m0'] and near(res['m0_pos'], 150., 250.,
                                                0.01)
                     and res['complete'] and near(res['end_pos'], 50., 50.,
                                                  0.01)
                     and res['check_ok'] and res['refused']
                     and res['not_started'])
    return res

def torch():
    return query('cnc_tool torch')['cnc_tool torch']

def wait_torch(cond, timeout):
    return bool(wait_for(lambda: cond(torch()), timeout))

TORCH_JOB = ['G90', 'G0 X100 Y100', 'M3', 'G1 X600 F3000', 'M5',
             'G0 X100 Y100']

def test_torch():
    res = {'test': 'torch'}
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 Z20\nM400')
    gcode('G10 L20 P1 Z0\nSIM_ARC FAIL=0')
    # Console: M3 waits for arc OK, M5 switches off
    gcode('M3\nM400')
    t = torch()
    res['m3_on'] = t['output'] == 1 and t['arc_ok']
    res['cut_z'] = round(live_pos()[2], 3)
    gcode('M5')
    res['m5_off'] = torch()['output'] == 0
    # Arc lost while cutting: feed hold, torch off, relight on resume
    start_job('torch_job.gcode', TORCH_JOB)
    res['cutting'] = wait_torch(lambda t: t['phase'] == 'cutting', 15)
    time.sleep(1.5)
    gcode('SIM_ARC LOSS=1')
    t0 = time.time()
    res['loss_held'] = bool(wait_for(lambda: query('cnc_motion')[
        'cnc_motion']['state'] == 'held', 5))
    res['loss_torch_off'] = torch()['output'] == 0
    res['loss_stop_s'] = round(time.time() - t0, 2)
    gcode('CNC_RESUME')
    res['relit'] = wait_torch(lambda t: t['phase'] == 'cutting'
                              and t['output'] == 1, 10)
    # Operator hold: torch off, relight on resume
    time.sleep(0.3)
    gcode('CNC_HOLD')
    res['hold_off'] = wait_torch(lambda t: t['output'] == 0, 1)
    gcode('CNC_RESUME')
    res['hold_relit'] = wait_torch(lambda t: t['output'] == 1
                                   and t['phase'] == 'cutting', 10)
    res['complete'] = bool(wait_for(lambda: job_state() == 'complete', 30))
    res['end_off'] = torch()['output'] == 0
    res['pierces'] = torch()['pierce_count']
    # Cycle stop while cutting: torch off, job cancelled
    wait_idle()
    start_job('torch_job2.gcode', TORCH_JOB)
    wait_torch(lambda t: t['phase'] == 'cutting', 15)
    time.sleep(0.3)
    gcode('CNC_STOP')
    res['stop_off'] = torch()['output'] == 0
    res['stop_state'] = job_state()
    # No arc OK in a program: retries, torch off, the job pauses; stop ends it
    wait_idle()
    gcode('SET_CNC_TOOL TOOL=torch ARC_TIMEOUT=1 ARC_RETRIES=1'
          ' ARC_RETRY_DELAY=0.3')
    gcode('SIM_ARC FAIL=1')
    start_job('torch_job3.gcode', TORCH_JOB)
    res['fail_stopped'] = bool(wait_torch(
        lambda t: t['pause_reason'] == 'no_arc', 15))
    res['fail_off'] = torch()['output'] == 0
    res['fail_error'] = torch()['last_error']
    res['fail_attempts'] = torch()['ignite_fail_count']
    gcode('CNC_STOP')
    wait_for(lambda: job_state() in ('cancelled', 'error'), 10)
    gcode('SIM_ARC FAIL=0\nSET_CNC_TOOL TOOL=torch ARC_TIMEOUT=3 ARC_RETRIES=2'
          ' ARC_RETRY_DELAY=1')
    wait_idle()
    gcode('G10 L2 P1 X0 Y0 Z0')
    res['ok'] = bool(res['m3_on']
                     and abs(res['cut_z'] - 21.5) < 0.01 and res['m5_off']
                     and res['cutting'] and res['loss_held']
                     and res['loss_torch_off'] and res['relit']
                     and res['hold_off'] and res['hold_relit']
                     and res['complete'] and res['end_off']
                     and res['stop_off'] and res['fail_stopped']
                     and res['fail_off'] and res['fail_attempts'] >= 2)
    return res

def test_pierce_cycle():
    """Pierce cycle with touch-off against the virtual sheet (SIM_SHEET)."""
    res = {'test': 'pierce_cycle'}
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 Z20\nM400')
    gcode('G10 L20 P1 Z0\nSIM_ARC FAIL=0')
    # Virtual sheet: the head switch closes at machine Z 12, the tip is at
    # the surface 1 mm higher (switch_travel)
    gcode('SET_CNC_TOOL TOOL=torch TOUCH=1 SAFE_HEIGHT=10 TOUCH_SPEED=600'
          ' SWITCH_TRAVEL=1 SKIP_DISTANCE=30 CUT_FEED=1200 PIERCE_HEIGHT=3.8'
          ' CUT_HEIGHT=1.5 PIERCE_DELAY=0.3 MATERIAL="Steel 5 mm"')
    gcode('SIM_SHEET Z=12 WARP=0')
    # The head parked far above the probe range: it comes down to the safe
    # height first
    gcode('G53 G0 Z120\nG0 X100 Y100\nM3\nM400')
    t = torch()
    res['surface_z'] = t['surface_z']
    res['summary'] = any('Prepálenie' in m['message'] for m in api(
        'GET', '/server/gcode_store', {'count': 8})['gcode_store'])
    res['cut_z'] = round(live_pos()[2], 3)
    res['on'] = t['output'] == 1 and t['phase'] == 'cutting'
    res['touch_count'] = t['touch_count']
    gcode('M5\nM400')
    res['lift_z'] = round(live_pos()[2], 3)
    # The next pierce is 10 mm away: no touch
    gcode('G0 X110 Y100\nM3\nM400')
    t = torch()
    res['skipped'] = t['touch_skipped']
    res['touch_count_2'] = t['touch_count']
    res['cut_z_2'] = round(live_pos()[2], 3)
    gcode('M5\nM400')
    # Far away: a new touch
    gcode('G0 X400 Y100\nM3\nM400')
    t = torch()
    res['touch_count_3'] = t['touch_count']
    gcode('M5\nM400')
    # No sheet below: error, the torch stays off
    gcode('SIM_SHEET OFF=1\nG0 X800 Y100')
    res['no_sheet_error'] = ''
    try:
        gcode('M3\nM400')
    except Exception as e:
        res['no_sheet_error'] = str(e)[:120]
    t = torch()
    res['no_sheet_off'] = t['output'] == 0
    # The modal state is back after the failed cycle (no G91 left over)
    res['modal_ok'] = query('gcode_move')['gcode_move'][
        'absolute_coordinates'] is True
    res['bilingual_error'] = ' || ' in res['no_sheet_error'] or 'Hlava' in str(
        torch()['last_error'])
    gcode('G0 X810 Y100')
    gcode('SIM_SHEET OFF=1\nSET_CNC_TOOL TOOL=torch TOUCH=0 CUT_FEED=0')
    wait_idle()
    gcode('G10 L2 P1 X0 Y0 Z0')
    res['ok'] = bool(res['on'] and abs(res['surface_z'] - 13) < 0.1
                     and abs(res['cut_z'] - 14.5) < 0.1
                     and abs(res['lift_z'] - 30) < 0.1
                     and res['touch_count'] == 1 and res['skipped'] == 1
                     and res['touch_count_2'] == 1
                     and abs(res['cut_z_2'] - 14.5) < 0.1
                     and res['touch_count_3'] == 2
                     and res['no_sheet_error'] and res['no_sheet_off']
                     and res['summary'] and res['modal_ok']
                     and res['bilingual_error'])
    return res

def run_async(script):
    """Runs G-code in the background; .error is the message or None."""
    def run():
        try:
            gcode(script)
        except Exception as e:
            t.error = str(e)
    t = threading.Thread(target=run)
    t.error = None
    t.start()
    return t

def moving_z(z):
    return wait_for(lambda: live_pos()[2] < z, 20)

def stands(seconds=1.):
    a = live_pos()
    time.sleep(seconds)
    return near(a, live_pos()[0], live_pos()[1]) and abs(
        a[2] - live_pos()[2]) < 0.001

def test_touch():
    """Hold and stop during the slow touch, lift after a missed touch, no
    motion after an emergency stop."""
    res = {'test': 'touch'}
    setup = ('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 Z20\nM400\n'
             'G10 L20 P1 Z0\nSIM_ARC FAIL=0\n'
             'SET_CNC_TOOL TOOL=torch TOUCH=1 SAFE_HEIGHT=10 TOUCH_SPEED=200'
             ' SWITCH_TRAVEL=1 SKIP_DISTANCE=0 PIERCE_HEIGHT=3.8'
             ' CUT_HEIGHT=1.5 PIERCE_DELAY=0.2')
    gcode(setup)
    gcode('SIM_SHEET Z=12 WARP=0\nG0 X100 Y100 Z10\nM400')
    n0 = torch()['pierce_count']
    # Hold in the middle of the touch: stands at once, goes on after resume
    m3 = run_async('M3\nM400')
    moving_z(25)
    t0 = time.time()
    gcode('CNC_HOLD')
    held = wait_for(lambda: query('cnc_motion')['cnc_motion']['state']
                    == 'held', 3)
    res['hold_s'] = round(time.time() - t0, 2)
    z = live_pos()[2]
    res['hold'] = bool(held) and 20. < z < 25. and stands()
    res['hold_off'] = torch()['output'] == 0
    gcode('CNC_RESUME')
    m3.join()
    t = torch()
    res['resumed'] = (m3.error is None and t['output'] == 1
                      and abs(t['surface_z'] - 13) < 0.1)
    gcode('M5\nM400')
    # Hold and then stop: the whole M3 is cancelled, nothing ignites
    n1 = torch()['pierce_count']
    m3 = run_async('M3\nM400')
    moving_z(25)
    gcode('CNC_HOLD')
    time.sleep(0.5)
    gcode('CNC_STOP')
    m3.join()
    wait_idle()
    res['stop_held'] = (m3.error is None and stands()
                        and live_pos()[2] > 15.
                        and torch()['pierce_count'] == n1 == n0 + 1
                        and torch()['output'] == 0)
    # Stop without a hold, also during the rapid before the touch
    for name, script in (('stop_touch', 'G0 Z10\nM400'),
                         ('stop_rapid', 'G53 G0 Z140\nM400')):
        gcode(script)
        m3 = run_async('M3\nM400')
        z = live_pos()[2]
        moving_z(z - 3)
        gcode('CNC_STOP')
        m3.join()
        wait_idle()
        res[name] = (m3.error is None and stands()
                     and torch()['pierce_count'] == n1
                     and torch()['output'] == 0)
    # A stop in the TOUCH_OFF macro must not set a zero
    gcode('G0 Z10\nM400')
    z0 = query('gcode_move')['gcode_move']['gcode_position'][2]
    base = live_pos()[2] - z0
    m = run_async('TOUCH_OFF')
    moving_z(28)
    gcode('CNC_STOP')
    m.join()
    wait_idle()
    gp = query('gcode_move')['gcode_move']['gcode_position'][2]
    res['macro_g90'] = query('gcode_move')['gcode_move'][
        'absolute_coordinates'] is True
    res['stop_macro'] = (m.error is not None and stands()
                         and abs(live_pos()[2] - gp - base) < 0.01)
    # No sheet: the head goes up again, torch off, one clear message
    gcode('SIM_SHEET OFF=1\nG0 Z10\nM400')
    err = gcode_err('M3\nM400') or ''
    res['miss_z'] = round(live_pos()[2], 2)
    msg = torch()['last_error']
    res['miss'] = (abs(res['miss_z'] - 30) < 0.1 and bool(err)
                   and torch()['output'] == 0)
    res['miss_msg'] = ('(' not in msg and 'Hlava nedosadla' in msg
                       and 'Sonda' not in msg)
    # The same for the macro of the configuration
    gcode('G0 Z5\nM400')
    res['macro_err'] = gcode_err('TOUCH_OFF F=1000') is not None
    res['macro_z'] = round(live_pos()[2], 2)
    res['macro_miss'] = res['macro_err'] and abs(res['macro_z'] - 30) < 0.1
    # The same in a program: the job ends with an error, the head is up
    start_job('touch_miss.gcode', ['G21 G90 G54', 'G0 X120 Y100 Z10', 'M3',
                                   'G1 X150 F1500', 'M5'])
    res['job_error'] = bool(wait_for(lambda: job_state() == 'error', 60))
    wait_idle()
    res['job_z'] = abs(live_pos()[2] - 30) < 0.1 and torch()['output'] == 0
    # Emergency stop in the touch: nothing moves any more
    gcode('G0 Z10\nM400')
    m3 = run_async('M3')
    moving_z(25)
    api('POST', '/printer/emergency_stop')
    m3.join()
    time.sleep(0.5)
    res['estop_stands'] = (stands() and live_pos()[2] < 26.
                           and torch()['output'] == 0)
    restart_and_wait()
    gcode('SIM_INPUT PIN=%s VALUE=0' % (PROBE_PIN,))
    gcode('G28')
    res['ok'] = all(v for v in res.values() if isinstance(v, bool))
    return res


ARC_PIN = 'gpiochip0/gpio25'

def test_arc():
    """Arc OK: retries then pause, flicker filter, lost arc with lift and
    resume at the point of the interruption."""
    res = {'test': 'arc'}
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 Z20\nM400')
    gcode('G10 L20 P1 Z0\nSIM_ARC FAIL=0')
    gcode('SET_CNC_TOOL TOOL=torch ARC_TIMEOUT=1 ARC_RETRIES=2'
          ' ARC_RETRY_DELAY=0.3 ARC_LOST_FILTER=0.4 ARC_LOST_LIFT=12'
          ' PIERCE_HEIGHT=3.8 CUT_HEIGHT=1.5 PIERCE_DELAY=0.2')
    # 1) no arc at the start: 3 attempts, torch off, pause, then resume
    #    with a working arc ignites and the job completes
    n0 = torch()['ignite_fail_count']
    gcode('SIM_ARC FAIL=1')
    start_job('arc_job1.gcode', TORCH_JOB)
    res['paused_no_arc'] = wait_torch(
        lambda t: t['pause_reason'] == 'no_arc', 15)
    t = torch()
    res['fails'] = t['ignite_fail_count'] - n0
    res['off_while_paused'] = t['output'] == 0
    res['state_paused'] = job_state() == 'paused'
    gcode('SIM_ARC FAIL=0')
    gcode('CNC_RESUME')
    res['resumed'] = bool(wait_for(lambda: job_state() == 'complete', 30))
    # 2) a flicker shorter than the filter does not stop the job
    wait_idle()
    start_job('arc_job2.gcode', TORCH_JOB)
    wait_torch(lambda t: t['phase'] == 'cutting', 15)
    lost0 = torch()['arc_lost_count']
    gcode('SIM_INPUT PIN=%s VALUE=0' % ARC_PIN)
    gcode('SIM_INPUT PIN=%s VALUE=1' % ARC_PIN)
    time.sleep(0.8)
    res['flicker_ignored'] = (torch()['arc_lost_count'] == lost0
                              and job_state() == 'printing')
    # 3) lost arc: hold, torch off, lift by 12 mm, pause; resume lowers,
    #    relights and the job completes at the end of the cut
    z_cut = live_pos()[2]
    gcode('SIM_ARC LOSS=1')
    res['lost_paused'] = wait_torch(
        lambda t: t['pause_reason'] == 'arc_lost', 6)
    res['lost_off'] = torch()['output'] == 0
    lifted = wait_for(lambda: live_pos()[2] > z_cut + 11, 6)
    res['lifted'] = bool(lifted)
    gcode('CNC_RESUME')
    res['relit'] = wait_torch(lambda t: t['phase'] == 'cutting'
                              and t['output'] == 1, 15)
    res['z_back'] = bool(wait_for(lambda: abs(live_pos()[2] - z_cut) < 0.2,
                                  8))
    res['lost_complete'] = bool(wait_for(lambda: job_state() == 'complete', 30))
    res['lost_count'] = torch()['arc_lost_count'] - lost0
    wait_idle()
    gcode('SET_CNC_TOOL TOOL=torch ARC_TIMEOUT=3 ARC_RETRIES=2 '
          'ARC_RETRY_DELAY=1 ARC_LOST_FILTER=0.1 ARC_LOST_LIFT=15')
    gcode('G10 L2 P1 X0 Y0 Z0')
    res['ok'] = bool(res['paused_no_arc'] and res['fails'] == 3
                     and res['off_while_paused'] and res['state_paused']
                     and res['resumed'] and res['flicker_ignored']
                     and res['lost_paused'] and res['lost_off']
                     and res['lifted'] and res['relit'] and res['z_back']
                     and res['lost_complete'] and res['lost_count'] == 1)
    return res

class MoveTrace:
    """Every move the steppers really get and every switching of the torch,
    from the socket of the core (klippy -a <sock>, option --sock)."""
    TOOL = 'cnc_tool torch'
    KEYS = ['torch_on_time', 'arc_ok_time', 'pierce_end_time',
            'torch_off_time', 'pierce_count']
    def __init__(self, path):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.connect(path)
        self.moves, self.ignitions, self.offs = [], [], set()
        self.tool = {}
        self.lock = threading.Lock()
        self._send(1, 'motion_report/dump_trapq',
                   {'name': 'toolhead', 'response_template': {'key': 'moves'}})
        self._send(2, 'objects/subscribe',
                   {'objects': {self.TOOL: self.KEYS},
                    'response_template': {'key': 'tool'}})
        threading.Thread(target=self._read, daemon=True).start()
    def _send(self, rid, method, params):
        self.sock.sendall(json.dumps(
            {'id': rid, 'method': method, 'params': params}).encode()
            + b'\x03')
    def _read(self):
        buf = b''
        while True:
            try:
                data = self.sock.recv(65536)
            except OSError:
                return
            if not data:
                return
            parts = (buf + data).split(b'\x03')
            buf = parts.pop()
            for p in parts:
                self._message(json.loads(p))
    def _message(self, msg):
        if msg.get('id') == 1:
            return
        params = msg.get('params', msg.get('result')) or {}
        with self.lock:
            if msg.get('key') == 'moves':
                self.moves.extend(params['data'])
                return
            self.tool.update(params.get('status', {}).get(self.TOOL, {}))
            t = self.tool
            if t.get('torch_off_time'):
                self.offs.add(t['torch_off_time'])
            ign = tuple(t.get(k, 0.) for k in self.KEYS[:3])
            if ign[2] > ign[0] > 0. and ign not in self.ignitions:
                self.ignitions.append(ign)
            if ign[0]:
                self.ons = getattr(self, 'ons', set()) | {ign[0]}
    def start(self):
        with self.lock:
            self.moves, self.ignitions = [], []
            self.offs, self.ons = set(), set()
    def close(self):
        self.sock.close()

# Contours parallel to the axes, rapids always diagonal: a move tells by its
# direction what it is
ARC_JOB = ['G90', 'G0 X100 Y100', 'M3', 'G1 X250 F3000', 'G1 Y160', 'M5',
           'G0 X400 Y100', 'M3', 'G1 X500 F3000', 'M5', 'G0 X300 Y40']
# axis along, fixed coordinate, from, to
ARC_JOB_CUT = [(0, 100., 100., 250.), (1, 250., 100., 160.),
               (0, 100., 400., 500.)]
HOLD_DECEL = 0.8        # [s] the longest deceleration after a feed hold

def check_trace(tr, t0, pierce_delay):
    """No contour move before Arc OK and the end of the pierce delay, no
    move in the plane while the torch ignites or pierces."""
    with tr.lock:
        moves = [m for m in tr.moves if m[0] >= t0]
        igns = [i for i in tr.ignitions if i[0] >= t0]
        ons = sorted(o for o in tr.ons if o >= t0)
        offs = sorted(o for o in tr.offs if o >= t0)
    bad = []
    def next_off(t):
        return min([o for o in offs if o > t] or [float('inf')])
    for on, arc, end in igns:
        if arc < on or end < arc + pierce_delay - 0.001:
            bad.append('pierce %.3f %.3f %.3f' % (on, arc, end))
    ends = dict((on, end) for on, _, end in igns)
    # torch on, but not yet ready to cut
    wait = [(on, min(ends.get(on, float('inf')), next_off(on))) for on in ons]
    lit = [(end, next_off(end)) for on, _, end in igns
           if next_off(on) >= end]
    first, spans = [], [[] for _ in ARC_JOB_CUT]
    for t, dur, v, a, pos, d in moves:
        dist = (v * dur + .5 * a * dur * dur) * math.hypot(d[0], d[1])
        if dist < 0.01:                # (a rounding of the steps at a probe)
            continue
        t1 = t + dur
        contour = abs(d[0]) < 1e-4 or abs(d[1]) < 1e-4
        if any(t < w1 - 1e-4 and t1 > w0 + 1e-4 for w0, w1 in wait):
            bad.append('XY while igniting %.3f x%.2f' % (t, pos[0]))
        if not contour:
            continue
        axis = 0 if abs(d[0]) > abs(d[1]) else 1
        a0 = pos[axis]
        a1 = a0 + dist * (1 if d[axis] > 0 else -1)
        for i, (ax, fix, lo, hi) in enumerate(ARC_JOB_CUT):
            if (ax == axis and abs(pos[1 - axis] - fix) < 0.02
                    and min(a0, a1) > lo - 0.02 and max(a0, a1) < hi + 0.02):
                spans[i].append((min(a0, a1), max(a0, a1)))
                break
        else:
            bad.append('off the contour %.3f x%.2f y%.2f'
                       % (t, pos[0], pos[1]))
        if any(l0 - 1e-4 <= t <= l1 for l0, l1 in lit):
            continue
        if any(o - 0.02 <= t and t1 <= o + HOLD_DECEL for o in offs):
            continue            # slowing down after a hold
        bad.append('cut without arc %.3f x%.2f' % (t, pos[0]))
    for l0, _ in lit:
        cut = [m[0] for m in moves if m[0] >= l0 - 1e-4
               and (abs(m[5][0]) < 1e-6 or abs(m[5][1]) < 1e-6)
               and abs(m[5][2]) < 1e-6 and m[2] + m[3] > 0.]
        if cut:
            first.append(round(min(cut) - l0, 3))
    # The whole contour was cut. (The union of the moves: the queue is read
    # ahead, so a move that a hold shortened later is in it at full length)
    missing = 0.
    for (_, _, lo, hi), sp in zip(ARC_JOB_CUT, spans):
        at = lo
        for a0, a1 in sorted(sp):
            missing += max(0., a0 - at)
            at = max(at, a1)
        missing += max(0., hi - at)
    return bad, round(missing, 2), first, len(igns)

def test_arc_before_cut():
    """A cutting move in the plane never starts before Arc OK and the end of
    the pierce delay: every ignition, checked in the real motion queue."""
    res = {'test': 'arc_before_cut'}
    if not SOCK:
        return {'test': 'arc_before_cut', 'skipped': 'no --sock', 'ok': True}
    delay = 0.6
    tr = MoveTrace(SOCK)
    rnd = random.Random(5)
    def hold(phase=None, after=0., pause=0.8, cycle=None):
        def act():
            if phase:
                wait_torch(lambda t: t['phase'] == phase, 20)
            if cycle:
                wait_torch(lambda t: t['cycle'] == cycle, 20)
            time.sleep(after)
            gcode('CNC_HOLD')
            time.sleep(pause)
            gcode('SIM_ARC FAIL=0')
            gcode('CNC_RESUME')
        return act
    def late_arc():
        n = torch()['ignite_fail_count']
        wait_torch(lambda t: t['ignite_fail_count'] > n, 20)
        gcode('SIM_ARC FAIL=0')
    def lost_arc():
        wait_torch(lambda t: t['phase'] == 'cutting', 20)
        time.sleep(0.7)
        gcode('SIM_ARC LOSS=1')
        wait_torch(lambda t: t['pause_reason'] == 'arc_lost', 6)
        time.sleep(1.5)
        gcode('CNC_RESUME')
    def lost_and_hold():
        lost_arc()
        hold(phase='piercing', after=0.1)()
    cases = [('plain', None, 0), ('late_arc', late_arc, 1),
             ('hold_igniting', hold('igniting', 0.2), 1),
             ('hold_piercing', hold('piercing', 0.1), 0),
             ('hold_piercing_short', hold('piercing', 0., 0.1), 0),
             ('lost_arc', lost_arc, 0), ('lost_and_hold', lost_and_hold, 0),
             ('hold_cut_height', hold(cycle='cut_height'), 0)]
    for i in range(ARC_FUZZ):
        t = rnd.uniform(0., 7.)
        cases.append(('hold_%.2f' % t, hold(after=t, pause=0.5), 0))
    all_ok = True
    for touch in (0, 1):
        gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 Z20\nM400')
        gcode('G10 L20 P1 Z%d\nSIM_ARC FAIL=0' % (7 if touch else 0,))
        gcode('SIM_SHEET Z=12 WARP=0' if touch else 'SIM_SHEET OFF=1')
        gcode('SET_CNC_TOOL TOOL=torch TOUCH=%d SAFE_HEIGHT=10'
              ' TOUCH_SPEED=600 SWITCH_TRAVEL=1 SKIP_DISTANCE=0 CUT_FEED=0'
              ' PIERCE_HEIGHT=3.8 CUT_HEIGHT=1.5 PIERCE_DELAY=%.2f'
              ' ARC_TIMEOUT=1.5 ARC_RETRIES=3 ARC_RETRY_DELAY=0.3'
              ' ARC_LOST_FILTER=0.1 ARC_LOST_LIFT=8' % (touch, delay))
        for name, act, fail in cases:
            if ARC_CASE and not re.search(ARC_CASE, name):
                continue
            gcode('G0 X40 Y20\nM400\nSIM_ARC FAIL=%d' % (fail,))
            time.sleep(0.6)
            t0 = query('toolhead')['toolhead']['estimated_print_time']
            tr.start()
            start_job('arc_before_cut.gcode', ARC_JOB)
            if act is not None:
                act()
            done = bool(wait_for(lambda: job_state() == 'complete', 60))
            wait_idle()
            time.sleep(0.8)
            bad, missing, first, n = check_trace(tr, t0, delay)
            ok = done and not bad and n >= 2 and missing < 0.05
            all_ok = all_ok and ok
            if not ok and os.environ.get('TRACE_DIR'):
                with open(os.path.join(os.environ['TRACE_DIR'], '%s-%d.json'
                                       % (name, touch)), 'w') as f:
                    json.dump({'moves': tr.moves, 'ign': tr.ignitions,
                               'offs': sorted(tr.offs), 't0': t0}, f)
            res['%s/%s' % (name, 'touch' if touch else 'plain')] = {
                'ok': ok, 'ignitions': n, 'xy_after_pierce': first,
                'not_cut': missing, 'bad': bad[:4]}
            if not done:
                gcode('CNC_RESUME')
                gcode('CNC_STOP')
                wait_idle()
    tr.close()
    gcode('SIM_SHEET OFF=1\nSIM_ARC FAIL=0')
    gcode('SET_CNC_TOOL TOOL=torch TOUCH=0 ARC_TIMEOUT=3 ARC_RETRIES=2'
          ' ARC_RETRY_DELAY=1 ARC_LOST_LIFT=15')
    gcode('G10 L2 P1 X0 Y0 Z0')
    res['ok'] = all_ok
    return res

def resume_rec():
    st = query('cnc_resume')['cnc_resume']
    if st['running'] and st['record'] is None:
        # while a program runs the record is only in its file
        st['record'] = api('GET', '/server/files/config/unimo_resume.json')
    return st

RESUME_JOB = ['G21 G90 G54', 'G0 X10 Y10', 'G1 X200 Y10 F1500',
              'G1 X200 Y100', 'G1 X10 Y100', 'G0 X0 Y0']

def test_resume_record():
    """The resume point: position, line and state at a hold, a stop and
    a completed program (record removed)."""
    res = {'test': 'resume_record'}
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 Z20\nG0 X0 Y0\nM400')
    gcode('CNC_RESUME_CLEAR')
    text = '\n'.join(RESUME_JOB) + '\n'
    line2 = text.index('G1 X200 Y10')
    start_job('resume_job.gcode', RESUME_JOB)
    wait_for(lambda: abs(live_pos()[0] - 100) < 40 and live_pos()[1] > 9
             and live_pos()[0] > 60, 20)
    res['running'] = wait_for(lambda: resume_rec()['available'], 5) is not None
    gcode('CNC_HOLD')
    held = wait_for(lambda: query('cnc_motion')['cnc_motion']['state']
                    == 'held', 10)
    time.sleep(0.5)
    r = resume_rec()['record']
    res['held_state'] = bool(held) and r['state'] in ('held', 'paused')
    res['line_is_g1'] = r['line_pos'] == line2
    res['pos_x'] = 60 < r['work'][0] < 200 and abs(r['work'][1] - 10) < 0.2
    res['file'] = r['file'].endswith('resume_job.gcode')
    res['feed'] = abs(r['feed'] - 1500) < 1 and r['absolute'] is True
    pos_held = r['work'][:]
    gcode('CNC_STOP')
    res['stopped'] = bool(wait_for(lambda: job_state() == 'cancelled', 10))
    time.sleep(0.5)
    r = resume_rec()['record']
    res['stop_state'] = r is not None and r['state'] == 'stopped'
    res['stop_line'] = r is not None and r['line_pos'] == line2
    res['stop_pos'] = (r is not None and abs(r['work'][0] - pos_held[0]) < 5
                       and abs(r['work'][1] - 10) < 0.2)
    res['persisted'] = api('GET', '/server/files/config/unimo_resume.json')[
        'state'] == 'stopped'
    # a program that completes leaves no record
    gcode('G0 X0 Y0\nM400')
    start_job('resume_ok.gcode', ['G90', 'G0 X20 Y20', 'G1 X40 Y20 F3000'])
    res['complete'] = bool(wait_for(lambda: job_state() == 'complete', 20))
    res['removed'] = bool(wait_for(lambda: not resume_rec()['available'], 3))
    wait_idle()
    res['ok'] = all(v for k, v in res.items() if isinstance(v, bool))
    return res

PROBE_PIN = 'gpiochip0/gpio24'

def set_probe_later(value, delay):
    t = threading.Timer(delay, lambda: gcode('SIM_INPUT PIN=%s VALUE=%d'
                                             % (PROBE_PIN, value)))
    t.start()
    return t

def probe_result():
    return query('cnc_probe')['cnc_probe']['last_result']

def verify_probe():
    # The input check by hand: open, contact, open
    for value in (0, 1, 0):
        gcode('SIM_INPUT PIN=%s VALUE=%d' % (PROBE_PIN, value))
        time.sleep(0.1)
        gcode('QUERY_CNC_PROBE VERIFY=1')
    return query('cnc_probe')['cnc_probe']['input_verified']

def test_probe():
    res = {'test': 'probe'}
    gcode('SIM_INPUT PIN=%s VALUE=0' % (PROBE_PIN,))
    res['input_verified'] = verify_probe()
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 X100 Y100 Z50\nM400')
    # G38.2 down at 5 mm/s, contact after 1 s: stops on the MCU
    t = set_probe_later(1, 1.0)
    gcode('G38.2 Z5 F300')
    t.join()
    r = probe_result()
    res['g38_2'] = r.get('success')
    res['g38_2_z'] = r.get('position', [0, 0, 0])[2]
    res['g38_2_xy_exact'] = near(r.get('position', [0, 0]), 100., 100.)
    stop = live_pos()[2]
    res['stopped_at_contact'] = abs(stop - res['g38_2_z']) < 0.05
    res['already_refused'] = gcode_err('G38.2 Z0 F300') is not None
    # G38.4 away until the contact opens
    t = set_probe_later(0, 1.0)
    gcode('G91\nG38.4 Z5 F120\nG90')
    t.join()
    r = probe_result()
    res['g38_4'] = r.get('success') and r['position'][2] > res['g38_2_z']
    # No contact: G38.3 just ends, G38.2 is an error
    gcode('G38.3 Z30 F600')
    res['g38_3_no_contact'] = probe_result().get('success') is False
    res['g38_2_no_contact_err'] = gcode_err('G38.2 Z20 F600') is not None
    # X probe
    t = set_probe_later(1, 1.0)
    gcode('G38.2 X300 F600')
    t.join()
    r = probe_result()
    res['x_probe'] = r.get('success') and 100. < r['position'][0] < 300.
    gcode('SIM_INPUT PIN=%s VALUE=0' % (PROBE_PIN,))
    # Limits and speed
    res['limit_refused'] = gcode_err('G38.2 Z-10 F300') is not None
    res['speed_refused'] = gcode_err('G38.2 Z10 F5000') is not None
    # TOUCH_OFF: probe the sheet, Z0 there, go to pierce height
    gcode('G0 Z60\nM400')
    t = set_probe_later(1, 1.0)
    gcode('TOUCH_OFF')
    t.join()
    gcode('M400')
    gp = query('gcode_move')['gcode_move']['gcode_position']
    res['touch_off_z'] = round(gp[2], 3)
    gcode('SIM_INPUT PIN=%s VALUE=0' % (PROBE_PIN,))
    gcode('G92.1\nG0 Z50\nM400')
    res['ok'] = bool(res['g38_2'] and res['g38_2_xy_exact']
                     and res['stopped_at_contact'] and res['already_refused']
                     and res['g38_4'] and res['g38_3_no_contact']
                     and res['g38_2_no_contact_err'] and res['x_probe']
                     and res['limit_refused'] and res['speed_refused']
                     and abs(res['touch_off_z'] - 3.8) < 0.01)
    return res

ESTOP_PIN = 'gpiochip0/gpio26'
LIMIT_PIN = 'gpiochip0/gpio27'
BUTTON_PINS = {'hold': 'gpiochip0/gpio28', 'start': 'gpiochip0/gpio29',
               'stop': 'gpiochip0/gpio30'}

def sim_input(pin, value):
    gcode('SIM_INPUT PIN=%s VALUE=%d' % (pin, value))

def press(name):
    sim_input(BUTTON_PINS[name], 1)
    time.sleep(0.1)
    sim_input(BUTTON_PINS[name], 0)

def safety():
    return query('cnc_safety')['cnc_safety']

def restart_and_wait():
    api('POST', '/printer/firmware_restart')
    time.sleep(3.)
    return wait_for(lambda: query('webhooks')['webhooks']['state']
                    in ('ready', 'shutdown'), 60, poll=0.5)

def test_safety():
    res = {'test': 'safety'}
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 Z20\nM400')
    gcode('G10 L20 P1 Z0\nSIM_ARC FAIL=0')
    # Machine buttons during a cut
    start_job('safety_job.gcode', TORCH_JOB)
    wait_torch(lambda t: t['phase'] == 'cutting', 15)
    press('hold')
    res['button_hold'] = bool(wait_for(lambda: query('cnc_motion')[
        'cnc_motion']['state'] == 'held', 5))
    res['button_hold_torch_off'] = torch()['output'] == 0
    press('start')
    res['button_start'] = wait_torch(lambda t: t['output'] == 1
                                     and t['phase'] == 'cutting', 10)
    press('stop')
    res['button_stop'] = bool(wait_for(lambda: job_state() == 'cancelled',
                                       10))
    wait_idle()
    # E-stop input while cutting: MCU shuts down, torch off
    start_job('safety_job2.gcode', TORCH_JOB)
    wait_torch(lambda t: t['phase'] == 'cutting', 15)
    t0 = time.time()
    sim_input(ESTOP_PIN, 1)
    res['estop_shutdown'] = bool(wait_for(lambda: query('webhooks')[
        'webhooks']['state'] == 'shutdown', 5))
    res['estop_s'] = round(time.time() - t0, 2)
    st = safety()
    res['estop_state'] = st['state']
    res['estop_reason'] = st['reason']
    res['estop_torch_off'] = torch()['output'] == 0
    # Restart refused (MCU shuts down again) while the input is active
    restart_and_wait()
    time.sleep(1.)
    res['restart_latched'] = query('webhooks')['webhooks'][
        'state'] == 'shutdown'
    sim_input(ESTOP_PIN, 0)
    restart_and_wait()
    res['released_ready'] = query('webhooks')['webhooks']['state'] == 'ready'
    res['needs_homing'] = safety()['state'] == 'needs_homing'
    res['move_refused'] = gcode_err('G0 X10') is not None
    # Hard limit chain
    gcode('G28')
    sim_input(LIMIT_PIN, 1)
    wait_for(lambda: query('webhooks')['webhooks']['state'] == 'shutdown',
             5)
    st = safety()
    res['limit_state'] = st['state']
    res['limit_reason'] = st['reason']
    sim_input(LIMIT_PIN, 0)
    restart_and_wait()
    gcode('G28')
    res['ready_again'] = safety()['state'] == 'ready'
    gcode('G10 L2 P1 X0 Y0 Z0')
    res['ok'] = bool(res['button_hold'] and res['button_hold_torch_off']
                     and res['button_start'] and res['button_stop']
                     and res['estop_shutdown'] and res['estop_state'] ==
                     'estop' and res['estop_torch_off']
                     and res['restart_latched'] and res['released_ready']
                     and res['needs_homing'] and res['move_refused']
                     and res['limit_state'] == 'alarm'
                     and 'limit' in (res['limit_reason'] or '')
                     and res['ready_again'])
    return res

def test_resume_estop():
    """E-STOP during a program: the record says E-STOP, the position is not
    trusted after the restart until the machine is homed."""
    res = {'test': 'resume_estop'}
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 Z20\nG0 X0 Y0\nM400')
    start_job('resume_estop.gcode', RESUME_JOB)
    wait_for(lambda: live_pos()[0] > 60, 20)
    sim_input(ESTOP_PIN, 1)
    wait_for(lambda: query('webhooks')['webhooks']['state'] == 'shutdown', 5)
    sim_input(ESTOP_PIN, 0)
    restart_and_wait()
    r = resume_rec()
    rec = r['record'] or {}
    res['estop_state'] = rec.get('state') == 'estop'
    res['line_kept'] = rec.get('line_pos') == 23 or rec.get('line_pos', 0) > 0
    res['file_kept'] = str(rec.get('file', '')).endswith('resume_estop.gcode')
    res['untrusted'] = r['position_trusted'] is False
    gcode('G28')
    res['trusted_after_home'] = resume_rec()['position_trusted'] is True
    gcode('CNC_RESUME_CLEAR')
    res['cleared'] = not resume_rec()['available']
    gcode('G10 L2 P1 X0 Y0 Z0')
    res['ok'] = all(v for k, v in res.items() if isinstance(v, bool))
    return res

def test_resume_run():
    """Interrupt a cut with STOP, build the continuation (back 10 mm) and
    run it to the end: the torch lights again and the job completes."""
    res = {'test': 'resume_run'}
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 Z20\nG0 X0 Y0\nM400')
    gcode('SIM_ARC FAIL=0\nCNC_RESUME_CLEAR')
    gcode('SET_CNC_TOOL TOOL=torch ARC_TIMEOUT=3 ARC_RETRIES=2 '
          'PIERCE_HEIGHT=3.8 CUT_HEIGHT=1.5 PIERCE_DELAY=0.2')
    job = ['G21 G90 G54', 'G0 X10 Y10', 'M3', 'G1 X150 Y10 F1500',
           'G1 X150 Y60', 'M5', 'G0 X0 Y0']
    start_job('resume_cut.gcode', job)
    wait_torch(lambda t: t['phase'] == 'cutting', 15)
    wait_for(lambda: live_pos()[0] > 70, 15)
    gcode('CNC_STOP')
    res['stopped'] = bool(wait_for(lambda: job_state() == 'cancelled', 15))
    time.sleep(0.6)
    st = api('GET', '/server/studio_resume/state')
    res['available'] = bool(st['available']) and st['file_exists']
    res['line'] = st.get('line') == 4
    px = st['record']['work'][0]
    r = api('POST', '/server/studio_resume/prepare',
            {'mode': 'back', 'back_mm': 10})
    res['file'] = r['file'] == '_resume/resume_cut_resume.gcode'
    res['start_x'] = abs(r['start']['x'] - (px - 10)) < 0.2
    res['torch'] = bool(r['torch'])
    lines = r['text'].split('\n')
    res['m5_first'] = 'M5' in lines[:3]
    res['m3_present'] = 'M3' in lines
    p0 = torch()['pierce_count']
    api('POST', '/printer/print/start', {'filename': r['file']})
    res['complete'] = bool(wait_for(lambda: job_state() == 'complete', 40))
    res['relit'] = torch()['pierce_count'] - p0 == 1
    wait_idle()
    gcode('M400')
    pos = live_pos()
    res['at_end'] = abs(pos[0]) < 0.5 and abs(pos[1]) < 0.5
    res['record_removed'] = bool(wait_for(
        lambda: not resume_rec()['available'], 3))
    wait_idle()
    gcode('G10 L2 P1 X0 Y0 Z0')
    res['ok'] = all(v for k, v in res.items() if isinstance(v, bool))
    return res

def sheet_z(x, y, z=20., warp=3., lo=(0., 0.), hi=(2700., 1300.)):
    # Same bowl as SIM_SHEET SHAPE=bowl in klippy/extras/sim_io.py
    u = (x - lo[0]) / (hi[0] - lo[0])
    v = (y - lo[1]) / (hi[1] - lo[1])
    return z + warp * ((2. * u - 1.) ** 2 + (2. * v - 1.) ** 2) / 2.

def sheet_map():
    return query('cnc_sheet_map')['cnc_sheet_map']

def test_sheet_map():
    res = {'test': 'sheet_map'}
    gcode('SIM_INPUT PIN=%s VALUE=0' % (PROBE_PIN,))
    gcode('SHEET_MAP_CLEAR\nG54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90'
          '\nG0 X200 Y200 Z60\nM400')
    gcode('SIM_SHEET Z=20 WARP=3 SHAPE=bowl')
    try:
        t0 = time.time()
        gcode('SHEET_MAP_MEASURE X0=200 Y0=200 X1=1100 Y1=800 NX=4 NY=3')
        res['measure_s'] = round(time.time() - t0, 1)
        m = sheet_map()
        inf = m['map']
        res['active'] = m['active']
        errs = []
        for j in range(3):
            for i in range(4):
                x = 200. + 300. * i
                y = 200. + 300. * j
                errs.append(abs(inf['points'][j][i] - sheet_z(x, y)))
        res['max_point_err'] = round(max(errs), 4)
        res['points_ok'] = max(errs) < 0.03
        res['range'] = inf['range']
        res['no_warn'] = m['warn'] is False
        # Work Z0 on the sheet at X200 Y200 (floating head, TOUCH_OFF)
        gcode('G0 X200 Y200\nTOUCH_OFF\nG0 Z1.5\nM400')
        za = live_pos()[2]
        gcode('G0 X1100 Y800 Z1.5\nM400')
        zb = live_pos()[2]
        want = sheet_z(1100., 800.) - sheet_z(200., 200.)
        res['comp_mm'] = round(zb - za, 4)
        res['comp_ok'] = abs((zb - za) - want) < 0.03
        # In between the Z follows the interpolated surface
        gcode('G0 X650 Y500 Z1.5\nM400')
        zc = live_pos()[2]
        want_c = sheet_z(650., 500.) - sheet_z(200., 200.)
        res['between_err'] = round(abs((zc - za) - want_c), 4)
        res['between_ok'] = res['between_err'] < 0.15
        # Off: the programmed Z again
        gcode('SHEET_MAP_OFF\nG0 X1100 Y800 Z1.5\nM400')
        res['off_ok'] = (abs(live_pos()[2] - za) < 0.01
                         and not sheet_map()['active'])
        gcode('SHEET_MAP_ON')
        res['on_again'] = sheet_map()['active']
        # Warning limit
        gcode('SHEET_MAP_LIMIT VALUE=0.5')
        res['warn_on_limit'] = sheet_map()['warn'] is True
        gcode('SHEET_MAP_LIMIT VALUE=3')
        # Keep under a name, new sheet, load it again
        gcode('SHEET_MAP_SAVE NAME="live test"')
        res['saved'] = 'live test' in sheet_map()['saved']
        gcode('SHEET_MAP_CLEAR')
        res['cleared'] = sheet_map()['map'] is None
        gcode('SHEET_MAP_LOAD NAME="live test"')
        m = sheet_map()
        res['loaded'] = m['active'] and m['map']['points'] == inf['points']
        gcode('SHEET_MAP_DELETE NAME="live test"')
        res['deleted'] = 'live test' not in sheet_map()['saved']
        # Not while measuring with a bad area
        res['area_refused'] = gcode_err(
            'SHEET_MAP_MEASURE X0=0 Y0=0 X1=5000 Y1=100 NX=2 NY=2') \
            is not None
    finally:
        gcode('SHEET_MAP_CLEAR\nSIM_SHEET OFF=1\nG92.1\nG90\nG0 Z60\nM400')
    res['ok'] = all(v for k, v in res.items()
                    if isinstance(v, bool))
    return res

PROGRAM_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                           '..', 'test', 'klippy', 'cnc_program')

def check_file(name):
    return api('GET', '/printer/cnc/check_file', {'filename': name})

def run_job(name, timeout):
    t0 = time.time()
    api('POST', '/printer/print/start', {'filename': name})
    wait_for(lambda: job_state() == 'printing', 5)
    done = wait_for(lambda: job_state() in ('complete', 'error',
                                            'cancelled'), timeout)
    return done and job_state() == 'complete', time.time() - t0

def test_mach3():
    # Synthetic programs in the Fusion "Mach3 Plasma" post format
    res = {'test': 'mach3'}
    gcode('SIM_INPUT PIN=%s VALUE=0' % (PROBE_PIN,))
    gcode('G54\nG10 L2 P1 X0 Y0 Z0\nG92.1\nG90\nG0 Z20\nM400')
    gcode('G10 L20 P1 Z0')
    for f in sorted(os.listdir(PROGRAM_DIR)):
        if f.startswith('mach3_') and f.endswith('.tap'):
            with open(os.path.join(PROGRAM_DIR, f)) as fh:
                upload(f, fh.read())
    try:
        good = ['contour', 'holes', 'arcs', 'multi_part', 'z_probe']
        errs = {g: check_file('mach3_%s.tap' % (g,))['errors']
                for g in good}
        res['checks_ok'] = all(not e for e in errs.values())
        if not res['checks_ok']:
            res['check_errors'] = errs
        res['g41_refused'] = any("'In computer'" in e for e in check_file(
            'mach3_g41.tap')['errors'])
        res['f0_refused'] = any('must be above 0' in e for e in check_file(
            'mach3_f0.tap')['errors'])
        # G4 right after M3 does not add to the pierce delay of M3
        upload('live_m3.tap', 'N10 G90\nN15 M3\nN20 M5\nN25 M30\n')
        upload('live_m3_g4.tap',
               'N10 G90\nN15 M3\nN20 G4 P2.\nN25 M5\nN30 M30\n')
        ok1, t1 = run_job('live_m3.tap', 30)
        ok2, t2 = run_job('live_m3_g4.tap', 30)
        delay = torch()['pierce_delay']
        res['g4_extra_s'] = round(t2 - t1, 2)
        res['g4_max_ok'] = bool(ok1 and ok2 and abs(
            (t2 - t1) - (2. - delay)) < 0.3)
        # A program with holes and arcs: every hole pierced, complete
        p0 = torch()['pierce_count']
        res['holes_complete'], _ = run_job('mach3_holes.tap', 120)
        res['holes_pierces'] = torch()['pierce_count'] - p0
        res['holes_ok'] = res['holes_pierces'] == 6
        # Z + G31 probe on a simulated flat sheet at machine Z 15
        gcode('G0 Z40\nM400')
        gcode('SIM_SHEET Z=15 WARP=0')
        p0 = torch()['pierce_count']
        n0 = query('cnc_probe')['cnc_probe']['probe_count']
        res['probe_complete'], _ = run_job('mach3_z_probe.tap', 120)
        pr = query('cnc_probe')['cnc_probe']
        res['probe_count'] = pr['probe_count'] - n0
        res['probe_z'] = pr['last_result'].get('position', [0, 0, 0])[2]
        res['probe_ok'] = (res['probe_count'] == 2
                           and pr['last_result'].get('code') == 'G31'
                           and abs(res['probe_z'] - 15.) < 0.1
                           and torch()['pierce_count'] - p0 == 2)
    finally:
        gcode('SIM_SHEET OFF=1\nG92.1\nG90\nG0 Z60\nM400')
        gcode('SIM_INPUT PIN=%s VALUE=0' % (PROBE_PIN,))
    res['ok'] = all(v for k, v in res.items() if isinstance(v, bool))
    return res

TESTS = {'coords': test_coords,
         'resume_record': test_resume_record,
         'resume_estop': test_resume_estop,
         'resume_run': test_resume_run,
         'arc': test_arc,
         'arc_before_cut': test_arc_before_cut,
         'pierce_cycle': test_pierce_cycle,
         'touch': test_touch,
         'program': test_program,
         'torch': test_torch,
         'probe': test_probe,
         'sheet_map': test_sheet_map,
         'mach3': test_mach3,
         'safety': test_safety,
         'jog': test_jog,
         'overrides': test_overrides,
         'feed_hold': test_feed_hold,
         'hold_on_path': test_hold_on_path,
         'cycle_stop': test_cycle_stop,
         'stop_while_held': test_stop_while_held}

def main():
    global BASE, TOKEN, SOCK, ARC_FUZZ, ARC_CASE
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--url', default=BASE)
    ap.add_argument('--pin', help='PIN of the Studio, once users exist')
    ap.add_argument('--sock', help='API socket of the core (arc_before_cut)')
    ap.add_argument('--case', default='', help='regex of its cases')
    ap.add_argument('--fuzz', type=int, default=ARC_FUZZ,
                    help='holds at random times in arc_before_cut')
    ap.add_argument('--horizon', type=float, default=None,
                    help='commit horizon to set before the tests')
    ap.add_argument('tests', nargs='*', default=sorted(TESTS))
    args = ap.parse_args()
    BASE, SOCK, ARC_FUZZ = args.url, args.sock, args.fuzz
    ARC_CASE = args.case
    if args.pin:
        TOKEN = api('POST', '/server/studio_access/login',
                    {'pin': args.pin})['token']
    check_ready()
    gcode('G28')
    if 'cnc_probe' in api('GET', '/printer/objects/list')['objects']:
        verify_probe()
    if args.horizon is not None:
        gcode('CNC_HORIZON HORIZON=%.3f' % (args.horizon,))
    ok = True
    for name in args.tests:
        res = TESTS[name]()
        print(json.dumps(res))
        sys.stdout.flush()
        ok = ok and res['ok']
    sys.exit(0 if ok else 1)

if __name__ == '__main__':
    main()
