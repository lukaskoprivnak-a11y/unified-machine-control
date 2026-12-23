#!/usr/bin/env python3
# Makes the small test STEP files of test/studio/step/ (invented parts)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Needs cadquery (pip install cadquery in a virtualenv); the files are
# committed, so the tests do not need it. Usage: make_step_fixtures.py OUTDIR
import math
import sys
import cadquery as cq

OUT = sys.argv[1] if len(sys.argv) > 1 else 'test/studio/step'
V = cq.Vector


def place(shape, rx, ry, rz, tx, ty, tz):
    # any position in space: the recognition must not rely on the axes
    s = shape.rotate(V(0, 0, 0), V(1, 0, 0), rx)
    s = s.rotate(V(0, 0, 0), V(0, 1, 0), ry)
    s = s.rotate(V(0, 0, 0), V(0, 0, 1), rz)
    return s.translate(V(tx, ty, tz))


def save(name, wp, **kw):
    shape = wp.val() if hasattr(wp, 'val') else wp
    if kw:
        shape = place(shape, **kw)
    cq.exporters.export(cq.Workplane().add(shape), '%s/%s.step' % (OUT, name))


# --- accepted ---------------------------------------------------------
# 1: plate 200 x 120 x 3, two holes D10, one rounded corner R10
p = (cq.Workplane('XY').rect(200, 120, centered=False).extrude(3)
     .edges('|Z and >X and >Y').fillet(10)
     .faces('>Z').workplane(centerOption='CenterOfBoundBox')
     .pushPoints([(-60, 0), (60, 0)]).hole(10))
save('01-plech', p)

# 2: L shaped plate 150 x 100 x 5, hole D12, slot 30 x 8
pts = [(0, 0), (150, 0), (150, 50), (70, 50), (70, 100), (0, 100)]
p = (cq.Workplane('XY').polyline(pts).close().extrude(5)
     .faces('>Z').workplane(origin=(0, 0, 5))
     .pushPoints([(30, 30)]).hole(12)
     .faces('>Z').workplane(origin=(0, 0, 5)).center(110, 20)
     .slot2D(30, 8).cutThruAll())
save('02-plech-L', p, rx=35, ry=20, rz=70, tx=100, ty=-40, tz=15)

# 3: straight tube D40 x 2, length 500
t = (cq.Workplane('YZ').circle(20).circle(18).extrude(500))
save('03-rura', t, rx=0, ry=0, rz=0, tx=0, ty=0, tz=0)


def halfspace(side, angle, x):
    # solid half space whose boundary plane passes through (x, 0, 0) with its
    # normal turned by `angle` degrees about Z; side -1 removes the low x side
    box = cq.Workplane('XY').box(400, 800, 800).translate(V(side * 200, 0, 0))
    box = box.rotate(V(0, 0, 0), V(0, 0, 1), angle)
    return box.translate(V(x, 0, 0))


def tube(L, D, wall, cut_deg=45, hole=None):
    # axis X from 0 to L, the low end cut by cut_deg (plane through the axis
    # at x = D / 2), optional radial hole along Z through both walls
    t = cq.Workplane('YZ').circle(D / 2.0).circle(D / 2.0 - wall).extrude(L)
    if cut_deg:
        t = t.cut(halfspace(-1, cut_deg, D / 2.0))
    if hole:
        d, x = hole
        c = cq.Workplane('XY').circle(d / 2.0).extrude(D * 2).translate(
            V(x, 0, -D))
        t = t.cut(c)
    return t


# 4: tube D40 x 2, 500 / 460 with a 45 deg end, hole D12 at 250
t = tube(500, 40, 2, 45, (12, 250))
save('04-rura-sikma', t, rx=25, ry=-40, rz=15, tx=300, ty=200, tz=-50)

# 5: rectangular tube 40 x 30 x 2, outer R3, length 400, hole D8 through
r = (cq.Workplane('YZ').rect(40, 30).extrude(400)
     .edges('|X').fillet(3))
inner = (cq.Workplane('YZ').rect(36, 26).extrude(400).edges('|X').fillet(1))
r = r.cut(inner)
r = r.cut(cq.Workplane('XY').circle(4).extrude(100).translate(V(150, 0, -50)))
save('05-jokel', r, rx=10, ry=5, rz=30, tx=10, ty=20, tz=30)

# 6: square tube 50 x 50 x 3 with sharp corners, 600 / 540, both ends cut
r = cq.Workplane('YZ').rect(50, 50).rect(44, 44).extrude(600)
r = r.cut(halfspace(-1, 30, 30)).cut(halfspace(1, 30, 570))
save('06-jokel-sikmy', r)

# --- refused -------------------------------------------------------------
a = cq.Workplane('XY').rect(100, 60, centered=False).extrude(3)
b = cq.Workplane('XY').rect(80, 40, centered=False).extrude(2).translate(
    V(150, 0, 0))
save('07-zostava', cq.Workplane().add(cq.Compound.makeCompound(
    [a.val(), b.val()])))
save('08-uholnik', cq.Workplane('YZ').polyline(
    [(0, 0), (40, 0), (40, 4), (4, 4), (4, 40), (0, 40)]).close()
    .extrude(300))
save('09-plna-tyc', cq.Workplane('YZ').circle(15).extrude(300))
save('10-ohnuty-plech', cq.Workplane('XZ').polyline(
    [(0, 0), (50, 0), (50, 40), (46, 40), (46, 4), (0, 4)]).close()
    .extrude(100))
save('11-sustruzeny', cq.Workplane('YZ').circle(10).extrude(80).faces('>X')
     .workplane().circle(15).extrude(60))

# 12: tube D40 x 2, length 500 with an end cut by only 0.2 deg (noise, not a
# slanted end: the recognition must show one length)
t = tube(500, 40, 2, 0.2)
save('12-rura-skoro-rovna', t, rx=12, ry=7, rz=33, tx=5, ty=5, tz=5)
