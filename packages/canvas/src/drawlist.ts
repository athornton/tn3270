/**
 * Turn a screen snapshot plus its resolved attributes into per-cell draw instructions.
 *
 * THIS FILE RUNS IN THE MAIN PROCESS ONLY. `renderer.js` reaches it through `import type`
 * alone, which erases, so the value import above cannot reach the browser. Task 4 pins that.
 *
 * ## PURE, AND THAT IS THE POINT
 *
 * This is where reverse video, the cursor, color and the hidden-field rule are decided,
 * and it is testable with no canvas, no Xvfb and no Electron. `render.ts` in the TUI is
 * built the same way -- it returns a string and lets the caller write it -- and that is
 * what made the TUI's output diffable and its tests fast. Putting these decisions inside a
 * canvas call would put every one of them behind a screenshot.
 *
 * ## WHY IT TAKES BOTH THE SNAPSHOT AND THE RESOLVED CELLS
 *
 * They are parallel arrays and each has half of what a glyph needs. `resolve()` gives
 * color and the attribute flags but its `text` is a STRING, while the atlas is indexed by
 * the font's Character Generator codes, reached from the EBCDIC byte that only the raw
 * snapshot carries. Zipping them by index costs nothing and avoids a Unicode round trip
 * that would lose APL. The design assumed `resolve()` alone would do; it does not.
 *
 * ## THE HIDDEN-FIELD RULE IS A SECURITY REQUIREMENT, NOT A DETAIL
 *
 * core's comment on `ResolvedCell.hidden`: it "is the ONLY thing standing between a
 * password field and the screen", and neither `text` nor the snapshot's `ebcdic` is
 * pre-redacted. A renderer that draws the glyph without checking this puts the password on
 * screen -- and in this project's case into committed screenshot goldens. Blanked here,
 * matching the TUI at `render.ts:369`.
 *
 * ## `AtlasGeometry` AND `DrawCell` ARE NOT DECLARED HERE ANY MORE
 *
 * They are in `geometry.ts`, which imports no sibling. They were here, and `cg.ts`, `assets.ts`
 * and `blit.ts` all took them from here with `import type` -- while this module value-imports
 * `column` from `cg.ts`. That is an import cycle in the type position: harmless while the imports
 * erase, and a module-initialization ordering bug the day one of them becomes a value. See
 * `geometry.ts` and the guard in `test/module-cycles.test.ts`.
 *
 * `keypad.ts` WAS THE OTHER HALF OF THAT CYCLE and is gone (2026-10-06): neither front end draws
 * a keypad into the canvas any more, so `keypadRegion` had no consumer. `DrawList` named its
 * `KeypadRegion`, which was the stated reason the type could not live in a leaf module -- that
 * reason has now expired, and moving `DrawList` into `geometry.ts` is a tidy somebody could do.
 * Not done here: this change is already deleting a shipped feature's worth of code, and mixing a
 * type move into it would make the diff harder to read than the tidy is worth.
 */

import {
  CODE_PAGES, DEFAULT_CODE_PAGE, cp037, Color, type CodePage, type ResolvedCell, type Rgb,
  type ScreenSnapshot,
} from '@tn3270/core';
import { schemeRgb, type Scheme } from '@tn3270/frontend';
import { ebcdicToCg, column, CG_PAGE_1, CG_DEFAULT_CHAR, CG_BOXSOLID } from './cg.js';
import { unicodeToCg } from './uni2cg.js';
import type { AtlasGeometry, DrawCell } from './geometry.js';

export interface DrawList {
  readonly cells: readonly DrawCell[];
  /**
   * Absent when no OIA text was supplied, and the height then omits its row.
   *
   * `cells` is the OIA rendered THROUGH THE SAME ATLAS as the screen, not text for the
   * canvas to typeset. That is not cosmetic consistency: `fillText` would pull in a system
   * font, and font rasterisation is exactly the machine-dependent thing that would stop
   * screenshot goldens being byte-reproducible. `text` is kept alongside for debugging and
   * for tests to assert against something readable.
   */
  readonly oia?: {
    readonly text: string;
    readonly y: number;
    readonly cells: readonly DrawCell[];
  };
  readonly width: number;
  readonly height: number;
  /**
   * The cursor bar's color when fixed, x3270's `useCursorColor`; absent means the cursor cell's
   * own foreground, x3270's default. A list field rather than a cell field because there is one
   * cursor; `blit.ts` reads it.
   */
  readonly cursorColor?: Rgb;
}

