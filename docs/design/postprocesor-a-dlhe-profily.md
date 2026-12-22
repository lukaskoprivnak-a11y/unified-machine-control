<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# Postprocesor Fusion 360 a delenie dlhých profilov (návrh)

Stav: **návrh**, nič z toho ešte nie je implementované (zadanie LuKa
2026-12-11). Implementácia neskôr, najprv simulácia. Platia pravidlá z
`plasma-table-buduce-milniky.md` (simulácia najprv, žiadne príkazy
reálnemu stroju bez potvrdenia, bezpečnosť hardvérová).

Aktualizácia 2026-12-12: časť 1 je rozpracovaná v K7 – formát Mach3
Plasma postu je odvodený z jeho kódu, interpreter ho spracuje (G71, G31,
G4 po M3, F0, G41) a testuje sa na **syntetických** programoch, ktoré
treba overiť na skutočnom výstupe z Fusionu. Podrobnosti v
`k7-interpreter.md`, časť „Dialekt Fusion 360 Mach3 Plasma“.

Stroj, s ktorým návrh počíta: plazmový stôl s pracovnou dĺžkou X
2,7 m, krokové motory 57HD4016-01 (1,8°, 2 A) s drivermi TB6600
(mikrokrok 8, 36 V), Sherman Proficut 110 bez CNC konektora (horák cez
relé, napätie oblúka neskôr cez izolovaný delič).

---

## 1. Postprocesor

### Cieľ

Unimo má fungovať so **zabudovaným plazmovým postprocesorom Fusion 360**
(napr. „Mach3 Plasma“ z knižnice Autodesku) **bez sťahovania čohokoľvek**.
Programy z neho dodá LuKo pre K7 (korpus CAM programov). Neskôr vlastný
post „Unimo“ do oficiálnej knižnice Autodesku.

### Čo vieme o výstupe Mach3 Plasma postu (overiť na programoch od LuKa)

Z verejných diskusií (nie z dokumentácie, preto len ako predpoklad):

- horák sa zapína **M3** a vypína **M5** (Mach3 plazma),
- prestávka na prepálenie môže ísť ako **G4** po M3 (podľa nastavenia
  postu),
- výška prepálenia je v knižnici nástrojov Fusionu; post má voľbu
  výstupu osi Z – v niektorých verziách je **Z vypnuté** a výška
  prepálenia 0, takže program nemusí obsahovať žiadne Z,
- THC post nerieši – rieši ho riadenie (Mach3 obrazovka / THC jednotka).

### Ako to Unimo zvládne

Interpreter z K7 už prekladá CAM dialekt (komentáre, N čísla, `%`, G40,
oblúky I/J, M30) a M3/M5 vedie cez modul horáka (výška prepálenia, Arc
OK, pierce delay, výška rezu). Pre Fusion treba zaručiť **oba režimy**:

| Program | Správanie Unimo |
| --- | --- |
| bez osi Z (Z vypnuté v poste) | M3 urobí celý cyklus z tabuľky materiálu / konfigu: TOUCH_OFF (voliteľne), výška prepálenia, Arc OK, prestávka, výška rezu; M5 vypne a zdvihne |
| so Z (prepálenie a rez v programe) | pohyby Z programu sa rešpektujú; M3 iba zapne horák a čaká na Arc OK, výšky z materiálu sa nepoužijú (voľba `program_heights: auto`, rozhodne podľa toho, či program obsahuje Z) |
| G4 po M3 | ak je prestávka z materiálu, G4 hneď po M3 sa nesčíta dvakrát (berie sa väčšia, s upozornením v CNC_CHECK) |

Kroky (patria do K7):

1. Korpus: programy od LuKa z Mach3 Plasma postu (a podľa možnosti aj
   z iných plazmových postov Fusionu) do `test/klippy/cnc_program/`.
2. `CNC_CHECK` na každom programe: neznáme príkazy, chýbajúce F, Z mimo
   pojazdu, výšky M3 (od verzie s kontrolou výšky prepálenia).
3. Zoznam odchýlok → úpravy interpretera (nie postu). Cieľ: program z
   Fusionu ide bez úprav.
4. Test v CI: každý korpusový program prejde kontrolou a simuláciou.

### Vlastný post „Unimo“ (v0.4.0-rc.8)

Súbor `studio/app/post/unimo-plasma.cps` (GPLv3, písaný od nuly podľa
verejnej dokumentácie Autodesku, bez kódu iných postov). Je v priečinku
Studia, aby sa dal stiahnuť priamo z neho a mal vždy verziu Studia.
Návod: `docs/FUSION360.md`.

**Rozhodnutie: šírku rezu (kerf) kompenzuje Fusion, nie Unimo.**

