# -*- coding: utf-8 -*-
# CNC mode manual tool change (T, M6) with optional tool setter
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# [cnc_toolchange]
# change_x: ...           # machine position for the change (optional:
# change_y: ...           #   without them only Z goes up)
# change_z: ...           # machine Z for the change (default: Z max)
# speed: 3000             # mm/min for the moves to the change position
# auto_g43: True          # apply the length offset of the new tool
# # tool setter (probe input of [cnc_probe], e.g. wired in parallel)
# setter_x: ...           # machine X/Y of the setter (enables measuring)
# setter_y: ...
# setter_z: ...           # machine Z to start probing from
# setter_travel: 60       # max. probing distance down
# setter_feed: 150        # mm/min (first touch)
# setter_slow_feed: 30    # mm/min (second touch, 0 = single touch)
# measure_after_change: True
#
# T<n> (in a program: CNC_TOOL_SELECT T=<n>) selects the next tool. M6:
# spindle stop (waits until it stands still), coolant off, Z up to
# change_z, move to change_x/y, then a feed hold with the message "insert
# tool T<n>". The operator changes the tool and presses Start (resume).
# With a tool setter the new tool is then measured: length = trigger Z -
# reference Z (CNC_TOOL_MEASURE REFERENCE=1 measures the reference tool,
# usually the one the work Z0 was set with). Finally G43 H<n>.
# Cycle stop while waiting cancels the change (the tool stays unknown:
# the old offset is kept, a new M6 is needed).
#
# CNC_TOOL_SET T=<n> [LENGTH=] [DIAMETER=] [NAME="..."], CNC_TOOL_DELETE
# T=<n>, CNC_TOOL_MEASURE [T=<n>] [REFERENCE=1] edit the tool table.

SETTER_BACKOFF = 2.0     # mm up between the fast and the slow touch

