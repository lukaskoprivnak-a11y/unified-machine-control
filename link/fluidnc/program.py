# -*- coding: utf-8 -*-
# Program check for FluidNC: travel limits, supported codes, statistics
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Runs over the G-code file before it is sent to the board, the same
# job as CNC_CHECK of the Unimo core: every move must stay inside the
# machine travel (with the current work offset), every code must be one
# FluidNC knows. Also counts the cut length, pierces (M3) and estimates
# the time.
import math

import grbl

G_OK = {0, 1, 2, 3, 4, 10, 17, 18, 19, 20, 21, 38.2, 38.3, 38.4, 38.5, 40,
        43.1, 49, 53, 54, 55, 56, 57, 58, 59, 61, 80, 90, 91, 91.1, 92, 93,
        94}
M_OK = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 30, 62, 63, 64, 65, 66, 67, 68}
MAX_ERRORS = 10

def check(lines, wco, limits, rapid_mm_min=6000., name=''):
    """lines: iterable of text, wco: work offset [x,y,z] in machine
    coordinates, limits: [(min, max)] per axis or None.
    Returns the last_check dict of cnc_program."""
    errors = []
    pos = [0., 0., 0.]          # work coordinates
    known = [False, False, False]
    absolute, inches, mode = True, False, 0
    feed = 0.
    torch = False
    cut = rapid = time_s = 0.
    pierces = 0
    lines_n = 0
    lo = [math.inf] * 3
    hi = [-math.inf] * 3

    def err(n, text):
        if len(errors) < MAX_ERRORS:
            errors.append('line %d: %s' % (n, text))

    def visit(p, n):
        for i in range(3):
            if not known[i]:
                continue
            m = p[i] + wco[i]
            lo[i] = min(lo[i], m)
            hi[i] = max(hi[i], m)
            if limits and limits[i] is not None:
                a, b = limits[i]
                if m < a - 1e-6 or m > b + 1e-6:
                    err(n, '%s %.3f is outside the machine travel '
                        '%.1f..%.1f' % ('XYZ'[i], m, a, b))
                    return False
        return True

    for n, raw in enumerate(lines, 1):
        text = grbl.strip_comment(raw)
        if not text or text.startswith('%'):
            continue
        lines_n += 1
        if text.startswith('$'):
            err(n, '%s: $ commands are not allowed in a program' % text)
            continue
        ws = grbl.words(text)
        vals = {}
        motion = None
        g53 = False
        for k, v in ws:
            if k == 'G':
                g = round(v, 1)
                if g not in G_OK:
                    err(n, 'G%g is not supported by FluidNC' % v)
                    continue
                if g in (0, 1, 2, 3):
                    mode = motion = int(g)
                elif g in (90, 91):
                    absolute = g == 90
                elif g in (20, 21):
                    inches = g == 20
                elif g == 53:
                    g53 = True
                elif g == 4:
                    time_s += 0.
            elif k == 'M':
                if round(v) not in M_OK:
                    err(n, 'M%g is not supported by FluidNC' % v)
                elif v in (3, 4):
                    if not torch:
                        pierces += 1
                    torch = True
                elif v == 5:
                    torch = False
            elif k == 'N':
                continue
            else:
                vals[k] = v
        if 'F' in vals:
            feed = vals['F'] * (25.4 if inches else 1.)
        if 'P' in vals and any(k == 'G' and v == 4 for k, v in ws):
            time_s += vals['P']
        if not any(a in vals for a in 'XYZ'):
            continue
        if any(k == 'G' and v in (10, 92) for k, v in ws):
            continue
        if motion is None:
            motion = mode
        new = list(pos)
        scale = 25.4 if inches else 1.
        for i, a in enumerate('XYZ'):
            if a in vals:
                v = vals[a] * scale
                if g53:
                    v -= wco[i]
                new[i] = v if absolute or g53 else pos[i] + v
                known[i] = True
        if motion in (1, 2, 3) and not feed:
            err(n, 'feed rate (F) not set')
        dist = math.dist(pos, new)
        if motion in (2, 3):
            ok = True
            for p in arc_points(pos, new, vals, scale, motion == 2):
                ok = visit(p, n) and ok
                if not ok:
                    break
            dist = arc_length(pos, new, vals, scale, motion == 2) or dist
        else:
            visit(new, n)
        if motion == 0:
            rapid += dist
            time_s += dist / (rapid_mm_min / 60.)
        else:
            if torch:
                cut += dist
            if feed:
                time_s += dist / (feed / 60.)
        pos = new
    bounds = None
    if all(math.isfinite(v) for v in lo[:2] + hi[:2]):
        bounds = {'min': [round(v, 3) if math.isfinite(v) else None
                          for v in lo],
                  'max': [round(v, 3) if math.isfinite(v) else None
                          for v in hi]}
    return {'filename': name, 'ok': not errors, 'errors': errors,
            'stats': {'lines': lines_n, 'cut_mm': round(cut, 1),
                      'rapid_mm': round(rapid, 1), 'pierces': pierces,
                      'time_s': round(time_s, 1), 'bounds': bounds}}

def _arc(start, end, vals, scale, cw):
    cx = start[0] + vals.get('I', 0.) * scale
    cy = start[1] + vals.get('J', 0.) * scale
    if 'R' in vals:
        r = vals['R'] * scale
        dx, dy = end[0] - start[0], end[1] - start[1]
        d = math.hypot(dx, dy)
        if d == 0. or abs(r) < d / 2.:
            return None
        h = math.sqrt(r * r - d * d / 4.)
        if (r > 0) == cw:
            h = -h
        cx = start[0] + dx / 2. - h * dy / d
        cy = start[1] + dy / 2. + h * dx / d
    r = math.hypot(start[0] - cx, start[1] - cy)
    a0 = math.atan2(start[1] - cy, start[0] - cx)
    a1 = math.atan2(end[1] - cy, end[0] - cx)
    sweep = a1 - a0
    if cw and sweep >= 0:
        sweep -= 2 * math.pi
    elif not cw and sweep <= 0:
        sweep += 2 * math.pi
    return cx, cy, r, a0, sweep

def arc_points(start, end, vals, scale, cw, step=5.):
    a = _arc(start, end, vals, scale, cw)
    if a is None:
        return [end]
    cx, cy, r, a0, sweep = a
    n = max(4, int(abs(sweep) * r / step))
    return [[cx + r * math.cos(a0 + sweep * k / n),
             cy + r * math.sin(a0 + sweep * k / n),
             start[2] + (end[2] - start[2]) * k / n] for k in range(1, n + 1)]

def arc_length(start, end, vals, scale, cw):
    a = _arc(start, end, vals, scale, cw)
    if a is None:
        return None
    return abs(a[4]) * a[2]
