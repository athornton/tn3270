# tn3270

A TN3270 terminal emulator for macOS, Linux and Windows, in TypeScript.

No good graphical 3270 client has existed for the Mac since Brown University's
tn3270, which stopped being usable somewhere around the transition to OS X. The
options since have been x3270 under X11, commercial Windows emulators, or a
terminal-mode client in a window that does not know it is pretending to be a
3278. This project is an attempt at the client that ought to exist: a real 3270
data-stream implementation with a native-feeling GUI, correct enough that a host
cannot tell it from the hardware.

**Status: four working front ends** — an s3270-compatible scripting CLI, a c3270-style TUI, an
Electron GUI, and a web gateway that serves the GUI's own renderer to a browser over a WebSocket.
The protocol core, extended data stream with Query Reply, 3279 color, `IND$FILE` file transfer
(CUT and DFT, from every front end), TLS, screen models 2–5, oversize and TN3270E are all done,
and everything but TN3270E is verified against two live hosts — VM/370 and MVS 3.8j. All four
front ends are on npm, with native installers for macOS, Linux and Windows; see *Installing*. The
mouse selects text, presses keypad buttons and places the cursor with a click, a double or
triple click selects a word or a line, and a Ctrl-Shift click is the light pen.
See *What is not implemented* for known gaps and deficiencies.

## Installing

On npm since 0.1.0 (2026-11-08); the latest release is **0.2.0** (2026-12-18). Releases are
published from a `vX.Y.Z` tag by `.github/workflows/package.yml`, with npm provenance since 0.1.3
and a GitHub release since 0.1.4. Procedure and history: `docs/releasing.md`.

```sh
npm install -g @tn3270/cli    # tn3270-cli -- the s3270-style scripting client
npm install -g @tn3270/tui    # tn3270     -- the c3270-style terminal client
npm install -g @tn3270/web    # tn3270-web -- the browser gateway
npm install -g @tn3270/gui    # tn3270-gui -- the Electron GUI
```

**Not root?** `-g` writes to npm's global prefix, which is a system directory for a packaged Node.
Either point the prefix at your home directory once (`npm config set prefix ~/.npm-global`, then
put `~/.npm-global/bin` on `PATH`), or install without `-g` and run the commands from that
directory with `npx` (`npx tn3270 host`, `npx tn3270-gui`) or as `./node_modules/.bin/tn3270`. A
plain `npm install` does not touch `PATH`. Without root the GUI on Linux may also need
`--no-sandbox` (see the sandbox note below).

Each published package declares `"engines": {"node": ">=20.19"}` (Node 20.19 is what Debian 13
packages). CI tests Node 22 on the five packaging runners and Node 20.19 on one more Linux job.
`@tn3270/gui` also needs Electron's own binary, a ~120 MB download (~280 MB unpacked), which
Electron 44 fetches on first use rather than during `npm install`: the first `tn3270-gui` prints
`Downloading Electron binary...` and takes a while. That is the download, not a hang. See
`packages/gui/README.md`.

**Native installers**, from `npm run package:gui` via electron-builder: a macOS universal `.dmg`
and `.zip`, Linux x64 and arm64 AppImage and `.deb`, and a Windows x64 NSIS `.exe`. Each GitHub
release from 0.1.4 on (tag `vX.Y.Z`) carries all seven, built and smoke-tested by that tag's CI run
on five runners, with a `SHA256SUMS` beside them (`sha256sum -c SHA256SUMS` on Linux, `shasum -a
256 -c SHA256SUMS` on macOS; `--ignore-missing` checks only the ones you downloaded) and notes
quoting that version's `CHANGELOG.md` entry. Earlier versions' installers were CI artifacts only.
Minimum OS is Electron 44's: macOS 13 (Ventura), Windows 10, and Linux distributions Chromium
still supports.

**Signing.** From 0.2.0, the first release after 0.1.4, the macOS `TN3270.app` (in the `.dmg` and
the `.zip`) is Developer ID signed, notarized and stapled; the `.dmg` file itself is not signed, by design.
Releases up to 0.1.4 are unsigned. The Windows `.exe` is unsigned and is to stay so (the Store's
MSIX, below, is signed by Microsoft), and the Linux packages are unsigned. CI artifacts are
unsigned too, except from a tag run or a `sign`-ticked dispatch.
`scripts/verify-signatures.mjs` checks the mac and Windows signature state on every run. To open
an unsigned build (Gatekeeper's *Open Anyway*, SmartScreen's *Run anyway*), see
`docs/releasing.md`, *Unsigned-app notes*.

**Stores.** The Microsoft Store (as an MSIX, which Microsoft signs) and the Mac App Store are both
planned. Nothing is submitted before x3270 parity (*Staging*). CI already builds sandboxed
stand-ins for both and launches them on every run (`scripts/store-probe.mjs`; `docs/releasing.md`,
*Store probe*). The NSIS `.exe` stays on the GitHub release for people who prefer it.

**Starting `tn3270-gui` with no host opens a Connect dialog**: host (the same
`[prefix:][LU,LU@]host[:port]` the command line takes), model (default `3279-2-E`), and a TLS
checkbox (on by default; untick it for a plaintext host such as Hercules). **It stays open until a
connect succeeds.** While an attempt is in flight its error line shows `Connecting to
HOST:PORT...`, for up to the 30-second connect deadline, plus with TLS on the 10-second
handshake deadline that starts once the host accepts the connection.
A failure is shown on that same line, never in the terminal window (the wordings are in
*Connecting over TLS*), and the fields keep what you typed, so pressing Connect again **retries the
SAME session** with whatever you changed. **Quit, Escape and closing the dialog all quit the app
until a connect has succeeded**, including mid-attempt. Once connected the dialog closes for the
rest of the run: a dropped connection goes through the ordinary reconnect, and another host is
`File` → `Connect…` once disconnected (*Using the GUI*). With `--terminal-type` on the
command line the terminal type is fixed for the run, so after the first attempt the dialog's Model
control is disabled (its title says why). A launch given a host takes it from the command line,
exactly as the other front ends do.

**On Linux, `tn3270-gui` leaves Chromium's sandbox on.** npm cannot install `chrome-sandbox` setuid
root, which only matters on systems that block unprivileged user namespaces (Ubuntu 23.10+ under
AppArmor, some hardened kernels); there, Electron aborts and `tn3270-gui` prints two fixes: `chown
root:root` and `chmod 4755` on the `chrome-sandbox` binary the message names, or add `--no-sandbox`
to the command line. See `packages/gui/README.md`.

**The icon** is our own drawing of a 3270-family terminal: the CRT hood jutting forward over a
set-back base, a separate keyboard, and the screen in the 3279's seven colors, with no text.
`packages/gui/resources/icon.svg` is the source; `node packages/gui/scripts/render-icon.mjs`
re-renders the 1024x1024 `icon.png` (window icon; electron-builder makes the `.icns` and `.ico`
from it) and the Linux set `icons/16x16.png` ... `512x512.png`, each drawn from the SVG at its own
size. Commit the PNGs with any change to the SVG.

## What works today

**A usable terminal client, driven interactively against both live hosts.**

```sh
node packages/tui/dist/main.js -insecure -model 3279-2-E 127.0.0.1:3271
```

`-insecure` is there because TLS is on by default and Hercules cannot speak it; against
a modern host you would leave it off. See *Connecting over TLS*.

- **MVS 3.8j (TK5)** — logs on to TSO, reaches ISPF's primary option menu, pages
  through the tutorial, exits and logs off cleanly. Reproduced on four separate
  userids.
- **VM/370 (VM/CE 1.2)** — logs on, reaches CMS, has `QUERY DISK A` answered *by CMS*
  with its disk table, and logs off with CP's own `LOGOFF AT` accounting.

**3279 color is proven on the wire.** TK5's ISPF menu renders five distinct foreground colors,
two of them (turquoise, neutral-white) from the host's SA/SFE extended attributes, which the
base-attribute map alone cannot produce. The SA orders we parse are **byte-for-byte identical to
s3270's** on the same panel, checked as a color-capable 3279.

**`IND$FILE` works from every front end, in both directions and both protocols**, with a binary
round-tripping byte-identically. The CLI has `Transfer()`; `Ctrl-T` opens a form in the TUI, a
window in the GUI and an overlay in the browser. Live witnesses: the CLI, the TUI's form and the
GUI's window on both hosts (the GUI over CUT on VM and DFT on TSO), and the browser on VM over CUT
only; DFT from a browser is still owed. **The host chooses the protocol**: DDM
is advertised by default, so a DFT-capable host (TSO) picks DFT, and `-ddm off` forces CUT (see
*Using the CLI*). CUT needs a 24x80 screen; DFT works at any size, so a `-model 3279-4-E` session
can transfer only over DFT. One host quirk: **CMS ignores `Lrecl` for `Recfm=V`**, while TSO
honors it as a maximum, so a `V 80` readback on CMS does not confirm the field took effect. See
*File transfer (IND$FILE)* and *Verification*.

**There is a GUI.** `packages/gui` is an Electron window with a canvas renderer that blits glyphs
from atlases baked out of x3270's own seven bitmap fonts, at integer scale with antialiasing off. It
renders live screens from both Hercules systems, sizes itself to the model the host negotiates,
and takes typed input. See *Using the GUI*.

**And there is a browser gateway.** `packages/web` serves that same canvas renderer — the same
file, not a copy — to a browser, with a WebSocket where the Electron app has IPC. It renders live
screens from both Hercules systems, and has the keypad, the keyboard, copy and paste, the model
picker and file transfer. `packages/web/scripts/browser-shot.mjs` checks that the served page is
pixel-identical to the Electron app's own screenshot golden. See *Using the web gateway*.

**A keypad of 49 buttons and a 122-key keyboard.** `Ctrl-K` opens the keypad — PF1–PF24,
PA1–PA3, and the special keys a PC keyboard has not got, including Dup, Field Mark, Sys Req,
Newline and Cursor Select — and `Ctrl-B` the full 3279 keyboard. In the GUI each is its own
window; in the browser, an opaque overlay; in the TUI, `Ctrl-K` gives a keyboard-navigable list.
See *The keypad*.

**TN3270E negotiates end to end** — device type, functions, the 5-byte header, SNA responses,
SYSREQ and LU selection — against real s3270, an in-repo TN3270E server and recorded hosts, but
**not against a live host**. See *TN3270E* and *Verification*.

These terminal harnesses come with it, because "it looked right" is not a result (the GUI and
browser ones are listed under *Verification*):

- `packages/tui/scripts/live-drive.py <tk5|vm|vmclick|tk5click|vmxfer|tsoxfer>` drives the TUI against a real host over
  a pty and reconstructs what was actually drawn. It counts reverse-video cells and
  solid blocks, and reports whether it confirmed its own logoff.
- `packages/tui/scripts/pty-smoke.py` does the same host-free against a local minimal
  TN3270 server: 15 checks, including that your terminal still echoes afterwards and that a
  click moves the cursor, then 5 more in a `-nomouse` run.
- `packages/cli/scripts/drive-playback.py` replays **recorded real hosts** through
  x3270's own `playback -b`, which asserts our replies byte for byte with no host and
  no network. It needs a built suite3270 alongside this repo; 10 of 10 traces pass.

## Build and test

Developed on Node 26; CI tests Node 22 and the `engines` floor, Node 20.19 (see *Installing*).
**The test suite needs more than the client does**: `integration.test.ts` drives the gateway with
Node's own built-in `WebSocket`, which is what makes it an independent check of our hand-rolled
framing, and that global is only unflagged from Node 22 (CI's 20.19 job sets
`--experimental-websocket`). Only `packages/gui` depends on anything outside the workspace, and its
dependency is Electron. **`packages/web` adds none** — Node has a WebSocket client but no server,
so the framing is hand-rolled behind a seam that a `ws` wrapper could replace wholesale.

The package graph: `frontend` depends on `core`, and `node-files` on `frontend`. `canvas` depends
on `core` and `frontend`. `cli` and `tui` use `core`, `frontend` and `node-files`; `gui` and `web`
use those three plus `canvas`.

```sh
npm install        # pulls Electron (see Installing for its size)
npm run build      # NOT `npm run build --workspaces`, which fails on the
                   # data-only fixtures package
npm test
npm run typecheck
```

`npm run build` also bakes the GUI's seven glyph atlases out of the vendored bitmap fonts, so it is
not optional before running the GUI. `npm install` may not run Electron's own postinstall,
depending on your npm's script-approval settings; the binary is then fetched on first launch, as
described under *Installing*.

## Using the GUI

```sh
tn3270-gui -insecure -model 3279-4-E HOST:PORT          # installed from npm
npm run build                                           # or from a checkout
./node_modules/.bin/electron packages/gui/dist/main.js -insecure -model 3279-4-E HOST:PORT
```

**The window title names the host first**, for example `vm.example:3270 [LU01] — TN3270 3279-2-E`,
or `TN3270 — not connected`, so several windows stay distinguishable in a taskbar that truncates.
**Help → About TN3270** (the app menu's About on macOS) shows the version, the configuration (model,
terminal type, color mode, code page and CGCSGID, scheme, font, keymap) and the live connection
status (host, LU, TLS, TN3270E, connected since, bytes and records), with a Copy button for bug reports. **`tn3270-gui --help`** prints
the usage and **`--version`** (or `-v`) the version block, each only as the lone argument, as
x3270 does; the TUI, CLI and web gateway take the same two flags.

**Preferences.** File → Save Changed Options (the app menu on macOS) writes the current settings
to `preferences.json` in the app's data directory (for the native installers `~/.config/TN3270/`
on Linux, `~/Library/Application Support/TN3270/` on macOS, `%APPDATA%\TN3270\` on Windows; an npm
or checkout launch, which starts Electron on a file, uses Electron's own, e.g. `~/.config/Electron/`
-- measured, `packages/gui/scripts/bundle.mjs`), and the next
launch starts from them. That includes a model chosen in the Model menu, which the Connect dialog
then offers as its default. It's a flat JSON object keyed by flag name, e.g.
`{"model": "3279-4-E", "scheme": "green", "codepage": "cp037", "visualbell": true}`. The stored
keys are `model`, `oversize`, `scheme`, `codepage`, `sbcscgcsgid`, `visualbell`, `mono`, `highlightbold`,
`tn3270e`, `bind-image`, `bind-limit`, `ddm`, `cafile`, `hostsfile`, `cursorcolor`, `scale`, `appearance`,
`efont`, `noother`, `cc`, `nooverlaypaste`, `marginedpaste` and `selecturl`. A saved `sbcscgcsgid` applies to whichever `-codepage` is in effect at the
next launch, exactly as x3270's `sbcsCgcsgid` resource overrides whatever `codepage` resource is
set. A relative `hostsfile` is saved as an absolute path, so a later launch from
Finder or the Start menu finds the same file; one that expands to an absolute path (`~/x`,
`$HOME/x`) is kept as typed. A flag on
the command line beats the file. **`-insecure`, `-noverifycert`, the host, `-devname` and
`--terminal-type` are never stored**: a saved TLS weakening would apply to
every connection. A bad value stops startup with the file's name; an unknown key is a warning.

With no host it opens the Connect dialog (see *Installing*). The flags are the TUI's —
`-model`, `--terminal-type`, `-oversize`, `-tn3270e on|off`, `-bind-image`, `-bind-limit`, `-ddm`,
`-devname`, `-codepage`, `-sbcscgcsgid`, `-scheme`, `-mono`, `-highlightbold`, `-visualbell`, `-hostsfile PATH`, the TLS
set, and the full `[prefix:][LU,LU@]host[:port]` shape — except `--colors`, since a canvas draws 24-bit RGB
straight from the scheme, and `-nomouse`, since there is no terminal whose own selection the mouse
could take over — plus six of the GUI's own, `-cursorcolor`, `-scale`, `-appearance`, `-efont`,
`-noother on|off` and `-cc SPEC` (*Copy and paste*) — and the paste modes, `-nooverlaypaste` and
`-marginedpaste` (*Copy and paste*), which the CLI and the web gateway take too but the TUI does not,
and `-selecturl` (*Copy and paste*), which the web gateway takes too.
That is not a coincidence: the front ends parse them with the same code in `packages/frontend`.
`-scheme` and `-highlightbold` are not shared with the CLI, since a script-driven client has nothing
to render; see *Using the TUI* for what `-scheme` picks between. (`-oversize auto` measures the display here; see *Oversize*.)
The web gateway takes a smaller set; see *Using the web gateway*.

**The host's alarm rings as the system beep (`shell.beep()`); `-visualbell` flashes the canvas
(~100 ms, inverted) instead of ringing it.**

**`Ctrl-]` or `Ctrl-Q` quits** (`Ctrl-Q` works on every keyboard layout; `Ctrl-]` needs AltGr
on German and French ones), as does File → Quit on Linux and Windows and Cmd-Q on macOS.
**`Ctrl-C` does NOT** — it is the Clear AID, which a 3270 user needs
constantly to dismiss VM's `MORE...` state. `Ctrl-R` is Reset, `Ctrl-U` is EraseInput,
`Ctrl-A` is Attn, `Ctrl-D` is **Dup**, `Ctrl-F` is **Field Mark**, `Ctrl-K` the keypad, `Ctrl-B`
the keyboard, `Ctrl-T` the transfer window, `Alt-M` the Model menu, `Insert` toggles insert mode
and `Shift-Insert` pastes, as does `Ctrl-Shift-V` everywhere in the GUI (*Copy and paste*), F1–F12 are PF1–PF12 and shifted F1–F12 are
PF13–PF24, following c3270. The selection keys (*Copy and paste*): **`Ctrl-Shift-A` is Select
All** (it used to reach Attn, as `Ctrl-A` still does), `Ctrl-Shift-X` is Cut, `Cmd-A` and `Cmd-X`
on macOS; `Escape` unselects, and **Shift-arrows extend the selection** rather than move the cursor. **PA1/PA2/PA3 are `Option`/`Alt` + `1`/`2`/`3`** — matched on the
physical key, so they work whatever your Option key is configured to type. On a Mac where
left-Option is remapped to Command, use right-Option: `Cmd`-digit is deliberately left for
menu accelerators.

`Ctrl-D` and `Ctrl-F` are c3270's own bindings (`Common/fb-c3270:186-187`). **Dup writes EBCDIC
`0x1C` and then performs a TAB** — the manual's own wording, p. 7-12 — which is the opposite of
what x3270's auto-skip suppression looks like on its own; **Field Mark writes `0x1E` and advances
like an ordinary typed character.** A numeric field accepts Dup and refuses Field Mark, per the
manual's permitted set (p. 4-13).

**Sys Req and Newline have no chord, in any front end, and that is deliberate.** c3270 defines no
Sys Req chord either; Newline's would be `Ctrl-J`, which *is* `\n` (0x0a) and already means Enter
in a terminal — one byte cannot be both, and turning Return into a cursor move is not a trade
worth making. The keypad button is their route, which is a large part of why the keypad exists.
Sys Req sends a test request read heading (`01 6c 61 02`) followed by any modified field data on a
classic session, rather than an AID.

**While disconnected, `Enter` and `Ctrl-C` (Clear) reconnect to the same host and port**, and send
nothing. VM prints `Press Enter or Clear to continue` in the instant a `LOGOFF` drops the line, on
the last screen it ever painted. The status line says so too: `X Disconnected -- press Enter to
reconnect`, and only once there is a host to go back to, so a replayed trace does not offer a key
that cannot work. **This is a deliberate divergence from x3270**, which binds no key to its
`Reconnect()` action; the TLS decision, the port and any `N:` or `LU@` from the original host
argument are all replayed, never re-derived, and a second press while the first attempt is still
dialling is refused rather than opening a second socket.

**The window sizes itself to the screen the host negotiates**, at the largest whole-number
scale of its font that fits 80% of your display. Whole numbers only: the fonts are bitmaps, and a
fractional scale would smear them. A model 4 is 43 rows, and the host decides that *after*
connecting — VM sends Erase/Write Alternate — so the window may grow a moment after the
first paint.

The glyphs come from x3270's own bitmap fonts, each baked into a sprite atlas of its own by
`npm run build`, drawn with antialiasing off. That is what makes it look like a 3278 rather
than a terminal in a window, and it is also why screenshots of it can be compared byte for
byte (`packages/gui/scripts/shot.mjs`, with a golden for each font). There are x3270's seven,
under x3270's names: `3270` (9x14, the default), `3270gt8` (5x8), `3270-12` (7x12), `3270gt16`
(9x16), `3270-20` (10x20), `3270gt24` (14x24) and `3270gt32` (18x32). Choose one with **View →
Font** or `-efont NAME`. **Only `3270` has APL.** Above their first 256 (character generator pages 1
and 2) the other six have 56 glyphs each (58 in `3270-12`), among them the GE box-drawing set,
where `3270` has 175. So they lack APL and 117-119 codes in all, and their atlases borrow those
glyphs from `3270` when they are baked. In `3270gt16` they are drawn exactly, on the baseline,
and in `3270gt32` exactly at twice the size. In the other four they are stretched to the cell,
and APL at `3270gt8`'s 5x8 is rough. (x3270 draws the X server's stipple for the glyphs a font
lacks: borrowing them is a deliberate improvement.)
The fonts and their notices are x3270's; see *License*.

**A character the host sends behind a Graphic Escape draws from those glyphs** (since 2026-12-01).
That is the `GE` order, or `RA` with a GE fill: APL, and the GE line-drawing characters a panel
can use for boxes. Its byte is looked up on the font's page 1, as x3270 draws it, in every font and
in the browser, whatever the code page. Before, it drew as the code page's character for the same
byte, so APL alpha showed as `^`. The TUI shows it as its Unicode character (`⍺`, `┌`, `─`), as
c3270 does. A GE byte outside the APL character set draws the font's stipple, as in x3270. One
difference is deliberate: a GE position the operator erases (Erase EOF keeps it a GE position)
draws blank here, where x3270 draws that stipple at each erased GE position.

**The mouse.** On the 3270 canvas, a primary-button click moves the cursor to the cell clicked,
a double click selects a word and a triple click the row, and a drag selects a rectangle of text
for copying (*Copy and paste*). A middle-button release on the screen pastes, at the cursor and
not the pointer (*Copy and paste*), in the GUI; in the browser the middle button is the browser's.
**The right button extends the selection** (*Copy and paste*), and opens no context menu over the
screen, in the GUI and the browser. A press off the screen region does nothing. A click moves the cursor only in 3270 mode, as x3270's does, and moves it even while
the keyboard is locked, as x3270's does; a double or triple click first puts back a cursor its
first click moved. The keypad, the keyboard and the transfer form are real HTML controls in their
own windows, so the mouse works on them as in any window.

**The light pen.** A primary-button press with Ctrl and Shift held is a light-pen selection of the
cell pressed, x3270's `MouseSelect` on its `Ctrl Shift<Btn1Down>` (`x3270/fb-x3270:289`), in the
GUI and the browser, in 3270 mode, at the press: it starts no selection and moves no cursor. On a
detectable field, a `>` designator turns to `?` and a `?` to `>`, toggling the field's modified
flag and sending nothing, while a space or null sends the Select AID and `&` sends Enter; anything
else rings the bell. Each press logs a `lightpen at (row,col): ...` line. It is refused while the
keyboard is locked, as x3270's is, and with Alt or Meta held too it is an ordinary press, where
x3270 takes them: a Windows AltGr is Ctrl+Alt, and must not fire the pen. The **Cursor Select**
key (`CrSel` on the keypad, `Cur Sel` on the 3279 keyboard, no chord, as x3270 binds none) is the
same selection at the cursor, and queues behind a locked keyboard as x3270's does. The TUI has the
key in its `Ctrl-K` list but no mouse light pen, as c3270 has none. **On macOS** (checked by hand
2026-12-24) the Ctrl-Shift press works in the GUI, Chrome and Safari, with no context menu; **in
Firefox on macOS it does not**: Firefox takes the press for its own context menu and the page never
sees it, so use the Cursor Select key there. Text selection is deliberately not built on the light
pen (see *What is not implemented*).

**The menu bar.** File has the host list's entries (*Host list*), Connect…, Recent, Disconnect,
Print Screen…, Save Screen Contents…, Save Screen Contents Continuously…, Save Changed Options and
Quit (on macOS the connection and screen items share a File menu of their own, a separator between
the two groups, and the app menu has About, Save and Quit);
Edit has Cut, Copy, Paste, Select All and Unselect; View has Keypad, Keyboard, the size items, Font and Appearance; Options has the
appearance, the paste modes, Select URLs and Code Page (below); Model chooses the model and oversize; Help has About.

**File → Print Screen…** (`Cmd-P` on macOS, `Ctrl-Shift-P` elsewhere — neither chord is bound to
anything on the 3270 canvas, so the menu accelerator owns it outright) loads the current screen as
HTML into a hidden window and shows it through the system print dialog. **Print Screen prints
backgrounds**: the page is the same black one `screenToHtml` always draws, with the screen's colors
and reverse video printed rather than left white, so a print or a Save as PDF comes out looking
like the terminal. A canceled dialog does nothing; a failed print is a status-line notice
(`print failed: <reason>`). **File → Save Screen Contents…** writes the current screen once,
straight to the OS save dialog; **Save Screen Contents Continuously…**, a checkbox, does the same
and keeps recording every screen the host replaces, by the same per-write rule x3270 uses for its
own screen trace. **The saved format comes from the chosen file's suffix**: `.html` or `.htm` (any
case) is HTML, anything else is text — there is no separate format picker. While continuous saving
runs, the checkbox stays checked and its label grows the file's base name
(`Save Screen Contents Continuously (to FILE)`); choosing it again stops and closes the file, as do
Quit and closing the window. **A continuous save survives a disconnect**: reconnecting keeps
appending to the same open file rather than starting a new one. A write failure stops continuous
saving with a status-line notice, `screen save stopped: <reason>` (also on stderr). There is no
printer target for either item in the GUI, and no RTF: see *What is not implemented*.

**The Options menu** (since 2026-11-25), as x3270's: **Color Scheme** switches the palette live
(enabled only in 3279 color mode); **Color Mode** chooses 3279 color or 3278 mono by swapping the
model's prefix, applied at the next connect and disabled while connected (absent under `-mono` and
`--terminal-type`); **Highlight Bold** draws intensified fields bold in 3279 mode (mono always
does), `-highlightbold`; **Fixed Cursor Color** draws the cursor red rather than in its cell's
color, `-cursorcolor`. All four are saved by **Save Changed Options**. The TUI takes
`-highlightbold` (as SGR bold) and the web gateway both flags, for every session it serves.
**Overlay Paste** (checked by default, as x3270's; `-nooverlaypaste` starts it off) and **Margined
Paste** (`-marginedpaste`) are x3270's two paste toggles (*Copy and paste*); they apply from the
next paste, change nothing on screen, and are saved too. **Select URLs** (`-selecturl`, saved as
`selecturl`) makes a double click on an `http://` or `https://` URL select and open it (*Copy and
paste*). It is **off by default, where x3270's is on**.

