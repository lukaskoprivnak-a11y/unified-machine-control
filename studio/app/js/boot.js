// Unimo Studio: start screen (logo, machine illustration, start progress)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Shown from page load until the API server answers, the core reports
// "ready" (which means the board is connected) and the configuration is
// loaded. When the board does not answer within TIMEOUT_MS the screen
// says so (icon + text) and offers a retry and "continue without a
// board", so the interface never stays behind a splash screen.
import { icon } from './icons.js';
import { t } from './i18n.js';

const TIMEOUT_MS = 30000;
// The API server answers but the core / board does not: do not hold the
// interface behind the splash screen, continue after this time
const NO_BOARD_MS = 10000;

export class Boot {
  // ctx: api, esc, illustration() -> html, logo (svg markup)
  constructor(ctx) {
    this.ctx = ctx;
    this.el = document.createElement('div');
    this.el.className = 'boot';
    this.el.setAttribute('role', 'status');
    this.t0 = Date.now();
    this.ready = false;
    this.skipped = false;
    document.body.appendChild(this.el);
    const api = ctx.api;
    api.addEventListener('status', () => this.update());
    api.addEventListener('ready', () => { this.ready = true; this.update(); });
    this.timer = setInterval(() => this.update(), 1000);
    this.update();
  }

  dismiss() {
    this.skipped = true;
    clearInterval(this.timer);
    this.el.remove();
  }

  steps() {
    const api = this.ctx.api;
    const sys = api.connected;
    const core = sys && api.info && api.info.state === 'ready';
    const cfg = this.ready;
    return [
      [sys ? 'done' : 'now', t('su_boot_sys')],
      [core ? 'done' : (sys ? 'now' : ''), t('su_boot_core')],
      [cfg ? 'done' : (core ? 'now' : ''), t(core ? 'su_boot_board_ok'
        : 'su_boot_board')],
      [cfg ? 'done' : '', t('su_boot_cfg')]];
  }

  update() {
    if (this.skipped) return;
    if (this.ready) {
      clearInterval(this.timer);
      this.el.remove();
      return;
    }
    const age = Date.now() - this.t0;
    if (this.ctx.api.connected && age > NO_BOARD_MS) {
      this.dismiss();
      return;
    }
    const failed = age > TIMEOUT_MS;
    const steps = this.steps();
    const done = steps.filter((s) => s[0] === 'done').length;
    const esc = this.ctx.esc;
    this.el.innerHTML = '<div class="biglogo"><b>' + esc(this.ctx.name())
      + '</b></div><div class="illu-box">' + this.ctx.illustration()
      + '</div><div class="su-bar" role="progressbar" aria-valuemin="0" '
      + 'aria-valuemax="100" aria-valuenow="' + done * 25 + '"><i style="'
      + 'width:' + (done * 25 + 5) + '%"></i></div><div class="boot-steps">'
      + steps.map(([c, n]) => '<div class="' + c + '"><i>'
        + (c === 'done' ? icon('check') : c === 'now' ? '…' : '') + '</i>' + esc(n)
        + '</div>').join('') + '</div>'
      + (failed ? '<div class="su-msg err" role="alert"><b>' + icon('warn') + '</b><span>'
        + esc(t('su_boot_fail')) + '</span></div><div class="row">'
        + '<button data-boot="retry">' + esc(t('su_boot_retry'))
        + '</button><button data-boot="skip">' + esc(t('su_boot_skip'))
        + '</button></div>' : '');
    this.el.querySelectorAll('[data-boot]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.boot === 'skip') {
          this.skipped = true; clearInterval(this.timer); this.el.remove();
        } else {
          this.t0 = Date.now(); this.ctx.api.reconnectNow();
          this.update();
        }
      };
    });
  }
}
