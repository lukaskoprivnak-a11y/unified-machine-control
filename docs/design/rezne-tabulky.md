# Rezné tabuľky plazmy – orientačné hodnoty a test rýchlosti

Stav: 2026-12-12. Kód: `studio/app/js/cut-chart.js` (tabuľka),
`studio/app/js/speed-test.js` (testovací program), záložka Materiály
v Studiu.

## Prečo orientačné hodnoty

Zdroj LuKa **Sherman Cutter / Proficut 110** (30–105 A, horák Trafimet
A-101, vzduch 3–5 bar, 180 l/min, HF zapaľovanie) nemá od výrobcu reznú
tabuľku pre CNC. Východiskové hodnoty sú preto prevzaté z **verejných
rezných tabuliek zdrojov s podobným prúdom a vzduchom** a sú **orientačné**
– nie sú to hodnoty tohto zdroja. Každá hodnota v Studiu nesie svoj zdroj
a riadok je označený „orientačné“, kým ho LuKo nedoladí testom a neoznačí
„overené na mojom stroji“ (s dátumom).

## Zdroje

| Skratka | Dokument | Čo sa z neho berie |
|---|---|---|
| PM45, PM65, PM85, PM105 | Hypertherm *Powermax65/85/105 SYNC Cut Charts Guide* 810500MU, revízia 1, tabuľky „Mild Steel / Stainless Steel – 45/65/85/105 A – Air“, metrické, stĺpec *Best Quality* | prúd, rýchlosť, výška rezu, počiatočná výška prepálenia, oneskorenie prepálenia, napätie oblúka, šírka rezu, „Edge Start“ |
| CM80, CM100 | Thermal Dynamics *CutMaster 102* návod 0-4997, strojný horák SL100, tienená dýza (shielded), vzduch, 80 A a 100 A (str. 4T-16, 4T-17) | tlak vzduchu, rýchlosť na porovnanie |

Hodnoty boli opísané z PDF (810500MU – kópia zverejnená na fóre Langmuir
Systems; 0-4997 – kópia na manualsdir.com), nie z firemného softvéru.
Hrúbky medzi riadkami tabuliek (5 a 15 mm) sú lineárne interpolované
a v Studiu tak označené; nerez 35 a 40 mm v tabuľke Powermax nie je
(končí na 32 mm) – rýchlosť a napätie sú **odhad bez zdroja**.

## Rozhodnutia

- **Prúd podľa hrúbky:** 1–2 mm 45 A, 3–4 mm 65 A, 5–6 mm 85 A, od 8 mm
  105 A (tenké plechy nižším prúdom – menší kerf a menej trosky). Pre
  nižší prúd treba dýzu horáka A-101 pre daný prúd (podľa katalógu
  Trafimet).
- **S235 a S355** začínajú z rovnakých hodnôt (konštrukčná oceľ), v Studiu
  sú to samostatné riadky, aby sa dali doladiť zvlášť.
- **Výška rezu 3,2 mm** (Powermax, ohmický tienený horák). CutMaster
  udáva 3,2–4,8 mm – pri Trafimete sa môže ukázať iná; doladiť testom.
- **Tlak vzduchu:** do 85 A 4,5 bar (CM80), 105 A 5,0 bar (CM100 udáva
  5,2 bar, Proficut dovoľuje najviac 5 bar). Powermax tlak nastavuje sám,
  preto zdroj CutMaster.
- **Štart z okraja:** konštrukčná oceľ od 25 mm (Powermax105 má strojné
  prepálenie do 22 mm, tabuľka od 25 mm píše „Edge Start“), nerez už od
  20 mm (pri nereze skôr – pokyn LuKa). Riadok nemá výšku ani oneskorenie
  prepálenia; Studio pred spustením programu s takým materiálom alebo so
  značkou `unimo-edge-start` v hlavičke programu upozorní a čaká na
  potvrdenie.
- **40 mm = hranica zdroja** (pokyn LuKa) – oddeľovací rez, pomalý,
  horšia kvalita.
- **Napätie oblúka** je z tabuľky Powermax pre jeho horák. Pre budúce THC
  ho treba odmerať na vlastnom stroji (napätie závisí od horáka, dýzy
  a deliča napätia).

**Očakávanie:** Proficut udáva 180 l/min vzduchu, Powermax105 pri 105 A
spotrebuje 236 l/min. Skutočné rýchlosti budú pravdepodobne nižšie
ako Powermax – stĺpec CutMaster 102 ukazuje opatrnejšiu hodnotu (pri
plechoch od 8 mm o 15–45 % nižšiu). Preto test začína na −30 %.


### Konštrukčná oceľ S235 a S355 (rovnaké východiská, v Studiu zvlášť)