class CncToolChange:
    def __init__(self, config):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        machine = self.printer.load_object(config, 'machine')
        if machine.motion is None:
            raise config.error("[cnc_toolchange] requires a CNC machine type"
                               " in [machine]")
        self.motion = machine.motion
        self.coords = machine.coords
        self.change_x = config.getfloat('change_x', None)
        self.change_y = config.getfloat('change_y', None)
        if (self.change_x is None) != (self.change_y is None):
            raise config.error("[cnc_toolchange]: change_x and change_y go"
                               " together")
        self.change_z = config.getfloat('change_z', None)
        self.speed = config.getfloat('speed', 3000., above=0.)
        self.auto_g43 = config.getboolean('auto_g43', True)
        self.setter_x = config.getfloat('setter_x', None)
        self.setter_y = config.getfloat('setter_y', None)
        self.setter_z = config.getfloat('setter_z', None)
        has_setter = [v is not None for v in (self.setter_x, self.setter_y,
                                              self.setter_z)]
        if any(has_setter) and not all(has_setter):
            raise config.error("[cnc_toolchange]: setter_x, setter_y and"
                               " setter_z go together")
        self.has_setter = all(has_setter)
        self.setter_travel = config.getfloat('setter_travel', 60., above=0.)
        self.setter_feed = config.getfloat('setter_feed', 150., above=0.)
        self.setter_slow_feed = config.getfloat('setter_slow_feed', 30.,
                                                minval=0.)
        self.measure_after = config.getboolean('measure_after_change',
                                               self.has_setter)
        if self.measure_after and not self.has_setter:
            raise config.error("[cnc_toolchange]: measure_after_change needs"
                               " setter_x/y/z")
        self.batch = bool(self.printer.get_start_args().get('debugoutput'))
        # State
        self.selected = None      # next tool (T word)
        self.current = 0          # tool in the spindle (0 = unknown)
        self.waiting = False      # M6 waits for the operator
        self.cancelled = False    # cycle stop while waiting
        self.phase = 'idle'       # idle, moving, waiting, measuring
        self.last_measure = None
        self.change_count = 0
        self.printer.register_event_handler("cnc:cycle_stop",
                                            self._handle_cycle_stop)
        gcode = self.printer.lookup_object('gcode')
        gcode.register_command('M6', self.cmd_M6, desc=self.cmd_M6_help)
        for name in ('CNC_TOOL_SELECT', 'CNC_TOOL_SET', 'CNC_TOOL_DELETE',
                     'CNC_TOOL_MEASURE'):
            gcode.register_command(name, getattr(self, 'cmd_' + name),
                                   desc=getattr(self, 'cmd_%s_help'
                                                % (name,)))
    def _handle_cycle_stop(self):
        # The stop ends the hold: M6 must not go on as if resumed
        if self.waiting:
            self.cancelled = True
        self.waiting = False
        self.phase = 'idle'
    def _run(self, script):
        gcode = self.printer.lookup_object('gcode')
        gcode.run_script_from_command(script)
    def _limits(self):
        kin = self.printer.lookup_object('toolhead').get_kinematics()
        st = kin.get_status(None)
        return st['axis_minimum'], st['axis_maximum']
    def _machine_move(self, x=None, y=None, z=None, feed=None):
        words = ''.join(' %s%.3f' % (a, v) for a, v in (('X', x), ('Y', y),
                                                         ('Z', z))
                        if v is not None)
        if words:
            self._run("G53 G1%s F%.0f" % (words, feed or self.speed))
    def _check_homed(self, gcmd, what):
        kin = self.printer.lookup_object('toolhead').get_kinematics()
        homed = kin.get_status(None)['homed_axes']
        if not all(a in homed for a in 'xyz'):
            raise gcmd.error("%s: home all axes first" % (what,))
    # Tool setter
    def _probe_setter(self, gcmd):
        # Returns the machine Z where the tool touches the setter
        probe = self.printer.lookup_object('cnc_probe', None)
        if probe is None:
            raise gcmd.error("Tool setter needs [cnc_probe] (its input)")
        top_z = self._limits()[1][2]
        self._machine_move(z=self.change_z if self.change_z is not None
                           else top_z)
        self._machine_move(x=self.setter_x, y=self.setter_y)
        self._machine_move(z=self.setter_z)
        gcode = self.printer.lookup_object('gcode')
        toolhead = self.printer.lookup_object('toolhead')
        z_min = self._limits()[0][2]
        def touch(feed, travel):
            # Never probe below the Z travel limit of the machine
            travel = min(travel, toolhead.get_position()[2] - z_min)
            if travel <= 0.:
                raise gcmd.error("Tool setter: no Z travel left")
            self._run("SAVE_GCODE_STATE NAME=_cnc_setter\nG91")
            try:
                sub = gcode.create_gcode_command(
                    'G38.2', 'G38.2 Z-%.3f F%.1f' % (travel, feed),
                    {'Z': '-%.3f' % (travel,), 'F': '%.1f' % (feed,)})
                probe.probe(sub, 'G38.2', label='Tool setter')
            finally:
                self._run("RESTORE_GCODE_STATE NAME=_cnc_setter")
            return toolhead.get_position()[2]
        z = touch(self.setter_feed, self.setter_travel)
        if self.setter_slow_feed > 0.:
            # Back off and touch again slowly (short travel)
            self._machine_move(z=min(z + SETTER_BACKOFF, top_z))
            z = touch(self.setter_slow_feed, SETTER_BACKOFF * 2.)
        self._machine_move(z=self.setter_z)
        return z
    def _measure(self, gcmd, tool, reference):
        self.phase = 'measuring'
        try:
            if self.batch:
                # Dry run: no probe input, keep the stored length
                trig = (self.coords.tool_reference or 0.) \
                    + self.coords.tools.get(tool, 0.)
            else:
                trig = self._probe_setter(gcmd)
        finally:
            self.phase = 'idle'
        if reference:
            self.coords.set_tool_reference(trig)
            self.coords.set_tool(tool, z=0.)
            self.last_measure = {'tool': tool, 'trigger_z': trig,
                                 'length': 0., 'reference': True}
            gcmd.respond_info("Tool setter reference: Z%.3f (tool %d,"
                              " length 0)" % (trig, tool))
            return 0.
        ref = self.coords.tool_reference
        if ref is None:
            raise gcmd.error("No tool setter reference yet: measure the"
                             " reference tool with CNC_TOOL_MEASURE"
                             " REFERENCE=1")
        length = trig - ref
        self.coords.set_tool(tool, z=length)
        self.last_measure = {'tool': tool, 'trigger_z': trig,
                             'length': length, 'reference': False}
        gcmd.respond_info("Tool %d length offset %.3f mm" % (tool, length))
        return length
    # Commands
    cmd_CNC_TOOL_SELECT_help = "Select the next tool (T word)"
    def cmd_CNC_TOOL_SELECT(self, gcmd):
        self.selected = gcmd.get_int('T', minval=0)
    cmd_M6_help = "Manual tool change to the selected tool"
    def cmd_M6(self, gcmd):
        tool = gcmd.get_int('T', self.selected if self.selected is not None
                            else self.current, minval=0)
        if tool == self.current and tool != 0:
            gcmd.respond_info("Tool %d already in the spindle" % (tool,))
            return
        self._check_homed(gcmd, 'M6')
        toolhead = self.printer.lookup_object('toolhead')
        toolhead.wait_moves()
        spindle = self.printer.lookup_object('cnc_spindle', None)
        if spindle is not None:
            spindle.stop_and_wait()
        coolant = self.printer.lookup_object('cnc_coolant', None)
        if coolant is not None:
            self._run("M9")
        self.phase = 'moving'
        top_z = self._limits()[1][2]
        self._machine_move(z=self.change_z if self.change_z is not None
                           else top_z)
        self._machine_move(x=self.change_x, y=self.change_y)
        toolhead.wait_moves()
        info = self.coords.tool_info.get(tool, {})
        name = info.get('name') or ''
        msg = "Tool change: insert tool T%d%s, then press Start" % (
            tool, (' (%s)' % (name,)) if name else '')
        gcmd.respond_info(msg)
        if not self.batch:
            self.waiting = True
            self.cancelled = False
            self.phase = 'waiting'
            self.motion.request_hold(quiet=False)
            try:
                self.motion.wait_while_held()
            except Exception:
                self.waiting = False
                self.phase = 'idle'
                gcmd.respond_info("Tool change cancelled")
                raise
            self.waiting = False
            if self.cancelled or self.printer.is_shutdown():
                self.cancelled = False
                self.phase = 'idle'
                raise gcmd.error("Tool change cancelled: tool T%d not"
                                 " confirmed, the tool in the spindle is"
                                 " unchanged" % (tool,))
        self.current = tool
        self.selected = None
        self.change_count += 1
        self.phase = 'idle'
        if self.measure_after and tool:
            if self.coords.tool_reference is None:
                # Nothing to measure against yet: keep the stored length
                gcmd.respond_info("Tool %d not measured: no tool setter"
                                  " reference yet (CNC_TOOL_MEASURE"
                                  " REFERENCE=1)" % (tool,))
            else:
                self._measure(gcmd, tool, reference=False)
        if self.auto_g43:
            if tool and tool not in self.coords.tools:
                gcmd.respond_info("Tool %d is not in the tool table: no"
                                  " length offset" % (tool,))
            self.coords.use_tool_offset(tool if tool in self.coords.tools
                                        else 0)
        # Back up to the change height (the program moves on from here)
        self._machine_move(z=self.change_z if self.change_z is not None
                           else top_z)
    cmd_CNC_TOOL_SET_help = "Set tool table data (LENGTH, DIAMETER, NAME)"
    def cmd_CNC_TOOL_SET(self, gcmd):
        tool = gcmd.get_int('T', minval=1, maxval=999)
        name = gcmd.get('NAME', None)
        if name is not None:
            name = name.strip('"')
        self.coords.set_tool(tool, z=gcmd.get_float('LENGTH', None),
                             diameter=gcmd.get_float('DIAMETER', None,
                                                     minval=0.),
                             name=name)
    cmd_CNC_TOOL_DELETE_help = "Remove a tool from the tool table"
    def cmd_CNC_TOOL_DELETE(self, gcmd):
        tool = gcmd.get_int('T', minval=1)
        if tool not in self.coords.tools:
            raise gcmd.error("Tool %d is not in the tool table" % (tool,))
        self.coords.delete_tool(tool)
    cmd_CNC_TOOL_MEASURE_help = ("Measure the tool on the tool setter"
                                 " (REFERENCE=1: reference tool)")
    def cmd_CNC_TOOL_MEASURE(self, gcmd):
        if not self.has_setter:
            raise gcmd.error("CNC_TOOL_MEASURE: no tool setter"
                             " (setter_x/y/z) in [cnc_toolchange]")
        self._check_homed(gcmd, 'CNC_TOOL_MEASURE')
        tool = gcmd.get_int('T', self.current, minval=0)
        if not tool:
            raise gcmd.error("CNC_TOOL_MEASURE: which tool? (T=)")
        spindle = self.printer.lookup_object('cnc_spindle', None)
        if spindle is not None and spindle.is_running():
            raise gcmd.error("CNC_TOOL_MEASURE: stop the spindle first")
        reference = gcmd.get_int('REFERENCE', 0, minval=0, maxval=1)
        self._measure(gcmd, tool, bool(reference))
        if self.auto_g43 and tool == self.current:
            self.coords.use_tool_offset(tool)
    def get_status(self, eventtime=None):
        return {
            'current': self.current,
            'selected': self.selected,
            'waiting': self.waiting,
            'phase': self.phase,
            'has_setter': self.has_setter,
            'change_count': self.change_count,
            'last_measure': self.last_measure,
        }

def load_config(config):
    return CncToolChange(config)
