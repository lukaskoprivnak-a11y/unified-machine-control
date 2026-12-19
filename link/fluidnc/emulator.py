#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# FluidNC emulator for tests without a board
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Emulates the parts of FluidNC that the Unimo bridge uses, from the
# public grbl 1.1 / FluidNC interface descriptions (no FluidNC code):
#   - telnet (TCP) channel: G-code lines with ok / error:N, realtime bytes
#     (? ! ~ Ctrl-X, jog cancel, feed / rapid / spindle overrides), status
#     reports, $H $X $J= $# $G $I $SS $CD $Config/Filename,
#     $LocalFS/List|Show|Run, $SD/List|Show|Run
#   - HTTP: /command?plain=, file list / upload / delete for the SD card
#     (/upload) and the flash file system (/files)
#   - motion: straight moves and arcs at the programmed feed, rapids,
#     soft limits, homing, G38.2..5 against a simulated sheet surface
# Standard library only. NOT a machine: nothing here drives hardware.
#
#   python3 link/fluidnc/emulator.py [--telnet 2323] [--http 8088]
import argparse, http.server, json, math, os, re, socket, socketserver
import sys, threading, time, urllib.parse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import grbl  # noqa: E402

VERSION = 'v3.9.9-emu'
TICK = 0.02
QUEUE_MAX = 16

DEFAULT_CONFIG = """\
# FluidNC emulator - plasma table 1500 x 3000 (Unimo tests)
name: Unimo emulator plasma
board: Doberman (emulated)
start:
  must_home: true
axes:
  x:
    steps_per_mm: 80
    max_rate_mm_per_min: 12000
    acceleration_mm_per_sec2: 800
    max_travel_mm: 1500
    soft_limits: true
    homing:
      cycle: 2
      positive_direction: false
      mpos_mm: 0
  y:
    steps_per_mm: 80
    max_rate_mm_per_min: 12000
    acceleration_mm_per_sec2: 800
    max_travel_mm: 3000
    soft_limits: true
    homing:
      cycle: 2
      positive_direction: false
      mpos_mm: 0
  z:
    steps_per_mm: 400
    max_rate_mm_per_min: 3000
    acceleration_mm_per_sec2: 400
    max_travel_mm: 100
    soft_limits: true
    homing:
      cycle: 1
      positive_direction: true
      mpos_mm: 0
probe:
  pin: gpio.36:low
spindle:
  # torch on M3, off M5
  relay:
    output_pin: gpio.26
"""

def axis_config(yaml_text):
    """Tiny reader of axes/<x|y|z>/{max_travel_mm, max_rate_mm_per_min,
    soft_limits, homing/positive_direction, homing/mpos_mm} and
    start/must_home. Not a YAML parser: indentation based, enough for
    FluidNC configs."""
    out = {'must_home': False, 'axes': {}}
    path = []
    for raw in yaml_text.splitlines():
        line = raw.split('#', 1)[0].rstrip()
        if not line.strip():
            continue
        indent = len(line) - len(line.lstrip())
        key, _, val = line.strip().partition(':')
        val = val.strip()
        level = indent // 2
        path = path[:level] + [key]
        if path == ['start', 'must_home']:
            out['must_home'] = val.lower() == 'true'
        if len(path) >= 3 and path[0] == 'axes' and path[1] in 'xyzabc':
            ax = out['axes'].setdefault(path[1], {
                'max_travel_mm': 1000., 'max_rate_mm_per_min': 1000.,
                'soft_limits': False, 'positive_direction': True,
                'mpos_mm': 0., 'homing_cycle': 0, 'motors': 0,
                'limit_pins': 0})
            name = path[-1]
            if len(path) == 3 and re.match(r'motor\d$', name):
                ax['motors'] += 1
            if len(path) == 4 and path[2].startswith('motor') \
                    and name.startswith('limit_') and name.endswith('_pin') \
                    and val and val.upper() != 'NO_PIN':
                ax['limit_pins'] += 1
            if path[2:] == ['homing', 'cycle']:
                try:
                    ax['homing_cycle'] = int(float(val))
                except ValueError:
                    pass
            try:
                if name in ('max_travel_mm', 'max_rate_mm_per_min',
                            'mpos_mm'):
                    ax[name] = float(val)
                elif name in ('soft_limits', 'positive_direction'):
                    ax[name] = val.lower() == 'true'
            except ValueError:
                pass
    for ax in out['axes'].values():
        if ax['positive_direction']:
            ax['min'] = ax['mpos_mm'] - ax['max_travel_mm']
            ax['max'] = ax['mpos_mm']
        else:
            ax['min'] = ax['mpos_mm']
            ax['max'] = ax['mpos_mm'] + ax['max_travel_mm']
    return out

