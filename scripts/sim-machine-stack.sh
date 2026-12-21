#!/bin/bash
# Extra simulated machines next to the main one (printer, mill)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Starts, next to the main simulated machine, as user processes (no
# systemd, no root): a Linux process MCU with simulated GPIO, klippy with
# the sample config of the machine, an API server and Studio
# (scripts/studio_dev_proxy.py) on their own ports:
#   printer  Voron Tridex   config/sample-voron-tridex-sim.cfg   7126 8081
#   mill     1000 x 600 mm  config/sample-mill-1000x600-sim.cfg  7127 8082
#   fluidnc  plasma table on the FluidNC emulator and the FluidNC bridge
#            (link/fluidnc, no klippy)                            7128 8083
#   board    a REAL FluidNC board over the network: only the bridge,
#            no emulator; FLUIDNC_HOST=<ip of the board> is required 7129 8084
#   vm       the plasma table (Manta M8P v2 twin, sample-plasma-table-
#            sim.cfg) with a simulated MCU as the always current test
#            instance of the VM, run from a checkout of a release tag
#            (SIM_SRC), 7129 8084; see scripts/update-vm-studio.sh
#   scripts/sim-machine-stack.sh printer|mill|fluidnc|board|vm start|stop|status
# Then open http://<host>:<web port>/studio/ . printer, mill and fluidnc
# are SIMULATION ONLY: the MCU is the simulated Linux process or the
# emulator, never a real board. "board" talks to real hardware: the
# bridge only reads on its own (status, $I, $#, $G, config, file list);
# every motion or output command comes from a user action in Studio.
#
# Environment (defaults for the development VM):
#   SIM_SRC      checkout the stack runs from (this one); the vm profile
#                runs from a checkout of a release tag
#   SIM_DIR      data directory           (/tmp/unimo-<machine>-sim)
#   SIM_MCU_ELF  Linux MCU built with CONFIG_LINUX_GPIO_SIM
#                (~/printer_data/build/out-linux/klipper.elf)
#   SIM_API_DIR  API server checkout      (~/moonraker)
#   SIM_API_PORT, SIM_WEB_PORT  other ports than the profile's own
#   SIM_ADMIN_TIMEOUT  admin logout after this many seconds (> 30)
#   SIM_API_ENV  its virtualenv           (~/moonraker-env)
#   SIM_PY_ENV   klippy virtualenv        (~/klippy-env)
# "board" only:
#   FLUIDNC_HOST       address of the FluidNC board (required)
#   STUDIO_DIR         installed Studio release (~/unimo-studio): when it
#                      exists, Studio is served from there and the update
#                      manager of the API server keeps it (updates and
#                      rollback from the GitHub releases, pre-releases
#                      included); otherwise Studio of this checkout
# "vm" only:
#   STUDIO_DIR         unpacked Studio release to serve (optional)
set -e
SRC="${SIM_SRC:-$(cd "$(dirname "$0")/.." && pwd)}"
MACHINE="$1"
shift || true
case "$MACHINE" in
    printer)
        SAMPLE=sample-voron-tridex-sim.cfg
        EXTRA_CFG=voron-tridex-macros.cfg
        API_PORT=7126
        WEB_PORT=8081
        ;;
    mill)
        SAMPLE=sample-mill-1000x600-sim.cfg
        EXTRA_CFG=
        API_PORT=7127
        WEB_PORT=8082
        ;;
    fluidnc)
        SAMPLE=
        EXTRA_CFG=
        API_PORT=7128
        WEB_PORT=8083
        ;;
    board)
        SAMPLE=
        EXTRA_CFG=
        API_PORT=7129
        WEB_PORT=8084
        ;;
    vm)
        SAMPLE=sample-plasma-table-sim.cfg
        EXTRA_CFG=
        API_PORT=7129
        WEB_PORT=8084
        ;;
    *)
        echo "Usage: $0 printer|mill|fluidnc|board|vm start|stop|status"
        exit 2 ;;