| | Fusion („In computer“) – zvolené | Unimo (G41/G42) |
| --- | --- | --- |
| Náhľad | simulácia vo Fusione ukáže skutočnú dráhu, aj priúzke miesta | vo Fusione nie je vidno |
| Rohy, malé diery, nábehy | vyrieši CAM, pozná celý tvar | jadro vidí iba pár riadkov dopredu |
| Pokračovanie po prerušení | dráha v programe = dráha horáka | treba obnoviť aj stav kompenzácie |
| Podpora | 2D Profile pre rezanie | jadro G41/G42 odmieta, bolo by treba doplniť |
| Nevýhoda | pri inej šírke rezu treba program vygenerovať znova | stačí zmeniť materiál |

Aby sa kompenzácia nespravila dvakrát alebo vôbec, post kompenzáciu
v riadení odmietne a použitú šírku zapíše do hlavičky.

**Výšky a časy** ostávajú v materiáli Unimo: M3 je celý cyklus prepálenia,
program nemá Z ani G4. Alternatíva (výšky z Fusionu) by znamenala dve
tabuľky materiálov, ktoré sa rozídu.

**Overenie:** `test/studio/fusion_post_test.mjs` spúšťa post na náhrade
jadra Autodesku (`fusion_kernel.mjs`) a porovnáva uložené programy
`test/klippy/cnc_program/fusion_unimo_*.nc`; tie isté programy spúšťa
jadro v `cnc_program_fusion*.test`. Náhrada nie je Fusion: chýba overenie
na skutočnom diele.

**Neskôr:** THC po úsekoch, spomalenie na malých dierach, komentáre
`UNIMO_PROFILE` a `UNIMO_SPLIT_OK` (časť 2), zaradenie do knižnice
Autodesku (overiť aktuálny postup).

---

## 2. Dlhé profily (dlhšie ako pracovná dĺžka stola)

Príklad: profil 6 m na stole s pracovnou dĺžkou 2,7 m.

### Zásady (zadanie LuKa)

- CAM generuje program **na celý profil**; delenie robí **Unimo**, nie
  postprocesor.
- Pri načítaní: ak program v X presahuje pracovnú dĺžku, Studio ponúkne
  **delený režim**. Typ práce (plech / profil) volí operátor pri štarte.
- Deliť **len v medzerách medzi obrysmi**, nikdy uprostred rezu; každý
  obrys celý v jednom úseku.
- **Ručný režim:** po úseku pauza s hlásením „Posuň profil o X mm“ a
  potvrdenie operátorom.
- **Automatický režim (neskôr):** podávač ako ďalšia os, rovnaké delenie,
  posun sám.
- Pred pokračovaním vždy **opätovné nájdenie polohy** (dotyk na koniec
  profilu / zarážka) a posun súradníc o **NAMERANÚ** hodnotu – nie len
  podľa krokov motora.
- Náhľad: celý profil, farebne úseky, aktuálny úsek.
- Voliteľne komentáre v programe: `; UNIMO_PROFILE type=… D=… L=…` a
  `; UNIMO_SPLIT_OK X=…`.

### Delenie programu

1. **Obrysy:** program sa rozdelí na obrysy = úsek od presunu k
   prepáleniu cez M3 až po M5 (vrátane nájazdov a výjazdov, ktoré sú
   súčasťou rezu). Každý obrys má rozsah `[xmin, xmax]` (s polomerom
   rezu / kerfom navyše, aby sa ani okraj rezu nedostal za hranicu).
   Rovnaké delenie na diely už robí náhľad v Studiu (`gcode.js`).
2. **Okno úseku:** použiteľná dĺžka `W = pracovná dĺžka − rezervy`
   (bezpečný okraj na oboch stranách, zóna upínania / podpery,
   konfigurovateľné). Úsek k pokrýva X `[s_k, s_k + W]` v súradniciach
   profilu.
3. **Hranice:** rez (hranica úseku) môže byť iba na X, ktoré **nepretína
   žiadny obrys** (medzera). Algoritmus: obrysy zoradené podľa `xmin`,
   úsek berie obrysy, kým `xmax ≤ s_k + W`; ďalší úsek začína pri
   najmenšom `xmin` zvyšných obrysov (mínus rezerva). Úseky tak nemusia
   mať rovnakú dĺžku a posun je vždy kratší alebo rovný W.
4. **Obrys dlhší ako W** sa rozdeliť nedá → program sa v delenom režime
   odmietne s hlásením, ktorý obrys a o koľko je dlhší (riešenie v CAM:
   rozdeliť obrys alebo iný postup).
5. **`; UNIMO_SPLIT_OK X=…`** (jedno alebo viac X, v súradniciach
   profilu): ak sú v programe, hranice sa smú dať **iba** na tieto
   miesta (CAM / technológ vie, kde je profil podopretý alebo kde
   nevadí spoj). Ak sa s nimi úseky nedajú poskladať, chyba s
   vysvetlením.
