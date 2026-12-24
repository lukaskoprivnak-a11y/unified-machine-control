// Unimo Studio: a small 3D renderer on a 2D canvas (own code, no library,
// works offline). Painter's algorithm over polygons with simple shading;
// a "simple" mode draws flat side views for weak devices.
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Axes: X along the bar, Y sideways (away from the viewer at yaw 0), Z up.
// Items: { poly: [[x,y,z]..], fill, stroke, bias, hit }, { line: [...] ,
// stroke, w }, { text, at: [x,y,z], size, color }, { ring: {outer, inner},
// fill }.
const RAD = Math.PI / 180;
const LIGHT = norm([-0.4, -0.6, 0.7]);

function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export class Camera {
  constructor(o) {
    this.yaw = 0;
    this.pitch = 20;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.scale = 1;       // pixels per mm, set by fit()
    this.cx = 0;
    this.cy = 0;
    Object.assign(this, o || {});
  }

  // world -> [screen x (right), screen y (up), depth (far = larger)]
  view(p) {
    const cy = Math.cos(this.yaw * RAD);
    const sy = Math.sin(this.yaw * RAD);
    const cp = Math.cos(this.pitch * RAD);
    const sp = Math.sin(this.pitch * RAD);
    const X = p[0] * cy - p[1] * sy;
    const Y = p[0] * sy + p[1] * cy;
    return [X, p[2] * cp + Y * sp, Y * cp - p[2] * sp];
  }

  // pixels on the canvas of the size w x h
  project(p, w, h) {
    const v = this.view(p);
    const s = this.scale * this.zoom;
    return [w / 2 + (v[0] - this.cx) * s + this.panX,
      h / 2 - (v[1] - this.cy) * s + this.panY, v[2]];
  }

  // fit the points into w x h (margin px); `width` fits only the width
  fit(points, w, h, margin, width) {
    let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity;
    let y1 = -Infinity;
    for (const p of points) {
      const v = this.view(p);
      if (v[0] < x0) x0 = v[0]; if (v[0] > x1) x1 = v[0];
      if (v[1] < y0) y0 = v[1]; if (v[1] > y1) y1 = v[1];
    }
    const bw = Math.max(1e-6, x1 - x0);
    const bh = Math.max(1e-6, y1 - y0);
    const m = margin === undefined ? 10 : margin;
    this.scale = width ? (w - 2 * m) / bw
      : Math.min((w - 2 * m) / bw, (h - 2 * m) / bh);
    this.cx = (x0 + x1) / 2;
    this.cy = (y0 + y1) / 2;
    this.panX = 0;
    this.panY = 0;
    return { x0, x1, y0, y1 };
  }
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return 'rgb(' + c(n >> 16) + ',' + c((n >> 8) & 255) + ',' + c(n & 255)
    + ')';
}

function normalOf(a, b, c) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return norm([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0]]);
}