esac
API_PORT="${SIM_API_PORT:-$API_PORT}"
WEB_PORT="${SIM_WEB_PORT:-$WEB_PORT}"
if [ "$MACHINE" = board ]; then
    # Real board: keep its data (users, history, programs) between starts
    SIM_DIR="${SIM_DIR:-$HOME/unimo-board}"
elif [ "$MACHINE" = vm ]; then
    SIM_DIR="${SIM_DIR:-$HOME/unimo-vm-data}"
else
    SIM_DIR="${SIM_DIR:-/tmp/unimo-$MACHINE-sim}"
fi
SIM_MCU_ELF="${SIM_MCU_ELF:-$HOME/printer_data/build/out-linux/klipper.elf}"
SIM_API_DIR="${SIM_API_DIR:-$HOME/moonraker}"
SIM_API_ENV="${SIM_API_ENV:-$HOME/moonraker-env}"
SIM_PY_ENV="${SIM_PY_ENV:-$HOME/klippy-env}"
MCU_PTY=/tmp/klipper_host_mcu_${SIM_PTY_TAG:-$MACHINE}_sim
PIDS="$SIM_DIR/pids"

# The pid file survives a reboot, but the pids do not: after a boot it
# only holds stale (maybe reused) numbers, so it is emptied, never killed
drop_stale_pids() {
    [ -s "$PIDS" ] || return 0
    local boot
    boot=$(date -d "$(uptime -s)" +%s)
    if [ "$(stat -c %Y "$PIDS")" -lt "$boot" ]; then : > "$PIDS"; fi
}
drop_stale_pids 2> /dev/null || true

start_bg() {
    # name, log, command...
    local name="$1" log="$2"
    shift 2
    setsid "$@" > "$log" 2>&1 < /dev/null &
    echo "$name $!" >> "$PIDS"
}

do_start() {
    if [ -s "$PIDS" ]; then
        echo "Already running (see $PIDS); stop it first"
        exit 1
    fi
    case "$MACHINE" in fluidnc|board) ;; *)
    if [ ! -x "$SIM_MCU_ELF" ]; then
        echo "No simulated MCU: $SIM_MCU_ELF"; exit 1
    fi ;;
    esac
    if [ "$MACHINE" = board ] && [ -z "$FLUIDNC_HOST" ]; then
        echo "Set FLUIDNC_HOST=<ip of the FluidNC board>"; exit 1
    fi
    mkdir -p "$SIM_DIR"/{config,comms,logs,gcodes,database}
    if [ "$MACHINE" = fluidnc ]; then
        cat > "$SIM_DIR/config/fluidnc.cfg" <<CONF
# FluidNC bridge of the simulated stack (emulator on this host)
[fluidnc]
host: 127.0.0.1
telnet_port: ${SIM_FLUIDNC_TELNET:-2323}
http_port: ${SIM_FLUIDNC_HTTP:-8088}
machine_type: plasma
gcode_dir: $SIM_DIR/gcodes
backup_dir: $SIM_DIR/config/fluidnc_backups
socket: $SIM_DIR/comms/klippy.sock
CONF
    elif [ "$MACHINE" = board ]; then
        cat > "$SIM_DIR/config/fluidnc.cfg" <<CONF
