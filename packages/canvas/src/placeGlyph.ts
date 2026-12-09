import type { Glyph } from './bdf.js';
import type { CellBox } from './fillGlyph.js';
import { stretch } from './fillGlyph.js';

/**
 * Fit a DONOR glyph into a font's cell (15c spec section 2, "The placement rule"). Not B3's APL
 * rule: that one stretches whenever the widths differ, which would duplicate a column of every
 * 8-wide Terminus letter to fill 9. Here: the largest whole k >= 1 with k*src.width <= dst.width
 * and k*src.height <= dst.height; scale by k, centre horizontally (an odd leftover pixel on the
 * right), baseline on the destination's baseline (fillGlyph's formula, clamped into the cell).
 * With no such k (5x8 from 6x12; Thai's 8x16 into 7x12 or 9x14), B3's nearest-neighbour stretch
 * -- shared with `fillGlyph`, which exports it for exactly this reuse, rather than a second copy
 * of the same formula here.
 */
export function placeGlyph(glyph: Glyph, src: CellBox, dst: CellBox): Glyph {
  if (glyph.rows.length !== src.height || glyph.rows.some((r) => r.length !== src.width)) {
    throw new Error(`placeGlyph: the glyph is not ${src.width}x${src.height}, the source cell`);
  }
  let k = 0;
  while ((k + 1) * src.width <= dst.width && (k + 1) * src.height <= dst.height) k++;
  if (k === 0) return stretch(glyph, src, dst);
  const rows = Array.from({ length: dst.height }, () => new Uint8Array(dst.width));
  const left = Math.floor((dst.width - k * src.width) / 2);
  const tall = k * src.height;
  const wanted = (dst.height - dst.descent) - k * (src.height - src.descent);
  const top = Math.min(Math.max(wanted, 0), dst.height - tall);
  for (let y = 0; y < tall; y++) {
    const from = glyph.rows[Math.floor(y / k)]!;
    for (let x = 0; x < k * src.width; x++) rows[top + y]![left + x] = from[Math.floor(x / k)]!;
  }
  return { rows };
}

/**
 * Unifont's half-width convention. Unifont's BDF declares one `FONTBOUNDINGBOX` for the whole
 * font -- 16x16 for the Thai block -- so `parseBdf` normalizes EVERY glyph to a 16-wide cell,
 * including the ones Unifont itself draws 8 pixels wide, left-aligned in that box (BDF's `BBX`
 * says so; `parseBdf` pads the rest with zero columns). Feeding one of those straight to
 * `placeGlyph` as a 16-wide source would place it at Unifont's own donor weight (8x16) only by
 * accident of geometry, and feeding it as a literal 16-wide glyph would squash a half-width
 * character to fill the whole cell. A real 16-wide glyph exists too (U+0E5B, THAI CHARACTER
 * KHOMUT) and must NOT be narrowed, or half of it is discarded.
 *
 * So: when `src.width` is even and every row's ink (if any) lies entirely in the left
 * `src.width / 2` columns, return the glyph cropped to that left half, with a matching halved
 * `CellBox`; a BLANK glyph has no ink anywhere and so counts as narrow (vacuously) -- a blank
 * Unifont cell is still 8 wide, not 16. Otherwise -- odd width, or ink reaching column
 * `src.width / 2` or beyond (U+0E5B) -- both arguments come back unchanged, so a caller can
 * always pass this function's result straight into `placeGlyph`.
 *
 * Pure, like `placeGlyph`. The bake (`scripts/build-atlas.mjs`) must call this ONLY for a glyph
 * that actually came from the Unifont donor (`THAI_DONOR`), never for one from a Terminus donor
 * file: this is not a no-op for Terminus. Several Terminus glyphs -- `ter-u12n`'s Hebrew
 * vav/yod/final-nun and its right single quote, among others -- also keep all their ink in the
 * left half of their own even-width cell, so calling this on them too (a bug found in final
 * review 2026-12-09) wrongly crops them before `placeGlyph` ever runs: the stretch into
 * `3270gt8` draws a right-edge bar instead of the letter, and the fit into `3270-12` draws the
 * letter shifted two pixels right of Terminus's own design.
 */
export function narrowed(glyph: Glyph, src: CellBox): { glyph: Glyph; src: CellBox } {
  if (src.width % 2 !== 0) return { glyph, src };
  const half = src.width / 2;
  const isNarrow = glyph.rows.every((row) => {
    for (let x = half; x < src.width; x++) if (row[x]) return false;
    return true;
  });
  if (!isNarrow) return { glyph, src };
  return {
    glyph: { rows: glyph.rows.map((row) => row.slice(0, half)) },
    src: { width: half, height: src.height, descent: src.descent },
  };
}
