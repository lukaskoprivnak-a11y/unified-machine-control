# CLAUDE.md – Unimo (pracovný názov) – univerzálny riadiaci systém (CNC / 3D tlač / robot)

## Komunikácia
- S používateľom (LuKo) komunikuj **vždy po slovensky** – v termináli, vo vláknach aj v dokumentácii v `docs/`.
- **Kód, názvy premenných, komentáre v kóde a commit správy po anglicky** (projekt má byť open-source).
- Odpovedaj stručne a vecne. Pri väčších zmenach najprv krátko popíš plán.

## Komunikácia s LuKom (LuKo, 2026-12-24, platí trvalo)
LuKo nesmie zbytočne čakať. Správy idú do hlavného chatu projektu (cez koordinátora, `send_message` na `@parent`).
1. **Hneď po nasadení na VM** napíš správu, ktorá začína presne „HOTOVO: vX.Y.Z-rc je na VM, môžeš testovať“, a pod ňu krátky zoznam testov.
2. **Ak na LuKa čakáš alebo si zaseknutý**, napíš hneď „ČAKÁM NA TEBA: …“ a čo potrebuješ.
3. **Zoznam úloh (checklist) aktualizuj pred každou záverečnou správou.** Hotová práca nesmie ostať ako rozpracovaná.
4. **Pri práci dlhšej ako hodinu** pošli každú hodinu jednu vetu: čo robíš a čo ostáva.
5. **Upozornenie na telefón a iPad** pošli priamo z `cnc` nástrojom `PushNotification` pri KAŽDEJ správe „HOTOVO:“ a „ČAKÁM NA TEBA:“ (text pod 200 znakov, začína týmto slovom), aj keď sa zdá, že LuKo je v chate. Upozornenie z hlavného chatu (koordinátor) nestačí a nemusí prísť. Správu nikdy nezadržuj preto, že je preč. Ak nástroj odpovie chybou alebo nie je dostupný, napíš LuKovi presne prečo.

## Cieľ projektu
Open-source univerzálny riadiaci systém pre stroje: 3D tlačiarne, CNC frézy, plazmu, laser,
neskôr robotické ramená a celé výrobné linky (podávanie, pálenie, zváranie).
**Jeden firmvér na dosky, jedno jadro, jeden konfig, jedno rozhranie.**

Základom je **fork Klippera (GPL-3)**. LinuxCNC slúži iba ako vzor CNC logiky – **jeho kód nepreberať** (licencia).

## NÁZOV A ZNAČKA
- Pracovný (testovací) názov systému: **Unimo** (UNIfied MOtion). Názov je **dočasný** – pred verejným vydaním sa pravdepodobne zmení.
- Schéma názvov častí:
  - **Unimo Core** – jadro (fork Klippera: `klippy/` + MCU firmvér `src/`)
  - **Unimo Link** – API server (budúci fork Moonrakeru)
  - **Unimo Studio** – webové rozhranie (budúci fork / nové UI na základe Mainsailu)
- **Názov musí byť ľahko zameniteľný:** nikdy ho nepíš natvrdo po celom kóde. Drž ho na **jednom mieste** (napr. konštanta / konfigurácia značky `branding` – názov, krátky názov, logo, URL) a všade inde ho načítavaj odtiaľ. Rovnako logá a ikony drž v jednom priečinku (napr. `branding/`).
- **Čo premenovať na Unimo (viditeľné pre používateľa):** názov produktu, inštalátor, systemd služby, príkazy/CLI, titulok a logo webového rozhrania, dokumentácia pre používateľov.
- **Čo NEpremenovávať:** vnútornú štruktúru kódu Klippera / Moonrakeru / Mainsailu (napr. priečinok `klippy/`, názvy Python modulov) – kvôli preberaniu opráv z upstreamu. Výnimku navrhni a odôvodni.
- **Inštalátor a hlavné rozhranie** nemusia spomínať Klipper, Moonraker ani Mainsail. Zmienky však musia zostať v zdrojových súboroch (hlavičky), v `COPYING`/licenciách, v `README.md` (sekcia „Based on“) a na obrazovke **„O aplikácii / Licencie“** (pozri nižšie).
- **Logá a názvy Klipper, Moonraker, Mainsail** nikdy nepoužívaj ako súčasť značky Unimo; pôvodné logá Mainsailu vo forku úplne nahraď.