def fmt(vals):
    return ','.join('%.3f' % v for v in vals)


class Job:
    def __init__(self, name, lines):
        self.name = name
        self.lines = lines
        self.index = 0
        self.size = max(1, sum(len(x) + 1 for x in lines))
        self.done_bytes = 0

    def percent(self):
        return 100. * self.done_bytes / self.size


class Machine:
    """State of the emulated controller. All access under self.lock."""

    def __init__(self, sheet_z=-60., config=DEFAULT_CONFIG):
        self.lock = threading.RLock()
        self.localfs = {'config.yaml': config.encode()}
        self.sd = {}
        self.sheet_z = sheet_z          # simulated plate surface (MPos Z)
        self.clients = []               # output callbacks
        self.sockets = []               # telnet sockets (dropped on $Bye)
        self.restarts = 0
        self.mute = False               # tests: ignore everything (no RST)
        self.boot()

    # ------------------------------------------------------------ setup
    def boot(self):
        with self.lock:
            self.cfg = axis_config(self.localfs['config.yaml'].decode())
            self.naxes = 3
            self.pos = [0.] * self.naxes
            self.wcs = {g: [0.] * self.naxes for g in
                        ('G54', 'G55', 'G56', 'G57', 'G58', 'G59')}
            self.g92 = [0.] * self.naxes
            self.tlo = 0.
            self.prb = ([0.] * self.naxes, False)
            self.homed = False
            self.reset_state(alarm=14 if self.cfg['must_home'] else 0)

    def restart(self):
        with self.lock:
            self.restarts += 1
            self.boot()
            socks = list(self.sockets)
        for s in socks:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def reset_state(self, alarm=0):
        self.active = 'G54'
        self.absolute = True
        self.inches = False
        self.motion_mode = 'G0'
        self.feed = 0.
        self.queue = []
        self.seg = None
        self.hold = False
        self.held = False
        self.jogging = False
        self.homing_until = None
        self.alarm = alarm
        self.spindle = 'M5'
        self.speed = 0.
        self.coolant = 'M9'
        self.feed_ov = 100
        self.rapid_ov = 100
        self.spindle_ov = 100
        self.job = None
        self.velocity = 0.
        self.dwell_until = 0.
        self.probe_wait = None
        self.tool = 0

    # ------------------------------------------------------------ output
    def emit(self, line, only=None):
        for cb in list(self.clients):
            if only is None or cb is only:
                try:
                    cb(line)
                except Exception:
                    pass

    def greeting(self):
        return "Grbl 3.9 [FluidNC %s (emulator) '$' for help]" % VERSION

    # ------------------------------------------------------------ state
    def state_name(self):
        if self.alarm:
            return 'Alarm'
        if self.homing_until is not None:
            return 'Home'
        if self.hold:
            return 'Hold:0' if self.held else 'Hold:1'
        if self.jogging and (self.seg or self.queue):
            return 'Jog'
        if self.seg or self.queue or self.job or self.probe_wait \
                or time.monotonic() < self.dwell_until:
            return 'Run'
        return 'Idle'

    def wco(self):
        off = self.wcs[self.active]
        return [off[i] + self.g92[i] + (self.tlo if i == 2 else 0.)
                for i in range(self.naxes)]

    def status(self):
        with self.lock:
            st = self.state_name()
            pins = ''
            if self.probe_contact():
                pins += 'P'
            out = '<%s|MPos:%s|FS:%d,%d|WCO:%s|Ov:%d,%d,%d' % (
                st, fmt(self.pos), round(self.velocity * 60.),
                self.speed if self.spindle != 'M5' else 0, fmt(self.wco()),
                self.feed_ov, self.rapid_ov, self.spindle_ov)
            if pins:
                out += '|Pn:' + pins
            acc = ''
            if self.spindle == 'M3':
                acc += 'S'
            elif self.spindle == 'M4':
                acc += 'C'
            if self.coolant == 'M8':
                acc += 'F'
            elif self.coolant == 'M7':
                acc += 'M'
            if acc:
                out += '|A:' + acc
            if self.job:
                out += '|SD:%.2f,%s' % (self.job.percent(), self.job.name)
            return out + '>'

    def probe_contact(self):
        return self.pos[2] <= self.sheet_z + 1e-6

    def axis_limits(self, i):
        ax = self.cfg['axes'].get('xyz'[i])
        if not ax or not ax['soft_limits']:
            return None
        return ax['min'], ax['max']

    def max_rate(self, i):
        ax = self.cfg['axes'].get('xyz'[i])
        return (ax['max_rate_mm_per_min'] if ax else 1000.) / 60.

    # ------------------------------------------------------------ realtime
    def realtime(self, byte):
        with self.lock:
            if byte == 0x18:
                moving = bool(self.seg or self.queue) and not self.held
                had_job = self.job is not None
                alarm = 3 if moving else self.alarm
                if moving:
                    self.homed = False
                self.reset_state(alarm=alarm)
                if had_job:
                    self.emit('[MSG:INFO: SD job aborted]')
                self.emit(self.greeting())
                if alarm == 3:
                    self.emit('ALARM:3')
                elif alarm:
                    self.emit("[MSG:'$H'|'$X' to unlock]")
            elif byte == ord('!'):
                if self.seg or self.queue or self.job:
                    self.hold = True
            elif byte == ord('~'):
                if self.hold:
                    self.hold = False
                    self.held = False
            elif byte == 0x85:
                if self.jogging:
                    self.queue = []
                    self.seg = None
                    self.jogging = False
                    self.velocity = 0.
            elif byte == 0x90:
                self.feed_ov = 100
            elif byte in (0x91, 0x92, 0x93, 0x94):
                step = {0x91: 10, 0x92: -10, 0x93: 1, 0x94: -1}[byte]
                self.feed_ov = max(grbl.FEED_MIN,
                                   min(grbl.FEED_MAX, self.feed_ov + step))
            elif byte in (0x95, 0x96, 0x97):
                self.rapid_ov = {0x95: 100, 0x96: 50, 0x97: 25}[byte]
            elif byte == 0x99:
                self.spindle_ov = 100
            elif byte in (0x9a, 0x9b, 0x9c, 0x9d):
                step = {0x9a: 10, 0x9b: -10, 0x9c: 1, 0x9d: -1}[byte]
                self.spindle_ov = max(10, min(200, self.spindle_ov + step))

    # ------------------------------------------------------------ lines
    def can_accept(self):
        with self.lock:
            return len(self.queue) < QUEUE_MAX

    def execute(self, line, out):
        """Runs one line from a channel. out(line) receives the answer
        lines; returns when the line is planned (grbl answers ok then)."""
        line = line.strip()
        if not line:
            out('ok')
            return
        if line.startswith('$'):
            self.dollar(line, out)
            return
        with self.lock:
            if self.job is not None:
                out('error:8')
                return
            if self.alarm:
                out('error:9')
                return
        # Wait for room in the planner (flow control like grbl)
        while not self.can_accept():
            time.sleep(TICK)
        with self.lock:
            err = self.gcode(line)
        # Probing and work offsets are synchronous in grbl: the answer
        # comes when the probe move is over
        if err is None and re.search(r'G38\.[2-5]', line.upper()):
            self.wait_idle(120.)
        out('ok' if err is None else 'error:%d' % err)

    def wait_idle(self, timeout=600.):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            with self.lock:
                if self.state_name() in ('Idle', 'Alarm'):
                    return
            time.sleep(TICK)

    def dollar(self, line, out):
        cmd, _, arg = line[1:].partition('=')
        up = cmd.upper()
        with self.lock:
            if up in ('', 'HELP'):
                out('[HLP:$$ $# $G $I $H $X $J= $SS $CD $Config/Filename '
                    '$LocalFS/List $SD/List $SD/Run= $LocalFS/Run=]')
            elif up == 'I' or up == 'BUILD/INFO':
                out('[VER:3.9 FluidNC %s (emulator):]' % VERSION)
                out('[OPT:PHS]')
                out('[MSG: Machine: %s]' % self.cfg_name())
            elif up == 'SS' or up == 'STARTUP/SHOW':
                out('[MSG:INFO: FluidNC %s https://github.com/bdring/FluidNC]'
                    % VERSION)
                out('[MSG:INFO: Configuration file:config.yaml]')
                out('[MSG:INFO: Machine %s]' % self.cfg_name())
            elif up in ('CONFIG/FILENAME',):
                out('$Config/Filename=config.yaml')
            elif up in ('CD', 'CONFIG/DUMP') and not arg:
                for ln in self.localfs['config.yaml'].decode().splitlines():
                    out(ln)
            elif up == 'G':
                out('[GC:%s %s G17 %s %s G94 %s %s T%d F%g S%g]' % (
                    self.motion_mode, self.active,
                    'G20' if self.inches else 'G21',
                    'G90' if self.absolute else 'G91', self.spindle,
                    self.coolant, self.tool, self.feed, self.speed))
            elif up == '#':
                for g in ('G54', 'G55', 'G56', 'G57', 'G58', 'G59'):
                    out('[%s:%s]' % (g, fmt(self.wcs[g])))
                out('[G28:%s]' % fmt([0.] * self.naxes))
                out('[G30:%s]' % fmt([0.] * self.naxes))
                out('[G92:%s]' % fmt(self.g92))
                out('[TLO:%.3f]' % self.tlo)
                out('[PRB:%s:%d]' % (fmt(self.prb[0]), self.prb[1]))
            elif up == 'BYE':
                # Restart of the board: config.yaml is read again, every
                # telnet client is dropped (no answer, like the board)
                self.restart()
                return
            elif up == 'X':
                if self.alarm:
                    self.alarm = 0
                    out('[MSG:Caution: Unlocked]')
            elif up in ('LOCALFS/LIST', 'SD/LIST'):
                fs = self.localfs if up.startswith('LOCALFS') else self.sd
                root = '/localfs' if up.startswith('LOCALFS') else '/sd'
                for name in sorted(fs):
                    out('[FILE: %s/%s|SIZE:%d]' % (root, name, len(fs[name])))
            elif up in ('LOCALFS/SHOW', 'SD/SHOW'):
                fs = self.localfs if up.startswith('LOCALFS') else self.sd
                name = arg.strip().lstrip('/')
                for p in ('localfs/', 'sd/'):
                    if name.startswith(p):
                        name = name[len(p):]
                if name not in fs:
                    out('error:62')
                    return
                for ln in fs[name].decode(errors='replace').splitlines():
                    out(ln)
            elif up in ('LOCALFS/RUN', 'SD/RUN'):
                fs = self.localfs if up.startswith('LOCALFS') else self.sd
                name = arg.strip().lstrip('/')
                for p in ('localfs/', 'sd/'):
                    if name.startswith(p):
                        name = name[len(p):]
                if name not in fs:
                    out('error:62')
                    return
                if self.alarm:
                    out('error:9')
                    return
                if self.job or self.seg or self.queue:
                    out('error:8')
                    return
                root = '/localfs/' if up.startswith('LOCALFS') else '/sd/'
                self.job = Job(root + name, fs[name].decode(
                    errors='replace').splitlines())
            elif up == 'H':
                if self.job or self.seg or self.queue:
                    out('error:8')
                    return
                self.alarm = 0
                self.homing_until = time.monotonic() + 1.0
            elif up == 'J':
                err = self.jog(arg)
                if err:
                    out('error:%d' % err)
                    return
            else:
                out('error:3')
                return
        if up == 'H':
            # grbl answers $H when the homing cycle is over
            self.wait_idle(30.)
        out('ok')

    def cfg_name(self):
        m = re.search(r'^name:\s*(.*)$',
                      self.localfs['config.yaml'].decode(), re.M)
        return m.group(1).strip() if m else 'emulator'

    # ------------------------------------------------------------ G-code
    def to_mm(self, v):
        return v * 25.4 if self.inches else v

    def target_from(self, ws, absolute, machine=False):
        tgt = list(self.pos)
        wco = [0.] * self.naxes if machine else self.wco()
        for letter, val in ws:
            if letter in 'XYZ':
                i = 'XYZ'.index(letter)
                v = self.to_mm(val)
                tgt[i] = v + wco[i] if absolute else tgt[i] + v
        return tgt

    def planned_end(self):
        if self.queue:
            return list(self.queue[-1]['to'])
        if self.seg:
            return list(self.seg['to'])
        return list(self.pos)

    def check_limits(self, tgt):
        for i in range(self.naxes):
            lim = self.axis_limits(i)
            if lim and not (lim[0] - 1e-6 <= tgt[i] <= lim[1] + 1e-6):
                return False
        return True

    def jog(self, arg):
        if self.alarm or self.job:
            return 9 if self.alarm else 8
        ws = grbl.words(arg)
        absolute = self.absolute
        feed = None
        machine = False
        for letter, val in ws:
            if letter == 'G':
                if val == 91:
                    absolute = False
                elif val == 90:
                    absolute = True
                elif val == 53:
                    machine = True
                elif val == 20:
                    self.inches = True
                elif val == 21:
                    self.inches = False
            elif letter == 'F':
                feed = self.to_mm(val)
        if not feed:
            return 16
        start = self.planned_end()
        save = self.pos
        self.pos = start
        tgt = self.target_from(ws, absolute, machine)
        self.pos = save
        if not self.check_limits(tgt):
            return 15
        self.jogging = True
        self.queue.append({'from': start, 'to': tgt, 'feed': feed / 60.,
                           'rapid': False, 'kind': 'jog'})
        return None

    def gcode(self, line):
        ws = grbl.words(line)
        if not ws:
            return None if not grbl.strip_comment(line) else 1
        gs = [v for k, v in ws if k == 'G']
        ms = [v for k, v in ws if k == 'M']
        vals = {k: v for k, v in ws if k not in 'GM'}
        absolute = self.absolute
        machine = 53 in gs
        if 'F' in vals:
            self.feed = self.to_mm(vals['F'])
        if 'S' in vals:
            self.speed = vals['S']
        if 'T' in vals:
            self.tool = int(vals['T'])
        motion = None
        for g in gs:
            if g in (20, 21):
                self.inches = g == 20
            elif g in (90, 91):
                self.absolute = absolute = g == 90
            elif g in (54, 55, 56, 57, 58, 59):
                self.active = 'G%d' % g
            elif g in (0, 1, 2, 3):
                self.motion_mode = 'G%d' % g
                motion = int(g)
            elif g in (38.2, 38.3, 38.4, 38.5):
                motion = g
            elif g == 4:
                self.dwell_until = max(self.dwell_until, time.monotonic()) \
                    + vals.get('P', 0.)
            elif g == 10:
                err = self.g10(vals)
                if err:
                    return err
            elif g == 92:
                for i, a in enumerate('XYZ'):
                    if a in vals:
                        self.g92[i] = self.pos[i] - self.wcs[self.active][i] \
                            - self.to_mm(vals[a])
            elif g in (17, 40, 49, 53, 80, 94, 43.1):
                if g == 43.1 and 'Z' in vals:
                    self.tlo = self.to_mm(vals['Z'])
                if g == 49:
                    self.tlo = 0.
            elif g == 28:
                return 20
            else:
                return 20
        for m in ms:
            if m in (3, 4, 5):
                self.spindle = 'M%d' % int(m)
            elif m in (7, 8, 9):
                self.coolant = 'M%d' % int(m)
            elif m in (0, 1, 2, 30, 6, 62, 63, 64, 65, 66, 67, 68):
                pass
            else:
                return 20
        has_axis = any(a in vals for a in 'XYZ')
        if motion is None and has_axis and 10 not in gs and 92 not in gs:
            motion = int(self.motion_mode[1:])
        if motion is None or not has_axis:
            return None
        start = self.planned_end()
        save = self.pos
        self.pos = start
        tgt = self.target_from([(k, v) for k, v in ws if k in 'XYZ'],
                               absolute, machine)
        self.pos = save
        if not self.check_limits(tgt):
            self.alarm = 2
            self.queue = []
            self.seg = None
            self.emit('ALARM:2')
            return None
        if motion in (1, 2, 3) or isinstance(motion, float):
            if not self.feed:
                return 22
        if isinstance(motion, float):
            self.queue.append({'from': start, 'to': tgt,
                               'feed': self.feed / 60., 'rapid': False,
                               'kind': 'probe', 'code': motion})
            return None
        if motion in (2, 3):
            self.add_arc(start, tgt, vals, motion == 2)
            return None
        self.queue.append({'from': start, 'to': tgt,
                           'feed': self.feed / 60., 'rapid': motion == 0,
                           'kind': 'move'})
        return None

    def g10(self, vals):
        p = int(vals.get('P', 0))
        name = self.active if p == 0 else 'G%d' % (53 + p)
        if name not in self.wcs:
            return 33
        mode = int(vals.get('L', 0))
        for i, a in enumerate('XYZ'):
            if a not in vals:
                continue
            v = self.to_mm(vals[a])
            if mode == 2:
                self.wcs[name][i] = v
            elif mode == 20:
                cur = self.planned_end()[i]
                self.wcs[name][i] = cur - v - self.g92[i] \
                    - (self.tlo if i == 2 else 0.)
            else:
                return 20
        return None

    def add_arc(self, start, tgt, vals, cw):
        cx = start[0] + self.to_mm(vals.get('I', 0.))
        cy = start[1] + self.to_mm(vals.get('J', 0.))
        if 'R' in vals:
            # Center from the radius (shorter arc for R > 0)
            r = self.to_mm(vals['R'])
            dx, dy = tgt[0] - start[0], tgt[1] - start[1]
            d = math.hypot(dx, dy)
            if d == 0. or abs(r) < d / 2.:
                self.queue.append({'from': start, 'to': tgt,
                                   'feed': self.feed / 60., 'rapid': False,
                                   'kind': 'move'})
                return
            h = math.sqrt(r * r - d * d / 4.)
            if (r > 0) == cw:
                h = -h
            cx = start[0] + dx / 2. - h * dy / d
            cy = start[1] + dy / 2. + h * dx / d
        r = math.hypot(start[0] - cx, start[1] - cy)
        a0 = math.atan2(start[1] - cy, start[0] - cx)
        a1 = math.atan2(tgt[1] - cy, tgt[0] - cx)
        sweep = a1 - a0
        if cw and sweep >= 0:
            sweep -= 2 * math.pi
        elif not cw and sweep <= 0:
            sweep += 2 * math.pi
        n = max(2, int(abs(sweep) * r / 2.))
        prev = start
        for k in range(1, n + 1):
            a = a0 + sweep * k / n
            z = start[2] + (tgt[2] - start[2]) * k / n
            p = [cx + r * math.cos(a), cy + r * math.sin(a), z]
            if k == n:
                p = list(tgt)
            self.queue.append({'from': prev, 'to': p,
                               'feed': self.feed / 60., 'rapid': False,
                               'kind': 'move'})
            prev = p

    # ------------------------------------------------------------ motion
    def rapid_speed(self, seg):
        d = [seg['to'][i] - seg['from'][i] for i in range(self.naxes)]
        length = math.sqrt(sum(v * v for v in d)) or 1.
        # Limited by the slowest axis that moves
        speed = min(self.max_rate(i) * length / abs(d[i])
                    for i in range(self.naxes) if abs(d[i]) > 1e-9) \
            if any(abs(v) > 1e-9 for v in d) else 1.
        return speed * self.rapid_ov / 100.

    def tick(self, dt):
        with self.lock:
            now = time.monotonic()
            if self.homing_until is not None:
                if now >= self.homing_until:
                    for i, a in enumerate('xyz'):
                        ax = self.cfg['axes'].get(a)
                        self.pos[i] = ax['mpos_mm'] if ax else 0.
                    self.homing_until = None
                    self.homed = True
                return
            if self.hold:
                if self.seg or self.queue or self.job:
                    self.velocity = 0.
                    self.held = True
                return
            if self.job and len(self.queue) < 4 \
                    and now >= self.dwell_until:
                self.feed_job()
            if self.seg is None:
                if now < self.dwell_until:
                    self.velocity = 0.
                    return
                if not self.queue:
                    self.velocity = 0.
                    if self.jogging:
                        self.jogging = False
                    return
                self.seg = self.queue.pop(0)
                self.seg['done'] = 0.
            seg = self.seg
            d = [seg['to'][i] - seg['from'][i] for i in range(self.naxes)]
            length = math.sqrt(sum(v * v for v in d))
            if seg['rapid']:
                speed = self.rapid_speed(seg)
            else:
                speed = seg['feed'] * (1. if seg['kind'] == 'jog'
                                       else self.feed_ov / 100.)
            self.velocity = speed
            seg['done'] += speed * dt
            frac = 1. if length <= 1e-9 else min(1., seg['done'] / length)
            new = [seg['from'][i] + d[i] * frac for i in range(self.naxes)]
            if seg['kind'] == 'probe':
                toward = seg['code'] in (38.2, 38.3)
                contact = new[2] <= self.sheet_z + 1e-6
                if (contact if toward else not contact):
                    if toward:
                        new[2] = max(new[2], self.sheet_z)
                    self.pos = new
                    self.prb = (list(new), True)
                    self.emit('[PRB:%s:1]' % fmt(new))
                    self.seg = None
                    self.queue = []
                    self.velocity = 0.
                    return
            self.pos = new
            if frac >= 1.:
                if seg['kind'] == 'probe':
                    self.prb = (list(new), False)
                    self.emit('[PRB:%s:0]' % fmt(new))
                    if seg['code'] in (38.2, 38.4):
                        self.alarm = 5
                        self.queue = []
                        self.job = None
                        self.emit('ALARM:5')
                self.seg = None

    def feed_job(self):
        job = self.job
        while job.index < len(job.lines) and len(self.queue) < 4:
            line = job.lines[job.index]
            job.index += 1
            job.done_bytes += len(line) + 1
            text = grbl.strip_comment(line)
            if not text:
                continue
            if text.startswith('$'):
                continue
            err = self.gcode(text)
            if err is not None:
                self.emit('[MSG:ERR: %s line %d]' % (grbl.error_text(err),
                                                     job.index))
                self.emit('error:%d' % err)
                self.job = None
                return
            if self.alarm:
                self.job = None
                return
            ms = [v for k, v in grbl.words(text) if k == 'M']
            if 2 in ms or 30 in ms:
                job.index = len(job.lines)
            if time.monotonic() < self.dwell_until:
                break
        if job.index >= len(job.lines) and not self.queue:
            if self.seg is None:
                self.emit('[MSG:INFO: %s file job succeeded]' % job.name)
                self.job = None

    def run(self, stop):
        last = time.monotonic()
        while not stop.is_set():
            time.sleep(TICK)
            now = time.monotonic()
            self.tick(now - last)
            last = now


