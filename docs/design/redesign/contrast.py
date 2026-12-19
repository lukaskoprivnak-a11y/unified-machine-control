# -*- coding: utf-8 -*-
# Verify WCAG 2.x contrast of the Unimo Studio palette (design phase tool).
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
import json, sys
def lum(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    c = [x/12.92 if x <= 0.03928 else ((x+0.055)/1.055)**2.4 for x in c]
    return 0.2126*c[0] + 0.7152*c[1] + 0.0722*c[2]
def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la+0.05)/(lb+0.05)
P = {
 'dark': dict(bg='#0A0A0B', panel='#151517', raised='#202024', field='#0F0F11',
   text='#F4F4F5', muted='#A9A9B2', ctrl='#8A8A94', accent='#D32F2F',
   accent_ink='#FFFFFF', accent_text='#FF7468', ok='#4ADE80',
   ok_ink='#06140E', warn='#FBBF24', err='#FF8077', estop='#E10600',
   estop_ink='#FFFFFF', estop_frame='#FFD400', btn='#2C2C32',
   btn_ink='#F4F4F5'),
 'light': dict(bg='#F1F1F3', panel='#FFFFFF', raised='#E8E8EB', field='#FFFFFF',
   text='#121214', muted='#53535B', ctrl='#74747E', accent='#C62828',
   accent_ink='#FFFFFF', accent_text='#B71C1C', ok='#17702F',
   ok_ink='#FFFFFF', warn='#7A5200', err='#B3261E', estop='#D50000',
   estop_ink='#FFFFFF', estop_frame='#121214', btn='#DCDCE0',
   btn_ink='#121214'),
}
# (foreground, background, minimum, description)
CHECKS = [
 ('text','bg',4.5,'Body text on page'),
 ('text','panel',4.5,'Body text on panel'),
 ('muted','panel',4.5,'Secondary text on panel'),
 ('muted','bg',4.5,'Secondary text on page'),
 ('accent_ink','accent',4.5,'Primary button label (Continue)'),
 ('accent_text','panel',4.5,'Red accent text/links on panel'),
 ('accent','panel',3.0,'Red accent as UI part (active card border) on panel'),
 ('btn_ink','btn',4.5,'Secondary button label'),
 ('ctrl','panel',3.0,'Input / control boundary on panel'),
 ('ok','panel',4.5,'OK status text on panel'),
 ('warn','panel',4.5,'Warning text on panel'),
 ('err','panel',4.5,'Error text on panel'),
 ('estop_ink','estop',4.5,'E-STOP label on its red'),
 ('estop_frame','bg',3.0,'E-STOP frame on page'),
 ('estop','bg',3.0,'E-STOP red on page'),
]
out = {}; bad = 0
for th, pal in P.items():
    out[th] = []
    for f, b, mn, d in CHECKS:
        r = ratio(pal[f], pal[b]); ok = r >= mn; bad += not ok
        out[th].append(dict(fg=f, bg=b, fg_hex=pal[f], bg_hex=pal[b],
                            ratio=round(r, 2), min=mn, ok=ok, desc=d))
        print(f"{th:5} {d:55} {pal[f]} on {pal[b]} {r:5.2f} (>= {mn}) "
              f"{'OK' if ok else 'FAIL'}")
json.dump(dict(palette=P, checks=out), open('palette-checks.json', 'w'),
          indent=1)
sys.exit(1 if bad else 0)
