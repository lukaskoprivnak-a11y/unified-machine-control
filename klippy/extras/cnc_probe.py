# -*- coding: utf-8 -*-
# CNC mode probing: G38.2 / G38.3 / G38.4 / G38.5
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# [cnc_probe]
# pin: ...                 # probe input (touch plate, floating head)
# max_speed: 1200          # [mm/min] upper limit for the F of a probe move
#
# G38.2 X/Y/Z F  probe towards the target, stop on contact, error if none
# G38.3 X/Y/Z F  same, no error without contact
# G38.4 X/Y/Z F  probe away, stop when the contact opens, error if it stays
# G38.5 X/Y/Z F  same, no error
# G31 X/Y/Z F    Mach3 probe as written by CAM posts (Fusion "Mach3
#                Plasma": G31 Z-100 F1000, then G92 Z<offset>). Works like
#                G38.2 (error without contact), but a target beyond the
#                machine travel is moved to the travel limit and F is
#                lowered to max_speed instead of an error.
#
# The target is in work coordinates (G90/G91 apply). The probe input stops
# all X/Y/Z steppers on the MCU (same mechanism as homing), so the stop
# position does not depend on host timing. The result is reported and
# kept in the status (cnc_probe.last_result) for macros and the UI.
#
# A probe is no safety function: limits and E-stop stay in hardware.
AXES = 'XYZ'

