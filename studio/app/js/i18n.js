// Unimo Studio: translations (SK / EN)
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Every text of the interface comes from here. Elements carry
// data-i18n="key" (text) or data-i18n-aria="key" (aria-label).
import * as settings from './settings.js';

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
  st_startup: ['ŠTARTUJE', 'STARTING'],
  alarm_restart: ['Reštartovať firmvér', 'Restart firmware'],
  alarm_home: ['Referovať (G28)', 'Home (G28)'],
  alarm_not_homed: ['Stroj nie je zreferovaný.', 'Machine is not homed.'],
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
  tab_console: ['Konzola', 'Console'],
  tab_settings: ['Nastavenie', 'Settings'],
  coming: ['Pripravuje sa v ďalšej časti.', 'Coming in a next part.'],
  console_ph: ['G-kód, napr. G0 X10', 'G-code, e.g. G0 X10'],
  send: ['Odoslať', 'Send'],
  // Settings: general
  set_general: ['Všeobecné', 'General'],
  set_lang: ['Jazyk', 'Language'],
  set_lang_h: ['Jazyk celého rozhrania', 'Language of the whole interface'],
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
  about_text: ['nezávislý open-source riadiaci systém pre stroje. Nie je to '
    + 'oficiálny produkt ani projekt autorov Klippera, Moonrakeru ani '
    + 'Mainsailu.', 'an independent open-source machine control system. It '
    + 'is not an official product or project of the authors of Klipper, '
    + 'Moonraker or Mainsail.'],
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
  about_fonts: ['Písma Sora a IBM Plex Mono: SIL Open Font License 1.1',
                'Fonts Sora and IBM Plex Mono: SIL Open Font License 1.1'],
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
  pc_touch_h: ['Nájde plech, Z0 na povrchu', 'Finds the sheet, Z0 on top'],
  pc_plate: ['Z doštičkou', 'Z with plate'],
  pc_plate_h: ['Z0 = povrch pod doštičkou', 'Z0 = surface below the plate'],
  pc_edge: ['Hrana', 'Edge'],
  pc_edge_h: ['Nula osi na hrane', 'Axis zero at the edge'],
  pp_thickness: ['Hrúbka doštičky', 'Plate thickness'],
  pp_diameter: ['Priemer hrotu', 'Tip diameter'],
  pp_distance: ['Max. dráha', 'Max. travel'],
  pp_feed: ['Posuv sondy', 'Probe feed'],
  pp_retract: ['Odskok', 'Retract'],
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
    + 'Prednastavené hodnoty sú len príklad – over ich v tabuľke rezania '
    + 'zdroja.', 'Heights and pierce delay are sent to the torch. Feed and '
    + 'current are for the CAM and the operator (the program sets the '
    + 'feed, the source the current). Preset values are examples only – '
    + 'check the cut chart of the plasma source.'],
  mf_thickness: ['Hrúbka', 'Thickness'],
  mf_feed: ['Posuv', 'Feed'],
  mf_amps: ['Prúd', 'Current'],
  mf_pierce_height: ['Výška prepálenia', 'Pierce height'],
  mf_pierce_delay: ['Oneskorenie prepálenia', 'Pierce delay'],
  mf_cut_height: ['Výška rezu', 'Cut height'],
  mf_arc_voltage: ['Napätie oblúka', 'Arc voltage'],
  mf_kerf: ['Šírka rezu', 'Kerf'],
  save: ['Uložiť', 'Save'],
  saved: ['Uložené', 'Saved'],
  // Settings: machine, plasma, network, access
  set_machine_note: ['Mení sa v konfigu stroja (printer.cfg).',
                     'Changed in the machine config (printer.cfg).'],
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
  set_plasma_note: ['Hodnoty horáka nastaví výber materiálu.',
                    'The torch values are set by the material selection.'],
  sp_arc_timeout: ['Čakanie na Arc OK', 'Arc OK timeout'],
  sp_cut_feed: ['Posuv na výšku rezu', 'Feed to cut height'],
  sp_thc_later: ['nie je (ďalší míľnik)', 'n/a (later milestone)'],
  sp_lost: ['Strata oblúka', 'Arc losses'],
  sn_host: ['Názov stroja v sieti', 'Host name'],
  sn_ip: ['IP adresy', 'IP addresses'],
  sn_api: ['Adresa rozhrania', 'Interface address'],
  sn_note: ['Sieť (Wi-Fi, pevná IP) sa nastavuje v systéme počítača '
    + 'stroja.', 'The network (Wi-Fi, static IP) is set in the operating '
    + 'system of the machine computer.'],
  sa_note: ['PIN je len zámok rozhrania proti nechceným zmenám, nie '
    + 'zabezpečenie siete.', 'The PIN only locks the interface against '
    + 'accidental changes; it does not secure the network.'],
  sa_pin: ['PIN', 'PIN'],
  sa_pin_h: ['Bez PIN-u má každý plný prístup', 'Without a PIN everybody '
    + 'has full access'],
  sa_pin_set: ['Nastaviť PIN', 'Set PIN'],
  sa_pin_change: ['Zmeniť PIN', 'Change PIN'],
  sa_pin_remove: ['Zrušiť PIN', 'Remove PIN'],
  sa_role: ['Rola bez odomknutia', 'Role when locked'],
  sa_role_h: ['Čo smie obsluha bez PIN-u', 'What the operator may do '
    + 'without the PIN'],
  sa_lock: ['Zámok počas pálenia', 'Lock while cutting'],
  sa_lock_h: ['Počas behu programu iba ŠTART/POZASTAVIŤ/STOP a korekcie',
              'While a job runs only START/PAUSE/STOP and overrides'],
  sa_current: ['Tento panel', 'This panel'],
  role_operator: ['Operátor', 'Operator'],
  role_setter: ['Nastavovač', 'Setter'],
  role_admin: ['Správca', 'Admin'],
  unlock: ['Odomknúť', 'Unlock'],
  lock: ['Zamknúť', 'Lock'],
  pin_enter: ['Zadaj PIN', 'Enter PIN'],
  pin_new: ['Nový PIN (4–8 číslic)', 'New PIN (4–8 digits)'],
  pin_wrong: ['Nesprávny PIN', 'Wrong PIN'],
  pin_short: ['PIN musí mať 4 až 8 číslic', 'The PIN needs 4 to 8 digits'],
  locked_cutting: ['Zamknuté počas pálenia', 'Locked while cutting'],
  no_right: ['Na toto treba odomknúť (PIN).', 'Unlock (PIN) needed for '
    + 'this.'],
  set_materials_h: ['Knižnica materiálov je v záložke Materiály.',
                    'The material library is in the Materials tab.'],
  open_materials: ['Otvoriť materiály', 'Open materials'],
  // Updates and backups
  upd_note: ['Aktualizácie softvéru z GitHubu (vydania). Počas behu '
    + 'programu sa nedajú spustiť; pred každou sa urobí záloha a dá sa '
    + 'vrátiť na predchádzajúcu verziu.', 'Software updates from GitHub '
    + '(releases). They cannot run while a job runs; a backup is made '
    + 'before each and the previous version can be restored.'],
  upd_check: ['Skontrolovať aktualizácie', 'Check for updates'],
  upd_checking: ['Kontrolujem…', 'Checking…'],
  upd_do: ['Aktualizovať', 'Update'],
  upd_running: ['Aktualizujem…', 'Updating…'],
  upd_back: ['Vrátiť na', 'Roll back to'],
  upd_current: ['aktuálne', 'up to date'],
  upd_available: ['dostupná', 'available'],
  upd_dirty: ['lokálne zmeny – aktualizácia vypnutá',
              'local changes – update disabled'],
  upd_invalid: ['neplatná inštalácia', 'invalid installation'],
  upd_none: ['Žiadne súčasti na aktualizáciu.', 'No components to update.'],
  upd_confirm: ['Najprv sa urobí záloha. Aktualizovať',
                'A backup is made first. Update'],
  upd_confirm_back: ['Najprv sa urobí záloha. Vrátiť späť',
                     'A backup is made first. Roll back'],
  upd_done: ['Aktualizované', 'Updated'],
  upd_back_done: ['Vrátené späť', 'Rolled back'],
  upd_fw: ['Firmvér dosky', 'Board firmware'],
  upd_fw_same: ['zhoduje sa s jadrom', 'matches the core'],
  upd_fw_diff: ['iná verzia ako jadro', 'differs from the core'],
  upd_fw_note: ['Firmvér sa do dosky z rozhrania nikdy nenahráva – iba ručne '
    + 'pri stroji, po výslovnom potvrdení.', 'The firmware is never '
    + 'flashed from the interface – only by hand at the machine, after '
    + 'explicit confirmation.'],
  bak_note: ['Záloha = konfig stroja (zip) + databáza rozhrania (materiály, '
    + 'prístup, história). Ukladá sa do priečinka unimo_backups v konfigu.',
    'Backup = machine config (zip) + interface database (materials, '
    + 'access, history). Stored in the unimo_backups config folder.'],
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
  // Messages
  confirm_estop: ['Núdzové zastavenie vypne MCU. Pokračovať?',
                  'Emergency stop shuts down the MCU. Continue?'],
  confirm_goto: ['Stroj sa presunie na X0 Y0 v aktuálnej výške. Pokračovať?',
                 'The machine moves to X0 Y0 at the current height. '
                 + 'Continue?'],
  pick_file: ['Najprv vyber program v záložke Súbory.',
              'Select a program in the Files tab first.'],
};

export function t(key) {
  const v = T[key];
  if (!v) return key;
  return v[settings.get('lang') === 'en' ? 1 : 0];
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
