#!/usr/bin/env node
/**
 * `npm pack`s every published workspace into `artifacts/npm/`, for `install-smoke.mjs` and for a
 * manual first publish (`docs/releasing.md`).
 *
 *   node scripts/pack.mjs          (or: npm run pack:npm)
 *
 * NAMED `pack:npm` AT THE ROOT, NOT `pack`: `npm pack` is an npm builtin, and at the root it
 * silently packs the private workspace root into a tarball nobody wants. `npm run pack` and
 * `npm pack` differ by one word; `pack:npm` cannot be mistyped into the builtin.
 *
 * WHAT IT REFUSES, each BEFORE packing anything:
 *  - `packages/gui/app/BUNDLED` missing. `@tn3270/gui`'s `files` is `app`, `bin`, `README.md`, so
 *    without a bundle npm packs a gui with no app in it and reports success.
 *  - A tsc ORPHAN in any `dist/`: a compiled `.js` whose source is gone. `tsc --build` never deletes
 *    output for a removed source, and `files: ["dist"]` ships whatever is there. MEASURED
 *    2026-11-06 on the dev box: `web/dist/__t8sim.js`, `tui/dist/colors.js`,
 *    `tui/dist/transferRun.js` and `cli/dist/transfer.js` were all in the tarballs.
 *
 *  - A `dist/` OLDER THAN ITS OWN `src/`, in any published workspace: `distStaleness()` from
 *    `freshness.mjs`, the same check `bundle:gui` and the GUI harnesses use. FOUND BY REVIEW: edit
 *    a source file, skip `npm run build`, and npm packs yesterday's compiled code without a word.
 *    gui is checked too although it ships `app/`, because `app/` is built from `gui/dist`.
 *
 * AND AFTER PACKING, each tarball must contain `package/LICENSE`: npm takes a LICENSE only from the
 * package directory, so before the tracked copies (2026-11-08) all eight packed without one and
 * `npm pack` said nothing. Read from the tarball itself, the thing that gets published. canvas
 * and gui must ALSO carry every font atlas and `LICENSE-3270-font.txt` beside them (`dist/` and
 * `app/`): the fonts' notices require it in every copy, and before B3 no tarball had it
 * (`requiredEntries`).
 *
 * `artifacts/npm` IS DELETED FIRST, so a tarball from an earlier run can never be installed as if
 * it were this one's.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_ATLAS_FILES, FONT_LICENSE_FILE } from '@tn3270/canvas';
import { distStaleness } from './freshness.mjs';
import { readTar } from './tarball.mjs';
// MOVED to `workspaces.mjs`, dependency-free for `publish.mjs`; re-exported for `install-smoke.mjs`.
import { publishedPackages, tarballName } from './workspaces.mjs';
import { BundleError, bundleStaleness, verify } from '../packages/gui/scripts/bundleVerify.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const packagesDir = join(root, 'packages');
const out = join(root, 'artifacts', 'npm');
const win = process.platform === 'win32';

export { publishedPackages, tarballName };

function die(message) {
  process.stderr.write(`pack: ${message}\n`);
  process.exit(1);
}

/**
 * The entries a published tarball must hold, beyond what npm decides: `package/LICENSE` for all,
 * and for the two packages that ship the fonts' atlases, every atlas plus the fonts' license in
 * the directory they ship from (canvas `dist/`, gui `app/`). gui also needs `app/LICENSE`, the
 * copy of its own LICENSE that electron-builder's `app/`-only packages carry.
 */
export function requiredEntries(name) {
  const fonts = [...ALL_ATLAS_FILES, FONT_LICENSE_FILE];
  if (name === '@tn3270/canvas') return ['package/LICENSE', ...fonts.map((f) => `package/dist/${f}`)];
  if (name === '@tn3270/gui') return ['package/LICENSE', 'package/app/LICENSE', ...fonts.map((f) => `package/app/${f}`)];
  return ['package/LICENSE'];
}

/** Every entry path in a .tgz: `readTar`'s keys, in archive order. */
export function tarEntries(tgz) {
  return [...readTar(tgz).keys()];
}

/** Compiled suffix -> the source suffixes it can come from. LONGEST FIRST: `.d.ts` before `.ts`. */
const SOURCE_EXT = [
  ['.d.ts', ['.ts']], ['.js.map', ['.ts']], ['.js', ['.ts']],
  ['.d.cts', ['.cts']], ['.cjs.map', ['.cts']], ['.cjs', ['.cts']],
];

