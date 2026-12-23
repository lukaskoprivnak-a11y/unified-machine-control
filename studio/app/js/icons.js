// Unimo Studio: icons drawn as inline SVG
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The panel of the machine has no emoji font: a character like a lock or
// the power sign shows as an empty box there. Every pictogram of the
// interface is therefore drawn here, in the colour of the text around it
// (test/studio/icons_test.mjs refuses such characters in the sources).
const LINE = 'fill="none" stroke="currentColor" stroke-width="2.2" '
  + 'stroke-linecap="round" stroke-linejoin="round"';

const SHAPES = {
  lock: '<rect x="5" y="11" width="14" height="9.5" rx="2"/>'
    + '<path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.6-4 3.6-6 7.5-6'
    + 's6.9 2 7.5 6"/>',
  power: '<path d="M12 3v9"/><path d="M7 6.3a8 8 0 1 0 10 0"/>',
  restart: '<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4"/>'
    + '<path d="M19.5 3.5v4.5H15"/>',
  turnLeft: '<path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4"/>'
    + '<path d="M4.5 3.5v4.5H9"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  warn: '<path d="M12 4L2.8 20h18.4z"/><path d="M12 10v4.5M12 17.3v.1"/>',
  dot: '<circle cx="12" cy="12" r="5" fill="currentColor"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  back: '<path d="M9 5h11.5v14H9l-6-7z"/><path d="M12 9.5l5 5M17 9.5l-5 5"/>',
};

export const ICONS = Object.keys(SHAPES);

export function icon(name) {
  return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" ' + LINE
    + '>' + SHAPES[name] + '</svg>';
}

// Icons of the page itself: <i data-ic="power"></i>
export function fillIcons(root) {
  root.querySelectorAll('[data-ic]').forEach((el) => {
    el.innerHTML = icon(el.dataset.ic);
  });
}
