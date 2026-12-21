#!/bin/bash
# Install the root helper of Unimo and its sudo rule (ONCE, with the password)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Normally called by scripts/install-unimo.sh (which asks for the sudo
# password once). By hand:
#   sudo scripts/install-root-helper.sh <user>
# Result:
#   /usr/local/lib/unimo/unimo-root-helper   root:root 0755 (the user cannot edit it)
#   /etc/sudoers.d/unimo                     root:root 0440 (checked with visudo)
# The sudo rule allows <user> to run exactly the listed invocations of the
# helper without a password. No "NOPASSWD: ALL".
# Note: this script (run by you, with the password) copies the helper from
# this checkout once; after that the helper never reads anything from it.
set -eu
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo"; exit 1; }
UN="${1:-}"
[ -n "${UN}" ] || { echo "Usage: sudo $0 <user>"; exit 2; }
[ "${UN}" != root ] && id "${UN}" > /dev/null 2>&1 \
    || { echo "Unknown or invalid user: ${UN}"; exit 2; }
printf '%s' "${UN}" | grep -Eqx '[a-z_][a-z0-9_-]{0,31}' \
    || { echo "Unsupported user name: ${UN}"; exit 2; }
SRC="$(cd "$(dirname "$0")" && pwd)/unimo-root-helper"
[ -f "${SRC}" ] || { echo "unimo-root-helper not found next to this script"; exit 1; }
H=/usr/local/lib/unimo/unimo-root-helper

install -d -o root -g root -m 0755 /usr/local/lib/unimo
install -o root -g root -m 0755 "${SRC}" "${H}"
rm -f /etc/unimo/helper.conf   # no longer used (older helper)

TMP=$(mktemp)
trap 'rm -f "${TMP}"' EXIT
{
    echo "# written by install-root-helper.sh: ${UN} may run ONLY these steps"
    echo "# of the Unimo helper without a password (see the helper source)"
    printf '%s ALL=(root) NOPASSWD: ' "${UN}"
    SEP=""
    for a in check apt-install-base enable-services \
            "restart core" "restart link" "restart web" "restart kiosk" \
            poweroff reboot; do
        printf '%s%s %s' "${SEP}" "${H}" "${a}"
        SEP=", "
    done
    printf '\n'
} > "${TMP}"
visudo -cf "${TMP}" > /dev/null || { echo "sudoers check failed, nothing installed"; exit 1; }
install -o root -g root -m 0440 "${TMP}" /etc/sudoers.d/unimo
echo "Root helper installed: ${H}"
echo "Sudo rule: /etc/sudoers.d/unimo (only the helper steps, no password)"
