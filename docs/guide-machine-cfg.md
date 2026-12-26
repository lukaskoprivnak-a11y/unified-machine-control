# Unimo – one `machine.cfg` (since version 0.8.5)

Unimo works like Klipper: **everything about the machine is in `machine.cfg`
and nowhere else.** Change a value, restart the core and it applies everywhere
(control, Preparation, the view, Operation). Before, the dimensions were in
three places (`machine.cfg`, the machine profile in the Studio database and
`cnc_axis_a.json`, which overrode the config), which caused the error "X is
below the limit 2851".

## Machine sections

```
[table]                  # the plate table; without it Studio has no plate layout
size_x: 2500             # work area, mm
size_y: 1250
grate_z: -3              # Z of the grate (Z 0 is the top of the plate)
plate_thickness: 3
safe_z: 5                # safe Z off the plate
stop_height: 2           # height of the stops over the plate
stop_margin: 20          # free margin at the stops
# x_moves: torch|table   # what moves with X / Y (default: the torch)
# y_moves: torch|table

[plate_stop 1]           # a stop on the edge Y0 or X0
edge: y0
position: 833            # mm along the edge

[chuck]                  # the rotary axis A with a chuck; without this section
side: left               # Studio shows and reports nothing about profiles
axis_y: 650              # the bar axis: Y and Z (Z 0 = top of the plate)
axis_z: 127
jaw_end: -112            # X where the jaws end
max_radius: 85           # the largest bar radius
work_min_x: 0            # the work window of a bar in X (Preparation, view, control)
work_max_x: 2540
collision_check: False   # True: the gantry keeps keepout_gap from the chuck
```

Optional `[chuck]` keys: `clearance`, `length`, `diameter`, `bore`, `radius`,
`keepout_gap`, `keepout_zgap`, `gantry`, `parts` (heights of the gantry and
chuck parts for `collision_check`). Axes, ranges, speeds, homing, probe and mesh
use the usual Klipper sections. `[cnc_axis a]` keeps only `kind`, `role`,
`follower`, speeds and the like, **not** the dimensions of the machine.

## Home
The Home button sends only `G28`. The order and the moves are set by
`[homing_override]`:

```
[homing_override]
axes: xyz
gcode:
  G28 Z
  G28 X Y
```

The chuck collision check is off by default and **homing is never blocked**,
even when it is on. The user is responsible for their config. Axis ranges apply
as in Klipper. E-STOP, STOP, PAUSE and the torch going off on a stop stay fixed
in the system.

## The measured bar axis
A touch `CNC_AXIS_TOUCH MODE=axis` applies **at once** (until the restart). Save
it with the button in Settings -> Machine ("Save to machine.cfg") or with
`CNC_AXIS_SAVE AXIS=a`, which writes `axis_y` and `axis_z` into `[chuck]` like
`SAVE_CONFIG` (the core restarts). **It is never saved during a job.**
`CNC_AXIS_GEOMETRY` changes a value only until the restart.

## What stays outside `machine.cfg`
Materials, nozzles, jobs, offers, remnants, history, users, the plate zero (G54
and others), the plate map, the resume point and the 3D model. That is not a
description of the machine.

## Config errors
The core names the section, the key, the line and what is wrong, in Slovak and
English, and for a typo also "Did you mean: ...".

## Moving from older versions
On the first start Studio finds the old dimensions (in `[cnc_axis a]`, in
`cnc_axis_a.json` and in the machine profile in the database) and shows the
administrator a table of differences in **Settings -> Machine**. Where the places
differ the administrator picks the source (by default what the core really used).
After confirmation a backup is made (`unimo_cfg_backups/machine.cfg.bak-...`),
the new sections are written into `machine.cfg`, the old keys of `[cnc_axis a]`
are only commented out (comments and hand made changes stay) and the core
restarts. The old files are not deleted, only no longer read. Until then the core
runs, but without a `[chuck]` section Studio shows nothing about profiles.

## Rights
An operator must not change `machine.cfg`, run updates or the wizard. The server
checks it (not only the hidden button); `CNC_AXIS_SAVE` and `CNC_AXIS_GEOMETRY`
are administrator only.
