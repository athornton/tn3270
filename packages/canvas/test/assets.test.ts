import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALL_ATLAS_FILES, FONT_LICENCE_FILE, atlasFiles, isCanvasSourceDist, readAtlas,
} from '../src/assets.js';
import type { FontName } from '../src/fonts.js';

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Canvas's own built output. Passed explicitly: under vitest `readAtlas`'s default is `src/`. */
const distDir = join(pkg, 'dist');

/**
 * `readAtlas`'s missing-atlas message must fit WHERE it looked.
 *
 * The rebuild-canvas hint is right for canvas's own `dist` and wrong for a bundled or installed
 * GUI, which passes its own directory and has no canvas package to rebuild. Each layout is built
 * in a temp directory, so no test deletes this tree's own built atlas.
 */

/** A temp `root/<pkgDir>/<sub>` with `package.json` named `name`, and `src/` when `withSrc`. */
function layout(name: string, sub: string, withSrc: boolean): { root: string; dir: string } {
  const root = mkdtempSync(join(tmpdir(), 'atlas-layout-'));
  const p = join(root, 'pkg');
  mkdirSync(join(p, sub), { recursive: true });
  if (withSrc) mkdirSync(join(p, 'src'));
  writeFileSync(join(p, 'package.json'), JSON.stringify({ name }));
  return { root, dir: join(p, sub) };
}

describe('readAtlas: which hint, by layout', () => {
  const cases = [
    { what: "canvas's dist in a source checkout", name: '@tn3270/canvas', sub: 'dist', src: true, rebuild: true },
    { what: 'an INSTALLED canvas (dist, no src)', name: '@tn3270/canvas', sub: 'dist', src: false, rebuild: false },
    { what: "the GUI bundle's app/ (assets.ts inlined there)", name: '@tn3270/gui', sub: 'app', src: false, rebuild: false },
    { what: "the GUI bundle's app/ in a checkout", name: '@tn3270/gui', sub: 'app', src: true, rebuild: false },
    { what: "another package's dist", name: '@tn3270/gui', sub: 'dist', src: true, rebuild: false },
  ];
  for (const c of cases) {
    it(`${c.what}: ${c.rebuild ? 'rebuild canvas' : 'install incomplete'}`, () => {
      const { root, dir } = layout(c.name, c.sub, c.src);
      try {
        expect(isCanvasSourceDist(dir)).toBe(c.rebuild);
        expect(() => readAtlas('3270', dir)).toThrow(c.rebuild
          ? '@tn3270/canvas has not been built: run npm run build -w @tn3270/canvas'
          : `the glyph atlas is missing from ${dir}: this install is incomplete`);
      } finally { rmSync(root, { recursive: true, force: true }); }
    });
  }

  it("this checkout's own canvas dist counts as a source dist", () => {
    expect(isCanvasSourceDist(distDir)).toBe(true);
  });
});

describe('readAtlas', () => {
  it('names the directory, and not a canvas rebuild, when given a directory of its own', () => {
    const d = mkdtempSync(join(tmpdir(), 'atlas-'));
    try {
      expect(() => readAtlas('3270gt16', d)).toThrow(`the glyph atlas is missing from ${d}: this install is incomplete`);
      expect(() => readAtlas('3270gt16', d)).not.toThrow(/npm run build/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('atlasFiles names one pair per font by ONE rule, with no special case for 3270', () => {
    // The pre-B3 names were `atlas.json`/`atlas.bin`. Keeping them for the default font would be
    // the special case the spec removes, and a reader asking for '3270' would then miss the bake.
    expect(atlasFiles('3270')).toEqual({ geometry: 'atlas-3270.json', coverage: 'atlas-3270.bin' });
    expect(atlasFiles('3270gt16')).toEqual({ geometry: 'atlas-3270gt16.json', coverage: 'atlas-3270gt16.bin' });
    expect(atlasFiles('3270-20')).toEqual({ geometry: 'atlas-3270-20.json', coverage: 'atlas-3270-20.bin' });
  });

  it('ALL_ATLAS_FILES is all fourteen, in FONT_NAMES order, geometry before coverage', () => {
    expect([...ALL_ATLAS_FILES]).toEqual([
      'atlas-3270.json', 'atlas-3270.bin', 'atlas-3270gt8.json', 'atlas-3270gt8.bin',
      'atlas-3270-12.json', 'atlas-3270-12.bin', 'atlas-3270gt16.json', 'atlas-3270gt16.bin',
      'atlas-3270-20.json', 'atlas-3270-20.bin', 'atlas-3270gt24.json', 'atlas-3270gt24.bin',
      'atlas-3270gt32.json', 'atlas-3270gt32.bin',
    ]);
    expect(Object.isFrozen(ALL_ATLAS_FILES)).toBe(true);
  });

  it('FONT_LICENCE_FILE names the licence that sits beside the BDFs', () => {
    expect(FONT_LICENCE_FILE).toBe('LICENSE-3270-font.txt');
    expect(existsSync(join(pkg, 'assets', FONT_LICENCE_FILE))).toBe(true);
  });

  it('readAtlas refuses a name that is not a font, listing the seven, before reading anything', () => {
    // The real, built dist: an ENOENT cannot be what makes this throw.
    expect(() => readAtlas('big' as FontName, distDir)).toThrow(new Error(
      'readAtlas takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "big"'));
  });

  it('atlasFiles refuses a name that is not a font, too', () => {
    // The bake names its output through atlasFiles, so a bad name must not become `atlas-big.bin`.
    expect(() => atlasFiles('atlas' as FontName)).toThrow(new Error(
      'atlasFiles takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "atlas"'));
  });

  it('readAtlas reads the named font from the directory given, and 3270 when none is named', () => {
    // `coverage.length` is `cols x cellWidth x cellHeight`, not a literal: `cols` is 431 CG codes
    // plus the donor set (15c), the same total for every font, so it is read off the geometry
    // rather than pinned here (that pin lives in `bake.test.ts`, against the atlas that bakes it).
    const small = readAtlas('3270gt8', distDir);
    expect([small.geometry.cellWidth, small.geometry.cellHeight]).toEqual([5, 8]);
    expect(small.coverage.length).toBe(small.geometry.cols * 5 * 8);
    const dflt = readAtlas(undefined, distDir);
    expect([dflt.geometry.cellWidth, dflt.geometry.cellHeight]).toEqual([9, 14]);
    expect(dflt.coverage.length).toBe(dflt.geometry.cols * 9 * 14);
  });
});
