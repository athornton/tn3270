#!/usr/bin/env node
/**
 * File -> Print Screen and Save Screen Contents (once, and continuously), under Xvfb, against a
 * fake host that replaces its own screen, and against a replayed trace: does Print Screen capture
 * the real page, does Save Screen Contents write the right format for the chosen name, write the
 * CURRENT screen and not a stale one, and does a continuous save survive the host swapping the
 * screen out from under it -- by an Erase/Write and by a plain Write?
 *
 * ## WHAT THIS COVERS THAT NOTHING ELSE CAN
 *
 * `screenSave.ts`'s `ScreenSaver` and `printScreen` are unit-tested against a fake `source`, a
 * fake `chooseFile` and a fake `print` (see their own test files) -- but nothing there drives
 * main.ts's own wiring: the real `Menu` item (`menu.ts`'s `save-screen`, `save-screen-trace`,
 * `print-screen`), `installMenu`'s `onSaveScreen`/`onSaveScreenTrace`/`onPrintScreen` handlers, the
 * real `Session`'s `onScreenLost`, and `printHtml`'s seam (`TN3270_GUI_PRINT_CAPTURE`). This
 * harness is the one place that chain is proven end to end, against a real fake host, a real
 * replayed trace, and a real Electron window.
 *
 * ## HOW
 *
 * `startHost` reaches 3270 mode and paints `HOST_SCREEN` (`HELLO TN3270`, protected, and an
 * unprotected field at row 2 column 1 with the IC). The keys seam's `wait:` steps hold every
 * host-backed case until the text named has painted (checked below against the stdout line each
 * produces, not merely the first), and `menu:ID` clicks the real application menu item -- the one
 * way a harness can reach `File -> Save Screen Contents...`, `...Continuously...` and `...Print
 * Screen...` (`main.ts`'s menu-step handling, around its `Step` union). `TN3270_GUI_SCREEN_PATH`
 * and `TN3270_GUI_PRINT_CAPTURE` substitute for the OS save dialog and the real print, the same way
 * `TN3270_GUI_TRANSFER_PATH` substitutes for the transfer window's: a modal nobody can click would
 * hang, not fail. The `replay-golden` case is the spec's other half (*Testing*: "over a replay and
 * a fake host"): `TN3270_GUI_REPLAY` paints `vm370-logon-logoff.trace` synchronously at startup, no
 * `wait:` needed, and `menu:save-screen` is compared byte for byte with
 * `packages/fixtures/print/vm370-logon-logoff.txt`, the Task 10 golden for the same trace.
 *
 * ## THE MODEL
 *
 * `-model 3278-2-E`, the same model `paste.mjs` and `seam-errors.mjs` already use: monochrome
 * green. `screenToHtml`'s HTML gets a `color:` on every `<span>` regardless of model (the design
 * spec: a 3278 renders green, a 3279 in color) -- so the "at least one `color:#`" check below holds
 * on either, and is not a model discriminator, only a sanity check that CSS was written at all.
 *
 * ## PRINT BACKGROUNDS, NOT EXERCISED HERE
 *
 * `printHtml` in seam mode (`SEAM.printCapture !== ''`) writes the HTML this harness checks and
 * returns -- it never builds the hidden `BrowserWindow`, never calls `loadURL`, and never reaches
 * `webContents.print()` or its `printBackground: true` option. Electron cannot print under Xvfb
 * with nobody to answer the system dialog, so the real print path (reverse video surviving onto
 * the page, the OS dialog, a cancel) is unwitnessed by this harness and by every other one here.
 *
 * ## THE CHORD CASE, AND A CONTROL
 *
 * `Ctrl+Shift+P` is unbound in `canvas/src/keys.ts` -- the page claims nothing for it -- so
 * reaching `File -> Print Screen...` this way exercises `Menu`'s own accelerator matching, not any
 * renderer code: the case checks for exactly one `print: captured` line and for NO `keys: clicked
 * menu` line, so a seam that fell back to clicking the item itself could not pass it by accident.
 * `paste.mjs`'s last two cases already measured (2026-12-27) that a chord the page does not claim,
 * delivered by `sendInputEvent` to the terminal window's `webContents` exactly as `main.ts`'s keys
 * seam delivers a bare chord step, reaches Electron's menu accelerator on Linux. This case is the
 * same mechanism for `print-screen`'s accelerator (`menu.ts`'s `printAccelerator`, `Ctrl+Shift+P`
 * off darwin) -- not a new one. A CONTROL was run by hand (not here, since it edits a source file):
 * `printAccelerator`'s non-darwin branch changed to return `'Ctrl+Shift+F12'`, rebuilt, and the
 * chord case failed (no `print: captured` at all) -- see the commit message for the exact run.
 * Restored and rebuilt immediately after.
 *
 * ## THE CONTINUOUS CASES ARE THE ONES THAT MATTER, AND THERE ARE TWO LOSS PATHS TO PROVE
 *
 * A continuous save proves three things a single save cannot:
 * - the screen the host REPLACED was recorded, with what was typed into it;
 * - the screen showing when the save STOPPED was recorded;
 * - nothing was recorded for the keystroke itself (the host's reply, not the client's AID record,
 *   is what changes the screen `ScreenTraceWriter` sees next).
 *
 * `Screen` has TWO ways to notice a loss (`screen.ts`): `clear(true)`, called by an Erase/Write
 * (and EWA, and Clear) before it blanks the WHOLE buffer, and `checkLoss`, called by `setChar` for
 * a plain Write that overwrites an already non-blank cell WITHOUT erasing first. The
 * `continuous-erase` case below drives the first path (the host answers with a second
 * Erase/Write, `TRACE_SCREEN_2`); `continuous-write` drives the second (the host answers with a
 * plain Write, `TRACE_WRITE_2`, that overwrites `HELLO` with `WRITE` in place and never touches
 * row 2's typed field). A fix or a mutation that only reaches one path can pass the other case
 * while failing the one it does not cover, which is why both are here.
 *
 * MUTATIONS TO PROVE IT, measured when this was written (see the commit message for the exact
 * run): making `Screen.clear` ignore its `snap` argument -- no loss ever fires from `clear` --
 * fails `continuous-erase` alone, with the trace holding ONE screen, `SCREEN TWO` (the screen
 * showing when the save was stopped; the replaced screen was never recorded because nothing
 * fired `onLoss` when the host's second Erase/Write ran). It leaves `continuous-write` passing,
 * since that case's loss record comes from `checkLoss`, untouched by this mutation. Making
 * `checkLoss` never fire has the mirror effect: it fails `continuous-write` alone (one screen,
 * `WRITE TN3270`) and leaves `continuous-erase` passing. Neither mutation touches the `once-*`,
 * `print-*` or `replay-golden` cases, which never go through `onScreenLost` at all.
 *
 *     node packages/gui/scripts/print.mjs
 *     TN3270_GUI_MAIN=app node packages/gui/scripts/print.mjs
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startHost, TRACE_SCREEN_2, TRACE_WRITE_2 } from '../../../scripts/smoke-lib.mjs';
import { electron, ensureDisplay, guiEnv, guiMain, guiMainLabel, staleness } from './xvfb.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const main = guiMain();
console.log(`entry: ${guiMainLabel()}`);

/** `paste.mjs`'s staleness check, for its own reason: nothing here builds dist/ or app/. */
{
  const problem = staleness(main, ['gui', 'canvas']);
  if (problem !== undefined) {
    console.log(`FAIL ${problem.why}`);
    console.log(`     ${problem.fix}`);
    process.exit(1);
  }
}