## LICENCIA – povinné pravidlá (GPL v3)
Projekt je odvodený od Klippera, ktorý je pod licenciou **GNU GPL v3 (alebo novšou)**. Celý tento repozitár preto zostáva pod **GPL v3**.

- **Nikdy nemaž ani neupravuj** súbor `COPYING` ani pôvodné copyright hlavičky v súboroch Klippera (autori Klippera musia zostať uvedení).
- **Pri úprave existujúceho súboru** Klippera ponechaj pôvodnú hlavičku a pridaj pod ňu riadok, napr.:
  `# Modified 2026 by Lukáš Koprivňák – <stručne čo sa zmenilo>`
- **Každý nový súbor** začni hlavičkou s copyrightom a licenciou, napr. (Python):
  ```
  # <stručný popis modulu>
  #
  # Copyright (C) 2026  Lukáš Koprivňák
  #
  # This file may be distributed under the terms of the GNU GPLv3 license.
  ```
  (v C súboroch rovnaký text v komentári `//`).
- **Nepreberaj kód s nekompatibilnou licenciou.** Kód z iných projektov smieš použiť len vtedy, ak je jeho licencia kompatibilná s GPL v3 (napr. GPL v3, LGPL, MIT, BSD, Apache 2.0) – a vždy uveď zdroj a pôvodnú licenciu v hlavičke súboru. Pri pochybnosti sa najprv opýtaj.
  - **LinuxCNC kód nepreberať** – iba vzor logiky, písať vlastnými slovami.
  - Kód z Mainsail, Fluidd, Moonraker, gSender je GPL v3 – použiť sa dá, ale so zachovaním hlavičiek a zdroja.
