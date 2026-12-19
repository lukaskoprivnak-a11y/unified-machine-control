#!/bin/bash
# Package Unimo Studio of a git tag as a release asset for updates
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Builds unimo-studio.zip from studio/app and branding/ of the given tag
# (or commit) with the release_info.json the update manager of the API
# server (Moonraker, type: web) reads: version, owner and project. The
# zip goes to the GitHub release of the tag as its FIRST asset - a
# rollback downloads the first asset of the previous release, and GitHub
# lists the assets by name (the license next to it:
# unimo-studio_LICENSE-GPLv3.txt).
#   scripts/build-studio-release.sh v0.1.1-rc [out-dir]
# Install (once) into the folder the update manager keeps:
#   unzip -o unimo-studio.zip -d ~/unimo-studio
set -e
TAG="$1"
OUT="${2:-.}"
[ -n "$TAG" ] || { echo "Usage: $0 <tag> [out-dir]"; exit 2; }
SRC="$(cd "$(dirname "$0")/.." && pwd)"
OWNER=lukaskoprivnak-a11y
PROJECT=unified-machine-control
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
git -C "$SRC" archive --format=tar "$TAG" studio/app branding COPYING \
    | tar -x -C "$WORK"
mkdir -p "$WORK/pkg"
cp -r "$WORK/studio/app/." "$WORK/pkg/"
cp -r "$WORK/branding" "$WORK/pkg/branding"
cp "$WORK/COPYING" "$WORK/pkg/COPYING"
rm -rf "$WORK/pkg/__pycache__"
cat > "$WORK/pkg/release_info.json" <<JSON
{
  "project_name": "$PROJECT",
  "project_owner": "$OWNER",
  "version": "$TAG",
  "asset_name": "unimo-studio.zip"
}
JSON
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
rm -f "$OUT/unimo-studio.zip"
python3 - "$WORK/pkg" "$OUT/unimo-studio.zip" <<'PYZ'
import os, sys, zipfile
src, dest = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dest, 'w', zipfile.ZIP_DEFLATED) as z:
    for root, dirs, files in os.walk(src):
        dirs.sort()
        for name in sorted(files):
            path = os.path.join(root, name)
            z.write(path, os.path.relpath(path, src))
PYZ
echo "$OUT/unimo-studio.zip ($TAG)"
