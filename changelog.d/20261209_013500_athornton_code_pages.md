### Backwards-incompatible changes

- **For code using `@tn3270/core` directly:** a `CodePage`'s `cgcsgid` is now the full 32-bit
  value x3270 reports (`0x02b90025` for `cp037` and `bracket`, where it was `37`), and a 16-bit
  value passed to the constructor gets x3270's `0x02b9` high half. `CODE_PAGES` is now a
  `ReadonlyMap`, and `DEFAULT_CAPABILITIES` includes the Character Sets unit. Nothing was
  removed. Releasing these as 0.2.0 marks the change.

### New features

- **All 32 of x3270's single-byte code pages**, by name or alias (`cp037`, `german`,
  `uk-euro`, `1047`, `us-intl`, `oldibm`, …) — `bracket`, x3270's default and ours, has `[`
  `]` at 0xAD/0xBD. `-codepage NAME` (alias `-charset`) picks one; `-codepage help`, given
  alone, lists every canonical page with x3270's own menu labels and exits 0. The version
  block's `Code pages:` line now reads `Code pages: 32 (default bracket; -codepage help
  lists them)`, and an unknown name is refused with `use -codepage help to list code pages
  (got 'NAME')`.
- **`-sbcscgcsgid N`** (preference key `sbcscgcsgid`), x3270's `sbcsCgcsgid` resource:
  overrides the chosen page's CGCSGID, on the wire and in About, with a decimal or `0x` hex
  value.
- **Every host now gets a Character Sets query reply (structured field 0x85)** in every
  Query reply, carrying the session's code page as a CGCSGID, regardless of `-devname` or
  NEW-ENVIRON.
- **With `-devname`, NEW-ENVIRON now also sends `CHARSET` and `KBDTYPE`**, alongside the
  existing `CODEPAGE` — `697` and `USB` at the default page, `*SYSVAL` for a page with no
  keyboard type of its own. All three are fixed when the session connects, as x3270's are.
- **Help → About** now shows "Host EBCDIC code page" (the page's name and host code page)
  and "Host SBCS CGCSGID" (its GCSGID and CPGID) in place of the old single "Code page"
  line.
- **The GUI and the browser now draw every one of the 32 code pages**, instead of solid
  boxes for any character outside the 3270 font: Greek, Cyrillic, Hebrew, Polish, Turkish
  and Thai characters the font lacks are drawn from two donor fonts baked into the
  atlases — Terminus Font 4.49.1 (bold for the `3270-20` and `3270gt24` fonts) for
  everything but Thai, and GNU Unifont 18.0.02's Thai block for Thai. Both are SIL Open
  Font License fonts, named with their notices in `LICENSE-3270-font.txt`.
- **The GUI's Options → Code Page menu**, built from x3270's `charsetList`: one Code Page
  submenu with a checkbox per entry, and a **With Euro Sign (€)** submenu inside it for the eleven CP 114x/1158 entries (IBM's
  euro-sign revisions; x3270 calls this group just "Euro"), checkboxes marked by page so
  both `cp870` entries (Polish, Slovenian) check together, as x3270 marks by page name rather
  than by item. A pick switches the session's code page live, with no reconnect; Help →
  About's `Host EBCDIC code page` line follows it; Save Changed Options saves it as
  `codepage`. The TUI and the web gateway still take `-codepage`/`-charset` only, with no
  menu.
- **Ascii file transfers now remap characters through the session's code page**, as x3270's
  `Remap` does. It is on by default in `Mode=ascii`, so a file received under `-codepage german`
  holds `ÄÖÜß`, not the `[\!~` of the host's fixed ascii table. The local file is UTF-8, and a
  character the page cannot encode is sent as `?`. `Transfer(...,Remap=no)` turns it off and
  gives the host's raw ascii bytes. An explicit `Remap` in binary mode is refused, even
  `Remap=no`, as in x3270. The GUI, browser and TUI transfer forms have a **Remap characters**
  checkbox in ascii mode. The web gateway applies the remap through its own `-codepage`. Departures
  from x3270: a NUL is sent as NUL, invalid UTF-8 becomes one `?` per bad sequence, SO/SI pass
  through, and the local file is always UTF-8 rather than the locale's encoding.

### Bug fixes

- **cp1158's euro sign is now at the byte IBM's CCSID 1158 actually puts it, 0xE1** — a
  slip in x3270's own `unicode.c` had a control character (U+0088) there instead.
- **The TUI now draws a Thai (or any Unicode category M) combining mark in its own column**,
  written as a space followed by the mark rather than overlaid on the cell before it — the
  convention xterm uses, which the TUI's renderer did not yet follow, so a combining mark ran
  the rest of the row one column short of where the host put it.
