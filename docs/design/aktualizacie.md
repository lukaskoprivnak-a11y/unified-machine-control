# Aktualizácie zo Studia

Rozhodnutie (2026-12-20, LuKo): aktualizácie sa robia iba cez Unimo Studio
(Nastavenie → Aktualizácie), bez príkazového riadka.

## Ako to funguje

- Komponent API `link/components/unimo_update.py` číta vydania z GitHubu
  (`/server/unimo_update/status`), ponúka len novšie verzie a kandidátov
  `-rc` iba pri zapnutom „Testovacie verzie“ (Nastavenie → Všeobecné).
- `start` a `rollback` môže iba Správca (`studio_access`), a nie počas
  behu programu ani pohybu osi (kontrola `print_stats` a `motion_report`).
- Prácu robí odpojený skript (`scripts/unimo-update.sh`, na teste VM
  `scripts/vm-update-runner.sh`), lebo reštartuje aj API server, z ktorého
  bol spustený. Priebeh (riadky `PROGRESS n text`) a výsledok ukladá do
  `<data>/unimo_update/state.json`, Studio ich číta každé 2 s a prežije
  reštart služieb.
- Postup: záloha konfigurácie (Studio: zip + databáza, skript:
  `update-backups/<čas>-<verzia>/config.tgz`), stiahnutie tagu, inštalátor
  `install-unimo.sh --no-kiosk` (idempotentný, migrácia `printer.cfg` →
  `machine.cfg` so zálohou a `UNDO.sh`), kontrola, že jadro je `ready`.
- „Vrátiť na predošlú verziu“: `UNDO.sh` poslednej migrácie, checkout
  predošlého tagu, inštalátor.
- Kiosk: nastavenia monitora sa pri aktualizácii nemenia. Nainštalovanému
  kiosku sa prepíše iba obalový skript a kiosk sa reštartuje; kiosk
  odstránený cez `install-kiosk.sh --remove` aktualizácia nevráti.
- Firmvér dosky sa z aktualizácie nikdy nenahráva.

## Alternatívy

- `update_manager` Moonrakeru: aktualizuje iba súbory Studia (zip), nie
  jadro ani konfig, preto na celé Unimo nestačí. Od v0.6.0 sa už
  nepoužíva a jeho položka sa z `moonraker.conf` odstráni.
- Spúšťať inštalátor bez zálohy a rollbacku: zamietnuté.

## Obmedzenia

- Verzie do v0.3.0 aktualizátor nemajú: prvý prechod na verziu s
  aktualizátorom je potrebné urobiť raz príkazom.
- Inštalácia s backendom FluidNC sa z rozhrania neaktualizuje.

## Skúšobná verzia

v0.3.1-rc.3 existuje iba na test aktualizácie zo Studia (rc.2 → rc.3 → späť).

## Root kroky pri aktualizácii (v0.3.3)

**Problém.** Aktualizácia z UI beží bez terminálu, takže `sudo` nemá kde sa opýtať na heslo. Na Raspberry Pi sudo heslo pýta, preto inštalácia v0.3.2 spadla v kroku „System packages“ s „a password is required“.

**Rozhodnutie.** Žiadne `NOPASSWD: ALL`. Namiesto toho:

