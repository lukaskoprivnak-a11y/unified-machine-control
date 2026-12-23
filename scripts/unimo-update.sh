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

# Run from a copy: the checkout below replaces this very file, and bash
# reads a script while it runs
if [ -z "${UNIMO_UPDATE_COPY:-}" ]; then
    _real_repo="${UNIMO_UPDATE_REPO:-$(cd "$(dirname "$0")/.." && pwd)}"
    _copy=$(mktemp /tmp/unimo-update.XXXXXX) && cp "$0" "${_copy}" \
        && UNIMO_UPDATE_COPY=1 UNIMO_UPDATE_REPO="${_real_repo}" \
           exec bash "${_copy}" "$@"
fi
[ -n "${UNIMO_UPDATE_COPY:-}" ] && trap 'rm -f "$0"' EXIT

REPO="${UNIMO_UPDATE_REPO:-$(cd "$(dirname "$0")/.." && pwd)}"
STATE="${UNIMO_UPDATE_STATE:-$HOME/printer_data/unimo_update}"
DATA="${UNIMO_DATA:-$HOME/printer_data}"
API="${UNIMO_API_URL:-http://127.0.0.1:7125}"
mkdir -p "${STATE}"
# started by the root helper (own systemd unit): keep the log in the state folder
if [ -n "${UNIMO_UPDATE_SELF_LOG:-}" ]; then
    exec >> "${STATE}/update.log" 2>&1
fi
HELPER="${UNIMO_ROOT_HELPER:-/usr/local/lib/unimo/unimo-root-helper}"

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
# Names of the installer steps (this version's file, read before the
# checkout replaces it; missing in the test repositories)
phase_text() { echo "$1"; }
[ ! -f "${REPO}/scripts/update-phases.sh" ] || . "${REPO}/scripts/update-phases.sh"
prog() { echo "PROGRESS $1 $2"; st "percent=$1" "phase=$2" "pid=$$"; }
fail() {
    echo "FAILED: $*"
    st "state=failed" "message=$*" "finished=$(date +%s)"
    exit 1
}

MODE=update; TAG="${1:-}"
[ -n "${TAG}" ] || fail "nebola zadaná verzia || no version given"
if [ "${TAG}" = "--rollback" ]; then
    MODE=rollback
    TAG=$(python3 -c "import json;print(json.load(open('${STATE}/state.json')).get('prev',''))" 2>/dev/null)
    [ -n "${TAG}" ] || fail "nie je známa predošlá verzia || no previous version known"
fi

cd "${REPO}" || fail "repozitár ${REPO} sa nenašiel || repository ${REPO} not found"
PREV=$(git describe --tags --abbrev=0 2>/dev/null || true)
# backup folder of the last run (made right before its installer started)
LAST_BK=$(python3 -c "import json;print(json.load(open('${STATE}/state.json')).get('backup',''))" 2>/dev/null || true)
st "state=running" "kind=${MODE}" "tag=${TAG}" "pid=$$" "message="

# the FluidNC bridge install is not updated from here
if [ -f "${DATA}/config/fluidnc.cfg" ] && [ ! -e "${DATA}/config/machine.cfg" ] \
        && [ ! -e "${DATA}/config/printer.cfg" ]; then
    fail "inštalácia s backendom FluidNC sa aktualizuje príkazom install-unimo.sh --backend fluidnc || installation with the FluidNC backend: update it with install-unimo.sh --backend fluidnc"
fi

# 1. refuse with local changes in tracked files, and without the root
# helper (the update restarts services: that needs root, and a password
# cannot be typed here). Nothing is changed before this check.
prog 3 "Kontrola || Check"
if [ -z "${UNIMO_SKIP_HELPER_CHECK:-}" ]; then
    if [ ! -x "${HELPER}" ] || ! sudo -n "${HELPER}" check > /dev/null 2>&1; then
        fail "chýba pomocník na root kroky alebo sudo pýta heslo; nič sa nezmenilo. Spusti raz na stroji: cd ${REPO} && ./scripts/install-unimo.sh --no-kiosk (vypýta heslo a pomocníka nainštaluje) || the root helper is missing or sudo wants a password; nothing was changed. Run once on the machine: cd ${REPO} && ./scripts/install-unimo.sh --no-kiosk"
    fi
fi
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    fail "repozitár má lokálne zmeny (git status), nič sa nezmenilo || the checkout has local changes (git status), nothing was changed"
fi

# 2. backup of configuration and version
prog 10 "Záloha || Backup"
TS=$(date +%Y%m%d-%H%M%S)
BK="${DATA}/update-backups/${TS}-${PREV:-unknown}"
mkdir -p "${BK}" || fail "nedá sa vytvoriť ${BK} || cannot create ${BK}"
tar -C "${DATA}" -czf "${BK}/config.tgz" config 2> /dev/null \
    || fail "záloha konfigurácie zlyhala || backup of the configuration failed"
# work log (SQLite): a consistent snapshot; a failure does not stop the update
if [ -f "${DATA}/unimo_history/history.sqlite3" ]; then
    python3 - "${DATA}/unimo_history/history.sqlite3" "${BK}/history.sqlite3" \
        <<'PY' || echo "history snapshot failed (the update goes on)"