6. **Poradie rezov:** v rámci úseku sa zachová poradie z CAM. Úseky idú
   od začiatku profilu (strana pri nule) ďalej.
7. **Súradnice:** úsek k sa pália s posunom pracovnej nuly X o
   **nameranú** polohu začiatku úseku (pozri ďalej), program sa nemení
   – iba výber obrysov a posun nuly. Prejazdy medzi obrysmi v rámci
   úseku zostávajú, presuny do iných úsekov sa vynechajú.
8. `; UNIMO_PROFILE type=flat|rect|round D=<priemer> W=<šírka>
   H=<výška> L=<dĺžka>` – Studio z neho vezme dĺžku profilu (kontrola,
   či program nepresahuje L), typ (ponuka typu práce) a pre rúru priemer
   (os A). Bez komentára sa dĺžka odhadne z programu a operátor ju
   potvrdí.

### Ručný režim – priebeh

1. Štart: operátor zvolí „Profil“, Studio ukáže úseky v náhľade (farby),
   dĺžky posunov a celkový počet úsekov.
2. **Prvé nájdenie polohy:** dotyk na koniec profilu (plávajúca hlava zo
   strany alebo samostatný snímač na čelo profilu) alebo pevná zarážka →
   nula X profilu.
3. Úsek 1 sa vypáli.
4. Koniec úseku: horák vypnutý (M5 + kontrola), Z hore do bezpečnej
   výšky, portál do parkovacej polohy mimo profilu, **pauza** (feed hold
   stav), hlásenie: **„Posuň profil o 2 412,5 mm (v smere −X) a potvrď“**.
5. Operátor posunie profil a potvrdí v Studiu (tlačidlo, nie fyzický
   Štart počas prítomnosti v pracovnom priestore – pozri bezpečnosť).
6. **Opätovné nájdenie polohy:** dotyk na koniec profilu / referenčnú
   značku → nameraná poloha. Posun súradníc = **nameraná** hodnota
   (nie požadovaný posun). Rozdiel medzi požadovaným a nameraným
   posunom sa zobrazí; nad toleranciou (napr. 3 mm) treba potvrdenie,
   nad maximom (napr. 20 mm) sa nepokračuje.
7. Voliteľne: druhý dotyk v Y (alebo na dvoch miestach v X) → natočenie
   profilu po posune (uhol) → rotácia súradníc o nameraný uhol.
8. Ďalší úsek. Na konci hlásenie hotovo a súhrn (namerané posuny).

Stav úsekov sa ukladá (číslo úseku, namerané posuny), aby sa po výpadku
dalo pokračovať úsekom k (spolu s P7 – obnova po strate oblúka).

### Automatický režim (neskôr)

- Podávač = ďalšia os (krokový motor, valčeky alebo vozík s upínaním).
  Delenie aj priebeh rovnaký, posun robí podávač.
- Aj tu sa **vždy** po posune meria poloha (valčeky prekĺzavajú, profil
  sa naťahuje / ohýba); posun súradníc o nameranú hodnotu.
- Kontroly: snímač prítomnosti profilu, upnutie / uvoľnenie upínačov
  (vstupy), obmedzenie sily / prúdu podávača, max. čas posunu.

### Presnosť (odhad)

| Zdroj chyby | Typická veľkosť | Poznámka |
| --- | --- | --- |
| pevná mechanická zarážka | ±0,1–0,3 mm | závisí od čela profilu (rez pílou) |
| dotyk plávajúcou hlavou zboku na čelo | ±0,2–0,5 mm | hlava nie je stavaná na bočný dotyk |
| indukčný / laserový snímač čela | ±0,05–0,2 mm | odporúčané pre opakované merania |
| natočenie profilu po posune | 0,1–1 mm na 2,7 m | eliminuje druhý dotyk (uhol) |
| kroky motora (bez merania) | neznáma | prekĺznutie, vôľa – preto sa meria |

Dosiahnuteľné na spoji úsekov: **±0,3–0,5 mm** v ručnom režime so
zarážkou alebo snímačom, **±0,2–0,3 mm** s dvoma dotykmi (poloha + uhol).
Šírka rezu plazmy a jej rozptyl (rádovo ±0,3–0,5 mm) je porovnateľná,
takže spoj nebude viditeľne horší ako ostatné rezy. Presnosť samotného
stola (mikrokrok 8 pri 1,8° = 1 600 krokov/ot.) nie je obmedzením.

### Overenie spoja úsekov

- Softvér: namerané vs. požadované posuny v súhrne, tolerancie (viď
  vyššie), varovanie pri veľkom rozdiele.
- Skúšobný rez: program s obrysom tesne pred a tesne za hranicou úseku
  (napr. dve diery s presne známou roztečou cez hranicu) → zmerať
  rozteč posuvným meradlom. Test patrí do uvedenia stroja do prevádzky.
