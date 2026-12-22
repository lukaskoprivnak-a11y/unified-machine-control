# Postprocesor Unimo pre Autodesk Fusion

<!-- Copyright (C) 2026  Lukáš Koprivňák, GNU GPLv3 -->

Súbor `unimo-plasma.cps` prevedie rezanie z Fusionu na G-kód pre Unimo.
Stiahneš ho v Studiu: **Príprava → Import → Autodesk Fusion**, alebo
z repozitára `studio/app/post/unimo-plasma.cps`.

> **Stav:** programy sú overené v simulácii Unimo Core a na náhrade jadra
> postprocesora napísanej podľa dokumentácie Autodesku. V skutočnom
> Fusione zatiaľ overený nebol.

## Inštalácia

1. Vo Fusione prepni na pracovnú plochu **Manufacture**.
2. Otvor **Manage → Post Library**.
3. Vľavo vyber **My posts** (Cloud alebo Local) a klikni na **Import**.
4. Vyber stiahnutý súbor `unimo-plasma.cps`.

Pri novej verzii súbor importuj znova a starý odstráň.

## Nastavenie vo Fusione

1. **Setup:** typ operácie Cutting, os Z kolmo na plech smerom hore. Nula
   (WCS) tam, kde ju budeš nastavovať na stole, napríklad v rohu plechu.
2. **Nástroj:** plasma cutter. Dôležitá je iba **Kerf Width** (šírka rezu)
   a rezný posuv. Vezmi ich z tabuľky materiálov v Studiu.
3. **Operácia:** Fabrication → Cutting → **2D Profile**.
   - Cutting Mode: **Through** (akýkoľvek variant kvality).
   - Compensation Type: **In computer**.
   - Diery daj do samostatnej operácie **pred** obrys.
4. **Post Process:** vyber Unimo Plasma a vyplň:

| Vlastnosť | Význam |
| --- | --- |
| Material | názov materiálu, zapíše sa do hlavičky programu |
| Sheet thickness | hrúbka v mm; 0 = výška polotovaru zo Setupu |
| Return to X0 Y0 | po poslednom reze presun na nulu |

## V Studiu

1. Nahraj program (`.gcode`) v **Prevádzke**.
2. Vyber **rovnaký materiál** ako vo Fusione. Názov v hlavičke je iba
   informácia, materiál sa podľa neho sám nenastaví.
3. Nastav nulu, pozri náhľad a kontrolu programu, potom ŠTART.

## Čo program obsahuje a čo nie

- Milimetre, absolútne súradnice, G0, G1, G2, G3 iba v rovine XY.
- **M3** spustí celý cyklus prepálenia: bezpečná výška, dotyk, výška
  prepálenia, Arc OK, čas prepálenia, výška rezu. **M5** vypne a zdvihne.
- **Žiadne Z ani G4.** Výšky a časy zadané vo Fusione sa nepoužijú, platia
  hodnoty materiálu v Unimo.
- Každý rez má komentár `(číslo: názov operácie cut n)`. Tieto názvy uvidíš
  v zozname dielov pri pokračovaní po prerušení.
- Pracovný posun 0 = súradnice aktívne v Studiu, 1 až 6 = G54 až G59.

## Hlásenia postprocesora

| Hlásenie | Čo s tým |
| --- | --- |
| Set Compensation Type to 'In computer' | prepni v operácii Compensation Type |
| Cutting Mode … must be Through | Etch a Vaporize nie sú podporované |
| The tool … is not a plasma cutter | v knižnici nástrojov zvoľ plasma cutter |
| … not in the plane of the sheet | os Z v Setupe musí byť kolmá na plech |
| Work offset … is not supported | použi 0 až 6 |
| Work offset 0 cannot be mixed … | daj všetkým setupom číslo 1 až 6 |
