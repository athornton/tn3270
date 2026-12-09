# 15c Part 2: Code Pages — Glyphs — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The canvas (GUI and browser) draws every character of all 32 code pages. A cell's byte is decoded through the session's page to Unicode and drawn from the 3270 font when `3270cg-1a` has it, otherwise from a donor glyph (Terminus, or Unifont for Thai) baked into every atlas.

**Architecture:**
- **The Unicode → CG table.** `display8.c`'s `3270cg-1a` table is vendored, and a committed generator turns it into a generated, import-free module `src/uni2cg.ts`.
- **Donor glyphs at bake time.** `scripts/build-atlas.mjs` computes the donor set (every code point any registered page decodes to that `uni2cg` lacks). It takes each glyph from the font's assigned donor BDF, places it with a new pure `placeGlyph`, and appends the columns after the CG glyphs. The geometry JSON gains `uni: { codePoint: column }`.
- **The draw path.** `drawlist.ts` replaces `cp037Bytes` with Unicode → CG → donor → box.
- **The browser** only blits by column, so it needs nothing new.

**Tech Stack:** TypeScript 7, vitest 3, Node `.mjs` tools with `.d.mts` types, BDF fonts, Xvfb plus Electron for screenshots.

**Spec:** `docs/superpowers/specs/2026-12-04-code-pages-design.md` section 2, and *Build order* part 2. This plan adds one decision to it (Task 1): **the donor weight is chosen per font**.

**THE SOURCE BEATS THIS PLAN.** The code below was drafted against `main` at `afff416`. Re-read every file a task names before changing it. Where the repo disagrees with the plan, follow the repo and report the difference. The plan's code is a draft. Three facts were *measured* on 2026-12-09:
1. The donor set is **345** code points: 258 from Terminus, 87 Thai from Unifont.
2. Every Terminus file the plan uses has all 258, and Unifont 18.0.02 has all 87.
3. Unifont's OFL text declares **no Reserved Font Name**, so a subset is allowed.

**Run commands from the repo root** (`~/git/tn3270`). Packages consume each other through their built `dist/`, so run `npm run build` before testing across packages. The canvas build is `tsc --build && node scripts/build-atlas.mjs`. The full gate is `npm run build && npm run typecheck && npx vitest run`.

**Commits** end with:

```
Generated with AI

Co-Authored-By: SLAC AI
```

**Branch:** `code-pages-glyphs`, from `main` at or after `afff416`:

```bash
git switch main && git pull --ff-only && git switch -c code-pages-glyphs
```

**Shell note:** `grep` and `find` are ugrep and bfs shell functions; use `command grep` and `command find`.

---

## File structure

| file | status | responsibility |
|---|---|---|
| `packages/canvas/tools/x3270/display8.c` + `README.md` | new, vendored | x3270's display charset tables (suite3270 4.5ga6), unmodified |
| `packages/canvas/tools/gen-uni2cg.mjs` (+ `.d.mts`) | new | pure parser and generator for `src/uni2cg.ts` |
| `packages/canvas/src/uni2cg.ts` | generated | `unicodeToCg(u)`: `3270cg-1a`, lowest CG wins; no imports |
| `packages/canvas/assets/ter-u{12n,14n,16n,20b,24b,32n}.bdf` | new, vendored | Terminus 4.49.1, unmodified |
| `packages/canvas/assets/unifont-thai.bdf` | new, generated once | Unifont 18.0.02's Thai block |
| `packages/canvas/tools/subset-unifont.mjs` | new | makes `unifont-thai.bdf` from the release BDF, checking its SHA-256 |
| `packages/canvas/assets/LICENSE-3270-font.txt` | modified | adds Terminus's and Unifont's OFL notices |
| `packages/canvas/src/donors.ts` | new | `DONORS`: each font's Terminus file; the Thai rule |
| `packages/canvas/src/placeGlyph.ts` | new | the donor placement rule (pure) |
| `packages/canvas/src/geometry.ts` | modified | `AtlasGeometry.uni?` |
| `packages/canvas/scripts/build-atlas.mjs` | modified | donor set, donor columns, `uni` map |
| `scripts/freshness.mjs` | modified | the bake's core inputs |
| `packages/canvas/src/drawlist.ts` | modified | the Unicode draw path |
| `packages/core/tools/make-codepage-fixture.mjs` + `packages/fixtures/traces/synthetic-code-page-bytes.trace` | new | a screen of bytes 0x41–0xFE, for screenshots |

---

### Task 1: Spec amendment — the donor weight per font

