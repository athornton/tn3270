import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseBdf, type Glyph } from '../src/bdf.js';
import type { CellBox } from '../src/fillGlyph.js';
import { placeGlyph, narrowed } from '../src/placeGlyph.js';

/**
 * `placeGlyph`: the donor placement rule (15c spec section 2, "The placement rule"; plan Task
 * 4). EVERY EXPECTED ROW BELOW IS HAND-COMPUTED from the FIT formula --
 * `left = floor((dst.width - k*src.width) / 2)`, `top = clamp((dst.height - dst.descent) -
 * k*(src.height - src.descent), 0, dst.height - k*src.height)` -- or, when no k fits, from the
 * nearest-neighbour STRETCH `fillGlyph` already pins (`out[y][x] =
 * glyph.rows[floor(y*src.height/dst.height)][floor(x*src.width/dst.width)]`), never by running
 * the code under test.
 */
function glyphOf(rows: readonly string[]): Glyph {
  return { rows: rows.map((s) => Uint8Array.from([...s].map(Number))) };
}
function pic(g: Glyph): string[] {
  return g.rows.map((r) => [...r].join(''));
}

/** 8-bit binary of `i`, as a traceable, distinct row pattern. */
const bin8 = (i: number): string => i.toString(2).padStart(8, '0');
/** 6-bit binary of `i`. */
const bin6 = (i: number): string => i.toString(2).padStart(6, '0');

