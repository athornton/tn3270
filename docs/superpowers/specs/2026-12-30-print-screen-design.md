# 15e piece A: print the screen, and save screen contents

**Status:** design approved by the user, 2026-12-30. Parity rows `print-text` and `screen-trace`
(`docs/parity/checklist.yaml`), both `missing` today.

## Decisions (the user's answers)

1. **Front ends: the GUI and the CLI.** The browser page is left out (the browser prints the page
   itself) and so is the TUI (c3270's PrintText is a niche beside the terminal's own scrollback
   and copy).
2. **The GUI prints through the system print dialog only.** No print command, so the store builds
   and the direct builds share one path; macOS's dialog also gives Save as PDF.
3. **Formats: text and HTML.** No RTF: the CLI refuses it by name.
4. **Continuous saving uses x3270's rule** (`Common/ctlr.c:1419`, `:2187`, `:2693-2700`,
   `:2741-2753`; `Common/screentrace.c:571-573`): each host write may record the screen once, as
   it stands, just before it first replaces a non-blank character; a clear of a screen with data
   records it; stopping records the screen then showing. Keystrokes and AIDs play no part. Output
   that only fills blank space is recorded later, complete, when it is erased or overwritten; a
   host that keeps rewriting a non-blank field records a screen per rewrite. (Re-decided
   2026-12-30: an earlier draft described an AID-primed rule, which is not what x3270 does.)
5. **The CLI takes s3270's `PrintText()` and `ScreenTrace()` grammar, minus RTF**, including a bare
   `PrintText()` piping to `lpr`.

## Rendering (`packages/frontend`)

Two pure functions over a screen snapshot, so the printed page, a saved file and the CLI's output
cannot disagree:

- **`screenToText(snapshot)`**: one line per row, trailing blanks trimmed; hidden fields, NULs and
  field attributes as spaces, by reusing the rules Copy uses today (`canvas/src/selection.ts`
  `extractText`; move the shared part down to `frontend` if `canvas` cannot be a dependency). No
  OIA, as x3270's PrintText has none.
- **`screenToHtml(snapshot, { title? })`**: a complete document, a monospace `<pre>` on black,
  each run of cells with the same foreground, background and highlighting one `<span>`, colors from
  our palette (`frontend/src/palette.ts`), text HTML-escaped. Same characters as the text form.
- **Separators in a continuous file:** text screens are separated by a row of `=` as wide as the
  screen, as x3270's are (`Common/fprint_screen.c:518-531`); a form feed is used only for a
  printer target (`Common/screentrace.c:363`). HTML is one document, one block per screen.
- **Options, for the CLI's PrintText:** `caption` is a first line (text) or a heading and the title
  (HTML), with `%T%` replaced by a timestamp, as x3270's is; `modi` puts modified fields in italics
  in HTML (`Common/fprint_screen.c`, `fa_ital = mi && FA_IS_MODIFIED(fa)`) and does nothing to
  text; `oia` adds the status line's text as a last line.

## Core (`packages/core`): `screenLost`

`Session` emits `screenLost` with a snapshot of the screen as it stands, by x3270's rule:

- **Per host write:** a 3270 Write, Erase/Write or Erase/Write Alternate is primed when it starts (`ctlr_write`, `Common/ctlr.c:1419`)
  and unprimed when it ends (:2187). While primed, the first order or data byte that would change
  a character cell whose current character is non-blank (not NUL, not space) emits once, before
  the change, and unprimes (`ctlr_add`, :2741-2753). (x3270 also primes the writes inside an
  Outbound 3270DS structured field, `Common/sf.c:585-606`; this client does not implement that
  structured field, or Erase/Reset, so there is nothing to prime.) A cell is changed when its character or
  character set differs; writing over a field attribute position records nothing (x3270 reads the
  old character as 0 there). A field attribute (SF, SFE) written over a non-blank character DOES
  record: `ctlr_add_fa` first stores a NUL through `ctlr_add` (:2803-2806). Setting extended
  attributes alone (SA) records nothing. An Erase/Write that also changes the screen size records
  before resizing, as `ctlr_erase` clears (:552) before it switches sizes.
