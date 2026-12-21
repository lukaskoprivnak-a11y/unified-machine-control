# Pokračovanie po prerušení (v0.4.0-rc.6)

## Čo sa rozhodlo
Pokračovanie sa **nerobí „tajne“ v jadre**. Jadro iba zaznamenáva bod prerušenia, hostiteľ z neho
vyrobí **obyčajný G-kód súbor** (`gcodes/_resume/<program>_resume.gcode`), operátor ho vidí,
potvrdí a spustí ako každú inú úlohu. Dôvody: kontrola človekom, jedna cesta vykonávania (rovnaké
kontroly, História, bezpečnosť), jednoduché testovanie bez stroja. Alternatíva (jadro samo „pretočí“
program na riadok) by obchádzala kontrolu programu a bola by ťažko overiteľná.

## Záznam (jadro: `klippy/extras/cnc_resume.py`)
- Pri behu programu sa 10× za sekundu vzorkuje: súbor, **bajtový offset vykonávaného riadku**
  (`virtual_sdcard.file_position` – riadok je zablokovaný v pohybe, kým sa vykonáva), poloha stroja
  a pracovná poloha (G54…), modálny stav (G90/G91, posuv, override, WCS, nástroj, materiál,
  stav horáka, bezpečná výška), stav a dôvod prerušenia.
- Zápis do `unimo_resume.json` (atomicky, ~1×/s a **okamžite pri prerušení**), preto prežije
  E-STOP, reštart jadra aj výpadok. Dokončený program záznam zmaže, STOP/pauza/strata oblúka/E-STOP ho
  ponechajú (`stopped`, `paused`, `estop`, `error`, `interrupted`).
- **Poloha po E-STOP a reštarte nie je dôveryhodná** (`position_trusted=false`), kým sa stroj
  nereferuje (G28) alebo operátor polohu ručne nepotvrdí (`CNC_RESUME_TRUST`).
- G-kódy: `CNC_RESUME_CLEAR` (zabudnúť záznam), `CNC_RESUME_TRUST`.

## Generátor (Link: `link/components/studio_resume.py`)
Prejde program ako jednoduchý interpret (G20/G21, G90/G91, G0–G3 vrátane oblúkov I/J a R, M3/M5,
posuv) a zistí stav pred každým riadkom. Tri režimy:
1. **point** – od miesta prerušenia (priemet bodu na dráhu; oblúk si zachová stred).
2. **back X mm** – späť po dráhe o X mm v rámci aktuálneho rezu (cez riadky aj oblúky); nikdy
   nezájde za začiatok rezu (prepálenie, posledný `M3`) ani za presun G0.
3. **line** – od zvoleného riadku alebo dielu (komentár `(3: názov)` z Unimo CAM).

Výstup vždy: `M5` (horák vypnúť a zdvihnúť) → zopakovanie **nastavovacích riadkov** programu
(jednotky, G90/G91, WCS, G43, M220, `SET_CNC_TOOL` – iba bezpečný zoznam, nič čo hýbe, zapaľuje
alebo sonduje) → `G90` → zdvih na bezpečnú výšku → presun nad bod štartu → pôvodný riadok `M3`
(nové prepálenie so všetkým, čo robí cyklus prepálenia) → zvyšok rezu → pôvodné riadky programu.
Pri G91 sa po úvodnej časti obnoví G91, pri chýbajúcom slove G0–G3 sa doplní modálne.

Bezpečná výška: zadaná, inak najvyššie Z z G0 v programe, inak bezpečná výška horáka (Z0 = plech);
ak nie je nič, jediný zdvih je `M5` a pridá sa upozornenie.

## Studio
- Pri zázname bez bežiacej úlohy sa nad náhľadom zobrazí lišta „Program bol prerušený: dôvod“
  s tlačidlom **Pokračovať…**.
- Okno: dôvod, riadok, poloha, materiál; voľba režimu (pri strate oblúka sa predvolí „späť“, 5 mm);
  **Pripraviť** vytvorí súbor a v náhľade označí miesto prerušenia (krížik) a štart (kosoštvorec).
- **Spustiť** je zakázané, kým poloha nie je overená (po E-STOP/reštarte: referuj alebo potvrď
  polohu) a kým stroj nie je referovaný. Pred štartom je potvrdenie; materiál sa znova nastaví podľa
  záznamu; potom beh ako bežný štart (číslo zákazky do Histórie).

## Testy
`test/studio/test_resume.py` (generátor, 26 testov), `test/studio/resume_test.mjs` (Studio),
živé na simulácii: `cnc_live_test.py resume_record resume_estop resume_run`.

## Obmedzenia (zatiaľ)
- Zdrojom pravdy je program: ak sa súbor po prerušení zmenil, riadok nemusí sedieť (Studio hlási
  len chýbajúci súbor).
- Priamočiare riadky s `G53`, `G92`, `G10`, sondovaním sa považujú za neznáme (nepokračuje sa cez ne).
- Prerušenie v rezanej slučke po opakovanom prerušení pokračovacieho programu sa chápe ako nový program.