describe('placeGlyph: FIT', () => {
  it('fits at k = 1 with an odd leftover column, on the right', () => {
    // SRC 8x14 descent 2, DST 9x14 descent 3.
    // k: largest k>=1 with k*8<=9 and k*14<=14 -> k=1 (k=2 needs 16<=9, false).
    // leftover = 9 - 1*8 = 1, left = floor(1/2) = 0, so the empty column is at x=8 (the right).
    // top = (14-3) - 1*(14-2) = 11 - 12 = -1, clamped to max(-1,0) = 0, and
    // min(0, dst.height - k*src.height) = min(0, 14-14) = 0. So top = 0: rows map 1-for-1,
    // src row i -> out row i, src column x -> out column x (left=0), with out column 8 always
    // empty.
    const src: CellBox = { width: 8, height: 14, descent: 2 };
    const dst: CellBox = { width: 9, height: 14, descent: 3 };
    const rows = Array.from({ length: 14 }, (_, i) => bin8(i)); // 14 distinct rows, 0..13
    const glyph = glyphOf(rows);
    const expected = rows.map((r) => `${r}0`); // same bits, one empty column appended
    expect(pic(placeGlyph(glyph, src, dst))).toEqual(expected);
  });

  it('fits at k = 2, centred with no leftover', () => {
    // SRC 8x16 descent 4, DST 18x32 descent 8.
    // k: largest with k*8<=18 and k*16<=32 -> k=2 (k=3 needs 24<=18, false).
    // left = floor((18 - 2*8)/2) = floor(2/2) = 1. top = (32-8) - 2*(16-4) = 24 - 24 = 0, and
    // tall = 2*16 = 32 = dst.height, so top is forced to 0 either way.
    // Source has a single ink pixel at row 0, column 0; every other row is blank. Scaled by k=2,
    // rows y=0,1 sample src row floor(y/2)=0 (the ink row); y>=2 sample src rows >=1 (blank).
    // Within the ink rows, out column c (0<=c<16) reads src column floor(c/2); c=0,1 -> src
    // column 0 (ink=1), c=2..15 -> src columns 1..7 (blank). Shifted right by left=1: out columns
    // 1,2 are ink, 0 and 17 are never written (outside left..left+15 = 1..16), and 3..16 are
    // written 0.
    const src: CellBox = { width: 8, height: 16, descent: 4 };
    const dst: CellBox = { width: 18, height: 32, descent: 8 };
    const rows = [
      '10000000', // row 0: the only ink
      ...Array.from({ length: 15 }, () => '00000000'),
    ];
    const glyph = glyphOf(rows);
    const inkRow = `0${'1'.repeat(2)}${'0'.repeat(15)}`; // "0" + "11" + 15 zeros = 18 chars
    const blankRow = '0'.repeat(18);
    const expected = [inkRow, inkRow, ...Array.from({ length: 30 }, () => blankRow)];
    expect(expected).toHaveLength(32);
    expect(expected[0]).toHaveLength(18);
    expect(pic(placeGlyph(glyph, src, dst))).toEqual(expected);
  });

  it('fits at k = 1 with room, one empty column on the right', () => {
    // SRC 6x12 descent 2, DST 7x12 descent 2 (equal descents, so the baseline needs no shift).
    // k: largest with k*6<=7 and k*12<=12 -> k=1 (k=2 needs 12<=7, false).
    // left = floor((7-6)/2) = 0. top = (12-2) - 1*(12-2) = 0, and tall = 12 = dst.height, so top
    // is forced to 0 regardless. Rows map 1-for-1, columns 0-for-0, with column 6 always empty.
    const src: CellBox = { width: 6, height: 12, descent: 2 };
    const dst: CellBox = { width: 7, height: 12, descent: 2 };
    const rows = Array.from({ length: 12 }, (_, i) => bin6(i)); // 12 distinct rows, 0..11
    const glyph = glyphOf(rows);
    const expected = rows.map((r) => `${r}0`);
    expect(pic(placeGlyph(glyph, src, dst))).toEqual(expected);
  });

  /**
   * A genuinely non-zero, non-clamped baseline shift: every other FIT case above happens to land
   * on top=0 (forced by tall==dst.height, or clamped there), so a mutation that hardcodes top=0
   * (Task 9, mutation 4) survives all of them. This case's descents differ enough that top lands
   * strictly inside (0, dst.height - tall), with room on both sides, so only the real formula
   * produces it.
   */
  it('fits at k = 1 with a baseline shift strictly between 0 and its clamp', () => {
    // SRC 8x10 descent 2, DST 9x14 descent 5.
    // k: largest with k*8<=9 and k*10<=14 -> k=1 (k=2 needs 16<=9, false).
    // left = floor((9-8)/2) = 0. tall = 10.
    // top = (14-5) - 1*(10-2) = 9 - 8 = 1, clamped to [0, 14-10=4] -> 1 (unclamped).
    const src: CellBox = { width: 8, height: 10, descent: 2 };
    const dst: CellBox = { width: 9, height: 14, descent: 5 };
    const rows = Array.from({ length: 10 }, (_, i) => bin8(i)); // 10 distinct rows, 0..9
    const glyph = glyphOf(rows);
    const expected = [
      '000000000',
      ...rows.map((r) => `${r}0`),
      '000000000', '000000000', '000000000',
    ];
    expect(expected).toHaveLength(14);
    expect(pic(placeGlyph(glyph, src, dst))).toEqual(expected);
  });
});

