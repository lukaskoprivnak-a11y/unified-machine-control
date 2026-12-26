# The layout of a machine from machine.cfg: [table], [plate_stop N] and
# [chuck]. The ONE place of the dimensions of the machine: the core (the
# rotary axis A), Studio (Preparation, the view, Operation) read them from
# here and from nowhere else. A temporary change (CNC_AXIS_GEOMETRY, a
# measured bar axis) lives only until the restart; CNC_AXIS_SAVE writes it
# to machine.cfg like SAVE_CONFIG.
#
#   [table]                    # the plate table; without it no plate layout
#   size_x: 2500
#   size_y: 1250
#   grate_z: -3                # Z of the grate (Z0 is the top of the plate)
#   plate_thickness: 3
#   safe_z: 5
#   stop_height: 2
#   stop_margin: 20
#
#   [plate_stop 1]             # stops on the edges Y0 / X0
#   edge: y0
#   position: 833
#
#   [chuck]                    # the rotary axis A with a chuck; without it
#   side: left                 # Studio knows nothing about profiles
#   axis_y: 650
#   axis_z: 127
#   jaw_end: -112
#   max_radius: 85
#   work_min_x: 0
#   work_max_x: 2540
#   collision_check: False
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import configfile

TABLE_KEYS = ('size_x', 'size_y', 'grate_z', 'plate_thickness', 'safe_z',
              'stop_height', 'stop_margin', 'x_moves', 'y_moves')
CHUCK_KEYS = ('side', 'axis_y', 'axis_z', 'jaw_end', 'max_radius',
              'work_min_x', 'work_max_x', 'collision_check', 'clearance',
              'length', 'diameter', 'bore', 'radius', 'keepout_gap',
              'keepout_zgap', 'gantry', 'parts')
# the dimensions that used to be in [cnc_axis a] (and in a JSON file)
MOVED = {'axis_y': 'chuck', 'axis_height': 'chuck', 'table_z': 'table',
         'clearance': 'chuck', 'max_radius': 'chuck',
         'chuck_length': 'chuck', 'chuck_dia': 'chuck',
         'chuck_bore': 'chuck', 'chuck_radius': 'chuck',
         'keepout_gap': 'chuck', 'keepout_zgap': 'chuck',
         'keepout': 'chuck', 'table_x': 'table', 'table_y': 'table',
         'chuck_side': 'chuck', 'gantry': 'chuck', 'chuck_parts': 'chuck'}


