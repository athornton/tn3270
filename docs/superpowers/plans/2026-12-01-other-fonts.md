# B3 Other Fonts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** x3270's seven bitmap fonts in the GUI as a size ladder behind View's Bigger/Smaller plus a
View → Font menu, `-efont` in the GUI and the web gateway, and APL drawn in every font.

**Architecture:** `canvas` vendors the seven BDFs and bakes one atlas per font at build time,
filling the codes a font lacks (APL, pages 1-2) from `3270` by a pure `fillGlyph` rule, so every
atlas has the same 431-code index and the renderer needs no per-font logic. The GUI holds a
current font plus the existing chosen scale; a pure `fontLadder.ts` orders every (font, scale) that
fits the work area, and Bigger/Smaller/Font switch the atlas over the existing `atlas` IPC, after
which the renderer drops its tint cache and main sends a fresh frame. The web gateway reads the
atlas `-efont` names.

**Tech Stack:** TypeScript (ES modules, `exactOptionalPropertyTypes`), vitest, Electron 44, Xvfb
harnesses under `packages/*/scripts/*.mjs`, the `docs/parity` checklist.

**Spec:** `docs/superpowers/specs/2026-11-30-other-fonts-design.md`, INCLUDING its *Amendment
2026-12-01*, which wins where it disagrees with the body.

**THE SOURCE BEATS THIS PLAN.** Line numbers and quoted code here were read on 2026-12-01 at
`37b3d22`. Before each task, re-read the files it touches; where the repo disagrees with the
plan, follow the repo, keep the plan's INTERFACES (below) unless they are impossible, and report
the disagreement in the task's report. Run `npm run build` before believing `npm test` (vitest
does not typecheck), and run the build (not a scoped `-w @tn3270/gui` one) after any change under
`packages/canvas`, because only canvas's own build bakes the atlases.

**Shell traps here:** `grep` is ugrep and `find` is bfs (ugrep inverts `-z`); prefer `rg` or
`grep -n`. Never `pkill -f electron`: kill harness children by PID. Each Electron harness launch
that saves preferences needs its own `--user-data-dir`.

---

## File structure

| File | Responsibility | Task |
|---|---|---|
| `packages/canvas/src/bdf.ts` (modify) | `BdfFont` gains `descent` | 1 |
| `packages/canvas/src/fonts.ts` (create), `src/index.ts` (modify) | the seven names, labels, `parseFontName` — the ONE list | 1 |
| `packages/canvas/src/fillGlyph.ts` (create) | the APL fill rule, pure | 2 |
| `packages/canvas/assets/*.bdf` (add six), `README.md` (modify) | vendored x3270 fonts, byte-identical | 3 |
| `packages/canvas/assets/LICENSE-3270-font.txt` (modify), `test/fontLicence.test.ts` (create) | every font's notice | 3 |
| `packages/canvas/scripts/build-atlas.mjs`, `package.json` (modify) | bake seven atlases, copy the licence into `dist/` | 4 |
| `packages/canvas/src/assets.ts`, `src/index.ts` (modify) | `atlasFiles(name)`, `ALL_ATLAS_FILES`, `readAtlas(name, dir)` | 4, 5 |
| `packages/gui/scripts/bundle.mjs`, `bundleVerify.mjs`; `packages/gui/src/main.ts`; `packages/web/src/main.ts` (modify) | every atlas caller moves to the named form; the bundle ships all seven and the licence | 4 |
| `scripts/freshness.mjs` (modify), `scripts/freshness.d.mts` (create), `scripts/pack.mjs` (modify) | staleness sees BDFs and the bake; the canvas tarball carries the licence | 4 |
| `packages/canvas/src/tintCache.ts` (create), `src/renderer.ts`, `packages/gui/src/preload.cts` (modify) | per-atlas tint cache with a generation guard | 5 |
| `packages/gui/src/fontLadder.ts` (create) | the ladder, pure (Task 9 adds `atlasCells`, `viewStep`) | 6, 9 |
| `packages/gui/src/args.ts`, `guiPrefs.ts`, `packages/frontend/src/prefs.ts` (modify) | `-efont`, the `efont` key | 7 |
| `packages/gui/src/menu.ts` (modify) | View → Font, ladder-driven Bigger/Smaller states | 8 |
| `packages/gui/src/main.ts`, `about.ts` (modify) | the wiring; About's font line | 9 |
| `packages/web/src/args.ts`, `main.ts` (modify) | gateway `-efont` | 10 |
| `packages/core/src/apl.ts` (create); `screen.ts`, `stream/execute.ts`, `keyboard.ts`, `inbound.ts`, `render.ts`, `index.ts` (modify); `packages/canvas/src/cg.ts`, `drawlist.ts` (modify) | GE cells marked in core, read back with GE, copied through CP310, drawn at page 1 | 10b |
| `packages/core/tools/make-apl-fixture.mjs` (create), `packages/fixtures/traces/synthetic-apl-glyphs.trace`, `packages/fixtures/screens/synthetic-apl-glyphs.txt` (add) | a synthetic APL trace (GE orders) and its screen golden | 11 |
| `packages/gui/scripts/shot.mjs` (modify), `goldens.mjs` + `goldens.d.mts` (create), `packages/gui/test/golden/` (add) | per-font goldens and pinned cases; the Xvfb screen stays 1280×1024 (see below) | 12 |
| `packages/web/scripts/browser-shot.mjs` (modify) | per-case gateway args, an `-efont` case | 12 |
| `packages/gui/scripts/font-ladder.mjs` (create); `xvfb.mjs` + `xvfb.d.mts` (modify: `privateDisplay`); `.github/workflows/package.yml` (modify) | scripted Bigger/Smaller/Font under Xvfb, run in CI | 13 |
| `docs/parity/checklist.yaml` (and rendered `docs/parity.md`), `README.md`, package READMEs, `docs/live-testing.md`, `docs/HANDOFF.md`, `changelog.d/` | docs, parity, changelog | 14 |

**The Xvfb screen is unchanged.** Spec Amendment item 7 expected the font goldens to need a larger
screen. Task 12 measured at `37b3d22` that a 1440×800 window (`3270gt32` at 1×) is captured whole
and byte-identical on the 1280×1024 screen, and that a screen 1920 wide or more would move Fit for
the existing goldens to scale 2. So `xvfb.mjs`'s screen stays as it is; only Task 13 touches
`xvfb.mjs`, to add a private display.

**Atlas-derived state, checked while planning** (spec §2's "to verify"): the tint cache is NOT
rebuilt today (Task 5); selection's pixel-to-cell maths reads `atlas.geometry` at each call
(`renderer.ts:647`, `:944`), so it follows a switch with no change; the keypad, keyboard and
transfer windows never read the atlas; `-oversize auto`'s measure reads the live `atlas` but only
at connect, so a switch mid-session re-measures at the next connect (Task 9 states it).

## Interfaces (the contract every task keeps)

```ts
// packages/canvas/src/bdf.ts
export interface BdfFont {
  readonly width: number;
  readonly height: number;
  /** Rows below the baseline: -FONTBOUNDINGBOX's y offset (3270: 3, 3270gt16: 4, 3270gt32: 8). */
  readonly descent: number;
  readonly glyphs: ReadonlyMap<number, Glyph>;
}

// packages/canvas/src/fonts.ts  (browser-safe: no node: imports; re-exported from index.ts)
export const FONT_NAMES = ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32'] as const;
export type FontName = typeof FONT_NAMES[number];
export const DEFAULT_FONT: FontName = '3270';
/** x3270's own menu labels (x3270/fb-x3270:151-158). */
export const FONT_LABELS: Readonly<Record<FontName, string>>;
//   '3270': '3270 Font (14 point)', '3270gt8': '8-point Font', '3270-12': '12-point Font',
//   '3270gt16': '16-point Font', '3270-20': '20-point Font', '3270gt24': '24-point Font',
//   '3270gt32': '32-point Font'
export function isFontName(s: string): s is FontName;
/** Throws `Error("<flag> takes one of 3270, 3270gt8, ..., not \"x\"")`; front ends wrap it in their UsageError. */
export function parseFontName(value: string, flag?: string /* default '-efont' */): FontName;

// packages/canvas/src/fillGlyph.ts
export interface CellBox { readonly width: number; readonly height: number; readonly descent: number }
/** EXACT when some whole k >= 1 gives k*src.width === dst.width and k*src.height <= dst.height:
 *  scale k, placed so the source baseline lands on the destination baseline
 *  (top = (dst.height - dst.descent) - k*(src.height - src.descent), clamped into the cell);
 *  otherwise nearest-neighbour STRETCH to the whole cell:
 *  out[y][x] = glyph.rows[floor(y*src.height/dst.height)][floor(x*src.width/dst.width)]. */
export function fillGlyph(glyph: Glyph, src: CellBox, dst: CellBox): Glyph;

// packages/canvas/src/assets.ts
export function atlasFiles(name: FontName): { readonly geometry: string; readonly coverage: string };
//   -> { geometry: `atlas-${name}.json`, coverage: `atlas-${name}.bin` }
export const ALL_ATLAS_FILES: readonly string[];   // all fourteen, FONT_NAMES order
export const FONT_LICENCE_FILE = 'LICENSE-3270-font.txt';   // copied into dist/ by the bake
export function readAtlas(name?: FontName /* DEFAULT_FONT */, dir?: string /* here */):
  { geometry: AtlasGeometry; coverage: Uint8Array };
// ATLAS_FILES is REMOVED (one naming rule, no '3270' special case).

// packages/gui/src/fontLadder.ts
export interface Cell { readonly width: number; readonly height: number }
export interface Step { readonly font: FontName; readonly scale: number }
/** Every (font, scale >= 1) with grid.cols*w*scale <= area.width && grid.rows*h*scale <= area.height
 *  (grid.rows INCLUDES the OIA row, as drawList's height does), sorted by cell height*scale then
 *  width*scale; an exact cell-size collision keeps the LOWER scale. Empty when nothing fits. */
export function fontLadder(cells: Readonly<Record<FontName, Cell>>, grid: { readonly cols: number; readonly rows: number },
  area: { readonly width: number; readonly height: number }): Step[];
/** The next step strictly bigger (dir 1) or smaller (dir -1) than the cell `at` draws, by the same
 *  order; undefined at an end. `at` need not be IN the ladder (a collision loser, a hand resize). */
export function stepFrom(ladder: readonly Step[], cells: Readonly<Record<FontName, Cell>>, at: Step, dir: 1 | -1): Step | undefined;

// packages/gui/src/menu.ts
export interface ViewMenu {
  readonly canBigger: boolean;   // stepFrom(..., 1) !== undefined   (was current < max)
  readonly canSmaller: boolean;  // stepFrom(..., -1) !== undefined  (was current > 1)
  readonly font: FontName;
  readonly appearance: Appearance;
}
// MenuHandlers gains: readonly onFont?: (font: FontName) => void;
// View -> Font: radio submenu, FONT_NAMES order, labels FONT_LABELS, ids `font:${name}`.

// packages/gui/src/args.ts         GuiArgs gains  efont?: FontName   (flag -efont NAME)
// packages/frontend/src/prefs.ts   GUI_PREF_KEYS gains { key: 'efont', flag: '-efont', type: 'string' }
// packages/gui/src/guiPrefs.ts     RuntimeOptions gains  efont?: FontName
//   saved when it is not DEFAULT_FONT or the startup argv had one (scheme's rule)
// packages/web/src/args.ts         WebArgs gains   efont?: FontName

// packages/core (Task 10b): a GE cell carries a mark.
//   Cell (screen.ts) gains   ge?: true   -- set by the GE order and by RA with GE; cleared wherever
//   x3270 clears CS_GE on a cell (read ctlr.c/kybd.c). The screen snapshot's cell carries the same
//   optional `ge?: true`.
// packages/canvas/src/drawlist.ts (Task 10b): a NON-NULL GE cell draws
//   cg = CG_PAGE_1 | ebcdicToCg(raw.ebcdic)  -- the RAW byte, not through the session code page,
//   matching x3270's ebc2cg0[apl] (cg.ts's table equals ebc2cg0, all 256 entries);
//   column(atlas, atlas.index[cg] === undefined ? CG_DEFAULT_CHAR : cg): a page-1 code the font
//   lacks draws 514 (3270.bdf's DEFAULT_CHAR, the stipple x3270's X server shows), not column()'s
//   solid box. A GE NULL draws as a plain null (blank): a declared difference (spec item 10).
// packages/canvas/src/cg.ts (Task 10b) exports CG_PAGE_1 = 0x100 and CG_DEFAULT_CHAR = 514.
// Text (Task 10b, core apl.ts): geToUnicode(byte) is x3270's apl2uc (underscored alphabet folded
//   to 'A'+i); a byte with no translation, and a GE null, is a SPACE, as s3270/c3270 -- NOT x3270's
//   cut-path private-use UPRIV_GE_00+byte, which only x3270's paste understands.
//   Read Buffer sends GE before every GE cell; Read Modified does too and drops GE nulls like nulls.

// packages/canvas/src/tintCache.ts (Task 5)
export interface TintCache<B> { get(key: string, build: () => Promise<B>): B | undefined; reset(): void }
export function createTintCache<B>(onReady: () => void): TintCache<B>;

// packages/gui/src/fontLadder.ts additions (Task 9)
export function atlasCells(geometryOf: (font: FontName) => CellGeometry): Record<FontName, Cell>;
export interface Drawn { readonly font: FontName; readonly list: Area; readonly content: Area }
export function viewStep(cells: Readonly<Record<FontName, Cell>>, drawn: Drawn | undefined,
  workArea: Area, dir: 1 | -1): Step | undefined;
// packages/gui/src/about.ts (Task 9)
export function aboutFont(font: FontName): string;   // `${FONT_LABELS[font]}, ${font} (built in)`

// packages/gui/scripts/goldens.mjs (Task 12) exports GOLDEN_DIR, CASES, pngShape(path), pngCrop(path, x, y, w, h)
// packages/gui/scripts/xvfb.mjs (Task 13) gains privateDisplay(screen): Promise<PrivateDisplay>

// GUI View commands while an error message is up (Task 9, spec item 10): Bigger, Smaller, Fit,
//   Snap and Font are all refused (items stay enabled), so the message stays visible.

// Seam line printed by the GUI's fit() under SEAM_ACTIVE (was `view: scale=N content=WxH`):
//   view: font=<name> scale=<N> content=<W>x<H>
```

## Tasks

Order: 1-10, 10b, 11-14. Each task may rely only on tasks before it.

### Task 1: BdfFont.descent and fonts.ts

Two foundations every later task leans on: the baseline metric that `fillGlyph` (Task 2) needs from
each BDF, and the ONE list of font names, labels and the `-efont` value parser. Nothing else
changes behaviour in this task; no existing test changes.

**Files:**
- Modify: `packages/canvas/src/bdf.ts` (interface `BdfFont`, lines 23-28; `parseBdf`'s return,
  line 67)
- Modify: `packages/canvas/test/bdf.test.ts` (append after the closing `});` of
  `describe('parseBdf', ...)`, currently line 76)
- Create: `packages/canvas/src/fonts.ts`
- Create: `packages/canvas/test/fonts.test.ts`
- Modify: `packages/canvas/src/index.ts` (after line 30, `export { parseBdf } from './bdf.js';`)
- NOT modified: `packages/canvas/src/assets.ts` `BROWSER_MODULES` (lines 74-106). Reason below,
  under Step 9.

**Facts this task rests on (re-read them before starting; the source beats this text):**
- `parseBdf` already parses FONTBOUNDINGBOX's y offset as `boxY` (`bdf.ts:36`) and uses it only
  inside `normalize` (`top = (height + boxY) - (gy + gh)`, `bdf.ts:88`). It returns
  `{ width, height, glyphs }` (`bdf.ts:67`); nothing outside bdf.ts builds a `BdfFont` (callers:
  `build-atlas.mjs:24,27`, `cg.test.ts:6-8`, `bdf.test.ts:5-9`, the `index.ts:30` re-export), so
  adding a required field breaks no caller.
- Vendored `packages/canvas/assets/3270.bdf:44` is `FONTBOUNDINGBOX 9 14 0 -3` and `:62` is
  `FONT_DESCENT 3`, so its descent is 3. (For later tasks, read from suite3270-4.5's x3270
  directory: 3270gt8 `5 8 0 -2`, 3270-12 `7 12 0 -2`, 3270gt16 `9 16 0 -4`, 3270-20 `10 20 0 -5`,
  3270gt24 `14 24 0 -6`, 3270gt32 `18 32 0 -8`; each agrees with its FONT_DESCENT. Those files
  are vendored in Task 3, so their descents are tested there, not here.)
- x3270's labels, `x3270/fb-x3270:151-158` (suite3270-4.5), verbatim:
  ```
  x3270.emulatorFontList.3270cg-1a,3270cg-1,iso10646-1,iso8859-1: \
  			3270 Font (14 point): #resize 3270\n\
  			8-point Font: #resize 3270gt8\n\
  			12-point Font: #resize 3270-12\n\
  			16-point Font: #resize 3270gt16\n\
  			20-point Font: #resize 3270-20\n\
  			24-point Font: #resize 3270gt24\n\
  			32-point Font: #resize 3270gt32
  ```
- `-0` trap: `-Number('0')` is `-0`, and vitest's `toBe(0)` (Object.is) rejects it. The
  implementation writes `0 - boxY`, which gives `+0`; a test pins it.

- [ ] **Step 1: Confirm the branch and a clean tree**

Run: `git -C /home/a/athor/git/tn3270 status --short && git -C /home/a/athor/git/tn3270 branch --show-current`
Expected: no output from `status` except files the plan's executor owns, and a feature branch
for B3 cut from `main` (not `main` itself; if on `main`, `git switch -c b3-other-fonts main` first).

Run: `cd /home/a/athor/git/tn3270 && npm run build && npx vitest run 2>&1 | tail -5`
Expected: all pass. Record the `Test Files  F passed (F)` and `Tests  N passed (N)` lines in the
report as BASELINE (F files, N tests); Step 15 is checked against these exact numbers.

- [ ] **Step 2: Write the failing descent tests**

Append to the end of `packages/canvas/test/bdf.test.ts` (after the final `});` of
`describe('parseBdf', ...)`). It reuses the file's existing top-level `text`, `font` and
`parseBdf` import; nothing above it changes.

```ts
/**
 * `descent` is the rows BELOW the baseline, which BDF writes as FONTBOUNDINGBOX's y offset with
 * the sign flipped: `FONTBOUNDINGBOX 9 14 0 -3` puts the box's bottom 3 rows under the baseline.
 * The 3 is read out of the vendored file (and agrees with its `FONT_DESCENT 3`), not recalled.
 */
describe('parseBdf descent', () => {
  it('reads 3270.bdf descent as 3, positive', () => {
    expect(/^FONTBOUNDINGBOX 9 14 0 -3$/m.test(text), 'the vendored header changed').toBe(true);
    expect(font.descent).toBe(3);
  });

  /** A 4x6 font with one glyph per line of interest. Hand-worked placement, BDF rows top-down:
   *  the box spans y = -2..3 (descent 2), so row 0 is y=3 and row 5 is y=-2. A one-row glyph at
   *  BBX y offset 0 sits ON the baseline, which is row (6 - 2) - (0 + 1) = 3; at offset -2 it is
   *  the bottom row, 5. */
  const tiny = (box: string): string => [
    'STARTFONT 2.1',
    'FONT tiny',
    'SIZE 6 75 75',
    `FONTBOUNDINGBOX ${box}`,
    'CHARS 2',
    'STARTCHAR base',
    'ENCODING 1',
    'BBX 4 1 0 0',
    'BITMAP',
    'F0',
    'ENDCHAR',
    'STARTCHAR bottom',
    'ENCODING 2',
    'BBX 4 1 0 -2',
    'BITMAP',
    'F0',
    'ENDCHAR',
    'ENDFONT',
    '',
  ].join('\n');
  const ink = (g: { rows: readonly Uint8Array[] }): number[] =>
    g.rows.flatMap((r, y) => (r.some((b) => b === 1) ? [y] : []));

  it('reads a tiny font with a 2-row descent, and it agrees with where glyphs land', () => {
    const f = parseBdf(tiny('4 6 0 -2'));
    expect([f.width, f.height, f.descent]).toEqual([4, 6, 2]);
    // The descent is what a caller uses to find the baseline; these rows are the parser's own
    // placement of glyphs at known BDF y offsets, so the two must agree.
    expect(ink(f.glyphs.get(1)!)).toEqual([3]);
    expect(ink(f.glyphs.get(2)!)).toEqual([5]);
  });

  it('reads a zero y offset as descent +0, not -0', () => {
    // Negating 0 gives -0, which `toBe(0)` (Object.is) rejects and which prints as "0" -- a
    // difference no reader of a log would ever see.
    const f = parseBdf(tiny('4 6 0 0'));
    expect(f.descent).toBe(0);
    expect(Object.is(f.descent, -0)).toBe(false);
  });
});
```

- [ ] **Step 3: Run it and see exactly three failures**

Run: `npm test -- packages/canvas/test/bdf.test.ts`
Expected: `Tests  3 failed | 7 passed (10)`, with these three assertion messages:
```
AssertionError: expected undefined to be 3 // Object.is equality
AssertionError: expected [ 4, 6, undefined ] to deeply equal [ 4, 6, 2 ]
AssertionError: expected undefined to be +0 // Object.is equality
```

- [ ] **Step 4: Add `descent` to `BdfFont` and `parseBdf`**

In `packages/canvas/src/bdf.ts`, find:
```ts
export interface BdfFont {
  readonly width: number;
  readonly height: number;
  /** By ENCODING, which for page 0 of this font is the EBCDIC code point. */
  readonly glyphs: ReadonlyMap<number, Glyph>;
}
```
Replace with:
```ts
export interface BdfFont {
  readonly width: number;
  readonly height: number;
  /**
   * Rows below the baseline: -FONTBOUNDINGBOX's y offset (3270: 3, 3270gt16: 4, 3270gt32: 8).
   * The glyphs are already normalized to the box, so this is the one metric a caller still needs:
   * the baseline is the line under row `height - descent - 1`, counting the top row as 0. The
   * bake's APL fill uses it to put a borrowed glyph on the target font's baseline.
   */
  readonly descent: number;
  /** By ENCODING, which for page 0 of this font is the EBCDIC code point. */
  readonly glyphs: ReadonlyMap<number, Glyph>;
}
```
Then find:
```ts
  return { width, height, glyphs };
```
Replace with:
```ts
  // `0 - boxY`, not `-boxY`: a zero offset must give +0, and `-0` fails `Object.is(x, 0)`.
  return { width, height, descent: 0 - boxY, glyphs };
```

- [ ] **Step 5: Build, then run the tests and see them pass**

Run: `npm run build`
Expected: exits 0 (the canvas build ends with its atlas line,
`atlas: 431 glyphs, 9x14 cells, 54306 bytes`; the atlas bake does not read `descent` yet).

Run: `npm run typecheck`
Expected: exits 0. `npm run build` compiles `src/` only and vitest strips types without checking
them; this is the step that typechecks `bdf.test.ts` (`typecheck:tests` runs
`tsc -p packages/canvas/tsconfig.test.json`, which includes `test/**/*.ts`), as CI does
(`.github/workflows/package.yml`: build, then typecheck, then vitest).

Run: `npm test -- packages/canvas/test/bdf.test.ts packages/canvas/test/cg.test.ts`
Expected: both files pass; `bdf.test.ts` reports 10 tests, all passing.

- [ ] **Step 6: Commit**

```bash
git add packages/canvas/src/bdf.ts packages/canvas/test/bdf.test.ts
git commit -m "canvas: BdfFont.descent, the rows below the baseline

parseBdf already read FONTBOUNDINGBOX's y offset to place glyphs; it now
returns its negation as descent (3 for 3270.bdf), which the APL fill
needs to land a borrowed glyph on the target font's baseline. Written
0 - boxY so a zero offset is +0, not -0.

Generated with AI

Co-Authored-By: SLAC AI"
```

- [ ] **Step 7: Control: each descent test fails on the defect it targets**

Committed above, so `git checkout` restores the file safely.

(a) Sign error. In `packages/canvas/src/bdf.ts` change `descent: 0 - boxY` to `descent: boxY`.
Run: `npm test -- packages/canvas/test/bdf.test.ts`
Expected: `Tests  2 failed | 8 passed (10)`, failing `reads 3270.bdf descent as 3, positive`
(`expected -3 to be 3`) and `reads a tiny font with a 2-row descent, ...`
(`expected [ 4, 6, -2 ] to deeply equal [ 4, 6, 2 ]`).

(b) The `-0` trap. Change it to `descent: -boxY`.
Run: `npm test -- packages/canvas/test/bdf.test.ts`
Expected: `Tests  1 failed | 9 passed (10)`, failing `reads a zero y offset as descent +0, not -0`
with `AssertionError: expected -0 to be +0 // Object.is equality`.

Restore: `git checkout -- packages/canvas/src/bdf.ts`, then `git status --short` shows nothing for
that file.

- [ ] **Step 8: Write the failing fonts tests**

Create `packages/canvas/test/fonts.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  FONT_NAMES, DEFAULT_FONT, FONT_LABELS, isFontName, parseFontName,
} from '../src/fonts.js';

/**
 * Every expected value here is typed out by hand from x3270's own resource file,
 * suite3270-4.5 `x3270/fb-x3270:151-158` (`x3270.emulatorFontList`), not derived from the module:
 *
 *   3270 Font (14 point): #resize 3270
 *   8-point Font: #resize 3270gt8
 *   12-point Font: #resize 3270-12
 *   16-point Font: #resize 3270gt16
 *   20-point Font: #resize 3270-20
 *   24-point Font: #resize 3270gt24
 *   32-point Font: #resize 3270gt32
 */
describe('FONT_NAMES', () => {
  it("is x3270's seven fonts in x3270's MENU order, 3270 first", () => {
    expect([...FONT_NAMES]).toEqual(
      ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32']);
  });

  it('cannot be edited at run time', () => {
    expect(Object.isFrozen(FONT_NAMES)).toBe(true);
    expect(Object.isFrozen(FONT_LABELS)).toBe(true);
  });
});

describe('DEFAULT_FONT', () => {
  it('is 3270, the font drawn today', () => {
    expect(DEFAULT_FONT).toBe('3270');
  });
});

describe('FONT_LABELS', () => {
  it("carries x3270's label for each font, character for character", () => {
    expect(FONT_LABELS).toEqual({
      '3270': '3270 Font (14 point)',
      '3270gt8': '8-point Font',
      '3270-12': '12-point Font',
      '3270gt16': '16-point Font',
      '3270-20': '20-point Font',
      '3270gt24': '24-point Font',
      '3270gt32': '32-point Font',
    });
  });
});

describe('isFontName', () => {
  it('accepts each of the seven', () => {
    for (const n of ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32']) {
      expect(isFontName(n), n).toBe(true);
    }
  });

  it('rejects near misses, other case, and names x3270 has but we do not offer', () => {
    // `3270b` and `3270gt12` are real x3270 files; bold is an overstrike here, and gt12 is not on
    // x3270's menu either.
    for (const n of ['', '3270 ', ' 3270', '3270GT8', '3270gt12', '3270b', '3270-14', 'fixed']) {
      expect(isFontName(n), JSON.stringify(n)).toBe(false);
    }
  });

  it('rejects names inherited from Object.prototype', () => {
    // An `s in FONT_LABELS` membership test passes all three.
    for (const n of ['constructor', 'toString', '__proto__']) {
      expect(isFontName(n), n).toBe(false);
    }
  });
});

describe('parseFontName', () => {
  it('returns a valid name unchanged', () => {
    expect(parseFontName('3270gt24')).toBe('3270gt24');
    expect(parseFontName('3270', '-efont')).toBe('3270');
  });

  it('names -efont, all seven fonts and the rejected value', () => {
    expect(() => parseFontName('big')).toThrow(new Error(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "big"'));
  });

  it('names the flag it is given instead, and quotes an empty value visibly', () => {
    expect(() => parseFontName('', '--font')).toThrow(new Error(
      '--font takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not ""'));
  });

  it('throws a plain Error, for each front end to wrap in its own usage error', () => {
    let caught: unknown;
    try { parseFontName('nope'); } catch (err) { caught = err; }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).constructor).toBe(Error);
  });
});

describe('the package barrel', () => {
  it('re-exports the font list and its parser from @tn3270/canvas', async () => {
    // Through the BUILT barrel (`dist/index.js`), as `packages/gui` and `packages/web` import it.
    // Loaded HERE, not at the top of the file: with no `dist/` (a fresh clone, `npm test` before
    // `npm run build`) a static import would fail the whole file's collection and hide the pure
    // unit tests above behind a build-state error; this way only this test needs the build.
    // `toEqual` and calls, not `toBe`: the barrel's `dist/fonts.js` is a different module instance
    // from the `src/fonts.ts` imported above.
    const canvas = await import('@tn3270/canvas');
    expect(canvas.FONT_NAMES).toEqual(
      ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32']);
    expect(canvas.DEFAULT_FONT).toBe('3270');
    expect(canvas.FONT_LABELS['3270gt32']).toBe('32-point Font');
    expect(canvas.isFontName('3270-20')).toBe(true);
    expect(() => canvas.parseFontName('big')).toThrow(new Error(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "big"'));
  });
});

describe('dist/fonts.js', () => {
  it('imports nothing, so any graph may include it, a browser page included', () => {
    // The BUILT file, because that is what a page or a Node front end loads. Comments are
    // stripped first: the docstring may say "import" in prose.
    const dist = join(dirname(dirname(fileURLToPath(import.meta.url))), 'dist', 'fonts.js');
    const code = readFileSync(dist, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    expect(code, 'dist/fonts.js is empty -- run npm run build').toMatch(/FONT_NAMES/);
    expect(code.match(/\bimport\b.*$|\bfrom\s*['"].*$|\brequire\s*\(.*$/gm) ?? [],
      'fonts.js must import nothing').toEqual([]);
  });
});
```

- [ ] **Step 9: Run it and see the suite fail to load**

Run: `npm test -- packages/canvas/test/fonts.test.ts`
Expected: `FAIL  packages/canvas/test/fonts.test.ts`, with
`Error: Cannot find module '../src/fonts.js' imported from '.../packages/canvas/test/fonts.test.ts'`
and `Test Files  1 failed (1)`.

WHY `fonts.ts` IS NOT ADDED TO `BROWSER_MODULES`. That list (`assets.ts:74-106`) is the set of
canvas `dist/` files the web gateway serves, and its rule, stated in its own comments and enforced
by `packages/web/test/httpstatic.test.ts`'s graph closure, is "a module a served page imports".
No browser module imports `fonts.js`: the View -> Font menu, the ladder and both `-efont` parsers
run in Node (Electron main, the gateway), and the renderer draws whatever atlas it is sent
without knowing a font name. Serving an unimported module would only widen the served surface.
The module is kept import-free anyway (a test pins it), so if a page ever needs it, adding it to
`BROWSER_MODULES` is the whole change, and `httpstatic.test.ts` names the omission
(`imported but not served: /fonts.js`). `module-cycles.test.ts` needs no edit: `fonts.ts` imports
nothing, so it adds one `index.ts -> fonts.ts` edge and no cycle.

- [ ] **Step 10: Create `packages/canvas/src/fonts.ts`**

```ts
/**
 * The emulator fonts: their names, their menu labels, and the one parser for a font flag.
 *
 * THE ONE LIST. The atlas bake, `readAtlas`, the GUI's View -> Font menu and ladder, the GUI's and
 * the web gateway's `-efont`, and the `efont` preference all name a font, and every one of them
 * takes the name from here. A second, retyped list is how a font gets baked and never offered, or
 * offered and never baked.
 *
 * THE ORDER IS x3270's MENU ORDER, NOT SIZE ORDER: `x3270/fb-x3270:151-158`
 * (`x3270.emulatorFontList`) lists `3270` first and then the six others smallest to largest, and
 * View -> Font copies it. Size order belongs to the ladder (`packages/gui/src/fontLadder.ts`), which
 * sorts by cell size itself and must not lean on this order.
 *
 * THE LABELS ARE x3270's OWN, character for character, from the same lines. They are what an
 * x3270 user already knows, and they are why `3270` says "14 point": x3270 calls it that.
 *
 * BROWSER-SAFE: this module imports nothing, so it can sit in any graph, the renderer's included.
 * No browser module imports it today, so it is NOT in `BROWSER_MODULES` (assets.ts); the menu and
 * both `-efont` parsers run in Node. `fonts.test.ts` pins the no-import property on the built file.
 */
export const FONT_NAMES = Object.freeze(
  ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32'] as const,
);

export type FontName = typeof FONT_NAMES[number];

/** The font drawn when none is chosen: today's look, unchanged (spec Decision 4). */
export const DEFAULT_FONT: FontName = '3270';

/** x3270's own menu labels (x3270/fb-x3270:151-158). */
export const FONT_LABELS: Readonly<Record<FontName, string>> = Object.freeze({
  '3270': '3270 Font (14 point)',
  '3270gt8': '8-point Font',
  '3270-12': '12-point Font',
  '3270gt16': '16-point Font',
  '3270-20': '20-point Font',
  '3270gt24': '24-point Font',
  '3270gt32': '32-point Font',
});

/**
 * True for exactly the seven names. A membership test on the LIST, not `s in FONT_LABELS`: `in`
 * walks the prototype chain, so `'constructor'` and `'toString'` would pass as font names.
 */
export function isFontName(s: string): s is FontName {
  return (FONT_NAMES as readonly string[]).includes(s);
}

/**
 * Validate a font flag's value. Throws a plain `Error` naming the flag, all seven names and the
 * rejected value; each front end wraps it in its own usage error, so this module needs none of
 * theirs. Case-sensitive, as x3270's font names are: `3270GT8` is not a font.
 */
export function parseFontName(value: string, flag = '-efont'): FontName {
  if (isFontName(value)) return value;
  throw new Error(`${flag} takes one of ${FONT_NAMES.join(', ')}, not ${JSON.stringify(value)}`);
}
```

`Object.freeze(... as const)` keeps the contract's type exactly: the emitted declaration is
`export declare const FONT_NAMES: readonly ["3270", "3270gt8", "3270-12", "3270gt16", "3270-20", "3270gt24", "3270gt32"];`
and `parseFontName(value: string, flag?: string): FontName` (checked with this repo's `tsc` and
`tsconfig.base.json`).

- [ ] **Step 11: Export it from the package barrel**

In `packages/canvas/src/index.ts`, find:
```ts
export { parseBdf } from './bdf.js';
```
Replace with:
```ts
export { parseBdf } from './bdf.js';
// The ONE font list: names in x3270's menu order, x3270's labels, and the `-efont` value parser.
// Imports nothing, so it is safe in any graph; it is not in BROWSER_MODULES because no served page
// imports it (see `fonts.ts`).
export { FONT_NAMES, DEFAULT_FONT, FONT_LABELS, isFontName, parseFontName } from './fonts.js';
export type { FontName } from './fonts.js';
```

- [ ] **Step 12: Build, then run the fonts tests and the canvas package**

Run: `npm run build`
Expected: exits 0. (The barrel test and the `dist/fonts.js` test read the BUILT files, so they
cannot pass before this.)

Run: `npm run typecheck`
Expected: exits 0. It must run AFTER the build: `fonts.test.ts`'s `import('@tn3270/canvas')`
typechecks against `dist/index.d.ts`, and with a stale `dist/` it reports TS2339
`Property 'FONT_NAMES' does not exist`.

Run: `npm test -- packages/canvas/test/fonts.test.ts`
Expected: `Tests  13 passed (13)`.

Run: `npm test -- packages/canvas`
Expected: every file passes, including `module-cycles.test.ts` and `renderer-imports.test.ts`.

Run: `npm test -- packages/web/test/httpstatic.test.ts`
Expected: passes unchanged (the served module set did not change).

- [ ] **Step 13: Commit**

```bash
git add packages/canvas/src/fonts.ts packages/canvas/test/fonts.test.ts packages/canvas/src/index.ts
git commit -m "canvas: fonts.ts, the one list of emulator fonts

FONT_NAMES in x3270's menu order, x3270's own labels (fb-x3270:151-158),
DEFAULT_FONT 3270, isFontName and parseFontName for -efont. Import-free
and re-exported from the package barrel; not served to the browser,
because no page imports it.

Generated with AI

Co-Authored-By: SLAC AI"
```

- [ ] **Step 14: Control: each fonts test fails on the defect it targets**

Committed above. After each mutation run `npm run build` only where stated (the barrel and dist
tests read built output); restore with `git checkout -- <file>` and rebuild after the last one.

(a) Prototype membership. In `fonts.ts` replace the body of `isFontName` with
`return s in FONT_LABELS;`.
Run: `npm test -- packages/canvas/test/fonts.test.ts`
Expected: `rejects names inherited from Object.prototype` fails (`constructor`); the other
`isFontName` tests pass.

(b) Size order instead of menu order, and a retyped label. First restore
(`git checkout -- packages/canvas/src/fonts.ts`), then change the `FONT_NAMES` array to
`['3270gt8', '3270-12', '3270', '3270gt16', '3270-20', '3270gt24', '3270gt32']` and the `3270gt24`
label to `'24 point Font'`.
Run: `npm test -- packages/canvas/test/fonts.test.ts`
Expected: `is x3270's seven fonts in x3270's MENU order, 3270 first`,
`carries x3270's label for each font, character for character`, and both message tests
(`names -efont, ...`, `names the flag it is given instead, ...`) fail.

(c) A Node import. Restore with `git checkout -- packages/canvas/src/fonts.ts`, then add as the
first line of `fonts.ts`: `import { sep } from 'node:path'; export const SEP = sep;`
Run: `npm run build && npm test -- packages/canvas/test/fonts.test.ts`
Expected: `imports nothing, so any graph may include it, a browser page included` fails with
`fonts.js must import nothing: expected [ Array(1) ] to deeply equal []` (vitest 3.2.7 abbreviates
the nested array, so the import line itself is not printed).

(d) A missing barrel export. Restore `fonts.ts` (`git checkout -- packages/canvas/src/fonts.ts`),
then delete the two `fonts.js` export lines from `index.ts`.
Run: `npm run build && npm test -- packages/canvas/test/fonts.test.ts`
Expected: `re-exports the font list and its parser from @tn3270/canvas` fails with
`expected undefined to deeply equal [ '3270', ...` (the barrel builds fine: nothing imports the
font exports yet, which is exactly why only this test can notice).

(e) Freezing, the default, a valid name's return, and the error class. Restore `index.ts` and
`fonts.ts` (`git checkout -- packages/canvas/src/index.ts packages/canvas/src/fonts.ts`) and run
`npm run build` once, so `dist/` is the good build again. Then, WITHOUT a rebuild, make four edits
in `fonts.ts`: drop the `Object.freeze(` wrapper around `FONT_LABELS`'s object literal (keep the
literal, i.e. `= ({ ... });`), set `DEFAULT_FONT: FontName = '3270gt8'`, change
`if (isFontName(value)) return value;` to `if (isFontName(value)) return FONT_NAMES[0];`, and
change `throw new Error(` to `throw new TypeError(`.
Run: `npm test -- packages/canvas/test/fonts.test.ts`
Expected: `Tests  6 failed | 7 passed (13)` (the barrel and `dist/fonts.js` tests read the good
`dist/` and pass), failing exactly:
- `cannot be edited at run time` -- `expected false to be true`
- `is 3270, the font drawn today` -- `expected '3270gt8' to be '3270'`
- `returns a valid name unchanged` -- `expected '3270' to be '3270gt24'`
- `throws a plain Error, for each front end to wrap in its own usage error` --
  `expected [Function TypeError] to be [Function Error]`
- `names -efont, all seven fonts and the rejected value` and
  `names the flag it is given instead, and quotes an empty value visibly` --
  `expected a thrown error to be Error: ...`, because vitest 3.2.7's `toThrow(new Error(msg))`
  checks the class as well as the message. (Measured outside the repo on vitest 3.2.7.)

Restore: `git checkout -- packages/canvas/src/index.ts packages/canvas/src/fonts.ts`, then
`npm run build`, then `npm test -- packages/canvas/test/fonts.test.ts` gives `Tests  13 passed (13)`
and `git status --short` is empty.

- [ ] **Step 15: Full gate**

Run: `npm run build && npm run typecheck && npm test`
Expected: everything passes, with `Test Files  F+1 passed (F+1)` and `Tests  N+16 passed (N+16)`
against Step 1's BASELINE: one new file (`fonts.test.ts`; `bdf.test.ts` already existed) and 16
new tests, 3 in `bdf.test.ts` and 13 in `fonts.test.ts`. If the count is off, the per-file counts
name the file: `bdf.test.ts` must report 10 and `fonts.test.ts` 13. No existing test was edited: `descent` is a new field no caller constructs, and
the barrel only gained exports.

**Report back:** any place the repo disagreed with the facts above (line numbers, the
`BROWSER_MODULES` reasoning, the test counts), BASELINE (Step 1) and the Step 15 totals, and the control results (a)-(e) as observed.

---

### Task 2: fillGlyph

The pure rule by which a font without APL borrows `3270`'s glyphs (spec Decision 2, as restated by
Amendment 2026-12-01 item 1): EXACT when some whole k >= 1 gives `k*9 === width` and `k*14 <= height`,
placed on the destination's baseline; otherwise a nearest-neighbour STRETCH to the whole cell. This
task only creates the function and its tests. Task 4's bake calls it; nothing calls it yet.

**Independent of Tasks 1 and 3.** The tests read `packages/canvas/assets/3270.bdf` (already in the
repo) and write the six destination boxes inline, so they need neither Task 1's `BdfFont.descent`
nor Task 3's vendored BDFs. When Task 4 calls it, a Task-1 `BdfFont` (`width`, `height`, `descent`)
is structurally a `CellBox` and can be passed as `src`/`dst` directly.

**Files:**
- Create: `packages/canvas/src/fillGlyph.ts`
- Test: `packages/canvas/test/fillGlyph.test.ts` (create)
- Not modified: `packages/canvas/src/index.ts`. The bake imports the compiled module directly
  (`../dist/fillGlyph.js`, as it already imports `../dist/bdf.js` at `scripts/build-atlas.mjs:24`),
  and no other package needs it, so the barrel stays as it is. `packages/canvas/test/module-cycles.test.ts`
  sees one new edge (`fillGlyph.ts` -> `bdf.ts`, type-only) and no cycle.
- No existing test changes in this task.

**Facts the expectations were worked from** (re-check them before you start; the source beats this plan):
- `packages/canvas/assets/3270.bdf:5966-5986`: `STARTCHAR apl_rho`, `ENCODING 313`, `BBX 9 14 0 -3`,
  BITMAP rows `0000` x4, `1c00`, `2200`, `4100`, `4100`, `4100`, `6200`, `5c00`, `4000` x3. A 9-wide
  row is the top nine bits of the 16-bit hex (`bdf.ts` `normalize`), so `1c00` is `000111000`.
- `FONTBOUNDINGBOX` in suite3270-4.5 `x3270/`: `3270` 9 14 0 -3, `3270gt8` 5 8 0 -2, `3270-12`
  7 12 0 -2, `3270gt16` 9 16 0 -4, `3270-20` 10 20 0 -5, `3270gt24` 14 24 0 -6, `3270gt32`
  18 32 0 -8. The descent is minus the fourth number.
- Which rule each font gets: 9x16 (k = 1: 9 = 9, 14 <= 16) and 18x32 (k = 2: 18 = 18, 28 <= 32) are
  EXACT; 5x8 and 7x12 (no whole k), 10x20 (k = 1 fits the height but 9 != 10) and 14x24 (14/9 is not
  whole) STRETCH.
- Independent witness for the baseline formula, measured 2026-12-01 and not used by the tests:
  239 of x3270's own 312 `3270gt16` glyphs (CG 160 `A`, 128 `a` and 16 space among them) are
  exactly `3270`'s placed at top = (16 - 4) - (14 - 3) = 1.

- [ ] **Step 1: Write the failing test**

Create `packages/canvas/test/fillGlyph.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseBdf, type Glyph } from '../src/bdf.js';
import { fillGlyph, type CellBox } from '../src/fillGlyph.js';

/**
 * The APL fill rule against REAL glyphs from the vendored `3270.bdf`, into the cell boxes of
 * x3270's other six fonts. The boxes are written inline (each BDF's `FONTBOUNDINGBOX` width,
 * height and -y offset, read from suite3270-4.5 `x3270/*.bdf` on 2026-12-01), so this file does
 * not need the six BDFs vendored.
 *
 * EVERY EXPECTED BITMAP BELOW IS HAND-DECODED, never computed with the rule under test.
 * `apl_rho` is CG 313 (`3270.bdf`: `STARTCHAR apl_rho`, `ENCODING 313`, `BBX 9 14 0 -3`), whose
 * fourteen BITMAP rows are 0000 x4, 1c00, 2200, 4100, 4100, 4100, 6200, 5c00, 4000 x3. Nine
 * pixels wide, so the significant bits are the top nine of each 16-bit row.
 */
const font = parseBdf(readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', '3270.bdf'), 'utf8'));

const SRC: CellBox = { width: 9, height: 14, descent: 3 };        // 3270      9 14 0 -3
const GT8: CellBox = { width: 5, height: 8, descent: 2 };         // 3270gt8   5 8 0 -2
const P12: CellBox = { width: 7, height: 12, descent: 2 };        // 3270-12   7 12 0 -2
const GT16: CellBox = { width: 9, height: 16, descent: 4 };       // 3270gt16  9 16 0 -4
const P20: CellBox = { width: 10, height: 20, descent: 5 };       // 3270-20   10 20 0 -5
const GT24: CellBox = { width: 14, height: 24, descent: 6 };      // 3270gt24  14 24 0 -6
const GT32: CellBox = { width: 18, height: 32, descent: 8 };      // 3270gt32  18 32 0 -8

const APL_RHO = 313;
const rho = font.glyphs.get(APL_RHO)!;

/** Rows as '0'/'1' strings: a failure then prints a picture, not 400 indices. */
function pic(g: Glyph): string[] {
  return g.rows.map((r) => [...r].join(''));
}
function glyphOf(rows: readonly string[]): Glyph {
  return { rows: rows.map((s) => Uint8Array.from([...s].map(Number))) };
}

/** apl_rho, hand-decoded from its BITMAP rows. */
const RHO_9x14 = [
  '000000000', '000000000', '000000000', '000000000',
  '000111000',   // 1c00
  '001000100',   // 2200
  '010000010',   // 4100
  '010000010',   // 4100
  '010000010',   // 4100
  '011000100',   // 6200
  '010111000',   // 5c00
  '010000000',   // 4000
  '010000000',   // 4000
  '010000000',   // 4000
];

describe('fillGlyph: the source glyph', () => {
  it('is the apl_rho the expectations below were decoded from', () => {
    // If the vendored font or the parser changed, every case below would be testing something
    // else; this says so first.
    expect(font.width).toBe(9);
    expect(font.height).toBe(14);
    expect(pic(rho)).toEqual(RHO_9x14);
  });
});

describe('fillGlyph: EXACT, on the destination baseline', () => {
  it('copies a glyph into its own box unchanged', () => {
    // k = 1, top = (14 - 3) - (14 - 3) = 0.
    expect(pic(fillGlyph(rho, SRC, SRC))).toEqual(RHO_9x14);
  });

  it('places apl_rho in 3270gt16 (9x16, descent 4) at k = 1, one row down', () => {
    // top = (16 - 4) - 1 * (14 - 3) = 12 - 11 = 1. Rows 1..14 are the source rows 0..13; rows 0
    // and 15 are empty, so the ink (source rows 4..13) occupies rows 5..14, and the source's
    // three descender rows (11..13) land on rows 12..14 -- exactly 3270gt16's baseline at 12.
    // MEASURED WITNESS, not used by the test: 239 of 3270gt16's own 312 glyphs (A, a and space
    // among them) are exactly 3270's at this offset, so x3270's 16-point face IS this placement.
    const out = pic(fillGlyph(rho, SRC, GT16));
    expect(out).toEqual([
      '000000000',   // 0: empty
      '000000000',   // 1: src 0
      '000000000',   // 2: src 1
      '000000000',   // 3: src 2
      '000000000',   // 4: src 3
      '000111000',   // 5: src 4
      '001000100',   // 6: src 5
      '010000010',   // 7: src 6
      '010000010',   // 8: src 7
      '010000010',   // 9: src 8
      '011000100',   // 10: src 9
      '010111000',   // 11: src 10
      '010000000',   // 12: src 11
      '010000000',   // 13: src 12
      '010000000',   // 14: src 13
      '000000000',   // 15: empty
    ]);
    expect(out.findIndex((r) => r.includes('1'))).toBe(5);
    expect(out.findLastIndex((r) => r.includes('1'))).toBe(14);
  });

  it('scales apl_rho 2x into 3270gt32 (18x32, descent 8), two rows down', () => {
    // k = 2 (2 * 9 = 18, 2 * 14 = 28 <= 32). top = (32 - 8) - 2 * (14 - 3) = 24 - 22 = 2.
    // Rows 0, 1, 30, 31 are empty; each source row becomes two rows of doubled pixels, so the
    // ink (source rows 4..13) occupies rows 2 + 8 = 10 .. 2 + 27 = 29.
    const out = pic(fillGlyph(rho, SRC, GT32));
    const z = '000000000000000000';
    expect(out).toEqual([
      z, z,                                              // 0-1: empty
      z, z, z, z, z, z, z, z,                            // 2-9: src 0-3
      '000000111111000000', '000000111111000000',        // 10-11: src 4 (1c00)
      '000011000000110000', '000011000000110000',        // 12-13: src 5 (2200)
      '001100000000001100', '001100000000001100',        // 14-15: src 6 (4100)
      '001100000000001100', '001100000000001100',        // 16-17: src 7
      '001100000000001100', '001100000000001100',        // 18-19: src 8
      '001111000000110000', '001111000000110000',        // 20-21: src 9 (6200)
      '001100111111000000', '001100111111000000',        // 22-23: src 10 (5c00)
      '001100000000000000', '001100000000000000',        // 24-25: src 11 (4000)
      '001100000000000000', '001100000000000000',        // 26-27: src 12
      '001100000000000000', '001100000000000000',        // 28-29: src 13
      z, z,                                              // 30-31: empty
    ]);
    expect(out.findIndex((r) => r.includes('1'))).toBe(10);
    expect(out.findLastIndex((r) => r.includes('1'))).toBe(29);
  });

  it('clamps a baseline that would push the glyph out of the bottom of the cell', () => {
    // 9x15, descent 0: wanted top = (15 - 0) - (14 - 3) = 4, but only 15 - 14 = 1 row is free.
    const out = pic(fillGlyph(rho, SRC, { width: 9, height: 15, descent: 0 }));
    expect(out).toEqual(['000000000', ...RHO_9x14]);
  });

  it('clamps a baseline that would push the glyph out of the top of the cell', () => {
    // 9x15, descent 5: wanted top = (15 - 5) - (14 - 3) = -1, clamped to 0.
    const out = pic(fillGlyph(rho, SRC, { width: 9, height: 15, descent: 5 }));
    expect(out).toEqual([...RHO_9x14, '000000000']);
  });
});

describe('fillGlyph: STRETCH to the whole cell', () => {
  it('stretches a 3x3 diagonal into 14x24 by nearest neighbour, rounding DOWN', () => {
    // Synthetic, so every output pixel is worked by hand. Columns: floor(x * 3 / 14) is 0 for
    // x 0..4 (4*3 = 12 < 14, 5*3 = 15), 1 for x 5..9 (9*3 = 27 < 28, 10*3 = 30), 2 for x 10..13.
    // Rows: floor(y * 3 / 24) = floor(y / 8). No whole k makes 3k = 14, so this is a stretch.
    // Rounding to NEAREST instead of down would sample source column 1 already at x = 3
    // (round(9 / 14) = 1), so row 0 would read 11100..., not 11111...; this catches that.
    const diag = glyphOf(['100', '010', '001']);
    const out = pic(fillGlyph(diag, { width: 3, height: 3, descent: 0 }, GT24));
    const a = '11111000000000';
    const b = '00000111110000';
    const c = '00000000001111';
    expect(out).toEqual([a, a, a, a, a, a, a, a, b, b, b, b, b, b, b, b, c, c, c, c, c, c, c, c]);
  });

  it('stretches apl_rho into 3270gt24 (14x24): 9 columns do not fill 14, though 14 rows fit 24', () => {
    // Columns: floor(x * 9 / 14) = 0 0 1 1 2 3 3 4 5 5 6 7 7 8 for x = 0..13.
    // Rows:    floor(y * 14 / 24) = 0 0 1 1 2 2 3 4 4 5 5 6 7 7 8 8 9 9 10 11 11 12 12 13.
    // So rows 0..6 sample the four empty source rows and row 7 is the first with ink.
    const z = '00000000000000';
    const s4 = '00000111110000';    // src x 3,4,5 -> out x 5..9
    const s5 = '00001000001000';    // src x 2,6   -> out x 4, 10
    const s6 = '00110000000110';    // src x 1,7   -> out x 2,3, 11,12
    const s9 = '00111000001000';    // src x 1,2,6 -> out x 2,3,4, 10
    const s10 = '00110111110000';   // src x 1,3,4,5 -> out x 2,3, 5..9
    const s11 = '00110000000000';   // src x 1     -> out x 2,3
    expect(pic(fillGlyph(rho, SRC, GT24))).toEqual([
      z, z, z, z, z, z, z,          // 0-6: src 0,0,1,1,2,2,3
      s4, s4,                       // 7-8: src 4
      s5, s5,                       // 9-10: src 5
      s6,                           // 11: src 6
      s6, s6,                       // 12-13: src 7
      s6, s6,                       // 14-15: src 8
      s9, s9,                       // 16-17: src 9
      s10,                          // 18: src 10
      s11, s11,                     // 19-20: src 11
      s11, s11,                     // 21-22: src 12
      s11,                          // 23: src 13
    ]);
  });

  it('stretches apl_rho into 3270-20 (10x20) although k = 1 fits its height: 9 != 10', () => {
    // The case that separates the WIDTH rule from a height rule: 14 <= 20, so a height test
    // would place the glyph unscaled with an empty column 9. The width rule stretches.
    // Columns: floor(x * 9 / 10) = 0 0 1 2 3 4 5 6 7 8 for x = 0..9.
    // Rows:    floor(y * 14 / 20) = 0 0 1 2 2 3 4 4 5 6 7 7 8 9 9 10 11 11 12 13.
    const z = '0000000000';
    const s4 = '0000111000';    // src x 3,4,5 -> out x 4,5,6
    const s5 = '0001000100';    // src x 2,6   -> out x 3, 7
    const s6 = '0010000010';    // src x 1,7   -> out x 2, 8
    const s9 = '0011000100';    // src x 1,2,6 -> out x 2,3, 7
    const s10 = '0010111000';   // src x 1,3,4,5 -> out x 2, 4,5,6
    const s11 = '0010000000';   // src x 1     -> out x 2
    expect(pic(fillGlyph(rho, SRC, P20))).toEqual([
      z, z, z, z, z, z,             // 0-5: src 0,0,1,2,2,3
      s4, s4,                       // 6-7: src 4
      s5,                           // 8: src 5
      s6,                           // 9: src 6
      s6, s6,                       // 10-11: src 7
      s6,                           // 12: src 8
      s9, s9,                       // 13-14: src 9
      s10,                          // 15: src 10
      s11, s11,                     // 16-17: src 11
      s11,                          // 18: src 12
      s11,                          // 19: src 13
    ]);
  });

  it('stretches apl_rho into 3270gt8 (5x8): no whole k, the cell is narrower than the glyph', () => {
    // Columns: floor(x * 9 / 5) = 0 1 3 5 7.  Rows: floor(y * 14 / 8) = 0 1 3 5 7 8 10 12.
    // Source rows 0, 1, 3 are empty; row 5 (x 2,6) has no ink in columns 0,1,3,5,7.
    expect(pic(fillGlyph(rho, SRC, GT8))).toEqual([
      '00000',   // src 0
      '00000',   // src 1
      '00000',   // src 3
      '00000',   // src 5: x 2,6 not sampled
      '01001',   // src 7: x 1 -> 1, x 7 -> 4
      '01001',   // src 8
      '01110',   // src 10: x 1 -> 1, x 3 -> 2, x 5 -> 3
      '01000',   // src 12: x 1 -> 1
    ]);
  });

  it('stretches apl_rho into 3270-12 (7x12): no whole k', () => {
    // Columns: floor(x * 9 / 7) = 0 1 2 3 5 6 7.
    // Rows:    floor(y * 14 / 12) = 0 1 2 3 4 5 7 8 9 10 11 12 (source row 6 is skipped).
    expect(pic(fillGlyph(rho, SRC, P12))).toEqual([
      '0000000',   // src 0
      '0000000',   // src 1
      '0000000',   // src 2
      '0000000',   // src 3
      '0001100',   // src 4: x 3 -> 3, x 5 -> 4 (x 4 not sampled)
      '0010010',   // src 5: x 2 -> 2, x 6 -> 5
      '0100001',   // src 7: x 1 -> 1, x 7 -> 6
      '0100001',   // src 8
      '0110010',   // src 9: x 1,2 -> 1,2, x 6 -> 5
      '0101100',   // src 10: x 1 -> 1, x 3 -> 3, x 5 -> 4
      '0100000',   // src 11
      '0100000',   // src 12
    ]);
  });
});

describe('fillGlyph: the height half of the EXACT condition', () => {
  it('stretches when k*9 fills the width but k*14 does not fit the height (9x12)', () => {
    // k = 1 gives 9 === 9 but 14 > 12, so this is NOT exact. Columns are the identity
    // (floor(x * 9 / 9) = x); rows floor(y * 14 / 12) = 0 1 2 3 4 5 7 8 9 10 11 12: source rows
    // 6 and 13 are dropped. A width-only test would place the 14 rows at top = -2 and lose
    // source rows 0 and 1 instead.
    expect(pic(fillGlyph(rho, SRC, { width: 9, height: 12, descent: 2 }))).toEqual([
      RHO_9x14[0], RHO_9x14[1], RHO_9x14[2], RHO_9x14[3], RHO_9x14[4], RHO_9x14[5],
      RHO_9x14[7], RHO_9x14[8], RHO_9x14[9], RHO_9x14[10], RHO_9x14[11], RHO_9x14[12],
    ]);
  });
});

describe('fillGlyph: shape', () => {
  it('returns the destination cell size for every 3270 glyph into every other font', () => {
    // The bake writes each result into a fixed-stride atlas column, so a short row or a missing
    // row would shift every later pixel of that column rather than fail.
    const boxes = [GT8, P12, GT16, P20, GT24, GT32];
    for (const dst of boxes) {
      for (const [code, g] of font.glyphs) {
        const out = fillGlyph(g, SRC, dst);
        expect(out.rows.length, `CG ${code} into ${dst.width}x${dst.height}`).toBe(dst.height);
        for (const r of out.rows) expect(r.length, `CG ${code} into ${dst.width}x${dst.height}`).toBe(dst.width);
      }
    }
  });

  it('refuses a glyph that is not the source cell size', () => {
    // A 3270gt16 glyph passed with 3270's box would otherwise be sampled short, silently.
    const short = glyphOf(RHO_9x14.slice(0, 13));
    expect(() => fillGlyph(short, SRC, GT16)).toThrow('fillGlyph: the glyph is not 9x14, the source cell');
    const narrow = glyphOf(RHO_9x14.map((r) => r.slice(0, 8)));
    expect(() => fillGlyph(narrow, SRC, GT16)).toThrow('fillGlyph: the glyph is not 9x14, the source cell');
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npm test -- packages/canvas/test/fillGlyph.test.ts`

Expected: the file fails to load, no test runs:

```
 FAIL  packages/canvas/test/fillGlyph.test.ts [ packages/canvas/test/fillGlyph.test.ts ]
Error: Cannot find module '../src/fillGlyph.js' imported from '.../packages/canvas/test/fillGlyph.test.ts'
 Test Files  1 failed (1)
      Tests  no tests
```

- [ ] **Step 3: Implement `fillGlyph`**

Create `packages/canvas/src/fillGlyph.ts`:

```ts
/**
 * Fit a glyph from one font's cell into another's: how a font without APL borrows `3270`'s.
 *
 * WHY THIS EXISTS. Only `3270.bdf` has APL and pages 1-2 (431 codes); the other six x3270 fonts
 * have 312 or 314 and lack the rest. x3270 draws those codes in such a font through
 * `apl_display_char` (x3270/screen.c:1440), which for an 8-bit font calls `apl_to_ldisplay`
 * (screen.c:2586): a line-drawing approximation or a SPACE. We borrow
 * `3270`'s own glyph instead, at bake time, so every atlas carries the same 431 codes and the
 * renderer needs no per-font logic. The bake (`scripts/build-atlas.mjs`) calls this for each
 * code a font lacks.
 *
 * THE RULE (spec 2026-11-30, Amendment 2026-12-01 item 1), chosen after a rendered comparison:
 *
 * - EXACT when some whole k >= 1 gives `k * src.width === dst.width` AND
 *   `k * src.height <= dst.height`. The glyph is scaled by k and placed so its baseline lands on
 *   the destination's: `top = (dst.height - dst.descent) - k * (src.height - src.descent)`,
 *   clamped into the cell. Of x3270's fonts that is `3270gt16` (9x16, k = 1) and `3270gt32`
 *   (18x32, k = 2): byte-identical APL, on the line.
 * - Otherwise a nearest-neighbour STRETCH to the whole cell:
 *   `out[y][x] = rows[floor(y * src.height / dst.height)][floor(x * src.width / dst.width)]`.
 *   That is `3270gt8` (5x8), `3270-12` (7x12), `3270-20` (10x20) and `3270gt24` (14x24).
 *
 * THE CONDITION IS ON WIDTH, NOT HEIGHT, and that is the point of it. 14 rows fit in 20 and in 24
 * too, but 9 columns do not fill 10 or 14: a height-only test would draw APL in `3270-20` and
 * `3270gt24` as a narrow glyph with an empty stripe down its right side, which the comparison
 * rejected. `fillGlyph.test.ts`'s 10x20 and 14x24 cases pin that; its 9x12 case pins the height
 * half (9 fills 9, but 14 rows do not fit 12, so that cell stretches).
 *
 * Pure, and free of `node:` imports: the bake imports the compiled `dist/fillGlyph.js` directly.
 */
import type { Glyph } from './bdf.js';

/** A font's cell: `width` x `height` pixels, `descent` of them below the baseline. */
export interface CellBox { readonly width: number; readonly height: number; readonly descent: number }

/**
 * EXACT when some whole k >= 1 gives k*src.width === dst.width and k*src.height <= dst.height:
 * scale k, placed so the source baseline lands on the destination baseline
 * (top = (dst.height - dst.descent) - k*(src.height - src.descent), clamped into the cell);
 * otherwise nearest-neighbour STRETCH to the whole cell:
 * out[y][x] = glyph.rows[floor(y*src.height/dst.height)][floor(x*src.width/dst.width)].
 *
 * Throws when the glyph's rows are not `src.height` rows of `src.width`: a glyph from the wrong
 * font would otherwise be sampled out of range and come out as silent blanks.
 */
export function fillGlyph(glyph: Glyph, src: CellBox, dst: CellBox): Glyph {
  if (glyph.rows.length !== src.height || glyph.rows.some((r) => r.length !== src.width)) {
    throw new Error(`fillGlyph: the glyph is not ${src.width}x${src.height}, the source cell`);
  }
  const k = exactScale(src, dst);
  return k === undefined ? stretch(glyph, src, dst) : place(glyph, src, dst, k);
}

/** The whole k with k*src.width === dst.width and k*src.height <= dst.height, if there is one. */
function exactScale(src: CellBox, dst: CellBox): number | undefined {
  if (dst.width % src.width !== 0) return undefined;
  const k = dst.width / src.width;
  return k >= 1 && k * src.height <= dst.height ? k : undefined;
}

function blank(dst: CellBox): Uint8Array[] {
  return Array.from({ length: dst.height }, () => new Uint8Array(dst.width));
}

function place(glyph: Glyph, src: CellBox, dst: CellBox, k: number): Glyph {
  const rows = blank(dst);
  const tall = k * src.height;
  const wanted = (dst.height - dst.descent) - k * (src.height - src.descent);
  const top = Math.min(Math.max(wanted, 0), dst.height - tall);
  // No range guards, on purpose: exactScale guarantees k*src.width === dst.width and
  // tall <= dst.height, so top + y is always a row of the cell. If that precondition is ever
  // broken, rows[top + y] is undefined and the write throws, rather than cropping silently.
  for (let y = 0; y < tall; y++) {
    const out = rows[top + y]!;
    const from = glyph.rows[Math.floor(y / k)]!;
    for (let x = 0; x < dst.width; x++) out[x] = from[Math.floor(x / k)]!;
  }
  return { rows };
}

function stretch(glyph: Glyph, src: CellBox, dst: CellBox): Glyph {
  const rows = blank(dst);
  for (let y = 0; y < dst.height; y++) {
    const from = glyph.rows[Math.floor((y * src.height) / dst.height)]!;
    const out = rows[y]!;
    for (let x = 0; x < dst.width; x++) out[x] = from[Math.floor((x * src.width) / dst.width)]!;
  }
  return { rows };
}
```

- [ ] **Step 4: Build, typecheck the test, run it**

Run, from the repository root:

```
npm run build
npx tsc -p packages/canvas/tsconfig.test.json
npm test -- packages/canvas/test/fillGlyph.test.ts
```

Expected: the build exits 0 and `packages/canvas/dist/fillGlyph.js` exists (the canvas build is
`tsc --build && node scripts/build-atlas.mjs`, and `tsconfig.json` includes `src/**/*.ts`); the
`tsc -p` prints nothing and exits 0 (vitest does not typecheck, and the test uses
`findLastIndex`, which needs the ES2023 lib the canvas tsconfig already has); then:

```
 ✓ packages/canvas/test/fillGlyph.test.ts (14 tests)
 Test Files  1 passed (1)
      Tests  14 passed (14)
```

Then the rest of the package, to see the new module did not trip the cycle walker:
`npm test -- packages/canvas`. Expected: every file passes, the same count as before this task
plus 14: 267 -> 281 after Task 1, which adds 16 canvas tests (251 at 37b3d22).

- [ ] **Step 5: Commit**

```
git add packages/canvas/src/fillGlyph.ts packages/canvas/test/fillGlyph.test.ts
git commit -m "canvas: fillGlyph, the rule a font without APL borrows 3270's glyphs by

Exact (scale k, on the destination baseline) when k*9 fills the cell's
width and k*14 fits its height, as in 3270gt16 (k=1) and 3270gt32 (k=2);
otherwise a nearest-neighbour stretch to the whole cell. Pure, and not
yet called: the atlas bake uses it in a later task.

Generated with AI

Co-Authored-By: SLAC AI"
```

Expected: `git status --short packages/canvas` prints nothing afterwards (scoped: elsewhere in
the tree an untracked plan file may show; `dist/` and `*.tsbuildinfo` are gitignored). The
controls below revert with
`git checkout`, which is safe only because this commit exists.

- [ ] **Step 6: Control A -- a HEIGHT-based exact rule must fail the 10x20 and 14x24 cases**

In `packages/canvas/src/fillGlyph.ts`, function `exactScale`, replace

```ts
  if (dst.width % src.width !== 0) return undefined;
  const k = dst.width / src.width;
  return k >= 1 && k * src.height <= dst.height ? k : undefined;
```

with

```ts
  const k = Math.floor(dst.height / src.height);
  return k >= 1 ? k : undefined;
```

Run: `npm test -- packages/canvas/test/fillGlyph.test.ts`

Expected: `Tests  3 failed | 11 passed (14)`, the three failures being exactly

```
× fillGlyph: STRETCH to the whole cell > stretches a 3x3 diagonal into 14x24 by nearest neighbour, rounding DOWN
× fillGlyph: STRETCH to the whole cell > stretches apl_rho into 3270gt24 (14x24): 9 columns do not fill 14, though 14 rows fit 24
× fillGlyph: STRETCH to the whole cell > stretches apl_rho into 3270-20 (10x20) although k = 1 fits its height: 9 != 10
```

The 9x16 and 18x32 cases still pass (a height rule picks k = 1 and k = 2 for them too), and 5x8
still stretches (k = 0), as does 9x12 (k = 0): only the width condition separates 10x20 and
14x24, and those are the tests that say so. Restore: `git checkout -- packages/canvas/src/fillGlyph.ts`,
then `git status --short packages/canvas` prints nothing.

- [ ] **Step 7: Control B -- ignoring the baseline must fail the 9x16 and 18x32 cases**

In `place`, replace

```ts
  const wanted = (dst.height - dst.descent) - k * (src.height - src.descent);
```

with

```ts
  const wanted = 0;
```

Run: `npm test -- packages/canvas/test/fillGlyph.test.ts`

Expected: `Tests  3 failed | 11 passed (14)`:

```
× fillGlyph: EXACT, on the destination baseline > places apl_rho in 3270gt16 (9x16, descent 4) at k = 1, one row down
× fillGlyph: EXACT, on the destination baseline > scales apl_rho 2x into 3270gt32 (18x32, descent 8), two rows down
× fillGlyph: EXACT, on the destination baseline > clamps a baseline that would push the glyph out of the bottom of the cell
```

("copies a glyph into its own box unchanged" and the top-clamp case still pass: their right answer
IS top 0.) Restore: `git checkout -- packages/canvas/src/fillGlyph.ts`.

- [ ] **Step 8: Control C -- dropping the clamp must fail both clamp cases**

In `place`, replace

```ts
  const top = Math.min(Math.max(wanted, 0), dst.height - tall);
```

with

```ts
  const top = wanted;
```

Run: `npm test -- packages/canvas/test/fillGlyph.test.ts`

Expected: `Tests  2 failed | 12 passed (14)`:

```
× fillGlyph: EXACT, on the destination baseline > clamps a baseline that would push the glyph out of the bottom of the cell
× fillGlyph: EXACT, on the destination baseline > clamps a baseline that would push the glyph out of the top of the cell
```

No real x3270 font needs the clamp (every exact case lands inside its cell), so only these two
synthetic boxes can see it. Both fail by a `TypeError: Cannot set properties of undefined`
(top 4 runs off the bottom, top -1 off the top), which is `place` refusing to crop. Restore: `git checkout -- packages/canvas/src/fillGlyph.ts`.

- [ ] **Step 9: Control D -- rounding to nearest instead of down must fail every stretch case**

In `stretch`, replace

```ts
    for (let x = 0; x < dst.width; x++) out[x] = from[Math.floor((x * src.width) / dst.width)]!;
```

with

```ts
    for (let x = 0; x < dst.width; x++) out[x] = from[Math.round((x * src.width) / dst.width)]!;
```

Run: `npm test -- packages/canvas/test/fillGlyph.test.ts`

Expected: `Tests  5 failed | 9 passed (14)`, the five tests under `fillGlyph: STRETCH to the whole cell`
(14x24 diagonal, 3270gt24, 3270-20, 3270gt8, 3270-12). The 9x12 case still passes: its columns
are the identity (x * 9 / 9 = x), where rounding and flooring agree. Restore:
`git checkout -- packages/canvas/src/fillGlyph.ts`, then
`npm test -- packages/canvas/test/fillGlyph.test.ts` gives `Tests  14 passed (14)` again and
`git status --short packages/canvas` prints nothing.

- [ ] **Step 10: Control E -- dropping the height half of the EXACT condition must fail the 9x12 case**

In `exactScale`, replace

```ts
  return k >= 1 && k * src.height <= dst.height ? k : undefined;
```

with

```ts
  return k >= 1 ? k : undefined;
```

Run: `npm test -- packages/canvas/test/fillGlyph.test.ts`

Expected: `Tests  1 failed | 13 passed (14)`:

```
× fillGlyph: the height half of the EXACT condition > stretches when k*9 fills the width but k*14 does not fit the height (9x12)
```

(It fails by a `TypeError`: the 14 rows clamp to top = -2 and `place` refuses to write outside
the cell.) Every real x3270 box that passes the width test also fits the height, so only this
synthetic box can see the height half. Restore: `git checkout -- packages/canvas/src/fillGlyph.ts`,
then `npm test -- packages/canvas/test/fillGlyph.test.ts` gives `Tests  14 passed (14)` and
`git status --short packages/canvas` prints nothing.

**Report for this task:** the commit hash; the five controls' failing-test lists as observed (if a
control fails a different set than stated, say which and why before going on); any place the repo
disagreed with the facts above.

---

### Task 3: Vendor the six BDFs and every font notice into the licence file

This task puts x3270's six other fonts into `packages/canvas/assets/`, byte for byte, and puts every
font's own notice into `packages/canvas/assets/LICENSE-3270-font.txt`, verbatim, with a test that
reads each BDF's header and checks the licence file against it. It does NOT make the licence ship
(the bake copying it into `dist/`, the GUI bundle copying it into `app/`, `bundleVerify` and the
canvas pack check): that is Task 4, which needs this file. Nothing here changes code under `src/`.

**Prerequisite:** Task 1 is committed (`packages/canvas/src/fonts.ts` exports `FONT_NAMES`); the
new test imports it, so the list of vendored files cannot drift from the one font list.

**Facts this task rests on, measured 2026-12-01 at `37b3d22` (re-check before starting):**

- suite3270-4.5's `x3270/` is at `~/src/suite3270-4.5/x3270/`. Our `assets/3270.bdf` is
  byte-identical to `x3270/3270.bdf` (`cmp` silent).
- `.gitattributes` has `*.bdf -text`, so git never rewrites a BDF's bytes
  (`git check-attr text -- packages/canvas/assets/3270.bdf` prints `text: unset`). The new files
  inherit it. The licence file is text, `eol=lf`.
- Sizes and SHA-256 of the seven x3270 files (`wc -c`, `sha256sum`):

  | file | bytes | sha256 |
  |---|---|---|
  | `3270.bdf` | 69094 | `3d71ea77ade51a7d2d6de326bd98fd14724b0e0086ecc0bd2d5083483d34838b` |
  | `3270gt8.bdf` | 35833 | `14f3d21afdeca1a48e047060a38d8e1ee16098ecbe5820aa25e4db03c10925ac` |
  | `3270-12.bdf` | 38186 | `d92cef9400da036d016891427cd3c5ed597e2932c01d0cd08a20f69e0baf2a8e` |
  | `3270gt16.bdf` | 53624 | `1056c03071264d6227ae2c1d3d2df6fb8ff1b60e74d76eefb2fb239a22ea1097` |
  | `3270-20.bdf` | 61495 | `758dabfccbc2160d2a5c7d2919464c438a775c4f485c8d2d5e9997122824c756` |
  | `3270gt24.bdf` | 66738 | `230bdb708ea42787e7d5366865bddfe0d2e998323e63e0d6be03730dc122b14f` |
  | `3270gt32.bdf` | 99186 | `36838996de795833a1e9f0ab3bdb75c241841db8c59e2a1c5c06f3300e7fd237` |

- **Every notice, read from each BDF's header COMMENT lines** (all header COMMENTs come before the
  `FONT` line; none occurs later in any of the seven files). Each notice runs from the first
  `COMMENT "Copyright` line to the last header COMMENT:
  - `3270.bdf` lines 9-41 (33 lines): Paul Mattes 1993-2009, Jeff Sparkes 1990, GTRC 1989, BSD-3.
    The current `LICENSE-3270-font.txt` is exactly these 33 lines and nothing else.
  - `3270gt8.bdf` and `3270gt24.bdf` lines 9-40 (32 lines): Paul Mattes **1994**-2009, GTRC
    **1989**, BSD-3. The two blocks are identical (`diff` silent).
  - `3270gt16.bdf` and `3270gt32.bdf` lines 9-40 (32 lines): Paul Mattes **1993**-2009, GTRC
    **1990**, BSD-3. Identical to each other; they differ from gt8/gt24 in those two years only.
  - `3270-12.bdf` lines 9-19 (11 lines): `Copyright 1993-2008 by Paul Mattes.` and a
    permission-style notice (NOT BSD-3), whose lines 10-14 start with ONE space.
  - `3270-20.bdf` lines 9-62 (54 lines): Paul Mattes 1995-2009 (single-author BSD-3), then the
    unquoted line `COMMENT $XConsortium: 10x20.bdf,v 1.12 92/04/02 14:25:55 gildea Exp $` (39), a
    quoted `$NCDId` line (40), and NCD's notice (42-62). It is the only file with a `COPYRIGHT`
    property: line 83, `COPYRIGHT "Copyright 1989-1991 Network Computing Devices, Inc."`.
  - The other six files have no `COPYRIGHT` property and no `NOTICE` property.
- **What mentions the vendored assets today:** README.md *License* (lines 1757-1770) lists only the
  five x3270 fixture traces as third-party files, not the font; `packages/canvas/src/cg.ts:34`
  points at `assets/LICENSE-3270-font.txt` (still right after this task, left alone);
  `packages/canvas/src/assets.ts:16` and `scripts/build-atlas.mjs:2,27` name `assets/3270.bdf`
  (Task 4 rewrites both); README lines 135, 188, 276, 301, `packages/gui/README.md:4` and
  `packages/gui/package.json:4` describe the one font as a feature, and
  `docs/parity/checklist.yaml:776,786` say "one built-in font" (Task 14 rewrites the feature prose
  and the parity rows; `parity.md` is rendered from `checklist.yaml`). No test lists
  the files in `assets/`, and canvas's `files` is `["dist", "README.md"]`, so the BDFs (build
  inputs) do not ship and the npm tarball does not change in this task.

**Files:**
- Create: `packages/canvas/assets/3270gt8.bdf`, `3270-12.bdf`, `3270gt16.bdf`, `3270-20.bdf`,
  `3270gt24.bdf`, `3270gt32.bdf` (copies of `~/src/suite3270-4.5/x3270/<same name>`)
- Modify: `packages/canvas/assets/LICENSE-3270-font.txt` (whole file, 33 lines today, 188 after)
- Modify: `README.md` *License* section, lines 1761-1770
- Test: `packages/canvas/test/fontLicence.test.ts` (create)

Existing tests: none change. No existing test reads `LICENSE-3270-font.txt` or lists `assets/`;
`bdf.test.ts` and `cg.test.ts` read `assets/3270.bdf`, which this task does not touch.

- [ ] **Step 1: Check the start state and record the suite's count**

```bash
cd ~/git/tn3270
git status --short   # expect: nothing (or only an untracked docs/superpowers/plans/ file; nothing under packages/ or README.md)
test -f packages/canvas/src/fonts.ts && echo fonts-ok  # expect: fonts-ok (Task 1)
ls ~/src/suite3270-4.5/x3270/3270gt8.bdf             # expect: the path (no error)
npm run build && npm test 2>&1 | rg '^\s+Tests '
```

Write down the `Tests` line (passed / skipped counts). Step 8 compares against it.

- [ ] **Step 2: Write the failing test**

Create `packages/canvas/test/fontLicence.test.ts`:

```ts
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
```

Why each part is there:
- The pinned sizes and hashes run everywhere, CI included, and catch a font changed, truncated or
  CRLF-converted after vendoring. The numbers come from the table above, not from the code.
- The comparison against the x3270 copies runs only where `~/src/suite3270-4.5/x3270` (or
  `$SUITE3270_X3270`) exists. **CI has no suite3270 checkout, so those seven tests are SKIPPED
  there** (`describe.skipIf`), and the hashes carry the check.
- `notice()` is pinned by `NOTICE_LINES` (hand counts from the line ranges above), so a parser
  that returned a short block cannot make a short licence pass.
- "finds the one COPYRIGHT property" keeps the property test from passing vacuously.
- The heading tests make deduplication honest: the line above each notice must name its file,
  and the headings together name the seven files exactly once each.

- [ ] **Step 3: Run it and see it fail**

```bash
npm test -- packages/canvas/test/fontLicence.test.ts 2>&1 | rg '^\s+(Tests|×)'
npm test -- packages/canvas/test/fontLicence.test.ts 2>&1 | rg -m3 ENOENT
```

Expected: the first command ends with `Tests  33 failed | 5 passed (38)`; the second prints
three `ENOENT` lines. The five that pass are the `FONT_NAMES` check and the
four `3270.bdf` rows that need no new file (its hash, its x3270 comparison, its COPYRIGHT
properties, its Copyright COMMENT lines). The six new files fail with
`ENOENT: no such file or directory, open '.../packages/canvas/assets/3270gt8.bdf'` (and so on) in
the hash, x3270, property and comment rows; "finds the one COPYRIGHT property" fails (ENOENT on the
first missing file); all seven "whole notice" rows fail, `3270.bdf`'s included, because today's
licence has its notice but no heading line above it (`the line above 3270.bdf's notice: expected []
to include '3270.bdf'`); and "names every vendored BDF in exactly one heading" fails
with `[]` against the seven names.

(On a machine without suite3270: `Tests  27 failed | 4 passed | 7 skipped (38)`.)

- [ ] **Step 4: Vendor the six fonts, byte for byte**

```bash
cd ~/git/tn3270
for f in 3270gt8 3270-12 3270gt16 3270-20 3270gt24 3270gt32; do
  cp ~/src/suite3270-4.5/x3270/$f.bdf packages/canvas/assets/$f.bdf
done
for f in 3270 3270gt8 3270-12 3270gt16 3270-20 3270gt24 3270gt32; do
  cmp ~/src/suite3270-4.5/x3270/$f.bdf packages/canvas/assets/$f.bdf || echo "DIFFERS: $f"
done
git check-attr text -- packages/canvas/assets/3270gt8.bdf packages/canvas/assets/3270gt32.bdf
```

Expected: the `cmp` loop prints nothing; `check-attr` prints
`packages/canvas/assets/3270gt8.bdf: text: unset` and the same for `3270gt32.bdf`. Use `cp`, not
an editor or a `cat >` that could re-encode.

- [ ] **Step 5: Run the test: only the licence rows fail now**

```bash
npm test -- packages/canvas/test/fontLicence.test.ts 2>&1 | rg '^\s+(Tests|×)'
```

Expected: `Tests  15 failed | 23 passed (38)`. The 15 failures, all under `LICENSE-3270-font.txt`:
the COPYRIGHT-property row for `3270-20.bdf` (the NCD line is not in the file); the
Copyright-COMMENT rows for the six new files; the seven "whole notice" rows; and "names every
vendored BDF in exactly one heading". All 14 hash and x3270 rows pass.
(Without suite3270: `Tests  15 failed | 16 passed | 7 skipped (38)`.)

- [ ] **Step 6: Write the licence file**

Replace the WHOLE of `packages/canvas/assets/LICENSE-3270-font.txt` (today: the 33 lines of
`3270.bdf`'s notice, starting `Copyright (c) 1993-2009, Paul Mattes.`) with the text below. The
notice blocks are the BDFs' COMMENT strings with the `COMMENT "` prefix and closing `"` removed,
nothing else changed: keep the leading spaces (one space on `3270-12`'s permission lines, four or
six on the BSD bullets), the two spaces after `permission.` and `PURPOSE.`, the ``` ``as ``` /
`is''` quotes, and the empty lines (a `COMMENT ""` is an empty line). Headings are
`==== <file>[, <file>] ====` with one empty line either side; the file ends in a single newline.

```text
Notices for the bitmap fonts of @tn3270/canvas: the seven BDF files in its source repository's
packages/canvas/assets/, and the glyph atlases baked from them.

The BDF files are x3270's own fonts, copied byte for byte from suite3270 4.5 (x3270/). The
atlases keep none of a BDF's comments, so each font's notice is reproduced below, verbatim from
the COMMENT lines of its BDF, under a line naming the file or files it covers. Where two fonts
carry the identical notice, it appears once and its heading names both.

3270-12.bdf's notice refers to "the file LICENSE": that is suite3270's top-level LICENSE.md,
x3270's BSD-3-Clause licence, reproduced in this repository as
packages/fixtures/x3270/LICENSE-x3270.md.

==== 3270.bdf ====

Copyright (c) 1993-2009, Paul Mattes.
Copyright (c) 1990, Jeff Sparkes.
Copyright (c) 1989, Georgia Tech Research Corporation (GTRC),
 Atlanta, GA 30332.
All rights reserved.

Redistribution and use in source and binary forms, with or
without modification, are permitted provided that the following
conditions are met:
    * Redistributions of source code must retain the above
      copyright notice, this list of conditions and the following
      disclaimer.
    * Redistributions in binary form must reproduce the above
      copyright notice, this list of conditions and the following
      disclaimer in the documentation and/or other materials
      provided with the distribution.
    * Neither the names of Paul Mattes, Jeff Sparkes, GTRC
      nor their contributors may be used to endorse or promote
      products derived from this software without specific prior
      written permission.

THIS SOFTWARE IS PROVIDED BY PAUL MATTES, JEFF SPARKES AND GTRC
'AS IS' AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT
NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT
SHALL PAUL MATTES, JEFF SPARKES OR GTRC BE LIABLE FOR ANY DIRECT,
INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE
GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF
THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

==== 3270gt8.bdf, 3270gt24.bdf ====

Copyright (c) 1994-2009, Paul Mattes.
Copyright (c) 1989, Georgia Tech Research Corporation (GTRC),
 Atlanta, GA 30332.
All rights reserved.

Redistribution and use in source and binary forms, with or
without modification, are permitted provided that the following
conditions are met:
    * Redistributions of source code must retain the above
      copyright notice, this list of conditions and the following
      disclaimer.
    * Redistributions in binary form must reproduce the above
      copyright notice, this list of conditions and the following
      disclaimer in the documentation and/or other materials
      provided with the distribution.
    * Neither the names of Paul Mattes, GTRC nor their
      contributors may be used to endorse or promote products
      derived from this software without specific prior written
      permission.

THIS SOFTWARE IS PROVIDED BY PAUL MATTES AND GTRC 'AS IS' AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED
TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL PAUL
MATTES OR GTRC BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT
NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT,
STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF
ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

==== 3270-12.bdf ====

Copyright 1993-2008 by Paul Mattes.
 Permission to use, copy, modify, and distribute this software and
 its documentation for any purpose and without fee is hereby
 granted, provided that the above copyright notice appear in all
 copies and that both that copyright notice and this permission
 notice appear in supporting documentation.

x3270 is distributed in the hope that it will be useful, but WITHOUT
ANY WARRANTY; without even the implied warranty of MERCHANTABILITY
or FITNESS FOR A PARTICULAR PURPOSE.  See the file LICENSE for more
details.

==== 3270gt16.bdf, 3270gt32.bdf ====

Copyright (c) 1993-2009, Paul Mattes.
Copyright (c) 1990, Georgia Tech Research Corporation (GTRC),
 Atlanta, GA 30332.
All rights reserved.

Redistribution and use in source and binary forms, with or
without modification, are permitted provided that the following
conditions are met:
    * Redistributions of source code must retain the above
      copyright notice, this list of conditions and the following
      disclaimer.
    * Redistributions in binary form must reproduce the above
      copyright notice, this list of conditions and the following
      disclaimer in the documentation and/or other materials
      provided with the distribution.
    * Neither the names of Paul Mattes, GTRC nor their
      contributors may be used to endorse or promote products
      derived from this software without specific prior written
      permission.

THIS SOFTWARE IS PROVIDED BY PAUL MATTES AND GTRC 'AS IS' AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED
TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL PAUL
MATTES OR GTRC BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT
NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT,
STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF
ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

==== 3270-20.bdf ====

Copyright (c) 1995-2009, Paul Mattes.
All rights reserved.

Redistribution and use in source and binary forms, with or
without modification, are permitted provided that the following
conditions are met:
    * Redistributions of source code must retain the above
      copyright notice, this list of conditions and the following
      disclaimer.
    * Redistributions in binary form must reproduce the above
      copyright notice, this list of conditions and the following
      disclaimer in the documentation and/or other materials
      provided with the distribution.
    * Neither the name of Paul Mattes nor his contributors may
      be used to endorse or promote products derived from this
      software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY PAUL MATTES 'AS IS' AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL PAUL
MATTES BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED
TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED
AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING
IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF
THE POSSIBILITY OF SUCH DAMAGE.

$XConsortium: 10x20.bdf,v 1.12 92/04/02 14:25:55 gildea Exp $
$NCDId: @(#)10x20.bdf,v 1.11 1991/07/02 14:50:48 jim Exp $

Copyright 1989-1991 Network Computing Devices, Inc.
NCD is a registered trademark of Network Computing Devices, Inc.

Permission to use, copy, modify, and distribute this software and
its documentation for any purpose and without fee is hereby
granted, provided that the above copyright notice appear in all
copies and that both that copyright notice and this permission
notice appear in supporting documentation, and that the name of
NCD may not be used in advertising or publicity pertaining to
distribution of the software without specific, written prior
permission.  NCD makes no representations about the
suitability of this software for any purpose.  It is provided ``as
is'' without express or implied warranty.

NCD DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE,
INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS, IN
NO EVENT SHALL NCD BE LIABLE FOR ANY SPECIAL, INDIRECT OR
CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT,
NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN
CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

Check the bytes rather than reading them by eye:

```bash
sha256sum packages/canvas/assets/LICENSE-3270-font.txt
wc -l packages/canvas/assets/LICENSE-3270-font.txt
```

Expected: `4859bbc043cfea83b10c990c3e45a3a6cfe2b12f1bf0d5a83ee76e01cc21f3f1` and `188`. If the
hash differs, the notice blocks can be regenerated straight from the BDFs and diffed against your
file (each `sed` line prints one block exactly as it must appear):

```bash
X=~/src/suite3270-4.5/x3270
blk() { sed -n "$2,$3p" "$X/$1" | sed -E 's/^COMMENT "(.*)"$/\1/; s/^COMMENT //'; }
blk 3270.bdf 9 41; blk 3270gt8.bdf 9 40; blk 3270-12.bdf 9 19; blk 3270gt16.bdf 9 40; blk 3270-20.bdf 9 62
```

- [ ] **Step 7: Run the test and typecheck it**

```bash
npm test -- packages/canvas/test/fontLicence.test.ts 2>&1 | rg '^\s+Tests '
npx tsc -p packages/canvas/tsconfig.test.json && echo typecheck-ok
```

Expected: `Tests  38 passed (38)` (without suite3270: `Tests  31 passed | 7 skipped (38)`), then
`typecheck-ok`. vitest strips types without checking them, so the `tsc` line is the one that
proves the test compiles under `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.

- [ ] **Step 8: Name the fonts in the README's licence section**

In `README.md`, *License* section, find this paragraph and the one after it (lines 1761-1770):

```markdown
**Five fixture files are not ours and are redistributed under x3270's BSD-3-Clause licence**:
`sscp-lu-data.trc` and the four `devname_*.trc` in `packages/fixtures/x3270/` are x3270's own test
traces, copied verbatim from suite3270-4.5, and its notice is reproduced in full in
[`packages/fixtures/x3270/LICENSE-x3270.md`](packages/fixtures/x3270/LICENSE-x3270.md). Everything
else in `packages/fixtures/` was made by this project (recordings by this client or by s3270 against
hosts the author runs, and synthetic traces) and is covered by the MIT licence.

The rest of the reference material this project was built against is **not** redistributed here:
IBM's GA23-0059 3270 Data Stream Programmer's Reference, x3270's source (Paul Mattes,
BSD-3-Clause), tnz/zti, and the host-side `IND$FILE` implementations.
```

and replace it with:

```markdown
**Five fixture files are not ours and are redistributed under x3270's BSD-3-Clause licence**:
`sscp-lu-data.trc` and the four `devname_*.trc` in `packages/fixtures/x3270/` are x3270's own test
traces, copied verbatim from suite3270-4.5, and its notice is reproduced in full in
[`packages/fixtures/x3270/LICENSE-x3270.md`](packages/fixtures/x3270/LICENSE-x3270.md). Everything
else in `packages/fixtures/` was made by this project (recordings by this client or by s3270 against
hosts the author runs, and synthetic traces) and is covered by the MIT licence.

**The seven bitmap fonts are x3270's, not ours.** `packages/canvas/assets/*.bdf` (`3270`,
`3270gt8`, `3270-12`, `3270gt16`, `3270-20`, `3270gt24`, `3270gt32`) are copied byte for byte from
suite3270-4.5's `x3270/`, and each carries its own notice: BSD-3-Clause terms from Paul Mattes, with
Jeff Sparkes and GTRC on some; a permission notice from Paul Mattes on `3270-12.bdf`; and on
`3270-20.bdf`, which is Network Computing Devices' `10x20`, NCD's permission notice as well. Every
one is reproduced verbatim, under a line naming the files it covers, in
[`packages/canvas/assets/LICENSE-3270-font.txt`](packages/canvas/assets/LICENSE-3270-font.txt), and
`packages/canvas/test/fontLicence.test.ts` checks each BDF's notice against it.

The rest of the reference material this project was built against is **not** redistributed here:
IBM's GA23-0059 3270 Data Stream Programmer's Reference, x3270's source beyond those fonts and
fixtures (Paul Mattes, BSD-3-Clause), tnz/zti, and the host-side `IND$FILE` implementations.
```

Do not add a claim that the licence ships with the atlases or the GUI here: that becomes true in
Task 4, which adds it.

- [ ] **Step 9: Run the whole build and suite**

```bash
npm run build && npm test 2>&1 | rg '^\s+(Tests|Test Files) '
npm pack --dry-run -w @tn3270/canvas 2>&1 | rg -q '\.bdf|LICENSE-3270-font' && echo SHIPPED || echo not-shipped
```

Expected: the build succeeds (no bake change: `build-atlas.mjs` still reads only `3270.bdf`, and
logs `atlas: 431 glyphs, 9x14 cells, 54306 bytes` as before); `Tests` shows 0 failed and 38 more passed
than Step 1's line (31 more passed and 7 more skipped without suite3270); the pack line prints
`not-shipped` (the BDFs are build inputs, and the licence does not ship until Task 4).

- [ ] **Step 10: Commit**

```bash
git add packages/canvas/assets/3270gt8.bdf packages/canvas/assets/3270-12.bdf \
  packages/canvas/assets/3270gt16.bdf packages/canvas/assets/3270-20.bdf \
  packages/canvas/assets/3270gt24.bdf packages/canvas/assets/3270gt32.bdf \
  packages/canvas/assets/LICENSE-3270-font.txt packages/canvas/test/fontLicence.test.ts README.md
git commit -F - <<'MSG'
canvas: vendor x3270's six other fonts with every font's notice

3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24 and 3270gt32 are copied byte
for byte from suite3270-4.5 x3270/. Each carries its own notice in its BDF
comments, and the atlas bake drops comments, so LICENSE-3270-font.txt now
holds all of them verbatim under a heading naming the files each covers:
Paul Mattes and GTRC (BSD-3) on gt8/gt24 and gt16/gt32, a Paul Mattes
permission notice on 3270-12, and Paul Mattes plus NCD's 10x20 notice on
3270-20. fontLicence.test.ts reads every BDF's header and checks its whole
notice, its Copyright lines and its COPYRIGHT property against the file,
and pins each font's size and sha256. Shipping the file is the next task.

Generated with AI

Co-Authored-By: SLAC AI
MSG
git status --short    # expect: nothing (or only an untracked docs/superpowers/plans/ file; nothing under packages/ or README.md)
```

- [ ] **Step 11: Controls (each must fail as stated; restore after each)**

The work is committed, so `git checkout --` restores each mutation. Run each from the repo root
and finish every control with its restore line before starting the next. The two definitions below
must be in the same shell as each control line: if your tool starts a fresh shell per command,
prefix every control with them.

```bash
T=packages/canvas/test/fontLicence.test.ts; L=packages/canvas/assets/LICENSE-3270-font.txt
run() { npm test -- $T 2>&1 | rg '^\s+(Tests|×)'; }
```

1. **A line dropped from inside a notice** (NCD's trademark line):
   `sed -i '/^NCD is a registered trademark/d' $L; run; git checkout -- $L`
   Expected: `Tests  1 failed | 37 passed (38)`, the failure
   `carries the whole notice of '3270-20.bdf' verbatim, under a heading naming it`.
2. **A deduplicated notice whose heading forgets a file**:
   `sed -i 's/^==== 3270gt8.bdf, 3270gt24.bdf ====$/==== 3270gt8.bdf ====/' $L; run; git checkout -- $L`
   Expected: `Tests  2 failed | 36 passed (38)`: the `3270gt24.bdf` "whole notice" row and
   "names every vendored BDF in exactly one heading".
3. **A notice re-indented** (`3270-12`'s one-space indent dropped on one line):
   `sed -i 's/^ Permission to use, copy, modify, and distribute this software and$/Permission to use, copy, modify, and distribute this software and/' $L; run; git checkout -- $L`
   Expected: `Tests  1 failed | 37 passed (38)`, the `3270-12.bdf` "whole notice" row.
4. **The NCD copyright line missing**:
   `sed -i '/^Copyright 1989-1991 Network Computing Devices, Inc\.$/d' $L; run; git checkout -- $L`
   Expected: `Tests  3 failed | 35 passed (38)`: for `3270-20.bdf`, the COPYRIGHT-property row,
   the Copyright-COMMENT row and the "whole notice" row.
5. **A property parser that matches nothing** (the vacuity guard):
   `sed -i 's/\^COPYRIGHT "/^COPYRIGHTS "/' $T; run; git checkout -- $T`
   Expected: `Tests  1 failed | 37 passed (38)`, `finds the one COPYRIGHT property there is (3270-20, NCD)`.
6. **A notice parser that stops early**:
   `sed -i 's/const block = text.slice(first);/const block = text.slice(first, first + 5);/' $T; run; git checkout -- $T`
   Expected: `Tests  7 failed | 31 passed (38)`, the seven "whole notice" rows (length 5 against
   `NOTICE_LINES`).
7. **A vendored font altered** (one byte appended):
   `printf '\n' >> packages/canvas/assets/3270gt16.bdf; run; git checkout -- packages/canvas/assets/3270gt16.bdf`
   Expected: `Tests  2 failed | 36 passed (38)`: the `3270gt16.bdf` hash row and its x3270 row.
8. **No suite3270 checkout (CI's case)**:
   `SUITE3270_X3270=/nonexistent npm test -- $T 2>&1 | rg '^\s+Tests '`
   Expected: `Tests  31 passed | 7 skipped (38)`.

Then `git status --short` prints nothing (or only the untracked plan file, as in Step 1) and `run` prints `Tests  38 passed (38)`.

**Report for this task:** that the six files `cmp` identical; the Step 1 and Step 9 `Tests` lines;
each control's actual line; and any place the repo disagreed with the facts listed at the top.

---

### Task 4: Seven atlases: bake, atlasFiles/readAtlas(name, dir), every caller, shipping, staleness

The bake goes from one atlas to seven, one per `FONT_NAMES` entry. Each atlas has `3270`'s 431-code
index, and `fillGlyph` (Task 2) fills the codes a font lacks. The atlas names come from one rule,
`atlasFiles(name)`, so `atlas.{json,bin}` go and `ATLAS_FILES` is removed. `readAtlas` takes
`(name, dir)`. Every caller moves to the new names. The fonts' licence now ships in canvas's
`dist/`, in the GUI's `app/` and in both npm tarballs. A BDF, the bake script, or a module the
bake imports that is newer than the baked atlases is now reported stale.

Nothing changes on screen. `3270`'s atlas stays byte-for-byte the same as today's (a test pins
its sha256), the GUI still reads `DEFAULT_FONT` (Task 9 makes that font-aware), and the gateway
still calls `readAtlas()` (Task 10 adds `-efont`). The About string is not touched; that is Task 9.

**Depends on Tasks 1-3:** `BdfFont.descent` and `src/fonts.ts` (Task 1), `src/fillGlyph.ts`
(Task 2), and the six vendored BDFs plus the extended `assets/LICENSE-3270-font.txt` (Task 3).

**Files:**
- Modify: `packages/canvas/scripts/build-atlas.mjs` (whole file, 51 lines, replaced)
- Modify: `packages/canvas/src/assets.ts` (import at line 4; header lines 9-11; `ATLAS_FILES`
  docblock and constant, lines 108-116; `readAtlas`, lines 176-191)
- Modify: `packages/canvas/src/index.ts` (line 28)
- Modify: `packages/gui/src/main.ts` (import at line 19; `readAtlas(layout.atlasDir)` at line 1030)
- Modify: `packages/gui/scripts/bundle.mjs` (header lines 17-18; import at line 70; atlas loop at
  lines 279-283)
- Modify: `packages/gui/scripts/bundleVerify.mjs` (import at line 15; docblock lines 44-47; atlas
  loop at lines 80-84; `bundleStaleness` hop 2 at line 135)
- Modify: `scripts/freshness.mjs` (`distStaleness`, lines 41-56; a new `bakeImports` and
  `bakeStaleness`)
- Create: `scripts/freshness.d.mts` (types, so `xvfbStaleness.test.ts` can import `bakeImports`
  under `npm run typecheck`; no test imports `freshness.mjs` today, so none exists)
- Modify: `scripts/pack.mjs` (header lines 25-27; imports at lines 36-40; tarball check at lines
  131-133)
- NOT modified: `packages/web/src/main.ts`. Its `readAtlas()` (line 37) still compiles and still
  reads `3270`. Task 10 makes it `readAtlas(args.efont ?? DEFAULT_FONT)`.
- NOT modified: `packages/canvas/package.json`. `files` is `["dist", "README.md"]`, and the bake
  now copies the licence INTO `dist/`, so no `files` change is needed.
- Test (create): `packages/canvas/test/bake.test.ts` (11 tests)
- Test (modify): `packages/canvas/test/assets.test.ts` (whole file replaced: 8 tests become 13)
- Test (modify): `packages/canvas/test/drawlist.test.ts` (lines 1-13), `packages/canvas/test/blit.test.ts`
  (lines 1-16). These read `dist/atlas.json` by literal path. They now read it through `readAtlas`,
  with the same test counts.
- Test (modify): `packages/gui/test/bundleAssets.test.ts` (line 47), `packages/web/test/httpstatic.test.ts`
  (lines 6, 40, 59-63). Same test counts.
- Test (modify): `packages/gui/test/xvfbStaleness.test.ts` (imports at lines 1-8; append a describe:
  10 tests become 17)

**Expected test-count change:** +23 in total. That is `bake.test.ts` +11, `assets.test.ts` +5
(8 to 13: one test removed, six added) and `xvfbStaleness.test.ts` +7. Every other file keeps
its count. These existing tests change ON PURPOSE (expected edits, not regressions):
`assets.test.ts`, because `readAtlas(dir)` becomes `readAtlas('3270', dir)` and the literal-grep
`ATLAS_FILES` test is replaced; `drawlist.test.ts` and `blit.test.ts`, because they read the
renamed files; `bundleAssets.test.ts`, because of the renamed files and the licence;
`httpstatic.test.ts`, because its must-not-serve names were renamed and are now checked to exist.

**Facts this task rests on.** These were measured on 2026-12-01 at `37b3d22` with throwaway
scripts outside the repo. Re-check them; the source beats this text.
- `build-atlas.mjs:24,27` imports `parseBdf` from `../dist/bdf.js` and reads only
  `assets/3270.bdf`. Lines 46-49 write `dist/atlas.bin` and `dist/atlas.json` as
  `{cellWidth, cellHeight, cols, index}`, and the index maps code to column in ascending code order.
- `assets.ts:116` is `ATLAS_FILES = { geometry: 'atlas.json', coverage: 'atlas.bin' }` and
  `assets.ts:176` is `readAtlas(dir = here)`. Under vitest, `here` is `packages/canvas/src` (the
  test imports the SOURCE file), so canvas tests must pass the `dist` directory explicitly.
- These are the callers of `readAtlas`, `ATLAS_FILES` or `atlas.{bin,json}` (`rg`, excluding
  dist, app and docs): `gui/src/main.ts:19,956,1030`; `web/src/main.ts:6,37`;
  `gui/scripts/bundle.mjs:70,280`; `gui/scripts/bundleVerify.mjs:15,82`;
  `canvas/test/assets.test.ts:6,39,54,59-64`; `canvas/test/drawlist.test.ts:13`;
  `canvas/test/blit.test.ts:15-16`; `gui/test/bundleAssets.test.ts:47`;
  `web/test/httpstatic.test.ts:40,62`. No doc or README names `atlas.bin`.
- These are the glyph sets of the seven fonts (CHARS, then codes missing against `3270`):
  `3270` 431/0; `3270gt8` 312/119; `3270-12` 314/117; `3270gt16` 312/119; `3270-20` 312/119;
  `3270gt24` 312/119; `3270gt32` 312/119. No font has a code that `3270` lacks. The cells and
  descents are 9x14/3, 5x8/2, 7x12/2, 9x16/4, 10x20/5, 14x24/6 and 18x32/8.
- Coverage bytes are 431 x width x height. Worked by hand: 431 x 126 = 54306, x 40 = 17240,
  x 84 = 36204, x 144 = 62064, x 200 = 86200, x 336 = 144816 and x 576 = 248256.
- In `3270`'s index, codes 0-255 are all present, so index[c] = c for those. 256 is absent.
  257 is at column 256, 313 (`apl_rho`) at 281 and 543 (the last) at 430.
- These are today's sha256 values: `dist/atlas.bin`
  `80b2732c241924abf5db607a8d7fee60cdd48d9b30df6c557ef71151cbc7ab11` and `dist/atlas.json`
  `ab180c1287abd2e340bc74c2843ad5979c5bb490143bed0477ebf88e5e8a7de7`. An independent rebake
  from `assets/3270.bdf` reproduced both. The new bake below was prototyped under `/tmp`
  against the real BDFs and Task 2's `fillGlyph`, and its `atlas-3270.{bin,json}` have the same
  two hashes.
- `3270.bdf:5967-5985`: CG 313 `apl_rho`, `BBX 9 14 0 -3`, rows `0000` x4, `1c00`, `2200`,
  `4100` x3, `6200`, `5c00`, `4000` x3.
- suite3270-4.5 `x3270/3270gt16.bdf:120-141`: CG 2 (`euro`), rows `0000` x3, `0e00`, `1100`,
  `2000`, `7f00`, `2000`, `7e00`, `2000`, `1100`, `0e00`, `0000` x4. It is one of the 73 native
  `3270gt16` glyphs that differ from `fillGlyph` of `3270`'s, so it shows whether the bake keeps
  native glyphs.
- `npm pack --dry-run --json` in `packages/canvas` takes 0.5 s and lists 53 files today,
  including `dist/atlas.bin` and `dist/atlas.json` and no `LICENSE-3270-font.txt`.
- `scripts/freshness.mjs:41-56` `distStaleness` compares only `.js`/`.cjs` against `.ts`/`.cts`.
  Its callers are `xvfb.mjs` `staleness()` (every GUI harness, always with `canvas` in `pkgs`),
  `bundle.mjs:195`, `bundleVerify.mjs:131` and `pack.mjs:114`.
- `pack.mjs:131` checks each tarball for `package/LICENSE`. No vitest test reads a tarball.
- `packages/gui/app` holds 38 files today; `bundle.mjs` empties it first (`:198`). It already
  has a `BUNDLED` (and `atlas.bin`/`atlas.json`), so `bundleAssets.test.ts` RUNS, not skips,
  until Step 11 rebuilds the bundle.
- This repo's tsc (7.0.2) re-emits EVERY canvas `dist/*.js` when a core or frontend `.d.ts`
  changes, even when the canvas output is byte-identical (measured in a `/tmp` copy: appending an
  export to `core/src/index.ts` rewrote canvas `dist/assets.js`, `bdf.js` and `blit.js`; an
  up-to-date `tsc --build packages/canvas` touched nothing; a canvas-only `blit.ts` edit rewrote
  only `blit.js`). In the real tree today `dist/atlas.bin` is 20:30:51 and every canvas
  `dist/*.js` 20:31:34. So any non-baking compile after an upstream change leaves the atlases
  older than the bake's imported modules.
- The bake writes every output unconditionally, so every `npm run build` moves all of canvas's
  `.bin`/`.txt` outputs.
- `import` of a `.mjs` with no `.d.mts` beside it fails `npm run typecheck` with TS7016 under this
  repo's `strict` (checked with its tsc in `/tmp`); `xvfb.d.mts` and `bundleVerify.d.mts` exist for
  that reason, and `scripts/freshness.mjs` has none.

- [ ] **Step 1: Confirm Tasks 1-3 are in, and record the baseline**

Run:
```
cd /home/a/athor/git/tn3270
git status --short
ls packages/canvas/assets
rg -n "descent: 0 - boxY" packages/canvas/src/bdf.ts
ls packages/canvas/src/fonts.ts packages/canvas/src/fillGlyph.ts
npm run build && npm test 2>&1 | tail -4
```
Expected: a clean tree on the B3 branch, and these assets: `3270-12.bdf 3270-20.bdf 3270.bdf
3270gt16.bdf 3270gt24.bdf 3270gt32.bdf 3270gt8.bdf LICENSE-3270-font.txt`. Expect one `rg` hit
and both source files present. Write down the `Tests  N passed` total as BASELINE. If any of
these is missing, stop: an earlier task is not merged.

- [ ] **Step 2: Write the failing canvas tests**

Replace the whole of `packages/canvas/test/assets.test.ts` with:

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALL_ATLAS_FILES, FONT_LICENCE_FILE, atlasFiles, isCanvasSourceDist, readAtlas,
} from '../src/assets.js';
import type { FontName } from '../src/fonts.js';

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Canvas's own built output. Passed explicitly: under vitest `readAtlas`'s default is `src/`. */
const distDir = join(pkg, 'dist');

/**
 * `readAtlas`'s missing-atlas message must fit WHERE it looked.
 *
 * The rebuild-canvas hint is right for canvas's own `dist` and wrong for a bundled or installed
 * GUI, which passes its own directory and has no canvas package to rebuild. Each layout is built
 * in a temp directory, so no test deletes this tree's own built atlas.
 */

/** A temp `root/<pkgDir>/<sub>` with `package.json` named `name`, and `src/` when `withSrc`. */
function layout(name: string, sub: string, withSrc: boolean): { root: string; dir: string } {
  const root = mkdtempSync(join(tmpdir(), 'atlas-layout-'));
  const p = join(root, 'pkg');
  mkdirSync(join(p, sub), { recursive: true });
  if (withSrc) mkdirSync(join(p, 'src'));
  writeFileSync(join(p, 'package.json'), JSON.stringify({ name }));
  return { root, dir: join(p, sub) };
}

describe('readAtlas: which hint, by layout', () => {
  const cases = [
    { what: "canvas's dist in a source checkout", name: '@tn3270/canvas', sub: 'dist', src: true, rebuild: true },
    { what: 'an INSTALLED canvas (dist, no src)', name: '@tn3270/canvas', sub: 'dist', src: false, rebuild: false },
    { what: "the GUI bundle's app/ (assets.ts inlined there)", name: '@tn3270/gui', sub: 'app', src: false, rebuild: false },
    { what: "the GUI bundle's app/ in a checkout", name: '@tn3270/gui', sub: 'app', src: true, rebuild: false },
    { what: "another package's dist", name: '@tn3270/gui', sub: 'dist', src: true, rebuild: false },
  ];
  for (const c of cases) {
    it(`${c.what}: ${c.rebuild ? 'rebuild canvas' : 'install incomplete'}`, () => {
      const { root, dir } = layout(c.name, c.sub, c.src);
      try {
        expect(isCanvasSourceDist(dir)).toBe(c.rebuild);
        expect(() => readAtlas('3270', dir)).toThrow(c.rebuild
          ? '@tn3270/canvas has not been built: run npm run build -w @tn3270/canvas'
          : `the glyph atlas is missing from ${dir}: this install is incomplete`);
      } finally { rmSync(root, { recursive: true, force: true }); }
    });
  }

  it("this checkout's own canvas dist counts as a source dist", () => {
    expect(isCanvasSourceDist(distDir)).toBe(true);
  });
});

describe('readAtlas', () => {
  it('names the directory, and not a canvas rebuild, when given a directory of its own', () => {
    const d = mkdtempSync(join(tmpdir(), 'atlas-'));
    try {
      expect(() => readAtlas('3270gt16', d)).toThrow(`the glyph atlas is missing from ${d}: this install is incomplete`);
      expect(() => readAtlas('3270gt16', d)).not.toThrow(/npm run build/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('atlasFiles names one pair per font by ONE rule, with no special case for 3270', () => {
    // The pre-B3 names were `atlas.json`/`atlas.bin`. Keeping them for the default font would be
    // the special case the spec removes, and a reader asking for '3270' would then miss the bake.
    expect(atlasFiles('3270')).toEqual({ geometry: 'atlas-3270.json', coverage: 'atlas-3270.bin' });
    expect(atlasFiles('3270gt16')).toEqual({ geometry: 'atlas-3270gt16.json', coverage: 'atlas-3270gt16.bin' });
    expect(atlasFiles('3270-20')).toEqual({ geometry: 'atlas-3270-20.json', coverage: 'atlas-3270-20.bin' });
  });

  it('ALL_ATLAS_FILES is all fourteen, in FONT_NAMES order, geometry before coverage', () => {
    expect([...ALL_ATLAS_FILES]).toEqual([
      'atlas-3270.json', 'atlas-3270.bin', 'atlas-3270gt8.json', 'atlas-3270gt8.bin',
      'atlas-3270-12.json', 'atlas-3270-12.bin', 'atlas-3270gt16.json', 'atlas-3270gt16.bin',
      'atlas-3270-20.json', 'atlas-3270-20.bin', 'atlas-3270gt24.json', 'atlas-3270gt24.bin',
      'atlas-3270gt32.json', 'atlas-3270gt32.bin',
    ]);
    expect(Object.isFrozen(ALL_ATLAS_FILES)).toBe(true);
  });

  it('FONT_LICENCE_FILE names the licence that sits beside the BDFs', () => {
    expect(FONT_LICENCE_FILE).toBe('LICENSE-3270-font.txt');
    expect(existsSync(join(pkg, 'assets', FONT_LICENCE_FILE))).toBe(true);
  });

  it('readAtlas refuses a name that is not a font, listing the seven, before reading anything', () => {
    // The real, built dist: an ENOENT cannot be what makes this throw.
    expect(() => readAtlas('big' as FontName, distDir)).toThrow(new Error(
      'readAtlas takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "big"'));
  });

  it('atlasFiles refuses a name that is not a font, too', () => {
    // The bake names its output through atlasFiles, so a bad name must not become `atlas-big.bin`.
    expect(() => atlasFiles('atlas' as FontName)).toThrow(new Error(
      'atlasFiles takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "atlas"'));
  });

  it('readAtlas reads the named font from the directory given, and 3270 when none is named', () => {
    const small = readAtlas('3270gt8', distDir);
    expect([small.geometry.cellWidth, small.geometry.cellHeight, small.coverage.length]).toEqual([5, 8, 17240]);
    const dflt = readAtlas(undefined, distDir);
    expect([dflt.geometry.cellWidth, dflt.geometry.cellHeight, dflt.coverage.length]).toEqual([9, 14, 54306]);
  });
});
```

Create `packages/canvas/test/bake.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_ATLAS_FILES, FONT_LICENCE_FILE, readAtlas } from '../src/assets.js';
import { parseBdf } from '../src/bdf.js';
import { fillGlyph } from '../src/fillGlyph.js';
import { FONT_NAMES, type FontName } from '../src/fonts.js';

/**
 * What `scripts/build-atlas.mjs` left in `dist/`, read back as the front ends read it.
 *
 * Every expected value is hand-written: the cell sizes and byte counts from each BDF's
 * FONTBOUNDINGBOX (431 x width x height, worked in the plan), the glyph rows from the BDF hex,
 * and the stretch rows from Task 2's formula worked by hand. Reads the BUILT tree, so run
 * `npm run build` first. A scoped `-w @tn3270/gui` build compiles canvas WITHOUT baking it.
 */
const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(pkg, 'dist');
const assets = join(pkg, 'assets');
const bdf = (name: FontName) => parseBdf(readFileSync(join(assets, `${name}.bdf`), 'utf8'));

/** One column of a baked atlas as rows of '0'/'1', found through THAT atlas's own index, as the renderer finds it. */
function glyphAt(name: FontName, cg: number): string[] {
  const { geometry: g, coverage } = readAtlas(name, dist);
  const col = g.index[cg];
  if (col === undefined) throw new Error(`atlas-${name} has no column for CG ${cg}`);
  const stride = g.cols * g.cellWidth;
  return Array.from({ length: g.cellHeight }, (_, y) => Array.from({ length: g.cellWidth },
    (_, x) => (coverage[y * stride + col * g.cellWidth + x] === 255 ? '1' : '0')).join(''));
}
const bits = (rows: readonly Uint8Array[]): string[] => rows.map((r) => [...r].map((b) => (b ? '1' : '0')).join(''));

/** Cell and coverage size per font, from each BDF's FONTBOUNDINGBOX; bytes = 431 x w x h. */
const CELLS: Record<FontName, { w: number; h: number; bytes: number }> = {
  '3270': { w: 9, h: 14, bytes: 54306 },
  '3270gt8': { w: 5, h: 8, bytes: 17240 },
  '3270-12': { w: 7, h: 12, bytes: 36204 },
  '3270gt16': { w: 9, h: 16, bytes: 62064 },
  '3270-20': { w: 10, h: 20, bytes: 86200 },
  '3270gt24': { w: 14, h: 24, bytes: 144816 },
  '3270gt32': { w: 18, h: 32, bytes: 248256 },
};

describe('the bake', () => {
  it('leaves exactly the fourteen atlases and the licence in dist, beside the compiled code', () => {
    // Everything that is not tsc's output. This also catches the pre-B3 `atlas.bin`/`atlas.json`
    // surviving in a developer's dist, which `files: ["dist"]` would ship.
    const baked = readdirSync(dist).filter((f) => !/\.(js|js\.map|d\.ts)$/.test(f)).sort();
    expect(baked).toEqual([
      'LICENSE-3270-font.txt',
      'atlas-3270-12.bin', 'atlas-3270-12.json', 'atlas-3270-20.bin', 'atlas-3270-20.json',
      'atlas-3270.bin', 'atlas-3270.json', 'atlas-3270gt16.bin', 'atlas-3270gt16.json',
      'atlas-3270gt24.bin', 'atlas-3270gt24.json', 'atlas-3270gt32.bin', 'atlas-3270gt32.json',
      'atlas-3270gt8.bin', 'atlas-3270gt8.json',
    ]);
    expect(baked).toEqual([...ALL_ATLAS_FILES, FONT_LICENCE_FILE].sort());
  });

  it("gives every font 3270's 431 codes in 3270's columns, at the font's own cell size", () => {
    expect(Object.keys(CELLS)).toEqual([...FONT_NAMES]);
    const base = readAtlas('3270', dist).geometry;
    for (const name of FONT_NAMES) {
      const { geometry, coverage } = readAtlas(name, dist);
      const c = CELLS[name];
      expect([geometry.cellWidth, geometry.cellHeight, geometry.cols], name).toEqual([c.w, c.h, 431]);
      expect(Object.keys(geometry.index), name).toHaveLength(431);
      expect(geometry.index, name).toEqual(base.index);
      expect(coverage.length, name).toBe(c.bytes);
    }
  });

  it("orders 3270's index by code: spot checks", () => {
    const { index } = readAtlas('3270', dist).geometry;
    expect([index[0], index[2], index[255], index[256], index[257], index[313], index[543]])
      .toEqual([0, 2, 255, undefined, 256, 281, 430]);
  });

  it('stores coverage as alpha, 0 or 255 and nothing else', () => {
    for (const name of FONT_NAMES) {
      const { coverage } = readAtlas(name, dist);
      expect(coverage.every((b) => b === 0 || b === 255), name).toBe(true);
      expect(coverage.includes(255), name).toBe(true);
    }
  });

  it("keeps 3270's atlas byte-for-byte the one baked before B3", () => {
    // sha256 of dist/atlas.bin and dist/atlas.json at 37b3d22. An independent rebake reproduced
    // both. The default look must not move by one pixel.
    const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
    expect(sha(readAtlas('3270', dist).coverage))
      .toBe('80b2732c241924abf5db607a8d7fee60cdd48d9b30df6c557ef71151cbc7ab11');
    expect(sha(readFileSync(join(dist, 'atlas-3270.json'))))
      .toBe('ab180c1287abd2e340bc74c2843ad5979c5bb490143bed0477ebf88e5e8a7de7');
  });

  it("draws 3270gt16's CG 313 (apl_rho) as 3270's glyph, one row lower, on 3270gt16's baseline", () => {
    // EXACT, k = 1: top = (16 - 4) - (14 - 3) = 1, so 3270's rows 0-13 land on rows 1-14.
    // 3270.bdf:5972-5985 hex 0000 x4, 1c00, 2200, 4100 x3, 6200, 5c00, 4000 x3.
    const want = [
      '000000000', '000000000', '000000000', '000000000', '000000000',
      '000111000', '001000100', '010000010', '010000010', '010000010',
      '011000100', '010111000', '010000000', '010000000', '010000000',
      '000000000',
    ];
    expect(glyphAt('3270gt16', 313)).toEqual(want);
    // And it is exactly what the fill rule makes of 3270's glyph: the bake called fillGlyph with
    // 3270's box and 3270gt16's, both descents included.
    const base = bdf('3270');
    expect(bits(fillGlyph(base.glyphs.get(313)!, base, bdf('3270gt16')).rows)).toEqual(glyphAt('3270gt16', 313));
  });

  it("keeps 3270gt16's OWN glyph for a code it has (CG 2, euro), not a fill from 3270", () => {
    // x3270/3270gt16.bdf:126-141 hex 0000 x3, 0e00, 1100, 2000, 7f00, 2000, 7e00, 2000, 1100, 0e00, 0000 x4.
    const own = [
      '000000000', '000000000', '000000000', '000011100', '000100010', '001000000',
      '011111110', '001000000', '011111100', '001000000', '000100010', '000011100',
      '000000000', '000000000', '000000000', '000000000',
    ];
    expect(glyphAt('3270gt16', 2)).toEqual(own);
    // This code discriminates: filling it from 3270 would give different pixels.
    const base = bdf('3270');
    expect(bits(fillGlyph(base.glyphs.get(2)!, base, bdf('3270gt16')).rows)).not.toEqual(own);
  });

  it("draws 3270gt32's CG 313 at 2x, its baseline on 3270gt32's", () => {
    // EXACT, k = 2: top = (32 - 8) - 2 * (14 - 3) = 2. Each of 3270's rows doubled both ways,
    // so 3270's row 4 (1c00) is rows 10-11 here.
    const want = [
      '000000000000000000', '000000000000000000', '000000000000000000', '000000000000000000',
      '000000000000000000', '000000000000000000', '000000000000000000', '000000000000000000',
      '000000000000000000', '000000000000000000',
      '000000111111000000', '000000111111000000', '000011000000110000', '000011000000110000',
      '001100000000001100', '001100000000001100', '001100000000001100', '001100000000001100',
      '001100000000001100', '001100000000001100', '001111000000110000', '001111000000110000',
      '001100111111000000', '001100111111000000', '001100000000000000', '001100000000000000',
      '001100000000000000', '001100000000000000', '001100000000000000', '001100000000000000',
      '000000000000000000', '000000000000000000',
    ];
    expect(glyphAt('3270gt32', 313)).toEqual(want);
  });

  it("stretches 3270's CG 313 to 3270-20's whole 10x20 cell", () => {
    // STRETCH (9 does not divide 10): row y samples 3270's row floor(14y/20) =
    // 0,0,1,2,2,3,4,4,5,6,7,7,8,9,9,10,11,11,12,13; column x samples floor(9x/10) = 0,0,1,2,...,8.
    const want = [
      '0000000000', '0000000000', '0000000000', '0000000000', '0000000000', '0000000000',
      '0000111000', '0000111000', '0001000100', '0010000010', '0010000010', '0010000010',
      '0010000010', '0011000100', '0011000100', '0010111000', '0010000000', '0010000000',
      '0010000000', '0010000000',
    ];
    expect(glyphAt('3270-20', 313)).toEqual(want);
  });

  it('copies the fonts\' licence into dist, byte for byte', () => {
    expect(readFileSync(join(dist, FONT_LICENCE_FILE)).equals(readFileSync(join(assets, FONT_LICENCE_FILE)))).toBe(true);
  });

  it("ships the licence beside all fourteen atlases in canvas's npm tarball", () => {
    // The file list npm itself would publish, not a reading of `files`: the licence reached no
    // tarball before B3 although `assets/` held it. `--dry-run` writes nothing.
    const r = process.platform === 'win32'
      ? spawnSync('npm pack --dry-run --json', { cwd: pkg, shell: true, encoding: 'utf8' })
      : spawnSync('npm', ['pack', '--dry-run', '--json'], { cwd: pkg, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const files = (JSON.parse(r.stdout) as { files: { path: string }[] }[])[0]!.files.map((f) => f.path);
    expect(files).toContain('dist/LICENSE-3270-font.txt');
    expect(files).toContain('dist/atlas-3270gt32.bin');
    for (const f of ALL_ATLAS_FILES) expect(files, f).toContain(`dist/${f}`);
    expect(files.filter((f) => /^dist\/atlas\.(bin|json)$/.test(f))).toEqual([]);
  }, 60_000);
});
```

In `packages/canvas/test/drawlist.test.ts`, find:
```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
```
Replace with:
```ts
import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
```
Then find:
```ts
/** The real atlas, so the glyph indices under test are the ones that will be drawn. */
const atlas: AtlasGeometry = JSON.parse(readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'atlas.json'), 'utf8'));
```
Replace with:
```ts
/** The real 3270 atlas, so the glyph indices under test are the ones that will be drawn. */
const atlas: AtlasGeometry = readAtlas('3270',
  join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')).geometry;
```
and add `import { readAtlas } from '../src/assets.js';` after the line `import { ebcdicToCg, CG_BOXSOLID, column } from '../src/cg.js';`.

In `packages/canvas/test/blit.test.ts`, find:
```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
```
Replace with:
```ts
import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
```
Then find:
```ts
const distDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const atlas: AtlasGeometry = JSON.parse(readFileSync(join(distDir, 'atlas.json'), 'utf8'));
const blank = blankColumns(new Uint8Array(readFileSync(join(distDir, 'atlas.bin'))), atlas);
```
Replace with:
```ts
const distDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const baked = readAtlas('3270', distDir);
const atlas: AtlasGeometry = baked.geometry;
const blank = blankColumns(baked.coverage, atlas);
```
and add `import { readAtlas } from '../src/assets.js';` after the `} from '../src/blit.js';` line.
(Run `rg -n readFileSync packages/canvas/test/drawlist.test.ts packages/canvas/test/blit.test.ts`
afterwards. Expect no hits; if a later test in either file still uses it, keep its import.)

- [ ] **Step 3: Run them and see them fail for the right reasons**

Run: `npm test -- packages/canvas/test/assets.test.ts packages/canvas/test/bake.test.ts packages/canvas/test/drawlist.test.ts packages/canvas/test/blit.test.ts`

Expected, with today's `assets.ts` (its `readAtlas(dir)` takes `'3270'` as a DIRECTORY):
- `assets.test.ts`: `Tests  12 failed | 1 passed (13)`. Only `this checkout's own canvas dist
  counts as a source dist` passes. The layout cases fail with
  `the glyph atlas is missing from 3270: this install is incomplete` in place of the expected
  message. `atlasFiles` fails with `TypeError: atlasFiles is not a function`, and
  `FONT_LICENCE_FILE` with `expected undefined to be 'LICENSE-3270-font.txt'`. (If the file
  instead fails to load with `does not provide an export named 'atlasFiles'`, that is the same
  defect reported earlier and is also the expected red.)
- `bake.test.ts`: `Tests  11 failed (11)`. The listing still shows `atlas.bin`/`atlas.json` and
  no licence, `readAtlas('3270', dist)` throws `the glyph atlas is missing from 3270`, and the
  pack list has no `dist/LICENSE-3270-font.txt`.
- `drawlist.test.ts` and `blit.test.ts`: each fails to load at module level with
  `Error: the glyph atlas is missing from 3270: this install is incomplete` (no tests run).

- [ ] **Step 4: Give `assets.ts` the name-taking API**

In `packages/canvas/src/assets.ts`, find:
```ts
import type { AtlasGeometry } from './geometry.js';
```
Replace with:
```ts
import type { AtlasGeometry } from './geometry.js';
import { DEFAULT_FONT, FONT_NAMES, parseFontName, type FontName } from './fonts.js';
```

Find:
```ts
 * WHY THIS EXISTS: two consumers now need `atlas.json`, `atlas.bin` and -- for the web front
 * end -- the three browser modules as static files. Both previously lived beside `gui`'s own
 * `dist`, so `main.ts` could say `join(here, 'atlas.json')`. A second consumer guessing a
```
Replace with:
```ts
 * WHY THIS EXISTS: two consumers need the baked atlases (one pair per font, `atlasFiles`) and --
 * for the web front end -- the browser modules as static files. Both previously lived beside
 * `gui`'s own `dist`, so `main.ts` could say `join(here, 'atlas.json')`. A second consumer guessing a
```

Find this whole block (lines 108-116):
```ts
/**
 * The two files `readAtlas` reads, by name. EXPORTED so the GUI bundle (`gui/scripts/bundle.mjs`)
 * copies and verifies exactly these rather than a retyped list: a third atlas file added here
 * would otherwise be read by the app and missing from the bundle, which the bundle's self-check
 * then could not notice -- a reviewer reproduced a bundle without `atlas.bin` exiting 0 before
 * this constant existed. `build-atlas.mjs` writes them; it is a build-time script and does not
 * import this compiled module, so it keeps its own spelling.
 */
export const ATLAS_FILES = Object.freeze({ geometry: 'atlas.json', coverage: 'atlas.bin' } as const);
```
Replace with:
```ts
/**
 * The two files ONE font's atlas is baked into: `atlas-<name>.json` (geometry) and
 * `atlas-<name>.bin` (coverage).
 *
 * ONE RULE FOR EVERY FONT, `3270` INCLUDED. Before B3 there was one atlas, `atlas.{json,bin}`.
 * Keeping those names for the default font would be a special case that every reader and the
 * bundle must remember, so they went (spec 2026-11-30, section 1).
 *
 * THE BAKE IMPORTS THIS. `scripts/build-atlas.mjs` names what it writes through the compiled
 * `../dist/assets.js` (the canvas build is `tsc --build && node scripts/build-atlas.mjs`, so it
 * exists by then), so the writer and every reader share one spelling. Its predecessor
 * `ATLAS_FILES` was retyped in the script and kept in step by a test that grepped the script's
 * text for quoted literals.
 *
 * VALIDATED AT RUN TIME. A `FontName` is a compile-time promise, and a name can still arrive as an
 * unchecked string (a preference file, an IPC message, a cast). A bad one must throw naming the
 * seven, not become a read of `atlas-big.bin`.
 */
export function atlasFiles(name: FontName): { readonly geometry: string; readonly coverage: string } {
  const font = parseFontName(name, 'atlasFiles');
  return Object.freeze({ geometry: `atlas-${font}.json`, coverage: `atlas-${font}.bin` });
}

/**
 * Every font's atlas files, fourteen, in `FONT_NAMES` order (geometry, then coverage, per font).
 * EXPORTED so the GUI bundle (`gui/scripts/bundle.mjs`) copies, and its self-check
 * (`bundleVerify.mjs`) verifies, exactly these rather than a retyped list. A reviewer reproduced
 * a bundle without `atlas.bin` exiting 0 before the first such constant existed.
 */
export const ALL_ATLAS_FILES: readonly string[] = Object.freeze(FONT_NAMES.flatMap((name) => {
  const files = atlasFiles(name);
  return [files.geometry, files.coverage];
}));

/**
 * The fonts' licence: `assets/LICENSE-3270-font.txt`, which the bake copies into `dist/`.
 *
 * IT MUST TRAVEL WITH THE ATLASES. The atlases are the fonts' bitmaps in another container, and
 * the fonts' notices (x3270's BSD text, the `3270-12` permission notice, NCD's for `3270-20`)
 * require the notice in all copies. Before B3 the file sat in `assets/`, outside canvas's
 * `files: ["dist", "README.md"]`, and reached no tarball. So: the bake copies it into `dist/`,
 * the GUI bundle copies it into `app/`, and `scripts/pack.mjs` refuses a canvas or gui tarball
 * without it.
 */
export const FONT_LICENCE_FILE = 'LICENSE-3270-font.txt';
```

Find (lines 176-191):
```ts
export function readAtlas(dir: string = here): { geometry: AtlasGeometry; coverage: Uint8Array } {
  try {
    const geometry = JSON.parse(
      readFileSync(join(dir, ATLAS_FILES.geometry), 'utf8')) as AtlasGeometry;
    const coverage = new Uint8Array(readFileSync(join(dir, ATLAS_FILES.coverage)));
    return { geometry, coverage };
  } catch (err) {
```
Replace with:
```ts
/**
 * Read one font's baked atlas from `dir`: `3270` from canvas's own `dist` when neither is given.
 *
 * NAME FIRST, DIRECTORY SECOND. The directory parameter predates fonts, and the GUI bundle needs
 * it (`layout.atlasDir`, see above). An unknown name throws naming the seven fonts before
 * anything is read.
 */
export function readAtlas(
  name: FontName = DEFAULT_FONT,
  dir: string = here,
): { geometry: AtlasGeometry; coverage: Uint8Array } {
  const files = atlasFiles(parseFontName(name, 'readAtlas'));
  try {
    const geometry = JSON.parse(readFileSync(join(dir, files.geometry), 'utf8')) as AtlasGeometry;
    const coverage = new Uint8Array(readFileSync(join(dir, files.coverage)));
    return { geometry, coverage };
  } catch (err) {
```
(The `catch` body below it, with both ENOENT messages, stays exactly as it is.)

`assets.ts` now imports `fonts.ts`. That module imports nothing (Task 1 pins it), so
`module-cycles.test.ts` sees one new edge and no cycle. `assets.ts` is Node-only and stays out
of `BROWSER_MODULES`.

- [ ] **Step 5: Export the new names from the barrel**

In `packages/canvas/src/index.ts`, find:
```ts
export { assetDir, readAtlas, ATLAS_FILES, BROWSER_MODULES } from './assets.js';
```
Replace with:
```ts
// One atlas per font: `atlasFiles(name)` is the naming rule, `ALL_ATLAS_FILES` the fourteen the
// GUI bundle copies, and `FONT_LICENCE_FILE` the notice that must travel with them. `ATLAS_FILES`
// (the single pre-B3 pair) is gone.
export {
  assetDir, readAtlas, atlasFiles, ALL_ATLAS_FILES, FONT_LICENCE_FILE, BROWSER_MODULES,
} from './assets.js';
```

- [ ] **Step 6: Replace the bake script**

Replace the whole of `packages/canvas/scripts/build-atlas.mjs` with:

```js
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
```

- [ ] **Step 7: Move the GUI to the name-taking `readAtlas`**

In `packages/gui/src/main.ts`, find:
```ts
import { drawList, blankColumns, extractText, readAtlas } from '@tn3270/canvas';
```
Replace with:
```ts
import { drawList, blankColumns, extractText, readAtlas, DEFAULT_FONT } from '@tn3270/canvas';
```
Find:
```ts
    atlas = readAtlas(layout.atlasDir);
```
Replace with:
```ts
    // The default font until Task 9 makes the font a choice. Name first, directory second.
    atlas = readAtlas(DEFAULT_FONT, layout.atlasDir);
```
(If this edit is missed, the build fails in `packages/gui` with an `error TS2345` at this call:
`layout.atlasDir`, a `string | undefined`, is not assignable to the `FontName` parameter. That
failure is the check that this caller moved.)

- [ ] **Step 8: Bundle and verify every atlas and the licence**

In `packages/gui/scripts/bundle.mjs`, find:
```js
 *  - the documents themselves, `ui.css`, and the atlas (`atlas.{json,bin}`, from canvas's own
 *    `assetDir()` -- the package that owns them answers where they are).
```
Replace with:
```js
 *  - the documents themselves, `ui.css`, every font's atlas (`ALL_ATLAS_FILES`) and the fonts'
 *    licence (`FONT_LICENCE_FILE`), from canvas's own `assetDir()` -- the package that owns them
 *    answers where they are. The licence must travel with the atlases (see `assets.ts`).
```
Find:
```js
import { assetDir, ATLAS_FILES } from '@tn3270/canvas';
```
Replace with:
```js
import { assetDir, ALL_ATLAS_FILES, FONT_LICENCE_FILE } from '@tn3270/canvas';
```
Find:
```js
  // --- atlas, read from the package that bakes it, named by the constant `readAtlas` reads with
  for (const f of Object.values(ATLAS_FILES)) {
```
Replace with:
```js
  // --- every font's atlas and the fonts' licence, from the package that bakes them, named by
  // the constants `readAtlas` reads with
  for (const f of [...ALL_ATLAS_FILES, FONT_LICENCE_FILE]) {
```
(The two lines inside the loop, `need(...)` and `copyFileSync(...)`, stay as they are.)

In `packages/gui/scripts/bundleVerify.mjs`, find:
```js
import { ATLAS_FILES } from '@tn3270/canvas';
```
Replace with:
```js
import { ALL_ATLAS_FILES, FONT_LICENCE_FILE } from '@tn3270/canvas';
```
Find:
```js
 * `layout.document(...)`/`layout.preload(...)` `src/main.ts` asks for is present; both atlas files
 * named by `@tn3270/canvas`'s `ATLAS_FILES` are present; and `main.js` kept no unresolved `require`
```
Replace with:
```js
 * `layout.document(...)`/`layout.preload(...)` `src/main.ts` asks for is present; every atlas file
 * named by `@tn3270/canvas`'s `ALL_ATLAS_FILES`, and its `FONT_LICENCE_FILE`, are present; and
 * `main.js` kept no unresolved `require`
```
Find:
```js
  // The atlas: main reads it with `readAtlas(layout.atlasDir)`, i.e. from app/, by these names. A
  // bundle missing one starts, opens a window and then shows only the incomplete-install error.
  for (const f of Object.values(ATLAS_FILES)) {
    if (!existsSync(join(outDir, f))) problems.push(`readAtlas reads ${f}, which is not in app/`);
  }
```
Replace with:
```js
  // The atlases: main reads them with `readAtlas(font, layout.atlasDir)`, i.e. from app/, by these
  // names. A bundle missing one starts, opens a window and then shows only the incomplete-install
  // error -- for the default font at once, for any other only when the user picks it.
  for (const f of ALL_ATLAS_FILES) {
    if (!existsSync(join(outDir, f))) problems.push(`readAtlas reads ${f}, which is not in app/`);
  }
  // The fonts' notices must be in every copy of the atlases; nothing at run time would notice.
  if (!existsSync(join(outDir, FONT_LICENCE_FILE))) {
    problems.push(`${FONT_LICENCE_FILE} is not in app/, and the fonts' notices must ship with their atlases`);
  }
```

- [ ] **Step 9: Update the bundle and gateway tests' atlas names**

In `packages/gui/test/bundleAssets.test.ts`, add after line 4 (`import { dirname, join, resolve } from 'node:path';`):
```ts
import { ALL_ATLAS_FILES, FONT_LICENCE_FILE } from '@tn3270/canvas';
```
Find:
```ts
    for (const f of ['atlas.json', 'atlas.bin', 'preload.cjs', 'ui.css', 'icon.png']) {
      expect(existsSync(join(app, f)), f).toBe(true);
    }
```
Replace with:
```ts
    // Two names typed out, so a wrong naming rule cannot pass by agreeing with itself, then all
    // fourteen and the fonts' licence.
    for (const f of ['atlas-3270.json', 'atlas-3270gt32.bin', ...ALL_ATLAS_FILES, FONT_LICENCE_FILE,
      'LICENSE-3270-font.txt', 'preload.cjs', 'ui.css', 'icon.png']) {
      expect(existsSync(join(app, f)), f).toBe(true);
    }
    // The pre-B3 single atlas must not linger in a bundle.
    expect(existsSync(join(app, 'atlas.bin')), 'atlas.bin').toBe(false);
```

In `packages/web/test/httpstatic.test.ts`, find:
```ts
import { BROWSER_MODULES } from '@tn3270/canvas';
```
Replace with:
```ts
import { ALL_ATLAS_FILES, BROWSER_MODULES, FONT_LICENCE_FILE, assetDir } from '@tn3270/canvas';
```
Find:
```ts
    for (const p of ['/../package.json', '/../../etc/passwd', '/main.js', '/atlas.bin',
```
Replace with:
```ts
    for (const p of ['/../package.json', '/../../etc/passwd', '/main.js', '/atlas-3270.bin',
```
Find:
```ts
  it('does NOT serve the atlas, which travels over the socket instead', () => {
    // Keeping the renderer's contract identical to the IPC path is the reason; a served atlas
    // would be a second way to get it and a second thing to keep in step.
    expect(resolveAsset('/atlas.json')).toBeUndefined();
  });
```
Replace with:
```ts
  it('does NOT serve any atlas, which travels over the socket instead, nor the font licence', () => {
    // Keeping the renderer's contract identical to the IPC path is the reason; a served atlas
    // would be a second way to get it and a second thing to keep in step. EACH NAME IS FIRST SHOWN
    // TO EXIST in canvas's dist: refusing a file nobody has (the pre-B3 `/atlas.json`, after the
    // rename) passes whatever the table holds.
    const files = [...ALL_ATLAS_FILES, FONT_LICENCE_FILE];
    expect(files).toHaveLength(15);
    for (const f of files) {
      expect(existsSync(join(assetDir(), f)), `${f} is not in canvas's dist: run npm run build`).toBe(true);
      expect(resolveAsset(`/${f}`), `for /${f}`).toBeUndefined();
    }
  });
```

- [ ] **Step 10: Build, then run the changed tests and the typecheck**

Run: `npm run build`
Expected: exits 0. The canvas step prints, in this order (two more `removed` lines appear the
first time on a tree that still holds the pre-B3 files):
```
atlas 3270: 431 glyphs (0 from 3270), 9x14 cells, 54306 bytes
atlas 3270gt8: 431 glyphs (119 from 3270), 5x8 cells, 17240 bytes
atlas 3270-12: 431 glyphs (117 from 3270), 7x12 cells, 36204 bytes
atlas 3270gt16: 431 glyphs (119 from 3270), 9x16 cells, 62064 bytes
atlas 3270-20: 431 glyphs (119 from 3270), 10x20 cells, 86200 bytes
atlas 3270gt24: 431 glyphs (119 from 3270), 14x24 cells, 144816 bytes
atlas 3270gt32: 431 glyphs (119 from 3270), 18x32 cells, 248256 bytes
atlas: removed dist/atlas.bin, which no font bakes
atlas: removed dist/atlas.json, which no font bakes
```
A second `npm run build` prints the seven `atlas <name>` lines and no `removed` line.

Run: `npm test -- packages/canvas/test/assets.test.ts packages/canvas/test/bake.test.ts packages/canvas/test/drawlist.test.ts packages/canvas/test/blit.test.ts`
Expected: all four files pass; `assets.test.ts` 13 tests and `bake.test.ts` 11.

Run: `npm test -- packages/canvas packages/web/test/httpstatic.test.ts`
Expected: everything passes. `module-cycles.test.ts` and `renderer-imports.test.ts` pass
unchanged. `bundleAssets.test.ts` is NOT run here: this dev tree has a `packages/gui/app/BUNDLED`
from before this task (its `app/` holds `atlas.bin`/`atlas.json`), so the test would run against
that stale bundle and fail `has a manifest Electron can start from` on `atlas-3270.json`. Step 11
rebuilds the bundle and runs it.

Run: `npm run typecheck`
Expected: exits 0. (This typechecks the tests, including the `'big' as FontName` casts; a string-literal assertion to the `FontName` union compiles, checked with this repo's tsc.)

- [ ] **Step 11: Bundle, then prove the default look did not move**

Run: `npm run bundle:gui`
Expected: `bundled 51 files into packages/gui/app`. That is 38 today, minus `atlas.bin` and
`atlas.json`, plus the fourteen atlases and the licence.

Run: `npm test -- packages/gui/test/bundleAssets.test.ts`
Expected: `Tests  3 passed (3)`.

Run: `node packages/gui/scripts/shot.mjs`
Expected: `ok       synthetic-ispf`, `ok       synthetic-ispf-green`, then `2/2 goldens matched`.
This passes on the existing goldens because `atlas-3270` is byte-identical to the old atlas.
Never pass `--update` here: a mismatch is a defect in this task.

Run: `node packages/web/scripts/browser-shot.mjs`
Expected: `ok       synthetic-ispf: the served page is pixel-identical to the GUI golden (...)`, exit 0.

- [ ] **Step 12: Commit the atlases**

```bash
git add packages/canvas/scripts/build-atlas.mjs packages/canvas/src/assets.ts packages/canvas/src/index.ts \
  packages/canvas/test/assets.test.ts packages/canvas/test/bake.test.ts \
  packages/canvas/test/drawlist.test.ts packages/canvas/test/blit.test.ts \
  packages/gui/src/main.ts packages/gui/scripts/bundle.mjs packages/gui/scripts/bundleVerify.mjs \
  packages/gui/test/bundleAssets.test.ts packages/web/test/httpstatic.test.ts
git commit -m "canvas: bake seven atlases, one per font, all on 3270's index

build-atlas.mjs bakes dist/atlas-<name>.{bin,json} for each FONT_NAMES
entry and fills each code a font lacks from 3270 through fillGlyph, so
all seven atlases share 3270's 431-code index. 3270's atlas is
byte-identical to the old atlas.bin. The bake copies
LICENSE-3270-font.txt into dist/, so the fonts' notices ship in the npm
tarball and the GUI bundle, and it deletes the pre-B3 atlas.{bin,json}.

assets.ts: atlasFiles(name), ALL_ATLAS_FILES, FONT_LICENCE_FILE and
readAtlas(name = '3270', dir), with a run-time name check. ATLAS_FILES
is gone. The GUI reads DEFAULT_FONT for now, and the bundle copies and
verifies all fourteen atlases plus the licence.

Generated with AI

Co-Authored-By: SLAC AI"
```

- [ ] **Step 13: Controls: each new canvas test fails on the defect it targets**

Committed above, so `git checkout -- <file>` restores safely. Each bake mutation needs
`npm run build` (the tests read the baked `dist/`). EVERY Restore below rebuilds too, the
`assets.ts` ones included: the checkout bumps the source's mtime while `dist/` still holds the
mutated build, so without it `dist/` is OLDER than `src/` (and, after (g), still serves the
mutated `BROWSER_MODULES`), and (h)'s `npm run bundle:gui` would refuse with `packages/canvas/dist
is OLDER than packages/canvas/src ...: run npm run build`.

(a) Destination descent ignored. In `build-atlas.mjs` change
`glyph = fillGlyph(base.glyphs.get(code), base, font);` to
`glyph = fillGlyph(base.glyphs.get(code), base, { width: font.width, height: font.height, descent: 0 });`.
Run: `npm run build && npm test -- packages/canvas/test/bake.test.ts`
Expected: `Tests  2 failed | 9 passed (11)`. The two failures are `draws 3270gt16's CG 313 ...`
(the glyph lands at row 2, not 1) and `draws 3270gt32's CG 313 at 2x ...` (at row 4, not 2).
The stretch test passes, because a stretch does not use the descent.
Restore: `git checkout -- packages/canvas/scripts/build-atlas.mjs && npm run build`.

(b) Native glyphs overwritten. Change `let glyph = font.glyphs.get(code);` to
`let glyph = name === DEFAULT_FONT ? font.glyphs.get(code) : undefined;`.
Run: `npm run build && npm test -- packages/canvas/test/bake.test.ts`
Expected: `Tests  1 failed | 10 passed (11)`, failing `keeps 3270gt16's OWN glyph for a code it
has (CG 2, euro), ...`.
Restore: `git checkout -- packages/canvas/scripts/build-atlas.mjs && npm run build`.

(c) Each font indexed by its own codes (the pre-B3 rule applied per font). In `bake(name)`,
insert as its first line `const codes = [...(name === DEFAULT_FONT ? base : readFont(name)).glyphs.keys()].sort((a, b) => a - b); const index = {}; codes.forEach((code, i) => { index[code] = i; }); const cols = codes.length;`.
Run: `npm run build && npm test -- packages/canvas/test/bake.test.ts`
Expected: `Tests  4 failed | 7 passed (11)`. The four are `gives every font 3270's 431 codes
...` (`expected [ 5, 8, 312 ] to deeply equal [ 5, 8, 431 ]`) and the three `CG 313` tests
(`atlas-3270gt16 has no column for CG 313`). The euro test passes: CG 2 is column 2 either way.
Restore: `git checkout -- packages/canvas/scripts/build-atlas.mjs && npm run build`.

(d) Licence not copied. Delete the `copyFileSync(join(assets, FONT_LICENCE_FILE), ...)` line,
then `rm packages/canvas/dist/LICENSE-3270-font.txt` (a copy from the last build would
otherwise remain).
Run: `npm run build && npm test -- packages/canvas/test/bake.test.ts`
Expected: `Tests  3 failed | 8 passed (11)`: `leaves exactly the fourteen atlases and the
licence ...`, `copies the fonts' licence into dist ...` (ENOENT) and `ships the licence beside
all fourteen atlases ...` (`expected [...] to include 'dist/LICENSE-3270-font.txt'`).
Restore: `git checkout -- packages/canvas/scripts/build-atlas.mjs && npm run build` The rebuild
recreates `dist/LICENSE-3270-font.txt`.

(e) The pre-B3 special case. In `assets.ts` `atlasFiles`, insert this line before its `return`:
```ts
  if (font === '3270') return Object.freeze({ geometry: 'atlas.json', coverage: 'atlas.bin' });
```
Run: `npm test -- packages/canvas/test/assets.test.ts`
Expected: `Tests  3 failed | 10 passed (13)`: `atlasFiles names one pair per font by ONE rule
...`, `ALL_ATLAS_FILES is all fourteen ...`, and `readAtlas reads the named font ... 3270 when
none is named` (the built dist holds no `atlas.json`).
Restore: `git checkout -- packages/canvas/src/assets.ts && npm run build`.

(f) The run-time guard bypassed in `readAtlas`. Change
`const files = atlasFiles(parseFontName(name, 'readAtlas'));` to `const files = atlasFiles(name);`.
Run: `npm test -- packages/canvas/test/assets.test.ts`
Expected: `Tests  1 failed | 12 passed (13)`, failing `readAtlas refuses a name that is not a font
...`. The message now names `atlasFiles`, not `readAtlas`.
Restore: `git checkout -- packages/canvas/src/assets.ts && npm run build`.

(g) The gateway serves an atlas. Append `'atlas-3270gt16.json',` to `BROWSER_MODULES` in
`assets.ts`.
Run: `npm run build && npm test -- packages/web/test/httpstatic.test.ts`
Expected: `does NOT serve any atlas ...` fails (`for /atlas-3270gt16.json: expected { file: ...,
type: ... } to be undefined`), and `serves every module canvas declares a browser needs` fails
(`expected 11 to be 10`). Any other failure must name `atlas-3270gt16.json`.
Restore: `git checkout -- packages/canvas/src/assets.ts && npm run build`.

(h) The bundle loses the licence or an atlas. Run
`rm packages/gui/app/LICENSE-3270-font.txt packages/gui/app/atlas-3270gt24.bin`, then
`node --input-type=module -e "const m = await import('./packages/gui/scripts/bundleVerify.mjs'); m.verify('packages/gui/app')"`.
Expected: it throws `BundleError: app/ is not self-contained:` listing
`readAtlas reads atlas-3270gt24.bin, which is not in app/` and
`LICENSE-3270-font.txt is not in app/, and the fonts' notices must ship with their atlases`.
Restore: `npm run bundle:gui` (prints `bundled 51 files into packages/gui/app`). This works only
because every Restore above rebuilt: (d)'s rebuild also recreated `dist/LICENSE-3270-font.txt`.

(i) A stale pre-B3 file. Run `touch packages/canvas/dist/atlas.json`, then `npm run build`.
Expected: the canvas step prints `atlas: removed dist/atlas.json, which no font bakes`, and
`npm test -- packages/canvas/test/bake.test.ts` passes 11/11.

After the last one: `npm run build`, then `git status --short` shows nothing.

- [ ] **Step 14: Write the failing staleness tests**

First give `scripts/freshness.mjs` the one reader of the bake's imports, so this test and
`bakeStaleness` (Step 16) cannot disagree about them. It is a pure text helper; the check that
uses it comes in Step 16, so the tests below still fail in Step 15. Append to the end of
`scripts/freshness.mjs`:
```js

/**
 * The `../dist/<module>.js` files a bake script imports, from its text: `['bdf.js', ...]` in
 * source order. ONLY WHOLE `import ... from '../dist/...';` LINES COUNT. A looser
 * `/from '\.\.\/dist\/([^']+)'/g` also matched the bake's own docblock, which quoted such a
 * clause, and yielded a fifth "input" named `<module>.js` (review, 2026-12-01). One reader, used by
 * `bakeStaleness` and by `xvfbStaleness.test.ts`, so the two cannot drift.
 */
export function bakeImports(text) {
  return [...text.matchAll(/^import\s[^\n]*\sfrom '\.\.\/dist\/([^']+)';?\s*$/gm)].map((m) => m[1]);
}
```
Create `scripts/freshness.d.mts` (without it the test's import fails `npm run typecheck` with
TS7016):
```ts
/** Types for `freshness.mjs`, so the tests that import it are typechecked too. */
export interface DistProblem {
  why: string;
  forceHint: string;
}
export function newest(dir: string, ...suffixes: string[]): number;
export function distStaleness(packagesRoot: string, pkgs: readonly string[]): DistProblem | undefined;
export function bakeImports(text: string): string[];
```

Then in `packages/gui/test/xvfbStaleness.test.ts`, find:
```ts
import {
  mkdtempSync, mkdirSync, writeFileSync, utimesSync, rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
```
Replace with:
```ts
import {
  mkdtempSync, mkdirSync, readFileSync, writeFileSync, utimesSync, rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bakeImports } from '../../../scripts/freshness.mjs';
```
Append to the end of the file:

```ts
/**
 * canvas's BAKED atlases (`dist/atlas-*.bin`) go stale through inputs the src-vs-dist check never
 * looks at: a BDF, the licence, `scripts/build-atlas.mjs`, or a module the bake imports that a
 * bare `tsc --build` recompiled. `dist/atlas-3270.bin` is the stamp (the bake writes it last).
 *
 * The temp tree's bake script is the REAL script's text, because `bakeStaleness` reads the bake's
 * `../dist/*.js` imports out of the script it finds, through the same `bakeImports` this file
 * reads them with. A tree with no bake script is not checked,
 * which is why every case above, whose canvas has none, is unaffected.
 */
const BAKE_SCRIPT = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'canvas', 'scripts', 'build-atlas.mjs'), 'utf8');
const BAKE_IMPORTS: string[] = bakeImports(BAKE_SCRIPT);
const STALE_BAKE = 'so the baked atlases are stale';

/** canvas's bake inputs at `inputsAt`, and its stamp `dist/atlas-3270.bin` at `stampAt` (none when undefined). */
function makeBake(pkgRoot: string, inputsAt: number, stampAt: number | undefined): void {
  const put = (rel: string, body: string, at: number): void => {
    const p = join(pkgRoot, 'canvas', rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, body);
    utimesSync(p, at, at);
  };
  put('scripts/build-atlas.mjs', BAKE_SCRIPT, inputsAt);
  for (const f of ['3270.bdf', '3270gt16.bdf', 'LICENSE-3270-font.txt']) put(`assets/${f}`, '', inputsAt);
  for (const f of BAKE_IMPORTS) put(`dist/${f}`, '', inputsAt);
  if (stampAt !== undefined) put('dist/atlas-3270.bin', '', stampAt);
}
const touch = (p: string, at: number): void => { utimesSync(p, at, at); };

describe('staleness() -- the baked atlases', () => {
  let tmp: string | undefined;
  afterEach(() => { if (tmp !== undefined) rmSync(tmp, { recursive: true, force: true }); });

  /** A fresh dist-mode tree: gui and canvas compiled at 2000, the bake's inputs at 2000, the stamp at 3000. */
  const fresh = (): string => {
    tmp = root();
    const main = makePackage(tmp, 'gui', 1000, 2000);
    makePackage(tmp, 'canvas', 1000, 2000);
    makeBake(tmp, 2000, 3000);
    return main;
  };

  it('passes when every bake input is older than dist/atlas-3270.bin', () => {
    expect(staleness(fresh(), ['gui', 'canvas'], tmp)).toBeUndefined();
  });

  it('refuses when a BDF is newer than the baked atlases', () => {
    const main = fresh();
    touch(join(tmp!, 'canvas', 'assets', '3270gt16.bdf'), 4000);
    expect(staleness(main, ['gui', 'canvas'], tmp)).toEqual({
      why: `packages/canvas/assets/3270gt16.bdf is NEWER than packages/canvas/dist/atlas-3270.bin, ${STALE_BAKE}`,
      fix: 'run: npm run build',
    });
  });

  it('refuses when the font licence is newer than the baked atlases', () => {
    const main = fresh();
    touch(join(tmp!, 'canvas', 'assets', 'LICENSE-3270-font.txt'), 4000);
    expect(staleness(main, ['gui', 'canvas'], tmp)?.why).toBe(
      `packages/canvas/assets/LICENSE-3270-font.txt is NEWER than packages/canvas/dist/atlas-3270.bin, ${STALE_BAKE}`);
  });

  it('refuses when build-atlas.mjs is newer than the baked atlases', () => {
    const main = fresh();
    touch(join(tmp!, 'canvas', 'scripts', 'build-atlas.mjs'), 4000);
    expect(staleness(main, ['gui', 'canvas'], tmp)?.why).toBe(
      `packages/canvas/scripts/build-atlas.mjs is NEWER than packages/canvas/dist/atlas-3270.bin, ${STALE_BAKE}`);
  });

  it('refuses when a module the bake imports was recompiled after the bake (a bare tsc --build)', () => {
    // The four the bake imports today, typed out: a fifth must be seen here, or this list is stale.
    expect([...BAKE_IMPORTS].sort()).toEqual(['assets.js', 'bdf.js', 'fillGlyph.js', 'fonts.js']);
    for (const f of BAKE_IMPORTS) {
      const main = fresh();
      touch(join(tmp!, 'canvas', 'dist', f), 4000);
      expect(staleness(main, ['gui', 'canvas'], tmp)?.why, f).toBe(
        `packages/canvas/dist/${f} is NEWER than packages/canvas/dist/atlas-3270.bin, ${STALE_BAKE}`);
      rmSync(tmp!, { recursive: true, force: true });
    }
    tmp = undefined;
  });

  it('refuses when canvas was compiled but never baked (a scoped build)', () => {
    tmp = root();
    const main = makePackage(tmp, 'gui', 1000, 2000);
    makePackage(tmp, 'canvas', 1000, 2000);
    makeBake(tmp, 2000, undefined);
    expect(staleness(main, ['gui', 'canvas'], tmp)?.why).toBe(
      'there is no packages/canvas/dist/atlas-3270.bin, so the glyph atlases were never baked '
      + '(a scoped build compiles canvas without baking it)');
  });

  it("app mode: refuses when canvas's atlases were rebaked after app/BUNDLED", () => {
    tmp = root();
    for (const pkg of BUNDLE_PACKAGES) makePackage(tmp, pkg, 1000, 2000);
    makeGuiFiles(tmp, 1000);
    makeBake(tmp, 2000, 2500);
    const main = makeApp(tmp, { mainAt: 3000, markerAt: 3000 });
    expect(staleness(main, ['gui'], tmp)).toBeUndefined();
    // Rebaked (a BDF changed, `npm run build` ran), never re-bundled: no .js moved, only the atlas.
    touch(join(tmp, 'canvas', 'dist', 'atlas-3270.bin'), 4000);
    expect(staleness(main, ['gui'], tmp)?.why).toBe('packages/canvas/dist is NEWER than app/BUNDLED, so the bundle is stale');
  });
});
```

- [ ] **Step 15: Run them and see six fail**

Run: `npm test -- packages/gui/test/xvfbStaleness.test.ts`
Expected: `Tests  6 failed | 11 passed (17)`. The ten existing tests and `passes when every
bake input is older ...` pass. The six refusals fail with
`expected undefined to deeply equal { why: ..., fix: ... }` or `expected undefined to be '...'`.
The app-mode case passes its first assertion and fails its second.

- [ ] **Step 16: Teach freshness about the bake, and the bundle about baked files**

In `scripts/freshness.mjs`, find:
```js
import { existsSync, readdirSync, statSync } from 'node:fs';
```
Replace with:
```js
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
```
Find (inside `distStaleness`):
```js
        forceHint: `  (if that reports everything up to date, only a timestamp moved: ` +
          `npx tsc --build --force packages/${pkg})`,
      };
    }
  }
  return undefined;
}
```
Replace with:
```js
        forceHint: `  (if that reports everything up to date, only a timestamp moved: ` +
          `npx tsc --build --force packages/${pkg})`,
      };
    }
    if (pkg === 'canvas') {
      const baked = bakeStaleness(packagesRoot);
      if (baked !== undefined) return baked;
    }
  }
  return undefined;
}

/** The bake's stamp, relative to `packages/canvas`: `build-atlas.mjs` writes it after everything else. */
const BAKE_STAMP = 'dist/atlas-3270.bin';
const BAKE_SCRIPT = 'scripts/build-atlas.mjs';

/**
 * Whether canvas's BAKED atlases are older than what they are baked from: `{ why, forceHint }`,
 * or `undefined`. `distStaleness` calls it for `canvas`, so every caller (the harnesses'
 * `staleness()`, `bundle.mjs`, `bundleStaleness`, `pack.mjs`) gets it without naming it.
 *
 * WHY: the check above compares `.ts` with `.js` and nothing else. `scripts/build-atlas.mjs` bakes
 * `dist/atlas-*.bin` from `assets/*.bdf` through `fillGlyph`, so before B3 a changed BDF, a
 * changed bake script, or a bare `tsc --build` after a change to the fill rule left the atlases
 * stale and every check passing. A harness then measured the OLD atlases (spec 2026-11-30,
 * Amendment item 7).
 *
 * THE STAMP IS `dist/atlas-3270.bin`, written LAST by the bake, so a bake that dies part way
 * leaves it older than its inputs.
 *
 * THE INPUTS ARE READ FROM THE SCRIPT: the script itself, every file in `assets/`, and each
 * `../dist/<module>.js` it imports, found by `bakeImports` (whole import lines only). A retyped
 * list of the bake's imports would miss the next one. Cost: this tsc (7.0.2) re-emits EVERY
 * canvas `dist/*.js` when a core or frontend `.d.ts` changes, even when the canvas output is
 * byte-identical, so a scoped build (`npm run build -w @tn3270/gui`) or `npm run typecheck` run
 * after such a change, before `npm run build`, reports the atlases stale although no bake input
 * changed (measured 2026-12-01). An `assets.ts` edit only `tsc --build` compiled is reported
 * stale the same way. `npm run build` is the fix either way.
 *
 * A TREE WITHOUT THE BAKE SCRIPT IS NOT CHECKED, which keeps `xvfbStaleness.test.ts`'s temp trees
 * out of it unless they ask for it.
 */
export function bakeStaleness(packagesRoot) {
  const canvas = join(packagesRoot, 'canvas');
  const script = join(canvas, ...BAKE_SCRIPT.split('/'));
  if (!existsSync(script)) return undefined;
  const stamp = join(canvas, ...BAKE_STAMP.split('/'));
  if (!existsSync(stamp)) {
    return {
      why: `there is no packages/canvas/${BAKE_STAMP}, so the glyph atlases were never baked `
        + '(a scoped build compiles canvas without baking it)',
      forceHint: '',
    };
  }
  const bakedAt = statSync(stamp).mtimeMs;
  const assets = join(canvas, 'assets');
  const inputs = [
    BAKE_SCRIPT,
    ...(existsSync(assets) ? readdirSync(assets).sort().map((f) => `assets/${f}`) : []),
    ...bakeImports(readFileSync(script, 'utf8')).map((f) => `dist/${f}`),
  ];
  for (const rel of inputs) {
    const p = join(canvas, ...rel.split('/'));
    if (existsSync(p) && statSync(p).mtimeMs > bakedAt) {
      return {
        why: `packages/canvas/${rel} is NEWER than packages/canvas/${BAKE_STAMP}, so the baked atlases are stale`,
        forceHint: '',
      };
    }
  }
  return undefined;
}
```

In `scripts/freshness.d.mts`, append:
```ts
export function bakeStaleness(packagesRoot: string): DistProblem | undefined;
```

In `packages/gui/scripts/bundleVerify.mjs` (`bundleStaleness`, hop 2), find:
```js
    if (newest(join(packagesRoot, pkg, 'dist'), '.js', '.cjs') > bundledAt) {
```
Replace with:
```js
    // `.bin` and `.txt` too: a rebake (a BDF changed) moves canvas's atlases and the copied font
    // licence without touching one `.js`, and `app/` holds copies of both. The bake rewrites all
    // fourteen atlases and the licence on EVERY `npm run build`, so after any build an app-mode
    // run (TN3270_GUI_MAIN=app) or `pack:npm` refuses until `npm run bundle:gui`. Before B3 a no-op
    // rebuild left the bundle fresh. Do not make the bake skip unchanged writes to avoid this: the
    // stamp would then freeze, and a touched-but-unchanged BDF would read as stale forever.
    if (newest(join(packagesRoot, pkg, 'dist'), '.js', '.cjs', '.bin', '.txt') > bundledAt) {
```

- [ ] **Step 17: Run the staleness tests, then prove it on the real tree**

Run: `npm test -- packages/gui/test/xvfbStaleness.test.ts`
Expected: `Tests  17 passed (17)`.

Run: `node packages/gui/scripts/shot.mjs`
Expected: `2/2 goldens matched` (the real tree is fresh: the bake ran after tsc).

Run: `touch packages/canvas/assets/3270gt16.bdf && node packages/gui/scripts/shot.mjs; echo "exit $?"`
Expected:
```
entry: dist (.../packages/gui/dist/main.js)
FAIL packages/canvas/assets/3270gt16.bdf is NEWER than packages/canvas/dist/atlas-3270.bin, so the baked atlases are stale
     run: npm run build
exit 1
```
Then `npm run build` and run `node packages/gui/scripts/shot.mjs` again: `2/2 goldens matched`.
(`touch` moves only an mtime, so `git status --short` stays clean.)

- [ ] **Step 18: Make `pack.mjs` refuse a tarball without the fonts' licence**

In `scripts/pack.mjs`, find:
```js
 * AND AFTER PACKING, each tarball must contain `package/LICENSE`: npm takes a LICENSE only from the
 * package directory, so before the tracked copies (2026-11-08) all eight packed without one and
 * `npm pack` said nothing. Read from the tarball itself, the thing that gets published.
```
Replace with:
```js
 * AND AFTER PACKING, each tarball must contain `package/LICENSE`: npm takes a LICENSE only from the
 * package directory, so before the tracked copies (2026-11-08) all eight packed without one and
 * `npm pack` said nothing. Read from the tarball itself, the thing that gets published. canvas
 * and gui must ALSO carry every font atlas and `LICENSE-3270-font.txt` beside them (`dist/` and
 * `app/`): the fonts' notices require it in every copy, and before B3 no tarball had it
 * (`requiredEntries`).
```
Find:
```js
import { distStaleness } from './freshness.mjs';
```
Replace with:
```js
import { ALL_ATLAS_FILES, FONT_LICENCE_FILE } from '@tn3270/canvas';
import { distStaleness } from './freshness.mjs';
```
Find:
```js
/** Every entry path in a .tgz: `readTar`'s keys, in archive order. */
```
Replace with:
```js
/**
 * The entries a published tarball must hold, beyond what npm decides: `package/LICENSE` for all,
 * and for the two packages that ship the fonts' atlases, every atlas plus the fonts' licence in
 * the directory they ship from (canvas `dist/`, gui `app/`).
 */
export function requiredEntries(name) {
  const fonts = [...ALL_ATLAS_FILES, FONT_LICENCE_FILE];
  if (name === '@tn3270/canvas') return ['package/LICENSE', ...fonts.map((f) => `package/dist/${f}`)];
  if (name === '@tn3270/gui') return ['package/LICENSE', ...fonts.map((f) => `package/app/${f}`)];
  return ['package/LICENSE'];
}

/** Every entry path in a .tgz: `readTar`'s keys, in archive order. */
```
Find:
```js
    if (!tarEntries(join(out, name)).includes('package/LICENSE')) {
      die(`${name} has no package/LICENSE: copy the root LICENSE into packages/${dir}/`);
    }
```
Replace with:
```js
    const entries = tarEntries(join(out, name));
    if (!entries.includes('package/LICENSE')) {
      die(`${name} has no package/LICENSE: copy the root LICENSE into packages/${dir}/`);
    }
    const missing = requiredEntries(m.name).filter((e) => !entries.includes(e));
    if (missing.length > 0) {
      die(`${name} is missing ${missing.join(', ')}: run npm run build (the canvas bake writes them) `
        + 'and npm run bundle:gui');
    }
```

Run: `npm run bundle:gui && npm run pack:npm`
Expected: `bundled 51 files into packages/gui/app`, then eight tarball names, one per line
(`tn3270-canvas-<version>.tgz`, `tn3270-cli-...`, `tn3270-core-...`, `tn3270-frontend-...`,
`tn3270-gui-...`, `tn3270-node-files-...`, `tn3270-tui-...`, `tn3270-web-...`), exit 0.
(`artifacts/` is gitignored.)

- [ ] **Step 19: Commit staleness and packing**

```bash
git add scripts/freshness.mjs scripts/freshness.d.mts scripts/pack.mjs packages/gui/scripts/bundleVerify.mjs \
  packages/gui/test/xvfbStaleness.test.ts
git commit -m "build: report stale atlases, and refuse a tarball without the font licence

distStaleness now asks bakeStaleness for canvas. A BDF, the licence,
build-atlas.mjs, or a module the bake imports (read from the script's
own import lines) that is newer than dist/atlas-3270.bin, which the bake
writes last, is stale. A canvas that was compiled but never baked is
stale too. bundleStaleness counts .bin and .txt in hop 2, so a rebake
after bundling is seen. Every npm run build rebakes, so after any build
an app-mode run or pack:npm needs npm run bundle:gui first (CI already
runs build, bundle:gui, pack:npm in that order). pack.mjs refuses a
canvas or gui tarball that lacks any atlas or LICENSE-3270-font.txt.

Generated with AI

Co-Authored-By: SLAC AI"
```

- [ ] **Step 20: Controls: the staleness and pack checks fail on their defects**

Committed above.

(a) The bake check unhooked. In `scripts/freshness.mjs` delete the four-line
`if (pkg === 'canvas') { ... }` block inside `distStaleness`.
Run: `npm test -- packages/gui/test/xvfbStaleness.test.ts`
Expected: `Tests  5 failed | 12 passed (17)`. The failures are the BDF, licence, script, import
and never-baked cases. The app-mode case still passes, because its hop-2 check is separate.
Restore: `git checkout -- scripts/freshness.mjs`.

(b) The imports not read from the script. In `bakeStaleness` delete the
`...bakeImports(readFileSync(script, 'utf8')).map(...)` spread line.
Run: `npm test -- packages/gui/test/xvfbStaleness.test.ts`
Expected: `Tests  1 failed | 16 passed (17)`, failing `refuses when a module the bake imports was
recompiled after the bake ...` (`assets.js: expected undefined to be ...`).
Restore: `git checkout -- scripts/freshness.mjs`.

(c) Hop 2 blind to the atlas. In `bundleVerify.mjs` remove `, '.bin', '.txt'` from the `newest`
call.
Run: `npm test -- packages/gui/test/xvfbStaleness.test.ts`
Expected: `Tests  1 failed | 16 passed (17)`, failing `app mode: refuses when canvas's atlases
were rebaked after app/BUNDLED` (`expected undefined to be 'packages/canvas/dist is NEWER than
app/BUNDLED, so the bundle is stale'`).
Restore: `git checkout -- packages/gui/scripts/bundleVerify.mjs`.

(d) A canvas tarball without the licence. Run `rm packages/canvas/dist/LICENSE-3270-font.txt`,
then `npm run pack:npm; echo "exit $?"`.
Expected: `pack: tn3270-canvas-<version>.tgz is missing package/dist/LICENSE-3270-font.txt: run npm
run build (the canvas bake writes them) and npm run bundle:gui` and `exit 1`. (The gui bundle
still holds its own copy. `publishedPackages()` lists `packages/` in directory order, so canvas
normally packs first; if another tarball name prints before the refusal, that is fine.)
Restore: `npm run build && npm run bundle:gui`. The rebuild rebakes, so the bundle is then stale
by design (the app-mode check above) and must be rebuilt.

After the last one, `git status --short` shows nothing.

- [ ] **Step 21: Full gate**

Run: `npm run build && npm run typecheck && npm test`
Expected: exit 0 throughout, and `Tests  <BASELINE + 23> passed` (`bake.test.ts` +11,
`assets.test.ts` +5, `xvfbStaleness.test.ts` +7; skipped counts unchanged, or
`bundleAssets.test.ts` now runs its 3 because a bundle exists).

Run: `node packages/gui/scripts/shot.mjs` and expect `2/2 goldens matched`. Then
`node packages/web/scripts/browser-shot.mjs` and expect `ok       synthetic-ispf: ...`, exit 0.

**Report back:** every place the repo disagreed with the facts above (line numbers, counts,
the 38 to 51 bundle count, the bake's log lines); the control results (Step 13 (a)-(i) and Step
20 (a)-(d)) as observed; and whether `npm pack --dry-run` behaved the same under `npm test` as
when run by hand (the `bake.test.ts` pack case spawns npm from inside vitest).

---

### Task 5: Renderer: a new atlas drops the tint cache

**Why.** Spec Amendment 5. `renderer.ts` keeps one tinted copy of the atlas per colour, in
`const tints = new Map<string, ImageBitmap>()` and `const building = new Set<string>()`
(`packages/canvas/src/renderer.ts:189-190`). Both are keyed by `tintKey(color)` (`blit.ts:92`,
`` `${r},${g},${b}` ``) only, and nothing ever clears them. `onAtlas` (`renderer.ts:343-349`)
replaces `atlas` and `blank` and repaints. After a font switch, every colour already drawn would
therefore blit the OLD font's bitmap with the NEW cell rectangles: wrong glyphs for good, and no
error. There is also a race. A `createImageBitmap` started from the old atlas can resolve after
any clear, and its `.then` would store an old-font bitmap.

**Approach.** `renderer.ts` touches `window` and `document` when its module loads, so no unit test
can import it (see the comments in `packages/canvas/test/renderer-imports.test.ts`). The
cache rule therefore moves into a new module, `packages/canvas/src/tintCache.ts`. It has no DOM
and no imports, and its build step is injected, so a test can drive the race with a fake
`createImageBitmap` that resolves only when the test says so. This follows the
`copyCache.ts`/`blinker.ts` pattern. `renderer.ts` keeps only the wiring, and that wiring is pinned
by a text assertion on the built `dist/renderer.js`, as `renderer-imports.test.ts` already does
for three other renderer call sites. The end-to-end witness is Task 13's
`packages/gui/scripts/font-ladder.mjs`: after a font switch, its screenshot must equal that font's
golden. Neither this task nor any unit test can see the actual pixels.

**A new renderer import is a web-gateway change** (`renderer.ts:32-39`, `assets.ts:81-95`). The
browser loads `renderer.js` as an unbundled module, so `tintCache.js` must be added to
`BROWSER_MODULES`. Otherwise the gateway serves a 404 for it and the page goes black.
`packages/web/test/httpstatic.test.ts`'s graph-closure case catches the omission, so run the WHOLE
suite, not just canvas's.

**Not in this task:** main sending a fresh frame after the new atlas (Task 9). Until that frame
arrives, `onAtlas`'s `paint(last)` draws a list laid out in the old cell size. After this task,
that repaint draws backgrounds only, since the cache is empty. Each tint that then lands repaints
the same old-layout `last` with the NEW font's bitmap, until main's fresh frame (Task 9) replaces
`last`. A font switch while an error message is shown ERASES that message and lifts the click
guard: here, through `onAtlas`'s repaint, and again through Task 9's fresh frame (`onFrame`).
Whether Task 9 should skip the switch while `errored` is set is Task 9's decision. The interfaces contract does not name `tintCache.ts`. It is internal to `canvas`, is
not re-exported from `index.ts`, and changes no contracted signature.

**Files:**
- Create: `packages/canvas/src/tintCache.ts`
- Create: `packages/canvas/test/tintCache.test.ts`
- Modify: `packages/canvas/src/renderer.ts`: the import block (after line 22,
  `import { createBlinker } from './blinker.js';`), the "THE TINT CACHE" header (lines 44-49),
  `tints`/`building`/`tintOf` (lines 189-215), `onAtlas` (lines 343-349), and the
  `copiedFromCache` docstring (lines 577-578), and the runtime-imports list in the header
  (line 33)
- Modify: `packages/canvas/src/assets.ts:101-106` (`BROWSER_MODULES` gains `'tintCache.js'`)
- Modify: `packages/gui/src/preload.cts:20` (the "atlas once" docstring)
- Modify: `packages/web/README.md:235-236` (the renderer's runtime-imports list)
- Test: `packages/canvas/test/renderer-imports.test.ts`: one more named graph edge (after line 65)
  and one new case (before line 224, `it('confirms drawlist.js is NOT in that graph, ...`)
- Test: `packages/web/test/httpstatic.test.ts:88-90`: `BROWSER_MODULES.length` goes from 10 to 11.
  This is an expected edit, not a regression.

Re-read every one of these files before starting. Line numbers were taken at `37b3d22`. Tasks
1-4 do not touch `renderer.ts`, but Task 4 edits `assets.ts` and `httpstatic.test.ts`, so those
line numbers will have moved: match the quoted text, not the line.

- [ ] **Step 0: Record the baseline**

```bash
cd /home/a/athor/git/tn3270
npm run build
npm test 2>&1 | tail -5
```

Expected: the build exits 0, and vitest ends with `Test Files  N passed (N)` and
`Tests  M passed (M)`. Write down N and M. Step 9 expects exactly N+1 files and M+7 tests:
`tintCache.test.ts` adds one file with 6 tests, and `renderer-imports.test.ts` gains 1 test.

- [ ] **Step 1: Write the failing unit test**

Create `packages/canvas/test/tintCache.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { createTintCache } from '../src/tintCache.js';

/**
 * A fake `createImageBitmap`: every call returns a promise that stays pending until the test
 * resolves it by index, so the test decides when each build lands -- including AFTER a reset.
 * The "bitmap" is a string naming the atlas it was built from.
 */
function fakeBuilds(): { build: () => Promise<string>; resolve: (i: number, bitmap: string) => void; calls: () => number } {
  const pending: Array<(bitmap: string) => void> = [];
  return {
    build: () => new Promise<string>((res) => { pending.push(res); }),
    resolve: (i, bitmap) => { pending[i]!(bitmap); },
    calls: () => pending.length,
  };
}

/** Let every settled promise's `.then` run. A macrotask, so all queued microtasks drain first. */
const settle = (): Promise<void> => new Promise((res) => { setTimeout(res, 0); });

const WHITE = '255,255,255';
const GREEN = '0,255,0';

describe('tintCache, one tinted atlas per colour, dropped on a new atlas', () => {
  it('a miss starts ONE build, and its bitmap is returned once it lands', async () => {
    let ready = 0;
    const cache = createTintCache<string>(() => { ready += 1; });
    const f = fakeBuilds();
    expect(cache.get(WHITE, f.build)).toBeUndefined();
    expect(cache.get(WHITE, f.build)).toBeUndefined();   // in flight: no second build
    expect(f.calls()).toBe(1);
    f.resolve(0, '3270:white');
    await settle();
    expect(ready).toBe(1);
    expect(cache.get(WHITE, f.build)).toBe('3270:white');
    expect(f.calls()).toBe(1);
  });

  it('keeps colours apart', async () => {
    const cache = createTintCache<string>(() => {});
    const f = fakeBuilds();
    cache.get(WHITE, f.build);
    cache.get(GREEN, f.build);
    expect(f.calls()).toBe(2);
    f.resolve(1, '3270:green');
    await settle();
    expect(cache.get(GREEN, f.build)).toBe('3270:green');
    expect(cache.get(WHITE, f.build)).toBeUndefined();   // still in flight
    expect(f.calls()).toBe(2);
  });

  // THE FONT-SWITCH DEFECT: a colour already tinted kept the OLD font's bitmap for good.
  it('reset drops a bitmap already built, and the next get builds afresh', async () => {
    const cache = createTintCache<string>(() => {});
    const f = fakeBuilds();
    cache.get(WHITE, f.build);
    f.resolve(0, '3270:white');
    await settle();
    expect(cache.get(WHITE, f.build)).toBe('3270:white');
    cache.reset();
    expect(cache.get(WHITE, f.build)).toBeUndefined();
    expect(f.calls()).toBe(2);
    f.resolve(1, '3270gt16:white');
    await settle();
    expect(cache.get(WHITE, f.build)).toBe('3270gt16:white');
  });

  // A build in flight at the switch must not block the new atlas's build of the same colour.
  it('reset forgets a build in flight, so the next get starts one for the new atlas', () => {
    const cache = createTintCache<string>(() => {});
    const f = fakeBuilds();
    cache.get(WHITE, f.build);
    cache.reset();
    expect(cache.get(WHITE, f.build)).toBeUndefined();
    expect(f.calls()).toBe(2);
  });

  // THE RACE: the old atlas's build lands AFTER the reset and AFTER the new atlas's build started.
  // It must not be stored, must not repaint, and must not cancel the new build's in-flight mark.
  it('an old-atlas build landing after reset is dropped, and the new one still lands', async () => {
    let ready = 0;
    const cache = createTintCache<string>(() => { ready += 1; });
    const f = fakeBuilds();
    cache.get(WHITE, f.build);            // build 0, from the old atlas
    cache.reset();
    cache.get(WHITE, f.build);            // build 1, from the new atlas
    f.resolve(0, '3270:white');
    await settle();
    expect(cache.get(WHITE, f.build)).toBeUndefined();
    expect(f.calls()).toBe(2);            // build 1 is still the one in flight: no third
    expect(ready).toBe(0);
    f.resolve(1, '3270gt16:white');
    await settle();
    expect(cache.get(WHITE, f.build)).toBe('3270gt16:white');
    expect(ready).toBe(1);
  });

  // The same race with no get in between: nothing else would overwrite the stale bitmap.
  it('an old-atlas build landing after reset is dropped even when nothing asked again', async () => {
    const cache = createTintCache<string>(() => {});
    const f = fakeBuilds();
    cache.get(WHITE, f.build);
    cache.reset();
    f.resolve(0, '3270:white');
    await settle();
    expect(cache.get(WHITE, f.build)).toBeUndefined();
    expect(f.calls()).toBe(2);
  });
});
```

- [ ] **Step 2: Run it and see it fail**

```bash
npm test -- packages/canvas/test/tintCache.test.ts
```

Expected: the file fails to load with
`Error: Cannot find module '../src/tintCache.js' imported from .../packages/canvas/test/tintCache.test.ts`
and the summary line `Tests  no tests`.

- [ ] **Step 3: Create the module**

Create `packages/canvas/src/tintCache.ts`:

```ts
/**
 * THE TINTED-ATLAS CACHE, one bitmap per colour, for ONE atlas at a time. 2026-12-01 (B3).
 *
 * The atlas is coverage, not colour, so `renderer.ts` builds one tinted copy per colour on first
 * use (`createImageBitmap`, which is asynchronous) and keeps it. A 3279 has sixteen colours, so
 * the cache is bounded by the palette.
 *
 * KEYED BY COLOUR ALONE, WHICH IS WHY `reset()` EXISTS. Until B3 there was only one atlas per
 * session and the cache was never cleared. A font switch sends a second atlas, and without a reset
 * every colour already drawn would go on blitting the OLD font's bitmap with the NEW cell
 * rectangles: wrong glyphs, permanently, and no error.
 *
 * THE GENERATION, NOT TIMING, KEEPS A STALE BUILD OUT, the same idea as `copyCache.ts`. A build
 * started before a `reset()` can resolve after it. Its result must not be stored: it would
 * reinstate the old font. It must not repaint: there is nothing new to show. And it must not clear
 * the in-flight mark that a build for the NEW atlas, for the same colour, has set meanwhile:
 * that would start a duplicate. So the result is discarded unless the generation it started
 * under is still current, and the discard comes BEFORE any other effect.
 *
 * DOM-FREE AND WITH NO IMPORTS, like `blinker.ts`, so `tintCache.test.ts` drives it under
 * `environment: 'node'` with a fake build. Served to the browser from `BROWSER_MODULES`
 * (`assets.ts`), since `renderer.ts` imports it.
 *
 * NOT HANDLED, as before this module existed: a build that REJECTS leaves its key marked in
 * flight for the current atlas, so that colour is skipped until the next `reset()`.
 * `createImageBitmap` of a well-formed `ImageData` is not known to reject.
 */
export interface TintCache<B> {
  /**
   * The bitmap for `key` under the current atlas, or `undefined` while there is none. The first
   * miss for a key calls `build` SYNCHRONOUSLY, so it reads the atlas the caller holds now. Later
   * misses while that build is in flight call nothing. When the build lands under the same
   * generation, the bitmap is stored and `onReady` runs.
   */
  get(key: string, build: () => Promise<B>): B | undefined;
  /** A new atlas: forget every bitmap and every build in flight, and bump the generation. */
  reset(): void;
}

export function createTintCache<B>(onReady: () => void): TintCache<B> {
  let generation = 0;
  const tints = new Map<string, B>();
  const building = new Set<string>();
  return {
    get(key, build) {
      const got = tints.get(key);
      if (got !== undefined) return got;
      if (building.has(key)) return undefined;
      building.add(key);
      const started = generation;
      void build().then((bitmap) => {
        if (started !== generation) return;   // built from an atlas that has been replaced
        tints.set(key, bitmap);
        building.delete(key);
        onReady();
      });
      return undefined;
    },
    reset() {
      generation += 1;
      tints.clear();
      building.clear();
    },
  };
}
```

- [ ] **Step 4: Run it and see it pass**

```bash
npm test -- packages/canvas/test/tintCache.test.ts
```

Expected: `✓ packages/canvas/test/tintCache.test.ts (6 tests)` and `Tests  6 passed (6)`.

- [ ] **Step 5: Commit the module**

```bash
git add packages/canvas/src/tintCache.ts packages/canvas/test/tintCache.test.ts
git commit -m "canvas: tintCache, a per-atlas tint cache with a generation guard

The renderer's tinted-atlas cache is keyed by colour only and never cleared,
so a second atlas (a font switch) would keep blitting the old font. This is
the cache as a DOM-free module with reset() and a generation that drops a
build started under a replaced atlas. Not wired into the renderer yet.

Generated with AI

Co-Authored-By: SLAC AI"
```

- [ ] **Step 6: Control: each guard is load-bearing**

The module is committed, so each mutation is undone with `git checkout`. Apply ONE mutation at a
time to `packages/canvas/src/tintCache.ts`, run
`npm test -- packages/canvas/test/tintCache.test.ts`, check the named failures, then restore with
`git checkout -- packages/canvas/src/tintCache.ts`. These outcomes were measured on a scratch copy
of this exact module and test:

1. Delete the line `if (started !== generation) return;   // built from an atlas that has been replaced`.
   Expected: 2 failed, 4 passed. The failures are `an old-atlas build landing after reset is
   dropped, and the new one still lands` and `... even when nothing asked again`, both with
   `AssertionError: expected '3270:white' to be undefined`.
2. In `reset()`, delete `tints.clear();`. Expected: 1 failed, `reset drops a bitmap already
   built, and the next get builds afresh`, with `expected '3270:white' to be undefined`.
3. In `reset()`, delete `building.clear();`. Expected: 3 failed, `reset forgets a build in
   flight ...` and both `old-atlas build` cases, with `expected 1 to be 2 // Object.is equality`.
4. Move `building.delete(key);` above the generation check, so a stale build clears the new
   build's in-flight mark. Expected: 1 failed, `... and the new one still lands`, with
   `expected 3 to be 2 // Object.is equality` (a duplicate third build).

After the last restore, `git status --short packages/canvas` prints nothing.

- [ ] **Step 7: Write the failing wiring tests**

In `packages/canvas/test/renderer-imports.test.ts`, find:

```ts
    // The fourth real edge, 2026-11-17: `blinker.ts` owns the 500 ms blink-phase timer `paint`
    // drives. Named for the same reason as the other three.
    expect(graph.some((f) => f.endsWith('blinker.js')), 'blinker.js not reached').toBe(true);
```

and append directly below it:

```ts
    // The fifth, 2026-12-01 (B3): `tintCache.ts` holds the per-atlas tinted bitmaps. Named for the
    // same reason as the other four.
    expect(graph.some((f) => f.endsWith('tintCache.js')), 'tintCache.js not reached').toBe(true);
```

In the same file, find the line

```ts
  it('confirms drawlist.js is NOT in that graph, since it imports core and frontend', () => {
```

and insert this case directly ABOVE it:

```ts
  /*
    A NEW ATLAS MUST DROP THE TINT CACHE, BEFORE IT REPAINTS. 2026-12-01 (B3).

    `tintCache.test.ts` proves `reset()` does its job. What it cannot see is whether `renderer.ts`
    CALLS it: the cache is keyed by colour alone, so an `onAtlas` without the reset keeps every
    colour already drawn on the OLD font's bitmap after a font switch. The pixels are wrong for good,
    with no error, and every unit test stays green. The reset must also come BEFORE
    `paint(last)`, or that repaint blits the stale bitmaps once more.

    A TEXT ASSERTION ON THE BUILT ARTIFACT, like the three cases above and for the same reason:
    `renderer.ts` touches `window` at module load. Comments are stripped first (none of the prose
    today falls inside the slice, but the comment above the handler names `tints` and `reset`, and
    a comment added inside the handler would satisfy a raw scan). The slice runs from `.onAtlas(` to the handler's first
    `});`. The only `.onAtlas(` left in code is the call, because `declare global` erases. The
    screen-level witness is `gui/scripts/font-ladder.mjs` (B3 Task 13).
  */
  it('resets the tint cache in onAtlas, before the repaint', () => {
    const js = readFileSync(join(distDir, 'renderer.js'), 'utf8');
    const code = js
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\/\/[^\n]*/g, ' ');
    const start = code.search(/\.onAtlas\(/);
    expect(start, 'renderer.js must register an onAtlas handler').toBeGreaterThan(-1);
    const body = code.slice(start, code.indexOf('});', start));
    const reset = body.indexOf('tints.reset()');
    expect(
      reset,
      'onAtlas must call `tints.reset()`: the tint cache is keyed by colour alone, so without it a '
      + 'font switch keeps drawing every colour already used from the OLD font\'s bitmap.',
    ).toBeGreaterThan(-1);
    expect(
      body.indexOf('paint(last)'),
      'and the reset must come BEFORE `paint(last)`, or that repaint blits the old bitmaps.',
    ).toBeGreaterThan(reset);
  });
```

Then build and run it:

```bash
npm run build
npm test -- packages/canvas/test/renderer-imports.test.ts
```

Expected: the build exits 0. The run reports 2 failed. `imports no workspace package anywhere in
its runtime graph` fails with `AssertionError: tintCache.js not reached: expected false to be
true`. `resets the tint cache in onAtlas, before the repaint` fails with `AssertionError: onAtlas
must call \`tints.reset()\` ...: expected -1 to be greater than -1`. The other cases pass.

- [ ] **Step 8: Wire the cache into the renderer, serve it, and fix the stale docstrings**

**8a.** In `packages/canvas/src/renderer.ts`, find:

```ts
import { createBlinker } from './blinker.js';
```

and replace it with:

```ts
import { createBlinker } from './blinker.js';
// The SEVENTH relative import, 2026-12-01 (B3 Task 5), and INSIDE the graph like the three above:
// `tintCache.ts` imports nothing at all, so it is as safe to serve as `blinker.js`. Listed in
// `BROWSER_MODULES` (`assets.ts`) for the same reason, and `httpstatic.test.ts`'s graph closure in
// `web` is what fails on the omission.
import { createTintCache } from './tintCache.js';
```

**8b.** Find (header docstring):

```ts
 * The atlas is coverage, not color. Each color gets one pre-tinted copy, built on first
 * use and kept: a 3279 has sixteen colors, so the cache is bounded by the palette rather
 * than by the screen. Tinting per cell would be 1920 composites a frame.
 */
```

and replace it with:

```ts
 * The atlas is coverage, not color. Each color gets one pre-tinted copy, built on first
 * use and kept: a 3279 has sixteen colors, so the cache is bounded by the palette rather
 * than by the screen. Tinting per cell would be 1920 composites a frame.
 *
 * KEPT PER ATLAS, NOT FOR GOOD, since B3 (2026-12-01): a font switch sends a second atlas, and
 * the cache is keyed by colour alone, so `onAtlas` must `reset()` it or every colour already drawn
 * keeps blitting the OLD font's bitmap with the NEW cell rectangles. The reset also makes a build
 * still in flight from the old atlas unable to store its result. The rule lives in
 * `tintCache.ts`, DOM-free, so `tintCache.test.ts` can drive that race; this file only wires it.
 */
```

**8b'.** In the same header docstring, find:

```ts
 * `./blit.js`, `./keys.js`, `./selection.js`, `./forwardKeys.js` and `./copyCache.js`, whose own
```

and replace it with:

```ts
 * `./blit.js`, `./keys.js`, `./selection.js`, `./forwardKeys.js`, `./copyCache.js`, `./blinker.js`
 * and `./tintCache.js`, whose own
```

Leave the next line (`imports are either \`import type\` and thus erased or (for
\`forwardKeys.js\`) \`./keys.js\`, already`) as it is: `blinker.js` imports only `import type`
from `./drawlist.js`, and `tintCache.js` imports nothing, so both satisfy it. The list already
omitted `blinker.js` before this task.

**8c.** Find:

```ts
const tints = new Map<string, ImageBitmap>();
const building = new Set<string>();

/** One tinted atlas per color: coverage written into the alpha channel. */
function tintOf(color: Rgb): ImageBitmap | undefined {
  if (atlas === undefined) return undefined;
  const key = tintKey(color);
  const got = tints.get(key);
  if (got !== undefined) return got;
  if (building.has(key)) return undefined;
  building.add(key);

  const w = atlas.geometry.cols * atlas.geometry.cellWidth;
  const h = atlas.geometry.cellHeight;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < atlas.coverage.length; i++) {
    data[i * 4] = color[0];
    data[i * 4 + 1] = color[1];
    data[i * 4 + 2] = color[2];
    data[i * 4 + 3] = atlas.coverage[i]!;
  }
  void createImageBitmap(new ImageData(data, w, h)).then((bmp) => {
    tints.set(key, bmp);
    building.delete(key);
    // A color arriving late must not leave a hole: repaint once it is ready.
    if (last !== undefined) paint(last);
  });
  return undefined;
}
```

and replace it with:

```ts
/**
 * The tinted atlases, one per colour, for the CURRENT atlas only -- `onAtlas` resets it. See
 * "THE TINT CACHE" above and `tintCache.ts`.
 *
 * A colour arriving late must not leave a hole: the callback repaints once a bitmap is stored.
 * A build from a replaced atlas stores nothing and does not call it.
 */
const tints = createTintCache<ImageBitmap>(() => { if (last !== undefined) paint(last); });

/** One tinted atlas per color: coverage written into the alpha channel. */
function tintOf(color: Rgb): ImageBitmap | undefined {
  // `a`, not `atlas`: TypeScript does not carry a module `let`'s narrowing into the builder closure,
  // and the snapshot also names the atlas this paint drew with (`get` calls the builder
  // synchronously on a miss).
  const a = atlas;
  if (a === undefined) return undefined;
  return tints.get(tintKey(color), () => {
    const w = a.geometry.cols * a.geometry.cellWidth;
    const h = a.geometry.cellHeight;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < a.coverage.length; i++) {
      data[i * 4] = color[0];
      data[i * 4 + 1] = color[1];
      data[i * 4 + 2] = color[2];
      data[i * 4 + 3] = a.coverage[i]!;
    }
    return createImageBitmap(new ImageData(data, w, h));
  });
}
```

The repaint callback is the same ungated `if (last !== undefined) paint(last)` as before. It is
not gated on `errored` the way the blinker is. That is the existing behaviour, kept unchanged
here (see this task's report notes).

**8d.** Find:

```ts
window.tn3270.onAtlas((message) => {
  atlas = message;
  blank = new Set(message.blank);
  // This repaint also PAINTS OVER an error message, so the click guard lifts with it -- inside the
  // `if`, because with no frame yet there is nothing to paint and the message stays up.
  if (last !== undefined) { errored = false; noticeOnly = false; paint(last); }
});
```

and replace it with:

```ts
/*
  A NEW ATLAS MAY BE A NEW FONT, 2026-12-01 (B3). The GUI sends one on every font switch (B3
  Task 9). The tints built from the previous atlas go, BEFORE the repaint below, so that repaint
  cannot blit an old-font bitmap: it starts the new atlas's builds instead and `tintCache`'s
  callback repaints as they land.

  THE REPAINT USES `last`, laid out by main in the OLD atlas's cell size, so on a font switch it is
  wrong until main's fresh frame arrives (B3 Task 9). BEFORE B3 THIS BRANCH NEVER RAN: the GUI sends
  its atlas once per process (startSession) and the gateway once per page (one WebSocket per page
  load), both before any frame. A font switch is the first thing to run it, and like the fresh
  frame after it (onFrame), it paints over an error message that is up and lifts the click guard.
*/
window.tn3270.onAtlas((message) => {
  atlas = message;
  blank = new Set(message.blank);
  tints.reset();
  // This repaint also PAINTS OVER an error message, so the click guard lifts with it -- inside the
  // `if`, because with no frame yet there is nothing to paint and the message stays up.
  if (last !== undefined) { errored = false; noticeOnly = false; paint(last); }
});
```

**8e.** Find (the `copiedFromCache` docstring):

```ts
 * opportunity like any other paint. A glyph whose tint is not built yet is repainted by
 * `tintOf`'s own callback, but every tint was built when the screen was first drawn.
 */
```

and replace it with:

```ts
 * opportunity like any other paint. A glyph whose tint is not built yet is repainted by
 * `tintOf`'s own callback, but every tint was built when the screen was first drawn under the
 * current atlas (`onAtlas` drops them all, and the next paint rebuilds them).
 */
```

After 8a-8e, `rg -n "building" packages/canvas/src/renderer.ts` must print exactly two lines, both
prose: "before building it" and "the operator was building" (lines 500 and 774 before the edit, 525
and 800 after it). No code may still use the old `building` set.

**8f.** In `packages/canvas/src/assets.ts`, find:

```ts
  // absence -- `httpstatic.test.ts`'s graph closure, in `web`.
  'blinker.js',
]);
```

and replace it with:

```ts
  // absence -- `httpstatic.test.ts`'s graph closure, in `web`.
  'blinker.js',
  // `tintCache.js` joins 2026-12-01 (B3), the renderer's seventh relative import and inside its
  // graph like the three above: the per-atlas tinted bitmaps `renderer.ts` blits from. Safe to
  // serve: it imports nothing. The same closure case in `web` catches its absence.
  'tintCache.js',
]);
```

**8g.** In `packages/web/test/httpstatic.test.ts`, find:

```ts
    // TEN since `blinker.js` joined on 2026-11-17, the renderer's 500 ms blink-phase timer -- a
    // renderer-graph entry the same way, and the same closure case below would catch its removal.
    expect(BROWSER_MODULES.length).toBe(10);
```

and replace it with:

```ts
    // TEN since `blinker.js` joined on 2026-11-17, the renderer's 500 ms blink-phase timer -- a
    // renderer-graph entry the same way, and the same closure case below would catch its removal.
    // ELEVEN since `tintCache.js` joined on 2026-12-01 (B3), the renderer's per-atlas tint cache --
    // a renderer-graph entry again, and the closure case below catches its removal.
    expect(BROWSER_MODULES.length).toBe(11);
```

**8h.** In `packages/gui/src/preload.cts`, find:

```ts
  /** Receive the glyph atlas once: geometry, coverage bytes and the blank-column set. */
```

and replace it with:

```ts
  /**
   * Receive a glyph atlas: geometry, coverage bytes and the blank-column set.
   *
   * NOT ONCE, since B3 (2026-12-01; the sender is B3 Task 9): main sends a new atlas on every font switch (View -> Font, or
   * Bigger/Smaller crossing into another font), followed by a fresh frame. The listener is
   * persistent for that reason, and the renderer's `onAtlas` drops its tint cache each time.
   */
```

**8i.** In `packages/web/README.md`, find:

```
`forwardKeys.js`, `copyCache.js`), and each is served from `BROWSER_MODULES` in
```

and replace it with:

```
`forwardKeys.js`, `copyCache.js`, `blinker.js`, `tintCache.js`), and each is served from `BROWSER_MODULES` in
```

The list already omitted `blinker.js` before this task.

- [ ] **Step 9: Build, run the whole suite, typecheck the tests**

```bash
npm run build
npm test 2>&1 | tail -5
npm run typecheck:tests
```

Expected: the build exits 0. vitest reports N+1 test files and M+7 tests, all passing, against
Step 0's N and M. `renderer-imports.test.ts` now passes all of its cases, and
`httpstatic.test.ts` passes with the count at 11. `typecheck:tests` exits 0 with no output.
Run the whole suite and not just canvas's, because the `BROWSER_MODULES` guard lives in `web`
(see `assets.ts:86-94`).

- [ ] **Step 10: Commit the wiring**

```bash
git add packages/canvas/src/renderer.ts packages/canvas/src/assets.ts \
  packages/canvas/test/renderer-imports.test.ts packages/web/test/httpstatic.test.ts \
  packages/gui/src/preload.cts packages/web/README.md
git commit -m "canvas: a new atlas drops the renderer's tint cache

onAtlas now resets the tint cache before repainting, so a font switch can
no longer blit the old font's bitmaps, and a build in flight from the old
atlas is discarded. tintCache.js joins BROWSER_MODULES (11), since the
gateway serves the renderer's imports unbundled. renderer-imports pins the
new edge and the reset-before-repaint order in the built renderer.js. The
preload docstring no longer says the atlas arrives once, and the renderer
header and the web README list blinker.js and tintCache.js among the
renderer's runtime imports.

Generated with AI

Co-Authored-By: SLAC AI"
```

- [ ] **Step 11: Control: the wiring checks fail on the wiring defects**

Both files are committed, so each control is undone with `git checkout`. Run `npm run build`
after every mutation and after every restore, because both tests read `dist/`.

1. In `packages/canvas/src/renderer.ts`, delete the line `  tints.reset();` from the `onAtlas`
   handler. Then:
   ```bash
   npm run build && npm test -- packages/canvas/test/renderer-imports.test.ts
   ```
   Expected: 1 failed, `resets the tint cache in onAtlas, before the repaint`, with
   `expected -1 to be greater than -1`. Restore with
   `git checkout -- packages/canvas/src/renderer.ts && npm run build`.
2. In the same handler, move `  tints.reset();` to the line after the `if (last !== undefined) {...}`
   line, so it runs after the repaint. Build and run the same test. Expected: 1 failed, the same
   case, on its second assertion (`and the reset must come BEFORE \`paint(last)\`...`). Restore
   and rebuild as in 1.
3. In `packages/canvas/src/assets.ts`, delete the line `  'tintCache.js',`. Then:
   ```bash
   npm run build && npm test -- packages/web/test/httpstatic.test.ts
   ```
   Expected: 2 failed. `serves every module \`canvas\` declares a browser needs` fails with
   `expected 10 to be 11`, and `serves EVERY module reachable from the ones it serves` fails with
   `imported but not served: /tintCache.js`. Restore with
   `git checkout -- packages/canvas/src/assets.ts && npm run build`.

After the last restore, `git status --short` shows no modified tracked files, and
`npm test 2>&1 | tail -5` again matches Step 9.

**What these controls do not cover.** None of them sees pixels. A wiring that called `reset()`
but whose builder still read a stale atlas, for example, would pass every check here. The screen
witness is Task 13's `node packages/gui/scripts/font-ladder.mjs`: a scripted font switch, after
which the screenshot must equal the new font's golden. Its own control is to revert this task's
`tints.reset();` line, rebuild, and watch that harness fail on the post-switch shot. That control
belongs to Task 13. It cannot run until Task 9's wiring exists.

---

### Task 6: `fontLadder.ts`, the pure (font, scale) ladder

**Depends on:** Task 1 (`FONT_NAMES` and `FontName` exported from `@tn3270/canvas`'s barrel,
`packages/canvas/src/index.ts`, and built into `packages/canvas/dist/`). Nothing else. Nothing calls
this module until Tasks 8 and 9.

**Files:**
- Create: `packages/gui/src/fontLadder.ts`
- Test (create): `packages/gui/test/fontLadder.test.ts`
- Read, do not modify: `packages/gui/src/viewScale.ts:1-38` (the module this one sits beside; its
  `maxScale` is `bestScale`, which floors at 1, so it cannot say "does not fit": spec Amendment 6),
  `packages/canvas/src/blit.ts:104-108` (`bestScale`), `packages/gui/test/viewScale.test.ts` (the
  hand-worked test style followed here).

**No existing test changes.** `viewScale.ts` and its test are untouched: Fit (`targetScale`) still
uses whole-number scales of one font, and Tasks 8-9 decide where the ladder replaces
`stepScale`/`maxScale`.

**The contract (from the plan's Interfaces, kept exactly):**

```ts
export interface Cell { readonly width: number; readonly height: number }
export interface Step { readonly font: FontName; readonly scale: number }
export function fontLadder(cells: Readonly<Record<FontName, Cell>>, grid: { readonly cols: number; readonly rows: number },
  area: { readonly width: number; readonly height: number }): Step[];
export function stepFrom(ladder: readonly Step[], cells: Readonly<Record<FontName, Cell>>, at: Step, dir: 1 | -1): Step | undefined;
```

`grid.rows` INCLUDES the OIA row (24 + 1 = 25 for a Model 2), matching `drawList`'s height
(`oiaY = snapshot.rows * cellHeight`, plus one cell). The caller (Task 9) passes
`{ cols: lastList.width / cell.width, rows: lastList.height / cell.height }` or the equivalent;
this module never sees a draw list.

**The numbers the tests use, worked by hand.** Cells are each BDF's `FONTBOUNDINGBOX`
(checked 2026-12-01 in suite3270-4.5 `x3270/`: `3270.bdf:44` 9 14, `3270gt8.bdf:43` 5 8,
`3270-12.bdf:22` 7 12, `3270gt16.bdf:43` 9 16, `3270-20.bdf:65` 10 20, `3270gt24.bdf:43` 14 24,
`3270gt32.bdf:43` 18 32). Grid 80x25. A step (w x h at scale s) fits area W x H when
`80*w*s <= W` and `25*h*s <= H`.

1920x1080 (`w*s <= 24`, `h*s <= 43.2`):

| font | cell | last scale that fits | first that does not |
|---|---|---|---|
| 3270gt8 | 5x8 | 4: 20x32 -> 1600x800 | 5: 25x40 -> 2000 > 1920 |
| 3270-12 | 7x12 | 3: 21x36 -> 1680x900 | 4: 28x48 -> 2240 > 1920 |
| 3270 | 9x14 | 2: 18x28 -> 1440x700 | 3: 27x42 -> 2160 > 1920 |
| 3270gt16 | 9x16 | 2: 18x32 -> 1440x800 | 3: 27x48 -> 2160 > 1920 |
| 3270-20 | 10x20 | 2: 20x40 -> 1600x1000 | 3: 30x60 -> 2400 > 1920 |
| 3270gt24 | 14x24 | 1: 14x24 -> 1120x600 | 2: 28x48 -> 2240 > 1920 |
| 3270gt32 | 18x32 | 1: 18x32 -> 1440x800 | 2: 36x64 -> 2880 > 1920 |

15 pairs; 14x24 (3270-12@2 = 3270gt24@1) and 18x32 (3270gt16@2 = 3270gt32@1) collide and keep the
lower scale; 13 steps, by height then width:
`3270gt8@1 5x8, 3270-12@1 7x12, 3270@1 9x14, 3270gt16@1 9x16, 3270gt8@2 10x16, 3270-20@1 10x20,
3270gt24@1 14x24, 3270gt8@3 15x24, 3270@2 18x28, 3270gt32@1 18x32, 3270gt8@4 20x32, 3270-12@3 21x36,
3270-20@2 20x40`.

1280x1024, the harnesses' Xvfb screen (`w*s <= 16`, `h*s <= 40.96`): 3270gt8 to 3 (15x24 ->
1200x600; 4 is 20 > 16), 3270-12 to 2 (14x24, collides), 3270 1 (2 is 18 > 16), 3270gt16 1,
3270-20 1 (2 is 20 > 16), 3270gt24 1, 3270gt32 none (1440 > 1280). 8 steps:
`3270gt8@1, 3270-12@1, 3270@1, 3270gt16@1, 3270gt8@2, 3270-20@1, 3270gt24@1, 3270gt8@3`. So on
the harness screen the default 3270@1's Bigger is 3270gt16@1, a font switch at the first step
(Task 13 relies on this), and 3270gt32 is absent (spec Amendment 7).

The six collisions (scales up to 6): 14x24, 28x48, 42x72 (3270-12 at 2/4/6 = 3270gt24 at 1/2/3)
and 18x32, 36x64, 54x96 (3270gt16 at 2/4/6 = 3270gt32 at 1/2/3). All six fit 4320x2400, which is
exactly 54x96's screen (80*54 = 4320, 25*96 = 2400).

These lists were cross-checked on 2026-12-01 by an independent brute-force script (Python,
outside the repo), not by the code below; the tests carry the hand-worked values.

- [ ] **Step 1: Confirm Task 1's exports are built**

Run from the repo root:

```bash
node -e "import('@tn3270/canvas').then((m) => console.log(m.FONT_NAMES.join(' ')))"
```

Expected: `3270 3270gt8 3270-12 3270gt16 3270-20 3270gt24 3270gt32`. If it prints `undefined`
or throws, Task 1 is not done or not built: run `npm run build` and retry; do not go on without it.

- [ ] **Step 2: Write the failing test**

Create `packages/gui/test/fontLadder.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import type { FontName } from '@tn3270/canvas';
import { fontLadder, stepFrom, type Cell, type Step } from '../src/fontLadder.js';

// THE SEVEN CELLS, typed in from each BDF's FONTBOUNDINGBOX (suite3270-4.5 x3270/*.bdf), NOT read
// from the atlases: the ladder is tested against the fonts, not against our own bake.
//   3270 9x14, 3270gt8 5x8, 3270-12 7x12, 3270gt16 9x16, 3270-20 10x20, 3270gt24 14x24, 3270gt32 18x32
const CELLS: Readonly<Record<FontName, Cell>> = {
  '3270': { width: 9, height: 14 },
  '3270gt8': { width: 5, height: 8 },
  '3270-12': { width: 7, height: 12 },
  '3270gt16': { width: 9, height: 16 },
  '3270-20': { width: 10, height: 20 },
  '3270gt24': { width: 14, height: 24 },
  '3270gt32': { width: 18, height: 32 },
};

// Model 2 plus the OIA row: 80 columns, 24 + 1 = 25 rows, as drawList's height counts them.
const GRID = { cols: 80, rows: 25 };

/** `font@scale`, so a whole ladder reads as one line in a failure diff. */
const names = (ladder: readonly Step[]): string[] => ladder.map((s) => `${s.font}@${s.scale}`);

describe('fontLadder', () => {
  // 1920x1080. A step fits when 80*w*s <= 1920 (w*s <= 24) and 25*h*s <= 1080 (h*s <= 43.2).
  //   3270gt8  5x8:   s=4 20x32 -> 1600x800 fits;  s=5 25x40 -> 2000 > 1920 no.      -> 1..4
  //   3270-12  7x12:  s=3 21x36 -> 1680x900 fits;  s=4 28x48 -> 2240 > 1920 no.      -> 1..3
  //   3270     9x14:  s=2 18x28 -> 1440x700 fits;  s=3 27x42 -> 2160 > 1920 no.      -> 1..2
  //   3270gt16 9x16:  s=2 18x32 -> 1440x800 fits;  s=3 27x48 -> 2160 > 1920 no.      -> 1..2
  //   3270-20  10x20: s=2 20x40 -> 1600x1000 fits; s=3 30x60 -> 2400 > 1920 no.      -> 1..2
  //   3270gt24 14x24: s=1 14x24 -> 1120x600 fits;  s=2 28x48 -> 2240 > 1920 no.      -> 1
  //   3270gt32 18x32: s=1 18x32 -> 1440x800 fits;  s=2 36x64 -> 2880 > 1920 no.      -> 1
  // That is 4+3+2+2+2+1+1 = 15 pairs. Two collide: 14x24 (3270-12@2, 3270gt24@1) and 18x32
  // (3270gt16@2, 3270gt32@1); each keeps the lower scale, leaving 13 steps. By height, then width:
  //   h8 5x8 | h12 7x12 | h14 9x14 | h16 9x16, 10x16 | h20 10x20 | h24 14x24, 15x24 | h28 18x28 |
  //   h32 18x32, 20x32 | h36 21x36 | h40 20x40
  const LADDER_1920 = [
    '3270gt8@1', // 5x8
    '3270-12@1', // 7x12
    '3270@1', // 9x14
    '3270gt16@1', // 9x16
    '3270gt8@2', // 10x16
    '3270-20@1', // 10x20
    '3270gt24@1', // 14x24 (beats 3270-12@2)
    '3270gt8@3', // 15x24
    '3270@2', // 18x28
    '3270gt32@1', // 18x32 (beats 3270gt16@2)
    '3270gt8@4', // 20x32
    '3270-12@3', // 21x36
    '3270-20@2', // 20x40
  ];

  it('lists every fitting (font, scale) on a 1920x1080 work area, in cell order', () => {
    expect(names(fontLadder(CELLS, GRID, { width: 1920, height: 1080 }))).toEqual(LADDER_1920);
  });

  it('orders by height first: 21x36 before 20x40 although it is wider', () => {
    // A width-first order would put 20x40 (3270-20@2) before 21x36 (3270-12@3). The full-ladder
    // test above pins this too; this one names the rule a failure broke.
    const ladder = names(fontLadder(CELLS, GRID, { width: 1920, height: 1080 }));
    expect(ladder.indexOf('3270-12@3')).toBe(11);
    expect(ladder.indexOf('3270-20@2')).toBe(12);
  });

  it('orders by height, not by area: 35x56 and 36x56 before 30x60 on a 3840x2160 display', () => {
    // 3840x2160: w*s <= 48, h*s <= 86.4. The steps of height 56 to 60, each checked by hand:
    //   3270gt8@7 35x56 -> 2800x1400;  3270@4 36x56 -> 2880x1400;
    //   3270-20@3 30x60 -> 2400x1500;  3270-12@5 35x60 -> 2800x1500.  All fit.
    // Heights in 56..60: 8*7 = 56, 14*4 = 56, 20*3 = 60, 12*5 = 60; 16k, 24k and 32k skip the
    // range (48/64, 48/72, 32/64). Areas are 1960, 2016, 1800, 2100: an area order would put
    // 30x60 first, and so would a width-first one.
    const ladder = names(fontLadder(CELLS, GRID, { width: 3840, height: 2160 }));
    const i = ladder.indexOf('3270gt8@7');
    expect(i).toBeGreaterThan(-1);
    expect(ladder.slice(i, i + 4)).toEqual(['3270gt8@7', '3270@4', '3270-20@3', '3270-12@5']);
  });

  it('keeps the LOWER scale at each of the six exact collisions', () => {
    // 4320x2400 is exactly 3270gt16@6 / 3270gt32@3 (80*54 = 4320, 25*96 = 2400), so all six fit:
    //   14x24 = 3270-12@2 = 3270gt24@1    28x48 = 3270-12@4 = 3270gt24@2    42x72 = 3270-12@6 = 3270gt24@3
    //   18x32 = 3270gt16@2 = 3270gt32@1   36x64 = 3270gt16@4 = 3270gt32@2   54x96 = 3270gt16@6 = 3270gt32@3
    // (3270-12@6 is 42x72 -> 3360x1800, inside.) FONT_NAMES puts 3270-12 before 3270gt24 and
    // 3270gt16 before 3270gt32, so keeping the FIRST found would keep the higher scale.
    const ladder = names(fontLadder(CELLS, GRID, { width: 4320, height: 2400 }));
    for (const kept of ['3270gt24@1', '3270gt24@2', '3270gt24@3', '3270gt32@1', '3270gt32@2', '3270gt32@3']) {
      expect(ladder).toContain(kept);
    }
    for (const lost of ['3270-12@2', '3270-12@4', '3270-12@6', '3270gt16@2', '3270gt16@4', '3270gt16@6']) {
      expect(ladder).not.toContain(lost);
    }
    // Non-colliding multiples of the losing fonts stay: 3270-12@3 21x36, 3270gt16@3 27x48.
    expect(ladder).toContain('3270-12@3');
    expect(ladder).toContain('3270gt16@3');
  });

  it('includes a step whose screen exactly fills the area, and excludes it one pixel short', () => {
    // 1440x700 is exactly 3270@2 (80*18 = 1440, 25*28 = 700). w*s <= 18, h*s <= 28:
    //   3270gt8 s<=3 (15x24; s=4 20 > 18), 3270-12 s<=2 (14x24 collides, 3270gt24@1 keeps it),
    //   3270 s<=2, 3270gt16 s=1 (s=2 32 > 28), 3270-20 s=1, 3270gt24 s=1, 3270gt32 none (32 > 28).
    const exact = [
      '3270gt8@1', '3270-12@1', '3270@1', '3270gt16@1', '3270gt8@2',
      '3270-20@1', '3270gt24@1', '3270gt8@3', '3270@2',
    ];
    expect(names(fontLadder(CELLS, GRID, { width: 1440, height: 700 }))).toEqual(exact);
    // One pixel short in either direction drops exactly 3270@2: 1439 < 1440, and 699 < 700
    // (with 24 rows, forgetting the OIA, 24*28 = 672 <= 699 would wrongly keep it).
    expect(names(fontLadder(CELLS, GRID, { width: 1439, height: 700 }))).toEqual(exact.slice(0, -1));
    expect(names(fontLadder(CELLS, GRID, { width: 1440, height: 699 }))).toEqual(exact.slice(0, -1));
  });

  it('is empty when even 3270gt8 at 1x does not fit, and has one step when it just does', () => {
    // 3270gt8@1 is 80*5 x 25*8 = 400x200, the smallest screen of all seven fonts.
    expect(fontLadder(CELLS, GRID, { width: 399, height: 199 })).toEqual([]);
    expect(fontLadder(CELLS, GRID, { width: 399, height: 200 })).toEqual([]);
    expect(fontLadder(CELLS, GRID, { width: 400, height: 199 })).toEqual([]);
    expect(fontLadder(CELLS, GRID, { width: 400, height: 200 })).toEqual([{ font: '3270gt8', scale: 1 }]);
  });

  it('lists the 1280x1024 Xvfb screen the harnesses use, without 3270gt32', () => {
    // 1280x1024: w*s <= 16, h*s <= 40.96.
    //   3270gt8 s<=3 (15x24 -> 1200x600; s=4 20 > 16), 3270-12 s<=2 (14x24 -> 1120x600, collides),
    //   3270 s=1 (s=2 18 > 16), 3270gt16 s=1, 3270-20 s=1 (s=2 20 > 16), 3270gt24 s=1 (1120x600),
    //   3270gt32 none (1440 > 1280).
    // So from 3270@1, Bigger is 3270gt16@1: a font switch at the very first step.
    expect(names(fontLadder(CELLS, GRID, { width: 1280, height: 1024 }))).toEqual([
      '3270gt8@1', '3270-12@1', '3270@1', '3270gt16@1', '3270gt8@2', '3270-20@1', '3270gt24@1', '3270gt8@3',
    ]);
  });
});

describe('stepFrom', () => {
  const ladder = fontLadder(CELLS, GRID, { width: 1920, height: 1080 }); // LADDER_1920 above
  const step = (font: FontName, scale: number): Step => ({ font, scale });

  it('is undefined past either end', () => {
    expect(stepFrom(ladder, CELLS, step('3270gt8', 1), -1)).toBeUndefined();
    expect(stepFrom(ladder, CELLS, step('3270-20', 2), 1)).toBeUndefined();
    expect(stepFrom([], CELLS, step('3270', 1), 1)).toBeUndefined();
    expect(stepFrom([], CELLS, step('3270', 1), -1)).toBeUndefined();
  });

  it('moves one step either way from a step in the ladder', () => {
    expect(stepFrom(ladder, CELLS, step('3270gt8', 1), 1)).toEqual(step('3270-12', 1));
    expect(stepFrom(ladder, CELLS, step('3270-20', 2), -1)).toEqual(step('3270-12', 3));
    // Same height, the width decides: 9x16 <-> 10x16.
    expect(stepFrom(ladder, CELLS, step('3270gt16', 1), 1)).toEqual(step('3270gt8', 2));
    expect(stepFrom(ladder, CELLS, step('3270gt8', 2), -1)).toEqual(step('3270gt16', 1));
    // The default 3270@1 (9x14) goes to 9x16 and to 7x12.
    expect(stepFrom(ladder, CELLS, step('3270', 1), 1)).toEqual(step('3270gt16', 1));
    expect(stepFrom(ladder, CELLS, step('3270', 1), -1)).toEqual(step('3270-12', 1));
  });

  it('from a collision loser, moves strictly past the cell it draws', () => {
    // 3270-12@2 draws 14x24, the cell 3270gt24@1 holds in the ladder. Strictly bigger than 14x24
    // is 15x24 (3270gt8@3); strictly smaller is 10x20 (3270-20@1). Never 3270gt24@1 itself: that
    // would be a step that changes the font and not the size.
    expect(stepFrom(ladder, CELLS, step('3270-12', 2), 1)).toEqual(step('3270gt8', 3));
    expect(stepFrom(ladder, CELLS, step('3270-12', 2), -1)).toEqual(step('3270-20', 1));
    // 3270gt16@2 draws 18x32 (3270gt32@1's): bigger is 20x32, smaller is 18x28.
    expect(stepFrom(ladder, CELLS, step('3270gt16', 2), 1)).toEqual(step('3270gt8', 4));
    expect(stepFrom(ladder, CELLS, step('3270gt16', 2), -1)).toEqual(step('3270', 2));
  });

  it('from a hand-resized window past the bound, Smaller lands inside and Bigger is undefined', () => {
    // A window dragged to 3270@3 (27x42, a 2160x1050 screen, wider than 1920) is off the ladder.
    // Smaller is the largest step below 27x42: 20x40 (3270-20@2), since 40 < 42. Nothing is bigger.
    expect(stepFrom(ladder, CELLS, step('3270', 3), -1)).toEqual(step('3270-20', 2));
    expect(stepFrom(ladder, CELLS, step('3270', 3), 1)).toBeUndefined();
  });
});
```

- [ ] **Step 3: Run it and watch it fail**

```bash
npm test -- packages/gui/test/fontLadder.test.ts
```

Expected: the file fails to load, no tests run:

```
 FAIL  packages/gui/test/fontLadder.test.ts [ packages/gui/test/fontLadder.test.ts ]
Error: Cannot find module '../src/fontLadder.js' imported from '.../packages/gui/test/fontLadder.test.ts'
...
 Test Files  1 failed (1)
      Tests  no tests
```

- [ ] **Step 4: Write the implementation**

Create `packages/gui/src/fontLadder.ts`:

```ts
import { FONT_NAMES, type FontName } from '@tn3270/canvas';

/**
 * THE FONT LADDER (B3), pure and out of main.ts because vitest cannot load `electron`. Bigger and
 * Smaller step through every (font, whole-number scale) whose screen fits the work area, in order
 * of the cell they draw, so x3270's seven fonts and our whole-number scales are one control
 * (docs/superpowers/specs/2026-11-30-other-fonts-design.md, Decision 1).
 *
 * WHY AN EXPLICIT FIT TEST and not `maxScale` (viewScale.ts): `bestScale` never returns below 1,
 * so "the largest scale that fits" says 1 for a font whose scale-1 screen does NOT fit. A step is
 * on the ladder only if `grid x cell x scale` really is inside the area (spec Amendment 6).
 */

/** One font's cell in pixels at scale 1: its BDF's FONTBOUNDINGBOX, the atlas's cellWidth/Height. */
export interface Cell { readonly width: number; readonly height: number }

/** One rung: draw `font` at `scale`. */
export interface Step { readonly font: FontName; readonly scale: number }

type Grid = { readonly cols: number; readonly rows: number };
type Area = { readonly width: number; readonly height: number };

/** The cell a step draws, in screen pixels. */
const drawn = (cells: Readonly<Record<FontName, Cell>>, step: Step): Cell => {
  const cell = cells[step.font];
  return { width: cell.width * step.scale, height: cell.height * step.scale };
};

/** The ladder's order: cell height first, then width. Zero only for the same cell size. */
const order = (a: Cell, b: Cell): number => a.height - b.height || a.width - b.width;

/**
 * Every (font, scale >= 1) with grid.cols*w*scale <= area.width && grid.rows*h*scale <= area.height
 * (grid.rows INCLUDES the OIA row, as drawList's height does), sorted by cell height*scale then
 * width*scale; an exact cell-size collision keeps the LOWER scale. Empty when nothing fits.
 *
 * The collisions are a smaller font at 2x drawing the same cell as a larger one at 1x
 * (`3270-12` x2 = `3270gt24` = 14x24, `3270gt16` x2 = `3270gt32` = 18x32) and their multiples;
 * the lower scale is the font drawn natively at that size, which is the better drawing.
 *
 * Precondition: every cell and the grid are positive (a BDF cell and a draw list always are);
 * a zero would make the scale loop unbounded.
 */
export function fontLadder(cells: Readonly<Record<FontName, Cell>>, grid: Grid, area: Area): Step[] {
  const bySize = new Map<string, Step>();
  for (const font of FONT_NAMES) {
    const cell = cells[font];
    for (let scale = 1;
      grid.cols * cell.width * scale <= area.width && grid.rows * cell.height * scale <= area.height;
      scale++) {
      const key = `${cell.width * scale}x${cell.height * scale}`;
      const held = bySize.get(key);
      if (held === undefined || scale < held.scale) bySize.set(key, { font, scale });
    }
  }
  return [...bySize.values()].sort((a, b) => order(drawn(cells, a), drawn(cells, b)));
}

/**
 * The next step strictly bigger (dir 1) or smaller (dir -1) than the cell `at` draws, by the same
 * order; undefined at an end. `at` need not be IN the ladder (a collision loser, a hand resize):
 * the answer is found by comparing cell sizes, never by looking `at` up.
 */
export function stepFrom(ladder: readonly Step[], cells: Readonly<Record<FontName, Cell>>, at: Step,
  dir: 1 | -1): Step | undefined {
  const here = drawn(cells, at);
  return dir === 1
    ? ladder.find((s) => order(drawn(cells, s), here) > 0)
    : ladder.findLast((s) => order(drawn(cells, s), here) < 0);
}
```

Notes for the implementer:
- It iterates `FONT_NAMES` (Task 1's one list), not `Object.keys(cells)`, so the seven fonts are
  exactly the ones on the ladder whatever the record's key order.
- `findLast` is ES2023 (`tsconfig.base.json` targets ES2023; `packages/core/src/stream/execute.ts:613`
  already uses it).
- There is no guard for a zero cell or grid: the loop would never end. A BDF cell and a draw list
  are never zero, and a guard here could only be tested by a test that hangs the vitest worker
  (a synchronous loop cannot be timed out), so the precondition is documented instead.

- [ ] **Step 5: Build, typecheck the test, and run it**

```bash
npm run build
npx tsc -p packages/gui/tsconfig.test.json
npm test -- packages/gui/test/fontLadder.test.ts
```

Expected: the build and `tsc` print no errors (vitest does not typecheck, so the `tsc` line is the
only check that the test's `Record<FontName, Cell>` matches Task 1's `FontName`; a missing or
extra font there is a type error). The test prints:

```
 ✓ packages/gui/test/fontLadder.test.ts (11 tests)
 Test Files  1 passed (1)
      Tests  11 passed (11)
```

Then the whole suite, to see nothing else moved: `npm test`. Expected: every file passes, and the
total is the previous total plus 11.

- [ ] **Step 6: Commit**

```bash
git add packages/gui/src/fontLadder.ts packages/gui/test/fontLadder.test.ts
git commit -m "gui: fontLadder -- every fitting (font, scale), in cell order

The B3 size ladder, pure: every (font, whole-number scale) whose
80x25 screen fits the work area, sorted by cell height then width,
an exact collision keeping the lower scale (3270gt24 over 3270-12 x2,
3270gt32 over 3270gt16 x2), and stepFrom for Bigger/Smaller from any
step, in the ladder or not. Not wired yet.

Generated with AI

Co-Authored-By: SLAC AI"
```

- [ ] **Step 7: Control -- each test fails on the defect it is for**

The file is committed, so `git checkout --` restores it safely. For each mutation:

1. Apply it.
2. **Prove it applied before running anything.** A sed whose pattern does not match changes
   nothing, every test then passes, and the run reads as a surviving mutant. Run
   ```bash
   git diff --quiet packages/gui/src/fontLadder.ts && echo 'MUTATION DID NOT APPLY -- STOP'
   git diff --stat packages/gui/src/fontLadder.ts
   ```
   The first line must print nothing, and `--stat` must show `1 file changed, 1 insertion(+),
   1 deletion(-)` for mutations 1-7 (4b included), `2 insertions(+), 4 deletions(-)` for
   mutation 8. If the code has drifted from the patterns below (you followed the repo where it
   disagreed with this plan), rewrite the pattern against the real line; do not skip the mutation.
3. Run `npm test -- packages/gui/test/fontLadder.test.ts` and check the named tests fail (others
   may fail too; the named ones must).
4. Restore with `git checkout -- packages/gui/src/fontLadder.ts` before the next.

These were run on 2026-12-01 against this exact code, each with the applied-check above; the
failing lists are what was observed.

1. Collision keeps the HIGHER scale:
   `sed -i 's/scale < held.scale/scale > held.scale/' packages/gui/src/fontLadder.ts`
   -> fails "lists every fitting (font, scale) on a 1920x1080 ...", "keeps the LOWER scale at each
   of the six exact collisions", "includes a step whose screen exactly fills the area ...",
   "lists the 1280x1024 Xvfb screen ..." (4 failed).
2. Width first instead of height first:
   `sed -i 's/a.height - b.height || a.width - b.width/a.width - b.width || a.height - b.height/' packages/gui/src/fontLadder.ts`
   -> fails "orders by height first: 21x36 before 20x40 ...", "orders by height, not by area ...",
   the 1920x1080 list, and three stepFrom tests (6 failed).
3. Sorted by area (the mutant the 1920x1080 ladder alone cannot see: its order is also area order):
   `sed -i 's/a.height - b.height || a.width - b.width/a.width * a.height - b.width * b.height/' packages/gui/src/fontLadder.ts`
   -> fails exactly "orders by height, not by area: 35x56 and 36x56 before 30x60 on a 3840x2160
   display" (1 failed).
4. The bound excludes a screen that exactly fills the area:
   `sed -i 's/grid.cols \* cell.width \* scale <= area.width/grid.cols * cell.width * scale < area.width/' packages/gui/src/fontLadder.ts`
   -> fails "keeps the LOWER scale ..." (54x96 fills 4320 exactly), "includes a step whose screen
   exactly fills the area ...", "is empty when even 3270gt8 at 1x does not fit, and has one step
   when it just does" (3 failed).
4b. The same strictness on the height comparison:
   `sed -i 's/grid.rows \* cell.height \* scale <= area.height/grid.rows * cell.height * scale < area.height/' packages/gui/src/fontLadder.ts`
   -> fails "keeps the LOWER scale ..." (2400 = 25*96 exactly), "includes a step whose screen
   exactly fills the area ..." (700 = 25*28), "is empty when even 3270gt8 at 1x does not fit ..."
   (200 = 25*8) (3 failed).
5. The OIA row forgotten:
   `sed -i 's/grid.rows \* cell.height \* scale <= area.height/(grid.rows - 1) * cell.height * scale <= area.height/' packages/gui/src/fontLadder.ts`
   -> fails "includes a step whose screen exactly fills the area, and excludes it one pixel short"
   and "is empty when even 3270gt8 at 1x does not fit ..." (2 failed).
6. Bigger not strict (a collision loser's Bigger would land on its own cell):
   `sed -i 's/order(drawn(cells, s), here) > 0/order(drawn(cells, s), here) >= 0/' packages/gui/src/fontLadder.ts`
   -> fails "is undefined past either end", "moves one step either way ...", "from a collision
   loser, moves strictly past the cell it draws" (3 failed).
7. Smaller not strict:
   `sed -i 's/order(drawn(cells, s), here) < 0/order(drawn(cells, s), here) <= 0/' packages/gui/src/fontLadder.ts`
   -> fails the same three stepFrom tests (3 failed).
8. stepFrom by looking `at` up in the ladder (the obvious index implementation):

   ```bash
   node -e '
   const fs = require("fs"); const p = "packages/gui/src/fontLadder.ts"; const s = fs.readFileSync(p, "utf8");
   const a = s.indexOf("  const here = drawn(cells, at);"); const b = s.indexOf("\n}\n", a);
   if (a < 0 || b < 0) throw new Error("mutation 8: anchor not found");
   fs.writeFileSync(p, s.slice(0, a) + "  const i = ladder.findIndex((s) => s.font === at.font && s.scale === at.scale);\n  return i < 0 ? undefined : ladder[i + dir];" + s.slice(b));'
   ```

   Every `\n` above is the two characters backslash, n: the shell's single quotes pass them to
   node untouched and JavaScript reads them as newlines. Do not "fix" them into real line breaks;
   a real newline inside a JS string literal is a SyntaxError, node exits 1 and the file is left
   unchanged (the applied-check in step 2 is what catches that).

   -> fails "from a collision loser, moves strictly past the cell it draws" and "from a
   hand-resized window past the bound, Smaller lands inside and Bigger is undefined" (2 failed).

After each, `git checkout -- packages/gui/src/fontLadder.ts`; at the end `git status --short`
must print nothing, and `npm test -- packages/gui/test/fontLadder.test.ts` passes 11 again.

**One mutant survives by construction, and that is expected:** deleting the collision guard
(`if (held === undefined || scale < held.scale) bySize.set(...)` -> `bySize.set(...)`, keep the
LAST pair found) passes every test, because `FONT_NAMES` puts `3270-12` before `3270gt24` and
`3270gt16` before `3270gt32`, so the last found IS the lower scale. It is equivalent to the real
code for this font list; mutation 1 (keep the higher scale) is the defect that matters, and it is
caught. Report it, do not add a test that reorders `FONT_NAMES` to kill it.

---

### Task 7: -efont and the efont preference (GUI)

**Why.** Spec section 3 says `-efont NAME` exists in the GUI, is checked against the seven font
names, is listed in `--help`, and is saved as the `efont` key through the B1 preferences store.
Absent `efont` means `3270`. This task adds only the flag, the key and the save rule. Nothing reads
`args.efont` yet: Task 9 wires it into `main.ts` (`chosenFont`, the atlas read, and the Save
Changed Options literal).

**Prerequisite.** Task 1 is committed and built: `@tn3270/canvas`'s barrel exports `FONT_NAMES`,
`DEFAULT_FONT`, `parseFontName` and `type FontName`. Check with
`rg -n "parseFontName" packages/canvas/dist/index.d.ts`, which must print one line.

**Package boundaries.** `packages/frontend` must NOT import `@tn3270/canvas`, because canvas
depends on frontend and importing it would create a cycle. So the `efont` PrefKey is a plain
`type: 'string'` key with no font list. The value is checked where every other value is checked:
`guiEffectiveArgv` parses the file's tokens on their own with `parseHostless`, which runs
`parseGuiArgs`, which runs `parseFontName`. `packages/gui` already imports the canvas barrel
(`viewScale.ts:1`, `measure.ts:1`), and `args.ts` already imports `viewScale.ts`. Adding the
barrel import to `args.ts` and `guiPrefs.ts` therefore adds no new module to any graph.

**Resolution trap.** vitest resolves `@tn3270/frontend` and `@tn3270/canvas` through their built
`dist/`, not `src/` (`frontend/package.json` `"exports": { ".": "./dist/index.js" }`, canvas
`"main": "./dist/index.js"`). The gui tests only see the new `efont` key after `npm run build`.
`packages/frontend/test/prefs.test.ts` imports `../src/prefs.js` directly, so it needs no build.

**Files:**
- Modify: `packages/frontend/src/prefs.ts`: `GUI_PREF_KEYS` (currently lines 39-44).
- Modify: `packages/gui/src/args.ts`: imports (lines 1-10), `GuiArgs` (after `appearance?`, line
  101), `USAGE` (lines 116-120), and a new `case '-efont':` after `case '-appearance':` (lines
  220-227).
- Modify: `packages/gui/src/guiPrefs.ts`: imports (lines 1-5), `RuntimeOptions` (lines 49-58), and
  the View-menu block of `guiPrefsToSave` (lines 74-81).
- Test: `packages/frontend/test/prefs.test.ts`: a new describe at the end of the file (after
  line 129).
- Test: `packages/gui/test/args.test.ts`: one new row in the existing table at lines 442-452, and
  a new describe at the end of the file (after line 519).
- Test: `packages/gui/test/guiPrefs.test.ts`: the import line (line 2), a new `it` in
  `describe('guiEffectiveArgv')` (lines 9-21), and a new describe at the end of the file.

**Existing tests that change.** Only one, on purpose. The table `'a flag beats the preferences
file, for every stored key'` (args.test.ts:440-463) gains an `efont` row. Its title says every
stored key, and `efont` is now stored. (`scale` and `appearance` are still missing from it; that
was already true and this task leaves it alone.) No other existing test should change. Two tests
already cover the new case without edits: `usage covers every flag` (args.test.ts:428-438) greps
every `case '-…':` in `args.ts` and requires it in `USAGE`, and the existing prefs tests use
explicit key lists. If any other existing test fails, that is a regression, not an expected edit.

**Why the save rule mirrors appearance's form, not scheme's.** Scheme's rule is
`if (runtime.scheme !== DEFAULT_SCHEME || 'scheme' in prefs) prefs['scheme'] = runtime.scheme;`
(guiPrefs.ts:67). `RuntimeOptions.scheme` is required. The contract makes `efont` optional
(`efont?: FontName`), so the rule needs the same `!== undefined` guard that `appearance` has
(guiPrefs.ts:78). Otherwise the condition is scheme's exactly: save when the font is not
`DEFAULT_FONT` or the startup argv had an `efont`. A menu choice back to `3270` then replaces a
saved `3270gt16` instead of leaving it in place. With no runtime font, argv's `efont` is saved
unchanged, as `appearance`'s is.

- [ ] **Step 1: Write the failing prefs-key tests**

Append to the end of `packages/frontend/test/prefs.test.ts`:

```ts
describe('the efont key (B3)', () => {
  const key = (keys: typeof GUI_PREF_KEYS, k: string) => keys.find((d) => d.key === k);
  it('is a string key for the GUI only: a terminal draws in its own font', () => {
    expect(key(GUI_PREF_KEYS, 'efont')).toEqual({ key: 'efont', flag: '-efont', type: 'string' });
    expect(key(TUI_PREF_KEYS, 'efont')).toBeUndefined();
  });
  it('round-trips', () => {
    expect(prefsToArgv({ efont: '3270gt16' }, GUI_PREF_KEYS)).toEqual({ argv: ['-efont', '3270gt16'], warnings: [] });
    expect(argvToPrefs(['-efont', '3270gt16', 'vm'], GUI_PREF_KEYS)).toEqual({ efont: '3270gt16' });
  });
  it('the TUI warns about it and skips it', () => {
    expect(prefsToArgv({ efont: '3270gt16' }, TUI_PREF_KEYS))
      .toEqual({ argv: [], warnings: ['ignoring unknown key "efont"'] });
  });
  it('a non-string value is refused with the key named', () => {
    expect(() => prefsToArgv({ efont: 16 }, GUI_PREF_KEYS)).toThrow('"efont" must be a string');
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `npm test -- packages/frontend/test/prefs.test.ts`
Expected: 3 failed, 1 passed in the new describe. Every other test in the file passes.
- `is a string key for the GUI only…` fails: `expected undefined to deeply equal { key: 'efont', flag: '-efont', type: 'string' }`.
- `round-trips` fails: the argv is `[]` and the warnings are `['ignoring unknown key "efont"']`.
- `a non-string value is refused…` fails: no error is thrown. The unknown key is only a warning.
- `the TUI warns about it and skips it` passes. It guards against the key landing in `COMMON` (Step 13).

- [ ] **Step 3: Add the key**

In `packages/frontend/src/prefs.ts`, find:

```ts
// `cursorcolor` is the GUI's alone: a terminal draws its own cursor (the B2 spec's flag table).
// `scale` and `appearance` likewise (B2 Part 2b): a terminal has no window to size or theme.
export const GUI_PREF_KEYS: readonly PrefKey[] = [
  ...COMMON,
  { key: 'cursorcolor', flag: '-cursorcolor', type: 'bare' },
  { key: 'scale', flag: '-scale', type: 'number' },
  { key: 'appearance', flag: '-appearance', type: 'string' },
];
```

Replace with:

```ts
// `cursorcolor` is the GUI's alone: a terminal draws its own cursor (the B2 spec's flag table).
// `scale` and `appearance` likewise (B2 Part 2b): a terminal has no window to size or theme.
// `efont` likewise (B3): a terminal draws in its own font. A plain string HERE, checked by the
// GUI's parser (`parseFontName`): this package must not import `@tn3270/canvas`, which depends on it.
export const GUI_PREF_KEYS: readonly PrefKey[] = [
  ...COMMON,
  { key: 'cursorcolor', flag: '-cursorcolor', type: 'bare' },
  { key: 'scale', flag: '-scale', type: 'number' },
  { key: 'appearance', flag: '-appearance', type: 'string' },
  { key: 'efont', flag: '-efont', type: 'string' },
];
```

Do NOT add `-efont` to `VALUE_FLAGS`. `argvToPrefs` consults that set only for a flag no key
matches, to skip its value. `GUI_PREF_KEYS` always matches `-efont`, and the TUI's parser refuses
`-efont` before its argv is saved. B2 left `-scale` and `-appearance` out the same way.

- [ ] **Step 4: Run it and see it pass**

Run: `npm test -- packages/frontend/test/prefs.test.ts`
Expected: every test passes, the four new ones included.

- [ ] **Step 5: Build, so the gui tests see the key**

Run: `npm run build`
Expected: exits 0.
Run: `rg -n "key: 'efont'" packages/frontend/dist/prefs.js`
Expected: one line, `{ key: 'efont', flag: '-efont', type: 'string' },`.

- [ ] **Step 6: Write the failing -efont parser tests, and the bad-saved-font test**

In `packages/gui/test/args.test.ts`, find the last row of the table in
`describe('a flag beats the preferences file, for every stored key')`:

```ts
    ['cafile', '/file.pem', ['-cafile', '/flag.pem'], (a) => (a.tls as { caFile?: string } | undefined)?.caFile, '/file.pem', '/flag.pem'],
  ];
```

Replace with:

```ts
    ['cafile', '/file.pem', ['-cafile', '/flag.pem'], (a) => (a.tls as { caFile?: string } | undefined)?.caFile, '/file.pem', '/flag.pem'],
    ['efont', '3270gt16', ['-efont', '3270'], (a) => a.efont, '3270gt16', '3270'],
  ];
```

Append to the end of `packages/gui/test/args.test.ts`:

```ts
describe('-efont (B3)', () => {
  it('takes each of the seven font names; absent is no key (the default, 3270)', () => {
    for (const f of ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32']) {
      expect(parseGuiArgs(['-efont', f, 'vm']).efont).toBe(f);
    }
    expect('efont' in parseGuiArgs(['vm'])).toBe(false);
  });
  it('the last one wins, as every flag does', () => {
    expect(parseGuiArgs(['-efont', '3270gt8', '-efont', '3270gt32', 'vm']).efont).toBe('3270gt32');
  });
  it('refuses any other name with a UsageError naming all seven, remedy first', () => {
    let caught: unknown;
    try { parseGuiArgs(['-efont', '3270GT8', 'vm']); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(UsageError);
    expect((caught as Error).message).toBe(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "3270GT8"');
    expect(() => parseGuiArgs(['-efont', 'atlas', 'vm'])).toThrow(new UsageError(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "atlas"'));
    expect(() => parseGuiArgs(['-efont', '', 'vm'])).toThrow(new UsageError(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not ""'));
  });
  it('a missing value is its own usage error, before the missing host', () => {
    let caught: unknown;
    try { parseGuiArgs(['-efont']); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(UsageError);
    expect(caught).not.toBeInstanceOf(MissingHostError);
    expect((caught as Error).message).toBe(
      '-efont needs a value: 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32');
  });
  it('from the file', () => {
    const file = prefsToArgv({ efont: '3270gt16' }, GUI_PREF_KEYS).argv;
    expect(file).toEqual(['-efont', '3270gt16']);
    expect(parseGuiArgs([...file, 'vm']).efont).toBe('3270gt16');
  });
  it('the usage names it', () => {
    expect(USAGE).toContain('[-efont NAME]');
  });
});
```

In `packages/gui/test/guiPrefs.test.ts`, find:

```ts
import { guiEffectiveArgv, guiPrefsToSave, startupAppearance, startupModel } from '../src/guiPrefs.js';
```

Replace with:

```ts
import { guiEffectiveArgv, guiPrefsToSave, startupAppearance, startupModel } from '../src/guiPrefs.js';
import { UsageError } from '../src/args.js';
```

In the same file, find:

```ts
  it('a missing file is nothing', () => {
    expect(guiEffectiveArgv(['vm'], '/u/preferences.json', mem({}), () => {})).toEqual(['vm']);
  });
});
```

Replace with:

```ts
  it('a missing file is nothing', () => {
    expect(guiEffectiveArgv(['vm'], '/u/preferences.json', mem({}), () => {})).toEqual(['vm']);
  });
  it('a saved font is read, and a bad one is reported against the file as every bad value is (B3)', () => {
    const warnings: string[] = [];
    expect(guiEffectiveArgv(['vm'], '/u/preferences.json', mem({ '/u/preferences.json': '{"efont":"3270gt16"}' }),
      (w) => warnings.push(w))).toEqual(['-efont', '3270gt16', 'vm']);
    expect(warnings).toEqual([]);
    let caught: unknown;
    try {
      guiEffectiveArgv(['vm'], '/u/preferences.json', mem({ '/u/preferences.json': '{"efont":"3270gt14"}' }), () => {});
    } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(UsageError);
    expect((caught as Error).message).toBe('preferences.json: -efont takes one of 3270, 3270gt8, 3270-12, '
      + '3270gt16, 3270-20, 3270gt24, 3270gt32, not "3270gt14"');
    expect(() => guiEffectiveArgv(['vm'], '/u/preferences.json', mem({ '/u/preferences.json': '{"efont":16}' }), () => {}))
      .toThrow(new UsageError('preferences.json: "efont" must be a string'));
  });
});
```

- [ ] **Step 7: Run them and see them fail**

Run: `npm test -- packages/gui/test/args.test.ts packages/gui/test/guiPrefs.test.ts`
Expected failures, and nothing else fails:
- args.test.ts, table row `efont`: `UsageError: unrecognized argument "-efont"`.
- `-efont (B3)` › `takes each of the seven…`, `the last one wins…` and `from the file`: each throws
  `UsageError: unrecognized argument "-efont"`. In `from the file`, the `file` assertion passes
  first, because the key is built.
- `refuses any other name…`: `caught` is a UsageError, but its message is
  `unrecognized argument "-efont"`, so the `toBe` fails.
- `a missing value…`: the message is `unrecognized argument "-efont"`.
- `the usage names it`: `expected 'usage: tn3270-gui [-model M] …' to contain '[-efont NAME]'`.
- `usage covers every flag` still passes, because no `case '-efont':` exists yet.
- guiPrefs.test.ts `a saved font is read…`: throws
  `UsageError: preferences.json: unrecognized argument "-efont"` on the first call.

Total: 8 failed. If `-efont` is IGNORED rather than refused (for example `from the file` fails on
`file` being `[]`), Step 5's build did not run. Run it.

- [ ] **Step 8: Implement -efont in the parser**

In `packages/gui/src/args.ts`, find:

```ts
import { APPEARANCES, type Appearance } from './viewScale.js';
```

Replace with:

```ts
import { APPEARANCES, type Appearance } from './viewScale.js';
import { FONT_NAMES, parseFontName, type FontName } from '@tn3270/canvas';
```

Find:

```ts
  /** `-appearance`: the GUI's own windows' theme (`nativeTheme.themeSource`). Absent means system. */
  appearance?: Appearance;
```

Replace with:

```ts
  /** `-appearance`: the GUI's own windows' theme (`nativeTheme.themeSource`). Absent means system. */
  appearance?: Appearance;
  /**
   * `-efont NAME`: the emulator font, one of canvas's `FONT_NAMES` (x3270's `-efont`). Saved as
   * `efont`. Absent means `DEFAULT_FONT`, `3270`, drawn as before B3.
   */
  efont?: FontName;
```

Find:

```ts
  + `[-scale N] [-appearance system|light|dark] `
```

Replace with:

```ts
  + `[-scale N] [-efont NAME] [-appearance system|light|dark] `
```

Find:

```ts
        args.appearance = value as Appearance;
        i++;
        break;
```

Replace with:

```ts
        args.appearance = value as Appearance;
        i++;
        break;
      case '-efont':
        if (value === undefined) throw new UsageError(`-efont needs a value: ${FONT_NAMES.join(', ')}`);
        // parseFontName throws a plain Error naming the seven; rethrow it as a UsageError so the
        // front end reports it the way it reports every other bad flag (main's `explain`).
        try {
          args.efont = parseFontName(value, flag);
        } catch (err) {
          throw new UsageError(err instanceof Error ? err.message : String(err));
        }
        i++;
        break;
```

- [ ] **Step 9: Run them and see them pass**

Run: `npm test -- packages/gui/test/args.test.ts packages/gui/test/guiPrefs.test.ts`
Expected: every test in both files passes. That includes the `efont` table row, the six
`-efont (B3)` tests, `usage covers every flag` (which now finds `-efont`) and
`a saved font is read…`.

- [ ] **Step 10: Write the failing save-rule tests**

Append to the end of `packages/gui/test/guiPrefs.test.ts`:

```ts
describe('guiPrefsToSave with the font (B3)', () => {
  const off = { scheme: 'default', highlightBold: false, cursorColor: false };
  it('saves a font chosen from the menu, and leaves the built-in default out', () => {
    expect(guiPrefsToSave([], undefined, { ...off, efont: '3270gt16' })).toEqual({ efont: '3270gt16' });
    expect(guiPrefsToSave([], undefined, { ...off, efont: '3270' })).toEqual({});
  });
  it('saves the default when argv had chosen another, so the menu choice wins (the scheme\'s rule)', () => {
    expect(guiPrefsToSave(['-efont', '3270gt16'], undefined, { ...off, efont: '3270' })).toEqual({ efont: '3270' });
  });
  it('a menu choice replaces argv\'s', () => {
    expect(guiPrefsToSave(['-efont', '3270gt16', 'vm'], undefined, { ...off, efont: '3270gt32' }))
      .toEqual({ efont: '3270gt32' });
  });
  it('the font and the scale are saved side by side: the ladder position is never stored', () => {
    expect(guiPrefsToSave([], undefined, { ...off, efont: '3270-12', scale: 2 })).toEqual({ efont: '3270-12', scale: 2 });
  });
  it('without a runtime font, argv\'s is saved as it was', () => {
    expect(guiPrefsToSave(['-efont', '3270-20'], undefined)).toEqual({ efont: '3270-20' });
    expect(guiPrefsToSave(['-efont', '3270-20'], undefined, off)).toEqual({ efont: '3270-20' });
  });
});
```

- [ ] **Step 11: Run it and see it fail**

Run: `npm test -- packages/gui/test/guiPrefs.test.ts`
Expected: 4 failed. Everything else passes.
- `saves a font chosen from the menu…`: received `{}`, expected `{ efont: '3270gt16' }`.
- `saves the default when argv had chosen another…`: received `{ efont: '3270gt16' }`.
- `a menu choice replaces argv's`: received `{ efont: '3270gt16' }`.
- `the font and the scale are saved side by side…`: received `{ scale: 2 }`.
- `without a runtime font, argv's is saved as it was` passes. It guards against a rule that
  deletes the key when there is no runtime font (Step 13).

- [ ] **Step 12: Implement the save rule**

In `packages/gui/src/guiPrefs.ts`, find:

```ts
import type { Appearance } from './viewScale.js';
```

Replace with:

```ts
import type { Appearance } from './viewScale.js';
import { DEFAULT_FONT, type FontName } from '@tn3270/canvas';
```

Find:

```ts
  /** View -> Appearance. Absent is treated as not set by the menu. */
  readonly appearance?: Appearance;
}
```

Replace with:

```ts
  /** View -> Appearance. Absent is treated as not set by the menu. */
  readonly appearance?: Appearance;
  /** View -> Font and Bigger/Smaller's current font (B3). Absent is treated as not set by the menu. */
  readonly efont?: FontName;
}
```

Find:

```ts
    if (runtime.appearance !== undefined && (runtime.appearance !== 'system' || 'appearance' in prefs)) {
      prefs['appearance'] = runtime.appearance;
    }
  }
```

Replace with:

```ts
    if (runtime.appearance !== undefined && (runtime.appearance !== 'system' || 'appearance' in prefs)) {
      prefs['appearance'] = runtime.appearance;
    }
    // The font by the scheme's rule: only once it is not the built-in default, or argv had set one,
    // so a menu choice back to 3270 replaces a saved `3270gt16` instead of leaving it.
    if (runtime.efont !== undefined && (runtime.efont !== DEFAULT_FONT || 'efont' in prefs)) {
      prefs['efont'] = runtime.efont;
    }
  }
```

- [ ] **Step 13: Run it and see it pass, then build and run the three packages**

Run: `npm test -- packages/gui/test/guiPrefs.test.ts`
Expected: every test passes, the five new ones included.

Run: `npm run build`
Expected: exits 0. This typechecks `src/`. `args.efont = parseFontName(...)` and the
`RuntimeOptions.efont` field must compile under `exactOptionalPropertyTypes`.

Run: `npm test -- packages/frontend packages/gui packages/tui`
Expected: every file passes. `packages/tui` is included because it loads `TUI_PREF_KEYS` from the
same module, and the TUI must still not know `efont`.

Run: `npm run typecheck`
Expected: exits 0 (this checks the test files, which the build does not: each package's
`tsconfig.json` includes only `src/`, and CI's `typecheck:tests` runs `tsconfig.test.json`).

Run: `git status --short --untracked-files=no`
Expected: exactly these six modified files:
`packages/frontend/src/prefs.ts`, `packages/frontend/test/prefs.test.ts`,
`packages/gui/src/args.ts`, `packages/gui/src/guiPrefs.ts`, `packages/gui/test/args.test.ts`,
`packages/gui/test/guiPrefs.test.ts`.

- [ ] **Step 14: Commit**

```bash
git add packages/frontend/src/prefs.ts packages/frontend/test/prefs.test.ts \
  packages/gui/src/args.ts packages/gui/src/guiPrefs.ts \
  packages/gui/test/args.test.ts packages/gui/test/guiPrefs.test.ts
git commit -m "gui: -efont NAME and the efont preference

-efont takes one of canvas's seven FONT_NAMES. parseFontName's error is
rethrown as a UsageError, and a missing value lists the seven too. The
flag is in USAGE. efont is a GUI-only string key in GUI_PREF_KEYS.
frontend cannot import canvas, so the value is checked by the GUI parser
that guiEffectiveArgv already runs on the file's tokens: a bad saved
font names preferences.json. guiPrefsToSave saves the runtime font by the
scheme's rule: when it is not 3270, or the startup argv had one. Nothing
reads args.efont yet; main.ts is wired in a later task.

Generated with AI

Co-Authored-By: SLAC AI"
```

Run: `git status --short --untracked-files=no`
Expected: no output. The controls below revert files with `git checkout`, which is safe only on
a clean, committed tree. (`--untracked-files=no` because unrelated untracked files, such as an
uncommitted plan file, may be present; the controls revert tracked files only.)

- [ ] **Step 15: Controls. Each mutation must fail the named test; restore after each**

Run every control from the committed tree. After each one, run
`git checkout -- <the file>` and then `git status --short --untracked-files=no`, which must print nothing. vitest
transforms `src/` directly for each package's own tests, so none of these needs a build. Control 1
mutates a frontend file but is checked by frontend's own test, which imports `../src`.

1. **Key in `COMMON` instead of `GUI_PREF_KEYS`.** In `packages/frontend/src/prefs.ts`, delete
   the `{ key: 'efont', … }` line from `GUI_PREF_KEYS`. Add
   `{ key: 'efont', flag: '-efont', type: 'string' },` as the last entry of `COMMON`.
   Run `npm test -- packages/frontend/test/prefs.test.ts`.
   Must fail: `is a string key for the GUI only…` (the TUI lookup is defined) and
   `the TUI warns about it and skips it` (argv is `['-efont', '3270gt16']` with no warning).
   Restore: `git checkout -- packages/frontend/src/prefs.ts`.
2. **Flag missing from the usage line.** In `packages/gui/src/args.ts`, change
   `` `[-scale N] [-efont NAME] [-appearance system|light|dark] ` `` back to
   `` `[-scale N] [-appearance system|light|dark] ` ``.
   Run `npm test -- packages/gui/test/args.test.ts`.
   Must fail: `the usage names it` and `usage covers every flag` (`expected [ '-efont' ] to deeply equal []`).
   Restore: `git checkout -- packages/gui/src/args.ts`.
3. **The plain Error escapes unwrapped.** In `packages/gui/src/args.ts`, replace the whole
   `try { args.efont = parseFontName(value, flag); } catch (err) { … }` block with
   `args.efont = parseFontName(value, flag);`.
   Run `npm test -- packages/gui/test/args.test.ts`.
   Must fail: `refuses any other name with a UsageError…`, at `toBeInstanceOf(UsageError)`. The
   message is unchanged, which is why the test checks the type.
   Restore: `git checkout -- packages/gui/src/args.ts`.
4. **First occurrence wins** (a file's font would beat the typed flag). In
   `packages/gui/src/args.ts`, change `args.efont = parseFontName(value, flag);` to
   `args.efont ??= parseFontName(value, flag);`.
   Run `npm test -- packages/gui/test/args.test.ts`.
   Must fail: the table row `efont` (expected `'3270'`, received `'3270gt16'`) and
   `the last one wins…` (received `'3270gt8'`).
   Restore: `git checkout -- packages/gui/src/args.ts`.
5. **Argv's font survives a menu choice of the default.** In `packages/gui/src/guiPrefs.ts`, change
   `(runtime.efont !== DEFAULT_FONT || 'efont' in prefs)` to `runtime.efont !== DEFAULT_FONT`.
   Run `npm test -- packages/gui/test/guiPrefs.test.ts`.
   Must fail: `saves the default when argv had chosen another…` (received `{ efont: '3270gt16' }`).
   Restore: `git checkout -- packages/gui/src/guiPrefs.ts`.
6. **The default is always saved.** In `packages/gui/src/guiPrefs.ts`, change
   `if (runtime.efont !== undefined && (runtime.efont !== DEFAULT_FONT || 'efont' in prefs)) {` to
   `if (runtime.efont !== undefined) {`.
   Run `npm test -- packages/gui/test/guiPrefs.test.ts`.
   Must fail: `saves a font chosen from the menu, and leaves the built-in default out`, at its
   second assertion (received `{ efont: '3270' }`).
   Restore: `git checkout -- packages/gui/src/guiPrefs.ts`.
7. **No runtime font deletes argv's.** In `packages/gui/src/guiPrefs.ts`, add
   `else delete prefs['efont'];` directly after the closing `}` of the new `if`.
   Run `npm test -- packages/gui/test/guiPrefs.test.ts`.
   Must fail: `without a runtime font, argv's is saved as it was`, at its second assertion
   (received `{}`). The first assertion passes `runtime` as undefined, so it never reaches the
   block.
   Restore: `git checkout -- packages/gui/src/guiPrefs.ts`.
8. **The undefined guard dropped.** In `packages/gui/src/guiPrefs.ts`, change
   `if (runtime.efont !== undefined && (runtime.efont !== DEFAULT_FONT || 'efont' in prefs)) {` to
   `if (runtime.efont !== DEFAULT_FONT || 'efont' in prefs) {`. This compiles, because `prefs` is
   `Record<string, unknown>`.
   Run `npm test -- packages/gui/test/guiPrefs.test.ts`.
   Must fail: `without a runtime font, argv's is saved as it was`, at its second assertion
   (received `{ efont: undefined }`).
   Restore: `git checkout -- packages/gui/src/guiPrefs.ts`.

The bad-saved-font test (`a saved font is read, and a bad one is reported…`) already failed
for the right reason in Step 7: `-efont` was refused as `unrecognized argument`, so the exact
`-efont takes one of …` text was not produced. That red run is its control.

Final check: run `git status --short --untracked-files=no` (expect no output) and
`npm test -- packages/frontend packages/gui` (expect every file to pass).

**Report.** Report any place where the repo disagreed with the quoted anchors above. Report
whether any existing test other than the `efont` table row needed an edit, which should be
none.

---

### Task 8: menu.ts: View -> Font and ladder-driven Bigger/Smaller

This task changes the View menu's input from two scale integers (`current`, `max`) to the ladder's
two answers (`canBigger`, `canSmaller`) plus the current `font`. It adds a View -> Font radio
submenu with x3270's seven fonts, labels and order, and adds `MenuHandlers.onFont`. `menu.ts`
holds no ladder logic. `main.ts` computes `canBigger`/`canSmaller` (Task 9 will do it with
`fontLadder.ts`'s `stepFrom`), and this file only turns them into enabled states. That keeps the
module pure, with no cell sizes in it.

**Files:**
- Modify: `packages/gui/src/menu.ts`
  - header comment, lines 17-23 (it lists what the module imports)
  - imports, lines 25-31 (add `@tn3270/canvas`)
  - `MenuHandlers` View fields, lines 174-183 (`onBigger`/`onSmaller` docs; add `onFont`)
  - `ViewMenu`, lines 186-193
  - `viewMenuStates`, lines 197-210
  - `viewScaleItems`, lines 212-241 (the Font submenu)
- Modify: `packages/gui/src/main.ts`, lines 1751-1770 (`viewMenu`/`rescale`). This is a MINIMAL
  BRIDGE that keeps the build green. Task 9 replaces it with the ladder.
- Test: `packages/gui/test/menu.test.ts`
  - the import, lines 6-10 (add `type ViewMenu`)
  - `describe('applyChoiceStates')`, lines 361-425 (one new test after line 424)
  - `describe('the View menu scale and Appearance items')`, lines 571-643 (helper rewritten, five
    tests edited, three added)

**Prerequisite (Task 1):** `@tn3270/canvas` exports `FONT_NAMES`, `FONT_LABELS` and `FontName`
from its barrel, and canvas has been built. Check:

```bash
cd /home/a/athor/git/tn3270 && rg -n "FONT_NAMES|FONT_LABELS|FontName" packages/canvas/dist/index.d.ts packages/canvas/dist/fonts.d.ts
```

Expected: `index.d.ts` has an export line naming `FONT_NAMES` and `FONT_LABELS`, and `fonts.d.ts`
declares `FONT_NAMES`, `FontName` and `FONT_LABELS`. If neither file exists, run `npm run build` first.
If `FontName` is not reachable from `index.d.ts` (Task 1 Step 11 adds it, so this should not
happen), add `export type { FontName } from './fonts.js';` to `packages/canvas/src/index.ts`, run
`npm run build`, and record this in the task report as a Task 1 omission. If you added it, commit it
separately before Step 1, so that no later revert or branch switch can lose it:

```bash
cd /home/a/athor/git/tn3270 && git add packages/canvas/src/index.ts && git commit -F - <<'EOF'
canvas: export type FontName (Task 1 omission)

Generated with AI

Co-Authored-By: SLAC AI
EOF
```

**Why Font goes in the View menu's scale group (after Snap Window, before the Appearance
separator), not under Options as in x3270 or in a group of its own.** In x3270 the Font
pullright is on the Options menu (`x3270/menubar.c:2365-2398`, label `Font` at
`x3270/fb-x3270:979`). Here the spec (§2, Decision 1) makes x3270's font list *part of the same
control* as Bigger and Smaller: one ladder, where choosing a font is a jump to that font's Fit,
much as Fit Window is a jump to the current font's. Bigger, Smaller, Fit and Snap are all under
View (B2 Part 2b, parity row `window-size-and-font-scale`: "Snap is under View, not Options"). If
Font went under Options, the size control would be split across two menus. If it had a group of
its own, the menu would show Font as unrelated to Bigger and Smaller, which the ladder makes
false. Appearance (theme) is not a size control, so its separator stays where it is. Putting Font
last in the group keeps Bigger..Snap at indices 3-6, so the `slice(3, 7)` assertions and
the keyboard order users know do not move. The new View layout is:

| index | item |
|---|---|
| 0 | Keypad |
| 1 | Keyboard |
| 2 | separator |
| 3 | Bigger (`Ctrl+=`) |
| 4 | Smaller (`Ctrl+-`) |
| 5 | Fit Window (`Ctrl+0`) |
| 6 | Snap Window |
| 7 | **Font ▸** (seven radios, no accelerators) |
| 8 | separator |
| 9 | Appearance ▸ (was index 8) |

The Font items get no accelerators. x3270 has none, and seven new chords would need a collision
review against `canvas/src/keys.ts`. The Font items are always enabled, like Fit and Snap. When
the ladder is empty (amendment item 6) Bigger and Smaller are disabled, but choosing a font still
draws it at its Fit (`targetScale` never goes below 1), which is the "draws as today" behaviour.

**Existing tests that change (expected edits, not regressions):**

| test (in `menu.test.ts`) | what changes | why |
|---|---|---|
| the `view()` helper (:576-577) | `(current, max, appearance)` becomes `(o: Partial<ViewMenu> = {})` with defaults `canBigger: true, canSmaller: true, font: '3270', appearance: 'system'` | the `ViewMenu` contract replaced `current`/`max` |
| `lays out Keypad, Keyboard, the four scale items, then Appearance` (:581-590) | renamed `…the four scale items, Font, then Appearance`. The label list becomes `['Keypad', 'Keyboard', '-', 'Bigger', 'Smaller', 'Fit Window', 'Snap Window', 'Font', '-', 'Appearance']`. `items.slice(3, 7)` is **unchanged**. `items[8]!.submenu` becomes `items[9]!.submenu` | Font inserted at index 7 |
| `no accelerator in the whole template is used twice` (:596-609) | `view(1, 3)` becomes `view()` | helper signature. The walk already recurses into submenus, so it covers the Font radios |
| `Bigger stops at max, Smaller at 1; Fit and Snap are always enabled` (:611-618) | renamed `Bigger and Smaller follow canBigger and canSmaller; Fit and Snap are always enabled`. The table is over the four `(canBigger, canSmaller)` combinations, and a template check is added | the enabled rule moved to `main.ts`'s ladder |
| `checks exactly the current Appearance, and the template agrees` (:620-627) | `view(1, 2, a)` becomes `view({ appearance: a })`. The checked list becomes `['font:3270', 'appearance-<a>']` (the font radio is checked too). `[8]` becomes `[9]` | a second radio group exists. Index shift |
| `wires each item to its handler` (:629-642) | `h` gains `onFont`. `view(2, 3)` becomes `view()`. The clicks walk `items[7]!.submenu` (seven fonts) before `items[9]!.submenu`, and the expected call list gains the seven `font:<name>` entries between `snap` and `appearance:system` | new handler. Index shift |

Unchanged, checked against the source: every test that builds the template without a `ViewMenu`
(lines 13-178, 180-215 including the literal pre-Model template, and the File menu tests at
645-738), and `without a ViewMenu, View is exactly Keypad and Keyboard` (:592-594). With no
`ViewMenu`, `viewScaleItems` is not called, so the Font submenu is absent there too.

- [ ] **Step 1: Write the failing tests**

Before editing, record the whole-suite baseline:

```bash
cd /home/a/athor/git/tn3270 && npm test
```

Record the `Tests  N passed (N)` line; N is the baseline Step 5 checks against.

In `packages/gui/test/menu.test.ts`, find the import (lines 6-10):

```ts
import {
  buildMenuTemplate, modelMenuStates, applyChoiceStates, optionsMenuStates, viewMenuStates, fileMenuStates,
  type FileMenu,
  type MutableChoice, type GeometryMenu, type OptionsMenu, type MenuItemTemplate,
} from '../src/menu.js';
```

and replace it with:

```ts
import {
  buildMenuTemplate, modelMenuStates, applyChoiceStates, optionsMenuStates, viewMenuStates, fileMenuStates,
  type FileMenu,
  type MutableChoice, type GeometryMenu, type OptionsMenu, type MenuItemTemplate, type ViewMenu,
} from '../src/menu.js';
```

In `describe('applyChoiceStates', ...)`, find the last test's end and the describe's close (lines
415-425):

```ts
  it('writes enabled onto every item, and skips an id the menu does not have', () => {
    const a: MutableChoice = { checked: false, enabled: true };
    const b: MutableChoice = { checked: false, enabled: true };
    applyChoiceStates([
      { id: 'a', checked: false, enabled: false },
      { id: 'gone', checked: true, enabled: false },
      { id: 'b', checked: false, enabled: false },
    ], (id) => (id === 'a' ? a : id === 'b' ? b : null));
    expect([a.enabled, b.enabled]).toEqual([false, false]);
  });
});
```

and replace it with:

```ts
  it('writes enabled onto every item, and skips an id the menu does not have', () => {
    const a: MutableChoice = { checked: false, enabled: true };
    const b: MutableChoice = { checked: false, enabled: true };
    applyChoiceStates([
      { id: 'a', checked: false, enabled: false },
      { id: 'gone', checked: true, enabled: false },
      { id: 'b', checked: false, enabled: false },
    ], (id) => (id === 'a' ? a : id === 'b' ? b : null));
    expect([a.enabled, b.enabled]).toEqual([false, false]);
  });

  it('leaves exactly the current font and Appearance checked, on View radios where false means select', () => {
    // B3: View -> Font is a SECOND radio group in the View menu, refreshed by id like Appearance.
    // The ids are written out, not derived from FONT_NAMES, so a renamed or reordered id fails here.
    const fontIds = ['font:3270', 'font:3270gt8', 'font:3270-12', 'font:3270gt16', 'font:3270-20',
      'font:3270gt24', 'font:3270gt32'];
    const items = electronLikeRadios([fontIds, ['appearance-system', 'appearance-light', 'appearance-dark']]);
    items.get('font:3270gt32')!.checked = true;    // what a click on 32-point Font leaves behind
    items.get('appearance-dark')!.checked = true;
    applyChoiceStates(
      viewMenuStates({ canBigger: true, canSmaller: true, font: '3270-12', appearance: 'light' }),
      (id) => items.get(id) ?? null);
    expect([...items].filter(([, i]) => i.checked).map(([id]) => id))
      .toEqual(['font:3270-12', 'appearance-light']);
  });
});
```

Then replace the whole `describe('the View menu scale and Appearance items', ...)` block, lines
571-643. It starts with the comment line
`/** B2 Part 2b: the View menu's scale items and Appearance, present only with a \`ViewMenu\`. */`
and ends with the `});` just before `describe('the File menu (15b C; x3270 menubar.c:650, :668)'`.
The new block:

```ts
/**
 * B2 Part 2b: the View menu's scale items and Appearance, present only with a `ViewMenu`.
 * B3: the ladder's two answers drive Bigger and Smaller, and View -> Font sits after Snap Window.
 */
describe('the View menu scale, Font and Appearance items', () => {
  type Item = {
    label?: string; id?: string; type?: string; accelerator?: string; checked?: boolean;
    enabled?: boolean; click?: () => void; submenu?: Item[];
  };
  const view = (o: Partial<ViewMenu> = {}): ViewMenu =>
    ({ canBigger: true, canSmaller: true, font: '3270', appearance: 'system', ...o });
  const viewItems = (t: readonly MenuItemTemplate[]) => (t.find((m) => m.label === 'View')!.submenu as Item[]);

  it('lays out Keypad, Keyboard, the four scale items, Font, then Appearance', () => {
    const items = viewItems(buildMenuTemplate('linux', undefined, undefined, undefined, view()));
    expect(items.map((i) => i.type === 'separator' ? '-' : i.label)).toEqual(
      ['Keypad', 'Keyboard', '-', 'Bigger', 'Smaller', 'Fit Window', 'Snap Window', 'Font', '-', 'Appearance']);
    expect(items.slice(3, 7).map((i) => [i.id, i.accelerator])).toEqual([
      ['view-bigger', 'Ctrl+='], ['view-smaller', 'Ctrl+-'], ['view-fit', 'Ctrl+0'], ['view-snap', undefined]]);
    expect(items[9]!.submenu!.map((i) => [i.label, i.id, i.type])).toEqual([
      ['System', 'appearance-system', 'radio'], ['Light', 'appearance-light', 'radio'],
      ['Dark', 'appearance-dark', 'radio']]);
  });

  it('View -> Font: x3270\'s seven fonts, its labels and its order (fb-x3270:151-158), one radio group', () => {
    const items = viewItems(buildMenuTemplate('linux', undefined, undefined, undefined, view()));
    expect(items[7]!.label).toBe('Font');
    expect(items[7]!.submenu!.map((i) => [i.label, i.id, i.type, i.accelerator])).toEqual([
      ['3270 Font (14 point)', 'font:3270', 'radio', undefined],
      ['8-point Font', 'font:3270gt8', 'radio', undefined],
      ['12-point Font', 'font:3270-12', 'radio', undefined],
      ['16-point Font', 'font:3270gt16', 'radio', undefined],
      ['20-point Font', 'font:3270-20', 'radio', undefined],
      ['24-point Font', 'font:3270gt24', 'radio', undefined],
      ['32-point Font', 'font:3270gt32', 'radio', undefined],
    ]);
  });

  it('without a ViewMenu, View is exactly Keypad and Keyboard, as before', () => {
    expect(viewItems(buildMenuTemplate('linux')).map((i) => i.label)).toEqual(['Keypad', 'Keyboard']);
  });

  it('no accelerator in the whole template is used twice', () => {
    for (const platform of ['darwin', 'linux', 'win32'] as const) {
      const accels: string[] = [];
      const walk = (items: readonly Item[]): void => {
        for (const i of items) {
          if (i.accelerator !== undefined) accels.push(i.accelerator);
          if (i.submenu !== undefined) walk(i.submenu);
        }
      };
      walk(buildMenuTemplate(platform, undefined, undefined, undefined, view()) as Item[]);
      expect(accels.length, platform).toBeGreaterThanOrEqual(3);
      expect(new Set(accels).size, `${platform}: ${accels.join(' ')}`).toBe(accels.length);
    }
  });

  it('Bigger and Smaller follow canBigger and canSmaller; Fit and Snap are always enabled', () => {
    const en = (canBigger: boolean, canSmaller: boolean) =>
      Object.fromEntries(viewMenuStates(view({ canBigger, canSmaller })).map((s) => [s.id, s.enabled]));
    // The two ASYMMETRIC rows are the ones a swapped wiring fails; the symmetric rows catch a constant.
    expect(en(true, false)).toMatchObject({ 'view-bigger': true, 'view-smaller': false, 'view-fit': true, 'view-snap': true });
    expect(en(false, true)).toMatchObject({ 'view-bigger': false, 'view-smaller': true, 'view-fit': true, 'view-snap': true });
    expect(en(true, true)).toMatchObject({ 'view-bigger': true, 'view-smaller': true });
    expect(en(false, false)).toMatchObject({ 'view-bigger': false, 'view-smaller': false, 'view-fit': true, 'view-snap': true });
    // And the template agrees (it reads the same states).
    const items = viewItems(buildMenuTemplate('linux', undefined, undefined, undefined,
      view({ canBigger: false, canSmaller: true })));
    expect(items.slice(3, 7).map((i) => i.enabled)).toEqual([false, true, true, true]);
  });

  it('checks exactly the current font, keeps every font enabled, and the template agrees', () => {
    const cases = [
      ['3270', true, true, 'font:3270'],
      ['3270gt16', false, false, 'font:3270gt16'],
      ['3270gt32', false, true, 'font:3270gt32'],
    ] as const;
    for (const [font, canBigger, canSmaller, id] of cases) {
      const fonts = viewMenuStates(view({ font, canBigger, canSmaller })).filter((s) => s.id.startsWith('font:'));
      expect(fonts.length, font).toBe(7);
      expect(fonts.filter((s) => s.checked === true).map((s) => s.id), font).toEqual([id]);
      expect(fonts.every((s) => s.enabled), font).toBe(true);
      const sub = viewItems(buildMenuTemplate('linux', undefined, undefined, undefined,
        view({ font, canBigger, canSmaller })))[7]!.submenu!;
      expect(sub.filter((i) => i.checked === true).map((i) => i.id), font).toEqual([id]);
    }
  });

  it('checks exactly the current Appearance, and the template agrees', () => {
    for (const a of ['system', 'light', 'dark'] as const) {
      const checked = viewMenuStates(view({ appearance: a })).filter((s) => s.checked === true).map((s) => s.id);
      expect(checked).toEqual(['font:3270', `appearance-${a}`]);
      const sub = viewItems(buildMenuTemplate('linux', undefined, undefined, undefined, view({ appearance: a })))[9]!.submenu!;
      expect(sub.filter((i) => i.checked).map((i) => i.id)).toEqual([`appearance-${a}`]);
    }
  });

  it('wires each item to its handler', () => {
    const calls: string[] = [];
    const h = {
      onCopy: () => {}, onPaste: () => {}, onKeypad: () => {}, onKeyboard: () => {},
      onBigger: () => calls.push('bigger'), onSmaller: () => calls.push('smaller'),
      onFit: () => calls.push('fit'), onSnap: () => calls.push('snap'),
      onFont: (f: string) => calls.push(`font:${f}`),
      onAppearance: (a: string) => calls.push(`appearance:${a}`),
    };
    const items = viewItems(buildMenuTemplate('linux', h, undefined, undefined, view()));
    for (const i of items.slice(3, 7)) i.click!();
    for (const i of items[7]!.submenu!) i.click!();
    for (const i of items[9]!.submenu!) i.click!();
    expect(calls).toEqual(['bigger', 'smaller', 'fit', 'snap',
      'font:3270', 'font:3270gt8', 'font:3270-12', 'font:3270gt16', 'font:3270-20', 'font:3270gt24', 'font:3270gt32',
      'appearance:system', 'appearance:light', 'appearance:dark']);
  });

  it('omits the Font items\' click with no onFont, as every optional handler does', () => {
    // exactOptionalPropertyTypes: an absent handler leaves `click` ABSENT, not present-and-undefined.
    const noop = (): void => {};
    const items = viewItems(buildMenuTemplate('linux',
      { onCopy: noop, onPaste: noop, onKeypad: noop, onKeyboard: noop }, undefined, undefined, view()));
    for (const i of items[7]!.submenu!) {
      expect(Object.prototype.hasOwnProperty.call(i, 'click'), i.id).toBe(false);
    }
  });
});
```

- [ ] **Step 2: Run the tests and watch them fail**

```bash
cd /home/a/athor/git/tn3270 && npm test -- packages/gui/test/menu.test.ts
```

Expected: `Tests  8 failed | 56 passed (64)`. The file had 60 tests (58 `it` plus line 672's
two-case `it.each`). This step adds three to the View describe and one to `applyChoiceStates`, so
it now has 64. vitest does not typecheck, so it
runs against the old `menu.ts`, where `v.current`/`v.max` are `undefined`, both comparisons are
`false`, and there are no `font:` states and no Font item. The eight failures:

1. `applyChoiceStates > leaves exactly the current font and Appearance checked, …`: received
   `['font:3270gt32', 'appearance-light']`. No font state exists, so the pre-clicked 32-point
   radio is never corrected.
2. `… > lays out Keypad, Keyboard, the four scale items, Font, then Appearance`: the received
   label list has no `'Font'`, and only nine entries.
3. `… > View -> Font: x3270's seven fonts, …`: `items[7]` is the separator, so its label is
   `undefined`, not `'Font'`.
4. `… > Bigger and Smaller follow canBigger and canSmaller; …`: `en(true, false)` has
   `'view-bigger': false`.
5. `… > checks exactly the current font, …`: `fonts.length` is 0, not 7.
6. `… > checks exactly the current Appearance, …`: received `['appearance-system']`, expected
   `['font:3270', 'appearance-system']`.
7. `… > wires each item to its handler`: `TypeError` (`items[7]!.submenu` is undefined on the
   separator, and `for…of` over it throws).
8. `… > omits the Font items' click with no onFont, …`: the same `TypeError`.

`no accelerator in the whole template is used twice` and `without a ViewMenu, …` pass both
before and after, since they were edited only for the helper's signature.

- [ ] **Step 3: Implement `menu.ts`**

All edits are in `packages/gui/src/menu.ts`.

(a) Header comment. Find (lines 19-22):

```ts
 * the result to `Menu.buildFromTemplate`. That is the same split the transfer window used to stay
 * testable. `@tn3270/core` IS imported, by the Model menu below: it is plain data and pure
 * functions, and the model list and the size wording must come from the one place a connect
 * reads them, not from a copy here. `@tn3270/frontend` only for a type.
```

Replace with:

```ts
 * the result to `Menu.buildFromTemplate`. That is the same split the transfer window used to stay
 * testable. `@tn3270/core` IS imported, by the Model menu below: it is plain data and pure
 * functions, and the model list and the size wording must come from the one place a connect
 * reads them, not from a copy here. `@tn3270/frontend` only for a type. `@tn3270/canvas` for
 * View -> Font's list and labels (`FONT_NAMES`, `FONT_LABELS`), the one list `-efont` and the
 * atlas bake also read; `viewScale.ts` already imports that barrel.
```

(b) Imports. Find (line 25):

```ts
import { APPEARANCES, type Appearance } from './viewScale.js';
```

Replace with:

```ts
import { APPEARANCES, type Appearance } from './viewScale.js';
import { FONT_LABELS, FONT_NAMES, type FontName } from '@tn3270/canvas';
```

(c) `MenuHandlers`' View fields. Find (lines 174-183):

```ts
  /** View -> Bigger: one whole-number scale up, and the window resized to it (B2 Part 2b). */
  readonly onBigger?: () => void;
  /** View -> Smaller: one scale down. */
  readonly onSmaller?: () => void;
  /** View -> Fit Window: back to the largest scale that fits 80% of the work area. */
  readonly onFit?: () => void;
  /** View -> Snap Window: the window resized to exactly the scale it is drawing at. */
  readonly onSnap?: () => void;
  /** View -> Appearance: the GUI's own windows' theme. */
  readonly onAppearance?: (appearance: Appearance) => void;
```

Replace with:

```ts
  /**
   * View -> Bigger: one step up the font ladder (B3; `fontLadder.ts`), switching the font when the
   * next step is in another one, and the window resized to it. Was one whole-number scale (B2 2b).
   */
  readonly onBigger?: () => void;
  /** View -> Smaller: one ladder step down. */
  readonly onSmaller?: () => void;
  /** View -> Fit Window: the current font at the largest scale that fits 80% of the work area. */
  readonly onFit?: () => void;
  /** View -> Snap Window: the window resized to exactly the scale it is drawing at. */
  readonly onSnap?: () => void;
  /**
   * View -> Font (B3): draw in this font, the scale choice cleared, so it draws at that font's Fit
   * (spec §2). A switch of atlas only: the session and the connection are untouched.
   */
  readonly onFont?: (font: FontName) => void;
  /** View -> Appearance: the GUI's own windows' theme. */
  readonly onAppearance?: (appearance: Appearance) => void;
```

(d) `ViewMenu` and `viewMenuStates`. Find (lines 185-210), from
`/** The View menu's scale and Appearance inputs (B2 Part 2b), read off the window each refresh. */`
through the closing `}` of `viewMenuStates`:

```ts
/** The View menu's scale and Appearance inputs (B2 Part 2b), read off the window each refresh. */
export interface ViewMenu {
  /** The scale the window is drawing at now (`currentScale`). */
  readonly current: number;
  /** Bigger's bound (`maxScale`). */
  readonly max: number;
  readonly appearance: Appearance;
}

const APPEARANCE_LABELS: Readonly<Record<Appearance, string>> = { system: 'System', light: 'Light', dark: 'Dark' };

/**
 * The View menu's scale and Appearance states, as `optionsMenuStates` is for Options. Bigger is
 * enabled below `max` and Smaller above 1; Fit and Snap always. The Appearance radios carry
 * `checked` both ways, and `applyChoiceStates` writes only the true one (the radio quirk).
 */
export function viewMenuStates(v: ViewMenu): ChoiceState[] {
  return [
    { id: 'view-bigger', enabled: v.current < v.max },
    { id: 'view-smaller', enabled: v.current > 1 },
    { id: 'view-fit', enabled: true },
    { id: 'view-snap', enabled: true },
    ...APPEARANCES.map((a) => ({ id: `appearance-${a}`, checked: a === v.appearance, enabled: true })),
  ];
}
```

Replace with:

```ts
/**
 * The View menu's inputs (B2 Part 2b; B3 the font ladder), read off the window each refresh.
 *
 * THE LADDER'S ANSWERS, NOT ITS INPUTS. `main.ts` asks `fontLadder.ts`'s `stepFrom` whether a step
 * exists each way from the step being drawn and passes the two booleans, so this file needs no cell
 * sizes and no work area, and its states stay a pure function a test can enumerate. (It took
 * `current`/`max` scale integers until B3; a ladder end is not "scale 1" or "max" any more.)
 */
export interface ViewMenu {
  /** Bigger has a step to go to: `stepFrom(ladder, cells, at, 1) !== undefined`. */
  readonly canBigger: boolean;
  /** Smaller has a step to go to: `stepFrom(ladder, cells, at, -1) !== undefined`. */
  readonly canSmaller: boolean;
  /** The font being drawn; its View -> Font radio is the checked one. */
  readonly font: FontName;
  readonly appearance: Appearance;
}

const APPEARANCE_LABELS: Readonly<Record<Appearance, string>> = { system: 'System', light: 'Light', dark: 'Dark' };

/**
 * The View menu's states, as `optionsMenuStates` is for Options, in menu order. Bigger and Smaller
 * are enabled when the ladder has a step that way; Fit, Snap and every font always (choosing a font
 * draws it at its Fit, which exists even when no ladder step fits the work area). The Font and
 * Appearance radios carry `checked` both ways, and `applyChoiceStates` writes only the true one
 * (the radio quirk). NO `checkbox` ON THE FONTS: that flag writes `false` too, which on a radio
 * selects the item, and the last font would end up checked after every refresh.
 */
export function viewMenuStates(v: ViewMenu): ChoiceState[] {
  return [
    { id: 'view-bigger', enabled: v.canBigger },
    { id: 'view-smaller', enabled: v.canSmaller },
    { id: 'view-fit', enabled: true },
    { id: 'view-snap', enabled: true },
    ...FONT_NAMES.map((f) => ({ id: `font:${f}`, checked: f === v.font, enabled: true })),
    ...APPEARANCES.map((a) => ({ id: `appearance-${a}`, checked: a === v.appearance, enabled: true })),
  ];
}
```

(e) `viewScaleItems`. Find (lines 212-241):

```ts
/**
 * The View menu's scale items and Appearance submenu. CTRL ON EVERY PLATFORM, as Ctrl+K and Ctrl+B
 * are: none of `= - 0` is bound in the 3270 keyboard (`canvas/src/keys.ts` CTRL). Bigger is `Ctrl+=`,
 * not `Ctrl+Plus`: on a US layout `+` needs Shift, and `=` is the key marked `+`, which is what
 * browsers bind for zoom in.
 */
function viewScaleItems(v: ViewMenu, handlers: MenuHandlers | undefined): MenuItemTemplate[] {
  const states = new Map(viewMenuStates(v).map((st) => [st.id, st]));
  const state = (id: string) => {
    const st = states.get(id)!;
    return { id, enabled: st.enabled, ...(st.checked !== undefined ? { checked: st.checked } : {}) };
  };
  const click = (fn: (() => void) | undefined) => (fn !== undefined ? { click: fn } : {});
  const onAppearance = handlers?.onAppearance;
  return [
    { type: 'separator' },
    { label: 'Bigger', accelerator: 'Ctrl+=', ...state('view-bigger'), ...click(handlers?.onBigger) },
    { label: 'Smaller', accelerator: 'Ctrl+-', ...state('view-smaller'), ...click(handlers?.onSmaller) },
    { label: 'Fit Window', accelerator: 'Ctrl+0', ...state('view-fit'), ...click(handlers?.onFit) },
    { label: 'Snap Window', ...state('view-snap'), ...click(handlers?.onSnap) },
    { type: 'separator' },
```

Replace with:

```ts
/**
 * The View menu's scale items, Font submenu and Appearance submenu. CTRL ON EVERY PLATFORM, as
 * Ctrl+K and Ctrl+B are: none of `= - 0` is bound in the 3270 keyboard (`canvas/src/keys.ts` CTRL).
 * Bigger is `Ctrl+=`, not `Ctrl+Plus`: on a US layout `+` needs Shift, and `=` is the key marked
 * `+`, which is what browsers bind for zoom in.
 *
 * FONT IS IN THIS GROUP, AFTER SNAP, NOT UNDER OPTIONS WHERE x3270 PUTS IT (`menubar.c:2365-2398`).
 * The B3 ladder makes x3270's font list part of the same size control as Bigger and Smaller
 * (choosing a font is a jump to its Fit, as Fit Window is for the current one), and that control
 * is under View here. Last in the group, so Bigger..Snap keep their places. Labels and order are
 * x3270's (`fb-x3270:151-158`; the item's own label `Font` is `fb-x3270:979`). No accelerators:
 * x3270 has none for fonts.
 */
function viewScaleItems(v: ViewMenu, handlers: MenuHandlers | undefined): MenuItemTemplate[] {
  const states = new Map(viewMenuStates(v).map((st) => [st.id, st]));
  const state = (id: string) => {
    const st = states.get(id)!;
    return { id, enabled: st.enabled, ...(st.checked !== undefined ? { checked: st.checked } : {}) };
  };
  const click = (fn: (() => void) | undefined) => (fn !== undefined ? { click: fn } : {});
  const onFont = handlers?.onFont;
  const onAppearance = handlers?.onAppearance;
  return [
    { type: 'separator' },
    { label: 'Bigger', accelerator: 'Ctrl+=', ...state('view-bigger'), ...click(handlers?.onBigger) },
    { label: 'Smaller', accelerator: 'Ctrl+-', ...state('view-smaller'), ...click(handlers?.onSmaller) },
    { label: 'Fit Window', accelerator: 'Ctrl+0', ...state('view-fit'), ...click(handlers?.onFit) },
    { label: 'Snap Window', ...state('view-snap'), ...click(handlers?.onSnap) },
    {
      label: 'Font',
      submenu: FONT_NAMES.map((f) => ({
        label: FONT_LABELS[f], type: 'radio' as const, ...state(`font:${f}`),
        ...click(onFont !== undefined ? () => { onFont(f); } : undefined),
      })),
    },
    { type: 'separator' },
```

The rest of the function (the Appearance submenu and the closing `];` / `}`) is unchanged.

- [ ] **Step 4: Bridge `main.ts` so the build stays green (Task 9 replaces this)**

`main.ts` reads `ViewMenu`'s old `current`/`max` in two places: `viewMenu()` builds them, and
`rescale`'s `pick` receives them (`onBigger`/`onSmaller` call `stepScale(v.current, ±1, v.max)` and
`onSnap` uses `v.current`, at lines 1976-1980). This bridge keeps today's behaviour exactly. It
moves the two integers into a local `scaleNow()` that `rescale` uses, and `viewMenu()` derives the
new booleans from them by the old rule (`current < max`, `current > 1`), with `font: DEFAULT_FONT`.
The handler lines 1976-1980 do not change: their `v` is now `scaleNow()`'s
`{ current, max }`. `onFont` is NOT wired here. Until Task 9 the Font radios have no click, so
clicking one only moves Electron's own radio check, and the next `refreshViewMenu` (any resize)
puts it back on `3270`. Do not release between Task 8 and Task 9.

First the import. Task 4 changes line 19 to
`import { drawList, blankColumns, extractText, readAtlas, DEFAULT_FONT } from '@tn3270/canvas';`.
Check with:

```bash
cd /home/a/athor/git/tn3270 && rg -n "from '@tn3270/canvas'" packages/gui/src/main.ts
```

If `DEFAULT_FONT` is not in that import, add it to the braces, keeping everything already there.

Then, in `packages/gui/src/main.ts`, find (lines 1751-1770):

```ts
  /**
   * THE VIEW MENU (B2 Part 2b), read off the window: `current` is what the renderer draws at in
   * this content size, so a resize by hand moves it. Before the first frame there is no list, and
   * Bigger and Smaller are both disabled.
   */
  const viewMenu = (): ViewMenu => {
    if (lastList === undefined) return { current: 1, max: 1, appearance };
    const [w, h] = win.getContentSize();
    return {
      current: currentScale(lastList, { width: w!, height: h! }),
      max: maxScale(lastList, screen.getPrimaryDisplay().workAreaSize),
      appearance,
    };
  };
  /** A View scale command: pick the scale from the window as it is now, then resize to it. */
  const rescale = (pick: (v: ViewMenu) => number | undefined): void => {
    if (lastList === undefined || win.isDestroyed()) return;
    chosenScale = pick(viewMenu());
    fit(lastList, true);
  };
```

Replace with:

```ts
  /**
   * THE WINDOW'S SCALE AND BIGGER'S BOUND, read off the window: `current` is what the renderer
   * draws at in this content size, so a resize by hand moves it. Before the first frame there is
   * no list, and both are 1, so Bigger and Smaller are both disabled.
   *
   * A BRIDGE, B3 TASK 8 -> TASK 9. `ViewMenu` now takes the ladder's `canBigger`/`canSmaller`, and
   * this keeps the one-font, whole-scale behaviour until Task 9 replaces it with `fontLadder.ts`.
   */
  const scaleNow = (): { current: number; max: number } => {
    if (lastList === undefined) return { current: 1, max: 1 };
    const [w, h] = win.getContentSize();
    return {
      current: currentScale(lastList, { width: w!, height: h! }),
      max: maxScale(lastList, screen.getPrimaryDisplay().workAreaSize),
    };
  };
  /** THE VIEW MENU (B2 Part 2b): Bigger below `max`, Smaller above 1, and the one font drawn. */
  const viewMenu = (): ViewMenu => {
    const { current, max } = scaleNow();
    return { canBigger: current < max, canSmaller: current > 1, font: DEFAULT_FONT, appearance };
  };
  /** A View scale command: pick the scale from the window as it is now, then resize to it. */
  const rescale = (pick: (v: { current: number; max: number }) => number | undefined): void => {
    if (lastList === undefined || win.isDestroyed()) return;
    chosenScale = pick(scaleNow());
    fit(lastList, true);
  };
```

- [ ] **Step 5: Build, typecheck, and run the tests**

```bash
cd /home/a/athor/git/tn3270 && npm run build && npm run typecheck
```

Expected: both exit 0 with no `error TS` line. `npm run typecheck` includes `typecheck:tests`,
which is what checks `menu.test.ts`'s `view()` helper against `ViewMenu`. vitest does not.

```bash
cd /home/a/athor/git/tn3270 && npm test -- packages/gui/test/menu.test.ts
```

Expected: `Tests  64 passed (64)`.

```bash
cd /home/a/athor/git/tn3270 && npm test
```

Expected: no failures, and `Tests  N+4 passed (N+4)`, where N is the baseline recorded at the
start of Step 1.

```bash
cd /home/a/athor/git/tn3270 && rg -n "current: 1, max: 1, appearance|v\.current < v\.max" packages/gui/src
```

Expected: no output. The old `ViewMenu` shape and rule are gone from source (the bundled
`packages/gui/app/main.js` is a build artifact and is not searched).

- [ ] **Step 6: Commit**

```bash
cd /home/a/athor/git/tn3270 && git add packages/gui/src/menu.ts packages/gui/test/menu.test.ts packages/gui/src/main.ts && git commit -F - <<'EOF'
gui: View -> Font submenu; Bigger/Smaller take the ladder's answers

ViewMenu takes canBigger/canSmaller (the font ladder's stepFrom, computed
by main) and the current font, replacing the current/max scale integers.
View -> Font is a radio group of x3270's seven fonts, in its order and
with its labels (fb-x3270:151-158), ids font:<name>, after Snap Window:
the ladder makes the font list part of the size control, which lives
under View here (x3270 has it under Options). MenuHandlers gains onFont.

main.ts keeps today's one-font behaviour through a scaleNow() bridge
(Bigger below max, Smaller above 1, font 3270); the ladder and onFont
are wired in the next task.

Generated with AI

Co-Authored-By: SLAC AI
EOF
```

Expected: one commit with three files changed. `git status --short` then shows no changes under
`packages/gui/src` or `packages/gui/test`.

- [ ] **Step 7: Control: swapped Bigger/Smaller wiring must fail the enabled table**

Commit first (Step 6). The control is restored from git.

In `packages/gui/src/menu.ts` `viewMenuStates`, change
`{ id: 'view-bigger', enabled: v.canBigger },` to `{ id: 'view-bigger', enabled: v.canSmaller },`
and `{ id: 'view-smaller', enabled: v.canSmaller },` to `{ id: 'view-smaller', enabled: v.canBigger },`.

```bash
cd /home/a/athor/git/tn3270 && npm test -- packages/gui/test/menu.test.ts
```

Expected: `Tests  1 failed | 63 passed (64)`. The failure is
`Bigger and Smaller follow canBigger and canSmaller; …`, where `en(true, false)` has
`'view-bigger': false`.

Restore with `git checkout -- packages/gui/src/menu.ts`, then `git diff --stat` shows nothing.

- [ ] **Step 8: Control: a font state written both ways must fail the radio-quirk test**

This is the defect `applyChoiceStates`' docstring was written for, applied to the new group. In
`viewMenuStates`, change
`...FONT_NAMES.map((f) => ({ id: \`font:${f}\`, checked: f === v.font, enabled: true })),` to
`...FONT_NAMES.map((f) => ({ id: \`font:${f}\`, checked: f === v.font, enabled: true, checkbox: true as const })),`.

```bash
cd /home/a/athor/git/tn3270 && npm test -- packages/gui/test/menu.test.ts
```

Expected: `Tests  1 failed | 63 passed (64)`. The failure is
`applyChoiceStates > leaves exactly the current font and Appearance checked, …`, received
`['font:3270gt32', 'appearance-light']`. Each of the six `false` writes selects its radio in the
fake, and `font:3270gt32` is written last. `checks exactly the current font, …` still passes,
because it reads the states, not the built menu. That is why the fake-backed test exists.

Restore with `git checkout -- packages/gui/src/menu.ts`.

- [ ] **Step 9: Control: a Font click that ignores its item must fail the wiring test, and an unconditional click must fail the omit test**

(a) In `viewScaleItems`, change `...click(onFont !== undefined ? () => { onFont(f); } : undefined),`
to `...click(onFont !== undefined ? () => { onFont(v.font); } : undefined),`.

```bash
cd /home/a/athor/git/tn3270 && npm test -- packages/gui/test/menu.test.ts
```

Expected: `Tests  1 failed | 63 passed (64)`. The failure is `wires each item to its handler`:
the received list has `'font:3270'` seven times between `'snap'` and `'appearance:system'`.

Restore with `git checkout -- packages/gui/src/menu.ts`.

(b) Change the same line to `click: () => { onFont?.(f); },`.

```bash
cd /home/a/athor/git/tn3270 && npm test -- packages/gui/test/menu.test.ts
```

Expected: `Tests  1 failed | 63 passed (64)`. The failure is
`omits the Font items' click with no onFont, …`, on `font:3270`.

Restore with `git checkout -- packages/gui/src/menu.ts`, then run
`npm test -- packages/gui/test/menu.test.ts` again. Expected: `Tests  64 passed (64)`.

**Report for this task:** the source lines that differed from those quoted here, whether
`FontName` had to be added to canvas's barrel (prerequisite check), and the before/after suite
totals from Step 5. Docs (README's View-menu paragraph, around lines 296-307) are Task 14's.

---

### Task 9: main.ts wiring

**Depends on:** Task 1 (`FONT_NAMES`, `FONT_LABELS`, `DEFAULT_FONT`, `FontName` from
`@tn3270/canvas`), Task 4 (`readAtlas(name, dir)` and the seven baked atlases), Task 5 (the renderer
drops its tints when a new atlas arrives), Task 6 (`fontLadder.ts`), Task 7 (`GuiArgs.efont`,
`RuntimeOptions.efont`), Task 8 (`ViewMenu { canBigger, canSmaller, font, appearance }`,
`MenuHandlers.onFont`, radio ids `font:<name>`, and Task 8's `scaleNow()` bridge in `main.ts`, which
this task replaces). All must be committed and built before you start. In Task 5's final
`onAtlas` (its Step 8d) the handler sets `atlas` and `blank`, calls `tints.reset()`, and then, if
a frame exists, clears `errored` and `noticeOnly` and runs `paint(last)`. This task relies on
exactly that.

Task 10b comes AFTER this task and needs nothing from it. It does not change `drawList`'s
signature or any argument `main.ts` passes. The snapshot carries the new `ge` mark on its own, and
`glyphFor` looks a GE cell's page-1 code up in `geometry.index`. That index is the geometry
`send()` passes, which this task makes the current font's (7e, 7h). Copy text keeps
going through `extractText(resolve(...))`, whose call does not change either.

**Files:**
- Modify: `packages/gui/src/fontLadder.ts` (Task 6's file): add `atlasCells` and `viewStep` (pure, at the end).
- Modify: `packages/gui/src/about.ts`: add `aboutFont` (pure), imports at line 1.
- Modify: `packages/gui/src/main.ts`, twelve edits, each found by an anchor quoted below. Today's
  numbering at `37b3d22` (Tasks 4 and 8 shift these by about +1 and +10):
  - imports, lines 19, 33 and 37
  - `startSession`'s signature, line 930
  - `startSession`'s View state, lines 940-944
  - the `let atlas` above `measure`, line 956
  - the atlas docblock and the read, lines 1012-1038
  - About's Font line, line 1164
  - `fit()`, lines 1591-1602
  - after `send()`, line 1614
  - Task 8's `scaleNow`/`viewMenu`/`rescale` bridge, about lines 1751-1780 after Task 8
  - the View handlers, lines 1976-1980
  - Save Changed Options, line 2004
- Test (modify): `packages/gui/test/fontLadder.test.ts`: the import line, plus two describes
  appended (8 tests). It has 11 tests and will have 19.
- Test (modify): `packages/gui/test/about.test.ts`: the import line (line 3), plus one describe
  appended (1 test). It has 6 tests and will have 7.

**Why the logic lives in pure helpers.** vitest cannot load `main.ts` because it imports `electron`
(`viewScale.ts:5-6` says the same). So the decision "which step do Bigger and Smaller go to from
what this window draws" is `viewStep` in `fontLadder.ts`, and About's wording is `aboutFont` in
`about.ts`. Both have unit tests. `main.ts` keeps only wiring. Unit tests cannot witness that
wiring, so Step 9 runs a smoke under Xvfb with stated output and controls. The committed harness
is Task 13's `font-ladder.mjs`.

**Existing tests that change, on purpose:** only the two import lines above. No existing test,
harness or script matches the seam line this task changes. Checked on 2026-12-01 with
`rg -n "view: scale" -g '!node_modules' -g '!dist' -g '!app' .`, which finds only `main.ts:1599`,
`docs/live-testing.md:1013` and two plan documents.
`docs/live-testing.md:1013` is the dated record of the 2026-11-27 run and quotes what that build
printed, so it is NOT edited (rewriting it would misstate that evidence). Task 13's live-testing
entry records the new line. `viewScale.test.ts` is unchanged. `maxScale` and `stepScale` stay
exported and tested, but after this task `main.ts` no longer calls them. Say so in the task report
and do not delete them here.

**Facts this task relies on (re-read them before editing; the source beats this text):**
- `send()` (`main.ts:1604-1614`) passes the CONST `geometry` from `main.ts:1036` to `drawList`. A
  switch must replace it, or every frame keeps the old cell size.
- `measure` (`main.ts:957-967`) reads `atlas` when called, and the session calls it only at a
  connect (`buildSession`, `args.ts`). After a reassignment of `atlas`, `-oversize auto` therefore
  measures the new font's cell from the NEXT connect on. A switch mid-session does not re-measure
  the live screen. That is deliberate: the spec says a switch never touches the session.
- `fit()` (`main.ts:1591-1602`) caches by the scale-1 list size (`sized`). No two fonts share a
  scale-1 cell size, so a frame in a new font always re-fits. The seam line is written only when
  `force` is set, that is, once per View command.
- The keys seam's `menu:ID` step slices after the first `menu:` (`main.ts:2667-2668`), so
  `menu:font:3270gt16` reaches the id `font:3270gt16`. It runs a DISABLED item's handler too, and
  logs `(DISABLED)` (`main.ts:2736-2739`).
- `lastList` and the window's content size give the scale being drawn
  (`currentScale(lastList, content)`, as today's `viewMenu`). `drawList`'s height counts the OIA
  row (`drawlist.ts:160, 183`), so `lastList.height / cellHeight` is the row count the ladder wants.
- **A MESSAGE ON SCREEN STAYS UP; a View command waits until it is gone.** This is the
  user's rule (spec Amendment item 10). The renderer paints a message (`paintMessage`, `renderer.ts:370-384`) over
  the canvas without touching `last`, and sets `errored`. Three paths paint `last` back over it.
  `onFrame` (`:357`) and Task 5's `onAtlas` clear `errored` and repaint. The `resize` listener
  (`:800`) repaints WITHOUT clearing `errored`, which leaves the screen showing while clicks are
  still refused. A font switch takes the first two, and every View command that resizes the
  window takes the third: Bigger, Smaller, Fit, Snap and Font all end in `fit(list, true)` and
  `setContentSize`. So the guard goes in ONE place, `applyView`, which all five go through, and
  it refuses the command while a message is up. Refusing is the smallest correct design. Keeping
  the switch and the message both would need renderer changes, to a final Task 5 and to the
  pre-existing `resize` listener. Deferring the switch to the next frame would need a queue.
- **How main knows a message is up.** Today it does not. In the GUI a message reaches the
  renderer only on `error-message`: `preload.cts` exposes `onError` and NO `onCopyFailed`, so
  `noticeOnly` is never set in the GUI. `error-message` is sent in two places. One is the `fail`
  that `startSession` receives as a parameter (defined at `main.ts:553-558`, passed in at :582
  and :675). The other is the paste warning (`:2071`). `frame` has one sender, `send()`
  (`:1613`). So a flag, `messageUp`, is set by a wrapper that shadows `startSession`'s `fail`
  (edits 7a' and 7b), and is cleared in `send()` right after the `frame` it sends (7h), which is
  the same moment the renderer's `onFrame` clears `errored`. The paste warning is NOT routed through the
  flag. `send()` follows it on the next line (`:2075`) and paints over it in the renderer too
  (a pre-existing fault; see the report), so the flag would be cleared at once anyway. One `fail`
  call reaches the window from outside `startSession`: `afterConnect().catch` in the Connect
  dialog (`:710`), which reports a seam's own failure. It does not set the flag. Say so in the
  report.
- The startup order stays the same. The atlases are read after `buildSession` and
  `printGeometryNotices`, inside the same guarded `try`, and before the keypad/About setup. The
  first `send()` happens later still.

**Read cost of all seven atlases at startup, measured.** On 2026-12-01 a throwaway script in
`/tmp` (not in the repo) wrote seven files of the baked sizes and timed `JSON.parse(readFileSync)`
plus `new Uint8Array(readFileSync)` for all seven. The coverage files hold 431 glyphs times the
seven cells' 9·14 + 5·8 + 7·12 + 9·16 + 10·20 + 14·24 + 18·32 = 1,506 pixels, which is 649,086
bytes, plus seven JSON files of about 4 KB each. Reading them all took 1.2-1.3 ms warm.
Today's 3270 coverage is 54,306 bytes (= 126 × 431), which checks the formula. So this task
reads every atlas, coverage included, at startup instead of lazily. The ladder needs all seven
cells before the first Bigger anyway. Reading eagerly also keeps a broken install's failure in
today's guarded startup path, with today's message. A lazy read could fail inside a View -> Font
click mid-session instead. The extra memory in main is 0.6 MB.

---

- [ ] **Step 1: Write the failing tests for the pure helpers**

In `packages/gui/test/fontLadder.test.ts`, find (Task 6's import):

```ts
import { fontLadder, stepFrom, type Cell, type Step } from '../src/fontLadder.js';
```

Replace with:

```ts
import { atlasCells, fontLadder, stepFrom, viewStep, type Cell, type Drawn, type Step } from '../src/fontLadder.js';
```

Append at the end of the file (after the `describe('stepFrom', ...)` block). It uses the file's
existing top-level `CELLS` constant:

```ts
describe('atlasCells', () => {
  it("reads each font's cell from its own atlas geometry: width from cellWidth, height from cellHeight", () => {
    // What the bake writes into each atlas-<name>.json: cellWidth/cellHeight are the BDF's
    // FONTBOUNDINGBOX. Keyed by font, so asking for the wrong font gives the wrong cell.
    const geometry: Readonly<Record<FontName, { cellWidth: number; cellHeight: number }>> = {
      '3270': { cellWidth: 9, cellHeight: 14 },
      '3270gt8': { cellWidth: 5, cellHeight: 8 },
      '3270-12': { cellWidth: 7, cellHeight: 12 },
      '3270gt16': { cellWidth: 9, cellHeight: 16 },
      '3270-20': { cellWidth: 10, cellHeight: 20 },
      '3270gt24': { cellWidth: 14, cellHeight: 24 },
      '3270gt32': { cellWidth: 18, cellHeight: 32 },
    };
    expect(atlasCells((font) => geometry[font])).toEqual(CELLS);
  });
});

describe('viewStep: Bigger and Smaller from what the window draws', () => {
  // The harness screen, and Bigger's bound is the WHOLE work area (viewScale.ts's maxScale rule).
  // For an 80x25 list its ladder is the one worked by hand in "lists the 1280x1024 Xvfb screen":
  //   3270gt8@1 5x8, 3270-12@1 7x12, 3270@1 9x14, 3270gt16@1 9x16, 3270gt8@2 10x16,
  //   3270-20@1 10x20, 3270gt24@1 14x24, 3270gt8@3 15x24
  const AREA = { width: 1280, height: 1024 };
  const drawn = (font: FontName, list: { width: number; height: number },
    content: { width: number; height: number } = list): Drawn => ({ font, list, content });
  const step = (font: FontName, scale: number): Step => ({ font, scale });

  it('is undefined before the first frame, both ways', () => {
    expect(viewStep(CELLS, undefined, AREA, 1)).toBeUndefined();
    expect(viewStep(CELLS, undefined, AREA, -1)).toBeUndefined();
  });

  it('from the default 3270@1 Model 2 window: Bigger is 3270gt16@1, Smaller is 3270-12@1', () => {
    // 3270's 80x25 list is 80*9 x 25*14 = 720x350, and Fit drew it at 1 (content 720x350).
    expect(viewStep(CELLS, drawn('3270', { width: 720, height: 350 }), AREA, 1)).toEqual(step('3270gt16', 1));
    expect(viewStep(CELLS, drawn('3270', { width: 720, height: 350 }), AREA, -1)).toEqual(step('3270-12', 1));
  });

  it('reads the scale off the window, floored as the renderer draws it', () => {
    // 3270gt8's list is 80*5 x 25*8 = 400x200. A window resized by hand to 1100x500 draws it at
    // min(floor(1100/400), floor(500/200)) = min(2, 2) = 2, so the cell drawn is 10x16 (3270gt8@2):
    // Bigger 10x20 (3270-20@1), Smaller 9x16 (3270gt16@1). Read as scale 1 (5x8) it would be
    // Bigger 3270-12@1 and Smaller nothing.
    const d = drawn('3270gt8', { width: 400, height: 200 }, { width: 1100, height: 500 });
    expect(viewStep(CELLS, d, AREA, 1)).toEqual(step('3270-20', 1));
    expect(viewStep(CELLS, d, AREA, -1)).toEqual(step('3270gt16', 1));
  });

  it("takes the rows from the draw list: a Model 4's 3270-20@1 is the top of its ladder", () => {
    // Model 4: 43 rows + the OIA = 44. 3270-20's list is 80*10 x 44*20 = 800x880.
    // Bound: w*s <= 1280/80 = 16, h*s <= 1024/44 = 23.27.
    //   3270gt8 s<=2 (15x24: 24 > 23.27), 3270-12 s=1 (14x24 no), 3270 1, 3270gt16 1,
    //   3270-20 1 (800x880 fits), 3270gt24 none (44*24 = 1056 > 1024), 3270gt32 none.
    //   Ladder: 5x8, 7x12, 9x14, 9x16, 10x16, 10x20. From 10x20: Bigger none, Smaller 3270gt8@2.
    const model4 = drawn('3270-20', { width: 800, height: 880 });
    expect(viewStep(CELLS, model4, AREA, 1)).toBeUndefined();
    expect(viewStep(CELLS, model4, AREA, -1)).toEqual(step('3270gt8', 2));
    // The same font at Model 2 (80*10 x 25*20 = 800x500) has 14x24 above it.
    const model2 = drawn('3270-20', { width: 800, height: 500 });
    expect(viewStep(CELLS, model2, AREA, 1)).toEqual(step('3270gt24', 1));
    expect(viewStep(CELLS, model2, AREA, -1)).toEqual(step('3270gt8', 2));
  });

  it("takes the columns from the draw list: a Model 5's 3270gt16@1 is the top of its ladder", () => {
    // Model 5: 132 columns, 27 rows + the OIA = 28. 3270gt16's list is 132*9 x 28*16 = 1188x448.
    // Bound: w*s <= 1280/132 = 9.69, h*s <= 1024/28 = 36.57.
    //   3270gt8 s=1 (s=2: 10 > 9.69), 3270-12 s=1, 3270 s=1, 3270gt16 s=1, 3270-20 none
    //   (10 > 9.69), 3270gt24 none, 3270gt32 none. Ladder: 5x8, 7x12, 9x14, 9x16.
    const model5 = drawn('3270gt16', { width: 1188, height: 448 });
    expect(viewStep(CELLS, model5, AREA, 1)).toBeUndefined();
    expect(viewStep(CELLS, model5, AREA, -1)).toEqual(step('3270', 1));
    // At 80 columns (80*9 x 25*16 = 720x400) 10x16 is above it.
    expect(viewStep(CELLS, drawn('3270gt16', { width: 720, height: 400 }), AREA, 1)).toEqual(step('3270gt8', 2));
  });

  it("bounds Bigger by the WHOLE work area, not Fit's 80%", () => {
    // 3270gt24@1 is 80*14 x 25*24 = 1120x600. Bigger is 15x24 (3270gt8@3: 1200x600, inside
    // 1280x1024). Fit's 80% (1024x819) would hold neither 1120 nor 1200, so Bigger would be none.
    const d = drawn('3270gt24', { width: 1120, height: 600 });
    expect(viewStep(CELLS, d, AREA, 1)).toEqual(step('3270gt8', 3));
    expect(viewStep(CELLS, d, AREA, -1)).toEqual(step('3270-20', 1));
  });

  it('from a font too wide for the screen at 1x: Bigger is none, Smaller lands on the ladder', () => {
    // -efont 3270gt32 on 1280x1024: 80*18 = 1440 > 1280, so it is not on the ladder, and Fit
    // still draws it at 1 (bestScale's floor), a 1440x800 window. Smaller is the largest step
    // below 18x32: 15x24 (3270gt8@3). Against 80% (1024x819) it would be 10x20 (3270-20@1).
    const d = drawn('3270gt32', { width: 1440, height: 800 });
    expect(viewStep(CELLS, d, AREA, 1)).toBeUndefined();
    expect(viewStep(CELLS, d, AREA, -1)).toEqual(step('3270gt8', 3));
  });
});
```

`FontName` is already imported at the top of this file by Task 6
(`import type { FontName } from '@tn3270/canvas';`). If it is not, add that line.

In `packages/gui/test/about.test.ts`, find:

```ts
import { aboutModel, aboutText, type AboutConfig } from '../src/about.js';
```

Replace with:

```ts
import { aboutFont, aboutModel, aboutText, type AboutConfig } from '../src/about.js';
```

Append at the end of the file:

```ts
/**
 * THE FONT LINE NAMES THE FONT IN USE (spec Amendment 8). It was the constant
 * '3270 font atlas (built in)', wrong after -efont or a View -> Font choice.
 */
describe('aboutFont', () => {
  it("names the font by x3270's menu label and by its -efont name", () => {
    expect(aboutFont('3270')).toBe('3270 Font (14 point), 3270 (built in)');
    expect(aboutFont('3270gt16')).toBe('16-point Font, 3270gt16 (built in)');
    expect(aboutFont('3270-20')).toBe('20-point Font, 3270-20 (built in)');
  });
});
```

- [ ] **Step 2: Run them and watch them fail**

```bash
cd /home/a/athor/git/tn3270 && npm test -- packages/gui/test/fontLadder.test.ts packages/gui/test/about.test.ts
```

Expected: the files load, because vitest resolves a missing named export to `undefined` rather
than refusing the import. The old tests pass and every new one fails with a `TypeError ... is not
a function` naming `atlasCells`, `viewStep` or `aboutFont`:

```
 ❯ packages/gui/test/fontLadder.test.ts (19 tests | 8 failed)
 ❯ packages/gui/test/about.test.ts (7 tests | 1 failed)
      Tests  9 failed | 17 passed (26)
```

(vitest 3 format; it appends a timing to each file line. Check the counts, not the timings.)

If instead a file fails to load with no tests run, that is also a failure for the right reason
(the exports do not exist). Go on.

- [ ] **Step 3: Implement the two helpers**

Append to `packages/gui/src/fontLadder.ts`, after `stepFrom`:

```ts
/** A font's atlas geometry, as far as the ladder needs it: the cell at scale 1. */
type CellGeometry = { readonly cellWidth: number; readonly cellHeight: number };

/**
 * Every font's cell, from its own atlas geometry (`readAtlas(name).geometry`), so the ladder steps
 * through the cells the renderer will really draw. The bake writes each atlas's cellWidth and
 * cellHeight from its BDF's FONTBOUNDINGBOX (canvas `scripts/build-atlas.mjs`).
 */
export function atlasCells(geometryOf: (font: FontName) => CellGeometry): Record<FontName, Cell> {
  const cells = {} as Record<FontName, Cell>;
  for (const font of FONT_NAMES) {
    const g = geometryOf(font);
    cells[font] = { width: g.cellWidth, height: g.cellHeight };
  }
  return cells;
}

/**
 * What the window draws now: the font, the size of its draw list at scale 1 (`lastList` in
 * main.ts, laid out in that font), and the window's content size.
 */
export interface Drawn {
  readonly font: FontName;
  readonly list: Area;
  readonly content: Area;
}

/**
 * WHERE BIGGER (1) OR SMALLER (-1) GOES from what the window draws, against the WHOLE work area
 * (Bigger's bound since B2 Part 2b; Fit's 80% is `windowArea`). Undefined before the first frame
 * (`drawn` undefined) and at either end of the ladder, which is also the menu items' enabled
 * state (Task 8's `canBigger`/`canSmaller`).
 *
 * The grid is read off the list: `drawList`'s width is cols x cellWidth and its height counts
 * the OIA row, which is the row count `fontLadder` takes. The scale is read off the window, as
 * the renderer draws it (`currentScale`, bestScale's floor), so after a resize by hand the step
 * is from the size the user sees, not from the last scale chosen.
 */
export function viewStep(cells: Readonly<Record<FontName, Cell>>, drawn: Drawn | undefined, workArea: Area,
  dir: 1 | -1): Step | undefined {
  if (drawn === undefined) return undefined;
  const cell = cells[drawn.font];
  const grid = { cols: drawn.list.width / cell.width, rows: drawn.list.height / cell.height };
  const at: Step = { font: drawn.font, scale: currentScale(drawn.list, drawn.content) };
  return stepFrom(fontLadder(cells, grid, workArea), cells, at, dir);
}
```

At the top of `packages/gui/src/fontLadder.ts`, find (Task 6's import):

```ts
import { FONT_NAMES, type FontName } from '@tn3270/canvas';
```

Replace with:

```ts
import { FONT_NAMES, type FontName } from '@tn3270/canvas';
import { currentScale } from './viewScale.js';
```

(`viewScale.ts` imports only `@tn3270/canvas` and `./measure.js`, and `measure.ts` only
`@tn3270/canvas` and `@tn3270/core`, so this adds no import cycle. No test checks cycles; this was
read by hand.)

In `packages/gui/src/about.ts`, find:

```ts
import type { ConnectionInfo } from '@tn3270/core';
```

Replace with:

```ts
import type { ConnectionInfo } from '@tn3270/core';
import { FONT_LABELS, type FontName } from '@tn3270/canvas';
```

and append to `packages/gui/src/about.ts`:

```ts
/**
 * About's Font line (B3): the font being drawn, by x3270's own menu label and by the name `-efont`
 * and the preferences file take, so a pasted report says both. Every font is baked into the
 * package, hence "built in". Main passes the CURRENT font, so the line follows View -> Font.
 */
export function aboutFont(font: FontName): string {
  return `${FONT_LABELS[font]}, ${font} (built in)`;
}
```

- [ ] **Step 4: Run them and see them pass**

```bash
cd /home/a/athor/git/tn3270 && npm run build && npm test -- packages/gui/test/fontLadder.test.ts packages/gui/test/about.test.ts
```

Expected: the build exits 0 with no `error TS` lines, and:

```
 ✓ packages/gui/test/fontLadder.test.ts (19 tests)
 ✓ packages/gui/test/about.test.ts (7 tests)
      Tests  26 passed (26)
```

Then `npm run typecheck`. Expected: exit 0. It is the only check that the tests' `Drawn` and
`Record<FontName, ...>` literals type-check, because vitest does not typecheck.

- [ ] **Step 5: Commit the helpers**

```bash
cd /home/a/athor/git/tn3270 && git add packages/gui/src/fontLadder.ts packages/gui/src/about.ts packages/gui/test/fontLadder.test.ts packages/gui/test/about.test.ts && git commit -F - <<'EOF'
gui: viewStep, atlasCells and aboutFont -- the pure half of the B3 wiring

viewStep is where Bigger and Smaller go from what the window draws: the
grid read off the scale-1 draw list (OIA row included), the scale read
off the window as the renderer floors it, and the ladder bounded by the
whole work area. atlasCells takes each font's cell from its own atlas.
aboutFont is About's Font line: x3270's label and the -efont name.
main.ts wires them in the next commit.

Generated with AI

Co-Authored-By: SLAC AI
EOF
```

- [ ] **Step 6: Control -- each new test fails on the defect it is for**

The helpers are committed, so `git checkout --` restores them safely. For each mutation below:
apply it, run `npm test -- packages/gui/test/fontLadder.test.ts packages/gui/test/about.test.ts`,
check that EXACTLY the named tests fail, then restore with
`git checkout -- packages/gui/src/fontLadder.ts packages/gui/src/about.ts`. The failing lists
were worked by hand and cross-checked by an independent brute-force script outside the repo on
2026-12-01.

1. Scale taken as 1, not read off the window:
   `sed -i 's/scale: currentScale(drawn.list, drawn.content)/scale: 1/' packages/gui/src/fontLadder.ts`
   -> fails only "reads the scale off the window, floored as the renderer draws it".
2. Rows fixed at a Model 2's 25:
   `sed -i 's|rows: drawn.list.height / cell.height|rows: 25|' packages/gui/src/fontLadder.ts`
   -> fails only "takes the rows from the draw list: a Model 4's 3270-20@1 is the top of its ladder".
3. Columns fixed at 80:
   `sed -i 's|cols: drawn.list.width / cell.width|cols: 80|' packages/gui/src/fontLadder.ts`
   -> fails only "takes the columns from the draw list: a Model 5's 3270gt16@1 is the top of its ladder".
4. Bound by Fit's 80% instead of the whole work area:
   `sed -i 's/fontLadder(cells, grid, workArea)/fontLadder(cells, grid, { width: Math.floor(workArea.width * 0.8), height: Math.floor(workArea.height * 0.8) })/' packages/gui/src/fontLadder.ts`
   -> fails "takes the rows ...", "takes the columns ...", "bounds Bigger by the WHOLE work area,
   not Fit's 80%" and "from a font too wide for the screen at 1x ..." (4 failed).
5. The before-the-first-frame guard removed:
   `sed -i '/if (drawn === undefined) return undefined;/d' packages/gui/src/fontLadder.ts`
   -> fails only "is undefined before the first frame, both ways" (a `TypeError` reading `font`).
6. Width and height swapped in `atlasCells`:
   `sed -i 's/cells\[font\] = { width: g.cellWidth, height: g.cellHeight };/cells[font] = { width: g.cellHeight, height: g.cellWidth };/' packages/gui/src/fontLadder.ts`
   -> fails only "reads each font's cell from its own atlas geometry ...".
7. About ignores the font's label:
   `sed -i "s/FONT_LABELS\[font\]/FONT_LABELS['3270']/" packages/gui/src/about.ts`
   -> fails only "names the font by x3270's menu label and by its -efont name".

After the last restore, `git status --short` prints nothing, and the run passes 26 again.

- [ ] **Step 7: Wire main.ts**

Make the twelve edits below in `packages/gui/src/main.ts`, in order. Each anchor is unique in the
file (`rg -n -F '<first line>' packages/gui/src/main.ts` finds one line). If an anchor is not found
because an earlier task worded it differently, edit what the repo has in the same place, keep the
replacement's behaviour, and report the difference.

**7a. Imports.** Find (Task 4's line 19; Task 8 confirmed `DEFAULT_FONT` is in it):

```ts
import { drawList, blankColumns, extractText, readAtlas, DEFAULT_FONT } from '@tn3270/canvas';
```

Replace with:

```ts
import {
  drawList, blankColumns, extractText, readAtlas, DEFAULT_FONT, FONT_NAMES, type FontName,
} from '@tn3270/canvas';
```

Find (line 33):

```ts
import { currentScale, maxScale, stepScale, targetScale, type Appearance } from './viewScale.js';
```

Replace with:

```ts
import { currentScale, targetScale, type Appearance } from './viewScale.js';
import { atlasCells, viewStep, type Drawn } from './fontLadder.js';
```

(Do not import `Step` from `fontLadder.js`: `maybeSendKeys` declares its own local `type Step`
at line 2654, and the name would be confusing even though the local one shadows it.)

Find (line 37):

```ts
import { aboutModel, aboutText } from './about.js';
```

Replace with:

```ts
import { aboutFont, aboutModel, aboutText } from './about.js';
```

**7a'. `startSession`'s `fail` is renamed, so the body can shadow it.** Find (line 930):

```ts
  win: BrowserWindow, fail: (message: string) => void, args: GuiArgs, remedy: TlsRemedy,
```

Replace with:

```ts
  win: BrowserWindow, failInWindow: (message: string) => void, args: GuiArgs, remedy: TlsRemedy,
```

Inside `startSession`, `fail` is only ever called, never passed on. Checked at `37b3d22` with
`awk 'NR>=929 && NR<=2537' packages/gui/src/main.ts | rg -n -w fail | rg -v -F 'fail('`. That
prints the signature line, one comment ("would fail the connect") and six `did-fail-load` event
names, and no other use. Its 14 calls (lines 989, 1007, 1032, 1834, 1838, 1913, 1936, 1938, 1940,
1966, 1968, 2008, 2011 and 2530) all resolve to 7b's `const fail`, so no call site changes. The callers (`:582`, `:675`) pass by position and do not change.

**7b. The current font, and whether a message is up.** Find (lines 940-944):

```ts
  // THE VIEW MENU'S STATE (B2 Part 2b). `chosenScale` undefined is Fit. `appearance` is read back
  // from `nativeTheme`, which the startup argv set before this session existed.
  let chosenScale = args.scale;
  let appearance: Appearance = nativeTheme.themeSource;
  let lastList: { width: number; height: number } | undefined;
```

Replace with:

```ts
  // THE VIEW MENU'S STATE (B2 Part 2b). `chosenScale` undefined is Fit. `appearance` is read back
  // from `nativeTheme`, which the startup argv set before this session existed.
  let chosenScale = args.scale;
  let appearance: Appearance = nativeTheme.themeSource;
  let lastList: { width: number; height: number } | undefined;
  // THE FONT BEING DRAWN (B3): `-efont` (or the saved `efont`, which arrives as argv), else
  // `3270`. Changed only by `switchFont` below, which replaces `atlas` and `geometry` and draws a
  // fresh frame in the same step, so it is always the font of `atlas` and of `lastList`.
  let chosenFont: FontName = args.efont ?? DEFAULT_FONT;
  /**
   * TRUE WHILE THE WINDOW SHOWS A MESSAGE INSTEAD OF THE SCREEN (B3): set by `fail` just below,
   * cleared by `send()` with the frame that paints over it, at the moment the renderer's
   * `onFrame` clears its own `errored`. `applyView` refuses every View command while it is set.
   * A font switch would erase the message twice (the renderer's `onAtlas` and the fresh frame
   * both repaint `last`), and any resize erases it once (the renderer's `resize` listener). Someone
   * who double-clicked a `.app` has no console, so that message is the only explanation they get.
   */
  let messageUp = false;
  /** `startSession`'s every failure and notice: shown in the window, and remembered as up. */
  const fail = (message: string): void => {
    messageUp = true;
    failInWindow(message);
  };
```

**7c. `atlas` is the current font's.** Find (line 956):

```ts
  let atlas: ReturnType<typeof readAtlas> | undefined;
```

Replace with:

```ts
  // THE CURRENT FONT'S ATLAS, replaced by `switchFont`. This measure reads it at each CONNECT, so a
  // font switched mid-session sizes `-oversize auto` from the next connect on. The live screen is
  // never re-measured: a switch does not touch the session (spec §2, "Switching").
  let atlas: ReturnType<typeof readAtlas> | undefined;
```

**7d. The atlas docblock's "once".** Find (lines 1014-1015):

```ts
   * process can read. Sending it once at startup avoids both and keeps the renderer with no
   * filesystem access at all.
```

Replace with:

```ts
   * process can read. Sending it from here (at startup, and again at each font switch) avoids
   * both and keeps the renderer with no filesystem access at all.
```

**7e. Read all seven; ship the chosen one.** Find (Task 4's version of lines 1017-1038: the
GUARDED docblock, then the `try` it describes):

```ts
  /**
   * GUARDED like the two startup failures above, because a missing atlas is a REAL user's
   * broken install and not only a developer's half-built tree.
   *
   * `readAtlas` throws synchronously, and this runs inside `app.whenReady().then(async ...)`
   * where an uncaught throw is an unhandled rejection: MEASURED, that produced a warning on
   * stderr and then a BLANK WINDOW that sat until the harness timeout -- console-only
   * diagnosis, which is exactly what the rule at the top of this file forbids. A scoped
   * `npm run build -w @tn3270/gui` is enough to reach it; `assets.ts` records why.
   */
  try {
    // `layout.atlasDir` is undefined unbundled (canvas's own `assetDir()`), and `app/` in the bundle
    // -- stated, not left to `assetDir()` landing there by coincidence. See `appRoot.ts`.
    // The default font until Task 9 makes the font a choice. Name first, directory second.
    atlas = readAtlas(DEFAULT_FONT, layout.atlasDir);
  } catch (err) {
    fail(explain(err));
    await maybeCapture(win, 1);
    return;
  }
  const { geometry, coverage } = atlas;
  const blank = [...blankColumns(coverage, geometry)];
  win.webContents.send('atlas', { geometry, coverage, blank });
```

Replace with:

```ts
  /**
   * ALL SEVEN ATLASES, READ HERE AND ONCE (B3). The font ladder needs every font's cell before the
   * first Bigger. Reading the coverage with it is not worth deferring: 649,086 bytes for the
   * seven (431 glyphs x 1,506 pixels of cells) plus seven 4 KB JSON files, measured at about
   * 1.3 ms warm on 2026-12-01. Reading them here also keeps a broken install's failure where it
   * has always been: this guarded startup read, with its message. A lazy read could throw
   * inside a View -> Font click instead. The bundle copies and verifies all seven (Task 4).
   */
  const atlases = new Map<FontName, ReturnType<typeof readAtlas>>();
  /**
   * GUARDED like the two startup failures above, because a missing atlas is a REAL user's
   * broken install and not only a developer's half-built tree.
   *
   * `readAtlas` throws synchronously, and this runs inside `app.whenReady().then(async ...)`
   * where an uncaught throw is an unhandled rejection: MEASURED, that produced a warning on
   * stderr and then a BLANK WINDOW that sat until the harness timeout -- console-only
   * diagnosis, which is exactly what the rule at the top of this file forbids. A scoped
   * `npm run build -w @tn3270/gui` is enough to reach it; `assets.ts` records why.
   */
  try {
    // `layout.atlasDir` is undefined unbundled (canvas's own `assetDir()`), and `app/` in the bundle
    // -- stated, not left to `assetDir()` landing there by coincidence. See `appRoot.ts`.
    for (const name of FONT_NAMES) atlases.set(name, readAtlas(name, layout.atlasDir));
  } catch (err) {
    fail(explain(err));
    await maybeCapture(win, 1);
    return;
  }
  const atlasOf = (name: FontName): ReturnType<typeof readAtlas> => atlases.get(name)!;
  /** Every font's cell at scale 1, for the ladder. Fixed: the atlases are. */
  const fontCells = atlasCells((name) => atlasOf(name).geometry);
  atlas = atlasOf(chosenFont);
  // MUTABLE since B3: `send()` lays every frame out in this, and `switchFont` replaces it.
  let geometry = atlas.geometry;
  /** Ship one atlas to the renderer, with the blank columns of ITS OWN coverage. */
  const shipAtlas = (a: ReturnType<typeof readAtlas>): void => {
    win.webContents.send('atlas', {
      geometry: a.geometry, coverage: a.coverage, blank: [...blankColumns(a.coverage, a.geometry)],
    });
  };
  shipAtlas(atlas);
```

**7f. About's Font line.** Find (line 1164):

```ts
      font: '3270 font atlas (built in)',
```

Replace with:

```ts
      font: aboutFont(chosenFont),
```

(`aboutNow` runs at each push: on load, on each `connection` event and once a second while the
window is open. `switchFont` below also pushes, so the line changes as soon as the font does.)

**7g. The seam line.** Find (lines 1597-1600, inside `fit`):

```ts
    if (force && SEAM_ACTIVE) {
      const [w, h] = win.getContentSize();
      process.stdout.write(`view: scale=${scale} content=${w}x${h}\n`);
    }
```

Replace with:

```ts
    if (force && SEAM_ACTIVE) {
      const [w, h] = win.getContentSize();
      // ONE LINE PER VIEW COMMAND, read back from the window. B3 added the font, so a step that
      // crosses a font is visible to a harness (Task 13's font-ladder.mjs).
      process.stdout.write(`view: font=${chosenFont} scale=${scale} content=${w}x${h}\n`);
    }
```

**7h. `switchFont`, right after `send`.** Find (lines 1611-1615):

```ts
    lastList = list;
    fit(list);
    win.webContents.send('frame', list);
  };
  session.on('screen', send);
```

Replace with:

```ts
    lastList = list;
    fit(list);
    win.webContents.send('frame', list);
    // This frame paints over any message the renderer showed (its `onFrame` clears `errored`).
    messageUp = false;
  };
  /**
   * SWITCH THE FONT (B3). THE ORDER IS THE POINT:
   *  1. `atlas` and `geometry` first, so the measure and every later frame use the new cell.
   *  2. The new atlas to the renderer. Its `onAtlas` (Task 5) resets the tint cache, which also
   *     drops any tint build in flight from the old atlas. Then it clears `errored` and repaints its
   *     `last`, which is still laid out in the OLD cell size. With no tint built yet that repaint
   *     draws backgrounds only, and each tint that lands repaints `last` with the NEW font's bitmaps.
   *  3. A FRESH FRAME at once (`send()`), laid out in the new cell size, so the renderer's `last`,
   *     `lastList` and the window move together. Without it the renderer keeps drawing the
   *     old-layout `last` in the new font's bitmaps, and the window keeps the old size, until the
   *     host next speaks. In replay the host never speaks again.
   *  4. A forced fit, which resizes to the chosen scale and prints the one `view:` line.
   * The session and the connection are not touched. NEVER CALLED WHILE A MESSAGE IS UP: steps 2
   * and 3 would both paint over it, which is why `applyView`, the only caller, checks `messageUp`.
   */
  const switchFont = (font: FontName): void => {
    const next = atlasOf(font);
    chosenFont = font;
    atlas = next;
    geometry = next.geometry;
    shipAtlas(next);
    send();
    pushAbout();
    if (lastList !== undefined) fit(lastList, true);
  };
  session.on('screen', send);
```

**7i. The View menu from the ladder.** Find Task 8's bridge (about lines 1751-1780 after Task 8):

```ts
  /**
   * THE WINDOW'S SCALE AND BIGGER'S BOUND, read off the window: `current` is what the renderer
   * draws at in this content size, so a resize by hand moves it. Before the first frame there is
   * no list, and both are 1, so Bigger and Smaller are both disabled.
   *
   * A BRIDGE, B3 TASK 8 -> TASK 9. `ViewMenu` now takes the ladder's `canBigger`/`canSmaller`, and
   * this keeps the one-font, whole-scale behaviour until Task 9 replaces it with `fontLadder.ts`.
   */
  const scaleNow = (): { current: number; max: number } => {
    if (lastList === undefined) return { current: 1, max: 1 };
    const [w, h] = win.getContentSize();
    return {
      current: currentScale(lastList, { width: w!, height: h! }),
      max: maxScale(lastList, screen.getPrimaryDisplay().workAreaSize),
    };
  };
  /** THE VIEW MENU (B2 Part 2b): Bigger below `max`, Smaller above 1, and the one font drawn. */
  const viewMenu = (): ViewMenu => {
    const { current, max } = scaleNow();
    return { canBigger: current < max, canSmaller: current > 1, font: DEFAULT_FONT, appearance };
  };
  /** A View scale command: pick the scale from the window as it is now, then resize to it. */
  const rescale = (pick: (v: { current: number; max: number }) => number | undefined): void => {
    if (lastList === undefined || win.isDestroyed()) return;
    chosenScale = pick(scaleNow());
    fit(lastList, true);
  };
```

Replace with:

```ts
  /**
   * WHAT THE WINDOW DRAWS NOW: the font, its scale-1 list and the content size. The scale is read
   * off the window (`viewStep` -> `currentScale`), so a resize by hand moves it, as in B2 Part 2b.
   * Undefined before the first frame, when Bigger and Smaller are both disabled. A DESTROYED
   * window reads the same way, as nothing drawn: `getContentSize` throws on it, and a View click
   * can still arrive from the macOS app menu during teardown (today's `rescale` has this guard).
   */
  const drawnNow = (): Drawn | undefined => {
    if (lastList === undefined || win.isDestroyed()) return undefined;
    const [w, h] = win.getContentSize();
    return { font: chosenFont, list: lastList, content: { width: w!, height: h! } };
  };
  /** One ladder step from what is drawn, bounded by the whole work area; undefined at an end. */
  const ladderStep = (dir: 1 | -1): ReturnType<typeof viewStep> =>
    viewStep(fontCells, drawnNow(), screen.getPrimaryDisplay().workAreaSize, dir);
  /** THE VIEW MENU (B3): Bigger and Smaller enabled while the ladder has a step that way. */
  const viewMenu = (): ViewMenu => ({
    canBigger: ladderStep(1) !== undefined, canSmaller: ladderStep(-1) !== undefined,
    font: chosenFont, appearance,
  });
  /**
   * A View command: draw `font` at `scale` (undefined is Fit). It switches the font only if it
   * changed, and either way ends in exactly one forced fit, so one command prints one `view:` line.
   *
   * REFUSED WHILE A MESSAGE IS UP (`messageUp`): nothing changes, neither the font nor the scale
   * nor the window, and the message stays where it is. Every View command resizes or switches the
   * atlas, and either one paints the stale screen over the message (see `messageUp`). The next
   * frame takes the message down, and the command works again from then on. Not deferred: a click
   * that waited for a reconnect and then resized the window would come as a surprise. Under the
   * seams it prints one `view-refused:` line instead of a `view:` line. The prefix is different, so
   * a harness counting `view:` lines is not affected. `refreshViewMenu` puts Electron's own radio
   * check back on the font still drawn, because a Font click has already moved it.
   */
  const applyView = (font: FontName, scale: number | undefined): void => {
    if (win.isDestroyed()) return;
    if (messageUp) {
      if (SEAM_ACTIVE) process.stdout.write('view-refused: a message is shown\n');
      refreshViewMenu();
      return;
    }
    chosenScale = scale;
    if (font !== chosenFont) switchFont(font);
    else if (lastList !== undefined) fit(lastList, true);
  };
  /** Bigger (1) or Smaller (-1). At an end there is no step, and nothing happens. */
  const ladderMove = (dir: 1 | -1): void => {
    const next = ladderStep(dir);
    if (next !== undefined) applyView(next.font, next.scale);
  };
```

**7j. The View handlers.** Find (lines 1976-1980; Task 8 left them as they are today):

```ts
      onBigger: ifLive(() => { rescale((v) => stepScale(v.current, 1, v.max)); }),
      onSmaller: ifLive(() => { rescale((v) => stepScale(v.current, -1, v.max)); }),
      onFit: ifLive(() => { rescale(() => undefined); }),
      // SNAP RECORDS THE SCALE, so a resize by hand followed by Snap is what Save writes.
      onSnap: ifLive(() => { rescale((v) => v.current); }),
```

Replace with:

```ts
      // BIGGER AND SMALLER WALK THE FONT LADDER (B3): one step from the cell the window draws,
      // switching the font when the step does. AT AN END NOTHING HAPPENS, not even a resize. The
      // item is disabled then, but the keys seam's `click()` runs a disabled item's handler anyway,
      // so a harness sees `(DISABLED)` and no `view:` line. (B2's version clamped and re-fitted
      // here instead, which also recorded the scale as a side effect.)
      onBigger: ifLive(() => { ladderMove(1); }),
      onSmaller: ifLive(() => { ladderMove(-1); }),
      // FIT keeps the font and clears the scale: that font at Fit's 80% rule.
      onFit: ifLive(() => { applyView(chosenFont, undefined); }),
      // SNAP RECORDS THE SCALE, so a resize by hand followed by Snap is what Save writes. The font
      // stays: a window dragged to some size is still drawn in the font it was.
      onSnap: ifLive(() => {
        const d = drawnNow();
        if (d !== undefined) applyView(d.font, currentScale(d.list, d.content));
      }),
      // VIEW -> FONT: that font at its Fit (x3270 resizes on every font entry, fb-x3270:151-158).
      // Electron has already checked the clicked radio. The forced fit's refreshViewMenu writes
      // the true item only (menu.ts, applyChoiceStates), and so does applyView's own call when it
      // refuses the click because a message is up. All five View commands refuse then.
      onFont: ifLive((font: FontName) => { applyView(font, undefined); }),
```

**7k. Save Changed Options.** Find (line 2004):

```ts
            { scheme: schemeName, highlightBold, cursorColor, scale: chosenScale, appearance }),
```

Replace with:

```ts
            { scheme: schemeName, highlightBold, cursorColor, scale: chosenScale, appearance, efont: chosenFont }),
```

(`guiPrefsToSave` saves `efont` only when it is not `3270` or the startup argv had one; that is
Task 7's rule, tested there.)

- [ ] **Step 8: Build, typecheck, run the whole suite, and check the old names are gone**

```bash
cd /home/a/athor/git/tn3270 && npm run build && npm run typecheck && npm test
```

Expected: the build and typecheck exit 0 with no `error TS` line. `npm test` has no failures, and
its total is the total before Step 1 plus 9 (8 in `fontLadder.test.ts`, 1 in `about.test.ts`).

```bash
cd /home/a/athor/git/tn3270 && rg -n "view: scale=|scaleNow|rescale\(|stepScale|maxScale|'3270 font atlas" packages/gui/src/main.ts
```

Expected: no output.

- [ ] **Step 9: Smoke the wiring under Xvfb (not a harness: Task 13 commits that)**

Write this throwaway driver OUTSIDE the repo:

```bash
cat > /tmp/t9-smoke.mjs <<'EOF'
// Run from the repo root: node /tmp/t9-smoke.mjs <keys> [extra GUI args...]
// Replays synthetic-ispf-like (a 3279-2-E screen, 720x350 at 3270@1) with its own userData dir,
// prints the view:/view-refused:/prefs: lines, the saved preferences file and the exit status.
// T9_MODEL=<model> replaces 3279-2-E. T9_LIVE=1 replays nothing, so the GUI dials 127.0.0.1:1,
// which refuses, and the window shows that failure as a message.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const repo = process.cwd();
const { electron, guiEnv, guiMain } = await import(pathToFileURL(join(repo, 'packages/gui/scripts/xvfb.mjs')).href);
const [keys, ...extra] = process.argv.slice(2);
const ud = mkdtempSync(join(tmpdir(), 't9-ud-'));
const live = process.env.T9_LIVE === '1';
const r = spawnSync(electron, [guiMain(), '--no-sandbox', '--disable-gpu', `--user-data-dir=${ud}`,
  '-insecure', '-model', process.env.T9_MODEL ?? '3279-2-E', ...extra, '127.0.0.1:1'], {
  timeout: 90000, encoding: 'utf8',
  env: guiEnv(live ? { TN3270_GUI_KEYS: keys }
    : { TN3270_GUI_REPLAY: join(repo, 'packages/fixtures/traces/synthetic-ispf-like.trace'), TN3270_GUI_KEYS: keys }),
});
for (const l of r.stdout.split('\n')) if (/^(view|view-refused|prefs):/.test(l)) console.log(l.replaceAll(ud, '<ud>'));
if (live) console.log(`stderr says connection refused: ${r.stderr.includes('connection refused')}`);
const p = join(ud, 'preferences.json');
console.log(existsSync(p) ? `file: ${JSON.stringify(JSON.parse(readFileSync(p, 'utf8')))}` : 'file: none');
console.log(`status: ${r.status} signal: ${r.signal}`);
if (r.status !== 0) console.log(r.stderr.split('\n').slice(-15).join('\n'));
EOF
```

These numbers assume the 1280x1024 Xvfb screen that `guiEnv` starts when `DISPLAY` is unset
(`xvfb.mjs`). Run with `DISPLAY` unset. On another screen the scales differ.

**9a. Bigger and Smaller across fonts, Font and Fit.**

```bash
cd /home/a/athor/git/tn3270 && node /tmp/t9-smoke.mjs 'menu:view-bigger,menu:view-bigger,menu:view-smaller,menu:font:3270gt24,menu:view-fit,menu:font:3270'
```

Expected (worked by hand from the 1280x1024 ladder in Task 6, which starts
`3270@1 9x14, 3270gt16@1 9x16, 3270gt8@2 10x16, ...`):

```
view: font=3270gt16 scale=1 content=720x400
view: font=3270gt8 scale=2 content=800x400
view: font=3270gt16 scale=1 content=720x400
view: font=3270gt24 scale=1 content=1120x600
view: font=3270gt24 scale=1 content=1120x600
view: font=3270 scale=1 content=720x350
file: none
status: 0 signal: null
```

The lines, in order:
- Bigger from 3270@1 (720x350) is 9x16, which is 80·9 x 25·16.
- Bigger again is 3270gt8@2, 400x200 doubled.
- Smaller goes back.
- Font 3270gt24 is drawn at its Fit. Its 1120x600 does not fit 80% of the screen (1024x819), so
  `bestScale` floors to 1.
- Fit keeps 3270gt24.
- Font 3270 is 720x350 again.

**9b. `-efont` seeds the font.**

```bash
cd /home/a/athor/git/tn3270 && node /tmp/t9-smoke.mjs 'menu:view-fit' -efont 3270-20
```

Expected: the font is 3270-20 at its Fit (80·10 x 25·20 = 800x500, inside 1024x819 at 1):

```
view: font=3270-20 scale=1 content=800x500
file: none
status: 0 signal: null
```

**9c. Save Changed Options writes the menu's font.**

```bash
cd /home/a/athor/git/tn3270 && node /tmp/t9-smoke.mjs 'menu:font:3270-20,menu:save-options'
```

Expected. `model` comes from the startup argv, `efont` from the menu, and nothing else is set:

```
view: font=3270-20 scale=1 content=800x500
prefs: saved 2 settings to <ud>/preferences.json
file: {"model":"3279-2-E","efont":"3270-20"}
status: 0 signal: null
```

**9d. A message on screen refuses a font switch, and stays up.**

```bash
cd /home/a/athor/git/tn3270 && T9_LIVE=1 node /tmp/t9-smoke.mjs 'menu:font:3270gt16'
```

Expected. The refused connect is shown by `fail` (`main.ts:2530`), so the Font click is refused,
and nothing is resized or switched:

```
view-refused: a message is shown
file: none
stderr says connection refused: true
status: 0 signal: null
```

`connection refused` is `frontend/src/tls.ts:236`'s wording for `ECONNREFUSED`. A refused
`-insecure 127.0.0.1:1` with keys after it is an existing live-tested path
(`docs/live-testing.md:943`, "Recent from a relaunch"). Font is the click used here, not Bigger,
because it reaches `applyView` whether or not a frame was drawn before the refusal. Bigger needs
`lastList`.

**9e. The next frame takes the message down, and View works again.**

```bash
cd /home/a/athor/git/tn3270 && T9_MODEL=3278-2-E node /tmp/t9-smoke.mjs 'menu:font:3270gt16'
```

Expected. `-model 3278-2-E` makes `startSession` show the mono notice through `fail`
(`main.ts:1006-1007`, `frontend/src/modelNotice.ts`) before any frame. The replay's frames then
clear `messageUp`, so the click works. 3270gt16 at 80x25 is 720x400, the same as 9a's first line,
because a mono model has the same size:

```
view: font=3270gt16 scale=1 content=720x400
file: none
status: 0 signal: null
```

If any of these differs, stop. Do not adjust the expectations to match; find the cause and report it.
The pixels (that the renderer really draws the new font) are not checked here. They are Task 12's
goldens and Task 13's harness.

- [ ] **Step 10: Commit the wiring**

```bash
cd /home/a/athor/git/tn3270 && git add packages/gui/src/main.ts && git commit -F - <<'EOF'
gui: wire the font ladder -- Bigger/Smaller/Font switch the atlas

main.ts reads all seven atlases at startup (0.65 MB, about 1.3 ms; a
broken install still fails at the guarded startup read), seeds the font
from -efont, and switches with switchFont: atlas and geometry, the new
atlas over IPC, a fresh frame in the new cell size, then one forced fit.
Bigger and Smaller take viewStep's ladder step (nothing at an end); Fit
keeps the font and clears the scale; View -> Font is that font at its
Fit; Snap keeps its meaning. While the window shows a message, every
View command is refused (view-refused: under the seams), because a font
switch or a resize paints the stale screen over it; the next frame takes
the message down. About names the font in use, Save writes efont, and the
seam line is now view: font=<name> scale=<N> content=WxH.
-oversize auto reads the live atlas, so a switch sizes the next connect.

Generated with AI

Co-Authored-By: SLAC AI
EOF
```

- [ ] **Step 11: Control -- the smoke fails on each wiring defect it is for**

Everything is committed, so `git checkout -- packages/gui/src/main.ts` restores it. For each
mutation: apply it, run `npm run build`, rerun the named smoke, check the stated line, then
restore and rebuild.

1. No fresh frame after a switch (delete `send();` inside `switchFont` only):
   `node -e 'const fs=require("fs");const p="packages/gui/src/main.ts";const s=fs.readFileSync(p,"utf8");const a="    shipAtlas(next);\n    send();\n";if(!s.includes(a))throw new Error("anchor");fs.writeFileSync(p,s.replace(a,"    shipAtlas(next);\n"))'`
   -> 9a's first line becomes `view: font=3270gt16 scale=1 content=720x350`. The window is
   sized from the stale 3270 list, which shows that step 3 of `switchFont` is what moves the
   window to the new cell size.
2. `-efont` ignored at startup:
   `sed -i 's/let chosenFont: FontName = args.efont ?? DEFAULT_FONT;/let chosenFont: FontName = DEFAULT_FONT;/' packages/gui/src/main.ts`
   -> 9b prints `view: font=3270 scale=1 content=720x350`.
3. Save without the font:
   `sed -i 's/ appearance, efont: chosenFont }),/ appearance }),/' packages/gui/src/main.ts`
   -> 9c prints `prefs: saved 1 setting to <ud>/preferences.json` and
   `file: {"model":"3279-2-E"}`.
4. The view seam line without the font (to prove 9a reads the new field):
   `sed -i 's/view: font=${chosenFont} scale=/view: scale=/' packages/gui/src/main.ts`
   -> 9a's lines read `view: scale=1 content=720x400` and so on, and no `font=` appears.
5. No guard (a message up no longer refuses the switch):
   `sed -i 's/    if (messageUp) {/    if (false \&\& messageUp) {/' packages/gui/src/main.ts`
   -> 9d prints `view: font=3270gt16 scale=1 content=720x400` in place of the `view-refused:`
   line: the switch ran, and its atlas and fresh frame painted over the refusal message.
6. The flag never cleared (the frame no longer takes the message down):
   `sed -i '/^    messageUp = false;$/d' packages/gui/src/main.ts`
   -> 9e prints `view-refused: a message is shown` in place of its `view:` line. 9a-9c are
   unchanged, because no message is shown in them. This is why 9e exists.

After the last restore, `npm run build` and then `git status --short` prints nothing.

**Report, in the task report:**
- `maxScale` and `stepScale` (`viewScale.ts`) no longer have a production caller.
- Bigger or Smaller at an end is now a no-op with no `view:` line, where B2's version clamped and
  re-fitted. Task 13's harness should assert that absence after a `(DISABLED)` click.
- While a message is up, all five View commands are refused (`view-refused:`), and Bigger and
  Smaller stay ENABLED in the menu, because nothing refreshes it when a message appears. B2 let
  them run, and they erased the message, leaving `errored` set under a visible screen. Task 13
  may commit 9d and 9e as harness cases.
- The `afterConnect().catch` `fail` in the Connect dialog (`main.ts:710`) is outside
  `startSession` and does not set `messageUp`. It reports a seam's own failure.
- Pre-existing, not fixed here: the paste warning (`main.ts:2071`) is followed at once by
  `send()` (`:2075`), whose frame paints over it in the renderer, so the warning flashes at most.
  The renderer's `resize` listener (`renderer.ts:800`) also repaints `last` over a message
  without clearing `errored`, which a resize BY HAND still triggers.
- Any anchor that differed from this text.

---

### Task 10: Web gateway -efont

**Why.** Spec section 3 says the gateway takes `-efont NAME`, checked against the seven font names
(a usage error naming them otherwise) and listed in `--help`. The gateway reads that atlas at
startup and sends it in its `atlas` message, and `-oversize auto` measures with that atlas's cell.
Nothing changes in the page: `renderer.ts` takes the cell size from the atlas message's
`geometry`, and a reattach already re-sends the atlas.

**Prerequisites.** Tasks 1 and 4 are committed and built.
- `@tn3270/canvas`'s barrel exports `DEFAULT_FONT`, `parseFontName` and `type FontName` (Task 1).
  `parseFontName(value, flag)` throws a plain `Error` with the text
  `<flag> takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "<value>"`.
- `readAtlas(name?: FontName, dir?: string)` reads `dist/atlas-<name>.{json,bin}`, and every atlas
  holds all 431 codes (Task 4).

Check both with:

```
rg -n "parseFontName|DEFAULT_FONT" packages/canvas/dist/index.d.ts
rg -n "export declare function readAtlas" packages/canvas/dist/assets.d.ts
ls packages/canvas/dist/atlas-3270gt16.json packages/canvas/dist/atlas-3270-20.json
```

The first must print the re-export line. The second must show `name?: FontName` as the first
parameter. The `ls` must list both files. If any of these fails, run `npm run build` first. If they
still fail, stop: Task 1 or 4 is not done.

**Resolution trap.** vitest resolves `@tn3270/canvas` and `@tn3270/frontend` through their built
`dist/`, not `src/`. The web tests import `../src/args.js` and `../src/main.js` directly, so a change
under `packages/web/src` needs no build before `npm test`. A change under canvas does.

**Package boundary.** The flag is parsed in `packages/web/src/args.ts` itself, next to
`-codepage`. It cannot be a shared helper in `@tn3270/frontend` beside `codePageFlag`, because
canvas depends on frontend, so frontend importing `FONT_NAMES` would create a cycle. `web` already
depends on `@tn3270/canvas` (`packages/web/package.json`, and `main.ts:6` imports it), so
`args.ts` importing the barrel adds no dependency. `args.ts` is never served to a browser (it
imports `node:crypto`), so the barrel's `@tn3270/core` import is no problem there.

**Files** (line numbers read at `37b3d22`; re-read before editing):
- Modify: `packages/web/src/args.ts`: imports (lines 1-9), `WebArgs` (the `visualBell` field ends
  at line 126), `USAGE` (lines 155-160), the `let` locals (lines 167-190), the `-codepage` case
  (lines 251-253), the return object (lines 333-356).
- Modify: `packages/web/src/main.ts`: import (line 6), `buildServer`'s atlas read and the cell
  comment (lines 37-42).
- Modify: `README.md`: the gateway's inherited flags paragraph (lines 1243-1251).
- Modify: `packages/web/README.md`: the flag table (lines 85-109) and the `-oversize auto`
  paragraph (lines 119-125).
- Test (modify): `packages/web/test/args.test.ts`: import (line 2), a new `describe('-efont')`
  inserted before `describe('usage covers every flag'` (line 287).
- Test (modify): `packages/web/test/integration.test.ts`: one test inserted before
  `it('-cursorcolor and -highlightbold reach the frame (B2 Part 2a)'` (line 419); the `-oversize
  auto` suite's docblock (lines 1638-1647); one test inserted before
  `it('a REATTACHING tab replaces the viewport ...'` (line 1697).

**Existing tests that change.** None changes its assertions. The `-oversize auto` docblock at
`integration.test.ts:1645` says "The atlas cell is 9x14". That stays true only for the default
font, so it is reworded (a comment edit, not a regression). `usage covers every flag`
(`args.test.ts:287-297`) scans `args.ts` for `case '-...':` labels. Once `case '-efont':` exists,
that test fails unless USAGE names `-efont`. Step 4 relies on that, and Control B uses it.

**The control numbers (hand-worked).** `measureViewport(vp, cell)` (`packages/web/src/viewport.ts`)
is `cols = floor(w / cell.width)` and `rows = floor(h / cell.height) - 1`, the 1 being the OIA row.
- Default `3270`, 9x14, as the suite already asserts: 1350/9 = 150; floor(980/14) = 70, less 1 =
  69. So `{ rows: 69, cols: 150 }`.
- `-efont 3270-20`, 10x20 (`FONTBOUNDINGBOX 10 20 0 -5` in `3270-20.bdf`): 1350/10 = 135;
  floor(980/20) = 49, less 1 = 48. So `{ rows: 48, cols: 135 }`. Both are at least the default
  model's 24x80, and 48 x 135 = 6480 cells is under `MAX_OVERSIZE_CELLS` (0x3fff = 16383), so
  `resolveGeometry` returns this size unclamped.
- `-efont 3270gt16`, 9x16 (`FONTBOUNDINGBOX 9 16 0 -4`): the atlas message's
  `geometry.cellWidth` is 9, `cellHeight` is 16, `cols` is 431. The decoded coverage is
  431 x 9 x 16 = 62064 bytes. The bake writes one row of 431 cells, `stride * height` bytes. Today's
  9x14 atlas is 54306 = 431 x 9 x 14 bytes, measured on 2026-12-01 from `dist/atlas.bin`.
  The replayed trace (`synthetic-ispf-like.trace`) is 24x80, and its OIA text is not empty, so
  `drawList`'s height is (24 + 1) x 16 = 400 and its width is 80 x 9 = 720. With the default font
  the same screen measured 720x350 on 2026-12-01, so 400 can only come from the 16-row cell.

---

- [ ] **Step 1: Write the failing args tests**

In `packages/web/test/args.test.ts`, replace the import on line 2:

```ts
import { buildSession, parseWebArgs, UsageError } from '../src/args.js';
```

with:

```ts
import { answerInfoFlag } from '@tn3270/frontend';
import { buildSession, parseWebArgs, UsageError, USAGE } from '../src/args.js';
```

Then insert this block immediately before the line `describe('usage covers every flag', () => {`:

```ts
describe('-efont', () => {
  it('-efont 3270gt16 selects 3270gt16', () => {
    expect(parseWebArgs(['-efont', '3270gt16', '127.0.0.1:3270']).efont).toBe('3270gt16');
  });
  it('takes every one of the seven names', () => {
    for (const name of ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32']) {
      expect(parseWebArgs(['-efont', name, '127.0.0.1:3270']).efont).toBe(name);
    }
  });
  it('absent leaves it undefined, so the gateway reads the default font', () => {
    expect(parseWebArgs(['127.0.0.1:3270']).efont).toBeUndefined();
    expect('efont' in parseWebArgs(['127.0.0.1:3270'])).toBe(false);
  });
  it('an unknown name is a usage error naming the seven', () => {
    const argv = ['-efont', '3270gt99', '127.0.0.1:3270'];
    expect(() => parseWebArgs(argv)).toThrow(UsageError);
    expect(() => parseWebArgs(argv)).toThrow(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "3270gt99"');
  });
  it('a case-changed name is refused, not folded', () => {
    expect(() => parseWebArgs(['-efont', '3270GT16', '127.0.0.1:3270'])).toThrow(UsageError);
  });
  it('a missing value is a usage error naming the seven', () => {
    expect(() => parseWebArgs(['-efont'])).toThrow(UsageError);
    expect(() => parseWebArgs(['-efont'])).toThrow(
      '-efont needs a value: 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32');
  });
  it('--help lists it', () => {
    const out: string[] = [];
    expect(answerInfoFlag(['--help'], 'web', USAGE, (s) => { out.push(s); })).toBe(0);
    expect(out.join('')).toContain('[-efont NAME]');
  });
});
```

The `--help` case goes through `answerInfoFlag` with this file's `USAGE`, which is exactly what
`run()` does (`main.ts`, the first line of `run`). It is not only a scan of the constant.

- [ ] **Step 2: Run them and see them fail**

Run: `npm test -- packages/web/test/args.test.ts`

Expected: five of the seven new tests fail, and every other test in the file passes (including
`usage covers every flag`, since no `case '-efont':` exists yet):
- `-efont 3270gt16 selects 3270gt16`, `takes every one of the seven names`: `UsageError: unknown flag -efont`.
- `an unknown name is a usage error naming the seven`: the first `toThrow(UsageError)` passes,
  because `unknown flag -efont` is also a UsageError. The second fails with
  `expected [Function] to throw error including '-efont takes one of 3270, 3270gt8, …, not "3270gt99"' but got 'unknown flag -efont'`.
- `a missing value is a usage error naming the seven`: the same form,
  `... including '-efont needs a value: 3270, …' but got 'unknown flag -efont'`.
- `--help lists it`: `expected 'usage: tn3270-web [--bind ADDR] …' to contain '[-efont NAME]'`.
- `absent leaves it undefined, ...` PASSES already. That is expected: there is no field yet. It
  guards against a later default being stored as `efont: '3270'`.
- `a case-changed name is refused, not folded` PASSES already (`unknown flag -efont`). It is kept
  because after Step 3 the remaining way for it to pass is the `parseFontName` refusal.

If the TypeScript import of `USAGE` fails, check that `args.ts` still exports it (`export const
USAGE`, line 156).

- [ ] **Step 3: Implement the flag in `packages/web/src/args.ts`**

(a) Imports. Find:

```ts
import { measureViewport } from './viewport.js';
```

Replace with:

```ts
import { FONT_NAMES, parseFontName, type FontName } from '@tn3270/canvas';
import { measureViewport } from './viewport.js';
```

(b) `WebArgs`. Find the end of the interface:

```ts
  readonly visualBell?: boolean;
}
```

Replace with:

```ts
  readonly visualBell?: boolean;
  /**
   * `-efont NAME`: the emulator font, one of canvas's `FONT_NAMES` (x3270's `-efont`, the same
   * spelling the GUI takes). Absent means `DEFAULT_FONT`, `3270`, which is what the gateway drew
   * before the flag existed.
   *
   * ONE FONT FOR THE WHOLE GATEWAY PROCESS, like `-codepage`: `buildServer` reads this atlas once
   * at startup and sends it to every browser in its `atlas` message, and `-oversize auto` measures
   * every browser's viewport with this font's cell. The page has no font control; that is the
   * GUI's View menu only (spec Decision 3).
   */
  readonly efont?: FontName;
}
```

(c) `USAGE`. Find:

```ts
  + '[-bind-limit on|off] [-ddm on|off] [-devname NAME] [-codepage|-charset NAME] [-mono] [-highlightbold] [-cursorcolor] [-visualbell] '
```

Replace with:

```ts
  + '[-bind-limit on|off] [-ddm on|off] [-devname NAME] [-codepage|-charset NAME] [-efont NAME] [-mono] [-highlightbold] [-cursorcolor] [-visualbell] '
```

(d) The local. Find:

```ts
  let visualBell: boolean | undefined;
  const geometry: { oversize?: Oversize } = {};
```

Replace with:

```ts
  let visualBell: boolean | undefined;
  let efont: FontName | undefined;
  const geometry: { oversize?: Oversize } = {};
```

(e) The case. Find:

```ts
      case '-codepage':
      case '-charset':
        codePage = codePageFlag(a, args[i + 1], (m) => new UsageError(m)); i += 1; continue;
```

Replace with:

```ts
      case '-codepage':
      case '-charset':
        codePage = codePageFlag(a, args[i + 1], (m) => new UsageError(m)); i += 1; continue;
      case '-efont': {
        // The missing-value message names the seven, as `-codepage`'s does (codePageFlag) and the
        // GUI's `-efont` does, rather than `value()`'s bare "needs a value".
        const v = args[i + 1];
        if (v === undefined) throw new UsageError(`-efont needs a value: ${FONT_NAMES.join(', ')}`);
        i += 1;
        // parseFontName throws a plain Error naming the seven. Rethrown as a UsageError, so `run()`
        // prints the message alone and exits 2, as for every other bad flag. A plain Error would
        // print as `Error: -efont takes ...` (`run()`'s `String(err)`).
        try {
          efont = parseFontName(v, a);
        } catch (err) {
          throw new UsageError(err instanceof Error ? err.message : String(err));
        }
        continue;
      }
```

(f) The return object. Find:

```ts
    ...(visualBell === undefined ? {} : { visualBell }),
  };
}
```

Replace with:

```ts
    ...(visualBell === undefined ? {} : { visualBell }),
    ...(efont === undefined ? {} : { efont }),
  };
}
```

- [ ] **Step 4: Run the args tests and see them pass**

Run: `npm test -- packages/web/test/args.test.ts`

Expected: every test in the file passes, the seven new ones included. `usage covers every flag`
passes too: its scan now finds `-efont`, and USAGE contains it.

- [ ] **Step 5: Write the failing integration tests**

In `packages/web/test/integration.test.ts`, insert this test immediately before the line
`  it('-cursorcolor and -highlightbold reach the frame (B2 Part 2a)', async () => {`:

```ts
  it('-efont 3270gt16: the atlas message and the frame carry the 9x16 cell', async () => {
    const { url } = await start(['-efont', '3270gt16']);
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    const messages = collect(ws, 4);
    ws.send(JSON.stringify({ kind: 'hello' }));
    const got = await messages;
    expect(got.map((m) => m['kind'])).toEqual(['session', 'atlas', 'geometryChoices', 'frame']);
    const geometry = got[1]!['geometry'] as { cellWidth: number; cellHeight: number; cols: number };
    // 3270gt16.bdf's FONTBOUNDINGBOX is 9 16; the default 3270 is 9 14.
    expect([geometry.cellWidth, geometry.cellHeight]).toEqual([9, 16]);
    // Every atlas holds 3270's 431 codes (Task 4's bake fills the rest).
    expect(geometry.cols).toBe(431);
    // One row of 431 cells of 9x16 coverage bytes: 431 * 144 = 62064 (the 9x14 atlas is 54306),
    // so the coverage came from the same atlas as the geometry.
    expect(Buffer.from(String(got[1]!['coverage']), 'base64').length).toBe(62064);
    // The frame is laid out in the same cell: 80 columns * 9 = 720 wide, and 24 rows plus the OIA
    // row * 16 = 400 high. The default font's frame for this trace is 720x350.
    const list = got[3]!['list'] as { width: number; height: number };
    expect([list.width, list.height]).toEqual([720, 400]);
    ws.close();
  });
```

Then, in the `-oversize auto` suite's docblock, find:

```ts
 * told, which is what each case reads. The atlas cell is 9x14 (`measureViewport`'s own test), so
 * 1350x980 is 150 columns by 69 rows and 900x700 is 100 by 49.
 */
```

Replace with:

```ts
 * told, which is what each case reads. With no `-efont` the atlas cell is the default `3270`
 * font's 9x14 (`measureViewport`'s own test), so 1350x980 is 150 columns by 69 rows and 900x700
 * is 100 by 49. Those numbers hold for the default font ONLY: the `-efont 3270-20` case below
 * measures the same viewport in a 10x20 cell and gets 135 by 48.
 */
```

Then insert this test immediately before the line
`  it('a REATTACHING tab replaces the viewport the session measures at its next reconnect', async () => {`:

```ts
  it('-efont 3270-20 measures the viewport in that font\'s 10x20 cell, not 9x14', async () => {
    // The same 1350x980 viewport as the case above, which gives 150x69 in the default 9x14 cell.
    // In 10x20: floor(1350 / 10) = 135 columns; floor(980 / 20) - 1 (the OIA row) = 48 rows.
    const { url, registry } = await gateway(['-efont', '3270-20']);
    const { ws, got } = await tab(url, { viewport: { width: 1350, height: 980 } });
    const id = got[0]!['id'] as string;
    const session = registry.peek(id)!;
    await until(() => session.resolvedGeometry !== undefined);
    expect(session.resolvedGeometry?.terminalType).toBe('IBM-DYNAMIC');
    expect(session.resolvedGeometry?.alternate).toEqual({ rows: 48, cols: 135 });
    ws.close();
  });
```

- [ ] **Step 6: Run them and see them fail**

Run: `npm test -- packages/web/test/integration.test.ts`

Expected: the two new tests fail. Every existing test passes.
- `-efont 3270gt16: the atlas message ...`: `expected [ 9, 14 ] to deeply equal [ 9, 16 ]`. Step 3
  made the flag parse, but `buildServer` still calls `readAtlas()`, which reads `3270`.
- `-efont 3270-20 measures ...`: `expected { rows: 69, cols: 150 } to deeply equal { rows: 48,
  cols: 135 }`, because the default 9x14 cell was used.

(If Step 3 has not been done, both instead fail at `parseWebArgs` with
`UsageError: unknown flag -efont`. That is the wrong failure for this step: do Step 3 first.)

- [ ] **Step 7: Read the named atlas in `packages/web/src/main.ts`**

(a) Import. Find:

```ts
import { readAtlas, drawList, blankColumns, extractText } from '@tn3270/canvas';
```

Replace with:

```ts
import { readAtlas, drawList, blankColumns, extractText, DEFAULT_FONT } from '@tn3270/canvas';
```

(b) The atlas read and the cell. Find:

```ts
  const atlas = readAtlas();
```

Task 4 left this line unchanged. If the repo has `readAtlas(DEFAULT_FONT)` there instead, that is
the anchor. Replace it with:

```ts
  // `-efont`'s atlas, or the default font's. ONE per gateway: every browser gets this atlas in its
  // `atlas` message, and `blank`, `cell` and every frame's `drawList` below all derive from it, so
  // they cannot disagree about the cell size.
  const atlas = readAtlas(args.efont ?? DEFAULT_FONT);
```

Then find:

```ts
  // The atlas cell, which `-oversize auto` divides each browser's viewport by (scale 1).
```

Replace with:

```ts
  // The atlas cell, which `-oversize auto` divides each browser's viewport by (scale 1). It is
  // `-efont`'s font's cell, read from the atlas just loaded and never a literal: a 9x14 here
  // would size a 10x20 gateway's hosts for a font it does not draw.
```

The next line, `const cell = { width: atlas.geometry.cellWidth, height: atlas.geometry.cellHeight };`,
stays as it is.

- [ ] **Step 8: Run both test files and see them pass**

Run: `npm test -- packages/web/test/args.test.ts packages/web/test/integration.test.ts`

Expected: every test in both files passes, the two new integration tests included.

- [ ] **Step 9: README entries**

(a) `README.md`, the gateway's inherited flags. Find:

```
`-bind-image`, `-bind-limit`, `-ddm`, `-devname`, `-codepage`/`-charset`, `-mono`,
`-highlightbold`, `-cursorcolor`, `-visualbell`; the gateway's
`-codepage` applies to every session it serves). `-oversize auto`
measures each browser's viewport, separately for each session; see *Oversize*. **`--scheme` is refused as an
```

Replace with:

```
`-bind-image`, `-bind-limit`, `-ddm`, `-devname`, `-codepage`/`-charset`, `-efont`, `-mono`,
`-highlightbold`, `-cursorcolor`, `-visualbell`; the gateway's
`-codepage` applies to every session it serves, and its `-efont` font is the one every browser
draws). `-oversize auto`
measures each browser's viewport, separately for each session, in that font's cell; see *Oversize*. **`--scheme` is refused as an
```

(b) `packages/web/README.md`, the flag table. Find:

```
| `-scheme NAME` | `default` | color scheme: `default`, `3279`, `x3270`, `green` |
```

Replace with:

```
| `-scheme NAME` | `default` | color scheme: `default`, `3279`, `x3270`, `green` |
| `-efont NAME` | `3270` | the font every browser draws, one of x3270's seven: `3270` (9x14), `3270gt8` (5x8), `3270-12` (7x12), `3270gt16` (9x16), `3270-20` (10x20), `3270gt24` (14x24), `3270gt32` (18x32). `-oversize auto` measures in its cell |
```

(c) `packages/web/README.md`, the `-oversize auto` paragraph. Find:

```
the window resizes, and the gateway turns that into cells with the atlas cell. **It is measured at
```

Replace with:

```
the window resizes, and the gateway turns that into cells with the `-efont` font's cell (9x14 by
default). **It is measured at
```

- [ ] **Step 10: Build, run the whole suite, and drive the program**

Run: `npm run build`
Expected: exits 0. This is the typecheck: vitest does not typecheck, so `efont` typed as
`FontName` and `readAtlas(args.efont ?? DEFAULT_FONT)` are only checked here.

Run: `npm test`
Expected: no failures.

Run: `node packages/web/dist/main.js --help | rg -o -- '\[-efont NAME\]'`
Expected: prints `[-efont NAME]`.

Run: `node packages/web/dist/main.js -efont big 127.0.0.1:3270; echo "exit $?"`
Expected, exactly:

```
-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "big"
exit 2
```

There must be no `Error:` prefix. A prefix means the UsageError wrap was lost.

Run: `node packages/web/dist/main.js -efont; echo "exit $?"`
Expected:

```
-efont needs a value: 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32
exit 2
```

Run the gateway for real in one font, then stop it:

```
timeout 3 node packages/web/dist/main.js --replay packages/fixtures/traces/synthetic-ispf-like.trace --listen 0 -efont 3270gt32 127.0.0.1:3270; echo "exit $?"
```

Expected: one line `serving 127.0.0.1:3270 at http://127.0.0.1:<port>/`, nothing on stderr, then
`exit 124` (timeout stopped it). A missing atlas-3270gt32 would instead print readAtlas's message
and `exit 2`.

- [ ] **Step 11: Commit**

```
git add packages/web/src/args.ts packages/web/src/main.ts packages/web/test/args.test.ts packages/web/test/integration.test.ts README.md packages/web/README.md
git commit -m "web: -efont NAME picks the gateway's font and -oversize auto's cell

The gateway reads atlas-<name> at startup, sends it in every atlas message,
and measures each browser's viewport in that font's cell. -efont is checked
against canvas's seven FONT_NAMES and rethrown as the gateway's UsageError.

Generated with AI

Co-Authored-By: SLAC AI"
```

- [ ] **Step 12: Controls. Each mutation must fail the named test; restore after each**

The work is committed, so `git checkout -- <file>` after each control only discards the
mutation. Check `git status --short` before each control: it must be clean. If it is not, commit
first. None of these needs a build, because the web tests transform `packages/web/src` directly.

**Control A: the UsageError wrap.** In `packages/web/src/args.ts`, replace the `try { … } catch
(err) { … }` block in `case '-efont':` with `efont = parseFontName(v, a);`.
Run: `npm test -- packages/web/test/args.test.ts`
Expected: `an unknown name is a usage error naming the seven` fails. The thrown error is a plain
`Error`, not a `UsageError`, so `toThrow(UsageError)` fails. `a case-changed name is refused, not
folded` fails for the same reason. The others pass.
Restore: `git checkout -- packages/web/src/args.ts`

**Control B: the help text.** In `packages/web/src/args.ts`, delete `[-efont NAME] ` from `USAGE`.
Run: `npm test -- packages/web/test/args.test.ts`
Expected: two failures. `--help lists it`: `expected 'usage: tn3270-web …' to contain
'[-efont NAME]'`. `every case label in the parser appears in USAGE`: `expected [ '-efont' ] to
deeply equal []`.
Restore: `git checkout -- packages/web/src/args.ts`

**Control C: the atlas read.** In `packages/web/src/main.ts`, change
`readAtlas(args.efont ?? DEFAULT_FONT)` to `readAtlas()`.
Run: `npm test -- packages/web/test/integration.test.ts`
Expected: both new tests fail. `-efont 3270gt16 ...`: `expected [ 9, 14 ] to deeply equal [ 9, 16 ]`.
`-efont 3270-20 measures ...`: `expected { rows: 69, cols: 150 } to deeply equal { rows: 48,
cols: 135 }`. Every other test passes, the existing 150x69 and 100x49 cases included. That shows
the default font is still the default.
Restore: `git checkout -- packages/web/src/main.ts`

**Control D: a literal cell.** In `packages/web/src/main.ts`, change
`const cell = { width: atlas.geometry.cellWidth, height: atlas.geometry.cellHeight };` to
`const cell = { width: 9, height: 14 };`.
Run: `npm test -- packages/web/test/integration.test.ts`
Expected: ONLY `-efont 3270-20 measures ...` fails (`{ rows: 69, cols: 150 }`). The atlas-message
test passes, because the atlas and the frame are still the 9x16 font. The two integration tests
therefore guard different defects. A gateway that sends the right atlas can still size its hosts
for the wrong font, and only the measure test catches that.
Restore: `git checkout -- packages/web/src/main.ts`

**Control E: absent means absent.** In `packages/web/src/args.ts`, change
`...(efont === undefined ? {} : { efont }),` to `efont: efont ?? '3270',`.
Run: `npm test -- packages/web/test/args.test.ts`
Expected: `absent leaves it undefined, so the gateway reads the default font` fails:
`expected '3270' to be undefined`. Fixing the default in two places (here and `DEFAULT_FONT`) is
the defect this catches.
Restore: `git checkout -- packages/web/src/args.ts`

After the last restore, `git status --short` must print nothing. Then run
`npm test -- packages/web/test/args.test.ts packages/web/test/integration.test.ts`. Expected: every
test passes.

**Report.** In the task report, say whether Task 4 had left `readAtlas()` at `main.ts:37` as the
plan says, or changed it. Also note that the gateway's `browser-shot` `-efont` case is Task 12,
not this task.

---

### Task 10b: GE cells: marked in core, drawn at page 1

**Why.** Spec Amendment item 9. Core stores a Graphic Escape character as a plain byte. The
`ge` case at `execute.ts:504-513` calls `screen.setChar(addr, token.ebcdic)`, and the `ra` case
ignores `token.ge` (`:515-531`). `Cell` (`screen.ts:28-37`) has no GE field, and the canvas maps
every cell through page 0 (`drawlist.ts:150`). So GE alpha (`b0`) draws as cp037 `^`, and nothing
ever reaches the APL glyphs that Tasks 2-4 bake. This task stores the mark in core, sends it back
on reads, decodes it as text, and draws it from page 1. Tasks 11-13 consume it.

**What x3270 does (read from suite3270-4.5; every line below was opened).**

x3270 keeps the fact in the cell's `cs`, as the `CS_GE` bit (`include/globals.h:387`).
`ctlr_add(baddr, c, cs)` ASSIGNS `cs` on every write (`Common/ctlr.c:2741-2763`, the assignment
at :2760). So the question for each path is only "which `cs` does it pass?":

| path | x3270 | `cs` it leaves | ours after this task |
|---|---|---|---|
| GE order | `ctlr_add(buffer_addr, *cp, CS_GE)` ctlr.c:1738 | GE | `setChar(a, b, true)` |
| RA with GE | `if (ra_ge) ctlr_add(..., CS_GE)` ctlr.c:1661-1662 | GE | `setChar(a, fill, token.ge)` |
| RA without GE | `ctlr_add(..., 0)` ctlr.c:1666 (`default_cs` at :1664 is 0 for us) | none | `setChar` default |
| plain data | `ctlr_add(buffer_addr, add_c1, default_cs)` ctlr.c:2140 | none: `default_cs` is set only by SA character set (ctlr.c:1920-1932), which we drop (`saTypeImplemented`) | `setChar` default |
| SF / SFE | `START_FIELD`: `ctlr_add_fa(..., 0)` + `ctlr_add_cs(..., 0)` ctlr.c:1391-1394; SFE's `ctlr_add_cs(buffer_addr, efa_cs)` :1886 is CS_APL or CS_BASE, never GE | none | `setFieldAttribute` zeroes it |
| EW / EWA / Clear | `ctlr_clear` memsets `struct ea` ctlr.c:2705 | none | `clear()` zeroes it |
| EAU command | `ctlr_add(baddr, EBC_null, 0)` ctlr.c:1334; unformatted `ctlr_clear` | none | `eraseAllUnprotected` zeroes it |
| EUA order | `ctlr_add(buffer_addr, EBC_null, CS_BASE)` ctlr.c:1714 | none | `setChar(a, 0)` |
| PT nulling | `ctlr_add(..., EBC_null, 0)` + `ctlr_add_cs(..., 0)` ctlr.c:1555-1556 | none | `setChar(a, 0)` |
| typing, Dup, Field Mark | `ctlr_add(baddr, ebc, with_ge ? CS_GE : 0)` kybd.c:1376-1377 | none (we have no GE key) | `setChar` default |
| insert shift | `ins_prep` moves whole `struct ea` with `ctlr_wrapping_memmove` kybd.c:1114, :1134; "the character set ... is considered part of the characters" ctlr.c:2934-2936 | moved with the char | shift carries `ge` |
| Delete / Erase (backspace) | `do_delete` `ctlr_bcopy(..., 0)` kybd.c:2230-2236, then `ctlr_add(end, EBC_null, 0)` :2241. The last argument, `move_ea`, is 0, but `ctlr_bcopy` ignores it: it `memmove`s whole `struct ea` entries (ctlr.c:2942-2945; `/* XXX: What about move_ea? */` :2957) | moved; the end null has none | `moveCell` carries `ge`; end null plain |
| Erase EOF | `ctlr_add(baddr, EBC_null, ctlr_mutable_cs() ? 0 : ea_buf[baddr].cs)` kybd.c:3031, :3037; `ctlr_mutable_cs` is true only in character reply mode with a charset attribute (ctlr.c:3336-3339) | KEPT | null keeping `ge` |
| Erase Input | `ctlr_add(baddr, EBC_null, 0)` kybd.c:3097 | none | `eraseAllUnprotected` |

This codebase has no character reply mode (`rg -n -i "reply ?mode|SRM" packages/core/src` finds
nothing), so `ctlr_mutable_cs()` is always false for us, and Erase EOF keeps the mark. Read
Modified skips a GE null, and Read Buffer sends it as `GE 00`, both as in x3270. On screen we
draw a GE null blank, where x3270 draws a stipple (see **Drawing**: a declared difference).

Typed GE characters: x3270 makes a typed character GE only through the APL keymap or the GE key
(`KT_GE`, kybd.c:1874, :4477-4481) or a pasted APL character (`unicode_to_ebcdic_ge`,
kybd.c:1850). We implement neither (parity row `apl-mode` is `missing`). Our `type()` writes
`codePage.fromUnicode(char)` with no mark, which is x3270's `with_ge` false path. Nothing breaks.
A later APL-mode task would call `setChar(addr, ebc, true)` from the keyboard.

**Drawing.** `apl_display_char` draws GE byte `e` at `byte1 = 1, byte2 = ebc2cg0[e]`, i.e. CG
`0x100 | ebc2cg0[e]` (x3270/screen.c:1442-1446). The `case CS_BASE | CS_GE` draw (:2772-2777)
does the same. The cell's character and set reach that draw unless the cell is a SPACE (and not
reverse or underlined): the test at :3244-3247 is `(!visible_control || (u || c != EBC_null)) &&
((!u && c != EBC_space) || ...)`, with `c = sbp->ec` (:3129), so with `visible_control` off a
null PASSES it. Its `CS_GE` becomes `CS_APL` (:3277-3283), and a GE null is drawn at byte1 = 1,
byte2 = `ebc2cg0[00]` = 0, i.e. CG 0x100 (`u` is 0: `ctlr_add` zeroes `ucs4`, ctlr.c:2762).
`3270.bdf` has no glyph at 0x100 (measured: 143 of the 256 page-1 codes `0x100 | ebc2cg0[e]`
exist in it, and `e = 00` is not among them), and it declares `DEFAULT_CHAR 514` (3270.bdf:60),
a 50% checkerboard stipple (ENCODING 514, bitmap `aa80`/`5500`). The X server draws the default
character for a code the font lacks, so x3270 draws a STIPPLE at every GE null, and at every GE
byte whose page-1 code is missing. Because Erase EOF keeps `CS_GE` (kybd.c:3031), erasing a field
of APL characters in x3270 leaves a field of stipples.

This task decides the two cases differently, and the GE null is a DECLARED DIFFERENCE from x3270:
- A GE NULL draws as an ordinary null (blank). x3270's stipple there is an artefact of looking up
  a page-1 code for a byte that means "no character", not a designed marker: nothing in x3270
  chooses it, and the cell is empty to the host and to every text path. Showing stipples across
  an erased APL field would display a missing-glyph artefact as content.
- A GE byte that IS a character but whose page-1 code is missing (113 bytes including 00, all
  outside CP310's assigned set, e.g. `4a`, page-1 code 0x11b) draws code 514, the font's
  `DEFAULT_CHAR`, as x3270 shows. 514 is in every atlas (each has `3270`'s 431-code index, which
  includes 512-543; `dist/atlas-3270.json` index["514"] is 401, the same file Task 4 keeps
  byte-for-byte under its new name). This is not `column()`'s fallback,
  the solid box 0xdf, which is what page 0 uses for an unmapped byte because `ebc2cg0` maps those
  to 0xdf itself.

**THE CONTRACT WAS AMENDED FOR THIS (skeleton Interfaces and spec Amendment items 9-10 now say so).** The
first skeleton's Task 10b contract said a GE cell's glyph is `column(atlas, 0x100 | ebcdicToCg(raw.ebcdic))`.
That rule cannot be kept as written, for two reasons. First, the user decided on 2026-12-01 that a GE
null draws blank (spec Amendment item 10), and the rule draws page 1's CG 0x100 there. Second, for a
page-1 code the atlas lacks, `column()` falls back to the solid box 0xdf (`cg.ts:106-108`). x3270
shows 514, its X server's `DEFAULT_CHAR`, there. This task implements the following amended
contract, and Tasks 12-14 already rely on it:
- a non-null GE cell draws CG `0x100 | ebcdicToCg(byte)` if `atlas.index` has it, else
  `CG_DEFAULT_CHAR` (514);
- a GE null draws as a plain null;
- `CG_PAGE_1` (0x100) and `CG_DEFAULT_CHAR` (514) are exported from `cg.ts`.
Text has the same kind of exception. Spec item 9 says copy follows x3270's cut path, but an
untranslated GE byte copies as a SPACE (as s3270 and c3270 do; see **Text**), not as x3270's
private-use `UPRIV_GE_00 + byte`.

A GE space is page 1's 0x110, `apl_space`, which is blank, so it needs no rule. `cg.ts`'s
`EBC2CG` was compared mechanically with `ebc2cg0[256]` in `x3270/xtables.c:76`: 0 of 256 entries
differ.

**Reads.** x3270 sends a GE cell back behind a GE order, or the host reads a different character
from the one it wrote:
- Read Buffer: `if (ea_buf[baddr].cs & CS_GE) *obptr++ = ORDER_GE;` before the byte, for every
  non-attribute cell, nulls included (ctlr.c:1067-1072). It is reached in field reply mode
  because `insert_sa` returns at once outside character mode (ctlr.c:715-717).
- Read Modified, formatted: the same test inside `if (send_data && ea_buf[baddr].ec)`
  (ctlr.c:831, :844-849), so a GE null is suppressed like any null.
- Read Modified, unformatted: `if (ea_buf[baddr].cs & CS_GE)` (ctlr.c:921-924).

Our `buildReadBuffer` and `modifiedData` (`inbound.ts:93-131, 159-169`) send the byte alone today.
This task adds the GE order in all three places.

**Text (copy, TUI, goldens).** x3270's copy decodes a `CS_GE` cell with
`apl_to_unicode(ec, EUO_NONE)`, falling back to a private-use `UPRIV_GE_00 + ec`
(x3270/select.c:1562-1570). s3270's `Ascii()` passes the cell's `cs` to
`ebcdic_to_multibyte_fx` with `EUO_BLANK_UNDEF` (Common/task.c:2583-2586), which gives a space
for an untranslated byte. c3270's `display_ge` does the same (`c3270/screen.c:3131-3133`).
`apl_to_unicode` is `apl2uc[256]` (Common/unicode.c:297-330) plus a fallback for the underscored
alphabet `undera` (:892-897), which maps it to plain `'A' + index` (:924-931).

Our text has one source: `resolve()`'s `ResolvedCell.text` (`render.ts:459`). The TUI draws it
(`tui/src/render.ts:415`). Both copy paths copy it (`canvas/src/selection.ts:122` `extractText`,
used by the GUI, and by the gateway at `web/src/main.ts:489-490`). `Screen.rowText` is the second
source (`screen.ts:586-602`). The golden screens, the CLI's `Ascii()`-style output
(`cli/src/runner.ts:465-491`) and `transferStart.ts` read it. So one new module, `apl.ts`, holds
x3270's table, and both text paths decode a GE cell through it. An untranslated byte becomes a
SPACE, as in s3270 and c3270. x3270's private-use code is not copied, because only x3270's paste
turns it back into GE and we have no such paste.

**The TUI after this task** draws a GE cell as its `apl2uc` character (`⍺`, `┌`, `─`) with no
TUI code change, because it draws `resolve().text`. That is what c3270 does: `display_ge`
draws Unicode through `ebcdic_to_multibyte_x(ebc, CS_GE, ...)` (c3270/screen.c:3131-3140). It
first tries curses ACS line drawing (`apl_to_acs`, :3120-3127; only a `CURSES_WIDE` build gates
that on the `acs` resource, other builds always try it), and its Unicode path honours
`ascii_box_draw` (`EUO_ASCII_BOX`, :3132-3134). Both change how box characters are encoded on the
terminal, not which characters a GE cell means, so neither is modelled.
Today's TUI, which draws cp037's character for the byte (`^` for alpha), is the wrong one.
Every `apl2uc` target is in the BMP and is one UTF-16 unit, so the TUI's one-cell-per-`text`
model holds.

**Unchanged, checked.**
- No existing fixture contains a GE order. Each of the four traces in
  `packages/fixtures/traces/` was replayed with a counter in `execute.js`'s `ge` and `ra`
  cases: 0 GE, 0 RA-with-GE in every trace. So none of the four golden screens
  (`packages/fixtures/screens/*.txt`, read by `core/test/golden.test.ts`) changes. Neither do the
  GUI PNG goldens (they replay `synthetic-ispf-like.trace`) or the browser shots.
- The OIA is drawn from OIA text through `cp037` (`drawlist.ts` `oiaCells`), and the keypad is
  HTML controls. Neither reads `Cell`, so neither changes.
- No snapshot crosses IPC or the gateway socket: the GUI (`gui/src/main.ts:1605-1610`) and the
  gateway (`web/src/main.ts:489-490`, `:643`) both build draw lists and text in the main
  process. The new field is a boolean, so a structured clone keeps it anyway; a test pins that.
- One script-visible output changes, intentionally: the CLI's `ScreenJson` action serialises
  `snap.cells` raw (`cli/src/runner.ts:494-509`), so a GE cell now prints as
  `{"kind":"char","ebcdic":176,"ge":true}`. A non-GE cell prints as before (the field is absent,
  not `false`). No fixture or test has a GE cell, so no test changes.
- No existing test changes. The full suite was run in a scratch copy with this task applied:
  every test passed except five tests in six files that read files the copy lacked
  (`LICENSE`, `.github/`, `docs/parity/`). Those are copy artefacts, not regressions.
  `execute.test.ts`'s `GE writes its character like data` and `RA with a GE before the fill ...`
  assert `.ebcdic` only, and still pass.
- `npm run typecheck` exits 0 with this task applied.

**What this means for later tasks (ALREADY reflected in Tasks 11-13's text; listed so an executor can check, not edit).**
- Task 11's golden `synthetic-apl-glyphs.txt`: rows 3-5 now read `┌────────┐`, `│ ⍺⍴⍳⍵∊⎕ │`
  and `└────────┘` (they were `EssssssssN`, `e ^·¥©£° e`, `DssssssssM`). The sha256 of the
  regenerated golden is `0e023d30e0bf10f332831e8925fbbeaaecad1989b9071b55b262f0b94ec1068a`. This
  was measured by running Task 11's generator and `make-golden.mjs` with this task applied; the
  trace's own sha256 is unchanged, `89ac1406...`. Task 11's Step 7 Python must decode the twelve
  GE bytes through CP310, using a dict from `apl2uc`
  (`b0 ⍺, b3 ⍴, b2 ⍳, b4 ⍵, b1 ∊, 90 ⎕, c5 ┌, d5 ┐, c4 └, d4 ┘, a2 ─, 85 │`), not cp037.
- Tasks 12-13: the APL rows of `synthetic-apl-glyphs.trace` now draw page-1 codes, so the per-font
  goldens exercise `fillGlyph`.

**Not done, and why.**
- SA and SFE character set `F1` (APL): x3270 sets `default_cs = CS_APL` (ctlr.c:1926) or a field's
  `cs` (:1863), and those cells also draw from page 1. We drop the character-set type
  (`saTypeImplemented`, `execute.ts:73`). That is a separate gap and needs its own row.
- Paste of APL characters as GE (x3270 `unicode_to_ebcdic_ge`, kybd.c:1850), and the GE key.
  Both belong to the `apl-mode` row.
- The insert and delete shifts carry the GE mark but not fg/bg/gr. x3270 moves all of
  `struct ea`. That is pre-existing: `shiftRight`/`deleteChar` never moved extended attributes.
  This task does not widen it.

**Depends on:** Task 4 (`readAtlas(name, dir)`, used by the new canvas test). Nothing else: no
earlier task touches `screen.ts`, `execute.ts`, `keyboard.ts`, `inbound.ts`, `render.ts`,
`core/src/index.ts`, `drawlist.ts` or `cg.ts` (checked against the Task 1-10 drafts).

**Files** (line numbers read at `37b3d22`; re-read before editing):
- Create: `packages/core/src/apl.ts`. x3270's CP310 to Unicode table and `geToUnicode`.
- Modify: `packages/core/src/index.ts`. Line 7, after `export * from './codepage.js';`.
- Modify: `packages/core/src/screen.ts`. Import (line 2), `Cell` (28-37), the `grs` field (172),
  `allocate` (204-209), `cellAt` (312-315), `setChar` (342-356), `setFieldAttribute` (369-380),
  `clear` (478-491), `eraseAllUnprotected` (519-522), `rowText` (598-599).
- Modify: `packages/core/src/stream/execute.ts`. `case 'ge'` (504-508) and `case 'ra'` (515-525).
- Modify: `packages/core/src/keyboard.ts`. `shiftRight`'s loop (329-334), `eraseEOF` (436-460),
  `deleteChar` (525-554).
- Modify: `packages/core/src/inbound.ts`. `modifiedData` (93-99, 106-115) and `buildReadBuffer`
  (154-169).
- Modify: `packages/core/src/render.ts`. Imports (line 69) and `text:` (line 459).
- Modify: `packages/canvas/src/cg.ts`. After `CG_BOXSOLID` (lines 80-81).
- Modify: `packages/canvas/src/drawlist.ts`. Import (line 51), a new `glyphFor` before
  `drawList`, and the `glyph:` line (150).
- Test (create): `packages/core/test/ge.test.ts`. 27 tests.
- Test (create): `packages/canvas/test/drawlistGe.test.ts`. 7 tests.

- [ ] **Step 1: Write the core test file**

Create `packages/core/test/ge.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { Screen } from '../src/screen.js';
import { Keyboard } from '../src/keyboard.js';
import { Oia } from '../src/oia.js';
import { parseRecord } from '../src/stream/parse.js';
import { execute } from '../src/stream/execute.js';
import { buildReadBuffer, buildReadModified } from '../src/inbound.js';
import { resolve } from '../src/render.js';
import { geToUnicode } from '../src/apl.js';
import { bracket } from '../src/codepage.js';
import { SnaCmd, Order, FA, AID, XA_3270 } from '../src/constants.js';

/**
 * GE cells (plan Task 10b, spec Amendment item 9). x3270 keeps a Graphic Escape character as its
 * byte plus the CS_GE bit of the cell's `cs`; we keep it as the byte plus `Cell.ge`. Each test
 * names the x3270 line it mirrors. Every expected value is hand-worked: the bytes from the 3270
 * data stream, the text from x3270's `apl2uc` (Common/unicode.c:297-330).
 */

/** Parse and execute one record against a screen. */
function run(s: Screen, ...bytes: number[]): void {
  execute(s, parseRecord(Uint8Array.from(bytes)));
}

/** A 12-bit buffer address for SBA/RA/EUA, valid below 4096. */
function addr(a: number): [number, number] {
  return [0xc0 | (a >> 6), 0xc0 | (a & 0x3f)];
}

/** Unprotected field at 0 (data 1-9), protected field at 10. */
function twoFields(): Screen {
  const s = new Screen();
  s.setFieldAttribute(0, 0x00);
  s.setFieldAttribute(10, FA.PROTECT);
  s.cursor = 1;
  return s;
}

const kb = (s: Screen) => new Keyboard(s, new Oia());

describe('the host marks GE cells', () => {
  it('the GE order marks its own cell and no other (ctlr.c:1738)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0, 0xc1);
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0xc1 });
  });

  it('RA with a GE fill marks every cell it fills (ctlr.c:1661-1662)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.RA, ...addr(5), Order.GE, 0xa2);
    for (let a = 0; a < 5; a++) expect(s.cellAt(a), `cell ${a}`).toEqual({ kind: 'char', ebcdic: 0xa2, ge: true });
    expect(s.cellAt(5)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('RA without GE clears the marks it overwrites (ctlr.c:1666)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.RA, ...addr(5), Order.GE, 0xa2);
    run(s, SnaCmd.W, 0x00, Order.RA, ...addr(5), 0x5c);
    for (let a = 0; a < 5; a++) expect(s.cellAt(a), `cell ${a}`).toEqual({ kind: 'char', ebcdic: 0x5c });
  });

  it('plain data over a GE cell clears its mark (ctlr.c:2140, default_cs 0)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0);
    run(s, SnaCmd.W, 0x00, Order.SBA, ...addr(0), 0xc1);
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0xc1 });
  });
});

describe('every path that replaces or erases the character clears the mark', () => {
  it('SF over a GE cell (START_FIELD, ctlr.c:1391-1394)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0);
    run(s, SnaCmd.W, 0x00, Order.SBA, ...addr(0), Order.SF, 0x00);
    expect(s.isFieldAttribute(0)).toBe(true);
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('SFE over a GE cell (ctlr.c:1883-1886)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0);
    run(s, SnaCmd.W, 0x00, Order.SBA, ...addr(0), Order.SFE, 1, XA_3270, 0x00);
    expect(s.isFieldAttribute(0)).toBe(true);
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('Erase/Write (ctlr_clear zeroes the whole struct ea, ctlr.c:2705)', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0);
    run(s, SnaCmd.EW, 0x00);
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('the Erase All Unprotected command (ctlr.c:1334)', () => {
    const s = twoFields();
    s.setChar(1, 0xb0, true);
    run(s, SnaCmd.EAU);
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('the EUA order (ctlr.c:1714)', () => {
    const s = twoFields();
    s.setChar(1, 0xb0, true);
    run(s, SnaCmd.W, 0x00, Order.SBA, ...addr(1), Order.EUA, ...addr(10));
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('a nulling PT (ctlr.c:1555-1556)', () => {
    const s = twoFields();
    s.setChar(3, 0xb0, true);
    // Data at 1, so the PT that follows nulls the rest of the field, 3 included.
    run(s, SnaCmd.W, 0x00, Order.SBA, ...addr(1), 0xc1, Order.PT);
    expect(s.cellAt(3)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('typing over a GE cell (key_Character, kybd.c:1376-1377, with_ge false)', () => {
    const s = twoFields();
    s.setChar(1, 0xb0, true);
    kb(s).type('A');
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0xc1 });
  });

  it('Dup over a GE cell (a typed character, kybd.c:1376-1377)', () => {
    const s = twoFields();
    s.setChar(1, 0xb0, true);
    kb(s).dup();
    expect(s.cellAt(1).ge).toBeUndefined();
    expect(s.cellAt(1).ebcdic).toBe(0x1c);
  });

  it('Erase Input (kybd.c:3097)', () => {
    const s = twoFields();
    s.setChar(1, 0xb0, true);
    kb(s).eraseInput();
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('the null a delete leaves at the end of the field (kybd.c:2241)', () => {
    const s = twoFields();
    s.setChar(9, 0xb0, true);   // the field's last data cell
    s.cursor = 9;
    kb(s).deleteChar();
    expect(s.cellAt(9)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });
});

describe('paths that move or keep a character keep its mark', () => {
  it('an insert shifts the mark with its character (ins_prep, kybd.c:1134)', () => {
    const s = twoFields();
    s.setChar(1, 0xc1);
    s.setChar(2, 0xb0, true);
    const k = kb(s);
    k.setInsertMode(true);
    k.type('B');
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0xc2 });
    expect(s.cellAt(2)).toEqual({ kind: 'char', ebcdic: 0xc1 });
    expect(s.cellAt(3)).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
  });

  it('a delete shifts the mark with its character (do_delete, kybd.c:2230)', () => {
    const s = twoFields();
    s.setChar(1, 0xc1);
    s.setChar(2, 0xb0, true);
    s.setChar(3, 0xc3);
    kb(s).deleteChar();
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
    expect(s.cellAt(2)).toEqual({ kind: 'char', ebcdic: 0xc3 });
    expect(s.cellAt(3)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('a delete on an unformatted screen shifts the mark too', () => {
    const s = new Screen();
    s.setChar(0, 0xc1);
    s.setChar(1, 0xb0, true);
    kb(s).deleteChar();
    expect(s.cellAt(0)).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0x00 });
  });

  it('Erase EOF nulls the character and KEEPS the mark (kybd.c:3031, ctlr_mutable_cs false)', () => {
    const s = twoFields();
    s.setChar(1, 0xc1);
    s.setChar(2, 0xb0, true);
    kb(s).eraseEOF();
    expect(s.cellAt(1)).toEqual({ kind: 'char', ebcdic: 0x00 });
    expect(s.cellAt(2)).toEqual({ kind: 'char', ebcdic: 0x00, ge: true });
  });
});

describe('the snapshot carries the mark', () => {
  it('on the GE cell only, frozen, and through a structured clone', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0, 0xb0);
    const snap = s.snapshot();
    expect(snap.cells[0]).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
    expect('ge' in snap.cells[1]!).toBe(false);
    expect(Object.isFrozen(snap.cells[0])).toBe(true);
    // The GUI's renderer and the gateway never receive a snapshot today, but `ScreenSnapshot`
    // documents that one crosses IPC; a boolean survives the clone.
    expect(structuredClone(snap).cells[0]).toEqual({ kind: 'char', ebcdic: 0xb0, ge: true });
  });
});

describe('a GE cell is APL text', () => {
  it('geToUnicode follows apl2uc, with the underscored letters folded to plain ones', () => {
    expect(geToUnicode(0xb0)).toBe('⍺');   // alpha
    expect(geToUnicode(0xb3)).toBe('⍴');   // rho
    expect(geToUnicode(0xc5)).toBe('┌');   // upper-left corner
    expect(geToUnicode(0xa2)).toBe('─');   // horizontal bar
    expect(geToUnicode(0x85)).toBe('│');   // vertical bar
    expect(geToUnicode(0x41)).toBe('A');        // underscored A, apl_to_unicode's undera fold
    expect(geToUnicode(0x69)).toBe('Z');        // the fold's last letter
    expect(geToUnicode(0x40)).toBe(' ');
    expect(geToUnicode(0x4a)).toBe(' ');        // no translation: a space, as s3270's Ascii()
    expect(geToUnicode(0x00)).toBe(' ');
    // 114 apl2uc entries plus the 26 folded letters, less 0x40, whose translation IS a space.
    const translated = Array.from({ length: 256 }, (_, b) => geToUnicode(b)).filter((t) => t !== ' ');
    expect(translated).toHaveLength(139);
  });

  it('rowText decodes a GE cell as APL and a plain cell with the same byte as the code page', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0, Order.GE, 0xb3, 0xb0);
    expect(s.rowText(1).slice(0, 3)).toBe('⍺⍴^');
  });

  it('resolve() gives the same text, which is what the TUI draws and copy copies', () => {
    const s = new Screen();
    run(s, SnaCmd.W, 0x00, Order.GE, 0xb0, Order.GE, 0xb3, 0xb0);
    expect(resolve(s.snapshot()).slice(0, 3).map((c) => c.text)).toEqual(['⍺', '⍴', '^']);
  });

  it('ignores the session code page for a GE cell', () => {
    const s = new Screen({ codePage: bracket });
    s.setChar(0, 0xb0, true);
    expect(s.rowText(1)[0]).toBe('⍺');
    expect(resolve(s.snapshot())[0]!.text).toBe('⍺');
  });
});

describe('reads send a GE cell back behind a GE order', () => {
  it('Read Buffer (ctlr.c:1067-1072)', () => {
    const s = new Screen();
    s.setChar(0, 0xb0, true);
    s.setChar(1, 0xb0);
    s.cursor = 0;
    const out = Array.from(buildReadBuffer(s, AID.ENTER));
    // AID, cursor 0, then GE b0, plain b0, and the first of the nulls.
    expect(out.slice(0, 7)).toEqual([0x7d, 0x40, 0x40, 0x08, 0xb0, 0xb0, 0x00]);
    expect(out).toHaveLength(3 + 1920 + 1);
  });

  it('Read Buffer sends a GE null as GE 00: x3270 tests the mark, not the byte', () => {
    const s = new Screen();
    s.setChar(0, 0x00, true);
    s.cursor = 0;
    const out = Array.from(buildReadBuffer(s, AID.ENTER));
    expect(out.slice(0, 6)).toEqual([0x7d, 0x40, 0x40, 0x08, 0x00, 0x00]);
    expect(out).toHaveLength(3 + 1920 + 1);
  });

  it('Read Modified, formatted (ctlr.c:844-849): a GE null is suppressed with the other nulls', () => {
    const s = new Screen();
    s.setFieldAttribute(0, 0x00);
    s.setChar(1, 0xb0, true);
    s.setChar(2, 0xc1);
    s.setChar(3, 0x00, true);
    s.setMDT(0);
    s.cursor = 4;
    // AID, cursor 4 (40 c4), SBA 1 (11 40 c1), GE b0, c1.
    expect(Array.from(buildReadModified(s, AID.ENTER, false)))
      .toEqual([0x7d, 0x40, 0xc4, 0x11, 0x40, 0xc1, 0x08, 0xb0, 0xc1]);
  });

  it('Read Modified, unformatted (ctlr.c:921-924)', () => {
    const s = new Screen();
    s.setChar(5, 0xb0, true);
    s.setChar(6, 0xc1);
    s.cursor = 0;
    expect(Array.from(buildReadModified(s, AID.ENTER, false)))
      .toEqual([0x7d, 0x40, 0x40, 0x08, 0xb0, 0xc1]);
  });
});
```

The expected bytes are hand-worked. `encodeAddress(a)` on a 1920-cell buffer is
`[ADDRESS_CODE_TABLE[a >> 6], ADDRESS_CODE_TABLE[a & 0x3f]]`, and the table starts `40 c1 c2 c3 c4`.
So cursor 0 is `40 40`, address 1 is `40 c1`, and address 4 is `40 c4`. `AID.ENTER` is `7d`
(`constants.ts:580`), SBA is `11` and GE is `08`. Read Buffer of an unformatted 1920-cell screen
with one GE cell is 3 heading bytes, 1920 cells and one extra GE byte. Dup stores EBCDIC DUP `1c`.

- [ ] **Step 2: Create `apl.ts`, run the core test, watch 14 fail**

Create `packages/core/src/apl.ts` with exactly this content. Copy it; do not retype the table,
because one wrong value would pass every test except the one byte it breaks:

```ts
/**
 * Graphic Escape characters as text: x3270's CP310 (APL) to Unicode table.
 *
 * A cell the host wrote behind a Graphic Escape (the `GE` order, or `RA` with a GE fill) holds a
 * byte from the APL/text character set, not from the session's code page: GE `b0` is APL alpha,
 * where cp037 `b0` is `^`. `Screen` marks such a cell (`Cell.ge`), and every place that turns a
 * cell into TEXT -- `resolve()` for the TUI and for copy, `Screen.rowText` for the golden screens
 * and the CLI's `Ascii()` -- decodes a marked cell through this table instead of the code page.
 *
 * ## PROVENANCE
 *
 * Generated mechanically from `apl2uc[256]` in x3270 4.5's `Common/unicode.c:297-330`, with
 * `apl_to_unicode`'s fallback folded in: a byte `apl2uc` leaves at zero that is in its `undera`
 * list (`Common/unicode.c:892-897`, the underscored alphabet `41-49 51-59 62-69`) becomes the
 * plain letter `'A' + index` (`:924-931`, flags without `EUO_APL_CIRCLED`). 114 entries come from
 * `apl2uc`, 26 from the fold, 140 in all.
 *
 * ## WHAT A ZERO MEANS
 *
 * No translation. `geToUnicode` returns a SPACE for it, which is what s3270's `Ascii()`
 * (`Common/task.c:2583-2586`, `EUO_BLANK_UNDEF`) and c3270's `display_ge`
 * (`c3270/screen.c:3131-3133`, `EUO_BLANK_UNDEF`) produce. x3270's own copy path instead
 * returns a private-use code, `UPRIV_GE_00 + byte` (`x3270/select.c:1562-1568`), which only
 * x3270's paste understands; we have no such paste, so a space is the honest text.
 */
const APL_TO_UNICODE: readonly number[] = Object.freeze([
  /* 00 */ 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 08 */ 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 10 */ 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 18 */ 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 20 */ 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 28 */ 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 30 */ 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 38 */ 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 40 */ 0x0020, 0x0041, 0x0042, 0x0043, 0x0044, 0x0045, 0x0046, 0x0047,
  /* 48 */ 0x0048, 0x0049, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 50 */ 0x0000, 0x004a, 0x004b, 0x004c, 0x004d, 0x004e, 0x004f, 0x0050,
  /* 58 */ 0x0051, 0x0052, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 60 */ 0x0000, 0x0000, 0x0053, 0x0054, 0x0055, 0x0056, 0x0057, 0x0058,
  /* 68 */ 0x0059, 0x005a, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 70 */ 0x22c4, 0x2227, 0x00a8, 0x233b, 0x2378, 0x2377, 0x22a2, 0x22a3,
  /* 78 */ 0x2228, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000, 0x0000,
  /* 80 */ 0x223c, 0x0000, 0x0000, 0x23b8, 0x23b9, 0x2502, 0x0000, 0x0000,
  /* 88 */ 0x0000, 0x0000, 0x2191, 0x2193, 0x2264, 0x2308, 0x230a, 0x2192,
  /* 90 */ 0x2395, 0x258c, 0x2590, 0x2580, 0x2584, 0x25a0, 0x0000, 0x0000,
  /* 98 */ 0x0000, 0x0000, 0x2283, 0x2282, 0x00a4, 0x25cb, 0x00b1, 0x2190,
  /* a0 */ 0x00af, 0x00b0, 0x2500, 0x2022, 0x0000, 0x0000, 0x0000, 0x0000,
  /* a8 */ 0x0000, 0x0000, 0x2229, 0x222a, 0x22a5, 0x005b, 0x2265, 0x2218,
  /* b0 */ 0x237a, 0x220a, 0x2373, 0x2374, 0x2375, 0x0000, 0x00d7, 0x005c,
  /* b8 */ 0x00f7, 0x0000, 0x2207, 0x2206, 0x22a4, 0x005d, 0x2260, 0x2223,
  /* c0 */ 0x007b, 0x207c, 0x002b, 0x220e, 0x2514, 0x250c, 0x251c, 0x2534,
  /* c8 */ 0x00a7, 0x0000, 0x2372, 0x2371, 0x2337, 0x233d, 0x2342, 0x2349,
  /* d0 */ 0x007d, 0x207e, 0x002d, 0x253c, 0x2518, 0x2510, 0x2524, 0x252c,
  /* d8 */ 0x00b6, 0x0000, 0x2336, 0x0021, 0x2352, 0x234b, 0x235e, 0x235d,
  /* e0 */ 0x2261, 0x2081, 0x0282, 0x0283, 0x2364, 0x2365, 0x236a, 0x20ac,
  /* e8 */ 0x0000, 0x0000, 0x233f, 0x2340, 0x2235, 0x2296, 0x2339, 0x2355,
  /* f0 */ 0x2070, 0x00b9, 0x00b2, 0x00b3, 0x2074, 0x2075, 0x2076, 0x2077,
  /* f8 */ 0x2078, 0x2079, 0x0000, 0x236b, 0x2359, 0x235f, 0x234e, 0x0000,
]);

/** One GE byte as text. A null and any byte with no translation are a space. */
export function geToUnicode(byte: number): string {
  const u = APL_TO_UNICODE[byte & 0xff] ?? 0;
  return u === 0 ? ' ' : String.fromCodePoint(u);
}
```

(The table was produced from `Common/unicode.c` by extracting `apl2uc[256]` and folding `undera`.
It has 140 non-zero entries: 114 from `apl2uc` and 26 folded letters.)

Run: `npm test -- packages/core/test/ge.test.ts`

Expected: `14 failed | 13 passed`. Core tests import `src/`, so no build is needed, and vitest
does not typecheck, so the third `setChar` argument runs. The 14 that fail:
`the GE order marks its own cell and no other`, `RA with a GE fill marks every cell it fills`, the
four in `paths that move or keep a character keep its mark`, the snapshot test, `rowText decodes
...`, `resolve() gives the same text ...`, `ignores the session code page for a GE cell`, and the
four in `reads send a GE cell back behind a GE order`. The first fails with
`expected { kind: 'char', ebcdic: 176 } to deeply equal { kind: 'char', ebcdic: 176, ge: true }`.
The 13 that pass are the `geToUnicode` test and the twelve clearing-path tests. Those pass now
only because nothing is marked yet. Controls 3-6 below are what prove them.

- [ ] **Step 3: `index.ts` exports the module**

In `packages/core/src/index.ts`, find:

```ts
export * from './codepage.js';
```

Replace with:

```ts
export * from './codepage.js';
export * from './apl.js';
```

- [ ] **Step 4: `screen.ts`: the mark, its storage, and every clearing path**

In `packages/core/src/screen.ts`, make these replacements, each anchor quoted from the file.

(a) Find:

```ts
import { DEFAULT_CODE_PAGE, type CodePage } from './codepage.js';
```

Replace with:

```ts
import { DEFAULT_CODE_PAGE, type CodePage } from './codepage.js';
import { geToUnicode } from './apl.js';
```

(b) Find:

```ts
  /** Highlighting value (`XAH.*`). Absent means unspecified. */
  gr?: number;
};
```

Replace with:

```ts
  /** Highlighting value (`XAH.*`). Absent means unspecified. */
  gr?: number;
  /**
   * The host wrote this character behind a Graphic Escape: the `GE` order, or `RA` with a GE
   * fill. `ebcdic` is then a byte of the APL/text set (CP310), drawn from the font's page 1 and
   * decoded by `geToUnicode`, never by the session's code page. ABSENT, not `false`, on every
   * other cell, so a snapshot of a screen with no GE is unchanged. x3270 keeps the same fact
   * as the `CS_GE` bit of `struct ea`'s `cs` (include/globals.h:387).
   */
  ge?: true;
};
```

(c) Find:

```ts
  private grs = new Uint8Array(0);
  private readonly codePage: CodePage;
```

Replace with:

```ts
  private grs = new Uint8Array(0);
  /**
   * 1 where the cell's character came behind a Graphic Escape (`Cell.ge`), 0 elsewhere. Parallel
   * to `chars`. Every write ASSIGNS it, as x3270's `ctlr_add(baddr, c, cs)` assigns `cs`
   * (Common/ctlr.c:2741-2763): `setChar` takes it as an argument, and the attribute and clearing
   * paths zero it.
   */
  private ges = new Uint8Array(0);
  private readonly codePage: CodePage;
```

(d) Find (in `allocate`):

```ts
    this.grs = new Uint8Array(this.size);
    this.cursor = 0;
  }
```

Replace with:

```ts
    this.grs = new Uint8Array(this.size);
    this.ges = new Uint8Array(this.size);
    this.cursor = 0;
  }
```

(e) Find (in `cellAt`):

```ts
    if (this.grs[addr]! !== 0) cell.gr = this.grs[addr]!;
    return cell;
```

Replace with:

```ts
    if (this.grs[addr]! !== 0) cell.gr = this.grs[addr]!;
    if (this.ges[addr]! !== 0) cell.ge = true;
    return cell;
```

`snapshot()` builds every cell through `cellAt` (`screen.ts:624-626`), so the snapshot carries the
mark with no edit there. `ScreenSnapshot.cells` is `readonly Readonly<Cell>[]`, so the type follows.

(f) Find:

```ts
   * discard them a moment later.
   */
  setChar(addr: number, ebcdic: number): void {
    this.check(addr);
    this.chars[addr] = ebcdic & 0xff;
    this.attrs[addr] = NOT_ATTR;
  }
```

Replace with:

```ts
   * discard them a moment later.
   *
   * The GE mark IS assigned, every time: `ge` true marks the cell as a Graphic
   * Escape character, and the default clears it. That is x3270's `ctlr_add`,
   * whose `cs` argument always replaces the cell's (Common/ctlr.c:2760). The GE
   * order and RA with GE pass `CS_GE` (:1738, :1662). Plain data passes
   * `default_cs` (:2140), always 0 here because the SA character-set type is
   * dropped. EUA, PT, typing and the null a delete leaves at the field's end
   * pass 0 or CS_BASE (:1714, :1555, kybd.c:1376-1377, kybd.c:2241). A caller
   * that must KEEP a cell's mark (the insert and delete shifts, EraseEOF) passes
   * `cellAt(a).ge === true`.
   */
  setChar(addr: number, ebcdic: number, ge = false): void {
    this.check(addr);
    this.chars[addr] = ebcdic & 0xff;
    this.attrs[addr] = NOT_ATTR;
    this.ges[addr] = ge ? 1 : 0;
  }
```

Every other `setChar` caller keeps its two-argument call and so clears the mark. That is right
for each: the EUA and PT nulls in `execute.ts`, plain data, typing and Dup/Field Mark in
`keyboard.ts`, and the IND$FILE frame writes in `ft/frames.ts` and `ft/transfer.ts`, which are
the client's own data, never GE.

(g) Find (in `setFieldAttribute`):

```ts
    // An attribute position displays as a blank and holds no character.
    this.chars[addr] = 0x00;
```

Replace with:

```ts
    // An attribute position displays as a blank and holds no character.
    this.chars[addr] = 0x00;
    // Nor a GE mark: x3270's START_FIELD stores the attribute through
    // `ctlr_add_fa(buffer_addr, fa, 0)` and then `ctlr_add_cs(buffer_addr, 0)`
    // (Common/ctlr.c:1391-1394), and SFE's own `ctlr_add_cs` (:1886) can only
    // set a field character set, never CS_GE.
    this.ges[addr] = 0;
```

(h) Find (in `clear`):

```ts
    this.grs.fill(0);
    this.cursor = 0;
  }
```

Replace with:

```ts
    this.grs.fill(0);
    // x3270's `ctlr_clear` zeroes the whole `struct ea`, `cs` included
    // (Common/ctlr.c:2705).
    this.ges.fill(0);
    this.cursor = 0;
  }
```

(i) Find (in `eraseAllUnprotected`):

```ts
        this.grs[a] = 0;
        a = this.inc(a);
      }
      this.attrs[f.attrAddr] = f.attr & ~FA.MODIFY;
```

Replace with:

```ts
        this.grs[a] = 0;
        // x3270 nulls each cell with `ctlr_add(baddr, EBC_null, 0)`
        // (Common/ctlr.c:1334), which clears the GE mark with the character.
        this.ges[a] = 0;
        a = this.inc(a);
      }
      this.attrs[f.attrAddr] = f.attr & ~FA.MODIFY;
```

(j) Find (in `rowText`):

```ts
      const b = this.chars[addr]!;
      out += b === 0x00 ? ' ' : this.codePage.toUnicode(b);
```

Replace with:

```ts
      const b = this.chars[addr]!;
      // A GE cell is decoded as APL, not through the code page, as s3270's
      // `Ascii()` does (it passes the cell's `cs`, Common/task.c:2583-2586).
      out += b === 0x00 ? ' ' : this.ges[addr]! !== 0 ? geToUnicode(b) : this.codePage.toUnicode(b);
```

- [ ] **Step 5: `execute.ts`: GE and RA-with-GE set the mark**

In `packages/core/src/stream/execute.ts`, find:

```ts
    case 'ge':
      // Stage 1 has no loadable character sets, so a graphic-escaped character
      // is stored as an ordinary byte. When Programmed Symbol Sets land, this
      // is where the cell becomes {kind:'ps',...} instead.
      screen.setChar(addr, token.ebcdic);
```

Replace with:

```ts
    case 'ge':
      // A graphic-escaped character is the byte plus the cell's GE mark, which
      // is how x3270 stores it: `ctlr_add(buffer_addr, *cp, CS_GE)`
      // (Common/ctlr.c:1738). The mark is what draws it from the font's page 1
      // and decodes it as APL text; see `Cell.ge`. (Programmed Symbol Sets,
      // when they land, are a different thing: a loaded set, `{kind:'ps',...}`.)
      screen.setChar(addr, token.ebcdic, true);
```

Then find:

```ts
      // do-while: stop === addr fills the whole buffer, matching x3270.
      // token.ge is deliberately carried and not acted on here: stage 1 has no
      // loadable character sets, so a graphic-escaped fill is stored as the
      // ordinary byte it is. Programmed Symbol Sets (planned -- README
      // *Staging*) is where the cell would become {kind:'ps',...} instead,
      // and the flag exists so that change stays local to this case.
      let a = addr;
      do {
        screen.setChar(a, token.fill);
```

Replace with:

```ts
      // do-while: stop === addr fills the whole buffer, matching x3270.
      // A GE fill marks every filled cell, as x3270's
      // `if (ra_ge) ctlr_add(buffer_addr, add_c1, CS_GE)` does inside its own
      // loop (Common/ctlr.c:1661-1662); a plain fill clears the mark (:1666).
      let a = addr;
      do {
        screen.setChar(a, token.fill, token.ge);
```

(`token.ge` is `boolean` on the `ra` token, `parse.ts`; `parse.test.ts:106-111` pins both values.)

- [ ] **Step 6: `keyboard.ts`: the shifts carry the mark, Erase EOF keeps it**

In `packages/core/src/keyboard.ts`, find (in `shiftRight`):

```ts
    let a = firstNull;
    while (a !== from) {
      const prev = s.dec(a);
      s.setChar(a, s.cellAt(prev).ebcdic);
      a = prev;
    }
    return true;
```

Replace with:

```ts
    let a = firstNull;
    while (a !== from) {
      const prev = s.dec(a);
      // The GE mark travels with its character: `ins_prep` shifts whole
      // `struct ea` entries with `ctlr_wrapping_memmove` (kybd.c:1114, :1134),
      // `cs` included (ctlr.c:2934-2936, "the character set ... is considered
      // part of the characters here").
      const moved = s.cellAt(prev);
      s.setChar(a, moved.ebcdic, moved.ge === true);
      a = prev;
    }
    return true;
```

Find (in `eraseEOF`):

```ts
    const f = s.fieldAt(s.cursor);
    if (f === null) {
      let a = s.cursor;
      do {
        s.setChar(a, 0x00);
        a = s.inc(a);
      } while (a !== 0);
      return;
    }
    if (f.protected) {
      this.oia.inhibit(KeyboardState.ProtectedField);
      return;
    }
    let a = s.cursor;
    while (!s.isFieldAttribute(a)) {
      s.setChar(a, 0x00);
      a = s.inc(a);
```

Replace with:

```ts
    const f = s.fieldAt(s.cursor);
    // KEEPS each cell's GE mark while it nulls the character. x3270 nulls with
    // `ctlr_add(baddr, EBC_null, ctlr_mutable_cs() ? 0 : ea_buf[baddr].cs)`
    // (kybd.c:3031, :3037), and `ctlr_mutable_cs()` is true only in character
    // reply mode with a character-set attribute (ctlr.c:3336-3339), which this
    // codebase never enters. Read Modified skips a GE null and Read Buffer sends
    // it as `GE 00`, as x3270's do. The canvas draws it blank (drawlist.ts
    // glyphFor: x3270 draws a stipple there, a declared difference).
    const nullKeepingGe = (a: number): void => s.setChar(a, 0x00, s.cellAt(a).ge === true);
    if (f === null) {
      let a = s.cursor;
      do {
        nullKeepingGe(a);
        a = s.inc(a);
      } while (a !== 0);
      return;
    }
    if (f.protected) {
      this.oia.inhibit(KeyboardState.ProtectedField);
      return;
    }
    let a = s.cursor;
    while (!s.isFieldAttribute(a)) {
      nullKeepingGe(a);
      a = s.inc(a);
```

Find (in `deleteChar`, the unformatted arm):

```ts
      while (a !== end) {
        const next = s.inc(a);
        s.setChar(a, s.cellAt(next).ebcdic);
        a = next;
      }
      s.setChar(end, 0x00);
      return;
```

Replace with:

```ts
      while (a !== end) {
        const next = s.inc(a);
        this.moveCell(next, a);
        a = next;
      }
      s.setChar(end, 0x00);
      return;
```

Find (the formatted arm and the end of `deleteChar`):

```ts
      if (s.isFieldAttribute(next) || next === f.attrAddr) {
        s.setChar(a, 0x00);
        break;
      }
      s.setChar(a, s.cellAt(next).ebcdic);
      a = next;
    }
    s.setMDT(f.attrAddr);
  }
```

Replace with:

```ts
      if (s.isFieldAttribute(next) || next === f.attrAddr) {
        s.setChar(a, 0x00);
        break;
      }
      this.moveCell(next, a);
      a = next;
    }
    s.setMDT(f.attrAddr);
  }

  /**
   * Copy one cell's character to another, GE mark included: `do_delete` shifts
   * whole `struct ea` entries with `ctlr_bcopy` (kybd.c:2230-2236), `cs` and all.
   * It passes `move_ea` = 0, but `ctlr_bcopy` ignores that and `memmove`s the
   * whole struct (ctlr.c:2942-2945, `XXX: What about move_ea?` :2957).
   * The null it then writes at the end takes no mark (`ctlr_add(..., EBC_null, 0)`,
   * kybd.c:2241), which is the plain `setChar(end, 0x00)` its callers write.
   */
  private moveCell(from: number, to: number): void {
    const c = this.screen.cellAt(from);
    this.screen.setChar(to, c.ebcdic, c.ge === true);
  }
```

`backspace` is cursor-left plus `deleteChar` (`keyboard.ts:508-514`), so it gets the same
behaviour. `eraseInput` goes through `eraseAllUnprotected` (Step 4 (i)), and `type`,
`writeControl` (Dup, Field Mark) keep their two-argument `setChar` (kybd.c:1376-1377).

- [ ] **Step 7: `inbound.ts`: reads send the GE order back**

In `packages/core/src/inbound.ts`, find:

```ts
  if (!screen.isFormatted()) {
    for (let a = 0; a < screen.size; a++) {
      const ebcdic = screen.cellAt(a).ebcdic;
      if (ebcdic !== 0x00) out.push(ebcdic);
    }
    return out;
  }
```

Replace with:

```ts
  if (!screen.isFormatted()) {
    for (let a = 0; a < screen.size; a++) {
      const cell = screen.cellAt(a);
      // A GE character goes back behind its GE order, or the host reads a
      // different character from the one it wrote: x3270's
      // `if (ea_buf[baddr].cs & CS_GE) { *obptr++ = ORDER_GE; }` (ctlr.c:921-924).
      if (cell.ebcdic !== 0x00) out.push(...(cell.ge === true ? [Order.GE] : []), cell.ebcdic);
    }
    return out;
  }
```

Find:

```ts
    for (let n = 0; n < field.length; n++) {
      const ebcdic = screen.cellAt(a).ebcdic;
```

Replace with:

```ts
    for (let n = 0; n < field.length; n++) {
      const cell = screen.cellAt(a);
      const ebcdic = cell.ebcdic;
```

Find:

```ts
      if (ebcdic !== 0x00) data.push(ebcdic);
      a = screen.inc(a);
```

Replace with:

```ts
      //
      // A GE character goes back behind its GE order (ctlr.c:844-849, the
      // `(cs & CS_GE)` arm; the other two arms need a character-set attribute,
      // which this codebase drops). A GE NULL is suppressed like any null.
      if (ebcdic !== 0x00) data.push(...(cell.ge === true ? [Order.GE] : []), ebcdic);
      a = screen.inc(a);
```

(The `//` line continues the null-suppression comment block directly above it.)

Find:

```ts
/**
 * Read Buffer: the entire buffer, with each field attribute rendered as an SF
 * order followed by the attribute value, and every other position as its
 * character byte.
 */
export function buildReadBuffer(screen: Screen, aid: number): Uint8Array {
  const out: number[] = [aid, ...encodeAddress(screen.cursor, screen.size)];
  for (let a = 0; a < screen.size; a++) {
    const attr = screen.attributeAt(a);
    if (attr !== null) {
      out.push(Order.SF, encodeAttribute(attr));
    } else {
      out.push(screen.cellAt(a).ebcdic);
    }
  }
```

Replace with:

```ts
/**
 * Read Buffer: the entire buffer, with each field attribute rendered as an SF
 * order followed by the attribute value, and every other position as its
 * character byte -- behind a GE order when the cell is a GE character.
 *
 * Every GE cell gets its GE, a GE null included: Read Buffer sends nulls, and
 * x3270 tests the mark, not the byte (`if (ea_buf[baddr].cs & CS_GE)`,
 * Common/ctlr.c:1067-1072, reached in field reply mode because `insert_sa`
 * returns at once outside character mode, :715-717).
 */
export function buildReadBuffer(screen: Screen, aid: number): Uint8Array {
  const out: number[] = [aid, ...encodeAddress(screen.cursor, screen.size)];
  for (let a = 0; a < screen.size; a++) {
    const attr = screen.attributeAt(a);
    if (attr !== null) {
      out.push(Order.SF, encodeAttribute(attr));
    } else {
      const cell = screen.cellAt(a);
      if (cell.ge === true) out.push(Order.GE);
      out.push(cell.ebcdic);
    }
  }
```

`Order` is already imported (`inbound.ts:2`).

- [ ] **Step 8: `render.ts`: `resolve()` decodes a GE cell as APL**

In `packages/core/src/render.ts`, find:

```ts
import { CODE_PAGES, DEFAULT_CODE_PAGE, CodePage } from './codepage.js';
```

Replace with:

```ts
import { CODE_PAGES, DEFAULT_CODE_PAGE, CodePage } from './codepage.js';
import { geToUnicode } from './apl.js';
```

Find:

```ts
      text: attrAddr === i || cell.ebcdic === 0x00 ? ' ' : codePage.toUnicode(cell.ebcdic),
```

Replace with:

```ts
      //
      // A GE character is APL text, never the code page's: x3270's copy path
      // decodes a CS_GE cell through `apl_to_unicode` (x3270/select.c:1562-1570)
      // and c3270 draws it the same way (`display_ge`, c3270/screen.c:3131-3133).
      // This one field is what the TUI draws and what every copy path copies.
      text: attrAddr === i || cell.ebcdic === 0x00
        ? ' '
        : cell.ge === true ? geToUnicode(cell.ebcdic) : codePage.toUnicode(cell.ebcdic),
```

- [ ] **Step 9: Run the core test, the build and the typecheck**

```
npm test -- packages/core/test/ge.test.ts
npm run build
npm run typecheck
```

Expected: `27 passed`; the build exits 0; the typecheck exits 0. (Before Step 4 (f), the
typecheck fails on every three-argument `setChar` with `TS2554: Expected 2 arguments, but got 3`.
That is why the build runs before the suite is believed.)

Then run `npm test`. Expected: the previous total plus 27, all passing. No existing test changes,
and the four golden screens are unchanged (no fixture has a GE order).

- [ ] **Step 10: Commit core**

```
git add packages/core/src/apl.ts packages/core/src/index.ts packages/core/src/screen.ts \
  packages/core/src/stream/execute.ts packages/core/src/keyboard.ts packages/core/src/inbound.ts \
  packages/core/src/render.ts packages/core/test/ge.test.ts
git commit -F - <<'EOF'
core: mark Graphic Escape cells, send them back on reads, decode them as APL

A GE character was stored as a plain byte, so GE alpha (b0) read back,
copied and drew as cp037's '^'. Cell now has ge?: true, as x3270 keeps
CS_GE in the cell's cs. The GE order and RA with a GE fill set it. Every
write assigns it (x3270's ctlr_add assigns cs), so plain data, SF/SFE,
EW/Clear, EAU, EUA, PT, typing and Erase Input clear it. The insert and
delete shifts carry it with the character, and Erase EOF keeps it, as
x3270 does outside character reply mode (kybd.c:3031).

Read Buffer and Read Modified send a GE cell behind a GE order
(ctlr.c:1067-1072, :844-849, :921-924), so a host reads back what it
wrote. resolve() and rowText decode a GE cell through x3270's apl2uc
table (new apl.ts), so the TUI, copy and Ascii() show the APL character,
as c3270 and s3270 do. An untranslated byte is a space.

Generated with AI

Co-Authored-By: SLAC AI
EOF
```

- [ ] **Step 11: Core controls (after the commit; each restored from git)**

Core tests read `src/`, so no build is needed. For each control: make the one edit, run
`npm test -- packages/core/test/ge.test.ts`, check that exactly the named tests fail, then restore
with `git checkout -- <file>`.

1. `execute.ts`: `screen.setChar(addr, token.ebcdic, true);` becomes
   `screen.setChar(addr, token.ebcdic);`. Fails (4): `the GE order marks its own cell and no
   other`, `on the GE cell only, frozen, and through a structured clone`, `rowText decodes a GE
   cell as APL ...`, `resolve() gives the same text ...`.
2. `execute.ts`: `screen.setChar(a, token.fill, token.ge);` becomes
   `screen.setChar(a, token.fill);`. Fails (1): `RA with a GE fill marks every cell it fills`.
3. `screen.ts`: `this.ges[addr] = ge ? 1 : 0;` becomes `if (ge) this.ges[addr] = 1;`, so a write
   never clears. Fails (10): `RA without GE clears the marks it overwrites`, `plain data over a GE
   cell clears its mark`, `the EUA order`, `a nulling PT`, `typing over a GE cell`, `Dup over a GE
   cell`, `the null a delete leaves at the end of the field`, `an insert shifts the mark ...`,
   `a delete shifts the mark ...`, `a delete on an unformatted screen shifts the mark too`.
4. `screen.ts`: delete the line `    this.ges[addr] = 0;` in `setFieldAttribute`. Fails (2):
   `SF over a GE cell`, `SFE over a GE cell`.
5. `screen.ts`: delete the line `    this.ges.fill(0);` in `clear`. Fails (1): `Erase/Write (ctlr_clear
   zeroes the whole struct ea, ctlr.c:2705)`.
6. `screen.ts`: delete the line `        this.ges[a] = 0;` in `eraseAllUnprotected`. Fails (2): `the
   Erase All Unprotected command`, `Erase Input`.
7. `keyboard.ts`: `s.setChar(a, moved.ebcdic, moved.ge === true);` becomes
   `s.setChar(a, moved.ebcdic);`. Fails (1): `an insert shifts the mark with its character`.
8. `keyboard.ts`: in `moveCell`, `this.screen.setChar(to, c.ebcdic, c.ge === true);` becomes
   `this.screen.setChar(to, c.ebcdic);`. Fails (2): `a delete shifts the mark with its
   character`, `a delete on an unformatted screen shifts the mark too`.
9. `keyboard.ts`: `s.setChar(a, 0x00, s.cellAt(a).ge === true);` becomes `s.setChar(a, 0x00);`.
   Fails (1): `Erase EOF nulls the character and KEEPS the mark`.
10. `screen.ts`: delete the line `    if (this.ges[addr]! !== 0) cell.ge = true;`. Fails (13): both
    `the host marks GE cells` marking tests, the four `paths that move or keep ...` tests, the
    snapshot test, `resolve() gives the same text ...`, `ignores the session code page for a GE
    cell`, and the four `reads send ...` tests.
11. `screen.ts`: `this.ges[addr]! !== 0 ? geToUnicode(b) : this.codePage.toUnicode(b)` becomes
    `this.codePage.toUnicode(b)`. Fails (2): `rowText decodes a GE cell as APL ...`, `ignores the
    session code page for a GE cell`.
12. `render.ts`: `: cell.ge === true ? geToUnicode(cell.ebcdic) : codePage.toUnicode(cell.ebcdic),`
    becomes `: codePage.toUnicode(cell.ebcdic),`. Fails (2): `resolve() gives the same text ...`,
    `ignores the session code page for a GE cell`.
13. `inbound.ts`: delete the line `      if (cell.ge === true) out.push(Order.GE);`. Fails (2): `Read
    Buffer (ctlr.c:1067-1072)`, `Read Buffer sends a GE null as GE 00 ...`.
14. `inbound.ts`: `if (ebcdic !== 0x00) data.push(...(cell.ge === true ? [Order.GE] : []), ebcdic);`
    becomes `if (ebcdic !== 0x00) data.push(ebcdic);`. Fails (1): `Read Modified, formatted ...`.
15. `inbound.ts`: `if (cell.ebcdic !== 0x00) out.push(...(cell.ge === true ? [Order.GE] : []), cell.ebcdic);`
    becomes `if (cell.ebcdic !== 0x00) out.push(cell.ebcdic);`. Fails (1): `Read Modified,
    unformatted ...`.
16. `apl.ts`: `/* b0 */ 0x237a,` becomes `/* b0 */ 0x0000,`. Fails (4): `geToUnicode follows
    apl2uc ...`, `rowText decodes ...`, `resolve() gives the same text ...`, `ignores the session
    code page for a GE cell`.

Every one of the 27 tests fails under at least one control. These lists were measured in a scratch
copy with this task applied. After the last control, `git status --short packages/` prints
nothing and `npm test -- packages/core/test/ge.test.ts` passes 27.

- [ ] **Step 12: Write the canvas test**

Create `packages/canvas/test/drawlistGe.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Screen, resolve, bracket, type ResolvedCell } from '@tn3270/core';
import { SCHEMES } from '@tn3270/frontend';
import { drawList } from '../src/drawlist.js';
import { readAtlas } from '../src/assets.js';
import { extractText } from '../src/selection.js';
import { CG_BOXSOLID, CG_DEFAULT_CHAR, CG_PAGE_1 } from '../src/cg.js';
import type { AtlasGeometry } from '../src/geometry.js';

/**
 * GE cells draw from page 1 (plan Task 10b). x3270 draws GE byte `e` at CG `0x100 | ebc2cg0[e]`
 * (x3270/screen.c:1442-1446, :2772-2777). The CG codes below are hand-worked from cg.ts's table
 * (which is x3270's `ebc2cg0`) and checked by glyph name in `assets/3270.bdf`:
 *   GE b0: ebc2cg0[b0] = 0x3a, so CG 0x13a = 314, `apl_alpha`; plain b0 is CG 0x3a = 58, `asciicircum`.
 *   GE ad: ebc2cg0[ad] = 0x48, so CG 0x148 = 328, `apl_bracketleft`. On the `bracket` page a PLAIN
 *     ad is `[`, cp037 ba, ebc2cg0[ba] = 0x0a = 10, `bracketleft`.
 *   null: CG 0, `null`. space: CG 16, `space`. 3270.bdf has NO glyph at 0x100 (256).
 *   GE 4a: ebc2cg0[4a] = 0x1b, and 3270.bdf has NO glyph at 0x11b (283), so x3270's X server draws
 *     the font's DEFAULT_CHAR, 514 (3270.bdf:60), a stipple. We draw 514 too.
 * A GE NULL is the one declared difference: x3270 draws CG 0x100, missing, so the stipple; we draw
 * a plain null (see drawlist.ts glyphFor).
 * Compared through `atlas.index`, because the atlas is packed: index[314] is not 314.
 */
const atlas: AtlasGeometry = readAtlas('3270',
  join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')).geometry;

const glyphs = (s: Screen, resolved?: readonly ResolvedCell[]) => {
  const snap = s.snapshot();
  return drawList(snap, resolved ?? resolve(snap), atlas, SCHEMES.default!).cells.map((c) => c.glyph);
};

describe('drawList: GE cells', () => {
  it('draws a GE cell from page 1 by its byte', () => {
    const s = new Screen();
    s.setChar(0, 0xb0, true);
    expect(CG_PAGE_1).toBe(0x100);
    expect(glyphs(s)[0]).toBe(atlas.index[314]);
  });

  it('leaves a plain cell with the same byte on page 0', () => {
    const s = new Screen();
    s.setChar(0, 0xb0, true);
    s.setChar(1, 0xb0);
    expect(glyphs(s)[1]).toBe(atlas.index[58]);
    expect(atlas.index[58]).not.toBe(atlas.index[314]);
  });

  it('does not translate a GE byte through the session code page', () => {
    const s = new Screen({ codePage: bracket });
    s.setChar(0, 0xad, true);
    s.setChar(1, 0xad);
    const g = glyphs(s);
    expect(g[0]).toBe(atlas.index[328]);
    expect(g[1]).toBe(atlas.index[10]);
  });

  it('draws a GE null as a plain null, not page 1 (a declared difference from x3270)', () => {
    const s = new Screen();
    s.setChar(0, 0x00, true);
    expect(atlas.index[0x100]).toBeUndefined();
    expect(glyphs(s)[0]).toBe(atlas.index[0]);
    expect(glyphs(s)[0]).not.toBe(atlas.index[CG_DEFAULT_CHAR]);
    expect(glyphs(s)[0]).not.toBe(atlas.index[CG_BOXSOLID]);
  });

  it("draws a GE byte the font lacks on page 1 as the font's default character, as x3270", () => {
    const s = new Screen();
    s.setChar(0, 0x4a, true);
    expect(CG_DEFAULT_CHAR).toBe(514);
    expect(atlas.index[0x11b]).toBeUndefined();
    expect(atlas.index[514]).toBeDefined();
    expect(glyphs(s)[0]).toBe(atlas.index[514]);
    expect(glyphs(s)[0]).not.toBe(atlas.index[CG_BOXSOLID]);
  });

  it('still blanks a hidden GE cell', () => {
    const s = new Screen();
    s.setChar(0, 0xb0, true);
    const snap = s.snapshot();
    const hidden = resolve(snap).map((c, i): ResolvedCell => (i === 0 ? { ...c, hidden: true } : c));
    expect(glyphs(s, hidden)[0]).toBe(atlas.index[16]);
  });
});

describe('copy: a GE cell copies as its APL character', () => {
  it('extractText over resolve() gives apl2uc text for GE cells and code-page text for the rest', () => {
    const s = new Screen();
    s.setChar(0, 0xb0, true);
    s.setChar(1, 0xb3, true);
    s.setChar(2, 0xb0);
    expect(extractText(resolve(s.snapshot()), 80, { top: 0, left: 0, bottom: 0, right: 2 })).toBe('⍺⍴^');
  });
});
```

The CG codes in its header were worked from `cg.ts`'s table and checked by name with
`rg -n -B1 "^ENCODING (0|10|16|58|314|328|514)$" packages/canvas/assets/3270.bdf`, which prints the
`STARTCHAR` names `null`, `bracketleft`, `space`, `asciicircum`, `apl_alpha`,
`apl_bracketleft` and the default character's name; `rg -n "^ENCODING (256|283)$"` prints
nothing. The atlas is packed, so the test compares through `atlas.index`. For example,
`index[314]` is 282.

- [ ] **Step 13: Run it, watch three fail**

```
npm run build
npm test -- packages/canvas/test/drawlistGe.test.ts
```

(The build is needed because canvas tests reach `@tn3270/core` through its `dist/`, which must
have Step 10's `Cell.ge`.) Expected: `3 failed | 4 passed`.
- `draws a GE cell from page 1 by its byte` fails with `expected undefined to be 256`, because
  `CG_PAGE_1` is not exported yet.
- `does not translate a GE byte through the session code page` fails with
  `expected 10 to be 295`: the GE `ad` draws page 0's `[`.
- `draws a GE byte the font lacks on page 1 as the font's default character, as x3270` fails at
  `expect(CG_DEFAULT_CHAR).toBe(514)` (`expected undefined to be 514`), because the constant is
  not exported yet.

The copy test already passes, because Step 10's `resolve()` gives the text; Control 12 above is
its control on the core side, and Control 22 below on this one. The null, plain and hidden tests
pass because those cells draw as today. Controls 18-20 and 23 prove that they guard something.

- [ ] **Step 14: `cg.ts` names page 1 and the default character**

In `packages/canvas/src/cg.ts`, find:

```ts
/** The CG index the font draws for an unmapped EBCDIC byte: a solid box. */
export const CG_BOXSOLID = 0xdf;
```

Replace with:

```ts
/** The CG index the font draws for an unmapped EBCDIC byte: a solid box. */
export const CG_BOXSOLID = 0xdf;

/**
 * The font's page 1, where a Graphic Escape byte `e` draws: CG `CG_PAGE_1 | ebcdicToCg(e)`.
 * x3270 selects it with `byte1 = 1` (x3270/screen.c:1445, :2775). `3270.bdf`'s page 1 is the APL
 * set (`apl_*` glyphs, ENCODING 257-505); the other fonts get it from the bake-time fill.
 */
export const CG_PAGE_1 = 0x100;

/**
 * The font's default character, 514 (`3270.bdf`'s `DEFAULT_CHAR`, line 60): a stipple. The X server
 * draws it for a code the font lacks, so x3270 shows it for a GE byte whose page-1 code is missing.
 * Every atlas has it (each carries `3270`'s 431-code index).
 */
export const CG_DEFAULT_CHAR = 514;
```

`cg.ts` still imports nothing at runtime, so `module-cycles.test.ts`'s rule for it holds.

- [ ] **Step 15: `drawlist.ts` draws a GE cell at page 1**

In `packages/canvas/src/drawlist.ts`, find:

```ts
import { ebcdicToCg, column } from './cg.js';
```

Replace with:

```ts
import { ebcdicToCg, column, CG_PAGE_1, CG_DEFAULT_CHAR } from './cg.js';
```

Find:

```ts
// `scheme` comes BEFORE `oiaText`:
```

Replace with:

```ts
/**
 * One cell's atlas column.
 *
 * A GE CELL DRAWS FROM PAGE 1, by its RAW byte: x3270 draws GE byte `e` as CG `0x100 |
 * ebc2cg0[e]` (`apl_display_char`, x3270/screen.c:1442-1446, and the `CS_BASE | CS_GE` case at
 * :2772-2777), and `ebcdicToCg` is `ebc2cg0` (cg.ts). Not through `toCp037`: a GE byte is a CP310
 * code, which no session code page reinterprets.
 *
 * A PAGE-1 CODE THE FONT LACKS draws `CG_DEFAULT_CHAR` (514, a stipple), as x3270 shows: its X
 * server draws `3270.bdf`'s `DEFAULT_CHAR` for a missing code. Not `column()`'s solid-box fallback.
 *
 * A GE NULL DRAWS AS AN ORDINARY NULL, a DECLARED DIFFERENCE from x3270. x3270 lets a null through
 * to the draw (x3270/screen.c:3244-3247 excludes only spaces), turns `CS_GE` into `CS_APL`
 * (:3277-3283) and draws CG 0x100, which `3270.bdf` lacks, so it shows the stipple; Erase EOF keeps
 * `CS_GE` (kybd.c:3031), so an erased APL field is a row of stipples there. That stipple is an
 * artefact of a missing glyph, not a designed marker, and a null is no character, so we draw it
 * blank. A GE space needs no rule: page 1's 0x110 is `apl_space`, blank.
 *
 * Every other cell goes through `toCp037`, then page 0, as before.
 */
function glyphFor(
  raw: ScreenSnapshot['cells'][number], toCp037: Uint8Array, atlas: AtlasGeometry,
): number {
  if (raw.ge === true && raw.ebcdic !== 0x00) {
    const cg = CG_PAGE_1 | ebcdicToCg(raw.ebcdic);
    return column(atlas, atlas.index[cg] === undefined ? CG_DEFAULT_CHAR : cg);
  }
  return column(atlas, ebcdicToCg(toCp037[raw.ebcdic ?? EBCDIC_SPACE]!));
}

// `scheme` comes BEFORE `oiaText`:
```

Find:

```ts
      glyph: r.hidden ? blank : column(atlas, ebcdicToCg(toCp037[raw.ebcdic ?? EBCDIC_SPACE]!)),
```

Replace with:

```ts
      glyph: r.hidden ? blank : glyphFor(raw, toCp037, atlas),
```

`ScreenSnapshot` and `AtlasGeometry` are already imported (`drawlist.ts:47-52`). The hidden-cell
rule stays in front of everything, so a hidden GE cell is still blank.

A GE byte whose page-1 code is not in `3270.bdf` (113 of the 256 bytes counting `00`, all of them
outside CP310's assigned set, e.g. `4a`, code 0x11b) draws code 514, the stipple x3270's X server
shows as the font's `DEFAULT_CHAR`. Task 4's fill gives every atlas the same 431 codes, 514
among them, so this is the same in every font, and `column()`'s solid-box fallback is never
reached for a GE cell.

- [ ] **Step 16: Run, build, typecheck**

```
npm run build
npm test -- packages/canvas/test/drawlistGe.test.ts packages/canvas/test/drawlist.test.ts
npm run typecheck
```

Expected: `drawlistGe.test.ts` passes 7, and `drawlist.test.ts` passes unchanged (no GE cell in
it). The build and the typecheck exit 0. Then run `npm test`. Expected: the Step 9 total plus 7,
all passing.

- [ ] **Step 17: Commit canvas**

```
git add packages/canvas/src/cg.ts packages/canvas/src/drawlist.ts packages/canvas/test/drawlistGe.test.ts
git commit -F - <<'EOF'
canvas: draw Graphic Escape cells from the font's page 1

A GE cell drew page 0's glyph for its byte, so GE alpha (b0) showed '^'
and the APL glyphs the bake fills in never appeared. drawList now draws
a GE cell at CG 0x100 | ebc2cg0[byte], from the raw byte, as x3270's
apl_display_char does (x3270/screen.c:1442-1446). It does not translate
the byte through the session code page. A GE byte whose page-1 code the
font lacks draws the font's DEFAULT_CHAR, 514 (a stipple), as x3270's X
server shows it.

A GE null draws as a plain null. This differs from x3270 on purpose:
x3270 draws a GE null at CG 0x100, which 3270.bdf lacks, so it shows the
stipple (and Erase EOF keeps the GE mark, so an erased APL field is a row
of stipples). That stipple is a missing-glyph artefact, not a designed
marker. Hidden cells stay blank.

Generated with AI

Co-Authored-By: SLAC AI
EOF
```

- [ ] **Step 18: Canvas controls (after the commit; each restored from git)**

Canvas tests import `../src/drawlist.js` directly, so a `drawlist.ts` edit needs no build. For
each control: make the edit, run `npm test -- packages/canvas/test/drawlistGe.test.ts`, check the
named failures, and restore with `git checkout -- packages/canvas/src/drawlist.ts`.

17. Delete the four-line `if (raw.ge === true && raw.ebcdic !== 0x00) { ... }` block.
    Fails (3): `draws a GE cell from page 1 by its byte`, `does not translate a GE byte through the
    session code page`, `draws a GE byte the font lacks on page 1 as the font's default character,
    as x3270`.
18. `if (raw.ge === true && raw.ebcdic !== 0x00) {` becomes `if (raw.ge === true) {`.
    Fails (1): `draws a GE null as a plain null, not page 1 (a declared difference from x3270)`
    (the null draws 514).
19. `CG_PAGE_1 | ebcdicToCg(raw.ebcdic);` becomes `CG_PAGE_1 | ebcdicToCg(toCp037[raw.ebcdic]!);`.
    Fails (1): `does not translate a GE byte through the session code page`.
20. `if (raw.ge === true && raw.ebcdic !== 0x00) {` becomes `if (raw.ebcdic !== 0x00) {`
    (every cell drawn from page 1). Fails (2): `leaves a plain cell with the same byte on page 0`,
    `does not translate a GE byte through the session code page`.
21. `glyph: r.hidden ? blank : glyphFor(raw, toCp037, atlas),` becomes
    `glyph: glyphFor(raw, toCp037, atlas),`. Fails `still blanks a hidden GE cell`, and the existing
    `drawlist.test.ts` case `DRAWS A HIDDEN CELL BLANK, never its text` fails with it if both files
    are run.
22. The copy test's core-side control: apply Control 16's `apl.ts` edit, run
    `npm run build -w @tn3270/core`, then this file. Fails (1):
    `extractText over resolve() gives apl2uc text for GE cells and code-page text for the rest`.
    Restore with `git checkout -- packages/core/src/apl.ts`, then run `npm run build` again.
23. `return column(atlas, atlas.index[cg] === undefined ? CG_DEFAULT_CHAR : cg);` becomes
    `return column(atlas, cg);` (a missing page-1 code falls back to `column()`'s solid box).
    Fails (1): `draws a GE byte the font lacks on page 1 as the font's default character, as x3270`.
    Restore with `git checkout -- packages/canvas/src/drawlist.ts`.

After the last control, `git status --short packages/` prints nothing, and `npm run build` plus
`npm test` pass with Step 16's total.

---

### Task 11: A synthetic APL trace and its screen golden

**Why.** Spec Amendment item 7: no fixture contains APL. This task adds one: a synthetic trace
whose APL characters and line-drawing box are all sent behind Graphic Escape orders, and its
screen golden. Task 10b (which runs BEFORE this task) makes those GE characters real: core marks
each GE cell (`Cell.ge`), `rowText` and `resolve()` decode it through x3270's `apl2uc` (CP310),
and `drawList` draws it at CG `0x100 | ebcdicToCg(byte)`, page 1, as x3270 does
(`x3270/screen.c:1442-1446`). So with this fixture:
- the golden's rows 3-5 read `┌────────┐`, `│ ⍺⍴⍳⍵∊⎕ │` and `└────────┘` (10b's text rule), not
  the page-0 look-alikes `EssssssssN`, `e ^·¥©£° e`, `DssssssssM` that the same bytes give without
  the GE mark;
- in each of the six non-`3270` fonts, the APL row draws page-1 codes those fonts LACK, so it shows
  Task 4's bake-time fill (`fillGlyph`), while the box draws page-1 codes every font HAS, so it shows
  the font's native line drawing. Task 12's per-font goldens and Task 14's by-eye checks draw this
  trace for exactly that reason.

The fixture name is `synthetic-apl-glyphs` everywhere: the trace
`packages/fixtures/traces/synthetic-apl-glyphs.trace` and the screen golden
`packages/fixtures/screens/synthetic-apl-glyphs.txt`. Tasks 12 and 14 consume both by these paths.

**Files:**
- Create: `packages/core/tools/make-apl-fixture.mjs`. This is the generator. It sits beside the
  existing `make-synthetic-fixture.mjs` and `make-golden.mjs`. Those two DO exist, under
  `packages/core/tools/`, and are run from `packages/core`.
- Create: `packages/fixtures/traces/synthetic-apl-glyphs.trace`. This is the generator's output,
  committed. Task 12 and Task 14 consume it by this exact path and name.
- Create: `packages/fixtures/screens/synthetic-apl-glyphs.txt`. This is the screen golden. Its
  rows 3-5 are Task 10b's CP310 text for the GE cells.
- Modify: `packages/core/test/golden.test.ts`. Append a `describe` after the last one, which ends
  at the file's end (currently line 85). Its imports gain `resolve` (from `../src/render.js`).
- Create: `packages/canvas/test/aplFixture.test.ts`. It pins that the trace's GE bytes are the
  APL codes the six fonts lack and the box codes every font has, and that `drawList` draws every
  GE cell of the replayed trace from page 1 in all seven baked atlases.
- Test: `packages/core/test/golden.test.ts`. Its `for (const trace of traces)` loop (lines 41-54)
  picks the new trace up automatically, so it gains the case
  `replays synthetic-apl-glyphs.trace to its golden screen`. That loop also throws if the golden
  is missing. This is an expected addition, not a regression. No existing test changes. Nothing
  else iterates `packages/fixtures/traces/`: `conformance.test.ts` reads its own directory, and
  the harnesses name `synthetic-ispf-like.trace` explicitly.

**Depends on:** Task 1 (`packages/canvas/src/fonts.ts`, `FONT_NAMES`), Task 3 (the six BDFs in
`packages/canvas/assets/`), Task 4 (the seven baked atlases in `packages/canvas/dist/` and
`readAtlas(name, dir)`), and Task 10b (`Cell.ge`, set by the `ge` token and by `ra` with GE;
`rowText` and `resolve()` decoding a GE cell through `geToUnicode`; `drawList`'s `glyphFor`
drawing a GE cell at `CG_PAGE_1 | ebcdicToCg(byte)`). Before starting, confirm 10b is in:
`rg -n "setChar\(addr, token.ebcdic, true\)" packages/core/src/stream/execute.ts` and
`rg -n "glyphFor\(raw, toCp037, atlas\)" packages/canvas/src/drawlist.ts` each print one line. If
either prints nothing, stop: this task's golden and its page-1 test assume 10b.

**The fixture's design.** Hand-worked; every number below is used verbatim in the tests.

| row (1-based) | addresses | content |
|---|---|---|
| 1 | SF at 0 (protected + intensified), text 1-10 | `APL GLYPHS` |
| 2 | SF at 80 (protected, normal) | everything after it inherits this field |
| 3 | 161-170 | GE `c5` (┌), `RA` to 170 with GE fill `a2` (─) ×8 (162-169), GE `d5` (┐) |
| 4 | 241-250 | GE `85` (│), space, GE `b0 b3 b2 b4 b1 90` (α ρ ι ω ε ⎕), space, GE `85` |
| 5 | 321-330 | GE `c4` (└), `RA` to 330 with GE fill `a2` ×8, GE `d4` (┘) |
| 7 | 481-510 | `PLAIN ABCXYZ abcxyz 0123456789` (no GE) |

The CP310 meanings come from x3270 `Common/unicode.c` `apl2uc[]` (0xb0 U+237A alpha, 0xb3 U+2374
rho, 0xb2 U+2373 iota, 0xb4 U+2375 omega, 0xb1 U+220A epsilon, 0x90 U+2395 quad, 0xc5/0xd5/0xc4/0xd4
corners, 0xa2 U+2500, 0x85 U+2502). Each byte's CG code is `256 + ebc2cg0[e]`. The `ebc2cg0` values
were read from `cg.ts`'s table. Each CG code was checked by name in the vendored `3270.bdf` (the
`STARTCHAR`/`ENCODING` pairs) and by membership in each of the other six BDFs:

| GE byte | ebc2cg0 | CG | `3270.bdf` name | in the six non-APL fonts? |
|---|---|---|---|---|
| b0 | 0x3a | 314 | apl_alpha | no (all six lack it) |
| b3 | 0x39 | 313 | apl_rho | no |
| b2 | 0x1d | 285 | apl_iota | no |
| b4 | 0xd0 | 464 | apl_omega | no |
| b1 | 0x1c | 284 | apl_epsilon | no |
| 90 | 0x38 | 312 | apl_quad | no |
| c5 | 0xa4 | 420 | apl_upperleft | yes (all six) |
| a2 | 0x92 | 402 | apl_midhbar | yes |
| d5 | 0xad | 429 | apl_upperright | yes |
| 85 | 0x84 | 388 | apl_midvbar | yes |
| c4 | 0xa3 | 419 | apl_lowerleft | yes |
| d4 | 0xac | 428 | apl_lowerright | yes |

So, with Task 10b drawing GE cells from page 1, the APL row is FILLED in the six fonts, while the
box around it is each font's NATIVE glyph. The two kinds sit side by side in one picture. The two
spaces in row 4 (242 and 249) are plain data, not GE: they carry no mark and draw page 0's space
(CG 16). The trace is synthetic: no host, no user ID, no password.

As TEXT (Task 10b's `geToUnicode`, i.e. `apl2uc`), each GE cell is its CP310 character: row 3 is
`┌` U+250C, eight `─` U+2500, `┐` U+2510; row 4 is `│` U+2502, space, `⍺⍴⍳⍵∊⎕`
(U+237A U+2374 U+2373 U+2375 U+220A U+2395), space, `│`; row 5 is `└` U+2514, eight `─`, `┘`
U+2518. That text is what `rowText` (and so the golden) shows and what `resolve()` gives the TUI
and copy.

- [ ] **Step 1: Write the failing core test**

In `packages/core/test/golden.test.ts`, find:

```ts
import { replayFixture, tracesDir, screensDir } from './helpers/trace.js';
```

and replace it with:

```ts
import { replayFixture, tracesDir, screensDir } from './helpers/trace.js';
import { resolve } from '../src/render.js';
```

Then find the file's last lines:

```ts
    expect(fields.filter((f) => !f.protected).length).toBeGreaterThanOrEqual(1);
  });
});
```

and replace them with:

```ts
    expect(fields.filter((f) => !f.protected).length).toBeGreaterThanOrEqual(1);
  });
});

/**
 * `synthetic-apl-glyphs.trace` is the ONLY fixture with Graphic Escape orders. These pin what it
 * puts in the buffer, by hand-worked address, independently of the golden. A golden is generated
 * from the code, so it alone would accept any rendering. These tests were written from the
 * fixture's design (Task 11's table) and fail if the trace or the RA-with-GE parse drifts.
 * `readBuffer` holds the raw EBCDIC byte; the GE MARK (Task 10b's `Cell.ge`) is pinned separately,
 * and so is the CP310 text a marked cell decodes to (x3270 `apl2uc`, Common/unicode.c:297-330).
 */
describe('synthetic APL panel specifics', () => {
  const hex = (b: number) => b.toString(16).padStart(2, '0');
  const bytesAt = (addrs: readonly number[]): string[] => {
    const buf = replayFixture('synthetic-apl-glyphs.trace').screen.readBuffer();
    return addrs.map((a) => hex(buf[a]!));
  };
  const span = (from: number, to: number): number[] =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);

  it('puts the box top on row 3: corner, eight RA-filled bars, corner', () => {
    expect(bytesAt(span(161, 170))).toEqual(['c5', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'd5']);
  });

  it('puts alpha rho iota omega epsilon quad between two bars on row 4', () => {
    expect(bytesAt(span(241, 250))).toEqual(['85', '40', 'b0', 'b3', 'b2', 'b4', 'b1', '90', '40', '85']);
  });

  it('puts the box bottom on row 5', () => {
    expect(bytesAt(span(321, 330))).toEqual(['c4', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'a2', 'd4']);
  });

  it('leaves the cells beside the box empty', () => {
    // An RA that stored 0x08 as its fill would write the real fill at 170 or 330 as a data byte
    // and push the closing corner to 171 or 331.
    expect(bytesAt([160, 171, 240, 251, 320, 331])).toEqual(['00', '00', '00', '00', '00', '00']);
  });

  it('marks exactly the GE cells: the box and the APL row, not the spaces or the plain text', () => {
    const s = replayFixture('synthetic-apl-glyphs.trace').screen;
    const ge = (addrs: readonly number[]): boolean[] => addrs.map((a) => s.cellAt(a).ge === true);
    // Row 3: GE c5, RA-with-GE a2 at 162-169, GE d5. Every cell is marked, the RA fill included
    // (x3270 ctlr.c:1661-1662 marks each filled cell).
    expect(ge(span(161, 170))).toEqual([true, true, true, true, true, true, true, true, true, true]);
    // Row 4: GE 85, plain space, six GE APL bytes, plain space, GE 85.
    expect(ge(span(241, 250))).toEqual([true, false, true, true, true, true, true, true, false, true]);
    expect(ge(span(321, 330))).toEqual([true, true, true, true, true, true, true, true, true, true]);
    // The heading (1-10), the plain row (481-510) and the six empty cells beside the box: 46 cells.
    const plain = [...span(1, 10), ...span(481, 510), 160, 171, 240, 251, 320, 331];
    expect(ge(plain)).toEqual(plain.map(() => false));
  });

  it('decodes the box and the APL row through CP310, in rowText and in resolve()', () => {
    const session = replayFixture('synthetic-apl-glyphs.trace');
    const s = session.screen;
    // apl2uc: c5 U+250C, a2 U+2500, d5 U+2510, 85 U+2502, b0 U+237A, b3 U+2374, b2 U+2373,
    // b4 U+2375, b1 U+220A, 90 U+2395, c4 U+2514, d4 U+2518. Written as escapes so a look-alike
    // character typed into this file cannot pass.
    const top = ' \u250c' + '\u2500'.repeat(8) + '\u2510';
    const apl = ' \u2502 \u237a\u2374\u2373\u2375\u220a\u2395 \u2502';
    const bottom = ' \u2514' + '\u2500'.repeat(8) + '\u2518';
    expect(s.rowText(3)).toBe(top.padEnd(80));
    expect(s.rowText(4)).toBe(apl.padEnd(80));
    expect(s.rowText(5)).toBe(bottom.padEnd(80));
    // resolve() is the TUI's and copy's text (Task 10b); it must agree with rowText on the APL row.
    const text = resolve(s.snapshot()).slice(240, 251).map((c) => c.text).join('');
    expect(text).toBe(apl);
  });

  it('has an intensified heading field and a normal panel field', () => {
    const fields = replayFixture('synthetic-apl-glyphs.trace').screen.fields();
    expect(fields.map((f) => [f.attrAddr, f.protected, f.intensified])).toEqual([
      [0, true, true],
      [80, true, false],
    ]);
  });

  it('draws the heading and the ordinary text unchanged', () => {
    const s = replayFixture('synthetic-apl-glyphs.trace').screen;
    expect(s.rowText(1)).toBe(' APL GLYPHS'.padEnd(80));
    expect(s.rowText(7)).toBe(' PLAIN ABCXYZ abcxyz 0123456789'.padEnd(80));
  });
});
```

Address 160 is row 3, column 0, inside the field that starts at 81. Nothing writes it, so it
stays `00` after the Erase/Write; the same holds for 171, 240, 251, 320 and 331. Address 240 is
row 4, column 0, which `resolve()` decodes as a null, so as a space: that is the leading space of
`apl` in the `resolve()` comparison (`slice(240, 251)` is columns 0-10 of row 4).

- [ ] **Step 2: Write the failing canvas test**

Create `packages/canvas/test/aplFixture.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseTrace, parseRecord, resolve, Session } from '@tn3270/core';
import { SCHEMES } from '@tn3270/frontend';
import { parseBdf } from '../src/bdf.js';
import { FONT_NAMES } from '../src/fonts.js';
import { readAtlas } from '../src/assets.js';
import { drawList } from '../src/drawlist.js';

/**
 * WHY THIS FIXTURE EXISTS, PINNED. GE cells draw from page 1 (plan Task 10b), so the per-font GUI
 * goldens (Task 12) draw APL from `synthetic-apl-glyphs.trace`. That only tests the bake-time APL
 * fill if its APL bytes are codes the six non-APL fonts LACK. A trace edited to "nicer" characters
 * that every font has would keep every golden green and test nothing. The box around them is the
 * opposite case: codes every font HAS, so one picture shows filled and native glyphs side by side.
 * The last test closes the loop: replayed through core and drawn by `drawList`, every GE cell of
 * this trace lands on its page-1 code in all seven baked atlases.
 *
 * The CG codes are hand-worked: `256 + ebc2cg0[e]`, which is how x3270 draws a GE byte
 * (x3270/screen.c:1442-1446, :2772-2777), with `ebc2cg0` read from cg.ts's table. Each code is
 * checked against the glyph NAME in `3270.bdf`, so a wrong number fails on the name. They are not
 * recomputed with `ebcdicToCg`.
 */
const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, '..', 'assets');
const dist = join(here, '..', 'dist');
const tracePath = join(here, '..', '..', 'fixtures', 'traces', 'synthetic-apl-glyphs.trace');

/** [GE byte, CG code, glyph name in 3270.bdf] -- APL, which only `3270` has. */
const APL: readonly (readonly [number, number, string])[] = [
  [0xb0, 314, 'apl_alpha'],
  [0xb3, 313, 'apl_rho'],
  [0xb2, 285, 'apl_iota'],
  [0xb4, 464, 'apl_omega'],
  [0xb1, 284, 'apl_epsilon'],
  [0x90, 312, 'apl_quad'],
];
/** The box: page-1 line drawing, which every font has. */
const BOX: readonly (readonly [number, number, string])[] = [
  [0xc5, 420, 'apl_upperleft'],
  [0xa2, 402, 'apl_midhbar'],
  [0xd5, 429, 'apl_upperright'],
  [0x85, 388, 'apl_midvbar'],
  [0xc4, 419, 'apl_lowerleft'],
  [0xd4, 428, 'apl_lowerright'],
];

const hex = (b: number) => b.toString(16).padStart(2, '0');
const bdfText = (name: string) => readFileSync(join(assets, `${name}.bdf`), 'utf8');

/** The trace's GE bytes in stream order, through core's own trace and record parsers. */
function geTokens(): string[] {
  const events = parseTrace(readFileSync(tracePath, 'utf8'));
  // The fixture is two negotiation lines (they start with IAC) and then ONE record over
  // several lines, so concatenating the rest reassembles it. Then drop its IAC EOR.
  const bytes = events
    .filter((e) => e.dir === 'recv' && e.bytes[0] !== 0xff)
    .flatMap((e) => Array.from(e.bytes));
  expect(bytes.slice(-2)).toEqual([0xff, 0xef]);
  const rec = parseRecord(Uint8Array.from(bytes.slice(0, -2)));
  return rec.tokens.flatMap((t) =>
    t.kind === 'ge' ? [`GE ${hex(t.ebcdic)}`] : t.kind === 'ra' && t.ge ? [`RA GE ${hex(t.fill)}`] : []);
}

describe('the synthetic APL fixture', () => {
  it('sends exactly these Graphic Escapes, in this order', () => {
    expect(geTokens()).toEqual([
      'GE c5', 'RA GE a2', 'GE d5',
      'GE 85', 'GE b0', 'GE b3', 'GE b2', 'GE b4', 'GE b1', 'GE 90', 'GE 85',
      'GE c4', 'RA GE a2', 'GE d4',
    ]);
  });

  it('names, for each GE byte, the 3270 glyph x3270 draws for it', () => {
    const text = bdfText('3270');
    for (const [e, cg, name] of [...APL, ...BOX]) {
      expect(new RegExp(`^STARTCHAR ${name}\\nENCODING ${cg}$`, 'm').test(text),
        `GE ${hex(e)} -> CG ${cg} should be ${name}`).toBe(true);
    }
  });

  it('uses APL codes that 3270 has and each other font lacks', () => {
    expect(FONT_NAMES.length).toBe(7);
    for (const font of FONT_NAMES) {
      const glyphs = parseBdf(bdfText(font)).glyphs;
      for (const [e, cg] of APL) {
        expect(glyphs.has(cg), `${font} CG ${cg} (GE ${hex(e)})`).toBe(font === '3270');
      }
    }
  });

  it('draws its box from codes every font has', () => {
    for (const font of FONT_NAMES) {
      const glyphs = parseBdf(bdfText(font)).glyphs;
      for (const [e, cg] of BOX) {
        expect(glyphs.has(cg), `${font} CG ${cg} (GE ${hex(e)})`).toBe(true);
      }
    }
  });

  it('draws every GE cell from page 1 in every baked font, and the plain spaces from page 0', () => {
    // Replayed exactly as make-golden.mjs does; replay must never open a socket.
    const session = new Session({ connect: () => { throw new Error('replay must not open a socket'); } });
    session.replay(readFileSync(tracePath, 'utf8'));
    const snap = session.screen.snapshot();
    const resolved = resolve(snap);
    const bars = (from: number): [number, number][] =>
      Array.from({ length: 8 }, (_, i): [number, number] => [from + i, 402]);
    /** [address, CG code] for each of the 28 GE cells, from the design table. */
    const GE_CELLS: readonly (readonly [number, number])[] = [
      [161, 420], ...bars(162), [170, 429],
      [241, 388], [243, 314], [244, 313], [245, 285], [246, 464], [247, 284], [248, 312], [250, 388],
      [321, 419], ...bars(322), [330, 428],
    ];
    expect(GE_CELLS).toHaveLength(28);
    for (const font of FONT_NAMES) {
      // The atlas is packed: compare through `index`, never with the CG code itself.
      const atlas = readAtlas(font, dist).geometry;
      const cells = drawList(snap, resolved, atlas, SCHEMES.default!).cells;
      for (const [a, cg] of GE_CELLS) {
        expect(atlas.index[cg], `${font} has CG ${cg}`).toBeDefined();
        expect(cells[a]!.glyph, `${font} cell ${a} draws CG ${cg}`).toBe(atlas.index[cg]);
      }
      for (const a of [242, 249]) {
        expect(cells[a]!.glyph, `${font} cell ${a} is a plain space, CG 16`).toBe(atlas.index[16]);
      }
    }
  });
});
```

The last test's `toBeDefined` is what proves Task 4's fill for this fixture: in the six non-`3270`
atlases, CG 284, 285, 312, 313, 314 and 464 exist only because the bake filled them from `3270`
(the BDF test above shows those fonts lack them). Its `toBe(atlas.index[cg])` is what proves Task
10b's page-1 draw: without the GE mark, cell 243 would draw cp037 `b0`'s page-0 code, 58.

- [ ] **Step 3: Run both tests and watch them fail**

```
npm run build
npm test -- packages/core/test/golden.test.ts packages/canvas/test/aplFixture.test.ts
```

Expected: the eight tests in `synthetic APL panel specifics` fail, and so do the canvas tests
`sends exactly these Graphic Escapes, in this order` and
`draws every GE cell from page 1 in every baked font, and the plain spaces from page 0`. Each
fails with
`ENOENT: no such file or directory, open '…/packages/fixtures/traces/synthetic-apl-glyphs.trace'`.
The existing `golden screens` cases still pass, because the loop does not yet know the trace.
The other three canvas tests already PASS: they pin facts about the fonts vendored in Task 3, and
Step 10 is their control. If `uses APL codes that 3270 has and each other font lacks` fails here,
Task 3's BDFs are not x3270's. Stop and compare them with `cmp` against
`/home/a/athor/src/suite3270-4.5/x3270/`.

- [ ] **Step 4: Write the generator**

Create `packages/core/tools/make-apl-fixture.mjs`:

```js
/**
 * Generates the synthetic APL fixture. Run once, from packages/core, after `npm run build`:
 *   node tools/make-apl-fixture.mjs > ../fixtures/traces/synthetic-apl-glyphs.trace
 *
 * Exists for the same reason as make-synthetic-fixture.mjs: hand-encoded EBCDIC and 12-bit
 * addresses produce subtly wrong fixtures. It also states, in one place, WHICH bytes go out
 * behind a Graphic Escape, so the tests can pin them against a hand-worked list.
 */
import { ADDRESS_CODE_TABLE, Order, FA, SnaCmd } from '../dist/index.js';
import { cp037 } from '../dist/codepage.js';

const sba = (a) => [Order.SBA, ADDRESS_CODE_TABLE[(a >> 6) & 0x3f], ADDRESS_CODE_TABLE[a & 0x3f]];
const ge = (b) => [Order.GE, b];
const raGe = (stop, fill) => [Order.RA, ADDRESS_CODE_TABLE[(stop >> 6) & 0x3f], ADDRESS_CODE_TABLE[stop & 0x3f], Order.GE, fill];
const eb = (s) => Array.from(cp037.encode(s));

// CP310 (APL) code points, x3270 Common/unicode.c apl2uc[] and Common/apl.c au[].
const ALPHA = 0xb0, EPSILON = 0xb1, IOTA = 0xb2, RHO = 0xb3, OMEGA = 0xb4, QUAD = 0x90;
const UL = 0xc5, UR = 0xd5, LL = 0xc4, LR = 0xd4, HBAR = 0xa2, VBAR = 0x85;

const record = [
  SnaCmd.EW, 0xc3,                                          // Erase/Write, reset + kbd restore + reset MDT
  ...sba(0), Order.SF, FA.PROTECT | FA.INT_HIGH_SEL, ...eb('APL GLYPHS'),
  ...sba(80), Order.SF, FA.PROTECT,                         // the rest of the screen: protected, normal
  ...sba(161), ...ge(UL), ...raGe(170, HBAR), ...ge(UR),    // row 3: top edge, columns 1-10
  ...sba(241), ...ge(VBAR), ...eb(' '),                     // row 4: the APL row
  ...ge(ALPHA), ...ge(RHO), ...ge(IOTA), ...ge(OMEGA), ...ge(EPSILON), ...ge(QUAD),
  ...eb(' '), ...ge(VBAR),
  ...sba(321), ...ge(LL), ...raGe(330, HBAR), ...ge(LR),    // row 5: bottom edge
  ...sba(481), ...eb('PLAIN ABCXYZ abcxyz 0123456789'),    // row 7: ordinary text
];

const out = [
  '# Synthetic panel with APL characters and a line-drawing box, all sent behind',
  '# Graphic Escape (GE, X\'08\') orders, plus one line of ordinary text. Exercises',
  '# GE as an order and as an RA fill (RA ... GE <fill>). Not a host capture and no',
  '# credentials: nothing here was typed by anyone. EBCDIC cp037, CP310 for the GE',
  '# bytes, 12-bit addresses. GENERATED by packages/core/tools/make-apl-fixture.mjs.',
  '#',
  '# GE bytes: alpha b0, rho b3, iota b2, omega b4, epsilon b1, quad 90 (APL, which',
  '# only the 3270 font has); c5 d5 c4 d4 a2 85 (the box, which every font has).',
  '#',
  '# The negotiation lines are NOT decoration: without BINARY and EOR agreed both',
  '# ways TelnetLayer discards the record and the screen replays blank.',
  '0.000 < ff fd 19 ff fb 19',
  '0.000 < ff fd 00 ff fb 00',
];
const bytes = [...record, 0xff, 0xef];                      // IAC EOR
if (record.includes(0xff)) throw new Error('an 0xff in the record would need IAC doubling');
for (let i = 0; i < bytes.length; i += 16) {
  out.push('0.000 < ' + bytes.slice(i, i + 16).map((b) => b.toString(16).padStart(2, '0')).join(' '));
}
process.stdout.write(out.join('\n') + '\n');
```

- [ ] **Step 5: Generate the trace and check it byte for byte**

```
npm run build
cd packages/core && node tools/make-apl-fixture.mjs > ../fixtures/traces/synthetic-apl-glyphs.trace && cd ../..
sha256sum packages/fixtures/traces/synthetic-apl-glyphs.trace
rg -n -i 'pass|pwd|logon|userid' packages/fixtures/traces/synthetic-apl-glyphs.trace
```

Expected: the sha256 is
`89ac14060a0ed78d706d598145cdcc94771d7b55b5795aaea8932ea14ad81355`, and the `rg` prints nothing
(exit 1). The file is 20 lines. Its full content:

```
# Synthetic panel with APL characters and a line-drawing box, all sent behind
# Graphic Escape (GE, X'08') orders, plus one line of ordinary text. Exercises
# GE as an order and as an RA fill (RA ... GE <fill>). Not a host capture and no
# credentials: nothing here was typed by anyone. EBCDIC cp037, CP310 for the GE
# bytes, 12-bit addresses. GENERATED by packages/core/tools/make-apl-fixture.mjs.
#
# GE bytes: alpha b0, rho b3, iota b2, omega b4, epsilon b1, quad 90 (APL, which
# only the 3270 font has); c5 d5 c4 d4 a2 85 (the box, which every font has).
#
# The negotiation lines are NOT decoration: without BINARY and EOR agreed both
# ways TelnetLayer discards the record and the screen replays blank.
0.000 < ff fd 19 ff fb 19
0.000 < ff fd 00 ff fb 00
0.000 < f5 c3 11 40 40 1d 28 c1 d7 d3 40 c7 d3 e8 d7 c8
0.000 < e2 11 c1 50 1d 20 11 c2 61 08 c5 3c c2 6a 08 a2
0.000 < 08 d5 11 c3 f1 08 85 40 08 b0 08 b3 08 b2 08 b4
0.000 < 08 b1 08 90 40 08 85 11 c5 c1 08 c4 3c c5 4a 08
0.000 < a2 08 d4 11 c7 61 d7 d3 c1 c9 d5 40 c1 c2 c3 e7
0.000 < e8 e9 40 81 82 83 a7 a8 a9 40 f0 f1 f2 f3 f4 f5
0.000 < f6 f7 f8 f9 ff ef
```

Check it by eye against the design table. The first record line is
`f5 c3 11 40 40 1d 28 …`: EW, WCC, SBA 0, SF `28` (protect `20` | intensified `08`). `08 c5` is the
first GE. `3c c2 6a 08 a2` is RA to address 170 (`c2 6a` = 2·64+42) with a GE fill of `a2`.

- [ ] **Step 6: Generate the golden**

```
cd packages/core && node tools/make-golden.mjs ../fixtures/traces/synthetic-apl-glyphs.trace > ../fixtures/screens/synthetic-apl-glyphs.txt && cd ../..
sha256sum packages/fixtures/screens/synthetic-apl-glyphs.txt
```

`make-golden.mjs` reads core's `dist/`, so Step 5's `npm run build` (with Task 10b in it) must
come first. Expected sha256:
`0e023d30e0bf10f332831e8925fbbeaaecad1989b9071b55b262f0b94ec1068a`. That is the value Task 10b
measured by running this generator and `make-golden.mjs` with 10b applied, and Step 7's Python
reproduces it independently. The file is 28 lines, UTF-8. Rows 3-5 are Task 10b's `rowText` for
GE cells, each byte decoded through `geToUnicode` (x3270's `apl2uc`), and every other row is
cp037:

```
# Golden screen. Regenerate with tools/make-golden.mjs; review the diff.
# cursor: 0  oia: X Disconnected
+--------------------------------------------------------------------------------+
| APL GLYPHS                                                                     |
|                                                                                |
| ┌────────┐                                                                     |
| │ ⍺⍴⍳⍵∊⎕ │                                                                     |
| └────────┘                                                                     |
|                                                                                |
| PLAIN ABCXYZ abcxyz 0123456789                                                 |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
|                                                                                |
+--------------------------------------------------------------------------------+
```

If the sha256 is `eaa12021992ae2e5a652da5e43861a3fb78612da1c20b8808cd61a901c73d978` instead, and
rows 3-5 read `EssssssssN`, `e ^·¥©£° e`, `DssssssssM`, the build has no Task 10b: that is the
same bytes decoded through cp037 with no GE mark. Stop; do not commit that golden.

- [ ] **Step 7: Prove the golden is not self-fulfilling**

`make-golden.mjs` and `golden.test.ts`'s `render` are both core, so their agreement proves nothing
about correctness. Derive the same screen independently, from the design table, Python's own
strings and the CP310 code points read from x3270's `apl2uc[]` (`Common/unicode.c:297-330`:
rows `/* 80 */`, `/* 90 */`, `/* a0 */`, `/* b0 */`, `/* c0 */`, `/* d0 */`). Save this OUTSIDE the
repo as `/tmp/indep_golden.py`:

```python
# Independent derivation of packages/fixtures/screens/synthetic-apl-glyphs.txt.
# Uses the fixture's DESIGN (addresses and bytes) and x3270's apl2uc code points, not core.
# Usage: python3 -I /tmp/indep_golden.py > /tmp/apl-golden-py.txt
import sys
# x3270 Common/unicode.c apl2uc[]: the twelve GE bytes this fixture sends.
CP310 = {0xb0: 0x237a, 0xb3: 0x2374, 0xb2: 0x2373, 0xb4: 0x2375, 0xb1: 0x220a, 0x90: 0x2395,
         0xc5: 0x250c, 0xd5: 0x2510, 0xc4: 0x2514, 0xd4: 0x2518, 0xa2: 0x2500, 0x85: 0x2502}
g = lambda b: chr(CP310[b])                             # a GE cell's text
rows = [[' '] * 80 for _ in range(24)]
def put(addr, s):
    for i, ch in enumerate(s):
        a = addr + i
        rows[a // 80][a % 80] = ch
put(1, 'APL GLYPHS')                                    # SF at 0, text from 1
put(161, g(0xc5) + g(0xa2) * 8 + g(0xd5))               # row 3, columns 1-10
put(241, g(0x85) + ' ' + ''.join(g(b) for b in [0xb0, 0xb3, 0xb2, 0xb4, 0xb1, 0x90]) + ' ' + g(0x85))
put(321, g(0xc4) + g(0xa2) * 8 + g(0xd4))               # row 5
put(481, 'PLAIN ABCXYZ abcxyz 0123456789')              # row 7, plain data
out = ['# Golden screen. Regenerate with tools/make-golden.mjs; review the diff.',
       '# cursor: 0  oia: X Disconnected', '+' + '-' * 80 + '+']
out += ['|' + ''.join(r) + '|' for r in rows]
out += ['+' + '-' * 80 + '+']
sys.stdout.buffer.write(('\n'.join(out) + '\n').encode('utf-8'))
```

```
python3 -I /tmp/indep_golden.py | sha256sum
python3 -I /tmp/indep_golden.py | diff - packages/fixtures/screens/synthetic-apl-glyphs.txt && echo SAME
```

Expected: the sha256 is `0e023d30e0bf10f332831e8925fbbeaaecad1989b9071b55b262f0b94ec1068a`
(measured while planning: this script's output hashes to it), and then `SAME`. Any diff means the
generator's addresses, the SBA/RA encoding, core's replay, or 10b's GE mark or text rule
disagree with the design. Fix the generator or report the core defect; never edit the Python to
match. (The script writes UTF-8 bytes itself, so the result does not depend on the shell's
locale.)

This proves the addresses, the RA stop and fill, the plain text, and that every GE cell reaches
`rowText` marked and decoded through CP310. It does not prove the DRAWING: that is Step 2's last
canvas test, which compares each GE cell's glyph with its hand-worked page-1 CG code.

- [ ] **Step 8: Run the tests and the typecheck, and watch them pass**

```
npm run build
npm test -- packages/core/test/golden.test.ts packages/canvas/test/aplFixture.test.ts
npm run typecheck:tests
```

(The build is needed because the canvas test reads `@tn3270/core` through its `dist/` and the
seven atlases from `packages/canvas/dist/`.) Expected: every test in both files passes.
`golden screens` now includes `replays synthetic-apl-glyphs.trace to its golden screen`, the
eight `synthetic APL panel specifics` tests pass, and the five canvas tests pass. The typecheck
exits 0. Then run the whole suite, `npm test`. The only change in the total is the fourteen new
tests: one golden case, eight core, five canvas.

- [ ] **Step 9: Commit**

```
git add packages/core/tools/make-apl-fixture.mjs \
  packages/fixtures/traces/synthetic-apl-glyphs.trace \
  packages/fixtures/screens/synthetic-apl-glyphs.txt \
  packages/core/test/golden.test.ts \
  packages/canvas/test/aplFixture.test.ts
git commit -F - <<'EOF'
fixtures: a synthetic APL trace with GE orders, and its screen golden

synthetic-apl-glyphs.trace sends alpha, rho, iota, omega, epsilon and quad
behind Graphic Escape orders. GE cells draw from the font's page 1, so
these are CG 314/313/285/464/284/312, which only the 3270 font has; in the
other six fonts they show the bake-time fill. A box drawn from GE
line-drawing codes surrounds them (every font has those), so one picture
shows filled and native glyphs side by side. A line of plain text follows.
The RA order carries a GE fill. The generator is in core/tools, beside the
ISPF one.

The golden's box and APL rows read as x3270's CP310 text (apl2uc), which is
what rowText, the TUI and copy give for a GE cell. The golden was derived a
second time in Python from the design and apl2uc's code points, and
matches.

The tests pin the buffer by hand-worked address, which cells carry the GE
mark, their CP310 text, the GE token list, the font coverage that makes the
fixture worth drawing, and that drawList draws every GE cell at its page-1
code in all seven atlases.

Generated with AI

Co-Authored-By: SLAC AI
EOF
```

- [ ] **Step 10: Controls (after the commit; each one is reverted from git)**

Controls B and E edit core's `src/`, which core tests read directly, so they run only the core
file and need no build. Controls C, D and F touch files the canvas test reads directly (a BDF, the
test itself, `src/drawlist.ts`), so none needs a build either. Control A edits the trace, which
both files read.

Control A: the trace drifts. In `packages/fixtures/traces/synthetic-apl-glyphs.trace`, change the
first `08 b0` (on the line `0.000 < 08 d5 11 c3 f1 08 85 40 08 b0 08 b3 08 b2 08 b4`) to `08 c1`.
Then run:

```
npm test -- packages/core/test/golden.test.ts packages/canvas/test/aplFixture.test.ts
```

Expected failures, and only these five:
- `replays synthetic-apl-glyphs.trace to its golden screen`: row 4 has `⁼` (U+207C, `apl2uc[c1]`)
  where `⍺` was.
- `puts alpha rho iota omega epsilon quad between two bars on row 4`: index 2 is `'c1'`, not
  `'b0'`.
- `decodes the box and the APL row through CP310, in rowText and in resolve()`: the same `⁼` in
  row 4.
- `sends exactly these Graphic Escapes, in this order`: `'GE c1'` where `'GE b0'` was.
- `draws every GE cell from page 1 in every baked font, and the plain spaces from page 0`, at
  `3270 cell 243 draws CG 314`: GE `c1` draws CG `0x100 | ebc2cg0[c1]` = 0x1a0 = 416.

`marks exactly the GE cells ...` still passes: cell 243 is still GE, only its byte changed.
Restore it with `git checkout -- packages/fixtures/traces/synthetic-apl-glyphs.trace`.

Control B: RA's GE fill is mis-parsed. In `packages/core/src/stream/parse.ts`, in `case Order.RA`,
find:

```ts
        if (record[i] === Order.GE) {
```

and change it to `if (false && record[i] === Order.GE) {`. Run
`npm test -- packages/core/test/golden.test.ts`. Expected: `puts the box top on row 3…` and
`puts the box bottom on row 5` fail with `'08'` at indexes 1-8 and `'a2'` at index 9 (the real
fill leaks out as a data byte at 170 or 330). `leaves the cells beside the box empty` fails with
`'d5'` at 171 and `'d4'` at 331 (the closing corners pushed one cell right).
`marks exactly the GE cells ...` fails (162-170 and 322-330 are now plain, and 171 and 331 are
GE), `decodes the box and the APL row ...` fails on row 3, and the golden case fails. Restore it
with `git checkout -- packages/core/src/stream/parse.ts`.

Control C: a font that HAS APL. Copy one font over another:
`cp packages/canvas/assets/3270.bdf packages/canvas/assets/3270gt16.bdf`. Do NOT build, because
the bake would read it. Run `npm test -- packages/canvas/test/aplFixture.test.ts`. Expected:
`uses APL codes that 3270 has and each other font lacks` fails with
`3270gt16 CG 314 (GE b0): expected true to be false`, and nothing else: the page-1 drawing test
reads the baked `dist/` atlases, which still come from the real `3270gt16.bdf`. Restore it with
`git checkout -- packages/canvas/assets/3270gt16.bdf`.

Control D: a wrong hand number. In `aplFixture.test.ts`, change `[0xb3, 313, 'apl_rho']` to
`[0xb3, 314, 'apl_rho']`. Expected: `names, for each GE byte, the 3270 glyph x3270 draws for it`
fails with `GE b3 -> CG 314 should be apl_rho`. Restore it with
`git checkout -- packages/canvas/test/aplFixture.test.ts`.

Control E: the GE order does not mark its cell (Task 10b's mark, undone). In
`packages/core/src/stream/execute.ts`, `case 'ge'`, change
`screen.setChar(addr, token.ebcdic, true);` to `screen.setChar(addr, token.ebcdic);`. Run
`npm test -- packages/core/test/golden.test.ts`. Expected failures, and only these three:
`replays synthetic-apl-glyphs.trace to its golden screen` (rows 3-5 show cp037 for the corners,
the vertical bars and the APL row, `E`, `N`, `e`, `^·¥©£°`, `D`, `M`, while the RA-filled bars
stay `─`), `marks exactly the GE cells ...`, and `decodes the box and the APL row ...`. The six
buffer, field and plain-text tests pass: the bytes are unchanged. Restore it with
`git checkout -- packages/core/src/stream/execute.ts`.

Control F: GE cells draw from page 0 again. In `packages/canvas/src/drawlist.ts`, in `glyphFor`,
delete the four-line `if (raw.ge === true && raw.ebcdic !== 0x00) { ... }` block. Run
`npm test -- packages/canvas/test/aplFixture.test.ts`. Expected: only
`draws every GE cell from page 1 in every baked font, and the plain spaces from page 0` fails,
first at `3270 cell 161 draws CG 420` (GE `c5` drew page 0's code for cp037 `c5`, `E`). Restore
it with `git checkout -- packages/canvas/src/drawlist.ts`.

These failure lists are hand-worked from the code as Tasks 10b and 11 write it, not measured with
10b applied. If a run differs, believe the run, find out why, and record it in the task report.

After all six controls, `git status --short` must show nothing under `packages/`. Then rerun
`npm test -- packages/core/test/golden.test.ts packages/canvas/test/aplFixture.test.ts` and
expect everything to pass.

---

### Task 12: Goldens: per-font GUI shots, the Xvfb screen, pinned cases, browser `-efont` case

**Depends on:** Task 1 (`BdfFont.descent`), Task 2 (`fillGlyph`, which the APL pixel test calls),
Task 4 (seven atlases baked and bundled, the fill at bake time), Task 7 (`-efont` and `-scale` in
the GUI), Task 9 (the GUI draws the `-efont` font), Task 10 (gateway `-efont`), Task 10b (GE cells
marked in core and drawn from page 1) and Task 11 (`packages/fixtures/traces/synthetic-apl-glyphs.trace`).

**The APL goldens, and why these three fonts.** Task 10b makes a GE cell draw CG
`0x100 | ebcdicToCg(byte)` (x3270/screen.c:1442-1446), so Task 11's `synthetic-apl-glyphs.trace`
now puts page-1 codes on screen: its row 4 (addresses 243-248) is alpha rho iota omega epsilon
quad, codes 314 313 285 464 284 312, which only `3270` has, and its box (161-170, 241, 250,
321-330) is page-1 line drawing that every font has. Three cases replay it, each at `-scale 1`:

| case | font | cell | capture | what it shows |
|---|---|---|---|---|
| `synthetic-apl-font-3270` | 3270 | 9x14 | 720x350 | the native APL glyphs; the reference |
| `synthetic-apl-font-3270gt16` | 3270gt16 | 9x16 | 720x400 | the EXACT half of the fill rule: k=1 gives 9k = 9 and 14k <= 16, placed on the baseline |
| `synthetic-apl-font-3270gt24` | 3270gt24 | 14x24 | 1120x600 | the STRETCH half: no whole k gives 9k = 14 |

`3270gt32` (exact at k=2) is not added: it is the exact rule again, Task 4's `bake.test.ts` pins
its 2x pixels, and its 1440x800 capture is the slowest. `3270gt8`, `3270-12` and `3270-20` are
the stretch again. Spec Amendment 7 asks for "one screen with APL in a non-APL font"; these give
one per half of the rule.

A golden hash alone would accept whatever the first `--update` drew, so the committed APL PNGs
are also judged pixel by pixel against an expectation computed independently of the renderer
(`goldens.test.ts`, "draws GE cells from page 1 ..."). For each of the three, the test decodes three
cells of row index 3 at scale 1 (cell `(col, row)` at `x = col * width`, `y = row * height`,
`drawlist.ts:148-149`) and compares their ink with BDF glyphs:
- cell 242 (column 2), a plain space: no ink;
- cell 241 (column 1), GE `85`: the font's OWN `apl_midvbar`, CG 388 (the native half);
- cell 243 (column 3), GE `b0`: in `3270`, its own `apl_alpha`, CG 314; in `3270gt16` and
  `3270gt24`, which lack 314, `fillGlyph(3270's 314, 3270, font)`, the bake's fill.

Ink is "not the background colour", with the background read from cell 242's top-left pixel. The
cursor is at address 0 (Erase/Write and no IC), the field from 80 is protected and normal, so
nothing else draws in those cells. Step 18 shows the pixel test failing on a wrong capture, and
the harness failing on a wrong drawing.

The golden names follow the existing pattern `<short fixture>-font-<font>`, as
`synthetic-ispf-font-<font>` replays `synthetic-ispf-like.trace`. Task 14 already quotes
`synthetic-apl-font-3270` and `synthetic-apl-font-3270gt24`.

**Golden names (consumed by Task 13 and Task 14).** This task commits exactly these twelve cases,
in this order, as `packages/gui/test/golden/<name>.{png,sha256}`; no other name, and no rename:

| name | trace | extraArgv | size | consumed by |
|---|---|---|---|---|
| `synthetic-ispf` | `synthetic-ispf-like.trace` | (none) | 720x350 | existing; `browser-shot.mjs` |
| `synthetic-ispf-green` | `synthetic-ispf-like.trace` | `-scheme green` | 720x350 | existing |
| `synthetic-ispf-font-3270` | `synthetic-ispf-like.trace` | `-efont 3270 -scale 1` | 720x350 | |
| `synthetic-ispf-font-3270gt8` | `synthetic-ispf-like.trace` | `-efont 3270gt8 -scale 1` | 400x200 | |
| `synthetic-ispf-font-3270-12` | `synthetic-ispf-like.trace` | `-efont 3270-12 -scale 1` | 560x300 | |
| `synthetic-ispf-font-3270gt16` | `synthetic-ispf-like.trace` | `-efont 3270gt16 -scale 1` | 720x400 | Task 13 (Bigger from 3270) |
| `synthetic-ispf-font-3270-20` | `synthetic-ispf-like.trace` | `-efont 3270-20 -scale 1` | 800x500 | Task 13 (View -> Font); `browser-shot.mjs` |
| `synthetic-ispf-font-3270gt24` | `synthetic-ispf-like.trace` | `-efont 3270gt24 -scale 1` | 1120x600 | |
| `synthetic-ispf-font-3270gt32` | `synthetic-ispf-like.trace` | `-efont 3270gt32 -scale 1` | 1440x800 | |
| `synthetic-apl-font-3270` | `synthetic-apl-glyphs.trace` | `-efont 3270 -scale 1` | 720x350 | Task 14 |
| `synthetic-apl-font-3270gt16` | `synthetic-apl-glyphs.trace` | `-efont 3270gt16 -scale 1` | 720x400 | Task 14 |
| `synthetic-apl-font-3270gt24` | `synthetic-apl-glyphs.trace` | `-efont 3270gt24 -scale 1` | 1120x600 | Task 14 |

`task-13.md` already uses `synthetic-ispf-font-3270gt16` and `synthetic-ispf-font-3270-20`, with
these sizes and argv, and looks them up in `goldens.mjs`'s `CASES` by `name`.

**What this task changes, and why the Xvfb screen does not.** Spec Amendment item 7 says the
font goldens need a larger Xvfb screen. **Measured on 2026-12-01, they do not, so `xvfb.mjs` is
NOT modified** (the plan's file table and a note under it record this; if the table still names
`xvfb.mjs` or "larger screen" for this task, the table is stale, not this task). The measurements below were made at `37b3d22` with a
throwaway copy of the tree. In the copy, `canvas/dist/atlas.{bin,json}` were re-baked from each
x3270 BDF (not filled, which does not matter for a trace with no APL). The GUI ran under a private
Xvfb with no window manager, as both the harness and CI's `xvfb-run` have:

| screen | argv | capture | raw-bitmap sha256 (16) |
|---|---|---|---|
| 1280x1024 | `3270gt32` atlas, `-scale 1` | 1440x800 | `92e29fb77ca63997` |
| 1440x900, 1600x900, 1600x1000 | same | 1440x800 | `92e29fb77ca63997` |
| 1280x1024 | `3270` (real dist), Fit | 720x350 | `0e327b1504bc1f6f` (= the committed golden) |
| 1600x900, 1680x1050 | same | 720x350 | `0e327b1504bc1f6f` |
| 1920x1080, 1920x1200, 2560x1600 | same | **1440x700** | `413be2127f6fa47e` |

So a window wider than the screen is captured whole and byte-identical: `3270gt32` at 1x needs
no larger screen. A larger screen for every harness would also be a real cost. From 1920 wide up,
Fit draws the two existing goldens at scale 2, so they would change. Screens up to 1680x1050 keep
them, but every harness (`select`, `keys` and the rest) would move to a screen nobody has
measured. Task 6's "lists the 1280x1024 Xvfb screen" test and Task 9's smoke numbers also
assume 1280x1024. CI's `xvfb-run -s "-screen 0 1280x1024x24"` (package.yml) and an
already-running `:99` started by an earlier harness (which `ensureDisplay()` reuses whatever its
size) would also have to change or be detected. A per-harness screen is possible (Task 13 adds
`privateDisplay` for its ladder), but these cases do not need one: at `-scale 1` the drawn size
does not depend on the screen, and a 1440x800 window was measured to capture whole on 1280x1024.
**Decision: keep 1280x1024 everywhere.**
Give each case the capture size it must produce, and make `shot.mjs` fail with
`drew WxH, the case expects WxH` when the size is wrong. A clamped window, a wrong font or a
wrong scale is then reported as what it is, not as "pixels differ".

The same measurements found two more defects that this task fixes:
- **The blank-capture floor is wrong in both directions at the new sizes.** A renderer that throws
  on load captured **723 bytes** at 400x200 and **5,210 bytes** at 1440x800. The real `3270gt8`
  screen is **1,114 bytes** and the real `3270gt32` screen is **6,335**. With the 1500-byte floor in
  `shot.mjs:166`, the real `3270gt8` golden fails and a blank 1440x800 passes. The decoded colour
  count does not depend on size: both blank captures have **1** colour, and the real screens have
  3 to 5 (`synthetic-ispf.png` 5, `synthetic-ispf-green.png` 3, gt8 5, gt32 5). The floor is
  replaced by "fewer than 2 colours is blank". The colours are read with the repo's existing
  decoder, `decodePng` in `scripts/smoke-lib.mjs:332-375` (8-bit RGB/RGBA, non-interlaced, filters
  0-4, any number of IDAT chunks; it throws `CheckFailed`, an `Error`, on anything else). It is
  already what `install-smoke` and `package-checks` judge the same `synthetic-ispf` golden with,
  and `connect.mjs` already imports `smoke-lib.mjs`, whose imports are node built-ins only and
  whose top level only defines constants. A second decoder here could drift from it, so none is
  written. Chromium writes 8-bit RGB, colour type 2, one to three IDAT chunks.
- **Saved preferences reach the goldens.** A `preferences.json` of `{"scheme":"green"}` in the
  `--user-data-dir` turned the default case's hash into the green golden's (`f1d7850620cbfcd1`).
  So each run now gets a fresh private profile.

**Files:**
- Create: `packages/gui/scripts/goldens.mjs`. It holds `CASES` (moved out of `shot.mjs:70-106`,
  with the deleted-keypad note, plus the ten new cases), `GOLDEN_DIR`, and two small wrappers over
  `smoke-lib.mjs`'s `decodePng`: `pngShape(path)` (size and colour count) and
  `pngCrop(path, x, y, width, height)` (a rectangle of `r,g,b` pixels, for the APL pixel test). It
  is pure: importing it starts nothing.
- NOT modified: `scripts/smoke-lib.mjs` (imported only; Step 17 mutates it temporarily).
- NOT modified, mutated temporarily in Step 18 only: `packages/canvas/scripts/build-atlas.mjs`
  (Task 4) and `packages/canvas/src/drawlist.ts` (Task 10b).
- Create: `packages/gui/scripts/goldens.d.mts` (types, as `xvfb.d.mts` does for `xvfb.mjs`).
- Create: `packages/gui/test/goldens.test.ts`.
- Modify (rewrite, 196 lines): `packages/gui/scripts/shot.mjs`.
- Modify: `packages/gui/test/shot-flags.test.ts`. Add the import (line 4), edit two tests (lines
  50-55 and 77-86) and add three tests after line 106.
- Modify: `packages/core/test/workflow.test.ts:365`. `NOT_HARNESSES` gains `'goldens'`, because
  every other `.mjs` in `packages/gui/scripts` must be in CI's harness loop, and `goldens.mjs` is
  not a harness.
- Create (20 files): `packages/gui/test/golden/{synthetic-ispf-font-3270,synthetic-ispf-font-3270gt8,
  synthetic-ispf-font-3270-12,synthetic-ispf-font-3270gt16,synthetic-ispf-font-3270-20,
  synthetic-ispf-font-3270gt24,synthetic-ispf-font-3270gt32,synthetic-apl-font-3270,
  synthetic-apl-font-3270gt16,synthetic-apl-font-3270gt24}.{png,sha256}`: the ten new names of
  the "Golden names" table above.
- Modify (rewrite, 243 lines): `packages/web/scripts/browser-shot.mjs`.
- Create: `packages/web/test/browser-shot-flags.test.ts`.
- NOT modified: `packages/gui/scripts/xvfb.mjs`, `xvfb.d.mts`, `.github/workflows/package.yml`.

**Existing tests that change (expected edits, not regressions):**
- `shot-flags.test.ts`:
  - "takes its goldens from a REPLAYED TRACE" no longer finds `synthetic-ispf-like.trace` in
    `shot.mjs`, because the trace paths moved to `goldens.mjs`. It now pins
    `TN3270_GUI_REPLAY: kase.trace`.
  - "threads a case's extraArgv" pinned `extraArgv: ['-scheme'` as text in `shot.mjs`. It now
    reads the green case from `CASES`.
  - 10 tests become 13.
- `workflow.test.ts`: same test count. One set gains a member.

**Hand-worked sizes.** Each size is 80 columns × the cell width by 25 rows (24 plus the OIA) × the
cell height, at scale 1:

| font | cell | capture |
|---|---|---|
| 3270 | 9x14 | 720x350 |
| 3270gt8 | 5x8 | 400x200 |
| 3270-12 | 7x12 | 560x300 |
| 3270gt16 | 9x16 | 720x400 |
| 3270-20 | 10x20 | 800x500 |
| 3270gt24 | 14x24 | 1120x600 |
| 3270gt32 | 18x32 | 1440x800 |

- [ ] **Step 1: Check the preconditions and the baseline**

Run:
```bash
cd /home/a/athor/git/tn3270 && npm run build && ls packages/canvas/dist/atlas-*.json | wc -l \
  && rg -n "'-efont'" packages/gui/src/args.ts packages/web/src/args.ts \
  && rg -n "export function decodePng\(path\)" scripts/smoke-lib.mjs \
  && rg -n "export function fillGlyph" packages/canvas/src/fillGlyph.ts \
  && rg -n "readonly descent: number" packages/canvas/src/bdf.ts \
  && rg -n "setChar\(addr, token.ebcdic, true\)" packages/core/src/stream/execute.ts \
  && rg -n "glyphFor\(raw, toCp037, atlas\)" packages/canvas/src/drawlist.ts \
  && rg -n "glyph = fillGlyph\(base.glyphs.get\(code\), base, font\);" packages/canvas/scripts/build-atlas.mjs \
  && ls packages/fixtures/traces/synthetic-apl-glyphs.trace packages/fixtures/screens/synthetic-apl-glyphs.txt
```
Expected:
- the build succeeds;
- `7` (atlases);
- at least one `'-efont'` hit in each `args.ts`;
- one `decodePng` hit (about line 333);
- one hit each for `fillGlyph` (Task 2), `descent` (Task 1), the GE `setChar` and `glyphFor`
  (Task 10b), and the bake's fill line (Task 4; Step 18 mutates that exact line);
- both Task 11 fixture paths listed.

If anything differs, stop: an earlier task has not landed.

Run: `node packages/gui/scripts/shot.mjs`
Expected: `ok       synthetic-ispf`, `ok       synthetic-ispf-green`, `2/2 goldens matched`, exit 0.
This is the baseline the two existing goldens must keep through this task. Never pass `--update`
to "fix" one of them.

- [ ] **Step 2: Write the failing test for the case list and the PNG reader**

Create `packages/gui/test/goldens.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { parseBdf, type Glyph } from '../../canvas/src/bdf.js';
import { fillGlyph } from '../../canvas/src/fillGlyph.js';
import { CASES, GOLDEN_DIR, pngCrop, pngShape } from '../scripts/goldens.mjs';

/**
 * The screenshot goldens' case list, the committed files it names, and the PNG reader that judges a
 * capture blank or wrongly sized. `shot.mjs` itself needs Xvfb and cannot run here; what it is
 * driven BY can.
 */

/**
 * A PNG FILE built from rows that are ALREADY FILTERED: each row's first byte is its filter type.
 * The filtered bytes below were worked by hand, so a decoder that unfilters wrongly reads different
 * pixels. CRCs are written as zero: `decodePng` does not check them. Written to a fresh temp
 * directory because `pngShape` takes a path, as `smoke-lib.mjs`'s `decodePng` does.
 */
const pngDir = mkdtempSync(join(tmpdir(), 'tn3270-goldens-test-'));
let pngCount = 0;
function png(width: number, height: number, type: number, rows: readonly (readonly number[])[], interlace = 0): string {
  const chunk = (kind: string, data: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(kind, 4, 'latin1');
    return Buffer.concat([head, data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = type;
  ihdr[12] = interlace;
  const path = join(pngDir, `${pngCount++}.png`);
  writeFileSync(path, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.from(rows.flat()))),
    chunk('IEND', Buffer.alloc(0)),
  ]));
  return path;
}

describe('pngShape (smoke-lib decodePng, counted)', () => {
  it('reads the size from IHDR and counts distinct colours (filter None)', () => {
    // Row 0: (1,1,1) (2,2,2) (3,3,3); row 1: (1,1,1) three times. Three colours.
    const shape = pngShape(png(3, 2, 2, [[0, 1, 1, 1, 2, 2, 2, 3, 3, 3], [0, 1, 1, 1, 1, 1, 1, 1, 1, 1]]));
    expect(shape).toEqual({ width: 3, height: 2, colours: 3 });
  });

  it('unfilters Sub and Paeth', () => {
    // Row 0, Sub: (10,20,30), then +0 -> (10,20,30).
    // Row 1, Paeth. Pixel 0: a=0, b=(10,20,30), c=0, so p = b and the bytes 0 decode to (10,20,30).
    // Pixel 1: a = b = c = (10,20,30), so p = a and 190,80,20 decode to (200,100,50).
    // Two colours. A Paeth that predicted 0 reads (0,0,0) and (190,80,20): three.
    const shape = pngShape(png(2, 2, 2, [[1, 10, 20, 30, 0, 0, 0], [4, 0, 0, 0, 190, 80, 20]]));
    expect(shape).toEqual({ width: 2, height: 2, colours: 2 });
  });

  it('reads a uniform image as ONE colour whatever the filters (Up, Average)', () => {
    // All (7,7,7). Row 1, Up: zeros. Row 2, Average: pixel 0 predicts (0+7)>>1 = 3, so the byte is 4;
    // pixel 1 predicts (7+7)>>1 = 7, so the byte is 0. One colour means blank to shot.mjs.
    const shape = pngShape(png(2, 3, 2, [[1, 7, 7, 7, 0, 0, 0], [2, 0, 0, 0, 0, 0, 0], [3, 4, 4, 4, 0, 0, 0]]));
    expect(shape).toEqual({ width: 2, height: 3, colours: 1 });
  });

  it('reads RGBA by its RGB: alpha does not make a colour distinct', () => {
    // decodePng's px strings are `r,g,b`. Chromium's captures are opaque RGB, so this costs nothing,
    // and it pins that a capture differing only in alpha would still read as blank.
    const shape = pngShape(png(2, 1, 6, [[0, 1, 2, 3, 255, 1, 2, 3, 0]]));
    expect(shape).toEqual({ width: 2, height: 1, colours: 1 });
  });

  it('refuses what it cannot decode rather than guessing', () => {
    expect(() => pngShape(png(1, 1, 3, [[0, 0]]))).toThrow('PNG depth 8, colour type 3, interlace 0');
    expect(() => pngShape(png(1, 1, 2, [[0, 0, 0, 0]], 1))).toThrow('PNG depth 8, colour type 2, interlace 1');
    const gif = join(pngDir, 'not.png');
    writeFileSync(gif, `GIF89a${'x'.repeat(40)}`);
    expect(() => pngShape(gif)).toThrow('is not a PNG (no IHDR)');
  });

  it('reads real Chromium captures: the two committed goldens, colours pinned', () => {
    // MEASURED 2026-12-01 with decodePng: 5 and 3 colours. Pinned EXACTLY, because a bound (>= 2)
    // passes a decoder that mis-unfilters real rows: with Paeth predicting 0 these read 9 and 5,
    // with Up predicting 0 they read 14 and 15.
    expect(pngShape(join(GOLDEN_DIR, 'synthetic-ispf.png'))).toEqual({ width: 720, height: 350, colours: 5 });
    expect(pngShape(join(GOLDEN_DIR, 'synthetic-ispf-green.png'))).toEqual({ width: 720, height: 350, colours: 3 });
  });
});

describe('pngCrop (smoke-lib decodePng, a rectangle of it)', () => {
  it('returns the rectangle row by row as r,g,b strings, and refuses one outside the image', () => {
    // 3x2, filter None: row 0 (1,1,1) (2,2,2) (3,3,3); row 1 (4,4,4) (5,5,5) (6,6,6).
    const path = png(3, 2, 2, [[0, 1, 1, 1, 2, 2, 2, 3, 3, 3], [0, 4, 4, 4, 5, 5, 5, 6, 6, 6]]);
    expect(pngCrop(path, 1, 0, 2, 2)).toEqual([['2,2,2', '3,3,3'], ['5,5,5', '6,6,6']]);
    expect(pngCrop(path, 0, 1, 1, 1)).toEqual([['4,4,4']]);
    expect(() => pngCrop(path, 2, 0, 2, 1)).toThrow('crop 2x1 at 2,0 is outside 3x2');
    expect(() => pngCrop(path, 0, 1, 1, 2)).toThrow('crop 1x2 at 0,1 is outside 3x2');
  });
});

describe('the golden case list', () => {
  const ISPF = 'synthetic-ispf-like.trace';
  const APL = 'synthetic-apl-glyphs.trace';
  const scale1 = (font: string): string[] => ['-efont', font, '-scale', '1'];

  it('is exactly these cases, in this order, at these hand-worked sizes', () => {
    // 80 columns x cell width by 25 rows (24 + OIA) x cell height, at scale 1.
    expect(CASES.map((k) => [k.name, basename(k.trace), k.size, k.extraArgv ?? []])).toEqual([
      ['synthetic-ispf', ISPF, '720x350', []],
      ['synthetic-ispf-green', ISPF, '720x350', ['-scheme', 'green']],
      ['synthetic-ispf-font-3270', ISPF, '720x350', scale1('3270')],
      ['synthetic-ispf-font-3270gt8', ISPF, '400x200', scale1('3270gt8')],
      ['synthetic-ispf-font-3270-12', ISPF, '560x300', scale1('3270-12')],
      ['synthetic-ispf-font-3270gt16', ISPF, '720x400', scale1('3270gt16')],
      ['synthetic-ispf-font-3270-20', ISPF, '800x500', scale1('3270-20')],
      ['synthetic-ispf-font-3270gt24', ISPF, '1120x600', scale1('3270gt24')],
      ['synthetic-ispf-font-3270gt32', ISPF, '1440x800', scale1('3270gt32')],
      ['synthetic-apl-font-3270', APL, '720x350', scale1('3270')],
      ['synthetic-apl-font-3270gt16', APL, '720x400', scale1('3270gt16')],
      ['synthetic-apl-font-3270gt24', APL, '1120x600', scale1('3270gt24')],
    ]);
    // No case types keys: shot.mjs's `?? ''` default then covers all of them.
    expect(CASES.filter((k) => k.keys !== undefined)).toEqual([]);
  });

  it('replays only committed traces under packages/fixtures/traces', () => {
    for (const k of CASES) {
      expect(basename(dirname(k.trace)), k.name).toBe('traces');
      expect(basename(dirname(dirname(k.trace))), k.name).toBe('fixtures');
      expect(existsSync(k.trace), k.trace).toBe(true);
    }
  });

  it('has a committed .png and .sha256 for every case, and nothing else in the golden directory', () => {
    // A missing golden makes shot.mjs FAIL now (it used to write one and pass). This
    // is the fast-gate half: CI never even reaches the harness with a golden missing.
    expect(readdirSync(GOLDEN_DIR).sort()).toEqual(
      CASES.flatMap((k) => [`${k.name}.png`, `${k.name}.sha256`]).sort());
  });

  it("has each committed PNG at its case's size, and none of them blank", () => {
    for (const k of CASES) {
      const shape = pngShape(join(GOLDEN_DIR, `${k.name}.png`));
      expect(`${shape.width}x${shape.height}`, k.name).toBe(k.size);
      expect(shape.colours, k.name).toBeGreaterThanOrEqual(2);
    }
  });

  it('draws `-efont 3270 -scale 1` byte-identical to the default case', () => {
    // On the 1280x1024 Xvfb screen Fit is 1 for 720x350 (80% is 1024x819), and 3270 is the default
    // font, so naming both must change nothing. If it does, -efont or -scale has a side effect.
    const hash = (n: string): string => readFileSync(join(GOLDEN_DIR, `${n}.sha256`), 'utf8').trim();
    expect(hash('synthetic-ispf')).toMatch(/^[0-9a-f]{64}$/);
    expect(hash('synthetic-ispf-font-3270')).toBe(hash('synthetic-ispf'));
  });
  // No "every font hashes differently" test: each font case already has its own pinned size,
  // checked against its PNG above, and raw bitmaps of different sizes cannot share a hash, so such
  // a test could fail only after the size test had.
});

/**
 * THE APL GOLDENS, JUDGED BY PIXEL, NOT ONLY BY HASH. A hash says the capture matches whatever the
 * first `--update` drew. These say what it must have drawn, computed without the renderer: from the
 * BDFs and the bake's own fill rule (`fillGlyph`, Task 2).
 *
 * `synthetic-apl-glyphs.trace` (Task 11) puts, on row index 3: address 241 GE 85 (apl_midvbar, CG
 * 388, which every font has), 242 a plain space, 243 GE b0 (apl_alpha, CG 314, which only 3270
 * has). Task 10b draws a GE byte at CG 0x100 | ebc2cg0[byte] (x3270/screen.c:1442-1446). At scale
 * 1, cell (col, row) is at x = col * width, y = row * height (drawlist.ts). The cursor is at 0 and
 * the field from 80 is protected and normal, so nothing else draws in these cells.
 */
describe('the APL goldens draw GE cells from page 1, filled from 3270 where the font lacks APL', () => {
  const assets = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'canvas', 'assets');
  const bdf = (name: string) => parseBdf(readFileSync(join(assets, `${name}.bdf`), 'utf8'));
  const base = bdf('3270');
  const ROW = 3;
  const VBAR = 388;   // GE 85, apl_midvbar
  const ALPHA = 314;  // GE b0, apl_alpha
  const pic = (g: Glyph): string[] => g.rows.map((r) => [...r].join(''));

  for (const font of ['3270', '3270gt16', '3270gt24'] as const) {
    it(`synthetic-apl-font-${font}: a space, the font's own bar, and 3270's alpha as the bake fills it`, () => {
      const f = bdf(font);
      const path = join(GOLDEN_DIR, `synthetic-apl-font-${font}.png`);
      const cell = (col: number): string[][] => pngCrop(path, col * f.width, ROW * f.height, f.width, f.height);
      const bg = cell(2)[0]![0]!;
      const ink = (col: number): string[] => cell(col).map((r) => r.map((p) => (p === bg ? '0' : '1')).join(''));

      // 242, a plain space: background only. Also proves the cell grid is where this test reads it.
      expect(ink(2)).toEqual(Array.from({ length: f.height }, () => '0'.repeat(f.width)));
      // 241, GE 85: the font's NATIVE page-1 glyph (every font has 388).
      expect(f.glyphs.has(VBAR), `${font} has CG ${VBAR}`).toBe(true);
      expect(ink(1)).toEqual(pic(f.glyphs.get(VBAR)!));
      // 243, GE b0: 3270's own alpha; in a font without it, the bake's fill of 3270's
      // (exact on the baseline in 3270gt16, stretched in 3270gt24).
      expect(f.glyphs.has(ALPHA), `${font} has CG ${ALPHA}`).toBe(font === '3270');
      const alpha = base.glyphs.get(ALPHA)!;
      const want = font === '3270' ? alpha : fillGlyph(alpha, base, f);
      expect(ink(3)).toEqual(pic(want));
      // Not vacuous: the expected alpha has ink, and differs from the bar.
      expect(pic(want).join('')).toMatch(/1/);
      expect(pic(want)).not.toEqual(pic(f.glyphs.get(VBAR)!));
    });
  }
});
```

- [ ] **Step 3: Run it and watch it fail**

Run: `npm test -- packages/gui/test/goldens.test.ts`
Expected: the file fails to load. The message is
`Failed to load url ../scripts/goldens.mjs ... Does the file exist?`, and no test runs.

- [ ] **Step 4: Create `goldens.mjs` and its types**

Create `packages/gui/scripts/goldens.mjs`:

```js
/**
 * The screenshot goldens: WHAT is photographed (`CASES`), WHERE the goldens live (`GOLDEN_DIR`),
 * and the PNG readers: `pngShape`, which both `shot.mjs` and `web/scripts/browser-shot.mjs` judge a
 * capture with, and `pngCrop`, which `gui/test/goldens.test.ts` reads the APL goldens' cells with.
 * Both are `scripts/smoke-lib.mjs`'s `decodePng`, which `install-smoke` and `package-checks`
 * already judge the same goldens with, so there is one PNG decoder, not two.
 *
 * NOT A HARNESS: importing it starts nothing, which is why `goldens.test.ts` can pin the case list
 * exactly and why `packages/core/test/workflow.test.ts` lists it in `NOT_HARNESSES`.
 *
 * ## EACH CASE STATES THE SIZE IT MUST DRAW
 *
 * 80 columns x the cell width by 25 rows (24 + OIA) x the cell height, at the case's scale. A
 * capture of any other size is a wrong font, a wrong scale or a clamped window, and `shot.mjs`
 * says so instead of "pixels differ".
 *
 * ## THE SCREEN STAYS 1280x1024 (MEASURED 2026-12-01)
 *
 * Under Xvfb with no window manager -- the harness's own and CI's `xvfb-run` -- a 1440x800 window
 * (3270gt32 at 1x) on a 1280x1024 screen captured the same raw-bitmap hash as on 1440x900,
 * 1600x900 and 1600x1000 screens. A larger screen was therefore not needed, and it would not be
 * free: from 1920 wide, Fit draws the two oldest goldens at scale 2 (1440x700). If `size` ever
 * disagrees on another box, measure the window before changing anything here.
 *
 * ## EVERY FONT AT -scale 1, NOT AT FIT
 *
 * Fit depends on the screen (80% of it). `-scale 1` does not, as long as the window may exceed the
 * screen (above). `synthetic-ispf-font-3270` must equal `synthetic-ispf` byte for byte: on this
 * screen Fit IS 1 for 720x350, and 3270 is the default font. `goldens.test.ts` pins that.
 *
 * ## APL IN THREE FONTS
 *
 * `synthetic-apl-glyphs.trace` sends APL and a line-drawing box behind Graphic Escapes, which draw
 * from page 1 (x3270/screen.c:1442-1446). Only 3270 has APL; the others borrow it at bake time
 * (`canvas/src/fillGlyph.ts`). 3270 is the reference, 3270gt16 the EXACT half of the fill rule
 * (9x14 fits 9x16 at 1x, on the baseline), 3270gt24 the STRETCH half (no whole k gives 9k = 14).
 * `goldens.test.ts` checks the committed PNGs' cells against the BDFs and `fillGlyph`, so these
 * goldens are not merely whatever the first `--update` drew.
 *
 * The names are final: Task 13's `font-ladder.mjs` looks `synthetic-ispf-font-3270gt16` and
 * `synthetic-ispf-font-3270-20` up here by name, and `browser-shot.mjs` compares against
 * `synthetic-ispf` and `synthetic-ispf-font-3270-20`.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// Node built-ins only, and its top level only defines constants: importing it starts nothing.
import { decodePng } from '../../../scripts/smoke-lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const traces = join(here, '..', '..', 'fixtures', 'traces');

export const GOLDEN_DIR = join(here, '..', 'test', 'golden');

const ISPF = join(traces, 'synthetic-ispf-like.trace');
const APL = join(traces, 'synthetic-apl-glyphs.trace');

export const CASES = [
  {
    name: 'synthetic-ispf',
    trace: ISPF,
    // Not a real host: the trace is replayed, so nothing is dialled. A parseable target is
    // still required because the host argument is mandatory in every front end.
    host: '127.0.0.1:1',
    size: '720x350',
    // no extraArgv: draws the readable 'default' scheme
  },
  {
    name: 'synthetic-ispf-green',
    trace: ISPF,
    host: '127.0.0.1:3270',
    size: '720x350',
    extraArgv: ['-scheme', 'green'],
  },
  // The replay trace in each of x3270's seven fonts, in FONT_NAMES order.
  { name: 'synthetic-ispf-font-3270', trace: ISPF, host: '127.0.0.1:1', size: '720x350', extraArgv: ['-efont', '3270', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270gt8', trace: ISPF, host: '127.0.0.1:1', size: '400x200', extraArgv: ['-efont', '3270gt8', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270-12', trace: ISPF, host: '127.0.0.1:1', size: '560x300', extraArgv: ['-efont', '3270-12', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270gt16', trace: ISPF, host: '127.0.0.1:1', size: '720x400', extraArgv: ['-efont', '3270gt16', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270-20', trace: ISPF, host: '127.0.0.1:1', size: '800x500', extraArgv: ['-efont', '3270-20', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270gt24', trace: ISPF, host: '127.0.0.1:1', size: '1120x600', extraArgv: ['-efont', '3270gt24', '-scale', '1'] },
  { name: 'synthetic-ispf-font-3270gt32', trace: ISPF, host: '127.0.0.1:1', size: '1440x800', extraArgv: ['-efont', '3270gt32', '-scale', '1'] },
  // APL behind Graphic Escapes: native in 3270, filled exactly in 3270gt16, stretched in 3270gt24.
  { name: 'synthetic-apl-font-3270', trace: APL, host: '127.0.0.1:1', size: '720x350', extraArgv: ['-efont', '3270', '-scale', '1'] },
  { name: 'synthetic-apl-font-3270gt16', trace: APL, host: '127.0.0.1:1', size: '720x400', extraArgv: ['-efont', '3270gt16', '-scale', '1'] },
  { name: 'synthetic-apl-font-3270gt24', trace: APL, host: '127.0.0.1:1', size: '1120x600', extraArgv: ['-efont', '3270gt24', '-scale', '1'] },
];

/*
  A THIRD CASE, `synthetic-ispf-keypad`, WAS HERE AND IS GONE, 2026-10-06.

  It pressed Ctrl+K and photographed the canvas-drawn keypad, and its own comment recorded the
  measurement that made it worth having: deleting the chord made the capture byte-identical to
  `synthetic-ispf`, so the case really did check something new.

  IT CANNOT BE REWRITTEN OR MOVED, which is why the golden PNG was deleted rather than
  regenerated. Ctrl+K now opens a separate `BrowserWindow`; `capturePage()` here photographs the
  TERMINAL window, which looks exactly like `synthetic-ispf` whether the keypad is open or not. A
  capture of the keypad window would be a picture of HTML controls rendered by system fonts --
  machine-dependent, which is the one thing that stops a golden reproducing, and the reason this
  project blits its own atlas instead of calling `fillText`.

  WHAT REPLACED ITS COVERAGE, stated so the loss is not mistaken for a gap: `clicks.mjs` proves
  all nine sampled buttons reach the right action through real DOM clicks, and
  `canvas/test/keypadUi.test.ts` pins all 48 label/action pairs. Neither is a pixel test. The
  keypad's APPEARANCE is now unverified by machine, which is accepted: it is HTML, and the user's
  objection to the old one was precisely that it did not look like HTML.
*/

/**
 * A PNG's size and how many distinct colours it has (alpha ignored: `decodePng`'s pixels are
 * `r,g,b`). This replaces the old 1500-byte "blank" floor, which MEASURED wrong at the font sizes.
 * A renderer that threw captured 723 bytes at 400x200 and 5,210 at 1440x800, while the real
 * 3270gt8 screen is 1,114. Both blank captures have ONE colour, and every real screen has 3 to 5.
 *
 * Takes a PATH, as `decodePng` does. It throws `CheckFailed` (an `Error`) on anything but 8-bit
 * RGB/RGBA, not interlaced, rather than misreading it.
 */
export function pngShape(path) {
  const { width, height, px } = decodePng(path);
  return { width, height, colours: new Set(px.flat()).size };
}

/**
 * The `width` x `height` rectangle at (`x`, `y`) of a PNG, row by row, each pixel an `r,g,b`
 * string as `decodePng` gives it. Throws rather than returning a short rectangle when it is not
 * wholly inside the image: a test reading a cell past the edge must not compare a truncated one.
 */
export function pngCrop(path, x, y, width, height) {
  const png = decodePng(path);
  if (x < 0 || y < 0 || x + width > png.width || y + height > png.height) {
    throw new Error(`${path}: crop ${width}x${height} at ${x},${y} is outside ${png.width}x${png.height}`);
  }
  return png.px.slice(y, y + height).map((row) => row.slice(x, x + width));
}
```

Create `packages/gui/scripts/goldens.d.mts`:

```ts
/** Types for `goldens.mjs`, so the tests that import it are typechecked too. */
export interface ShotCase {
  readonly name: string;
  readonly trace: string;
  readonly host: string;
  /** `WxH`, the capture size the case must produce. */
  readonly size: string;
  readonly extraArgv?: readonly string[];
  readonly keys?: string;
}
export const CASES: readonly ShotCase[];
export const GOLDEN_DIR: string;
export interface PngShape {
  readonly width: number;
  readonly height: number;
  readonly colours: number;
}
export function pngShape(path: string): PngShape;
/** Rows of `r,g,b` strings; throws if the rectangle is not wholly inside the image. */
export function pngCrop(path: string, x: number, y: number, width: number, height: number): string[][];
```

- [ ] **Step 5: Run it: the reader and the list pass, the goldens do not exist yet**

Run: `npm test -- packages/gui/test/goldens.test.ts`
Expected: `Tests  6 failed | 9 passed (15)`. The six failures are:
- "has a committed .png and .sha256 for every case" (the diff lists the 20 new names as missing);
- "has each committed PNG at its case's size" (`ENOENT ... synthetic-ispf-font-3270.png`);
- "draws `-efont 3270 -scale 1` byte-identical" (`ENOENT`);
- the three `synthetic-apl-font-<font>: a space, the font's own bar, ...` tests (`ENOENT ...
  synthetic-apl-font-<font>.png`).
The six `pngShape` tests and the `pngCrop` test pass already: they exercise `decodePng`, which
exists. "is exactly these cases" and "replays only committed traces" pass too; the second needs
Task 11's trace, which Step 1 listed.

They pass in Step 11, once the goldens exist.

- [ ] **Step 6: Watch the harness-loop test fail on the new script, then list it as a non-harness**

Run: `npm test -- packages/core/test/workflow.test.ts`
Expected: `the GUI harness loop runs every harness in packages/gui/scripts` fails. Its diff shows
`"goldens"` in the expected list (the scripts) and not in the received list (the yml loop).

In `packages/core/test/workflow.test.ts`, find:
```ts
    const NOT_HARNESSES = new Set(['bundle', 'bundleVerify', 'render-icon', 'xvfb']);
```
Replace with:
```ts
    // goldens: the shot harnesses' case list and PNG-shape wrapper (Task 12 of B3), imported, never run.
    const NOT_HARNESSES = new Set(['bundle', 'bundleVerify', 'goldens', 'render-icon', 'xvfb']);
```

Run: `npm test -- packages/core/test/workflow.test.ts`
Expected: every test passes, the same count as before this task.

- [ ] **Step 7: Write the failing pins for `shot.mjs`**

In `packages/gui/test/shot-flags.test.ts`, find:
```ts
import { dirname, join } from 'node:path';
```
Replace with:
```ts
import { dirname, join } from 'node:path';
import { CASES } from '../scripts/goldens.mjs';
```

Find:
```ts
    expect(shot).toContain('TN3270_GUI_REPLAY');
    expect(shot).toContain('synthetic-ispf-like.trace');
```
Replace with:
```ts
    expect(shot).toContain('TN3270_GUI_REPLAY: kase.trace');
    // The trace paths moved with CASES into goldens.mjs (B3 Task 12); goldens.test.ts pins that each
    // one is a committed file under packages/fixtures/traces.
    expect(CASES.length).toBeGreaterThan(0);
    expect(CASES.every((k) => k.trace.endsWith('.trace'))).toBe(true);
```

Find:
```ts
    // `\s*` AFTER the bracket too, so reformatting the array across lines does not fail a
    // guard on a purely cosmetic edit. A test that cries wolf gets deleted by the next
    // person, which is worse than not having it.
    expect(shot).toMatch(/extraArgv:\s*\[\s*['"]-scheme['"]/);
```
Replace with:
```ts
    // The cases moved to goldens.mjs (B3 Task 12), so this reads the green case's argv from the
    // module itself rather than matching text.
    expect(CASES.find((k) => k.name === 'synthetic-ispf-green')?.extraArgv).toEqual(['-scheme', 'green']);
```

Find (the end of the file):
```ts
    expect(shot).toMatch(/TN3270_GUI_KEYS:\s*kase\.keys \?\? ''/);
  });
});
```
Replace with:
```ts
    expect(shot).toMatch(/TN3270_GUI_KEYS:\s*kase\.keys \?\? ''/);
  });

  it('gives every run a fresh private --user-data-dir, and removes it', () => {
    // MEASURED 2026-12-01: a preferences.json of {"scheme":"green"} in the profile turned the
    // default case's hash into the green golden's. Without a private profile, the operator's own
    // saved scheme, scale or efont would be photographed into every golden on --update.
    expect(shot).toContain('const profile = mkdtempSync(join(tmpdir(), `tn3270-shot-${kase.name}-`));');
    expect(shot).toMatch(/spawnSync\(electron, \[main, \.\.\.ARGV, `--user-data-dir=\$\{profile\}`,/);
    // Retried and caught: Chromium helpers can still be writing into the profile just after
    // spawnSync returns, and a cleanup race must not crash the harness instead of printing FAIL.
    expect(shot).toMatch(/rmSync\(profile, \{ recursive: true, force: true/);
    expect(shot).toContain('note: could not remove ${profile}');
  });

  it('FAILS on a missing golden instead of writing it, unless --update', () => {
    // It used to write a missing golden and report `updated`, so a golden left uncommitted was
    // written fresh on the CI runner and passed without comparing anything.
    expect(shot).not.toMatch(/update \|\| !existsSync/);
    expect(shot).toContain('no golden at ${goldenHash}');
    expect(shot.match(/copyFileSync\(shot, goldenPng\)/g)).toHaveLength(1);
    expect(shot).toMatch(/if \(update\) \{\s*copyFileSync\(shot, goldenPng\);/);
  });

  it('judges blankness and size from the decoded PNG, not from its byte count', () => {
    // MEASURED: blank captures are 723 bytes at 400x200 and 5,210 at 1440x800; the real 3270gt8
    // screen is 1,114. No byte floor separates those; one colour versus several does.
    expect(shot).toContain('pngShape(shot)');
    expect(shot).toContain('shape.colours < 2');
    expect(shot).toContain('!== kase.size');
    expect(shot).not.toMatch(/statSync\(shot\)\.size/);
  });
});
```

Run: `npm test -- packages/gui/test/shot-flags.test.ts`
Expected: `Tests  3 failed | 10 passed (13)`. The three failures are the three new tests, because
`shot.mjs` still has none of those lines. The two edited tests pass already: `shot.mjs:122` reads
`TN3270_GUI_REPLAY: kase.trace,` and `CASES` now exists.

- [ ] **Step 8: Rewrite `shot.mjs`**

Replace the whole of `packages/gui/scripts/shot.mjs` with:

```js
/**
 * Screenshot goldens for the GUI, under Xvfb.
 *
 * ## WHY THE GOLDENS COME FROM A REPLAYED TRACE AND NEVER FROM A LOGON
 *
 * Goldens live in git forever. A capture of a live session can contain a typed PASSWORD --
 * `docs/live-testing.md` already warns that traces carry passwords in EBCDIC, and a picture
 * is no different. It also cannot be reproducible if the host paints a clock, which TK5's
 * VTAM logon panel does: that exact trap produced a false "DIFFERS" on the stage 2b
 * comparison. The synthetic traces in `goldens.mjs` have neither problem and are identical
 * every run.
 *
 * ## WHAT IS COMPARED, AND WHY IT IS NOT THE PNG
 *
 * The hash of the RAW BITMAP. Rendering is deterministic -- bitmap glyphs at integer scale
 * with smoothing off, no hinting, no subpixel antialiasing -- but the PNG encoder is not part
 * of that promise and may change between Electron versions. Comparing the encoded file would
 * break the suite on an upgrade and teach people to run `--update` without looking, which is
 * how a golden stops being evidence. The PNG is written too, so a human can see WHAT changed.
 *
 * If comparison ever proves genuinely unstable, DO NOT add a pixel tolerance: find out why,
 * or demote these to a "not blank" smoke check and let the draw-list tests carry the weight.
 * A tolerance that hides a one-pixel regression is worse than no golden.
 *
 * ## A MISSING GOLDEN FAILS
 *
 * It used to be written and reported as `updated`, so a case whose golden was never committed
 * passed in CI by photographing itself. Only `--update` writes, and only the goldens that are
 * new or changed. Every one it writes must be LOOKED AT before it is committed.
 *
 *     node packages/gui/scripts/shot.mjs            compare; a missing golden fails
 *     node packages/gui/scripts/shot.mjs --update   write new or changed goldens, then look
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { electron, guiEnv, guiMain, guiMainLabel, staleness } from './xvfb.mjs';
import { CASES, GOLDEN_DIR, pngShape } from './goldens.mjs';

const main = guiMain();
console.log(`entry: ${guiMainLabel()}`);

/**
 * `dist/` OR `app/` IS WHAT RUNS, and nothing in this harness builds either. See `keys.mjs` for
 * the whole argument (newest output against newest source, per package, and why `tsc --build
 * --dry` is not an oracle); `xvfb.mjs`'s `staleness()` is that same check, shared so the five
 * harnesses cannot drift from each other, now extended to refuse a bundle `app/BUNDLED` predates.
 */
{
  const problem = staleness(main, ['gui', 'canvas']);
  if (problem !== undefined) {
    console.log(`FAIL ${problem.why}`);
    console.log(`     ${problem.fix}`);
    process.exit(1);
  }
}

/**
 * The client's argv, as one constant so the guard test has a single thing to pin.
 *
 * `-insecure` IS MANDATORY even though these runs replay a trace and open no socket: the
 * moment someone points this harness at a real host, default-on TLS against a plaintext
 * Hercules does not fail, it HANGS. That silently broke every harness in this repo once
 * already -- pty-smoke.py sat at 1/12 for two days -- so the flag goes in now, and
 * packages/gui/test/shot-flags.test.ts pins it.
 *
 * `--no-sandbox --disable-gpu` are Electron's: there is no GL on this box, and without
 * --disable-gpu a hidden window HANGS rather than failing.
 */
// A 3279, COLOR, model: both goldens are color drawings. Since 15b B2 Part 1 (2026-11-25) a 3278
// model draws mono, as x3270's does, and with 3278-2-E here both goldens failed from that day on --
// in CI too, where nobody read the run. With 3279-2-E they match byte for byte: nothing drawn changed.
const ARGV = ['--no-sandbox', '--disable-gpu', '-insecure', '-model', '3279-2-E'];

const update = process.argv.includes('--update');

function run(kase) {
  const shot = join('/tmp', `tn3270-shot-${kase.name}.png`);
  // DELETED FIRST, because the caller's pass condition asks whether a capture EXISTS: this path is
  // stable across runs, so a run that captured nothing at all would otherwise be compared against
  // the file the LAST run left here -- and would pass. `browser-shot.mjs` clears its own for the
  // same reason.
  rmSync(shot, { force: true });
  rmSync(`${shot}.sha256`, { force: true });
  // A FRESH PRIVATE PROFILE PER RUN. Electron's userData holds preferences.json, and the GUI
  // starts from it: MEASURED 2026-12-01, a saved {"scheme":"green"} there turned the default
  // case into the green golden. Without this, the operator's own saved scheme, scale or font
  // would be photographed into every golden on the next --update.
  const profile = mkdtempSync(join(tmpdir(), `tn3270-shot-${kase.name}-`));
  try {
    const result = spawnSync(electron, [main, ...ARGV, `--user-data-dir=${profile}`, ...(kase.extraArgv ?? []), kase.host], {
      encoding: 'utf8',
      timeout: 120000,
      env: guiEnv({
        TN3270_GUI_REPLAY: kase.trace,
        TN3270_GUI_SHOT: shot,
        TN3270_GUI_SHOT_MS: '2500',
        // DEFAULTS TO CLEARED, not merely unset by us: this env is inherited from the caller's
        // shell, and a stray TN3270_GUI_KEYS there would type into the goldens AND stretch their
        // settle to max(KEYS_MS, SHOT_MS). A golden that silently depends on the operator's
        // environment is not a golden. Found while measuring the settle floor in Task 3.
        //
        // A case may ASK for keys -- the keypad case asked for Ctrl+K, because that chord was the
        // only way to show the keypad it existed to photograph -- but `?? ''` keeps the default
        // empty, so the protection above still covers every case that does not.
        TN3270_GUI_KEYS: kase.keys ?? '',
      }),
    });
    // Level 3 is 'error' in Electron's 0..3 console levels; level 2 (its CSP warning) arrives on
    // every run, so this cannot be loosened to `renderer[`. The numeric level is deprecated in
    // Electron 44's typings and will drift SILENTLY on upgrade -- keys.mjs carries the same
    // filter and the same note, so fix both together.
    const rendererErrors = (result.stdout ?? '').split('\n').filter((l) => l.startsWith('renderer[3]'));
    return { shot, hash: `${shot}.sha256`, rendererErrors, stdout: result.stdout ?? '' };
  } finally {
    // Retried, and never fatal: Chromium's helper processes (crashpad, utility) can still be
    // writing into the profile for a moment after spawnSync returns, and a recursive rm racing a
    // writer can throw ENOTEMPTY. A leftover temp profile is harmless (connect.mjs never removes
    // its throwaway userData at all); an uncaught throw here would replace a FAIL line with a crash.
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch (e) {
      console.log(`note: could not remove ${profile}: ${e.message}`);
    }
  }
}

let failed = 0;
mkdirSync(GOLDEN_DIR, { recursive: true });

for (const kase of CASES) {
  const { shot, hash, rendererErrors, stdout } = run(kase);

  if (!existsSync(shot) || !existsSync(hash)) {
    console.log(`FAIL     ${kase.name}: no capture produced`);
    process.stdout.write(stdout);
    failed++;
    continue;
  }
  // A renderer exception produces a BLANK window and a perfectly valid PNG, so the absence
  // of console errors is part of the pass condition rather than a nicety.
  if (rendererErrors.length > 0) {
    console.log(`FAIL     ${kase.name}: the renderer threw`);
    for (const line of rendererErrors) console.log(`         ${line}`);
    failed++;
    continue;
  }
  let shape;
  try {
    shape = pngShape(shot);
  } catch (e) {
    console.log(`FAIL     ${kase.name}: the capture is not a PNG this harness can read: ${e.message}`);
    failed++;
    continue;
  }
  // And a golden that is uniformly one colour would match itself forever. Judged by COLOURS, not
  // bytes: MEASURED, a blank capture is 723 bytes at 400x200 but 5,210 at 1440x800, while the
  // real 3270gt8 screen is 1,114 -- so no byte floor works across the fonts. See goldens.mjs.
  if (shape.colours < 2) {
    console.log(`FAIL     ${kase.name}: the capture looks blank (one colour over ${shape.width}x${shape.height})`);
    failed++;
    continue;
  }
  // The size says which font and scale were drawn before any pixel is compared, so a wrong font
  // or a clamped window is reported as itself and not as "pixels differ".
  const drew = `${shape.width}x${shape.height}`;
  if (drew !== kase.size) {
    console.log(`FAIL     ${kase.name}: drew ${drew}, the case expects ${kase.size}`);
    console.log('         a wrong font or scale, or a window the screen clamped: see goldens.mjs');
    failed++;
    continue;
  }

  const goldenPng = join(GOLDEN_DIR, `${kase.name}.png`);
  const goldenHash = join(GOLDEN_DIR, `${kase.name}.sha256`);
  const got = readFileSync(hash, 'utf8').trim();
  const want = existsSync(goldenHash) ? readFileSync(goldenHash, 'utf8').trim() : undefined;

  if (got === want) {
    console.log(`ok       ${kase.name}`);
    continue;
  }
  // Only new or changed goldens are written, so `git status` after --update lists exactly the
  // ones a human now has to look at.
  if (update) {
    copyFileSync(shot, goldenPng);
    copyFileSync(hash, goldenHash);
    console.log(`updated  ${kase.name} (${got.slice(0, 12)}): LOOK at ${goldenPng} before committing it`);
    continue;
  }
  failed++;
  if (want === undefined) {
    console.log(`FAIL     ${kase.name}: no golden at ${goldenHash}`);
    console.log(`         run: node packages/gui/scripts/shot.mjs --update, then LOOK at ${goldenPng} before committing it`);
    continue;
  }
  console.log(`FAIL     ${kase.name}: pixels differ`);
  console.log(`         golden ${want.slice(0, 16)}`);
  console.log(`         actual ${got.slice(0, 16)}`);
  console.log(`         look at ${shot} beside ${goldenPng}`);
}

console.log(`\n${CASES.length - failed}/${CASES.length} goldens matched`);
process.exit(failed > 0 ? 1 : 0);
```

- [ ] **Step 9: Run the pins, the build and the typecheck**

Run: `npm test -- packages/gui/test/shot-flags.test.ts`
Expected: `Tests  13 passed (13)`.

Run: `npm run build && npm run typecheck`
Expected: both exit 0. `goldens.test.ts` and `shot-flags.test.ts` are typechecked against
`goldens.d.mts`.

- [ ] **Step 10: Run the harness without `--update`: the new cases must FAIL and write nothing**

Run: `node packages/gui/scripts/shot.mjs; echo "exit $?"; git status --short packages/gui/test/golden`
Expected:
- `entry: dist (.../packages/gui/dist/main.js)`, then `ok       synthetic-ispf` and
  `ok       synthetic-ispf-green`;
- then ten pairs of lines, one pair per new case, in the "Golden names" table's order, the first:
  ```
  FAIL     synthetic-ispf-font-3270: no golden at .../packages/gui/test/golden/synthetic-ispf-font-3270.sha256
           run: node packages/gui/scripts/shot.mjs --update, then LOOK at .../synthetic-ispf-font-3270.png before committing it
  ```
  and the last three for `synthetic-apl-font-3270`, `synthetic-apl-font-3270gt16` and
  `synthetic-apl-font-3270gt24`;
- `2/12 goldens matched`, `exit 1`;
- `git status` prints NOTHING: no golden was written.

None of the ten may fail with `drew WxH`, `looks blank` or `the renderer threw`. If one does,
that is a defect in Tasks 4 to 11 (or, for `drew 1280x800` on `3270gt32`, a window the screen
clamped: re-measure as this task's header did). Stop and diagnose. Do not change `size`.

- [ ] **Step 11: Write the new goldens: the update command**

Run: `node packages/gui/scripts/shot.mjs --update; echo "exit $?"; git status --short packages/gui/test/golden`
Expected:
- `ok       synthetic-ispf`, `ok       synthetic-ispf-green`: they are unchanged, so they are not
  rewritten;
- `updated  synthetic-ispf-font-3270 (0e327b1504bc): LOOK at ...`. The 12 characters are the
  committed `synthetic-ispf.sha256`'s, because this case must be byte-identical to it;
- nine more `updated` lines: the six other `synthetic-ispf-font-<font>` and the three
  `synthetic-apl-font-<font>`. Their prefixes were not measured (no APL golden and no filled atlas
  existed on 2026-12-01); write them in the task report;
- `12/12 goldens matched`, `exit 0`;
- `git status`: exactly 20 `??` lines, the ten new `.png` and ten new `.sha256`, and no ` M`.

If `synthetic-ispf-font-3270` prints any prefix other than `0e327b1504bc`, stop: `-efont 3270` or
`-scale 1` changes the default drawing, which is a defect in Task 7 or 9.

Then judge the new APL goldens by pixel before looking at anything by eye:
Run: `npm test -- packages/gui/test/goldens.test.ts`
Expected: `Tests  15 passed (15)`. If a `synthetic-apl-font-<font>` test fails, its diff names the
cell: column 1 (the bar) wrong means the GE cell is not drawn from page 1 or the cell grid is
offset (Task 10b); column 3 (alpha) wrong in `3270gt16` or `3270gt24` only means the bake's fill
differs from `fillGlyph` (Task 4); column 2 not blank means the plain space carries a GE mark or
the background was misread. Delete that golden pair, fix the cause, and redo Step 11. Never edit
the test's expectation to match a capture.

- [ ] **Step 12: LOOK at every new golden before committing it**

Open each of the ten new PNGs with the Read tool, under `packages/gui/test/golden/`. Check each one
against this list. Any "no" is a defect in an earlier task, not in the golden. Delete the bad
golden pair, fix the cause, and redo Step 11.
- `synthetic-ispf-font-3270.png`: looks the same as `synthetic-ispf.png` (Step 11 already proved
  the bytes are the same).
- `synthetic-ispf-font-3270gt8.png`, 400x200, through `...-3270gt32.png`, 1440x800: each shows the
  same ISPF-like menu as `synthetic-ispf.png`, text in the same places and colours, drawn in a
  visibly different font of the stated size. Each has the OIA line along the bottom, and the
  right-hand and bottom edges are not cut off. There are no solid filled cells where the default
  golden has characters (a solid box is a lookup miss). Nothing is drawn at scale 2.
- `synthetic-apl-font-3270.png`, 720x350: compare it with the screen golden
  `packages/fixtures/screens/synthetic-apl-glyphs.txt` (Task 11). Row 1 reads `APL GLYPHS`,
  intensified. Rows 3-5 are a closed box, `┌────────┐` / `│ ⍺⍴⍳⍵∊⎕ │` / `└────────┘`, its bars
  joining into continuous lines; inside it six APL glyphs (alpha, rho, iota, omega, epsilon,
  quad), not `^·¥©£°` (the page-0 glyphs of the same bytes, which is what a missing GE mark
  draws), not `E s N e D M` around them, and none a solid box, a blank or a checkerboard stipple
  (514, a page-1 code the atlas lacks). Row 7 reads `PLAIN ABCXYZ abcxyz 0123456789`.
- `synthetic-apl-font-3270gt16.png`, 720x400: the same screen in the 9x16 font. The six APL
  glyphs are `3270`'s shapes pixel for pixel (exact fill), sitting on the same baseline as the
  plain text of row 7 drawn in 3270gt16's own glyphs: rho's descender goes below it as row 7's
  `y` does, and nothing is cut at the top or bottom of the cell. The box is
  3270gt16's own line drawing, still closed.
- `synthetic-apl-font-3270gt24.png`, 1120x600: the same screen in the 14x24 font. The six APL
  glyphs are `3270`'s shapes stretched to fill the 14x24 cell (blockier, uneven strokes are
  expected from nearest-neighbour), none a solid box, a blank, a stipple, or a line-drawing
  stand-in (x3270's `apl_to_ldisplay`, which the spec rejected). The box is 3270gt24's own, closed.

Run: `node packages/gui/scripts/shot.mjs; echo "exit $?"`
Expected: twelve `ok` lines, `12/12 goldens matched`, `exit 0`. A second run must reproduce the
hashes. If it does not, the drawing is not deterministic: stop, and do not add a tolerance.

Run: `npm run bundle:gui && TN3270_GUI_MAIN=app node packages/gui/scripts/shot.mjs; echo "exit $?"`
Expected: `entry: app (.../packages/gui/app/main.js)`, `12/12 goldens matched`, `exit 0`. CI runs
both modes.

- [ ] **Step 13: Commit the cases, the reader and the goldens**

```bash
git add packages/gui/scripts/goldens.mjs packages/gui/scripts/goldens.d.mts packages/gui/scripts/shot.mjs \
  packages/gui/test/goldens.test.ts packages/gui/test/shot-flags.test.ts packages/core/test/workflow.test.ts \
  packages/gui/test/golden/synthetic-ispf-font-3270.png packages/gui/test/golden/synthetic-ispf-font-3270.sha256 \
  packages/gui/test/golden/synthetic-ispf-font-3270gt8.png packages/gui/test/golden/synthetic-ispf-font-3270gt8.sha256 \
  packages/gui/test/golden/synthetic-ispf-font-3270-12.png packages/gui/test/golden/synthetic-ispf-font-3270-12.sha256 \
  packages/gui/test/golden/synthetic-ispf-font-3270gt16.png packages/gui/test/golden/synthetic-ispf-font-3270gt16.sha256 \
  packages/gui/test/golden/synthetic-ispf-font-3270-20.png packages/gui/test/golden/synthetic-ispf-font-3270-20.sha256 \
  packages/gui/test/golden/synthetic-ispf-font-3270gt24.png packages/gui/test/golden/synthetic-ispf-font-3270gt24.sha256 \
  packages/gui/test/golden/synthetic-ispf-font-3270gt32.png packages/gui/test/golden/synthetic-ispf-font-3270gt32.sha256 \
  packages/gui/test/golden/synthetic-apl-font-3270.png packages/gui/test/golden/synthetic-apl-font-3270.sha256 \
  packages/gui/test/golden/synthetic-apl-font-3270gt16.png packages/gui/test/golden/synthetic-apl-font-3270gt16.sha256 \
  packages/gui/test/golden/synthetic-apl-font-3270gt24.png packages/gui/test/golden/synthetic-apl-font-3270gt24.sha256
git status --short   # expect: clean apart from files other tasks own
git commit -m "$(cat <<'EOF'
gui: goldens in all seven fonts and APL in three; a missing golden fails

Ten new shot cases at -scale 1 with committed goldens: the replay trace in each
of the seven fonts, and the synthetic APL trace (GE cells, drawn from page 1) in
3270, in 3270gt16 (APL filled exactly) and in 3270gt24 (APL stretched). The APL
goldens' cells are also checked against the BDFs and fillGlyph, so they are not
just whatever the first --update drew. shot.mjs no longer writes a missing golden and
passes: only --update writes, and only new or changed ones. Each run gets a
private --user-data-dir (a saved scheme was measured leaking into a golden).
Blankness is judged by colours decoded with smoke-lib's existing decodePng,
since the 1500-byte floor failed the
real 3270gt8 screen and passed a blank 1440x800 one; each case states the size
it must draw. The Xvfb screen stays 1280x1024: a 1440x800 window is measured to
capture whole on it, and a larger screen moves Fit for the existing goldens.

Generated with AI

Co-Authored-By: SLAC AI
EOF
)"
```

- [ ] **Step 14: Control: a wrong size is reported as a size**

In `packages/gui/scripts/goldens.mjs`, change the `synthetic-ispf-font-3270gt8` entry's
`size: '400x200'` to `size: '400x201'`.

Run: `node packages/gui/scripts/shot.mjs; echo "exit $?"`
Expected: `FAIL     synthetic-ispf-font-3270gt8: drew 400x200, the case expects 400x201`, then
`11/12 goldens matched`, `exit 1`.

Run: `npm test -- packages/gui/test/goldens.test.ts`
Expected: `Tests  2 failed | 13 passed (15)` ("is exactly these cases" and "has each committed PNG
at its case's size").

Restore: `git checkout -- packages/gui/scripts/goldens.mjs`.

- [ ] **Step 15: Control: the private profile is the one the GUI reads**

This shows that a saved preference really changes a golden, and that the GUI now reads the
private profile and not the operator's own.

In `packages/gui/scripts/shot.mjs`, find:
```js
  const profile = mkdtempSync(join(tmpdir(), `tn3270-shot-${kase.name}-`));
```
Replace with:
```js
  const profile = mkdtempSync(join(tmpdir(), `tn3270-shot-${kase.name}-`));
  writeFileSync(join(profile, 'preferences.json'), '{"scheme":"green"}');
```
Also add `writeFileSync` to the `node:fs` import.

Run: `node packages/gui/scripts/shot.mjs; echo "exit $?"`
Expected:
- `ok       synthetic-ispf-green` (it is green already);
- `FAIL     synthetic-ispf: pixels differ` with `golden 0e327b1504bc1f6f` and
  `actual f1d7850620cbfcd1`, which is the green golden's hash. This was measured on 2026-12-01;
- the other cases are expected to fail too (they draw the default scheme). The run must end
  below `12/12` with `exit 1`, and `synthetic-ispf`'s `actual` must be `f1d7850620cbfcd1`.

Restore: `git checkout -- packages/gui/scripts/shot.mjs`.

- [ ] **Step 16: Control: a missing golden fails and is not recreated**

Run:
```bash
mv packages/gui/test/golden/synthetic-ispf-font-3270gt16.sha256 /tmp/
node packages/gui/scripts/shot.mjs; echo "exit $?"
ls packages/gui/test/golden/synthetic-ispf-font-3270gt16.sha256
npm test -- packages/gui/test/goldens.test.ts
```
Expected:
- `FAIL     synthetic-ispf-font-3270gt16: no golden at ...`, `11/12 goldens matched`, `exit 1`;
- `ls`: `No such file or directory` (before this task, the run would have written the file and
  passed);
- the test file: `Tests  1 failed | 14 passed (15)`. The failure is "has a committed .png and
  .sha256 for every case": the listing lacks `synthetic-ispf-font-3270gt16.sha256`. "has each
  committed PNG at its case's size" and the APL pixel tests still pass, because they read only the
  PNGs, and the byte-identical test reads only the `3270` hashes.

Restore: `mv /tmp/synthetic-ispf-font-3270gt16.sha256 packages/gui/test/golden/`, then check that
`git status --short packages/gui/test/golden` prints nothing.

- [ ] **Step 17: Controls: the reader's filters and the blank rule**

Each is a one-line mutation. Run the named test, see it fail, then restore with
`git checkout -- <file>` before the next one. Step 13 committed everything this task wrote, and
`scripts/smoke-lib.mjs` is not otherwise modified by this task, so the checkout loses nothing.
The decoder lives in `scripts/smoke-lib.mjs` (`decodePng`), so its mutations go there. The counts
for the two existing goldens were measured on 2026-12-01 against a copy of `decodePng`. The three
APL PNGs did not exist then, so whether a decoder mutation also breaks their pixel tests depends on
which row filters Chromium's encoder chose for them; that part is not predicted. Record it.
- In `scripts/smoke-lib.mjs`, replace
  `add = pa <= pb && pa <= pc ? a : pb <= pc ? up : c;` with `add = 0;`.
  Run `npm test -- packages/gui/test/goldens.test.ts`. Expected: "unfilters Sub and Paeth"
  (`colours` expected `2`, received `3`) and "reads real Chromium captures" (`synthetic-ispf.png`
  reads `colours: 9`, not `5`) fail. Any further failures may only be `synthetic-apl-font-<font>`
  tests (a misdecoded row reads as ink where there is none); `pngCrop`'s test (filter None) and
  the case-list tests pass. Restore with `git checkout -- scripts/smoke-lib.mjs`.
- In `scripts/smoke-lib.mjs`, replace `else if (f === 2) add = up;` with
  `else if (f === 2) add = 0;`. Same run. Expected: "reads a uniform image as ONE colour"
  (expected `1`, received `4`) and "reads real Chromium captures" (`colours: 14`, not `5`) fail;
  any further failures only `synthetic-apl-font-<font>` tests, as above. Restore with
  `git checkout -- scripts/smoke-lib.mjs`.
- In `shot.mjs`, replace `shape.colours < 2` with `shape.colours < 1`. Run
  `npm test -- packages/gui/test/shot-flags.test.ts`. Expected: "judges blankness and size from the
  decoded PNG" fails. Restore.

Run: `git status --short`. Expected: clean (apart from files other tasks own).

- [ ] **Step 18: Controls: the APL goldens fail on a wrong fill and on a missing GE draw**

Two mutations of earlier tasks' code, each rebuilt, each shown failing twice: in the harness (the
fresh capture's hash differs) and in the pixel test (the fresh capture, copied over the committed
PNG, is rejected by cell). Both files were committed by their own tasks, so `git checkout`
restores them. EVERY restore rebuilds: the checkout bumps the source's mtime while `dist/` holds
the mutated build, and `shot.mjs`'s `staleness()` would then refuse to run.

(a) The fill ignores the destination's descent (Task 4's own control (a)): the exact fill lands a
row low. In `packages/canvas/scripts/build-atlas.mjs`, replace
`glyph = fillGlyph(base.glyphs.get(code), base, font);` with
`glyph = fillGlyph(base.glyphs.get(code), base, { width: font.width, height: font.height, descent: 0 });`.

Run: `npm run build && node packages/gui/scripts/shot.mjs; echo "exit $?"`
Expected:
- `FAIL     synthetic-apl-font-3270gt16: pixels differ`;
- every other case `ok`, `11/12 goldens matched`, `exit 1`. `synthetic-apl-font-3270gt24` is `ok`
  because a stretch does not use the descent, and `synthetic-apl-font-3270` because `3270` fills
  nothing. The seven `synthetic-ispf-font-<font>` cases are `ok` because every code the six fonts
  lack, and so every filled code, is in 257-505 (spec, "Only `3270` has APL"), which only a GE
  cell reaches, and the ISPF trace has no GE order. If any of those
  fails, a filled code is reaching a non-GE cell: stop and report it.

Run:
```bash
cp /tmp/tn3270-shot-synthetic-apl-font-3270gt16.png packages/gui/test/golden/synthetic-apl-font-3270gt16.png
npm test -- packages/gui/test/goldens.test.ts
```
Expected: `Tests  1 failed | 14 passed (15)`, failing
`synthetic-apl-font-3270gt16: a space, the font's own bar, and 3270's alpha as the bake fills it`
on the column-3 (alpha) comparison: the received alpha sits lower in the cell (its top at row 2,
not 1, as Task 4's control (a) measured for CG 313).
The size test still passes (the capture is 720x400).

Restore:
`git checkout -- packages/canvas/scripts/build-atlas.mjs packages/gui/test/golden/synthetic-apl-font-3270gt16.png && npm run build`.

(b) GE cells drawn from page 0, as before Task 10b. In `packages/canvas/src/drawlist.ts`, replace
`const cg = CG_PAGE_1 | ebcdicToCg(raw.ebcdic);` with `const cg = ebcdicToCg(toCp037[raw.ebcdic]!);`.

Run: `npm run build && node packages/gui/scripts/shot.mjs; echo "exit $?"`
Expected: `FAIL     synthetic-apl-font-3270: pixels differ`, the same for
`synthetic-apl-font-3270gt16` and `synthetic-apl-font-3270gt24`, the nine other cases `ok`,
`9/12 goldens matched`, `exit 1`. The `3270` case fails too: this mutation draws `^` for alpha in
every font, so it is the case that shows the GE draw, not the fill, is under test.

Run:
```bash
cp /tmp/tn3270-shot-synthetic-apl-font-3270gt24.png packages/gui/test/golden/synthetic-apl-font-3270gt24.png
npm test -- packages/gui/test/goldens.test.ts
```
Expected: `Tests  1 failed | 14 passed (15)`, failing `synthetic-apl-font-3270gt24: ...` on the
column-1 (bar) comparison, the first one it makes after the space: GE `85` drew cp037's page-0
`e`, not 3270gt24's `apl_midvbar`.

Restore:
`git checkout -- packages/canvas/src/drawlist.ts packages/gui/test/golden/synthetic-apl-font-3270gt24.png && npm run build`.

Run: `node packages/gui/scripts/shot.mjs; echo "exit $?"` and `git status --short`.
Expected: `12/12 goldens matched`, `exit 0`, and a clean tree (apart from files other tasks own).

- [ ] **Step 19: Write the failing pins for the browser harness**

Create `packages/web/test/browser-shot-flags.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASES as GUI_CASES } from '../../gui/scripts/goldens.mjs';

/**
 * `browser-shot.mjs` is NOT in `npm test` or CI: it needs Xvfb, the gateway and a browser. This
 * reads it as TEXT and pins what makes its comparison mean something, as `browser-harness-flags`
 * does for `browser-keys.mjs`.
 */
const harness = readFileSync(
  join(dirname(dirname(fileURLToPath(import.meta.url))), 'scripts', 'browser-shot.mjs'), 'utf8');

describe('browser-shot.mjs', () => {
  it("keeps the first case's gateway argv exactly as it was before cases had their own", () => {
    // Before B3 it was ['--replay', trace, '--listen', '0', '127.0.0.1:3270'], one gateway for all.
    // The same argv still serves synthetic-ispf, so its comparison measures what it always did.
    expect(harness).toContain("const SERVER_ARGV = ['--replay', trace, '--listen', '0'];");
    expect(harness).toContain("const GATEWAY_HOST = '127.0.0.1:3270';");
    expect(harness).toContain("{ golden: 'synthetic-ispf', keys: '', serverArgv: [] },");
  });

  it("starts one gateway per case, with that case's flags before the host, and stops it", () => {
    // The gateway serves ONE font to every browser (-efont is a startup flag), so a case with its
    // own font cannot share the other case's gateway.
    expect(harness).toContain('spawn(process.execPath, [webMain, ...SERVER_ARGV, ...kase.serverArgv, GATEWAY_HOST])');
    expect(harness).toMatch(/for \(const kase of CASES\) \{\s*const gateway = startGateway\(kase\);/);
    expect(harness).toMatch(/finally \{\s*gateway\.server\.kill\(\);/);
    expect(harness).not.toMatch(/^const server = spawn/m);
  });

  it('has one -efont case, compared against a GUI golden drawn in the same font', () => {
    const efont = [...harness.matchAll(/\{ golden: '([^']+)', keys: '', serverArgv: \['-efont', '([^']+)'\] \}/g)]
      .map((m) => [m[1]!, m[2]!] as const);
    expect(efont).toEqual([['synthetic-ispf-font-3270-20', '3270-20']]);
    for (const [golden, font] of efont) {
      const gui = GUI_CASES.find((k) => k.name === golden);
      expect(gui, `no GUI case ${golden}`).toBeDefined();
      const argv = gui!.extraArgv ?? [];
      expect(argv[argv.indexOf('-efont') + 1], golden).toBe(font);
    }
  });

  it('judges a blank capture by its colours, not its byte count', () => {
    expect(harness).toContain("import { pngShape } from '../../gui/scripts/goldens.mjs';");
    expect(harness).toContain('shape.colours < 2');
    expect(harness).not.toMatch(/statSync\(shot\)\.size/);
  });
});
```

Run: `npm test -- packages/web/test/browser-shot-flags.test.ts`
Expected: `Tests  4 failed (4)`:
- the first because the old `SERVER_ARGV` line ends with `'127.0.0.1:3270']`;
- the second because there is one top-level `const server = spawn`;
- the third because `efont` is `[]`;
- the fourth because there is no `pngShape` import.

- [ ] **Step 20: Rewrite `browser-shot.mjs` with a gateway per case and the `-efont` case**

Replace the whole of `packages/web/scripts/browser-shot.mjs` with the code below. Lines 1-15 and
24-31 of the header are unchanged; lines 16-22 (the keypad's "more than one case" section) become
the "second case, in another font" section; line 32 gains the NOT IN CI sentence. `refuse`, the
pre-spawn golden checks, and `runCase`'s spawn, timeout and compare logic are unchanged, except
that the pixels-differ advice gains the `-efont` check and `runCase`'s docblock ends on the font
case's size instead of the deleted keypad case's. What changes:
- cases gain `serverArgv`;
- the gateway moves into `startGateway(kase)`, started and stopped per case;
- the blank check uses `pngShape` (so `statSync` leaves the `node:fs` import);
- No `--user-data-dir`, unlike `shot.mjs`: in `TN3270_GUI_URL` mode `main.ts` returns before argv
  parsing and never reads `preferences.json` (`main.ts:108-122`), so no saved preference can reach
  this capture; the gateway's own flags choose scheme and font.

```js
/**
 * Does the SERVED page draw the same pixels as the Electron app?
 *
 * ## WHY THIS IS THE CHECK THAT PROVES REUSE
 *
 * The whole design claim for this branch is that `renderer.ts` is reused UNMODIFIED -- Electron
 * hands it a four-function bridge over IPC, the gateway hands it the same four functions over a
 * WebSocket, and nothing in between knows the difference. Every other test in `packages/web` could
 * pass with a SECOND renderer that merely behaved similarly. Identical pixels cannot.
 *
 * So identical pixels are the EXPECTED result, not a hoped-for one: same renderer, same atlas baked
 * from the same BDF, same scheme, same integer scale, smoothing off. The goldens compared against
 * are the GUI's own -- `packages/gui/test/golden/*.sha256` -- deliberately not second goldens of our
 * own, because two goldens can drift apart while both stay green.
 *
 * ## AND WHY THERE IS A SECOND CASE, IN ANOTHER FONT
 *
 * The gateway chooses the font (`-efont`), once, for every browser it serves; the page is told
 * nothing but the atlas. So the second case runs ITS OWN gateway with `-efont 3270-20` and compares
 * against the GUI's `synthetic-ispf-font-3270-20` golden, drawn by `shot.mjs` with the same font.
 * 3270-20's cell (10x20) differs from 3270's (9x14) on both axes, so a gateway that ignored the flag
 * would draw 720x350 inside an 800x500 window and fail. Its argv is the first case's plus `-efont`
 * and nothing else, so the comparison measures the font and nothing more.
 *
 * ## WHAT IS COMPARED
 *
 * The hash of the RAW BITMAP, exactly as `shot.mjs` does it and for the same reason: rendering is
 * deterministic, but the PNG encoder is not part of that promise and may change between Electron
 * versions. If this ever differs, DO NOT add a pixel tolerance -- that is how a golden stops being
 * evidence. Diagnose the content size, the integer scale, the scheme and the device pixel ratio, in
 * that order.
 *
 * The trace is replayed, so no host is dialled and no capture can contain a password. NOT IN CI:
 * run it by hand after any change to the renderer, the atlases or the gateway.
 *
 *     node packages/web/scripts/browser-shot.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { electron, guiEnv } from '../../gui/scripts/xvfb.mjs';
import { pngShape } from '../../gui/scripts/goldens.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const guiMain = join(repo, 'packages', 'gui', 'dist', 'main.js');
const webMain = join(repo, 'packages', 'web', 'dist', 'main.js');
const trace = join(repo, 'packages', 'fixtures', 'traces', 'synthetic-ispf-like.trace');
const goldenDir = join(repo, 'packages', 'gui', 'test', 'golden');

/**
 * Each case names a GUI GOLDEN, the chords needed to reproduce it in a browser, and the flags ITS
 * gateway gets before the host.
 *
 * `keys` IS PART OF THE CASE, not of the harness: a golden that needs a chord to reach its state
 * (the old `synthetic-ispf-keypad` needed `Ctrl+K`) cannot be reproduced without it. Empty for
 * both cases, and empty is also the DEFAULT below, so no case picks up keys by accident.
 *
 * `serverArgv` IS PART OF THE CASE for the same reason: the font is the gateway's, chosen at its
 * startup, so a case in another font needs another gateway (`startGateway`, one per case).
 */
const CASES = [
  { golden: 'synthetic-ispf', keys: '', serverArgv: [] },
  { golden: 'synthetic-ispf-font-3270-20', keys: '', serverArgv: ['-efont', '3270-20'] },
];

/*
  A SECOND CASE, `synthetic-ispf-keypad`, WAS HERE AND IS GONE, 2026-10-06, with the canvas keypad
  it photographed. The GUI's `shot.mjs` lost the same case and the golden PNG was deleted.

  WHAT THIS HARNESS STILL PROVES, which is the thing worth being precise about: its cases
  compare the BROWSER's pixels against the GUI's OWN goldens, so `renderer.ts` is demonstrably
  shared rather than merely duplicated -- that was always the point.

  WHAT IT NO LONGER PROVES: that the two front ends agree about the KEYPAD. They cannot be
  compared in pixels any more, because they are no longer the same thing -- Electron opens a window
  of HTML controls and the browser shows an overlay. What covers the keypad instead is
  `browser-clicks.mjs`, which clicks nine of its buttons in a served page and reads the gateway's
  own action log back over the socket. Stronger for behaviour, nothing for appearance.
*/

/**
 * `--no-proxy-server`: measured, Chromium routes even loopback through HTTP_PROXY. See browser-keys.mjs.
 *
 * No --user-data-dir: in TN3270_GUI_URL mode main.ts returns before argv parsing and never reads
 * preferences.json (main.ts:108-122), so no saved preference can reach this capture; the gateway's
 * own flags choose scheme and font.
 */
const ELECTRON_ARGV = ['--no-sandbox', '--disable-gpu', '--no-proxy-server'];
/** Every gateway's argv before its case's `serverArgv`; the host goes last, as it always did. */
const SERVER_ARGV = ['--replay', trace, '--listen', '0'];
const GATEWAY_HOST = '127.0.0.1:3270';

/**
 * A refusal to even start. It exits, so it may only be used BEFORE any gateway is spawned:
 * `process.exit` does NOT run `finally` blocks -- measured -- so an exit after that point would
 * orphan a listening gateway however carefully the teardown were written. Everything that can go
 * wrong once a case is running counts a failure and returns instead.
 */
const refuse = (why, extra = '') => {
  console.log(`FAIL     ${why}`);
  if (extra !== '') console.log(extra);
  process.exit(1);
};

for (const f of [guiMain, webMain]) {
  if (!existsSync(f)) refuse(`there is no ${f}`, '         run: npm run build');
}
for (const kase of CASES) {
  for (const f of [join(goldenDir, `${kase.golden}.png`), join(goldenDir, `${kase.golden}.sha256`)]) {
    if (!existsSync(f)) refuse(`there is no ${f}`, '         run: node packages/gui/scripts/shot.mjs --update');
  }
}

let failed = 0;
/** Reports one case's failure and lets the run continue, so the next case still says something. */
const fail = (kase, why, extra = '') => {
  failed += 1;
  console.log(`FAIL     ${kase.golden}: ${why}`);
  if (extra !== '') console.log(extra);
};

/**
 * One case's gateway: its own process, its own output, and the URL it prints. `url` rejects if it
 * exits first or prints nothing for 20 s. The caller stops it in a `finally`.
 */
function startGateway(kase) {
  const server = spawn(process.execPath, [webMain, ...SERVER_ARGV, ...kase.serverArgv, GATEWAY_HOST]);
  const gateway = { server, out: '', url: undefined };
  server.stdout.setEncoding('utf8');
  server.stderr.setEncoding('utf8');
  server.stdout.on('data', (d) => { gateway.out += d; });
  server.stderr.on('data', (d) => { gateway.out += d; });
  gateway.url = new Promise((resolveP, rejectP) => {
    const timer = setTimeout(() => rejectP(new Error(`the gateway printed no URL:\n${gateway.out}`)), 20000);
    server.on('exit', (code) => {
      clearTimeout(timer);
      rejectP(new Error(`the gateway exited ${code} before serving:\n${gateway.out}`));
    });
    const check = () => {
      const m = /(https?:\/\/\S+)/.exec(gateway.out);
      if (m !== null) { clearTimeout(timer); resolveP(m[1]); }
    };
    server.stdout.on('data', check);
    check();
  });
  return gateway;
}

/**
 * One case: size the window from ITS golden, type ITS keys, compare against ITS hash.
 *
 * THE GOLDEN DEFINES THE GEOMETRY, read out of its own IHDR.
 *
 * The alternative was to recompute `bestScale` here, which would put a second copy of the sizing
 * rule in a harness -- and if that copy drifted, this check would compare two differently-sized
 * renderings and report a rendering change. Bytes 16..24 of a PNG are width and height. It is also
 * what sizes the font case: 800x500 rather than 720x350, from the file.
 */
async function runCase(kase, url, gateway) {
  const goldenPng = join(goldenDir, `${kase.golden}.png`);
  const goldenHash = join(goldenDir, `${kase.golden}.sha256`);
  const png = readFileSync(goldenPng);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (width === 0 || height === 0) { fail(kase, `could not read a size out of ${goldenPng}`); return; }

  const shot = `/tmp/tn3270-browser-shot-${kase.golden}.png`;
  // DELETED FIRST, because the checks below ask whether a capture EXISTS: a run that captured
  // nothing would otherwise be compared against the file a previous run left at this path, and a
  // stale pass is the failure mode this whole harness exists to avoid.
  rmSync(shot, { force: true });
  rmSync(`${shot}.sha256`, { force: true });

  // ASYNC spawn, never spawnSync: it blocks the event loop, so this process would stop reading the
  // gateway's pipe while the browser ran. See the measurement in browser-keys.mjs.
  const result = await new Promise((resolveP) => {
    const child = spawn(electron, [guiMain, ...ELECTRON_ARGV], {
      env: guiEnv({
        TN3270_GUI_URL: url,
        TN3270_GUI_SHOT: shot,
        TN3270_GUI_SHOT_MS: '3000',
        TN3270_GUI_SIZE: `${width}x${height}`,
        // DEFAULTS TO CLEARED, not merely unset: a stray TN3270_GUI_KEYS in the caller's shell would
        // type into the capture, and a golden that depends on the operator's environment is not a
        // golden. A case may ASK for keys -- see CASES -- and `?? ''` is what keeps that from
        // becoming a hole for every case that does not.
        TN3270_GUI_KEYS: kase.keys ?? '',
      }),
    });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => { child.kill('SIGKILL'); }, 120000);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolveP({ error, stdout: out, stderr: err, status: null, signal: null });
    });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolveP({ stdout: out, stderr: err, status, signal });
    });
  });

  if (result.error !== undefined) { fail(kase, 'the browser never ran to completion', `         ${result.error.message}`); return; }
  if (result.signal !== null) { fail(kase, `the browser was killed by ${result.signal}`, result.stdout); return; }
  if (result.status !== 0) { fail(kase, `the browser exited ${result.status}`, result.stdout); return; }
  // A case that asks for keys and gets none would compare a capture without that state against a
  // golden with it -- a real failure, but reported as "pixels differ", which sends the reader to
  // the renderer instead of to the seam. `browser-keys.mjs` guards its own run the same way.
  if (kase.keys !== '' && !result.stdout.includes(`keys: sent ${kase.keys}`)) {
    fail(kase, `the keys seam never reported sending ${kase.keys}`, result.stdout);
    return;
  }

  // A renderer exception produces a BLANK window and a perfectly valid PNG, so the absence of
  // console errors is part of the pass condition rather than a nicety.
  const rendererErrors = result.stdout.split('\n').filter((l) => l.startsWith('renderer[3]'));
  if (rendererErrors.length > 0) { fail(kase, 'the renderer threw', rendererErrors.map((l) => `         ${l}`).join('\n')); return; }

  if (!existsSync(shot) || !existsSync(`${shot}.sha256`)) {
    fail(kase, 'no capture produced', `${result.stdout}\n--- the gateway said: ---\n${gateway.out}`);
    return;
  }
  // A uniformly one-colour capture would match another forever. Judged by COLOURS, as shot.mjs
  // does: MEASURED, a blank capture is 5,210 bytes at 1440x800, so a byte floor cannot tell.
  let shape;
  try {
    shape = pngShape(shot);
  } catch (e) {
    fail(kase, `the capture is not a PNG this harness can read: ${e.message}`);
    return;
  }
  if (shape.colours < 2) { fail(kase, `the capture looks blank (one colour over ${shape.width}x${shape.height})`); return; }

  const got = readFileSync(`${shot}.sha256`, 'utf8').trim();
  const want = readFileSync(goldenHash, 'utf8').trim();
  if (got === want) {
    console.log(`ok       ${kase.golden}: the served page is pixel-identical to the GUI golden (${width}x${height})`);
    console.log(`         ${got.slice(0, 16)}  renderer.ts is genuinely shared, not merely duplicated`);
    return;
  }
  fail(kase, 'pixels differ from the GUI golden');
  console.log(`         golden ${want.slice(0, 16)}`);
  console.log(`         actual ${got.slice(0, 16)}`);
  console.log(`         look at ${shot} beside ${goldenPng}`);
  console.log('         DO NOT add a tolerance. Check, in order: the content size against the');
  console.log('         draw list; the integer scale bestScale chose; the -scheme (the golden is');
  console.log('         `default`); the -efont against the golden\'s; and the device pixel ratio.');
}

// SEQUENTIALLY, not in parallel: two browsers under one Xvfb would race for the display, and each
// case's Electron run also holds the whole 3s settle. ONE GATEWAY PER CASE, stopped in a `finally`
// before the next starts: the font is fixed at the gateway's startup, and nothing inside the loop
// calls `process.exit`, which would skip the `finally` -- measured -- and leave a gateway listening.
for (const kase of CASES) {
  const gateway = startGateway(kase);
  try {
    const url = await gateway.url;
    await runCase(kase, url, gateway);
  } catch (e) {
    fail(kase, e.message);
  } finally {
    gateway.server.kill();
  }
}

console.log(`\n${CASES.length - failed}/${CASES.length} cases matched the GUI's own goldens`);
process.exit(failed > 0 ? 1 : 0);
```

- [ ] **Step 21: Run the pins and the harness**

Run: `npm test -- packages/web/test/browser-shot-flags.test.ts packages/web/test/browser-harness-flags.test.ts`
Expected: `browser-shot-flags` 4 passed. `browser-harness-flags` keeps its count unchanged (it
reads `browser-keys.mjs` only).

Run: `npm run build && npm run typecheck`
Expected: both exit 0.

Run: `node packages/web/scripts/browser-shot.mjs; echo "exit $?"`
Expected:
```
ok       synthetic-ispf: the served page is pixel-identical to the GUI golden (720x350)
         0e327b1504bc1f6f  renderer.ts is genuinely shared, not merely duplicated
ok       synthetic-ispf-font-3270-20: the served page is pixel-identical to the GUI golden (800x500)
         <16 hex = the first 16 of packages/gui/test/golden/synthetic-ispf-font-3270-20.sha256>  renderer.ts is genuinely shared, not merely duplicated

2/2 cases matched the GUI's own goldens
exit 0
```
Then run `ps -o pid,args -u "$USER" | rg 'web/dist/main.js'`. Expected: no gateway left running.
If one is, kill it by its PID, never with `pkill -f`.

- [ ] **Step 22: Commit the browser case**

```bash
git add packages/web/scripts/browser-shot.mjs packages/web/test/browser-shot-flags.test.ts
git commit -m "$(cat <<'EOF'
web: browser-shot runs a gateway per case and adds an -efont case

The gateway's font is a startup flag, so each case now gets its own gateway
with its own flags before the host. The first case's argv is unchanged. The new
case serves -efont 3270-20 and must match the GUI's synthetic-ispf-font-3270-20
golden byte for byte. Blank captures are judged by decoded colours, as in
shot.mjs. Not in CI: run by hand.

Generated with AI

Co-Authored-By: SLAC AI
EOF
)"
```

- [ ] **Step 23: Control: a gateway without `-efont` fails the font case**

In `packages/web/scripts/browser-shot.mjs`, change
`{ golden: 'synthetic-ispf-font-3270-20', keys: '', serverArgv: ['-efont', '3270-20'] },` to
`{ golden: 'synthetic-ispf-font-3270-20', keys: '', serverArgv: [] },`.

Run: `node packages/web/scripts/browser-shot.mjs; echo "exit $?"`
Expected:
- `ok       synthetic-ispf: ...`;
- `FAIL     synthetic-ispf-font-3270-20: pixels differ from the GUI golden`. The browser drew
  3270's 720x350 inside an 800x500 window;
- `1/2 cases matched the GUI's own goldens`, `exit 1`.

Run: `npm test -- packages/web/test/browser-shot-flags.test.ts`
Expected: `Tests  1 failed | 3 passed (4)` ("has one -efont case": `efont` is `[]`).

Restore: `git checkout -- packages/web/scripts/browser-shot.mjs`, and check that
`git status --short` is clean.

- [ ] **Step 24: Full suite, and the counts handed to Task 14**

Run: `npm run build && npm test`
Expected: everything passes. The changes since this task began are:
- +15 tests (`goldens.test.ts`);
- +3 (`shot-flags.test.ts`, 10 to 13);
- +4 (`browser-shot-flags.test.ts`).

Report these summary counts to Task 14, which owns the docs. Do not edit them here:
- `README.md:1743` "**2 of 2 cases**" becomes 12 of 12. Name the cases: the default and green
  schemes, the seven fonts at scale 1 (`synthetic-ispf-font-<name>`), and APL from
  `synthetic-apl-glyphs.trace` in `3270`, `3270gt16` (filled exactly) and `3270gt24` (stretched)
  (`synthetic-apl-font-<name>`), whose cells are also checked against the BDFs and `fillGlyph`.
- `README.md:1717` "**1 of 1 case**" becomes 2 of 2 (the second is the gateway's `-efont 3270-20`).
- `docs/HANDOFF.md` 805/810/908/913 (`1/1`, `2/2 goldens`) and the `browser-shot 1/1` mentions at
  999, 1053 and 1059 are dated records. Leave them, and write the new counts in a new dated entry.
- `docs/live-testing.md` gets a dated entry recording the measurements in this task's header (the
  screen table, the blank and real byte sizes, and the preference leak).

After the branch is pushed, check that CI's `shot` run passes in both modes:
`/usr/bin/gh run list --limit 3`, then `/usr/bin/gh run view <id> --log | rg 'goldens matched'`.
Expected: `12/12 goldens matched` twice (dist and app).

Hand-offs to other tasks (checked 2026-12-01; all already reflected, nothing left to edit):
- Task 13 compares against `synthetic-ispf-font-3270gt16` (720x400) and
  `synthetic-ispf-font-3270-20` (800x500), the names in this task's "Golden names" table, and
  already calls `pngShape(goldenPng)` with a PATH, as this task's `pngShape` takes. Already
  reflected in `task-13.md`.
- Task 14 already says 12 of 12 and names all three APL goldens (`synthetic-apl-font-3270`,
  `synthetic-apl-font-3270gt16`, `synthetic-apl-font-3270gt24`). Already reflected in `task-14.md`.
- Spec Amendment 7's "one screen with APL in a non-APL font" is met by `synthetic-apl-font-3270gt16`
  and `synthetic-apl-font-3270gt24`. Its "larger screen" is not needed (see "What this task
  changes" above).

---

### Task 13: font-ladder.mjs: the scripted end-to-end witness

**Why.** Every B3 unit test stops at the Electron boundary. `fontLadder.test.ts` pins the ladder
and `viewStep` (Tasks 6 and 9). `tintCache.test.ts` and `renderer-imports.test.ts` pin the cache
rule and the `tints.reset()` call (Task 5). None of them runs a window, so none can see the window
change size or the pixels change font. Two defects pass every unit test:
- the renderer keeps the OLD font's tinted glyphs after a switch (Task 5's `tints.reset();`
  removed), so it draws old glyphs in new cells;
- main sends no fresh frame after the new atlas (Task 9's `send();` in `switchFont` removed), so
  the window and the drawing stay in the old font's cell size.

Task 9's Step 9 smoke was a throwaway in `/tmp`. This task commits the witness as a harness that
CI runs. It checks four things:
1. The exact `view:`/`keys:` transcript of Bigger to the top of the 1280x1024 ladder, Smaller to
   the bottom, Fit, View -> Font, and Bigger from a font the menu chose.
2. A screenshot after Bigger crosses from `3270` into `3270gt16`, which must hash-equal the
   `3270gt16` golden.
3. A screenshot after View -> Font `3270-20`, which must hash-equal the `3270-20` golden.
4. A screenshot of Task 11's APL trace after View -> Font `3270gt24`, which must hash-equal Task
   12's `synthetic-apl-font-3270gt24` golden. `3270gt24` has no APL, so its APL cells are the
   bake's stretched fill (Task 4). They are reached only through Task 10b's GE cells (core marks
   them, `drawlist.ts`'s `glyphFor` draws them at page 1). Task 12 photographs the filled atlas
   from startup; this case shows that it also reaches the screen after a font switch. Step 11's
   Control 5 deletes 10b's page-1 draw and shows that only this case fails.

**Depends on (all committed and built before you start):**
- Task 5: `tints.reset();` in `renderer.ts`'s `onAtlas`.
- Task 6: `fontLadder.ts`.
- Task 8: menu ids `view-bigger`, `view-smaller`, `view-fit` and `font:<name>`.
- Task 9: `switchFont`, `applyView`, `ladderMove`, and the seam line
  `view: font=<name> scale=<N> content=<W>x<H>`.
- Task 10b: GE cells (`Cell.ge`, carried by the snapshot) and `drawlist.ts`'s `glyphFor`, which
  draws a GE cell at CG `0x100 | ebcdicToCg(byte)`.
- Task 11: `packages/fixtures/traces/synthetic-apl-glyphs.trace`, the one fixture with GE orders.
- Task 12: `packages/gui/scripts/goldens.mjs` (pure: `CASES`, `GOLDEN_DIR`, `pngShape`), and three
  of its committed goldens, which this harness compares against but never makes. The names, traces,
  argv and sizes are the rows of Task 12's "Golden names" table:
  - `packages/gui/test/golden/synthetic-ispf-font-3270gt16.png` and `.sha256`, 720x400,
    `synthetic-ispf-like.trace` (`extraArgv: ['-efont', '3270gt16', '-scale', '1']`);
  - `packages/gui/test/golden/synthetic-ispf-font-3270-20.png` and `.sha256`, 800x500,
    `synthetic-ispf-like.trace` (`extraArgv: ['-efont', '3270-20', '-scale', '1']`);
  - `packages/gui/test/golden/synthetic-apl-font-3270gt24.png` and `.sha256`, 1120x600,
    `synthetic-apl-glyphs.trace` (`extraArgv: ['-efont', '3270gt24', '-scale', '1']`).

  Each is a trace that shot.mjs drew starting in that font at scale 1. **Do not create goldens
  here.** The harness imports `goldens.mjs` rather than copying it. It takes each golden's `size`
  and `trace` from goldens.mjs's `CASES`, and FAILs by name if the case is absent or replays a
  different trace from the harness case. It checks the golden PNG's size with `pngShape`, so a
  golden taken at a scale other than 1 fails by name instead of as "pixels differ".
  `pngShape` takes a PATH (Task 12: "Takes a PATH, as `decodePng` does"), not a buffer.

**Files:**
- Create: `packages/gui/scripts/font-ladder.mjs` (the harness). The name matches
  `workflow.test.ts`'s loop regex `/for h in ([a-z -]+); do/` (lowercase and `-`, no digits).
- Create: `packages/gui/test/font-ladder-harness-flags.test.ts` (pins the invocation as text,
  like the other `*-harness-flags.test.ts` files).
- Modify: `packages/gui/scripts/xvfb.mjs`: add `privateDisplay(screen)` just before the
  `guiEnv` docblock (today lines 65-66, `/**\n * The environment every Electron run here needs`).
  **This task owns this file and the next one.** The plan's File structure table gives `xvfb.mjs`
  to Task 12, but Task 12 keeps the 1280x1024 screen and lists `xvfb.mjs` and `xvfb.d.mts` as NOT
  modified, so Task 13 is the only task that edits either file and there is no conflict.
- Modify: `packages/gui/scripts/xvfb.d.mts`: the `PrivateDisplay` interface and the
  `privateDisplay` declaration.
- Modify: `.github/workflows/package.yml:215`: add `font-ladder` to the harness loop, and correct
  the comment at lines 210-211, which says no harness starts an Xvfb of its own under `xvfb-run`.
- NOT modified: `README.md` and `docs/live-testing.md`. The README's harness list (line 1701) and
  the witness section for this harness's run are Task 14's (docs, parity, changelog). This task
  reports the run's output for Task 14 to quote.
- Test: `packages/core/test/workflow.test.ts:362-371` is NOT edited. Its case
  `the GUI harness loop runs every harness in packages/gui/scripts (a new one cannot be left out)`
  derives the list from the directory. It FAILS once `font-ladder.mjs` exists, and passes again
  only after the yml edit. That failure is expected and is this task's CI gate. `NOT_HARNESSES`
  does not change: this file is a harness.

No other existing test changes. `shot-flags.test.ts` and `shot.mjs` are untouched. (The flags
test READS `shot.mjs`'s `ARGV` line to compare it, so a later change there will need the same
change here.)

**Facts this task relies on. Re-read them; the source beats this text. Measured 2026-12-01 at
`37b3d22` on this box:**
- The keys seam (`main.ts:2730-2745`) runs `menu:ID` by `getMenuItemById(id).click()`, then
  prints `keys: clicked menu ID`, plus ` (DISABLED)` if the item was disabled before the click and
  ` checked=<bool>` for a radio or checkbox. Then it waits 1500 ms. `click()` also runs a disabled
  item's handler. `menu:font:3270gt16` reaches the id `font:3270gt16`, because the seam slices
  after the first `menu:`.
- **A command's `view:` line comes BEFORE its `keys:` line.** `fit(list, true)` prints from inside
  the click handler (`main.ts:1597-1600`). Measured on the B2 build with
  `TN3270_GUI_KEYS=menu:view-bigger,menu:view-smaller,menu:view-fit`: `view: scale=1
  content=720x350`, then `keys: clicked menu view-bigger (DISABLED)`, and so on. Since Task 9, a
  disabled Bigger or Smaller does nothing (`ladderMove` finds no step), so it prints the `keys:`
  line and NO `view:` line.
- `quitIfKeysOnly` (`main.ts:3676`) quits after the keys when no shot is set. `maybeCapture`
  (`main.ts:3720`) captures `TN3270_GUI_SHOT_MS` after the keys, writes `<path>` and
  `<path>.sha256` (the raw-bitmap hash, as for shot.mjs's goldens), prints
  `shot: <path> <W>x<H>`, and quits. Both exit 0.
- **A menu-driven redraw after the first paint hash-equals a golden taken at startup.** This was
  measured with the scheme instead of the font, because the font does not exist yet. A throwaway
  `/tmp` driver ran today's `dist/` with `TN3270_GUI_KEYS=menu:scheme:green` and host
  `127.0.0.1:3270`, and got `SAME as golden` against `synthetic-ispf-green.sha256`. Against
  `synthetic-ispf.sha256` (the control) it got `DIFFERS`. So nothing in the seam's timing or the
  repaint path stops a post-switch shot from equalling a startup golden.
- **A private Xvfb works here and gives the work area the expected lines assume.** The
  micromamba `Xvfb -displayfd 3 -nolisten tcp -screen 0 1280x1024x24` wrote `0\n` to fd 3 within
  a second. On it, an Electron window with a menu bar and `useContentSize: true` reported
  `workAreaSize` 1280x1024. Every `setContentSize` from 400x200 to 1200x600 was honoured, and
  `capturePage` returned the same size. CI has `Xvfb` on PATH from apt's `xvfb`
  (`package.yml:107`).
- **The harness's own mechanics were exercised against today's `dist/`.** A `/tmp` copy of
  Step 4's file had its imports made absolute and its `CASES` swapped for B2-era cases. It ran
  4 cases and printed `2/4`, exit 1, which was correct for every case:
  - `menu:view-bigger,menu:view-fit` against `view: scale=1 content=720x350`,
    `keys: clicked menu view-bigger (DISABLED)`, ... was `ok`.
  - `menu:scheme:green` against `synthetic-ispf-green` was `ok`.
  - The same keys against `synthetic-ispf` FAILED with `pixels differ`.
  - A golden named `nope` FAILED with `no golden nope.{png,sha256} ... this harness never creates
    one`.
    (That copy read goldens by name from the directory. Step 4's harness first looks the name up
    in goldens.mjs's `CASES`, so a name absent there now FAILs earlier, with `goldens.mjs has no
    case nope`; a name present there whose files are missing still gets the `no golden` line,
    which Step 11's control 4 checks.)

  The private Xvfb was gone afterwards. `privateDisplay('bogus')` rejected in 11 ms with
  `... exited (1) before it named a display`.
- The `view:` lines are printed only under `SEAM_ACTIVE` (`main.ts:289`), which `TN3270_GUI_KEYS`
  sets.
- `TN3270_GUI_KEYS_MS` is read as `Number(env ?? '1200')` (`main.ts:106`), so an EMPTY value is 0,
  not the default. The harness sets it to `'1200'` and does not clear it.
- **View -> Font `3270gt24` draws at 1120x600.** Font clears the scale, so the font draws at its
  Fit. 1120x600 does not fit 80% of the work area (1024x819), and `bestScale` floors at 1. Task 9's
  Step 9 smoke states `view: font=3270gt24 scale=1 content=1120x600` for `menu:font:3270gt24`.
  The window fits the 1280x1024 screen, and the golden `synthetic-apl-font-3270gt24` is the same
  size (`-scale 1`).
- **The APL trace exercises the fill only through GE.** `synthetic-apl-glyphs.trace`'s row 4
  (addresses 243-248) is alpha rho iota omega epsilon quad behind GE. These are CG 314 313 285 464
  284 312, which only `3270` has, so in `3270gt24` they are the bake's stretched fill. Its box is
  page-1 line drawing, which every font has (Task 12's header). `synthetic-ispf-like.trace` has no
  GE order (Task 11: the APL trace is "the ONLY fixture with Graphic Escape orders"). So deleting
  10b's page-1 branch changes only the APL case. Measure this in Step 11's Control 5; do not
  assume it.

**The expected lines, worked by hand. They are not computed with `fontLadder()`; a harness that
asked the code what to expect would agree with any bug in it.** Cells (each BDF's
FONTBOUNDINGBOX): 3270 9x14, 3270gt8 5x8, 3270-12 7x12, 3270gt16 9x16, 3270-20 10x20,
3270gt24 14x24, 3270gt32 18x32. The replay screen is 3279-2-E: 80 columns and 25 rows with the
OIA, so 3270 at scale 1 is 720x350 (the committed `synthetic-ispf.png`).
- **Ladder bound** (the whole 1280x1024 work area): w·s ≤ 1280/80 = 16 and h·s ≤ 1024/25 = 40.96.
  Sorted by height, then width:
  - 3270gt8@1 5x8 → 400x200
  - 3270-12@1 7x12 → 560x300
  - 3270@1 9x14 → 720x350
  - 3270gt16@1 9x16 → 720x400
  - 3270gt8@2 10x16 → 800x400
  - 3270-20@1 10x20 → 800x500
  - 3270gt24@1 14x24 → 1120x600. 3270-12@2 has the same cell and loses as the higher scale.
  - 3270gt8@3 15x24 → 1200x600

  Off the ladder: 3270@2 (18 > 16), 3270gt8@4 (20 > 16), 3270-20@2, 3270gt24@2, and every
  3270gt32 (18 > 16). This is Task 6's `lists the 1280x1024 Xvfb screen ...` list.
- **Fit** (80% of the work area, `windowArea`: 1024x819):
  - 3270gt8: 2, because 800x400 fits and 1200 > 1024.
  - 3270-12: 1, because 1120 > 1024.
  - 3270: 1. 3270gt16: 1, because 1440 > 1024. 3270-20: 1, because 1600 > 1024.
  - 3270gt24: 1. Its 1120 does not fit even at 1, and Fit never goes below 1.

  At startup no font and no scale are chosen, so the window draws 3270 at Fit 1, 720x350.

---

- [ ] **Step 1: Write the failing flags test**

Create `packages/gui/test/font-ladder-harness-flags.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Guards the FONT-LADDER harness's invocation, which `npm test` cannot run.
 *
 * Same reasoning as its siblings (`transfer-harness-flags.test.ts` has the whole argument): a
 * harness outside the fast gate is exempt from every change until somebody remembers it. This reads
 * `font-ladder.mjs` as TEXT and pins the things whose absence would make it pass while proving
 * nothing: an argv the goldens were not taken with, the operator's own preferences, the operator's
 * screen instead of the one its expected lines are worked for, a golden it wrote itself, or a
 * process left behind.
 */
const guiDir = dirname(dirname(fileURLToPath(import.meta.url)));
const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const harness = readFileSync(join(guiDir, 'scripts', 'font-ladder.mjs'), 'utf8');
/** Comments stripped, for the absences: the harness's prose names what it must not do. */
const code = strip(harness);
const shot = readFileSync(join(guiDir, 'scripts', 'shot.mjs'), 'utf8');
const xvfbCode = strip(readFileSync(join(guiDir, 'scripts', 'xvfb.mjs'), 'utf8'));
/** The inside of a script's `const ARGV = [...]` line. */
const argvOf = (src: string): string | undefined => /^const ARGV = \[([^\]]*)\]/m.exec(src)?.[1];

describe('the font-ladder harness', () => {
  it('runs guiMain(), prints which entry it tested, and refuses a stale dist/ or app/', () => {
    expect(harness).toMatch(/const main = guiMain\(\)/);
    expect(harness).toContain('console.log(`entry: ${guiMainLabel()}`)');
    expect(harness).toContain("staleness(main, ['gui', 'canvas'])");
  });

  it("launches with shot.mjs's argv exactly, because the goldens it compares are shot.mjs's", () => {
    const mine = argvOf(harness);
    expect(mine, 'no ARGV list found in font-ladder.mjs').toBeDefined();
    expect(mine).toBe(argvOf(shot));
    expect(code).toMatch(/spawn\(electron, \[main, \.\.\.ARGV, `--user-data-dir=\$\{userData\}`, HOST\]/);
  });

  it('gives every launch its own throwaway userData directory', () => {
    // A saved `efont` or `scale` in the operator's own preferences would move every expected line.
    expect(code).toMatch(/const userData = mkdtempSync\(join\(tmpdir\(\), 'tn3270-font-ladder-'\)\)/);
  });

  it("replays each case's trace with its keys, and clears the seams a shell could leak in", () => {
    expect(code).toMatch(/TN3270_GUI_REPLAY: kase\.trace/);
    expect(code).toContain("'synthetic-ispf-like.trace'");
    expect(code).toContain("'synthetic-apl-glyphs.trace'");
    expect(code).toMatch(/TN3270_GUI_KEYS: kase\.keys/);
    for (const seam of ['CLICKS', 'SELECT', 'TRANSFER', 'URL', 'SIZE', 'CONNECT']) {
      expect(code).toContain(`TN3270_GUI_${seam}: ''`);
    }
  });

  it('runs on its own 1280x1024 Xvfb, the screen its hand-worked ladder is for', () => {
    expect(code).toContain("const SCREEN = '1280x1024x24'");
    expect(code).toMatch(/await privateDisplay\(SCREEN\)/);
    expect(code).toMatch(/process\.env\.DISPLAY = x\.display/);
    expect(xvfbCode).toMatch(/export async function privateDisplay\(screen\)/);
    expect(xvfbCode).toContain("'-displayfd', '3'");
  });

  it('compares with committed goldens of the font switched to, and never writes one', () => {
    // The goldens are Task 12's, named and sized there: imported, never copied.
    expect(code).toContain("import { CASES as GOLDENS, GOLDEN_DIR, pngShape } from './goldens.mjs';");
    expect(code).toContain("golden: 'synthetic-ispf-font-3270gt16'");
    expect(code).toContain("golden: 'synthetic-ispf-font-3270-20'");
    // APL in a font without it, after a switch: the filled atlas reached through GE cells.
    expect(code).toContain("golden: 'synthetic-apl-font-3270gt24'");
    // The golden's trace is the case's, so an APL golden is never judged against the ISPF replay.
    expect(code).toContain('golden.trace !== kase.trace');
    expect(code).not.toMatch(/copyFileSync|writeFileSync/);
    expect(code).toContain('this harness never creates one');
  });

  it('kills by process group and checks it is empty, never by name', () => {
    expect(code).toMatch(/detached: true/);
    expect(code).toMatch(/process\.kill\(-child\.pid, 'SIGKILL'\)/);
    expect(code).toMatch(/groupEmpty\(child\.pid\)/);
    expect(code).toMatch(/await x\.stop\(\)/);
    expect(code).not.toMatch(/pkill|killall/);
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

```bash
cd /home/a/athor/git/tn3270 && npm test -- packages/gui/test/font-ladder-harness-flags.test.ts
```

Expected: the file fails to collect, with
`Error: ENOENT: no such file or directory, open '/home/a/athor/git/tn3270/packages/gui/scripts/font-ladder.mjs'`,
and `Test Files  1 failed (1)`. No test runs.

- [ ] **Step 3: Add `privateDisplay` to the shared Xvfb helper**

In `packages/gui/scripts/xvfb.mjs`, find:

```js
/**
 * The environment every Electron run here needs, plus whatever the caller adds. On a cold box
```

and replace it with:

```js
/**
 * A PRIVATE Xvfb with a STATED screen, for a harness whose expected numbers depend on the work
 * area: `font-ladder.mjs`'s ladder is worked by hand for 1280x1024. `ensureDisplay()` returns
 * whatever DISPLAY the caller has (CI's `xvfb-run` screen, a desktop, or the shared :99), so a
 * harness that trusts it measures someone else's monitor. This starts its own server instead.
 *
 * `-displayfd 3`: the server picks a FREE display number and writes it to fd 3 once it accepts
 * clients, so there is no socket poll and no collision with :99 or with `xvfb-run -a`'s.
 * MEASURED 2026-12-01 with the micromamba Xvfb: it wrote "0\n" within a second, and an Electron
 * window on it reported workAreaSize 1280x1024 and honoured setContentSize from 400x200 to
 * 1200x600, captures included.
 *
 * The binary is the micromamba env's where that exists (this box, with its libraries), else
 * `Xvfb` on PATH (CI: apt's `xvfb`). It REJECTS, never hangs: on a missing binary, an exit before
 * it names a display, or 15 s of silence. `stop()` SIGKILLs it BY PID and resolves true once it
 * has exited, false if it is still there 5 s later. An exit hook kills it too, so a harness that
 * throws leaves no server behind.
 */
export async function privateDisplay(screen) {
  const local = join(GUI_ENV, 'bin', 'Xvfb');
  const bin = existsSync(local) ? local : 'Xvfb';
  const env = bin === local ? { ...process.env, LD_LIBRARY_PATH: join(GUI_ENV, 'lib') } : process.env;
  const child = spawn(bin, ['-displayfd', '3', '-nolisten', 'tcp', '-screen', '0', screen],
    { stdio: ['ignore', 'ignore', 'pipe', 'pipe'], env });
  const kill = () => {
    if (child.pid === undefined) return;
    try { process.kill(child.pid, 'SIGKILL'); } catch { /* gone already */ }
  };
  process.on('exit', kill);
  const exited = new Promise((resolve) => {
    child.once('exit', () => { resolve(true); });
    child.once('error', () => { resolve(true); });
  });
  let stderr = '';
  child.stderr.on('data', (b) => { stderr += b; });
  const display = await new Promise((resolve, reject) => {
    let said = '';
    const refuse = (why) => { clearTimeout(timer); kill(); reject(new Error(why)); };
    const timer = setTimeout(() => { refuse(`${bin} named no display within 15 s: ${stderr.slice(-300)}`); }, 15_000);
    child.once('error', (e) => { refuse(`${bin}: ${e.message}`); });
    child.once('exit', (code, signal) => {
      refuse(`${bin} exited (${code ?? signal}) before it named a display: ${stderr.slice(-300)}`);
    });
    child.stdio[3].on('data', (b) => {
      said += b;
      const m = /^(\d+)\n/.exec(said);
      if (m !== null) { clearTimeout(timer); resolve(`:${m[1]}`); }
    });
  });
  return {
    display,
    pid: child.pid,
    async stop() {
      kill();
      process.off('exit', kill);
      let timer;
      const late = new Promise((resolve) => { timer = setTimeout(() => { resolve(false); }, 5000); });
      try { return await Promise.race([exited, late]); } finally { clearTimeout(timer); }
    },
  };
}

/**
 * The environment every Electron run here needs, plus whatever the caller adds. On a cold box
```

(`spawn`, `existsSync`, `join` and `GUI_ENV` are already in that file. A late `exit` after the
display has resolved calls `refuse` on a settled promise, which does nothing.)

In `packages/gui/scripts/xvfb.d.mts`, find:

```ts
export function guiEnv(extra?: Record<string, string | undefined>): Record<string, string | undefined>;
```

and replace it with:

```ts
export function guiEnv(extra?: Record<string, string | undefined>): Record<string, string | undefined>;
/** A private Xvfb started by `privateDisplay`. */
export interface PrivateDisplay {
  /** `:N`, the free number the server chose. */
  readonly display: string;
  readonly pid: number | undefined;
  /** SIGKILL by PID; true once it has exited, false if it is still there 5 s later. */
  stop(): Promise<boolean>;
}
export function privateDisplay(screen: string): Promise<PrivateDisplay>;
```

- [ ] **Step 4: Create the harness**

Create `packages/gui/scripts/font-ladder.mjs`:

```js
/**
 * B3's end-to-end witness, under Xvfb: the View menu's Bigger and Smaller walk the font ladder,
 * Fit and View -> Font land on the font's Fit, and a screen drawn AFTER a font switch is the very
 * bitmap that font draws from startup.
 *
 * ## WHAT NOTHING ELSE CAN SEE
 *
 * `fontLadder.test.ts` pins the ladder and `viewStep`, `tintCache.test.ts` the cache rule, and
 * `renderer-imports.test.ts` that `onAtlas` calls `reset()`. None of them runs Electron, so none
 * sees the window move or the pixels change. Two defects pass every one of them:
 *  - the renderer keeping the OLD font's tinted glyphs after a switch (`tints.reset()` gone from
 *    `onAtlas`): old glyphs in new cells. Every shot case fails on it.
 *  - main sending no fresh frame after the new atlas (`send()` gone from `switchFont`): the window
 *    and the drawing stay in the old cell size. Every case fails on it.
 * Both were run as controls when this harness was written (see docs/live-testing.md, B3's
 * font-ladder entry, written by Task 14).
 *
 * ## APL AFTER A SWITCH
 *
 * The last case replays `synthetic-apl-glyphs.trace` (APL behind Graphic Escapes) and switches to
 * 3270gt24, which has no APL: its alpha, rho and the rest are the bake's stretched fill from 3270,
 * and a GE cell reaches them only by drawing at page 1 (`drawlist.ts` `glyphFor`, B3 Task 10b;
 * x3270/screen.c:1442-1446). The shot must equal shot.mjs's `synthetic-apl-font-3270gt24`, so the
 * filled atlas reaches the screen after a switch as well as at startup. With 10b's page-1 branch
 * deleted, only this case fails (measured as a control when this was written).
 *
 * ## WHY ITS OWN XVFB
 *
 * The expected lines below are worked BY HAND for one work area, 1280x1024, and never recomputed
 * with the code's own ladder (a harness that asks `fontLadder()` what to expect agrees with any bug
 * in it). So the screen must be that size whatever DISPLAY the caller has: CI's `xvfb-run` screen,
 * a desktop, the shared :99. `privateDisplay` (xvfb.mjs) starts a server of exactly that size on a
 * free display number, and it is killed by PID at the end.
 *
 * ## THE GOLDENS ARE shot.mjs's, AND THIS NEVER WRITES ONE
 *
 * A switched screen is compared with the golden of the font switched TO, which shot.mjs takes
 * starting in that font (B3 Task 12). `ARGV` is shot.mjs's, character for character
 * (`font-ladder-harness-flags.test.ts` compares the two lines), because a golden means something
 * only for the argv it was taken with. A missing golden is a FAIL, never a new baseline: shot.mjs's
 * create-on-missing is exactly what this must not copy. Names, sizes, the directory and the PNG
 * reader come from goldens.mjs, the list shot.mjs itself runs, so the two cannot drift apart. The
 * golden PNG's size is checked too, so a golden taken at another scale fails by name rather than
 * as "pixels differ".
 *
 * ## THE LADDER AT 1280x1024 (3279-2-E: 80 columns, 25 rows with the OIA)
 *
 * Bigger's bound is the whole work area, so w*s <= 1280/80 = 16 and h*s <= 1024/25 = 40.96:
 *   3270gt8@1 5x8 (400x200), 3270-12@1 7x12 (560x300), 3270@1 9x14 (720x350),
 *   3270gt16@1 9x16 (720x400), 3270gt8@2 10x16 (800x400), 3270-20@1 10x20 (800x500),
 *   3270gt24@1 14x24 (1120x600; 3270-12@2 is the same cell and loses as the higher scale),
 *   3270gt8@3 15x24 (1200x600).
 * 3270gt32 is not on it (80*18 = 1440 > 1280), and neither is 3270@2 (18 > 16).
 * Fit is 80% of the work area, 1024x819: 3270, 3270-12, 3270gt16, 3270-20 and 3270gt24 Fit at 1
 * (3270gt24's 1120 does not fit at all, and Fit never goes below 1); 3270gt8 Fits at 2 (800x400;
 * 1200 > 1024 at 3).
 *
 * ## ONE `view:` LINE PER VIEW COMMAND, BEFORE ITS `keys:` LINE
 *
 * `fit(list, true)` prints `view: font=F scale=N content=WxH` from inside the click handler, and
 * the keys seam prints `keys: clicked menu ID` after `click()` returns, so each command's view line
 * comes first (measured 2026-12-01 on the B2 build). A click at either end runs the disabled
 * handler (Electron's `click()` does), which finds no step and does nothing: `(DISABLED)` and NO
 * view line.
 *
 * Every child line of the form `word: ...` (the seam lines: view:, keys:, shot:, title: and the
 * rest) is echoed at column 0 before the case's verdict, so a log of this run carries the
 * transcript itself, not only `ok`.
 *
 *     node packages/gui/scripts/font-ladder.mjs
 *     TN3270_GUI_MAIN=app node packages/gui/scripts/font-ladder.mjs     # against the bundle
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { groupEmpty, until } from '../../../scripts/smoke-lib.mjs';
import { CASES as GOLDENS, GOLDEN_DIR, pngShape } from './goldens.mjs';
import { electron, guiEnv, guiMain, guiMainLabel, privateDisplay, staleness } from './xvfb.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const traces = join(repo, 'packages', 'fixtures', 'traces');
// The same normalised paths goldens.mjs builds, so `golden.trace !== kase.trace` compares strings.
const ISPF = join(traces, 'synthetic-ispf-like.trace');
const APL = join(traces, 'synthetic-apl-glyphs.trace');
const main = guiMain();
console.log(`entry: ${guiMainLabel()}`);

/** dist/ or app/ is what runs and nothing here builds either; see keys.mjs for the argument. Since B3 Task 4 the check also covers the BDFs and the bake script. */
{
  const problem = staleness(main, ['gui', 'canvas']);
  if (problem !== undefined) {
    console.log(`FAIL ${problem.why}`);
    console.log(`     ${problem.fix}`);
    process.exit(1);
  }
}

/** shot.mjs's argv exactly: see the header. */
const ARGV = ['--no-sandbox', '--disable-gpu', '-insecure', '-model', '3279-2-E'];

/** shot.mjs's `synthetic-ispf` host: the trace is replayed, so nothing is dialled. */
const HOST = '127.0.0.1:1';

/** The screen every expected line below is worked for. */
const SCREEN = '1280x1024x24';

/** One launch's bound: the ladder case is 19 clicks at 1.5 s, a 1.2 s settle and Electron's start. */
const RUN_MS = 90_000;

const CASES = [
  {
    name: 'Bigger and Smaller walk the 1280x1024 ladder; Fit and View -> Font land on Fit',
    trace: ISPF,
    keys: [
      ...Array(6).fill('menu:view-bigger'),
      ...Array(8).fill('menu:view-smaller'),
      'menu:view-fit', 'menu:font:3270gt16', 'menu:font:3270-20', 'menu:view-bigger', 'menu:font:3270',
    ].join(','),
    transcript: [
      'view: font=3270gt16 scale=1 content=720x400',     // 9x14 -> 9x16: a font boundary
      'keys: clicked menu view-bigger',
      'view: font=3270gt8 scale=2 content=800x400',      // 9x16 -> 10x16: same height, wider
      'keys: clicked menu view-bigger',
      'view: font=3270-20 scale=1 content=800x500',
      'keys: clicked menu view-bigger',
      'view: font=3270gt24 scale=1 content=1120x600',    // 14x24 is 3270gt24, not 3270-12@2
      'keys: clicked menu view-bigger',
      'view: font=3270gt8 scale=3 content=1200x600',     // the top
      'keys: clicked menu view-bigger',
      'keys: clicked menu view-bigger (DISABLED)',       // at the top: no step, so no view line
      'view: font=3270gt24 scale=1 content=1120x600',
      'keys: clicked menu view-smaller',
      'view: font=3270-20 scale=1 content=800x500',
      'keys: clicked menu view-smaller',
      'view: font=3270gt8 scale=2 content=800x400',
      'keys: clicked menu view-smaller',
      'view: font=3270gt16 scale=1 content=720x400',
      'keys: clicked menu view-smaller',
      'view: font=3270 scale=1 content=720x350',         // back where it started
      'keys: clicked menu view-smaller',
      'view: font=3270-12 scale=1 content=560x300',
      'keys: clicked menu view-smaller',
      'view: font=3270gt8 scale=1 content=400x200',      // the bottom
      'keys: clicked menu view-smaller',
      'keys: clicked menu view-smaller (DISABLED)',
      'view: font=3270gt8 scale=2 content=800x400',      // Fit keeps 3270gt8, at ITS Fit (2, not 1)
      'keys: clicked menu view-fit',
      'view: font=3270gt16 scale=1 content=720x400',     // View -> Font: that font at its Fit
      'keys: clicked menu font:3270gt16 checked=true',
      'view: font=3270-20 scale=1 content=800x500',
      'keys: clicked menu font:3270-20 checked=true',
      'view: font=3270gt24 scale=1 content=1120x600',    // Bigger from a font the menu chose
      'keys: clicked menu view-bigger',
      'view: font=3270 scale=1 content=720x350',
      'keys: clicked menu font:3270 checked=true',
    ],
  },
  {
    // The tint cache and the fresh frame, seen: drawn in 3270 first (every colour's tint built from
    // the 3270 atlas), then one Bigger into another font.
    name: 'Bigger from 3270 crosses into 3270gt16 and draws its golden',
    trace: ISPF,
    keys: 'menu:view-bigger',
    transcript: [
      'view: font=3270gt16 scale=1 content=720x400',
      'keys: clicked menu view-bigger',
    ],
    golden: 'synthetic-ispf-font-3270gt16',
  },
  {
    // The same through View -> Font, into a cell of a different WIDTH (10, not 9).
    name: 'View -> Font 3270-20 draws its golden',
    trace: ISPF,
    keys: 'menu:font:3270-20',
    transcript: [
      'view: font=3270-20 scale=1 content=800x500',
      'keys: clicked menu font:3270-20 checked=true',
    ],
    golden: 'synthetic-ispf-font-3270-20',
  },
  {
    // APL drawn in 3270 first (its own glyphs, through GE cells at page 1), then switched to a font
    // without APL: the filled atlas must reach the screen through the same GE cells.
    name: 'View -> Font 3270gt24 on the APL trace draws its golden (the fill, through GE cells)',
    trace: APL,
    keys: 'menu:font:3270gt24',
    transcript: [
      'view: font=3270gt24 scale=1 content=1120x600',   // Fit floors at 1: 1120 > 1024
      'keys: clicked menu font:3270gt24 checked=true',
    ],
    golden: 'synthetic-apl-font-3270gt24',
  },
];

/** One launch. Its own userData and shot directory; killed by process group whatever happened. */
async function launch(kase) {
  const userData = mkdtempSync(join(tmpdir(), 'tn3270-font-ladder-'));
  // A FRESH directory per run, so a run that captured nothing cannot be judged on a file an
  // earlier run left (memory: harnesses pass on stale artifacts).
  const shotDir = mkdtempSync(join(tmpdir(), 'tn3270-font-ladder-shot-'));
  const shot = kase.golden === undefined ? '' : join(shotDir, 'shot.png');
  const child = spawn(electron, [main, ...ARGV, `--user-data-dir=${userData}`, HOST], {
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: guiEnv({
      TN3270_GUI_REPLAY: kase.trace,
      TN3270_GUI_KEYS: kase.keys,
      // SET, NOT CLEARED: main reads `Number(env ?? '1200')`, so an empty value would be 0.
      TN3270_GUI_KEYS_MS: '1200',
      TN3270_GUI_SHOT: shot,
      TN3270_GUI_SHOT_MS: '2500',
      // Cleared: inherited from the shell, any of these would click, drag, transfer or connect.
      TN3270_GUI_CLICKS: '', TN3270_GUI_SELECT: '', TN3270_GUI_TRANSFER: '', TN3270_GUI_URL: '',
      TN3270_GUI_SIZE: '', TN3270_GUI_CONNECT: '',
    }),
  });
  const run = { stdout: '', stderr: '', code: null, signal: null, closed: false };
  child.stdout.on('data', (b) => { run.stdout += b; });
  child.stderr.on('data', (b) => { run.stderr += b; });
  child.on('error', (e) => { run.stderr += `spawn: ${e.message}\n`; run.closed = true; });
  // On `close`, not `exit`: `exit` can fire before the last stdout chunk has been read.
  child.on('close', (code, signal) => { run.code = code; run.signal = signal; run.closed = true; });
  const finished = await until(() => run.closed, RUN_MS);
  let groupGone = true;
  if (child.pid !== undefined) {
    // The whole group, even after a clean exit: Electron's zygote, GPU and renderer children are
    // in it, and an orphan keeps its process group. Never by name (memory: kill by PID).
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* the group is empty already */ }
    groupGone = await until(() => groupEmpty(child.pid), 5000);
  }
  rmSync(userData, { recursive: true, force: true });
  return { ...run, finished, groupGone, shot, shotDir };
}

/** The first line where the transcript differs, or undefined when it is exactly as wanted. */
function firstMismatch(want, got) {
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    if (want[i] !== got[i]) {
      return `line ${i + 1} of ${want.length}: wanted ${JSON.stringify(want[i] ?? '(no more lines)')}, `
        + `got ${JSON.stringify(got[i] ?? '(no more lines)')}`;
    }
  }
  return undefined;
}

/** The screenshot against the committed golden of the font switched to (goldens.mjs's case `kase.golden`). */
function checkShot(kase, r, lines) {
  const name = kase.golden;
  const golden = GOLDENS.find((g) => g.name === name);
  if (golden === undefined) {
    return [`goldens.mjs has no case ${name}: shot.mjs's case for that font (B3 Task 12) names it`];
  }
  if (golden.trace !== kase.trace) {
    return [`goldens.mjs's ${name} replays ${golden.trace}, but this case replays ${kase.trace}`];
  }
  if (!lines.includes(`shot: ${r.shot} ${golden.size}`)) {
    const said = lines.find((l) => l.startsWith('shot: ')) ?? '(no shot: line)';
    return [`wanted "shot: <path> ${golden.size}", got ${JSON.stringify(said)}`];
  }
  const hashFile = `${r.shot}.sha256`;
  if (!existsSync(hashFile)) return ['the capture wrote no .sha256'];
  const goldenHash = join(GOLDEN_DIR, `${golden.name}.sha256`);
  const goldenPng = join(GOLDEN_DIR, `${golden.name}.png`);
  if (!existsSync(goldenHash) || !existsSync(goldenPng)) {
    return [`no golden ${golden.name}.{png,sha256} in packages/gui/test/golden: shot.mjs's case for `
      + 'that font makes it (B3 Task 12), and this harness never creates one'];
  }
  let size;
  try {
    // A PATH: goldens.mjs's pngShape reads the file itself, as smoke-lib's decodePng does.
    const shape = pngShape(goldenPng);
    size = `${shape.width}x${shape.height}`;
  } catch (err) {
    size = `unreadable (${err.message})`;
  }
  if (size !== golden.size) {
    return [`the golden ${golden.name}.png is ${size}, not ${golden.size}: it is not that font at scale 1`];
  }
  const got = readFileSync(hashFile, 'utf8').trim();
  const want = readFileSync(goldenHash, 'utf8').trim();
  if (got !== want) {
    return [`pixels differ from ${golden.name}: golden ${want.slice(0, 16)}, actual ${got.slice(0, 16)}; `
      + `look at ${r.shot} beside ${goldenPng}`];
  }
  return [];
}

/** Every problem with one run; empty is a pass. */
function check(kase, r) {
  const problems = [];
  if (!r.finished) problems.push(`did not exit within ${RUN_MS / 1000} s`);
  else if (r.code !== 0) problems.push(`exited ${r.code ?? r.signal}, not 0`);
  const lines = r.stdout.split('\n');
  // Level 3 is 'error' (shot.mjs and keys.mjs filter the same way, with the same deprecation note).
  for (const l of lines.filter((x) => x.startsWith('renderer[3]'))) problems.push(`the renderer threw: ${l}`);
  const got = lines.filter((l) => /^(view|keys): /.test(l));
  const mismatch = firstMismatch([...kase.transcript, `keys: sent ${kase.keys}`], got);
  if (mismatch !== undefined) problems.push(mismatch);
  if (kase.golden !== undefined) problems.push(...checkShot(kase, r, lines));
  if (!r.groupGone) problems.push('a process survived the kill (its process group is not empty)');
  return problems;
}

let x;
try {
  x = await privateDisplay(SCREEN);
} catch (err) {
  console.log(`FAIL no private display: ${err.message}`);
  process.exit(1);
}
// `guiEnv()` takes DISPLAY from `ensureDisplay()`, which returns process.env's: so ours goes there.
process.env.DISPLAY = x.display;
console.log(`display: ${x.display} ${SCREEN}, a private Xvfb (pid ${x.pid})`);

let passed = 0;
for (const kase of CASES) {
  const r = await launch(kase);
  // The child's seam lines, at column 0, so a log of this run holds the transcript (Task 14 quotes
  // its `view: font=` lines and greps it for connection lines).
  for (const l of r.stdout.split('\n').filter((s) => /^[a-z]+: /.test(s))) console.log(l);
  const problems = check(kase, r);
  if (problems.length === 0) {
    passed++;
    console.log(`ok       ${kase.name}`);
    rmSync(r.shotDir, { recursive: true, force: true });
  } else {
    // The shot directory is KEPT on a failure, for a human to look at.
    console.log(`FAIL     ${kase.name}`);
    for (const p of problems) console.log(`         ${p}`);
    // stderr only when the PROCESS failed: a clean run's stderr is Chromium's dbus noise, which
    // buried the one problem line when it was printed for every failure (measured 2026-12-01).
    if (!r.finished || r.code !== 0) {
      for (const l of r.stderr.split('\n').filter((s) => s !== '').slice(-6)) console.log(`         stderr| ${l}`);
    }
  }
}

const xGone = await x.stop();
if (!xGone) console.log(`FAIL     the private Xvfb (pid ${x.pid}) survived its SIGKILL`);
console.log(`\n${passed}/${CASES.length}`);
process.exit(passed === CASES.length && xGone ? 0 : 1);
```

- [ ] **Step 5: Run the flags test (passes) and the workflow test (fails, as it should)**

```bash
cd /home/a/athor/git/tn3270 && npm test -- packages/gui/test/font-ladder-harness-flags.test.ts packages/core/test/workflow.test.ts
```

Expected:
- `font-ladder-harness-flags.test.ts`: 7 passed.
- `workflow.test.ts`: exactly 1 failed,
  `the GUI harness loop runs every harness in packages/gui/scripts (a new one cannot be left out)`.
  It fails on `toEqual`, and the diff's Expected array (the directory listing) has
  `"font-ladder"` where the Received array (the yml loop) does not. The new harness is not in CI
  yet. Every other `workflow.test.ts` case passes.

- [ ] **Step 6: Put it in CI's loop**

In `.github/workflows/package.yml`, find:

```yaml
          for h in shot keys clicks select transfer connect seam-errors; do
```

and replace it with:

```yaml
          for h in shot keys clicks select transfer connect seam-errors font-ladder; do
```

The loop runs each harness under `${{ matrix.xvfb }}` (`xvfb-run ... 1280x1024x24`). This one
ignores that display and starts its own, so it needs `Xvfb` on PATH. CI has it: apt's `xvfb`,
which `xvfb-run` itself uses.

In the same file, the comment above that step (lines 210-211) is no longer true for every
harness. Find:

```yaml
      # xvfb.mjs ensureDisplay() returns it and starts no Xvfb of its own.
```

and replace it with:

```yaml
      # xvfb.mjs ensureDisplay() returns it and starts no Xvfb of its own -- except font-ladder,
      # which starts a private 1280x1024 Xvfb (xvfb.mjs privateDisplay) whatever DISPLAY is.
```

README.md:1701's prose list is Task 14's (step l), which copies this loop. Do not edit it here:
Task 14 finds that line by its current text. (No test reads the README list; only
`workflow.test.ts` reads `package.yml`.)

- [ ] **Step 7: Build, typecheck, and run the whole suite**

```bash
cd /home/a/athor/git/tn3270 && npm run build && npm run typecheck && npm test 2>&1 | tail -5
```

Expected:
- The build and the typecheck exit 0. `typecheck:tests` covers `xvfb.d.mts` through
  `xvfbMain.test.ts`, which imports `xvfb.mjs`.
- vitest: every file passes. The totals are the pre-task totals plus 1 file and plus 7 tests.
  `workflow.test.ts` is green again.

- [ ] **Step 8: Run the harness on dist/, then on the bundle**

```bash
cd /home/a/athor/git/tn3270 && node packages/gui/scripts/font-ladder.mjs; echo "exit $?"
```

Expected, in about a minute (`<N>` and `<P>` vary):

```
entry: dist (/home/a/athor/git/tn3270/packages/gui/dist/main.js)
display: :<N> 1280x1024x24, a private Xvfb (pid <P>)
<the ladder case's seam lines>
ok       Bigger and Smaller walk the 1280x1024 ladder; Fit and View -> Font land on Fit
<the Bigger case's seam lines>
ok       Bigger from 3270 crosses into 3270gt16 and draws its golden
<the Font case's seam lines>
ok       View -> Font 3270-20 draws its golden
<the APL case's seam lines>
ok       View -> Font 3270gt24 on the APL trace draws its golden (the fill, through GE cells)

4/4
exit 0
```

Each `<... seam lines>` is that child's `word: ...` stdout lines, in order. Among them are the
case's `view:`/`keys:` lines: the ladder case's 37 (its 36 transcript lines and `keys: sent ...`),
and each shot case's 3. A shot case also has its `shot: /tmp/tn3270-font-ladder-shot-.../shot.png
720x400` line (`800x500` for the Font case, `1120x600` for the APL case). Any `title:` or other
seam lines the build prints appear as well.
`rg -n '^view: font=' ` on a log of this run must print the ladder case's 17 `view:` lines and one
for each shot case.

Then `ps -p <P>` prints only its header: the Xvfb is gone.

```bash
cd /home/a/athor/git/tn3270 && npm run bundle:gui && TN3270_GUI_MAIN=app node packages/gui/scripts/font-ladder.mjs; echo "exit $?"
```

Expected: the same, with `entry: app (/home/a/athor/git/tn3270/packages/gui/app/main.js)`, then
`4/4` and `exit 0`.

**If anything differs, stop.** Do not edit the expected lines to match the output, and do not
re-baseline a golden. A transcript line that differs is a ladder, Fit or wiring question for
Tasks 6, 8 and 9. A `pixels differ` with a matching transcript means the switched screen is not
the screen that font draws from startup. Open the kept shot beside the golden and find out why;
that difference is what this harness exists to catch. If ONLY the APL case has `pixels differ`,
compare the APL cells first (row 4, columns 3-8, at 14x24): they are the filled codes and Task
10b's page-1 draw, which the other cases never use. `the golden ... is WxH` means Task 12's
golden was not taken at scale 1. `goldens.mjs's <name> replays <path>` means Task 12's case uses a
different trace from this one. Report each finding.

- [ ] **Step 9: Commit**

```bash
cd /home/a/athor/git/tn3270 && git add packages/gui/scripts/font-ladder.mjs \
  packages/gui/test/font-ladder-harness-flags.test.ts packages/gui/scripts/xvfb.mjs \
  packages/gui/scripts/xvfb.d.mts .github/workflows/package.yml && git commit -F - <<'EOF'
gui: font-ladder.mjs -- Bigger/Smaller/Font witnessed end to end under Xvfb

A new GUI harness, in CI's loop on dist/ and on the bundle. On its own
1280x1024 Xvfb (xvfb.mjs privateDisplay, -displayfd, killed by PID) it
replays synthetic-ispf through the keys seam and asserts the exact
view:/keys: transcript: Bigger to the top of the hand-worked ladder
(3270gt16, 3270gt8@2, 3270-20, 3270gt24, 3270gt8@3, then DISABLED with no
view line), Smaller to 3270gt8@1, Fit to 3270gt8's Fit of 2, View -> Font,
and Bigger from a menu-chosen font. Two cases photograph the screen right
after a switch (Bigger into 3270gt16, Font 3270-20) and require Task 12's
golden of that font: the tint cache reset and the fresh frame, seen.
A fourth replays the APL trace and switches to 3270gt24, which has no APL,
and requires synthetic-apl-font-3270gt24: the filled atlas reaches the
screen after a switch through GE cells drawn at page 1.
Its argv is pinned to shot.mjs's; it never writes a golden.

Generated with AI

Co-Authored-By: SLAC AI
EOF
```

- [ ] **Step 10: Control: the flags test fails on the defects it pins**

Everything is committed, so `git checkout --` restores each file. For each mutation: apply it,
run `npm test -- packages/gui/test/font-ladder-harness-flags.test.ts`, check the named case fails,
then restore with `git checkout -- packages/gui/scripts/font-ladder.mjs`.

1. An argv the goldens were not taken with:
   `sed -i "s/^const ARGV = \['--no-sandbox', '--disable-gpu', '-insecure', '-model', '3279-2-E'\];/const ARGV = ['--no-sandbox', '--disable-gpu', '-insecure'];/" packages/gui/scripts/font-ladder.mjs`
   -> 1 failed: `launches with shot.mjs's argv exactly, because the goldens it compares are
   shot.mjs's`. It is an `expected ... to be ...` string comparison, with `'-model', '3279-2-E'`
   only on the expected side.
2. The operator's own preferences:
   `sed -i "s|const userData = mkdtempSync(join(tmpdir(), 'tn3270-font-ladder-'));|const userData = '/tmp/tn3270-font-ladder';|" packages/gui/scripts/font-ladder.mjs`
   -> 1 failed: `gives every launch its own throwaway userData directory`.

- [ ] **Step 11: Control: the harness fails on each defect it is for**

For each mutation: apply it, run the ROOT `npm run build` (every one of these files reaches the
harness only through `dist/`), run `node packages/gui/scripts/font-ladder.mjs`, and compare with
the stated output. Then restore with `git checkout -- <file> && npm run build`. Use `dist/` only;
the bundle adds nothing to these controls. If an anchor below is not found, the earlier task's
code differs from its plan. Find the equivalent line in the source, mutate that, and report the
difference.

1. **Task 5's tint reset reverted** (the renderer keeps the old font's tinted glyphs):
   ```bash
   node -e 'const fs=require("fs");const p="packages/canvas/src/renderer.ts";const s=fs.readFileSync(p,"utf8");const a="  blank = new Set(message.blank);\n  tints.reset();\n";if(!s.includes(a))throw new Error("anchor");fs.writeFileSync(p,s.replace(a,"  blank = new Set(message.blank);\n"))'
   ```
   Expected: `1/4` and exit 1. The ladder case is `ok`: the window sizes do not depend on the
   tints. All three shot cases `FAIL`, each with one line
   `pixels differ from synthetic-ispf-font-3270gt16: golden <16 hex>, actual <16 hex>; look at ...`
   (`synthetic-ispf-font-3270-20` and `synthetic-apl-font-3270gt24` for the others). Their transcripts and `shot:` sizes match. The
   frame is in the new layout; only the glyph bitmaps are the old font's.
   Restore: `git checkout -- packages/canvas/src/renderer.ts && npm run build`.
2. **Task 9's fresh frame dropped** (no `send()` after the new atlas):
   ```bash
   node -e 'const fs=require("fs");const p="packages/gui/src/main.ts";const s=fs.readFileSync(p,"utf8");const a="    shipAtlas(next);\n    send();\n";if(!s.includes(a))throw new Error("anchor");fs.writeFileSync(p,s.replace(a,"    shipAtlas(next);\n"))'
   ```
   Expected: `0/4` and exit 1. The forced fit re-sizes from the stale 3270 list, so each case's
   first problem is its line 1:
   - ladder: `line 1 of 37: wanted "view: font=3270gt16 scale=1 content=720x400", got "view: font=3270gt16 scale=1 content=720x350"`
   - Bigger shot: `line 1 of 3: wanted "view: font=3270gt16 scale=1 content=720x400", got "view: font=3270gt16 scale=1 content=720x350"`,
     then `wanted "shot: <path> 720x400", got "shot: /tmp/tn3270-font-ladder-shot-.../shot.png 720x350"`
   - Font shot: `line 1 of 3: wanted "view: font=3270-20 scale=1 content=800x500", got "view: font=3270-20 scale=1 content=720x350"`,
     then the same `shot:` problem with `800x500`.
   - APL shot: `line 1 of 3: wanted "view: font=3270gt24 scale=1 content=1120x600", got "view: font=3270gt24 scale=1 content=720x350"`,
     then the same `shot:` problem with `1120x600`.

   Restore: `git checkout -- packages/gui/src/main.ts && npm run build`.
3. **The ladder's collision rule reversed** (keeps the higher scale). This shows that the
   transcript checks the font and not only the size:
   ```bash
   sed -i 's/scale < held.scale/scale > held.scale/' packages/gui/src/fontLadder.ts
   ```
   Expected: `3/4` and exit 1. Only the ladder case fails, with
   `line 7 of 37: wanted "view: font=3270gt24 scale=1 content=1120x600", got "view: font=3270-12 scale=2 content=1120x600"`.
   The content size is the same, and the font and scale are not.
   Restore: `git checkout -- packages/gui/src/fontLadder.ts && npm run build`.
4. **A missing golden is refused, not created:**
   ```bash
   mv packages/gui/test/golden/synthetic-ispf-font-3270-20.sha256 /tmp/ && node packages/gui/scripts/font-ladder.mjs; ls packages/gui/test/golden/synthetic-ispf-font-3270-20.sha256
   ```
   Expected: `3/4`. The Font case `FAIL`s with
   `no golden synthetic-ispf-font-3270-20.{png,sha256} in packages/gui/test/golden: shot.mjs's case for that font makes it (B3 Task 12), and this harness never creates one`.
   The `ls` then reports `No such file or directory`: the harness wrote nothing.
   Restore: `mv /tmp/synthetic-ispf-font-3270-20.sha256 packages/gui/test/golden/` (no build needed).
5. **Task 10b's page-1 draw deleted** (GE cells drawn through page 0, as before B3). This shows
   that the APL case sees what no other case here sees. The anchor is Task 10b Step 15's
   `glyphFor` branch, the same block 10b's Control 17 deletes. The build still passes, because
   `tsconfig.base.json` has no `noUnusedLocals` and the then-unused `CG_PAGE_1` and
   `CG_DEFAULT_CHAR` imports are allowed:
   ```bash
   node -e 'const fs=require("fs");const p="packages/canvas/src/drawlist.ts";const s=fs.readFileSync(p,"utf8");const a="  if (raw.ge === true && raw.ebcdic !== 0x00) {\n    const cg = CG_PAGE_1 | ebcdicToCg(raw.ebcdic);\n    return column(atlas, atlas.index[cg] === undefined ? CG_DEFAULT_CHAR : cg);\n  }\n";if(!s.includes(a))throw new Error("anchor");fs.writeFileSync(p,s.replace(a,""))'
   ```
   Expected: `3/4` and exit 1. The ladder case and both `synthetic-ispf` shot cases are `ok`,
   because that trace has no GE order. The APL case `FAIL`s with one line
   `pixels differ from synthetic-apl-font-3270gt24: golden <16 hex>, actual <16 hex>; look at ...`.
   Its transcript and its `shot: ... 1120x600` match: the window is right, and the GE cells drew
   page-0 glyphs (alpha `b0` as cp037 `^`, Task 10b's header). If the APL case passes, the shot
   is not drawing the GE cells at all. Stop and report it.
   Restore: `git checkout -- packages/canvas/src/drawlist.ts && npm run build`.

After the last restore, run `npm run build`. Then `git status --short` prints nothing, and
`node packages/gui/scripts/font-ladder.mjs` prints `4/4` again.

- [ ] **Step 12: After the push, read CI**

When the branch is pushed, run `/usr/bin/gh run list --limit 3`. Then open the run for that
commit: `/usr/bin/gh run view <id> --log | rg -n 'font-ladder|[0-9]+/4$'`. Use `/usr/bin/gh`,
not `gh`; the LSST stack shadows it. The `GUI harnesses on dist/ and on the bundle` step must
show `font-ladder on dist` and `font-ladder on app (TN3270_GUI_MAIN=app)`, each ending in `4/4`.

A CI-only failure to look for first: `FAIL no private display`. It means the runner has no
`Xvfb` on PATH, and the fix is in `package.yml`'s `apt` list, not in the harness. A
`cannot open display` from Electron would point at `XAUTHORITY`, which `xvfb-run` exports for
ITS display. If it appears, pass `XAUTHORITY: undefined` in the harness's `guiEnv` extras, and
record the measurement in the header.

**Report, in the task report:**
- Any anchor that differed from this text. List them; Tasks 5, 6, 9, 10b and 12 are the likely sources.
- Verbatim, for Task 14's live-testing section: the Step 8 output, on `dist/` and on `app/`
  (seam lines included), and the first problem line of each of the five Step 11 controls.
- `xvfb.mjs`/`xvfb.d.mts` gained `privateDisplay` (the file table gives both to this task; Task 12
  leaves them unmodified). Task 14's live-testing *Controls* bullet is filled from this report's
  five control lines.

---

### Task 14: Docs, parity, changelog, HANDOFF

**Depends on:** Tasks 1-13 and 10b, all committed. This task changes no code and no test. It
brings every document that describes fonts, the View menu, the goldens, Graphic Escape (GE)
characters and the parity rows up to what those tasks built. Task 10b's user-visible change is
that a character the host sends behind a Graphic Escape (APL, and GE box drawing) now draws from
the font's page 1 as x3270 draws it, copies and shows in the TUI as its APL character, and goes
back to the host behind its GE order. Before 10b it drew, copied and read back as the unrelated
code-page character with the same byte (GE alpha `b0` as `^`), in every front end.

The parity test (`packages/core/test/parity.test.ts`, *the committed checklist*) is the one
machine check here. It fails when the checklist cites a live heading that does not exist, or
cites a file that does not exist, and when `docs/parity.md` is not what `render` produces. For
the README, the check is an `rg` for every stale summary phrase. It is run before the edits, with
the 20 hits listed in Step 7, and must find none after them.

**Why this is its own task.** Summary lines outlive their corrections. The README describes "x3270's
own 3270 bitmap font" in five places, `packages/gui/README.md`, the gui `package.json`
description, the canvas README and the canvas `package.json` description each once more, and two Verification rows and one web README
paragraph quote golden counts that Task 12 changed. Each is listed below with its current text,
read at `37b3d22`. Tasks 3 and 10 already edited two README places (the *License* paragraph and
the gateway's inherited-flags paragraph). This task builds on Task 3's paragraph and checks
Task 10's. It does not redo them. Task 10b edited no document. The only text that claimed GE was
"stored as an ordinary byte" was two code comments in `execute.ts`, which 10b rewrote (Step 1
checks this). So the README has no stale GE line to remove. It gets three NEW statements instead
(Step 8 (q)-(s)), because nothing in it says what a GE character does today.

**THE SOURCE BEATS THIS TEXT.** The line numbers below are from `37b3d22`. Tasks 3 and 10 add
lines to `README.md`, so find each anchor by its quoted text, not its line number. If an anchor
is not found exactly, stop and re-read the paragraph. Do not apply the replacement to
near-matching text.

**Facts this task rests on (re-read them):**
- Parity commands: `node scripts/parity.mjs render | uncovered | check | gate`
  (`scripts/parity.mjs:296-356`). `render` writes `docs/parity.md`. Never edit `docs/parity.md` by
  hand: `parity.test.ts` compares it with `render(checklist)` byte for byte. `check` requires a
  non-blank `gap` on a `partial` row. It also requires every `evidence.code`/`evidence.tests` path
  to exist, and `evidence.live` to be a heading of `docs/live-testing.md`, compared exactly with
  the `## ` stripped (`parity.mjs:53-67, 182-188`).
- **`partial` blocks the gate just as `missing` does** (`blocking()`, `parity.mjs:249`). So moving
  `emulator-font` from missing to partial leaves `node scripts/parity.mjs gate` at **`parity gate:
  FAIL, 97 blocking`**, as at `37b3d22`. The count does not drop, and that is expected. The
  rendered status table moves one row: `partial` 29 to **30**, `missing` 62 to **61**.
  `Passing the gate: 61 of 158 rows` is unchanged. (Measured 2026-12-01 by rendering the two
  rows below into `/tmp` with `render()` and `blocking()` from `scripts/parity.mjs`.)
- `docs/live-testing.md` witness sections are `## <what>, <how> — YYYY-MM-DD`, with an em dash,
  newest first, placed after the *Executed so far* list. At `37b3d22` the newest is line 930,
  `## File → Connect… against VM/370 and TK5, from the GUI — 2026-11-30`. The new sections go
  just before it.
- Changelog fragments: `changelog.d/YYYYMMDD_HHMMSS_athornton_<branch_with_underscores>.md`
  (`changelog.d/scriv.ini`, `_template.md.jinja`, `docs/releasing.md:36-53`), with `### <category>`
  headings from scriv.ini's four categories and `- ` items in user language. `~/.local/bin/uvx`
  is absent here, but `/usr/bin/uv` is present, and `uv tool run scriv` is the same command
  (`docs/releasing.md:50-52`). The template only contributes the category headings, so a
  hand-written file is equivalent when uv cannot fetch scriv.
- Task 13 does NOT write `docs/live-testing.md` or the README's CI harness list (task-13
  *Files*, "NOT modified: `README.md` and `docs/live-testing.md`"; its Step 6 leaves README
  line 1701 to this task). It reports the run for this task to quote, and its harness echoes
  every child seam line (`view:`, `keys:`, `shot:` ...) at column 0 before each case's
  `ok`/`FAIL`, so a log of the run holds the transcript.
- `docs/HANDOFF.md` line 1 is a long `# Handoff — state as of …` heading, latest first. Line 8 is
  `## START HERE — LATEST FIRST; NEXT: 15b's host list, B3, or the deferred list (15b C merged)`.
  Entries are bold-led paragraphs, `**DATE, LATEST: WHAT, BUILT** on branch …`. Both line 1 and
  line 8 change. Dated older entries (the `1/1`, `2/2 goldens` counts at 805/810/908/913, and
  `browser-shot 1/1` at 999/1053/1059) are records, and are NOT edited (Task 12's instruction).
- `docs/live-testing.md:1013` (`view: scale=N content=WxH`) is the dated record of the
  2026-11-27 run and is NOT edited (Task 9's instruction). The new section quotes the new seam
  line, `view: font=<name> scale=<N> content=<W>x<H>`.
- The 1280x1024 ladder for an 80x25-cell screen (24x80 plus the OIA row), worked by hand from
  the BDF cells (9x14, 5x8, 7x12, 9x16, 10x20, 14x24, 18x32), is: `3270gt8`@1 5x8 (400x200),
  `3270-12`@1 7x12 (560x300), `3270`@1 9x14 (720x350), `3270gt16`@1 9x16 (720x400),
  `3270gt8`@2 10x16 (800x400), `3270-20`@1 10x20 (800x500), `3270gt24`@1 14x24 (1120x600), and
  `3270gt8`@3 15x24 (1200x600). That is eight steps. `3270-12`@2 is also 14x24 and gives way to
  `3270gt24`@1. `3270gt32`@1 is 1440 wide and does not fit. This list matches Task 6's test
  *lists the 1280x1024 Xvfb screen the harnesses use, without 3270gt32*.
- **No parity row covers GE drawing, and none can be added for it.** A row's `covers` lists
  x3270 names from `docs/parity/x3270-names.json` (options, actions, menus, resources, toggles),
  and drawing a GE character from page 1 is data-stream behaviour with no x3270 name. Searched at
  `37b3d22`: `rg -n -i 'graphic escape|\bGE\b|apl|character set' docs/parity/checklist.yaml`
  finds only `apl-mode` (lines 654-661, area `keyboard`, covering `option:-apl`,
  `toggle:aplMode` and `resource:aplCircledAlpha`), plus character-set mentions in the unrelated
  `new-environ`, `code-page`, `dbcs`, `transfer-remap` and `about-config` rows. `apl-mode` is
  about TYPING APL (x3270's APL keymap), which 10b does not implement (10b *Not done*: the GE key
  and APL paste belong to it). So its status stays
  `missing`, and only its `gui` text changes, to say what now works and what still does not. The
  row that gains evidence is `emulator-font`: its APL fill is visible only through GE cells, so it
  cites `drawlist.ts` and `drawlistGe.test.ts`. `aplCircledAlpha` affects only x3270's
  non-3270 display fonts (`apl_to_udisplay`, x3270/screen.c:2567-2568, reached only when
  `!ss->extended_3270font`, :1444-1451), so it has no counterpart here either way.
- **Task 13 has four cases, and Task 12 twelve goldens.** Task 13's `CASES` are the ladder case
  (37 transcript lines, 17 of them `view:` lines), the Bigger shot, the Font `3270-20` shot, and
  the APL case (`synthetic-apl-glyphs.trace`, View → Font `3270gt24`, against
  `synthetic-apl-font-3270gt24`). It prints `4/4`. Its Step 11 has five controls, the fifth
  deleting 10b's page-1 branch. Task 12's `shot.mjs` prints `12/12 goldens matched`: the two
  schemes, seven `synthetic-ispf-font-<name>` cases, and three APL cases,
  `synthetic-apl-font-3270` (720x350), `-3270gt16` (720x400, the exact half of the fill rule) and
  `-3270gt24` (1120x600, the stretch half). `browser-shot.mjs` stays at 2 cases.
- **What 10b changed that a user or a script can see** (task-10b *Unchanged, checked* and its
  commit messages): the GUI and the browser draw a GE cell at CG `0x100 | ebc2cg0[byte]`, from the
  raw byte, never through the session code page; a GE byte whose page-1 code the font lacks draws
  the font's default character, 514, a stipple, as x3270's X server shows it; a GE NULL draws
  blank, where x3270 draws that stipple (a DECLARED difference). The TUI, copy (GUI and browser),
  `Screen.rowText`, and so the CLI's `Ascii()`, show the cell's `apl2uc` character (`⍺`, `┌`,
  `─`), and a byte with no translation is a space, as in s3270 and c3270. Read Buffer and Read
  Modified send a GE cell back behind a GE order (`08`). Read Buffer sends a GE null as `GE 00`,
  and Read Modified suppresses it like any null. The CLI's `ScreenJson` prints a GE cell as
  `{"kind":"char","ebcdic":176,"ge":true}`. Not done: an SA or SFE APL character set (`F1`) is
  still dropped (`saTypeImplemented`), and nothing types or pastes a GE character.

**Files:**
- Modify: `docs/parity/checklist.yaml`. Replace rows `apl-mode` (lines 654-661), `emulator-font`
  (lines 771-778) and `window-size-and-font-scale` (lines 779-791).
- Regenerate (by command only): `docs/parity.md`. The status table lines 12-13 and the three rows
  (lines 62, 112 and 134) change.
- Modify: `docs/live-testing.md`. Insert two sections before line 930.
- Modify: `README.md`, at lines 134-135, 188, 217-218, 227, 270-279, 289, 300-307, 442-443, 598,
  1323, 1326, 1427-1428, 1452, 1655-1659, 1701, 1717 and 1743, plus the *License* paragraph Task 3
  wrote.
- Modify: `packages/gui/README.md` (lines 3-4), `packages/gui/package.json` (line 4,
  `description`), `packages/canvas/README.md` (line 3), `packages/canvas/package.json` (line 4,
  `description`) and `packages/web/README.md` (lines 275 and 280-283).
- Create: `changelog.d/20261201_120000_athornton_b3_other_fonts.md`
- Modify: `docs/HANDOFF.md` (line 1, line 8, and a new entry before line 10)
- Test (unchanged, run): `packages/core/test/parity.test.ts`

**Existing tests that change:** none are edited. `parity.test.ts` *has no problems* and
*docs/parity.md is exactly what render produces* fail on purpose between Step 2 and Step 5. That
is this task's failing test. `packages/core/test/manifests.test.ts` checks only that a
`description` exists, so the new gui and canvas descriptions pass it.

- [ ] **Step 1: Check the preconditions and capture the witnesses**

```bash
cd /home/a/athor/git/tn3270
git branch --show-current
git status --short
ls packages/canvas/src/fonts.ts packages/canvas/src/fillGlyph.ts packages/canvas/test/fonts.test.ts \
  packages/canvas/test/fillGlyph.test.ts packages/canvas/test/bake.test.ts packages/canvas/test/fontLicence.test.ts \
  packages/gui/src/fontLadder.ts packages/gui/test/fontLadder.test.ts packages/gui/scripts/font-ladder.mjs \
  packages/gui/scripts/goldens.mjs packages/gui/test/goldens.test.ts packages/gui/test/font-ladder-harness-flags.test.ts \
  packages/web/test/args.test.ts packages/canvas/scripts/build-atlas.mjs \
  packages/core/src/apl.ts packages/core/test/ge.test.ts packages/canvas/test/drawlistGe.test.ts \
  packages/canvas/src/drawlist.ts packages/fixtures/traces/synthetic-apl-glyphs.trace >/dev/null && echo files-ok
rg -n 'view: font=' packages/gui/src/main.ts
rg -n 'CG_PAGE_1 \| ebcdicToCg\(raw\.ebcdic\)' packages/canvas/src/drawlist.ts
rg -n 'ordinary byte|loadable character sets' packages/core/src/stream/execute.ts; echo "stale-ge exit $?"
node scripts/parity.mjs check; echo "check exit $?"
node scripts/parity.mjs gate 2>/dev/null
rg -n 'for h in' .github/workflows/package.yml
```

Expected:
- the branch is `b3-other-fonts` (Task 1 Step 1 cuts it). If it is another name, use that name
  wherever this task writes `b3-other-fonts`, and in the changelog file name with `-` changed to
  `_`;
- `git status --short` prints nothing;
- `files-ok`;
- one `main.ts` line containing `` `view: font=${chosenFont} scale=${scale} content=${w}x${h}\n` ``;
- one `drawlist.ts` line, 10b's `const cg = CG_PAGE_1 | ebcdicToCg(raw.ebcdic);`;
- no `execute.ts` line, then `stale-ge exit 1`: 10b replaced both "stored as an ordinary byte"
  comments. If either prints, 10b Step 5 was not applied;
- `check exit 0`;
- `parity gate: FAIL, 97 blocking`;
- one `package.yml` line listing the harness loop with `font-ladder` in it (Task 13 added it).
  Keep that exact list for Step 9 (h).

If any of these is missing, an earlier task is unfinished. Stop and report it. Do not write docs
for code that is not there.

Then build, run the suite and run the three witnesses whose output the docs quote. `DISPLAY` must
be unset, so `xvfb.mjs` starts its own 1280x1024 screen:

```bash
cd /home/a/athor/git/tn3270
npm run build && npm test 2>&1 | rg '^\s+(Test Files|Tests) ' | tee /tmp/t14-counts.txt
env -u DISPLAY node packages/gui/scripts/font-ladder.mjs 2>&1 | tee /tmp/t14-font-ladder.log; echo "exit ${PIPESTATUS[0]}"
env -u DISPLAY node packages/gui/scripts/shot.mjs 2>&1 | tail -1
npm run bundle:gui >/dev/null && env -u DISPLAY TN3270_GUI_MAIN=app node packages/gui/scripts/shot.mjs 2>&1 | tail -1
env -u DISPLAY node packages/web/scripts/browser-shot.mjs 2>&1 | tail -1
```

Expected:
- the build succeeds, and `/tmp/t14-counts.txt` has a `Test Files` line and a `Tests` line,
  each with no `failed`. Keep both lines for Step 12. The file count is exactly
  `Test Files  180 passed (180)`: 168 at `37b3d22` (`rg --files -g '*.test.ts'` under
  `packages/*/test`), plus the twelve new files of Tasks 1-13 and 10b (`fonts`, `fillGlyph`,
  `fontLicence`, `bake`, `tintCache`, `fontLadder`, `ge`, `drawlistGe`, `aplFixture`, `goldens`,
  `browser-shot-flags`, `font-ladder-harness-flags`). Any other number means a task added or
  dropped a file: stop and report it;
- `font-ladder.mjs` exits 0. Keep its log for Step 4;
- `12/12 goldens matched`, twice (dist, then app);
- `2/2 cases matched the GUI's own goldens`.

Check the font-ladder run by its real output, and compare its `view:` lines with the ladder:

```bash
rg -c '^ok ' /tmp/t14-font-ladder.log
tail -1 /tmp/t14-font-ladder.log
rg '^view: font=' /tmp/t14-font-ladder.log > /tmp/t14-view-lines.txt
cat > /tmp/t14-view-want.txt <<'WANT'
view: font=3270gt16 scale=1 content=720x400
view: font=3270gt8 scale=2 content=800x400
view: font=3270-20 scale=1 content=800x500
view: font=3270gt24 scale=1 content=1120x600
view: font=3270gt8 scale=3 content=1200x600
view: font=3270gt24 scale=1 content=1120x600
view: font=3270-20 scale=1 content=800x500
view: font=3270gt8 scale=2 content=800x400
view: font=3270gt16 scale=1 content=720x400
view: font=3270 scale=1 content=720x350
view: font=3270-12 scale=1 content=560x300
view: font=3270gt8 scale=1 content=400x200
view: font=3270gt8 scale=2 content=800x400
view: font=3270gt16 scale=1 content=720x400
view: font=3270-20 scale=1 content=800x500
view: font=3270gt24 scale=1 content=1120x600
view: font=3270 scale=1 content=720x350
view: font=3270gt16 scale=1 content=720x400
view: font=3270-20 scale=1 content=800x500
view: font=3270gt24 scale=1 content=1120x600
WANT
diff /tmp/t14-view-want.txt /tmp/t14-view-lines.txt && echo view-lines-ok
```

Expected: `4`, then `4/4`, then `view-lines-ok`. The 20 wanted lines are the `view:` lines of
Task 13's `CASES` transcripts in `packages/gui/scripts/font-ladder.mjs` (the ladder case's 17,
then one per shot case: Bigger, Font `3270-20`, and the APL case's Font `3270gt24`), which the
harness asserts. Check them against the committed source too:
`rg -c "^\s+'view: font=" packages/gui/scripts/font-ladder.mjs` prints `20`. Each is a step of
the eight-step ladder under *Facts*, or a Fit (the font at its largest scale within 80% of
1280x1024, 1024x819; `3270gt8`'s Fit is 2). If the diff prints anything, or the source has other
lines, stop: Task 13's harness and this text disagree, and that is a finding to report, not a doc
to write.

Then `rg -c '^ok .*APL trace' /tmp/t14-font-ladder.log` prints `1`. That is the APL case: GE cells
drew the filled page 1 after a switch to `3270gt24`, which Step 4's sections quote.

- [ ] **Step 2: Write the failing test: point the font rows at the new evidence, and say what APL does now**

The test is the existing `packages/core/test/parity.test.ts`. What changes is the data it checks.
In `docs/parity/checklist.yaml`, find these two rows (lines 771-791), whole:

```yaml
- id: emulator-font
  area: display
  title: Choose the emulator font
  covers: [option:-efont, action:SetFont, menu:fontsOption, menu:otherFontOption, menu:entry, resource:emulatorFontList, resource:suppressFontMenu]
  x3270: "Options → Font menu, built from emulatorFontList, with Other… to type a font name (x3270/menubar.c:2111, :2364-2400; menu:entry is the font menu's template item); -efont; SetFont() action (x3270/screen.c:4631); suppressFontMenu hides the menu"
  gui: "none: one built-in font, x3270's own 3270 bitmap font baked into an atlas"
  status: missing
  browser: "none"
- id: window-size-and-font-scale
  area: display
  title: Resize the window, step the font size, snap the window to the font
  covers: [xaction:StepEfont, resource:allowResize, resource:fixedSize, menu:snapOption]
  x3270: "allowResize (on by default, x3270/resources.c:266-267): a window resize picks the font that fits; Ctrl-+/Ctrl-- run StepEfont(bigger|smaller) (x3270/fb-x3270:275-278, x3270/screen.c:2082); Options → Snap fits the window to the screen (x3270/menubar.c:2407); fixedSize pins the window size"
  gui: "the window sizes itself to the screen the host sets, and a manual resize redraws at the largest whole-number scale that fits; View → Bigger (Ctrl-=), Smaller (Ctrl--) and Fit Window (Ctrl-0) step that scale and resize the window, and Snap Window fits the window to the scale it draws at (B2 Part 2b); -scale N saves the choice"
  status: partial
  gap: "no fixed-size setting; Bigger and Smaller step a whole-number scale of the one bitmap font, not x3270's font list; Snap is under View, not Options"
  evidence:
    code: [packages/canvas/src/renderer.ts:735, packages/canvas/src/blit.ts:99, packages/gui/src/viewScale.ts, packages/gui/src/menu.ts]
    tests: [packages/canvas/test/blit.test.ts, packages/gui/test/measure.test.ts, packages/gui/test/viewScale.test.ts, packages/gui/test/menu.test.ts]
    live: "The View menu's scale and Appearance, under Xvfb with a replayed trace — 2026-11-27"
  browser: "the page redraws at the largest whole-number scale for the viewport"
```

Replace them with the two rows below. `id`, `area`, `title`, `covers` and `x3270` are byte for
byte unchanged, so no name changes coverage. The old row's `renderer.ts:735` and `blit.ts:99`
cites were already wrong at `37b3d22` (735 is the `fetchSelection` prefetch docblock, and 99 is
inside `bestScale`'s docblock), and Tasks 4 and 5 rewrite `renderer.ts`. Take both line numbers
fresh from the Task 1-13 tree:

```bash
rg -n 'const scale = bestScale\(list, within\)' packages/canvas/src/renderer.ts
rg -n '^export function bestScale' packages/canvas/src/blit.ts
```

Cite `packages/canvas/src/renderer.ts:<the first hit's line>` (the `fit` that sizes the screen;
254 at `37b3d22`) and `packages/canvas/src/blit.ts:<that line>` (104 at `37b3d22`). Below,
`RENDERER_LINE` and `BLIT_LINE` stand for those two numbers; write the numbers, not the names.

```yaml
- id: emulator-font
  area: display
  title: Choose the emulator font
  covers: [option:-efont, action:SetFont, menu:fontsOption, menu:otherFontOption, menu:entry, resource:emulatorFontList, resource:suppressFontMenu]
  x3270: "Options → Font menu, built from emulatorFontList, with Other… to type a font name (x3270/menubar.c:2111, :2364-2400; menu:entry is the font menu's template item); -efont; SetFont() action (x3270/screen.c:4631); suppressFontMenu hides the menu"
  gui: "View → Font, a radio submenu of x3270's seven bitmap fonts in emulatorFontList's order with its labels (x3270/fb-x3270:151-158: 3270 Font (14 point), then the 8-, 12-, 16-, 20-, 24- and 32-point Fonts), each baked into its own atlas; the glyphs a font lacks (APL and the rest of CG pages 1 and 2) are borrowed from 3270 at bake time, exact on the baseline at 9x16 and 18x32 and stretched to the cell otherwise (canvas/src/fillGlyph.ts); a host's Graphic Escape characters draw from page 1 in every font, as x3270 draws them (x3270/screen.c:1442-1446; canvas/src/drawlist.ts glyphFor), so the borrowed APL is what a GE alpha shows; choosing one draws it at its Fit; -efont NAME, saved as efont by Save Changed Options; About names the font in use"
  status: partial
  gap: "no Other… (any X font name); no SetFont() action; no suppressFontMenu; the seven fonts are fixed (no emulatorFontList resource); the menu is under View, not Options"
  evidence:
    code: [packages/canvas/src/fonts.ts, packages/canvas/src/fillGlyph.ts, packages/canvas/scripts/build-atlas.mjs, packages/canvas/src/assets.ts, packages/canvas/src/drawlist.ts, packages/gui/src/menu.ts, packages/gui/src/main.ts, packages/web/src/main.ts]
    tests: [packages/canvas/test/fonts.test.ts, packages/canvas/test/fillGlyph.test.ts, packages/canvas/test/bake.test.ts, packages/canvas/test/fontLicence.test.ts, packages/canvas/test/drawlistGe.test.ts, packages/gui/test/menu.test.ts, packages/gui/test/args.test.ts, packages/gui/test/guiPrefs.test.ts, packages/web/test/args.test.ts, packages/gui/test/goldens.test.ts]
    live: "Other fonts: Bigger, Smaller and View → Font, under Xvfb with a replayed trace — 2026-12-01"
  browser: "the gateway's -efont flag: one font for every browser it serves, with no menu"
- id: window-size-and-font-scale
  area: display
  title: Resize the window, step the font size, snap the window to the font
  covers: [xaction:StepEfont, resource:allowResize, resource:fixedSize, menu:snapOption]
  x3270: "allowResize (on by default, x3270/resources.c:266-267): a window resize picks the font that fits; Ctrl-+/Ctrl-- run StepEfont(bigger|smaller) (x3270/fb-x3270:275-278, x3270/screen.c:2082); Options → Snap fits the window to the screen (x3270/menubar.c:2407); fixedSize pins the window size"
  gui: "the window sizes itself to the screen the host sets, and a manual resize redraws at the largest whole-number scale of the font in use that fits; View → Bigger (Ctrl-=) and Smaller (Ctrl--) step a ladder of every (font, whole-number scale) whose screen fits the whole work area, ordered by cell height then width, where two steps of the same cell size keep the lower scale (gui/src/fontLadder.ts), switching the font when the step does and resizing the window; Fit Window (Ctrl-0) draws the font in use at the largest scale that fits 80% of it; Snap Window fits the window to the scale it draws at (B2 Part 2b); -scale N and -efont NAME save the choice"
  status: partial
  gap: "no fixed-size setting; Snap is under View, not Options"
  evidence:
    code: [packages/canvas/src/renderer.ts:RENDERER_LINE, packages/canvas/src/blit.ts:BLIT_LINE, packages/gui/src/viewScale.ts, packages/gui/src/fontLadder.ts, packages/gui/src/menu.ts, packages/gui/scripts/font-ladder.mjs]
    tests: [packages/canvas/test/blit.test.ts, packages/gui/test/measure.test.ts, packages/gui/test/viewScale.test.ts, packages/gui/test/fontLadder.test.ts, packages/gui/test/menu.test.ts, packages/gui/test/font-ladder-harness-flags.test.ts]
    live: "Other fonts: Bigger, Smaller and View → Font, under Xvfb with a replayed trace — 2026-12-01"
  browser: "the page redraws at the largest whole-number scale for the viewport, in the gateway's -efont font"
```

Then find the `apl-mode` row (lines 654-661), whole:

```yaml
- id: apl-mode
  area: keyboard
  title: APL mode
  covers: [option:-apl, toggle:aplMode, resource:aplCircledAlpha]
  x3270: "-apl; aplMode toggle (Shift-Escape swaps in the apl keymap and compose map, x3270/fb-x3270:274); aplCircledAlpha"
  gui: none
  status: missing
  browser: "none"
```

Replace only its `gui` line, with:

```yaml
  gui: "none: no -apl, aplMode toggle, APL keymap or GE key, and a paste never makes a GE character (x3270's unicode_to_ebcdic_ge, Common/kybd.c:1850), so nothing TYPES APL. What a host sends behind a Graphic Escape does work in every front end since B3 (2026-12-01): it draws from the font's page 1 (canvas/src/drawlist.ts glyphFor), and it copies, and shows in the TUI and the CLI's Ascii(), as its APL character (core/src/apl.ts, x3270's apl2uc), and goes back to the host behind its GE order on Read Buffer and Read Modified. aplCircledAlpha changes only x3270's non-3270 display fonts (x3270/screen.c:2567-2568), and the underscored letters copy as plain ones, as x3270's copy gives them (x3270/select.c:1562-1570)"
```

The status stays `missing` and the row gets no `evidence` and no `gap`: `missing` requires
neither, and the row's three names (`-apl`, `aplMode`, `aplCircledAlpha`) are all still absent.
The new text records what B3 made true NEXT to that row, because the row is the only place a
reader of the checklist would look for APL. GE drawing has no x3270 name, so no row can cover it
(see *Facts*).

No other row puts a script under `evidence.tests` (`rg -n "tests: \[.*scripts/"
docs/parity/checklist.yaml` prints nothing), so the two harnesses' pinning tests are cited there,
and `font-ladder.mjs` itself goes under `evidence.code`. If Step 1 found that a cited file was
renamed by its task, cite the real name. `check` fails on a missing path, so the next step shows
any mismatch. After Step 5, `rg -n 'RENDERER_LINE|BLIT_LINE' docs/parity/checklist.yaml` must
print nothing.

- [ ] **Step 3: Run the test; it must fail on the missing witness and the stale render**

Run: `npm test -- packages/core/test/parity.test.ts`

Expected: `Tests  2 failed | … passed`, with these two failures in *the committed checklist*:
- `has no problems`: the received array is exactly these two entries:
  `emulator-font: live heading not in docs/live-testing.md: Other fonts: Bigger, Smaller and View → Font, under Xvfb with a replayed trace — 2026-12-01`
  and the same line for `window-size-and-font-scale`. A third entry of the form
  `<path> does not exist` means a cite is wrong: fix the cite, not the test. (`apl-mode` adds no
  entry: it cites nothing.)
- `docs/parity.md is exactly what render produces (run: node scripts/parity.mjs render)`: the
  diff shows `| partial | 29 |` against `| partial | 30 |`, and the `apl-mode` row's `none`
  against its new text.

`covers every x3270 name` still passes, because no `covers` changed.

- [ ] **Step 4: Write the two live-testing sections**

In `docs/live-testing.md`, find this line (930 at `37b3d22`):

```markdown
## File → Connect… against VM/370 and TK5, from the GUI — 2026-11-30
```

Insert the following text immediately before it. Leave one blank line between the inserted text
and that heading.

In the first section, *What the harness drove* is the committed harness's own key list and the
20 `view:` lines Step 1 diffed against `/tmp/t14-font-ladder.log` (`view-lines-ok`): the ladder
case's 17 in the code block, and the three shot cases' one each in the prose after it. Check the
key lists against the source before you write them: `rg -n "menu:" packages/gui/scripts/font-ladder.mjs`
shows the ladder case's `Array(6).fill('menu:view-bigger')`, `Array(8).fill('menu:view-smaller')`,
then `'menu:view-fit', 'menu:font:3270gt16', 'menu:font:3270-20', 'menu:view-bigger',
'menu:font:3270'`, and the three shot cases' `'menu:view-bigger'`, `'menu:font:3270-20'` and
`'menu:font:3270gt24'`. If they differ, write what the source has, and report it.

The *Controls* bullet quotes the first problem line of each of Task 13 Step 11's five controls.
Task 13's report gives them verbatim from its run, on `dist/`. The lines written below are Task
13 Step 11's stated expectations. Where a reported line differs, write the reported one and say
so in your report. A reported `<16 hex>` hash is written as the run printed it, not as the
placeholder. If the report lacks a control's line, write `(not reported)` for it and report that:
do not run the control yourself to fill it, because this task commits nothing but documents.
Everything else below is final.

````markdown
## Other fonts: Bigger, Smaller and View → Font, under Xvfb with a replayed trace — 2026-12-01

**15b B3, witnessed without a host** (display only, so the gate is Xvfb, as for B2 Part 2b).
Spec `docs/superpowers/specs/2026-11-30-other-fonts-design.md` with its amendment of 2026-12-01,
plan `docs/superpowers/plans/2026-12-01-other-fonts.md`, branch `b3-other-fonts`. `node
packages/gui/scripts/font-ladder.mjs` (in CI's harness loop) replays `synthetic-ispf-like.trace`
(24x80 plus the OIA row: an 80x25-cell draw list, 720x350 in `3270` at 1x) on the harnesses'
1280x1024 Xvfb screen, with a throwaway `--user-data-dir` per launch, and drives the View menu
through the keys seam's `menu:ID` steps (`view-bigger`, `view-smaller`, `view-fit`,
`font:<name>`). Under a seam a View command now logs `view: font=<name> scale=<N>
content=<W>x<H>` (it was `view: scale=N content=WxH`, recorded below on 2026-11-27).

- **The ladder on this screen**, worked by hand from the BDF cells and pinned by
  `fontLadder.test.ts`: eight steps, `3270gt8`@1 5x8, `3270-12`@1 7x12, `3270`@1 9x14,
  `3270gt16`@1 9x16, `3270gt8`@2 10x16, `3270-20`@1 10x20, `3270gt24`@1 14x24, `3270gt8`@3
  15x24. `3270-12`@2 is 14x24 too and gives way to `3270gt24`@1, the lower scale. `3270gt32`@1
  is 1440 wide and is not on it. So from the default `3270`@1, **Bigger is a font switch at the
  very first step** (`3270gt16`, 720x400), and the next Bigger changes the font and the scale
  together (`3270gt8`@2, 800x400).
- **What the harness drove** (from `font-ladder.mjs`'s `CASES`; each launch is a fresh window
  in `3270`@1). The ladder case's keys are `menu:view-bigger` six times, `menu:view-smaller` eight
  times, then `menu:view-fit`, `menu:font:3270gt16`, `menu:font:3270-20`, `menu:view-bigger` and
  `menu:font:3270`. Its `view:` lines, in order:

  ```
  view: font=3270gt16 scale=1 content=720x400
  view: font=3270gt8 scale=2 content=800x400
  view: font=3270-20 scale=1 content=800x500
  view: font=3270gt24 scale=1 content=1120x600
  view: font=3270gt8 scale=3 content=1200x600
  view: font=3270gt24 scale=1 content=1120x600
  view: font=3270-20 scale=1 content=800x500
  view: font=3270gt8 scale=2 content=800x400
  view: font=3270gt16 scale=1 content=720x400
  view: font=3270 scale=1 content=720x350
  view: font=3270-12 scale=1 content=560x300
  view: font=3270gt8 scale=1 content=400x200
  view: font=3270gt8 scale=2 content=800x400
  view: font=3270gt16 scale=1 content=720x400
  view: font=3270-20 scale=1 content=800x500
  view: font=3270gt24 scale=1 content=1120x600
  view: font=3270 scale=1 content=720x350
  ```

  The sixth Bigger and the eighth Smaller log `keys: clicked menu view-bigger (DISABLED)` and
  `... view-smaller (DISABLED)` with no `view:` line: at either end there is no step. The harness
  asserts the whole `view:`/`keys:` transcript line for line, so a step that kept the old font
  fails even when its size is right (`3270-12`@2 is also 1120x600). The three shot cases are one
  Bigger (`view: font=3270gt16 scale=1 content=720x400`), one Font `3270-20` (`view:
  font=3270-20 scale=1 content=800x500`), and one Font `3270gt24` on
  `synthetic-apl-glyphs.trace` (`view: font=3270gt24 scale=1 content=1120x600`). Each is
  photographed after the switch and hash-equal to Task 12's golden of that font drawn from
  startup (`synthetic-ispf-font-3270gt16`, `synthetic-ispf-font-3270-20`,
  `synthetic-apl-font-3270gt24`): the tint cache and the fresh frame both followed the switch.
  Result: `4/4` on `dist/` and on the bundle.
- **APL after a switch, through Graphic Escape cells.** The APL trace writes alpha, rho, iota,
  omega, epsilon and quad behind `GE` orders inside a GE box (row 4, addresses 243-248; CG 314
  313 285 464 284 312). `3270gt24` has none of those six codes, so they are the bake's stretched
  fill from `3270`. A GE cell reaches them only because core marks it (`Cell.ge`) and the draw list
  draws it at CG `0x100 | ebc2cg0[byte]`, as x3270's `apl_display_char` does
  (x3270/screen.c:1442-1446). Before B3 the same screen drew `^` for alpha and cp037's `E`, `s`,
  `N`, `e`, `D` and `M` for the box. With that page-1 branch deleted (control 5 below), only this
  case fails, with its transcript and size still right: the window was correct and the glyphs
  were page 0's.
- **Fit keeps the font**: after Smaller reaches `3270gt8`@1, Fit gives `3270gt8`@2 (800x400),
  that font's own Fit, not `3270`'s. View → Font draws the chosen font at its Fit, and Bigger
  from a font the menu chose steps from that font (`3270-20` to `3270gt24`).
- **Controls** (Task 13 Step 11, each a mutation of the built tree, run on `dist/` and restored):
  - Task 5's `tints.reset();` removed: `1/4`; the three shot cases fail, each with one line,
    `pixels differ from synthetic-ispf-font-3270gt16: golden <16 hex>, actual <16 hex>; ...` (and
    `synthetic-ispf-font-3270-20`, `synthetic-apl-font-3270gt24`), with transcripts and sizes
    matching. Only the ladder case, which takes no shot, passes;
  - Task 9's `send();` after the new atlas removed: `0/4`; the ladder case's first problem is
    `line 1 of 37: wanted "view: font=3270gt16 scale=1 content=720x400", got "view: font=3270gt16 scale=1 content=720x350"`,
    and each shot case's is its own line 1 with `content=720x350` (the APL case's
    `line 1 of 3: wanted "view: font=3270gt24 scale=1 content=1120x600", got "view: font=3270gt24 scale=1 content=720x350"`);
  - the ladder's collision rule reversed: `3/4`; only the ladder case fails,
    `line 7 of 37: wanted "view: font=3270gt24 scale=1 content=1120x600", got "view: font=3270-12 scale=2 content=1120x600"`;
  - a golden removed: `3/4`; `no golden synthetic-ispf-font-3270-20.{png,sha256} in packages/gui/test/golden: ...`,
    and the harness wrote none;
  - Task 10b's page-1 draw deleted (`glyphFor`'s GE branch): `3/4`; only the APL case fails,
    `pixels differ from synthetic-apl-font-3270gt24: golden <16 hex>, actual <16 hex>; ...`, with
    its transcript and its `shot: ... 1120x600` matching.
- **Owed, not witnessed** (a real desktop, Linux and macOS, by the user):
  - the View → Font submenu drawn, with exactly one radio checked after each choice (Electron 44's
    `checked=false` rule; `menu.test.ts` covers the template, and no desktop has seen it);
  - the chords `Ctrl-=` and `Ctrl--` crossing a font boundary (`sendInputEvent` cannot trigger
    accelerators, as on 2026-11-27);
  - **Retina** (device pixel ratio 2): every font sharp at every step, with no smearing from a
    fractional backing scale;
  - **APL in each of the seven fonts by eye**, from `synthetic-apl-glyphs.trace` or a host screen
    with GE orders. Only `3270`, `3270gt16` and `3270gt24` have APL goldens; `3270gt8`'s 5x8 APL
    is rough by design (spec Decision 2);
  - **a REAL host screen with GE characters.** Every GE witness here is the synthetic trace. No
    screen known on VM/370 or TK5 sends a GE order: 10b counted 0 GE and 0 RA-with-GE in all four
    committed traces, three of them from the hosts (`vm370-logon-logoff` and `mvs-tk5-vtam-logon`,
    live captures, and `mvs-tk5-tso-ispf`, derived from one: VM logon to CMS, VTAM, TSO and ISPF).
    Candidates are an APL interpreter, if either host has one installed, a panel that draws boxes
    with GE line-drawing characters, and the GDDM-licensed host's panels. Find one first, from the
    CLI with `Trace(on)` and `TraceText`: the decoded `=` notes name each one as `GE(0x..)` or
    `RA(->N,GE 0x..)` (`core/src/stream/parse.ts`). On such a screen, look for: the APL or box
    glyph where B3's predecessor drew the cp037 character with the same byte (`b0` alpha was
    `^`, `c5` corner `E`, `a2` bar `s`); the same character in the TUI and in a copy (Unicode,
    `⍺`, `┌`, `─`; a byte with no Unicode equivalent copies as a space); a stipple (the font's
    default character, 514) for a GE byte outside CP310's assigned set; and, in an input field
    that holds GE characters, Enter sending each behind `08` in the trace's `>` record, with an
    erased GE character (Erase EOF keeps the mark) sent as nothing. If no host has one, record
    that here, and the synthetic trace stays the only witness;
  - a font switch during a LIVE session against VM/370 or TK5, with the connection kept (the
    harness replays a trace, so no run here could show a connection surviving a switch);
  - the gateway's `-efont` by eye in a desktop browser (`browser-shot.mjs` compares pixels under
    Xvfb only);
  - scale 5 and above: still no witness (2026-11-27), and `capturePage` returns 0x0 there under
    Xvfb.

## Other fonts: the per-font goldens on the 1280x1024 screen, under Xvfb — 2026-12-01

**15b B3, Task 12's measurements**, made at `37b3d22` on a throwaway copy of the tree whose
`canvas/dist/atlas.{bin,json}` were re-baked from each x3270 BDF, under a private Xvfb with no
window manager, as the harness and CI's `xvfb-run` have. The raw-bitmap sha256 is truncated to 16
hex digits.

| screen | argv | capture | raw-bitmap sha256 (16) |
|---|---|---|---|
| 1280x1024 | `3270gt32` atlas, `-scale 1` | 1440x800 | `92e29fb77ca63997` |
| 1440x900, 1600x900, 1600x1000 | same | 1440x800 | `92e29fb77ca63997` |
| 1280x1024 | `3270` (real dist), Fit | 720x350 | `0e327b1504bc1f6f` (= the committed golden) |
| 1600x900, 1680x1050 | same | 720x350 | `0e327b1504bc1f6f` |
| 1920x1080, 1920x1200, 2560x1600 | same | **1440x700** | `413be2127f6fa47e` |

- **A window wider than the screen is captured whole and byte-identical**, so `3270gt32` at 1x
  needs no larger screen, and `xvfb.mjs` and CI keep 1280x1024. From 1920 wide up, Fit draws the
  existing goldens at 2x, so a larger screen would have changed them.
- **The 1500-byte blank floor was wrong both ways at the new sizes.** A renderer that throws on
  load captured 723 bytes at 400x200 and 5,210 bytes at 1440x800. The real `3270gt8` screen is
  1,114 bytes and the real `3270gt32` screen is 6,335. Both blank captures decode to 1 colour,
  and the real screens to 3-5. `shot.mjs` and `browser-shot.mjs` now call fewer than 2 colours
  blank, and each case states the capture size it must produce (`drew WxH, the case expects WxH`).
- **Saved preferences reached the goldens.** A `preferences.json` of `{"scheme":"green"}` in the
  `--user-data-dir` turned the default case's hash into the green golden's (`f1d7850620cbfcd1`).
  Each `shot.mjs` run now gets a fresh private profile.
- **Result:** `shot.mjs` **12/12 goldens matched** on `dist/` and on the bundled app. The cases
  are the default and `green` schemes, `synthetic-ispf-font-<name>` for each of the seven fonts
  at 1x (720x350, 400x200, 560x300, 720x400, 800x500, 1120x600, 1440x800), and three replays of
  `synthetic-apl-glyphs.trace`: `synthetic-apl-font-3270` (720x350, the native APL),
  `synthetic-apl-font-3270gt16` (720x400, APL copied exactly onto the baseline) and
  `synthetic-apl-font-3270gt24` (1120x600, APL stretched from `3270`). `browser-shot.mjs`
  **2/2**: the plain screen, and a gateway started with `-efont 3270-20` against
  `synthetic-ispf-font-3270-20`.
- **The APL goldens are checked pixel by pixel, not only by hash**, because a hash accepts
  whatever the first run drew. `goldens.test.ts` (*the APL goldens draw GE cells from page 1,
  filled from 3270 where the font lacks APL*) reads three cells of row 4 from each APL golden and
  compares their ink with the BDFs: a plain space is blank; GE `85` is the font's own
  `apl_midvbar` (CG 388, which every font has); GE `b0` is `3270`'s `apl_alpha` (CG 314) in
  `3270`, and `fillGlyph` of it in `3270gt16` and `3270gt24`, which lack it. So the goldens show
  GE cells drawn from page 1 and the fill rule's two halves, computed apart from the renderer.
````

Check: `rg -c '^  view: font=' docs/live-testing.md` prints `17`, the ladder case's lines (the
`font=` form is new, so no older section has one).

- [ ] **Step 5: Render, and run the test again**

```bash
cd /home/a/athor/git/tn3270
node scripts/parity.mjs render
git diff --numstat docs/parity.md
node scripts/parity.mjs check; echo "check exit $?"
node scripts/parity.mjs gate 2>&1 | rg '^(apl-mode|emulator-font|window-size-and-font-scale|parity gate)'
npm test -- packages/core/test/parity.test.ts
```

Expected:
- `wrote /home/a/athor/git/tn3270/docs/parity.md`;
- `5	5	docs/parity.md` (the `partial` and `missing` counts and the three rows: `apl-mode`,
  `emulator-font`, `window-size-and-font-scale`);
- `check exit 0`;
- the gate lines:
  ```
  apl-mode: missing
  emulator-font: partial -- no Other… (any X font name); no SetFont() action; no suppressFontMenu; the seven fonts are fixed (no emulatorFontList resource); the menu is under View, not Options
  window-size-and-font-scale: partial -- no fixed-size setting; Snap is under View, not Options
  parity gate: FAIL, 97 blocking
  ```
- the parity test file passes, with 0 failed.

Also check the rendered table:
`sed -n 9,20p docs/parity.md` shows `| partial | 30 |`, `| missing | 61 |` and
`Passing the gate: 61 of 158 rows`.

- [ ] **Step 6: Commit the parity rows and their witness, then run the controls**

```bash
cd /home/a/athor/git/tn3270
git add docs/parity/checklist.yaml docs/parity.md docs/live-testing.md
git commit -F - <<'MSG'
parity: emulator-font partial, the font ladder in window-size-and-font-scale

emulator-font moves from missing to partial: View -> Font with x3270's seven
fonts and labels, -efont in the GUI and the gateway, APL borrowed from 3270 at
bake time. Still missing: Other..., SetFont() and suppressFontMenu, and the
menu is under View. window-size-and-font-scale's gap shrinks to the fixed
size and Snap's menu. Both rows cite the new Xvfb witness in
docs/live-testing.md, with the per-font goldens' measurements beside it;
emulator-font also cites the GE draw (drawlist.ts glyphFor), through
which alone the borrowed APL is seen. apl-mode stays missing (nothing
types APL), but its text now says what a host's GE characters do since
B3: drawn from page 1, copied and shown as APL, read back behind GE.
The gate stays at 97: partial blocks as missing does.

Generated with AI

Co-Authored-By: SLAC AI
MSG
```

**Control 1: a hand-edited or stale `docs/parity.md` fails the test.**

```bash
git show HEAD~1:docs/parity.md > docs/parity.md
npm test -- packages/core/test/parity.test.ts
git checkout -- docs/parity.md && git status --short
```

Expected: `Tests  1 failed`. The failure is *docs/parity.md is exactly what render produces*,
with `| partial | 29 |` in the diff. After the restore, `git status --short` prints nothing.

**Control 2: a live heading that does not match exactly fails the test.** Drop the em dash's
date from the `emulator-font` row only:

```bash
sed -i '0,/live: "Other fonts: Bigger, Smaller and View → Font, under Xvfb with a replayed trace — 2026-12-01"/s//live: "Other fonts: Bigger, Smaller and View → Font, under Xvfb with a replayed trace"/' docs/parity/checklist.yaml
npm test -- packages/core/test/parity.test.ts
git checkout -- docs/parity/checklist.yaml && git status --short
```

Expected: `Tests  1 failed`. *has no problems* receives exactly
`["emulator-font: live heading not in docs/live-testing.md: Other fonts: Bigger, Smaller and View → Font, under Xvfb with a replayed trace"]`.
The render test still passes, because the note column shows the gap, not the live heading. After
the restore, `git status --short` prints nothing.

- [ ] **Step 7: Run the stale-summary check on the README files; it must find the 20 old lines**

```bash
cd /home/a/athor/git/tn3270
rg -n "x3270's own 3270 bitmap font|3270 bitmap-font atlas|glyph atlas out of the vendored|step the bitmap font's|one bitmap font|one built-in font|the scale items and Appearance|plus three of the GUI's own|1 of 1 case|2 of 2 cases|runs \*\*one\*\* case|1 case of served pixels|other fonts\. \*\*Deferred|the emulator font\.\$|\`scale\` and \`appearance\`|glyph atlas," README.md packages/*/README.md packages/gui/package.json packages/canvas/package.json | cut -c1-60
```

Expected: these 20 hits. The README line numbers are those at `37b3d22`. Tasks 3 and 10 shift
lines after about 1250 by one or more, so compare the text, not the numbers:

```
packages/gui/package.json:4:  "description": "An Electron TN32
packages/canvas/package.json:4:  "description": "Canvas render
packages/web/README.md:275:node packages/web/scripts/browser-shot
packages/web/README.md:280:(Counts measured 2026-11-05 at `eabe
packages/gui/README.md:4:out of x3270's own 3270 bitmap font, at
packages/canvas/README.md:3:Internal to the tn3270 client: the can
README.md:135:from an atlas baked out of x3270's own 3270 bitmap
README.md:188:`npm run build` also bakes the GUI's glyph atlas ou
README.md:218:`tn3270e`, `bind-image`, `bind-limit`, `ddm`, `caf
README.md:227:straight from the scheme — plus three of the GUI's
README.md:276:The glyphs come from x3270's own 3270 bitmap font,
README.md:289:Edit has Copy and Paste; View has Keypad, Keyboard,
README.md:301:marked `+`), **Smaller** (`Ctrl--`) and **Fit Wind
README.md:598:*Using the GUI*), less the GUI-only `cursorcolor`,
README.md:1323:packages/canvas      canvas renderer, glyph atlas,
README.md:1326:packages/gui         Electron GUI: canvas renderer
README.md:1428:     other fonts. **Deferred from B2, kept here so t
README.md:1452:     scrollback, response timing, custom and field c
README.md:1717:| `browser-shot.mjs` — served page vs the GUI's own
README.md:1743:| GUI screenshot goldens under Xvfb | **pass** — **2
```

Each hit is a sentence that is false once Tasks 1-13 are in. Step 8 rewrites every one, and
Step 10 reruns this command, which must then print nothing.

- [ ] **Step 8: Rewrite the README's font, View menu, flag and roadmap prose, and say what GE does**

Make each edit below in `README.md` by exact find and replace.

(a) *What works today*, lines 134-135. Find:

```markdown
**There is a GUI.** `packages/gui` is an Electron window with a canvas renderer that blits glyphs
from an atlas baked out of x3270's own 3270 bitmap font, at integer scale with antialiasing off. It
```

Replace with:

```markdown
**There is a GUI.** `packages/gui` is an Electron window with a canvas renderer that blits glyphs
from atlases baked out of x3270's own seven bitmap fonts, at integer scale with antialiasing off. It
```

(b) *Build and test*, line 188. Find:

```markdown
`npm run build` also bakes the GUI's glyph atlas out of the vendored bitmap font, so it is
```

Replace with:

```markdown
`npm run build` also bakes the GUI's seven glyph atlases out of the vendored bitmap fonts, so it is
```

(c) *Using the GUI*, the stored keys, lines 217-218. Find:

```markdown
`tn3270e`, `bind-image`, `bind-limit`, `ddm`, `cafile`, `cursorcolor`, `scale` and `appearance`. A
```

Replace with:

```markdown
`tn3270e`, `bind-image`, `bind-limit`, `ddm`, `cafile`, `cursorcolor`, `scale`, `appearance` and `efont`. A
```

(d) The GUI's own flags, line 227. Find:

```markdown
straight from the scheme — plus three of the GUI's own, `-cursorcolor`, `-scale` and `-appearance`.
```

Replace with:

```markdown
straight from the scheme — plus four of the GUI's own, `-cursorcolor`, `-scale`, `-appearance` and `-efont`.
```

(e) Window sizing and the glyphs, lines 270-279. Find:

```markdown
**The window sizes itself to the screen the host negotiates**, at the largest whole-number
scale that fits 80% of your display. Whole numbers only: the font is a bitmap, and a
fractional scale would smear it. A model 4 is 43 rows, and the host decides that *after*
connecting — VM sends Erase/Write Alternate — so the window may grow a moment after the
first paint.

The glyphs come from x3270's own 3270 bitmap font, baked into a sprite atlas by
`npm run build`, drawn with antialiasing off. That is what makes it look like a 3278 rather
than a terminal in a window, and it is also why screenshots of it can be compared byte for
byte (`packages/gui/scripts/shot.mjs`).
```

Replace with:

```markdown
**The window sizes itself to the screen the host negotiates**, at the largest whole-number
scale of its font that fits 80% of your display. Whole numbers only: the fonts are bitmaps, and a
fractional scale would smear them. A model 4 is 43 rows, and the host decides that *after*
connecting — VM sends Erase/Write Alternate — so the window may grow a moment after the
first paint.

The glyphs come from x3270's own bitmap fonts, each baked into a sprite atlas of its own by
`npm run build`, drawn with antialiasing off. That is what makes it look like a 3278 rather
than a terminal in a window, and it is also why screenshots of it can be compared byte for
byte (`packages/gui/scripts/shot.mjs`, with a golden for each font). There are x3270's seven,
under x3270's names: `3270` (9x14, the default), `3270gt8` (5x8), `3270-12` (7x12), `3270gt16`
(9x16), `3270-20` (10x20), `3270gt24` (14x24) and `3270gt32` (18x32). Choose one with **View →
Font** or `-efont NAME`. **Only `3270` has APL.** The other six lack APL and the other glyphs
`3270` has above its first 256 (character generator pages 1 and 2), so their atlases borrow those
glyphs from `3270` when they are baked. In `3270gt16` they are drawn exactly, on the baseline,
and in `3270gt32` exactly at twice the size. In the other four they are stretched to the cell,
and APL at `3270gt8`'s 5x8 is rough. (x3270 draws a line-drawing approximation or a space instead.)
The fonts and their notices are x3270's; see *License*.
```

(f) *The menu bar*, line 289. Find:

```markdown
Edit has Copy and Paste; View has Keypad, Keyboard, the scale items and Appearance; Options has the
```

Replace with:

```markdown
Edit has Copy and Paste; View has Keypad, Keyboard, the size items, Font and Appearance; Options has the
```

(g) *The View menu* paragraph, lines 300-307. Find:

```markdown
**The View menu's scale and Appearance items** (since 2026-11-27): **Bigger** (`Ctrl-=`, the key
marked `+`), **Smaller** (`Ctrl--`) and **Fit Window** (`Ctrl-0`) step the bitmap font's
whole-number scale and resize the window to it. Bigger goes up to the largest scale that fits the
whole work area; Fit returns to the default, the largest that fits 80% of it. **Snap Window**
resizes the window to exactly the scale it is drawing at, removing the border a resize by hand
leaves. **Appearance** is System, Light or Dark for the GUI's own windows; the terminal keeps its
scheme's colors. The flags are `-scale N` (absent means Fit) and `-appearance system|light|dark`,
and Save Changed Options saves both, GUI only.
```

Replace with:

```markdown
**The View menu's size, Font and Appearance items** (since 2026-11-27; fonts since 2026-12-01):
**Bigger** (`Ctrl-=`, the key marked `+`) and **Smaller** (`Ctrl--`) step through a ladder of
every font at every whole-number scale whose screen fits the whole work area, ordered by cell
height, then width. They switch the font when the next step is in another font, and resize the
window to it. On the harnesses' 1280x1024 screen, for a 24x80 model, the ladder has eight steps:
`3270gt8` (5x8), `3270-12` (7x12), `3270` (9x14), `3270gt16` (9x16), `3270gt8` at 2x (10x16),
`3270-20` (10x20), `3270gt24` (14x24) and `3270gt8` at 3x (15x24). Where two steps draw the same
cell size, the lower scale is kept (`3270-12` at 2x is also 14x24, so `3270gt24` stands for it).
At either end, or when even the smallest font does not fit, the item is disabled. **Fit Window**
(`Ctrl-0`) draws the font in use at the largest whole-number scale that fits 80% of the work area;
with no font chosen that is `3270`, the default look. **Font** chooses one of the seven by
x3270's labels (`3270 Font (14 point)`, `8-point Font`, `12-point Font`, `16-point Font`,
`20-point Font`, `24-point Font`, `32-point Font`) and draws it at its Fit. A font switch never
touches the session or the connection, and About names the font in use. **Snap Window**
resizes the window to exactly the scale it is drawing at, removing the border a resize by hand
leaves. **Appearance** is System, Light or Dark for the GUI's own windows; the terminal keeps its
scheme's colors. The flags are `-scale N` (absent means Fit), `-efont NAME` (absent means `3270`;
any other name is a usage error listing the seven) and `-appearance system|light|dark`, and Save
Changed Options saves all three, GUI only. It saves `efont` when the font is not `3270`, or when
the command line named one. Unlike x3270, the font list is under View, beside the sizes it is
part of, and has no Other… for an arbitrary font.
```

(h) *Using the TUI*, line 598. Find:

```markdown
*Using the GUI*), less the GUI-only `cursorcolor`, `scale` and `appearance`, plus `colors`.
```

Replace with:

```markdown
*Using the GUI*), less the GUI-only `cursorcolor`, `scale`, `appearance` and `efont`, plus `colors`.
```

(i) *Layout*, lines 1323 and 1326. Find:

```
packages/canvas      canvas renderer, glyph atlas, keymap-to-action layer, and the HTML views
```

Replace with:

```
packages/canvas      canvas renderer, glyph atlases, keymap-to-action layer, and the HTML views
```

Find:

```
packages/gui         Electron GUI: canvas renderer over a 3270 bitmap-font atlas, plus HTML
```

Replace with:

```
packages/gui         Electron GUI: canvas renderer over x3270's bitmap-font atlases, plus HTML
```

(j) *Staging*, 15b, lines 1427-1428. Find:

```markdown
     menu's Bigger, Smaller, Fit and Snap Window and Appearance, with `-scale` and `-appearance`: done**), and B3,
     other fonts. **Deferred from B2, kept here so they aren't lost:** live switching in the
```

Replace with:

```markdown
     menu's Bigger, Smaller, Fit and Snap Window and Appearance, with `-scale` and `-appearance`: done**), and
     **B3, other fonts: done** (spec `docs/superpowers/specs/2026-11-30-other-fonts-design.md`): x3270's seven
     bitmap fonts as one size ladder behind Bigger and Smaller, View → Font, `-efont` in the GUI and the
     gateway, and APL in every font, which a host's GE characters now reach (they drew as the code page's
     character for the byte before) (`emulator-font` partial: no Other…, `SetFont()` or `suppressFontMenu`).
     **Deferred from B2, kept here so they aren't lost:** live switching in the
```

(k) *Staging*, 15g, line 1452. Find:

```markdown
     scrollback, response timing, custom and field colors, the emulator font.
```

Replace with:

```markdown
     scrollback, response timing, custom and field colors, the emulator font's Other… and `SetFont()`.
```

(l) *Verification*, the CI harness list, line 1701. Task 13 leaves this line to this task
(task-13 Step 6: "README.md:1701's prose list is Task 14's (step l)"). Find:

```markdown
the GUI harnesses `shot keys clicks select transfer connect seam-errors`, each on `dist/` and on
```

Replace the backquoted list with the exact list of the `for h in … ; do` line Step 1 printed
from `.github/workflows/package.yml`, in the same order. If Task 13 appended its harness, the
result is:

```markdown
the GUI harnesses `shot keys clicks select transfer connect seam-errors font-ladder`, each on `dist/` and on
```

If the Find text is absent and `rg -n 'seam-errors font-ladder`, each on' README.md` prints one
line, Task 13 edited the README after all, against its own *Files* list: leave the line, and
report it. If neither matches, stop and re-read the paragraph.

(m) *Verification*, the browser-shot row, line 1717. Find:

```markdown
| `browser-shot.mjs` — served page vs the GUI's own goldens | **pass** — **1 of 1 case** pixel-identical against the GUI's own golden, which is what says the renderer is shared and not merely similar. (It was 2 cases until 2026-10-06: the keypad case went when the keypad became HTML, since a window of system-font controls is not a pixel the canvas owns) |
```

Replace with:

```markdown
| `browser-shot.mjs` — served page vs the GUI's own goldens | **pass** — **2 of 2** (2026-12-01), each pixel-identical against the GUI's own golden, which is what says the renderer is shared and not merely similar. Each case gets a gateway of its own: the plain screen, and a gateway started with `-efont 3270-20` against `synthetic-ispf-font-3270-20`, which says the gateway's font flag reaches the page. (It was 2 cases until 2026-10-06, when the keypad case went because the keypad became HTML and a window of system-font controls is not a pixel the canvas owns, and then a single case until 2026-12-01) |
```

(n) *Verification*, the GUI goldens row, line 1743. Find:

```markdown
| GUI screenshot goldens under Xvfb | **pass** — **2 of 2 cases** from a replayed synthetic trace, reproducible across consecutive runs; raw-bitmap hash, not the PNG. The cases are the default scheme and the `green` scheme. (This row has twice been out of date in both directions: it said "1 case" while there were three, then "3 of 3" after the keypad case was **deleted** on 2026-10-06 — the keypad became HTML controls, and a capture of system fonts is not a pixel the canvas owns) |
```

Replace with the row below, followed on the next line by a new row for the ladder harness:

```markdown
| GUI screenshot goldens under Xvfb | **pass** — **12 of 12** (2026-12-01) from replayed synthetic traces, reproducible across consecutive runs; raw-bitmap hash, not the PNG. The cases are the default scheme and the `green` scheme, each of the seven fonts at 1x (`synthetic-ispf-font-<name>`), and APL written behind Graphic Escapes in `3270`, in `3270gt16` and in `3270gt24`, the last two borrowing it (`synthetic-apl-font-*`; `goldens.test.ts` also checks three of their cells pixel by pixel against the BDFs). Each case states the capture size it must produce, and a capture of fewer than 2 colours is refused as blank. (This row has been out of date in both directions: it said "1 case" while there were three, then "3 of 3" after the keypad case was **deleted** on 2026-10-06 — the keypad became HTML controls, and a capture of system fonts is not a pixel the canvas owns — and it held two cases until 2026-12-01) |
| `font-ladder.mjs` — Bigger, Smaller and View → Font under Xvfb | **pass, 4 of 4, in CI's harness list** (2026-12-01) — the View menu driven through the keys seam's `menu:` steps on replayed traces, each step's `view: font=… scale=… content=…` line checked against the 1280x1024 ladder, so a step that kept the old font or the old cell size fails, and three screens photographed after a switch and compared with the golden of the font switched to, one of them APL in `3270gt24` drawn through Graphic Escape cells. `docs/live-testing.md`, *Other fonts: Bigger, Smaller and View → Font, under Xvfb with a replayed trace* |
```

Before you write the `font-ladder.mjs` row, read the harness's header comment
(`sed -n 1,90p packages/gui/scripts/font-ladder.mjs`). If what it checks differs from "each step's
`view:` line against the ladder, and three post-switch screens against goldens, one of them APL",
describe what it checks instead.

(o) *License*: Task 3's font paragraph. Task 3 deliberately left out the shipping claim, because
the licence does not ship until Task 4. Find the sentence Task 3 wrote:

```markdown
`packages/canvas/test/fontLicence.test.ts` checks each BDF's notice against it.
```

Replace with:

```markdown
`packages/canvas/test/fontLicence.test.ts` checks each BDF's notice against it. The file travels
with every copy of the atlases. The bake copies it into `@tn3270/canvas`'s `dist/`, which the npm
package ships, and the GUI bundle copies it into `app/`, which the `@tn3270/gui` package and the
installers ship. `bundleVerify.mjs` and `pack.mjs` refuse a bundle or tarball without it, and
`bake.test.ts` fails if the bake stops copying it.
```

(p) *Using the web gateway*: check, do not edit (Task 10 wrote it).

```bash
rg -n -- '`-efont`, `-mono`|its `-efont` font is the one every browser' README.md
```

Expected: two lines in the gateway's inherited-flags paragraph. If either is missing, Task 10's
Step 9 (a) was not applied. Apply it from Task 10, and report that.

(q) *Using the GUI*, the glyph paragraph that (e) just wrote: what a Graphic Escape character
does. Find (the last two lines of (e)'s replacement):

```markdown
and APL at `3270gt8`'s 5x8 is rough. (x3270 draws a line-drawing approximation or a space instead.)
The fonts and their notices are x3270's; see *License*.
```

Replace with:

```markdown
and APL at `3270gt8`'s 5x8 is rough. (x3270 draws a line-drawing approximation or a space instead.)
The fonts and their notices are x3270's; see *License*.

**A character the host sends behind a Graphic Escape draws from those glyphs** (since 2026-12-01).
That is the `GE` order, or `RA` with a GE fill: APL, and the GE line-drawing characters a panel
can use for boxes. Its byte is looked up on the font's page 1, as x3270 draws it, in every font and
in the browser, whatever the code page. Before, it drew as the code page's character for the same
byte, so APL alpha showed as `^`. The TUI shows it as its Unicode character (`⍺`, `┌`, `─`), as
c3270 does. A GE byte outside the APL character set draws the font's stipple, as in x3270. One
difference is deliberate: a GE position the operator erases (Erase EOF keeps it a GE position)
draws blank here, where x3270 draws that stipple across the whole erased field.
```

(r) *Copy and paste*, lines 442-443. Find:

```markdown
**A non-display field contributes a SPACE, never its character.** Password fields cannot be copied
out, by construction rather than by convention — the check is mutation-verified in the test suite.
```

Replace with:

```markdown
**A non-display field contributes a SPACE, never its character.** Password fields cannot be copied
out, by construction rather than by convention — the check is mutation-verified in the test suite.

**A Graphic Escape character copies as its APL or box-drawing character** (`⍺`, `┌`, `─`), through
x3270's own APL table, as x3270's copy does, in both front ends. A GE byte with no Unicode
equivalent copies as a space. x3270 copies a private-use character there instead, which only its
own paste reads back. Paste types through the code page only, so it never writes a GE character.
```

(s) *What is not implemented*, the Programmed Symbols bullet, lines 1655-1659. Find:

```markdown
- **No Programmed Symbols and no graphics.** `XA.CHARSET` (`0x43`) is parsed and dropped. The
```

Replace with:

```markdown
- **No Programmed Symbols and no graphics.** `XA.CHARSET` (`0x43`) is parsed and dropped, so a
  character set an SA or SFE order names is ignored, the APL set (`F1`) included:
  only a Graphic Escape draws APL (see *Using the GUI*). Nothing types APL either: no `-apl` and
  no APL keymap. The
```

The rest of that bullet (`plan is Programmed Symbols first, ...`) is unchanged and follows on the
next line, so check that the result still reads as one sentence:
`rg -n -A1 '^  no APL keymap\. The$' README.md` prints that line, then `  plan is Programmed Symbols
first, ...`.

- [ ] **Step 9: Rewrite the package READMEs and the gui description**

(a) `packages/gui/README.md`, lines 3-4. Find:

```markdown
An Electron TN3270 emulator with a canvas renderer that blits glyphs from an atlas baked
out of x3270's own 3270 bitmap font, at integer scale with antialiasing off.
```

Replace with:

```markdown
An Electron TN3270 emulator with a canvas renderer that blits glyphs from atlases baked
out of x3270's own seven bitmap fonts, at integer scale with antialiasing off. View → Font
and `-efont NAME` choose one, and View → Bigger and Smaller step through every font and
whole-number scale that fits the screen.
```

(b) `packages/gui/package.json`, line 4. Find:

```json
  "description": "An Electron TN3270 emulator with a canvas renderer that blits glyphs from an atlas baked out of x3270's own 3270 bitmap font.",
```

Replace with:

```json
  "description": "An Electron TN3270 emulator with a canvas renderer that blits glyphs from atlases baked out of x3270's own seven bitmap fonts.",
```

(c) `packages/canvas/README.md`, line 3. Find:

```markdown
Internal to the tn3270 client: the canvas renderer, glyph atlas, hit-testing and the
```

Replace with:

```markdown
Internal to the tn3270 client: the canvas renderer, glyph atlases, hit-testing and the
```

(d) `packages/web/README.md`, line 275. Find:

```
node packages/web/scripts/browser-shot.mjs       # 1 case of served pixels vs the GUI's own golden
```

Replace with:

```
node packages/web/scripts/browser-shot.mjs       # 2 cases of served pixels vs the GUI's own goldens
```

(e) `packages/web/README.md`, lines 280-283. Find:

```markdown
(Counts measured 2026-11-05 at `eabe45b`.) `browser-shot.mjs` runs **one** case, the plain screen.
It was two until 2026-10-06, when the keypad became HTML buttons: a window of system-font controls
is not a pixel the canvas owns, so the keypad case went. The case that is left still says the
renderer is shared: the served page is pixel-identical to the GUI's own golden.
```

Replace with:

```markdown
(Counts measured 2026-11-05 at `eabe45b`; `browser-shot.mjs`'s on 2026-12-01.) `browser-shot.mjs`
runs **two** cases, each against a gateway of its own: the plain screen, and the same screen from a
gateway started with `-efont 3270-20`, compared with the GUI's `synthetic-ispf-font-3270-20`
golden. 3270-20's 10x20 cell differs from 3270's 9x14 on both axes, so a gateway that ignored the
flag would fail. Until 2026-10-06 the second case was the keypad's. It went when the keypad became
HTML buttons: a window of system-font controls is not a pixel the canvas owns. Both cases say the
renderer is shared: the served page is pixel-identical to the GUI's own golden.
```

(f) `packages/canvas/package.json`, line 4. Find:

```json
  "description": "Canvas renderer, glyph atlas, hit-testing and the keypad/keyboard/transfer UI, shared byte-for-byte by the GUI and the web gateway.",
```

Replace with:

```json
  "description": "Canvas renderer, glyph atlases, hit-testing and the keypad/keyboard/transfer UI, shared byte-for-byte by the GUI and the web gateway.",
```

- [ ] **Step 10: Run the stale-summary check again; it must print nothing**

```bash
cd /home/a/athor/git/tn3270
rg -n "x3270's own 3270 bitmap font|3270 bitmap-font atlas|glyph atlas out of the vendored|step the bitmap font's|one bitmap font|one built-in font|the scale items and Appearance|plus three of the GUI's own|1 of 1 case|2 of 2 cases|runs \*\*one\*\* case|1 case of served pixels|other fonts\. \*\*Deferred|the emulator font\.\$|\`scale\` and \`appearance\`|glyph atlas," README.md packages/*/README.md packages/gui/package.json packages/canvas/package.json; echo "rg exit $?"
rg -n -- '-efont' README.md | wc -l
rg -n 'efont' README.md | rg -c 'appearance. and .efont|-appearance. and .-efont|`-efont NAME`'
rg -c 'Graphic Escape' README.md
rg -n 'ordinary byte|stored as the byte' README.md packages/*/README.md; echo "ge-stale exit $?"
```

Expected:
- `rg exit 1` and no hit lines (rg exits 1 when nothing matches);
- at least `6` `-efont` lines (the GUI flag list, the glyph paragraph, the View paragraph, the
  staging item, and the gateway's two lines from Task 10);
- at least `3` from the `efont` count;
- `3`: one line each from (q) (`**A character the host sends behind a Graphic Escape draws ...`),
  (r) (`**A Graphic Escape character copies ...`) and (s) (`  only a Graphic Escape draws APL
  ...`). At `37b3d22` the count is 0, and no earlier task writes the phrase into the README;
- `ge-stale exit 1`: nothing in a README says a GE character is stored or drawn as a plain byte.

Also run `git diff --stat`. Expected: `README.md`, `packages/gui/README.md`,
`packages/gui/package.json`, `packages/canvas/README.md`, `packages/canvas/package.json` and
`packages/web/README.md` only.

**Control (the check can see a stale line).** Put back one old phrase and rerun:

```bash
sed -i 's/View has Keypad, Keyboard, the size items, Font and Appearance;/View has Keypad, Keyboard, the scale items and Appearance;/' README.md
rg -c "the scale items and Appearance" README.md
sed -i 's/View has Keypad, Keyboard, the scale items and Appearance;/View has Keypad, Keyboard, the size items, Font and Appearance;/' README.md
rg -c "the scale items and Appearance" README.md; echo "rg exit $?"
```

Expected: `1`, then `rg exit 1` (the sed restores the line byte for byte; `git diff README.md`
is the same as before the control).

- [ ] **Step 11: Write the changelog fragment**

Create `changelog.d/20261201_120000_athornton_b3_other_fonts.md` (on another branch, the name's last
part is the branch with `-` as `_`, as `view_menu` is for `view-menu`). Run `uv tool run scriv
create` (uvx's long form; `docs/releasing.md:50-52`), rename its output to that fixed name if you
want, and fill it with the text below. If uv cannot fetch scriv (no network), write the file by
hand: the template only contributes the category headings.

```markdown
### New features

- The GUI draws in any of x3270's seven bitmap fonts: `3270` (the default), `3270gt8`, `3270-12`,
  `3270gt16`, `3270-20`, `3270gt24` and `3270gt32`. **View → Font** chooses one by x3270's labels,
  `-efont NAME` starts in one, and Save Changed Options saves it as `efont`. About names the font
  in use.
- **View → Bigger and Smaller now step through every font at every whole-number scale** that fits
  the screen, ordered by size, so the steps are finer than whole scales of one font. From the
  default, Bigger now goes to `3270gt16` (9x16) rather than `3270` at twice the size. Fit Window
  keeps the font in use.
- APL, and the other characters only the `3270` font has, now draw in every font: the other six
  borrow them from `3270`.
- The web gateway takes `-efont NAME`: the one font every browser it serves draws, and the cell
  its `-oversize auto` measures in.

### Bug fixes

- Characters a host sends behind a Graphic Escape (the `GE` order, or `RA` with a GE fill: APL,
  and GE box-drawing characters) are no longer shown as the unrelated character with the same
  byte in the session's code page (APL alpha as `^`), in any front end. The GUI and the browser
  draw them from the font's APL page, as x3270 does. The TUI, copy and the CLI's `Ascii()` give
  their Unicode characters (`⍺`, `┌`, `─`), and a byte with no Unicode equivalent is a space.
- Read Buffer and Read Modified send a Graphic Escape character back behind its `GE` order, so the
  host reads the character it wrote, not a different one.

### Other changes

- A Graphic Escape position the operator erases with Erase EOF stays a GE position, as in x3270,
  and draws blank. x3270 draws a stipple there; that difference is deliberate.
- The CLI's `ScreenJson` marks a Graphic Escape cell with `"ge":true`. Every other cell prints as
  before.
- The fonts' licence notices, every font's verbatim (one of them Network Computing Devices'
  notice for `3270-20`, its `10x20`), are in `LICENSE-3270-font.txt`, which now ships in
  `@tn3270/canvas`'s `dist/` and in the GUI's bundle.
- `@tn3270/canvas` bakes one atlas per font, `atlas-<font>.{bin,json}`, and `readAtlas` takes a font
  name; `ATLAS_FILES` is gone. The package has no stable API, so only a direct importer notices.
```

Check: `head -1 changelog.d/20261201_120000_athornton_b3_other_fonts.md` prints `### New features`,
and `rg -c '^### ' changelog.d/20261201_120000_athornton_b3_other_fonts.md` prints `3`. All three
headings are categories in `changelog.d/scriv.ini`, in its order (`New features`, `Bug fixes`,
`Other changes`). The GE items are under *Bug fixes* because the old behaviour was wrong in every
front end before B3 (spec Amendment item 9), not a new capability.

- [ ] **Step 12: Write the HANDOFF entry, and update its heading and NEXT line**

(a) `docs/HANDOFF.md` line 1. Find the start of the line:

```markdown
# Handoff — state as of 2026-11-30 (15b C, CONNECTING FROM A RUNNING WINDOW, MERGED 866b13a and pushed; gate 97;
```

Replace it with the text below. Only this prefix changes; the rest of the long line stays as it
is.

```markdown
# Handoff — state as of 2026-12-01 (15b B3, OTHER FONTS, BUILT on branch `b3-other-fonts`, not yet merged; gate still 97; 15b C, CONNECTING FROM A RUNNING WINDOW, MERGED 866b13a and pushed; gate 97;
```

(b) Line 8. Find:

```markdown
## START HERE — LATEST FIRST; NEXT: 15b's host list, B3, or the deferred list (15b C merged)
```

Replace with:

```markdown
## START HERE — LATEST FIRST; NEXT: review and merge B3 (other fonts), then 15b's host list or the deferred list
```

(c) Insert a new entry immediately before line 10, which begins `**2026-11-30, LATEST: CI ON
`main` GREEN AGAIN`. Leave one blank line after it. Fill the two counts from
`/tmp/t14-counts.txt` (Step 1), as `N tests (M files)`. They are measured, not computed. If a
Step 1 witness printed anything other than the expected line, do not write this entry. Report
the failure instead.

```markdown
**2026-12-01, LATEST: 15b B3, OTHER FONTS, BUILT** on branch `b3-other-fonts` (not merged). Spec
`docs/superpowers/specs/2026-11-30-other-fonts-design.md`, whose *Amendment 2026-12-01* wins where it
disagrees with the body; plan `docs/superpowers/plans/2026-12-01-other-fonts.md`. N tests (M
files), build and typecheck clean; parity gate stays **97** (`emulator-font` missing -> partial,
and partial blocks; `window-size-and-font-scale`'s gap shrank to the fixed size and Snap's menu).
- **What changed:** canvas vendors x3270's six other BDFs byte for byte, and
  `LICENSE-3270-font.txt` now holds every font's own notice (NCD's for `3270-20`; a
  permission-style Paul Mattes notice for `3270-12`) and ships in `dist/` and `app/`. The bake writes
  `atlas-<font>.{bin,json}` for all seven (`atlasFiles(name)`, `ALL_ATLAS_FILES`,
  `readAtlas(name, dir)`; `ATLAS_FILES` gone) and fills the 117-119 codes a font lacks from `3270`
  by `fillGlyph` (exact when 9k = width and 14k <= height, so 9x16 and 18x32; otherwise a
  nearest-neighbour stretch), so every atlas has `3270`'s 431-code index. The renderer drops its
  tint cache on a new atlas and ignores tints still building for the old one. GUI:
  `fontLadder.ts` (`fontLadder`, `stepFrom`, plus Task 9's `atlasCells`/`viewStep`), View → Font
  (radios `font:<name>`, x3270's labels), Bigger/Smaller enabled by the ladder, `-efont` and the
  `efont` key, About's font line, and the seam line `view: font=<name> scale=<N> content=<W>x<H>`.
  Gateway: `-efont`, read once for every browser.
- **Graphic Escape cells (Task 10b, spec Amendment item 9):** a GE character was stored as a plain
  byte and drew, copied and read back as the code page's character for that byte (alpha `b0` as
  `^`), so no host's APL could reach the borrowed glyphs. Core now marks it (`Cell.ge`, set by
  `GE` and `RA` with GE, cleared wherever x3270's `ctlr_add` clears `CS_GE`, kept by Erase EOF
  and the insert/delete shifts), the snapshot carries it, Read Buffer and Read Modified send it
  behind `GE`, `resolve()` and `rowText` decode it through x3270's `apl2uc` (`core/src/apl.ts`),
  and `drawlist.ts`'s `glyphFor` draws it at CG `0x100 | ebc2cg0[byte]` from the raw byte, with
  514 (the stipple) for a missing page-1 code. A DECLARED difference: a GE null draws blank, where
  x3270 draws the stipple. Not done: SA/SFE character set `F1` (still dropped), typing or pasting
  GE (`apl-mode`, still missing; its row text now says what works).
- **Witness:** `font-ladder.mjs` (new, in CI's harness loop) 4/4, its last case APL in `3270gt24`
  after a switch, through GE cells; `shot.mjs` 12/12 on dist and app (seven fonts, two schemes,
  APL in `3270`, `3270gt16` and `3270gt24`, the APL goldens also checked cell by cell against the
  BDFs); `browser-shot.mjs` 2/2 (the second with `-efont 3270-20`). `docs/live-testing.md`, *Other fonts: Bigger, Smaller and View → Font,
  under Xvfb with a replayed trace — 2026-12-01* and *Other fonts: the per-font goldens on the
  1280x1024 screen, under Xvfb — 2026-12-01*.
- **Departures from the plan, kept:** the shared Xvfb screen and CI stay at 1280x1024. A window
  wider than the screen captures whole, and a larger screen would have changed the existing
  goldens. `xvfb.mjs` gained `privateDisplay`, which only `font-ladder.mjs` uses, for its own
  1280x1024 server (Task 13; the plan's file table gave `xvfb.mjs` to Task 12). `shot.mjs`'s
  1500-byte blank floor became "fewer than 2 colours", and each run gets a fresh profile, because
  a saved `{"scheme":"green"}` had reached the default golden. `viewScale.ts`'s `maxScale` and
  `stepScale` are still exported and tested, but `main.ts` no longer calls them. Delete them, or
  keep them for a reason, in review.
- **Owed before merge (the user, on a desktop and on macOS):** View → Font drawn with one radio
  checked; `Ctrl-=`/`Ctrl--` across a font boundary; Retina sharpness in every font; APL by eye in
  all seven; a switch during a live VM/370 or TK5 session; the gateway's `-efont` in a real browser;
  a real host screen with GE characters, which none of the committed host traces has (find one
  with the CLI's `Trace(on)`: `GE(0x..)` in the decoded notes; see the live-testing section's
  *Owed* list for what to look for).
```

- [ ] **Step 13: Build, run the whole suite, and commit**

```bash
cd /home/a/athor/git/tn3270
npm run build && npm run typecheck && npm test 2>&1 | rg '^\s+(Test Files|Tests) '
node scripts/parity.mjs gate 2>/dev/null
git status --short
```

Expected:
- build and typecheck exit 0;
- the same `Test Files` and `Tests` lines as `/tmp/t14-counts.txt`. This task adds no tests, and
  a description change touches none;
- `parity gate: FAIL, 97 blocking`;
- `git status --short` lists exactly: `M README.md`, `M docs/HANDOFF.md`,
  `M packages/canvas/README.md`, `M packages/canvas/package.json`, `M packages/gui/README.md`,
  `M packages/gui/package.json`,
  `M packages/web/README.md`, `?? changelog.d/20261201_120000_athornton_b3_other_fonts.md`.

The gui description is copied into `app/package.json` by `bundle.mjs`. Rebundle so a later
`TN3270_GUI_MAIN=app` run does not see a stale bundle:
`npm run bundle:gui >/dev/null && env -u DISPLAY TN3270_GUI_MAIN=app node packages/gui/scripts/shot.mjs 2>&1 | tail -1`.
Expected: `12/12 goldens matched`.

```bash
git add README.md docs/HANDOFF.md packages/canvas/README.md packages/canvas/package.json packages/gui/README.md \
  packages/gui/package.json packages/web/README.md changelog.d/20261201_120000_athornton_b3_other_fonts.md
git commit -F - <<'MSG'
docs: B3 other fonts -- README, package READMEs, changelog, HANDOFF

README: the seven fonts and the APL borrowing, the View menu's font ladder
and Font submenu, -efont and the efont key, the licence shipping with the
atlases, B3 marked done in Staging, and the golden counts (shot 12 of 12,
browser-shot 2 of 2) with a row for font-ladder.mjs. What a Graphic Escape
character does now: drawn from page 1, shown as APL in the TUI, copied as
its Unicode character, and the SA/SFE APL set still dropped. The gui, canvas and
web READMEs and the gui and canvas descriptions no longer say "one 3270
bitmap font" or "glyph atlas".
A scriv fragment (the GE fixes under Bug fixes), and a HANDOFF entry
with what is still owed on a desktop and on a real GE host screen.

Generated with AI

Co-Authored-By: SLAC AI
MSG
git status --short
```

Expected: the final `git status --short` prints nothing.

After the branch is pushed, check CI: `/usr/bin/gh run list --limit 3`, then
`/usr/bin/gh run view <id> --log | rg 'goldens matched|font-ladder'`. Expected: `12/12 goldens
matched` twice, and the font-ladder harness passing in both modes, each ending in `4/4`.
