import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * `src/codepages/*.ts` (other than `cp037.ts`, which is Python-generated) and their compiled
 * forms ship in the published tarball (packageChecks.test.ts, manifests.test.ts), and they are
 * derived from x3270's BSD-3 `unicode.c` and `fb-x3270` (tools/x3270/README.md). npm always packs
 * a package's own LICENSE regardless of its `files` field, so that -- not a separate asset, as
 * canvas uses for its font notice (assets/LICENSE-3270-font.txt, fontLicence.test.ts) -- is where
 * this notice has to live to actually ship with core.
 *
 * These tests read the notices from the vendored sources themselves and demand they appear in
 * packages/core/LICENSE verbatim, the way fontLicence.test.ts does for the font notices: a notice
 * that drifts from its source, or one dropped entirely, fails here.
 */

const core = join(dirname(fileURLToPath(import.meta.url)), '..');
const licence = readFileSync(join(core, 'LICENSE'), 'utf8');
const unicodeC = readFileSync(join(core, 'tools/x3270/unicode.c'), 'utf8');
const fbX3270 = readFileSync(join(core, 'tools/x3270/fb-x3270'), 'utf8');

/** The first `/* ... *\/` block comment in a C file, its ` * ` / `/*` / ` *\/` markers stripped. */
function cHeaderComment(text: string): string[] {
  const m = /^\/\*([\s\S]*?)\*\//.exec(text);
  if (!m) throw new Error('no header comment');
  const lines = m[1]!.split('\n').map((l) => l.replace(/^ \*\s?/, ''));
  while (lines.length > 0 && lines[0]!.trim() === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop();
  return lines;
}

/** From the first `Copyright` line to the end of the block: the BSD-3 notice, nothing before it. */
function notice(lines: string[]): string[] {
  const first = lines.findIndex((l) => l.startsWith('Copyright'));
  if (first < 0) throw new Error('no Copyright line');
  return lines.slice(first);
}

/** fb-x3270's own `Copyright (c) ... Paul Mattes.` line, from its leading `!`-commented header. */
function fbX3270CopyrightLine(text: string): string {
  for (const raw of text.split('\n')) {
    if (!raw.startsWith('!')) break;
    const stripped = raw.replace(/^!\s?/, '');
    if (stripped.startsWith('Copyright (c)')) return stripped;
  }
  throw new Error('fb-x3270: no Copyright line in its header');
}

describe('packages/core/LICENSE', () => {
  it("carries unicode.c's BSD-3 notice verbatim", () => {
    const block = notice(cHeaderComment(unicodeC));
    expect(block.length).toBeGreaterThan(10); // a parser that matched nothing would pass vacuously
    expect(licence).toContain(block.join('\n'));
  });

  it("carries fb-x3270's own copyright line", () => {
    const line = fbX3270CopyrightLine(fbX3270);
    expect(line).toMatch(/^Copyright \(c\) \d{4}-\d{4} Paul Mattes\.$/);
    expect(licence).toContain(line);
  });

  it('says what the notice covers', () => {
    expect(licence).toContain('src/codepages');
    expect(licence).toContain('cp037.ts');
  });
});
