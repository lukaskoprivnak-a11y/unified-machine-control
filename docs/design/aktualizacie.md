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
