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

## Vypnutie / reštart
- Tlačidlo ⏻ vedľa prihlásenia → ponuka „Vypnúť systém“ / „Reštartovať systém“ → potvrdenie.
- Zablokované, kým beží alebo je pozastavená úloha, stroj sa hýbe, alebo je horák/vreteno zapnuté.
- Kroky: `M5`, `M84` (motory odpojiť), uloženie histórie, potom root helper
  (`unimo-root-helper poweroff|reboot`, bez argumentov, pevné pravidlo v sudoers; oneskorenie 3 s).
- Na kiosku po strate spojenia: „Systém je vypnutý, môžeš vypnúť hlavný vypínač.“
- `[studio_power] simulate: True` urobí všetky kroky okrem skutočného vypnutia (VM, simulácia).
- Existujúce inštalácie: raz spustiť `sudo scripts/install-root-helper.sh <používateľ>` (nová verzia pomocníka 4).
- Uloženie polohy pre pokračovanie po prerušení príde s krokom 3 etapy.
- Nie je to bezpečnostná funkcia: E-STOP a hlavný vypínač ostávajú hardvérové.
