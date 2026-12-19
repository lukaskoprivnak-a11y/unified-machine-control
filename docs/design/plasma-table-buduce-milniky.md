<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# plasma_table: budúce míľniky (návrh)

Stav: **návrh**, nič z toho ešte nie je implementované. Podklad pre ďalšie
kroky po míľniku 1 (CNC režim, kroky K0 až K13) a míľniku 2 (plazma modul).

**Zaradenie (rozhodnutie LuKa, 2026-12-11):** míľniky P1 až P10 sa začínajú
až **po K13** (prvý reálny rez bez THC). Celkové poradie je teda K0 → K1 → …
→ K13 → P1 → P2 → … → P10. Tabuľka nižšie určuje poradie iba v rámci P.
Požiadavky, ktoré už patria do K1 až K10 (horák cez relé, pierce delay,
arc OK, E-stop, pracovné súradnice), sa riešia tam, nie v P.

Pravidlá pre všetky míľniky v tomto dokumente:

- Vývoj a testy prebiehajú najprv iba v simulácii na virtuálnych pinoch
  (Linux MCU s `CONFIG_LINUX_GPIO_SIM`, pozri `simulacia-bez-hardveru.md`).
- Žiadne nahrávanie firmvéru do dosky a žiadne príkazy reálnemu stroju bez
  výslovného potvrdenia od LuKa v danom momente.
- E-stop a bezpečnostné funkcie ostávajú hardvérové. Softvérové ochrany
  v tomto dokumente sú iba doplnok, nikdy náhrada.
- Snímač tlaku vzduchu ani poistky sa neriešia, má ich plazmový zdroj.

Stroj: plasma_table (2 motory X, 1 Y, 1 Z, plávajúca hlava ako `[probe]`,
horák cez relé). Zdroj plazmy Sherman Proficut 110 nemá CNC konektor.
Riadiaca doska: BTT Manta M8P v2 (8 slotov pre drivery). Pohony: krokové
motory 57HD4016-01 (1,8°, 2 A) s externými drivermi TB6600 (mikrokrok 8,
36 V) – nie servá.

Postprocesor Fusion 360 a delenie dlhých profilov (podávač, 8 motorov,
druhá doska): pozri `postprocesor-a-dlhe-profily.md`.

## Prehľad a odporúčané poradie

Poradie zohľadňuje prínos pre výrobu, náročnosť a závislosti. THC a tabuľka
materiálov sú podľa zadania priorita.

| # | Míľnik | Prínos | Náročnosť | Závisí od |
|---|---|---|---|---|
| P1 | Tabuľka materiálov | vysoký | nízka | K6, K7 (G-kód, konfig) |
| P2 | Softvérový THC | vysoký | vysoká | P1, míľnik 2 (arc OK), merací modul |
| P3 | Spomalenie v rohoch a dierach + zámok THC | vysoký | stredná | P2, CncToolHead (K1 až K4) |
| P4 | Ochrana pri náraze | vysoký (bezpečnosť) | nízka | K10 (vstupy stále v pohotovosti) |
| P5 | Laserové ukazovátko s offsetom | stredný | nízka | K6 (súradnicové systémy) |
| P6 | Dorovnanie krivo položeného plechu | stredný | stredná | P5, K6, K9 (sonda) |
| P7 | Obnova po strate oblúka | stredný | vysoká | K2 (preplánovateľný planner), míľnik 2 |
| P8 | Štatistiky pre živnosť | stredný | nízka až stredná | P1, API (K11) |
| P9 | Rotačná os A + PROFILE_ALIGN | stredný (nové zákazky) | stredná | K9, hardvér osi A |
| P10 | Úkosová hlava s TCP | vysoký do budúcna | veľmi vysoká | P9, kinematika s orientáciou, CAM |

Zdôvodnenie poradia:

- **P1 pred P2:** tabuľka dodáva THC cieľové napätie a výšky. Je to
  najlacnejší krok s okamžitým prínosom (menej chýb pri nastavovaní).
- **P2 a P3 spolu:** THC bez zámku v rohoch a na dierach horák zhorší
  (zníži ho do materiálu). P3 sa preto robí hneď po P2, ideálne v tom istom
  cykle testov.
