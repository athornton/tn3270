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
 *    and the drawing stay in the old cell size. Each of the first four cases fails on it.
 * Both were run as controls when this harness was written (see docs/live-testing.md, B3's
 * font-ladder entry, written by Task 14).
 *
 * ## APL AFTER A SWITCH
 *
 * The fourth case replays `synthetic-apl-glyphs.trace` (APL behind Graphic Escapes) and switches to
 * 3270gt24, which has no APL: its alpha, rho and the rest are the bake's stretched fill from 3270,
 * and a GE cell reaches them only by drawing at page 1 (`drawlist.ts` `glyphFor`, B3 Task 10b;
 * x3270/screen.c:1442-1446). The shot must equal shot.mjs's `synthetic-apl-font-3270gt24`, so the
 * filled atlas reaches the screen after a switch as well as at startup. With 10b's page-1 branch
 * deleted, only this case fails (measured as a control when this was written).
 *
 * ## A MESSAGE UP REFUSES THE VIEW COMMANDS (spec item 10)
 *
 * The last case raises Save Changed Options' notice (written to the launch's throwaway userData),
 * then clicks Bigger, a Font radio and Snap: each prints `view-refused: a message is shown` and no
 * `view:` line, and the Font radio reads back unchecked with the check on the font still drawn.
 * Before the save it checks what only Electron shows: Snap keeps the font View -> Font chose,
 * About's Font line names it, and preferences.json gets it as `efont`. Controls, run when the case
 * was written (2026-12-01), as `docs/live-testing.md` records them: `applyView`'s `if (messageUp)`
 * branch deleted, Save given `args.efont ?? DEFAULT_FONT` for `chosenFont`, About given
 * `aboutFont(args.efont ?? DEFAULT_FONT)`, and Snap given `DEFAULT_FONT` for the font drawn each
 * fail this case and only this case. A
 * resize by hand while the message is up is NOT driven: the keys seam has no resize step.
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
// The same normalized paths goldens.mjs builds, so `golden.trace !== kase.trace` compares strings.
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
    // The tint cache and the fresh frame, seen: drawn in 3270 first (every color's tint built from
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
  {
    // SPEC ITEM 10, THE REFUSAL RULE: while a message is shown, all five View commands are refused,
    // so the message stays up. The cheapest real message under replay is Save Changed Options' own
    // notice (`saved N settings to ...`), which goes through `fail` like any error and is written to
    // this launch's throwaway userData. Before it, the wiring the unit tests cannot see: Snap keeps
    // the font a View -> Font chose, About names that font, and Save writes it as `efont`.
    //
    // NOT HERE: a resize by hand while the message is up (the renderer now repaints the message,
    // not the screen). The keys seam has no window-resize step, and `TN3270_GUI_SIZE` applies only
    // with `TN3270_GUI_URL`, so nothing in this harness can drag the window.
    name: 'a message up refuses Bigger, Font and Snap; Snap, About and Save follow the chosen font',
    trace: ISPF,
    keys: [
      'menu:font:3270-20', 'menu:view-snap', 'menu:about', 'menu:save-options',
      'menu:view-bigger', 'menu:font:3270gt16', 'menu:view-snap',
    ].join(','),
    transcript: [
      'view: font=3270-20 scale=1 content=800x500',
      'keys: clicked menu font:3270-20 checked=true',
      'view: font=3270-20 scale=1 content=800x500',      // Snap: the font stays, at the scale drawn
      'keys: clicked menu view-snap',
      'keys: clicked menu about',
      /^prefs: saved \d+ settings? to \S+preferences\.json$/,   // the notice: a message is now up
      'keys: clicked menu save-options',
      'view-refused: a message is shown',                // no view: line, the window does not move
      'keys: clicked menu view-bigger',
      'view-refused: a message is shown',
      // Electron checked the clicked radio; the refusal put the check back on the font still drawn.
      'keys: clicked menu font:3270gt16 checked=false (font:3270-20 checked)',
      'view-refused: a message is shown',
      'keys: clicked menu view-snap',
    ],
    // About's Font line, read back from the About window's own DOM (aboutFont: label, name).
    stdout: [/^ {2}Font: .+, 3270-20 \(built in\)$/m],
    // What Save wrote: the font the menu chose, not the command line's (it named none).
    prefs: { efont: '3270-20' },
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
      TN3270_GUI_SIZE: '', TN3270_GUI_CONNECT: '', TN3270_GUI_CLICK: '', TN3270_GUI_MIDDLE: '',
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
  // READ BEFORE THE DIRECTORY GOES: what Save Changed Options wrote, if anything.
  const prefsFile = join(userData, 'preferences.json');
  const prefs = existsSync(prefsFile) ? readFileSync(prefsFile, 'utf8') : undefined;
  rmSync(userData, { recursive: true, force: true });
  return { ...run, finished, groupGone, shot, shotDir, prefs };
}

/**
 * The first line where the transcript differs, or undefined when it is exactly as wanted. A wanted
 * line is a string (equal) or a RegExp (matched), for a line that carries a temporary path.
 */
function firstMismatch(want, got) {
  const same = (w, g) => (w instanceof RegExp ? g !== undefined && w.test(g) : w === g);
  for (let i = 0; i < Math.max(want.length, got.length); i++) {
    if (!same(want[i], got[i])) {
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
  // `view-refused:` and `prefs:` too, so a refusal or a save no case expects fails it.
  const got = lines.filter((l) => /^(view|view-refused|keys|prefs): /.test(l));
  const mismatch = firstMismatch([...kase.transcript, `keys: sent ${kase.keys.split(',').length} steps`], got);
  if (mismatch !== undefined) problems.push(mismatch);
  for (const re of kase.stdout ?? []) {
    if (!re.test(r.stdout)) problems.push(`no stdout line matches ${re}`);
  }
  if (kase.prefs !== undefined) {
    let saved;
    try {
      saved = r.prefs === undefined ? undefined : JSON.parse(r.prefs);
    } catch (err) {
      problems.push(`preferences.json is not JSON: ${err.message}`);
    }
    if (r.prefs === undefined) problems.push('nothing wrote preferences.json in the userData');
    for (const [k, v] of Object.entries(kase.prefs)) {
      if (saved !== undefined && saved[k] !== v) {
        problems.push(`preferences.json has ${k}=${JSON.stringify(saved[k])}, wanted ${JSON.stringify(v)}`);
      }
    }
  }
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
  for (const l of r.stdout.split('\n').filter((s) => /^[a-z-]+: /.test(s))) console.log(l);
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
