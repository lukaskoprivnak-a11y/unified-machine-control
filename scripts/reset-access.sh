#!/bin/bash
# Reset the Studio accounts so the setup wizard runs again
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Removes all Studio users (administrator, operators) and the "wizard
# done" mark from the API server database; the machine config, files and
# history stay. The database is copied first, to undo:
#   scripts/reset-access.sh --restore
# Stops moonraker for a moment (not the core, nothing moves).
#   scripts/reset-access.sh [--db <file>] [--restore]
set -eu
DB="${HOME}/printer_data/database/moonraker-sql.db"
RESTORE=n; NOSVC=n
while [ $# -gt 0 ]; do
    case "$1" in
        --db) DB="$2"; NOSVC=y; shift;;
        --restore) RESTORE=y;;
        -h|--help) sed -n 2,13p "$0"; exit 0;;
        *) echo "Unknown option: $1"; exit 2;;
    esac
    shift
done
BAK="${DB}.bak-access"
[ -f "${DB}" ] || { echo "No database: ${DB}"; exit 1; }
[ "${NOSVC}" = y ] || sudo systemctl stop moonraker
if [ "${RESTORE}" = y ]; then
    [ -f "${BAK}" ] || { echo "No backup ${BAK}"; exit 1; }
    cp "${BAK}" "${DB}"
    echo "Restored ${DB} from ${BAK}"
else
    cp "${DB}" "${BAK}"
    python3 - "${DB}" <<'PY'
import sqlite3, sys
c = sqlite3.connect(sys.argv[1])
n = c.execute("DELETE FROM namespace_store WHERE namespace='studio_access'"
              " AND key='users'").rowcount
m = c.execute("DELETE FROM namespace_store WHERE namespace='unimo_studio'"
              " AND key IN ('setup_done', 'setup_done_v2',"
              " 'setup_progress', 'setup_progress_v2')").rowcount
c.commit()
print("Removed: users entry %d, wizard marks %d" % (n, m))
PY
    echo "Backup: ${BAK}"
fi
[ "${NOSVC}" = y ] || sudo systemctl start moonraker
[ "${RESTORE}" = y ] || echo "Open Studio: the setup wizard starts again."
