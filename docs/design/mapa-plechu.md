<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# Mapa plechu (prehnutie plechu pri pálení plazmou)

Stav: implementované v simulácii (`klippy/extras/cnc_sheet_map.py`,
`studio/app/js/sheetmap.js`, virtuálny plech v `sim_io`). Na reálnom
stroji zatiaľ neodskúšané.

## Čo to robí

1. Operátor zadá počet bodov (napr. 5 × 10) a plochu – ručne, alebo sa
   plocha vezme z obrysov načítaného programu + rezerva (orezané na
   pojazd stroja).
2. Jadro zmeria v každom bode výšku plechu plávajúcou hlavou
   (`[cnc_probe]`, G38.2): rýchly prístup (approach_feed), odskok 1 mm,
   jemný pomalý dotyk (probe_feed), odskok (retract). Medzi bodmi sa
   presúva v bezpečnej výške = najvyšší doteraz nájdený bod +
   travel_height. Body sa prechádzajú „hadom“ (kratšie presuny).
3. Výsledok: mriežka strojových výšok Z, prehnutie (max − min), farebná
   mapa v Studiu (modrá = nižšie, červená = vyššie, hodnoty v mm voči
   priemeru) a varovanie nad nastaviteľný limit (`warn_limit`,
   `SHEET_MAP_LIMIT`, v Studiu „Limit varovania“).
4. Počas pálenia sa Z upravuje podľa mapy (kompenzácia), kým je mapa
   zapnutá. V hlavičke Studia svieti „MAPA PLECHU ✕“ – kliknutím (s
   potvrdením) sa kompenzácia vypne.
5. Mapa je dočasná: zmaže sa tlačidlom „Nový plech“
   (`SHEET_MAP_CLEAR`) alebo reštartom. Voliteľne sa dá uložiť pod
   názvom (`SHEET_MAP_SAVE NAME=…`) a neskôr načítať.

## Rozhodnutia

**Postavené na bed_mesh z jadra, ale bez objektu `[bed_mesh]`.**
Z `bed_mesh.py` sa používa `ZMesh` (interpolácia – bicubic od 4 × 4
bodov, inak lagrange, pri veľmi nerovnej mriežke direct) a
`MoveSplitter` (delenie dlhých pohybov, aby Z sledovalo povrch). Samotný
objekt `BedMesh` sa nepoužíva, lebo meranie `BED_MESH_CALIBRATE` vyžaduje
`[probe]` 3D tlačiarne a profily ukladá cez `SAVE_CONFIG` (zápis do
printer.cfg + reštart). Na plazme meriame plávajúcou hlavou cez G38.2 a
mapu chceme dočasnú. Súbor `bed_mesh.py` sa nemenil (ľahké preberanie
opráv z upstreamu).

*Alternatívy:* (a) `[bed_mesh]` + virtuálny `[probe]` nad plávajúcou
hlavou – zbytočne zložité a profily v printer.cfg; (b) vlastná
interpolácia – duplicita kódu, ktorý už v jadre je a je otestovaný.

**Kompenzácia je relatívna k miestu, kde bola nastavená nula Z.**
`offset(x, y) = povrch(x, y) − povrch(miesto poslednej zmeny Z0)`. Nula Z
sa nastavuje na plechu (Dotyk materiálu, makro TOUCH_OFF pred
prepálením s G92, alebo G10 L20); mapa iba dopĺňa zmenu povrchu od toho
miesta. Vďaka tomu nevadí konštantný rozdiel medzi spínacím bodom
plávajúcej hlavy a nulou (z_offset v TOUCH_OFF) a opakovaný dotyk pred
každým prepálením sa s mapou nebije (v mieste dotyku je korekcia 0).
Zmena nuly sa zisťuje z `cnc_coords` (pracovná nula + G92 + dĺžka
nástroja), nie z `base_position`, ktoré dočasne mení G53. Ak sa nula od
štartu nemenila, referencia je stred mapy (Studio to ukáže).

**Poradie transformácií:** `cnc_motion` (hold, override, delenie na
segmenty) → mapa plechu → toolhead. `cnc_motion` sa preto pri pripojení
reťazí cez existujúcu transformáciu (`set_move_transform(force=True)`),
inak by sa mapa (alebo bed_mesh na tlačiarni) nedala použiť. Kontrola
limitov stroja v `cnc_motion` beží pred korekciou (korekcia je rádovo
mm).

