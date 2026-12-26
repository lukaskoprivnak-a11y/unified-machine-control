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
# set in machine.cfg ([chuck], [table]; CNC_AXIS_GEOMETRY changes them only
# until the restart, CNC_AXIS_SAVE writes them to the config). Rotating
# does not replace the E-stop, which is hardware.
import json
import logging
import math
from .cnc_text import bi
from . import machine_layout

DT = 0.04              # one step of the motion (seconds)
LOOK = 0.12            # how far ahead the steps are committed (seconds)
MIN_V = 0.05           # slowest speed of a step (units/s)
GEO_KEYS = ('axis_y', 'axis_height', 'table_z', 'clearance', 'max_radius',
            'chuck_length', 'chuck_dia', 'chuck_bore', 'chuck_radius',
            'keepout_gap', 'keepout_zgap', 'keepout', 'table_x', 'table_y',
            'chuck_side')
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
               'table_x': 0., 'table_y': 0.,
               # the side of the front chuck: 0 = beyond the maximum of X
               # (as before), 1 = beyond X0 (the parts of the chuck then
               # are "height : X up to which they fill" and the gantry
               # reach counts towards -X)
               'chuck_side': 0.,
               # the work window of a bar in X (the whole travel when 0/0)
               'work_min_x': 0., 'work_max_x': 0.}


def geometry_from_layout(layout):
    # the geometry of the axis A from [table] and [chuck] of machine.cfg
    # (the defaults when there is no [chuck]: the axis only turns)
    out = {}
    if layout is None or layout.chuck is None:
        return out
    t, c = layout.table, layout.chuck
    out['axis_y'] = c['axis_y']
    out['axis_height'] = c['axis_z'] - t['grate_z']
    out['table_z'] = t['grate_z']
    out['clearance'] = c['clearance']
    out['max_radius'] = c['max_radius']
    out['chuck_length'] = c['length']
    out['chuck_dia'] = c['diameter']
    out['chuck_bore'] = c['bore']
    out['chuck_radius'] = c['radius']
    out['keepout_gap'] = c['keepout_gap']
    out['keepout_zgap'] = c['keepout_zgap']
    out['keepout'] = 1. if c['collision_check'] else 0.
    out['table_x'] = t['size_x']
    out['table_y'] = t['size_y']
    out['chuck_side'] = 1. if c['side'] == 'left' else 0.
    out['work_min_x'] = c['work_min_x']
    out['work_max_x'] = c['work_max_x']
    # without the heights of the parts the whole jaw end counts at every
    # height and the gantry reaches nothing beyond the torch
    out['gantry'] = c['gantry'] or '0:0'
    out['chuck_parts'] = c['parts'] or '100000:%g' % (c['jaw_end'],)
    return out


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


