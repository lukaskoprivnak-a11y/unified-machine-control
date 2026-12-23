# occt-import-js (vendored)

Reads STEP files in the browser (WebAssembly), used by the STEP import of the
Prepare tab (`js/step-worker.js`).

- Package: occt-import-js 0.0.23 (npm), unchanged files from `dist/`:
  `occt-import-js.js`, `occt-import-js.wasm`
- Source: https://github.com/kovacsv/occt-import-js (author Viktor Kovács)
- It includes Open CASCADE Technology (OCCT, Open Cascade SAS), source:
  https://github.com/Open-Cascade-SAS/OCCT
- Licence: GNU Lesser General Public License 2.1 (full text in
  `license.occt-import-js.txt` and `license.occt.txt`).

The library is a separate pair of files, loaded at run time; it can be
replaced by your own build of the same source (LGPL 2.1, section 6). Unimo
itself stays under GNU GPL v3 (LGPL 2.1, section 3 allows that).
