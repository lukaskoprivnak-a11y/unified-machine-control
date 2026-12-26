# Unimo Studio – profily (rúry a joklové): návod pre operátora (verzia 0.8.1)

Tento návod popisuje režim **Profil** v Príprave a Prevádzke. Od
**0.8.0** sa profily pália v simulácii (kap. 4e); na skutočnom stroji je
pálenie zablokované, kým ho Správca nepovolí. Profily pripravíš, rozložíš na
tyče, spočítaš cenu a pozrieš si **simuláciu** (kreslenie do stroja nič
neposiela).

## 1. Prepnutie režimu
Hore v Príprave aj v Prevádzke je prepínač **Plech | Profil**. Režim je jeden
pre celý systém a nedá sa prepnúť počas behu programu. Plech funguje ako
doteraz.

## 2. Karty Prípravy v režime Profil
Karty sú rovnaké a v rovnakom poradí ako pri plechu:

1. **Import** – nahraj súbor STEP s rúrou alebo joklom. Skontroluj rozpoznané
   rozmery (priemer/šírka, stena, dĺžka, uhly koncov, otvory) a ulož.
2. **Tvary** – rúru alebo jokel zadáš rozmermi bez STEP: rozmery, stena, dĺžka,
   uhly oboch koncov (0° = kolmý rez), otvory (priemer, poloha od začiatku,
   smer). Pri jokle vyber, ktorou stranou smeruje šikmý rez. Zle zadané hodnoty
   program vysvetlí a nič neuloží. Uloží sa rovnaký záznam ako po importe STEP.
3. **Kusy** – zoznam uložených profilov: počet (tlačidlá − a +, alebo číslo),
   **Otvoriť** (úprava), **Odstrániť**, začiarkavacie pole = patrí do plánu.
   Dole je súčet kusov, metrov a približných kilogramov.
4. **Rozloženie** – kusy na tyčiach, pozri časť 3.
5. **Horák / tryska** – rezné parametre podľa materiálu a hrúbky steny (prúd,
   posuv, prepálenie, výška, šírka rezu). Ukážkové hodnoty sú **vymyslené** –
   uprav ich pre svoj zdroj. Dole vidíš, ktorý riadok platí pre ktorý profil.
6. **Export / Páliť** – NC kód sa pre profily zatiaľ **nevytvára**, tlačidlá sú
   zablokované a stránka to vysvetľuje. Je tu simulácia (časť 4).
7. **Cena** – cena za meter alebo kilogram, rezy (rovné a šikmé), manipulácia.
   Jedna ponuka môže mať plechy aj profily. Sadzby vidí iba oprávnený používateľ.
8. **Zvyšky** – evidencia zvyškov tyčí podľa profilu, materiálu, dĺžky a miesta.

## 3. Rozloženie na tyčiach (3D)
* Každá tyč (predvolene 6 m) je nakreslená celá, vždy na šírku obrazovky, so
  **skutočnými dielmi** (otvory, šikmé konce), každý diel má číslo a dĺžku.
  Vidieť aj **zvyšok** a **skľučovadlo** (posledných 150 mm). Priečny rozmer
  tyče je kvôli čitateľnosti zväčšený – je to napísané pod obrázkom, dĺžky sú
  v mierke.
* **Ťuk na diel** otvorí detail: otáčaj ťahom prsta (myšou), približuj dvoma
  prstami (kolieskom). Tlačidlo **Celá tyč** ukáže celú tyč, **Kus** späť na diel.
* **Presúvanie:** uchop diel (alebo pár) a pusti ho na inom mieste tej istej
  tyče alebo na inej tyči rovnakého profilu a materiálu (aj do zóny „Nová tyč“).
  Rezy, zvyšok, etapy a cena sa **hneď prepočítajú**. Bez ťahania to ide aj
  tlačidlami **Posunúť doľava/doprava** a výberom **Na tyč**.
* **Pár / jednotlivé kusy:** šikmé kusy ležia v dvojiciach (A a B) so zdieľaným
  šikmým rezom. „Presúvať pár spolu“ ich drží pokope. „Presúvať jednotlivé
  kusy“ pár rozdelí – program potom ukáže, **o koľko mm viac tyče sa spotrebuje**.
