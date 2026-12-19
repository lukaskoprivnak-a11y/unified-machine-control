# -*- coding: utf-8 -*-
# CNC mode G-code interpreter (CAM dialect) and pre-start program check
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Klipper accepts one command per line in its own style. CAM post
# processors (SheetCAM, Fusion 360, ...) write classic RS274 G-code:
# several words per line ("G90 G21 G40"), modal motion ("X10 Y20" after
# G1), leading zeros ("G01"), (parenthesis comments), arcs with R, and
# G4 P in seconds. CncTranslator turns each such line into a list of
# Klipper commands. In CNC mode every line read from the SD card goes
# through it. ProgramChecker runs the same translation over a whole file
# without moving and reports errors (moves outside the limits, unsupported
# codes) before a program is started.
import logging, math, os, re

WORD_RE = re.compile(r'([A-Z])\s*([-+]?(?:\d+\.?\d*|\.\d+))')
PAREN_RE = re.compile(r'\([^)]*\)')
AXES = 'XYZ'
MOTION = {0: 'G0', 1: 'G1', 2: 'G2', 3: 'G3'}
# Codes that are accepted without doing anything in CNC mode
NOOP_G = {17: 'XY plane', 21: 'mm', 40: 'cutter comp off', 80: 'cycle off',
          94: 'feed per minute', 91.1: 'incremental arc centers',
          61: 'exact path', 64: 'path blending', 71: 'mm (Mach3)'}
NOOP_M = {2: 'program end', 30: 'program end', 6: 'tool change',
          7: 'coolant', 8: 'coolant', 9: 'coolant off'}
# Codes passed to Klipper as they are (handled by Klipper or CNC modules)
PASS_G = {90, 91, 54, 55, 56, 57, 58, 59, 92.1, 49}
NONMODAL_G = {10, 92, 43, 43.1, 38.2, 38.3, 38.4, 38.5, 31}
COMP_MSG = ("cutter compensation in the control; set the compensation type"
            " of the CAM operation to 'In computer'")
UNSUPPORTED_G = {20: 'inch units', 70: 'inch units (Mach3)',
                 41: COMP_MSG, 42: COMP_MSG, 18: 'XZ plane arcs',
                 19: 'YZ plane arcs', 90.1: 'absolute arc centers',
                 81: 'drill cycle', 82: 'drill cycle', 83: 'drill cycle',
                 28: 'G28 means homing in this system, not allowed in'
                     ' a program'}

class TranslateError(Exception):
    pass

def fmt(v):
    s = ('%.6f' % (v,)).rstrip('0').rstrip('.')
    return s if s not in ('', '-0') else '0'

# Execution order of M codes inside one line (RS274): tool change,
# spindle, coolant, then the rest
M_ORDER = {6: 0, 3: 1, 4: 1, 5: 1, 7: 2, 8: 2, 9: 2}

