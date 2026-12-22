# Prihlásenie a vypnutie systému (v0.4.0-rc.5)

## Prihlásenie
- Prihlásenie PIN-om je **trvalé**: platí, kým sa používateľ sám neodhlási (operátor aj Správca),
  prežije obnovenie stránky aj reštart systému. Žiadne automatické odhlásenie
  (`admin_timeout` v `[studio_access]` je voliteľný, predvolene 0 = nikdy).
- Server si pamätá len SHA-256 odtlačok tokenu a meno + rolu (`remembered` v DB `studio_access`);
  token v klartexte je len v prehliadači (`localStorage`). Zmazaný používateľ alebo zmenená rola
  platnosť tokenu ruší.
- Neprihlásený: výrazné tlačidlo „Prihlásiť“ vpravo hore (aj na telefóne).
- Akcia, ktorá vyžaduje Správcu (materiály, nástroje, mazanie súborov, história, editor konfigurácie):
  Studio hneď otvorí okno s PIN a po prihlásení akciu dokončí (`need()` v `main.js`).
- Materiály: upravovať, ukladať, mazať a označiť „Overené na mojom stroji“ môže len Správca;
  neprihlásený vidí „Na úpravu sa prihlás“. Server to kontroluje tiež (DB `unimo_studio` je chránená).

## Čo kontroluje server (v0.4.1)
Rozhranie iba pomáha, rozhoduje vždy server (`studio_access`), aj keď niekto volá API priamo.

| Akcia | Neprihlásený | Operátor | Správca |
| --- | --- | --- | --- |
| Sledovanie stavu, E-STOP, STOP, Pozastaviť, zastavenie posunu, reštart jadra | áno | áno | áno |
| Štart a pokračovanie programu, posun, referovanie, nulovanie, dotyk, sondovanie, horák, Konzola | nie | áno | áno |
| Nahratie programu | nie | áno | áno |
| Vypnutie a reštart systému | nie | áno, iba v pokoji | áno, iba v pokoji |
| Nastavenia, nástroje, materiály, mazanie, aktualizácia, firmvér, používatelia | nie | nie | áno |
| Stiahnutie zálohy (`config/unimo_backups`) | nie | nie | áno |

- G-kód vyhradený Správcovi sa hľadá rovnako, ako ho číta jadro (aj `N1SAVE_CONFIG`, `SAVE_CONFIG*1`),
  a aj v nahranom programe. Program s takým príkazom môže nahrať iba Správca.
- Nahrávanie a sťahovanie súborov sa preukazuje tokenom v hlavičke `X-Studio-Token`. Číslo spojenia
  (`connection_id`) už nestačí, lebo server ho zapisuje do logu, ktorý si vie prečítať každý v sieti.
- `/machine/reboot`, `/machine/shutdown`, zastavenie služieb a zápis firmvéru odmietne server aj
  Správcovi, kým stroj pracuje.

- Bez prihlásenia prejdú iba holé príkazy `M112`, `CNC_HOLD`, `CNC_STOP`, `CNC_JOG_STOP`, `PAUSE`
  a `CANCEL_PRINT` (nič iné na riadku ani na ďalších riadkoch) a ich volania v API.
- Všetko ostatné pod `/printer/` vyžaduje prihlásenie bez ohľadu na GET/POST, rovnako cez websocket
  aj na porte Moonrakera. Priamy kanál do jadra `/klippysocket` je iba pre Správcu.
- Staré panely (napr. Mainsail) na tom istom serveri preto vedia iba sledovať a zastaviť.
- Kým nie je vytvorený žiadny Správca (prvé nastavenie), kontrola neplatí.
- Neprihlásený po ťuknutí dostane okno s PIN. Po prihlásení sa pohyb **nespustí**, treba ťuknúť znova.
- Odhlásenie nezastaví bežiaci program; automatické odhlásenie sa počas úlohy odkladá.
- Po 5 nesprávnych PIN-och z jednej adresy (20 zo všetkých) sa čaká 30 s, pri ďalších dvojnásobok,
  najviac 5 minút. Už prihlásených ani E-STOP, STOP a Pozastaviť sa to netýka.
