# Vedenie horáka pri profiloch: rýchlosť po povrchu (v0.7.3)

Stav: model v simulácii Studia (`studio/app/js/profile-path.js`). Nič z toho
sa zatiaľ nepoužíva na skutočnom stroji; limity osí sú **nastaviteľné
predpoklady**, nie namerané hodnoty. Návrh vedenia horáka okolo rohov
(`profily-navrh-vedenia-horaka.md`) nebol na počítači `cnc` dostupný, tabuľka
nižšie je vypočítaná modelom zo Studia a pri jeho doplnení sa porovná s
kapitolou 6 návrhu.

## Rozmery stroja (z 3D modelu, LuKo 2026-12-24)

Nula = roh pracovnej plochy 2500 × 1250 mm.

| Údaj | Hodnota |
|---|---|
| Pohyb horáka medzi snímačmi | X −42 … 2542, Y −10 … 1260 (zrážka obmedzí X na 2500) |
| Zdvih Z | 294 mm (guľôčková skrutka 1605, stúpanie 5 mm; nie 1204) |
| Kroky pri 1/8 (1600/ot.) | X 16,977/mm, Y 48/mm (GT2, 50 zubov, prevodovka 3:1), Z 320/mm, A 26,667/° (prevod 6:1) |
| Os tyče | Y 625 mm, výška 130 mm nad roštom, tyč trčí na strane X+ |
| Predné skľučovadlo | priechodné Ø174, valčeky od X 2650, otáčavé časti do polomeru 215 mm |
| Najväčší jokel | 120 × 120 mm |
| Zadné skľučovadlo | drží koniec tyče na ručnom vozíku |
| Motory otáčania | dva naraz (predné aj zadné skľučovadlo, oba 6:1): os A a A2 |
| Vôľa portál/suport – predné skľučovadlo | 25 mm (výšky nižšie) |

Výšky (nad roštom, z 3D modelu; platia s horákom hore, v simulácii sa so Z
nemenia): spodok suportu od 308 mm siaha 125 mm od osi horáka k X+, nosník
portálu od 370 mm siaha 230 mm; valčeky skľučovadla do výšky 308 mm od X 2650,
časti nad 308 mm (až po 345 mm, najvyšší bod pri otáčaní 130 + 215) od X 2701.
Dvojica dielov sa porovnáva, ak výšky nie sú voľné: spodok dielu portálu je
nižšie než horný okraj dielu skľučovadla + zvislá vôľa `keepout_zgap` (predvolene
5 mm; výšky, ktoré sa presne dotýkajú, napr. 308 a 308, sa preto považujú za
prekryté). Také diely sa nesmú priblížiť v X na menej než `keepout_gap` (25 mm).
Ak sa nameria skutočná zvislá vôľa medzi suportom a valčekmi, nastaví sa
`keepout_zgap: 0` a suport potom narazí len na vyššie časti (hranica 2551, teda
nad X 2542). Z toho jadro vypočíta hranicu X (suport proti valčekom: 2650 − 25 −
125 = **2500**; nosník je nad skľučovadlom). Kontroluje sa pre celé Y
(konzervatívne, nosník prechádza celou šírkou).

V kóde: `config/profile-table-sim-overrides.cfg` (simulácia),
`scripts/sim-profile-machine.sh` (zapíše bloky do `machine.cfg` simulácie na
VM). A2 je druhý `[manual_stepper a2]` spojený s osou A voľbou
`follower: a2` v `[cnc_axis a]`: oba motory dostávajú kroky v tom istom
okamihu a jeden stop (E-STOP, STOP, pozastavenie, vypnutie jadra) zastaví
oba. Zrážku s predným skľučovadlom stráži jadro pre každého klienta
(`[cnc_axis a]`: `gantry`, `chuck_parts`, `keepout_gap`, `keepout_zgap`); Studio hranicu
nakreslí červenou.

## Model pohybu

Rez ide po obvode profilu. Pre bod povrchu s normálou pod uhlom θ musí byť os
A pootočená o φ = 90° − θ, aby bol povrch pod horákom vodorovný. Poloha
horáka (Y, Z) je poloha bodu povrchu po otočení. Zadaná rýchlosť v je po
povrchu; z derivácií A, Y, Z podľa dĺžky oblúka vyjde, aké rýchlosti a
zrýchlenia osí treba. Skutočná rýchlosť je v·k, kde k je najmenší pomer
limit/požiadavka (os, ktorá to obmedzuje, sa ukáže v simulácii). Pri rohu sa A
otáča o 90° a Y, Z idú po kružnici okolo stredu rohu (polomer rohu, najmenej
3 mm = ostrý roh).

