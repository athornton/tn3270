import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseBdf, type Glyph } from '../src/bdf.js';
import { fillGlyph, type CellBox } from '../src/fillGlyph.js';

/**
 * The APL fill rule against REAL glyphs from the vendored `3270.bdf`, into the cell boxes of
 * x3270's other six fonts. The boxes are written inline (each BDF's `FONTBOUNDINGBOX` width,
 * height and -y offset, read from suite3270-4.5 `x3270/*.bdf` on 2026-12-01), so this file does
 * not need the six BDFs vendored.
 *
 * EVERY EXPECTED BITMAP BELOW IS HAND-DECODED, never computed with the rule under test.
 * `apl_rho` is CG 313 (`3270.bdf`: `STARTCHAR apl_rho`, `ENCODING 313`, `BBX 9 14 0 -3`), whose
 * fourteen BITMAP rows are 0000 x4, 1c00, 2200, 4100, 4100, 4100, 6200, 5c00, 4000 x3. Nine
 * pixels wide, so the significant bits are the top nine of each 16-bit row.
 */
const font = parseBdf(readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', '3270.bdf'), 'utf8'));

const SRC: CellBox = { width: 9, height: 14, descent: 3 };        // 3270      9 14 0 -3
const GT8: CellBox = { width: 5, height: 8, descent: 2 };         // 3270gt8   5 8 0 -2
const P12: CellBox = { width: 7, height: 12, descent: 2 };        // 3270-12   7 12 0 -2
const GT16: CellBox = { width: 9, height: 16, descent: 4 };       // 3270gt16  9 16 0 -4
const P20: CellBox = { width: 10, height: 20, descent: 5 };       // 3270-20   10 20 0 -5
const GT24: CellBox = { width: 14, height: 24, descent: 6 };      // 3270gt24  14 24 0 -6
const GT32: CellBox = { width: 18, height: 32, descent: 8 };      // 3270gt32  18 32 0 -8

const APL_RHO = 313;
const rho = font.glyphs.get(APL_RHO)!;

/** Rows as '0'/'1' strings: a failure then prints a picture, not 400 indices. */
function pic(g: Glyph): string[] {
  return g.rows.map((r) => [...r].join(''));
}
function glyphOf(rows: readonly string[]): Glyph {
  return { rows: rows.map((s) => Uint8Array.from([...s].map(Number))) };
}

/** apl_rho, hand-decoded from its BITMAP rows. */
const RHO_9x14 = [
  '000000000', '000000000', '000000000', '000000000',
  '000111000',   // 1c00
  '001000100',   // 2200
  '010000010',   // 4100
  '010000010',   // 4100
  '010000010',   // 4100
  '011000100',   // 6200
  '010111000',   // 5c00
  '010000000',   // 4000
  '010000000',   // 4000
  '010000000',   // 4000
];

describe('fillGlyph: the source glyph', () => {
  it('is the apl_rho the expectations below were decoded from', () => {
    // If the vendored font or the parser changed, every case below would be testing something
    // else; this says so first.
    expect(font.width).toBe(9);
    expect(font.height).toBe(14);
    expect(pic(rho)).toEqual(RHO_9x14);
  });
});

describe('fillGlyph: EXACT, on the destination baseline', () => {
  it('copies a glyph into its own box unchanged', () => {
    // k = 1, top = (14 - 3) - (14 - 3) = 0.
    expect(pic(fillGlyph(rho, SRC, SRC))).toEqual(RHO_9x14);
  });

  it('places apl_rho in 3270gt16 (9x16, descent 4) at k = 1, one row down', () => {
    // top = (16 - 4) - 1 * (14 - 3) = 12 - 11 = 1. Rows 1..14 are the source rows 0..13; rows 0
    // and 15 are empty, so the ink (source rows 4..13) occupies rows 5..14, and the source's
    // three descender rows (11..13) land on rows 12..14 -- exactly 3270gt16's baseline at 12.
    // MEASURED WITNESS, not used by the test: 239 of 3270gt16's own 312 glyphs (A, a and space
    // among them) are exactly 3270's at this offset, so x3270's 16-point face IS this placement.
    const out = pic(fillGlyph(rho, SRC, GT16));
    expect(out).toEqual([
      '000000000',   // 0: empty
      '000000000',   // 1: src 0
      '000000000',   // 2: src 1
      '000000000',   // 3: src 2
      '000000000',   // 4: src 3
      '000111000',   // 5: src 4
      '001000100',   // 6: src 5
      '010000010',   // 7: src 6
      '010000010',   // 8: src 7
      '010000010',   // 9: src 8
      '011000100',   // 10: src 9
      '010111000',   // 11: src 10
      '010000000',   // 12: src 11
      '010000000',   // 13: src 12
      '010000000',   // 14: src 13
      '000000000',   // 15: empty
    ]);
    expect(out.findIndex((r) => r.includes('1'))).toBe(5);
    expect(out.findLastIndex((r) => r.includes('1'))).toBe(14);
  });

  it('scales apl_rho 2x into 3270gt32 (18x32, descent 8), two rows down', () => {
    // k = 2 (2 * 9 = 18, 2 * 14 = 28 <= 32). top = (32 - 8) - 2 * (14 - 3) = 24 - 22 = 2.
    // Rows 0, 1, 30, 31 are empty; each source row becomes two rows of doubled pixels, so the
    // ink (source rows 4..13) occupies rows 2 + 8 = 10 .. 2 + 27 = 29.
    const out = pic(fillGlyph(rho, SRC, GT32));
    const z = '000000000000000000';
    expect(out).toEqual([
      z, z,                                              // 0-1: empty
      z, z, z, z, z, z, z, z,                            // 2-9: src 0-3
      '000000111111000000', '000000111111000000',        // 10-11: src 4 (1c00)
      '000011000000110000', '000011000000110000',        // 12-13: src 5 (2200)
      '001100000000001100', '001100000000001100',        // 14-15: src 6 (4100)
      '001100000000001100', '001100000000001100',        // 16-17: src 7
      '001100000000001100', '001100000000001100',        // 18-19: src 8
      '001111000000110000', '001111000000110000',        // 20-21: src 9 (6200)
      '001100111111000000', '001100111111000000',        // 22-23: src 10 (5c00)
      '001100000000000000', '001100000000000000',        // 24-25: src 11 (4000)
      '001100000000000000', '001100000000000000',        // 26-27: src 12
      '001100000000000000', '001100000000000000',        // 28-29: src 13
      z, z,                                              // 30-31: empty
    ]);
    expect(out.findIndex((r) => r.includes('1'))).toBe(10);
    expect(out.findLastIndex((r) => r.includes('1'))).toBe(29);
  });

  it('clamps a baseline that would push the glyph out of the bottom of the cell', () => {
    // 9x15, descent 0: wanted top = (15 - 0) - (14 - 3) = 4, but only 15 - 14 = 1 row is free.
    const out = pic(fillGlyph(rho, SRC, { width: 9, height: 15, descent: 0 }));
    expect(out).toEqual(['000000000', ...RHO_9x14]);
  });

  it('clamps a baseline that would push the glyph out of the top of the cell', () => {
    // 9x15, descent 5: wanted top = (15 - 5) - (14 - 3) = -1, clamped to 0.
    const out = pic(fillGlyph(rho, SRC, { width: 9, height: 15, descent: 5 }));
    expect(out).toEqual([...RHO_9x14, '000000000']);
  });
});

describe('fillGlyph: STRETCH to the whole cell', () => {
  it('stretches a 3x3 diagonal into 14x24 by nearest neighbour, rounding DOWN', () => {
    // Synthetic, so every output pixel is worked by hand. Columns: floor(x * 3 / 14) is 0 for
    // x 0..4 (4*3 = 12 < 14, 5*3 = 15), 1 for x 5..9 (9*3 = 27 < 28, 10*3 = 30), 2 for x 10..13.
    // Rows: floor(y * 3 / 24) = floor(y / 8). No whole k makes 3k = 14, so this is a stretch.
    // Rounding to NEAREST instead of down would sample source column 1 already at x = 3
    // (round(9 / 14) = 1), so row 0 would read 11100..., not 11111...; this catches that.
    const diag = glyphOf(['100', '010', '001']);
    const out = pic(fillGlyph(diag, { width: 3, height: 3, descent: 0 }, GT24));
    const a = '11111000000000';
    const b = '00000111110000';
    const c = '00000000001111';
    expect(out).toEqual([a, a, a, a, a, a, a, a, b, b, b, b, b, b, b, b, c, c, c, c, c, c, c, c]);
  });

  it('stretches apl_rho into 3270gt24 (14x24): 9 columns do not fill 14, though 14 rows fit 24', () => {
    // Columns: floor(x * 9 / 14) = 0 0 1 1 2 3 3 4 5 5 6 7 7 8 for x = 0..13.
    // Rows:    floor(y * 14 / 24) = 0 0 1 1 2 2 3 4 4 5 5 6 7 7 8 8 9 9 10 11 11 12 12 13.
    // So rows 0..6 sample the four empty source rows and row 7 is the first with ink.
    const z = '00000000000000';
    const s4 = '00000111110000';    // src x 3,4,5 -> out x 5..9
    const s5 = '00001000001000';    // src x 2,6   -> out x 4, 10
    const s6 = '00110000000110';    // src x 1,7   -> out x 2,3, 11,12
    const s9 = '00111000001000';    // src x 1,2,6 -> out x 2,3,4, 10
    const s10 = '00110111110000';   // src x 1,3,4,5 -> out x 2,3, 5..9
    const s11 = '00110000000000';   // src x 1     -> out x 2,3
    expect(pic(fillGlyph(rho, SRC, GT24))).toEqual([
      z, z, z, z, z, z, z,          // 0-6: src 0,0,1,1,2,2,3
      s4, s4,                       // 7-8: src 4
      s5, s5,                       // 9-10: src 5
      s6,                           // 11: src 6
      s6, s6,                       // 12-13: src 7
      s6, s6,                       // 14-15: src 8
      s9, s9,                       // 16-17: src 9
      s10,                          // 18: src 10
      s11, s11,                     // 19-20: src 11
      s11, s11,                     // 21-22: src 12
      s11,                          // 23: src 13
    ]);
  });

  it('stretches apl_rho into 3270-20 (10x20) although k = 1 fits its height: 9 != 10', () => {
    // The case that separates the WIDTH rule from a height rule: 14 <= 20, so a height test
    // would place the glyph unscaled with an empty column 9. The width rule stretches.
    // Columns: floor(x * 9 / 10) = 0 0 1 2 3 4 5 6 7 8 for x = 0..9.
    // Rows:    floor(y * 14 / 20) = 0 0 1 2 2 3 4 4 5 6 7 7 8 9 9 10 11 11 12 13.
    const z = '0000000000';
    const s4 = '0000111000';    // src x 3,4,5 -> out x 4,5,6
    const s5 = '0001000100';    // src x 2,6   -> out x 3, 7
    const s6 = '0010000010';    // src x 1,7   -> out x 2, 8
    const s9 = '0011000100';    // src x 1,2,6 -> out x 2,3, 7
    const s10 = '0010111000';   // src x 1,3,4,5 -> out x 2, 4,5,6
    const s11 = '0010000000';   // src x 1     -> out x 2
    expect(pic(fillGlyph(rho, SRC, P20))).toEqual([
      z, z, z, z, z, z,             // 0-5: src 0,0,1,2,2,3
      s4, s4,                       // 6-7: src 4
      s5,                           // 8: src 5
      s6,                           // 9: src 6
      s6, s6,                       // 10-11: src 7
      s6,                           // 12: src 8
      s9, s9,                       // 13-14: src 9
      s10,                          // 15: src 10
      s11, s11,                     // 16-17: src 11
      s11,                          // 18: src 12
      s11,                          // 19: src 13
    ]);
  });

  it('stretches apl_rho into 3270gt8 (5x8): no whole k, the cell is narrower than the glyph', () => {
    // Columns: floor(x * 9 / 5) = 0 1 3 5 7.  Rows: floor(y * 14 / 8) = 0 1 3 5 7 8 10 12.
    // Source rows 0, 1, 3 are empty; row 5 (x 2,6) has no ink in columns 0,1,3,5,7.
    expect(pic(fillGlyph(rho, SRC, GT8))).toEqual([
      '00000',   // src 0
      '00000',   // src 1
      '00000',   // src 3
      '00000',   // src 5: x 2,6 not sampled
      '01001',   // src 7: x 1 -> 1, x 7 -> 4
      '01001',   // src 8
      '01110',   // src 10: x 1 -> 1, x 3 -> 2, x 5 -> 3
      '01000',   // src 12: x 1 -> 1
    ]);
  });

  it('stretches apl_rho into 3270-12 (7x12): no whole k', () => {
    // Columns: floor(x * 9 / 7) = 0 1 2 3 5 6 7.
    // Rows:    floor(y * 14 / 12) = 0 1 2 3 4 5 7 8 9 10 11 12 (source row 6 is skipped).
    expect(pic(fillGlyph(rho, SRC, P12))).toEqual([
      '0000000',   // src 0
      '0000000',   // src 1
      '0000000',   // src 2
      '0000000',   // src 3
      '0001100',   // src 4: x 3 -> 3, x 5 -> 4 (x 4 not sampled)
      '0010010',   // src 5: x 2 -> 2, x 6 -> 5
      '0100001',   // src 7: x 1 -> 1, x 7 -> 6
      '0100001',   // src 8
      '0110010',   // src 9: x 1,2 -> 1,2, x 6 -> 5
      '0101100',   // src 10: x 1 -> 1, x 3 -> 3, x 5 -> 4
      '0100000',   // src 11
      '0100000',   // src 12
    ]);
  });
});

describe('fillGlyph: the height half of the EXACT condition', () => {
  it('stretches when k*9 fills the width but k*14 does not fit the height (9x12)', () => {
    // k = 1 gives 9 === 9 but 14 > 12, so this is NOT exact. Columns are the identity
    // (floor(x * 9 / 9) = x); rows floor(y * 14 / 12) = 0 1 2 3 4 5 7 8 9 10 11 12: source rows
    // 6 and 13 are dropped. A width-only test would place the 14 rows at top = -2 and lose
    // source rows 0 and 1 instead.
    expect(pic(fillGlyph(rho, SRC, { width: 9, height: 12, descent: 2 }))).toEqual([
      RHO_9x14[0], RHO_9x14[1], RHO_9x14[2], RHO_9x14[3], RHO_9x14[4], RHO_9x14[5],
      RHO_9x14[7], RHO_9x14[8], RHO_9x14[9], RHO_9x14[10], RHO_9x14[11], RHO_9x14[12],
    ]);
  });
});

describe('fillGlyph: shape', () => {
  it('returns the destination cell size for every 3270 glyph into every other font', () => {
    // The bake writes each result into a fixed-stride atlas column, so a short row or a missing
    // row would shift every later pixel of that column rather than fail.
    //
    // ONE ASSERTION, NOT ONE PER ROW. This walks every glyph of 3270 into six fonts, and an `expect`
    // per row was ~65,000 of them: 0.5 s on Linux CI but 5.5 s on the macos-26-intel runner on
    // 2026-12-16 (1.5 s and 2.6 s on two earlier runs), past vitest's 5 s timeout, with no code
    // change. Collecting the wrong shapes and asserting the list is empty checks exactly the same
    // thing, and a failure still names every glyph and font that came out the wrong size.
    const boxes = [GT8, P12, GT16, P20, GT24, GT32];
    const wrong: string[] = [];
    for (const dst of boxes) {
      for (const [code, g] of font.glyphs) {
        const out = fillGlyph(g, SRC, dst);
        const widths = out.rows.map((r) => r.length);
        if (out.rows.length !== dst.height || widths.some((w) => w !== dst.width)) {
          wrong.push(`CG ${code} into ${dst.width}x${dst.height}: ${out.rows.length} rows of [${widths.join(',')}]`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('refuses a glyph that is not the source cell size', () => {
    // A 3270gt16 glyph passed with 3270's box would otherwise be sampled short, silently.
    const short = glyphOf(RHO_9x14.slice(0, 13));
    expect(() => fillGlyph(short, SRC, GT16)).toThrow('fillGlyph: the glyph is not 9x14, the source cell');
    const narrow = glyphOf(RHO_9x14.map((r) => r.slice(0, 8)));
    expect(() => fillGlyph(narrow, SRC, GT16)).toThrow('fillGlyph: the glyph is not 9x14, the source cell');
  });
});
