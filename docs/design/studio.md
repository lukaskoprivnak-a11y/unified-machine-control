<!--
Copyright (C) 2026  Lukáš Koprivňák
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

## Časť 2 – náhľad G-kódu

- `js/gcode.js` načíta program (G0–G3 vrátane I/J aj R, G90/G91,
  G20/G21, komentáre, modálne pohyby) a rozloží ho na úsečky XY s
  bajtovou pozíciou riadku. Oblúky sa delia na úsečky max. 1 mm.
- **Diel** = jedno zapnutie nástroja (M3 … M5). Pri plazme je to jeden
  obrys (otvor alebo obvod) – presne to, čo operátor vidí prepaľovať.
  Alternatíva (diely podľa komentárov z CAM) závisí od postprocesora,
  dá sa pridať neskôr.
- **Aktuálna poloha v programe:** `virtual_sdcard.file_position` je pozícia
  čítania (o pár riadkov vpredu), preto sa od nej hľadá späť úsečka
  najbližšie k skutočnej polohe horáka. Z nej sa určí hotová časť
  (modrá), aktuálny diel (oranžový s rámikom), aktuálny riadok G-kódu
  a zostávajúci čas.
- **Čas:** odhad z dĺžok a posuvov (rýchloposuv = `max_velocity`),
  zostávajúci čas sa delí korekciou posuvu. Uplynulý čas je
  `total_duration` (pri 3D tlači `print_duration`).
- **Prstenec oblúka:** v strede napätie oblúka, keď ho stroj hlási
  (`arc_voltage` v stave nástroja – príde s THC), inak percento programu;
  výplň prstenca je priebeh programu.
- Vykresľovanie: celá dráha sa kreslí raz do skrytej vrstvy, hotové rezy
  sa pridávajú postupne do druhej vrstvy; každý snímok kreslí iba
  aktuálny diel a horák. Zvládne aj programy s desaťtisícmi úsečiek.
- Ovládanie: Zhora (celý program), Sledovať horák (priblíženie okolo
  horáka), celá obrazovka (skryje bočné stĺpce), koliesko myši = zoom,
  ťahanie = posun, dvojklik = späť.

## Časť 3 – Súbory, Sondovanie, Konzola

- **Súbory:** zoznam programov (najnovšie hore, hľadanie), nahratie
  (.nc, .ngc, .tap, .gcode), kontrola `CNC_CHECK` s výsledkom (dĺžka
  rezu, prepálenia, odhad času, chyby), Načítať do prevádzky (aj
  dvojklikom) a zmazanie s potvrdením. Počas behu programu sa nedá
  zmazať ani prepnúť program.
- **Sondovanie:** cykly Dotyk materiálu (makro `TOUCH_OFF`, ak je v
  konfigu), Z doštičkou a hrany X−, X+, Y−, Y+. Cyklus je
  `G38.2` na absolútny cieľ v pracovných súradniciach (nie G91, aby
  neúspešné meranie nenechalo stroj v relatívnom režime), potom
  `G10 L20` (nula na povrchu pod doštičkou alebo na hrane s polomerom
  hrotu) a odskok `G0`. Parametre (hrúbka doštičky, priemer hrotu,
  max. dráha, posuv, odskok) sa zadávajú klávesnicou a ukladajú v
  prehliadači.
- V simulácii (`[sim_io]`) je prepínač „Simulovať dotyk po 1 s“ – zopne
  virtuálnu sondu 1 s po štarte cyklu a po ňom ju uvoľní.
- **Konzola** (z časti 1): odoslané príkazy, odpovede a chyby.
- Klávesnica je spoločná pre polohy osí aj parametre.

## Časť 4 – Materiály a nastavenia stroja

- **Spoločné dáta stroja** (`js/store.js`) sú v databáze API servera
  (namespace `unimo_studio`), takže materiály a prístup vidia všetky
  panely pripojené k stroju. Zobrazenie (jazyk, vzhľad…) ostáva v
  prehliadači.
