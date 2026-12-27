### Backwards-incompatible changes

- **`Ctrl-Shift-A` is Select All**, in the GUI and the browser. It used to reach Attn, as a
  shifted `Ctrl-A`; plain `Ctrl-A` is still Attn.
- **`Escape` and the Shift-arrows act on the selection.** `Escape` clears a selection (with
  nothing selected it is left to the browser, as before), and Shift-arrows extend the selection
  where they used to move the cursor; plain arrows still move it.
- **The right button no longer opens the browser's context menu over the screen**: it extends the
  selection. The page around the screen keeps its menu.

### New features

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
