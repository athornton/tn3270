import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FONT_NAMES } from '../src/fonts.js';

/**
 * The seven vendored fonts and the notices they came with.
 *
 * The atlas bake drops every BDF comment, and the comments are where each font's copyright and
 * permission notice live, so `assets/LICENSE-3270-font.txt` is the only place a baked atlas's
 * notice survives. These tests read every BDF's own header and demand that its notice is in that
 * file VERBATIM, under a heading that names the BDF: a font added without its notice, a notice
 * paraphrased or re-wrapped, or a deduplicated notice whose heading forgot one of its files, each
 * fails here. That the file SHIPS (canvas dist/, the GUI bundle app/, npm pack) is checked by the
 * bake, bundleVerify and pack checks, not here.
 */

const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const LICENCE = 'LICENSE-3270-font.txt';

/** Read on 2026-12-01 from suite3270-4.5 x3270/ with `wc -c` and `sha256sum`, not computed here. */
const VENDORED: readonly { file: string; bytes: number; sha256: string }[] = [
  { file: '3270.bdf', bytes: 69094, sha256: '3d71ea77ade51a7d2d6de326bd98fd14724b0e0086ecc0bd2d5083483d34838b' },
  { file: '3270gt8.bdf', bytes: 35833, sha256: '14f3d21afdeca1a48e047060a38d8e1ee16098ecbe5820aa25e4db03c10925ac' },
  { file: '3270-12.bdf', bytes: 38186, sha256: 'd92cef9400da036d016891427cd3c5ed597e2932c01d0cd08a20f69e0baf2a8e' },
  { file: '3270gt16.bdf', bytes: 53624, sha256: '1056c03071264d6227ae2c1d3d2df6fb8ff1b60e74d76eefb2fb239a22ea1097' },
  { file: '3270-20.bdf', bytes: 61495, sha256: '758dabfccbc2160d2a5c7d2919464c438a775c4f485c8d2d5e9997122824c756' },
  { file: '3270gt24.bdf', bytes: 66738, sha256: '230bdb708ea42787e7d5366865bddfe0d2e998323e63e0d6be03730dc122b14f' },
  { file: '3270gt32.bdf', bytes: 99186, sha256: '36838996de795833a1e9f0ab3bdb75c241841db8c59e2a1c5c06f3300e7fd237' },
];

/**
 * How many lines each font's notice runs to, counted by hand in the BDFs: from the first
 * `COMMENT "Copyright` line to the last COMMENT before `FONT`. 3270.bdf lines 9-41; 3270gt8,
 * 3270gt16, 3270gt24 and 3270gt32 lines 9-40; 3270-12 lines 9-19; 3270-20 lines 9-62 (its own
 * Paul Mattes notice, then NCD's 10x20 notice). A parser that found less would pass a
 * truncated licence, so the count is pinned as well as the text.
 */
const NOTICE_LINES: Readonly<Record<string, number>> = {
  '3270.bdf': 33, '3270gt8.bdf': 32, '3270-12.bdf': 11, '3270gt16.bdf': 32,
  '3270-20.bdf': 54, '3270gt24.bdf': 32, '3270gt32.bdf': 32,
};

function lines(file: string): string[] {
  return readFileSync(join(assets, file), 'latin1').split('\n');
}

/** A COMMENT line's text: the quoted string, or the raw rest (3270-20's `$XConsortium` line has no quotes). */
function commentText(line: string): string {
  const quoted = /^COMMENT "(.*)"$/.exec(line);
  if (quoted) return quoted[1]!;
  return line.replace(/^COMMENT ?/, '');
}

/** The header COMMENTs, which in every one of these fonts come before the FONT line. */
function headerComments(file: string): string[] {
  const all = lines(file);
  const end = all.findIndex((l) => l.startsWith('FONT '));
  expect(end, `${file} has no FONT line`).toBeGreaterThan(0);
  return all.slice(0, end).filter((l) => l.startsWith('COMMENT')).map(commentText);
}

/** The notice: from the first line beginning `Copyright` to the end of the header comments. */
function notice(file: string): string[] {
  const text = headerComments(file);
  const first = text.findIndex((t) => t.startsWith('Copyright'));
  expect(first, `${file} has no Copyright comment`).toBeGreaterThanOrEqual(0);
  const block = text.slice(first);
  while (block.length > 0 && block[block.length - 1] === '') block.pop();
  return block;
}

/** Every `COPYRIGHT "..."` property value in the file. */
function copyrightProperties(file: string): string[] {
  return lines(file).flatMap((l) => {
    const m = /^COPYRIGHT "(.*)"$/.exec(l);
    return m ? [m[1]!] : [];
  });
}

/** Index of the first line of `run` inside `hay` as consecutive whole lines, or -1. */
function findRun(hay: readonly string[], run: readonly string[]): number {
  outer: for (let i = 0; i + run.length <= hay.length; i++) {
    for (let j = 0; j < run.length; j++) if (hay[i + j] !== run[j]) continue outer;
    return i;
  }
  return -1;
}

