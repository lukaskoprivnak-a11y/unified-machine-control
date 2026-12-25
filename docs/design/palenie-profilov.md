# Pálenie profilov (0.8.0)

Stav: implementované v simulácii na VM (0.8.0-rc). Na skutočnom stroji je
pálenie zablokované na serveri, kým ho Správca výslovne nepovolí.
Nadväzuje na `vedenie-horaka-rychlosti.md` (schválené vedenie horáka).

## 1. Čo sa rozhodlo

| Téma | Rozhodnutie | Prečo |
|---|---|---|
| Pohyb | X, Y, Z, A (A2 s ňou) idú súčasne v jednej fronte jadra. Rýchlosť je rýchlosť **po povrchu** tyče. | Horák sa musí pohybovať po povrchu stálou rýchlosťou, nie po zdanlivej dráhe v rovine X/Y/Z. |
| Generátor | `studio/app/js/profile-nc.js` + `profile-program.js` (bez DOM, testované proti výpočtu). | Program vzniká v Studiu, jadro dostane len riadky. |
| Riadky programu | `CNC_PATH X= Y= Z= A= S= F=` (S = dĺžka po povrchu, F = rýchlosť po povrchu v mm/min). Rýchle presuny sú `CNC_PATH` bez `S`. | Klipper pozná iba dĺžku v XYZ; pri čistom otáčaní A by sa čas aj spoje pohybov pokazili. |
| Limity | Každá os má vlastné limity (rýchlosť, zrýchlenie). Jadro znižuje rýchlosť segmentu podľa najpomalšej osi (`_limit_path`); Studio pošle `CNC_PATH_LIMITS` zo Setupu, jadro ich môže iba znížiť oproti pevným limitom. | Z je skrutka 1605, A je prevodovka: nikdy nie rovnaké limity. |
| Pozastaviť | V režime dráhy feed hold nič nepreplánuje (A by sa rozišla s XYZ): dobehne len už odovzdaný úsek (≤ 0,3 s) a nič nové sa nepodáva. STOP = hold + zahodenie. E-STOP zastaví všetko. | Replán len XYZ trapq by pokazil synchronizáciu A. |
| Etapy | Program je **po etapách** (jeden súbor na etapu, hlavička `; UNIMO-PROFILE {…}`). Medzi etapami: horák zhasnutý a hore, Studio napíše posun tyče, čaká na potvrdenie, dotykom nájde nový koniec a výšku, jokel vyrovná dotykom na dvoch miestach, potom ďalšia etapa. | Okno pálenia je ≤ 2 500 mm od voľného konca (limit portálu nad valčekmi). |
| Pokračovanie | Prerušený rez sa páli znovu **od jeho začiatku** (`resumeOp`): Studio poskladá program etapy od prerušeného rezu. | Rez sa nedá bezpečne obnoviť uprostred oblúka. |
| Poradie | V etape: otvory kusa, potom oddelenie kusa, v poradí z Rozloženia. | Kus drží na tyči, kým sa nevypália otvory. |

## 2. Geometria

Horák je zvislý a páli na vrchu tyče. Os A natáča tyč tak, aby bol bod rezu hore.

* **Rúra Ø D, rovný rez:** X konštantné, A 0 → 360° + presah 3 mm; ω = v/R.
* **Rúra, šikmý rez (uhol α):** X(A) = X₀ + R·tanα·(1 − cos A); ω(A) = v/(R·√(1+tan²α·sin²A)).
* **Otvor v hornej stene:** stred otočený hore, X = Xc + r·cosφ, A = A₀ + r·sinφ/R, Y = 0, Z = R.
* **Jokel (w × h, roh ro), „Po stenách“ (predvolené):** tyč stojí, stena sa vypáli od okraja po okraj aj s rohmi, horák zhasne a zdvihne sa, A sa otočí o 90°, horák sa spustí. Zdvih sa počíta z profilu (`turnRise`; pre jokel 120 mm ≈ 0,207·w = 24,9 mm + rezerva), nie pevných 25 mm.
* **Jokel „Plynulo“ (voliteľné):** rovné steny s A stojacou, v rohu A sa otáča o 90° a Y, Z idú po kružnici okolo stredu rohu (rc = c·√2, c = w/2 − ro); povrch ro·ω.
* **Šikmý rez jokla:** X(u, v) = X₀ + tanα · (posun roviny rezu v bode prierezu), z `endShift` zo `cam-bar.js`.
* **Nábeh:** na odpade (3–5 mm; pri otvoroch vo vnútri otvoru), vybeh 3 mm za začiatok.
* **Šírka rezu:** čiara horáka je o kerf/2 na strane odpadu (pri šikmom o kerf/(2·cosα)).
* **Výška:** THC vypnuté, výška = os + povrch + výška rezu z tabuľky horáka; po „výška dotykom“.

