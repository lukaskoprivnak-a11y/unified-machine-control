<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# Sprievodca nastavením stroja a role v Unimo Studiu

Stav: **sprievodca pre dosky FluidNC je hotový** (12. 12. 2026, pozri
„Implementácia pre FluidNC“ nižšie). Pre Unimo jadro (Manta M8P v2)
zatiaľ iba náhľad `printer.cfg` z tých istých odpovedí; zápis, firmvér a
profily strojov prídu po K12. Hotové sú aj tieto časti, v simulácii:

- komentár so všetkými typmi strojov v sekcii `[machine]` (bod 9),
- role Operátor / Správca s ochranou na strane servera (bod 11).

## Princíp

Jadro obsahuje všetky moduly (ako Klipper), ale používateľ stroj
nastavuje **klikaním, nie úpravou kódu**. Výsledkom sprievodcu je bežný
textový konfig. Ten sa dá kedykoľvek otvoriť v editore, ktorý je však
iba pre Správcu. Sprievodca je ďalší spôsob, ako konfig vytvoriť, nie
náhrada textového konfigu. Konfig zostáva jediným zdrojom pravdy.

Rozhodnutie: sprievodca **generuje konfig zo šablón**, nespravuje si
vlastnú databázu nastavení. Pri opätovnom spustení načíta existujúci
konfig a ponúkne zmenu iba vybraných častí.
- Prečo: editor, sprievodca a ručná úprava cez SSH sa nemôžu rozísť.
- Alternatíva: vlastný JSON model stroja, z ktorého sa konfig vždy
  pregeneruje. Zamietnuté, lebo ručné úpravy by sa pri každom spustení
  sprievodcu stratili.

## Implementácia pre FluidNC (v0.1.1-rc)

Nastavenie → Stroj → **Sprievodca nastavením** (iba Správca; server to
overí znova cez `studio_access`). Celá obrazovka pod hlavičkou, E-STOP
zostáva viditeľný. Kroky:

1. **Doska** – pripojená doska (verzia, adresa, konfig), hľadanie v
   sieti a na USB, ručné zadanie IP (klávesnica Studia). Komponent
   `link/components/studio_setup.py` + `link/fluidnc/discover.py`:
   v sieti iba čítanie (port 80, HTTP `[ESP800]`, `$I`,
   `$Config/Filename`), USB porty iba vypíše zo sysfs – neotvára ich,
   lebo otvorenie portu ESP32 dosku reštartuje. „Pripojiť túto dosku“
   zmení `host` v `fluidnc.cfg` a most sa reštartuje (`fluidnc/setup`).
2. **Typ stroja** – plazma / fréza / laser; tlačiareň a rameno pri
   FluidNC nie. Typ sa uloží do `fluidnc.cfg` (`machine_type`).
3. **Stroj** – názov, `must_home`, každá os: pojazd, rýchlosť,
   zrýchlenie, počet motorov (2 = vyrovnanie portálu), pohon (hrebeň:
   modul + zuby, skrutka: stúpanie, remeň: rozteč + zuby, alebo priamo
   kroky/mm), prevod, kroky motora, mikrokrok → **výpočet krokov/mm** a
   krokov/s; referencovanie (min/max/bez), soft a hard limity; každý
   motor: konektor, otočenie smeru, snímač (vstup, NPN/PNP/spínač,
   NO/NC, namontovaný). Plávajúca hlava / sonda a výstup horáka /
   vretena / lasera. Všetko predvyplnené z `config.yaml` na doske.
4. **Kontrola** – chyby a upozornenia (pin dvakrát, chýbajúci konektor,
   snímače nenamontované…), rozdiel `config.yaml` oproti doske, náhľad
   `printer.cfg` pre Unimo jadro z tých istých odpovedí.
5. **Zápis** – prepínač „Rozumiem…“, tlačidlo a potvrdenie; most pred
   zápisom uloží zálohu (`config/fluidnc_backups`). **Reštart dosky** je
   samostatné tlačidlo s potvrdením (`$Bye`); po reštarte Studio načíta
   `config.yaml` znova a porovná ho so zapísaným.
6. **Overenie** – živý stav snímačov (pole `Pn` z FluidNC); test smeru
   osí je pripravený, ale vypnutý, kým nebudú zapojené motory.

