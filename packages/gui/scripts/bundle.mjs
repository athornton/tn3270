/**
 * Bundles the GUI into `packages/gui/app/`: a directory that runs under Electron with NO
 * `node_modules`. It is the single input to the npm package (`files: ["app", ...]`) and to
 * electron-builder, so both ship the same bytes.
 *
 *     npm run build && npm run bundle:gui
 *
 * ## WHAT GOES IN
 *
 *  - `dist/main.js` -> `app/main.js`: ESM, platform node, `electron` external. Inlines core,
 *    frontend, canvas and node-files, which have no third-party runtime dependencies at all.
 *  - every `dist/*.cjs` preload -> `app/<same>.cjs`: CommonJS, because an ESM preload cannot load
 *    (`src/preload.cts` has the measurement).
 *  - each document's `<script src>` module -> `app/<basename>`: ESM, platform browser,
 *    SELF-CONTAINED, so the shipped HTML needs no import map and reaches nothing outside `app/`.
 *  - the window icon (`resources/icon.png` -> `app/icon.png`).
 *  - the documents themselves, `ui.css`, every font's atlas (`ALL_ATLAS_FILES`) and the fonts'
 *    license (`FONT_LICENSE_FILE`), from canvas's own `assetDir()` -- the package that owns them
 *    answers where they are. The license must travel with the atlases (see `assets.ts`).
 *  - `packages/gui/LICENSE` -> `app/LICENSE`: the x3270 notices for the inlined core and frontend
 *    code. electron-builder packages only `app/`, so this is the desktop artifacts' only copy.
 *  - `package.json` (Electron reads `main`, `type` and `name`) and the `BUNDLED` marker that
 *    `src/appRoot.ts` looks for. The marker is what makes `main.js` read flat paths; without it the
 *    bundle would look for `../index.html` and show a blank window.
 *
 * ## IT BUNDLES `dist/`, NOT `src/`, SO `npm run build` MUST RUN FIRST
 *
 * Every entry is the COMPILED JavaScript the unbundled build already runs -- `dist/main.js`,
 * `dist/*.cjs`, and whatever each document's `<script src>` names (`../canvas/dist/renderer.js`,
 * `./dist/keypadBoot.js`, ...). That is deliberate: the bundle is then a re-packaging of exactly
 * the code the Xvfb harnesses and the goldens were measured against, typechecked by `tsc` rather
 * than by esbuild's type-stripping (which checks nothing). The price is that a stale or missing
 * `dist/` bundles stale code; the missing case is refused below by name, the stale case is the
 * reason the root script order is `build` then `bundle:gui`.
 *
 * ## THE IMPORT MAPS ARE THE RESOLVER, NOT A THING TO DELETE AND FORGET
 *
 * The page modules say bare specifiers -- `@tn3270/canvas`, `@tn3270/frontend`, deep
 * `@tn3270/canvas/dist/forwardKeys.js` -- and each document's import map decides what they mean
 * IN THAT DOCUMENT. The same bare `@tn3270/frontend` is `keypadView.js` in `keypad.html`, and Node
 * resolution would make it the package BARREL, which reaches `tls.js` and `node:tls` and cannot
 * run in a renderer at all. So letting esbuild resolve bare specifiers its own way would bundle a
 * DIFFERENT graph from the one the unbundled window loads, and the difference would show up as a
 * blank window or, worse, a working one that ships the TLS stack to a renderer.
 *
 * Instead each page is built with a resolver plugin that reads THAT DOCUMENT'S map, resolves each
 * address against the document's location (a map address is relative to the document's base URL,
 * which `keypad.html`'s own comment records), and REFUSES any bare specifier the map does not
 * answer -- the same rule a browser applies, made loud. The map is then stripped from the shipped
 * copy, because nothing left in it is bare.
 *
 * ## IT CHECKS ITS OWN OUTPUT, EVERY RUN
 *
 * `uiAssets.test.ts` checks the unbundled documents; nothing ran against `app/` until now, and a
 * missed reference here is a blank window in the one artifact users get. So after writing, this
 * script REFUSES (exit 1) if any shipped document still has an import map, any `src`/`href` that
 * climbs out with `../`, is absolute or remote, or names a file `app/` lacks -- and if any
 * `layout.document(...)`/`layout.preload(...)` that `src/main.ts` asks for is missing from `app/`.
 * An always-run check beats a test that skips whenever the bundle is absent, which in the plain
 * suite is always.
 *
 * ## ADDING A PAGE
 *
 * Add its document to `DOCUMENTS`. Its scripts, its map and its stylesheet are read out of the
 * document itself; there is no second list to keep in step.
 */
import { build } from 'esbuild';
import {
  copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetDir, ALL_ATLAS_FILES, FONT_LICENSE_FILE } from '@tn3270/canvas';