* Ak sa diel na tyč **nezmestí**, presun sa odmietne s vysvetlením (koľko treba
  a koľko je voľné) a nič sa nezmení.
* **Zoradiť automaticky** vráti automatické poradie, **Späť** vráti posledný
  krok. Ručné poradie sa **uloží** a samo sa nikdy nezmení.
* Pod obrázkom je tabuľka všetkých rezov a PDF rezného plánu.

## 4. Prevádzka: stôl a simulácia
V Prevádzke v režime Profil vidíš **celý stôl** s tyčou, horákom a skľučovadlom
(rozmery stola sú z konfigurácie stroja). Tyč leží pozdĺž osi X na stole,
voľným koncom pod horákom, zvyšok presahuje za stôl. Dva pohľady: celok a
detail horáka (v mierke).

**Jeden väčší obraz** a tlačidlo **Celá tyč / Horák**, ktoré prepína pohľad
(Celá tyč: stôl, celá 6 m tyč, skľučovadlo a horák bez orezania; Horák: detail v
mierke). Text o etape a reze je priamo na obraze aj nad ním, takže ho vidíš bez
posúvania. Hore je **jedno** krátke upozornenie (SIMULÁCIA, nič sa nepošle,
ŠTART a NC kód profilov sú zablokované). Nápisy sa neprekrývajú.

* **Hrať / Pauza / Od začiatku**, rýchlosť 1×, 5×, 20×, 100×, **posuvník času**,
  výber **Prejsť na rez**. Vidieť horák, jeho dráhu, otáčanie tyče, už vypálené
  rezy a odpadnuté diely. Pri jokle sa horák v rohoch dvíha.
* **Etapy:** vypáli sa časť nad stolom v okne pálenia (predvolene 2 500 mm od
  voľného konca), tyč sa posunie dovnútra o vypálenú dĺžku a pokračuje sa.
  Tabuľka ukazuje počet etáp aj polohy posunov (pri 6 m a okne 2 500 mm môžu
  byť tri).
* **Nastavenie scény:** výška osi nad stolom (150 mm), poloha tyče naprieč
  stolom, strana presahu, dĺžka okna. Program **varuje**, ak by sa tyč pri
  otáčaní dotkla stola, vyšla mimo stôl, okno je dlhšie než dosah horáka, alebo
  kus nie je v okne dosiahnuteľný.
* Obraz je vždy označený **SIMULÁCIA**. Nič sa neposiela do stroja, ŠTART pre
  profily je zablokovaný aj na serveri.
* **E-STOP, STOP, ŠTART a POZASTAVIŤ** ostávajú na rovnakom mieste, 3D ich
  nezakrýva.

## 4a. Os A a pomocné osi (od 0.7.2)
Stroj bez týchto osí sa správa presne ako doteraz. Os A a pomocné osi vzniknú
tak, že v **sprievodcovi (krok Doska → Výstupy motorov)** priradíš výstupu
motora úlohu. Počet výstupov je z vybranej dosky (M8P: M1 až M8).

* **Úlohy výstupov:** nepoužitý, X, X2 (druhý motor portálu), Y, Y2, Z, Z2,
  otočná os A, pomocná lineárna os (mm), pomocná otočná os (°). Pomocnú os
  pomenuješ sám (napr. Posuv tyče, Stôl). Jeden výstup poháňa jeden motor a
  X, Y, Z či A má každá len jednu úlohu: obsadený výstup alebo rola je
  zašedená a pri nej je napísané prečo. Dvakrát zadaný pin sprievodca
  nepustí. Nakreslená doska ukáže, čo ktorý výstup robí.
* **Nastavenie osi:** pri otočnej osi sú **kroky na stupeň** a pole pre
  **prevod**, nie kroky na mm; driver, mikrokrok, smer, rýchlosť, zrýchlenie,
  vôľa prevodu, rozsah (lineárna) a referovanie (žiadne / min / max koncový
  spínač). Os A nemá koncové spínače. Pri X + X2 sú dva koncové spínače na
  vyrovnanie portálu.
