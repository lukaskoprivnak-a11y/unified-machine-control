#!/bin/bash
# Free the Raspberry Pi UART (/dev/ttyAMA0) for a board connected to GPIO14/15
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# The Pi 4 gives the full UART (PL011) to the Bluetooth chip and the serial
# console. For a board on the 40-pin header (e.g. Manta M8P v2 without CM4,
# TFT header PA10/PA9) this script
#   - adds "enable_uart=1" and "dtoverlay=disable-bt" to config.txt,
#   - removes the serial console (console=serial0/ttyAMA0,...) from
#     cmdline.txt,
#   - disables the serial getty and the Bluetooth UART service.
# Both files are copied first (*.bak-<name>-uart, kept from the first run).
# A reboot is needed afterwards; then /dev/ttyAMA0 is the PL011 UART.
#   scripts/enable-pi-uart.sh [--dry-run] [--undo]
# Undo restores the two files and the services. Nothing here touches a board.
set -eu
NAME=unimo
DRY=n; UNDO=n
BOOT="${BOOT_DIR:-}"
SYSTEMCTL="${SYSTEMCTL:-sudo systemctl}"
SUDO="${SUDO:-sudo}"
while [ $# -gt 0 ]; do
    case "$1" in
        --dry-run) DRY=y;;
        --undo) UNDO=y;;
        -h|--help) sed -n 2,19p "$0"; exit 0;;
        *) echo "Unknown option: $1"; exit 2;;
    esac
    shift
done
if [ -z "${BOOT}" ]; then
    for d in /boot/firmware /boot; do
        [ -f "$d/config.txt" ] && [ -f "$d/cmdline.txt" ] && BOOT="$d" && break
    done
fi
[ -n "${BOOT}" ] && [ -f "${BOOT}/config.txt" ] && [ -f "${BOOT}/cmdline.txt" ] \
    || { echo "config.txt / cmdline.txt not found (Raspberry Pi OS only)"; exit 1; }
CFG="${BOOT}/config.txt"; CMD="${BOOT}/cmdline.txt"
BAKC="${CFG}.bak-${NAME}-uart"; BAKM="${CMD}.bak-${NAME}-uart"
SERVICES="serial-getty@ttyAMA0.service serial-getty@serial0.service hciuart.service"
run() { if [ "${DRY}" = y ]; then printf '  [dry-run] %s\n' "$*"; else "$@"; fi; }

if [ "${UNDO}" = y ]; then
    [ -f "${BAKC}" ] && [ -f "${BAKM}" ] || { echo "No backups to restore"; exit 1; }
    run ${SUDO} cp "${BAKC}" "${CFG}"
    run ${SUDO} cp "${BAKM}" "${CMD}"
    for s in ${SERVICES}; do
        run ${SYSTEMCTL} unmask "$s" || true
    done
    echo "Restored ${CFG} and ${CMD}. Reboot: sudo reboot"
    exit 0
fi

[ -f "${BAKC}" ] || run ${SUDO} cp "${CFG}" "${BAKC}"
[ -f "${BAKM}" ] || run ${SUDO} cp "${CMD}" "${BAKM}"

# config.txt: add the two lines once (at the end, applies to all models)
add_line() {
    grep -qx "$1" "${CFG}" && return 0
    if [ "${DRY}" = y ]; then printf '  [dry-run] add "%s" to %s\n' "$1" "${CFG}"
    else printf '%s\n' "$1" | ${SUDO} tee -a "${CFG}" > /dev/null; fi
}
# an explicit enable_uart=0 would fight with the new line: drop it
if grep -qx 'enable_uart=0' "${CFG}"; then
    if [ "${DRY}" = y ]; then printf '  [dry-run] remove enable_uart=0\n'
    else ${SUDO} sed -i '/^enable_uart=0$/d' "${CFG}"; fi
fi
add_line "enable_uart=1"
add_line "dtoverlay=disable-bt"

# cmdline.txt: one line, drop the serial console words
if grep -Eq 'console=(serial0|ttyAMA0),[0-9]+' "${CMD}"; then
    NEW=$(sed -E 's/(^| )console=(serial0|ttyAMA0),[0-9]+//g; s/^ +//' "${CMD}")
    if [ "${DRY}" = y ]; then printf '  [dry-run] cmdline.txt -> %s\n' "${NEW}"
    else printf '%s\n' "${NEW}" | ${SUDO} tee "${CMD}" > /dev/null; fi
else
    echo "  cmdline.txt has no serial console, unchanged"
fi
for s in ${SERVICES}; do
    run ${SYSTEMCTL} disable --now "$s" 2> /dev/null || true
done
echo "Done. Reboot: sudo reboot"
echo "After the reboot: ls -l /dev/serial0 /dev/ttyAMA0 (serial0 -> ttyAMA0)"
echo "Undo: scripts/enable-pi-uart.sh --undo"
