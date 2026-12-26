# ROADMAP – Unimo

Aktuálny plán prác. **Udržiava sa pri každom vydaní** (pozri CLAUDE.md). Posledná aktualizácia: 2026-12-26 (v0.8.5-rc)
(posledná stabilná verzia je v0.6.0).

**Pravidlo verzií (LuKo, 2026-12-22):** Vždy je len jedna rozpracovaná verzia. Na VM je vX.Y.Z-rc a po LuKovom „schvaľujem“ vyjde presne tá istá ako stabilná vX.Y.Z pre Raspberry, bez zmien v kóde.
- Opravy idú do rozpracovanej verzie. Samostatná opravná verzia iba pri vážnej bezpečnostnej chybe na skutočnom stroji a až po otázke LuKovi.
- Nová verzia sa začne, až keď je predošlá vydaná.

## Verzie
- **0.x** priebežne, kandidáti `vX.Y.Z-rc` (bez čísla za `rc`) iba ako pre-release na VM. Od 0.7.1 každá ďalšia verzia na VM zvýši posledné číslo aj pri oprave (0.7.1-rc, 0.7.2-rc …); na Raspberry vyjde ten istý kód ako stabilná X.Y.Z, čísla sa smú preskočiť. Verzia 0.7.0 sa nevydáva ako stabilná.
- **0.8.0** = plne pripravené rezanie profilov.
- **0.9.0** = ovládanie posuvného stola.
- **1.0.0** = prvá ostrá zákazka odrezaná od začiatku do konca.

## 1. Teraz: elektronika v rozvádzači
Stroj sa zatiaľ neposúva, plazma je odpojená.
- [ ] Test M3/M5: relé horáka (plazma odpojená).
- [ ] Vstupy: E-STOP, koncové spínače, plávajúca hlava, tlačidlá ŠTART / POZASTAVIŤ / STOP.
- Bezpečnosť: E-STOP a bezpečnostné funkcie ostávajú hardvérové, nezávislé od softvéru.

## 2. Softvér
- [x] Tvary – parametrické diely bez DXF (v0.4.0-rc.1).
- [x] História – denník práce, spotrebný materiál, CSV (v0.4.0-rc.2).
- [x] Opravy scrollu a rozloženia, kóty v Tvaroch, kalendár v Histórii (v0.4.0-rc.3).
- [ ] Režim „terminál“ (HP dc7900, kiosk bez jadra a firmvéru) – návrh v `docs/design/terminal-step-cm4.md`.
- [ ] Prechod z Pi 4 + UART na CM4 v Mante (USB, obnova BTT bootloadera, firmvér s offsetom 128 KiB) – až po teste na reálnej doske, ako samostatné servisné okno.
- [ ] Služba STEP → 2D (OpenCascade): najprv rovinná plocha, potom rozvinutie plechu.
- [ ] THC etapa 2: meranie napätia (THCAD-10).

## 3. Stroj (približne o mesiac)
- [ ] Motory, smer, kalibrácia, referovanie.
- [ ] Pracovná plocha, skúšobné rezy.
- [ ] Tabuľka materiálov.
- **Pred tým vrátiť v konfigu:** `estop_pin` na `^PC15` a `limit_pin` na `PE7`.

## 2b. Etapa po História (rozpracované, kroky 1–8; každý krok ako -rc na VM, len simulácia)
- [x] 1. Cyklus prepálenia (v0.4.0-rc.4): bezpečná výška, dotyk plávajúcej hlavy, výška prepálenia, čas prepálenia, výška rezu, rezný posuv, preskočenie dotyku.
- [x] 2. Arc OK (v0.4.0-rc.5): pohyb až po Arc OK, opakovanie, pauza, strata oblúka s filtrom a zdvihom, zápis do Histórie, stav v UI.
- [x] 3. Pokračovanie po prerušení (v0.4.0-rc.6): pauza, strata oblúka, STOP, E-STOP; späť po dráhe, od riadku/dielu, obnova modálneho stavu, náhľad bodu. Potvrdené LuKom na rc.8 (iPad, Safari).
- [ ] 4. Postprocesor `.cps` pre Fusion 360 (v0.4.0-rc.8): hotový, **čaká na overenie** v skutočnom Fusione. Stiahnutie v Príprave, návod `docs/FUSION360.md`.
- [x] 5. Lepšie rozkladanie na plech (v0.4.0-rc.9): skutočný tvar, otáčanie, diely v otvoroch, medzera = rez + odstup, poradie rezov, nábehy mimo rohov, ručné posúvanie, využitie v %. Potvrdené LuKom (iPad, Safari).
- [x] 6. Zvyšky plechu (v0.4.0-rc.10, potvrdené LuKom na iPade v Safari): uloženie zvyšku ako obdĺžnik, celý plech s otvormi alebo ručne; materiál, miesto, označenie; použitie ako plech; použité a vyradené.
- [x] 7. Kalkulácia ceny (v0.5.0, potvrdené LuKom na iPade v Safari): materiál, stroj, spotrebný materiál, príprava, marža, DPH; ponuka PDF/CSV s logom; sadzby, firma a logo iba na stroji a pre Správcu; odhad a skutočnosť v Histórii.
- [x] 8. Návod pre operátora (v0.6.0): „?“ pri každej obrazovke, SK aj EN, PDF s obrázkami.

