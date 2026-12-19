# -*- coding: utf-8 -*-
# CNC mode toolhead personality: short commit horizon and its measurement
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# In print mode Klipper commits moves to the step queue up to ~1 second
# ahead of the machine. That is fine for printing but makes a feed hold,
# override or jog react slowly. CNC mode scales all of these windows by
# commit_horizon / 1.0 s. Moves inside the horizon are committed and will
# always be executed; everything after it can still be changed.
#
# The object is created by extras/machine.py when [machine] type is not
# "printer". Print mode never loads this file.

DEFAULT_PRINT_HORIZON = 1.0   # toolhead.BUFFER_TIME_HIGH
DEFAULT_PRINT_START = 0.250   # toolhead.BUFFER_TIME_START
DEFAULT_LOOKAHEAD = 0.150     # toolhead.LOOKAHEAD_FLUSH_TIME
SAMPLE_TIME = 0.050

class CncToolHead:
    def __init__(self, config, machine_type):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        self.machine_type = machine_type
        self.commit_horizon = config.getfloat(
            'commit_horizon', 0.3, minval=0.15, maxval=DEFAULT_PRINT_HORIZON)
        self.toolhead = self.motion_queuing = self.mcu = None
        # Measurement state
        self.lead_now = 0.
        self.lead_max = 0.
        self.samples = 0
        self.stall_base = 0
        self.sample_timer = None
        self.printer.register_event_handler("klippy:connect",
                                            self._handle_connect)
        self.printer.register_event_handler("klippy:ready",
                                            self._handle_ready)
        gcode = self.printer.lookup_object('gcode')
        gcode.register_command('CNC_HORIZON', self.cmd_CNC_HORIZON,
                               desc=self.cmd_CNC_HORIZON_help)
    def _handle_connect(self):
        self.toolhead = self.printer.lookup_object('toolhead')
        self.motion_queuing = self.printer.lookup_object('motion_queuing')
        self.mcu = self.printer.lookup_object('mcu')
        self.apply_horizon(self.commit_horizon)
    def _handle_ready(self):
        self.sample_timer = self.reactor.register_timer(
            self._sample, self.reactor.NOW)
    # Horizon handling
    def apply_horizon(self, horizon):
        scale = horizon / DEFAULT_PRINT_HORIZON
        self.toolhead.set_buffer_times(horizon, DEFAULT_PRINT_START * scale,
                                       DEFAULT_LOOKAHEAD * scale)
        self.motion_queuing.set_flush_times(scale)
        self.commit_horizon = horizon
        self.reset_stats()
    def reset_stats(self):
        self.lead_max = 0.
        self.samples = 0
        if self.toolhead is not None:
            self.stall_base = self.toolhead.print_stall
    # Measurement of the real commit lead (how far ahead moves are queued)
    def _sample(self, eventtime):
        th = self.toolhead
        if th is None or th.special_queuing_state:
            self.lead_now = 0.
            return eventtime + SAMPLE_TIME
        est = self.mcu.estimated_print_time(eventtime)
        lead = th.print_time - est
        if lead > 0.:
            self.lead_now = lead
            self.lead_max = max(self.lead_max, lead)
            self.samples += 1
        return eventtime + SAMPLE_TIME
    def get_stalls(self):
        if self.toolhead is None:
            return 0
        return self.toolhead.print_stall - self.stall_base
    def get_status(self, eventtime=None):
        return {
            'machine_type': self.machine_type,
            'commit_horizon': self.commit_horizon,
            'lead_now': round(self.lead_now, 4),
            'lead_max': round(self.lead_max, 4),
            'samples': self.samples,
            'stalls': self.get_stalls(),
        }
    cmd_CNC_HORIZON_help = ("Report or change the CNC commit horizon"
                            " (HORIZON=seconds, RESET=1 clears statistics)")
    def cmd_CNC_HORIZON(self, gcmd):
        horizon = gcmd.get_float('HORIZON', None, minval=0.15,
                                 maxval=DEFAULT_PRINT_HORIZON)
        if horizon is not None:
            # Only change timing while the machine is standing still
            self.toolhead.wait_moves()
            self.apply_horizon(horizon)
        elif gcmd.get_int('RESET', 0):
            self.reset_stats()
        gcmd.respond_info(
            "commit_horizon=%.3fs lead_now=%.3fs lead_max=%.3fs"
            " samples=%d stalls=%d" % (
                self.commit_horizon, self.lead_now, self.lead_max,
                self.samples, self.get_stalls()))
