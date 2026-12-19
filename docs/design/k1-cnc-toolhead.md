<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K1: CncToolHead a krátky horizont (commit horizon H_c)

Stav: **hotové v simulácii**. Meranie na CM4 + Manta M8P (8 h test,
latencie vstupov) čaká na hardvér.

## Čo sa rieši

Klipper v tlačovom režime posiela pohyby do fronty krokov približne
1 sekundu dopredu. Pohyb, ktorý je už v tejto fronte („committed“), sa
nedá zmeniť ani zrušiť bez núdzového zastavenia. Pre CNC to znamená, že
feed hold, override aj jog reagujú s oneskorením minimálne tohto horizontu.

K1 zavádza:

- sekciu `[machine]` s výberom režimu (`type: printer | mill | plasma | laser`),
- objekt `cnc_toolhead`, ktorý v CNC režime skráti horizont na `commit_horizon`
  (H_c, predvolene 0,3 s),
- meranie skutočného predstihu (lead) a podtečení fronty (stalls),
- skript na meranie na bežiacom simulovanom stroji.

## Konfigurácia

```
[machine]
type: plasma          # printer = tlačový režim bez akejkoľvek zmeny
commit_horizon: 0.3   # sekundy, rozsah 0.15 až 1.0
```

`commit_horizon` pri `type: printer` vyvolá chybu konfigurácie (aby sa
nastavenie potichu neignorovalo). Kinematika ostáva zatiaľ v `[printer]`.

## Ako to funguje

Všetky časové okná, ktoré určujú predstih, sa v CNC režime vynásobia
pomerom `H_c / 1,0 s`:

| Okno | Tlač | CNC pri H_c = 0,3 s |
|---|---|---|
| `buffer_time_high` (max. predstih toolheadu) | 1,0 s | 0,3 s |
| `buffer_time_start` (predstih pri štarte z pokoja) | 0,25 s | 0,075 s (prakticky 0,1 s, MIN_KIN_TIME) |
| lookahead flush (dávka plánovania) | 0,15 s | 0,045 s |
| generovanie krokov (BGFLUSH_SG low/high) | 0,45 / 0,7 s | 0,135 / 0,21 s |
| pozadie bez krokov (BGFLUSH low/high/extra) | 0,2 / 0,4 / 0,25 s | 0,06 / 0,12 / 0,075 s |

Pomer sa musí zachovať: ak by generovanie krokov bežalo ďalej dopredu
(0,7 s) ako horizont toolheadu (0,3 s), toolhead by neustále hlásil
vyprázdnenie fronty a plánoval zastavenie na konci každej dávky.

### Zásah do jadra Klippera (prečo a aký malý)

V `klippy/toolhead.py` a `klippy/extras/motion_queuing.py` boli konštanty
použité priamo v metódach. Zmenili sa na atribúty inštancie s **rovnakými
predvolenými hodnotami** a pribudli dve malé metódy
(`ToolHead.set_buffer_times`, `PrinterMotionQueuing.set_flush_times`).
Bez `[machine]` alebo s `type: printer` sa ich nikto nedotkne, takže
tlačový režim počíta presne to isté (overené regresiou K0).

Tretí malý zásah je v `src/stepper.c` (MCU): tolerancia kontroly
„Stepper too far in past“ je 20 ms iba pri simulovaných GPIO, inak
pôvodná 1 ms (pozri výsledky nižšie).

Alternatíva bola skopírovať tri metódy toolheadu do podtriedy
`CncToolHead`. Zamietnuté: kópia by sa pri preberaní opráv z upstreamu
potichu rozchádzala s originálom, kým zmena konštánt na atribúty je
malý a ľahko zlúčiteľný rozdiel.

## Meranie a príkazy

- `CNC_HORIZON` vypíše H_c, aktuálny a maximálny predstih, počet vzoriek
  a podtečení.
- `CNC_HORIZON HORIZON=0.25` zmení H_c (počká, kým stroj stojí).
- `CNC_HORIZON RESET=1` vynuluje štatistiky.
- Stav je v API ako objekt `cnc_toolhead` (`lead_now`, `lead_max`,
  `stalls`, `commit_horizon`) a `machine` (`type`, `cnc_mode`).
