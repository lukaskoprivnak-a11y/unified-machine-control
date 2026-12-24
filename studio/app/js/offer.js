// Unimo Studio: price offer - items, totals, checks, PDF and CSV
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Pure functions, no DOM. The files for the customer are made only from
// the fields named in offerPdf() and offerCsv(): costs, rates, markup and
// margin never get into them.
import { Pdf } from './pdf.js';
import { cents, compare } from './cost.js';

export const COMPANY = {
  v: 1, name: '', address: '', ico: '', dic: '', icdph: '', reg: '',
  phone: '', email: '', web: '', iban: '', logo: null,
  vat_payer: true, vat: 23,
  prefix: 'CP', next_year: 0, next_n: 1,
  valid_days: 14, delivery: '', pay: '', note: '',
  issuers: {},             // {user: {name, phone, email, sign}}
};
export const CUSTOMER = { name: '', person: '', address: '', ico: '',
  dic: '', icdph: '', email: '' };
export const UNITS = ['ks', 'hod', 'm', 'm²', 'kg', 'km', 'kpl'];
const UNITS_EN = { ks: 'pcs', hod: 'h', kpl: 'set' };
export const STATES = ['draft', 'sent', 'accepted', 'rejected', 'replaced'];

const num = (v) => Math.max(0, Number(v) || 0);
const known = (v) => v !== null && v !== undefined && v !== '';

// The company data; the first time taken over from the rates of v0.5.0
export function withCompany(company, rates) {
  const o = Object.assign({}, COMPANY);
  if (company) return Object.assign(o, company,
    { issuers: Object.assign({}, company.issuers) });
  const r = rates || {};
  const f = r.firm || {};
  Object.assign(o, { name: f.name || '', address: f.address || '',
    logo: r.logo || null, issuers: {} });
  if (r.vat_payer !== undefined) o.vat_payer = !!r.vat_payer;
  if (r.vat !== undefined) o.vat = num(r.vat);
  if (r.valid_days) o.valid_days = num(r.valid_days);
  const ids = String(f.ids || '');
  const pick = (re) => ((ids.match(re) || [])[1] || '').trim();
  o.ico = pick(/(?:^|[^\p{L}])I[ČC]O[:\s]*([\d ]*\d)/iu);
  o.dic = pick(/(?:^|[^\p{L}])DI[ČC][:\s]*(\d+)/iu);
  o.icdph = pick(/\b([A-Z]{2}\d{8,12})\b/);
  const contact = String(f.contact || '');
  o.email = (contact.match(/[^\s,;]+@[^\s,;]+/) || [''])[0];
  o.phone = (contact.match(/\+?\d[\d /-]{6,}\d/) || [''])[0];
  return o;
}

export const isoDay = (ms) => {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
};
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDay(new Date(y, m - 1, d + n, 12).getTime());
}

// The items of a finished layout
export function partItems(calc, mat) {
  const thick = Number(mat.thickness) || 0;
  const name = String(mat.name || '').replace(
    /[\s,]*\d+(?:[.,]\d+)?\s*mm\s*$/i, '');
  return calc.items.map((q) => ({ kind: 'part', name: q.name, note: '',
    material: name, steel: ['s235', 's355'].includes(mat.material),
    thickness: thick, w: q.w, h: q.h, kg: q.kg, qty: q.qty, calc_qty: q.qty,
    mj: 'ks', unit: q.unit, calc_unit: q.unit, cost: q.cost }));
}

export function ownItem(name, mj) {
  return { kind: 'own', name: name || '', note: '', qty: 1, mj: mj || 'ks',
    unit: 0, cost: null };
}

// d: {company, user, now (ms), lang, job_no, calc, mat, rates}
export function newOffer(d) {
  const c = d.company;
  const date = isoDay(d.now);
  const r = d.rates || {};
  return { v: 1, lang: d.lang || 'sk', job_no: d.job_no || '',
    date, valid: addDays(date, num(c.valid_days)), delivery: c.delivery,
    pay: c.pay, note: c.note, customer: Object.assign({}, CUSTOMER),
    issuer: issuerOf(c, d.user), show_kg: false,
    currency: r.currency || 'EUR', min_price: num(r.min_price),
    markup: num(r.margin), discount: { kind: 'pct', value: 0 },
    items: d.calc ? partItems(d.calc, d.mat) : [],
    // for the comparison with the runs of the job
    calc: d.calc || null,
    rates: d.calc ? Object.assign({}, r, { logo: null, firm: {} }) : null };
}

