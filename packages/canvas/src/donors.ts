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

/**
 * Which donor a font's atlas should take `codePoint` from: Thai goes to `THAI_DONOR`, everything
 * else to the font's own `DONORS[fontName]` -- and when that donor lacks the code point (checked
 * through `has`, which the caller supplies so this stays pure and `node:`-import-free: the bake
 * passes a closure over its own loaded BDFs), the OTHER donor, if it has it. Throws, naming the
 * code point and the font, when neither has it -- a bake error, not a silent gap (spec section 2,
 * "Donor glyphs": "A code point the chosen donor lacks falls back to the other donor; one
 * neither has is a bake error naming it").
 *
 * Extracted from `scripts/build-atlas.mjs` (final review, 2026-12-09, item 3) so the donor
 * selection rule -- including the fallback and the error -- has its own unit tests, independent
 * of the BDF files and the rest of the bake.
 */
export function chooseDonor(
  codePoint: number,
  fontName: FontName,
  has: (donorName: string, codePoint: number) => boolean,
): string {
  const primary = isThai(codePoint) ? THAI_DONOR : DONORS[fontName];
  const secondary = isThai(codePoint) ? DONORS[fontName] : THAI_DONOR;
  if (has(primary, codePoint)) return primary;
  if (has(secondary, codePoint)) return secondary;
  throw new Error(`donor: neither ${primary} nor ${secondary} has U+${codePoint.toString(16).padStart(4, '0')}, `
    + `needed by ${fontName}'s atlas`);
}
