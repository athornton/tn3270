# 15d piece C2: extend, Select All, Cut and Select URL — design

2026-12-26. Roadmap 15d (README *Staging*), piece C, second half. Parity rows `select-extend`,
`cut` and `select-url`, all three `missing`. The decisions below are the user's, made in the
brainstorm of 2026-12-25 and 2026-12-26. Each names the alternative it was chosen over.

x3270 citations are to suite3270 4.5 (`~/src/suite3270-4.5`).

## Decisions

1. **Our clipboard convention, not x3270's chords** (chosen over: x3270's Ctrl-X, Alt-U and
   Ctrl-A; and over menu items with no new chords).
   - Cut: **Ctrl-Shift-X**, Cmd-X on macOS, and Edit → Cut.
   - Select All: **Ctrl-Shift-A**, Cmd-A on macOS, and Edit → Select All.
   - Unselect: **Escape**, and Edit → Unselect.
   - **Shift-arrows** extend the selection, as x3270's do.
   - **Ctrl-A stays Attn**, the c3270 convention this project follows. Today Escape maps to
     nothing and Shift-arrows just move the cursor (checked on `b439a0e`), so nothing is lost.
2. **All of it reaches the browser** (chosen over: no right button in the browser; and over Cut
   and Select URL in the GUI only). The right button extends there too, so the screen canvas no
   longer gets the browser's context menu.
3. **Select URL is OFF by default** (chosen over: x3270's default, ON, `x3270/resources.c:411-412`;
   and over ON with a status-line notice). It is turned on with `-selecturl` or Options → Select
   URLs. With it on, the host decides what a double click opens, and that should be the
   operator's choice.
