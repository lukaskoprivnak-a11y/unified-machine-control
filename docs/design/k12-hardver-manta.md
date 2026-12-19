<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K12: Zapojenie plazmového stola na Mantu M8P v2

Stav: **príprava**, nič nie je zapojené ani nahraté do dosky (zadanie LuKa
2026-12-12). Platí: iba príprava a simulácia, firmvér do dosky až po
výslovnom potvrdení, E-stop a bezpečnosť vždy hardvérovo.

Súvisiace súbory:

- konfig: `config/sample-plasma-table-manta-m8p-v2.cfg`
- nastavenie firmvéru: `config/firmware-manta-m8p-v2-usb.config`
- schémy na tlač (A4 na šírku): `k12-schema-signaly.html`,
  `k12-schema-napajanie.html` (otvoriť v prehliadači, Tlačiť → A4 na šírku)
- prvý test s VM, firmvér a návrat: `k12-firmver-a-usb.md`
- inštalátor a CM4: `k12-instalator.md`
- testovací plán: `k12-testovaci-plan.md`

Zdroje: oficiálny vzorový konfig a manuál BTT
(github.com/bigtreetech/Manta-M8P, priečinok `V2.0`), manuál TB6600
(Maker Group, BM3D v1.1).

## 1. Zostava

| Časť | Čo | Poznámka |
|---|---|---|
| Riadiaca doska | BTT Manta M8P v2.0 (STM32H723) | 8 slotov, napájanie 24 V |
| Hostiteľ | Raspberry Pi CM4002032 (bez WiFi, 2 GB, 32 GB eMMC) | na doske Manty, sieť cez LAN konektor Manty |
| Terminál | 17" dotykový monitor s vlastným PC | iba prehliadač, k Mante sa nepripája |
| Drivery | 5× TB6600, mikrokrok 8, 2,0 A, 36 V | externé, optočlenové vstupy |
| Motory | 57HD4016-01 (1,8°, 2 A) | X1, X2, Y, Z, A (rezerva) |
| Plazma | Sherman Proficut 110 | bez CNC konektora: spúšť cez relé |

## 2. Priradenie slotov a pinov

Piny dosky sú z oficiálneho vzorového konfigu BTT. Ovládač v slote sa
nepoužije: do slotu príde **adaptér pre externý driver** (vyvedie STEP,
DIR, EN, GND). Napájanie motorov slotov (svorky HV/24 V pre drivery) sa
**nepripája**.

| Slot | Os | STEP | DIR | EN | Snímač |
|---|---|---|---|---|---|
| M1 | X1 (portál, strana 1) | PE6 | PE5 | PC14 | M1-STOP PF4 |
| M2 | X2 (portál, strana 2) | PE2 | PE1 | PE4 | M2-STOP PF3 |
| M3 | Y | PB8 | PB7 | PE0 | M3-STOP PF2 |
| M4 | Z | PB4 | PB3 | PB6 | M4-STOP PF1 |
| M5 | A (rezerva) | PG13 | PG12 | PG15 | M5-STOP PF0 |

| Funkcia | Pin | Konektor | Logika |
|---|---|---|---|
| Plávajúca hlava | PD8 | PROBE (24 V NPN/PNP, prepojka podľa typu) | TODO podľa spínača |
| Stav E-stop | PC15 | M6-STOP | HIGH = stlačený alebo prerušený kábel |
| Reťazec koncových spínačov | PE7 | EXP1_1 | HIGH = rozpojený |
| Arc OK | PG1 | EXP1_2 | oblúk horí = LOW (`!PG1`) |
| Tlačidlá Hold / Štart / Stop | PG0 / PF15 / PF14 | EXP1_3 / 4 / 5 | stlačené = LOW (`!`) |
| Rezerva (THC, ohmický dotyk) | PF13, PF12, PF11 | EXP1_6 / 7 / 8 | |
| Relé horáka | PF7 | FAN0 (MOSFET, prepojka 24 V) | zapnuté = HIGH |

Všetky vstupy z 24 V strany stroja idú cez **optočlenovú dosku**
(kapitola 5), nikdy priamo na piny. EXP1 má 8 signálov + 5 V + GND, takže
optočlenová doska sa pripojí jedným plochým káblom.

## 3. TB6600 a prevodník úrovní

Fakty z manuálu TB6600 (BM3D v1.1):

- napájanie 9–42 V DC (36 V je pod hranicou, rezerva malá – zdroj
  nastaviť presne na 36 V, nie vyššie),
- vstupy PUL, DIR, EN cez optočleny, pri 5 V sa pripájajú priamo, pri
  vyššom napätí treba odpor; **budiaci prúd 8–15 mA**,
- zapojenie so spoločnou anódou aj katódou,
- **EN aktívny = motor voľný** (off-line), EN neaktívny = riadenie.

