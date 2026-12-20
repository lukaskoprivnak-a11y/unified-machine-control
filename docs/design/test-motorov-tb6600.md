# Stolový test 3 motorov (NEMA23 57HD4016-01 + 3× TB6600) na Mante M8P v2

Stav: **návrh na schválenie**. Nič sa nenahralo ani nezmenilo. Testovací
konfig je samostatný súbor `config/test-3x-tb6600-manta-m8p-v2.cfg`, žiadna
inštalácia ho nenačíta. Pohyb spúšťa LuKo sám.

## 1. Čo kam pripojiť

Piny sú rovnaké ako v `config/sample-plasma-table-manta-m8p-v2.cfg` a v
`docs/design/k12-hardver-manta.md` (kap. 2). Pre test používame sloty M1, M2,
M3 po sebe:

| Os | Slot | STEP → PUL+ | DIR → DIR+ | EN → ENA+ (nepovinné) |
|---|---|---|---|---|
| X | M1 | PE6 | PE5 | PC14 |
| Y | M2 | PE2 | PE1 | PE4 |
| Z | M3 | PB8 | PB7 | PE0 |

Pozor: v repozitári mám iba **názvy pinov MCU**, nie čísla pinov na pätici
slotu. Slot má pätici typu Pololu: STEP, DIR a EN sú na jednej strane
päticie (strana s vývodmi logiky), pri nich je GND. Presný vývod si **over
multimetrom** (continuity medzi pinom päticie a pinom MCU alebo podľa
popisu na doske / manuálu BTT) skôr, než niečo zapojíš. Ovládač do slotu
**nevkladaj** a motorové svorky slotu nepripájaj.

Signálová zem: PUL−, DIR− (a ENA−) všetkých troch driverov spoj na GND
logiky Manty (GND pri päticiach). Ide o zapojenie so spoločnou katódou.
GND zdroja 12 V (ATX) **nespájaj** s GND Manty: optočleny TB6600 majú
signál oddelený od silovej časti a spoločná zem signálov znamená iba
spoločné mínus PUL−/DIR−/ENA−.

## 2. Stačí 3,3 V?

Odpoveď: **často áno pri pomalom teste, ale nie je to isté**.

- Vstup TB6600 je optočlen s vnútorným odporom navrhnutým pre 5 V
  (výrobcovia uvádzajú budiaci prúd 8–15 mA). Pri 3,3 V potečie zhruba
  5–8 mA, čo mnohé dosky ešte zvládnu, niektoré nie (vynechané kroky,
  smer sa prepíše).
- Pri pomalom stolovom teste (rýchlosť do 20 mm/s, ~800 impulzov/s) je to
  prijateľné. Pre stroj (rušenie z plazmy, vyššie rýchlosti) zostáva v
  platnosti návrh z `k12-hardver-manta.md`: buffer 74ACT244 na 5 V.
- Ak motor kroky vynecháva, trhá alebo nereaguje na smer, nejde o chybu
  konfigurácie: skús kratší a tienený kábel, a pre trvalé riešenie buffer 5 V.
- Zapojenie so spoločnou katódou (PUL+ z pinu MCU, PUL− na GND) je pre
  3,3 V lepšie ako spoločná anóda.

Toto je odborný odhad bez merania na tvojom drivery. Preto test
začni jedným driverom a pomalým pohybom.

## 3. ENA

Pre prvý test odporúčam **ENA nezapájať**. Driver je vtedy stále aktívny
(motor drží). Konfig `enable_pin` preto neobsahuje. Keď budeš chcieť
ovládať ENA, pridaj `enable_pin: !PC14` (X), `!PE4` (Y), `!PE0` (Z), ENA−
na GND logiky. Pozor: ENA aktívny znamená motor voľný.

## 4. Nastavenie TB6600 (1,0 A, 8 mikrokrokov)

Na bežnej modrej doske TB6600 je 6 prepínačov: S1–S3 mikrokrok, S4–S6
prúd. Tabuľka na pôvodnej doske býva takáto, **vždy ju porovnaj s tabuľkou
vytlačenou na tvojom drivery**, varianty sa líšia:

| Nastavenie | S1 | S2 | S3 |
|---|---|---|---|
| 8 mikrokrokov (1600 imp/ot) | OFF | ON | OFF |

| Prúd | S4 | S5 | S6 |
|---|---|---|---|
| 1,0 A | ON | OFF | ON |

Konfig počíta s `microsteps: 8`. Ak by tabuľka na tvojom drivery bola
iná, nastav podľa nej a zmeň `microsteps` v konfige tak, aby súhlasil.
Prúd 1,0 A je polovica menovitého prúdu motora a pre test bez záťaže
dosť.

## 5. Napájanie a bezpečnosť

- TB6600 z ATX 12 V: povolené napätie je 9–42 V, 12 V je v poriadku
  (menší krútiaci moment). Poistka v prívode 12 V ku všetkým driverom (napr.
  5 A rýchla) a **vypínač alebo stýkač v prívode driverov ako hardvérový
  E-STOP**, nezávislý od softvéru. Studio ani jadro E-STOP nenahrádzajú.
- ATX sa spustí prepojením zeleného vodiča PS_ON na čierny (GND);
  použi spínač, nie trvalé prepojenie.
- Manta zostáva na vlastnom 24 V adaptéri.
- Motor odpájaj a pripájaj len pri vypnutom napájaní driverov.
- Najprv jeden driver a jeden motor, potom ďalšie.
- Firmvér do dosky ani žiadny pohyb sa nespúšťa automaticky.

## 6. Spustenie testu v Studiu

Po schválení: skopíruj testovací konfig ako `machine.cfg` (po zálohe
existujúceho), doplň `serial:` podľa `ls /dev/serial/by-id/`, reštartuj
jadro. V Studiu: Nastavenie → Stroj → **Test motora**: vyber os, vzdialenosť
(predvolene 10 mm = štvrť otáčky, pretože `rotation_distance: 40`) a
rýchlosť (5 mm/s). Pred pohybom sa zobrazí varovanie a pohyb sa spustí
až tlačidlom „Pohnúť“. Os nemusí byť referovaná, jej poloha sa iba
vyhlási za platnú (`SET_KINEMATIC_POSITION`). Ručný pohyb (Jog) po
„Nastaviť aktuálnu pozíciu“ funguje rovnako (konfig má `endstops: False`).
Ak sa niektorá os točí opačne, pridaj alebo odober `!` na jej `dir_pin`.