/** `paste.mjs`'s ARGV, for its reasons: without `-insecure` a run HANGS on TLS; no GL here. */
const ARGV = ['--no-sandbox', '--disable-gpu', '-insecure', '-model', '3278-2-E'];

/**
 * `screenToText`'s layout (`printScreen.ts`): 24 lines, the given rows first (a row left
 * `undefined` stays blank so a later index can be given), the rest blank, joined by `\n` with a
 * trailing `\n`. No caption and no `oia` here: `main.ts`'s `printOptions()` sets neither.
 */
function expectText(rows) {
  const lines = Array.from({ length: 24 }, (_, i) => rows[i] ?? '');
  return `${lines.join('\n')}\n`;
}

/** The continuous save's text format (`screenTrace.ts`): each screen's `expectText`, separated by a row of 80 `=`. */
function expectTrace(screens) {
  return screens.map(expectText).join(`${'='.repeat(80)}\n`);
}

/**
 * `printScreen.ts`'s own `HTML_FOOT`, literal here: this plain harness script runs with no build
 * step of its own and imports no workspace `dist`, the same choice every other `.mjs` harness here
 * makes (they drive Electron and a fake host, not the library).
 */
const HTML_FOOT = '</body>\n</html>\n';

/** The plain text inside `<pre>...</pre>`, HTML tags stripped. Nothing checked here needs unescaping. */
function prePlainText(html) {
  const pre = /<pre>([\s\S]*)<\/pre>/.exec(html)?.[1] ?? '';
  return pre.replace(/<[^>]+>/g, '');
}