- **Materiály:** knižnica (názov, hrúbka, posuv, prúd, výška a
  oneskorenie prepálenia, výška rezu, napätie oblúka, šírka rezu).
  Predvolené 3 položky sú iba príklad. „Použiť pre pálenie“ pošle nový
  príkaz `SET_CNC_TOOL TOOL=torch PIERCE_DELAY= PIERCE_HEIGHT= CUT_HEIGHT=
  MATERIAL="…"` (v `cnc_tool.py`, odmietne sa pri zapnutom horáku).
  Názov materiálu je v stave nástroja, takže ho hlavička ukazuje na
  každom paneli. Posuv a prúd sú pre CAM a obsluhu (posuv určuje
  program, prúd zdroj bez CNC rozhrania). Napätie oblúka využije THC.
- **CNC_STOP bez pohybu** teraz tiež vypne nástroj (predtým po ručnom M3
  bez pohybu ostal horák zapnutý, STOP hlásil iba „Nothing to stop“).
- **Nastavenie → Stroj:** typ, kinematika, pracovný priestor, max.
  rýchlosť a zrýchlenie, zreferované osi (iba na čítanie, mení sa v
  `printer.cfg`). **Plazma:** aktuálne hodnoty horáka a počítadlá.
  **Sieť:** názov a IP adresy počítača stroja. **Materiály:** odkaz na
  záložku.
- **Prístup:** role Operátor / Správca kontroluje server (komponent
  `studio_access` v Unimo Link), nie iba rozhranie – operátor nezmení
  nastavenia ani priamym volaním API. Prihlásenie PIN-om cez čip roly v
  hlavičke, automatické odhlásenie Správcu po nečinnosti, správa
  používateľov a záznam zmien v Nastavenie → Prístup. E-STOP je vždy
  dostupný bez prihlásenia. Bez komponentu na serveri má každý panel plný
  prístup a Prístup na to upozorní. Podrobne v `sprievodca-a-role.md`.
- **Zámok počas pálenia** (predvolene zapnutý): počas behu programu sú
  iba ŠTART/POZASTAVIŤ/STOP, korekcie a náhľad; záložky, ručný posun,
  nulovanie a rýchle tlačidlá sú zablokované.

## Časť 5 – Aktualizácie a zálohy

- **Aktualizácie** ukazujú súčasti z `update_manager` API servera
  (verzia, dostupná verzia, lokálne zmeny). „Aktualizovať“ a „Vrátiť na
  …“ (rollback) sú zablokované počas behu programu (API server to
  navyše sám odmietne) a pri lokálnych zmenách; pred každou akciou sa
  automaticky vytvorí záloha (`unimo-<čas>-pred-<súčasť>`).
- **Firmvér dosky** sa iba zobrazí (verzia MCU vs. jadro). Rozhranie
  firmvér nikdy nenahráva – iba ručne pri stroji po výslovnom potvrdení
  (pravidlo projektu).
- **Zálohy:** zip konfigu stroja (`config/unimo_backups/*.zip`, okrem
  samotného priečinka záloh) + záloha databázy API servera (materiály,
  prístup, história) s rovnakým názvom. Stiahnuť, obnoviť databázu (API
  server sa reštartuje), zmazať. Obnova konfigu je zatiaľ ručná (rozbaliť
  stiahnutý zip) – API server nevie zip rozbaliť.
- **Vydania na GitHube:** `scripts/package-studio.sh v0.1.0` vytvorí
  `out/unimo-studio.zip` (studio/app + branding + COPYING +
  `release_info.json`). Ten sa ručne priloží k vydaniu repozitára.
  Na stroji potom v `moonraker.conf`:

  ```
  [update_manager unimo-studio]
  type: web
  channel: stable
  repo: lukaskoprivnak-a11y/unified-machine-control
  path: ~/unimo-studio
  ```

  (priečinok `~/unimo-studio` mimo git repozitára, nginx `/studio/` naň
  ukazuje). Jadro (`klippy/`) sa aktualizuje ako `type: git_repo` s
  `channel: stable` (značky vydaní) a `managed_services: klipper`.
  Na testovacom stroji `cnc` to zatiaľ nie je nastavené: vývojová kópia
  repozitára sa nesmie aktualizovať sama a vydanie ešte neexistuje –
  vytvorenie prvého vydania nechávam na LuKa.

