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
| Program, posun, nulovanie, STOP, E-STOP, reštart jadra | áno | áno | áno |
| Vypnutie a reštart systému | nie | áno, iba v pokoji | áno, iba v pokoji |
| Nastavenia, nástroje, materiály, mazanie, aktualizácia, firmvér, používatelia | nie | nie | áno |
| Stiahnutie zálohy (`config/unimo_backups`) | nie | nie | áno |

- G-kód vyhradený Správcovi sa hľadá rovnako, ako ho číta jadro (aj `N1SAVE_CONFIG`, `SAVE_CONFIG*1`),
  a aj v nahranom programe. Program s takým príkazom môže nahrať iba Správca.
- Nahrávanie a sťahovanie súborov sa preukazuje tokenom v hlavičke `X-Studio-Token`. Číslo spojenia
  (`connection_id`) už nestačí, lebo server ho zapisuje do logu, ktorý si vie prečítať každý v sieti.
- `/machine/reboot`, `/machine/shutdown`, zastavenie služieb a zápis firmvéru odmietne server aj
  Správcovi, kým stroj pracuje.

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