/** Shared shape for every HTML file this harness reads: the document, `<pre>`, and the text in it. */
function checkHtml(got, wantSubstrings) {
  const problems = [];
  if (!got.startsWith('<!DOCTYPE html>')) problems.push('does not start with <!DOCTYPE html>');
  if (!got.endsWith(HTML_FOOT)) problems.push(`does not end with HTML_FOOT (${JSON.stringify(HTML_FOOT)})`);
  if (!got.includes('<pre')) problems.push('has no <pre');
  // NOT A MODEL DISCRIMINATOR -- see the header: every span gets a `color:`, 3278 or 3279.
  if (!/color:#/.test(got)) problems.push('has no color:# anywhere');
  const pre = prePlainText(got);
  for (const s of wantSubstrings) {
    if (!pre.includes(s)) problems.push(`<pre> text has no ${JSON.stringify(s)}: ${JSON.stringify(pre.slice(0, 200))}`);
  }
  return problems;
}

/** One fresh temp directory for this whole run, removed at the end (even if a case throws). */
const scratch = mkdtempSync(join(tmpdir(), 'tn3270-print-'));

const CASES = [
  {
    label: 'Save Screen Contents once writes the CURRENT screen (typed into) as text',
    keys: 'wait:HELLO TN3270,x,menu:save-screen',
    screenPath: 'once.txt',
    check: ({ screenPath }) => {
      const got = readFileSync(screenPath, 'utf8');
      const want = expectText([' HELLO TN3270', undefined, ' x']);
      return got === want ? [] : [`once.txt: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`];
    },
  },
  {
    label: 'Save Screen Contents once writes HTML for a .html name',
    keys: 'wait:HELLO TN3270,x,menu:save-screen',
    screenPath: 'once.html',
    check: ({ screenPath }) => checkHtml(readFileSync(screenPath, 'utf8'), ['HELLO TN3270', ' x']),
  },
  {
    label: 'Save Screen Contents once captures the CURRENT screen, not a stale one',
    keys: 'wait:HELLO TN3270,x,Enter,wait:SCREEN TWO,menu:save-screen',
    screenPath: 'once-fresh.txt',
    replies: [TRACE_SCREEN_2],
    check: ({ screenPath }) => {
      const got = readFileSync(screenPath, 'utf8');
      // The host's Erase/Write blanks the WHOLE buffer, so the `x` typed before Enter is gone too.
      const want = expectText([' SCREEN TWO']);
      return got === want ? [] : [`once-fresh.txt: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`];
    },
  },
  {
    label: 'Save Screen Contents Continuously across an Erase/Write records the replaced screen and the one at stop',
    keys: 'wait:HELLO TN3270,x,menu:save-screen-trace,Enter,wait:SCREEN TWO,menu:save-screen-trace',
    screenPath: 'trace-erase.txt',
    replies: [TRACE_SCREEN_2],
    check: ({ screenPath }) => {
      const got = readFileSync(screenPath, 'utf8');
      // Row 0: the field attribute's leading space, then `HELLO TN3270`. Row 2: the attribute at
      // column 0, then the `x` typed at the IC (column 1) before Enter sent it and the host
      // replaced the screen with TRACE_SCREEN_2 (`SCREEN TWO`, row 0 again, no field: row 2 gone).
      const want = expectTrace([[' HELLO TN3270', undefined, ' x'], [' SCREEN TWO']]);
      return got === want ? [] : [`trace-erase.txt: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`];
    },
  },
  {
    label: 'Save Screen Contents Continuously across a plain Write records the overwrite (checkLoss)',
    keys: 'wait:HELLO TN3270,x,menu:save-screen-trace,Enter,wait:WRITE TN3270,menu:save-screen-trace',
    screenPath: 'trace-write.txt',
    replies: [TRACE_WRITE_2],
    check: ({ screenPath }) => {
      const got = readFileSync(screenPath, 'utf8');
      // TRACE_WRITE_2 is a plain Write: it overwrites row 0 columns 1-5 in place (`HELLO` ->
      // `WRITE`) and never erases, so row 2's typed `x` survives into the SECOND screen too.
      const want = expectTrace([[' HELLO TN3270', undefined, ' x'], [' WRITE TN3270', undefined, ' x']]);
      return got === want ? [] : [`trace-write.txt: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`];
    },
  },
  {
    label: 'Print Screen from the menu captures the CURRENT page (seam mode; no real print under Xvfb)',
    keys: 'wait:HELLO TN3270,x,menu:print-screen',
    printCapture: 'p-menu.html',
    check: ({ out, printCapture }) => {
      const problems = [];
      const captures = out.split('\n').filter((l) => l.startsWith('print: captured')).length;
      if (captures !== 1) problems.push(`want exactly one "print: captured" line, got ${captures}`);
      problems.push(...checkHtml(readFileSync(printCapture, 'utf8'), ['HELLO TN3270', ' x']));
      return problems;
    },
  },
  {
    label: 'Ctrl+Shift+P reaches Print Screen through the menu accelerator (the page claims nothing)',
    keys: 'wait:HELLO TN3270,x,Ctrl+Shift+P',
    printCapture: 'p-chord.html',
    check: ({ out, printCapture }) => {
      const problems = [];
      const captures = out.split('\n').filter((l) => l.startsWith('print: captured')).length;
      if (captures !== 1) problems.push(`want exactly one "print: captured" line, got ${captures}`);
      // NO `menu:` STEP RAN: a seam that fell back to clicking the item would still write the
      // file, so the absence of this line is what says the ACCELERATOR, not our own step, fired.
      if (out.includes('keys: clicked menu')) problems.push('a "keys: clicked menu" line appeared');
      problems.push(...checkHtml(readFileSync(printCapture, 'utf8'), ['HELLO TN3270', ' x']));
      return problems;
    },
  },
  {
    label: 'Save Screen Contents once over a REPLAY matches its Task 10 golden (spec: "a replay and a fake host")',
    keys: 'menu:save-screen',
    replay: join(repo, 'packages', 'fixtures', 'traces', 'vm370-logon-logoff.trace'),
    screenPath: 'replay.txt',
    check: ({ screenPath }) => {
      const got = readFileSync(screenPath, 'utf8');
      const want = readFileSync(join(repo, 'packages', 'fixtures', 'print', 'vm370-logon-logoff.txt'), 'utf8');
      return got === want ? [] : [`replay.txt: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`];
    },
  },
];

async function runCase(kase) {
  // REPLAY CASES DIAL NO HOST: `main.ts` never opens the socket once `TN3270_GUI_REPLAY` is set,
  // but still parses a host argument off argv (`seam-errors.mjs`'s own placeholder, which is never
  // dialed either), so a syntactically valid address stands in and no `startHost` runs at all.
  const host = kase.replay === undefined ? await startHost({ replies: kase.replies ?? [] }) : undefined;
  try {
    const screenPath = kase.screenPath === undefined ? '' : join(scratch, kase.screenPath);
    const printCapture = kase.printCapture === undefined ? '' : join(scratch, kase.printCapture);
    const hostArg = host === undefined ? '127.0.0.1:1' : `127.0.0.1:${host.port}`;
    const child = spawn(electron, [main, ...ARGV, hostArg], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: guiEnv({
        // EVERY OTHER SEAM CLEARED, so a stray one inherited from the caller's shell cannot change
        // what a case does -- `seam-errors.mjs`'s and `paste.mjs`'s own rule, applied to the full
        // list `main.ts`'s `SEAM` reads (`print-harness-flags.test.ts` pins this list).
        TN3270_GUI_REPLAY: kase.replay ?? '',
        TN3270_GUI_SELECT: '', TN3270_GUI_SHOT: '', TN3270_GUI_SHOT_MS: '', TN3270_GUI_KEYS_MS: '',
        TN3270_GUI_CLICKS: '', TN3270_GUI_SIZE: '',
        TN3270_GUI_TRANSFER: '', TN3270_GUI_TRANSFER_PATH: '', TN3270_GUI_URL: '', TN3270_GUI_CONNECT: '',
        TN3270_GUI_CLICK: '', TN3270_GUI_MIDDLE: '', TN3270_GUI_SELX: '',
        TN3270_GUI_CHORD_PLATFORM: '', TN3270_GUI_OPEN_LOG: '', TN3270_GUI_PROBE: '',
        TN3270_GUI_KEYS: kase.keys, TN3270_GUI_WAIT_MS: '10000',
        TN3270_GUI_SCREEN_PATH: screenPath,
        TN3270_GUI_PRINT_CAPTURE: printCapture,
      }),
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    // `paste.mjs`'s host cases: async spawn so this process's host can answer, killed BY PID on
    // overrun, and a spawn error resolves so the `finally` still closes the host.
    const exit = await new Promise((resolve) => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({ code: null, signal: 'timeout' }); }, 60_000);
      child.on('exit', (code, signal) => { clearTimeout(timer); resolve({ code, signal }); });
      child.on('error', (e) => { clearTimeout(timer); resolve({ code: null, signal: `spawn error: ${e.message}` }); });
    });
    const problems = [];
    if (exit.signal !== null) problems.push(`died on ${exit.signal}`);
    else if (exit.code !== 0) problems.push(`exited ${exit.code}`);
    // EVERY `wait:` STEP, not just the first: a case with two (the continuous ones) must prove
    // both screens actually painted, not merely that the run reached its first one.
    const waits = kase.keys.split(',').filter((s) => s.startsWith('wait:')).map((s) => s.slice('wait:'.length));
    for (const w of waits) {
      if (!out.includes(`keys: saw ${JSON.stringify(w)}`)) problems.push(`no keys: saw ${JSON.stringify(w)} on stdout`);
    }
    try {
      problems.push(...kase.check({ out, screenPath, printCapture }));
    } catch (e) {
      problems.push(`check threw: ${e instanceof Error ? e.message : String(e)}`);
    }
    console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${kase.label}`);
    for (const p of problems) console.log(`       ${p}`);
    if (problems.length > 0) console.log(out.split('\n').filter((l) => l !== '').slice(-8).map((l) => `       | ${l}`).join('\n'));
    return problems.length === 0;
  } finally {
    if (host !== undefined) await host.close();
  }
}

ensureDisplay();
let failures = 0;
try {
  for (const kase of CASES) {
    if (!(await runCase(kase))) failures++;
  }
} finally {
  // ON EVERY PATH, including a `startHost`/`host.close()` throw above: a scratch directory left
  // behind on a thrown case is the same leak `seam-errors.mjs` avoids by not needing a `finally`
  // at all (its own cleanup runs after a loop that cannot throw this harness's way).
  rmSync(scratch, { recursive: true, force: true });
}
console.log(`\n${CASES.length - failures}/${CASES.length} print cases passed`);
process.exit(failures === 0 ? 0 : 1);
