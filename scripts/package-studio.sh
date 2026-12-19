#!/bin/bash
# Build the release asset of the web interface: out/unimo-studio.zip with
# studio/app, branding/ and release_info.json for the update_manager of
# the API server ([update_manager] type: web). Upload it to a GitHub
# release of this repository by hand.
#
# Usage: scripts/package-studio.sh <version, e.g. v0.1.0>
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
set -eu
VERSION=${1:?usage: $0 <version>}
REPO=$(cd "$(dirname "$0")/.." && pwd)
OWNER_NAME=$(python3 -c "import json,sys; u=json.load(open(sys.argv[1]))\
['source_url'].rstrip('/').split('/'); print(u[-2], u[-1])" \
    "${REPO}/branding/branding.json")
OWNER=${OWNER_NAME% *}
NAME=${OWNER_NAME#* }
ASSET=unimo-studio.zip
OUT=${REPO}/out
TMP=$(mktemp -d)
trap 'rm -rf "${TMP}"' EXIT
cp -r "${REPO}/studio/app/." "${TMP}/"
cp -r "${REPO}/branding" "${TMP}/branding"
cp "${REPO}/COPYING" "${TMP}/COPYING"
cat > "${TMP}/release_info.json" <<JSON
{"project_name": "${NAME}", "project_owner": "${OWNER}",
 "version": "${VERSION}", "asset_name": "${ASSET}"}
JSON
mkdir -p "${OUT}"
rm -f "${OUT}/${ASSET}"
python3 - "${TMP}" "${OUT}/${ASSET}" <<'PY'
import os, sys, zipfile
src, dest = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dest, 'w', zipfile.ZIP_DEFLATED) as z:
    for root, dirs, files in os.walk(src):
        dirs.sort()
        for f in sorted(files):
            full = os.path.join(root, f)
            z.write(full, os.path.relpath(full, src))
PY
echo "${OUT}/${ASSET} (${VERSION})"
