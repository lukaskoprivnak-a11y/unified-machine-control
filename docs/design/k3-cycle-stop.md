<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K3: Cycle stop a stavový automat

Stav: **hotové v simulácii**.

## Cycle stop

Zastaví program uprostred **bez straty polohy**:

1. Ak stroj ide, urobí sa feed hold s preplánovaním (K2): plynulé
   zastavenie na dráhe, nie okamžité zastavenie krokov.
2. Zvyšok programu sa zahodí (aj čakajúce úseky na opätovné poslanie).
3. Úloha zo SD karty sa zruší (`print_stats` = `cancelled`).
4. `gcode_move` sa nastaví na skutočnú polohu, kde stroj zastal, takže
   ďalší G-kód (aj absolútny) pokračuje správne.
5. Vyšle sa udalosť `cnc:cycle_stop` (použije ju K8 na vypnutie horáka).

Spustenie: tlačidlo **Zrušiť** v Mainsaile (`CANCEL_PRINT`), príkaz
`CNC_STOP` v konzole, API `cnc/stop`. Rovnako ako hold obchádza G-kódový
mutex, takže funguje aj počas dlhého riadku a počas hold.

Rozdiel oproti upstreamu: `CANCEL_PRINT` z Mainsail makier (`mainsail.cfg`)
v CNC režime nevypína ohrev a neparkuje hlavu. Parkovanie po zrušení by
pri plazme hýbalo horákom nad plechom bez vedomia obsluhy. Čo sa má diať po
stope (napr. zdvih Z), sa doplní neskôr ako voliteľné makro.

## Stavy

| Stav | Význam | Prechody |
|---|---|---|
| `idle` | nič sa nevykonáva | pohyb → `run`; hold → `held` |
| `run` | vykonávajú sa pohyby | hold → `hold`; stop → `stopping` |
| `hold` | po hold, stroj ešte spomaľuje | zastavenie → `held`; stop → `stopping` |
| `held` | stojí, program čaká | resume → `run`/`idle`; stop → `stopping` |
| `stopping` | po stope, čaká sa na zastavenie a ukončenie programu | → `idle` |
| (`alarm`) | príde v K10 (E-stop, limity) | |

Stav je v API: objekt `cnc_motion`, pole `state`. Ďalej `hold`,
`hold_count`, `stop_count`, `last_hold_latency`, `last_replan`.

Pravidlá:

- `RESUME` počas `stopping` sa odmietne.
- `CNC_STOP` bez programu a bez pohybu odpovie „Nothing to stop“.
- `CNC_STOP` z konzoly počká na dokončenie stopu, až potom sa vykoná ďalší
  príkaz. Ak je `CNC_STOP` priamo v programe, program sa ukončí po tomto
  riadku.

## Namerané v simulácii (VM cnc, 2026-12-11, H_c 0,3 s)

`scripts/cnc_live_test.py`:

| Test | Výsledok |
|---|---|
| `cycle_stop` (stop počas rezu 50 mm/s) | stav `idle` za 0,5 s, dráha po stope 12,3 mm, úloha `cancelled`, poloha v G-kóde = skutočná, ďalší pohyb presný |
| `stop_while_held` (stop počas hold) | `idle` za 0,25 s, žiadny pohyb, úloha `cancelled`, ďalší pohyb presný |

## Testy

- `test/klippy/cnc_feed_hold.test`: `CNC_STOP` bez programu a po hold.
- `scripts/cnc_live_test.py cycle_stop stop_while_held` (živá simulácia).
