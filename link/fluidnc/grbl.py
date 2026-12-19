# -*- coding: utf-8 -*-
# grbl / FluidNC protocol: realtime bytes, report parsing, codes
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Written from the public grbl 1.1 interface description (status report,
# realtime commands, alarm and error codes) and the FluidNC command list.
# Shared by the FluidNC bridge and its emulator. Standard library only.
import re

# Realtime commands (sent alone, without a newline)
RT_STATUS = b'?'
RT_HOLD = b'!'
RT_CYCLE_START = b'~'
RT_RESET = b'\x18'
RT_JOG_CANCEL = b'\x85'
RT_FEED_100 = b'\x90'
RT_FEED_PLUS_10 = b'\x91'
RT_FEED_MINUS_10 = b'\x92'
RT_FEED_PLUS_1 = b'\x93'
RT_FEED_MINUS_1 = b'\x94'
RT_RAPID_100 = b'\x95'
RT_RAPID_50 = b'\x96'
RT_RAPID_25 = b'\x97'
RT_SPINDLE_100 = b'\x99'
RT_SPINDLE_PLUS_10 = b'\x9a'
RT_SPINDLE_MINUS_10 = b'\x9b'
RT_SPINDLE_PLUS_1 = b'\x9c'
RT_SPINDLE_MINUS_1 = b'\x9d'
REALTIME = set(b'?!~\x18') | set(range(0x80, 0xa0))

FEED_MIN, FEED_MAX = 10, 200
RAPID_LEVELS = (25, 50, 100)

ALARMS = {
    # FluidNC v4.1 (ExecAlarm in FluidNC/src/Alarm.h)
    1: "Hard limit triggered",
    2: "Soft limit: target beyond the machine travel",
    3: "Reset while in motion, position may be lost",
    4: "Probe already triggered before the probe move",
    5: "Probe did not make contact",
    6: "Homing reset",
    7: "Homing: door opened",
    8: "Homing: pull-off did not clear the switch",
    9: "Homing: switch not found",
    10: "Spindle control error",
    11: "Control or limit pin active at start",
    12: "Homing: ambiguous switch",
    13: "Hard stop",
    14: "Homing required",
    15: "Initialization",
    16: "I/O expander reset",
    17: "G-code error",
    18: "Probe hit a hard limit",
}

ERRORS = {
    1: "G-code word without a letter",
    2: "Bad number format",
    3: "Invalid $ command",
    8: "Not idle",
    9: "G-code locked out during alarm or jog",
    10: "Soft limits need homing",
    15: "Jog target exceeds the machine travel",
    16: "Invalid jog command",
    20: "Unsupported G-code command",
    22: "Feed rate not set",
    24: "Two G-code commands in one modal group",
    33: "Invalid target",
    60: "SD card or file system failed",
    62: "File not found",
}

AXES = 'XYZABC'

def _floats(text):
    return [float(v) for v in text.split(',') if v != '']

def parse_status(line):
    """'<Idle|MPos:1,2,3|FS:0,0|...>' -> dict, None if not a report."""
    line = line.strip()
    if not (line.startswith('<') and line.endswith('>')):
        return None
    parts = line[1:-1].split('|')
    state = parts[0]
    sub = None
    if ':' in state:
        state, sub = state.split(':', 1)
    out = {'state': state, 'substate': sub}
    for p in parts[1:]:
        if ':' not in p:
            continue
        key, val = p.split(':', 1)
        try:
            if key in ('MPos', 'WPos', 'WCO'):
                out[key.lower()] = _floats(val)
            elif key == 'FS':
                v = _floats(val)
                out['feed'] = v[0]
                out['speed'] = v[1] if len(v) > 1 else 0.
            elif key == 'F':
                out['feed'] = float(val)
            elif key == 'Ov':
                v = [int(float(x)) for x in val.split(',')]
                out['ov'] = (v + [100, 100, 100])[:3]
            elif key == 'Pn':
                out['pins'] = val
            elif key == 'SD':
                pct, _, name = val.partition(',')
                out['sd'] = (float(pct), name)
            elif key == 'Ln':
                out['line'] = int(val)
            elif key == 'Bf':
                out['buffer'] = _floats(val)
            elif key == 'A':
                out['accessories'] = val
            else:
                out[key] = val
        except ValueError:
            continue
    if 'pins' not in out:
        out['pins'] = ''
    return out

_BRACKET = re.compile(r'^\[([A-Z0-9]+):(.*)\]$')

def parse_bracket(line):
    """'[G54:1,2,3]' -> ('G54', '1,2,3'); None otherwise."""
    m = _BRACKET.match(line.strip())
    if not m:
        return None
    return m.group(1), m.group(2)

def parse_probe(text):
    """'1.000,2.000,3.000:1' (value of [PRB:...]) -> (pos, success)."""
    pos, _, ok = text.rpartition(':')
    return _floats(pos), ok.strip() == '1'

def parse_gc(text):
    """Value of [GC:G0 G54 G17 ...] -> dict of the modal state."""
    words = text.split()
    out = {'wcs': 'G54', 'spindle': 'M5', 'coolant': 'M9', 'units': 'G21',
           'distance': 'G90', 'tool': 0, 'feed': 0., 'speed': 0.}
    for w in words:
        if w in ('G54', 'G55', 'G56', 'G57', 'G58', 'G59'):
            out['wcs'] = w
        elif w in ('M3', 'M4', 'M5'):
            out['spindle'] = w
        elif w in ('M7', 'M8', 'M9'):
            out['coolant'] = w
        elif w in ('G20', 'G21'):
            out['units'] = w
        elif w in ('G90', 'G91'):
            out['distance'] = w
        elif w[:1] in 'TFS' and len(w) > 1:
            try:
                val = float(w[1:])
            except ValueError:
                continue
            out[{'T': 'tool', 'F': 'feed', 'S': 'speed'}[w[0]]] = (
                int(val) if w[0] == 'T' else val)
    return out

def parse_reply(line):
    """'ok' -> ('ok', None), 'error:20' -> ('error', 20),
    'ALARM:2' -> ('alarm', 2), anything else None."""
    s = line.strip()
    if s == 'ok':
        return 'ok', None
    low = s.lower()
    for kind in ('error', 'alarm'):
        if low.startswith(kind + ':'):
            try:
                return kind, int(s.split(':', 1)[1])
            except ValueError:
                return kind, 0
    return None

def error_text(code):
    return "error:%d %s" % (code, ERRORS.get(code, ''))

def alarm_text(code):
    return "ALARM:%d %s" % (code, ALARMS.get(code, ''))

def is_greeting(line):
    """Start-up banner after a reset ('Grbl 3.9 [FluidNC v3.9.9 ...]')."""
    return line.startswith('Grbl ') or line.startswith('GrblHAL ')

def parse_version(line):
    """FluidNC version from the banner or [VER:...] -> 'v3.9.9' or ''."""
    m = re.search(r'FluidNC\s+(v[0-9][^\s\]:]*)', line)
    return m.group(1) if m else ''

def feed_override_bytes(current, target):
    """Realtime bytes that move the feed override from current to target
    (both percent). Uses the 10 % steps first, then 1 %."""
    target = max(FEED_MIN, min(FEED_MAX, int(round(target))))
    out = bytearray()
    if abs(target - 100) < abs(target - current):
        out += RT_FEED_100
        current = 100
    diff = target - current
    step10 = RT_FEED_PLUS_10 if diff > 0 else RT_FEED_MINUS_10
    step1 = RT_FEED_PLUS_1 if diff > 0 else RT_FEED_MINUS_1
    out += step10 * (abs(diff) // 10)
    out += step1 * (abs(diff) % 10)
    return bytes(out)

def rapid_override_byte(target):
    """Nearest of the three rapid levels -> (byte, level)."""
    level = min(RAPID_LEVELS, key=lambda v: abs(v - target))
    return {25: RT_RAPID_25, 50: RT_RAPID_50, 100: RT_RAPID_100}[level], level

def strip_comment(line):
    """Removes ( ) and ; comments and spaces at the ends."""
    out = []
    depth = 0
    for ch in line:
        if ch == '(':
            depth += 1
        elif ch == ')' and depth:
            depth -= 1
        elif ch == ';' and not depth:
            break
        elif not depth:
            out.append(ch)
    return ''.join(out).strip()

_WORD = re.compile(r'([A-Za-z])\s*([-+]?(?:\d+\.?\d*|\.\d+))')

def words(line):
    """G-code line -> list of (letter, value)."""
    return [(m.group(1).upper(), float(m.group(2)))
            for m in _WORD.finditer(strip_comment(line))]
