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
