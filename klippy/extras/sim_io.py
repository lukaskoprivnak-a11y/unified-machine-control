# -*- coding: utf-8 -*-
# Drive simulated MCU inputs from the host (testing without hardware)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Only works with a Linux MCU built with CONFIG_LINUX_GPIO_SIM: the
# gpio_sim_set command does not exist in any real firmware, so this module
# refuses to start on real hardware.
#
# [sim_io]
# plasma_arc_ok_pin: ...  # optional: simulate a plasma source that reports
# plasma_arc_delay: 0.2   # arc OK this long after the torch relay is on
# sheet_probe_pin: ...    # optional: input closed by SIM_SHEET when there
#                         # is no [cnc_probe] (e.g. the [probe] of a printer)
#
# SIM_INPUT PIN=<pin> VALUE=<0|1>  set the electrical level of an input
# SIM_ARC FAIL=<0|1>               the arc does not ignite
# SIM_ARC LOSS=1                   the arc goes out now (while burning)
# SIM_SHEET Z=<z> WARP=<mm> [SHAPE=bowl|saddle|wave] [OFF=1]
#   a virtual sheet: the probe input of [cnc_probe] (or sheet_probe_pin)
#   closes whenever the tool is at or below the sheet surface (floating
#   head, bed probe). Z is the machine
#   Z of the surface at the sheet centre, WARP the height of the bend.
# SIM_PROFILE Y=<y> Z=<z> TILT=<deg> [WIDTH=<mm>] [AXIS=a] [OFF=1]
#   a virtual flat top wall of a bar on the rotary axis: centred on Y at
#   height Z, WIDTH wide, tilted by TILT degrees plus the angle of the
#   rotary axis AXIS (a positive angle raises the +Y side), so touching it
#   in two places and levelling with CNC_AXIS_ALIGN works.

import math

SET_CMD = "gpio_sim_set pin=%u value=%c"
SHEET_POLL = 0.004

# Levels set with SIM_INPUT. A restart of the simulated MCU forgets its
# line states (a real switch would stay where it is), so they are sent
# again after every (firmware) restart. Module level, so it survives the
# host restart inside the same klippy process.
SIM_LEVELS = {}

def parse_pin(desc):
    desc = desc.strip()
    inverted = False
    while desc and desc[0] in '^~!':
        if desc[0] == '!':
            inverted = True
        desc = desc[1:].strip()
    mcu_name = 'mcu'
    if ':' in desc:
        mcu_name, desc = [s.strip() for s in desc.split(':', 1)]
    return mcu_name, desc, inverted

