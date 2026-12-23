## Bezpečnosť na prvom mieste {#safety}

> **E-STOP na obrazovke nenahrádza skutočné tlačidlo.** Pri nebezpečenstve vždy stlač červené tlačidlo na stroji. Musí odpojiť motory aj plazmový zdroj samo, aj keď obrazovka nereaguje.

Pred každým pálením skontroluj:

- v dosahu stroja nikto nie je a na plechu nič neleží,
- kostra (zem) drží na plechu alebo rošte,
- vzduch a plazmový zdroj sú zapnuté, prúd na zdroji sedí s materiálom,
- beží odsávanie alebo voda v stole,
- máš kuklu, rukavice a pevný odev a poruke je hasiaci prístroj.

Počas pálenia od stroja neodchádzaj. Do pracovného priestoru siahaj, až keď stroj stojí a horák je vypnutý. Pri výmene trysky alebo elektródy vypni plazmový zdroj hlavným vypínačom.

## Obrazovka {#screen}

![Karta Prevádzka](run)

Hore je stále viditeľná lišta:

- **Stav stroja:** PRIPRAVENÝ, BEŽÍ, POZASTAVENÝ, TREBA REFEROVAŤ, ALARM alebo E-STOP.
- **Súradnice a materiál**, s ktorými stroj práve pracuje.
- **Prihlásiť:** kto je prihlásený.
- **:power::** vypnutie alebo reštart systému.
- **?:** tento návod, otvorí sa pri obrazovke, na ktorej si. V užšom okne je v ponuke s tromi čiarami.
- **E-STOP:** núdzové zastavenie z obrazovky. Zareaguje hneď na dotyk, bez PIN-u a bez otázky.

Dole sú karty. Na telefóne a v užšom okne ich nájdeš pod tlačidlom s tromi čiarami.

Pod lištou sa ukáže farebný pruh, keď stroj niečo potrebuje. Napríklad referovanie, alebo keď sa stratilo spojenie.

## Zapnutie a vypnutie {#power}

1. Zapni hlavný vypínač a počkaj, kým sa na obrazovke ukáže {studio}.
2. Uvoľni tlačidlo E-STOP, ak je stlačené.
3. Ak je hore pruh **Stroj nie je zreferovaný**, uvoľni dráhu a ťukni na **Referovať (G28)**. Stroj sa pohne ku koncovým spínačom a nájde svoju nulu.

Pri vypnutí ťukni na **:power:** a vyber **Vypnúť systém**. Hlavný vypínač vypni, až keď obrazovka napíše, že je systém vypnutý. Kým beží program alebo sa stroj hýbe, vypnúť sa nedá.

## Prihlásenie {#login}

Bez prihlásenia stroj iba sleduješ. **E-STOP, STOP a POZASTAVIŤ fungujú vždy, aj bez prihlásenia.**

Na všetko, čo strojom hýbe alebo zapaľuje horák, sa treba prihlásiť PIN-om: štart, pokračovanie, posun, referovanie, nulovanie, dotyk a sondovanie.

- **Operátor** riadi stroj, spúšťa programy, vyberá materiál a pripravuje diely.
- **Správca** navyše mení materiály a nastavenia, maže súbory, vidí ceny a spúšťa aktualizácie.

Ťukni na **Prihlásiť** a zadaj PIN. Po prihlásení sa nič nespustí samo, akciu spusti novým ťuknutím. Po piatich nesprávnych PIN-och sa 30 sekúnd čaká.

Prihlásenie platí, kým sa neodhlásiš, a počas rezu nevyprší. Po práci sa odhlás ťuknutím na svoje meno alebo ikonu používateľa. Bežiaci program odhlásenie nezastaví.

## Prevádzka {#run}

![Karta Prevádzka](run)

**Poloha.** Veľké číslo je poloha od nuly plechu, malé je poloha stroja. Ťuknutím na číslo zadáš hodnotu:

- **Presunúť na:** stroj sa tam pohne.
- **Nastaviť polohu:** stroj stojí, posunie sa iba nula.

**Nula** vedľa osi nastaví nulu presne tam, kde stroj stojí. **Nula všetko** to spraví pre všetky osi. **Ísť na X0 Y0** presunie stroj nad nulu plechu v aktuálnej výške, preto najprv skontroluj, že horák do ničoho nenarazí.

**Dotyk materiálu** pustí horák pomaly dole, kým sa nedotkne plechu, a nastaví tam Z0.

