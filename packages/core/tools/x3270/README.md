# Vendored x3270 sources

Unmodified copies from suite3270 4.5ga6 (`suite3270-4.5ga6-src.tgz`), read by
`../gen-codepages.mjs`. Nothing here is compiled or shipped (`files` in
`packages/core/package.json` is `dist` only).

| file | upstream path | SHA-256 |
|---|---|---|
| `unicode.c` | `Common/unicode.c` | `a7e9ec8a63ed1276ae811f3581c75c3f7471e577a1c89e44b3ee7315d9ac3900` |
| `fb-x3270` | `x3270/fb-x3270` | `f1390ecf4b483f8accc983e825364645fb1f9a3654983e325ad34b658c027e3d` |

Both are Copyright (c) Paul Mattes and contributors, under the BSD-3-clause licence
printed at the top of `unicode.c`, which applies to `fb-x3270` as part of the same
distribution. Do not edit them. To move to a newer x3270, replace both files, update
this table, and run `node packages/core/tools/gen-codepages.mjs`.
