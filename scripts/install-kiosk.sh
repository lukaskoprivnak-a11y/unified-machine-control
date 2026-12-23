#!/bin/bash
# Kiosk: Studio full screen on the local monitor of a Raspberry Pi OS
# Lite (no desktop): cage (a tiny Wayland kiosk compositor) + chromium.
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Run as the normal user (with sudo):
#   scripts/install-kiosk.sh [--mode 1280x1024] [--hdmi HDMI-A-1] [options]
#
# Options:
#   --mode <WxH>        fixed video mode for a HDMI to VGA adapter or a
#                       monitor without EDID. Installs an EDID file with
#                       the standard VESA timing of that mode (800x600,
#                       1024x768, 1280x720, 1280x1024, 1600x1200,
#                       1920x1080; scripts/make-edid.py) and forces the
#                       connector on, so no monitor detection is needed.
#                       Other modes fall back to video=<port>:<mode>D
#                       (timing computed by the kernel). Reboot needed
#   --no-edid           use only video=<port>:<mode>D, no EDID file
#   --force-edid        force the mode even when a monitor with its own
#                       EDID is found. Without it the script leaves such a
#                       monitor alone (nothing forced) and only removes
#                       the forced words of an earlier run
#   --hdmi <port>       kernel connector name of the port the monitor is on:
#                       HDMI-A-1 (micro HDMI next to the USB-C power,
#                       default) or HDMI-A-2. The other HDMI port is
#                       switched off (video=<other>:d): cage would put a
#                       second output beside the monitor and stretch the
#                       page over both (only half of it would be visible)
#   --keep-other-hdmi   do not switch the other HDMI port off
#   --touch-rotate <d>  rotate the touch screen axes by 0, 90, 180 or 270
#                       degrees (libinput calibration matrix)
#   --touch-matrix "<six numbers>"  own libinput calibration matrix
#   --touch-fix         write the eGalax rule even if no such screen is seen
#   --no-touch-fix      do not write the eGalax / D-WAV rule (a touch
#                       screen with vendor id 0eef is fixed automatically:
#                       of its three input nodes only one reports touch)
#   --gpu               let chromium use the GPU (default: software
#                       rendering, which is reliable on a Pi 4 with 1 GB)
#   --no-hide-cursor    keep the pointer, also with a touch screen (by
#                       default the one of the compositor is invisible: cage
#                       draws it in the middle of the screen as long as a
#                       mouse is plugged in. The browser draws its own when
#                       a mouse moves, but never with a touch screen: some
#                       touch screens announce themselves as a mouse too)
#   --url <url>         page to open (default http://localhost/?kiosk=1)
#   --wrapper-only      only rewrite the start wrapper (browser options) of an
#                       installed kiosk; no root, address and GPU option are
#                       taken from the old wrapper. Used by updates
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
MODE=""; HDMI=HDMI-A-1; ROT=""; MATRIX=""; URL="http://localhost/?kiosk=1"
REMOVE=n; WRAPONLY=n; FORCE=n; DRY=n; GPU=n; KEEPOTHER=n; FORCEEDID=n; EDID=y; TFIX=auto; HIDECUR=y
usage() { sed -n '/^# Options:/,/^# Safe/p' "$0" | sed 's/^# \{0,1\}//'; }
while [ $# -gt 0 ]; do
    case "$1" in
        --mode) MODE="$2"; shift;;
        --hdmi) HDMI="$2"; shift;;
        --touch-rotate) ROT="$2"; shift;;
        --touch-matrix) MATRIX="$2"; shift;;
        --gpu) GPU=y;;
        --keep-other-hdmi) KEEPOTHER=y;;
        --no-edid) EDID=n;;
        --force-edid) FORCEEDID=y;;
        --touch-fix) TFIX=y;;
        --no-touch-fix) TFIX=n;;
        --no-hide-cursor) HIDECUR=n;;
        --url) URL="$2"; shift;;
        --wrapper-only) WRAPONLY=y;;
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
CURDIR="${HOME}/.local/share/${NAME}-cursor"
RULE="/etc/udev/rules.d/99-${NAME}-touch.rules"
UNIT="/etc/systemd/system/${SVC}.service"

