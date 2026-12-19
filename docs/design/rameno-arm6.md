<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# Robotické rameno `arm6` – návrh

Stav: **iba návrh** (2026-12-12), žiadna implementácia. Patrí k míľniku 5
(robotické rameno), na ktorý nadviaže míľnik 6 (bunka, linka).

Cieľ: 6-osové rameno (Arctos alebo AR4, krokové motory alebo servá
step/dir cez Mantu M8P v2) riadené tým istým jadrom, konfigom a Studiom
ako portálové stroje. Prvé použitie: plazma a zváranie s horákom na
ramene.

## 1. Konfigurácia

```
[machine]
type: arm
kinematics: arm6

[arm6]
# Denavit–Hartenberg parametre (modifikované, Craig) pre kĺby J1..J6:
#   a (mm), alpha (°), d (mm), theta_offset (°)
dh_j1: 0, 0, 169.77, 0
dh_j2: 64.2, -90, 0, -90
...
tcp: 0, 0, 120, 0, 0, 0       # nástroj: X Y Z (mm), A B C (°) voči prírube
base: 0, 0, 0, 0, 0, 0        # poloha ramena v súradniciach bunky
max_tcp_velocity: 250         # mm/s
max_tcp_accel: 1000

[stepper_j1]                  # každý kĺb ako krokový motor
step_pin: ...
rotation_distance: 360        # stupne na otáčku výstupu
gear_ratio: 10:1
position_min: -170            # limity kĺbu (°)
position_max: 170
max_velocity: 90              # °/s pre tento kĺb
max_accel: 360
endstop_pin: ...              # referencia kĺbu (spínač alebo index)
```

- Parametre pre AR4 a Arctos budú ako vzorové konfigy
  (`config/sample-arm-ar4.cfg`, `config/sample-arm-arctos.cfg`), hodnoty
  z ich dokumentácie (overiť licenciu dokumentácie, prevziať iba čísla).
- Viac nástrojov: `[arm6_tool horak]` s vlastným TCP a hmotnosťou, výber
  `ARM_TOOL NAME=horak`.

## 2. Kinematika

### Priama kinematika (FK)
Súčin transformácií DH pre J1..J6, potom príruba → TCP. Výsledok: poloha
X Y Z a orientácia (rotačná matica; navonok uhly A B C v konvencii
ZYX/„KUKA“ – rozhodnúť a dodržať všade, v Studiu aj v programoch).

### Inverzná kinematika (IK)
- AR4 aj Arctos majú **sférické zápästie** (osi J4, J5, J6 sa pretínajú),
  preto ide analytické riešenie (Pieper): poloha stredu zápästia →
  J1, J2, J3 geometricky, orientácia → J4, J5, J6 z rotačnej matice.
- Až **8 riešení** (rameno vľavo/vpravo, lakeť hore/dole, zápästie
  preklopené). Výber podľa **konfigurácie** uloženej v bode (tri bity
  ako u priemyselných robotov) a pri pohybe vždy riešenie najbližšie
  predchádzajúcej polohe kĺbov. Zmena konfigurácie počas lineárneho
  pohybu je chyba, nie tichá zmena.
- Kontrola výsledku: FK(IK(p)) = p v tolerancii 0,001 mm / 0,001°, inak
  chyba „bod je mimo dosahu“.
- Numerické riešenie (Jacobián, damped least squares) iba ako záloha pre
  ramená bez sférického zápästia – nie v prvej verzii.

### TCP a súradnicové systémy
- Svet (bunka) → základňa ramena (`base`) → príruba → TCP (`tcp`).
- Používateľské rámce (obdoba G54): `ARM_FRAME NAME=stol1` naučený tromi
  bodmi (počiatok, bod na osi X, bod v rovine XY). Programy pracujú v
  rámci – pri posunutí obrobku stačí preučiť rámec.
- Kalibrácia TCP: štyri body s rôznou orientáciou na ten istý hrot →
  výpočet posunu TCP (metóda najmenších štvorcov).

