# 15d piece A: mouse click semantics — design

2026-12-22. Roadmap 15d (README *Staging*), first of three pieces. Parity rows `move-cursor`
(missing), `select-copy` (partial) and `word-select-char-class` (missing). Decisions below are the
user's, made in the brainstorm of 2026-12-21/22. Each one names the alternative it was chosen over.

x3270 and c3270 citations are to suite3270 4.5 (`~/src/suite3270-4.5`).

## Decisions

1. **15d is three pieces, built in order A, B, C** (chosen over: designing A and B together). Each
   gets its own spec, plan and build.
   - **A, click semantics (this spec):** a click moves the cursor, a double-click selects a word, a
     triple-click a line, charClass, and PRIMARY on Linux.
   - **B, the light pen:** `cursor-select`, `mouse-light-pen`.
   - **C, selection extras:** `select-extend`, `cut`, `select-url`, `paste-modes`, and the
     middle-click paste that reads PRIMARY.
2. **The TUI is in scope, matching c3270** (chosen over: GUI and web only). A click moves the
   cursor there too; the terminal keeps its own selection, so no double- or triple-click.
3. **PRIMARY is written in A** (chosen over: in C). Writing it is one call where a selection is
   finished; reading it back (middle-click paste) stays with C.
4. **The renderer counts clicks and main resolves them** (chosen over: a per-cell word class in
   every frame; moving the whole x3270 state machine into main). See *Architecture*.
5. **The TUI's off switch is our own `-nomouse`.** c3270 has no such option: its switch is the
   `mouse` resource (default true, `Common/c3270/c3270.c:2206`, `:2394`), settable only by `-xrm`
   or a profile, and our checklist skipped `-xrm` on 2026-11-17.

## What x3270 and c3270 do

**x3270** (`x3270/select.c`, `SelectUp_xaction`). Clicks within `CLICK_INTERVAL`, 300 ms
(`select.c:134`), of the previous release count up; a fourth wraps to one.

- **Click 1** with no motion, in 3270 mode, saves `cursor_addr` and calls `cursor_move(baddr)`,
  unless that press only cleared a selection (`click_unselected`). `cursor_move` does not check the
  keyboard lock. With motion, the release takes the selection instead.
- **Click 2** restores the saved cursor if click 1 moved it, then `select_word(baddr)`.
- **Click 3** restores the same way, then `select_line(baddr)`: the whole row.
- **`select_word_x`** (`select.c:332`) scans left and right from the clicked cell while the
  character class is unchanged. It stops at the row's ends (it crosses a row only on `GR_WRAP`,
  which is NVT-only). A cell in a field whose attribute is `FA_IS_ZERO` (hidden) counts as an EBCDIC
  space. The class is `char_class[u]` for `u < 0x100` (the table at `select.c:176`) and `u` itself
  otherwise. Under `HAVE_START`, `select_word` tries a URL-class search first; that is selectUrl,
  piece C.
- **`reclass`** (`select.c:247`) parses `charClass`/`-cc` as `[low-]high:value[,...]`, each number
  at most 255, and pops up an error on a malformed string.

**c3270** (`c3270/screen.c:1745-1779`) asks ncurses for `BUTTON1_RELEASED` when `mouse` is on. A
release on a screen cell calls `cursor_move` (no 3270-mode check); a release on the menu row or the
status indicator does other things we do not copy.

## Architecture

### GUI and web (the shared canvas renderer)

The renderer has no characters: a frame is atlas glyph indices, and a hidden field draws as spaces
(`canvas/src/drawlist.ts`). The text, and the `hidden` attribute, live only in main (GUI) or the
gateway (web), where `extractText` already honors `hidden`. So word boundaries are found there.

- **Click counting stays in the renderer**, which owns the mouse. It moves out of `renderer.ts`
  into a small DOM-free module in `canvas/src` (the `tintCache.ts` pattern, so vitest can drive it
  with fake times). It tracks the click count, the 300 ms interval, whether the press moved past the
  existing drag threshold (`movedPastThreshold`), and whether the press only cleared a selection.