## Vydanie v0.6.0 (stabilná, schválená po teste rc.1 a rc.2)
- [x] Návod pre operátora SK a EN, obrázky a PDF vytvára `scripts/make-manual.mjs`.
- [x] Python 2 odstránený z CI aj z lokálnej kontroly. VM aj Raspberry bežia na Pythone 3, kód ostal bez zmeny.
- [x] Cenová ponuka: firma, vystavil, zákazníci, automatické číslo, vlastné položky, zľava, náhľad PDF, stavy a verzie, prirážka a marža zvlášť, upozornenia, „Skryť náklady“ (`docs/design/cenova-ponuka.md`).
- [x] Chyby zo skutočného Raspberry (rc.2): aktualizuje sa iba Unimo ako celok, rôzne verzie častí zablokujú ŠTART, návrat iba na stabilnú verziu, stav aktualizácie po výpadku spojenia, vlastné SVG ikony namiesto emoji, na dotykovom kiosku bez kurzora (`docs/design/aktualizacie.md`).
- [x] Test rc.1 a rc.2 na VM.
- [ ] Overiť na skutočnom kiosku Raspberry: ikony a skrytý kurzor.
- [ ] Drobnosť do ďalšej verzie: na VM sa ponúka návrat na v0.4.0 namiesto v0.5.0, lebo v0.5.0 a jej posledná rc sú rovnaký commit.

## Vydanie v0.5.0 (stabilná, schválená po teste rc.3 na iPade v Safari)
- [x] E-STOP zareaguje hneď na dotyk, bez potvrdenia a bez PIN-u, aj pri otvorenom okne a stmavenej obrazovke. Potvrdzuje sa až reštart po E-STOPe.
- [x] STOP najprv zastaví pohyb a vypne horák, až potom sa pýta „Naozaj ukončiť program?“ (Ukončiť / Pokračovať v reze).
- [x] Po neúspešnom dotyku sa horák vypne a Z sa zdvihne na bezpečnú výšku (okrem E-STOPu a chyby dosky/pohonu). Pozastaviť a STOP zastavia stroj aj počas dotyku.
- [x] Hláška o nedosadnutí hlavy je jedna veta bez opakovania.
- [x] Jeden odhad času (dotyky, prepaly, zdvihy, rozbeh osí) v hlavičke programu, zostávajúcom čase, kontrole súboru aj v cene.
- [x] Stará chyba na karte Plazma zmizne po ŠTARTe alebo Pokračovať, ostáva v Histórii.
- [x] Test vo fronte pohybov: rez v XY nezačne pred Arc OK a koncom prepálenia. Opravené: šikmá dráha po strate oblúka, pozastavenie tesne pred M3/M5 a počas prepaľovania.
- [x] Fáza, horák, riadok programu a rýchlosť na obrazovke spolu súhlasia.
- [x] Pred ŠTARTom aj Pokračovať: bez materiálu treba vybrať materiál alebo potvrdiť hodnoty horáka.
- [x] iPad v rozdelenej obrazovke: chyba na jeden riadok cez celú šírku s podrobnosťami po ťuknutí, iba raz; ikona používateľa sa neprekrýva s napájaním.
- [x] Pokračovanie ukazuje pôvodný názov programu s „(pokračovanie)“.
- [x] Simulácia: vypnutý plech sa ohlási pred štartom a dá sa hneď zapnúť.
- [x] Po E-STOPe ukáže ponuka Pokračovať správny dôvod (predtým mohol byť „chyba“ alebo „prerušený“).
- [x] Texty E-STOPu bez slov z firmvéru a s postupom na obnovenie.

## Poznámky k poradiu
Odporúčané poradie bodu 2: návod pre operátora (0.6.0) → terminál (0.7.0) → prevod STEP (0.8.0) → CM4 po prvom úspešnom teste na doske.
Nič z toho sa nevydáva ako stabilné bez LuKovho „schvaľujem“.

## Opravy z testovania rc.4 (v0.4.0-rc.5)
- [x] Konzola: viacriadkové vkladanie, dotyk z výšky, predvolené hodnoty dotyku, slovenské hlásenia, obnova G90/G91 po zlyhaní.
- [x] Prihlásenie trvalé (bez automatického odhlásenia), tlačidlo Prihlásiť, PIN pri akcii a dokončenie akcie.
- [x] Materiály len pre Správcu („Na úpravu sa prihlás“).
- [x] Tlačidlo napájania: vypnúť / reštartovať systém (root helper, simulácia na VM).
- [x] Hlavička v úzkom okne (v0.4.0-rc.6): iba ikony Prihlásiť a napájanie.

## Opravy z testovania rc.6 (v0.4.0-rc.7)
- [x] Zadávanie rozmerov v Tvaroch (číselník sa hneď zavrel) a „Späť o“ v okne pokračovania; test v prehliadači pre iPhone, iPad, rozdelenú obrazovku a 1280×1024.
- [x] Pokračovanie: výber dielu zo zoznamu, správny dôvod po STOP a E-STOP, priamy presun na začiatok dielu.
- [x] Úzky telefón: celé tlačidlo E-STOP, tlačidlá v Príprave sa neprekrývajú.

