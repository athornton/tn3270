/**
 * Bake each of x3270's seven fonts into a glyph atlas: one row of cells per font, indexed by CG
 * code, `dist/atlas-<name>.{bin,json}` (names from `atlasFiles`, in `src/assets.ts`), plus a copy
 * of the fonts' licence in `dist/`.
 *
 * DONOR GLYPHS (15c, spec section 2 "Donor glyphs"). After the 431 CG columns, every atlas gets
 * one column per code point in the DONOR SET: every code point any registered code page decodes
 * a byte 0x41-0xFE to, that `unicodeToCg` (3270cg-1a) lacks. The set is the same for every font,
 * computed once, so every atlas's `uni` map has the same keys in the same columns. Each glyph
 * comes from the font's own Terminus donor (`DONORS`) or, for Thai, `unifont-thai` (`isThai`),
 * and placed by `placeGlyph` -- NOT `fillGlyph`, which is the APL/fill-from-3270 rule for a CODE
 * the font lacks, a different problem with a different rule (`placeGlyph.ts`). A code point
 * neither donor has is a bake error naming it and the font, not a silent gap.
 *
 * `narrowed` (Unifont's half-width convention, `placeGlyph.ts`) is called ONLY for a glyph that
 * actually came from `unifont-thai` -- NOT unconditionally for every donor glyph. Several
 * Terminus glyphs (ter-u12n's Hebrew vav/yod/final-nun and its right single quote, among others)
 * also happen to keep all their ink in the left half of their own even-width cell, and calling
 * `narrowed` on them too (the bug this comment replaces, found in final review 2026-12-09, item
 * 1) wrongly cropped them before `placeGlyph` ever ran.
 *
 * GENERATED, NEVER COMMITTED. A committed binary derived from a committed source is two
 * things to keep in step, and this project has been bitten by a second copy of a rule
 * before -- `splitTarget` beside `hostspec.ts`. `npm run build` regenerates it, and
 * `dist/` is gitignored.
 *
 * ALPHA-ONLY OUTPUT: the atlas stores COVERAGE, and color is applied per cell at blit
 * time from the resolved 3279 palette. Baking color in would need one atlas per color,
 * and a 3279 has sixteen.
 *
 * INDEXED BY CG CODE, NOT EBCDIC. The font is in Character Generator order -- see
 * `src/cg.ts` for the map and why the design's original claim was wrong. Encodings run
 * 0..543 and are sparse (431 glyphs in `3270`, 175 of them above 255), because pages 1 and 2 hold
 * APL and DEC line-drawing. So the index is a code->column MAP rather than the code being
 * the column: a 544-wide dense atlas would waste a fifth of itself on holes, and more to
 * the point a missing code must be a lookup MISS rather than silently sampling whatever
 * glyph happens to sit at that column.
 *
 * EVERY ATLAS HAS `3270`'s INDEX, the same 431 codes in the same columns. The other six fonts
 * have 312 or 314 glyphs and lack APL and most of pages 1-2. For each code a font lacks, its
 * atlas gets `3270`'s glyph through `fillGlyph` (`src/fillGlyph.ts`: exact on the baseline where a
 * whole scale fits, otherwise a nearest-neighbour stretch). So `cg.ts`, `drawlist.ts`, the OIA and
 * the renderer need no per-font logic, and a lookup miss stays the solid box it always was. A
 * font with a code `3270` lacks would break that, so it is refused rather than dropped.
 *
 * `3270`'s ATLAS IS WRITTEN LAST, after the other six and the licence. `dist/atlas-3270.bin` is
 * the stamp `scripts/freshness.mjs` compares the bake's inputs against, so a bake that dies part
 * way leaves the stamp older than its inputs, and the harnesses report it stale.
 *
 * IT IMPORTS THE COMPILED `../dist/*.js`, which `tsc --build` has just written (canvas's build is
 * `tsc --build && node scripts/build-atlas.mjs`). `freshness.mjs` reads these import lines to
 * learn the bake's inputs (`bakeImports` there), so keep each on its own `import ... from` line
 * naming `../dist/<module>.js`. Do not quote such a clause in a comment here: `bakeImports`
 * matches only whole import lines, but a looser reader would count the comment as an input.
 *
 * ONE IMPORT IS DIFFERENT: `@tn3270/core`, for the registered code pages the donor set is
 * computed from. `bakeImports` only recognises `../dist/...` lines (it is reading THIS script
 * for ITS OWN relative compiled modules), so it cannot see this one -- `freshness.mjs`'s
 * `bakeStaleness` lists core's compiled code page tables as a SEPARATE, explicit input instead
 * of trying to teach `bakeImports` a second import shape for one case.
 *
 * core's `dist` IS ALREADY BUILT BY THE TIME THIS RUNS, in both a full and a scoped build:
 * canvas's own `tsconfig.json` references `../core` (and `../frontend`, which itself references
 * `../core`), and `tsc --build` -- the first half of canvas's `build` script -- compiles every
 * referenced project it finds stale BEFORE the project that names it, recursively, regardless of
 * what order `npm run build --workspaces` would otherwise visit the packages in. MEASURED
 * 2026-12-09: `npm run build -w @tn3270/canvas` from a tree with no `packages/core/dist` or
 * `packages/frontend/dist` at all still left both built before this script ran. So no extra
 * ordering step belongs here; `bakeStaleness`'s addition is the complementary check for a
 * DIFFERENT failure mode, a `dist/` that exists but is stale relative to core's sources without
 * a fresh build (e.g. `vitest run` against yesterday's bake after a code page edit).
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBdf } from '../dist/bdf.js';
import { fillGlyph } from '../dist/fillGlyph.js';
import { DEFAULT_FONT, FONT_NAMES } from '../dist/fonts.js';
import { atlasFiles, FONT_LICENCE_FILE } from '../dist/assets.js';
import { CODE_PAGES } from '@tn3270/core';
import { unicodeToCg } from '../dist/uni2cg.js';
import { placeGlyph, narrowed } from '../dist/placeGlyph.js';
import { DONORS, THAI_DONOR, isThai } from '../dist/donors.js';

const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, '..', 'assets');
const dist = join(here, '..', 'dist');
const readFont = (name) => parseBdf(readFileSync(join(assets, `${name}.bdf`), 'utf8'));

// The index every atlas shares: `3270`'s codes, ascending, code -> column.
const base = readFont(DEFAULT_FONT);
const codes = [...base.glyphs.keys()].sort((a, b) => a - b);
const index = {};
codes.forEach((code, i) => { index[code] = i; });
const cgCols = codes.length;

/**
 * The donor set (spec section 2, "Donor glyphs"): every code point some registered page decodes
 * a byte 0x41-0xFE to, that `unicodeToCg` lacks, sorted ascending so every atlas gets the same
 * columns in the same order.
 */
