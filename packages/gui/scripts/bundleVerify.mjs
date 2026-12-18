/**
 * The self-check `bundle.mjs` runs on its own output, pulled out so `pack.mjs` can run it again
 * right before packing `@tn3270/gui` -- SEPARATE from `bundle.mjs` on purpose: `bundle.mjs` runs
 * its build at top level (`await main()`), so importing it would re-run the whole esbuild pass;
 * `verify()` needed a home a plain `import` could reach without that.
 *
 * FOUND BY REVIEW: `pack.mjs` checked only that `packages/gui/app/BUNDLED` exists, so a bundle
 * that lost a file afterwards -- e.g. `atlas.bin` deleted by hand once `npm run bundle:gui` had
 * already finished -- packed fine. `BUNDLED` says a bundle finished, not that `app/` still matches
 * what finished.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_ATLAS_FILES, FONT_LICENSE_FILE } from '@tn3270/canvas';
import { distStaleness, newest } from '../../../scripts/freshness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const gui = join(here, '..');

/** The documents main.ts loads. */
export const DOCUMENTS = ['index.html', 'keypad.html', 'keyboard.html', 'transfer.html', 'connect.html', 'about.html'];

/**
 * The window icon, relative to `packages/gui`. The bundle copies it flat (`app/icon.png`, where
 * `src/appRoot.ts`'s `layout.icon` looks), and electron-builder converts the same file into every
 * platform's icon format (`icon` in `electron-builder.cjs`). `resources/icon.svg` is its source;
 * `scripts/render-icon.mjs` regenerates it.
 */
export const ICON_SOURCE = 'resources/icon.png';

/** The Linux icon set, `resources/icons/NxN.png` (`linux.icon`); see `scripts/render-icon.mjs`. */
export const LINUX_ICON_DIR = 'resources/icons';
export const LINUX_ICON_SIZES = Object.freeze([16, 32, 48, 64, 128, 256, 512]);

/** A failure that names its fix. */
export class BundleError extends Error {}

/** Every `src`/`href` attribute value in a document, from any tag. */
const refsOf = (html) => [...html.matchAll(/\s(?:src|href)\s*=\s*"([^"]*)"/g)].map((m) => m[1]);

/**
 * Checks that `outDir` (normally `packages/gui/app`) is still self-contained: every document in
 * `DOCUMENTS` carries no import map and references only files inside `outDir`; every
 * `layout.document(...)`/`layout.preload(...)` `src/main.ts` asks for is present; every atlas file
 * named by `@tn3270/canvas`'s `ALL_ATLAS_FILES`, and its `FONT_LICENSE_FILE`, are present; `LICENSE` is present; and
 * `main.js` kept no unresolved `require`
 * shim or import outside `node:` builtins and `electron`. Throws `BundleError` naming every problem
 * found, collected rather than reported one at a time; returns nothing on success.
 */
