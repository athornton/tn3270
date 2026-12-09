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
import { placeGlyph, narrowed } from '../src/placeGlyph.js';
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
/** Same, for a donor file (Terminus or `unifont-thai`), which is not one of the seven `FontName`s. */
const donorBdf = (name: string) => parseBdf(readFileSync(join(assets, `${name}.bdf`), 'utf8'));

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

  it("places alpha (U+03B1) in 3270's atlas from ter-u14n.bdf, through placeGlyph", () => {
    const terU14n = donorBdf('ter-u14n');
    const font3270 = bdf('3270');
    const { glyph, src } = narrowed(terU14n.glyphs.get(0x3b1)!, terU14n);
    const want = placeGlyph(glyph, src, font3270);
    expect(uniGlyphAt('3270', 0x3b1)).toEqual(bits(want.rows));
  });

  it("places alpha (U+03B1) in 3270gt24's atlas from ter-u24b.bdf, through placeGlyph", () => {
    const terU24b = donorBdf('ter-u24b');
    const font24 = bdf('3270gt24');
    const { glyph, src } = narrowed(terU24b.glyphs.get(0x3b1)!, terU24b);
    const want = placeGlyph(glyph, src, font24);
    expect(uniGlyphAt('3270gt24', 0x3b1)).toEqual(bits(want.rows));
  });

  it("places Thai ko kai (U+0E01) in 3270gt32's atlas from unifont-thai.bdf, narrowed first", () => {
    const thai = donorBdf('unifont-thai');
    const font32 = bdf('3270gt32');
    const { glyph, src } = narrowed(thai.glyphs.get(0xe01)!, thai);
    const want = placeGlyph(glyph, src, font32);
    expect(uniGlyphAt('3270gt32', 0xe01)).toEqual(bits(want.rows));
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
