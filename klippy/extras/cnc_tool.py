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
# Arc OK (arc_ok_pin: current sensor on the work clamp through an isolated
# module, or the contact of the source). Motion starts only after Arc OK.
# If it does not come within arc_ok_timeout the torch goes off and the
# ignition is repeated arc_retries more times (arc_retry_delay between
# them); then the program pauses (feed hold, status pause_reason
# 'no_arc'); resume tries again, stop cancels the job. A lost arc while
# cutting (low for longer than arc_lost_filter, so a flicker does not
# count) stops the feed, switches the torch off, lifts it by arc_lost_lift
# mm and pauses ('arc_lost'). Resume lowers to the pierce height, ignites
# again (same retries) and continues at the point of the interruption.
#   arc_ok_timeout: 3.0     # [s]
#   arc_retries: 2          # more ignition attempts after the first one
#   arc_retry_delay: 1.0    # [s]
#   arc_lost_filter: 0.1    # [s] 0 = react to the first drop
#   arc_lost_lift: 15       # [mm] lift after a lost arc (0 = none)
# SET_CNC_TOOL ARC_TIMEOUT= ARC_RETRIES= ... change them at run time.
#
# Pierce cycle with touch-off (touch: True, needs [cnc_probe] = the floating
# head switch). M3 then runs: safe height -> slow touch with the floating
# head (finds the sheet surface) -> surface = trip position + switch_travel
# -> pierce height -> ignite (arc OK) -> pierce delay (standing) -> cut
# height -> cutting feed. M5 switches off and lifts to the safe height. All
# heights are relative to the found surface, except safe_height which is a
# work coordinate (Z0 of the work offset, like the Z of a CAM program).
# touch_skip_distance: when the next pierce is closer than this to the last
# touch (X/Y) the touch is skipped and the last surface is used. The fast
# descent stops touch_approach mm above the last known surface; the first
# touch of a run starts slowly from the safe height.
#   touch: False            # True switches the cycle on
#   safe_height: 25         # [mm] work Z of the travel height
#   touch_speed: 120        # [mm/min] slow touch
#   touch_travel: 40        # [mm] longest slow descent (no contact = error)
#   touch_approach: 8       # [mm] fast descent stops this far above the surface
#   switch_travel: 0        # [mm] head travel between the tip touching and
#                           # the switch closing, added to the trip position
#   touch_skip_distance: 0  # [mm] 0 = touch before every pierce
#   cut_feed: 0             # [mm/min] modal cutting feed set after the
#                           # cycle (0 = leave it to the program)
# SET_CNC_TOOL TOUCH= SAFE_HEIGHT= TOUCH_SPEED= SWITCH_TRAVEL=
# SKIP_DISTANCE= CUT_FEED= change them at run time (material table); the
# current and the kerf (AMPS=, KERF=) are only kept for the interface.
#
# M3/M5 wait for all queued motion first, so a relay event is never
# scheduled in the future where a feed hold could cut the motion short;
# switching off at a hold is then always the latest event on the pin.
#
# This is no safety function: the hardware E-stop must cut the relay
# (and the plasma source) without any software involved.
import logging, math
from .cnc_stop import CycleStop
from .cnc_text import bi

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
        self.arc_retries = config.getint('arc_retries', 2, minval=0,
                                         maxval=10)
        self.arc_retry_delay = config.getfloat('arc_retry_delay', 1.,
                                               minval=0., maxval=30.)
        self.arc_lost_filter = config.getfloat('arc_lost_filter', 0.1,
                                               minval=0., maxval=5.)
        self.arc_lost_lift = config.getfloat('arc_lost_lift', 15.,
                                             minval=0., maxval=100.)
        self.pierce_delay = config.getfloat('pierce_delay', 0.5, minval=0.,
                                            maxval=10.)
        self.pierce_height = config.getfloat('pierce_height', None,
                                             minval=0.)
        self.cut_height = config.getfloat('cut_height', None, minval=0.)
        self.cut_height_feed = config.getfloat('cut_height_feed', 600.,
                                               above=0.)
        self.touch = config.getboolean('touch', False)
        self.safe_height = config.getfloat('safe_height', 25., minval=0.,
                                           maxval=200.)
        self.touch_speed = config.getfloat('touch_speed', 120., above=0.)
        self.touch_travel = config.getfloat('touch_travel', 40., above=0.,
                                            maxval=300.)
        self.touch_approach = config.getfloat('touch_approach', 8.,
                                              minval=0., maxval=100.)
        self.switch_travel = config.getfloat('switch_travel', 0., minval=0.,
                                             maxval=50.)
        self.skip_distance = config.getfloat('touch_skip_distance', 0.,
                                             minval=0.)
        self.cut_feed = config.getfloat('cut_feed', 0., minval=0.)
        # Machine values (Settings -> Plasma): a material without its own
        # value uses them
        self.touch_defaults = {'touch_speed': self.touch_speed,
                               'safe_height': self.safe_height,
                               'switch_travel': self.switch_travel}
        self.amps = self.kerf = None
        self.material = ''
        # Pierce cycle state
        self.cycle = ''         # current step of the pierce cycle
        self.ignite_attempt = 0         # attempt number while igniting
        self.ignite_fail_count = 0      # ignition attempts without Arc OK
        self.pause_reason = ''          # 'no_arc' or 'arc_lost' while held
        self.loss_timer = None
        self.lift_z = None              # Z of the cut before the lift
        self.surface_z = None   # machine Z of the sheet surface (last touch)
        self.touch_xy = None    # machine X/Y of the last touch
        self.touch_count = self.touch_skipped = 0
        # State
        self.output = 0
        self.last_out_time = 0.
        self.arc_ok = False
        self.phase = 'off'      # off, igniting, piercing, cutting, held
        self.program_on = False # M3 active (torch should burn)
        self.needs_relight = False
        self.pierce_count = self.arc_lost_count = 0
        self.last_error = ''
        # Print times of the last ignition: relay on, Arc OK, end of the
        # pierce delay. No cutting move may start before the last one
        self.torch_on_time = self.arc_ok_time = self.pierce_end_time = 0.
        self.torch_off_time = 0.
        self.arc_event_time = 0.
        self.batch = bool(self.printer.get_start_args().get('debugoutput'))
        if self.arc_ok_pin is not None:
            buttons = self.printer.load_object(config, 'buttons')
            buttons.register_buttons([self.arc_ok_pin], self._arc_ok_event)
        self.motion.register_pre_move_hook(self._pre_move)
        self.printer.register_event_handler("cnc:feed_hold",
                                            self._handle_hold)
        self.printer.register_event_handler("cnc:feed_resume",
                                            self._clear_error)
        self.printer.register_event_handler("cnc:program_start",
                                            self._clear_error)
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
        if not value:
            self.torch_off_time = print_time
        self.printer.send_event("cnc:tool_state", self.name, value)
        return print_time
    def _clear_error(self):
        # A new start or a resume: the old error stays in the history only
        self.last_error = ''
    def _torch_off(self):
        self._set_output(0)
        if self.phase != 'held':
            self.phase = 'off'
    # Arc OK
    def _arc_ok_event(self, eventtime, state):
        self.arc_ok = bool(state)
        if state:
            self.arc_event_time = self.mcu.estimated_print_time(eventtime)
            if self.loss_timer is not None:
                self.reactor.update_timer(self.loss_timer,
                                          self.reactor.NEVER)
            return
        if not self.output or self.phase != 'cutting':
            return
        if self.arc_lost_filter <= 0.:
            self._arc_lost()
            return
        # A flicker shorter than the filter is ignored
        if self.loss_timer is None:
            self.loss_timer = self.reactor.register_timer(
                self._check_loss)
        self.reactor.update_timer(self.loss_timer,
                                  self.reactor.monotonic()
                                  + self.arc_lost_filter)
    def _check_loss(self, eventtime):
        if (not self.arc_ok and self.output and self.phase == 'cutting'
                and not self.motion.hold_requested):
            self._arc_lost()
        return self.reactor.NEVER
    def _arc_lost(self):
        self.arc_lost_count += 1
        self.last_error = bi("Strata oblúka", "Arc lost")
        self.pause_reason = 'arc_lost'
        gcode = self.printer.lookup_object('gcode')
        gcode.respond_info(bi("Strata oblúka – posuv zastavený",
                                "Arc lost - feed hold"))
        self.lift_z = None
        self.motion.request_hold()
        if self.arc_lost_lift > 0.:
            self.reactor.register_timer(self._lift_when_stopped,
                                        self.reactor.monotonic() + 0.02)
    def _lift_when_stopped(self, eventtime):
        # Wait for the standstill of the feed hold, then lift the torch
        motion = self.motion
        if not motion.hold_requested or self.pause_reason != 'arc_lost':
            return self.reactor.NEVER
        if not motion.standstill:
            return eventtime + 0.02
        try:
            pos = list(motion.get_position())
            _, zmax = self._z_limits()
            z = min(zmax, pos[2] + self.arc_lost_lift)
            if z > pos[2] + 1e-6:
                self.lift_z = pos[2]
                self._direct_z(z, wait=False)
        except Exception:
            logging.exception("cnc_tool: lift after lost arc failed")
        return self.reactor.NEVER
    def _direct_z(self, z, feed=None, wait=True):
        # Z move that bypasses the feed hold logic of cnc_motion (used at a
        # standstill, the path memory of the hold keeps its positions)
        toolhead = self.printer.lookup_object('toolhead')
        motion = self.motion
        pos = list(motion.get_position())
        zmin, zmax = self._z_limits()
        pos[2] = min(max(z, zmin), zmax)
        if feed is None:
            speed = toolhead.get_max_velocity()[0]
        else:
            speed = feed / 60.
        motion.check_move(motion.get_position(), pos, speed)
        motion.next_transform.move(pos, speed)
        if wait:
            toolhead.wait_moves()
            while abs(motion.get_position()[2] - pos[2]) > 0.001:
                # Held on the way: the rest after the resume
                motion.wait_while_held()
                if self.printer.is_shutdown():
                    return
                now = list(motion.get_position())
                now[2] = pos[2]
                motion.next_transform.move(now, speed)
                toolhead.wait_moves()
            # No reset_last_position() here: this runs inside a programmed
            # move, whose target is the position the next line starts from
            # (a following "G1 Y.." without X would leave the contour)
    def _wait_arc_ok(self, start_time):
        # Returns True (arc OK), False (timeout) or 'held'
        if self.arc_ok_pin is None or self.batch:
            return True
        eventtime = self.reactor.monotonic()
        # Count the timeout from the moment the relay really switches
        est = self.mcu.estimated_print_time(eventtime)
        end = eventtime + max(0., start_time - est) + self.arc_ok_timeout
        while eventtime < end:
            if (self.arc_ok and self.mcu.estimated_print_time(eventtime)
                    >= start_time):
                # (a signal from before the relay is on does not count)
                return True
            if self.motion.hold_requested:
                return 'held'
            if self.printer.is_shutdown():
                raise self.printer.command_error(
                    bi("Núdzové vypnutie počas zapaľovania",
                       "Shutdown while igniting"))
            eventtime = self.reactor.pause(eventtime + ARC_POLL_TIME)
        return False
    def _ignite(self):
        toolhead = self.printer.lookup_object('toolhead')
        gcode = self.printer.lookup_object('gcode')
        attempts = 0
        while True:
            toolhead.wait_moves()
            self.motion.wait_while_held()
            self.pause_reason = ''
            self.phase = 'igniting'
            self.ignite_attempt = attempts + 1
            start = self._set_output(1) or self.last_out_time
            self.torch_on_time = start
            res = self._wait_arc_ok(start)
            if res == 'held':
                # The hold switched the torch off: try again on resume
                continue
            if res and res is not True:
                res = False
            if res:
                self.pierce_count += 1
                self.needs_relight = False
                self.phase = 'piercing'
                self.arc_ok_time = max(start, self.arc_event_time)
                if self.pierce_delay:
                    toolhead.dwell(self.pierce_delay)
                self.pierce_end_time = toolhead.get_last_move_time()
                if self.pierce_delay:
                    toolhead.wait_moves()
                if not self.output:
                    # A hold switched the torch off while piercing: the whole
                    # ignition again on resume
                    continue
                if (self.arc_ok_pin is not None and not self.batch
                        and not self.arc_ok):
                    # The arc went out while piercing: a failed attempt
                    res = False
                else:
                    self.phase = 'cutting'
                    self.ignite_attempt = 0
                    self.last_error = ''
                    return
            self._torch_off()
            self.ignite_fail_count += 1
            attempts += 1
            self.last_error = bi(
                "Arc OK neprišlo do %.1f s (pokus %d z %d)"
                % (self.arc_ok_timeout, attempts, self.arc_retries + 1),
                "Arc OK not received within %.1f s (attempt %d of %d)"
                % (self.arc_ok_timeout, attempts, self.arc_retries + 1))
            if attempts <= self.arc_retries:
                gcode.respond_info(self.last_error + bi(" – skúšam znova",
                                                         " - trying again"))
                end = self.reactor.monotonic() + self.arc_retry_delay
                eventtime = self.reactor.monotonic()
                while eventtime < end and not self.motion.hold_requested:
                    if self.printer.is_shutdown():
                        raise self.printer.command_error(
                            bi("Núdzové vypnutie počas zapaľovania",
                               "Shutdown while igniting"))
                    eventtime = self.reactor.pause(eventtime + 0.05)
                continue
            # All attempts failed: pause, resume ignites again
            attempts = 0
            self.pause_reason = 'no_arc'
            gcode.respond_info(self.last_error + bi(" – pauza", " - paused"))
            self.motion.request_hold()
    def _move_z(self, z, feed=None):
        gcode = self.printer.lookup_object('gcode')
        move = 'G0 Z%.3f' % (z,) if feed is None else 'G1 Z%.3f F%.1f' % (
            z, feed)
        self._run_saved("G90\n%s" % (move,))
    # Pierce cycle with touch-off
    def _forget_surface(self):
        self.surface_z = self.touch_xy = None
    def _machine_z(self, z, feed=None):
        # Z move in machine coordinates (G53), rapid unless a feed is given
        gcode = self.printer.lookup_object('gcode')
        zmin, zmax = self._z_limits()
        if z > zmax + 1e-6 or z < zmin - 1e-6:
            raise self.printer.command_error(bi(
                "Cyklus prepálenia: Z %.2f je mimo rozsahu stroja"
                " (%.2f..%.2f)" % (z, zmin, zmax),
                "Pierce cycle: Z %.2f is outside the travel (%.2f..%.2f)"
                % (z, zmin, zmax)))
        z = min(max(z, zmin), zmax)
        if feed is None:
            cmd = 'G53 G0 Z%.3f' % (z,)
        else:
            cmd = 'G53 G1 Z%.3f F%.1f' % (z, feed)
        self._run_saved("G90\n%s" % (cmd,))
    def _run_saved(self, script):
        # Runs G-code and always restores the modal state (G90/G91, feed,
        # offsets), also when the script fails
        gcode = self.printer.lookup_object('gcode')
        gm = self.printer.lookup_object('gcode_move')
        gcode.run_script_from_command("SAVE_GCODE_STATE NAME=_cnc_cycle")
        try:
            gcode.run_script_from_command(script)
        finally:
            gcode.run_script_from_command(
                "RESTORE_GCODE_STATE NAME=_cnc_cycle")
            gm.reset_last_position()
    def _z_limits(self):
        toolhead = self.printer.lookup_object('toolhead')
        st = toolhead.get_kinematics().get_status(None)
        return st['axis_minimum'][2], st['axis_maximum'][2]
    def _path_axis(self):
        # The rotary axis in the path mode (profile cutting) or None. The
        # heights of a profile are not those of a sheet: they come from the
        # top of the bar, not from the work Z0 of the table
        for _, ax in self.printer.lookup_objects('cnc_axis'):
            if getattr(ax, 'path', False):
                return ax
        return None
    def _safe_z(self):
        gm = self.printer.lookup_object('gcode_move')
        zmin, zmax = self._z_limits()
        ax = self._path_axis()
        if ax is not None:
            # above the highest point of the bar while it turns, never a
            # work height of a sheet
            return min(zmax, ax.clear_z())
        return min(zmax, gm.base_position[2] + self.safe_height)
    def _touch_enabled(self):
        return self.touch and self.printer.lookup_object('cnc_probe', None) \
            is not None
    def _lift_to_safe(self, descend=False):
        # Up to the safe height; with descend=True also down to it (a head
        # parked high must come down before the slow touch)
        toolhead = self.printer.lookup_object('toolhead')
        self.motion.wait_moves()
        safe = self._safe_z()
        z = toolhead.get_position()[2]
        if z < safe - 0.001 or (descend and z > safe + 0.001):
            self._machine_z(safe)
            self.motion.wait_moves()
    def note_touch_failed(self):
        # A touch found no sheet (cnc_probe): torch off, returns the machine
        # Z to lift the head to
        self._torch_off()
        self.program_on = self.needs_relight = False
        return self._safe_z()
    def _touch_off(self):
        # Finds the surface with the floating head: returns its machine Z
        toolhead = self.printer.lookup_object('toolhead')
        probe = self.printer.lookup_object('cnc_probe')
        self.cycle = 'touch'
        z0 = toolhead.get_position()[2]
        zmin, _ = self._z_limits()
        start = z0
        if self.surface_z is not None:
            # Fast descent to just above the last known surface
            fast = self.surface_z + self.touch_approach
            if fast < z0 - 0.001:
                self._machine_z(fast)
                start = fast
        travel = min(self.touch_travel, start - zmin)
        if travel <= 0.:
            raise self.printer.command_error(bi(
                "Dotyk: hlava nemá kam zísť (je na spodnom okraji rozsahu)",
                "Touch: no room to descend for the touch"))
        try:
            probe.probe_down(travel, self.touch_speed)
        except self.printer.command_error as e:
            if not getattr(e, 'no_contact', False):
                raise
            raise self.printer.command_error(bi(
                "Hlava nedosadla na plech do %.0f mm. Plech asi nie je tam,"
                " kde má byť. Pohyb je zastavený. Skontroluj plech, jeho"
                " polohu, nulu Z a spínač plávajúcej hlavy." % (travel,),
                "The floating head did not touch the sheet within %.0f mm."
                " The plate is probably not where it should be. Motion is"
                " stopped. Check the plate, its position, the Z zero and the"
                " switch of the head." % (travel,)))
        trip = probe.last_result.get('position')
        if self.batch:
            # Batch mode (tests) has no switch: the contact is assumed at
            # the end of the descent
            trip = toolhead.get_position()
        elif not probe.last_result.get('success') or trip is None:
            raise self.printer.command_error(
                bi("Dotyk: bez kontaktu", "Touch: no contact"))
        return trip[2] + self.switch_travel, [trip[0], trip[1]]
    def _pierce_cycle(self):
        toolhead = self.printer.lookup_object('toolhead')
        self.motion.wait_moves()
        self.motion.wait_while_held()
        self.cycle = 'safe'
        self._lift_to_safe(descend=True)
        pos = toolhead.get_position()
        skip = (self.skip_distance > 0. and self.surface_z is not None
                and self.touch_xy is not None
                and math.hypot(pos[0] - self.touch_xy[0],
                               pos[1] - self.touch_xy[1])
                <= self.skip_distance)
        if skip:
            self.touch_skipped += 1
        else:
            self.surface_z, self.touch_xy = self._touch_off()
            self.touch_count += 1
        pierce = self.pierce_height if self.pierce_height is not None \
            else 3.8
        self.cycle = 'pierce_height'
        self._machine_z(self.surface_z + pierce)
        self.motion.wait_moves()    # still on the way to the pierce height
        self.cycle = 'ignite'
        self._ignite()
        if self.cut_height is not None:
            self.cycle = 'cut_height'
            self._machine_z(self.surface_z + self.cut_height,
                            self.cut_height_feed)
        if self.cut_feed:
            gm = self.printer.lookup_object('gcode_move')
            gm.speed = self.cut_feed / 60.
        self.cycle = 'cutting'
        gcode = self.printer.lookup_object('gcode')
        gcode.respond_info(bi(
            "Prepálenie: Z%.1f, rez: Z%.1f (povrch Z%.2f%s)"
            % (self.surface_z + pierce,
               self.surface_z + (self.cut_height if self.cut_height
                                 is not None else pierce),
               self.surface_z, ", dotyk preskočený" if skip else ""),
            "Pierce: Z%.1f, cut: Z%.1f (surface Z%.2f%s)"
            % (self.surface_z + pierce,
               self.surface_z + (self.cut_height if self.cut_height
                                 is not None else pierce),
               self.surface_z, ", touch skipped" if skip else "")))
    def _path_pierce(self):
        # Profile cutting: the program has put the torch at the cutting
        # height over the surface of the bar (its Z is exact, it comes from
        # the touched height of the axis). The pierce height is relative to
        # it, never a work coordinate of a sheet, and the torch never goes
        # down to a sheet height or to the safe height of a sheet.
        toolhead = self.printer.lookup_object('toolhead')
        self.motion.wait_moves()
        z_cut = toolhead.get_position()[2]
        rise = 0.
        if self.pierce_height is not None and self.cut_height is not None:
            rise = max(0., self.pierce_height - self.cut_height)
        self.surface_z = None
        if rise > 0.:
            self.cycle = 'pierce_height'
            self._machine_z(z_cut + rise)
            self.motion.wait_moves()
        self.cycle = 'ignite'
        self._ignite()
        if rise > 0.:
            self.cycle = 'cut_height'
            self._machine_z(z_cut, self.cut_height_feed)
        if self.cut_feed:
            gm = self.printer.lookup_object('gcode_move')
            gm.speed = self.cut_feed / 60.
        self.cycle = 'cutting'
    # Relight after a feed hold (runs before every segment)
    def _pre_move(self):
        # (again when a hold during the relight switched the torch off)
        while self.needs_relight and not self.motion.hold_requested:
            self._relight()
    def _relight(self):
        self.needs_relight = False
        self.pause_reason = ''
        gcode = self.printer.lookup_object('gcode')
        gcode.respond_info(bi("Znovu zapaľujem horák", "Relighting torch"))
        z_cut = self.lift_z
        self.lift_z = None
        if z_cut is not None:
            # Lowered again to the pierce height above the point of the cut
            self._direct_z(self._pierce_z_for(z_cut))
        self._ignite()
        if z_cut is not None and self.cut_height is not None:
            self._direct_z(z_cut, feed=self.cut_height_feed)
        if self.needs_relight and z_cut is not None:
            self.lift_z = z_cut
    def _pierce_z_for(self, z_cut):
        if self.pierce_height is None or self.cut_height is None:
            return z_cut
        if self.surface_z is not None:
            return self.surface_z + self.pierce_height
        return z_cut + (self.pierce_height - self.cut_height)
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
        self.cycle = ''
        self.pause_reason = ''
        self.ignite_attempt = 0
        self.lift_z = None
        self._forget_surface()
    def _handle_shutdown(self):
        # The MCU switches the relay off by itself (shutdown value 0)
        self.output = 0
        self.cycle = ''
        self.pause_reason = ''
        self.ignite_attempt = 0
        self.lift_z = None
        self._forget_surface()
        self.program_on = self.needs_relight = False
        self.phase = 'off'
    # Commands
    cmd_M3_help = "Torch on (pierce height, arc OK, pierce delay)"
    def cmd_M3(self, gcmd):
        if self.program_on and self.output:
            return
        self.program_on = True
        self.needs_relight = False
        self.last_error = ''
        # The cycle counts as motion from the start to the end, so that a
        # cycle stop between two of its moves cancels the rest too
        self.motion.active_moves += 1
        try:
            if self._path_axis() is not None:
                self._path_pierce()
            elif self._touch_enabled():
                # before anything moves
                self.printer.lookup_object('cnc_probe').check_input()
                self._pierce_cycle()
            else:
                self.motion.wait_moves()
                if self.pierce_height is not None:
                    self.cycle = 'pierce_height'
                    self._move_z(self.pierce_height)
                    self.motion.wait_moves()
                self.cycle = 'ignite'
                self._ignite()
                if self.cut_height is not None:
                    self.cycle = 'cut_height'
                    self._move_z(self.cut_height, self.cut_height_feed)
                self.cycle = 'cutting'
        except CycleStop:
            self._handle_cycle_stop()
        except self.printer.command_error as e:
            self._torch_off()
            self.program_on = False
            moved, self.cycle = self.cycle, ''
            self.last_error = str(e)
            if (moved and (self._touch_enabled()
                           or self._path_axis() is not None)
                    and not getattr(e, 'fault', False)):
                self._lift_after_error()
            raise
        finally:
            self.motion.active_moves -= 1
    def _lift_after_error(self):
        # The head may be on the sheet or below the safe height
        if self.printer.is_shutdown():
            return
        try:
            self.motion.lift_to(self._safe_z())
        except self.printer.command_error:
            logging.exception("cnc_tool: lift after a failed cycle failed")
    cmd_M5_help = "Torch off"
    def cmd_M5(self, gcmd):
        try:
            # A hold in the last stretch of the cut: relit and cut to its
            # end after the resume, only then off
            self.motion.wait_moves()
        except CycleStop:
            pass
        self.program_on = self.needs_relight = False
        self._set_output(0)
        self.phase = 'off'
        cycle, self.cycle = self.cycle, ''
        if cycle and self._touch_enabled() and self._path_axis() is None:
            try:
                self._lift_to_safe()
            except CycleStop:
                pass
    cmd_SET_CNC_TOOL_help = "Set cut parameters (material) of a CNC tool"
    def cmd_SET_CNC_TOOL(self, gcmd):
        if self.output or self.program_on:
            raise gcmd.error(bi("SET_CNC_TOOL: nie počas zapnutého horáka",
                                 "SET_CNC_TOOL: not while the torch is on"))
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
                    raise gcmd.error(bi(
                        "SET_CNC_TOOL: výška %.1f je nad 100 mm" % (v,),
                        "SET_CNC_TOOL: height %.1f above 100 mm" % (v,)))
        self.arc_ok_timeout = gcmd.get_float('ARC_TIMEOUT',
                                             self.arc_ok_timeout, above=0.,
                                             maxval=30.)
        self.arc_retries = gcmd.get_int('ARC_RETRIES', self.arc_retries,
                                        minval=0, maxval=10)
        self.arc_retry_delay = gcmd.get_float('ARC_RETRY_DELAY',
                                              self.arc_retry_delay,
                                              minval=0., maxval=30.)
        self.arc_lost_filter = gcmd.get_float('ARC_LOST_FILTER',
                                              self.arc_lost_filter,
                                              minval=0., maxval=5.)
        self.arc_lost_lift = gcmd.get_float('ARC_LOST_LIFT',
                                            self.arc_lost_lift, minval=0.,
                                            maxval=100.)
        self.touch = bool(gcmd.get_int('TOUCH', int(self.touch), minval=0,
                                       maxval=1))
        self.safe_height = gcmd.get_float('SAFE_HEIGHT', self.safe_height,
                                          minval=0., maxval=200.)
        self.touch_speed = gcmd.get_float('TOUCH_SPEED', self.touch_speed,
                                          above=0.)
        self.switch_travel = gcmd.get_float('SWITCH_TRAVEL',
                                            self.switch_travel, minval=0.,
                                            maxval=50.)
        self.skip_distance = gcmd.get_float('SKIP_DISTANCE',
                                            self.skip_distance, minval=0.)
        self.cut_feed = gcmd.get_float('CUT_FEED', self.cut_feed, minval=0.)
        self.amps = gcmd.get_float('AMPS', self.amps, minval=0.)
        self.kerf = gcmd.get_float('KERF', self.kerf, minval=0.)
        self._forget_surface()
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
                'touch': self._touch_enabled(), 'cycle': self.cycle,
                'ignite_attempt': self.ignite_attempt,
                'ignite_attempts': self.arc_retries + 1,
                'ignite_fail_count': self.ignite_fail_count,
                'pause_reason': self.pause_reason,
                'arc_ok_timeout': self.arc_ok_timeout,
                'arc_retries': self.arc_retries,
                'arc_retry_delay': self.arc_retry_delay,
                'arc_lost_filter': self.arc_lost_filter,
                'arc_lost_lift': self.arc_lost_lift,
                'safe_height': self.safe_height,
                'touch_speed': self.touch_speed,
                'touch_defaults': self.touch_defaults,
                'switch_travel': self.switch_travel,
                'touch_skip_distance': self.skip_distance,
                'cut_feed': self.cut_feed, 'amps': self.amps,
                'kerf': self.kerf, 'surface_z': self.surface_z,
                'touch_count': self.touch_count,
                'touch_skipped': self.touch_skipped,
                'arc_lost_count': self.arc_lost_count,
                'torch_on_time': self.torch_on_time,
                'torch_off_time': self.torch_off_time,
                'arc_ok_time': self.arc_ok_time,
                'pierce_end_time': self.pierce_end_time,
                'last_error': self.last_error}

def load_config_prefix(config):
    return CncTool(config)
