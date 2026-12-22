# Names of the update steps for the interface, Slovak and English
#
# Copyright (C) 2026  Lukáš Koprivňák
#
# This file may be distributed under the terms of the GNU GPLv3 license.
#
# Sourced by unimo-update.sh and install-unimo.sh. The installer prints
# its steps as "### <English heading>"; the updater shows them in the
# interface. Older installers (a rollback) print the same headings.

# phase_text "<heading>" -> "Slovak || English" (an unknown heading as is)
phase_text() {
    case "$1" in
        "System packages"*) echo "Kontrola balíkov systému || $1";;
        "Root helper"*) echo "Pomocník na systémové kroky || $1";;
        "Low memory settings"*) echo "Nastavenie pre málo pamäte || $1";;
        "Migration of old names"*) echo "Kontrola názvov súborov || $1";;
        "Python environment"*)
            echo "Príprava prostredia jadra || Environment of the core";;
        "Data folder"*) echo "Kontrola dát a konfigurácie || Data and configuration";;
        "FluidNC bridge service"*) echo "Služba mosta FluidNC || FluidNC bridge service";;
        "Core service"*) echo "Služba jadra || Core service";;
        "API server"*) echo "Server rozhrania || API server";;
        "Web interface"*) echo "Webové rozhranie || Web interface";;
        "Kiosk"*) echo "Obrazovka stroja (kiosk) || Screen of the machine (kiosk)";;
        "Service "*kiosk*) echo "Obrazovka stroja (kiosk) || Screen of the machine (kiosk)";;
        "Boot splash"*) echo "Úvodná obrazovka || $1";;
        "Starting services"*) echo "Spúšťanie služieb || $1";;
        "Done"*) echo "Dokončovanie || Finishing";;
        *) echo "$1";;
    esac
}
