# Príprava (CAM): DXF → rozloženie na plechu → G-kód

Stav: DXF a Tvary, plazma. Kód: `studio/app/js/cam-*.js`, `prepare.js`,
testy `test/studio/cam_test.mjs` a `nest_test.mjs`.

## Čo sa rozhodlo
- Príprava beží **celá v prehliadači** (Unimo Studio), bez servera a bez
  závislostí. Geometria (`cam-geom.js`, `cam-dxf.js`, `cam-nest.js`,
  `cam-post.js`) nemá DOM a dá sa testovať v node.
- Výstupom je len súbor G-kódu uložený do stroja. **Program sa nikdy
  nespustí sám**, používateľ ho otvorí v karte Prevádzka.
- Parametre rezu (posuv, výšky, oneskorenie, kerf) sa berú z tabuľky
  materiálov. Karta Horák / tryska drží len to, čo patrí k horáku
  (nábeh, presah, bezpečná výška, najmenší otvor) a rozšíriteľný zoznam
  trysiek a vlastných parametrov (kľúč, hodnota; zapisujú sa do
  komentára v G-kóde). Profil je verzovaný (`prep_torch`, `v: 1`).

## Import
Podporované entity: LINE, CIRCLE, ARC, LWPOLYLINE (aj oblúky/bulge),
POLYLINE, SPLINE, ELLIPSE. Jednotky podľa `$INSUNITS` (palce → mm).
Otvorené čiary sa spájajú podľa koncových bodov (tolerancia 0,01 mm).
Nepodporované entity sa preskočia s upozornením, binárny DXF sa
odmietne. Obrysy sa delia podľa hĺbky vnorenia: párna hĺbka = vonkajší
obrys kusu, nepárna = otvor.

## Rozloženie podľa skutočného tvaru (v0.4.0-rc.9)
Plech je mriežka malých buniek (0,5 až asi 1,4 mm podľa veľkosti plechu).
Každý diel má pre každý povolený uhol dve množiny buniek: **telo** (všetko,
čoho sa dotýka) a **okolie** (všetko bližšie ako medzera). Diel ide na
najnižšie, potom najľavejšie miesto, kde sa jeho telo nedotkne žiadneho
okolia. Obe množiny sú zaokrúhlené na bezpečnú stranu, takže medzera je
vždy aspoň zadaná; stojí to najviac jednu bunku plechu na diel.

- **Medzera medzi dielmi = šírka rezu z materiálu + zadaný odstup.** Do
  rc.8 bol odstup priamo vzdialenosť dielov, teraz je to materiál, ktorý
  medzi rezmi naozaj ostane.
- **Otáčanie:** bez, iba 180° (smer brúsenia), 90°, 45°, 15°. Pri 45°
  a 15° sa skúsi aj natočenie podľa najdlhšej hrany (šikmo nakreslený
  diel).
- **Diely v otvoroch** idú pred všetkými ostatnými miestami, lebo nestoja
  žiadny plech. Otvor, ktorý sa nebude rezať (menší ako najmenší otvor),
  ostane prázdny. Dá sa vypnúť.
- Skúša sa viac poradí dielov a malé zmeny najlepšieho, najviac 4 s, vo
  vlákne na pozadí (`cam-nest-worker.js`), aby Studio nezamrzlo. Jedným
  z kandidátov sú pôvodné police, výsledok teda nikdy nie je horší.
- **Využitie** sa počíta z čistej plochy dielov (bez otvorov), pre celý
  plech aj pre použitý pás; vidno aj koľko plechu ostane.
- **Ručne:** diel sa ťahá prstom alebo myšou a otáča o 90° alebo 15°.
  Diel príliš blízko iného alebo mimo plechu je červený a kým sa
  neposunie, program sa nedá vytvoriť. Kontrola je presná (vzdialenosť
  obrysov), nie z mriežky. Zmena rozmerov, materiálu alebo kusov počíta
  rozloženie znova a ručné úpravy zruší.

**Alternatívy:** no-fit polygon (SVGnest, Deepnest, knižnica Clipper; MIT,
GPL a Boost sú s GPLv3 zlučiteľné) dáva o niečo tesnejšie rozloženie, no
je citlivý na zaokrúhľovanie pri oblúkoch a otvoroch a pridal by cudzí kód
do Studia bez závislostí. Mriežka zvláda ľubovoľný tvar, otvory aj
prekážky rovnako, čo sa hodí pre zvyšky plechu (krok 6). Kód je vlastný.

## Dráha rezu
- Korekcia kerfu: vonkajší obrys sa posunie von o kerf/2, otvory dnu
  o kerf/2. Otvor, ktorý by po korekcii zanikol, sa vynechá s
  upozornením.
- Nábeh (lead-in) kolmo do odpadu, najradšej v strede najdlhšej hrany,
  inak čo najďalej od rohov. Drží sa od susedných dielov, od dielov
  v otvore aj od okraja plechu. Kde nie je miesto, skráti sa a Príprava na
  to upozorní. Na konci je presah.
- Poradie: vnútorné pred vonkajším (diel v otvore, potom otvor, potom
  obrys). Diely idú po najbližších a cesta sa potom skracuje obracaním
  a presúvaním úsekov.
- Materiály so štartom z okraja (bez prerazenia) zatiaľ nie sú
  podporované, Príprava na to upozorní.

## Dialekty G-kódu
- **Unimo Core**: `M3` spustí celý cyklus (výška prerazenia, Arc OK,
  oneskorenie, výška rezu) z tabuľky materiálov, `M5` vypne.
- **FluidNC**: výšky a oneskorenie priamo v kóde (`G0 Z`, `M3 S1000`,
  `G4 P`, `G1 Z`). **Neotestované na stroji.**

## Čo ešte chýba
STEP, rúry, viac plechov, spoločný rez, simulácia kolízií so zdvihnutým horákom.
