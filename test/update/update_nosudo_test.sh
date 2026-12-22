#!/bin/bash
# Update mode of the installer must work without a sudo password
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Everything happens in a sandbox (HOME and the "root file system" are
# temporary folders, sudo is a shim): phase 1 is a normal install (sudo
# allowed, system files go to the sandbox), phase 2 an update where every
# plain "sudo" fails with "a password is required" like on the Pi, phase 3
# a changed system file, phase 4 a missing helper.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "${HERE}/../.." && pwd)"
SB=$(mktemp -d)
trap 'rm -rf "${SB}"' EXIT
export HOME="${SB}/home" LOG="${SB}/sudo.log" ROOT="${SB}/root"
mkdir -p "${HOME}" "${ROOT}/etc/systemd/system" "${SB}/bin"
: > "${LOG}"
FAIL=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; FAIL=1; }

# --- shims ----------------------------------------------------------------
cat > "${SB}/bin/sudo" <<'SH'
#!/bin/bash
echo "sudo $*" >> "${LOG}"
if [ "${SUDO_MODE}" = pass ]; then
    case "$1" in
        tee) shift; [ "$1" = -a ] && shift
             mkdir -p "$(dirname "${ROOT}$1")"; exec tee "${ROOT}$1";;
        ln) shift; [ "$1" = -sf ] && shift
            mkdir -p "$(dirname "${ROOT}$2")"; exec ln -sf "$1" "${ROOT}$2";;
    esac
    exit 0
fi
if [ "$1" = -n ] && [ "$2" = "${UNIMO_ROOT_HELPER}" ]; then
    shift 2; echo "helper $*" >> "${LOG}"
    if [ -n "${DENY_KIOSK:-}" ] && [ "$1 $2" = "restart kiosk" ]; then
        echo "sudo: a password is required" >&2; exit 1
    fi
    exit 0
fi
echo "sudo: a terminal is required to read the password; a password is required" >&2
echo "BAD sudo $*" >> "${LOG}"
exit 1
SH
cat > "${SB}/bin/git" <<'SH'
#!/bin/bash
[ "$1" = clone ] && exit 1
exec /usr/bin/git "$@"
SH
chmod +x "${SB}/bin/sudo" "${SB}/bin/git"
printf '#!/bin/bash\nexit 0\n' > "${SB}/helper"; chmod +x "${SB}/helper"
export UNIMO_ROOT_HELPER="${SB}/helper" UNIMO_ROOTFS="${ROOT}"
export PATH="${SB}/bin:${PATH}"

# --- sandbox home: stubs of what a normal install downloads ------------------
mkdir -p "${HOME}/unimo-core-env/bin" "${HOME}/moonraker/.git/info" \
    "${HOME}/moonraker/scripts" "${HOME}/moonraker/moonraker/components" \
    "${HOME}/moonraker-env/bin"