## 3. Limity kĺbov a singularity

- **Limity kĺbov** (`position_min/max`, rýchlosť, zrýchlenie na kĺb)
  kontroluje plánovač pre každý segment ešte pred odoslaním do MCU.
  Pohyb, ktorý by limit prekročil, sa odmietne celý (nie orezanie).
- **Singularity** (strata stupňa voľnosti):
  - zápästie: J5 ≈ 0° (osi J4 a J6 v jednej priamke),
  - rameno: stred zápästia nad osou J1,
  - lakeť: rameno natiahnuté (J3 na hranici dosahu).
- Detekcia: miera manipulovateľnosti w = √det(J·Jᵀ) a vzdialenosť od
  vyššie uvedených podmienok. Pri priblížení k singularite v
  **lineárnom pohybe** plánovač spomalí tak, aby žiadny kĺb neprekročil
  svoju max. rýchlosť; ak by bolo treba spomaliť pod 10 % alebo
  prejsť cez singularitu, pohyb sa odmietne s hlásením „singularita
  zápästia v bode N“. Pohyb kĺbový (PTP) singularity nerieši – je
  bezpečný.
- Kontrola programu (rovnako ako „Kontrola“ pri plazme) prejde celý
  program vopred a nahlási limity, nedosiahnuteľné body a singularity
  ešte pred štartom.

## 4. Pohyb a plánovač

Druhy pohybu:

| Príkaz | Pohyb | Interpolácia |
|---|---|---|
| `PTP` (G0 v ramene) | najrýchlejšia cesta kĺbov | lineárne v kĺboch, synchronizovaný koniec |
| `LIN` (G1) | priamka TCP so zachovaním/zmenou orientácie | kartézsky, orientácia SLERP |
| `CIRC` (G2/G3) | oblúk TCP | kartézsky |

Napojenie na jadro (rozhodnutie):

- Klipper plánuje v kartézskom priestore X Y Z (`trapq`) a kroky motorov
  počíta `itersolve` v C. Pre 6 kĺbov s orientáciou by to znamenalo veľký
  zásah do jadra.
- **Zvolené:** plánovač ramena (`klippy/extras/arm6.py`) rozseká LIN a
  CIRC na krátke segmenty (cieľ 2 ms alebo 0,5 mm / 0,5°), každý
  segment prepočíta IK a pošle ako **lineárny pohyb v priestore kĺbov**
  (šesť osí ako lineárne osi). Rýchlosť segmentu obmedzí najpomalší kĺb.
  Využije sa existujúca krátka, prerušiteľná fronta CNC režimu (feed
  hold, override, cycle stop fungujú bez zmeny).
- Alternatíva: vlastný `itersolve` pre 6D pózu v C – presnejšie a menej
  segmentov, ale zásah do jadra a ťažšie preberanie zmien z upstreamu.
  Odložené, kým segmentácia nebude merateľne nestačiť.
- Odchýlka segmentácie (tetiva oblúka v kĺboch) sa meria v teste a musí
  byť pod 0,05 mm na TCP.

## 5. Učenie bodov a programy

- **Ručný posun** v troch režimoch: kĺby (J1..J6), svet (X Y Z A B C),
  nástroj (v osiach TCP). Kroky a plynulý jog ako pri portáli.
- **Body**: `ARM_POINT_SAVE NAME=p1` uloží polohu TCP, orientáciu,
  konfiguráciu a rámec; tabuľka bodov v `arm_points.json` (ako
  `cnc_offsets.json`). Body sa dajú upraviť číslom aj „preučiť“.
- **Program**: postupnosť príkazov nad bodmi, uložená ako text, aby
  sa dala verziovať:
  ```
  ; zvar1.arm
  TOOL horak
  FRAME stol1
  PTP domov
  LIN p1 F600
  M3            ; zapáliť / štart zvárania
  LIN p2 F300
  CIRC p3 p4 F300
  M5
  PTP domov
  ```
  Interpreter prekladá do rovnakých interných príkazov ako G-kód, takže
  M3/M5 procesných modulov (horák, zváranie) fungujú bez zmeny.
