// Unimo Studio: texts of the "Príprava" (CAM) tab (SK / EN)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

export const CAM = {
  tab_prepare: ['Príprava', 'Prepare'],
  cam_back: ['← Späť', '← Back'],
  cam_next: ['Ďalej →', 'Next →'],
  cam_s_import: ['Import', 'Import'],
  cam_s_parts: ['Kusy', 'Parts'],
  cam_s_nest: ['Rozloženie', 'Layout'],
  cam_s_torch: ['Horák / tryska', 'Torch / nozzle'],
  cam_s_export: ['Export / Páliť', 'Export / Cut'],
  cam_imp_h: ['Import výkresu', 'Import a drawing'],
  cam_imp_pick: ['Vybrať súbory DXF', 'Choose DXF files'],
  cam_imp_clear: ['Vyčistiť', 'Clear'],
  cam_imp_drop: ['Môžeš vybrať aj viac súborov naraz alebo ich pretiahnuť sem. Do Rozloženia idú všetky diely spolu.',
    'You can select several files at once or drop them here. All parts go to the Layout together.'],
  cam_imp_pieces: ['{n} ks', '{n} pcs'],
  cam_imp_total: ['Súborov: {files}, kusov spolu: {n}.', 'Files: {files}, pieces in total: {n}.'],
  cam_imp_note: ['Podporované: čiary, kružnice, oblúky, polyčiary, '
    + 'splajny, elipsy (ASCII DXF). STEP a rúry pribudnú neskôr.',
    'Supported: lines, circles, arcs, polylines, splines, ellipses '
    + '(ASCII DXF). STEP and pipes come later.'],
  cam_imp_loaded: ['Načítané: {file} ({units}), {n} kusov',
    'Loaded: {file} ({units}), {n} parts'],
  cam_step_h: ['Import modelu STEP (pripravujeme)',
    'Import a STEP model (coming soon)'],
  cam_step_pick: ['Vybrať súbor STEP', 'Choose a STEP file'],
  cam_step_note: ['Import 3D modelov STEP/STP (rozvinutie plechu, výber '
    + 'rovinnej plochy) pripravujeme. Zatiaľ použi DXF.', 'Importing 3D '
    + 'STEP/STP models (sheet unfolding, picking a flat face) is planned. '
    + 'Use DXF for now.'],
  cam_imp_none: ['Zatiaľ nič nenačítané.', 'Nothing loaded yet.'],
  cam_imp_fail: ['Súbor sa nepodarilo prečítať: {err}',
    'Could not read the file: {err}'],
  cam_imp_binary: ['binárny DXF nie je podporovaný – uložte ako ASCII DXF',
    'binary DXF is not supported – save as ASCII DXF'],
  cam_imp_empty: ['Vo výkrese sa nenašiel žiadny uzavretý obrys.',
    'No closed contour found in the drawing.'],
  cam_w_skipped: ['Preskočené prvky {type}: {n}',
    'Skipped entities {type}: {n}'],
  cam_w_open: ['Otvorené obrysy (nedajú sa uzavrieť): {n}',
    'Open contours (cannot be closed): {n}'],
  cam_w_kerf: ['Kus {part}: malý otvor by po korekcii rezu zanikol – '
    + 'vynechaný', 'Part {part}: a small hole would vanish after kerf '
    + 'compensation – skipped'],
  cam_w_smallhole: ['Kus {part}: otvor menší ako limit – vynechaný',
    'Part {part}: hole below the limit – skipped'],
  cam_w_edge: ['Materiál sa začína z okraja (bez prerazenia) – tento '
    + 'postprocesor to zatiaľ nepodporuje, zvoľte iný materiál.',
    'The material needs an edge start (no pierce) – not supported by '
    + 'this post processor yet, choose another material.'],
  cam_w_nomat: ['Nie je zvolený materiál.', 'No material selected.'],
  cam_parts_h: ['Kusy', 'Parts'],
  cam_parts_empty: ['Najprv načítajte výkres v karte Import.',
    'Load a drawing in the Import tab first.'],
  cam_qty: ['Počet', 'Qty'],
  cam_size: ['Rozmer', 'Size'],
  cam_holes: ['Otvory', 'Holes'],
  cam_remove: ['Odstrániť', 'Remove'],
  cam_nest_h: ['Rozloženie na plechu', 'Layout on the sheet'],
  cam_sheet_w: ['Šírka plechu', 'Sheet width'],
  cam_sheet_h: ['Výška plechu', 'Sheet height'],
  cam_margin: ['Okraj plechu', 'Sheet margin'],
  cam_gap: ['Odstup kusov', 'Gap between parts'],
  cam_rotate: ['Otáčať o 90°', 'Rotate by 90°'],
  cam_material: ['Materiál', 'Material'],
  cam_result: ['Rozmiestnené {n} kusov, využitie {u} %.',
    'Placed {n} parts, utilisation {u} %.'],
  cam_missing: ['Nevošlo sa: {list}', 'Did not fit: {list}'],
  cam_len: ['Dĺžka rezu {cut} mm, prejazdy {rapid} mm.',
    'Cut length {cut} mm, rapids {rapid} mm.'],
  cam_torch_h: ['Horák a tryska', 'Torch and nozzle'],
  cam_lead_in: ['Dĺžka nábehu', 'Lead-in length'],
  cam_lead_out: ['Presah na konci', 'Lead-out overlap'],
  cam_safe_z: ['Bezpečná výška Z', 'Safe Z height'],
  cam_min_hole: ['Najmenší otvor (0 = všetky)', 'Smallest hole (0 = all)'],
  cam_nozzle: ['Tryska', 'Nozzle'],
  cam_nozzle_add: ['Pridať trysku', 'Add nozzle'],
  cam_nozzle_name: ['Názov trysky', 'Nozzle name'],
  cam_nozzle_note: ['Poznámka (priemer, prúd…)', 'Note (diameter, amps…)'],
  cam_nozzle_none: ['(žiadna)', '(none)'],
  cam_extra_h: ['Vlastné parametre', 'Custom parameters'],
  cam_extra_add: ['Pridať parameter', 'Add parameter'],
  cam_extra_note: ['Zapíšu sa do komentára v G-kóde (napr. typ horáka, '
    + 'počet opotrebovaných hodín).', 'Written as a comment into the '
    + 'G-code (e.g. torch type, wear hours).'],
  cam_torch_note: ['Parametre rezu (posuv, výšky, oneskorenie, rez) '
    + 'berie Príprava z tabuľky materiálov.', 'Cut parameters (feed, '
    + 'heights, delay, kerf) come from the materials table.'],
  cam_exp_h: ['Export a pálenie', 'Export and cut'],
  cam_dialect: ['Cieľový riadiaci systém', 'Target controller'],
  cam_d_core: ['Unimo Core (M3 spustí celý cyklus prerazenia)',
    'Unimo Core (M3 runs the whole pierce cycle)'],
  cam_d_fluidnc: ['FluidNC (výšky a oneskorenie priamo v kóde – '
    + 'netestované na stroji)', 'FluidNC (heights and delay in the code '
    + '– not tested on a machine)'],
  cam_fname: ['Názov súboru', 'File name'],
  cam_download: ['Stiahnuť', 'Download'],
  cam_save: ['Uložiť do stroja', 'Save to machine'],
  cam_save_open: ['Uložiť a otvoriť v Prevádzke', 'Save and open in Run'],
  cam_saved: ['Uložené: {f}', 'Saved: {f}'],
  cam_save_fail: ['Uloženie zlyhalo: {err}', 'Saving failed: {err}'],
  cam_exp_safe: ['Program sa nikdy nespustí sám. Pred pálením skontrolujte '
    + 'náhľad, polohu nuly a materiál.', 'The program never starts by '
    + 'itself. Check the preview, the zero position and the material '
    + 'before cutting.'],
  cam_preview_h: ['Náhľad', 'Preview'],
  cam_nothing: ['Nie je čo exportovať.', 'Nothing to export.'],
};
