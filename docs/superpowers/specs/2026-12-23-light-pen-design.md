# 15d piece B: the light pen — design

2026-12-23. Roadmap 15d (README *Staging*), second of three pieces (A, click semantics, merged
0383b96). Parity rows `cursor-select` and `mouse-light-pen`, both missing. Decisions below are the
user's, made in the brainstorm of 2026-12-23. Each one names the alternative it was chosen over.

x3270 citations are to suite3270 4.5 (`~/src/suite3270-4.5`).

## Decisions

1. **The mouse gesture is x3270's Ctrl-Shift-click, on every OS** (chosen over: wc3270's
   Alt-click, optionally swapped onto a plain click by `lightPenPrimary`; or both). wc3270's source
   gives no reason for Alt; it uses Shift-click for extend and the right button for Copy/Paste, and
   never reads Ctrl. Our Windows client is the Electron GUI, not a console, so wc3270's constraints
   do not bind us. Alt-click is also a window-move gesture under many Linux window managers. **If
   Ctrl-Shift-click does not reach the renderer as a primary press on macOS (where Ctrl-click is a
   secondary click), we change our minds** -- probably to Cmd-Shift-click there.
2. **The TUI gets no mouse light pen and no default Cursor Select key** (chosen over: a chord).
   c3270 has neither; terminals keep Shift- and Ctrl-Shift-click for their own selection. Cursor
   Select is reachable from the TUI's keypad list, the precedent Newline set.
3. **Locked keyboard: `CursorSelect` queues, the mouse is refused**, as in x3270 (`enq_ta`,
   kybd.c:2994; `MouseSelect`, xkybd.c:118). `CursorSelect` is a `KeyAction`, so `Session.run`'s
   typeahead queue (`session.ts`, `this.typeahead.push`) gives it x3270's queueing for free. (The
   brainstorm first said "refused, we have no queue"; that was wrong -- only `Keyboard.type()`, a
   layer below `run`, refuses.)
4. **Read Modified for AID Select is fixed here** (found 2026-12-22, latent until now).

## What x3270 does

`lightpen_select(baddr)` (Common/kybd.c:2906):

- Find the field attribute governing `baddr`. If it is not selectable -- intensity bits `01`
  (`FA_INT_NORM_SEL`, 0x04) or `10` (`FA_INT_HIGH_SEL`, 0x08), `FA_IS_SELECTABLE`
  (include/3270ds.h:219) -- ring the bell and stop.
- The **designator** is the cell after the attribute. By its EBCDIC value (include/3270ds.h:355-378):
  - `?` 0x6F: write `>`, set MDT. Nothing is sent.
  - `>` 0x6E: write `?`, clear MDT. Nothing is sent.
  - space 0x40 or null 0x00: set MDT, `key_AID(AID_SELECT)` (0x7E).
  - `&` 0x50: set MDT, `key_AID(AID_ENTER)`.
  - anything else: ring the bell.
- A DBCS branch handles two-cell designators. **Out of scope:** core carries no DBCS state.

Callers:

- **`CursorSelect`** (kybd.c:2988): at `cursor_addr`. Queued while locked, refused in NVT mode. On
  x3270's keypad (x3270/keypad.c:168) and the 3270 `CursorSelect` keysym; no default key binding in
  x3270 or c3270.
- **`MouseSelect`** (x3270/xkybd.c:106): at the pointer. Refused while locked and in NVT mode.
  Bound `:Ctrl Shift<Btn1Down>` in `x3270.keymap.base.3270` (x3270/fb-x3270:289), so only in 3270
  mode, and on the press.

`ctlr_read_modified` (Common/ctlr.c:788-829): for `AID_SELECT` and not Read Modified All,
`send_data` is false but the field scan still runs, so every modified field contributes `SBA` +
its address with no data. We currently stop after the cursor address (`core/src/inbound.ts`,
"Selector Pen reports position only").

## Architecture

### Core

- **`Session.lightpenSelect(addr): LightpenOutcome`** ports `lightpen_select`. Refused (outcome,
  no bell) when not connected, not in 3270 mode, or the keyboard is locked (the mouse path; the
  `cursorSelect` action reaches it only after `run`'s lock handling has queued or released
  it). On an unformatted screen, a non-selectable field, or an unrecognized designator it rings
  the bell. An unformatted screen rings it because x3270's `find_field_attribute` returns -1 and
  `ea_buf[-1]` is a dummy non-selectable attribute (ctlr.c:219). A zero-length field (its
  designator cell is the next attribute) is NOT special: x3270 reads that cell's `ec`, which
  `ctlr_add_fa` sets to null (ctlr.c:2806), so it sets MDT and sends Select. Ours reads
  `cellAt(...).ebcdic`, which `setFieldAttribute` also sets to 0x00, so the plain port matches.
  - The designator rewrite goes through the screen's normal cell write, so the next frame shows
    `>`/`?` with no extra plumbing, and MDT is set/cleared on the governing attribute.
  - AIDs go through `sendAID`, this codebase's `key_AID`, which locks the keyboard as usual.
