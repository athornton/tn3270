import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join } from 'node:path';
import type { AtlasGeometry } from './geometry.js';
import { DEFAULT_FONT, FONT_NAMES, parseFontName, type FontName } from './fonts.js';

/**
 * Where this package's BUILT assets live, and how to read the atlas.
 *
 * WHY THIS EXISTS: two consumers need the baked atlases (one pair per font, `atlasFiles`) and --
 * for the web front end -- the browser modules as static files. Both previously lived beside
 * `gui`'s own `dist`, so `main.ts` could say `join(here, 'atlas.json')`. A second consumer guessing a
 * relative path into a sibling package's `dist` is how that breaks silently when either
 * package moves, so the package that OWNS the assets answers where they are.
 *
 * `assetDir()` IS `dist`, NOT THE `assets/` DIRECTORY BESIDE IT. Two different things in this
 * package are called assets: `assets/3270.bdf` is the checked-in BUILD INPUT that
 * `scripts/build-atlas.mjs` reads, and `dist` is where it bakes the atlas that ships. Only
 * the latter is what a consumer wants; asking for the font at runtime would mean shipping a
 * BDF parser to every front end, which is the work the atlas exists to have already done.
 *
 * Node-side only. The browser never imports this file, and `renderer-imports.test.ts` is what
 * keeps that true.
 */
const here = dirname(fileURLToPath(import.meta.url));

/** This package's built output directory: the atlas and the browser modules. */
export function assetDir(): string {
  return here;
}

/**
 * The modules a browser must be served: the entry point and every module its runtime graph reaches.
 *
 * A module the entry point imports and this list omits 404s, and the page is then a BLACK CANVAS
 * WITH NO ERROR in any console -- measured on `bridgecore.js`, which is why `httpstatic.test.ts`
 * walks the built import graph rather than trusting this list to be complete.
 *
 * `hittest.js` WAS A MEMBER because the renderer hit-tested a keypad click itself. It left on
 * 2026-10-06 with the canvas keypad, so this list went DOWN by one as `keypadUi.js` arrived --
 * worth noting because a list that only ever grows invites a count assertion, and this one does
 * not only grow.
 *
 * `selection.js` joined for the selection gesture, and it is the reason that walker earned its
 * keep a second time: the plan for copy/paste never mentioned this list, and the renderer's new
 * import would have 404'd the WEB gateway's page -- blank, silent -- while every Electron harness
 * stayed green, because Electron loads from the filesystem and never asks this server for anything.
 * It is safe to serve: `selection.ts`'s only workspace import is an `import type`, which erases.
 *
 * `keypadUi.js` joined for the keypad overlay, and it is the FIRST ENTRY HERE THE RENDERER DOES
 * NOT REACH -- `web/src/bridge.js` imports it directly, through an import-map entry naming this
 * exact module rather than the package barrel. So `renderer-imports.test.ts` cannot see it (it
 * walks the renderer's graph) and `canvas/test/keypadUiModule.test.ts` walks its one-import graph
 * instead. Note what that means for this list's own description: "every module the ENTRY POINT's
 * graph reaches" is now one sentence short of the truth, because the page has two entry points.
 *
 * `transferUi.js` joined 2026-10-06 for the web gateway's in-pane transfer form, and it is the
 * SECOND entry the renderer does not reach. NOTHING ON THE SERVED PAGE IMPORTS IT YET -- the
 * overlay that will is a later task in the same plan, and it is listed here first precisely so the
 * module cannot 404 on the day that lands. Its one consumer today is the Electron window, through
 * `gui/transfer.html`'s own map. It is the moved GUI view (`packages/gui` -> here, same day), and
 * `canvas/test/transferUiModule.test.ts`
 * walks its one-import graph the way `keypadUiModule.test.ts` does the keypad's. Its single runtime
 * import is `@tn3270/frontend/dist/transferForm.js`, a DEEP path rather than the bare package name,
 * because the web page's map already binds the bare `@tn3270/frontend` to `keypadView.js` for the
 * keypad and an import-map key without a trailing `/` matches EXACTLY -- so `httpstatic.ts` must
 * serve `transferForm.js` as well, from the `frontend` package rather than from this list.
 *
 * `forwardKeys.js` joined 2026-10-23 and is back INSIDE the renderer's graph, like `selection.js`
 * and unlike the three entries before it. Note which test that does and does not bring into play:
 * `renderer-imports.test.ts` walks the same graph but only asks whether the imports are relative,
 * so it passes either way; the case that fails on an omission is `httpstatic.test.ts`'s graph
 * closure, over in `web`. See the comment on the entry itself.
 */
