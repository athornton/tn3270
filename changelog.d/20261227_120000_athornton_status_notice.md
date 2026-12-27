### Bug fixes

- **Paste and Cut warnings stay on the status line** in the GUI and the browser. `paste stopped:
  ...`, `paste short: ...` and `copied, not cut: ...` used to black out the whole screen in red and
  vanish with the repaint that followed, before anyone could read them. They are now drawn in amber
  over the operator information area, kept through repaints until your next key or click, and the
  screen and the selection stay as they were. A blocked Select URL popup in the browser, and a URL
  the GUI could not open, are shown the same way.