class MachineLayout:
    def __init__(self, config):
        printer = config.get_printer()
        self.printer = printer
        self.table = None
        self.stops = []
        self.chuck = None
        if config.has_section('table'):
            self.table = self._read_table(config.getsection('table'))
        stops = config.get_prefix_sections('plate_stop ')
        for sec in stops:
            self.stops.append(self._read_stop(sec))
        if config.has_section('chuck'):
            self.chuck = self._read_chuck(config.getsection('chuck'))
        if self.stops and self.table is None:
            raise configfile.config_error(
                printer, stops[0].get_name(), None,
                "Dorazy plechu potrebujú sekciu [table]",
                "Plate stops need a [table] section")
        if self.chuck is not None and self.table is None:
            raise configfile.config_error(
                printer, 'chuck', None,
                "Skľučovadlo potrebuje sekciu [table] (rošt, rozmery)",
                "A chuck needs a [table] section (grate, size)")
        printer.register_event_handler("klippy:connect",
                                       self._handle_connect)
        if self.chuck is not None:
            lo, hi = self.chuck['work_min_x'], self.chuck['work_max_x']
            if hi <= lo:
                raise configfile.config_error(
                    printer, 'chuck', 'work_max_x',
                    "work_max_x musí byť väčší ako work_min_x",
                    "work_max_x must be above work_min_x")

    def _handle_connect(self):
        if self.chuck is None:
            return
        for name, obj in self.printer.lookup_objects('cnc_axis'):
            if getattr(obj, 'role', '') == 'rotary_a':
                return
        raise self.printer.config_error(
            "Sekcia [chuck] potrebuje os A: [cnc_axis a] s role: rotary_a "
            "|| The [chuck] section needs the axis A: a [cnc_axis a] with "
            "role: rotary_a")

    def _choice(self, sec, key, choices, default=None):
        printer = self.printer
        val = sec.get(key, default) if default is not None else sec.get(key)
        low = str(val).strip().lower()
        if low not in choices:
            raise configfile.config_error(
                printer, sec.get_name(), key,
                "Hodnota '%s' nie je povolená, platí: %s"
                % (val, ', '.join(sorted(choices))),
                "Value '%s' is not allowed, use: %s"
                % (val, ', '.join(sorted(choices))))
        return choices[low]

    def _read_table(self, sec):
        t = {'size_x': sec.getfloat('size_x', above=0.),
             'size_y': sec.getfloat('size_y', above=0.),
             'grate_z': sec.getfloat('grate_z', 0.),
             'plate_thickness': sec.getfloat('plate_thickness', 3.,
                                             minval=0.),
             'safe_z': sec.getfloat('safe_z', 5., minval=0.),
             'stop_height': sec.getfloat('stop_height', 2., above=0.),
             'stop_margin': sec.getfloat('stop_margin', 20., minval=0.)}
        moves = {'torch': 'torch', 'table': 'table'}
        t['x_moves'] = self._choice(sec, 'x_moves', moves, 'torch')
        t['y_moves'] = self._choice(sec, 'y_moves', moves, 'torch')
        return t

    def _read_stop(self, sec):
        edge = self._choice(sec, 'edge', {'y0': 'y0', 'x0': 'x0'})
        return {'name': sec.get_name().split(None, 1)[1],
                'edge': edge,
                'position': sec.getfloat('position', minval=0.)}

    def _read_chuck(self, sec):
        c = {'side': self._choice(sec, 'side',
                                  {'left': 'left', 'right': 'right'}),
             'axis_y': sec.getfloat('axis_y'),
             'axis_z': sec.getfloat('axis_z'),
             'jaw_end': sec.getfloat('jaw_end'),
             'max_radius': sec.getfloat('max_radius', above=0.),
             'work_min_x': sec.getfloat('work_min_x', 0.),
             'collision_check': sec.getboolean('collision_check', False),
             'clearance': sec.getfloat('clearance', 15., minval=0.),
             'length': sec.getfloat('length', 150., minval=0.),
             'diameter': sec.getfloat('diameter', 120., minval=0.),
             'bore': sec.getfloat('bore', 0., minval=0.),
             'radius': sec.getfloat('radius', 0., minval=0.),
             'keepout_gap': sec.getfloat('keepout_gap', 25., minval=0.),
             'keepout_zgap': sec.getfloat('keepout_zgap', 5., minval=0.),
             'gantry': sec.get('gantry', ''),
             'parts': sec.get('parts', '')}
        c['work_max_x'] = sec.getfloat(
            'work_max_x', self.table['size_x'] if self.table else 0.)
        return c

    def get_status(self, eventtime=None):
        return {'table': self.table, 'stops': self.stops,
                'chuck': self.chuck}


def get_layout(config):
    printer = config.get_printer()
    lay = printer.lookup_object('machine_layout', None)
    if lay is None:
        lay = MachineLayout(config)
        printer.add_object('machine_layout', lay)
    return lay


def reject_moved(config, layout):
    # A dimension that now lives in [chuck] / [table] must not stay in
    # [cnc_axis]: one value, one place. With a [chuck] it is an error; an
    # old config without [chuck] still starts (the keys are ignored and a
    # warning says to move them: Studio offers the move in Settings ->
    # Machine) - without [chuck] nothing about profiles is shown or run.
    printer = config.get_printer()
    for key in sorted(MOVED):
        if not config.fileconfig.has_option(config.get_name(), key):
            continue
        where = MOVED[key]
        sk = ("Rozmer stroja '%s' patrí do sekcie [%s] (pozri "
              "docs/navod-machine-cfg.md)" % (key, where))
        en = ("The machine dimension '%s' belongs to the [%s] section "
              "(see docs/guide-machine-cfg.md)" % (key, where))
        if layout is not None and layout.chuck is not None:
            raise configfile.config_error(
                printer, config.get_name(), key, sk, en)
        config.get(key, '', note_valid=True)
        pconfig = printer.lookup_object('configfile')
        pconfig.deprecate(config.get_name(), key, None,
                          "%s || %s" % (sk, en))
