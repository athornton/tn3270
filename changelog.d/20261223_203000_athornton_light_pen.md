### New features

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

### Bug fixes

- **Read Modified for the Select AID now carries each modified field's address**, as x3270's does;
  it used to stop after the cursor address, so the host could not tell which fields the light pen
  had selected. The fields' data is still withheld, as x3270 withholds it.
