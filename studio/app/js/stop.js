// Unimo Studio: E-STOP and STOP
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// E-STOP: the first touch counts, nothing is asked and no login is needed.
// (The real emergency stop is the hardware circuit; this is a software
// stop.) What needs a confirmation is the restart after it.
//
// STOP: the machine is held first (motion decelerates, the torch goes off),
// then the user decides whether the program ends or goes on.
import { t } from './i18n.js';

// Every element with the class "estop", also in a page that is drawn later
export function bindEstop(api, showError) {
  const fire = () => api.emergencyStop().catch(() =>
    showError(t('estop_failed')));
  const hit = (ev) => ev.target.closest && ev.target.closest('.estop');
  // in the capture phase, before anything can stop the event
  document.addEventListener('pointerdown', (ev) => {
    if (hit(ev)) fire();
  }, true);
  document.addEventListener('click', (ev) => {
    // detail 0: keyboard or an assistive tool, there was no touch
    if (hit(ev) && ev.detail === 0) fire();
  }, true);
}

export class StopDialog {
  // ctx: esc, cnc() - CNC machine, plasma(), send(script), mayAct(),
  // askLogin(), goOn() - resume of the program
  constructor(api, ctx) {
    this.api = api;
    this.ctx = ctx;
    this.box = null;
  }

  // STOP with a running or paused program
  open() {
    const cnc = this.ctx.cnc();
    this.ctx.send(cnc ? 'CNC_HOLD' : 'PAUSE');
    if (this.box) return;
    this.seenHold = false;
    const e = this.ctx.esc;
    const box = document.createElement('div');
    box.className = 'modal-back stop-ask';
    box.innerHTML = '<div class="modal" role="alertdialog" aria-modal="true"'
      + ' tabindex="-1"><h3>' + e(t('stop_ask')) + '</h3>'
      + '<p class="stop-state" role="status"></p>'
      + '<div class="row"><button class="grow b-red" data-a="end">'
      + e(t('stop_end')) + '</button><button class="grow b-green" '
      + 'data-a="on">' + e(t(this.ctx.plasma() ? 'stop_on_cut' : 'stop_on'))
      + '</button></div></div>';
    // A tap beside the window does nothing: the answer must be clear
    box.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-a]');
      if (!b) return;
      if (b.dataset.a === 'end') {
        this.close();
        this.ctx.send(cnc ? 'CNC_STOP' : 'CANCEL_PRINT');
      } else if (!this.ctx.mayAct()) {
        this.ctx.askLogin();         // the window stays, tap again after it
      } else {
        this.ctx.goOn();             // asks about the material if needed
      }
    });
    document.body.appendChild(box);
    this.box = box;
    // no button has the focus: Enter must not light the torch
    box.querySelector('.modal').focus();
    this.update();
  }

  close() {
    if (this.box) this.box.remove();
    this.box = null;
  }

  // With every status: says whether the machine stands already, and goes
  // away when the program ended or somebody resumed it elsewhere
  update() {
    if (!this.box) return;
    const st = this.api.status;
    const job = (st.print_stats || {}).state;
    const ready = (st.webhooks || {}).state === 'ready';
    const cm = st.cnc_motion || {};
    const cnc = this.ctx.cnc();
    const held = cnc ? !!cm.hold : job === 'paused';
    if (held) this.seenHold = true;
    if ((this.api.connected && !ready)
        || (job !== 'printing' && job !== 'paused')
        || (this.seenHold && !held)) {
      this.close();
      return;
    }
    const stands = cnc ? cm.state === 'held' : held;
    this.box.querySelector('.stop-state').textContent = t(!stands
      ? 'stop_braking' : this.ctx.plasma() ? 'stop_stands_torch'
        : 'stop_stands');
  }
}
