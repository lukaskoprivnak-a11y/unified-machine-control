# -*- coding: utf-8 -*-
# Identity of the board firmware: did the MCU code change?
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# The board needs a new firmware only when the code that runs on it
# changes (src/ and lib/), not with every release. The identity of the
# firmware source is the git tree hash of src/ and lib/ of the checkout.
# When the interface writes a firmware to a board it records that hash
# (<data>/unimo_firmware.json); the update view compares it with the hash
# of the installed version and warns only on a difference.
import hashlib
import json
import os
import subprocess
import time
from typing import Any, Dict


def src_hash(repo: str) -> str:
    """Hash of src/ and lib/ in the checked-out commit ('' if unknown)."""
    parts = []
    for d in ('src', 'lib'):
        try:
            out = subprocess.run(['git', '-C', repo, 'rev-parse',
                                  'HEAD:' + d], capture_output=True,
                                 text=True, timeout=10)
        except (OSError, subprocess.SubprocessError):
            return ''
        if out.returncode != 0:
            return ''
        parts.append(out.stdout.strip())
    return hashlib.sha1(':'.join(parts).encode()).hexdigest()[:16]


def read_record(path: str) -> Dict[str, Any]:
    try:
        with open(path, encoding='utf-8') as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def write_record(path: str, repo: str, version: str = '') -> None:
    h = src_hash(repo)
    if not path or not h:
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump({'src_hash': h, 'version': version,
                   'time': int(time.time())}, f)
    os.replace(tmp, path)


def firmware_state(repo: str, record_path: str) -> Dict[str, Any]:
    """needs: True (code changed since the last write), False (same code),
    None (no record: cannot tell, no warning)."""
    cur = src_hash(repo)
    rec = read_record(record_path)
    flashed = rec.get('src_hash', '')
    needs = None
    if cur and flashed:
        needs = cur != flashed
    return {'src_hash': cur, 'flashed_hash': flashed,
            'flashed_version': rec.get('version', ''), 'needs': needs}