def keepout_limit_min(gantry, chuck, gap, zgap=None):
    # The mirror of keepout_limit for a chuck beyond X0: the least X of the
    # torch. gantry: [(z_from, reach)]: the part reaches `reach` mm beyond
    # the torch in -X. chuck: [(z_top, x_to)]: a part of the chuck fills
    # the heights 0..z_top up to the X x_to. Returns None when nothing can
    # meet.
    if zgap is None:
        zgap = gap
    best = None
    for zf, reach in gantry:
        for zt, xe in chuck:
            if zf < zt + zgap:
                lim = xe + gap + reach
                if best is None or lim > best:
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
        self.layout = machine_layout.get_layout(config) \
            if self.role == 'rotary_a' else None
        machine_layout.reject_moved(config, self.layout)
        self.geo.update(geometry_from_layout(self.layout))
        self.geo_cfg = dict(self.geo)   # what machine.cfg says
        self.follower_name = config.get('follower', None)
        if self.follower_name and self.home != 'none':
            raise config.error("[cnc_axis %s]: a follower cannot be "
                               "combined with homing" % (self.name,))
        self.follower = None
        self.batch = bool(self.printer.get_start_args().get('debuginput'))
        self.homing = False       # inside G28: nothing blocks homing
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
        # the path mode was started by a program (from the file): the core
        # turns it off by itself when the program ends, is cancelled or
        # fails, so that the axis can be turned by hand again
        self.path_prog = False
        self.path_timer = None
        # the height of the bar was found by a touch (MODE=axis) and nothing
        # that changes it has happened since
        self.height_touched = False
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
                    'SAVE', 'PROFILE', 'TOUCH', 'ALIGN', 'PATH', 'TEST'):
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
                                            self._handle_cycle_stop)
        self.printer.register_event_handler("homing:home_rails_end",
                                            self._handle_rehome)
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
        if g['keepout'] < 0.5 or g['chuck_side'] > 0.5:
            return None
        return keepout_limit(parse_parts(g['gantry']),
                             parse_parts(g['chuck_parts']), g['keepout_gap'],
                             g['keepout_zgap'])

    def keepout_xmin(self):
        # The least X of the torch with the chuck beyond X0 (None = not
        # checked or the chuck is on the other side)
        g = self.geo
        if g['keepout'] < 0.5 or g['chuck_side'] < 0.5:
            return None
        return keepout_limit_min(parse_parts(g['gantry']),
                                 parse_parts(g['chuck_parts']),
                                 g['keepout_gap'], g['keepout_zgap'])

    def chuck_x(self):
        parts = parse_parts(self.geo['chuck_parts'])
        if self.geo['chuck_side'] > 0.5:
            return max([p[1] for p in parts]) if parts else 0.
        return min([p[1] for p in parts]) if parts else 0.

    def _install_keepout(self):
        toolhead = self.printer.lookup_object('toolhead')
        kin = toolhead.get_kinematics()
        orig = kin.check_move
        me = self

        def check_move(move):
            orig(move)
            if me.homing:
                return       # homing is never blocked: the config rules
            if me.path and me.geo['work_max_x'] > me.geo['work_min_x']:
                x = move.end_pos[0]
                if x < me.geo['work_min_x'] - 1e-9 \
                        or x > me.geo['work_max_x'] + 1e-9:
                    raise move.move_error(bi(
                        "X %.1f mm je mimo pracovného priestoru profilu "
                        "(work_min_x %.1f, work_max_x %.1f v [chuck])."
                        % (x, me.geo['work_min_x'], me.geo['work_max_x']),
                        "X %.1f mm is outside the work window of a bar "
                        "(work_min_x %.1f, work_max_x %.1f in [chuck])."
                        % (x, me.geo['work_min_x'], me.geo['work_max_x'])))
            lo = me.keepout_xmin()
            if lo is not None and move.end_pos[0] < lo - 1e-9:
                raise move.move_error(bi(
                    "Zrážka so skľučovadlom pri X0: X %.1f mm je pod "
                    "hranicou %.1f mm (suport a nosník portálu musia "
                    "zostať %.0f mm od častí skľučovadla v rovnakej "
                    "výške)."
                    % (move.end_pos[0], lo, me.geo['keepout_gap']),
                    "Collision with the chuck beyond X0: X %.1f mm is "
                    "below the limit %.1f mm (the carriage and the gantry "
                    "beam must stay %.0f mm from the parts of the chuck at "
                    "the same height)."
                    % (move.end_pos[0], lo, me.geo['keepout_gap'])))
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
        # G28 (also the macro of [homing_override]) sets the flag
        gcode = self.printer.lookup_object('gcode')
        g28 = gcode.register_command('G28', None)
        if g28 is not None:
            def home_all(gcmd):
                me.homing = True
                try:
                    g28(gcmd)
                finally:
                    me.homing = False
            gcode.register_command('G28', home_all,
                                   desc=gcode.gcode_help.get('G28'))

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

    def _check_ready(self, prog=False):
        # prog: a command of the running program itself (CNC_AXIS_PATH from
        # the file): the program owns the machine, only a shutdown or a
        # moving axis stops it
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
        if prog:
            if self.home != 'none' and not self.homed:
                raise self._error(bi(
                    "Os %s najprv referuj." % (self.label,),
                    "Home axis %s first." % (self.label,)))
            return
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

    def _handle_cycle_stop(self, *args):
        # a feed hold only stops the axis; a cycle stop ends the program
        self.stop_axis('stop')
        if self.path and self.path_prog:
            self.reactor.register_callback(self._auto_path_off)

    def _handle_rehome(self, *args):
        # the reference of the machine is lost: the height must be found
        # again
        self.height_touched = False

    def _auto_path_off(self, eventtime=None):
        # A program that started the path mode is over (or was stopped or
        # failed): back to the manual mode of the axis
        if not (self.path and self.path_prog) or self.printer.is_shutdown():
            return
        try:
            self._path_off(None, locked=True)
        except Exception:
            logging.exception("cnc_axis: path mode off failed")

    def _path_watch(self, eventtime):
        if not (self.path and self.path_prog):
            self.path_timer = None
            return self.reactor.NEVER
        sd = self.printer.lookup_object('virtual_sdcard', None)
        if sd is not None and sd.is_active():
            return eventtime + 0.25
        # a held program (feed hold, pause) goes on from where it stopped
        ps = self.printer.lookup_object('print_stats', None)
        if ps is not None and ps.get_status(eventtime).get(
                'state') in ('printing', 'paused'):
            return eventtime + 0.25
        self.path_timer = None
        self._auto_path_off()
        return self.reactor.NEVER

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
        sd = self.printer.lookup_object('virtual_sdcard', None)
        # allowed from the running program only: by hand the axis stays
        # forbidden while a program is loaded
        prog = sd is not None and sd.is_cmd_from_sd()
        self._check_ready(prog=prog)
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
        self.path_prog = prog
        if prog and self.path_timer is None:
            self.path_timer = self.reactor.register_timer(
                self._path_watch, self.reactor.monotonic() + 0.5)
        gcmd.respond_info("%s: path mode on" % (self.label,))

    def _path_off(self, gcmd=None, locked=False):
        # locked: called outside a command (a timer, an event): the G-code
        # mutex is taken for the scripts
        if not self.path:
            return
        toolhead = self.printer.lookup_object('toolhead')
        if not self.printer.is_shutdown():
            toolhead.wait_moves()
        gcode = self.printer.lookup_object('gcode')
        run = gcode.run_script if locked else gcode.run_script_from_command
        steppers = [self.stepper] + ([self.follower] if self.follower
                                     else [])
        for st in steppers:
            if st.axis_gcode_id is not None:
                run("MANUAL_STEPPER STEPPER=%s GCODE_AXIS="
                    % (st.get_name().split()[1],))
        self.path = False
        self.path_prog = False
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
        toolhead = self.printer.lookup_object('toolhead')
        cur = toolhead.get_position()
        self._check_path_move(gcmd, cur, gcmd.get_float('X', None),
                              gcmd.get_float('Y', None),
                              gcmd.get_float('Z', None), a, ds)
        if a is not None:
            words.append('A%.5f' % (a,))
            if self.follower is not None:
                words.append('B%.5f' % (a,))
        motion = self.printer.lookup_object('cnc_motion', None)
        if motion is not None:
            motion.path_ds = ds       # cnc_motion feeds the segments
        else:
            toolhead.path_d_next = ds
        # MACHINE coordinates (like G53): the program of a profile is made
        # for the geometry of the axis (table_z, axis_height, axis_y), a
        # work offset (G54, G92, a tool length) must not move it
        gm = self.printer.lookup_object('gcode_move')
        saved_base = list(gm.base_position)
        saved_abs = gm.absolute_coord
        gm.base_position[:3] = [0., 0., 0.]
        gm.absolute_coord = True
        try:
            gcode = self.printer.lookup_object('gcode')
            gcode.run_script_from_command(
                'G1 %s F%.3f' % (' '.join(words), f))
        finally:
            gm.base_position[:3] = saved_base[:3]
            gm.absolute_coord = saved_abs
            toolhead.path_d_next = None
            if motion is not None:
                motion.path_ds = 0.

    def axis_z(self):
        # the machine Z of the axis of the bar
        return self.geo['table_z'] + self.geo['axis_height']

    def _check_path_move(self, gcmd, cur, x, y, z, a, ds):
        # Two things a path move must never do, whoever wrote the program:
        # go into the axis of the bar, and turn the bar (a rapid move that
        # changes A) while the torch is below the highest point the bar
        # reaches while it turns
        tz = cur[2] if z is None else z
        if tz < self.axis_z() + 1.:
            raise gcmd.error(bi(
                "CNC_PATH: Z %.2f mm je pod osou tyče (Z %.2f mm). Program "
                "má zlé súradnice, pohyb sa nevykoná."
                % (tz, self.axis_z()),
                "CNC_PATH: Z %.2f mm is below the axis of the bar (Z %.2f "
                "mm). The program has wrong coordinates, the move is "
                "refused." % (tz, self.axis_z())))
        if a is None or ds > 0. or not self.guard:
            return
        if abs(a - self.get_position()) < 0.5:
            return
        need = self.clear_z()
        if cur[2] + 1e-6 < need or tz + 1e-6 < need:
            raise gcmd.error(bi(
                "CNC_PATH: tyč sa smie otáčať len s horákom nad Z %.1f mm "
                "(horák je na Z %.1f mm, cieľ Z %.1f mm)."
                % (need, cur[2], tz),
                "CNC_PATH: the bar may turn only with the torch above Z "
                "%.1f mm (the torch is at Z %.1f mm, the target is Z %.1f "
                "mm)." % (need, cur[2], tz)))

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
        # a new radius, or CLEAR=1 (the bar was pushed or changed): the
        # height found by a touch is no longer known
        if abs(r - self.profile_radius) > 0.01 or gcmd.get_int('CLEAR', 0):
            self.height_touched = False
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
                 ('TABLE_X', 'table_x', 0.), ('TABLE_Y', 'table_y', 0.),
                 ('CHUCK_SIDE', 'chuck_side', 0.))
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
        if any(abs(new[k] - self.geo[k]) > 1e-6 for k in
               ('axis_y', 'axis_height', 'table_z')):
            self.height_touched = False
        self.geo = new
        gcmd.respond_info(
            "%s geometry (only until the restart; CNC_AXIS_SAVE writes it "
            "to machine.cfg): %s" % (self.label, json.dumps(
                self.geo, sort_keys=True)))

    cmd_CNC_AXIS_SAVE_help = "Write the measured bar axis (Y, height) to " \
        "[chuck] in machine.cfg like SAVE_CONFIG (restarts; refused in a job)"

    def unsaved(self):
        # the dimensions that differ from machine.cfg: {key: value}
        return dict((k, self.geo[k]) for k in ('axis_y', 'axis_height')
                    if abs(self.geo[k] - self.geo_cfg[k]) > 1e-6)

    def cmd_CNC_AXIS_SAVE(self, gcmd):
        if self.role != 'rotary_a' or self.layout is None \
                or self.layout.chuck is None:
            raise gcmd.error(bi("Bez sekcie [chuck] nie je čo ukladať.",
                                "There is no [chuck] section to save to."))
        if self._job_running():
            raise gcmd.error(bi(
                "Počas úlohy sa machine.cfg neukladá (uloženie reštartuje "
                "jadro). Ulož po skončení úlohy.",
                "machine.cfg is not saved during a job (saving restarts "
                "the core). Save after the job."))
        un = self.unsaved()
        if not un:
            gcmd.respond_info(bi("Nič na uloženie: machine.cfg už platí.",
                                 "Nothing to save: machine.cfg is current."))
            return
        cfg = self.printer.lookup_object('configfile')
        cfg.set('chuck', 'axis_y', '%.3f' % (self.geo['axis_y'],))
        cfg.set('chuck', 'axis_z', '%.3f' % (
            self.geo['axis_height'] + self.geo['table_z'],))
        gcmd.respond_info(bi("Ukladám os tyče do machine.cfg a reštartujem.",
                             "Saving the bar axis to machine.cfg and "
                             "restarting."))
        self.printer.lookup_object('gcode').run_script_from_command(
            "SAVE_CONFIG")

    def _job_running(self):
        ps = self.printer.lookup_object('print_stats', None)
        if ps is not None:
            try:
                if ps.get_status(self.reactor.monotonic()).get(
                        'state') in ('printing', 'paused'):
                    return True
            except Exception:
                pass
        sd = self.printer.lookup_object('virtual_sdcard', None)
        if sd is not None and sd.is_active():
            return True
        return self.path_prog or self.path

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
            self.height_touched = True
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

    def _height_touched(self):
        # known only while the machine keeps its reference (Z homed)
        if not self.height_touched:
            return False
        toolhead = self.printer.lookup_object('toolhead', None)
        if toolhead is None:
            return False
        try:
            kin = toolhead.get_kinematics().get_status(None)
        except Exception:
            return False
        return 'z' in kin['homed_axes']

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
                'unsaved': self.unsaved(),
                'keepout_xmax': self.keepout_xmax(),
                'keepout_xmin': self.keepout_xmin(),
                'profile_radius': self.profile_radius,
                'height_touched': self._height_touched(),
                'radius': self.effective_radius(),
                'clear_z': round(self.clear_z(), 3), 'torch_z': torch_z,
                'align': self.last_align,
                'align_points': dict((str(k), v) for k, v
                                     in self.align_pts.items()),
            })
        return st


def load_config_prefix(config):
    return CncAxis(config)
