# -*- coding: utf-8 -*-
# Resume point recorder: where a program was interrupted
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# While a program runs the recorder keeps the resume point: the file, the
# byte offset of the executing line, the position (machine and work), the
# modal state (absolute/relative, feed, work offset, tool offset, material,
# torch phase) and why the program is not running any more (paused, held,
# stopped, arc lost, E-STOP, error). The record is written to a small JSON
# file (atomically, about once a second while a program runs and at once
# when it is interrupted) so it survives an E-STOP, a restart of the core
# and a power failure. A program that completes removes the record.
#
# The record is only data: the host (Unimo Link) builds the program that
# continues from it, the operator decides and starts it. After an E-STOP
# or a restart the position is not trusted: "position_trusted" is false
# until the axes are homed (or the position is set) again.
import json, logging, os
from .cnc_safety import is_estop

POLL = 0.1
SAVE_EVERY = 1.0
VERSION = 1

class CncResume:
    def __init__(self, config, cnc_motion):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        self.motion = cnc_motion
        default = os.path.join(os.path.dirname(os.path.abspath(
            self.printer.get_start_args()['config_file'])),
            'unimo_resume.json')
        self.path = config.get('path', default)
        self.record = None
        self.last_save = 0.
        self.dirty = False
        self.timer = None
        self.active = False       # a program was running at the last poll
        self.interrupted = False  # ... when the core was shut down
        self.trusted = False
        self.printer.register_event_handler("klippy:connect",
                                            self._handle_connect)
        self.printer.register_event_handler("klippy:ready",
                                            self._handle_ready)
        self.printer.register_event_handler("klippy:shutdown",
                                            self._handle_shutdown)
        self.printer.register_event_handler("klippy:analyze_shutdown",
                                            self._handle_reason)
        self.printer.register_event_handler("homing:home_rails_end",
                                            self._handle_homed)
        gcode = self.printer.lookup_object('gcode')
        gcode.register_command('CNC_RESUME_CLEAR', self.cmd_CNC_RESUME_CLEAR,
                               desc=self.cmd_CNC_RESUME_CLEAR_help)
        gcode.register_command('CNC_RESUME_TRUST', self.cmd_CNC_RESUME_TRUST,
                               desc=self.cmd_CNC_RESUME_TRUST_help)
    # Persistence
    def _load(self):
        try:
            with open(self.path) as f:
                rec = json.load(f)
            if rec.get('version') == VERSION and rec.get('file'):
                self.record = rec
        except (IOError, OSError, ValueError):
            self.record = None
    def _save(self, now=None):
        if self.record is None:
            return
        tmp = self.path + '.tmp'
        try:
            with open(tmp, 'w') as f:
                json.dump(self.record, f)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.path)
            self.dirty = False
            if now is not None:
                self.last_save = now
        except (IOError, OSError):
            logging.exception("cnc_resume: cannot write %s", self.path)
    def _remove(self):
        self.record = None
        try:
            os.remove(self.path)
        except OSError:
            pass
    # Events
    def _handle_connect(self):
        self._load()
        # A record from an earlier run: its position is not trusted until
        # the machine is homed again; an interrupted program that was still
        # "running" when the power went away is reported as interrupted
        if self.record is not None:
            if self.record.get('state') in ('running', 'held', 'paused'):
                self.record['state'] = 'interrupted'
                self.record['reason'] = 'power or core restart'
                self._save()
    def _handle_ready(self):
        self.timer = self.reactor.register_timer(self._poll,
                                                 self.reactor.NOW)
    def _handle_shutdown(self):
        self.trusted = False
        self.interrupted = self.active
        self.active = False
    def _handle_reason(self, msg, details):
        # E-STOP or fault: keep the last sample, say why (the reason is known
        # only after the shutdown handlers)
        if self.record is None or not self.interrupted:
            return
        reason = str(details.get('reason') or msg)
        if is_estop(reason):
            # the button of the machine, of the interface or M112
            self.record['state'] = 'estop'
            self.record['reason'] = 'E-STOP'
        else:
            self.record['state'] = 'error'
            self.record['reason'] = reason
        self.record['position_trusted'] = False
        self._save()
    def _handle_homed(self, homing_state, rails):
        self.trust_position()
    def trust_position(self):
        self.trusted = True
        if self.record is not None and not self.record.get('position_trusted'):
            self.record['position_trusted'] = True
            self.dirty = True
    # Sampling
    def _work_pos(self, machine):
        gm = self.printer.lookup_object('gcode_move')
        return [machine[i] - gm.base_position[i] - gm.homing_position[i]
                for i in range(3)]
    def _sample(self, eventtime):
        sd = self.printer.lookup_object('virtual_sdcard', None)
        ps = self.printer.lookup_object('print_stats', None)
        if sd is None or ps is None:
            return None
        pstate = ps.get_status(eventtime).get('state')
        return sd, pstate
    def _poll(self, eventtime):
        if self.printer.is_shutdown():
            # The program may look active for a moment after an E-STOP: it
            # must not overwrite the record with its reason
            return self.printer.get_reactor().NEVER
        try:
            self._poll_inner(eventtime)
        except Exception:
            logging.exception("cnc_resume: poll failed")
        return eventtime + POLL
    def _poll_inner(self, eventtime):
        s = self._sample(eventtime)
        if s is None:
            return
        sd, pstate = s
        running = sd.is_active() and sd.current_file is not None
        mstate = self.motion.get_state(eventtime)
        if running:
            if not self.active:
                self._begin(sd, eventtime)
            self.active = True
            self._update(sd, pstate, mstate, eventtime)
        elif self.active:
            self.active = False
            self._finish(sd, pstate, mstate, eventtime)
        elif (self.record is not None and pstate in ('cancelled', 'error')
              and self.record['state'] in ('held', 'paused')):
            # STOP pauses the program first and cancels it a moment later
            self._stopped(pstate)
            self._save(eventtime)
        if self.dirty and eventtime - self.last_save >= SAVE_EVERY:
            self._save(eventtime)
    def _begin(self, sd, eventtime):
        self.record = {'version': VERSION, 'file': sd.file_path(),
                       'state': 'running', 'reason': '', 'line_pos': 0,
                       'position_trusted': self.trusted}
    def _update(self, sd, pstate, mstate, eventtime):
        rec = self.record
        gm = self.printer.lookup_object('gcode_move')
        th = self.printer.lookup_object('toolhead')
        if mstate in ('run', 'idle', 'hold', 'held', 'jog'):
            # file_position is the start of the line being executed (the
            # line is blocked in the motion feed while it moves)
            rec['line_pos'] = sd.file_position
        if mstate in ('run', 'idle', 'jog'):
            state = 'running'
        elif mstate in ('hold', 'held'):
            state = 'held'
        else:
            state = rec['state']
        if pstate == 'paused':
            state = 'paused'
        pause = ''
        tool = self._tool()
        if tool is not None:
            pause = tool.get('pause_reason') or ''
        if pause and state in ('held', 'paused'):
            rec['reason'] = pause
        elif state != rec['state']:
            rec['reason'] = ''
        changed = state != rec['state']
        rec['state'] = state
        rec['file'] = sd.file_path() or rec['file']
        if mstate not in ('stopping',):
            machine = th.get_position()
            rec['machine'] = [round(v, 4) for v in machine[:3]]
            rec['work'] = [round(v, 4) for v in self._work_pos(machine)]
        self._modal(rec, gm)
        rec['position_trusted'] = bool(self.trusted)
        self.dirty = True
        if changed or state != 'running':
            # an interruption is written at once
            self._save(eventtime)
    def _tool(self):
        for name, obj in self.printer.lookup_objects('cnc_tool'):
            return obj.get_status(None)
        return None
    def _modal(self, rec, gm):
        st = gm.get_status()
        rec['absolute'] = bool(st['absolute_coordinates'])
        rec['feed'] = round(st['speed'], 3)   # F in mm/min
        rec['speed_factor'] = round(st['speed_factor'] * 100., 1)   # M220 %
        coords = self.printer.lookup_object('cnc_coords', None)
        if coords is not None:
            cs = coords.get_status()
            rec['wcs'] = cs['active']
            rec['tool'] = cs['tool']
            rec['tool_offset'] = cs['tool_offset']
        tool = self._tool()
        if tool is not None:
            rec['material'] = tool.get('material') or ''
            rec['torch'] = tool.get('phase') or 'off'
            rec['surface_z'] = tool.get('surface_z')
            rec['safe_height'] = tool.get('safe_height')
            rec['cut_height'] = tool.get('cut_height')
    def _stopped(self, pstate):
        # Cancelled while running, held or paused (keeps the reason, e.g. a
        # lost arc before the STOP)
        if self.record['state'] in ('running', 'held', 'paused'):
            self.record['state'] = 'stopped'
        if pstate == 'error':
            self.record['state'] = 'error'
    def _finish(self, sd, pstate, mstate, eventtime):
        rec = self.record
        if rec is None:
            return
        if pstate == 'complete':
            self._remove()
            return
        # Cancelled or failed: the machine stopped where it is now
        if pstate in ('cancelled', 'standby', 'error'):
            self._stopped(pstate)
        th = self.printer.lookup_object('toolhead')
        try:
            machine = th.get_position()
            rec['machine'] = [round(v, 4) for v in machine[:3]]
            rec['work'] = [round(v, 4) for v in self._work_pos(machine)]
        except Exception:
            logging.exception("cnc_resume: final position")
        self._save(eventtime)
    # Commands and status
    cmd_CNC_RESUME_CLEAR_help = "Forget the resume point of the program"
    def cmd_CNC_RESUME_CLEAR(self, gcmd):
        if self.active:
            raise gcmd.error("A program is running")
        self._remove()
        gcmd.respond_info("Resume point cleared")
    cmd_CNC_RESUME_TRUST_help = ("Declare the current position correct "
                                 "(after setting it by hand)")
    def cmd_CNC_RESUME_TRUST(self, gcmd):
        self.trust_position()
        if self.record is not None:
            self._save()
        gcmd.respond_info("Position trusted")
    def get_status(self, eventtime=None):
        # the live record changes ten times a second: it is only reported
        # when no program runs (the host reads it with studio_resume)
        rec = dict(self.record) if self.record and not self.active else None
        return {'available': self.record is not None, 'record': rec,
                'state': (self.record or {}).get('state', ''),
                'reason': (self.record or {}).get('reason', ''),
                'position_trusted': bool(self.trusted),
                'running': bool(self.active)}

def load_config(config):
    return None