## Časť 6 – panely podľa typu stroja

Rozloženie je spoločné, mení sa obsah podľa `[machine] type` a podľa
toho, či beží CNC režim (`cnc_motion`):

- **Plazma:** horák, Arc OK, napätie oblúka (keď ho stroj hlási), THC,
  fáza, prepálenia; materiál a súradnice v hlavičke; Dotyk materiálu.
- **Fréza:** rovnaké CNC ovládanie; tlačidlo Sonda Z (makro TOUCH_OFF,
  inak otvorí záložku Sondovanie).
- **3D tlač:** teploty trysky a podložky (ťuknutím sa zadá cieľová
  teplota, kontrola `max_temp`), ventilátor, stav filamentu, Vysunúť /
  Zasunúť 10 mm (iba pri zahriatej tryske), Vypnúť ohrev; Kalibrácia
  podložky (`BED_MESH_CALIBRATE`, ak je bed_mesh, inak G28). Bez CNC
  režimu sa skryjú pracovné nuly, plynulý posun a rýchloposuv; posun
  krokom ide cez G91 so zachovaním stavu, cyklus cez PAUSE / RESUME /
  CANCEL_PRINT.
- **Rameno:** kĺby J1–J6 (zo stavu `arm`, keď vznikne), tlačidlá Body a
  Programy zatiaľ neaktívne – rameno je míľnik 5.

Pozn.: simulovaný stroj je plazma, panely tlačiarne a ramena test
overuje vložením stavu do prehliadača (iba rozloženie a texty).

## Časť 7 – spätná väzba z testu (body 1–11)

- **Žiadne tiché zastavenie.** Príčina hlásenia „zastaví sa a nič
  nehlási“: pracovná nula Z bola nastavená hore na stroji, takže výška
  prepálenia pri M3 (Z0 + pierce_height) ležala mimo pojazdu a jadro
  pohyb odmietlo – chyba išla iba do konzoly. Opravy:
  - `CNC_CHECK` (a teda aj štart programu) kontroluje pri každom M3
    výšku prepálenia aj rezu voči limitom Z a program so zlou nulou
    nespustí (test `cnc_program_pierce.test`).
  - V náhľade je banner so stavom: „Čakám na Arc OK…“ (s timeoutom z
    konfigu), „Prepaľujem“, „Pozastavené“, a pri chybe titulok, text
    chyby z jadra (pri kontrole prvá chyba programu) a riadok „Čo s
    tým“ s radou (Arc OK, limity / nula, referencia).
  - Simulovaný zdroj už Arc OK posielal automaticky; v Nastavenie →
    Plazma pribudlo v simulácii prepínanie „Simulovať zlyhanie Arc OK“ a
    tlačidlo „Simulovať stratu oblúka“ (SIM_ARC FAIL / LOSS).
- **Cyklus overený testom:** štart → pauza (banner, stroj stojí) →
  pokračovať (stroj sa hýbe) → stop; bez Arc OK najprv „Čakám…“, potom
  chyba s radou; štart so Z0 hore je odmietnutý s vysvetlením.
- **Klávesnica pri osi:** dva režimy – „Presunúť na“ (predvolený;
  G0 v pracovných súradniciach, kontrola limitov stroja, potvrdenie) a
  „Nastaviť polohu“ (G10 L20, s vysvetlením, že posúva nulu).
- **Náhľad:** zoom kolieskom aj prstami, tlačidlá + / − / prispôsobiť,
  dvojklik = prispôsobiť; pohľad Zhora a 3D (ortografický, otáčanie
  ťahaním, posun pravým tlačidlom alebo Shift), v 3D výška horáka Z a
  prejazdy vo výške.