**The Options menu's Code Page item** (since 2026-12-15, 15c part 3): a submenu built from x3270's
`charsetList`, one entry per x3270 `charsetList` label and a **With Euro Sign (€)** submenu for the eleven
CP 114x/1158 entries (IBM's revisions of older pages with `€` added; x3270 labels it just "Euro",
which reads as "European", so we say what it means), laid out
as x3270's own Options → Code Page menu is. Each entry is a checkbox, checked when its page is the
session's current one — `Polish (CP 870)` and `Slovenian (CP 870)` are both checked at `cp870`, as
x3270 marks by page name rather than by index. Picking an entry switches the session's code page
live, with no reconnect; Help → About's `Host EBCDIC code page` line follows it; `-sbcscgcsgid`
still overrides the reported CGCSGID either way. **Save Changed Options** saves the pick as
`codepage`. The TUI and the web gateway take `-codepage` (alias `-charset`) only; neither has a
code page menu.

**The View menu's size, Font and Appearance items** (since 2026-11-27; fonts since 2026-12-01):
**Bigger** (`Ctrl-=`, the key marked `+`) and **Smaller** (`Ctrl--`) step through a ladder of
every font at every whole-number scale whose screen fits the whole work area, ordered by cell
height, then width. They switch the font when the next step is in another font, and resize the
window to it. On the harnesses' 1280x1024 screen, for a 24x80 model, the ladder has eight steps:
`3270gt8` (5x8), `3270-12` (7x12), `3270` (9x14), `3270gt16` (9x16), `3270gt8` at 2x (10x16),
`3270-20` (10x20), `3270gt24` (14x24) and `3270gt8` at 3x (15x24). Where two steps draw the same
cell size, the lower scale is kept (`3270-12` at 2x is also 14x24, so `3270gt24` stands for it).
At either end, or when even the smallest font does not fit, the item is disabled. **Fit Window**
(`Ctrl-0`) draws the font in use at the largest whole-number scale that fits 80% of the work area;
with no font chosen that is `3270`, the default look. **Font** chooses one of the seven by
x3270's labels (`3270 Font (14 point)`, `8-point Font`, `12-point Font`, `16-point Font`,
`20-point Font`, `24-point Font`, `32-point Font`) and draws it at its Fit. A font switch never
touches the session or the connection, and About names the font in use. **Snap Window**
resizes the window to exactly the scale it is drawing at, removing the border a resize by hand
leaves. **Appearance** is System, Light or Dark for the GUI's own windows; the terminal keeps its
scheme's colors. The flags are `-scale N` (absent means Fit), `-efont NAME` (absent means `3270`;
any other name is a usage error listing the seven) and `-appearance system|light|dark`, and Save
Changed Options saves all three, GUI only. It saves `efont` when the font is not `3270`, or when
the command line or `preferences.json` named one (so choosing `3270` replaces a saved font). Unlike x3270, the font list is under View, beside the sizes it is
part of, and has no Other… for an arbitrary font.

**The File menu connects** (as x3270's Connect menu and File → Disconnect do). **Disconnect** is
enabled while connected *or connecting*: it drops the host session, or cancels an attempt in flight
(`connection attempt canceled`), in every mode, `--terminal-type` included. **Connect…** and
**Recent** are enabled only once disconnected, as x3270 hides its Connect menu while connected
when its `reconnect` resource is off, the default (`x3270/menubar.c:683-685`; with it on, x3270 has
no Connect menu at all). Connect…
opens the Connect dialog over the window; there its left button is **Cancel**, and Cancel, Escape
or closing it cancel an attempt in flight and never quit. **Recent** lists the last 5 hosts that
connected, newest first, as typed (with ` (no TLS)` when TLS was off), and picking one connects at
once with the current model; the dialog's Host field suggests the same hosts. They are kept in
`recent-hosts.json` in the app's userData directory, written on every successful connect (Save
Changed Options is not needed) and merged with what other running windows wrote. Unlike x3270, a
host is recorded only when its connect succeeds, so a typo never enters the list. A host-list name is recorded as typed and resolved again on every use (*Host list*).

The Model menu (`Alt-M` pops it up) has the sixteen models, then oversize
None, Auto and the `-oversize` size given at startup, if any. The choices are disabled while
connected or connecting, and apply at the next connect. **A model choice can reset the oversize to
None** when the oversize cannot go with that model (a non-`-E` model, or a fixed size smaller than
the model), and the status line says so (and stderr), until your next key or click; pick a model
the size fits and then the size again to get it back. **A `--terminal-type` session has no Model menu**: its terminal type is fixed. The browser
has the same choices as an `Alt-M` overlay (see `packages/web/README.md`).

**What it does not have yet:** settings for the recent list's length and file, and running a
host-list entry's login actions (*Host list*).

**Implemented but not yet verified against a live host:** the PF and Clear keys (they travel the
same path as ordinary typing, which *is* verified end to end), the `Ctrl-]` quit, and the
in-window error message for a failed connection. **Attn is a Telnet BREAK**; against VM/370's
pre-logon banner it produced no visible reaction, a real null result, and whether CP responds once
logged into CMS is untested. **PA1/PA2** are settled on both halves: the CLI's `PA(n)` makes the
same `sendAID` call as the GUI's `Alt-1`/`Alt-2`, and MVS's ISPF answered each distinctly
(`ISP088E ... TERMINATED DUE TO ATTENTION INTERRUPT` for PA1, a bare `READY` redisplay for PA2);
PA1 from a real keypress in the app was confirmed by hand on 2026-09-15.

**Two harnesses guard the input plumbing**, which no unit test can execute because `renderer.ts`
throws at module load outside a browser. Both run in CI (`ubuntu-latest`, on `dist/` and on the
bundled app) and by hand, but not in `npm test`, which only pins their invocation:

- `node packages/gui/scripts/keys.mjs` sends 25 chords as real Chromium key events (four of them
  into the keyboard window) and asserts the 23 actions that must arrive, in order, plus two that
  must not (`Ctrl+Z` and `F13`). It covers the renderer's `keydown` listener, the IPC hop and
  `ipcMain`; breaking that listener leaves `npm test` green and reddens only this harness.
- `node packages/gui/scripts/clicks.mjs` opens the keypad window with a real `Ctrl-K`, clicks 9
  of its HTML buttons by label with real Chromium mouse events, and asserts the 10 actions that
  must arrive in order (the toggle plus one per button): the button, its preload, the IPC hop and
  `applyAction`.

**On a headless Linux box** add `--no-sandbox --disable-gpu` and point `DISPLAY` at an X
server; a Mac needs neither. Without `--disable-gpu` a hidden window hangs rather than
failing, which reads as a broken build. Full recipe: `docs/live-testing.md`, *The Electron GUI
against both hosts*.

### The keypad

**`Ctrl-K` opens the keypad window**, and `Alt-K` does the same — `Ctrl-K` is c3270's terminal
binding (`Common/fb-c3270:191`) and `Alt-K` is how its Windows keymap spells the same command, so
both are honored here rather than one being a divergence. **View → Keypad** does it too, which is
what makes the thing discoverable: a chord nothing on screen mentions is not an affordance. x3270
uses a keyboard icon in its own toolbar for the same purpose.

It holds 49 buttons: PF1–PF24, PA1–PA3, and the special keys a PC keyboard has not got, grouped
under headings and styled like a native application rather than like a 3270. Clicking a button
fires exactly the action its label names. In the browser the keypad is an opaque overlay over the
page, because a tab cannot open an OS window.

**It OPENS rather than toggling**, and the window's own close button closes it. A separate window
is non-modal by construction, so it can be left open beside the terminal while you work. Pressing
`Ctrl-K` again brings the window forward rather than stacking a second one.

**It is not remembered between runs.** x3270 can remember: Save Changed Options writes its
`keypadOn` resource once the keypad has been toggled (`x3270/save.c:688-691`), as does a session
manager's WM_SAVE_YOURSELF. This does not: reopening is one keystroke, and a keypad that
reappears unbidden costs window space to someone who did not want it this session. That is a decision rather than a missing feature, and
it is explicitly not on the list of things a preferences store should bring.

**Every button carries a tooltip** naming what the key does, from the `BINDING_INTENT` table of
binding notes. 24 of the 49 keys have no prose entry there and 15 more have an entry
with no note, so the tooltip falls back to the key's short name — which means nothing is ever
blank, and no description had to be invented for a PF key whose meaning is the host's business.

**One keypad button has been clicked at a live host: Sys Req**, from the GUI against VM/370 and
TK5 on 2026-11-17 (`docs/live-testing.md`, *The four keys and reconnect*). Dup, Field Mark and
Newline are live-verified as keypresses and from the CLI, which shares `applyAction` with the
buttons but not their click handler (*Verification*).

The TUI's mouse only places the cursor, so `Ctrl-K` there opens a **keyboard-navigable list** of the same 49 keys
instead — arrows move (`k`/`w` and `j`/`s` too), Enter fires, `Esc` closes — with each key's chord
shown beside it, read from the same binding table the keymap is checked against so the on-screen
help cannot drift. Every line is padded to one width, so the list is an opaque block rather than 50
ragged lines (the 49 keys and Quit) with the host's screen showing through the chord column.

### The keyboard

**`Ctrl-B` opens the full 122-key keyboard window**, and **View → Keyboard** does it too. Where the
keypad is 49 buttons of the keys a PC has not got, this is the whole 3279 typewriter — 118 caps,
every one read off a photograph of real hardware rather than guessed. Like the keypad it OPENS
rather than toggling, pressing the chord again brings the open window forward instead of stacking a
second one, and it is not remembered between runs. The web gateway has the same keyboard on the
same chord, as an opaque overlay rather than a window; opening either surface there closes the
other.

**The on-screen `Shift` is a one-shot.** Click it and the next character cap you click is sent
shifted, which also re-letters every dual-glyph cap to its shifted legend; the arm survives a PF
key, and is spent by that next character, by a second press of `Shift`, or by the surface closing.
It is NOT a latch and it is not Caps Lock — `Caps Lock` is inert, because on a 3270 keyboard the
letter caps send the same character either way. It is separate from your physical Shift key.

**Both windows accept the physical keyboard too.** Typing or pressing a chord while the keypad or
keyboard window has focus reaches the session exactly as it would from the terminal window — you do
not have to click back to the terminal first.

### Copy and paste

**Drag across the screen to select, then copy — from the Edit menu (the app's, or the browser's
in the web gateway), or with the keyboard in either front end.** The accelerators are **platform-split, and that is forced rather
than stylistic: `Ctrl-C` is the Clear AID** and stays Clear everywhere. So it is **`Cmd-C` /
`Cmd-V` on macOS**, where `Cmd` is free, and **`Ctrl-Shift-C` / `Ctrl-Shift-V` on Linux and
Windows** — the convention gnome-terminal and VS Code's terminal adopted for exactly this
collision. "Ctrl-C copies when something is selected" was considered and rejected: it makes a
destructive AID conditional on invisible state, and its failure mode is a missed Clear on a locked
`MORE...` screen.

**In the GUI on macOS, `Ctrl-Shift-V` pastes too**, exactly as Edit → Paste (`Cmd-V`) does there:
the same clipboard, paste modes and status-line warnings, through the menu item's own handler — so
the Linux and Windows chord works on a Mac, as `Ctrl-Shift-C`, `Ctrl-Shift-X` and `Ctrl-Shift-A`
already do. On Linux and Windows `Ctrl-Shift-V` already is Edit → Paste's accelerator, and the
browser is unchanged (below). Machine-checked under Xvfb by `packages/gui/scripts/paste.mjs`, with
the macOS chord stated by a test seam, and checked by hand on a Mac (2026-12-27): it pastes the
clipboard, and under `-nooverlaypaste` over a protected field the warning is on the status line
(`docs/live-testing.md`, *15d piece C2*).

**A press becomes a selection once the pointer moves 4 pixels**, roughly the browser's own drag
threshold, even if it never leaves the cell it started on. So **a single character can be
selected**: press on it, nudge, release. A plain click with ordinary hand jitter selects nothing
(in 3270 mode it moves the cursor instead), so clicking the screen does not arm a copy. Machine-checked in both
front ends: GUI `select.mjs` and `browser-clicks`'s `webSingleCell` and `webClickNoCopy`.

**A double click selects a word and a triple click the whole row**, as in x3270: clicks within
300 ms of the last count up, and a fourth starts again at one. A word is a run of characters of
one class, found by x3270's own table, value for value, so letters, digits and `_` are one class
and most punctuation is a class of its own. **`.` is its own class, so a double click on a
dataset name such as `HERC01.TEST.CNTL` selects one qualifier**, exactly as x3270 does. **`-cc
SPEC`** (GUI, saved as `cc`, and the web gateway) changes the table with x3270's `charClass`
grammar, `[low-]high:value[,...]` with each number 0-255: `-cc 46:48` puts `.` in the letters'
class, so the same double click takes the whole name. A malformed `-cc` stops startup naming the
flag, where x3270 pops up an error. A non-display field reads as blanks here too, so a double
click can neither copy a password nor show where it ends. Machine-checked by GUI `select.mjs` and
`browser-clicks`'s `webDoubleClickWord` and `webTripleClickLine`; live on VM/370 and TK5 from
the GUI, where a double click on `HERC01.TEST.CNTL` copied `TEST` (`docs/live-testing.md`,
2026-12-23).

**On Linux the GUI also writes every finished selection to PRIMARY**, the X selection that a
middle click pastes in other programs, as x3270's does: a drag, a word or a line, with hidden
cells blank. Electron's ordinary clipboard write also sets PRIMARY on Linux (measured), so
Edit → Copy replaces PRIMARY too, with the same text. macOS and Windows have no PRIMARY. A
browser on Linux fills PRIMARY from a DOM text selection, but a page has no API to write it and
the canvas has no DOM selection, so the web page never sets it.

**A middle click, or `Shift-Insert`, pastes the selection in the GUI**, x3270's
`insert-selection`: **PRIMARY on Linux; on macOS and Windows, which have no PRIMARY, the
clipboard** — beyond x3270 there, by choice. The paste is on the middle button's RELEASE, as
x3270 binds it, over the screen (not the status line), and it goes in **at the cursor, not where
you clicked**. With **Alt or Meta held** the middle release pastes without the margin (x3270's
`-nomargin`, below); with Ctrl or Shift held it does nothing. The release leaves the selection
alone; the repaint the paste makes then clears it, as every frame does. **`Shift-Insert` no longer
toggles insert mode** (it did until 2026-12-24); plain `Insert` still does. Machine-checked under
Xvfb by `packages/gui/scripts/paste.mjs`, with PRIMARY and the clipboard holding different texts
and the host's records judged against s3270's.

**Extend, Select All and Unselect**, as x3270's (since 2026-12-27), in the GUI and the browser. A
**right press** moves the nearer edges of the selection to the cell pressed, x3270's
`start-extend` rule, and a **right drag** keeps extending until you let go; with nothing selected
it starts from the cursor's cell, where x3270 extends whatever it last held. **Shift-arrows** grow
the selection one cell in that direction, x3270's `KybdSelect`, from the cursor's cell when nothing
is selected, and do nothing at the screen's edge; they no longer move the cursor. **Select All**
(`Ctrl-Shift-A`, `Cmd-A` on macOS, Edit → Select All) selects the whole screen, not the status
line. **Unselect** (`Escape`, Edit → Unselect) clears the selection; with nothing selected
`Escape` is not claimed, and stays the browser's. On Linux the GUI writes each
result to PRIMARY, as it does a drag's. x3270's own chords are plain `Ctrl-A` and `Alt-U`; here
`Ctrl-A` stays Attn, and Option-U is a dead key on a Mac keyboard. x3270's `move-select` is an
action that only a keymap can reach, and this client binds it to nothing.

**Cut** (`Ctrl-Shift-X`, `Cmd-X` on macOS, Edit → Cut) copies the selection exactly as Copy does,
then blanks its unprotected cells and sets their fields' modified flags, so the host sees those
fields as changed, even where they were blank already. Protected cells are copied and left alone,
the cursor does not move, and the selection is cleared. **It differs from x3270's Cut, which never
checks the keyboard:** while the keyboard is locked or inhibited, a transfer is running, or
keystrokes are queued behind a lock, ours copies but blanks nothing, sounds the alarm and says
`copied, not cut: keyboard locked`, because blanking then would jump ahead of keys you had already
typed. When not connected it says `copied, not cut: not connected`. Either way the text is on the
clipboard. These warnings are drawn on the status line as paste's are (below).

**Select URL is off by default, where x3270's is on**: with it on, the host decides what a double
click opens, and that should be your choice. Turn it on with `-selecturl` (the GUI and the web
gateway) or Options → Select URLs (the GUI, saved by Save Changed Options). Then a double click on
an `http://` or `https://` URL selects the whole URL, by x3270's URL character classes, and opens
it in your web browser; a double click anywhere else selects a word as before. A URL in a
non-display field is never found. The GUI opens it with the operating system's opener and no
shell, where x3270 hands it, unquoted, to a shell running `xdg-open`, `open` or `start`; if the open
fails the status line says `could not open URL`. The log records the URL's length, never its text.
In the GUI these are machine-checked under Xvfb by `select.mjs`, in CI; for the browser see below.
**Live (2026-12-27):** from the GUI, Cut on VM/370's command line and in TK5's ISPF 3.4 (the host
saw the blanked field), a Cut refused behind a locked keyboard on VM/370, and Select URL on and off
on VM/370; and by hand on macOS, the chords, the Edit items, `Escape`, the right-button extend and
Select URL (`docs/live-testing.md`, *15d piece C2*). Only a lowercase `http://` or `https://`
counts, as in x3270, so a URL a host has echoed in uppercase does not open.

**Selection is RECTANGULAR**, not linear. A 3270 panel is columnar — datasets, LRECLs and option
lists sit in columns — so the common want is one column of a list without the labels either side,
and linear selection on a fixed grid has a question with no good answer: whether to include the
trailing spaces at the end of every row. x3270 selects rectangularly on a 3270 screen for the same
reason. **Trailing whitespace is trimmed per LINE**, which is what makes a copied column paste
usefully; interior spaces are kept, because they carry the panel's alignment.

**A non-display field contributes a SPACE, never its character.** Password fields cannot be copied
out, by construction rather than by convention — the check is mutation-verified in the test suite.

**A Graphic Escape character copies as its APL or box-drawing character** (`⍺`, `┌`, `─`), through
x3270's own APL table, as x3270's copy does, in both front ends. A GE byte with no Unicode
equivalent copies as a space. x3270 copies a private-use character there instead, which only its
own paste reads back. Paste types through the code page only, so it never writes a GE character.

**Paste types the text in; it never presses Enter**, in either mode (`Common/kybd.c:3957`, where
`\n` becomes `Enter_action` only when **not** pasting): quietly submitting a half-filled panel to
a live host is not a trade this makes. **Overlay paste is on by default, as x3270's**, so a block
copied from a screen pastes back in place: a character that lands on a field attribute or a
protected cell is skipped over rather than refused, typing does not auto-skip, and a newline goes
to the next row, at the column the paste started in (column 0 without the margin); on the last
row it stops the paste, and a final newline is ignored. **With `-nooverlaypaste`** (or Options → Overlay Paste unchecked) the
old rules apply: a newline means *next field*, a protected cell refuses the character and stops the
paste. **`-marginedpaste`** (Options → Margined Paste) keeps each pasted line at the starting
column without overlay; overlay already implies it, and either applies only in 3270 mode. Our one
deliberate difference: where x3270's margin search can loop forever (overlay off, margined on, a
final backspace with no unprotected cell ahead), ours stops the paste with `no room at the
margin`. The modes are the GUI's, the web gateway's (`-nooverlaypaste`, `-marginedpaste`, for
every session) and the CLI's (for `PasteString()`). **The TUI has no paste of its own**: a terminal
paste arrives as keystrokes, as in c3270.

In every mode a form feed types a space, where outside a paste it would be Clear and would wipe the
screen; a carriage return is dropped, so CRLF text does not gain a stray character per line; and
any other control character is dropped, as x3270 drops it. If the paste stops early, or a field
refuses a character, the status line says so and how much got in, counted over the whole text
(`paste stopped: reached the last row after 23 of 25 characters`), in amber over the operator
information area, in the GUI and the browser. The warning stays up through the host's repaints
until your next key (a modifier alone does not count) or click on the screen, and it leaves the
screen and any selection as they were. A long one is cut short at its end. The rules are checked against
x3270's own code by `scripts/paste-s3270.mjs` (run by hand): every case it runs matches s3270 with
overlay on and b3270 with it off (s3270 cannot turn either toggle; margined without overlay has no
reference here and rests on the unit tests), apart from two keyboard differences that are not paste rules — core's
auto-skip with overlay off, and x3270's blank fill, which this client does not have.

