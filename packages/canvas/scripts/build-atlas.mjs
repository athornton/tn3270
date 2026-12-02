/**
 * Bake each of x3270's seven fonts into a glyph atlas: one row of cells per font, indexed by CG
 * code, `dist/atlas-<name>.{bin,json}` (names from `atlasFiles`, in `src/assets.ts`), plus a copy
 * of the fonts' licence in `dist/`.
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
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBdf } from '../dist/bdf.js';
import { fillGlyph } from '../dist/fillGlyph.js';
import { DEFAULT_FONT, FONT_NAMES } from '../dist/fonts.js';
import { atlasFiles, FONT_LICENCE_FILE } from '../dist/assets.js';

const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, '..', 'assets');
const dist = join(here, '..', 'dist');
const readFont = (name) => parseBdf(readFileSync(join(assets, `${name}.bdf`), 'utf8'));

// The index every atlas shares: `3270`'s codes, ascending, code -> column.
const base = readFont(DEFAULT_FONT);
const codes = [...base.glyphs.keys()].sort((a, b) => a - b);
const index = {};
codes.forEach((code, i) => { index[code] = i; });
const cols = codes.length;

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
  let filled = 0;
  codes.forEach((code, i) => {
    let glyph = font.glyphs.get(code);
    if (glyph === undefined) {
      // A BdfFont is structurally a CellBox (width, height, descent).
      glyph = fillGlyph(base.glyphs.get(code), base, font);
      filled += 1;
    }
    for (let y = 0; y < font.height; y++) {
      const row = glyph.rows[y];
      const at = y * stride + i * font.width;
      for (let x = 0; x < font.width; x++) coverage[at + x] = row[x] ? 255 : 0;
    }
  });
  const geometry = JSON.stringify({ cellWidth: font.width, cellHeight: font.height, cols, index });
  console.log(`atlas ${name}: ${cols} glyphs (${filled} from ${DEFAULT_FONT}), `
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
