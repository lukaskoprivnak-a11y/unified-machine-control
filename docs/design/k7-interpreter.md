<!--
Copyright (C) 2026  Lukáš Koprivňák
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

**Odmietnuté** (chyba pri kontrole aj pri behu): `G20` a `G70` (palce),
`G41/G42` (korekcia rádiusu v riadení – hlásenie radí nastaviť v CAM
operácii typ korekcie „In computer“), `F0` a záporný posuv, `G18/G19`, `G90.1`, vŕtacie cykly `G81`–`G83` a `G28`.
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

V CNC režime sú povolené aj prípony `.nc`, `.ngc`, `.tap`. Nahrávanie
`.tap` cez Moonraker funguje (overené živým testom `mach3`).

## Dialekt Fusion 360 „Mach3 Plasma“ (2026-12-12)

Fusion zatiaľ nie je k dispozícii, preto sme stiahli oficiálny postprocesor
**Mach3 Plasma** z knižnice Autodesku (cam.autodesk.com/hsmposts, revízia
44253) a podľa jeho kódu odvodili formát výstupu. Súbor `.cps` je
„All rights reserved“ – **v repozitári nie je**, prevzali sme iba poznatky
o formáte. Testovacie programy sú **syntetické** (napísané naším
generátorom v tomto formáte), v hlavičke to majú výslovne uvedené a treba
ich **overiť na skutočnom výstupe z Fusionu**.

Formát postu (predvolené nastavenia):

- komentár programu, `N10 G90`, `N15 G71` (G71 = mm v Mach3), čísla blokov
  po 5, slová oddelené medzerou, čísla s bodkou (`10.`, `P1.`),
- každá operácia: prázdny riadok, `(2D Profile1)`, `G0 X Y`, **`M3`, hneď
  `G4 P<pierce delay v s>`** (predvolene 1 s), rezy `G1`/`G2`/`G3` s `I J`
  (inkrementálne), modálne X/Y/F (nezmenená súradnica sa nepíše),
  `M5` a prázdny riadok, na konci `M30`, prípona `.tap`,
- oblúky najviac 180° – plný kruh (diera) sú **dva polkruhy**,
- bez osi Z (`useZAxis` vypnuté): program nemá žiadne Z, výšky robí M3,
- so Z: `G0 Z<výška + pierceHeight>` pred M3, po M3 a G4 `G1 Z<rez> F`,
- so sondou (`probe`): `G31 Z-100. F<vstupný posuv>` a `G92 Z<offset>`
  pred každým prepálením,
- korekcia „In control“ píše `G1 G41/G42 X Y F` a `G40` na výjazde,
- rýchloposuvy môžu byť `G1 … F2500.` (voľba `useG0` vypnutá).

Úpravy interpretera:

| Kód | Správanie |
|---|---|
| `G71` / `G70` | mm sa ticho prijme / palce sa odmietnu |
| `G41`, `G42` | chyba s radou: v CAM nastaviť korekciu „In computer“ |
| `F0`, `F` ≤ 0 | chyba (v CAM chýba rezný posuv), predtým delenie nulou v odhade času |
| `G31 Z F` | sonda ako `G38.2` (chyba bez kontaktu), cieľ za rozsahom stroja sa posunie na hranicu, príliš veľký F sa zníži na `max_speed` sondy |
| `G4` hneď po `M3` | M3 už čakal `pierce_delay` horáka, `G4` čaká len zvyšok – platí **dlhší** z oboch, nie súčet; kontrola upozorní |
| Z v programe počas rezu | kontrola upozorní, že M3 tiež ide na výšku prepálenia/rezu z `[cnc_tool]`; po M3 platí Z programu |
| `G92 Z` po sonde | Z ďalej vzťahované k materiálu, kontrola ho voči limitom nekontroluje (upozornenie) |

Mach3 pri `G31` bez kontaktu pokračuje, my zastavíme s chybou – pre plazmu
s plávajúcou hlavou je to bezpečnejšie (horák by inak ostal na spodnom
limite).

Syntetické programy v `test/klippy/cnc_program/`:

| Súbor | Obsah |
|---|---|
| `mach3_contour.tap` | doska 200×120 R10, jeden vonkajší obrys s nájazdom/výjazdom oblúkom |
| `mach3_holes.tap` | príruba 150×100, 4 diery Ø12 a Ø40 v strede (dva polkruhy), obrys nakoniec |
| `mach3_arcs.tap` | konzola s drážkou, vypuklými a vydutými oblúkmi a esíčkom (G2/G3) |
| `mach3_multi_part.tap` | rozmiestnenie 3 dielov v troch operáciách (doska s dierou, podložka, doštička) |
| `mach3_z_probe.tap` | nastavenie postu so Z a sondou (`G31`, `G92 Z`, výšky v programe) |
| `mach3_g41.tap`, `mach3_f0.tap` | chybové prípady (korekcia v riadení, F0) |

## Príkazy a API

- `CNC_CHECK FILENAME=<súbor>` – kontrola bez pohybu, výpis do konzoly.
- Endpoint `cnc/check_file` (parameter `filename`) – výsledok ako JSON.
- Stav `cnc_program.last_check` – súbor, ok, chyby, štatistika (pre UI).

## Testy

- `test/klippy/cnc_program.test` – kontrola SheetCAM a Fusion štýlu,
  kontrola bez referovania, beh programu zo SD.
- `test/klippy/cnc_program_limits.test` (SHOULD_FAIL) – program mimo
  limitov sa nesmie spustiť.
- `test/klippy/cnc_program_mach3.test` – kontrola všetkých syntetických
  Mach3 programov a beh programu s viacerými dielmi;
  `cnc_program_mach3_g41.test` a `cnc_program_mach3_f0.test` (SHOULD_FAIL)
  – chybné programy sa nespustia.
- `scripts/cnc_live_test.py mach3` – na simulácii: kontrola bez chýb,
  odmietnutie G41 a F0, `G4` po `M3` predĺži prestávku len o rozdiel
  (nie súčet), program s dierami (6 prepálení), program so Z a `G31` na
  simulovanom plechu (2 sondovania, kontakt na povrchu).
- `scripts/cnc_live_test.py program` – na simulácii cez Moonraker: CAM
  program s komentármi, modálnymi pohybmi, oblúkmi a `M0`; zastaví sa na
  `M0` presne v koncovom bode oblúka, po `CNC_RESUME` dobehne; program
  mimo limitov je odmietnutý a nespustí sa.

## Čo ešte chýba

- **Overenie na skutočnom výstupe z Fusionu**: syntetické `mach3_*.tap`
  porovnať s programom z Fusionu (rovnaký diel, predvolené nastavenia
  postu), rozdiely opraviť, reálne programy pridať do korpusu (aj zo
  SheetCAM).
- Voľba `program_heights: auto` (návrh v `postprocesor-a-dlhe-profily.md`):
  ak program obsahuje Z, M3 by výšky z `[cnc_tool]` vynechal. Zatiaľ len
  upozornenie v kontrole.
- Oblúky s `R`, palcové programy a korekcia rádiusu podľa potreby.

## Alternatívy

- Prepísať G-kód parser Klippera (`gcode.py`) na plný RS274: zasiahlo by to
  aj tlačový režim a sťažilo preberanie zmien z upstreamu. Zamietnuté.
- Prekladať súbor pri nahrávaní (Moonraker): stratili by sme čísla riadkov
  pôvodného programu a pôvodný súbor. Zamietnuté, prekladá sa za behu.
