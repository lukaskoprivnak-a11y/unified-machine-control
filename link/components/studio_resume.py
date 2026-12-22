# Studio resume: builds the program that continues an interrupted job
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# The core records where a program was interrupted (klippy cnc_resume).
# This component turns that record and the program text into a new, plain
# G-code file the operator can look at and start like any other job:
#  - "point":  continue at the point where the machine stopped,
#  - "back":   go back X mm along the path (inside the current cut) and
#              light the torch there again,
#  - "line":   continue at a chosen line (or the start of a part).
# Every variant first replays the setup lines of the program (units,
# absolute/relative, work offset, tool offset, overrides, tool settings),
# switches the torch off, lifts to a safe height, moves above the start
# point and only then lights the torch (M3) and cuts on.
#
# Nothing here moves the machine: the file is only written. The panel
# makes the operator confirm and start it.
#
# GET  /server/studio_resume/state     the record of the interrupted job
# POST /server/studio_resume/prepare   write the resume program
# POST /server/studio_resume/clear     forget the record
#
# [studio_resume]
# record: ~/printer_data/config/unimo_resume.json   (written by the core)
# gcodes: ~/printer_data/gcodes
from __future__ import annotations
import json
import logging
import math
import os
import re
from typing import TYPE_CHECKING, Any, Dict, List, Optional, Tuple

try:
    from ..common import RequestType, WebRequest
except ImportError:          # imported by the tests without the server
    RequestType = WebRequest = None

if TYPE_CHECKING:
    from ..confighelper import ConfigHelper

PREFIX = '/server/studio_resume/'
RESUME_DIR = '_resume'
EPS = 1e-6
WORD_RE = re.compile(r'([A-Za-z])\s*([-+]?(?:\d+\.?\d*|\.\d+))')
AXES = 'XYZ'
# Lines of the program prefix that are replayed before the continuation
# (modal setup only; nothing that moves, lights the torch or probes)
REPLAY_G = {'17', '18', '19', '20', '21', '40', '43', '49', '54', '55',
            '56', '57', '58', '59', '61', '90', '91', '90.1', '91.1', '94'}
REPLAY_M = {'220', '221', '7', '8', '9'}
REPLAY_CMD = ('SET_CNC_TOOL',)


def strip_comments(line: str) -> str:
    line = re.sub(r'\([^)]*\)', ' ', line)
    return line.split(';', 1)[0].strip()


def num(v: float) -> str:
    s = '%.4f' % (v,)
    s = s.rstrip('0').rstrip('.')
    return '0' if s in ('', '-0') else s


class Seg:
    """One executed line: where it started, where it ended, what it is."""
    __slots__ = ('idx', 'pos', 'text', 'kind', 'start', 'end', 'center',
                 'cw', 'torch', 'absolute', 'scale', 'feed', 'modal', 'axes',
                 'has_g')

    def __init__(self) -> None:
        self.idx = 0
        self.pos = 0                    # byte offset of the line
        self.text = ''
        self.kind = 'other'             # rapid line arc other m3 m5 end
        self.start = (0., 0., 0.)
        self.end = (0., 0., 0.)
        self.center: Optional[Tuple[float, float]] = None
        self.cw = False
        self.torch = False              # torch on BEFORE this line
        self.absolute = True
        self.scale = 1.
        self.feed = 0.
        self.modal = 'G0'               # modal motion BEFORE this line
        self.axes = ''                  # axis words of this line
        self.has_g = False              # the line names a motion G word


def arc_center(start, end, words, cw, scale) -> Optional[Tuple[float, float]]:
    if 'I' in words or 'J' in words:
        return (start[0] + words.get('I', 0.) * scale,
                start[1] + words.get('J', 0.) * scale)
    if 'R' in words:
        r = words['R'] * scale
        dx, dy = end[0] - start[0], end[1] - start[1]
        d = math.hypot(dx, dy)
        if d < EPS or abs(r) < d / 2. - 1e-9:
            return None
        h = math.sqrt(max(0., r * r - d * d / 4.))
        mx, my = (start[0] + end[0]) / 2., (start[1] + end[1]) / 2.
        # the centre is left of the chord for CCW with a positive radius
        # (and for CW with a negative one), right of it otherwise
        left = (not cw) == (r > 0)
        sign = 1. if left else -1.
        return (mx + sign * h * (-dy) / d, my + sign * h * dx / d)
    return None


