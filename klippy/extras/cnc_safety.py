# -*- coding: utf-8 -*-
# CNC mode safety inputs, machine buttons and ALARM state
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# [cnc_safety]
# estop_pin: ...      # E-stop sense input, checked on the MCU itself
# limit_pin: ...      # series chain of hard limit switches, on the MCU
# sample_time: 0.001  # [s] MCU sampling period of those inputs
# hold_pin: ...       # machine buttons (host side, not safety related)
# start_pin: ...
# stop_pin: ...
#
# The E-stop and limit inputs are sampled by the MCU (src/cnc_safety.c).
# When one is active the MCU shuts down by itself: steppers stop and all
# outputs (torch relay) go to their shutdown value, without waiting for
# the host. The host then shows the ALARM state; FIRMWARE_RESTART is
# refused by the MCU for as long as the input stays active, and after a
# restart the machine must be homed again.
#
# This only reports and reacts. The hardware E-stop circuit must remove
# power from the drives and the plasma source on its own.

KIND_ESTOP = 0
KIND_LIMIT = 1
CONFIG_CMD = ("config_safety_input oid=%c pin=%u pull_up=%c invert=%c"
              " kind=%c rest_ticks=%u")

# The E-STOP of the user interface and M112 stop the core with these texts
SOFT_ESTOP = ('webhooks request', 'M112')

def is_estop(reason):
    return 'E-stop' in reason or any(s in reason for s in SOFT_ESTOP)

class SafetyInput:
    def __init__(self, config, name, kind, sample_time):
        printer = config.get_printer()
        ppins = printer.lookup_object('pins')
        self.desc = config.get(name)
        self.params = ppins.lookup_pin(self.desc, can_invert=True,
                                       can_pullup=True)
        self.mcu = self.params['chip']
        self.kind = kind
        self.sample_time = sample_time
        self.oid = self.mcu.create_oid()
        self.mcu.register_config_callback(self._build_config)
        self.error = config.error
    def _build_config(self):
        if self.mcu.try_lookup_command(CONFIG_CMD) is None:
            raise self.error("[cnc_safety] MCU '%s' firmware lacks"
                             " WANT_CNC_SAFETY" % (self.mcu.get_name(),))
        self.mcu.add_config_cmd(
            "config_safety_input oid=%d pin=%s pull_up=%d invert=%d"
            " kind=%d rest_ticks=%d" % (
                self.oid, self.params['pin'], self.params['pullup'],
                self.params['invert'], self.kind,
                self.mcu.seconds_to_clock(self.sample_time)))

class CncSafety:
    def __init__(self, config):
        self.printer = config.get_printer()
        machine = self.printer.load_object(config, 'machine')
        if machine.motion is None:
            raise config.error("[cnc_safety] requires a CNC machine type in"
                               " [machine]")
        self.motion = machine.motion
        sample_time = config.getfloat('sample_time', 0.001, minval=0.0002,
                                      maxval=0.01)
        self.inputs = []
        for name, kind in [('estop_pin', KIND_ESTOP),
                           ('limit_pin', KIND_LIMIT)]:
            if config.get(name, None) is not None:
                self.inputs.append(SafetyInput(config, name, kind,
                                               sample_time))
        self.shutdown_reason = None
        self.button_count = {'hold': 0, 'start': 0, 'stop': 0}
        buttons = None
        for name in ['hold', 'start', 'stop']:
            pin = config.get(name + '_pin', None)
            if pin is None:
                continue
            if buttons is None:
                buttons = self.printer.load_object(config, 'buttons')
            buttons.register_button_push(pin, self._make_button(name))
        self.printer.register_event_handler("klippy:analyze_shutdown",
                                            self._handle_shutdown)
    def _handle_shutdown(self, msg, details):
        # MCU shutdowns carry their reason in details (E-stop, limit, ...)
        self.shutdown_reason = details.get('reason') or msg
    def _make_button(self, name):
        def callback(eventtime):
            self.button_count[name] += 1
            gcode = self.printer.lookup_object('gcode')
            if self.printer.is_shutdown():
                return
            if name == 'hold':
                msg = self.motion.request_hold()
            elif name == 'stop':
                msg = self.motion.request_stop()
            elif self.motion.hold_requested:
                msg = self.motion.request_resume()
            else:
                msg = "Cycle start: nothing to resume"
            gcode.respond_info("%s button: %s" % (name, msg))
        return callback
    def get_alarm(self):
        if self.printer.is_shutdown():
            reason = self.shutdown_reason or "shutdown"
            state = 'estop' if is_estop(reason) else 'alarm'
            return state, reason
        toolhead = self.printer.lookup_object('toolhead', None)
        if toolhead is not None:
            homed = toolhead.get_kinematics().get_status(None)['homed_axes']
            if not all(a in homed for a in 'xyz'):
                return 'needs_homing', "Home all axes"
        return 'ready', None
    def get_status(self, eventtime=None):
        state, reason = self.get_alarm()
        return {'state': state, 'reason': reason,
                'estop_pin': any(i.kind == KIND_ESTOP for i in self.inputs),
                'limit_pin': any(i.kind == KIND_LIMIT for i in self.inputs),
                'buttons': dict(self.button_count)}

def load_config(config):
    return CncSafety(config)
