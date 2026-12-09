import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODE_PAGES } from '@tn3270/core';
import { ALL_ATLAS_FILES, FONT_LICENCE_FILE, readAtlas } from '../src/assets.js';
import { parseBdf } from '../src/bdf.js';
import { fillGlyph } from '../src/fillGlyph.js';
import { FONT_NAMES, type FontName } from '../src/fonts.js';
// From the BUILT tree, as the plan's Step 2 item 2 asks: the donor set must be computed against
// what was actually baked, not against the source `unicodeToCg` (import-free, so the two agree,
// but this is what ties the test to the atlas it is reading).
import { unicodeToCg } from '../dist/uni2cg.js';

/**
 * What `scripts/build-atlas.mjs` left in `dist/`, read back as the front ends read it.
 *
 * Every expected value is hand-written: the cell sizes and byte counts from each BDF's
 * FONTBOUNDINGBOX (431 x width x height, worked in the plan), the glyph rows from the BDF hex,
 * and the stretch rows from Task 2's formula worked by hand. Reads the BUILT tree, so run
 * `npm run build` first. A scoped `-w @tn3270/gui` build compiles canvas WITHOUT baking it.
 */
const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(pkg, 'dist');
const assets = join(pkg, 'assets');
const bdf = (name: FontName) => parseBdf(readFileSync(join(assets, `${name}.bdf`), 'utf8'));

/** One column of a baked atlas as rows of '0'/'1', found through THAT atlas's own index, as the renderer finds it. */
function glyphAt(name: FontName, cg: number): string[] {
  const { geometry: g, coverage } = readAtlas(name, dist);
  const col = g.index[cg];
  if (col === undefined) throw new Error(`atlas-${name} has no column for CG ${cg}`);
  const stride = g.cols * g.cellWidth;
  return Array.from({ length: g.cellHeight }, (_, y) => Array.from({ length: g.cellWidth },
    (_, x) => (coverage[y * stride + col * g.cellWidth + x] === 255 ? '1' : '0')).join(''));
}
const bits = (rows: readonly Uint8Array[]): string[] => rows.map((r) => [...r].map((b) => (b ? '1' : '0')).join(''));

/** Cell size per font, from each BDF's FONTBOUNDINGBOX. Coverage bytes = cols x w x h, and
 *  `cols` now includes the donor columns (15c), so it is read from the baked geometry rather
 *  than hard-coded here. */
const CELLS: Record<FontName, { w: number; h: number }> = {
  '3270': { w: 9, h: 14 },
  '3270gt8': { w: 5, h: 8 },
  '3270-12': { w: 7, h: 12 },
  '3270gt16': { w: 9, h: 16 },
  '3270-20': { w: 10, h: 20 },
  '3270gt24': { w: 14, h: 24 },
  '3270gt32': { w: 18, h: 32 },
};

/** The CG part of every atlas: `3270`'s 431 codes, unchanged by this task (spec section 2). */
const CG_COLS = 431;

