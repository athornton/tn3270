### Backwards-incompatible changes

- Library identifiers now use US spelling, with no aliases for the old names:
  - `@tn3270/core`'s `ConnectCancelledError` is now `ConnectCanceledError`, and its `code` is
    `'CONNECT_CANCELED'`;
  - `@tn3270/canvas`'s `FONT_LICENCE_FILE` is now `FONT_LICENSE_FILE`.

### Other changes

- Messages and documentation use US spelling ("canceled", "color", "license"). Changed messages
  include "connection attempt canceled" and the browser's "transfer canceled; nothing was
  downloaded".
- `@tn3270/frontend`'s `license` field is now `MIT AND BSD-3-Clause`. Its `LICENSE` carries
  x3270's `ft.c` notice, because its transfer keyword parser and command builder are a port of
  `ft.c`.
- `@tn3270/gui`'s `LICENSE` now carries x3270's `unicode.c`, `fb-x3270` and `ft.c` notices for the
  core and frontend code its bundle inlines. The bundle copies it to `app/LICENSE`, so the desktop
  installers ship the notices too. Before, they shipped only the fonts' notices.
