<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K2: Feed hold a resume (preplánovanie)

Stav: **hotové v simulácii**. Meranie reakcie na CM4 + M8P čaká na hardvér.

## Čo to robí

- **Feed hold** zastaví stroj plynule (so zrýchlením stroja), na
  naprogramovanej dráhe, program ostáva načítaný.
- **Resume** pokračuje presne odtiaľ, kde stroj zastal, po pôvodnej dráhe.
- Spustenie: tlačidlo Pozastaviť / Pokračovať v Mainsaile, príkazy
  `PAUSE`, `RESUME`, `CNC_HOLD`, `CNC_RESUME` v konzole, alebo API
  `cnc/hold`, `cnc/resume` (Moonraker: `/printer/gcode/script`).

## Ako to funguje

Nový modul `klippy/extras/cnc_motion.py` (objekt `cnc_motion`) sa v CNC
režime zaradí medzi `gcode_move` a toolhead ako „move transform“:

1. **Delenie pohybov.** Každý G0/G1 (aj úsečky oblúkov G2/G3) sa rozdelí
   na úseky dlhé asi `segment_ratio × commit_horizon` času pri danej
   rýchlosti (predvolene 0,25 × 0,3 s = 75 ms), minimálne
   `min_segment_length` (1 mm). Úseky ležia na tej istej priamke, takže
   plánovač ich prejde plynulo bez spomalenia.
2. **Preplánovanie pri hold.** Pohyby, z ktorých ešte neboli vygenerované
   kroky pre MCU, sa dajú zmeniť. Pri hold:
   - všetko z lookahead fronty sa zapíše do trapq,
   - určí sa čas rezu: tesne za posledným vygenerovaným krokom (a aspoň
     50 ms od „teraz“),
   - z trapq sa prečíta zvyšok dráhy za týmto časom (nová C funkcia
     `trapq_cnc_extract_future`),
   - za časom rezu sa dráha odreže (`trapq_cnc_truncate`) a namiesto nej
     sa pridá spomalenie po tej istej dráhe až do zastavenia,
   - zapamätá sa, ktoré úseky po bode zastavenia treba pri resume poslať
     znova.
3. **Resume** pošle najprv zvyšok prerušenej dráhy (od bodu zastavenia),
   potom pokračuje ďalšími úsekmi. Stroj sa rozbehne z nuly.

Prečo je spomalenie bezpečné aj cez rohy: spomaľuje sa maximálnym
dovoleným zrýchlením stroja (pri osi Z obmedzené `max_z_accel`), teda
najprudšie, ako sa dá. Pôvodný plán musel na tej istej dráhe dodržať
rýchlosti v rohoch a zastaviť na konci fronty, a nikdy nemohol klesať
rýchlejšie. Nová rýchlosť je preto v každom bode menšia alebo rovná
pôvodnej, takže rýchlosti v rohoch aj zastavenie sú splnené.

### Prečo hold nečaká na G-kódový mutex

Kým beží riadok G-kódu (napr. dlhý G1), drží G-kódový mutex. Bežný
príkaz z konzoly (aj `PAUSE` z Mainsailu) by čakal až do konca riadku.
`cnc_motion` preto obalí webhook `gcode/script`: ak je celý skript iba
`PAUSE`, `RESUME`, `CNC_HOLD` alebo `CNC_RESUME`, vykoná sa okamžite a
do fronty G-kódu sa vôbec nedostane (podobne ako „realtime“ znaky v
grbl/FluidNC).

Počas hold je stav úlohy v Mainsaile „paused“ (`print_stats.note_pause`),
po resume znova „printing“.

## Namerané v simulácii (VM cnc, 2026-12-11)

Test `scripts/cnc_live_test.py feed_hold`: rovný rez 900 mm pri
3000 mm/min (50 mm/s), max_accel 500 mm/s², hold v strede, resume.

| Variant | H_c | Začiatok spomalenia | Zastavenie | Dráha po hold |
|---|---|---|---|---|
| bez preplánovania (iba zastaviť podávanie) | 0,3 s | ~0,45 s | 0,55 s | 24,6 mm |
| bez preplánovania | 0,15 s | ~0,23 s | 0,33 s | 13,6 mm |
| **s preplánovaním** | 0,3 s | **0,18 s** | 0,28 s | 11,6 mm |
| **s preplánovaním** | 0,15 s | **0,09 s** | 0,19 s | 7,2 mm |

Samotné spomalenie z 50 mm/s trvá 0,1 s a 2,5 mm (fyzika, v² / 2a).
Pri H_c = 0,15 s je splnený cieľ návrhu „spomalenie začne do 100 ms“.
Na skutočnej doske treba overiť, či H_c 0,15 s zvládne aj 8 h bez chyby.

Test `hold_on_path`: obdĺžnik 100 × 60 mm štyrikrát dookola, 8 holdov
v náhodných časoch (aj blízko rohov). Žiadna odchýlka od naprogramovanej
dráhy (0,0 mm), koncová poloha presná, žiadna chyba MCU.

## Konfigurácia (sekcia [machine])

```
segment_ratio: 0.25        # dĺžka úseku ako podiel commit_horizon
min_segment_length: 1.0    # mm
```

## Obmedzenia (riešia ďalšie míľniky)

- **Stop/zrušenie počas hold (K3):** tlačidlo Zrušiť v Mainsaile počas
  hold zatiaľ čaká, kým sa program neobnoví. Cycle stop príde v K3.
- **Výstupy (horák, K8):** príkazy ako M3/M5 sa plánujú na čas pohybu.
  Ak hold preruší dráhu pred už naplánovaným prepnutím výstupu, výstup
  sa prepne v pôvodnom čase. Horák sa bude pri hold vždy vypínať v K8.
- **G4 (prestávka)** sa pri hold v jej priebehu skráti.
- Hold počas homingu, sondovania a FORCE_MOVE sa nepreplánuje (tieto
  pohyby nejdú cez `cnc_motion`).
- Preplánovanie pozerá najviac 4096 položiek trapq, inak sa použije
  pomalší spôsob (zastavenie podávania).

## Zásah do jadra

- Nový C súbor `klippy/chelper/trapq_cnc.c` (dve funkcie), zaregistrovaný
  v `klippy/chelper/__init__.py` (riadok v zozname súborov a deklarácie).
- `cnc_motion` používa vnútorné časti toolheadu (`print_time`,
  `commanded_pos`, `lookahead`, `_flush_lookahead`). Pri preberaní zmien
  z upstreamu treba tieto miesta skontrolovať; pokrývajú ich testy.

## Testy

- `test/klippy/cnc_feed_hold.test` (dávkový režim): delenie dlhých
  pohybov, oblúky, príkazy hold/resume bez pohybu.
- `scripts/cnc_live_test.py` (živá simulácia): `feed_hold`,
  `hold_on_path`.
