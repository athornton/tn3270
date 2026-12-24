# 15d piece C1: paste modes and middle-click paste — design

2026-12-24. Roadmap 15d (README *Staging*), piece C, first half. Parity rows `paste-modes`
(missing) and `paste` (partial: "no middle-click or PRIMARY paste"). Decisions below are the
user's, made in the brainstorm of 2026-12-24. Each one names the alternative it was chosen over.

x3270 and c3270 citations are to suite3270 4.5 (`~/src/suite3270-4.5`).

## Decisions

1. **Piece C is split in two** (chosen over: one spec for all five rows).
   - **C1, paste (this spec):** `paste-modes` and the middle-click paste that reads PRIMARY.
   - **C2, selection:** `select-extend`, `cut`, `select-url`. Its own spec, plan and branch, later.
2. **x3270's defaults: overlay paste ON, margined paste OFF** (chosen over: keeping today's
   overlay-off rules as the default). A visible change to paste, recorded in the CHANGELOG with the
   flag that restores the old behavior.
3. **Middle-click pastes PRIMARY on the Linux GUI and CLIPBOARD on the macOS and Windows GUI**
   (chosen over: doing nothing off Linux, as wc3270 does — it ignores the middle button,
   `wc3270/screen.c:2299-2304`; and over a hidden-editable-element hack to catch the browser's own
   middle-click paste). This is beyond x3270 and wc3270 on macOS and Windows, deliberately.
4. **Shift-Insert does what middle-click does in the GUI; the browser passes it through**
   (chosen over: the browser claiming Shift-Insert and doing nothing). The browser never calls
   `navigator.clipboard.readText` (permission prompt in Chromium, absent on plain-`http` LAN
   addresses, `canvas/src/forwardKeys.ts:168`), so it can only paste from a real `paste` event.
5. **Characters overlay mode drops by design are not warned about** (chosen over: warning on every
   dropped character). x3270 is silent too. Every reason that STOPS a paste still warns.

## What x3270 does

All from `Common/kybd.c` unless noted.

- **Defaults.** `OVERLAY_PASTE` is set on for every suite3270 program (`Common/glue.c:482`; x3270's
  resource default too, `x3270/resources.c:397-398`). `MARGINED_PASTE` defaults off
  (`x3270/resources.c:387-388`). Neither has a command-line flag of its own: only `-set`/`-clear`
  and Options → Toggles.
- **`MarginedPaste()`** (`:80`) is `IN_3270 && !IN_SSCP && (marginedPaste || overlayPaste)`:
  overlay paste implies margined paste.
- **Overlay typing** (`key_Character`, `:1215-1227`, `:1435-1446`). While pasting with overlay on,
  `auto_skip` is false. A character whose cell is a field attribute or in a protected field is
  dropped and the cursor moves one cell right. Otherwise it is typed, MDT set, and the cursor moves
  to the next cell even when that is an attribute (no skip).
- **Overlay newline** (`emulate_uinput`, `:3932-3955`). A `\n` that is the LAST character is
  ignored. Otherwise, unless the cursor just wrapped onto a new row, it moves to column 0 of the next
  row; on the last row the paste stops. With overlay off, `\n` is Newline (unless just wrapped), as
  today.
- **Margin** (`:3890-3895`, `remargin` `:3774-3810`, final check `:4248-4250`). Before each
  character, and once after the last, when `margin && MarginedPaste()` and the cursor's column is
  left of the paste's starting column, `remargin(orig_col)` runs:
  - with overlay on, the cursor goes to the starting column of its own row; always succeeds;
  - with overlay off, it goes to the starting column and, while that lands on an attribute or a
    protected field, to the next unprotected cell; if that search wraps to or before its first
    candidate, it fails and the paste stops.
- **`margin`** is true except for `insert-selection(-nomargin, …)`, which x3270 binds to Alt- and
  Meta-Button2 (`x3270/fb-x3270:202-203`).
- **Unchanged by either mode:** a locked keyboard stops the paste (`:3874-3880`); a cursor that
  wraps to before where it started stops it (`:3885-3888`); `\r` dropped, `\b` Left, `\f` a space,
  `\t` Tab (`:3914-3968`).
- **The bindings** (`x3270/fb-x3270:200-209`): `<Btn2Down>` is ignored and `<Btn2Up>` runs
  `insert-selection(PRIMARY)` — on RELEASE; Alt/Meta-Btn2Up the same with `-nomargin`;
  `Shift<Key>Insert` runs `insert-selection(PRIMARY)`; plain `Insert` toggles insert mode.
  `insert-selection` pastes at the cursor; it neither moves the cursor to the pointer nor clears the
  selection.
