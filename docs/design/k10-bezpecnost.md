<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K10: E-stop a koncové spínače na MCU, tlačidlá, stav ALARM

Stav: **hotové v simulácii**.

Moduly: `src/cnc_safety.c` (firmvér, voľba `WANT_CNC_SAFETY`),
`klippy/extras/cnc_safety.py` (sekcia `[cnc_safety]`).

## Zásada

**Hardvérový E-stop je vždy prvý.** Bezpečnostný obvod musí odpojiť
napájanie budičov a plazmového zdroja sám, bez softvéru. To, čo je tu, je
druhá vrstva: stroj sa dozvie, že E-stop bol stlačený, okamžite zastaví,
vypne výstupy a nedovolí pokračovať, kým sa vstup neuvoľní a stroj sa
znova nezreferuje. Softvér hardvérový E-stop nemôže obísť ani zrušiť.

## Čo robí

```
[cnc_safety]
estop_pin: gpiochip0/gpio26   # snímanie E-stopu (na stroji NC kontakt, ^!)
limit_pin: gpiochip0/gpio27   # sériová slučka koncových spínačov (NC, ^!)
sample_time: 0.001            # [s] perióda snímania na MCU
hold_pin: gpiochip0/gpio28    # tlačidlá stroja
start_pin: gpiochip0/gpio29
stop_pin: gpiochip0/gpio30
```

**E-stop a koncové spínače sa snímajú priamo na MCU** (časovač každú 1 ms,
aktívny dvakrát za sebou). MCU sa vtedy sám vypne (shutdown) bez čakania na
hostiteľa:

- krokové motory sa okamžite zastavia,
- všetky výstupy idú na `shutdown_value` – relé horáka sa vypne,
- hostiteľ prejde do stavu shutdown s dôvodom „E-stop input active“
  alebo „Hard limit switch triggered“.

**Kým je vstup aktívny, FIRMWARE_RESTART nepomôže:** MCU sa po konfigurácii
hneď znova vypne. Po uvoľnení a reštarte stroj nemá referenciu a pohyb je
odmietnutý, kým sa nespraví G28.

**Stav pre UI** `cnc_safety.state`:

| Stav | Význam |
|---|---|
| `estop` | MCU vypnutý E-stopom |
| `alarm` | iný shutdown (koncový spínač, M112, chyba) |
| `needs_homing` | po štarte alebo reštarte, stroj treba zreferovať |
| `ready` | pripravený |

`cnc_safety.reason` obsahuje dôvod (pri MCU shutdowne priamo text z MCU).

**Tlačidlá hold / štart / stop** (hostiteľ, nie bezpečnostná funkcia):
hold = feed hold, štart = pokračovanie po holde, stop = cycle stop.
Obnova po holde opäť zapáli horák (K8).

## Rozhodnutia

- **Koncové spínače ako sériová slučka na samostatnom vstupe**, nie na
  pinoch referovania. Spínače na referovanie sú pri referovaní zopnuté
  zámerne a v simulácii sú zopnuté stále. Pri plazmových stoloch je bežné,
  že koncové spínače sú v sérii a často aj priamo v obvode E-stopu.
- Nová funkcia firmvéru je voliteľná (`WANT_CNC_SAFETY`), predvolene
  zapnutá okrem AVR (malé čipy, kód tlačiarní sa nemení). Bez nej
  `[cnc_safety]` skončí chybou konfigurácie.
- Snímanie na MCU namiesto Klipperovho modulu `buttons` (ten len hlási
  zmenu hostiteľovi a reakcia by závisela od hostiteľa a USB).
- Overené aj preloženie firmvéru pre STM32H723 (Manta M8P) – bez nahrávania.

## Simulácia

Vstupy sa menia cez `SIM_INPUT` (K8). Simulovaný MCU si po reštarte stav
liniek nepamätá, preto `sim_io` po každom reštarte pošle naposledy
nastavené úrovne znova – E-stop „ostane stlačený“ ako skutočný spínač.
`SIM_INPUT` funguje aj v stave shutdown (`gpio_sim_set` má príznak
`HF_IN_SHUTDOWN`), aby sa dal simulovaný E-stop uvoľniť.

## Testy

- `test/klippy/cnc_safety_printer.test` (SHOULD_FAIL) – `[cnc_safety]`
  v tlačovom režime. Konfigurácia `[cnc_safety]` sa načíta vo všetkých
  testoch plazmového stola.
- `scripts/cnc_live_test.py safety` – na simulácii: tlačidlá hold, štart
  (horák sa znova zapáli) a stop počas rezu; E-stop počas rezu → shutdown
  do 0,25 s (vrátane odozvy cez Moonraker), horák vypnutý, stav `estop`;
  reštart pri stlačenom E-stope odmietnutý; po uvoľnení `needs_homing` a
  pohyb odmietnutý; koncový spínač → `alarm` s dôvodom; po G28 `ready`.

## Čo chýba (hardvér)

- Meranie skutočnej odozvy E-stop vstupu → zastavenie motorov na Mante.
- Zapojenie a polarita (NC kontakty, `^!`) na reálnom stole.
- Prepojenie s hardvérovým bezpečnostným obvodom (relé, stýkač) – návrh
  zapojenia patrí k migrácii stola (K12).
