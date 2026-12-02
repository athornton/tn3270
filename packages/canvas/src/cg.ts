// TYPE-ONLY, AND IT MUST STAY THAT WAY: `dist/cg.js` therefore has NO imports at all, which is what
// keeps this module usable from anywhere, the way `hittest.ts` is. `geometry.ts` is a leaf and
// imports nothing, so this edge is not a cycle even as a type -- it used to come from
// `drawlist.js`, which imports THIS module at runtime, and that was one. `module-cycles.test.ts`
// pins both properties.
import type { AtlasGeometry } from './geometry.js';

/**
 * EBCDIC code point to 3270 Character Generator (CG) index, and CG index to atlas column.
 *
 * BOTH LINKS OF THE GLYPH CHAIN LIVE HERE, in the order a character travels them: an EBCDIC byte
 * becomes a CG code (`ebcdicToCg`), and a CG code becomes the atlas column that holds its bitmap
 * (`column`). They are consecutive steps of one lookup and both fall back to `CG_BOXSOLID` below,
 * so splitting them across two modules bought nothing and cost an import cycle -- `column` used to
 * live in `drawlist.ts`, which `keypad.ts` then had to import at runtime while `drawlist.ts`
 * imported `keypad.ts` back.
 *
 * ## WHY THIS TABLE HAS TO EXIST, AGAINST WHAT THE SPEC ORIGINALLY CLAIMED
 *
 * The design said x3270's `3270.bdf` is indexed by EBCDIC, so the atlas would need "no
 * translation step". THAT IS WRONG, and it was caught by a test rather than by reading.
 * The font's own comment says *"Page 0: EBCDIC US-International set, CG order"* -- the
 * character SET is EBCDIC's, but the ORDER is the Character Generator's. Measured from the
 * vendored font: `ENCODING 16` is `space` where EBCDIC space is 0x40, and `ENCODING 160`
 * is `A` where EBCDIC `A` is 0xc1.
 *
 * The atlas is still the right choice -- APL really is free on page 1, and bitmaps at
 * integer scale really are deterministic -- but the no-translation argument was
 * overstated. This is what it costs: one 256-byte lookup.
 *
 * ## PROVENANCE
 *
 * Generated mechanically from `ebc2cg0[256]` in x3270 4.5's `x3270/xtables.c:76`, same
 * BSD-3-clause source as the font itself (see assets/LICENSE-3270-font.txt), so the table
 * and the glyphs cannot disagree about which index means what.
 *
 * It is CORROBORATED INDEPENDENTLY by the font's own glyph names: the table sends EBCDIC
 * 0x40 to 16, 0xc1 to 160 and 0x81 to 128, and the BDF names those encodings `space`, `A`
 * and `a`. Two sources, generated separately, agreeing -- which is a stronger footing than
 * the premise it replaces had.
 *
 * 55 of the 256 EBCDIC codes are unmapped and point at CG 0xdf, which the font names
 * `boxsolid`: x3270's visible "unprintable" indicator rather than a blank, so a host
 * sending junk shows something is wrong instead of nothing at all.
 */
