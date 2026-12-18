#!/bin/bash
# Kiosk: Studio full screen on the local monitor of a Raspberry Pi OS
# Lite (no desktop): cage (a tiny Wayland kiosk compositor) + chromium.
#
# Copyright (C) 2026  LuKo
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Run as the normal user (with sudo):
#   scripts/install-kiosk.sh [--mode 1280x1024] [--hdmi HDMI-A-1] [options]
#
# Options:
#   --mode <WxH>        fixed video mode written to the kernel command line
#                       (video=<port>:<mode>D). Needed for a HDMI to VGA
#                       adapter or a monitor without EDID: it also forces
#                       the connector on, so no monitor detection is
#                       needed. Takes effect after a reboot
#   --hdmi <port>       kernel connector name: HDMI-A-1 (micro HDMI next to
#                       the USB-C power, default) or HDMI-A-2
#   --touch-rotate <d>  rotate the touch screen axes by 0, 90, 180 or 270
#                       degrees (libinput calibration matrix)
#   --touch-matrix "<six numbers>"  own libinput calibration matrix
#   --gpu               let chromium use the GPU (default: software
#                       rendering, which is reliable on a Pi 4 with 1 GB)
#   --url <url>         page to open (default http://localhost/)
#   --remove            remove the kiosk (service, wrapper, touch rule)
#   --force             also when a desktop display manager is enabled
#   --dry-run           print what would be done, change nothing
#
# Safe to run again (it replaces its own files and the video= word of
# the same port). It never touches boards and never moves a machine.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
NAME=unimo
if [ -f "${HERE}/../branding/branding.json" ]; then
    N=$(sed -n 's/^[[:space:]]*"name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' \
        "${HERE}/../branding/branding.json" | head -n1 | tr '[:upper:]' '[:lower:]')
    [ -n "${N}" ] && NAME="${N}"
fi
MODE=""; HDMI=HDMI-A-1; ROT=""; MATRIX=""; URL="http://localhost/"
REMOVE=n; FORCE=n; DRY=n; GPU=n
usage() { sed -n '/^# Options:/,/^# Safe/p' "$0" | sed 's/^# \{0,1\}//'; }
while [ $# -gt 0 ]; do
    case "$1" in
        --mode) MODE="$2"; shift;;
        --hdmi) HDMI="$2"; shift;;
        --touch-rotate) ROT="$2"; shift;;
        --touch-matrix) MATRIX="$2"; shift;;
        --gpu) GPU=y;;
        --url) URL="$2"; shift;;
        --remove) REMOVE=y;;
        --force) FORCE=y;;
        --dry-run) DRY=y;;
        -h|--help) usage; exit 0;;
        *) echo "Unknown option: $1"; usage; exit 2;;
    esac
    shift
done

say() { printf '\n### %s\n' "$*"; }
run() {
    if [ "${DRY}" = y ]; then printf '  [dry-run] %s\n' "$*"; else "$@"; fi
}
write_root() {
    if [ "${DRY}" = y ]; then
        printf '  [dry-run] write %s\n' "$1"; cat > /dev/null
    else
        sudo tee "$1" > /dev/null
    fi
}

if [ "$(id -u)" -eq 0 ]; then
    echo "Run as the normal user (with sudo), not as root"; exit 1
fi
USER_NAME=$(id -un)
SVC="${NAME}-kiosk"
BIN="${HOME}/.local/bin/${SVC}"
RULE="/etc/udev/rules.d/99-${NAME}-touch.rules"
UNIT="/etc/systemd/system/${SVC}.service"

if [ "${REMOVE}" = y ]; then
    say "Removing the kiosk"
    run sudo systemctl disable --now "${SVC}.service" || true
    run sudo rm -f "${UNIT}" "${RULE}"
    run rm -f "${BIN}"
    run sudo systemctl daemon-reload
    run sudo systemctl enable --now getty@tty1.service || true
    echo "  video= in the kernel command line is left (edit it by hand)"
    exit 0
fi

case "${HDMI}" in HDMI-A-[12]|DSI-1|VGA-1|DP-1) ;;
    *) echo "--hdmi: expected HDMI-A-1 or HDMI-A-2"; exit 2;; esac
if [ -n "${MODE}" ] && ! printf '%s' "${MODE}" \
        | grep -Eq '^[0-9]{3,4}x[0-9]{3,4}(@[0-9]{2,3})?$'; then
    echo "--mode: expected e.g. 1280x1024 or 1024x768@60"; exit 2
fi
case "${ROT}" in
    "") ;;
    0) MATRIX="1 0 0 0 1 0";;
    90) MATRIX="0 -1 1 1 0 0";;
    180) MATRIX="-1 0 1 0 -1 1";;
    270) MATRIX="0 1 0 -1 0 1";;
    *) echo "--touch-rotate: 0, 90, 180 or 270"; exit 2;;
esac
if [ -n "${MATRIX}" ] && ! printf '%s' "${MATRIX}" \
        | grep -Eq '^(-?[0-9.]+ ){5}-?[0-9.]+$'; then
    echo "--touch-matrix: six numbers, e.g. \"0 -1 1 1 0 0\""; exit 2
