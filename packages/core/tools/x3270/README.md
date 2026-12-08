# Vendored x3270 sources

Unmodified copies from suite3270 4.5ga6 (`suite3270-4.5ga6-src.tgz`), read by
`../gen-codepages.mjs`. Nothing here is compiled, and none of it ships: `files` in
`packages/core/package.json` is `["dist", "README.md"]`, and `tools/` is in neither.
(The code-page tables the generator writes under `src/codepages/` DO ship, in `dist/`;
their BSD-3 notice is in `../../LICENSE`, which always ships, not here.)

| file | upstream path | SHA-256 |
|---|---|---|
| `unicode.c` | `Common/unicode.c` | `a7e9ec8a63ed1276ae811f3581c75c3f7471e577a1c89e44b3ee7315d9ac3900` |
| `fb-x3270` | `x3270/fb-x3270` | `f1390ecf4b483f8accc983e825364645fb1f9a3654983e325ad34b658c027e3d` |

Both are Copyright (c) Paul Mattes and contributors, under the BSD-3-clause licence; each
carries its own copy of that notice at its own top (unicode.c's says 2008-2025, fb-x3270's
says 1995-2025 -- fb-x3270's is not borrowed from unicode.c's). Do not edit them. To move to
a newer x3270, replace both files, update this table, and run
`node packages/core/tools/gen-codepages.mjs`.

`../gen-codepages.mjs` also applies a `CORRECTIONS` table, for slips found in `unicode.c`
itself (currently one: cp1158 byte 0xE1, which x3270 maps to a control instead of the euro
sign). Each entry throws if x3270's value at that byte ever stops matching what was recorded,
so a newer x3270 that fixes the slip itself makes the generator fail instead of silently
double-correcting.
