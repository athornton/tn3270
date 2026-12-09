import { describe, it, expect, afterEach } from 'vitest';
import {
  mkdtempSync, mkdirSync, readFileSync, writeFileSync, utimesSync, rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bakeImports } from '../../../scripts/freshness.mjs';
import { staleness } from '../scripts/xvfb.mjs';
import { BUNDLE_GUI_FILES, BUNDLE_PACKAGES, bundleStaleness } from '../scripts/bundleVerify.mjs';

/**
 * Guards `xvfb.mjs`'s `staleness()` BEHAVIOURALLY, against a temp `packages/` tree with mtimes
 * this file sets itself -- not against this repo's own `dist`/`app`, which this suite's own
 * build state makes a moving target.
 *
 * ## WHY BEHAVIOURAL, WHERE THE FIRST VERSION OF THIS FILE WAS TEXT
 *
 * The first version of this file read `xvfb.mjs` as TEXT and pinned regexes against its source
 * -- `/newest\(join\(root, 'dist'\).../` and the like. REVIEW FOUND A REAL GAP those regexes could
 * not see: in app mode, `staleness()` compared `app/BUNDLED`'s mtime against each package's `src`
 * only, never against that package's `dist`. REPRODUCED: edit a file under `packages/gui/src`, run
 * `npm run bundle:gui` WITHOUT `npm run build` first -- `BUNDLED`'s mtime is written after the
 * edit, so the src-vs-BUNDLED comparison saw nothing wrong, but `bundle.mjs` had read its input
 * from a `dist/` the edit never reached, so `app/` was quietly built from yesterday's compiled
 * code. A text pin on the comparison that existed would have stayed green through that whole
 * scenario, because the code it was pinning was the wrong half of the chain. `staleness()` now
 * takes `packagesRoot` as a parameter (default: the real `packages/`) precisely so this file can
 * drive it against a tree it controls and ask it the actual question: given these exact mtimes,
 * does it refuse or not.
 *
 * ## WHAT STAYS TEXT
 *
 * The `*-harness-flags.test.ts` files still pin, as text, that each harness calls `staleness(main,
 * [the right package list])` -- that is a WIRING fact (does this harness ask for the right
 * packages at all), not a behavioural one, and reading five Electron processes under Xvfb just to
 * observe which `pkgs` array reached a function call would be the wrong tool for it.
 */
const root = () => mkdtempSync(join(tmpdir(), 'staleness-'));


/** One package: a `src/*.ts` and a `dist/*.js`, with the given mtimes. `pkg === 'gui'` writes
 *  `dist/main.js`, matching the real layout (`guiMain()` resolves to exactly that path); every
 *  other package's dist filename is arbitrary, since nothing names it specifically. */
function makePackage(pkgRoot: string, pkg: string, srcAt: number, distAt: number): string {
  const srcDir = join(pkgRoot, pkg, 'src');
  const distDir = join(pkgRoot, pkg, 'dist');
  mkdirSync(srcDir, { recursive: true });
  mkdirSync(distDir, { recursive: true });
  const srcFile = join(srcDir, 'index.ts');
  const distFile = join(distDir, pkg === 'gui' ? 'main.js' : 'index.js');
  writeFileSync(srcFile, '// src');
  writeFileSync(distFile, '// dist');
  utimesSync(srcFile, srcAt, srcAt);
  utimesSync(distFile, distAt, distAt);
  return distFile;
}

/** `packages/gui`'s own HTML/CSS files that `BUNDLE_GUI_FILES` checks, all set to one mtime. */
function makeGuiFiles(pkgRoot: string, at: number): void {
  for (const f of BUNDLE_GUI_FILES) {
    const p = join(pkgRoot, 'gui', f);
    mkdirSync(dirname(p), { recursive: true }); // resources/icon.png is one level down
    writeFileSync(p, '');
    utimesSync(p, at, at);
  }
}

/** `app/main.js` and, unless `omitMarker`, `app/BUNDLED`, each at the given mtime. */
function makeApp(
  pkgRoot: string,
  { mainAt, markerAt, omitMarker = false }: { mainAt: number; markerAt: number; omitMarker?: boolean },
): string {
  const appDir = join(pkgRoot, 'gui', 'app');
  mkdirSync(appDir, { recursive: true });
  const mainFile = join(appDir, 'main.js');
  writeFileSync(mainFile, '');
  utimesSync(mainFile, mainAt, mainAt);
  if (!omitMarker) {
    const marker = join(appDir, 'BUNDLED');
    writeFileSync(marker, '');
    utimesSync(marker, markerAt, markerAt);
  }
  return mainFile;
}

