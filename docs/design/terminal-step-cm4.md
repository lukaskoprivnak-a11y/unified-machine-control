# Návrh: režim „terminál“, prevod STEP → 2D, presun riadenia na CM4

Stav: **iba návrh** (2026-12-21), nič z toho nie je implementované. Rozhodnutia o poradí robí LuKo.

## Zhrnutie a odporúčané poradie

| # | Téma | Riziko | Závislosti | Odporúčanie zaradenia |
|---|------|--------|-----------|------------------------|
| a | Režim inštalácie „terminál“ (kiosk na x86 PC) | nízke | iba Studio a sieť | **ako prvé**, hneď po stabilnom vydaní s Históriou (verzia 0.5.0) |
| b | Prevodová služba STEP → 2D | stredné (nová závislosť OpenCascade, kvalita rozvinutia) | a) nepotrebuje, ale terminál je prirodzené miesto | **po a)**, v dvoch etapách (rovinná plocha, potom rozvinutie plechu), verzia 0.6.0 |
| c) | Presun riadenia z Pi 4 + UART na CM4 v Mante | vyššie (bootloader, nahrávanie firmvéru, zmena komunikácie) | skúška na reálnej doske, zálohy | **až po prvom úspešnom teste na reálnej doske** (míľnik 1), ako samostatné servisné okno, nie spolu so softvérovým vydaním |

Dôvod poradia: a) je nezávislé od stroja a dá sa kedykoľvek vrátiť späť. b) je užitočné pre každodennú prácu na plazme, ale
je to samostatná služba, ktorú nič iné nepotrebuje. c) mení spôsob komunikácie s MCU a vyžaduje zásah do dosky, preto až keď
je celé riadenie odskúšané na Pi 4 a jeho stav sa dá porovnať.

## a) Režim inštalácie „terminál“

**Cieľ:** Debian na x86 PC (HP dc7900, Core 2 Duo E8400, eGalax dotyk) ako obrazovka a ovládanie jednej alebo viacerých
riadiacich jednotiek. Bez jadra (klippy), bez firmvéru, bez Moonrakeru.

**Architektúra:** terminál zobrazuje Studio, ktoré **servíruje riadiaca jednotka** (`http://<jednotka>:8084/studio/`).
Verzia Studia a API sú tak vždy rovnaké (žiadny rozdiel verzií medzi terminálom a jednotkou) a aktualizácia jednotky
aktualizuje aj to, čo terminál ukazuje.

**Inštalácia:** `scripts/install-unimo.sh --role terminal --unit <adresa>` (nový prepínač, ostatné roly sa nemenia):
- balíky: Xorg (alebo `cage` ak GMA 4500 zvládne Wayland), `openbox`, `chromium`, `unclutter`, `xinput-calibrator`,
- automatické prihlásenie používateľa terminálu a spustenie kiosku (existujúci kiosk skript + root helper, rovnaká logika
  ako na Pi),
- zákaz uspávania obrazovky, skrytý kurzor, reštart prehliadača po páde,
- **stránka „Jednotka nedostupná“** (lokálny súbor), keď adresa neodpovedá. Opakuje pripojenie a po obnove sa vráti do Studia,
- Plymouth úvodná obrazovka (znova použitá `install-plymouth.sh`),
- dotyk eGalax: ovládač `usbtouchscreen`/`hid-multitouch`, kalibrácia cez `xinput_calibrator`, uložená do
  `/etc/X11/xorg.conf.d/99-calibration.conf`,
- aktualizácie OS terminálu cez `unattended-upgrades` (iba bezpečnostné), terminál sa nemusí aktualizovať s jednotkou.

**Odporúčaný hardvér a obmedzenia dc7900:**
- Core 2 Duo E8400 má SSE4.1, súčasný Chromium na ňom beží, ale pomaly. **Min. 4 GB RAM** (DDR2, strop 8 GB) a **SSD** namiesto
  disku. Grafika Intel GMA 4500 nemá akceleráciu pre všetko, preto Studio na termináli zapnúť v režime `no-blur`
  (už existuje, bez rozostrenia), aby sa nešetrilo GPU. Rozlíšenie 1280×1024 sedí s kioskom.
- Skúška pred nasadením: otvoriť Prípravu s veľkým rozložením (canvas), kartu História s 5000 záznamami a plynulosť
  posúvania. Ak nestačí, **náhrada: mini PC s Intel N100** (cca 130 €, tichý, bez ventilátora, ~7 W). Odporúčam to aj pre
  trvalé nasadenie v dielni: dc7900 má ventilátor, ktorý zbiera prach a spotrebuje 40–65 W.
- Terminál **nie je bezpečnostný prvok**. Tlačidlo E-STOP v obrazovke je softvérové, pravý E-STOP ostáva hardvérový (nezmenené).

**Prihlásenie:** terminál sa hlási rovnako ako akýkoľvek prehliadač (používatelia jednotky). Kiosk môže mať predvoleného
používateľa Operátor, správca sa prihlási na požiadanie.

**Testy:** skript overí rolu v suchom behu (bez inštalácie balíkov), kontrola, že rola terminál nespustí `klipper` ani
`moonraker` služby a že root kroky idú iba cez root helper.

