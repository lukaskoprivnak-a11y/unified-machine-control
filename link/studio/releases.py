# -*- coding: utf-8 -*-
# Version order and release selection of the interface update
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import re
from typing import Any, Dict, Iterable, List, Optional, Tuple

_VER = re.compile(r'^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.]+))?$')


# "git describe" of an installed release: v0.5.0, v0.5.0-0-g1a2b3c4,
# v0.6.0-rc.1-3-g1a2b3c4-dirty
_AFTER_TAG = re.compile(r'(?:-\d+-g[0-9a-f]+)?(?:-dirty)?$')


def release_tag(text: str) -> str:
    """The release a version text belongs to, '' when it names none."""
    tag = _AFTER_TAG.sub('', str(text or '').strip(), count=1)
    return tag if parse_version(tag) else ''


def versions_differ(*texts: str) -> bool:
    """Do the parts come from different releases? A part that names no
    release (a development checkout, the FluidNC bridge) does not count."""
    return len({t.lstrip('v') for t in map(release_tag, texts) if t}) > 1


def rollback_version(candidates: Iterable[str], current: str) -> str:
    """Version offered for the way back: the first stable release older
    than the current one. Test versions (-rc) are never offered."""
    for tag in candidates:
        c = compare_versions(tag, release_tag(current))
        if c is not None and c < 0 and not is_candidate(tag):
            return tag
    return ''


def parse_version(text: str) -> Optional[Tuple[Any, ...]]:
    m = _VER.match(str(text or ''))
    if not m:
        return None
    pre = m.group(4)
    ids: Tuple[Any, ...] = ()
    if pre:
        ids = tuple((0, int(p)) if p.isdigit() else (1, p)
                    for p in pre.split('.'))
    return (int(m.group(1)), int(m.group(2)), int(m.group(3)), pre, ids)


def compare_versions(a: str, b: str) -> Optional[int]:
    """>0 when a is newer. A release candidate is older than its release.
    None when either one is not a release version."""
    x, y = parse_version(a), parse_version(b)
    if x is None or y is None:
        return None
    if x[:3] != y[:3]:
        return 1 if x[:3] > y[:3] else -1
    if not x[3] and not y[3]:
        return 0
    if not x[3]:
        return 1
    if not y[3]:
        return -1
    if x[4] == y[4]:
        return 0
    return 1 if x[4] > y[4] else -1


def is_candidate(tag: str) -> bool:
    v = parse_version(tag)
    return bool(v and v[3])


def select_releases(releases: List[Dict[str, Any]], current: str,
                    testing: bool) -> List[Dict[str, Any]]:
    """Releases newer than the current version, newest first. Candidates
    (-rc) only when testing versions are switched on."""
    out = []
    for r in releases:
        tag = r.get('tag_name', '')
        if parse_version(tag) is None or r.get('draft'):
            continue
        if (is_candidate(tag) or r.get('prerelease')) and not testing:
            continue
        c = compare_versions(tag, current)
        if c is not None and c <= 0:
            continue
        out.append({'tag': tag, 'name': r.get('name') or tag,
                    'notes': r.get('body') or '',
                    'prerelease': bool(r.get('prerelease')),
                    'date': r.get('published_at') or ''})
    out.sort(key=lambda r: parse_version(r['tag'])[:3]
             + (0 if is_candidate(r['tag']) else 1,)
             + (parse_version(r['tag'])[4],), reverse=True)
    return out
