import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import type { Session } from '../src/session.js';
// `replayFixture` used to live here. It moved to helpers/ so render.test.ts could
// share it rather than reimplement trace parsing; see that file's header.
import { replayFixture, tracesDir, screensDir } from './helpers/trace.js';
import { resolve } from '../src/render.js';

/** Render a screen the same way tools/make-golden.mjs does. */
function render(session: Session): string {
  const cols = session.screen.cols;
  const out: string[] = [];
  out.push('# Golden screen. Regenerate with tools/make-golden.mjs; review the diff.');
  out.push(`# cursor: ${session.screen.cursor}  oia: ${session.oia.toText()}`);
  out.push('+' + '-'.repeat(cols) + '+');
  for (const l of session.screen.toText().split('\n')) out.push('|' + l + '|');
  out.push('+' + '-'.repeat(cols) + '+');
  return out.join('\n') + '\n';
}

describe('golden screens', () => {
  const traces = existsSync(tracesDir)
    ? readdirSync(tracesDir).filter((f) => f.endsWith('.trace'))
    : [];

  it('has at least one fixture', () => {
    expect(traces.length).toBeGreaterThan(0);
  });

  it('every fixture actually renders something', () => {
    // A trace missing its negotiation replays as a blank screen rather than
    // failing, and a golden generated from it would enshrine the blankness.
    // This catches that class of fixture bug for every fixture, forever.
    for (const trace of traces) {
      const session = replayFixture(trace);
      expect(session.screen.toText().trim(), `${trace} rendered a blank screen`)
        .not.toBe('');
    }
  });

  for (const trace of traces) {
    it(`replays ${trace} to its golden screen`, () => {
      const golden = join(screensDir, basename(trace, '.trace') + '.txt');
      const actual = render(replayFixture(trace));
      if (!existsSync(golden)) {
        throw new Error(
          `missing golden file ${golden}\n` +
          `generate it with:\n  node tools/make-golden.mjs ${join(tracesDir, trace)} > ${golden}\n` +
          `then READ the output before committing it. Current rendering:\n${actual}`,
        );
      }
      expect(actual).toBe(readFileSync(golden, 'utf8'));
    });
  }
});

describe('synthetic panel specifics', () => {
  it('shows the intensified heading and the input prompt', () => {
    const s = replayFixture('synthetic-ispf-like.trace');
    expect(s.screen.rowText(1)).toContain('MENU');
    expect(s.screen.rowText(2)).toContain('OPTION ===>');
  });

  it('draws the rule with the RA fill character', () => {
    const s = replayFixture('synthetic-ispf-like.trace');
    const row3 = s.screen.rowText(3);
    expect(row3.startsWith('-')).toBe(true);
    expect(row3.trimEnd().length).toBeGreaterThan(50);
  });

  it('leaves the cursor in the unprotected input field', () => {
    const s = replayFixture('synthetic-ispf-like.trace');
    const f = s.screen.fieldAt(s.screen.cursor);
    expect(f).not.toBeNull();
    expect(f!.protected).toBe(false);
  });

  it('derives the expected field structure', () => {
    const s = replayFixture('synthetic-ispf-like.trace');
    const fields = s.screen.fields();
    expect(fields.length).toBeGreaterThanOrEqual(3);
    expect(fields.filter((f) => f.protected).length).toBeGreaterThanOrEqual(2);
    expect(fields.filter((f) => !f.protected).length).toBeGreaterThanOrEqual(1);
  });
});

/**
 * `synthetic-apl-glyphs.trace` is the ONLY fixture with Graphic Escape orders. These pin what it
 * puts in the buffer, by hand-worked address, independently of the golden. A golden is generated
 * from the code, so it alone would accept any rendering. These tests were written from the
 * fixture's design (Task 11's table) and fail if the trace or the RA-with-GE parse drifts.
 * `readBuffer` holds the raw EBCDIC byte; the GE MARK (Task 10b's `Cell.ge`) is pinned separately,
 * and so is the CP310 text a marked cell decodes to (x3270 `apl2uc`, Common/unicode.c:297-330).
 */