import sqlite3, sys
src = sqlite3.connect(sys.argv[1])
dst = sqlite3.connect(sys.argv[2])
src.backup(dst)
dst.close()
src.close()
PY
fi
git rev-parse HEAD > "${BK}/commit.txt"
echo "${PREV}" > "${BK}/tag.txt"
st "backup=${BK}"
# (the same version again, e.g. after a failed run: the way back stays; a
# test version is never the way back: the stable one before it stays)
if [ "${MODE}" = update ] && [ "${PREV}" != "${TAG}" ]; then
    case "${PREV}" in
        *-*) st "prev_for=";;
        *) st "prev=${PREV}" "prev_for=${TAG}";;
    esac
fi

# 3. in a rollback the migration of the last update is undone first. Only
# the one that update made: an older one (e.g. printer.cfg -> machine.cfg of
# an earlier version) belongs to the version we go back to as well
if [ "${MODE}" = rollback ]; then
    prog 20 "Návrat konfigurácie || Restoring the configuration"
    UNDO=$(ls -1dt "${DATA}"/migration-backup-*/UNDO.sh 2> /dev/null | head -n1)
    if [ -n "${UNDO}" ] && [ -n "${LAST_BK}" ] \
            && [ "${UNDO}" -nt "${LAST_BK}/tag.txt" ]; then
        bash "${UNDO}" || fail "UNDO.sh zlyhal (${UNDO}) || UNDO.sh failed (${UNDO})"
    fi
fi

# 4. fetch and checkout
prog 25 "Sťahovanie ${TAG} || Downloading ${TAG}"
git tag -d "${TAG}" > /dev/null 2>&1 || true
git fetch --depth 1 origin tag "${TAG}" || fail "stiahnutie ${TAG} zlyhalo || download of ${TAG} failed"
KIOSK_CHANGED=n
# (a machine without a kiosk, or with a removed one, is not told anything)
if [ -n "${PREV}" ] && ls "${HOME}"/.local/bin/*-kiosk > /dev/null 2>&1 && ! git diff --quiet "${PREV}" "${TAG}" -- \
        scripts/install-kiosk.sh 2> /dev/null; then
    KIOSK_CHANGED=y
fi
git checkout -q "${TAG}" || fail "prepnutie na ${TAG} zlyhalo || checkout of ${TAG} failed"

# 5. installer (without the kiosk step: the monitor settings stay as the
# user has them, unless the kiosk script itself changed and the options
# of the first install are known)
prog 35 "Inštalácia || Installing"
# (the kiosk needs root steps: from the interface it is never touched)
ARGS="--no-kiosk"
N=0
NEEDS="${STATE}/needs-root.txt"
rm -f "${NEEDS}"
UNIMO_PHASES=1 "${REPO}/scripts/install-unimo.sh" ${ARGS} 2>&1 | while IFS= read -r line; do
    echo "${line}"
    case "${line}" in
        "UNIMO-NEEDS-ROOT: "*) echo "${line#UNIMO-NEEDS-ROOT: }" > "${NEEDS}";;
        "### "*)
            N=$((N + 1))
            P=$((35 + N * 5)); [ "${P}" -gt 90 ] && P=90
            prog "${P}" "$(phase_text "${line#\#\#\# }")";;
    esac
done
RC=${PIPESTATUS[0]}
if [ "${RC}" != 0 ]; then
    if [ -s "${NEEDS}" ]; then
        _n=$(cat "${NEEDS}")
        _sk="${_n%% || *}"; _en="${_n#* || }"
        [ "${_en}" = "${_n}" ] && _en="${_n}"
        fail "${_sk} (po oprave môžeš aktualizáciu dokončiť príkazom, alebo použiť Vrátiť na predošlú verziu) || ${_en} (after fixing it you can finish the update with the command, or use Roll back)"
    fi
    fail "inštalátor zlyhal (kód ${RC}), pozri update.log; použi Vrátiť na predošlú verziu || the installer failed (code ${RC}), see update.log"
fi

# 6. check that the core and the API server are up
prog 93 "Kontrola po inštalácii || Check after the installation"
OK=n
for i in $(seq 1 40); do
    if curl -fsS "${API}/printer/info" 2> /dev/null | grep -q '"state": *"ready"'; then
        OK=y; break
    fi
    sleep 3
done
NOTE_SK=""; NOTE_EN=""
if [ "${OK}" != y ]; then
    NOTE_SK="jadro ešte nie je pripravené (skontroluj stroj, možno čaká na dosku)."
    NOTE_EN="the core is not ready yet (check the machine, it may be waiting for a board)."
fi
if [ "${KIOSK_CHANGED}" = y ] && [ "${ARGS}" = "--no-kiosk" ]; then
    NOTE_SK="${NOTE_SK} Skript kiosku sa zmenil: spusti raz install-kiosk.sh."
    NOTE_EN="${NOTE_EN} The kiosk script changed: run install-kiosk.sh once."
fi
NOTE=""
[ -z "${NOTE_SK}" ] || NOTE="${NOTE_SK# } || ${NOTE_EN# }"
[ "${MODE}" = rollback ] && st "prev=" "prev_for=${TAG}"
prog 100 "Hotovo || Done"
st "state=done" "message=${NOTE}" "finished=$(date +%s)"
echo "DONE ${TAG}"
# Last step: restart the API server (this runner lives in its service, so
# the result is already written; the helper restarts it 3 s later). Needed
# so the new API components are loaded.
sudo -n "${HELPER}" restart link < /dev/null || echo "WARNING: API server not restarted (restart link failed)"
