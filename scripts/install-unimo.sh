#!/bin/bash
# Install the whole system (core, API server, web interface) on a clean
# Debian based system, first of all Raspberry Pi OS Lite 64-bit on a CM4.
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Run as the normal user (with sudo rights) from a clone of this
# repository:
#   git clone <repo> ~/unified-machine-control
#   ~/unified-machine-control/scripts/install-unimo.sh [options]
#
# Options:
#   --config <file>     sample config for a new machine.cfg (default:
#                       sample-plasma-table-manta-m8p-v2.cfg); an existing
#                       an existing machine.cfg/printer.cfg is never
#                       overwritten (old names are migrated, see
#                       scripts/migrate-unimo.sh)
#   --cm4               Raspberry Pi CM4 on a Manta board: enable the USB
#                       host port (dtoverlay=dwc2,dr_mode=host), needed to
#                       reach the board's MCU
#   --static-ip <a/n>   fixed address via NetworkManager, e.g.
#                       192.168.1.50/24 (with --gateway, --dns)
#   --gateway <ip>      default gateway for --static-ip
#   --dns <ip>          DNS server for --static-ip (default: gateway)
#   --build-firmware    build the Manta M8P v2 firmware into out-manta/
#                       (never flashes it)
#   --backend <name>    core (default): the motion core drives a Klipper
#                       type board; fluidnc: no core, the FluidNC bridge
#                       (link/fluidnc) talks to a FluidNC board instead
#   --fluidnc-host <ip> address of the FluidNC board (WiFi, telnet + HTTP)
#   --fluidnc-serial <dev>  USB serial of the FluidNC board instead of
#                       telnet, e.g. /dev/ttyUSB0 (files still need WiFi)
#   --machine <type>    machine type for the FluidNC bridge: plasma
#                       (default), laser or mill
#   --kiosk             Studio full screen on the local monitor (touch
#                       screen) of Raspberry Pi OS Lite: cage + chromium,
#                       see scripts/install-kiosk.sh. Default is "auto":
#                       when a monitor is connected or a USB touch screen
#                       is found (a HDMI to VGA adapter without EDID does
#                       not report a monitor)
#   --kiosk-mode <WxH>  fixed video mode for the kiosk, e.g. 1280x1024
#                       (forces the connector on; for VGA adapters)
#   --kiosk-hdmi <port> HDMI-A-1 (default) or HDMI-A-2
#   --touch-rotate <d>  rotate the touch axes: 90, 180 or 270
#   Every other option of scripts/install-kiosk.sh (--mode, --hdmi,
#                       --touch-matrix, --gpu, --force-edid, --url, ...) is
#                       accepted here too and switches the kiosk on
#   --no-kiosk          never set up the kiosk
#   --plymouth          boot splash (logo, progress bar) without the kiosk
#   --no-plymouth       no boot splash (it is set up with a fresh kiosk)
#   --low-memory        zram swap and a lean system for 1 GB of RAM; on by
#                       default when the machine has less than 1.5 GB
#   --no-low-memory     never apply the low memory settings
#   --no-start          install, but do not start the services
#   --dry-run           print what would be done, change nothing
#
# What it does (idempotent, safe to run again):
#   1. system packages (python venv, build tools, ARM toolchain,
#      dfu-util, stm32flash, nginx, git)
#   2. python environment ~/unimo-core-env for the core
#   3. ~/printer_data (config, logs, gcodes, comms), machine.cfg from a
#      sample, moonraker.conf
#   4. core service <name>-core.service (name from branding/branding.json)
#   5. API server (Moonraker, upstream) with its own installer, plus the
#      components of link/components (roles of the web interface)
#   6. web interface (Unimo Studio) served by nginx at http://<host>/
#   7. optional: CM4 USB, fixed IP, firmware build, kiosk
# With --backend fluidnc steps 2 and 4 are replaced by the bridge service
# <name>-fluidnc.service and its config fluidnc.cfg (never overwritten).
# It never flashes firmware, never writes to a FluidNC board and never
# moves a machine. The bridge only starts when the board address is given.
set -eu

REPO=$(cd "$(dirname "$0")/.." && pwd)
DATA="${HOME}/printer_data"
PYENV="${HOME}/unimo-core-env"
MOONRAKER_DIR="${HOME}/moonraker"
MOONRAKER_URL="https://github.com/Arksine/moonraker.git"
SAMPLE="sample-plasma-table-manta-m8p-v2.cfg"
CM4=n; STATIC_IP=""; GATEWAY=""; DNS=""; FIRMWARE=n; START=y; DRY=n
BACKEND=core; FNC_HOST=""; FNC_SERIAL=""; FNC_MACHINE=plasma; KIOSK=auto
KIOSK_ARGS=""; PLYMOUTH=auto
LOWMEM=auto
# Update mode (started from the interface by scripts/unimo-update.sh, or
# --update): no password prompt is possible there, so nothing is run with
# a plain "sudo". Packages are only checked, files are only compared, and
# the few real root steps go through the root helper
# (scripts/unimo-root-helper, installed once by a normal install).
UPDATE=n
[ -n "${UNIMO_UPDATE_STATE:-}" ] && UPDATE=y
HELPER="${UNIMO_ROOT_HELPER:-/usr/local/lib/unimo/unimo-root-helper}"
# prefix of the system folders checked in update mode (tests only)
ROOTFS="${UNIMO_ROOTFS:-}"