- Overenie: `scripts/studio_access_test.py --job` na simulovanom stole.

## Vypnutie / reštart
- Vypnúť a reštartovať môže iba prihlásený používateľ (operátor alebo Správca); Studio si PIN vypýta.
- Pokoj = žiadna úloha, žiadny pohyb (aj referencovanie, sondovanie, pohyb z konzoly) a horák vypnutý.
  Ak jadro beží, ale neoznámi stav, odpoveď je nie. Ak jadro nebeží, stroj sa hýbať nemôže a vypnúť sa dá.
- Názvy: akcia `shutdown` → príkaz pomocníka `poweroff`, `reboot` → `reboot` (`HELPER_COMMANDS`).
  `test/studio/test_sudo_commands.py` porovnáva každé volanie cez sudo so sudoers aj s pomocníkom,
  pretože simulácia na VM sudo nevolá a chybu v názve neukáže.
- Tlačidlo ⏻ vedľa prihlásenia → ponuka „Vypnúť systém“ / „Reštartovať systém“ → potvrdenie.
- Zablokované, kým beží alebo je pozastavená úloha, stroj sa hýbe, alebo je horák/vreteno zapnuté.
- Kroky: `M5`, `M84` (motory odpojiť), uloženie histórie, potom root helper
  (`unimo-root-helper poweroff|reboot`, bez argumentov, pevné pravidlo v sudoers; oneskorenie 3 s).
- Na kiosku po strate spojenia: „Systém je vypnutý, môžeš vypnúť hlavný vypínač.“
- `[studio_power] simulate: True` urobí všetky kroky okrem skutočného vypnutia (VM, simulácia).
- Existujúce inštalácie: raz spustiť `sudo scripts/install-root-helper.sh <používateľ>` (nová verzia pomocníka 4).
- Uloženie polohy pre pokračovanie po prerušení príde s krokom 3 etapy.
- Nie je to bezpečnostná funkcia: E-STOP a hlavný vypínač ostávajú hardvérové.

## E-STOP a STOP v Studiu (v0.5.0-rc.3, `studio/app/js/stop.js`)
- **E-STOP** sa pošle pri dotyku (`pointerdown`), nie až po pustení prsta. Nič sa nepýta, prihlásenie netreba.
  Okná nikdy nezakrývajú lištu s E-STOPom, pri stmavenej obrazovke ostáva svietiť iba on.
- Posiela sa naraz cez websocket aj HTTP, lebo websocket môže vyzerať otvorený a byť mŕtvy. Keď neprejde ani
  jedno, ukáže sa chyba s výzvou použiť hardvérové tlačidlo. Tlačidlo sa preto pri strate spojenia nevypína.
- Po E-STOPe (z ovládania, `M112` aj hardvérového vstupu) je v lište „Núdzové zastavenie: stroj stojí, horák je vypnutý“
  a postup na obnovenie. Názvy z firmvéru sa neukazujú, plný text je v logu.
- Potvrdzuje sa až reštart po E-STOPe.
- **Pred ŠTARTom aj Pokračovať** (`start-check.js`): pri plazme bez materiálu treba vybrať materiál alebo potvrdiť hodnoty
  horáka. Pri pokračovaní toho istého behu sa na rovnaké hodnoty pýta iba raz. V simulácii sa ohlási aj vypnutý plech.
  Tlačidlo Štart na stroji sa nepýta.
- **STOP** pri programe pošle hneď `CNC_HOLD` (dobrzdenie, horák vypnutý) a potom sa opýta. „Ukončiť“ = `CNC_STOP`,
  „Pokračovať v reze“ = `CNC_RESUME` s novým zapálením (treba prihlásenie). Ťuknutie vedľa okna ani Enter nič
  nerozhodnú. Okno zmizne, keď program skončí alebo ho niekto obnoví inde. Bez programu STOP hneď zastaví.
- Hardvérové tlačidlo STOP ostáva bez otázky.
- **Alternatíva** (zamietnutá): opýtať sa skôr, než stroj zastane. Horák by zatiaľ rezal ďalej.
