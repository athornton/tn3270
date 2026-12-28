# Changelog

What changed for users in each release of the `@tn3270/*` packages and the native installers.
Changes not yet released are fragments in [`changelog.d/`](changelog.d/), one per functional
change, written with `uvx scriv create`; at release `uvx scriv collect --version X.Y.Z` gathers
them into a new entry at the top of this file. See `docs/releasing.md`.

<!-- scriv-insert-here -->

<a id='changelog-0.3.0'></a>
## 0.3.0 (2026-12-28)

### Backwards-incompatible changes

- **Paste now overlays by default, as x3270's does** (its `overlayPaste`), in the GUI, the web
  gateway and the CLI: a block copied from a screen pastes back in place. A character that lands
  on a field attribute or a protected cell is skipped over rather than stopping the paste, and a
  newline goes to the next row at the column the paste started in, where it used to go to the next
  input field. **`-nooverlaypaste`** (and, in the GUI, unchecking Options → Overlay Paste)
  restores the old rules.
- **`Shift-Insert` pastes** in the GUI, as x3270's does, instead of toggling insert mode; plain
  `Insert` still toggles it. In the browser `Shift-Insert` is left to the browser.

- **`Ctrl-Shift-A` is Select All**, in the GUI and the browser. It used to reach Attn, as a
  shifted `Ctrl-A`; plain `Ctrl-A` is still Attn.
- **`Escape` and the Shift-arrows act on the selection.** `Escape` clears a selection (with
  nothing selected it is left to the browser, as before), and Shift-arrows extend the selection
  where they used to move the cursor; plain arrows still move it.
- **The right button no longer opens the browser's context menu over the screen**: it extends the
  selection. The page around the screen keeps its menu.

### New features

- **A click moves the cursor**, in the GUI, the web gateway and the TUI: a primary-button click on
  a screen cell puts the cursor there, in 3270 mode only and even while the keyboard is locked, as
  x3270's does.
- **A double click selects a word and a triple click the whole row**, in the GUI and the web
  gateway, with x3270's 300 ms click interval and its character classes, so a double click on a
  dataset name selects one qualifier, as in x3270. A non-display field reads as blanks.
- **`-cc SPEC`** (GUI, saved as `cc`, and the web gateway), x3270's `charClass`: changes which
  characters a double click's word spans, e.g. `-cc 46:48` to take a whole dataset name. A
  malformed value stops startup naming `-cc`.
- **On Linux the GUI writes every finished selection to PRIMARY**, so a middle click pastes it in
  other programs, as x3270's does. The web page never sets it: a browser fills PRIMARY only from
  a DOM text selection, which the canvas does not have, and a page has no API to write it.
- **The TUI turns on xterm mouse reporting** for the click; with it on, your terminal's own
  drag-to-select needs Shift held in most emulators (Option in iTerm2). **`-nomouse`** (saved as
  `nomouse`) leaves the mouse to the terminal.

- **A Ctrl-Shift click is the light pen**, in the GUI and the web gateway: a primary-button press
  with Ctrl and Shift held selects the field under the pointer, as x3270's `MouseSelect` does, in
  3270 mode only. On a detectable field a `?` designator turns to `>` and a `>` to `?`, a space or
  null sends the Select AID and `&` sends Enter; anything else rings the bell. It is refused while
  the keyboard is locked, as x3270's is, and it is not the light pen with Alt or Meta held too, so
  a Windows AltGr cannot fire it. The TUI has no mouse light pen, as c3270 has none.
- **Cursor Select**: the same selection at the cursor, as `CrSel` on the keypad, `Cur Sel` on the
  3279 keyboard and Cursor Select in the TUI's `Ctrl-K` list, with no chord, as x3270 and c3270
  bind none. Behind a locked keyboard it queues, as x3270's does.
- **`CursorSelect()`** in the CLI, s3270's action, sending s3270's bytes.

