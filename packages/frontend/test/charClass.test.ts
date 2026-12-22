import { describe, it, expect } from 'vitest';
import { DEFAULT_CHAR_CLASS, charClassOf, parseCharClass } from '../src/charClass.js';

// x3270/select.c:176-210, suite3270 4.5, pasted verbatim.
const X3270 = [
  32, 1, 1, 1, 1, 1, 1, 1, 1, 32, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 58, 59, 60, 61, 62, 63,
  64, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 91, 92, 93, 94, 48,
  96, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 123, 124, 125, 126, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  32, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175,
  176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 178, 188, 189, 190, 191,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 215, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 247, 48, 48, 48, 48, 48, 48, 48, 48,
];

describe('the default character classes', () => {
  it('is x3270\'s table, all 256 entries', () => {
    expect(DEFAULT_CHAR_CLASS).toEqual(X3270);
  });
  it('keeps the table\'s quirk: » (0xBB) is class 178, not 187', () => {
    expect(charClassOf(0xbb)).toBe(178);
  });
  it('puts letters, digits and underscore in one class, and space and NUL in another', () => {
    expect(new Set(['A', 'z', '0', '9', '_', 'é'].map((c) => charClassOf(c.codePointAt(0)!)))).toEqual(new Set([48]));
    expect(charClassOf(0x20)).toBe(32);
    expect(charClassOf(0x00)).toBe(32);
    expect(charClassOf(0xa0)).toBe(32);
  });
  it('gives each code point from 0x100 up a class of its own, as ucs4_class does', () => {
    expect(charClassOf(0x2190)).toBe(0x2190);
    expect(charClassOf(0x2191)).not.toBe(charClassOf(0x2190));
  });
});

describe('parseCharClass, x3270\'s reclass grammar', () => {
  it('sets one entry: high:value', () => {
    const t = parseCharClass('45:48');
    expect(t[45]).toBe(48);
    expect(t[46]).toBe(46);
  });
  it('sets a range: low-high:value, several separated by commas', () => {
    const t = parseCharClass('33-47:48,58:48');
    for (let i = 33; i <= 47; i++) expect(t[i]).toBe(48);
    expect(t[58]).toBe(48);
    expect(t[59]).toBe(59);
  });
  it('leaves the default table untouched', () => {
    parseCharClass('45:48');
    expect(DEFAULT_CHAR_CLASS[45]).toBe(45);
  });
  it.each([
    [''], ['45'], ['45:'], [':48'], ['-45:48'], ['45-:48'], ['50-40:48'], ['256:1'], ['1:256'],
    ['45:48,'], ['4 5:48'], ['45;48'], ['1-2-3:4'],
  ])('refuses %j', (spec) => {
    expect(() => parseCharClass(spec)).toThrow(/-cc/);
  });
});