usage() { sed -n '/^# Options:/,/^# What it does/p' "$0" | sed 's/^# \?//'; }

while [ $# -gt 0 ]; do
    case "$1" in
        --config) SAMPLE="$2"; shift;;
        --cm4) CM4=y;;
        --static-ip) STATIC_IP="$2"; shift;;
        --gateway) GATEWAY="$2"; shift;;
        --dns) DNS="$2"; shift;;
        --build-firmware) FIRMWARE=y;;
        --backend) BACKEND="$2"; shift;;
        --fluidnc-host) FNC_HOST="$2"; shift;;
        --fluidnc-serial) FNC_SERIAL="$2"; shift;;
        --machine) FNC_MACHINE="$2"; shift;;
        --kiosk) KIOSK=y;;
        --kiosk=*) KIOSK=y; KIOSK_ARGS="${KIOSK_ARGS} --mode ${1#--kiosk=}";;
        --no-kiosk) KIOSK=n;;
        --plymouth) PLYMOUTH=y;;
        --no-plymouth) PLYMOUTH=n;;
        --update) UPDATE=y;;
        --kiosk-mode) KIOSK_ARGS="${KIOSK_ARGS} --mode $2"; shift;;
        --kiosk-hdmi) KIOSK_ARGS="${KIOSK_ARGS} --hdmi $2"; shift;;
        --touch-rotate) KIOSK_ARGS="${KIOSK_ARGS} --touch-rotate $2"; shift;;
        # options of scripts/install-kiosk.sh, handed over as they are
        --mode|--hdmi|--touch-matrix|--url)
            KIOSK=y; KIOSK_ARGS="${KIOSK_ARGS} $1 $2"; shift;;
        --gpu|--keep-other-hdmi|--no-edid|--force-edid|--touch-fix|\
        --no-touch-fix|--no-hide-cursor)
            KIOSK=y; KIOSK_ARGS="${KIOSK_ARGS} $1";;
        --low-memory) LOWMEM=y;;
        --no-low-memory) LOWMEM=n;;
        --no-start) START=n;;
        --dry-run) DRY=y;;
        -h|--help) usage; exit 0;;
        *) echo "Unknown option: $1"; usage; exit 2;;
    esac
    shift
done