- **The bell is the existing `alarm` event**, which already carries operator-side bells (typing
  during a transfer or after an operator error, `Session.run`). Each front end already rings it:
  beep, or flash under `-visualbell`.
- **`{ kind: 'cursorSelect' }`** joins `KeyAction`; `perform` calls `lightpenSelect(screen.cursor)`.
  Whether an operator-error state lets it through (`OERR_CLEARS`) follows x3270's
  `CursorSelect` (ACTION_KE) and is settled against the source in the plan.
- **`buildReadModified`**: for `AID.SELECT` without `all`, emit AID, cursor, then `SBA` + address
  for each modified field and no data. Unformatted screen: AID, cursor and the buffer's non-null
  data, as for any AID -- x3270's unformatted loop (ctlr.c:910-931) does NOT test `send_data`.
  (Unreachable from `lightpenSelect`, which refuses an unformatted screen, but the builder mirrors
  x3270 for any caller.)

### Renderer (GUI and browser, `canvas/src/renderer.ts`)

- A **primary-button `mousedown` with `ctrlKey && shiftKey` and neither `altKey` nor `metaKey`**
  sends a new `lightpen { row, col }` message at the press. It does not start a selection, feed the
  click counter, or produce a click on release, so it never moves the cursor or selects.
- The renderer prevents `contextmenu` for that press (macOS).
- Every other press behaves exactly as piece A left it.

### GUI main and web gateway

- Both route `lightpen` to `lightpenSelect`, re-checking the row/column against the CURRENT screen
  (dropped if off it), as `resolveClick` does. Not in 3270 mode: refused (`refused, not in 3270
  mode`, `lightpenSelect`'s own gate; x3270 gets there by binding it only in its 3270-mode keymap).
- The gateway shape-checks the message (integer `row`, `col`) before use; a malformed frame is
  dropped, never fatal.

### Keys

- **Keypad** (`frontend/src/keypad.ts`): Cursor Select is added, reversing the "dropped by
  decision" note; the count becomes 49 (`Xfer` already made it 48). It shows in the GUI keypad window, the browser overlay and
  the TUI keypad list. Placement is settled in the plan.
- **3279 keyboard** (`frontend/src/keyboard3279.ts`): `Cur Sel` becomes a live key.
- **CLI**: s3270's `CursorSelect()` action.

### Docs and parity

- checklist.yaml rows `cursor-select` and `mouse-light-pen` to `ours`, then render parity.md.
- README: the "no light pen" lines (intro, GUI mouse paragraph, roadmap item 9, *What is not
  implemented*), Staging 15d piece B; keypad comments that say "light-pen work".

## Testing

- **Core unit tests:** every designator arm (`?`, `>`, space, null, `&`, other), non-selectable
  field, unformatted screen, zero-length field (sends Select, as x3270), NVT, not connected; mouse refused while locked,
  `cursorSelect` queued while locked and run on unlock; `alarm` fires exactly on the bell arms; MDT state after each arm.
- **Read Modified:** AID Select with two modified fields and one unmodified gives AID, cursor,
  SBA+addr, SBA+addr, no data; Read Modified All unchanged.
- **Against s3270:** s3270 runs `CursorSelect()` on the piece-A fake host
  (`packages/fixtures/fake-host.mjs`) for the space and `&` designators; our inbound bytes must
  equal its bytes. The reference is x3270's behavior, not this spec's reading of it.
- **Renderer:** a Ctrl-Shift press sends `lightpen` and no click; a plain click, a Shift-click and
  a Ctrl-click are unchanged.
- **Harness, GUI and browser:** against the fake host, a Ctrl-Shift-click on a space-designator
  field yields a 0x7E Read Modified read back by the host; a keypad Cursor Select on the same field
  does too. A control run with a plain click sends nothing.
- **CLI:** `CursorSelect()` against the fake host.
- **TUI:** the keypad list runs Cursor Select.
- **macOS:** the press arrives as a primary press with no context menu (CI macos job or by hand);
  if not, revisit decision 1.
- **Live:** no known VM/370 or TK5 panel writes selector-pen fields, so there may be no live
  witness. Recorded as such in docs/live-testing.md if none is found.
