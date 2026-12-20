#!/bin/bash
# Update the always current test instance of the VM (Studio on :8084)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# One command that puts a release of Unimo on the test VM, the same
# release a Raspberry Pi gets (git fetch of the tag, then the stack of
# that tag): Unimo Core (klippy + a simulated Manta M8P v2 plasma table,
# no real board), the API server with the components of the tag and
# Unimo Studio built from the tag with scripts/build-studio-release.sh.
# It never touches a real board and never moves a machine.
#
#   scripts/update-vm-studio.sh [latest|<tag>]   update (default: latest
#                                                release, pre-releases too)
#   scripts/update-vm-studio.sh rollback         back to the previous tag
#   scripts/update-vm-studio.sh status|start|stop
#
# Folders (all outside the development checkout, nothing is deleted):
#   ~/unimo-vm-src      git worktree of the installed tag (detached)
#   ~/unimo-vm-studio   unpacked unimo-studio.zip of that tag
#                       (~/unimo-vm-studio.prev = the previous one)
#   ~/unimo-vm-api      copy of the API server with the tag's components
#   ~/unimo-vm-build    simulated MCU built from the tag
#   ~/unimo-vm-data     data of the instance (users, history, printer.cfg)
# Environment: VM_PORT (default 8084).
set -eu
DEV="$(cd "$(dirname "$0")/.." && pwd)"
# VM_PREFIX makes a twin instance (own folders, VM_PORT, VM_API_PORT) for
# tests that must not touch the real one, e.g. the update from the interface
PFX="${VM_PREFIX:-unimo-vm}"
export VM_PREFIX="$PFX"
SRC_DIR="$HOME/$PFX-src"
STUDIO="$HOME/$PFX-studio"
API="$HOME/$PFX-api"
BUILD="$HOME/$PFX-build"
DATA="$HOME/$PFX-data"
TAGFILE="$DATA/installed-tag"
PREVFILE="$DATA/previous-tag"
PORT="${VM_PORT:-8084}"
STACK="$DEV/scripts/sim-machine-stack.sh"
say() { printf '\n### %s\n' "$*"; }

stack() {
    SIM_SRC="$SRC_DIR" SIM_MCU_ELF="$BUILD/out-linux/klipper.elf" \
    SIM_API_DIR="$API" STUDIO_DIR="$STUDIO" SIM_DIR="$DATA" \
    SIM_PTY_TAG="$PFX" SIM_WEB_PORT="$PORT" \
    SIM_API_PORT="${VM_API_PORT:-}" "$STACK" vm "$1"
}

installed() { cat "$TAGFILE" 2> /dev/null || echo "-"; }

show_status() {
    echo "Installed tag: $(installed)"
    stack status || true
    curl -fsS "http://127.0.0.1:$PORT/server/info" 2> /dev/null \
        | python3 -c 'import json,sys; r=json.load(sys.stdin)["result"]; print("Core state:", r["klippy_state"])' \
        || echo "API not answering on :$PORT"
    echo "Studio release: $(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$STUDIO/release_info.json" 2> /dev/null || echo -)"
    echo "Address: http://$(hostname -I | awk '{print $1}'):$PORT/studio/"
}

core_state() {
    curl -fsS "http://127.0.0.1:$PORT/server/info" 2> /dev/null \
        | python3 -c 'import json,sys; print(json.load(sys.stdin)["result"]["klippy_state"])' 2> /dev/null || true
}