**Bezpečnostná poistka `max_offset`** (predvolene 15 mm): pohyb, ktorý
by potreboval väčšiu korekciu, sa odmietne s hlásením „is work Z0 set
on this sheet?“ – typicky mapa z iného plechu alebo nula Z mimo plechu.
Mimo plochy mapy sa použije hodnota z okraja mapy (ZMesh ju neextrapoluje).

**THC (ďalší míľnik):** mapa je základ, THC bude riadiť iba zvyšnú
odchýlku nad mapou (jeho korekcia sa pripočíta nad korekciu mapy, s
vlastným obmedzením rozsahu). Pri zapnutom THC mapa znižuje, o koľko
musí THC reagovať na začiatku rezu a po prejazdoch.

**Uloženie pod názvom:** JSON súbory v `unimo_sheet_maps/` vedľa
konfigurácie (oblasť, počet bodov, strojové Z, čas merania). Bez
`SAVE_CONFIG`, bez reštartu.

## Príkazy

| Príkaz | Čo robí |
| --- | --- |
| `SHEET_MAP_MEASURE X0= Y0= X1= Y1= NX= NY= [FEED=] [MAX_DIST=]` | zmeria mapu (plocha v pracovných súradniciach), potom ju zapne |
| `SHEET_MAP_ON` / `SHEET_MAP_OFF` | zapne / vypne kompenzáciu (mapa ostáva) |
| `SHEET_MAP_CLEAR` | nový plech – zmaže mapu |
| `SHEET_MAP_LIMIT VALUE=` | limit varovania prehnutia [mm] |
| `SHEET_MAP_SAVE / LOAD / DELETE NAME=` | uložené mapy |

Stav (`cnc_sheet_map`): `active`, `map` (oblasť, body, odchýlky voči
priemeru, min/max/prehnutie), `warn`, `warn_limit`, `measuring`
([hotové, spolu]), `reference`, `saved`.

Meranie je odmietnuté bez referencie osí, počas behu programu a pre
plochu mimo stroja. CNC_STOP alebo chyba sondy meranie ukončí, mapa sa
nevytvorí.

## Presnosť (odhad pre reálny stroj)

- Opakovateľnosť plávajúcej hlavy s mikrospínačom býva okolo
  ±0,05–0,1 mm; pomalý dotyk (120 mm/min) po rýchlom prístupe ju
  zlepšuje. Krok Z 0,01 mm (simulácia) – reálne podľa skrutky a
  mikrokroku.
- Plech sa pod plávajúcou hlavou môže prehnúť (tenký plech na roštoch);
  meria sa teda zaťažený povrch – pre pálenie je to výhodné.
- Medzi bodmi je chyba daná hustotou mriežky: pre stôl 2,7 × 1,3 m a
  bežné prehnutie 2–5 mm stačí rozostup 150–300 mm.
- Tepelná deformácia počas pálenia mapa nezachytí – to je úloha THC.

## Simulácia

`SIM_SHEET Z=<z> WARP=<mm> [SHAPE=bowl|saddle|wave] [OFF=1]` v
`[sim_io]`: virtuálny prehnutý plech. Modul každé 4 ms prepočíta živú
polohu horáka z krokov motorov a zopne vstup `[cnc_probe]`, keď je
horák na povrchu alebo pod ním – ako skutočná plávajúca hlava. Funguje
pre meranie mapy aj pre TOUCH_OFF. V Studiu: Sondovanie → Simulácia →
„Simulovaný prehnutý plech“ (Z20, prehnutie 3 mm, miska).

## Testy

- `test/klippy/cnc_sheet_map.test` – načítanie uloženej mapy, rez s
  kompenzáciou, vypnutie / zapnutie, limit, nový plech;
  `cnc_sheet_map_offset.test` – poistka max_offset;
  `cnc_sheet_map_unhomed.test` – meranie bez referencie odmietnuté.
- `scripts/cnc_live_test.py sheet_map` – na simulovanom stroji zmeria
  4 × 3 body na virtuálnom plechu (chyba bodov < 0,03 mm), overí
  kompenzáciu medzi dvoma bodmi aj uprostred, vypnutie, varovanie,
  uloženie / načítanie / zmazanie.
- `scripts/studio_test.js` – panel v Sondovaní: plocha z programu,
  priebeh merania, farebná mapa, varovanie nad limitom, vypnutie z
  hlavičky, uloženie, nový plech, načítanie, zmazanie.

## Otvorené

- Upozornenie pri štarte programu, ak program presahuje plochu mapy.
- Mapa v náhľade programu (farebné podfarbenie plochy).
- Na reálnom stroji: overiť opakovateľnosť plávajúcej hlavy a vhodný
  probe_feed; zvážiť dvojitý dotyk s priemerom.
