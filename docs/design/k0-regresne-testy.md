<!--
Copyright (C) 2026  LuKo
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K0: CI a regresné testy tlačového režimu

Krok K0 z návrhu CNC režimu: *fork, CI, regresné testy cez batch mode
(klippy -o). Hotové, keď je CI zelené a tlačový režim je bit po bite rovnaký
ako upstream.*

## Čo sa rozhodlo

1. **Porovnanie s upstreamom pri každom behu CI.** Skript
   `scripts/ci-regression.sh` nájde commit upstreamu, z ktorého fork vychádza
   (`git merge-base HEAD` a Klipper3d/klipper master), a rozbalí ho cez
   `git archive` do dočasného priečinka. Vo forku sa tým nič nemení.
2. **Rovnaký vstup, iný hostiteľský softvér.** `scripts/regression_compare.py`
   spustí každý test `test/klippy/*.test` **z upstreamového stromu** dvakrát:
   raz s klippy z upstreamu a raz s klippy z forku. Konfig, G-kód aj
   dátové slovníky MCU sú v oboch behoch rovnaké. Porovnáva sa SHA-256
   výstupu `klippy -o`, teda presný prúd príkazov pre MCU (kroky, časy,
   výstupy). Stačí jeden odlišný bajt a test zlyhá.
3. **CI workflow** `.github/workflows/build-test.yaml` (upstreamový súbor,
   malá úprava): checkout s celou históriou a nový krok po `ci-build.sh`.
   Slovníky sa berú z `ci_build/dict`, ktoré `ci-build.sh` aj tak preloží.
4. **Testy forku** (napr. `linux_gpio_sim.test`, `plasma_table_sim.test`)
   bežia v bežnom `ci-build.sh` cez `test_klippy.py`. S upstreamom sa
   neporovnávajú, lebo upstream ich nevie spustiť.

## Prečo

- Krok R6 návrhu sľubuje, že pôvodný ToolHead a tlačový režim sa nemenia.
  Toto je jeho automatická kontrola: každá zmena v `klippy/`, ktorá by
  potichu zmenila správanie tlače, sa ukáže v CI.
- Porovnanie s upstreamom pri behu je lepšie ako uložené „zlaté" výstupy:
  po zlúčení novej verzie upstreamu sa referencia posunie sama a netreba
  nič pregenerovať.

## Alternatívy

| Možnosť | Prečo nie |
|---|---|
| Uložené referenčné výstupy v repozitári | po každom merge upstreamu treba pregenerovať, veľké binárne súbory |
| Porovnávať aj s logom klippy | log obsahuje časy a cesty, nie je deterministický |
| Samostatný workflow | znova by inštaloval toolchainy a prekladal slovníky, dvojnásobný čas |

## Lokálne spustenie (počítač cnc)

```
cd ~/projekty/unified-machine-control
PYTHON=~/klippy-env/bin/python DICTDIR=~/printer_data/build/dict \
SKIP_MISSING_DICT=1 ./scripts/ci-regression.sh
```

`SKIP_MISSING_DICT=1` preskočí testy, pre ktoré lokálne chýba toolchain
(napr. ar100 a PRU). V CI sa nepreskakuje nič.

## Zistenia pri ladení (rozpracované)

- Surový výstup `klippy -o` nie je deterministický ani medzi dvoma behmi
  toho istého stromu: balenie správ do sériových rámcov závisí od časovania
  hostiteľa. Preto sa výstup dekóduje slovníkom a porovnávajú sa príkazy.
- Aj dekódované príkazy sa medzi behmi líšia poradím medzi rôznymi frontami
  (napr. `endstop_home` vs. kroky iného motora). Porovnáva sa preto poradie
  príkazov pre každý objekt (oid) zvlášť. Overenie tejto úpravy na celej
  sade testov ešte prebieha.