* **Prevádzka:** zobrazia sa len nastavené osi: poloha, **Nula** a ručný posun.
  Os A: otáčanie o 0,1° / 1° / 10° / 90°, **Otočiť na** 0 / 90 / 180 / 270° a
  **Zarovnanie jokla dotykom** (Dotyk 1, Dotyk 2, Vypočítať sklon, Zarovnať:
  z dvoch dotykov hornej steny sa vypočíta sklon a os A sa o neho opraví).
  Pomocné osi sa v tejto verzii hýbu **len ručne**, program ich neriadi.
* **Ochrana horáka:** os A sa otočí len vtedy, keď je horák nad najvyšším
  bodom profilu pri otáčaní plus rezerva. Inak jadro otáčanie **odmietne s
  vysvetlením** (to platí aj pre API a konzolu, nielen pre Studio).
* **Nastavenie → Osi:** geometria osi A (poloha Y, výška nad stolom, rezerva,
  najväčší polomer, neprepáliteľná dĺžka a najväčší priemer skľučovadla),
  **Zmerať os dotykom** a **Kalibrácia prevodu** (otoč o zadaný uhol, zadaj čo
  sa skutočne otočilo, dostaneš opravenú hodnotu a po zálohe ju zapíšeš do
  configu).
* **E-STOP, STOP a obmedzenia:** E-STOP a STOP fungujú bez prihlásenia a
  zastavia aj tieto osi; pohyb osí vyžaduje prihlásenie, limity a ochrana
  horáka platia pre všetky.
* **Simulácia na VM:** os A a pomocné osi sa dajú nastaviť v sprievodcovi cez
  **Použiť v simulácii** (sprievodca na simulovanom stroji **nikdy** nezapíše
  config skutočnej dosky). Príkaz `SIM_PROFILE Y= Z= TILT= [WIDTH=] [AXIS=a]
  [OFF=1]` vytvorí virtuálnu šikmú hornú stenu profilu pre dotyk; sondu treba
  najprv overiť (Sondovanie → Overiť vstup, v simulácii cez `SIM_INPUT`).
* **START a NC kód profilov** zostávajú zablokované do 0.8.0.

## 4b. Rozmery stroja, A2, rýchlosť po povrchu (od 0.7.3)
* **Rozmery stroja** sa berú z jadra (config `[cnc_axis a]`): pracovná plocha
  (nula = jej roh), výška a poloha osi tyče, predné skľučovadlo (otvor,
  poloha valčekov, polomer otáčavých častí). Na VM ich simulácia nastaví
  skriptom `scripts/sim-profile-machine.sh` (rozmery z 3D modelu stroja).
  Všetko je nastaviteľné v Prevádzke a v Nastavení → Osi; hodnota, ktorú
  zmeníš, ostane, ostatné sledujú stroj. Nepoužívať na skutočnom stroji,
  kým sa rozmery nezmerajú.
* **A2:** druhý motor osi A (zadné skľučovadlo). V sprievodcovi má výstup
  úlohu „A2“; oba motory dostávajú kroky naraz a jeden stop, E-STOP alebo
  chyba zastaví oba.
* **Zrážka s predným skľučovadlom:** jadro nepustí portál ďalej než
  podľa výšky (suport od 308 mm siaha 125 mm, nosník od 370 mm 230 mm; valčeky skľučovadla od X 2650 do 308 mm, vyššie časti od X 2701 do 345 mm; vôľa 25 mm), pri týchto predpokladoch X 2500; platí pre každého
  klienta. Hranica je v 3D červená.
* **Rýchlosť po povrchu:** simulácia počíta, ako rýchlo musia ísť osi A/A2, Y a Z
  pri zadanej rýchlosti rezu (vrátane Z skrutky 1605). Skutočná rýchlosť sa
  píše pri pálení; keď klesne pod 50 %, objaví sa upozornenie. Limity osí
  (Prevádzka → Limity osí) sú zatiaľ predpoklady.
* **Jokel** (predvolene „Po stenách“): „Plynulo“ (A sa točí cez rohy, Y a Z idú po kružnici okolo
  stredu rohu) alebo „Po stenách“ (tyč stojí, vypáli sa stena vrátane
  rohov, horák zhasne, zdvihne sa, A sa otočí o 90° a znova prepáli).
* **Šikmý rez (Príprava → Rezný plán):** voľba „Kus A / B dosadne bez
  presahu“ posunie rez o `hrúbka · tan α · cos(azimut)`; dĺžky 500 / 460 sa
  zmenia a pôvodné sú v zátvorke.