**Files:** Modify `docs/superpowers/specs/2026-12-04-code-pages-design.md` (section 2, *Donor glyphs*).

- [ ] **Step 1: Edit.**
  - Replace the *Sources* bullet's Terminus file list with: `ter-u12n.bdf`, `ter-u14n.bdf`, `ter-u16n.bdf`, `ter-u20b.bdf`, `ter-u24b.bdf`, `ter-u32n.bdf`.
  - Change the donor table's rows: `3270-20` gets `ter-u20b`, and `3270gt24` gets `ter-u24b`.
  - Replace the *The weight is checked, not assumed* bullet with:
    > **The weight is chosen per font (user, 2026-12-09)** after a rendered comparison (`~/scratch/cp15c/weights.png`). `3270-20` and `3270gt24` have heavy strokes and take Terminus bold. The other five are thin and take normal weight. `3270gt8` is illegible at either weight: 5×8 is stretched from 6×12, the same compromise B3 accepted for APL.
  - Add to *Sources*: "Unifont's OFL notice declares no Reserved Font Name (checked 2026-12-09 in `unifont-18.0.02/OFL-1.1.txt`), so the Thai subset is vendored. The release BDF's SHA-256 is `3a57d60d5824ee760dcfb6d3c3b0927454633addd144f1815e5eaddad6c162c2`."
  - In section 2's *The drawing path*, the spec says `UNI2CG` lives "in `cg.ts`". Change that to "in a generated module, `src/uni2cg.ts`". `cg.ts` must stay import-free, and the table is generated.
- [ ] **Step 2: Commit** `docs: 15c spec -- donor weight per font, Unifont has no RFN, uni2cg is its own module`.

---

### Task 2: Vendor `display8.c` and generate `uni2cg.ts`

**Files:**
- Create: `packages/canvas/tools/x3270/display8.c` (copied from `~/src/suite3270-4.5/x3270/display8.c`) and `packages/canvas/tools/x3270/README.md`
- Create: `packages/canvas/tools/gen-uni2cg.mjs`, `.d.mts`
- Create (generated): `packages/canvas/src/uni2cg.ts`
- Test: `packages/canvas/test/uni2cg.test.ts`