class CncTranslator:
    # features: machine modules present - 'spindle' ([cnc_spindle]),
    # 'coolant' ([cnc_coolant]), 'toolchange' ([cnc_toolchange])
    def __init__(self, features=()):
        self.motion = None      # modal motion G0/G1/G2/G3
        self.warnings = []
        self.features = frozenset(features)
    def is_klipper_style(self, line):
        # Klipper extended commands (SET_PIN PIN=x, TOUCH_OFF, ...)
        word = line.split(None, 1)[0] if line.split() else ''
        return len(word) > 1 and (('_' in word) or not re.match(
            r'^[A-Z][-+]?[\d.]', word))
    def translate(self, line):
        # Returns a list of Klipper command lines for one program line
        line = line.strip()
        cpos = line.find(';')
        if cpos >= 0:
            line = line[:cpos]
        line = PAREN_RE.sub(' ', line).strip()
        if not line or line == '%' or line.startswith('('):
            return []
        upper = line.upper()
        if self.is_klipper_style(upper) and not upper.startswith('N'):
            return [line]
        words = WORD_RE.findall(upper)
        rest = WORD_RE.sub('', upper).strip()
        if rest:
            raise TranslateError("Unable to parse '%s'" % (line,))
        gcodes, mcodes, params = [], [], {}
        for letter, val in words:
            num = float(val)
            if letter == 'N':
                continue
            if letter == 'G':
                gcodes.append(num)
            elif letter == 'M':
                mcodes.append(num)
            else:
                if letter in params:
                    raise TranslateError("Word %s repeated in '%s'"
                                         % (letter, line))
                params[letter] = num
        if 'F' in params and params['F'] <= 0.:
            raise TranslateError("F%s: the feed must be above 0 (cutting"
                                 " feed missing in the CAM?)"
                                 % (fmt(params['F']),))
        out = []
        feat = self.features
        # Tool select, speed
        spindle_m = [m for m in mcodes if m in (3, 4)]
        if 'T' in params:
            if 'toolchange' in feat:
                out.append('CNC_TOOL_SELECT T=%d' % (int(params['T']),))
            else:
                self.warnings.append("T word ignored (single tool)")
        if 'S' in params:
            if 'spindle' not in feat:
                self.warnings.append("S word ignored (no spindle)")
            elif not spindle_m:
                out.append('CNC_SPINDLE_SPEED S=%s' % (fmt(params['S']),))
        # M codes before motion (tool change, spindle, coolant, torch)
        post_m = []
        for m in sorted(mcodes, key=lambda m: M_ORDER.get(m, 3)):
            if m == 6 and 'toolchange' in feat:
                out.append('M6')
                continue
            if m in (7, 8, 9) and 'coolant' in feat:
                out.append('M%d' % (m,))
                continue
            if m in NOOP_M:
                continue
            if m in (0, 1):
                post_m.append('CNC_HOLD')
                continue
            if m in (3, 4) and 'S' in params and 'spindle' in feat:
                out.append('M%d S%s' % (m, fmt(params['S'])))
                continue
            out.append('M%s' % (fmt(m),))
        # G codes
        motion = None
        g53 = False
        nonmodal = None
        for g in gcodes:
            if g in MOTION:
                motion = int(g)
            elif g in NOOP_G:
                continue
            elif g in UNSUPPORTED_G:
                raise TranslateError("G%s (%s) is not supported" % (
                    fmt(g), UNSUPPORTED_G[g]))
            elif g == 53:
                g53 = True
            elif g in NONMODAL_G:
                nonmodal = g
            elif g == 4:
                nonmodal = 4
            elif g in PASS_G:
                out.append('G%s' % (fmt(g),))
            else:
                raise TranslateError("G%s is not supported" % (fmt(g),))
        axis_words = ''.join(' %s%s' % (k, fmt(params[k]))
                             for k in 'XYZIJKRF' if k in params)
        if nonmodal == 4:
            # Dwell: P (and U/X) in seconds in CAM G-code, Klipper uses ms
            sec = params.get('P', params.get('X', 0.))
            out.append('G4 P%s' % (fmt(sec * 1000.),))
        elif nonmodal is not None:
            extra = ''.join(' %s%s' % (k, fmt(params[k]))
                            for k in 'LPHXYZF' if k in params)
            out.append('G%s%s' % (fmt(nonmodal), extra))
        else:
            if motion is not None:
                self.motion = motion
            has_axes = any(k in params for k in 'XYZ')
            if motion is not None or has_axes:
                mode = motion if motion is not None else self.motion
                if mode is None:
                    raise TranslateError("Axis words without motion mode"
                                         " in '%s'" % (line,))
                if mode in (2, 3) and 'R' in params:
                    axis_words = self._r_to_ij(mode, params)
                cmd = 'G%d%s' % (mode, axis_words)
                if g53:
                    if mode not in (0, 1):
                        raise TranslateError("G53 only with G0/G1")
                    cmd = 'G53 ' + cmd
                if has_axes or mode in (2, 3):
                    out.append(cmd)
                elif 'F' in params:
                    # Feed only: remember it without moving
                    out.append('G1 F%s' % (fmt(params['F']),))
            elif 'F' in params:
                out.append('G1 F%s' % (fmt(params['F']),))
        out.extend(post_m)
        return out
    def _r_to_ij(self, mode, params):
        # Convert an R arc (XY plane) to I/J; needs the start position,
        # which the caller provides through self.pos (checker) or the
        # executor (live). Only used when the start point is known.
        raise TranslateError("Arcs with R are not supported yet (use I/J)")