export function issuerOf(company, user) {
  const key = user || '-';
  const i = company.issuers[key] || {};
  return { key, name: i.name || user || '', phone: i.phone || '',
    email: i.email || '', sign: !!i.sign };
}

// The same content as a new offer: its own number, dates from today
export function copyOffer(o, company, now) {
  const n = JSON.parse(JSON.stringify(o));
  for (const k of ['id', 'number', 'version', 'state', 'ts', 'user',
    'frozen', 'actual', 'job_no']) delete n[k];
  n.job_no = '';
  n.date = isoDay(now);
  n.valid = addDays(n.date, num(company.valid_days));
  return n;
}

export const lineTotal = (it) => cents(num(it.unit) * num(it.qty));
// VAT follows the company; a sent offer keeps the state of its day
export const vatOf = (o, company) => {
  const c = o.frozen || company;
  return { payer: !!c.vat_payer, rate: num(c.vat) };
};

export function totals(o, company) {
  const sub = cents(o.items.reduce((s, it) => s + lineTotal(it), 0));
  const d = o.discount || {};
  const disc = Math.min(sub, cents(d.kind === 'eur' ? num(d.value)
    : sub * Math.min(100, num(d.value)) / 100));
  const net = cents(sub - disc);
  const v = vatOf(o, company);
  const vat = v.payer ? cents(net * v.rate / 100) : 0;
  const costOf = (kind) => o.items.filter((it) => it.kind === kind)
    .reduce((s, it) => s + num(it.cost) * num(it.qty), 0);
  const parts = costOf('part');
  const own = costOf('own');
  const tubes = costOf('profile');
  const cost = parts + own + tubes;
  const profit = net - cost;
  return { sub, disc, net, vat, total: cents(net + vat), payer: v.payer,
    rate: v.rate, parts, own, tubes, cost, profit,
    markup: cost > 0 ? profit / cost : null,
    margin: net > 0 ? profit / net : null };
}

// Price changed by hand against the calculated one
export const isManual = (it) => it.kind === 'part'
  && cents(num(it.unit)) !== cents(num(it.calc_unit));
export function itemMargin(it) {
  const u = num(it.unit);
  return known(it.cost) && u > 0 ? (u - num(it.cost)) / u : null;
}

// What the admin should look at: keys of texts
export function warnings(o, company) {
  const s = totals(o, company);
  const w = [];
  if (o.items.length && s.net < s.cost - 0.005) w.push('below_cost');
  if (o.items.length && s.net < num(o.min_price)) w.push('below_min');
  if (o.items.some((it) => it.kind === 'own' && !known(it.cost))) {
    w.push('own_cost');
  }
  if (o.items.some((it) => it.kind === 'part'
    && num(it.qty) !== num(it.calc_qty))) w.push('qty');
  if ((o.calc && o.calc.missing && o.calc.missing.length)
    || (o.profile_missing && o.profile_missing.length)) w.push('rates');
  return w;
}

// What is missing on the paper itself; no money here
export function gaps(o, company) {
  const c = o.frozen || company;
  const k = o.customer || {};
  const w = [];
  if (!c.name || !c.address || !c.ico) w.push('company');
  if (!k.name) w.push('customer');
  else if (!k.address) w.push('customer_address');
  if (!o.items.length) w.push('items');
  if (o.items.some((it) => !String(it.name).trim() || !(num(it.qty) > 0))) {
    w.push('item_empty');
  }
  return w;
}

// The company data fixed in a sent offer: only what the paper shows
export function freeze(o, company) {
  const f = {};
  for (const k of ['name', 'address', 'ico', 'dic', 'icdph', 'reg', 'phone',
    'email', 'web', 'iban', 'logo', 'vat_payer', 'vat']) f[k] = company[k];
  const i = company.issuers[(o.issuer || {}).key] || {};
  f.sign = o.issuer && o.issuer.sign && i.sign ? i.sign : null;
  return f;
}