- **On release** without a drag, the renderer sends one new action over the existing `sendAction`
  channel: `{kind: 'click', row, col, clicks: 1 | 2 | 3, gen}`. A press that only cleared a
  selection sends nothing for click 1, as `click_unselected` does.
- **Main or the gateway resolves it** with one shared function in `frontend`, given the session
  and the action:
  - `clicks: 1` saves the cursor and moves it to `(row, col)`.
  - `clicks: 2 | 3` restores the saved cursor if the last click 1 moved it, then computes the word
    or line rectangle from the current screen.
- **The rectangle comes back** on a new optional push channel, `onSelect(fn: (rect, gen) => void)`,
  shaped like `onFlash`: optional on the bridge, so `renderer.ts` stays shared, implemented in both
  `preload.cts` and `web/src/bridgecore.ts`. The renderer then treats it exactly as a finished drag:
  it sets the selection, paints the highlight, and runs the existing prefetch (web) and the PRIMARY
  write (below).
- **PRIMARY.** When a drag or a word or line selection finishes, the renderer sends
  `{kind: 'selected', rect}`. On Linux the GUI's main runs `extractText` over the current screen
  and calls `clipboard.selection.writeText(text)`; it writes nothing for an empty result. Other
  platforms, and the gateway, accept the action and ignore it. (This spec first said
  `clipboard.writeText(text, 'selection')`, the older form; Electron 44's typings no longer have
  it, and `clipboard.selection`, Linux-only and `undefined` elsewhere, is what the code calls.)
- **`click` and `selected` join the kinds `applyAction` refuses** (`frontend/src/actions.ts`,
  beside `copy` and `paste`), so a front end that forgets either fails loudly.

### The word and line finders

A pure module in `frontend`:

- `charClassOf(u)`: x3270's default table for `u < 0x100`, ported value for value, quirks
  included (`»`, 0xBB, is class 178 as in the source); `u` itself otherwise.
- `parseCharClass(s)`: `reclass`'s grammar; it returns the overrides or throws, naming the fault.
- `wordAt(cells, cols, row, col, classes)` and `lineAt(cols, row)`, both returning a `CellRect`
  on one row. `wordAt` reads each cell's character from `resolve(snapshot)` and counts a hidden
  cell as U+0020. A field attribute cell takes the class of NUL, which the table gives 32, the same
  as a space: x3270's `ctlr_add_fa` stores `EBC_null` in the attribute cell (`Common/ctlr.c:2806`).

`-cc <string>` is a new option for the GUI (a `GUI_PREF_KEYS` entry in `frontend/src/prefs.ts`,
so it saves with the others) and the gateway (a plain flag: the gateway has no preferences file).
A malformed value is a startup error that names `-cc`, in place of x3270's popup.

### TUI

- **Enable** after entering the alternate screen: `ESC[?1000h` (press and release) and
  `ESC[?1006h` (SGR encoding: no 223-column limit, and the final byte distinguishes press `M` from
  release `m`).
- **Disable** in `restore()`, before `ESC[?1049l` and on every exit path, beside the visual-bell
  cleanup: `ESC[?1006l` and `ESC[?1000l`.
- **Recognize** `ESC [ < b ; x ; y (M|m)` ahead of the key-table scan, as `printableRun` is.
  Reports are variable length and may exceed `MAX_SEQUENCE_LENGTH`. Every report is consumed:
  wheel, other buttons and motion are dropped, never typed. An unfinished report falls to the
  existing truncated-sequence timer, so no `[` reaches a field.
- **Act** on a button-1 release (`b` = 0, final `m`) on a screen cell: the same `click` action
  with `clicks: 1`, so the cursor rules are the shared ones. A release on the OIA row or past the
  screen's edge is dropped. While the keypad overlay, the transfer form or the connect prompt is up,
  every report is consumed and dropped.
- **`-nomouse`** never enables reporting. It is a `TUI_PREF_KEYS` entry in `frontend/src/prefs.ts`,
  so it saves like the TUI's other settings. The README says that with the
  mouse on, the terminal's own drag-to-copy needs Shift (Option in iTerm2).

## The rules, and the errors

