#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Write a minimal EDID with one standard (VESA DMT) timing
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# For monitors behind a HDMI to VGA adapter without EDID: the kernel
# (drm.edid_firmware=HDMI-A-1:edid/<file>) then drives exactly this
# timing, which a VGA monitor locks on without a shifted or cropped
# picture (a mode computed with CVT/GTF can differ slightly).
#   make-edid.py 1280x1024 out.bin
import struct
import sys

# name: (pixel clock kHz, hactive, hfront, hsync, hback,
#        vactive, vfront, vsync, vback, hsync +, vsync +)
MODES = {
    '800x600': (40000, 800, 40, 128, 88, 600, 1, 4, 23, 1, 1),
    '1024x768': (65000, 1024, 24, 136, 160, 768, 3, 6, 29, 0, 0),
    '1280x720': (74250, 1280, 110, 40, 220, 720, 5, 5, 20, 1, 1),
    '1280x1024': (108000, 1280, 48, 112, 248, 1024, 1, 3, 38, 1, 1),
    '1600x1200': (162000, 1600, 64, 192, 304, 1200, 1, 3, 46, 1, 1),
    '1920x1080': (148500, 1920, 88, 44, 148, 1080, 4, 5, 36, 1, 1),
}


def descriptor_text(tag, text):
    data = text.encode('ascii')[:13]
    data += b'\n' + b' ' * (12 - len(data))
    return b'\x00\x00\x00' + bytes([tag, 0]) + data[:13]


def build(name, size_mm=(340, 270)):
    (clk, ha, hf, hs, hb, va, vf, vs, vb, hp, vp) = MODES[name]
    hblank = hf + hs + hb
    vblank = vf + vs + vb
    e = bytearray(128)
    e[0:8] = b'\x00\xff\xff\xff\xff\xff\xff\x00'
    # manufacturer "UNM" (5 bit letters), product code, no serial
    e[8:10] = struct.pack('>H', ((21 << 10) | (14 << 5) | 13))
    e[10:12] = struct.pack('<H', 1)
    e[16] = 1                       # week
    e[17] = 2026 - 1990
    e[18], e[19] = 1, 3             # EDID 1.3
    e[20] = 0x80                    # digital input
    e[21], e[22] = size_mm[0] // 10, size_mm[1] // 10
    e[23] = 0x78                    # gamma 2.2
    e[24] = 0x0A                    # RGB, preferred timing in the 1st DTD
    e[25:35] = bytes.fromhex('EE91A3544C99260F5054')   # sRGB
    for i in range(8):              # standard timings: unused
        e[38 + 2 * i:40 + 2 * i] = b'\x01\x01'
    d = bytearray(18)
    d[0:2] = struct.pack('<H', clk // 10)
    d[2] = ha & 255
    d[3] = hblank & 255
    d[4] = ((ha >> 8) << 4) | (hblank >> 8)
    d[5] = va & 255
    d[6] = vblank & 255
    d[7] = ((va >> 8) << 4) | (vblank >> 8)
    d[8] = hf & 255
    d[9] = hs & 255
    d[10] = ((vf & 15) << 4) | (vs & 15)
    d[11] = ((hf >> 8) << 6) | ((hs >> 8) << 4) | ((vf >> 4) << 2) \
        | (vs >> 4)
    d[12] = size_mm[0] & 255
    d[13] = size_mm[1] & 255
    d[14] = ((size_mm[0] >> 8) << 4) | (size_mm[1] >> 8)
    d[17] = 0x18 | (vp << 2) | (hp << 1)
    e[54:72] = d
    e[72:90] = descriptor_text(0xFC, 'Unimo ' + name)
    rng = bytearray(18)
    rng[3] = 0xFD
    rng[5:10] = bytes([50, 75, 30, 85, min(255, clk // 10000 + 2)])
    rng[10] = 0
    rng[11:18] = b'\n      '
    e[90:108] = rng
    e[108:126] = b'\x00\x00\x00\x10' + b'\x00' * 14
    e[126] = 0
    e[127] = (-sum(e[:127])) & 255
    return bytes(e)


def main():
    if len(sys.argv) != 3 or sys.argv[1] not in MODES:
        print('usage: make-edid.py {%s} out.bin' % '|'.join(MODES))
        return 2
    with open(sys.argv[2], 'wb') as f:
        f.write(build(sys.argv[1]))
    return 0


if __name__ == '__main__':
    sys.exit(main())