- **P4 skoro:** je lacný a chráni horák aj stroj. Využíva rovnaký vstup
  plávajúcej hlavy ako sonda.
- **P5 a P6:** zrýchľujú prípravu práce, P6 stavia na P5.
- **P7 až P10:** náročnejšie alebo viazané na nový hardvér.

---

## P1: Tabuľka materiálov

**Cieľ:** operátor vyberie v UI napr. „oceľ 6 mm“ a systém nastaví všetky
procesné parametre.

**Položka tabuľky (materiál + hrúbka):**

| Parameter | Jednotka | Použitie |
|---|---|---|
| rýchlosť rezu | mm/min | posuv F, ak ho G-kód nemá alebo pri override „z tabuľky“ |
| prúd | A | **iba pripomienka** pre ručné nastavenie na zdroji (Sherman nemá rozhranie) |
| výška prepálenia | mm | makro pred zapálením (po TOUCH_OFF) |
| oneskorenie prepálenia | s | čakanie po arc OK pred pohybom |
| výška rezu | mm | po prepálení, štart THC |
| šírka rezu (kerf) | mm | informácia pre CAM / kontrola programu |
| cieľové napätie THC | V | P2 |
| (voliteľne) rýchlosť pre malé diery, % | % | P3 |

**Návrh riešenia:**

- Samostatný modul `klippy/extras/plasma_materials.py` (nemení jadro).
- Dáta v samostatnom súbore vedľa konfigu (napr. `materials.cfg` alebo
  JSON), aby sa dal upravovať z UI a zálohovať.
- G-kód: `MATERIAL_SET NAME="oceľ 6 mm"`, `MATERIAL_LIST`, stav v objekte
  `plasma_materials` pre API. SheetCAM vie vložiť príkaz výberu materiálu do
  hlavičky programu.
- Kontrola pred štartom (K7): ak program nemá materiál a žiadny nie je
  vybraný, štart sa nepovolí.

**Simulácia:** úplne bez hardvéru, test v `test/klippy/`.

## P2: Softvérový THC (riadenie výšky podľa napätia oblúka)

**Meranie napätia:**

- Izolovaný merací modul, napr. **Mesa THCAD** (výstup je frekvencia úmerná
  napätiu), vstup do MCU ako počítadlo impulzov. Klipper už má
  `pulse_counter` / `FrequencyCounter` (používa ho otáčkomer ventilátora),
  dá sa naň nadviazať. Treba overiť dosiahnuteľnú vzorkovaciu frekvenciu
  a latenciu na M8P.
- Sherman Proficut 110 nemá CNC konektor ani delený výstup napätia. Meria sa
  **plné napätie oblúka (stovky voltov)** cez externý delič a izolovaný modul.
  **Zapojenie deliča a modulu robí iba kvalifikovaná osoba.** Merací vstup
  musí byť galvanicky oddelený od riadiacej dosky.

**Regulácia:**

- PID regulácia výšky Z na cieľové napätie z tabuľky materiálov (P1).
  Výstup regulátora je korekcia Z, ktorú CncToolHead priráta k plánovanej
  dráhe v krátkom horizonte (rovnaký mechanizmus ako override, K4).
- Stavový automat: vypnutý → čaká (pierce delay + stabilizácia) → aktívny →
  zamknutý (P3) → vypnutý. THC je aktívny iba pri arc OK a pri rýchlosti
  nad nastaveným percentom posuvu.
- Obmedzenia: maximálna korekcia nahor a nadol, maximálna rýchlosť korekcie,
  pri prekročení chyba a zastavenie (nie nekonečné klesanie).
- UI: živé zobrazenie napätia a korekcie Z, log napätia počas rezu (pre
  ladenie tabuľky).

**Záloha: externý hotový THC** (napr. Proma):

- Režim up/down: dva vstupy (hore / dole) z externého THC, jadro z nich robí
  korekciu Z rovnakou cestou ako vlastný PID.
- Režim step/dir: externý THC riadi priamo driver Z, systém iba prepína
  ovládanie Z a pozná polohu cez homing. Tento režim je menej žiaduci
  (stratí sa poloha Z počas rezu).

