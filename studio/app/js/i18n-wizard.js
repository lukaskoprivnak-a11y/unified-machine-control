// Unimo Studio: texts of the setup wizard (SK / EN)
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Merged into the table of i18n.js; kept apart only for its size.

export const WIZARD = {
  wz_open: ['Sprievodca nastavením', 'Setup wizard'],
  wz_open_h: ['Nájde dosku, opýta sa na stroj a upraví config.yaml '
    + '(iba Správca, so zálohou a potvrdením).', 'Finds the board, asks '
    + 'about the machine and changes config.yaml (administrator only, with '
    + 'a backup and a confirmation).'],
  wz_title: ['Sprievodca nastavením', 'Setup wizard'],
  wz_need_admin: ['Sprievodca je iba pre Správcu.',
                  'The wizard is for the administrator only.'],
  wz_loading: ['Načítavam config.yaml z dosky…',
               'Reading config.yaml from the board…'],
  wz_load_err: ['config.yaml sa nepodarilo načítať',
                'Could not read config.yaml'],
  wz_reload: ['Načítať znova', 'Read again'],
  wz_core_later: ['Sprievodca zatiaľ pracuje s doskami FluidNC. Pre Unimo '
    + 'jadro (printer.cfg) sú otázky rovnaké – náhľad je v kroku Kontrola, '
    + 'zápis príde neskôr.', 'The wizard works with FluidNC boards for now. '
    + 'For the Unimo core (printer.cfg) the questions are the same – a '
    + 'preview is in the Review step, writing comes later.'],
  wz_back: ['Späť', 'Back'],
  wz_next: ['Ďalej', 'Next'],
  wz_s_board: ['Doska', 'Board'],
  wz_s_type: ['Typ stroja', 'Machine type'],
  wz_s_machine: ['Stroj', 'Machine'],
  wz_s_review: ['Kontrola', 'Review'],
  wz_s_write: ['Zápis', 'Write'],
  wz_s_check: ['Overenie', 'Check'],
  // Step 1
  wz_board_h: ['Hľadanie iba číta: v sieti otvorí port 80 a opýta sa '
    + 'FluidNC na verziu, názov a konfig; USB porty iba vypíše (otvorenie '
    + 'portu by dosku reštartovalo).', 'Searching only reads: in the network '
    + 'it opens port 80 and asks FluidNC for its version, name and config; '
    + 'USB ports are only listed (opening one would restart the board).'],
  wz_connected: ['Pripojená doska', 'Connected board'],
  wz_current: ['pripojená', 'connected'],
  wz_cfg: ['konfig', 'config'],
  wz_axes_n: ['{n} osi', '{n} axes'],
  wz_scan: ['Hľadať dosky (sieť a USB)', 'Search boards (network and USB)'],
  wz_scanning: ['Hľadám…', 'Searching…'],
  wz_manual: ['Zadať IP ručne', 'Enter IP manually'],
  wz_not_fnc: ['Na tejto adrese neodpovedá doska FluidNC.',
               'No FluidNC board answers at this address.'],
  wz_net: ['Sieť', 'Network'],
  wz_none: ['Nič sa nenašlo.', 'Nothing found.'],
  wz_connect: ['Pripojiť túto dosku', 'Connect this board'],
  wz_connect_q: ['Most sa odpojí od súčasnej dosky a pripojí sa na {h}. '
    + 'Na doske sa nič nezmení. Pokračovať?', 'The bridge leaves the '
    + 'current board and connects to {h}. Nothing changes on the board. '
    + 'Continue?'],
  wz_connecting: ['Most sa pripája na novú dosku…',
                  'The bridge connects to the new board…'],
  wz_usb_h: ['Pripojenie mosta cez USB nastaví inštalátor '
    + '(--fluidnc-serial). Sieť je odporúčaná: program beží z pamäte dosky.',
  'The installer sets a USB connection of the bridge (--fluidnc-serial). '
    + 'The network is recommended: the program runs from the board memory.'],
  wz_usb_dev: ['USB sériové zariadenie', 'USB serial device'],
  wz_usb_esp: ['možno ESP32 / FluidNC', 'maybe ESP32 / FluidNC'],
  // Step 2
  wz_type_h: ['Typ určí ďalšie otázky a panely Studia. Pri FluidNC sa '
    + 'uloží do nastavenia mosta na Raspberry Pi.', 'The type selects the '
    + 'next questions and the panels of Studio. With FluidNC it is stored '
    + 'in the bridge settings on the Raspberry Pi.'],
  wz_type_plasma: ['horák (relé), plávajúca hlava',
                   'torch (relay), floating head'],
  wz_type_mill: ['vreteno, dotyková sonda', 'spindle, touch probe'],
  wz_type_laser: ['výstup lasera (PWM)', 'laser output (PWM)'],
  wz_type_no: ['nie pre FluidNC – iba Unimo jadro',
               'not for FluidNC – Unimo core only'],
  // Step 3
  wz_machine_h: ['Hodnoty sú predvyplnené z config.yaml na doske. Zmení sa '
    + 'iba to, na čo sa tu pýtame; ostatné riadky zostanú.', 'The values are '
    + 'filled in from config.yaml on the board. Only what is asked here '
    + 'changes; the other lines stay.'],
  wz_name: ['Názov stroja', 'Machine name'],
  wz_board: ['Doska', 'Board'],
  wz_board_assumed: ['Priradenie konektorov je predpoklad – over ho podľa '
    + 'potlače dosky.', 'The connector table is an assumption – check it '
    + 'against the print on the board.'],
  wz_must_home: ['Po zapnutí najprv referencovať', 'Home first after '
    + 'power-on'],
  wz_must_home_h: ['must_home: bez referencie stroj nepôjde (odporúčané).',
                   'must_home: no motion before homing (recommended).'],
  wz_axis: ['Os', 'Axis'],
  wz_ax_off: ['Os nie je použitá.', 'The axis is not used.'],
  wz_f_travel: ['Pojazd', 'Travel'],
  wz_f_max_rate: ['Max. rýchlosť', 'Max. speed'],
  wz_f_accel: ['Zrýchlenie', 'Acceleration'],
  wz_f_module: ['Modul hrebeňa', 'Rack module'],
  wz_f_teeth: ['Zuby pastorka', 'Pinion teeth'],
  wz_f_lead: ['Stúpanie skrutky', 'Screw lead'],
  wz_f_pitch: ['Rozteč remeňa', 'Belt pitch'],
  wz_f_belt_teeth: ['Zuby remenice', 'Pulley teeth'],
  wz_f_ratio: ['Prevod', 'Ratio'],
  wz_f_steps_rev: ['Kroky motora na otáčku', 'Motor steps per turn'],
  wz_f_steps_per_mm: ['Kroky na mm', 'Steps per mm'],
  wz_motors: ['Počet motorov', 'Motors'],
  wz_square_h: ['Dva motory: každý zastaví na vlastnom snímači – portál sa '
    + 'pri referencovaní vyrovná.', 'Two motors: each stops at its own '
    + 'sensor – the gantry is squared when homing.'],
  wz_drive: ['Pohon', 'Drive'],
  wz_rack: ['Hrebeň', 'Rack'],
  wz_screw: ['Skrutka', 'Screw'],
  wz_belt: ['Remeň', 'Belt'],
  wz_steps_direct: ['Kroky/mm', 'Steps/mm'],
  wz_micro: ['Mikrokrok drivera', 'Driver microstep'],
  wz_micro_h: ['Musí sedieť s prepínačmi na driveri (TB6600: DIP).',
               'Must match the switches of the driver (TB6600: DIP).'],
  wz_spm: ['krokov/mm', 'steps/mm'],
  wz_per_rev: ['mm na otáčku motora', 'mm per motor turn'],
  wz_rate: ['{r} krokov/s pri max. rýchlosti',
            '{r} steps/s at max. speed'],
  wz_guessed: ['Pohon je odhad z kroky/mm v config.yaml – skontroluj ho.',
               'The drive is a guess from steps/mm in config.yaml – check '
               + 'it.'],
  wz_homing: ['Referencovanie', 'Homing'],
  wz_h_min: ['na min.', 'to min.'],
  wz_h_max: ['na max.', 'to max.'],
  wz_h_none: ['bez', 'none'],
  wz_soft: ['Softvérové limity', 'Soft limits'],
  wz_soft_h: ['Stroj nepustí pohyb mimo pojazdu (po referencii).',
              'No motion outside the travel (after homing).'],
  wz_hard: ['Hardvérové limity', 'Hard limits'],
  wz_hard_h: ['Zapnú sa až pre namontované snímače.',
              'Enabled only for mounted sensors.'],
  wz_motor: ['Motor', 'Motor'],
  wz_conn: ['Konektor', 'Connector'],
  wz_dir: ['Otočiť smer', 'Reverse direction'],
  wz_dir_h: ['Ak sa os pohne opačne (test v kroku Overenie).',
             'If the axis moves the wrong way (test in the Check step).'],
  wz_sensor: ['Snímač', 'Sensor'],
  wz_s_kind: ['Typ snímača', 'Sensor type'],
  wz_s_contact: ['Kontakt', 'Contact'],
  wz_mech: ['spínač', 'switch'],
  wz_mounted: ['Snímač je namontovaný', 'Sensor is mounted'],
  wz_mounted_h: ['Nenamontovaný: vstup zostane vypnutý (TODO v config.yaml).',
                 'Not mounted: the input stays off (TODO in config.yaml).'],
  wz_none_pin: ['– žiadny –', '– none –'],
  wz_used: ['Použitá', 'Used'],
  wz_input: ['Vstup', 'Input'],
  wz_probe: ['Dotyková sonda', 'Touch probe'],
  wz_probe_plasma: ['Plávajúca hlava', 'Floating head'],
  wz_output: ['Výstup', 'Output'],
  wz_out_plasma: ['Relé horáka', 'Torch relay'],
  wz_out_mill: ['Vreteno (relé)', 'Spindle (relay)'],
  wz_out_laser: ['Laser (PWM)', 'Laser (PWM)'],
  wz_out_h_plasma: ['M3 zapne, M5 vypne. E-STOP musí štart horáka odpojiť '
    + 'hardvérovo.', 'M3 on, M5 off. The E-STOP must cut the torch start in '
    + 'hardware.'],
  wz_out_h_mill: ['M3/M5. Rýchlosť (PWM, VFD) nastav v textovom editore.',
                  'M3/M5. Speed (PWM, VFD) in the text editor.'],
  wz_out_h_laser: ['Výkon cez PWM 5 kHz, sekcia Laser.',
                   'Power over 5 kHz PWM, Laser section.'],
  // Validation
  v_pin_twice: ['{0} je použitý dvakrát ({1} a {2}).',
                '{0} is used twice ({1} and {2}).'],
  v_steps: ['Os {0}: kroky na mm nie sú platné.',
            'Axis {0}: steps per mm are not valid.'],
  v_travel: ['Os {0}: pojazd musí byť väčší ako 0.',
             'Axis {0}: travel must be above 0.'],
  v_rate: ['Os {0}: {1} krokov/s pri max. rýchlosti – over, či to driver '
    + 'zvládne.', 'Axis {0}: {1} steps/s at max. speed – check the driver.'],
  v_soft: ['Os {0}: softvérové limity sú vypnuté.',
           'Axis {0}: soft limits are off.'],
  v_connector: ['Motor {0}: vyber konektor.', 'Motor {0}: pick a connector.'],
  v_sensor: ['Motor {0}: nie je zvolený vstup snímača.',
             'Motor {0}: no sensor input selected.'],
  v_square: ['Os {0}: pre vyrovnanie portálu treba snímač pri každom motore.',
             'Axis {0}: squaring the gantry needs a sensor at each motor.'],
  v_unmounted: ['Os {0}: snímače nie sú namontované – referencovanie a '
    + 'hardvérové limity nebudú fungovať.', 'Axis {0}: sensors not mounted '
    + '– homing and hard limits will not work.'],
  // Step 4
  wz_review_h: ['Skontroluj zmeny. Do dosky sa ešte nič nezapísalo.',
                'Check the changes. Nothing is written to the board yet.'],
  wz_no_probs: ['Bez chýb a upozornení.', 'No errors or warnings.'],
  wz_type_change: ['Typ stroja sa zmení z {a} na {b} (most sa reštartuje).',
                   'The machine type changes from {a} to {b} (the bridge '
                   + 'restarts).'],
  wz_tab_yaml: ['config.yaml – rozdiel', 'config.yaml – diff'],
  wz_tab_cfg: ['printer.cfg – náhľad', 'printer.cfg – preview'],
  wz_cfg_h: ['Rovnaké odpovede pre Unimo jadro na doske Manta M8P v2 '
    + '(motory na M1, M2… v poradí). Iba náhľad.', 'The same answers for '
    + 'the Unimo core on a Manta M8P v2 (motors on M1, M2… in order). '
    + 'Preview only.'],
  wz_changes: ['Zmenených riadkov: {n}', 'Changed lines: {n}'],
  wz_backup_auto: ['pred zápisom sa automaticky uloží záloha',
                   'a backup is made automatically before writing'],
  wz_full: ['Celý súbor', 'Whole file'],
  wz_only_diff: ['Iba zmeny', 'Changes only'],
  wz_no_changes: ['Žiadne zmeny oproti doske.',
                  'No changes against the board.'],
  // Step 5
  wz_write_h: ['Zápis aj reštart dosky sú samostatné kroky a každý treba '
    + 'potvrdiť. Zápis je možný iba v pokoji (žiadny program).', 'Writing '
    + 'and restarting the board are separate steps, each needs a '
    + 'confirmation. Writing only while idle (no program).'],
  wz_fix_first: ['Najprv oprav chyby v kroku Kontrola.',
                 'Fix the errors in the Review step first.'],
  wz_target: ['Cieľ', 'Target'],
  wz_ack: ['Rozumiem, že config.yaml na doske sa prepíše. Pred zápisom sa '
    + 'uloží záloha.', 'I understand that config.yaml on the board is '
    + 'replaced. A backup is made first.'],
  wz_write: ['Zapísať do dosky', 'Write to the board'],
  wz_writing: ['Zapisujem…', 'Writing…'],
  wz_write_q: ['Zapísať nový config.yaml do dosky? Doska ho použije až po '
    + 'reštarte.', 'Write the new config.yaml to the board? The board uses '
    + 'it after a restart.'],
  wz_write_err: ['Zápis zlyhal', 'Write failed'],
  wz_written: ['config.yaml je zapísaný.', 'config.yaml is written.'],
  wz_backup: ['Záloha', 'Backup'],
  wz_restart_h: ['Doska načíta nový konfig až po reštarte. Stroj sa pri '
    + 'reštarte nepohne; po štarte bude v alarme (treba referenciu).',
  'The board reads the new config after a restart. The machine does not '
    + 'move; after the start it is in alarm (homing needed).'],
  wz_restart: ['Reštartovať dosku', 'Restart the board'],
  wz_restart_q: ['Reštartovať dosku FluidNC teraz?',
                 'Restart the FluidNC board now?'],
  wz_restarting: ['Doska sa reštartuje…', 'The board restarts…'],
  wz_restart_timeout: ['Doska sa do 60 s neozvala. Skontroluj napájanie a '
    + 'WiFi.', 'The board did not answer within 60 s. Check power and '
    + 'WiFi.'],
  wz_restart_ok: ['Doska beží s novým konfigom (zhodný so zapísaným)',
                  'The board runs with the new config (same as written)'],
  wz_restart_diff: ['Doska beží, ale config.yaml sa líši od zapísaného',
                    'The board runs, but config.yaml differs from the '
                    + 'written one'],
  // Step 6
  wz_check_h: ['Pripravené na čas, keď budú zapojené motory a snímače. '
    + 'Stav snímačov je živý; test smeru osí je zatiaľ vypnutý.',
  'Prepared for when the motors and sensors are wired. The sensor state is '
    + 'live; the axis direction test is disabled for now.'],
  wz_live: ['Stav snímačov', 'Sensor state'],
  wz_live_on: ['aktívny', 'active'],
  wz_live_off: ['neaktívny', 'inactive'],
  wz_live_none: ['bez vstupu', 'no input'],
  wz_live_unmounted: ['nenamontovaný', 'not mounted'],
  wz_dirtest: ['Test smeru osí', 'Axis direction test'],
  wz_dirtest_h: ['Krátky pohyb +5 mm na os s potvrdením a odpoveďou '
    + '„správne / opačne“. Povolí sa v ďalšej verzii, keď budú motory '
    + 'zapojené.', 'A short +5 mm move per axis with a confirmation and an '
    + 'answer "right / reversed". Enabled in a later version, when the '
    + 'motors are wired.'],
};