1. **Inštalátor v režime aktualizácie nevolá `sudo`** (zapína sa premennou `UNIMO_UPDATE_STATE`, ktorú nastaví aktualizátor, alebo `--update`). Balíky len skontroluje cez `dpkg-query` (ak sú všetky, `apt` sa nevolá), členstvo v skupinách len skontroluje, systémové súbory (služba jadra, nginx) len **porovná** s tým, čo by zapísal. Ak sa niečo líši alebo chýba, skončí s hláškou `UNIMO-NEEDS-ROOT: …`, ktorú UI zobrazí namiesto „code 1“.
2. **Skutočné root kroky ide cez jedného pomocníka** `/usr/local/lib/unimo/unimo-root-helper` (vlastník root, používateľ ho nemôže upraviť). Podpríkazy sú pevné: `check`, `apt-install-base`, `enable-services`, `restart core|web|link`.
3. **Pomocník nič nečíta, nespúšťa, nesourcuje ani nekopíruje zo žiadneho priečinka, kam môže zapisovať používateľ** (repozitár, `~/printer_data`, `/tmp`). Nečíta žiadny súbor. Zoznam balíkov a názvy služieb sú napísané priamo v ňom. **Nemá žiadny parameter s hodnotou** (ani verziu, ani cestu): v0.3.3 pôvodne mal podpríkaz na spustenie aktualizátora s verziou, ten sa odstránil – aktualizátor sa spúšťa ako bežný proces používateľa (`setsid`) a root nepotrebuje. Test `test/update/update_nosudo_test.sh` kontroluje, že v pomocníkovi nie je `source`, cesta ani druhý argument.
4. **`/etc/sudoers.d/unimo`** (root, 0440, overené `visudo -c`) povoľuje používateľovi bez hesla **iba presné volania** `check`, `apt-install-base`, `enable-services`, `restart core`, `restart link`, `restart web`, `restart kiosk` (od v0.4.0-rc.1). Nič iné.
5. **Reštart API servera (`restart link`) pomocník vykoná o 3 s neskôr** (`systemd-run --on-active=3`), a volá ho aktualizátor ako úplne posledný krok, až po zapísaní výsledku do `state.json`. Aktualizátor totiž beží v službe API servera, ktorú reštart ukončí. Ak sa proces napriek tomu preruší, stav „running“ bez živého procesu sa po 20 s prepíše na „zlyhalo“.
6. Pomocníka a sudoers pravidlo nainštaluje **raz** bežná (ručná) inštalácia `./scripts/install-unimo.sh` (vypýta heslo) cez `scripts/install-root-helper.sh`. Tento skript (spustený s heslom) pomocníka jednorazovo skopíruje z checkoutu; potom už pomocník na checkout nesiaha.

**Služby bežia ako používateľ, nie root.** `unimo-core` a `moonraker` majú `User=<používateľ>`. Studio sú statické súbory, ktoré servíruje nginx (pracovné procesy `www-data`). Pomocník ich len reštartuje.

**Čo pomocník zámerne nerieši.** Kiosk, zmenu systémových súborov (zmenená služba jadra, nginx), prvé pridanie používateľa do skupín a novú závislosť mimo zoznamu pomocníka. Vtedy sa aktualizácia zastaví s hláškou, čo spustiť ručne (jednorazovo, s heslom). Zmena v systéme tak nikdy neprebehne bez vedomia správcu.

**Alternatívy.** `NOPASSWD: ALL` alebo `systemd-run` cez sudo (root spustí čokoľvek – zamietnuté); pomocník, ktorý spúšťa aktualizátor z repozitára (root by spúšťal alebo aspoň rozhodoval o súboroch, ktoré používateľ mení – zamietnuté); polkit (komplikovanejšie na Pi OS, rovnaká úroveň rizika); aktualizátor ako root (zamietnuté).

**Riziko.** Pomocník vie ako root nainštalovať balíky z pevného zoznamu, zapnúť dve pevné služby a reštartovať tri pevné služby. Kto ovláda účet používateľa, môže teda reštartovať Unimo a nainštalovať tieto balíky, nič viac. Ak sa zoznam balíkov v novej verzii rozšíri, treba pomocníka raz preinštalovať ručne (aktualizácia to povie).

Test: `test/update/update_nosudo_test.sh` (sandbox, sudo ako shim, ktorý pýta heslo) beží v CI; na VM sa overil aj skutočný root pomocník s používateľom bez sudo hesla (povolené kroky prešli, všetko ostatné sudo odmietlo).

## Reštart kiosku a hlásenia po slovensky (v0.4.0-rc.1)

