### New features

- The GUI draws in any of x3270's seven bitmap fonts: `3270` (the default), `3270gt8`, `3270-12`,
  `3270gt16`, `3270-20`, `3270gt24` and `3270gt32`. **View → Font** chooses one by x3270's labels,
  `-efont NAME` starts in one, and Save Changed Options saves it as `efont`. About names the font
  in use.
- **View → Bigger and Smaller now step through every font at every whole-number scale** that fits
  the screen, ordered by size, so the steps are finer than whole scales of one font. From the
  default, Bigger now goes to `3270gt16` (9x16) rather than `3270` at twice the size. Fit Window
  keeps the font in use.
- APL, and the other characters only the `3270` font has, now draw in every font: the other six
  borrow them from `3270`.
- The web gateway takes `-efont NAME`: the one font every browser it serves draws, and the cell
  its `-oversize auto` measures in.

### Bug fixes

- Characters a host sends behind a Graphic Escape (the `GE` order, or `RA` with a GE fill: APL,
  and GE box-drawing characters) are no longer shown as the unrelated character with the same
  byte in the session's code page (APL alpha as `^`), in any front end. The GUI and the browser
  draw them from the font's APL page, as x3270 does. The TUI, copy and the CLI's `Ascii()` give
  their Unicode characters (`⍺`, `┌`, `─`), and a byte with no Unicode equivalent is a space.
- Read Buffer and Read Modified send a Graphic Escape character back behind its `GE` order, so the
  host reads the character it wrote, not a different one.
- Resizing the GUI or browser window while an error message is shown keeps the message up,
  re-wrapped to the new size, instead of drawing the old screen over it. In the GUI the View size
  commands are refused while a message is shown, so before this a resize could leave them doing
  nothing with no message left to say why.

### Other changes

- A Graphic Escape position the operator erases with Erase EOF stays a GE position, as in x3270,
  and draws blank. x3270 draws a stipple there; that difference is deliberate.
- The CLI's `ScreenJson` marks a Graphic Escape cell with `"ge":true`. Every other cell prints as
  before.
- The fonts' licence notices, every font's verbatim (one of them Network Computing Devices'
  notice for `3270-20`, its `10x20`), are in `LICENSE-3270-font.txt`, which now ships in
  `@tn3270/canvas`'s `dist/` and in the GUI's bundle.
- `@tn3270/canvas` bakes one atlas per font, `atlas-<font>.{bin,json}`, and `readAtlas` takes a font
  name; `ATLAS_FILES` is gone. The package has no stable API, so only a direct importer notices.
