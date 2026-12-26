// Unimo Studio: translations of Settings -> Machine (profile of the machine)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
export const MACHINE = {
  mp_h: ['Profil stroja', 'Machine profile'],
  mp_note: ['Rozsahy, dorazy a kontroly nárazu idú vždy z tohto profilu, '
    + 'nikdy z obrázka. Zmeny platia po „Uložiť profil“. Profil nemení '
    + 'nastavenie dosky ani stroja.', 'Ranges, stops and collision checks '
    + 'always come from this profile, never from a picture. Changes apply '
    + 'after "Save profile". The profile changes nothing in the board or '
    + 'the machine.'],
  mp_name: ['Názov stroja', 'Machine name'],
  mp_axes: ['Osi', 'Axes'],
  mp_axis: ['Os', 'Axis'],
  mp_kind: ['Typ', 'Type'],
  mp_linear: ['posuvná', 'linear'],
  mp_rotary: ['otáčavá', 'rotary'],
  mp_dir: ['Smer', 'Direction'],
  mp_dir_p: ['kladný', 'positive'],
  mp_dir_n: ['obrátený', 'reversed'],
  mp_min: ['Od', 'Min'],
  mp_max: ['Do', 'Max'],
  mp_home: ['Domov', 'Home'],
  mp_carries: ['Hýbe', 'Moves'],
  mp_c_torch: ['horák', 'the torch'],
  mp_c_table: ['stôl', 'the table'],
  mp_a_on: ['Stroj má otáčavú os A (tyče)', 'The machine has a rotary '
    + 'axis A (bars)'],
  mp_pivot_y: ['Os tyče: Y', 'Bar axis: Y'],
  mp_pivot_z: ['Os tyče: Z', 'Bar axis: Z'],
  mp_table: ['Stôl a plech', 'Table and plate'],
  mp_table_x: ['Plocha stola X', 'Table X'],
  mp_table_y: ['Plocha stola Y', 'Table Y'],
  mp_grate: ['Rošt (Z vrchu)', 'Grate (top Z)'],
  mp_thick: ['Hrúbka plechu pre nulu Z', 'Plate thickness for Z zero'],
  mp_safez: ['Bezpečné Z mimo plechu', 'Safe Z off the plate'],
  mp_zero_note: ['Z 0 = vrch plechu tejto hrúbky. Z pod 0 slúži len na '
    + 'dotyk a tenší plech.', 'Z 0 = top of a plate of this thickness. Z '
    + 'below 0 is only for the touch and a thinner plate.'],
  mp_stops: ['Dorazy plechu', 'Plate stops'],
  mp_stop_h: ['Výška nad plechom', 'Height above the plate'],
  mp_stop_m: ['Voľný okraj pri dorazoch', 'Free margin at the stops'],
  mp_stop_edge: ['Hrana', 'Edge'],
  mp_stop_pos: ['Poloha', 'Position'],
  mp_stop_add: ['Pridať doraz', 'Add stop'],
  mp_stop_del: ['Odstrániť', 'Remove'],
  mp_stop_sample: ['Polohy dorazov sú ukážkové (ešte nezmerané)',
    'Stop positions are samples (not measured yet)'],
  mp_chuck: ['Skľučovadlo', 'Chuck'],
  mp_chuck_on: ['Stroj má skľučovadlo', 'The machine has a chuck'],
  mp_chuck_side: ['Strana', 'Side'],
  mp_side_x0: ['pri X0 (vľavo)', 'at X0 (left)'],
  mp_side_x1: ['pri X+ (vpravo)', 'at X+ (right)'],
  mp_jaw: ['Koniec čeľustí na X', 'Jaw end at X'],
  mp_reach: ['Dosah portálu k skľučovadlu', 'Gantry reach to the chuck'],
  mp_model: ['Model stroja', 'Machine model'],
  mp_model_none: ['Bez modelu sa nakreslí jednoduchý stroj z rozmerov.',
    'Without a model a simple machine is drawn from the dimensions.'],
  mp_model_load: ['Nahrať model (GLB)', 'Upload model (GLB)'],
  mp_model_rm: ['Odstrániť model', 'Remove model'],
  mp_model_info: ['Model: {tris} trojuholníkov (zjednodušený z {from}).',
    'Model: {tris} triangles (simplified from {from}).'],
  mp_node: ['Uzol osi {axis}', 'Node of axis {axis}'],
  mp_node_none: ['– žiadny –', '– none –'],
  mp_view: ['Predvolený pohľad', 'Default view'],
  mp_yaw: ['Otočenie', 'Yaw'],
  mp_pitch: ['Sklon', 'Pitch'],
  mp_save: ['Uložiť profil', 'Save profile'],
  mp_revert: ['Zrušiť zmeny', 'Discard changes'],
  mp_export: ['Exportovať do súboru', 'Export to a file'],
  mp_import: ['Importovať zo súboru', 'Import from a file'],
  mp_core: ['Použiť v jadre', 'Apply to the core'],
  mp_core_note: ['Pošle jadru geometriu skľučovadla a osi tyče (kontrola '
    + 'nárazu na stroji).', 'Sends the chuck and bar axis geometry to the '
    + 'core (collision check on the machine).'],
  mp_saved: ['Profil uložený.', 'Profile saved.'],
  mp_imported: ['Profil načítaný zo súboru – skontroluj ho a ulož.',
    'Profile read from the file – check it and save.'],
  mp_dirty: ['Neuložené zmeny', 'Unsaved changes'],
  mp_admin: ['Profil môže meniť len správca.', 'Only the administrator '
    + 'can change the profile.'],
  mp_loading: ['Načítavam…', 'Loading…'],
  mp_e_range: ['Os {axis}: „Do“ musí byť väčšie ako „Od“.', 'Axis {axis}: '
    + '"Max" must be greater than "Min".'],
  mp_e_home: ['Os {axis}: domov leží mimo rozsahu.', 'Axis {axis}: home '
    + 'is outside the range.'],
  mp_e_table: ['Plocha stola musí byť väčšia ako 0.', 'The table size '
    + 'must be above 0.'],
  mp_e_chuck_noa: ['Skľučovadlo potrebuje os A.', 'A chuck needs axis A.'],
  mp_e_pivot: ['Os tyče leží pod roštom.', 'The bar axis is below the '
    + 'grate.'],
  mp_e_stops: ['Dorazy: výška musí byť nad 0 a okraj nie záporný.',
    'Stops: the height must be above 0 and the margin not negative.'],
  mp_e_json: ['Súbor nie je platný JSON.', 'The file is not valid JSON.'],
  mp_e_format: ['Súbor nie je profil stroja.', 'The file is not a machine '
    + 'profile.'],
  glb_e_format: ['Súbor nie je platný GLB.', 'The file is not a valid '
    + 'GLB.'],
  glb_e_version: ['Podporovaný je len GLB 2.0.', 'Only GLB 2.0 is '
    + 'supported.'],
  glb_e_compressed: ['Model používa kompresiu (Draco/Meshopt). Ulož ho '
    + 'bez kompresie.', 'The model uses compression (Draco/Meshopt). '
    + 'Save it without compression.'],
  glb_e_sparse: ['Model používa riedke dáta (sparse), ktoré nepodporujeme.',
    'The model uses sparse data, which is not supported.'],
  glb_e_type: ['Model používa nepodporovaný typ údajov.', 'The model uses '
    + 'an unsupported data type.'],
  glb_e_empty: ['Model neobsahuje žiadne trojuholníky.', 'The model has '
    + 'no triangles.'],
};