Dráha sa delí na kúsky ≤ 0,2 mm po povrchu v rovine kolmej na tyč.

## 3. Skutočný stroj a simulácia

Server (`studio_access.py`) rozlišuje **podľa konfigurácie jadra, nie podľa nastavenia**:
stroj je simulovaný, ak **všetky** sekcie `[mcu]` majú `serial: /tmp/klipper_host_mcu…`
(proces Linux MCU). Zistenie ide cez `configfile.settings`. Čokoľvek nejasné
(chyba dotazu, iná MCU, CAN doska) = skutočný stroj.

| | simulácia | skutočný stroj |
|---|---|---|
| Pálenie profilu | povolené | blokované, kým Správca nezapne **„Povoliť pálenie profilov“** (predvolene vypnuté) |
| Suchý beh | povolený | blokovaný, kým Správca nezapne **„Povoliť suchý beh profilov“** (predvolene vypnuté) |
| Horák pri suchom behu | blokovaný na serveri: program s hlavičkou `"dry":true` nesmie mať M3/M4/M5, inak sa nespustí nikde | rovnako |
| Skúška osi A | áno | áno (login, E-STOP, STOP) |

Povolenia sú **dve samostatné** (`profile_dry`, `profile_burn` v databáze
`studio_access`), mení ich len Správca (Nastavenie → Prístup, aj zápis do audit
logu). Server ďalej odmietne profilový program v režime Plech, v inom režime
než je typ programu a skript `CNC_PATH` na skutočnom stroji bez povolenia.

## 4. Skúška osi A na stole

`CNC_AXIS_TEST AXIS=a ANGLE=<±uhol>`: otáča len A (a A2), rýchlosťou ≤ 10 °/s,
najviac 360° naraz, bez pohybu X, Y, Z a bez potreby ich referovať. Server
prijme **iba** presne takýto riadok (žiadne F, X, Y, Z). Ak je Z zreferované,
platí kontrola výšky horáka ako pri každom otočení; ak nie, výška sa
nekontroluje: skúšaj bez tyče alebo s odobratým horákom. E-STOP a STOP ju
zastavia, treba prihlásenie.

## 5. Čo funguje na ktorej doske

| | Doberman ESP32 (FluidNC) | Manta M8P v2 + Raspberry (Unimo Core) |
|---|---|---|
| Plech (plazma) | áno (pôvodný backend) | áno |
| Os A a A2, ručné otáčanie | **nie v Studiu** (firmvér FluidNC osi ABC pozná, ale most Link/Studio ich nepoužíva) | áno, hneď po nastavení osi A (Nastavenie → Osi) |
| Skúška osi A | nie | áno; A a A2 idú **spolu** z jedného príkazu (follower) |
| Pálenie profilov | nie | simulácia: áno bez povolenia; skutočný stroj: po povolení Správcom |
| Čo beží len v simulácii | — | simulované MCU na VM (Studio :8084): celé pálenie bez horáka |

Poznámka: v Studiu je os A len na Unimo Core (rozšírené osi cez
`manual_stepper` s `GCODE_AXIS`, A2 ako sledovač osi A); Doberman/FluidNC zostáva
na plechy. Čo je overené: simulácia na VM (testy `test/klippy/cnc_axis_path.test`,
`cnc_axis_bench.test`, živý test `test/live/profile_path.py`). Skutočná Manta s
motormi A/A2 ešte nebola oživená, čas a limity osí sú predpoklady.

## 6. Čo sa nezapisuje na dosky

Nič. Firmvér ani konfig dosky sa v 0.8.0 nemení (`scripts/fw-changed.sh`
hlási „nie“ pre MCU; zmeny sú v hostiteľovi: `klippy/`, `link/`, Studio).
