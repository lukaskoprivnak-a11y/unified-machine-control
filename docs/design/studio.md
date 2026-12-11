<!--
Copyright (C) 2026  LuKo
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# Unimo Studio – webové rozhranie

Samostatné rozhranie v `studio/app/` (čisté HTML/CSS/JS moduly, bez
build kroku). Beží na `http://<stroj>/studio/` vedľa súčasného rozhrania,
ktoré zostáva na `/`. Nainštaluje sa skriptom `scripts/install-studio.sh`
(pridá do nginx `location /studio/` a `/studio/branding/`).

## Rozhodnutia

- **Bez frameworku a bez build kroku.** Rozhranie má jednu hlavnú obrazovku
  a pár záložiek; ES moduly v prehliadači stačia, inštalácia je kopírovanie
  súborov a aktualizácia cez update_manager nepotrebuje Node na stroji.
  Alternatíva: fork Mainsailu (Vue 2/Vuetify) – ťažký na prestavbu podľa
  návrhu „Oblúk“; nové UI vo Vue 3 – zbytočný build pre malý rozsah.
- **API zostáva Moonraker** (JSON-RPC cez websocket), rovnaké ako pre
  Mainsail. Rozhranie posiela iba príkazy, ktoré už existujú (CNC_HOLD,
  CNC_RESUME, CNC_STOP, CNC_JOG*, M220, CNC_RAPID_OVERRIDE, G10 L20,
  TOUCH_OFF, G28).
- **Názov a logo** sa čítajú z `branding/branding.json` (cez
  `/studio/branding/`).
- **Texty** sú iba v `js/i18n.js` (SK/EN). Prvky nesú `data-i18n`,
  `data-i18n-aria`, `data-i18n-ph`.
- **Nastavenia zobrazenia** (jazyk, vzhľad, veľkosť, klávesnica, jednotky,
  zhasínanie, zvuky) sa ukladajú v prehliadači (localStorage) – každý
  panel/tablet môže mať svoje. Nastavenia stroja pôjdu do konfigu.
- **Písma** Sora a IBM Plex Mono sú pribalené lokálne (stroj nemusí mať
  internet), licencia SIL OFL 1.1 v `studio/app/fonts/OFL.txt`.
- **E-STOP na obrazovke je softvérový** (`printer.emergency_stop`, s
  potvrdením). Skutočný E-stop je hardvérový okruh (K10), softvér ho
  nenahrádza.

## Časť 1 – kostra

- Vzhľad „Oblúk“ (tmavý aj svetlý), dotyková (ovládacie prvky ≥ 44 px,
  cyklové tlačidlá 80 px) a kompaktná veľkosť.
- Hlavička: logo, stav stroja, pracovné súradnice, materiál, pripojenie,
  E-STOP. Lišta alarmu (E-stop, koncový spínač, nereferovaný stroj).
- Polohy osí (pracovná + strojová). Ťuknutie na hodnotu otvorí číselnú
  klávesnicu pri poli a nastaví polohu cez `G10 L20 P0`. Funguje aj
  klávesnica počítača (číslice, čiarka, Enter, Esc).
- Domov (G28), Nula všetko, Ísť na X0 Y0 (s potvrdením), Dotyk materiálu
  (TOUCH_OFF).
- ŠTART (alebo POKRAČOVAŤ pri pozastavení) / POZASTAVIŤ / STOP.
- Ručný posun krokom 0,1 / 1 / 10 alebo plynulo (držanie tlačidla,
  keep-alive každých 100 ms), prepínač Rýchlo.
- Korekcia posuvu ±10 %, rýchloposuv 25/50/100 %.
- Panel stroja podľa `[machine] type` (plazma: horák, Arc OK, napätie,
  THC, fáza, prepálenia; tlač: teploty a ventilátor; rameno: J1–J6).
- Záložky; Konzola funguje, Nastavenie má Všeobecné a O programe a
  licencie, ostatné sú v ďalších častiach.
- Náhľad zatiaľ kreslí pracovný priestor, pracovnú nulu a polohu horáka.

## Testovanie

`node scripts/studio_test.js [url] [priečinok-na-snímky]` (Playwright,
nie v CI, iba simulácia) – overí rozloženie na 1280×1024 a 1920×1080,
dotykové ciele ≥ 44 px, preklady, klávesnicu s G10 L20, nulovanie,
krokový posun, korekciu posuvu, angličtinu, svetlý režim, obrazovku
O programe a kompaktnú veľkosť.
