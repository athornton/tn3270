import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { parseBdf, type Glyph } from '../../canvas/src/bdf.js';
import { fillGlyph } from '../../canvas/src/fillGlyph.js';
import { CASES, GOLDEN_DIR, pngCrop, pngShape } from '../scripts/goldens.mjs';

/**
 * The screenshot goldens' case list, the committed files it names, and the PNG reader that judges a
 * capture blank or wrongly sized. `shot.mjs` itself needs Xvfb and cannot run here; what it is
 * driven BY can.
 */

/**
 * A PNG FILE built from rows that are ALREADY FILTERED: each row's first byte is its filter type.
 * The filtered bytes below were worked by hand, so a decoder that unfilters wrongly reads different
 * pixels. CRCs are written as zero: `decodePng` does not check them. Written to a fresh temp
 * directory because `pngShape` takes a path, as `smoke-lib.mjs`'s `decodePng` does.
 */
const pngDir = mkdtempSync(join(tmpdir(), 'tn3270-goldens-test-'));
let pngCount = 0;
function png(width: number, height: number, type: number, rows: readonly (readonly number[])[], interlace = 0): string {
  const chunk = (kind: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(kind, 4, 'latin1');
    return Buffer.concat([head, data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = type;
  ihdr[12] = interlace;
  const path = join(pngDir, `${pngCount++}.png`);
  writeFileSync(path, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.from(rows.flat()))),
    chunk('IEND', Buffer.alloc(0)),
  ]));
  return path;
}

describe('pngShape (smoke-lib decodePng, counted)', () => {
  it('reads the size from IHDR and counts distinct colors (filter None)', () => {
    // Row 0: (1,1,1) (2,2,2) (3,3,3); row 1: (1,1,1) three times. Three colors.
    const shape = pngShape(png(3, 2, 2, [[0, 1, 1, 1, 2, 2, 2, 3, 3, 3], [0, 1, 1, 1, 1, 1, 1, 1, 1, 1]]));
    expect(shape).toEqual({ width: 3, height: 2, colors: 3 });
  });

  it('unfilters Sub and Paeth', () => {
    // Row 0, Sub: (10,20,30), then +0 -> (10,20,30).
    // Row 1, Paeth. Pixel 0: a=0, b=(10,20,30), c=0, so p = b and the bytes 0 decode to (10,20,30).
    // Pixel 1: a = b = c = (10,20,30), so p = a and 190,80,20 decode to (200,100,50).
    // Two colors. A Paeth that predicted 0 reads (0,0,0) and (190,80,20): three.
    const shape = pngShape(png(2, 2, 2, [[1, 10, 20, 30, 0, 0, 0], [4, 0, 0, 0, 190, 80, 20]]));
    expect(shape).toEqual({ width: 2, height: 2, colors: 2 });
  });

  it('reads a uniform image as ONE color whatever the filters (Up, Average)', () => {
    // All (7,7,7). Row 1, Up: zeros. Row 2, Average: pixel 0 predicts (0+7)>>1 = 3, so the byte is 4;
    // pixel 1 predicts (7+7)>>1 = 7, so the byte is 0. One color means blank to shot.mjs.
    const shape = pngShape(png(2, 3, 2, [[1, 7, 7, 7, 0, 0, 0], [2, 0, 0, 0, 0, 0, 0], [3, 4, 4, 4, 0, 0, 0]]));
    expect(shape).toEqual({ width: 2, height: 3, colors: 1 });
  });

  it('reads RGBA by its RGB: alpha does not make a color distinct', () => {
    // decodePng's px strings are `r,g,b`. Chromium's captures are opaque RGB, so this costs nothing,
    // and it pins that a capture differing only in alpha would still read as blank.
    const shape = pngShape(png(2, 1, 6, [[0, 1, 2, 3, 255, 1, 2, 3, 0]]));
    expect(shape).toEqual({ width: 2, height: 1, colors: 1 });
  });

  it('refuses what it cannot decode rather than guessing', () => {
    expect(() => pngShape(png(1, 1, 3, [[0, 0]]))).toThrow('PNG depth 8, color type 3, interlace 0');
    expect(() => pngShape(png(1, 1, 2, [[0, 0, 0, 0]], 1))).toThrow('PNG depth 8, color type 2, interlace 1');
    const gif = join(pngDir, 'not.png');
    writeFileSync(gif, `GIF89a${'x'.repeat(40)}`);
    expect(() => pngShape(gif)).toThrow('is not a PNG (no IHDR)');
  });

  it('reads real Chromium captures: the two default-font ISPF goldens, colors pinned', () => {
    // MEASURED 2026-12-01 with decodePng: 5 and 3 colors. Pinned EXACTLY, because a bound (>= 2)
    // passes a decoder that mis-unfilters real rows: with Paeth predicting 0 these read 9 and 5,
    // with Up predicting 0 they read 14 and 15.
    expect(pngShape(join(GOLDEN_DIR, 'synthetic-ispf.png'))).toEqual({ width: 720, height: 350, colors: 5 });
    expect(pngShape(join(GOLDEN_DIR, 'synthetic-ispf-green.png'))).toEqual({ width: 720, height: 350, colors: 3 });
  });
});

