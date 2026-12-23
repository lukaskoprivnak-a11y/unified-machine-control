// Unimo Studio: power menu (shut down / restart the whole system)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The server component studio_power does the work (torch off, motors
// released, work log saved, then the root helper stops the system); this
// module is the menu, the confirmation and the messages that follow.
import { icon } from './icons.js';
import { t, loc } from './i18n.js';

// A restart that takes longer is a problem: say it, and let the usual
// warning about the lost connection come back
const REBOOT_MAX_MS = 180000;
// The API server ends early in a shutdown: wait before "it is off"
const OFF_WAIT_MS = 15000;

export class PowerMenu {
  // ctx: api, esc, confirmBox, jobRunning, needLogin, toast
  constructor(ctx) {
    this.ctx = ctx;
    this.pending = '';           // shutdown | reboot: the system goes down
    this.since = 0;
    this.off = false;
  }

  // Text for the banner instead of "connection lost" while the system
  // goes down or restarts because the user wanted it
  offlineText() {
    if (!this.pending) return '';
    if (this.pending === 'shutdown') {
      return t(this.off ? 'pw_off' : 'pw_going_down');
    }
    return Date.now() - this.since < REBOOT_MAX_MS
      ? t('pw_going_reboot') : '';
  }

  modal(html) {
    const box = document.createElement('div');
    box.className = 'modal-back';
    box.innerHTML = '<div class="modal power-modal" role="dialog" '
      + 'aria-modal="true">' + html + '</div>';
    document.body.appendChild(box);
    return box;
  }

  async open() {
    const c = this.ctx;
    if (!await c.needLogin(document.getElementById('hdr-power'))) return;
    let st = { busy: null, helper: true, simulate: false };
    try {
      st = await c.api.call('server.studio_power.status');
    } catch (e) { /* the server has no power component */
      c.toast(t('pw_unavailable'));
      return;
    }
    const busy = st.busy ? loc(st.busy) : (c.jobRunning()
      ? t('pw_busy_job') : '');
    const note = busy || (!st.helper ? t('pw_no_helper') : '')
      || (st.simulate ? t('pw_sim_note') : '');
    const dis = busy || !st.helper ? ' disabled' : '';
    const box = this.modal('<h3>' + c.esc(t('pw_title')) + '</h3>'
      + (note ? '<p class="' + (busy || !st.helper ? 'acc-warn' : 'muted')
        + '">' + c.esc(note) + '</p>' : '')
      + '<div class="col"><button data-a="shutdown" class="b-red"' + dis
      + '>' + icon('power') + ' ' + c.esc(t('pw_shutdown')) + '</button>'
      + '<button data-a="reboot"' + dis + '>' + icon('restart') + ' ' + c.esc(t('pw_reboot'))
      + '</button><button data-a="">' + c.esc(t('cancel')) + '</button>'
      + '</div>');
    box.addEventListener('click', async (ev) => {
      const hit = ev.target.closest('[data-a]');
      const a = hit ? hit.dataset.a : undefined;
      if (a === undefined && ev.target !== box) return;
      box.remove();
      if (a === 'shutdown' || a === 'reboot') await this.run(a);
    });
  }

  async run(action) {
    const c = this.ctx;
    const q = action === 'shutdown' ? 'pw_confirm_shutdown'
      : 'pw_confirm_reboot';
    if (!await c.confirmBox(t(q))) return;
    let r;
    try {
      r = await c.api.call('server.studio_power.action', { action });
    } catch (e) {
      c.toast(loc(e.message));
      return;
    }
    this.finish(action, r.simulated);
  }

  // Full screen message: the panel stops being usable now
  finish(action, simulated) {
    if (this.pending) return;    // the notification was faster
    const c = this.ctx;
    const down = action === 'shutdown';
    const text = simulated ? t('pw_simulated')
      : t(down ? 'pw_going_down' : 'pw_going_reboot');
    const box = this.modal('<h3>' + c.esc(text) + '</h3><div id="pw-sub" '
      + 'class="muted"></div>' + (simulated ? '<button data-a="">'
        + c.esc(t('close')) + '</button>' : ''));
    box.classList.add('power-screen');
    box.addEventListener('click', (ev) => {
      if (ev.target.dataset && ev.target.dataset.a === '') box.remove();
    });
    if (simulated) return;
    this.pending = action;
    this.since = Date.now();
    const sub = box.querySelector('#pw-sub');
    let lost = 0;                // when the connection ended (ms)
    const timer = setInterval(() => {
      if (c.api.connected) {
        // the server answers again: load the page of the running system
        if (lost) { clearInterval(timer); location.reload(); }
        return;
      }
      lost = lost || Date.now();
      if (down && !this.off && Date.now() - lost >= OFF_WAIT_MS) {
        this.off = true;
        box.querySelector('h3').textContent = t('pw_off');
        sub.textContent = t('pw_off_h');
      }
      if (!down && !this.offlineText()) sub.textContent = t('pw_slow');
    }, 1000);
  }

  // Started from another panel of the machine
  going(ev) {
    const action = ev && ev.action;
    if (this.pending || !['shutdown', 'reboot'].includes(action)) return;
    this.finish(action, false);
  }
}