- **Click 1 moves the cursor only in 3270 mode**, as in x3270, in every front end: in NVT, SSCP,
  a half-connected state or a replay, click 1 is dropped. (c3270 does not check; one rule for all
  three front ends is simpler.) **Clicks 2 and 3 select in any mode**: x3270 tests `IN_3270` only
  in click 1's arm of `SelectUp_xaction`. Corrected 2026-12-22 while planning: the first version of
  this spec dropped every click outside 3270 mode. A replayed session is never in 3270 mode
  (`Session.replay` never assigns `this.telnet`; measured `is3270Mode() === false`), so the
  replay-driven harnesses can test selection but not click 1, which needs a host.
- **The keyboard lock does not stop a move**, and a click may land on a field attribute cell, as
  in x3270.
- **A click is checked against the current screen.** A host write or a size change can land
  between the frame the operator clicked and the action arriving; a `row` or `col` outside the
  current screen is dropped.
- **The gateway shape-checks every field** before acting: `row` and `col` non-negative integers,
  `clicks` exactly 1, 2 or 3, `gen` an integer. Anything else is refused with an `error` frame, and
  the socket stays up.
- **A stale `onSelect` is dropped.** The renderer keeps the `gen` of its latest press; a reply
  carrying an older one does not replace a newer selection.
- **Hidden cells never leak.** `wordAt` reads a hidden cell as a space, so a double-click can
  neither copy a password nor reveal where it ends; PRIMARY goes through `extractText`.

## Testing

**Unit (vitest, no DOM):**

- `wordAt`/`lineAt`: one-row bounds, a run of blanks, a field attribute cell as a boundary, code
  points of 0x100 and above. A hidden field reads as blank, mutation-checked: dropping the rule must
  fail a test that double-clicks a password field.
- `charClassOf` against x3270's table pasted from the 4.5 source; `parseCharClass` accept and
  reject cases from `reclass`'s grammar.
- The click counter with fake times: 300 ms is a double-click and 301 ms is not, a fourth click
  wraps, a press that clears a selection sends nothing, a drag is not a click.
- The shared click resolver: click 1 moves only in 3270 mode, clicks 2 and 3 select in any mode,
  click 1 moves while locked, click 2 restores, a click outside the current screen is dropped.
- The gateway's shape check: each malformed field gets an `error` frame and the socket stays up.
- The TUI recognizer: a report split across reads, a truncated report that times out without
  typing `[`, wheel and other buttons consumed, three-digit coordinates, a report between typed
  characters.

**Harnesses (real input, results read back; each check mutation-run before it is trusted):**

- `select.mjs` (GUI under Xvfb): against a fake host (a replay is never in 3270 mode), a click
  moves the cursor, asserted from the cursor address in the host's Read Modified after Enter, not
  from pixels; a double-click on the replay's `OPTION` copies
  exactly that word, and a triple-click the row; on Linux `clipboard.readText('selection')` holds
  the same text; a double-click in a hidden field copies no hidden text.
- `browser-clicks` (web): the same click and double-click checks over the gateway, asserting the
  prefetched text; click 1 against the same fake host, since `--replay` cannot reach 3270 mode.
- `pty-smoke.py` (TUI): a synthetic SGR click moves the cursor; the bytes written at quit contain
  `ESC[?1006l` and `ESC[?1000l` before `ESC[?1049l`; with `-nomouse`, `ESC[?1000h` is never written.

**Live:** `live-drive.py` (TUI) and the GUI each click into an ISPF field on TK5 and type there,
so the host's Read Modified shows the cursor and the data where the click put them.

**Bookkeeping:** parity rows `move-cursor`, `select-copy` and `word-select-char-class` through
`checklist.yaml` and the render, with the TUI cross-referenced to c3270's `mouse` resource; README
15d and *What is not implemented*; scriv fragments.

## Found while designing, for piece B

`buildReadModified` (`core/src/inbound.ts:64`) stops after the cursor address for AID `0x7E`
(Select). x3270's `ctlr_read_modified` (`Common/ctlr.c:788`) sends an SBA and address for every
field with MDT set, without field data. Nothing sends that AID today (Cursor Select is dropped by
decision, `frontend/src/keypad.ts:22`), so the defect is latent; piece B fixes it.
