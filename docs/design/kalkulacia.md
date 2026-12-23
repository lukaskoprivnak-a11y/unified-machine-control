# Kalkulácia ceny a ponuka

Krok 7 etapy „Po Histórii“. Cena sa počíta z hotového rozloženia v karte
Príprava → **Cena**. Od v0.6.0 z nej vznikne ponuka (`cenova-ponuka.md`), ktorá sa
v karte História → **Ponuky** porovná so skutočnosťou. Kalkulácie uložené vo
v0.5.0 ostávajú na čítanie pod zoznamom ponúk.

## Z čoho sa cena skladá
| Položka | Výpočet |
|---|---|
| Materiál | účtovaná plocha × hrúbka × hustota × €/kg, alebo podiel z ceny celej tabule |
| Stroj | odhadnutý čas programu (rez, prejazdy, dotyky, prepaly) × €/h |
| Spotrebný materiál | prepaly × €/prepal + minúty oblúka × €/min |
| Príprava | raz na zákazku, aj pri viacerých plechoch |
| Prirážka | percento z nákladov (do v0.5.0 sa volala „marža“, výpočet je rovnaký) |
| Marža | iba sa ukazuje: časť ceny bez DPH, ktorá ostane po nákladoch |
| DPH | percento z ceny, dá sa vypnúť (neplatiteľ) |

Účtovaná plocha: použitý pás plechu (predvolené), celý plech, alebo iba
plocha dielov. Odpad je v prvých dvoch prípadoch zaplatený.

**Zvyšok plechu:** pri použitom páse sa účtuje iba pás, ktorý zákazka zo
zvyšku minie, bez otvorov po starších dieloch. „Celý plech“ znamená celý
zvyšok, tiež bez otvorov. Nevyužitá časť sa pri použitom páse neúčtuje.

Na diely sa materiál delí podľa plochy, ostatné náklady podľa dĺžky rezu.
Zaokrúhľuje sa cena za kus; súčet ponuky je súčet riadkov, takže sedí na cent.

## Rozhodnutia
- **Žiadne vymyslené ceny.** Nezadané sadzby sú nula a obrazovka na ne
  upozorní. Predvolené sú iba DPH 23 %, hustota ocele, rýchlosť prejazdov
  6000 mm/min, 4 s navyše na prepal a platnosť ponuky 14 dní.
- **Sadzby a kalkulácie vidí iba Správca**, aj na čítanie. Rozhoduje server
  (`studio_access`, predpona `/server/studio_history/cost_`), nie obrazovka.
  Databáza rozhrania (`unimo_studio`) sa nehodila, číta ju každý. Sťahovať
  snímku histórie (`*.sqlite3`) preto tiež môže iba Správca.
- **Ukladá sa do databázy Histórie** (`cost_rates`, `cost_quotes`): záloha aj
  obnova ich zahŕňa a porovnanie so záznamami je jeden dotaz.
- **Ponuka si nesie kópiu sadzieb**, neskoršia zmena sadzieb ju nezmení.
- **Sadzby, údaje firmy a logo sú iba na stroji** (tabuľka `cost_rates`). Kód
  neobsahuje žiadne predvolené údaje firmy a `.gitignore` vynecháva
  `*.sqlite3`. Moonraker pri podrobnom logovaní (`-v`) zapisuje celé
  požiadavky aj odpovede; `studio_history` preto pri volaniach `cost_*` nahradí
  obsah značkou `<sanitized>` a audit zapíše iba to, že zmena nastala. Overené
  na skutočnom Moonrakeri cez HTTP aj WebSocket.
- **V PDF a CSV nie sú náklady, sadzby ani marža.**
- **PDF píše vlastný modul** (`pdf.js`), bez knižnice a internetu. Alternatíva
  bola tlač z prehliadača; na iPade a v kiosku nedáva rovnaký výsledok.

## Porovnanie so skutočnosťou
Sčítajú sa ukončené záznamy s rovnakým číslom zákazky (aj prerušené; ukážkové
nie). Kusy sa rátajú iba z dokončených. Čas, prepaly, dĺžka rezu a spotrebný materiál sú zo záznamov, materiál a
príprava z odhadu, sadzby z uloženej kalkulácie.

## Písma v PDF
`inter-pdf-regular.ttf` a `inter-pdf-bold.ttf` sú z pribaleného písma Inter
(OFL 1.1), znaky pre slovenčinu, češtinu, angličtinu a €. Postup (fontTools):

```
fonttools varLib.instancer inter-variable.woff2 wght=400 -o r.ttf   # 700 tučné
pyftsubset r.ttf --unicodes=U+0020-007E,U+00A0-017F,U+2013,U+2014,\
U+2018-201E,U+2022,U+2026,U+20AC,U+2212 --layout-features='' --no-hinting \
--drop-tables+=GDEF,GPOS,GSUB,STAT,gasp --output-file=inter-pdf-regular.ttf
```
Výsledok musí byť obyčajný TTF (nie WOFF2), stráži to `cost_test.mjs`.

## Čas programu (`studio/app/js/job-time.js`)
Jeden odhad pre hlavičku programu, zostávajúci čas, kontrolu súboru aj cenu:
- pohyb s rozbehom a dobehom osí a so spomalením v rohoch, rovnaké pravidlá ako
  plánovač jadra (`max_accel`, `square_corner_velocity`, `minimum_cruise_ratio`,
  limity osi Z),
- celý cyklus `M3` a `M5` z hodnôt horáka: zjazd, dotyk, výška prepálenia, čas
  prepálenia, výška rezu, zdvih; prvý dotyk ide celou dráhou pomaly, ďalšie až
  od `touch_approach` nad známym povrchom,
- čakanie `G4`.

Cena berie hodnoty horáka po použití vybraného materiálu. Program v hlavičke
berie materiál, ktorý je na stroji práve použitý, preto čas súhlasí, keď je
použitý ten istý materiál. Zmena materiálu alebo dotyku čas hneď prepočíta.

**Prečo:** predtým boli tri rôzne čísla (hlavička bez dotykov a rozbehu, zostáva
z priemeru, cena s ručným „časom navyše na prepal“). Polia „rýchlosť prejazdov“ a
„čas navyše“ v sadzbách preto zanikli, inak by sa dotyk rátal dvakrát.

## Obmedzenia
- Odhad času nepozná prestávky obsluhy, opakované zapaľovanie ani výšku, v ktorej
  hlava stála pred štartom.
- Jedna kalkulácia = jedno rozloženie (jeden materiál a hrúbka).
