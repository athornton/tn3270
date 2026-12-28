### Bug fixes

- **Paste warnings stay on the status line** in the GUI and the browser. `paste stopped: ...` and
  `paste short: ...` used to black out the whole screen in red and vanish with the repaint that
  followed, before anyone could read them. They are now drawn in amber over the operator
  information area, kept through repaints until your next key or click, and the screen and the
  selection stay as they were. The new Cut and Select URL warnings (`copied, not cut: ...`, a
  blocked popup in the browser, a URL the GUI could not open) are shown the same way, and so is
  the browser's `copy failed: ...`, which blacked out the whole screen until now: your selection
  stays highlighted under it, ready to copy again.
- **The GUI's model notices are on the status line too.** A Model menu or Color Mode choice that
  resets the oversize to None (`oversize is now None: ...`) and the first `3278-` model of a run
  (`-model 3278-2-E now means a mono 3278, ...`, at startup or from the menu) are shown the same
  way, and still printed to stderr. They used to black out the screen and vanish with the next
  repaint.
