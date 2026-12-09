import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate, readCp037, MissingPageError } from '../tools/gen-codepages.mjs';
import { CodePage } from '../src/codepage.js';
import { CP1158_TO_UNICODE } from '../src/codepages/cp1158.js';

const core = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string): string => readFileSync(join(core, p), 'utf8');

describe('the generated code pages', () => {
  const cp037 = readCp037(read('src/codepages/cp037.ts'));
  const { files } = generate(read('tools/x3270/unicode.c'), read('tools/x3270/fb-x3270'), cp037);

  it('are fresh: every committed file equals the generator\'s output (run tools/gen-codepages.mjs)', () => {
    for (const [name, text] of files) expect(read(`src/codepages/${name}`), name).toBe(text);
  });

  it('are all there is: no table file the generator does not write, besides cp037.ts', () => {
    const committed = readdirSync(join(core, 'src/codepages')).sort();
    expect(committed).toEqual([...files.keys(), 'cp037.ts'].sort());
  });

  it('write 31 tables (cp037.ts excepted) and the index', () => {
    expect([...files.keys()].filter((n) => n !== 'index.ts')).toHaveLength(31);
  });

  it('refuse a cp037.ts whose 0x41-0xFE rows disagree with x3270\'s', () => {
    const bad = cp037.slice();
    bad[0xc1] = 0x5a;
    expect(() => generate(read('tools/x3270/unicode.c'), read('tools/x3270/fb-x3270'), bad)).toThrow(/cp037/);
  });

  // Both reads use `.find`, so a missing page would otherwise surface as a TypeError from the
  // next line down (reading a property of undefined) -- true, but useless as a diagnosis.
  it('throws a named MissingPageError, not a TypeError, if unicode.c has no cp037', () => {
    const broken = read('tools/x3270/unicode.c').replace('"cp037", {', '"cp037x", {');
    let caught: unknown;
    try { generate(broken, read('tools/x3270/fb-x3270'), cp037); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(MissingPageError);
    expect(caught).not.toBeInstanceOf(TypeError);
    expect((caught as Error).message).toMatch(/cp037/);
  });

  it('throws a named MissingPageError, not a TypeError, if unicode.c has no bracket', () => {
    const broken = read('tools/x3270/unicode.c').replace('"bracket", {', '"bracketx", {');
    let caught: unknown;
    try { generate(broken, read('tools/x3270/fb-x3270'), cp037); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(MissingPageError);
    expect(caught).not.toBeInstanceOf(TypeError);
    expect((caught as Error).message).toMatch(/bracket/);
  });
});

/**
 * x3270's unicode.c maps cp1158 byte 0xE1 to U+0088, a C1 control -- the euro sign's byte in
 * Windows-1251, evidently a slip. IBM's real CCSID 1158 has the euro there:
 *   printf '\xe1' | iconv -f IBM1158 -t UTF-8 | od -An -tx1   ->  e2 82 ac  (U+20AC)
 *   printf '\xe1' | iconv -f IBM1123 -t UTF-8 | od -An -tx1   ->  c2 a7    (U+00A7, cp1123 is
 *     cp1158 without the euro, and this is the only byte where the two pages differ).
 * `CORRECTIONS` in gen-codepages.mjs fixes this after x3270's rows are read.
 */
describe('cp1158\'s euro byte, corrected (CORRECTIONS in gen-codepages.mjs)', () => {
  const core = join(dirname(fileURLToPath(import.meta.url)), '..');
  const read = (p: string): string => readFileSync(join(core, p), 'utf8');
  const cp037 = readCp037(read('src/codepages/cp037.ts'));
  const cp1158 = new CodePage('cp1158', CP1158_TO_UNICODE, 1158);

  it('decodes byte 0xE1 to the euro sign, not x3270\'s control', () => {
    expect(cp1158.toUnicode(0xe1)).toBe('€');
  });

  it('encodes the euro sign back to byte 0xE1', () => {
    expect(cp1158.fromUnicode('€')).toBe(0xe1);
  });

  it('throws if x3270\'s recorded value at that byte has changed upstream', () => {
    // cp1158's "...0x005c, 0x0088, 0x0053..." is the one and only place this substring appears;
    // changing it simulates x3270 fixing (or further breaking) the byte this correction targets.
    const changed = read('tools/x3270/unicode.c').replace('0x005c, 0x0088, 0x0053', '0x005c, 0x0089, 0x0053');
    expect(changed).not.toBe(read('tools/x3270/unicode.c'));
    expect(() => generate(changed, read('tools/x3270/fb-x3270'), cp037)).toThrow(/cp1158/);
  });
});