## Vydanie v0.4.0 (stabilná)
- [x] Aktualizácia z v0.3.4 na skutočnom Raspberry prebehla v poriadku (2026-12-22).
- [x] Etapa „Po Histórii“, kroky 1–6. Postprocesor pre Fusion je v nej ako neoverený v skutočnom Fusione.
- [x] Oprava návratu na predošlú verziu: vráti iba migráciu z poslednej aktualizácie, starú zálohu z premenovania `printer.cfg` nechá tak.

## Vydanie v0.4.1 (stabilná, opravy v0.4.0, bez kalkulácie; schválené po teste na iPade v Safari)
- [x] Vypnutie: Studio volá pomocníka správnym príkazom `poweroff` (pomocník sa znova neinštaluje); test, že každý príkaz cez sudo je v sudoers aj v pomocníkovi.
- [x] Vypnutie a reštart kontroluje server: iba prihlásený používateľ, nikdy počas úlohy, pohybu alebo so zapnutým horákom.
- [x] Kontrola ostatných chránených akcií: G-kód pre Správcu bez medzery alebo v nahranom programe, zálohy bez prihlásenia, nahrávanie iba s dokladom o prihlásení.
- [x] Všeobecná hláška pri strate spojenia, bez zmienky o VM.
- [x] „Pripravujem aktualizáciu…“ hneď po ťuknutí, kroky aktualizácie po slovensky.
- [x] „Systém sa vypína / reštartuje…“ namiesto varovania o strate spojenia, na všetkých paneloch.
- [x] Prihlásenie (Operátor alebo Správca) na všetko, čo hýbe strojom alebo zapaľuje horák, kontroluje server; E-STOP, STOP a Pozastaviť vždy bez prihlásenia; čakanie po nesprávnych PIN-och.
- [x] Hlásenia: krížik sa dá ťuknúť, chyba ostane do zavretia a iba raz, bežné hlásenie zmizne samo.
- [x] Sondovanie: chyby po slovensky, bez sondy alebo s neovereným vstupom sa nespustí, overenie vstupu rukou v Sondovaní.
- [x] iPad na výšku: ŠTART, POZASTAVIŤ a STOP v plnej veľkosti.

## Verzia 0.7.0 – import STEP a režim Profil
- [x] A – návrh (obrazovky, vzorový rezný plán, overenie knižnice na STEP).
- [x] B – import STEP (rc.1): iba plech, rúra a jokel; limit súboru 25 MB; jeden STEP = jeden diel (zostavu odmietnuť s vysvetlením); výpočet beží v zariadení, kde je Studio otvorené (Web Worker, časový limit, Zrušiť), na riadiacu jednotku ide len výsledok. Knižnica occt-import-js overená v Safari na iPade (LuKo). Plech pokračuje do rozkladania, rúra a jokel sa rozpoznajú a uložia; zlaté výstupy G-kódu plechu v `test/studio/golden/`. Potvrdené LuKom v rc.1 (2026-12-23).
- [x] C – režim Plech / Profil (v0.7.0-rc.2, 2026-12-23): prepínač v Príprave a Prevádzke, režim na serveri; program nesie typ (plech/profil) a server odmietne program iného typu (aj cez API a port Moonrakeru); režim sa nedá prepnúť za behu; pohľad Profil (3D tyč, rozvinutý plášť so sínusovkou, obe dĺžky, zvyšok tyče; 12 ks 500/460 = 188,54 mm); START v režime Profil zablokovaný do nastavenia otočnej osi (NC pre profily sa negeneruje). Opravy z rc.1: otvorenie uloženého profilu, takmer rovný koniec = jedna dĺžka, texty a desatinná čiarka. Potvrdené LuKom na iPade (2026-12-24).
- [x] D – rezný plán (v0.7.0-rc.3, 2026-12-24): schválený vzor v5, iba CNC; rozloženie kusov uložených profilov na tyče, tabuľka VŠETKÝCH rezov (rez 0 = zarovnanie 0–8 mm, zdieľaný šikmý rez, prerez za každým kusom), zvyšok tyče vrátane 150 mm pri skľučovadle (kontrola: 12 ks 500/460 = 5 811,46 a 188,54 mm), PDF A4, evidencia zvyškov tyčí (`unimo_bar_rests`, len na stroji a v zálohách) a ich použitie v ďalšom pláne, dátový model pre 0.8.0 (bez logiky). Návrh: `docs/design/rezny-plan-tyci.md`. Čaká na test LuKa.
- [x] E – ponuka a história (v0.7.0-rc.3, spolu s D, 2026-12-24): profily v ponuke (€/m alebo €/kg z prierezu a hustoty, cena za rovný a šikmý rez podľa plánu, manipulácia, prirážka ako pri plechoch), jedna ponuka s plechmi aj profilmi, „Vytvoriť ponuku z plánu“ a „Profily z plánu“ v editore, cenník profilov (Správca), História: filter Plech / Profil / Všetko s kusmi, metrami a kilogramami; v PDF nikdy marža, náklad ani sadzby. Návrh: `docs/design/ponuka-profily.md`. Čaká na test LuKa.