// The runs of the job against the offer: like compare() of a quote, with
// the agreed price and the costs of the own items
export function compareOffer(o) {
  if (!o.calc || !o.rates) return null;
  const s = totals(o, o.frozen || COMPANY);
  const r = compare({ calc: o.calc, rates: o.rates, actual: o.actual });
  const plan = { cost: o.calc.cost + s.own };
  plan.profit = s.net - plan.cost;
  if (!r) return { plan, real: null };
  const cost = r.cost + s.own;
  return { plan, real: Object.assign({}, r, { cost, profit: s.net - cost,
    money: plan.cost > 0 ? cost / plan.cost - 1 : null }) };
}

// A quote saved by v0.5.0, for the same paper
export function fromQuote(q) {
  const r = q.rates || {};
  const c = q.calc;
  const lines = String(q.customer || '').split('\n');
  const date = isoDay(q.ts * 1000);
  return { number: q.job_no, version: 1, lang: q.lang || 'sk', job_no: '',
    date, valid: addDays(date, num(r.valid_days)), delivery: '', pay: '',
    note: q.note || '', customer: Object.assign({}, CUSTOMER, {
      name: lines[0], address: lines.slice(1).join('\n') }),
    issuer: null, show_kg: true, currency: r.currency || 'EUR',
    discount: { kind: 'pct', value: 0 },
    items: partItems(c, { name: q.material, thickness: q.thickness }),
    calc: c };
}

// ---- the paper ------------------------------------------------------------
// [Slovak, English]
const T = {
  title: ['Cenová ponuka', 'Quotation'],
  no: ['č. {n}', 'No. {n}'],
  version: ['verzia {v}', 'version {v}'],
  supplier: ['Dodávateľ', 'Supplier'],
  customer: ['Zákazník', 'Customer'],
  person: ['Kontakt: {v}', 'Contact: {v}'],
  ico: ['IČO: {v}', 'Company ID: {v}'],
  dic: ['DIČ: {v}', 'Tax ID: {v}'],
  icdph: ['IČ DPH: {v}', 'VAT ID: {v}'],
  phone: ['Tel.: {v}', 'Phone: {v}'],
  iban: ['IBAN: {v}', 'IBAN: {v}'],
  date: ['Dátum', 'Date'],
  valid: ['Platí do', 'Valid until'],
  delivery: ['Termín dodania', 'Delivery'],
  job: ['Číslo zákazky', 'Job number'],
  item: ['Položka', 'Item'],
  qty: ['Počet', 'Quantity'],
  unit: ['Cena/MJ', 'Unit price'],
  unit_net: ['Cena/MJ bez DPH', 'Unit price excl. VAT'],
  sum: ['Spolu', 'Total'],
  sum_net: ['Spolu bez DPH', 'Total excl. VAT'],
  steel: ['Oceľ {v}', 'Steel {v}'],
  k_tube: ['Rúra', 'Tube'],
  k_rect: ['Jokel', 'Rectangular tube'],
  kg: ['{v} kg/ks', '{v} kg/pc'],
  sub: ['Medzisúčet', 'Subtotal'],
  disc: ['Zľava', 'Discount'],
  net: ['Základ dane', 'Net amount'],
  vat: ['DPH {p} %', 'VAT {p} %'],
  total: ['Cena spolu s DPH', 'Total incl. VAT'],
  total_no: ['Cena spolu', 'Total price'],
  novat: ['Nie som platiteľ DPH', 'Not registered for VAT'],
  pay: ['Platobné podmienky', 'Payment terms'],
  note: ['Poznámka', 'Note'],
  issued: ['Vystavil', 'Issued by'],
  sign: ['Podpis a pečiatka', 'Signature and stamp'],
  page: ['Strana {a} z {b}', 'Page {a} of {b}'],
};

function tr(lang, key, args) {
  let s = T[key][lang === 'en' ? 1 : 0];
  for (const [k, v] of Object.entries(args || {})) {
    s = s.replace('{' + k + '}', () => v);
  }
  return s;
}

