import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseTrace, parseRecord, resolve, Session } from '@tn3270/core';
import { SCHEMES } from '@tn3270/frontend';
import { parseBdf } from '../src/bdf.js';
import { FONT_NAMES } from '../src/fonts.js';
import { readAtlas } from '../src/assets.js';
import { drawList } from '../src/drawlist.js';

/**
 * WHY THIS FIXTURE EXISTS, PINNED. GE cells draw from page 1 (plan Task 10b), so the per-font GUI
 * goldens (Task 12) draw APL from `synthetic-apl-glyphs.trace`. That only tests the bake-time APL
 * fill if its APL bytes are codes the six non-APL fonts LACK. A trace edited to "nicer" characters
 * that every font has would keep every golden green and test nothing. The box around them is the
 * opposite case: codes every font HAS, so one picture shows filled and native glyphs side by side.
 * The last test closes the loop: replayed through core and drawn by `drawList`, every GE cell of
 * this trace lands on its page-1 code in all seven baked atlases.
 *
 * The CG codes are hand-worked: `256 + ebc2cg0[e]`, which is how x3270 draws a GE byte
 * (x3270/screen.c:1442-1446, :2772-2777), with `ebc2cg0` read from cg.ts's table. Each code is
 * checked against the glyph NAME in `3270.bdf`, so a wrong number fails on the name. They are not
 * recomputed with `ebcdicToCg`.
 */
const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, '..', 'assets');
const dist = join(here, '..', 'dist');
const tracePath = join(here, '..', '..', 'fixtures', 'traces', 'synthetic-apl-glyphs.trace');

/** [GE byte, CG code, glyph name in 3270.bdf] -- APL, which only `3270` has. */
const APL: readonly (readonly [number, number, string])[] = [
  [0xb0, 314, 'apl_alpha'],
  [0xb3, 313, 'apl_rho'],
  [0xb2, 285, 'apl_iota'],
  [0xb4, 464, 'apl_omega'],
  [0xb1, 284, 'apl_epsilon'],
  [0x90, 312, 'apl_quad'],
];
/** The box: page-1 line drawing, which every font has. */
const BOX: readonly (readonly [number, number, string])[] = [
  [0xc5, 420, 'apl_upperleft'],
  [0xa2, 402, 'apl_midhbar'],
  [0xd5, 429, 'apl_upperright'],
  [0x85, 388, 'apl_midvbar'],
  [0xc4, 419, 'apl_lowerleft'],
  [0xd4, 428, 'apl_lowerright'],
];

const hex = (b: number) => b.toString(16).padStart(2, '0');
const bdfText = (name: string) => readFileSync(join(assets, `${name}.bdf`), 'utf8');

/** The trace's GE bytes in stream order, through core's own trace and record parsers. */
function geTokens(): string[] {
  const events = parseTrace(readFileSync(tracePath, 'utf8'));
  // The fixture is two negotiation lines (they start with IAC) and then ONE record over
  // several lines, so concatenating the rest reassembles it. Then drop its IAC EOR.
  const bytes = events
    .filter((e) => e.dir === 'recv' && e.bytes[0] !== 0xff)
    .flatMap((e) => Array.from(e.bytes));
  expect(bytes.slice(-2)).toEqual([0xff, 0xef]);
  const rec = parseRecord(Uint8Array.from(bytes.slice(0, -2)));
  return rec.tokens.flatMap((t) =>
    t.kind === 'ge' ? [`GE ${hex(t.ebcdic)}`] : t.kind === 'ra' && t.ge ? [`RA GE ${hex(t.fill)}`] : []);
}

describe('the synthetic APL fixture', () => {
  it('sends exactly these Graphic Escapes, in this order', () => {
    expect(geTokens()).toEqual([
      'GE c5', 'RA GE a2', 'GE d5',
      'GE 85', 'GE b0', 'GE b3', 'GE b2', 'GE b4', 'GE b1', 'GE 90', 'GE 85',
      'GE c4', 'RA GE a2', 'GE d4',
    ]);
  });

  it('names, for each GE byte, the 3270 glyph x3270 draws for it', () => {
    const text = bdfText('3270');
    for (const [e, cg, name] of [...APL, ...BOX]) {
      expect(new RegExp(`^STARTCHAR ${name}\\nENCODING ${cg}$`, 'm').test(text),
        `GE ${hex(e)} -> CG ${cg} should be ${name}`).toBe(true);
    }
  });

  it('uses APL codes that 3270 has and each other font lacks', () => {
    expect(FONT_NAMES.length).toBe(7);
    for (const font of FONT_NAMES) {
      const glyphs = parseBdf(bdfText(font)).glyphs;
      for (const [e, cg] of APL) {
        expect(glyphs.has(cg), `${font} CG ${cg} (GE ${hex(e)})`).toBe(font === '3270');
      }
    }
  });

  it('draws its box from codes every font has', () => {
    for (const font of FONT_NAMES) {
      const glyphs = parseBdf(bdfText(font)).glyphs;
      for (const [e, cg] of BOX) {
        expect(glyphs.has(cg), `${font} CG ${cg} (GE ${hex(e)})`).toBe(true);
      }
    }
  });

  it('draws every GE cell from page 1 in every baked font, and the plain spaces from page 0', () => {
    // Replayed exactly as make-golden.mjs does; replay must never open a socket.
    const session = new Session({ connect: () => { throw new Error('replay must not open a socket'); } });
    session.replay(readFileSync(tracePath, 'utf8'));
    const snap = session.screen.snapshot();
    const resolved = resolve(snap);
    const bars = (from: number): [number, number][] =>
      Array.from({ length: 8 }, (_, i): [number, number] => [from + i, 402]);
    /** [address, CG code] for each of the 28 GE cells, from the design table. */
    const GE_CELLS: readonly (readonly [number, number])[] = [
      [161, 420], ...bars(162), [170, 429],
      [241, 388], [243, 314], [244, 313], [245, 285], [246, 464], [247, 284], [248, 312], [250, 388],
      [321, 419], ...bars(322), [330, 428],
    ];
    expect(GE_CELLS).toHaveLength(28);
    for (const font of FONT_NAMES) {
      // The atlas is packed: compare through `index`, never with the CG code itself.
      const atlas = readAtlas(font, dist).geometry;
      const cells = drawList(snap, resolved, atlas, SCHEMES.default!).cells;
      for (const [a, cg] of GE_CELLS) {
        expect(atlas.index[cg], `${font} has CG ${cg}`).toBeDefined();
        expect(cells[a]!.glyph, `${font} cell ${a} draws CG ${cg}`).toBe(atlas.index[cg]);
      }
      for (const a of [242, 249]) {
        expect(cells[a]!.glyph, `${font} cell ${a} is a plain space, CG 16`).toBe(atlas.index[16]);
      }
    }
  });
});
