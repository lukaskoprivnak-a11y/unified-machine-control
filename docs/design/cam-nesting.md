# Príprava (CAM): DXF → rozloženie na plechu → G-kód

Stav: fáza 1 (DXF, plazma). Kód: `studio/app/js/cam-*.js`, `prepare.js`,
testy `test/studio/cam_test.mjs`.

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

## Rozloženie (fáza 1)
Police (shelf) podľa ohraničujúcich obdĺžnikov: najväčšie kusy prvé,
voliteľné otočenie o 90°, okraj plechu a odstup kusov. Rýchle,
bez prekrytí, no plytvá miestom pri nepravidelných tvaroch.
Alternatívy do budúcna: no-fit polygon / pravé tvarové rozloženie,
spoločný rez medzi kusmi, rozloženie na viac plechov.

## Dráha rezu
- Korekcia kerfu: vonkajší obrys sa posunie von o kerf/2, otvory dnu
  o kerf/2. Otvor, ktorý by po korekcii zanikol, sa vynechá s
  upozornením.
- Nábeh (lead-in) v strede najdlhšej hrany, kolmo do odpadu (pri otvore
  do výrezu, skrátený pre malé otvory), presah na konci.
- Poradie: v každom kuse otvory od najmenšieho, potom obrys; kusy
  podľa najbližšieho suseda.
- Materiály so štartom z okraja (bez prerazenia) zatiaľ nie sú
  podporované, Príprava na to upozorní.

## Dialekty G-kódu
- **Unimo Core**: `M3` spustí celý cyklus (výška prerazenia, Arc OK,
  oneskorenie, výška rezu) z tabuľky materiálov, `M5` vypne.
- **FluidNC**: výšky a oneskorenie priamo v kóde (`G0 Z`, `M3 S1000`,
  `G4 P`, `G1 Z`). **Neotestované na stroji.**

## Čo ešte chýba
STEP, rúry, tvarový nesting, viac plechov, spoločný rez, ručné
presúvanie kusov, simulácia kolízií so zdvihnutým horákom.
