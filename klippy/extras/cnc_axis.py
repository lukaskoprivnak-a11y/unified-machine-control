# -*- coding: utf-8 -*-
# CNC mode: extra axes (rotary axis A and auxiliary axes), manual control
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# An extra axis is a plain stepper (a [manual_stepper NAME] section) that
# this module wraps: its own limits, speed and acceleration, backlash,
# zero, optional homing and a step-by-step motion that a stop (E-stop, feed
# hold, cycle stop, CNC_AXIS_STOP) ends within a fraction of a second. The
# axes are moved by hand only (jog, go to, zero, home); no program drives
# them yet, and without such sections the machine behaves exactly as before.
#
#   [manual_stepper a]            # the motor: pins, microsteps,
#   step_pin: ...                 # (for a rotary axis in degrees per turn of
#   ...                           #  the output: rotation_distance: 360, and
#   gear_ratio: 3:1               #  the gearbox in gear_ratio)
#   [cnc_axis a]
#   kind: rotary                  # linear | rotary
#   role: rotary_a                # aux | rotary_a (the rotary axis of a bar)
#   label: A                      # the name the user sees
#   position_min / position_max   # limits (a rotary axis has none)
#   max_speed: 30                 # units/s (mm/s or deg/s)
#   accel: 100                    # units/s^2
#   backlash: 0.2                 # play of the gearbox, same units
#   home: none | min | max        # needs an endstop_pin in [manual_stepper]
#   torch_guard: True             # rotate only with the torch above the bar
#   axis_y / axis_height / table_z / clearance / max_radius / chuck_length /
#   chuck_dia                     # the geometry of the rotary axis (below)
#   follower: a2                  # a second motor (a [manual_stepper a2])
#                                 # that turns together with this axis (the
#                                 # rear chuck): same steps in the same
#                                 # moment, one stop stops both
#
# The torch guard is checked HERE, in the core, for every client (Studio,
# the API, a console): a rotation is refused unless the torch is above the
# highest point the profile reaches while it turns (table_z + axis_height
# + radius + clearance). The radius is the largest distance of the profile
# from its axis (a square tube: half the diagonal); until a profile is set
# with CNC_AXIS_PROFILE the geometry's max_radius is used. The geometry is
# kept in cnc_axis_<name>.json next to the config (set by an administrator
# with CNC_AXIS_GEOMETRY). Rotating does not replace the E-stop, which is
# hardware.
import json
import logging
import math
import os
from .cnc_text import bi

DT = 0.04              # one step of the motion (seconds)
LOOK = 0.12            # how far ahead the steps are committed (seconds)
MIN_V = 0.05           # slowest speed of a step (units/s)
GEO_KEYS = ('axis_y', 'axis_height', 'table_z', 'clearance', 'max_radius',
            'chuck_length', 'chuck_dia', 'chuck_bore', 'chuck_radius',
            'keepout_gap', 'keepout_zgap', 'keepout', 'table_x', 'table_y')
# text values: "z:value, z:value" (see parse_parts)
STR_KEYS = ('gantry', 'chuck_parts')
GEO_DEFAULT = {'axis_y': 0., 'axis_height': 150., 'table_z': 0.,
               'clearance': 15., 'max_radius': 60., 'chuck_length': 150.,
               'chuck_dia': 120.,
               # the front chuck (0 = not set): the through bore and the
               # radius of its turning parts; keepout_gap must stay free
               # around the parts of the chuck in X, keepout_zgap in height
               # (keepout 1 = checked)
               'chuck_bore': 0., 'chuck_radius': 0.,
               'keepout_gap': 25., 'keepout_zgap': 5., 'keepout': 0.,
               # the work area as the user sees it (0 = from the travel)
               'table_x': 0., 'table_y': 0.}


def parse_parts(text):
    # "308:125, 370:230" -> [(308., 125.), (370., 230.)]; bad parts are
    # left out
    out = []
    for part in str(text or '').replace(';', ',').split(','):
        bits = part.strip().split(':')
        if len(bits) != 2:
            continue
        try:
            out.append((float(bits[0]), float(bits[1])))
        except ValueError:
            pass
    return out


def keepout_limit(gantry, chuck, gap, zgap=None):
    # The furthest X of the torch before the gantry meets the front chuck.
    # gantry: [(z_from, reach)]: a part of the gantry (the carriage, the
    # beam) hangs from the height z_from upwards and reaches `reach` mm
    # beyond the torch in +X. chuck: [(z_top, x_from)]: a part of the chuck
    # fills the heights 0..z_top from the X x_from on. A pair of parts is
    # compared only when their heights are not clear of each other: the
    # gantry part starts lower than z_top + zgap (the vertical clearance;
    # equal heights, i.e. no clearance at all, count as overlapping as
    # long as zgap > 0). Such a pair must stay `gap` apart in X. Returns
    # None when nothing can meet.
    if zgap is None:
        zgap = gap
    best = None
    for zf, reach in gantry:
        for zt, xs in chuck:
            if zf < zt + zgap:
                lim = xs - gap - reach
                if best is None or lim < best:
                    best = lim
    return best