Časovanie impulzov (šírka, predstih DIR) manuál neuvádza. Lacné TB6600
často majú pomalé optočleny, preto konfig dáva `step_pulse_duration`
**10 µs** (Klipper ho použije aj ako minimálny čas medzi impulzom a zmenou
DIR). Pri 8 mikrokrokoch treba najviac ~2 550 krokov/s (X, Y pri
150 mm/s) a 6 000 krokov/s (Z pri 15 mm/s), takže 10 µs je bezpečne pod
limitom. Znížiť až po teste na plnej rýchlosti (testovací plán).

**Prečo prevodník:** STM32 má 3,3 V výstupy so slabým prúdom; 3,3 V na
optočlene TB6600 so vstavaným odporom pre 5 V dá príliš malý prúd
(nespoľahlivé kroky, hlavne pri rušení z plazmy).

**Návrh:** 2× **74ACT244** (8 kanálov, napájanie 5 V, vstupy TTL – 3,3 V
z MCU ich spoľahlivo prepne, výstup ±24 mA):

- zapojenie so **spoločnou katódou**: PUL−, DIR−, ENA− na GND 5 V,
  PUL+, DIR+, ENA+ z výstupov 74ACT244,
- 15 signálov (5 driverov × 3) → 2 obvody, 1 kanál rezerva,
- 100 nF pri každom obvode, 5 V z dosky (spotreba ~15 × 15 mA = 0,23 A),
- **10 kΩ pull-up na vstupoch EN** (pred bufferom, na 3,3 V): keď je MCU
  v resete, drivery sú voľné; **10 kΩ pull-down na STEP a DIR**,
- ku každému driveru tienený kábel s krútenými pármi (PUL, DIR, EN),
  tienenie na strane skrinky na PE.

Výsledná polarita (zapísaná v konfigu): STEP pin HIGH = impulz, smer sa
opraví `!` na `dir_pin` (bez prepájania), `enable_pin: !PCx` (povolený
stepper = pin LOW = optočlen EN vypnutý = driver riadi). Firmvér navyše
pri štarte nastaví EN piny na HIGH (`CONFIG_INITIAL_PINS`).

Alternatívy: hotový modul „level shifter“ typu I2C (BSS138) –
**nevhodný**, nedá prúd pre optočlen; 74HCT245 – ±6 mA, na hrane;
tranzistor na kanál – funguje, ale viac súčiastok. Odporúčanie: 74ACT244
na vlastnej I/O doske (neskôr spolu s optočlenmi vstupov).

## 4. Napájanie

| Zdroj | Na čo | Dimenzovanie |
|---|---|---|
| 36 V DC | iba TB6600 | 5 motorov × ~1,5 A → **36 V / 10 A** (360 W) |
| 24 V DC | Manta (vrátane CM4), optočleny, relé, snímače | **24 V / 5 A** |
| 5 V | 74ACT244 | z dosky (5 V vetva Manty) alebo malý DC/DC 24→5 V |

- Prepojka **VUSB** na Mante ostáva **rozpojená** (iba pri napájaní cez
  USB) – doska sa vždy napája z 24 V.
- GND 36 V a GND logiky sa **nespájajú** cez signály (TB6600 má optočleny);
  obe zeme idú na PE v jednom bode skrinky.
- Ventilátor skrinky z FAN výstupu (prepojka napätia podľa ventilátora).

## 5. Vstupy cez optočleny

Indukčné snímače NC 24 V (PNP alebo NPN – **TODO** podľa kúpených),
E-stop pomocný kontakt, reťazec koncových spínačov, tlačidlá a Arc OK:

- 24 V strana: sériový odpor 2,7 kΩ (≈8 mA) + dióda proti prepólovaniu,
  LED stavu,
- 3,3 V strana: tranzistor optočlena s **4,7 kΩ pull-up na 3,3 V**
  (vlastný 3,3 V stabilizátor z 5 V EXP1) + RC filter 1 kΩ / 100 nF
  (0,1 ms – potlačí špičky z plazmy, presnosť referovania neovplyvní),
- logika: optočlen zopnutý (snímač neaktívny, E-stop uvoľnený, reťazec
  spojený) = **LOW**; aktívny snímač alebo **prerušený kábel = HIGH**
  (bezpečná porucha),
- optočlen PC817 stačí (vstupy sú pomalé), rýchlejší napr. TLP291.

Plávajúca hlava ide na port **PROBE** (PD8), ktorý podľa manuálu berie
24 V snímače NPN aj PNP (prepojka pre PNP/NC). Typ spínača hlavy **TODO**.

