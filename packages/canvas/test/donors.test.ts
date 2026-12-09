import { describe, it, expect } from 'vitest';
import { FONT_NAMES } from '../src/fonts.js';
import { DONORS, THAI_DONOR, isThai, chooseDonor } from '../src/donors.js';

/**
 * `DONORS`: each font's Terminus donor (15c spec section 2's table; Amendment 2026-12-09, the
 * weight per font), and `isThai`, Thai's Unicode block.
 */
describe('DONORS', () => {
  it('covers exactly FONT_NAMES, no more and no fewer', () => {
    expect(Object.keys(DONORS).sort()).toEqual([...FONT_NAMES].sort());
  });

  it("gives 3270-20 and 3270gt24 Terminus's BOLD weight ('...b'), the spec table's donor files", () => {
    expect(DONORS['3270-20']).toBe('ter-u20b');
    expect(DONORS['3270gt24']).toBe('ter-u24b');
  });

  it("gives the other five fonts Terminus's NORMAL weight ('...n'), the spec table's donor files", () => {
    expect(DONORS['3270']).toBe('ter-u14n');
    expect(DONORS['3270gt8']).toBe('ter-u12n');
    expect(DONORS['3270-12']).toBe('ter-u12n');
    expect(DONORS['3270gt16']).toBe('ter-u16n');
    expect(DONORS['3270gt32']).toBe('ter-u32n');
  });

  it('names a bold file for exactly the two bold fonts, normal for the rest', () => {
    for (const name of FONT_NAMES) {
      const bold = DONORS[name].endsWith('b');
      expect(bold, name).toBe(name === '3270-20' || name === '3270gt24');
    }
  });
});

describe('THAI_DONOR', () => {
  it('is the Unifont Thai subset, for every font', () => {
    expect(THAI_DONOR).toBe('unifont-thai');
  });
});

describe('isThai', () => {
  it('is true exactly for U+0E00-U+0E7F', () => {
    expect(isThai(0x0e00)).toBe(true);
    expect(isThai(0x0e7f)).toBe(true);
    expect(isThai(0x0e01)).toBe(true);
    expect(isThai(0x0e5b)).toBe(true);
  });

  it('is false just outside the block', () => {
    expect(isThai(0x0dff)).toBe(false);
    expect(isThai(0x0e80)).toBe(false);
  });

  it('is false far outside the block', () => {
    expect(isThai(0x41)).toBe(false);
    expect(isThai(0)).toBe(false);
  });
});

/**
 * `chooseDonor`: the selection rule `scripts/build-atlas.mjs` used to inline (final review,
 * 2026-12-09, item 3; spec section 2, "Donor glyphs": "A code point the chosen donor lacks falls
 * back to the other donor; one neither has is a bake error naming it"). `has` is a fake here --
 * no BDF is parsed -- so these cover the RULE, independent of whether any real donor file
 * actually has a given glyph.
 */
describe('chooseDonor', () => {
  it("picks THAI_DONOR for a Thai code point when it has the glyph", () => {
    expect(chooseDonor(0x0e01, '3270', (d) => d === THAI_DONOR)).toBe(THAI_DONOR);
  });

  it("picks the font's own Terminus donor for a non-Thai code point when it has the glyph", () => {
    expect(chooseDonor(0x3b1, '3270gt24', (d) => d === DONORS['3270gt24'])).toBe(DONORS['3270gt24']);
  });

  it('falls back to the other donor when the first-choice donor lacks the glyph', () => {
    // Non-Thai, but only THAI_DONOR (not the font's own Terminus file) has it.
    expect(chooseDonor(0x3b1, '3270', (d) => d === THAI_DONOR)).toBe(THAI_DONOR);
    // Thai, but only the font's own Terminus file (not THAI_DONOR) has it.
    expect(chooseDonor(0x0e01, '3270', (d) => d === DONORS['3270'])).toBe(DONORS['3270']);
  });

  it('throws, naming the code point and the font, when neither donor has the glyph', () => {
    expect(() => chooseDonor(0x0e01, '3270gt32', () => false))
      .toThrow(/donor: neither unifont-thai nor ter-u32n has U\+0e01, needed by 3270gt32's atlas/);
    expect(() => chooseDonor(0x3b1, '3270gt16', () => false))
      .toThrow(/donor: neither ter-u16n nor unifont-thai has U\+03b1, needed by 3270gt16's atlas/);
  });

  it('calls `has` with the candidate donor name and the same code point it was given', () => {
    const calls: [string, number][] = [];
    chooseDonor(0x0e01, '3270', (d, cp) => { calls.push([d, cp]); return d === DONORS['3270']; });
    expect(calls).toEqual([[THAI_DONOR, 0x0e01], [DONORS['3270'], 0x0e01]]);
  });
});
