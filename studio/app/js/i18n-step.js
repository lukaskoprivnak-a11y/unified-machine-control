// Unimo Studio: texts of the STEP import (SK / EN)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

export const STEP = {
  cam_step_h: ['Import modelu STEP', 'Import a STEP model'],
  cam_step_pick: ['Vybrať súbor STEP', 'Choose a STEP file'],
  cam_step_note: ['Jeden súbor STEP je jeden diel (nie zostava). Rozpoznám '
    + 'plech, rúru a jokel; iné tvary odmietnem. Súbor sa počíta v tomto '
    + 'zariadení, na riadiacu jednotku ide len výsledok. Najväčší súbor: '
    + '25 MB.',
  'One STEP file is one part (not an assembly). Sheet, round tube and '
    + 'rectangular tube are recognised; other shapes are refused. The file '
    + 'is computed in this device, only the result goes to the controller. '
    + 'Largest file: 25 MB.'],
  step_loading_lib: ['Načítavam knižnicu na čítanie STEP…',
    'Loading the STEP library…'],
  step_loading_read: ['Čítam súbor {name}… Veľký súbor môže trvať aj minútu.',
    'Reading {name}… A big file can take a minute.'],
  step_loading_rec: ['Rozpoznávam tvar…', 'Recognising the shape…'],
  step_cancel: ['Zrušiť', 'Cancel'],
  step_err_size: ['Súbor má {mb} MB. Najväčší povolený je 25 MB.',
    'The file is {mb} MB. The largest allowed is 25 MB.'],
  step_err_ext: ['Vyber súbor .step alebo .stp.',
    'Choose a .step or .stp file.'],
  step_err_empty: ['Súbor je prázdny.', 'The file is empty.'],
  step_err_wasm: ['Tento prehliadač nevie spustiť WebAssembly, ktoré import '
    + 'STEP potrebuje. Použi aktuálny Safari, Chrome alebo Firefox.',
  'This browser cannot run WebAssembly, which the STEP import needs. Use '
    + 'a current Safari, Chrome or Firefox.'],
  step_err_lib: ['Knižnicu na čítanie STEP sa nepodarilo načítať ({err}). '
    + 'Obnov stránku a skús znova.',
  'The STEP library could not be loaded ({err}). Reload the page and try '
    + 'again.'],
  step_err_mem: ['Na čítanie súboru nestačila pamäť tohto zariadenia. Skús '
    + 'menší súbor alebo iné zariadenie.',
  'This device ran out of memory reading the file. Try a smaller file or '
    + 'another device.'],
  step_err_time: ['Čítanie trvalo dlhšie než {s} s a bolo prerušené. Súbor '
    + 'je pre toto zariadenie príliš náročný.',
  'Reading took longer than {s} s and was stopped. The file is too heavy '
    + 'for this device.'],
  step_err_cancel: ['Čítanie bolo zrušené.', 'Reading was cancelled.'],
  step_err_worker: ['Čítanie zlyhalo: {err}', 'Reading failed: {err}'],
  step_rej_h: ['Súbor sa nedá použiť', 'The file cannot be used'],
  step_rej_read: ['Súbor sa nepodarilo prečítať ako STEP. Skontroluj, či nie '
    + 'je poškodený a či ide o súbor .step alebo .stp.',
  'The file could not be read as STEP. Check that it is not damaged and '
    + 'that it is a .step or .stp file.'],
  step_rej_empty: ['Súbor neobsahuje žiadne teleso.',
    'The file contains no solid.'],
  step_rej_assembly: ['Súbor obsahuje {n} samostatné telesá (zostavu). Jeden '
    + 'súbor STEP je jeden diel. Ulož každý diel do vlastného súboru STEP a '
    + 'nahraj ich po jednom.',
  'The file contains {n} separate bodies (an assembly). One STEP file is '
    + 'one part. Save each part in its own STEP file and import them one '
    + 'by one.'],
  step_rej_solid_bar: ['Plná tyč alebo hranol sa v tejto verzii nepodporujú. '
    + 'Rozpoznávam plech (rovný diel s otvormi), rúru a jokel (dutý '
    + 'profil).',
  'A solid bar is not supported in this version. Only sheet (a flat part '
    + 'with holes), round tube and rectangular tube are recognised.'],
  step_rej_stepped: ['Tvar nie je rovný plech ani rúra či jokel: má ohyb, '
    + 'stupne alebo iný profil (napr. uholník, T, U, I, sústružený diel). '
    + 'Také diely sa zatiaľ nepodporujú.',
  'The shape is not a flat sheet, a round tube or a rectangular tube: it '
    + 'has a bend, steps or another profile (angle, T, U, I, turned part). '
    + 'Such parts are not supported yet.'],
  step_rej_islands: ['Obrys plechu má vnútri otvorov ďalšie samostatné '
    + 'obrysy (ostrovy). Také diely sa zatiaľ nepodporujú.',
  'The outline has more separate outlines inside its holes (islands). '
    + 'Such parts are not supported yet.'],
  step_rej_hole: ['Rúra alebo jokel má otvor, ktorý nie je kruhový '
    + 'priečny otvor cez os (šikmý, mimo osi, drážka, vyrezaná plocha). Také '
    + 'otvory zatiaľ nepoznám, preto súbor nerozpoznám.',
  'The tube has a hole that is not a round hole across the axis (slanted, '
    + 'off the axis, a slot, a cut-out). Such holes are not known yet, so '
    + 'the file is not recognised.'],
  step_rej_corners: ['Rádiusy rohov jokla nie sú úplné alebo rovnaké vo '
    + 'všetkých štyroch rohoch. Súbor nerozpoznám.',
  'The corner radii of the rectangular tube are incomplete or differ. The '
    + 'file is not recognised.'],
  step_rej_unknown: ['Tvar sa nepodarilo rozpoznať ako plech, rúru ani '
    + 'jokel (nájdených {plane} rovinných, {cyl} valcových a {other} iných '
    + 'plôch). Rozpoznávam len tieto tri druhy a nehádam.',
  'The shape is not a sheet, a round tube or a rectangular tube ({plane} '
    + 'planar, {cyl} cylindrical and {other} other faces). Only these three '
    + 'kinds are recognised, nothing is guessed.'],
  step_rev_h: ['Rozpoznaný diel', 'Recognised part'],
  step_rev_note: ['Skontroluj hodnoty a podľa potreby ich oprav. Čo je '
    + 'označené červene, sa dalo určiť len neisto.',
  'Check the values and correct them if needed. Red ones could only be '
    + 'determined with doubt.'],
  step_kind_sheet: ['Plech', 'Sheet'],
  step_kind_tube: ['Rúra', 'Round tube'],
  step_kind_rect: ['Jokel', 'Rectangular tube'],
  step_f_name: ['Názov dielu', 'Part name'],
  step_f_qty: ['Počet kusov', 'Quantity'],
  step_f_thick: ['Hrúbka (mm)', 'Thickness (mm)'],
  step_f_od: ['Vonkajší priemer (mm)', 'Outer diameter (mm)'],
  step_f_wall: ['Hrúbka steny (mm)', 'Wall (mm)'],
  step_f_w: ['Väčší rozmer (mm)', 'Larger side (mm)'],
  step_f_h: ['Menší rozmer (mm)', 'Smaller side (mm)'],
  step_f_ro: ['Vonkajší rádius rohu (mm)', 'Outer corner radius (mm)'],
  step_f_ri: ['Vnútorný rádius rohu (mm)', 'Inner corner radius (mm)'],
  step_f_len: ['Dĺžka – najdlhšia strana (mm)', 'Length – longest side (mm)'],
  step_f_short: ['Kratšia strana pri šikmom reze (mm)',
    'Shorter side of a slanted cut (mm)'],
  step_f_end: ['Uhol rezu na konci {n} (°)', 'Cut angle at end {n} (°)'],
  step_f_hd: ['Otvor {n}: priemer (mm)', 'Hole {n}: diameter (mm)'],
  step_f_hp: ['Otvor {n}: poloha od najdlhšieho konca (mm)',
    'Hole {n}: position from the longest end (mm)'],
  step_len_both: ['Dĺžka: {a} / {b} mm (dlhšia / kratšia strana)',
    'Length: {a} / {b} mm (longer / shorter side)'],
  step_sheet_info: ['Obrys {w} × {h} mm, otvorov: {n} ({c} kruhových, '
    + '{o} iných).',
  'Outline {w} × {h} mm, holes: {n} ({c} round, {o} other).'],
  step_hole_through: ['prechodný', 'through'],
  step_hole_one: ['cez jednu stenu', 'one wall'],
  step_prof_info: ['Profil: pri rúre a jokli sa v tejto verzii len rozpozná a '
    + 'uloží. Režim Profil a rezný plán prídu v ďalších vydaniach.',
  'Profile: a tube is only recognised and saved in this version. The '
    + 'Profile mode and the cutting plan come in later releases.'],
  step_unc_thickness: ['Plech je hrubý voči rozmerom obrysu – skontroluj, či '
    + 'ide o plech.',
  'The sheet is thick for its outline – check that it is a sheet.'],
  step_unc_diameter: ['Priemer sa dal určiť len približne.',
    'The diameter could only be determined roughly.'],
  step_unc_wall: ['Hrúbka steny je veľmi malá alebo sa líši medzi stenami.',
    'The wall is very thin or differs between the walls.'],
  step_unc_radius: ['Rádiusy rohov nesedia s hrúbkou steny alebo sa určili '
    + 'neisto.',
  'The corner radii do not fit the wall or are uncertain.'],
  step_confirm_sheet: ['Potvrdiť a pridať do kusov', 'Confirm and add to the parts'],
  step_confirm_prof: ['Potvrdiť a uložiť', 'Confirm and save'],
  step_discard: ['Zahodiť', 'Discard'],
  step_added: ['Plech {n} pridaný do kusov.', 'Sheet {n} added to the parts.'],
  step_saved: ['Profil {n} uložený.', 'Profile {n} saved.'],
  step_list_h: ['Uložené profily (rúry a jokle)', 'Saved profiles (tubes)'],
  step_list_note: ['Zatiaľ len evidencia. Použijú sa v režime Profil '
    + 'a v reznom pláne.',
  'A record only for now. They are used in the Profile mode and the '
    + 'cutting plan.'],
  step_list_none: ['Zatiaľ nie je uložený žiadny profil.',
    'No profile saved yet.'],
  step_lic: ['Čítanie STEP: occt-import-js a OpenCascade Technology, LGPL '
    + '2.1.',
  'STEP reading: occt-import-js and OpenCascade Technology, LGPL 2.1.'],
  about_occt: ['Čítanie súborov STEP', 'Reading STEP files'],
  about_occt_text: ['Knižnica je samostatný súbor (vendor/occt-import-js/), '
    + 'dá sa nahradiť vlastnou zostavou. Plný text licencie je v balíku '
    + 'Studia pri knižnici, zdrojový kód je na uvedených odkazoch.',
  'The library is a separate file (vendor/occt-import-js/); it can be '
    + 'replaced by your own build. The full licence text is in the Studio '
    + 'package next to the library, the source code is at the links.'],
};
