// Unimo Studio: texts of the first-run setup wizard (SK / EN)
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Merged into the table of i18n.js; kept apart only for its size.

export const SETUP = {
  su_open: ['Sprievodca nastavením (nový)', 'Setup wizard (new)'],
  su_open_h: ['Prevedie nastavením stroja od typu po config a dosku. '
    + 'Nič sa nezapíše bez potvrdenia.', 'Guides you from the machine type '
    + 'to the config and the board. Nothing is written without a '
    + 'confirmation.'],
  su_back: ['Späť', 'Back'], su_next: ['Pokračovať', 'Continue'],
  su_start: ['Začať', 'Start'], su_step: ['Krok', 'Step'],
  su_saved: ['Priebežne uložené', 'Saved as you go'],
  su_resume: ['Pokračujem tam, kde si skončil.',
              'Continuing where you left off.'],
  su_close: ['Zavrieť sprievodcu', 'Close the wizard'],
  su_edit: ['Upraviť', 'Edit'], su_yes: ['Áno', 'Yes'], su_no: ['Nie', 'No'],
  su_skip: ['Preskočiť', 'Skip'], su_manual: ['Ručne', 'Manual'],
  su_choose: ['Vybrať', 'Choose'], su_none: ['nenastavené', 'not set'],
  // step 1
  su1_h: ['Vitaj v Unimo', 'Welcome to Unimo'],
  su1_p: ['Sprievodca ťa prevedie nastavením stroja krok za krokom, '
    + 'približne 15 minút. Nič sa nezapíše na dosku bez tvojho potvrdenia.',
  'The wizard guides you through the machine setup step by step, about 15 '
    + 'minutes. Nothing is written to the board without your confirmation.'],
  su1_admin: ['Účet Správcu', 'Administrator account'],
  su1_name: ['Meno', 'Name'], su1_pw: ['Heslo (iba číslice, 8 až 12)',
                                       'Password (digits only, 8 to 12)'],
  su1_pw2: ['Heslo znova', 'Repeat password'],
  su1_pin: ['PIN Operátora sa nastavuje neskôr v Nastaveniach.',
            'The Operator PIN is set later in Settings.'],
  su1_exists: ['Účet Správcu už existuje, prihlás sa v Nastaveniach.',
               'An administrator already exists, log in under Settings.'],
  su1_pw_short: ['Heslo smie obsahovať iba číslice (8 až 12), lebo '
                 + 'prihlasovacie pole má iba číselnú klávesnicu.',
                 'The password may only contain digits (8 to 12), because '
                 + 'the login field has a numeric keypad only.'],
  su1_pw_diff: ['Heslá sa nezhodujú.', 'The passwords do not match.'],
  su1_name_empty: ['Zadaj meno Správcu.', 'Enter the administrator name.'],
  su1_failed: ['Účet sa nepodarilo vytvoriť', 'Could not create the account'],
  su_art1: ['Ilustrácia stroja (vymeniteľná v Nastaveniach)',
            'Machine illustration (replaceable in Settings)'],
  // step 2
  su2_h: ['Typ stroja', 'Machine type'],
  su2_soon: ['Pripravujeme', 'Coming soon'],
  su2_ready: ['Dostupné', 'Available'],
  su2_art: ['Teraz je plne funkčná iba plazma. Ostatné typy pribudnú '
    + 'aktualizáciou.', 'Only plasma is fully working now. Other types '
    + 'will arrive with updates.'],
  mt_plasma: ['CNC plazma', 'CNC plasma'], mt_laser: ['CNC laser', 'CNC laser'],
  mt_lathe: ['CNC sústruh', 'CNC lathe'],
  mt_printer: ['3D tlačiareň', '3D printer'],
  mt_mill: ['CNC fréza', 'CNC mill'], mt_arm: ['Robotické rameno', 'Robot arm'],
  // step 3
  su3_h: ['Riadiaca doska', 'Control board'],
  su3_cpu: ['a) Procesor', 'a) Processor'], su3_board: ['b) Doska', 'b) Board'],
  su3_map: ['Mapa portov', 'Port map'], su3_pins: ['Ručné piny', 'Manual pins'],
  su3_list: ['Zoznam dosiek je v dátovom súbore (z config/generic-*.cfg a '
    + 'z dosiek FluidNC) a dá sa aktualizovať.', 'The board list is in a '
    + 'data file (from config/generic-*.cfg and FluidNC boards) and can be '
    + 'updated.'],
  su3_back_core: ['Klipper/Unimo Core', 'Klipper/Unimo Core'],
  su3_back_fnc: ['FluidNC', 'FluidNC'],
  su3_diag: ['Schéma dosky (ilustračná, nie presná podoba).',
             'Board diagram (illustrative, not the exact layout).'],
  su3_assumed: ['Tabuľka pinov tejto dosky ešte nie je overená podľa '
    + 'potlače, over ju pred zápisom.', 'The pin table of this board is '
    + 'not yet checked against its print, verify it before writing.'],
  su3_nodetail: ['Pre túto dosku zatiaľ nie je mapa portov, piny zadáš '
    + 'ručne.', 'This board has no port map yet, enter the pins by hand.'],
  // axes
  su4_h: ['Os', 'Axis'],
  su4_motors: ['Počet motorov', 'Number of motors'],
  su4_one: ['Jeden motor', 'One motor'],
  su4_two: ['Dva motory (portál)', 'Two motors (gantry)'],
  su4_step: ['Krok motora', 'Motor step angle'],
  su4_current: ['Menovitý prúd (A)', 'Rated current (A)'],
  su4_nema: ['Pomocný výber', 'Quick pick'], su4_nema0: ['– vlastný –', '– custom –'],
  su4_driver: ['Driver', 'Driver'],
  su4_onboard: ['Na doske', 'On board'], su4_external: ['Externý', 'External'],
  su4_micro: ['Mikrokrokovanie', 'Microstepping'],
  su4_dir: ['Smer', 'Direction'], su4_normal: ['Normálny', 'Normal'],
  su4_inv: ['Invertovaný', 'Inverted'],
  su4_drive: ['Pohon', 'Drive'], su4_belt: ['Remeň', 'Belt'],
  su4_rack: ['Hrebeň', 'Rack'], su4_screw: ['Skrutka', 'Screw'],
  su4_module: ['Modul hrebeňa', 'Rack module'],
  su4_teeth: ['Zuby pastorka', 'Pinion teeth'],
  su4_lead: ['Stúpanie (mm/ot.)', 'Lead (mm/rev)'],
  su4_pitch: ['Rozteč remeňa (mm)', 'Belt pitch (mm)'],
  su4_bteeth: ['Zuby remenice', 'Pulley teeth'],
  su4_ratio: ['Prevodový pomer', 'Gear ratio'],
  su4_spm: ['Kroky/mm (automaticky)', 'Steps/mm (automatic)'],
  su4_spm_man: ['Kroky/mm (ručne prepísané)', 'Steps/mm (manual override)'],
  su4_override: ['Prepísať ručne', 'Override'],
  su4_auto: ['Späť na výpočet', 'Back to calculated'],
  su4_tmin: ['Dráha min (mm)', 'Travel min (mm)'],
  su4_tmax: ['Dráha max (mm)', 'Travel max (mm)'],
  su4_vmax: ['Max. rýchlosť (mm/min)', 'Max speed (mm/min)'],
  su4_acc: ['Zrýchlenie (mm/s²)', 'Acceleration (mm/s²)'],
  su4_port: ['Port motora', 'Motor port'], su4_port2: ['Port druhého motora',
                                                     'Second motor port'],
  su4_sq: ['Vyrovnanie portálu (squaring) – každý motor referuje na vlastný '
    + 'koncák', 'Gantry squaring – each motor homes on its own endstop'],
  su4_sqmax: ['Max. rozdiel (mm)', 'Max difference (mm)'],
  su4_diag: ['Zvýraznený port: ťuknutím na schému zvolíš iný.',
             'Highlighted port: tap the diagram to choose another.'],
  su4_pins: ['Piny (step / dir / enable)', 'Pins (step / dir / enable)'],
  su4_rate: ['Frekvencia impulzov pri max. rýchlosti', 'Pulse rate at max speed'],
  su4_in_use: ['Port už používa', 'Port already used by'],
  // step 7
  su7_h: ['Ďalšie osi', 'Additional axes'],
  su7_q: ['Má stroj ďalšiu os (napr. rotačnú A)?',
          'Does the machine have another axis (e.g. rotary A)?'],
  su7_later: ['Doplním neskôr', 'Add later'],
  su7_same: ['Rovnaká karta ako pri X/Y/Z', 'Same card as X/Y/Z'],
  su7_gear: ['Prevod na rotačnú os', 'Rotary gear ratio'],
  su7_dia: ['Priemer obrobku (mm, nepovinné)', 'Workpiece diameter (mm, optional)'],
  su7_unit: ['stupne', 'degrees'],
  // step 8
  su8_h: ['Koncové spínače', 'Limit switches'],
  su8_type: ['Typ', 'Type'], su8_mech: ['Mechanický', 'Mechanical'],
  su8_npn: ['Indukčný NPN', 'Inductive NPN'], su8_pnp: ['Indukčný PNP', 'Inductive PNP'],
  su8_opt: ['Optický', 'Optical'], su8_sless: ['Senzorless (TMC)', 'Sensorless (TMC)'],
  su8_nc: ['NC (odporúčané)', 'NC (recommended)'], su8_no: ['NO', 'NO'],
  su8_dir: ['Smer referovania', 'Homing direction'],
  su8_min: ['K minimu (−)', 'To minimum (−)'], su8_max: ['K maximu (+)', 'To maximum (+)'],
  su8_speed: ['Rýchlosť referovania (mm/s)', 'Homing speed (mm/s)'],
  su8_retract: ['Odskok (mm)', 'Retract (mm)'],
  su8_volt: ['Indukčný snímač potrebuje úrovňový prevod na napätie dosky '
    + '(3,3 V) alebo optočlen; nikdy ho nepripájaj priamo na 24 V.',
  'An inductive sensor needs level shifting to the board voltage (3.3 V) '
    + 'or an optocoupler; never connect it straight to 24 V.'],
  su8_port: ['Port koncáka', 'Endstop port'],
  su8_port2: ['Port koncáka 2. motora', 'Endstop port of motor 2'],
  su8_pin: ['alebo pin ručne', 'or pin by hand'],
  su8_zzero: ['Nula Z', 'Z zero'], su8_top: ['Hore', 'Top'], su8_bottom: ['Dole', 'Bottom'],
  su8_probe: ['Z-sonda', 'Z probe'], su8_float: ['Plávajúca hlava', 'Floating head'],
  su8_ohmic: ['Ohmická', 'Ohmic'], su8_other: ['Iná', 'Other'],
  su8_poff: ['Posun sondy (mm)', 'Probe offset (mm)'],
  su8_pport: ['Port sondy', 'Probe port'],
  // step 9
  su9_h: ['Periférie – plazma', 'Peripherals – plasma'],
  su9_torch: ['Relé horáka (výstup)', 'Torch relay (output)'],
  su9_arc: ['Arc OK (vstup)', 'Arc OK (input)'],
  su9_arc_inv: ['Arc OK je aktívny v nízkej úrovni (optočlen)',
                'Arc OK is active low (optocoupler)'],
  su9_thc: ['THC (vstup / rozhranie)', 'THC (input / interface)'],
  su9_lift: ['Ventil / výťah (voliteľné)', 'Valve / lifter (optional)'],
  su9_prep: ['Pripravené aj pre frézu (vreteno, chladenie), tlačiareň '
    + '(ohrevy, termistory) a laser.', 'Prepared for the mill (spindle, '
    + 'coolant), printer (heaters, thermistors) and laser too.'],
  su9_ok: ['Žiadne kolízie portov.', 'No port conflicts.'],
  // step 10
  su10_h: ['Súhrn a inštalácia na dosku', 'Summary and install to board'],
  su10_part: ['Časť', 'Part'], su10_set: ['Nastavenie', 'Setting'],
  su10_conn: ['Pripoj dosku k Raspberry Pi / PC cez USB.',
              'Connect the board to the Raspberry Pi / PC via USB.'],
  su10_cfg: ['Vygenerovaný súbor', 'Generated file'],
  su10_probs: ['Pred zápisom oprav', 'Fix before writing'],
  su10_goto: ['Prejsť na krok', 'Go to step'],
  su10_save: ['Uložiť config na stroj', 'Save config to the machine'],
  su10_save_ok: ['Config je uložený. Záloha pôvodného súboru:',
                 'Config saved. Backup of the previous file:'],
  su10_confirm_cfg: ['Zapíšem %s na stroj. Existujúci súbor sa najprv '
    + 'zálohuje. Pokračovať?', 'I will write %s to the machine. The '
    + 'existing file is backed up first. Continue?'],
  su10_no_core: ['Ukladanie na stroj je pripravené pre Unimo Core '
    + '(printer.cfg). Config FluidNC nájdeš ako súbor na stiahnutie a '
    + 'nahráš ho cez Nastavenia → Stroj.', 'Saving to the machine is '
    + 'ready for Unimo Core (printer.cfg). The FluidNC config is shown '
    + 'as a file you can copy and upload under Settings → Machine.'],
  su10_restart: ['Reštartovať jadro (načíta nový config)', 'Restart the core (reads the new config)'],
  su10_restarted: ['Jadro sa reštartuje, počkaj chvíľu.', 'The core is restarting, wait a moment.'],
  su10_copy: ['Kopírovať', 'Copy'],
  su10_fw: ['Firmvér dosky', 'Board firmware'],
  su10_fw_p: ['Pre podporované dosky (STM32 / RP2040) sa firmvér skompiluje '
    + 'na stroji a nahrá cez USB DFU alebo SD kartu. Zápis spustí až tvoje '
    + 'potvrdenie.', 'For supported boards (STM32 / RP2040) the firmware '
    + 'is compiled on the machine and written via USB DFU or SD card. '
    + 'Writing starts only after your confirmation.'],
  su10_fw_build: ['Skompilovať firmvér', 'Compile firmware'],
  su10_fw_flash: ['Nahrať na dosku', 'Write to board'],
  su10_fw_dfu: ['Najprv uveď dosku do DFU: nasaď BOOT jumper (alebo drž '
    + 'BOOT), stlač reset a pripoj USB.', 'Put the board in DFU mode first: '
    + 'fit the BOOT jumper (or hold BOOT), press reset and connect USB.'],
  su10_fw_nofile: ['Firmvér ešte nie je skompilovaný.', 'The firmware is not compiled yet.'],
  su10_fw_dev: ['Zariadenia v DFU:', 'Devices in DFU:'],
  su10_fw_nodev: ['Žiadna doska v DFU režime.', 'No board in DFU mode.'],
  su10_fw_scan: ['Hľadať dosku', 'Find board'],
  su10_fw_warn: ['Neodpájaj dosku ani napájanie!', 'Do not unplug the board or power!'],
  su10_fw_confirm: ['Nahrám firmvér do pripojenej dosky. Počas zápisu '
    + 'neodpájaj dosku ani napájanie. Pokračovať?', 'I will write the '
    + 'firmware to the connected board. Do not unplug the board or power '
    + 'during the write. Continue?'],
  su10_fw_fail: ['Nahrávanie zlyhalo', 'Writing failed'],
  su10_fw_retry: ['Zopakovať', 'Retry'],
  su10_fw_hint: ['Skontroluj BOOT jumper, USB kábel (nie iba nabíjací) a '
    + 'skús znova. Pôvodný config sa nezmenil.', 'Check the BOOT jumper and '
    + 'the USB cable (not charge-only) and try again. The previous config '
    + 'is unchanged.'],
  su10_fw_done: ['Firmvér nahraný.', 'Firmware written.'],
  su10_serial: ['Adresa dosky (serial by-id)', 'Board address (serial by-id)'],
  su10_serial_find: ['Zistiť adresu dosky', 'Detect board address'],
  su10_serial_none: ['Žiadna doska s Unimo firmvérom nenájdená.',
                     'No board with Unimo firmware found.'],
  su10_sd: ['Alternatíva: SD karta – skopíruj out/klipper.bin ako '
    + 'firmware.bin na SD kartu a reštartuj dosku.', 'Alternative: SD card – '
    + 'copy out/klipper.bin as firmware.bin to the SD card and restart '
    + 'the board.'],
  // step 11
  su11b_h: ['Pripojenie dosky a nahratie firmvéru',
    'Connect the board and write the firmware'],
  su11b_1: ['Dosku (napr. BTT Manta M8P v2) pripoj USB-C káblom k '
    + 'Raspberry Pi (dátový kábel, nie iba nabíjací).', 'Connect the board '
    + '(e.g. BTT Manta M8P v2) with a USB-C cable to the Raspberry Pi (data '
    + 'cable, not charge only).'],
  su11b_2: ['Stlač „Skompilovať firmvér“ (na malom Pi trvá niekoľko minút).',
    'Press "Compile firmware" (takes several minutes on a small Pi).'],
  su11b_3: ['Uveď dosku do režimu DFU (BOOT jumper alebo tlačidlo) a stlač '
    + '„Hľadať dosku“.', 'Put the board in DFU mode (BOOT jumper or button) '
    + 'and press "Find board".'],
  su11b_4: ['Stlač „Nahrať na dosku“ a potvrď. Potom vyber BOOT jumper a '
    + 'nájdi adresu dosky.', 'Press "Write to board" and confirm. Then '
    + 'remove the BOOT jumper and find the board address.'],
  su11b_safe: ['Nič sa nenahrá samo, každý zápis potvrdzuješ ty. Stroj '
    + 'nechaj bez pohonu a vreteno, plazmu a ohrev vypnuté.', 'Nothing is '
    + 'written by itself, you confirm every write. Keep the machine '
    + 'unpowered and spindle, plasma and heaters off.'],
  su11b_m8p: ['Manta M8P v2: USB-C ide na USB hub dosky (nie priamo na '
    + 'STM32). Zariadenie 1a86:7523 (CH340) je konzola Raspberry Pi, nie '
    + 'STM32. STM32 sa ukáže cez ten istý hub ako 0483:df11 (DFU), až keď '
    + 'podržíš BOOT a stlačíš RESET. Ak vidíš iba CH340, doska do DFU '
    + 'nevstúpila: skontroluj `lsusb -t`. Náhrada bez USB: SD karta, '
    + 'súbor out/klipper.bin premenuj na firmware.bin. Firmvér sa píše od '
    + 'adresy 0x08020000, takže doska musí mať bootloader BTT '
    + '(M8P_V2_H723_bootloader.bin od BTT, píše sa na 0x08000000).', 'Manta M8P v2: the USB-C goes to the on-board USB hub (not '
    + 'straight to the STM32). The 1a86:7523 (CH340) device is the '
    + 'Raspberry Pi console, not the STM32. The STM32 shows up through the '
    + 'same hub as 0483:df11 (DFU) only after you hold BOOT and press '
    + 'RESET. If you see only the CH340 the board did not enter DFU: check '
    + '`lsusb -t`. Fallback without USB: SD card, rename out/klipper.bin to '
    + 'firmware.bin. The firmware is written from 0x08020000, so the board '
    + 'must have the BTT bootloader (M8P_V2_H723_bootloader.bin from BTT, '
    + 'written at 0x08000000).'],
  su11b_nofw: ['Pre vybranú dosku sa firmvér tu nenahráva (nevybraná doska, '
    + 'iná rodina čipov alebo FluidNC). Tento krok môžeš preskočiť.', 'No '
    + 'firmware is written here for the chosen board (none chosen, another '
    + 'chip family or FluidNC). You can skip this step.'],
  su11_h: ['Hotovo', 'All done'],
  su11_online: ['Doska je online.', 'Board is online.'],
  su11_offline: ['Doska zatiaľ nie je online. Skontroluj USB a adresu dosky.',
                 'The board is not online yet. Check USB and the board address.'],
  su11_check: ['Skontrolovať znova', 'Check again'],
  su11_home_ok: ['Referovanie dostupné (koncáky nastavené).',
                 'Homing available (endstops set).'],
  su11_home_no: ['Referovanie nie je dostupné (koncáky nie sú nastavené), '
    + 'použi ručný posun a nastavenie polohy.', 'Homing is not available '
    + '(endstops not set), use manual jog and position setting.'],
  su11_cfg: ['Vygenerovaný config nájdeš v Nastaveniach.',
             'Find the generated config in Settings.'],
  su11_finish: ['Pokračovať na hlavnú obrazovku', 'Continue to the main screen'],
  // validation messages
  v_board: ['Vyber dosku (krok 3).', 'Choose a board (step 3).'],
  v_steps: ['Os %axis%: chýba výpočet krokov/mm.', 'Axis %axis%: steps/mm cannot be calculated.'],
  v_travel: ['Os %axis%: dráha max musí byť väčšia ako min.', 'Axis %axis%: travel max must exceed min.'],
  v_port: ['Os %axis%: vyber port motora.', 'Axis %axis%: choose the motor port.'],
  v_port2: ['Os %axis%: vyber port druhého motora.', 'Axis %axis%: choose the second motor port.'],
  v_rate: ['Os %axis%: %rate% impulzov/s je veľa pre externý driver.', 'Axis %axis%: %rate% pulses/s is high for an external driver.'],
  v_sensorless_ext: ['Os %axis%: senzorless funguje iba s TMC driverom na doske.', 'Axis %axis%: sensorless needs an on-board TMC driver.'],
  v_sensorless_heavy: ['Os %axis%: senzorless sa pri ťažkom portáli (plazma) neodporúča.', 'Axis %axis%: sensorless is not recommended on a heavy gantry (plasma).'],
  v_conflict: ['Port %port% používa viac prvkov: %owners%.', 'Port %port% is used by several items: %owners%.'],
  v_torch: ['Zvoľ výstup relé horáka (krok 9).', 'Choose the torch relay output (step 9).'],
  // splash
  su_boot: ['Spúšťam Unimo Studio…', 'Starting Unimo Studio…'],
  su_boot_sys: ['Systém načítaný', 'System loaded'],
  su_boot_core: ['Unimo Core', 'Unimo Core'],
  su_boot_board: ['Pripájam dosku…', 'Connecting the board…'],
  su_boot_board_ok: ['Doska pripojená', 'Board connected'],
  su_boot_cfg: ['Načítavam konfiguráciu', 'Loading configuration'],
  su_boot_fail: ['Doska neodpovedá. Skontroluj USB kábel a napájanie.',
                 'The board does not answer. Check the USB cable and power.'],
  su_boot_retry: ['Skúsiť znova', 'Retry'],
  su_boot_skip: ['Pokračovať bez dosky', 'Continue without a board'],
  // settings: appearance
  su_app_h: ['Úvodná ilustrácia stroja', 'Machine illustration'],
  su_app_def: ['Predvolená (SVG kresba plazmy)', 'Default (plasma SVG drawing)'],
  su_app_own: ['Vlastný obrázok', 'Own image'],
  su_app_pick: ['Vybrať súbor…', 'Choose file…'],
  su_app_reset: ['Obnoviť predvolenú', 'Restore default'],
  su_app_big: ['Obrázok je príliš veľký (max. 2 MB).', 'The image is too large (max. 2 MB).'],
  su_app_bad: ['Súbor nie je podporovaný obrázok.', 'The file is not a supported image.'],
  su_app_note: ['Obrázok sa uloží na stroji, nič sa nenahrá do cloudu. '
    + 'Odporúčané 16:9, do 2 MB.', 'The image is stored on the machine, '
    + 'nothing is uploaded to the cloud. 16:9 recommended, up to 2 MB.'],
};