Jeden zdroj pravdy: odpovede sa neukladajú nikam inam. Pohon osi si
sprievodca zapíše ako komentár do `config.yaml`
(`# unimo-drive: rack module=1.5 teeth=20 ratio=1 steps=200
microstep=8`), pri ďalšom otvorení ho prečíta. Bez komentára pohon
odhadne z `steps_per_mm` a označí ho ako odhad. Nenamontovaný snímač:
vstup `NO_PIN` s komentárom `# TODO sensor: …` a `hard_limits: false`.
Mení sa iba to, na čo sa sprievodca pýta; rovnaké čísla zostanú
zapísané ako boli (80 vs 80.000), komentáre, poradie a neznáme kľúče
zostanú. `config.yaml` most číta cez HTTP (`/localfs/config.yaml`)
bajt po bajte – výpis cez telnet stráca prázdne riadky a CRLF.

Model je v `studio/app/js/setup-model.js` (bez DOM, testy
`node --test test/studio/setup_model_test.mjs`, v CI), rozhranie v
(nahradený v decembri 2026 novým sprievodcom `studio/app/js/setup.js`, texty `i18n-setup.js`, model `wizard-model.js`).
Starý prehliadačový test bol odstránený spolu so starým sprievodcom.

## Kroky sprievodcu (pôvodný návrh pre obe dosky)

Sprievodca je celá obrazovka v Studiu s krokmi hore (1 až 7). Každý krok
sa dá preskočiť späť. Ovládanie spĺňa pravidlá Studia: texty SK/EN,
prvky aspoň 44 px, funguje dotykom aj myšou, rozloženie pre 1280×1024 aj
1920×1080. Sprievodca smie spustiť iba Správca (v režime nastavenia, keď
ešte nie je žiadny Správca, ho smie spustiť každý; pozri Role).

### 1. Typ stroja

Veľké dlaždice: tlačiareň, fréza, plazma, laser, rameno (rameno zatiaľ
neaktívne s poznámkou „pripravuje sa“, pozri `rameno-arm6.md`). Typ
určuje, ktoré ďalšie otázky a sekcie konfigu sa objavia.

### 2. Nájdi dosku

Unimo Link dostane nový komponent `studio_setup` s endpointom
`/server/studio_setup/scan`. Ten iba číta, nič neposiela do dosiek:

| Zdroj | Čo hľadá | Ako |
|---|---|---|
| USB sériové | `/dev/serial/by-id/usb-Klipper_<mcu>_<serial>-if00` (Unimo/Klipper firmvér), `usb-katapult_*` (zavádzač Katapult) | výpis priečinka |
| USB DFU | STM32 v režime DFU (`0483:df11`), RP2040 BOOTSEL (`2e8a:0003`) | `lsusb` / sysfs |
| CAN | nepriradené uzly (Klipper aj Katapult) | `canbus_query.py can0`, Katapult `flashtool.py -q` |
| Už bežiaci firmvér | typ MCU, verzia, frekvencia | príkaz `identify` z jadra |

Z typu MCU (napr. `stm32h723xx`) vyberie kandidátov z **databázy dosiek**.
Model dosky vždy potvrdí používateľ zo zoznamu (Manta M8P v2, Manta M8P
v1.1, Octopus Pro, Octopus Max EZ, SKR 3…), lebo rovnaký čip majú rôzne
dosky.

**Databáza dosiek** (`boards/<výrobca>-<doska>.yaml` v repozitári):
- MCU, kryštál, offset zavádzača, rozhranie (USB / CAN / USART) → hodnoty
  pre Kconfig,
- sloty motorov (step/dir/enable/uart/diag), koncové spínače, výstupy
  (FAN, HE, BED), vstupy termistorov, sonda, CAN prevodník,
- podporované spôsoby nahratia firmvéru (DFU, SD karta, Katapult),
- obrázok dosky so slotmi (vlastný nákres, nie fotka výrobcu).

Zdroj pinov: konfigy `config/generic-bigtreetech-*.cfg` a podobné v tomto
repozitári sú prevzaté z Klippera (GPLv3), teda licenčne v poriadku.
Oficiálne konfigy BTT na GitHube (BIGTREETECH-*) sú tiež pod GPLv3. Pri
každej doske sa v YAML uvedie zdroj a licencia. Dosky so zdrojom bez
licencie sa do databázy nepridajú, kým ich niekto nezmeria a neprepíše
podľa schémy.

Pre Mantu M8P v2 už máme overené piny v `sample-*-manta-m8p-v2.cfg`.
Z nich vznikne prvý záznam databázy.