class ProgramChecker:
    def __init__(self, printer, coords):
        self.printer = printer
        self.coords = coords
    def check_file(self, path, limits, max_velocity, start_pos=None,
                   tool_heights=(), tool_delay=0.):
        # tool_heights: (name, Z above work Z0) moves done by M3 itself
        # tool_delay: pierce delay [s] done by M3 itself
        tr = CncTranslator(machine_features(self.printer))
        amin, amax = limits
        st = self.coords.get_status()
        wcs = {k: list(v) for k, v in st['wcs'].items()}
        active = st['active']
        g92 = [0., 0., 0.]
        tool = 0.
        absolute = True
        # machine position, None = unknown
        pos = list(start_pos[:3]) if start_pos is not None else None
        z_known = True
        # G92 Z while Z was unknown (after a probe): the work Z stays
        # relative to an unknown surface until G92.1
        z_rel_unknown = False
        torch_on = False
        last = None
        feed = None
        errors, warnings = [], []
        stats = {'lines': 0, 'cut_mm': 0., 'rapid_mm': 0., 'time_s': 0.,
                 'pierces': 0}
        bbox = [[None, None] for _ in AXES]
        def add_err(n, msg):
            if len(errors) < 50:
                errors.append("line %d: %s" % (n, msg))
        def base(i):
            b = wcs[active][i] + g92[i]
            return b + tool if i == 2 else b
        def check_point(n, p):
            for i in range(3):
                if i == 2 and not z_known:
                    continue
                if p[i] < amin[i] - 1e-6 or p[i] > amax[i] + 1e-6:
                    add_err(n, "%s=%.3f outside machine limits %.3f..%.3f"
                            % (AXES[i], p[i], amin[i], amax[i]))
                    return
            for i in range(3):
                if i == 2 and not z_known:
                    continue
                lo, hi = bbox[i]
                bbox[i] = [p[i] if lo is None else min(lo, p[i]),
                           p[i] if hi is None else max(hi, p[i])]
        with open(path, 'r') as f:
            for n, raw in enumerate(f, 1):
                stats['lines'] = n
                try:
                    cmds = tr.translate(raw)
                except TranslateError as e:
                    add_err(n, str(e))
                    continue
                for cmd in cmds:
                    parts = cmd.split()
                    name = parts[0].upper()
                    prev, last = last, name
                    p = {}
                    for w in parts[1:]:
                        m = WORD_RE.match(w.upper())
                        if m:
                            p[m.group(1)] = float(m.group(2))
                    if name == 'G90':
                        absolute = True
                    elif name == 'G91':
                        absolute = False
                    elif name in ('G54', 'G55', 'G56', 'G57', 'G58', 'G59'):
                        active = name
                    elif name == 'G92.1':
                        g92 = [0., 0., 0.]
                        z_rel_unknown = False
                    elif name == 'G92':
                        if pos is None:
                            add_err(n, "G92 before the position is known")
                            continue
                        if 'Z' in p and not z_known:
                            z_rel_unknown = True
                            warnings.append("Z after the probe (G92 Z) is"
                                            " relative to the material, not"
                                            " checked against the limits")
                        for i, a in enumerate(AXES):
                            if a in p:
                                g92[i] = pos[i] - p[a] - (base(i) - g92[i])
                    elif name == 'G10':
                        L = int(p.get('L', 0))
                        P = int(p.get('P', 0))
                        key = active if P == 0 else 'G5%d' % (3 + P,)
                        if L == 2 and key in wcs:
                            for i, a in enumerate(AXES):
                                if a in p:
                                    wcs[key][i] = p[a]
                        elif L == 20 and key in wcs and pos is not None:
                            for i, a in enumerate(AXES):
                                if a in p:
                                    wcs[key][i] = (pos[i] - p[a]
                                                   - (base(i) - wcs[active][i]))
                    elif name == "G49":
                        pass
                    elif name in ("G43", "G43.1"):
                        warnings.append("line %d: tool offset ignored by"
                                        " the check" % (n,))
                    elif name in ('G0', 'G1', 'G2', 'G3', 'G53'):
                        g53 = name == 'G53'
                        if g53:
                            name = parts[1].upper()
                        if 'F' in p:
                            feed = p['F']
                        if not any(a in p for a in AXES):
                            continue
                        if pos is None:
                            # Not homed: check from the machine origin
                            warnings.append("machine not homed, the check"
                                            " assumes start at 0,0,0")
                            pos = [0., 0., 0.]
                        target = list(pos)
                        for i, a in enumerate(AXES):
                            if a not in p:
                                continue
                            if g53:
                                target[i] = p[a]
                            elif absolute:
                                target[i] = p[a] + base(i)
                            else:
                                target[i] = pos[i] + p[a]
                        if 'Z' in p and (g53 or (absolute
                                                 and not z_rel_unknown)):
                            z_known = True
                        if ('Z' in p and torch_on and tool_heights
                                and name != 'G0'):
                            warnings.append(
                                "line %d: the program moves Z while cutting"
                                " and M3 also moves to the pierce/cut height"
                                " of [cnc_tool]; after M3 the program Z is"
                                " used" % (n,))
                            tool_heights = ()
                        if name in ('G2', 'G3'):
                            length = self._arc(n, name, pos, target, p,
                                               check_point, add_err)
                        else:
                            length = math.sqrt(sum(
                                (target[i] - pos[i]) ** 2 for i in range(3)))
                        check_point(n, target)
                        if name == 'G0':
                            stats['rapid_mm'] += length
                            stats['time_s'] += length / max_velocity
                        else:
                            if feed is None:
                                add_err(n, "feed move without F")
                                feed = 1000.
                            stats['cut_mm'] += length
                            stats['time_s'] += length / (feed / 60.)
                        pos = target
                    elif name == 'G4':
                        sec = p.get('P', 0.) / 1000.
                        if prev in ('M3', 'M4') and tool_delay > 0.:
                            warnings.append(
                                "G4 after M3: the longer of the program"
                                " dwell and the pierce delay of [cnc_tool]"
                                " (%.2f s) is used, not both" % (tool_delay,))
                            sec = max(0., sec - tool_delay)
                        stats['time_s'] += sec
                    elif name == 'M3' or name == 'M4':
                        stats['pierces'] += 1
                        torch_on = True
                        stats['time_s'] += tool_delay
                        if not z_known:
                            continue
                        for hname, h in tool_heights:
                            z = h + base(2)
                            if z < amin[2] - 1e-6 or z > amax[2] + 1e-6:
                                add_err(n, "M3 %s %.2f above work Z0 = Z=%.3f"
                                        " outside machine limits %.3f..%.3f"
                                        " (is Z0 set on the material?)"
                                        % (hname, h, z, amin[2], amax[2]))
                                break
                    elif name == 'M5':
                        torch_on = False
                    elif name in ('CNC_HOLD', 'CNC_SPINDLE_SPEED',
                                  'CNC_TOOL_SELECT', 'M7', 'M8', 'M9'):
                        pass
                    else:
                        # Klipper style command or macro (probe, touch off):
                        # Z may be changed by it in an unknown way
                        z_known = False
                        if not self._known_command(name):
                            add_err(n, "unknown command '%s'" % (name,))
        warnings.extend(sorted(set(tr.warnings)))
        warnings = list(dict.fromkeys(warnings))   # once each, in order
        res = {'errors': errors, 'warnings': warnings[:50],
               'stats': {k: round(v, 1) for k, v in stats.items()},
               'bbox_machine': [[round(v, 3) if v is not None else None
                                 for v in b] for b in bbox]}
        return res
    def _known_command(self, name):
        gcode = self.printer.lookup_object('gcode')
        return name in gcode.ready_gcode_handlers
    def _arc(self, n, name, start, end, p, check_point, add_err):
        i_off, j_off = p.get('I', 0.), p.get('J', 0.)
        cx, cy = start[0] + i_off, start[1] + j_off
        r0 = math.hypot(start[0] - cx, start[1] - cy)
        r1 = math.hypot(end[0] - cx, end[1] - cy)
        if r0 < 1e-9 or abs(r0 - r1) > max(0.01, r0 * 0.001):
            add_err(n, "invalid arc (radius %.3f vs %.3f)" % (r0, r1))
        a0 = math.atan2(start[1] - cy, start[0] - cx)
        a1 = math.atan2(end[1] - cy, end[0] - cx)
        cw = name == 'G2'
        sweep = (a0 - a1) if cw else (a1 - a0)
        while sweep <= 1e-9:
            sweep += 2. * math.pi
        # Check the axis extremes crossed by the arc
        for k in range(4):
            ang = k * math.pi / 2.
            d = (a0 - ang) if cw else (ang - a0)
            while d < 0.:
                d += 2. * math.pi
            if d < sweep:
                check_point(n, [cx + r0 * math.cos(ang),
                                cy + r0 * math.sin(ang), start[2]])
        return sweep * r0 + abs(end[2] - start[2])