- **Clears:** a screen with data that is about to be cleared emits, as `ctlr_clear(true)` does
  (:2693-2700): an Erase/Write or Erase/Write Alternate (`ctlr_erase`, :546-552; one write
  emits for the clear and not again for its data, because its data lands on cells just blanked), the Clear key
  (`Common/kybd.c:2894`), and an Erase All Unprotected or the Erase Input key on an UNFORMATTED
  screen (`Common/ctlr.c:1347`, `Common/kybd.c:3110`; on a formatted one they erase only the input
  fields and record nothing). NVT-mode clears record
  nothing. BIND and UNBIND emit too: both reach `ctlr_erase` the same as Erase/Write does
  (`Common/telnet.c:2559`, `:2762`), and `ctlr_erase` always runs `ctlr_clear(true)` regardless of
  its own argument. So does a geometry change that resizes the screen, matching x3270's own
  connect handler, `s3270_connect` (`Common/s3270.c:121-125`), which runs `ctlr_erase(true)`
  whenever a state change leaves the client `CONNECTED` -- a model change (`Common/model.c:404`)
  reaches the same `ctlr_erase(true)`. (Corrected 2026-12-31: an earlier draft of this spec said
  BIND, UNBIND and a geometry change emit nothing, which is not what x3270 does; see the review
  finding and `session.ts`'s `handleBind`/`handleUnbind`/`applyGeometry`.)
- **Nothing else emits:** not keystrokes, not AIDs, not a disconnect. A reconnect to the SAME
  model does not resize the screen (`applyGeometry`'s own comment explains why; legacy mode never
  resizes at all), so it emits nothing either -- a real, documented divergence from x3270, which
  erases (and would snap) on every connect regardless. Core writes no files. (The same event is
  the hook a later scrollback, milestone 15g, needs.)

## The trace writer (`packages/frontend`)

`ScreenTraceWriter({ format: 'text' | 'html', sink, separator })` subscribes to `screenLost`,
renders each screen, writes the separators, and on `stop()` records the screen then showing if it
has data (as turning x3270's trace off does, `Common/screentrace.c:571-573`), finishes the document (HTML's closing
tags) and closes the sink. The sink is an interface (`write(s)`, `close()`), so the GUI and the CLI
each supply a file or a pipe. A write failure stops the writer and reports the reason once.

## The GUI

- **File → Print Screen…**, `Cmd-P` on macOS and `Ctrl-Shift-P` elsewhere (both unbound in
  `canvas/src/keys.ts` today; the menu accelerator owns the chord, the page claims nothing). It
  loads `screenToHtml` of the current screen into a hidden window and calls
  `webContents.print()`, the system dialog. A canceled dialog or a failed print does nothing
  beyond a status-line notice for the failure. Backgrounds are printed (`printBackground: true`),
  so the page is the black one `screenToHtml` renders and reverse video survives; Save Screen
  Contents' text format is the plain-paper choice.
- **File → Save Screen Contents…** goes straight to the OS save dialog and writes the screen
  once. **File → Save Screen Contents Continuously…**, a checkbox, does the same and keeps
  recording. The format comes from the chosen name: `.html` or `.htm` (any case) is HTML, anything
  else text. The OS confirms a replace; a file chosen there is what the store sandboxes allow.
  (Decided 2026-12-30, replacing an earlier small Once/Continuously dialog.)
- **While continuous:** the checkbox is checked and reads
  `Save Screen Contents Continuously (to FILE)`; choosing it again stops and closes the file. Quit
  and window close also close it. A disconnect does not stop it, so a reconnect keeps appending.
  Not saved in options.
- **No printer target for continuous saving.**
- **Errors:** a write failure stops continuous saving with a status-line notice
  `screen save stopped: <reason>`, the reason also on stderr.

## The CLI

**`PrintText()`**, by s3270's parser (`Common/print_screen.c:255-391`): keywords in any order,
case-insensitive, until the first word that is not one; then at most one name.

- `file` and `command` end the keywords; the next word is the name. `string` returns the screen as
  the action's output (`data:` lines). With none of the three, the mode is `command`.
- `html` (or a file name ending `.html`/`.htm`) for HTML, else text. `rtf`, or a `.rtf` name, is
  refused: `PrintText(): RTF is not supported; use html`.
- `replace` and `append` (the default is APPEND, :241) need `file`: otherwise
  `PrintText(): file-related option(s) given when not printing to file`.
- `modi`, `oia`, `caption TEXT` as in Rendering; `secure` accepted with no effect (it gates a GUI
  dialog this client does not have); a name starting `@` has the `@` dropped, as s3270 does.
- A command name defaults to `lpr` (s3270's `printTextCommand`); `%E%` in it becomes the program
  name. The command runs under `sh -c` with the rendering on its stdin.
- s3270's errors, in its words: `contradictory option 'X'`, `missing caption parameter`,
  `extra argument with 'string'`, `extra arguments`, `missing filename`.
- `gdi`, `dialog`, `nodialog`, `wordpad`: refused with `PrintText(): X is for Windows only`. (On
  Unix s3270 takes them as a command name; refusing is the friendlier reading, and the one its
  ScreenTrace already gives.)
- An open failure is `PrintText(): NAME: reason` (`popup_an_errno(errno, AnPrintText "(): %s",
  name)`, print_screen.c:501). For a `command` target, `NAME` is the UNEXPANDED command (the
  argument, or the `lpr` default, as given) -- s3270's own asymmetry: the open call itself runs on
  the `%E%`-expanded string, but this message reads back the pre-expansion variable, apparently by
  omission rather than design. The file name has no such asymmetry to begin with: file names are
  never `%E%`-expanded.

**`ScreenTrace()`**, by s3270's keyword table (`Common/screentrace.c:651-694`, :725-850):

- No arguments: `Screen tracing is enabled, file: NAME.` (or `with print command: CMD.`) or
  `Screen tracing is disabled.` `info` is accepted and changes nothing here: in x3270 it sends the
  same reply to a pop-up instead of the action's output, and alone it STARTS a trace to the
  default file, as any call without `off` does (`Common/screentrace.c:725-850`).
- `on` (optional: any of the others implies it), `file` or `printer`, `text` or `html`, and a last
  word that is not a keyword is the name. Conflicting keywords are refused as s3270 does,
  `ScreenTrace(): Keyword conflict (A, B)`; anything else is `ScreenTrace(): Syntax error`.
- A file is opened for APPEND (`Common/screentrace.c:285`), type from `text`/`html` or the name's
  suffix, default text; with no name, x3270's default is `/tmp/x3scr.PID.txt` (or `.html`)
  (:443-466) -- this port's default is in the temp directory instead (`node:os`'s `tmpdir()`,
  which follows `TMPDIR` and is a per-user directory such as `/var/folders/…` on macOS, not
  hardcoded `/tmp`; `packages/node-files/src/print.ts`), named `x3scr.PID.txt`. x3270 finds that
  name by creating it `O_EXCL|O_CREAT`, mode 0600, and retrying with
  `-1`, `-2`... on `EEXIST` -- not a check-then-open race (`Common/util.c:566-594`, the `$UNIQUE`
  retry loop that `screentrace_default_file`'s own `do_subst` call runs); this port does the same,
  through `PrintIo.openFile`'s `'exclusive'` mode. The reply, and a bare `ScreenTrace()`, give the
  actual name chosen.
- An explicit file name's leading `~/` expands to the caller's home directory
  (`do_subst(DS_TILDE)`, screentrace.c:284) -- but ONLY that form. x3270's fuller tilde expansion
  (bare `~`, and `~user` for someone else's home directory) and its `$VAR`/`$UNIQUE` substitution
  of the same string are both NOT implemented here; an explicit name containing either is passed
  through literally. `PrintText()`'s file name is never substituted at all (print_screen.c calls
  no `do_subst` on it), so this applies to `ScreenTrace()` alone.
- `printer` streams text screens to the command (default `lpr`) as they are recorded, separated by
  form feeds, and closes its stdin at `off`. **A command that dies mid-trace is caught only when
  its sink's `close()` actually runs -- at `ScreenTrace(off)`, Quit, or end of input, never
  immediately**: `nodePrintIo`'s command sink drops a write once the child has exited rather than
  throwing (`node-files/src/print.ts`), so a screen recorded between the death and the next
  `close()` is silently lost from the trace, the same way a write into a closed pipe would be.
- Opening the file or command fails with `NAME: reason` (`popup_an_errno(errno, "%s", xtfn)`,
  screentrace.c:340-343) -- NO `ScreenTrace():` prefix, unlike `PrintText()`'s open failure above;
  `NAME` is the name as actually opened (tilde- and, for a printer, `%E%`-expanded). A failure
  writing the HTML head is `Screen trace start failed` (`popup_an_error`, screentrace.c:367-368),
  also prefix-free and with no name in it at all; this port appends `: reason` to that literal,
  a kept deviation, since the reason is the only clue a script gets for why its trace never
  started.
- Starting while on: `ScreenTrace(): Screen tracing is already enabled.` `off` records the current
  screen if it has data, closes, and answers `Screen tracing complete. Trace file is NAME.` or
  `Screen tracing to printer complete.`; `off` while off is ALWAYS `Screen tracing is already
  disabled.`, s3270's own wording with no prefix -- including right after a self-stop (below):
  s3270's own `screentrace_off` does not distinguish the two, since a self-stop has already
  toggled tracing off by the time anything calls `off` again.
- `rtf`: `ScreenTrace(): RTF is not supported; use html`. `gdi`, `dialog`, `nodialog`, `wordpad`:
  `ScreenTrace(): X is for Windows only`, s3270's own message.
- Quit and end of input stop a running trace as `off` does, with no reply to produce; a failure
  doing so is written to stderr instead (there is no command left to answer), and does not change
  the process's exit status -- s3270 ties no exit status to a failed print or trace either. This
  wait is UNBOUNDED, on purpose: a slow `lpr` is a legitimate reason for it to take a while, and
  there is no good timeout to pick for someone else's print queue, so a command that genuinely
  never exits will hang the CLI at Quit or end of input right along with it.
- A closed stdout (the CLI's own reply stream gone -- `| head -1`, say) stops a running trace the
  same way, but bounded: 2 s, then the process exits regardless of whether the sink has finished.
  Within that bound, this is the ordinary stop above, just raced against a timer. Past it, the
  process is about to exit anyway, so whatever a still-running command sink's child is doing is
  cut short rather than left to run unobserved after the CLI itself is gone: the child (and, since
  `sh -c cmd` can itself spawn a grandchild the signal would not otherwise reach, its whole process
  group, on Unix) is SIGTERMed. A close that finishes within the 2 s needs no kill at all.

A command that cannot start or exits non-zero fails the action with its exit status; a file write
that fails stops the trace itself, immediately, and the next BARE `ScreenTrace()` -- not `off`,
which always gives its own fixed wording above -- reply says why, once. A command dying mid-trace,
by contrast, is never caught that fast (the bullet above): only at the next `close()`.

## Testing

- **Renderers:** golden files from replayed fixture traces, text and HTML per screen, covering
  hidden fields, colors, highlighting, NULs and escaping.
- **`screenLost`:** unit tests for each rule (a write into blank cells emits nothing; a write over
  non-blank cells emits once however many it changes; rewriting a cell with the same character
  emits nothing; writing over a field attribute emits nothing; SF over a character emits once; a size-changing
  Erase/Write Alternate emits; Erase/Write, Clear and an
  unformatted EAU emit when the screen has data and not when it is empty; a formatted EAU emits
  nothing; keystrokes emit nothing), and a test over a real VM/370 recording asserting the screens
  come out in order.
- **CLI:** script tests for every keyword and refusal; the pipe against a fake command that
  records its stdin.
- **GUI:** a harness seam drives Save Screen Contents once and continuously over a replay and a
  fake host and reads the file back; the print path is tested up to `webContents.print` with a
  seam that captures the HTML instead of printing (Electron cannot print headless here).
- **Live:** VM/370 and TK5 at the end, and the user's macOS check of the real print dialog.
- **Docs:** the two parity rows, README key and menu lists, a changelog fragment.
