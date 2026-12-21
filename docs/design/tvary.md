# Príprava → Tvary (parametrické diely bez DXF)

Karta **Tvary** v Príprave (medzi Importom a Kusmi) vyrobí diel zadaním
rozmerov. Hotový diel ide do **Kusov** a **Rozloženia** ako keby bol načítaný
z DXF, takže platí všetko ostatné: kompenzácia rezu z materiálu, nájazdy a
odjazdy z karty Horák / tryska, poradie rezov (diery pred obrysom), export.

## Tvary
- **Kruh**, **medzikružie** (vonkajší a vnútorný Ø).
- **Obdĺžnik / štvorec**; rohy ostré, zaoblené (R) alebo skosené.
- **Trojuholník**: pravouhlý podľa odvesien, všeobecný podľa troch strán
  (kontrola, že sa dá zostaviť); rohy ostré, zaoblené alebo zrezané.
- **Príruba**: vonkajší Ø, vnútorný Ø (0 = bez), rozstupová kružnica, počet
  a Ø dier, začiatočný uhol.

## Diery (do každého tvaru, aj viac skupín naraz)
- **V rohoch** s odsadením od oboch hrán (obdĺžnik, trojuholník; pri
  zaoblených / skosených rohoch sa počíta od pôvodného ostrého rohu).
- **Mriežka** (počet a rozstup v X a Y, poloha prvej diery).
- **Na kružnici** (počet, rozstupová kružnica, uhol; stred = stred dielu
  alebo vlastný).
- **Jednotlivo** podľa súradníc.
- **Drážka** (dĺžka, šírka, poloha, uhol).

Počiatok súradníc dielu je ľavý dolný roh jeho obalového obdĺžnika; tie isté
súradnice sa používajú pri dierach.

## Upozornenia
- diera menšia ako hrúbka vybraného materiálu (v náhľade aj v Rozložení pre
  všetky diely vrátane DXF; diera sa aj tak reže, upozornenie je informatívne),
- diera mimo dielu, v strednom otvore medzikružia alebo prekrývajúca inú,
- neplatné rozmery (vnútorný Ø ≥ vonkajší, nemožný trojuholník, zaoblenie
  väčšie ako strana, skrutky, ktoré sa nezmestia na rozstupovú kružnicu).

## Ovládanie
Veľké číselné polia (min. 48 px) otvárajú numerickú klávesnicu Studia;
bez dotykovej obrazovky stačí klávesnica počítača. Náhľad je živý (SVG s
kótami: celkový rozmer, Ø, rozstupová kružnica, polohy prvej diery).
Hotový diel sa dá v Kusoch **Upraviť** (vráti sa do Tvarov a uloží späť).

## Šablóny
„Uložiť ako šablónu“ uloží aktuálny tvar (aj diery) pod názvom do databázy
Moonrakeru (kľúč `prep_shapes`, spoločné pre všetky prehliadače stroja);
**Načítať** ho vráti do editora, **Odstrániť** zmaže.

## Technika
- `studio/app/js/cam-shapes.js`: geometria (bez DOM), `buildShape()` vráti
  diel `{outer, holes, bb, qty}` ako `buildParts()` pri DXF; oblúky sa
  nahrádzajú úsečkami s odchýlkou 0,04 mm.
- `studio/app/js/cam-shape-view.js`: náhľad s kótami (SVG text).
- UI: `prepare.js` (`r_shapes`), texty `i18n-cam.js`.
- Testy: `test/studio/shapes_test.mjs`, `shape_view_test.mjs` (v CI),
  vrátane kontroly kompenzácie rezu (obrys +kerf/2, diery −kerf/2) a G-kódu
  oboch dialektov.

## Rozhodnutia a alternatívy
- Kružnice sa nahrádzajú mnohouholníkom (rovnako ako DXF), nie G2/G3: celé
  CAM je postavené na mnohouholníkoch; G2/G3 je možné doplniť do
  postprocesora neskôr.
- Šablóny sú v databáze stroja, nie v prehliadači: rovnaké na tablete aj na
  kioskovom monitore.
- Odmietnuté: kreslenie myšou (nie je pre dotyk) a samostatný zoznam tvarov
  mimo Kusov (dvojitá správa dielov).