# ---------------------------------------------------------------- telnet
class TelnetHandler(socketserver.BaseRequestHandler):
    def handle(self):
        m = self.server.machine
        sock = self.request
        wlock = threading.Lock()

        def send(line):
            with wlock:
                try:
                    sock.sendall((line + '\r\n').encode())
                except OSError:
                    pass
        with m.lock:
            m.clients.append(send)
            m.sockets.append(sock)
        send(m.greeting())
        lines = []
        worker = threading.Thread(target=self.worker, args=(lines, send),
                                  daemon=True)
        self.alive = True
        self.cv = threading.Condition()
        worker.start()
        buf = b''
        try:
            while True:
                data = sock.recv(4096)
                if not data:
                    break
                if m.mute:
                    continue    # a dead WiFi: the board hears nothing
                for b in data:
                    if b == ord('?'):
                        send(m.status())
                    elif b in grbl.REALTIME:
                        m.realtime(b)
                    elif b in (10, 13):
                        if buf:
                            with self.cv:
                                lines.append(buf.decode(errors='replace'))
                                self.cv.notify()
                        buf = b''
                    else:
                        buf += bytes([b])
        except OSError:
            pass
        finally:
            self.alive = False
            with self.cv:
                self.cv.notify()
            with m.lock:
                if send in m.clients:
                    m.clients.remove(send)
                if sock in m.sockets:
                    m.sockets.remove(sock)

    def worker(self, lines, send):
        m = self.server.machine
        while True:
            with self.cv:
                while not lines and self.alive:
                    self.cv.wait(0.5)
                if not self.alive:
                    return
                line = lines.pop(0)
            m.execute(line, send)