**Simulácia:** rozšíriť simulované GPIO o vstupy riadené zvonka a o
simulovaný zdroj frekvencie, ktorý modeluje napätie oblúka ako funkciu
výšky horáka (napr. U = U0 + k · výška). Tak sa dá PID otestovať bez
plazmy, vrátane skokov (plech sa prehne) a šumu.

## P3: Spomalenie v rohoch a na malých dierach + zámok THC (anti-dive)

**Problém:** v rohoch a na malých dierach stroj spomalí, oblúk sa predĺži,
napätie stúpne a THC by horák znížil do materiálu.

**Návrh:**

- Zámok THC, keď skutočná rýchlosť klesne pod X % posuvu z tabuľky
  (planner pozná rýchlosť dopredu, takže zámok sa zapne ešte pred rohom).
- Zámok THC pri náhlom skoku napätia (prechod cez už vyrezanú medzeru).
- Malé diery: podľa priemeru (z G-kódu, oblúky G2/G3) automaticky znížiť
  posuv na % z tabuľky a THC zamknúť na celú dieru.
- Voliteľne obmedziť rýchlosť v rohoch podľa uhla (`square_corner_velocity`
  špecifická pre materiál).

**Simulácia:** program s rohmi a dierami, kontrola, že zámok sa zapne pred
spomalením (log stavov THC).

## P4: Ochrana pri náraze

**Cieľ:** keď počas rezu zopne plávajúca hlava (horák narazí napr. na
prevrátený výpalok), stroj okamžite zastaví.

**Návrh:**

- Vstup plávajúcej hlavy je počas rezu „stále v pohotovosti“ (K10) a
  vyhodnocuje ho priamo MCU, nie hostiteľ, aby reakcia nezávisela od Linuxu.
- Reakcia: okamžité zastavenie pohybu, vypnutie horáka, stav ALARM.
  Zrušenie alarmu až po potvrdení operátorom a zdvihnutí Z.
- Počas TOUCH_OFF a PROFILE_ALIGN sa ten istý vstup používa ako sonda,
  ochrana je vtedy logicky vypnutá (prepnutie riadi stavový automat).
- Toto je softvérová ochrana horáka, nie bezpečnostná funkcia. E-stop
  ostáva hardvérový.

**Simulácia:** potrebuje vstup riadený zvonka (rovnaké rozšírenie ako P2).

## P5: Laserové ukazovátko s nastaviteľným offsetom

**Cieľ:** rýchle nastavenie nuly obrobku bez zapaľovania oblúka.

**Návrh:**

- Výstup `[output_pin laser_pointer]` (zapnutie lasera).
- Offset X/Y lasera voči horáku v konfigu (`laser_offset_x`, `laser_offset_y`)
  a kalibračné makro: vypáli sa malý bod, laser sa najazdí na bod, rozdiel
  sa uloží.
- Príkaz `SET_ZERO_FROM_LASER`: aktuálna poloha + offset sa zapíše do
  aktívneho súradnicového systému (G54 až G59, K6).

**Simulácia:** úplne v simulácii.

## P6: Dorovnanie krivo položeného plechu

**Cieľ:** systém zistí natočenie plechu a natočí súradnicový systém, aby sa
plech nemusel presne rovnať.

**Návrh:**

- Dva body na tej istej hrane plechu. Natočenie = atan2(Δy, Δx). Uloží sa ako
  rotácia aktívneho súradnicového systému (rozšírenie K6, podobne ako G68).
- Získanie bodov:
  - **ručne laserom (P5):** operátor najazdí laser na hranu v 2 bodoch,
    jednoduché a spoľahlivé, odporúčaný prvý krok;
  - **automaticky hlavou:** sonda postupne ťuká smerom k hrane, prechod
    „plech je / plech nie je“ určí hranu. Pomalšie, závislé od čistoty hrany.
- Kontrola: maximálny dovolený uhol natočenia v konfigu, inak chyba.

**Simulácia:** ručný variant úplne, automatický potrebuje simulovaný model
plechu (vstup sondy podľa polohy).