## b) Prevodová služba STEP → 2D

**Cieľ:** vybrať rovinnú plochu z 3D modelu (STEP), z nej vyrobiť obrys s dierami (alebo rozvinúť plech) a vložiť ako diel do
Prípravy (rovnaká cesta ako DXF a Tvary).

**Architektúra:** samostatná malá služba `unimo-convert` (Python, OpenCascade cez `cadquery-ocp` alebo `pythonocc-core`),
HTTP API na lokálnej sieti:
- `POST /convert` (STEP súbor, voliteľne `face` index) → zoznam rovinných plôch s náhľadom, potom výber → JSON obrysu
  (polyline a oblúky, diery) v mm a hrúbka plechu,
- `GET /health` → verzia a stav.
- Beží na termináli, na riadiacej jednotke, alebo na inom PC či serveri v sieti. Adresa sa nastaví v Studiu
  (Nastavenie → Prevod STEP), predvolene prázdna.
- **Ak služba nie je dostupná**, import STEP je vypnutý s vysvetlením („Prevodová služba nie je nastavená/nedostupná“),
  všetko ostatné funguje. Kontrola `GET /health` pri otvorení Prípravy, výsledok sa nechá v pamäti na 60 s.

**Etapy:**
1. **Rovinná plocha** (plech vyrezaný z dosky): nájdenie rovinných plôch, výber plochy, obrys + diery, hrúbka = rozmer
   kolmo na plochu. Spoľahlivé, malé.
2. **Rozvinutie plechu s ohybmi**: rozvinutie cez faktor K, rozpoznanie ohybov z valcových plôch. Nespoľahlivé pri zložitých
   tvaroch, preto ako samostatná etapa s upozornením a kontrolou náhľadu používateľom.

**Bezpečnosť a prevádzka:** limit veľkosti súboru a času prevodu, spracovanie v oddelenom procese, `systemd` hardening
(`ProtectSystem`, `PrivateTmp`, bez prístupu do domovského priečinka), prístup tokenom v sieti, žiadne ukladanie nahraných
súborov po prevode. Licencia: OpenCascade je LGPL 2.1 s výnimkou, so službou ako samostatným procesom je to zlučiteľné s GPL v3.

**Výkon:** prevod jednoduchého plechu trvá na dc7900 jednotky sekúnd, veľké zostavy desiatky sekúnd. Ak to nestačí, služba sa
presunie na rýchlejší PC bez zmeny Studia (len adresa).

**Alternatíva:** spustiť FreeCAD bez okna. Zahodené, lebo je to veľká závislosť s pomalým štartom a menej stabilným API.

## c) Presun riadenia z Pi 4 + UART na CM4 v Mante

**Súčasný stav:** Pi 4 a Manta M8P komunikujú cez UART. **Cieľ:** CM4 priamo v Mante, komunikácia cez USB (rýchlejšia a
spoľahlivejšia, hlavné MCU je pre CM4 zamýšľané cez USB), firmvér s offsetom 128 KiB po obnovení bootloadera BTT.

**Plán v krokoch (každý sa overí a až potom nasleduje ďalší):**
1. Záloha: obraz karty Pi 4, `machine.cfg`, databáza (História a Studio), zoznam verzií.
2. Príprava CM4 na stole (mimo stroja): rovnaká inštalácia Unimo, rovnaký konfig, simulácia prejde.
3. Obnova bootloadera BTT na Mante (potrebné, ak bol prepísaný): ide o nahrávanie do pripojenej dosky, preto **iba po
   výslovnom potvrdení LuKa v danom momente** (pravidlo projektu).
4. Prebudovanie firmvéru s offsetom 128 KiB a USB (`make menuconfig`: bootloader 128 KiB, komunikácia USB), nahratie
   po potvrdení.
5. Zmena v konfigu `[mcu]` zo `serial:` UART na `serial:` USB, test bez pohybu (iba čítanie vstupov, E-STOP hardvérový).
6. Pohybový test najprv bez nástroja a bez výkonu, potom s plazmou, vždy s LuKom pri stroji.

**Riziká:** pokazený bootloader sa dá obnoviť iba DFU/prepojkou, dočasne nefunguje stroj, preto Pi 4 + UART ostáva
**ako záložná cesta** (konfig sa drží v dvoch variantoch), kým CM4 neprejde týždňom bežnej prevádzky.
Nezmiešať s vydaním softvéru: najprv stabilné vydanie, potom servisné okno.

## Otvorené otázky pre LuKa
1. Zostane terminál s dc7900, alebo kúpiť N100 mini PC (odporúčam pre trvalé nasadenie)?
2. Kde má bežať prevodová služba STEP (terminál, jednotka, iný PC)? Odporúčam najprv na termináli, kým sa neukáže, že je pomalý.
3. Chceš rozvinutie plechu s ohybmi hneď, alebo stačí rovinná plocha (etapa 1)?
4. Máme bootloader BTT na Mante zálohovaný? Ak nie, zálohovať pred akoukoľvek zmenou.