**Ručný posun.** Vyber krok 0,1, 1 alebo 10 mm a ťukni na smer. Pri **Plynulo** sa stroj hýbe, kým tlačidlo držíš. **Rýchlo** zapne väčšiu rýchlosť.

**Korekcia posuvu** zrýchli alebo spomalí rez počas behu. 100 % je rýchlosť z programu. **Rýchloposuv** obmedzí prejazdy naprázdno, pri prvom skúšaní programu daj 25 %.

**ŠTART, POZASTAVIŤ, STOP.** Po pozastavení stroj plynule zastaví a horák zhasne, ŠTART pokračuje. **STOP** najprv zastaví stroj a vypne horák, až potom sa opýta: **Ukončiť** alebo **Pokračovať v reze**.

**Karta Plazma** ukazuje, či horák horí, či prišiel signál Arc OK a v ktorej fáze rez je. Chyba sa ukáže na jeden riadok nad náhľadom. Ťuknutím ju rozbalíš, krížikom zavrieš.

## Pálenie krok za krokom {#cut}

1. Polož plech a pripoj kostru.
2. Zreferuj stroj, ak to pýta.
3. V karte **Materiály** vyber materiál a hrúbku a ťukni na **Použiť pre pálenie**. Rovnaký prúd nastav na zdroji.
4. V karte **Súbory** vyber program a ťukni na **Načítať do prevádzky**.
5. Ručným posunom prejdi nad ľavý dolný roh plechu a nastav **Nulu** pre X a Y.
6. Daj **Dotyk materiálu**, aby sedela výška.
7. Pozri náhľad: diely musia byť celé na plechu.
8. Skontroluj okolie, nasaď kuklu a ťukni na **ŠTART**. Kým nevyberieš materiál alebo nepotvrdíš hodnoty nastavené v horáku, program sa nespustí. Ak sa opýta na číslo zákazky, zadaj ho alebo daj **Preskočiť**.

Pri zapnutom cykle prepálenia stroj pri každom dieli sám nájde povrch plechu, zapáli, prepáli a zíde na výšku rezu. Do strán sa pohne až po signáli Arc OK a po čase prepálenia.

Keď hlava plech nenájde, horák ostane vypnutý, Z sa zdvihne a program skončí chybou.

Prvé diely sleduj s rukou pri tlačidle E-STOP.

## Oblúk: Arc OK a strata oblúka {#arc}

**Arc OK** je signál zo zdroja, že oblúk naozaj horí. Stroj sa pohne až po ňom.

- **Horák sa nezapálil.** Stroj skúsi zapáliť znova. Keď sa to nepodarí, program sa pozastaví. Skontroluj zdroj, vzduch, kostru a trysku. Potom **ŠTART** skúsi znova, **STOP** program ukončí.
- **Oblúk zhasol počas rezu.** Stroj zastaví, horák sa zdvihne a program sa pozastaví. **ŠTART** ho znova zapáli a pokračuje z miesta, kde sa rez prerušil.

Ak oblúk zhasína často, pozri tieto príčiny: opotrebovaná tryska alebo elektróda, zlá kostra, málo vzduchu, príliš rýchly posuv alebo krivý plech.

## Pokračovanie po prerušení {#resume}

Keď program skončí predčasne, nad náhľadom sa ukáže **Program bol prerušený** s tlačidlom **Pokračovať…**. Platí to po STOP, E-STOP, strate oblúka aj výpadku prúdu.

1. Ťukni na **Pokračovať…** a vyber, odkiaľ:
   **Od miesta prerušenia**, **Späť po dráhe** (vráti sa o pár milimetrov, rez sa lepšie spojí) alebo **Od riadku / dielu**.
2. Ťukni na **Pripraviť pokračovanie**. V náhľade uvidíš miesto prerušenia aj miesto štartu.
3. Skontroluj, že sa plech neposunul, a ťukni na **Spustiť pokračovanie**. Aj tu treba mať vybraný materiál.

> Po E-STOPe alebo výpadku prúdu stroj nevie, kde stojí. Najprv ho zreferuj. Polohu potvrď ručne iba vtedy, keď si si istý, že sedí.

## Súbory {#files}

![Karta Súbory](files)

- **Nahrať** pridá program (.nc, .gcode) z telefónu, tabletu alebo počítača.
- **Skontrolovať** prejde program bez pohybu stroja a ukáže dĺžku rezu, počet prepálení, čas a rozmer.
- **Načítať do prevádzky** otvorí program na karte Prevádzka. Nič sa nespustí.
- **Zmazať** môže iba Správca.

