#!/bin/bash
# Update Unimo to a release tag, or go back to the previous one
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Started by the interface (link/components/unimo_update.py), detached,
# because the installer restarts the API server that started it.
#   scripts/unimo-update.sh <tag>        update to a release
#   scripts/unimo-update.sh --rollback   back to the version before the
#                                        last update (config restored)
# Prints "PROGRESS <percent> <text>" lines and keeps state.json in
# $UNIMO_UPDATE_STATE (default ~/printer_data/unimo_update).
# Steps: backup of the configuration and of the version, fetch of the tag,
# the installer (scripts/install-unimo.sh, idempotent: files are migrated
# with a backup, services restarted), check that the core is up.
# It never flashes a board and never moves a machine.
set -u

REPO="${UNIMO_UPDATE_REPO:-$(cd "$(dirname "$0")/.." && pwd)}"
STATE="${UNIMO_UPDATE_STATE:-$HOME/printer_data/unimo_update}"
DATA="${UNIMO_DATA:-$HOME/printer_data}"
API="${UNIMO_API_URL:-http://127.0.0.1:7125}"
mkdir -p "${STATE}"

st() {   # key=value ... -> state.json
    python3 - "${STATE}/state.json" "$@" <<'PY'
import json, sys, time
p = sys.argv[1]
try:
    d = json.load(open(p))
except Exception:
    d = {}
for kv in sys.argv[2:]:
    k, _, v = kv.partition('=')
    d[k] = int(v) if k in ('percent', 'pid') else v
d['updated'] = time.time()
json.dump(d, open(p + '.tmp', 'w'))
import os
os.replace(p + '.tmp', p)
PY
}
prog() { echo "PROGRESS $1 $2"; st "percent=$1" "phase=$2" "pid=$$"; }
fail() {
    echo "FAILED: $*"
    st "state=failed" "message=$*" "finished=$(date +%s)"
    exit 1
}

MODE=update; TAG="${1:-}"
[ -n "${TAG}" ] || fail "no version given"
if [ "${TAG}" = "--rollback" ]; then
    MODE=rollback
    TAG=$(python3 -c "import json;print(json.load(open('${STATE}/state.json')).get('prev',''))" 2>/dev/null)
    [ -n "${TAG}" ] || fail "no previous version known"
fi

cd "${REPO}" || fail "repository ${REPO} not found"
PREV=$(git describe --tags --abbrev=0 2>/dev/null || true)
st "state=running" "kind=${MODE}" "tag=${TAG}" "pid=$$" "message="

# the FluidNC bridge install is not updated from here
if [ -f "${DATA}/config/fluidnc.cfg" ] && [ ! -e "${DATA}/config/machine.cfg" ] \
        && [ ! -e "${DATA}/config/printer.cfg" ]; then
    fail "installation with the FluidNC backend: update it with install-unimo.sh --backend fluidnc"
fi

# 1. refuse with local changes in tracked files
prog 3 "Kontrola"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    fail "the checkout has local changes (git status), nothing was changed"
fi

# 2. backup of configuration and version
prog 10 "Záloha"
TS=$(date +%Y%m%d-%H%M%S)
BK="${DATA}/update-backups/${TS}-${PREV:-unknown}"
mkdir -p "${BK}" || fail "cannot create ${BK}"
tar -C "${DATA}" -czf "${BK}/config.tgz" config 2> /dev/null \
    || fail "backup of the configuration failed"
git rev-parse HEAD > "${BK}/commit.txt"
echo "${PREV}" > "${BK}/tag.txt"
st "backup=${BK}"
[ "${MODE}" = update ] && st "prev=${PREV}"

# 3. in a rollback the migration of the last update is undone first
if [ "${MODE}" = rollback ]; then
    prog 20 "Návrat konfigurácie"
    UNDO=$(ls -1dt "${DATA}"/migration-backup-*/UNDO.sh 2> /dev/null | head -n1)
    if [ -n "${UNDO}" ]; then
        bash "${UNDO}" || fail "UNDO.sh failed (${UNDO})"
    fi
fi

# 4. fetch and checkout
prog 25 "Sťahovanie ${TAG}"
git tag -d "${TAG}" > /dev/null 2>&1 || true
git fetch --depth 1 origin tag "${TAG}" || fail "download of ${TAG} failed"
KIOSK_CHANGED=n
if [ -n "${PREV}" ] && ! git diff --quiet "${PREV}" "${TAG}" -- \
        scripts/install-kiosk.sh 2> /dev/null; then
    KIOSK_CHANGED=y
fi
git checkout -q "${TAG}" || fail "checkout of ${TAG} failed"

# 5. installer (without the kiosk step: the monitor settings stay as the
# user has them, unless the kiosk script itself changed and the options
# of the first install are known)
prog 35 "Inštalácia"
ARGS="--no-kiosk"
KARGS="${HOME}/.config/unimo/kiosk-args"
if [ "${KIOSK_CHANGED}" = y ] && [ -f "${KARGS}" ] \
        && systemctl list-unit-files 2> /dev/null | grep -q kiosk; then
    # shellcheck disable=SC2046
    ARGS="--kiosk $(cat "${KARGS}")"
fi
N=0
"${REPO}/scripts/install-unimo.sh" ${ARGS} 2>&1 | while IFS= read -r line; do
    echo "${line}"
    case "${line}" in
        "### "*)
            N=$((N + 1))
            P=$((35 + N * 5)); [ "${P}" -gt 90 ] && P=90
            prog "${P}" "${line#\#\#\# }";;
    esac
done
RC=${PIPESTATUS[0]}
[ "${RC}" = 0 ] || fail "the installer failed (code ${RC}), see update.log; use Vrátiť na predošlú verziu"

# 6. check that the core and the API server are up
prog 93 "Kontrola"
OK=n
for i in $(seq 1 40); do
    if curl -fsS "${API}/printer/info" 2> /dev/null | grep -q '"state": *"ready"'; then
        OK=y; break
    fi
    sleep 3
done
NOTE=""
if [ "${OK}" != y ]; then
    NOTE="the core is not ready yet (check the machine, it may be waiting for a board)"
fi
[ "${KIOSK_CHANGED}" = y ] && [ "${ARGS}" = "--no-kiosk" ] \
    && NOTE="${NOTE} The kiosk script changed: run install-kiosk.sh once."
[ "${MODE}" = rollback ] && st "prev="
prog 100 "Hotovo"
st "state=done" "message=${NOTE}" "finished=$(date +%s)"
echo "DONE ${TAG}"