import { distStaleness } from '../../../scripts/freshness.mjs';
import { BundleError, DOCUMENTS, ICON_SOURCE, verify } from './bundleVerify.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const gui = join(here, '..');
const dist = join(gui, 'dist');
const out = join(gui, 'app');
const packagesRoot = join(gui, '..');

/**
 * EVERY PACKAGE THIS BUNDLE READS FROM `dist/` -- inlined into `app/main.js` (core, frontend,
 * canvas, node-files) or compiled directly (gui itself). Kept identical to `xvfb.mjs`'s
 * `BUNDLE_PACKAGES` list on purpose: the two are answering the same question (is every package
 * this bundle depends on built from its OWN current source?) at two different moments, bundle
 * time here and harness-run time there, and a list that drifted between them would let one
 * half trust what the other refuses.
 */
const BUNDLE_PACKAGES = ['core', 'frontend', 'canvas', 'node-files', 'gui'];

/**
 * esbuild targets, MEASURED from the pinned Electron 44.10.2 (`ELECTRON_RUN_AS_NODE=1 electron -e
 * 'console.log(process.versions)'`, 2026-11-06): Chrome 152.0.7977.169, Node 24.22.2. They only
 * bound which syntax esbuild may leave alone -- `dist/` is already ES2023, below both -- so they
 * need revisiting on an Electron upgrade only if the TS target rises past them.
 */
const BROWSER_TARGET = 'chrome152';
const NODE_TARGET = 'node24';

function need(path, what) {
  if (!existsSync(path)) throw new BundleError(`${what} is missing (${path}): run npm run build first`);
}

/**
 * The single `<script type="importmap">` block of a document, as `{ specifier: absolutePath }`,
 * plus the block's text so it can be stripped. A document with none gets an empty map, which then
 * refuses every bare specifier -- `index.html` is that case: the renderer imports only relatives.
 */
function importMap(doc, html) {
  const blocks = [...html.matchAll(/<script\s+type="importmap"\s*>([\s\S]*?)<\/script>\s*/g)];
  if (blocks.length > 1) throw new BundleError(`${doc} has ${blocks.length} import maps; a browser uses one`);
  if (blocks.length === 0) return { map: {}, block: undefined };
  const { imports = {}, ...rest } = JSON.parse(blocks[0][1]);
  if (Object.keys(rest).length > 0) {
    // `scopes` would change resolution per importer, and this resolver does not model it.
    throw new BundleError(`${doc}'s import map has ${Object.keys(rest).join(', ')}; only "imports" is supported`);
  }
  const map = {};
  for (const [spec, addr] of Object.entries(imports)) {
    if (spec.endsWith('/')) throw new BundleError(`${doc}: prefix mapping ${spec} is not supported`);
    map[spec] = resolve(gui, addr);
    need(map[spec], `${doc}'s import map entry ${spec}`);
  }
  return { map, block: blocks[0][0] };
}

/**
 * THE VERSION AS A LITERAL in the main-process bundle. `frontend/src/identity.ts` reads it with
 * `createRequire(import.meta.url)('../package.json')`, which is right for `dist/` and WRONG once
 * esbuild has inlined it: `import.meta.url` is then `app/main.js`'s, so it resolves `app/../package.json`.
 * In the checkout that is packages/gui/package.json (same version, so every local run passed); in a
 * package it is outside `app.asar`, and every installer died at startup with "Cannot find module
 * '../package.json'" -- a modal error dialog on macOS and Windows, so their CI runs just hung -- from
 * the 15b A merge (2d71193, 2026-11-24) until 2026-11-30, unread. The line is matched exactly and a
 * miss REFUSES the bundle, so a rewrite of identity.ts cannot silently bring the require back.
 */
const IDENTITY_REQUIRE = "const pkg = createRequire(import.meta.url)('../package.json');";
function inlineVersion(version) {
  return {
    name: 'inline-version',
    setup(b) {
      b.onLoad({ filter: /[\\/]frontend[\\/]dist[\\/]identity\.js$/ }, (args) => {
        const src = readFileSync(args.path, 'utf8');
        if (!src.includes(IDENTITY_REQUIRE)) {
          throw new BundleError(`${args.path} no longer has ${JSON.stringify(IDENTITY_REQUIRE)}: update inlineVersion in bundle.mjs`);
        }
        return { contents: src.replace(IDENTITY_REQUIRE, `const pkg = ${JSON.stringify({ version })};`), loader: 'js' };
      });
    },
  };
}

