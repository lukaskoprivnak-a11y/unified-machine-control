<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# Doplnky API servera (Unimo Link)

Komponenty pre API server (Moonraker, GNU GPLv3), ktoré sa do neho
inštalujú ako symbolické odkazy – samotný Moonraker sa nemení
(`scripts/install-link-components.sh`).

| Súbor | Čo robí |
|---|---|
| `components/studio_access.py` | role Operátor / Správca, prihlásenie PIN-om, kontrola práv na strane servera, záznam zmien |

## Most FluidNC (`fluidnc/`)

Druhý backend pre dosky s FluidNC (ESP32, napr. Doberman). Most sa voči
Unimo Link tvári ako Unimo jadro (unix socket `klippy.sock`), takže
Studio, roly, súbory a databáza fungujú bez zmeny. K doske ide cez
telnet (port 23) alebo USB a súbory cez HTTP. Návrh:
`docs/design/fluidnc-backend.md`, inštalácia:
`docs/design/fluidnc-rpi4-instalacia.md`.

| Súbor | Čo robí |
|---|---|
| `fluidnc/bridge.py` | most: príkazy Studia → grbl/FluidNC, stav dosky → objekty Unimo Link |
| `fluidnc/client.py` | spojenie telnet/USB, realtime bajty, HTTP súbory |
| `fluidnc/grbl.py` | rozbor stavových hlásení a odpovedí grbl/FluidNC |
| `fluidnc/program.py` | kontrola programu pred nahratím (rozsah, kódy, štatistika) |
| `fluidnc/emulator.py` | emulátor dosky FluidNC na testy bez hardvéru |

Testy: `python3 -m unittest discover -s test/fluidnc -v` (aj v CI).

