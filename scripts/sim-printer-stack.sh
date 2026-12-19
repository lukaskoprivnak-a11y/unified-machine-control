#!/bin/bash
# Simulated Voron Tridex printer next to the main simulated machine
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
#   scripts/sim-printer-stack.sh start|stop|status
# Same as scripts/sim-machine-stack.sh printer ... (see there).
exec "$(dirname "$0")/sim-machine-stack.sh" printer "$@"
