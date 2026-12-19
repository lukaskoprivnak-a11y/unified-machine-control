<!--
Copyright (C) 2026  Lukáš Koprivňák
This file may be distributed under the terms of the GNU GPLv3 license.
-->
# Unimo Studio – nový dizajn a sprievodca (fáza 1: návrhy)

Statické mockupy: `docs/design/redesign/index.html` (jeden súbor, otvoriteľný
v prehliadači aj z mobilu). Zdroje: `template.html`, `plasma.svg`,
`contrast.py` (overenie kontrastu), `build.py` (zloženie `index.html`).

## Farebná schéma (tmavosivá / čierna / červená)

- Základ: čierna a tmavosivá plocha (tmavý režim), svetlosivá a biela (svetlý).
- Červená iba ako akcent značky: logo, aktívna karta / výber, hlavné
  tlačidlo „Pokračovať“, ukazovateľ postupu. Nikdy pre bežné tlačidlá ani chyby.
- E-STOP: vyššie tlačidlo (64 px), osemuholníkový symbol, hrubý rám
  (žltý, v svetlom režime čierny) a vlastný odtieň červenej.
- Stavy majú vždy ikonu aj text (chyba = trojuholník, upozornenie = kruh
  s výkričníkom, v poriadku = kruh so začiarknutím).
- Rozloženie variantu A (dotyk, veľké tlačidlá) sa nemení.
- Kontrast WCAG 2.x AA overený skriptom `contrast.py` (30 kontrol, text ≥ 4,5:1,
  prvky rozhrania ≥ 3:1), výsledok v `palette-checks.json`.

## Ilustrácia plazmy

`plasma.svg` je vlastná kresba, farby preberá z premenných témy. V Nastaveniach →
Vzhľad ju bude možné nahradiť vlastným obrázkom (uloží sa na stroji).

## Rozhodnutia na schválenie

1. Farby a použitie červenej podľa návrhu.
2. Rozloženie sprievodcu: formulár vľavo, schéma/ilustrácia vpravo (na mobile pod ním), pätička Späť / Pokračovať.
3. Kroky 4–6 používajú jednu kartu osi; rozdelenie 10 na súhrn / nahrávanie / chybu.
