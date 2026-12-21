# Arc OK: zapálenie s opakovaním, strata oblúka

Krok 2 etapy po História. Vstup `arc_ok_pin` v `[cnc_tool torch]` (prúdový snímač na zemniacom kábli cez
izolovaný modul alebo kontakt zdroja).

## Zapálenie
Pohyb začne až po Arc OK. Ak nepríde do `arc_ok_timeout` (3 s), horák zhasne a zapálenie sa zopakuje
`arc_retries` krát (predvolene 2, teda 3 pokusy) s pauzou `arc_retry_delay`. Potom program **pozastaví**
(feed hold, `pause_reason: no_arc`, hláška v UI). ŠTART skúsi zapáliť znova, STOP ukončí program.
Ak oblúk zhasne ešte počas času prepálenia, je to neúspešný pokus.

## Strata oblúka počas rezu
Arc OK musí byť nízke dlhšie ako `arc_lost_filter` (0,1 s), aby krátky zákmit nezastavil rez. Potom: posuv sa
zastaví (plynulé brzdenie ako pri feed hold), horák zhasne, po zastavení sa zdvihne o `arc_lost_lift` (15 mm) a program
pozastaví (`pause_reason: arc_lost`). ŠTART horák spustí nadol na výšku prepálenia nad miestom rezu (nájdený povrch,
inak výška rezu + rozdiel výšok), znova zapáli (rovnaké pokusy), zíde na výšku rezu a pokračuje od miesta prerušenia.
STOP ukončí program, horák ostane zdvihnutý.

## História a UI
- História ukladá na každý beh **počet strát oblúka**, **počet neúspešných zapálení** a zoznam udalostí s časom a
  riadkom programu (stĺpce `arc_lost`, `ignite_fails`, `events`; staré databázy sa doplnia). CSV má stĺpce Straty
  oblúka, Neúspešné zapálenia a Udalosti.
- Studio: dlaždica Arc OK, pri zapaľovaní „pokus n z m“, pri pauze hláška s voľbami, v Nastavenie → Plazma tabuľka
  parametrov a počítadlá.

## Rozhodnutia
- **Pauza namiesto chyby.** Doteraz neprišlo Arc OK = chyba a program skončil. Obsluha tak stratí rozrezaný diel;
  pauza umožní pokračovať.
- **Zdvih mimo cnc_motion.** Zdvih sa robí priamo cez transformáciu pohybu v stave „held“ (nie cez jog, ktorý sa pri
  zastavení zakazuje). Pamäť dráhy feed hold ostáva nezmenená, preto sa pri pokračovaní horák najprv vráti na
  výšku rezu a až potom sa pošle zvyšok dráhy. Bez toho by prvý pohyb išiel šikmo z výšky.
- **Simulácia.** `SIM_ARC` a `SIM_INPUT` sú realtime príkazy (fungujú aj počas pauzy v `M3`).
- Pokračovanie od zvoleného miesta, cúvanie po dráhe a obnovenie modálneho stavu je krok 3.

## Testy
`scripts/cnc_live_test.py arc` (bez oblúka → 3 pokusy → pauza → pokračovanie; zákmit ignorovaný; strata oblúka →
zdvih → pokračovanie so zhodnou výškou rezu), `torch` (aktualizovaný), `test/studio/test_history.py` (udalosti a
migrácia databázy).
