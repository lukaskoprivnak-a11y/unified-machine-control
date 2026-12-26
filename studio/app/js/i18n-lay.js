// Unimo Studio: texts of the Profile mode of Prepare and Operation (SK / EN)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

export const LAY = {
  // layout of pieces on the bars
  lay_h: ['Rozloženie kusov na tyčiach', 'Layout of pieces on the bars'],
  lay_intro: ['Celá tyč s pravými dielmi (otvory, šikmé konce). Ťukni na '
    + 'kus pre detail; kus alebo pár uchop prstom (myšou) a presuň ho na '
    + 'inú pozíciu alebo na inú tyč. Rezy, zvyšok, etapy aj cena sa hneď '
    + 'prepočítajú.',
  'The whole bar with the real parts (holes, slanted ends). Tap a piece '
    + 'for the detail; grab a piece or a pair with a finger (mouse) and '
    + 'drop it on another place or bar. Cuts, remainder, stages and price '
    + 'are computed again at once.'],
  lay_auto: ['Zoradiť automaticky', 'Sort automatically'],
  lay_back: ['Späť', 'Undo'],
  lay_manual: ['Ručné poradie (uložené)', 'Manual order (saved)'],
  lay_automatic: ['Automatické poradie', 'Automatic order'],
  lay_m_unit: ['Presúvať pár spolu', 'Move a pair together'],
  lay_m_piece: ['Presúvať jednotlivé kusy', 'Move single pieces'],
  lay_simple: ['Zjednodušené (2D) zobrazenie je zapnuté: slabšie '
    + 'zariadenie. Zmeníš ho v Nastavenie.',
  'The simplified (2D) view is on: a weak device. Change it in Settings.'],
  lay_rest: ['Zvyšok {rest} mm vrátane {chuck} mm skľučovadla · kusov: {n}',
    'Remainder {rest} mm including the {chuck} mm chuck part · pieces: {n}'],
  lay_new_zone: ['Sem pusti kus pre novú tyč',
    'Drop a piece here for a new bar'],
  lay_pick: ['Ťukni na kus tyče: zobrazí sa jeho detail.',
    'Tap a piece of the bar to see its detail.'],
  lay_det_h: ['Kus {l} · {len} mm', 'Piece {l} · {len} mm'],
  lay_det_facts: ['{name}: dĺžka {len} mm, konce {ang}, otvory: {holes}',
    '{name}: length {len} mm, ends {ang}, holes: {holes}'],
  lay_d_piece: ['Kus', 'Piece'],
  lay_d_whole: ['Celá tyč', 'Whole bar'],
  lay_det_aria: ['Detail kusa', 'Piece detail'],
  lay_det_help: ['Otáčaj ťahom prsta alebo myšou, priblíž dvoma prstami '
    + 'alebo kolieskom.',
  'Rotate by dragging a finger or the mouse, zoom with two fingers or the '
    + 'wheel.'],
  lay_det_simple: ['Zjednodušené zobrazenie: bočný pohľad bez otáčania.',
    'Simplified view: a side view without rotation.'],
  lay_exag: ['Priečny rozmer tyče je kvôli čitateľnosti zväčšený {k}×; '
    + 'dĺžky sú v mierke.',
  'The cross size of the bar is enlarged {k}× to be readable; lengths are '
    + 'to scale.'],
  lay_left: ['Posunúť doľava', 'Move left'],
  lay_right: ['Posunúť doprava', 'Move right'],
  lay_to_bar: ['Na tyč', 'To bar'],
  lay_new_bar: ['Nová tyč', 'New bar'],
  lay_edge: ['Ďalej to nejde: kus je na kraji tyče.',
    'It cannot go further: the piece is at the end of the bar.'],
  lay_moved: ['Presunuté ({n} ks). Rezy, zvyšok aj cena sú prepočítané.',
    'Moved ({n} pcs). Cuts, remainder and price are computed again.'],
  lay_split: ['Pozor: rozdelil sa šikmý pár, spotreba tyče vzrástla o '
    + '{mm} mm (párov menej: {n}).',
  'Note: a slanted pair was split, the bar consumption grew by {mm} mm '
    + '(fewer pairs: {n}).'],
  lay_nofit: ['Kus sa tam nezmestí: potrebuje {need} mm, na tyči je '
    + '{room} mm. Presun sa nevykonal.',
  'The piece does not fit there: it needs {need} mm, the bar has {room} '
    + 'mm. Nothing was moved.'],
  lay_bad: ['Presun sa nedá vykonať. Nič sa nezmenilo.',
    'The move cannot be made. Nothing changed.'],
  lay_other_group: ['Kus sa dá presunúť iba na tyč rovnakého profilu a '
    + 'materiálu.',
  'A piece can only go to a bar of the same profile and material.'],
  lay_auto_done: ['Poradie je zasa automatické (tlačidlo Späť ho vráti).',
    'The order is automatic again (Undo brings it back).'],
  lay_undone: ['Vrátené o krok späť.', 'Undone.'],
  plan_p_overfull: ['Tyč č. {no}: kusy sa na ňu nezmestia.',
    'Bar no. {no}: the pieces do not fit on it.'],
  set_view3d: ['Zobrazenie profilov', 'View of profiles'],
  set_view3d_h: ['Automaticky: na slabom zariadení (Raspberry) sa kreslí '
    + 'jednoduchý 2D pohľad.',
  'Auto: a weak device (Raspberry) draws a simple 2D view.'],
  v3_on: ['Vždy 3D', 'Always 3D'],
  v3_off: ['Vždy 2D', 'Always 2D'],
  // Prepare, Profile mode: cards
  pp_material: ['Materiál', 'Material'],
  pp_sh_h: ['Rúra alebo jokel podľa rozmerov', 'Tube or rectangular tube '
    + 'by dimensions'],
  pp_sh_intro: ['Bez súboru STEP: zadaj rozmery, dĺžku, uhly koncov a '
    + 'otvory. Uloží sa rovnaký záznam ako po importe STEP. Uhol konca je '
    + 'odklon rezu od kolmého rezu (0 = kolmý).',
  'Without a STEP file: enter the dimensions, length, end angles and '
    + 'holes. The same record is saved as after a STEP import. The end '
    + 'angle is the tilt of the cut from a square cut (0 = square).'],
  pp_len_long: ['Dĺžka (po špičky najdlhších strán, mm)',
    'Length (to the tips of the longest sides, mm)'],
  pp_angle0: ['Uhol konca 1 (°)', 'End 1 angle (°)'],
  pp_angle1: ['Uhol konca 2 (°)', 'End 2 angle (°)'],
  pp_across: ['Šikmý rez smeruje naprieč', 'The slanted cut runs across'],
  pp_across_w: ['širšou stranou (šírka)', 'the wider side (width)'],
  pp_across_h: ['užšou stranou (výška)', 'the narrower side (height)'],
  pp_holes_h: ['Otvory', 'Holes'],
  pp_hole_d: ['Priemer otvoru (mm)', 'Hole diameter (mm)'],
  pp_hole_pos: ['Poloha od začiatku (mm)', 'Position from the start (mm)'],
  pp_hole_az: ['Smer otvoru (°)', 'Hole direction (°)'],
  pp_hole_add: ['Pridať otvor', 'Add a hole'],
  pp_sh_add: ['Uložiť profil', 'Save the profile'],
  sh_e_name: ['Zadaj názov.', 'Enter a name.'],
  sh_e_qty: ['Počet kusov musí byť 1 až 9999.',
    'The number of pieces must be 1 to 9999.'],
  sh_e_od: ['Priemer rúry musí byť väčší ako 0.',
    'The tube diameter must be greater than 0.'],
  sh_e_wh: ['Šírka aj výška jokla musia byť väčšie ako 0.',
    'Width and height of the rectangular tube must be greater than 0.'],
  sh_e_wall: ['Stena musí byť väčšia ako 0 a menšia ako polovica '
    + 'menšieho rozmeru.',
  'The wall must be greater than 0 and less than half of the smaller '
    + 'size.'],
  sh_e_len: ['Dĺžka musí byť väčšia ako 0.', 'The length must be greater '
    + 'than 0.'],
  sh_e_angle: ['Uhol konca musí byť 0 až 75°.',
    'The end angle must be 0 to 75°.'],
  sh_e_radius: ['Vonkajší polomer rohu nesmie byť väčší ako polovica '
    + 'menšieho rozmeru.',
  'The outer corner radius must not exceed half of the smaller size.'],
  sh_e_angle_len: ['Šikmé konce spolu zaberú celú dĺžku: predĺž kus alebo '
    + 'zmenši uhol.',
  'The slanted ends take the whole length: lengthen the piece or reduce '
    + 'the angle.'],
  sh_e_hole_d: ['Otvor {n}: priemer musí byť kladný a menší ako rozmer '
    + 'profilu.',
  'Hole {n}: the diameter must be positive and smaller than the profile.'],
  sh_e_hole_pos: ['Otvor {n}: musí ležať celý v dĺžke kusa.',
    'Hole {n}: it must lie wholly within the length of the piece.'],
  pp_parts_h: ['Kusy na rezanie', 'Pieces to cut'],
  pp_parts_sum: ['Spolu {n} ks, {m} m, približne {kg} kg',
    'Total {n} pcs, {m} m, about {kg} kg'],
  pp_cuts_h: ['Tabuľka rezov a PDF', 'Table of cuts and PDF'],
  pp_wall: ['stena', 'wall'],
  pp_t_h: ['Parametre horáka podľa materiálu a steny',
    'Torch parameters by material and wall'],
  pp_t_intro: ['Ukážkové hodnoty sú vymyslené: uprav ich podľa svojho '
    + 'zdroja a spotrebných dielov. Od 0.8 sa použijú v programe pálenia '
    + 'profilu (prúd, posuv, prierazenie, výška, šírka rezu).',
  'The sample values are made up: change them to your source and '
    + 'consumables. Since 0.8 they are used in the burning program of a '
    + 'profile (current, feed, pierce, height, kerf).'],
  pp_t_from: ['Stena od (mm)', 'Wall from (mm)'],
  pp_t_to: ['Stena do (mm)', 'Wall to (mm)'],
  pp_t_amps: ['Prúd (A)', 'Current (A)'],
  pp_t_feed: ['Posuv (mm/min)', 'Feed (mm/min)'],
  pp_t_pierce: ['Prepálenie (s)', 'Pierce delay (s)'],
  pp_t_height: ['Výška horáka (mm)', 'Torch height (mm)'],
  pp_t_kerf: ['Rez (mm)', 'Kerf (mm)'],
  pp_t_add: ['Pridať riadok', 'Add a row'],
  pp_t_reset: ['Vrátiť ukážkové hodnoty', 'Restore the sample values'],
  pp_t_use_h: ['Čo platí pre uložené profily', 'What applies to the saved '
    + 'profiles'],
  pp_t_row: ['{a} A, {v} mm/min, prepálenie {p} s, výška {h} mm',
    '{a} A, {v} mm/min, pierce {p} s, height {h} mm'],
  pp_t_none: ['pre tento materiál a stenu nie je riadok',
    'no row for this material and wall'],
  pp_t_nosave: ['Parametre sa nepodarilo uložiť: {err}',
    'The parameters could not be saved: {err}'],
  pp_ex_h: ['Export / Páliť – profily', 'Export / Cut – profiles'],
  pp_ex_info: ['Pálenie profilu sa spúšťa v Prevádzke (panel Pálenie '
    + 'profilu): program sa robí po etapách a nahrá na stroj pri štarte '
    + 'etapy. Tu je len simulácia.',
  'Burning a profile is started in Operation (panel Burning the profile): '
    + 'the program is made by stages and sent to the machine when a stage '
    + 'starts. Here is the simulation only.'],
  pp_cost_h: ['Cena profilov', 'Price of profiles'],
  pp_cost_intro: ['Cena za meter alebo kilogram, rezy (rovné a šikmé) a '
    + 'manipulácia. Jedna ponuka môže mať plechy aj profily.',
  'Price per metre or kilogram, cuts (straight and slanted) and handling. '
    + 'One offer can have sheets and profiles.'],
  pp_cost_rights: ['Ceny a ponuky vidí iba používateľ s oprávnením.',
    'Prices and offers are for a user with the right.'],
  // simulation / the table in Operation
  sim_banner: ['SIMULÁCIA', 'SIMULATION'],
  sim_banner2: ['Do stroja sa nič nepošle.', 'Nothing is sent to the machine.'],
  sim_all: ['Celá tyč', 'Whole bar'],
  sim_torchv: ['Horák', 'Torch'],
  sim_switch: ['Prepnúť pohľad: celá tyč alebo horák',
    'Switch the view: whole bar or torch'],
  sim_mark: ['SIMULÁCIA', 'SIMULATION'],
  sim_none: ['Na simuláciu treba aspoň jeden uložený profil a rezný plán.',
    'The simulation needs at least one saved profile and a cutting plan.'],
  sim_bar: ['Tyč', 'Bar'],
  sim_aria: ['Stôl s tyčou a horákom (simulácia)',
    'The table with the bar and the torch (simulation)'],
  sim_aria2: ['Detail horáka a pálenej tyče (simulácia)',
    'Detail of the torch and the bar being burned (simulation)'],
  sim_torch_view: ['pohľad na horák, v mierke', 'torch view, to scale'],
  sim_play: ['Hrať', 'Play'],
  sim_pause: ['Pauza', 'Pause'],
  sim_reset: ['Od začiatku', 'From the start'],
  sim_view: ['Celý pohľad', 'Whole view'],
  sim_speed: ['Rýchlosť', 'Speed'],
  sim_time: ['Čas simulácie', 'Simulation time'],
  sim_now: ['Etapa {stage}/{n} · rez {cut} · {phase}',
    'Stage {stage}/{n} · cut {cut} · {phase}'],
  plan_oh_h: ['Šikmý rez', 'Slanted cut'],
  plan_oh_l: ['Kus pri šikmom reze', 'Piece at a slanted cut'],
  plan_oh_off: ['Štandardne (bez posunu)', 'Standard (no shift)'],
  plan_oh_a: ['Kus A dosadne bez presahu', 'Piece A fits without overhang'],
  plan_oh_b: ['Kus B dosadne bez presahu', 'Piece B fits without overhang'],
  plan_oh_p: ['Šikmý rez prechádza stenou naklonene: pri hrúbke t a uhle α '
    + 'sa vonkajšia a vnútorná plocha líšia o t·tan α·cos(azimut). Voľba '
    + 'posunie rez v X o túto odchýlku tak, aby materiál vybraného kusa '
    + 'nepresahoval rovinu rezu. Dĺžky kusov v pláne sa o posun zmenia (v '
    + 'zátvorke sú pôvodné).',
  'A slanted cut leans through the wall: for a wall t and an angle α the '
    + 'outer and the inner face differ by t·tan α·cos(azimuth). The choice '
    + 'moves the cut in X by that amount so that the material of the chosen '
    + 'piece does not pass the plane of the cut. The lengths of the pieces '
    + 'change by the shift (the original ones are in brackets).'],
  plan_oh_row: ['{name}: stena {wall} mm, {angle}° → odchýlka až {d} mm',
    '{name}: wall {wall} mm, {angle}° → deviation up to {d} mm'],
  plan_oh_shift: ['Posunutých šikmých rezov: {n}, najviac o {d} mm.',
    'Shifted slanted cuts: {n}, by {d} mm at most.'],
  sim_p_hold: ['pozastavené pred oddelením kusa (horák vypnutý)',
    'paused before the piece is separated (torch off)'],
  sim_sup: ['Podpery pod tyčou: X:šírka (mm)',
    'Supports under the bar: X:width (mm)'],
  sim_sup_ph: ['napr. 1200:60, 2200:60', 'e.g. 1200:60, 2200:60'],
  sim_sup_lbl: ['podpera X {x} · {w} mm', 'support X {x} · {w} mm'],
  sim_hold: ['Pozastaviť pred oddelením kusa', 'Pause before separating a piece'],
  sim_hold_off: ['nie', 'no'], sim_hold_on: ['áno (horák vypnutý)',
    'yes (torch off)'],
  sim_thc: ['THC je pri profiloch vypnuté.', 'THC is off for profiles.'],
  sim_w_support: ['Rez {cuts} prechádza podperou (X {x}): cez podperu sa '
    + 'nereže. Posuň podperu alebo kus.',
  'Cut {cuts} passes through a support (X {x}): the torch does not cut '
    + 'through a support. Move the support or the piece.'],
  sim_p_turn: ['otáčanie tyče (horák zhasnutý)', 'turning the bar (torch off)'],
  sim_speed: ['rýchlosť po povrchu {v} mm/min ({pct} %, obmedzuje os {by})',
    'surface speed {v} mm/min ({pct} %, limited by axis {by})'],
  sim_w_slow: ['Pri tomto reze klesne skutočná rýchlosť po povrchu na {pct} % '
    + 'zadanej ({v} namiesto {feed} mm/min, obmedzuje os {by}). Pod {slow} % '
    + 'sa rez nepodarí dobre. Skús voľbu „Po stenách“ alebo pomalšie '
    + 'parametre.',
  'In this cut the real surface speed falls to {pct} % of the wanted one '
    + '({v} instead of {feed} mm/min, axis {by} limits it). Below {slow} % '
    + 'the cut will not be good. Try "By the walls" or slower parameters.'],
  sim_w_slow_w: ['Aj po stenách klesne rýchlosť na {pct} % zadanej ({v} '
    + 'namiesto {feed} mm/min, obmedzuje os {by}).',
  'Even by the walls the speed falls to {pct} % of the wanted one ({v} '
    + 'instead of {feed} mm/min, axis {by}).'],
  sim_jmode: ['Jokel / pravouhlý profil', 'Joker / rectangular profile'],
  sim_jm_s: ['Plynulo (A sa točí cez rohy)', 'Smooth (A turns round corners)'],
  sim_jm_w: ['Po stenách (tyč stojí, horák zhasne a zdvihne sa)',
    'By the walls (the bar stands, the torch goes out and up)'],
  sim_lim_h: ['Limity osí (predpoklady)', 'Axis limits (assumptions)'],
  sim_lim_p: ['Zatiaľ nie sú namerané, sú to nastaviteľné predpoklady. Z: '
    + 'rýchlosť vyplýva zo stúpania skrutky 1605 (5 mm) a otáčok motora. '
    + 'A aj A2 sa točia rovnako.',
  'Not measured yet, these are adjustable assumptions. Z: the speed follows '
    + 'from the pitch of the 1605 ball screw (5 mm) and the motor speed. A '
    + 'and A2 turn the same.'],
  sim_l_yv: ['Y rýchlosť (mm/s)', 'Y speed (mm/s)'],
  sim_l_ya: ['Y zrýchlenie (mm/s²)', 'Y acceleration (mm/s²)'],
  sim_l_zp: ['Z stúpanie skrutky (mm)', 'Z screw pitch (mm)'],
  sim_l_zr: ['Z otáčky motora max. (ot/min)', 'Z motor speed max. (rpm)'],
  sim_l_za: ['Z zrýchlenie (mm/s²)', 'Z acceleration (mm/s²)'],
  sim_l_av: ['A rýchlosť (°/s)', 'A speed (°/s)'],
  sim_l_aa: ['A zrýchlenie (°/s²)', 'A acceleration (°/s²)'],
  sim_l_rm: ['Najmenší polomer rohu (mm)', 'Smallest corner radius (mm)'],
  sim_l_lf: ['Zdvih horáka pri otáčaní (mm)', 'Torch lift when turning (mm)'],
  sim_p_rapid: ['presun', 'moving'],
  sim_p_pierce: ['prepálenie', 'piercing'],
  sim_p_burn: ['pálenie', 'burning'],
  sim_p_push: ['posun tyče', 'pushing the bar'],
  sim_p_idle: ['stojí', 'idle'],
  sim_jump: ['Prejsť na rez', 'Jump to a cut'],
  sim_cut: ['Rez {n}: {l} @ {at} mm', 'Cut {n}: {l} @ {at} mm'],
  sim_stages_h: ['Etapy: {n}', 'Stages: {n}'],
  sim_e_window: ['Rez {label} potrebuje {need} mm, okno pálenia má iba '
    + '{window} mm. Zväčši okno alebo skráť kus.',
  'Cut {label} needs {need} mm, the burn window is only {window} mm. '
    + 'Enlarge the window or shorten the piece.'],
  sim_st_no: ['Etapa', 'Stage'],
  sim_st_cuts: ['Rezy', 'Cuts'],
  sim_st_burn: ['Pálenie od – do (mm)', 'Burning from – to (mm)'],
  sim_st_push: ['Posun tyče dovnútra', 'Pushing the bar inward'],
  sim_push_to: ['o {d} mm (na {p} mm)', 'by {d} mm (to {p} mm)'],
  sim_push_none: ['koniec', 'end'],
  sim_setup_h: ['Nastavenie scény', 'Scene set-up'],
  sim_table_cfg: ['Rozmery stola z konfigurácie stroja: {x} × {y} mm, zdvih '
    + 'osi Z {z} mm.', 'Table size from the machine configuration: {x} × {y} '
    + 'mm, Z travel {z} mm.'],
  sim_table_unknown: ['Rozmery stola v konfigurácii stroja nie sú: scéna '
    + 'používa náhradné 3000 × 1500 mm.',
  'The machine configuration has no table size: the scene uses a '
    + 'substitute 3000 × 1500 mm.'],
  sim_axis: ['Os tyče nad stolom (mm)', 'Bar axis above the table (mm)'],
  sim_y: ['Poloha tyče naprieč stolom Y (mm)',
    'Position of the bar across the table Y (mm)'],
  sim_win: ['Okno pálenia od voľného konca (mm)',
    'Burn window from the free end (mm)'],
  sim_side: ['Strana, na ktorú tyč presahuje', 'Side where the bar sticks '
    + 'out'],
  sim_side_r: ['vpravo', 'right'],
  sim_side_l: ['vľavo', 'left'],
  sim_help: ['Tyč leží pozdĺž osi X na stole, jej voľný koniec je pod '
    + 'horákom, zvyšok presahuje za stôl so skľučovadlom. Po vypálení '
    + 'etapy sa tyč posunie dovnútra o vypálenú dĺžku. Otáčaj pohľad ťahom, '
    + 'približuj dvoma prstami alebo kolieskom.',
  'The bar lies along X on the table, its free end under the torch, the '
    + 'rest sticks out beyond the table with the chuck. After a stage is '
    + 'burned the bar is pushed inward by the burned length. Rotate the '
    + 'view by dragging, zoom with two fingers or the wheel.'],
  sim_chuck_front: ['Predné skľučovadlo (valčeky od X {x})',
    'Front chuck (rollers from X {x})'],
  sim_reach: ['Horák najďalej X {x}', 'Torch reaches X {x} at most'],
  sim_table: ['Stôl {x} × {y} mm', 'Table {x} × {y} mm'],
  sim_window: ['Okno pálenia {w} mm', 'Burn window {w} mm'],
  sim_exag: ['priečny rozmer tyče zväčšený {k}×, dĺžky v mierke',
    'cross size of the bar enlarged {k}×, lengths to scale'],
  sim_chuck: ['Skľučovadlo', 'Chuck'],
  sim_torch: ['Horák', 'Torch'],
  sim_w_table: ['Tyč sa pri otáčaní dotkne stola: os je {axis} mm nad '
    + 'stolom, najväčší polomer profilu {r} mm, rezerva má byť aspoň {c} '
    + 'mm. Zvýš os.',
  'The bar would touch the table when turning: the axis is {axis} mm '
    + 'above the table, the largest radius of the profile is {r} mm, the '
    + 'clearance should be at least {c} mm. Raise the axis.'],
  sim_w_y: ['Tyč pri otáčaní vyjde mimo stôl: poloha Y {y} mm, polomer {r} '
    + 'mm, šírka stola {w} mm.',
  'The bar would leave the table when turning: Y {y} mm, radius {r} mm, '
    + 'table width {w} mm.'],
  sim_w_window: ['Okno pálenia {w} mm je dlhšie, než sa horák dostane nad '
    + 'stolom ({x} mm od okraja).',
  'The burn window {w} mm is longer than the torch reaches over the table '
    + '({x} mm from the edge).'],
  sim_w_z: ['Horák sa nedvihne dosť vysoko: pri rohu profilu treba {need} '
    + 'mm, os Z má {z} mm.',
  'The torch does not rise high enough: the corner of the profile needs '
    + '{need} mm, the Z axis has {z} mm.'],
  pl_h: ['Plech v stroji', 'The plate in the machine'],
  pl_intro: ['Plech leží v rohu dorazov (X0 Y0). Môžeš ho potiahnuť, otočiť '
    + 'alebo zadať presnú polohu; pri dorazoch sa prichytí. Červené okolie '
    + 'dorazov je zakázané pre horák.',
  'The plate lies in the corner of the stops (X0 Y0). Drag it, turn it or '
    + 'enter the exact position; it snaps to the stops. The red area '
    + 'around the stops is forbidden for the torch.'],
  pl_x: ['Roh plechu X (mm)', 'Plate corner X (mm)'],
  pl_y: ['Roh plechu Y (mm)', 'Plate corner Y (mm)'],
  pl_rot: ['Otočenie (°)', 'Turn (°)'],
  pl_to_stops: ['Na dorazy', 'To the stops'],
  pl_turn90: ['Otočiť o 90°', 'Turn by 90°'],
  pl_turn90m: ['Otočiť o −90°', 'Turn by −90°'],
  pl_on_stops: ['Plech je na dorazoch: pred rezom stačí nahmatať výšku.',
    'The plate is on the stops: only the height is touched before the cut.'],
  pl_off_stops: ['Plech nie je na dorazoch: pred rezom treba nájsť jeho roh '
    + 'a otočenie (ak polohu nezadáš presne).', 'The plate is not on the '
    + 'stops: its corner and turn must be found before the cut (unless you '
    + 'enter the exact position).'],
  pl_w_outside: ['Plech presahuje stôl.', 'The plate goes beyond the table.'],
  pl_w_over_stop: ['Plech leží cez doraz {n}.', 'The plate lies over stop '
    + '{n}.'],
  pl_w_stop_hit: ['Rez {cut} je {d} mm od dorazu {stop}: horák musí byť '
    + 'aspoň {m} mm od dorazu. Posuň plech alebo diel.',
  'Cut {cut} is {d} mm from stop {stop}: the torch must keep at least {m} '
    + 'mm from a stop. Move the plate or the part.'],
  pl_w_no_touch: ['Na plechu nie je miesto na dotyk výšky (vnútri plechu, '
    + 'mimo rezov, hrán a dorazov). Uvoľni miesto alebo zmenši diely.',
  'There is no place on the plate to touch the height (inside the plate, '
    + 'away from the cuts, edges and stops).'],
  pl_w_safez: ['Bezpečná výška horáka je nižšia ako doraz + 5 mm ({h} mm '
    + 'nad plechom): presuny musia ísť nad dorazmi.', 'The safe height of '
    + 'the torch is lower than the stop + 5 mm ({h} mm above the plate): '
    + 'travel must go above the stops.'],
  pl_touch: ['Výšku plechu nahmatám v {n} bodoch vnútri plechu, mimo rezov, '
    + 'hrán a dorazov.', 'The height is touched at {n} points inside the '
    + 'plate, away from the cuts, edges and stops.'],
  pl_not_verified: ['Plech nie je na dorazoch a jeho roh a otočenie nie sú '
    + 'overené. Nájdi ich alebo zadaj presnú polohu.', 'The plate is not on '
    + 'the stops and its corner and turn are not verified. Find them or '
    + 'enter the exact position.'],
  pl_fix: ['Nájsť roh a otočenie', 'Find the corner and turn'],
  pl_find_h: ['Nájdenie rohu a otočenia', 'Finding the corner and turn'],
  pl_find_intro: ['Dojdi horákom ručne (posuv po osiach) na tri body '
    + 'plechu a zakaždým stlač „Zapamätať bod“.', 'Move the torch by hand '
    + 'to three points of the plate and press "Remember the point" each '
    + 'time.'],
  pl_find1: ['Bod 1 na prednej hrane (vľavo)', 'Point 1 on the front edge '
    + '(left)'],
  pl_find2: ['Bod 2 na prednej hrane (vpravo, ďaleko od bodu 1)', 'Point 2 '
    + 'on the front edge (right, far from point 1)'],
  pl_find3: ['Bod 3 na ľavej hrane', 'Point 3 on the left edge'],
  pl_mark: ['Zapamätať bod {n}', 'Remember the point {n}'],
  pl_find_reset: ['Znova', 'Again'],
  pl_find_bad: ['Body 1 a 2 sú príliš blízko: zopakuj.', 'Points 1 and 2 '
    + 'are too close: repeat.'],
  pl_no_pos: ['Poloha stroja nie je známa.', 'The position of the machine '
    + 'is not known.'],
  pl_bar_note: ['Kým je v skľučovadle tyč, plech musí byť zo stola preč; a '
    + 'naopak, pred plechom vyber tyč zo skľučovadla.', 'While a bar is in '
    + 'the chuck, the plate must be off the table; and the other way, take '
    + 'the bar out of the chuck before the plate.'],
  sum_parts: ['Kusov', 'Pieces'],
  sum_material: ['Materiál', 'Material'],
  sum_cut: ['Rez', 'Cut'],
  sum_pierces: ['prepálení', 'pierces'],
  sum_time: ['Čas (odhad)', 'Time (estimate)'],
  sum_nozzle: ['Zostava', 'Assembly'],
  sum_place: ['Plech', 'Plate'],
  nz_none_short: ['chýbajú hodnoty: START je zablokovaný', 'values are '
    + 'missing: START is blocked'],
  pl_on_stops_short: ['na dorazoch', 'on the stops'],
  pl_off_stops_short: ['mimo dorazov', 'off the stops'],
  nz_sheet_job: ['Plech', 'Plate'],
  nz_h: ['Čo mám namontované', 'What is mounted'],
  nz_intro: ['Zostava = tryska, kryt a elektróda pod jedným názvom. Má prúd '
    + 'zdroja a tabuľku hodnôt podľa materiálu a hrúbky. Program prúd '
    + 'nenastavuje: len ti povie, čo nastaviť na zdroji.',
  'An assembly = nozzle, shield and electrode under one name. It has the '
    + 'current of the source and a table of values by material and '
    + 'thickness. The program does not set the current: it only tells you '
    + 'what to set on the source.'],
  nz_mounted: ['Čo mám namontované', 'What is mounted'],
  nz_sample: ['ukážkové', 'sample'],
  nz_add: ['Nová zostava', 'New assembly'],
  nz_copy: ['Kopírovať', 'Copy'],
  nz_rm: ['Zmazať zostavu', 'Delete assembly'],
  nz_name: ['Názov zostavy', 'Name of the assembly'],
  nz_amps: ['Prúd na zdroji (A)', 'Current on the source (A)'],
  nz_sample_note: ['Hodnoty sú ukážkové (vymyslené), kým ich nepotvrdíš ako '
    + 'svoje.', 'The values are samples (made up) until you confirm them '
    + 'as yours.'],
  nz_confirm: ['Potvrdzujem, hodnoty sú moje', 'I confirm: the values are '
    + 'mine'],
  nz_job_h: ['Čo platí pre túto úlohu', 'What applies to this job'],
  nz_set_amps: ['Na zdroji nastav {a} A', 'Set {a} A on the source'],
  nz_none_row: ['zostava „{set}“ nemá hodnoty pre tento materiál a hrúbku',
    'the assembly "{set}" has no values for this material and thickness'],
  nz_missing: ['Zostava „{set}“ nemá hodnoty pre {material} {t} mm: '
    + 'doplň tabuľku alebo namontuj inú zostavu.', 'The assembly "{set}" '
    + 'has no values for {material} {t} mm: complete the table or mount '
    + 'another assembly.'],
  nz_fix: ['Opraviť v zostavách', 'Fix in the assemblies'],
  sad_end: ['Koniec {n}', 'End {n}'],
  sad_t_straight: ['Rovný', 'Straight'],
  sad_t_slant: ['Šikmý', 'Slanted'],
  sad_t_saddle: ['Sedlo na rúru', 'Saddle on a tube'],
  sad_turn: ['Natočenie konca (°)', 'Turn of the end (°)'],
  sad_od2: ['Priemer druhej rúry (mm)', 'Diameter of the other tube (mm)'],
  sad_angle: ['Uhol rúr (°, 0 = kolmo, T)', 'Angle of the tubes (°, 0 = T)'],
  sad_info: ['Sedlo je hlboké {depth} mm; medzera pri stene až {gap} mm '
    + '(na {at}°).', 'The saddle is {depth} mm deep; the gap at the wall '
    + 'up to {gap} mm (at {at}°).'],
  sad_torch: ['Horák ide stále zvisle; reže sa po vnútornej hrane steny.',
    'The torch stays vertical; the cut follows the inner edge of the wall.'],
  hole_shape: ['Tvar', 'Shape'],
  hole_circle: ['Kruh', 'Circle'],
  hole_square: ['Štvorec', 'Square'],
  hole_rect: ['Obdĺžnik', 'Rectangle'],
  hole_b: ['Šírka (mm)', 'Width (mm)'],
  hole_len: ['Rozmer pozdĺž (mm)', 'Size along (mm)'],
  sh_e_hole_b: ['Otvor {n}: šírka musí byť kladná a menšia ako rozmer '
    + 'profilu.', 'Hole {n}: the width must be positive and smaller than '
    + 'the profile.'],
  sad_e_tube: ['Sedlo: zadaj priemer a stenu rúry.',
    'Saddle: enter the diameter and the wall of the tube.'],
  sad_e_od2_none: ['Koniec {n}: zadaj priemer druhej rúry.',
    'End {n}: enter the diameter of the other tube.'],
  sad_e_od2_small: ['Koniec {n}: druhá rúra ({od2} mm) nesmie byť menšia ako '
    + 'tá, ktorú režeš ({od} mm).', 'End {n}: the other tube ({od2} mm) must '
    + 'not be smaller than the one you cut ({od} mm).'],
  sad_e_angle: ['Koniec {n}: uhol rúr musí byť 0 až {max}°.',
    'End {n}: the angle of the tubes must be 0 to {max}°.'],
  sad_e_none: ['Koniec {n}: takto sa rúra do druhej nezmestí (nemá priesečník).',
    'End {n}: the tube does not meet the other one like this.'],
  sad_e_mix: ['Sedlo sa nedá spojiť so šikmým koncom v jednom kuse.',
    'A saddle cannot be combined with a slanted end in one piece.'],
  sad_e_rect: ['Sedlo sa dá len na rúre, nie na jokli.',
    'A saddle is possible only on a tube, not on a rectangular profile.'],
  sad_e_len: ['Sedlá zaberú {depth} mm: predĺž kus.',
    'The saddles take {depth} mm: lengthen the piece.'],
  sad_e_hole: ['Otvor {n}: zasahuje do sedla.', 'Hole {n}: it reaches into '
    + 'the saddle.'],
  sim_open_run: ['Simulácia aj stôl v Prevádzke', 'Simulation and table in '
    + 'Operation'],
};