/**
 * x3270's `cursorColor` default, the X11 name `red` (`x3270/resources.c:240-241`), used when
 * `useCursorColor` is on (`:258-259`, off by default). X11 red, not the scheme's red: x3270
 * allocates the name, not a 3279 color.
 */
export const FIXED_CURSOR_RGB: Rgb = Object.freeze([255, 0, 0] as const);

/** `drawList`'s options. `cursorColor`: draw the cursor in `FIXED_CURSOR_RGB`. */
export interface DrawListOptions {
  readonly cursorColor?: boolean;
}

/** EBCDIC space, which is what a hidden cell draws instead of its own character. */
const EBCDIC_SPACE = 0x40;

/**
 * One cell's atlas column (15c, x3270's `font_index`, x3270/screen.c:2492-2506).
 *
 * A GE CELL DRAWS FROM PAGE 1, by its RAW byte: x3270 draws GE byte `e` as CG `0x100 |
 * ebc2cg0[e]` (`apl_display_char`, x3270/screen.c:1442-1446, and the `CS_BASE | CS_GE` case at
 * :2772-2777), and `ebcdicToCg` is `ebc2cg0` (cg.ts). Not through the page: a GE byte is a CP310
 * code, which no session code page reinterprets.
 *
 * A PAGE-1 CODE THE FONT LACKS draws `CG_DEFAULT_CHAR` (514, a stipple), as x3270 shows: its X
 * server draws `3270.bdf`'s `DEFAULT_CHAR` for a missing code. Not `column()`'s solid-box fallback.
 *
 * A GE NULL DRAWS AS AN ORDINARY NULL, a DECLARED DIFFERENCE from x3270. x3270 lets a null through
 * to the draw (x3270/screen.c:3244-3247 excludes only spaces), turns `CS_GE` into `CS_APL`
 * (:3285-3286) and draws CG 0x100, which `3270.bdf` lacks, so it shows the stipple; Erase EOF keeps
 * `CS_GE` (kybd.c:3031), so an erased APL field is a row of stipples there. That stipple is an
 * artefact of a missing glyph, not a designed marker, and a null is no character, so we draw it
 * blank. A GE space needs no rule: page 1's 0x110 is `apl_space`, blank.
 *
 * EVERY OTHER CELL (bytes 0x40-0xFE) is read through the session's page to a Unicode code point,
 * then drawn: from the 3270 font when `3270cg-1a` (`uni2cg.ts`) has it, else from the atlas's
 * donor glyphs (`atlas.uni`, baked per font), else the solid box. Bytes below 0x40 and 0xFF go
 * straight through `ebcdicToCg`, as before: they are controls and page-independent (x3270 blanks
 * most of them; a declared difference, out of scope here).
 *
 * @internal Exported for a direct unit test (`drawlist.test.ts`'s `b < 0x40` boundary case); not
 * part of the package's public `index.ts`.
 */
export function glyphFor(
  raw: ScreenSnapshot['cells'][number], page: CodePage, atlas: AtlasGeometry,
): number {
  if (raw.ge === true && raw.ebcdic !== 0x00) {
    const cg = CG_PAGE_1 | ebcdicToCg(raw.ebcdic);
    return column(atlas, atlas.index[cg] === undefined ? CG_DEFAULT_CHAR : cg);
  }
  const b = raw.ebcdic ?? EBCDIC_SPACE;
  if (b < 0x40 || b === 0xff) return column(atlas, ebcdicToCg(b));
  const u = page.toUnicode(b).codePointAt(0)!;
  const cg = unicodeToCg(u);
  if (cg !== undefined) return column(atlas, cg);
  return atlas.uni?.[u] ?? column(atlas, CG_BOXSOLID);
}