# Steps of an update are shown in the interface. An updater that knows the
# names translates them itself (UNIMO_PHASES); an older one, which runs
# while it installs this version, shows the line as it is: Slovak then,
# like its own steps
. "${REPO}/scripts/update-phases.sh"
say() {
    if [ "${UPDATE}" = y ] && [ -z "${UNIMO_PHASES:-}" ]; then
        _p=$(phase_text "$*")
        printf '\n### %s\n' "${_p%% || *}"
    else
        printf '\n### %s\n' "$*"
    fi
}
run() {
    if [ "${DRY}" = y ]; then
        printf '  [dry-run] %s\n' "$*"
    else
        "$@"
    fi
}
# Write stdin to a root owned file (shows the target in dry-run)
write_root() {
    if [ "${DRY}" = y ]; then
        printf '  [dry-run] write %s\n' "$1"
        cat > /dev/null
    elif [ "${UPDATE}" = y ]; then
        # update mode: only compare; a changed system file needs a root step
        _tmp=$(mktemp)
        cat > "${_tmp}"
        if cmp -s "${_tmp}" "${ROOTFS}$1"; then
            rm -f "${_tmp}"
            echo "  unchanged: $1"
        else
            rm -f "${_tmp}"
            needs_root "Súbor $1 sa v tejto verzii mení a na jeho zápis treba root. Spusti raz na stroji: cd ${REPO} && ./scripts/install-unimo.sh --no-kiosk (vypýta heslo). || The file $1 changes in this version and needs root: run once on the machine: cd ${REPO} && ./scripts/install-unimo.sh --no-kiosk (asks for the password)."
        fi
    else
        sudo tee "$1" > /dev/null
    fi
}
# An update step that needs root: say exactly what is missing (the
# interface shows this line instead of "code 1") and stop
needs_root() {
    echo "UNIMO-NEEDS-ROOT: $*"
    exit 4
}
HELPER_FIX="cd ${REPO} && ./scripts/install-unimo.sh --no-kiosk"
# root_step <description> <helper arguments...>
root_step() {
    _d="$1"; shift
    if [ "${DRY}" = y ]; then
        printf '  [dry-run] root helper %s\n' "$*"
        return 0
    fi
    if [ ! -x "${HELPER}" ]; then
        needs_root "Krok „${_d}“ potrebuje root a pomocník (${HELPER}) nie je nainštalovaný. Spusti raz na stroji (vypýta heslo a pomocníka nainštaluje): ${HELPER_FIX} || Step \"${_d}\" needs root and the root helper is not installed. Run once on the machine (asks for the password, installs the helper): ${HELPER_FIX}"
    fi
    _out=$(sudo -n "${HELPER}" "$@" 2>&1 < /dev/null) && _rc=0 || _rc=$?
    [ -z "${_out}" ] || printf '%s\n' "${_out}"
    if [ "${_rc}" != 0 ]; then
        if printf '%s' "${_out}" | grep -qi 'password is required\|a terminal is required\|not allowed\|may not run\|not in the sudoers'; then
            needs_root "Krok „${_d}“: sudo pýta heslo alebo pravidlo /etc/sudoers.d/unimo chýba. Spusti raz na stroji (vypýta heslo a pravidlo nainštaluje): ${HELPER_FIX} || Step \"${_d}\": sudo wants a password or /etc/sudoers.d/unimo is missing. Run once (asks for the password and installs the rule): ${HELPER_FIX}"
        fi
        needs_root "Krok „${_d}“ zlyhal (kód ${_rc}): $(printf '%s' "${_out}" | tail -n 1) || Step \"${_d}\" failed (code ${_rc}), see update.log"
    fi
}
# Like root_step, but a failure only prints a note and the update goes on
# (a step that is nice to have: an older helper may not know it yet)
soft_root_step() {
    _d="$1"; shift
    if [ "${DRY}" = y ]; then
        printf '  [dry-run] root helper %s\n' "$*"
        return 0
    fi
    if [ -x "${HELPER}" ] && _out=$(sudo -n "${HELPER}" "$@" 2>&1 < /dev/null); then
        [ -z "${_out}" ] || printf '  %s\n' "${_out}"
        return 0
    fi
    echo "  Krok „${_d}“ sa preskočil (pomocník ho nepozná alebo chýba pravidlo sudo). Nová verzia kiosku sa použije po reštarte stroja. || Step \"${_d}\" skipped (the helper does not know it or the sudo rule is missing). The new kiosk applies after a reboot."
    return 0
}
write_user() {
    if [ "${DRY}" = y ]; then
        printf '  [dry-run] write %s\n' "$1"
        cat > /dev/null
    else
        cat > "$1"
    fi
}

# --- checks ---------------------------------------------------------------
if [ "$(id -u)" -eq 0 ]; then
    echo "Run as the normal user (with sudo), not as root"; exit 1
fi
if [ ! -f /etc/debian_version ]; then
    echo "Only Debian based systems (Raspberry Pi OS, Debian) are supported"
    exit 1
fi
if [ ! -f "${REPO}/config/${SAMPLE}" ]; then
    echo "Sample config not found: config/${SAMPLE}"; exit 1
fi
case "${BACKEND}" in
    core|fluidnc) ;;
    *) echo "--backend must be core or fluidnc"; exit 2;;
esac
case "${FNC_MACHINE}" in
    plasma|laser|mill) ;;
    *) echo "--machine must be plasma, laser or mill"; exit 2;;
esac
if [ "${BACKEND}" = fluidnc ] && { [ "${CM4}" = y ] || \
        [ "${FIRMWARE}" = y ]; }; then
    echo "--cm4 and --build-firmware belong to the core backend"; exit 2
fi
if [ -n "${STATIC_IP}" ] && [ -z "${GATEWAY}" ]; then
    echo "--static-ip needs --gateway"; exit 2
fi
# Read the product name without python3: on a clean system it is not
# installed yet (packages come in step 1).
NAME=$(sed -n 's/^[[:space:]]*"name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' \
    "${REPO}/branding/branding.json" | head -n1 | tr '[:upper:]' '[:lower:]')
if [ -z "${NAME}" ]; then
    echo "Cannot read the product name from branding/branding.json" >&2
    exit 1
fi
CORE_SERVICE="${NAME}-core"
[ "${BACKEND}" = fluidnc ] && CORE_SERVICE="${NAME}-fluidnc"
USER_NAME=$(id -un)
MEM_MB=$(awk '/^MemTotal:/ {print int($2 / 1024)}' /proc/meminfo)
if [ "${LOWMEM}" = auto ]; then
    if [ "${MEM_MB:-0}" -lt 1500 ]; then LOWMEM=y; else LOWMEM=n; fi
