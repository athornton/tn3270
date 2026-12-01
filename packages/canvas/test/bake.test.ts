import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_ATLAS_FILES, FONT_LICENCE_FILE, readAtlas } from '../src/assets.js';
import { parseBdf } from '../src/bdf.js';
import { fillGlyph } from '../src/fillGlyph.js';
import { FONT_NAMES, type FontName } from '../src/fonts.js';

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

/** Cell and coverage size per font, from each BDF's FONTBOUNDINGBOX; bytes = 431 x w x h. */
const CELLS: Record<FontName, { w: number; h: number; bytes: number }> = {
  '3270': { w: 9, h: 14, bytes: 54306 },
  '3270gt8': { w: 5, h: 8, bytes: 17240 },
  '3270-12': { w: 7, h: 12, bytes: 36204 },
  '3270gt16': { w: 9, h: 16, bytes: 62064 },
  '3270-20': { w: 10, h: 20, bytes: 86200 },
  '3270gt24': { w: 14, h: 24, bytes: 144816 },
  '3270gt32': { w: 18, h: 32, bytes: 248256 },
};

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

  it("gives every font 3270's 431 codes in 3270's columns, at the font's own cell size", () => {
    expect(Object.keys(CELLS)).toEqual([...FONT_NAMES]);
    const base = readAtlas('3270', dist).geometry;
    for (const name of FONT_NAMES) {
      const { geometry, coverage } = readAtlas(name, dist);
      const c = CELLS[name];
      expect([geometry.cellWidth, geometry.cellHeight, geometry.cols], name).toEqual([c.w, c.h, 431]);
      expect(Object.keys(geometry.index), name).toHaveLength(431);
      expect(geometry.index, name).toEqual(base.index);
      expect(coverage.length, name).toBe(c.bytes);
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

  it("keeps 3270's atlas byte-for-byte the one baked before B3", () => {
    // sha256 of dist/atlas.bin and dist/atlas.json at 37b3d22. An independent rebake reproduced
    // both. The default look must not move by one pixel.
    const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
    expect(sha(readAtlas('3270', dist).coverage))
      .toBe('80b2732c241924abf5db607a8d7fee60cdd48d9b30df6c557ef71151cbc7ab11');
    expect(sha(readFileSync(join(dist, 'atlas-3270.json'))))
      .toBe('ab180c1287abd2e340bc74c2843ad5979c5bb490143bed0477ebf88e5e8a7de7');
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