## Verzia 0.7.1 – profily ako plnohodnotný režim (v0.7.1-rc, 2026-12-24)
Od tejto verzie platí číslovanie `vX.Y.Z-rc` (bez čísla za `rc`); 0.7.0 sa nevydá ako stabilná, jej obsah (A–E, rc.3) je v 0.7.1.
- [x] Číslovanie verzií: `X.Y.Z-rc` < `X.Y.Z`, `0.7.0-rc.3` < `0.7.1-rc` < `0.7.2-rc`; stabilný kanál `-rc` nikdy neponúka (testy v Pythone aj v JS).
- [x] Príprava v režime Profil: rovnakých osem kariet ako pri plechu (Import, Tvary, Kusy, Rozloženie, Horák / tryska, Export / Páliť, Cena, Zvyšky); Tvary = rúra a jokel podľa rozmerov bez STEP; Kusy = počet, úprava, odstránenie; Horák = parametre podľa materiálu a steny (vymyslené ukážkové hodnoty, upraviteľné); Export zablokovaný s vysvetlením (NC kód až 0.8.0).
- [x] Rozloženie na tyčiach v 3D: celá tyč so skutočnými dielmi, farby, čísla a dĺžky, zvyšok a skľučovadlo, detail kusa (otáčanie, priblíženie), „Celá tyč“, presúvanie kusov aj pároch prstom a myšou aj medzi tyčami, okamžitý prepočet rezov, zvyšku, etáp a ceny, odmietnutie pri nezmestení, cena rozdelenia šikmého páru, „Zoradiť automaticky“, „Späť“, uložené ručné poradie.
- [x] Prevádzka v režime Profil: celý stôl (rozmery z konfigurácie stroja) s celou tyčou, horákom a skľučovadlom, nastaviteľná výška osi, poloha Y, strana presahu a okno pálenia (2 500 mm), varovania (dotyk so stolom, mimo stola, okno, dosah Z).
- [x] Simulácia pohybu: horák, dráha, otáčanie tyče, vypálené rezy, dvíhanie horáka na jokle, Hrať/Pauza, rýchlosť, časový posuvník, skok na rez, etapy s posunmi tyče (6 m a okno 2 500 mm = 3 etapy), označenie SIMULÁCIA, nič sa neposiela do stroja, START pre profily blokovaný aj na serveri.
- [x] 3D počíta zariadenie, kde je Studio otvorené (vlastný vykresľovač, bez knižnice, offline); na slabom zariadení 2D pohľad, voľba v Nastaveniach.
- [x] Návod pre operátora SK/EN: `docs/navod-profily.md`, `docs/guide-profiles.md`; návrh `docs/design/profily-3d.md`.
- [x] Známa drobnosť s prekrývajúcimi sa nápismi opravená v 0.7.2. Snímky: `docs/design/snimky-0.7.1/`.
- LuKo otestoval 0.7.1-rc: v poriadku okrem pohľadu v Prevádzke a Exporte; opravené v 0.7.2-rc. **0.7.1 sa nevydáva ako stabilná.**

## Verzia 0.7.2 – jeden pohľad, os A a pomocné osi (v0.7.2-rc, 2026-12-24)
- [x] Prevádzka aj Export / Páliť: **jeden väčší 3D obraz** a tlačidlo „Celá tyč / Horák“; Celá tyč ukáže stôl, celú 6 m tyč, skľučovadlo a horák bez orezania; text o etape a reze je na obraze aj nad ním; **jedno** krátke upozornenie namiesto dvoch žltých; nápisy sa neprekrývajú (rozmiestnenie v obraze). E-STOP, STOP, ŠTART a POZASTAVIŤ ostávajú na rovnakom mieste.
- [x] Jadro: modul `cnc_axis` (`[manual_stepper]` + `[cnc_axis]`): os A a pomocné osi, limity, rýchlosť, zrýchlenie, vôľa prevodu, referovanie; ručné pohyby (`CNC_AXIS_JOG/GOTO/ZERO/HOME/STOP`), geometria (`CNC_AXIS_GEOMETRY`), dotyk a zarovnanie jokera (`CNC_AXIS_TOUCH/ALIGN`). **Ochrana horáka sa kontroluje v jadre** pre každého klienta; E-STOP a STOP zastavia aj tieto osi; program ich zatiaľ neriadi. Stroj bez týchto osí sa správa presne ako predtým.
- [x] Sprievodca: **všetky výstupy motorov dosky** (počet z dosky) s úlohami X, X2, Y, Y2, Z, Z2, A, pomocná lineárna / otočná os (vlastný názov); dvojité použitie výstupu alebo pinu sa nedovolí a vysvetlí; os A s krokmi na stupeň a prevodom; generátor zapisuje platné `[manual_stepper]` + `[cnc_axis]` (predtým neplatné `[stepper_a]`); upozornenie na pracovnú plochu ostavšiu na predvolenej hodnote; súhrn (tlačidlá Upraviť, orezané texty) opravený; na simulovanom stroji **nikdy nezapíše config skutočnej dosky**, ponúkne „Použiť v simulácii“ (záloha, bez zápisu na dosku).
- [x] Prevádzka: panel nastavených osí (poloha, Nula, ručný posun, otáčanie o 0,1 / 1 / 10 / 90°, na 0 / 90 / 180 / 270°, zarovnanie jokera dotykom); Nastavenie → Osi: geometria, meranie osi dotykom, kalibrácia prevodu.
- [x] Simulácia: `SIM_PROFILE` (virtuálna šikmá horná stena profilu pre dotyk), osi v simulovanom configu cez sprievodcu.
- [x] Rozsah Z na VM: v configu aj v stave jadra je 280 mm (nič s 180 nie je v nastavení); číslo 180 mm bolo pravdepodobne „treba 180 mm“ z varovania simulácie (výška osi 150 + polomer + odstup). Teraz sa pri rozmeroch stola v Prevádzke píše aj zdvih Z.
- [ ] Čaká na test LuKa (iPad na šírku a na výšku, 1280×1024); stabilná 0.7.2 až po „schvaľujem“. START a NC kód profilov zostávajú zablokované do 0.8.0.

