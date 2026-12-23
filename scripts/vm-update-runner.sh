#!/bin/bash
# Runner of the interface update (unimo_update component) for the test
# instance of the VM (Studio on :8084): the same contract as
# scripts/unimo-update.sh, the work is done by scripts/update-vm-studio.sh
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#   scripts/vm-update-runner.sh <tag> | --rollback
set -u
DEV="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$HOME/${VM_PREFIX:-unimo-vm}-data"
STATE="${UNIMO_UPDATE_STATE:-$DATA/unimo_update}"
mkdir -p "$STATE"

st() {
    python3 - "$STATE/state.json" "$@" <<'PY'
import json, os, sys, time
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
os.replace(p + '.tmp', p)
PY
}
prog() { echo "PROGRESS $1 $2"; st "percent=$1" "phase=$2" "pid=$$"; }
fail() { echo "FAILED: $*"; st "state=failed" "message=$*" "finished=$(date +%s)"; exit 1; }

TAG="${1:-}"; MODE=update
[ -n "$TAG" ] || fail "no version given"
CUR=$(cat "$DATA/installed-tag" 2> /dev/null || true)
if [ "$TAG" = "--rollback" ]; then
    MODE=rollback
    # chosen by the server (never a test version)
    TAG=$(python3 -c "import json;print(json.load(open('$STATE/state.json')).get('prev',''))" 2> /dev/null)
    [ -n "$TAG" ] || fail "no previous version known"
fi
st "state=running" "kind=$MODE" "tag=$TAG" "pid=$$" "message="
prog 5 "Záloha"
BK="$DATA/update-backups/$(date +%Y%m%d-%H%M%S)-${CUR:-unknown}"
mkdir -p "$BK" && tar -C "$DATA" -czf "$BK/config.tgz" config \
    || fail "backup of the configuration failed"
echo "$CUR" > "$BK/tag.txt"
case "$MODE$CUR" in
    update*-*) st "prev_for=";;
    rollback*) ;;
    *) st "prev=$CUR";;
esac

N=0
"$DEV/scripts/update-vm-studio.sh" "$TAG" 2>&1 | while IFS= read -r line; do
    echo "$line"
    case "$line" in
        "### "*) N=$((N + 1)); P=$((10 + N * 10)); [ "$P" -gt 95 ] && P=95
               prog "$P" "${line#\#\#\# }";;
    esac
done
RC=${PIPESTATUS[0]}
[ "$RC" = 0 ] || fail "update-vm-studio.sh failed (code $RC), see update.log"
[ "$MODE" = rollback ] && st "prev="
prog 100 "Hotovo"
st "state=done" "message=" "finished=$(date +%s)"
echo "DONE $TAG"