describe('pngCrop (smoke-lib decodePng, a rectangle of it)', () => {
  it('returns the rectangle row by row as r,g,b strings, and refuses one outside the image', () => {
    // 3x2, filter None: row 0 (1,1,1) (2,2,2) (3,3,3); row 1 (4,4,4) (5,5,5) (6,6,6).
    const path = png(3, 2, 2, [[0, 1, 1, 1, 2, 2, 2, 3, 3, 3], [0, 4, 4, 4, 5, 5, 5, 6, 6, 6]]);
    expect(pngCrop(path, 1, 0, 2, 2)).toEqual([['2,2,2', '3,3,3'], ['5,5,5', '6,6,6']]);
    expect(pngCrop(path, 0, 1, 1, 1)).toEqual([['4,4,4']]);
    expect(() => pngCrop(path, 2, 0, 2, 1)).toThrow('crop 2x1 at 2,0 is outside 3x2');
    expect(() => pngCrop(path, 0, 1, 1, 2)).toThrow('crop 1x2 at 0,1 is outside 3x2');
  });
});

describe('the golden case list', () => {
  const ISPF = 'synthetic-ispf-like.trace';
  const APL = 'synthetic-apl-glyphs.trace';
  const scale1 = (font: string): string[] => ['-efont', font, '-scale', '1'];

  it('is exactly these cases, in this order, at these hand-worked sizes', () => {
    // 80 columns x cell width by 25 rows (24 + OIA) x cell height, at scale 1.
    expect(CASES.map((k) => [k.name, basename(k.trace), k.size, k.extraArgv ?? []])).toEqual([
      ['synthetic-ispf', ISPF, '720x350', []],
      ['synthetic-ispf-green', ISPF, '720x350', ['-scheme', 'green']],
      ['synthetic-ispf-font-3270', ISPF, '720x350', scale1('3270')],
      ['synthetic-ispf-font-3270gt8', ISPF, '400x200', scale1('3270gt8')],
      ['synthetic-ispf-font-3270-12', ISPF, '560x300', scale1('3270-12')],
      ['synthetic-ispf-font-3270gt16', ISPF, '720x400', scale1('3270gt16')],
      ['synthetic-ispf-font-3270-20', ISPF, '800x500', scale1('3270-20')],
      ['synthetic-ispf-font-3270gt24', ISPF, '1120x600', scale1('3270gt24')],
      ['synthetic-ispf-font-3270gt32', ISPF, '1440x800', scale1('3270gt32')],
      ['synthetic-apl-font-3270', APL, '720x350', scale1('3270')],
      ['synthetic-apl-font-3270gt16', APL, '720x400', scale1('3270gt16')],
      ['synthetic-apl-font-3270gt24', APL, '1120x600', scale1('3270gt24')],
    ]);
    // No case types keys: shot.mjs's `?? ''` default then covers all of them.
    expect(CASES.filter((k) => k.keys !== undefined)).toEqual([]);
  });

  it('replays only committed traces under packages/fixtures/traces', () => {
    for (const k of CASES) {
      expect(basename(dirname(k.trace)), k.name).toBe('traces');
      expect(basename(dirname(dirname(k.trace))), k.name).toBe('fixtures');
      expect(existsSync(k.trace), k.trace).toBe(true);
    }
  });

  it('has a committed .png and .sha256 for every case, and nothing else in the golden directory', () => {
    // A missing golden makes shot.mjs FAIL now (it used to write one and pass). This
    // is the fast-gate half: CI never even reaches the harness with a golden missing.
    expect(readdirSync(GOLDEN_DIR).sort()).toEqual(
      CASES.flatMap((k) => [`${k.name}.png`, `${k.name}.sha256`]).sort());
  });

  // One test per case, not one loop: decoding every PNG in a single test reached 5278 ms on the
  // macos-26-intel runner (run 50353472745) against vitest's 5000 ms default, after 3.8-4.6 s on the
  // runs before it. Locally the 1440x800 case is a quarter of the total, so each now has headroom.
  for (const k of CASES) {
    it(`has ${k.name}.png at its case's size, ${k.size}, and not blank`, () => {
      const shape = pngShape(join(GOLDEN_DIR, `${k.name}.png`));
      expect(`${shape.width}x${shape.height}`).toBe(k.size);
      expect(shape.colors).toBeGreaterThanOrEqual(2);
    });
  }

  it('draws `-efont 3270 -scale 1` byte-identical to the default case', () => {
    // On the 1280x1024 Xvfb screen Fit is 1 for 720x350 (80% is 1024x819), and 3270 is the default
    // font, so naming both must change nothing. If it does, -efont or -scale has a side effect.
    const hash = (n: string): string => readFileSync(join(GOLDEN_DIR, `${n}.sha256`), 'utf8').trim();
    expect(hash('synthetic-ispf')).toMatch(/^[0-9a-f]{64}$/);
    expect(hash('synthetic-ispf-font-3270')).toBe(hash('synthetic-ispf'));
  });
  // No "every font hashes differently" test: each font case already has its own pinned size,
  // checked against its PNG above, and raw bitmaps of different sizes cannot share a hash, so such
  // a test could fail only after the size test had.
});