### 3. Nahraj firmvér

Najcitlivejší krok. Pravidlá:

1. **Nikdy automaticky.** Tlačidlo „Nahrať“ je až po zhrnutí (doska,
   MCU, spôsob, verzia) a po výslovnom potvrdení v dialógu, kde treba
   zaškrtnúť „Rozumiem, že doska sa preprogramuje“. Server operáciu
   povolí iba Správcovi.
2. **Preklad s prednastavením**: `make` do samostatného výstupného
   priečinka (`~/printer_data/firmware/<doska>/<verzia>/`) s `.config`
   zloženým z hodnôt databázy dosiek. Nemení sa `.config` v zdrojoch.
3. **Záloha a návrat späť**: každý nahratý `klipper.bin` (aj s jeho
   `.config`) sa ponechá. Návrat späť znamená nahrať predchádzajúcu
   verziu. Ak doska dovolí čítanie flash (STM32 bez ochrany čítania), pred
   prvým nahratím sa spraví aj obraz pôvodného obsahu cez DFU (`dfu-util
   -U`).
4. **Spôsoby nahratia**:
   - DFU cez USB (Manta: BOOT0 + RESET) – sprievodca ukáže obrázok,
     ktoré tlačidlá stlačiť, a počká, kým sa DFU zariadenie objaví;
   - SD karta (dosky so zavádzačom výrobcu) – `scripts/flash-sdcard.sh`
     z Klippera alebo pokyn skopírovať `firmware.bin` ručne;
   - **Katapult** (voliteľne, GPLv3): po jeho nahratí sa ďalšie
     aktualizácie robia bez tlačidiel cez USB aj CAN. Odporúčané pre
     hlavové dosky na CAN (Voron Tridex).
5. Po nahratí sa overí, že doska odpovedá novou verziou (`identify`). Ak
   nie, sprievodca ponúkne návrat späť.

Toto platí aj pre aktualizácie firmvéru mimo sprievodcu (Nastavenie →
Aktualizácie). Pravidlo z CLAUDE.md platí ďalej: pri vývoji sa do dosky
nič nenahráva bez potvrdenia LuKa v danom momente.

### 4. Otázky o stroji

Formuláre sa menia podľa typu stroja. Každé pole má jednotku, rozsah a
krátku nápovedu. Spoločné pre všetky:

- **rozmery** pracovného priestoru X/Y/Z, poloha nuly a referenčných
  spínačov,
- **pohon každej osi** a výpočet `rotation_distance`:

  | Pohon | Vstupy | `rotation_distance` |
  |---|---|---|
  | remeň | rozteč remeňa (2 mm GT2, 3 mm HTD3M…), zuby remenice | rozteč × zuby |
  | hrebeň | modul, zuby pastorka, prevod | π × modul × zuby × prevod |
  | skrutka | stúpanie (lead, nie rozteč závitu), prevod | stúpanie × prevod |
  | prevodovka / remeňový prevod | pomer | násobí sa vyššie |

  Sprievodca ukáže aj výsledné kroky na mm a maximálnu rýchlosť pri
  zvolenom microstepe, aby bolo vidieť, či to driver a MCU stíhajú.
- **drivery**: TMC cez UART/SPI na doske (prúd, microstep, StealthChop),
  alebo externé step/dir (TB6600, servo, closed loop) s minimálnou šírkou
  impulzu a časom smeru,
- **počet motorov na osi** (napr. Y1/Y2 na portáli, 3× Z na Tridente) a
  ich zarovnanie,
- **snímače**: typ (mechanický, indukčný NPN/PNP, NO/NC, optický),
  zapojenie cez optočlen, kontrola pull-upu a inverzie.

Podľa typu stroja:

| Typ | Otázky navyše |
|---|---|
| tlačiareň | extrudér (direct/Bowden, prevod, tryska), hotend a termistor, podložka (ohrev, termistor, veľkosť), sonda (Tap, BLTouch, indukčná), ventilátory, viac hláv |
| fréza | vreteno (relé / PWM / 0–10 V / VFD Modbus, otáčky, rozbeh), chladenie M7/M8, dotyková sonda nástrojov, výmena nástroja |
| plazma | horák (zdroj, ovládanie štartu), Arc OK (optočlen), THC (napätie oblúka, delič), plávajúca hlava, prepichovanie |
| laser | výkon PWM, frekvencia, zapínanie, odsávanie, bezpečnostné blokovanie krytu |

