#!/bin/bash
# Faster start and reaction of a small Raspberry Pi (1 GB, slow USB disk)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Run as the normal user (with sudo):
#   scripts/tune-pi.sh [--undo] [--dry-run]
#
# What it changes (every step is reversible with --undo):
#   1. NetworkManager-wait-online.service is disabled. It held the start
#      of the web server and the kiosk back by about 6 s waiting for the
#      network; nothing here needs the network to start.
#   2. cloud-init is switched off (/etc/cloud/cloud-init.disabled), about
#      8 s on the critical path. Only when the network settings it wrote
#      at the first start are stored permanently (/etc/netplan or a
#      NetworkManager profile), otherwise the step is skipped, so the
#      Wi-Fi cannot get lost.
#   3. upower (battery daemon, useless here) is disabled.
#   4. CPU governor "performance" at boot (service <name>-cpu): no ramp up
#      delay. The Pi 4 stays cool at idle.
# It never touches the disk layout, firmware, boards or machines.
set -eu

NAME=unimo
HERE=$(cd "$(dirname "$0")" && pwd)
if [ -f "${HERE}/../branding/branding.json" ]; then
    N=$(sed -n 's/^[[:space:]]*"name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' \
        "${HERE}/../branding/branding.json" | head -n1 | tr '[:upper:]' '[:lower:]')
    [ -n "${N}" ] && NAME="${N}"
fi
UNDO=n; DRY=n
for a in "$@"; do
    case "$a" in
        --undo) UNDO=y;;
        --dry-run) DRY=y;;
        -h|--help) sed -n '/^# Run as/,/^# It never/p' "$0" | sed 's/^# \{0,1\}//'
            exit 0;;
        *) echo "Unknown option: $a"; exit 2;;
    esac
done
if [ "$(id -u)" -eq 0 ]; then
    echo "Run as the normal user (with sudo), not as root"; exit 1
fi
run() {
    if [ "${DRY}" = y ]; then printf '  [dry-run] %s\n' "$*"; else "$@"; fi
}
SVC="${NAME}-cpu"
UNIT="/etc/systemd/system/${SVC}.service"
has_unit() {
    systemctl list-unit-files "$1" 2> /dev/null | grep -q "^$1"
}
net_config_is_permanent() {
    ls /etc/netplan/*.yaml > /dev/null 2>&1 && return 0
    ls /etc/NetworkManager/system-connections/* > /dev/null 2>&1 && return 0
    return 1
}

if [ "${UNDO}" = y ]; then
    echo "### Undoing the changes"
    has_unit NetworkManager-wait-online.service && \
        run sudo systemctl enable NetworkManager-wait-online.service
    run sudo rm -f /etc/cloud/cloud-init.disabled
    has_unit upower.service && run sudo systemctl enable upower.service
    run sudo systemctl disable --now "${SVC}.service" || true
    run sudo rm -f "${UNIT}"
    run sudo systemctl daemon-reload
    echo "  done; reboot to apply"
    exit 0
fi

echo "### 1. NetworkManager-wait-online"
if has_unit NetworkManager-wait-online.service; then
    run sudo systemctl disable NetworkManager-wait-online.service
else
    echo "  not present"
fi

echo "### 2. cloud-init"
if [ -d /etc/cloud ]; then
    if net_config_is_permanent; then
        run sudo touch /etc/cloud/cloud-init.disabled
    else
        echo "  skipped: no permanent network settings found (netplan or"
        echo "  NetworkManager profile); switching cloud-init off could"
        echo "  lose the network"
    fi
else
    echo "  not present"
fi

echo "### 3. upower"
if has_unit upower.service; then
    run sudo systemctl disable upower.service
else
    echo "  not present"
fi

echo "### 4. CPU governor performance"
if [ "${DRY}" = y ]; then
    echo "  [dry-run] write ${UNIT}"
else
    sudo tee "${UNIT}" > /dev/null <<EOF
[Unit]
Description=${NAME}: CPU governor performance
After=sysinit.target

[Service]
Type=oneshot
ExecStart=/bin/sh -c 'for f in /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor; do echo performance > "\$f"; done'

[Install]
WantedBy=multi-user.target
EOF
fi
run sudo systemctl daemon-reload
run sudo systemctl enable "${SVC}.service"
echo
echo "Done. Reboot to apply: sudo reboot"
echo "Undo: scripts/tune-pi.sh --undo"