export function verify(outDir) {
  const problems = [];
  for (const doc of DOCUMENTS) {
    const docPath = join(outDir, doc);
    if (!existsSync(docPath)) {
      problems.push(`${doc} is not in app/`);
      continue;
    }
    const html = readFileSync(docPath, 'utf8');
    if (/type\s*=\s*"importmap"/.test(html)) problems.push(`${doc}: an import map survived`);
    const refs = refsOf(html);
    if (refs.length === 0) problems.push(`${doc}: references nothing, which cannot be right`);
    for (const ref of refs) {
      if (ref.includes('../')) problems.push(`${doc}: ${ref} climbs out of app/`);
      else if (/^[a-z]+:|^\/\//i.test(ref) || isAbsolute(ref)) problems.push(`${doc}: ${ref} is not app-relative`);
      else if (!existsSync(resolve(outDir, ref))) problems.push(`${doc}: ${ref} is not in app/`);
    }
  }
  // NO RELATIVE package.json REQUIRE IN THE MAIN BUNDLE: resolved against app/main.js it points
  // outside app.asar, and every installer died at startup that way from 2026-11-24 to 2026-11-30
  // (bundle.mjs, inlineVersion). Checked on the output, so it holds whatever put the require there.
  const mainJs = join(outDir, 'main.js');
  if (existsSync(mainJs) && /createRequire\([^)]*\)\(\s*["']\.\.?\/package\.json["']/.test(readFileSync(mainJs, 'utf8'))) {
    problems.push('main.js requires a relative package.json, which a package does not have next to app.asar');
  }
  // Every file main.ts hands Electron, read from its source so a new window cannot be missed.
  const mainSrc = readFileSync(join(gui, 'src', 'main.ts'), 'utf8');
  const asked = [...mainSrc.matchAll(/layout\.(?:document|preload)\('([^']+)'\)/g)].map((m) => m[1]);
  if (asked.length === 0) problems.push('found no layout.document/preload calls in src/main.ts; the pattern drifted');
  for (const f of asked) if (!existsSync(join(outDir, f))) problems.push(`main.ts loads ${f}, which is not in app/`);
  // The atlases: main reads them with `readAtlas(font, layout.atlasDir)`, i.e. from app/, by these
  // names. A bundle missing one starts, opens a window and then shows only the incomplete-install
  // error -- for the default font at once, for any other only when the user picks it.
  for (const f of ALL_ATLAS_FILES) {
    if (!existsSync(join(outDir, f))) problems.push(`readAtlas reads ${f}, which is not in app/`);
  }
  // The fonts' notices must be in every copy of the atlases; nothing at run time would notice.
  if (!existsSync(join(outDir, FONT_LICENSE_FILE))) {
    problems.push(`${FONT_LICENSE_FILE} is not in app/, and the fonts' notices must ship with their atlases`);
  }
  // The x3270 notices for the inlined core and frontend code; the desktop packages ship only app/.
  if (!existsSync(join(outDir, 'LICENSE'))) {
    problems.push('LICENSE is not in app/, and the desktop packages ship only app/ (the x3270 notices)');
  }
  // Without it every window still opens, with Electron's default icon -- nothing would notice.
  if (!existsSync(join(outDir, basename(ICON_SOURCE)))) {
    problems.push(`layout.icon reads ${basename(ICON_SOURCE)}, which is not in app/`);
  }
  // The main bundle must not have kept a runtime `require` esbuild could not resolve (an ESM
  // bundle turns one into a shim that throws at startup) or any import other than node: builtins
  // and electron.
  const mainJsPath = join(outDir, 'main.js');
  if (!existsSync(mainJsPath)) {
    problems.push('main.js is not in app/');
  } else {
    const mainJs = readFileSync(mainJsPath, 'utf8');
    if (/\b__require\(/.test(mainJs)) problems.push('app/main.js contains a __require shim that throws under ESM');
    for (const m of mainJs.matchAll(/^import\s[^'"]*['"]([^'"]+)['"]/gm)) {
      if (!m[1].startsWith('node:') && m[1] !== 'electron') problems.push(`app/main.js still imports ${m[1]}`);
    }
  }
  if (problems.length > 0) throw new BundleError(`app/ is not self-contained:\n  ${problems.join('\n  ')}`);
}

/** Every package whose `dist` the bundle inlines (core, frontend, canvas, node-files) or reads (gui). */
export const BUNDLE_PACKAGES = Object.freeze(['core', 'frontend', 'canvas', 'node-files', 'gui']);

/**
 * `packages/gui`'s own files the bundle copies flat: every document, the stylesheet, the icon and
 * `LICENSE` (the x3270 notices for the inlined code).
 * DERIVED FROM `DOCUMENTS`. A retyped list lived in `xvfb.mjs` and did not grow when the Connect
 * dialog added `connect.html` (found 2026-11-06), so editing that page left the bundle "fresh".
 */
export const BUNDLE_GUI_FILES = Object.freeze([...DOCUMENTS, 'ui.css', ICON_SOURCE, 'LICENSE']);

/**
 * Whether `packagesRoot/gui/app` is a bundle of the CURRENT code: `{ why, forceHint }`, or
 * `undefined`. Both hops of src -> dist -> app (see `xvfb.mjs`'s `staleness()` for how each one
 * was found missing): every bundled package's `dist` is at least as new as its `src`, and
 * `app/BUNDLED` -- written last, after the self-check -- is newer than every bundled `dist` file
 * and every copied gui file.
 *
 * CALLED BY THE HARNESSES (`xvfb.mjs`) AND BY `scripts/pack.mjs`. Pack learned it on 2026-11-06:
 * `npm run build && npm run pack:npm` with no `bundle:gui` between them packed a bundle from
 * before the build, which then rejected a Chromium switch the newer source strips.
 */
export function bundleStaleness(packagesRoot) {
  const marker = join(packagesRoot, 'gui', 'app', 'BUNDLED');
  if (!existsSync(marker)) {
    return { why: `there is no ${marker}, so packages/gui/app is an incomplete bundle`, forceHint: '' };
  }
  const distProblem = distStaleness(packagesRoot, BUNDLE_PACKAGES);
  if (distProblem !== undefined) return distProblem;
  const bundledAt = statSync(marker).mtimeMs;
  for (const pkg of BUNDLE_PACKAGES) {
    // `.bin` and `.txt` too: a rebake (a BDF changed) moves canvas's atlases and the copied font
    // license without touching one `.js`, and `app/` holds copies of both. The bake rewrites all
    // fourteen atlases and the license on EVERY `npm run build`, so after any build an app-mode
    // run (TN3270_GUI_MAIN=app) or `pack:npm` refuses until `npm run bundle:gui`. Before B3 a no-op
    // rebuild left the bundle fresh. Do not make the bake skip unchanged writes to avoid this: the
    // stamp would then freeze, and a touched-but-unchanged BDF would read as stale forever.
    if (newest(join(packagesRoot, pkg, 'dist'), '.js', '.cjs', '.bin', '.txt') > bundledAt) {
      return { why: `packages/${pkg}/dist is NEWER than app/BUNDLED, so the bundle is stale`, forceHint: '' };
    }
  }
  for (const f of BUNDLE_GUI_FILES) {
    const p = join(packagesRoot, 'gui', f);
    if (existsSync(p) && statSync(p).mtimeMs > bundledAt) {
      return { why: `packages/gui/${f} is NEWER than app/BUNDLED, so the bundle is stale`, forceHint: '' };
    }
  }
  return undefined;
}