/** `==== a.bdf, b.bdf ====` -> ['a.bdf', 'b.bdf']; anything else -> undefined. */
function headingFiles(line: string): string[] | undefined {
  const m = /^==== (.+) ====$/.exec(line);
  return m ? m[1]!.split(', ') : undefined;
}

const licence = (): string[] => lines(LICENCE);

describe('the vendored fonts', () => {
  it('are exactly the seven FONT_NAMES, one BDF each', () => {
    expect(VENDORED.map((v) => v.file)).toEqual(FONT_NAMES.map((n) => `${n}.bdf`));
  });

  it.each(VENDORED)('$file is the suite3270-4.5 file, byte for byte (size and sha256)', ({ file, bytes, sha256 }) => {
    const data = readFileSync(join(assets, file));
    expect(data.length).toBe(bytes);
    expect(createHash('sha256').update(data).digest('hex')).toBe(sha256);
  });
});

/**
 * Against a live suite3270 checkout, when there is one. CI has none, so this block SKIPS there;
 * the pinned sizes and hashes above are what CI checks. Point SUITE3270_X3270 at another
 * checkout's `x3270/` directory to use it instead of the default.
 */
const x3270 = process.env['SUITE3270_X3270'] ?? join(homedir(), 'src', 'suite3270-4.5', 'x3270');
describe.skipIf(!existsSync(x3270))(`the vendored fonts against ${x3270}`, () => {
  it.each(VENDORED)('$file is byte-identical to its x3270 copy', ({ file }) => {
    expect(readFileSync(join(assets, file)).equals(readFileSync(join(x3270, file)))).toBe(true);
  });
});

describe(LICENCE, () => {
  it.each(VENDORED)('carries every COPYRIGHT property of $file as a whole line', ({ file }) => {
    const text = licence();
    for (const value of copyrightProperties(file)) expect(text, `${file}: ${value}`).toContain(value);
  });

  it('finds the one COPYRIGHT property there is (3270-20, NCD)', () => {
    // Without this, a parser that matched no property would make the test above vacuous.
    expect(VENDORED.flatMap((v) => copyrightProperties(v.file)))
      .toEqual(['Copyright 1989-1991 Network Computing Devices, Inc.']);
  });

  it.each(VENDORED)('carries every Copyright COMMENT line of $file as a whole line', ({ file }) => {
    const text = licence();
    const copyrights = headerComments(file).filter((t) => t.startsWith('Copyright'));
    expect(copyrights.length, file).toBeGreaterThan(0);
    for (const line of copyrights) expect(text, `${file}: ${line}`).toContain(line);
  });

  it.each(VENDORED)('carries the whole notice of $file verbatim, under a heading naming it', ({ file }) => {
    const block = notice(file);
    expect(block.length, `${file}'s notice length`).toBe(NOTICE_LINES[file]);
    const text = licence();
    const at = findRun(text, block);
    expect(at, `${file}'s notice is not in ${LICENCE} line for line`).toBeGreaterThanOrEqual(0);
    let h = at - 1;
    while (h >= 0 && text[h] === '') h--;
    expect(headingFiles(text[h] ?? '') ?? [], `the line above ${file}'s notice`).toContain(file);
  });

  it('names every vendored BDF in exactly one heading, and nothing else', () => {
    const named = licence().flatMap((l) => headingFiles(l) ?? []);
    expect([...named].sort()).toEqual(VENDORED.map((v) => v.file).sort());
  });
});

/**
 * `src/uni2cg.ts` (generated) and its compiled form ship the same way the atlases do -- npm's
 * `files` field ships only `dist/`, and this file is copied into `dist/` at bake time -- but they
 * are derived from a different vendored x3270 source, `tools/x3270/display8.c`, not any BDF font.
 * Its own BSD-3 notice (a different copyright year and line wrap from every font notice above) is
 * demanded here verbatim, under its own heading, the way codepagesLicence.test.ts does for core's
 * `packages/core/LICENSE` -- except here the notice lives in this asset file, not in
 * `packages/canvas/LICENSE`, since manifests.test.ts requires every published package's LICENSE
 * besides core's to equal the root LICENSE byte for byte.
 */
