#!/bin/bash
# Install the API server components of this repository (link/components)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Links every link/components/*.py into the components folder of the API
# server checkout (Moonraker) and adds its section to moonraker.conf when
# missing. Restart the API server afterwards.
#   scripts/install-link-components.sh [moonraker dir] [moonraker.conf]
set -e
SRC="$(cd "$(dirname "$0")/.." && pwd)"
API_DIR="${1:-$HOME/moonraker}"
CONF="${2:-$HOME/printer_data/config/moonraker.conf}"
DEST="$API_DIR/moonraker/components"
[ -d "$DEST" ] || { echo "No API server components in $DEST"; exit 1; }
for f in "$SRC"/link/components/*.py; do
    name=$(basename "$f" .py)
    ln -sfn "$f" "$DEST/$name.py"
    echo "  linked $name"
    if [ -f "$CONF" ] && ! grep -q "^\[$name\]" "$CONF"; then
        printf '\n[%s]\n' "$name" >> "$CONF"
        echo "  [$name] added to $CONF"
    fi
done
# Keep the links out of the update check of the API server checkout
EXCL="$API_DIR/.git/info/exclude"
if [ -d "$API_DIR/.git" ]; then
    for f in "$SRC"/link/components/*.py; do
        line="moonraker/components/$(basename "$f")"
        grep -qx "$line" "$EXCL" 2>/dev/null || echo "$line" >> "$EXCL"
    done
fi