Bezpečnostné vstupy (E-STOP, krytovanie) sprievodca iba **popíše a
zobrazí ich stav**. Pripomenie, že E-STOP musí byť hardvérový a
nezávislý od softvéru (pozri `k10-bezpecnost.md`).

Otázky sú **rovnaké pre všetky dosky**. Podľa typu dosky z nich
vznikne `printer.cfg` (Unimo jadro) alebo `config.yaml` (FluidNC). Pri
FluidNC sprievodca mení existujúci `config.yaml` na doske iba v
hodnotách z odpovedí. Prevodová tabuľka a princíp „jeden zdroj
pravdy“ sú v `fluidnc-backend.md`.

### 5. Vygenerovaný konfig

- Obsahuje **iba sekcie pre zvolený typ stroja** (fréza nemá `[extruder]`,
  plazma nemá vreteno…).
- Šablóny po blokoch: `templates/common/*.cfg`, `templates/<typ>/*.cfg`,
  doplnené o piny z databázy dosiek.
- Každý blok má komentár, odkiaľ pochádza, a hlavičku „vygenerované
  sprievodcom <dátum>“. Hodnoty, ktoré sprievodca nepozná, sú
  zakomentované s TODO.
- Pred uložením sa ukáže **rozdiel oproti aktuálnemu konfigu** a starý
  konfig sa zálohuje (rovnaký mechanizmus ako editor konfigurácie).
- Uloží sa do profilu stroja (bod 7) a jadro sa reštartuje.

### 6. Overenie

Až po vygenerovaní konfigu a reštarte jadra:

- **živý stav snímačov**: zoznam koncových spínačov, sondy, Arc OK,
  E-STOP vstupu a krytovania s farebným stavom. Používateľ ich ručne
  zopne a vidí zmenu (`QUERY_ENDSTOPS` / prihlásenie na stav objektov),
- **test smeru osí**: na každú os krátky pohyb (napr. +5 mm, nízka
  rýchlosť). Pred pohybom je výrazné upozornenie a potvrdenie. Používateľ
  odpovie „pohla sa správnym smerom / opačne / vôbec“. Pri „opačne“
  sprievodca otočí `!` na `dir_pin`. Pri viacerých motoroch na osi ide
  test po jednom motore (`FORCE_MOVE` iba so súhlasom Správcu),
- voliteľne referovanie (G28) s pripravenou rukou na E-STOP.

Pri vývoji sa tento krok testuje iba v simulácii. Na reálnom stroji až
na pokyn LuKa.

### 7. Profily strojov

```
~/printer_data/config/
  machines/
    plazma-stol/      printer.cfg, macros.cfg, variables.cfg, ...
    freza-1000x600/   printer.cfg, ...
    tridex/           printer.cfg, ...
  machines.json       { "active": "plazma-stol", "profiles": [...] }
```

- Každý stroj má vlastný priečinok. Nastavenia sa nemiešajú, ani
  `SAVE_CONFIG`, ani premenné.
- Jadro sa spúšťa s cestou ku konfigu aktívneho profilu, napr.
  `~/printer_data/config/machines/<aktívny>/printer.cfg`. Cesta je v
  súbore prostredia služby (`unimo-core.env`).
- **Prepnutie profilu**: záloha aktuálneho profilu, zmena cesty, reštart
  jadra. Studio sa po reštarte samo prispôsobí novému typu stroja.
  Prepnutie je zakázané počas behu programu.
- Databáza Studia (materiály, mapa plechu…) sa delí podľa profilu
  (kľúč `profile:<meno>` v mennom priestore Studia).

Rozhodnutie: profil = cesta ku konfigu pri štarte jadra.
- Prečo: `SAVE_CONFIG` v Klipperi zapisuje do hlavného konfigu cez
  dočasný súbor a premenovanie. Symbolický odkaz `printer.cfg →
  machines/x/printer.cfg` by sa tým prepísal na obyčajný súbor.
- Alternatíva 1: symbolický odkaz. Zamietnuté pre `SAVE_CONFIG`.
- Alternatíva 2: `printer.cfg` iba s `[include machines/x/*.cfg]`.
  Zamietnuté, lebo blok `SAVE_CONFIG` by zostal v spoločnom súbore a
  profily by sa miešali.

### 8. Kontrola pri štarte