# FluidNC bridge to a real board (written by sim-machine-stack.sh board)
[fluidnc]
host: $FLUIDNC_HOST
telnet_port: ${FLUIDNC_TELNET:-23}
http_port: ${FLUIDNC_HTTP:-80}
machine_type: ${FLUIDNC_MACHINE:-plasma}
gcode_dir: $SIM_DIR/gcodes
backup_dir: $SIM_DIR/config/fluidnc_backups
socket: $SIM_DIR/comms/klippy.sock
CONF
    else
    # Machine config: the sample with the pty and data paths of this stack.
    # An existing machine.cfg (or an old printer.cfg, migrated by
    # scripts/migrate-unimo.sh) is kept; SIM_RESET_CONFIG=1 rewrites it.
    if [ ! -f "$SIM_DIR/config/machine.cfg" ] && [ -f "$SIM_DIR/config/printer.cfg" ] \
            && [ ! -L "$SIM_DIR/config/printer.cfg" ]; then
        cp -p "$SIM_DIR/config/printer.cfg" "$SIM_DIR/config/machine.cfg"
    fi
    if [ ! -f "$SIM_DIR/config/machine.cfg" ] || [ "${SIM_RESET_CONFIG:-0}" = 1 ]; then
        sed -e "s#^serial: /tmp/klipper_host_mcu\$#serial: $MCU_PTY#" \
            -e "s#^path: ~/printer_data/gcodes#path: $SIM_DIR/gcodes#" \
            "$SRC/config/$SAMPLE" > "$SIM_DIR/config/machine.cfg"
    fi
    # old name kept as a link for tools that still look for it
    if [ ! -L "$SIM_DIR/config/printer.cfg" ]; then
        [ -f "$SIM_DIR/config/printer.cfg" ] && mv "$SIM_DIR/config/printer.cfg" \
            "$SIM_DIR/config/printer.cfg.old"
        ln -s machine.cfg "$SIM_DIR/config/printer.cfg"
    fi
    if [ -n "$EXTRA_CFG" ]; then
        cp "$SRC/config/$EXTRA_CFG" "$SIM_DIR/config/"
    fi
    fi
    cat > "$SIM_DIR/config/moonraker.conf" <<CONF
[server]
host: 0.0.0.0
port: $API_PORT
klippy_uds_address: $SIM_DIR/comms/klippy.sock

[authorization]
trusted_clients:
    127.0.0.0/8
    10.0.0.0/8
    172.16.0.0/12
    192.168.0.0/16
    ::1/128
cors_domains:
    *://localhost:*

[file_manager]
enable_object_processing: True

[history]

[machine]
provider: none
validate_service: False
CONF
    STUDIO_APP="$SRC/studio/app"
    STUDIO_BRAND="$SRC/branding"
    if [ "$MACHINE" = vm ] && [ -f "${STUDIO_DIR:-}/release_info.json" ]; then
        # Studio of the release (scripts/build-studio-release.sh)
        STUDIO_APP="$STUDIO_DIR"
        STUDIO_BRAND="$STUDIO_DIR/branding"
    fi
    if [ "$MACHINE" = board ]; then
        STUDIO_DIR="${STUDIO_DIR:-$HOME/unimo-studio}"
        if [ -f "$STUDIO_DIR/release_info.json" ]; then
            STUDIO_APP="$STUDIO_DIR"
            STUDIO_BRAND="$STUDIO_DIR/branding"
            cat >> "$SIM_DIR/config/moonraker.conf" <<CONF

[update_manager]
enable_auto_refresh: False
enable_system_updates: False

