// Unimo Studio: simple (2D) or full 3D drawing - by device and by choice
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import * as settings from './settings.js';

// 'auto' | 'on' | 'off' (the choice of the operator on this device)
export function viewChoice() {
  const v = settings.get('view3d');
  return v === 'on' || v === 'off' ? v : 'auto';
}

// a weak device: a Linux ARM computer (the Raspberry kiosk) or very few cores
export function weakDevice() {
  const ua = (navigator.userAgent || '') + ' ' + (navigator.platform || '');
  const arm = /Linux/.test(ua) && /(arm|aarch64)/i.test(ua)
    && !/Android/.test(ua);
  const few = (navigator.hardwareConcurrency || 4) <= 2;
  return arm || few;
}

export function simpleView() {
  const c = viewChoice();
  if (c === 'on') return false;
  if (c === 'off') return true;
  return weakDevice();
}