- **E-STOP** je najväčší prvok hlavičky (žltý okraj). Softvérové
  tlačidlo je iba doplnok – bezpečnosť zostáva hardvérová.
- **Mobil (šírka ≤ 700 px):** jedna stránka – stav, poloha, náhľad,
  ŠTART / POZASTAVIŤ / STOP (zostávajú prilepené dole), ručný posun;
  E-STOP v hlavičke; ostatné záložky v menu (tlačidlo ☰). Korekcia
  posuvu a dlaždice horáka sú na mobile skryté.
- **Sondovanie podľa typu stroja:** plazma / laser – Dotyk materiálu
  (a pripravené „Dorovnanie plechu“), fréza – doštička a hrany X± Y±;
  každý cyklus má krátky popis. Pohyb sondy je relatívny (G91), takže
  je správny aj keď predchádzajúci pohyb ešte nedobehol.
- **Editor konfigurácie** (Nastavenie → Konfigurácia, aj tlačidlo v
  sekcii Stroj), iba rola Správca:
  - zvýraznenie syntaxe (sekcie, nastavenia, hodnoty, komentáre,
    odsadený G-kód), čísla riadkov;
  - kontrola chýb pri písaní (neuzavretá sekcia, riadok bez „názov:
    hodnota“, nastavenie mimo sekcie, odsadenie bez nastavenia) a
    upozornenia (duplicitná sekcia / nastavenie, chýbajúci [include]);
    s chybami sa uložiť nedá;
  - pred každým uložením záloha do `config/unimo_cfg_backups/`;
  - „Uložiť a reštartovať“ (RESTART jadra, nie počas behu programu);
    ak jadro konfiguráciu odmietne, zobrazí sa jeho hlásenie a tlačidlo
    „Obnoviť zálohu a reštartovať“;
  - editor je pod hlavičkou, E-STOP zostáva viditeľný.
  Alternatíva (editor v Mainsaile / cez SSH) zostáva možná; vlastný
  editor je tu kvôli jednému rozhraniu a kontrole pred uložením.

## Časť 8 – Mapa plechu (bod 12)

Panel v záložke Sondovanie (plazma / laser, keď je v konfigu
`[cnc_sheet_map]`): počet bodov, plocha podľa programu + rezerva alebo
ručne, limit varovania, Zmerať mapu (s potvrdením a priebehom), farebná
mapa a prehnutie, Zapnúť / Vypnúť kompenzáciu, Nový plech, uložené mapy.
V hlavičke „MAPA PLECHU ✕“, kým je kompenzácia zapnutá (klik = vypnúť).
Podrobnosti a rozhodnutia: [mapa-plechu.md](mapa-plechu.md).

## Časť 9 – záložka Tlač (3D tlačiareň)

Záložka **Tlač** sa zobrazí iba pri `[machine] type: printer`; tlačiareň
naopak nevidí záložky Materiály (plazma) a Sondovanie (CNC G38). Panel
čerpá všetko zo stavových objektov jadra, nič nemá napevno (počet trysiek,
ventilátorov a snímačov podľa konfigu):

- **Teploty:** graf posledných 10 minút (história zo
  `server.temperature_store` + vlastné vzorky každú sekundu), plná čiara =
  teplota, prerušovaná = cieľ, nitkový kríž s bublinou po prejdení myšou
  alebo prstom. Pod grafom riadok na každý ohrievač a snímač (farba =
  legenda, teplota, cieľ – ťuknutím klávesnica, výkon v %), predvoľby
  PLA / PETG / ABS / ASA (aktívna tryska + podložka) a Vypnúť ohrev.
  Farby sú pevné poradie kategorickej palety (overené validátorom na
  farbosleposť pre tmavý aj svetlý režim), ohrievač si farbu drží.
- **Filament:** výber T0 / T1 (pri viacerých hlavách, makrá T0/T1), stav
  trysky (studená = nedá sa vysúvať), snímače filamentu, dĺžka 5 / 10 /
  50 / 100 mm, Vysunúť / Zasunúť, Zaviesť / Vybrať filament (ak sú makrá
  `LOAD_FILAMENT` / `UNLOAD_FILAMENT`).