verify() {
    local tag="$1" i state
    for i in $(seq 40); do
        state=$(core_state)
        [ "$state" = ready ] && break
        sleep 1
    done
    # The simulated MCU sometimes shuts down right after the start on the
    # slow VM ("Rescheduled timer in the past"): restart it once (the
    # simulated MCU only, never a real board)
    sleep 8
    if [ "$(core_state)" = shutdown ]; then
        echo "  simulated MCU shut down after the start, restarting it"
        curl -fsS -X POST "http://127.0.0.1:$PORT/printer/firmware_restart" > /dev/null
        sleep 6
        for i in $(seq 40); do
            state=$(core_state)
            [ "$state" = ready ] && break
            sleep 1
        done
    fi
    state=$(core_state)
    local studio_v core_v
    studio_v=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$STUDIO/release_info.json")
    core_v=$(curl -fsS "http://127.0.0.1:$PORT/printer/info" \
        | python3 -c 'import json,sys; print(json.load(sys.stdin)["result"]["software_version"])')
    echo "  Studio release: $studio_v"
    echo "  Core version:   $core_v"
    echo "  Core state:     ${state:-unknown}"
    curl -fsS "http://127.0.0.1:$PORT/studio/" > /dev/null \
        && echo "  Studio page:    served"
    [ "$state" = ready ] && [ "$studio_v" = "$tag" ] \
        && case "$core_v" in "$tag"*) true;; *) false;; esac \
        || { echo "VERIFICATION FAILED"; exit 1; }
    echo "OK: $tag"
}

case "${1:-latest}" in
    status) show_status; exit 0;;
    stop) stack stop; exit 0;;
    start) stack start; verify "$(installed)"; exit 0;;
    rollback)
        [ -s "$PREVFILE" ] || { echo "No previous tag recorded"; exit 1; }
        TARGET=$(cat "$PREVFILE");;
    latest) TARGET="";;
    *) TARGET="$1";;
esac

cd "$DEV"
say "Fetching tags"
git fetch --tags --quiet origin
if [ -z "${TARGET:-}" ]; then
    TARGET=$(gh release list --limit 1 --json tagName -q '.[0].tagName')
fi
[ -n "$TARGET" ] || { echo "No release found"; exit 1; }
git rev-parse -q --verify "refs/tags/$TARGET" > /dev/null \
    || { echo "Unknown tag: $TARGET"; exit 1; }
CURRENT=$(installed)
say "Installing $TARGET (now: $CURRENT)"

say "Stopping the instance"
stack stop || true

say "Checkout of $TARGET in $SRC_DIR"
if [ -d "$SRC_DIR/.git" ] || [ -f "$SRC_DIR/.git" ]; then
    git -C "$SRC_DIR" checkout --quiet --detach "$TARGET"
else
    git worktree add --detach "$SRC_DIR" "$TARGET"
fi
git -C "$SRC_DIR" clean -fdxq -e out -- . 2> /dev/null || true

say "Python environment of the core"
"$HOME/klippy-env/bin/pip" install -q -r "$SRC_DIR/scripts/klippy-requirements.txt"

say "Simulated MCU of the tag"
mkdir -p "$BUILD"
make -C "$SRC_DIR" -s KCONFIG_CONFIG="$HOME/printer_data/build/linux.config" \
    OUT="$BUILD/out-linux/" > "$BUILD/make.log" 2>&1 \
    || { tail -20 "$BUILD/make.log"; exit 1; }

say "API server with the components of the tag"
if [ ! -d "$API" ]; then cp -a "$HOME/moonraker" "$API"; fi
"$SRC_DIR/scripts/install-link-components.sh" "$API" /dev/null

say "Studio of the tag"
TMP=$(mktemp -d)
"$SRC_DIR/scripts/build-studio-release.sh" "$TARGET" "$TMP" > /dev/null
rm -rf "$STUDIO.prev"
[ -d "$STUDIO" ] && mv "$STUDIO" "$STUDIO.prev"
mkdir -p "$STUDIO"
python3 -c 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' \
    "$TMP/unimo-studio.zip" "$STUDIO"
rm -rf "$TMP"

say "Starting"
mkdir -p "$DATA"
if [ "$CURRENT" != "$TARGET" ] && [ "$CURRENT" != "-" ]; then
    echo "$CURRENT" > "$PREVFILE"
fi
echo "$TARGET" > "$TAGFILE"
stack start
say "Verification"
verify "$TARGET"
show_status