if [ "${REMOVE}" = y ]; then
    say "Removing the kiosk"
    run sudo systemctl disable --now "${SVC}.service" || true
    run sudo rm -f "${UNIT}" "${RULE}" "/lib/firmware/edid/${NAME}"-*.bin
    run rm -f "${BIN}"
    run rm -rf "${CURDIR}"
    run sudo systemctl daemon-reload
    run sudo systemctl enable --now getty@tty1.service || true
    echo "  video= and drm.edid_firmware= in cmdline.txt are left (edit by hand,"
    echo "  the backup is cmdline.txt.bak-${NAME})"
    exit 0
fi

if [ "${WRAPONLY}" = y ]; then
    # Update of the start wrapper only (user file, no root): keep the
    # address and the GPU option of the installed one
    [ -f "${BIN}" ] || { echo "No kiosk wrapper ${BIN}: nothing to update"; exit 0; }
    OLDURL=$(sed -n 's/^URL=//p' "${BIN}" | head -n1 | tr -d "'")
    [ -n "${OLDURL}" ] && URL="${OLDURL}"
    grep -q -- '--disable-gpu' "${BIN}" || GPU=y
    WRITE_WRAPPER_ONLY=y
fi
if [ "${HIDECUR}" = n ]; then
    # Studio leaves the pointer alone too
    case "${URL}" in
        *cursor=1*) ;;
        *\?*) URL="${URL}&cursor=1";;
        *) URL="${URL}?cursor=1";;
    esac
fi
# (an update keeps the address and with it this choice)
case "${URL}" in *cursor=1*) HIDECUR=n;; esac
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
if [ "${FORCE}" = n ] && [ "${DRY}" = n ] && [ "${WRAPONLY}" != y ] && \
        systemctl is-enabled lightdm.service greetd.service gdm3.service \
        sddm.service > /dev/null 2>&1; then
    echo "A desktop display manager is enabled; the kiosk is meant for"
    echo "Raspberry Pi OS Lite. Use --force to install it anyway."; exit 1
fi

# --- 1. packages ----------------------------------------------------------
if [ "${WRAPONLY}" != y ]; then
say "Packages (cage, chromium)"
run sudo apt-get update
run sudo DEBIAN_FRONTEND=noninteractive apt-get install -y cage chromium \
    curl libinput-tools
# The compositor needs the GPU, the input devices and a session
run sudo usermod -aG video,render,input "${USER_NAME}"
# Browser policy: no translate bar, no password or sign-in bubbles, no
# notifications - nothing of the browser may ever cover the E-STOP
run sudo mkdir -p /etc/chromium/policies/managed
write_root /etc/chromium/policies/managed/${NAME}.json <<EOF
{
  "TranslateEnabled": false,
  "PasswordManagerEnabled": false,
  "AutofillAddressEnabled": false,
  "AutofillCreditCardEnabled": false,
  "BrowserSignin": 0,
  "SyncDisabled": true,
  "DefaultBrowserSettingEnabled": false,
  "MetricsReportingEnabled": false,
  "PromotionalTabsEnabled": false,
  "DefaultNotificationsSetting": 2,
  "DefaultPopupsSetting": 2,
  "DefaultGeolocationSetting": 2,
  "SpellcheckEnabled": false,
  "ShowAppsShortcutInBookmarkBar": false
}
EOF
fi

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
# Wait for the web server, then open Studio full screen. A one line file
# ~/.config/${NAME}/kiosk-url replaces the address (e.g. touch-test.html)
URL='${URL}'
[ -s "\${HOME}/.config/${NAME}/kiosk-url" ] && \\
    URL=\$(head -n1 "\${HOME}/.config/${NAME}/kiosk-url")
i=0
while [ \$i -lt 90 ] && ! curl -fs -o /dev/null "\$URL"; do
    i=\$((i + 1)); sleep 1
done
# cage got the invisible pointer theme. The browser draws its own when a
# mouse moves; with a touch screen it gets the invisible one as well
unset XCURSOR_PATH XCURSOR_THEME
case "\$URL" in
    *cursor=1*) ;;
    *) for d in \${KIOSK_INPUT:-/dev/input}/event*; do
           if udevadm info -q property -n "\$d" 2> /dev/null \\
                   | grep -q '^ID_INPUT_TOUCHSCREEN=1'; then
               export XCURSOR_PATH="${CURDIR}" XCURSOR_THEME=default
               break
           fi
       done;;