describe('the bake', () => {
  it('leaves exactly the fourteen atlases and the licence in dist, beside the compiled code', () => {
    // Everything that is not tsc's output. This also catches the pre-B3 `atlas.bin`/`atlas.json`
    // surviving in a developer's dist, which `files: ["dist"]` would ship.
    const baked = readdirSync(dist).filter((f) => !/\.(js|js\.map|d\.ts)$/.test(f)).sort();
    expect(baked).toEqual([
      'LICENSE-3270-font.txt',
      'atlas-3270-12.bin', 'atlas-3270-12.json', 'atlas-3270-20.bin', 'atlas-3270-20.json',
      'atlas-3270.bin', 'atlas-3270.json', 'atlas-3270gt16.bin', 'atlas-3270gt16.json',
      'atlas-3270gt24.bin', 'atlas-3270gt24.json', 'atlas-3270gt32.bin', 'atlas-3270gt32.json',
      'atlas-3270gt8.bin', 'atlas-3270gt8.json',
    ]);
    expect(baked).toEqual([...ALL_ATLAS_FILES, FONT_LICENCE_FILE].sort());
  });

  it("gives every font 3270's 431 CG codes in 3270's columns, at the font's own cell size, plus the donor columns", () => {
    expect(Object.keys(CELLS)).toEqual([...FONT_NAMES]);
    const base = readAtlas('3270', dist).geometry;
    for (const name of FONT_NAMES) {
      const { geometry, coverage } = readAtlas(name, dist);
      const c = CELLS[name];
      expect([geometry.cellWidth, geometry.cellHeight], name).toEqual([c.w, c.h]);
      expect(Object.keys(geometry.index), name).toHaveLength(CG_COLS);
      expect(geometry.index, name).toEqual(base.index);
      // `cols` grows by the donor set (15c): more than just the 431 CG codes, and the same
      // total for every font (one donor set, shared).
      expect(geometry.cols, name).toBeGreaterThan(CG_COLS);
      expect(geometry.cols, name).toBe(base.cols);
      expect(coverage.length, name).toBe(geometry.cols * c.w * c.h);
    }
  });

  it("orders 3270's index by code: spot checks", () => {
    const { index } = readAtlas('3270', dist).geometry;
    expect([index[0], index[2], index[255], index[256], index[257], index[313], index[543]])
      .toEqual([0, 2, 255, undefined, 256, 281, 430]);
  });

  it('stores coverage as alpha, 0 or 255 and nothing else', () => {
    for (const name of FONT_NAMES) {
      const { coverage } = readAtlas(name, dist);
      expect(coverage.every((b) => b === 0 || b === 255), name).toBe(true);
      expect(coverage.includes(255), name).toBe(true);
    }
  });

  it("keeps 3270's CG columns byte-for-byte the atlas baked before this task (Step 2 item 3)", () => {
    // sha256 of dist/atlas.bin at 37b3d22 -- back when the atlas WAS exactly 431 columns wide, so
    // that whole-file hash is now the hash of just the CG part: the first 431 columns of every
    // row, extracted from the now-wider coverage. The donor columns appended after them (this
    // task) must not move a CG pixel.
    const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
    const { geometry, coverage } = readAtlas('3270', dist);
    const cgStride = CG_COLS * geometry.cellWidth;
    const fullStride = geometry.cols * geometry.cellWidth;
    const cgOnly = new Uint8Array(cgStride * geometry.cellHeight);
    for (let y = 0; y < geometry.cellHeight; y++) {
      cgOnly.set(coverage.subarray(y * fullStride, y * fullStride + cgStride), y * cgStride);
    }
    expect(sha(cgOnly)).toBe('80b2732c241924abf5db607a8d7fee60cdd48d9b30df6c557ef71151cbc7ab11');

    // The JSON's `index` (and cellWidth/cellHeight) are the CG part of 3270.bdf's own encodings,
    // unmoved: `cols` and `uni` are new this task, so the OLD whole-file hash can no longer apply,
    // and this recomputes the one part of it that must still match, from the BDF itself.
    const base = bdf('3270');
    const expectedIndex: Record<number, number> = {};
    [...base.glyphs.keys()].sort((a, b) => a - b).forEach((code, i) => { expectedIndex[code] = i; });
    expect([geometry.cellWidth, geometry.cellHeight]).toEqual([9, 14]);
    expect(geometry.index).toEqual(expectedIndex);
  });

  it('gives every atlas the same donor `uni` map: >=345 code points, columns after the 431 CG ones', () => {
    const base = readAtlas('3270', dist).geometry;
    expect(base.uni).not.toBeUndefined();
    const uni = base.uni!;
    const keys = Object.keys(uni).map(Number);
    expect(keys.length).toBeGreaterThanOrEqual(345);
    for (const col of Object.values(uni)) {
      expect(col).toBeGreaterThanOrEqual(CG_COLS);
      expect(col).toBeLessThan(base.cols);
    }
    // Same keys, same columns, in every font's atlas: one donor set, shared.
    for (const name of FONT_NAMES) {
      expect(readAtlas(name, dist).geometry.uni, name).toEqual(uni);
    }
  });

  it('has exactly the donor keys some code page needs (byte 0x41-0xFE) and `unicodeToCg` lacks', () => {
    const expected = new Set<number>();
    for (const page of CODE_PAGES.values()) {
      for (let b = 0x41; b <= 0xfe; b++) {
        const u = page.toUnicode(b).codePointAt(0)!;
        if (unicodeToCg(u) === undefined) expected.add(u);
      }
    }
    const { uni } = readAtlas('3270', dist).geometry;
    expect(new Set(Object.keys(uni!).map(Number))).toEqual(expected);
  });

  /** One donor column, read back through ITS OWN atlas's `uni` map, as `glyphAt` reads a CG column. */
  function uniGlyphAt(name: FontName, codePoint: number): string[] {
    const { geometry: g, coverage } = readAtlas(name, dist);
    const col = g.uni?.[codePoint];
    if (col === undefined) throw new Error(`atlas-${name} has no donor column for U+${codePoint.toString(16)}`);
    const stride = g.cols * g.cellWidth;
    return Array.from({ length: g.cellHeight }, (_, y) => Array.from({ length: g.cellWidth },
      (_, x) => (coverage[y * stride + col * g.cellWidth + x] === 255 ? '1' : '0')).join(''));
  }

  /**
   * These three tests used to call `narrowed`/`placeGlyph` to compute their own "want", the same
   * functions the bake uses to produce "got" -- so a bug in either function (narrowed's Task 1
   * item, say) would move both sides together and the test would stay green regardless. Rewritten
   * (final review, 2026-12-09, item 2) to compare the baked atlas against a LITERAL bitmap worked
   * out by hand from the donor BDF's own BITMAP lines, never by calling the code under test.
   */
  it("places alpha (U+03B1) in 3270's atlas from ter-u14n.bdf", () => {
    // ter-u14n.bdf (8x14, descent 2; grep -n 'ENCODING 945' ter-u14n.bdf), hex rows, one BDF row
    // per byte (width 8 needs no padding):
    //   00,00,00,00,00, 3A,46,44,44,44,46,3A, 00,00
    // -> 00000000 x5, 00111010, 01000110, 01000100, 01000100, 01000100, 01000110, 00111010,
    //    00000000 x2.
    // placeGlyph into 3270 (9x14, descent 3): k = largest with k*8<=9, k*14<=14 -> k=1 (k=2 needs
    // 16<=9, false). left = floor((9-8)/2) = 0. tall = 14 = dst.height, so top is forced to 0
    // regardless of the baseline term ((14-3)-(14-2) = -1, clamped to [0, 14-14=0] = 0). Rows map
    // 1-for-1, columns 0-for-0, with an extra blank column (8) on the right of every row.
    const want = [
      '000000000', '000000000', '000000000', '000000000', '000000000',
      '001110100', '010001100', '010001000', '010001000', '010001000',
      '010001100', '001110100', '000000000', '000000000',
    ];
    expect(uniGlyphAt('3270', 0x3b1)).toEqual(want);
  });

  it("places alpha (U+03B1) in 3270gt24's atlas from ter-u24b.bdf", () => {
    // ter-u24b.bdf (12x24, descent 5; grep -n 'ENCODING 945' ter-u24b.bdf), hex rows, 4 hex
    // digits (16 bits) per BDF row, glyph ink in the top 12 bits (width 12):
    //   0000 x8, 3E60, 63C0, C180 x7, 63C0, 3E60, 0000 x5
    // 3E60 = 0011111001100000 -> top12 001111100110; 63C0 = 0110001111000000 -> top12
    // 011000111100; C180 = 1100000110000000 -> top12 110000011000.
    // placeGlyph into 3270gt24 (14x24, descent 6): k = largest with k*12<=14, k*24<=24 -> k=1
    // (k=2 needs 24<=14, false). left = floor((14-12)/2) = 1. tall = 24 = dst.height, so top is
    // forced to 0. Rows map 1-for-1, columns shifted right by 1 (left=1), with blank columns 0
    // and 13 on every row.
    const want = [
      '00000000000000', '00000000000000', '00000000000000', '00000000000000',
      '00000000000000', '00000000000000', '00000000000000', '00000000000000',
      '00011111001100', '00110001111000',
      '01100000110000', '01100000110000', '01100000110000', '01100000110000',
      '01100000110000', '01100000110000', '01100000110000',
      '00110001111000', '00011111001100',
      '00000000000000', '00000000000000', '00000000000000', '00000000000000', '00000000000000',
    ];
    expect(uniGlyphAt('3270gt24', 0x3b1)).toEqual(want);
  });

  it("places Thai ko kai (U+0E01) in 3270gt32's atlas from unifont-thai.bdf, narrowed first", () => {
    // unifont-thai.bdf (font bounding box 16x16, descent 2; grep -n 'ENCODING 3585'
    // unifont-thai.bdf). The glyph's own BBX is "8 16 0 -2" (8 wide), so parseBdf normalizes it
    // into the 16-wide font box by padding 8 zero columns on the right (left = gx - boxX = 0).
    // Hex rows (1 byte = 8 bits = the glyph's own 8 columns, then 8 padded zero columns):
    //   00 x6, 3C,42,62,22,22,22,22,22, 00 x2
    // -> every row's ink (rows 6-13) is confined to columns 0-7, so `narrowed` crops the 16-wide
    // glyph back to those same 8 columns, src becomes {width:8, height:16, descent:2} -- i.e.
    // exactly the un-padded BBX rows: 00 x6, 00111100,01000010,01100010,00100010 x5, 00 x2.
    // placeGlyph into 3270gt32 (18x32, descent 8): k = largest with k*8<=18, k*16<=32 -> k=2
    // (k=3 needs 24<=18, false). left = floor((18-16)/2) = 1. tall = 32 = dst.height, so top is
    // forced to 0. Each source row becomes 2 output rows (y -> src row floor(y/2)); each source
    // column becomes 2 output columns, shifted right by 1, with blank columns 0 and 17 always.
    // Source rows 0-5 and 14-15 are blank; rows 6-13 double to:
    //   row 6  00111100 -> doubled 0000111111110000, shifted -> 000001111111100000
    //   row 7  01000010 -> doubled 0011000000001100, shifted -> 000110000000011000
    //   row 8  01100010 -> doubled 0011110000001100, shifted -> 000111100000011000
    //   rows 9-13 (all 00100010) -> doubled 0000110000001100, shifted -> 000001100000011000
    const blank = '0'.repeat(18);
    const row6 = '000001111111100000';
    const row7 = '000110000000011000';
    const row8 = '000111100000011000';
    const row9 = '000001100000011000';
    const want = [
      ...Array.from({ length: 12 }, () => blank), // src rows 0-5, doubled = out rows 0-11
      row6, row6,                                // src row 6, doubled = out rows 12-13
      row7, row7,                                // src row 7, doubled = out rows 14-15
      row8, row8,                                // src row 8, doubled = out rows 16-17
      ...Array.from({ length: 10 }, () => row9),  // src rows 9-13, doubled = out rows 18-27
      ...Array.from({ length: 4 }, () => blank),  // src rows 14-15, doubled = out rows 28-31
    ];
    expect(want).toHaveLength(32);
    expect(uniGlyphAt('3270gt32', 0xe01)).toEqual(want);
  });

  /**
   * BUG (final review, 2026-12-09, item 1): `narrowed` was called for EVERY donor glyph,
   * including Terminus ones, on the theory that it is a no-op for Terminus. It is not. These two
   * tests do NOT call `narrowed`/`placeGlyph` to compute their expectation -- unlike the three
   * above, which would stay green under this bug (they run the same, possibly-buggy, functions
   * on both sides) -- they read the baked atlas and compare it with a LITERAL bitmap worked out
   * by hand from `ter-u12n.bdf`'s own BITMAP lines.
   *
   * ter-u12n.bdf (6x12, descent 2) ENCODING 1493 (afii57669, Hebrew vav, U+05D5), hand-read hex,
   * one BDF row per hex byte, top 6 of the padded 8 bits are the glyph (grep -n 'ENCODING 1493'
   * ter-u12n.bdf, then the 12 lines of BITMAP after it):
   *   row  0: 00 -> 000000      row  6: 20 -> 001000
   *   row  1: 00 -> 000000      row  7: 20 -> 001000
   *   row  2: C0 -> 110000      row  8: 20 -> 001000
   *   row  3: 20 -> 001000      row  9: 20 -> 001000
   *   row  4: 20 -> 001000      row 10: 00 -> 000000
   *   row  5: 20 -> 001000      row 11: 00 -> 000000
   * Every row's ink sits in columns 0-2 -- which is exactly why the buggy code treated this
   * TERMINUS glyph as one of Unifont's half-width Thai glyphs and cropped it to 3 wide before
   * placeGlyph ever ran.
   */
  it("places Hebrew vav (U+05D5) in 3270gt8's atlas undistorted by Unifont's narrowing rule (BUG, item 1)", () => {
    // CORRECT (no narrowing): placeGlyph(vav, {width:6,height:12,descent:2}, 3270gt8={width:5,
    // height:8,descent:2}). No k>=1 fits (k=1 needs 6<=5, false), so it's the nearest-neighbour
    // STRETCH: out[y][x] = src.rows[floor(y*12/8)][floor(x*6/5)].
    //   y (0..7) -> src row floor(1.5y):     0, 1, 3, 4, 6, 7, 9, 10
    //   x (0..4) -> src col floor(6x/5):     0, 1, 2, 3, 4
    // src row 0,1,10,11 are blank (000000); rows 3,4,6,7,9 are 001000 (ink only at column 2).
    // Sampled columns 0-4 of "001000" are 0,0,1,0,0 -- so every non-blank output row is 00100.
    const want = ['00000', '00000', '00100', '00100', '00100', '00100', '00100', '00000'];
    expect(uniGlyphAt('3270gt8', 0x05d5)).toEqual(want);
  });

  it("places Hebrew vav (U+05D5) in 3270-12's atlas on Terminus's own baseline, not shifted right by narrowing (BUG, item 1)", () => {
    // CORRECT (no narrowing): placeGlyph(vav, {width:6,height:12,descent:2}, 3270-12={width:7,
    // height:12,descent:2}). k=1 fits (6<=7, 12<=12; k=2 needs 12<=7, false).
    // left = floor((7-6)/2) = 0. tall = 12 = dst.height, so top is forced to 0 regardless of the
    // baseline term. Rows map 1-for-1 (src row y -> out row y); columns 0-5 = src columns 0-5
    // (left=0), column 6 always blank.
    // Buggy behaviour, for contrast (not asserted here): narrowing first crops vav to 3 wide,
    // then placeGlyph's left-centring for a 3-wide source in a 7-wide cell is
    // floor((7-3)/2) = 2, shifting the whole glyph two columns right of this.
    const want = [
      '0000000', '0000000', '1100000', '0010000', '0010000', '0010000',
      '0010000', '0010000', '0010000', '0010000', '0000000', '0000000',
    ];
    expect(uniGlyphAt('3270-12', 0x05d5)).toEqual(want);
  });

  it("draws 3270gt16's CG 313 (apl_rho) as 3270's glyph, one row lower, on 3270gt16's baseline", () => {
    // EXACT, k = 1: top = (16 - 4) - (14 - 3) = 1, so 3270's rows 0-13 land on rows 1-14.
    // 3270.bdf:5972-5985 hex 0000 x4, 1c00, 2200, 4100 x3, 6200, 5c00, 4000 x3.
    const want = [
      '000000000', '000000000', '000000000', '000000000', '000000000',
      '000111000', '001000100', '010000010', '010000010', '010000010',
      '011000100', '010111000', '010000000', '010000000', '010000000',
      '000000000',
    ];
    expect(glyphAt('3270gt16', 313)).toEqual(want);
    // And it is exactly what the fill rule makes of 3270's glyph: the bake called fillGlyph with
    // 3270's box and 3270gt16's, both descents included.
    const base = bdf('3270');
    expect(bits(fillGlyph(base.glyphs.get(313)!, base, bdf('3270gt16')).rows)).toEqual(glyphAt('3270gt16', 313));
  });

  it("keeps 3270gt16's OWN glyph for a code it has (CG 2, euro), not a fill from 3270", () => {
    // x3270/3270gt16.bdf:126-141 hex 0000 x3, 0e00, 1100, 2000, 7f00, 2000, 7e00, 2000, 1100, 0e00, 0000 x4.
    const own = [
      '000000000', '000000000', '000000000', '000011100', '000100010', '001000000',
      '011111110', '001000000', '011111100', '001000000', '000100010', '000011100',
      '000000000', '000000000', '000000000', '000000000',
    ];
    expect(glyphAt('3270gt16', 2)).toEqual(own);
    // This code discriminates: filling it from 3270 would give different pixels.
    const base = bdf('3270');
    expect(bits(fillGlyph(base.glyphs.get(2)!, base, bdf('3270gt16')).rows)).not.toEqual(own);
  });

  it("draws 3270gt32's CG 313 at 2x, its baseline on 3270gt32's", () => {
    // EXACT, k = 2: top = (32 - 8) - 2 * (14 - 3) = 2. Each of 3270's rows doubled both ways,
    // so 3270's row 4 (1c00) is rows 10-11 here.
    const want = [
      '000000000000000000', '000000000000000000', '000000000000000000', '000000000000000000',
      '000000000000000000', '000000000000000000', '000000000000000000', '000000000000000000',
      '000000000000000000', '000000000000000000',
      '000000111111000000', '000000111111000000', '000011000000110000', '000011000000110000',
      '001100000000001100', '001100000000001100', '001100000000001100', '001100000000001100',
      '001100000000001100', '001100000000001100', '001111000000110000', '001111000000110000',
      '001100111111000000', '001100111111000000', '001100000000000000', '001100000000000000',
      '001100000000000000', '001100000000000000', '001100000000000000', '001100000000000000',
      '000000000000000000', '000000000000000000',
    ];
    expect(glyphAt('3270gt32', 313)).toEqual(want);
  });

  it("stretches 3270's CG 313 to 3270-20's whole 10x20 cell", () => {
    // STRETCH (9 does not divide 10): row y samples 3270's row floor(14y/20) =
    // 0,0,1,2,2,3,4,4,5,6,7,7,8,9,9,10,11,11,12,13; column x samples floor(9x/10) = 0,0,1,2,...,8.
    const want = [
      '0000000000', '0000000000', '0000000000', '0000000000', '0000000000', '0000000000',
      '0000111000', '0000111000', '0001000100', '0010000010', '0010000010', '0010000010',
      '0010000010', '0011000100', '0011000100', '0010111000', '0010000000', '0010000000',
      '0010000000', '0010000000',
    ];
    expect(glyphAt('3270-20', 313)).toEqual(want);
  });

  it('copies the fonts\' licence into dist, byte for byte', () => {
    expect(readFileSync(join(dist, FONT_LICENCE_FILE)).equals(readFileSync(join(assets, FONT_LICENCE_FILE)))).toBe(true);
  });

  it("ships the licence beside all fourteen atlases in canvas's npm tarball", () => {
    // The file list npm itself would publish, not a reading of `files`: the licence reached no
    // tarball before B3 although `assets/` held it. `--dry-run` writes nothing.
    const r = process.platform === 'win32'
      ? spawnSync('npm pack --dry-run --json', { cwd: pkg, shell: true, encoding: 'utf8' })
      : spawnSync('npm', ['pack', '--dry-run', '--json'], { cwd: pkg, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const files = (JSON.parse(r.stdout) as { files: { path: string }[] }[])[0]!.files.map((f) => f.path);
    expect(files).toContain('dist/LICENSE-3270-font.txt');
    expect(files).toContain('dist/atlas-3270gt32.bin');
    for (const f of ALL_ATLAS_FILES) expect(files, f).toContain(`dist/${f}`);
    expect(files.filter((f) => /^dist\/atlas\.(bin|json)$/.test(f))).toEqual([]);
  }, 60_000);
});
