// Unimo Studio: operator manual ("?"), opens at the screen in use
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// The text is help/<lang>.md, one chapter per "## Title {#id}". The same
// text makes the PDF (scripts/make-manual.mjs). The panel lies below the
// header, so E-STOP stays visible and works.

import { icon, ICONS } from './icons.js';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;',
  '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// **bold**, :power: = the icon of that name (icons.js)
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/:(\w+):/g, (m, n) => (ICONS.includes(n) ? icon(n) : m));

// [{id, title, html}] of the manual; img(name) = address of a picture
export function chapters(md, img, studio) {
  const out = [];
  let list = null;           // [tag, items]
  let para = [];
  let quote = [];
  let table = [];
  let cur = null;
  const add = (h) => { if (cur) cur.html += h; };
  const flush = () => {
    if (para.length) add('<p>' + inline(para.join(' ')) + '</p>');
    if (quote.length) {
      add('<blockquote>' + inline(quote.join(' ')) + '</blockquote>');
    }
    if (list) {
      add('<' + list[0] + '>' + list[1].map((x) => '<li>' + inline(x)
        + '</li>').join('') + '</' + list[0] + '>');
    }
    if (table.length) {
      const row = (r, tag) => '<tr>' + r.map((c) => '<' + tag + '>'
        + inline(c) + '</' + tag + '>').join('') + '</tr>';
      add('<table>' + row(table[0], 'th') + table.slice(1).map((r) =>
        row(r, 'td')).join('') + '</table>');
    }
    para = []; quote = []; table = []; list = null;
  };
  const text = String(md).replaceAll('{studio}', studio || 'Studio');
  for (const line of text.split(/\r?\n/)) {
    let m;
    if ((m = line.match(/^## (.+?) \{#([\w-]+)\}\s*$/))) {
      flush();
      cur = { id: m[2], title: m[1], html: '' };
      out.push(cur);
    } else if (!line.trim()) flush();
    else if ((m = line.match(/^!\[(.*?)\]\(([\w-]+)\)$/))) {
      flush();
      add('<img src="' + esc(img(m[2])) + '" alt="' + esc(m[1])
        + '" loading="lazy">');
    } else if ((m = line.match(/^> ?(.*)$/))) quote.push(m[1]);
    else if (line.startsWith('|')) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (!cells.every((c) => /^:?-+:?$/.test(c))) table.push(cells);
    } else if ((m = line.match(/^(-|\d+\.) (.*)$/))) {
      const tag = m[1] === '-' ? 'ul' : 'ol';
      if (list && list[0] !== tag) flush();
      if (para.length) flush();
      if (!list) list = [tag, []];
      list[1].push(m[2]);
    } else if (list) list[1][list[1].length - 1] += ' ' + line.trim();
    else para.push(line.trim());
  }
  flush();
  return out;
}

// The chapter of a screen: {tab, sub (Prepare, History), sec (Settings)}
export function chapterFor(where) {
  const { tab, sub, sec, estop } = where;
  if (estop) return 'trouble';
  if (where.offer) return 'offer';
  if (tab === 'prepare') return 'prep-' + (sub || 'import');
  if (tab === 'history') {
    return { cons: 'history-cons', quotes: 'history-quotes',
      customers: 'history-quotes' }[sub]
      || 'history';
  }
  if (tab === 'settings') {
    return { updates: 'updates', backups: 'backups', access: 'login',
      offers: 'set-offers' }[sec]
      || 'settings';
  }
  if (tab === 'print' || tab === 'tools') return 'other';
  return tab || 'run';
}

export class Help {
  // c: {$, t, lang(), studio(), where()}
  constructor(c) {
    this.c = c;
    this.cache = {};
    const { $ } = c;
    $('help-close').onclick = () => this.close();
    $('help-toc').onclick = (ev) => {
      const b = ev.target.closest('[data-ch]');
      if (b) this.show(b.dataset.ch);
    };
    $('help-pick').onchange = (ev) => this.show(ev.target.value);
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && this.isOpen()) this.close();
    });
  }

  isOpen() { return !this.c.$('help').hidden; }

  close() { this.c.$('help').hidden = true; }

  async load(lang) {
    if (!this.cache[lang]) {
      const r = await fetch('help/' + lang + '.md');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      this.cache[lang] = chapters(await r.text(),
        (n) => 'help/img/' + lang + '/' + n + '.jpg', this.c.studio());
    }
    return this.cache[lang];
  }

  async open(id) {
    const { $, t } = this.c;
    const lang = this.c.lang();
    $('help').hidden = false;
    $('help-pdf').href = 'help/manual-' + lang + '.pdf';
    try {
      this.list = await this.load(lang);
    } catch (e) {
      this.list = null;
      $('help-text').textContent = t('help_err');
      return;
    }
    $('help-toc').innerHTML = this.list.map((c) => '<button data-ch="'
      + esc(c.id) + '">' + esc(c.title) + '</button>').join('');
    $('help-pick').innerHTML = this.list.map((c) => '<option value="'
      + esc(c.id) + '">' + esc(c.title) + '</option>').join('');
    this.show(id || chapterFor(this.c.where()));
  }

  show(id) {
    const { $ } = this.c;
    if (!this.list) return;
    const c = this.list.find((x) => x.id === id) || this.list[0];
    $('help-text').innerHTML = '<h2>' + esc(c.title) + '</h2>' + c.html;
    $('help-text').scrollTop = 0;
    $('help-pick').value = c.id;
    for (const b of $('help-toc').children) {
      const on = b.dataset.ch === c.id;
      b.classList.toggle('sel', on);
      if (on) b.scrollIntoView({ block: 'nearest' });
    }
  }
}