## Verzia 0.7.3 – rozmery stroja, A2, rýchlosť po povrchu (rozpracovaná, 2026-12-24)
Do VM sa nasadí až po LuKovom potvrdení, že 0.7.2-rc je otestovaná; jeho nálezy z testu sa doplnia.
- [x] Rozmery stroja z 3D modelu v simulácii (plocha 2500 × 1250, X −42…2542, Y −10…1260, Z 294 so skrutkou 1605, kroky X/Y/Z/A, os tyče Y 625 / výška 130, predné skľučovadlo Ø174 od X 2650, polomer 215, najväčší jokel 120): `config/profile-table-sim-overrides.cfg`, `scripts/sim-profile-machine.sh`; Studio ich berie z jadra, všetko nastaviteľné.
- [x] A2: druhý motor osi A (`follower`), súbežne s A, jeden stop zastaví oba; rola A2 v sprievodcovi.
- [x] Zrážka portálu a suportu s predným skľučovadlom sa počíta **podľa výšky** (suport od 308 mm / 125 mm, nosník od 370 mm / 230 mm, valčeky do 308 mm od X 2650, vyššie časti do 345 mm od X 2701, vôľa 25 mm v X a zvislá vôľa `keepout_zgap` 5 mm): jadro nepustí pohyb za X 2500 (suport 308 sa dotýka valčekov 308; po zmeraní zvislej vôle `keepout_zgap: 0` → bez limitu do 2542), hranica je v 3D. Predpoklad: výšky platia s horákom hore a so Z sa nemenia.
- [x] Skutočná rýchlosť po povrchu v simulácii (A/A2, Y, Z + zrýchlenia), upozornenie pod 50 %, nastaviteľné limity osí (predpoklady).
- [x] Jokel: „Plynulo“ / „Po stenách“ (predvolené; tyč stojí, horák zhasne a zdvihne sa, A o 90°). Os A v simulácii 360 °/s, zrýchlenie nastaviteľné.
- [x] Šikmý rez: „Kus A / B dosadne bez presahu“ (posun o t·tan α·cos azimut, dĺžky sa zmenia a ukážu).
- [x] Podpery a pauza pred oddelením kusa ako nastaviteľné hodnoty; neodrezateľný zvyšok ostáva nastaviteľný. THC pri profiloch vypnuté.
- [x] Tabuľka rýchlostí pre jokel 40×40×3, 100×100×4, 120×120: `docs/design/vedenie-horaka-rychlosti.md` (návrh vedenia horáka nebol na cnc dostupný, doplniť porovnanie s kap. 6).
- [ ] Rozmery sa nepoužívajú na skutočnom stroji, kým sa nezmerajú. START a NC kód profilov zostávajú zablokované do 0.8.0.

## Verzia 0.7.5 – osi v Prevádzke, opravy (rozpracovaná, 2026-12-25)
Z testu 0.7.4-rc a LuKových požiadaviek. Na VM až keď je všetko hotové a CI zelená na `main` aj `feature/cnc-mode`.
- [x] Panel Poloha: všetky osi pod Z rovnakým štýlom (názov, hodnota v mm alebo °, Nula); „poloha neznáma“ a „+ A2“ len ako malá značka; pravý panel „Ďalšie osi“ zrušený.
- [x] Ručný posun: výber osi a jeden riadok − / + s krokmi 0,1 / 1 / 10 (a 90 pri otočnej osi); „Otočiť na 0 / 90 / 180 / 270°“ v jednom riadku; „Zarovnanie jokla dotykom“ len v režime Profil pri osi A. V režime Plech sú ďalšie osi zložené.
- [x] Korekcia posuvu a Plazma bez posúvania na iPade na šírku (1180 × 820) aj na 1280 × 1024.
- [x] Názvy s diakritikou („Posuv tyče“, „Stôl“) v sprievodcovi, Nastavenie → Osi aj simulácii (interný názov sekcie je ASCII); Stôl je lineárna os v mm.
- [x] Simulácia pálenia: čas a etapa len raz, posuvník vždy vo výhľade, 3D náhľad využíva voľnú výšku.
- [x] Hláška: „Os A je nastavená, zatiaľ sa otáča len ručne. Automatické pálenie profilov príde vo verzii 0.8.0.“; bez osi A „Najprv nastav otočnú os“ s tlačidlom do Nastavenie → Osi (Prevádzka, Export, odmietnutie servera).
- [x] Prehliadačové testy na iPade na šírku/na výšku a 1280 × 1024.

