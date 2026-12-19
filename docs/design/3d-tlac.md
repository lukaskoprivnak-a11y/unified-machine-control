<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# 3D tlač: Voron Tridex, simulácia a panel tlačiarne

## Čo vzniklo

| Súbor | Čo to je |
|---|---|
| `config/sample-voron-tridex-manta-m8p-v2.cfg` | Tridex na Mante M8P v2 + dve CAN hlavy (reálny hardvér, neodskúšané) |
| `config/sample-voron-tridex-sim.cfg` | ten istý stroj v simulácii (Linux MCU so simulovaným GPIO) |
| `config/voron-tridex-macros.cfg` | spoločné makrá oboch konfigov |
| `klippy/extras/sim_thermal.py` | simulovaný ohrievač (`sensor_type: sim_thermal`) |
| `[sim_io] sheet_probe_pin` | simulovaný povrch podložky pre `[probe]` (bed mesh, Z tilt) |
| `scripts/sim-printer-stack.sh` | druhý simulovaný stroj vedľa plazmy (port 7126 a 8081) |
| `studio/app/js/printer.js` | záložka Tlač v Studiu (pozri `studio.md`, časť 9) |
| `test/klippy/voron_tridex_*.test` | batch testy (sim, tlač, konfig pre Mantu) |
| `scripts/studio_print_test.js` | prehliadačový test záložky Tlač |

## Stroj

Podľa projektu Tridex (github.com/FrankenVoron/Tridex, GPL-3.0): Voron
Trident s dvomi nezávislými vozíkmi na osi X (IDEX), každý so
StealthBurner hlavou.

- Kinematika `hybrid_corexy` + `[dual_carriage]` na osi X, dva motory Y
  (`stepper_y`, `stepper_y1`), tri motory Z so `[z_tilt]`.
- Sloty Manty: M1 X (ľavý vozík, T0), M2 druhý vozík (T1), M3/M4 Y, M5–M7
  Z, M8 voľný. TMC2209 cez UART. Piny podľa oficiálneho vzorového konfigu
  BTT pre M8P V2.0.
