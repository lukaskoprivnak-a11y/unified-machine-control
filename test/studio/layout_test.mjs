// Manual order of pieces on bars, geometry of pieces, shapes by dimensions,
// torch parameters
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../studio/app/js/cam-plan.js';
import { layoutOf, tryMove, unitsOfBar }
  from '../../studio/app/js/bar-layout.js';
import { piecesOf, pieceMesh } from '../../studio/app/js/bar-geo.js';
import { emptyShape, emptyHole, recordOf, shapeOf }
  from '../../studio/app/js/profile-shape.js';
import { defaultRows, rowFor } from '../../studio/app/js/profile-torch.js';

const REC = { v: 1, type: 'profile', kind: 'tube', qty: 12, material: 'S235',
  id: 'p1', name: 'r',
  profile: { length: 500, lengthShort: 460,
    ends: [{ angle: 45, azimuth: 0 }, { angle: 0, azimuth: 0 }],
    holes: [{ d: 10, pos: 200, azimuth: 90, through: true }], od: 40,
    wall: 2 } };

test('an automatic layout stands for the same plan', () => {
  const p = buildPlan([REC], [], {});
  const q = buildPlan([REC], [], { layout: layoutOf(p) });
  assert.equal(q.ok, true);
  assert.equal(q.bars.length, 1);
  assert.equal(q.bars[0].end, p.bars[0].end);
  assert.equal(q.bars[0].tokens.length, 12);
  assert.equal(unitsOfBar(q.bars[0]).length, 6);
});

test('moving a pair keeps pairs; moving one piece splits and costs', () => {
  const rec = Object.assign({}, REC, { qty: 14 });
  const p = buildPlan([rec], [], {});
  assert.equal(p.bars.length, 2);
  const pair = unitsOfBar(p.bars[0])[0];
  const m = tryMove([rec], [], {}, p, 0, pair, 0, p.bars[0].tokens.length);
  assert.equal(m.ok, true);
  assert.equal(m.split, null);
  const one = tryMove([rec], [], {}, p, 0, [pair[0]], 1, 0);
  if (one.ok) {
    assert.ok(one.split === null || one.split.mm > 0);
  } else assert.equal(one.reason.key, 'move_nofit');
});

test('a piece that does not fit is refused, nothing changes', () => {
  const p = buildPlan([REC], [], {});     // one bar, full (rest 188 mm)
  const rec2 = Object.assign({}, REC, { id: 'p9', qty: 2 });
  const p2 = buildPlan([REC, rec2], [], {});
  const full = p2.bars.find((b) => b.tokens.length >= 12);
  assert.ok(full);
  const other = p2.bars.findIndex((b) => b !== full);
  const bi = p2.bars.indexOf(full);
  const tok = p2.bars[other].tokens.slice(0, 2);
  const r = tryMove([REC, rec2], [], {}, p2, other, tok, 0, 0);
  void p;
  assert.equal(r.ok, false);
  assert.equal(r.reason.key, 'move_nofit');
  assert.equal(bi >= 0, true);
});

test('a manual layout is kept, extra pieces are appended, stale dropped', () => {
  const p = buildPlan([REC], [], {});
  const lay = layoutOf(p);
  lay[p.bars[0].gid][0].tokens.push('gone#1');
  const more = buildPlan([Object.assign({}, REC, { qty: 14 })], [],
    { layout: lay });
  assert.equal(more.ok, true);
  const all = more.bars.flatMap((b) => b.tokens).sort();
  assert.equal(all.length, 14);
  assert.ok(!all.includes('gone#1'));
  assert.equal(more.bars[0].tokens.slice(0, 12).join(),
    p.bars[0].tokens.join());
});

test('pieces lie where the cuts are; the pair meets in one plane', () => {
  const p = buildPlan([REC], [], {});
  const ps = piecesOf(p.bars[0], [REC]);
  assert.equal(ps.length, 12);
  assert.equal(ps[0].x0, 8);
  assert.equal(ps[0].pair, 'A');
  assert.equal(ps[1].pair, 'B');
  // B starts at the A cut minus the saving plus the kerf along the cut
  assert.ok(Math.abs(ps[1].x0 - 472.2426) < 0.001);
  // the slanted end of A (tip of the long side at x0 + 500)
  const m = pieceMesh(ps[0], 1, 24);
  const xs = m.quads.flatMap((q) => q.map((v) => v[0]));
  assert.ok(Math.abs(Math.max(...xs) - 508) < 1e-6);
  assert.equal(m.holes.length, 2);
  // the end of B on the cut side lies on the same plane as the end of A
  const mb = pieceMesh(ps[1], 1, 24);
  const xb = mb.quads.flatMap((q) => q.map((v) => v[0]));
  assert.ok(Math.min(...xb) > Math.max(...xs) - 41);
});

test('the tube by dimensions makes the record of the STEP import', () => {
  const s = emptyShape('tube');
  s.name = 'rura 40x2';
  s.a0 = '45';
  s.holes.push(emptyHole());
  const r = recordOf(s, 'x1');
  assert.deepEqual(r.errors, []);
  assert.equal(r.rec.profile.length, 500);
  assert.equal(r.rec.profile.lengthShort, 460);
  assert.equal(r.rec.name, 'rura_40x2');
  assert.equal(r.rec.profile.holes[0].through, true);
  // the same shape is planned like an imported one
  const plan = buildPlan([Object.assign(r.rec, { qty: 12 })], [], {});
  assert.equal(plan.ok, true);
  assert.equal(shapeOf(r.rec).a0, '45');
});

test('shape errors are named, nothing is saved', () => {
  const s = emptyShape('rect');
  s.wall = '25';
  s.length = '-1';
  s.a0 = '80';
  const r = recordOf(s, 'x');
  assert.equal(r.rec, null);
  const keys = r.errors.map((e) => e.key);
  assert.ok(keys.includes('sh_e_name'));
  assert.ok(keys.includes('sh_e_wall'));
  assert.ok(keys.includes('sh_e_len'));
  assert.ok(keys.includes('sh_e_angle'));
  const h = emptyShape('tube');
  h.name = 'a';
  h.holes.push({ d: '50', pos: '100', azimuth: '0', through: false });
  assert.equal(recordOf(h, 'x').errors[0].key, 'sh_e_hole_d');
});

test('torch parameters are found by material and wall', () => {
  const rows = defaultRows();
  assert.equal(rowFor(rows, 'S235', 3).amps, 45);
  assert.equal(rowFor(rows, 's235', 1.5).amps, 30);
  assert.equal(rowFor(rows, 'titan', 2), null);
  assert.equal(rowFor(rows, 'S235', 9), null);
});
