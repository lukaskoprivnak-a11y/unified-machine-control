# -*- coding: utf-8 -*-
# CNC mode work coordinate systems (G54-G59, G92, G10, G53, G43)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Klipper converts G-code positions with gcode_move.base_position
# (machine = gcode + base). In CNC mode the base is composed of:
#   base = homing_position (Klipper SET_GCODE_OFFSET)
#        + offset of the active work system (G54..G59)
#        + G92 offset
#        + tool length offset (Z, G43)
# Work offsets and the tool table (length, diameter, name of each tool,
# reference height of the tool setter) are stored in a JSON file next to
# the printer config so that they survive a restart. G92 is not stored (it is
# a temporary shift, cleared by restart and by G92.1).
import json, logging, os

WCS_NAMES = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59']
AXES = 'XYZ'

class CncCoords:
    def __init__(self, config, cnc_motion):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        self.motion = cnc_motion
        start_args = self.printer.get_start_args()
        cfg_dir = os.path.dirname(os.path.abspath(
            start_args.get('config_file', 'printer.cfg')))
        self.filename = os.path.expanduser(config.get(
            'offsets_file', os.path.join(cfg_dir, 'cnc_offsets.json')))
        self.wcs = [[0., 0., 0.] for _ in WCS_NAMES]
        self.active = 0
        self.g92 = [0., 0., 0.]
        self.tools = {}         # tool -> length offset (Z)
        self.tool_info = {}     # tool -> {'diameter': d, 'name': text}
        self.tool_reference = None  # tool setter trigger Z of length 0
        self.tool_offset = 0.
        self.tool_number = 0
        self.gcode_move = None
        # Batch mode (klippy -o, tests) is a dry run: nothing is stored
        self.persist = start_args.get('debugoutput') is None
        if self.persist:
            self._load()
        gcode = self.printer.lookup_object('gcode')
        for idx, name in enumerate(WCS_NAMES):
            gcode.register_command(
                name, (lambda gcmd, idx=idx: self.cmd_select(gcmd, idx)),
                desc="Select work coordinate system %s" % (name,))
        for cmd in ['G10', 'G53', 'G43', 'G43.1', 'G49', 'G92.1']:
            gcode.register_command(cmd, getattr(self, 'cmd_' +
                                                cmd.replace('.', '_')))
        gcode.register_command('CNC_OFFSETS', self.cmd_CNC_OFFSETS,
                               desc=self.cmd_CNC_OFFSETS_help)
        self.printer.register_event_handler("klippy:connect",
                                            self._handle_connect)
        self.printer.register_event_handler("homing:home_axes",
                                            self._handle_home_axes)
    def _handle_connect(self):
        self.gcode_move = self.printer.lookup_object('gcode_move')
        gcode = self.printer.lookup_object('gcode')
        gcode.register_command('G92', None)
        gcode.register_command('G92', self.cmd_G92)
        self.apply_base()
    # Persistence
    def _load(self):
        if not os.path.exists(self.filename):
            return
        try:
            with open(self.filename, 'r') as f:
                data = json.load(f)
            for idx, name in enumerate(WCS_NAMES):
                vals = data.get('wcs', {}).get(name)
                if vals is not None:
                    self.wcs[idx] = [float(v) for v in vals[:3]]
            self.active = WCS_NAMES.index(data.get('active', 'G54'))
            self.tools = {int(k): float(v)
                          for k, v in data.get('tools', {}).items()}
            self.tool_info = {
                int(k): {'diameter': float(v.get('diameter', 0.)),
                         'name': str(v.get('name', ''))[:40]}
                for k, v in data.get('tool_info', {}).items()}
            ref = data.get('tool_reference')
            self.tool_reference = None if ref is None else float(ref)
        except Exception:
            logging.exception("cnc_coords: unable to read %s", self.filename)
            raise self.printer.config_error(
                "Unable to read CNC offsets file %s" % (self.filename,))
    def _save(self):
        if not self.persist:
            return
        data = {
            'active': WCS_NAMES[self.active],
            'wcs': {name: self.wcs[i] for i, name in enumerate(WCS_NAMES)},
            'tools': {str(k): v for k, v in sorted(self.tools.items())},
            'tool_info': {str(k): v for k, v in sorted(
                self.tool_info.items())},
            'tool_reference': self.tool_reference,
        }
        tmp = self.filename + '.tmp'
        try:
            with open(tmp, 'w') as f:
                json.dump(data, f, indent=2, sort_keys=True)
                f.write('\n')
            os.rename(tmp, self.filename)
        except Exception:
            logging.exception("cnc_coords: unable to write %s",
                              self.filename)
            raise self.printer.command_error(
                "Unable to save CNC offsets to %s" % (self.filename,))
    # Base position
    def apply_base(self, axes=(0, 1, 2)):
        gm = self.gcode_move
        if gm is None:
            return
        for i in axes:
            base = gm.homing_position[i] + self.wcs[self.active][i]
            base += self.g92[i]
            if i == 2:
                base += self.tool_offset
            gm.base_position[i] = base
    def _handle_home_axes(self, homing_state):
        # gcode_move resets base_position of homed axes; restore offsets
        self.apply_base([a for a in homing_state.get_axes() if a < 3])
    def _machine_pos(self):
        return list(self.gcode_move.last_position[:3])
    def _check_change_allowed(self, gcmd):
        sd = self.printer.lookup_object('virtual_sdcard', None)
        if sd is not None and sd.is_cmd_from_sd():
            return
        if sd is not None and sd.current_file is not None:
            raise gcmd.error("Offsets can not be changed from the console"
                             " while a program is loaded")
    # Commands
    def cmd_select(self, gcmd, idx):
        self.active = idx
        self.apply_base()
        self._save()
    def cmd_G10(self, gcmd):
        self._check_change_allowed(gcmd)
        l_val = gcmd.get_int('L')
        if l_val in (2, 20):
            p = gcmd.get_int('P', 0, minval=0, maxval=len(WCS_NAMES))
            idx = self.active if p == 0 else p - 1
            mpos = self._machine_pos()
            for i, axis in enumerate(AXES):
                v = gcmd.get_float(axis, None)
                if v is None:
                    continue
                if l_val == 2:
                    self.wcs[idx][i] = v
                else:
                    # Current position becomes 'v' in that system
                    other = self.gcode_move.homing_position[i] + self.g92[i]
                    if i == 2:
                        other += self.tool_offset
                    self.wcs[idx][i] = mpos[i] - v - other
            self.apply_base()
            self._save()
        elif l_val == 1:
            tool = gcmd.get_int('P', minval=1)
            r = gcmd.get_float('R', None, minval=0.)
            self.set_tool(tool, z=gcmd.get_float('Z', 0.),
                          diameter=None if r is None else 2. * r)
        else:
            raise gcmd.error("G10 L%d not supported (use L1, L2, L20)"
                             % (l_val,))
    # Tool table (also used by [cnc_toolchange])
    def set_tool(self, tool, z=None, diameter=None, name=None):
        if z is not None:
            self.tools[tool] = z
        info = self.tool_info.setdefault(tool, {'diameter': 0., 'name': ''})
        if diameter is not None:
            info['diameter'] = diameter
        if name is not None:
            info['name'] = name[:40]
        if tool not in self.tools:
            self.tools[tool] = 0.
        if tool == self.tool_number:
            self.tool_offset = self.tools[tool]
            self.apply_base([2])
        self._save()
    def delete_tool(self, tool):
        self.tools.pop(tool, None)
        self.tool_info.pop(tool, None)
        if tool == self.tool_number:
            self.tool_number = 0
            self.tool_offset = 0.
            self.apply_base([2])
        self._save()
    def set_tool_reference(self, z):
        self.tool_reference = z
        self._save()
    def use_tool_offset(self, tool):
        # G43 H<tool> (0 = no offset)
        self.tool_number = tool
        self.tool_offset = self.tools.get(tool, 0.)
        self.apply_base([2])
    def cmd_G92(self, gcmd):
        mpos = self._machine_pos()
        vals = [gcmd.get_float(a, None) for a in AXES]
        if vals == [None, None, None]:
            vals = [0., 0., 0.]
        for i, v in enumerate(vals):
            if v is None:
                continue
            other = self.gcode_move.homing_position[i]
            other += self.wcs[self.active][i]
            if i == 2:
                other += self.tool_offset
            self.g92[i] = mpos[i] - v - other
        self.apply_base()
    def cmd_G92_1(self, gcmd):
        self.g92 = [0., 0., 0.]
        self.apply_base()
    def cmd_G43(self, gcmd):
        tool = gcmd.get_int('H', minval=0)
        if tool and tool not in self.tools:
            raise gcmd.error("Tool %d has no length offset (G10 L1)"
                             % (tool,))
        self.tool_number = tool
        self.tool_offset = self.tools.get(tool, 0.)
        self.apply_base([2])
    def cmd_G43_1(self, gcmd):
        self.tool_number = 0
        self.tool_offset = gcmd.get_float('Z', 0.)
        self.apply_base([2])
    def cmd_G49(self, gcmd):
        self.tool_number = 0
        self.tool_offset = 0.
        self.apply_base([2])
    def cmd_G53(self, gcmd):
        # Non-modal move in machine coordinates: "G53 G0 X10 Y20"
        motion = gcmd.get_int('G', None)
        if motion not in (0, 1):
            raise gcmd.error("G53 must be followed by G0 or G1")
        gm = self.gcode_move
        saved_base = list(gm.base_position)
        saved_abs = gm.absolute_coord
        params = dict(gcmd.get_command_parameters())
        del params['G']
        cmd = 'G%d' % (motion,)
        line = ' '.join([cmd] + ['%s%s' % (k, v) for k, v in params.items()])
        gcode = self.printer.lookup_object('gcode')
        sub = gcode.create_gcode_command(cmd, line, params)
        gm.base_position[:3] = [0., 0., 0.]
        gm.absolute_coord = True
        try:
            if motion == 0:
                self.motion.cmd_G0(sub)
            else:
                gm.cmd_G1(sub)
        finally:
            gm.base_position[:3] = saved_base[:3]
            gm.absolute_coord = saved_abs
    cmd_CNC_OFFSETS_help = "Show work offsets, G92 and tool offset"
    def cmd_CNC_OFFSETS(self, gcmd):
        lines = []
        for i, name in enumerate(WCS_NAMES):
            mark = '*' if i == self.active else ' '
            lines.append("%s%s X%.3f Y%.3f Z%.3f" % (
                mark, name, self.wcs[i][0], self.wcs[i][1], self.wcs[i][2]))
        lines.append(" G92 X%.3f Y%.3f Z%.3f" % tuple(self.g92))
        lines.append(" tool %d Z%.3f" % (self.tool_number, self.tool_offset))
        gcmd.respond_info('\n'.join(lines))
    def get_status(self, eventtime=None):
        return {
            'active': WCS_NAMES[self.active],
            'wcs': {name: list(self.wcs[i])
                    for i, name in enumerate(WCS_NAMES)},
            'g92': list(self.g92),
            'tool': self.tool_number,
            'tool_offset': self.tool_offset,
            'tools': [{'tool': t, 'length': self.tools[t],
                       'diameter': self.tool_info.get(t, {}).get(
                           'diameter', 0.),
                       'name': self.tool_info.get(t, {}).get('name', '')}
                      for t in sorted(self.tools)],
            'tool_reference': self.tool_reference,
            'offsets_file': self.filename,
        }