- **Prietok a rýchlosť:** M221 (krok 1 %, 50–150 %), M220 (krok 5 %,
  10–300 %), pressure advance aktívnej trysky cez klávesnicu.
- **Ventilátory:** všetky `fan`, `fan_generic`, `heater_fan`,
  `controller_fan`, `temperature_fan` s otáčkami; ovládateľné majú 0 / 50
  / 100 %, ostatné „automaticky".
- **Mapa podložky:** farebná mapa `probed_matrix` (modrá = nižšie ako
  priemer, sivá = priemer, červená = vyššie, hodnoty v bunkách), profil a
  rozptyl, Zmerať mapu, Vyrovnať Z (ak je `[z_tilt]`), Načítať uložený
  profil, Vypnúť mapu.
- **Timelapse:** ak je na serveri doplnok moonraker-timelapse: zapnutie,
  režim po vrstvách / hyperlapse, video po tlači, Vytvoriť video teraz a
  posledných 5 videí. Bez doplnku iba vysvetlenie (simulácia ho nemá).

Na prevádzkovej obrazovke má tlačiareň s dvomi hlavami dlaždice Tryska
T0, Tryska T1 a Podložka.

Simulácia tlačiarne beží vedľa plazmy ako druhý stroj:
`scripts/sim-printer-stack.sh start` → `http://<VM>:8081/studio/`
(pozri [3d-tlac.md](3d-tlac.md)).

## Časť 10 – fréza (vreteno, nástroje)

Panel „Vreteno a chladenie“ v Prevádzke, banner výmeny nástroja a
záložka Nástroje – podrobnosti v `frezovanie.md`. Simulovaná fréza:
`scripts/sim-machine-stack.sh mill start` → `http://<VM>:8082/studio/`,
test `scripts/studio_mill_test.js`.

## Časť 11 – FluidNC backend

Studio ovláda aj dosku FluidNC (Doberman) cez most `link/fluidnc` –
návrh v `fluidnc-backend.md`, inštalácia na Raspberry Pi 4 v
`fluidnc-rpi4-instalacia.md`. Studio sa nemení podľa backendu, iba
podľa `machine.backend` a `machine.features`:

- hlavička ukazuje „FluidNC <verzia>“,
- funkcie iba pre Unimo jadro (Arc OK, THC, fázy horáka, Použiť
  materiál, mapa plechu) sú skryté alebo označené „iba Unimo jadro“,
- Nastavenie → Stroj: stav spojenia a tabuľka funkcií FluidNC / Unimo
  jadro,
- Nastavenie → Konfigurácia: editor `config.yaml` (iba Správca),
  kontrola YAML (tabulátory, odsadenie, sekcia `axes:`), potvrdenie a
  záloha predchádzajúceho súboru pred každým uložením,
- priebeh programu v náhľade: FluidNC hlási iba percentá (`SD:`), most
  z nich odhadne pozíciu v súbore, náhľad a počet prepálení idú podľa
  nej.

Simulácia: `scripts/sim-machine-stack.sh fluidnc start` →
`http://<VM>:8083/studio/`, test `scripts/studio_fluidnc_test.js`.

Skutočná doska vedľa simulácie (samostatný profil, vlastné údaje
v `~/unimo-board`, simulácie bežia ďalej):
`FLUIDNC_HOST=<IP dosky> scripts/sim-machine-stack.sh board start` →
`http://<VM>:8084/studio/`. Most sám od seba dosku iba číta (stav `?`,
`$I`, `$#`, `$G`, konfig, zoznam súborov); pohyb, horák a zmeny
nastavení idú iba z akcie používateľa. Prvý Správca v novom profile
si nastaví vlastný PIN (dovtedy je profil v režime nastavenia).
Výpis karty `$SD/List` je rekurzívny – karta používaná v počítači
(priečinky `.Spotlight-V100`, `System Volume Information`) sa vypisuje
desiatky sekúnd, preto má most na výpis čakanie 180 s.

