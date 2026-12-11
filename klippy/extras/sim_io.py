# Drive simulated MCU inputs from the host (testing without hardware)
#
# Copyright (C) 2026  LuKo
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
#
# SIM_INPUT PIN=<pin> VALUE=<0|1>  set the electrical level of an input
# SIM_ARC FAIL=<0|1>               the arc does not ignite
# SIM_ARC LOSS=1                   the arc goes out now (while burning)

SET_CMD = "gpio_sim_set pin=%u value=%c"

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
    def _handle_connect(self):
        names = set(['mcu'])
        if self.arc_pin is not None:
            names.add(parse_pin(self.arc_pin)[0])
        for name in names:
            self._lookup(name)
        if self.arc_pin is not None:
            self._set_arc(False)
        for pin_desc, value in sorted(SIM_LEVELS.items()):
            self.set_input(pin_desc, value, remember=False)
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
    def get_status(self, eventtime=None):
        return {'arc_fail': self.arc_fail, 'arc_on': self.arc_on,
                'torch_on': self.torch_on}

def load_config(config):
    return SimIO(config)