## Sondovanie {#probe}

![Karta Sondovanie](probe)

**Dotyk materiálu** nájde povrch plechu a nastaví Z0. Pred spustením musí byť horák nad plechom, nie nad dierou ani vedľa plechu.

Vpravo je výsledok posledného merania. Keď stroj plech nenájde, zastaví s chybou, horák ostane vypnutý a Z sa zdvihne.

Po aktualizácii alebo výmene snímača treba raz **Overiť vstup**: stlač snímač rukou, keď ťa o to obrazovka požiada. Bez overenia sa sondovanie nespustí.

Mapa plechu, ak ju stroj má, zmeria krivosť plechu na viacerých miestach a výšku horáka podľa nej upraví.

## Príprava: import výkresu {#prep-import}

![Príprava, import](prep-import)

V Príprave si z výkresu spravíš program bez počítača. Karty idú zľava doprava, **Ďalej** ťa posunie.

Ťukni na **Vybrať súbory DXF**. Môžeš vybrať viac súborov naraz. Obrys musí byť uzavretý, inak ho program vynechá a napíše to.

Ak kreslíš v Autodesk Fusion, nájdeš tu aj postprocesor na stiahnutie. V skutočnom Fusione zatiaľ nebol overený, preto program pred pálením vždy skontroluj v náhľade.

## Príprava: tvary bez výkresu {#prep-shapes}

![Príprava, tvary](prep-shapes)

Jednoduché diely nepotrebujú výkres. Vyber **Kruh, Medzikružie, Obdĺžnik, Štvorec, Trojuholník** alebo **Príruba**, ťukni na rozmer a zadaj číslo.

Diery pridáš v rohoch, v mriežke, na kružnici alebo jednotlivo. Nakoniec ťukni na **Pridať do Kusov**. Často používaný diel si ulož ako šablónu.

Diera menšia ako hrúbka plechu sa plazmou reže zle. Program na to upozorní, lepšie je vŕtať.

## Príprava: počet kusov {#prep-parts}

![Príprava, kusy](prep-parts)

Pri každom diele nastav **Počet**. Diel, ktorý nechceš, odstráň. Tvar vytvorený v Tvaroch sa dá upraviť.

## Príprava: rozloženie na plech {#prep-nest}

![Príprava, rozloženie](prep-nest)

1. Zadaj **šírku a výšku plechu**, alebo vyber zvyšok.
2. Skontroluj **materiál**, podľa neho sa počíta šírka rezu.
3. Nastav **odstup medzi rezmi** a **otáčanie**. Pri brúsenom plechu vyber iba 180°.

Diely sa rozložia samé. Prstom ich môžeš posunúť, ťuknutím vybrať a otočiť. **Červený diel** je príliš blízko pri inom alebo mimo plechu. Kým ho neposunieš, program sa nevytvorí.

Zmena plechu alebo počtu kusov počíta rozloženie znova a ručné úpravy zruší.

## Príprava: horák a tryska {#prep-torch}

![Príprava, horák](prep-torch)

- **Dĺžka nábehu:** horák sa prepáli vedľa dielu a až potom príde na obrys.
- **Presah na konci:** rez prejde kúsok cez svoj začiatok, aby sa diel oddelil.
- **Bezpečná výška Z:** výška prejazdov.
- **Najmenší otvor:** menšie otvory sa nerežú.

Rýchlosť, výšky a čas prepálenia sa berú z tabuľky materiálov.

## Príprava: export a pálenie {#prep-export}

![Príprava, export](prep-export)

Skontroluj náhľad, dĺžku rezu a upozornenia. Potom ťukni na **Uložiť a otvoriť v Prevádzke**. Program sa nikdy nespustí sám.

Ďalej pokračuj podľa kapitoly Pálenie krok za krokom od nastavenia nuly.

## Príprava: cena {#prep-cost}

![Príprava, cena](prep-cost)

Cenu vidí iba Správca. Počíta sa z hotového rozloženia: materiál, čas stroja, spotrebný materiál a príprava. K nákladom sa pridá prirážka a k cene DPH.

- **Prirážka** je percento, ktoré pridávaš k nákladom.
- **Marža** je časť ceny bez DPH, ktorá ti ostane. Prirážka 25 % je marža 20 %.

1. Vyplň sadzby a ulož ich. Zostanú uložené na stroji.
2. Zadaj číslo zákazky, ak ho máš.
3. Ťukni na **Vytvoriť ponuku**.