- **The oracle.** s3270's `PasteString(hex)` (`:3650`) runs the same `emulate_uinput(pasting=true,
  margin=true)`, and `-set overlayPaste`/`-set marginedPaste` choose the modes.

## Design

### 1. The rules (`frontend/src/paste.ts`, one addition in core)

`pasteString(keyboard, screen, text, { overlay, margined, margin })`. `overlay` and `margined` are
REQUIRED, so no caller inherits a mode silently; `margin` defaults to true (x3270's `-nomargin` is
the only false).

- Overlay on: typing as in *Overlay typing* above. Core's `Keyboard.type` gains an option that
  suppresses its auto-skip (today auto-skip is built in); the drop-and-move-right on an attribute or
  protected cell is in `pasteString`. Newline as in *Overlay newline*; the last-row stop reports the
  new reason `reached the last row`.
- Margined (`margined || overlay`, in 3270 mode, and `margin`): `remargin` before each character and
  once after the last, as above; the overlay-off failure reports the new reason
  `no room at the margin`.
- Both off: today's rules, byte for byte.
- `applyPaste(session, text, modes)` passes the modes through. A character dropped by overlay mode
  is not counted as `dropped` for the warning; every stop reason keeps the remedy-first wording
  (`paste stopped: <reason> after N of M characters`).

### 2. Where the modes are set

Saved preferences write a boolean flag only when it is on (`gui/src/guiPrefs.ts:79`), so a
default-on mode needs a negative flag.

- **GUI:** `-nooverlaypaste` and `-marginedpaste` (our spellings: x3270 has only `-set`/`-clear`,
  deferred with scripting). Options menu checkboxes **Overlay Paste** (checked by default) and
  **Margined Paste**, wired like Highlight Bold. They apply from the next paste; the session and the
  screen are untouched. Save Changed Options stores them (defaults < file < typed flags).
- **Web gateway:** the same two flags, for every browser session, like `-highlightbold`. No browser
  UI.
- **TUI:** nothing. A terminal paste arrives as keystrokes, as in c3270. The parity row says so.

### 3. Middle-click and Shift-Insert

- **A new action, `{kind: 'insertSelection', margin: boolean}`**, named for x3270's
  `insert-selection`. Front-end owned like `paste`: `applyAction` throws on it.
- **Mouse:** a middle-button RELEASE (x3270's `<Btn2Up>`) on the 3270 screen — not the OIA or the
  keypad, the selection's area guard — raises it: no modifier gives `margin: true`, Alt or Meta gives
  `margin: false` (x3270's `-nomargin`). Other modifier combinations raise nothing. The cursor does
  not move to the pointer and the selection is kept.
- **Keyboard:** Shift-Insert raises `{kind: 'insertSelection', margin: true}` in `canvas/src/keys.ts`.
  **Today Shift-Insert toggles insert mode** (`Insert` is matched without Shift); that changes, in
  the CHANGELOG. Plain Insert still toggles.
- **GUI main:** reads `clipboard.selection.readText()` on Linux (PRIMARY) and `clipboard.readText()`
  on macOS and Windows (CLIPBOARD), then `applyPaste` with the current modes and the given `margin`
  — the same warnings and the same unconditional repaint as Edit → Paste. A refused read (no X owner
  of PRIMARY) is caught and shown as a status message, never an unhandled rejection.
- **Browser:** neither is claimed. The middle release keeps the browser's default; Shift-Insert is
  not `preventDefault`ed, so where the browser makes it a `paste` event the existing listener pastes
  it under the gateway's modes. The renderer's existing GUI/browser gate (the one the paste listener
  uses) decides. Which of Firefox, Chrome and Safari, on which OS, turn Shift-Insert into a paste is
  MEASURED and recorded in the parity row, not promised.

### 4. Testing and checks

- **vitest:** the rule table, each case citing its `kybd.c` line; `applyPaste`'s warnings in both
  modes; `keys.ts` Shift-Insert vs Insert; the renderer's middle-release guard (screen only, the
  modifier rule, selection kept); GUI main's source choice with clipboard and platform injected
  (Linux `selection`, darwin/win32 the ordinary clipboard, a refused read's message); flags, saved
  file and menu checkboxes for both modes.
- **s3270 differential script:** the same screens (the fake host, `packages/fixtures/fake-host.mjs`)
  and texts through s3270's `PasteString` in all four toggle combinations, comparing cursor and
  buffer with ours. A rerunnable script that fails on any difference (piece B's s3270 check was by
  hand).
- **GUI harness under Xvfb:** PRIMARY and CLIPBOARD set to two different sentinels, a middle
  release on the screen, the screen read back — proving the source and that the cursor did not move
  to the pointer; an Edit → Paste of a two-line block with overlay on and with it off, showing the
  two modes differ on a real window. Fresh output paths every run.
- **Browser harness (`browser-keys.mjs`):** Shift-Insert is not `preventDefault`ed; a synthetic
  `paste` event pastes under the gateway's mode.
- **Live:** VM/370 — a block copied from a CMS screen pasted back with overlay on lands in place,
  and with it off spreads across fields; TK5 ISPF — a middle-click PRIMARY paste on the Linux GUI.
- **By the user (macOS):** middle-click and Shift-Insert paste CLIPBOARD in the GUI; Shift-Insert in
  Safari, Chrome and Firefox. Windows has the unit test and CI only.

### Docs

`checklist.yaml` rows `paste-modes` and `paste`, then render (never hand-edit `parity.md`); README
and usage text for the two flags, middle-click and Shift-Insert; CHANGELOG: overlay paste is the
default (`-nooverlaypaste` restores the old rules) and Shift-Insert no longer toggles insert mode.

## Corrections during the build (2026-12-24)

What the build found that this spec had wrong or did not know; the commits on branch
`paste-modes` have the measurements.

- **The CLI gets the flags and `PasteString()` too.** §2 gave the modes to the GUI and the gateway
  only. The s3270 differential needs our side scriptable, so the CLI takes `-nooverlaypaste` and
  `-marginedpaste` and has `PasteString([-nomargin,] hex[, hex])`, s3270's shape (1 or 2
  arguments, `Common/kybd.c:3650-3698`). Found by that differential: a paste that raises an
  operator error FAILS in s3270 (`stringscript.c:166-170`), so ours answers
  `PasteString(): Operator error` there.
- **"The selection is kept" means the release does not clear it** (§3). The paste's own repaint
  then clears it, as every frame does; the renderer does not hold it across that frame.
- **s3270 cannot set either toggle** (*The oracle*, §4). `s3270_register` registers only
  MONOCASE (`Common/s3270.c:333-335`), so `-set`/`-clear overlayPaste` and `marginedPaste` are
  refused, and `glue.c:482` turns overlay on. The differential (`scripts/paste-s3270.mjs`, run by
  hand rather than in CI) uses s3270 for overlay on and `b3270 -clear overlayPaste` (b3270
  registers OVERLAY_PASTE, `b3270.c:149`) for both off. Margined without overlay has no reference
  built here (only x3270 and wc3270 register MARGINED_PASTE) and rests on the unit tests. Two
  differences are kept as KNOWN cases, both core keyboard behavior rather than paste rules: with
  overlay off, core's auto-skip Tabs to the next input field where x3270 steps onto the protected
  cell (`kybd.c:1436-1442`); and blank fill, on by default in x3270 (`glue.c:481`,
  `x3270/resources.c:383-384`) and not modeled (parity row `blank-fill`).
- **In the measured Chromium the browser's middle click carried CLIPBOARD, not PRIMARY** (§3,
  *Browser*). With Electron 44 as the browser under Xvfb, Shift-Insert and a middle press each
  raised one native `paste` event that the gateway pasted, and the middle press's text was the
  clipboard's. Real Chrome, Firefox and Safari are still unmeasured (owed by the user on macOS).
- **x3270's `remargin` can loop forever, and ours fails instead** (*What x3270 does*, *Margin*). x3270 compares
  `next_unprotected`'s result with its first candidate `b0`; a margined paste with overlay off
  whose final remargin (after a trailing `\b`, which the wrap check never sees) finds no unprotected
  cell ahead never terminates. Ours compares with the candidate it searched from and stops with
  `no room at the margin`.
- **Found in core and fixed on the branch, not paste rules but reached by them:** typing, Dup or
  Field Mark on a field attribute deleted the field where x3270 refuses (`kybd.c:1219`); Tab from
  an attribute byte skipped its field and BackTab from one moved forward (x3270's
  `next_unprotected` tests the cell it starts on, `ctlr.c:524-539`; overlay paste leaves the
  cursor on attribute bytes routinely). Paste also now drops control characters below U+0020
  other than `\b \f \n \r \t`, as `key_UCharacter` does (`kybd.c:1846-1849`), in every mode, and
  its warnings count "N of M" over the whole text.
- **The harnesses** (§4): the GUI's is a script of its own, `packages/gui/scripts/paste.mjs` (5
  cases, judged against s3270's records, in the CI harness loop), and the browser checks went into
  `browser-clicks.mjs` (`webShiftInsert`, `webMiddleClick`, `webOverlayPaste`), not
  `browser-keys.mjs`.
