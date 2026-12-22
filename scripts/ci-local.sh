#!/bin/bash
# Everything the CI checks that this computer can run, before a push
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Not covered here (needs the toolchains of scripts/ci-install.sh): the
# compile tests of the chips and the printer tests in Python 2. Uses the
# dictionaries
# of an earlier build (DICTDIR; rebuild them after a change in src/), a
# virtualenv with klippy- and tests-requirements.txt (PYTHON), the same for
# Python 2.7 (PYTHON2) and, for the
# browser test, PLAYWRIGHT_DIR and CHROME_PATH.
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${PYTHON:-$HOME/projekty/ci-env/bin/python}"
PY2="${PYTHON2:-$HOME/projekty/ci-py2/env/bin/python}"
DICT="${DICTDIR:-$HOME/projekty/ci-dict}"
step() { printf '\n=== %s\n' "$*"; }

step "Whitespace"
./scripts/check_whitespace.sh
step "Klippy tests"
"$PY" klippy/klippy.py --import-test
# GitHub runs the core in Python 2 as well, so a push is not checked
# without it (PYTHON2 = an environment with klippy-requirements.txt)
[ -x "$PY2" ] || { echo "no Python 2 at $PY2 (set PYTHON2)"; exit 1; }
"$PY2" -B klippy/klippy.py --import-test
have=()
for t in test/klippy/*.test; do
    missing=
    for d in $(sed -n 's/^DICTIONARY //p' "$t" | tr ' ' '\n' \
               | sed 's/.*=//'); do
        [ -f "$DICT/$d" ] || missing="$d"
    done
    if [ -n "$missing" ]; then echo "skipped $t (no $missing)"
    else have+=("$t"); fi
done
"$PY" scripts/test_klippy.py -d "$DICT" "${have[@]}" > /tmp/ci-local.$$ 2>&1 \
    || { tail -40 /tmp/ci-local.$$; exit 1; }
rm -f /tmp/ci-local.$$
echo "${#have[@]} klippy tests passed"
step "Klippy CNC tests in Python 2"
cnc=()
for t in "${have[@]}"; do
    case "$t" in */cnc_*|*/mill_*|*/plasma_*) cnc+=("$t");; esac
done
"$PY2" -B scripts/test_klippy.py -d "$DICT" "${cnc[@]}" \
    > /tmp/ci-local.$$ 2>&1 || { tail -40 /tmp/ci-local.$$; exit 1; }
rm -f /tmp/ci-local.$$
echo "${#cnc[@]} klippy tests passed"
step "Print-mode regression"
PYTHON="$PY" DICTDIR="$DICT" SKIP_MISSING_DICT=1 ./scripts/ci-regression.sh \
    | tail -3
step "Python tests"
python3 -m unittest discover -s test/fluidnc
python3 -m unittest discover -s test/studio
step "Node tests"
node --test test/studio/*.mjs | grep -E '^not ok|^# (pass|fail)'
step "Studio in a browser"
node --test test/studio/browser/keypad_test.mjs \
    | grep -E '^not ok|^# (pass|fail)'
step "ALL OK"