def tilt_of(y1, z1, y2, z2):
    # The slope of a flat wall measured at two places, in degrees (the wall
    # rises towards +Y: positive)
    dy = y2 - y1
    if abs(dy) < 5.:
        raise ValueError("points too close")
    return math.degrees(math.atan2(z2 - z1, dy))


def clear_z(geo, radius):
    # The lowest torch Z at which a bar of this radius may turn
    r = radius if radius and radius > 0. else geo['max_radius']
    return geo['table_z'] + geo['axis_height'] + r + geo['clearance']


def ramp_step(v, dist, vmax, accel, dt):
    # One step of a move with an acceleration ramp: the new speed and the
    # distance covered (dist = what is left, > 0)
    stop_d = v * v / (2. * accel)
    if dist <= stop_d + v * dt:
        v = max(MIN_V, v - accel * dt)
    else:
        v = min(vmax, v + accel * dt)
    return v, min(dist, v * dt)


TEST_MAX_ANGLE = 360.       # the bench test of A: largest turn at once
TEST_SPEED = 10.            # and its speed (deg/s)


class CncAxis:
    def __init__(self, config):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        self.name = config.get_name().split()[1]
        self.kind = config.getchoice(
            'kind', {'linear': 'linear', 'rotary': 'rotary'}, 'linear')
        self.role = config.getchoice(
            'role', {'aux': 'aux', 'rotary_a': 'rotary_a'}, 'aux')
        if self.role == 'rotary_a' and self.kind != 'rotary':
            raise config.error("[cnc_axis %s]: role rotary_a needs "
                               "kind: rotary" % (self.name,))
        self.label = config.get('label', self.name.upper())
        rot = self.kind == 'rotary'
        self.unit = 'deg' if rot else 'mm'
        self.pos_min = config.getfloat('position_min', None)
        self.pos_max = config.getfloat('position_max', None)
        if not rot and (self.pos_min is None or self.pos_max is None):
            raise config.error("[cnc_axis %s]: a linear axis needs "
                               "position_min and position_max" % (self.name,))
        self.max_speed = config.getfloat('max_speed', 30. if rot else 20.,
                                         above=0.)
        self.accel = config.getfloat('accel', 100., above=0.)
        self.backlash = config.getfloat('backlash', 0., minval=0., maxval=20.)
        self.home = config.getchoice(
            'home', {'none': 'none', 'min': 'min', 'max': 'max'}, 'none')
        self.home_speed = config.getfloat('home_speed', 5., above=0.)
        self.home_position = config.getfloat('home_position', 0.)
        self.guard = config.getboolean('torch_guard', self.role == 'rotary_a')
        self.geo = dict(GEO_DEFAULT)
        for key in GEO_KEYS:
            self.geo[key] = config.getfloat(key, self.geo[key])
        for key in STR_KEYS:
            self.geo[key] = config.get(key, '')
        self.geo_file = None
        self.follower_name = config.get('follower', None)
        if self.follower_name and self.home != 'none':
            raise config.error("[cnc_axis %s]: a follower cannot be "
                               "combined with homing" % (self.name,))
        self.follower = None
        sa = self.printer.get_start_args()
        self.batch = bool(sa.get('debuginput'))
        cfg_file = sa.get('config_file')
        if cfg_file and not self.batch:
            self.geo_file = os.path.join(
                os.path.dirname(cfg_file), 'cnc_axis_%s.json' % (self.name,))
            self._load_geometry()
        self.stepper = None
        self.comp = 0.            # backlash: 0 after +, -backlash after -
        self.phys_offset = 0.     # where the shaft really is = position + this
                                  # (zero moves the number, not the shaft)
        self.moving = False
        self.abort = False
        self.homed = False
        self.zeroed = False
        self.profile_radius = 0.
        self.align_pts = {}
        self.last_align = None
        self.last_error = ''
        self.stop_reason = ''
        gcode = self.printer.lookup_object('gcode')
        self.path = False         # A (and its follower) ride on the toolhead
        # speed and acceleration of the axes along a path (mm/s, mm/s2,
        # deg/s, deg/s2): the hard limits of the machine; a program may
        # only lower them (CNC_PATH_LIMITS)
        self.plim_max = {}
        for key, v, a in (('x', 150., 2000.), ('y', 200., 3000.),
                          ('z', 50., 500.), ('a', None, None)):
            if key == 'a':
                v, a = self.max_speed, self.accel
            self.plim_max[key] = (
                config.getfloat('path_%s_velocity' % (key,), v, above=0.),
                config.getfloat('path_%s_accel' % (key,), a, above=0.))
        self.plim = dict(self.plim_max)
        self.path_corner_v = config.getfloat('path_corner_v', 30., above=0.)
        for cmd in ('JOG', 'GOTO', 'ZERO', 'HOME', 'STOP', 'GEOMETRY',
                    'PROFILE', 'TOUCH', 'ALIGN', 'PATH', 'TEST'):
            name = 'CNC_AXIS_' + cmd
            gcode.register_mux_command(
                name, 'AXIS', self.name, getattr(self, 'cmd_' + name),
                desc=getattr(self, 'cmd_%s_help' % (name,)))
        if self.role == 'rotary_a':
            gcode.register_command(
                'CNC_PATH', self.cmd_CNC_PATH, desc=self.cmd_CNC_PATH_help)
            gcode.register_command(
                'CNC_PATH_LIMITS', self.cmd_CNC_PATH_LIMITS,
                desc=self.cmd_CNC_PATH_LIMITS_help)
        self.printer.register_event_handler("klippy:connect",
                                            self._handle_connect)
        self.printer.register_event_handler("klippy:shutdown",
                                            self._handle_stop_event)
        self.printer.register_event_handler("cnc:feed_hold",
                                            self._handle_stop_event)
        self.printer.register_event_handler("cnc:cycle_stop",
                                            self._handle_stop_event)
        webhooks = self.printer.lookup_object('webhooks')
        try:
            webhooks.register_endpoint('cnc/axis_stop', self._handle_web_stop)
        except Exception:
            pass                  # another axis registered it already

    # ---- set-up ------------------------------------------------------------
    def _handle_connect(self):
        self.stepper = self.printer.lookup_object(
            'manual_stepper ' + self.name, None)
        if self.stepper is None:
            raise self.printer.config_error(
                "[cnc_axis %s] needs a [manual_stepper %s] section"
                % (self.name, self.name))
        if self.follower_name:
            self.follower = self.printer.lookup_object(
                'manual_stepper ' + self.follower_name, None)
            if self.follower is None:
                raise self.printer.config_error(
                    "[cnc_axis %s]: follower needs a [manual_stepper %s]"
                    % (self.name, self.follower_name))
            self.follower.pos_min = self.follower.pos_max = None
            self.follower.do_set_position(self.stepper.commanded_pos)
        if self.home != 'none' and not self.stepper.can_home:
            raise self.printer.config_error(
                "[cnc_axis %s]: home needs an endstop_pin in "
                "[manual_stepper %s]" % (self.name, self.name))
        # an axis of its own: the limits are checked here
        self.stepper.pos_min = self.stepper.pos_max = None
        if self.role == 'rotary_a':
            self._install_keepout()
            self._install_path_limits()
        try:
            motion = self.printer.lookup_object('cnc_motion', None)
            if motion is not None:
                motion.register_realtime_params('CNC_AXIS_STOP', self.stop_all)
                motion.register_realtime('CNC_AXIS_STOP', self.stop_all)
        except Exception:
            logging.exception("cnc_axis: realtime stop not registered")

    # ---- keep out of the front chuck -------------------------------
    def keepout_xmax(self):
        # The furthest X the torch may reach (None = not checked): at every
        # height the gantry (carriage, beam) must stay keepout_gap away from
        # the parts of the front chuck. The heights of the gantry are those
        # of the machine with the torch up (assumption: they do not change
        # with Z) and the whole width of Y is taken (the beam spans it).
        g = self.geo
        if g['keepout'] < 0.5:
            return None
        return keepout_limit(parse_parts(g['gantry']),
                             parse_parts(g['chuck_parts']), g['keepout_gap'],
                             g['keepout_zgap'])

    def chuck_x(self):
        parts = parse_parts(self.geo['chuck_parts'])
        return min([p[1] for p in parts]) if parts else 0.

    def _install_keepout(self):
        toolhead = self.printer.lookup_object('toolhead')
        kin = toolhead.get_kinematics()
        orig = kin.check_move
        me = self

        def check_move(move):
            orig(move)
            lim = me.keepout_xmax()
            if lim is not None and move.end_pos[0] > lim + 1e-9:
                raise move.move_error(bi(
                    "Zrážka s predným skľučovadlom: X %.1f mm je za "
                    "hranicou %.1f mm (suport a nosník portálu musia "
                    "zostať %.0f mm od častí skľučovadla v rovnakej "
                    "výške)."
                    % (move.end_pos[0], lim, me.geo['keepout_gap']),
                    "Collision with the front chuck: X %.1f mm is beyond "
                    "the limit %.1f mm (the carriage and the gantry beam "
                    "must stay %.0f mm from the parts of the chuck at the "
                    "same height)."
                    % (move.end_pos[0], lim, me.geo['keepout_gap'])))
        kin.check_move = check_move

    # ---- limits of a path move ----------------------------------------
    def _limit_path(self, move, ea_index):
        # the speed along the surface is limited so that no axis goes
        # faster (or accelerates harder) than its own limit
        ds = getattr(move, 'path_d', 0.)
        if not ds:
            return
        for i, key in enumerate('xyz'):
            d = abs(move.axes_d[i])
            if d > 1e-9:
                v, a = self.plim[key]
                move.limit_speed(v * ds / d, a * ds / d)
        if ea_index is not None:
            d = abs(move.axes_d[ea_index])
            if d > 1e-9:
                v, a = self.plim['a']
                move.limit_speed(v * ds / d, a * ds / d)

    def _install_path_limits(self):
        toolhead = self.printer.lookup_object('toolhead')
        kin = toolhead.get_kinematics()
        orig = kin.check_move
        me = self

        def kin_check(move):
            orig(move)
            me._limit_path(move, me._a_index())
        kin.check_move = kin_check
        st = self.stepper
        orig_ea = st.check_move

        def ea_check(move, ea_index):
            orig_ea(move, ea_index)
            me._limit_path(move, ea_index)
        st.check_move = ea_check

    def _a_index(self):
        toolhead = self.printer.lookup_object('toolhead')
        if self.stepper in toolhead.extra_axes:
            return toolhead.extra_axes.index(self.stepper) + 3
        return None

    def _load_geometry(self):
        try:
            with open(self.geo_file, 'r') as f:
                data = json.load(f)
            for key in GEO_KEYS:
                if key in data:
                    self.geo[key] = float(data[key])
            for key in STR_KEYS:
                if key in data:
                    self.geo[key] = str(data[key])
        except (IOError, OSError, ValueError):
            pass

    def _save_geometry(self):
        if self.geo_file is None:
            return
        tmp = self.geo_file + '.tmp'
        with open(tmp, 'w') as f:
            json.dump(self.geo, f)
        os.rename(tmp, self.geo_file)

    # ---- position --------------------------------------------------
    def get_position(self):
        if self.stepper is None:
            return 0.
        return self.stepper.commanded_pos - self.comp

    def get_physical(self):
        # where the shaft really is (zero changes the number, not the shaft)
        return self.get_position() + self.phys_offset

    def _zero(self):
        self.phys_offset += self.get_position()
        self.stepper.do_set_position(self.comp)
        if self.follower is not None:
            self.follower.do_set_position(self.comp)
        self.zeroed = True

    def is_moving(self):
        return self.moving

    def effective_radius(self):
        return (self.profile_radius if self.profile_radius > 0.
                else self.geo['max_radius'])

    def clear_z(self):
        return clear_z(self.geo, self.profile_radius)

    # ---- checks ----------------------------------------------------
    def _error(self, msg):
        return self.printer.command_error(msg)

    def _check_ready(self):
        if self.printer.is_shutdown():
            raise self._error(bi("Jadro je zastavené.",
                                 "The core is shut down."))
        if self.moving:
            raise self._error(bi("Os %s sa už hýbe." % (self.label,),
                                 "Axis %s is already moving." % (self.label,)))
        if self.path:
            raise self._error(bi(
                "Os %s je v režime dráhy (pálenie), ručne sa nehýbe."
                % (self.label,),
                "Axis %s is in path mode (profile cutting), it does not move "
                "by hand." % (self.label,)))
        eventtime = self.reactor.monotonic()
        motion = self.printer.lookup_object('cnc_motion', None)
        if (motion is not None and motion.get_state(eventtime) == 'run'
                and not motion.active_moves and not motion.refeed):
            # the last jog or move of the gantry is just ending
            self.printer.lookup_object('toolhead').wait_moves()
        eventtime = self.reactor.monotonic()
        state = motion.get_state(eventtime) if motion is not None else 'idle'
        if state == 'run' and not motion.active_moves and not motion.refeed:
            state = 'idle'     # only the queue of the toolhead is still open
        if state != 'idle':
            raise self._error(bi(
                "Os %s sa nedá hýbať, kým stroj beží (stav: %s)."
                % (self.label, state),
                "Axis %s cannot move while the machine is busy (%s)."
                % (self.label, state)))
        sd = self.printer.lookup_object('virtual_sdcard', None)
        if sd is not None and sd.current_file is not None:
            raise self._error(bi(
                "Os %s sa nedá hýbať, kým je načítaný program."
                % (self.label,),
                "Axis %s cannot move while a program is loaded."
                % (self.label,)))
        if self.home != 'none' and not self.homed:
            raise self._error(bi(
                "Os %s najprv referuj." % (self.label,),
                "Home axis %s first." % (self.label,)))

    def check_guard(self):
        # The torch must be above the bar while it turns
        if not (self.guard and self.kind == 'rotary'):
            return
        toolhead = self.printer.lookup_object('toolhead')
        kin = toolhead.get_kinematics().get_status(None)
        if 'z' not in kin['homed_axes']:
            raise self._error(bi(
                "Otáčanie osi %s: najprv referuj os Z, horák musí byť nad "
                "tyčou." % (self.label,),
                "Rotating axis %s: home Z first, the torch must be above "
                "the bar." % (self.label,)))
        z = toolhead.get_position()[2]
        need = self.clear_z()
        if z + 1e-6 < need:
            raise self._error(bi(
                "Otáčanie osi %s odmietnuté: horák je nízko (Z %.1f mm), "
                "pri otáčaní tyče (polomer %.1f mm) musí byť aspoň na Z "
                "%.1f mm. Zdvihni horák a skús znova."
                % (self.label, z, self.effective_radius(), need),
                "Rotation of axis %s refused: the torch is too low (Z %.1f "
                "mm), the bar (radius %.1f mm) needs it at Z %.1f mm or "
                "higher. Raise the torch and try again."
                % (self.label, z, self.effective_radius(), need)))

    def check_target(self, target):
        if self.kind == 'rotary':
            return
        if target < self.pos_min - 1e-9 or target > self.pos_max + 1e-9:
            raise self._error(bi(
                "Os %s: cieľ %.3f mm je mimo rozsahu %.3f…%.3f mm."
                % (self.label, target, self.pos_min, self.pos_max),
                "Axis %s: target %.3f mm is outside %.3f..%.3f mm."
                % (self.label, target, self.pos_min, self.pos_max)))

    # ---- motion ----------------------------------------------------
    def move_to(self, target, speed=None, guard=True):
        # target: logical position. Refuses in the core, whoever asks.
        # guard=False only for the bench test while Z is not homed (the
        # height of the torch is unknown, the turn is slow and short)
        self._check_ready()
        self.check_target(target)
        speed = min(speed or self.max_speed, self.max_speed)
        cur = self.get_position()
        if abs(target - cur) < 1e-9:
            return
        if guard:
            self.check_guard()
        direction = 1. if target > cur else -1.
        comp = 0. if direction > 0 else -self.backlash
        goal = target + comp
        if self.backlash <= 0.:
            goal = target
            comp = 0.
        self.abort = False
        self.stop_reason = ''
        self.moving = True
        try:
            self._run(goal, speed)
        finally:
            self.moving = False
        # the play was taken up only when the move was not cut short
        self.comp = comp

    def _run(self, goal, vmax):
        st = self.stepper
        fo = self.follower
        if self.batch:
            st.do_move(goal, vmax, self.accel)
            if fo is not None:
                fo.do_move(goal, vmax, self.accel)
            return
        mcu = self.printer.lookup_object('mcu')
        v = 0.
        d = 1. if goal > st.commanded_pos else -1.
        pause = self._pace(mcu)
        while not self.abort and not self.printer.is_shutdown():
            dist = goal - st.commanded_pos
            if abs(dist) < 1e-9:
                break
            v, step = ramp_step(v, abs(dist), vmax, self.accel, DT)
            pos = st.commanded_pos + d * step
            st.do_move(pos, max(step / DT, MIN_V), 0., sync=False)
            if fo is not None:
                fo.do_move(pos, max(step / DT, MIN_V), 0., sync=False)
            pause()
        # a stop (not an E-stop: that one stops the MCU itself) slows the
        # axis down with its own acceleration instead of cutting the steps
        while (self.abort and not self.printer.is_shutdown()
               and v > MIN_V):
            v = max(0., v - self.accel * DT)
            step = v * DT
            if step <= 1e-9:
                break
            pos = st.commanded_pos + d * step
            st.do_move(pos, max(v, MIN_V), 0., sync=False)
            if fo is not None:
                fo.do_move(pos, max(v, MIN_V), 0., sync=False)
            pause()
        if not self.printer.is_shutdown():
            st.sync_print_time()
            if fo is not None:
                fo.sync_print_time()

    def _pace(self, mcu):
        # waits until the queued steps are only LOOK seconds ahead
        st = self.stepper

        def pause():
            now = self.reactor.monotonic()
            ahead = st.next_cmd_time - mcu.estimated_print_time(now)
            if ahead > LOOK:
                self.reactor.pause(now + (ahead - LOOK))
        return pause

    def stop_all(self, gcmd=None):
        # every extra axis: a stop is never limited to one of them
        for _, ax in self.printer.lookup_objects('cnc_axis'):
            ax.stop_axis('stop')
        return "Axis stop"

    def stop_axis(self, reason='stop'):
        if self.moving:
            self.abort = True
            self.stop_reason = reason

    def _handle_stop_event(self, *args):
        self.stop_axis('stop')

    # ---- commands --------------------------------------------------
    def _speed(self, gcmd):
        f = gcmd.get_float('F', None, above=0.)
        return self.max_speed if f is None else f / 60.

    cmd_CNC_AXIS_JOG_help = "Move an extra axis by a distance: CNC_AXIS_JOG " \
                            "AXIS=a DELTA=1 [F=units/min]"

    def cmd_CNC_AXIS_JOG(self, gcmd):
        delta = gcmd.get_float('DELTA')
        self.move_to(self.get_position() + delta, self._speed(gcmd))
        gcmd.respond_info("%s: %.3f %s" % (self.label, self.get_position(),
                                           self.unit))

    cmd_CNC_AXIS_GOTO_help = "Move an extra axis to a position: " \
                             "CNC_AXIS_GOTO AXIS=a POS=90 [F=units/min]"

    def cmd_CNC_AXIS_GOTO(self, gcmd):
        pos = gcmd.get_float('POS')
        self.move_to(pos, self._speed(gcmd))
        gcmd.respond_info("%s: %.3f %s" % (self.label, self.get_position(),
                                           self.unit))

    cmd_CNC_AXIS_TEST_help = ("Bench test of the rotary axis: turn only A "
                              "(and A2) slowly by an angle: CNC_AXIS_TEST "
                              "AXIS=a ANGLE=45")

    def cmd_CNC_AXIS_TEST(self, gcmd):
        # No X, Y, Z move, no homing of them: only the axis and its follower,
        # slowly and by a limited angle. Everything else of a manual move
        # applies (not in path mode, not while a program runs, soft limits,
        # E-STOP and STOP stop it).
        if self.role != 'rotary_a':
            raise gcmd.error(bi("Skúška osi je len pre otočnú os A.",
                                "The axis test is only for the rotary "
                                "axis A."))
        angle = gcmd.get_float('ANGLE')
        if abs(angle) > TEST_MAX_ANGLE:
            raise gcmd.error(bi(
                "Skúška otáča najviac o %d° naraz." % (TEST_MAX_ANGLE,),
                "The test turns by %d degrees at most." % (TEST_MAX_ANGLE,)))
        speed = min(TEST_SPEED, self.max_speed)
        # with Z homed the torch height is checked as for any turn; without
        # it nothing is known about the torch: the test is slow and short,
        # run it without a bar or with the torch taken off
        kin = self.printer.lookup_object('toolhead').get_kinematics()
        homed = 'z' in kin.get_status(None)['homed_axes']
        self.move_to(self.get_position() + angle, speed, guard=homed)
        gcmd.respond_info("%s: %.3f %s" % (self.label, self.get_position(),
                                           self.unit))

    cmd_CNC_AXIS_ZERO_help = "Make the position of an extra axis zero"

    def cmd_CNC_AXIS_ZERO(self, gcmd):
        if self.moving or self.path:
            raise gcmd.error("Axis %s is moving" % (self.label,))
        self._zero()
        gcmd.respond_info("%s: zero" % (self.label,))

    cmd_CNC_AXIS_PATH_help = ("Path mode of the rotary axis: A (and its "
                              "follower as B) move together with X Y Z in "
                              "G1 lines: CNC_AXIS_PATH AXIS=a ON=1|0")

    def cmd_CNC_AXIS_PATH(self, gcmd):
        if self.role != 'rotary_a':
            raise gcmd.error(bi("Režim dráhy má len otočná os A.",
                                "Only the rotary axis A has the path mode."))
        if gcmd.get_int('ON', 1):
            self._path_on(gcmd)
        else:
            self._path_off(gcmd)

    def _path_axis(self, stepper, letter):
        gcode = self.printer.lookup_object('gcode')
        gcode.run_script_from_command(
            "MANUAL_STEPPER STEPPER=%s GCODE_AXIS=%s LIMIT_VELOCITY=%.4f "
            "LIMIT_ACCEL=%.4f INSTANTANEOUS_CORNER_VELOCITY=%.4f" % (
                stepper.get_name().split()[1], letter, self.max_speed,
                self.accel, self.path_corner_v))

    def _path_on(self, gcmd):
        if self.path:
            return
        self._check_ready()
        if not self.zeroed:
            raise gcmd.error(bi(
                "Os %s najprv vynuluj (Nula A)." % (self.label,),
                "Zero axis %s first." % (self.label,)))
        toolhead = self.printer.lookup_object('toolhead')
        toolhead.wait_moves()
        self._path_axis(self.stepper, 'A')
        if self.follower is not None:
            self._path_axis(self.follower, 'B')
        self.path = True
        gcmd.respond_info("%s: path mode on" % (self.label,))

    def _path_off(self, gcmd=None):
        if not self.path:
            return
        toolhead = self.printer.lookup_object('toolhead')
        if not self.printer.is_shutdown():
            toolhead.wait_moves()
        gcode = self.printer.lookup_object('gcode')
        steppers = [self.stepper] + ([self.follower] if self.follower
                                     else [])
        for st in steppers:
            if st.axis_gcode_id is not None:
                gcode.run_script_from_command(
                    "MANUAL_STEPPER STEPPER=%s GCODE_AXIS="
                    % (st.get_name().split()[1],))
        self.path = False
        self.plim = dict(self.plim_max)
        if gcmd is not None:
            gcmd.respond_info("%s: path mode off" % (self.label,))

    cmd_CNC_PATH_help = ("One piece of a path along the surface: CNC_PATH "
                         "[X= Y= Z= A=] S=<length along the surface, mm> "
                         "F=<mm/min along the surface>; B follows A")

    def cmd_CNC_PATH(self, gcmd):
        if not self.path:
            raise gcmd.error(bi(
                "Režim dráhy nie je zapnutý (CNC_AXIS_PATH).",
                "The path mode is not on (CNC_AXIS_PATH)."))
        ds = gcmd.get_float('S', 0., minval=0.)
        f = gcmd.get_float('F', above=0.)
        words = []
        for key in 'XYZ':
            v = gcmd.get_float(key, None)
            if v is not None:
                words.append('%s%.5f' % (key, v))
        a = gcmd.get_float('A', None)
        if a is not None:
            words.append('A%.5f' % (a,))
            if self.follower is not None:
                words.append('B%.5f' % (a,))
        toolhead = self.printer.lookup_object('toolhead')
        motion = self.printer.lookup_object('cnc_motion', None)
        if motion is not None:
            motion.path_ds = ds       # cnc_motion feeds the segments
        else:
            toolhead.path_d_next = ds
        try:
            gcode = self.printer.lookup_object('gcode')
            gcode.run_script_from_command(
                'G1 %s F%.3f' % (' '.join(words), f))
        finally:
            toolhead.path_d_next = None
            if motion is not None:
                motion.path_ds = 0.

    cmd_CNC_PATH_LIMITS_help = ("Lower the limits for a path: CNC_PATH_LIMITS"
                                " [XV= XA= YV= YA= ZV= ZA= AV= AA=]; "
                                "RESET=1 back to the machine limits")

    def cmd_CNC_PATH_LIMITS(self, gcmd):
        if gcmd.get_int('RESET', 0):
            self.plim = dict(self.plim_max)
        for key in 'xyza':
            hv, ha = self.plim_max[key]
            v = gcmd.get_float(key.upper() + 'V', None, above=0.)
            a = gcmd.get_float(key.upper() + 'A', None, above=0.)
            cv, ca = self.plim[key]
            self.plim[key] = (min(hv, v) if v else cv,
                              min(ha, a) if a else ca)

    cmd_CNC_AXIS_STOP_help = "Stop an extra axis at once"

    def cmd_CNC_AXIS_STOP(self, gcmd):
        gcmd.respond_info(self.stop_all())

    cmd_CNC_AXIS_HOME_help = "Home an extra axis on its endstop"

    def cmd_CNC_AXIS_HOME(self, gcmd):
        if self.home == 'none':
            raise gcmd.error(bi("Os %s nemá koncový spínač na referovanie."
                                % (self.label,),
                                "Axis %s has no endstop to home on."
                                % (self.label,)))
        if self.moving:
            raise gcmd.error("Axis %s is moving" % (self.label,))
        saved = self.homed
        self.homed = True              # _check_ready is not for homing
        try:
            self._check_ready()
        finally:
            self.homed = saved
        self.check_guard()
        span = 100000.
        if self.pos_min is not None and self.pos_max is not None:
            span = (self.pos_max - self.pos_min) * 1.2 + 10.
        direction = 1. if self.home == 'max' else -1.
        cur = self.stepper.commanded_pos
        self.moving = True
        try:
            self.stepper.do_homing_move(cur + direction * span,
                                        self.home_speed, self.accel,
                                        False, True, True)
        finally:
            self.moving = False
        self.stepper.do_set_position(self.home_position)
        self.comp = 0.
        self.phys_offset = -self.home_position
        self.homed = True
        self.zeroed = True
        gcmd.respond_info("%s: homed at %.3f" % (self.label,
                                                 self.home_position))

    cmd_CNC_AXIS_PROFILE_help = "Radius of the profile on a rotary axis " \
                                "(largest distance from its axis): RADIUS=22.4"

    def cmd_CNC_AXIS_PROFILE(self, gcmd):
        r = gcmd.get_float('RADIUS', 0., minval=0., maxval=500.)
        if self.moving:
            raise gcmd.error("Axis %s is moving" % (self.label,))
        self.profile_radius = r
        gcmd.respond_info("%s: profile radius %.2f mm, torch above Z %.1f"
                          % (self.label, self.effective_radius(),
                             self.clear_z()))

    cmd_CNC_AXIS_GEOMETRY_help = "Geometry of the rotary axis: Y= HEIGHT= " \
        "TABLE_Z= CLEARANCE= RADIUS= CHUCK_LEN= CHUCK_DIA="

    def cmd_CNC_AXIS_GEOMETRY(self, gcmd):
        names = (('Y', 'axis_y', None), ('HEIGHT', 'axis_height', 0.),
                 ('TABLE_Z', 'table_z', None), ('CLEARANCE', 'clearance', 0.),
                 ('RADIUS', 'max_radius', 1.),
                 ('CHUCK_LEN', 'chuck_length', 0.),
                 ('CHUCK_DIA', 'chuck_dia', 0.),
                 ('CHUCK_BORE', 'chuck_bore', 0.),
                 ('CHUCK_RADIUS', 'chuck_radius', 0.),
                 ('GAP', 'keepout_gap', 0.), ('ZGAP', 'keepout_zgap', 0.),
                 ('KEEPOUT', 'keepout', 0.),
                 ('TABLE_X', 'table_x', 0.), ('TABLE_Y', 'table_y', 0.))
        new = dict(self.geo)
        for par, key in (('GANTRY', 'gantry'), ('CHUCK_PARTS',
                                                'chuck_parts')):
            v = gcmd.get(par, None)
            if v is not None:
                new[key] = v
        for par, key, lo in names:
            v = gcmd.get_float(par, None, minval=lo, maxval=5000.) \
                if lo is not None else gcmd.get_float(par, None,
                                                      minval=-5000.,
                                                      maxval=5000.)
            if v is not None:
                new[key] = v
        self.geo = new
        try:
            self._save_geometry()
        except (IOError, OSError) as e:
            raise gcmd.error("geometry not saved: %s" % (e,))
        gcmd.respond_info("%s geometry: %s" % (self.label, json.dumps(
            self.geo, sort_keys=True)))

    cmd_CNC_AXIS_TOUCH_help = "Touch the bar with the torch from above: " \
        "MODE=align1|align2|axis [DIST=60] [F=300] [PROFILE_H=40]"

    def cmd_CNC_AXIS_TOUCH(self, gcmd):
        mode = gcmd.get('MODE', 'align1').lower()
        if mode not in ('align1', 'align2', 'axis'):
            raise gcmd.error("MODE must be align1, align2 or axis")
        if self.role != 'rotary_a':
            raise gcmd.error("Touching is for the rotary axis of a bar")
        probe = self.printer.lookup_object('cnc_probe', None)
        if probe is None:
            raise gcmd.error(bi("Bez sondy sa dotyk nedá urobiť.",
                                "A touch needs a [cnc_probe]."))
        if self.moving:
            raise gcmd.error("Axis %s is moving" % (self.label,))
        dist = gcmd.get_float('DIST', 60., above=0., maxval=400.)
        feed = gcmd.get_float('F', 300., above=0.)
        toolhead = self.printer.lookup_object('toolhead')
        start = toolhead.get_position()
        res = probe.probe_down(dist, feed)
        if not res or not res.get('success'):
            raise gcmd.error(bi("Dotyk sa nepodaril, horák nič nenašiel.",
                                "Touch failed: the torch found nothing."))
        z = res['position'][2]
        y = res['position'][1]
        # back up to where the touch began
        probe.motion.lift_to(start[2])
        if mode == 'axis':
            ph = gcmd.get_float('PROFILE_H', None, above=0., maxval=1000.)
            if ph is None:
                raise gcmd.error("PROFILE_H is needed for MODE=axis")
            h = z - self.geo['table_z'] - ph / 2.
            if h < 0.:
                raise gcmd.error(bi("Z dotyku vychádza pod stolom, "
                                    "skontroluj výšku profilu.",
                                    "The touch is below the table: check "
                                    "the profile height."))
            self.geo['axis_height'] = h
            self.geo['axis_y'] = y
            self._save_geometry()
            gcmd.respond_info("%s axis: Y %.2f, height %.2f mm above the "
                              "table" % (self.label, y, h))
        else:
            self.align_pts[1 if mode == 'align1' else 2] = (y, z)
            gcmd.respond_info("%s touch %s: Y %.3f Z %.3f"
                              % (self.label, mode[-1], y, z))

    cmd_CNC_AXIS_ALIGN_help = "Level a flat top wall from two touches: " \
        "[Y1= Z1= Y2= Z2=] [APPLY=1]"

    def cmd_CNC_AXIS_ALIGN(self, gcmd):
        if self.role != 'rotary_a':
            raise gcmd.error("Aligning is for the rotary axis of a bar")
        p1 = self.align_pts.get(1)
        p2 = self.align_pts.get(2)
        y1 = gcmd.get_float('Y1', p1[0] if p1 else None)
        z1 = gcmd.get_float('Z1', p1[1] if p1 else None)
        y2 = gcmd.get_float('Y2', p2[0] if p2 else None)
        z2 = gcmd.get_float('Z2', p2[1] if p2 else None)
        if None in (y1, z1, y2, z2):
            raise gcmd.error(bi("Najprv sprav dva dotyky hornej steny.",
                                "Touch the top wall in two places first."))
        try:
            tilt = tilt_of(y1, z1, y2, z2)
        except ValueError:
            raise gcmd.error(bi("Body dotyku sú príliš blízko (aspoň 5 mm "
                                "v Y).", "The touch points are too close "
                                "(at least 5 mm in Y)."))
        if abs(tilt) > 45.:
            raise gcmd.error(bi("Sklon %.1f° je príliš veľký, steny nie sú "
                                "rovnaké." % (tilt,),
                                "A slope of %.1f deg is too large: not the "
                                "same wall." % (tilt,)))
        fix = -tilt
        self.last_align = {'tilt': round(tilt, 3), 'correction': round(fix, 3),
                           'applied': False}
        gcmd.respond_info("%s tilt %.3f deg, correction %.3f deg"
                          % (self.label, tilt, fix))
        if gcmd.get_int('APPLY', 0):
            self.move_to(self.get_position() + fix, self._speed(gcmd))
            self._zero()
            self.last_align['applied'] = True
            self.align_pts = {}
            gcmd.respond_info("%s levelled, zero set" % (self.label,))

    # ---- web -------------------------------------------------------
    def _handle_web_stop(self, web_request):
        for _, ax in self.printer.lookup_objects('cnc_axis'):
            ax.stop_axis('stop')
        web_request.send({'stopped': True})

    def get_status(self, eventtime=None):
        st = {
            'name': self.name, 'label': self.label, 'kind': self.kind,
            'role': self.role, 'unit': self.unit,
            'position': round(self.get_position(), 4),
            'moving': self.moving, 'homed': self.homed,
            'zeroed': self.zeroed, 'can_home': self.home != 'none',
            'min': self.pos_min, 'max': self.pos_max,
            'max_speed': self.max_speed, 'accel': self.accel,
            'backlash': self.backlash, 'last_stop': self.stop_reason,
            'follower': self.follower_name or '', 'path': self.path,
        }
        if self.kind == 'rotary' and self.guard:
            toolhead = self.printer.lookup_object('toolhead', None)
            torch_z = None
            if toolhead is not None:
                try:
                    torch_z = round(toolhead.get_position()[2], 3)
                except Exception:
                    torch_z = None
            st.update({
                'guard': True,
                'geometry': dict(self.geo, chuck_x=self.chuck_x()),
                'keepout_xmax': self.keepout_xmax(),
                'profile_radius': self.profile_radius,
                'radius': self.effective_radius(),
                'clear_z': round(self.clear_z(), 3), 'torch_z': torch_z,
                'align': self.last_align,
                'align_points': dict((str(k), v) for k, v
                                     in self.align_pts.items()),
            })
        return st


def load_config_prefix(config):
    return CncAxis(config)
