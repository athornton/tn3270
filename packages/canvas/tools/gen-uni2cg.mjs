/**
 * Regenerates src/uni2cg.ts from the vendored display8.c's "3270cg-1a" table: x3270's map from a
 * CG position to the Unicode character the 3270 font draws there (display8.c:49-113). The
 * generated module inverts it: Unicode -> CG, the lowest CG winning, as display8_lookup's upward
 * search does (display8.c:1148-1152). Empty slots (0) are never keys.
 * Run from the repo root: node packages/canvas/tools/gen-uni2cg.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The 256 code points of `3270cg-1a`, by CG position. Throws if the block isn't exactly 256.
 *
 * THE CLOSING BRACE IS FOUND BY BRACE-BALANCE, NOT BY THE FIRST `}` AFTER THE OPEN ONE (hardening,
 * 2026-12-09, review). The original version took `text.indexOf('}', open + 1)`: correct against
 * the vendored `display8.c`, where nothing between the braces contains one, but silently wrong
 * the day a re-vendored file adds a comment with a stray `}` before the table's real end -- that
 * would truncate `body` early, and the 256-entry check below would catch SOME such truncations by
 * accident (a wrong count) but not one that happens to also remove exactly 256 entries' worth of
 * trailing commentary, or less obviously, not a `}` inside a comment positioned so the slice still
 * contains 256 commas. Comments are stripped FIRST, from the whole remainder of the file, so a
 * `}` inside one never reaches the balance count; then the matching close is the point where the
 * depth (starting at 1, for the open brace already consumed) returns to 0.
 */
export function parseDisplay8(text) {
  const start = text.indexOf('{ "3270cg-1a", {');
  if (start < 0) throw new Error('display8.c: no 3270cg-1a table');
  const open = text.indexOf('{', start + 2);
  const rest = text.slice(open + 1).replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 1;
  let i = 0;
  for (; i < rest.length; i++) {
    if (rest[i] === '{') depth++;
    else if (rest[i] === '}') { depth--; if (depth === 0) break; }
  }
  if (depth !== 0) throw new Error('display8.c: 3270cg-1a: unterminated table (unbalanced braces)');
  const body = rest.slice(0, i);
  const vals = body.split(',').map((t) => t.trim()).filter((t) => t !== '').map((t) => {
    if (!/^0x[0-9a-fA-F]+$/.test(t)) throw new Error(`display8.c: 3270cg-1a: bad value '${t}'`);
    return parseInt(t, 16);
  });
  if (vals.length !== 256) throw new Error(`display8.c: 3270cg-1a has ${vals.length} entries, expected 256`);
  return vals;
}

export function renderUni2cg(table) {
  const pairs = new Map();
  table.forEach((u, cg) => { if (u !== 0 && !pairs.has(u)) pairs.set(u, cg); });
  const sorted = [...pairs].sort((a, b) => a[0] - b[0]);
  const hex = (n, w) => `0x${n.toString(16).padStart(w, '0')}`;
  return [
    '/**',
    ' * Unicode -> 3270 Character Generator code, for the 3270 font: x3270\'s "3270cg-1a" display',
    ' * charset (tools/x3270/display8.c:49-113), inverted, the lowest CG winning (display8.c:1148-1152).',
    ' *',
    ' * GENERATED FILE - do not edit by hand. Regenerate with: node packages/canvas/tools/gen-uni2cg.mjs',
    ' *',
    ' * IMPORTS NOTHING, like cg.ts, so any module (the renderer\'s graph included) may import it.',
    ' */',
    '',
    'const UNI2CG: ReadonlyMap<number, number> = new Map([',
    ...sorted.map(([u, cg]) => `  [${hex(u, 4)}, ${hex(cg, 2)}],`),
    ']);',
    '',
    '/** The CG code the 3270 font draws `codePoint` at, or undefined if 3270cg-1a lacks it. */',
    'export function unicodeToCg(codePoint: number): number | undefined {',
    '  return UNI2CG.get(codePoint);',
    '}',
    '',
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const canvas = join(dirname(fileURLToPath(import.meta.url)), '..');
  const text = readFileSync(join(canvas, 'tools/x3270/display8.c'), 'utf8');
  writeFileSync(join(canvas, 'src/uni2cg.ts'), renderUni2cg(parseDisplay8(text)));
  console.log('gen-uni2cg: wrote packages/canvas/src/uni2cg.ts');
}
