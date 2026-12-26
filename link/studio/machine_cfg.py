# Moving the dimensions of the machine into machine.cfg (v0.8.5)
#
# Until v0.8.4 the dimensions lived in three places: machine.cfg ([cnc_axis a]),
# cnc_axis_a.json (it overrode the config) and the machine profile in the
# database of Studio. Now machine.cfg is the only place ([table],
# [plate_stop N], [chuck]). This module (no I/O, unit tested) compares the
# old places and makes the text of the new sections; the old keys of
# [cnc_axis a] stay in the file as comments, nothing else of the file is
# touched (comments and hand made changes stay).
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import re

# the keys that moved out of [cnc_axis a]
MOVED_KEYS = ('axis_y', 'axis_height', 'table_z', 'clearance', 'max_radius',
              'chuck_length', 'chuck_dia', 'chuck_bore', 'chuck_radius',
              'keepout_gap', 'keepout_zgap', 'keepout', 'table_x', 'table_y',
              'chuck_side', 'gantry', 'chuck_parts')
STR_KEYS = ('gantry', 'chuck_parts')
MARK = '#*# <---- SAVE_CONFIG ---->'
SECTION_RE = re.compile(r'^\[\s*(.*?)\s*\]')
OPTION_RE = re.compile(r'^([^\s:=#;][^:=]*?)\s*[:=]\s*(.*?)\s*$')


def split_sections(text):
    """-> [(name or None, first line, end line exclusive)] (0-based)."""
    lines = text.split('\n')
    out = []
    cur = None
    start = 0
    for i, line in enumerate(lines):
        if line.startswith('#*#'):
            break
        m = SECTION_RE.match(line)
        if m:
            out.append((cur, start, i))
            cur = ' '.join(m.group(1).lower().split())
            start = i
    out.append((cur, start, len(lines)))
    return [s for s in out if s[1] < s[2]]


def _clean(value):
    # an inline comment starts with " #" or " ;"
    return re.split(r'\s[#;]', value, maxsplit=1)[0].strip()


def section_options(lines):
    opts = {}
    for line in lines:
        m = OPTION_RE.match(line)
        if m:
            opts[m.group(1).strip().lower()] = _clean(m.group(2))
    return opts


def find_rotary(text):
    """The [cnc_axis X] with role rotary_a -> (name, options) or None."""
    lines = text.split('\n')
    for name, a, b in split_sections(text):
        if name and name.startswith('cnc_axis '):
            opts = section_options(lines[a + 1:b])
            if opts.get('role') == 'rotary_a':
                return name, opts
    return None


def has_section(text, name):
    return any(n == name for n, a, b in split_sections(text))


def migrated(text):
    return has_section(text, 'table') or has_section(text, 'chuck')


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def parse_parts(text):
    out = []
    for part in str(text or '').replace(';', ',').split(','):
        bits = part.strip().split(':')
        if len(bits) == 2:
            a, b = _num(bits[0]), _num(bits[1])
            if a is not None and b is not None:
                out.append((a, b))
    return out


def legacy_values(text, json_geo):
    """The values the core used until v0.8.4 (config, the JSON over it) and
    the same from the config alone -> (cfg, effective)."""
    found = find_rotary(text)
    cfg = {}
    if found:
        for k in MOVED_KEYS:
            if k in found[1]:
                cfg[k] = found[1][k] if k in STR_KEYS else _num(found[1][k])
    eff = dict(cfg)
    if isinstance(json_geo, dict):
        data = dict(json_geo)
        # an old file (no chuck_side) must not override a chuck beyond X0
        if 'chuck_side' not in data and (cfg.get('chuck_side') or 0) > .5:
            for k in ('chuck_parts', 'gantry', 'keepout'):
                data.pop(k, None)
        for k in MOVED_KEYS:
            if k in data and data[k] is not None:
                eff[k] = str(data[k]) if k in STR_KEYS else _num(data[k])
    return cfg, eff


def _jaw_end(geo):
    parts = parse_parts(geo.get('chuck_parts'))
    if not parts:
        return None
    left = (geo.get('chuck_side') or 0) > .5
    return max(p[1] for p in parts) if left else min(p[1] for p in parts)