/** An esbuild plugin that resolves bare specifiers through ONE document's import map, and only it. */
function importMapPlugin(doc, map) {
  return {
    name: `importmap:${doc}`,
    setup(b) {
      // Bare = not relative, not absolute. Exact-match keys, as a browser does without a trailing `/`.
      b.onResolve({ filter: /^[^./]/ }, (args) => {
        if (isAbsolute(args.path)) return undefined;
        const target = map[args.path];
        if (target !== undefined) return { path: target };
        return {
          errors: [{
            text: `${doc}: bare specifier ${JSON.stringify(args.path)} (from ${relative(gui, args.importer)}) ` +
              'is not in the document\'s import map; the unbundled window could not load it either',
          }],
        };
      });
    },
  };
}

/**
 * Strips HTML comments, FIRST, before anything is extracted. Two reasons: the source documents'
 * commentary describes the UNBUNDLED import maps and would be false in `app/`; and a commented-out
 * `<script src>` or `<link href>` must be neither bundled nor refused -- a browser ignores it, so
 * this must too, or the bundle would ship (or fail on) code the unbundled window never loads.
 */
const stripComments = (html) => html.replace(/<!--[\s\S]*?-->\s*/g, '');

async function main() {
  need(join(dist, 'main.js'), 'packages/gui/dist/main.js');

  /*
    REFUSE A STALE dist/ BEFORE WRITING ANYTHING, not just a MISSING one. `need()` above only
    catches `dist/main.js` being absent; it says nothing about whether that file -- or any other
    package's `dist` this bundle reads from -- is OLDER than its own `src`. FOUND BY REVIEW: edit
    a file under `packages/gui/src` and run `npm run bundle:gui` alone, skipping `npm run build`.
    Nothing here failed, and `app/` was quietly built from yesterday's compiled code; the
    HARNESS side only compared `BUNDLED`'s mtime against `src`, which this exact edit also left
    looking fine (BUNDLED is written after the edit). `distStaleness()` is the same per-package
    "dist at least as new as its own src" check the dist-mode harnesses already use, run here over
    `BUNDLE_PACKAGES` -- so an edit in ANY package this bundle pulls from is refused, not just gui.
  */
  const problem = distStaleness(packagesRoot, BUNDLE_PACKAGES);
  if (problem !== undefined) throw new BundleError(`${problem.why}: run npm run build${problem.forceHint}`);

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  // --- main process
  await build({
    entryPoints: [join(dist, 'main.js')],
    outfile: join(out, 'main.js'),
    bundle: true, platform: 'node', format: 'esm', target: NODE_TARGET,
    external: ['electron'],
    sourcemap: true, logLevel: 'warning',
    plugins: [inlineVersion(JSON.parse(readFileSync(join(packagesRoot, 'frontend', 'package.json'), 'utf8')).version)],
  });

  // --- preloads: whatever tsc compiled to `.cjs`, so a new preload cannot be forgotten here.
  const preloads = readdirSync(dist).filter((f) => f.endsWith('.cjs'));
  if (preloads.length === 0) throw new BundleError('no dist/*.cjs preloads: run npm run build first');
  for (const p of preloads) {
    await build({
      entryPoints: [join(dist, p)], outfile: join(out, p),
      bundle: true, platform: 'node', format: 'cjs', target: NODE_TARGET,
      external: ['electron'], sourcemap: true, logLevel: 'warning',
    });
  }

  // --- documents, their page modules and their stylesheets
  /*
    FLAT MEANS ONE NAMESPACE: every page module and stylesheet lands at `app/<basename>`, so two
    DIFFERENT sources with one basename would silently overwrite each other and one window would
    load the other's code. Refused instead. The same source named by two documents (`ui.css`, three
    times today) is the normal case and is written once.
  */
  const claimed = new Map();
  const claim = (name, source) => {
    const prior = claimed.get(name);
    if (prior !== undefined && prior !== source) {
      throw new BundleError(`app/${name} would be written from both ${prior} and ${source}`);
    }
    const fresh = prior === undefined;
    claimed.set(name, source);
    return fresh;
  };
  for (const doc of DOCUMENTS) {
    const docPath = join(gui, doc);
    need(docPath, doc);
    let html = stripComments(readFileSync(docPath, 'utf8'));
    const { map, block } = importMap(doc, html);
    if (block !== undefined) html = html.replace(block, '');

    const scripts = [...html.matchAll(/<script\b[^>]*\ssrc="([^"]+)"[^>]*>/g)].map((m) => m[1]);
    if (scripts.length === 0) throw new BundleError(`${doc} has no <script src>; nothing to bundle`);
    for (const src of scripts) {
      const entry = resolve(gui, src);
      need(entry, `${doc}'s <script src="${src}">`);
      const name = basename(entry);
      // Claimed PER DOCUMENT: a page module is resolved through ITS document's import map, so one
      // module shared by two documents could mean two different graphs -- refused as a collision
      // rather than silently built with whichever map came first.
      if (claim(name, `${entry} (for ${doc})`)) await build({
        entryPoints: [entry], outfile: join(out, name),
        bundle: true, platform: 'browser', format: 'esm', target: BROWSER_TARGET,
        plugins: [importMapPlugin(doc, map)], sourcemap: true, logLevel: 'warning',
      });
      const written = `src="${src}"`;
      if (!html.includes(written)) throw new BundleError(`${doc}: could not find ${written} to rewrite`);
      html = html.replace(written, `src="./${name}"`);
    }

    // Stylesheets and any other non-script reference: copied flat, by basename.
    for (const m of html.matchAll(/<link\b[^>]*\shref="([^"]+)"[^>]*>/g)) {
      const href = m[1];
      const file = resolve(gui, href);
      need(file, `${doc}'s <link href="${href}">`);
      if (claim(basename(file), file)) copyFileSync(file, join(out, basename(file)));
      html = html.replace(`href="${href}"`, `href="./${basename(file)}"`);
    }

    html = html.replace(/^<!DOCTYPE html>\n/,
      `<!DOCTYPE html>\n<!-- Generated by packages/gui/scripts/bundle.mjs from packages/gui/${doc}; edit that. -->\n`);
    writeFileSync(join(out, doc), html);
  }

  // --- every font's atlas and the fonts' license, from the package that bakes them, named by
  // the constants `readAtlas` reads with
  for (const f of [...ALL_ATLAS_FILES, FONT_LICENSE_FILE]) {
    need(join(assetDir(), f), `@tn3270/canvas ${f}`);
    copyFileSync(join(assetDir(), f), join(out, f));
  }

  // --- this package's LICENSE, whose x3270 notices cover the code the bundle inlines from core and
  // frontend. The desktop packages ship only app/, so without this copy they would carry none.
  need(join(gui, 'LICENSE'), 'packages/gui/LICENSE');
  copyFileSync(join(gui, 'LICENSE'), join(out, 'LICENSE'));

  // --- the window icon, flat beside main.js where `layout.icon` looks for it in a bundle
  need(join(gui, ICON_SOURCE), `packages/gui/${ICON_SOURCE}`);
  copyFileSync(join(gui, ICON_SOURCE), join(out, basename(ICON_SOURCE)));

  /*
    `name` IS THE GUI MANIFEST'S, AND THAT DECIDES `app.getName()` AND THE userData DIRECTORY.
    MEASURED 2026-11-06 with a probe calling `app.getName()`/`app.getPath('userData')`:
      - `electron packages/gui/dist/main.js` (every harness, a FILE path): `Electron`, ~/.config/Electron
      - `electron <dir>` whose package.json says `@tn3270/gui`: `@tn3270/gui`, ~/.config/@tn3270/gui
      - the same with `productName: "tn3270"`: `tn3270`, ~/.config/tn3270 (productName wins)
    So the unbundled value cannot be matched and should not be: it is Electron's default, shared by
    every Electron app launched that way. No `productName` here; the user-visible app name is the
    electron-builder configuration's decision, which can set it on this file.
  */
  const manifest = JSON.parse(readFileSync(join(gui, 'package.json'), 'utf8'));
  writeFileSync(join(out, 'package.json'), `${JSON.stringify({
    name: manifest.name, version: manifest.version, description: manifest.description,
    license: manifest.license, author: manifest.author, type: 'module', main: 'main.js',
  }, null, 2)}\n`);
  /*
    THE MARKER IS WRITTEN LAST, AFTER `verify()` PASSES. It is what makes `main.js` trust this
    directory's flat layout, and `bundleAssets.test.ts` takes its presence to mean "a bundle
    exists" -- so a marker beside a bundle that failed its own check would make an incomplete
    `app/` look finished to both. The catch below also removes `app/` on any failure, so a
    refused run leaves nothing behind that could be launched or packaged by mistake.
  */
  verify(out);
  writeFileSync(join(out, 'BUNDLED'),
    'Marker read by src/appRoot.ts: this directory is the flat esbuild layout. Contents unused.\n');
}

try {
  await main();
  const files = readdirSync(out).sort();
  console.log(`bundled ${files.length} files into ${relative(process.cwd(), out) || out}`);
} catch (err) {
  // esbuild has already printed its own errors, with source excerpts; a stack trace under them
  // adds nothing. Ours name their fix.
  if (err instanceof BundleError) console.error(`bundle.mjs: ${err.message}`);
  else if (Array.isArray(err?.errors)) console.error(`bundle.mjs: esbuild failed with ${err.errors.length} error(s), above`);
  else console.error(err);
  rmSync(out, { recursive: true, force: true });
  process.exit(1);
}
