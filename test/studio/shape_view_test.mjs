// Tests of the shape preview (SVG text)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShape, defaultShape, defaultHoleGroup, SHAPE_TYPES }
  from '../../studio/app/js/cam-shapes.js';
import { previewSvg } from '../../studio/app/js/cam-shape-view.js';

test('every shape type gives a valid SVG with its dimensions', () => {
  for (const type of SHAPE_TYPES) {
    const s = defaultShape(type);
    s.holes = type === 'rect' || type === 'triangle'
      ? [defaultHoleGroup('corners')] : [];
    const b = buildShape(s);
    assert.equal(b.error, null, type);
    const svg = previewSvg(b, s);
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), type);
    assert.ok(!/NaN|undefined/.test(svg), type);
  }
});

test('the preview shows the size and the hole diameter', () => {
  const s = Object.assign(defaultShape('rect'), { w: 123, h: 45 });
  s.holes = [Object.assign(defaultHoleGroup('corners'), { d: 7, off: 10 })];
  const svg = previewSvg(buildShape(s), s);
  assert.ok(svg.includes('>123<'));
  assert.ok(svg.includes('>45<'));
  assert.ok(svg.includes('Ø7'));
});

test('texts are escaped by the caller function', () => {
  const s = defaultShape('circle');
  const svg = previewSvg(buildShape(s), s, (x) => '[' + x + ']');
  assert.ok(svg.includes('[Ø100]'));
});