fi
# Monitor on the HDMI/DSI port (kernel DRM state)
monitor_connected() {
    grep -qx connected /sys/class/drm/card*-*/status 2> /dev/null
}
# USB touch screen (a VGA adapter without EDID reports no monitor)
touchscreen_present() {
    command -v udevadm > /dev/null && udevadm info --export-db 2> /dev/null \
        | grep -q '^E: ID_INPUT_TOUCHSCREEN=1'
}
desktop_installed() {
    systemctl is-enabled lightdm.service greetd.service gdm3.service \
        sddm.service > /dev/null 2>&1
}
# A kiosk that is already installed is kept, never judged again (a monitor
# on a HDMI-VGA adapter or a touch screen is not always detected)
KIOSK_BIN="${HOME}/.local/bin/${NAME}-kiosk"
KIOSK_INSTALLED=n
[ -f "${KIOSK_BIN}" ] && KIOSK_INSTALLED=y
KIOSK_WRAPPER=n
if [ "${KIOSK_INSTALLED}" = y ] && [ "${KIOSK}" != y ]; then
    if [ "${UPDATE}" = y ] || [ "${KIOSK}" = auto ]; then
        KIOSK=n; KIOSK_WRAPPER=y
    fi
fi
if [ "${UPDATE}" = y ]; then
    KIOSK=n
fi
if [ "${KIOSK}" = auto ]; then
    if { monitor_connected || touchscreen_present; } \
            && ! desktop_installed; then
        KIOSK=y
    else
        KIOSK=n
    fi
fi
echo "Installing ${NAME} from ${REPO} for user ${USER_NAME}"
[ "${DRY}" = y ] && echo "(dry run: nothing is changed)"

# --- 1. packages ----------------------------------------------------------
say "System packages"
PKGS="git python3 python3-venv python3-dev libffi-dev build-essential"
if [ "${BACKEND}" = core ]; then
    PKGS="${PKGS} libncurses-dev libusb-1.0-0 pkg-config"
    PKGS="${PKGS} gcc-arm-none-eabi binutils-arm-none-eabi"
    PKGS="${PKGS} libnewlib-arm-none-eabi dfu-util stm32flash"
else
    # The bridge needs only the standard library (pyserial for USB)
    PKGS="${PKGS} python3-serial"
fi
PKGS="${PKGS} nginx curl"
if [ "${UPDATE}" = y ]; then
    # Update: only check. Nothing is installed when everything is present,
    # so no root is needed (the usual case).
    MISSING=""
    for p in ${PKGS}; do
        dpkg-query -W -f='${Status}' "${p}" 2> /dev/null \
            | grep -q "install ok installed" || MISSING="${MISSING} ${p}"
    done
    if [ -z "${MISSING}" ]; then
        echo "  all packages present, no root step needed"
    else
        echo "  missing:${MISSING}"
        root_step "inštalácia balíkov:${MISSING}" apt-install-base
    fi
    for g in dialout tty; do
        id -nG | tr ' ' '\n' | grep -qx "${g}" \
            || needs_root "Používateľ ${USER_NAME} nie je v skupine ${g}. Spusti raz na stroji: ${HELPER_FIX} || User ${USER_NAME} is not in group ${g}: run once: ${HELPER_FIX}"
    done
else
# Resume after an interrupted run: finish half configured packages
run sudo dpkg --configure -a || true
run sudo apt-get update
# shellcheck disable=SC2086
run sudo DEBIAN_FRONTEND=noninteractive apt-get install -y ${PKGS}
# Serial access to the MCU (USB) for the service user
run sudo usermod -aG dialout,tty "${USER_NAME}"
# The root helper and its narrow sudo rule (once): later updates from the
# interface run without a password through it
say "Root helper for updates from the interface"
run sudo "${REPO}/scripts/install-root-helper.sh" "${USER_NAME}"
fi
if [ "${BACKEND}" = core ]; then
    # Newer stm32flash (the package does not know the STM32H72x); the
    # wizard uses it for the UART path. Not fatal: DFU/USB works without.
    if [ "${UPDATE}" = y ] && command -v stm32flash > /dev/null; then
        echo "  stm32flash present"
    else
        run "${REPO}/scripts/install-stm32flash.sh" \
            || echo "WARNING: newer stm32flash not installed (UART path only)"
    fi
fi

# --- 1b. low memory (1 GB boards) -----------------------------------------
# Compressed swap in RAM. Raspberry Pi OS Trixie already ships its own
# (rpi-swap, /dev/zram0): then zram-tools must not be installed, it would
# fight over the device. An earlier run of this script may have left
# zram-tools behind: it is removed here.
own_zram() {
    systemctl list-unit-files 2> /dev/null | grep -q '^rpi-swap' && return 0
    dpkg -s rpi-swap > /dev/null 2>&1 && return 0
    # an active zram swap that is not managed by zram-tools
    grep -q '^/dev/zram' /proc/swaps 2> /dev/null \
        && ! systemctl is-active --quiet zramswap.service 2> /dev/null \
        && return 0
    return 1
}
if [ "${LOWMEM}" = y ] && [ "${UPDATE}" != y ]; then
    say "Low memory settings (${MEM_MB} MB RAM): zram, lean services"
    if own_zram; then
        echo "  system already has zram swap (rpi-swap): kept as it is"
        if dpkg -s zram-tools > /dev/null 2>&1; then
            echo "  removing zram-tools left by an earlier run"
            run sudo systemctl disable --now zramswap.service || true
            run sudo DEBIAN_FRONTEND=noninteractive apt-get purge -y \
                zram-tools || true
            run sudo rm -f /etc/default/zramswap
            run sudo dpkg --configure -a || true
        fi
    elif systemctl is-active --quiet zramswap.service 2> /dev/null; then
        echo "  zramswap.service already active"
    else
        # a failure here must not stop the installation (swap is only an
        # optimisation)
        run sudo DEBIAN_FRONTEND=noninteractive apt-get install -y \
            zram-tools || true
        write_root /etc/default/zramswap <<EOF
