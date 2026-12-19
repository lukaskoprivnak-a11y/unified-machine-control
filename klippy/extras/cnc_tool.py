# -*- coding: utf-8 -*-
# CNC mode tool: plasma torch switched by a relay, with arc OK input
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# [cnc_tool torch]
# driver: relay           # only driver so far (spindle, laser later)
# pin: ...                # relay output, always off on MCU shutdown
# arc_ok_pin: ...         # optional input from the plasma source
#
# M3 (optionally moves to pierce_height) switches the relay on, waits for
# arc OK (error and torch off if it does not come within arc_ok_timeout),
# waits pierce_delay and (optionally) moves to cut_height. M5 waits for the
# motion to finish and switches the relay off.
#
# The torch is switched off on every feed hold, cycle stop, error and
# shutdown. A lost arc while cutting starts a feed hold. When a hold is
# released during a cut the torch relights (with arc OK and pierce delay)
# before the motion continues.
#
# SET_CNC_TOOL TOOL=<name> [PIERCE_DELAY=] [PIERCE_HEIGHT=] [CUT_HEIGHT=]
# [CUT_HEIGHT_FEED=] [MATERIAL="<text>"] changes the cut parameters at
# run time (material selection from the interface); refused while the
# torch is on. A height of -1 disables that Z move.
#
# M3/M5 wait for all queued motion first, so a relay event is never
# scheduled in the future where a feed hold could cut the motion short;
# switching off at a hold is then always the latest event on the pin.
#
# This is no safety function: the hardware E-stop must cut the relay
# (and the plasma source) without any software involved.
import logging
from .cnc_motion import CycleStop

RELAY_MIN_TIME = 0.100
ARC_POLL_TIME = 0.010