- `scripts/cnc_horizon_soak.py` spustí cez Moonraker vygenerovanú „rezaciu“
  úlohu (diery z krátkych úsečiek, dlhé rovné rezy, oblúky) pre každý H_c
  a vyhodnotí výsledok. **Iba pre simulovaný stroj.**

## Výsledky v simulácii (VM cnc, 2 jadrá i3-3240, Linux MCU so simulovanými GPIO)

Úloha zo `scripts/cnc_horizon_soak.py` (diery z krátkych úsečiek, rovné
rezy 450 mm, oblúky), každá asi 150 s. Po odstránení dvoch problémov
simulácie (nižšie) prešli všetky behy:

| H_c | Behy | Výsledok | Podtečenia |
|---|---|---|---|
| 1,0 s (ako tlač) | 2 | dobehlo | 0 |
| 0,3 s | 2 | dobehlo | 0 |
| 0,2 s | 2 | dobehlo | 0 |

Dlhší beh pri 0,15 s a 0,3 s: pozri sekciu „Namerané“.

Problémy simulácie, ktoré skresľovali meranie (nesúvisia s H_c):

1. Zabudnutá služba `simulavr` z prvých pokusov bežala na pozadí a
   zaberala celé jedno jadro. Zastavená.
2. Simulované MCU náhodne padalo na „Stepper too far in past“ pri
   **všetkých** H_c, aj pri 1,0 s (teda aj v tlačovom režime). Meranie
   `cyclictest` ukázalo, že VM má oneskorenie časovača až 3,3 ms (10-krát
   za minútu nad 2 ms). Kontrola v `src/stepper.c` povoľuje iba 1 ms.
   Reálny mikrokontrolér také oneskorenie nemá. Riešenie: iba pri
   `CONFIG_LINUX_GPIO_SIM` je tolerancia 20 ms (nič fyzické sa tam
   nekrokuje). Pre skutočné dosky ostáva 1 ms bez zmeny.

**Dôležité zistenie pre K2:** nameraný maximálny predstih je oveľa väčší
ako H_c (rádovo sekundy). Dlhý pohyb (napr. rovný rez 450 mm pri
3000 mm/min = 9 s) sa do fronty zapíše celý naraz. H_c obmedzuje, kedy sa
pohyb do fronty zapíše, ale nie jeho dĺžku. Feed hold v K2 preto musí
dlhé pohyby deliť na krátke úseky (rádovo H_c / 2) alebo vedieť zastaviť
pohyb, ktorý už vo fronte je. Bez toho by hold počas dlhého rezu reagoval
až na konci úsečky.

## Čo zostáva na hardvér (odložené)

- 8-hodinový test na CM4 + M8P bez „Timer too close“ pri zvolenom H_c.
- Meranie latencií vstupov (tlačidlo hold, arc OK) od pinu po reakciu.
- Určenie najmenšieho bezpečného H_c pre reálnu dosku (USB aj CAN).

## Testy

- `test/klippy/cnc_toolhead.test`: CNC režim na plasma_table, zmena H_c
  počas programu (0,3 → 0,2 → 1,0 s), pohyby aj oblúky.
- `test/klippy/machine_printer.test`: `type: printer` beží ako doteraz.
- `test/klippy/machine_invalid.test`: CNC voľba pri `type: printer` musí
  zlyhať.
- Regresia K0 (`scripts/ci-regression.sh`) potvrdzuje, že tlačový režim
  dáva bit po bite rovnaké príkazy pre MCU ako upstream.

## Namerané

Dlhé behy (asi 300 s, rovnaká úloha, 2026-12-11):

| H_c | Výsledok | Podtečenia | Predstih medián | Predstih p95 | Predstih max |
|---|---|---|---|---|---|
| 0,15 s | dobehlo | 0 | 1,01 s | 8,35 s | 9,24 s |
| 0,3 s | dobehlo | 0 | 1,18 s | 8,54 s | 9,39 s |

Predstih (lead) je čas od „teraz“ po koniec posledného pohybu zapísaného
do fronty. Je väčší ako H_c, lebo celý pohyb sa zapisuje naraz: medián
zodpovedá kratším pohybom, p95 a max dlhým rezom (9 s). Toto rieši K2
delením pohybov na krátke úseky.
