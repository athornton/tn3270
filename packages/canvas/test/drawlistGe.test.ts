import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Screen, resolve, bracket, type ResolvedCell } from '@tn3270/core';
import { SCHEMES } from '@tn3270/frontend';
import { drawList } from '../src/drawlist.js';
import { readAtlas } from '../src/assets.js';
import { extractText } from '../src/selection.js';
import { CG_BOXSOLID, CG_DEFAULT_CHAR, CG_PAGE_1 } from '../src/cg.js';
import type { AtlasGeometry } from '../src/geometry.js';

/**
 * GE cells draw from page 1 (plan Task 10b). x3270 draws GE byte `e` at CG `0x100 | ebc2cg0[e]`
 * (x3270/screen.c:1442-1446, :2772-2777). The CG codes below are hand-worked from cg.ts's table
 * (which is x3270's `ebc2cg0`) and checked by glyph name in `assets/3270.bdf`:
 *   GE b0: ebc2cg0[b0] = 0x3a, so CG 0x13a = 314, `apl_alpha`; plain b0 is CG 0x3a = 58, `asciicircum`.
 *   GE ad: ebc2cg0[ad] = 0x48, so CG 0x148 = 328, `apl_bracketleft`. On the `bracket` page a PLAIN
 *     ad is `[`, cp037 ba, ebc2cg0[ba] = 0x0a = 10, `bracketleft`.
 *   null: CG 0, `null`. space: CG 16, `space`. 3270.bdf has NO glyph at 0x100 (256).
 *   GE 4a: ebc2cg0[4a] = 0x1b, and 3270.bdf has NO glyph at 0x11b (283), so x3270's X server draws
 *     the font's DEFAULT_CHAR, 514 (3270.bdf:60), a stipple. We draw 514 too.
 * A GE NULL is the one declared difference: x3270 draws CG 0x100, missing, so the stipple; we draw
 * a plain null (see drawlist.ts glyphFor).
 * Compared through `atlas.index`, because the atlas is packed: index[314] is not 314.
 */
const atlas: AtlasGeometry = readAtlas('3270',
  join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')).geometry;

const glyphs = (s: Screen, resolved?: readonly ResolvedCell[]) => {
  const snap = s.snapshot();
  return drawList(snap, resolved ?? resolve(snap), atlas, SCHEMES.default!).cells.map((c) => c.glyph);
};

describe('drawList: GE cells', () => {
  it('draws a GE cell from page 1 by its byte', () => {
    const s = new Screen();
    s.setChar(0, 0xb0, true);
    expect(CG_PAGE_1).toBe(0x100);
    expect(glyphs(s)[0]).toBe(atlas.index[314]);
  });

  it('leaves a plain cell with the same byte on page 0', () => {
    const s = new Screen();
    s.setChar(0, 0xb0, true);
    s.setChar(1, 0xb0);
    expect(glyphs(s)[1]).toBe(atlas.index[58]);
    expect(atlas.index[58]).not.toBe(atlas.index[314]);
  });

  it('does not translate a GE byte through the session code page', () => {
    const s = new Screen({ codePage: bracket });
    s.setChar(0, 0xad, true);
    s.setChar(1, 0xad);
    const g = glyphs(s);
    expect(g[0]).toBe(atlas.index[328]);
    expect(g[1]).toBe(atlas.index[10]);
  });

  it('draws a GE null as a plain null, not page 1 (a declared difference from x3270)', () => {
    const s = new Screen();
    s.setChar(0, 0x00, true);
    expect(atlas.index[0x100]).toBeUndefined();
    expect(glyphs(s)[0]).toBe(atlas.index[0]);
    expect(glyphs(s)[0]).not.toBe(atlas.index[CG_DEFAULT_CHAR]);
    expect(glyphs(s)[0]).not.toBe(atlas.index[CG_BOXSOLID]);
  });

  it("draws a GE byte the font lacks on page 1 as the font's default character, as x3270", () => {
    const s = new Screen();
    s.setChar(0, 0x4a, true);
    expect(CG_DEFAULT_CHAR).toBe(514);
    expect(atlas.index[0x11b]).toBeUndefined();
    expect(atlas.index[514]).toBeDefined();
    expect(glyphs(s)[0]).toBe(atlas.index[514]);
    expect(glyphs(s)[0]).not.toBe(atlas.index[CG_BOXSOLID]);
  });

  it('still blanks a hidden GE cell', () => {
    const s = new Screen();
    s.setChar(0, 0xb0, true);
    const snap = s.snapshot();
    const hidden = resolve(snap).map((c, i): ResolvedCell => (i === 0 ? { ...c, hidden: true } : c));
    expect(glyphs(s, hidden)[0]).toBe(atlas.index[16]);
  });
});

describe('copy: a GE cell copies as its APL character', () => {
  it('extractText over resolve() gives apl2uc text for GE cells and code-page text for the rest', () => {
    const s = new Screen();
    s.setChar(0, 0xb0, true);
    s.setChar(1, 0xb3, true);
    s.setChar(2, 0xb0);
    expect(extractText(resolve(s.snapshot()), 80, { top: 0, left: 0, bottom: 0, right: 2 })).toBe('⍺⍴^');
  });
});
