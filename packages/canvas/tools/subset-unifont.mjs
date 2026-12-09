/**
 * Makes `assets/unifont-thai.bdf`: GNU Unifont 18.0.02's Thai block (U+0E00-U+0E7F), the one donor
 * script Terminus doesn't cover (spec section 2, "Donor glyphs"). The full release BDF is ~9 MB and
 * draws every script Unicode defines, so it is never vendored -- only this subset is.
 *
 * REFUSES A FILE THAT ISN'T THE RECORDED RELEASE, by SHA-256. The point of checking is to vendor a
 * verified upstream build, not whatever a path happens to point at (downloads are untrusted data).
 *
 * Run from the repo root: node packages/canvas/tools/subset-unifont.mjs <release.bdf>
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** GNU Unifont 18.0.02's released `unifont-18.0.02.bdf`, checked 2026-12-09. */
export const UNIFONT_SHA256 = '3a57d60d5824ee760dcfb6d3c3b0927454633addd144f1815e5eaddad6c162c2';

/** The Thai block, inclusive. */
export const THAI_LO = 0x0e00;
export const THAI_HI = 0x0e7f;

/** `  ENCODING 3585` -> 3585. Throws on anything that isn't an ENCODING line. */
function parseEncoding(line) {
  const m = /^ENCODING (-?\d+)$/.exec(line.trim());
  if (m === null) throw new Error(`subset-unifont: bad ENCODING line '${line}'`);
  return Number(m[1]);
}

/**
 * The `[lo, hi]` subset of a full BDF's text, as a new, valid BDF: the source's header lines
 * verbatim (`STARTFONT` through `ENDPROPERTIES`, which keeps its `COPYRIGHT` property), then a
 * `COMMENT` naming the subset, then `CHARS` corrected to the kept count, then every
 * `STARTCHAR...ENDCHAR` block in range, unmodified and in file order, then `ENDFONT`.
 */
export function subsetBdf(text, { lo, hi, comment }) {
  const lines = text.split('\n');
  const headerEnd = lines.findIndex((l) => l.trim() === 'ENDPROPERTIES');
  if (headerEnd < 0) throw new Error('subset-unifont: no ENDPROPERTIES');
  const header = lines.slice(0, headerEnd + 1);

  const kept = [];
  let i = headerEnd + 1;
  while (i < lines.length && lines[i].trim() !== 'ENDFONT') {
    if (!lines[i].trim().startsWith('STARTCHAR')) { i++; continue; }
    const start = i;
    let encoding;
    for (; i < lines.length && lines[i].trim() !== 'ENDCHAR'; i++) {
      if (lines[i].trim().startsWith('ENCODING')) encoding = parseEncoding(lines[i]);
    }
    if (i >= lines.length) throw new Error('subset-unifont: STARTCHAR with no ENDCHAR');
    const block = lines.slice(start, i + 1); // through ENDCHAR, inclusive
    i++;
    if (encoding === undefined) throw new Error('subset-unifont: STARTCHAR with no ENCODING');
    if (encoding >= lo && encoding <= hi) kept.push(block);
  }
  if (kept.length === 0) throw new Error(`subset-unifont: no glyphs in U+${lo.toString(16)}-U+${hi.toString(16)}`);

  return [
    ...header,
    `COMMENT "${comment}"`,
    `CHARS ${kept.length}`,
    ...kept.flat(),
    'ENDFONT',
    '',
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const src = process.argv[2];
  if (!src) {
    console.error('usage: node packages/canvas/tools/subset-unifont.mjs <release.bdf>');
    process.exit(1);
  }
  const data = readFileSync(src);
  const hash = createHash('sha256').update(data).digest('hex');
  if (hash !== UNIFONT_SHA256) {
    console.error(`subset-unifont: ${src} hashes to ${hash}, not the recorded release ${UNIFONT_SHA256}; refusing`);
    process.exit(1);
  }
  const hex = (n) => `U+${n.toString(16).toUpperCase().padStart(4, '0')}`;
  const comment = `Subset: GNU Unifont 18.0.02's Thai block (${hex(THAI_LO)}-${hex(THAI_HI)}) only, `
    + `from ${basename(src)} (sha256 ${hash}), by packages/canvas/tools/subset-unifont.mjs.`;
  const out = subsetBdf(data.toString('utf8'), { lo: THAI_LO, hi: THAI_HI, comment });
  const canvas = join(dirname(fileURLToPath(import.meta.url)), '..');
  writeFileSync(join(canvas, 'assets', 'unifont-thai.bdf'), out);
  console.log(`subset-unifont: wrote packages/canvas/assets/unifont-thai.bdf (${out.length} bytes)`);
}
