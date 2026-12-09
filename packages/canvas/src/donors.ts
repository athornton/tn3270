import type { FontName } from './fonts.js';

/** Each font's Terminus donor (spec section 2, Amendment 2026-12-09: the weight per font). */
export const DONORS: Readonly<Record<FontName, string>> = Object.freeze({
  '3270': 'ter-u14n', '3270gt8': 'ter-u12n', '3270-12': 'ter-u12n', '3270gt16': 'ter-u16n',
  '3270-20': 'ter-u20b', '3270gt24': 'ter-u24b', '3270gt32': 'ter-u32n',
});

/** The Thai donor, for every font. */
export const THAI_DONOR = 'unifont-thai';

/** Thai's block, which comes from Unifont, not Terminus (Terminus has no Thai). */
export function isThai(codePoint: number): boolean {
  return codePoint >= 0x0e00 && codePoint <= 0x0e7f;
}
