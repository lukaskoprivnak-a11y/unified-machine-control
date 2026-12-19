#!/bin/bash
# Serve the web interface (studio/app) at http://<host>/studio/ through the
# existing nginx site, next to the current interface. Idempotent; test
# machines only.
#
# Usage: scripts/install-studio.sh [nginx-site-file]
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
set -eu
REPO=$(cd "$(dirname "$0")/.." && pwd)
SITE=${1:-/etc/nginx/sites-available/mainsail}
MARK="# studio (unified-machine-control)"
if grep -q "${MARK}" "${SITE}"; then
    echo "Studio already configured in ${SITE}"
else
    BLOCK="    ${MARK}\n"
    BLOCK+="    location = /studio { return 301 /studio/; }\n"
    BLOCK+="    location /studio/branding/ { alias ${REPO}/branding/; }\n"
    BLOCK+="    location /studio/ { alias ${REPO}/studio/app/;"
    BLOCK+=" add_header Cache-Control \"no-store\"; }\n"
    sudo cp "${SITE}" "${SITE}.bak-studio"
    # Insert before the first "location / {" line
    sudo sed -i "0,/^\s*location \/ {/s||${BLOCK}    location / {|" \
        "${SITE}"
fi
sudo nginx -t
sudo systemctl reload nginx
echo "Studio: http://$(hostname)/studio/"
