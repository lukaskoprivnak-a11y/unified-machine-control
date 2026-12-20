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
- Kiosk: nastavenia monitora sa pri aktualizácii nemenia. Ak sa zmení
  `scripts/install-kiosk.sh` a sú uložené voľby prvej inštalácie
  (`~/.config/unimo/kiosk-args`), spustí sa znova s nimi; inak sa v
  výsledku zobrazí upozornenie.
- Firmvér dosky sa z aktualizácie nikdy nenahráva.

## Alternatívy

- `update_manager` Moonrakeru: aktualizuje iba súbory Studia (zip), nie
  jadro ani konfig, preto na celé Unimo nestačí.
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
2. **Skutočné root kroky ide cez jedného pomocníka** `/usr/local/lib/unimo/unimo-root-helper` (vlastník root, používateľ ho nemôže upraviť). Pomocník má pevné podpríkazy: `check`, `apt-install-base`, `apt-install-kiosk`, `daemon-reload`, `enable-services`, `restart core|link|web`, `spawn-update <tag>|--rollback`. Zoznamy balíkov a názvy služieb sú napísané priamo v ňom, neberie voľný text. Jediný argument s hodnotou (značka verzie) overuje prísny regulárny výraz.
3. **`/etc/sudoers.d/unimo`** (vlastník root, 0440, overené `visudo -c`) povoľuje používateľovi bez hesla **iba tieto presné volania pomocníka**. `spawn-update` má v sudoers hviezdičku, pomocník však prijme len jeden argument v tvare `vX.Y.Z[-rc.N]` alebo `--rollback`.
4. **`spawn-update`** spustí `scripts/unimo-update.sh` ako **používateľ** (nie root) v samostatnej transient jednotke systemd, takže prežije reštart API servera. Root nikdy nespúšťa nič z priečinkov používateľa.
5. Pomocníka, `/etc/unimo/helper.conf` a sudoers pravidlo nainštaluje **raz** bežná (ručná) inštalácia `./scripts/install-unimo.sh` (vypýta heslo) cez `scripts/install-root-helper.sh`.

**Čo pomocník nerieši (zámerne).** Kiosk (úprava boot parametrov, EDID, balíky), zmena systémových súborov (zmenená služba jadra, nginx), prvé pridanie používateľa do skupín a nová závislosť, ktorá nie je v zozname pomocníka. Vtedy sa aktualizácia zastaví s hláškou, čo spustiť ručne (jednorazovo, s heslom). Tak zmena v systéme nikdy neprebehne bez vedomia správcu.

**Alternatívy.** `NOPASSWD: ALL` alebo `systemd-run` cez sudo (root spustí čokoľvek – zamietnuté); polkit (komplikovanejšie na Pi OS, rovnaká úroveň rizika); spúšťať aktualizátor ako root (root by vykonával skripty z checkoutu, ktorý môže meniť používateľ – zamietnuté).

**Riziko.** Pomocník vie ako root nainštalovať balíky z pevného zoznamu a reštartovať tri pevné služby. Útočník s účtom používateľa môže teda reštartovať Unimo a nainštalovať tieto balíky, nič viac. Ak sa zoznam balíkov v novej verzii rozšíri, treba pomocníka raz preinštalovať ručne (aktualizácia to povie).

Test: `test/update/update_nosudo_test.sh` (sandbox, sudo ako shim, ktorý pýta heslo) beží v CI; na VM sa overil aj skutočný root pomocník s používateľom bez sudo hesla.
