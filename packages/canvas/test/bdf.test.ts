import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseBdf } from '../src/bdf.js';

const bdfPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', '3270.bdf');
const text = readFileSync(bdfPath, 'utf8');
const font = parseBdf(text);

/**
 * The numbers here were read out of the vendored file, not recalled:
 * `FONTBOUNDINGBOX 9 14 0 -3` and `CHARS 431`.
 */
describe('parseBdf', () => {
  it('reads the font bounding box', () => {
    expect(font.width).toBe(9);
    expect(font.height).toBe(14);
  });

  it('reads as many glyphs as the file says it has', () => {
    // CHARS is the file's own count, so this catches a parser that stops early -- the
    // commonest BDF bug, and one that a spot-check of a single glyph would never reveal.
    const declared = Number(/^CHARS (\d+)$/m.exec(text)![1]);
    expect(declared).toBe(431);
    expect(font.glyphs.size).toBe(declared);
  });

  it('indexes glyphs by CG order, NOT by EBCDIC', () => {
    // The font's comment says "Page 0: EBCDIC US-International set, CG order" -- the
    // character SET is EBCDIC's, the ORDER is the Character Generator's. Measured from the
    // file's own glyph names: ENCODING 160 is `A`, where EBCDIC `A` is 0xc1; ENCODING 16 is
    // `space`, where EBCDIC space is 0x40. cg.ts carries the translation, and this test
    // pins the distinction so nobody "simplifies" it back to identity.
    const a = font.glyphs.get(160);
    expect(a, 'no glyph at CG 160').toBeDefined();
    expect(a!.rows.length).toBe(font.height);
    // And the EBCDIC value is NOT the index: 0xc1 is a different glyph entirely.
    const notA = font.glyphs.get(0xc1)!;
    expect(notA.rows.map((r) => r.join('')).join())
      .not.toBe(a!.rows.map((r) => r.join('')).join());
  });

  it('decodes a bitmap row as bits, most significant bit leftmost', () => {
    // A parser that returned all zeroes, or the same row repeated, would pass a length
    // check. Both are ruled out here.
    const a = font.glyphs.get(160)!;   // CG 160 = 'A'
    expect(a.rows.some((r) => r.some((bit) => bit === 1)), 'every pixel of A was 0').toBe(true);
    expect(new Set(a.rows.map((r) => r.join(''))).size).toBeGreaterThan(1);
  });

  it('gives every glyph rows of exactly the font width and height', () => {
    // Uniform cells are what let the atlas be a simple grid and the blitter carry no
    // per-glyph metrics, so this is load-bearing rather than tidiness.
    for (const [code, g] of font.glyphs) {
      expect(g.rows.length, `glyph ${code.toString(16)} height`).toBe(font.height);
      for (const row of g.rows) expect(row.length, `glyph ${code.toString(16)} width`).toBe(font.width);
    }
  });

  it('leaves the null glyph (ENCODING 0) entirely blank', () => {
    // Its BITMAP really is all zeroes in the file. A parser that mis-shifted would light
    // pixels here, so this is the cheapest possible detector for an off-by-one shift.
    const nul = font.glyphs.get(0)!;
    expect(nul.rows.every((r) => r.every((b) => b === 0))).toBe(true);
  });

  it('draws CG space (16) blank but CG boxsolid (223) nearly filled', () => {
    // Two glyphs whose expected extremes are known from the font's own NAMES rather than
    // from our parser, which is what makes them a check and not a restatement.
    expect(font.glyphs.get(16)!.rows.every((r) => r.every((b) => b === 0))).toBe(true);
    const solid = font.glyphs.get(223)!;
    const lit = solid.rows.flatMap((r) => [...r]).filter((b) => b === 1).length;
    expect(lit).toBeGreaterThan((font.width * font.height) / 2);
  });
});

/**
 * `descent` is the rows BELOW the baseline, which BDF writes as FONTBOUNDINGBOX's y offset with
 * the sign flipped: `FONTBOUNDINGBOX 9 14 0 -3` puts the box's bottom 3 rows under the baseline.
 * The 3 is read out of the vendored file (and agrees with its `FONT_DESCENT 3`), not recalled.
 */
describe('parseBdf descent', () => {
  it('reads 3270.bdf descent as 3, positive', () => {
    expect(/^FONTBOUNDINGBOX 9 14 0 -3$/m.test(text), 'the vendored header changed').toBe(true);
    expect(font.descent).toBe(3);
  });

  /** A 4x6 font with one glyph per line of interest. Hand-worked placement, BDF rows top-down:
   *  the box spans y = -2..3 (descent 2), so row 0 is y=3 and row 5 is y=-2. A one-row glyph at
   *  BBX y offset 0 sits ON the baseline, which is row (6 - 2) - (0 + 1) = 3; at offset -2 it is
   *  the bottom row, 5. */
  const tiny = (box: string): string => [
    'STARTFONT 2.1',
    'FONT tiny',
    'SIZE 6 75 75',
    `FONTBOUNDINGBOX ${box}`,
    'CHARS 2',
    'STARTCHAR base',
    'ENCODING 1',
    'BBX 4 1 0 0',
    'BITMAP',
    'F0',
    'ENDCHAR',
    'STARTCHAR bottom',
    'ENCODING 2',
    'BBX 4 1 0 -2',
    'BITMAP',
    'F0',
    'ENDCHAR',
    'ENDFONT',
    '',
  ].join('\n');
  const ink = (g: { rows: readonly Uint8Array[] }): number[] =>
    g.rows.flatMap((r, y) => (r.some((b) => b === 1) ? [y] : []));

  it('reads a tiny font with a 2-row descent, and it agrees with where glyphs land', () => {
    const f = parseBdf(tiny('4 6 0 -2'));
    expect([f.width, f.height, f.descent]).toEqual([4, 6, 2]);
    // The descent is what a caller uses to find the baseline; these rows are the parser's own
    // placement of glyphs at known BDF y offsets, so the two must agree.
    expect(ink(f.glyphs.get(1)!)).toEqual([3]);
    expect(ink(f.glyphs.get(2)!)).toEqual([5]);
  });

  it('reads a zero y offset as descent +0, not -0', () => {
    // Negating 0 gives -0, which `toBe(0)` (Object.is) rejects and which prints as "0" -- a
    // difference no reader of a log would ever see.
    const f = parseBdf(tiny('4 6 0 0'));
    expect(f.descent).toBe(0);
    expect(Object.is(f.descent, -0)).toBe(false);
  });
});
