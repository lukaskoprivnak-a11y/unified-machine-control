<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K4: Feed override a rapid override

Stav: **hotové v simulácii**.

## Feed override (posuv) 10–200 %

- Ovláda sa štandardným `M220 S<percent>`, teda aj posuvníkom
  „Speed factor“ v Mainsaile. Hodnota je v `gcode_move.speed_factor`,
  takže Mainsail ju zobrazuje bez úprav.
- V CNC režime sa hodnota obmedzí na `min_feed_override` až
  `max_feed_override` (predvolene 10 a 200 %, sekcia `[machine]`).
  `M220 S300` nastaví 200 %, `M220 S1` nastaví 10 %.
- **Účinok aj uprostred riadku:** v Klipperi sa `M220` prejaví až od
  ďalšieho riadku G-kódu. `cnc_motion` prepočíta rýchlosť každého
  ďalšieho úseku (rýchlosť z G-kódu × aktuálny override / override na
  začiatku riadku), takže zmena sa prejaví počas dlhého rezu.
- `M220` poslaný cez API obchádza G-kódový mutex (ako hold), takže
  posuvník reaguje aj počas dlhého riadku.
- Na rýchloposuvy (G0) sa feed override neuplatňuje (zvyk z CNC).

## Rapid override (rýchloposuv)

- **G0 je v CNC režime rýchloposuv:** ide maximálnou rýchlosťou stroja
  (`max_velocity` z `[printer]`) × rapid override, bez ohľadu na F.
  F na riadku G0 sa iba zapamätá ako modálny posuv (ako v LinuxCNC a
  FluidNC). V tlačovom režime ostáva G0 rovnaké ako G1 (Klipper).
- `CNC_RAPID_OVERRIDE S=25|50|100` (1–100 %), bez parametra vypíše
  aktuálnu hodnotu. Cez API tiež bez čakania na mutex.

## Plynulosť (bez skoku rýchlosti)

Zmena rýchlosti platí pre úseky, ktoré ešte neboli poslané do toolheadu.
Lookahead Klippera prepočíta prechod medzi starou a novou rýchlosťou so
zrýchlením stroja, nikdy nie skokom. Spomalenie je vždy možné, lebo
lookahead drží dosť pohybov na úplné zastavenie.

## Namerané v simulácii (VM cnc, 2026-12-11, H_c 0,3 s)

`scripts/cnc_live_test.py overrides`, rovný rez 50 mm/s, max_accel 500.
Čas od príkazu po dosiahnutie novej rýchlosti (±3 %, vrátane oneskorenia
dotazov cez Moonraker):

| Zmena | Čas |
|---|---|
| 100 % → 50 % (25 mm/s) | 0,50 s |
| 50 % → 200 % (100 mm/s) | 0,75 s (z toho 0,15 s samotné zrýchlenie) |
| `M220 S5` → obmedzené na 10 % | dosiahnuté 5 mm/s |
| G0 s rapid override 50 % | 75 mm/s, dosiahnuté za 0,37 s |

Reakcia je zhruba H_c + dĺžka úseku + zrýchlenie, teda „do jedného
horizontu“ podľa návrhu. Rýchlejšia reakcia (preplánovanie ako pri hold)
je možná neskôr, ak bude treba.

## Obmedzenia

- Override sa neuplatňuje na pohyby už zapísané v lookahead/trapq (max.
  jeden horizont).
- Rýchlosť vretena (spindle override) príde s modulom frézy, pre plazmu
  netreba.

## Testy

- `test/klippy/cnc_overrides.test`: M220 s obmedzením, CNC_RAPID_OVERRIDE,
  G0 ako rýchloposuv.
- `scripts/cnc_live_test.py overrides` (živá simulácia).
