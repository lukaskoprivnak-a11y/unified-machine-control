# -*- coding: utf-8 -*-
# Sheet map for plasma cutting: measure the warp of a sheet and follow
# it with Z while cutting
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Built on the bed_mesh module of the core: its ZMesh does the
# interpolation and its MoveSplitter cuts long moves so that Z follows
# the surface. The measuring itself is done with the floating head
# ([cnc_probe], G38.2) instead of the [probe] of a 3D printer: per point
# a fast approach, a short retract, a slow gentle touch, a retract, and
# moves between the points at a safe height above the highest contact.
#
# The compensation is relative: offset(x, y) = surface(x, y) -
# surface(where work Z0 was last set). Work Z0 is set on the sheet (touch
# off / G10 L20 / G92 of the TOUCH_OFF macro before a pierce); the map
# only adds the change of the surface from that point. With THC (later)
# the map is the base and THC corrects the remaining error on top of it.
#
# The map is temporary: it lives until SHEET_MAP_CLEAR (new sheet) or a
# restart. SHEET_MAP_SAVE / SHEET_MAP_LOAD keep named maps as JSON files
# next to the configuration.
#
# [cnc_sheet_map]
# probe_feed: 120         # [mm/min] slow, gentle touch
# approach_feed: 600      # [mm/min] fast approach before the slow touch
# max_distance: 40        # [mm] longest probe move below the travel height
# retract: 2              # [mm] up after every contact
# travel_height: 8        # [mm] above the highest contact for moves
# warn_limit: 3           # [mm] warning when the warp is larger
# max_offset: 15          # [mm] refuse moves needing more compensation
# maps_dir: unimo_sheet_maps   # below the configuration directory
import json, logging, math, os, re, time
from . import bed_mesh
from .cnc_motion import CycleStop
from .cnc_text import bi, wrap

NAME_RE = re.compile(r'^[\w .-]{1,40}$', re.UNICODE)

class SurfaceOffset:
    # bed_mesh.MoveSplitter asks calc_z() for the Z adjustment
    def __init__(self, owner):
        self.owner = owner
    def calc_z(self, x, y):
        return self.owner.offset(x, y)