def parse_program(text: str) -> List[Seg]:
    """Walks the program and keeps the state before every line."""
    segs: List[Seg] = []
    pos = [0., 0., 0.]
    absolute = True
    scale = 1.
    feed = 0.
    modal = 'G0'
    torch = False
    offset = 0
    for idx, raw in enumerate(text.split('\n')):
        seg = Seg()
        seg.idx = idx
        seg.pos = offset
        seg.text = raw
        offset += len(raw.encode('utf-8')) + 1
        seg.start = tuple(pos)
        seg.absolute = absolute
        seg.scale = scale
        seg.feed = feed
        seg.torch = torch
        seg.modal = modal
        code = strip_comments(raw)
        words: Dict[str, float] = {}
        gs: List[str] = []
        ms: List[str] = []
        for letter, val in WORD_RE.findall(code):
            letter = letter.upper()
            if letter == 'G':
                gs.append(re.sub(r'^0+(?=\d)', '', val.lstrip('+')))
            elif letter == 'M':
                ms.append(str(int(float(val))))
            else:
                words[letter] = float(val)
        gs = [g[:-2] if g.endswith('.0') else g for g in gs]
        if '20' in gs:
            scale = 25.4
        elif '21' in gs:
            scale = 1.
        if '90' in gs:
            absolute = True
        elif '91' in gs:
            absolute = False
        if 'F' in words:
            feed = words['F'] * scale
        for g in gs:
            if g in ('0', '1', '2', '3'):
                modal = 'G' + g
        has_axis = any(a in words for a in AXES)
        seg.axes = ''.join(a for a in AXES if a in words)
        seg.has_g = any(g in ('0', '1', '2', '3') for g in gs)
        other_motion = [g for g in gs if g in ('28', '30', '53', '92', '10',
                                               '38.2', '38.3', '38.4',
                                               '38.5', '31')]
        seg.kind = 'other'
        if other_motion:
            seg.kind = 'unknown'
        elif '3' in ms or '4' in ms:
            seg.kind = 'm3'
            torch = True
        elif '5' in ms:
            seg.kind = 'm5'
            torch = False
        elif '2' in ms or '30' in ms:
            seg.kind = 'end'
        elif has_axis or any(g in ('0', '1', '2', '3') for g in gs):
            mode = next((g for g in gs if g in ('0', '1', '2', '3')),
                        modal[1:])
            new = list(pos)
            for i, a in enumerate(AXES):
                if a in words:
                    v = words[a] * scale
                    new[i] = v if absolute else pos[i] + v
            seg.end = tuple(new)
            if mode == '0':
                seg.kind = 'rapid'
            elif mode == '1':
                seg.kind = 'line'
            else:
                seg.cw = mode == '2'
                seg.center = arc_center(pos, new, words, seg.cw, scale)
                seg.kind = 'arc' if seg.center is not None else 'line'
            pos = new
        seg.end = tuple(pos)
        segs.append(seg)
    return segs


def line_index_at(segs: List[Seg], byte_pos: int) -> int:
    """The line that contains the byte offset of the record."""
    best = 0
    for s in segs:
        if s.pos <= byte_pos:
            best = s.idx
        else:
            break
    return best


# ------------------------------------------------------------ geometry
def seg_length(s: Seg) -> float:
    if s.kind == 'line':
        return math.dist(s.start, s.end)
    if s.kind == 'arc':
        return arc_radius(s) * abs(arc_sweep(s))
    return 0.


def arc_radius(s: Seg) -> float:
    return math.hypot(s.start[0] - s.center[0], s.start[1] - s.center[1])


def arc_sweep(s: Seg) -> float:
    """Signed sweep (negative for G2 clockwise)."""
    a0 = math.atan2(s.start[1] - s.center[1], s.start[0] - s.center[0])
    a1 = math.atan2(s.end[1] - s.center[1], s.end[0] - s.center[0])
    if s.cw:
        d = (a0 - a1) % (2 * math.pi)
        return -(d if d > 1e-9 else 2 * math.pi)
    d = (a1 - a0) % (2 * math.pi)
    return d if d > 1e-9 else 2 * math.pi


