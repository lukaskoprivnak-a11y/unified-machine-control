<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K5: Jog (krokový a plynulý s keep-alive)

Stav: **hotové v simulácii**. Tlačidlá v rozhraní prídu v K11.

## Krokový jog

- `CNC_JOG X=10`, `CNC_JOG Z=-0.1 F=600` (F v mm/min, predvolene
  `jog_speed` 20 mm/s z `[machine]`). Viac osí naraz je povolené.
- Cieľ mimo limitov stroja sa **odmietne celý** (nič sa nepohne).
- Povolený iba po homingu danej osi, keď nebeží program a nie je hold
  ani stop. Ďalší krok sa môže pridať, aj keď predchádzajúci ešte
  dobieha (rýchle klikanie 0,1 / 1 / 10 mm).
- API: `cnc/jog_step` (`axis`, `distance`, `speed` v mm/s).

Vstavané tlačidlá posuvu v Mainsaile posielajú `G91 / G1 X10 / G90`. Aj
tieto pohyby v CNC režime idú cez `cnc_motion`, ktorý celý pohyb
**pred** prvým úsekom skontroluje voči limitom. Bez tejto kontroly by sa
pohyb rozdelený na úseky rozbehol a zlyhal až na hranici.

## Plynulý jog s keep-alive

- `CNC_JOG_START AXIS=X DIR=1 [F=...]` spustí pohyb smerom k limitu osi.
- Klient musí posielať `CNC_JOG_KEEPALIVE` (alebo znova rovnaký
  `CNC_JOG_START`) častejšie ako `jog_timeout` (predvolene 0,5 s).
- `CNC_JOG_STOP` zastaví (plynulé zastavenie s preplánovaním ako pri hold).
- Ak keep-alive neprídu (pustené tlačidlo, spadnutý prehliadač, výpadok
  Wi-Fi), jog sa sám zastaví. Toto je softvérová poistka pre pohodlie,
  **nenahrádza** hardvérový E-stop ani koncové spínače.
- Pri dosiahnutí limitu sa pohyb zastaví presne na limite.
- Ovládanie obchádza G-kódový mutex (zastavenie reaguje okamžite).
- API: `cnc/jog_start` (`axis`, `direction` ±1, `speed`),
  `cnc/jog_keepalive`, `cnc/jog_stop`.
- Stav v API: objekt `cnc_jog` (`active`, `axis`, `direction`,
  `last_stop_reason`), `cnc_motion.state` = `jog`.
- G-kód zadaný počas plynulého jogu počká, kým jog neskončí.

## Namerané v simulácii (VM cnc, 2026-12-11, H_c 0,3 s)

`scripts/cnc_live_test.py jog`:

| Kontrola | Výsledok |
|---|---|
| kroky 10 + 1 + 0,1 mm | presne 511,1 mm |
| `CNC_JOG Y=-600` (mimo limitov) | odmietnuté, bez pohybu |
| `G91 G1 Y-600` (ako tlačidlo Mainsailu) | odmietnuté celé, bez pohybu |
| plynulý jog 30 mm/s, potom `CNC_JOG_STOP` | `idle` za 0,5 s |
| plynulý jog bez keep-alive | sám zastavil za 1,0 s (timeout 0,5 s + spomalenie), dráha 16,9 mm |
| plynulý jog Z+ až po limit | zastavil presne na 280,000 mm |

## Testy

- `test/klippy/cnc_jog.test`, `test/klippy/cnc_jog_limit.test` (dávkový
  režim, jog mimo limitov musí zlyhať).
- `scripts/cnc_live_test.py jog` (živá simulácia).