Limity (nastaviteľné v Prevádzke → Limity osí): Y 200 mm/s a 3000 mm/s²;
Z: 600 ot/min × stúpanie 5 mm = 50 mm/s a 500 mm/s²; A (aj A2) 360 °/s
(360 ot/min motora pri 6:1) a zrýchlenie 360 °/s², ktoré sa pri ťažkých
profiloch dá znížiť (samostatný parameter). Rez pod 50 % zadanej rýchlosti simulácia označí upozornením.

Dve voľby pre jokel (predvolená je „Po stenách“):

- **Plynulo**: A sa otáča cez rohy. Na rovných stenách ide horák v Y, v rohu sa
  točí A a Y, Z idú po kružnici.
- **Po stenách**: tyč stojí, vypáli sa stena od hrany po hranu (vrátane rohov),
  horák zhasne, zdvihne sa o 25 mm, A (a A2) sa otočí o 90°, horák zíde a znova
  prepáli. Rýchlosť po stene je zadaná (obmedzuje len Y), pribudne čas na
  zdvih, otočenie a nové prepálenie.

## Tabuľka (rez 1 jokla, S235, rýchlosť z tabuľky rezných parametrov)

Zadaná rýchlosť 2200 mm/min (steny 3 a 4 mm); „v rohu“ = rýchlosť po povrchu v
rohu.

| Profil | Voľba | Z stúpanie | v rohu | obmedzuje | v rohu mm/min | čas rezu |
|---|---|---|---|---|---|---|
| 40×40×3 | plynulo | 5 mm (1605) | 25 % | Z | 558 | 5,7 s |
| 40×40×3 | plynulo | 4 mm (1204) | 20 % | Z | 446 | 6,2 s |
| 40×40×3 | po stenách | 5 mm | 100 % | – | 2200 | 12,5 s |
| 100×100×4 | plynulo | 5 mm (1605) | 9 % | Z | 202 | 15,9 s |
| 100×100×4 | plynulo | 4 mm (1204) | 7 % | Z | 161 | 17,3 s |
| 100×100×4 | po stenách | 5 mm | 100 % | – | 2200 | 19,0 s |
| 120×120×4 | plynulo | 5 mm (1605) | 8 % | Z | 166 | 19,2 s |
| 120×120×4 | plynulo | 4 mm (1204) | 6 % | Z | 133 | 20,9 s |
| 120×120×4 | po stenách | 5 mm | 100 % | – | 2200 | 21,2 s |

Závery (pri predpokladaných limitoch):

- Pri plynulom jokli je každý roh pod 50 % zadanej rýchlosti: obmedzuje os Z
  (kružnica okolo stredu rohu má polomer až 85 mm, takže Y a Z musia ísť
  rýchlo; os A so 360 °/s už nie je úzke miesto). Skrutka 1605 je oproti
  1204 rýchlejšia o 25 %, ale nestačí.
- „Po stenách“ drží zadanú rýchlosť na stenách a celkový čas rezu je len o
  pár sekúnd dlhší než plynulo, lebo plynulý rez ide rohmi veľmi pomaly.
- Skutočné limity sa musia zmerať na stroji; po ich zadaní sa tabuľka
  prepočíta hneď v simulácii (Prevádzka → Limity osí).

Cena „nájazdu“ (lead-in) pri prepaľovaní stien a vedenie horáka okolo rohov
rieši samostatný návrh; model ho zatiaľ nepoužíva (prepálenie je na začiatku
dráhy).

## Šikmý rez: kus dosadne bez presahu

Šikmý rez cez stenu hrúbky t pod uhlom α sa medzi vonkajšou a vnútornou
plochou líši o `t·tan α·cos(azimut)`. Voľba „Kus A / B dosadne bez presahu“
posunie rez v X o túto odchýlku tak, aby materiál vybraného kusa nepresahoval
rovinu rezu. Dĺžky kusov (napr. 500 / 460) sa o posun zmenia, v pláne sa
ukážu aj pôvodné; spotreba tyče ostáva rovnaká (koniec dvojice sa nehýbe).
Napr. stena 2 mm pri 45° = 2,00 mm, stena 3 mm = 3,00 mm.

## Podpery a neodrezateľný zvyšok

Hodnoty určí LuKo po dokončení stola, preto sú len nastaviteľné: podpery
(poloha X : šírka, v simulácii sa nakreslia a cez ne sa nereže, kolízia sa
hlási), neodrezateľný zvyšok pri skľučovadle (Príprava → Rezný plán, 150 mm
predvolene) a voľba „Pozastaviť pred oddelením kusa“ (horák vypnutý, obsluha
kus zaistí). THC je pri profiloch vypnuté.