Keď pri obrazovke stojí zákazník, ťukni na **Skryť náklady**. Ostanú iba ceny.

Pri zvyšku plechu sa počíta iba použitý pás. V sadzbách to vieš zmeniť na celý plech alebo iba plochu dielov.

## Cenová ponuka {#offer}

![Cenová ponuka](offer)

1. Vyber zákazníka zo zoznamu alebo ho vyplň a ulož do zoznamu.
2. Skontroluj dátum, platnosť, termín dodania a platobné podmienky.
3. Pri položkách môžeš zmeniť názov, počet aj cenu. Vlastnú položku (doprava, ohýbanie, zváranie) pridáš tlačidlom pod nimi. Zadaj aj svoj náklad, inak marža nesedí.
4. Zľavu zadaj v percentách alebo v eurách.
5. Ťukni na **Náhľad PDF**. Ponuka sa uloží a dostane číslo.
6. **Stiahnuť PDF** a po odoslaní zákazníkovi **Označiť ako odoslanú**.

![Náhľad ponuky](offer-preview)

Panel **Len pre Správcu** ukazuje náklady, zisk a maržu. Upozorní, keď je cena pod nákladmi alebo pod minimálnou cenou zákazky. V PDF ani v CSV z toho nič nie je.

> Odoslaná ponuka sa už nedá prepísať. **Upraviť ako novú verziu** vytvorí verziu s tým istým číslom a pôvodná ostane uložená.

## Príprava: zvyšky plechu {#prep-rest}

![Príprava, zvyšky](prep-rest)

Po rozložení si ulož, čo z plechu ostane:

- **Odrezať obdĺžnik:** najväčší voľný kus.
- **Celý plech s otvormi:** plech ostane v celku a ďalšie diely sa uložia medzi otvory.
- **Zadať ručne:** kus, ktorý už v dielni máš.

Označenie napíš fixkou aj na plech a zapíš miesto. Neskôr ťukni na **Použiť ako plech**. Keď zvyšok minieš, označ ho ako **Použitý**.

> Pri plechu s otvormi musí nula sedieť presne na tom istom rohu ako predtým. Inak horák zapáli nad dierou.

## História {#history}

![História, záznamy](history)

Každý spustený program sa zapíše sám: zákazka, čas, materiál, počet kusov, dĺžka rezu a výsledok. Ťuknutím na záznam ho otvoríš, doplníš poznámku alebo opravíš číslo zákazky.

Hore vyberieš obdobie alebo hľadáš podľa zákazky. **Export CSV** uloží tabuľku pre Excel. **Prehľady** sčítajú prácu podľa zákazky, dňa, týždňa alebo mesiaca.

## História: spotrebný materiál {#history-cons}

![História, spotrebný materiál](history-cons)

Počítadlá ukazujú, koľko prepálení a minút oblúka má tryska a elektróda za sebou. Po výmene ťukni na **Vymenené**, počítadlo sa vynuluje.

Limity nastavuje Správca podľa návodu výrobcu horáka. Od 80 % limitu sa ukáže upozornenie. Skutočné opotrebovanie vždy skontroluj aj očami.

## História: ponuky a zákazníci {#history-quotes}

![História, ponuky](history-quotes)

Ponuky vidí iba Správca. Hľadať môžeš podľa čísla, zákazníka, zákazky alebo dielu.

**Viac** pri ponuke ukáže odhad a skutočnosť vedľa seba a tlačidlá:

- **prijatá, odmietnutá:** stav odoslanej ponuky.
- **Kopírovať ako novú:** rovnaký obsah s novým číslom a dnešným dátumom.
- **Upraviť ako novú verziu:** zmena odoslanej ponuky.

Skutočnosť sa počíta zo záznamov s rovnakým číslom zákazky. Zadaj ho preto pri štarte programu.

V časti **Zákazníci** je zoznam zákazníkov. Zmena v ňom nezmení ponuky, ktoré už máš uložené.

## Materiály {#materials}

![Materiály](materials)

Vyber materiál a hrúbku a ťukni na **Použiť pre pálenie**. Výšky a čas prepálenia sa pošlú do horáka. **Prúd a tlak vzduchu nastav na zdroji sám.**

Hodnoty mení Správca. Údaje z tabuľky sú začiatok, nie záruka: najprv vyrež skúšobný kus. Hodnoty, ktoré sa osvedčili, označí Správca ako overené.

