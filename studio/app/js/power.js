// Unimo Studio: power menu (shut down / restart the whole system)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The server component studio_power does the work (torch off, motors
// released, work log saved, then the root helper stops the system); this
// module is the menu, the confirmation and the messages that follow.
import { t, loc } from './i18n.js';

export class PowerMenu {
  // ctx: api, esc, confirmBox, jobRunning, toast
  constructor(ctx) {
    this.ctx = ctx;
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
      + '>⏻ ' + c.esc(t('pw_shutdown')) + '</button>'
      + '<button data-a="reboot"' + dis + '>⟳ ' + c.esc(t('pw_reboot'))
      + '</button><button data-a="">' + c.esc(t('cancel')) + '</button>'
      + '</div>');
    box.addEventListener('click', async (ev) => {
      const a = ev.target.dataset ? ev.target.dataset.a : undefined;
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
    const sub = box.querySelector('#pw-sub');
    if (down) {
      // The connection ends when the system stops: then say it is safe
      let lost = 0;
      const timer = setInterval(() => {
        if (!c.api.connected) lost++;
        if (lost >= 2) {
          clearInterval(timer);
          box.querySelector('h3').textContent = t('pw_off');
          sub.textContent = t('pw_off_h');
        }
      }, 2000);
    } else {
      // Restart: reload when the server answers again
      let down_ = false;
      const timer = setInterval(() => {
        if (!c.api.connected) down_ = true;
        else if (down_) {
          clearInterval(timer);
          location.reload();
        }
      }, 2000);
    }
  }
}
