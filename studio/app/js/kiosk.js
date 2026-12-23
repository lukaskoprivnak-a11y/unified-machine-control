// Unimo Studio: hide the mouse pointer on the kiosk touch screen
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Active when the page is opened with ?kiosk=1 or on localhost (the
// kiosk does both). With a touch screen the pointer is never shown: some
// touch screens announce themselves as a mouse too, their moves cannot be
// told from a real one. Without a touch screen it is hidden at start and
// shows when a real mouse moves. ?cursor=1 (install-kiosk.sh
// --no-hide-cursor) leaves the pointer alone.
const FLAG = 'unimo_kiosk';

// host: the page is opened on the machine itself (the kiosk uses
// http://localhost/), so no flag in the URL is needed
export function isKiosk(search, storage, host) {
  if (host === 'localhost' || host === '127.0.0.1') return true;
  if (/(^|[?&])kiosk=1(&|$)/.test(search || '')) {
    try { storage.setItem(FLAG, '1'); } catch (e) { /* private mode */ }
    return true;
  }
  try { return storage.getItem(FLAG) === '1'; } catch (e) { return false; }
}

// auto: hidden until a mouse moves, never: touch screen, show: untouched
export function cursorMode(search, touchPoints, coarse) {
  if (/(^|[?&])cursor=1(&|$)/.test(search || '')) return 'show';
  return touchPoints > 0 || coarse ? 'never' : 'auto';
}

// Decides when the pointer is shown. A USB dongle of a touch screen or
// keyboard (Holtek 1a81:1004) also announces itself as a mouse and sends
// small relative moves while it is touched or typed on: such moves must
// not show the pointer. A real mouse shows it with a deliberate move: at
// least MIN_DIST pixels within WINDOW ms, and not within QUIET ms after a
// touch or a key. It hides again after IDLE ms without a mouse move. Pure logic, tested in test/studio/kiosk_test.mjs.
export const GUARD = { MIN_DIST: 60, WINDOW: 800, QUIET: 4000, IDLE: 8000 };

export function cursorGuard() {
  let lastOther = -1e9;
  let moves = [];
  return {
    // touch, pen or key activity: hides the pointer
    other(now) { lastOther = now; moves = []; },
    // a mouse move event; true when the pointer should be shown
    mouse(now, dx, dy) {
      if (now - lastOther < GUARD.QUIET) { moves = []; return false; }
      moves = moves.filter((m) => now - m.t <= GUARD.WINDOW);
      moves.push({ t: now, d: Math.abs(dx) + Math.abs(dy) });
      return moves.reduce((a, m) => a + m.d, 0) >= GUARD.MIN_DIST;
    } };
}

export function initKiosk() {
  if (!isKiosk(location.search, sessionStorage, location.hostname)) return false;
  const root = document.documentElement;
  // Software rendering on a Raspberry Pi 4: no blur (?blur=1 forces it)
  if (!/(^|[?&])blur=1(&|$)/.test(location.search)) {
    root.classList.add('no-blur');
  }
  const mode = () => cursorMode(location.search, navigator.maxTouchPoints,
    matchMedia('(any-pointer: coarse)').matches);
  if (mode() === 'show') return true;
  const guard = cursorGuard();
  let idle = 0;
  const hide = () => root.classList.add('no-cursor');
  hide();
  const other = () => { guard.other(performance.now()); hide(); };
  addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'touch' || ev.pointerType === 'pen') other();
  }, true);
  addEventListener('touchstart', other, true);
  addEventListener('touchmove', other, true);
  addEventListener('keydown', other, true);
  addEventListener('pointermove', (ev) => {
    if (ev.pointerType === 'touch' || ev.pointerType === 'pen') { other(); return; }
    if (ev.pointerType !== 'mouse') return;
    // (asked each time: the touch screen can be plugged in later)
    if (guard.mouse(performance.now(), ev.movementX, ev.movementY)
        && mode() === 'auto') {
      root.classList.remove('no-cursor');
    }
    if (!root.classList.contains('no-cursor')) {
      clearTimeout(idle);
      idle = setTimeout(hide, GUARD.IDLE);
    }
  }, true);
  return true;
}