def point_at(s: Seg, dist: float) -> Tuple[float, float, float]:
    """The point `dist` from the start along a cutting segment."""
    total = seg_length(s)
    f = 0. if total < EPS else min(max(dist / total, 0.), 1.)
    z = s.start[2] + (s.end[2] - s.start[2]) * f
    if s.kind == 'line':
        return (s.start[0] + (s.end[0] - s.start[0]) * f,
                s.start[1] + (s.end[1] - s.start[1]) * f, z)
    a0 = math.atan2(s.start[1] - s.center[1], s.start[0] - s.center[0])
    a = a0 + arc_sweep(s) * f
    r = arc_radius(s)
    return (s.center[0] + r * math.cos(a), s.center[1] + r * math.sin(a), z)


def project(s: Seg, p) -> Tuple[float, float]:
    """(distance from the start along the segment, distance of p from it)."""
    total = seg_length(s)
    if s.kind == 'line':
        dx, dy = s.end[0] - s.start[0], s.end[1] - s.start[1]
        d2 = dx * dx + dy * dy
        t = 0. if d2 < EPS else ((p[0] - s.start[0]) * dx
                                 + (p[1] - s.start[1]) * dy) / d2
        t = min(max(t, 0.), 1.)
        q = (s.start[0] + dx * t, s.start[1] + dy * t)
        return t * total, math.hypot(p[0] - q[0], p[1] - q[1])
    cx, cy = s.center
    a0 = math.atan2(s.start[1] - cy, s.start[0] - cx)
    ap = math.atan2(p[1] - cy, p[0] - cx)
    sweep = arc_sweep(s)
    if sweep < 0:
        d = (a0 - ap) % (2 * math.pi)
        frac = d / abs(sweep) if abs(sweep) > EPS else 0.
    else:
        d = (ap - a0) % (2 * math.pi)
        frac = d / sweep if sweep > EPS else 0.
    if frac > 1.:
        # beyond the end of the arc: whichever end is angularly nearer
        past = d - abs(sweep)
        frac = 1. if past < 2 * math.pi - d else 0.
    frac = min(max(frac, 0.), 1.)
    q = point_at(s, frac * total)
    return frac * total, math.hypot(p[0] - q[0], p[1] - q[1])


# ------------------------------------------------------------ builder
def replayable(code: str) -> bool:
    """A setup line that is safe to repeat before the continuation."""
    code = strip_comments(code)
    if not code:
        return False
    first = code.split()[0].upper()
    if re.match(r'^[A-Z_]{4,}$', first):
        return first in REPLAY_CMD
    words = WORD_RE.findall(code)
    if not words:
        return False
    for letter, val in words:
        letter = letter.upper()
        v = re.sub(r'^0+(?=\d)', '', val.lstrip('+'))
        v = v[:-2] if v.endswith('.0') else v
        if letter == 'G' and v in REPLAY_G:
            continue
        if letter == 'M' and v in REPLAY_M:
            continue
        if letter in 'FSPH' and ' ' != letter:
            # F alone (feed) is fine; H belongs to G43, P/S to M220/M221
            continue
        return False
    return True


def move_text(kind: str, cw: bool, end, centre, start, axes: str,
              scale: float) -> str:
    out = ['G1' if kind == 'line' else ('G2' if cw else 'G3')]
    for i, a in enumerate(AXES):
        if a == 'Z' and 'Z' not in axes and i == 2:
            continue
        out.append(a + num(end[i] / scale))
    if kind == 'arc':
        out.append('I' + num((centre[0] - start[0]) / scale))
        out.append('J' + num((centre[1] - start[1]) / scale))
    return ' '.join(out)


def find_m3(segs: List[Seg], idx: int) -> Optional[int]:
    j = idx
    while j >= 0:
        if segs[j].kind == 'm3':
            return j
        if segs[j].kind == 'm5':
            return None
        j -= 1
    return None


