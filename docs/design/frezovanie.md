<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# CNC fréza: vreteno, chladenie, nástroje a panel frézy

Stav: hotové a otestované iba v simulácii (2026-12-12). Na skutočnom
stroji neodskúšané – fréza 1000 × 600 mm zatiaľ neexistuje.

## Čo vzniklo

| Súbor | Čo to je |
|---|---|
| `klippy/extras/cnc_spindle.py` | vreteno `[cnc_spindle]`: relé, PWM, 0–10 V, VFD cez Modbus RTU |
| `klippy/extras/cnc_coolant.py` | chladenie `[cnc_coolant]`: M7 hmla, M8 kvapalina, M9 vypnúť |
| `klippy/extras/cnc_toolchange.py` | výmena nástroja `[cnc_toolchange]`: T, M6, dotykový snímač nástroja |
| `klippy/extras/cnc_coords.py` | tabuľka nástrojov (dĺžka, priemer, názov), referencia snímača, G43/G49 |
| `klippy/extras/cnc_program.py` | preklad T, S, M6, M7/M8/M9 v programoch |
| `config/sample-mill-1000x600-sim.cfg` | fréza 1000 × 600 mm v simulácii (simulovaný VFD) |
| `config/sample-mill-1000x600-manta-m8p-v2.cfg` | tá istá fréza na Mante M8P v2 (plán, TODO hodnoty) |
| `scripts/sim-machine-stack.sh mill` | simulovaná fréza vedľa plazmy (port 7127, Studio 8082) |
| `scripts/mill_live_test.py` | živé testy na simulovanej fréze |
| `scripts/studio_mill_test.js` | prehliadačový test panelov frézy |
| `studio/app/js/mill.js` | panel vretena, banner výmeny nástroja, záložka Nástroje |
| `test/klippy/mill_*.test`, `cnc_spindle*.test` | batch testy (aj chybné konfigy) |

## Vreteno

Typ vybraný voľbou `driver`:

| driver | výstupy | otáčky |
|---|---|---|
| `relay` | `enable_pin` (stykač, vstup FWD meniča) | nie, iba zap/vyp |
| `pwm` | `enable_pin` + `pwm_pin` (+ `dir_pin`) | strieda PWM medzi `min_power` a `max_power` |
| `analog` | ako pwm, PWM ide do prevodníka 0–10 V | to isté, `pwm_cycle_time` podľa prevodníka |
| `modbus` | USB-RS485 na hostiteľovi, žiadny pin na doske | frekvencia do registra meniča, spätné čítanie |

- **M3 / M4 S…** najprv počká na dokončenie pohybov, potom zapne vreteno
  a čaká, kým je na otáčkach: s Modbus spätnou väzbou kým výstup meniča
  nie je v tolerancii (`at_speed_tolerance`), inak čas rozbehu
  `spin_up_time` úmerný zmene otáčok. Zmena smeru najprv vreteno zastaví.
- **M5** čaká na dobeh (`spin_down_time` alebo spätná väzba).
- **S bez M3** v programe (`CNC_SPINDLE_SPEED`) zmení otáčky bežiaceho
  vretena. Otáčky mimo `min_rpm`–`max_rpm` sa obmedzia a vypíše sa
  hlásenie.
- **Korekcia otáčok** `CNC_SPINDLE_OVERRIDE S=10..200` je okamžitý príkaz
  (nečaká vo fronte), menič sa dorovná sám.
- Feed hold vreteno **nechá bežať** (nástroj nesmie zastať v materiáli),
  cycle stop, chyba programu a shutdown ho vypnú.
- **Modbus**: zápis registra (funkcia 6), čítanie (funkcia 3), CRC16. I/O
  beží v samostatnom vlákne, aby neblokovalo plánovač. Registre sa píšu aj
  hexadecimálne (`0x2000`). `serial: simulated` je vstavaný simulovaný
  menič s rampou (pre simuláciu a testy). Počas behu sa výstupná
  frekvencia číta každých 0,5 s pre zobrazenie v Studiu.