## Verzia 0.7.4 – zoznam osí v sprievodcovi (rozpracovaná, 2026-12-24)
Z testu 0.7.3-rc (funguje) a LuKových požiadaviek. Na VM až keď je všetko hotové a CI zelená.
- [x] Zvislá vôľa `keepout_zgap` (predvolene 5 mm) oddelená od vôle v X; limit X 2500 ostáva, kým sa nezmeria skutočná vôľa suportu nad valčekmi (testy podľa výšky: suport/valčeky, suport/vyššie časti, nosník/345).
- [x] Zoznam osí v sprievodcovi (krok 8) a „+ Pridať os“: obsadiť sa dá všetkých 8 výstupov bez návratu do kroku Doska; úloha X2/Y2/Z2/A/A2/pomocná lineárna/otočná + názov; karta osi (výstup, smer, upraviť, odstrániť); počítadlo „6 z 8“; súbežné motory preberú nastavenie hlavnej osi, samostatne len výstup a smer.
- [x] To isté v Nastavenie → Osi („Osi a výstupy: + Pridať os“) bez prechodu celým sprievodcom; „Použiť v simulácii“, reštart jadra, osi v Prevádzke.
- [x] Oprava obrazovky osi A (polia dvakrát a orezané: príčinou bolo stĺpcové rozloženie, teraz jeden stĺpec s posúvaním), „Priemer obrobku“ s vysvetlením; prehliadačový test všetkých krokov sprievodcu na iPade na šírku/na výšku a 1280 × 1024.
- [x] Predvoľba „Môj stroj“ (X, X2, Y, Z, A, A2; kroky a prevody z 3D modelu, motory 2,0 A).
- [x] Test: 8 osí v simulácii (klippy `axes_eight`), model a prehliadač; test na VM: 8 osí, reštart, E-STOP.
- [ ] Stabilná verzia až na „schvaľujem“ (0.7.3 sa nevydáva samostatne).

## Ďalšie verzie
- **0.8.0** – plne pripravené rezanie profilov (otočná os, NC kód, okno pálenia na stroji, nový koniec dotykom); v 0.8.0-rc v simulácii, na skutočnom stroji po povolení Správcom.
- **0.9.0** – ovládanie posuvného stola.
- **1.0.0** – finálna verzia.

## Nápady na neskôr (nie v 0.7.0)
- Voľba CNC / píla v reznom pláne: pri píle neplatí 150 mm pri skľučovadle a otvory sú samostatná operácia, PDF pre pílu. LuKo 2026-12-23: teraz sa rieši len plazma.

## Verzia 0.8.0 – pálenie profilov v simulácii (rozpracovaná, 2026-12-25)
Preskočené 0.7.6 a 0.7.7. Návrh: `docs/design/palenie-profilov.md`. Na VM ako `v0.8.0-rc` (pre-release); stabilná až po „schvaľujem“.
- [x] Jadro: režim dráhy osi A (`CNC_AXIS_PATH`), pohyby po povrchu (`CNC_PATH`, `CNC_PATH_LIMITS`), A a A2 v jednej fronte s X, Y, Z, vlastné limity každej osi, feed hold bez rozjazdu osí.
- [x] Rúra: rovný a šikmý rez, otvory (vrchná stena), nábeh na odpade, presah 3 mm, šírka rezu; testy proti výpočtu (poloha bodov, rýchlosť po povrchu, dĺžky, otvory).
- [x] Jokel: „Po stenách“ (predvolené) a „Plynulo“, rohy, zdvih pri otáčaní z profilu; testy.
- [x] Etapy: okno ≤ 2 500 mm, posun tyče, nový koniec a výška dotykom, vyrovnanie jokla na dvoch miestach, pokračovanie od začiatku prerušeného rezu.
- [x] Prevádzka: panel „Pálenie profilu“ (kontroly pred ŠTARTOM, Suchý beh ponúknutý ako prvý, etapy, živá poloha horáka a osi A, zostávajúci čas); História a cena zapíšu skutočne vypálené kusy.
- [x] Bezpečnosť: na skutočnom stroji sú suchý beh a pálenie zablokované na serveri; dve samostatné povolenia Správcu (predvolene vypnuté); simulácia sa rozpozná podľa konfigurácie jadra; program profilu nejde v režime Plech.
- [x] Skúška osi A na stole (len A a A2, pomaly, bez referovania X, Y, Z).
- [x] Návod SK/EN (kap. 4e), test plán podľa dosiek.
- [ ] Test LuKa na VM (simulácia); stabilná 0.8.0 až po „schvaľujem“.

