// Unimo Studio: texts of burning profiles (SK / EN)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

export const BURN = {
  burn_h: ['Pálenie profilu', 'Burning the profile'],
  burn_sim: ['Simulovaný stroj: pálenie je dostupné bez povolenia.',
    'Simulated machine: burning is available without a permission.'],
  burn_real_dry: ['Skutočný stroj: Správca povolil len suchý beh (horák '
    + 'je vypnutý).', 'Real machine: the administrator allowed a dry run '
    + 'only (the torch is off).'],
  burn_real_on: ['Skutočný stroj: Správca povolil pálenie.',
    'Real machine: the administrator allowed burning.'],
  burn_real_off: ['Skutočný stroj: pálenie aj suchý beh sú zablokované, '
    + 'kým ich Správca nepovolí (Nastavenie → Prístup).',
  'Real machine: burning and the dry run are blocked until the '
    + 'administrator allows them (Settings → Access).'],
  burn_checks: ['Pred ŠTARTOM', 'Before START'],
  burn_checks_ok: ['všetko v poriadku', 'all in order'],
  chk_material: ['Materiál je zvolený', 'The material is chosen'],
  chk_homed: ['X, Y, Z sú zreferované', 'X, Y, Z are homed'],
  chk_a_zero: ['Nula osi A je nastavená', 'The zero of axis A is set'],
  chk_height: ['Výška tyče zmeraná dotykom', 'The height of the bar is '
    + 'measured by touch'],
  chk_leveled: ['Jokel je vyrovnaný (dotyk na dvoch miestach)', 'The joker '
    + 'is levelled (touch at two places)'],
  burn_measure: ['Zmerať výšku dotykom', 'Measure the height by touch'],
  burn_measure_h: ['Horák zíde na tyč a zmeria výšku osi (v simulácii sám '
    + 'vytvorí virtuálnu tyč).', 'The torch touches the bar and measures '
    + 'the height of the axis (in the simulation it makes a virtual bar).'],
  chk_range: ['Program je mimo rozsahu stroja: {axis} {from}…{to} mm, stroj '
    + 'má {lo}…{hi} mm.', 'The program is outside the travel of the '
    + 'machine: {axis} {from}..{to} mm, the machine has {lo}..{hi} mm.'],
  burn_stage: ['Etapa {n} z {m}', 'Stage {n} of {m}'],
  burn_dry: ['Suchý beh', 'Dry run'],
  burn_dry_first: ['Nový program: najprv Suchý beh.', 'New program: dry run '
    + 'first.'],
  burn_start: ['ŠTART etapy {n}', 'START stage {n}'],
  burn_running: ['Beží etapa {n}, rez {c} z {m}, zostáva {r}',
    'Stage {n} running, cut {c} of {m}, {r} left'],
  burn_push: ['Horák je zhasnutý a zdvihnutý. Posuň tyč ručne dovnútra o '
    + '{d} mm a potvrď.', 'The torch is off and up. Push the bar in by hand '
    + 'by {d} mm and confirm.'],
  burn_pushed: ['Posunuté, pokračovať', 'Pushed, continue'],
  burn_touch_h: ['Teraz dotykom nájdem nový koniec tyče a výšku.',
    'Now I find the new end of the bar and the height by touch.'],
  burn_touch: ['Dotyk', 'Touch'],
  burn_level_h: ['Skontroluj výsledok dotyku (jokel je vyrovnaný na dvoch '
    + 'miestach) a pokračuj.', 'Check the result of the touch (a joker is '
    + 'levelled at two places) and go on.'],
  burn_accept: ['Skontrolované, pokračovať', 'Checked, continue'],
  burn_interrupted: ['Prerušené. Pokračuje sa od začiatku prerušeného '
    + 'rezu.', 'Interrupted. It goes on from the start of the cut that '
    + 'was interrupted.'],
  burn_resume: ['Pokračovať od začiatku rezu', 'Continue from the start '
    + 'of the cut'],
  burn_done: ['Hotovo: všetky kusy tyče sú vypálené.', 'Done: all pieces '
    + 'of the bar are burned.'],
  burn_err: ['Chyba: {err}', 'Error: {err}'],
  burn_live: ['Horák X {x} Y {y} Z {z} · tyč A {a}°', 'Torch X {x} Y {y} '
    + 'Z {z} · bar A {a}°'],
  no_torch_row: ['V tabuľke horáka chýba riadok: diel {name}, materiál '
    + '{material}, stena {wall} mm.', 'The torch table has no row for part '
    + '{name}, material {material}, wall {wall} mm.'],
  ps_torch: ['Otvoriť tabuľku horáka', 'Open the torch table'],
  rect_hole_az: ['Rez {label}: otvor v jokli leží mimo rovnej steny '
    + '(azimut nie je kolmý na stenu). Taký otvor sa nepáli.',
  'Cut {label}: a hole of the joker is not in a flat wall (the azimuth is '
    + 'not normal to a wall). Such a hole is not burned.'],
  rect_hole_corner: ['Rez {label}: otvor v jokli je väčší ako rovná časť '
    + 'steny (zaoblenie rohov). Taký otvor sa nepáli.',
  'Cut {label}: a hole of the joker is larger than the flat part of the '
    + 'wall (rounded corners). Such a hole is not burned.'],
  ps_ready: ['Pripravené', 'Ready'],
  ps_stage: ['Etapa {n}/{m}', 'Stage {n}/{m}'],
  ps_cut: ['Rez {c}/{m}', 'Cut {c}/{m}'],
  ps_wall: ['stena {w} mm', 'wall {w} mm'],
  ps_measure: ['Zmeraj výšku tyče', 'Measure the bar height'],
  ps_home: ['Domov', 'Home'],
  ps_zero_a: ['Nastav nulu A', 'Set zero of A'],
  ps_material: ['Zvoľ materiál', 'Choose the material'],
  ps_conditions: ['Podmienky pred štartom', 'Conditions before start'],
  ps_push_to: ['Posuň tyč dovnútra o {d} mm', 'Push the bar in by {d} mm'],
  ps_pause: ['Pozastavené', 'Paused'],
  plive_all: ['Celý stôl', 'Whole table'],
  plive_follow: ['Sledovať horák', 'Follow the torch'],
  plive_aria: ['Živý 3D pohľad na stôl, tyč a horák', 'Live 3D view of the table, the bar and the torch'],
  plive_labels: ['Popisy', 'Labels'],
  plive_saveview: ['Uložiť pohľad', 'Save view'],
  plive_resetview: ['Pôvodný pohľad', 'Default view'],
  burn_none: ['Najprv priprav plán tyče (Príprava).', 'Prepare the bar plan '
    + 'first (Prepare).'],
};
