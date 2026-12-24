# Unimo Studio – profily (rúry a joklové): návod pre operátora (verzia 0.7.1)

Tento návod popisuje režim **Profil** v Príprave a Prevádzke. Rezanie profilov
na stroji (NC kód, otočná os) príde až vo verzii **0.8.0**; teraz si profily
pripravíš, rozložíš na tyče, spočítaš cenu a pozrieš si **simuláciu**. Do stroja
sa pritom **nič nepošle**.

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

## 5. 3D alebo 2D
Kreslí sa **v zariadení, kde je Studio otvorené**, bez internetu a bez cudzej
knižnice. Na slabom zariadení (Raspberry s dotykovou obrazovkou) sa použije
jednoduchý 2D pohľad. Voľba je v **Nastavenie → Všeobecné → Zobrazenie
profilov** (Automaticky / Vždy 3D / Vždy 2D).

## 6. Číslovanie verzií
Testovacia verzia na VM je `vX.Y.Z-rc`; na Raspberry príde rovnaký kód ako
stabilná `X.Y.Z` až po schválení. 0.8.0 = plne pripravené rezanie profilov,
0.9.0 = ovládanie posuvného stola, 1.0.0 = finálna verzia.
