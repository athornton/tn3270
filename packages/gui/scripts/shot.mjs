/**
 * Screenshot goldens for the GUI, under Xvfb.
 *
 * ## WHY THE GOLDENS COME FROM A REPLAYED TRACE AND NEVER FROM A LOGON
 *
 * Goldens live in git forever. A capture of a live session can contain a typed PASSWORD --
 * `docs/live-testing.md` already warns that traces carry passwords in EBCDIC, and a picture
 * is no different. It also cannot be reproducible if the host paints a clock, which TK5's
 * VTAM logon panel does: that exact trap produced a false "DIFFERS" on the stage 2b
 * comparison. `synthetic-ispf-like.trace` has neither problem and is identical every run.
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
 *     node packages/gui/scripts/shot.mjs [--update]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, copyFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { electron, guiEnv, guiMain, guiMainLabel, staleness } from './xvfb.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const goldenDir = join(here, '..', 'test', 'golden');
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

const CASES = [
  {
    name: 'synthetic-ispf',
    trace: join(repo, 'packages', 'fixtures', 'traces', 'synthetic-ispf-like.trace'),
    // Not a real host: the trace is replayed, so nothing is dialled. A parseable target is
    // still required because the host argument is mandatory in every front end.
    host: '127.0.0.1:1',
    // no extraArgv: draws the readable 'default' scheme
  },
  {
    name: 'synthetic-ispf-green',
    trace: join(repo, 'packages', 'fixtures', 'traces', 'synthetic-ispf-like.trace'),
    host: '127.0.0.1:3270',
    extraArgv: ['-scheme', 'green'],
  },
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

const update = process.argv.includes('--update');

function run(kase) {
  const shot = join('/tmp', `tn3270-shot-${kase.name}.png`);
  // DELETED FIRST, because the caller's pass condition asks whether a capture EXISTS: this path is
  // stable across runs, so a run that captured nothing at all would otherwise be compared against
  // the file the LAST run left here -- and would pass. `browser-shot.mjs` clears its own for the
  // same reason.
  rmSync(shot, { force: true });
  rmSync(`${shot}.sha256`, { force: true });
  const result = spawnSync(electron, [main, ...ARGV, ...(kase.extraArgv ?? []), kase.host], {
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
      // A case may ASK for keys -- the keypad case asks for Ctrl+K, because that chord is the
      // only way to show the keypad it exists to photograph -- but `?? ''` keeps the default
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
}

let failed = 0;
mkdirSync(goldenDir, { recursive: true });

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
  // And a golden that is uniformly black would match itself forever. ~3 KB is the observed
  // size of a real screen; a blank 800x600 compresses to well under 1 KB.
  if (statSync(shot).size < 1500) {
    console.log(`FAIL     ${kase.name}: the capture looks blank (${statSync(shot).size} bytes)`);
    failed++;
    continue;
  }

  const goldenPng = join(goldenDir, `${kase.name}.png`);
  const goldenHash = join(goldenDir, `${kase.name}.sha256`);
  const got = readFileSync(hash, 'utf8').trim();

  if (update || !existsSync(goldenHash)) {
    copyFileSync(shot, goldenPng);
    copyFileSync(hash, goldenHash);
    console.log(`updated  ${kase.name} (${got.slice(0, 12)})`);
    continue;
  }

  const want = readFileSync(goldenHash, 'utf8').trim();
  if (got === want) {
    console.log(`ok       ${kase.name}`);
  } else {
    failed++;
    console.log(`FAIL     ${kase.name}: pixels differ`);
    console.log(`         golden ${want.slice(0, 16)}`);
    console.log(`         actual ${got.slice(0, 16)}`);
    console.log(`         look at ${shot} beside ${goldenPng}`);
  }
}

console.log(`\n${CASES.length - failed}/${CASES.length} goldens matched`);
process.exit(failed > 0 ? 1 : 0);
