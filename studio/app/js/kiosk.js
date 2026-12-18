// Unimo Studio: hide the mouse pointer on the kiosk touch screen
//
// Copyright (C) 2026  LuKo
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Active when the page is opened with ?kiosk=1 or on localhost (the
// kiosk does both). The pointer is hidden at start and while the screen is
// touched; it shows again when a real mouse moves.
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

export function initKiosk() {
  if (!isKiosk(location.search, sessionStorage, location.hostname)) return false;
  const root = document.documentElement;
  const hide = () => root.classList.add('no-cursor');
  hide();
  addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'touch' || ev.pointerType === 'pen') hide();
  }, true);
  addEventListener('pointermove', (ev) => {
    if (ev.pointerType !== 'mouse') return;
    if (Math.abs(ev.movementX) + Math.abs(ev.movementY) >= 2) {
      root.classList.remove('no-cursor');
    }
  }, true);
  return true;
}