class ThreadingTCP(socketserver.ThreadingMixIn, socketserver.TCPServer):
    daemon_threads = True
    allow_reuse_address = True


# ---------------------------------------------------------------- HTTP
def parse_multipart(body, ctype):
    m = re.search(r'boundary="?([^";]+)"?', ctype)
    if not m:
        return []
    boundary = b'--' + m.group(1).encode()
    out = []
    for part in body.split(boundary)[1:]:
        if part.startswith(b'--'):
            break
        head, _, data = part.partition(b'\r\n\r\n')
        if data.endswith(b'\r\n'):
            data = data[:-2]
        hd = head.decode(errors='replace')
        name = re.search(r'name="([^"]*)"', hd)
        fname = re.search(r'filename="([^"]*)"', hd)
        out.append((name.group(1) if name else '',
                    fname.group(1) if fname else None, data))
    return out


class HttpHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, body, ctype='application/json'):
        data = body if isinstance(body, bytes) else body.encode()
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def fs_for(self, path):
        m = self.server.machine
        if path.startswith('/upload'):
            return m.sd, 'sd'
        return m.localfs, 'localfs'

    def listing(self, fs, kind):
        files = [{'name': n, 'shortname': n, 'size': str(len(fs[n])),
                  'datetime': ''} for n in sorted(fs)]
        used = sum(len(v) for v in fs.values())
        total = 1 << 20 if kind == 'localfs' else 1 << 30
        return json.dumps({'files': files, 'path': '/', 'status': 'Ok',
                           'total': str(total), 'used': str(used),
                           'occupation': str(int(100 * used / total))})

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        q = dict(urllib.parse.parse_qsl(url.query))
        m = self.server.machine
        if url.path == '/command':
            cmd = q.get('plain', q.get('commandText', ''))
            lines = []
            if cmd.upper() == '[ESP800]':
                lines.append('FW version: FluidNC %s # FW target:grbl-'
                             'embedded # FW HW:Direct SD # primary sd:/sd '
                             '# hostname:emulator # axis:%d'
                             % (VERSION, m.naxes))
            elif len(cmd) == 1 and ord(cmd) in grbl.REALTIME:
                if cmd == '?':
                    lines.append(m.status())
                else:
                    m.realtime(ord(cmd))
            else:
                m.execute(cmd, lines.append)
            self.reply(200, '\n'.join(lines) + '\n', 'text/plain')
            return
        if url.path in ('/upload', '/files'):
            fs, kind = self.fs_for(url.path)
            with m.lock:
                if q.get('action') == 'delete':
                    fs.pop(q.get('filename', '').lstrip('/'), None)
                self.reply(200, self.listing(fs, kind))
            return
        for prefix, attr in (('/sd/', 'sd'), ('/localfs/', 'localfs')):
            if url.path.startswith(prefix):
                name = urllib.parse.unquote(url.path[len(prefix):])
                fs = getattr(m, attr)
                with m.lock:
                    data = fs.get(name)
                if data is None:
                    self.reply(404, '{"status":"not found"}')
                else:
                    self.reply(200, data, 'application/octet-stream')
                return
        self.reply(404, '{"status":"not found"}')

    def do_POST(self):
        url = urllib.parse.urlparse(self.path)
        m = self.server.machine
        if url.path not in ('/upload', '/files'):
            self.reply(404, '{"status":"not found"}')
            return
        n = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(n)
        parts = parse_multipart(body, self.headers.get('Content-Type', ''))
        fs, kind = self.fs_for(url.path)
        with m.lock:
            for name, fname, data in parts:
                if fname is None:
                    continue
                fs[fname.split('/')[-1]] = data
            self.reply(200, self.listing(fs, kind))