fi
if [ "${FORCE}" = n ] && [ "${DRY}" = n ] && \
        systemctl is-enabled lightdm.service greetd.service gdm3.service \
        sddm.service > /dev/null 2>&1; then
    echo "A desktop display manager is enabled; the kiosk is meant for"
    echo "Raspberry Pi OS Lite. Use --force to install it anyway."; exit 1
fi

# --- 1. packages ----------------------------------------------------------
say "Packages (cage, chromium)"
run sudo apt-get update
run sudo DEBIAN_FRONTEND=noninteractive apt-get install -y cage chromium \
    curl libinput-tools
# The compositor needs the GPU, the input devices and a session
run sudo usermod -aG video,render,input "${USER_NAME}"

# --- 2. wrapper and service -----------------------------------------------
say "Service ${SVC}.service"
GPUFLAG="--disable-gpu"
[ "${GPU}" = y ] && GPUFLAG=""
run mkdir -p "${HOME}/.local/bin"
if [ "${DRY}" = y ]; then
    echo "  [dry-run] write ${BIN}"
else
    cat > "${BIN}" <<EOF
#!/bin/sh
# Studio in kiosk mode (written by scripts/install-kiosk.sh)
# Wait for the web server, then open Studio full screen
i=0
while [ \$i -lt 90 ] && ! curl -fs -o /dev/null ${URL}; do
    i=\$((i + 1)); sleep 1
done
# 1 GB of RAM: one renderer, small cache
exec chromium ${GPUFLAG} --ozone-platform=wayland --kiosk --noerrdialogs \\
    --disable-infobars --no-first-run --disable-session-crashed-bubble \\
    --disable-features=Translate --overscroll-history-navigation=0 \\
    --password-store=basic --touch-events=enabled \\
    --user-data-dir=\${HOME}/.cache/${SVC} --disk-cache-size=33554432 \\
    --renderer-process-limit=1 --disable-pinch ${URL}
EOF
    chmod +x "${BIN}"
fi
write_root "${UNIT}" <<EOF
[Unit]
Description=${NAME} Studio kiosk (cage + chromium on the local monitor)
After=systemd-user-sessions.service nginx.service moonraker.service
Conflicts=getty@tty1.service
After=getty@tty1.service

[Service]
User=${USER_NAME}
PAMName=login
TTYPath=/dev/tty1
TTYReset=yes
TTYVHangup=yes
TTYVTDisallocate=yes
StandardInput=tty-fail
StandardOutput=journal
StandardError=journal
UtmpIdentifier=tty1
UtmpMode=user
Environment=XDG_SESSION_TYPE=wayland
ExecStart=/usr/bin/cage -s -d -- ${BIN}
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
run sudo systemctl daemon-reload
run sudo systemctl enable "${SVC}.service"
# Already running (a repeated run): apply the new wrapper now
if systemctl is-active --quiet "${SVC}.service" 2> /dev/null; then
    run sudo systemctl restart "${SVC}.service"
fi

# --- 3. touch calibration -------------------------------------------------
if [ -n "${MATRIX}" ]; then
    say "Touch calibration matrix: ${MATRIX}"
    write_root "${RULE}" <<EOF
# written by scripts/install-kiosk.sh
ENV{ID_INPUT_TOUCHSCREEN}=="1", ENV{LIBINPUT_CALIBRATION_MATRIX}="${MATRIX}"
EOF
    run sudo udevadm control --reload
fi

# --- 4. fixed video mode (HDMI to VGA adapters without EDID) --------------
if [ -n "${MODE}" ]; then
    say "Video mode ${HDMI}:${MODE} (forced on, digital)"
    CMD=/boot/firmware/cmdline.txt
    [ -f "${CMD}" ] || CMD=/boot/cmdline.txt
    if [ ! -f "${CMD}" ]; then
        echo "  cmdline.txt not found - is this a Raspberry Pi?"
        [ "${DRY}" = y ] || exit 1
    elif [ "${DRY}" = y ]; then
        echo "  [dry-run] set video=${HDMI}:${MODE}D in ${CMD}"
    else
        sudo cp -n "${CMD}" "${CMD}.bak-${NAME}"
        # one line file: drop an old video= word of this port, add ours
        NEW=$(tr '\n' ' ' < "${CMD}" | sed "s# *video=${HDMI}:[^ ]*##g" \
              | sed 's/ *$//')
        printf '%s video=%s:%sD\n' "${NEW}" "${HDMI}" "${MODE}" \
            | sudo tee "${CMD}" > /dev/null
        echo "  ${CMD} updated (backup ${CMD}.bak-${NAME})"
    fi
fi

say "Done"
echo "  Reboot to start the kiosk: sudo reboot"
echo "  Logs: journalctl -u ${SVC} -b"
echo "  Remove: scripts/install-kiosk.sh --remove"
echo "  (Ctrl+Alt+F2 on a keyboard gives a text console)"
