import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  Screen, resolve, Color, cp037, CodePage as CodePageClass, resolveCodePage,
  type ResolvedCell, type CodePage,
} from '@tn3270/core';
import { SCHEMES, schemeRgb, type Scheme } from '@tn3270/frontend';
import { drawList, glyphFor, FIXED_CURSOR_RGB } from '../src/drawlist.js';
import type { AtlasGeometry } from '../src/geometry.js';
import { ebcdicToCg, CG_BOXSOLID, column } from '../src/cg.js';
import { readAtlas } from '../src/assets.js';
import { unicodeToCg } from '../src/uni2cg.js';

/** The real 3270 atlas, so the glyph indices under test are the ones that will be drawn. */
const atlas: AtlasGeometry = readAtlas('3270',
  join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')).geometry;

/** A 24x80 screen with the given EBCDIC bytes placed at the given addresses. */
function screenWith(chars: readonly [number, number][]): Screen {
  const s = new Screen({ rows: 24, cols: 80 });
  for (const [addr, ebcdic] of chars) s.setChar(addr, ebcdic);
  return s;
}

const listFor = (s: Screen, scheme: Scheme = SCHEMES.default!, oia?: string) => {
  const snap = s.snapshot();
  return drawList(snap, resolve(snap), atlas, scheme, oia);
};

/** A 24x80 screen using the given code page, with the given EBCDIC bytes placed at the given addresses. */
function screenWithPage(page: CodePage, chars: readonly [number, number][]): Screen {
  const s = new Screen({ rows: 24, cols: 80, codePage: page });
  for (const [addr, ebcdic] of chars) s.setChar(addr, ebcdic);
  return s;
}

/**
 * The EBCDIC byte `page` decodes to `codePoint`, scanned rather than hardcoded -- per the task,
 * found from `resolveCodePage`, not from memory.
 */
function byteFor(page: CodePage, codePoint: number): number {
  for (let b = 0; b <= 0xff; b++) {
    if (page.toUnicode(b).codePointAt(0) === codePoint) return b;
  }
  throw new Error(`page ${page.name} has no byte for U+${codePoint.toString(16)}`);
}

describe('drawList', () => {
  it('emits one entry per screen cell', () => {
    const dl = listFor(screenWith([[0, 0xc1]]));
    expect(dl.cells).toHaveLength(24 * 80);
  });

  it('places cell (row, col) at the right pixel', () => {
    const dl = listFor(screenWith([[81, 0xc1]]));    // row 2, col 2 (0-based 1,1)
    expect(dl.cells[81]).toMatchObject({ x: atlas.cellWidth, y: atlas.cellHeight });
  });

  it('looks the glyph up through the CG MAP, not by EBCDIC value', () => {
    // The correction that Task 3 forced. EBCDIC 0xc1 must draw 'A', which lives at CG 160
    // -- so the column is index[160], and emphatically not index[0xc1].
    const dl = listFor(screenWith([[0, 0xc1]]));
    expect(dl.cells[0]!.glyph).toBe(atlas.index[ebcdicToCg(0xc1)]);
    expect(dl.cells[0]!.glyph).not.toBe(atlas.index[0xc1]);
  });

  it('converts Color3279 codes to RGB, since the atlas is colorless coverage', () => {
    const dl = listFor(screenWith([[0, 0xc1]]));
    // Default unformatted foreground is green on a 3279.
    expect(dl.cells[0]!.fg).toEqual(schemeRgb(SCHEMES.default!, Color.GREEN));
    expect(dl.cells[0]!.fg).not.toBe(Color.GREEN);      // a code, not an Rgb
  });

  it('SWAPS foreground and background for a reverse-video cell', () => {
    // Reverse video is the one attribute a blitter cannot infer, and getting it wrong is
    // invisible on a mostly-empty screen. Asserted as a swap of the same two colors
    // rather than against literal RGB, so a palette change does not break it.
    const s = screenWith([[0, 0xc1]]);
    const snap = s.snapshot();
    const plain = drawList(snap, resolve(snap), atlas, SCHEMES.default!).cells[0]!;
    const flipped = resolve(snap).map((c, i): ResolvedCell => (i === 0 ? { ...c, reverse: true } : c));
    const reversed = drawList(snap, flipped, atlas, SCHEMES.default!).cells[0]!;
    expect(reversed.fg).toEqual(plain.bg);
    expect(reversed.bg).toEqual(plain.fg);
  });

  it('marks exactly one cell as the cursor', () => {
    const dl = listFor(screenWith([[0, 0xc1]]));
    expect(dl.cells.filter((c) => c.cursor)).toHaveLength(1);
  });

  it('DRAWS A HIDDEN CELL BLANK, never its text', () => {
    // THE SECURITY CASE. core's own comment: `hidden` "is the ONLY thing standing between
    // a password field and the screen", and `text`/`ebcdic` are deliberately NOT
    // pre-redacted. The TUI blanks it at render.ts:369 and the GUI matches. Without this
    // the window shows passwords -- and Task 10 commits screenshots to git.
    const s = screenWith([[0, 0xc1]]);
    const snap = s.snapshot();
    const hidden = resolve(snap).map((c, i): ResolvedCell => (i === 0 ? { ...c, hidden: true } : c));
    const dl = drawList(snap, hidden, atlas, SCHEMES.default!);
    expect(dl.cells[0]!.glyph).toBe(atlas.index[ebcdicToCg(0x40)]);   // CG space
    expect(dl.cells[0]!.glyph).not.toBe(atlas.index[ebcdicToCg(0xc1)]);
  });

  it('carries blink, intensify and underscore through', () => {
    // All three exist on ResolvedCell and the plan's original DrawCell dropped them, which
    // would have silently lost host-specified emphasis.
    const s = screenWith([[0, 0xc1]]);
    const snap = s.snapshot();
    const flagged = resolve(snap).map((c, i): ResolvedCell =>
      (i === 0 ? { ...c, blink: true, bold: true, underscore: true } : c));
    expect(drawList(snap, flagged, atlas, SCHEMES.default!).cells[0]).toMatchObject({
      blink: true, intensify: true, underline: true,
    });
  });

  it('carries a fixed cursor color only when asked: X11 red, x3270 cursorColor', () => {
    const s = screenWith([[0, 0xc1]]);
    const snap = s.snapshot();
    expect(FIXED_CURSOR_RGB).toEqual([255, 0, 0]);
    expect(drawList(snap, resolve(snap), atlas, SCHEMES.default!, undefined, { cursorColor: true }).cursorColor)
      .toEqual([255, 0, 0]);
    expect('cursorColor' in drawList(snap, resolve(snap), atlas, SCHEMES.default!)).toBe(false);
    expect('cursorColor' in drawList(snap, resolve(snap), atlas, SCHEMES.default!, undefined, {})).toBe(false);
  });

  it("draws the overstrike from resolve's bold, not from the wire's intensify", () => {
    // `bold` is x3270's drawing rule (an intensified field in mono, or with highlightBold);
    // `intensify` is only the highlight byte, so drawing from it loses mono's bold fields.
    const s = screenWith([[0, 0xc1], [1, 0xc2]]);
    const snap = s.snapshot();
    const cells = resolve(snap).map((c, i): ResolvedCell =>
      (i === 0 ? { ...c, bold: true, intensify: false } : i === 1 ? { ...c, bold: false, intensify: true } : c));
    const dl = drawList(snap, cells, atlas, SCHEMES.default!);
    expect([dl.cells[0]!.intensify, dl.cells[1]!.intensify]).toEqual([true, false]);
  });

  it('falls back to boxsolid for a byte with no glyph, not to a neighbor', () => {
    // An out-of-range column would sample whichever glyph sits next in the atlas, which
    // reads as corruption. EBCDIC 0x01 is one of the 55 unmapped bytes.
    const dl = listFor(screenWith([[0, 0x01]]));
    expect(dl.cells[0]!.glyph).toBe(atlas.index[CG_BOXSOLID]);
  });

  it('reports the pixel size of the whole screen', () => {
    const dl = listFor(screenWith([]));
    expect(dl.width).toBe(80 * atlas.cellWidth);
    expect(dl.height).toBe(24 * atlas.cellHeight);
  });
});

describe('the OIA', () => {
  it('renders its text THROUGH THE ATLAS, not as canvas text', () => {
    // fillText would pull in a system font, and font rasterisation is the machine-dependent
    // thing that would stop screenshot goldens being byte-reproducible. So the OIA is glyphs
    // from the same atlas as the screen.
    const dl = listFor(screenWith([]), SCHEMES.default!, 'X Wait');
    expect(dl.oia!.cells).toHaveLength(6);
    // 'X' is EBCDIC 0xe7, which is CG-mapped like any other character.
    expect(dl.oia!.cells[0]!.glyph).toBe(atlas.index[ebcdicToCg(0xe7)]);
    // and the space in the middle is the blank glyph, not a gap in the array
    expect(dl.oia!.cells[1]!.glyph).toBe(atlas.index[ebcdicToCg(0x40)]);
    expect(dl.oia!.cells.every((c) => c.y === 24 * atlas.cellHeight)).toBe(true);
  });

  it('truncates the OIA at the screen width rather than wrapping', () => {
    // A status line that reflowed would move the screen above it.
    const dl = listFor(screenWith([]), SCHEMES.default!, 'y'.repeat(200));
    expect(dl.oia!.cells).toHaveLength(80);
    expect(dl.height).toBe(25 * atlas.cellHeight);
  });

  it('is drawn BELOW the screen and is not one of the 1920 cells', () => {
    // The spec is explicit that the OIA lives outside the screen buffer. If it were a
    // cell, a host write could overwrite the status line.
    const dl = listFor(screenWith([]), SCHEMES.default!, 'X Wait');
    expect(dl.cells).toHaveLength(24 * 80);
    expect(dl.oia?.text).toBe('X Wait');
    expect(dl.oia!.y).toBe(24 * atlas.cellHeight);
    expect(dl.height).toBe(25 * atlas.cellHeight);
  });

  it('leaves no room for the OIA when no text is given', () => {
    const dl = listFor(screenWith([]));
    expect(dl.oia).toBeUndefined();
    expect(dl.height).toBe(24 * atlas.cellHeight);
  });
});

describe('the drawing height', () => {
  /*
    THE KEYPAD-REGION BLOCK WAS HERE: five tests covering `keypadRegion`'s placement below the
    screen and the OIA, its button extent, and that showing it changed no screen cell. Deleted
    2026-10-06 with the canvas keypad itself -- neither front end draws one now, so `drawList` has
    no `showKeypad` parameter and `DrawList` no `keypad` member.

    ONE ASSERTION IS KEPT RATHER THAN DELETED WITH THEM, because it was never about the keypad:
    the height of a drawing with an OIA. That was the control case in the old block ("is absent
    unless asked for, and the height is then screen plus OIA"), and with the keypad gone it is the
    WHOLE of what `height` means -- `main.ts`'s `fit` sizes the window from it, and the model-4
    bug that cost an entire operator status line was a height one row short. A deletion that
    removed the keypad's four tests AND this one would have left `height` unpinned for the case
    that still exists, which is the recorded deleting-a-gate shape: the gate goes, and the caller
    it was guarding is forgotten.
  */
  const listWith = (oia?: string) => {
    const snap = screenWith([]).snapshot();
    return drawList(snap, resolve(snap), atlas, SCHEMES.default!, oia);
  };

  it('is the screen plus the OIA row when there is OIA text', () => {
    const list = listWith('X Wait');
    expect(list.oia!.y).toBe(24 * atlas.cellHeight);
    expect(list.height).toBe(25 * atlas.cellHeight);
  });

  it('is the screen alone when there is none', () => {
    // The OIA's row is CONDITIONAL, and this is the half a single test would have missed: a
    // `height` that always added a row would pass the case above and leave a blank line here.
    const list = listWith(undefined);
    expect(list.oia).toBeUndefined();
    expect(list.height).toBe(24 * atlas.cellHeight);
  });

  it('is never taller than its own cells need', () => {
    // Measured off the CELLS rather than recomputed from a row count, so this cannot agree with
    // the implementation's arithmetic by construction. An over-declared height is dead space at
    // the bottom of the window that nothing else would notice.
    const list = listWith('X Wait');
    const lowest = Math.max(
      ...list.cells.map((c) => c.y),
      ...(list.oia?.cells ?? []).map((c) => c.y),
    );
    expect(lowest + atlas.cellHeight).toBe(list.height);
  });
});

describe('drawList honors the scheme it is given', () => {
  it("draws the scheme's blue, not core's", () => {
    // The bug this change fixes: the GUI resolved through core's colorRgb, whose blue is
    // pure #0000ff and unreadable on black. A default 3279 field is green, so recolor one
    // cell by hand rather than relying on the default attribute.
    const s = screenWith([[0, 0xc1]]);
    const snap = s.snapshot();
    const recolored = resolve(snap).map((c, i) =>
      i === 0 ? { ...c, fg: Color.BLUE } : c);

    const readable = drawList(snap, recolored, atlas, SCHEMES.default!);
    const saturated = drawList(snap, recolored, atlas, SCHEMES['3279']!);

    // DERIVED from the registry on purpose. The literal value is pinned once, in
    // frontend's palette.test.ts; what THIS test asserts is that drawList consults the
    // registry at all -- so it fails if drawlist.ts ever regrows a private table, which is
    // the drift that shipped two different blues in the first place.
    expect(readable.cells[0]!.fg).toEqual(schemeRgb(SCHEMES.default!, Color.BLUE));
    expect(saturated.cells[0]!.fg).toEqual([0, 0, 255]);
  });

  it('draws the default green field color from the scheme', () => {
    expect(listFor(screenWith([[0, 0xc1]]), SCHEMES.default!).cells[0]!.fg)
      .toEqual([36, 216, 48]);                       // zti green
    expect(listFor(screenWith([[0, 0xc1]]), SCHEMES.x3270!).cells[0]!.fg)
      .toEqual([0x32, 0xcd, 0x32]);                  // x3270 limegreen
  });

  it("draws the OIA in the scheme too, not in core's colors", () => {
    // The OIA is our chrome, so no host byte says what color it is -- but it must not be
    // the one scheme-independent thing on screen.
    const list = listFor(screenWith([[0, 0xc1]]), SCHEMES.green!, 'X Wait');
    const oia = list.oia!.cells[list.oia!.cells.length - 1]!;
    expect(oia.fg).toEqual([0, 255, 0]);             // green's LIME for neutral-white
    expect(oia.bg).toEqual([0, 0, 0]);
  });
});

describe('the screen\'s code page', () => {
  // The glyph map (cg.ts) is cp037's, so a byte must first become cp037's byte for the same
  // character. Without that, a bracket screen's 0xAD (its '[') draws cp037's 0xAD, Y-acute.
  const cp037Byte = { '[': 0xba, ']': 0xbb, 'Ý': 0xad, '¨': 0xbd } as const;

  it('a bracket (default) screen draws 0xAD 0xBA 0xBB 0xBD as [ Ý ¨ ]', () => {
    const s = screenWith([[0, 0xad], [1, 0xba], [2, 0xbb], [3, 0xbd]]);
    const dl = listFor(s);
    const want = (['[', 'Ý', '¨', ']'] as const).map((c) => column(atlas, ebcdicToCg(cp037Byte[c])));
    expect(dl.cells.slice(0, 4).map((c) => c.glyph)).toEqual(want);
  });

  it('a cp037 screen draws its bytes unchanged', () => {
    const s = new Screen({ rows: 24, cols: 80, codePage: cp037 });
    for (const [a, b] of [[0, 0xad], [1, 0xba], [2, 0xbb], [3, 0xbd]] as const) s.setChar(a, b);
    const dl = listFor(s);
    expect(dl.cells.slice(0, 4).map((c) => c.glyph))
      .toEqual([0xad, 0xba, 0xbb, 0xbd].map((b) => column(atlas, ebcdicToCg(b))));
  });
});

describe('the 15c draw path: Unicode -> CG -> donor -> box (plan Task 6)', () => {
  // The PRE-15c formula, reproduced here rather than imported (`cp037Bytes` is gone): a byte
  // became cp037's byte for the same character, then cp037's CG map. MEASURED (2026-12-09): for
  // bracket and cp037, every byte 0x40-0xFE gives the same CG this way as the new
  // Unicode -> unicodeToCg path, and (checked again for this task) 0x00-0x3F and 0xFF too -- those
  // controls round-trip through cp037 unchanged on both pages. So this is a REGRESSION GUARD, not
  // a new pin: if it ever fails, the new path diverged from the old one.
  const oldColumn = (page: CodePage, b: number): number =>
    column(atlas, ebcdicToCg(cp037.fromUnicode(page.toUnicode(b))));

  it('a bracket (default) screen draws every byte 0x00-0xFF exactly as the pre-15c path did', () => {
    const page = resolveCodePage('bracket');
    const chars: [number, number][] = [];
    for (let b = 0; b < 256; b++) chars.push([b, b]);
    const dl = listFor(screenWith(chars));
    for (let b = 0; b < 256; b++) expect(dl.cells[b]!.glyph).toBe(oldColumn(page, b));
  });

  it('a cp037 screen draws every byte 0x00-0xFF exactly as the pre-15c path did', () => {
    const chars: [number, number][] = [];
    for (let b = 0; b < 256; b++) chars.push([b, b]);
    const dl = listFor(screenWithPage(cp037, chars));
    for (let b = 0; b < 256; b++) expect(dl.cells[b]!.glyph).toBe(oldColumn(cp037, b));
  });

  it('a greek (cp875) screen draws alpha from the donor glyph, not the box', () => {
    const page = resolveCodePage('greek');
    const b = byteFor(page, 0x3b1);                     // α, found from the page, not memorized
    const dl = listFor(screenWithPage(page, [[0, b]]));
    expect(atlas.uni?.[0x3b1]).toBeDefined();
    expect(dl.cells[0]!.glyph).toBe(atlas.uni![0x3b1]);
    expect(dl.cells[0]!.glyph).not.toBe(column(atlas, CG_BOXSOLID));
  });

  it('a russian (cp880) screen draws а (U+0430) from the donor glyph', () => {
    const page = resolveCodePage('russian');
    const b = byteFor(page, 0x0430);
    const dl = listFor(screenWithPage(page, [[0, b]]));
    expect(atlas.uni?.[0x0430]).toBeDefined();
    expect(dl.cells[0]!.glyph).toBe(atlas.uni![0x0430]);
  });

  it('a hebrew (cp424) screen draws א (U+05D0) from the donor glyph', () => {
    const page = resolveCodePage('hebrew');
    const b = byteFor(page, 0x05d0);
    const dl = listFor(screenWithPage(page, [[0, b]]));
    expect(atlas.uni?.[0x05d0]).toBeDefined();
    expect(dl.cells[0]!.glyph).toBe(atlas.uni![0x05d0]);
  });

  it('a thai (cp1160) screen draws ก (U+0E01) from the donor glyph', () => {
    const page = resolveCodePage('thai');
    const b = byteFor(page, 0x0e01);
    const dl = listFor(screenWithPage(page, [[0, b]]));
    expect(atlas.uni?.[0x0e01]).toBeDefined();
    expect(dl.cells[0]!.glyph).toBe(atlas.uni![0x0e01]);
  });

  it('a german (cp273) screen draws Ä (U+00C4) from the 3270 font (CG 0x70), not a donor', () => {
    // Pinned against the vendored table itself rather than against `unicodeToCg(0xc4)` (which
    // would pass even if uni2cg.ts were generated wrong, since both sides would then agree on
    // the same wrong value): tools/x3270/display8.c:78, the "3270cg-1a" table, row "/* CG 070 */"
    // -- its first entry, 0x000000c4, is U+00C4, so the CG code is 0x70.
    const CG_ADIAERESIS = 0x70;
    const page = resolveCodePage('german');
    const b = byteFor(page, 0x00c4);
    const dl = listFor(screenWithPage(page, [[0, b]]));
    expect(unicodeToCg(0x00c4)).toBe(CG_ADIAERESIS);
    // A donor would also be wrong even if present: the 3270 font column must win.
    expect(dl.cells[0]!.glyph).toBe(column(atlas, CG_ADIAERESIS));
  });

  it('a Greek letter draws the solid box on an atlas with no donor glyphs (hand-built)', () => {
    // Hand-built: the real atlas's own geometry, minus `uni` -- `AtlasGeometry.uni` is optional
    // exactly so a test atlas need not carry donor glyphs.
    const noUniAtlas: AtlasGeometry = {
      cellWidth: atlas.cellWidth, cellHeight: atlas.cellHeight, cols: atlas.cols, index: atlas.index,
    };
    const page = resolveCodePage('greek');
    const b = byteFor(page, 0x3b1);
    const snap = screenWithPage(page, [[0, b]]).snapshot();
    const dl = drawList(snap, resolve(snap), noUniAtlas, SCHEMES.default!);
    expect(dl.cells[0]!.glyph).toBe(column(noUniAtlas, CG_BOXSOLID));
  });

  it('controls (below 0x40 and 0xFF) are unchanged on every page', () => {
    for (const page of [resolveCodePage('bracket'), cp037, resolveCodePage('greek')]) {
      const dl = listFor(screenWithPage(page, [[0, 0x01], [1, 0xff]]));
      expect(dl.cells[0]!.glyph).toBe(column(atlas, ebcdicToCg(0x01)));
      expect(dl.cells[1]!.glyph).toBe(column(atlas, ebcdicToCg(0xff)));
    }
  });

  /**
   * The `b < 0x40` boundary, EXACTLY: byte 0x40 is NOT a control for this purpose -- `b < 0x40`
   * is false for it, so it falls through to the page's Unicode mapping like any other
   * "ordinary" byte (0x41-0xFE). Every REGISTERED code page happens to decode 0x40 to space too
   * (measured, 2026-12-09), so no real page can distinguish `b < 0x40` from `b < 0x41` --
   * `drawList`'s own tests above cannot catch an off-by-one here, since the two branches agree
   * on every real page. `glyphFor` is called directly with a fabricated page whose table
   * (wrongly, on purpose) decodes 0x40 to 'A', to observe which branch actually runs.
   */
  it('glyphFor routes byte 0x40 through the page (b < 0x40 is false for it), not the control branch', () => {
    const table = Array.from({ length: 256 }, (_, b) => b);
    table[0x40] = 0x41; // a fabricated page claiming 0x40 decodes to 'A'
    const weirdPage = new CodePageClass('weird-0x40-test', table, 1);
    const glyph = glyphFor({ kind: 'char', ebcdic: 0x40 }, weirdPage, atlas);
    expect(glyph).toBe(column(atlas, unicodeToCg(0x41)!));
    expect(glyph).not.toBe(column(atlas, ebcdicToCg(0x40)));
  });
});
