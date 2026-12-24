# Ponuka s profilmi a História (v0.7.0, krok E)

Ponuka môže mať **plechy aj profily** (rúra, jokel) v jednej ponuke. Platí
pôvodný princíp ponuky: ceny, ponuky a sadzby vidí iba **Správca**; v PDF a
CSV nikdy nie je marža, náklad ani sadzba; „Prirážka“ = % z nákladov
(výpočet sa nezmenil), „Marža“ = z predajnej ceny bez DPH. Sadzby a údaje
firmy sú len na stroji a v Zálohách, v repozitári a v testoch sú vymyslené.

## Výpočet (`studio/app/js/cost-profile.js`)
Vstup je rezný plán z kroku D, takže cena vychádza z toho, čo sa naozaj
spotrebuje:
- **Materiál** = dĺžka tyče, ktorú kusy v pláne zaberú × cena. Zvyšok tyče,
  ktorý sa uloží do evidencie (nad najmenšiu dĺžku), sa **neúčtuje**, odpad
  áno. Dĺžka tyče sa medzi diely na tyči delí podľa dĺžky kusov.
- Cena **za meter** (`rates.profile.price[kľúč]`) alebo **za kilogram**
  (`rates.kg[materiál]`, hmotnosť = prierez × hustota; hustota z
  `rates.density`, inak 7 850 kg/m3). Voľba je pre každý profil zvlášť
  (`rates.profile.by[kľúč]` = `m` | `kg`, predvolené kg). Prierez: rúra
  π/4(D²−d²), jokel 2t(w+h−2t) − (4−π)(R²−r²).
- **Rezy**: cena za rovný a za šikmý rez podľa plánu. Zdieľaný šikmý rez
  dvojice sa počíta raz. Zarovnanie začiatku tyče je rovný rez a delí sa
  medzi kusy tyče.
- **Manipulácia**: cena na kus.
- **Prirážka** (`rates.margin`) sa pripočíta k nákladom ako pri plechoch;
  cena je za kus (zaokrúhlená na centy), riadok ponuky je kus × cena.
- Čas stroja sa pri profiloch neráta (nie je čo merať, kým sa neurobí
  otočná os): nahrádza ho cena za rez.
- Chýbajúca cena (materiál alebo rez) sa hlási ako pri plechoch
  (upozornenie „chýbala sadzba“), nič sa nevymýšľa.

## Riadok ponuky
`kind: 'profile'` (popri `part` a `own`): názov, rez/profil, materiál, dĺžky
(500 / 460), počet kusov, cena za kus, v pozadí náklad na kus a `m`, `kg` na
kus pre Históriu. Na papieri: „Rúra Ø40×2, Oceľ S235, 500 / 460 mm“
(a kg na kus, ak je zapnuté). Existujúce plechové položky sa nemenia.

## Kde sa to robí
- Príprava → režim Profil → **Rezný plán**: tlačidlo „Vytvoriť ponuku z
  plánu“ a **Cenník profilov** (Správca). V editore ponuky tlačidlo
  „Profily z plánu“ pridá/nahradí položky profilov v ponuke s plechmi.
- História → Ponuky: filter **Plech / Profil / Všetko**, pri každej ponuke
  a v súčte kusy, metre a kilogramy.

## Alternatívy
Samostatný druh ponuky len pre profily (LuKo chce jednu ponuku s plechmi aj
profilmi); cena podľa celých tyčí bez ohľadu na zvyšok (neodráža vrátený
zvyšok); čas stroja z odhadu (bez dát).

## Obmedzenia
História nemá záznamy o behu pre profily (NC kód pre profily sa nevytvára
do 0.8.0), preto sú metre a kilogramy z ponúk. Ak sa v ponuke zmení počet
kusov profilu, náklad ostáva na kus a mení sa len súčet.
