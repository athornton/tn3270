### New features

- **A click moves the cursor**, in the GUI, the web gateway and the TUI: a primary-button click on
  a screen cell puts the cursor there, in 3270 mode only and even while the keyboard is locked, as
  x3270's does.
- **A double click selects a word and a triple click the whole row**, in the GUI and the web
  gateway, with x3270's 300 ms click interval and its character classes, so a double click on a
  dataset name selects one qualifier, as in x3270. A non-display field reads as blanks.
- **`-cc SPEC`** (GUI, saved as `cc`, and the web gateway), x3270's `charClass`: changes which
  characters a double click's word spans, e.g. `-cc 46:48` to take a whole dataset name. A
  malformed value stops startup naming `-cc`.
- **On Linux the GUI writes every finished selection to PRIMARY**, so a middle click pastes it in
  other programs, as x3270's does. The web page never sets it: a browser fills PRIMARY only from
  a DOM text selection, which the canvas does not have, and a page has no API to write it.
- **The TUI turns on xterm mouse reporting** for the click; with it on, your terminal's own
  drag-to-select needs Shift held in most emulators (Option in iTerm2). **`-nomouse`** (saved as
  `nomouse`) leaves the mouse to the terminal.
