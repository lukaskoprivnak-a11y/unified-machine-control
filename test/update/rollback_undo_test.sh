#!/bin/bash
# Rollback undoes only the migration made by the last update
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# The real updater in a sandbox: a small repository with two tags whose
# installer is a stub (it migrates only when asked to).
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
SRC="$(cd "${HERE}/../.." && pwd)"
SB=$(mktemp -d)
trap 'rm -rf "${SB}"' EXIT
FAIL=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; FAIL=1; }
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t \
    GIT_COMMITTER_EMAIL=t@t GIT_CONFIG_GLOBAL=/dev/null
export HOME="${SB}/home" UNIMO_DATA="${SB}/data" TMPDIR="${SB}"
export UNIMO_UPDATE_STATE="${SB}/state" UNIMO_SKIP_HELPER_CHECK=1
export UNIMO_API_URL="file://${SB}/api"
mkdir -p "${HOME}" "${SB}/data/config" "${SB}/api/printer" "${SB}/bin"
echo '{"result": {"state": "ready"}}' > "${SB}/api/printer/info"
printf '#!/bin/bash\nexit 0\n' > "${SB}/bin/sudo"; chmod +x "${SB}/bin/sudo"
export PATH="${SB}/bin:${PATH}"
CFG="${SB}/data/config/machine.cfg"
echo "# my config" > "${CFG}"

O="${SB}/origin"
git init -q "${O}"; mkdir "${O}/scripts"
cp "${SRC}/scripts/unimo-update.sh" "${O}/scripts/"
cat > "${O}/scripts/install-unimo.sh" <<'SH'
#!/bin/bash
[ -z "${INSTALL_FAILS:-}" ] || exit 1
if [ -n "${MIGRATES:-}" ]; then
    sleep 0.05
    M="${UNIMO_DATA}/migration-backup-new"; mkdir -p "$M"
    echo "touch '${UNIMO_DATA}/undone-new'" > "$M/UNDO.sh"
fi
SH
chmod +x "${O}"/scripts/*
git -C "${O}" add -A; git -C "${O}" commit -qm a; git -C "${O}" tag -a v0.3.4 -m a
echo 2 > "${O}/new"; echo "# changed" > "${O}/scripts/install-kiosk.sh"; git -C "${O}" add -A; git -C "${O}" commit -qm b
git -C "${O}" tag -a v0.4.0 -m b
git clone -q --depth 1 --branch v0.3.4 "file://${O}" "${SB}/repo" 2> /dev/null
up() { "${SB}/repo/scripts/unimo-update.sh" "$@" > "${SB}/log" 2>&1; }
ver() { git -C "${SB}/repo" describe --tags; }

# the leftover of a migration long ago; its undo would break the machine
mkdir "${SB}/data/migration-backup-old"
echo "mv '${CFG}' '${CFG}.gone'; exit 1" > "${SB}/data/migration-backup-old/UNDO.sh"
touch -d '3 days ago' "${SB}/data/migration-backup-old/UNDO.sh"

up v0.4.0 && [ "$(ver)" = v0.4.0 ] && ok "update" || { bad "update"; cat "${SB}/log"; }
grep -q "install-kiosk" "${SB}/state/state.json" \
    && bad "kiosk note on a machine without a kiosk" || ok "no kiosk note without a kiosk"
up --rollback && [ "$(ver)" = v0.3.4 ] && ok "rollback with an old migration" \
    || { bad "rollback with an old migration"; tail -5 "${SB}/log"; }
[ "$(cat "${CFG}" 2> /dev/null)" = "# my config" ] && ok "machine.cfg untouched" \
    || bad "machine.cfg changed"

MIGRATES=1 up v0.4.0; up --rollback
[ -e "${SB}/data/undone-new" ] && [ "$(ver)" = v0.3.4 ] \
    && ok "the migration of the last update is undone" || bad "new migration not undone"
[ -f "${CFG}" ] && ok "machine.cfg untouched" || bad "machine.cfg changed"

# a failed update, started again: the way back stays the old version
rm -rf "${SB}/data/migration-backup-new"
INSTALL_FAILS=1 up v0.4.0; INSTALL_FAILS=1 up v0.4.0; up --rollback
[ "$(ver)" = v0.3.4 ] && ok "rollback after a repeated failed update" \
    || bad "rollback after a repeated failed update: $(ver)"
[ "${FAIL}" = 0 ] && echo "ALL OK" || { echo "FAILED"; exit 1; }
