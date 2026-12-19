#!/bin/bash
# Build a newer stm32flash (knows the STM32H72x/H73x, id 0x483)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# The Debian package (0.7) answers "Unknown/unsupported device (Device ID:
# 0x483)" for the STM32H723 of the BTT Manta M8P v2. The upstream git
# (GPL-2.0-or-later, https://sourceforge.net/projects/stm32flash/) has the
# chip in its device table. The commit is pinned, the build is made in a
# temporary folder and only the binary is installed:
#   scripts/install-stm32flash.sh           -> /usr/local/bin (sudo)
#   scripts/install-stm32flash.sh --user    -> ~/.local/bin
#   scripts/install-stm32flash.sh --remove  -> deletes what it installed
# It does not touch any board.
set -e
COMMIT=16547fd08e13555a87c1d5c7160e690de0c577e9
URL=https://git.code.sf.net/p/stm32flash/code
MODE=system
case "$1" in
    --user) MODE=user ;;
    --remove) MODE=remove ;;
    "") ;;
    *) echo "Usage: $0 [--user|--remove]"; exit 2 ;;
esac
SUDO=${SUDO-sudo}
[ "$(id -u)" = 0 ] && SUDO=""
SYS=/usr/local/bin/stm32flash
USR="$HOME/.local/bin/stm32flash"

if [ "$MODE" = remove ]; then
    [ -e "$USR" ] && rm -f "$USR" && echo "Removed $USR"
    [ -e "$SYS" ] && $SUDO rm -f "$SYS" && echo "Removed $SYS"
    exit 0
fi

for t in git make cc; do
    command -v "$t" >/dev/null || {
        echo "Missing tool: $t (sudo apt install git build-essential)"
        exit 1; }
done
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
git clone -q "$URL" "$WORK/src"
git -C "$WORK/src" checkout -q "$COMMIT"
make -s -C "$WORK/src" -j2 stm32flash >/dev/null
grep -q 0x483 "$WORK/src/dev_table.c" || {
    echo "This stm32flash build does not know the STM32H72x"; exit 1; }
if [ "$MODE" = user ]; then
    mkdir -p "$HOME/.local/bin"
    install -m 755 "$WORK/src/stm32flash" "$USR"
    echo "Installed $USR"
else
    $SUDO install -m 755 "$WORK/src/stm32flash" "$SYS"
    echo "Installed $SYS"
fi
echo "Check: stm32flash -h | head -1   (no board needed)"