`klippy/extras/machine.py` pri načítaní konfigu skontroluje, či sekcie
sedia s `[machine] type`. Ak nie, **stroj sa nespustí** a chyba je
zrozumiteľná po slovensky aj anglicky:

| Typ | Musí mať | Nesmie mať |
|---|---|---|
| printer | `[extruder]` | `[cnc_spindle]`, `[cnc_torch]`, `[cnc_thc]` |
| mill | – | `[extruder*]`, `[heater_bed]`, `[cnc_torch]`, `[cnc_thc]` |
| plasma | `[cnc_torch]` | `[extruder*]`, `[heater_bed]`, `[cnc_spindle]` |
| laser | výkonový výstup lasera | `[extruder*]`, `[heater_bed]`, `[cnc_torch]` |

Príklad chyby:

```
Konfig nesedí s typom stroja: [machine] type: plasma, ale konfig obsahuje
[extruder] (patrí iba tlačiarni). Odstráň sekciu alebo zmeň typ.
Config does not match the machine type: [machine] type: plasma, but the
config has [extruder] (printer only). Remove the section or change the type.
```

- Pravidlá sú v jednej tabuľke v kóde, spolu s `MACHINE_TYPES`.
- Výnimka pre špeciálne stroje (napr. fréza s ohrievaným stolom):
  `allow_sections: heater_bed` v `[machine]`, ktorá je viditeľná v
  konfigu, nie skrytá.
- Test: konfig `SHOULD_FAIL` pre každé porušenie (rovnako ako
  `cnc_spindle_conflict.test`).

### 9. Komentár v `[machine]` (hotové)

Všetky vzorové konfigy majú v sekcii `[machine]` komentár so všetkými
typmi a krátkym popisom (printer, mill, plasma, laser, a „arm –
plánované“). V `machine.py` je poznámka, že zoznam treba držať v súlade s
`MACHINE_TYPES`. Sprievodca vloží rovnaký komentár do každého
vygenerovaného konfigu.

### 10. Editor konfigurácie

Zostáva, ale **iba pre Správcu**. Operátor sekciu Konfigurácia v
nastaveniach nevidí. Server mu odmietne zápis aj zmazanie súborov v
koreni `config` (pozri Role). Editor ďalej robí zálohu pred uložením,
kontrolu chýb a návrat späť.

## Role a prístup (bod 11 – hotové v simulácii)

Platí pre celé Unimo Studio, nielen pre sprievodcu.

| Rola | Smie |
|---|---|
| bez prihlásenia | vidieť stav, **E-STOP** (vždy, pre každého), reštart po E-STOPe |
| Operátor | štart / pauza / stop, jog, nulovanie, sondovanie, mapa plechu, načítanie programu, výber materiálu, korekcie posuvu a otáčok; tabuľky materiálov a nástrojov iba na čítanie |
| Správca (nastavovač) | navyše konfigurácia, sprievodca, profily strojov, firmvér, aktualizácie, obnovenie záloh, tabuľky materiálov a nástrojov, správa používateľov a PIN |

Bez prihlásenia je panel v role Operátor.

### Ochrana na serveri

Komponent `link/components/studio_access.py` pre Unimo Link (Moonraker),
inštalácia skriptom `scripts/install-link-components.sh`:

- Kontroluje **každú** požiadavku na serveri (websocket, HTTP aj interné
  volania). Skrytie tlačidiel v Studiu je iba pohodlie, nie ochrana.
  Operátor nezmení konfig ani priamym volaním API.
- Pravidlá:
  - čítanie (GET) je voľné, okrem citlivých vecí (API kľúč, zoznam
    používateľov, záznam zmien),
  - zápis je povolený iba zo zoznamu pre operátora (G-kód, štart, pauza,
    stop, E-STOP, reštart, vlastné endpointy prihlásenia),
  - G-kódy s nastavením (`SAVE_CONFIG`, `CNC_TOOL_SET`,
    `SET_KINEMATIC_POSITION`, `FORCE_MOVE`, …) sú iba pre Správcu,
  - databáza: menné priestory Studia a servera iba pre Správcu, rozloženie
    rozhrania (napr. `mainsail`) je voľné,
  - súbory: nahratie programu (`gcodes`) smie operátor, nahratie do
    `config` a akékoľvek mazanie iba Správca.
- Pri chybe klasifikácie požiadavka zlyhá (fail-closed), okrem E-STOPu a
  reštartov, ktoré sú vždy otvorené.
