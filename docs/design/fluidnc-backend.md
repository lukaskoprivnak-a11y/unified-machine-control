<!--
Copyright (C) 2026  LuKo
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# FluidNC backend pre Unimo Studio

Stav: rozpracované (2026-12-12). Plazmový stôl zostáva na doske Doberman
(ESP32, FluidNC) a Unimo Studio ho ovláda. Unimo jadro (K1–K12) zostáva
pre Klipper dosky (Manta pôjde do Vorona). Z jadra sa nič nemaže.

## Rozhodnutie: most, ktorý sa tvári ako jadro

```
 Studio (prehliadač, dotykový monitor)
   │ websocket JSON-RPC (ako doteraz)
 Unimo Link (Moonraker) ── studio_access (role), súbory, databáza
   │ unix socket, protokol jadra (ako Klippy)
 Most FluidNC  (link/fluidnc/bridge.py)
   │ telnet :23 (alebo USB sériová linka) + HTTP na súbory
 Doberman ESP32 s FluidNC
```

Most beží na Raspberry Pi vedľa Unimo Link. Na strane Unimo Link
odpovedá na rovnakom unix sockete a rovnakým protokolom ako jadro
(Klippy): `info`, `objects/list`, `objects/query`, `objects/subscribe`,
`gcode/script`, `emergency_stop`, `pause_resume/*`. Príkazy a stav
prekladá na protokol grbl/FluidNC.

Prečo:
- Studio, role so serverovou ochranou, správa súborov, zálohy a
  aktualizácie fungujú bez zmeny. Studio iba skryje funkcie, ktoré FluidNC
  nemá (zoznam posiela most v objekte `machine.features`).
- Jedno rozhranie pre oba backendy, ako chce cieľ projektu.
- Na dosku sa pripája iba jeden klient (most). Viac panelov (dotykový
  monitor, mobil, PC) ide cez Unimo Link a FluidNC nevyhadzuje spojenia.

Alternatívy:
- Studio sa pripája priamo z prehliadača na websocket FluidNC.
  Zamietnuté: FluidNC nemá role ani prihlásenie, takže operátor by mohol
  meniť `config.yaml`. Websocket WebUI 3 navyše prijme iba jedno spojenie
  a súbory sa cezeň nahrať nedajú.
- Vlastný server namiesto Unimo Link. Zamietnuté, lebo by sa duplikovali
  súbory, databáza, role a zálohy.

## Pripojenie k doske

| Spôsob | Na čo | Poznámka |
|---|---|---|
| telnet (TCP 23) | príkazy, stav `?`, okamžité znaky (`!` `~` Ctrl-X, korekcie) | predvolené, cez WiFi |
| USB sériová linka 115200 | to isté | voliteľné. Otvorenie portu ESP32 môže dosku reštartovať, preto most port drží otvorený a pri štarte nič neposiela, kým doska neohlási verziu |
| HTTP (port 80) | nahratie, zoznam, stiahnutie a mazanie súborov (LocalFS, SD), príkazy `/command?plain=` | cesty sa overia na skutočnej verzii FluidNC (pozri Otvorené otázky) |

Most sa pýta na stav `?` 5× za sekundu. Pri výpadku spojenia:
- stav v Studiu prejde na „odpojené“ (`webhooks.state: shutdown` so
  správou „FluidNC nedostupný“),
- **program na doske beží ďalej**, lebo sa spúšťa z pamäte dosky (nižšie),
- most sa pripája znova každé 2 s. Po pripojení zistí stav (`?`, `$#`,
  `$G`, SD priebeh) a pokračuje v sledovaní. Nikdy nič znova neposiela.

## Preklad príkazov Studia