- Hlavy: dve CAN dosky BTT EBB (STM32G0B1), extrudér, ohrev, termistor,
  ventilátory a snímač filamentu na hlave. Manta je mostík USB → CAN
  (firmvér „USB to CAN bus bridge", CAN na PD0/PD1, 1 Mbit/s).
- Sonda typu Klicky na ľavej hlave robí aj referenciu Z
  (`probe:z_virtual_endstop`).
- Všetko, čo treba overiť na skutočnej tlačiarni, je v konfigu označené
  `[P]`, neznáme hodnoty `TODO` (UUID CAN dosiek, offset T1, z_offset).

### Makrá (`voron-tridex-macros.cfg`)

- `T0` / `T1`: zaparkuje práve aktívnu hlavu, aktivuje druhú a nastaví jej
  offset trysky (premenné `_TRIDEX`).
- `ACTIVATE_COPY_MODE`, `ACTIVATE_MIRROR_MODE`, `ACTIVATE_SINGLE_MODE`:
  kopírovanie / zrkadlenie (obe hlavy tlačia naraz) a späť jedna hlava.
  Režim COPY/MIRROR jadro prijme, iba keď je druhý vozík PRIMARY – makrá
  preto najprv postavia T0, potom T1 a nakoniec vrátia T0 ako primárny.
  (Vzorový `sample-idex.cfg` z Klippera to robí v opačnom poradí a v tejto
  verzii jadra skončí chybou.)
- `M106`/`M107` ovládajú chladenie výtlačku aktívnej hlavy
  (`fan_generic part_fan_t0/t1`), `P` vyberie hlavu.
- `PRINT_START` (ohrev, G28, Z_TILT_ADJUST, adaptívna mapa, výber hlavy),
  `PRINT_END`, `PAUSE`/`RESUME`/`CANCEL_PRINT`, `LOAD_FILAMENT`,
  `UNLOAD_FILAMENT`, `M600`.

Hodnoty závislé od stroja (parkovanie, štart kopírovania, offsety T1) sú
v makre `_TRIDEX` v hlavnom konfigu, makrá sú spoločné.

## Simulácia

### Ohrievače – `sensor_type: sim_thermal`

Nová fabrika snímačov teploty. Teplota sa počíta z PWM ohrievača, ktorý
snímač používa: `dT/dt = výkon · sim_heat_rate − (T − okolie) /
sim_time_constant`, hlásené každých 0,3 s. Regulácia (PID, kontrola
ohrevu `verify_heater`, `min_temp`/`max_temp`) je pôvodný kód jadra, takže
sa správa ako na skutočnom stroji.

- Parametre: `sim_heat_rate` (°C/s pri plnom výkone), `sim_time_constant`
  (s), `sim_ambient`, `sim_start`.
- Overené: tryska 210 °C za ~50 s a ustáli sa (±0,5 °C), podložka 60 °C.
- Bezpečnosť: modul sa odmietne spustiť, ak MCU nemá príkaz
  `gpio_sim_set` – teda na každej skutočnej doske. Simulovaná teplota sa
  nikdy nemôže dostať do reálneho stroja.
- Prečo nie `temperature_combined` alebo pevná teplota: bez väzby na PWM by
  nefungoval M109, PID ani graf ohrevu.

### Podložka – `[sim_io] sheet_probe_pin`

`SIM_SHEET` (doteraz plávajúca hlava plazmy) teraz funguje aj s bežnou
sondou `[probe]` tlačiarne: vstup sondy sa zopne, keď je tryska na
simulovanom povrchu alebo pod ním. `SIM_SHEET Z=0.5 WARP=0.3
SHAPE=saddle` vytvorí prehnutú podložku, BED_MESH_CALIBRATE ju zmeria.

### Druhý stroj vedľa plazmy

`scripts/sim-printer-stack.sh start|stop|status` spustí ako bežné procesy
používateľa (bez systemd a roota) druhý Linux MCU, klippy so simulovaným
Tridexom, API server na porte 7126 a Studio na porte 8081 (malý proxy
`scripts/studio_dev_proxy.py`). Hlavná simulácia plazmy (služby, port 80)
beží ďalej nezmenená. Zastavenie ukončí iba procesy, ktoré skript spustil.

Obmedzenia simulácie: `microsteps: 2`, koncové spínače sú zopnuté hneď
(referencia iba nastaví polohu), žiadne TMC ovládače ani akcelerometer.

## Testy

- `voron_tridex_sim.test`: IDEX výmena hláv, copy/mirror/single, ohrev,
  ventilátory, M221/M220, pressure advance.
- `voron_tridex_print.test`: PRINT_START (Z tilt, mapa), exclude_object,
  PAUSE/RESUME, T1, PRINT_END, zavedenie a vybratie filamentu.
- `voron_tridex_manta.test`: konfig pre Mantu (slovník STM32H723) s dvomi
  CAN hlavami (slovník STM32G0B1) sa načíta a vykoná tlač aj copy režim.
  PRINT_START tu nie je: v batch režime sonda „narazí" na
  `position_min`, so `z_offset` by mapa vyšla mimo rozsahu fade.
- Regresia tlačového režimu: CI porovnáva výstup upstreamu a forku pre
  všetky pôvodné testy Klippera (0 rozdielov).
- `scripts/studio_print_test.js` (prehliadač, simulácia na 8081).

## Ďalšie kroky na skutočnej tlačiarni

1. Firmvér Manty ako USB-CAN most, firmvér hláv (CAN, 1 Mbit/s) – iba po
   potvrdení LuKa.
2. `canbus_query.py can0`, doplniť UUID, overiť piny `[P]`.
3. PID_CALIBRATE pre obe trysky a podložku, PROBE_CALIBRATE, offset T1
   (kalibračná tlač), Z tilt pozície podľa rámu.