describe('staleness() -- dist mode', () => {
  let tmp: string | undefined;
  afterEach(() => { if (tmp !== undefined) rmSync(tmp, { recursive: true, force: true }); });

  it('refuses when src is newer than dist', () => {
    tmp = root();
    const main = makePackage(tmp, 'gui', 2000, 1000); // src at 2000, dist at 1000: dist is older
    const problem = staleness(main, ['gui'], tmp);
    expect(problem).not.toBeUndefined();
    expect(problem?.why).toContain('packages/gui/dist is OLDER than packages/gui/src');
    expect(problem?.fix).toContain('npm run build');
  });

  it('passes when dist is at least as new as src, across every named package', () => {
    tmp = root();
    const main = makePackage(tmp, 'gui', 1000, 2000); // dist newer than src: fresh
    makePackage(tmp, 'canvas', 1000, 2000);
    expect(staleness(main, ['gui', 'canvas'], tmp)).toBeUndefined();
  });

  it('refuses when main.js itself does not exist', () => {
    tmp = root();
    const missing = join(tmp, 'gui', 'dist', 'main.js');
    expect(staleness(missing, ['gui'], tmp)?.why).toContain(`there is no ${missing} to run`);
  });
});

describe('staleness() -- app mode', () => {
  let tmp: string | undefined;
  afterEach(() => { if (tmp !== undefined) rmSync(tmp, { recursive: true, force: true }); });

  it('refuses when app/BUNDLED is missing', () => {
    tmp = root();
    const main = makeApp(tmp, { mainAt: 1000, markerAt: 1000, omitMarker: true });
    const problem = staleness(main, ['gui'], tmp);
    expect(problem?.why).toContain('incomplete bundle');
  });

  it("refuses when a bundled package's src is newer than its OWN dist (hop 1: src -> dist)", () => {
    // THE EXACT GAP REVIEW FOUND: edit gui/src, bundle without rebuilding. BUNDLED is written
    // AFTER the edit, so a check that compared only src-vs-BUNDLED would see nothing wrong --
    // this is hop 1, which compares src against the package's OWN dist instead, and must fire
    // regardless of what BUNDLED's mtime says.
    tmp = root();
    for (const pkg of BUNDLE_PACKAGES) {
      if (pkg === 'gui') continue;
      makePackage(tmp, pkg, 1000, 2000); // every other package fresh
    }
    makePackage(tmp, 'gui', 4000, 3000); // gui: src edited AFTER its own dist was built
    const main = makeApp(tmp, { mainAt: 2000, markerAt: 5000 }); // BUNDLED written well after
    const problem = staleness(main, ['gui'], tmp);
    expect(problem?.why).toContain('packages/gui/dist is OLDER than packages/gui/src');
    expect(problem?.fix).toContain('npm run build && npm run bundle:gui');
  });

  it('refuses when a bundled package\'s dist is newer than app/BUNDLED (hop 2: dist -> app)', () => {
    // Every package individually fresh (src -> dist holds for each), but the BUNDLE was taken
    // before the last rebuild: `dist` moved on, `app/` did not follow. `distStaleness()` alone
    // cannot see this, because it never looks at `app/` at all -- hop 2 is what does.
    tmp = root();
    for (const pkg of BUNDLE_PACKAGES) {
      if (pkg === 'gui') continue;
      makePackage(tmp, pkg, 1000, 2000);
    }
    makePackage(tmp, 'gui', 1000, 4000); // gui rebuilt AFTER the bundle below was taken
    makeGuiFiles(tmp, 1000);
    const main = makeApp(tmp, { mainAt: 2000, markerAt: 3000 }); // BUNDLED older than gui's dist
    const problem = staleness(main, ['gui'], tmp);
    expect(problem?.why).toContain('packages/gui/dist is NEWER than app/BUNDLED');
    expect(problem?.fix).toContain('npm run build && npm run bundle:gui');
  });

  it('refuses when a gui HTML/CSS file is newer than app/BUNDLED', () => {
    tmp = root();
    for (const pkg of BUNDLE_PACKAGES) makePackage(tmp, pkg, 1000, 2000);
    makeGuiFiles(tmp, 5000); // index.html etc. edited after the bundle
    const main = makeApp(tmp, { mainAt: 2000, markerAt: 3000 });
    const problem = staleness(main, ['gui'], tmp);
    expect(problem?.why).toMatch(/packages\/gui\/.*\.(html|css) is NEWER than app\/BUNDLED/);
  });

  it('refuses when connect.html alone is newer than app/BUNDLED', () => {
    // A retyped file list in xvfb.mjs never grew when the Connect dialog added connect.html
    // (2026-11-06), so editing that page left the bundle "fresh". The list now derives from
    // bundleVerify's DOCUMENTS; this pins that the newest document is in it.
    tmp = root();
    for (const pkg of BUNDLE_PACKAGES) makePackage(tmp, pkg, 1000, 2000);
    makeGuiFiles(tmp, 1000);
    const main = makeApp(tmp, { mainAt: 3000, markerAt: 3000 });
    const page = join(tmp, 'gui', 'connect.html');
    utimesSync(page, 5000, 5000);
    expect(staleness(main, ['gui'], tmp)?.why).toContain('packages/gui/connect.html is NEWER than app/BUNDLED');
  });

  it('bundleStaleness (what pack.mjs calls) refuses a bundle older than a dist, and passes an ordered tree', () => {
    tmp = root();
    for (const pkg of BUNDLE_PACKAGES) makePackage(tmp, pkg, 1000, 2000);
    makeGuiFiles(tmp, 1000);
    makeApp(tmp, { mainAt: 3000, markerAt: 3000 });
    expect(bundleStaleness(tmp)).toBeUndefined();
    makePackage(tmp, 'gui', 1000, 4000); // rebuilt after bundling, never re-bundled
    expect(bundleStaleness(tmp)?.why).toContain('packages/gui/dist is NEWER than app/BUNDLED');
  });

  it('passes when every hop is correctly ordered: src -> dist -> BUNDLED', () => {
    tmp = root();
    for (const pkg of BUNDLE_PACKAGES) makePackage(tmp, pkg, 1000, 2000);
    makeGuiFiles(tmp, 1000);
    const main = makeApp(tmp, { mainAt: 2000, markerAt: 3000 });
    expect(staleness(main, ['gui'], tmp)).toBeUndefined();
  });
});

