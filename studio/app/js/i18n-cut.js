// Unimo Studio: texts of the cut chart and the speed test (SK / EN)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

export const CUT = {
  matf_all: ['Všetko', 'All'],
  matf_s235: ['S235', 'S235'],
  matf_s355: ['S355', 'S355'],
  matf_ss: ['Nerez', 'Stainless'],
  matf_own: ['Vlastné', 'Own'],
  mat_chart: ['Doplniť orientačnú tabuľku', 'Add the orientation chart'],
  mat_chart_none: ['Orientačná tabuľka už je celá v knižnici.',
                   'The orientation chart is already in the library.'],
  mat_chart_added: ['Doplnené riadky', 'Rows added'],
  mf_air: ['Tlak vzduchu', 'Air pressure'],
  mat_verify: ['Overené na mojom stroji', 'Verified on my machine'],
  mat_unverify: ['Zrušiť overenie', 'Remove verification'],
  mat_verify_q: ['Označiť hodnoty ako overené na tvojom stroji (dnešný '
    + 'dátum):', 'Mark the values as verified on your machine (today):'],
  mat_unverify_q: ['Vrátiť riadok medzi orientačné hodnoty?',
                   'Move the row back to the orientation values?'],
  mat_verified: ['overené', 'verified'],
  mat_orient: ['orientačné', 'orientation'],
  mat_orient_h: ['Orientačné hodnoty z verejných tabuliek iných zdrojov '
    + 's podobným prúdom a vzduchom – nie z tabuľky tvojho zdroja. Pred '
    + 'výrobou ich doladíš testom rýchlosti a označíš ako overené.',
  'Orientation values from public charts of other sources with a similar '
    + 'current and air – not from the chart of your source. Tune them with '
    + 'the speed test and mark them verified before production.'],
  mat_edge: ['Štart z okraja: prepálenie sa pri tejto hrúbke neodporúča. '
    + 'Program musí začínať na hrane plechu; Unimo pred spustením '
    + 'takého programu upozorní.', 'Edge start: piercing is not '
    + 'recommended at this thickness. The program must start at the sheet '
    + 'edge; Unimo warns before such a program starts.'],
  mat_edge_short: ['štart z okraja', 'edge start'],
  mat_limit: ['Hranica zdroja: hrúbka na hornej hranici možností zdroja '
    + '(oddeľovací rez, pomalý, horšia kvalita).', 'Source limit: the '
    + 'thickness is at the upper limit of the source (severance cut, slow, '
    + 'lower quality).'],
  mat_sources: ['Zdroje hodnôt', 'Sources of the values'],
  mat_ref: ['Pre porovnanie {src}', 'For comparison {src}'],
  mat_estimate: ['Rýchlosť a napätie sú odhad mimo tabuliek (bez zdroja) – '
    + 'iba východisko pre test.', 'Speed and voltage are an estimate '
    + 'beyond the charts (no source) – only a start for the test.'],
  src_user: ['upravené', 'edited'],
  src_edge: ['okraj', 'edge'],
  src_estimate: ['odhad', 'estimate'],
  src_interp: ['interpol.', 'interp.'],
  mt_open: ['Test rýchlosti', 'Speed test'],
  mt_title: ['Testovací program rýchlosti', 'Speed test program'],
  mt_help: ['Rad krátkych rovných rezov na jednom plechu, každý s inou '
    + 'rýchlosťou okolo hodnoty materiálu. Program sa uloží medzi súbory; '
    + 'spúšťa sa ako každý iný program.', 'A row of short straight cuts on '
    + 'one sheet, each with another speed around the value of the '
    + 'material. The program is saved with the files and started like any '
    + 'other program.'],
  mt_range: ['Rozsah', 'Range'],
  mt_step: ['Krok', 'Step'],
  mt_z: ['Výška horáka', 'Torch height'],
  mt_z_none: ['Robí stroj', 'Set by the machine'],
  mt_z_probe: ['Dotyk v programe', 'Touch-off in the program'],
  mt_length: ['Dĺžka rezu', 'Cut length'],
  mt_switch: ['Zdvih plávajúcej hlavy', 'Floating head travel'],
  mt_edge: ['Štart z okraja: polož plech tak, aby jeho hrana bola na X0 '
    + '(rezy začínajú na hrane, bez prepálenia).', 'Edge start: place the '
    + 'sheet with its edge on X0 (the cuts start at the edge, no '
    + 'piercing).'],
  mt_cut: ['Rez', 'Cut'],
  mt_longer: ['dlhší', 'longer'],
  mt_sheet: ['Potrebný plech od nuly (X × Y)',
             'Sheet needed from zero (X × Y)'],
  mt_make: ['Vytvoriť program', 'Create the program'],
  mt_made: ['Program uložený', 'Program saved'],
  mt_eval_h: ['Ako vyhodnotiť rezy', 'How to judge the cuts'],
  mt_eval1: ['Nechaj plech vychladnúť a otoč ho. Rez 1 je najpomalší '
    + '(dlhší), ďalšie sú rýchlejšie v poradí tabuľky.', 'Let the sheet '
    + 'cool and turn it over. Cut 1 is the slowest (longer), the next ones '
    + 'are faster in the order of the table.'],
  mt_eval2: ['Príliš pomaly: veľa bublinatej trosky na spodnej hrane, ktorá '
    + 'ľahko odpadne, širší rez, zaoblená horná hrana.', 'Too slow: a lot of '
    + 'bubbly dross on the bottom edge that comes off easily, wider kerf, '
    + 'rounded top edge.'],
  mt_eval3: ['Príliš rýchlo: tenká tvrdá „guľôčková“ troska prirastená na '
    + 'spodnej hrane, ryhy (lag lines) silno zahnuté dozadu, rez sa môže '
    + 'neprepáliť.', 'Too fast: a thin hard rolled bead of dross welded to '
    + 'the bottom edge, lag lines strongly curved backwards, the cut may '
    + 'not go through.'],
  mt_eval4: ['Správne: takmer bez trosky, ryhy takmer zvislé (mierne '
    + 'oneskorené), malý a rovnomerný úkos, rez rovnako široký po celej '
    + 'dĺžke.', 'Right: almost no dross, lag lines almost vertical '
    + '(slightly trailing), small and even bevel, the same kerf along the '
    + 'whole cut.'],
  mt_eval5: ['Vyber najrýchlejší rez, ktorý ešte nemá tvrdú trosku; nameraj '
    + 'šírku rezu posuvným meradlom a zapíš rýchlosť aj šírku do '
    + 'materiálu.', 'Pick the fastest cut without hard dross; measure the '
    + 'kerf with a caliper and enter the speed and the kerf in the '
    + 'material.'],
  mt_eval6: ['Ak sú zlé všetky rezy, skontroluj najprv spotrebné diely, '
    + 'tlak a suchosť vzduchu a výšku rezu; potom zopakuj test s krokom '
    + '5 %. Až potom označ materiál ako overený.', 'If all cuts are bad, '
    + 'first check the consumables, air pressure and dryness and the cut '
    + 'height; then repeat the test with 5 % steps. Only then mark the '
    + 'material verified.'],
  v_test_feeds: ['Materiál nemá rýchlosť rezu.', 'The material has no '
    + 'cutting speed.'],
  v_test_many: ['Najviac 15 rezov.', 'At most 15 cuts.'],
  v_test_length: ['Rez musí mať aspoň 20 mm.', 'A cut needs at least '
    + '20 mm.'],
  v_test_heights: ['Pre dotyk v programe treba výšku rezu a prepálenia.',
                   'The touch-off needs the cut and pierce height.'],
  edge_warn: ['Tento program začína z okraja plechu (bez prepálenia). '
    + 'Skontroluj, že plech leží hranou na nule X a horák nad hranou. '
    + 'Spustiť?', 'This program starts at the sheet edge (no piercing). '
    + 'Check that the sheet edge is at X zero and the torch above the '
    + 'edge. Start?'],
  edge_warn_mat: ['Aktívny materiál má štart z okraja: prepálenie sa pri '
    + 'tejto hrúbke neodporúča. Začína program na hrane plechu? Spustiť?',
  'The active material needs an edge start: piercing is not recommended '
    + 'at this thickness. Does the program start at the sheet edge? '
    + 'Start?'],
};
