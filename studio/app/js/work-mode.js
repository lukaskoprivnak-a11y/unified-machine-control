// Unimo Studio: the work mode (Sheet / Profile) of the machine
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The mode lives on the server (studio_access): every panel shows the same
// one, and the server refuses a program of the other type, also when it is
// asked for around the Studio. Here: the state, the switch and the texts.
import { t, loc } from './i18n.js';

export const MODES = ['sheet', 'profile'];

export class WorkMode extends EventTarget {
  constructor(api) {
    super();
    this.api = api;
    this.mode = 'sheet';
    this.rotaryReady = false;
    this.known = false;          // the server answered
    api.addEventListener('mode', (ev) => {
      const d = ev.detail || {};
      if (MODES.includes(d.mode) && d.mode !== this.mode) {
        this.mode = d.mode;
        this.changed();
      }
    });
  }

  changed() {
    this.dispatchEvent(new Event('change'));
  }

  async load() {
    try {
      const r = await this.api.call('server.studio_access.get_mode');
      this.mode = MODES.includes(r.mode) ? r.mode : 'sheet';
      this.rotaryReady = !!r.rotary_ready;
      this.known = true;
    } catch (e) {
      this.known = false;        // an old server: Sheet only
    }
    this.changed();
  }

  // resolves to '' or the text of the refusal
  async set(mode) {
    if (mode === this.mode) return '';
    try {
      const r = await this.api.call('server.studio_access.post_mode',
        { mode });
      this.mode = MODES.includes(r.mode) ? r.mode : this.mode;
      this.rotaryReady = !!r.rotary_ready;
      this.changed();
      return '';
    } catch (e) {
      return loc(e.message);
    }
  }

  isProfile() { return this.mode === 'profile'; }

  // why START is blocked in this mode ('' = not by the mode)
  startProblem() {
    if (this.mode === 'profile' && !this.rotaryReady) {
      return t('mode_start_blocked');
    }
    return '';
  }
}

// The switch Sheet | Profile (Prepare and Operation). Locked while a
// program runs; the server checks it as well.
export function modeBarHtml(wm, esc, locked) {
  const btn = (m) => '<button data-cam="mode" data-mode="' + m + '"'
    + (wm.mode === m ? ' class="sel" aria-pressed="true"'
      : ' aria-pressed="false"')
    + (locked ? ' disabled' : '') + '>' + esc(t('mode_' + m)) + '</button>';
  return '<div class="mode-bar"><span class="muted">' + esc(t('mode_label'))
    + '</span><div class="seg">' + btn('sheet') + btn('profile') + '</div>'
    + (locked ? '<span class="muted">' + esc(t('mode_locked')) + '</span>'
      : '') + '</div>';
}