- Bezpečnosť: vreteno **nie je bezpečnostná funkcia**. E-stop musí cez
  bezpečnostné relé odpojiť povolenie meniča alebo stykač sám, bez
  softvéru.

Rozhodnutie: jeden modul s voľbou `driver` namiesto samostatných modulov
pre každý typ – M3/M4/M5 sú pre všetky rovnaké, líši sa iba výstup.
Alternatíva (Klipper `[output_pin]` + makrá) nevie čakať na otáčky ani
čítať menič.

## Chladenie

`mist_pin` (M7) a `flood_pin` (M8), M9 vypne oboje. `off_on_hold: True`
vypne chladenie aj pri feed hold. Cycle stop ho vypne vždy.

## Nástroje a výmena

- Tabuľka nástrojov je v `cnc_offsets.json` spolu s pracovnými
  súradnicami: dĺžka, priemer a názov. `CNC_TOOL_SET T= LENGTH= DIAMETER=
  NAME=`, `CNC_TOOL_DELETE T=`, `G10 L1 P<n> Z<dĺžka> R<polomer>`.
- **T<n>** vyberie ďalší nástroj, **M6** ho vymení:
  1. zastaví vreteno a počká na dobeh, vypne chladenie,
  2. zdvihne Z na `change_z` a prejde na `change_x/y`,
  3. pozastaví stroj s hlásením „vlož nástroj T<n>“ – operátor vymení
     nástroj a stlačí **Štart** (alebo Pokračovať v Studiu),
  4. ak je snímač nástroja a existuje referencia, nástroj zmeria,
  5. zapne G43 s dĺžkou nového nástroja a vráti sa na `change_z`.
- **Stop počas čakania** výmenu zruší: nástroj vo vretene zostáva
  nezmenený a program sa ukončí s chybou.
- **Meranie**: dotyk rýchlo (`setter_feed`), odskok 2 mm, dotyk pomaly
  (`setter_slow_feed`). Sonda nikdy nejde pod dolný limit Z.
  Dĺžka = Z dotyku − Z referencie. Referenciu meria
  `CNC_TOOL_MEASURE REFERENCE=1` – nástroj, ktorým sa nastavuje nula Z
  obrobku. Bez referencie M6 nástroj nemeria (iba to oznámi).
- Snímač nástroja a dotyková doska zdieľajú vstup `[cnc_probe]`.

## Studio

- Záložka **Prevádzka**: panel „Vreteno a chladenie“ – stav (stojí /
  rozbieha sa / na otáčkach / dobieha), otáčky skutočné a žiadané,
  nástroj vo vretene, tlačidlá M3 / M4 / M5 (otáčky z klávesnice,
  bežiaci smer je zvýraznený), korekcia otáčok ±10 %, prepínače hmly a
  chladenia.
- **Banner výmeny nástroja** cez celú šírku na každej záložke s názvom
  nástroja a tlačidlom „Nástroj vložený – pokračovať“.
- Záložka **Nástroje** (iba fréza): tabuľka nástrojov, úprava (číslo,
  názov, priemer, dĺžka), vloženie do vretena (M6), meranie dĺžky a
  referencie na snímači, stav dĺžkovej korekcie a referencie. Úpravy
  tabuľky smie Nastavovač a Správca.

## Testy (2026-12-12)

| Test | Výsledok |
|---|---|
| batch testy jadra (`mill_sim`, `mill_manta`, `cnc_spindle*`, aj chybné konfigy) | OK |
| živé testy `scripts/mill_live_test.py` (vreteno, chladenie, výmena nástroja, program) | 4/4 |
| prehliadač `scripts/studio_mill_test.js` (1280×1024, 1920×1080, SK/EN, 44 px) | 38/38 |
| regresia: hlavný test Studia (plazma) a test záložky Tlač | 158/158, 36/36 |

Namerané v simulácii: M3 0 → 18 000 ot/min za 2,9 s (rampa 4 s na
24 000), reverz 3,99 s, korekcia 50 % bez čakania; referencia snímača
−60,000, nástroj o 5 mm dlhší nameraný 4,988–5,000 mm.
