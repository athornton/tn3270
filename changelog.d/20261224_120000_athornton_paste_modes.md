### Backwards-incompatible changes

- **Paste now overlays by default, as x3270's does** (its `overlayPaste`), in the GUI, the web
  gateway and the CLI: a block copied from a screen pastes back in place. A character that lands
  on a field attribute or a protected cell is skipped over rather than stopping the paste, and a
  newline goes to the next row at the column the paste started in, where it used to go to the next
  input field. **`-nooverlaypaste`** (and, in the GUI, unchecking Options → Overlay Paste)
  restores the old rules.
- **`Shift-Insert` pastes** in the GUI, as x3270's does, instead of toggling insert mode; plain
  `Insert` still toggles it. In the browser `Shift-Insert` is left to the browser.

### New features

- **A middle click pastes** in the GUI, at the cursor: PRIMARY on Linux, as x3270's does, and the
  clipboard on macOS and Windows, which have no PRIMARY. With Alt or Meta held it pastes without
  keeping lines at the starting column (x3270's `-nomargin`).
- **Options → Overlay Paste and Margined Paste** in the GUI, saved by Save Changed Options, and
  the flags **`-nooverlaypaste`** and **`-marginedpaste`** in the GUI, the web gateway (for every
  session) and the CLI. Margined paste keeps each pasted line at the starting column without
  overlay. The TUI has neither: a terminal paste arrives as keystrokes, as in c3270.
- **`PasteString([-nomargin,] hex)`** in the CLI, s3270's scripted paste.

### Bug fixes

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
