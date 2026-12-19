#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Measure the CNC commit horizon on a running (simulated) machine
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Runs a generated cutting job through Moonraker for each requested
# commit horizon and reports the measured commit lead, underruns (stalls)
# and whether the machine stayed ready (no "Timer too close" shutdown).
#
# ONLY for the simulated machine (Linux process MCU with simulated GPIO).
# It moves the machine: never point it at a real machine.
import argparse, json, math, sys, time, urllib.request, urllib.parse, uuid

def api(base, method, path, params=None, body=None, headers=None):
    url = base + path
    if params:
        url += '?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, data=body, method=method,
                                 headers=headers or {})
    with urllib.request.urlopen(req, timeout=600) as resp:
        data = json.loads(resp.read().decode())
        return data.get('result', data)

def gcode(base, script):
    return api(base, 'POST', '/printer/gcode/script', {'script': script})

def query(base, objs):
    res = api(base, 'GET', '/printer/objects/query', {o: '' for o in objs})
    return res['status']

def upload(base, name, text):
    boundary = uuid.uuid4().hex
    body = ('--%s\r\nContent-Disposition: form-data; name="file";'
            ' filename="%s"\r\nContent-Type: text/plain\r\n\r\n%s\r\n--%s--'
            '\r\n' % (boundary, name, text, boundary)).encode()
    api(base, 'POST', '/server/files/upload', body=body, headers={
        'Content-Type': 'multipart/form-data; boundary=%s' % boundary})

def make_job(seconds, feed=3000., rapid=9000.):
    # Rows of small holes (short segments) and rectangles, like nesting
    lines = ['G90', 'G21', 'G0 Z20 F600']
    t = 0.
    x0, y0 = 100., 100.
    while t < seconds:
        for row in range(4):
            for col in range(8):
                cx, cy = x0 + col * 60., y0 + row * 60.
                lines.append('G0 X%.3f Y%.3f F%d' % (cx + 10., cy, rapid))
                # 10 mm radius hole as 36 short segments
                for i in range(1, 37):
                    a = 2. * math.pi * i / 36.
                    lines.append('G1 X%.3f Y%.3f F%d' % (
                        cx + 10. * math.cos(a), cy + 10. * math.sin(a), feed))
                t += 2. * math.pi * 10. / (feed / 60.) + 0.3
            lines.append('G0 X%.3f Y%.3f F%d' % (x0, y0 + row * 60. + 25.,
                                                   rapid))
            lines.append('G1 X%.3f F%d' % (x0 + 450., feed))
            lines.append('G2 X%.3f Y%.3f I0 J10' % (x0 + 450.,
                                                    y0 + row * 60. + 45.))
            lines.append('G1 X%.3f' % (x0,))
            t += 900. / (feed / 60.)
    lines.append('G0 X0 Y0 F%d' % (rapid,))
    return '\n'.join(lines) + '\n'

def run_one(base, horizon, seconds):
    gcode(base, 'CNC_HORIZON HORIZON=%.3f' % (horizon,))
    gcode(base, 'CNC_HORIZON RESET=1')
    name = 'cnc_soak_%03d.gcode' % (int(horizon * 1000),)
    upload(base, name, make_job(seconds))
    start = time.time()
    api(base, 'POST', '/printer/print/start', {'filename': name})
    leads = []
    state = ''
    while True:
        time.sleep(0.5)
        try:
            st = query(base, ['cnc_toolhead', 'print_stats', 'webhooks'])
        except Exception as e:
            state = 'api error: %s' % (e,)
            break
        if st['webhooks']['state'] != 'ready':
            state = 'SHUTDOWN: ' + st['webhooks']['state_message'][:100]
            break
        cnc = st['cnc_toolhead']
        if cnc['lead_now'] > 0.:
            leads.append(cnc['lead_now'])
        ps = st['print_stats']['state']
        if ps in ('complete', 'error', 'cancelled'):
            state = ps
            break
    dur = time.time() - start
    cnc = st.get('cnc_toolhead', {}) if isinstance(st, dict) else {}
    leads.sort()
    p95 = leads[int(len(leads) * .95)] if leads else 0.
    return {'horizon': horizon, 'result': state, 'seconds': round(dur, 1),
            'lead_max': cnc.get('lead_max'), 'lead_p95': round(p95, 3),
            'lead_p50': round(leads[len(leads) // 2], 3) if leads else 0.,
            'stalls': cnc.get('stalls')}

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--url', default='http://localhost:7125')
    ap.add_argument('--horizons', default='1.0,0.3,0.2')
    ap.add_argument('--seconds', type=float, default=120.,
                    help='approximate job length per horizon')
    args = ap.parse_args()
    st = query(args.url, ['machine', 'webhooks'])
    if not st.get('machine', {}).get('cnc_mode'):
        sys.exit('machine is not in CNC mode ([machine] type)')
    gcode(args.url, 'G28')
    # Long Z move before the job, so it does not distort the lead statistics
    gcode(args.url, 'G0 Z20 F600\nM400')
    results = []
    for h in [float(v) for v in args.horizons.split(',')]:
        r = run_one(args.url, h, args.seconds)
        print(json.dumps(r))
        sys.stdout.flush()
        results.append(r)
        if not r['result'] == 'complete':
            break
    ok = all(r['result'] == 'complete' for r in results)
    sys.exit(0 if ok else 1)

if __name__ == '__main__':
    main()
