# Cyklus prepálenia s dotykom plávajúcej hlavy

Krok 1 etapy po História. Spúšťa ho `M3` (G-kód z CAM sa nemení), vypína a dvíha `M5`.
Platí iba ak je v `[cnc_tool torch]` `touch: True` (alebo `SET_CNC_TOOL ... TOUCH=1`) a existuje `[cnc_probe]`
(spínač plávajúcej hlavy). Inak ostáva pôvodné správanie s pevnými výškami.

## Postup pri každom zapálení
1. **Bezpečná výška** – Z v pracovných súradniciach (`safe_height`, Z0 pracovného posunu). Zdvih iba ak je horák nižšie.
2. **Pomalý dotyk** – rýchly zostup po `touch_approach` (8 mm) nad poslednú známu hladinu, potom `G38.2` rýchlosťou
   `touch_speed` najviac `touch_travel` mm. Prvý dotyk behu ide pomaly od bezpečnej výšky (nikdy nepoužívame
   odhad hladiny, ktorý by mohol byť zlý). Bez kontaktu: chyba, horák ostáva vypnutý, program sa zastaví.
3. **Odčítanie dráhy spínača** – povrch plechu = poloha Z pri zopnutí spínača + `switch_travel`
   (hlava sa posúva o túto dráhu po dosadnutí hrotu, kým spínač zopne).
4. **Výška prepálenia** = povrch + `pierce_height`.
5. **Zapálenie** (Arc OK z `cnc_tool`) a **čas prepálenia** (stojí, `pierce_delay`).
6. **Výška rezu** = povrch + `cut_height`, potom **rezný posuv** (`cut_feed`, ak je daný; inak ho určuje program).
7. `M5`: horák zhasne a zdvihne sa na bezpečnú výšku, aby ďalší rýchloposuv nešiel po plechu.

**Preskočenie dotyku:** ak je ďalšie prepálenie bližšie ako `touch_skip_distance` (X/Y) od posledného dotyku, použije sa
posledný povrch. 0 = dotyk vždy. Povrch sa zabudne pri STOP, E-STOP, výmene parametrov a po `SET_CNC_TOOL`.

## Hodnoty z tabuľky materiálov
Pri „Použiť“ pošle Studio `SET_CNC_TOOL` s: výškou prepálenia, časom prepálenia, výškou rezu, `CUT_FEED` (rezný posuv),
`KERF` (šírka rezu), `AMPS` (prúd, len informatívne), `TOUCH_SPEED`, `SAFE_HEIGHT`, `SWITCH_TRAVEL`. Posledné tri polia
sú nepovinné (prázdne = hodnota stroja z konfigu). Pole `touch_skip_distance` je nastavenie stroja.

## Doplnky po teste na VM (rc.5)
- **Hlava parkovaná vysoko:** cyklus najprv rýchlo zíde na bezpečnú výšku (aj zhora), potom ide pomalý dotyk. Predpoklad:
  bezpečná výška (Z0 + `safe_height`) je nad plechom, preto sa nula Z nastavuje na plech.
- **Stav G-kódu sa vždy obnoví** (G90/G91, posuv, offset), aj po zlyhaní cyklu (`try/finally`, test v `cnc_live_test.py`).
- **Hlásenia po slovensky:** jadro posiela správy v tvare `slovensky || English`, Studio ukáže jazyk používateľa
  (Konzola, upozornenie, správa v náhľade). Chyba dotyku sa píše do Konzoly a zobrazí sa pevné upozornenie, kým ho
  nezatvoríš (krátky toast sa dal prehliadnuť). Horák ostáva vypnutý a `last_error` ukazuje poslednú chybu.
- **Výška po dotyku:** Konzola vypíše napr. „Prepálenie: Z16.8, rez: Z14.5 (povrch Z13.00)“.
- **Predvolené hodnoty:** prázdna rýchlosť dotyku, bezpečná výška a dráha spínača v materiáli = hodnoty stroja
  (`touch_defaults` v stave nástroja, Nastavenie → Plazma). Materiály ich ukazujú ako „(predvolené)“ a pri „Použiť“
  sa pošle hodnota stroja, aby nezostala hodnota predošlého materiálu.
- **Viac riadkov v Konzole:** vloženie viac riadkov pošle každý ako samostatný príkaz, prvé zlyhanie zastaví zvyšok.

