<!--
Copyright (C) 2026  Lukáš Koprivňák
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

## Čo presne sa porovnáva

Pri ladení sa ukázalo, že výstup `klippy -o` nie je úplne deterministický
ani pri dvoch behoch toho istého kódu. Porovnanie preto prebieha v troch
krokoch:

1. **Dekódovanie:** surové bajty sa neporovnávajú. Balenie správ do
   sériových rámcov závisí od časovania hostiteľa. Výstup sa dekóduje
   slovníkom MCU (ako `klippy/parsedump.py`) na zoznam príkazov
   so všetkými parametrami vrátane časov (clock).
2. **Po objektoch a frontách:** poradie príkazov pre jeden objekt (motor,
   pin, snímač, SPI zariadenie) musí byť zhodné. Kroky motora
   (`queue_step`, `set_next_step_dir`, `reset_step_clock`) idú vo vlastnej
   fronte, ostatné príkazy toho istého objektu (napr.
   `stepper_stop_on_trigger` pri homingu) v inej, preto sa porovnávajú
   ako dve samostatné postupnosti. Prekladanie rôznych front medzi sebou
   sa medzi behmi mení, preto sa neporovnáva.
3. **Displeje sa vynechávajú:** obnova displeja (`st7920_*`, `hd44780_*`)
   beží podľa reálneho času, počet aktualizácií závisí od dĺžky behu.
   Nejde o pohyb.
4. **Dobehnutie pohybov:** na koniec G-kódu každého testu sa (pre oba
   stromy rovnako) pridá `M400` a `G4 P500`, aby ukončenie klippy
   neodrezalo posledné príkazy.
5. **Koniec behu:** príkazy odoslané pri ukončení klippy (napr. vypnutie
   motorov) sa niekedy do súboru zapíšu a niekedy nie. Tolerujú sa iba
   vtedy, keď je jedna postupnosť začiatkom druhej a všetky príkazy navyše
   ležia v posledných 100 riadkoch výstupu. Výpis to označí ako
   „exit tail differs".
6. **Opakovanie (najviac 4 pokusy):** skutočná regresia je
   deterministická, artefakt časovania nie. Test, ktorý zlyhá, sa spustí
   znova a nahlási sa až vtedy, keď zlyhajú všetky pokusy (výpis „passed
   on retry"). Pôvodne bol jeden opakovaný pokus; 11. 12. 2026 v CI
   zlyhal prípad `printer-artillery-genius-pro-2022.cfg` dvakrát po sebe
   (príkaz ventilátora riadený reálnym časom na vyťaženom CI stroji),
   lokálne prešiel 3 z 3. Preto 4 pokusy.

## Výsledok (11. 12. 2026, počítač cnc)

Fork `feature/cnc-mode` proti upstreamu 716ec7c2d: **238 behov porovnaných,
0 rozdielov** (2 testy preskočené lokálne pre chýbajúci PRU toolchain,
v CI bežia). Jeden zriedkavý artefakt časovania (1 z 238) zachytí
opakovanie.

**Overenie citlivosti:** zmena `square_corner_velocity` z 5,0 na 5,01
(0,2 %) v kópii forku spôsobila zlyhanie testov s presným miestom rozdielu
(iný `clock` pri homingu, iný `interval` krokov). Kontrola teda odhalí aj
veľmi malú zmenu správania plánovača.