esac
# 1 GB of RAM: one renderer, small cache
exec chromium ${GPUFLAG} --ozone-platform=wayland --kiosk --noerrdialogs \\
    --disable-infobars --no-first-run --disable-session-crashed-bubble \\
    --disable-features=Translate,TranslateUI,TranslateSubFrames,MediaRouter,GlobalMediaControls,AutofillServerCommunication \\
    --lang=sk --accept-lang=sk,en --no-default-browser-check \\
    --disable-notifications --disable-sync --disable-component-update \\
    --disable-background-networking --overscroll-history-navigation=0 \\
    --password-store=basic --touch-events=enabled \\
    --user-data-dir=\${HOME}/.cache/${SVC} --disk-cache-size=33554432 \\
    --disk-cache-dir=/dev/shm/${SVC}-cache \\
    --renderer-process-limit=1 --disable-pinch \\
    --force-device-scale-factor=1 "\$URL"
EOF
    chmod +x "${BIN}"
fi
if [ "${HIDECUR}" = y ]; then
    run python3 "${HERE}/make-blank-cursor.py" "${CURDIR}/default"
fi
if [ "${WRAPONLY}" = y ]; then
    echo "  wrapper updated: ${BIN} (applies at the next start of the kiosk)"
    exit 0
fi
CURENV=""
if [ "${HIDECUR}" = y ]; then
    CURENV="Environment=XCURSOR_PATH=${CURDIR}:/usr/share/icons"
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
${CURENV}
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

