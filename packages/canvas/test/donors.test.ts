import { describe, it, expect } from 'vitest';
import { FONT_NAMES } from '../src/fonts.js';
import { DONORS, THAI_DONOR, isThai } from '../src/donors.js';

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