describe('synthetic APL panel specifics', () => {
  const hex = (b: number) => b.toString(16).padStart(2, '0');
  const bytesAt = (addrs: readonly number[]): string[] => {
    const buf = replayFixture('synthetic-apl-glyphs.trace').screen.readBuffer();
    return addrs.map((a) => hex(buf[a]!));
  };
  const span = (from: number, to: number): number[] =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);

  it('puts the box top on row 3: corner, eight RA-filled bars, corner', () => {
    expect(bytesAt(span(161, 170))).toEqual(['c5', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'd5']);
  });

  it('puts alpha rho iota omega epsilon quad between two bars on row 4', () => {
    expect(bytesAt(span(241, 250))).toEqual(['85', '40', 'b0', 'b3', 'b2', 'b4', 'b1', '90', '40', '85']);
  });

  it('puts the box bottom on row 5', () => {
    expect(bytesAt(span(321, 330))).toEqual(['c4', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'd4']);
  });

  it('leaves the cells beside the box empty', () => {
    // An RA that stored 0x08 as its fill would write the real fill at 170 or 330 as a data byte
    // and push the closing corner to 171 or 331.
    expect(bytesAt([160, 171, 240, 251, 320, 331])).toEqual(['00', '00', '00', '00', '00', '00']);
  });

  it('marks exactly the GE cells: the box and the APL row, not the spaces or the plain text', () => {
    const s = replayFixture('synthetic-apl-glyphs.trace').screen;
    const ge = (addrs: readonly number[]): boolean[] => addrs.map((a) => s.cellAt(a).ge === true);
    // Row 3: GE c5, RA-with-GE a2 at 162-169, GE d5. Every cell is marked, the RA fill included
    // (x3270 ctlr.c:1661-1662 marks each filled cell).
    expect(ge(span(161, 170))).toEqual([true, true, true, true, true, true, true, true, true, true]);
    // Row 4: GE 85, plain space, six GE APL bytes, plain space, GE 85.
    expect(ge(span(241, 250))).toEqual([true, false, true, true, true, true, true, true, false, true]);
    expect(ge(span(321, 330))).toEqual([true, true, true, true, true, true, true, true, true, true]);
    // The heading (1-10), the plain row (481-510) and the six empty cells beside the box: 46 cells.
    const plain = [...span(1, 10), ...span(481, 510), 160, 171, 240, 251, 320, 331];
    expect(ge(plain)).toEqual(plain.map(() => false));
  });

  it('decodes the box and the APL row through CP310, in rowText and in resolve()', () => {
    const session = replayFixture('synthetic-apl-glyphs.trace');
    const s = session.screen;
    // apl2uc: c5 U+250C, a2 U+2500, d5 U+2510, 85 U+2502, b0 U+237A, b3 U+2374, b2 U+2373,
    // b4 U+2375, b1 U+220A, 90 U+2395, c4 U+2514, d4 U+2518. Written as escapes so a look-alike
    // character typed into this file cannot pass.
    const top = ' \u250c' + '\u2500'.repeat(8) + '\u2510';
    const apl = ' \u2502 \u237a\u2374\u2373\u2375\u220a\u2395 \u2502';
    const bottom = ' \u2514' + '\u2500'.repeat(8) + '\u2518';
    expect(s.rowText(3)).toBe(top.padEnd(80));
    expect(s.rowText(4)).toBe(apl.padEnd(80));
    expect(s.rowText(5)).toBe(bottom.padEnd(80));
    // resolve() is the TUI's and copy's text (Task 10b); it must agree with rowText on the APL row.
    const text = resolve(s.snapshot()).slice(240, 251).map((c) => c.text).join('');
    expect(text).toBe(apl);
  });

  it('has an intensified heading field and a normal panel field', () => {
    const fields = replayFixture('synthetic-apl-glyphs.trace').screen.fields();
    expect(fields.map((f) => [f.attrAddr, f.protected, f.intensified])).toEqual([
      [0, true, true],
      [80, true, false],
    ]);
  });

  it('draws the heading and the ordinary text unchanged', () => {
    const s = replayFixture('synthetic-apl-glyphs.trace').screen;
    expect(s.rowText(1)).toBe(' APL GLYPHS'.padEnd(80));
    expect(s.rowText(7)).toBe(' PLAIN ABCXYZ abcxyz 0123456789'.padEnd(80));
  });
});

/**
 * `synthetic-code-page-bytes.trace` (Task 7) is the screen Task 8's GUI replay paints every byte
 * 0x41-0xFE from, under every `-codepage` and `-efont`. Unlike the other synthetic fixtures, the
 * grid's DATA bytes are never passed through a code page's encoder -- they are the literal byte
 * values under test -- so this only has to pin a few of them landing at the addresses
 * tools/make-codepage-fixture.mjs's header says they do, by high nibble: a full row (0x8_), and
 * the two short rows that skip 0x40 and 0xff.
 */
describe('synthetic code page bytes panel specifics', () => {
  const hex = (b: number) => b.toString(16).padStart(2, '0');
  const bytesAt = (addrs: readonly number[]): string[] => {
    const buf = replayFixture('synthetic-code-page-bytes.trace').screen.readBuffer();
    return addrs.map((a) => hex(buf[a]!));
  };

  it('labels row 0x4_ "4X" and starts its data at 0x41, skipping the 0x40 slot', () => {
    // address 160: row 2's SF-adjacent label 'F4'/'E7' = cp037 '4'/'X'; 162-164 blank (the label's
    // third column, then the skipped 0x40 slot); 165 the first real byte, 0x41.
    expect(bytesAt([160, 161, 162, 163, 164, 165, 166])).toEqual(['f4', 'e7', '00', '00', '00', '41', '42']);
  });

  it('fills a full row (0x8_) with all sixteen bytes, back to back', () => {
    const row = 2 + (0x80 - 0x40) / 0x10; // row index for high nibble 8
    const base = row * 80 + 4;
    expect(bytesAt(Array.from({ length: 16 }, (_, i) => base + i)))
      .toEqual(Array.from({ length: 16 }, (_, i) => hex(0x80 + i)));
  });

  it('labels row 0xf_ "FX" and stops its data at 0xfe, skipping the 0xff slot', () => {
    // address 1040: row 13's label 'C6'/'E7' = cp037 'F'/'X'; data starts right at column 4 (no
    // skip at the start of this row); the last byte is 0xfe at column 18, and column 19 is blank.
    expect(bytesAt([1040, 1041, 1042, 1043, 1044, 1057, 1058, 1059]))
      .toEqual(['c6', 'e7', '00', '00', 'f0', 'fd', 'fe', '00']);
  });

  it('has an intensified title field and a normal field for the rest of the screen', () => {
    const fields = replayFixture('synthetic-code-page-bytes.trace').screen.fields();
    expect(fields.map((f) => [f.attrAddr, f.protected, f.intensified])).toEqual([
      [0, true, true],
      [80, true, false],
    ]);
  });

  it('draws the title and the first and last row labels in cp037, readably', () => {
    const s = replayFixture('synthetic-code-page-bytes.trace').screen;
    expect(s.rowText(1)).toBe(' CODE PAGE BYTES 41-FE'.padEnd(80));
    expect(s.rowText(3).startsWith('4X')).toBe(true);
    expect(s.rowText(14).startsWith('FX')).toBe(true);
  });
});