describe('placeGlyph: STRETCH, when no k fits', () => {
  it('stretches a 6x12 source into 5x8 by B3 nearest neighbour, as fillGlyph does', () => {
    // SRC 6x12 (descent is unused by the stretch formula), DST 5x8.
    // No k>=1 has k*6<=5, so this stretches: out[y][x] = src[floor(y*12/8)][floor(x*6/5)].
    // Rows: floor(1.5y) for y=0..7 is 0,1,3,4,6,7,9,10 (1.5*0=0, 1.5*1=1.5->1, 1.5*2=3.0->3,
    // 1.5*3=4.5->4, 1.5*4=6.0->6, 1.5*5=7.5->7, 1.5*6=9.0->9, 1.5*7=10.5->10).
    // Columns: floor(1.2x) for x=0..4 is 0,1,2,3,4 (1.2*4=4.8->4): the identity, column 5 dropped.
    // The only ink is at source row 4, column 2. Row 4 is sampled only by y=3 (the row list above
    // has 4 once, at index 3); no other y maps to it. So only output row 3 has ink, at column 2
    // (identity column map).
    const src: CellBox = { width: 6, height: 12, descent: 2 };
    const dst: CellBox = { width: 5, height: 8, descent: 1 };
    const rows = Array.from({ length: 12 }, (_, i) => (i === 4 ? '001000' : '000000'));
    const glyph = glyphOf(rows);
    const blankRow = '00000';
    const inkRow = '00100';
    const expected = [blankRow, blankRow, blankRow, inkRow, blankRow, blankRow, blankRow, blankRow];
    expect(expected).toHaveLength(8);
    expect(pic(placeGlyph(glyph, src, dst))).toEqual(expected);
  });

  it("stretches Thai's 8x16 into 7x12 (the 3270-12 / 3270 cell), no k fits", () => {
    // SRC 8x16, DST 7x12. No k>=1 has k*8<=7, so this stretches:
    // out[y][x] = src[floor(y*16/12)][floor(x*8/7)].
    // Rows: floor(4y/3) for y=0..11 is 0,1,2,4,5,6,8,9,10,12,13,14 (4*0/3=0, 4/3=1.33->1,
    // 8/3=2.67->2, 4=4.0->4, 16/3=5.33->5, 20/3=6.67->6, 8.0->8, 28/3=9.33->9, 32/3=10.67->10,
    // 12.0->12, 40/3=13.33->13, 44/3=14.67->14).
    // Columns: floor(8x/7) for x=0..6 is 0,1,2,3,4,5,6 (8/7=1.14->1, 16/7=2.29->2, 24/7=3.43->3,
    // 32/7=4.57->4, 40/7=5.71->5, 48/7=6.86->6): the identity, column 7 dropped.
    // The only ink is at source row 6, column 3. Row 6 appears once in the row list above, at
    // y=5 (20/3=6.67->6). So only output row 5 has ink, at column 3 (identity column map).
    const src: CellBox = { width: 8, height: 16, descent: 4 };
    const dst: CellBox = { width: 7, height: 12, descent: 2 };
    const rows = Array.from({ length: 16 }, (_, i) => (i === 6 ? '00010000' : '00000000'));
    const glyph = glyphOf(rows);
    const blankRow = '0000000';
    const inkRow = '0001000';
    const expected = [
      blankRow, blankRow, blankRow, blankRow, blankRow,
      inkRow,
      blankRow, blankRow, blankRow, blankRow, blankRow, blankRow,
    ];
    expect(expected).toHaveLength(12);
    expect(pic(placeGlyph(glyph, src, dst))).toEqual(expected);
  });
});

describe('placeGlyph: shape', () => {
  it('refuses a glyph that is not the source cell size, as fillGlyph does', () => {
    const src: CellBox = { width: 8, height: 14, descent: 2 };
    const dst: CellBox = { width: 9, height: 14, descent: 3 };
    const short = glyphOf(Array.from({ length: 13 }, () => '00000000'));
    expect(() => placeGlyph(short, src, dst)).toThrow('placeGlyph: the glyph is not 8x14, the source cell');
    const narrow = glyphOf(Array.from({ length: 14 }, () => '0000000'));
    expect(() => placeGlyph(narrow, src, dst)).toThrow('placeGlyph: the glyph is not 8x14, the source cell');
  });
});

/**
 * `narrowed`: Unifont's half-width convention (an 8-wide glyph in a 16-wide font cell). A pure
 * helper beside `placeGlyph`; the bake calls it first for every donor glyph (Task 5).
 */
