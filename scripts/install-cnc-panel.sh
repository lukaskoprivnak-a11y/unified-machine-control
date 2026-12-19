#!/bin/bash
# Serve the CNC panel (studio/cnc-panel) at http://<host>/cnc/ through the
# existing nginx site of the web interface. Idempotent; test machines only.
#
# Usage: scripts/install-cnc-panel.sh [nginx-site-file]
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
set -eu
REPO=$(cd "$(dirname "$0")/.." && pwd)
SITE=${1:-/etc/nginx/sites-available/mainsail}
MARK="# cnc-panel (unified-machine-control)"
if grep -q "${MARK}" "${SITE}"; then
    echo "CNC panel already configured in ${SITE}"
else
    BLOCK="    ${MARK}\n"
    BLOCK+="    location = /cnc { return 301 /cnc/; }\n"
    BLOCK+="    location /cnc/branding/ { alias ${REPO}/branding/; }\n"
    BLOCK+="    location /cnc/ { alias ${REPO}/studio/cnc-panel/;"
    BLOCK+=" add_header Cache-Control \"no-store\"; }\n"
    sudo cp "${SITE}" "${SITE}.bak-cnc-panel"
    # Insert before the first "location / {" line
    sudo sed -i "0,/^\s*location \/ {/s||${BLOCK}    location / {|" \
        "${SITE}"
fi
sudo nginx -t
sudo systemctl reload nginx
echo "CNC panel: http://$(hostname)/cnc/"
