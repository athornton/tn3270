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
- **`caption` / `modi`** (CLI options): `caption` becomes the HTML title and a first text line;
  `modi` is accepted and has no effect on text or HTML, as in s3270.

## Core (`packages/core`): `screenLost`

`Session` emits `screenLost` with a snapshot of the screen as it stands, by x3270's rule:

- **Per host write:** a 3270 Write, Erase/Write or Erase/Write Alternate (whether a plain record
  or inside a Write Structured Field) is primed when it starts (`ctlr_write`, `Common/ctlr.c:1419`)
  and unprimed when it ends (:2187). While primed, the first order or data byte that would change
  a character cell whose current character is non-blank (not NUL, not space) emits once, before
  the change, and unprimes (`ctlr_add`, :2741-2753). A cell is changed when its character or
  character set differs; writing over a field attribute position records nothing (x3270 reads the
  old character as 0 there). Setting attributes alone records nothing.
- **Clears:** a screen with data that is about to be cleared emits, as `ctlr_clear(true)` does
  (:2693-2700): an Erase/Write or Erase/Write Alternate (`ctlr_erase`, :546-552, before the write
  is primed, so one write can emit for the clear and not again for its data), the Erase/Reset
  structured field (`Common/sf.c:352-356`), the Clear key
  (`Common/kybd.c:2894`), and an Erase All Unprotected on an UNFORMATTED screen (:1347; on a
  formatted one it erases only the input fields and records nothing). NVT-mode clears record
  nothing.
- **Nothing else emits:** not keystrokes, not AIDs, not a disconnect, not BIND, UNBIND or a
  geometry change. Core writes no files. (The same event is the hook a later scrollback,
  milestone 15g, needs.)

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
  beyond a status-line notice for the failure.
- **File → Save Screen Contents…** opens a small dialog: **Once** or **Continuously**, **Text** or
  **HTML**, and **Save…**, which opens the OS save dialog (the OS confirms a replace; a file chosen
  there is what the store sandboxes allow).
- **While continuous:** the menu item is checked and reads `Save Screen Contents (to FILE)`;
  choosing it again stops and closes the file. Quit and window close also close it. A disconnect
  does not stop it, so a reconnect keeps appending. Not saved in options.
- **No printer target for continuous saving.**
- **Errors:** a write failure stops continuous saving with a status-line notice
  `screen save stopped: <reason>`, the reason also on stderr.

## The CLI

- `PrintText(string)`: the text as the action's output.
- `PrintText(file, NAME)` with `text`|`html` (or chosen from a `.html`/`.htm` name), `replace`|
  `append` (default replace).
- `PrintText(command, CMD)`, and a bare `PrintText()`, pipe the text to the command (`lpr` by
  default, s3270's `printTextCommand`).
- `modi`, `caption TEXT`, `secure`, `nodialog` accepted as s3270 accepts them (`secure` and
  `nodialog` have no effect here).
- `ScreenTrace(on[, file], NAME[, text|html])`; `ScreenTrace(on, printer[, CMD])` collects the
  screens and pipes them, separated by form feeds, to the command at `off`; `ScreenTrace(off)`;
  `ScreenTrace()` and `ScreenTrace(info)` report the status. Starting while on is refused with
  s3270's message.
- Refused: `rtf` (`RTF is not supported; use html`); `gdi`, `dialog`, `wordpad` with s3270's
  "is for Windows only"; unknown keywords by name, as the CLI's other actions refuse them.
- A command that cannot start or exits non-zero fails the action with its exit status.

## Testing

- **Renderers:** golden files from replayed fixture traces, text and HTML per screen, covering
  hidden fields, colors, highlighting, NULs and escaping.
- **`screenLost`:** unit tests for each rule (a write into blank cells emits nothing; a write over
  non-blank cells emits once however many it changes; rewriting a cell with the same character
  emits nothing; writing over a field attribute emits nothing; Erase/Write, Clear and an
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