- **Pomocník v3** má nový pevný podpríkaz `restart kiosk` (reštartuje
  `unimo-kiosk.service`, ak existuje; inak nerobí nič). Sudoers pravidlo ho
  obsahuje, takže aktualizácia, ktorá prepíše obalový skript kiosku
  (`install-kiosk.sh --wrapper-only`, bežný používateľský súbor), ho vie
  bez hesla aj použiť. Pomocník stále nečíta žiadny súbor a nemá parameter
  s hodnotou.
- Starší pomocník (v2) tento podpríkaz nepozná: krok je „mäkký“, aktualizácia
  **nezlyhá**, vypíše sa poznámka a nová verzia kiosku sa použije po reštarte
  stroja. Na trvalé povolenie raz spusti `./scripts/install-unimo.sh --no-kiosk`
  (vypýta heslo a pomocníka aj pravidlo nainštaluje znova).
- **Hlásenia v rozhraní**: skripty a server zapisujú hlásenie ako
  `slovensky || English`; Studio zobrazí len jazyk rozhrania (`loc()` v
  `i18n.js`). Hlásenia bez značky ` || ` sa zobrazia tak, ako sú.
- Úvodná obrazovka štartu: `docs/design/uvodna-obrazovka.md`.

## Jedna cesta aktualizácie a rovnaké verzie (v0.6.0-rc.2)

**Problém zo skutočného Raspberry.** Kiosk ukázal riadok „unimo-studio“
starého `update_manager` namiesto karty Unimo. Studio sa na stav aktualizácie
pýtalo iba raz; keď prvý dotaz zlyhal (výpadok spojenia), natrvalo zobrazilo
starý zoznam. Ten vymení iba súbory webu, takže Studio a Core môžu mať rôzne
verzie, a na návrat ponúkal starú testovaciu verziu.

**Riešenie.**

- Starý zoznam v Studiu nie je. Karta Unimo je vždy; kým sa stav nepodarí
  zistiť, ukazuje „Načítavam…“ a pýta sa znova každých 5 s.
- `scripts/drop-studio-updater.py` (volá ho inštalátor aj pri aktualizácii)
  odstráni z `moonraker.conf` iba sekciu `[update_manager unimo-studio]`.
  Pôvodný súbor zostane raz ako `moonraker.conf.bak-updater`.
- **Rôzne verzie.** Studio porovná svoju verziu, verziu bežiaceho jadra a
  verziu, s ktorou bežiaci Link naštartoval (`loaded`). Pri rozdiele upozorní,
  zablokuje ŠTART a ponúkne zjednotenie. Server ŠTART odmietne aj sám
  (`start_problem()`, volá ho `studio_access` pri štarte programu). Časť, ktorá
  nepomenuje vydanie (vývojová kópia, most FluidNC), sa nepočíta.
- ŠTART je odmietnutý aj počas aktualizácie: služby by sa pod programom
  reštartovali.
- **Návrat** ponúka iba stabilnú verziu staršiu ako nainštalovaná
  (`rollback_version()`), nikdy `-rc`.
- **Výpadok spojenia.** Po každom pripojení sa Studio spýta na stav
  (`quick`, server pri tom nečaká na GitHub). Bežiacu aktualizáciu ukáže na
  každej stránke, výsledok oznámi raz. Ak sa spojenie stratilo počas štartu a
  server o novom behu nevie, povie, že sa nič nezmenilo.
- Beh, ktorý sa po štarte dve minúty neozve, sa považuje za zlyhaný.

**Riziko.** Ak by jedna z častí hlásila nesprávnu verziu, ŠTART zostane
zablokovaný; pomôže „Zjednotiť na …“, ktoré inštaláciu zopakuje.

Testy: `test/studio/test_unimo_update.py`, `test_releases.py`, prehliadačové
testy v `test/studio/browser/keypad_test.mjs`.