4. **Cut always copies, and refuses to blank while the keyboard is inhibited** (chosen over:
   x3270's Cut, which never checks the lock; and over queueing the blanking behind type-ahead).
   - "Inhibited" means a host lock, an operator error, or a file transfer.
   - The refusal sounds the alarm and says `copied, not cut: keyboard locked` on the status line.
   - Our core queues edits under a host lock, and an x3270-style Cut would blank cells ahead of
     keystrokes typed before it. Refusing keeps the type-ahead queue's order. The text is still on
     the clipboard.

## What x3270 does

All from `x3270/select.c` unless noted. The bindings are in `x3270/fb-x3270:195-336`.

- **start-extend** (`:519-590`), on `<Btn3Down>`. When selecting by rectangles, which is always
  the case once the connection has been in 3270 mode (`:524`), each axis is handled on its own.
  - A pointer row above the top, or on it, becomes the top.
  - A pointer row below the bottom, or on it, becomes the bottom.
  - A row strictly inside moves whichever of top and bottom is NEARER (`nrow - vrow_ul > vrow_lr -
    nrow` moves the bottom). A tie moves the top.
  - Columns follow the same rule.
- **select-extend** (`:592-...`), on `<Btn3Motion>`. It keeps extending as the pointer moves.
- **KybdSelect(dir)** (`:1109-1187`), on Shift-arrows.
  - With no selection, it starts from the cursor.
  - Up and Left move the start; Down and Right move the end.
  - At the screen edge it does nothing.
- **Unselect** (`:1191-1198`) removes the selection. It is cosmetic.
- **SelectAll** (`:1201-1211`) selects addresses 0 through ROWS*COLS-1 and owns the selection.
- **Cut** (`:1044-1104`):
  - With no selection, it does nothing.
  - Otherwise it copies (`set_select`).
  - Then, for every selected cell that is not a field attribute, and is in an unprotected field or
    the connection is in NVT mode, it writes a space and sets the field's MDT (`mdt_set`).
  - It skips SO/SI and handles DBCS halves as pairs.
  - It never tests `kybdlock`.
- **Select URL** (`:420-431`, `:1820-1852`). On a double click, `select_word` first tries a word
  under `url_char_class` (`:212-244`). If the selected text begins `http://` or `https://`, and
  the `selectUrl` toggle is on, x3270 runs `system("xdg-open <url>")` (`open` on macOS, `start` on
  Windows) and keeps that selection. Otherwise it reselects with the ordinary character classes.
  **The URL reaches the shell unquoted.** Ours never involves a shell.

## Design

### What each piece does

- **Extend (right button).** A right press moves the nearer edges of the rectangle to the
  pointer's cell, by start-extend's rule above. A right drag keeps applying the rule as the pointer
  moves. With no selection, the rectangle starts as the cursor's cell. That is a deliberate
  departure: x3270 extends whatever stale range it last held. The release finishes the selection
  as a drag's does, so on Linux it is written to PRIMARY.
- **Shift-arrows.** Each press grows the rectangle by one cell in that direction, KybdSelect's
  rule. With no selection it starts from the cursor's cell, and at a screen edge it changes
  nothing. Each press finishes a selection, so PRIMARY follows on Linux.
- **Select All.** The whole screen becomes the selection. It finishes a selection, so PRIMARY
  follows on Linux.
- **Unselect.** Clears the selection. The renderer claims Escape only while something is
  selected; with nothing selected, Escape stays the browser's, for example to leave full screen.
- **Cut.** It copies exactly as Copy does, through the same path, so hidden cells copy as blanks
  and an empty copy leaves the clipboard alone. It then calls `Session.cut(rect)`:
  - In 3270 mode it blanks every selected cell that is not a field attribute and lies in an
    unprotected field, and sets that field's MDT. Protected cells are copied and left alone.
  - In NVT mode it blanks every selected cell.
  - The blanking and MDT happen even when the cells were already blank, as x3270's do: the host
    will see those fields as modified.
  - If the keyboard is inhibited, nothing is blanked (Decision 4).
  - The cursor does not move.
  - DBCS is not modeled in core, so x3270's SO/SI and DBCS-half handling has nothing to apply to.
- **Select URL** (when on). A double click first finds the word under `URL_CHAR_CLASS`, x3270's
  `url_char_class` copied value for value. It reads the text over the same resolved screen Copy
  reads, so hidden cells read as blanks, and a URL in a hidden field can never be found. If that
  text begins `http://` or `https://`, the URL word becomes the selection and is opened. Otherwise
  the ordinary word is selected, exactly as today.
  - In the GUI, `shell.openExternal(url)`, after checking the scheme again at the point of use.
  - In the browser, the page calls `window.open(url, '_blank', 'noopener')`.
- **Out of scope.** The TUI, whose terminal owns the mouse, and the CLI: s3270 has none of these
  actions, since they are x3270 xactions.

### Components

- **core.** `Session.cut(rect): 'cut' | 'locked'`.
  - It returns `locked`, changes nothing, and emits `alarm` when the keyboard is inhibited or a
    transfer is running.
  - It is a method, not a `run()` action, because `run()` queues under a host lock (Decision 4).
  - The rectangle is in cell coordinates, inclusive, and is clipped to the screen.
- **canvas `selection.ts`.** Three new pure functions:
  - `extendRect(rect | null, cell, cursor, cols)`: start-extend's rule;
  - `growRect(rect | null, dir, cursor, rows, cols)`: KybdSelect's rule, unchanged at an edge;
  - `allRect(rows, cols)`.
- **canvas `keys.ts`.** Four client-side intents, handled in the renderer as `requestCopy` is,
  and never sent on the wire: `selectAll`, `unselect`, `kybdSelect` with a direction, and
  `requestCut`.
  - The Mac and PC chords from Decision 1. Select All and Cut follow the copy chord's modifier
    rule (Ctrl-Shift, or Cmd).
  - Shift plus an arrow (with no Ctrl, Alt or Meta) is `kybdSelect`; a plain arrow still moves the
    cursor.
- **canvas renderer.**
  - A right press and drag extend the selection.
  - The intents act on the selection. Every finished change sends the existing
    `{kind:'selected', rect}`, so PRIMARY follows on Linux with no new main-side code.
  - `requestCut` copies through the existing Copy path (the prefetched-text route on the gateway's
    page), then sends `{kind:'cut', rect}`.
  - `contextmenu` is suppressed on the screen canvas.
  - A `select` reply carrying a `url` is opened in the browser page (`isBrowserPage`). It is never
    opened in the GUI's renderer, where main has already opened it.
- **frontend.**
  - A `cut` action, `{kind:'cut', rect}`, in `actions.ts` (`applyAction` throws on it, like
    `copy`: a front end handles it) and `actionShape.ts` (the rectangle shape-checked).
  - `URL_CHAR_CLASS` in `charClass.ts`.
  - `resolveClick` takes a `selectUrl` option. Its `selected` outcome gains an optional `url`.
  - The selection intents forwarded from the keypad and keyboard windows are dropped by main, which
    has no selection there.
- **gui.**
  - Edit → Cut, Select All and Unselect.
  - Options → Select URLs, the flag `-selecturl`, and the saved preference `selecturl`, following
    paste-modes' pattern.
  - The `cut` handler copies as `copy` does, then calls `session.cut`. On `locked` it shows the
    refusal.
  - A `url` from `resolveClick` goes to `shell.openExternal`.
  - A test hook records the `openExternal` calls instead of launching a browser.
- **web.**
  - The protocol accepts `cut` with a checked rectangle. The gateway only blanks, because the page
    has already copied. On `locked`, it sends the refusal in a status frame.
  - The `select` reply gains an optional `url`.
  - The gateway takes `-selecturl` for every session.

### Errors and edge cases

- **Cut with no selection** does nothing. A host frame arriving between the selection and the
  chord has already cleared the selection, so it is the same case.
- **A stale rectangle,** after a resize or a host write, is checked against the current screen in
  main and in the gateway, as clicks are now. If it does not fit, it is dropped with a log line,
  never thrown. A throw in the GUI's `action` listener freezes main (`applyGuarded`).
- **A locked keyboard** sounds the alarm and shows `copied, not cut: keyboard locked`.
- **A failed URL open** shows `could not open URL`.
- **A blocked popup** in the browser (`window.open` returns null) shows `popup blocked: <url>`.
  The URL comes back after a round trip to the gateway, so the click's user activation has to
  survive it. Chrome and Firefox keep it for a few seconds, and Safari may not. This is to be
  measured, not assumed.
- **Logs record a URL's length, never its text,** the rule Copy follows: anything on a screen
  could be a credential.
- **Shift-arrows after a frame cleared the selection** start again from the cursor.

## Testing

- **Unit tests.**
  - `extendRect`, `growRect` and `allRect` against x3270's arithmetic, ties included.
  - `Session.cut`: protected and unprotected cells, field attributes in the rectangle, NVT mode,
    MDT, each lock state (host lock, operator error, transfer), and a rectangle clipped to the
    screen.
  - `URL_CHAR_CLASS` value for value against `url_char_class`.
  - `resolveClick` with `selectUrl` on and off, http and https, a non-URL word, and a URL in a
    hidden field, which must never be returned.
  - The new keys with Mac and PC modifiers, and the chords that must stay unclaimed.
  - Menu items, flag, preference, action shape and protocol checks.
- **Mutation checks** on the rules a passing test could fake: the protected-cell skip, the MDT
  set, the lock refusal, the scheme check (both places), and the hidden-field rule.
- **GUI harness, `select.mjs`, under Xvfb and in CI.** New cases:
  - a right-button extend;
  - Shift-arrows;
  - Select All and Unselect, by chord and by menu;
  - Cut, with the clipboard read back and the fields checked after Enter;
  - Select URL on and off, through the `openExternal` test hook.
- **`browser-clicks.mjs`.** The same cases through the gateway, plus whether `window.open`
  survives the round trip in Electron's Chromium.
- **Live**, after the build.
  - VM/370: cut part of a typed CMS command line and press Enter; CMS runs what is left. Cut
    across protected output: nothing is blanked.
  - TK5 ISPF: cut a field and see it reach the host blanked.
  - Select URL: type a URL on the CMS command line and double-click it, with the option on and off.
- **By the user on macOS:** Cmd-X, Cmd-A, the right button, and Select URL in the GUI, Chrome,
  Firefox and Safari.
- **Docs.**
  - Parity rows `select-extend`, `cut` and `select-url` to `ours`, citing the live witness.
  - The READMEs and a changelog fragment.
  - A C2 section in `docs/live-testing.md`.

## As built (2026-12-27)

What shipped differs from the text above in these ways. The text above is kept as the design.

- **A stale rectangle is clamped, not dropped.** `Session.cut` clamps the rectangle to the screen,
  as `extractText` does, so the copy and the blanking cover the same cells.
- **Refusals are status-line notices**, a `{kind:'notice'}` frame from the gateway and
  `status-notice` in the GUI, not a status frame: `copied, not cut: keyboard locked`,
  `... not connected`, and in the browser `... press Cut again` and `... screen changed`.
- **The browser's `cut` carries the text it copied** (`{kind:'cut', rect, text}`, `text` required
  by the gateway, optional in the GUI, whose main copies and cuts the same screen). The gateway
  blanks only if a copy of the rectangle now gives exactly that text (`applyCut`'s check, through
  the function its `copy` arm uses); otherwise a host write has landed since the prefetch, and it
  blanks nothing and says `copied, not cut: screen changed`.
- **An empty copy confirms a browser Cut.** A selection that copies as '' (blanks, or hidden cells,
  which copy as blanks) has nothing to lose, so it is cut at once with `text: ''`, as the GUI cuts
  it.
- **A confirmed Cut takes down a pending `press Cut again`**, and a finished selection (Select All,
  a Shift-arrow, a double- or triple-click's answer) ends a held left drag as well as a right
  extend.