# written by scripts/install-unimo.sh: compressed swap in RAM
ALGO=zstd
PERCENT=60
PRIORITY=100
EOF
        run sudo systemctl enable zramswap.service || true
        run sudo systemctl restart zramswap.service || \
            echo "  zramswap failed to start (continuing without it)"
    fi
    write_root "/etc/sysctl.d/90-${NAME}-lowmem.conf" <<EOF
# written by scripts/install-unimo.sh
vm.swappiness=100
vm.vfs_cache_pressure=200
EOF
    run sudo sysctl --system > /dev/null || true
    # Services a machine controller does not need
    for svc in bluetooth hciuart ModemManager triggerhappy; do
        if systemctl list-unit-files "${svc}.service" 2> /dev/null \
                | grep -q "${svc}"; then
            run sudo systemctl disable --now "${svc}.service" || true
        fi
    done
fi

# --- 1c. old file names -> Unimo names (reversible, nothing deleted) -------
say "Migration of old names"
if [ "${DRY}" = y ]; then
    "${REPO}/scripts/migrate-unimo.sh" --dry-run --data "${DATA}"
elif [ "${UPDATE}" = y ]; then
    UNIMO_NO_SUDO=y "${REPO}/scripts/migrate-unimo.sh" --data "${DATA}"
else
    "${REPO}/scripts/migrate-unimo.sh" --data "${DATA}"
fi

# --- 2. python environment ------------------------------------------------
if [ "${BACKEND}" = core ]; then
say "Python environment ${PYENV}"
if [ ! -x "${PYENV}/bin/python" ]; then
    run python3 -m venv "${PYENV}"
fi
run "${PYENV}/bin/pip" install -q --upgrade pip
run "${PYENV}/bin/pip" install -q -r \
    "${REPO}/scripts/klippy-requirements.txt"
# Build the C helper once (avoids a delay at the first start)
run "${PYENV}/bin/python" -c "import sys; sys.path.insert(0, '${REPO}/klippy');\
 import chelper; chelper.get_ffi()"
fi

# --- 3. data folders and configs ------------------------------------------
say "Data folder ${DATA}"
for d in config logs gcodes comms database; do
    run mkdir -p "${DATA}/${d}"
done
if [ "${BACKEND}" = fluidnc ]; then
    if [ ! -f "${DATA}/config/fluidnc.cfg" ]; then
        if [ -n "${FNC_SERIAL}" ]; then
            SER="serial: ${FNC_SERIAL}"
        else
            SER="#serial: /dev/ttyUSB0"
        fi
        write_user "${DATA}/config/fluidnc.cfg" <<EOF
# FluidNC bridge (written by scripts/install-unimo.sh)
[fluidnc]
# WiFi address of the board (telnet port 23, HTTP port 80)
host: ${FNC_HOST:-192.168.1.???}
telnet_port: 23
http_port: 80
# USB instead of telnet (files still go over WiFi)
${SER}
#baud: 115200
machine_type: ${FNC_MACHINE}
# auto: SD card when present, else the flash (LocalFS)
program_storage: auto
gcode_dir: ${DATA}/gcodes
backup_dir: ${DATA}/config/fluidnc_backups
# Touch-off of the floating head: feed, max. distance, switch travel
touch_feed: 300
touch_distance: 80
touch_offset: 0
touch_retract: 5
EOF
        echo "  fluidnc.cfg written (check host and touch_offset)"
    else
        echo "  fluidnc.cfg exists, left unchanged"
    fi
elif [ ! -f "${DATA}/config/machine.cfg" ] \
        && [ ! -e "${DATA}/config/printer.cfg" ]; then
    run cp "${REPO}/config/${SAMPLE}" "${DATA}/config/machine.cfg"
    echo "  machine.cfg from config/${SAMPLE} (edit [mcu] serial)"
else
    echo "  machine configuration exists, left unchanged"
fi
if [ ! -f "${DATA}/config/moonraker.conf" ]; then
    write_user "${DATA}/config/moonraker.conf" <<EOF
# API server configuration (written by scripts/install-unimo.sh)
[server]
host: 0.0.0.0
port: 7125
klippy_uds_address: ${DATA}/comms/klippy.sock

[authorization]
trusted_clients:
    127.0.0.0/8
    10.0.0.0/8
    172.16.0.0/12
    192.168.0.0/16
    FE80::/10
    ::1/128