- **A middle click pastes** in the GUI, at the cursor: PRIMARY on Linux, as x3270's does, and the
  clipboard on macOS and Windows, which have no PRIMARY. With Alt or Meta held it pastes without
  keeping lines at the starting column (x3270's `-nomargin`).
- **Options → Overlay Paste and Margined Paste** in the GUI, saved by Save Changed Options, and
  the flags **`-nooverlaypaste`** and **`-marginedpaste`** in the GUI, the web gateway (for every
  session) and the CLI. Margined paste keeps each pasted line at the starting column without
  overlay. The TUI has neither: a terminal paste arrives as keystrokes, as in c3270.
- **`PasteString([-nomargin,] hex)`** in the CLI, s3270's scripted paste.

- **Extend the selection**, as x3270 does, in the GUI and the browser: a right press moves the
  nearer edges of the selection to the cell pressed and a right drag keeps extending; Shift-arrows
  grow it one cell at a time. With nothing selected both start from the cursor.
- **Select All** (`Ctrl-Shift-A`, `Cmd-A` on macOS, Edit → Select All) and **Unselect** (`Escape`,
  Edit → Unselect). On Linux the GUI writes the result to PRIMARY, as it does a drag's.
- **Cut** (`Ctrl-Shift-X`, `Cmd-X` on macOS, Edit → Cut): copies the selection, then blanks its
  unprotected cells and marks their fields modified. Unlike x3270's Cut, it blanks nothing while
  the keyboard is locked, a transfer is running or keystrokes are queued: the text is still
  copied, the alarm sounds, and the status line says `copied, not cut: keyboard locked`. In the
  browser it blanks only once the copy is certain, and otherwise says
  `copied, not cut: press Cut again`; a selection that copies as nothing is cut at once, and if
  the host changed what was copied before the cut reached the gateway it blanks nothing and says
  `copied, not cut: screen changed`.
- **`Ctrl-Shift-V` pastes in the GUI on macOS**, exactly as Edit → Paste (`Cmd-V`) does there, so
  the chord works on every platform as `Ctrl-Shift-C`, `Ctrl-Shift-X` and `Ctrl-Shift-A` do. Linux,
  Windows and the browser are unchanged.
- **Select URL**, behind **`-selecturl`** (the GUI and the web gateway) and, in the GUI, Options →
  Select URLs, saved by Save Changed Options. A double click on an `http://` or `https://` URL
  selects the whole URL and opens it in your web browser. It is off by default, where x3270's is
  on: with it on, the host decides what a double click opens.

### Bug fixes

- **Read Modified for the Select AID now carries each modified field's address**, as x3270's does;
  it used to stop after the cursor address, so the host could not tell which fields the light pen
  had selected. The fields' data is still withheld, as x3270 withholds it.

- **Typing, Dup or Field Mark with the cursor on a field's attribute byte is refused**, as x3270
  refuses it, instead of overwriting the attribute and deleting the field.
- **Tab from a field's attribute byte enters that field**, and **BackTab from one goes to the
  previous field**, as x3270's do; Tab used to skip to the field after, and BackTab moved forward.
- **A paste drops control characters** (other than backspace, form feed, newline, carriage return
  and tab), as x3270's does, instead of typing a substitute for each one.
- **A paste's warning counts the whole text** (`after N of M characters`), and under overlay a
  short paste names the reasons that can still refuse a character.
- **The Insert key works on macOS**: plain `Insert` toggles insert mode, in the GUI and the
  browser, and `Shift-Insert` pastes in the GUI. macOS reports a PC keyboard's Insert key as Help,
  and that key was ignored.

- **Paste warnings stay on the status line** in the GUI and the browser. `paste stopped: ...` and
  `paste short: ...` used to black out the whole screen in red and vanish with the repaint that
  followed, before anyone could read them. They are now drawn in amber over the operator
  information area, kept through repaints until your next key or click, and the screen and the
  selection stay as they were. The new Cut and Select URL warnings (`copied, not cut: ...`, a
  blocked popup in the browser, a URL the GUI could not open) are shown the same way, and so is
  the browser's `copy failed: ...`, which blacked out the whole screen until now: your selection
  stays highlighted under it, ready to copy again.
- **The GUI's model notices are on the status line too.** A Model menu or Color Mode choice that
  resets the oversize to None (`oversize is now None: ...`) and the first `3278-` model of a run
  (`-model 3278-2-E now means a mono 3278, ...`, at startup or from the menu) are shown the same
  way, and still printed to stderr. They used to black out the screen and vanish with the next
  repaint.

<a id='changelog-0.2.0'></a>
## 0.2.0 (2026-12-18)

### Backwards-incompatible changes

- **For code using `@tn3270/core` directly:** a `CodePage`'s `cgcsgid` is now the full 32-bit
  value x3270 reports (`0x02b90025` for `cp037` and `bracket`, where it was `37`), and a 16-bit
  value passed to the constructor gets x3270's `0x02b9` high half. `CODE_PAGES` is now a
  `ReadonlyMap`, and `DEFAULT_CAPABILITIES` includes the Character Sets unit. Releasing
  these as 0.2.0 marks the change.

- Library identifiers now use US spelling, with no aliases for the old names:
  - `@tn3270/core`'s `ConnectCancelledError` is now `ConnectCanceledError`, and its `code` is
    `'CONNECT_CANCELED'`;
  - `@tn3270/canvas`'s `FONT_LICENCE_FILE` is now `FONT_LICENSE_FILE`.

### New features

- The macOS release app is signed with a Developer ID, notarized and stapled (the `.dmg` itself
  is not signed, by design). The Windows installer is not signed (SmartScreen: *More info* →
  *Run anyway*); a Microsoft Store (MSIX) route is planned. The Linux packages are not signed.

- In the browser a receive downloads the file as soon as it completes, named from the host file;
  the GUI's save dialog suggests the same name.

- `-visualbell` (the same flag in the GUI, the TUI and the browser) rings the host's alarm as a
  flash instead of a sound: ~100 ms inverted in the GUI and the browser, DECSCNM reverse video in
  the TUI.

- `-codepage NAME` (alias `-charset`) chooses the host code page in the GUI, the TUI, the web
  gateway and the CLI: `bracket` (the default) or `cp037`, with x3270's aliases for them
  (`oldibm`, `37`, `us`, and so on). An unknown name is refused at startup.

- `--help` (or `-?`) and `--version` (or `-v`) in the GUI, the TUI, the CLI and the web gateway,
  each as the lone argument, as x3270 has them. Each front end's usage now lists every flag it
  accepts, including `-charset`.
- The GUI's window title, and the web gateway's browser tab, name the host first, then the model:
  `vm.example:3270 [LU01] — TN3270 3278-2-E`, or `TN3270 — not connected`.
- Help → About TN3270 in the GUI (the app menu's About on macOS) shows the version, the
  configuration and the live connection status, with a Copy button.

- Preferences. In the GUI, File → Save Changed Options (the app menu on macOS) saves the current
  settings, including a model chosen in the Model menu, to `preferences.json` in the app's data
  directory, and later launches start from them. In the TUI, `-save` writes the run's settings to
  `~/.config/tn3270/tui.json`. Flags on the command line still win. TLS weakenings
  (`-insecure`, `-noverifycert`), the host and `-devname` are never stored.

- `-mono` makes any model a mono 3278, in the GUI, the TUI, the CLI and the web gateway, and is
  saved by the GUI's and TUI's preferences.

- The GUI has an **Options** menu, as x3270's: **Color Scheme** (switching live), **Color Mode**
  (3279 color or 3278 mono, at the next connect), **Highlight Bold** and **Fixed Cursor Color**,
  all saved by Save Changed Options.
- `-highlightbold` draws intensified fields bold in 3279 mode, in the GUI, the TUI (SGR bold) and
  the web gateway; `-cursorcolor` draws the cursor red, in the GUI and the web gateway. Both are
  saved by the GUI's preferences, and `-highlightbold` by the TUI's.

- The GUI's **View** menu gains **Bigger** (`Ctrl-=`), **Smaller** (`Ctrl--`), **Fit Window**
  (`Ctrl-0`) and **Snap Window**, which step the whole-number scale and resize the window to it,
  and an **Appearance** submenu (System, Light, Dark) for the GUI's own windows.
- `-scale N` and `-appearance system|light|dark`, in the GUI, saved by Save Changed Options.

- The GUI's **File** menu gains **Connect…**, **Recent** and **Disconnect**. Connect… opens the
  Connect dialog over a running, disconnected window (its button is Cancel, and closing it never
  quits). Recent lists the last 5 hosts that connected and connects at once; the dialog's Host
  field suggests them too. They are kept in `recent-hosts.json` in the app's userData directory.
- **Disconnect cancels a connect attempt in flight**, in the GUI and through core's
  `Session.disconnect()` for every front end (`ConnectCanceledError`, worded `connection attempt
  canceled`); frontend's `tcpConnect` takes an optional `AbortSignal`.

- The GUI draws in any of x3270's seven bitmap fonts: `3270` (the default), `3270gt8`, `3270-12`,
  `3270gt16`, `3270-20`, `3270gt24` and `3270gt32`. **View → Font** chooses one by x3270's labels,
  `-efont NAME` starts in one, and Save Changed Options saves it as `efont`. About names the font
  in use.
- **View → Bigger and Smaller now step through every font at every whole-number scale** that fits
  the screen, ordered by size, so the steps are finer than whole scales of one font. From the
  default, Bigger now goes to `3270gt16` (9x16) rather than `3270` at twice the size. Fit Window
  keeps the font in use.
- APL, and the other characters only the `3270` font has, now draw in every font: the other six
  borrow them from `3270`.
- The web gateway takes `-efont NAME`: the one font every browser it serves draws, and the cell
  its `-oversize auto` measures in.

- **A host list.** The GUI and the TUI read x3270's `ibm_hosts` file at launch, from beside
  `preferences.json` or beside the TUI's `tui.json`. `-hostsfile PATH` reads another file and is
  saved with the other preferences. A name from the file works wherever a host does: on the command
  line, in the Connect dialog, and at the TUI's `Host:` prompt.
- The GUI lists the file's `primary` entries at the top of the File menu, with `a>b` names as
  submenus, and picking one connects at once. The Connect dialog suggests them too, and shows where
  a typed name leads.
- **An entry's own `L:` prefix decides TLS.** A plaintext entry connects without `-insecure`, and
  the Connect dialog's TLS box shows the entry's choice while its name is in the host field.
- `-noother on` (GUI, saved), once anything is listed, hides File → Connect… and turns the Connect
  dialog's host field into a drop-down of the listed hosts.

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

- The GUI's replay and screenshot test seams (`TN3270_GUI_REPLAY`, `TN3270_GUI_SHOT`) now exit 1
  with a one-line message when the trace cannot be read or the shot cannot be written, instead of
  hanging with the window open.
- `scripts/package-smoke.mjs` no longer idles about two minutes after its last check before
  exiting.

- With TLS on (the default), a host that never answers the TCP connect is now reported as
  `cannot connect to HOST:PORT: no answer within 30 s (CONNECT_TIMEOUT)` after 30 s, exactly as
  with `-insecure`, instead of after 10 s as a host that "accepted the connection but never
  completed a TLS handshake". The 10-second handshake deadline now starts once the host accepts
  the connection.

- The TUI's special-keys list (`Ctrl-K`) now shows the chord for every key the TUI binds: `F2`
  beside PF2, `Shift-F2` beside PF14, and so on through PF24. Twenty bound PF keys used to show a
  blank chord, as if they had none. Only Sys Req and Newline, which no key sends, are blank now.

- A file transfer the host never starts (for example TSO's `IND$FILE` ending `RC=12`, or MECAFF's
  `IND$FILE requires a MECAFF connected 3270 terminal`) now fails with x3270's wording,
  `transfer did not start within 30s`, and quotes up to five rows the host wrote after the command
  (the rest are counted), so the host's own reason is in the message. It used to say the host "may
  still be transferring" or "may still be in transfer mode", which was false: no transfer had
  started. `press Attn or Clear` now leads only while the keyboard is still
  locked. The wait is still 30 s, as in x3270. This applies in the CLI, TUI, GUI and web gateway.

- The browser's Save button no longer stays enabled after saving and hands back the previous
  file.

- On a send, the form's default `Exist=keep` did not keep anything: IND$FILE replaced the host
  file. A send now offers Replace or Append; the browser no longer shows `Exist` on a receive,
  where the browser's own download handling decides.

- The packaged GUI app (the macOS app, the Windows installer, the AppImage and the `.deb`) no
  longer ignores its first command-line argument: `TN3270 host` connects to `host` instead of
  opening the Connect dialog, and `TN3270 -model 3278-4-E host` no longer fails with "more than
  one host given". Launching from npm (`tn3270-gui`) was not affected.
- `Ctrl-]` quits only when one of TN3270's own windows has focus. It was registered as a
  system-wide shortcut, so typing `Ctrl-]` in any other application (telnet's escape key, for
  one) quit TN3270.
- The GUI also quits on `Ctrl-Q`, from any of its windows, on every keyboard layout (`Ctrl-]`
  needs AltGr on German and French keyboards). Linux and Windows get a File menu with Quit
  (`Ctrl+Q`); they had no Quit item before. On macOS, Quit stays in the app menu (`Cmd-Q`).
- The TUI quits on `Ctrl-Q` as well as `Ctrl-]`, and the `Ctrl-K` special-keys list now ends with
  a Quit line, which needs no chord at all. The startup hint says `Ctrl-] or Ctrl-Q quits`.

- `Mode=ascii` file transfers now convert line ends locally, as x3270 does, in every front end
  (GUI, TUI, CLI and web gateway): a receive drops every CR and `^Z` wherever they appear, and a
  send puts a CR before each LF that does not already follow one. `Cr=keep` turns both off; the
  `Cr` names are not directional. A received text file now gets LF line ends and no trailing `^Z`;
  an LF-only file is now sent with CRLF.

- Blink and intensify are now drawn in the GUI and the browser, as x3270 draws them: a blinking
  cell's glyph is hidden while its 500 ms off phase is current, and an intensified cell's glyph is
  overstruck one source pixel to the right. The TUI already drew both, through SGR 5 and SGR 1.
- The host's alarm now rings in every front end: the GUI's system beep (`shell.beep()`), a short
  WebAudio tone in the browser, and BEL in the TUI.

- The keyboard now follows x3270's lock rules in every front end. Keys pressed while the host
  holds the keyboard (after Enter, before the first screen) are queued and run when it unlocks,
  shown by a `T` in the status line; Reset with keys queued discards them first. An operator
  error (`X Protected`, `X Numeric`, `X Overflow`) locks the keyboard: further keys are dropped
  with the bell until Reset or a cursor move (Tab, BackTab, Home, the arrows, EraseEOF,
  EraseInput) clears it. Keys pressed during a file transfer are dropped.
- Insert mode ends on every AID, on Reset and when the host restores the keyboard, and an insert
  uses any NUL after the cursor in the field. The keypad's Ins button sets insert mode on.
- Backspace closes up the field (x3270's Erase) instead of leaving a gap; Delete and EraseEOF
  work on an unformatted screen.
- A letter typed in a numeric field is accepted, as x3270 does by default (`numericLock` off).
- Attn sends Telnet IP on a bound TN3270E session, and shows `X -f` on an unbound one, as
  x3270 does; a classic session still gets BREAK.

- The default host code page is now x3270's `bracket`, so `[` and `]` are sent and shown as
  EBCDIC 0xAD and 0xBD, as x3270 does, rather than cp037's 0xBA and 0xBB. A host that shows Ý
  and ¨ where you typed brackets expects cp037: use `-codepage cp037`.

- The GUI's Connect dialog now starts with the model given by `-model` (or the preferences file)
  instead of always the built-in default.

- **The model's 3278/3279 prefix is now the color mode, as in x3270.** `-model 3279-N` (or a bare
  `N`) is a color 3279, and `-model 3278-N` is a mono 3278 drawn in green. **An explicit `3278-`
  model used to draw in color, and now draws mono**: use `3279-N` for color. The first `3278-`
  model in a run prints a notice saying so. The default is now `3279-2-E`.
- A color model 2 or 3 is advertised as `IBM-3279-N`, as x3270 does, instead of always
  `IBM-3278-N`. Checked live against MVS 3.8j TSO and VM/370.

- **A mono (3278) session now draws intensified fields bold**, as x3270 does. Every mono cell is
  green, so before this an intensified field looked exactly like a normal one.

- **About's Model line follows the menus.** It showed the command line's `-model`, so after a
  Model menu or Options → Color Mode change it named the startup model until a restart.

- **A key the GUI cannot handle no longer freezes it.** Keys typed in the keypad and keyboard
  windows reach the main process unfiltered. One that the shared key handling refuses is now
  reported (`action dropped: KIND: reason`) and dropped. Before, it froze the app until killed.

- Characters a host sends behind a Graphic Escape (the `GE` order, or `RA` with a GE fill: APL,
  and GE box-drawing characters) are no longer shown as the unrelated character with the same
  byte in the session's code page (APL alpha as `^`), in any front end. The GUI and the browser
  draw them from the font's APL page, as x3270 does. The TUI, copy and the CLI's `Ascii()` give
  their Unicode characters (`⍺`, `┌`, `─`), and a byte with no Unicode equivalent is a space.
- Read Buffer and Read Modified send a Graphic Escape character back behind its `GE` order, so the
  host reads the character it wrote, not a different one.
- Resizing the GUI or browser window while an error message is shown keeps the message up,
  re-wrapped to the new size, instead of drawing the old screen over it. In the GUI the View size
  commands are refused while a message is shown, so before this a resize could leave them doing
  nothing with no message left to say why.

- **cp1158's euro sign is now at the byte IBM's CCSID 1158 actually puts it, 0xE1** — a
  slip in x3270's own `unicode.c` had a control character (U+0088) there instead.
- **The TUI now draws a Thai (or any Unicode category M) combining mark in its own column**,
  written as a space followed by the mark rather than overlaid on the cell before it — the
  convention xterm uses, which the TUI's renderer did not yet follow, so a combining mark ran
  the rest of the row one column short of where the host put it.

### Other changes

- CI builds and launches sandboxed Mac App Store and MSIX stand-ins of the GUI on every run, so a
  change that breaks under either store's confinement fails its own run. Nothing is submitted or
  uploaded.

- **CLI, incompatible:** `BackSpace()` now only moves the cursor left, as s3270's does; the new
  `Erase()` is the destructive form. `Insert()` sets insert mode on; the new `ToggleInsert()`
  toggles. Enter, Clear, PF, PA, Attn and SysReq no longer fail on a locked or disconnected
  session; as in s3270 they are queued or dropped.

- A Graphic Escape position the operator erases with Erase EOF stays a GE position, as in x3270,
  and draws blank. x3270 draws a stipple there; that difference is deliberate.
- The CLI's `ScreenJson` marks a Graphic Escape cell with `"ge":true`. Every other cell prints as
  before.
- The fonts' license notices, every font's verbatim (one of them Network Computing Devices'
  notice for `3270-20`, its `10x20`), are in `LICENSE-3270-font.txt`, which now ships in
  `@tn3270/canvas`'s `dist/` and in the GUI's bundle.
- `@tn3270/canvas` bakes one atlas per font, `atlas-<font>.{bin,json}`, and `readAtlas` takes a font
  name; `ATLAS_FILES` is gone. The package has no stable API, so only a direct importer notices.

- File → Recent records a host-list name as you typed it, with the TLS that connect used, and
  looks it up again on every use, so a recent follows its entry when the file changes.
- A TLS failure on an `L:` entry says `Remove L: from NAME in ibm_hosts` instead of telling you to
  untick TLS, which an entry ignores.
- Problems in the file (short lines, an empty part of an `a>b` name, a repeated name, a name like
  `lu@mvs` that cannot be looked up) are reported in one line at launch. A name that cannot be
  looked up is not listed in the File menu or the Connect dialog. An entry's login actions are kept but not run yet, and the first connect
  to one says so.

- Messages and documentation use US spelling ("canceled", "color", "license"). Changed messages
  include "connection attempt canceled" and the browser's "transfer canceled; nothing was
  downloaded".
- `@tn3270/frontend`'s `license` field is now `MIT AND BSD-3-Clause`. Its `LICENSE` carries
  x3270's `ft.c` notice, because its transfer keyword parser and command builder are a port of
  `ft.c`.
- `@tn3270/gui`'s `LICENSE` now carries x3270's `unicode.c`, `fb-x3270` and `ft.c` notices for the
  core and frontend code its bundle inlines. The bundle copies it to `app/LICENSE`, so the desktop
  installers ship the notices too. Before, they shipped only the fonts' notices.
- Disconnect moved from the GUI's Model menu to File, so a `--terminal-type` session has one too.

<a id='changelog-0.1.4'></a>
## 0.1.4 (2026-11-10)

### Other changes

- Each release now has a GitHub release page carrying the GUI's native installers (macOS, Linux
  x64 and arm64, Windows), the same files the release's CI run built and tested, with a
  `SHA256SUMS` file to check your download against, and notes saying what changed.
- The project now keeps this changelog, `CHANGELOG.md`.

<a id='changelog-0.1.3'></a>
## 0.1.3 (2026-11-09)

### Other changes

- The first release published to npm by the project's own tag workflow rather than by hand. Each
  package now carries an npm provenance attestation, which `npm audit signatures` verifies.
- No user-facing change from 0.1.1.

<a id='changelog-0.1.2'></a>
## 0.1.2 (2026-11-09) — not released

### Other changes

- Never published: the release failed before anything reached npm, and the version is skipped.

<a id='changelog-0.1.1'></a>
## 0.1.1 (2026-11-09)

### New features

- The TUI (`tn3270`) asks for a host when started at a terminal without one.

### Bug fixes

- The GUI's Connect dialog stays open when a connection fails, so you can correct the host and
  retry instead of starting over.
- Connecting to a plaintext host that doesn't answer now gives up after 30 seconds, instead of
  after the system's TCP timeout (about two minutes on Linux).
- A host that is down or misspelled is reported as a failure to connect, even with TLS on, rather
  than as a TLS problem.

### Other changes

- The minimum Node version is lowered from 22 to 20.19 (what Debian 13 packages).

<a id='changelog-0.1.0'></a>
## 0.1.0 (2026-11-08)

### New features

- First release on npm: `@tn3270/cli` (an s3270-style scripting client), `@tn3270/tui` (a
  c3270-style terminal client), `@tn3270/web` (a browser gateway) and `@tn3270/gui` (an Electron
  GUI), with the libraries they share.
- Native installers for the GUI, built by CI: macOS universal `.dmg`/`.zip`, Linux x64 and arm64
  AppImage and `.deb`, and a Windows x64 installer. They are unsigned: macOS needs *Open Anyway*
  in System Settings, Privacy & Security, and Windows SmartScreen needs *More info*, *Run anyway*.
