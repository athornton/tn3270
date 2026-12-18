# Vendored x3270 sources

An unmodified copy from suite3270 4.5ga6 (`suite3270-4.5ga6-src.tgz`), read by
`../gen-uni2cg.mjs`. Nothing here is compiled, and none of it ships: `files` in
`packages/canvas/package.json` is `["dist", "README.md"]`, and `tools/` is in neither.
(The generated module the table produces, `src/uni2cg.ts`, DOES ship, in `dist/`; its
BSD-3 notice is in `../../assets/LICENSE-3270-font.txt`, under `---- display8.c ----`, which the
bake copies into `dist/` and the GUI bundle copies into `app/`. Not in `../../LICENSE`: that file
must equal the root LICENSE byte for byte, `core/test/manifests.test.ts`.)

| file | upstream path | SHA-256 |
|---|---|---|
| `display8.c` | `x3270/display8.c` | `44798535924232ad551cce532ece20b6c3c63e238f56e2cdee97924604f637a7` |

Copyright (c) 2008-2009, 2014-2015, 2019-2020 Paul Mattes, under the BSD-3-clause license
at the top of the file. Do not edit it. To move to a newer x3270, replace the file, update
this table and the copyright line in `../../assets/LICENSE-3270-font.txt`, and run
`node packages/canvas/tools/gen-uni2cg.mjs`.

`../gen-uni2cg.mjs` reads only the `"3270cg-1a"` table (`display8.c:49-113`), x3270's map
from a Character Generator position to the Unicode code point the 3270 font draws there,
and inverts it: Unicode -> CG, the lowest CG winning for a code point two CGs carry, as
`display8_lookup`'s upward search does (`display8.c:1148-1152`).