* **Podpery a pauza:** podpery (X:šírka) sa v simulácii nakreslia a cez ne sa
  nereže; „Pozastaviť pred oddelením kusa“ vloží pauzu s vypnutým horákom.
  THC je pri profiloch vypnuté. Podrobnosti a tabuľka:
  `docs/design/vedenie-horaka-rychlosti.md`.

## 4d. Osi v Prevádzke (od 0.7.5)
* **Poloha:** pod X, Y, Z sú všetky ďalšie osi (A, pomocné osi) rovnakým
  štýlom: názov, hodnota v mm alebo °, **Nula**. „poloha neznáma“ po štarte a
  „+ A2“ (druhý motor osi A) sú len malé značky pri názve.
* **Ručný posun:** vyber os, krok (0,1 / 1 / 10, pri otočnej osi aj 90°) a
  stlač **−** alebo **+**. Pri osi A sú v jednom riadku tlačidlá **Otočiť na
  0 / 90 / 180 / 270°**. **Zarovnanie jokla dotykom** je len v režime Profil.
  V režime Plech sú ďalšie osi zložené pod „Ďalšie osi“.
* **Názvy s diakritikou** („Posuv tyče“, „Stôl“) sú povolené; v config
  súbore má sekcia ASCII názov a zobrazený názov je v riadku `label`.
* **ŠTART v režime Profil** na skutočnom stroji ostáva zablokovaný do povolenia
  Správcom (od 0.8.0, kap. 4e). Ak os A nie je nastavená, napíše „Najprv nastav
  otočnú os“ s tlačidlom do Nastavenie → Osi.

## 4e. Pálenie profilov (od 0.8.0)
Pálenie profilov beží **v simulácii na VM**; na skutočnom stroji je zablokované,
kým ho Správca výslovne nepovolí (nižšie).

* **Panel „Pálenie profilu“** je v Prevádzke v režime Profil. Hore: kde sa
  stroj nachádza (simulácia / skutočný stroj a čo je povolené), **kontroly
  pred ŠTARTOM** (materiál, X Y Z zreferované, Nula osi A, výška tyče dotykom,
  pri jokli vyrovnanie dotykom na dvoch miestach, kolízie a rozsahy). Čo chýba,
  vypíše; kým niečo chýba, tlačidlá sú zamknuté.
* **Suchý beh** (horák vypnutý) je pri novom programe ponúknutý ako prvý.
  Server mu zablokuje výstup horáka (program nesmie mať M3/M4/M5).
* **ŠTART etapy N** nahrá na stroj program etapy a spustí ho. Pálenie používa
  cyklus prepálenia a Arc OK rovnako ako plech. Medzi rezmi sa tyč otáča len so
  zdvihnutým horákom. **POZASTAVIŤ, STOP, E-STOP** a strata oblúka zastavia aj
  os A (A2) a vypnú horák.
* **Etapy:** okno pálenia je predvolene najviac 2 500 mm od voľného konca.
  Po vypálení okna horák zhasne a zdvihne sa. Studio napíše, **o koľko mm
  posunúť tyč ručne**, a čaká na „Posunuté, pokračovať“. Potom **Dotyk**:
  nájde nový koniec tyče a výšku, pri jokli tyč vyrovná dotykom na dvoch
  miestach; po kontrole („Skontrolované, pokračovať“) ide ďalšia etapa.
* **Prerušené?** „Pokračovať od začiatku rezu“ vypáli prerušený rez znovu od
  jeho začiatku.
* **Poradie a tvar rezov:** najprv otvory kusa, potom oddelenie kusa. Rúra:
  rovný rez (os A sa otočí raz dokola + presah 3 mm), šikmý rez (ľubovoľný
  smer sklonu), otvory (aj „cez obe steny“: najprv steny privrátené k horáku,
  potom sa tyč otočí o 180° a vypália sa druhé steny). Jokel (aj s otvormi
  v rovných stenách a so šikmým rezom ľubovoľného smeru): predvolene **Po stenách** (stena sa vypáli aj s rohmi, horák
  zhasne, zdvihne sa, tyč sa otočí o 90°), voliteľne **Plynulo** (v rohu sa
  tyč otáča a horák ide po oblúku). X, Y, Z a A idú súčasne, rýchlosť je po
  povrchu; každá os má vlastné limity (Nastavenie osí).