class CncProbe:
    def __init__(self, config):
        self.printer = config.get_printer()
        machine = self.printer.load_object(config, 'machine')
        if machine.motion is None:
            raise config.error("[cnc_probe] requires a CNC machine type in"
                               " [machine]")
        self.motion = machine.motion
        self.max_speed = config.getfloat('max_speed', 1200., above=0.)
        ppins = self.printer.lookup_object('pins')
        self.pin_desc = config.get('pin')
        self.mcu_endstop = ppins.setup_pin('endstop', self.pin_desc)
        self.printer.load_object(config, 'homing')
        self.last_result = {}
        self.probe_count = 0
        self.printer.register_event_handler('klippy:mcu_identify',
                                            self._handle_mcu_identify)
        gcode = self.printer.lookup_object('gcode')
        for code, desc in [('G38.2', "Probe towards target (error if no"
                                     " contact)"),
                           ('G38.3', "Probe towards target"),
                           ('G38.4', "Probe away until contact opens"
                                     " (error if it stays)"),
                           ('G38.5', "Probe away until contact opens")]:
            gcode.register_command(code, self._make_handler(code), desc=desc)
        gcode.register_command('G31', self.cmd_G31,
                               desc="Mach3 probe (as G38.2, target limited"
                                    " to the machine travel)")
        gcode.register_command('QUERY_CNC_PROBE', self.cmd_QUERY_CNC_PROBE,
                               desc="Report the state of the probe input")
    def _handle_mcu_identify(self):
        kin = self.printer.lookup_object('toolhead').get_kinematics()
        for stepper in kin.get_steppers():
            if stepper.is_active_axis('x') or stepper.is_active_axis('y') \
                    or stepper.is_active_axis('z'):
                self.mcu_endstop.add_stepper(stepper)
    def _make_handler(self, code):
        def handler(gcmd):
            self.probe(gcmd, code)
        return handler
    def _query(self):
        toolhead = self.printer.lookup_object('toolhead')
        return bool(self.mcu_endstop.query_endstop(
            toolhead.get_last_move_time()))
    def cmd_G31(self, gcmd):
        self.probe(gcmd, 'G38.2', label='G31', clamp=True)
    def probe(self, gcmd, code, label=None, clamp=False):
        label = label or code
        toward = code in ('G38.2', 'G38.3')
        must_trigger = code in ('G38.2', 'G38.4')
        toolhead = self.printer.lookup_object('toolhead')
        gcode_move = self.printer.lookup_object('gcode_move')
        homed = toolhead.get_kinematics().get_status(None)['homed_axes']
        if not all(a in homed for a in 'xyz'):
            raise gcmd.error("%s: home all axes first" % (label,))
        feed = gcmd.get_float('F', None, above=0.)
        if feed is None:
            feed = gcode_move.speed * 60.
        if feed > self.max_speed and clamp:
            gcmd.respond_info("%s: F%.0f lowered to the probe limit of %.0f"
                              " mm/min" % (label, feed, self.max_speed))
            feed = self.max_speed
        if feed > self.max_speed:
            raise gcmd.error("%s: F%.0f above the probe limit of %.0f"
                             " mm/min" % (label, feed, self.max_speed))
        # Wait until any feed hold is released, then for queued motion
        self.motion.wait_while_held()
        toolhead.wait_moves()
        gcode_move.reset_last_position()
        st = gcode_move.get_status()
        start = toolhead.get_position()
        target = list(start)
        moved = False
        for i, axis in enumerate(AXES):
            v = gcmd.get_float(axis, None)
            if v is None:
                continue
            moved = True
            if st['absolute_coordinates']:
                target[i] = v + gcode_move.base_position[i]
            else:
                target[i] = start[i] + v
        if clamp:
            # CAM probe targets (Z-100) are "far enough", not a position
            kin_st = toolhead.get_kinematics().get_status(None)
            for i in range(3):
                target[i] = min(max(target[i], kin_st['axis_minimum'][i]),
                                kin_st['axis_maximum'][i])
        # Avoid "-0.000 out of range" from float noise at the limits
        target[:3] = [round(v, 6) for v in target[:3]]
        if not moved:
            raise gcmd.error("%s needs a target (X, Y or Z)" % (label,))
        speed = feed / 60.
        # Same limit check as every other CNC move
        self.motion.check_move(start, target, speed)
        state = self._query()
        if toward and state:
            raise gcmd.error("%s: probe already in contact" % (label,))
        if not toward and not state:
            raise gcmd.error("%s: probe not in contact" % (label,))
        from . import homing as homing_mod
        hmove = homing_mod.HomingMove(self.printer,
                                      [(self.mcu_endstop, 'probe')])
        try:
            trigpos = hmove.homing_move(target, speed, probe_pos=True,
                                        triggered=toward,
                                        check_triggered=must_trigger)
        except self.printer.command_error as e:
            gcode_move.reset_last_position()
            self.last_result = {'code': label, 'success': False,
                                'error': str(e)}
            if self.printer.is_shutdown():
                raise gcmd.error("Probing failed due to printer shutdown")
            raise gcmd.error("%s: %s" % (label, str(e)))
        # Did the contact change? (probe now in contact for G38.2/3, open
        # for G38.4/5)
        success = self._query() == toward
        # Axes that did not move keep their exact coordinate, and without
        # a contact change the move ended exactly at the target (the
        # stepper based stop position is rounded to whole steps)
        end = toolhead.get_position()
        trigpos = list(trigpos)
        for i in range(3):
            if target[i] == start[i] or not success:
                end[i] = trigpos[i] = target[i]
        toolhead.set_position(end)
        gcode_move.reset_last_position()
        self.probe_count += 1
        work = gcode_move.get_status()['gcode_position']
        self.last_result = {
            'code': label, 'success': success,
            'position': [round(v, 4) for v in trigpos[:3]],
            'work_position': [round(work[i], 4) for i in range(3)]}
        if success:
            gcmd.respond_info(
                "%s contact at X%.3f Y%.3f Z%.3f (work X%.3f Y%.3f Z%.3f)"
                % ((label,) + tuple(trigpos[:3]) + tuple(work[:3])))
        else:
            gcmd.respond_info("%s: no contact change" % (label,))
    def cmd_QUERY_CNC_PROBE(self, gcmd):
        gcmd.respond_info("probe: %s" % (
            "TRIGGERED" if self._query() else "open",))
    def get_status(self, eventtime=None):
        return {'last_result': self.last_result,
                'probe_count': self.probe_count}

def load_config(config):
    return CncProbe(config)