**Arc OK pri Proficute bez CNC konektora:** zdroj signál nemá. Možnosti:
prúdový spínač s Hallovou sondou na zemniacom (pracovnom) kábli – DC
prúd, rozopínací kontakt – cez optočlen na PG1 (odporúčam); neskôr
z napätia oblúka cez izolovaný delič (THC). Do vtedy sa dá v konfigu
`arc_ok_pin` vynechať (M3 len počká `pierce_delay`), čo je slabšia ochrana.

## 6. Relé horáka

- FAN0 (PF7) je MOSFET výstup s prepojkou napätia – nastaviť **24 V**,
  na výstup cievka pomocného relé 24 V s nulovou diódou,
- kontakt relé spína **spúšťací obvod horáka** Proficutu (obvod tlačidla
  na horáku) **v sérii s kontaktom bezpečnostného relé** E-stopu,
- relé so zlatenými kontaktmi (malý prúd v spúšťacom obvode), obvod
  zmerať pred zapojením (**TODO**: napätie a prúd spúšte, typ zapaľovania
  – vysokofrekvenčné zapaľovanie ruší výrazne viac),
- pri resete a vypnutí MCU je výstup vypnutý, pri E-stope spúšť preruší
  hardvér.

## 7. Hardvérový E-stop

Schéma: `k12-schema-napajanie.html`.

- Tlačidlá E-stop s **dvoma NC kontaktmi** (dvojkanálovo) → **bezpečnostné
  relé** (modul s ručným resetom, bez automatického reštartu),
- výstup 1: cievka stýkača **K1**, ktorý odpojí zdroj 36 V driverov,
- výstup 2: kontakt v sérii so **spúšťou horáka**,
- pomocný kontakt: cez optočlen na PC15 – doska stav iba **hlási**
  (MCU sa okamžite vypne a odmietne reštart, kým je E-stop aktívny),
- doska a CM4 ostávajú napájané (stav, logy, rozhranie bežia).

K1 na AC strane zdroja 36 V je jednoduchší (bežný stýkač), ale zdroj
po odpojení ešte desiatky až stovky ms drží napätie. K1 na DC strane
odpojí drivery okamžite, ale treba stýkač s DC kategóriou (DC-1, póly
v sérii). Odporúčanie: **DC strana** alebo AC strana + kontakt na EN
všetkých driverov. Krokové motory bez prúdu sú voľné – portál dobehne,
pri ľahkom stole je to prijateľné, Z s guľôčkovou skrutkou drží trenie.

Pri priemyselnom nasadení: posúdenie rizík, EN ISO 13850 (núdzové
zastavenie), EN 60204-1 (elektrické vybavenie strojov), EN ISO 13849-1
(úroveň vlastností PL) a CE. Koncové spínače neskôr zaradiť aj do
bezpečnostného obvodu (dnes iba do MCU).

## 8. Zásady proti rušeniu z plazmy

1. **Kovová skrinka** uzemnená (PE), všetka elektronika vnútri, kryt
   spojený s telom skrinky lankom.
2. **Zem v jednom bode** (hviezda) v skrinke: PE, GND 24 V, GND 36 V.
   Stôl uzemniť vlastnou zemniacou tyčou pri stole (odporúčanie výrobcov
   plazmy), pracovný kábel plazmy ide **priamo zo zdroja na stôl**, nie
   cez skrinku.
3. **Tienené káble**: motory (tienenie na PE v skrinke, kovová priechodka
   360°), snímače a tlačidlá (tienenie len na strane skrinky), LAN
   **tienený S/FTP**.
4. **Oddelenie**: káble horáka a pracovný kábel aspoň 30 cm od signálov,
   križovať kolmo, nikdy v jednom žľabe s motormi a snímačmi.
5. **Ferity** na USB, LAN a motorových kábloch pri driveroch; na
   kábli horáka podľa skúseností.
6. Cievky relé a stýkačov s diódou alebo RC členom.
7. RC filtre na vstupoch (kap. 5) a optočleny všade, kde vstup ide zo
   stroja.
8. Terminál je samostatné PC cez sieť – žiadny USB kábel od dotykového
   monitora k doske.

## 9. Sieť

Manta (CM4) cez LAN konektor do routra, **pevná IP**. Dve možnosti:
rezervácia DHCP v routri (najjednoduchšie, odporúčané) alebo pevná
adresa v systéme (inštalátor, voľba `--static-ip`). Terminál otvorí
`http://<ip>/` (Unimo Studio).

## 10. Čo ostáva zistiť na stroji (TODO)

- typ snímačov (PNP/NPN), umiestnenie (min/max), dĺžka Z,
- typ spínača plávajúcej hlavy a jeho zdvih (`TOUCH_OFF z_offset`),
- spúšťací obvod Proficutu, zapaľovanie, spôsob Arc OK,
- smer otáčania každej osi (`!` na `dir_pin`), zrkadlová strana X2,
- skutočný `step_pulse_duration`, rýchlosti a zrýchlenia.