- **Názov „Klipper“** nepoužívaj ako meno tohto projektu, binárok, balíkov ani v UI tak, aby to vzbudzovalo dojem oficiálneho produktu alebo podpory autorov Klippera. Povolená je len formulácia typu „založené na Klipperi“ (based on Klipper) v dokumentácii.
- `README.md` musí obsahovať: že Unimo je fork / založený na Klipperi (s odkazom na https://github.com/Klipper3d/klipper), licenciu GPL v3 a vyznačenie, že ide o nezávislý projekt.
- **Žiadny uzavretý (closed-source) kód** v tomto repozitári. Ak by vznikla potreba uzavretej časti (napr. samostatné rozhranie komunikujúce len cez API), **nerob ju v tomto repozitári** a najprv sa opýtaj – rozhoduje o tom LuKo, prípadne po konzultácii s právnikom.
- **Príspevky od iných ľudí:** neprijímaj cudzie pull requesty ani kód bez výslovného súhlasu LuKa (kvôli prípadnej budúcej CLA / duálnej licencii).
- Pri vytváraní vydaní (release) vždy prilož zdrojový kód a licenciu.
- **Obrazovka „O aplikácii / Licencie“** je povinná v každom používateľskom rozhraní (Unimo Studio, mobilná aplikácia): zoznam použitých projektov (Klipper, Moonraker, Mainsail a ďalšie), ich autori, licencia GPL v3 (s textom alebo odkazom), upozornenie, že softvér je bez záruky, a odkaz na zdrojový kód Unimo. (GPL v3 vyžaduje pri interaktívnych programoch „primerané právne upozornenia“.)

## Architektúra (štýl Klipper)
- **MCU firmvér** (`src/`): univerzálny, písaný pre rodiny čipov (STM32, RP2040, ESP32). Konkrétna doska = pin mapa v konfigu.
- **Jadro na hostiteľovi** (`klippy/`): Python. Plánovač pohybu v dvoch režimoch:
  - tlač: dlhá fronta pohybov,
  - CNC: krátka, okamžite prerušiteľná fronta (feed hold, override posuvu/otáčok, jog).
- **Kinematika** ako vymeniteľný modul (cartesian, corexy, delta, neskôr `arm6`). Poloha **XYZABC** sa počíta od začiatku.
- **Multi-MCU** (USB, CAN) – hlavná doska + hlavové/IO dosky.
- **Konfig** v textovom súbore `machine.cfg` (starý názov `printer.cfg` prevedie `scripts/migrate-unimo.sh`), nová sekcia:
  ```
  [machine]
  type: printer | mill | plasma | laser
  kinematics: cartesian | corexy | delta | arm6
  ```
- **Moduly procesov** (`klippy/extras/`): tlač; frézovanie (G54–G59, G43, sondovanie, vreteno); plazma (THC, arc OK, pierce delay); laser; neskôr zváranie.
- **API** ako Moonraker, **webové rozhranie** v štýle Mainsail + gSender (prispôsobí sa typu stroja), neskôr mobilná aplikácia.
- **Hardvérová vrstva**: BTT dosky, step/dir na externé servá / closed-loop motory, neskôr EtherCAT.

## Zásady pre kód
- Nové funkcie dávaj prednostne do **samostatných modulov** (`klippy/extras/…`, nové triedy, napr. `CncToolHead`) namiesto prepisovania jadra Klippera – kvôli zlučovaniu zmien z upstreamu.
- Keď je zásah do jadra nevyhnutný, drž ho malý a zdokumentuj v `docs/` prečo.
- Ku každej novej funkcii pridaj testy (`test/`) a ukážkový konfig (`config/`).
- Pravidelne synchronizuj s upstreamom: `git fetch --no-tags upstream && git merge upstream/master` (len na vyžiadanie). **Vždy `--no-tags`**: upstream tagy Klippera (v0.x.0) by kolidovali s verziami Unimo; zdedené boli zmazané 2026-12-19 (zoznam v `fluidnc-zaloha/klipper-tags-deleted-20261219.txt`). Tiež `git remote set-url --push upstream no_push` a `git config remote.upstream.tagOpt --no-tags`.

## Git
- Predvolená vetva GitHubu je `main` (Unimo, vydania sa značkujú z nej). Vetva `master` = zrkadlo upstreamu Klippera, nemazať. **Vývoj na vlastných vetvách** (napr. `feature/cnc-mode`), zlučovanie cez pull request.
- Verzie: PATCH (0.3.x) iba opravy chýb, MINOR (0.x.0) nové funkcie alebo zmeny UI, 1.0.0 až keď LuKo povie, že stroj reže v ostrej výrobe. Kandidáti majú príponu `-rc` bez čísla (`vX.Y.Z-rc`), pozri „Číslovanie verzií“. Poznámky vydania SK + EN s riadkom „Vyžaduje nový firmvér dosky: áno/nie“ / „Requires new board firmware: yes/no“ (zistí `scripts/fw-changed.sh <predošlý-tag> <nový-tag>`), `unimo-studio.zip` ako PRVÝ asset, licencia `unimo-studio_LICENSE-GPLv3.txt`.
- **CI pravidlo (LuKo, trvalé):** po KAŽDOM pushi `gh run watch <id> --exit-status` a čakať na výsledok; na začiatku úlohy `gh run list --limit 10`. Pri zlyhaní hneď zistiť príčinu z logu (`gh run view <id> --log-failed`), opraviť (nestabilný test natrvalo, nie len re-run) a LuKovi stručne napísať, čo to bolo. **Nikdy nehlásiť hotovo ani nevydávať pri červenom CI.**
- **Prehliadačové testy čakajú na stav, nie na čas (LuKo, 2026-12-24, platí trvalo):** žiadne pevné pauzy (`waitForTimeout`, `setTimeout`) ako synchronizácia. Každá stránka testu sa vytvára cez `calm(...)` (`test/studio/browser/studio_page.mjs`): každá akcia počká, kým stránka nemá nič ďalšie na práci; na výsledok sa čaká cez `waitForSelector` / `waitForFunction`. Pauza je povolená len tam, kde sa testuje skutočný čas, s komentárom `real-time:`; stráži to `test/studio/browser_waits_test.mjs`. Nové prehliadačové testy spusti pod záťažou CPU (4 slučky `while :; do :; done`), kým nie je 0 zlyhaní.
- **Pred každým pushom (LuKo, 2026-12-21):** spustiť lokálne `scripts/ci-local.sh` (whitespace, import a CNC testy jadra aj v Pythone 2, testy jadra, regresia tlače, python a node testy, test v prehliadači). Nepushovať, kým neskončí „ALL OK“.
- **Kam sa pushuje:** predvolená vetva je `main`; kým sa používa aj `feature/cnc-mode`, pushuj na obe naraz: `git push origin HEAD:main HEAD:feature/cnc-mode`. CI beží na oboch a čaká sa na oba behy. Tag vydania sa robí z commitu, ktorý je na `main`.
- Commit správy po anglicky, krátke a výstižné (napr. `cnc: add feed hold to motion queue`).
- **Nikdy** nerob `git push --force` na `master` ani nemaž vetvy bez výslovného súhlasu.

## Prostredie
- Vývojový počítač **`cnc`**: Debian 13 (VM v Proxmoxe), používateľ `luko`, projekty v `/home/luko/projekty`.
- VM je testovacia, má snapshoty – v rámci `/home/luko/projekty` pracuj samostatne.
- Toolchain: `gcc-arm-none-eabi`, `build-essential`, `python3` + `venv`, `dfu-util`, `nodejs`/`npm`, `git`, `gh`.
- Kompilácia firmvéru: `make menuconfig` → `make` → výstup v `out/klipper.bin`.

## Postup zmien a vydávania (LuKo, 2026-12-21, platí trvalo)
- **Zmeny sa nasadzujú iba na VM Studio** (`http://192.168.1.170:8084/studio/`) ako testovacie verzie `vX.Y.Z-rc`. Na GitHube sa vydávajú **výhradne ako Pre-release** (`--prerelease`), aby ich Pi bez zapnutých testovacích verzií neponúkalo. Overiť: `gh release view <tag> --json isPrerelease`.
- **Po každom nasadení na VM** pošli LuKovi stručný zoznam, čo testovať (po slovensky, konkrétne kroky v UI).
- **Stabilnú verziu (Latest) vydaj až na LuKovo výslovné „schvaľujem“.** Stabilná verzia zahrnie všetky zmeny od poslednej stabilnej (všetky -rc medzitým). Bez „schvaľujem“ nikdy nevydávaj ako Latest ani nepovyšuj rc na stabilnú.
- **Jedna rozpracovaná verzia (LuKo, 2026-12-22, platí trvalo):** Vždy je len jedna rozpracovaná verzia. Na VM je `vX.Y.Z-rc` a po LuKovom „schvaľujem“ vyjde presne tá istá ako stabilná `vX.Y.Z` pre Raspberry, bez zmien v kóde.
  - Opravy idú do rozpracovanej verzie. Samostatnú opravnú verziu urob len pri vážnej bezpečnostnej chybe na skutočnom stroji a najprv sa LuKa opýtaj.
  - Novú verziu začni, až keď je predošlá vydaná.
- **Číslovanie verzií (LuKo, 2026-12-24, platí trvalo od 0.7.1):** Už žiadne `-rc.1`, `-rc.2`. VM dostane tag `vX.Y.Z-rc` (napr. `v0.7.1-rc`); Raspberry presne ten istý kód ako stabilnú `X.Y.Z` po „schvaľujem“. Každá ďalšia verzia na VM zvýši posledné číslo aj pri oprave (0.7.1-rc, 0.7.2-rc …); čísla na Raspberry sa smú preskočiť. Verzia 0.7.0 sa nevydáva ako stabilná, nasleduje 0.7.1-rc. Význam: 0.8.0 = plne pripravené rezanie profilov, 0.9.0 = ovládanie posuvného stola, 1.0.0 = finálna. Poradie: `0.7.0-rc.3 < 0.7.1-rc < 0.7.1 < 0.7.2-rc`; stabilný kanál `-rc` nikdy neponúka (testy `test_releases.py`, `updates_version_test.mjs`).
- CI pravidlá (nižšie v časti Git) platia ako doteraz.

- **ROADMAP.md (LuKo, 2026-12-21, platí trvalo):** plán prác v koreni repozitára (po slovensky). Pri KAŽDOM vydaní (aj rc) a pri zmene plánu ho aktualizuj: odškrtni hotové, doplň novú verziu a dátum. Vydanie bez aktualizovaného ROADMAP.md nie je hotové.

## Testovacia inštancia na VM (Studio :8084) – po KAŽDOM vydaní
- `http://192.168.1.170:8084/studio/` je vždy posledný release (Unimo Core v simulácii: plazmový stôl Manta M8P v2, simulovaná MCU, bez reálnej dosky). Starý FluidNC profil „board“ (Doberman) je zálohovaný v `/home/luko/projekty/fluidnc-zaloha/studio-8084-*` a čaká na Cascade/Doberman.
- Po každom vydaní (tag + release) spusti **jeden príkaz**: `scripts/update-vm-studio.sh` (default `latest`, alebo `<tag>`; `rollback` = späť na predošlý tag, `status|start|stop`). Skript urobí git fetch tagu, worktree `~/unimo-vm-src`, build simulovanej MCU, Studio z `build-studio-release.sh` do `~/unimo-vm-studio` (predošlé v `.prev`), štart a overenie (verzia Studia, verzia Core, stav ready).
- Potom over v prehliadači (headless, screenshot): správny dizajn, karta Príprava, verzia v Nastavenie → O programe (riadok „Verzia“; vo vydaniach pred v0.2.11-rc je verzia v Nastavenie → Aktualizácie). Napíš LuKovi výsledok.
- Nikdy nezapisuj na reálne dosky ani nehýb strojom z tejto inštancie. Dáta inštancie: `~/unimo-vm-data` (používatelia, história).

## BEZPEČNOSŤ – povinné pravidlá
- **Root kroky aktualizácie** idú len cez `scripts/unimo-root-helper` (pevné podpríkazy, sudoers pravidlo bez `NOPASSWD: ALL`), pozri `docs/design/aktualizacie.md`. Inštalátor v režime aktualizácie nesmie volať holé `sudo`; test `test/update/update_nosudo_test.sh` to stráži.
- **Nikdy nenahrávaj firmvér do pripojenej dosky** (`make flash`, `dfu-util`, kopírovanie na SD) **bez výslovného potvrdenia** od LuKa v danom momente.
- **Nikdy neposielaj pohybové ani výkonové príkazy reálnemu stroju** (G-kód, zapnutie vretena, plazmy, lasera, ohrevu) bez výslovného potvrdenia. Pripojený stroj sa môže fyzicky pohnúť a spôsobiť úraz alebo škodu.
- E-stop a bezpečnostné funkcie musia byť vždy **hardvérové, nezávislé od softvéru**. Softvér ich nesmie obchádzať ani nahrádzať.
- Pred mazaním súborov **mimo** `/home/luko/projekty` sa opýtaj.
- Žiadne heslá, tokeny ani kľúče do repozitára.

## Hardvér používateľa (kontext)
- **BTT Manta M8P v2** (STM32H723, 8 slotov, CAN) + Raspberry Pi CM4 (BTT CB1 ako rezerva) – hlavná testovacia doska.
- **CNC plazmový stôl** (komerčná výroba dielov), teraz riadený doskou **Doberman ESP32 (FluidNC)**.
- Plánovaná **CNC frézka cca 1000 × 600 mm**.
- **Voron Tridex** (Trident + viac StealthBurner hláv na CAN doskách).
- Neskôr **6-osové robotické rameno** (Arctos / AR4) – plazma a zváranie.

## Míľniky
1. **CNC režim na portáli** – feed hold, override, jog, G54, sondovanie (test na plazme/fréze s Mantou M8P).
2. **Plazma modul** – THC, arc OK, pierce delay.
3. **Jednotné webové rozhranie.**
4. **Mobilná aplikácia.**
5. **Robotické rameno** – inverzná kinematika, TCP, singularity, limity kĺbov.
6. **Robotická bunka**, potom **linka**.

## Dokumentácia
- Návrhy a rozhodnutia ukladaj do `docs/design/` po slovensky (napr. `docs/design/cnc-planner.md`).
- Pri každom väčšom rozhodnutí zapíš: čo sa rozhodlo, prečo, aké boli alternatívy.
