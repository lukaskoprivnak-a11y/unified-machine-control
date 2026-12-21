#!/bin/bash
# Boot splash (Plymouth) of Unimo for a Raspberry Pi: logo and a progress
# bar instead of the text of the boot
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Run ONCE as the normal user (asks for the sudo password), like
# scripts/install-kiosk.sh. It is not an update step: an update never
# touches the boot files (see docs/design/aktualizacie.md).
#   scripts/install-plymouth.sh [--remove] [--dry-run] [--no-apt]
#
# What it does:
#   1. installs plymouth (apt), unless it is there or --no-apt
#   2. copies the theme (branding/plymouth) to
#      /usr/share/plymouth/themes/<name>/ and makes it the default theme
#      (plymouth-set-default-theme -R: rebuilds the initramfs). The theme
#      that was default before is saved next to it for --remove
#   3. adds to cmdline.txt: quiet splash plymouth.ignore-serial-consoles
#      logo.nologo vt.global_cursor_default=0 (the original is kept once
#      as cmdline.txt.bak-<name>; the words of the kiosk, video= and
#      drm.edid_firmware=, are not touched)
# --remove puts the previous theme back and takes only those words out.
# Safe to run again. A reboot is needed. It never touches boards.
# For tests: PLYMOUTH_ROOT is a prefix of /usr/share and the boot folder.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
NAME=unimo
if [ -f "${HERE}/../branding/branding.json" ]; then
    N=$(sed -n 's/^[[:space:]]*"name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' \
        "${HERE}/../branding/branding.json" | head -n1 | tr '[:upper:]' '[:lower:]')
    [ -n "${N}" ] && NAME="${N}"
fi
SRC="${HERE}/../branding/plymouth"
ROOT="${PLYMOUTH_ROOT:-}"
THEMES="${ROOT}/usr/share/plymouth/themes"
DEST="${THEMES}/${NAME}"
WORDS="quiet splash plymouth.ignore-serial-consoles logo.nologo vt.global_cursor_default=0"
REMOVE=n; DRY=n; APT=y
while [ $# -gt 0 ]; do
    case "$1" in
        --remove) REMOVE=y;;
        --dry-run) DRY=y;;
        --no-apt) APT=n;;
        -h|--help) sed -n '/^# Run ONCE/,/^# For tests/p' "$0" | sed 's/^# \{0,1\}//'; exit 0;;
        *) echo "Unknown option: $1"; exit 2;;
    esac
    shift
done

say() { printf '\n### %s\n' "$*"; }
run() {
    if [ "${DRY}" = y ]; then printf '  [dry-run] %s\n' "$*"; else "$@"; fi
}
if [ "$(id -u)" -eq 0 ]; then
    echo "Run as the normal user (with sudo), not as root"; exit 1
fi
[ -d "${SRC}" ] || { echo "Theme folder ${SRC} not found"; exit 1; }

CMD="${ROOT}/boot/firmware/cmdline.txt"
[ -f "${CMD}" ] || CMD="${ROOT}/boot/cmdline.txt"

# Rewrites the one line cmdline.txt: drops our words, then (unless
# removing) adds them again at the end
edit_cmdline() {
    [ -f "${CMD}" ] || { echo "  cmdline.txt not found (is this a Raspberry Pi?): add by hand: ${WORDS}"; return 0; }
    if [ "${DRY}" = y ]; then
        echo "  [dry-run] edit ${CMD}"; return 0
    fi
    sudo cp -n "${CMD}" "${CMD}.bak-${NAME}"
    NEW=""
    for tok in $(tr '\n' ' ' < "${CMD}"); do
        keep=y
        for w in ${WORDS}; do [ "${tok}" = "${w}" ] && keep=n; done
        [ "${keep}" = y ] && NEW="${NEW:+${NEW} }${tok}"
    done
    CUR="${NEW}"
    if [ "${REMOVE}" = n ]; then CUR="${CUR} ${WORDS}"; fi
    printf '%s\n' "${CUR}" | sudo tee "${CMD}" > /dev/null
    echo "  ${CMD}: ${CUR}"
}

if [ "${REMOVE}" = y ]; then
    say "Removing the boot splash"
    PREV=$(cat "${DEST}/previous-theme" 2> /dev/null || true)
    if [ -n "${PREV}" ] && [ "${PREV}" != "${NAME}" ] \
            && [ -d "${THEMES}/${PREV}" ]; then
        run sudo plymouth-set-default-theme -R "${PREV}"
    else
        echo "  (no previous theme known: the default theme stays; set one with plymouth-set-default-theme -R <theme>)"
    fi
    run sudo rm -rf "${DEST}"
    edit_cmdline
    echo "  Reboot to apply."
    exit 0
fi

# --- 1. packages ------------------------------------------------------------
if [ "${APT}" = y ] && ! dpkg-query -W -f='${Status}' plymouth 2> /dev/null \
        | grep -q "install ok installed"; then
    say "Package plymouth"
    run sudo apt-get update
    run sudo DEBIAN_FRONTEND=noninteractive apt-get install -y plymouth \
        plymouth-themes
fi

# --- 2. theme ---------------------------------------------------------------
say "Theme ${NAME}"
PREV=""
if command -v plymouth-set-default-theme > /dev/null 2>&1; then
    PREV=$(plymouth-set-default-theme 2> /dev/null || true)
fi
[ "${PREV}" = "${NAME}" ] && PREV=$(cat "${DEST}/previous-theme" 2> /dev/null || true)
run sudo install -d -m 0755 "${DEST}"
for f in logo.png bar-bg.png bar-fg.png; do
    run sudo install -m 0644 "${SRC}/${f}" "${DEST}/${f}"
done
run sudo install -m 0644 "${SRC}/unimo.script" "${DEST}/${NAME}.script"
if [ "${DRY}" = y ]; then
    echo "  [dry-run] write ${DEST}/${NAME}.plymouth"
else
    sed "s#themes/unimo#themes/${NAME}#g; s#unimo\\.script#${NAME}.script#; s#^Name=.*#Name=${NAME}#" \
        "${SRC}/unimo.plymouth" | sudo tee "${DEST}/${NAME}.plymouth" > /dev/null
    [ -z "${PREV}" ] || printf '%s\n' "${PREV}" | sudo tee "${DEST}/previous-theme" > /dev/null
fi
run sudo plymouth-set-default-theme -R "${NAME}"

# --- 3. kernel command line --------------------------------------------------
say "Kernel command line"
edit_cmdline

say "Done"
echo "  Reboot to apply: sudo reboot"
echo "  Remove: scripts/install-plymouth.sh --remove"
CFG="${ROOT}/boot/firmware/config.txt"
if [ -f "${CFG}" ] && ! grep -Eq '^[[:space:]]*(auto_initramfs|initramfs)' "${CFG}"; then
    echo "  Note: config.txt has no initramfs line; the splash then starts a"
    echo "  little later in the boot (from the root file system)."
fi