/** Compiled files under `dir/dist` with no source under `dir/src`. */
function orphans(dir) {
  const dist = join(packagesDir, dir, 'dist');
  const src = join(packagesDir, dir, 'src');
  if (!existsSync(dist) || !existsSync(src)) return [];
  const found = [];
  for (const f of readdirSync(dist, { recursive: true })) {
    const rule = SOURCE_EXT.find(([e]) => f.endsWith(e));
    if (rule === undefined) continue;
    const stem = f.slice(0, -rule[0].length);
    if (!rule[1].some((s) => existsSync(join(src, stem + s)))) found.push(`packages/${dir}/dist/${f}`);
  }
  return found;
}

function main() {
  const pkgs = publishedPackages();
  if (pkgs.length === 0) die('no published workspaces found under packages/');

  const gui = pkgs.find(({ m }) => m.name === '@tn3270/gui');
  if (gui !== undefined) {
    const appDir = join(packagesDir, gui.dir, 'app');
    if (!existsSync(join(appDir, 'BUNDLED'))) {
      die('packages/gui/app/BUNDLED is missing, so @tn3270/gui would pack with no app: '
        + 'run npm run build && npm run bundle:gui first');
    }
    // `BUNDLED` says a bundle finished, not that `app/` still matches what finished -- e.g. a file
    // deleted by hand afterwards. Re-run the same self-check `bundle.mjs` ran at bundle time, now,
    // right before packing, so a bundle that has since lost a file is refused here instead of
    // packed fine.
    try {
      verify(appDir);
    } catch (err) {
      if (err instanceof BundleError) die(`${err.message}: run npm run build && npm run bundle:gui`);
      throw err;
    }
    // A COMPLETE bundle of OLD code passes verify(). MEASURED 2026-11-06: `npm run build && npm
    // run pack:npm` with no `bundle:gui` between them packed a bundle older than gui/dist, and the
    // installed tn3270-gui then rejected a Chromium switch the current source strips.
    const bundleStale = bundleStaleness(join(root, 'packages'));
    if (bundleStale !== undefined) die(`${bundleStale.why}: run npm run build && npm run bundle:gui${bundleStale.forceHint}`);
  }
  // Only where `dist` is shipped: gui ships `app/`, which bundle.mjs builds from named entry points.
  const stale = pkgs.filter(({ m }) => m.files?.includes('dist')).flatMap(({ dir }) => orphans(dir));
  if (stale.length > 0) {
    die(`compiled output with no source would be shipped (delete it, or rm -rf the dist and rebuild):\n  `
      + stale.join('\n  '));
  }
  // Every published workspace has a `src`, and `distStaleness` also reports a MISSING `dist`.
  const stalePkg = distStaleness(packagesDir, pkgs.map(({ dir }) => dir));
  if (stalePkg !== undefined) die(`${stalePkg.why}: run npm run build${stalePkg.forceHint}`);

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  for (const { dir, m } of pkgs) {
    // `npm` is `npm.cmd` on Windows, which only a shell can run. The arguments are fixed and
    // contain no spaces, except `out`, which is quoted.
    const r = win
      ? spawnSync(`npm pack --pack-destination "${out}"`, { cwd: join(packagesDir, dir), shell: true, encoding: 'utf8' })
      : spawnSync('npm', ['pack', '--pack-destination', out], { cwd: join(packagesDir, dir), encoding: 'utf8' });
    if (r.error !== undefined || r.status !== 0) {
      die(`npm pack failed in packages/${dir} (${r.error?.message ?? `exit ${r.status}`}):\n${r.stderr}`);
    }
    const name = tarballName(m);
    if (!existsSync(join(out, name))) die(`npm pack in packages/${dir} succeeded but wrote no ${name}`);
    const entries = tarEntries(join(out, name));
    if (!entries.includes('package/LICENSE')) {
      die(`${name} has no package/LICENSE: copy the root LICENSE into packages/${dir}/`);
    }
    const missing = requiredEntries(m.name).filter((e) => !entries.includes(e));
    if (missing.length > 0) {
      die(`${name} is missing ${missing.join(', ')}: run npm run build (the canvas bake writes them) `
        + 'and npm run bundle:gui');
    }
    process.stdout.write(`${name}\n`);
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
