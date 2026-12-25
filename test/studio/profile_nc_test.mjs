// Tests of the profile program generator against the analytic computation.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import assert from 'node:assert/strict';
import * as NC from '../../studio/app/js/profile-nc.js';

const RAD = Math.PI / 180;
const near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t,
  (m || '') + ' ' + a + ' vs ' + b);
const sum = (s) => s.reduce((t, p) => t + p.ds, 0);

// square cut of a tube D 100: A turns 360 deg + overlap, X constant
{
  const s = NC.tubeCut({ od: 100, x0: 500, waste: 1, kerf: 2, tan: 0 });
  const body = s.slice(2);
  body.forEach((p) => { assert.equal(p.y, 0); assert.equal(p.z, 50); });
  near(body[0].x, 501, 1e-9, 'kerf offset to the waste');
  near(body[body.length - 1].a, -(360 + 3 / 50 / RAD), 1e-6, 'turn');
  const circ = Math.PI * 100;
  const len = sum(s) - NC.LEAD_IN;
  near(len, circ + 3, 1.2, 'length incl. overlap');
  // the turn of A alone is one move (it has no speed at its ends); the
  // run-out of the overlap is in pieces
  assert.equal(body.filter((p) => p.x === 501).length, 1);
  body.slice(1).forEach((p) => assert.ok(p.ds <= NC.STEP * 1.5 + 1e-9));
  near(body[0].ds, Math.PI * 100, 1e-6, 'one move of the whole circle');
}
// slanted cut 30 deg: X0 is the tip of the longest side, the plane recedes
// from it: X(th) = X0 - R tan (1 + cos th), speed on the surface
{
  const tan = Math.tan(30 * RAD);
  const s = NC.tubeCut({ od: 100, x0: 500, waste: 1, kerf: 0, tan,
    leadIn: 0, overlap: 0 });
  for (const p of s.slice(2)) {
    const th = -p.a;
    near(p.x, 500 - 50 * tan * (1 + Math.cos(th * RAD)), 1e-6, 'x(A)');
  }
  // the length of the ellipse-like curve: numerical integral
  let L = 0;
  for (let i = 0; i < 3600; i++) {
    const th = 2 * Math.PI * i / 3600;
    L += 50 * Math.sqrt(1 + tan * tan * Math.sin(th) ** 2)
      * 2 * Math.PI / 3600;
  }
  near(sum(s), L, 0.05, 'length of the slanted cut');
  // omega(A) = v / (R sqrt(1 + tan^2 sin^2 A)) from ds per dA
  const m = s[Math.floor(s.length / 4)];
  const n = s[Math.floor(s.length / 4) + 1];
  const w = Math.abs(n.a - m.a) * RAD / n.ds;
  const th = -m.a * RAD;
  near(w, 1 / (50 * Math.sqrt(1 + tan * tan * Math.sin(th) ** 2)), 2e-4,
    'omega');
}
// hole d 20 in the top wall: circle X = Xc + r cos, A = A0 + r sin / R
{
  const s = NC.tubeHole({ od: 100, d: 20, xc: 300, a0: 10, kerf: 2 });
  const r = 9;
  for (const p of s.slice(2, -1)) {
    const phi = Math.atan2((p.a - 10) * -RAD * 50, p.x - 300);
    near(Math.hypot(p.x - 300, (p.a - 10) * RAD * 50), r, 1e-6, 'radius');
    void phi;
    assert.equal(p.y, 0);
    assert.equal(p.z, 50);
  }
  const xs = s.slice(2).map((p) => p.x);
  near(Math.max(...xs) - Math.min(...xs), 2 * r, 1e-3, 'width');
  near(sum(s) - NC.LEAD_IN, 2 * Math.PI * r + 3, 0.7, 'length');
}
// program text round trip
{
  const s = NC.tubeCut({ od: 100, x0: 500, waste: 1, kerf: 2, tan: 0 });
  const txt = NC.toProgram([{ op: 'cut', samples: s, feed: 3000,
    label: 'test' }], { axisH: 150, height: 1.5, safe: 200,
    head: { od: 100 } });
  const r = NC.parseProgram(txt);
  assert.equal(r.head.type, 'profile');
  const cut = r.path.filter((m) => m.s !== undefined);
  assert.equal(cut.length, s.length - 1);
  near(cut[0].z, 150 + 50 + 1.5, 1e-9, 'z');
  near(cut[5].s, s[6].ds, 1e-3, 's');
  assert.equal(cut[0].f, 3000);
  assert.ok(txt.includes('CNC_AXIS_PATH AXIS=a ON=1'));
  assert.ok(txt.includes('M3\n'));
  const dry = NC.toProgram([{ op: 'cut', samples: s, feed: 3000 }], {
    axisH: 150, height: 1.5, dry: true, head: {} });
  assert.ok(!/^M[35]$/m.test(dry), 'dry run: no torch');
  assert.equal(NC.parseProgram(dry).head.dry, true);
}
// joker 120 x 80, corner radius 10
{
  const W = 60; const H = 40; const ro = 10;
  const per = 2 * (2 * (W - ro) + 2 * (H - ro)) / 2 + 2 * Math.PI * ro;
  const inside = (u, v) => {
    // distance to the rounded rectangle boundary is ~0
    const du = Math.max(Math.abs(u) - (W - ro), 0);
    const dv = Math.max(Math.abs(v) - (H - ro), 0);
    return Math.hypot(du, dv) - ro;
  };
  for (const mode of ['walls', 'smooth']) {
    const cuts = NC.rectCuts({ w: 120, h: 80, ro, x0: 100, waste: 1,
      kerf: 0, mode, leadIn: 0 });
    assert.equal(cuts.length, mode === 'walls' ? 4 : 1);
    let L = 0;
    for (const c of cuts) {
      for (const p of c.samples.slice(1)) {
        // back to the frame of the bar: the point is on the surface
        const q = Math.cos(p.a * RAD); const sn = Math.sin(p.a * RAD);
        const u = p.y * q + p.z * sn;
        const v = -p.y * sn + p.z * q;
        // 'walls': the wall runs to the sharp corner, over the rounding
        const air = mode === 'walls' && (Math.abs(u) > W - ro + 1e-9
          && Math.abs(v) > H - ro + 1e-9);
        if (!air) near(inside(u, v), 0, 1e-6, mode + ' on surface');
        if (air) { L += p.ds; continue; }
        // and it is the top of the section at this A
        let top = -Infinity;
        for (let t = 0; t < 360; t += 0.5) {
          const th = t * RAD;
          const cu = (Math.cos(th) >= 0 ? 1 : -1) * (W - ro);
          const cv = (Math.sin(th) >= 0 ? 1 : -1) * (H - ro);
          const uu = cu + ro * Math.cos(th);
          const vv = cv + ro * Math.sin(th);
          top = Math.max(top, uu * sn + vv * q);
        }
        near(p.z, top, 0.02, mode + ' on top');
        L += p.ds;
      }
    }
    near(L, mode === 'walls' ? 2 * (2 * W) + 2 * (2 * H)
      : 2 * (2 * W) + 2 * (2 * H) - 8 * ro + 2 * Math.PI * ro, 0.5,
    mode + ' length');
    void per;
  }
  // the corner of 'smooth': A turns by 90 deg over a length ro pi / 2,
  // the speed of A = 1 / ro per mm, Y and Z follow the circle of the centre
  const sm = NC.rectCuts({ w: 120, h: 80, ro, x0: 0, mode: 'smooth',
    leadIn: 0 })[0].samples;
  let seen = 0;
  for (let i = 2; i < sm.length; i++) {
    const dA = Math.abs(sm[i].a - sm[i - 1].a) * RAD;
    if (dA > 1e-6 && sm[i].ds > 0) {
      near(dA / sm[i].ds, 1 / ro, 1e-6, 'omega of a corner');
      const rc = Math.hypot(W - ro, H - ro);
      assert.ok(Math.hypot(sm[i].y - sm[i - 1].y, sm[i].z - sm[i - 1].z)
        / sm[i].ds <= rc / ro + 1e-6);
      seen++;
    }
  }
  assert.ok(seen > 50);
  // the rise for turning 120 x 120 with sharp corners is 0.207 w
  near(NC.turnRise(120, 120, 0, 0, 0), 0.2071 * 120, 0.1, 'rise');
  assert.ok(NC.turnRise(120, 120, 10, 0, 0) < NC.turnRise(120, 120, 0, 0, 0));
}
console.log('profile_nc_test OK');
// hole in a flat wall (joker): a circle of r - kerf/2 in X and Y, Z = dist
{
  const s = NC.rectHole({ d: 20, xc: 300, dist: 30, a: 90, kerf: 2 });
  const r = 9;
  for (const p of s.slice(1)) {
    near(Math.hypot(p.x - 300, p.y), r, 1e-9, 'rect hole radius');
    assert.equal(p.z, 30);
    assert.equal(p.a, 90);
  }
  // the pierce is inside the hole
  assert.ok(Math.hypot(s[0].x - 300, s[0].y) < r);
  assert.ok(s[0].pierce);
  // length on the surface = circle + overlap (3 mm), the lead-in first
  near(sum(s) - NC.LEAD_IN, 2 * Math.PI * r + 3, 0.7, 'rect hole length');
}
// a slanted tube: X0 is the longest tip (theta = 180), the short side at 0
{
  const tan = Math.tan(30 * RAD);
  const s = NC.tubeCut({ od: 100, x0: 500, waste: 1, kerf: 0, tan,
    leadIn: 0, overlap: 0 });
  const xs = s.map((p) => p.x);
  near(Math.max(...xs), 500, 1e-3, 'longest tip is at x0');
  near(Math.min(...xs), 500 - 100 * tan, 1e-9, 'short side');
  // the waste on the other side: the plane recedes the other way
  const m = NC.tubeCut({ od: 100, x0: 500, waste: -1, kerf: 0, tan,
    leadIn: 0, overlap: 0 });
  near(Math.min(...m.map((p) => p.x)), 500, 1e-3, 'mirrored tip');
  near(Math.max(...m.map((p) => p.x)), 500 + 100 * tan, 1e-9, 'mirrored');
}
