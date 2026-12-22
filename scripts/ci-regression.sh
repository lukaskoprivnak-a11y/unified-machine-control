#!/bin/bash
# Print-mode regression test: compare klippy batch output (klippy -o) of
# this tree with the upstream Klipper commit the fork is based on. Print
# mode must stay bit for bit identical to upstream.
#
# Usage: scripts/ci-regression.sh [base-ref]
#   base-ref   upstream commit to compare with (default: merge-base of
#              HEAD and upstream master)
# Environment:
#   PYTHON     python used to run klippy (default: ci_build/python-env)
#   DICTDIR    dictionaries built by ci-build.sh (default: ci_build/dict)
#   UPSTREAM_URL  upstream repository (default: Klipper3d/klipper)
#   SKIP_MISSING_DICT=1  skip tests without a dictionary (local runs)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.

set -eu

MAIN_DIR=${PWD}
BUILD_DIR=${PWD}/ci_build
PYTHON=${PYTHON:-${BUILD_DIR}/python-env/bin/python}
DICTDIR=${DICTDIR:-${BUILD_DIR}/dict}
UPSTREAM_URL=${UPSTREAM_URL:-https://github.com/Klipper3d/klipper.git}

# Find the upstream base commit
if [ $# -ge 1 ]; then
    BASE=$(git rev-parse "$1")
else
    # A short network or DNS outage must not fail the whole run
    for try in 1 2 3 4 5; do
        git fetch --quiet --no-tags "${UPSTREAM_URL}" master && break
        [ "${try}" -lt 5 ] || exit 1
        echo "Upstream fetch failed (attempt ${try}), trying again" >&2
        sleep $((try * 5))
    done
    BASE=$(git merge-base HEAD FETCH_HEAD)
fi
echo "Regression base (upstream): $(git log -1 --format='%h %s' ${BASE})"
echo "Tree under test:            $(git log -1 --format='%h %s' HEAD)"

# Export the base tree (no worktree, nothing changes in this checkout)
WORK_DIR=$(mktemp -d)
trap 'rm -rf "${WORK_DIR}"' EXIT
mkdir -p ${WORK_DIR}/base
git archive ${BASE} | tar -x -C ${WORK_DIR}/base

EXTRA=""
if [ "${SKIP_MISSING_DICT:-0}" = "1" ]; then
    EXTRA="--skip-missing-dict"
fi

${PYTHON} ${MAIN_DIR}/scripts/regression_compare.py ${EXTRA} \
    --head ${MAIN_DIR} --base ${WORK_DIR}/base -d ${DICTDIR} \
    -p ${PYTHON} ${WORK_DIR}/base/test/klippy/*.test
