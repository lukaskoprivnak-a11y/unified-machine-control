// Unimo Studio: speed test program for a plasma material row
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// A row of short straight cuts on one sheet, each with another feed
// around the value of the material row (e.g. -30 % ... +30 % in 10 %
// steps). The operator looks at the cuts and picks the best feed (see
// docs/design/rezne-tabulky.md). Cuts run along +X, one above the other
// in +Y; cut 1 (the slowest) is longer, so the order can be read on the
// sheet. Coordinates are in the work coordinate system (G54): the lower
// left corner of the test area at X0 Y0 + margin; for an edge start the
// sheet edge must lie on X0.

export const DEFAULTS = {
  from: -30, to: 30, step: 10,   // % of the feed of the row
  length: 80,                    // mm, evaluated cut
  gap: 12,                       // mm of material between two cuts
  margin: 10,                    // mm from X0/Y0 to the first cut
  z: 'none',                     // none: the machine sets the heights
                                 // probe: G38.2 touch-off before each cut
  probeDepth: 30,                // mm down at most while touching off
  probeFeed: 300,                // mm/min
  switchOffset: 1.5,             // mm the floating head travels until the
                                 // switch trips (machine specific!)
  safeZ: 15,                     // mm above the sheet between the cuts
  edgeDwell: 0.5,                // s at the edge before moving (tune)
};

function n(v, d = 3) {
  return String(Number(Number(v).toFixed(d)));
}

// The feeds of the test: [{percent, feed}], slowest first
export function testFeeds(feed, o) {
  const out = [];
  if (!(feed > 0) || !(o.step > 0) || o.to < o.from) return out;
  for (let p = o.from; p <= o.to + 1e-9; p += o.step) {
    const pct = Math.round(p * 10) / 10;
    out.push({ percent: pct, feed: Math.round(feed * (100 + pct) / 100) });
  }
  return out.filter((x) => x.feed > 0);
}

// mat: material row (feed, pierce_height, pierce_delay, cut_height, kerf,
// edge_start, name, status); opts: see DEFAULTS. Returns {text, cuts,
// sheet: [w, h], errors}
export function speedTest(mat, opts) {
  const o = Object.assign({}, DEFAULTS, opts || {});
  const errors = [];
  const cuts = testFeeds(Number(mat.feed), o);
  if (!cuts.length) errors.push('v_test_feeds');
  if (cuts.length > 15) errors.push('v_test_many');
  if (!(o.length >= 20)) errors.push('v_test_length');
  const kerf = Number(mat.kerf) || 2;
  const pitch = o.gap + kerf;
  const edge = !!mat.edge_start;
  const probe = o.z === 'probe';
  const ph = Number(mat.pierce_height) || 0;
  const ch = Number(mat.cut_height) || 0;
  const delay = edge ? o.edgeDwell : Number(mat.pierce_delay) || 0;
  if (probe && !(ch > 0)) errors.push('v_test_heights');
  if (probe && !edge && !(ph > 0)) errors.push('v_test_heights');
  const x0 = edge ? -1 : o.margin;
  const xEnd = (i) => (edge ? 0 : o.margin) + o.length + (i === 0 ? 20 : 0);
  const L = [];
  L.push('(Unimo speed test: ' + (mat.name || '') + ')');
  L.push('(feed ' + n(mat.feed, 0) + ' mm/min, ' + o.from + ' .. +' + o.to
         + ' %, step ' + o.step + ' %, ' + cuts.length + ' cuts)');
  if (mat.status !== 'verified') {
    L.push('(ORIENTATION values - check on a scrap sheet first)');
  }
  if (edge) {
    L.push('(unimo-edge-start: sheet edge on X0, no piercing)');
  }
  L.push('(cuts along +X, cut 1 = slowest and 20 mm longer)');
  L.push('G21 G90 G17');
  if (probe) L.push('G0 Z' + n(o.safeZ));
  cuts.forEach((c, i) => {
    const y = o.margin + i * pitch;
    L.push('');
    L.push('(Cut ' + (i + 1) + ': ' + (c.percent > 0 ? '+' : '')
           + c.percent + ' % = ' + c.feed + ' mm/min)');
    if (probe) {
      // Touch off on the sheet (inside it for an edge start)
      L.push('G0 X' + n(edge ? 10 : x0) + ' Y' + n(y));
      L.push('G38.2 Z-' + n(o.probeDepth) + ' F' + n(o.probeFeed, 0));
      L.push('G92 Z-' + n(o.switchOffset));
      L.push('G0 Z' + n(edge ? ch : ph));
      if (edge) L.push('G0 X' + n(x0));
    } else {
      L.push('G0 X' + n(x0) + ' Y' + n(y));
    }
    L.push('M3');
    if (delay > 0) L.push('G4 P' + n(delay, 2));
    if (probe && !edge) L.push('G1 Z' + n(ch) + ' F1000');
    L.push('G1 X' + n(xEnd(i)) + ' F' + c.feed);
    L.push('M5');
    if (probe) {
      L.push('G0 Z' + n(o.safeZ));
      L.push('G92.1');
      L.push('G0 Z' + n(o.safeZ));
    }
  });
  L.push('');
  L.push('M30');
  const w = xEnd(0) + 10;
  const h = o.margin * 2 + (cuts.length - 1) * pitch;
  return { text: L.join('\n') + '\n', cuts, sheet: [w, h], errors };
}

export function testFileName(mat) {
  const base = String(mat.name || 'material').normalize('NFD')
    .replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9.]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return 'test-rychlosti-' + base + '.nc';
}

// Does the start of a program ask for an edge start?
export function isEdgeStartProgram(head) {
  return /unimo-edge-start/i.test(head || '');
}
