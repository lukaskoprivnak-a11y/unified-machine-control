// Unimo Studio CAM: nesting in the background, the page stays usable
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
import { nest } from './cam-nest.js';

self.onmessage = (ev) => {
  self.postMessage(nest(ev.data.parts, ev.data.opts));
};