## Verzia 0.8.5 – jeden machine.cfg (rc na VM, 2026-12-26)
Unimo funguje ako Klipper: všetko o stroji je v `machine.cfg` a nikde inde. Zmeníš hodnotu, reštartuješ, platí všade. Žiadne nové funkcie, dizajn nezmenený. Návod: `docs/navod-machine-cfg.md`.
- [x] Nové sekcie `[table]`, `[plate_stop N]`, `[chuck]` (jedno miesto pre každú hodnotu; `[cnc_axis a]` už rozmery nemá).
- [x] Zanikol profil stroja v databáze, import/export JSON, „Použiť v jadre“ a `cnc_axis_a.json` ako zdroj; Nastavenie → Stroj len číta machine.cfg a ukazuje sekciu a kľúč.
- [x] Zmeraná os tyče platí hneď, uloží ju tlačidlo / `CNC_AXIS_SAVE` do machine.cfg (nikdy počas úlohy).
- [x] Domov = len `G28` podľa `[homing_override]`; kontrola kolízie so skľučovadlom predvolene vypnutá a homing neblokuje nikdy.
- [x] Chyby configu: sekcia, kľúč, riadok, SK + EN, preklepy.
- [x] Migrácia zo starších verzií (rozdiely, záloha, zápis, komentáre ostanú) v Nastavenie → Stroj.
- [x] Bez `[chuck]` (napr. fréza) Studio o profiloch nič neukazuje.
- [x] Test, ktorý zlyhá, ak sa rozmer stroja číta inde než z machine.cfg.

### Plán po 0.8.5 (zatiaľ NErobiť)
1. [x] Jeden machine.cfg (v0.8.5).
2. [ ] Tlačidlá a kroky Prevádzky z configu + 3D pohľad po čiarach.
3. [ ] Zlúčenie kariet + záznam, kto čo vypálil.
4. [ ] Sprievodca (wizard) zapisuje do machine.cfg.
5. [ ] Ukážkové configy a návod.
6. [ ] Test na inom stroji (fréza).

## Verzia 0.8.4 – oprava referovania so skľučovadlom pri X0 a rozloženia tlačidiel (rc na VM, 2026-12-26)
Nález LuKa z testu v0.8.3-rc (dva snímky z iPadu).
- [x] Referovanie (G28) zlyhalo s „Zrážka so skľučovadlom pri X0 … hranica 2851 mm“: uložený súbor geometrie osi A (`cnc_axis_a.json`) z predošlých verzií mal polohy častí skľučovadla pre stranu X+ a prebil konfig. Jadro takýto starý súbor (bez `chuck_side`) pri konfigu so skľučovadlom pri X0 nepoužije pre skľučovadlo, nosník ani `keepout`; test.
- [x] „Použiť v jadre“ v Nastavenie → Stroj pri skľučovadle pri X0 vypne kontrolu jadra (`KEEPOUT=0`; okno pálenia stráži Studio z profilu stroja), aby ju neprebili staré hodnoty.
- [x] Prevádzka (plech v pohľade stroja): tlačidlá pohľadu už neprekrývajú pruh priebehu a čas (1280×1024 aj iPad na šírku); test.

## Verzia 0.8.3 – profil stroja, spoločný 3D pohľad, import a Tvary, zostavy trysiek, poloha plechu (rc na VM, 2026-12-26)
Zahŕňa zadanie LuKa z 2026-12-26 (A–H). Návrh: `docs/design/palenie-profilov.md` (kap. 0.8.3).
- [x] A: Nastavenie → Stroj (osi, rozsahy, smer, domov, plocha stola, dorazy, skľučovadlo ľubovoľnou stranou, model GLB s priradením uzlov, export/import súboru); jadro dostalo `chuck_side` (skľučovadlo za X0).
- [x] B: spoločný 3D pohľad s modelom stroja (WebGL, zjednodušenie GLB pri nahratí, 2D záloha, uložený pohľad); test s vlastným GLB (70 000 trojuholníkov).
- [x] C: bez prepínača Plech/Profil v Príprave a Prevádzke; typ úlohy sa volí len v Tvaroch a program si ho pamätá.
- [x] D: import viacerých DXF/STEP naraz, zoznam s náhľadom, typom, rozmerom, materiálom (povinný), počtom.
- [x] E: Tvary profilu: konce rovné / šikmé / sedlo na rúru (uhol, obrázok, medzera), otvory kruh / štvorec / obdĺžnik, živý 3D náhľad s kótami.
- [x] F: poloha plechu v stroji (dorazy, ťahanie, otočenie, presné zadanie, kontrola horáka voči dorazom, nájdenie rohu a otočenia, kontrola pred ŠTARTom).
- [x] G: „Čo mám namontované“ – pomenované zostavy tryska + prúd + tabuľka podľa materiálu a hrúbky, „Na zdroji nastav X A“, ŠTART blokovaný bez hodnôt, ukážkové hodnoty označené.
- [x] H: Export / Páliť so súhrnom úlohy (kusy, rez, čas, zostava, poloha plechu); plech v pohľade stroja v Rozložení (ťahanie, otočenie) aj v živej Prevádzke (rovnaké rozloženie ako pri profile, ak je uložený profil stroja).
- [x] Dotyk výšky plechu v bodoch vnútri plechu mimo rezov, hrán a dorazov (`G38.2` v programe); bez kontaktu jadro zastaví pohyb a napíše, že plech nie je tam, kde má byť.
- [ ] Nehotové: ŠTART profilov na skutočnom stroji ostáva zablokovaný (až po overení na stroji).

