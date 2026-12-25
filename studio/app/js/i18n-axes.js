// Unimo Studio: texts of the extra axes (SK / EN)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

export const AXES = {
  set_axes: ['Osi', 'Axes'],
  xa_title: ['Ďalšie osi', 'Extra axes'],
  xa_axis: ['Os', 'Axis'],
  xa_unknown: ['poloha neznáma', 'position unknown'],
  xa_minus: ['Mínus', 'Minus'], xa_plus: ['Plus', 'Plus'],
  xa_more: ['Ďalšie osi', 'Extra axes'],
  xa_zero: ['Nula', 'Zero'],
  xa_home: ['Domov', 'Home'],
  xa_jog: ['Ručný posun', 'Manual move'],
  xa_to: ['Otočiť na', 'Turn to'],
  xa_moving: ['hýbe sa…', 'moving…'],
  xa_unhomed: ['nereferovaná', 'not homed'],
  xa_unzeroed: ['poloha neznáma po štarte: nastav Nulu',
    'position unknown after a start: set Zero'],
  xa_guard_ok: ['Horák je nad tyčou (Z %z%, treba aspoň %need% mm pre '
    + 'polomer %r% mm): otáčanie je povolené.',
  'The torch is above the bar (Z %z%, at least %need% mm needed for the '
    + 'radius %r% mm): turning is allowed.'],
  xa_guard_low_s: ['Zdvihni horák (Z %z% z %need% mm): otáčanie sa odmietne.',
    'Raise the torch (Z %z% of %need% mm): turning is refused.'],
  xa_guard_low: ['Horák je nízko (Z %z%, treba aspoň %need% mm pre polomer '
    + '%r% mm): otáčanie sa odmietne. Zdvihni horák.',
  'The torch is low (Z %z%, at least %need% mm needed for the radius %r% '
    + 'mm): turning will be refused. Raise the torch.'],
  xa_align: ['Zarovnanie jokla dotykom', 'Levelling the chuck jaw by touch'],
  xa_align_h: ['Postav horák nad vrchnú stenu na prvom mieste a stlač '
    + 'Dotyk 1, potom ho presuň v Y aspoň o 5 mm a stlač Dotyk 2. Z dvoch '
    + 'bodov sa vypočíta sklon a os A sa o neho opraví.',
  'Put the torch above the top wall at a first place and press Touch 1, '
    + 'then move it at least 5 mm in Y and press Touch 2. The tilt is '
    + 'computed from the two points and axis A is corrected by it.'],
  xa_touch1: ['Dotyk 1', 'Touch 1'], xa_touch2: ['Dotyk 2', 'Touch 2'],
  xa_calc: ['Vypočítať sklon', 'Compute the tilt'],
  xa_apply: ['Zarovnať', 'Level'],
  xa_apply_q: ['Os A sa otočí o vypočítanú korekciu a vynuluje sa. '
    + 'Pokračovať?', 'Axis A will turn by the computed correction and be '
    + 'zeroed. Continue?'],
  xa_res: ['Sklon %tilt%°, korekcia %fix%°.', 'Tilt %tilt%°, correction %fix%°.'],
  xa_applied: ['Zarovnané, nula nastavená.', 'Levelled, zero set.'],
  xa_add: ['Osi a výstupy: + Pridať os', 'Axes and outputs: + Add axis'],
  xa_add_h: ['Otvorí zoznam osí bez prechodu celým sprievodcom: pridáš, '
    + 'presunieš na iný výstup alebo odstrániš os a „Použiť v simulácii“ '
    + 'ich zapíše do simulovaného stroja (po reštarte jadra sa ukážu v '
    + 'Prevádzke).', 'Opens the list of axes without the whole wizard: add, '
    + 'move to another output or remove an axis; "Use in the simulation" '
    + 'writes them into the simulated machine (they show in Operation after '
    + 'the core restarts).'],
  xa_set_h: ['Os A a pomocné osi: geometria, meranie dotykom a kalibrácia '
    + 'prevodu. Osi pridáš v sprievodcovi (výstupom motora priradíš '
    + 'úlohu).', 'Axis A and the auxiliary axes: geometry, measuring by '
    + 'touch and the calibration of the gearbox. Axes are added in the '
    + 'wizard (give a motor output a job).'],
  xa_none: ['Zatiaľ nie je nastavená žiadna ďalšia os.',
    'No extra axis is set up yet.'],
  xa_k_rot: ['otočná os', 'rotary axis'], xa_k_lin: ['lineárna os',
    'linear axis'],
  xa_info: ['max. rýchlosť %v%, zrýchlenie %a%, vôľa %b%',
    'max speed %v%, acceleration %a%, backlash %b%'],
  xa_geo: ['Geometria otočnej osi', 'Geometry of the rotary axis'],
  xa_geo_h: ['Poloha osi v Y a výška nad stolom sa dajú zmerať dotykom '
    + '(nižšie). Rezerva je vzdialenosť horáka nad najvyšším bodom '
    + 'profilu pri otáčaní.', 'The Y position of the axis and its height '
    + 'above the table can be measured by touch (below). The reserve is '
    + 'the distance of the torch above the highest point of the profile '
    + 'while it turns.'],
  xa_g_y: ['Os A v Y (mm)', 'Axis A at Y (mm)'],
  xa_g_h: ['Výška osi nad stolom (mm)', 'Height of the axis above the table (mm)'],
  xa_g_tz: ['Z povrchu stola (mm)', 'Z of the table surface (mm)'],
  xa_g_cl: ['Rezerva nad profilom (mm)', 'Reserve above the profile (mm)'],
  xa_g_r: ['Najväčší polomer profilu (mm)', 'Largest profile radius (mm)'],
  xa_g_cl2: ['Neprepáliteľná dĺžka skľučovadla (mm)',
    'Non-cuttable chuck length (mm)'],
  xa_g_cd: ['Najväčší priemer skľučovadla (mm)', 'Largest chuck diameter (mm)'],
  xa_geo_save: ['Uložiť geometriu', 'Save the geometry'],
  xa_geo_saved: ['Geometria uložená.', 'Geometry saved.'],
  xa_prof_h: ['Výška profilu (mm)', 'Profile height (mm)'],
  xa_measure: ['Zmerať os dotykom', 'Measure the axis by touch'],
  xa_measure_h: ['Postav horák nad profil v osi otáčania, zadaj výšku '
    + 'profilu a stlač: horák sa dotkne hornej steny a z toho sa vypočíta '
    + 'poloha osi v Y a výška nad stolom.', 'Put the torch above the '
    + 'profile on the axis of rotation, enter the height of the profile '
    + 'and press: the torch touches the top wall, and the position of the '
    + 'axis in Y and its height above the table follow from it.'],
  xa_bench: ['Skúška osi A na stole', 'Axis A test on the table'],
  xa_bench_h: ['Otáča len os A (a A2), pomaly (najviac 10 °/s), o zvolený '
    + 'uhol, najviac 360° naraz. Nehýbe X, Y, Z a nepotrebuje ich '
    + 'referovať. Bez referovaného Z sa výška horáka nekontroluje: skúšaj bez '
    + 'tyče alebo s odobratým horákom. E-STOP a STOP ju zastavia, treba '
    + 'prihlásenie.',
  'Turns only axis A (and A2), slowly (10 deg/s at most), by the chosen '
    + 'angle, 360 degrees at most at once. It does not move X, Y, Z and '
    + 'needs no homing of them. Without Z homed the torch height is not '
    + 'checked: test without a bar or with the torch taken off. E-STOP and '
    + 'STOP stop it, a login is needed.'],
  xa_cal: ['Kalibrácia prevodu', 'Calibrating the gearbox'],
  xa_cal_h: ['Otoč os o zadaný uhol, zmeraj, o koľko sa skutočne otočila '
    + 'a zadaj to: dostaneš opravený prevod.', 'Turn the axis by an angle, '
    + 'measure how much it really turned and enter it: you get the '
    + 'corrected gear.'],
  xa_cal_ask: ['Zadaný uhol (°)', 'Commanded angle (°)'],
  xa_cal_turn: ['Otočiť', 'Turn'],
  xa_cal_real: ['Skutočne otočené (°)', 'Really turned (°)'],
  xa_cal_now: ['Teraz: %rd% mm/° na otáčku motora (prevod %gear% : 1)',
    'Now: %rd% per motor turn (gear %gear% : 1)'],
  xa_cal_new: ['Nové: %rd% (prevod %gear% : 1)', 'New: %rd% (gear %gear% : 1)'],
  xa_cal_save: ['Uložiť do configu', 'Save to the config'],
  xa_cal_q: ['Zapíšem rotation_distance %rd% do configu (záloha sa urobí).',
    'I will write rotation_distance %rd% to the config (a backup is made).'],
  xa_cal_nolines: ['V configu nie je riadok rotation_distance tejto osi.',
    'The config has no rotation_distance line for this axis.'],
  xa_cal_done: ['Prevod zapísaný. Záloha:', 'Gear written. Backup:'],
  xa_cal_restart: ['Reštartovať jadro, aby sa hodnota použila?',
    'Restart the core so that the value is used?'],
};