**Aktualizácie Studia z vydaní na GitHube** (profil `board`): každé
vydanie má ako *prvú* prílohu `unimo-studio.zip`
(`scripts/build-studio-release.sh <tag>` – `studio/app` + `branding/`
+ `release_info.json`). Rozbalené v `~/unimo-studio` (mimo git
repozitára) ho profil obsluhuje namiesto Studia z pracovnej kópie
a API server ho spravuje ako `[update_manager unimo-studio]`
`type: web`, `channel: beta` (berie aj pre-release). „Aktualizovať“
stiahne zip najnovšieho vydania, „Vrátiť späť“ stiahne *prvú* prílohu
predchádzajúceho vydania (preto poradie príloh – GitHub ich radí podľa
mena, licencia je preto `unimo-studio_LICENSE-GPLv3.txt`; zip má
`COPYING` aj vo vnútri). Prvá inštalácia:
`unzip -o unimo-studio.zip -d ~/unimo-studio` a reštart profilu.
Most hlási API serveru ako „cestu Klippera“ svoj priečinok (nie
repozitár), aby sa neponúkala git aktualizácia neexistujúceho jadra.

## Testovanie

`node scripts/studio_test.js [url] [priečinok-na-snímky]` (Playwright,
nie v CI, iba simulácia) – overí rozloženie na 1280×1024 a 1920×1080,
dotykové ciele ≥ 44 px, preklady, klávesnicu s G10 L20, nulovanie,
krokový posun, korekciu posuvu, angličtinu, svetlý režim, obrazovku
O programe a kompaktnú veľkosť. Nahrá ukážkový program (12 dielov),
spustí ho, overí diel, riadok, percento a zostávajúci čas, pozastaví,
pokračuje a zastaví. Ďalej súbory (nahrať, skontrolovať, zmazať),
sondovanie so simulovaným dotykom, materiály (Použiť → stav horáka),
PIN a roly, zámok počas pálenia, aktualizácie (iba stav, nič sa
neaktualizuje) a vytvorenie a zmazanie zálohy. Na konci vráti stroj do
východiskového stavu (G54 bez posunutí, hodnoty horáka z konfigu).
Od časti 7 navyše: banner pauzy a státie stroja, pokračovanie, Arc OK
timeout s radou, odmietnutý štart so zlou nulou, režimy klávesnice,
sondovanie podľa typu stroja, mobil (iPhone 13: všetko sa zmestí, ciele
≥ 44 px, menu, E-STOP najväčší) a editor konfigurácie (chyba blokuje
uloženie, záloha, uložiť a reštartovať, odmietnutá konfigurácia a
obnova; na konci vráti pôvodný printer.cfg a zmaže svoje zálohy).

`node scripts/studio_print_test.js [url] [priečinok-na-snímky]` (od časti
9, simulovaná tlačiareň na porte 8081): záložky podľa typu stroja,
rozloženie 1280×1024 a 1920×1080, ciele ≥ 44 px, SK/EN texty, cieľová
teplota cez klávesnicu, predvoľba PLA, ohrev a história v grafe, bublina
grafu, vysunutie 5 mm po zahriatí, ventilátor 50 %, M221/M220, pressure
advance, výmena T1/T0 a meranie mapy podložky zo simulovaného povrchu.

`node scripts/studio_fluidnc_test.js [url] [priečinok-na-snímky] [PIN]`
(časť 11, FluidNC emulátor + most na porte 8083): hlavička FluidNC,
referencovanie z pruhu alarmu, krokový posun, nulovanie, korekcia
posuvu a rýchloposuvu, dlaždica „iba Unimo jadro“, dotyk materiálu
G38.2, kontrola programu, nahratie do pamäte dosky a beh (priebeh v
náhľade, pozastavenie, pokračovanie, dokončenie, prepálenia), konzola
`$I`, tabuľka funkcií, editor config.yaml so zálohou a odmietnutím
tabulátora, angličtina, softvérový E-STOP a nové referencovanie.