export const BROWSER_MODULES: readonly string[] = Object.freeze([
  'renderer.js', 'blit.js', 'keys.js', 'selection.js', 'keypadUi.js', 'transferUi.js',
  // The full 122-key keyboard's view, 2026-10-22. SERVED BECAUSE `bridge.js` IMPORTS IT: a module
  // missing from this list is a 404 that makes the IMPORTING module fail to evaluate, which the
  // browser reports only as `window.tn3270` never being assigned -- measured on the way in, as a
  // blank canvas with `Cannot read properties of undefined (reading 'onAtlas')` in the console.
  'keyboardUi.js',
  // `forwardKeys.js` joins 2026-10-23, and unlike the three entries above it IS in the renderer's
  // own graph: `renderer.ts` stopped inlining the is-this-target-editable rule and imports the
  // shared `isEditableTarget` from here, so the served page's `renderer.js` now has a fourth
  // relative import. Safe to serve: `dist/forwardKeys.js` imports only `./keys.js`, already here.
  //
  // `httpstatic.test.ts`'s graph-closure case DOES catch its absence (`imported but not served:
  // /forwardKeys.js`) -- verified by removing this line, not assumed. What it cost anyway is a
  // lesson about SCOPE: the task that added the import ran only `vitest run packages/canvas`, where
  // the build was clean, 171/171 passed and `module-cycles` and `renderer-imports` BOTH passed,
  // because the guard that matters lives in another package. `browser-clicks.mjs` then went from
  // 9/9 plus 8/8 to ZERO keypad buttons and 1/8 transfer checks, since `renderer.js` 404'd on its
  // own import and never evaluated -- and every failing check named something else
  // (`showTransfer`, `onTransfer`, a deleted `oncancel`). A RENDERER IMPORT IS A WEB-GATEWAY
  // CHANGE: run the whole suite, not this package's.
  'forwardKeys.js',
  // `copyCache.js` joins 2026-11-02, the renderer's fifth relative import and, like `forwardKeys.js`,
  // inside its graph: the prefetched selection text `renderer.ts` hands a `copy` event. Safe to
  // serve: its only import is `import type { CellRect }`, which erases. The same guard catches its
  // absence -- `httpstatic.test.ts`'s graph closure, in `web` -- verified by removing this line.
  'copyCache.js',
  // `blinker.js` joins 2026-11-17, the renderer's sixth relative import and, like the two above,
  // inside its graph: `renderer.ts` drives the 500 ms blink phase through `createBlinker`. Safe to
  // serve: its only import is `import type { DrawList }`, which erases. The same guard catches its
  // absence -- `httpstatic.test.ts`'s graph closure, in `web`.
  'blinker.js',
  // `tintCache.js` joins 2026-12-01 (B3), the renderer's seventh relative import and inside its
  // graph like the three above: the per-atlas tinted bitmaps `renderer.ts` blits from. Safe to
  // serve: it imports nothing. The same closure case in `web` catches its absence.
  'tintCache.js',
  // `clickCounter.js` joins 2026-12-22 (15d), the renderer's eighth relative import and inside its
  // graph like the four above: x3270's 300 ms click count, fed by `renderer.ts`'s mouse listeners.
  // Safe to serve: it imports nothing. The same closure case in `web` catches its absence --
  // measured: with the import in and this line out, it failed `imported but not served`.
  'clickCounter.js',
  // `statusNotice.js` joins 2026-12-27, the renderer's ninth relative import and inside its graph
  // like the five above: the status-line notice `paint` draws over the OIA row. Safe to serve: it
  // imports nothing. The same closure case in `web` catches its absence.
  'statusNotice.js',
]);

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
 * The fonts' license: `assets/LICENSE-3270-font.txt`, which the bake copies into `dist/`.
 *
 * IT MUST TRAVEL WITH THE ATLASES. The atlases are the fonts' bitmaps in another container, and
 * the fonts' notices (x3270's BSD text, the `3270-12` permission notice, NCD's for `3270-20`)
 * require the notice in all copies. Before B3 the file sat in `assets/`, outside canvas's
 * `files: ["dist", "README.md"]`, and reached no tarball. So: the bake copies it into `dist/`,
 * the GUI bundle copies it into `app/`, and `scripts/pack.mjs` refuses a canvas or gui tarball
 * without it.
 */
