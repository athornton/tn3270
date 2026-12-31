### New features

- **File → Print Screen…** (`Cmd-P` on macOS, `Ctrl-Shift-P` elsewhere) prints the current screen
  through the system print dialog, backgrounds included, so reverse video and the scheme's colors
  print as shown.
- **File → Save Screen Contents…** and **Save Screen Contents Continuously…** write the screen to
  a file, once or on every screen the host replaces, as text or HTML by the chosen file's `.html`/
  `.htm` suffix. A continuous save survives a disconnect and stops at Quit, a window close, or
  choosing the item again.
- **The CLI's `PrintText()` and `ScreenTrace()`** take s3270's own grammars, minus RTF (refused by
  name, `PrintText(): RTF is not supported; use html`): `PrintText()` renders the current screen to
  a file, a print command (`lpr` by default) or the action's own `data:` output; `ScreenTrace()`
  continuously records every screen the session is about to overwrite or clear, to a file or a
  printer command, until `off`, Quit or end of input.

### Other changes

- The macOS App Store build now requests the `com.apple.security.print` entitlement, needed for
  Print Screen's system print dialog under the App Sandbox; Save Screen Contents needs nothing new,
  since its file comes from the existing `files.user-selected.read-write` save dialog.
