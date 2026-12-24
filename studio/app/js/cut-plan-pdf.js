// Unimo Studio: the cutting plan of bars as a PDF (A4, to print)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Only what the operator needs at the saw/CNC table: the numbers of all
// cuts, bar by bar. No company, customer, summary or drawing of the bar.
// Slovak by default, English when the interface is English.
import { Pdf } from './pdf.js';
import { fix, lang } from './fmt.js';

const TXT = {
  title: ['Rezný plán', 'Cutting plan'],
  date: ['Dátum', 'Date'],
  how_h: ['Ako čítať tabuľku', 'How to read the table'],
  how: ['Miery Od a Do sú v mm od pôvodného voľného konca tyče (nula) po '
    + 'jednej priamke na strane 1, na tej strane, kde sú kusy A dlhšie. '
    + 'Rez 0 je zarovnanie začiatku tyče: zarovnanie {start} mm a šírka '
    + 'rezu {kerf} mm. Za každým kusom, aj za posledným, sa odreže šírka '
    + 'rezu. Šikmý rez je zdieľaný: ukončí kus A (otočenie 0°) a začne kus '
    + 'B (otočenie 180°), preto je jeho šírka po tyči väčšia než šírka '
    + 'rezu: šírka rezu ÷ cos(uhol). Posledných {chuck} mm tyče drží '
    + 'skľučovadlo, nedajú sa odrezať a sú súčasťou zvyšku.',
  'The measures From and To are in mm from the original free end of the '
    + 'bar (zero), along one straight line on side 1, the side where the '
    + 'pieces A are longer. Cut 0 squares the start of the bar: squaring '
    + '{start} mm and the kerf {kerf} mm. A kerf follows every piece, also '
    + 'the last one. A slanted cut is shared: it ends a piece A (turned '
    + '0°) and starts a piece B (turned 180°), so its width along the bar '
    + 'is larger than the kerf: kerf ÷ cos(angle). The last {chuck} mm are '
    + 'held by the chuck, they cannot be cut and belong to the remainder.'],
  bar: ['Tyč {n}', 'Bar {n}'],
  new_bar: ['nová tyč {len} mm', 'new bar {len} mm'],
  rest_bar: ['zvyšok {id}, {len} mm', 'remnant {id}, {len} mm'],
  mat: ['materiál {m}', 'material {m}'],
  c_no: ['Rez', 'Cut'],
  c_what: ['Čo', 'What'],
  c_angle: ['Uhol', 'Angle'],
  c_from: ['Od', 'From'],
  c_width: ['Šírka rezu', 'Kerf'],
  c_to: ['Do', 'To'],
  c_len: ['Dĺžka kusa', 'Piece length'],
  c_piece: ['Kus', 'Piece'],
  c_turn: ['Otočenie', 'Turn'],
  w_square: ['Zarovnanie', 'Squaring'],
  w_slant: ['Šikmý rez', 'Slanted cut'],
  w_straight: ['Rovný rez', 'Straight cut'],
  rest: ['Zvyšok tyče: {rest} mm, z toho {chuck} mm pri skľučovadle '
    + '(neodrezateľných).', 'Remainder of the bar: {rest} mm, {chuck} mm '
    + 'of it at the chuck (cannot be cut).'],
  page: ['Strana {n} z {m}', 'Page {n} of {m}'],
};

function tr(l, key, args) {
  let s = TXT[key][l === 'en' ? 1 : 0];
  for (const [k, v] of Object.entries(args || {})) {
    s = s.split('{' + k + '}').join(String(v));
  }
  return s;
}

// columns: [title key, width mm, align]
const COLS = [['c_no', 10, 'right'], ['c_what', 28, 'left'],
  ['c_angle', 14, 'right'], ['c_from', 24, 'right'],
  ['c_width', 20, 'right'], ['c_to', 24, 'right'],
  ['c_len', 28, 'right'], ['c_piece', 20, 'left'],
  ['c_turn', 14, 'right']];
const X0 = 15;
const ROW = 6;
const BOTTOM = 280;

