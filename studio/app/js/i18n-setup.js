// Unimo Studio: texts of the first-run setup wizard (SK / EN)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Merged into the table of i18n.js; kept apart only for its size.

export const SETUP = {
  su_open: ['Sprievodca nastavením', 'Setup wizard'],
  su_open_btn: ['Spustiť sprievodcu', 'Start the wizard'],
  su_open_h: ['Prevedie nastavením stroja od typu po config a dosku. '
    + 'Nič sa nezapíše bez potvrdenia.', 'Guides you from the machine type '
    + 'to the config and the board. Nothing is written without a '
    + 'confirmation.'],
  su_back: ['Späť', 'Back'], su_next: ['Pokračovať', 'Continue'],
  su_start: ['Začať', 'Start'], su_step: ['Krok', 'Step'],
  fwp_s_compile: ['Skompilovať firmvér', 'Compile the firmware'],
  fwp_s_link_uart: ['BOOT0 + RESET a kontrola spojenia', 'BOOT0 + RESET and connection check'],
  fwp_s_link_dfu: ['BOOT0 / DFU a kontrola spojenia', 'BOOT0 / DFU and connection check'],
  fwp_s_write: ['Zápis firmvéru', 'Write the firmware'],
  fwp_s_verify: ['Overenie a reset dosky', 'Verify and reset the board'],
  fwp_done: ['hotovo', 'done'], fwp_linked: ['čip odpovedá', 'chip answers'],
  fwp_ph_prepare: ['Príprava…', 'Preparing…'],
  fwp_ph_compile: ['Kompilácia…', 'Compiling…'],
  fwp_ph_write: ['Zápis do pamäte…', 'Writing to memory…'],
  fwp_ph_verify: ['Overenie…', 'Verifying…'],
  fwp_ph_start: ['Štart dosky…', 'Starting the board…'],
  fwp_ph_done: ['Hotovo', 'Done'],
  fwp_details: ['Podrobnosti (výpis)', 'Details (output)'],
  su3_other: ['Iná doska', 'Other board'],
  su_title: ['Nastavenie stroja', 'Machine setup'], su_of: ['z', 'of'],
  su_saved: ['Priebežne uložené', 'Saved as you go'],
  su_resume: ['Pokračujem tam, kde si skončil.',
              'Continuing where you left off.'],
  su_fw_alone: ['Aktualizácia firmvéru dosky', 'Board firmware update'],
  su_fw_done: ['Zavrieť', 'Close'],
  su_fw_boot: ['Doska môže zostať v režime zavádzača (BOOT0). Pusti tlačidlo BOOT (alebo odober BOOT jumper), stlač RESET a počkaj. Potom stlač „Reštartovať riadenie“ (hore, alebo v Konzole FIRMWARE_RESTART).', 'The board may stay in bootloader mode (BOOT0). Release BOOT (or remove the BOOT jumper), press RESET and wait. Then press "Restart the controller" (top, or FIRMWARE_RESTART in the console).'],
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
  su3_back_core: ['Unimo Core', 'Unimo Core'],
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
  su4w_h: ['Pracovná plocha', 'Work area'],
  su4w_p: ['Rozsah pohybu v mm (minimum a maximum každej osi). Zapíše sa ako position_min, position_max a position_endstop.',
    'Travel range in mm (minimum and maximum of every axis). Written as position_min, position_max and position_endstop.'],
  su4w_min: ['Minimum (mm)', 'Minimum (mm)'], su4w_max: ['Maximum (mm)', 'Maximum (mm)'],
  su4w_zzero: ['Nula osi Z', 'Z zero'],
  su4w_zinfo: ['Z sa referuje na %dir% koncovku, position_endstop = %pos% mm.',
    'Z homes on the %dir% end, position_endstop = %pos% mm.'],
  su4w_preset: ['Predvoľba: môj plazmový stôl (X 0–2700, Y 0–1300, Z −280–0)',
    'Preset: my plasma table (X 0–2700, Y 0–1300, Z −280–0)'],
  su4w_art: ['Ilustrácia stroja (vymeniteľná v Nastaveniach)', 'Machine illustration (changeable in Settings)'],
  v_travel_all: ['Maximum musí byť väčšie ako minimum pri každej osi.', 'The maximum must be greater than the minimum on every axis.'],
  su12_stale: ['Spojenie dosky sa zmenilo po uložení konfigurácie. Prepíš v nej iba sekciu [mcu].',
    'The board connection changed after the config was saved. Rewrite only its [mcu] section.'],
  su12_patch: ['Opraviť [mcu] v konfigurácii', 'Fix [mcu] in the config'],
  su12_patch_confirm: ['Prepísať iba sekciu [mcu] v %file%? Záloha sa urobí pred zápisom.',
    'Rewrite only the [mcu] section in %file%? A backup is made first.'],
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
    + '(machine.cfg). Config FluidNC nájdeš ako súbor na stiahnutie a '
    + 'nahráš ho cez Nastavenia → Stroj.', 'Saving to the machine is '
    + 'ready for Unimo Core (machine.cfg). The FluidNC config is shown '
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
  su10_sd: ['Alternatíva: SD karta – skopíruj skompilovaný firmvér (out/) ako '
    + 'firmware.bin na SD kartu a reštartuj dosku.', 'Alternative: SD card – '
    + 'copy the built firmware (out/) as firmware.bin to the SD card and restart '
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
  su11b_m8p: ['Manta M8P v2: USB-C NEvedie na STM32. Podľa schémy ide cez '
    + 'prepínač „UART to USB“ na mostík CH340E (konzola CM4, v lsusb '
    + '1a86:7523) alebo (USB-OTG) na CM4. USB STM32 ide len na USB hub '
    + 'dosky, ktorého výstup vedie iba do pätice CM4/CB1. Bez CM4 sa preto '
    + 'DFU ani firmvér Unimo cez USB-C nezobrazí. Pripoj CM4/CB1, alebo použi '
    + 'UART (USART1, pin PA10/PA9 na hlavičke TFT, GPIO14/15 Pi) alebo CAN.',
    'Manta M8P v2: the USB-C does NOT reach the STM32. By the schematic it '
    + 'goes through the "UART to USB" switch to the CH340E bridge (CM4 '
    + 'console, shows as 1a86:7523 in lsusb) or (USB-OTG) to the CM4. The '
    + 'STM32 USB goes only to the on-board USB hub whose upstream port '
    + 'leads only to the CM4/CB1 socket. Without a CM4 neither DFU nor '
    + 'Unimo firmware shows up over the USB-C. Fit the CM4/CB1, or use UART '
    + '(USART1, pins PA10/PA9 on the TFT header, Pi GPIO14/15) or CAN.'],
  su11u_link: ['Spojenie s hostiteľom',
    'Link to the host'],
  su11u_usb: ['USB (CM4/CB1 na doske)',
    'USB (CM4/CB1 on the board)'],
  su11u_uart: ['UART (externý Raspberry Pi, bez CM4)',
    'UART (external Raspberry Pi, no CM4)'],
  su11u_art: ['Zapojenie UART: Pi 4 na hlavičku TFT',
    'UART wiring: Pi 4 to the TFT header'],
  su11u_erase: ['Zápis na adresu 0x08000000 zmaže bootloader BTT. SD aktualizácia potom nejde, kým bootloader nenahráš znova (DFU na CM4/CB1 alebo SWD).',
    'Writing at 0x08000000 erases the BTT bootloader. SD updates then do not work until the bootloader is written again (DFU on a CM4/CB1 or SWD).'],
  su11u_h1: ['1. Zapojenie',
    '1. Wiring'],
  su11u_w1: ['Vypni napájanie dosky (24 V) aj Pi.',
    'Switch off the board (24 V) and the Pi.'],
  su11u_w2: ['Prepoj Pi pin 8 (GPIO14, TX) na PA10 (RX), pin 10 (GPIO15, RX) na PA9 (TX) a pin 6 (GND) na GND hlavičky TFT.',
    'Connect Pi pin 8 (GPIO14, TX) to PA10 (RX), pin 10 (GPIO15, RX) to PA9 (TX) and pin 6 (GND) to GND of the TFT header.'],
  su11u_w3: ['Obe strany majú logiku 3,3 V. Káble drž čo najkratšie.',
    'Both sides use 3.3 V logic. Keep the wires short.'],
  su11u_w4: ['+5V na hlavičke TFT NEZAPÁJAJ, doska sa napája z 24 V.',
    'Do NOT connect +5V of the TFT header, the board is powered from 24 V.'],
  su11u_h2: ['2. Uvoľnenie UART na Pi 4',
    '2. Free the UART on the Pi 4'],
  su11u_p2: ['Pi 4 dáva plný UART (/dev/ttyAMA0) Bluetooth čipu a sériovej konzole. Skript zálohuje config.txt a cmdline.txt, pridá enable_uart=1 a dtoverlay=disable-bt a vypne sériovú konzolu. Spusti ho na Pi a reštartuj:',
    'The Pi 4 gives the full UART (/dev/ttyAMA0) to the Bluetooth chip and the serial console. The script backs up config.txt and cmdline.txt, adds enable_uart=1 and dtoverlay=disable-bt and turns off the serial console. Run it on the Pi and reboot:'],
  su11u_p2b: ['Návrat: scripts/enable-pi-uart.sh --undo a reštart. Po reštarte skontroluj: ls -l /dev/serial0 /dev/ttyAMA0.',
    'Undo: scripts/enable-pi-uart.sh --undo and a reboot. After the reboot check: ls -l /dev/serial0 /dev/ttyAMA0.'],
  su11u_h3: ['3. Kompilácia firmvéru (USART1, bez bootloadera)',
    '3. Compile the firmware (USART1, no bootloader)'],
  su11u_h4: ['3. BOOT0 + RESET a kontrola spojenia',
    '3. BOOT0 + RESET and link check'],
  su11u_b1: ['Doska je napájaná 24 V a UART je zapojený podľa schémy.',
    'The board is powered with 24 V and the UART is wired as shown.'],
  su11u_b2: ['Podrž tlačidlo BOOT na doske.',
    'Hold the BOOT button on the board.'],
  su11u_b3: ['Stlač a pusť tlačidlo RESET, BOOT stále drž.',
    'Press and release RESET while holding BOOT.'],
  su11u_b4: ['Pusti BOOT a hneď stlač „Skontrolovať spojenie“.',
    'Release BOOT and press "Check the link" right away.'],
  su11u_probe: ['Skontrolovať spojenie (iba čítanie)',
    'Check the link (read only)'],
  su11u_probe_ok: ['Bootloader čipu odpovedá.',
    'The chip bootloader answers.'],
  su11u_probe_fail: ['Čip neodpovedá',
    'The chip does not answer'],
  su11u_h5: ['5. Nahratie',
    '5. Write'],
  su11u_flash_hint: ['Tlačidlo sa odomkne po skompilovaní a úspešnej kontrole spojenia a pred zápisom sa pýta na potvrdenie. Po zápise nič nedrž a stlač RESET.',
    'The button unlocks after the build and a successful link check and asks for confirmation before writing. After writing hold nothing and press RESET.'],
  su11u_confirm: ['Zapíšem firmvér na adresu 0x08000000 cez UART. Zmaže sa bootloader BTT (SD aktualizácia potom nejde). Počas zápisu neodpájaj napájanie. Pokračovať?',
    'I will write the firmware at 0x08000000 over UART. The BTT bootloader is erased (SD updates will not work afterwards). Do not remove power while writing. Continue?'],
  su11u_retry: ['Zopakuj BOOT0 + RESET, stlač „Skontrolovať spojenie“ a potom „Nahrať na dosku“.',
    'Repeat BOOT0 + RESET, press "Check the link" and then "Write to board".'],
  su11u_cfg: ['machine.cfg dostane serial: %dev% a baud: %baud%.',
    'machine.cfg gets serial: %dev% and baud: %baud%.'],
  su11u_h6: ['Neskorší prechod na CM4/CB1',
    'Later move to a CM4/CB1'],
  su11u_cm4: ['Po osadení CM4/CB1 nahraj bootloader BTT (M8P_V2_H723_bootloader.bin na 0x08000000) cez DFU a potom USB firmvér s offsetom 128 KiB (voľba USB). V machine.cfg zmeň serial na zariadenie /dev/serial/by-id/…',
    'After fitting a CM4/CB1 write the BTT bootloader (M8P_V2_H723_bootloader.bin at 0x08000000) over DFU and then the USB firmware with the 128 KiB offset (USB choice). Change serial in machine.cfg to the /dev/serial/by-id/… device.'],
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
  // motor outputs and roles, auxiliary axes (v0.7.2)
  su3r_h: ['Výstupy motorov', 'Motor outputs'],
  su3r_p: ['Každému výstupu dosky priraď úlohu: os X, X2 (druhý motor '
    + 'portálu), Y, Y2, Z, Z2, otočná os A, A2 (druhý motor osi A, zadné skľučovadlo), pomocná lineárna alebo '
    + 'pomocná otočná os. Počet výstupov je z vybranej dosky.',
  'Give every output of the board a job: axis X, X2 (second gantry motor), '
    + 'Y, Y2, Z, Z2, rotary axis A, A2 (second motor of A, the rear chuck), an auxiliary linear or an auxiliary '
    + 'rotary axis. The number of outputs comes from the chosen board.'],
  su3r_none: ['nepoužitý', 'unused'],
  su3r_lin: ['pomocná lineárna os (mm)', 'auxiliary linear axis (mm)'],
  su3r_rot: ['pomocná otočná os (°)', 'auxiliary rotary axis (°)'],
  su3r_lin_s: ['lin.', 'lin.'], su3r_rot_s: ['otoč.', 'rot.'],
  su3r_a: ['otočná os A', 'rotary axis A'],
  su3r_a2: ['A2 (druhý motor osi A, súbežne s A)',
    'A2 (second motor of axis A, in step with A)'],
  su3r_second: ['druhý motor', 'second motor'],
  su3r_used: ['už používa %port%', 'already used by %port%'],
  su3r_name: ['Názov osi (napr. Posuv tyče)', 'Axis name (e.g. Bar feed)'],
  su3r_why: ['Prečo: jeden výstup poháňa jeden motor, takže ho nemôžu '
    + 'používať dve osi naraz, a os X, Y, Z či A má každá len jednu úlohu. '
    + 'Obsadený výstup alebo rola je zašedená.',
  'Why: one output drives one motor, so two axes cannot share it, and X, '
    + 'Y, Z or A has one job each. A taken output or role is greyed out.'],
  su3r_nomap: ['Pre túto dosku nie je mapa výstupov: piny zadáš ručne pri '
    + 'každej osi.', 'This board has no output map: type the pins by hand '
    + 'for each axis.'],
  su4_taken: ['Výstup %port% už používa %who%. Jeden výstup poháňa jeden '
    + 'motor; najprv ho uvoľni v kroku Doska.',
  'Output %port% is already used by %who%. One output drives one motor; '
    + 'free it in the Board step first.'],
  su4_unit_deg: ['stupne', 'degrees'], su4_unit_mm: ['mm', 'mm'],
  su4_spd: ['Kroky/° (automaticky)', 'Steps/° (automatic)'],
  su4_spd_man: ['Kroky/° (ručne)', 'Steps/° (manual)'],
  su4_vmax_deg: ['Max. rýchlosť (°/min)', 'Max speed (°/min)'],
  su4_acc_deg: ['Zrýchlenie (°/s²)', 'Acceleration (°/s²)'],
  su4_backlash: ['Vôľa prevodu (mm)', 'Backlash (mm)'],
  su4_backlash_deg: ['Vôľa prevodu (°)', 'Backlash (°)'],
  su4_home: ['Referovanie', 'Homing'],
  su4_home_none: ['bez koncových spínačov', 'no end switches'],
  su4_home_es: ['Koncový spínač zadáš v kroku Koncové spínače.',
    'Set the end switch in the End switches step.'],
  // v0.7.4: the list of axes
  su8l_h: ['Osi a výstupy motorov', 'Axes and motor outputs'],
  su8l_only: ['Osi stroja', 'Machine axes'],
  su8l_count: ['%used% z %n% výstupov obsadených', '%used% of %n% outputs used'],
  su8l_add: ['+ Pridať os', '+ Add axis'],
  su8l_role: ['Úloha osi', 'Role of the axis'],
  su8l_out: ['Výstup', 'Output'],
  su8l_do: ['Pridať os', 'Add the axis'], su8l_cancel: ['Zrušiť', 'Cancel'],
  su8l_axis: ['os', 'axis'],
  su8l_held: ['už pridaná', 'already added'],
  su8l_needs: ['najprv pridaj os %axis%', 'add axis %axis% first'],
  su8l_rm: ['Odstrániť', 'Remove'],
  su8l_rm_q: ['Odstrániť os %axis% a uvoľniť výstup %port%?',
    'Remove the axis %axis% and free the output %port%?'],
  su8l_main: ['Hlavnú os X, Y, Z stroj potrebuje, nedá sa odstrániť; presunúť '
    + 'ju môžeš na iný výstup.', 'The machine needs the main axes X, Y, Z, '
    + 'they cannot be removed; move one to another output instead.'],
  su8l_inherit: ['Preberá nastavenie osi %axis% (krok, prúd, driver, prevod). '
    + 'Samostatne sa mení len výstup a smer.', 'Takes over the settings of '
    + 'the axis %axis% (step, current, driver, gearing). Only its output and '
    + 'direction are its own.'],
  su8l_edit_close: ['Zavrieť úpravu', 'Close editing'],
  su8l_editing: ['Úprava osi', 'Editing the axis'],
  su8l_none: ['Zatiaľ žiadna os nemá výstup. Pridaj prvú tlačidlom nižšie.',
    'No axis has an output yet. Add the first with the button below.'],
  su8l_full: ['Všetkých %n% výstupov je obsadených. Najprv niektorú os '
    + 'odstráň alebo jej výstup uvoľni.', 'All %n% outputs are used. Remove '
    + 'an axis first.'],
  su8l_noboard: ['Najprv vyber dosku (krok Doska): z nej sa berie počet '
    + 'výstupov.', 'Choose the board first (Board step): it gives the number '
    + 'of outputs.'],
  su8l_noname: ['Pomocná os potrebuje názov.', 'An auxiliary axis needs a name.'],
  su8l_dupname: ['Takýto názov už má iná os, zvoľ iný.', 'Another axis has '
    + 'this name, choose another.'],
  su8l_e_full: ['Všetky výstupy sú obsadené.', 'All outputs are used.'],
  su8l_e_taken: ['Tento výstup už používa iná os.', 'This output is used by '
    + 'another axis.'],
  su8l_e_held: ['Táto os už je pridaná.', 'This axis is already added.'],
  su8l_e_needs: ['Najprv pridaj hlavnú os.', 'Add the main axis first.'],
  su8l_e_role: ['Túto úlohu nemožno pridať.', 'This role cannot be added.'],
  su8l_preset: ['Predvoľba „Môj stroj“ (z 3D modelu)', 'Preset "My machine" (from the 3D model)'],
  su8l_preset_h: ['Osi X, X2, Y, Z, A, A2 na výstupoch M1–M6, kroky a prevody '
    + 'z modelu (X 16,977 / Y 48 / Z 320 st/mm, A 26,667 st/° pri prevode 6:1), '
    + 'motory 2,0 A. Všetko sa dá potom zmeniť. Rozmery sú simulačné, '
    + 'na skutočnom stroji ich najprv zmeraj.', 'Axes X, X2, Y, Z, A, A2 on '
    + 'M1-M6, steps and gearing from the model (X 16.977 / Y 48 / Z 320 '
    + 'st/mm, A 26.667 st/deg at 6:1), motors 2.0 A. Everything can be '
    + 'changed afterwards. The dimensions are for the simulation: measure '
    + 'the real machine first.'],
  su8l_preset_q: ['Predvoľba nahradí terajšie osi a výstupy. Pokračovať?',
    'The preset replaces the current axes and outputs. Continue?'],
  su8l_preset_slots: ['Táto doska nemá výstupy M1–M6, predvoľbu nemožno použiť.',
    'This board has no outputs M1-M6, the preset cannot be used.'],
  su8l_close: ['Zavrieť', 'Close'],
  su8l_back: ['Späť na zoznam osí', 'Back to the list of axes'],
  su8l_to_sum: ['Zhrnutie a uloženie', 'Summary and saving'],
  su7_dia_why: ['Najväčší obrobok na osi A. Z priemeru sa počíta bezpečná '
    + 'výška horáka pri otáčaní (polomer + rezerva). Nepovinné, dá sa '
    + 'zadať aj neskôr pri profile.', 'The largest workpiece on axis A. The '
    + 'safe height of the torch while A turns is calculated from it (radius '
    + '+ clearance). Optional, can be given later with the profile.'],
  su8x_none: ['Žiadna ďalšia os. Otočnú os A alebo pomocné osi pridáš tak, '
    + 'že výstupu motora v kroku Doska priradíš úlohu.',
  'No extra axis. Add the rotary axis A or auxiliary axes by giving a '
    + 'motor output a job in the Board step.'],
  su8x_goto: ['Prejsť na výstupy motorov', 'Go to the motor outputs'],
  su8x_manual: ['Os A a pomocné osi sa v tejto verzii hýbu len ručne '
    + '(Prevádzka). Program ich zatiaľ neriadi.', 'The axis A and auxiliary '
    + 'axes are moved by hand only in this version (Operation). A program '
    + 'does not drive them yet.'],
  v_auxname: ['Pomocná os %axis%: zadaj názov osi.', 'Auxiliary axis %axis%: enter a name.'],
  v_auxdup: ['Pomocná os %axis%: názov sa už používa, zvoľ iný.', 'Auxiliary axis %axis%: the name is taken, choose another.'],
  v_pair: ['Os %axis%: druhý motor je zadaný bez prvého.', 'Axis %axis%: a second motor without the first one.'],
  v_sensorless_aux: ['Os %axis%: bezsenzorové referovanie osi A a pomocných osí nie je podporované.', 'Axis %axis%: sensorless homing of A and auxiliary axes is not supported.'],
  v_ws_default: ['Pracovná plocha ostala na predvolenej hodnote (2700 × 1300 mm, Z 280 mm). Skontroluj, či to je rozmer tvojho stola.', 'The work area is still the default (2700 × 1300 mm, Z 280 mm). Check that it is the size of your table.'],
  su10_sim: ['Toto je simulácia: uloženie configu skutočnej dosky by '
    + 'prepísalo simulovaný stroj. Namiesto toho môžeš „Použiť v '
    + 'simulácii“: prevezme osi, rozmery a os A do simulovaného configu '
    + '(záloha sa urobí, nič sa nezapíše na dosku).',
  'This is a simulation: saving the config of a real board would overwrite '
    + 'the simulated machine. Use "Use in the simulation" instead: it takes '
    + 'over the axes, the sizes and axis A into the simulated config (a '
    + 'backup is made, nothing is written to a board).'],
  su10_use_sim: ['Použiť v simulácii', 'Use in the simulation'],
  su10_sim_confirm: ['Prepíšem v simulovanom stroji rozmery X, Y, Z a '
    + 'pridám osi z tohto sprievodcu. Predošlý config sa zálohuje.',
  'I will change the X, Y, Z sizes of the simulated machine and add the '
    + 'axes of this wizard. The previous config is backed up.'],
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