**The selection is cleared by any keystroke that does something, by every repaint from the
host, and by an error message painted over the screen** — a highlight over changed text would offer
you a copy of something that is no longer there. **The copy chord is one exception**: clearing
on it would destroy the rectangle it is about to send. You can copy the same selection twice. **The
selection keys are the others**: Shift-arrows and Select All change the selection, Unselect clears
it, and Cut clears it after copying. A status-line warning leaves it as it was.

**A consequence worth knowing, because it looks like a bug and is not:** the clear on a host
repaint does not check whether the repaint touched your selection. A 3270 host sends frames you did
not ask for — an unsolicited write from a running job, a status-line update, a timed panel refresh
— so a frame arriving between your drag and your copy discards the selection, and the copy then
does nothing and says nothing. On a busy panel you may have to select and copy again.

#### In the browser

**The web gateway has both copy and paste.** The screen buffer lives on the gateway's machine, so
the selected text travels back over the WebSocket when the drag ends, and the page writes your own
clipboard when you copy.

**Every copy gesture works: `Cmd-C` on a Mac, the browser's Edit > Copy, and the chord
`Ctrl-Shift-C` (`Cmd-Shift-C` on a Mac).** `Ctrl-C` is still Clear there too, so on Linux and
Windows the keyboard route is the shifted chord.

- **The text is fetched when the drag ends**, so by the time you copy it is already in the page,
  and the copy writes it synchronously. That is what makes the browser's menu work in Chromium,
  where it is machine-checked (Firefox's Edit > Copy is not yet witnessed), and it is also why
  **copy works over plain `http` at a LAN address**, which has no secure context and no clipboard
  API.
- **A copy pressed faster than that fetch** falls back to asking the gateway for the text, which
  needs a secure context. On a plain-`http` LAN page it then shows
  `copy failed: use https (--tls-cert) or localhost ...` on the status line, in amber over the
  operator information area, instead of copying (an early Edit > Copy in Firefox can be refused
  with `NotAllowedError` the same way). **The screen and your selection stay drawn under it**, so
  press copy again, with no re-drag, and it works once the fetch has answered (the gateway logs
  `selection: sent N chars to the browser`); that keystroke takes the notice down, as any key or
  click on the screen does (a successful Edit > Copy does too). The selection holds until the
  screen changes: a host frame, any other keystroke that acts or a paste clears it as always, and
  a click on the screen starts a new drag. Machine-checked in Chromium by `browser-clicks`'s
  `webCopyRetry`, on the canvas pixels. Serving over `https`
  (`--tls-cert`) or reaching the gateway on loopback, which is a secure context even over `http`,
  removes even that.
- **The right button extends the selection** (since 2026-12-27), so the page suppresses the
  browser's context menu over the screen; the page around the screen keeps its menu. Firefox shows
  its menu anyway on a Shift-right-click, which no page can suppress there, though the extend still
  works (checked by hand on macOS, 2026-12-27).

The Chromium half of this is machine-checked at a real plain-`http` LAN address, on the OS
clipboard. **`Cmd-C` in Safari and Firefox on a Mac is live-witnessed** (2026-11-03), at a
plain LAN address and over a localhost tunnel; the browser's Edit > Copy in those two awaits
a live pass.

Paste needs no chord: **`Ctrl-V` / `Cmd-V` work in the browser through the page's own `paste`
event**, because the emulator never claims those chords and the browser delivers the text itself.

**`Ctrl-Shift-V` pastes too — in Chromium, but not in Firefox on Linux** (both confirmed in the
real browsers), and the difference is the browser's rather than ours. We claim neither chord and accept any `paste` event the browser raises,
so the shifted form works exactly where the browser raises one: Chromium does for both, while
Firefox reserves `Ctrl-Shift-V` for paste-as-plain-text in editable contexts and a 3270 screen
offers it nothing editable. This is not fixable by binding the chord — the only way to paste from an
arbitrary keystroke is `navigator.clipboard.readText()`, and every browser makes that a prompt:
Chromium asks for a permission, while Firefox (since 125) and Safari show a "Paste" button the
operator must click on every read. Binding it would be worse than leaving it: a prompt on every
paste in Firefox and Safari, and claiming the chord means calling `preventDefault` on it, which would cancel the
native paste that already works in Chromium. So the page does not bind it, on any platform.

**`Shift-Insert` and the middle click are left to the browser for the same reason**: the page
claims neither, so each pastes wherever the browser raises a `paste` event, under the gateway's
modes; a page cannot read PRIMARY itself. With Electron 44 as the browser under Xvfb
(`browser-clicks`'s `webShiftInsert` and `webMiddleClick`), each raised one `paste` event that the
gateway pasted, and **the middle click carried the clipboard, not PRIMARY**. On macOS, by hand
(2026-12-24): Chrome raises a `paste` event for `Shift-Insert`, which the gateway pastes, and none
for a middle click; neither pastes in Firefox, and Safari raises no `paste` event for either. Real browsers on Linux and Windows
have not been measured.

**Extend, Select All, Unselect and Cut work in the browser too**, with the same chords and the right
button (a plain `Cmd-A` or `Cmd-X` on a Mac, where the page has no app menu); there are no menu
items, and the browser's own Edit > Cut is not handled. **Cut blanks only once the copy is
certain**: when the selection's text had already arrived from the gateway and the copy wrote it
inside the keystroke. Otherwise the copy is still attempted, nothing is blanked, the selection
stays, and the status line says `copied, not cut: press Cut again`; press it again once the text
has arrived. A selection that copies as nothing (blanks, or a hidden field) has nothing to lose and
is cut at once. The gateway blanks only if the screen still shows what was copied: if the host
wrote over the selection in the meantime it blanks nothing and says
`copied, not cut: screen changed`. **Select URL** (`-selecturl` on the gateway, for every session) opens the URL with
`window.open` after the gateway answers the double click, so it relies on the click still counting
as a user gesture by then. If the browser blocks the popup, the status line says
`popup blocked: <url>` and the URL stays selected for you to copy. Under Xvfb all of this is
measured with Electron 44 as the browser (`browser-clicks`), and Electron has no popup blocker: a
`window.open` with no gesture at all opened a window there too. **On macOS, by hand (2026-12-27)**,
the chords, `Escape` and the right button behave in Chrome and Firefox as in the GUI, and a
double-clicked URL opens; **Safari blocks it** (`popup blocked: <url>`), because by the time the
gateway's answer arrives it no longer counts the open as part of the click. Allowing pop-ups for
the gateway's address is the workaround. Real browsers on Linux and Windows have not been measured.

### File transfer (IND$FILE)

Press `Ctrl-T`, or click `Xfer` on the keypad, to open the transfer window. Choose a local
file with `Browse…`, name the host file, and press Start. `Direction=send` offers an Open panel;
`receive` offers a Save panel, suggested with the host file's default local name (the same name
the browser gateway downloads a receive under; see *Using the web gateway*). (The browser's
version is an overlay over the page, whose files are on the browser's machine.)

**The form opens on `send`, and the direction names both of its endpoints** —
`send: local to host` and `receive: host to local`, rather than the bare words.

> ### `Direction` DEFAULTS TO `send`, WHICH IS NOT WHAT x3270 DOES
>
> x3270 defaults to **receive**. We default to **send**, in the form *and* in a scripted
> `Transfer(...)` that omits `Direction=`. The reason: people are far more likely to use
> `IND$FILE` to get something *into* a historic S/370 system than to get it out — until VM has a
> TCP/IP stack, this client's main job is putting software onto these machines, and few people
> develop software locally on a VM or MVS guest.
>
> **If you are porting a script from x3270, or from a tn3270 build before 2026-10-22, a
> `Transfer(...)` with no `Direction=` now means the opposite of what it did** — and under
> `Exist=replace` that overwrites a host dataset rather than a local file. **Name `Direction=`
> explicitly in every script.** Nothing in `packages/cli/scripts/` relied on the default, so no
> shipped script changed meaning, but yours might.
>
> This is the second deliberate divergence from x3270 in the same keyword block. The other is
> `Mode`, which defaults to `binary` where x3270 sets `ascii_flag` true: a wrong ascii default
> silently corrupts a load module, while a wrong explicit choice is visible in the command.

**`Mode=ascii` converts line ends as x3270 does.** A receive drops every CR and `^Z`, wherever they
appear; a send puts a CR before each LF that does not already follow one. `Cr=keep` turns both off
(and binary mode never converts). **The `Cr` names are not directional**: `remove` also adds CRs on
a send, and `add` also strips them on a receive, because x3270 has one flag, not two.

**`Mode=ascii` also remaps characters through the session's code page, as x3270 does (15c part 4,
2026-12-17).** In ascii mode the host's `IND$FILE` converts EBCDIC with its own fixed table, which
knows nothing about your code page, so under `-codepage german` an `Ä` would come back as `[`. The
remap undoes that table and applies the session's page instead, so the local file holds the
characters the host shows, and **the local file is always UTF-8**. It is **on by default in ascii
mode**, as in x3270. `Remap=no` turns it off and gives you the host's raw ascii bytes. An explicit
`Remap` in binary mode is refused, even `Remap=no`, as x3270 refuses it ("'Remap' is only for
ASCII transfers"), because binary mode translates nothing. On a send, a character the page cannot
encode is sent as `?`, so `€` under `cp273` arrives as `?`. The GUI, browser and TUI forms show a
**Remap characters** checkbox (the TUI shows `yes`/`no`) in ascii mode, checked by default, and hide
it in binary mode. Switching `Mode` resets it to checked, as x3270's dialog does. The remap
runs outside the line-end conversion, in x3270's order. Each of these departures from x3270 is
deliberate, and each is pinned by a test (`frontend/src/remap.ts`):

- **NUL is sent as NUL.** x3270's DFT path sends it as `?`, and its CUT path sends a NUL. We follow CUT.
- **Invalid UTF-8 becomes one `?` per bad sequence, and the next byte survives** (standard
  WHATWG decoding). x3270 also drops the byte that revealed the error, and a truncated sequence at
  the end of the file.
- **SO and SI pass through.** x3270 runs a DBCS shift state on every page and turns shifted byte
  pairs into spaces. DBCS is out of scope here.
- **The local file is UTF-8**, where x3270 uses the process locale's encoding.

Two smaller rules come from x3270 itself. A received DEL (0x7F) is written as a space, and a sent
U+007F goes out as `?`. There is **no Unicode normalization** either: a decomposed `é` (`e` plus a
combining accent) is sent as `e?`, as in x3270.

**It is a second `BrowserWindow` with real HTML controls, not a canvas view** — so inside it the
mouse and the keyboard behave as they do in any window, which is the whole reason it is not drawn on
the 3270 canvas. The canvas window's preload stays at five functions, so `renderer.ts` goes on being
shared with the browser gateway unchanged.

The host decides which protocol is used — CUT or DFT — and the window drives both, **reporting a
running byte count on each**: CUT per frame, DFT per accepted data frame, through `Session`'s
`transferProgress` event. Each accepted frame also re-arms the 30-second stall deadline.

**While a transfer is running, the transfer window refuses its own close** — the red button and
`Cmd-W` are both prevented, the window is brought forward, and `Cancel` is left as the only enabled
control. Cancel tells the host to leave transfer mode rather than abandoning it mid-frame. **Two
other ways out do not refuse, they cancel**, and they must not be read as the same guard: quitting
the app (`Ctrl-]`, `Ctrl-Q` or `Cmd-Q`) cancels a running transfer first and then quits, rather than becoming
unquittable; and closing the TERMINAL window destroys the transfer window with it, which also
cancels — Electron fires the child's `closed` **without** its `close`, so the refusal never runs on
that path and a separate hook does the canceling. **If the session drops underneath**, the transfer
is canceled too, so the window does not sit refusing every close on a dead session.

**`Exist` offers what each direction does (2026-11-13).** On a send it is `replace` (the default)
or `append`: only `append` reaches the host, as `IND$FILE`'s `APPEND`, and anything else replaces
the host file, so the form no longer offers a `keep` that kept nothing. On a receive it is `keep`,
`replace` or `append`, and `keep` really does refuse to overwrite an existing local file, before
the host is told anything. **Changing the direction resets `Exist` to that direction's default**,
`replace` for a send and `keep` for a receive, so a fresh form switched to receive still refuses
to overwrite a local file; nothing is carried across, not even `append`. A scripted
`Transfer(...)` still accepts `Exist=keep` on a send, as x3270 does, and it still means `replace`
there. The TUI's form follows the same rules.

`Exist` is yours to set and the Save panel deliberately does not set it: `append` has no equivalent
in a file chooser, so the choice stays explicit. Canceling either panel leaves whatever you had
typed in the Local file field alone.

**Live-verified on both hosts and both engines (2026-10-02):** VM/CMS over CUT and TSO over DFT,
249 bytes byte-identical both ways (`packages/gui/scripts/live-transfer.py vm|tso`). On VM a 200 KB
transfer showed a climbing byte count, refused to close mid-flight, and canceled at 73987 bytes.
The native dialog was checked by hand on macOS, in ASCII mode. Host-free, the window's Electron
wiring is covered by `packages/gui/scripts/transfer.mjs` — 11 checks under Xvfb, in replay mode
with the native dialog stubbed. **Still open:** the close guard on TSO. Closing the terminal
window and `Cmd-Q` end the process, so they are covered only by the fake-transfer Xvfb runs. See
`docs/live-testing.md`, *The GUI transfer window* and *The transfer window's four teardown paths*.

## Using the TUI

```sh
node packages/tui/dist/main.js [-model M] [--terminal-type T] [--colors N] [-scheme S] \
    [-tn3270e on|off] [-bind-image on|off] [-bind-limit on|off] [-ddm on|off] [-devname NAME] \
    [-codepage|-charset NAME] [-sbcscgcsgid N] [-mono] [-highlightbold] [-visualbell] [-nomouse] [-hostsfile PATH] [-save] [-oversize <cols>x<rows>|auto|none] [-insecure] [-noverifycert] \
    [-verifycert] [-cafile FILE] [prefix:][LU,LU@]host[:port]
```

**Preferences: `-save`** writes this run's settings (the file's plus the flags') to
`$XDG_CONFIG_HOME/tn3270/tui.json` (`~/.config/tn3270/tui.json`; `%APPDATA%\tn3270\tui.json` on
Windows), and later runs start from them. It has the GUI's `preferences.json` keys and rules (see
*Using the GUI*), less the GUI-only `cursorcolor`, `scale`, `appearance`, `efont`, `noother`, `cc`,
`nooverlaypaste`, `marginedpaste` and `selecturl`, plus `colors` and `nomouse`.

`-model 3279-2-E` is usually what you want: TSO rejects a plain `IBM-3279-2` (an IKT message on
TK5, checked 2026-11-30). Port
defaults to 23. Models 2–5 are accepted, with or without `-E`; see *Screen models*.
`--colors` takes `0|8|16|256|16m|auto`, where `auto` asks terminfo and
`0` is monochrome because you said so — the distinction matters, since it is how the
monochrome path gets tested on a color terminal.

**The host's alarm rings as BEL (`\a`); `-visualbell` flashes the terminal instead (DECSCNM
reverse video, ~100 ms), as xterm's own visual bell does.**

**A click moves the cursor**, as in c3270: the TUI turns on xterm mouse reporting (modes 1000 and 1006,
SGR reports, and it also reads the older X10 reports of a terminal without 1006), and a release of
the left button on a screen cell moves the cursor there. Unlike c3270, and like x3270, it does so only in 3270 mode. A click on
the status line, the borders or the hint, the wheel and the other buttons do nothing, and nothing a
mouse sends is ever typed into a field. There is no double or triple click here: selection stays
the terminal's. **With mouse reporting on, your terminal's own drag-to-select needs Shift held in
most terminal emulators (Option in iTerm2).** **`-nomouse`** (saved as `nomouse`) leaves the mouse
to the terminal altogether. c3270 has no such flag; its switch is the `mouse` resource, which only
`-xrm` or a profile can set, so the flag is ours. There is no flag to turn the mouse back on:
remove `nomouse` from `tui.json`.

**`tn3270` with no host, run AT A TERMINAL, prompts for one instead of the usage error**, the
TUI's counterpart of the GUI's Connect dialog:

```
$ tn3270
Host: hercules:3270
Model [3279-2-E]:
TLS [Y/n]:
Connecting to hercules:3270...
Answer n to TLS: hercules:3270 accepted the connection but never completed a TLS handshake, ...
Host [hercules:3270]:
Model [3279-2-E]:
TLS [Y/n]: n
Connecting to hercules:3270...
```

and then the full-screen terminal starts exactly as `tn3270 host` would. **Defaults are the last
answers** — round 1's come from the command line's `-model` and TLS flags (or the product
defaults), and every later round's are what was typed the round before, so a retry is Enter until
the field that needs changing. Host has no default on round 1, and an empty answer re-asks. An
unknown model is answered with the list of known names and re-asked; Model is not asked at all
when `--terminal-type` is given. TLS takes `y`/`yes`/`n`/`no` in any case, or Enter for the
default. **A host starting with `-` is refused** before Model or TLS are even asked. A failed
connect prints the failure and starts a new round, with the last round's answers as this round's
defaults; a plaintext host reached with TLS reads `Answer n to TLS: ...` (see *Connecting over
TLS*). **`Ctrl-D` (EOF) or `Ctrl-C` at any prompt quits**, exit status 1 — nothing was
connected — and `Ctrl-C` while a connect is already in flight (the attempt cannot be aborted)
prints `canceled; waiting for the connection attempt to end` and waits for it rather than
appearing to ignore the keystroke. Other flags still apply: `tn3270 -scheme green --colors 16`
prompts too, and both are used once the session starts. **This only happens at a real terminal** —
stdin and stdout must both be TTYs. A script or a pipe on either end gets the usage error, exit 2,
with no host; a script never meets a prompt. An unknown `-model` given on the command line is
still a usage error regardless of a terminal being present.

**`Ctrl-]` or `Ctrl-Q` quits**, and so does the last line of the `Ctrl-K` list, which needs no
chord at all. `Ctrl-Q` is there because `Ctrl-]` needs AltGr on German and French keyboards, and
whether the terminal then sends it is the terminal's business. **`Ctrl-C` does not quit** — it is
the Clear AID, which a 3270 user needs constantly, so a hint line says so. Given a spare row (27 or more for a 24-row screen)
it is drawn dim above the screen and **stays there**; in a shorter window it is printed
once before raw mode starts instead. Never both. Vertical slack is spent in priority
order — OIA, bottom border, hint, top border — so at exactly 27 rows the hint takes the
row the top border would have had, on the same reasoning that gives the OIA precedence
over the bottom border: functional beats decorative. `Ctrl-R` is Reset, `Ctrl-U`
erases input, `Ctrl-A` is Attn, `Insert` toggles insert mode, `F1`–`F12` are PF1–12 and
`Shift+F1`–`F12` are PF13–24, and **`Esc` `1`/`2`/`3` are PA1/PA2/PA3.** A lone `Esc` is not
held immediately — it arms the same 50ms timer as an unfinished function-key sequence, so a
split arrow or function key that completes within the timeout still resolves normally.
Only once the timer expires is the `Esc` promoted to a Meta prefix, and even then it
combines with just the next byte, and only to complete a PA; anything else and the `Esc` is
dropped. Arrow keys are bound in **both** encodings, CSI and SS3, because terminfo reports
only the application-mode one and any layer can flip the mode.

**Disconnected, `Enter` and `Ctrl-C` reconnect** to the same host, port and per-host options
rather than sending their AID — see *Using the GUI* for the whole rule; the behavior is shared
code and identical in all three interactive front ends.

**`Ctrl-D` is Dup and `Ctrl-F` is Field Mark**, both c3270's own bindings
(`Common/fb-c3270:186-187`). Dup writes EBCDIC `0x1C` and then TABs — the manual's own wording,
p. 7-12 — and Field Mark writes `0x1E` and advances like a typed character; a numeric field takes
Dup and refuses Field Mark (manual p. 4-13).

**`Ctrl-K` opens the special-keys list.** The TUI's mouse only places the cursor, so this is its
answer to the canvas front ends' keypad: the same 49 keys as a scrolling list over the top-left of the
screen, arrows to move, `Enter` to fire the marked key, `Esc` or `Ctrl-K` again to close. `Ctrl-K`
is c3270's own binding for its keypad (`Common/fb-c3270:191`), not a divergence. While the list is
open **it owns the keyboard** — nothing falls through to the field behind it — and the window
follows the selection rather than showing only the first screenful, or everything past `Attention`
(**Sys Req**, **Cursor Select** and **Newline** included) would be unreachable. Those three have no
chord anywhere, so the list is their only keyboard route. Each line shows the chord that sends that key in the TUI
(`F2` for PF2, `Shift-F2` for PF14, `Ctrl-A` for Attention), read from the same keymap table the
TUI decodes its input with, so the list cannot name a chord the keys do not honor. Sys Req,
Cursor Select, Newline and Insert mode show a blank: the keypad's `Ins` sets insert mode, which no
terminal sequence does (the Insert key toggles it, on its own chord).

**The list is opaque.** Every line is padded to one width — 27 columns: the selection mark, the
name column, a two-space gap and the widest chord — so the 3270 screen behind it never shows
through a blank chord column. The selected line is a full-width reverse-video bar for the same
reason.

**`k`/`w` also move up and `j`/`s` down**, in either case, while the list is open. Bare letters are
bindable nowhere else in this emulator — everywhere else a letter is data you type into a field —
and they are safe here only because the list already owns and swallows the whole keyboard, so they
replace a no-op. `h`, `l`, `a` and `d` are deliberately left swallowed: the list is one column, so
there is nothing for left and right to do. Case-folding diverges from vi, where `K` is not `k`,
because caps lock must not make the list unnavigable.

**`Ctrl-T` opens the file-transfer form**, which is the TUI's answer to the same problem the list
solves for keys: `IND$FILE` needs arguments, so it needs somewhere to type them. Ten fields —
direction, host dialect, the two file names, mode, exist, and the four record attributes — with
`Tab` and `Shift-Tab` to move, left and right to change a cycle field, `Enter` to start and `Esc`
to close. **It owns the keyboard exactly as the keypad list does, and that is what makes the text
fields possible at all**: a printable byte is data typed at the host everywhere else, so a filename
could not be entered without the interception. The two overlays are **mutually exclusive** — either
key closes the other — because two things owning the keyboard is a state the operator cannot read.
**Inapplicable fields are not drawn**: `Recfm` only on a send, `Lrecl` only once `Recfm` is set,
`Blksize` not on VM, `Cr` only in ascii mode. `Exist` cycles through `replace` (the default) and
`append` on a send, and `keep`/`replace`/`append` on a receive, as in the GUI — and a value that becomes inapplicable is **cleared**
rather than kept invisibly, since a hidden value that breaks a later submit names a keyword the
operator never typed. **The form never validates.** It collects strings and hands them to the same
`parseTransferKeywords` the CLI uses, so a refusal shows the validator's own message with the form
still open and nothing retyped; a form and a script cannot drift on what is legal.
**`Esc` mid-transfer ABORTS**: under CUT, `CutTransfer.cancel` writes the response area and presses
PF2; under DFT, `DftTransfer.cancel` aborts on the next inbound frame. Either way the host leaves
transfer mode rather than waiting for a frame that will never come.

**Colors come from one shared table in `packages/frontend`, and `-scheme` picks which.**
`default` is the readable one — zti's own values for F0–F7 (eight codes), x3270's for the
rest — and it is what every front end draws unless told otherwise. `3279` is
core's own saturated table: **our own choice of primaries, not a phosphor measurement** —
the manual names each color without fixing its chromaticity, and a real 3279 matched
neither this table nor x3270's — kept because someone comparing against the architected
meaning may want the unambiguous version. `x3270` is that emulator's own `rgbmap`, for
comparing against it. `green` is a monochrome 3278, **the only one of the four with any
claim to authenticity**, because a 3278 had no color at all — color was a 3279 feature —
and `greenscreen` is accepted as an alias for it, x3270's own spelling. Quantisation to 16
colors is an explicit per-scheme table rather than nearest-RGB: with any pleasant palette,
blue and turquoise both land nearest ANSI cyan and would collide.