// plan: the result of buildPlan; fonts: {regular, bold} (ArrayBuffer);
// info: {date: 'YYYY-MM-DD', lang}
export function cutPlanPdf(plan, fonts, info) {
  const l = (info && info.lang) || lang();
  const T = (k, a) => tr(l, k, a);
  const n2 = (v) => fix(v, 2);
  const o = plan.opts;
  const pdf = new Pdf(fonts, { title: T('title'), author: '' });
  let y = 20;
  pdf.text(X0, y, T('title'), { size: 18, bold: true });
  pdf.text(210 - X0, y, T('date') + ': ' + ((info && info.date) || ''),
    { size: 10, align: 'right' });
  y += 8;
  pdf.text(X0, y, T('how_h'), { size: 10, bold: true });
  y += 5;
  const how = pdf.wrap(T('how', { start: fix(o.start, 0).replace(
    /[.,]0+$/, ''), kerf: String(o.kerf).replace('.', l === 'en' ? '.' : ','),
  chuck: fix(o.chuck, 0) }), 180, 9);
  how.forEach((ln) => { pdf.text(X0, y, ln, { size: 9 }); y += 4.2; });
  y += 4;

  const head = () => {
    pdf.box(X0, y - 4.2, 180, ROW, 0.9);
    let x = X0;
    for (const [k, w, al] of COLS) {
      pdf.text(al === 'right' ? x + w - 1 : x + 1, y, T(k),
        { size: 8.5, bold: true, align: al });
      x += w;
    }
    y += ROW;
  };
  const room = (h) => {
    if (y + h <= BOTTOM) return false;
    pdf.newPage();
    y = 20;
    return true;
  };

  for (const bar of plan.bars) {
    const g = plan.groups.find((x) => x.key === bar.group);
    room(ROW * 4);
    const src = bar.restId ? T('rest_bar', { id: bar.restLabel || bar.restId,
      len: n2(bar.length) }) : T('new_bar', { len: n2(bar.length) });
    const what = [T('bar', { n: bar.no }),
      (g.kind === 'tube' ? 'Rúra ' : 'Jokel ') + g.dims, src];
    if (l === 'en') what[1] = (g.kind === 'tube' ? 'Tube ' : 'Rect. tube ')
      + g.dims;
    if (g.material) what.push(T('mat', { m: g.material }));
    pdf.text(X0, y, what.join('  ·  '), { size: 11, bold: true });
    y += 7;
    head();
    for (const c of bar.cuts) {
      if (room(ROW)) {
        head();
      }
      const len = c.lens ? (c.lens.short !== null && c.lens.short !== undefined
        ? n2(c.lens.long) + ' / ' + n2(c.lens.short) : n2(c.lens.long)) : '';
      const cells = [String(c.no), T('w_' + c.kind),
        c.kind === 'square' ? '' : fix(c.angle, 0) + '°',
        n2(c.from), n2(c.width), n2(c.to), c.label ? len : '',
        c.label, c.turn === null || c.turn === undefined ? ''
          : c.turn + '°'];
      let x = X0;
      COLS.forEach(([, w, al], i) => {
        pdf.text(al === 'right' ? x + w - 1 : x + 1, y, cells[i],
          { size: 9 , align: al });
        x += w;
      });
      pdf.line(X0, y + 1.8, X0 + 180, y + 1.8, 0.1, 0.8);
      y += ROW;
    }
    room(ROW * 2);
    y += 2;
    pdf.text(X0, y, T('rest', { rest: n2(bar.rest), chuck: fix(bar.chuck, 0)
      .replace(/[.,]0+$/, '') }), { size: 10, bold: true });
    y += 12;
  }
  const count = pdf.pages.length;
  pdf.pages.forEach((ops, i) => {
    pdf.out = ops;
    pdf.text(210 - X0, 290, T('page', { n: i + 1, m: count }),
      { size: 8, align: 'right', color: [0.4, 0.4, 0.4] });
  });
  return pdf.save();
}