| Studio / Unimo jadro | FluidNC |
|---|---|
| `CNC_JOG X=10 F=1000` | `$J=G91 G21 X10 F1000` |
| `CNC_JOG_START AXIS=X DIR=1 F=…` | `$J=` na koniec rozsahu osi; `CNC_JOG_STOP` alebo výpadok `CNC_JOG_KEEPALIVE` → `0x85` (zrušenie jogu) |
| `CNC_HOLD` / `PAUSE` | `!` (feed hold) |
| `CNC_RESUME` / `RESUME` | `~` (cycle start) |
| `CNC_STOP` / `CANCEL_PRINT` | `!`, potom po zastavení `Ctrl-X` (reset) a `$X` iba ak netreba referovať |
| emergency_stop | `Ctrl-X` (soft reset). Skutočný E-STOP je hardvérový na doske |
| `FIRMWARE_RESTART` / `RESTART` | `Ctrl-X`, opätovné načítanie stavu |
| `M220 S110` | korekcia posuvu cez okamžité znaky 0x90–0x94 (krok 10 % a 1 %) |
| `CNC_RAPID_OVERRIDE S=50` | 0x95 / 0x96 / 0x97 (100 / 50 / 25 %) |
| `G28` | `$H` |
| `G10 L20 P0 X0`, `G54`…`G59` | rovnako (grbl to pozná) |
| `TOUCH_OFF` (plazma) | `G38.2 Z-… F…`, odskok, `G10 L20 P0 Z<offset>` |
| sondovanie Studia | `G38.2` s vyhodnotením `[PRB:x,y,z:1]` |
| `SDCARD_PRINT_FILE FILENAME=…` (štart) | nahratie programu na dosku (ak tam nie je rovnaký) a `$SD/Run=` alebo `$LocalFS/Run=` |
| `CNC_CHECK FILENAME=…` | kontrola v moste: rozsah osí, dĺžka rezu, počet prepichnutí, odhad času |
| ostatný G-kód (M3, M5, G0…) | posiela sa riadok po riadku, každý čaká na `ok` |

Príkazy, ktoré FluidNC nemá (mapa plechu, `SET_CNC_TOOL` s THC…), most
odmietne zrozumiteľnou chybou „s FluidNC nedostupné“.

## Stav pre Studio

Most skladá rovnaké objekty, aké posiela jadro, aby Studio nemuselo
rozlišovať backend:

| Objekt | Z čoho |
|---|---|
| `webhooks` | spojenie s doskou, ALARM |
| `machine` | `type` z konfigu mosta, `backend: fluidnc`, `features`, verzia FluidNC |
| `toolhead`, `motion_report` | `MPos`, rýchlosť z `FS`, referované osi, rozsah z `config.yaml` |
| `gcode_move` | `WCO` (pracovné súradnice), korekcia posuvu |
| `cnc_motion` | stav Run / Jog / Hold:0 / Hold:1, korekcie `Ov` |
| `cnc_coords` | aktívne G54–G59 (`$G`) a ich hodnoty (`$#`) |
| `cnc_safety` | Alarm (kód a text), potreba referovania |
| `cnc_probe` | posledný `[PRB:…]` |
| `cnc_tool torch` | horák zapnutý (M3/M5 z `$G`) |
| `print_stats`, `virtual_sdcard` | beh programu z pamäte dosky, priebeh `SD:` v stave |
| `cnc_program` | výsledok kontroly programu |

## Programy

1. Program sa nahrá do Unimo Link ako doteraz (záložka Súbory).
2. Pri štarte ho most nahrá na dosku (SD karta, inak LocalFS), ak tam
   ešte nie je s rovnakou veľkosťou, a spustí ho na doske.
3. Doska program vykonáva sama. Výpadok WiFi ani reštart Raspberry Pi rez
   nezastaví. E-STOP a zastavenie fungujú na doske aj bez mosta.
4. Most sleduje priebeh (`SD:percento,súbor` v stave). Studio podľa toho
   kreslí odrezanú časť v náhľade (ako pri jadre, podľa polohy).

## config.yaml