## P7: Obnova po strate oblúka

**Cieľ:** keď zmizne arc OK, stroj nezničí diel ani nepokračuje naprázdno.

**Návrh:**

1. Strata arc OK počas rezu (s krátkym filtrom proti zákmitom) → riadené
   zastavenie po dráhe (feed hold, K2), horák vypnúť.
2. Návrat po dráhe späť o nastavenú vzdialenosť (napr. 2 až 5 mm), čo
   vyžaduje, aby planner vedel prejsť už vykonanú dráhu späť (história
   segmentov v CncToolHead).
3. Opätovné zapálenie: TOUCH_OFF (voliteľne), výška prepálenia, zapnutie
   horáka, čakanie na arc OK s časovým limitom.
4. Pokračovanie po pôvodnej dráhe s postupným nábehom rýchlosti.
5. Pri opakovanom zlyhaní (počet pokusov v konfigu) zostať v stave hold a
   upozorniť operátora.

**Simulácia:** arc OK ako vstup riadený zvonka, scenáre so stratou
uprostred rovnej dráhy aj na oblúku.

## P8: Štatistiky pre živnosť

- **Počítadlo prepálení a času oblúka:** perzistentne (prežije reštart),
  s nulovaním pri výmene dýzy alebo elektródy. Upozornenie po nastavenom
  počte prepálení / minútach oblúka.
- **Log zákaziek:** program, materiál, čas, počet prepálení, dĺžka rezu.
- **Odhad času a ceny pálenia:** z analýzy G-kódu pred štartom (dĺžka rezu,
  počet prepálení, rýchlosti z tabuľky), cena podľa sadzieb v konfigu
  (Kč/€ za minútu oblúka, za prepálenie, spotreba plynu/vzduchu, opotrebenie).
- **Upozornenie na mobil po dokončení práce:** cez API (K11) a neskôr
  mobilnú aplikáciu, dovtedy napr. Moonraker notifier.

**Simulácia:** úplne v simulácii.

## P9: Rotačná os A (profily, rúry, jäkle)

**Hardvér (predpoklad):** samostatný motor na skľučovadle, os A otáča
profilom okolo osi rovnobežnej s X.

**Homing (voliteľný):**

- Indukčný snímač NC + vlajka (plieško) na skľučovadle, rovnaký typ snímača
  ako na ostatných osiach.
- Pre guľatú rúru homing netreba: `A_SET_ZERO` (alebo `G92 A0`) nastaví nulu
  na aktuálnej polohe.
- Náklonový snímač (akcelerometer) sa na homing **nepoužíva**, najviac ako
  doplnok neskôr.
- Základ v Klipperi: `manual_stepper` s parametrom `GCODE_AXIS` už vie
  pridať os do G-kódu. Pre CNC režim je však cieľ mať A priamo v polohe
  XYZABC v CncToolHead (návrh míľnika 1, P3), aby A bola synchronizovaná
  s pohybom XYZ.

**Príkaz `PROFILE_ALIGN WIDTH=<šírka plochy>`:**

1. Bezpečnosť pred ťukaním: horák vypnutý (kontrola stavu výstupu), Z na
   bezpečnú výšku, A v povolenom rozsahu.
2. Plávajúca hlava ťukne na plochu jäkla v dvoch bodoch vedľa seba
   (priečne na os profilu, vzdialenosť `WIDTH`, symetricky okolo stredu
   profilu).
3. Uhol natočenia: `α = atan((z1 - z2) / WIDTH)`.
4. Os A sa otočí o `-α`.
5. Voliteľne opakovanie (`VERIFY=1`) a kontrola, či `|α| < tolerancia`
   (`profile_align_tolerance` v konfigu), najviac N pokusov.
6. Chyba a zastavenie, ak:
   - korekcia presahuje `profile_align_max_angle` (napr. ±15°),
   - os A by vyšla mimo limitov,
   - sonda nezopne v očakávanom rozsahu výšky (bod mimo plochy profilu).
7. Poznámka: `WIDTH` musí byť menšia ako šírka rovnej plochy (bez polomerov
   rohov jäkla), inak meranie skreslí zaoblenie.

