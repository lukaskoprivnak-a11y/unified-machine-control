# Rezný plán tyčí (v0.7.0, krok D)

Plán rozloží kusy z **Uložených profilov** (rúra, jokel) na tyče a vypíše
**všetky rezy** s polohou. Platí schválený vzor v5 (iba CNC / plazma; píla je
v ROADMAP len ako nápad na neskôr). Výpočet je v `studio/app/js/cam-plan.js`,
dĺžky jednotiek v `cam-bar.js` (`unitUse`) – to je rovnaký kód ako zvyšok
tyče na obrazovke Profil (krok C), takže je len **jedna** implementácia.

## Pravidlá
- Tyč 6 000 mm (nastaviteľná), zarovnanie začiatku 5 mm (nastaviteľné),
  prerez 3 mm, skľučovadlo 150 mm neodrezateľné (patrí do zvyšku).
- Nula je jediná: pôvodný voľný koniec tyče pred zarovnaním. Miery „Od“ a
  „Do“ idú po jednej priamke na **strane 1** (tam, kde sú kusy A dlhšie).
- Rez 0 = zarovnanie: zarovnanie + prerez (0 až 8 mm).
- Kusy s jedným šikmým koncom sa otáčajú proti sebe: A (otočenie 0°) a
  B (180°) zdieľajú **jeden šikmý rez**; úspora na dvojicu je `D·tan(uhla)`
  (pri Ø40 a 45° 40 mm). Nepárny kus je samostatný šikmý kus.
- Prerez je za **každým** kusom, aj za posledným. Šikmý rez zaberá po tyči
  `prerez / cos(uhol)` (uhol sa meria od kolmého rezu; pri 45° je to
  3/sin 45° = 4,24 mm).
- Kontrolný príklad: 12 ks Ø40×2, 500 / 460, 45°, tyč 6 000 → 1 tyč, posledný
  rez končí na 5 811,46, zvyšok 188,54 mm (150 z toho pri skľučovadle).
- Kus s dvoma šikmými koncami sa počíta bez úspory (každý kus dĺžka + šikmý
  prerez). Obmedzenie: nezdieľa sa rez, otočenie sa neuvádza.

## Rozloženie viacerých dielov
Kusy rovnakého profilu a rovnakého materiálu sa dávajú na spoločné tyče:
jednotky (dvojica / samostatný kus) zoradené podľa spotreby zostupne a
„first fit“. Nejde o optimálne rozloženie, dôležité sú správne miery.
Iný profil alebo materiál = samostatná tyč. Kus, ktorý sa nezmestí ani na
prázdnu tyč, dá jasnú hlášku a plán sa nezostaví. Bez uloženého profilu sa
plán nedá zostaviť.

## Zvyšky tyčí (evidencia)
Databáza API servera, menný priestor `unimo_bar_rests`, jeden záznam na
zvyšok (rovnako ako `unimo_remnants` pri plechoch): profil (kľúč `tube:40x2`),
materiál, dĺžka, miesto (napr. polica), stav `free | used | scrap`. Je len
na stroji a v zálohách databázy, **nie v repozitári**. Pridávať a meniť stav
smie aj Operátor, mazať Správca.
- Zvyšok z plánu sa uloží jedným klepnutím. Nad „Najmenší uložený zvyšok“
  (predvolene 300 mm) ide ako voľný, inak ako odpad. Zvyšok, z ktorého tyč
  vznikla, sa označí ako použitý.
- Plán používa voľné zvyšky rovnakého profilu a materiálu **prednostne pred
  novou tyčou**, od najmenšieho, ktorý sa zmestí, s jeho vlastnou dĺžkou.
  Platí aj zarovnanie začiatku a skľučovadlo.
- Studio samo nevie, či sa tyč naozaj narezala: stav mení človek.

## PDF
`cut-plan-pdf.js` (A4, po slovensky; po anglicky pri anglickom rozhraní):
nadpis, dátum, krátky návod na čítanie, pre každú tyč tabuľka všetkých rezov
(číslo rezu, čo, uhol, od, šírka rezu, do, dĺžka kusa, kus, otočenie) a
zvyšok. **Bez** schémy tyče, súhrnu, údajov firmy a zákazníka. Vzorka s
vymyslenými údajmi: `docs/design/vzorky/rezny-plan-vzorka.pdf`
(`scripts/make_cut_plan_sample.mjs`).

## Príprava na 0.8.0 (bez logiky)
Plán aj záznam zvyšku nesú pole `reserved` s prázdnymi hodnotami:
`rotary_axis`, `window_mm` (okno 2 500 mm), `feed_per_burn` (posun tyče),
`touch_new_end` (nájdenie konca dotykom), `stages` (etapy s prekrytím).
Nič z toho sa zatiaľ nečíta ani nepoužíva; START v režime Profil ostáva
zablokovaný a NC kód sa pre profily negeneruje.

## Alternatívy
Optimálne rozloženie (zbytočne zložité, LuKo chce správne miery), samostatný
súbor plánu na serveri (plán sa vždy dá prepočítať z uložených profilov),
zvyšky tyčí v kľúči `unimo_studio` (zapisuje len Správca, hrozí prepísanie).