## Host list

**The GUI and the TUI read a host list at launch**, in x3270's `ibm_hosts` format, so a host can be
named once and then typed or picked by name. Each line is

```
name  type  [prefix:]...[lu@]host[:port]  [actions]
```

The items are separated by blanks or TABs.
- **`type`.** `primary` lists the name in the GUI's File menu. Anything else, usually `alias`, is accepted when typed but not listed.
- **Comments.** A line whose first non-blank character is `#` is a comment. A `#` later on a line is data.
- **Hierarchical names.** `vm>cms` puts `cms` in a `vm` submenu.
- **`host/port`** is accepted for `host:port`, as in x3270.

For example:

```
# name           type     host
vm               primary  127.0.0.1:3270
tk5              primary  127.0.0.1:3271
tso              alias    127.0.0.1:3271
hercules>vm2     primary  127.0.0.1/3270
pubvm            primary  L:pubvm.org:623
```

**Where it is.**
- **The GUI** reads `ibm_hosts` beside `preferences.json` (*Using the GUI*). For the native
  installers that is:
  - `~/.config/TN3270/ibm_hosts` on Linux;
  - `~/Library/Application Support/TN3270/ibm_hosts` on macOS;
  - `%APPDATA%\TN3270\ibm_hosts` on Windows.

  An npm or checkout launch uses Electron's own directory, e.g. `~/.config/Electron/ibm_hosts`.
- **The TUI** reads it beside `tui.json`: `$XDG_CONFIG_HOME/tn3270/ibm_hosts`
  (`~/.config/tn3270/ibm_hosts`; `%APPDATA%\tn3270\ibm_hosts` on Windows).
- **`-hostsfile PATH`** reads another file instead, in both front ends.
  - A leading `~`, `$NAME` and `${NAME}` are expanded.
  - Save Changed Options (GUI) or `-save` (TUI) stores it as `hostsfile`.
  - A relative path is saved as an absolute one, so that a launch from Finder or the Start menu finds the same file.
- **Read once.** The file is read once, at launch: an edit takes effect at the next launch.
- **Read errors.**
  - A missing default file is silent.
  - A `-hostsfile` that cannot be read, or a default file that exists but cannot be read, gives `cannot read hosts file PATH: <reason>`. The session goes on with no list.
  - In a Mac App Store build, the message adds `(outside the app's sandbox)` when the sandbox denies the read (`EPERM` or `EACCES`).