// draws the items; returns the hit regions [{hit, box: [x0, y0, x1, y1]}]
export function draw(ctx, w, h, cam, items, opts) {
  const o = opts || {};
  const xf = o.xf;
  const P = (it, p) => (xf ? xf(p, it) : p);
  const simple = !!o.simple;
  ctx.clearRect(0, 0, w, h);
  const list = [];
  const boxes = new Map();
  const dmap = new Map();
  for (const it of items) {
    if (it.poly) {
      const pr = it.poly.map((p) => cam.project(P(it, p), w, h));
      const depth = pr.reduce((a, p) => a + p[2], 0) / pr.length
        - (it.bias || 0);
      let k = 1;
      if (!simple && it.fill) {
        const q3 = xf ? it.poly.slice(0, 3).map((p) => P(it, p)) : it.poly;
        const nv = it.flat ? [0, 0, 1] : normalOf(q3[0], q3[1], q3[2]);
        const d = Math.abs(nv[0] * LIGHT[0] + nv[1] * LIGHT[1]
          + nv[2] * LIGHT[2]);
        k = 0.55 + 0.5 * d;
      }
      const ent = { it, pr, depth, k };
      dmap.set(it, ent);
      list.push(ent);
      if (it.hit !== undefined) {
        let b = boxes.get(it.hit);
        if (!b) { b = [Infinity, Infinity, -Infinity, -Infinity];
          boxes.set(it.hit, b); }
        for (const p of pr) {
          if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1];
          if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1];
        }
      }
    } else if (it.ring) {
      const po = it.ring.outer.map((p) => cam.project(P(it, p), w, h));
      const pi = it.ring.inner.map((p) => cam.project(P(it, p), w, h));
      list.push({ it, po, pi, depth: po.reduce((a, p) => a + p[2], 0)
        / po.length - (it.bias || 0) });
    } else if (it.line) {
      const pr = it.line.map((p) => cam.project(P(it, p), w, h));
      list.push({ it, pr, depth: Math.min(...pr.map((p) => p[2]))
        - (it.bias || 0) });
    } else if (it.text) {
      list.push({ it, pr: [cam.project(P(it, it.at), w, h)], depth: -1e9 });
    }
  }
  for (const e of list) {
    if (e.it.host && dmap.has(e.it.host)) {
      e.depth = dmap.get(e.it.host).depth - 1e-3;
    }
  }
  list.sort((a, b) => b.depth - a.depth);
  const placed = []; // boxes of the labels already drawn (no overlapping)
  for (const e of list) {
    const it = e.it;
    if (it.poly) {
      ctx.beginPath();
      e.pr.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1])
        : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
      if (it.fill) {
        ctx.fillStyle = it.fill.startsWith('#') ? shade(it.fill, e.k)
          : it.fill;
        ctx.fill();
      }
      if (it.stroke) {
        ctx.lineWidth = it.w || 1;
        ctx.strokeStyle = it.stroke;
        ctx.stroke();
      }
    } else if (it.ring) {
      ctx.beginPath();
      [e.po, e.pi].forEach((r) => {
        r.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1])
          : ctx.moveTo(p[0], p[1])));
        ctx.closePath();
      });
      ctx.fillStyle = it.fill;
      ctx.fill('evenodd');
    } else if (it.line) {
      ctx.beginPath();
      e.pr.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1])
        : ctx.moveTo(p[0], p[1])));
      ctx.lineWidth = it.w || 1;
      ctx.strokeStyle = it.stroke || '#888';
      if (it.dash) ctx.setLineDash(it.dash);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (it.text) {
      ctx.font = (it.bold ? 'bold ' : '') + (it.size || 12)
        + 'px system-ui, sans-serif';
      ctx.fillStyle = it.color || '#fff';
      ctx.textAlign = it.align || 'center';
      ctx.textBaseline = it.base || 'middle';
      const p = e.pr[0];
      const tw = ctx.measureText(it.text).width;
      const th = (it.size || 12) + 3;
      const al = it.align || 'center';
      let x = p[0] + (it.dx || 0);
      // keep the label on the picture
      const lo = al === 'center' ? tw / 2 : al === 'right' ? tw : 0;
      x = Math.max(4 + lo, Math.min(w - 4 - (tw - lo), x));
      let y = p[1] + (it.dy || 0);
      const hit = (yy) => {
        const x0 = x - lo;
        return placed.some((b) => x0 < b[2] && x0 + tw > b[0]
          && yy - th / 2 < b[3] && yy + th / 2 > b[1]);
      };
      // move a label that would cover another one up and down in turn
      for (let k = 1; k <= 8 && hit(y); k++) {
        const y0 = p[1] + (it.dy || 0);
        const dy = Math.ceil(k / 2) * th * (k % 2 ? -1 : 1);
        y = y0 + dy;
      }
      placed.push([x - lo, y - th / 2, x - lo + tw, y + th / 2]);
      ctx.fillText(it.text, x, y);
    }
  }
  return boxes;
}

// items of a mesh from bar-geo.js
export function meshItems(mesh, color, hit, flat) {
  const items = [];
  for (const q of mesh.quads) {
    items.push({ poly: q, fill: color, stroke: shade(color, 0.45), w: 0.5,
      hit, flat: !!flat });
  }
  for (const r of mesh.rims) {
    items.push({ ring: r, fill: shade(color, 0.7), bias: 0 });
  }
  for (const r of mesh.holes) {
    items.push({ poly: r.ring, fill: '#111', stroke: '#000', w: 1,
      host: items[r.qi] });
  }
  return items;
}
