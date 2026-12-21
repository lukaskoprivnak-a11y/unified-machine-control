# História (denník práce)

Karta **História** v Unimo Studiu zapisuje každý beh programu do SQLite na Pi a ukazuje záznamy,
prehľady, počítadlá spotrebného materiálu a export CSV.

## Čo sa rozhodlo a prečo
- **Záznam na strane servera** (Moonraker komponent `studio_history`), nie v prehliadači. Zapisuje aj
  vtedy, keď je Studio zatvorené alebo sa spustí z inej obrazovky. Komponent sleduje objekty jadra
  (`print_stats`, `virtual_sdcard`, `cnc_tool <meno>`, `cnc_safety`) cez `subscribe_objects`.
  Pozor: `cnc_toolhead` nie je horák – horák je iba objekt `cnc_tool <meno>` (s medzerou).
- **Databáza**: `<data>/unimo_history/history.sqlite3` (tabuľky `runs`, `consumable_events`, `settings`).
  SQLite namiesto JSON v Moonraker DB: filtre, súčty a vyhľadávanie sú dotazy, súbor je jeden.
- **Rozdelenie času**: čistý čas rezania = fáza horáka `cutting`; čas oblúka = `piercing`/`cutting`/`held`;
  prestoje = trvanie − rezanie. Pri strojoch bez horáka je čas rezania 0.
- **Dĺžka rezu a prepálenia** sa berú z počítadla horáka (`pierce_count`); ak chýba, z analýzy G-kódu
  (rezanie pri zapnutom horáku do aktuálnej pozície súboru).
- **Výsledok**: dokončené / prerušené / E-STOP (s časom a riadkom programu) / chyba / prerušené (výpadok).
  Záznam sa priebežne ukladá každých 15 s, po výpadku napájania sa „beží“ prepíše na „prerušené (výpadok)“.
- **Číslo zákazky**: pri štarte sa Studio opýta (výber z posledných, dá sa preskočiť; vypína sa v
  Nastaveniach). `prepare` uloží údaje na 180 s, kým sa beh nezačne. Operátor = prihlásený používateľ.
- **Spotrebný materiál**: počítadlá = súčty behov od posledného „Vymenené“. Limity sú predvolene vypnuté (0),
  lebo hodnoty závisia od výrobcu; upozornenie od 80 % limitu (značka na karte aj hláška).
- **Práva**: čítanie a „Vymenené“ aj úprava poznámky/zákazky pre operátora; mazanie záznamov a zmena
  nastavení iba Správca (`studio_access`).
- **Export CSV**: UTF-8 s BOM, oddeľovač `;`, desatinná čiarka, `dd.mm.rrrr HH:MM:SS`, slovenské hlavičky.
- **Zálohy**: záloha Studia robí aj snímku databázy (`*.history.sqlite3` v `config/unimo_backups`),
  `unimo-update.sh` ju robí pred aktualizáciou; obnovenie história samostatným tlačidlom.

## Alternatívy
- Zápis z prehliadača – zahodené (stratí behy bez otvoreného Studia).
- Dôležitosť limitov z databázy výrobcov – zatiaľ nie, hodnoty si nastavuje obsluha.

## Testovacie dáta
`scripts/history_seed.py <db>` naplní 30 dní realistických behov (`source='seed'`), `--remove` ich zmaže.
Testy: `test/studio/test_history.py`, `test/studio/history_test.mjs`.
