# Import STEP (Unimo 0.7.0, krok B)

## Čo sa rozhodlo
- **Jeden STEP = jeden diel.** Súbor s viac telesami (zostava) sa odmietne s vysvetlením. Počet kusov zadáva operátor ručne.
- **Výpočet beží v zariadení, kde je Studio otvorené** (Web Worker `step-worker.js`), nie na riadiacej jednotke. Na jednotku ide len výsledok (rozpoznané parametre, pri plechu obrys); model sa nikam neposiela.
- **Knižnica:** occt-import-js 0.0.23 (OpenCascade, LGPL 2.1), lokálne súbory v `studio/app/vendor/occt-import-js/`, žiadny internet. 7,6 MB wasm, import kocky ~0,5 s, inicializácia ~0,5 s. Licencia a zdroj sú v O programe, v `vendor/occt-import-js/README.md` a pri knižnici. Knižnica je samostatný súbor, dá sa nahradiť vlastnou zostavou.
- **Limity:** súbor najviac 25 MB; časový limit čítania 180 s, potom sa worker ukončí a ukáže sa hláška; tlačidlo Zrušiť; chýbajúce WebAssembly a nedostatok pamäte majú vlastné hlášky. Stránka nezamrzne.
- **Sieť:** `linearDeflectionType: bounding_box_ratio`, `linearDeflection: 0.0001`, `angularDeflection: 0.1` (pri hrubšej sieti vychádza priemer o 0,05 mm menší).

## Rozpoznanie (`cam-step.js`, bez DOM, testované)
Knižnica dáva len sieť a rozsahy trojuholníkov plôch, nie typ plochy. Každá plocha sa klasifikuje z trojuholníkov (rovina: všetky normály rovnaké; valec: normály ležia v rovine, kružnica sa preloží metódou najmenších štvorcov). Rozpoznáva sa:
- **Plech:** dve rovnobežné veľké roviny (jedna hrúbka), bočné steny kolmé, valce len rovnobežné s normálou. Obrys a otvory = hrany, ktoré patria jednému trojuholníku hornej roviny; obrys sa otočí na najmenší obdĺžnik. Kruhové otvory sa vypíšu, iné (drážky) sa len spočítajú.
- **Rúra:** dva súosé valce (vonkajší, vnútorný), dve koncové roviny, priečne kruhové otvory cez os. Šikmý rez = uhol koncovej roviny.
- **Jokel:** 4 + 4 rovnobežné roviny stien, 4 vonkajšie a 4 vnútorné rádiusy (alebo žiadne), dve koncové roviny, kruhové otvory kolmé na steny.
- **Dĺžka dielu = najväčšia celková dĺžka.** Pri šikmom reze sa ukážu obe miery (napr. 500 / 460).
- **Všetko ostatné sa odmietne** (uholník, T, I, U, ohnutý plech, stupňovitý alebo sústružený diel, plná tyč, otvor mimo osi, drážka v rúre…) s jasnou slovenskou hláškou. Pri neistote sa pole označí červene a operátor ho potvrdí alebo opraví.

## Dátový model (verzia 1)
```
{ v: 1, type: 'sheet' | 'profile', kind: 'sheet' | 'tube' | 'rect',
  name, qty, material, source: {file, bytes},
  sheet:   { thickness, outline: {w,h}, holes: [{d,cx,cy}], holeCount }
  profile: { length, lengthShort|null, ends: [{angle, azimuth}, {…}],
             holes: [{d, pos, azimuth, through}],
             tube: od, wall | rect: w, h, wall, rOuter, rInner },
  reserved: { rotary_axis, window_mm, feed_per_burn, touch_new_end, stages } }
```
Pole `reserved` je pripravené na 0.8.0 (otočná os, pálenie v okne najviac 2 500 mm od voľného konca, posun tyče o vypálenú dĺžku, nájdenie nového konca dotykom, kusy dlhšie ako 2 500 mm na etapy s prekrytím; platí len pre profily). V 0.7.0 ho nič nečíta. Poloha otvoru `pos` sa meria od najdlhšieho konca; `azimuth` je uhol okolo osi od smeru šikmého rezu (inak od prvého otvoru).

Plech ide po potvrdení ako diel do dnešného rozkladania (rovnaká cesta ako DXF). Rúry a jokle sa ukladajú do databázy Studia (`step_profiles`), v rc.1 len ako evidencia.

## Testy
- `test/studio/step_test.mjs`: skutočná knižnica na 11 malých STEP (`test/studio/step/`, vymyslené diely, tvorí ich `scripts/make_step_fixtures.py` cez cadquery).
- `test/studio/browser/step_import_test.mjs`: obrazovka rozpoznania, odmietnutia, súbor nad 25 MB, Zrušiť (iPad 1180×820 a 1280×1024).
- `test/studio/sheet_golden_test.mjs`: zlaté výstupy G-kódu dnešného rezania plechov; import STEP ich nesmie zmeniť.

## Alternatívy
- Rozpoznanie na strane jednotky (Python + OpenCascade): odmietnuté, Pi nemá výkon a pamäť, model by sa musel posielať.
- Čítať typ plochy priamo z OpenCascade: knižnica ho nevystavuje; klasifikácia z siete je dosť presná pri jemnej sieti.