describe(`${LICENCE}: display8.c`, () => {
  const display8 = readFileSync(join(dirname(dirname(fileURLToPath(import.meta.url))), 'tools', 'x3270', 'display8.c'), 'utf8');

  /** The first `/* ... *\/` block comment in a C file, its ` * ` / `/*` / ` *\/` markers stripped. */
  function cHeaderComment(text: string): string[] {
    const m = /^\/\*([\s\S]*?)\*\//.exec(text);
    expect(m, 'display8.c: no header comment').not.toBeNull();
    const lines = m![1]!.split('\n').map((l) => l.replace(/^ \*\s?/, ''));
    while (lines.length > 0 && lines[0]!.trim() === '') lines.shift();
    while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop();
    return lines;
  }

  /** From the first `Copyright` line to the end of the block: the BSD-3 notice, nothing before it. */
  function notice(lines: string[]): string[] {
    const first = lines.findIndex((l) => l.startsWith('Copyright'));
    expect(first, 'display8.c: no Copyright line').toBeGreaterThanOrEqual(0);
    return lines.slice(first);
  }

  it("carries display8.c's BSD-3 notice verbatim, under a heading naming it", () => {
    const block = notice(cHeaderComment(display8));
    expect(block.length).toBeGreaterThan(10); // a parser that matched nothing would pass vacuously
    const text = licence();
    const at = findRun(text, block);
    expect(at, "display8.c's notice is not in LICENSE-3270-font.txt line for line").toBeGreaterThanOrEqual(0);
    let h = at - 1;
    while (h >= 0 && text[h] === '') h--;
    expect(text[h] ?? '', 'the line above display8.c\'s notice').toContain('display8.c');
  });

  it('says what the notice covers', () => {
    expect(licence()).toContain('This file also carries the notice for packages/canvas/src/uni2cg.ts (generated) and its compiled');
  });
});

/**
 * The donor fonts (spec section 2, "Donor glyphs"; plan Task 3): Terminus 4.49.1's six BDFs and a
 * generated Thai-block subset of GNU Unifont 18.0.02. Both are under the SIL Open Font License,
 * Version 1.1 -- a different licence from every notice above, including display8.c's BSD-3 -- so
 * this uses its own heading marker (`---- ... ----`, like display8.c's) rather than the `====`
 * marker the generic VENDORED tests above check is used for exactly the seven x3270 BDFs and
 * nothing else.
 */
describe(`${LICENCE}: donor fonts`, () => {
  const TERMINUS_FILES = [
    'ter-u12n.bdf', 'ter-u14n.bdf', 'ter-u16n.bdf', 'ter-u20b.bdf', 'ter-u24b.bdf', 'ter-u32n.bdf',
  ] as const;

  it('names every Terminus BDF in one heading', () => {
    const text = licence();
    const at = text.findIndex((l) => l.startsWith('---- Terminus Font 4.49.1'));
    expect(at, "Terminus's heading").toBeGreaterThanOrEqual(0);
    for (const file of TERMINUS_FILES) expect(text[at], file).toContain(file);
  });

  it.each(TERMINUS_FILES)("carries %s's COPYRIGHT property as a whole line", (file) => {
    const text = licence();
    const copyrights = copyrightProperties(file);
    expect(copyrights.length, file).toBeGreaterThan(0);
    for (const value of copyrights) expect(text, `${file}: ${value}`).toContain(value);
  });

  it('declares the Terminus Font Reserved Font Name, and that the atlases do not use it', () => {
    const text = licence().join('\n');
    expect(text).toContain('Reserved Font Name "Terminus Font"');
    expect(text).toContain('is named Terminus or uses that Reserved Font Name');
  });

  it('names unifont-thai.bdf in its own heading', () => {
    const text = licence();
    const at = text.findIndex((l) => l.startsWith('---- GNU Unifont 18.0.02'));
    expect(at, "Unifont's heading").toBeGreaterThanOrEqual(0);
    expect(text[at]).toContain('unifont-thai.bdf');
  });

  it("carries unifont-thai.bdf's COPYRIGHT property verbatim", () => {
    const value = copyrightProperties('unifont-thai.bdf');
    expect(value.length, 'unifont-thai.bdf has no COPYRIGHT property').toBeGreaterThan(0);
    const text = licence();
    for (const v of value) expect(text, v).toContain(v);
  });

  it('says Unifont declares no Reserved Font Name, and that the subset is made by subset-unifont.mjs', () => {
    const text = licence().join('\n');
    expect(text).toContain('declares no Reserved Font Name');
    expect(text).toContain('tools/subset-unifont.mjs');
  });

  it('includes the OFL 1.1 licence text exactly once, long enough to be the real thing', () => {
    const text = licence();
    expect(text.filter((l) => l === 'SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007')).toHaveLength(1);
    const preamble = text.findIndex((l) => l === 'PREAMBLE');
    const disclaimer = text.findIndex((l) => l === 'DISCLAIMER');
    const end = text.findIndex((l) => l === 'OTHER DEALINGS IN THE FONT SOFTWARE.');
    const unifont = text.findIndex((l) => l.startsWith('---- GNU Unifont 18.0.02'));
    expect(preamble, 'PREAMBLE').toBeGreaterThan(0);
    expect(disclaimer, 'DISCLAIMER').toBeGreaterThan(preamble);
    expect(end, "the OFL text's last line").toBeGreaterThan(disclaimer);
    expect(text.filter((l) => l === 'OTHER DEALINGS IN THE FONT SOFTWARE.'), 'not repeated').toHaveLength(1);
    expect(unifont, "Unifont's heading, after the OFL text").toBeGreaterThan(end);
  });
});