export function money(v, lang) {
  const [a, b] = Math.abs(v).toFixed(2).split('.');
  const g = a.replace(/\B(?=(\d{3})+$)/g, lang === 'en' ? ',' : '\u00a0');
  return (v < 0 && Number(v.toFixed(2)) ? '-' : '') + g
    + (lang === 'en' ? '.' : ',') + b;
}
export function dec(v, n, lang) {
  const s = v.toFixed(n);
  return lang === 'en' ? s : s.replace('.', ',');
}
// up to n decimals, no zeros at the end
export const short = (v, n, lang) => dec(Number(num(v).toFixed(n)), n, lang)
  .replace(/([.,]\d*?)0+$/, '$1').replace(/[.,]$/, '');
export const symbol = (c) => (c === 'EUR' ? '€' : c);
export const showDay = (iso) => {
  const m = String(iso || '').match(/^(\d{4})-(\d\d)-(\d\d)$/);
  return m ? Number(m[3]) + '. ' + Number(m[2]) + '. ' + m[1] : '';
};
export const unitName = (u, lang) => (lang === 'en' && UNITS_EN[u]) || u;

// Tube or rectangular tube: section, material, length (both when slanted),
// weight of a piece, note
function profileText(it, l, showKg) {
  const out = [tr(l, it.kindOf === 'rect' ? 'k_rect' : 'k_tube') + ' '
    + (it.dims || '')];
  if (it.material) {
    out.push(it.steel && /^S\d/.test(it.material)
      ? tr(l, 'steel', { v: it.material }) : it.material);
  }
  if (it.length > 0) {
    out.push(short(it.length, 2, l) + (it.lengthShort > 0
      ? ' / ' + short(it.lengthShort, 2, l) : '') + ' mm');
  }
  if (showKg && it.kg > 0) out.push(tr(l, 'kg', { v: dec(it.kg, 2, l) }));
  if (it.note) out.push(it.note);
  return out.join(', ');
}

// Pieces, kilograms and metres of an offer, sheets and tubes apart
export function offerStats(o) {
  const z = () => ({ pcs: 0, kg: 0, m: 0 });
  const r = { sheet: z(), profile: z() };
  for (const it of o.items || []) {
    const q = num(it.qty);
    if (it.kind === 'part') {
      r.sheet.pcs += q;
      r.sheet.kg += num(it.kg) * q;
    } else if (it.kind === 'profile') {
      r.profile.pcs += q;
      r.profile.kg += num(it.kg) * q;
      r.profile.m += num(it.m) * q;
    }
  }
  return r;
}

// Material, thickness, size and weight of a part, or the note
export function itemText(it, o) {
  const l = o.lang;
  if (it.kind === 'profile') return profileText(it, l, o.show_kg);
  if (it.kind !== 'part') return it.note || '';
  const out = [];
  if (it.material) {
    out.push(it.steel && /^S\d/.test(it.material)
      ? tr(l, 'steel', { v: it.material }) : it.material);
  }
  if (it.thickness > 0) out.push(short(it.thickness, 2, l) + ' mm');
  if (it.w > 0 && it.h > 0) {
    out.push(short(it.w, 1, l) + ' × ' + short(it.h, 1, l) + ' mm');
  }
  if (o.show_kg && it.kg > 0) {
    out.push(tr(l, 'kg', { v: dec(it.kg, 2, l) }));
  }
  if (it.note) out.push(it.note);
  return out.join(', ');
}

const parties = (o, c, payer) => {
  const t = (k, v) => (v ? tr(o.lang, k, { v }) : '');
  const ids = (x) => [[t('ico', x.ico), t('dic', x.dic)].filter((s) => s)
    .join(' · '), payer ? t('icdph', x.icdph) : ''];
  const k = o.customer || {};
  return { from: [c.address, ...ids(c), c.reg, t('phone', c.phone), c.email,
    c.web, t('iban', c.iban)].filter((s) => s),
  to: [t('person', k.person), k.address, ...ids(k), k.email]
    .filter((s) => s) };
};
export const fullNumber = (o) => (o.number || '')
  + (o.version > 1 ? ' · ' + tr(o.lang, 'version', { v: o.version }) : '');
const discText = (o) => tr(o.lang, 'disc') + (o.discount.kind === 'pct'
  ? ' ' + short(o.discount.value, 2, o.lang) + ' %' : '');

