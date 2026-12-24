#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Unimo FluidNC bridge: the API server (Unimo Link / Moonraker) talks to
# it as to the Unimo core, the bridge drives a FluidNC board
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Serves the unix socket protocol of the core (requests as JSON ending
# with 0x03: info, objects/list|query|subscribe, gcode/script, ...) and
# translates it to grbl / FluidNC: realtime bytes, line commands, the
# status report. Status objects have the names and fields of the core
# (toolhead, gcode_move, cnc_motion, cnc_coords, ...) so Unimo Studio
# works unchanged; machine.features lists what FluidNC cannot do.
#
# Programs run from the memory of the board ($SD/Run or $LocalFS/Run):
# a lost WiFi link or a restart of this bridge does not stop a cut.
#
#   python3 link/fluidnc/bridge.py -c ~/printer_data/config/fluidnc.cfg
# See docs/design/fluidnc-backend.md.
import argparse, asyncio, configparser, json, logging, os, re, socket
import sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import grbl  # noqa: E402
import program  # noqa: E402
from client import (FluidClient, GrblError, HttpFiles,  # noqa: E402
                    SerialLink, TelnetLink)
from emulator import axis_config  # noqa: E402

VERSION = 'fluidnc-bridge 0.1'
STATUS_INTERVAL = 0.25
JOG_KEEPALIVE_TIMEOUT = 0.5
LIST_TIMEOUT = 180.
WCS = ('G54', 'G55', 'G56', 'G57', 'G58', 'G59')

FEATURES = {
    'backend': 'fluidnc',
    'thc': False, 'arc_ok': False, 'sheet_map': False,
    'profile_split': False, 'tool_table': False, 'materials_apply': False,
    'spindle_ramp': False, 'multi_mcu': False,
    'rapid_levels': list(grbl.RAPID_LEVELS),
    'config_editor': 'fluidnc',
    'program_check': True, 'probe': True, 'jog_continuous': True,
}

# Commands of the Unimo core that have no FluidNC counterpart
UNSUPPORTED = ('SET_CNC_TOOL', 'SHEET_MAP', 'CNC_TOOL_', 'SIM_',
               'CNC_HORIZON', 'BED_MESH', 'SET_HEATER', 'TURN_OFF_HEATERS',
               'Z_TILT', 'SET_PRESSURE', 'SET_FAN', 'M106', 'M107', 'M221',
               'SAVE_CONFIG', 'SET_KINEMATIC', 'FORCE_MOVE', 'CNC_SPINDLE_')

# $ commands an operator may send from the console (read only or the
# ones the interface uses); every other $... = goes through FLUIDNC_RAW,
# which the API server allows to an administrator only
DOLLAR_OPEN = re.compile(
    r'^\$(\$|#|G|I|H|X|SS|CD|CMD|HELP|J=.*|Build/Info|Startup/Show|'
    r'Config/Dump|Config/Filename|LocalFS/List|SD/List|Alarms/List|'
    r'Errors/List|LocalFS/Show=.*|SD/Show=.*|SD/Run=.*|LocalFS/Run=.*)$',
    re.I)


def pierce_offsets(data):
    """Byte offsets of the lines that start the torch (M3/M4)."""
    out = []
    pos = 0
    for raw in data.split(b'\n'):
        line = grbl.strip_comment(raw.decode('utf-8', 'replace')).upper()
        if re.search(r'\bM0*[34](?!\d)', line):
            out.append(pos)
        pos += len(raw) + 1
    return out


class BridgeError(Exception):
    pass


class Bridge:
    def __init__(self, cfg, client_factory=None):
        self.cfg = cfg
        self.machine_type = cfg.get('machine_type', 'plasma')
        self.gcode_dir = os.path.expanduser(cfg.get('gcode_dir',
                                                    '~/printer_data/gcodes'))
        self.backup_dir = os.path.expanduser(cfg.get(
            'backup_dir', '~/printer_data/config/fluidnc_backups'))
        self.storage = cfg.get('program_storage', 'auto')
        self.touch_feed = float(cfg.get('touch_feed', 300))
        self.touch_distance = float(cfg.get('touch_distance', 80))
        self.touch_offset = float(cfg.get('touch_offset', 0))
        self.touch_retract = float(cfg.get('touch_retract', 5))
        self.files = HttpFiles(cfg.get('host', '127.0.0.1'),
                               int(cfg.get('http_port', 80)))
        if cfg.get('serial'):
            link = SerialLink(cfg['serial'], int(cfg.get('baud', 115200)))
        else:
            link = TelnetLink(cfg.get('host', '127.0.0.1'),
                              int(cfg.get('telnet_port', 23)))
        self.client = (client_factory or FluidClient)(
            link, self.on_status, self.on_line, self.on_link)
        # Board state
        self.link_ok = False
        self.link_msg = 'Connecting to FluidNC'
        self.st = {'state': 'Unknown', 'substate': None, 'mpos': [0., 0., 0.],
                   'wco': [0., 0., 0.], 'feed': 0., 'speed': 0.,
                   'ov': [100, 100, 100], 'pins': '', 'accessories': ''}
        self.last_alarm = 0
        self.homed = False
        self.limits = [None, None, None]
        self.axes_cfg = {}
        self.max_rate = 6000.
        self.wcs = {g: [0., 0., 0.] for g in WCS}
        self.active = 'G54'
        self.tlo = 0.
        self.modal_distance = 'G90'
        self.saved_states = {}
        self.probe_result = {}
        self.probe_count = 0
        self.last_check = {}
        self.torch_on = False
        self.pierce_count = 0
        self.config_filename = 'config.yaml'
        self.version = ''
        # Job running on the board
        self.job = None     # {'name', 'board', 'start', 'state', 'msg'}
        self.job_state = 'standby'
        self.reset_check = False
        self.job_message = ''
        self.job_progress = 0.
        self.job_size = 0
        self.status_seq = 0
        self.job_pierces = []
        self.job_file = ''
        self.job_start = None
        self.job_end = None
        self.jog_active = False
        self.jog_last = 0.
        self.refresh_needed = True
        self.in_params = False
        self.gcode_lock = asyncio.Lock()
        # Clients of the socket (the API server)
        self.conns = []
        self.subs = {}          # writer -> (objects, template, last sent)
        self.output_subs = {}   # writer -> template

    # ---------------------------------------------------------- board
    def on_link(self, ok, msg):
        was = self.link_ok
        self.link_ok = ok
        self.link_msg = msg
        if ok and not was:
            self.refresh_needed = True
            self.respond('// FluidNC connected (%s)' % (
                self.client.link.describe(),))
        elif not ok and was:
            self.respond('!! ' + msg)

    def on_status(self, st):
        prev = self.st.get('state')
        self.status_seq += 1
        self.st.update(st)
        if 'wco' not in st and 'wpos' in st and 'mpos' in st:
            self.st['wco'] = [m - w for m, w in zip(st['mpos'], st['wpos'])]
        elif 'mpos' not in st and 'wpos' in st:
            self.st['mpos'] = [w + o for w, o in zip(st['wpos'],
                                                    self.st['wco'])]
        state = st['state']
        if 'accessories' not in st:
            self.st['accessories'] = ''
        torch = 'S' in self.st['accessories'] or 'C' in \
            self.st['accessories']
        if torch and not self.torch_on and self.job_state == 'printing' \
                and not self.job_pierces:
            # Job started elsewhere: count from the reports (a short
            # torch-off between two contours can fall between polls)
            self.pierce_count += 1
        self.torch_on = torch
        if state == 'Home':
            self.homed = False
        elif prev == 'Home' and state == 'Idle':
            self.homed = True
        if state == 'Idle' and prev in ('Unknown', 'Alarm') \
                and self.axes_cfg and self.must_home():
            # Not in alarm with homing required: it was homed before
            self.homed = True
        if state != 'Alarm':
            self.last_alarm = 0
        if state == 'Idle' and prev != 'Idle':
            self.refresh_needed = True
        self.track_job(st)

    def on_line(self, line):
        line = line.strip()
        reply = grbl.parse_reply(line)
        if reply and reply[0] == 'alarm':
            self.last_alarm = reply[1]
            if reply[1] in (3, 6, 7, 8, 9, 10):
                self.homed = False
            if self.job_state in ('printing', 'paused'):
                self.finish_job('error', grbl.alarm_text(reply[1]))
            self.respond('!! ' + grbl.alarm_text(reply[1]))
            return
        if reply and reply[0] == 'error':
            if self.job_state in ('printing', 'paused'):
                self.job_message = grbl.error_text(reply[1])
            self.respond('!! ' + grbl.error_text(reply[1]))
            return
        br = grbl.parse_bracket(line)
        if br:
            key, val = br
            if key in WCS:
                self.wcs[key] = grbl.parse_probe(val + ':0')[0][:3]
                return
            if key == 'TLO':
                try:
                    self.tlo = float(val.split(',')[-1])
                except ValueError:
                    pass
                return
            if key == 'GC':
                gc = grbl.parse_gc(val)
                self.active = gc['wcs']
                return
            if key in ('G28', 'G30', 'G92'):
                return
            if key == 'PRB' and self.in_params:
                return      # the stored result in the $# report
            if key == 'PRB':
                pos, ok = grbl.parse_probe(val)
                self.probe_result = {
                    'code': 'G38.2', 'success': ok,
                    'position': pos[:3] + [0.],
                    'work_position': [p - o for p, o in
                                      zip(pos[:3], self.st['wco'])] + [0.]}
                if ok:
                    self.probe_count += 1
            if key == 'MSG' and 'job succeeded' in val:
                # The file is read to the end, but the planner may still
                # be moving: complete once the board reports Idle
                if self.st['state'] == 'Idle' or not self.job:
                    self.finish_job('complete', '')
            if key == 'MSG' and 'aborted' in val.lower() \
                    and self.job_state in ('printing', 'paused'):
                self.finish_job('cancelled', val.strip())
        if grbl.is_greeting(line):
            self.version = grbl.parse_version(line) or self.version
            self.refresh_needed = True
            if self.job_state in ('printing', 'paused'):
                # A banner also comes with a new connection to a board that
                # still runs the program: the next status report decides
                self.reset_check = True
        self.respond(line)

    def must_home(self):
        return self.axes_cfg.get('must_home', True)

    async def refresh(self):
        """Work offsets, modal state and config after (re)connecting or
        when the board becomes idle."""
        self.refresh_needed = False
        try:
            if not self.version:
                for ln in await self.client.command('$I'):
                    self.version = grbl.parse_version(ln) or self.version
            self.in_params = True
            try:
                await self.client.command('$#')
            finally:
                self.in_params = False
            await self.client.command('$G')
            if not self.axes_cfg:
                await self.load_axes()
        except GrblError as e:
            logging.info("fluidnc: refresh failed: %s", e)

    async def load_axes(self):
        for ln in await self.client.command('$Config/Filename'):
            if '=' in ln:
                self.config_filename = ln.split('=', 1)[1].strip()
        text = await self.read_config()
        cfg = axis_config(text)
        self.axes_cfg = cfg
        if cfg['must_home'] and self.st['state'] == 'Idle':
            # Not in alarm with homing required: it was homed before
            self.homed = True
        self.limits = []
        rates = []
        for a in 'xyz':
            ax = cfg['axes'].get(a)
            self.limits.append((ax['min'], ax['max']) if ax else None)
            if ax:
                rates.append(ax['max_rate_mm_per_min'])
        self.max_rate = min(rates) if rates else 6000.

    async def read_config(self):
        # Over HTTP the file comes byte for byte (the setup wizard edits
        # it in place); the telnet dump drops blank lines and CRLF
        try:
            data = await self.files.download('localfs', self.config_filename)
            if b'axes:' in data:
                return data.decode(errors='replace')
        except Exception as e:
            logging.info('fluidnc: %s over HTTP failed (%s), using telnet',
                         self.config_filename, e)
        lines = await self.client.command(
            '$LocalFS/Show=' + self.config_filename, timeout=30.)
        return '\n'.join(ln for ln in lines
                         if not ln.startswith('[MSG:')) + '\n'

    async def background(self):
        while True:
            await asyncio.sleep(0.1)
            try:
                if self.jog_active and \
                        time.monotonic() - self.jog_last > \
                        JOG_KEEPALIVE_TIMEOUT:
                    self.jog_active = False
                    self.client.realtime(grbl.RT_JOG_CANCEL)
            except GrblError:
                self.jog_active = False
            if self.link_ok and self.refresh_needed and \
                    self.st['state'] in ('Idle', 'Alarm') and \
                    not self.client.cmd_lock.locked():
                await self.refresh()
            self.push_status()

    # ---------------------------------------------------------- job
    def track_job(self, st):
        sd = st.get('sd')
        if self.reset_check:
            self.reset_check = False
            if sd is None and st['state'] not in ('Run', 'Hold', 'Jog',
                                                  'Door'):
                self.finish_job('cancelled', 'FluidNC was reset')
        if sd is not None:
            self.job_progress = sd[0] / 100.
            self.count_pierces()
            if self.job_state not in ('printing', 'paused'):
                # A job started elsewhere (WebUI) or before a reconnect
                self.job_state = 'printing'
                self.job_file = os.path.basename(sd[1])
                self.job_start = time.time()
                self.job_message = ''
            hold = st['state'] == 'Hold'
            self.job_state = 'paused' if hold else 'printing'
        elif self.job_state in ('printing', 'paused') and self.job \
                and time.monotonic() - self.job.get('t0', 0) > 2.:
            if st['state'] == 'Idle':
                self.finish_job('complete', '')
            elif st['state'] == 'Alarm':
                self.finish_job('error', self.job_message or
                                grbl.alarm_text(self.last_alarm))
        elif self.job_state in ('printing', 'paused') and self.job is None \
                and st['state'] in ('Idle', 'Alarm'):
            self.finish_job('complete' if st['state'] == 'Idle' else 'error',
                            '')

    def count_pierces(self):
        # FluidNC only reports the percent of the file: count the torch
        # starts (M3/M4 lines) before the estimated byte offset
        if self.job_pierces:
            pos = self.job_progress * self.job_size
            self.pierce_count = sum(1 for o in self.job_pierces if o < pos)

    def finish_job(self, state, msg):
        if self.job_state not in ('printing', 'paused'):
            return
        self.job_state = state
        self.job_message = msg or self.job_message
        if state == 'complete':
            self.job_progress = 1.
            self.count_pierces()
        self.job_end = time.time()
        self.job = None
        self.respond('// Job %s%s' % (state, (': ' + msg) if msg else ''))

    async def start_job(self, filename):
        name = filename.strip().strip('"')
        path = os.path.realpath(os.path.join(self.gcode_dir, name))
        if not path.startswith(os.path.realpath(self.gcode_dir) + os.sep):
            raise BridgeError('File outside the program folder')
        if self.job_state in ('printing', 'paused'):
            raise BridgeError('A program is already running')
        # A move sent just before the start may still be running
        for _ in range(50):
            if self.st['state'] not in ('Run', 'Jog'):
                break
            await asyncio.sleep(0.2)
        if self.st['state'] not in ('Idle',):
            raise BridgeError('The machine is not ready (%s)' % (
                self.st['state'],))
        try:
            with open(path, 'rb') as f:
                data = f.read()
        except OSError:
            raise BridgeError('File not found: %s' % (name,))
        self.do_check(name, data)
        if not self.last_check['ok']:
            raise BridgeError('Program check failed: %s' % (
                self.last_check['errors'][0],))
        board_name = re.sub(r'[^A-Za-z0-9._-]', '_', os.path.basename(name))
        fs = await self.pick_storage()
        try:
            listing = await self.files.list(fs)
        except Exception as e:
            raise BridgeError('Cannot list the files of FluidNC: %s' % (e,))
        if listing.get(board_name) != len(data):
            self.respond('// Uploading %s to FluidNC (%s, %d bytes)' % (
                board_name, fs, len(data)))
            try:
                await self.files.upload(fs, board_name, data)
            except Exception as e:
                raise BridgeError('Upload to FluidNC failed: %s' % (e,))
        run = '$SD/Run=' if fs == 'sd' else '$LocalFS/Run='
        self.job = {'name': name, 'board': board_name, 't0': time.monotonic()}
        self.job_state = 'printing'
        self.job_file = name
        self.job_progress = 0.
        self.job_size = len(data)
        self.job_pierces = pierce_offsets(data)
        self.job_message = ''
        self.job_start = time.time()
        self.job_end = None
        self.pierce_count = 0
        try:
            await self.client.command(run + '/' + board_name)
        except GrblError as e:
            self.job = None
            self.job_state = 'error'
            self.job_message = str(e)
            raise BridgeError('FluidNC did not start the program: %s' % (e,))

    async def pick_storage(self):
        if self.storage in ('sd', 'localfs'):
            return self.storage
        try:
            await self.files.list('sd')
            return 'sd'
        except Exception:
            return 'localfs'

    def do_check(self, name, data):
        text = data.decode(errors='replace').splitlines()
        res = program.check(text, self.st['wco'][:3], self.limits,
                            self.max_rate, name)
        self.last_check = res
        return res

    # ---------------------------------------------------------- status
    def safety(self):
        if not self.link_ok:
            return 'alarm', self.link_msg
        if self.st['state'] == 'Alarm':
            if self.last_alarm in (0, 14) and not self.homed:
                return 'needs_homing', 'Homing required'
            if self.last_alarm in (0, 14):
                return 'needs_homing', 'Unlock or home ($X / $H)'
            return 'alarm', grbl.alarm_text(self.last_alarm)
        if self.must_home() and not self.homed and \
                self.st['state'] not in ('Home', 'Unknown'):
            return 'needs_homing', 'Homing required'
        return 'ok', ''

    def webhooks(self):
        state, reason = self.safety()
        if not self.link_ok or self.st['state'] == 'Unknown':
            return {'state': 'shutdown' if not self.link_ok else 'startup',
                    'state_message': self.link_msg or 'Waiting for FluidNC'}
        if state == 'alarm':
            return {'state': 'shutdown', 'state_message': reason}
        return {'state': 'ready', 'state_message': 'Ready (FluidNC %s)' % (
            self.version or '?',)}

    def motion_state(self):
        s, sub = self.st['state'], self.st.get('substate')
        if s == 'Hold':
            return 'held' if sub == '0' else 'hold'
        return {'Idle': 'idle', 'Run': 'run', 'Jog': 'jog', 'Home': 'run',
                'Alarm': 'idle', 'Check': 'run', 'Door': 'hold',
                'Sleep': 'idle'}.get(s, 'idle')

    def objects(self):
        objs = ['webhooks', 'configfile', 'machine', 'toolhead',
                'motion_report', 'gcode_move', 'print_stats',
                'virtual_sdcard', 'display_status', 'pause_resume',
                'idle_timeout', 'cnc_motion', 'cnc_coords', 'cnc_safety',
                'cnc_probe', 'cnc_program']
        if self.machine_type == 'plasma':
            objs.append('cnc_tool torch')
        return objs

    def status(self, name):
        st = self.st
        mpos = (list(st['mpos']) + [0., 0., 0.])[:3]
        wco = (list(st['wco']) + [0., 0., 0.])[:3]
        if name == 'webhooks':
            return self.webhooks()
        if name == 'machine':
            return {'type': self.machine_type, 'cnc_mode': True,
                    'backend': 'fluidnc', 'features': FEATURES,
                    'fluidnc': {'version': self.version,
                                'connected': self.link_ok,
                                'link': self.client.link.describe(),
                                'state': st['state'],
                                'host': self.cfg.get('host', ''),
                                'http_port': int(self.cfg.get('http_port',
                                                              80)),
                                'serial': self.cfg.get('serial', ''),
                                'config_file': self.config_filename,
                                'homed': self.homed,
                                'must_home': self.must_home(),
                                'homing_block': self.homing_block()}}
        if name == 'configfile':
            cfg = {'machine': {'type': self.machine_type},
                   'virtual_sdcard': {'path': self.gcode_dir}}
            # TOUCH_OFF is built in: announce it like the core macro so
            # Studio offers the touch-off cycle
            sets = dict(cfg)
            sets['gcode_macro touch_off'] = {'description': 'Touch off'}
            return {'config': cfg, 'settings': sets, 'warnings': [],
                    'save_config_pending': False,
                    'save_config_pending_items': {}}
        if name == 'toolhead':
            lim = [l if l else (-1e6, 1e6) for l in self.limits] + \
                [(-1e6, 1e6)] * 3
            return {'position': mpos + [0.],
                    'homed_axes': 'xyz' if self.homed else '',
                    'axis_minimum': [l[0] for l in lim[:3]] + [0.],
                    'axis_maximum': [l[1] for l in lim[:3]] + [0.],
                    'max_velocity': self.max_rate / 60.,
                    'status': 'Printing' if self.job_state == 'printing'
                    else 'Ready',
                    'print_time': 0., 'estimated_print_time': 0.}
        if name == 'motion_report':
            return {'live_position': mpos + [0.],
                    'live_velocity': st.get('feed', 0.) / 60.}
        if name == 'gcode_move':
            return {'position': mpos + [0.],
                    'gcode_position': [m - o for m, o in zip(mpos, wco)]
                    + [0.],
                    'homing_origin': wco + [0.],
                    'speed_factor': st['ov'][0] / 100.,
                    'extrude_factor': 1.,
                    'absolute_coordinates': self.modal_distance == 'G90',
                    'absolute_extrude': True, 'speed': st.get('feed', 0.)}
        if name == 'cnc_motion':
            return {'state': self.motion_state(),
                    'hold': st['state'] == 'Hold',
                    'feed_override': st['ov'][0],
                    'rapid_override': st['ov'][1],
                    'spindle_override': st['ov'][2]}
        if name == 'cnc_coords':
            return {'active': self.active,
                    'wcs': {g: list(v) + [0.] for g, v in self.wcs.items()},
                    'tool': 0, 'tool_offset': self.tlo, 'tools': [],
                    'tool_reference': None, 'offsets_file': 'FluidNC'}
        if name == 'cnc_safety':
            state, reason = self.safety()
            # pins: the Pn field of FluidNC (X Y Z A limits, P probe...)
            return {'state': state, 'reason': reason, 'estop_pin': False,
                    'limit_pin': False, 'buttons': {},
                    'pins': st.get('pins', '')}
        if name == 'cnc_probe':
            return {'last_result': self.probe_result,
                    'probe_count': self.probe_count}
        if name == 'cnc_program':
            return {'last_check': self.last_check}
        if name == 'cnc_tool torch':
            return {'driver': 'fluidnc', 'output': self.torch_on,
                    'arc_ok': None, 'phase': None, 'material': None,
                    'pierce_count': self.pierce_count, 'arc_lost_count': 0,
                    'program_on': self.torch_on, 'last_error': None}
        if name == 'print_stats':
            dur = 0.
            if self.job_start:
                dur = (self.job_end or time.time()) - self.job_start
            return {'state': self.job_state, 'filename': self.job_file,
                    'print_duration': dur, 'total_duration': dur,
                    'filament_used': 0., 'message': self.job_message,
                    'info': {'total_layer': None, 'current_layer': None}}
        if name == 'virtual_sdcard':
            active = self.job_state in ('printing', 'paused')
            return {'file_path': os.path.join(self.gcode_dir, self.job_file)
                    if self.job_file else None,
                    'progress': self.job_progress, 'is_active': active,
                    # FluidNC reports percent only: estimate the byte
                    # offset so the preview can follow the program
                    'file_position': int(self.job_progress * self.job_size),
                    'file_size': self.job_size}
        if name == 'display_status':
            return {'progress': self.job_progress, 'message': None}
        if name == 'pause_resume':
            return {'is_paused': self.job_state == 'paused'}
        if name == 'idle_timeout':
            return {'state': 'Printing' if self.job_state == 'printing'
                    else 'Ready', 'printing_time': 0.}
        return None

    def query(self, objects):
        out = {}
        for name, fields in (objects or {}).items():
            val = self.status(name)
            if val is None:
                continue
            if fields:
                val = {k: v for k, v in val.items() if k in fields}
            out[name] = val
        return out

    # ---------------------------------------------------------- socket
    def send(self, writer, msg):
        try:
            writer.write(json.dumps(msg).encode() + b'\x03')
        except Exception:
            pass

    def respond(self, line):
        for w, tmpl in list(self.output_subs.items()):
            msg = dict(tmpl)
            msg['params'] = {'response': line}
            self.send(w, msg)

    def push_status(self):
        now = time.monotonic()
        for w, (objs, tmpl, last) in list(self.subs.items()):
            cur = self.query(objs)
            diff = {}
            for name, val in cur.items():
                old = last.get(name, {})
                d = {k: v for k, v in val.items() if old.get(k) != v}
                if d:
                    diff[name] = d
                    old.update(d)
                    last[name] = old
            if diff:
                msg = dict(tmpl)
                msg['params'] = {'eventtime': now, 'status': diff}
                self.send(w, msg)

    async def serve_conn(self, reader, writer):
        self.conns.append(writer)
        buf = b''
        try:
            while True:
                data = await reader.read(4096)
                if not data:
                    break
                buf += data
                while b'\x03' in buf:
                    raw, buf = buf.split(b'\x03', 1)
                    try:
                        req = json.loads(raw)
                    except ValueError:
                        continue
                    asyncio.ensure_future(self.dispatch(writer, req))
        finally:
            self.conns.remove(writer)
            self.subs.pop(writer, None)
            self.output_subs.pop(writer, None)
            writer.close()

    async def dispatch(self, writer, req):
        rid = req.get('id')
        method = req.get('method', '')
        params = req.get('params') or {}
        try:
            result = await self.handle(writer, method, params)
            self.send(writer, {'id': rid, 'result': result})
        except (BridgeError, GrblError) as e:
            self.send(writer, {'id': rid, 'error': {
                'error': 'WebRequestError', 'message': str(e)}})
        except Exception as e:
            logging.exception("fluidnc: request %s failed", method)
            self.send(writer, {'id': rid, 'error': {
                'error': 'WebRequestError', 'message': 'Internal error: %s'
                % (e,)}})

    ENDPOINTS = ['info', 'emergency_stop', 'list_endpoints',
                 'register_remote_method', 'objects/list', 'objects/query',
                 'objects/subscribe', 'gcode/script', 'gcode/help',
                 'gcode/subscribe_output', 'pause_resume/pause',
                 'pause_resume/resume', 'pause_resume/cancel',
                 'fluidnc/info', 'fluidnc/config_read',
                 'fluidnc/config_write', 'fluidnc/restart_board',
                 'fluidnc/setup']

    async def handle(self, writer, method, params):
        if method == 'info':
            wh = self.webhooks()
            return {'state': wh['state'], 'state_message':
                    wh['state_message'], 'hostname': socket.gethostname(),
                    'software_version': VERSION, 'cpu_info': 'FluidNC '
                    + (self.version or '?'),
                    # The bridge folder, not the repository: the update
                    # manager of the API server must not offer a git
                    # update of a "klipper" that is not there
                    'klipper_path': os.path.dirname(
                        os.path.abspath(__file__)),
                    'python_path': sys.executable, 'process_id': os.getpid(),
                    'user_id': os.getuid(), 'group_id': os.getgid(),
                    'log_file': self.cfg.get('log_file', ''),
                    'config_file': self.cfg.get('config_path', ''),
                    'app': 'Unimo FluidNC bridge'}
        if method == 'list_endpoints':
            return {'endpoints': self.ENDPOINTS}
        if method == 'register_remote_method':
            return {}
        if method == 'objects/list':
            return {'objects': self.objects()}
        if method == 'objects/query':
            return {'eventtime': time.monotonic(),
                    'status': self.query(params.get('objects'))}
        if method == 'objects/subscribe':
            objs = params.get('objects') or {}
            tmpl = params.get('response_template') or {}
            cur = self.query(objs)
            self.subs[writer] = (objs, tmpl,
                                 {k: dict(v) for k, v in cur.items()})
            return {'eventtime': time.monotonic(), 'status': cur}
        if method == 'gcode/subscribe_output':
            self.output_subs[writer] = params.get('response_template') or {}
            return {}
        if method == 'gcode/help':
            return {'CNC_JOG': 'Jog (FluidNC $J=)', 'TOUCH_OFF':
                    'Plasma touch-off with G38.2', 'FLUIDNC_RAW':
                    'Send a raw $ command to FluidNC (admin)'}
        if method == 'gcode/script':
            await self.run_script(params.get('script', ''))
            return {}
        if method == 'emergency_stop':
            self.emergency()
            return {}
        if method == 'pause_resume/pause':
            self.client.realtime(grbl.RT_HOLD)
            return {}
        if method == 'pause_resume/resume':
            self.client.realtime(grbl.RT_CYCLE_START)
            return {}
        if method == 'pause_resume/cancel':
            await self.stop()
            return {}
        if method == 'fluidnc/info':
            return {'version': self.version, 'connected': self.link_ok,
                    'link': self.client.link.describe(),
                    'config_file': self.config_filename,
                    'features': FEATURES}
        if method == 'fluidnc/config_read':
            text = await self.read_config()
            return {'filename': self.config_filename, 'text': text}
        if method == 'fluidnc/config_write':
            return await self.write_config(params.get('text', ''))
        if method == 'fluidnc/restart_board':
            return self.restart_board()
        if method == 'fluidnc/setup':
            return self.setup(params)
        raise BridgeError('Unknown request %s' % (method,))

    # ---------------------------------------------------------- config
    async def write_config(self, text):
        self.check_idle('change the FluidNC configuration')
        if 'axes:' not in text or not axis_config(text)['axes']:
            raise BridgeError('This does not look like a FluidNC config '
                              '(no axes section)')
        old = await self.read_config()
        os.makedirs(self.backup_dir, exist_ok=True)
        stamp = time.strftime('%Y%m%d-%H%M%S')
        base = os.path.splitext(self.config_filename)[0]
        backup = os.path.join(self.backup_dir, '%s-%s.yaml' % (base, stamp))
        with open(backup, 'w') as f:
            f.write(old)
        try:
            await self.files.upload('localfs', self.config_filename,
                                    text.encode())
        except Exception as e:
            raise BridgeError('Upload of %s failed: %s (backup %s)' % (
                self.config_filename, e, backup))
        self.respond('// %s saved to FluidNC, backup %s. FluidNC uses it '
                     'after a restart of the board.' % (
                         self.config_filename, os.path.basename(backup)))
        self.axes_cfg = {}
        return {'backup': backup, 'filename': self.config_filename,
                'restart_needed': True}

    def check_idle(self, what):
        if self.job_state in ('printing', 'paused') or \
                self.st['state'] not in ('Idle', 'Alarm'):
            raise BridgeError('The machine must be idle to %s' % (what,))

    def restart_board(self):
        """$Bye: FluidNC restarts and reads config.yaml again. The
        connection drops and the client connects again by itself."""
        self.check_idle('restart the board')
        if not self.link_ok:
            raise BridgeError('FluidNC not connected')
        self.client.link.write(b'$Bye\n')
        self.axes_cfg = {}
        self.homed = False
        self.refresh_needed = True
        self.respond('// FluidNC restarts (reads %s again)' % (
            self.config_filename,))
        return {'restarting': True}

    def setup(self, params):
        """Setup wizard: another board address and / or machine type.
        Written to the bridge config file, then the bridge starts again
        (the API server connects again and reads the new objects)."""
        self.check_idle('change the board connection')
        changes = {}
        host = params.get('host')
        if host is not None:
            host = str(host).strip()
            if not re.match(r'^[A-Za-z0-9][A-Za-z0-9.\-]{0,62}$', host):
                raise BridgeError('Invalid board address %r' % (host,))
            changes['host'] = host
            for key in ('telnet_port', 'http_port'):
                if params.get(key):
                    changes[key] = str(int(params[key]))
        mtype = params.get('machine_type')
        if mtype is not None:
            if mtype not in ('plasma', 'mill', 'laser'):
                raise BridgeError('Unknown machine type %r' % (mtype,))
            changes['machine_type'] = mtype
        path = self.cfg.get('config_path')
        if not changes:
            return {'changed': False}
        if not path:
            raise BridgeError('The bridge runs without a config file')
        path = os.path.expanduser(path)
        with open(path) as f:
            text = f.read()
        text = update_ini(text, 'fluidnc', changes)
        with open(path + '.tmp', 'w') as f:
            f.write(text)
        os.replace(path + '.tmp', path)
        self.respond('// Bridge config changed (%s), the bridge starts '
                     'again' % (', '.join('%s: %s' % kv for kv in
                                          sorted(changes.items())),))
        asyncio.get_running_loop().call_later(0.5, self.reexec)
        return {'changed': True, 'restart': True}

    def reexec(self):
        logging.info('fluidnc bridge: starting again with the new config')
        logging.shutdown()
        os.execv(sys.executable, [sys.executable] + sys.argv)

    # ---------------------------------------------------------- G-code
    def emergency(self):
        try:
            self.client.realtime(grbl.RT_RESET)
        except GrblError:
            pass
        self.jog_active = False
        if self.job_state in ('printing', 'paused'):
            self.finish_job('cancelled', 'Emergency stop')
        self.respond('!! Emergency stop: FluidNC reset (the hardware E-STOP '
                     'stays the real safety stop)')

    async def stop(self):
        """Feed hold, wait until stopped, then reset: the position stays
        valid (no ALARM:3) because the axes are already stopped."""
        self.jog_active = False
        if self.st['state'] in ('Idle', 'Alarm') and \
                self.job_state not in ('printing', 'paused'):
            return
        self.client.realtime(grbl.RT_HOLD)
        # Judge only reports sent after the hold: an older one may still
        # say Idle while a job that was just started begins to move
        seq = self.status_seq
        end = time.monotonic() + 5.
        while time.monotonic() < end:
            if self.status_seq < seq + 2:
                pass
            elif self.st['state'] in ('Idle', 'Alarm') or \
                    (self.st['state'] == 'Hold' and
                     self.st.get('substate') == '0'):
                break
            await asyncio.sleep(0.05)
        self.client.realtime(grbl.RT_RESET)
        if self.job_state in ('printing', 'paused'):
            self.finish_job('cancelled', 'Stopped by the operator')

    REALTIME_CMDS = ('CNC_HOLD', 'CNC_RESUME', 'CNC_STOP', 'PAUSE', 'RESUME',
                     'CANCEL_PRINT', 'CNC_JOG_STOP', 'CNC_JOG_KEEPALIVE',
                     'M220', 'CNC_RAPID_OVERRIDE', 'M112', 'M400')

    async def run_script(self, script):
        lines = [ln.strip() for ln in str(script).splitlines()
                 if grbl.strip_comment(ln) or ln.strip().startswith('$')]
        # Realtime commands do not wait for a running script
        if lines and all(ln.split()[0].upper() in self.REALTIME_CMDS
                         for ln in lines):
            for ln in lines:
                await self.run_line(ln)
            return
        async with self.gcode_lock:
            for ln in lines:
                await self.run_line(ln)

    def params(self, line):
        out = {}
        for m in re.finditer(r'([A-Za-z_]+)=("[^"]*"|\S+)', line):
            out[m.group(1).upper()] = m.group(2).strip('"')
        return out

    async def run_line(self, line):
        cmd = line.split()[0].upper()
        p = self.params(line)
        if cmd in ('CNC_HOLD', 'PAUSE'):
            self.client.realtime(grbl.RT_HOLD)
        elif cmd in ('CNC_RESUME', 'RESUME'):
            self.client.realtime(grbl.RT_CYCLE_START)
        elif cmd in ('CNC_STOP', 'CANCEL_PRINT'):
            await self.stop()
        elif cmd == 'M112':
            self.emergency()
        elif cmd in ('FIRMWARE_RESTART', 'RESTART'):
            self.client.realtime(grbl.RT_RESET)
            self.refresh_needed = True
            self.axes_cfg = {} if cmd == 'FIRMWARE_RESTART' else self.axes_cfg
        elif cmd == 'M220':
            m = re.search(r'S\s*([-+\d.]+)', line, re.I)
            if m:
                self.client.realtime(grbl.feed_override_bytes(
                    self.st['ov'][0], float(m.group(1))))
        elif cmd == 'CNC_RAPID_OVERRIDE':
            byte, _ = grbl.rapid_override_byte(float(p.get('S', 100)))
            self.client.realtime(byte)
        elif cmd == 'CNC_JOG':
            await self.jog_steps(p)
        elif cmd == 'CNC_JOG_START':
            await self.jog_start(p)
        elif cmd == 'CNC_JOG_KEEPALIVE':
            self.jog_last = time.monotonic()
        elif cmd == 'CNC_JOG_STOP':
            self.jog_active = False
            self.client.realtime(grbl.RT_JOG_CANCEL)
        elif cmd == 'M400':
            await self.wait_idle()
        elif cmd == 'G28':
            await self.home()
        elif cmd == 'TOUCH_OFF':
            await self.touch_off()
        elif cmd == 'SDCARD_PRINT_FILE':
            await self.start_job(p.get('FILENAME', ''))
        elif cmd == 'CNC_CHECK':
            await self.check_file(p.get('FILENAME', ''))
        elif cmd == 'SAVE_GCODE_STATE':
            self.saved_states[p.get('NAME', 'default')] = \
                self.modal_distance
        elif cmd == 'RESTORE_GCODE_STATE':
            mode = self.saved_states.get(p.get('NAME', 'default'))
            if mode and mode != self.modal_distance:
                await self.board(mode)
        elif cmd == 'FLUIDNC_RAW':
            raw = line.split(None, 1)[1] if ' ' in line else ''
            raw = re.sub(r'^CMD=', '', raw, flags=re.I).strip().strip('"')
            await self.board(raw, timeout=60.)
        elif cmd.startswith('$'):
            if not DOLLAR_OPEN.match(line):
                raise BridgeError('%s changes FluidNC settings: use '
                                  'FLUIDNC_RAW CMD="%s" (administrator)'
                                  % (line, line))
            if cmd.upper().startswith(('$SD/RUN', '$LOCALFS/RUN')):
                raise BridgeError('Start programs from the Files tab')
            if cmd == '$H':
                await self.home()
            elif re.match(r'^\$(SD|LocalFS)/List', cmd, re.I):
                # FluidNC lists the card recursively: a card used in a
                # computer (index folders) takes tens of seconds
                await self.board(line, timeout=LIST_TIMEOUT)
            else:
                await self.board(line)
        elif any(cmd.startswith(u) for u in UNSUPPORTED):
            raise BridgeError('%s is not available with FluidNC (Unimo core '
                              'only)' % (cmd,))
        elif re.match(r'^[A-Z_]{3,}', cmd) and not re.match(
                r'^[GMTFSXYZN]-?\d', cmd):
            raise BridgeError('Unknown command %s (FluidNC backend)' % (cmd,))
        else:
            await self.gcode_line(line)

    def homing_block(self):
        """Why homing cannot run with the board config, '' when it can.
        Homing with the switches not wired drives the axis to the end of
        its travel (FluidNC: ALARM:9 only after the whole approach)."""
        axes = sorted((self.axes_cfg.get('axes') or {}).items())
        driven = [(a, ax) for a, ax in axes if ax.get('motors')]
        if not driven:
            return ''       # config without motor sections (emulator)
        blind = [a.upper() for a, ax in driven if not ax.get('limit_pins')]
        cfg = self.config_filename or 'config.yaml'
        if blind:
            return ('Homing refused: axis %s has no limit switch in %s (the '
                    'axis would run to the end of its travel). Wire the '
                    'switches and set their pins first.'
                    % (', '.join(blind), cfg))
        if not any(ax.get('homing_cycle', 0) > 0 for a, ax in driven):
            return ('Homing refused: no axis has a homing cycle in %s '
                    '(homing is switched off).' % (cfg,))
        return ''

    async def home(self):
        block = self.homing_block()
        if block:
            raise BridgeError(block)
        logging.info("fluidnc: homing ($H) requested")
        await self.client.command('$H', timeout=180.)
        # The answer comes at the end of the cycle; wait for the report
        end = time.monotonic() + 5.
        while time.monotonic() < end and self.st['state'] != 'Idle':
            await asyncio.sleep(0.05)
        self.homed = True

    async def board(self, line, timeout=30.):
        return await self.client.command(line, timeout=timeout)

    async def gcode_line(self, line):
        if self.job_state in ('printing', 'paused'):
            raise BridgeError('A program is running on FluidNC')
        up = grbl.strip_comment(line).upper()
        for w, mode in (('G90', 'G90'), ('G91', 'G91')):
            if re.search(r'\b%s\b' % w, up):
                self.modal_distance = mode
        probe = re.search(r'G38\.[2-5]', up)
        before = self.probe_count
        await self.board(line, timeout=120. if probe else 30.)
        if re.search(r'\bG(5[4-9]|10)\b', up):
            self.refresh_needed = True
        if probe:
            await self.wait_idle()
            if '38.2' in up or '38.4' in up:
                if self.probe_count == before or self.last_alarm == 5:
                    raise BridgeError(
                        'Sonda sa nedotkla plechu na celej dráhe. Skontroluj'
                        ' plech, výšku hlavy a zapojenie snímača.'
                        ' || Probe did not make contact')
            self.probe_result['code'] = probe.group(0)

    async def wait_idle(self, timeout=600.):
        end = time.monotonic() + timeout
        await asyncio.sleep(0.25)
        while time.monotonic() < end:
            if self.st['state'] in ('Idle', 'Alarm'):
                return
            await asyncio.sleep(0.05)
        raise BridgeError('Timeout waiting for the machine to stop')

    async def jog_steps(self, p):
        parts = []
        for a in 'XYZ':
            if a in p:
                parts.append('%s%s' % (a, float(p[a])))
        if not parts:
            raise BridgeError('CNC_JOG needs an axis')
        feed = float(p.get('F', 1000))
        await self.board('$J=G91 G21 %s F%g' % (' '.join(parts), feed))

    async def jog_start(self, p):
        axis = p.get('AXIS', 'X').upper()
        i = 'XYZ'.index(axis)
        direction = 1 if float(p.get('DIR', 1)) > 0 else -1
        feed = float(p.get('F', 1000))
        lim = self.limits[i] if i < len(self.limits) else None
        cur = self.st['mpos'][i]
        if lim:
            dist = (lim[1] - cur) if direction > 0 else (cur - lim[0])
            dist = max(0., dist - 0.01)
        else:
            dist = 1000.
        if dist <= 0.:
            raise BridgeError('%s is at the end of its travel' % (axis,))
        self.jog_last = time.monotonic()
        self.jog_active = True
        await self.board('$J=G91 G21 %s%.3f F%g' % (axis, direction * dist,
                                                  feed))

    async def touch_off(self):
        """Plasma touch-off: probe down to the sheet, that height becomes
        Z = touch_offset (switch travel of the floating head), retract."""
        before = self.probe_count
        await self.gcode_line('G91')
        try:
            await self.gcode_line('G38.2 Z-%g F%g' % (self.touch_distance,
                                                      self.touch_feed))
        finally:
            await self.gcode_line('G90')
        if self.probe_count == before:
            raise BridgeError(
                'Dotyk: hlava nedosadla na plech. Skontroluj plech, výšku'
                ' hlavy a snímač.'
                ' || Touch-off: no contact with the sheet')
        await self.gcode_line('G10 L20 P0 Z%g' % (self.touch_offset,))
        await self.gcode_line('G0 Z%g' % (self.touch_offset
                                          + self.touch_retract,))

    async def check_file(self, filename):
        name = filename.strip().strip('"')
        path = os.path.realpath(os.path.join(self.gcode_dir, name))
        if not path.startswith(os.path.realpath(self.gcode_dir) + os.sep):
            raise BridgeError('File outside the program folder')
        try:
            with open(path, 'rb') as f:
                data = f.read()
        except OSError:
            raise BridgeError('File not found: %s' % (name,))
        res = self.do_check(name, data)
        st = res['stats']
        self.respond('// Check %s: %s, cut %.2f m, pierces %d, ~%d s' % (
            name, 'OK' if res['ok'] else '%d errors' % len(res['errors']),
            st['cut_mm'] / 1000., st['pierces'], st['time_s']))
        for e in res['errors']:
            self.respond('!! ' + e)

    # ---------------------------------------------------------- main
    async def run(self, sock_path):
        if os.path.exists(sock_path):
            os.unlink(sock_path)
        server = await asyncio.start_unix_server(self.serve_conn, sock_path)
        self.client.start()
        bg = asyncio.ensure_future(self.background())
        logging.info("fluidnc bridge: socket %s, board %s", sock_path,
                     self.client.link.describe())
        try:
            async with server:
                await server.serve_forever()
        finally:
            bg.cancel()
            await self.client.stop()


def update_ini(text, section, changes):
    """Sets 'key: value' lines of one section, keeps everything else
    (comments, order). Missing keys go to the end of the section."""
    lines = text.split('\n')
    out = []
    left = dict(changes)
    in_sec = False
    seen = False

    def flush():
        while out and not out[-1].strip():
            out.pop()
        for k, v in left.items():
            out.append('%s: %s' % (k, v))
        left.clear()
        out.append('')
    for ln in lines:
        m = re.match(r'^\[([^\]]+)\]', ln)
        if m:
            if in_sec:
                flush()
            in_sec = m.group(1).strip() == section
            seen = seen or in_sec
            out.append(ln)
            continue
        km = re.match(r'^([A-Za-z0-9_]+)\s*[:=]', ln)
        if in_sec and km and km.group(1) in left:
            out.append('%s: %s' % (km.group(1), left.pop(km.group(1))))
            continue
        out.append(ln)
    if in_sec:
        flush()
    if not seen:
        out.append('[%s]' % (section,))
        flush()
    return '\n'.join(out).rstrip('\n') + '\n'


def load_config(path):
    cp = configparser.ConfigParser()
    if path:
        if not cp.read(os.path.expanduser(path)):
            raise SystemExit('Cannot read %s' % (path,))
    cfg = dict(cp['fluidnc']) if cp.has_section('fluidnc') else {}
    cfg['config_path'] = path or ''
    return cfg


def main():
    ap = argparse.ArgumentParser(description='Unimo FluidNC bridge')
    ap.add_argument('-c', '--config', help='bridge config ([fluidnc])')
    ap.add_argument('-a', '--socket', default=None,
                    help='unix socket for the API server')
    ap.add_argument('-l', '--logfile', default=None)
    ap.add_argument('--host', help='FluidNC address (overrides config)')
    ap.add_argument('--telnet-port', type=int)
    ap.add_argument('--http-port', type=int)
    a = ap.parse_args()
    cfg = load_config(a.config)
    for key, val in (('host', a.host), ('telnet_port', a.telnet_port),
                     ('http_port', a.http_port)):
        if val is not None:
            cfg[key] = str(val)
    if a.logfile:
        cfg['log_file'] = a.logfile
    logging.basicConfig(
        filename=a.logfile, level=logging.INFO,
        format='%(asctime)s %(levelname)s %(message)s')
    sock = os.path.expanduser(a.socket or cfg.get(
        'socket', '~/printer_data/comms/klippy.sock'))
    bridge = Bridge(cfg)
    try:
        asyncio.run(bridge.run(sock))
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
