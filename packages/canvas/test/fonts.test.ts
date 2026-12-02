import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  FONT_NAMES, DEFAULT_FONT, FONT_LABELS, isFontName, parseFontName,
} from '../src/fonts.js';

/**
 * Every expected value here is typed out by hand from x3270's own resource file,
 * suite3270-4.5 `x3270/fb-x3270:151-158` (`x3270.emulatorFontList`), not derived from the module:
 *
 *   3270 Font (14 point): #resize 3270
 *   8-point Font: #resize 3270gt8
 *   12-point Font: #resize 3270-12
 *   16-point Font: #resize 3270gt16
 *   20-point Font: #resize 3270-20
 *   24-point Font: #resize 3270gt24
 *   32-point Font: #resize 3270gt32
 */
describe('FONT_NAMES', () => {
  it("is x3270's seven fonts in x3270's MENU order, 3270 first", () => {
    expect([...FONT_NAMES]).toEqual(
      ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32']);
  });

  it('cannot be edited at run time', () => {
    expect(Object.isFrozen(FONT_NAMES)).toBe(true);
    expect(Object.isFrozen(FONT_LABELS)).toBe(true);
  });
});

describe('DEFAULT_FONT', () => {
  it('is 3270, the font drawn today', () => {
    expect(DEFAULT_FONT).toBe('3270');
  });
});

describe('FONT_LABELS', () => {
  it("carries x3270's label for each font, character for character", () => {
    expect(FONT_LABELS).toEqual({
      '3270': '3270 Font (14 point)',
      '3270gt8': '8-point Font',
      '3270-12': '12-point Font',
      '3270gt16': '16-point Font',
      '3270-20': '20-point Font',
      '3270gt24': '24-point Font',
      '3270gt32': '32-point Font',
    });
  });
});

describe('isFontName', () => {
  it('accepts each of the seven', () => {
    for (const n of ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32']) {
      expect(isFontName(n), n).toBe(true);
    }
  });

  it('rejects near misses, other case, and names x3270 has but we do not offer', () => {
    // `3270b` and `3270gt12` are real x3270 files; bold is an overstrike here, and gt12 is not on
    // x3270's menu either.
    for (const n of ['', '3270 ', ' 3270', '3270GT8', '3270gt12', '3270b', '3270-14', 'fixed']) {
      expect(isFontName(n), JSON.stringify(n)).toBe(false);
    }
  });

  it('rejects names inherited from Object.prototype', () => {
    // An `s in FONT_LABELS` membership test passes all three.
    for (const n of ['constructor', 'toString', '__proto__']) {
      expect(isFontName(n), n).toBe(false);
    }
  });
});

describe('parseFontName', () => {
  it('returns a valid name unchanged', () => {
    expect(parseFontName('3270gt24')).toBe('3270gt24');
    expect(parseFontName('3270', '-efont')).toBe('3270');
  });

  it('names -efont, all seven fonts and the rejected value', () => {
    expect(() => parseFontName('big')).toThrow(new Error(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "big"'));
  });

  it('names the flag it is given instead, and quotes an empty value visibly', () => {
    expect(() => parseFontName('', '--font')).toThrow(new Error(
      '--font takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not ""'));
  });

  it('throws a plain Error, for each front end to wrap in its own usage error', () => {
    let caught: unknown;
    try { parseFontName('nope'); } catch (err) { caught = err; }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).constructor).toBe(Error);
  });
});

describe('the package barrel', () => {
  it('re-exports the font list and its parser from @tn3270/canvas', async () => {
    // Through the BUILT barrel (`dist/index.js`), as `packages/gui` and `packages/web` import it.
    // Loaded HERE, not at the top of the file: with no `dist/` (a fresh clone, `npm test` before
    // `npm run build`) a static import would fail the whole file's collection and hide the pure
    // unit tests above behind a build-state error; this way only this test needs the build.
    // `toEqual` and calls, not `toBe`: the barrel's `dist/fonts.js` is a different module instance
    // from the `src/fonts.ts` imported above.
    const canvas = await import('@tn3270/canvas');
    expect(canvas.FONT_NAMES).toEqual(
      ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32']);
    expect(canvas.DEFAULT_FONT).toBe('3270');
    expect(canvas.FONT_LABELS['3270gt32']).toBe('32-point Font');
    expect(canvas.isFontName('3270-20')).toBe(true);
    expect(() => canvas.parseFontName('big')).toThrow(new Error(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "big"'));
  });
});

describe('dist/fonts.js', () => {
  it('imports nothing, so any graph may include it, a browser page included', () => {
    // The BUILT file, because that is what a page or a Node front end loads. Comments are
    // stripped first: the docstring may say "import" in prose.
    const dist = join(dirname(dirname(fileURLToPath(import.meta.url))), 'dist', 'fonts.js');
    const code = readFileSync(dist, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    expect(code, 'dist/fonts.js is empty -- run npm run build').toMatch(/FONT_NAMES/);
    expect(code.match(/\bimport\b.*$|\bfrom\s*['"].*$|\brequire\s*\(.*$/gm) ?? [],
      'fonts.js must import nothing').toEqual([]);
  });
});
