// Unimo Studio: texts of the cutting plan of bars (SK / EN)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

export const PLAN = {
  plan_tab_profiles: ['Profily', 'Profiles'],
  plan_tab_plan: ['Rezný plán', 'Cutting plan'],
  plan_h: ['Rezný plán tyčí', 'Cutting plan of bars'],
  plan_intro: ['Kusy uložených profilov sa rozložia na tyče: najdlhšie '
    + 'najprv, kusy so šikmým koncom otočené proti sebe v dvojiciach, ktoré '
    + 'zdieľajú jeden šikmý rez. Plán je pre CNC (plazma). Počíta sa vždy '
    + 'znova z uložených profilov, nič sa tu neukladá.',
  'The pieces of the saved profiles are laid out on bars: the longest '
    + 'first, pieces with a slanted end turned against each other in pairs '
    + 'that share one slanted cut. The plan is for the CNC (plasma). It is '
    + 'always computed again from the saved profiles, nothing is stored '
    + 'here.'],
  plan_none: ['Rezný plán sa nedá zostaviť bez uloženého profilu. Importuj '
    + 'rúru alebo jokel zo STEP na karte Profily.',
  'The cutting plan cannot be made without a saved profile. Import a tube '
    + 'from STEP on the Profiles tab.'],
  plan_profiles_h: ['Čo sa rozloží', 'What is laid out'],
  plan_options_h: ['Tyč a rezy', 'Bar and cuts'],
  plan_min_rest: ['Najmenší uložený zvyšok (mm)', 'Smallest stored remnant (mm)'],
  plan_use_rests: ['Použiť zvyšky z evidencie', 'Use remnants of the stock'],
  plan_p_too_long: ['{name}: kus potrebuje {need} mm tyče, na jednu tyč sa '
    + 'ale zmestí najviac {cap} mm (po odpočítaní zarovnania, prerezu a '
    + 'skľučovadla). Predĺž tyč alebo skráť kus.',
  '{name}: the piece needs {need} mm of bar, but at most {cap} mm fit on '
    + 'one bar (after squaring, kerf and chuck). Use a longer bar or '
    + 'shorten the piece.'],
  plan_p_bar_short: ['Tyč {bar} mm je príliš krátka: zarovnanie s prerezom '
    + '({lead} mm) a skľučovadlo ({chuck} mm) ju zaberú celú.',
  'The bar of {bar} mm is too short: squaring with the kerf ({lead} mm) and '
    + 'the chuck ({chuck} mm) take all of it.'],
  plan_bar: ['Tyč {n}', 'Bar {n}'],
  plan_new_bar: ['nová tyč {len} mm', 'new bar {len} mm'],
  plan_rest_bar: ['zvyšok {l}, {len} mm', 'remnant {l}, {len} mm'],
  plan_c_no: ['Rez', 'Cut'],
  plan_c_what: ['Čo', 'What'],
  plan_c_angle: ['Uhol', 'Angle'],
  plan_c_from: ['Od', 'From'],
  plan_c_width: ['Šírka rezu', 'Kerf'],
  plan_c_to: ['Do', 'To'],
  plan_c_len: ['Dĺžka kusa', 'Piece length'],
  plan_c_piece: ['Kus', 'Piece'],
  plan_c_turn: ['Otočenie', 'Turn'],
  plan_w_square: ['Zarovnanie', 'Squaring'],
  plan_w_slant: ['Šikmý rez', 'Slanted cut'],
  plan_w_straight: ['Rovný rez', 'Straight cut'],
  plan_how: ['Od a Do sú v mm od pôvodného voľného konca tyče (nula), po '
    + 'jednej priamke na strane 1: na tej strane, kde sú kusy A dlhšie. '
    + 'Rez 0 je zarovnanie začiatku tyče (zarovnanie {start} mm + šírka '
    + 'rezu {kerf} mm). Za každým kusom, aj za posledným, sa odreže šírka '
    + 'rezu. Šikmý rez je zdieľaný: ukončí kus A (otočenie 0°) a začne kus '
    + 'B (otočenie 180°); jeho šírka po tyči je šírka rezu ÷ cos(uhol). '
    + 'Posledných {chuck} mm drží skľučovadlo: nedajú sa odrezať a patria '
    + 'do zvyšku.',
  'From and To are in mm from the original free end of the bar (zero), '
    + 'along one straight line on side 1: the side where the pieces A are '
    + 'longer. Cut 0 squares the start of the bar (squaring {start} mm + '
    + 'kerf {kerf} mm). A kerf follows every piece, also the last one. A '
    + 'slanted cut is shared: it ends a piece A (turned 0°) and starts a '
    + 'piece B (turned 180°); its width along the bar is kerf ÷ cos(angle). '
    + 'The last {chuck} mm are held by the chuck: they cannot be cut and '
    + 'belong to the remainder.'],
  plan_rest_line: ['Zvyšok tyče: {rest} mm, z toho {chuck} mm pri '
    + 'skľučovadle (neodrezateľných).', 'Remainder of the bar: {rest} mm, '
    + '{chuck} mm of it at the chuck (cannot be cut).'],
  plan_save_rest: ['Uložiť zvyšok do evidencie ({len} mm)',
    'Store the remainder ({len} mm)'],
  plan_save_scrap: ['Zapísať zvyšok ako odpad ({len} mm, menej než {min} mm)',
    'Record the remainder as scrap ({len} mm, under {min} mm)'],
  plan_src_used: ['Zvyšok {l} je použitý', 'Remnant {l} is used up'],
  plan_saved: ['Zvyšok {l} uložený ({s}).', 'Remnant {l} stored ({s}).'],
  plan_pdf_make: ['Pripraviť PDF na tlač (A4)', 'Prepare a PDF to print (A4)'],
  plan_pdf_get: ['Stiahnuť PDF', 'Download the PDF'],
  plan_pdf_open: ['Otvoriť PDF', 'Open the PDF'],
  plan_pdf_fail: ['PDF sa nepodarilo vytvoriť: {err}',
    'The PDF could not be made: {err}'],
  plan_stock_h: ['Zvyšky tyčí (evidencia)', 'Bar remnants (stock)'],
  plan_stock_note: ['Evidencia je len na tomto stroji a v jeho zálohách. '
    + 'Zvyšok z plánu sa použije v ďalšom pláne skôr než nová tyč, s '
    + 'vlastnou dĺžkou; platí aj zarovnanie začiatku a skľučovadlo.',
  'The stock is only on this machine and in its backups. A remnant of a '
    + 'plan is used in the next plan before a new bar, with its own '
    + 'length; squaring and chuck apply too.'],
  plan_add_h: ['Pridať zvyšok ručne', 'Add a remnant by hand'],
  plan_f_profile: ['Profil', 'Profile'],
  plan_f_length: ['Dĺžka (mm)', 'Length (mm)'],
  plan_add: ['Pridať do evidencie', 'Add to the stock'],
  plan_fail: ['Evidencia tyčí: {err}', 'Bar stock: {err}'],
  plan_del_q: ['Vymazať zvyšok {l} z evidencie?',
    'Delete remnant {l} from the stock?'],
  plan_len: ['{len} mm', '{len} mm'],
};