- **Prihlásenie PIN-om** (4 až 8 číslic, uložené ako PBKDF2 so soľou).
  Po 5 zlých PIN-och z jednej adresy nasleduje 30 s pauza.
- Relácia patrí panelu (websocket). Token v `sessionStorage` dovolí po
  výpadku spojenia pokračovať bez nového PIN-u. HTTP požiadavky Studia
  (nahratie súborov) nesú `connection_id` svojho websocketu.
- **Automatické odhlásenie Správcu** po nečinnosti (`admin_timeout`,
  predvolene 300 s). Klik alebo klávesa v Studiu reláciu predĺži. Server
  panelu pošle `notify_studio_access_changed` a Studio ukáže hlásenie.
- **Záznam zmien**: kto, kedy, z akej adresy, čo (prihlásenie, zlý PIN,
  zamietnutie, zmena, používatelia). Posledných 500 záznamov, v Studiu v
  Nastavenie → Prístup.
- **Režim nastavenia**: kým nie je žiadny Správca, každý má plný prístup a
  Studio vyzve vytvoriť prvého Správcu. Posledného Správcu nejde zmazať
  ani zmeniť na Operátora.
- Bez komponentu (napr. starší server) Studio funguje ako doteraz a v
  nastaveniach upozorní, že server nemá ochranu rolí.

Obmedzenia, ktoré treba poznať:

- Ochrana rolí nie je sieťová bezpečnosť. Kto má prístup na počítač
  stroja (SSH) alebo do lokálnej siete s povolenými klientmi Moonrakeru,
  vie ju obísť. Pre sieť platí `[authorization]` Moonrakeru, firewall a
  oddelená sieť stroja.
- Bezpečnosť stroja (E-STOP, krytovanie) je hardvérová a od rolí
  nezávisí.

### Testy

- `scripts/studio_access_test.py`: API test, 30 kontrol (operátor
  odmietnutý pri tabuľke nástrojov, `SAVE_CONFIG`, databáze Studia,
  nahratí a mazaní konfigu, API kľúči; povolené programy a G-kód; E-STOP
  bez prihlásenia; záznam zmien; posledný Správca; ukončenie relácie
  zmazaného používateľa; voliteľne automatické odhlásenie).
- `scripts/studio_access_test.js`: prehliadačový test, 47 kontrol
  (1280×1024 a 1920×1080, 44 px, SK/EN, prihlásenie cez klávesnicu,
  pridanie a zmazanie používateľa, odmietnutie zo servera, E-STOP,
  automatické odhlásenie s hlásením).
- `scripts/studio_test.js` overuje, že bez komponentu Studio ponúkne plný
  prístup s upozornením.

Spustenie: simulovaná fréza s Moonrakerom, v ktorom je komponent
nalinkovaný:

```
scripts/install-link-components.sh <moonraker checkout>
SIM_API_DIR=<moonraker checkout> SIM_ADMIN_TIMEOUT=31 \
    scripts/sim-machine-stack.sh mill start
python3 scripts/studio_access_test.py --admin-pin <PIN> --timeout
node scripts/studio_access_test.js http://localhost:8082/studio/ . <PIN>
```

## Poradie implementácie (po K12)

1. Kontrola pri štarte (bod 8) – malá, nezávislá, hneď testovateľná.
2. Databáza dosiek (Manta M8P v2 ako prvá) a komponent `studio_setup` so
   skenovaním (iba čítanie).
3. Profily strojov (bod 7) vrátane migrácie dnešného `printer.cfg` do
   `machines/<meno>/`.
4. Otázky a generovanie konfigu (body 4 a 5), najprv pre plazmu a frézu.
5. Overenie (bod 6), v simulácii.
6. Firmvér (bod 3) – posledný, s testom na reálnej doske iba s LuKom.

## Otvorené otázky

- Mená profilov: voľný text, alebo pevné podľa typu a čísla?
- Má Operátor smieť prepnúť profil (napr. dielňa s dvoma strojmi na
  jednom počítači), alebo iba Správca? Návrh: iba Správca.
- Katapult inštalovať predvolene na všetky dosky, alebo iba na CAN
  hlavy? Návrh: predvolene iba CAN hlavy, na hlavnej doske voliteľne.
- Má sa PIN Správcu dať obnoviť bez SSH (napr. fyzickým tlačidlom na
  I/O doske)? Dnes: zmazať záznam `studio_access` v databáze cez SSH.
