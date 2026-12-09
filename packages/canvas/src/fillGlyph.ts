/**
 * Fit a glyph from one font's cell into another's: how a font without APL borrows `3270`'s.
 *
 * WHY THIS EXISTS. Only `3270.bdf` has APL and pages 1-2 (431 codes); the other six x3270 fonts
 * have 312 or 314 and lack the rest. x3270 treats each of the six as an extended 3270 font,
 * because it has codes above 255 (x3270/screen.c:5283), so `apl_display_char`
 * (screen.c:1442) draws GE at page 1 in it, and a code the font lacks shows as the X server's
 * default character, a stipple. (Its `apl_to_ldisplay` line-drawing fallback is only for fonts
 * with no codes above 255, which none of these is.) We borrow `3270`'s own glyph instead, at
 * bake time: a deliberate improvement on x3270's stipple, so every atlas carries the same 431
 * codes and the renderer needs no per-font logic. The bake (`scripts/build-atlas.mjs`) calls
 * this for each code a font lacks.
 *
 * THE RULE (spec 2026-11-30, Amendment 2026-12-01 item 1), chosen after a rendered comparison:
 *
 * - EXACT when some whole k >= 1 gives `k * src.width === dst.width` AND
 *   `k * src.height <= dst.height`. The glyph is scaled by k and placed so its baseline lands on
 *   the destination's: `top = (dst.height - dst.descent) - k * (src.height - src.descent)`,
 *   clamped into the cell. Of x3270's fonts that is `3270gt16` (9x16, k = 1) and `3270gt32`
 *   (18x32, k = 2): byte-identical APL, on the line.
 * - Otherwise a nearest-neighbour STRETCH to the whole cell:
 *   `out[y][x] = rows[floor(y * src.height / dst.height)][floor(x * src.width / dst.width)]`.
 *   That is `3270gt8` (5x8), `3270-12` (7x12), `3270-20` (10x20) and `3270gt24` (14x24).
 *
 * THE CONDITION IS ON WIDTH, NOT HEIGHT, and that is the point of it. 14 rows fit in 20 and in 24
 * too, but 9 columns do not fill 10 or 14: a height-only test would draw APL in `3270-20` and
 * `3270gt24` as a narrow glyph with an empty stripe down its right side, which the comparison
 * rejected. `fillGlyph.test.ts`'s 10x20 and 14x24 cases pin that; its 9x12 case pins the height
 * half (9 fills 9, but 14 rows do not fit 12, so that cell stretches).
 *
 * Pure, and free of `node:` imports: the bake imports the compiled `dist/fillGlyph.js` directly.
 */
import type { Glyph } from './bdf.js';

/** A font's cell: `width` x `height` pixels, `descent` of them below the baseline. */
export interface CellBox { readonly width: number; readonly height: number; readonly descent: number }

/**
 * EXACT when some whole k >= 1 gives k*src.width === dst.width and k*src.height <= dst.height:
 * scale k, placed so the source baseline lands on the destination baseline
 * (top = (dst.height - dst.descent) - k*(src.height - src.descent), clamped into the cell);
 * otherwise nearest-neighbour STRETCH to the whole cell:
 * out[y][x] = glyph.rows[floor(y*src.height/dst.height)][floor(x*src.width/dst.width)].
 *
 * Throws when the glyph's rows are not `src.height` rows of `src.width`: a glyph from the wrong
 * font would otherwise be sampled out of range and come out as silent blanks.
 */
export function fillGlyph(glyph: Glyph, src: CellBox, dst: CellBox): Glyph {
  if (glyph.rows.length !== src.height || glyph.rows.some((r) => r.length !== src.width)) {
    throw new Error(`fillGlyph: the glyph is not ${src.width}x${src.height}, the source cell`);
  }
  const k = exactScale(src, dst);
  return k === undefined ? stretch(glyph, src, dst) : place(glyph, src, dst, k);
}

/** The whole k with k*src.width === dst.width and k*src.height <= dst.height, if there is one. */
function exactScale(src: CellBox, dst: CellBox): number | undefined {
  if (dst.width % src.width !== 0) return undefined;
  const k = dst.width / src.width;
  return k >= 1 && k * src.height <= dst.height ? k : undefined;
}

function blank(dst: CellBox): Uint8Array[] {
  return Array.from({ length: dst.height }, () => new Uint8Array(dst.width));
}

function place(glyph: Glyph, src: CellBox, dst: CellBox, k: number): Glyph {
  const rows = blank(dst);
  const tall = k * src.height;
  const wanted = (dst.height - dst.descent) - k * (src.height - src.descent);
  const top = Math.min(Math.max(wanted, 0), dst.height - tall);
  // No range guards, on purpose: exactScale guarantees k*src.width === dst.width and
  // tall <= dst.height, so top + y is always a row of the cell. If that precondition is ever
  // broken, rows[top + y] is undefined and the write throws, rather than cropping silently.
  for (let y = 0; y < tall; y++) {
    const out = rows[top + y]!;
    const from = glyph.rows[Math.floor(y / k)]!;
    for (let x = 0; x < dst.width; x++) out[x] = from[Math.floor(x / k)]!;
  }
  return { rows };
}

/**
 * Nearest-neighbour stretch to the whole cell, exported so `placeGlyph.ts` (Task 4) shares this
 * one copy rather than keep a second: its own "no whole k fits" case (5x8 from 6x12; Thai into
 * 7x12 and 9x14) is the identical B3 formula, and `placeGlyph` has already run the same
 * glyph/src shape check `fillGlyph` runs above, so calling straight into this is safe.
 */
export function stretch(glyph: Glyph, src: CellBox, dst: CellBox): Glyph {
  const rows = blank(dst);
  for (let y = 0; y < dst.height; y++) {
    const from = glyph.rows[Math.floor((y * src.height) / dst.height)]!;
    const out = rows[y]!;
    for (let x = 0; x < dst.width; x++) out[x] = from[Math.floor((x * src.width) / dst.width)]!;
  }
  return { rows };
}