// `scheme` comes BEFORE `oiaText`: an existing call passing OIA text positionally would
// otherwise silently take it as the scheme, with no type error and no failing test.
//
// A SIXTH `showKeypad` PARAMETER WAS HERE AND IS GONE (2026-10-06). It was appended and defaulted
// to off for exactly the reason above -- so existing callers kept their meaning -- and both front
// ends now draw their keypad as real HTML controls instead, so nothing ever passed `true`.
// Removing it rather than leaving a parameter no caller sets: a defaulted flag that cannot be
// turned on is a reader trap, and `tsc` catches every stale `true` at the call site.
export function drawList(
  snapshot: ScreenSnapshot,
  resolved: readonly ResolvedCell[],
  atlas: AtlasGeometry,
  scheme: Scheme,
  oiaText?: string,
  // SIXTH, after `oiaText`, for the positional reason given above `scheme`.
  opts: DrawListOptions = {},
): DrawList {
  const blank = column(atlas, ebcdicToCg(EBCDIC_SPACE));
  const page = (snapshot.codePage !== undefined ? CODE_PAGES.get(snapshot.codePage) : undefined)
    ?? DEFAULT_CODE_PAGE;
  const cells: DrawCell[] = [];

  for (let i = 0; i < snapshot.cells.length; i++) {
    const raw = snapshot.cells[i]!;
    const r = resolved[i]!;
    const row = Math.floor(i / snapshot.cols);
    const col = i % snapshot.cols;

    // Reverse video swaps the pair rather than picking a fixed inverse: the cell's own
    // colors are what a 3279 inverts.
    const fg = schemeRgb(scheme, r.reverse ? r.bg : r.fg);
    const bg = schemeRgb(scheme, r.reverse ? r.fg : r.bg);

    cells.push({
      x: col * atlas.cellWidth,
      y: row * atlas.cellHeight,
      glyph: r.hidden ? blank : glyphFor(raw, page, atlas),
      fg,
      bg,
      cursor: i === snapshot.cursor,
      underline: r.underscore,
      blink: r.blink,
      intensify: r.bold,
    });
  }

  const rows = snapshot.rows + (oiaText !== undefined ? 1 : 0);
  const oiaY = snapshot.rows * atlas.cellHeight;
  return {
    cells,
    ...(oiaText !== undefined
      ? {
        oia: {
          text: oiaText,
          y: oiaY,
          cells: oiaCells(oiaText, oiaY, snapshot.cols, atlas, scheme),
        },
      }
      : {}),
    ...(opts.cursorColor === true ? { cursorColor: FIXED_CURSOR_RGB } : {}),
    width: snapshot.cols * atlas.cellWidth,
    // SCREEN PLUS THE OIA's ROW, AND NOTHING ELSE NOW. A `keypadY + keypad.height` branch was here
    // until 2026-10-06 and the keypad was the only thing that ever made the drawing taller than
    // its rows; `rows` already counts the OIA's row when there is one, so this one expression
    // covers both cases. `gui/src/main.ts`'s `fit` sizes the window from this, which is why the
    // keypad had to live in the draw list at all -- a renderer-owned one would have left main
    // unaware the drawing had grown and the Electron page is `overflow:hidden`, so it would have
    // been clipped. That whole argument is moot now: the keypad is a separate WINDOW in Electron
    // and an overlay in the browser, and neither changes this height.
    height: rows * atlas.cellHeight,
  };
}

/**
 * The OIA as atlas cells on the row below the screen buffer.
 *
 * Neutral white on black, which is a presentation choice rather than a protocol fact: the
 * OIA is OUR chrome, not one of the host's 1920 cells, so nothing in the data stream says
 * what color it should be. Truncated at the screen width rather than wrapped, because a
 * status line that reflowed would move the screen.
 */
function oiaCells(
  text: string, y: number, cols: number, atlas: AtlasGeometry, scheme: Scheme,
): readonly DrawCell[] {
  const fg = schemeRgb(scheme, Color.NEUTRAL_WHITE);
  const bg = schemeRgb(scheme, Color.NEUTRAL_BLACK);
  const out: DrawCell[] = [];
  const chars = [...text].slice(0, cols);
  for (let i = 0; i < chars.length; i++) {
    out.push({
      x: i * atlas.cellWidth,
      y,
      glyph: column(atlas, ebcdicToCg(cp037.fromUnicode(chars[i]!))),
      fg,
      bg,
      cursor: false,
      underline: false,
      blink: false,
      intensify: false,
    });
  }
  return out;
}