// Draws into p (a Pdf or anything with its text, line, box, jpeg, wrap)
export function draw(p, o, company) {
  const c = o.frozen || company;
  const s = totals(o, c);
  const l = o.lang;
  const t = (k, a) => tr(l, k, a);
  const cur = ' ' + symbol(o.currency);
  const eur = (v) => money(v, l) + cur;
  const L = 18;
  const R = 192;
  const END = 272;
  const gray = [0.42, 0.42, 0.45];
  const picture = (m, x, y, mw, mh, right) => {
    if (!m || !m.jpeg || !(m.w > 0) || !(m.h > 0)) return;
    const k = Math.min(mw / m.w, mh / m.h);
    p.jpeg(Uint8Array.from(atob(m.jpeg), (ch) => ch.charCodeAt(0)), m.w, m.h,
      right ? x + (mw - m.w * k) / 2 : x, y, m.w * k, m.h * k, m.jpeg);
  };
  picture(c.logo, L, 13, 60, 18);
  p.text(R, 20, t('title'), { size: 18, bold: true, align: 'right' });
  p.text(R, 27.5, t('no', { n: fullNumber(o) }), { size: 12, bold: true,
    align: 'right' });
  p.line(L, 35, R, 35, 0.4);
  const who = parties(o, c, s.payer);
  const column = (x, head, name, rows) => {
    let y = 42;
    p.text(x, y, head, { size: 8, color: gray });
    y += 5.5;
    for (const q of p.wrap(name || '–', 80, 11, true)) {
      p.text(x, y, q, { size: 11, bold: true });
      y += 5;
    }
    for (const r of rows) {
      for (const q of p.wrap(r, 80, 9)) {
        p.text(x, y, q, { size: 9 });
        y += 4.4;
      }
    }
    return y;
  };
  let y = Math.max(column(L, t('supplier'), c.name, who.from),
    column(108, t('customer'), (o.customer || {}).name, who.to)) + 3;
  const facts = [[t('date'), showDay(o.date)], [t('valid'),
    showDay(o.valid)], [t('delivery'), o.delivery],
  [t('job'), o.job_no !== o.number ? o.job_no : '']].filter((q) => q[1])
    .map(([k, v]) => [k, p.wrap(v, 40, 10, true).slice(0, 3)]);
  const high = Math.max(1, ...facts.map((q) => q[1].length));
  p.box(L, y, R - L, 8.4 + high * 4.6, 0.95);
  facts.forEach(([k, v], i) => {
    p.text(L + 3 + i * 43.5, y + 4.8, k, { size: 8, color: gray });
    v.forEach((q, j) => p.text(L + 3 + i * 43.5, y + 9.8 + j * 4.6, q,
      { size: 10, bold: true }));
  });
  y += 16.4 + high * 4.6;
  const cols = [[L + 1, 'left', t('item')], [128, 'right', t('qty')],
    [158, 'right', t(s.payer ? 'unit_net' : 'unit')],
    [R - 1, 'right', t(s.payer ? 'sum_net' : 'sum')]];
  const head = () => {
    cols.forEach(([x, align, k]) => p.text(x, y, k, { size: 8.5, align,
      bold: true }));
    p.line(L, y + 2.2, R, y + 2.2, 0.3);
    y += 8;
  };
  // a new page when h mm do not fit any more
  const room = (h) => {
    if (y + h <= END) return false;
    p.newPage();
    p.text(L, 17, t('title') + ' ' + fullNumber(o), { size: 9, color: gray });
    p.line(L, 20, R, 20, 0.1, 0.75);
    y = 28;
    return true;
  };
  head();
  for (const it of o.items) {
    const name = p.wrap(it.name, 88, 10, true);
    const text = itemText(it, o);
    const more = text ? p.wrap(text, 88, 8.5) : [];
    // a very long note goes over the end of the page line by line
    if (room(Math.min(60, (name.length + more.length) * 4.4 + 1))) head();
    [short(it.qty, 3, l) + ' ' + unitName(it.mj, l), eur(num(it.unit)),
      eur(lineTotal(it))].forEach((q, i) => p.text(cols[i + 1][0], y, q,
      { size: 10, align: 'right' }));
    name.forEach((q, i) => {
      if (i) { y += 4.4; if (room(2)) head(); }
      p.text(L + 1, y, q, { size: 10, bold: true });
    });
    more.forEach((q) => {
      y += 4.4;
      if (room(2)) head();
      p.text(L + 1, y, q, { size: 8.5, color: gray });
    });
    p.line(L, y + 2.6, R, y + 2.6, 0.1, 0.8);
    y += 8;
  }
  // the sums stay together
  room((s.disc ? 12 : 0) + (s.payer ? 12 : 6) + 12);
  y += 1;
  const sum = (k, v, bold) => {
    const size = bold ? 12 : 10;
    p.text(158, y, k, { size, bold, align: 'right' });
    p.text(R - 1, y, eur(v), { size, bold, align: 'right' });
    y += bold ? 7 : 5.8;
  };
  const final = (k) => {
    y += 1.5;
    p.box(100, y - 6, R - 100, 9, 0.92);
    sum(k, s.total, true);
  };
  if (s.disc) { sum(t('sub'), s.sub); sum(discText(o), -s.disc); }
  if (s.payer) {
    sum(t('net'), s.net);
    sum(t('vat', { p: short(s.rate, 1, l) }), s.vat);
    final(t('total'));
  } else {
    final(t('total_no'));
    p.text(R - 1, y - 0.5, t('novat'), { size: 9, align: 'right' });
    y += 4;
  }
  y += 6;
  const block = (k, v) => {
    if (!v) return;
    room(10);
    p.text(L, y, k, { size: 8, color: gray });
    y += 4.8;
    for (const q of p.wrap(v, R - L, 9.5)) {
      room(4);
      p.text(L, y, q, { size: 9.5 });
      y += 4.6;
    }
    y += 2.5;
  };
  block(t('pay'), o.pay);
  block(t('note'), o.note);
  const by = o.issuer || {};
  if (by.name || c.sign) {
    room(26);
    y += 2;
    p.text(L, y, t('issued'), { size: 8, color: gray });
    [by.name, by.phone, by.email].filter((q) => q).forEach((q, i) =>
      p.text(L, y + 5 + i * 4.6, q, { size: i ? 9 : 10, bold: !i }));
    if (c.sign) picture(c.sign, 130, y - 3, 62, 20, true);
    p.line(130, y + 18, R, y + 18, 0.2, 0.5);
    p.text(161, y + 22, t('sign'), { size: 8, color: gray, align: 'center' });
  }
  const foot = [c.name, t('iban', { v: c.iban })].filter((q, i) =>
    (i ? c.iban : q)).join('   |   ');
  p.pages.forEach((ops, i) => {
    p.toPage(i);
    p.line(L, 280, R, 280, 0.1, 0.75);
    p.text(L, 284.5, p.wrap(foot, 145, 7.5)[0], { size: 7.5, color: gray });
    p.text(R, 284.5, t('page', { a: i + 1, b: p.pages.length }),
      { size: 7.5, color: gray, align: 'right' });
  });
}