- [ ] **Step 1: Copy and check.** `sha256sum` must give `44798535924232ad551cce532ece20b6c3c63e238f56e2cdee97924604f637a7`. Write the README the way `packages/core/tools/x3270/README.md` is written: the version, the upstream path, the SHA-256, and the BSD notice at the top of `display8.c`, which you must check exists. Add that `tools/` is not shipped (canvas's `files` is `["dist", "README.md"]`).

- [ ] **Step 2: The failing test** `packages/canvas/test/uni2cg.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDisplay8, renderUni2cg } from '../tools/gen-uni2cg.mjs';
import { unicodeToCg } from '../src/uni2cg.js';

const canvas = join(dirname(fileURLToPath(import.meta.url)), '..');
const display8 = readFileSync(join(canvas, 'tools/x3270/display8.c'), 'utf8');

describe('uni2cg (display8.c 3270cg-1a, display8.c:49-113)', () => {
  it('is fresh: src/uni2cg.ts equals the generator\'s output (run tools/gen-uni2cg.mjs)', () => {
    expect(readFileSync(join(canvas, 'src/uni2cg.ts'), 'utf8')).toBe(renderUni2cg(parseDisplay8(display8)));
  });

  it('reads 256 CG positions', () => {
    expect(parseDisplay8(display8)).toHaveLength(256);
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
});
```

Verify each expected CG in this test against the vendored table before relying on it. The plan read it once, and the table wins.

- [ ] **Step 3: See it fail**: `npx vitest run packages/canvas/test/uni2cg.test.ts`.

- [ ] **Step 4: `packages/canvas/tools/gen-uni2cg.mjs`:**

```js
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

/** The 256 code points of `3270cg-1a`, by CG position. Throws if the block isn't exactly 256. */
export function parseDisplay8(text) {
  const start = text.indexOf('{ "3270cg-1a", {');
  if (start < 0) throw new Error('display8.c: no 3270cg-1a table');
  const end = text.indexOf('}', text.indexOf('{', start + 2) + 1);
  const body = text.slice(text.indexOf('{', start + 2) + 1, end).replace(/\/\*[\s\S]*?\*\//g, '');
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
```

Write `gen-uni2cg.d.mts` with `parseDisplay8(text: string): number[]` and `renderUni2cg(table: readonly number[]): string`. Check where `3270cg-1a`'s array really ends. The draft takes the first `}` after its opening `{`; confirm that's the table's closing brace, and that the comment stripping can't eat a value.

- [ ] **Step 5: Generate, then test.** Run `node packages/canvas/tools/gen-uni2cg.mjs`, then `npx vitest run packages/canvas/test/uni2cg.test.ts packages/canvas/test/module-cycles.test.ts`, then `npm run build -w @tn3270/canvas`. Expected: PASS and clean. `module-cycles.test.ts` may pin which modules have imports; if it lists modules, add `uni2cg` as import-free the way `cg.ts` is.

- [ ] **Step 6: Commit** `canvas: vendor x3270's display8.c and generate uni2cg, the 3270 font's Unicode map`.

---

### Task 3: Vendor the donor fonts and their licences

**Files:**
- Create: `packages/canvas/assets/ter-u12n.bdf`, `ter-u14n.bdf`, `ter-u16n.bdf`, `ter-u20b.bdf`, `ter-u24b.bdf`, `ter-u32n.bdf` (from Terminus 4.49.1)
- Create: `packages/canvas/tools/subset-unifont.mjs`, then `packages/canvas/assets/unifont-thai.bdf`
- Modify: `packages/canvas/assets/LICENSE-3270-font.txt`
- Test: `packages/canvas/test/fontLicence.test.ts`, plus a new `packages/canvas/test/donorAssets.test.ts`

- [ ] **Step 1: Get the sources** into a new empty directory outside the repo; they're untrusted downloads.

```bash
mkdir -p ~/scratch/donors && cd ~/scratch/donors
curl -sSL -o terminus-font-4.49.1.tar.gz "https://sourceforge.net/projects/terminus-font/files/terminus-font-4.49.1/terminus-font-4.49.1.tar.gz/download"
curl -sSL -o unifont-18.0.02.bdf.gz https://unifoundry.com/pub/unifont/unifont-18.0.02/font-builds/unifont-18.0.02.bdf.gz
curl -sSL -o unifont-18.0.02.tar.gz https://unifoundry.com/pub/unifont/unifont-18.0.02/unifont-18.0.02.tar.gz
tar xzf terminus-font-4.49.1.tar.gz && gunzip -k unifont-18.0.02.bdf.gz && tar xzf unifont-18.0.02.tar.gz unifont-18.0.02/OFL-1.1.txt
sha256sum unifont-18.0.02.bdf terminus-font-4.49.1.tar.gz
```

The Unifont BDF must hash to `3a57d60d5824ee760dcfb6d3c3b0927454633addd144f1815e5eaddad6c162c2`. Record the Terminus tarball's hash in your report and in the licence file. (A copy fetched on 2026-12-03 is at `~/scratch/cp15c/dl/`; you may use it after checking hashes.)

- [ ] **Step 2: Copy the six Terminus BDFs unmodified** into `packages/canvas/assets/`.

- [ ] **Step 3: `packages/canvas/tools/subset-unifont.mjs <release.bdf>`.** It refuses a file whose SHA-256 isn't the recorded one, then writes `assets/unifont-thai.bdf`. The output is a valid BDF: the release's header lines verbatim (STARTFONT through ENDPROPERTIES, plus the `COPYRIGHT` property and the licence comment), `CHARS N` corrected to the subset's count, then every `STARTCHAR…ENDCHAR` block whose `ENCODING` is in U+0E00–U+0E7F, unmodified, then `ENDFONT`. Add a `COMMENT` line naming the subset, its source file and hash, and the script. Run it. Confirm `packages/canvas/src/bdf.ts`'s `parseBdf` reads the result, and that the result contains all 87 Thai code points the donor set needs (Task 5's test checks this too).

- [ ] **Step 4: Licences.** Read `LICENSE-3270-font.txt` and `fontLicence.test.ts` first. Append:
  1. a section for Terminus Font 4.49.1: its copyright line, a statement that the files are unmodified, the Reserved Font Name "Terminus Font", and that the atlases are a derived work that doesn't use that name, then the full OFL 1.1 text from `OFL.TXT`;
  2. a section for GNU Unifont 18.0.02 (Thai subset): its `COPYRIGHT` property verbatim, a statement that it is a subset made by `tools/subset-unifont.mjs`, that it is used under OFL 1.1 (one of its two licences), and that no Reserved Font Name is declared. The full OFL text needs including only once, if it's identical; check that it is.

  Extend `fontLicence.test.ts` in its own style: each vendored donor file is named in the licence file, and each section's copyright line is there.
- [ ] **Step 5: `donorAssets.test.ts`.** Each of the seven donor BDFs parses with `parseBdf`. The Terminus files' cells are exactly 6×12, 8×14, 8×16, 10×20, 12×24 and 16×32, matching what `ter-uNN` names. Every Unifont glyph is in the Thai block.
- [ ] **Step 6: The bake's freshness.** `scripts/freshness.mjs`'s `bakeStaleness` already counts every file in `assets/` as an input, so these are covered. Run its tests (`command grep -rln freshness packages/*/test`) to confirm nothing pins the asset list.
- [ ] **Step 7: Commit** `canvas: vendor Terminus 4.49.1 and Unifont 18.0.02's Thai block as donor fonts, with their OFL notices`.

---

### Task 4: `placeGlyph` and `DONORS`

**Files:**
- Create: `packages/canvas/src/placeGlyph.ts`, `packages/canvas/src/donors.ts`
- Test: `packages/canvas/test/placeGlyph.test.ts`, `packages/canvas/test/donors.test.ts`

- [ ] **Step 1: Failing tests.** `placeGlyph.test.ts` uses small hand-made glyphs (`Glyph` is `{ rows: Uint8Array[] }`; see `fillGlyph.test.ts` for the helper style) and covers:
  1. **Fit at k = 1, odd leftover.** An 8×14 source (descent 2) into 9×14 (descent 3). The glyph's columns land at x = 0..7 with the empty column at x = 8: the leftover is `9 − 8 = 1`, so `left = floor(1/2) = 0` and the extra pixel goes right. Its baseline lands on the destination's: `top = (14 − 3) − (14 − 2) = −1`, clamped to 0. Assert exact rows.
  2. **Fit at k = 2.** An 8×16 source (descent 4) into 18×32 (descent 8). Scaled ×2, `left = 1`, `top = (32 − 8) − 2·(16 − 4) = 0`.
  3. **Fit at k = 1 with room.** A 6×12 source into 7×12: `left = 0`, one empty column on the right.
  4. **No fit, so stretch.** A 6×12 source into 5×8 gives B3's nearest-neighbour formula exactly, as `fillGlyph`'s stretch does.
  5. **Thai into 7×12.** 8×16 into 7×12 stretches.
  6. **A wrong-sized glyph throws,** as `fillGlyph` does.

  Compute every expected row by hand from these formulas, and write the arithmetic in a comment in the test.

  `donors.test.ts`: `DONORS` covers exactly `FONT_NAMES`. Bold goes to `3270-20` and `3270gt24` and normal to the rest, with the files as in the spec's table. `isThai(u)` is true exactly for U+0E00–U+0E7F.

- [ ] **Step 2: See them fail.**

- [ ] **Step 3: `placeGlyph.ts`.** It's pure, with no `node:` imports (the bake imports `dist/placeGlyph.js`, as it does `fillGlyph`):

```ts
import type { Glyph } from './bdf.js';
import type { CellBox } from './fillGlyph.js';

/**
 * Fit a DONOR glyph into a font's cell (15c spec section 2, "The placement rule"). Not B3's APL rule:
 * that one stretches whenever the widths differ, which would duplicate a column of every 8-wide
 * Terminus letter to fill 9. Here: the largest whole k >= 1 with k*src.width <= dst.width and
 * k*src.height <= dst.height; scale by k, centre horizontally (an odd leftover pixel on the right),
 * baseline on the destination's baseline (fillGlyph's formula, clamped into the cell). With no such k
 * (5x8 from 6x12; Thai's 8x16 into 7x12 or 9x14), B3's nearest-neighbour stretch.
 */
export function placeGlyph(glyph: Glyph, src: CellBox, dst: CellBox): Glyph {
  if (glyph.rows.length !== src.height || glyph.rows.some((r) => r.length !== src.width)) {
    throw new Error(`placeGlyph: the glyph is not ${src.width}x${src.height}, the source cell`);
  }
  let k = 0;
  while ((k + 1) * src.width <= dst.width && (k + 1) * src.height <= dst.height) k++;
  const rows = Array.from({ length: dst.height }, () => new Uint8Array(dst.width));
  if (k === 0) {
    for (let y = 0; y < dst.height; y++) {
      const from = glyph.rows[Math.floor((y * src.height) / dst.height)]!;
      for (let x = 0; x < dst.width; x++) rows[y]![x] = from[Math.floor((x * src.width) / dst.width)]!;
    }
    return { rows };
  }
  const left = Math.floor((dst.width - k * src.width) / 2);
  const tall = k * src.height;
  const wanted = (dst.height - dst.descent) - k * (src.height - src.descent);
  const top = Math.min(Math.max(wanted, 0), dst.height - tall);
  for (let y = 0; y < tall; y++) {
    const from = glyph.rows[Math.floor(y / k)]!;
    for (let x = 0; x < k * src.width; x++) rows[top + y]![left + x] = from[Math.floor(x / k)]!;
  }
  return { rows };
}
```

If `fillGlyph.ts` exports its stretch, or splitting it out would let both modules share one copy, do that rather than keep two copies of the formula. Report which you chose.

`donors.ts` imports only `import type` from `./fonts.js` and stays browser-safe:

```ts
import type { FontName } from './fonts.js';

/** Each font's Terminus donor (spec section 2, Amendment 2026-12-09: the weight per font). */
export const DONORS: Readonly<Record<FontName, string>> = Object.freeze({
  '3270': 'ter-u14n', '3270gt8': 'ter-u12n', '3270-12': 'ter-u12n', '3270gt16': 'ter-u16n',
  '3270-20': 'ter-u20b', '3270gt24': 'ter-u24b', '3270gt32': 'ter-u32n',
});

/** The Thai donor, for every font. */
export const THAI_DONOR = 'unifont-thai';

/** Thai's block, which comes from Unifont, not Terminus (Terminus has no Thai). */
export function isThai(codePoint: number): boolean {
  return codePoint >= 0x0e00 && codePoint <= 0x0e7f;
}
```

- [ ] **Step 4: Run** `npx vitest run packages/canvas/test/placeGlyph.test.ts packages/canvas/test/donors.test.ts packages/canvas/test/module-cycles.test.ts`, then `npm run build -w @tn3270/canvas`. Expected: PASS.
- [ ] **Step 5: Commit** `canvas: placeGlyph, the donor placement rule, and the per-font donor table`.

---

### Task 5: The bake

**Files:**
- Modify: `packages/canvas/scripts/build-atlas.mjs`, `packages/canvas/src/geometry.ts`, `scripts/freshness.mjs`
- Test: `packages/canvas/test/bake.test.ts` (read it first), and the freshness tests

- [ ] **Step 1: Read** `build-atlas.mjs` (all of it), `bake.test.ts`, `assets.ts`'s `readAtlas`, and `scripts/freshness.mjs`'s `bakeStaleness` and `bakeImports`, with their tests.

- [ ] **Step 2: Failing tests** in `bake.test.ts`, written against the BUILT atlases the way its existing tests are:
  1. **The same `uni` map in every atlas.** All seven geometry files have a `uni` map with the same 345 keys (assert the count is ≥ 345 and identical across fonts) and the same columns. Every column is ≥ the number of CG columns (431) and < `cols`.
  2. **Every donor key is needed.** Each key is a code point some page in core's `CODE_PAGES` decodes a byte 0x41–0xFE to, and that `unicodeToCg` lacks. And each such code point is a key. Compute this in the test from `@tn3270/core` and `../dist/uni2cg.js`.
  3. **CG columns are unchanged.** `index` is identical to what it was before this task, so the first 431 columns are untouched. Assert `index` keys and values equal the CG part of `3270.bdf`'s encodings, as the existing tests do.
  4. **A donor column holds the placed glyph.** For `3270`'s atlas, the coverage of `uni[0x3b1]` (α) equals `placeGlyph(terU14n.glyphs.get(0x3b1), terU14n, font3270)`, read through `parseBdf` in the test. Do the same for `3270gt24`, from `ter-u24b`. For `3270gt32`, check the Thai `uni[0xe01]` from `unifont-thai`.

- [ ] **Step 3: See them fail.**

- [ ] **Step 4: Implement.**
  - **geometry.ts.** `AtlasGeometry` gains:

    ```ts
      /**
       * Unicode code point -> atlas column, for the donor glyphs (15c): characters some code page
       * needs that the 3270 font lacks. Optional, so a hand-built test atlas needn't carry one;
       * a miss draws the solid box.
       */
      readonly uni?: Readonly<Record<number, number>>;
    ```

  - **build-atlas.mjs.**
    - Import `CODE_PAGES` from `@tn3270/core`, and `unicodeToCg` from `../dist/uni2cg.js`, `placeGlyph` from `../dist/placeGlyph.js`, and `DONORS`, `THAI_DONOR`, `isThai` from `../dist/donors.js`, each on its own whole `import … from '../dist/…'` line, as `bakeImports` requires.
    - **The donor set.** The sorted set of `page.toUnicode(b).codePointAt(0)` over every page and b = 0x41–0xFE, filtered to those `unicodeToCg` misses.
    - **Per font:** load the font's Terminus donor and `unifont-thai`, both once and cached across fonts. Append one column per donor code point, in set order, to the coverage: `placeGlyph(donor.glyphs.get(u), donor, font)`. Thai comes from `unifont-thai`, everything else from the font's Terminus file. If the chosen donor lacks u, use the other one. If neither has it, throw naming u and the font.
    - `cols` grows by the set's size, and geometry gains `uni`. The log line reports the donor count.
    - Keep `3270`'s atlas written last.
  - **freshness.mjs.** The bake now depends on core's compiled code page tables, which `bakeImports` can't see. Add `packages/core/dist/codepage.js` and every `packages/core/dist/codepages/*.js` to `bakeStaleness`'s inputs, with a comment saying why. Add a test beside the existing `bakeStaleness` tests: a core code page table newer than the stamp makes the bake stale.

- [ ] **Step 5: Run** `npm run build && npx vitest run packages/canvas scripts 2>/dev/null; npx vitest run` (freshness tests live wherever `command grep -rln bakeStaleness packages/*/test` says). Expected: PASS. Report each atlas's size before and after (`ls -l packages/canvas/dist/atlas-*`).
- [ ] **Step 6: Check the package contents.** `npm pack --dry-run -w @tn3270/canvas` must show the atlases and the licence file and nothing from `tools/` or `assets/`. Run `node scripts/pack.mjs`'s checks if they exist separately (`command grep -n "LICENSE-3270-font" scripts/pack.mjs`).
- [ ] **Step 7: Commit** `canvas: bake the 345 donor glyphs into every atlas, with a uni map`.

---

### Task 6: The draw path

**Files:**
- Modify: `packages/canvas/src/drawlist.ts` (`cp037Bytes`, `CP037_BYTES`, `glyphFor`, `drawList`)
- Test: `packages/canvas/test/drawlist.test.ts`

- [ ] **Step 1: Failing tests** in `drawlist.test.ts`. Read how it builds a snapshot and an atlas first; it may use the real built atlas.
  1. **Bracket and cp037 unchanged.** For `bracket` and `cp037`, on a screen holding every byte 0x00–0xFF (no GE), every cell's `glyph` equals what the OLD path gave: `column(atlas, ebcdicToCg(cp037.fromUnicode(page.toUnicode(b))))`. Compute that expectation in the test, with a comment saying it reproduces the pre-15c path (and why). This is the regression guard.
  2. **Greek draws donor glyphs.** On a `greek` (cp875) screen, the byte that decodes to α draws `atlas.uni[0x3b1]`, not the box. Find the byte from `resolveCodePage('greek')`, not from memory.
  3. **Russian** (cp880, а U+0430), **hebrew** (cp424, א U+05D0) and **thai** (cp1160, ก U+0E01) likewise.
  4. **German Ä uses the 3270 font, not a donor.** On a `german` screen, 0x4A draws `column(atlas, unicodeToCg(0xc4))`, the CG glyph.
  5. **The box for a miss.** An atlas without `uni` (hand-built) draws a Greek letter as `column(atlas, CG_BOXSOLID)`.
  6. **Controls unchanged.** Bytes below 0x40 and 0xFF draw `column(atlas, ebcdicToCg(b))` on every page, as now.
  7. **GE unchanged.** The existing GE tests (`drawlistGe.test.ts`) still pass, untouched.

- [ ] **Step 2: See them fail.**

- [ ] **Step 3: Implement.** Remove `CP037_BYTES` and `cp037Bytes`. In `drawList`, resolve the page once:

```ts
  const page = (snapshot.codePage !== undefined ? CODE_PAGES.get(snapshot.codePage) : undefined) ?? DEFAULT_CODE_PAGE;
```

Then `glyphFor(raw, page, atlas)`:

```ts
/**
 * One cell's atlas column (15c, x3270's font_index, x3270/screen.c:2492-2506): a byte 0x40-0xFE is
 * read through the session's page to Unicode, then drawn from the 3270 font (uni2cg) or, when
 * 3270cg-1a lacks it, from the atlas's donor glyphs (`atlas.uni`), else the solid box. Bytes below
 * 0x40 and 0xFF go straight through ebc2cg0, as before: they are controls and page-independent
 * (x3270 blanks most of them; a declared difference). GE: unchanged, page 1 by the raw byte.
 */
function glyphFor(raw: ScreenSnapshot['cells'][number], page: CodePage, atlas: AtlasGeometry): number {
  if (raw.ge === true && raw.ebcdic !== 0x00) {
    const cg = CG_PAGE_1 | ebcdicToCg(raw.ebcdic);
    return column(atlas, atlas.index[cg] === undefined ? CG_DEFAULT_CHAR : cg);
  }
  const b = raw.ebcdic ?? EBCDIC_SPACE;
  if (b < 0x40 || b === 0xff) return column(atlas, ebcdicToCg(b));
  const u = page.toUnicode(b).codePointAt(0)!;
  const cg = unicodeToCg(u);
  if (cg !== undefined) return column(atlas, cg);
  return atlas.uni?.[u] ?? column(atlas, CG_BOXSOLID);
}
```

Keep the GE comment block above it, updated: "Not through `toCp037`" becomes "Not through the page". Import `unicodeToCg` from `./uni2cg.js` and `CG_BOXSOLID` from `./cg.js`, and drop the `cp037` import if nothing else in the file uses it. `oiaCells` still uses it: the OIA is our own text, and cp037 covers it. Keep that, and leave its comment as it is.

**Check `BROWSER_MODULES`** in `assets.ts` and the web gateway's graph-closure test (`packages/web/test/httpstatic.test.ts`). `drawlist.js` runs in Node (the GUI main process and the gateway), not in the browser, so `uni2cg.js` should NOT need serving. Confirm it by running the web tests, and say so in the report.

- [ ] **Step 4: Run** `npm run build && npx vitest run packages/canvas packages/gui packages/web`. Expected: PASS.

- [ ] **Step 5: The goldens.** The GUI's per-font goldens (`packages/gui/scripts/goldens.mjs`, recorded in `docs/live-testing.md`) replay a bracket screen, so they must be byte-identical after this change. Run the goldens check the way that section of `docs/live-testing.md` says, under Xvfb (recipe there; the toolchain is `~/micromamba/envs/gui` plus the LSST stack, see the "bracket default code page" entry). Report the result exactly. If Xvfb or Electron can't be brought up, say so; don't skip silently.

- [ ] **Step 6: Commit** `canvas: draw each cell through its code page -- the 3270 font, then donor glyphs, then the box`.

---

### Task 7: A screen of every byte, for the screenshots

**Files:**
- Create: `packages/core/tools/make-codepage-fixture.mjs`, then `packages/fixtures/traces/synthetic-code-page-bytes.trace`
- Test: the fixture's own sanity test, beside the other synthetic fixtures' (find how `synthetic-apl-glyphs.trace` is tested: `command grep -rln synthetic-apl-glyphs packages/*/test`)

- [ ] **Step 1:** Read `packages/core/tools/make-synthetic-fixture.mjs` and the APL fixture's generator (`command grep -rln "synthetic-apl-glyphs" packages/core/tools`). Write `make-codepage-fixture.mjs` in their style. It produces one Erase/Write of a protected screen:
  - row 0: a title `CODE PAGE BYTES 41-FE` in cp037;
  - rows 2–13: the bytes 0x41–0xFE, 16 to a row, starting at column 4. Each row is labelled with its high nibble (`4x`, `5x`, …) in cp037 at columns 0–2.

  Use the same negotiation lines as the existing synthetic traces, so the GUI's `TN3270_GUI_REPLAY` accepts it. Generate it, and add the sanity test the other fixtures have (it replays into a `Screen` and checks a few bytes land where expected).
- [ ] **Step 2: Commit** `fixtures: a synthetic screen of bytes 0x41-0xFE, for drawing every code page`.

---

### Task 8: Screenshots, docs, and the full gate

**Files:** Modify `docs/live-testing.md`, `docs/parity/checklist.yaml` (row `code-page`; then render), `README.md` (*Staging* 15c), `docs/HANDOFF.md`, and a `changelog.d/` fragment.

- [ ] **Step 1: Screenshots** under Xvfb, from `TN3270_GUI_REPLAY=packages/fixtures/traces/synthetic-code-page-bytes.trace` and `TN3270_GUI_SHOT=<png>`:
  - pages `greek`, `russian`, `hebrew`, `thai`, `german` and `bracket`;
  - each at all seven `-efont` values;
  - 42 PNGs in a new `~/scratch/cp15c/shots/` directory, NOT committed.

  Read each PNG back (count them, check each file is non-empty and of the expected size; Electron quits when its last window closes, so a run can "succeed" and write nothing). Then make one contact sheet per page (a script in `~/scratch/cp15c/render/`; PIL is available) and LOOK at them. Check that:
  - the donor letters are legible and sit on the line at every size but 5×8;
  - nothing is a solid box except where the page's table really is undefined (cp424 and cp803 have undefined bytes, which decode as spaces);
  - bracket's sheet matches what it drew before.

  Put the contact sheets' paths in your report, so the controller can show them to the user.
- [ ] **Step 2: Docs.**
  - **live-testing.md:** a new section, `15c part 2: every code page drawn, from a replayed screen — <date>`, with the method, the 42-shot matrix, what was checked, and the goldens result from Task 6.
  - **checklist.yaml `code-page` row:** the `gui` text describes the draw path: Unicode through `uni2cg`, donor glyphs, the box. The `gap` drops the "solid boxes" clause and keeps the menu (part 3) and the remap (part 4). Add evidence files. Render with `node scripts/parity.mjs render`, then run `check` and `gate`, and copy the gate's line.
  - **README:** *Staging* 15c's part-1 paragraph gets "**Part 2 (glyphs) done:** the canvas draws all 32 pages; characters the 3270 fonts lack come from Terminus (bold for the 20- and 24-point fonts) and, for Thai, Unifont." Also check the README's font/licence section for anything that should name the new donor fonts and their OFL licence, and update it.
  - **changelog fragment:** under *New features*, the GUI and browser now draw Greek, Cyrillic, Hebrew, Polish, Turkish and Thai pages instead of solid boxes, with the donor fonts named.
  - **HANDOFF:** a START HERE entry: what was built, the suite count, the gate, and the screenshots.
- [ ] **Step 3: The full gate.** Run `npm run build && npm run typecheck && npx vitest run`, and record the counts.
- [ ] **Step 4: Commit** `docs: 15c part 2 -- every code page drawn; README, parity, HANDOFF, changelog`.

---

### Task 9: Mutation pass

Only ONE agent works in the checkout. Commit everything first. Apply one mutation at a time; rebuild canvas (`npm run build -w @tn3270/canvas`) when the bake or a `dist` file matters; run the named tests; record the result; revert with `git checkout -- <file>`; rebuild; and confirm `git status` is clean before the next.

| # | mutation | must fail |
|---|---|---|
| 1 | `renderUni2cg`: last CG wins, not first | `uni2cg.test.ts` |
| 2 | `parseDisplay8`: read `3270cg-1` instead of `3270cg-1a` | `uni2cg.test.ts` (fresh) |
| 3 | `placeGlyph`: `left = 0` always | `placeGlyph.test.ts` |
| 4 | `placeGlyph`: drop the baseline (`top = 0`) | `placeGlyph.test.ts` |
| 5 | `placeGlyph`: `<=` → `<` in the k loop | `placeGlyph.test.ts` (k=1 exact fit) |
| 6 | `DONORS`: `3270-20` → `ter-u20n` | `donors.test.ts`, `bake.test.ts` |
| 7 | bake: Thai from Terminus first | `bake.test.ts` (Thai column) |
| 8 | bake: donor set over 0x40–0xFF instead of 0x41–0xFE | `bake.test.ts` (every key needed) |
| 9 | `glyphFor`: skip `unicodeToCg` (always donor) | `drawlist.test.ts` (German Ä; bracket identity) |
| 10 | `glyphFor`: `b < 0x40` → `b < 0x41` | `drawlist.test.ts` (controls; bracket identity) |
| 11 | `glyphFor`: ignore `atlas.uni` | `drawlist.test.ts` (Greek) |
| 12 | `bakeStaleness`: drop the core inputs | the new freshness test |

For any mutation that survives, write the missing test, show it fails under the mutation, revert, and commit the test alone. Record the table in HANDOFF's entry, and commit.

---

## Self-review (done while writing)

- **Spec section 2 coverage:**
  - the draw path: Task 6;
  - `UNI2CG`: Task 2;
  - the donor set and sources: Tasks 3 and 5;
  - the donor table, with the per-font weight amendment: Tasks 1 and 4;
  - the placement rule: Task 4;
  - the atlas format: Task 5;
  - the weight check: done before planning, and recorded in Task 1;
  - live check 3's screenshots: Tasks 7 and 8, from a replayed screen. Live check 3's menu switch is part 3.
- **Measured, not assumed:** the 345-point donor set, Terminus and Unifont coverage, Unifont having no RFN, `display8.c`'s SHA-256, and the browser not running `drawlist.js` (Task 6 confirms that last one by test).
- **Names used across tasks:** `unicodeToCg`, `parseDisplay8`, `renderUni2cg`, `placeGlyph`, `DONORS`, `THAI_DONOR`, `isThai`, `AtlasGeometry.uni`, `unifont-thai`, and the Terminus file names, the same in every task.
