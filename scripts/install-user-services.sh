#!/bin/bash
# Install and enable the user services of the development VM: the "board"
# stack of Studio (port 8084) and linger, so everything starts at boot
# without a login. Usage: scripts/install-user-services.sh [instance...]
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
set -eu
SRC=$(cd "$(dirname "$0")/.." && pwd)
UNITS=$HOME/.config/systemd/user
mkdir -p "$UNITS" "$HOME/.config/unimo"
cp "$SRC/scripts/systemd/unimo-stack@.service" "$UNITS/"
if [ ! -e "$HOME/.config/unimo/board.env" ]; then
    echo "FLUIDNC_HOST=192.168.1.169" > "$HOME/.config/unimo/board.env"
    echo "Wrote ~/.config/unimo/board.env (check the address of the board)"
fi
loginctl enable-linger "$USER"
systemctl --user daemon-reload
cp "$SRC/scripts/systemd/unimo-bootcheck.service" "$UNITS/"
systemctl --user daemon-reload
systemctl --user enable unimo-bootcheck.service
for i in "${@:-board}"; do
    systemctl --user enable "unimo-stack@$i.service"
done
echo "Enabled. Start now: systemctl --user start unimo-stack@board"