describe('narrowed', () => {
  it('crops an 8-wide-ink glyph in a 16x16 box to 8x16, same rows', () => {
    const src: CellBox = { width: 16, height: 16, descent: 2 };
    // 16 distinct rows: an 8-bit pattern in the left half, zero in the right half.
    const rows = Array.from({ length: 16 }, (_, i) => `${bin8(i)}00000000`);
    const glyph = glyphOf(rows);
    const result = narrowed(glyph, src);
    expect(result.src).toEqual({ width: 8, height: 16, descent: 2 });
    expect(pic(result.glyph)).toEqual(rows.map((r) => r.slice(0, 8)));
  });

  it('leaves a glyph with ink at column 8 or beyond unchanged', () => {
    const src: CellBox = { width: 16, height: 16, descent: 2 };
    const rows = Array.from({ length: 16 }, (_, i) => `${bin8(i)}00000000`);
    // One row's ink reaches column 8 (the first column of the right half): not narrow.
    rows[0] = '0000000010000000';
    const glyph = glyphOf(rows);
    const result = narrowed(glyph, src);
    expect(result.src).toBe(src);
    expect(result.glyph).toBe(glyph);
  });

  it('narrows a blank glyph (no ink anywhere counts as narrow)', () => {
    const src: CellBox = { width: 16, height: 16, descent: 2 };
    const rows = Array.from({ length: 16 }, () => '0'.repeat(16));
    const glyph = glyphOf(rows);
    const result = narrowed(glyph, src);
    expect(result.src).toEqual({ width: 8, height: 16, descent: 2 });
    expect(pic(result.glyph)).toEqual(rows.map((r) => r.slice(0, 8)));
  });

  it('never narrows an odd-width box', () => {
    const src: CellBox = { width: 15, height: 16, descent: 2 };
    const rows = Array.from({ length: 16 }, () => '0'.repeat(15));
    const glyph = glyphOf(rows);
    const result = narrowed(glyph, src);
    expect(result.src).toBe(src);
    expect(result.glyph).toBe(glyph);
  });
});

/**
 * `narrowed` against the REAL vendored `unifont-thai.bdf` (checked by reading the BDF directly,
 * `python3 -I`, before writing this): U+0E01 has `BBX 8 16 0 -2` (an 8-wide glyph, left-aligned
 * in the font's 16x16 `FONTBOUNDINGBOX`, so every row's ink is in columns 0-7), and U+0E5B has
 * `BBX 16 16 0 -2` (a real 16-wide glyph: its row `42A2` -- `0100001010100010` -- has ink at
 * column 8, inside the right half).
 */
describe('narrowed: against the real unifont-thai.bdf', () => {
  const font = parseBdf(readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'unifont-thai.bdf'), 'utf8'));
  const SRC: CellBox = { width: font.width, height: font.height, descent: font.descent };

  it("is 16x16, descent 2, so this file's claims about it are about the real font", () => {
    expect(SRC).toEqual({ width: 16, height: 16, descent: 2 });
  });

  it('narrows U+0E01 (8-wide BBX) to 8x16', () => {
    const glyph = font.glyphs.get(0x0e01)!;
    const result = narrowed(glyph, SRC);
    expect(result.src).toEqual({ width: 8, height: 16, descent: 2 });
    expect(result.glyph.rows).toHaveLength(16);
    for (const r of result.glyph.rows) expect(r).toHaveLength(8);
  });

  it('does not narrow U+0E5B (16-wide BBX, a real full-width glyph)', () => {
    const glyph = font.glyphs.get(0x0e5b)!;
    const result = narrowed(glyph, SRC);
    expect(result.src).toBe(SRC);
    expect(result.glyph).toBe(glyph);
  });
});

/**
 * `narrowed` against a REAL Terminus glyph, to confirm it is a no-op for Terminus: its glyphs
 * fill their declared cell edge to edge, so none of them is "narrow" by this rule.
 */
describe('narrowed: against a real Terminus glyph (a no-op)', () => {
  const font = parseBdf(readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'ter-u16n.bdf'), 'utf8'));
  const SRC: CellBox = { width: font.width, height: font.height, descent: font.descent };

  it("is 8x16, descent 4, so this file's claim about 'M' is about the real font", () => {
    expect(SRC).toEqual({ width: 8, height: 16, descent: 4 });
  });

  it("leaves 'M' (CG/ASCII 77) alone: its ink reaches column 5, past the 4-column half", () => {
    const glyph = font.glyphs.get(77)!; // 'M'
    const result = narrowed(glyph, SRC);
    expect(result.src).toBe(SRC);
    expect(result.glyph).toBe(glyph);
  });
});
