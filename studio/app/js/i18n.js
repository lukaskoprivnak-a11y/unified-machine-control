// Unimo Studio: translations (SK / EN)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Every text of the interface comes from here. Elements carry
// data-i18n="key" (text) or data-i18n-aria="key" (aria-label).
import * as settings from './settings.js';
import { SETUP } from './i18n-setup.js';
import { CUT } from './i18n-cut.js';
import { CAM } from './i18n-cam.js';
import { STEP } from './i18n-step.js';
import { BURN } from './i18n-burn.js';
import { PLAN } from './i18n-plan.js';
import { LAY } from './i18n-lay.js';
import { AXES } from './i18n-axes.js';
import { HIST } from './i18n-history.js';
import { RESUME } from './i18n-resume.js';
import { START } from './i18n-start.js';
import { COST } from './i18n-cost.js';
import { OFFER } from './i18n-offer.js';
import { MACHINE } from './i18n-machine.js';

const T = {
  // Header and states
  connected: ['Pripojené', 'Connected'],
  disconnected: ['Odpojené', 'Disconnected'],
  coords: ['Súradnice', 'Coordinates'],
  estop: ['E-STOP', 'E-STOP'],
  st_ready: ['PRIPRAVENÝ', 'READY'],
  st_run: ['BEŽÍ', 'RUNNING'],
  st_hold: ['ZASTAVUJE', 'STOPPING'],
  st_held: ['POZASTAVENÝ', 'PAUSED'],
  st_stopping: ['STOP…', 'STOP…'],
  st_jog: ['RUČNÝ POSUN', 'JOGGING'],
  st_idle: ['PRIPRAVENÝ', 'READY'],
  st_estop: ['E-STOP', 'E-STOP'],
  st_alarm: ['ALARM', 'ALARM'],
  st_needs_homing: ['TREBA REFEROVAŤ', 'HOMING NEEDED'],
  st_offline: ['BEZ SPOJENIA', 'OFFLINE'],
  conn_server_down: ['Server Unimo ({host}) neodpovedá už {s} s – skúšam sa '
    + 'pripojiť znova. Ovládanie je vypnuté. Ak to trvá: je zariadenie na '
    + 'tej istej sieti a je riadiaca jednotka stroja zapnutá?', 'The Unimo server ({host}) has not '
    + 'answered for {s} s – reconnecting. Controls are disabled. If it '
    + 'lasts: is this device on the same network and is the control unit '
    + 'of the machine switched on?'],
  conn_lost: ['Spojenie so serverom sa stratilo.',
    'The connection to the server was lost.'],
  conn_server_short: ['Server Unimo nie je pripojený – počkaj na '
    + 'spojenie (pruh hore).', 'The Unimo server is not connected – wait '
    + 'for the connection (banner on top).'],
  conn_core_down: ['Server odpovedá, ale jadro / most k doske nie je '
    + 'pripojené – štartuje alebo nebeží. Ovládanie stroja je vypnuté.',
  'The server answers but the core / bridge to the board is not '
    + 'connected – starting or not running. Machine controls are '
    + 'disabled.'],
  conn_board_down: ['Doska FluidNC ({host}) nie je dostupná – most sa '
    + 'pripája znova každé 2 s. Skontroluj napájanie a WiFi dosky. '
    + 'Ovládanie stroja je vypnuté.', 'The FluidNC board ({host}) is '
    + 'not reachable – the bridge reconnects every 2 s. Check the power '
    + 'and WiFi of the board. Machine controls are disabled.'],
  conn_retry: ['Skúsiť hneď', 'Retry now'],
  acc_loading: ['Stav prihlásenia sa ešte načítava – skús o chvíľu.',
                'The login state is still loading – try again shortly.'],
  upd_admin: ['Aktualizácie môže spúšťať iba Správca – prihlás sa PINom '
    + '(tlačidlo s rolou vpravo hore).', 'Only an administrator can run '
    + 'updates – log in with a PIN (role button top right).'],
  st_startup: ['ŠTARTUJE', 'STARTING'],
  alarm_restart: ['Reštartovať riadenie', 'Restart the controller'],
  estop_text: ['Núdzové zastavenie: stroj stojí, horák je vypnutý',
    'Emergency stop: the machine stands still, the torch is off'],
  estop_text_any: ['Núdzové zastavenie: stroj stojí, výstupy sú vypnuté',
    'Emergency stop: the machine stands still, the outputs are off'],
  estop_steps: ['Ako ďalej: 1. Odstráň príčinu a skontroluj stroj. '
    + '2. Uvoľni tlačidlo E-STOP na stroji, ak je stlačené. '
    + '3. Ťukni na „Reštartovať riadenie“. 4. Zreferuj stroj. '
    + '5. V lište „Program bol prerušený“ ťukni na „Pokračovať…“.',
    'What next: 1. Remove the cause and check the machine. '
    + '2. Release the E-STOP button of the machine if it is pressed. '
    + '3. Tap “Restart the controller”. 4. Home the machine. '
    + '5. Tap “Resume…” in the bar “The program was interrupted”.'],
  board: ['doska', 'board'],
  why_limit: ['Stroj narazil na koncový spínač.',
    'The machine hit a limit switch.'],
  why_link: ['Stratilo sa spojenie s riadiacou doskou.',
    'The connection to the control board was lost.'],
  alarm_home: ['Referovať (G28)', 'Home (G28)'],
  alarm_not_homed: ['Stroj nie je zreferovaný.', 'Machine is not homed.'],
  st_unhomed: ['NEREFEROVANÉ', 'NOT HOMED'],
  unhomed_manual: ['NEREFEROVANÉ – poloha nastavená ručne. Mäkké limity '
    + 'sa počítajú od polohy pri zapnutí dosky, pred zapnutím posuň portál '
    + 'do rohu referovania.', 'NOT HOMED – position set by hand. Soft '
    + 'limits count from the position at board power-on; move the gantry '
    + 'to the homing corner before switching on.'],
  home_blocked_sw: ['Referovať sa nedá: os {axes} nemá zapojený koncový '
    + 'spínač.', 'Homing is not possible: axis {axes} has no limit switch '
    + 'wired.'],
  home_blocked_cycle: ['Referovať sa nedá: homing cykly sú v configu '
    + 'vypnuté.', 'Homing is not possible: the homing cycles are off in the '
    + 'config.'],
  // Positions
  pos_work: ['Poloha', 'Position'],
  pos_machine: ['Stroj', 'Machine'],
  zero: ['Nula', 'Zero'],
  set_axis: ['Zadať hodnotu osi', 'Enter axis value'],
  home: ['Domov (G28)', 'Home (G28)'],
  zero_all: ['Nula všetko', 'Zero all'],
  goto_zero: ['Ísť na X0 Y0', 'Go to X0 Y0'],
  touch_plasma: ['Dotyk materiálu', 'Touch off'],
  touch_mill: ['Sonda Z', 'Probe Z'],
  touch_printer: ['Kalibrácia podložky', 'Bed calibration'],
  keypad_title: ['Nastaviť polohu osi', 'Set axis position'],
  cancel: ['Zrušiť', 'Cancel'],
  confirm: ['Potvrdiť', 'Confirm'],
  backspace: ['Zmazať znak', 'Delete character'],
  // Preview and job
  no_file: ['Žiadny program', 'No program'],
  view_top: ['Zhora', 'Top'],
  follow_tool: ['Sledovať horák', 'Follow torch'],
  follow_tool_gen: ['Sledovať nástroj', 'Follow tool'],
  fullscreen: ['Celá obrazovka', 'Full screen'],
  zoom_in: ['Priblížiť', 'Zoom in'],
  zoom_out: ['Oddialiť', 'Zoom out'],
  zoom_fit: ['Prispôsobiť', 'Fit'],
  elapsed: ['uplynulo', 'elapsed'],
  remaining: ['zostáva', 'remaining'],
  part: ['Diel', 'Part'],
  progress: ['Priebeh', 'Progress'],
  parts_count: ['dielov', 'parts'],
  cut_len: ['rez', 'cut'],
  ring_arc: ['oblúk', 'arc'],
  ring_job: ['program', 'job'],
  start: ['ŠTART', 'START'],
  pause: ['POZASTAVIŤ', 'PAUSE'],
  resume: ['POKRAČOVAŤ', 'RESUME'],
  stop: ['STOP', 'STOP'],
  // Jog and overrides
  jog: ['Ručný posun', 'Jog'],
  jog_fast: ['Rýchlo', 'Fast'],
  jog_cont: ['Plynulo', 'Continuous'],
  feed_ovr: ['Korekcia posuvu', 'Feed override'],
  rapid_ovr: ['Rýchloposuv', 'Rapids'],
  feed_down: ['Znížiť posuv', 'Decrease feed'],
  feed_up: ['Zvýšiť posuv', 'Increase feed'],
  // Machine panels
  tool_plasma: ['Plazma', 'Plasma'],
  tool_printer: ['Teploty a tlač', 'Temperatures'],
  tool_arm: ['Kĺby', 'Joints'],
  tool_mill: ['Vreteno a chladenie', 'Spindle and coolant'],
  ml_spindle: ['Vreteno', 'Spindle'],
  ml_rpm: ['Otáčky skut. / žiad.', 'Speed actual / set'],
  ml_rpm_set: ['Otáčky vretena (ot/min)', 'Spindle speed (rpm)'],
  ml_rpm_range: ['Otáčky mimo rozsahu, max.', 'Speed out of range, max.'],
  ml_ph_off: ['stojí', 'stopped'],
  ml_ph_spin_up: ['rozbieha sa', 'spinning up'],
  ml_ph_at_speed: ['na otáčkach', 'at speed'],
  ml_ph_spin_down: ['dobieha', 'spinning down'],
  ml_tool: ['Nástroj', 'Tool'],
  ml_no_tool: ['bez nástroja', 'no tool'],
  ml_cw: ['Vreteno vpravo M3', 'Spindle CW M3'],
  ml_ccw: ['Vreteno vľavo M4', 'Spindle CCW M4'],
  ml_stop: ['Zastaviť vreteno M5', 'Stop spindle M5'],
  ml_cw_s: ['M3 vpravo', 'M3 CW'],
  ml_ccw_s: ['M4 vľavo', 'M4 CCW'],
  ml_stop_s: ['M5 stop', 'M5 stop'],
  ml_ovr: ['korekcia otáčok', 'speed override'],
  ml_ovr_down: ['Znížiť otáčky', 'Decrease speed'],
  ml_ovr_up: ['Zvýšiť otáčky', 'Increase speed'],
  ml_mist: ['Hmla', 'Mist'],
  ml_flood: ['Chladenie', 'Flood'],
  ml_tc_insert: ['Výmena nástroja: vlož', 'Tool change: insert'],
  ml_tc_press: ['Potom stlač Pokračovať alebo tlačidlo Štart.',
                'Then press Continue or the Start button.'],
  ml_tc_resume: ['Nástroj vložený – pokračovať', 'Tool inserted – continue'],
  ml_tools: ['Tabuľka nástrojov', 'Tool table'],
  ml_add: ['Pridať', 'Add'],
  ml_state: ['Stav', 'State'],
  ml_pick: ['Vyber nástroj zo zoznamu alebo pridaj nový.',
            'Pick a tool from the list or add a new one.'],
  ml_name: ['Názov nástroja', 'Tool name'],
  ml_unnamed: ['bez názvu', 'unnamed'],
  ml_empty: ['Tabuľka nástrojov je prázdna.', 'The tool table is empty.'],
  ml_in_spindle: ['vo vretene', 'in spindle'],
  ml_f_tool: ['Číslo', 'Number'],
  ml_f_diameter: ['Priemer', 'Diameter'],
  ml_f_length: ['Dĺžka', 'Length'],
  ml_offset: ['Dĺžková korekcia', 'Length offset'],
  ml_offset_none: ['vypnutá (G49)', 'off (G49)'],
  ml_reference: ['Referencia', 'Reference'],
  ml_ref_none: ['nezmeraná', 'not measured'],
  ml_last_measure: ['Posledné meranie', 'Last measurement'],
  ml_load: ['Vložiť (M6)', 'Load (M6)'],
  ml_measure: ['Zmerať', 'Measure'],
  ml_measure_ref: ['Zmerať referenciu', 'Measure reference'],
  ml_load_first: ['Najprv vlož nástroj do vretena (M6).',
                  'Load the tool into the spindle first (M6).'],
  ml_confirm_delete: ['Zmazať nástroj', 'Delete tool'],
  ml_confirm_load: ['Stroj zastaví vreteno, prejde na miesto výmeny a '
    + 'počká na vloženie nástroja. Vložiť', 'The machine stops the '
    + 'spindle, moves to the change position and waits for the tool. '
    + 'Load'],
  ml_confirm_measure: ['Stroj prejde k dotykovému snímaču a zmeria '
    + 'nástroj. Pokračovať?', 'The machine moves to the tool setter and '
    + 'measures the tool. Continue?'],
  ml_confirm_ref: ['Stroj zmeria nástroj ako referenciu (dĺžka 0). '
    + 'Dĺžky ostatných nástrojov sa merajú voči nemu. Pokračovať?',
    'The machine measures the tool as the reference (length 0). Other '
    + 'tools are measured against it. Continue?'],
  ml_note: ['Dĺžka je rozdiel oproti referenčnému nástroju. Pri '
    + 'dĺžkových korekciách nastav nulu Z obrobku s nástrojom, ktorý je '
    + 'zmeraný.', 'The length is the difference to the reference tool. '
    + 'With length offsets set the work Z zero with a measured tool.'],
  torch: ['Horák', 'Torch'],
  torch_on: ['ZAPNUTÝ', 'ON'],
  torch_off: ['vypnutý', 'off'],
  arc_ok: ['Arc OK', 'Arc OK'],
  yes: ['ÁNO', 'YES'],
  no: ['nie', 'no'],
  arc_voltage: ['Napätie oblúka', 'Arc voltage'],
  thc: ['THC', 'THC'],
  thc_none: ['nie je', 'n/a'],
  phase: ['Fáza', 'Phase'],
  pierces: ['Prepálenia', 'Pierces'],
  ph_off: ['vypnutý', 'off'],
  ph_igniting: ['zapaľuje', 'igniting'],
  ph_piercing: ['prepaľuje', 'piercing'],
  ph_cutting: ['rez', 'cutting'],
  ph_held: ['pozastavený', 'held'],
  material: ['Materiál', 'Material'],
  material_none: ['nevybraný', 'none'],
  nozzle: ['Tryska', 'Nozzle'],
  nozzle_t0: ['Tryska T0', 'Nozzle T0'],
  nozzle_t1: ['Tryska T1', 'Nozzle T1'],
  bed: ['Podložka', 'Bed'],
  fan: ['Ventilátor', 'Fan'],
  filament: ['Filament', 'Filament'],
  fil_ready: ['pripravený', 'ready'],
  fil_cold: ['tryska studená', 'nozzle cold'],
  fil_extrude: ['Vysunúť 10 mm', 'Extrude 10 mm'],
  fil_retract: ['Zasunúť 10 mm', 'Retract 10 mm'],
  heat_off: ['Vypnúť ohrev', 'Heaters off'],
  heat_target: ['Cieľová teplota', 'Target temperature'],
  heat_range: ['Teplota mimo rozsahu, max.', 'Temperature out of range, '
               + 'max.'],
  touch_arm: ['Kalibrácia nástroja', 'Tool calibration'],
  arm_points: ['Body', 'Points'],
  arm_programs: ['Programy', 'Programs'],
  arm_later: ['Rameno (inverzná kinematika, TCP, body a programy) príde v '
    + 'míľniku 5.', 'The arm (inverse kinematics, TCP, points and programs) '
    + 'comes in milestone 5.'],
  // Tabs
  tab_run: ['Prevádzka', 'Operation'],
  tab_files: ['Súbory', 'Files'],
  tab_probe: ['Sondovanie', 'Probing'],
  tab_materials: ['Materiály', 'Materials'],
  tab_print: ['Tlač', 'Print'],
  tab_tools: ['Nástroje', 'Tools'],
  // 3D printer tab
  pr_temps: ['Teploty', 'Temperatures'],
  pr_graph: ['Graf teplôt za posledných 10 minút',
             'Temperature graph of the last 10 minutes'],
  pr_now: ['teraz', 'now'],
  pr_filament: ['Filament', 'Filament'],
  pr_state: ['Tryska', 'Nozzle'],
  pr_fil_yes: ['filament je', 'filament present'],
  pr_fil_no: ['bez filamentu', 'no filament'],
  pr_sensor_off: ['snímač vypnutý', 'sensor off'],
  pr_extrude: ['Vysunúť', 'Extrude'],
  pr_retract: ['Zasunúť', 'Retract'],
  pr_load: ['Zaviesť filament', 'Load filament'],
  pr_unload: ['Vybrať filament', 'Unload filament'],
  pr_fans: ['Ventilátory', 'Fans'],
  pr_part_fan: ['Chladenie výtlačku', 'Part cooling'],
  pr_auto: ['automaticky', 'automatic'],
  pr_flow_speed: ['Prietok a rýchlosť', 'Flow and speed'],
  pr_flow: ['prietok (M221)', 'flow (M221)'],
  pr_speed: ['rýchlosť (M220)', 'speed (M220)'],
  pr_pa: ['Pressure advance', 'Pressure advance'],
  pr_pa_range: ['Pressure advance musí byť 0 až 1 s.',
                'Pressure advance must be 0 to 1 s.'],
  pr_mesh: ['Mapa podložky (bed mesh)', 'Bed mesh'],
  pr_mesh_low: ['nižšie ako priemer', 'below average'],
  pr_mesh_high: ['vyššie ako priemer', 'above average'],
  pr_mesh_profile: ['Profil', 'Profile'],
  pr_mesh_range: ['rozptyl', 'range'],
  pr_mesh_none: ['Mapa nie je načítaná.', 'No mesh loaded.'],
  pr_mesh_cal: ['Zmerať mapu', 'Calibrate mesh'],
  pr_mesh_load: ['Načítať', 'Load'],
  pr_mesh_clear: ['Vypnúť mapu', 'Clear mesh'],
  pr_z_tilt: ['Vyrovnať os Z (Z tilt)', 'Level Z (Z tilt)'],
  pr_timelapse: ['Timelapse', 'Timelapse'],
  pr_tl_loading: ['Zisťujem…', 'Checking…'],
  pr_tl_missing: ['Doplnok timelapse nie je '
    + 'nainštalovaný. Po inštalácii sa tu zobrazí nastavenie a videá.',
    'The timelapse add-on is not installed. Its '
    + 'settings and videos appear here once it is.'],
  pr_tl_enabled: ['Snímať timelapse', 'Record timelapse'],
  pr_tl_layermacro: ['Po vrstvách', 'Per layer'],
  pr_tl_hyperlapse: ['Hyperlapse (čas)', 'Hyperlapse (time)'],
  pr_tl_autorender: ['Vytvoriť video po tlači', 'Render after the print'],
  pr_tl_render: ['Vytvoriť video teraz', 'Render video now'],
  pr_tl_rendering: ['Video sa vytvára…', 'Rendering the video…'],
  tab_console: ['Konzola', 'Console'],
  tab_settings: ['Nastavenie', 'Settings'],
  coming: ['Pripravuje sa v ďalšej časti.', 'Coming in a next part.'],
  console_ph: ['G-kód, napr. G0 X10', 'G-code, e.g. G0 X10'],
  send: ['Odoslať', 'Send'],
  // Settings: general
  set_general: ['Všeobecné', 'General'],
  set_lang: ['Jazyk', 'Language'],
  set_lang_h: ['Jazyk celého rozhrania', 'Language of the whole interface'],
  mt_h: ['Test motora', 'Motor test'],
  mt_row: ['Krátky pohyb jednej osi tam a späť (aj bez nájdenia nuly)', 'A short move of one axis there and back (also without homing)'],
  mtest_open: ['Otvoriť', 'Open'],
  mt_p: ['Posunie vybranú os o zadanú vzdialenosť a vráti ju späť. Použi na prvé vyskúšanie motora a drivera.', 'Moves the chosen axis by the given distance and back. Use it for the first try of a motor and its driver.'],
  mt_axis: ['Os (X, Y, Z)', 'Axis (X, Y, Z)'],
  mt_dist: ['Vzdialenosť (mm, max 50)', 'Distance (mm, max 50)'],
  mt_speed: ['Rýchlosť (mm/s, max 20)', 'Speed (mm/s, max 20)'],
  mt_warn: ['POZOR: stroj sa po stlačení fyzicky pohne. Skontroluj, že je dráha voľná, nik nie je pri pohyboch a hardvérový E-STOP je v dosahu a funguje.', 'WARNING: the machine physically moves when you press the button. Check that the path is clear, nobody is near the moving parts and the hardware E-STOP is within reach and works.'],
  mt_unhomed: ['Os nie je nájdená na nulu: pred pohybom sa jej aktuálna poloha iba vyhlási za platnú. Koncové polohy sa nehlídajú podľa skutočnosti.', 'The axis is not homed: its current position is only declared valid before the move. The real end positions are not monitored.'],
  mt_go: ['Pohnúť', 'Move'],
  mt_bad: ['Zadaj os X, Y alebo Z a kladnú vzdialenosť a rýchlosť.', 'Enter axis X, Y or Z and a positive distance and speed.'],
  mt_limit: ['Pohyb by presiahol koncovú polohu osi.', 'The move would exceed the axis limit.'],
  mt_not_ready: ['Stroj nie je pripravený.', 'The machine is not ready.'],
  mt_done: ['Test motora dokončený.', 'Motor test finished.'],
  set_reload: ['Obnoviť obrazovku', 'Reload the screen'],
  set_reload_h: ['Načíta rozhranie znova (po aktualizácii sa to deje samo, keď nič nebeží)',
    'Loads the interface again (after an update this happens by itself when nothing runs)'],
  set_reload_btn: ['Obnoviť', 'Reload'],
  new_version_wait: ['Je nová verzia rozhrania, obnoví sa po dokončení programu a zastavení stroja',
    'A new version of the interface is ready; it reloads when the program has ended and the machine stands'],
  set_theme: ['Vzhľad', 'Appearance'],
  set_theme_h: ['Tmavý neoslňuje pri pálení',
                'Dark does not dazzle while cutting'],
  theme_dark: ['Tmavý', 'Dark'],
  theme_light: ['Svetlý', 'Light'],
  set_size: ['Veľkosť ovládania', 'Control size'],
  set_size_h: ['Dotyková má väčšie tlačidlá', 'Touch has larger buttons'],
  size_touch: ['Dotyková', 'Touch'],
  size_compact: ['Kompaktná', 'Compact'],
  set_kbd: ['Klávesnica na obrazovke', 'On-screen keypad'],
  set_kbd_h: ['Vyskočí pri zadávaní hodnôt', 'Pops up when entering values'],
  kbd_auto: ['Automaticky', 'Auto'],
  kbd_always: ['Vždy', 'Always'],
  kbd_never: ['Nikdy', 'Never'],
  set_units: ['Jednotky', 'Units'],
  set_units_h: ['Zobrazenie dĺžok a rýchlostí', 'Lengths and speeds'],
  set_sleep: ['Zhasnúť obrazovku', 'Screen off after'],
  set_sleep_h: ['Počas behu programu nezhasne', 'Never while a job runs'],
  never: ['Nikdy', 'Never'],
  set_sound: ['Zvuky', 'Sounds'],
  set_sound_h: ['Pri dokončení a pri chybe', 'On finish and on error'],
  set_machine: ['Stroj', 'Machine'],
  set_plasma: ['Plazma', 'Plasma'],
  set_materials: ['Materiály', 'Materials'],
  set_network: ['Sieť', 'Network'],
  set_updates: ['Aktualizácie', 'Updates'],
  set_backups: ['Zálohy', 'Backups'],
  set_access: ['Prístup', 'Access'],
  set_about: ['O programe a licencie', 'About & licenses'],
  // About
  about_text: ['Nezávislý open-source riadiaci systém pre stroje. Nie je to '
    + 'oficiálny produkt ani projekt autorov Klippera, Moonrakeru ani '
    + 'Mainsailu.', 'An independent open-source machine control system. It '
    + 'is not an official product or project of the authors of Klipper, '
    + 'Moonraker or Mainsail.'],
  home_none_h: ['Domov nie je možný bez koncových spínačov', 'Homing needs limit switches'],
  home_none_cfg: ['V konfigurácii stroja sú koncové spínače vypnuté (endstops: no), lebo ešte nie sú namontované. Stroj preto nevie nájsť svoju nulu sám.',
    'Limit switches are switched off in the machine configuration (endstops: no) because they are not fitted yet. The machine cannot find its zero by itself.'],
  home_none_fail: ['Domov sa nepodaril: koncový spínač neodpovedal. Skontroluj, či je spínač namontovaný, zapojený a či sedí jeho pin a polarita v konfigurácii.',
    'Homing failed: the limit switch did not respond. Check that the switch is fitted, wired and that its pin and polarity in the configuration are right.'],
  home_none_set: ['Nastaviť aktuálnu pozíciu (SET_KINEMATIC_POSITION)', 'Set the current position (SET_KINEMATIC_POSITION)'],
  home_none_warn: ['Pozor: stroj bude veriť zadanej polohe, aj keď nie je pravdivá. Bez skutočnej referencie nemusia platiť limity stola a stroj môže naraziť na koniec dráhy. Použi iba pri ručnom nastavení.',
    'Warning: the machine will trust the position you enter even if it is wrong. Without a real reference the table limits may not hold and the machine can hit the end of travel. Use it only for manual setup.'],
  home_none_btn: ['Nastaviť pozíciu', 'Set position'],
  details: ['Podrobnosti', 'Details'],
  about_version: ['Verzia', 'Version'],
  about_created: ['Created by', 'Created by'],
  about_based_line: ['Based on Klipper and Moonraker, licensed under GNU GPL v3',
    'Based on Klipper and Moonraker, licensed under GNU GPL v3'],
  about_license: ['Licencia', 'License'],
  about_source: ['Zdrojový kód', 'Source code'],
  about_warranty: ['Bez záruky. Program je šírený v nádeji, že bude užitočný, '
    + 'ale BEZ AKEJKOĽVEK ZÁRUKY, aj bez implicitnej záruky PREDAJNOSTI '
    + 'alebo VHODNOSTI NA KONKRÉTNY ÚČEL (GNU GPL v3). Bezpečnosť stroja '
    + '(E-stop) musí byť zabezpečená hardvérovo.', 'No warranty. This '
    + 'program is distributed in the hope that it will be useful, but '
    + 'WITHOUT ANY WARRANTY; without even the implied warranty of '
    + 'MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE (GNU GPL v3). '
    + 'Machine safety (E-stop) must be provided in hardware.'],
  about_based: ['Postavené na', 'Built on'],
  about_fonts: ['Písma Inter a JetBrains Mono: SIL Open Font License 1.1',
                'Fonts Inter and JetBrains Mono: SIL Open Font License 1.1'],
  about_authors_k: ['Kevin O\'Connor a prispievatelia',
                    'Kevin O\'Connor and contributors'],
  about_authors_m: ['Eric Callahan a prispievatelia',
                    'Eric Callahan and contributors'],
  about_authors_ms: ['Mainsail Crew a prispievatelia',
                     'Mainsail Crew and contributors'],
  // Files
  files_search: ['Hľadať program…', 'Search programs…'],
  refresh: ['Obnoviť', 'Refresh'],
  upload: ['Nahrať', 'Upload'],
  file_name: ['Názov', 'Name'],
  file_modified: ['Zmenený', 'Modified'],
  file_size: ['Veľkosť', 'Size'],
  file_detail: ['Program', 'Program'],
  file_none: ['Vyber program zo zoznamu.', 'Select a program from the list.'],
  file_load: ['Načítať do prevádzky', 'Load for operation'],
  file_check: ['Skontrolovať', 'Check'],
  file_delete: ['Zmazať', 'Delete'],
  file_empty: ['Žiadne programy. Nahraj súbor .nc alebo .gcode.',
               'No programs. Upload an .nc or .gcode file.'],
  check_ok: ['Kontrola OK', 'Check OK'],
  check_err: ['Kontrola našla chyby', 'Check found errors'],
  check_cut: ['Dĺžka rezu', 'Cut length'],
  check_pierces: ['Prepálení', 'Pierces'],
  check_time: ['Odhad času', 'Estimated time'],
  check_size: ['Rozmer', 'Size'],
  confirm_delete: ['Zmazať program', 'Delete program'],
  uploaded: ['Nahrané', 'Uploaded'],
  busy_job: ['Počas behu programu sa to nedá.', 'Not possible while a job '
             + 'runs.'],
  // Probing
  probe_cycles: ['Cykly sondovania', 'Probing cycles'],
  probe_params: ['Parametre', 'Parameters'],
  probe_last: ['Posledné meranie', 'Last measurement'],
  pc_touch: ['Dotyk materiálu', 'Touch off'],
  pc_touch_h: ['Horák ide pomaly dole, kým plávajúca hlava nenarazí na '
    + 'plech. Tam nastaví Z0 a zdvihne sa na výšku prepálenia.', 'The torch '
    + 'moves down slowly until the floating head touches the sheet, sets Z0 '
    + 'there and rises to the pierce height.'],
  pc_level: ['Dorovnanie plechu', 'Sheet alignment'],
  pc_level_h: ['Zmeria natočenie plechu a otočí program podľa neho. '
    + 'Pripravuje sa.', 'Measures the sheet rotation and rotates the program '
    + 'to match. Coming later.'],
  pc_plate: ['Z doštičkou', 'Z with plate'],
  pc_plate_h: ['Polož doštičku na obrobok pod nástroj. Nástroj ide dole po '
    + 'dotyk, Z0 = povrch pod doštičkou (odráta hrúbku), potom odskočí.',
    'Put the plate on the work under the tool. The tool goes down to the '
    + 'contact, Z0 = surface below the plate (minus its thickness), then '
    + 'retracts.'],
  pc_edge: ['Hrana', 'Edge'],
  pc_edge_h: ['Hrot ide v smere {d} k hrane obrobku. Po dotyku nastaví '
    + 'nulu {a} presne na hranu (pripočíta polomer hrotu) a odskočí.',
    'The tip moves {d} towards the edge of the work. On contact it sets '
    + 'the {a} zero exactly on the edge (adds the tip radius) and '
    + 'retracts.'],
  probe_none: ['Pre tento typ stroja nie sú cykly sondovania.',
               'No probing cycles for this machine type.'],
  pp_thickness: ['Hrúbka doštičky', 'Plate thickness'],
  pp_diameter: ['Priemer hrotu', 'Tip diameter'],
  pp_distance: ['Max. dráha', 'Max. travel'],
  pp_feed: ['Posuv sondy', 'Probe feed'],
  pp_retract: ['Odskok', 'Retract'],
  pr_no_probe: ['V konfigurácii stroja nie je sonda (sekcia [cnc_probe]). '
    + 'Doplň ju v Nastaveniach a reštartuj jadro.', 'The machine '
    + 'configuration has no probe (section [cnc_probe]). Add it in Settings '
    + 'and restart the core.'],
  pr_unverified: ['Vstup sondy ešte nie je overený, preto sa sondovanie '
    + 'nespustí. Odpojený alebo zle zapojený snímač by hlavu nezastavil. '
    + 'Over ho raz v karte Sondovanie, nič sa pri tom nehýbe.',
  'The probe input is not verified yet, so probing does not start. A '
    + 'disconnected or wrongly wired switch would not stop the head. Verify '
    + 'it once in the Probing tab, nothing moves.'],
  pv_open: ['Overiť vstup', 'Verify the input'],
  pv_title: ['Overenie vstupu sondy', 'Verify the probe input'],
  pv_note: ['Stroj sa nehýbe. Stlač snímač rukou (alebo sa hrotom dotkni '
    + 'plechu) a potom ho uvoľni.', 'The machine does not move. Press the '
    + 'switch by hand (or touch the sheet) and release it.'],
  pv_step0: ['1/3 Uvoľni snímač, musí byť bez dotyku.',
    '1/3 Release the switch, there must be no contact.'],
  pv_step1: ['2/3 Teraz snímač stlač a podrž.',
    '2/3 Now press the switch and hold it.'],
  pv_step2: ['3/3 Dotyk funguje. Snímač uvoľni.',
    '3/3 The contact works. Release the switch.'],
  pv_step3: ['Vstup sondy je overený.', 'The probe input is verified.'],
  pv_now: ['Stav vstupu:', 'Input state:'],
  pv_sim: ['Stlačiť snímač (simulácia)', 'Press the switch (simulation)'],
  pr_code: ['Príkaz', 'Command'],
  pr_result: ['Výsledok', 'Result'],
  pr_contact: ['dotyk', 'contact'],
  pr_none: ['bez dotyku', 'no contact'],
  pr_work: ['Pracovná poloha', 'Work position'],
  pr_count: ['Počet meraní', 'Measurements'],
  sim: ['Simulácia', 'Simulation'],
  sim_probe: ['Simulovať dotyk po 1 s', 'Simulate contact after 1 s'],
  sim_probe_h: ['Bez skutočnej sondy: dotyk sa zopne 1 s po štarte cyklu.',
                'Without a real probe: contact closes 1 s after the cycle '
                + 'starts.'],
  set_value: ['Zadať hodnotu', 'Enter value'],
  // Materials
  mat_library: ['Knižnica materiálov', 'Material library'],
  mat_add: ['Pridať', 'Add'],
  mat_pick: ['Vyber materiál zo zoznamu alebo pridaj nový.',
             'Pick a material from the list or add a new one.'],
  mat_name: ['Názov materiálu', 'Material name'],
  mat_new: ['Nový materiál', 'New material'],
  mat_use: ['Použiť pre pálenie', 'Use for cutting'],
  mat_active: ['použitý', 'in use'],
  mat_applied: ['Materiál nastavený', 'Material set'],
  mat_confirm_delete: ['Zmazať materiál', 'Delete material'],
  mat_note: ['Výšky a oneskorenie prepálenia sa pošlú do horáka. Posuv a '
    + 'prúd sú pre CAM a obsluhu (posuv určuje program, prúd zdroj). '
    + 'Tlak vzduchu nastavíš na zdroji.', 'Heights and pierce delay are '
    + 'sent to the torch. Feed and current are for the CAM and the operator '
    + '(the program sets the feed, the source the current). Set the air '
    + 'pressure on the source.'],
  mf_thickness: ['Hrúbka', 'Thickness'],
  mf_feed: ['Posuv', 'Feed'],
  mf_amps: ['Prúd', 'Current'],
  mf_pierce_height: ['Výška prepálenia', 'Pierce height'],
  mf_pierce_delay: ['Oneskorenie prepálenia', 'Pierce delay'],
  mf_cut_height: ['Výška rezu', 'Cut height'],
  mf_arc_voltage: ['Napätie oblúka', 'Arc voltage'],
  mf_kerf: ['Šírka rezu', 'Kerf'],
  mf_touch_speed: ['Rýchlosť dotyku', 'Touch speed'],
  mf_safe_height: ['Bezpečná výška', 'Safe height'],
  mf_switch_travel: ['Dráha spínača', 'Switch travel'],
  save: ['Uložiť', 'Save'],
  saved: ['Uložené', 'Saved'],
  // Settings: machine, plasma, network, access
  set_machine_note: ['Hodnoty sú z konfigurácie stroja (machine.cfg). '
    + 'Upraviť ju môže Správca tu alebo v Nastavenie → Konfigurácia.',
  'Values come from the machine configuration (machine.cfg). The Admin '
    + 'can edit it here or in Settings → Configuration.'],
  sm_type: ['Typ stroja', 'Machine type'],
  sm_kin: ['Kinematika', 'Kinematics'],
  sm_travel: ['Pracovný priestor', 'Work area'],
  sm_vel: ['Max. rýchlosť', 'Max. velocity'],
  sm_accel: ['Max. zrýchlenie', 'Max. acceleration'],
  sm_axes: ['Zreferované osi', 'Homed axes'],
  sm_state: ['Stav jadra', 'Core state'],
  type_plasma: ['plazma', 'plasma'],
  type_mill: ['fréza', 'mill'],
  type_laser: ['laser', 'laser'],
  type_printer: ['3D tlačiareň', '3D printer'],
  type_arm: ['robotické rameno', 'robot arm'],
  set_plasma_fnc: ['FluidNC horák iba zapína a vypína (M3/M5). Výšky a '
    + 'časy prepichnutia sú v programe; Arc OK a THC sú iba s Unimo jadrom.',
    'FluidNC only switches the torch (M3/M5). Pierce heights and delays '
    + 'are in the program; Arc OK and THC need the Unimo core.'],
  core_only: ['iba Unimo jadro', 'Unimo core only'],
  ft_yes: ['áno', 'yes'],
  fnc_note: ['Stroj riadi doska FluidNC cez most Unimo. Program beží z '
    + 'pamäte dosky, takže výpadok WiFi rez nezastaví. E-STOP je '
    + 'hardvérový na doske.', 'A FluidNC board drives the machine through '
    + 'the Unimo bridge. The program runs from the memory of the board, so '
    + 'a WiFi loss does not stop the cut. The E-STOP is hardware on the '
    + 'board.'],
  fnc_backend: ['Riadenie', 'Controller'],
  fnc_link: ['Spojenie', 'Link'],
  fnc_state: ['Stav dosky', 'Board state'],
  fnc_config: ['Konfigurácia dosky', 'Board configuration'],
  fnc_features: ['Funkcie s FluidNC', 'Features with FluidNC'],
  ft_motion: ['Poloha, referovanie, jog, hold, korekcie, G54–G59',
              'Position, homing, jog, hold, overrides, G54–G59'],
  ft_probe: ['Sondovanie G38.2, dotyk plazmy', 'Probing G38.2, plasma touch'],
  ft_program: ['Beh programu z pamäte dosky', 'Program run from the board'],
  ft_check: ['Kontrola programu (rozsah, kódy)',
             'Program check (travel, codes)'],
  ft_torch: ['Horák M3/M5', 'Torch M3/M5'],
  ft_arc_ok: ['Čakanie na Arc OK, strata oblúka', 'Wait for Arc OK, arc loss'],
  ft_thc: ['THC (výška podľa napätia)', 'THC (height by voltage)'],
  ft_sheet_map: ['Mapa plechu', 'Sheet map'],
  ft_profile_split: ['Delenie dlhých profilov', 'Long profile splitting'],
  ft_materials: ['Materiál nastaví horák', 'Material sets the torch'],
  ft_tools: ['Tabuľka nástrojov', 'Tool table'],
  ft_config: ['Úprava konfigurácie (Správca)', 'Config editing (admin)'],
  mat_fnc: ['S FluidNC sa materiál do horáka nenastavuje: výšky a časy '
    + 'prepichnutia musia byť v programe (postprocesor). Tabuľka slúži ako '
    + 'prehľad.', 'With FluidNC the material is not sent to the torch: '
    + 'pierce heights and delays must be in the program (post processor). '
    + 'The table is for reference.'],
  cfg_fnc_note: ['config.yaml dosky FluidNC. Pred každým uložením sa '
    + 'pôvodný súbor zálohuje do config/fluidnc_backups. Doska ho použije '
    + 'až po reštarte.', 'config.yaml of the FluidNC board. Before every '
    + 'save the old file is backed up to config/fluidnc_backups. The board '
    + 'uses it after a restart.'],
  cfg_fnc_hint: ['FluidNC config.yaml – zmena sa prejaví po reštarte dosky.',
                 'FluidNC config.yaml – takes effect after a board restart.'],
  cfg_fnc_confirm: ['Uložiť {f} do dosky FluidNC? Pôvodný súbor sa '
    + 'zálohuje. Doska ho načíta až po reštarte (vypni a zapni ju, keď '
    + 'stroj stojí).', 'Save {f} to the FluidNC board? The old file is '
    + 'backed up. The board reads it after a restart (power-cycle it '
    + 'while the machine is stopped).'],
  cfg_fnc_saved: ['Uložené do FluidNC, záloha {b}. Platí po reštarte dosky.',
                  'Saved to FluidNC, backup {b}. Active after a board '
                  + 'restart.'],
  cfg_y_tab: ['Tabulátor – YAML potrebuje medzery', 'Tab – YAML needs '
    + 'spaces'],
  cfg_y_indent: ['Odsadenie musí byť po dvoch medzerách', 'Indent by two '
    + 'spaces'],
  cfg_y_deeper: ['Odsadené viac, ale riadok vyššie nie je skupina',
                 'Indented, but the line above is not a group'],
  cfg_y_syntax: ['Očakáva sa „kľúč: hodnota“', 'Expected "key: value"'],
  cfg_y_axes: ['Chýba sekcia axes:', 'The axes: section is missing'],
  set_plasma_note: ['Hodnoty horáka nastaví výber materiálu.',
                    'The torch values are set by the material selection.'],
  sp_arc_timeout: ['Čakanie na Arc OK', 'Arc OK timeout'],
  sp_cut_feed: ['Posuv na výšku rezu', 'Feed to cut height'],
  sp_thc_later: ['nie je (ďalší míľnik)', 'n/a (later milestone)'],
  sp_lost: ['Strata oblúka', 'Arc losses'],
  sp_cycle: ['Cyklus prepálenia', 'Pierce cycle'],
  sp_cycle_touch: ['s dotykom plávajúcej hlavy', 'with floating head touch'],
  sp_cycle_simple: ['bez dotyku (pevné výšky)', 'without touch (fixed heights)'],
  sp_safe: ['Bezpečná výška', 'Safe height'],
  sp_touch_speed: ['Rýchlosť dotyku', 'Touch speed'],
  sp_switch: ['Dráha spínača', 'Switch travel'],
  sp_skip: ['Preskočiť dotyk bližšie ako', 'Skip the touch closer than'],
  sp_touches: ['Dotyky / preskočené', 'Touches / skipped'],
  cy_safe: ['bezpečná výška', 'safe height'],
  cy_touch: ['dotyk', 'touch'],
  cy_pierce_height: ['výška prepálenia', 'pierce height'],
  cy_ignite: ['zapaľuje', 'igniting'],
  ph_retry: ['čaká na ďalší pokus', 'waiting for the next try'],
  cy_cut_height: ['výška rezu', 'cut height'],
  cy_cutting: ['rez', 'cutting'],
  sn_host: ['Názov stroja v sieti', 'Host name'],
  sn_ip: ['IP adresy', 'IP addresses'],
  sn_api: ['Adresa rozhrania', 'Interface address'],
  sn_note: ['Sieť (Wi-Fi, pevná IP) sa nastavuje v systéme počítača '
    + 'stroja.', 'The network (Wi-Fi, static IP) is set in the operating '
    + 'system of the machine computer.'],
  sa_lock: ['Zámok počas pálenia', 'Lock while cutting'],
  sa_prof_h: ['Profily na skutočnom stroji', 'Profiles on a real machine'],
  sa_prof_sim: ['Toto je simulácia (simulovaná MCU): profily sa pália bez '
    + 'povolenia.', 'This is a simulation (simulated MCU): profiles burn '
    + 'without a permission.'],
  sa_prof_real: ['Skutočný stroj: obe povolenia sú predvolene vypnuté a '
    + 'server bez nich program profilu nespustí.', 'Real machine: both '
    + 'permissions are off by default and the server does not start a '
    + 'profile program without them.'],
  sa_prof_dry: ['Povoliť suchý beh profilov', 'Allow dry run of profiles'],
  sa_prof_dry_h: ['Program prejde dráhu, horák je vypnutý (server ho '
    + 'zablokuje).', 'The program runs the path, the torch is off (the '
    + 'server blocks it).'],
  sa_prof_burn: ['Povoliť pálenie profilov', 'Allow burning of profiles'],
  sa_prof_burn_h: ['Samostatné povolenie: až po oživení stroja.',
    'A separate permission: only after the machine was commissioned.'],
  sa_prof_burn_q: ['Povoliť skutočné pálenie profilov? Horák sa zapne a os '
    + 'A sa bude otáčať pri pohybe X, Y, Z.', 'Allow real burning of '
    + 'profiles? The torch will fire while A turns with X, Y, Z.'],
  sa_lock_h: ['Počas behu programu iba ŠTART/POZASTAVIŤ/STOP a korekcie',
              'While a job runs only START/PAUSE/STOP and overrides'],
  sa_current: ['Tento panel', 'This panel'],
  role_operator: ['Operátor', 'Operator'],
  role_admin: ['Správca', 'Admin'],
  login: ['Prihlásiť', 'Log in'],
  logout: ['Odhlásiť', 'Log out'],
  logged_in: ['Prihlásený', 'Logged in'],
  pw_title: ['Vypnutie systému', 'System power'],
  pw_shutdown: ['Vypnúť systém', 'Shut down'],
  pw_reboot: ['Reštartovať systém', 'Restart system'],
  pw_confirm_shutdown: ['Vypnúť celý systém? Horák sa vypne, motory sa '
    + 'odpoja a uloží sa stav. Potom môžeš vypnúť hlavný vypínač.',
    'Shut the whole system down? The torch is switched off, the motors '
    + 'are released and the state is saved. Then you can switch off the '
    + 'main switch.'],
  pw_confirm_reboot: ['Reštartovať celý systém? Trvá to asi minútu.',
    'Restart the whole system? It takes about a minute.'],
  pw_busy_job: ['Beží úloha alebo pohyb – najprv ju zastav.', 'A job or '
    + 'motion is running – stop it first.'],
  pw_no_helper: ['Chýba pomocník na vypnutie (spusti '
    + 'scripts/install-root-helper.sh na stroji).', 'The power helper is '
    + 'missing (run scripts/install-root-helper.sh on the machine).'],
  pw_sim_note: ['Simulácia: systém sa skutočne nevypne.', 'Simulation: '
    + 'the system is not really shut down.'],
  pw_unavailable: ['Server nemá ponuku vypnutia.', 'The server has no '
    + 'power menu.'],
  pw_slow: ['Trvá to dlhšie ako zvyčajne. Skontroluj, či je riadiaca '
    + 'jednotka stroja zapnutá.', 'This takes longer than usual. Check '
    + 'that the control unit of the machine is switched on.'],
  pw_simulated: ['SIMULÁCIA: všetky kroky prebehli, systém sa nevypol.',
    'SIMULATION: all steps ran, the system was not shut down.'],
  pw_going_down: ['Systém sa vypína…', 'The system is shutting down…'],
  pw_going_reboot: ['Systém sa reštartuje…', 'The system is restarting…'],
  pw_off: ['Systém je vypnutý, môžeš vypnúť hlavný vypínač.', 'The '
    + 'system is off, you can switch off the main switch.'],
  pw_off_h: ['Pred opätovným zapnutím chvíľu počkaj.', 'Wait a moment '
    + 'before switching on again.'],
  stay_logged_in: ['Zostať prihlásený na tomto zariadení', 'Stay logged in '
    + 'on this device'],
  login_to_edit: ['Na úpravu sa prihlás (PIN).', 'Log in to edit (PIN).'],
  login_first: ['Na toto sa treba prihlásiť (PIN).',
    'Log in to do this (PIN).'],
  login_tap_again: ['Prihlásený. Akciu spusti novým ťuknutím.',
    'Logged in. Tap again to start the action.'],
  mat_login_hint: ['Materiály môže upravovať a overovať len Správca. '
    + 'Na úpravu sa prihlás tlačidlom Prihlásiť (vpravo hore).', 'Only an '
    + 'admin may edit and verify materials. Log in with the Log in button '
    + '(top right) to edit.'],
  acc_stay_note: ['Toto zariadenie zostáva prihlásené (aj po obnovení '
    + 'stránky a reštarte systému), kým sa neodhlásiš.', 'This device '
    + 'stays logged in (also after a reload and a restart) until you log '
    + 'out.'],
  logged_out: ['Odhlásené', 'Logged out'],
  acc_open: ['bez ochrany', 'unprotected'],
  acc_setup: ['nastav Správcu', 'create an admin'],
  acc_note: ['Role kontroluje server (Unimo Link): operátor nezmení '
    + 'nastavenia ani priamym volaním API. E-STOP funguje vždy, aj bez '
    + 'prihlásenia. Prihlásenie platí, kým sa neodhlásiš.', 'Roles are '
    + 'checked by the server (Unimo Link): an operator cannot change the '
    + 'settings even by calling the API directly. E-STOP always works, '
    + 'also without logging in. An admin is logged out after inactivity.'],
  acc_not_installed: ['Server nemá ochranu rolí (studio_access) – každý '
    + 'má plný prístup. Nainštaluj ju skriptom '
    + 'install-link-components.sh.', 'The server has no role protection '
    + '(studio_access) – everybody has full access. Install it with '
    + 'install-link-components.sh.'],
  acc_setup_h: ['Zatiaľ nie je žiadny Správca, každý má plný prístup. '
    + 'Vytvor prvého Správcu s PIN-om – potom sa ochrana zapne.',
    'There is no admin yet, everybody has full access. Create the first '
    + 'admin with a PIN – then the protection turns on.'],
  acc_remaining: ['odhlásenie o', 'logout in'],
  acc_timeout: ['Správca bol odhlásený po nečinnosti', 'Admin logged out '
    + 'after inactivity'],
  acc_user_changed: ['Používateľ bol zmenený, prihlás sa znova',
    'The user was changed, log in again'],
  acc_users: ['Používatelia', 'Users'],
  acc_name: ['Meno', 'Name'],
  acc_name_need: ['Zadaj meno', 'Enter a name'],
  acc_add: ['Pridať', 'Add'],
  acc_pin_change: ['Zmeniť PIN', 'Change PIN'],
  acc_delete: ['Odstrániť', 'Delete'],
  acc_del_q: ['Odstrániť používateľa', 'Delete user'],
  acc_err: ['Chyba prístupu', 'Access error'],
  acc_audit: ['Záznam zmien', 'Change log'],
  acc_k_login: ['prihlásenie', 'login'],
  acc_k_login_failed: ['zlý PIN', 'wrong PIN'],
  acc_k_logout: ['odhlásenie', 'logout'],
  acc_k_refused: ['zamietnuté', 'refused'],
  acc_k_change: ['zmena', 'change'],
  acc_k_users: ['používatelia', 'users'],
  pin_enter: ['Zadaj PIN', 'Enter PIN'],
  pin_new: ['Nový PIN (4–8 číslic)', 'New PIN (4–8 digits)'],
  pin_wrong: ['Nesprávny PIN', 'Wrong PIN'],
  pin_short: ['PIN musí mať 4 až 8 číslic', 'The PIN needs 4 to 8 digits'],
  locked_cutting: ['Zamknuté počas pálenia', 'Locked while cutting'],
  no_right: ['Na toto treba prihlásiť Správcu (PIN).', 'This needs an '
    + 'admin login (PIN).'],
  set_materials_h: ['Knižnica materiálov je v záložke Materiály.',
                    'The material library is in the Materials tab.'],
  open_materials: ['Otvoriť materiály', 'Open materials'],
  // Updates and backups
  upd_note: ['Aktualizácie softvéru z GitHubu (vydania). Počas behu '
    + 'programu sa nedajú spustiť; pred každou sa urobí záloha a dá sa '
    + 'vrátiť na predchádzajúcu verziu.', 'Software updates from GitHub '
    + '(releases). They cannot run while a job runs; a backup is made '
    + 'before each and the previous version can be restored.'],
  upd_current_ver: ['Aktuálna verzia', 'Current version'],
  upd_available_ver: ['Dostupná verzia', 'Available version'],
  upd_test_tag: ['testovacia', 'test'],
  upd_notes: ['Čo je nové', 'What is new'],
  upd_prev_ver: ['Predošlá verzia', 'Previous version'],
  upd_back_btn: ['Vrátiť na predošlú verziu', 'Roll back to the previous version'],
  upd_testing_on: ['Zobrazujú sa aj testovacie verzie (-rc).', 'Test versions (-rc) are shown too.'],
  upd_prep: ['Pripravujem aktualizáciu…', 'Preparing the update…'],
  upd_prep_back: ['Pripravujem návrat…', 'Preparing the way back…'],
  upd_banner: ['Unimo sa aktualizuje, služby sa reštartujú. Obrazovka sa '
    + 'pripojí sama.', 'Unimo is being updated, the services are '
    + 'restarting. The screen reconnects by itself.'],
  upd_restarting: ['služby sa reštartujú', 'the services are restarting'],
  upd_dont_close: ['Nevypínaj stroj a neprepínaj stránku. Po dokončení sa Studio samo načíta znova.',
    'Do not switch the machine off. When finished Studio reloads by itself.'],
  upd_confirm_uni: ['Najprv sa urobí záloha, potom sa Unimo aktualizuje (jadro, API aj Studio) a služby sa reštartujú. Aktualizovať na',
    'A backup is made first, then Unimo (core, API and Studio) is updated and the services restart. Update to'],
  upd_confirm_back_uni: ['Služby sa reštartujú a vráti sa predošlá verzia aj konfig. Vrátiť na',
    'The services restart and the previous version and config come back. Roll back to'],
  set_testing: ['Testovacie verzie', 'Test versions'],
  set_testing_h: ['V aktualizáciách ponúkať aj kandidátov (-rc). Predvolene iba stabilné verzie.',
    'Offer release candidates (-rc) in updates. Stable versions only by default.'],
  upd_check: ['Skontrolovať aktualizácie', 'Check for updates'],
  upd_checking: ['Kontrolujem…', 'Checking…'],
  upd_found: ['Dostupná aktualizácia:', 'Update available:'],
  upd_all_current: ['Skontrolované – všetko je aktuálne.',
                    'Checked – everything is up to date.'],
  upd_failed: ['Chyba:', 'Error:'],
  upd_wait: ['Načítavam…', 'Loading…'],
  upd_retry: ['Skúsiť znova', 'Try again'],
  upd_no_comp: ['Server nemá súčasť na aktualizácie. Spusti raz na stroji '
    + 'tento príkaz (vypýta heslo):', 'The server has no update component. '
    + 'Run this command once on the machine (asks for the password):'],
  upd_ask: ['Spojenie vypadlo, zisťujem, či aktualizácia beží…',
    'The connection was lost, finding out whether the update runs…'],
  upd_not_started: ['Spojenie vypadlo ešte pred spustením. Aktualizácia sa '
    + 'nespustila a nič sa nezmenilo. Spusti ju znova.', 'The connection was '
    + 'lost before the start. The update did not start and nothing was '
    + 'changed. Start it again.'],
  upd_runs: ['Aktualizácia beží', 'The update is running'],
  upd_no_start: ['Práve beží aktualizácia. Program spusti po jej dokončení.',
    'An update is running. Start the program when it has finished.'],
  ver_diff: ['ŠTART je zablokovaný: časti Unima majú rôzne verzie ({v}). '
    + 'Dokonči aktualizáciu v Nastavenie → Aktualizácie.', 'START is '
    + 'blocked: the parts of Unimo have different versions ({v}). Finish '
    + 'the update in Settings → Updates.'],
  ver_old: ['staršia', 'older'],
  ver_fix: ['Zjednotiť na', 'Bring all to'],
  upd_do: ['Aktualizovať', 'Update'],
  upd_current: ['aktuálne', 'up to date'],
  upd_done: ['Aktualizované', 'Updated'],
  upd_back_done: ['Vrátené späť', 'Rolled back'],
  upd_fw: ['Firmvér dosky', 'Board firmware'],
  upd_fw_btn: ['Aktualizovať firmvér', 'Update firmware'],
  upd_close: ['Zavrieť hlásenie', 'Dismiss'],
  upd_helper_missing: ['Aktualizácia potrebuje jednorazovo nainštalovať pomocníka na root kroky (balíky, reštart služieb) a sudo pravidlo. Spusti raz na stroji tento príkaz (vypýta heslo); potom pôjdu aktualizácie z Unimo Studia bez hesla:',
    'The update needs a one-time install of the helper for root steps (packages, service restarts) and its sudo rule. Run this once on the machine (it asks for the password); after that updates from Unimo Studio need no password:'],
  upd_fw_nochg: ['kód dosky sa nemení', 'board code unchanged'],
  upd_fw_warn: ['Kód firmvéru dosky sa od posledného nahratia zmenil, doska potrebuje nový firmvér. Nič sa nenahrá samo: tlačidlo otvorí krok sprievodcu, kde pri stroji nastavíš BOOT0 + RESET a nahratie výslovne potvrdíš.',
    'The board firmware code changed since it was last written, the board needs a new firmware. Nothing is written by itself: the button opens the wizard step where, at the machine, you set BOOT0 + RESET and confirm the write explicitly.'],
  upd_fw_same: ['aktuálny', 'up to date'],
  upd_fw_diff: ['vyžaduje nový firmvér', 'needs new firmware'],
  upd_fw_note: ['Firmvér sa do dosky z rozhrania nikdy nenahráva – iba ručne '
    + 'pri stroji, po výslovnom potvrdení.', 'The firmware is never '
    + 'flashed from the interface – only by hand at the machine, after '
    + 'explicit confirmation.'],
  bak_note: ['Záloha = konfig stroja (zip) + databáza rozhrania (materiály, '
    + 'prístup) + história práce vrátane sadzieb, údajov firmy, loga a '
    + 'kalkulácií. Ukladá sa do priečinka unimo_backups v konfigu.',
    'Backup = machine config (zip) + interface database (materials, '
    + 'access) + work log with the rates, company data, logo and quotes. Stored in the unimo_backups config folder.'],
  bak_download_fail: ['Zálohu sa nepodarilo stiahnuť:',
    'The backup could not be downloaded:'],
  bak_create: ['Vytvoriť zálohu', 'Create backup'],
  bak_creating: ['Zálohujem…', 'Backing up…'],
  bak_done: ['Záloha vytvorená', 'Backup created'],
  bak_none: ['Zatiaľ žiadne zálohy.', 'No backups yet.'],
  bak_download: ['Stiahnuť', 'Download'],
  bak_with_db: ['s databázou', 'with database'],
  bak_restore_db: ['Obnoviť databázu', 'Restore database'],
  bak_confirm_restore: ['Obnoviť databázu zo zálohy? Server rozhrania sa '
    + 'reštartuje.', 'Restore the database from the backup? The interface '
    + 'server restarts.'],
  bak_restored: ['Databáza obnovená', 'Database restored'],
  bak_confirm_delete: ['Zmazať zálohu', 'Delete backup'],
  // Job state messages
  close: ['Zavrieť', 'Close'],
  msg_igniting: ['Čakám na Arc OK…', 'Waiting for Arc OK…'],
  msg_ign_try: ['Čakám na Arc OK… pokus {n} z {m}',
                'Waiting for Arc OK… attempt {n} of {m}'],
  msg_noarc: ['Arc OK neprišlo – pauza', 'No Arc OK – paused'],
  msg_noarc_t: ['Zapálenie zlyhalo vo všetkých pokusoch, horák je vypnutý. '
    + 'ŠTART skúsi zapáliť znova, STOP ukončí program.',
    'Ignition failed in all attempts, the torch is off. START tries '
    + 'again, STOP ends the program.'],
  msg_arclost: ['Strata oblúka – pauza', 'Arc lost – paused'],
  msg_arclost_t: ['Posuv sa zastavil, horák je vypnutý a zdvihnutý. ŠTART '
    + 'ho spustí nadol, znova zapáli a pokračuje v rezaní od miesta '
    + 'prerušenia, STOP ukončí program.', 'The feed stopped, the torch is '
    + 'off and lifted. START lowers it, relights and continues the cut at '
    + 'the point of the interruption, STOP ends the program.'],
  sp_arc_retries: ['Pokusy zapálenia', 'Ignition attempts'],
  sp_arc_filter: ['Filter straty oblúka', 'Arc loss filter'],
  sp_arc_lift: ['Zdvih po strate oblúka', 'Lift after a lost arc'],
  sp_ign_fails: ['Neúspešné zapálenia', 'Failed ignitions'],
  msg_igniting_t: ['Horák je zapnutý, čaká sa na signál zapálenia oblúka '
    + 'zo zdroja (max. {s} s).', 'The torch is on, waiting for the arc '
    + 'ignition signal from the source (max. {s} s).'],
  mat_default: ['predvolené', 'default'],
  msg_touch: ['Hľadám povrch plechu…', 'Finding the sheet surface…'],
  msg_touch_t: ['Plávajúca hlava pomaly dosadá na plech (cyklus prepálenia).',
    'The floating head is slowly touching the sheet (pierce cycle).'],
  msg_piercing: ['Prepaľujem…', 'Piercing…'],
  msg_piercing_t: ['Oblúk horí, čaká sa oneskorenie prepálenia.',
                   'The arc is on, waiting for the pierce delay.'],
  menu: ['Menu', 'Menu'],
  help_title: ['Návod', 'Manual'],
  help_pdf: ['Stiahnuť PDF', 'Download PDF'],
  help_err: ['Návod sa nepodarilo načítať, skús to znova.',
             'The manual could not be loaded, try again.'],
  sm_title: ['Mapa plechu', 'Sheet map'],
  pc_map_h: ['Zmeria prehnutie plechu v mriežke bodov plávajúcou hlavou. '
    + 'Počas pálenia Z sleduje povrch podľa mapy.',
  'Measures the warp of the sheet in a grid of points with the floating '
    + 'head. While cutting, Z follows the surface from the map.'],
  sm_note: ['Pred meraním daj horák nad plech. Horák ide v každom bode '
    + 'rýchlo k plechu, odskočí a jemne pomaly dotkne (G38.2), potom sa '
    + 'presunie v bezpečnej výške. Mapa platí iba pre tento plech – pri '
    + 'novom plechu ju zmaž (Nový plech), zmaže sa aj pri reštarte.',
  'Put the torch above the sheet first. At every point the torch goes '
    + 'down fast, retracts and touches gently and slowly (G38.2), then moves '
    + 'at a safe height. The map is only valid for this sheet – delete it '
    + 'for a new one (New sheet); a restart deletes it too.'],
  sm_nx: ['Body v X', 'Points in X'],
  sm_ny: ['Body v Y', 'Points in Y'],
  sm_margin: ['Rezerva okolo programu', 'Margin around the program'],
  sm_x0: ['X od', 'X from'],
  sm_y0: ['Y od', 'Y from'],
  sm_x1: ['X do', 'X to'],
  sm_y1: ['Y do', 'Y to'],
  sm_limit: ['Limit varovania', 'Warning limit'],
  sm_count_range: ['Počet bodov musí byť 2 až 30.',
    'The number of points must be 2 to 30.'],
  sm_area_prog: ['Podľa programu', 'From the program'],
  sm_area_manual: ['Ručne', 'Manual'],
  sm_area_is: ['Plocha: {a}', 'Area: {a}'],
  sm_no_prog: ['Načítaj program alebo zadaj plochu ručne.',
    'Load a program or enter the area manually.'],
  sm_measure: ['Zmerať mapu', 'Measure map'],
  sm_confirm: ['Zmerať mapu plechu: {nx} × {ny} = {n} bodov, plocha {a}? '
    + 'Horák je nad plechom?',
  'Measure the sheet map: {nx} × {ny} = {n} points, area {a}? Is the '
    + 'torch above the sheet?'],
  sm_measuring: ['Meriam bod {i} / {n}…', 'Measuring point {i} / {n}…'],
  sm_on: ['Zapnúť kompenzáciu', 'Compensation on'],
  sm_off: ['Vypnúť kompenzáciu', 'Compensation off'],
  sm_clear: ['Nový plech (zmazať mapu)', 'New sheet (delete map)'],
  sm_clear_q: ['Zmazať mapu plechu? (Nový plech)', 'Delete the sheet map? '
    + '(New sheet)'],
  sm_none: ['Mapa nie je zmeraná.', 'No map measured.'],
  sm_warn: ['Prehnutie {r} je nad limitom {l} – skontroluj plech '
    + '(podloženie, napätie, či leží na roštoch).',
  'Warp {r} is above the limit {l} – check the sheet (support, tension, '
    + 'whether it lies on the slats).'],
  sm_low: ['nižšie', 'lower'],
  sm_high: ['vyššie', 'higher'],
  sm_range: ['Prehnutie (max − min)', 'Warp (max − min)'],
  sm_state: ['Kompenzácia Z', 'Z compensation'],
  sm_active: ['zapnutá', 'on'],
  sm_inactive: ['vypnutá', 'off'],
  sm_points: ['Body', 'Points'],
  sm_ref: ['Nula Z nastavená v (stroj)', 'Z zero set at (machine)'],
  sm_ref_auto: ['stred mapy', 'map centre'],
  sm_ref_none: ['zatiaľ nie', 'not yet'],
  sm_name: ['Názov mapy', 'Map name'],
  sm_save: ['Uložiť mapu', 'Save map'],
  sm_bad_name: ['Názov: 1–40 znakov, písmená, čísla, medzera, - _ .',
    'Name: 1–40 characters, letters, digits, space, - _ .'],
  sm_saved: ['Uložené mapy', 'Saved maps'],
  sm_load: ['Načítať', 'Load'],
  sm_delete_q: ['Zmazať uloženú mapu {n}?', 'Delete the saved map {n}?'],
  sm_off_q: ['Vypnúť mapu plechu? Z prestane sledovať prehnutie plechu.',
    'Turn the sheet map off? Z stops following the warp of the sheet.'],
  hdr_map: ['MAPA PLECHU', 'SHEET MAP'],
  hdr_map_s: ['MAPA', 'MAP'],
  sim_sheet: ['Simulovaný prehnutý plech', 'Simulated warped sheet'],
  set_config: ['Konfigurácia', 'Configuration'],
  cfg_note: ['Textová konfigurácia stroja: machine.cfg a súbory, ktoré '
    + 'vkladá. Pred každým uložením sa urobí záloha (unimo_cfg_backups). '
    + 'Zmena platí po reštarte jadra.',
  'Text configuration of the machine: machine.cfg and the files it '
    + 'includes. Every save makes a backup first (unimo_cfg_backups). '
    + 'Changes apply after a restart of the core.'],
  cfg_open: ['Upraviť', 'Edit'],
  cfg_open_main: ['Upraviť konfiguráciu', 'Edit configuration'],
  cfg_main: ['Hlavný súbor', 'Main file'],
  cfg_main_h: ['Načíta ho jadro pri štarte', 'Loaded by the core at start'],
  cfg_includes: ['Vkladané súbory', 'Included files'],
  cfg_other: ['Ostatné konfiguračné súbory', 'Other configuration files'],
  cfg_list_err: ['Zoznam súborov sa nepodarilo načítať',
    'The file list could not be read'],
  cfg_retry: ['Skúsiť znova', 'Retry'],
  cfg_check: ['Skontrolovať', 'Check'],
  cfg_save: ['Uložiť', 'Save'],
  cfg_save_restart: ['Uložiť a reštartovať', 'Save and restart'],
  cfg_changed: ['neuložené zmeny', 'unsaved changes'],
  cfg_ok: ['Bez chýb', 'No errors'],
  cfg_errors: ['Chyby: {e} · upozornenia: {w}', 'Errors: {e} · warnings: {w}'],
  cfg_line: ['Riadok', 'Line'],
  cfg_e_bracket: ['Hlavička sekcie nie je správne uzavretá – chýba „]“.',
    'Section header is not closed properly – "]" missing.'],
  cfg_e_nosec: ['Nastavenie mimo sekcie – nad ním chýba [sekcia].',
    'Option outside a section – a [section] is missing above it.'],
  cfg_e_syntax: ['Neplatný riadok – očakáva sa „názov: hodnota“.',
    'Invalid line – expected "name: value".'],
  cfg_e_cont: ['Odsadený riadok bez nastavenia nad ním.',
    'Indented line without an option above it.'],
  cfg_w_dupkey: ['Nastavenie „{k}“ je v sekcii viackrát – platí posledné.',
    'Option "{k}" appears more than once – the last one applies.'],
  cfg_w_dupsec: ['Sekcia [{s}] je v súbore viackrát – spojí sa.',
    'Section [{s}] appears more than once – it is merged.'],
  cfg_w_include: ['Vkladaný súbor {f} neexistuje.',
    'Included file {f} does not exist.'],
  cfg_fix_first: ['Najprv oprav chyby (červené riadky).',
    'Fix the errors first (red lines).'],
  cfg_confirm_save: ['Uložiť {f}? Predtým sa urobí záloha. Zmena začne '
    + 'platiť až po reštarte jadra.', 'Save {f}? A backup is made first. '
    + 'The change applies after a restart of the core.'],
  cfg_confirm_restart: ['Uložiť {f} a reštartovať jadro? Predtým sa urobí '
    + 'záloha. Stroj sa na pár sekúnd odpojí a potom bude treba Domov.',
  'Save {f} and restart the core? A backup is made first. The machine '
    + 'disconnects for a few seconds and needs homing afterwards.'],
  cfg_saved: ['Uložené. Záloha: {b}', 'Saved. Backup: {b}'],
  cfg_save_err: ['Uloženie zlyhalo', 'Saving failed'],
  cfg_load_err: ['Súbor sa nedá načítať', 'Cannot load the file'],
  cfg_restarting: ['Reštartujem jadro…', 'Restarting the core…'],
  cfg_ready: ['Jadro beží s novou konfiguráciou.',
    'The core runs with the new configuration.'],
  cfg_srv_err: ['Jadro konfiguráciu odmietlo', 'The core rejected the '
    + 'configuration'],
  cfg_no_answer: ['Jadro neodpovedá.', 'The core does not answer.'],
  cfg_restore: ['Obnoviť zálohu a reštartovať', 'Restore backup and '
    + 'restart'],
  cfg_restored: ['Záloha obnovená:', 'Backup restored:'],
  cfg_unsaved: ['Zmeny nie sú uložené. Zavrieť bez uloženia?',
    'Changes are not saved. Close without saving?'],
  cfg_admin_only: ['Editor konfigurácie je iba pre rolu Správca.',
    'The configuration editor is for the Admin role only.'],
  msg_held: ['Pozastavené', 'Paused'],
  msg_held_t: ['ŠTART pokračuje, STOP ukončí program.',
               'START continues, STOP ends the program.'],
  msg_start_err: ['Program sa nespustil', 'Program not started'],
  msg_job_err: ['Chyba programu', 'Program error'],
  msg_cmd_err: ['Príkaz zlyhal', 'Command failed'],
  hint_arc: ['Čo s tým: skontroluj zdroj plazmy (zapnutý, vzduch, kostra, '
    + 'spotrebné diely) a kábel Arc OK. Potom ŠTART.', 'What to do: check the plasma source (on, air, ground, '
    + 'consumables) and the Arc OK cable. Then START.'],
  hint_arc_sim: [' V simulácii najprv: SIM_ARC FAIL=0.',
                 ' In simulation first: SIM_ARC FAIL=0.'],
  hint_limits: ['Čo s tým: program alebo výška horáka je mimo pojazdu. '
    + 'Skontroluj nulu – Z nastav na materiál (Dotyk materiálu), nie hore '
    + 'na stroji – a nulu XY. Potom ŠTART.', 'What to do: the program or '
    + 'the torch height is outside the travel. Check the zero – set Z on '
    + 'the material (Touch off), not at the top of the machine – and the XY '
    + 'zero. Then START.'],
  hint_home: ['Čo s tým: daj Domov (G28) a potom ŠTART.',
              'What to do: press Home (G28), then START.'],
  hint_check: ['Podrobnosti sú v záložke Súbory (Skontrolovať) a v '
    + 'Konzole.', 'Details are in the Files tab (Check) and the Console.'],
  sim_arc_h: ['Simulovaný zdroj pošle Arc OK sám 0,2 s po zapnutí horáka.',
    'The simulated source sends Arc OK by itself 0.2 s after the torch is '
    + 'switched on.'],
  sim_arc_fail: ['Zdroj nezapáli', 'Source does not ignite'],
  sim_arc_fail_h: ['Test chyby „Arc OK neprišiel“', 'Test of the "no Arc '
                   + 'OK" error'],
  sim_arc_loss: ['Simulovať stratu oblúka', 'Simulate arc loss'],
  kp_move: ['Presunúť na', 'Move to'],
  kp_set: ['Nastaviť polohu', 'Set position'],
  kp_move_h: ['Stroj sa presunie na zadanú hodnotu (pracovné súradnice), '
    + 'nula sa nemení.', 'The machine moves to the value (work '
    + 'coordinates); the zero stays.'],
  kp_set_h: ['Stroj sa nepohne. Zadaná hodnota sa stane aktuálnou polohou '
    + '– posunie sa nula (G10 L20), a tým aj program.', 'The machine does '
    + 'not move. The value becomes the current position – the zero (G10 '
    + 'L20) and with it the program shift.'],
  confirm_move: ['Presunúť os {a} na {v} {u}? Stroj sa pohne.',
                 'Move axis {a} to {v} {u}? The machine moves.'],
  move_limits: ['Mimo pojazdu osi {a}: povolené {min} až {max} {u}.',
                'Outside the travel of axis {a}: allowed {min} to {max} {u}.'],
  // Messages
  estop_failed: ['E-STOP sa k stroju nedostal! Použi hneď hardvérové'
    + ' tlačidlo núdzového zastavenia.', 'E-STOP did not reach the machine!'
    + ' Use the hardware emergency stop button now.'],
  confirm_restart: ['Je príčina zastavenia odstránená a okolie stroja voľné?'
    + ' Po reštarte treba stroj znova zreferovať.', 'Is the cause of the'
    + ' stop removed and the area around the machine clear? The machine has'
    + ' to be homed again after the restart.'],
  stop_ask: ['Naozaj ukončiť program?', 'Really end the program?'],
  stop_end: ['Ukončiť', 'End'],
  stop_on_cut: ['Pokračovať v reze', 'Continue the cut'],
  stop_on: ['Pokračovať', 'Continue'],
  stop_braking: ['Zastavujem…', 'Stopping…'],
  stop_stands_torch: ['Stroj stojí, horák je vypnutý. Pokračovanie horák'
    + ' znova zapáli.', 'The machine stands, the torch is off. To continue,'
    + ' the torch is lit again.'],
  stop_stands: ['Stroj stojí.', 'The machine stands.'],
  confirm_goto: ['Stroj sa presunie na X0 Y0 v aktuálnej výške. Pokračovať?',
                 'The machine moves to X0 Y0 at the current height. '
                 + 'Continue?'],
  pick_file: ['Najprv vyber program v záložke Súbory.',
              'Select a program in the Files tab first.'],
};

Object.assign(T, CUT, SETUP, CAM, STEP, BURN, PLAN, LAY, AXES, HIST, RESUME, COST,
  START, OFFER, MACHINE);

export function t(key) {
  const v = T[key];
  if (!v) return key;
  return v[settings.get('lang') === 'en' ? 1 : 0];
}

// A message of the server or of a script holds the Slovak and the English
// text joined by " || " (the helpers have no language setting): show the
// one of the interface language. A message without the marker is as is.
export function loc(msg) {
  const s = String(msg === undefined || msg === null ? '' : msg);
  const i = s.indexOf(' || ');
  if (i < 0) return s;
  return settings.get('lang') === 'en' ? s.slice(i + 4) : s.slice(0, i);
}

export function applyTo(root) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
  root.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    el.setAttribute('placeholder', t(el.dataset.i18nPh));
  });
}

export function hasKey(key) {
  return key in T;
}