* **Živé zobrazenie:** poloha horáka, os A, etapa a zostávajúci čas; História a
  cena zapíšu skutočne vypálené kusy.
* **Skutočný stroj – dve samostatné povolenia Správcu** (Nastavenie → Prístup,
  predvolene vypnuté): **Povoliť suchý beh profilov** a **Povoliť pálenie
  profilov**. Bez nich server program profilu nespustí. Rozlíšenie „simulácia“
  podľa konfigurácie jadra: pozri `docs/design/palenie-profilov.md`.
* **Skúška osi A na stole** (Nastavenie → Osi, os A): otočí len A (a A2),
  pomaly, o zvolený uhol (±10 / ±45 / ±90°), bez pohybu X, Y, Z a bez ich
  referovania. Ak Z nie je zreferované, výška horáka sa nekontroluje: skúšaj bez
  tyče alebo s odobratým horákom.

### Opravy a doplnenia v 0.8.1
* **Súradnice stroja.** Program profilu beží v súradniciach stroja (nezávisle od
  G54–G59); výšky sa počítajú od osi A (výška osi nad stolom + polomer tyče +
  výška rezu). Pred ŠTARTOM Studio overí, že program leží v rozsahu osí stroja.
* **Bezpečné výšky od vrchu tyče.** Horák nikdy rýchlo nezíde pod vrch tyče
  plus rezerva; prepálenie v dráhe A prebieha z výšky nad tyčou (bez
  dotykového cyklu plechu) a po M5 sa zdvihne na bezpečnú výšku vzhľadom na
  tyč, nie na rošt. Ručné otáčanie A počas programu ostáva zakázané; režim dráhy
  zapne len program, ktorý beží.
* **Výška tyče sa meria dotykom.** Kontrola „Výška tyče zmeraná dotykom“ sa
  splní len po úspešnom dotyku (`CNC_AXIS_TOUCH MODE=axis`); zruší ju zmena
  tyče, posun tyče, nové referovanie a zmena geometrie. Polomer tyče sa
  nastaví automaticky z profilu. Tlačidlo **Zmerať výšku dotykom** vykoná celé
  meranie (v simulácii si vytvorí virtuálnu tyč aj overenie vstupu sondy).
  Jokel sa pred meraním otočí na A = 0 (najbližší celý obrat).
* **Po STOP, chybe alebo zrušení** sa režim dráhy A vždy vypne (aj pri chybe
  programu) a os A sa dá otáčať rukou; POZASTAVIŤ režim nevypne, program
  pokračuje od miesta zastavenia. V režime Profil funguje po POZASTAVIŤ
  tlačidlo Pokračovať.
* **Zrušenie** už nehlási „Unknown command: CANCEL_PRINT“ (príkazy PAUSE,
  RESUME, CANCEL_PRINT jadro vždy pozná).
* **Etapy** po meraní medzi etapami pokračujú ďalšou etapou (Studio sa už
  nevráti na etapu 1).
* **Nové v 0.8.1:** otvory v rovných stenách jokla, šikmý rez v každej
  orientácii, otvory cez obe steny (pozri kap. 4e vyššie).
* **Čo ešte nie je hotové:** ŠTART na skutočnom stroji ostáva zablokovaný;
  koncový dotyk tyče, čas otvorov v simulácii a poloha otvorov otočeného kusa
  sa overia až na stroji.

## 4f. Prevádzka v režime Profil – jednoduchá (od 0.8.2)
Prevádzka v režime Profil vyzerá a ovláda sa ako Prevádzka pre plech.

* **Stred: iba 3D pohľad** (rovnako veľký ako pri plechu). Vidno stôl, tyč,
  skľučovadlo a výrazný horák v skutočnej polohe stroja, naživo pri ručnom
  posune, suchom behu aj pálení; tyč sa otáča podľa osi A. Hotové rezy sú
  zelené, aktuálny oranžový, zostávajúce modré. Tlačidlá v rohu pohľadu:
  **Celý stôl**, **Sledovať horák** (pri spustení sa zapne sama; horák
  nezmizne zo záberu ani za tyčou) a **Popisy** (popisy v scéne, predvolene
  vypnuté).
