# Profily v Príprave a Prevádzke: 3D rozloženie a simulácia (0.7.1)

Stav: implementované vo verzii 0.7.1-rc (2026-12-24). Návod pre operátora:
`docs/navod-profily.md`, `docs/guide-profiles.md`.

## Rozhodnutia
* **Vlastný 3D vykresľovač** (`scene3d.js`, Canvas 2D, rádovo 300 riadkov) namiesto
  knižnice (three.js). Dôvody: bez ďalšej závislosti a licencie, beží offline v
  zariadení s otvoreným Studiom, malé a vieme ho pre slabé zariadenie
  zjednodušiť na bočný/horný 2D pohľad. Alternatíva: three.js (MIT, WebGL) – lepší
  výkon pri veľkých scénach, ale vendorovanie ~600 kB a WebGL na slabom kiosku
  nemusí ísť. Pre tieto scény (stovky štvoruholníkov) stačí maliarov algoritmus.
* **Ručné poradie** = `layout` v `buildPlan` (`cam-plan.js`): pre skupinu profilov
  zoznam tyčí a poradie kusov (token `idČasti#n`). Dva susedné kusy tej istej
  časti s jedným šikmým koncom tvoria pár (zdieľaný rez). Chýbajúce kusy sa
  pridajú na koniec, neznáme sa zahodia. Poradie sa ukladá v `localStorage`
  (kľúč `unimo_bar_layout`) v zariadení; plán sa vždy počíta z neho.
* **Presun** (`bar-layout.js`): `tryMove` skúsi nové poradie, zamietne ho, ak
  tyč pretečie (`overfull`), a pri rozdelení páru vráti rozdiel spotreby.
* **Geometria dielov** (`bar-geo.js`): poloha z rezov plánu, B kus sa otáča o
  180° okolo osi kolmej na šikmý rez, takže sedí v rovine zdieľaného rezu.
* **Simulácia** (`profile-sim.js`): iba výpočet v zariadení. Etapy: kým rezy
  vojdú do okna (predvolene 2 500 mm od voľného konca), potom posun tyče o
  vypálenú dĺžku. Časová os: presun, prepálenie, pálenie (rýchlosť z parametrov
  horáka), posun. Z horáka pri jokle: polomer prierezu v smere hore.
* **Žiadny príkaz do stroja:** `profile-run.js` nevolá API. START pre profily
  blokuje server (`ROTARY_READY = False`, test `test_work_mode.py`).
* **Rozmery stola** z konfigurácie (`stepper_x/y/z.position_max`); keď chýbajú,
  scéna použije náhradné a povie to.

## Čo príde (0.8.0)
Otočná os, NC kód pre profily, okno pálenia na stroji, hľadanie nového konca
dotykom – polia sú rezervované v zázname (`reserved`).
