// Unimo Studio: local display settings (kept in the browser)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.

const KEY = 'unimo-studio-settings';

export const DEFAULTS = {
  lang: 'sk',          // sk | en
  theme: 'dark',       // dark | light
  size: 'touch',       // touch | compact
  kbd: 'auto',         // auto | always | never (on-screen keypad)
  units: 'mm',         // mm | in (display only)
  view3d: 'auto',      // auto | on | off (3D view of profiles; off = 2D)
  sleep: '10',         // minutes, '0' = never
  sound: true,
  hide_costs: false,   // price: costs and margin not on this screen
  mview: '',           // the saved turn of the machine view: 'yaw,pitch'
  testing: false,       // offer -rc versions in updates
  // Probing cycle parameters (mm, mm/min)
  probe_thickness: 5,
  probe_diameter: 6,
  probe_distance: 20,
  probe_feed: 300,
  probe_retract: 3,
  sim_probe: true,
  sm_nx: 5,
  sm_ny: 5,
  sm_area: 'prog',
  sm_margin: 10,
  sm_x0: 0,
  sm_y0: 0,
  sm_x1: 500,
  sm_y1: 500,
  sm_limit: 3,
};

let current = load();
const listeners = [];

function load() {
  try {
    return Object.assign({}, DEFAULTS,
                         JSON.parse(localStorage.getItem(KEY) || '{}'));
  } catch (e) {
    return Object.assign({}, DEFAULTS);
  }
}

export function get(name) {
  return current[name];
}

export function set(name, value) {
  current[name] = value;
  localStorage.setItem(KEY, JSON.stringify(current));
  for (const fn of listeners) fn(name, value);
}

export function onChange(fn) {
  listeners.push(fn);
}

export function apply() {
  const root = document.documentElement;
  root.dataset.theme = current.theme;
  root.dataset.size = current.size;
  root.lang = current.lang;
}