class SimIO:
    def __init__(self, config):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        self.arc_pin = config.get('plasma_arc_ok_pin', None)
        self.arc_delay = config.getfloat('plasma_arc_delay', 0.2, minval=0.)
        self.arc_fail = False
        self.arc_on = False
        self.torch_on = False
        self.arc_timer = self.reactor.register_timer(self._arc_ignite)
        self.sheet = None
        self.sheet_contact = None
        self.sheet_probe_pin = config.get('sheet_probe_pin', None)
        self.probe_pin = None
        self.sheet_timer = self.reactor.register_timer(self._sheet_poll)
        self.cmds = {}
        self.printer.register_event_handler("klippy:connect",
                                            self._handle_connect)
        self.printer.register_event_handler("cnc:tool_state",
                                            self._handle_tool_state)
        gcode = self.printer.lookup_object('gcode')
        # Usable while shut down too (release a simulated E-stop)
        gcode.register_command('SIM_INPUT', self.cmd_SIM_INPUT,
                               when_not_ready=True,
                               desc=self.cmd_SIM_INPUT_help)
        gcode.register_command('SIM_ARC', self.cmd_SIM_ARC,
                               desc=self.cmd_SIM_ARC_help)
        gcode.register_command('SIM_SHEET', self.cmd_SIM_SHEET,
                               desc=self.cmd_SIM_SHEET_help)
        gcode.register_command('SIM_PROFILE', self.cmd_SIM_PROFILE,
                               desc=self.cmd_SIM_PROFILE_help)
    def _handle_connect(self):
        # The simulated inputs must work while a program waits inside M3
        # (G-code mutex held): register them as realtime commands
        machine = self.printer.lookup_object('machine', None)
        motion = getattr(machine, 'motion', None)
        if motion is not None:
            motion.register_realtime_params('SIM_ARC', self.cmd_SIM_ARC)
            motion.register_realtime_params('SIM_INPUT', self.cmd_SIM_INPUT)
        names = set(['mcu'])
        for pin in (self.arc_pin, self.sheet_probe_pin):
            if pin is not None:
                names.add(parse_pin(pin)[0])
        for name in names:
            self._lookup(name)
        if self.arc_pin is not None:
            self._set_arc(False)
        for pin_desc, value in sorted(SIM_LEVELS.items()):
            self.set_input(pin_desc, value, remember=False)
        probe = self.printer.lookup_object('cnc_probe', None)
        if probe is not None:
            self.probe_pin = probe.pin_desc
        elif self.sheet_probe_pin is not None:
            self.probe_pin = self.sheet_probe_pin
        # A simulated signal comes from outside: it must not wait for a
        # running G-code line (CNC mode realtime commands)
        motion = self.printer.lookup_object('cnc_motion', None)
        if motion is not None:
            motion.register_realtime_params('SIM_INPUT', self.cmd_SIM_INPUT)
            motion.register_realtime_params('SIM_ARC', self.cmd_SIM_ARC)
    def _lookup(self, mcu_name):
        if mcu_name in self.cmds:
            return self.cmds[mcu_name]
        obj = 'mcu' if mcu_name == 'mcu' else 'mcu ' + mcu_name
        mcu = self.printer.lookup_object(obj, None)
        cmd = mcu.try_lookup_command(SET_CMD) if mcu is not None else None
        if cmd is None:
            raise self.printer.config_error(
                "[sim_io] needs a simulated MCU (CONFIG_LINUX_GPIO_SIM),"
                " '%s' is not one" % (mcu_name,))
        self.cmds[mcu_name] = cmd
        return cmd
    def set_input(self, pin_desc, value, remember=True):
        # value is the electrical level of the line
        mcu_name, pin, inverted = parse_pin(pin_desc)
        self._lookup(mcu_name).send([pin, 1 if value else 0])
        if remember:
            SIM_LEVELS['%s:%s' % (mcu_name, pin)] = 1 if value else 0
    def set_active(self, pin_desc, active):
        # active respects the '!' of the pin description
        inverted = parse_pin(pin_desc)[2]
        self.set_input(pin_desc, bool(active) != inverted)
    # Plasma source simulation
    def _set_arc(self, on):
        self.arc_on = on
        self.set_active(self.arc_pin, on)
    def _arc_ignite(self, eventtime):
        if self.torch_on and not self.arc_fail:
            self._set_arc(True)
        return self.reactor.NEVER
    def _handle_tool_state(self, name, value):
        if self.arc_pin is None:
            return
        self.torch_on = bool(value)
        if value:
            self.reactor.update_timer(
                self.arc_timer, self.reactor.monotonic() + self.arc_delay)
        else:
            self.reactor.update_timer(self.arc_timer, self.reactor.NEVER)
            if self.arc_on:
                self._set_arc(False)
    cmd_SIM_INPUT_help = "Set a simulated input: SIM_INPUT PIN=<pin>" \
                         " VALUE=<0|1>"
    def cmd_SIM_INPUT(self, gcmd):
        self.set_input(gcmd.get('PIN'), gcmd.get_int('VALUE', minval=0,
                                                     maxval=1))
        gcmd.respond_info("Simulated input %s = %d" % (
            gcmd.get('PIN'), gcmd.get_int('VALUE')))
    cmd_SIM_ARC_help = "Simulated plasma source: SIM_ARC FAIL=<0|1>" \
                       " LOSS=1"
    def cmd_SIM_ARC(self, gcmd):
        if self.arc_pin is None:
            raise gcmd.error("plasma_arc_ok_pin not set in [sim_io]")
        self.arc_fail = bool(gcmd.get_int('FAIL', int(self.arc_fail),
                                          minval=0, maxval=1))
        if gcmd.get_int('LOSS', 0, minval=0, maxval=1) and self.arc_on:
            self._set_arc(False)
        gcmd.respond_info("Simulated arc: fail=%d torch=%d arc=%d" % (
            self.arc_fail, self.torch_on, self.arc_on))
    # Virtual sheet for the floating head probe
    def sheet_z(self, x, y):
        sh = self.sheet
        if sh.get('kind') == 'profile':
            ax = self.printer.lookup_object('cnc_axis ' + sh['axis'], None)
            ang = sh['tilt'] + (ax.get_position() if ax is not None else 0.)
            dy = y - sh['y']
            if abs(dy) > sh['width'] / 2.:
                return -1e9       # beside the wall: nothing to touch
            return sh['z'] + dy * math.tan(math.radians(ang))
        kin = self.printer.lookup_object('toolhead').get_kinematics()
        st = kin.get_status(None)
        lo, hi = st['axis_minimum'], st['axis_maximum']
        u = (x - lo[0]) / max(1., hi[0] - lo[0])
        v = (y - lo[1]) / max(1., hi[1] - lo[1])
        if sh['shape'] == 'saddle':
            f = (2. * u - 1.) ** 2 - (2. * v - 1.) ** 2
        elif sh['shape'] == 'wave':
            f = math.sin(2. * math.pi * u) * math.sin(math.pi * v)
        else:
            # bowl: the edges are higher than the centre
            f = ((2. * u - 1.) ** 2 + (2. * v - 1.) ** 2) / 2.
        return sh['z'] + sh['warp'] * f
    def _live_position(self):
        toolhead = self.printer.lookup_object('toolhead')
        kin = toolhead.get_kinematics()
        mcu = self.printer.lookup_object('mcu')
        pt = mcu.estimated_print_time(self.reactor.monotonic())
        pos = {}
        for s in kin.get_steppers():
            pos[s.get_name()] = s.mcu_to_commanded_position(
                s.get_past_mcu_position(pt))
        return kin.calc_position(pos)
    def _sheet_poll(self, eventtime):
        if self.sheet is None or self.probe_pin is None:
            return self.reactor.NEVER
        try:
            x, y, z = self._live_position()[:3]
        except Exception:
            return eventtime + 0.1
        contact = z <= self.sheet_z(x, y) + 1e-6
        if contact != self.sheet_contact:
            self.sheet_contact = contact
            self.set_active(self.probe_pin, contact)
        return eventtime + SHEET_POLL
    cmd_SIM_SHEET_help = "Virtual sheet for the probe: SIM_SHEET Z=<z>" \
                         " WARP=<mm> [SHAPE=bowl|saddle|wave] [OFF=1]"
    def cmd_SIM_SHEET(self, gcmd):
        if self.probe_pin is None:
            raise gcmd.error("SIM_SHEET needs a [cnc_probe] or"
                             " sheet_probe_pin")
        if gcmd.get_int('OFF', 0, minval=0, maxval=1):
            self.sheet = None
            self.reactor.update_timer(self.sheet_timer, self.reactor.NEVER)
            self.sheet_contact = None
            self.set_active(self.probe_pin, False)
            gcmd.respond_info("Simulated sheet off")
            return
        shape = gcmd.get('SHAPE', 'bowl').lower()
        if shape not in ('bowl', 'saddle', 'wave'):
            raise gcmd.error("SHAPE must be bowl, saddle or wave")
        self.sheet = {'z': gcmd.get_float('Z'),
                      'warp': gcmd.get_float('WARP', 0.), 'shape': shape}
        self.sheet_contact = None
        self.reactor.update_timer(self.sheet_timer, self.reactor.NOW)
        gcmd.respond_info("Simulated sheet: Z%.3f warp %.3f (%s)" % (
            self.sheet['z'], self.sheet['warp'], shape))
    cmd_SIM_PROFILE_help = "Virtual tilted top wall of a bar: SIM_PROFILE" \
                           " Y= Z= TILT=<deg> [WIDTH=] [AXIS=a] [OFF=1]"
    def cmd_SIM_PROFILE(self, gcmd):
        if self.probe_pin is None:
            raise gcmd.error("SIM_PROFILE needs a [cnc_probe] or"
                             " sheet_probe_pin")
        if gcmd.get_int('OFF', 0, minval=0, maxval=1):
            self.sheet = None
            self.reactor.update_timer(self.sheet_timer, self.reactor.NEVER)
            self.sheet_contact = None
            self.set_active(self.probe_pin, False)
            gcmd.respond_info("Simulated profile off")
            return
        axis = gcmd.get('AXIS', 'a')
        self.sheet = {'kind': 'profile', 'y': gcmd.get_float('Y'),
                      'z': gcmd.get_float('Z'),
                      'tilt': gcmd.get_float('TILT', 0., minval=-45.,
                                             maxval=45.),
                      'width': gcmd.get_float('WIDTH', 40., above=5.),
                      'axis': axis, 'warp': 0., 'shape': 'profile'}
        self.sheet_contact = None
        self.reactor.update_timer(self.sheet_timer, self.reactor.NOW)
        gcmd.respond_info("Simulated profile: Y%.2f Z%.2f tilt %.2f deg"
                          " width %.1f" % (self.sheet['y'], self.sheet['z'],
                                           self.sheet['tilt'],
                                           self.sheet['width']))
    def get_status(self, eventtime=None):
        return {'arc_fail': self.arc_fail, 'arc_on': self.arc_on,
                'torch_on': self.torch_on, 'sheet': self.sheet}

def load_config(config):
    return SimIO(config)
