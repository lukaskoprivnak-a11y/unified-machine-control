# -*- coding: utf-8 -*-
# CNC mode coolant: mist (M7), flood (M8), off (M9)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# [cnc_coolant]
# mist_pin: ...      # optional output for M7 (mist / air blast)
# flood_pin: ...     # optional output for M8 (flood pump)
# off_on_hold: False # also switch off during a feed hold (back on at resume)
#
# M7 / M8 switch on (both may be on), M9 switches both off. Each waits
# for the queued motion first. Cycle stop, an error and a shutdown switch
# the outputs off (MCU shutdown value 0).
OUTPUT_MIN_TIME = 0.100

class CncCoolant:
    def __init__(self, config):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        machine = self.printer.load_object(config, 'machine')
        if machine.motion is None:
            raise config.error("[cnc_coolant] requires a CNC machine type in"
                               " [machine]")
        ppins = self.printer.lookup_object('pins')
        self.pins = {}
        for name, opt in (('mist', 'mist_pin'), ('flood', 'flood_pin')):
            desc = config.get(opt, None)
            if desc is None:
                continue
            pin = ppins.setup_pin('digital_out', desc)
            pin.setup_max_duration(0.)
            pin.setup_start_value(0, 0)
            self.pins[name] = pin
        if not self.pins:
            raise config.error("[cnc_coolant] needs mist_pin and/or"
                               " flood_pin")
        self.off_on_hold = config.getboolean('off_on_hold', False)
        self.mcu = list(self.pins.values())[0].get_mcu()
        self.state = {name: 0 for name in self.pins}
        self.held_state = None
        self.last_out_time = 0.
        self.printer.register_event_handler("cnc:cycle_stop",
                                            self._handle_cycle_stop)
        self.printer.register_event_handler("cnc:feed_hold",
                                            self._handle_hold)
        self.printer.register_event_handler("cnc:feed_resume",
                                            self._handle_resume)
        self.printer.register_event_handler("klippy:shutdown",
                                            self._handle_shutdown)
        gcode = self.printer.lookup_object('gcode')
        for cmd in ('M7', 'M8', 'M9'):
            gcode.register_command(cmd, getattr(self, 'cmd_' + cmd),
                                   desc=getattr(self, 'cmd_%s_help' % cmd))
    def _set(self, name, value):
        if name not in self.pins or self.state[name] == value:
            return
        est = self.mcu.estimated_print_time(self.reactor.monotonic())
        t = max(est + OUTPUT_MIN_TIME, self.last_out_time + OUTPUT_MIN_TIME)
        self.pins[name].set_digital(t, value)
        self.last_out_time = t
        self.state[name] = value
    def _all_off(self):
        for name in self.pins:
            self._set(name, 0)
    def _wait(self):
        self.printer.lookup_object('toolhead').wait_moves()
    # Events
    def _handle_cycle_stop(self):
        self.held_state = None
        self._all_off()
    def _handle_hold(self):
        if self.off_on_hold and any(self.state.values()):
            self.held_state = dict(self.state)
            self._all_off()
    def _handle_resume(self):
        if self.held_state is not None:
            for name, v in self.held_state.items():
                self._set(name, v)
            self.held_state = None
    def _handle_shutdown(self):
        self.state = {name: 0 for name in self.pins}
        self.held_state = None
    # Commands
    def _need(self, gcmd, name, code):
        if name not in self.pins:
            raise gcmd.error("%s: no %s output (%s_pin) in [cnc_coolant]"
                             % (code, name, name))
    cmd_M7_help = "Coolant mist on"
    def cmd_M7(self, gcmd):
        self._need(gcmd, 'mist', 'M7')
        self._wait()
        self._set('mist', 1)
    cmd_M8_help = "Coolant flood on"
    def cmd_M8(self, gcmd):
        self._need(gcmd, 'flood', 'M8')
        self._wait()
        self._set('flood', 1)
    cmd_M9_help = "Coolant off"
    def cmd_M9(self, gcmd):
        self._wait()
        self.held_state = None
        self._all_off()
    def get_status(self, eventtime=None):
        return {'mist': bool(self.state.get('mist', 0)),
                'flood': bool(self.state.get('flood', 0)),
                'has_mist': 'mist' in self.pins,
                'has_flood': 'flood' in self.pins}

def load_config(config):
    return CncCoolant(config)
