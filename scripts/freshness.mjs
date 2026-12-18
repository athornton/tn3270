/**
 * `tsc --build`'s output-vs-source freshness check, shared by `bundle.mjs` (which must refuse to
 * bundle a stale `dist/`, BEFORE writing anything) and `xvfb.mjs`'s `staleness()` (which must
 * refuse to let a harness RUN one). One implementation, because the dist-mode check already
 * drifted once across `keys.mjs`, `clicks.mjs` and `transfer.mjs` before it was centralized into
 * `xvfb.mjs` -- and bundling is exactly the same question asked at a different moment (build
 * time instead of run time), so it gets the same answer rather than a fourth copy.
 *
 * AT THE REPO ROOT, NOT IN `packages/gui/scripts`, since `scripts/pack.mjs` became its third
 * caller (packaging, 2026-11-06): pack asks the same question of every published workspace before
 * `npm pack` ships their `dist/`, and a helper the whole repo uses does not belong to one package.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Newest mtime among files under `dir` (recursive) whose name ends with one of `suffixes`. */
export function newest(dir, ...suffixes) {
  return Math.max(...readdirSync(dir, { recursive: true })
    .filter((f) => suffixes.some((s) => f.endsWith(s)))
    .map((f) => statSync(join(dir, f)).mtimeMs));
}

/**
 * Whether `packagesRoot/<pkg>/dist` is fresh enough to trust, for every `pkg` in `pkgs`, checked
 * PER PACKAGE and not as one `max` across all of them -- a fresh `gui` build would otherwise mask
 * a stale `canvas` one, since `gui`'s newer output would win the max over `canvas`'s newer source.
 * Returns the first problem found, as `{ why, forceHint }`, or `undefined` if every package's
 * `dist` is at least as new as its own `src`.
 *
 * `.cts`/`.cjs` ARE NAMED EXPLICITLY ON BOTH SIDES, and the first version of this check did not:
 * `'preload.cts'.endsWith('.ts')` is FALSE, so the source side skipped every preload entirely --
 * the one surviving route to a green run (or a green bundle) over a stale IPC bridge.
 *
 * `forceHint` IS SEPARATE FROM THE REMEDY'S BASE COMMAND, deliberately: `bundle.mjs`'s remedy is
 * `npm run build`, dist-mode harnesses' is also `npm run build`, but app-mode harnesses' is
 * `npm run build && npm run bundle:gui` -- three different base commands for the same underlying
 * problem, each caller's to choose. The hint itself -- `tsc --build --force packages/<pkg>` for a
 * content-preserving `touch`, e.g. right after `git checkout` -- is the same in all three, so it
 * is built once here and appended by the caller.
 */
export function distStaleness(packagesRoot, pkgs) {
  for (const pkg of pkgs) {
    const root = join(packagesRoot, pkg);
    if (!existsSync(join(root, 'dist'))) {
      return { why: `there is no packages/${pkg}/dist, so there is nothing built to run`, forceHint: '' };
    }
    if (newest(join(root, 'dist'), '.js', '.cjs') < newest(join(root, 'src'), '.ts', '.cts')) {
      return {
        why: `packages/${pkg}/dist is OLDER than packages/${pkg}/src, so this run would test stale code`,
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
 *
 * CORE'S COMPILED CODE PAGE TABLES ARE A BAKE INPUT TOO (15c): the bake now computes its donor
 * set from `@tn3270/core`'s `CODE_PAGES`, imported as a bare package specifier
 * (`import { CODE_PAGES } from '@tn3270/core';`), not a `../dist/...` line -- `bakeImports` below
 * only recognizes the latter, by design (it is reading the bake script for its OWN relative
 * compiled modules, and a package import resolves through `node_modules`, not a path this
 * function can read off the text). So `packages/core/dist/codepage.js` and every
 * `packages/core/dist/codepages/*.js` are listed here directly, rather than taught to
 * `bakeImports` as a second import shape for one case. A code page edited and recompiled (a new
 * CGCSGID, a fixed table entry) without a fresh canvas bake would otherwise leave the atlases'
 * `uni` map silently wrong.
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
  const coreDist = join(packagesRoot, 'core', 'dist');
  const coreCodepages = join(coreDist, 'codepages');
  const coreInputs = [
    'codepage.js',
    ...(existsSync(coreCodepages)
      ? readdirSync(coreCodepages).filter((f) => f.endsWith('.js')).sort().map((f) => `codepages/${f}`)
      : []),
  ];
  for (const rel of coreInputs) {
    const p = join(coreDist, ...rel.split('/'));
    if (existsSync(p) && statSync(p).mtimeMs > bakedAt) {
      return {
        why: `packages/core/dist/${rel} is NEWER than packages/canvas/${BAKE_STAMP}, so the baked atlases are stale`,
        forceHint: '',
      };
    }
  }
  return undefined;
}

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