| Hrúbka mm | Prúd A | Rýchlosť mm/min | Výška rezu mm | Výška prepálenia mm | Oneskorenie s | Napätie V | Kerf mm | Vzduch bar | CutMaster 102 mm/min | Zdroj | Poznámka |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 45 | 8890 | 3.2 | 3.8 | 0.1 | 138 | 1.4 | 4.5 | – | PM45, vzduch CM80 |  |
| 2 | 45 | 6600 | 3.2 | 3.8 | 0.2 | 139 | 1.7 | 4.5 | 6460 (CM80) | PM45, vzduch CM80 |  |
| 3 | 65 | 5330 | 3.2 | 3.8 | 0.1 | 133 | 1.3 | 4.5 | 5160 (CM80) | PM65, vzduch CM80 |  |
| 4 | 65 | 4220 | 3.2 | 3.8 | 0.1 | 133 | 1.4 | 4.5 | 4130 (CM80) | PM65, vzduch CM80 |  |
| 5 | 85 | 4560 | 3.2 | 3.8 | 0.2 | 135 | 1.8 | 4.5 | 3360 (CM80) | PM85, vzduch CM80 | interpolované |
| 6 | 85 | 3560 | 3.2 | 3.8 | 0.2 | 135 | 1.9 | 4.5 | 2780 (CM80) | PM85, vzduch CM80 |  |
| 8 | 105 | 3020 | 3.2 | 6.4 | 0.5 | 144 | 2.3 | 5 | 2340 (CM100) | PM105, vzduch CM100 |  |
| 10 | 105 | 2240 | 3.2 | 6.4 | 0.8 | 145 | 2.4 | 5 | 1810 (CM100) | PM105, vzduch CM100 |  |
| 12 | 105 | 1700 | 3.2 | 6.4 | 0.8 | 146 | 2.5 | 5 | 1430 (CM100) | PM105, vzduch CM100 |  |
| 15 | 105 | 1240 | 3.2 | 6.4 | 1 | 148 | 2.7 | 5 | 900 (CM100) | PM105, vzduch CM100 | interpolované |
| 20 | 105 | 790 | 3.2 | 6.4 | 1 | 153 | 2.8 | 5 | 420 (CM100) | PM105, vzduch CM100 |  |
| 25 | 105 | 530 | 3.2 | – | – | 157 | 2.9 | 5 | 260 (CM100) | PM105, vzduch CM100 | **štart z okraja** |
| 30 | 105 | 380 | 3.2 | – | – | 162 | 3.3 | 5 | – | PM105, vzduch CM100 | **štart z okraja** |
| 35 | 105 | 280 | 3.2 | – | – | 167 | 4 | 5 | – | PM105, vzduch CM100 | **štart z okraja** |
| 40 | 105 | 200 | 3.2 | – | – | 172 | 5.1 | 5 | – | PM105, vzduch CM100 | **štart z okraja**, **hranica zdroja** |

### Nerezová oceľ

| Hrúbka mm | Prúd A | Rýchlosť mm/min | Výška rezu mm | Výška prepálenia mm | Oneskorenie s | Napätie V | Kerf mm | Vzduch bar | CutMaster 102 mm/min | Zdroj | Poznámka |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 45 | 8890 | 3.2 | 3.8 | 0.1 | 134 | 0.8 | 4.5 | – | PM45, vzduch CM80 |  |
| 2 | 45 | 6220 | 3.2 | 3.8 | 0.2 | 140 | 0.8 | 4.5 | 7830 (CM80) | PM45, vzduch CM80 |  |
| 3 | 65 | 7650 | 3.2 | 3.8 | 0.1 | 132 | 1.1 | 4.5 | 6500 (CM80) | PM65, vzduch CM80 |  |
| 4 | 65 | 5160 | 3.2 | 3.8 | 0.1 | 133 | 1.3 | 4.5 | 5390 (CM80) | PM65, vzduch CM80 |  |
| 5 | 85 | 4920 | 3.2 | 3.8 | 0.2 | 134 | 1.8 | 4.5 | 3980 (CM80) | PM85, vzduch CM80 | interpolované |
| 6 | 85 | 3630 | 3.2 | 3.8 | 0.2 | 135 | 2 | 4.5 | 2660 (CM80) | PM85, vzduch CM80 |  |
| 8 | 105 | 3250 | 3.2 | 6.4 | 0.5 | 142 | 2.1 | 5 | 2130 (CM100) | PM105, vzduch CM100 |  |
| 10 | 105 | 2180 | 3.2 | 6.4 | 0.5 | 144 | 2.2 | 5 | 1410 (CM100) | PM105, vzduch CM100 |  |
| 12 | 105 | 1550 | 3.2 | 6.4 | 0.5 | 147 | 2.4 | 5 | 1030 (CM100) | PM105, vzduch CM100 |  |
| 15 | 105 | 1090 | 3.2 | 7.9 | 0.8 | 150 | 2.6 | 5 | 610 (CM100) | PM105, vzduch CM100 | interpolované |
| 20 | 105 | 660 | 3.2 | – | – | 155 | 2.8 | 5 | 370 (CM100) | PM105, vzduch CM100 | **štart z okraja** |
| 25 | 105 | 460 | 3.2 | – | – | 159 | 2.9 | 5 | 210 (CM100) | PM105, vzduch CM100 | **štart z okraja** |
| 30 | 105 | 330 | 3.2 | – | – | 162 | 2.8 | 5 | – | PM105, vzduch CM100 | **štart z okraja** |
| 35 | 105 | 250 | 3.2 | – | – | 165 | – | 5 | – | PM105, vzduch CM100 | **štart z okraja**, odhad bez zdroja |
| 40 | 105 | 180 | 3.2 | – | – | 168 | – | 5 | – | PM105, vzduch CM100 | **štart z okraja**, **hranica zdroja**, odhad bez zdroja |

