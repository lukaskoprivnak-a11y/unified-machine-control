#!/usr/bin/env python3
# Takes the old "Studio only" entry of the update manager out of
# moonraker.conf
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# scripts/drop-studio-updater.py <moonraker.conf> <name of the entry>
# Installations up to v0.5.0 had [update_manager unimo-studio] (type web):
# it replaced the files of Studio but not the core and the API server.
# Everything else in the file stays as it is; the original is kept once
# next to it as moonraker.conf.bak-updater.
import os
import re
import shutil
import sys

COMMENT = '# Updates of the web interface (written by scripts/install-unimo.sh)'


def drop_entry(text, name):
    """The text without the section [update_manager <name>]."""
    head = re.compile(r'^\[\s*update_manager\s+%s\s*\]' % re.escape(name))
    out = []
    skip = False
    for line in text.splitlines(True):
        if line.startswith('['):
            skip = bool(head.match(line))
        elif skip and line.startswith('#'):
            skip = False           # a comment belongs to what follows
        if not skip:
            out.append(line)
    new = ''.join(out)
    if new != text:
        new = new.replace(COMMENT + '\n', '')
    return new


def main(path, name):
    path = os.path.realpath(path)
    with open(path, encoding='utf-8') as f:
        text = f.read()
    new = drop_entry(text, name)
    if new == text:
        return
    if not os.path.exists(path + '.bak-updater'):
        shutil.copy2(path, path + '.bak-updater')
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        f.write(new)
    shutil.copymode(path, tmp)
    os.replace(tmp, path)
    print('  old Studio-only updates removed from moonraker.conf')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('usage: drop-studio-updater.py <moonraker.conf> <entry>')
    main(sys.argv[1], sys.argv[2])
