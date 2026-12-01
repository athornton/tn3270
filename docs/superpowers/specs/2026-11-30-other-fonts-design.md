# B3: other fonts — design

2026-11-30. Roadmap 15b, part B3 (README *Remaining*). Parity rows `emulator-font` (missing) and
`window-size-and-font-scale` (partial). Decisions below are the user's, made in the brainstorm of
2026-11-30; each says which option was chosen over which.

## What x3270 does (read from suite3270-4.5, not memory)

- **The Font menu** is built from `emulatorFontList` (`x3270/fb-x3270:151-158`): seven bitmap
  fonts, each `#resize`, labelled:

  | label (x3270's)        | font       | cell  |
  |------------------------|------------|-------|
  | 3270 Font (14 point)   | `3270`     | 9×14  |
  | 8-point Font           | `3270gt8`  | 5×8   |
  | 12-point Font          | `3270-12`  | 7×12  |
  | 16-point Font          | `3270gt16` | 9×16  |
  | 20-point Font          | `3270-20`  | 10×20 |
  | 24-point Font          | `3270gt24` | 14×24 |
  | 32-point Font          | `3270gt32` | 18×32 |

  Cells are each BDF's `FONTBOUNDINGBOX`. The `…b` bold files are not needed: intensify is an
  overstrike here as in x3270 (`blit.ts`, x3270/screen.c:2917-2921).
- **Only `3270` has APL** (CHARSET_ENCODING "1a", 431 glyphs). The other six are encoding "1" with
  312 glyphs: they lack 117-119 CG codes, all in 257-505 (pages 1 and 2: APL and the rest). x3270
  draws APL in such a font through `apl_to_ldisplay` (`x3270/screen.c:1442, 2513, 2586`): a
  line-drawing approximation where one exists, otherwise a SPACE.
- **Licences.** Our `3270.bdf` is byte-identical to x3270's and covered by
  `packages/canvas/assets/LICENSE-3270-font.txt`. Five of the six new fonts carry no copyright of
  their own, so they come under the same x3270 licence. **`3270-20` is NCD's 10x20**
  (`COPYRIGHT "Copyright 1989-1991 Network Computing Devices, Inc."`). Its notice is permissive:
  use, copy, modify and distribute, provided the notice appears in all copies and in supporting
  documentation. The atlas bake drops BDF comments, so that notice must be added to the font
  licence file, which ships with the package.

## Decisions

1. **A size ladder** (chosen over: font and scale independent; x3270's font list only). Bigger and
   Smaller step through every (font, whole-number scale) pair in order of cell size, so the size
   steps are finer than whole scales of one font, and x3270's font list is part of the same
   control.
2. **APL in a font without it is borrowed from `3270`** (chosen over: x3270's line-drawing-or-space;
   our missing-glyph solid box). The rule, decided after a rendered comparison of the six sizes
   (`~/scratch/fontcmp/cmp.png`): **fit exactly where a whole-number scale of 9×14 fills the
   cell's height, otherwise stretch** by nearest neighbour. That makes 9×16 (1×) and 18×32 (2×)
   exact on the target's baseline, and the other four stretched. 5×8 at 1× is accepted as rough
   (APL at 5×8 is legible only from the ladder's 10×16 up).
3. **GUI gets the ladder, the menu and the preference; the web gateway gets `-efont` only**
   (chosen over: GUI only; ladder in the browser as well). The gateway serves the one chosen font to
   every browser; nothing changes in the page.
4. **Default unchanged** (chosen over: Fit choosing from the whole ladder). With no font and no
   scale chosen, Fit draws `3270` at the largest whole-number scale that fits, exactly as today.

## Design

### 1. Fonts and atlases (`packages/canvas`)

- Vendor `3270gt8.bdf`, `3270-12.bdf`, `3270gt16.bdf`, `3270-20.bdf`, `3270gt24.bdf` and
  `3270gt32.bdf` from suite3270-4.5 `x3270/` into `packages/canvas/assets/`, beside `3270.bdf`,
  byte-identical. Append the NCD notice, verbatim from `3270-20.bdf`'s comments, to
  `LICENSE-3270-font.txt` with a line naming the file it covers.
- `scripts/build-atlas.mjs` bakes one atlas per font, `dist/atlas-<name>.{bin,json}`; the existing
  `atlas.{bin,json}` names go (one naming rule, no special case for `3270`). Every caller of
  `readAtlas` and `ATLAS_FILES` moves to the name-taking form.
- **The APL fill happens at bake time.** For each CG code `3270` has and a font lacks, the font's
  atlas gets `3270`'s glyph, fitted or stretched by Decision 2's rule. Every atlas then holds
  the same 431 codes and the same `index` key set, so `cg.ts`, `drawlist.ts` and the OIA need no
  per-font logic, and a lookup miss stays the solid box it is today. The fill rule is a pure
  function in `src/` (`fillGlyph(src, srcCell, dstCell, dstDescent)`), unit-tested, and the
  bake script calls it.
- `readAtlas(name = '3270')` reads one atlas. An unknown name is an error listing the seven.
  `FONT_NAMES` (ordered as x3270's menu) and each font's label are exported from one place.

### 2. The ladder and the View menu (`packages/gui`)

- **A step is `{ font, scale }`.** The ladder is every (font, scale ≥ 1) whose screen fits the
  whole work area (Bigger's existing bound, `viewScale.ts`, applied per step), sorted by cell
  height, then width. **Exact collisions keep the lower scale**: six exist at scales up
  to 6, all a smaller font at 2× equal to a larger one at 1× (`3270-12`×2 = `3270gt24` = 14×24,
  `3270gt16`×2 = `3270gt32` = 18×32, and their multiples), and the native drawing wins. The ladder
  is a pure function in a new `fontLadder.ts`, beside `viewScale.ts`.
- **Bigger / Smaller** (`Ctrl-=` / `Ctrl--`) move one step from the step being drawn, switching
  the atlas if the font changes, and resize the window as they do now. At either end they are
  disabled, as now.
- **Fit Window** (`Ctrl-0`) clears the scale choice: the current font at its largest
  whole-number scale that fits 80% of the work area (today's Fit rule). With no font chosen, that
  is `3270`, so the default look is unchanged (Decision 4).
- **View → Font** is a radio submenu with x3270's labels in x3270's order. Choosing one sets the
  font and clears the scale (so it draws at that font's Fit). Electron radio rule: write only the
  true item (`checked=false` checks a radio in Electron 44).
- **Switching** sends the new atlas over the existing `atlas` IPC; `renderer.ts`'s `onAtlas`
  already replaces it and repaints. A switch never touches the session or the connection.
  **To verify while planning:** every cache derived from the atlas or its cell size (the tinted
  glyph images behind `opts.tinted`, selection's pixel-to-cell maths, the keyboard and keypad
  windows if they read the atlas, `-oversize auto`'s measure cell) is rebuilt on a switch.
- **Not done; the parity row says so:** x3270's Other… (any X font name), the `SetFont()` action
  and `suppressFontMenu`.

### 3. Flags, preferences and the gateway

- **`-efont NAME`** in the GUI and the web gateway, validated against `FONT_NAMES` (a usage error
  naming the seven otherwise), and listed in each `--help`.
- **The GUI saves two keys, `efont` and `scale`**, through the B1 preferences store (argv tokens,
  like every other key). The ladder position is derived, never stored. Absent `efont` means
  `3270`; absent `scale` means Fit (as today).
- **The gateway** reads the named atlas at startup and sends it in its `atlas` message. Its
  `-oversize auto` measure uses that atlas's cell.

### 4. Testing

Each check gets a control that shows it failing on the defect it is for.

- **Unit:** `fillGlyph` (an APL cell in `3270gt16` byte-equal to `3270`'s on the baseline; an
  18×32 cell equal to `3270`'s at 2×; the stretch's exact pixels for one glyph at 14×24); the bake
  (each atlas has all 431 codes and `3270`'s `index` key set); the ladder (ordering, the six
  collisions resolved to the lower scale, the bound); `-efont` and the preference round-trip;
  View → Font's states.
- **GUI goldens under Xvfb**, raw-bitmap hash as now: the replay trace in each font at scale 1,
  plus one screen with APL in a non-APL font. Bigger/Smaller crossing a font boundary in a
  scripted run (window size and atlas both change).
- **Browser:** one `browser-shot` case with the gateway's `-efont`.
- **Parity:** `emulator-font` → partial (gap: no Other…, `SetFont()`, `suppressFontMenu`);
  `window-size-and-font-scale` stays partial, its gap shrinking to "no fixed-size setting; Snap
  is under View, not Options". Edited in `checklist.yaml` and rendered, never in `parity.md` by hand.

## Amendment 2026-12-01: corrections from reading the code before planning

Five readers mapped the code this touches (canvas atlas pipeline, renderer caches, GUI view and
scale, web gateway, harnesses). Where the design above is wrong, this section wins.

1. **The APL rule, stated exactly.** "A whole-number scale fills the cell's height" was not what
   the comparison showed (14 rows do not fill 16). The rule: **exact when some whole k gives
   9k = the cell's width and 14k ≤ its height**, placed on the target's baseline; otherwise
   nearest-neighbour stretch to the whole cell. It selects the same two fonts (9×16 at k=1,
   18×32 at k=2).
2. **Licences.** Every new font carries its OWN notice in its BDF comments, not only `3270-20`:
   Paul Mattes and GTRC notices on `3270gt8`, `3270gt16`, `3270gt24`, `3270gt32` and `3270-20`
   (BSD text); NCD's permission notice on `3270-20`; and a different, permission-style Paul
   Mattes notice on `3270-12`. **And `LICENSE-3270-font.txt` does not ship today**: canvas's
   `files` is `["dist", "README.md"]` and the GUI bundle omits it. So: the licence file carries
   every font's notice verbatim, the bake copies it into `dist/`, the GUI bundle copies it into
   `app/`, and a test pins both (and that each font's notice is in the file).
3. **`3270-12` has 314 glyphs** (it has codes 364-365), missing 117 of `3270`'s codes; the other
   five have 312 and miss 119. No font has a code `3270` lacks, so the filled atlases do share
   `3270`'s 431-code index.
4. **`readAtlas` takes a directory today** (`readAtlas(dir = here)`), which the GUI bundle needs
   (`layout.atlasDir`). The new form is `readAtlas(name = '3270', dir = here)`, and the fixed
   `ATLAS_FILES` object becomes a name-taking `atlasFiles(name)`; the bundle copies and verifies
   all seven pairs.
5. **The renderer does NOT handle a second atlas today.** Its tinted-glyph cache is keyed by colour
   only and never cleared, so a switch would keep drawing the old font's bitmaps. `onAtlas` must
   clear it, ignore tint builds still in flight from the old atlas, and the main process must send
   a fresh frame (laid out in the new cell size) right after the new atlas.
6. **The ladder needs an explicit fit test**: `bestScale` never returns below 1, so "fits the work
   area" cannot be read off it. When no step fits (a display smaller than every font at 1×),
   Bigger and Smaller are disabled and the window draws as today.
7. **Test infrastructure the design assumed but does not exist:** no fixture contains APL (a
   synthetic trace with GE orders is added, with its screen golden); `shot.mjs` CREATES a missing
   golden and passes, so new goldens are committed and the case list is pinned; the Xvfb screen
   is 1280×1024, too narrow for `3270gt32` at 1× (1440 px), so the font goldens need a larger
   screen; nothing scripts the View menu today, so the ladder harness is new; the staleness check
   ignores BDFs and the bake script, so it is extended.
8. **About** names the font in a hard-coded string; it shows the font in use.
9. **GE characters are drawn at page 1, as x3270 does** (the user, 2026-12-01, chosen over
   narrowing B3 and leaving GE for later). Found while planning: core stores a Graphic Escape
   character as an ordinary byte (`stream/execute.ts:504-513`, and `ra`'s GE flag is ignored at
   :515-522), `Cell` has no GE mark, and the canvas maps every cell through page 0
   (`drawlist.ts:150`), so any APL or GE character a host sends draws as the unrelated page-0
   glyph with the same byte, and the APL fill above could never be seen. x3270 draws GE byte `e` at
   CG `0x100 | ebc2cg0[e]` (`x3270/screen.c:1442-1446`). So: core marks GE cells (set by `ge` and
   by `ra` with GE; cleared wherever x3270 clears its GE character set on a cell), the snapshot
   carries the mark, and the draw list maps a GE cell to page 1. Copy text for a GE cell follows
   x3270's cut path. The TUI keeps drawing GE cells as today unless x3270's behaviour makes that
   wrong; the task states which.
10. **Decided with the user, 2026-12-01, while planning:**
    - **A GE null (`0x00`) draws blank**, a declared deviation: x3270 draws its default stipple
      there, so an Erase EOF over an APL field leaves a row of stipples.
    - **While an error message is on screen, all five View size commands are refused** (Bigger,
      Smaller, Fit, Snap, Font): even a same-font resize repaints over the message. The items stay
      enabled; the refusal keeps the message visible.
    - **No real host screen with GE is known yet** (0 GE and 0 RA-with-GE orders in the four
      committed traces); the synthetic trace is the witness until the user finds one.
11. **Corrections found while writing the plan (2026-12-01):**
    - **What x3270 does with APL in the six fonts** (this spec's first section was wrong):
      `apl_to_ldisplay` is only for fonts with no codes above 255. x3270 sets `extended_3270font`
      for any font with codes above 255 (`x3270/screen.c:5283`), which all six have, so it draws GE
      at page 1 in every one of them, and the APL glyphs they lack show as the X server's default
      character (a stipple). Decision 2 (borrow from `3270`) is therefore a deliberate improvement
      on x3270, not a different fallback. A GE byte with no page-1 glyph in ANY font (113 of 256)
      draws the font's DEFAULT_CHAR, 514, as x3270 shows, not the solid box.
    - **Copy text for a GE cell** is x3270's `apl2uc` with the underscored alphabet folded, except
      that a byte with no translation copies as a space, as s3270 and c3270 do, not as x3270's
      private-use `UPRIV_GE_00 + byte`, which only x3270's paste reads back.
    - **The larger Xvfb screen of item 7 is withdrawn:** a 1440×800 window is captured whole on
      the 1280×1024 screen (measured at `37b3d22`), and a screen 1920 or more wide would move Fit
      for the existing goldens.
    - **Out of scope, its own parity row later:** an SA or SFE character-set attribute of F1 (APL),
      which x3270 also draws from page 1 (`ctlr.c:1863`, `:1926`); we drop that attribute today.