def machine_features(printer):
    # Which optional machine modules the program may use
    feats = []
    for obj, name in (('cnc_spindle', 'spindle'), ('cnc_coolant', 'coolant'),
                      ('cnc_toolchange', 'toolchange')):
        if printer.lookup_object(obj, None) is not None:
            feats.append(name)
    return feats

def pierce_delay(printer):
    # Pierce delay done by M3 itself (torch module), 0 without one
    tools = printer.lookup_objects('cnc_tool')
    return tools[0][1].pierce_delay if tools else 0.

class SdTranslatingGCode:
    # Wraps the G-code dispatcher for virtual_sdcard: every program line is
    # translated before it is run. Everything else is passed through.
    def __init__(self, printer, gcode, translator):
        self._printer = printer
        self._gcode = gcode
        self._tr = translator
        self.last_cmd = None
    def __getattr__(self, name):
        return getattr(self._gcode, name)
    def _dwell_after_m3(self, cmd):
        # CAM posts (Fusion Mach3 Plasma) write "M3" + "G4 P<pierce delay>".
        # M3 already waited the pierce delay of the torch module: wait only
        # the rest, so the longer of the two is used, not their sum.
        m = WORD_RE.search(cmd[2:].upper())
        ms = float(m.group(2)) if m and m.group(1) == 'P' else 0.
        rest = max(0., ms - pierce_delay(self._printer) * 1000.)
        return 'G4 P%s' % (fmt(rest),)
    def run_script(self, script):
        out = []
        for line in script.split('\n'):
            try:
                cmds = self._tr.translate(line)
            except TranslateError as e:
                raise self._gcode.error(str(e))
            for cmd in cmds:
                name = cmd.split()[0].upper()
                if name == 'G4' and self.last_cmd in ('M3', 'M4'):
                    cmd = self._dwell_after_m3(cmd)
                self.last_cmd = name
                out.append(cmd)
        if out:
            self._gcode.run_script('\n'.join(out))