cors_domains:
    *.lan
    *.local
    *://localhost
    *://localhost:*

[file_manager]
enable_object_processing: False

[history]

[machine]
provider: systemd_dbus
validate_service: False
EOF
else
    echo "  moonraker.conf exists, existing sections left unchanged"
fi
# Updates of Studio through the API server (update manager, web type).
# Only Studio is listed; the core and the API server are updated with
# scripts/get-unimo.sh. Appended once (also to an older moonraker.conf).
STUDIO="${HOME}/${NAME}-studio"
if [ "${DRY}" = y ]; then
    echo "  [dry-run] [update_manager ${NAME}-studio] -> moonraker.conf"
elif ! grep -q '^\[update_manager' "${DATA}/config/moonraker.conf"; then
    cat >> "${DATA}/config/moonraker.conf" <<EOF

# Updates of the web interface (written by scripts/install-unimo.sh)
[update_manager]
enable_auto_refresh: False
enable_system_updates: False

[update_manager ${NAME}-studio]
type: web
channel: stable
repo: lukaskoprivnak-a11y/unified-machine-control
path: ${STUDIO}
EOF
    echo "  update_manager added to moonraker.conf"
fi

# --- 4. core service ------------------------------------------------------
if [ "${BACKEND}" = fluidnc ]; then
say "FluidNC bridge service ${CORE_SERVICE}.service"
write_root "/etc/systemd/system/${CORE_SERVICE}.service" <<EOF
[Unit]
Description=${NAME} FluidNC bridge (FluidNC board behind the API server)
Documentation=${REPO}/docs/design/fluidnc-backend.md
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${USER_NAME}
SupplementaryGroups=dialout tty
WorkingDirectory=${REPO}
ExecStart=/usr/bin/python3 ${REPO}/link/fluidnc/bridge.py \
 -c ${DATA}/config/fluidnc.cfg -l ${DATA}/logs/fluidnc.log \
 -a ${DATA}/comms/klippy.sock
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
else
say "Core service ${CORE_SERVICE}.service"
write_root "/etc/systemd/system/${CORE_SERVICE}.service" <<EOF
[Unit]
Description=${NAME} core (motion control host, based on Klipper)
Documentation=${REPO}/README.md
After=network-online.target
Wants=udev.target

[Service]
Type=simple
User=${USER_NAME}
SupplementaryGroups=dialout tty
WorkingDirectory=${REPO}
ExecStart=${PYENV}/bin/python ${REPO}/klippy/klippy.py \
 ${DATA}/config/machine.cfg -l ${DATA}/logs/core.log \
 -I ${DATA}/comms/klippy.serial -a ${DATA}/comms/klippy.sock
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF
fi
if [ "${UPDATE}" = y ]; then
    # the unit is unchanged (compared above): only make sure it is enabled
    systemctl is-enabled --quiet "${CORE_SERVICE}.service" 2> /dev/null \
        || root_step "zapnutie služby ${CORE_SERVICE}" enable-services
else
    run sudo systemctl daemon-reload
    run sudo systemctl enable "${CORE_SERVICE}.service"
fi

# --- 5. API server --------------------------------------------------------
say "API server (Moonraker)"
if [ "${UPDATE}" = y ] && [ -x "${HOME}/moonraker-env/bin/python" ] \
        && [ -f "${ROOTFS}/etc/systemd/system/moonraker.service" ]; then
    echo "  already installed (its installer needs root and is not run in an update)"
else
if [ ! -d "${MOONRAKER_DIR}/.git" ]; then
    run git clone --depth 1 "${MOONRAKER_URL}" "${MOONRAKER_DIR}"
fi
# -z: do not start yet, the core service is started below
run env MOONRAKER_DISABLE_SYSTEMCTL=y \
    "${MOONRAKER_DIR}/scripts/install-moonraker.sh" -z \
    -c "${DATA}/config/moonraker.conf" -d "${DATA}"
# Enable it always (also with --no-start): after a reboot the API server
# must come up with the core service.
run sudo systemctl enable moonraker.service
fi
# Components of this repository (roles of the web interface)
run "${REPO}/scripts/install-link-components.sh" "${MOONRAKER_DIR}" \
    "${DATA}/config/moonraker.conf"
# Allow the API server to restart the core service
ASVC="${DATA}/moonraker.asvc"
if [ "${DRY}" = y ]; then
    echo "  [dry-run] add ${CORE_SERVICE} to ${ASVC}"
elif ! grep -qx "${CORE_SERVICE}" "${ASVC}" 2>/dev/null; then
    echo "${CORE_SERVICE}" >> "${ASVC}"
fi

# --- 6. web interface -----------------------------------------------------
say "Web interface (nginx)"
# Studio is served from its own folder, which the update manager of the
# API server replaces with each release (same layout as the release zip)
VER=$(git -C "${REPO}" describe --tags --abbrev=0 2>/dev/null || true)
[ -n "${VER}" ] || VER=v0.0.0
if [ "${DRY}" = y ]; then
    echo "  [dry-run] ${STUDIO} <- studio/app, branding (${VER})"
