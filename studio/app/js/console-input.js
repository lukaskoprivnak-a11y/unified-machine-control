// Unimo Studio: lines of a pasted multi-line console input
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// A single-line input would join pasted lines into one malformed command,
// so the console splits a paste into separate commands.
export function splitLines(text) {
  return String(text || '').split(/\r\n|\r|\n/).map((l) => l.trim())
    .filter((l) => l.length > 0);
}
