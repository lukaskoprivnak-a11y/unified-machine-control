#!/bin/bash
# System packages of the CI: kept in the cache, slow downloads broken off
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
#   scripts/ci-apt.sh <folder for the .deb files> <package>...
#
# The .deb files stay in the folder (cached by the workflow). When all of
# them are there, nothing is downloaded. Otherwise they are fetched from
# the first mirror; a download slower than MIN_KB per WINDOW seconds is
# broken off and goes on from the next mirror. The files already there
# (also half of a file) are kept.
#
# DOWNLOAD_ONLY=1 stops before the installation (needs no root).
set -euo pipefail

DEBS="$(realpath -m "$1")"; shift
PKGS=("$@")
. /etc/os-release
MIRRORS="${MIRRORS:-http://azure.archive.ubuntu.com/ubuntu
    http://archive.ubuntu.com/ubuntu
    http://mirrors.edge.kernel.org/ubuntu}"
SUITES="${SUITES:-$VERSION_CODENAME $VERSION_CODENAME-updates $VERSION_CODENAME-security}"
COMPONENTS="${COMPONENTS:-main universe}"
KEYRING="${KEYRING:-/usr/share/keyrings/ubuntu-archive-keyring.gpg}"
WINDOW="${WINDOW:-30}"          # [s]
MIN_KB="${MIN_KB:-10000}"       # in one window; about 330 kB/s
ROUNDS="${ROUNDS:-3}"           # over all mirrors
DONE="$DEBS/complete"           # list of packages the folder is good for

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$DEBS/partial" "$WORK/parts"
# A copy: apt locks the folder of the status file, only root may do that
cp /var/lib/dpkg/status "$WORK/status"

say() { echo "ci-apt: $*"; }

# Installs the .deb files of the folder. Without lists and sources apt has
# nothing to download from (--no-download refuses local files as well)
install_debs() {
    mkdir -p "$WORK/none/partial"
    sudo apt-get -y --no-install-recommends \
        -o Dir::Etc::sourcelist=/dev/null \
        -o Dir::Etc::sourceparts="$WORK/parts" \
        -o Dir::State::lists="$WORK/none" \
        install "$DEBS"/*.deb && installed
}

# All packages, also those that were on the system already
installed() {
    dpkg-query -W -f '${Package} ${Version} ${db:Status-Status}\n' \
        "${PKGS[@]}" > "$WORK/installed" || return 1
    cat "$WORK/installed"
    ! grep -qv ' installed$' "$WORK/installed"
}

# Last resort: apt of the system fetches whatever is missing
install_from_net() {
    say "installation from the folder failed, asking the network"
    sudo apt-get update
    sudo apt-get -y --no-install-recommends -o Acquire::Retries=3 \
        -o Acquire::http::Timeout=20 install "${PKGS[@]}"
    installed
}

size() {        # [kB]; files of apt come and go meanwhile
    { du -sk "$DEBS" "$WORK" 2> /dev/null || true; } \
        | awk '{s+=$1} END {print s}'
}

# Runs a command, but breaks it off when the files grow too slowly
watched() {
    "$@" &
    local pid=$! last now i
    last=$(size)
    while :; do
        for ((i = 0; i < WINDOW; i++)); do
            kill -0 $pid 2> /dev/null || { wait $pid; return; }
            sleep 1
        done
        now=$(size)
        say "$((now - last)) kB in $WINDOW s"
        if [ $((now - last)) -lt "$MIN_KB" ]; then
            say "too slow, broken off"
            kill $pid 2> /dev/null || true
            wait $pid || true
            return 1
        fi
        last=$now
    done
}

# apt with its own lists and one mirror, no root needed. exec: the kill
# of watched must reach apt itself; everywhere else in a subshell
mirror_apt() {
    local n=$1; shift
    exec apt-get -q -o Dir::Etc::sourcelist="$WORK/$n.list" \
        -o Dir::Etc::sourceparts="$WORK/parts" \
        -o Dir::State::lists="$WORK/lists$n" \
        -o Dir::State::status="$WORK/status" \
        -o Dir::Cache::archives="$DEBS" \
        -o Dir::Cache::pkgcache="$WORK/pkg$n.bin" \
        -o Dir::Cache::srcpkgcache="$WORK/srcpkg$n.bin" \
        -o APT::Sandbox::User="$(id -un)" -o Acquire::Languages=none \
        -o Acquire::Retries=2 -o Acquire::http::Timeout=20 "$@"
}

download() {
    local round n m s
    for ((round = 1; round <= ROUNDS; round++)); do
        n=0
        for m in $MIRRORS; do
            n=$((n + 1))
            say "round $round, $m"
            if [ ! -e "$WORK/ok$n" ]; then
                mkdir -p "$WORK/lists$n/partial"
                for s in $SUITES; do
                    echo "deb [signed-by=$KEYRING] $m $s $COMPONENTS"
                done > "$WORK/$n.list"
                watched mirror_apt $n update --error-on=any || continue
                touch "$WORK/ok$n"
            fi
            watched mirror_apt $n -y --no-install-recommends \
                --download-only install "${PKGS[@]}" || continue
            (mirror_apt $n autoclean)    # old versions
            return 0
        done
    done
    say "no mirror delivered the packages"
    return 1
}

if [ "$(cat "$DONE" 2> /dev/null)" = "${PKGS[*]}" ]; then
    say "all packages are in the cache"
    [ -z "${DOWNLOAD_ONLY:-}" ] || exit 0
    if install_debs; then exit 0; fi
    # e.g. a new image of the runner with newer packages
    say "the cached packages do not fit, asking the mirrors"
fi
rm -f "$DONE"
download
echo "${PKGS[*]}" > "$DONE"
rm -rf "$DEBS/partial" "$DEBS/lock"
[ -n "${DOWNLOAD_ONLY:-}" ] || install_debs || install_from_net
