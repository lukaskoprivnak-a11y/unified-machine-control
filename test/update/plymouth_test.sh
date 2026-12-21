#!/bin/bash
# Boot splash installer: sandbox test (fake root folder, sudo/apt shims)
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "${HERE}/../.." && pwd)"
SB=$(mktemp -d)
trap 'rm -rf "${SB}"' EXIT
export PLYMOUTH_ROOT="${SB}/root" LOG="${SB}/log"
mkdir -p "${PLYMOUTH_ROOT}/boot/firmware" "${PLYMOUTH_ROOT}/usr/share/plymouth/themes/bgrt" "${SB}/bin"
: > "${LOG}"
FAIL=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; FAIL=1; }
printf '#!/bin/bash\necho "sudo $*" >> "${LOG}"\nexec "$@"\n' > "${SB}/bin/sudo"
printf '#!/bin/bash\necho "plymouth-set-default-theme $*" >> "${LOG}"\n[ $# -eq 0 ] && echo bgrt\nexit 0\n' > "${SB}/bin/plymouth-set-default-theme"
printf '#!/bin/bash\necho "install ok installed"\n' > "${SB}/bin/dpkg-query"
chmod +x "${SB}"/bin/*
export PATH="${SB}/bin:${PATH}"
CMD="${PLYMOUTH_ROOT}/boot/firmware/cmdline.txt"
echo "console=tty1 root=PARTUUID=abc rootfstype=ext4 video=HDMI-A-1:D fsck.repair=yes rootwait" > "${CMD}"
S="${REPO}/scripts/install-plymouth.sh"
D="${PLYMOUTH_ROOT}/usr/share/plymouth/themes/unimo"

"${S}" --dry-run > "${SB}/dry.log" 2>&1 && ok "dry run" || bad "dry run failed"
[ ! -d "${D}" ] && grep -q "console=tty1 root" "${CMD}" && ! grep -q splash "${CMD}" \
    && ok "dry run changes nothing" || bad "dry run changed something"

"${S}" > "${SB}/inst.log" 2>&1 && ok "install" || { bad "install failed"; cat "${SB}/inst.log"; }
for f in logo.png bar-bg.png bar-fg.png unimo.script unimo.plymouth previous-theme; do
    [ -f "${D}/${f}" ] && ok "theme file ${f}" || bad "missing ${f}"
done
grep -q "^ModuleName=script" "${D}/unimo.plymouth" && grep -q "themes/unimo" "${D}/unimo.plymouth" \
    && ok "theme description" || bad "theme description"
[ "$(cat "${D}/previous-theme")" = bgrt ] && ok "previous theme remembered" || bad "previous theme"
grep -q "plymouth-set-default-theme -R unimo" "${LOG}" && ok "theme set as default" || bad "theme not set"
for w in quiet splash plymouth.ignore-serial-consoles logo.nologo vt.global_cursor_default=0 video=HDMI-A-1:D console=tty1; do
    grep -qw -- "${w}" "${CMD}" && ok "cmdline has ${w}" || bad "cmdline lacks ${w}"
done
[ "$(wc -l < "${CMD}")" = 1 ] && ok "cmdline is one line" || bad "cmdline not one line"
[ -f "${CMD}.bak-unimo" ] && ok "backup of cmdline.txt" || bad "no backup"

"${S}" > /dev/null 2>&1
[ "$(grep -o splash "${CMD}" | wc -l)" = 1 ] && ok "second run does not duplicate the words" || bad "words duplicated"
grep -q "console=tty1 root=PARTUUID=abc" "${CMD}" && ok "original words stay in order" || bad "original words changed"

"${S}" --remove > "${SB}/rm.log" 2>&1 && ok "remove" || { bad "remove failed"; cat "${SB}/rm.log"; }
[ ! -d "${D}" ] && ok "theme folder removed" || bad "theme folder stays"
grep -q "plymouth-set-default-theme -R bgrt" "${LOG}" && ok "previous theme restored" || bad "previous theme not restored"
! grep -qw "splash" "${CMD}" && grep -qw "video=HDMI-A-1:D" "${CMD}" && grep -qw "root=PARTUUID=abc" "${CMD}" \
    && ok "only our words removed" || bad "cmdline after remove: $(cat "${CMD}")"
[ "${FAIL}" = 0 ] && echo "ALL OK" || { echo "FAILED"; exit 1; }
