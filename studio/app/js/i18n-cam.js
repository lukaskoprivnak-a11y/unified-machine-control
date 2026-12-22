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
  cam_gap: ['Odstup medzi rezmi', 'Spacing between cuts'],
  cam_gap_sum: ['Medzera medzi dielmi = šírka rezu {k} + odstup {s} = {g} mm.',
    'Gap between parts = kerf {k} + spacing {s} = {g} mm.'],
  cam_in_holes: ['Diely do otvorov', 'Parts in holes'],
  cam_rot_0: ['Neotáčať', 'As drawn'],
  cam_rot_180: ['Iba o 180° (smer brúsenia)', 'By 180° only (grain)'],
  cam_rot_90: ['Po 90°', 'In steps of 90°'],
  cam_rot_45: ['Po 45°', 'In steps of 45°'],
  cam_rot_15: ['Po 15° (najdlhší výpočet)', 'In steps of 15° (slowest)'],
  cam_busy: ['Počítam rozloženie…', 'Computing the layout…'],
  cam_strip: ['Použitý pás {h} mm z výšky plechu, v ňom využitie {u} %, '
    + 'zostáva {rest} mm.', 'Used strip {h} mm of the sheet height, '
    + 'utilisation in it {u} %, {rest} mm left.'],
  cam_lay_note: ['Diel posunieš ťahaním. Ťuknutím ho vyberieš a potom ho '
    + 'môžeš otočiť.', 'Drag a part to move it. Tap it to select it, then '
    + 'it can be turned.'],
  cam_lay_sel: ['Vybraný diel: {n}', 'Selected part: {n}'],
  cam_lay_undo: ['Krok späť', 'Undo'],
  cam_lay_reset: ['Zrušiť ručné úpravy', 'Discard manual changes'],
  cam_lay_whole: ['Celý plech', 'Whole sheet'],
  cam_lay_zoom: ['Priblížiť', 'Zoom in'],
  cam_lay_lost: ['Rozloženie sa počíta znova, ručné úpravy sa zrušili.',
    'The layout is computed again, the manual changes are discarded.'],
  cam_w_collide: ['Červené diely ({n}) sú príliš blízko pri sebe alebo mimo '
    + 'plechu. Posuň ich, dovtedy sa program nevytvorí.', 'Red parts ({n}) '
    + 'are too close to each other or off the sheet. Move them, no program '
    + 'is made until then.'],
  cam_w_lead: ['{part}: na nábeh je málo miesta, je skrátený. Zväčši odstup '
    + 'alebo skráť nábeh.', '{part}: little room for the lead-in, it is '
    + 'shortened. Use a larger spacing or a shorter lead-in.'],
  cam_rotate: ['Otáčanie dielov', 'Rotation of parts'],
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
  cam_s_shapes: ['Tvary', 'Shapes'],
  cam_w_thinhole: ['Kus {part}: diera Ø {d} mm je menšia ako hrúbka '
    + 'materiálu ({t} mm) – plazma ju zle vyreže, zváž vŕtanie alebo '
    + 'väčší otvor', 'Part {part}: the hole Ø {d} mm is smaller than the '
    + 'material thickness ({t} mm) – plasma will cut it badly, consider '
    + 'drilling or a larger hole'],
  cam_w_thinhole2: ['Dier menších ako hrúbka materiálu ({t} mm): {n} '
    + '(najmenšia Ø {d} mm) – plazma ich zle vyreže',
    'Holes smaller than the material thickness ({t} mm): {n} (smallest '
    + 'Ø {d} mm) – plasma will cut them badly'],
  cam_sh_h: ['Parametrické diely (bez DXF)', 'Parametric parts (no DXF)'],
  cam_sh_circle: ['Kruh', 'Circle'],
  cam_sh_ring: ['Medzikružie', 'Ring'],
  cam_sh_rect: ['Obdĺžnik', 'Rectangle'],
  cam_sh_square: ['Štvorec', 'Square'],
  cam_sh_triangle: ['Trojuholník', 'Triangle'],
  cam_sh_flange: ['Príruba', 'Flange'],
  cam_sh_square_lock: ['Štvorec (obe strany rovnaké)',
    'Square (both sides equal)'],
  cam_sh_tri_right: ['Pravouhlý (odvesny)', 'Right (legs)'],
  cam_sh_tri_general: ['Všeobecný (strany)', 'General (sides)'],
  cam_sh_corners: ['Rohy', 'Corners'],
  cam_sh_c_sharp: ['Ostré', 'Sharp'],
  cam_sh_c_round: ['Zaoblené R', 'Rounded R'],
  cam_sh_c_chamfer: ['Skosené', 'Chamfered'],
  cam_sh_holes: ['Diery', 'Holes'],
  cam_sh_h_corners: ['V rohoch (odsadenie)', 'In the corners (offset)'],
  cam_sh_h_grid: ['Mriežka', 'Grid'],
  cam_sh_h_circle: ['Na kružnici', 'On a circle'],
  cam_sh_h_single: ['Jednotlivo (súradnice)', 'Single (coordinates)'],
  cam_sh_h_slot: ['Drážka', 'Slot'],
  cam_sh_f_qty: ['Počet kusov', 'Quantity'],
  cam_sh_f_d: ['Priemer Ø', 'Diameter Ø'],
  cam_sh_f_di: ['Vnútorný Ø', 'Inner Ø'],
  cam_sh_f_w: ['Šírka X', 'Width X'],
  cam_sh_f_h: ['Výška Y', 'Height Y'],
  cam_sh_f_side: ['Strana', 'Side'],
  cam_sh_f_la: ['Odvesna a (X)', 'Leg a (X)'],
  cam_sh_f_lb: ['Odvesna b (Y)', 'Leg b (Y)'],
  cam_sh_f_sa: ['Strana a', 'Side a'],
  cam_sh_f_sb: ['Strana b', 'Side b'],
  cam_sh_f_sc: ['Strana c (základňa)', 'Side c (base)'],
  cam_sh_f_r: ['Polomer R', 'Radius R'],
  cam_sh_f_chamfer: ['Skosenie', 'Chamfer'],
  cam_sh_f_pcd: ['Rozstupová kružnica Ø', 'Pitch circle Ø'],
  cam_sh_f_n: ['Počet dier', 'Number of holes'],
  cam_sh_f_hd: ['Ø dier', 'Hole Ø'],
  cam_sh_f_a0: ['Začiatočný uhol', 'Start angle'],
  cam_sh_f_off: ['Odsadenie od hrán', 'Offset from the edges'],
  cam_sh_f_nx: ['Počet v X', 'Count in X'],
  cam_sh_f_ny: ['Počet v Y', 'Count in Y'],
  cam_sh_f_px: ['Rozstup X', 'Pitch X'],
  cam_sh_f_py: ['Rozstup Y', 'Pitch Y'],
  cam_sh_f_x0: ['Prvá diera X', 'First hole X'],
  cam_sh_f_y0: ['Prvá diera Y', 'First hole Y'],
  cam_sh_f_x: ['Poloha X', 'Position X'],
  cam_sh_f_y: ['Poloha Y', 'Position Y'],
  cam_sh_f_cx: ['Stred X', 'Centre X'],
  cam_sh_f_cy: ['Stred Y', 'Centre Y'],
  cam_sh_f_len: ['Dĺžka drážky', 'Slot length'],
  cam_sh_f_sw: ['Šírka drážky', 'Slot width'],
  cam_sh_f_ang: ['Uhol drážky', 'Slot angle'],
  cam_sh_center_own: ['Stred: vlastný (klikni pre stred dielu)',
    'Centre: own (click for the part centre)'],
  cam_sh_center_auto: ['Stred: stred dielu (klikni pre vlastný)',
    'Centre: part centre (click for own)'],
  cam_sh_auto: ['stred dielu', 'part centre'],
  cam_sh_info: ['Rozmer {w} × {h} mm, dier: {holes}, plocha {a} cm².',
    'Size {w} × {h} mm, holes: {holes}, area {a} cm².'],
  cam_sh_nopreview: ['Zadaj platné rozmery.', 'Enter valid dimensions.'],
  cam_sh_add: ['Pridať do Kusov', 'Add to Parts'],
  cam_sh_save_edit: ['Uložiť zmeny dielu', 'Save the changes'],
  cam_sh_added: ['Pridané: {n}', 'Added: {n}'],
  cam_sh_edit: ['Upraviť', 'Edit'],
  cam_sh_note: ['Kompenzácia rezu sa počíta automaticky z materiálu: obrys '
    + 'sa vedie zvonka, diery zvnútra. Nájazdy a odjazdy podľa karty '
    + 'Horák / tryska. Diel sa v Rozložení správa ako výkres DXF.',
    'Kerf compensation is automatic from the material: the outline is '
    + 'cut on the outside, holes on the inside. Lead-ins and lead-outs '
    + 'follow the Torch / nozzle tab. In the Layout the part behaves like '
    + 'a DXF drawing.'],
  cam_sh_tpl_h: ['Vlastné šablóny', 'Own templates'],
  cam_sh_tpl_name: ['Názov šablóny', 'Template name'],
  cam_sh_tpl_save: ['Uložiť ako šablónu', 'Save as template'],
  cam_sh_tpl_saved: ['Šablóna uložená: {n}', 'Template saved: {n}'],
  cam_sh_tpl_load: ['Načítať', 'Load'],
  cam_sh_tpl_none: ['Zatiaľ žiadna šablóna. Nastav tvar a ulož ho.',
    'No template yet. Set up a shape and save it.'],
  cam_sh_err_value: ['Neplatná hodnota – skontroluj rozmery.',
    'Invalid value – check the dimensions.'],
  cam_sh_err_inner: ['Vnútorný priemer musí byť menší ako vonkajší.',
    'The inner diameter must be smaller than the outer one.'],
  cam_sh_err_triangle: ['Z týchto strán sa trojuholník nedá zostaviť.',
    'A triangle cannot be built from these sides.'],
  cam_sh_err_corner: ['Zaoblenie alebo skosenie je pre túto stranu príliš '
    + 'veľké.', 'The rounding or chamfer is too large for this side.'],
  cam_sh_err_bolt: ['Skrutkové diery sa na rozstupovej kružnici nezmestia '
    + '(do prstenca medzi vnútorným a vonkajším Ø).',
    'The bolt holes do not fit on the pitch circle (inside the ring '
    + 'between the inner and outer Ø).'],
  cam_sh_err_corners_na: ['Skupina dier {n}: diery v rohoch sa dajú len pri '
    + 'obdĺžniku a trojuholníku – vynechané.', 'Hole group {n}: corner '
    + 'holes work only for a rectangle or a triangle – skipped.'],
  cam_sh_w_outside: ['Dier mimo dielu alebo v strednom otvore: {n} – '
    + 'skontroluj polohu.', 'Holes outside the part or in the central '
    + 'hole: {n} – check the position.'],
  cam_sh_w_overlap: ['Niektoré diery sa prekrývajú.',
    'Some holes overlap.'],
  cam_fusion_h: ['Autodesk Fusion', 'Autodesk Fusion'],
  cam_fusion_dl: ['Stiahnuť postprocesor pre Fusion (.cps)',
    'Download the post processor for Fusion (.cps)'],
  cam_fusion_note: ['Vo Fusione: Manufacture → Manage → Post Library → '
    + 'My posts → Import. Operácia 2D Profile, Compensation Type '
    + '„In computer“ (šírku rezu počíta Fusion). Materiál sa vyberá tu '
    + 'v Studiu pred štartom.',
    'In Fusion: Manufacture → Manage → Post Library → My posts → Import. '
    + 'Use 2D Profile with Compensation Type "In computer" (Fusion '
    + 'compensates the kerf). The material is chosen here in Studio '
    + 'before the start.'],
  cam_s_rest: ['Zvyšky', 'Remnants'],
  rest_add: ['Uložiť zvyšok plechu', 'Store a remnant'],
  rest_k_rect: ['Odrezať obdĺžnik', 'Cut off a rectangle'],
  rest_k_whole: ['Celý plech s otvormi', 'Whole sheet with openings'],
  rest_k_manual: ['Zadať ručne', 'Enter by hand'],
  rest_h_rect: ['Najväčší voľný obdĺžnik z rozloženia. Rozmery môžeš '
    + 'zmenšiť.', 'The largest free rectangle of the layout. It can be '
    + 'made smaller.'],
  rest_at: ['Jeho ľavý dolný roh je na plechu v X{x} Y{y}.',
    'Its lower left corner is at X{x} Y{y} of the sheet.'],
  rest_h_whole: ['Plech ostane v celku, aj s otvormi po dieloch. Ďalšie '
    + 'diely sa ukladajú medzi ne, nula plechu sa nemení.', 'The sheet '
    + 'stays in one piece with the openings of the parts. The next parts '
    + 'go between them, the zero of the sheet does not change.'],
  rest_h_manual: ['Kus plechu, ktorý už máš v dielni.',
    'A piece of sheet that is already in the workshop.'],
  rest_small: ['Na plechu neostáva použiteľný obdĺžnik (aspoň 50 × 50 mm).',
    'No usable rectangle is left on the sheet (at least 50 × 50 mm).'],
  rest_w: ['Šírka X', 'Width X'],
  rest_hh: ['Výška Y', 'Height Y'],
  rest_label: ['Označenie', 'Label'],
  rest_place: ['Miesto', 'Location'],
  rest_note: ['Poznámka', 'Note'],
  rest_save: ['Uložiť zvyšok', 'Store the remnant'],
  rest_old: ['Pôvodný zvyšok {l} sa označí ako použitý.',
    'The former remnant {l} is marked as used.'],
  rest_saved: ['Zvyšok {l} uložený.', 'Remnant {l} stored.'],
  rest_dup: ['Označenie {l} už má iný voľný zvyšok.',
    'Another free remnant has the label {l}.'],
  rest_fail: ['Zvyšky: {err}', 'Remnants: {err}'],
  rest_lib: ['Knižnica zvyškov', 'Remnant library'],
  rest_show: ['Zobraziť', 'Show'],
  rest_s_free: ['Voľné', 'Free'],
  rest_s_used: ['Použité', 'Used'],
  rest_s_scrap: ['Vyradené', 'Discarded'],
  rest_none: ['Žiadny zvyšok v tomto zozname.', 'No remnant in this list.'],
  rest_area: ['{a} m²', '{a} m²'],
  rest_openings: ['otvory: {n}', 'openings: {n}'],
  rest_use: ['Použiť ako plech', 'Use as the sheet'],
  rest_to_used: ['Použitý', 'Used'],
  rest_to_scrap: ['Vyradiť', 'Discard'],
  rest_to_free: ['Vrátiť medzi voľné', 'Back to free'],
  rest_del_q: ['Vymazať zvyšok {l} z knižnice?',
    'Delete the remnant {l} from the library?'],
  rest_sheet: ['Plech', 'Sheet'],
  rest_new_sheet: ['Nový plech', 'New sheet'],
  rest_w_mat: ['Zvyšok {l} je z materiálu {m}, vybraný je iný materiál.',
    'Remnant {l} is {m}, another material is selected.'],
};