export const FONT_LICENSE_FILE = 'LICENSE-3270-font.txt';

/**
 * Read the baked atlas. Throws NAMING THE BUILD when the package was not built.
 *
 * ## A SCOPED BUILD OF A CONSUMER LEAVES THE ATLAS UNBUILT
 *
 * MEASURED 2026-09-15, from a clean tree: `npm run build -w @tn3270/gui` EXITS 0 and fills
 * `packages/canvas/dist` with compiled `.js` -- and no `atlas.json` or `atlas.bin`. Project
 * references chain TYPESCRIPT COMPILATION and nothing else: `tsc --build` follows
 * `gui`'s reference to this package and compiles it, but it has no idea this package's own
 * `build` script has a SECOND step (`node scripts/build-atlas.mjs`) that bakes the atlas.
 * Only `npm run build` at the root, or `-w @tn3270/canvas`, runs that step.
 *
 * `gui` used to carry `&& node scripts/build-atlas.mjs` in its own build script, so a scoped
 * gui build was self-sufficient; extracting this package moved that step behind a reference
 * that cannot pull it. Hence the message below names the command rather than letting a bare
 * `ENOENT ... dist/atlas.json` be the whole diagnosis -- that failure surfaced as an
 * unhandled rejection and a BLANK WINDOW that never quit, which is the shape this repo keeps
 * writing comments to prevent.
 *
 * The original error is kept as `cause` so a developer can still see which file was missing.
 *
 * ## `dir`, AND WHY THE DEFAULT IS NOT ENOUGH FOR A BUNDLE
 *
 * Defaults to `assetDir()`, which is right for every consumer that imports this package as a
 * package. The GUI's esbuild bundle (`packages/gui/app/`) is not one: there `assets.ts` is
 * inlined into `app/main.js`, so `here` becomes `app/` -- which COINCIDES with where the bundle
 * copies the atlas, and a coincidence is not a mechanism. The GUI passes its layout's atlas
 * directory explicitly (`gui/src/appRoot.ts` has the full reasoning).
 *
 * THE MESSAGE NAMES THE DIRECTORY IT READ, and suggests rebuilding canvas ONLY when that directory
 * is canvas's own `dist` IN A SOURCE TREE (`isCanvasSourceDist`). In a bundled or installed app
 * there is no canvas package to rebuild, so that hint would send the user after a command that
 * cannot exist on their machine; there the truthful message is "this install is incomplete".
 */
/**
 * Whether `dir` is `@tn3270/canvas`'s own `dist` in a SOURCE CHECKOUT, the one place where
 * "rebuild canvas" is a command that exists: named `dist`, beside a `src/`, under a `package.json`
 * named `@tn3270/canvas`.
 *
 * DECIDED BY THE DIRECTORY, NOT BY `dir === here`, which is how this used to read and is wrong in
 * the bundle: esbuild inlines this file into `gui/app/main.js`, so `here` IS `app/`, the GUI passes
 * `app/` as `dir`, and an installed user with a missing atlas was told to rebuild a package they do
 * not have -- reproduced by review. The `src/` test is what tells a checkout from an INSTALLED
 * canvas (`node_modules/@tn3270/canvas/dist`, as the web gateway's install has), which ships `dist`
 * alone and has nothing to rebuild either.
 */
export function isCanvasSourceDist(dir: string): boolean {
  if (basename(dir) !== 'dist') return false;
  const pkg = dirname(dir);
  if (!existsSync(join(pkg, 'src'))) return false;
  try {
    return (JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')) as { name?: unknown }).name
      === '@tn3270/canvas';
  } catch {
    return false;
  }
}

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
    if ((err as { code?: string }).code === 'ENOENT') {
      throw new Error(isCanvasSourceDist(dir)
        ? '@tn3270/canvas has not been built: run npm run build -w @tn3270/canvas'
        : `the glyph atlas is missing from ${dir}: this install is incomplete`,
      { cause: err });
    }
    throw err;
  }
}
