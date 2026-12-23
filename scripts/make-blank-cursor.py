#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Make an invisible mouse cursor theme (for the kiosk compositor)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# The kiosk compositor (cage) draws its default pointer in the middle of
# the screen as long as a mouse is plugged in, also when only touch is
# used. cage (wlroots) always loads the theme named "default", so the
# theme made here is called "default" and sits in its own folder that
# only cage gets in XCURSOR_PATH. The browser gets it too when there is a
# touch screen, else it draws its own pointer when the mouse moves.
# Usage: make-blank-cursor.py <folder>/default
import os
import struct
import sys

SIZES = (16, 24, 32, 48, 64)
NAMES = ('left_ptr', 'default', 'arrow', 'top_left_arrow', 'pointer',
         'hand2', 'text', 'xterm', 'crosshair', 'watch', 'wait')


def xcursor_file():
    # Header (magic, header size, version, ntoc), one toc entry per size,
    # then one 1x1 fully transparent ARGB image chunk per size
    ntoc = len(SIZES)
    head = struct.pack('<4sIII', b'Xcur', 16, 0x10000, ntoc)
    pos = 16 + 12 * ntoc
    toc = b''
    chunks = b''
    for size in SIZES:
        toc += struct.pack('<III', 0xfffd0002, size, pos + len(chunks))
        chunks += struct.pack('<IIIIIIIII', 36, 0xfffd0002, size, 1,
                              1, 1, 0, 0, 50) + struct.pack('<I', 0)
    return head + toc + chunks


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    root = sys.argv[1]
    cdir = os.path.join(root, 'cursors')
    os.makedirs(cdir, exist_ok=True)
    first = os.path.join(cdir, NAMES[0])
    with open(first, 'wb') as f:
        f.write(xcursor_file())
    for name in NAMES[1:]:
        link = os.path.join(cdir, name)
        if os.path.lexists(link):
            os.remove(link)
        os.symlink(NAMES[0], link)
    with open(os.path.join(root, 'index.theme'), 'w') as f:
        f.write('[Icon Theme]\nName=%s\nComment=Invisible pointer\n'
                % os.path.basename(root.rstrip('/')))
    return 0


if __name__ == '__main__':
    sys.exit(main())
