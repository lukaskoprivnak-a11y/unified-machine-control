#!/bin/bash
# Put the dimensions of the profile table (and two auxiliary axes for
# testing) into the simulated machine of the VM (machine.cfg of the
# simulation, default ~/unimo-vm-data/config/machine.cfg). Only the block
# between the markers is replaced, a backup is kept next to the file.
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# usage: scripts/sim-profile-machine.sh [machine.cfg] [--no-aux] [--force]
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
cfg="${1:-$HOME/unimo-vm-data/config/machine.cfg}"
aux=1; [ "${2:-}" = "--no-aux" ] && aux=0
B='# --- unimo profile machine (simulation) begin ---'
E='# --- unimo profile machine (simulation) end ---'
# From v0.8.5 machine.cfg is ONE file that the user edits (the dimensions are
# its [table], [plate_stop N] and [chuck] sections): nothing is generated
# into it any more. Use --force only for a fresh simulated machine.cfg.
if grep -q '^\[chuck\]' "$cfg" && [ "${3:-}" != "--force" ] \
   && [ "${2:-}" != "--force" ]; then
    echo "$cfg has its own [chuck] section: left as it is (one machine.cfg)"
    exit 0
fi
cp -a "$cfg" "$cfg.bak-$(date +%Y%m%d-%H%M%S)"
tmp="$(mktemp)"
# the earlier block of this script and the one of the wizard go away
awk -v b="$B" -v e="$E" -v wb='# --- unimo wizard (simulation) begin ---' \
    -v we='# --- unimo wizard (simulation) end ---' '
  $0==b || $0==wb {skip=1}
  !skip {print}
  $0==e || $0==we {skip=0}' "$cfg" > "$tmp"
{
  cat "$tmp"
  echo
  echo "$B"
  grep -v '^\[include' "$here/config/profile-table-sim-overrides.cfg"
  if [ "$aux" = 1 ]; then cat <<'AUX'

# Two auxiliary axes of the simulation, to try the manual control
[manual_stepper posuv_tyce]
step_pin: gpiochip1/gpio6
dir_pin: gpiochip1/gpio7
enable_pin: !gpiochip1/gpio8
microsteps: 8
rotation_distance: 5
full_steps_per_rotation: 200

[cnc_axis posuv_tyce]
kind: linear
role: aux
label: Posuv tyče
position_min: 0
position_max: 1000
max_speed: 20
accel: 200
backlash: 0

[manual_stepper stol]
step_pin: gpiochip1/gpio9
dir_pin: gpiochip1/gpio10
enable_pin: !gpiochip1/gpio11
microsteps: 8
rotation_distance: 5
full_steps_per_rotation: 200

[cnc_axis stol]
kind: linear
role: aux
label: Stôl
position_min: 0
position_max: 500
max_speed: 20
accel: 200
backlash: 0
AUX
  fi
  echo "$E"
} > "$cfg"
rm -f "$tmp"
echo "updated $cfg"