# --- 3. touch: eGalax fix and calibration ---------------------------------
# A touch screen of vendor 0eef (eGalax, D-WAV) shows up as three input
# nodes; only the one named exactly "eGalax Inc. USB TouchController"
# reports the touches. The other two are ignored, that one is tagged as a
# touch screen (not a mouse), so libinput hands it to the compositor.
egalax_present() {
    grep -qs '^0eef$' /sys/bus/usb/devices/*/idVendor
}
if [ "${TFIX}" = auto ]; then
    if egalax_present; then TFIX=y; else TFIX=n; fi
fi
if [ "${TFIX}" = y ] || [ -n "${MATRIX}" ]; then
    say "Touch rules ${RULE}"
    {
        echo "# written by scripts/install-kiosk.sh"
        if [ "${TFIX}" = y ]; then
            P='SUBSYSTEM=="input", KERNEL=="event*", ATTRS{name}'
            echo "${P}==\"eGalax Inc. USB TouchController Touchscreen\", \\"
            echo "  ENV{LIBINPUT_IGNORE_DEVICE}=\"1\""
            echo "${P}==\"eGalax Inc. USB TouchController UNKNOWN\", \\"
            echo "  ENV{LIBINPUT_IGNORE_DEVICE}=\"1\""
            echo "${P}==\"eGalax Inc. USB TouchController\", \\"
            echo "  ENV{ID_INPUT}=\"1\", ENV{ID_INPUT_TOUCHSCREEN}=\"1\", \\"
            echo "  ENV{ID_INPUT_MOUSE}=\"\", ENV{ID_INPUT_TABLET}=\"\", \\"
            echo "  ENV{ID_INPUT_TOUCHPAD}=\"\""
        fi
        if [ -n "${MATRIX}" ]; then
            echo "ENV{ID_INPUT_TOUCHSCREEN}==\"1\", \\"
            echo "  ENV{LIBINPUT_CALIBRATION_MATRIX}=\"${MATRIX}\""
        fi
    } | write_root "${RULE}"
    run sudo udevadm control --reload
    run sudo udevadm trigger --subsystem-match=input --action=change
fi
if [ "${TFIX}" = n ] && [ -z "${MATRIX}" ] && [ -f "${RULE}" ]; then
    echo "  (existing ${RULE} kept; --remove deletes it)"
fi

# --- 4. fixed video mode (HDMI to VGA adapters without EDID) --------------
# A port with a monitor that reports its own EDID (not one we forced
# ourselves: those are named in the running kernel command line)
DRM_SYS="${DRM_SYS:-/sys/class/drm}"
real_edid_port() {
    for P in HDMI-A-1 HDMI-A-2; do
        grep -q "=${P}:" "${PROC_CMDLINE:-/proc/cmdline}" 2> /dev/null && continue
        for C in "${DRM_SYS}"/card*-"${P}"; do
            [ -d "${C}" ] || continue
            [ "$(cat "${C}/status" 2> /dev/null)" = connected ] || continue
            [ "$(wc -c < "${C}/edid" 2> /dev/null || echo 0)" -gt 0 ] \
                && { echo "${P}"; return 0; }
        done
    done
    return 1
}
if [ -n "${MODE}" ]; then
    CMD=/boot/firmware/cmdline.txt
    [ -f "${CMD}" ] || CMD=/boot/cmdline.txt
    if [ "${FORCEEDID}" = n ] && RP=$(real_edid_port); then
        say "Monitor with its own EDID on ${RP}: nothing is forced"
        if [ -f "${CMD}" ] && grep -q 'HDMI-A-[12][:=]' "${CMD}"; then
            if [ "${DRY}" = y ]; then
                echo "  [dry-run] remove forced video= / drm.edid_firmware="
            else
                sudo cp -n "${CMD}" "${CMD}.bak-${NAME}"
                NEW=$(tr '\n' ' ' < "${CMD}" \
                      | sed "s# *video=HDMI-A-[12]:[^ ]*##g; s# *drm.edid_firmware=HDMI-A-[12]:[^ ]*##g" \
                      | sed 's/ *$//')
                printf '%s\n' "${NEW}" | sudo tee "${CMD}" > /dev/null
                echo "  forced words removed from ${CMD}; reboot needed"
            fi
        fi
        MODE=""
    fi
fi
if [ -n "${MODE}" ]; then
    say "Video mode ${HDMI}:${MODE} (forced on, digital)"
    ARGS="video=${HDMI}:${MODE}D"
    if [ "${EDID}" = y ] && printf '%s' "${MODE}" | grep -Eq '^[0-9]+x[0-9]+$' \
            && python3 "${HERE}/make-edid.py" "${MODE}" /dev/null; then
        EF="edid/${NAME}-${MODE}.bin"
        run sudo mkdir -p /lib/firmware/edid
        if [ "${DRY}" = y ]; then
            echo "  [dry-run] write /lib/firmware/${EF}"
        else
            python3 "${HERE}/make-edid.py" "${MODE}" "/tmp/${NAME}-edid.bin"
            sudo install -m 644 "/tmp/${NAME}-edid.bin" "/lib/firmware/${EF}"
            rm -f "/tmp/${NAME}-edid.bin"
        fi
        ARGS="drm.edid_firmware=${HDMI}:${EF} video=${HDMI}:D"
    fi
    OTHER=""
    case "${HDMI}" in
        HDMI-A-1) OTHER=HDMI-A-2;;
        HDMI-A-2) OTHER=HDMI-A-1;;
    esac
    if [ -n "${OTHER}" ] && [ "${KEEPOTHER}" = n ]; then
        ARGS="${ARGS} video=${OTHER}:d"
    fi
    if [ ! -f "${CMD}" ]; then
        echo "  cmdline.txt not found - is this a Raspberry Pi?"
        [ "${DRY}" = y ] || exit 1
    elif [ "${DRY}" = y ]; then
        echo "  [dry-run] set ${ARGS} in ${CMD}"
    else
        sudo cp -n "${CMD}" "${CMD}.bak-${NAME}"
        # one line file: drop old words of both HDMI ports, add ours
        NEW=$(tr '\n' ' ' < "${CMD}" \
              | sed "s# *video=HDMI-A-[12]:[^ ]*##g; s# *drm.edid_firmware=HDMI-A-[12]:[^ ]*##g" \
              | sed 's/ *$//')
        printf '%s %s\n' "${NEW}" "${ARGS}" | sudo tee "${CMD}" > /dev/null
        echo "  ${CMD}: ${ARGS} (backup ${CMD}.bak-${NAME})"
    fi
fi

say "Done"
echo "  Reboot to apply: sudo reboot"
echo "  Touch test page: echo http://localhost/touch-test.html >"\
     "~/.config/${NAME}/kiosk-url, restart ${SVC}, delete the file after"
echo "  Logs: journalctl -u ${SVC} -b"
echo "  Remove: scripts/install-kiosk.sh --remove"
echo "  (Ctrl+Alt+F2 on a keyboard gives a text console)"
