#!/bin/bash
# Migrate an existing install to the Unimo file names (reversible)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Renames, with compatibility symlinks left under the old names:
#   <data>/config/printer.cfg   -> machine.cfg
#   ~/klippy-env                -> ~/unimo-core-env
# and rewrites config path, log name and environment path in the core unit
# (<name>-core.service). Nothing is deleted: every changed or moved file is
# first copied to <data>/migration-backup-<time>/ together with an UNDO.sh
# that restores the previous state.
#
# Usage: scripts/migrate-unimo.sh [--dry-run] [--data DIR] [--no-systemd] [--no-env]
#        <data>/migration-backup-<time>/UNDO.sh      (to go back)
# It never touches a board, never flashes and never moves a machine.
set -eu

DATA="${HOME}/printer_data"; DRY=n; SYSTEMD=y; ENVMOVE=y
while [ $# -gt 0 ]; do
    case "$1" in
        --dry-run) DRY=y;;
        --data) DATA="$2"; shift;;
        --no-systemd) SYSTEMD=n;;
        --no-env) ENVMOVE=n;;
        -h|--help) sed -n '/^# Renames/,/^# It never/p' "$0" | sed 's/^# \?//'
                   exit 0;;
        *) echo "Unknown option: $1" >&2; exit 2;;
    esac
    shift
done

CFG="${DATA}/config"
STAMP=$(date +%Y%m%d-%H%M%S)-$$
BK="${DATA}/migration-backup-${STAMP}"
ENV_OLD="${HOME}/klippy-env"; ENV_NEW="${HOME}/unimo-core-env"
changed=0

say() { echo "  $*"; }
act() { if [ "${DRY}" = y ]; then say "[dry-run] $*"; else eval "$@"; fi; }
undo() { [ "${DRY}" = y ] || echo "$*" >> "${BK}/UNDO.sh"; }

[ -d "${DATA}" ] || { echo "No data directory ${DATA}, nothing to migrate."; exit 0; }
if [ "${DRY}" != y ]; then
    mkdir -p "${BK}"
    printf '#!/bin/bash\n# Undo of migrate-unimo.sh (%s)\nset -eu\n' "${STAMP}" \
        > "${BK}/UNDO.sh"
    chmod +x "${BK}/UNDO.sh"
fi

# 1. printer.cfg -> machine.cfg (a copy is kept in the backup)
if [ -f "${CFG}/printer.cfg" ] && [ ! -L "${CFG}/printer.cfg" ] \
        && [ ! -e "${CFG}/machine.cfg" ]; then
    say "printer.cfg -> machine.cfg (symlink printer.cfg left behind)"
    act "cp -p '${CFG}/printer.cfg' '${BK}/printer.cfg'"
    act "mv '${CFG}/printer.cfg' '${CFG}/machine.cfg'"
    act "ln -s machine.cfg '${CFG}/printer.cfg'"
    undo "rm -f '${CFG}/printer.cfg'; mv '${CFG}/machine.cfg' '${CFG}/printer.cfg'"
    changed=1
elif [ -e "${CFG}/machine.cfg" ]; then
    say "machine.cfg already exists, left unchanged"
else
    say "no printer.cfg found, nothing to rename"
fi

# 2. python environment
if [ "${ENVMOVE}" = y ] && [ -d "${ENV_OLD}" ] && [ ! -L "${ENV_OLD}" ] && [ ! -e "${ENV_NEW}" ]; then
    say "~/klippy-env -> ~/unimo-core-env (symlink left behind)"
    act "mv '${ENV_OLD}' '${ENV_NEW}'"
    act "ln -s '${ENV_NEW}' '${ENV_OLD}'"
    undo "rm -f '${ENV_OLD}'; mv '${ENV_NEW}' '${ENV_OLD}'"
    changed=1
else
    say "python environment: nothing to do"
fi

# 3. core unit(s): config path, log name and environment path
if [ "${SYSTEMD}" = y ]; then
    for u in /etc/systemd/system/*-core.service; do
        [ -f "${u}" ] || continue
        grep -q 'printer\.cfg\|klippy\.log\|klippy-env' "${u}" || continue
        if [ -n "${UNIMO_NO_SUDO:-}" ]; then
            echo "UNIMO-NEEDS-ROOT: Služba ${u} ešte používa staré názvy a na jej úpravu treba root. Spusti raz na stroji: cd <repozitár> && ./scripts/install-unimo.sh --no-kiosk (vypýta heslo). / Unit ${u} still uses the old names and needs root: run install-unimo.sh once by hand."
            exit 4
        fi
        say "unit ${u}: printer.cfg, klippy.log, klippy-env -> new names"
        act "cp -p '${u}' '${BK}/$(basename "${u}")'"
        act "sudo sed -i 's#/printer\\.cfg#/machine.cfg#; s#/klippy\\.log#/core.log#; s#/klippy-env/#/unimo-core-env/#' '${u}'"
        undo "sudo cp -p '${BK}/$(basename "${u}")' '${u}'; sudo systemctl daemon-reload"
        changed=1
    done
    [ "${changed}" = 1 ] && act "sudo systemctl daemon-reload"
fi

if [ "${DRY}" = y ]; then
    echo "Dry run: nothing changed."
elif [ "${changed}" = 0 ]; then
    rm -rf "${BK}"; echo "Nothing to migrate."
else
    echo "Done. Restart the core service to use the new names."
    echo "Undo: ${BK}/UNDO.sh"
fi