## Keď dotyk zlyhá alebo ho niekto zastaví (v0.5.0-rc.3)
- **Bez kontaktu:** horák sa vypne a Z ide rýchloposuvom na bezpečnú výšku (alebo tam, kde dotyk začal, ak je to
  vyššie), až potom sa vypíše chyba. Platí pre `M3` aj pre `G38.2`/`G31` nadol, teda aj pre makro `TOUCH_OFF`
  z existujúceho konfigu. Hlava by inak ostala zapretá do roštu.
- **Bez zdvihu:** E-STOP (jadro stojí) a chyba dosky alebo spojenia počas dotyku.
- **Pozastaviť/STOP počas dotyku** zastaví os hneď. Predtým dotyk dobehol. Pokračovanie ide k tomu istému cieľu,
  STOP zruší celý cyklus vrátane zapálenia, aj keď príde medzi dvoma pohybmi cyklu.
- Prerušené makro nenastaví nulu (`G92`) a nenechá zapnutý relatívny režim `G91`.
- Test: `scripts/cnc_live_test.py touch`.

## Rez nikdy nezačne pred Arc OK (v0.5.0-rc.3)
- **Pravidlo:** od zapnutia horáka po koniec času prepálenia sa stroj v XY nehýbe. Platí pre prvé zapálenie, ďalší pokus
  aj opätovné zapálenie po pozastavení a po strate oblúka.
- **Dôkaz:** `scripts/cnc_live_test.py --sock <soket jadra> arc_before_cut` číta skutočnú frontu pohybov (`dump_trapq`)
  a porovnáva ju s časmi `torch_on_time`, `arc_ok_time`, `pierce_end_time` a `torch_off_time` v stave nástroja. Kontroluje
  aj, že sa kontúra vyreže celá a po svojej dráhe. Prípady: normálny rez, oneskorený oblúk, pozastavenie pri zapaľovaní,
  prepaľovaní a klesaní na výšku rezu, strata oblúka a pozastavenia v náhodných časoch, s dotykom aj bez neho.
- **Čo test odhalil a je opravené:**
  - Po strate oblúka a pokračovaní išiel riadok s jednou osou (napr. `G1 Y160`) šikmo, lebo opätovné zapálenie prepísalo
    zapamätaný koniec predošlého riadku. Kontúra sa tým pokazila.
  - Pozastavenie v poslednom úseku pred `M3` alebo `M5`: cyklus nepočkal na zvyšok dráhy. Čaká naň `CncMotion.wait_moves()`.
  - Pozastavenie počas prepaľovania: po pokračovaní sa zapáli odznova a znova sa počká celý čas prepálenia.
  - Pozastavenie počas zdvihu alebo klesania pri opätovnom zapálení: Z najprv dôjde na výšku prepálenia.
  - Signál Arc OK, ktorý prišiel skôr, než je relé horáka zapnuté, sa nepočíta.
- **Zobrazenie:** „zapaľuje“ sa ukáže až po dojazde Z. Kým program stojí na `M3`, je zvýraznený riadok `M3`, rýchlosť pri
  pohybe hlavy má označenie „(Z)“ a pri zapaľovaní a prepaľovaní je 0. Medzi pokusmi je fáza „čaká na ďalší pokus“.
- **Stará chyba** (`last_error`) sa zmaže pri novom štarte programu, pri pokračovaní a po úspešnom zapálení. Ostáva v Histórii.

## Rozhodnutia
- **Výšky voči nájdenému povrchu, bezpečná výška voči Z0.** Povrch sa mení s plechom, kým Z0 určuje obsluha.
- **Žiadne G92/G10 pri dotyku.** Pracovné súradnice zostávajú, povrch je len stav nástroja (`surface_z`), preto sa program
  nemení a História ani náhľad nepracujú s posunutými súradnicami.
- **Aj `M5` zdvíha.** Program z CAM (dialekt „core“) nemá vlastné zdvihy.
- **Alternatíva** (zamietnutá): dotyk makrom `TOUCH_OFF` v G-kóde z CAM. Znamená to iný G-kód pre každý stroj a nedá sa
  použiť materiál z tabuľky.

## Testy
- `test/klippy/cnc_pierce_cycle.test` (dávkový režim, kontakt sa predpokladá).
- `scripts/cnc_live_test.py pierce_cycle` na simulácii s virtuálnym plechom (`SIM_SHEET`): povrch, výška rezu, zdvih
  na bezpečnú výšku, preskočenie dotyku, nový dotyk vo vzdialenosti, chyba bez plechu.
- Reálny stroj sa nehýbe: všetko ide v simulácii.