def part_start(segs: List[Seg], idx: int) -> Tuple[float, float, float]:
    """Where the work of line `idx` begins: a part starts with a comment and
    a rapid move, so the machine goes straight to the end of those moves and
    not first to the end of the part before it."""
    s0 = segs[idx]
    pos = s0.start
    for s in segs[idx:]:
        if s.kind == 'other' and not strip_comments(s.text):
            continue
        if s.kind != 'rapid' or not s.absolute or s.scale != s0.scale \
                or re.search(r'G5[3-9]', s.text.upper()):
            break
        pos = s.end
    return pos


def build_resume(text: str, record: Dict[str, Any], mode: str,
                 back_mm: float = 0., line: Optional[int] = None,
                 safe_z: Optional[float] = None,
                 source: str = '') -> Dict[str, Any]:
    segs = parse_program(text)
    n = len(segs)
    warnings: List[str] = []
    idx = line_index_at(segs, int(record.get('line_pos') or 0))
    work = record.get('work')
    seg = segs[idx]
    stop = tuple(work) if work and len(work) >= 3 else None
    cut_line = seg.kind in ('line', 'arc')
    part: Optional[int] = None            # segment finished from `start`
    start: Tuple[float, float, float]
    first_text = idx                      # first original line kept
    reignite: Optional[str] = None
    m3 = find_m3(segs, idx) if seg.torch or seg.kind == 'm3' else None
    m3_text = segs[m3].text.strip() if m3 is not None else 'M3'
    used_back = 0.

    if mode == 'line':
        if line is None or not 1 <= int(line) <= n:
            raise ValueError('line out of range')
        first_text = int(line) - 1
        s0 = segs[first_text]
        start = s0.start
        if s0.torch and s0.kind != 'm3':
            m = find_m3(segs, first_text)
            reignite = segs[m].text.strip() if m is not None else 'M3'
        verb = first_text
        if not s0.torch:
            start = part_start(segs, first_text)
    elif cut_line and stop is not None:
        along, off = project(seg, stop)
        if off > 3.:
            warnings.append('off_path')
        want = max(0., float(back_mm or 0.))
        pj = idx
        if want <= along + EPS:
            start = point_at(seg, along - want)
            used_back = want
            part = idx
            verb = idx + 1
        else:
            remaining = want - along
            j = idx - 1
            found = False
            while j >= 0 and (m3 is None or j > m3):
                sj = segs[j]
                if sj.kind in ('line', 'arc'):
                    ln = seg_length(sj)
                    if remaining <= ln + EPS:
                        start = point_at(sj, ln - remaining)
                        part = j
                        verb = j + 1
                        found = True
                        break
                    remaining -= ln
                elif sj.kind in ('rapid', 'unknown', 'm5'):
                    start = sj.end
                    verb = j + 1
                    found = True
                    break
                j -= 1
            if found:
                used_back = want
            else:
                # back to the start of the cut: the pierce point
                if m3 is not None:
                    start = segs[m3].start
                    first_text = verb = m3
                    reignite = None
                    used_back = want - remaining
                else:
                    start = segs[idx].start
                    first_text = verb = idx
            if found and m3 is not None:
                reignite = m3_text
        if part is not None and mode in ('point', 'back') and \
                reignite is None and seg.torch:
            reignite = m3_text
    else:
        # interrupted in a pierce, a travel move or a pause: repeat that line
        if stop is None and not seg.kind == 'm3':
            warnings.append('no_position')
        first_text = verb = idx
        start = seg.start
        if seg.torch and seg.kind != 'm3':
            m = find_m3(segs, idx)
            reignite = segs[m].text.strip() if m is not None else 'M3'
    if part is not None:
        first_text = part
    # safe height (work Z): given, else the highest Z of the earlier rapid
    # moves of the program, else the safe height of the torch (sheet = Z0)
    sc = segs[first_text].scale
    safe: Optional[float]
    if safe_z is not None:
        safe = float(safe_z) * sc
    else:
        zs = [s.end[2] for s in segs[:first_text + 1]
              if s.kind == 'rapid' and 'Z' in s.axes]
        if zs:
            safe = max(zs)
        elif record.get('safe_height') is not None:
            safe = float(record['safe_height']) * sc
        else:
            safe = None
            warnings.append('no_safe_z')
    out: List[str] = ['(Unimo resume of %s, mode %s%s)' % (
        os.path.basename(source or str(record.get('file', ''))), mode,
        (', back %s mm' % num(used_back)) if used_back else '')]
    out.append('M5')           # torch off (and up) before anything else
    for s in segs[:first_text]:
        if replayable(s.text):
            out.append(s.text.rstrip())
    out.append('G90')
    if safe is not None:
        out.append('G0 Z' + num(safe / sc))
    out.append('G0 X%s Y%s' % (num(start[0] / sc), num(start[1] / sc)))
    machine_modal = 'G0'
    if reignite:
        out.append(reignite)
    if part is not None:
        sp = segs[part]
        feed_after = segs[part + 1].feed if part + 1 < n else sp.feed
        if feed_after:
            out.append('F' + num(feed_after / sc))
        out.append(move_text(sp.kind, sp.cw, sp.end, sp.center, start,
                             sp.axes, sc))
        machine_modal = 'G1' if sp.kind == 'line' else (
            'G2' if sp.cw else 'G3')
    elif verb < n and segs[verb].feed:
        out.append('F' + num(segs[verb].feed / sc))
    if not segs[verb].absolute if verb < n else not segs[-1].absolute:
        out.append('G91')
    for k in range(verb, n):
        sk = segs[k]
        txt = sk.text.rstrip()
        if k == verb and sk.axes and not sk.has_g and \
                sk.modal != machine_modal:
            txt = sk.modal + ' ' + txt
        out.append(txt)
    body = '\n'.join(out).rstrip('\n') + '\n'
    res = {'text': body, 'warnings': warnings, 'mode': mode,
           'start': {'x': round(start[0], 3), 'y': round(start[1], 3),
                     'safe_z': None if safe is None else round(safe, 3)},
           'torch': bool(reignite) or (first_text < n
                                      and segs[first_text].kind == 'm3'),
           # lit by an M3 further on (a travel move or a part start first)
           'torch_later': any(s.kind == 'm3' for s in segs[first_text:]),
           'resume_line': verb + 1, 'interrupted_line': idx + 1,
           'back_used': round(used_back, 3)}
    if stop is not None:
        res['stop'] = {'x': round(stop[0], 3), 'y': round(stop[1], 3),
                       'z': round(stop[2], 3)}
    return res


