# Unimo

**Unimo** (UNIfied MOtion) – universal machine control system.
*Universal machine control system.*

> **Unimo – Created by Lukáš Koprivňák © 2026**
> <sub>Based on Klipper and Moonraker, licensed under GNU GPL v3</sub>

The name "Unimo" is a working (test) name and may change before the first
public release.

## Slovensky

Unimo je open-source riadiaci systém, ktorý má jeden firmvér pre dosky,
jedno jadro, jeden konfig (`machine.cfg`) a jedno webové rozhranie
(Unimo Studio). Sprievodca nastavením vedie od výberu stroja a dosky až po
skompilovaný a nahratý firmvér.

**Podporované stroje:** plazmový stôl (THC, arc OK, pierce delay),
CNC fréza (G54–G59, sondovanie, vreteno, feed hold a override), 3D tlač,
laser. Neskôr robotické rameno a výrobná linka.

**Podporované dosky:** BTT Manta M8P v2 (STM32H723, hlavná testovacia doska)
cez USB, UART alebo CAN. Ďalšie dosky pribúdajú vo forme pin mapy v konfigu.

**Inštalácia jedným príkazom** (Raspberry Pi alebo Debian):

```
curl -fsSL https://raw.githubusercontent.com/lukaskoprivnak-a11y/unified-machine-control/main/scripts/get-unimo.sh | bash
```

Podrobnosti: [docs/INSTALL.md](docs/INSTALL.md). Postprocesor pre Fusion:
[docs/FUSION360.md](docs/FUSION360.md). Návrhy a rozhodnutia:
[docs/design/](docs/design/). Existujúcu inštaláciu so starými názvami
(`printer.cfg`, `klippy-env`) prevedie reverzibilne
`scripts/migrate-unimo.sh` (záloha + `UNDO.sh`).

**Bezpečnosť:** E-stop a bezpečnostné funkcie musia byť vždy hardvérové,
nezávislé od softvéru. Softvér ich nenahrádza. Bez záruky.

## English

Unimo is an open-source control system with one firmware for the boards,
one core, one config file (`machine.cfg`) and one web interface (Unimo
Studio). A setup wizard guides you from the machine and board choice to
a compiled and flashed firmware.

**Machines:** plasma table (THC, arc OK, pierce delay), CNC mill (G54–G59,
probing, spindle, feed hold and overrides), 3D printing, laser. Robot arm
and production line are planned.

**Boards:** BTT Manta M8P v2 (STM32H723, main test board) over USB, UART
or CAN. More boards are added as pin maps in the config.

**One-command install** (Raspberry Pi or Debian): see the command above and
[docs/INSTALL.md](docs/INSTALL.md).

**Safety:** the emergency stop and safety functions must always be
implemented in hardware, independent of software. No warranty.

## Studio

![Unimo Studio](docs/img/unimo/studio-main.png)

![Setup wizard – work area](docs/img/unimo/wizard-workspace.png)

## Parts

| Part | What it is |
| --- | --- |
| Unimo Core | motion core and MCU firmware (`klippy/`, `src/`) |
| Unimo Link | API server (`link/`, runs on top of Moonraker) |
| Unimo Studio | web interface (`studio/`) |

The folders `klippy/` and `src/` keep their upstream names on purpose so
that fixes from Klipper can still be merged.

## Acknowledgements and license

Unimo is an independent project and is **not** an official product of, or
endorsed by, the authors of Klipper, Moonraker or Mainsail.

- Klipper – Kevin O'Connor and contributors, GPL v3,
  <https://github.com/Klipper3d/klipper>
- Moonraker – Eric Callahan and contributors, GPL v3,
  <https://github.com/Arksine/moonraker>
- Mainsail – Mainsail Crew and contributors, GPL v3,
  <https://github.com/mainsail-crew/mainsail>
- Fonts Inter and JetBrains Mono – SIL Open Font License 1.1

The whole repository is licensed under the **GNU General Public License
v3** (see [COPYING](COPYING)). The original copyright headers of the
upstream authors are kept in the source files.

Created by Lukáš Koprivňák © 2026.