printf '#!/bin/bash\nexit 0\n' > "${HOME}/unimo-core-env/bin/python"
printf '#!/bin/bash\nexit 0\n' > "${HOME}/unimo-core-env/bin/pip"
printf '#!/bin/bash\nexit 0\n' > "${HOME}/moonraker/scripts/install-moonraker.sh"
cp "${HOME}/unimo-core-env/bin/python" "${HOME}/moonraker-env/bin/python"
chmod +x "${HOME}"/unimo-core-env/bin/* "${HOME}/moonraker/scripts/install-moonraker.sh" \
    "${HOME}/moonraker-env/bin/python"
mkdir -p "${ROOT}/etc/systemd/system" && : > "${ROOT}/etc/systemd/system/moonraker.service"
for g in dialout tty; do :; done

# phase 1: normal install (sudo allowed, system files into the sandbox)
SUDO_MODE=pass "${REPO}/scripts/install-unimo.sh" --no-kiosk --no-start \
    --no-low-memory > "${SB}/p1.log" 2>&1
RC=$?
if [ "${RC}" = 0 ]; then ok "phase 1: normal install"; else bad "phase 1 rc=${RC}"; tail -20 "${SB}/p1.log"; fi
grep -q "install-root-helper.sh" "${LOG}" && ok "normal install installs the root helper" \
    || bad "normal install does not install the root helper"
[ -f "${ROOT}/etc/systemd/system/unimo-core.service" ] || bad "unit not written in phase 1"

# groups dialout/tty: the sandbox user may not be in them; fake `id -nG`
printf '#!/bin/bash\nif [ "$1" = -nG ]; then echo "x dialout tty"; else exec /usr/bin/id "$@"; fi\n' > "${SB}/bin/id"
chmod +x "${SB}/bin/id"
# dpkg-query: all packages present
printf '#!/bin/bash\necho "install ok installed"\n' > "${SB}/bin/dpkg-query"
chmod +x "${SB}/bin/dpkg-query"

# phase 2: update, plain sudo fails
: > "${LOG}"
SUDO_MODE=fail UNIMO_UPDATE_STATE="${SB}/state" "${REPO}/scripts/install-unimo.sh" \
    --no-kiosk > "${SB}/p2.log" 2>&1
RC=$?
grep -q "^### Webové rozhranie$" "${SB}/p2.log" && ! grep -q "^### Web interface" "${SB}/p2.log" \
    && ok "steps are Slovak for an older updater" || bad "steps are not translated"
if [ "${RC}" = 0 ]; then ok "phase 2: update without a sudo password"; else bad "phase 2 rc=${RC}"; tail -20 "${SB}/p2.log"; fi
grep -q "^BAD sudo" "${LOG}" && { bad "plain sudo was called in update mode:"; grep "^BAD" "${LOG}"; } \
    || ok "no plain sudo in update mode"
for c in "restart core" "restart web"; do
    grep -q "^helper ${c}$" "${LOG}" && ok "helper: ${c}" || bad "helper call missing: ${c}"
done
grep -q "^helper restart link" "${LOG}" && bad "installer restarted the API server (the updater does it last)"
grep -q "apt" "${LOG}" && bad "apt was called although all packages are present"

# phase 2b: a package is missing -> helper installs the fixed list
printf '#!/bin/bash\nif [ "$3" = nginx ]; then exit 1; fi\necho "install ok installed"\n' > "${SB}/bin/dpkg-query"
: > "${LOG}"
SUDO_MODE=fail UNIMO_UPDATE_STATE="${SB}/state" "${REPO}/scripts/install-unimo.sh" \
    --no-kiosk > "${SB}/p2b.log" 2>&1
grep -q "^helper apt-install-base$" "${LOG}" && ok "missing package -> helper apt-install-base" \
    || bad "missing package did not go through the helper"
printf '#!/bin/bash\necho "install ok installed"\n' > "${SB}/bin/dpkg-query"

# phase 2c: an installed kiosk: the wrapper is rewritten and the helper
# restarts the kiosk; an older helper/rule that refuses it must not fail
# the update
mkdir -p "${HOME}/.local/bin"
printf '#!/bin/sh\nURL=http://localhost/?kiosk=1\nexec true --disable-gpu\n' > "${HOME}/.local/bin/unimo-kiosk"
chmod +x "${HOME}/.local/bin/unimo-kiosk"
: > "${LOG}"
SUDO_MODE=fail UNIMO_UPDATE_STATE="${SB}/state" "${REPO}/scripts/install-unimo.sh" \
    --no-kiosk > "${SB}/p2c.log" 2>&1
RC=$?
[ "${RC}" = 0 ] && ok "phase 2c: update with a kiosk" || { bad "phase 2c rc=${RC}"; tail -15 "${SB}/p2c.log"; }
grep -q "^helper restart kiosk$" "${LOG}" && ok "helper: restart kiosk" \
    || bad "kiosk restart did not go through the helper"
grep -q "^BAD sudo" "${LOG}" && bad "plain sudo in the kiosk step"
: > "${LOG}"
DENY_KIOSK=1 SUDO_MODE=fail UNIMO_UPDATE_STATE="${SB}/state" "${REPO}/scripts/install-unimo.sh" \
    --no-kiosk > "${SB}/p2d.log" 2>&1
RC=$?
[ "${RC}" = 0 ] && ok "phase 2d: refused kiosk restart does not fail the update" \
    || bad "phase 2d rc=${RC}"
grep -q "reštart kiosku" "${SB}/p2d.log" && ok "phase 2d: note in Slovak and English" \
    || bad "phase 2d: no note"
rm -f "${HOME}/.local/bin/unimo-kiosk"

# phase 3: a system file differs -> clear message, exit 4
echo "# local change" >> "${ROOT}/etc/systemd/system/unimo-core.service"
SUDO_MODE=fail UNIMO_UPDATE_STATE="${SB}/state" "${REPO}/scripts/install-unimo.sh" \
    --no-kiosk > "${SB}/p3.log" 2>&1
RC=$?
[ "${RC}" = 4 ] && ok "phase 3: changed system file -> exit 4" || bad "phase 3 rc=${RC}"
grep -q "^UNIMO-NEEDS-ROOT: .*install-unimo.sh" "${SB}/p3.log" \
    && ok "phase 3: message says what to run" || bad "phase 3: no explanatory message"
grep -q "^UNIMO-NEEDS-ROOT: .* || The file " "${SB}/p3.log" \
    && ok "phase 3: Slovak and English part joined by ' || '" || bad "phase 3: no ' || ' marker"
sed -i '$d' "${ROOT}/etc/systemd/system/unimo-core.service"

# phase 4: helper missing -> clear message, exit 4
UNIMO_ROOT_HELPER="${SB}/nohelper" SUDO_MODE=fail UNIMO_UPDATE_STATE="${SB}/state" \
    "${REPO}/scripts/install-unimo.sh" --no-kiosk > "${SB}/p4.log" 2>&1
RC=$?
[ "${RC}" = 4 ] && ok "phase 4: missing helper -> exit 4" || bad "phase 4 rc=${RC}"
grep -q "^UNIMO-NEEDS-ROOT: .*pomocník" "${SB}/p4.log" \
    && ok "phase 4: message names the helper" || bad "phase 4: no helper message"

# the helper itself: fixed commands only (not root: only the checks that
# need no root)
H="${REPO}/scripts/unimo-root-helper"
[ "$("${H}" check)" != "" ] && ok "helper check works without root" || bad "helper check"
"${H}" restart core > /dev/null 2>&1 && bad "helper runs as non-root" || ok "helper refuses non-root"

# the helper reads and runs nothing from user-writable places and takes no
# value from outside
if grep -v '^[[:space:]]*#' "${H}" | grep -nE '(^|[;&| ])(source|\.) |UNIMO_REPO|UNIMO_DATA|/tmp|printer_data|spawn-update|\$\{?2'; then
    bad "helper touches files or values from outside"
else
    ok "helper reads no files and takes no outside values"
fi

[ "${FAIL}" = 0 ] && echo "ALL OK" || { echo "FAILED"; exit 1; }
