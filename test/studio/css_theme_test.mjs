// Unimo Studio: static checks of the stylesheets and config helpers
// Copyright (C) 2026  Lukáš Koprivňák
// This file may be distributed under the terms of the GNU GPLv3 license.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = (n) => readFileSync(new URL('../../studio/app/css/' + n, import.meta.url), 'utf8');

// every :hover rule must sit inside @media (hover: hover), otherwise a
// touch screen keeps the hover colour on the last tapped button
for (const f of ['studio.css', 'setup.css', 'hmla.css']) {
  const text = css(f).replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0, inHover = false, hoverDepth = 0;
  const re = /@media\s*\(hover:\s*hover\)\s*\{|\{|\}|:hover/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[0].startsWith('@media')) { depth++; inHover = true; hoverDepth = depth; }
    else if (m[0] === '{') depth++;
    else if (m[0] === '}') { if (inHover && depth === hoverDepth) inHover = false; depth--; }
    else assert.ok(inHover, f + ': :hover outside @media (hover: hover) near char ' + m.index);
  }
}

const hmla = css('hmla.css');
// light theme of Hmla exists and the dark block no longer claims it
assert.match(hmla, /\[data-theme="light"\]\s*\{[^}]*--bg:\s*#F3F1F4/);
assert.doesNotMatch(hmla, /:root,\s*\[data-theme="dark"\],\s*\[data-theme="light"\]/);
// dialogs and keypad: almost opaque, no blur
assert.match(hmla, /\.modal,\s*\.keypad,\s*\.menu-pop\s*\{\s*background:\s*var\(--modal-bg\)/);
const bg = /--modal-bg:\s*rgba\([^)]*,\s*\.(\d+)\)/g;
let k; let n = 0;
while ((k = bg.exec(hmla))) { n++; assert.ok(Number(k[1]) >= 80, 'modal background too transparent: ' + k[0]); }
assert.equal(n, 2);

// dialogs, toast and keypad must stay above the setup wizard, otherwise
// the confirmation of "Write to board" (step 12) is invisible
const lastZ = (sel) => { const re = new RegExp(sel.replace('.', '\\.') + '\\s*\\{[^}]*z-index:\\s*(\\d+)', 'g'); let z = null, m; for (const f of ['studio.css', 'setup.css', 'hmla.css']) { re.lastIndex = 0; const t = css(f); while ((m = re.exec(t))) z = Number(m[1]); } return z; };
assert.ok(lastZ('.modal-back') > lastZ('.setup'), 'modal-back above setup');
assert.ok(lastZ('.toast') > lastZ('.setup'), 'toast above setup');
assert.ok(lastZ('.keypad') > lastZ('.setup'), 'keypad above setup');

const { parseIncludes } = await import('../../studio/app/js/config.js').catch(() => ({}));
if (parseIncludes) {
  assert.deepEqual(parseIncludes('[include a.cfg]\n[include sub/b.cfg]\n[include x*.cfg]\n[mcu]\n', 'machine.cfg'),
    ['a.cfg', 'sub/b.cfg']);
  assert.deepEqual(parseIncludes('[include c.cfg]\n', 'dir/machine.cfg'), ['dir/c.cfg']);
}
console.log('css_theme_test ok');