def build_rows(text, json_geo=None, profile=None):
    """The proposed values: a list of rows

      {section, key, value, source, options: {source: value}, conflict}

    where source is 'cfg' (machine.cfg), 'json' (cnc_axis_a.json), 'profile'
    (the machine profile of Studio) or 'default'. The first value of
    `order` is the default: what the core really used, then the profile."""
    cfg, eff = legacy_values(text, json_geo)
    prof = profile if isinstance(profile, dict) else {}
    rot = find_rotary(text)
    ptable = prof.get('table') or {}
    pst = prof.get('stops') or {}
    pchuck = prof.get('chuck')
    pa = (prof.get('axes') or {}).get('a')
    rows = []

    def add(section, key, cands, order=('eff', 'profile', 'default')):
        # cands: {'eff': v, 'cfg': v, 'profile': v, 'default': v}
        opts = {}
        for src in ('cfg', 'json', 'profile'):
            v = cands.get(src)
            if v is not None:
                opts[src] = v
        value = source = None
        for src in order:
            v = cands.get(src)
            if v is not None:
                value, source = v, src
                break
        if value is None:
            return
        if source == 'eff':
            source = 'json' if 'json' in opts and opts['json'] == value \
                else 'cfg'
        distinct = set(str(v) for v in opts.values())
        rows.append({'section': section, 'key': key, 'value': value,
                     'source': source, 'options': opts,
                     'conflict': len(distinct) > 1})

    def both(key):
        # the value from the config and the one the core used
        c, e = cfg.get(key), eff.get(key)
        d = {'eff': e, 'cfg': c}
        if e is not None and c is not None and e != c:
            d['json'] = e
        elif e is not None and c is None:
            d['json'] = e
        return d

    have_chuck = bool(rot) or bool(pchuck)
    have_table = bool(rot) or bool(ptable) or bool(prof)
    if not (have_table or have_chuck):
        return rows
    # [table]
    d = both('table_x')
    d['profile'] = _num(ptable.get('x'))
    d['default'] = 2500.
    add('table', 'size_x', d)
    d = both('table_y')
    d['profile'] = _num(ptable.get('y'))
    d['default'] = 1250.
    add('table', 'size_y', d)
    d = both('table_z')
    d['profile'] = _num(ptable.get('grate'))
    d['default'] = 0.
    add('table', 'grate_z', d)
    add('table', 'plate_thickness',
        {'profile': _num(prof.get('plateThickness')), 'default': 3.})
    add('table', 'safe_z',
        {'profile': _num(prof.get('safeZ')), 'default': 5.})
    add('table', 'stop_height',
        {'profile': _num(pst.get('height')), 'default': 2.})
    add('table', 'stop_margin',
        {'profile': _num(pst.get('margin')), 'default': 20.})
    for ax in ('x', 'y'):
        car = ((prof.get('axes') or {}).get(ax) or {}).get('carries')
        if car == 'table':
            add('table', ax + '_moves', {'profile': 'table'})
    # [plate_stop N]
    for i, s in enumerate(pst.get('items') or []):
        n = str(i + 1)
        add('plate_stop ' + n, 'edge', {'profile': s.get('edge')
                                        if s.get('edge') in ('x0', 'y0')
                                        else 'y0'})
        add('plate_stop ' + n, 'position', {'profile': _num(s.get('pos'))})
    if not have_chuck:
        return rows
    # [chuck]
    side = None
    if pchuck:
        side = 'left' if pchuck.get('side') == 'x0' else 'right'
    es = eff.get('chuck_side')
    cs = cfg.get('chuck_side')
    d = {'profile': side}
    if es is not None:
        d['eff'] = 'left' if es > .5 else 'right'
        d['cfg'] = 'left' if (cs or 0) > .5 else 'right'
    d['default'] = 'right'
    add('chuck', 'side', d)
    pivot = (pa or {}).get('pivot') or {}
    d = both('axis_y')
    d['profile'] = _num(pivot.get('y'))
    d['default'] = 0.
    add('chuck', 'axis_y', d)
    ez = None
    if eff.get('axis_height') is not None:
        ez = eff['axis_height'] + (eff.get('table_z') or 0.)
    cz = None
    if cfg.get('axis_height') is not None:
        cz = cfg['axis_height'] + (cfg.get('table_z') or 0.)
    d = {'eff': ez, 'cfg': cz, 'profile': _num(pivot.get('z')),
         'default': 130.}
    if ez is not None and cz is not None and ez != cz:
        d['json'] = ez
    add('chuck', 'axis_z', d)
    je = _jaw_end(eff)
    jc = _jaw_end(cfg)
    d = {'eff': je, 'cfg': jc, 'default': 0.}
    if pchuck:
        d['profile'] = _num(pchuck.get('jawEnd'))
    if je is not None and jc is not None and je != jc:
        d['json'] = je
    add('chuck', 'jaw_end', d)
    d = both('max_radius')
    d['default'] = 60.
    add('chuck', 'max_radius', d)
    wmax = _num(ptable.get('x')) or eff.get('table_x') or 2500.
    add('chuck', 'work_min_x', {'default': 0.})
    add('chuck', 'work_max_x', {'default': wmax})
    ko = eff.get('keepout')
    add('chuck', 'collision_check',
        {'eff': 'True' if (ko or 0) > .5 else 'False',
         'default': 'False'})
    for key, old in (('clearance', 'clearance'), ('length', 'chuck_length'),
                     ('diameter', 'chuck_dia'), ('bore', 'chuck_bore'),
                     ('radius', 'chuck_radius'),
                     ('keepout_gap', 'keepout_gap'),
                     ('keepout_zgap', 'keepout_zgap'),
                     ('gantry', 'gantry'), ('parts', 'chuck_parts')):
        v = eff.get(old)
        if v is None or v == '':
            continue
        add('chuck', key, {'eff': v, 'cfg': cfg.get(old)})
    return rows


