#!/bin/bash
# One command install of Unimo on Raspberry Pi OS Lite 64-bit (Bookworm)
# or Debian 12/13: fetches the repository and runs scripts/install-unimo.sh.
#
# Usage (as the normal user, with sudo rights):
#   curl -fsSL https://raw.githubusercontent.com/lukaskoprivnak-a11y/unified-machine-control/main/scripts/get-unimo.sh | bash
# Options after "bash -s --" go to install-unimo.sh, e.g.
#   ... | bash -s -- --cm4 --static-ip 192.168.1.50/24 --gateway 192.168.1.1
# Environment:
#   UNIMO_REF   branch (e.g. main) or tag (e.g. v0.3.0) to install (default: the latest release,
#               pre-releases included)
#   UNIMO_DIR   where to clone it (default ~/unified-machine-control)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
set -eu
REPO_URL="${UNIMO_REPO_URL:-https://github.com/lukaskoprivnak-a11y/unified-machine-control}"
DIR="${UNIMO_DIR:-$HOME/unified-machine-control}"
say() { printf '\n### %s\n' "$*"; }

if [ "$(id -u)" -eq 0 ]; then
    echo "Run as the normal user (with sudo), not as root."; exit 1
fi
if [ ! -f /etc/debian_version ]; then
    echo "Only Raspberry Pi OS / Debian is supported."; exit 1
fi
case "$(uname -m)" in
    aarch64|x86_64) ;;
    *) echo "A 64-bit system is needed (found $(uname -m))."; exit 1;;
esac
say "Checking the system"
echo "  $(. /etc/os-release && echo "${PRETTY_NAME}"), $(uname -m)," \
     "$(awk '/^MemTotal:/ {print int($2 / 1024)}' /proc/meminfo) MB RAM"
FREE_MB=$(df -Pm "$HOME" | awk 'NR == 2 {print $4}')
if [ "${FREE_MB}" -lt 3000 ]; then
    echo "  Less than 3 GB free on the disk (${FREE_MB} MB)."; exit 1
fi
if ! curl -fsI https://github.com > /dev/null; then
    echo "  No internet connection (github.com is not reachable)."; exit 1
fi

say "Preparing"
sudo apt-get update
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y git curl ca-certificates

REF="${UNIMO_REF:-}"
if [ -z "${REF}" ]; then
    # Latest release including pre-releases (the API lists newest first)
    API=${REPO_URL/https:\/\/github.com/https:\/\/api.github.com\/repos}
    REF=$(curl -fsSL "${API}/releases?per_page=1" \
          | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' \
          | head -n1)
    REF=${REF:-main}
fi
say "Fetching ${REF}"
if [ -d "${DIR}/.git" ]; then
    git -C "${DIR}" fetch --depth 1 origin "${REF}"
    git -C "${DIR}" checkout -q FETCH_HEAD
    # keep the tag name (the installer writes it into Studio's version)
    git -C "${DIR}" fetch --depth 1 origin \
        "refs/tags/${REF}:refs/tags/${REF}" 2>/dev/null || true
else
    git clone --depth 1 --branch "${REF}" "${REPO_URL}" "${DIR}"
fi

say "Installing (this takes 10 to 30 minutes on a Raspberry Pi)"
"${DIR}/scripts/install-unimo.sh" "$@"

IP=$(hostname -I 2> /dev/null | awk '{print $1}')
say "Unimo is installed"
echo "  Open in a browser on the same network:  http://${IP:-<ip address>}/"
echo "  (or http://$(hostname).local/ when your network resolves it)"
echo "  The setup wizard opens on the first visit."
