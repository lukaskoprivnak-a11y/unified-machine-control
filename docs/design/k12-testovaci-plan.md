<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# K12: Testovací plán – prvé zapnutie na stole

Stav: **plán**, nič sa nevykonalo. Každý krok s pohybom alebo výkonom
(motor, relé, plazma) robí LuKo pri stroji; Claude pomáha s konfigom,
logmi a vyhodnotením. Firmvér do dosky iba po výslovnom potvrdení.

Zásady pre všetky kroky:

- najprv **hardvérový E-stop** – zapojený a odskúšaný pred prvým
  pohybom,
- **plazma odpojená** (spúšť horáka nezapojená) až do kroku 9,
- jedna zmena naraz, po každom kroku zápis do protokolu (tabuľka na
  konci),
- nízke rýchlosti (v konfigu sú konzervatívne hodnoty `[P]`), ruka pri
  E-stope,
- Unimo Studio z terminálu alebo notebooku; dôležité je, kde je E-stop,
  nie odkiaľ sa ovláda.

## 0. Príprava (bez napájania)

- [ ] zapojenie skontrolované podľa schém `k12-schema-signaly.html` a
      `k12-schema-napajanie.html`, polarita zdrojov
- [ ] TB6600: DIP mikrokrok **8**, prúd **2,0 A** (podľa tabuľky na
      drivere), napájanie 36 V
- [ ] na Mante: prepojka VUSB rozpojená, FAN0 na 24 V, prepojka PROBE
      podľa spínača hlavy, sloty bez ovládačov a bez napájania motorov
- [ ] izolácia: medzi 36 V a GND logiky nie je spojenie (multimeter)
- [ ] uzemnenie skrinky a stola, tienenia

## 1. Prvé zapnutie dosky (bez driverov)

- [ ] iba 24 V: LED napájania na Mante, teplota zdroja
- [ ] USB k VM (alebo CM4): doska v `lsusb`, firmvér podľa
      `k12-firmver-a-usb.md` (**po potvrdení**)
- [ ] `[mcu] serial` v konfigu, Unimo sa pripojí, v Studiu teplota MCU
- [ ] `klippy.log` bez chýb, `cnc_safety` hlási E-stop uvoľnený

## 2. Vstupy (bez motorov)

Každý vstup ručne prepnúť a sledovať v Studiu (stav vstupov) alebo
`QUERY_ENDSTOPS` / `QUERY_CNC_PROBE`:

- [ ] snímače X1, X2, Y, Z: kov pred snímačom = TRIGGERED; odpojený
      kábel = TRIGGERED (bezpečná porucha)
- [ ] plávajúca hlava: zdvih hlavy = kontakt (`QUERY_CNC_PROBE`)
- [ ] E-stop: stlačený → MCU sa vypne (ALARM), `FIRMWARE_RESTART` je
      odmietnutý, kým je stlačený; po uvoľnení a resete bezpečnostného
      relé reštart prejde
- [ ] reťazec koncových spínačov: rozpojenie → ALARM
- [ ] tlačidlá Hold / Štart / Stop: reakcia v Studiu
- [ ] polarity opraviť v konfigu (`!`), každú zmenu zapísať

## 3. Hardvérový E-stop (bez motorov aj s nimi)

- [ ] E-stop odpojí **36 V** driverov (meranie na TB6600 do 0,5 s;
      pri K1 na AC strane zmerať čas poklesu)
- [ ] E-stop preruší **spúšť horáka** (meranie na svorkách spúšte,
      horák nezapojený)
- [ ] reset len ručne, nie automaticky po uvoľnení
- [ ] všetko funguje aj pri **vypnutej doske** (softvér nemá vplyv)

## 4. Jeden motor na stole (mimo stroja)

Motor ležiaci na stole, driver M1, hriadeľ s páskou (vidno otáčanie):

- [ ] 36 V zapnuté, motor drží (povolený), `M84` → voľný
- [ ] `FORCE_MOVE STEPPER=stepper_x DISTANCE=94.248 VELOCITY=20` →
      presne **1 otáčka**
- [ ] smer: kladná vzdialenosť = smer, ktorým má ísť +X na stroji
      (inak `!` na `dir_pin`)
- [ ] rýchlosť: 50 → 100 → 150 mm/s ekvivalent, bez pískania a
      strácania krokov; ak strácal, zvýšiť `step_pulse_duration`
- [ ] to isté pre ostatné drivery (M2–M5) – overí sa aj kabeláž
      každého slotu

## 5. Smery a kroky na stroji (bez referovania)

Motory namontované, osi ďaleko od koncov, plazma odpojená:

- [ ] X1 a X2 zvlášť (`FORCE_MOVE` 10 mm pomaly): obe strany portálu
      idú **rovnakým smerom** (inak `!` na `dir_pin` stepper_x1)
- [ ] Y, Z: smer podľa súradníc (Z+ = hore)
- [ ] kroky/mm: posun 500 mm (X, Y) a 50 mm (Z), zmerať pravítkom /
      indikátorom; odchýlka → oprava `rotation_distance`
      (`nová = stará × namerané / žiadané`)
- [ ] vôľa a prekĺzavanie pastorka (tam a späť, rovnaké miesto)

## 6. Referovanie

- [ ] umiestnenie snímačov (min/max) zapísané do konfigu
- [ ] `G28 Z` (hore), potom `G28 X` – obe strany portálu sa zastavia
      každá na svojom snímači (srovnanie portálu), potom `G28 Y`
- [ ] opakovateľnosť: 5× G28, odchýlka polohy pri pomalom druhom
      nájazde (indikátor) < 0,05 mm
- [ ] `position_max` overiť pomalým nájazdom k mechanickému koncu
      (s rezervou)

## 7. Beh nasucho na stole

Plazma odpojená, horák (alebo fixka) na držiaku:

- [ ] jog vo všetkých osiach, Hold / Resume, Stop
- [ ] sondovanie plávajúcou hlavou na plechu (`G38.2`, `TOUCH_OFF`)
- [ ] syntetický program `mach3_contour.tap` a `mach3_holes.tap` nad
      plechom (Z0 vysoko) – rozmer obrysu zmerať fixkou na papieri
- [ ] feed hold v strede oblúka a pokračovanie – dráha bez skoku
- [ ] **relé horáka** pri M3/M5 cvaká (horák odpojený), Arc OK
      simulovať kontaktom (alebo bez `arc_ok_pin`)
- [ ] E-stop počas behu: drivery bez prúdu, program zastavený,
      po resete sa nič samo nespustí

## 8. Zrýchlenia a rýchlosti

- [ ] postupne zvyšovať `max_velocity` / `max_accel`, kým sa
      nestrácajú kroky (kontrola referovaním po teste); nastaviť 70 %
      z hranice
- [ ] Z rovnako (rýchle zdvihy pri prepálení)

## 9. Prvý rez (míľnik K13 – samostatne)

Až po všetkých bodoch vyššie a po samostatnom potvrdení: spúšť horáka
zapojená, Arc OK, prvý rez na odpadovom plechu.

## Protokol

| Dátum | Krok | Výsledok | Zmena v konfigu |
|---|---|---|---|
| | | | |