## Test rýchlosti (Studio → Materiály → materiál → Test rýchlosti)

Generátor napíše program s radom krátkych rovných rezov na jednom
plechu, každý s inou rýchlosťou okolo hodnoty materiálu:

- rozsah ±20 % alebo ±30 %, krok 5 % alebo 10 % (predvolene ±30 % po
  10 % = 7 rezov, najviac 15),
- rezy idú v smere +X, nad sebou v +Y (medzera 12 mm + kerf), od nuly
  obrobku + 10 mm; **rez 1 je najpomalší a o 20 mm dlhší**, aby sa dalo
  na plechu prečítať poradie,
- výška horáka: „Robí stroj“ (bez Z – výšky robí M3 jadra Unimo) alebo
  „Dotyk v programe“ (FluidNC: `G38.2` plávajúcou hlavou, `G92 Z-<zdvih
  hlavy>`, výška prepálenia, `M3`, `G4`, výška rezu; zdvih plávajúcej
  hlavy je vlastnosť stroja – nastav ho),
- pri štarte z okraja leží hrana plechu na X0, rez začína na hrane
  (X−1) bez prepálenia, horák chvíľu počká (0,5 s) na prerazenie hrany;
  dotyk je 10 mm vnútri plechu,
- program sa uloží medzi súbory (`test-rychlosti-<materiál>.nc`) a
  spúšťa sa ako každý iný – kontrola programu, náhľad a potvrdenie
  obsluhy platia rovnako. V hlavičke je napísané, že ide o orientačné
  hodnoty.

### Ako vyhodnotiť rezy

1. Nechaj plech vychladnúť a otoč ho. Rez 1 je najpomalší (dlhší).
2. **Príliš pomaly:** veľa bublinatej trosky na spodnej hrane, ktorá
   ľahko odpadne, širší rez, zaoblená horná hrana.
3. **Príliš rýchlo:** tenká tvrdá „guľôčková“ troska prirastená na
   spodnej hrane, ryhy silno zahnuté dozadu, rez sa nemusí prepáliť.
4. **Správne:** takmer bez trosky, ryhy takmer zvislé (mierne
   oneskorené), malý a rovnomerný úkos, rovnaká šírka po celej dĺžke.
5. Vyber najrýchlejší rez bez tvrdej trosky, posuvným meradlom zmeraj
   šírku rezu a zapíš rýchlosť a kerf do materiálu (hodnota dostane
   zdroj „upravené“).
6. Ak sú zlé všetky rezy, najprv skontroluj spotrebné diely, tlak
   a suchosť vzduchu a výšku rezu, potom test zopakuj s krokom 5 %.
   Až potom „Overené na mojom stroji“ – Studio zapíše dnešný dátum.

## Studio

- Knižnica materiálov bez uložených údajov = orientačná tabuľka
  (45 riadkov). Staršia knižnica dostane tlačidlo „Doplniť orientačnú
  tabuľku“ – pridá len chýbajúce riadky (materiál + hrúbka), nič
  neprepíše.
- Filter Všetko / S235 / S355 / Nerez / Vlastné, odznak „orientačné“
  alebo „overené <dátum>“, pri hodnote skratka zdroja, pod stavom
  zoznam zdrojov a rýchlosť CutMaster na porovnanie.
- „Použiť pre pálenie“ (jadro Unimo) pri štarte z okraja neposiela
  výšku ani oneskorenie prepálenia (ostanú hodnoty horáka).
- Testy: `test/studio/cut_chart_test.mjs` (CI),
  `scripts/studio_materials_test.js` (prehliadač, simulácia).