class CncTool:
    def __init__(self, config):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        self.name = config.get_name().split()[-1]
        machine = self.printer.load_object(config, 'machine')
        if machine.motion is None:
            raise config.error("[%s] requires a CNC machine type in"
                               " [machine]" % (config.get_name(),))
        self.motion = machine.motion
        self.driver = config.getchoice('driver', {'relay': 'relay'},
                                       'relay')
        ppins = self.printer.lookup_object('pins')
        self.mcu_pin = ppins.setup_pin('digital_out', config.get('pin'))
        self.mcu_pin.setup_max_duration(0.)
        self.mcu_pin.setup_start_value(0, 0)
        self.mcu = self.mcu_pin.get_mcu()
        self.arc_ok_pin = config.get('arc_ok_pin', None)
        self.arc_ok_timeout = config.getfloat('arc_ok_timeout', 3.,
                                              above=0., maxval=30.)
        self.pierce_delay = config.getfloat('pierce_delay', 0.5, minval=0.,
                                            maxval=10.)
        self.pierce_height = config.getfloat('pierce_height', None,
                                             minval=0.)
        self.cut_height = config.getfloat('cut_height', None, minval=0.)
        self.cut_height_feed = config.getfloat('cut_height_feed', 600.,
                                               above=0.)
        self.material = ''
        # State
        self.output = 0
        self.last_out_time = 0.
        self.arc_ok = False
        self.phase = 'off'      # off, igniting, piercing, cutting, held
        self.program_on = False # M3 active (torch should burn)
        self.needs_relight = False
        self.pierce_count = self.arc_lost_count = 0
        self.last_error = ''
        self.batch = bool(self.printer.get_start_args().get('debugoutput'))
        if self.arc_ok_pin is not None:
            buttons = self.printer.load_object(config, 'buttons')
            buttons.register_buttons([self.arc_ok_pin], self._arc_ok_event)
        self.motion.register_pre_move_hook(self._pre_move)
        self.printer.register_event_handler("cnc:feed_hold",
                                            self._handle_hold)
        self.printer.register_event_handler("cnc:cycle_stop",
                                            self._handle_cycle_stop)
        self.printer.register_event_handler("klippy:shutdown",
                                            self._handle_shutdown)
        gcode = self.printer.lookup_object('gcode')
        gcode.register_command('M3', self.cmd_M3, desc=self.cmd_M3_help)
        gcode.register_command('M5', self.cmd_M5, desc=self.cmd_M5_help)
        gcode.register_mux_command('SET_CNC_TOOL', 'TOOL', self.name,
                                   self.cmd_SET_CNC_TOOL,
                                   desc=self.cmd_SET_CNC_TOOL_help)
    # Relay output
    def _set_output(self, value):
        if value == self.output:
            return
        est = self.mcu.estimated_print_time(self.reactor.monotonic())
        print_time = max(est + RELAY_MIN_TIME,
                         self.last_out_time + RELAY_MIN_TIME)
        self.mcu_pin.set_digital(print_time, value)
        self.last_out_time = print_time
        self.output = value
        self.printer.send_event("cnc:tool_state", self.name, value)
        return print_time
    def _torch_off(self):
        self._set_output(0)
        if self.phase != 'held':
            self.phase = 'off'
    # Arc OK
    def _arc_ok_event(self, eventtime, state):
        self.arc_ok = bool(state)
        if not state and self.output and self.phase == 'cutting':
            self.arc_lost_count += 1
            self.last_error = "Arc lost"
            gcode = self.printer.lookup_object('gcode')
            gcode.respond_info("Arc lost - feed hold")
            self.motion.request_hold()
    def _wait_arc_ok(self, start_time):
        # Returns True (arc OK), False (timeout) or 'held'
        if self.arc_ok_pin is None or self.batch:
            return True
        eventtime = self.reactor.monotonic()
        # Count the timeout from the moment the relay really switches
        est = self.mcu.estimated_print_time(eventtime)
        end = eventtime + max(0., start_time - est) + self.arc_ok_timeout
        while eventtime < end:
            if self.arc_ok:
                return True
            if self.motion.hold_requested:
                return 'held'
            if self.printer.is_shutdown():
                raise self.printer.command_error("Shutdown while igniting")
            eventtime = self.reactor.pause(eventtime + ARC_POLL_TIME)
        return False
    def _ignite(self):
        toolhead = self.printer.lookup_object('toolhead')
        while True:
            toolhead.wait_moves()
            self.motion.wait_while_held()
            self.phase = 'igniting'
            start = self._set_output(1)
            res = self._wait_arc_ok(start or 0.)
            if res == 'held':
                # The hold switched the torch off: try again on resume
                continue
            if not res:
                self._torch_off()
                self.program_on = False
                self.last_error = ("Arc OK not received within %.1f s"
                                   % (self.arc_ok_timeout,))
                raise self.printer.command_error(self.last_error)
            self.pierce_count += 1
            self.needs_relight = False
            self.phase = 'piercing'
            if self.pierce_delay:
                toolhead.dwell(self.pierce_delay)
            self.phase = 'cutting'
            return
    def _move_z(self, z, feed=None):
        gcode = self.printer.lookup_object('gcode')
        move = 'G0 Z%.3f' % (z,) if feed is None else 'G1 Z%.3f F%.1f' % (
            z, feed)
        gcode.run_script_from_command(
            "SAVE_GCODE_STATE NAME=_cnc_tool\nG90\n%s\n"
            "RESTORE_GCODE_STATE NAME=_cnc_tool" % (move,))
    # Relight after a feed hold (runs before every segment)
    def _pre_move(self):
        if not self.needs_relight or self.motion.hold_requested:
            return
        self.needs_relight = False
        gcode = self.printer.lookup_object('gcode')
        gcode.respond_info("Relighting torch")
        self._ignite()
    # Events
    def _handle_hold(self):
        if self.output or self.phase in ('igniting', 'piercing', 'cutting'):
            self._set_output(0)
            if self.program_on:
                self.needs_relight = True
            self.phase = 'held'
    def _handle_cycle_stop(self):
        self._set_output(0)
        self.program_on = self.needs_relight = False
        self.phase = 'off'
    def _handle_shutdown(self):
        # The MCU switches the relay off by itself (shutdown value 0)
        self.output = 0
        self.program_on = self.needs_relight = False
        self.phase = 'off'
    # Commands
    cmd_M3_help = "Torch on (pierce height, arc OK, pierce delay)"
    def cmd_M3(self, gcmd):
        if self.program_on and self.output:
            return
        self.program_on = True
        self.needs_relight = False
        try:
            if self.pierce_height is not None:
                self._move_z(self.pierce_height)
            self._ignite()
            if self.cut_height is not None:
                self._move_z(self.cut_height, self.cut_height_feed)
        except CycleStop:
            self._handle_cycle_stop()
        except self.printer.command_error:
            self._torch_off()
            self.program_on = False
            raise
    cmd_M5_help = "Torch off"
    def cmd_M5(self, gcmd):
        toolhead = self.printer.lookup_object('toolhead')
        toolhead.wait_moves()
        self.program_on = self.needs_relight = False
        self._set_output(0)
        self.phase = 'off'
    cmd_SET_CNC_TOOL_help = "Set cut parameters (material) of a CNC tool"
    def cmd_SET_CNC_TOOL(self, gcmd):
        if self.output or self.program_on:
            raise gcmd.error("SET_CNC_TOOL: not while the torch is on")
        def height(name, cur):
            v = gcmd.get_float(name, -2. if cur is None else cur,
                               minval=-1.)
            if v == -2.:
                return None
            return None if v < 0. else v
        delay = gcmd.get_float('PIERCE_DELAY', self.pierce_delay, minval=0.,
                               maxval=10.)
        pierce = height('PIERCE_HEIGHT', self.pierce_height)
        cut = height('CUT_HEIGHT', self.cut_height)
        feed = gcmd.get_float('CUT_HEIGHT_FEED', self.cut_height_feed,
                              above=0.)
        if pierce is not None or cut is not None:
            # The Z targets must lie inside the travel of the work Z0
            for v in (pierce, cut):
                if v is not None and v > 100.:
                    raise gcmd.error("SET_CNC_TOOL: height %.1f above 100 mm"
                                     % (v,))
        self.pierce_delay = delay
        self.pierce_height = pierce
        self.cut_height = cut
        self.cut_height_feed = feed
        self.material = gcmd.get('MATERIAL', self.material)[:64]
        gcmd.respond_info(
            "Tool %s: pierce delay %.2f s, pierce height %s, cut height %s"
            "%s" % (self.name, delay,
                    '-' if pierce is None else '%.2f' % pierce,
                    '-' if cut is None else '%.2f' % cut,
                    ', material ' + self.material if self.material else ''))
    def get_status(self, eventtime=None):
        return {'driver': self.driver, 'output': self.output,
                'pierce_delay': self.pierce_delay,
                'pierce_height': self.pierce_height,
                'cut_height': self.cut_height,
                'cut_height_feed': self.cut_height_feed,
                'material': self.material,
                'arc_ok': self.arc_ok, 'phase': self.phase,
                'program_on': self.program_on,
                'pierce_count': self.pierce_count,
                'arc_lost_count': self.arc_lost_count,
                'last_error': self.last_error}

def load_config_prefix(config):
    return CncTool(config)