[update_manager unimo-studio]
type: web
channel: beta
repo: lukaskoprivnak-a11y/unified-machine-control
path: $STUDIO_DIR
CONF
        fi
    fi
    # Components of this repository linked into the API checkout
    # (scripts/install-link-components.sh) are enabled here as well
    for f in "$SRC"/link/components/*.py; do
        name=$(basename "$f" .py)
        if [ -e "$SIM_API_DIR/moonraker/components/$name.py" ]; then
            printf '\n[%s]\n' "$name" >> "$SIM_DIR/config/moonraker.conf"
            # Short admin timeout for the role tests
            if [ "$name" = studio_access ] && [ -n "$SIM_ADMIN_TIMEOUT" ]; then
                echo "admin_timeout: $SIM_ADMIN_TIMEOUT" \
                    >> "$SIM_DIR/config/moonraker.conf"
            fi
            # A simulated stack never really shuts the computer down
            if [ "$name" = studio_power ]; then
                echo "simulate: True" >> "$SIM_DIR/config/moonraker.conf"
            fi
            # Interface update of the test instance: its own runner
            if [ "$name" = unimo_update ] && [ "$MACHINE" = vm ]; then
                printf '%s\n' \
                    "runner: $(cd "$(dirname "$0")" && pwd)/vm-update-runner.sh" \
                    "launcher: setsid" "repo_path: $SRC" \
                    "data_path: $SIM_DIR" >> "$SIM_DIR/config/moonraker.conf"
            fi
            # The emulator serves its HTTP on its own port
            if [ "$name" = studio_setup ] && [ "$MACHINE" = fluidnc ]; then
                echo "fluidnc_http_port: ${SIM_FLUIDNC_HTTP:-8088}" \
                    >> "$SIM_DIR/config/moonraker.conf"
            fi
        fi
    done
    : > "$PIDS"
    # Real-time priority when allowed (faster steps), plain otherwise
    local rt=""
    if [ "$(ulimit -r)" != "0" ]; then rt="-r"; fi
    if [ "$MACHINE" = fluidnc ]; then
        start_bg emulator "$SIM_DIR/logs/emulator.log" python3 \
            "$SRC/link/fluidnc/emulator.py" \
            --telnet "${SIM_FLUIDNC_TELNET:-2323}" \
            --http "${SIM_FLUIDNC_HTTP:-8088}"
        sleep 0.5
    fi
    if [ "$MACHINE" = fluidnc ] || [ "$MACHINE" = board ]; then
        start_bg bridge "$SIM_DIR/logs/bridge.out" python3 \
            "$SRC/link/fluidnc/bridge.py" -c "$SIM_DIR/config/fluidnc.cfg" \
            -l "$SIM_DIR/logs/bridge.log"
        for i in $(seq 20); do
            [ -e "$SIM_DIR/comms/klippy.sock" ] && break; sleep 0.2
        done
    else
    start_bg mcu "$SIM_DIR/logs/mcu.log" "$SIM_MCU_ELF" $rt -I "$MCU_PTY"
    for i in $(seq 20); do [ -e "$MCU_PTY" ] && break; sleep 0.2; done
    start_bg klippy "$SIM_DIR/logs/klippy.out" "$SIM_PY_ENV/bin/python" \
        "$SRC/klippy/klippy.py" "$SIM_DIR/config/machine.cfg" \
        -l "$SIM_DIR/logs/klippy.log" -a "$SIM_DIR/comms/klippy.sock"
    fi
    start_bg api "$SIM_DIR/logs/api.out" "$SIM_API_ENV/bin/python" \
        "$SIM_API_DIR/moonraker/moonraker.py" -d "$SIM_DIR"
    start_bg web "$SIM_DIR/logs/web.log" "$SIM_API_ENV/bin/python" \
        "$SRC/scripts/studio_dev_proxy.py" "$STUDIO_APP" \
        "$STUDIO_BRAND" "127.0.0.1:$API_PORT" "$WEB_PORT"
    echo "Started: http://$(hostname -I | awk '{print $1}'):$WEB_PORT/studio/"
}

do_stop() {
    [ -s "$PIDS" ] || { echo "Not running"; return; }
    # Only the processes this script started
    while read -r name pid; do
        kill "$pid" 2> /dev/null && echo "stopped $name ($pid)" || true
    done < "$PIDS"
    : > "$PIDS"
}

do_status() {
    [ -s "$PIDS" ] || { echo "Not running"; return; }
    while read -r name pid; do
        if kill -0 "$pid" 2> /dev/null; then echo "$name $pid running"
        else echo "$name $pid NOT running"; fi
    done < "$PIDS"
}

case "$1" in
    start) do_start ;;
    stop) do_stop ;;
    status) do_status ;;
    *) echo "Usage: $0 printer|mill|fluidnc|board|vm start|stop|status"
       exit 2 ;;
esac
