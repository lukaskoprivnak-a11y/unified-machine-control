// Unimo Studio CAM: reads a STEP file in the background (own thread)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Loads occt-import-js (OpenCascade, LGPL-2.1, vendor/occt-import-js/) from
// the files of the Studio itself, no internet. The model is computed here,
// on the device that has the Studio open; only the recognised result goes
// back to the page (and later to the controller), never the model.
import { recognize, STEP_OPTIONS } from './cam-step.js';

const BASE = new URL('../vendor/occt-import-js/', import.meta.url);
let occt = null;

async function library() {
  if (occt) return occt;
  if (typeof WebAssembly !== 'object') throw new Error('nowasm');
  let src;
  try {
    const r = await fetch(new URL('occt-import-js.js', BASE));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    src = await r.text();
  } catch (e) { throw new Error('lib:' + e.message); }
  // the library is a classic script ("var occtimportjs = ..."); a module
  // worker has no importScripts, so it is run as a function
  const factory = new Function(src + '\n;return occtimportjs;')();
  try {
    occt = await factory({ locateFile: (n) => new URL(n, BASE).href });
  } catch (e) { throw new Error('lib:' + (e && e.message || e)); }
  return occt;
}

self.onmessage = async (ev) => {
  const d = ev.data;
  try {
    self.postMessage({ stage: 'lib' });
    const o = await library();
    self.postMessage({ stage: 'read' });
    let result;
    try {
      result = o.ReadStepFile(new Uint8Array(d.buf), STEP_OPTIONS);
    } catch (e) {
      // an out-of-memory abort of WebAssembly arrives here
      throw new Error('mem:' + (e && e.message || e));
    }
    self.postMessage({ stage: 'recognise' });
    self.postMessage({ done: true, res: recognize(result, d.source) });
  } catch (e) {
    self.postMessage({ error: String(e && e.message || e) });
  }
};