else
    mkdir -p "${STUDIO}"
    rm -rf "${STUDIO}/branding"
    cp -r "${REPO}/studio/app/." "${STUDIO}/"
    cp -r "${REPO}/branding" "${STUDIO}/branding"
    cp "${REPO}/COPYING" "${STUDIO}/COPYING"
    cat > "${STUDIO}/release_info.json" <<EOF
{
  "project_name": "unified-machine-control",
  "project_owner": "lukaskoprivnak-a11y",
  "version": "${VER}",
  "asset_name": "unimo-studio.zip"
}
EOF
fi
write_root "/etc/nginx/sites-available/${NAME}" <<EOF
# ${NAME} Studio and API proxy (written by scripts/install-unimo.sh)
upstream ${NAME}_api { server 127.0.0.1:7125; }
map \$http_upgrade \$${NAME}_conn { default upgrade; '' close; }
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;
    client_max_body_size 0;
    proxy_request_buffering off;
    root ${STUDIO};
    index index.html;
    location /branding/ { alias ${STUDIO}/branding/; }
    location /studio/branding/ { alias ${STUDIO}/branding/; }
    location = /studio { return 301 /; }
    location /studio/ { return 301 /; }
    # Compressed and revalidated (304) instead of "no-store": Studio is
    # about 40 small modules; reloading them all on every start is slow on
    # a Pi with 1 GB of RAM
    gzip on;
    gzip_vary on;
    gzip_min_length 512;
    gzip_types text/css application/javascript text/javascript
               application/json image/svg+xml text/plain;
    location / { try_files \$uri \$uri/ /index.html;
                 add_header Cache-Control "no-cache"; }
    location /websocket {
        proxy_pass http://${NAME}_api/websocket;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$${NAME}_conn;
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_read_timeout 86400;
    }
    location ~ ^/(printer|api|access|machine|server)/ {
        proxy_pass http://${NAME}_api\$request_uri;
        proxy_http_version 1.1;
        proxy_set_header Host \$http_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Scheme \$scheme;
    }
}
EOF
if [ "${UPDATE}" = y ]; then
    { [ -L "${ROOTFS}/etc/nginx/sites-enabled/${NAME}" ] \
        && [ ! -e "${ROOTFS}/etc/nginx/sites-enabled/default" ]; } \
        || needs_root "Konfigurácia nginx nie je nastavená ako treba. Spusti raz na stroji: ${HELPER_FIX} / nginx is not set up as expected: run once: ${HELPER_FIX}"
else
run sudo ln -sf "/etc/nginx/sites-available/${NAME}" \
    "/etc/nginx/sites-enabled/${NAME}"
run sudo rm -f /etc/nginx/sites-enabled/default
fi
# nginx (www-data) must be able to read Studio below $HOME
run chmod o+x "${HOME}"
if [ "${DRY}" = y ]; then
    echo "  [dry-run] sudo nginx -t"
elif [ "${UPDATE}" != y ]; then
    sudo nginx -t
fi

# --- 7. optional parts ----------------------------------------------------
if [ "${CM4}" = y ]; then
    say "CM4: USB host port (MCU on the board's USB hub)"
    BOOTCFG=/boot/firmware/config.txt
    [ -f "${BOOTCFG}" ] || BOOTCFG=/boot/config.txt
    if [ ! -f "${BOOTCFG}" ] && [ "${DRY}" = n ]; then
        echo "  config.txt not found - is this a Raspberry Pi?"; exit 1
    fi
    if grep -q "^dtoverlay=dwc2,dr_mode=host" "${BOOTCFG}" 2>/dev/null; then
        echo "  already enabled in ${BOOTCFG}"
    else
        run sudo cp "${BOOTCFG}" "${BOOTCFG}.bak-${NAME}"
        if [ "${DRY}" = y ]; then
            echo "  [dry-run] add dtoverlay=dwc2,dr_mode=host to ${BOOTCFG}"
        else
            printf '\n# %s: USB host for the Manta MCU\n[all]\n%s\n' \
                "${NAME}" "dtoverlay=dwc2,dr_mode=host" \
                | sudo tee -a "${BOOTCFG}" > /dev/null
        fi
        echo "  reboot needed"
    fi
fi
if [ -n "${STATIC_IP}" ]; then
    say "Fixed address ${STATIC_IP}"
    CON=$(nmcli -t -f NAME,TYPE con show 2>/dev/null \
          | awk -F: '$2 ~ /ethernet/ {print $1; exit}')
    if [ -z "${CON}" ] && [ "${DRY}" = n ]; then
        echo "  no wired NetworkManager connection found"; exit 1
    fi
    run sudo nmcli con mod "${CON:-Wired connection 1}" ipv4.method manual \
        ipv4.addresses "${STATIC_IP}" ipv4.gateway "${GATEWAY}" \
        ipv4.dns "${DNS:-${GATEWAY}}"
    echo "  active after: sudo nmcli con up '${CON:-Wired connection 1}'"
    echo "  (the SSH session drops when the address changes)"
