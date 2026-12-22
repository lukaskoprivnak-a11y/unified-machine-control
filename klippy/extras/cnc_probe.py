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
# The input must be verified once before the first probe move (again after
# a change of the pin): pressed and released by hand while the machine
# stands (Studio: Probing -> Verify the input, or QUERY_CNC_PROBE VERIFY=1
# before, during and after the contact). A disconnected or inverted switch
# would otherwise let the head run into the sheet. The result is kept in
# cnc_probe_input.json next to the configuration.
#
# A feed hold or a cycle stop ends a probe move at once. A G38.2 / G31
# downwards that found nothing switches the torch off and lifts the head
# before the error is reported.
#
# A probe is no safety function: limits and E-stop stay in hardware.
import json, logging, os
from .cnc_stop import CycleStop
from .cnc_text import bi, parts, wrap

AXES = 'XYZ'

# The probe input for one move, with a way to end the move from the host
# (the step queue of a probe move reaches only a fraction of a second ahead)
class AbortableEndstop:
    def __init__(self, mcu_endstop):
        self._endstop = mcu_endstop
        self._completion = None
        self.aborted = False
    def __getattr__(self, name):
        return getattr(self._endstop, name)
    def home_start(self, *args, **kwargs):
        self._completion = self._endstop.home_start(*args, **kwargs)
        if self.aborted:
            self._completion.complete(True)
        return self._completion
    def abort(self):
        self.aborted = True
        if self._completion is not None and not self._completion.test():
            self._completion.complete(True)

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
        # Input check: 0 = wait for open, 1 = for contact, 2 = open again,
        # 3 = verified
        start_args = self.printer.get_start_args()
        self.input_file = os.path.join(os.path.dirname(os.path.abspath(
            start_args.get('config_file', 'printer.cfg'))),
            'cnc_probe_input.json')
        self.input_state = None
        # Batch mode (klippy -o, tests) has no inputs and stores nothing
        self.batch = start_args.get('debugoutput') is not None
        self.verify_step = 3 if self.batch or self._load_verified() else 0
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
        webhooks = self.printer.lookup_object('webhooks')
        webhooks.register_endpoint('cnc/probe_check', self._handle_check)
    # Check of the input by hand, without any move
    def _load_verified(self):
        try:
            with open(self.input_file, 'r') as f:
                return json.load(f).get('pin') == self.pin_desc
        except (IOError, OSError, ValueError, AttributeError):
            return False
    def _store_verified(self):
        try:
            with open(self.input_file + '.tmp', 'w') as f:
                json.dump({'pin': self.pin_desc}, f)
                f.write('\n')
            os.rename(self.input_file + '.tmp', self.input_file)
        except (IOError, OSError):
            logging.exception("cnc_probe: unable to write %s",
                              self.input_file)
    def _forget_verified(self):
        try:
            os.remove(self.input_file)
        except (IOError, OSError):
            pass
    def _check_step(self):
        self.input_state = self._query()
        if self.verify_step < 3 and self.input_state == (
                self.verify_step == 1):
            self.verify_step += 1
            if self.verify_step == 3:
                self._store_verified()
                logging.info("cnc_probe: input %s verified", self.pin_desc)
    def _handle_check(self, web_request):
        # One look at the input; restart=1 begins the check again. The
        # lock keeps it away from a running command
        sd = self.printer.lookup_object('virtual_sdcard', None)
        if sd is not None and sd.is_active():
            raise web_request.error(bi(
                "Vstup sondy sa počas behu programu neoveruje.",
                "The probe input is not checked while a program runs."))
        with self.printer.lookup_object('gcode').get_mutex():
            if web_request.get_int('restart', 0) and not self.batch:
                self.verify_step = 0
                self._forget_verified()
            self._check_step()
        web_request.send({'contact': self.input_state,
                          'step': self.verify_step})
    def check_input(self):
        if self.verify_step < 3:
            raise self.printer.command_error(bi(
                "Vstup sondy nie je overený, sondovanie sa nespustí. Otvor"
                " Sondovanie, ťukni na Overiť vstup a stlač snímač rukou.",
                "The probe input is not verified, no probe move. Open"
                " Probing, tap Verify the input and press the switch by"
                " hand."))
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
        try:
            self._probe_command(gcmd, code, label or code, clamp)
        except self.printer.command_error:
            # A macro like TOUCH_OFF (G91, probe, restore) ends here and
            # never gets to its restore: the next G0 must not be relative
            if any(getattr(m, 'in_script', False) for _, m in
                   self.printer.lookup_objects('gcode_macro')):
                self.printer.lookup_object('gcode_move').absolute_coord = True
            raise
    def _probe_command(self, gcmd, code, label, clamp):
        toolhead = self.printer.lookup_object('toolhead')
        gcode_move = self.printer.lookup_object('gcode_move')
        self._check_ready(label)
        feed = gcmd.get_float('F', None, above=0.)
        if feed is None:
            feed = gcode_move.speed * 60.
        if feed > self.max_speed and clamp:
            gcmd.respond_info("%s: F%.0f lowered to the probe limit of %.0f"
                              " mm/min" % (label, feed, self.max_speed))
            feed = self.max_speed
        try:
            # Wait until any feed hold is released, then for queued motion
            self.motion.wait_while_held()
            self.motion.wait_moves()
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
            if not moved:
                raise gcmd.error(bi(
                    "%s potrebuje cieľ (X, Y alebo Z)" % (label,),
                    "%s needs a target (X, Y or Z)" % (label,)))
            self.run(label, code, target, feed)
        except CycleStop:
            # An error and not a silent return: a macro must not go on (a
            # G92 after the probe would set a wrong zero)
            raise gcmd.error(self.stop_message())
    def stop_message(self):
        return bi("Sondovanie zrušené tlačidlom STOP.",
                  "Probing cancelled by a cycle stop.")
    def probe_down(self, dist, feed):
        # Touch straight down for other modules: returns last_result, raises
        # command_error or CycleStop
        self._check_ready('G38.2')
        self.motion.wait_while_held()
        self.motion.wait_moves()
        toolhead = self.printer.lookup_object('toolhead')
        target = toolhead.get_position()
        target[2] -= dist
        self.run('G38.2', 'G38.2', target, feed)
        return self.last_result
    def _check_ready(self, label):
        toolhead = self.printer.lookup_object('toolhead')
        homed = toolhead.get_kinematics().get_status(None)['homed_axes']
        if not all(a in homed for a in 'xyz'):
            raise self.printer.command_error(bi(
                "Najprv referuj všetky osi, potom sonduj.",
                "%s: home all axes first" % (label,)))
        self.check_input()
    def run(self, label, code, target, feed):
        # The probe move to a machine position. A feed hold stops it at once
        # (it is no planned path, so it does not decelerate) and it goes on
        # to the same target after the resume; a cycle stop ends it with
        # CycleStop. After a touch down that found nothing the head is
        # lifted, it must not stay pressed into the table.
        command_error = self.printer.command_error
        if feed > self.max_speed:
            raise command_error(bi(
                "Rýchlosť sondovania F%.0f je nad limitom %.0f mm/min."
                % (feed, self.max_speed),
                "%s: F%.0f above the probe limit of %.0f mm/min"
                % (label, feed, self.max_speed)))
        toolhead = self.printer.lookup_object('toolhead')
        gcode_move = self.printer.lookup_object('gcode_move')
        start = toolhead.get_position()
        # Avoid "-0.000 out of range" from float noise at the limits
        target = [round(v, 6) for v in target[:3]] + list(target[3:])
        self.motion.active_moves += 1
        try:
            while not self._run_once(label, code, target, feed / 60.):
                self.motion.wait_while_held()
        except command_error as e:
            if (getattr(e, 'no_contact', False) and target[2] < start[2]
                    and not self.printer.is_shutdown()):
                self._lift_after_miss(start[2])
            raise
        finally:
            self.motion.active_moves -= 1
            gcode_move.reset_last_position()
    def _run_once(self, label, code, target, speed):
        # Returns False when a feed hold interrupted the move
        command_error = self.printer.command_error
        toward = code in ('G38.2', 'G38.3')
        must_trigger = code in ('G38.2', 'G38.4')
        toolhead = self.printer.lookup_object('toolhead')
        gcode_move = self.printer.lookup_object('gcode_move')
        start = toolhead.get_position()
        # Same limit check as every other CNC move
        try:
            self.motion.check_move(start, target, speed)
        except command_error as e:
            raise command_error(wrap(
                "Sondovanie by išlo mimo rozsahu stroja (%s)", label + ": %s",
                e))
        state = self._query()
        if toward and state:
            raise command_error(bi(
                "Sonda je už v dotyku. Zdvihni hlavu alebo skontroluj"
                " zapojenie snímača.",
                "%s: probe already in contact" % (label,)))
        if not toward and not state:
            raise command_error(bi(
                "Sonda nie je v dotyku, nie je odkiaľ odísť.",
                "%s: probe not in contact" % (label,)))
        from . import homing as homing_mod
        endstop = AbortableEndstop(self.mcu_endstop)
        hmove = homing_mod.HomingMove(self.printer, [(endstop, 'probe')])
        if self.motion.hold_requested:
            return False
        self.motion.probing = endstop
        try:
            trigpos = hmove.homing_move(target, speed, probe_pos=True,
                                        triggered=toward,
                                        check_triggered=must_trigger)
        except command_error as e:
            gcode_move.reset_last_position()
            no_trigger = 'No trigger' in str(e)
            if (endstop.aborted and no_trigger
                    and not self.printer.is_shutdown()):
                return False
            self.last_result = {'code': label, 'success': False,
                                'error': str(e)}
            if self.printer.is_shutdown():
                raise command_error(bi(
                    "Sondovanie zlyhalo, jadro sa zastavilo.",
                    "Probing failed due to printer shutdown"))
            err = command_error(self._move_error(label, toward, e))
            # Anything else is a fault of a board or a drive: no more moves
            err.no_contact = no_trigger and toward
            err.fault = not no_trigger
            raise err
        finally:
            self.motion.probing = None
        # Did the contact change? (probe now in contact for G38.2/3, open
        # for G38.4/5)
        success = self._query() == toward
        if endstop.aborted and not success:
            gcode_move.reset_last_position()
            return False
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
        respond_info = self.printer.lookup_object('gcode').respond_info
        if success:
            respond_info(
                "%s contact at X%.3f Y%.3f Z%.3f (work X%.3f Y%.3f Z%.3f)"
                % ((label,) + tuple(trigpos[:3]) + tuple(work[:3])))
        else:
            respond_info("%s: no contact change" % (label,))
        return True
    def _lift_after_miss(self, start_z):
        # Torch off and up: to where the touch began, or to the safe height
        # of the torch if that is higher
        try:
            z = start_z
            for _, tool in self.printer.lookup_objects('cnc_tool'):
                z = max(z, tool.note_touch_failed())
            self.motion.lift_to(z)
        except self.printer.command_error:
            logging.exception("cnc_probe: lift after a missed touch failed")
    def _move_error(self, label, toward, e):
        en = "%s: %s" % (label, parts(e)[1])
        if 'No trigger' not in en:
            return wrap("Sondovanie zlyhalo: %s", label + ": %s", e)
        if toward:
            return bi("Sonda sa nedotkla plechu na celej dráhe. Skontroluj"
                      " plech, výšku hlavy a zapojenie snímača.", en)
        return bi("Kontakt sondy sa na celej dráhe nerozopol. Skontroluj"
                  " snímač a jeho zapojenie.", en)
    def cmd_QUERY_CNC_PROBE(self, gcmd):
        if gcmd.get_int('VERIFY', 0, minval=0, maxval=1):
            self._check_step()
            gcmd.respond_info("probe input: %s" % (
                "verified" if self.verify_step == 3 else
                ("waiting for an open contact", "press the switch",
                 "release the switch")[self.verify_step],))
        gcmd.respond_info("probe: %s" % (
            "TRIGGERED" if self._query() else "open",))
    def get_status(self, eventtime=None):
        return {'last_result': self.last_result,
                'probe_count': self.probe_count,
                'input_verified': self.verify_step == 3}

def load_config(config):
    return CncProbe(config)
