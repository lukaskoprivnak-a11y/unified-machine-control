<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K8: Nástroj – horák cez relé, arc OK, prepálenie

Stav: **hotové v simulácii**.

Moduly: `klippy/extras/cnc_tool.py` (sekcia `[cnc_tool <meno>]`),
`klippy/extras/sim_io.py` (sekcia `[sim_io]`, iba simulácia),
príkaz `gpio_sim_set` v `src/linux/gpio_sim.c`.

## Čo robí

```
[cnc_tool torch]
driver: relay                 # zatiaľ jediný driver (vreteno, laser neskôr)
pin: gpiochip0/gpio10         # relé horáka
arc_ok_pin: gpiochip0/gpio25  # vstup arc OK zo zdroja (voliteľný)
arc_ok_timeout: 3.0           # [s]
pierce_delay: 0.5             # [s] pevne, neskôr podľa materiálu
pierce_height: 3.8            # [mm] nad Z0 pracovných súradníc (voliteľné)
cut_height: 1.5               # [mm] (voliteľné)
cut_height_feed: 600          # [mm/min]
```

**M3:** (ak je nastavená) rýchloposuv na výšku prepálenia → relé zapnuté →
čaká na arc OK → pierce delay → (ak je nastavená) posuv na výšku rezu.
Ak arc OK nepríde do `arc_ok_timeout`, horák sa vypne a príkaz skončí
chybou „Arc OK not received within 3.0 s“. V programe to znamená chybu
programu a jeho zrušenie (`on_error_gcode: CANCEL_PRINT` → cycle stop).

**M5:** počká na dokončenie pohybu a vypne relé.

**Horák sa vždy vypne** pri feed holde (aj `M0` v programe), cycle stope,
chybe a pri vypnutí MCU (M112, shutdown). Pri shutdowne to robí priamo MCU,
lebo výstup má `shutdown_value` 0 – nezávisí to od hostiteľa.

**Strata oblúka počas rezu** (arc OK zmizne vo fáze „cutting“) spustí feed
hold a hlási „Arc lost - feed hold“. Automatická obnova po strate oblúka
príde neskôr (plazmové míľniky).

**Opätovné zapálenie:** keď sa feed hold uvoľní uprostred rezu, horák sa
pred pokračovaním pohybu znova zapáli (arc OK + pierce delay) na mieste, kde
stroj zastal. Ak sa počas zapaľovania znova stlačí hold, horák zhasne a
zapaľuje sa až po ďalšom resume.

Stav pre UI: `cnc_tool torch` → `output`, `arc_ok`, `phase` (off, igniting,
piercing, cutting, held), `program_on`, `pierce_count`, `arc_lost_count`,
`last_error`.

## Rozhodnutia

- **M3/M5 najprv počkajú na dokončenie pohybu** (`wait_moves`) a relé
  prepnú „teraz + 100 ms“. Žiadna udalosť relé teda nie je naplánovaná do
  budúcnosti, ktorú by feed hold mohol skrátiť (vypnutie pri holde je vždy
  posledná udalosť na pine a nikdy nepríde po neskôr naplánovanom zapnutí).
  Cena: na začiatku a konci každého rezu stroj zastaví – pri plazme je to
  aj tak potrebné (prepálenie, vypnutie oblúka).
- Opätovné zapálenie beží cez háčik `register_pre_move_hook` v
  `cnc_motion`: pred každým segmentom sa zistí, či treba zapáliť. Háčik beží
  v kontexte G-kódu, takže môže čakať na arc OK bez blokovania reaktora.
- Výšky prepálenia a rezu sú voliteľné. Keď ich SheetCAM píše do programu
  sám, v konfigu sa nechajú prázdne. Neskôr ich nahradí dotyk plechu
  (TOUCH_OFF / G38) a tabuľka materiálov.
- Toto **nie je bezpečnostná funkcia**. Hardvérový E-stop musí odpojiť relé
  aj plazmový zdroj bez softvéru.

## Simulácia (sim_io)

`gpio_sim_set pin=%u value=%c` je nový príkaz MCU, ktorý existuje **iba**
v simulovanom firmvéri (`CONFIG_LINUX_GPIO_SIM`). Modul `[sim_io]` ho pri
štarte hľadá a ak ho MCU nepozná (skutočná doska), skončí chybou
konfigurácie – na reálnom stroji sa teda spustiť nedá.

- `SIM_INPUT PIN=<pin> VALUE=0|1` – nastaví elektrickú úroveň vstupu.
- `[sim_io] plasma_arc_ok_pin` – falošný plazmový zdroj: arc OK príde
  `plasma_arc_delay` (0,2 s) po zapnutí relé, zmizne po vypnutí.
- `SIM_ARC FAIL=1` – oblúk nezapáli (test timeoutu), `SIM_ARC LOSS=1` –
  oblúk zhasne hneď (test straty oblúka).

SIM príkazy sú v CNC režime „realtime“ (nečakajú na dokončenie bežiaceho
riadku G-kódu), lebo simulujú signál zvonka.

V dávkovom režime testov (`klippy -o`) nie je MCU, preto sa arc OK
považuje za prijatý.

## Testy

- `test/klippy/cnc_tool.test` – M3/M5, hold a resume počas rezu, stop,
  SIM príkazy.
- `test/klippy/cnc_tool_printer.test` (SHOULD_FAIL) – `[cnc_tool]`
  v tlačovom režime.
- `test/klippy/sim_io_real_mcu.test` (SHOULD_FAIL) – `[sim_io]` so
  skutočným MCU (atmega2560).
- `scripts/cnc_live_test.py torch` – na simulácii: M3 s výškami, strata
  oblúka → hold a vypnutý horák (~0,75 s vrátane odozvy cez Moonraker),
  opätovné zapálenie po resume, hold operátorom, cycle stop počas rezu,
  chýbajúci arc OK v programe → horák vypnutý, program zastavený s chybou.
- M112 počas horenia: stav horáka `output 0`, po FIRMWARE_RESTART všetko
  vynulované (overené ručne).

## Čo chýba (potrebuje hardvér alebo neskoršie míľniky)

- Skutočná odozva relé a arc OK na Mante M8P (meranie oneskorenia).
- Obnova po strate oblúka, THC, tabuľka materiálov (plazmové míľniky P).