/**
 * canvas's BAKED atlases (`dist/atlas-*.bin`) go stale through inputs the src-vs-dist check never
 * looks at: a BDF, the licence, `scripts/build-atlas.mjs`, a module the bake imports that a bare
 * `tsc --build` recompiled, or (15c) one of core's compiled code page tables, which the bake
 * reads through `@tn3270/core` for its donor set. `dist/atlas-3270.bin` is the stamp (the bake
 * writes it last).
 *
 * The temp tree's bake script is the REAL script's text, because `bakeStaleness` reads the bake's
 * `../dist/*.js` imports out of the script it finds, through the same `bakeImports` this file
 * reads them with. A tree with no bake script is not checked,
 * which is why every case above, whose canvas has none, is unaffected. `@tn3270/core`'s own
 * import is a bare package specifier, which `bakeImports` does not match by design, so
 * `bakeStaleness` lists core's two paths directly instead -- `makeBake` below seeds them too.
 */
const BAKE_SCRIPT = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'canvas', 'scripts', 'build-atlas.mjs'), 'utf8');
const BAKE_IMPORTS: string[] = bakeImports(BAKE_SCRIPT);
const STALE_BAKE = 'so the baked atlases are stale';

/** canvas's bake inputs at `inputsAt`, and its stamp `dist/atlas-3270.bin` at `stampAt` (none when undefined).
 *  Also seeds core's compiled code page tables (`dist/codepage.js`, `dist/codepages/cp037.js`) at
 *  `inputsAt`, since the bake now imports `@tn3270/core` for the donor set (15c) and
 *  `bakeStaleness` lists those two paths as inputs separately from `bakeImports`. */
function makeBake(pkgRoot: string, inputsAt: number, stampAt: number | undefined): void {
  const put = (pkg: string, rel: string, body: string, at: number): void => {
    const p = join(pkgRoot, pkg, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, body);
    utimesSync(p, at, at);
  };
  put('canvas', 'scripts/build-atlas.mjs', BAKE_SCRIPT, inputsAt);
  for (const f of ['3270.bdf', '3270gt16.bdf', 'LICENSE-3270-font.txt']) put('canvas', `assets/${f}`, '', inputsAt);
  for (const f of BAKE_IMPORTS) put('canvas', `dist/${f}`, '', inputsAt);
  put('core', 'dist/codepage.js', '', inputsAt);
  put('core', 'dist/codepages/cp037.js', '', inputsAt);
  if (stampAt !== undefined) put('canvas', 'dist/atlas-3270.bin', '', stampAt);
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
    // The seven the bake imports today (via '../dist/...' lines), typed out: an eighth must be
    // seen here, or this list is stale. `@tn3270/core` is NOT one of these -- it is a bare
    // package import `bakeImports` does not match, checked separately below.
    expect([...BAKE_IMPORTS].sort()).toEqual([
      'assets.js', 'bdf.js', 'donors.js', 'fillGlyph.js', 'fonts.js', 'placeGlyph.js', 'uni2cg.js',
    ]);
    for (const f of BAKE_IMPORTS) {
      const main = fresh();
      touch(join(tmp!, 'canvas', 'dist', f), 4000);
      expect(staleness(main, ['gui', 'canvas'], tmp)?.why, f).toBe(
        `packages/canvas/dist/${f} is NEWER than packages/canvas/dist/atlas-3270.bin, ${STALE_BAKE}`);
      rmSync(tmp!, { recursive: true, force: true });
    }
    tmp = undefined;
  });

  it("refuses when a core code page table is newer than the stamp (15c: @tn3270/core is a bake input bakeImports can't see)", () => {
    for (const rel of ['codepage.js', 'codepages/cp037.js']) {
      const main = fresh();
      touch(join(tmp!, 'core', 'dist', ...rel.split('/')), 4000);
      expect(staleness(main, ['gui', 'canvas'], tmp)?.why, rel).toBe(
        `packages/core/dist/${rel} is NEWER than packages/canvas/dist/atlas-3270.bin, ${STALE_BAKE}`);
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