class CncSheetMap:
    def __init__(self, config):
        self.printer = config.get_printer()
        self.reactor = self.printer.get_reactor()
        machine = self.printer.load_object(config, 'machine')
        if machine.motion is None:
            raise config.error("[cnc_sheet_map] requires a CNC machine type"
                               " in [machine]")
        self.motion = machine.motion
        self.stop_count = 0
        self.probe_feed = config.getfloat('probe_feed', 120., above=0.)
        self.approach_feed = config.getfloat('approach_feed', 600.,
                                             above=0.)
        self.max_distance = config.getfloat('max_distance', 40., above=0.)
        self.retract = config.getfloat('retract', 2., above=0.)
        self.travel_height = config.getfloat('travel_height', 8., above=0.)
        self.warn_limit = config.getfloat('warn_limit', 3., above=0.)
        self.max_offset = config.getfloat('max_offset', 15., above=0.)
        cfg_dir = os.path.dirname(os.path.abspath(
            self.printer.get_start_args().get('config_file', '.')))
        self.maps_dir = os.path.join(cfg_dir, config.get(
            'maps_dir', 'unimo_sheet_maps'))
        self.gcode = self.printer.lookup_object('gcode')
        self.splitter = bed_mesh.MoveSplitter(config, self.gcode)
        self.surface = SurfaceOffset(self)
        self.splitter.initialize(self.surface, 0.)
        self.mesh = None          # bed_mesh.ZMesh of machine Z values
        self.info = None          # area, counts, matrix, statistics
        self.active = False
        self.measuring = None     # [done, total] while measuring
        self.ref_xy = None        # where work Z0 was last set
        self.ref_auto = False
        self.last_z0 = None
        self.last_position = [0., 0., 0., 0.]
        self.saved = []
        self.toolhead = self.coords = self.next_transform = None
        # Below cnc_motion (it registers its transform at connect)
        gcode_move = self.printer.load_object(config, 'gcode_move')
        self.next_transform = gcode_move.set_move_transform(self)
        self.gcode_move = gcode_move
        self.printer.register_event_handler("klippy:connect",
                                            self._handle_connect)
        for name in ('MEASURE', 'ON', 'OFF', 'CLEAR', 'SAVE', 'LOAD',
                     'DELETE', 'LIMIT'):
            cmd = 'SHEET_MAP_' + name
            func = getattr(self, 'cmd_' + cmd)
            self.gcode.register_command(cmd, func,
                                        desc=getattr(self, 'cmd_%s_help'
                                                     % (cmd,)))
    def _handle_connect(self):
        self.toolhead = self.printer.lookup_object('toolhead')
        if self.next_transform is None:
            # Registered before the toolhead existed
            self.next_transform = self.toolhead
        self.coords = self.printer.lookup_object('cnc_coords', None)
        self.last_z0 = self._z0()
        self.saved = self.saved_maps()
    # Work Z0 in machine coordinates (not changed by a G53 move)
    def _z0(self):
        gm = self.gcode_move
        if self.coords is None:
            return gm.base_position[2]
        c = self.coords
        return (gm.homing_position[2] + c.wcs[c.active][2] + c.g92[2]
                + c.tool_offset)
    def _track_z0(self, xy):
        z0 = self._z0()
        if self.last_z0 is None or abs(z0 - self.last_z0) > 1e-9:
            self.last_z0 = z0
            self.ref_xy = (xy[0], xy[1])
            self.ref_auto = False
    # Compensation
    def offset(self, x, y):
        if self.mesh is None:
            return 0.
        if self.ref_xy is None:
            # Z0 was not set since the start: the centre of the map
            p = self.mesh.get_mesh_params()
            self.ref_xy = ((p['min_x'] + p['max_x']) / 2.,
                           (p['min_y'] + p['max_y']) / 2.)
            self.ref_auto = True
        return (self.mesh.calc_z(x, y)
                - self.mesh.calc_z(self.ref_xy[0], self.ref_xy[1]))
    # Move transform
    def get_position(self):
        pos = self.next_transform.get_position()
        if self.active:
            pos[2] -= self.offset(pos[0], pos[1])
        self.last_position[:] = pos
        return list(pos)
    def move(self, newpos, speed):
        self._track_z0(self.last_position)
        if not self.active:
            self.next_transform.move(newpos, speed)
            self.last_position[:] = newpos
            return
        off = self.offset(newpos[0], newpos[1])
        if abs(off) > self.max_offset:
            raise self.gcode.error(
                "Sheet map: compensation %.2f mm at X%.1f Y%.1f exceeds"
                " max_offset %.1f - is work Z0 set on this sheet?"
                % (off, newpos[0], newpos[1], self.max_offset))
        self.splitter.build_move(self.last_position, newpos, 1.)
        while not self.splitter.traverse_complete:
            split_move = self.splitter.split()
            if split_move:
                self.next_transform.move(split_move, speed)
            else:
                raise self.gcode.error("Sheet map: error splitting move")
        self.last_position[:] = newpos
    def _set_active(self, active):
        self.active = bool(active) and self.mesh is not None
        self.gcode_move.reset_last_position()
    # Measuring
    def _run(self, script):
        self.gcode.run_script_from_command(script)
    def _probe_down(self, dist, feed):
        probe = self.printer.lookup_object('cnc_probe')
        if self.motion.stop_count != self.stop_count:
            raise self.gcode.error(probe.stop_message())
        try:
            res = probe.probe_down(dist, feed)
        except CycleStop:
            raise self.gcode.error(probe.stop_message())
        if not res.get('success'):
            raise self.gcode.error(bi("Mapa plechu: bez dotyku",
                                      "Sheet map: no contact"))
        return res['position']
    def _work_to_machine(self, x, y):
        gm = self.gcode_move
        if self.coords is None:
            return x + gm.base_position[0], y + gm.base_position[1]
        c = self.coords
        bx = gm.homing_position[0] + c.wcs[c.active][0] + c.g92[0]
        by = gm.homing_position[1] + c.wcs[c.active][1] + c.g92[1]
        return x + bx, y + by
    cmd_SHEET_MAP_MEASURE_help = "Measure the sheet: SHEET_MAP_MEASURE" \
        " X0= Y0= X1= Y1= (work) NX= NY= [FEED=] [MAX_DIST=]"
    def cmd_SHEET_MAP_MEASURE(self, gcmd):
        homed = self.toolhead.get_kinematics().get_status(None)['homed_axes']
        if not all(a in homed for a in 'xyz'):
            raise gcmd.error(bi("Mapa plechu: najprv referuj všetky osi",
                                "Sheet map: home all axes first"))
        sd = self.printer.lookup_object('virtual_sdcard', None)
        if sd is not None and sd.is_active():
            raise gcmd.error(bi("Mapa plechu: nie počas behu programu",
                                "Sheet map: not while a program runs"))
        probe = self.printer.lookup_object('cnc_probe', None)
        if probe is None:
            raise gcmd.error(bi("Mapa plechu: v konfigurácii chýba sonda"
                                " [cnc_probe]",
                                "Sheet map needs a [cnc_probe]"))
        probe.check_input()
        nx = gcmd.get_int('NX', 5, minval=2, maxval=30)
        ny = gcmd.get_int('NY', 5, minval=2, maxval=30)
        x0, y0 = self._work_to_machine(gcmd.get_float('X0'),
                                       gcmd.get_float('Y0'))
        x1, y1 = self._work_to_machine(gcmd.get_float('X1'),
                                       gcmd.get_float('Y1'))
        x0, x1 = sorted((x0, x1))
        y0, y1 = sorted((y0, y1))
        if x1 - x0 < 1. or y1 - y0 < 1.:
            raise gcmd.error(bi("Mapa plechu: plocha je príliš malá",
                                "Sheet map: area too small"))
        kin_st = self.toolhead.get_kinematics().get_status(None)
        lo, hi = kin_st['axis_minimum'], kin_st['axis_maximum']
        if x0 < lo[0] or y0 < lo[1] or x1 > hi[0] or y1 > hi[1]:
            area = (x0, x1, y0, y1)
            raise gcmd.error(bi(
                "Mapa plechu: plocha X%.1f..%.1f Y%.1f..%.1f je mimo"
                " rozsahu stroja" % area,
                "Sheet map: area X%.1f..%.1f Y%.1f..%.1f outside the"
                " machine" % area))
        feed = gcmd.get_float('FEED', self.probe_feed, above=0.)
        max_dist = gcmd.get_float('MAX_DIST', self.max_distance, above=0.)
        # A new map replaces the old one; measure without compensation
        self.toolhead.wait_moves()
        self._set_active(False)
        self.mesh = self.info = None
        travel_z = self.toolhead.get_position()[2]
        total = nx * ny
        self.measuring = [0, total]
        z = [[None] * nx for _ in range(ny)]
        top = None
        t_start = time.time()
        self.stop_count = self.motion.stop_count
        try:
            for j in range(ny):
                cols = range(nx) if j % 2 == 0 else range(nx - 1, -1, -1)
                for i in cols:
                    x = x0 + (x1 - x0) * i / (nx - 1.)
                    y = y0 + (y1 - y0) * j / (ny - 1.)
                    if top is not None:
                        travel_z = min(hi[2], top + self.travel_height)
                    self._run("G53 G0 Z%.4f\nG53 G0 X%.4f Y%.4f"
                              % (travel_z, x, y))
                    dist = min(max_dist, travel_z - lo[2] - 0.001)
                    # Fast approach, retract, slow gentle touch
                    self._probe_down(dist, max(feed, self.approach_feed))
                    self._run("G91\nG0 Z1\nG90")
                    pos = self._probe_down(1.5, feed)
                    z[j][i] = pos[2]
                    top = pos[2] if top is None else max(top, pos[2])
                    self._run("G91\nG0 Z%.4f\nG90" % (self.retract,))
                    self.measuring[0] += 1
            self._run("G53 G0 Z%.4f" % (min(hi[2],
                                            top + self.travel_height),))
        except self.printer.command_error as e:
            self.measuring = None
            raise gcmd.error(wrap("Mapa plechu sa prerušila: %s",
                                  "Sheet map aborted: %s", e))
        self.measuring = None
        self._build(x0, y0, x1, y1, nx, ny, z, '',
                    round(time.time() - t_start, 1))
        self._set_active(True)
        gcmd.respond_info(self._summary())
    def _build(self, x0, y0, x1, y1, nx, ny, z, name, dur=None):
        if nx >= 4 and ny >= 4:
            algo, pps = 'bicubic', 2
        elif nx <= 6 and ny <= 6:
            algo, pps = 'lagrange', 2
        else:
            algo, pps = 'direct', 0
        params = {'min_x': x0, 'max_x': x1, 'min_y': y0, 'max_y': y1,
                  'x_count': nx, 'y_count': ny, 'mesh_x_pps': pps,
                  'mesh_y_pps': pps, 'algo': algo, 'tension': .2}
        mesh = bed_mesh.ZMesh(params, name or 'sheet')
        mesh.build_mesh([list(r) for r in z])
        flat = [v for r in z for v in r]
        zmin, zmax = min(flat), max(flat)
        mean = sum(flat) / len(flat)
        self.mesh = mesh
        self.info = {
            'name': name, 'area': [round(x0, 3), round(y0, 3),
                                   round(x1, 3), round(y1, 3)],
            'count': [nx, ny],
            'points': [[round(v, 4) for v in r] for r in z],
            'deviation': [[round(v - mean, 4) for v in r] for r in z],
            'min': round(zmin, 4), 'max': round(zmax, 4),
            'range': round(zmax - zmin, 4), 'algo': algo,
            'measured': time.strftime('%Y-%m-%d %H:%M:%S'),
            'duration': dur}
    def _summary(self):
        inf = self.info
        msg = ("Sheet map %dx%d X%.1f..%.1f Y%.1f..%.1f: warp %.3f mm"
               " (Z %.3f..%.3f), limit %.2f" % (
                   inf['count'][0], inf['count'][1], inf['area'][0],
                   inf['area'][2], inf['area'][1], inf['area'][3],
                   inf['range'], inf['min'], inf['max'], self.warn_limit))
        if inf['range'] > self.warn_limit:
            msg += "\nWARNING: warp above the limit - check the sheet"
        return msg
    # Commands
    cmd_SHEET_MAP_ON_help = "Use the sheet map for Z compensation"
    def cmd_SHEET_MAP_ON(self, gcmd):
        if self.mesh is None:
            raise gcmd.error(bi("Mapa plechu: žiadna mapa nie je zmeraná"
                                " ani načítaná",
                                "Sheet map: no map measured or loaded"))
        self.toolhead.wait_moves()
        self._set_active(True)
        gcmd.respond_info("Sheet map on")
    cmd_SHEET_MAP_OFF_help = "Stop the Z compensation (the map is kept)"
    def cmd_SHEET_MAP_OFF(self, gcmd):
        self.toolhead.wait_moves()
        self._set_active(False)
        gcmd.respond_info("Sheet map off")
    cmd_SHEET_MAP_CLEAR_help = "New sheet: delete the current map"
    def cmd_SHEET_MAP_CLEAR(self, gcmd):
        self.toolhead.wait_moves()
        self._set_active(False)
        self.mesh = self.info = None
        gcmd.respond_info("Sheet map cleared")
    cmd_SHEET_MAP_LIMIT_help = "Warning limit of the warp: SHEET_MAP_LIMIT" \
                               " VALUE=<mm>"
    def cmd_SHEET_MAP_LIMIT(self, gcmd):
        self.warn_limit = gcmd.get_float('VALUE', above=0.)
        gcmd.respond_info("Sheet map warning limit %.2f mm"
                          % (self.warn_limit,))
    def _path(self, gcmd):
        name = gcmd.get('NAME').strip()
        if not NAME_RE.match(name) or name.startswith('.'):
            raise gcmd.error("Sheet map: invalid name '%s'" % (name,))
        return name, os.path.join(self.maps_dir,
                                  name.replace(' ', '_') + '.json')
    def saved_maps(self):
        try:
            files = os.listdir(self.maps_dir)
        except OSError:
            return []
        return sorted(f[:-5].replace('_', ' ') for f in files
                      if f.endswith('.json'))
    cmd_SHEET_MAP_SAVE_help = "Keep the map: SHEET_MAP_SAVE NAME=<name>"
    def cmd_SHEET_MAP_SAVE(self, gcmd):
        if self.info is None:
            raise gcmd.error("Sheet map: nothing to save")
        name, path = self._path(gcmd)
        self.info['name'] = name
        try:
            if not os.path.isdir(self.maps_dir):
                os.makedirs(self.maps_dir)
            with open(path + '.tmp', 'w') as f:
                json.dump(self.info, f, indent=1)
            os.rename(path + '.tmp', path)
        except (IOError, OSError) as e:
            raise gcmd.error("Sheet map: cannot save %s: %s" % (path, e))
        self.saved = self.saved_maps()
        gcmd.respond_info("Sheet map saved as '%s'" % (name,))
    cmd_SHEET_MAP_LOAD_help = "Load a kept map: SHEET_MAP_LOAD NAME=<name>"
    def cmd_SHEET_MAP_LOAD(self, gcmd):
        name, path = self._path(gcmd)
        try:
            with open(path) as f:
                inf = json.load(f)
            x0, y0, x1, y1 = [float(v) for v in inf['area']]
            nx, ny = [int(v) for v in inf['count']]
            z = [[float(v) for v in r] for r in inf['points']]
            if len(z) != ny or any(len(r) != nx for r in z):
                raise ValueError("matrix size")
        except (IOError, OSError, ValueError, KeyError, TypeError) as e:
            raise gcmd.error("Sheet map: cannot load '%s': %s" % (name, e))
        self.toolhead.wait_moves()
        self._set_active(False)
        self._build(x0, y0, x1, y1, nx, ny, z, name, inf.get('duration'))
        self.info['measured'] = inf.get('measured', '')
        self._set_active(True)
        gcmd.respond_info("Sheet map '%s' loaded\n%s"
                          % (name, self._summary()))
    cmd_SHEET_MAP_DELETE_help = "Delete a kept map: SHEET_MAP_DELETE" \
                                " NAME=<name>"
    def cmd_SHEET_MAP_DELETE(self, gcmd):
        name, path = self._path(gcmd)
        try:
            os.remove(path)
        except OSError as e:
            raise gcmd.error("Sheet map: cannot delete '%s': %s"
                             % (name, e))
        self.saved = self.saved_maps()
        gcmd.respond_info("Sheet map '%s' deleted" % (name,))
    def get_status(self, eventtime=None):
        inf = self.info
        return {
            'active': self.active,
            'map': inf,
            'warn_limit': self.warn_limit,
            'warn': bool(inf and inf['range'] > self.warn_limit),
            'measuring': self.measuring,
            'reference': (None if self.ref_xy is None else
                          [round(v, 3) for v in self.ref_xy]),
            'reference_auto': self.ref_auto,
            'saved': self.saved,
        }

def load_config(config):
    return CncSheetMap(config)