- Nastavenie → Konfigurácia ukáže `config.yaml` z dosky (iba Správca;
  Unimo Link to stráži na serveri).
- Pred každou zmenou most stiahne aktuálny súbor do
  `config/fluidnc_backups/config-<dátum>.yaml` v Unimo Link.
- Uloženie nahrá nový súbor na dosku. FluidNC ho načíta až po reštarte
  dosky, preto Studio ponúkne reštart iba so samostatným potvrdením a nikdy
  počas behu programu.
- Pri vývoji sa na skutočnú dosku nič nenahráva bez súhlasu LuKa.

## Tabuľka funkcií

| Funkcia | Unimo jadro | FluidNC | V Studiu pri FluidNC |
|---|---|---|---|
| Stav, poloha, pracovné súradnice | áno | áno | rovnako |
| Referovanie | áno | áno (`$H`) | rovnako |
| Jog krokový a plynulý | áno | áno (`$J=`, 0x85) | rovnako |
| Feed hold / pokračovať / stop | áno | áno | rovnako |
| Korekcia posuvu | 1–200 % plynulo | 10–200 % po 1 % | rovnako |
| Korekcia rýchloposuvu | plynulo | 25 / 50 / 100 % | iba tieto tri tlačidlá |
| G54–G59, G10 L20 | áno | áno | rovnako |
| Sondovanie G38.2, dotyk plazmy | áno | áno | rovnako |
| Horák M3/M5 | áno, s Arc OK a prepichovaním | iba zapnúť/vypnúť | Arc OK a fázy označené „iba Unimo jadro“ |
| Čakanie na Arc OK, strata oblúka | áno | nie (iba G4 v programe) | skryté |
| THC (výška podľa napätia) | áno | nie | skryté |
| Mapa plechu | áno | nie | skryté |
| Delenie dlhých profilov | áno | nie | skryté |
| Tabuľka materiálov | áno, nastavuje horák | iba na čítanie | označené |
| Kontrola programu | v jadre | v moste (rozsah, dĺžka, prepichnutia) | rovnako |
| Beh programu | z Raspberry Pi | z pamäte dosky (odolné voči WiFi) | rovnako |
| Konzola | áno | áno | rovnako |
| Úprava konfigu | `printer.cfg` | `config.yaml` | iba Správca, so zálohou |
| Vreteno, chladenie, nástroje (fréza) | áno | základ (M3/M4/M5 S, M7/M8/M9) | tabuľka nástrojov skrytá |
| Viac MCU, CAN | áno | nie | – |

## Testy bez dosky

- `link/fluidnc/emulator.py`: emulátor FluidNC (telnet, HTTP súbory,
  stav, jog, hold, korekcie, G54–G59, G38.2 na simulovaný plech, beh z
  LocalFS/SD s priebehom, ALARM pri štarte).
- `test/fluidnc/`: testy prekladu protokolu a mosta proti emulátoru (bez
  externých knižníc, bežia aj v CI).
- Prehliadačový test Studia proti mostu s emulátorom.
- Regresia Unimo jadra zostáva bezo zmeny (CI).

## Inštalácia na Raspberry Pi 4

Samostatný postup: `docs/design/fluidnc-rpi4-instalacia.md`.

## Otvorené otázky

- Verzia FluidNC na Dobermane: podľa nej sa overia cesty HTTP pre súbory
  (`/upload` pre SD, `/files` pre LocalFS) a dostupnosť telnetu. Tieto
  cesty sú v moste v jednom mieste a dajú sa nastaviť.
- Má Doberman SD kartu? Ak nie, programy idú do LocalFS (na ESP32 je
  málo miesta, most vtedy maže staré programy, ktoré nahral sám).
- Arc OK: má FluidNC na Dobermane zapojený vstup Arc OK (napr. ako
  `feed hold` alebo `M66`)? Od toho závisí, či sa dá v Studiu zobraziť.
