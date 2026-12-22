# Zvyšky plechu (v0.4.0-rc.10)

Kód: `studio/app/js/cam-rest.js` (výpočty bez DOM), `prepare-rest.js`
(karta Príprava → Zvyšky). Testy: `test/studio/rest_test.mjs` a test
v prehliadači.

## Čo sa rozhodlo
- Zvyšok je **obdĺžnik š × v s nulou v ľavom dolnom rohu** a voliteľné
  **otvory**, ktoré v ňom už sú. K tomu materiál, hrúbka, označenie
  (navrhne sa Z-001, Z-002…), miesto, poznámka a stav: voľný, použitý,
  vyradený.
- Z hotového rozloženia sa ponúkne:
  - **Odrezať obdĺžnik:** najväčší voľný obdĺžnik na plechu, ďalej od
    dielov ako medzera medzi dielmi. Rozmery sa dajú zmenšiť.
  - **Celý plech s otvormi:** plech ostane v celku. Otvor je obrys dielu
    zväčšený o šírku rezu a 0,4 mm na zjednodušenie obrysu.
- Kus, ktorý v dielni už leží, sa zadá **ručne**.
- Zvyšok sa vyberie ako plech v Rozložení alebo v knižnici. Rozkladanie sa
  otvorom vyhne, nábehy tiež. V G-kóde je riadok `(sheet: Z-001)`.
- Keď sa zo zvyšku uloží ďalší zvyšok, pôvodný sa označí ako použitý. Inak
  stav mení človek: Studio nevie, či sa program naozaj vyrezal.
- Otvory vybraného zvyšku sa ukladajú aj v prehliadači spolu s rozmermi
  plechu, aby sa po obnovení stránky nestratili a horák nešiel do diery.

## Uloženie
Databáza API servera, menný priestor `unimo_remnants`, **jeden záznam na
zvyšok**. Dva panely si tak navzájom neprepíšu celý zoznam a zálohuje sa to
s databázou. Pridávať a meniť stav smie aj Operátor. Vymazanie ponúka
Studio iba Správcovi (server ho pre tento priestor nestráži).

Alternatívy: zoznam v jednom kľúči `unimo_studio` (zapisuje iba Správca
a hrozí prepísanie), samostatná súčasť servera so SQLite (zbytočne veľa
pre pár záznamov).

## Čo ešte chýba
Zvyšok nepravidelného tvaru mimo obdĺžnika (dá sa zapísať ako menší
obdĺžnik), štítok s kódom na vytlačenie.