- G-kód z CAM s osami A B C (5-osový výstup) ako druhá možnosť –
  neskôr.

## 6. Bezpečnosť

- **E-stop hardvérový** (bezpečnostné relé odpojí napájanie driverov a
  procesu), ako pri portáli – softvér ho iba hlási.
- **Režimy** podľa ISO 10218-1:
  - T1 (učenie): TCP max. 250 mm/s, pohyb iba so stlačeným
    **3-polohovým povoľovacím tlačidlom** (enabling device) –
    hardvérový obvod, softvér len číta stav;
  - AUTO: plná rýchlosť iba so zatvoreným oplotením / svetelnou závorou
    (bezpečnostný obvod mimo softvéru).
- Softvérové zóny (zakázané kvádre, max. výška) ako pomoc, **nie** ako
  bezpečnostná funkcia.
- Kontrola zaťaženia (hmotnosť nástroja, krútiaci moment) zatiaľ nie –
  krokové motory bez spätnej väzby: odporúčané closed-loop drivery s
  výstupom chyby na vstup alarmu.
- Kolaboratívny režim (práca s človekom bez oplotenia) **nie je cieľ**.
- Pri priemyselnom nasadení: posúdenie rizika, CE, ISO 10218-2 pre
  bunku.

## 7. Studio – 3D vizualizácia

- Záložka **Rameno**: 3D model (three.js, rovnaký štýl ako 3D náhľad
  programu), poloha kĺbov a TCP naživo, osi TCP a rámcov, stopa TCP.
- Model z jednoduchých tvarov podľa DH parametrov (valce, kvádre) –
  funguje pre každé rameno bez cudzích súborov. Reálne modely (STL/URDF
  AR4, Arctos) iba ak to dovolí ich licencia.
- **Náhľad programu**: dráha TCP, body, farebne miesta blízko singularít
  a limitov, prehratie programu v simulácii pred spustením.
- Panel ručného posunu s prepínačom kĺby / svet / nástroj, tabuľka bodov
  (uložiť, preučiť, prejsť na bod – vždy PTP so zníženou rýchlosťou a
  potvrdením), editor programu.
- Dotykový režim: všetky ovládacie prvky min. 44 px, texty SK/EN.

## 8. Simulácia a testy

- Kĺby na Linux MCU so simulovaným GPIO ako pri portáli
  (`config/sample-arm-sim.cfg`), tretí simulovaný stroj v
  `scripts/sim-machine-stack.sh arm`.
- Batch testy: FK/IK na náhodných polohách (FK(IK(p)) = p), všetkých 8
  riešení, limity, singularity, odmietnuté programy.
- Živé testy: LIN po priamke (odchýlka TCP), hold a stop uprostred LIN,
  jog vo všetkých režimoch.
- Prehliadačový test záložky Rameno (1280×1024, 1920×1080).

## 9. Postup (návrh míľnikov)

1. FK/IK knižnica + testy (bez pohybu).
2. Kinematika `arm6` v simulácii: PTP a referencia kĺbov.
3. LIN/CIRC so segmentáciou, limity, singularity, kontrola programu.
4. Studio: 3D model, jog, body.
5. Programy, rámce, kalibrácia TCP.
6. Skúška na reálnom ramene (AR4 / Arctos) – iba po potvrdení LuKa,
   bez nástroja, so zníženou rýchlosťou.

## 10. Otvorené otázky pre LuKa

- AR4 alebo Arctos ako prvé rameno?
- Drivery: TB6600 / closed-loop krokové alebo servá?
- Referencia kĺbov: koncové spínače, alebo absolútne enkodéry?
- Zváranie: aký zdroj a aké signály (štart, prúd, plyn, drôt)?
