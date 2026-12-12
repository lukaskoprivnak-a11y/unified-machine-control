#!/bin/bash
# Install the whole system (core, API server, web interface) on a clean
# Debian based system, first of all Raspberry Pi OS Lite 64-bit on a CM4.
#
# Copyright (C) 2026  LuKo
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Run as the normal user (with sudo rights) from a clone of this
# repository:
#   git clone <repo> ~/unified-machine-control
#   ~/unified-machine-control/scripts/install-unimo.sh [options]
#
# Options:
#   --config <file>     sample config for a new printer.cfg (default:
#                       sample-plasma-table-manta-m8p-v2.cfg); an existing
#                       printer.cfg is never overwritten
#   --cm4               Raspberry Pi CM4 on a Manta board: enable the USB
#                       host port (dtoverlay=dwc2,dr_mode=host), needed to
#                       reach the board's MCU
#   --static-ip <a/n>   fixed address via NetworkManager, e.g.
#                       192.168.1.50/24 (with --gateway, --dns)
#   --gateway <ip>      default gateway for --static-ip
#   --dns <ip>          DNS server for --static-ip (default: gateway)
#   --build-firmware    build the Manta M8P v2 firmware into out-manta/
#                       (never flashes it)
#   --no-start          install, but do not start the services
#   --dry-run           print what would be done, change nothing
#
# What it does (idempotent, safe to run again):
#   1. system packages (python venv, build tools, ARM toolchain,
#      dfu-util, nginx, git)
#   2. python environment ~/klippy-env for the core
#   3. ~/printer_data (config, logs, gcodes, comms), printer.cfg from a
#      sample, moonraker.conf
#   4. core service <name>-core.service (name from branding/branding.json)
#   5. API server (Moonraker, upstream) with its own installer, plus the
#      components of link/components (roles of the web interface)
#   6. web interface (Unimo Studio) served by nginx at http://<host>/
#   7. optional: CM4 USB, fixed IP, firmware build
# It never flashes firmware and never moves a machine.
set -eu

REPO=$(cd "$(dirname "$0")/.." && pwd)
DATA="${HOME}/printer_data"
PYENV="${HOME}/klippy-env"
MOONRAKER_DIR="${HOME}/moonraker"
MOONRAKER_URL="https://github.com/Arksine/moonraker.git"
SAMPLE="sample-plasma-table-manta-m8p-v2.cfg"
CM4=n; STATIC_IP=""; GATEWAY=""; DNS=""; FIRMWARE=n; START=y; DRY=n

usage() { sed -n '/^# Options:/,/^# What it does/p' "$0" | sed 's/^# \?//'; }

while [ $# -gt 0 ]; do
    case "$1" in
        --config) SAMPLE="$2"; shift;;
        --cm4) CM4=y;;
        --static-ip) STATIC_IP="$2"; shift;;
        --gateway) GATEWAY="$2"; shift;;
        --dns) DNS="$2"; shift;;
        --build-firmware) FIRMWARE=y;;
        --no-start) START=n;;
        --dry-run) DRY=y;;
        -h|--help) usage; exit 0;;
        *) echo "Unknown option: $1"; usage; exit 2;;
    esac
    shift
done

say() { printf '\n### %s\n' "$*"; }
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
    else
        sudo tee "$1" > /dev/null
    fi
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
USER_NAME=$(id -un)
echo "Installing ${NAME} from ${REPO} for user ${USER_NAME}"
[ "${DRY}" = y ] && echo "(dry run: nothing is changed)"

# --- 1. packages ----------------------------------------------------------
say "System packages"
PKGS="git python3 python3-venv python3-dev libffi-dev build-essential"
PKGS="${PKGS} libncurses-dev libusb-1.0-0 pkg-config"
PKGS="${PKGS} gcc-arm-none-eabi binutils-arm-none-eabi"
PKGS="${PKGS} libnewlib-arm-none-eabi dfu-util nginx"
run sudo apt-get update
# shellcheck disable=SC2086
run sudo DEBIAN_FRONTEND=noninteractive apt-get install -y ${PKGS}
# Serial access to the MCU (USB) for the service user
run sudo usermod -aG dialout,tty "${USER_NAME}"

# --- 2. python environment ------------------------------------------------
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

# --- 3. data folders and configs ------------------------------------------
say "Data folder ${DATA}"
for d in config logs gcodes comms database; do
    run mkdir -p "${DATA}/${d}"
done
if [ ! -f "${DATA}/config/printer.cfg" ]; then
    run cp "${REPO}/config/${SAMPLE}" "${DATA}/config/printer.cfg"
    echo "  printer.cfg from config/${SAMPLE} (edit [mcu] serial)"
else
    echo "  printer.cfg exists, left unchanged"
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
    echo "  moonraker.conf exists, left unchanged"
fi

# --- 4. core service ------------------------------------------------------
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
 ${DATA}/config/printer.cfg -l ${DATA}/logs/klippy.log \
 -I ${DATA}/comms/klippy.serial -a ${DATA}/comms/klippy.sock
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF
run sudo systemctl daemon-reload
run sudo systemctl enable "${CORE_SERVICE}.service"

# --- 5. API server --------------------------------------------------------
say "API server (Moonraker)"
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
    root ${REPO}/studio/app;
    index index.html;
    location /branding/ { alias ${REPO}/branding/; }
    location /studio/branding/ { alias ${REPO}/branding/; }
    location = /studio { return 301 /; }
    location /studio/ { return 301 /; }
    location / { try_files \$uri \$uri/ /index.html;
                 add_header Cache-Control "no-store"; }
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
run sudo ln -sf "/etc/nginx/sites-available/${NAME}" \
    "/etc/nginx/sites-enabled/${NAME}"
run sudo rm -f /etc/nginx/sites-enabled/default
# nginx (www-data) must be able to read the repository below $HOME
run chmod o+x "${HOME}"
if [ "${DRY}" = y ]; then
    echo "  [dry-run] sudo nginx -t"
else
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

# --- start ----------------------------------------------------------------
if [ "${START}" = y ]; then
    say "Starting services"
    run sudo systemctl restart "${CORE_SERVICE}.service"
    run sudo systemctl restart moonraker.service
    run sudo systemctl reload-or-restart nginx
fi

IP=$(hostname -I 2>/dev/null | awk '{print $1}')
say "Done"
echo "  Studio:   http://${IP:-<ip>}/"
echo "  config:   ${DATA}/config/printer.cfg"
echo "  logs:     ${DATA}/logs/"
echo "  services: ${CORE_SERVICE}, moonraker, nginx"
echo "  Log out and in again (group dialout) before using a USB MCU."
