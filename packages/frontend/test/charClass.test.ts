import { describe, it, expect } from 'vitest';
import { DEFAULT_CHAR_CLASS, URL_CHAR_CLASS, charClassOf, parseCharClass } from '../src/charClass.js';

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

// x3270/select.c's `url_char_class`, suite3270 4.5, pasted verbatim a second, independent time
// (not copied from charClass.ts) so a transcription slip in either place shows up as a mismatch.
const X3270_URL_CHAR_CLASS = [
  32, 1, 1, 1, 1, 1, 1, 1, 1, 32, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  32, 33, 34, 35, 36, 48, 48, 39, 40, 41, 42, 43, 44, 45, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 59, 60, 61, 62, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48,
  48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 48, 92, 48, 94, 48,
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

describe('the URL character classes', () => {
  it('is x3270\'s url_char_class table, all 256 entries', () => {
    expect(URL_CHAR_CLASS).toHaveLength(256);
    expect(URL_CHAR_CLASS).toEqual(X3270_URL_CHAR_CLASS);
  });
  it.each([
    ['%', 48], ['&', 48], ['.', 48], ['/', 48], [':', 48], ['?', 48], ['@', 48],
    [' ', 32], ['"', 34], ['<', 60], ['>', 62],
  ])('classes %j as %i', (ch, want) => {
    expect(charClassOf((ch as string).codePointAt(0)!, URL_CHAR_CLASS)).toBe(want);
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
  it('accepts the 0-255 boundary on both ends: 0-255:7 sets every entry', () => {
    const t = parseCharClass('0-255:7');
    expect(t[0]).toBe(7);
    expect(t[255]).toBe(7);
    expect(t.length).toBe(256);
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

  // Traced against x3270's reclass (select.c:247-311), not against this file's own output: each
  // of these is accepted, with the effect noted, because reclass has no check that would reject
  // it, even though a reader might expect otherwise.
  it.each([
    // Leading zeros are plain digit accumulation (`n = n*10 + digit`) -- '0' contributes
    // nothing, so '045' builds to 45 exactly as '45' would. Sets only entry 45 (to 48).
    ['045:48', (t: number[]) => { expect(t[45]).toBe(48); expect(t[44]).toBe(44); expect(t[46]).toBe(46); }],
    // '5:2-9': the FIRST number (5) is read before any ':' or '-', so it becomes `high` at the
    // ':'. Then '2' becomes the pending number, '-' moves it to `low` (2), and '9' is the
    // trailing number read at '\0', which becomes `value`. low=2, high=5 (unchanged since the
    // ':' set it), value=9: the loop `for (i = low; i <= high; i++)` sets entries 2..5 to 9.
    ['5:2-9', (t: number[]) => {
      for (let i = 2; i <= 5; i++) expect(t[i]).toBe(9);
      expect(t[1]).toBe(DEFAULT_CHAR_CLASS[1]);
      expect(t[6]).toBe(DEFAULT_CHAR_CLASS[6]);
    }],
    // '45:48:50': the first ':' sets high=45. Nothing clears `high` before the second ':' --
    // reclass only clears it in the ',' / '\0' branch -- so the second ':' silently overwrites
    // high to 48 (and the 45 is lost, never used). At '\0', low==-1 so low=high=48, and the
    // trailing '50' is the value: only entry 48 is set, to 50.
    ['45:48:50', (t: number[]) => { expect(t[48]).toBe(50); expect(t[45]).toBe(45); }],
  ])("x3270's reclass quirk %j", (spec, check) => {
    check(parseCharClass(spec));
  });
});