**Simulácia:** model profilu natočeného o zvolený uhol (vstup sondy podľa
polohy X/Y/Z/A), test výpočtu a všetkých chybových stavov.

## P10: Úkosová hlava (budúcnosť, po sfunkčnení plazmy)

**Cieľ:** náklon horáka v dvoch smeroch na kužeľové diery a úkosy pre
zváranie.

**Kinematika a TCP:**

- Dve nové osi náklonu (napr. B a C, alebo A/B podľa konvencie stroja).
- **TCP (tool center point):** G-kód udáva polohu hrotu horáka a
  orientáciu. Kinematika dopočítava X/Y/Z portálu tak, aby hrot pri náklone
  zostal na mieste (dĺžka horáka od osi náklonu je parameter v konfigu).

**Architektúra jadra, aby sa nemuselo prerábať:**

- Poloha v CncToolHead je od začiatku **6D póza** (XYZ + orientácia ABC),
  ako už predpokladá návrh míľnika 1. Plánovač plánuje v priestore TCP
  (hrot nástroja), nie v priestore motorov.
- Kinematika je modul s jednotným rozhraním: *póza TCP → polohy kĺbov/motorov*
  (inverzná) a *polohy motorov → póza* (priama). Portál so zväzkom náklonu
  aj rameno `arm6` sú len dve implementácie toho istého rozhrania, spoločný
  základ je „kinematický reťazec“ s parametrami v konfigu.
- Nelineárne zobrazenie (náklon, rameno) sa rieši delením pohybu na krátke
  segmenty, podobne ako to Klipper robí pri delte. Limity rýchlosti a
  zrýchlenia sa kontrolujú aj v priestore motorov (kĺbov), nielen TCP.
- Singularity a limity kĺbov kontroluje kinematika pri plánovaní (spoločné
  s míľnikom 5, robotické rameno).

**Motory:** X1, X2, Y, Z, A + 2 náklonové = 7, s podávačom dlhých profilov
**8 z 8 slotov** na Mante M8P – bez rezervy; rozšírenie druhou doskou cez
USB/CAN (pozri `postprocesor-a-dlhe-profily.md`).

**CAM:** bude treba CAM s podporou úkosov (výstup orientácie horáka,
napr. SheetCAM s úkosovým rozšírením alebo iný 5-osý postprocesor).

---

## Otvorené otázky

| Téma | Otázka | Treba pre |
|---|---|---|
| Os A | Priemer (rozsah upnutia) skľučovadla? Najväčší profil / rúra? | P9 |
| Os A | Prevod osi A (priamy pohon, remeň, prevodovka a pomer)? | P9 |
| Os A | Umiestnenie osi A na stole (pozdĺž X?), dĺžka profilu, podpera? | P9 |
| THC | Typ meracieho modulu (Mesa THCAD-xx alebo iný)? Ešte nie je kúpený. | P2 |
| THC | Kto zapojí delič a merací modul (kvalifikovaná osoba)? Rozsah napätia oblúka Shermana? | P2 |
| THC | Má sa podporiť aj externý THC (napr. Proma), a v akom režime: up/down alebo step/dir? | P2 |
| Snímače | Typ indukčných snímačov (NPN/PNP, NO/NC), napájacie napätie, umiestnenie na osiach? | P4, P9, konfig |
| Plávajúca hlava | Typ spínača plávajúcej hlavy a jeho zdvih (z_offset)? | P4, P6, P9 |
| Laser | Typ laserového ukazovátka a spôsob uchytenia (pevný offset)? | P5 |
| Plech | Na ktorej strane stola je referenčná hrana pre dorovnanie? | P6 |
| Úkos | Konkrétna úkosová hlava (kúpená / vlastná konštrukcia), rozsah náklonu? | P10 |
| Úkos | Ktorý CAM s podporou úkosov? | P10 |
| Štatistiky | Sadzby pre odhad ceny (za minútu oblúka, za prepálenie, spotrebný materiál)? | P8 |
| Notifikácie | Akým kanálom posielať upozornenie na mobil (aplikácia, e-mail, Telegram…)? | P8 |
