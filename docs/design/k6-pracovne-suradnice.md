<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K6: Pracovné súradnice (G54–G59, G92, G10, G53, G43) s uložením

Stav: **hotové v simulácii**.

## Model

Klipper prevádza súradnice G-kódu na strojové cez
`gcode_move.base_position` (stroj = G-kód + base). Modul
`klippy/extras/cnc_coords.py` (objekt `cnc_coords`) v CNC režime skladá
base takto:

```
base = homing_position (Klipper SET_GCODE_OFFSET)
     + offset aktívneho systému (G54..G59)
     + posun G92
     + dĺžková korekcia nástroja (iba Z, G43)
```

Mainsail preto ukazuje polohu v G-kóde (pracovné súradnice) aj strojovú
polohu bez úprav.

## Príkazy

| Príkaz | Význam |
|---|---|
| `G54` … `G59` | výber pracovného systému (uloží sa ako aktívny) |
| `G10 L20 P<n> X.. Y.. Z..` | nastaví nulu: aktuálna poloha bude mať zadané hodnoty v systéme n (P0 = aktívny, P1 = G54 … P6 = G59) |
| `G10 L2 P<n> X.. Y.. Z..` | zapíše offset systému n priamo (strojové súradnice nuly) |
| `G92 X.. Y.. Z..` | dočasný posun: aktuálna poloha bude mať zadané hodnoty; bez osí = nula vo všetkých |
| `G92.1` | zruší posun G92 |
| `G53 G0/G1 X.. Y.. Z..` | jeden pohyb v strojových súradniciach (nemodálne) |
| `G10 L1 P<t> Z..` | dĺžka nástroja t v tabuľke |
| `G43 H<t>` / `G43.1 Z..` / `G49` | zapne korekciu z tabuľky / priamo / vypne |
| `CNC_OFFSETS` | vypíše offsety, G92 a korekciu nástroja |

Po homingu Klipper vynuluje base homovaných osí; `cnc_coords` ho hneď
obnoví, takže offsety platia aj po G28.

## Uloženie

- Offsety G54–G59, aktívny systém a tabuľka nástrojov sa ukladajú do
  `cnc_offsets.json` vedľa `printer.cfg` (zmena: voľba `offsets_file`
  v `[machine]`). Zápis je atómový (dočasný súbor + premenovanie).
- **G92 sa neukladá** (dočasný posun, po reštarte je nulový). Rovnako
  korekcia nástroja (G43) sa po reštarte vypne, tabuľka ostáva.
- V dávkovom režime (`klippy -o`, testy) sa nič nečíta ani neukladá.

## Bezpečnostné pravidlo

Z konzoly sa offsety (G10) nedajú meniť, kým je načítaný program
(beží alebo je pozastavený). Zmena uprostred programu by posunula zvyšok
rezu. Riadky G10 priamo v programe sú povolené.

## Rozdiely oproti tlačovému režimu

- `G92` počíta s pracovným systémom (v tlači mení priamo base).
- Os E sa v CNC režime cez G92 nemení.

## Namerané v simulácii (VM cnc, 2026-12-11)

`scripts/cnc_live_test.py coords`: G10 L20 v G54, G55 cez G10 L2, G53
nemodálne, G92 a G92.1, potom `FIRMWARE_RESTART`: aktívny G55 aj offset
G54 (100, 200) sa obnovili a po G28 išiel stroj presne na nulu G55.
Všetky polohy s presnosťou 0,001 mm.

## Testy

- `test/klippy/cnc_coords.test` (dávkový režim, všetky príkazy).
- `scripts/cnc_live_test.py coords` (živá simulácia vrátane reštartu).
