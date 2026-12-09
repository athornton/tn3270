import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cp037 } from '@tn3270/core';
import { parseDisplay8, renderUni2cg } from '../tools/gen-uni2cg.mjs';
import { unicodeToCg } from '../src/uni2cg.js';
import { ebcdicToCg } from '../src/cg.js';

const canvas = join(dirname(fileURLToPath(import.meta.url)), '..');
const display8 = readFileSync(join(canvas, 'tools/x3270/display8.c'), 'utf8');

describe('uni2cg (display8.c 3270cg-1a, display8.c:49-113)', () => {
  it('is fresh: src/uni2cg.ts equals the generator\'s output (run tools/gen-uni2cg.mjs)', () => {
    expect(readFileSync(join(canvas, 'src/uni2cg.ts'), 'utf8')).toBe(renderUni2cg(parseDisplay8(display8)));
  });

  it('reads 256 CG positions', () => {
    expect(parseDisplay8(display8)).toHaveLength(256);
  });

  /**
   * `parseDisplay8` must read the "3270cg-1a" table, not "3270cg-1": the vendored display8.c
   * happens to give both the SAME 256 entries (measured, 2026-12-09), so neither the test above
   * nor "is fresh" distinguishes which one was actually read. Mutation testing (Task 9, mutation
   * 2: read "3270cg-1" instead) found this gap. A fabricated file with two DIFFERENT tables
   * exercises the choice directly.
   */
  it('reads "3270cg-1a", not the differently-valued "3270cg-1"', () => {
    const a = Array.from({ length: 256 }, (_, i) => `0x${i.toString(16).padStart(8, '0')}`);
    const b = Array.from({ length: 256 }, (_, i) => `0x${(0xf000 + i).toString(16).padStart(8, '0')}`);
    const fabricated = `static d8_t d8[] = {\n`
      + `    { "3270cg-1a", { ${a.join(', ')} } },\n`
      + `    { "3270cg-1", { ${b.join(', ')} } },\n`
      + `};\n`;
    expect(parseDisplay8(fabricated)).toEqual(a.map((v) => parseInt(v, 16)));
  });

  /**
   * Hardening, 2026-12-09 (review): a comment containing a stray `}` between the table's open
   * and close brace must not truncate it early. The old implementation took the first `}` after
   * the open one, which this fabricated table (otherwise a valid 256-entry `3270cg-1a`) would
   * have broken; the fix strips comments first and then finds the matching close by brace depth.
   */
  it("is not fooled by a '}' inside a comment before the table's real end", () => {
    const values = Array.from({ length: 256 }, (_, i) => `0x${i.toString(16).padStart(8, '0')}`);
    const fabricated = `static d8_t d8[] = {\n`
      + `    { "3270cg-1a", {\n`
      + `\t/* a stray } inside a comment, which must not end the table early */\n`
      + `\t ${values.join(', ')} } },\n`
      + `    { "3270cg-1", { ${values.join(', ')} } },\n`
      + `};\n`;
    const parsed = parseDisplay8(fabricated);
    expect(parsed).toHaveLength(256);
    expect(parsed).toEqual(values.map((v) => parseInt(v, 16)));
  });

  it('maps the CG order x3270 and the font agree on: space 0x10, A 0xA0, a 0x80, 0 0x20', () => {
    expect(unicodeToCg(0x20)).toBe(0x10);
    expect(unicodeToCg(0x41)).toBe(0xa0);
    expect(unicodeToCg(0x61)).toBe(0x80);
    expect(unicodeToCg(0x30)).toBe(0x20);
  });

  it('has the euro (CG 0x02) and NBSP (CG 0x01), which cp1140-1149 and every page need', () => {
    expect(unicodeToCg(0x20ac)).toBe(0x02);
    expect(unicodeToCg(0xa0)).toBe(0x01);
  });

  it('misses what 3270cg-1a lacks (Greek alpha, Cyrillic a, Thai ko kai)', () => {
    expect(unicodeToCg(0x3b1)).toBeUndefined();
    expect(unicodeToCg(0x430)).toBeUndefined();
    expect(unicodeToCg(0xe01)).toBeUndefined();
  });

  it('gives the lowest CG for a code point listed twice, as display8_lookup searches upward (display8.c:1148-1152)', () => {
    const table = parseDisplay8(display8);
    const seen = new Map<number, number>();
    table.forEach((u, cg) => { if (u !== 0 && !seen.has(u)) seen.set(u, cg); });
    for (const [u, cg] of seen) expect(unicodeToCg(u)).toBe(cg);
  });

  it('maps no code point to CG 0 by way of an empty slot: U+0000 is not looked up', () => {
    expect(unicodeToCg(0)).toBeUndefined();
  });

  /**
   * `renderUni2cg` directly, with a FABRICATED table: the real `3270cg-1a` has no duplicate code
   * point (measured, 2026-12-09), so neither the "is fresh" test above nor "gives the lowest CG
   * for a code point listed twice" (which checks the ALREADY-GENERATED `unicodeToCg`, not
   * `renderUni2cg` itself) exercises the tie-break at all against the vendored file. Mutation
   * testing (Task 9, mutation 1: last CG wins, not first) found this gap.
   */
  it('renderUni2cg keeps the LOWEST cg for a code point duplicated in its input table', () => {
    const table = new Array(256).fill(0);
    table[5] = 0x41;
    table[10] = 0x41; // U+0041 at both CG 5 and CG 10: the lower, 5, must win.
    const rendered = renderUni2cg(table);
    expect(rendered).toContain('[0x0041, 0x05],');
    expect(rendered).not.toContain('[0x0041, 0x0a],');
  });

  /**
   * Measured by the controller on 2026-12-09: inverting display8.c's 3270cg-1a (lowest CG first)
   * gives exactly the same CG as today's ebc2cg0 path (cg.ts), for every cp037 byte 0x40-0xFE --
   * the two tables were generated from unrelated x3270 sources (display8.c vs xtables.c) and agree
   * byte for byte once routed through cp037's own Unicode mapping. A mismatch here would mean the
   * new Unicode-keyed draw path (Task 6) disagrees with the existing EBCDIC-keyed one for a
   * character every cp037 screen already draws correctly.
   */
  it('agrees with ebcdicToCg (cg.ts) for every cp037 byte 0x40-0xFE, routed through Unicode', () => {
    for (let b = 0x40; b <= 0xfe; b++) {
      const codePoint = cp037.toUnicode(b).codePointAt(0)!;
      expect(unicodeToCg(codePoint), `byte 0x${b.toString(16)}`).toBe(ebcdicToCg(b));
    }
  });
});