def fmt(v):
    if isinstance(v, float):
        return ('%.3f' % v).rstrip('0').rstrip('.')
    return str(v)


def render_sections(rows, choices=None):
    """The text of the new sections; choices: {'section.key': source}."""
    choices = choices or {}
    order = []
    secs = {}
    for r in rows:
        v = r['value']
        pick = choices.get(r['section'] + '.' + r['key'])
        if pick in r['options']:
            v = r['options'][pick]
        if r['section'] not in secs:
            secs[r['section']] = []
            order.append(r['section'])
        secs[r['section']].append((r['key'], v))
    first = {'table': 0, 'chuck': 2}
    order.sort(key=lambda s: (first.get(s.split()[0], 1), s))
    out = []
    for sec in order:
        out.append('[%s]' % (sec,))
        for k, v in secs[sec]:
            out.append('%s: %s' % (k, fmt(v)))
        out.append('')
    return '\n'.join(out)


def apply_to_text(text, rows, choices=None, note=''):
    """machine.cfg with the old keys of [cnc_axis a] commented out and the
    new sections added before the SAVE_CONFIG block."""
    lines = text.split('\n')
    rot = find_rotary(text)
    if rot:
        for name, a, b in split_sections(text):
            if name == rot[0]:
                for i in range(a + 1, b):
                    m = OPTION_RE.match(lines[i])
                    if m and m.group(1).strip().lower() in MOVED_KEYS:
                        lines[i] = ('# moved to [table] / [chuck] by Unimo'
                                    ' %s: %s' % (note, lines[i]))
    body = '\n'.join(lines)
    new = render_sections(rows, choices)
    head = ('# --- dimensions of the machine (moved here from the old '
            'places %s) ---' % (note,))
    block = '\n%s\n%s' % (head, new)
    k = body.find(MARK)
    if k < 0:
        k = body.find('#*#')
        if k > 0 and body[:k].count('\n') > 0:
            k = body.rfind('\n', 0, k) + 1
    if k >= 0:
        return body[:k].rstrip('\n') + '\n' + block + '\n' + body[k:]
    return body.rstrip('\n') + '\n' + block


# ---- files -----------------------------------------------------------------
import json
import os
import shutil
import time


def read_json(path):
    try:
        with open(path, 'r') as f:
            data = json.load(f)
        return data if isinstance(data, dict) else None
    except (IOError, OSError, ValueError):
        return None


def analyse(cfg_path, json_path, profile):
    """What the first start finds: {needed, migrated, rows, sources}."""
    with open(cfg_path, 'r') as f:
        text = f.read()
    geo = read_json(json_path)
    done = migrated(text)
    rows = [] if done else build_rows(text, geo, profile)
    cfg, eff = legacy_values(text, geo)
    return {'file': os.path.basename(cfg_path), 'migrated': done,
            'needed': bool(rows) and not done,
            'sources': {'cfg': bool(cfg), 'json': bool(geo),
                        'profile': bool(profile)},
            'rows': rows}


def migrate(cfg_path, json_path, profile, choices, backup_dir=None):
    """Writes the new sections into machine.cfg after a backup; the JSON
    file and the profile stay where they are (nothing reads them any
    more). -> {backup, sections}."""
    with open(cfg_path, 'r') as f:
        text = f.read()
    if migrated(text):
        raise ValueError('machine.cfg already has [table] or [chuck]')
    rows = build_rows(text, read_json(json_path), profile)
    if not rows:
        raise ValueError('nothing to move')
    stamp = time.strftime('%Y%m%d-%H%M%S')
    bdir = backup_dir or os.path.dirname(cfg_path)
    if not os.path.isdir(bdir):
        os.makedirs(bdir)
    backup = os.path.join(bdir, os.path.basename(cfg_path)
                          + '.bak-' + stamp)
    shutil.copy2(cfg_path, backup)
    new = apply_to_text(text, rows, choices, 'on ' + stamp)
    tmp = cfg_path + '.tmp'
    with open(tmp, 'w') as f:
        f.write(new)
    os.rename(tmp, cfg_path)
    return {'backup': backup, 'sections': sorted(set(
        r['section'] for r in rows))}
