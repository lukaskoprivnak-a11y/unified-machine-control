#!/bin/sh
# Does a release change the code that runs on the board (src/, lib/)?
# Usage: fw-changed.sh <previous-tag> <new-tag>   (prints "yes" or "no")
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
set -eu
[ $# -eq 2 ] || { echo "usage: $0 <previous-tag> <new-tag>" >&2; exit 2; }
if git diff --quiet "$1" "$2" -- src lib; then echo no; else echo yes; fi