class ThreadingHTTP(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class Emulator:
    """Machine + telnet + HTTP servers in background threads."""

    def __init__(self, telnet_port=0, http_port=0, host='127.0.0.1',
                 sheet_z=-60.):
        self.machine = Machine(sheet_z=sheet_z)
        self.stop_ev = threading.Event()
        self.telnet = ThreadingTCP((host, telnet_port), TelnetHandler)
        self.telnet.machine = self.machine
        self.http = ThreadingHTTP((host, http_port), HttpHandler)
        self.http.machine = self.machine
        self.telnet_port = self.telnet.server_address[1]
        self.http_port = self.http.server_address[1]
        self.threads = [
            threading.Thread(target=self.machine.run, args=(self.stop_ev,),
                             daemon=True),
            threading.Thread(target=self.telnet.serve_forever, daemon=True),
            threading.Thread(target=self.http.serve_forever, daemon=True)]

    def start(self):
        for t in self.threads:
            t.start()
        return self

    def stop(self):
        self.stop_ev.set()
        self.telnet.shutdown()
        self.http.shutdown()
        self.telnet.server_close()
        self.http.server_close()


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--host', default='127.0.0.1')
    ap.add_argument('--telnet', type=int, default=2323)
    ap.add_argument('--http', type=int, default=8088)
    ap.add_argument('--sheet-z', type=float, default=-60.)
    a = ap.parse_args()
    emu = Emulator(a.telnet, a.http, a.host, a.sheet_z).start()
    print('FluidNC emulator: telnet %s:%d, http %s:%d' % (
        a.host, emu.telnet_port, a.host, emu.http_port), flush=True)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        emu.stop()


if __name__ == '__main__':
    main()
