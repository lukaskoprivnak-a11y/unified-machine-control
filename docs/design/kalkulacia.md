# Kalkulácia ceny a ponuka

Krok 7 etapy „Po Histórii“. Cena sa počíta z hotového rozloženia v karte
Príprava → **Cena**, uložená kalkulácia sa v karte História → **Kalkulácie**
porovná so skutočnosťou.

## Z čoho sa cena skladá
| Položka | Výpočet |
|---|---|
| Materiál | účtovaná plocha × hrúbka × hustota × €/kg, alebo podiel z ceny celej tabule |
| Stroj | (rez / rezný posuv + prejazdy / rýchlosť prejazdov + prepaly × (čas prepálenia + čas navyše)) × €/h |
| Spotrebný materiál | prepaly × €/prepal + minúty oblúka × €/min |
| Príprava | raz na zákazku, aj pri viacerých plechoch |
| Marža | percento z nákladov |
| DPH | percento z ceny, dá sa vypnúť (neplatiteľ) |

Účtovaná plocha: použitý pás plechu (predvolené), celý plech, alebo iba
plocha dielov. Odpad je v prvých dvoch prípadoch zaplatený.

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
- **Jedna kalkulácia na číslo zákazky**, prepísanie sa potvrdzuje. Kalkulácia
  si nesie kópiu sadzieb, neskoršia zmena sadzieb ju nezmení.
- **V PDF a CSV nie sú náklady, sadzby ani marža.**
- **PDF píše vlastný modul** (`pdf.js`), bez knižnice a internetu. Alternatíva
  bola tlač z prehliadača; na iPade a v kiosku nedáva rovnaký výsledok.

## Porovnanie so skutočnosťou
Sčítajú sa ukončené záznamy s rovnakým číslom zákazky (aj prerušené; ukážkové
nie). Čas, prepaly, dĺžka rezu a spotrebný materiál sú zo záznamov, materiál a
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

## Obmedzenia
- Odhad času neráta s rozbehom a dobehom osí, pri malých dieloch je skutočný
  čas dlhší. Vyrovná sa „časom navyše na prepal“ podľa porovnania v Histórii.
- Jedna kalkulácia = jedno rozloženie (jeden materiál a hrúbka).
