// Unimo Studio: numbers for people (decimal comma in Slovak)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// A length is shown with a decimal comma in the Slovak interface and with
// a point in the English one. No DOM and no other module, so the tests of
// the geometry can use it.

export function lang() {
  try {
    const s = JSON.parse(localStorage.getItem('unimo-studio-settings')
      || '{}');
    return s.lang === 'en' ? 'en' : 'sk';
  } catch (e) { return 'sk'; }
}

// v rounded to at most `digits` decimals (trailing zeros dropped)
export function dec(v, digits) {
  if (v === null || v === undefined || v === '' || Number.isNaN(+v)) return '';
  const k = Math.pow(10, digits === undefined ? 2 : digits);
  const s = String(Math.round(+v * k) / k);
  return lang() === 'en' ? s : s.replace('.', ',');
}

// v with exactly `digits` decimals
export function fix(v, digits) {
  const s = (+v).toFixed(digits);
  return lang() === 'en' ? s : s.replace('.', ',');
}

// "337 samostatných telies" / "2 samostatné telesá"
export function bodies(n) {
  if (lang() === 'en') return n + (n === 1 ? ' separate body' : ' separate bodies');
  if (n === 1) return n + ' samostatné teleso';
  return n + (n >= 2 && n <= 4 ? ' samostatné telesá' : ' samostatných telies');
}