const EBC2CG: readonly number[] = Object.freeze([
  /* 00 */ 0x00, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf,
  /* 08 */ 0xdf, 0xdf, 0xdf, 0xdf, 0x02, 0x03, 0x00, 0x00,
  /* 10 */ 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0x04, 0xdf, 0xdf,
  /* 18 */ 0xdf, 0x05, 0xdf, 0xdf, 0x9f, 0xdf, 0x9e, 0xdf,
  /* 20 */ 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf,
  /* 28 */ 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf,
  /* 30 */ 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf,
  /* 38 */ 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf, 0xdf,
  /* 40 */ 0x10, 0x01, 0x55, 0x50, 0x40, 0x5a, 0x45, 0x9c,
  /* 48 */ 0x4f, 0x5f, 0x1b, 0x32, 0x09, 0x0d, 0x35, 0x16,
  /* 50 */ 0x30, 0x4a, 0x56, 0x51, 0x41, 0x5c, 0x57, 0x52,
  /* 58 */ 0x42, 0x2a, 0x19, 0x1a, 0xbf, 0x0c, 0xbe, 0x36,
  /* 60 */ 0x31, 0x14, 0x75, 0x70, 0x60, 0x7a, 0x65, 0xbc,
  /* 68 */ 0xbd, 0x7f, 0x17, 0x33, 0x2e, 0x2f, 0x08, 0x18,
  /* 70 */ 0x9b, 0x7b, 0x76, 0x71, 0x61, 0x7c, 0x77, 0x72,
  /* 78 */ 0x62, 0x3d, 0x34, 0x2c, 0x2d, 0x12, 0x11, 0x13,
  /* 80 */ 0xbb, 0x80, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86,
  /* 88 */ 0x87, 0x88, 0x6c, 0x6d, 0xf7, 0x49, 0xf9, 0xd6,
  /* 90 */ 0x38, 0x89, 0x8a, 0x8b, 0x8c, 0x8d, 0x8e, 0x8f,
  /* 98 */ 0x90, 0x91, 0x6a, 0x6b, 0x9a, 0x3f, 0xba, 0x1f,
  /* a0 */ 0x54, 0x3b, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97,
  /* a8 */ 0x98, 0x99, 0x6e, 0x6f, 0xd7, 0x48, 0xd9, 0xd1,
  /* b0 */ 0x3a, 0x1c, 0x1d, 0x39, 0xd0, 0x2b, 0x1e, 0x4b,
  /* b8 */ 0x4c, 0x4d, 0x0a, 0x0b, 0x37, 0x3c, 0x3e, 0x5b,
  /* c0 */ 0x0f, 0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6,
  /* c8 */ 0xa7, 0xa8, 0x07, 0x58, 0x53, 0x43, 0x5d, 0x46,
  /* d0 */ 0x0e, 0xa9, 0xaa, 0xab, 0xac, 0xad, 0xae, 0xaf,
  /* d8 */ 0xb0, 0xb1, 0x67, 0x59, 0x4e, 0x44, 0x5e, 0x47,
  /* e0 */ 0x15, 0x9d, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7,
  /* e8 */ 0xb8, 0xb9, 0x68, 0x78, 0x73, 0x63, 0x7d, 0x66,
  /* f0 */ 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27,
  /* f8 */ 0x28, 0x29, 0x69, 0x79, 0x74, 0x64, 0x7e, 0x06,]);

/** The CG index the font draws for an unmapped EBCDIC byte: a solid box. */
export const CG_BOXSOLID = 0xdf;

/**
 * The font's page 1, where a Graphic Escape byte `e` draws: CG `CG_PAGE_1 | ebcdicToCg(e)`.
 * x3270 selects it with `byte1 = 1` (x3270/screen.c:1445, :2775). `3270.bdf`'s page 1 is the APL
 * set (`apl_*` glyphs, ENCODING 257-505); the other fonts get it from the bake-time fill.
 */
export const CG_PAGE_1 = 0x100;

/**
 * The font's default character, 514 (`3270.bdf`'s `DEFAULT_CHAR`, line 60): a stipple. The X server
 * draws it for a code the font lacks, so x3270 shows it for a GE byte whose page-1 code is missing.
 * Every atlas has it (each carries `3270`'s 431-code index).
 */
export const CG_DEFAULT_CHAR = 514;

/**
 * Translate one EBCDIC byte to its CG glyph index.
 *
 * Out-of-range input yields `CG_BOXSOLID` rather than throwing: this sits on the drawing
 * path, and a malformed byte from a host must show as a visible box, not crash a window.
 */
export function ebcdicToCg(ebcdic: number): number {
  return EBC2CG[ebcdic & 0xff] ?? CG_BOXSOLID;
}

/**
 * The atlas column for a CG code, falling back to the solid box.
 *
 * A MISS MUST NOT BECOME AN OUT-OF-RANGE COLUMN. Sampling past the end of the atlas draws
 * whichever glyph sits next along, which reads as corruption rather than as a missing
 * character -- so an unknown code gets x3270's visible unprintable marker instead.
 *
 * THE ONE COPY, SHARED BY `drawlist.ts` AND `keypad.ts`. `atlas.index` is a sparse map and
 * emphatically not the identity: 175 of its 431 entries differ from their CG code, because the
 * font's encodings run 0..543 with holes and the atlas is packed. Any second calculation --
 * `cg % atlas.cols` was the one proposed for the keypad -- both loses the fallback above and
 * returns the wrong column for every code past 256, which is a font bug only a golden could catch.
 */
export function column(atlas: AtlasGeometry, cg: number): number {
  return atlas.index[cg] ?? atlas.index[CG_BOXSOLID] ?? 0;
}
