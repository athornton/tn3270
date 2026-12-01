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
// A 3279, COLOR, model: every golden is a color drawing. Since 15b B2 Part 1 (2026-11-25) a 3278
// model draws mono, as x3270's does, and with 3278-2-E here the two goldens of that day both failed
// from then on -- in CI too, where nobody read the run. With 3279-2-E they matched byte for byte:
// nothing drawn changed. The other ten (B3's fonts and APL) were taken with this argv.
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
