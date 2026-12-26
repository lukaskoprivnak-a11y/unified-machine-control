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
| Poradie | V etape: otvory kusa, potom oddelenie kusa, v poradí z Rozloženia. Otvory: najprv steny privrátené k horáku, potom druhé steny otvorov „cez obe steny“. | Kus drží na tyči, kým sa nevypália otvory. |

## 2. Geometria

Horák je zvislý a páli na vrchu tyče. Os A natáča tyč tak, aby bol bod rezu hore.

* **Rúra Ø D, rovný rez:** X konštantné, A 0 → 360° + presah 3 mm; ω = v/R.
* **Rúra, šikmý rez (uhol α):** X(A) = X₀ + R·tanα·(1 − cos A); ω(A) = v/(R·√(1+tan²α·sin²A)).
* **Otvor v hornej stene rúry:** stred otočený hore, X = Xc + r·cosφ, A = A₀ + r·sinφ/R, Y = 0, Z = R.
* **Otvor v rovnej stene jokla (0.8.1):** stena s otvorom sa otočí nahor (A = 90° − azimut steny), horák ide po kružnici v X a Y (X = Xc + r·cosφ, Y = r·sinφ), Z = vzdialenosť steny od osi (w/2 alebo h/2), A stojí. Otvor musí ležať v rovnej časti steny (šírka steny − 2·ro ≥ priemer) a azimut musí byť kolmý na stenu (inak ho Studio nahlási a ŠTART je zablokovaný).
* **Otvor cez obe steny (0.8.1):** po prvej stene sa vypália všetky otvory v stenách privrátených k horáku (zoskupené podľa azimutu, v rámci skupiny v poradí polohy tam a späť), horák sa zdvihne a tyč sa otočí o 180°; druhá stena má rovnaké X a rovnakú vzdialenosť od osi. Zdvih pri otočení jokla sa počíta z celej periódy profilu (`turnRise` s rozpätím 180°): nad najvyšší bod prierezu + rezerva, takže horák nezavadí o roh. Pri rúre je zdvih bežný (prierez je kruh).
* **Šikmý rez, orientácia (0.8.1):** rovina rezu leží v X = X(from) − tan α · (priemet bodu prierezu na smer sklonu − minimum). `from` je poloha **najdlhšieho hrotu kusa A** podľa rezného plánu; rovina od neho ustupuje smerom ku kusu. Smer sklonu je azimut konca (ľubovoľný). Prierez jokla otočený o `sideAzimuth` sa prepočíta do rámca profilu a A sa posunie o −`sideAzimuth`.
* **Oprava 0.8.1:** v 0.8.0-rc bol šikmý rez posunutý o D·tan α smerom k odpadu (rovina začínala v `from` a rástla, takže kus A bol dlhší o D·tan α). Teraz najdlhší hrot leží presne v `from`; test porovnáva s plánom (`profile_program_test.mjs`).
* **Otočený kus páru (B) a kus s dlhým koncom na začiatku:** poloha otvorov sa meria od druhého konca a azimuty sa zrkadlia (α' = 2·az + (180°) − α); odvodenie je v komentári `holeOps` v `profile-program.js`.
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

## Súradnice, bezpečné výšky a režim dráhy (0.8.1)
* **Rozhodnutie:** program profilu beží v súradniciach stroja. `CNC_PATH` robí `G1` s vynulovaným posunom (G54–G59 sa ignoruje, po príkaze sa obnoví). Z = výška osi nad stolom + polomer tyče + výška rezu (+ vzdialenosť povrchu), Y = os A + bočná poloha. Dôvod: pri 0.8.0-rc program bežal v G54, ale výšky boli počítané od roštu. Alternatíva (G54 s nulou na rošte) odmietnutá: závisí od nastavenia operátora.
* **Polomer tyče** idzie do hlavičky (`radius`) a program ho oznámi jadru (`CNC_AXIS_PROFILE AXIS=a RADIUS=r`) pred zapnutím dráhy. Jadro z neho počíta `clear_z` = stôl + os + polomer + odstup.
* **Pohyby dráhy:** `CNC_PATH` odmietne Z pod osou A a rýchlu zmenu A (> 0,5°) pod `clear_z`. Prepálenie v režime dráhy (`cnc_tool._path_pierce`) ide z aktuálnej výšky rezu (`z_cut + max(0, pierce_height − cut_height)`), bez dotykového cyklu plechu; M5 v dráhe nezdvíha na rošt, bezpečná výška je `min(zmax, clear_z)`.
* **Režim dráhy z programu:** `CNC_AXIS_PATH ON=1` smie zavolať len program z virtual_sdcard (`is_cmd_from_sd`); ručné otáčanie A počas načítaného programu ostáva zakázané. Po konci programu, chybe alebo `cnc:cycle_stop` sa dráha vypne sama (časovač `_path_watch`); feed hold ju nevypína.
* **Výška dotykom** (`height_touched` v `cnc_axis`): nastaví ju len `CNC_AXIS_TOUCH MODE=axis`; maže ju zmena polomeru, `CLEAR=1`, zmena geometrie a nové referovanie. Studio ju číta zo stavu jadra; `profile_radius` ju nesplní.
* **PAUSE / RESUME / CANCEL_PRINT** sa pri pripojení zaregistrujú na `CNC_HOLD`, `CNC_RESUME`, `CNC_STOP`, ak ich nikto iný nemá.
* **Testy:** `test/studio/profile_path_safe_test.mjs` prejde programy statickým kráčaním (špička nikdy v tyči), `test/live/profile_fullpath.mjs` beží proti izolovanému simulovanému zásobníku (Studio → súbor → tlačidlá; rúra, jokel, suchý beh, pálenie, 2 etapy, POZASTAVIŤ, STOP s pokračovaním, E-STOP) a každých ~100 ms kontroluje polohu horáka voči tyči.

## Prevádzka profilu ako Prevádzka plechu, povinný materiál (0.8.2)
* **Rozhodnutie:** Prevádzka v režime Profil má len živý 3D pohľad (`profile-live.js`), úzky riadok (`profile-burn-ui.js`) a štyri veľké tlačidlá (Suchý beh `#btn-dry`, ŠTART `#btn-start`, POZASTAVIŤ, STOP). Dôvod: LuKo chce rovnaké ovládanie ako pri plechu a všetko bez posúvania na 1280×1024 a iPade. Prehrávanie simulácie, tabuľka etáp a nastavenia scény ostali v Príprave (Export / Páliť). Alternatíva (nechať panel pálenia vedľa pohľadu) odmietnutá: neskladalo sa na jednu obrazovku.
* **Živá poloha** sa číta z `motion_report.live_position` (A z piatej hodnoty v režime dráhy, inak z `cnc_axis`); scéna je tá istá ako v simulácii (`sceneWith`), horák je kreslený naposledy a zväčšený v pohľade na celý stôl. Rezy plánu majú v NC programe značku `; plan: <index>`, podľa nej sa farbia hotové / aktuálny / zostávajúce.
* **Materiál** je povinný pole pri importe STEP a pri otvorení uloženého dielu; kontrola „Materiál je zvolený“ sa týka materiálu profilu, nie nástroja plechu. Riadok tabuľky horáka sa hľadá podľa materiálu a steny (`rowFor`); chýbajúci riadok sa hlási s dielom, materiálom a stenou a tlačidlom na tabuľku.
* **Obnova kontrol:** kľúč plánu v `BurnPanel.ensure()` obsahuje riadky tabuľky horáka a údaje dielov, takže zmena prúdu, posuvu alebo materiálu zruší nehotový plán (aj výsledok Suchého behu) a program sa postaví nanovo.
* **Test:** `test/live/profile_fullpath.mjs` scenár `step` ide od prázdneho zoznamu dielov: import STEP, materiál, rozloženie, Nula A, meranie výšky, suchý beh a ŠTART všetkých etáp.

## Profil stroja, import, sedlo, zostavy trysiek, poloha plechu (0.8.3)
* **Profil stroja** (`machine-profile.js`, kľúč databázy `machine_profile`): osi (posuvná / otáčavá, smer, rozsah, domov, čo nesú), plocha stola, rošt, dorazy (dva na hrane Y0, jeden na hrane X0, výška 2 mm nad plechom, polohy nastaviteľné), skľučovadlo (strana X0 / X+, koniec čeľustí), model a predvolený pohľad. Rozsahy a kontroly zrážok vždy z neho. Jadro dostalo `chuck_side` (0 = X+, 1 = za X0) a `keepout_xmin`; Studio posiela geometriu cez `coreGeometry`. Alternatíva (tvrdé rozmery v kóde) odmietnutá: stroj s iným usporiadaním by nefungoval.
  * **Od 0.8.5 (nahrádza vyššie uvedené):** profil v databáze zanikol. Rozmery stroja sú len v `machine.cfg` (`[table]`, `[plate_stop N]`, `[chuck]`); Studio ich číta zo stavu jadra (`machine-profile.js` `fromStatus`). Dôvod: rozmery boli na troch miestach (machine.cfg, profil v DB, `cnc_axis_a.json`) a navzájom sa prepisovali. Alternatíva (ponechať profil v DB ako cache) odmietnutá. Pozri `docs/navod-machine-cfg.md`.
* **Model:** GLB sa zjednoduší pri nahratí (`glb.js`, ≤ ~15 000 trojuholníkov, kvantizované, uložené v `machine_model`) a kreslí sa WebGL pod priehľadným 2D plátnom, ktoré kreslí plech / tyč / rezy / horák (hybridný kresliaci systém). Bez WebGL alebo bez modelu sa nakreslí jednoduchý stroj z rozmerov.
* **Typ úlohy:** prepínač Plech / Profil je len v karte Tvary. Serverový režim (`studio_access`) ostáva ako poistka a Studio ho prepína samo podľa typu úlohy; typ si program pamätá (`task_type`).
* **Sedlo:** rúra sa reže po VNÚTORNEJ hrane steny (horák stále zvisle), vonkajšia medzera je zobrazená. Každý koniec so sedlom stojí jeden rez navyše (plán). Sedlo len na rúre, nie spolu so šikmým koncom v jednom kuse; dĺžka kusa = po najdlhší bod.
* **Zostavy trysiek** (`nozzle-sets.js`, `nozzle-ui.js`): zostava = názov + prúd zdroja + tabuľka podľa materiálu a hrúbky; program prúd nenastavuje, len píše „Na zdroji nastav X A“. Kým hodnoty nepotvrdíš, sú označené „ukážkové“. Chýbajúci riadok pre materiál a hrúbku blokuje ŠTART (profil: kontrola `no_torch_row`; plech: `StartCheck`).
* **Poloha plechu** (`plate-place.js`): plech leží na dorazoch (X0 Y0) alebo inde (posun + otočenie, G-kód sa transformuje). Horák musí byť aspoň `stops.margin` (20 mm) od dorazov; body dotyku výšky sú vnútri plechu mimo rezov, hrán a dorazov. Plech sa kreslí v pohľade stroja (`plate-live.js`: `PlateLayoutView` v Rozložení, `plateFrame` v Prevádzke, keď je uložený profil stroja). Program pred rezom nahmatá výšku `G38.2` v bodoch plechu (`touchPoints`); bez kontaktu jadro zastaví pohyb. Mimo dorazov treba nájsť roh a otočenie (tri body zo stroja) alebo zadať presnú polohu, inak sa ŠTART nespustí.