* **Vľavo** poloha osí, Nula, Domov. **Vpravo** ručný posun, korekcia, plazma;
  Posuv tyče a Stôl len ak sú v stroji nastavené.
* **Dole úzky riadok:** názov dielu, materiál a stena, etapa 1/2, rez 2/5, čas
  a priebeh. Pred štartom len prvá nesplnená podmienka s tlačidlom, ktoré ju
  vyrieši („Zmeraj výšku tyče“, „Nastav nulu A“, „Otvoriť tabuľku horáka“…),
  alebo „Pripravené“. Ťuknutím na riadok sa otvoria všetky podmienky. Medzi
  etapami riadok napíše presnú mieru posunu tyče a tlačidlo na potvrdenie.
  Prerušený rez ponúkne „Pokračovať od začiatku rezu“ sám.
* **Pod ním veľké tlačidlá:** Suchý beh, ŠTART, POZASTAVIŤ, STOP (jediný ŠTART).
  Všetky bezpečnostné kontroly ostávajú. Všetko sa zmestí bez posúvania
  stránky na 1280×1024 aj na iPade na šírku.
* **Prehrávanie simulácie** (posuvník, rýchlosti), tabuľka etáp, výber rezu a
  nastavenia scény sú v **Príprava → Export / Páliť**.

### Materiál je povinný (0.8.2)
* Pri importe STEP je **materiál povinný** výber (z materiálov tabuľky Horák /
  tryska); bez neho sa diel neuloží. Pri otvorení starého dielu bez materiálu
  ho Studio vypýta, nedopĺňa ho potichu (aj tlačidlo „Zvoľ materiál“ v riadku).
* Hlásenie „V tabuľke horáka chýba riadok“ napíše diel, materiál a stenu a má
  tlačidlo, ktoré otvorí tabuľku. Hodnoty tabuľky (prúd, posuv, prierazenie,
  výška, šírka rezu) sa používajú v programe pálenia; po ich zmene sa kontrola
  aj program prepočítajú hneď a starý Suchý beh prestane platiť.
* Horná lišta v režime Profil ukazuje materiál a stenu profilu.

## 4c. Zoznam osí a predvoľba „Môj stroj“ (od 0.7.4)
Osi pridávaš v **zozname osí** bez návratu do kroku Doska: v sprievodcovi je to
krok 8 „Osi a výstupy motorov“, a rovnaký zoznam otvoríš aj v
**Nastavenie → Osi → „Osi a výstupy: + Pridať os“** bez prechodu celým
sprievodcom.

* **Počítadlo** hore ukazuje obsadené výstupy dosky, napr. „6 z 8“. Počet
  výstupov je z vybranej dosky (M8P: M1 až M8) a dajú sa obsadiť všetky.
* **+ Pridať os:** vyberieš úlohu (X, X2, Y, Y2, Z, Z2, A, A2, pomocná
  lineárna alebo pomocná otočná os) a výstup; pomocná os dostane názov.
  Úloha, ktorá už existuje, alebo druhý motor bez hlavnej osi je zašedený a
  pri ňom je napísané prečo. Obsadený výstup sa nedá vybrať dvakrát.
* **Karta osi:** výstup (zmena presunie motor na iný voľný výstup), smer
  (Normálny / Invertovaný), **Upraviť** a **Odstrániť**. Hlavné osi X, Y, Z sa
  nedajú odstrániť (stroj ich potrebuje), len presunúť na iný výstup.
  Odstránenie A odstráni aj A2.
* **Súbežné motory** (X2, Y2, Z2, A2) preberú nastavenie hlavnej osi (krok,
  prúd, driver, prevod); samostatne sa im mení len výstup a smer.
* **Použiť v simulácii** (v zozname osí alebo v zhrnutí) zapíše osi do
  simulovaného stroja; po reštarte jadra sa ukážu v Prevádzke (A, A2 a
  pomocné osi) a prežijú reštart. X2, Y2, Z2 sú motory osí X, Y, Z.
