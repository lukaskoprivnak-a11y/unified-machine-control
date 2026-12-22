// Unimo Studio: texts of the resume after an interruption (SK / EN)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

export const RESUME = {
  rs_bar: ['Program bol prerušený', 'The program was interrupted'],
  rs_bar_btn: ['Pokračovať…', 'Resume…'],
  rs_title: ['Pokračovanie po prerušení', 'Resume after interruption'],
  rs_file: ['Program', 'Program'],
  rs_at_line: ['prerušený na riadku {n} z {m}', 'interrupted at line {n} of {m}'],
  rs_pos: ['Poloha pri prerušení', 'Position at the interruption'],
  rs_why: ['Dôvod', 'Reason'],
  rs_r_paused: ['Pauza', 'Paused'],
  rs_r_held: ['Pauza (feed hold)', 'Paused (feed hold)'],
  rs_r_stopped: ['STOP', 'STOP'],
  rs_r_estop: ['E-STOP', 'E-STOP'],
  rs_r_error: ['Chyba', 'Error'],
  rs_r_interrupted: ['Výpadok alebo reštart jadra', 'Power loss or core restart'],
  rs_r_running: ['Neznámy (program bežal)', 'Unknown (the program was running)'],
  rs_r_no_arc: ['Horák sa nezapálil (Arc OK)', 'The torch did not ignite (Arc OK)'],
  rs_r_arc_lost: ['Strata oblúka počas rezu', 'Arc lost during the cut'],
  rs_mode: ['Odkiaľ pokračovať', 'Where to continue'],
  rs_m_point: ['Od miesta prerušenia', 'From the interruption point'],
  rs_m_back: ['Späť po dráhe', 'Back along the path'],
  rs_m_line: ['Od riadku / dielu', 'From a line / part'],
  rs_back_mm: ['Späť o', 'Back by'],
  rs_line: ['Riadok', 'Line'],
  rs_part: ['Diel', 'Part'],
  rs_part_none: ['– vyber diel –', '– pick a part –'],
  rs_h_point: ['Pokračuje presne z miesta, kde stroj stál. Horák sa znova '
    + 'zapáli (prepálenie) v tomto bode.', 'Continues exactly where the '
    + 'machine stopped. The torch is lit again (pierce) at that point.'],
  rs_h_back: ['Vráti sa po už vyrezanej dráhe a zapáli horák tam, aby sa '
    + 'rez spojil bez diery. Nepresiahne začiatok rezu.', 'Goes back along '
    + 'the path already cut and lights the torch there so the cut joins '
    + 'without a gap. It never goes past the start of the cut.'],
  rs_h_line: ['Začne od vybraného riadku (najlepšie začiatok dielu). '
    + 'Horák sa pred rezom zapáli.', 'Starts at the chosen line (best the '
    + 'start of a part). The torch is lit before the cut.'],
  rs_prepare: ['Pripraviť pokračovanie', 'Prepare the continuation'],
  rs_start: ['Spustiť pokračovanie', 'Start the continuation'],
  rs_discard: ['Zahodiť záznam', 'Discard the record'],
  rs_discard_q: ['Zahodiť bod prerušenia? Pokračovanie už nebude možné.',
    'Discard the resume point? Resuming will no longer be possible.'],
  rs_prepared: ['Pripravené', 'Prepared'],
  rs_start_at: ['Štart v bode', 'Start at'],
  rs_lines: ['Riadkov programu', 'Program lines'],
  rs_relight: ['Horák sa zapáli znova', 'The torch is lit again'],
  rs_light_cut: ['Horák sa zapáli na začiatku rezu',
    'The torch is lit at the start of the cut'],
  rs_no_relight: ['Bez zapálenia horáka', 'No torch ignition'],
  rs_file_out: ['Súbor', 'File'],
  rs_mark_stop: ['prerušené', 'interrupted'],
  rs_mark_start: ['štart', 'start'],
  rs_w_off_path: ['Poloha pri prerušení sa líši od dráhy o viac ako 3 mm; '
    + 'štart je najbližší bod dráhy.', 'The position differs from the path '
    + 'by more than 3 mm; the start is the nearest point of the path.'],
  rs_w_no_position: ['Poloha prerušenia nie je známa, začne sa od začiatku '
    + 'riadku.', 'The position is not known, it starts at the beginning of '
    + 'the line.'],
  rs_w_no_safe_z: ['Program nemá bezpečnú výšku Z; zdvih rieši vypnutie '
    + 'horáka (M5).', 'The program has no safe Z; the lift is done by the '
    + 'torch off (M5).'],
  rs_untrusted: ['Poloha stroja nie je overená (E-STOP alebo reštart). '
    + 'Najprv stroj referuj (Referovať), alebo nastav polohu ručne a '
    + 'potvrď ju.', 'The machine position is not verified (E-STOP or '
    + 'restart). Home the machine first, or set the position by hand and '
    + 'confirm it.'],
  rs_trust: ['Poloha je správna', 'Position is correct'],
  rs_trust_q: ['Potvrdzuješ, že poloha stroja zodpovedá skutočnosti '
    + '(nastavil si ju ručne)? Pri chybe sa horák môže zraziť s plechom.',
    'Do you confirm the machine position matches reality (you set it by '
    + 'hand)? If wrong, the torch can hit the sheet.'],
  rs_not_homed: ['Stroj nie je referovaný.', 'The machine is not homed.'],
  rs_busy: ['Beží úloha.', 'A job is running.'],
  rs_gone: ['Prerušený program už neexistuje.', 'The interrupted program '
    + 'no longer exists.'],
  rs_material: ['Materiál', 'Material'],
  rs_material_set: ['Materiál „{m}“ bol nastavený.', 'Material "{m}" was '
    + 'applied.'],
  rs_material_missing: ['Materiál „{m}“ nie je v tabuľke, skontroluj '
    + 'nastavenie.', 'Material "{m}" is not in the table, check the '
    + 'settings.'],
  rs_confirm_start: ['Spustiť pokračovanie? Stroj sa pohne: zdvihne, presunie '
    + 'sa nad bod štartu a horák sa zapáli.', 'Start the continuation? The '
    + 'machine will move: lift, travel above the start point and light the '
    + 'torch.'],
  rs_err: ['Pokračovanie sa nepodarilo pripraviť', 'The continuation could '
    + 'not be prepared'],
};
