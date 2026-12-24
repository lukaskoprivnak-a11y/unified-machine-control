# -*- coding: utf-8 -*-
# CNC mode jogging: step jog and continuous jog with keep-alive
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Step jog moves an axis by a fixed distance (0.1 / 1 / 10 mm buttons).
# Continuous jog moves towards the axis limit for as long as the client
# keeps sending keep-alive messages; if they stop (lost connection, frozen
# browser, released button) the jog stops by itself after jog_timeout.
# Both refuse targets outside the machine limits and only run while the
# machine is homed and idle. Stopping uses the same replanned smooth stop
# as a feed hold.

WATCHDOG_TIME = 0.050
AXES = 'XYZ'

class CncJog:
    def __init__(self, config, cnc_motion):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        self.motion = cnc_motion
        self.jog_speed = config.getfloat('jog_speed', 20., above=0.)
        self.jog_timeout = config.getfloat('jog_timeout', 0.5, minval=0.1,
                                           maxval=5.)
        self.toolhead = None
        # Continuous jog state
        self.jogging = False
        self.jog_axis = None
        self.jog_dir = 0
        self.last_keepalive = 0.
        self.stop_reason = ''
        self.watchdog = None
        gcode = self.printer.lookup_object('gcode')
        for cmd in ['CNC_JOG', 'CNC_JOG_START', 'CNC_JOG_KEEPALIVE',
                    'CNC_JOG_STOP']:
            gcode.register_command(cmd, getattr(self, 'cmd_' + cmd),
                                   desc=getattr(self, 'cmd_' + cmd + '_help'))
        # Continuous jog control must not wait for the G-code mutex
        cnc_motion.register_realtime_params('CNC_JOG_START',
                                            self.cmd_CNC_JOG_START)
        cnc_motion.register_realtime_params('CNC_JOG_KEEPALIVE',
                                            self.cmd_CNC_JOG_KEEPALIVE)
        cnc_motion.register_realtime_params('CNC_JOG_STOP',
                                            self.cmd_CNC_JOG_STOP)
        webhooks = self.printer.lookup_object('webhooks')
        webhooks.register_endpoint('cnc/jog_start', self._handle_web_start)
        webhooks.register_endpoint('cnc/jog_keepalive',
                                   self._handle_web_keepalive)
        webhooks.register_endpoint('cnc/jog_stop', self._handle_web_stop)
        webhooks.register_endpoint('cnc/jog_step', self._handle_web_step)
        self.printer.register_event_handler("klippy:connect",
                                            self._handle_connect)
        self.printer.register_event_handler("klippy:shutdown",
                                            self._handle_shutdown)
    def _handle_connect(self):
        self.toolhead = self.printer.lookup_object('toolhead')
        self.watchdog = self.reactor.register_timer(self._check_keepalive)
    def _handle_shutdown(self):
        self.jogging = False
    # Checks
    def _limits(self):
        kin = self.toolhead.get_kinematics()
        st = kin.get_status(self.reactor.monotonic())
        return st['axis_minimum'], st['axis_maximum'], st['homed_axes']
    def _check_allowed(self, axes):
        eventtime = self.reactor.monotonic()
        state = self.motion.get_state(eventtime)
        # A previous step jog may still be decelerating ('run'); new jogs
        # queue behind it. Program moves, holds and stops block jogging.
        if (state not in ('idle', 'run') or self.motion.active_moves
                or self.motion.refeed):
            raise self.printer.command_error(
                "Jog not allowed while machine is '%s'" % (state,))
        sd = self.printer.lookup_object('virtual_sdcard', None)
        if sd is not None and sd.current_file is not None:
            raise self.printer.command_error(
                "Jog not allowed while a program is loaded")
        for _, extra in self.printer.lookup_objects('cnc_axis'):
            if extra.is_moving():
                raise self.printer.command_error(
                    "Jog not allowed while axis %s moves" % (extra.label,))
        homed = self._limits()[2]
        for axis in axes:
            if axis.lower() not in homed:
                raise self.printer.command_error(
                    "Axis %s must be homed before jogging" % (axis,))
    def _check_target(self, target):
        amin, amax, homed = self._limits()
        for i, axis in enumerate(AXES):
            if target[i] < amin[i] - 1e-9 or target[i] > amax[i] + 1e-9:
                raise self.printer.command_error(
                    "Jog target %s=%.3f outside limits %.3f..%.3f" % (
                        axis, target[i], amin[i], amax[i]))
    def _get_speed(self, gcmd):
        max_v = self.toolhead.get_max_velocity()[0]
        speed = gcmd.get_float('F', self.jog_speed * 60., above=0.) / 60.
        return min(speed, max_v)
    # Step jog
    def jog_step(self, deltas, speed):
        axes = [a for a in AXES if deltas.get(a)]
        if not axes:
            return
        self._check_allowed(axes)
        pos = self.toolhead.get_position()
        target = list(pos)
        for i, axis in enumerate(AXES):
            target[i] += deltas.get(axis, 0.)
        self._check_target(target)
        self.motion.run_jog(target, speed)
    cmd_CNC_JOG_help = "Step jog, e.g. CNC_JOG X=1 or CNC_JOG Z=-0.1 F=600"
    def cmd_CNC_JOG(self, gcmd):
        deltas = {}
        for axis in AXES:
            v = gcmd.get_float(axis, None)
            if v is not None:
                deltas[axis] = v
        self.jog_step(deltas, self._get_speed(gcmd))
    # Continuous jog
    def jog_start(self, axis, direction, speed):
        axis = axis.upper()
        if axis not in AXES or direction not in (-1, 1):
            raise self.printer.command_error("Invalid jog axis/direction")
        if self.jogging:
            if axis == self.jog_axis and direction == self.jog_dir:
                self.keepalive()
                return "Jog keep-alive"
            raise self.printer.command_error("Another jog is active")
        self._check_allowed([axis])
        amin, amax, homed = self._limits()
        idx = AXES.index(axis)
        target = self.toolhead.get_position()
        target[idx] = amax[idx] if direction > 0 else amin[idx]
        if abs(target[idx] - self.toolhead.get_position()[idx]) < 1e-6:
            raise self.printer.command_error(
                "Axis %s already at its limit" % (axis,))
        self.jogging = True
        self.jog_axis = axis
        self.jog_dir = direction
        self.stop_reason = ''
        self.last_keepalive = self.reactor.monotonic()
        self.reactor.update_timer(self.watchdog, self.reactor.NOW)
        def worker(eventtime):
            try:
                self.motion.run_jog(target, speed)
            except self.printer.command_error as e:
                self.stop_reason = str(e)
            finally:
                if not self.stop_reason:
                    self.stop_reason = 'limit reached'
                self.jogging = False
        self.reactor.register_callback(worker)
        return "Jog %s%s started" % (axis, '+' if direction > 0 else '-')
    def keepalive(self):
        if self.jogging:
            self.last_keepalive = self.reactor.monotonic()
    def jog_stop(self, reason='stopped'):
        if not self.jogging:
            return "No jog active"
        self.stop_reason = reason
        self.motion.request_stop(kind='jog')
        return "Jog stop (%s)" % (reason,)
    def _check_keepalive(self, eventtime):
        if not self.jogging:
            return self.reactor.NEVER
        if eventtime - self.last_keepalive > self.jog_timeout:
            self.jog_stop('keep-alive timeout')
            self.printer.lookup_object('gcode').respond_info(
                "Jog stopped: keep-alive timeout")
            return self.reactor.NEVER
        return eventtime + WATCHDOG_TIME
    cmd_CNC_JOG_START_help = ("Continuous jog: CNC_JOG_START AXIS=X DIR=1"
                              " [F=mm/min], needs CNC_JOG_KEEPALIVE")
    def cmd_CNC_JOG_START(self, gcmd):
        axis = gcmd.get('AXIS')
        direction = gcmd.get_int('DIR')
        gcmd.respond_info(self.jog_start(axis, direction,
                                         self._get_speed(gcmd)))
    cmd_CNC_JOG_KEEPALIVE_help = "Keep a continuous jog running"
    def cmd_CNC_JOG_KEEPALIVE(self, gcmd):
        self.keepalive()
    cmd_CNC_JOG_STOP_help = "Stop a continuous jog"
    def cmd_CNC_JOG_STOP(self, gcmd):
        gcmd.respond_info(self.jog_stop())
    # Webhooks
    def _handle_web_start(self, web_request):
        axis = web_request.get_str('axis')
        direction = web_request.get_int('direction')
        speed = web_request.get_float('speed', self.jog_speed)
        speed = min(speed, self.toolhead.get_max_velocity()[0])
        web_request.send({'result': self.jog_start(axis, direction, speed)})
    def _handle_web_keepalive(self, web_request):
        self.keepalive()
        web_request.send({'jogging': self.jogging})
    def _handle_web_stop(self, web_request):
        web_request.send({'result': self.jog_stop()})
    def _handle_web_step(self, web_request):
        axis = web_request.get_str('axis').upper()
        dist = web_request.get_float('distance')
        speed = web_request.get_float('speed', self.jog_speed)
        speed = min(speed, self.toolhead.get_max_velocity()[0])
        self.jog_step({axis: dist}, speed)
        web_request.send({})
    def get_status(self, eventtime=None):
        return {
            'active': self.jogging,
            'axis': self.jog_axis if self.jogging else None,
            'direction': self.jog_dir if self.jogging else 0,
            'last_stop_reason': self.stop_reason,
        }