* **Predvoľba „Môj stroj“:** jedným tlačidlom X, X2, Y, Z, A, A2 na M1–M6,
  kroky a prevody z 3D modelu (X 16,977 / Y 48 / Z 320 st/mm, A 26,667 st/°
  pri 6:1), motory 2,0 A, rozmery X −42…2542, Y −10…1260, Z 294. Všetko sa dá
  zmeniť. Rozmery sú simulačné: na skutočnom stroji ich najprv zmeraj.
* Obrazovka osi A: „Priemer obrobku“ je v nej s vysvetlením (z neho sa počíta
  bezpečná výška horáka pri otáčaní). Sprievodca sa správa rovnako na iPade na
  šírku, na výšku aj pri 1280 × 1024: dlhý formulár sa posúva, nič sa neorezáva.
* **Zrážka s predným skľučovadlom:** vôľa v X (`keepout_gap`) a zvislá vôľa
  (`keepout_zgap`, predvolene 5 mm) sú samostatné čísla.

## 5. 3D alebo 2D
Kreslí sa **v zariadení, kde je Studio otvorené**, bez internetu a bez cudzej
knižnice. Na slabom zariadení (Raspberry s dotykovou obrazovkou) sa použije
jednoduchý 2D pohľad. Voľba je v **Nastavenie → Všeobecné → Zobrazenie
profilov** (Automaticky / Vždy 3D / Vždy 2D).

## 6. Číslovanie verzií
Testovacia verzia na VM je `vX.Y.Z-rc`; na Raspberry príde rovnaký kód ako
stabilná `X.Y.Z` až po schválení. 0.8.0 = plne pripravené rezanie profilov,
0.9.0 = ovládanie posuvného stola, 1.0.0 = finálna verzia.

## 7. Verzia 0.8.3: stroj, import, Tvary, trysky, poloha plechu
* **Nastavenie → Stroj** (od 0.8.5 len číta `machine.cfg`): každá hodnota stroja s názvom sekcie a kľúča, model GLB (nahrá sa a zjednoduší; uzly sa priradia osiam, známe názvy `os_X`, `os_Y`, `os_Z`, `os_A` samé). Rozmery stroja sú **len v `machine.cfg`** (sekcie `[table]`, `[plate_stop N]`, `[chuck]`), pozri `docs/navod-machine-cfg.md`. Export a import profilu a tlačidlo „Použiť v jadre“ zanikli.
* **Typ úlohy** sa volí len v karte **Tvary** (Plech / Profil); program si ho pamätá. Karty Prípravy: Import, Tvary, Rozloženie, Horák / tryska, Export / Páliť, Cena, Zvyšky.
* **Import:** naraz viac súborov DXF a STEP; pod tlačidlom zoznam s náhľadom, typom (plech / rúra / jokel), rozmerom, materiálom (povinný), počtom, „Zahrnúť“, „Otvoriť“, „Odstrániť“. Ohnutý plech sa odmietne s vysvetlením.
* **Tvary profilu:** každý koniec zvlášť – rovný, šikmý (uhol + natočenie) alebo **sedlo na rúru** (priemer druhej rúry, uhol, 0° = T). Ukáže sa obrázok, hĺbka sedla a medzera pri stene. Otvory kruh / štvorec / obdĺžnik. Živý 3D náhľad s kótami. Nemožné tvary sa odmietnu s dôvodom.
* **Horák / tryska:** vyber **Čo mám namontované**; zostavu môžeš pridať, kopírovať, upraviť. Program napíše „Na zdroji nastav 45 A“ (prúd nenastavuje). Bez riadku pre materiál a hrúbku je ŠTART zablokovaný a tlačidlo otvorí tabuľku. Ukážkové hodnoty potvrdíš tlačidlom.
* **Plech v stroji** (Rozloženie): plech leží v rohu dorazov; môžeš ho potiahnuť, otočiť, zadať presnú polohu. Horák musí byť aspoň 20 mm od dorazov. Mimo dorazov je pred rezom treba nájsť roh a otočenie (tri body). Plech je vidieť v pohľade stroja (Rozloženie aj Prevádzka). Program plech nahmatá v bodoch vnútri plechu (mimo rezov, hrán a dorazov); ak plech nie je tam, kde má byť, jadro pohyb zastaví a napíše to. Kým je v skľučovadle tyč, plech musí byť zo stola preč, a naopak.