| Čo vidíš na reze | Čo skúsiť |
|---|---|
| Veľa okují dole, ľahko odpadnú | rezať rýchlejšie |
| Tvrdé okuje, rez nedošiel naspodok | rezať pomalšie, skontrolovať prúd |
| Rez je šikmý | skontrolovať trysku a výšku rezu |
| Prepálenie strieka na trysku | zväčšiť výšku prepálenia |

## Konzola {#console}

Konzola ukazuje správy stroja a prijíma príkazy v G-kóde. Na bežnú prácu ju nepotrebuješ.

> Príkaz sa vykoná hneď a stroj sa môže pohnúť. Píš iba to, čomu rozumieš.

## Nastavenie {#settings}

![Nastavenie](settings)

Vo **Všeobecné** si každá obrazovka nastaví jazyk, svetlý alebo tmavý vzhľad, veľkosť tlačidiel, jednotky a zvuky. Ostatné časti patria Správcovi. Zmena konfigurácie stroja môže ovplyvniť jeho pohyb, preto po nej vždy skúšaj naprázdno.

## Nastavenie: firma a ponuky {#set-offers}

![Firma a ponuky](set-offers)

Údaje firmy vyplní Správca raz a budú na každej novej ponuke. Podľa voľby **Platiteľ DPH** sa zmenia sumy aj text v PDF.

- **Vystavil:** každý používateľ má svoje meno, kontakt a podpis alebo pečiatku.
- **Číslovanie:** číslo ide samo a s novým rokom začne od jednotky. Použité číslo sa nevydá znova, ani keď ponuku vymažeš.
- **Predvolené texty:** platnosť, termín dodania, platobné podmienky a poznámka. V ponuke ich môžeš prepísať.

Údaje sú iba na stroji a v jeho zálohách.

## Aktualizácie {#updates}

![Aktualizácie](updates)

Aktualizáciu spúšťa Správca, keď stroj stojí.

1. Ťukni na **Skontrolovať aktualizácie**.
2. Prečítaj si **Čo je nové** a ťukni na **Aktualizovať**.
3. Počkaj, kým prejdú všetky kroky. Stroj nevypínaj. Obrazovka sa potom načíta sama.

Keď niečo nefunguje, použi **Vrátiť na predošlú verziu**. Aj návrat potrebuje internet.

Ak internet vypadne pri sťahovaní, ostane pôvodná verzia a stroj funguje ďalej. Aktualizáciu potom spusti znova.

## Zálohy {#backups}

![Zálohy](backups)

**Vytvoriť zálohu** uloží konfiguráciu stroja, materiály, používateľov, históriu, sadzby, údaje firmy, zákazníkov a ponuky. Záloha ostáva v stroji, preto si ju z času na čas aj **stiahni** do počítača.

Obnova nahradí terajšie údaje tými zo zálohy. Robí ju Správca.

## Tlač a fréza {#other}

Karty **Tlač** a **Nástroje** sa ukážu iba pri 3D tlačiarni a fréze. Pri tlačiarni nastavíš teploty, ventilátory a filament. Pri fréze vyberáš nástroj, meriaš jeho dĺžku a sleduješ vreteno.

Tento návod popisuje hlavne prácu s plazmou.

## Keď niečo nejde {#trouble}

| Čo vidíš | Čo spraviť |
|---|---|
| **TREBA REFEROVAŤ** | Uvoľni dráhu a ťukni na Referovať (G28). |
| **E-STOP** | Odstráň príčinu, uvoľni tlačidlo, ťukni na Reštartovať riadenie a zreferuj. |
| **ALARM, koncový spínač** | Skontroluj, čo stroj zastavilo. Potom Reštartovať riadenie a zreferovať. |
| **Server neodpovedá** | Je zariadenie na tej istej sieti a je riadiaca jednotka stroja zapnutá? Pripojí sa samo. |
| **Program je mimo pojazdu** | Zle nastavená nula. Nastav X, Y a Z na plechu. |
| **Horák nenašiel plech** | Horák nie je nad plechom, alebo je nula Z príliš vysoko či nízko. |
| **Horák sa nezapálil** | Zdroj, vzduch, kostra, tryska a kábel Arc OK. |
| **Materiál nie je vybraný** | Vyber materiál, alebo potvrď hodnoty nastavené v horáku. |
| **Pýta sa PIN** | Na pohyb stroja sa treba prihlásiť. |
| **Tlačidlo je sivé** | Beží program, stroj nie je pripravený, alebo treba Správcu. |

Keď si nevieš rady, odfoť obrazovku aj s hlásením a zavolaj Správcu. Chybu nikdy neobchádzaj odpojením spínača.
