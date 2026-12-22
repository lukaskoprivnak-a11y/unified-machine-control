// Unimo Studio: a small writer of PDF files
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Text with embedded TrueType fonts (all Slovak letters, the text can be
// selected and searched), lines and filled boxes on A4 pages. Written
// from the PDF 1.7 and OpenType specifications. No DOM. Units are
// millimetres from the upper left corner of the page.

const MM = 72 / 25.4;
const W = 210;
const H = 297;

class Font {
  constructor(buffer) {
    this.bytes = new Uint8Array(buffer);
    const v = new DataView(this.bytes.buffer, this.bytes.byteOffset,
      this.bytes.byteLength);
    const tab = {};
    for (let i = 0; i < v.getUint16(4); i++) {
      const o = 12 + i * 16;
      const tag = String.fromCharCode(...this.bytes.subarray(o, o + 4));
      tab[tag] = v.getUint32(o + 8);
    }
    this.em = v.getUint16(tab.head + 18);
    this.box = [0, 2, 4, 6].map((d) => v.getInt16(tab.head + 36 + d));
    this.asc = v.getInt16(tab.hhea + 4);
    this.desc = v.getInt16(tab.hhea + 6);
    const n = v.getUint16(tab.hhea + 34);
    this.adv = (g) => v.getUint16(tab.hmtx + Math.min(g, n - 1) * 4);
    this.map = new Map();
    let sub = 0;
    for (let i = 0; i < v.getUint16(tab.cmap + 2); i++) {
      const o = tab.cmap + v.getUint32(tab.cmap + 4 + i * 8 + 4);
      if (v.getUint16(o) === 4) sub = o;
    }
    if (!sub) throw new Error('font without a cmap of format 4');
    const c = v.getUint16(sub + 6) / 2;
    for (let i = 0; i < c; i++) {
      const end = v.getUint16(sub + 14 + i * 2);
      const start = v.getUint16(sub + 16 + c * 2 + i * 2);
      const delta = v.getInt16(sub + 16 + c * 4 + i * 2);
      const at = sub + 16 + c * 6 + i * 2;
      const off = v.getUint16(at);
      for (let u = start; u <= end && u < 0xffff; u++) {
        let g = off ? v.getUint16(at + off + (u - start) * 2) : u;
        if (g || !off) g = (g + delta) & 0xffff;
        if (g) this.map.set(u, g);
      }
    }
    this.used = new Map();
  }

  glyphs(text) {
    return Array.from(text).map((ch) => {
      const u = ch.codePointAt(0);
      const g = this.map.get(u) || this.map.get(63) || 0;    // else "?"
      this.used.set(g, this.map.has(u) ? u : 63);
      return g;
    });
  }

  width(text, size) {
    return this.glyphs(text).reduce((s, g) => s + this.adv(g), 0)
      / this.em * size / MM;
  }
}

const hex = (n) => n.toString(16).padStart(4, '0').toUpperCase();
const f2 = (v) => String(Math.round(v * 100) / 100);

export class Pdf {
  // fonts: {regular, bold} as ArrayBuffer; info: {title, author}
  constructor(fonts, info) {
    this.fonts = [new Font(fonts.regular), new Font(fonts.bold)];
    this.info = info || {};
    this.pages = [];
    this.images = [];
    this.newPage();
  }

  // A JPEG (RGB) of pw x ph pixels into the box w x h mm
  jpeg(bytes, pw, ph, x, y, w, h) {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('no JPEG');
    this.images.push({ bytes, pw, ph });
    this.out.push('q ' + [w * MM, 0, 0, h * MM, x * MM, (H - y - h) * MM]
      .map(f2).join(' ') + ' cm /I' + this.images.length + ' Do Q');
  }

  newPage() {
    this.out = [];
    this.pages.push(this.out);
  }

  // o: {size (pt), bold, align: left|right|center, color: [r, g, b] 0..1}
  text(x, y, str, o) {
    const q = Object.assign({ size: 10, align: 'left', color: [0, 0, 0] }, o);
    const s = String(str === undefined || str === null ? '' : str)
      .replace(/[\u0000-\u001f]+/g, ' ');
    if (!s) return;
    const F = this.fonts[q.bold ? 1 : 0];
    const w = F.width(s, q.size);
    const px = x - (q.align === 'right' ? w : q.align === 'center' ? w / 2
      : 0);
    this.out.push('BT ' + q.color.map(f2).join(' ') + ' rg /F'
      + (q.bold ? 2 : 1) + ' ' + f2(q.size) + ' Tf ' + f2(px * MM) + ' '
      + f2((H - y) * MM) + ' Td <' + F.glyphs(s).map(hex).join('')
      + '> Tj ET');
  }

  width(str, size, bold) {
    return this.fonts[bold ? 1 : 0].width(String(str), size);
  }

  // The text in lines that fit into w mm
  wrap(str, w, size, bold) {
    const lines = [];
    for (const para of String(str || '').split('\n')) {
      let cur = '';
      for (let word of para.split(/\s+/)) {
        if (this.width((cur ? cur + ' ' : '') + word, size, bold) <= w) {
          cur += (cur ? ' ' : '') + word;
          continue;
        }
        if (cur) lines.push(cur);
        while (word.length > 1 && this.width(word, size, bold) > w) {
          let n = word.length - 1;
          while (n > 1 && this.width(word.slice(0, n), size, bold) > w) n--;
          lines.push(word.slice(0, n));
          word = word.slice(n);
        }
        cur = word;
      }
      lines.push(cur);
    }
    return lines;
  }

  line(x1, y1, x2, y2, width, gray) {
    this.out.push(f2(gray || 0) + ' G ' + f2((width || 0.2) * MM) + ' w '
      + [x1 * MM, (H - y1) * MM].map(f2).join(' ') + ' m '
      + [x2 * MM, (H - y2) * MM].map(f2).join(' ') + ' l S');
  }

  box(x, y, w, h, gray) {
    this.out.push(f2(gray) + ' g ' + [x * MM, (H - y - h) * MM, w * MM,
      h * MM].map(f2).join(' ') + ' re f');
  }

  // -> Uint8Array
  save() {
    const enc = new TextEncoder();
    const chunks = [];
    let size = 0;
    const put = (d) => {
      const b = typeof d === 'string' ? enc.encode(d) : d;
      chunks.push(b);
      size += b.length;
    };
    const at = [];
    const obj = (n, body, stream) => {
      at[n] = size;
      put(n + ' 0 obj\n');
      if (stream) {
        const b = typeof stream === 'string' ? enc.encode(stream) : stream;
        put('<<' + body + '/Length ' + b.length + '>>\nstream\n');
        put(b);
        put('\nendstream');
      } else put(body);
      put('\nendobj\n');
    };
    const utf16 = (s) => '<FEFF' + Array.from({ length: s.length }, (_, i) =>
      hex(s.charCodeAt(i))).join('') + '>';
    put('%PDF-1.7\n');
    put(new Uint8Array([37, 226, 227, 207, 211, 10]));
    // 1 catalog, 2 pages, 3 info, 4..13 fonts, then page + content
    const first = 14;
    const kids = this.pages.map((_, i) => (first + i * 2) + ' 0 R');
    obj(1, '<</Type/Catalog/Pages 2 0 R>>');
    obj(2, '<</Type/Pages/Count ' + kids.length + '/Kids[' + kids.join(' ')
      + ']>>');
    obj(3, '<</Title ' + utf16(this.info.title || '') + '/Author '
      + utf16(this.info.author || '') + '>>');
    this.fonts.forEach((F, i) => {
      const n = 4 + i * 5;
      const name = '/UnimoSans-' + (i ? 'Bold' : 'Regular');
      const k = (v) => Math.round(v * 1000 / F.em);
      const used = Array.from(F.used).sort((a, b) => a[0] - b[0]);
      obj(n, '<</Type/Font/Subtype/Type0/BaseFont' + name + '/Encoding'
        + '/Identity-H/DescendantFonts[' + (n + 1) + ' 0 R]/ToUnicode '
        + (n + 4) + ' 0 R>>');
      obj(n + 1, '<</Type/Font/Subtype/CIDFontType2/BaseFont' + name
        + '/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0'
        + '>>/FontDescriptor ' + (n + 2) + ' 0 R/CIDToGIDMap/Identity/W['
        + used.map(([g]) => g + '[' + k(F.adv(g)) + ']').join('') + ']>>');
      obj(n + 2, '<</Type/FontDescriptor/FontName' + name + '/Flags 32'
        + '/FontBBox[' + F.box.map(k).join(' ') + ']/ItalicAngle 0/Ascent '
        + k(F.asc) + '/Descent ' + k(F.desc) + '/CapHeight ' + k(F.asc)
        + '/StemV ' + (i ? 140 : 80) + '/FontFile2 ' + (n + 3) + ' 0 R>>');
      obj(n + 3, '/Length1 ' + F.bytes.length, F.bytes);
      const blocks = [];
      for (let j = 0; j < used.length; j += 100) {
        const part = used.slice(j, j + 100);
        blocks.push(part.length + ' beginbfchar\n' + part.map(([g, u]) => '<'
          + hex(g) + '> <' + hex(u) + '>').join('\n') + '\nendbfchar');
      }
      obj(n + 4, '', '/CIDInit /ProcSet findresource begin\n12 dict begin\n'
        + 'begincmap\n/CMapName /U def\n/CMapType 2 def\n'
        + '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n'
        + blocks.join('\n') + '\nendcmap\nend\nend');
    });
    const img = first + this.pages.length * 2;
    const xobj = this.images.length ? '/XObject<<' + this.images.map((_, i) =>
      '/I' + (i + 1) + ' ' + (img + i) + ' 0 R').join('') + '>>' : '';
    this.pages.forEach((ops, i) => {
      const n = first + i * 2;
      obj(n, '<</Type/Page/Parent 2 0 R/MediaBox[0 0 ' + f2(W * MM) + ' '
        + f2(H * MM) + ']/Resources<</Font<</F1 4 0 R/F2 9 0 R>>' + xobj + '>>/Contents '
        + (n + 1) + ' 0 R>>');
      obj(n + 1, '', ops.join('\n') || ' ');
    });
    this.images.forEach((m, i) => obj(img + i, '/Type/XObject/Subtype/Image'
      + '/Width ' + m.pw + '/Height ' + m.ph + '/ColorSpace/DeviceRGB'
      + '/BitsPerComponent 8/Filter/DCTDecode', m.bytes));
    const count = img + this.images.length;
    const xref = size;
    put('xref\n0 ' + count + '\n0000000000 65535 f \n');
    for (let n = 1; n < count; n++) {
      put(String(at[n]).padStart(10, '0') + ' 00000 n \n');
    }
    put('trailer\n<</Size ' + count + '/Root 1 0 R/Info 3 0 R>>\nstartxref\n'
      + xref + '\n%%EOF\n');
    const all = new Uint8Array(size);
    let p = 0;
    for (const c of chunks) { all.set(c, p); p += c.length; }
    return all;
  }
}