- Voliteľná značka: na konci úseku sa vypáli / vyznačí krátka značka na
  známom X za hranicou, po posune sa na ňu dotykom / laserovým
  ukazovátkom (P5) skontroluje poloha.

### Bezpečnosť

- Počas pauzy na posun: horák vypnutý (relé), kontrola, že Arc OK nie je
  aktívne; opätovné zapnutie horáka až po potvrdení a nájdení polohy.
- **Hardvérový E-stop a vypnutie relé horáka** ostávajú nezávislé od
  softvéru; potvrdenie v Studiu nie je bezpečnostná funkcia.
- Pri ručnom posune je operátor v pracovnom priestore: portál v
  parkovacej polohe, motory držia (alebo voliteľne vypnuté – stratí sa
  poloha, potom nové hľadanie referencie), pohyb až po potvrdení mimo
  priestoru.
- Automatický podávač: ochranný kryt / svetelná závora alebo
  dvojručné ovládanie podľa posúdenia rizík (pri priemyselnom nasadení
  CE, smernica o strojových zariadeniach).
- Podpera profilu mimo stola (valčekové stojany), aby sa profil pri
  posune neprehol a odpálené kusy nespadli na operátora.

### Hardvér: 8 motorov a rozšírenie

Motory: **X1, X2, Y, Z, A, podávač, 2× náklon úkosovej hlavy = 8**.

- Manta M8P v2 má 8 slotov – pri všetkých funkciách naraz **nezostane
  rezerva**. Kroky a smer pre externé drivery TB6600 sa vyvedú zo slotov
  (adaptér / svorky STEP, DIR, EN), drivery TB6600 sú optočlenované (5 V
  vstupy – overiť úroveň 3,3 V výstupov Manty, prípadne prevodník).
- Rozšírenie **druhou doskou cez USB alebo CAN** (multi-MCU v jadre):
  na hlavnej doske ostanú osi, ktoré sa pohybujú spolu (X1, X2, Y, Z),
  na druhú dosku pôjdu podávač a neskôr náklony / A. Synchronizácia
  hodín medzi MCU je v jadre; os s homingom cez dve dosky treba overiť.
- Extra osi v G-kóde: jadro (Klipper od 2025) vie cez
  `MANUAL_STEPPER … GCODE_AXIS=<písmeno>` pridať os do G0/G1; pre CNC
  režim je cieľ A v polohe XYZABC v CncToolHead (P9). Podávač stačí ako
  samostatná os (nemusí sa hýbať súčasne s rezom).

### Otvorené otázky

| Téma | Otázka |
| --- | --- |
| CAM pre rúry | **Rozvinutie rezov na rúru s osou A:** Fusion 360 to pre plazmu dobre nevie; SheetCAM má platený doplnok pre rotačnú os (podľa diskusií „obalí“ rozvinutý výkres okolo rúry a dopočíta uhol z priemeru). Ktorý CAM použiť, alebo vlastný „wrap“ v Unimo (program pre plech X/Y → X/A podľa priemeru)? |
| Snímač čela profilu | zarážka, indukčný alebo laserový snímač, umiestnenie |
| Rezervy | bezpečný okraj a zóna upínania na stole (mm) |
| Podávač | konštrukcia (valčeky / vozík), upínanie, snímače |
| Typy profilov | ktoré profily sa pália najčastejšie (jakel, U, L, rúra) a rozmery |
| Druhá doska | ktorá (Manta / EBB / iná) a cez USB alebo CAN |

### Zdroje (diskusie, nie oficiálna dokumentácia)

- [Post Processor for Mach 3 Plasma Table (Autodesk fórum)](https://forums.autodesk.com/t5/hsm-post-processor-forum/post-processor-for-mach-3-plasma-table/m-p/7140136)
- [THC height issue in fusion 360 (Autodesk fórum)](https://forums.autodesk.com/t5/hsm-post-processor-forum/thc-height-issue-in-fusion-360/m-p/9218342)
- [Mach 3 plasma post processor (Autodesk fórum)](https://forums.autodesk.com/t5/fusion-360-computer-aided/mach-3-plasma-post-processor/td-p/7285614)
- [QTPlasmaC with fourth axis – rotary (LinuxCNC fórum, SheetCAM rotary)](https://www.forum.linuxcnc.org/plasmac/49293-qtplasmac-with-fourth-axis-rotary?start=10)
- [Tube Cutting (PlasmaSpider)](https://plasmaspider.com/viewtopic.php?p=17288)
- [MANUAL_STEPPER a extra osi (Klipper fórum)](https://klipper.discourse.group/t/manual-stepper-sync-and-force-move-behavior-issue-in-latest/24691)
