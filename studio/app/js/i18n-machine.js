// Unimo Studio: translations of Settings -> Machine (profile of the machine)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
export const MACHINE = {
  mp_h: ['Stroj', 'Machine'],
  mp_note: ['Všetko o stroji je v machine.cfg a nikde inde. Tu sa hodnoty '
    + 'len čítajú a pri každej je sekcia a kľúč. Zmena: uprav machine.cfg '
    + '(Nastavenie → Konfigurácia) a reštartuj jadro.',
  'Everything about the machine is in machine.cfg and nowhere else. The '
    + 'values are only read here, each with its section and key. To change '
    + 'one: edit machine.cfg (Settings → Configuration) and restart the '
    + 'core.'],
  mp_no_table: ['machine.cfg nemá sekciu [table]: stroj nemá plech ani '
    + 'náhľad stroja a o profiloch sa nič nezobrazuje.',
  'machine.cfg has no [table] section: the machine has no plate layout and '
    + 'nothing about profiles is shown.'],
  mp_no_chuck: ['machine.cfg nemá sekciu [chuck]: o profiloch sa nič '
    + 'nezobrazuje.', 'machine.cfg has no [chuck] section: nothing about '
    + 'profiles is shown.'],
  mp_v_table_x: ['Plocha stola X', 'Table X'],
  mp_v_table_y: ['Plocha stola Y', 'Table Y'],
  mp_v_table_grate: ['Rošt (Z vrchu)', 'Grate (top Z)'],
  mp_v_plateThickness: ['Hrúbka plechu pre nulu Z', 'Plate thickness'],
  mp_v_safeZ: ['Bezpečné Z mimo plechu', 'Safe Z off the plate'],
  mp_v_stops_height: ['Výška dorazov nad plechom', 'Stop height'],
  mp_v_stops_margin: ['Voľný okraj pri dorazoch', 'Free margin at stops'],
  mp_v_stop_edge: ['Doraz: hrana', 'Stop: edge'],
  mp_v_stop_pos: ['Doraz: poloha', 'Stop: position'],
  mp_v_chuck_side: ['Skľučovadlo: strana', 'Chuck: side'],
  mp_v_chuck_y: ['Os tyče: Y', 'Bar axis: Y'],
  mp_v_chuck_z: ['Os tyče: Z', 'Bar axis: Z'],
  mp_v_chuck_jawEnd: ['Koniec čeľustí na X', 'Jaw end at X'],
  mp_v_chuck_maxRadius: ['Najväčší polomer tyče', 'Largest bar radius'],
  mp_v_chuck_workMin: ['Pracovný priestor profilu od X',
    'Bar work window from X'],
  mp_v_chuck_workMax: ['Pracovný priestor profilu do X',
    'Bar work window to X'],
  mp_v_chuck_check: ['Kontrola kolízie so skľučovadlom',
    'Chuck collision check'],
  mp_axis_unsaved: ['Zmeraná os tyče platí hneď, ale v machine.cfg ešte '
    + 'nie je.', 'The measured bar axis counts at once but is not in '
    + 'machine.cfg yet.'],
  mp_axis_save: ['Uložiť do machine.cfg', 'Save to machine.cfg'],
  mp_axis_saving: ['Ukladám do machine.cfg a reštartujem jadro (nikdy '
    + 'počas úlohy).', 'Saving to machine.cfg and restarting the core '
    + '(never during a job).'],
  mp_mig_h: ['Prechod na jeden machine.cfg', 'Moving to one machine.cfg'],
  mp_mig_note: ['Rozmery stroja boli dosiaľ na troch miestach (machine.cfg, '
    + 'profil v databáze Studia, cnc_axis_a.json). Nižšie sú hodnoty, ktoré '
    + 'sa zapíšu do machine.cfg. Kde sa miesta líšia, vyber zdroj.',
  'The machine dimensions were in three places (machine.cfg, the profile '
    + 'in the Studio database, cnc_axis_a.json). Below are the values to '
    + 'write to machine.cfg. Where the places differ, choose the source.'],
  mp_mig_key: ['Sekcia a kľúč', 'Section and key'],
  mp_mig_value: ['Hodnota', 'Value'],
  mp_mig_from: ['Zdroj', 'Source'],
  mp_src_cfg: ['machine.cfg', 'machine.cfg'],
  mp_src_json: ['cnc_axis_a.json (to jadro naozaj používalo)',
    'cnc_axis_a.json (what the core really used)'],
  mp_src_profile: ['profil v databáze', 'profile in the database'],
  mp_src_default: ['predvolená hodnota', 'default value'],
  mp_mig_keep: ['Pred zápisom sa spraví záloha. Komentáre a ručné úpravy '
    + 'ostanú, staré kľúče sa len zakomentujú. Staré súbory sa nemažú, '
    + 'len sa prestanú čítať.', 'A backup is made first. Comments and hand '
    + 'made changes stay, the old keys are only commented out. The old '
    + 'files are not deleted, only no longer read.'],
  mp_mig_go: ['Zapísať do machine.cfg a reštartovať',
    'Write to machine.cfg and restart'],
  mp_migrated: ['Zapísané do machine.cfg, záloha: {file}.',
    'Written to machine.cfg, backup: {file}.'],
  mp_model: ['Model stroja', 'Machine model'],
  mp_model_none: ['Bez modelu sa nakreslí jednoduchý stroj z rozmerov.',
    'Without a model a simple machine is drawn from the dimensions.'],
  mp_model_load: ['Nahrať model (GLB)', 'Upload model (GLB)'],
  mp_model_rm: ['Odstrániť model', 'Remove model'],
  mp_model_info: ['Model: {tris} trojuholníkov (zjednodušený z {from}).',
    'Model: {tris} triangles (simplified from {from}).'],
  mp_node: ['Uzol osi {axis}', 'Node of axis {axis}'],
  mp_node_none: ['– žiadny –', '– none –'],
};