/**
 * THE APL GOLDENS, JUDGED BY PIXEL, NOT ONLY BY HASH. A hash says the capture matches whatever the
 * first `--update` drew. These say what it must have drawn, computed without the renderer: from the
 * BDFs and the bake's own fill rule (`fillGlyph`, Task 2).
 *
 * `synthetic-apl-glyphs.trace` (Task 11) puts, on row index 3: address 241 GE 85 (apl_midvbar, CG
 * 388, which every font has), 242 a plain space, 243 GE b0 (apl_alpha, CG 314, which only 3270
 * has). Task 10b draws a GE byte at CG 0x100 | ebc2cg0[byte] (x3270/screen.c:1442-1446). At scale
 * 1, cell (col, row) is at x = col * width, y = row * height (drawlist.ts). The cursor is at 0 and
 * the field from 80 is protected and normal, so nothing else draws in these cells.
 */
describe('the APL goldens draw GE cells from page 1, filled from 3270 where the font lacks APL', () => {
  const assets = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'canvas', 'assets');
  const bdf = (name: string) => parseBdf(readFileSync(join(assets, `${name}.bdf`), 'utf8'));
  const base = bdf('3270');
  const ROW = 3;
  const VBAR = 388;   // GE 85, apl_midvbar
  const ALPHA = 314;  // GE b0, apl_alpha
  const pic = (g: Glyph): string[] => g.rows.map((r) => [...r].join(''));

  for (const font of ['3270', '3270gt16', '3270gt24'] as const) {
    it(`synthetic-apl-font-${font}: a space, the font's own bar, and 3270's alpha as the bake fills it`, () => {
      const f = bdf(font);
      const path = join(GOLDEN_DIR, `synthetic-apl-font-${font}.png`);
      const cell = (col: number): string[][] => pngCrop(path, col * f.width, ROW * f.height, f.width, f.height);
      const bg = cell(2)[0]![0]!;
      const ink = (col: number): string[] => cell(col).map((r) => r.map((p) => (p === bg ? '0' : '1')).join(''));

      // 242, a plain space: background only. Also proves the cell grid is where this test reads it.
      expect(ink(2)).toEqual(Array.from({ length: f.height }, () => '0'.repeat(f.width)));
      // 241, GE 85: the font's NATIVE page-1 glyph (every font has 388).
      expect(f.glyphs.has(VBAR), `${font} has CG ${VBAR}`).toBe(true);
      expect(ink(1)).toEqual(pic(f.glyphs.get(VBAR)!));
      // 243, GE b0: 3270's own alpha; in a font without it, the bake's fill of 3270's
      // (exact on the baseline in 3270gt16, stretched in 3270gt24).
      expect(f.glyphs.has(ALPHA), `${font} has CG ${ALPHA}`).toBe(font === '3270');
      const alpha = base.glyphs.get(ALPHA)!;
      const want = font === '3270' ? alpha : fillGlyph(alpha, base, f);
      expect(ink(3)).toEqual(pic(want));
      // Not vacuous: the expected alpha has ink, and differs from the bar.
      expect(pic(want).join('')).toMatch(/1/);
      expect(pic(want)).not.toEqual(pic(f.glyphs.get(VBAR)!));
    });
  }
});
