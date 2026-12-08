import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate, readCp037 } from '../tools/gen-codepages.mjs';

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
});
