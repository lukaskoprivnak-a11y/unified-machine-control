<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K9: Sondovanie G38.2–G38.5

Stav: **hotové v simulácii**.

Modul: `klippy/extras/cnc_probe.py` (sekcia `[cnc_probe]`).

## Čo robí

```
[cnc_probe]
pin: gpiochip0/gpio24     # plávajúca hlava, dotyková doska
max_speed: 1200           # [mm/min] najvyšší povolený F pri sondovaní
```

| Príkaz | Pohyb | Zastaví pri | Bez zmeny kontaktu |
|---|---|---|---|
| `G38.2 X/Y/Z F` | k cieľu | dotyku | chyba |
| `G38.3 X/Y/Z F` | k cieľu | dotyku | bez chyby |
| `G38.4 X/Y/Z F` | od materiálu | uvoľnení kontaktu | chyba |
| `G38.5 X/Y/Z F` | od materiálu | uvoľnení kontaktu | bez chyby |

- Cieľ je v pracovných súradniciach, platí G90/G91.
- Vyžaduje zreferovaný stroj, cieľ musí byť v limitoch (rovnaká kontrola
  ako pri každom CNC pohybe), F nad `max_speed` je odmietnutý.
- G38.2/G38.3 so sondou už v kontakte je chyba (a G38.4/G38.5 bez
  kontaktu tiež).
- Výsledok: hlásenie v konzole s polohou v strojových aj pracovných
  súradniciach a stav `cnc_probe.last_result` (`success`, `position`,
  `work_position`) pre makrá a UI. `QUERY_CNC_PROBE` vypíše stav vstupu.

**TOUCH_OFF** (makro v ukážkovom konfigu plazmy) teraz používa G38.2:
sonduje dole najviac po strojovú Z0, v mieste dotyku nastaví G92 Z na
`z_offset` (zdvih plávajúcej hlavy) a prejde na výšku prepálenia.

## Overenie vstupu (v0.4.1)

Pred prvým sondovaním treba vstup raz overiť rukou, stroj pri tom stojí:
rozopnutý → stlačený → rozopnutý (Studio: Sondovanie → Overiť vstup, alebo
trikrát `QUERY_CNC_PROBE VERIFY=1`). Odpojený alebo obrátený snímač by
inak nechal hlavu naraziť do plechu. Bez overenia sa nespustí G38.x,
dotyk, mapa plechu ani cyklus prepálenia s dotykom.

- Výsledok je v `cnc_probe_input.json` vedľa konfigurácie, spolu s pinom.
  Po zmene pinu sa overuje znova.
- Počas behu programu sa vstup neoveruje.
- Chyby sú „slovensky || anglicky“ (`cnc_text.py`), pôvodný text je
  v Konzole.
- Nie je to bezpečnostná funkcia, overí iba stav pri poslednej kontrole.

## Rozhodnutia

- **Zastavenie robí MCU**, rovnaký mechanizmus ako homing (`HomingMove`,
  trsync): vstup sondy zastaví všetky krokové motory X/Y/Z priamo na MCU,
  takže poloha dotyku nezávisí od odozvy hostiteľa.
- Sonda je vlastná sekcia namiesto Klipperovho `[probe]`: `[probe]` pozná
  len Z a pridáva iba Z motory. CNC potrebuje sondovať aj v X/Y (hľadanie
  hrany plechu). Obe sekcie na tom istom pine by sa bili, preto ukážkový
  konfig plazmy `[probe]` už nemá.
- Osi, ktoré sa pri sondovaní nehýbali, si nechajú presnú súradnicu.
  Poloha z krokov by bola zaokrúhlená na celý krok (pri X/Y 0,059 mm).

## Obmedzenie

Feed hold a cycle stop počas sondovacieho pohybu sa uplatnia až po jeho
konci (pohyb je krátky a pomalý, obmedzený `max_speed`). Sondovací pohyb
ide mimo prerušiteľnej CNC fronty. Ak by to vadilo, doplní sa zrušenie
sondovania cez trsync.

## Testy

- `test/klippy/cnc_probe.test` – G38.3 v Z a X, G91, QUERY_CNC_PROBE,
  TOUCH_OFF (v dávkovom režime bez skutočného kontaktu).
- `test/klippy/cnc_probe_limit.test` (SHOULD_FAIL) – sondovanie mimo
  limitov.
- `scripts/cnc_live_test.py probe` – na simulácii, kontakt cez
  `SIM_INPUT PIN=gpiochip0/gpio24 VALUE=1`: G38.2 zastaví presne v bode
  dotyku a X/Y ostanú presné, G38.2 v kontakte odmietnutý, G38.4 sa
  zastaví po uvoľnení, G38.3 bez kontaktu bez chyby, G38.2 bez kontaktu
  chyba, sondovanie v X, odmietnutie mimo limitov a pri vysokom F,
  TOUCH_OFF nastaví pracovnú Z na výšku prepálenia 3,8 mm.

## Čo chýba (hardvér)

- Presnosť a opakovateľnosť na skutočnej plávajúcej hlave (Manta M8P).
- Ladenie `z_offset` (zdvih hlavy) na stroji.