// Remembers what is drawn, so the preview is the same as the file
class Paper extends Pdf {
  newPage() {
    super.newPage();
    this.seen = this.seen || [];
    this.cur = [];
    this.seen.push(this.cur);
  }

  toPage(i) { this.out = this.pages[i]; this.cur = this.seen[i]; }

  text(x, y, s, o) { super.text(x, y, s, o); this.cur.push(['t', x, y, s, o]); }

  line(...a) { super.line(...a); this.cur.push(['l', ...a]); }

  box(...a) { super.box(...a); this.cur.push(['b', ...a]); }

  jpeg(bytes, pw, ph, x, y, w, h, b64) {
    super.jpeg(bytes, pw, ph, x, y, w, h);
    this.cur.push(['j', x, y, w, h, b64]);
  }
}

const xml = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;',
  '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const n2 = (v) => String(Math.round(v * 1000) / 1000);
function svg(ops) {
  const rgb = (q) => 'rgb(' + q.map((v) => Math.round(v * 255)).join(',')
    + ')';
  const anchor = { right: 'end', center: 'middle' };
  return '<svg class="paper" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '
    + '210 297"><rect width="210" height="297" fill="#fff"/>'
    + ops.map(([k, x, y, a, b, c, d]) => {
      if (k === 't') {
        if (!a) return '';
        return '<text x="' + n2(x) + '" y="' + n2(y) + '" font-size="'
          + n2(b.size * 25.4 / 72) + '"' + (b.bold ? ' font-weight="700"'
          : '') + (anchor[b.align] ? ' text-anchor="' + anchor[b.align]
            + '"' : '') + ' fill="' + rgb(b.color || [0, 0, 0]) + '">'
          + xml(a) + '</text>';
      }
      if (k === 'l') {
        return '<path d="M' + n2(x) + ' ' + n2(y) + 'L' + n2(a) + ' ' + n2(b)
          + '" stroke="' + rgb([d || 0, d || 0, d || 0]) + '" stroke-width="'
          + n2(c || 0.2) + '"/>';
      }
      if (k === 'b') {
        return '<rect x="' + n2(x) + '" y="' + n2(y) + '" width="' + n2(a)
          + '" height="' + n2(b) + '" fill="' + rgb([c, c, c]) + '"/>';
      }
      return '<image x="' + n2(x) + '" y="' + n2(y) + '" width="' + n2(a)
        + '" height="' + n2(b) + '" preserveAspectRatio="none" '
        + 'href="data:image/jpeg;base64,' + xml(c) + '"/>';
    }).join('') + '</svg>';
}

