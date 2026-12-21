# ROADMAP – Unimo

Aktuálny plán prác. **Udržiava sa pri každom vydaní** (pozri CLAUDE.md). Posledná aktualizácia: 2026-12-21
(stav softvéru: testovacia verzia v0.4.0-rc.3, poslednú stabilnú je v0.3.4).

## Verzie
- **0.x** priebežne (PATCH = opravy, MINOR = nové funkcie), kandidáti `-rc.N` iba ako pre-release na VM.
- **0.9.0** = kandidát pred ostrým testom.
- **1.0.0** = prvá ostrá zákazka odrezaná od začiatku do konca.

## 1. Teraz: elektronika v rozvádzači
Stroj sa zatiaľ neposúva, plazma je odpojená.
- [ ] Test M3/M5: relé horáka (plazma odpojená).
- [ ] Vstupy: E-STOP, koncové spínače, plávajúca hlava, tlačidlá ŠTART / POZASTAVIŤ / STOP.
- Bezpečnosť: E-STOP a bezpečnostné funkcie ostávajú hardvérové, nezávislé od softvéru.

## 2. Softvér
- [x] Tvary – parametrické diely bez DXF (v0.4.0-rc.1).
- [x] História – denník práce, spotrebný materiál, CSV (v0.4.0-rc.2).
- [x] Opravy scrollu a rozloženia, kóty v Tvaroch, kalendár v Histórii (v0.4.0-rc.3, čaká na test na iPade a „schvaľujem“).
- [ ] Režim „terminál“ (HP dc7900, kiosk bez jadra a firmvéru) – návrh v `docs/design/terminal-step-cm4.md`.
- [ ] Prechod z Pi 4 + UART na CM4 v Mante (USB, obnova BTT bootloadera, firmvér s offsetom 128 KiB) – až po teste na reálnej doske, ako samostatné servisné okno.
- [ ] Služba STEP → 2D (OpenCascade): najprv rovinná plocha, potom rozvinutie plechu.
- [ ] THC etapa 2: meranie napätia (THCAD-10).

## 3. Stroj (približne o mesiac)
- [ ] Motory, smer, kalibrácia, referovanie.
- [ ] Pracovná plocha, skúšobné rezy.
- [ ] Tabuľka materiálov.
- **Pred tým vrátiť v konfigu:** `estop_pin` na `^PC15` a `limit_pin` na `PE7` (teraz upravené pre test v rozvádzači).

## Poznámky k poradiu
Odporúčané poradie bodu 2: terminál (0.5.0) → prevod STEP (0.6.0) → CM4 po prvom úspešnom teste na doske.
Nič z toho sa nevydáva ako stabilné bez LuKovho „schvaľujem“.