- **Not here:** the CLI and the web gateway do not read the file (s3270 doesn't either).

**Typing a name.** A bare name is one with no `:`, `@`, `=`, `[` or `\`, once the white space around it (blanks, TABs, and the other ASCII white space: LF, VT, FF, CR) is trimmed. Other Unicode spaces, such as a no-break space, are part of the name.
- **Lookup.** It is looked up among the primaries and the aliases, ignoring the case of ASCII letters (as x3270's `strcasecmp` does), and the first match in file order wins.
- **Where.** That happens wherever a host is given: the GUI's command line, Connect dialog, File menu and Recent, and the TUI's command line and `Host:` prompt.
- **Anything else** connects as typed, as before. That covers `L:vm`, `vm:23`, `lu@vm`, and a name with no entry.
- **No chaining.** The entry's host is used as written and never looked up again: `tso primary mvs` reaches the host `mvs`, even if `mvs` is also an entry.

**TLS is the entry's.** An `L:` prefix means TLS and no `L:` means plaintext, on every path, as
in x3270:
- **A plaintext entry needs no `-insecure`**, since the file is your own configuration.
  `-cafile`, `-verifycert` and `-noverifycert`, typed or saved, are dropped for that connect,
  because they only configure TLS.
- **An `L:` entry keeps them**, so a saved `cafile` still verifies it.
- **Prompts.**
  - While the Connect dialog's host field names an entry, a hint line shows under it (`tso → L:tso.example.com:992 (TLS, from ibm_hosts)`). The TLS box then shows the entry's TLS and is disabled.
  - The TUI's prompt skips its `TLS [Y/n]:` question for a name.
  - A recent's stored TLS applies only when its name matches no entry.
  - **An entry's TLS never becomes your default.** After connecting to a plaintext entry,
    File → Connect…'s TLS box is still as the command line or your last host that was not an
    entry left it, so a host typed next still gets TLS.
- **The command line's `-insecure` reaches only the command line's host.** A host argument
  naming an `L:` entry under `-insecure` is refused, as `-insecure L:host` is. The dialog, the
  menu, Recent and the TUI's prompt follow the entry alone.
- **A TLS failure on an `L:` entry** whose host does not answer TLS leads with `Remove L: from
  NAME in ibm_hosts:`, since unticking the box would change nothing.

**The File menu** lists the primaries first, in file order, then a separator, Connect…, Recent and Disconnect.
- **Submenus.** A `>` name becomes a submenu, and names with the same parent share it. `vm>a`, `tk5`, `vm>b` gives one `vm` submenu holding `a` and `b`, before `tk5`.
- **Labels.** Each item is labeled with its last component.
- **Picking an entry** connects at once, as Recent does, and is enabled whenever Recent is.
- **A pick connects by the name, as if typed**, which is x3270's rule. So two entries with the
  same name (`vm>tso` and `mvs>tso`) both reach the first, and the launch's problem summary
  reports the repeat.
- **Recent** records the name you typed or picked (`tso`), not its target, with the TLS that
  connect used. Its label (` (no TLS)` or not) comes from the entry while the name still matches
  one.
- **The dialog's suggestions** are the primaries' names, then the recents.

**`-noother on`** (GUI, saved as `noother`), once there is at least one primary or recent, hides File → Connect… and turns the dialog's host field into a drop-down of those suggestions. With nothing listed it does nothing, as in x3270, so a first launch shows Connect… until its first connect adds a recent.
- A host on the command line still connects.
- x3270's `noOther` also hides its Other font and keymap items, which have no counterpart here.

**Problems are reported, not fatal.**
- **Skipped and kept lines.** A line with fewer than three items, or with an empty `>`
  component, is skipped. A repeated name is kept but loses to the first.
- **Names that cannot be looked up.** An entry named like a host spec (`lu@mvs`, `L:tso`), or
  whose name ends in a VT, FF or CR (which a typed name loses to the trim), is kept but reported (`name lu@mvs is not a bare name, so it cannot be looked up`), and is not
  listed in the File menu or the Connect dialog.
- **One summary per launch.** Each launch reports these problems in one line starting
  `ibm_hosts:`, which names the first of them.
- **In the GUI** that line and any read error appear on the Connect dialog's error line at a
  launch with no host. Otherwise they appear as a notice over the screen, which the next screen
  update erases, while stderr keeps the lasting copy.
- **The TUI** prints them to stderr before the screen starts.

**Login actions are not run yet.** The rest of a line after the host (`vm primary vtam Tab()
String(3) Enter()`) is kept. The first connect to such an entry in a launch says `ibm_hosts:
login actions for NAME not run (not supported yet)`, and the connect goes ahead.

**Differences from x3270, all deliberate:**
- a CRLF file's carriage returns are stripped;
- a byte-order mark (U+FEFF) at the start of the file is dropped, so the first entry can be
  typed (x3270 keeps it as part of that name);
- a typed name is trimmed of TABs and the other ASCII white space (C `isspace`) too, not only
  blanks;
- an entry whose name is not a bare name (`lu@mvs primary ...`) is reported and not listed, since
  picking it would connect to the name itself (x3270 lists it, and a pick dials the name as a
  host);
- bad lines and repeated names are reported in one summary, where x3270 reports only short
  lines, one message each;
- lines have no length limit (x3270 splits them at 1024 bytes);
- a default file that exists but cannot be read is reported (x3270 says nothing);
- a relative `-hostsfile` is saved as an absolute path;
- the file's directory is fixed to the app's own (x3270's `confDir`, which has no option there
  either);
- Recent stays a submenu when there are no primaries (x3270 lists recents flat then);
- `~user` and `\$` escapes are not expanded in `-hostsfile`, and x3270's special `$TIMESTAMP` and
  `$UNIQUE` values are not supported (they are ordinary environment variables here).

## Screen models

`-model 3279-N` and `-model 3278-N`, each optionally with `-E`, or a bare `N`, accept N of 2, 3, 4
or 5; an `IBM-` prefix and any letter case are accepted too.

| Model | Alternate size |
|---|---|
| 2 | 24×80 |
| 3 | 32×80 |
| 4 | 43×80 |
| 5 | 27×132 |

**Pick the model your host's device is defined as.** The host does not adapt to us:
VM/370 takes a display's geometry from its own DMKRIO configuration, so a device
defined there as a 3278-4 is sent 43 rows whatever we advertise — and a model-2 client
on that device ends up with a locked keyboard and no fields rather than a small screen.
Verified live; see `docs/live-testing.md`.

**The model does not change the screen you get on connect.** Every model's *default*
size is 24×80; the model number sets the *alternate* size, and the host switches between
them with Erase/Write and Erase/Write Alternate. So `-model 3278-4` starts at 24×80 and
becomes 43×80 only if the host asks. This is x3270's model exactly — `ROWS = defROWS =
MODEL_2_ROWS` unconditionally (`ctlr.c:341`), with only `altROWS = maxROWS` varying
(`ctlr.c:345`) — and it is **not** TN3270E, which `ctlr.c:558-561` switches size without
reference to.

`-E` is an extended-data-stream claim, not a size: `3278-4` and `3278-4-E` have identical
geometry.

**The model's prefix is the color mode, as in x3270** (since 2026-11-24): `3279-N` (and a bare `N`)
is a color 3279, `3278-N` a mono 3278 drawn in green, and `-mono` makes any model mono. A color
model 2 or 3 is advertised as `IBM-3279-N` and everything else as `IBM-3278-N`, x3270's
`create_3270_termtype`. **The default is `3279-2-E`** (`IBM-3279-2-E`, accepted by TSO and VM/370
alike). An explicit `3278-` model used to draw in color; it now means mono, and the first one in a
run says so and names the color form (in the GUI on the status line, until your next key or click,
and on stderr).

Observed live on VM/370: the host sends Erase/Write for its logo at 24×80, then
Erase/Write Alternate to move to 43×80 — the architected sequence, both halves in one
session.

The TUI re-places and repaints when the host resizes the screen, and suspends with a
message if your window can no longer hold it, exactly as it does for a terminal resize.
A `--terminal-type` string is sent verbatim and does **not** set a geometry — we cannot
know what an arbitrary string implies, so use `-model` if you want the buffer to match
what you claim. Past the model's size, see *Oversize* below.

## Oversize (`-oversize`)

**`-oversize <cols>x<rows>|auto|none`**, in every front end, after x3270's flag of the same name.
**The order is x3270's, columns first** (`Common/model.c:343`): `-oversize 160x62` is **62 rows
by 160 columns**. Our own messages say a size in words ("62 rows by 160 columns") rather than
repeat that order. Absent, or `none`, means the model's own alternate size, as before.

```sh
node packages/tui/dist/main.js -insecure -model 3279-4-E -oversize 160x62 HOST:PORT
node packages/tui/dist/main.js -insecure -oversize auto HOST:PORT
```

**Any oversize is advertised as `IBM-DYNAMIC`**, as TERMINAL-TYPE and as the TN3270E device type,
and the size itself goes to the host in the Query Reply (Usable Area and Implicit Partition).
The default size stays 24x80; the oversize is the ALTERNATE, so a host still reaches it with
Erase/Write Alternate. **It needs an extended (`-E`) model**, since a Query Reply is part of the
extended data stream. The default with no `-model` is `3279-2-E`, which already is one.
A BIND is bounded by the oversize rather than the model; see `-bind-limit` under *TN3270E*.

**`auto` measures the window, at each connect and reconnect only:**

| front end | what `auto` measures |
|---|---|
| TUI | the terminal, less one row for the status line: a 41x100 terminal asks for 40 rows by 100 columns |
| GUI | the display's work area, at the scale the window would pick anyway (80% of the work area, the model's scale), less the OIA row |
| web gateway | the browser's viewport at scale 1, less the OIA row, sent by the page in `hello` and kept up to date by later resizes |
| CLI | **refused** with a usage error, as is `Set(oversize,auto)`: there is no window to measure. Give `<cols>x<rows>` |

**A resize mid-session does NOT change the live screen.** The host learned the size from the
Query Reply and will not ask again, so the new size applies at the NEXT reconnect. The TUI says
so on its message line (`window now fits 50 rows by 132 columns; applies at the next reconnect`).
The GUI and the gateway apply it silently at the next connect. **In the TUI, resizing and then
reconnecting is how you change size while running**: it has no Model menu and no key for one, and
its model is set by `-model` only. The other front ends can also change model and oversize while
disconnected: the GUI's Model menu and the browser's `Alt-M` picker (see *Using the GUI*, and
`packages/web/README.md`), and the CLI's `Set()` (see *Using the CLI*). The GUI's File menu and the
picker each have a **Disconnect** to get there without the host's help.

**When `auto` cannot apply, the session falls back to the model and says so on stderr.** That
covers a window smaller than the model, no window size known, or a window too wide to keep the
model's rows inside 16383 cells. The gateway prefixes each line with the first 8 characters of
the session id. A window that is merely too TALL for 16383 cells is not refused: it is cut to
fewer rows, which is noted in the trace only, not on stderr.

**Refused before anything connects**, with a usage error:

- `-oversize` together with `--terminal-type`, since an oversize is advertised as `IBM-DYNAMIC`;
- a non-`-E` model (`use -model 3279-4-E`). x3270 drops the oversize silently here; we refuse;
- a fixed size below the model's alternate (`160x20` on any model; `100x40` on a model 4, which
  is 43 rows);
- more than 16383 cells, the 14-bit address limit;
- `auto` in the CLI (see the table above).

**`--replay` (the gateway) and `TN3270_GUI_REPLAY` (the GUI) ignore it**, because a replay never
connects, and only a connect resolves the geometry.

**What has been checked:** our Query Reply against real s3270 4.5 run with the same
`-oversize 160x62`. The Usable Area and Implicit Partition bytes are identical (see
`docs/live-testing.md`, "Oversize conformance against real s3270"). The TUI's `auto` has been run
in a real pty (`pty-smoke.py --oversize-auto`), and the GUI's under Xvfb. **Live: VM/370 (VM/CE)
honors it** -- with `-oversize 160x62`, MECAFF's `EE` switches the screen to 160x62 and leaving it
returns to 80x24 (2026-11-04). The web gateway at a fixed 160x62 works in Firefox and Safari on a Mac
(2026-11-05), and `-oversize auto` sizes the session from the browser window (EE came up about
180 columns wide). TSO and a modern host are
still owed; `docs/live-testing.md` lists them.

## Connecting over TLS

**TLS is the default.** Give no flag and the connection is encrypted and the host's
certificate chain verified against the system trust store.

| Flag | Effect |
|---|---|
| *(none)* | TLS, chain verified |
| `-verifycert` | the default, stated explicitly |
| `-cafile FILE` | TLS, verified against that PEM instead of the system store |
| `-noverifycert` | TLS, chain not verified. `-no-verify` is accepted too |
| `-insecure` | no TLS at all |

`-insecure` is what the Hercules systems need — neither VM/370 nor MVS 3.8j can speak
TLS. s3270's `L:host` prefix is accepted and stripped, since TLS is already the default;
asking for it while also passing `-insecure` is an error rather than a silent downgrade.
The default port stays 23 even with `L:`, matching s3270: quietly redirecting to 992
would open a connection somewhere you did not type.

**Prefer `-cafile` over `-noverifycert` for a self-signed host.** Both connect, but
pinning the host's own certificate still *authenticates* it and so still detects a
man-in-the-middle; `-noverifycert` authenticates nothing. There is a script to make a
test certificate, and a proxy to put TLS in front of a host that lacks it:

```sh
node packages/cli/scripts/gen-test-certs.mjs /tmp/certs
node packages/cli/scripts/tls-proxy.mjs --to 127.0.0.1:3271 --listen 19271 \
    --cert /tmp/certs/cert.pem --key /tmp/certs/key.pem
node packages/tui/dist/main.js -model 3279-2-E -cafile /tmp/certs/cert.pem 127.0.0.1:19271
```

**A plaintext host does not refuse TLS — it goes quiet.** Hercules sends
`IAC DO TERMINAL-TYPE` (`ff fd 18`) and waits, which OpenSSL reads as the start of a record and then blocks for a length that
never comes. So there is a 10-second handshake deadline, and every TLS failure names the
flag that would fix it:

```
127.0.0.1:3270 accepted the connection but never completed a TLS handshake. If it
does not speak TLS — a Hercules or other vintage system — use -insecure.
```

**The remedy is worded for the front end you are in.** The two plaintext-host cases lead with
`Untick TLS in the Connect dialog: ...` in the GUI's Connect dialog and with `Answer n to TLS: ...`
at the TUI's no-host prompt (see *Installing* and *Using the TUI*); everywhere else they name
`-insecure`, as above. A host named from the host list leads instead, in every front end, with
`Remove L: from NAME in ibm_hosts:`, because the entry's `L:` decides TLS (*Host list*).

**The TCP connect has a deadline too: 30 seconds** (`CONNECT_TIMEOUT_MS`), with TLS on or off.
A host that silently drops packets gets `cannot connect to HOST:PORT: no answer within 30 s
(CONNECT_TIMEOUT)` — measured against the blackholed TEST-NET address 192.0.2.1: exit 1 after
31 s. It is a connect deadline only, disarmed the moment the socket connects, so an idle session
is never dropped by it; the 10-second handshake deadline starts only then.

**A host that is down or misspelled is not a TLS problem, even with TLS on.** Refused, no such
host and unreachable connects happen before any TLS byte is exchanged, so every front end words
them as `cannot connect to HOST:PORT: connection refused (ECONNREFUSED)` or `no such host
(ENOTFOUND)` — or, for one that never answers, `no answer within 30 s (CONNECT_TIMEOUT)` —
never `TLS connection to ... failed`. A reset or a stall during the handshake is a TLS failure,
and says so.

**Reconnect always replays the LAST EXPLICIT TLS choice, never a keystroke, menu or host
frame.** On the command line that choice is fixed for the run — there is nothing else to replay.
In the GUI, it is the Connect dialog's latest press of Connect: a dropped session's `Enter` or
`Clear` reconnects with whatever TLS the dialog last used, including a retry that changed it. In
the TUI, each round of the no-host prompt builds a fresh session, so the choice in force for
*that* session is simply the round that connected it; `Ctrl-C`/`Enter` to reconnect once running
replay that same choice, not whatever a later round might have asked. `Session.reconnect()`'s own
comment (`packages/core/src/session.ts`, "THE TLS TRAP") is the one place this is pinned precisely
— read it before changing anything that touches TLS or reconnect.

Design and measurements: `docs/superpowers/specs/2026-08-25-tls-support-design.md`,
`docs/superpowers/specs/2026-11-08-connect-dialog-retry-design.md` and
`docs/superpowers/specs/2026-11-08-tui-connect-prompt-design.md`.

## TN3270E

**TN3270E is on by default**, and backs off by itself: a host that refuses the option,
or rejects our device type, leaves the session running as traditional TN3270 rather
than failing. That is what makes on-by-default safe, and it is measured rather than
assumed — see *Verification*.

| Flag or prefix | Effect |
|---|---|
| *(none)* | offer TN3270E; fall back to base TN3270 if the host declines |
| `-tn3270e off` | never offer it; answer `IAC WONT TN3270E` |
| `-tn3270e on` | the default, stated explicitly |
| `N:host` | no TN3270E **for that host**, s3270's spelling |
| `LU@host` | request a specific LU by name |
| `LUA,LUB@host` | request each in turn as rejections come back |
| `-bind-image on\|off` | request the BIND-IMAGE function (default **on**); `off` means the gate below never closes, because it is conditional on the host having *agreed* the function |
| `-bind-limit on\|off` | range-check a BIND's geometry before honoring it (default **on**); see below |
| `-devname NAME` | offer telnet option 39 (NEW-ENVIRON) and answer a host's `DEVNAME` request; see *Naming a session with `-devname`* |
| `-codepage NAME` | the host code page (alias `-charset`): any of x3270's 32 single-byte pages by name or alias (`german`, `uk-euro`, `1047`, …); `-codepage help` lists them. `bracket`, x3270's default and ours, has `[` `]` at 0xAD/0xBD; pick `cp037` if a host shows Ý and ¨ where you typed brackets |
| `-sbcscgcsgid N` | the CGCSGID reported to the host (NEW-ENVIRON and the Character Sets query reply) in place of the page's own: decimal or `0x` hex; a 16-bit value gets x3270's `0x02b9` high half |

The host argument's full shape is `[prefix:][LU,LU@]host[:port]`. In the CLI an LU list
must be **quoted** — `Connect("LUA,LUB@host")` — because the LU separator and the
action-argument separator are both commas; unquoted, s3270 itself answers `Connect()
requires 1 argument`, and so do we. Prefixes that would change what goes on the wire
but are not implemented (`A:`, `C:`, `P:`, `S:`, `T:`, `Y:`) are **refused by name**
rather than ignored, each pointing at the flag to use instead where there is one.

`N:` and an LU list belong to a *connection*, not to the process, so a CLI script may
connect to a plain host and then to a TN3270E one and be right about both.

**We ask for BIND-IMAGE, RESPONSES, SYSREQ and CONTENTION-RESOLUTION.** Grant
BIND-IMAGE and send no BIND, and real s3270 never enters 3270 mode at all: the
Erase/Write is delivered and silently ignored (x3270's `telnet.c:2339`, and the gate
at `:2681` that drops 3270 data until `tn3270e_bound`). Every host in x3270's own trace
collection that grants BIND-IMAGE sends a BIND at once, so we ask for the function and
refuse to inherit the hang instead: a 3270-DATA record that arrives before any BIND is
**retained, not dropped**, and a **5-second timeout** (`-bind-image` cannot change the
duration, only whether the gate exists at all) executes it at our own geometry if no BIND
shows up. x3270 has no such timeout and would simply sit there.

**Why 5 seconds and not one round-trip.** Some of this client's users are on real
370-class hardware (P/370s and similar), not an emulator, and that hardware is slow and
has no other working client. A short timeout would punish exactly the users who can least
afford it. The constant is `NO_BIND_TIMEOUT_MS` in `packages/core/src/bind.ts` and is
deliberately easy to find for anyone who needs it longer.

**A BIND may resize the screen mid-session, and we honor it — geometry included.**
`-bind-limit on` (the default) range-checks a BIND's rows/cols against `-model` before
applying them, matching x3270's `bind_limit` resource (`Common/glue.c:458`): the upper
bound is the configured model, the lower bound is 24x80 (model 2). **On a model-2 session
those two bounds are the same number**, so a BIND asking for anything other than exactly
24x80 is refused and our own geometry stands. **This is a safety rail, not a missing
feature**: with the limit on, BIND can only ever *narrow* a larger model toward 24x80,
never grow one past what `-model` configured. Growing past the model is `-oversize`'s job
(see *Oversize*; with an oversize, the upper bound is the oversize), and letting BIND do it
here would silently turn this feature into that one. A user who sees a refused BIND while
running `-model 3278-2` has not found a bug; `-bind-limit off` honors the BIND's geometry
anyway. UNBIND reverts the screen to the model's own geometry, not to whatever the previous
BIND left it at.

CONTENTION-RESOLUTION (`0x05`) is not in RFC 2355 at all — x3270 requests it anyway,
and so do we.

### Naming a session with `-devname`

Some hosts identify a session by a **device name** rather than by an SNA LU, and ask for
it over telnet option 39, NEW-ENVIRON (RFC 1572), as a `DEVNAME` uservar. That is a
second, independent route to what TN3270E's `CONNECT` does with `LU@host` — different
hosts use different ones, and this client does both.

```sh
node packages/tui/dist/main.js -insecure -devname 'foo===' HOST:PORT
```

**Trailing `=` characters become a counter, and that is the point of the feature.** A
host refuses a device name already in use, then asks again — so `foo===` offers `foo001`,
then `foo002`, then `foo003`, a fresh candidate per request, three digits wide. `foo=`
gives one digit and nine tries. A template with no `=` is a fixed name. The counter
**saturates rather than wrapping** once the digits are exhausted: re-offering a name the
host has already refused is the one thing this mechanism exists to avoid. All of that is
measured off x3270's own recorded traces rather than reasoned about — `devname_failure.trc`
shows `foo9` sent twice at the ceiling.

**Option 39 is refused outright unless `-devname` is given.** Without it we answer
`IAC WONT NEW-ENVIRON`, so nothing about an existing session's negotiation changes.

**What goes on the wire, and one privacy consequence to know about.** Asked for the
variables it knows, this client answers `USER`, `DEVNAME`, `IBMELF`, `IBMAPPLID`,
`CODEPAGE`, `CHARSET` and `KBDTYPE`. **`USER` is your local account name**, resolved from
`$USER`, then `$USERNAME`, then the literal `UNKNOWN`. x3270 sends it unconditionally and
so do we, for compatibility — but it only ever leaves the machine if you asked for option
39 in the first place by passing `-devname`, and only to a host that asks for it.
`CODEPAGE`, `CHARSET` and `KBDTYPE` come from the session's code page — `037`, `697` and
`USB` at the default — the same way x3270 derives them from its `cgcsgid`, and a page with
no keyboard type of its own sends `*SYSVAL`, x3270's own fallback. All three are fixed at
connect time: a `-codepage`/`setCodePage` change made mid-session reaches NEW-ENVIRON only
on the NEXT connect, never retroactively on the one already open. Like the other five
variables, these three go out only when option 39 is negotiated at all, which is to say
only with `-devname`. Independently of all of that, every host — `-devname` or not — gets
this client's code page a different way, as the CGCSGID in the Character Sets query reply
(0x85) that every Query reply now carries (see `-codepage` and `-sbcscgcsgid` in the flags
table).

**`IBMELF: YES` advertises the Express Logon Feature, and we cannot currently honor
it.** ELF replaces an interactive logon with a **client certificate**: the host's TN3270
server validates it, obtains a passticket, and logs you on without a userid or password
crossing the network. IBM is explicit that the session "must be configured for SSL with
client authentication" for it to work — so a client certificate is a prerequisite, and
**this client has no client-certificate support at all** (see *What is not implemented*).
A host acting on our `YES` would ask for a certificate we cannot produce. We send it
because x3270 sends it unconditionally and a host keying off its presence should see the
same bytes from both — but **no host has been tried**, because none reachable from here
implements ELF. `IBMAPPLID` is ELF's other half, the application ID; we send `None`,
which is consistent with not supporting it. If client certificates are ever built, these
two variables are what make ELF reachable.

A variable a host asks for and we do not have is answered with **the name and no value
byte at all**, which on the wire is distinguishable from a variable whose value is empty —
emitting an empty value would claim we have something we do not.

Two things worth knowing:

- **BINARY and EOR are implied by TN3270E, not negotiated** (RFC 2355 §4, confirmed on
  the wire). A client that requires them to be agreed the classic way would negotiate
  TN3270E perfectly and then discard every record.
- **The 5-byte header is data**, so a `0xff` in its SEQ-NUMBER must be IAC-doubled
  (§8.1.4). With RESPONSES agreed the counter advances, so that byte arrives after 255
  records — reachable in a long session, not theoretical.

**The TN3270E DEVICE-TYPE follows `-model`.** `-model 3278-2` sends the bare `IBM-3278-2`
there, where s3270 appends `-E` whatever the model. With no `-model` flag we send `IBM-3279-2-E`
(`IBM-3278-2-E` with `-mono`); x3270's own default model, 3279-4, goes out as `IBM-3278-4-E`
(`Common/model.c`; the `screen-model` parity row).

Design and every measurement:
`docs/superpowers/specs/2026-08-27-stage2b-tn3270e-design.md`.

## Using the CLI

The CLI reads s3270-style commands on stdin, one per line, and writes an
s3270-style status line plus `ok`/`error` after each. `#` comments and blank
lines are ignored.

```sh
printf 'Connect(127.0.0.1:3270)\nWait(3270Mode,20)\nWait(Settle,10)\nScreenText\nQuit\n' \
  | node packages/cli/dist/main.js -insecure
```

Or run a script file:

```sh
node packages/cli/dist/main.js -insecure < packages/cli/scripts/record-vm.txt
```

`Connect()` routes through the same TLS decision as the command line, so the flag goes
on the invocation and cannot be written into the script.

`-oversize <cols>x<rows>` works here as in the other front ends, but not `-oversize auto`; see
*Oversize*.

**Commands.** `Connect` `Disconnect` `Reconnect` `Quit` · `String` `Enter` `Clear` `PF` `PA`
`Attn` `Reset` `SysReq` `CursorSelect` · `Up` `Down` `Left` `Right` `Home` `Tab` `BackTab` `Newline`
`MoveCursor` · `BackSpace` `Erase` `Delete` `Insert` `ToggleInsert` `EraseEOF` `EraseInput` `Dup` `FieldMark` ·
`ScreenText` `ScreenJson` `Ascii` `Snap` · `Trace` `TraceText` `Replay` · `Transfer`
· `PasteString` · `Wait` · `Set` · `PrintText` `ScreenTrace`

**`Set(model,<model>)`, `Set(oversize,<spec>)`, or both as one call,
`Set(model,<model>,oversize,<spec>)`** change the model and/or the oversize while running,
applied at the next `Connect()`/`Reconnect()` — x3270's `Set` action (`Common/toggles.c:637-641`),
narrowed to the two names this CLI has, and to one or two pairs: there is no third name to chain
on, and no `name=value` or query (`Set(name)`) form the way x3270's `Toggle`/`Set` also support,
and no `-defer`. **Both names in one call matters, not just convenience:** the model and the
oversize are validated TOGETHER (an oversize must fit the model, and needs an extended, `-E`,
model), so some destinations are refused by every single-step path yet reachable in one `Set`
call — e.g. going from model 5 oversized to 140x30 to model 4 at 80x45, where `Set(model,...)`
alone is refused against the old oversize and `Set(oversize,...)` alone is refused against the
old model's floor. The name is case-insensitive; the value is validated eagerly, the same way
`-model`/`-oversize` are, so a bad model, a non-`-E` model under an oversize, or
`Set(oversize,auto)` is refused immediately rather than at the next connect, and the setting is
left unchanged. `Set(...)` is refused while connected
(`disconnect first; ...`), while a connection attempt is still in flight (`wait for the
connection attempt to finish; ...`), and on a
session started with `--terminal-type`, which has no model or oversize to change.
**Unlike the GUI's Model menu and the web picker, `Set(model,...)` alone never resets the
oversize** to make the pair fit: those two front ends apply `applyGeometryChoice`'s reset rule
for a one-field pick, but `Set()`'s own model-and-oversize validation (above) means a model given
without its oversize is checked against whatever oversize is already set and refused outright if
the pair does not fit — give both in one call instead, e.g. `Set(model,3279-5-E,oversize,none)`.

**`Reconnect()` takes no argument and dials the last host again**, and it is the CLI's only route
to that: **`Enter()` here does NOT reconnect**, unlike the interactive front ends' Enter key,
because a script that types Enter into a dead session must not silently open a socket to a
mainframe. s3270 has the action under this name, so a script written for it works. Two of its
three refusals are s3270's own words — `Reconnect(): Already connected` and `Reconnect(): No
previous host to connect to` — and the third, `Reconnect(): a connection attempt is already in
progress`, is ours, for a connect still in flight.

`Dup`, `FieldMark` and `SysReq` are conformance rather than symmetry: s3270 has all three by
these names (`Common/kybd.c:223`, `:230`, `:254`), so a script written for it should not fail
here. All three take no arguments — s3270's optional `FailOnError`/`NoFailOnError` on `Dup` and
`FieldMark` is refused (`Dup() requires 0 arguments`) rather than accepted and ignored, because
failing on an operator error already *is* s3270's behavior for a scripted call. **`SysReq()`
answers `ok` whatever happens** — it reports no refusal, because the key exists on the keyboard
whatever the host granted. What it sends depends on the session: a test request read heading plus
any modified field data against a classic host such as either Hercules system; Telnet `IAC AO`
under TN3270E when the host agreed SYSREQ, and nothing otherwise. There is no command for the
keypad toggle: a script-driven client has no renderer, which is why `-scheme` is absent here too.

**`CursorSelect()`** is s3270's light pen at the cursor (`Common/kybd.c:2988-3003`): no
arguments, and it never reports a failure, nor does s3270's — a bell on a field the pen cannot select is not
a failure, and behind a locked keyboard it queues. It answers `ok` at once, as our `Enter()` does;
where the selection sends an AID, s3270 holds its `ok` until the host unlocks the keyboard (its
`AID_WAIT`, Common/task.c:1629-1633), so a script wanting that waits with `Wait(Unlock)`. Its
bytes on the wire match s3270's for four cases, checked by hand with `scripts/lightpen-s3270.mjs`.

**`PasteString([-nomargin,] hex[, hex])`** is s3270's scripted paste (`Common/kybd.c:3650-3698`):
the text as UTF-8 hex, a `0x` prefix allowed on each argument, pasted with the same rules as the
GUI's and the browser's paste, under the CLI's own **`-nooverlaypaste`** and **`-marginedpaste`**
(overlay on by default, as in s3270). It waits out a host lock as s3270's does; a paste that stops
short still answers `ok`, with the warning as a `data:` line, and one that raised an operator error
fails with `PasteString(): Operator error`, as s3270's does. On a host talking NVT it fails at
once with `PasteString(): not in 3270 mode`, where s3270 sends the text to the host: this client
has no NVT mode. It exists so that s3270 can be the oracle for the paste rules (`scripts/paste-s3270.mjs`).

**`Transfer`** is `IND$FILE`, in both directions on both hosts; the host chooses CUT or DFT
(MVS/TSO offers DFT, VM/370's MECAFF only CUT).
**The TUI, the GUI and the browser reach it too, through `Ctrl-T`** — the same validator and the
same command builder, so a form, a window and a script cannot disagree about what is legal. For
the browser, see *Using the web gateway*.
Two things that will otherwise cost you an afternoon: quote CMS file names, because the
argument splitter breaks on spaces (`HostFile="PROFILE EXEC A"`), and use
`-model 3278-2-E` — MECAFF's `IND$FILE` refuses a plain `IBM-3278-2` outright. See
`packages/cli/scripts/transfer-vm.txt`.

**DDM is advertised by default; `-ddm off` forces CUT, which needs 24x80.** The flag controls the
Query Reply (DDM) unit, QCODE `0x95`, built to match x3270's `do_qr_ddm` (`sf.c:899-906`), and
**the client does not choose CUT or DFT — the host does**, on seeing that unit. DFT is the only
protocol that works at a geometry other than 24x80.

| Flag | Effect |
|---|---|
| *(none)*, `-ddm on` | advertise DDM, so a DFT-capable host chooses DFT |
| `-ddm off` | advertise nothing, so every host falls back to CUT |

CUT is still fully implemented and is the only option against a CUT-only host such as VM/370's
MECAFF. `-ddm off` reproduces the CUT measurements in `docs/live-testing.md` exactly, and a test
pins that.

The advertised LIMIN/LIMOUT default to 16384, bounded 256..32767, and **`Transfer(BufferSize=N)`
sets them** — clamped by `boundDftBufferSize` after x3270's `ft_dft.c:740-747`.

**IT IS ONE NUMBER: the size advertised to the host and the size we chunk by are the same value,
read from the in-flight transfer.** That is x3270's design too — `do_qr_ddm` takes
`ftc->dft_buffersize` from the running transfer and falls back to the default only when none is
running (`sf.c:890-897`). It matters because **the host sizes its side from what we advertise**:
on TK5, `BufferSize=512` moved MVS's own `Open` record size to **495** (= 512 − 17, the DFT frame
overhead), while un-keyworded transfers in the same session stayed at 16367.

`BufferSize` is the one transfer keyword that **never reaches the `IND$FILE` command**: it sizes our
frames, not the host's dataset, so unlike `Recfm`/`Lrecl`/`Blksize` it is legal on a receive and on
VM. It is CLI-only — the TUI form has no field for it, deliberately, because the form's width is
derived from its field labels and a longer one would shift the status line's budget (60 columns
since the `Remap characters` label widened it from 54).
`SessionOptions.dftBufferSize` remains the programmatic default and is still reachable from no flag.

The unit is inserted in ascending-QCODE order rather than appended, so a capture stays
comparable with x3270's. Design and wire bytes:
`docs/superpowers/specs/2026-09-24-dft-file-transfer-design.md`; the protocol-selection design is
`docs/superpowers/specs/2026-09-25-transfer-protocol-selection-design.md`.

**Tests:** `queryreply.test.ts` (*the DDM advertisement, QCODE 0x95*) pins the unit's bytes, and
`dftSession.test.ts` (*the DDM advertisement through a Session*) drives a real Read Partition and
asserts `0x95` is on the wire with the flag on and absent with it off. **A host may issue no Query
at all**, so check `grep -c "81 95"` in a trace before reading it as evidence about DDM.

**`Wait(condition[,seconds])`** takes `3270Mode`, `Output`, `Unlock`, `Settle`,
or `InputField`. Which one you want is not obvious and gets hosts wrong in
practice — `Settle` is usually right on a connect-time screen, because a host may
send several records for one logical screen and may open on a fully protected
panel that `InputField` will wait out forever. `packages/cli/scripts/record-vm.txt`
documents a real case of this at length.

**`PrintText([html] [,append|replace] [,caption TEXT] [,oia] [,modi] [,file|command|string]
[,NAME])`** renders the current screen, s3270's own grammar (keywords in any order). `string` is an
ordinary keyword and may appear anywhere among them; `file` and `command` each end the keyword
list and take whatever follows as `NAME` (`packages/cli/src/print.ts`'s parsing loop breaks on
either one). With none of
`file`/`command`/`string`, it runs a command, `lpr` by default (`%E%` in it becomes `tn3270-cli`,
the program name); `file` needs a name and appends by default, `replace` truncates instead;
`string` returns the rendering as the action's own `data:` lines rather than writing it anywhere.
HTML is `html`, or a `.html`/`.htm` file name; RTF is refused. `caption TEXT` adds it as the
screen's first line; `oia` appends the OIA status line last.

**`ScreenTrace([on|off] [,file|printer] [,text|html] [,NAME])`** continuously records every
screen the session is about to overwrite or clear — not just the current one — to a file
(appended, default in the temp directory (`/tmp` on Linux; `os.tmpdir()`, which follows `TMPDIR`
and is a per-user directory such as `/var/folders/…` on macOS), named `x3scr.<pid>.txt`,
`-1`/`-2`... if that is taken -- the reply, and a bare `ScreenTrace()`, give the actual name) or a
command's stdin
(default `lpr` again, screens separated by form feeds; a file's are separated by a rule of `=`).
`printer` targets are always text. `ScreenTrace()` with no arguments reports whether it is
running and where; `off`, Quit, and end of input all stop it and record whatever the screen
holds at that moment. A file write failing partway through stops tracing itself, and the next
bare `ScreenTrace()` says why, once; a command dying mid-trace is only caught at `off`, Quit, or
end of input, not before. Quit and end of input wait for that as long as it takes — a slow `lpr`
is a legitimate reason, not a hang to cut short, so a print command that truly never exits will
hang the CLI right along with it; only a closed reply stream (the far end of a pipe going away)
bounds that wait, at 2 s, past which it kills the command outright rather than exit leaving it
running unobserved.

**A status line saying `ok` means the command was accepted, not that the host did
what you wanted.** Read the `ScreenText` output. A script of blind `Enter`s can
report `ok` throughout while silently failing a logon.

## Using the web gateway

```sh
npm run build
node packages/web/dist/main.js -insecure -model 3279-4-E HOST:PORT
```

It prints the URL to open. With the default (no token) that is just the address:

```
serving 127.0.0.1:3270 at http://127.0.0.1:8270/
```

and with `--auth on` the token is in it, once:

```
serving 127.0.0.1:3270 at http://127.0.0.1:8270/?t=4f3c...
```

The browser then draws the screen with the GUI's own renderer — literally the same file — over a
WebSocket instead of Electron's IPC. Frames are whole and deflated; measured, a 24x80
draw list is 237220 bytes of JSON and 6760 compressed, which is why dirty-cell diffing is
deliberately not part of the design.

**`Ctrl-K` (or `Alt-K`) opens the keypad here too, as an OPAQUE OVERLAY over the page** — a browser
tab cannot open an OS window the way the Electron GUI does, so the pane is what it has. Opaque
rather than translucent on purpose: the TUI's keypad overlay once let host text leak through into
its chord column, and reading 49 buttons over a 3270 screen is the same problem waiting to happen.
A `Close` button dismisses it, and so does `Ctrl-K` again.

**`Ctrl-B` gives the full 122-key keyboard here, as the same kind of overlay.** The keypad and
the keyboard close each other, and the `Alt-M` model picker closes, and is closed by, the keypad,
the keyboard and the transfer form — two opaque surfaces claiming the page at once is a state the
operator cannot read. All of these are intercepted CLIENT-SIDE and never reach the gateway, which
holds no state for any of them.

**Clicking a button is an ordinary action** — the same message a keystroke sends, so **nothing
about the protocol changed** to add it. The overlay floats over the screen rather than growing the
page, and starts hidden on every page load, so a client reattaching to a running session never
inherits whatever the last one had open. A model 4 taller than the viewport scrolls.

**`Ctrl-T` (or the keypad's `Xfer`) opens the `IND$FILE` transfer form, as an overlay.** Both
directions. The file's bytes travel over the WebSocket, so "local file" is the browser's machine,
and the gateway never touches its own disk. The options are the CLI's `Transfer()` keywords (the
form omits `BufferSize`); the cap is 10 MB each way, staged in memory; one transfer runs per
session at a time. The host chooses CUT or DFT, as in every front end; `-ddm off` forces CUT.

**`Exist` is `replace` (the default) or `append` on a send, and absent on a receive (2026-11-13).**
A send's `keep` replaced the host file anyway, so it is not offered. A receive's download is the
browser's: its own download handling decides what happens to a name that's already taken
(Firefox asks, Chrome appends ` (1)`), and the gateway ignores `Exist` there.

**A receive has no Local file field, no Browse and no Save step (2026-11-12).** Start fetches the
file and, on success, the browser downloads it on its own, through a plain `<a download>` link —
the only route, in every browser; Chrome's `showSaveFilePicker` route was removed because it needs
a fresh click, which the completion callback arrives too late to supply. The download is named
`defaultLocalName(hostFile, host)`: VM `fn ft fm` → `fn.ft`; TSO lowercased with one pair of
enclosing quotes stripped; `download.bin` when there is nothing to derive from. The status line
reads `received <n> bytes; downloaded as <name>`; a cancel landing after the last chunk downloads
nothing (`transfer canceled; nothing was downloaded`).

Live-verified on VM/370 (CUT) from Firefox, 2026-10-22, against the earlier Save-button flow; the
download-on-completion flow above is not yet live-witnessed in either Firefox or Chrome
(`docs/live-testing.md`).

**A browser pressing `Enter` or `Clear` on a disconnected session makes the GATEWAY redial the
mainframe.** That is the intended reading: the `Session` is server-side, so it is the server's own
socket that comes back, and the browser cannot name a host — the action carries no argument and the
target is the one the gateway was started with. The host, port and TLS decision are the server's
throughout, which is also why a client that reattaches to a session someone else started can only
ever reconnect it to the same place.

Its own options are double-dashed (`--listen`, `--bind`, `--auth`, `--token`, `--grace`,
`--max-sessions`, `--allow-origin`, `--tls-cert`, `--tls-key`, `--tls-chain`, and the harness
flags `--replay` and `--log-actions`); the client options it inherits keep s3270's single dash
(`-insecure`, `-cafile`, `-noverifycert`, `-verifycert`, `-model`, `-oversize`, `-scheme`,
`-bind-image`, `-bind-limit`, `-ddm`, `-devname`, `-codepage`/`-charset`, `-sbcscgcsgid`, `-efont`, `-mono`,
`-highlightbold`, `-cursorcolor`, `-visualbell`, `-cc`, `-nooverlaypaste`, `-marginedpaste`, `-selecturl`; the gateway's
`-codepage` applies to every session it serves, its `-efont` font is the one every browser
draws, and its `-cc` table finds the word for every session's double click). `-oversize auto`
measures each browser's viewport, separately for each session, in that font's cell; see *Oversize*. **`--scheme` is refused as an
unknown flag** — that asymmetry is deliberate, since those flags mean the same thing in every
front end.

**The host's alarm plays a short WebAudio tone in the page; `-visualbell` flashes the canvas
(~100 ms, inverted) instead of toning it.** A browser's autoplay policy can start the page's audio
context suspended, so the very first alarm before any keypress or click on the page may be silent;
later ones are not.

**It shares FEWER client flags than the other three, and refuses the rest by name rather than
ignoring them.** `--terminal-type` and `-tn3270e` are not accepted at all, so a gateway
session always offers TN3270E and takes its terminal type from `-model`. Of the host
argument's full `[prefix:][LU,LU@]host[:port]` shape it honors only `host:port`: an **LU
list** and the **`N:`** prefix are refused, because both are properties of one connection and
this serves many sessions from a single command line. `L:` is accepted, since TLS to the host
is already the default — but `L:` together with `-insecure` is refused as a silent
downgrade.

What makes it safe to run out of the box is the **loopback bind**, and the two things you
should change before widening it:

- **no token by default** — `--auth on` requires one. Anything that can reach the port can
  otherwise type at your mainframe, so binding wider without it is the combination the
  gateway warns about on startup;
- **plaintext unless you say otherwise** — without `--tls-cert` every keystroke, passwords
  included, crosses the network in the clear, and it says so too.

The two are not substitutes: TLS protects the traffic, the token protects access.

A cross-origin WebSocket upgrade is refused. Behind a reverse proxy that rewrites `Host`,
which is nginx's and Apache's default, name what the browser actually sees with
`--allow-origin` or every legitimate browser will be refused.

A session outlives its socket by `--grace` seconds (60 by default), so a reload or a wifi
handoff reattaches to the running 3270 session instead of dropping it. An id naming a session
someone else is currently attached to gets a new session instead of a handover.

See `packages/web/README.md` for every flag and `docs/live-testing.md` under *The web gateway
against both hosts* for what was measured against VM/370 and MVS.

## Trace format

`Trace(on)` records the wire; `TraceText` emits it. Each line is
`<seconds>.<millis> <dir> <hex bytes>`, where `dir` is `<` received, `>` sent,
`=` a decoded note, and `+` a continuation of the previous record:

```
0.001 < ff fa 18 01 ff f0
0.001 > ff fa 18 00 49 42 4d 2d 33 32 37 38 2d 32 ff f0  # TERMINAL-TYPE IS IBM-3278-2
0.004 < f5 c2 11 5b 5f 1d 4d 13 12 5d 6b 11 5b 5f 1d c1
0.004 + 11 5d 6b 1d 60 d9 e4 d5 d5 c9 d5 c7 40 40 40 e5
0.004 = # EraseWrite WCC=0xc2 SBA(1759) SF(0x4d) IC ...
```

Traces replay as test fixtures (`packages/fixtures/traces/`) against golden
screens (`packages/fixtures/screens/`). Note this is **not** x3270's trace
format; `packages/core/src/x3270trace.ts` parses that separately for conformance
comparison.

**Traces contain typed passwords in EBCDIC.** Redact before committing anything
derived from a real session — procedure in `docs/live-testing.md`.

## Layout

```
packages/core        protocol: telnet framing, 3270 parse/execute, screen, keyboard, OIA,
                     color resolution, Query Reply, IND$FILE (CUT and DFT), trace
packages/frontend    rules every front end shares: host argument, TLS flags, session factory,
                     keymap, action dispatch, binding intent, keypad and 3279 keyboard tables,
                     transfer form and driver, paste, the preferences store, the connect form,
                     model/oversize choice, --help/--version
packages/node-files  Node file and process helpers (isMain, IND$FILE file I/O) for the front ends
packages/canvas      canvas renderer, glyph atlases, keymap-to-action layer, and the HTML views
                     (keypad, 122-key keyboard, transfer form) shared by the GUI and the gateway
packages/cli         s3270-style scripting CLI
packages/gui         Electron GUI: canvas renderer over x3270's bitmap-font atlases, plus HTML
                     child windows for connect, About, keypad, keyboard and IND$FILE transfer
packages/tui         c3270-style terminal front end, plus the live/pty harnesses
packages/web         browser gateway: the same renderer and views over a WebSocket, with
                     IND$FILE and copy/paste carried on the socket
packages/fixtures    recorded traces, golden screens, x3270 reference captures
scripts/             packing, versioning, publishing, release notes, package and install smoke,
                     signature verification, store probe, the x3270 parity gate
docs/                spec, plans, live-host runbook, releasing, GOCA notes, handoff, the x3270
                     parity checklist, README history, ideas
```

Start with `docs/HANDOFF.md`. The design spec is
`docs/superpowers/specs/2026-08-15-tn3270-client-design.md`; the later specs and the plans are in
`docs/superpowers/specs/` and `docs/superpowers/plans/`, and `docs/live-testing.md` is both the
runbook for recording against a real host and the log of what was found doing so.

**Spelling is US English** throughout — identifiers, comments and docs. **Three exceptions are
deliberate, and each one looks like something a sweep missed:**

- **`Color.GREY` and `COLOR_NAMES[0xfe] = 'grey'`.** `grey` is x3270's own canonical spelling:
  `Common/glue.c:1041-1042` lists `{"Grey", HOST_COLOR_GREY}` and then `{"Gray", ...}` marked
  `/* alias */` in x3270's own comment, and `see.c` and `fprint_screen.c` both emit `grey`. These
  names are an interface to the implementation this client is conformance-tested against, so
  matching it beats internal consistency. `packages/core/src/palette.ts` carries the full note.
- **`license` where it refers to IBM's license for GA23-0059** — quoted external wording.
- **`color` inside `packages/fixtures/**/*.trace` header comments** — those files are recorded
  evidence, carrying their own regeneration command, and editing prose inside a capture is churn.

## Staging

The history behind each item — who decided what, when, and why the order changed — is in
`docs/HANDOFF.md` and `docs/readme-history.md`.

Done (numbers are the ones the rest of the docs cite):

- **1. Protocol core + s3270-style CLI.** *Using the CLI*.
- **2. Extended data stream + Query Reply** — configurable terminal type, six Query Reply units by
  default (Summary, Usable Area, Character Sets, Color, Highlighting, Implicit Partition) plus DDM
  unless `-ddm off`, SFE; what MVS/TSO requires. *Using the CLI*.
- **Alternate screen sizes**, models 3, 4 and 5, live-verified; the geometry rides in the
  terminal-type string, so they never depended on TN3270E.
- **3. `IND$FILE`**, both directions: CUT on both hosts, DFT on TSO. *File transfer (IND$FILE)*.
- **4. 3279 color and the TUI.** *Using the TUI*.
- **5. TLS**, on by default, with s3270's option spellings and its default inverted; verified
  through an in-repo proxy and against `pubvm.org` port 623. *Connecting over TLS*.
- **6. TN3270E**, including BIND-IMAGE and BIND/UNBIND; witnessed by recorded hosts only.
  *TN3270E*, *Verification*.
- **7. The Electron GUI**, live on both hosts, with a TSO logon completed. *Using the GUI*.
- **8. The web gateway**, the GUI's renderer over a WebSocket, live on both hosts. *Using the web
  gateway*.
- **9. The keypad**, in the GUI, the browser and (as a list) the TUI, and the 122-key keyboard in
  the GUI and the browser; Dup, Field Mark, Sys Req, Newline and Cursor Select are reachable. Text
  selection is not the light pen: *What is not implemented*.
- **9a. Interactive `IND$FILE`** in all three interactive front ends: the TUI's `Ctrl-T` form, the
  GUI's transfer window, and the browser's form over the WebSocket (2026-10-22). DFT is chosen by
  the host and lifts CUT's 24x80 limit. *File transfer (IND$FILE)*, *Using the web gateway*.
- **Copy and paste**, GUI and browser. *Copy and paste*.
- **11 and 12. Oversize + `IBM-DYNAMIC`, and model switching** — merged 2026-11-05 (`17129ce`).
  *Oversize*.
- **13. Packaging**: npm packages and native installers for macOS, Linux and Windows, merged
  2026-11-06 (`5669a3a`). *Installing*.
- **14. Close out packaging**: npm trusted publishing with provenance (proven by 0.1.3), GitHub
  releases with seven installers and `SHA256SUMS` (proven by 0.1.4; the latest release is 0.2.0), macOS
  signing and notarization (merged `db5a93d`; what is signed is under *Installing*), and the CI
  store probe (merged `559ea78`). `docs/releasing.md`.

Item 10, Programmed Symbols, is now item 19. Items 15-17 of the 2026-11-06 list (the rest of the
GUI, code pages, the mouse) are now milestones 15b-15d.

Remaining, in the order the author wants it (agreed 2026-11-06; the stores added 2026-11-11):

**Next: x3270 parity, then the stores.** The checklist is **[docs/parity.md](docs/parity.md)**:
every x3270 4.5ga6 feature marked ours, partial, missing, deferred or skipped, and
`node scripts/parity.mjs gate` must pass before anything is submitted to the Mac App Store or the
Microsoft Store (as an MSIX, which Microsoft signs). Item 15 is what stands between here and that
gate, in the order agreed 2026-11-17; each milestone gets its own spec, plan and build. Row ids in
`docs/parity/checklist.yaml` are given in parentheses.

15. **Store parity with x3270**, in eight milestones:
   - **15a. Correctness first.** Behavior bugs the checklist found in core, which every front end
     shares, fixed in three parts and the default code page; all done. **Part 3, keyboard semantics,
     merged from branch `keyboard-semantics`:** a typeahead queue now holds AID and editing keys behind a host lock
     instead of letting them act at once, and an operator error locks the keyboard until a cursor
     move or Reset, as x3270 does (`typeahead`, `aid-keys`, `cursor-movement`, the erase keys,
     `oerr-lock`); insert mode now turns off on an AID, Reset and a host keyboard-restore
     (`insert-mode`, `reset-key`); `numeric-lock` now matches x3270's off-by-default; and `attn`
     sends `IAC IP` on a bound TN3270E session and locks with `X -f` when unbound, rather than
     always sending BREAK. Part 2, blink and intensify, drawn in the canvas front ends, and the
     host's alarm, which now rings, with `-visualbell` to flash instead of ringing it
     (`highlight-bold`, `bell`; see *Using the GUI*, *Using the TUI* and *Using the web gateway*).
     Part 1, ascii transfers doing no local CR/LF conversion (`file-transfer`). **Code page done too:** x3270's `bracket` is now the default, and `-codepage`/`-charset` picks
     `bracket` or `cp037` (`code-page`). 15a is complete.
   - **15b. The rest of the GUI ("milestone B").** `File` → `Connect…` and Disconnect in a running
     window (`connect-host`, `disconnect`), recent hosts and a host list, a config file and
     preferences (`save-options`), color scheme, model and font menus, light and dark modes. Split
     with the user 2026-11-24 into **A, identity and help: done** (the window title, Help → About,
     `--help`/`--version` in all four front ends; `Title()` skipped); **B, preferences and
     appearance**, itself split into **B1, the preferences store: done** (GUI and TUI), B2, color mode
     (the model's 3278/3279 prefix, as x3270, advertising IBM-3279-N: **Part 1 done**) and appearance
     changed while running (spec `docs/superpowers/specs/2026-11-24-appearance-while-running-design.md`;
     **Part 2a, the Options menu, `-highlightbold` and `-cursorcolor`: done**; **Part 2b, the View
     menu's Bigger, Smaller, Fit and Snap Window and Appearance, with `-scale` and `-appearance`: done**), and
     **B3, other fonts: done** (spec `docs/superpowers/specs/2026-11-30-other-fonts-design.md`): x3270's seven
     bitmap fonts as one size ladder behind Bigger and Smaller, View → Font, `-efont` in the GUI and the
     gateway, and APL in every font, which a host's GE characters now reach (they drew as the code page's
     character for the byte before) (`emulator-font` partial: no Other…, `SetFont()` or `suppressFontMenu`).
     **Deferred from B2, kept here so they aren't lost:** live switching in the
     browser's Alt-M panel (not a parity gate: the gateway has no x3270 counterpart); free scaling
     with vector fonts, for the Super-Terminal; a color picker for each 3279 color and the
     background, built-in light and dark terminal themes (which View → Appearance should then switch too, the user, 2026-11-27), and saving a set of colors as a named
     theme; x3270's `wrongTerminalName`; fixed-size windows. **C, connecting from a running window:
     done** (spec `docs/superpowers/specs/2026-11-30-connect-from-running-window-design.md`): File →
     Connect…, Recent and Disconnect, which cancels an attempt in flight. **The host list: built**
     (spec `docs/superpowers/specs/2026-12-02-host-list-design.md`): x3270's `ibm_hosts` in the
     GUI's File menu and Connect dialog and in names typed to the GUI and the TUI, `-hostsfile` and
     `-noother`, with an entry's `L:` deciding TLS (`host-list`, live on VM/370, TK5 and
     `pubvm.org` from the GUI and the TUI, 2026-12-03; running an entry's login actions is
     `login-macro`). See *Host list*.
   - **15c. Code pages.** Only `bracket` and `cp037` exist (`packages/core/src/codepages/`), which is
     wrong for any host outside the US: 273 (Germany/Austria), 285 (UK), 297 (France), 500
     (international), 1047 (z/OS Unix), the 1140-family euro pages, and so on. The canvas draws
     through a cp037-fixed glyph table (`canvas/src/cg.ts`): `drawList` maps each byte to cp037's
     byte for the same character first, so pages with characters cp037 lacks need `cg.ts` work too. A correctness gap
     rather than a feature. **DBCS** (Japanese, Chinese and Korean hosts) is a separate, larger item,
     deferred in the checklist. **Part 1 (core) done:** all 32 pages, `-codepage help`,
     `-sbcscgcsgid`, the Character Sets query reply, and NEW-ENVIRON's `CHARSET` and `KBDTYPE`
     (along the way, a corrected cp1158: x3270's own table has a control byte where IBM's real
     CCSID 1158 has the euro sign). **Part 2 (glyphs) done:** the canvas draws all 32 pages;
     characters the 3270 fonts lack come from Terminus (bold for the `3270-20` and `3270gt24`
     fonts) and, for Thai, Unifont. The TUI already shows every page. **Part 3 (front ends)
     done:** the GUI's Options → Code Page menu (x3270's `charsetList`, a With Euro Sign (€) submenu, both
     `cp870` entries marked together); a pick switches the session live, About follows it, and
     Save Changed Options saves it; the TUI now draws a Thai combining mark in its own column
     rather than overlaying the cell before it. **Part 4 (the ascii transfer remap) done**
     (2026-12-17, released in 0.2.0): `Mode=ascii` remaps through the session's code
     page by default, `Remap=no` turns it off, and every form has a Remap characters checkbox.
     Live-passed against VM/370 from the CLI. *File transfer (IND$FILE)*.
   - **15d. The mouse**, in three pieces, each with its own spec, plan and build. **A, click
     semantics: done** (merged 2026-12-23; spec
     `docs/superpowers/specs/2026-12-22-mouse-click-semantics-design.md`): a click moves the cursor
     in the GUI, the browser and the TUI, a double or triple click selects a word or a line in the
     GUI and the browser, `-cc` sets the word classes, the GUI writes PRIMARY on Linux, and the TUI
     has `-nomouse` (`move-cursor`, `select-copy`, `word-select-char-class`). Live on VM/370 and TK5
     from the TUI and the GUI. **B, the light pen: done** (2026-12-23; spec
     `docs/superpowers/specs/2026-12-23-light-pen-design.md`): a Ctrl-Shift press is the light
     pen in the GUI and the browser, Cursor Select is on the keypad, the 3279 keyboard and the
     TUI's keypad list, the CLI has `CursorSelect()`, and Read Modified for the Select AID now
     carries the modified fields' addresses (`mouse-light-pen`, `cursor-select`). Witnessed against
     fake hosts and s3270's bytes, and by hand on macOS against a fake host (2026-12-24: the GUI,
     Chrome and Safari work, Firefox does not); no live host, since no known VM/370 or TK5 panel
     writes detectable fields. **C, the selection extras**, in two halves.
     **C1, paste modes and middle-click paste: done** (2026-12-24; spec
     `docs/superpowers/specs/2026-12-24-paste-modes-design.md`): overlay paste on by default, as
     x3270's, with `-nooverlaypaste` and `-marginedpaste` in the GUI, the gateway and the CLI and
     Options menu items in the GUI; a middle click or `Shift-Insert` pastes PRIMARY on the Linux GUI
     and the clipboard on macOS and Windows; the CLI has `PasteString()` (`paste`, `paste-modes`).
     Checked against s3270 and under Xvfb, and live (2026-12-24): overlay paste against VM/370 from
     the CLI and the GUI, a middle click pasting PRIMARY in TK5's ISPF from the Linux GUI, and by
     hand on macOS. **C2, the selection itself: done**
     (2026-12-27; spec `docs/superpowers/specs/2026-12-26-selection-extras-design.md`): the right
     button and Shift-arrows extend, Select All and Unselect, Cut, which refuses to blank while
     the keyboard is locked, and Select URL, off by default behind `-selecturl` and Options →
     Select URLs, in the GUI and the browser (`select-extend`, `cut`, `select-url`). Checked under
     Xvfb, and live from the GUI against VM/370 and TK5 (2026-12-27: Cut, a locked-keyboard Cut,
     Select URL) and by hand on macOS in the GUI, Chrome, Firefox and Safari. All three pieces are
     merged.
   - **15e. Printing the screen and traces.** **Piece A, Print Screen and Save Screen Contents:
     done** (spec `docs/superpowers/specs/2026-12-30-print-screen-design.md`): File → Print Screen…
     through the system print dialog, and Save Screen Contents… / Save Screen Contents
     Continuously…, both HTML or text (`print-text`, `screen-trace` partial — no RTF, no printer
     target in the GUI). The CLI's `PrintText()` and `ScreenTrace()` take s3270's grammar minus RTF
     (*Using the CLI*). Remaining: `print-window`, `trace`, `save-restore-input`.
   - **15f. Connection and TLS:** client certificates, a CA directory, accept-hostname, protocol
     policy, START_TLS, proxies, IPv4/IPv6 preference, connect timeout and default port, keep-alive,
     auto-reconnect and `-once`.
   - **15g. Display fidelity:** cursor shape and crosshair, monocase, visible control characters,
     scrollback, response timing, custom and field colors, the emulator font's Other… and `SetFont()`.
   - **15h. Keyboard extras:** keymaps and their display, string actions, Field End and word moves,
     Delete Word/Field, always-insert, blank fill, compose, APL mode.

   Deferred in the checklist, so not store blockers: printer sessions (item 18), DBCS, right-to-left
   input, and GUI scripting (a script port and the actions that need it).
18. **Text printing**: a printer-LU session, SCS and LU3, to a file, a PDF or the print dialog;
   reference x3270's `pr3287`. See *What is not implemented*.
19. **Programmed Symbols, tested with our own `gif2ps`.** See *Graphics* below and *What is not
   implemented*.
20. **Printer graphics through Programmed Symbols, if it is real** — GDDM on 3270 printers with
   the PS feature (some 3287 and 3268 models); check against GDDM's documentation or the GDDM host.
21. **GOCA vector graphics, after Programmed Symbols**, tested against the GDDM-licensed host. See
   *Graphics* below.
22. **Stretch goals.** (a) The "3270 super-terminal": antialiased fonts, any font, GOCA rendered as
   SVG. (b) **5250 support**: RFC 1205 (TN5250) is the spec, the user's System/36 emulator the host.

**Also open, not scheduled above.** The gaps are in *What is not implemented*; these are the ones
it does not list. `forwardKeys` forwards action kinds from the GUI's child windows unfiltered. On
Linux at a forced scale factor 2, glyph edges are blended where Retina macOS doubles cleanly (found
2026-11-06, not investigated). Accessibility (screen readers, keyboard-only use of the dialog and
menus) and auto-update have never been looked at. Live witnesses still owed beyond those that
section names: a modern z/OS or z/VM host (real TN3270E, `IBM-DYNAMIC`, BIND size 0x03 —
`pubvm.org` does not fill this: probed 2026-11-08, it negotiates TTYPE, EOR and BINARY only), and
the CLI's `Set()` with a reconnect against VM.

### Graphics: the fidelity target, and the plan (Programmed Symbols, then GOCA)

The target is what a real 3279 could display, and the concrete reference is the
GIF viewing Rick Troth was doing on his own 3279 around 1992. **Provenance now
established from Troth himself**, which corrects earlier drafts of these docs:
the viewer was reached through **CMS Gopher** (his, Rice University, 1993 —
`troth@rice.edu`), but Gopher did not contain it. `GOPHER24 FILELIST` says so in
one line:

```
* To display GIFs with CMS Gopher, get the VMGIF package from BLEKUL11.
```

So CMS Gopher dispatched to a separate package, **VMGIF from BLEKUL11** (the VM
system at Katholieke Universiteit Leuven), via a `GOPCLIGV REXX` glue exec.
`GOPHERT GIF` in the archive is a test image, not the viewer.

**VMGIF HAS SINCE BEEN FOUND — BUT AS OBJECT MODULES ONLY.** It is on disk at
`$HOME/vmgif`, dated April 1993: `VMGIF.MODULE.T1` at 84600 bytes, the wrapper execs,
`HELPCMS`, and `TONETABL` — its palette/dither table, which is the most directly useful
piece. **There is no source.** **AND IT CANNOT RUN WITHOUT GDDM — MEASURED 2026-11-06 from the
module itself:** GDDM's application interface stub is linked in with its build tag beside it
(`ADMASLV 91067 V2R3.0 PL77871`, GDDM V2R3, linked March 1991); the loader table resolves `FSINN`,
`GSWIN`, `GSSEG` and twenty-odd `ADM*` entry points to that stub, which passes them to GDDM's
resident code; and its own messages assume GDDM (`Sorry, GDDM could not open the device`, `This is
not a graphics device`, saving to `ADMGDF`). The wrapper EXEC loads nothing because sites provided
GDDM as a shared segment. So VMGIF runs only on a GDDM host, which is what the plan below now has.
Disassembling it is probably unnecessary: decoding GIF from the published spec is no harder than
reverse-engineering a 1993 implementation once Programmed Symbols can push pixels, so VMGIF is best
treated as a *behavioral* reference — evidence of what a 3279 could be made to do, and a palette to
compare against.

**The plan: Programmed Symbols first, then GOCA.**

- **Programmed Symbols (item 19).** On a 3279, all-points-addressable graphics *was* PS: the host
  loads pixel patterns into loadable symbol sets and then writes characters from them, which is how
  the era's viewers worked underneath. The emulator needs the Load PS structured field, the
  symbol-set selection attribute, and drawing host-supplied cell bitmaps. The GUI's blitter already
  draws bitmaps, so this is an addition rather than a second renderer. Its hard dependency is the
  Query Reply (the host sends no PS structured fields until the capability is advertised), not
  TN3270E. **The offline test vehicle is our own `gif2ps`**: decode a GIF, map it onto the 3279
  palette, cut it into cells, reuse identical cells, and emit the PS loads and screen writes as a
  trace, replayed through the existing seams and screenshot goldens, or served by a fake host.
  **Before planning, read the 3279's PS capacity from GA23-0059, not memory**: the number of
  loadable sets and symbols per set, cell size per model, and the color-plane format, which
  together cap how many unique cells an image can use.
- **GOCA (item 21).** The 3179-G and 3192-G accept vector orders in structured fields and
  rasterize locally, so GOCA is a terminal capability; GDDM is the host software that drives it,
  not something this client depends on. `docs/goca-reference-notes.md` holds the research.
- **The live host for both is a GDDM-licensed system the author has found.** It is the check
  `gif2ps` cannot be: GDDM's own output, first through Programmed Symbols and then as GOCA, and
  VMGIF itself. GDDM drives the same primitives, so nothing built for Programmed Symbols is wasted.

**A stretch goal, recorded because it is the natural end point:** an open-source
implementation of the GDDM spec targeting VM/370 R6 and MVS 3.8j. That would let
period-authentic graphics software run against these hosts rather than only our
own client. Unscheduled, and much larger than this project.

## What is not implemented

Stated plainly, because a 3270 emulator that quietly does three-quarters of the job is
worse than one that says which quarter is missing.

The complete feature-by-feature comparison with x3270 is **[docs/parity.md](docs/parity.md)**,
generated from `docs/parity/checklist.yaml`; the items below are the ones worth prose.

- **No client certificates.** TLS works (see *Connecting over TLS*), but only for
  authenticating the host. `-certfile`/`-keyfile`/`-clientcert`, `-accepthostname`,
  `-cadir`, DER files, protocol-version pinning and negotiated `START_TLS` are all
  unimplemented. **This is also what blocks IBM's Express Logon Feature**, which uses a
  client certificate to obtain a passticket so no userid or password crosses the network:
  we already advertise `IBMELF: YES` over NEW-ENVIRON because x3270 does, but we could not
  complete the exchange if a host took us up on it. See *Naming a session with `-devname`*.
  Nothing reachable from here implements ELF, so this is an untested gap rather than a
  measured failure.
- **NEW-ENVIRON sends seven variables, but not x3270's environment overrides.** Option 39
  is implemented (see *Naming a session with `-devname`*), for the variables a host has
  actually been recorded asking for: `USER`, `DEVNAME`, `IBMELF`, `IBMAPPLID`, `CODEPAGE`,
  `CHARSET` and `KBDTYPE`. A host that sends a bare "send everything" request gets all
  seven; four traces in x3270's collection do exactly that, so this is a real shape rather
  than a hypothetical. **x3270 lets `getenv()` override some of these** (`IBMAPPLID`, and
  `CODEPAGE`/`CHARSET`/`KBDTYPE` via its own environment and `NO_CODEPAGE`) — this client
  reads no such environment and always sends its own computed values, so an override that
  works against x3270 has no equivalent here. **We also do not send an unsolicited
  `INFO`**, which RFC 1572 permits and no recorded host uses.
- **TN3270E is implemented but NOT verified against a live host.** The option, the
  DEVICE-TYPE/FUNCTIONS subnegotiation, the 5-byte header, SNA responses, SYSREQ and LU
  names all work (see *TN3270E*) — against real s3270 and an in-repo TN3270E server,
  because **neither Hercules system offers the option at all**. Measured on both,
  accepting and refusing: each opens `IAC DO TERMINAL-TYPE` and never mentions option
  40. **A real host has now been tried, 2026-09-17 — public z/VM 4.4 at
  `evievm.pubvm.org:23` — and it got further without getting there.** It sends
  `IAC DO TN3270E` unprompted and asks for our device type, then answers our well-formed
  request with `IAC DONT TN3270E`, identically with and without the `-E` suffix; we fell
  back to base TN3270 and reached its logon screen. **So the offer and our backoff have a
  live witness and the negotiation does not.** ~~And whose fault the refusal is is
  unresolved — there is no s3270 on that machine to compare against.~~ **THE REFUSAL IS THE
  HOST'S FAULT, settled 2026-09-17: s3270 4.5ga6 was built on that machine and refused
  identically in all four recorded device-type variants, after sending a byte-identical request, and the host answers
  with no TN3270E subnegotiation at all where RFC 2355 §7.1.5 requires a `DEVICE-TYPE REJECT`.**
  **That EXONERATES our client on that one exchange; it does NOT verify our TN3270E** — the
  host abandons before FUNCTIONS for s3270 too, so FUNCTIONS, BIND and LU assignment remain
  unwitnessed by any *reachable* host. **No reachable host completes a TN3270E negotiation
  at all**, so the witness for FUNCTIONS, BIND-IMAGE and BIND is a *recording* instead:
  x3270's `playback -b` replaying `packages/fixtures/x3270/sscp-lu-data.trc`, one of x3270's
  own test traces, recorded against x3270's test target (`Common/Test/target/target.py`)
  rather than a production host. That target grants BIND-IMAGE and sends a BIND (PLU name
  `IBM0SMAA`, MaxSec-RU 1024, MaxPri-RU 3840, default 24x80, alternate 43x80). Bytes and next
  steps: `docs/live-testing.md`, *TN3270E against a real host*. Still missing: a live UNBIND
  with `BIND_FORTHCOMING`, which no trace or reachable host has produced.

  **A HOST WITHDRAWING TN3270E IS HANDLED BOTH WAYS ROUND, and that took two fixes.** The
  correct byte is `IAC DONT TN3270E`, which a real z/VM 4.4 sends and which tears the
  negotiation down at both layers. Some real hosts send `IAC WONT TN3270E` instead — x3270
  carries a special case for them named, verbatim, *"Ugly hack for hosts that send WONT
  TN3270E instead of DONT TN3270E"* (`Common/telnet.c:1879-1889`) — and until `e789b4f` we
  answered that form with **nothing at all**, because option 40 is something *we* do and the
  handler only reacted to options the *host* does. Both now route through one teardown, and
  the second has a recorded-host witness in `wont-tn3270e.trc` (in suite3270's `s3270/Test/`,
  read from your build by `drive-playback.py`; not copied here).
- **On the CANVAS the mouse selects text, places the cursor, is the light pen and (in the GUI)
  pastes, and nothing else.** A click moves the cursor, a double or triple click selects a word or a line, a press on
  the screen starts a rectangular selection for copy, and a Ctrl-Shift press is the light pen, in
  the GUI and in the web gateway alike (the gateway used to
  refuse `copy`, because it would have extracted onto its own machine rather than yours; since
  2026-10-27 the text travels back to the browser — see *Copy and paste*). A press off the screen region — the status line, past the last
  column — is ignored, the middle button's only act is the GUI's paste (*Copy and paste*), and the
  right button only extends the selection, which sends nothing to the host (a right-click that
  sent `Clear` to a live host would be a misfire nobody asked for). **Keypad buttons are no longer on the canvas**: since 2026-10-06 they are real
  HTML controls in their own window or overlay, so the browser hit-tests them and this client does
  no coordinate arithmetic for them at all. The light pen (piece B) has no live-host
  witness, and the extend has been checked by hand on macOS but not against a live host; Cut was
  live on VM/370 and TK5, and Select URL on VM/370 (*Copy and paste*). Text
  selection is **not** the light pen, and must not be implemented with `lightpen_select()`
  (`Session.lightpenSelect` here), which sends an AID and sets MDT — a selection built on that
  would transmit on every copy attempt. x3270 keeps them apart deliberately
  (`wc3270/screen.c:2357`).
- **THE KEYPAD'S APPEARANCE IS NOT VERIFIED BY ANY TEST.** Its BEHAVIOR is: `clicks.mjs` clicks
  nine buttons by label in the GUI's window, `browser-clicks.mjs` does the same in a served page
  and reads the gateway's own action log back, and `keypadUi.test.ts` pins all 49 label/action
  pairs. But the screenshot golden that used to photograph the drawn keypad was **deleted** rather
  than regenerated when the keypad became HTML — a capture of system-font controls is
  machine-dependent, which is the one thing that stops a golden reproducing, and is why this
  project blits its own atlas for the screen instead of calling `fillText`. If the keypad looks
  wrong, no automated check here will say so.
- **Sys Req over TN3270E (`IAC AO`) has no witness**: neither Hercules system offers TN3270E.
  The classic path (a TEST REQUEST READ heading, not AID `0xf0`) is live-verified on both hosts;
  see *Verification*. On an inhibited keyboard the key is refused, where x3270 would queue it.
- **Only Sys Req's keypad button has been clicked at a host, and Dup's TAB is unwitnessed.** On
  2026-11-17 the GUI clicked the Sys Req button against VM/370 and TK5, and sent Dup and Field Mark
  as real keypresses (`docs/live-testing.md`, *The four keys and reconnect*). No other button, and
  no browser button, has been clicked at a host. Dup's TAB needs a multi-field panel, which needs a
  logon.
- **`IND$FILE` works in every front end, but a host's refusal still takes 30 s to report.** `Ctrl-T`
  opens a form in the TUI, a transfer window in the GUI and an overlay in the browser; the
  browser's bytes travel over the WebSocket, so its local file is on the operator's machine, not
  the gateway's. Closing a form mid-transfer aborts, so the host leaves transfer mode. CUT needs
  24x80; DFT works at any size, and a DFT-capable host picks it because DDM is advertised by
  default (`-ddm off` forces CUT). The gap: when the host refuses before any transfer frame
  (TSO's `IND$FILE` exiting `RC=12`, MECAFF's `IND$FILE requires a MECAFF connected 3270
  terminal`), we still wait out the 30 s start timeout, as x3270 does. The failure then says
  x3270's `transfer did not start within 30s` and quotes the rows the host changed since the
  command, up to five, so the host's own reason is in the message
  (`frontend/src/transferStart.ts`, shared by the CLI and the other front ends). `press Attn or
  Clear` leads only while the keyboard is still locked. Nothing matches `RC=` or ends the wait
  early, because TSO's refusal screen has never been captured. Live witnesses for every front
  end: *Verification*.
- **The GUI is a first slice, not a finished app.** `packages/gui` renders live 3270
  screens from both Hercules systems and takes typed input (see *Verification*). It has a menu
  bar, a preferences store, a Connect dialog at a launch with no host and `File` → `Connect…` once
  disconnected, and a host list (*Host list*); a launch given a host still takes it, and every flag, from the
  command line, exactly as the TUI does. Packaging exists: npm and native
  installers, with signing status under *Installing*.
- **The web gateway is a first slice too, and shares fewer flags.** It renders live screens
  from both Hercules systems and takes typed input (see *Verification*), but it has **no connect
  dialog, no menu bar of its own and no preferences**: its controls are overlays (the keypad, the
  keyboard, the transfer form and the `Alt-M` model picker), plus the browser's own Edit menu for
  copy. It also does **not** accept `--terminal-type` or `-tn3270e`, and of the host argument it honors only `host:port` —
  an LU list and `N:` are refused by name rather than ignored. A screen taller than the browser
  viewport **scrolls**; it does not reflow, and it will not scale fractionally, because integer
  scaling is a design rule. There is no session list or admin view: sessions are addressed only
  by the id the browser keeps in `sessionStorage`.
- **No Programmed Symbols and no graphics.** `XA.CHARSET` (`0x43`) is parsed and dropped, so a
  character set an SA or SFE order names is ignored, the APL set (`F1`) included:
  only a Graphic Escape draws APL (see *Using the GUI*). Nothing types APL either: no `-apl` and
  no APL keymap. The
  plan is Programmed Symbols first, tested with our own `gif2ps`, then GOCA, tested against a
  GDDM-licensed host the author has found (*Staging*, items 19-21). `Cell` is already a tagged
  variant so that a renderer dispatches on `kind` rather than assuming a font lookup; that
  variant exists for nothing but PS.
- **Printing and screen saving are text and HTML only; the GUI prints through the system dialog
  alone.** File → Print Screen… and Save Screen Contents… (see *Using the GUI*), and the CLI's
  `PrintText()`/`ScreenTrace()` (see *Using the CLI*), cover x3270's `PrintText()` and its Save
  Screen Contents dialog — but not all of either. **No RTF**: both refuse it by name,
  `PrintText(): RTF is not supported; use html`. **No printer target in the GUI**: Save Screen
  Contents writes a file only; the CLI's `ScreenTrace()` can still stream to a printer command.
  **No `PrintWindow()`** (x3270's `Alt-B`, a bitmap of the window piped to a command) and no
  `printTextFont`/`printTextSize` (RTF page layout, with nothing left to apply to now RTF is
  refused). **No `printTextScreensPerPage`** either, which is not RTF-only: it sets how many
  screens accumulate between form feeds in a TEXT printer trace (x3270's `fps->spp`,
  `Common/fprint_screen.c:519`, gated on `FPS_FF_SEP`, which `Common/screentrace.c:363` sets only
  for a `ScreenTrace` printer target) -- our `ScreenTraceWriter`'s `formfeed` separator writes one
  per screen unconditionally, a gap of that path, not of RTF. x3270's `Alt-P` is not our chord
  either: the GUI's Print Screen is `Cmd-P`/`Ctrl-Shift-P` (*Using the GUI*).
- **No printer sessions.** There is no printer-LU session and no SCS decoder, and the TN3270E
  printer functions (SCS-CTL-CODES, DATA-STREAM-CTL) are never requested. *Staging*, item 18.
- **MF orders are parsed, counted and not applied.** Modify Field would alter an
  existing field's attributes in place. TK5's ISPF sends **zero** of them, measured, so
  deferring it has cost nothing so far; `modifyFieldIgnored` in the parse result is how
  you find out if that changes.
- **A model or oversize change applies at the next connect, never to the live screen.** The GUI's
  Model menu, the browser's `Alt-M` picker and the CLI's `Set()` all refuse while connected or
  connecting (see *Oversize*). The menus offer only fixed choices: a new size is a new `-oversize`
  (or `Set(oversize,...)` in the CLI). The TUI has no chooser for a running session; it changes
  size by being resized and reconnected, and its model by `-model` or, when started with no host,
  the connect prompt's `Model` question. VM/370 honors an oversize live; TSO, a
  modern host, and a menu or picker choice renegotiating against a live host are still owed
  (`docs/live-testing.md`).
- **The TUI's mouse only moves the cursor.** Selection is the terminal's own, so there is no
  double or triple click, and `Ctrl-K`'s special-keys list is the keyboard substitute for the
  canvas front ends' clickable keypad, not a step towards one.

The TUI has three limits worth knowing before you run it:

- **It needs at least 24 rows and 80 columns**, and refuses smaller rather than drawing
  a misleading partial screen. At exactly 24 rows it drops the status line and keeps the
  screen, which is what c3270 does. Given more room it centers the screen and draws a
  border.
- **Its cursor color is best-effort.** OSC 12 is not universally implemented, so the
  shape is set via DECSCUSR as well; a terminal that ignores both still shows its own
  cursor.
- **The special-keys list's "terminal too small" refusal cannot be provoked**, and is documented
  that way rather than claimed as tested behavior. The 24x80 floor above already refuses any
  smaller terminal before a session runs, and the smallest 3270 screen *is* 24x80 — so every
  terminal that can reach the list comfortably clears its 12x29 minimum. The check is a floor for
  a caller that hands the list a sub-window, not something an operator can hit.

## Verification

`npm test` and `npm run typecheck` are the fast gate; the interesting checks are the
ones against real systems, because most of the defects this project has found were only
visible there.

CI (`.github/workflows/package.yml`) runs on pushes to `main` and `packaging`, release tags, pull requests and manual dispatch.
Every leg runs `npm run build`, `npm run typecheck`, vitest and `install-smoke.mjs`.
`ubuntu-latest` and the Node 20.19 leg run `pty-smoke.py` in all three modes. `ubuntu-latest` runs
the GUI harnesses `shot keys clicks select paste transfer connect seam-errors font-ladder print`, each on `dist/` and on
the bundled app (`TN3270_GUI_MAIN=app`). Every leg that builds installers runs `package-smoke.mjs`
on them. `verify-signatures.mjs` runs on macOS (`signed` on a release, `unsigned` otherwise) and on
Windows (always `unsigned`). `store-probe.mjs` runs on macOS and Windows (`docs/releasing.md`,
*Store probe*). The `browser-*.mjs` harnesses, `drive-e.py`, `drive-playback.py` and every
live-host row below are run by hand, not in CI.

| check | result |
|---|---|
| `npm test` | **pass** — run it for the current count; the figure is not kept here because it went stale within days |
| `npm run typecheck`, `npm run build` | **pass** — silent |
| conformance vs a real x3270 capture | **pass** — 5 of 6 inbound records byte-identical, the sixth differing by design |
| `pty-smoke.py` (no host needed) | **pass** — 20/20 (2026-12-23), including that ECHO is restored after exit: 15 in the main run, among them a synthetic SGR click moving the cursor (read back from the fake host's Read Modified after Enter) and mouse reporting turned off before the alternate screen is left; 5 in a `-nomouse` sub-run, which also checks that the client drew the host's screen, so that "never enabled mouse reporting" is not the silence of a client that never started |
| `pty-smoke.py --oversize-auto` | **pass** — 7/7 (2026-11-04): in a 41x100 pty the host is told `IBM-DYNAMIC`, an Erase/Write Alternate puts the OIA on row 41, so 40 rows by 100 columns was measured, and a resize to 51x132 says `applies at the next reconnect` naming 50 rows by 132 columns. Mutation-checked (measuring 2 rows or 0 rows short fails it). The Query Reply is NOT read here (its fake host sends no Read Partition), and no reconnect is driven |
| `pty-smoke.py --prompt` | **runs in CI** — the TUI started with no arguments at a real pty: a TLS answer against a plaintext host fails in the prompt's own words and the retry without TLS connects; `Ctrl-C` at the first question and during a connect both exit 1; ECHO is restored after every sub-run |
| oversize Query Reply vs real s3270 4.5 | **pass, NOT a live host** — with `-oversize 160x62` both ask for `IBM-DYNAMIC`, and the Usable Area and Implicit Partition bytes are identical (`e-server.py --query`) |
| `browser-shot.mjs` — served page vs the GUI's own goldens | **pass** — **2 of 2** (2026-12-01), each pixel-identical against the GUI's own golden, which is what says the renderer is shared and not merely similar. Each case gets a gateway of its own: the plain screen, and a gateway started with `-efont 3270-20` against `synthetic-ispf-font-3270-20`, which says the gateway's font flag reaches the page. (It was 2 cases until 2026-10-06, when the keypad case went because the keypad became HTML and a window of system-font controls is not a pixel the canvas owns, and then a single case until 2026-12-01) |
| `browser-keys.mjs` — real chords through a real browser | **pass** — 14 chords, 10 actions in order over a WebSocket, **4** asserted absences (`Ctrl+K`, `Alt+M`, `Ctrl+Z`, `F13`) — `Ctrl+K` and `Alt+M` because the keypad toggle and the model picker are intercepted client-side and never reach the gateway (measured 2026-11-05) |
| `keys.mjs` — real Chromium key events in Electron | **pass** — 25 chords, 23 actions in order, 2 asserted absences (`Ctrl+Z`, `F13`), and **2 Model menu popups**, one per `Alt+M` (measured 2026-11-05). One `Alt+M` is on the canvas and one in the keyboard window with its own liveness probe, since `forwardKeys` forwards `geometryMenu` unfiltered and `applyAction` throws on it. **Four of those steps go to a CHILD window** (`kbd:` steps, 2026-10-27): before them no harness here could deliver a keystroke to the keypad or keyboard window at all, which is exactly why a `Ctrl-Shift-C` pressed there froze the main process with the whole suite green — `forwardKeys` forwards any action unfiltered and those windows load their own boot files, not `renderer.js`. Each pair is a chord plus an `attn` LIVENESS PROBE, because a frozen client and a correctly dropped chord both produce no action line. It carries `Ctrl+T`, which **this list exists to have caught and did not**: the chord was dead until 2026-10-01 while the `Xfer` keypad button worked. `Ctrl+B` joined 2026-10-23 for the same reason — it is the GUI's only witness for the keyboard chord, the web's being `browser-clicks.mjs` |
| `transfer.mjs` — the GUI's transfer window under Xvfb | **pass** — **11 of 11 checks**: the window opens, the form draws its 7 applicable rows, a local path and a host file reach the model, submit is refused with `not in 3270 mode`, **the form still takes an edit after that refusal** — the 10th, added 2026-10-01 because a form frozen by a mis-ordered IPC completion passed all nine others; the 11th, added 2026-12-17, that in ascii mode `Remap characters` is a checked checkbox a real click unchecks (form state, since this window cannot see the keywords sent) — every step was understood, no load failure, no renderer throw, and the client exits on its own. Replay mode with the **native dialog stubbed** — a real modal under Xvfb has nobody to click it and would stall rather than fail. **This is not a live-host check and must not be read as one** |
| `clicks.mjs` — real mouse events at real keypad buttons | **pass** — 9 buttons clicked by label in the GUI's keypad window, 10 actions in order (the `Ctrl-K` toggle plus one per button). No unit test reaches the HTML button's click handler and its IPC hop. The mutation once recorded for this row (a dead canvas `mousedown` listener, 2026-09-16) was measured on the canvas keypad deleted on 2026-10-06 and has not been re-measured on the HTML one |
| `select.mjs` — a real drag and real clicks on the GUI canvas | **runs in CI; 4/4 selection cases and 10/10 click cases (2026-12-23), and 16/16 selection-extras cases (2026-12-28)** — a real `mouseDown`/`mouseMove`/`mouseUp` through Chromium, the renderer's `cellAt`, the IPC hop and `clipboard.writeText`, then the OS clipboard read back and compared with the exact expected text of a replayed screen. Making the `mousedown` selection branch return early leaves build, typecheck and vitest clean and fails only here. The click cases: a double click copies the word and a triple click the row, a double click in a hidden field copies nothing, a frame arriving mid-press does not lose the click, `-cc 61-62:48` makes `===>` one word, and, against a fake host (a replay is never in 3270 mode), click 1 moves the cursor, read from the host's Read Modified after Enter. Four more against the same kind of host are the light pen's: a Ctrl-Shift press on a space designator sends exactly the Select record, one on `&` sends Enter with the field, one on `?` toggles it to `>` and sends nothing until the Enter after it carries the field, and a plain click on the same cell, the control, sends nothing. On Linux PRIMARY is read back too, for the drags as well as the clicks, BEFORE the copy, since Electron's copy also writes PRIMARY. The selection-extras cases (piece C2) drive a right press, Shift+Right with and without a selection, Select All and Unselect by chord and by Edit menu, Cut by chord and by menu (on a replay it copies and refuses with `copied, not cut: not connected`, drawn amber after the frame; against a fake host it copies, blanks the field and sets its MDT), and a double click on a URL with Select URL off, on (`-selecturl`, the open recorded by a test seam instead of made), and on over a hidden field, which opens nothing. Two more read the geometry notices amber on the OIA row after a View → Font frame: the startup `-model 3278-2-E` notice, and Model → 3278-4 under `-oversize auto`'s reset notice; routing either back to the full-screen message fails its case |
| `paste.mjs` — middle-click, Shift-Insert, Edit → Paste and `Ctrl-Shift-V` on the GUI canvas | **runs in CI; 8 cases (2026-12-27)** — against a fake host's paste screen, with PRIMARY and the clipboard holding different two-line texts: a real middle press, an Alt-middle press (`-nomargin`), Shift-Insert (the OIA insert indicator stays off), Edit → Paste with overlay on and under `-nooverlaypaste`, the same pair through `Ctrl-Shift-V` with the macOS chord stated by `TN3270_GUI_CHORD_PLATFORM=darwin`, and `Ctrl-Shift-V` unclaimed on the runner's own platform, where Edit → Paste's accelerator pastes it once. Each case judges the host's records against s3270's for the same text, and a record from the wrong selection is named. Mutations: reading the clipboard instead of PRIMARY on Linux fails the press, Alt and Shift-Insert cases; claiming `Ctrl-Shift-V` off macOS fails the unclaimed case (the claim cancels the accelerator), dropping main's macOS route fails the macOS case, and not cancelling the keystroke there doubles the paste (2026-12-27) |
| `connect.mjs` — the GUI's Connect dialog, at startup and from a running window | **runs in CI; 30/30 (2026-12-28)** — 7 cases at a launch with no host, 6 driving File → Disconnect, Connect… and Recent, and 17 seeding an `ibm_hosts` (*Host list*: menu entries, a nested entry, an alias typed against the TLS box, a saved `cafile` with a plaintext entry, `-noother`, an unreadable `-hostsfile`, the bad-lines summary, the login notice from the File menu and from both dialogs, a stale recent, an `L:` entry at a plaintext server from the startup dialog, a File-menu entry, Recent and the running dialog, and, twice, a plaintext entry — positional and from the File menu — leaving File → Connect…'s TLS box ticked and a typed host connecting with TLS), the first 13 cases including canceling an attempt in flight (to `10.255.255.1`, which must not answer; a runner whose network refuses it at once would fail those cases) in both modes. The form is filled through the DOM and submitted with the page's own button; servers are throwaway, and a plaintext case passes only on `IAC WILL TERMINAL-TYPE` coming back, which a TLS client cannot send, and a TLS case only on the client's first bytes being a TLS record header (`16 03`). Each launch gets a throwaway userData and `recent-hosts.json` is checked. Every Electron PID it started is asserted gone afterwards |
| `seam-errors.mjs` — a test seam whose file cannot be read or written | **runs in CI** (added 2026-11-12) — each case must exit non-zero, within a time bound, with one stderr line naming the path and the error code. It guards the CI failure where an unreadable `TN3270_GUI_REPLAY` trace left the sandboxed client hanging until the job killed it |
| `print.mjs` — File → Print Screen and Save Screen Contents (once and continuously), against a fake host, a replay and two loss paths | **runs in CI; 8 of 8 (2026-12-30)** — real `menu:` clicks (`-model 3278-2-E`, as `paste.mjs` and `seam-errors.mjs`): Save Screen Contents once as text and as HTML (typed into first, so each proves it captured the CURRENT screen), once more over a host that replaces the screen mid-run (expects ONLY the replacement, proving the capture is fresh and not stale), Print Screen captured in seam mode, Print Screen through the real `Ctrl+Shift+P` menu accelerator with the page claiming nothing for it (asserting exactly one `print: captured` and no `keys: clicked menu` line, with a hand-run control: renaming the accelerator to `Ctrl+Shift+F12` fails only this case), and Save Screen Contents once over a REPLAYED trace (`vm370-logon-logoff.trace`) matching Task 10's own golden byte for byte — the spec's other half, "over a replay and a fake host". **Two cases, for the two ways `Screen` notices a loss:** Save Screen Contents Continuously across a second Erase/Write (`clear(true)`'s own record) and across a plain Write that overwrites `HELLO` with `WRITE` in place without erasing (`checkLoss`'s per-cell record) — each trace file holds the screen replaced (with what was typed), a row of 80 `=`, then the screen showing when the save was stopped. Mutation-measured: making `Screen.clear`'s `snap` argument inert fails only the Erase/Write case, with its trace holding ONE screen (`SCREEN TWO`, the one showing at stop — no loss ever fires from `clear`); making `checkLoss` never fire fails only the plain-Write case the same way (one screen, `WRITE TN3270`); neither touches the other six cases, which never go through `onScreenLost`. Print Screen's real print path (`printBackground`, the system dialog) is not exercised under Xvfb |
| `browser-clicks.mjs` — the served page's clicks, keyboard layout and transfer form | **pass, 46 of 46 phase-two checks (2026-12-28)** — `picker` and `pickerClosed` had failed on `main` since the 3279 models (`7973740`) because they expected 10 geometry radios and `3278-2-E` checked; both now derive the count and the default from core's `KNOWN_MODELS` and `TERMINAL_TYPE` — 9 keypad buttons in one ordered sequence read back off the gateway's own action log, plus **46** phase-two checks (20 of 20 measured 2026-11-05; twenty-six added since: three on the transfer form 2026-11-12, one 2026-11-13, `remap` 2026-12-17, three on clicks 2026-12-23, two on the light pen the same day, three on paste 2026-12-24 and thirteen for piece C2 2026-12-27): **two on the `Alt-M` model picker** (`picker`: it opens with the current model checked and closes the keypad, `Alt+M` shuts it, a click sends `setGeometry` and the gateway's reply checks the new model, an arrow key moves focus and sends nothing, `Enter` applies, `Alt+M` closes it with a radio focused, and its Disconnect button sits first, disabled on a never-connected replay session; `pickerClosed`, last: the gateway closes the socket under the open picker, which then says so and disables everything), twelve on the transfer form, **four on the keyboard**, **seven on copy and paste**, and **three on clicks**: `webDoubleClickWord` and `webTripleClickLine` copy the word and the row the gateway resolved, with the real chord, over a sentinel, and `webClickMovesCursor`, against a fake host because a replay is never in 3270 mode, reads the cursor a click put in the host's Read Modified after a real Enter; and **two on the light pen**, each against a fresh fake host: `webLightpen`, a real Ctrl-Shift press whose gateway line is `lightpen at (2,1): sent select`, with no click line, and whose host receives exactly `7e c7 61 11 c2 61`, and `webCursorSelectKeypad`, a click to the field and then the keypad overlay's `CrSel`, clicked by label, sending s3270's own `7e c2 61 11 c2 61`; and **three on paste**: `webShiftInsert` and `webMiddleClick`, a real Shift+Insert and a real middle press and release, each not claimed by the page (no `insertSelection` frame sent, none logged) and each pasting through the browser's own `paste` event, and `webOverlayPaste`, a fresh replay gateway per mode, where the defaults paint `paste stopped: reached the last row after 23 of 25 characters` and `-nooverlaypaste` paints nothing. **Thirteen for piece C2 (2026-12-27; the mutation notes record a 43 of 43 baseline, before the last three)**: `webCutNotice` and `webCutAfterCopyFailed` (the status-line notice, amber on the OIA row after the frame behind it, and a Cut's notice replacing a refused copy's), `webRightExtend` (a right press and a right drag, every `contextmenu` default-prevented), `webShiftArrow`, `webSelectAll`, `webEscape`, `webEscapeUnclaimed` (Escape with nothing selected is not prevented), `webCut` (the real OS clipboard over a sentinel), `webCutEmpty` (a Cut over a hidden field copies `""` and still reaches the gateway), `webCutStaleNotice` (a confirmed Cut takes down an older notice while its cut is in flight), `webSelectAllMidDrag` (Select All during a held drag survives the drag's release), and `webSelectUrlOff` and `webSelectUrl`, over a recording stub of `window.open`. Electron's real `window.open` opened a window after the gateway's round trip, but so did a control with no gesture, so this says nothing about a real browser's popup blocker. The copy one drives the REAL `Ctrl-Shift-C` through Chromium's input pipeline rather than calling the page's copy global, so it covers the BINDING as well as the path behind it, and it asserts the real OS clipboard over a sentinel — then presses the chord a SECOND time over a fresh sentinel to prove the selection SURVIVED, which is the only end-to-end witness that a copy does not destroy the rectangle it just sent. Since 2026-11-03 it and `webNativeCopy` (the browser's own copy command) witness the text prefetched at drag end, with no copy frame sent, and `webCopyFallback` holds the prefetch back to witness the older asynchronous path, which a correct run otherwise never reaches; `webCopyRetry` makes that path's write fail, reads its `copy failed` notice in amber on the OIA row over a screen whose pixels are unchanged (since 2026-12-28; it blacked the screen out before), then proves a second press on the same selection copies once the prefetch answers. `webSingleCell` drags inside ONE cell and copies that one character, and `webClickNoCopy` proves a click that moved under 4 px copies nothing. Mutation-measured (2026-10-27): an arm that copies and then clears passed every one of the then 2614 unit tests and the built-artifact ordering pin, and fails only here. One of those four is the keyboard's **ten measured layout properties** over a resized real browser: 118 caps drawn, side-by-side at 1400px and reflowed below at 520px, the special bar left of the main block, the arrow cluster's diamond (up and down sharing a column), the centered PF strip, numpad column alignment, the main block a true rectangle (five equal row right edges) with `Z` centered between `A` and `S`, the Return a plain two-row rectangle with an oversized gap and nothing painted into it, and **no cap clipped**. Every one of those exists because the user found the defect on a screenshot and vitest, having no layout engine, could not see it. **The other three are FUNCTIONAL, added 2026-10-23, and the ten above measured NOT ONE ACTION before them** — proved by mutation, since making every cap dead left all ten green at 8/8. `keyboardCaps` clicks one cap from EVERY region (PF3, Enter, Cursor up, `7`, Attention) and compares the **full action object**, not just its kind — an off-by-one `n` on the PF row keeps every label right and would pass a kind-only check; `keyboardInert` asserts an inert cap (`Caps Lock`) sends nothing at all; `keyboardShift` arms the one-shot, gets `@`, and gets a plain `2` on the next click, because a latch bug in exactly that logic reached the user with every unit test green. **Each cap is asserted on TWO independent witnesses** — what the page sent over the socket and the gateway's own `--log-actions` output after decoding — because a mutation renaming the IPC frame kind in `bridgecore.ts` satisfied the browser-side probe for all five caps and was caught **only** by the gateway's log |
| `browser-lan-copy.mjs` — copy at a plain-`http` LAN address | **pass** — **2 of 2** (measured 2026-11-03): the page is loaded at the machine's own LAN address, where `isSecureContext` is false and there is no `navigator.clipboard`, and a drag then `Ctrl+Shift+C`, and a drag then Meta+C with the `copy` command, each put the text on the OS clipboard, read back from a separate Electron. Chromium only; Firefox and Safari there are a live-pass item. With no LAN IPv4 it exits 77, **SKIPPED, which is not a pass** |
| web gateway vs VM/370, live | **pass** — 42 of 43 rows agree with the CLI; the 43rd is the cursor, at exactly 9x3 ink pixels |
| web gateway vs MVS 3.8j TK5, live | **pass** — 24 of 24 rows agree |
| web gateway reattachment, live | **pass** — same session returned inside the grace window, a new one after it |
| TUI vs MVS 3.8j TK5, live | **pass** — ISPF menu, tutorial paged, clean `LOGOFF` |
| TUI vs VM/370, live | **pass** — CMS answers `QUERY DISK A`, CP reports `LOGOFF AT` |
| `IND$FILE` both hosts, both directions | **pass** — binary round-trips byte-identically. **From the CLI**; the TUI's form drives the same `CutTransfer` and the same command builder, and has its own live row below |
| the TUI's `Ctrl-T` transfer form vs VM/CMS, live | **pass — 2026-09-23** — 29 of 29 steps, both directions, a 249-byte binary **round-tripping byte-identically**, and CMS's own `LISTFILE` confirming the file the form wrote (`V 80`, 4 records). The form renders opaquely over a live screen and `Recfm` correctly appears on the send and not the receive. **The run found a real defect no unit test could: the 24x80 refusal was 109 characters against a 54-column status line and lost every word of its remedy** |
| the same form vs MVS/TSO, live | **pass — 2026-09-24** — 26 of 26 steps, both directions, the same binary **round-tripping byte-identically**, and TSO's own `LISTDS` reporting `VB 1024 BLKSIZE 1028 PS`. Exercises the other dialect (`RECFM(V) LRECL(1024)` parenthesised) and **both TSO quoting conventions in one session** — unquoted on the send, so TSO prepends the userid, quoted on the receive. `Blksize` is drawn here and was absent on VM, which is the applicability rule checked against two real hosts rather than a fixture. Both TSO quoting conventions in one session |
| the GUI transfer window vs VM/CMS and MVS/TSO, live | **pass — 2026-10-02** — `packages/gui/scripts/live-transfer.py`, both directions, 249 bytes byte-identical on each host: CUT on VM (8 of 8 checks), DFT on TSO (9 of 9). Driven by hand against TSO again on 2026-10-27. `docs/live-testing.md`, *The GUI transfer window* |
| the browser transfer overlay vs VM/CMS, live | **pass — 2026-10-22, by hand** — Firefox on a different machine from the gateway, through a reverse proxy, both directions, 249 bytes byte-identical. CUT only: TSO/DFT has not been driven from a browser. No harness can do this one, because a `DrawCell` carries a glyph index and no character |
| `Lrecl` with `Recfm=V` on CMS | **pass — 2026-09-24** — three cases in one session: `RECFM V LRECL 80` and `RECFM V` alone both store `V 80`, while `RECFM F LRECL 80` stores `F 80`. **The third case is what makes the first two evidence**, since without it "the two V cases match" cannot distinguish a host ignoring the keyword from a client never sending it. The 1000-byte payload was deliberately not a multiple of 80 |
| mid-flight cancellation vs VM/CMS, live | **pass — 2026-09-24** — canceling a 200KB upload at **17641 of 204800 bytes** made MECAFF's `IND$FILE` answer `>> TRANS99 - Protocol error` and return CMS to `Ready;`: **the host left transfer mode**, which is the whole purpose of aborting rather than abandoning. The final count was 24261, not 204800, which is what proves it was mid-flight rather than before the first frame or after the last. **An aborted upload leaves a PARTIAL file on the host** — correct, since the host wrote what it received |
| the same, vs MVS/TSO, live | **pass — 2026-09-24** — canceled at **15430 of 204800**, final count 23162, and TSO returned to `READY`. **The observable differs and the difference is instructive**: MECAFF announces `>> TRANS99 - Protocol error`, while Rayborn's FFTP says **nothing at all** and simply ends. So *"the host printed an error"* is not the test — *"the next command is obeyed"* is, which both `ERASE`/`DELETE` show. A partial file is left on both |
| TLS vs both hosts, live | **pass** — verified chain via `-cafile` through the in-repo proxy; default TLS at a plaintext host fails in 10 s naming `-insecure` rather than hanging |
| model 4 (43×80) vs VM/370, live | **pass** — host sends `f5` (Erase/Write, 24×80) then `7e` (Erase/Write **Alternate**, 43×80); 41 fields, no program checks |
| GUI vs VM/370 and MVS 3.8j, live | **pass** — renders both; ink compared row-by-row against the CLI's own view of the same host (42/43 and 24/24, the one difference being the cursor); typed input proved end to end through real key events |
| GUI screenshot goldens under Xvfb | **pass** — **12 of 12** (2026-12-01) from replayed synthetic traces, reproducible across consecutive runs; raw-bitmap hash, not the PNG. The cases are the default scheme and the `green` scheme, each of the seven fonts at 1x (`synthetic-ispf-font-<name>`), and APL written behind Graphic Escapes in `3270`, in `3270gt16` and in `3270gt24`, the last two borrowing it (`synthetic-apl-font-*`; `goldens.test.ts` also checks three of their cells pixel by pixel against the BDFs). Each case states the capture size it must produce, and a capture of fewer than 2 colors is refused as blank. (This row has been out of date in both directions: it said "1 case" while there were three, then "3 of 3" after the keypad case was **deleted** on 2026-10-06 — the keypad became HTML controls, and a capture of system fonts is not a pixel the canvas owns — and it held two cases until 2026-12-01) |
| `font-ladder.mjs` — Bigger, Smaller and View → Font under Xvfb | **pass, 5 of 5, in CI's harness list** (2026-12-01) — the View menu driven through the keys seam's `menu:` steps on replayed traces, each step's `view: font=… scale=… content=…` line checked against the 1280x1024 ladder, so a step that kept the old font or the old cell size fails, and three screens photographed after a switch and compared with the golden of the font switched to, one of them APL in `3270gt24` drawn through Graphic Escape cells; and a fifth case with Save Changed Options' notice up, where Bigger, a Font radio and Snap are each refused (`view-refused: a message is shown`, no `view:` line, the radio's check back on the font drawn), after Snap kept the chosen font, About named it and Save wrote it as `efont`. `docs/live-testing.md`, *Other fonts: Bigger, Smaller and View → Font, under Xvfb with a replayed trace* |
| Sys Req vs both hosts, live | **pass, classic path — 2026-09-21** — both predicted forms appeared, one per host: VM's unformatted screen sent the heading plus modified buffer data (`01 6c 61 02 / 11 5b 60`), TK5's formatted panel the heading alone, **no `f0` in either** and no ETX. **VM/370 acts on it** (`RUNNING` → `CP READ`, a second Read Partition, a repaint) where MVS ignores it. The TN3270E `IAC AO` path is still unwitnessed and unobtainable here. **The control run matters: a first attempt ended at 0.003s against the real run's 0.457s and would have credited Sys Req with a transition it could not have caused** |
| Dup vs MVS 3.8j TK5, live | **partial — 2026-09-21** — `0x1c` reached the host with the MDT set (an unmodified field is not transmitted at all) and TSO answered `INPUT NOT RECOGNIZED`, i.e. it read the field and rejected it. **The TAB half is NOT witnessed**: that panel has one unprotected field, where plain `Tab` does not move either — measured in the same session, not assumed |
| Field Mark, Newline vs both hosts, live | **pass — 2026-09-24** — each against a matched control. `docs/live-testing.md`, *Field Mark and Newline against VM/370 and TK5* |
| a keypad **button** vs a live host | **pass, one button — 2026-11-17** — the GUI's Sys Req button clicked against VM/370 and TK5 (`docs/live-testing.md`, *The four keys and reconnect*); inbound records identical to the CLI's. No other button, and no browser button, has been clicked at a host |
| TN3270E vs real s3270 + in-repo server | **pass, but NOT against a live host** — 10 configurations via `drive-e.py` (7 pre-existing plus 3 for BIND-IMAGE: a granted BIND-IMAGE followed by a size-code BIND, a granted BIND-IMAGE with no BIND — the only end-to-end exercise of the 5s timeout — and `-bind-image off` omitting the function from FUNCTIONS REQUEST). Our `DEVICE-TYPE REQUEST` is byte-identical to s3270's; `FUNCTIONS REQUEST` is now byte-identical too, BIND-IMAGE included |
| TN3270E vs **recorded sessions**, via x3270's `playback -b` | **pass — 10 of 10 traces**, host-free, by `drive-playback.py`. Replays ten recordings: five against other hosts (two commercial VTAM systems among them) and five against x3270's own test target (`Common/Test/target/target.py`) and asserts our replies byte for byte: `WILL TN3270E`, `DEVICE-TYPE REQUEST` with the right model, `FUNCTIONS REQUEST` including BIND-IMAGE, and the full backoff where the host answers `WONT`. Mutation-verified — corrupting the device type or reversing the DEVICE-TYPE operand order reddened all six original traces, and **that operand-order bug is one real s3270 accepts silently**. **Four of those six stop at FUNCTIONS** (a scripted keystroke this harness's short script never drives, or a BID reply we do not implement — see `docs/live-testing.md` for which reason applies to which trace), matching 3 blocks each. **Two get further, and both are new.** `sscp-lu-data.trc` reaches a **real BIND** — 4 blocks (3, 19, 11, 8 bytes), PLU name `IBM0SMAA` — giving BIND parsing its first witness from a recording rather than our own server (the recording is of x3270's test target). `wont-tn3270e.trc` reaches **5 blocks** (3, 19, 11, 3, 3): its host withdraws TN3270E with `WONT` rather than `DONT`, and since `e789b4f` we answer `WONT` and fall back to classic TN3270 as real s3270 does, so that trace is the witness for **that** fix. It stops on a `wrongTerminalName` color-digit divergence that is not our defect. **And since NEW-ENVIRON landed, FOUR MORE traces are drivable and each matches NINE blocks** — `devname_success.trc`, `devname_failure.trc`, `devname_change1.trc`, `devname_change2.trc` — further than every other case here, because option 39's per-request `DEVNAME` exchanges interleave with TN3270E's own steps. `devname_success.trc` was the trace this project originally wanted as its BIND witness and could not drive at all; it now reaches a real BIND with PLU `IBM0SMAJ`. **Mutation-verified to cover the iteration mechanism, not merely the negotiation:** disabling the device-name counter's increment reddens all four with values like `bar0` for `bar1` |
| TN3270E vs a real host (z/VM 4.4, `evievm.pubvm.org:23`), live | **PARTIAL, 2026-09-17 — and the refusal is the HOST's fault** — the host offers option 40 unprompted and sends `SEND DEVICE-TYPE` itself, then answers our request with `IAC DONT TN3270E`; **our backoff reached its logon screen, which is the first live witness for that path.** ~~With no s3270 available for comparison we cannot say which side is wrong.~~ **s3270 4.5ga6 was built here and refused identically in all four recorded device-type variants after a byte-identical request; the host sends no TN3270E subnegotiation at all where RFC 2355 §7.1.5 requires a `DEVICE-TYPE REJECT`. So our client is EXONERATED — and NOT verified:** the negotiation does not complete, so FUNCTIONS, responses and BIND remain untried against any host, and this host cannot try them |
| `PrintText()`, `ScreenTrace()` and the GUI's Print Screen / Save Screen Contents Continuously vs both hosts, live | **pass — 2026-12-31** — the CLI's `ScreenTrace(on,FILE)` against VM/370 recorded 7 screens (near-duplicates where CP rewrites `RUNNING`/`MORE...` on its own, x3270's per-write rule working as designed) and against TK5's ISPF recorded 5, one per panel; `PrintText(string)` and `PrintText(command,…)` agreed byte for byte on VM/370. The GUI, under Xvfb against VM/370, ran Save Screen Contents Continuously through a logon, a query and a held `MORE...` page (4 screens, the fifth at stop) and Print Screen captured the screen showing, not an earlier one. **Not witnessed: the real print dialog, Save as PDF, Cancel, the real save dialog and its default folder, and the checkbox's label**, all owed to the user's Mac. `docs/live-testing.md`, *15e piece A: PrintText, ScreenTrace and the GUI's Print Screen and Save Screen Contents against VM/370 and TK5* |

Both Hercules systems are IPLed by hand by the author; `docs/live-testing.md` is both
the runbook and the log of what was found doing it, including the failures. That last
part is deliberate — the write-ups record the author's own diagnostic mistakes,
and they are the most reusable thing in the file.

## License

MIT. See [LICENSE](LICENSE).

**Five fixture files are not ours and are redistributed under x3270's BSD-3-Clause license**:
`sscp-lu-data.trc` and the four `devname_*.trc` in `packages/fixtures/x3270/` are x3270's own test
traces, copied verbatim from suite3270-4.5, and its notice is reproduced in full in
[`packages/fixtures/x3270/LICENSE-x3270.md`](packages/fixtures/x3270/LICENSE-x3270.md). Everything
else in `packages/fixtures/` was made by this project (recordings by this client or by s3270 against
hosts the author runs, and synthetic traces) and is covered by the MIT license.

**The seven bitmap fonts are x3270's, not ours.** `packages/canvas/assets/*.bdf` (`3270`,
`3270gt8`, `3270-12`, `3270gt16`, `3270-20`, `3270gt24`, `3270gt32`) are copied byte for byte from
suite3270-4.5's `x3270/`, and each carries its own notice: BSD-3-Clause terms from Paul Mattes, with
Jeff Sparkes and GTRC on some; a permission notice from Paul Mattes on `3270-12.bdf`; and on
`3270-20.bdf`, which is Network Computing Devices' `10x20`, NCD's permission notice as well. Every
one is reproduced verbatim, under a line naming the files it covers, in
[`packages/canvas/assets/LICENSE-3270-font.txt`](packages/canvas/assets/LICENSE-3270-font.txt), and
`packages/canvas/test/fontLicense.test.ts` checks each BDF's notice against it. The file travels
with every copy of the atlases. The bake copies it into `@tn3270/canvas`'s `dist/`, which the npm
package ships, and the GUI bundle copies it into `app/`, which the `@tn3270/gui` package and the
installers ship. `bundleVerify.mjs` and `pack.mjs` refuse a bundle or tarball without it, and
`bake.test.ts` fails if the bake stops copying it.

**Characters the 3270 fonts lack (15c part 2) are drawn from two donor fonts, neither x3270's.**
`packages/canvas/assets/ter-u12n.bdf`, `ter-u14n.bdf`, `ter-u16n.bdf`, `ter-u20b.bdf`, `ter-u24b.bdf`
and `ter-u32n.bdf` are Terminus Font 4.49.1, unmodified, one per emulator font (`src/donors.ts`);
`3270-20` and `3270gt24` take the bold weight (`ter-u20b`/`ter-u24b`), the rest a normal weight.
`packages/canvas/assets/unifont-thai.bdf` is a generated Thai-block subset of GNU Unifont 18.0.02
(`tools/subset-unifont.mjs`), used for Thai's combining marks and consonants, which Terminus does
not have. Both are licensed under the SIL Open Font License, Version 1.1 — a different license
from every x3270 font notice above — reproduced in full, with their own notices, in the same
[`LICENSE-3270-font.txt`](packages/canvas/assets/LICENSE-3270-font.txt); Terminus Font declares the
Reserved Font Name "Terminus Font" (so a modified copy may not use that name), and Unifont's OFL
notice declares none.

**Some of the code is derived from x3270's, under its BSD-3-Clause license.** Four x3270 sources are
vendored unmodified, each beside a README naming its version and hash: `Common/unicode.c`,
`x3270/fb-x3270` and `Common/ft.c` in `packages/core/tools/x3270/`, and `display8.c` in
`packages/canvas/tools/x3270/`. Core's code-page tables come from `unicode.c`, with their menu order
from `fb-x3270`. Its `IND$FILE` remap tables come from `ft.c`. Frontend's `src/transfer.ts` is a
TypeScript port of `ft.c`'s keyword parser and command builder. Canvas's `uni2cg.ts` is generated
from `display8.c`. Each of those packages appends the notices to its own `LICENSE`. Canvas
appends `display8.c`'s to `LICENSE-3270-font.txt` instead, so it travels with the atlases. The GUI's
`app/` inlines core and frontend, so `packages/gui/LICENSE` carries both packages' notices, and the
bundle copies it to `app/LICENSE` for the installers. `codepagesLicense.test.ts` and
`fontLicense.test.ts` check each notice against its vendored source.

Each package's `license` field is an SPDX expression covering what that package ships:

| Package | `license` |
|---|---|
| `@tn3270/core`, `@tn3270/frontend` | `MIT AND BSD-3-Clause` |
| `@tn3270/canvas`, `@tn3270/gui` | `MIT AND BSD-3-Clause AND HPND AND LicenseRef-x3270-3270-12 AND OFL-1.1` |
| `@tn3270/node-files`, `@tn3270/cli`, `@tn3270/tui`, `@tn3270/web` | `MIT` |

`HPND` is NCD's notice on `3270-20.bdf`. `LicenseRef-x3270-3270-12` is `3270-12.bdf`'s notice. It has
HPND's permission clause but its own disclaimer, so it matches no SPDX identifier, including
`HPND-Pbmplus`. `OFL-1.1` covers Terminus and Unifont. Unifont is dual-licensed and used under its OFL
option. The last four packages depend on the others through npm, and each dependency carries its own
license.

The rest of the reference material this project was built against is **not** redistributed here:
IBM's GA23-0059 3270 Data Stream Programmer's Reference, the rest of x3270's source (Paul Mattes,
BSD-3-Clause), tnz/zti, and the host-side `IND$FILE` implementations.