// -> {pdf: Uint8Array, pages: [svg]}; fonts: {regular, bold}
export function offerPdf(o, company, fonts) {
  const c = o.frozen || Object.assign({}, company,
    { sign: freeze(o, company).sign });
  const p = new Paper(fonts, { title: tr(o.lang, 'title') + ' '
    + fullNumber(o), author: c.name });
  draw(p, o, c);
  return { pdf: p.save(), pages: p.seen.map(svg) };
}

export const fileName = (o) => 'ponuka-' + String(o.number || '')
  .replace(/[^\w.-]+/g, '_') + (o.version > 1 ? '-v' + o.version : '');

// Like the CSV of the work log: BOM, ";", decimal comma - opens correctly
// in Excel and Numbers with the Slovak settings
export function offerCsv(o, company) {
  const c = o.frozen || company;
  const s = totals(o, c);
  const t = (k, a) => tr(o.lang, k, a);
  const n = (v) => v.toFixed(2).replace('.', ',');
  const cell = (v) => {
    let q = String(v === undefined || v === null ? '' : v);
    // a name must not run as a formula in the table
    if (/^[=+\-@\t\r]/.test(q) && !/^-?[\d,]+$/.test(q)) q = "'" + q;
    return /[";\r\n]/.test(q) ? '"' + q.replace(/"/g, '""') + '"' : q;
  };
  const who = parties(o, c, s.payer);
  const cur = ' (' + o.currency + ')';
  const rows = [[t('title'), fullNumber(o)], [t('date'), showDay(o.date)],
    [t('valid'), showDay(o.valid)], [t('supplier'), c.name, ...who.from],
    [t('customer'), (o.customer || {}).name, ...who.to]];
  if (o.delivery) rows.push([t('delivery'), o.delivery]);
  if (o.job_no && o.job_no !== o.number) rows.push([t('job'), o.job_no]);
  rows.push([], [t('item'), '', t('qty'), '',
    t(s.payer ? 'unit_net' : 'unit') + cur,
    t(s.payer ? 'sum_net' : 'sum') + cur]);
  for (const it of o.items) {
    rows.push([it.name, itemText(it, o), short(it.qty, 3, 'sk'),
      unitName(it.mj, o.lang), n(num(it.unit)), n(lineTotal(it))]);
  }
  const sum = (k, v) => rows.push([k, '', '', '', '', n(v)]);
  rows.push([]);
  if (s.disc) { sum(t('sub'), s.sub); sum(discText(o), -s.disc); }
  if (s.payer) {
    sum(t('net'), s.net);
    sum(t('vat', { p: short(s.rate, 1, o.lang) }), s.vat);
    sum(t('total'), s.total);
  } else {
    sum(t('total_no'), s.total);
    rows.push([t('novat')]);
  }
  if (o.pay) rows.push([], [t('pay'), o.pay]);
  if (o.note) rows.push([], [t('note'), o.note]);
  return '\ufeff' + rows.map((x) => x.map(cell).join(';')).join('\r\n')
    + '\r\n';
}