# ---------------------------------------------------------- component
PART_RE = re.compile(r'^\(\s*(\d+)\s*:\s*(.+?)\s*\)\s*$')
BUSY_STATES = ('printing', 'paused')


def list_parts(text: str) -> List[Dict[str, Any]]:
    """Parts of a Unimo CAM program: comment lines "(3: name ...)"."""
    out = []
    for i, raw in enumerate(text.split('\n')):
        m = PART_RE.match(raw.strip())
        if m:
            out.append({'line': i + 1, 'no': int(m.group(1)),
                        'label': m.group(2)})
    return out


def safe_name(path: str) -> str:
    base = os.path.splitext(os.path.basename(path))[0]
    # The operator sees this name: spaces and diacritics stay. Only what
    # would end a G-code parameter or a path is replaced
    base = re.sub(r'[\x00-\x1f"\\/;#*]+', '_', base).strip('._ ') or 'program'
    if base.endswith('_resume'):
        base = base[:-7]
    return base + '_resume.gcode'


class StudioResume:
    def __init__(self, config: ConfigHelper) -> None:
        self.server = config.get_server()
        self.record_path = config.get('record', '')
        for name, rtype, cb in (
                ('state', RequestType.GET, self._handle_state),
                ('prepare', RequestType.POST, self._handle_prepare),
                ('clear', RequestType.POST, self._handle_clear),
                ('trust', RequestType.POST, self._handle_trust)):
            self.server.register_endpoint(PREFIX + name, rtype, cb)

    def _gcodes_root(self) -> str:
        fm = self.server.lookup_component('file_manager')
        return str(fm.get_directory('gcodes'))

    async def _core(self) -> Dict[str, Any]:
        kapis = self.server.lookup_component('klippy_apis')
        try:
            res = await kapis.query_objects({'cnc_resume': None,
                                             'print_stats': None})
        except Exception:
            res = {}
        return res or {}

    def _record_from_file(self) -> Optional[Dict[str, Any]]:
        if not self.record_path:
            return None
        try:
            with open(os.path.expanduser(self.record_path)) as f:
                return json.load(f)
        except (OSError, ValueError):
            return None

    def _rel(self, path: str) -> str:
        root = os.path.realpath(self._gcodes_root())
        full = os.path.realpath(path)
        if full == root or not full.startswith(root + os.sep):
            return ''
        return os.path.relpath(full, root)

    async def _handle_state(self, web_request: WebRequest
                            ) -> Dict[str, Any]:
        core = await self._core()
        cr = core.get('cnc_resume') or {}
        rec = cr.get('record')
        if rec is None and not cr:
            rec = self._record_from_file()
        busy = (core.get('print_stats') or {}).get('state') in BUSY_STATES
        res: Dict[str, Any] = {'available': bool(rec), 'record': rec,
                               'trusted': bool(cr.get('position_trusted')),
                               'busy': busy, 'file_exists': False,
                               'parts': [], 'lines': 0, 'file_rel': ''}
        if rec:
            try:
                with open(rec['file'], encoding='utf-8',
                          errors='replace') as f:
                    text = f.read()
                res['file_exists'] = True
                res['parts'] = list_parts(text)
                res['lines'] = text.count('\n') + 1
                segs = parse_program(text)
                res['line'] = line_index_at(segs, int(rec.get('line_pos')
                                                      or 0)) + 1
                res['file_rel'] = self._rel(rec['file'])
            except OSError:
                pass
        return res

    async def _handle_prepare(self, web_request: WebRequest
                              ) -> Dict[str, Any]:
        mode = web_request.get_str('mode', 'point')
        if mode not in ('point', 'back', 'line'):
            raise self.server.error('Unknown mode', 400)
        back = web_request.get_float('back_mm', 0.)
        line = web_request.get_int('line', 0) or None
        safe = web_request.get('safe_z', None)
        core = await self._core()
        if (core.get('print_stats') or {}).get('state') in BUSY_STATES:
            raise self.server.error(
                'Beží úloha, najprv ju zastav. || A job is running, stop '
                'it first.', 409)
        rec = (core.get('cnc_resume') or {}).get('record') \
            or self._record_from_file()
        if not rec:
            raise self.server.error(
                'Niet čo obnoviť. || Nothing to resume.', 404)
        try:
            with open(rec['file'], encoding='utf-8', errors='replace') as f:
                text = f.read()
        except OSError:
            raise self.server.error(
                'Prerušený program už neexistuje. || The interrupted '
                'program no longer exists.', 404)
        try:
            res = build_resume(text, rec, mode, back_mm=back, line=line,
                               safe_z=None if safe in (None, '') else
                               float(safe), source=rec['file'])
        except ValueError as e:
            raise self.server.error(str(e), 400)
        out_dir = os.path.join(self._gcodes_root(), RESUME_DIR)
        os.makedirs(out_dir, exist_ok=True)
        name = safe_name(rec['file'])
        with open(os.path.join(out_dir, name), 'w', encoding='utf-8') as f:
            f.write(res['text'])
        res['file'] = RESUME_DIR + '/' + name
        res['lines'] = res['text'].count('\n')
        res['text'] = res['text'][:4000]
        logging.info('studio_resume: %s written (%s)', res['file'], mode)
        return res

    async def _handle_clear(self, web_request: WebRequest
                            ) -> Dict[str, Any]:
        kapis = self.server.lookup_component('klippy_apis')
        await kapis.run_gcode('CNC_RESUME_CLEAR')
        return {'cleared': True}

    async def _handle_trust(self, web_request: WebRequest
                            ) -> Dict[str, Any]:
        kapis = self.server.lookup_component('klippy_apis')
        await kapis.run_gcode('CNC_RESUME_TRUST')
        return {'trusted': True}


def load_component(config: ConfigHelper) -> StudioResume:
    return StudioResume(config)