## Verzia 0.8.2 – jednoduchá Prevádzka profilu, povinný materiál (stabilná, schválená 2026-12-25)
Zahŕňa body 1–8 z testu v0.8.1-rc. Návrh: `docs/design/palenie-profilov.md`.
- [x] Bod 8: Prevádzka v režime Profil ako pri plechu: len živý 3D pohľad (stôl, tyč, skľučovadlo, výrazný horák, otáčanie A, rezy farebne), tlačidlá Celý stôl / Sledovať horák / Popisy, úzky riadok dole (podmienka s tlačidlom, etapa, rez, čas), veľké tlačidlá Suchý beh / ŠTART / POZASTAVIŤ / STOP; prehrávanie a tabuľky preč do Príprava → Export.
- [x] Bod 1: povinný materiál pri importe STEP a pri otvorení starého dielu (nedopĺňa sa potichu).
- [x] Bod 2: hlásenie o chýbajúcom riadku horáka s dielom, materiálom a stenou a tlačidlom na opravu.
- [x] Bod 3: horná lišta ukazuje materiál a stenu profilu.
- [x] Bod 5: text na karte Horák / tryska (hodnoty sa od 0.8 používajú).
- [x] Bod 6: zmena tabuľky horáka, materiálu alebo dielu prepočíta kontrolu aj program hneď; starý Suchý beh prestane platiť; testy.
- [x] Bod 4: živý test celej cesty od importu STEP (materiál, rozloženie, Nula A, meranie výšky, suchý beh, ŠTART oboch etáp) bez ručne pripraveného záznamu.
- [ ] Nehotové: ŠTART na skutočnom stroji ostáva zablokovaný; koncový dotyk tyče a poloha otvorov otočeného kusa čakajú na overenie na stroji.
- [x] Test LuKa na VM; stabilná 0.8.2 vydaná po „schvaľujem“ (rovnaký kód ako v0.8.2-rc).

## Verzia 0.8.1 – doplnenie a oprava pálenia profilov (rc na VM, 2026-12-25)
Zahŕňa nálezy LuKa z testu v0.8.0-rc. Návrh: `docs/design/palenie-profilov.md`.
- [x] Otvory v rovných stenách jokla (kruh v X a Y, Z = vzdialenosť steny); otvor mimo rovnej steny alebo väčší ako rovná časť steny sa nahlási a ŠTART je zablokovaný.
- [x] Šikmý rez jokla a rúry v ľubovoľnej orientácii (azimut sklonu, otočený prierez); oprava posunu roviny rezu o D·tan α (najdlhší hrot kusa ostáva v pláne).
- [x] Otvory „cez obe steny“ (rúra aj jokel): poradie, zdvih pri otočení z celej periódy profilu.
- [x] Testy proti výpočtu (otvory, 18 orientácií šikmého rezu, poradie, zdvih) + živý test jokla v simulácii jadra.
- [x] Nález 1: dráha A sa zapne len z bežiaceho programu (ručné otáčanie počas programu ostáva zakázané); po konci, chybe, STOP aj zrušení sa vypne a A sa dá otáčať rukou.
- [x] Nález 2: bezpečné výšky od vrchu tyče (prepálenie bez dotykového cyklu plechu, zdvih po M5 nad tyč, `CNC_PATH` odmietne Z pod osou).
- [x] Nález 3: program v súradniciach stroja (G54 sa ignoruje), výšky od osi A; rozsah sa overí pred ŠTARTOM.
- [x] Nález 4: „Výška tyče zmeraná dotykom“ len po úspešnom `CNC_AXIS_TOUCH MODE=axis`; tlačidlo „Zmerať výšku dotykom“; polomer z tyče automaticky.
- [x] Nález 5/6: dráha sa po STOP/chybe vždy vypne; `CANCEL_PRINT`, `PAUSE`, `RESUME` jadro vždy pozná; Pokračovať po POZASTAVIŤ v režime Profil.
- [x] Test celej cesty v simulácii (Studio → súbor → tlačidlá, bez konzoly): rúra aj jokel, suchý beh, pálenie, 2 etapy, POZASTAVIŤ, STOP s pokračovaním, E-STOP; kontrola polohy horáka voči tyči počas celého behu.
- [ ] Nehotové: ŠTART na skutočnom stroji ostáva zablokovaný; koncový dotyk tyče (`endProbe`), čas otvorov v simulácii a poloha otvorov otočeného kusa čakajú na overenie na stroji.
- [ ] Test LuKa na VM; stabilná 0.8.1 až po „schvaľujem“.

## Verzia 0.8.0 – pôvodný plán
- Otočná os, pálenie v okne najviac 2 500 mm od voľného konca, posun tyče o vypálenú dĺžku, nájdenie nového konca dotykom, kusy dlhšie ako 2 500 mm na etapy s prekrytím. Platí len pre profily.