class CncProgram:
    def __init__(self, config, cnc_motion, cnc_coords):
        self.printer = config.get_printer()
        self.motion = cnc_motion
        self.coords = cnc_coords
        self.check_on_start = config.getboolean('check_on_start', True)
        self.translator = CncTranslator()
        self.last_check = {}
        gcode = self.printer.lookup_object('gcode')
        gcode.register_command('CNC_CHECK', self.cmd_CNC_CHECK,
                               desc=self.cmd_CNC_CHECK_help)
        gcode.register_command('G40', lambda gcmd: None)
        webhooks = self.printer.lookup_object('webhooks')
        webhooks.register_endpoint('cnc/check_file', self._handle_web_check)
        self.printer.register_event_handler("klippy:connect",
                                            self._handle_connect)
    def _handle_connect(self):
        self.translator.features = frozenset(machine_features(self.printer))
        sd = self.printer.lookup_object('virtual_sdcard', None)
        if sd is None:
            return
        self.sd = sd
        # CAM post processors write .nc / .ngc / .tap files
        from . import virtual_sdcard
        for ext in ('nc', 'ngc', 'tap'):
            if ext not in virtual_sdcard.VALID_GCODE_EXTS:
                virtual_sdcard.VALID_GCODE_EXTS.append(ext)
        self.sd_gcode = SdTranslatingGCode(self.printer, sd.gcode,
                                           self.translator)
        sd.gcode = self.sd_gcode
        gcode = self.printer.lookup_object('gcode')
        self.orig_print_file = gcode.register_command('SDCARD_PRINT_FILE',
                                                      None)
        gcode.register_command('SDCARD_PRINT_FILE',
                               self.cmd_SDCARD_PRINT_FILE,
                               desc="Check and start a CNC program")
    def _path(self, filename):
        sd = self.printer.lookup_object('virtual_sdcard')
        if filename.startswith('/'):
            filename = filename[1:]
        path = os.path.join(sd.sdcard_dirname, filename)
        if not os.path.isfile(path):
            raise self.printer.command_error("File '%s' not found"
                                             % (filename,))
        return path
    def check(self, filename):
        th = self.printer.lookup_object('toolhead')
        kin_st = th.get_kinematics().get_status(None)
        limits = (kin_st['axis_minimum'], kin_st['axis_maximum'])
        checker = ProgramChecker(self.printer, self.coords)
        homed = kin_st['homed_axes']
        start = None
        if all(a in homed for a in 'xyz'):
            start = th.get_position()[:3]
        heights = []
        for _, tool in self.printer.lookup_objects('cnc_tool'):
            for hname, h in (('pierce height', tool.pierce_height),
                             ('cut height', tool.cut_height)):
                if h is not None:
                    heights.append((hname, h))
        res = checker.check_file(self._path(filename), limits,
                                 th.get_max_velocity()[0], start, heights,
                                 pierce_delay(self.printer))
        res['filename'] = filename
        self.last_check = res
        return res
    def _report(self, gcmd, res):
        st = res['stats']
        bb = res['bbox_machine']
        lines = ["Program check %s: %s" % (
            res['filename'], 'OK' if not res['errors'] else
            '%d error(s)' % (len(res['errors']),))]
        lines.append("lines %d, cut %.0f mm, rapid %.0f mm, pierces %d,"
                     " estimated %.1f min" % (
                         st['lines'], st['cut_mm'], st['rapid_mm'],
                         st['pierces'], st['time_s'] / 60.))
        if bb[0][0] is not None:
            lines.append("machine area X %.1f..%.1f Y %.1f..%.1f" % (
                bb[0][0], bb[0][1], bb[1][0], bb[1][1]))
        lines.extend(res['errors'][:10])
        lines.extend(["warning: " + w for w in res['warnings'][:5]])
        gcmd.respond_info('\n'.join(lines))
    cmd_CNC_CHECK_help = "Check a CNC program without moving: CNC_CHECK" \
                         " FILENAME=<file>"
    def cmd_CNC_CHECK(self, gcmd):
        self._report(gcmd, self.check(gcmd.get('FILENAME')))
    def cmd_SDCARD_PRINT_FILE(self, gcmd):
        if self.check_on_start:
            th = self.printer.lookup_object('toolhead')
            homed = th.get_kinematics().get_status(None)['homed_axes']
            if not all(a in homed for a in 'xyz'):
                raise gcmd.error("Home all axes before starting a program")
            res = self.check(gcmd.get('FILENAME'))
            self._report(gcmd, res)
            if res['errors']:
                raise gcmd.error("Program not started: check failed")
        self.translator.motion = None   # new program: no modal motion
        if hasattr(self, 'sd_gcode'):
            self.sd_gcode.last_cmd = None
        self.orig_print_file(gcmd)
    def _handle_web_check(self, web_request):
        web_request.send(self.check(web_request.get_str('filename')))
    def get_status(self, eventtime=None):
        lc = self.last_check
        return {'last_check': {
            'filename': lc.get('filename'),
            'ok': not lc.get('errors') if lc else None,
            'errors': lc.get('errors', [])[:10],
            'stats': lc.get('stats', {}),
        }}
