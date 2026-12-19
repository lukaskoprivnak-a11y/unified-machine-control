<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K11: Webové rozhranie – CNC panel (prvá verzia)

Stav: **prototyp hotový v simulácii**. Adresa: `http://cnc/cnc/`.

Súbory: `studio/cnc-panel/` (index.html, app.js, style.css),
`branding/` (názov a logo na jednom mieste), `scripts/install-cnc-panel.sh`
(nginx), `scripts/cnc_panel_test.js` (test v prehliadači).

## Rozhodnutie

Prvá verzia je **samostatná stránka** vedľa Mainsailu, nie fork Mainsailu.
Mainsail zostáva na súbory, konfiguráciu a tlač. CNC panel je rýchlo
použiteľný a overuje API, ktoré bude neskôr používať aj Unimo Studio (fork
Mainsailu alebo nové UI) a mobilná aplikácia. Ak LuKo rozhodne inak,
logika (`app.js`) sa dá preniesť do komponentov Vue.

Alternatíva: hneď forknúť Mainsail. Bližšie k cieľu, ale veľký build
(Vue, npm) a dlhšie do prvého výsledku. Zatiaľ odložené.

## Čo panel vie

Komunikuje s Moonrakerom cez websocket (JSON-RPC), odoberá stav objektov
a posiela G-kód. Bez vlastného servera, bez závislostí.

- **Poloha:** pracovné súradnice (veľké) a strojové, aktívny G54–G59,
  prepínanie G54–G59, tlačidlá „X=0 / Y=0 / Z=0“ (`G10 L20 P0`).
  Rýchlosť z `motion_report`.
- **Riadenie:** HOLD, RESUME, STOP (realtime príkazy, nečakajú na
  bežiaci riadok), posuvníky override posuvu (10–200 %) a rýchloposuvu.
- **Jog:** krok 0,1 / 1 / 10 mm alebo plynulo. Plynulý jog posiela
  keep-alive každých 100 ms; pri pustení tlačidla, strate fokusu okna,
  skrytí karty alebo výpadku spojenia jog zastaví (a stroj aj sám po
  `jog_timeout`).
- **Horák:** relé, arc OK, fáza, počet prepálení a strát oblúka, posledná
  chyba.
- **Program:** zoznam súborov, kontrola (`CNC_CHECK`) s výsledkom a
  chybami, štart, stav a priebeh úlohy.
- **Stav stroja a ALARM:** pruh pri E-stope (dôvod + FIRMWARE_RESTART) a
  pri nezreferovanom stroji (tlačidlo G28). Počas shutdownu panel
  neukazuje zastarané hodnoty a jog je zablokovaný.
- **Simulácia** (len keď je `[sim_io]`): E-stop, koncový spínač, sonda
  (drží sa), strata oblúka, oblúk nezapáli.
- **Konzola:** odpovede a vlastný G-kód.
- **O aplikácii / Licencie:** povinná obrazovka (Klipper, Moonraker,
  Mainsail a ich autori, GPL v3, bez záruky, odkaz na zdrojový kód).

Texty v paneli sú po slovensky, názov produktu sa načíta z
`branding/branding.json` (pravidlo z CLAUDE.md: názov na jednom mieste).

## Inštalácia (testovací stroj)

```
scripts/install-cnc-panel.sh
```

Pridá do nginx stránky Mainsailu `location /cnc/` priamo na priečinok
v repozitári (záloha `mainsail.bak-cnc-panel`), skontroluje konfiguráciu
a reloadne nginx.

## Testy

`node scripts/cnc_panel_test.js http://localhost/cnc/` (Playwright +
Chromium, iba simulácia): plynulý jog počas držania tlačidla a zastavenie
po pustení, kontrola a štart programu z panelu, HOLD vypne horák, RESUME
ho znova zapáli, simulovaný E-stop zobrazí E-STOP a vypnutý horák,
FIRMWARE_RESTART a G28 z pruhu ALARM, žiadne chyby JavaScriptu.

## Čo chýba

- Rozhodnutie o forku Mainsailu (Unimo Studio) a prenos panelu.
- Zobrazenie dráhy programu, náhľad, mobilné rozloženie pre dotyk.
- Prihlasovanie (Moonraker zatiaľ v LAN bez autentifikácie).
