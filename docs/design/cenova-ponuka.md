# Cenová ponuka (v0.6.0)

Zadanie a návrh schválil LuKo 2026-12-23.

## Kde čo je
| Časť | Súbor |
|---|---|
| Uloženie, čísla, stavy, verzie | `link/components/studio_history.py` (tabuľky `cost_company`, `cost_customers`, `cost_offers`, `cost_numbers`) |
| Výpočet, kontroly, PDF, CSV (bez DOM) | `studio/app/js/offer.js` |
| Editor a náhľad | `offer-editor.js` |
| História → Ponuky, Zákazníci | `offer-list.js` |
| Nastavenie → Firma a ponuky | `offer-company.js` |

## Rozhodnutia
- **Iba Správca.** Rozhoduje server podľa predpony `cost_`; volania sú v logoch
  nahradené značkou `<sanitized>`. Po odhlásení sa z obrazovky všetko zmaže.
  Neuložená práca počká v pamäti obrazovky na toho istého používateľa (odhlásiť
  môže aj časový limit).
- **Údaje sú v databáze Histórie**, takže sú v Zálohách. V repozitári a testoch sú
  iba vymyslené.
- **Číslo dáva server** pri prvom uložení (`CP-2026-001`), rok podľa hodín stroja.
  Vydané čísla ostávajú v `cost_numbers` aj po vymazaní ponuky; obnova staršej
  zálohy ich zlúči, preto sa číslo nikdy nezopakuje.
- **Odoslaná ponuka je zamknutá na serveri** a nesie si kópiu údajov firmy, loga,
  podpisu a DPH. Zmena vytvorí koncept s tým istým číslom a vyššou verziou. Po
  odoslaní novej verzie sú staršie „nahradené“.
- **Zľava je z celej ponuky**, zobrazí sa pred DPH.
- **Prirážka = zisk / náklady, marža = zisk / cena bez DPH.** Iný počet kusov ako
  v rozložení prepočíta náklady pomerne a obrazovka na to upozorní.
- **Minimálna cena zákazky** iba upozorní, cenu nemení.
- **PDF nepozná náklady:** `offerPdf()` a `offerCsv()` čítajú iba polia pre
  zákazníka. `offer_test.mjs` hľadá v texte interné čísla aj slová.
- **Neplatiteľ DPH:** v PDF nie je IČ DPH ani riadky s DPH, iba veta „Nie som
  platiteľ DPH“.
- **Náhľad = súbor.** Náhľad (SVG) vzniká z tých istých volaní ako PDF.
- **Stiahnutie je obyčajný odkaz**, nie klik zo skriptu, kvôli Safari. „Otvoriť
  PDF“ je záložná cesta. V Safari to treba overiť na zariadení, CI má iba Chromium.
- **„Skryť náklady“** platí pre jednu obrazovku. Namiesto dôvodu upozornenia je
  vtedy iba „Skontroluj cenu“.
