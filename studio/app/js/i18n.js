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