const donorPoints = new Set();
for (const page of CODE_PAGES.values()) {
  for (let b = 0x41; b <= 0xfe; b++) {
    const u = page.toUnicode(b).codePointAt(0);
    if (u !== undefined && unicodeToCg(u) === undefined) donorPoints.add(u);
  }
}
const donorSet = [...donorPoints].sort((a, b) => a - b);
const uni = {};
donorSet.forEach((u, i) => { uni[u] = cgCols + i; });
const cols = cgCols + donorSet.length;

/** Donor BDFs, loaded once and cached across fonts: several fonts share one Terminus file, and
 *  every font shares `unifont-thai`. */
const donorCache = new Map();
function loadDonor(name) {
  if (!donorCache.has(name)) donorCache.set(name, readFont(name));
  return donorCache.get(name);
}

/** One font's atlas, in memory: its file names, geometry JSON and coverage bytes. */
function bake(name) {
  const font = name === DEFAULT_FONT ? base : readFont(name);
  const extra = [...font.glyphs.keys()].filter((code) => !base.glyphs.has(code));
  if (extra.length > 0) {
    throw new Error(`${name}.bdf has codes ${DEFAULT_FONT}.bdf lacks (${extra.join(', ')}), `
      + `so its atlas cannot share ${DEFAULT_FONT}'s index`);
  }
  const stride = cols * font.width;
  const coverage = new Uint8Array(stride * font.height);
  const paint = (col, glyph) => {
    for (let y = 0; y < font.height; y++) {
      const row = glyph.rows[y];
      const at = y * stride + col * font.width;
      for (let x = 0; x < font.width; x++) coverage[at + x] = row[x] ? 255 : 0;
    }
  };
  let filled = 0;
  codes.forEach((code, i) => {
    let glyph = font.glyphs.get(code);
    if (glyph === undefined) {
      // A BdfFont is structurally a CellBox (width, height, descent).
      glyph = fillGlyph(base.glyphs.get(code), base, font);
      filled += 1;
    }
    paint(i, glyph);
  });

  // Donor columns, appended after the CG ones, same order as `donorSet`/`uni`.
  const ownDonorName = DONORS[name];
  const ownDonor = loadDonor(ownDonorName);
  const thaiDonor = loadDonor(THAI_DONOR);
  donorSet.forEach((u, i) => {
    const thai = isThai(u);
    const primary = thai ? thaiDonor : ownDonor;
    const primaryName = thai ? THAI_DONOR : ownDonorName;
    const secondary = thai ? ownDonor : thaiDonor;
    const secondaryName = thai ? ownDonorName : THAI_DONOR;
    let src = primary;
    let srcName = primaryName;
    let glyph = primary.glyphs.get(u);
    if (glyph === undefined) {
      src = secondary;
      srcName = secondaryName;
      glyph = secondary.glyphs.get(u);
      if (glyph === undefined) {
        throw new Error(`donor: neither ${primaryName} nor ${secondaryName} has U+${u.toString(16).padStart(4, '0')}, `
          + `needed by ${name}'s atlas`);
      }
    }
    // `narrowed` only undoes Unifont's half-width convention, so only call it for a glyph that
    // actually came from THAI_DONOR (Unifont) -- never for a Terminus glyph (BUG, item 1).
    const n = srcName === THAI_DONOR ? narrowed(glyph, src) : { glyph, src };
    paint(cgCols + i, placeGlyph(n.glyph, n.src, font));
  });

  const geometry = JSON.stringify({ cellWidth: font.width, cellHeight: font.height, cols, index, uni });
  console.log(`atlas ${name}: ${cgCols} glyphs (${filled} from ${DEFAULT_FONT}), ${donorSet.length} donor glyphs, `
    + `${font.width}x${font.height} cells, ${coverage.length} bytes`);
  return { name, files: atlasFiles(name), geometry, coverage };
}

const baked = FONT_NAMES.map(bake);

mkdirSync(dist, { recursive: true });
const write = ({ files, geometry, coverage }) => {
  writeFileSync(join(dist, files.geometry), geometry);
  writeFileSync(join(dist, files.coverage), coverage);
};
for (const b of baked) if (b.name !== DEFAULT_FONT) write(b);
copyFileSync(join(assets, FONT_LICENCE_FILE), join(dist, FONT_LICENCE_FILE));
write(baked.find((b) => b.name === DEFAULT_FONT));

// An atlas file no font bakes -- the pre-B3 `atlas.bin`/`atlas.json`, or a removed font's -- is
// deleted. `dist/` is never cleaned by tsc, and canvas's `files: ["dist"]` would ship it.
const wrote = new Set(baked.flatMap(({ files }) => [files.geometry, files.coverage]));
for (const f of readdirSync(dist)) {
  if (/^atlas.*\.(bin|json)$/.test(f) && !wrote.has(f)) {
    rmSync(join(dist, f));
    console.log(`atlas: removed dist/${f}, which no font bakes`);
  }
}