fi
if [ "${FIRMWARE}" = y ]; then
    say "Firmware for the Manta M8P v2 (build only, not flashed)"
    run cp "${REPO}/config/firmware-manta-m8p-v2-usb.config" \
        "${REPO}/.config-manta"
    run make -C "${REPO}" OUT=out-manta/ KCONFIG_CONFIG=.config-manta \
        olddefconfig
    run make -C "${REPO}" OUT=out-manta/ KCONFIG_CONFIG=.config-manta
    echo "  ${REPO}/out-manta/klipper.bin"
    echo "  flashing: docs/design/k12-firmver-a-usb.md (only after an"\
         "explicit confirmation)"
fi

if [ "${KIOSK_WRAPPER}" = y ]; then
    say "Kiosk: installed, kept as it is"
    # only the browser options (a user file, no root); the services, the
    # monitor and the touch settings are not touched
    # (its own headings are details here, not steps of the update)
    run "${REPO}/scripts/install-kiosk.sh" --wrapper-only > "${KLOG:=$(mktemp)}" \
        && _krc=0 || _krc=$?
    sed 's/^### /  /' "${KLOG}"; rm -f "${KLOG}"
    [ "${_krc}" = 0 ] || exit "${_krc}"
    if [ "${UPDATE}" = y ]; then
        soft_root_step "reštart kiosku" restart kiosk
    else
        echo "  the new browser options apply at the next start of the kiosk"\
             "(reboot or: sudo systemctl restart ${NAME}-kiosk)"
    fi
elif [ "${KIOSK_INSTALLED}" = y ] && [ "${KIOSK}" = n ]; then
    echo "  kiosk: installed, left as it is (--no-kiosk)"
elif [ "${KIOSK}" = n ]; then
    echo "  kiosk: not set up (no monitor or touch screen found, a desktop"\
         "is installed, or --no-kiosk). Force it with --kiosk"
fi
if [ "${KIOSK}" = y ]; then
    say "Kiosk: Studio full screen on the local monitor"
    # shellcheck disable=SC2086
    run "${REPO}/scripts/install-kiosk.sh" ${KIOSK_ARGS}
    # boot splash: logo and a progress bar (a fresh kiosk install only)
    if [ "${PLYMOUTH}" != n ]; then
        run "${REPO}/scripts/install-plymouth.sh" \
            || echo "  boot splash not installed (see above); run scripts/install-plymouth.sh later"
    fi
    # remembered for the update from the interface (scripts/unimo-update.sh)
    if [ "${DRY}" != y ]; then
        mkdir -p "${HOME}/.config/unimo"
        echo "${KIOSK_ARGS}" > "${HOME}/.config/unimo/kiosk-args"
    fi
fi

if [ "${PLYMOUTH}" = y ] && [ "${KIOSK}" != y ] && [ "${UPDATE}" != y ]; then
    say "Boot splash"
    run "${REPO}/scripts/install-plymouth.sh"
fi

# --- start ----------------------------------------------------------------
BRIDGE_START=y
if [ "${BACKEND}" = fluidnc ] && [ -z "${FNC_HOST}" ] && \
        [ -z "${FNC_SERIAL}" ]; then
    BRIDGE_START=n
fi
if [ "${START}" = y ]; then
    say "Starting services"
    if [ "${UPDATE}" = y ]; then
        root_step "reštart jadra" restart core
        root_step "reštart webového rozhrania" restart web
        # The API server is restarted LAST by the updater itself, after it
        # has written its result (it runs inside that service)
    elif [ "${BRIDGE_START}" = y ]; then
        run sudo systemctl restart "${CORE_SERVICE}.service"
    else
        echo "  ${CORE_SERVICE} not started: set host in"\
             "${DATA}/config/fluidnc.cfg, then"\
             "sudo systemctl start ${CORE_SERVICE}"
    fi
    if [ "${UPDATE}" != y ]; then
        run sudo systemctl restart moonraker.service
        run sudo systemctl reload-or-restart nginx
    fi
fi

IP=$(hostname -I 2>/dev/null | awk '{print $1}')
say "Done"
echo "  Studio:   http://${IP:-<ip>}/"
if [ "${BACKEND}" = fluidnc ]; then
    echo "  config:   ${DATA}/config/fluidnc.cfg"
else
    echo "  config:   ${DATA}/config/machine.cfg"
fi
echo "  logs:     ${DATA}/logs/"
echo "  services: ${CORE_SERVICE}, moonraker, nginx"
echo "  Log out and in again (group dialout) before using a USB MCU."
echo "  Board + firmware: wizard, last step (docs/INSTALL.md, step 8);"
echo "  nothing is written to a board without your confirmation."
