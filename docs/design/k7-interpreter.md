<!--
Copyright (C) 2026  LuKo
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K7: Interpreter G-kódu z CAM a kontrola programu pred štartom

Stav: **hotové v simulácii, bez korpusu reálnych programov** (čaká sa na
programy zo SheetCAM a Fusion 360).

Modul: `klippy/extras/cnc_program.py` (vytvára ho `[machine]` v CNC režime).

## Problém

Klipper číta jeden príkaz na riadok vo vlastnom štýle. CAM postprocesory
píšu klasický RS274 G-kód:

- viac slov na riadku (`G90 G21 G40 G17`),
- modálny pohyb (`X10 Y20` po `G1` bez opakovania `G1`),
- úvodné nuly (`G01`, `X050.0`), čísla riadkov `N10`,
- komentáre v zátvorkách `( ... )` aj za `;`,
- `G4 P` v **sekundách** (Klipper má milisekundy),
- riadok iba s `F` (nastaví posuv bez pohybu),
- `M0`/`M1` (zastavenie programu operátorom).

## Riešenie

**`CncTranslator`** prekladá každý riadok programu na zoznam príkazov
Klippera. V CNC režime sa cez neho čítajú všetky riadky zo SD karty
(virtual_sdcard). Konzola a makrá ostávajú bez zmeny.

| Vstup z CAM | Výstup |
|---|---|
| `N10 G90 G21 G40 G17` | `G90` (G21, G40, G17 sa ticho prijmú) |
| `G00 X10 Y20`, potom `X30` | `G0 X10 Y20`, `G0 X30` |
| `F2000` | `G1 F2000` (bez pohybu) |
| `G04 P0.5` | `G4 P500` |
| `M00` | `CNC_HOLD` (feed hold, pokračuje sa `CNC_RESUME`) |
| `M30`, `M2`, `T1 M6`, `M7`–`M9` | nič (ticho prijaté) |
| `SET_PIN PIN=x VALUE=1` | bez zmeny (príkazy Klippera prechádzajú) |

**Odmietnuté** (chyba pri kontrole aj pri behu): `G20` (palce), `G41/G42`
(korekcia rádiusu), `G18/G19`, `G90.1`, vŕtacie cykly `G81`–`G83` a `G28`.
`G28` v tomto systéme znamená referovanie, preto ho v programe nepustíme
(Fusion ho na začiatku programu používa ako „choď hore“, postprocesor treba
upraviť). Oblúky s `R` zatiaľ nie sú podporované (len `I/J`).

**`ProgramChecker`** prejde celý súbor bez pohybu so svojou kópiou stavu
(aktívny G54–G59, G92, G10, G90/G91, G53) a hlási:

- body mimo limitov stroja, **vrátane krajných bodov oblúkov** (oblúk môže
  vybehnúť mimo, aj keď začiatok a koniec sú vnútri),
- neplatné oblúky (rôzny polomer na začiatku a konci),
- neznáme príkazy a nepodporované kódy,
- rezný pohyb bez `F`.

Okrem toho vypočíta štatistiku: dĺžka rezu, dĺžka rýchloposuvov, počet
prepálení (`M3`), odhad času a rozsah programu v strojových súradniciach.
Po makre (napr. sondovanie) je Z neznáme, kým ho program znova nenastaví.

**Kontrola pred štartom:** `SDCARD_PRINT_FILE` (aj „Print“ v Mainsaile) je
v CNC režime obalený. Program sa spustí len vtedy, keď sú všetky osi
zreferované a kontrola nenašla chybu. Vypnúť sa to dá `check_on_start:
False` v `[machine]` (neodporúčané). V tlačovom režime je táto voľba chybou
konfigurácie.

V CNC režime sú povolené aj prípony `.nc`, `.ngc`, `.tap` (Moonraker zatiaľ
prijme pri nahrávaní z nich len `.nc`).

## Príkazy a API

- `CNC_CHECK FILENAME=<súbor>` – kontrola bez pohybu, výpis do konzoly.
- Endpoint `cnc/check_file` (parameter `filename`) – výsledok ako JSON.
- Stav `cnc_program.last_check` – súbor, ok, chyby, štatistika (pre UI).

## Testy

- `test/klippy/cnc_program.test` – kontrola SheetCAM a Fusion štýlu,
  kontrola bez referovania, beh programu zo SD.
- `test/klippy/cnc_program_limits.test` (SHOULD_FAIL) – program mimo
  limitov sa nesmie spustiť.
- `scripts/cnc_live_test.py program` – na simulácii cez Moonraker: CAM
  program s komentármi, modálnymi pohybmi, oblúkmi a `M0`; zastaví sa na
  `M0` presne v koncovom bode oblúka, po `CNC_RESUME` dobehne; program
  mimo limitov je odmietnutý a nespustí sa.

## Čo ešte chýba

- **Korpus reálnych programov** zo SheetCAM a Fusion 360 (od LuKa) a test,
  ktorý ich všetky skontroluje a odsimuluje.
- `M3`/`M5` zatiaľ nič nerobia (v konzole „Unknown command“) – príde v K8.
- Oblúky s `R`, palcové programy a korekcia rádiusu podľa potreby.

## Alternatívy

- Prepísať G-kód parser Klippera (`gcode.py`) na plný RS274: zasiahlo by to
  aj tlačový režim a sťažilo preberanie zmien z upstreamu. Zamietnuté.
- Prekladať súbor pri nahrávaní (Moonraker): stratili by sme čísla riadkov
  pôvodného programu a pôvodný súbor. Zamietnuté, prekladá sa za behu.
