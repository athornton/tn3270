#!/usr/bin/env node
/**
 * File -> Print Screen and Save Screen Contents (once, and continuously), under Xvfb, against a
 * fake host that replaces its own screen: does Print Screen capture the real page, does Save
 * Screen Contents write the right format for the chosen name, and does a continuous save survive
 * the host swapping the screen out from under it?
 *
 * ## WHAT THIS COVERS THAT NOTHING ELSE CAN
 *
 * `screenSave.ts`'s `ScreenSaver` and `printScreen` are unit-tested against a fake `source`, a
 * fake `chooseFile` and a fake `print` (see their own test files) -- but nothing there drives
 * main.ts's own wiring: the real `Menu` item (`menu.ts`'s `save-screen`, `save-screen-trace`,
 * `print-screen`), `installMenu`'s `onSaveScreen`/`onSaveScreenTrace`/`onPrintScreen` handlers, the
 * real `Session`'s `onScreenLost`, and `printHtml`'s seam (`TN3270_GUI_PRINT_CAPTURE`). This
 * harness is the one place that chain is proven end to end, against a real fake host and a real
 * Electron window.
 *
 * ## HOW
 *
 * `startHost` reaches 3270 mode and paints `HOST_SCREEN` (`HELLO TN3270`, protected, and an
 * unprotected field at row 2 column 1 with the IC). The keys seam's `wait:` steps hold every case
 * until that screen is painted, and `menu:ID` clicks the real application menu item -- the one way
 * a harness can reach `File -> Save Screen Contents...`, `...Continuously...` and `...Print
 * Screen...` (`main.ts`'s menu-step handling, around its `Step` union). `TN3270_GUI_SCREEN_PATH`
 * and `TN3270_GUI_PRINT_CAPTURE` substitute for the OS save dialog and the real print, the same way
 * `TN3270_GUI_TRANSFER_PATH` substitutes for the transfer window's: a modal nobody can click would
 * hang, not fail.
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
 * ## THE CHORD CASE
 *
 * `Ctrl+Shift+P` is unbound in `canvas/src/keys.ts` -- the page claims nothing for it -- so
 * reaching `File -> Print Screen...` this way exercises `Menu`'s own accelerator matching, not any
 * renderer code. `paste.mjs`'s last two cases already measured (2026-12-27) that a chord the page
 * does not claim, delivered by `sendInputEvent` to the terminal window's `webContents` exactly as
 * `main.ts`'s keys seam delivers a bare chord step, reaches Electron's menu accelerator on Linux.
 * This case is the same mechanism for `print-screen`'s accelerator (`menu.ts`'s
 * `printAccelerator`, `Ctrl+Shift+P` off darwin) -- not a new one, so it is not faked here: it
 * reuses evidence this suite already has for the identical path.
 *
 * ## THE CONTINUOUS CASE IS THE ONE THAT MATTERS
 *
 * It proves three things a single save cannot:
 * - the screen the host REPLACED was recorded, with what was typed into it;
 * - the screen showing when the save STOPPED was recorded;
 * - nothing was recorded for the keystroke itself (the host's reply, not the client's AID record,
 *   is what changes the screen `ScreenTraceWriter` sees next).
 *
 * MUTATION TO PROVE IT: make `Screen.clear`'s `snap` parameter unused (`packages/core/src/screen.ts`),
 * so a replacing screen is drawn without first losing the one it replaces -- `onScreenLost` fires
 * with nothing changed, and the trace records the SAME screen twice instead of two different ones.
 * The continuous case must fail; the other four, which only ever see one screen, must not.
 *
 *     node packages/gui/scripts/print.mjs
 *     TN3270_GUI_MAIN=app node packages/gui/scripts/print.mjs
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startHost, TRACE_SCREEN_2 } from '../../../scripts/smoke-lib.mjs';
import { electron, ensureDisplay, guiEnv, guiMain, guiMainLabel, staleness } from './xvfb.mjs';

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

/** One fresh temp directory for this whole run, removed at the end. */
const scratch = mkdtempSync(join(tmpdir(), 'tn3270-print-'));

const CASES = [
  {
    label: 'Save Screen Contents once writes the screen as text',
    keys: 'wait:HELLO TN3270,menu:save-screen',
    screenPath: 'once.txt',
    check: ({ screenPath }) => {
      const got = readFileSync(screenPath, 'utf8');
      const want = expectText([' HELLO TN3270']);
      return got === want ? [] : [`once.txt: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`];
    },
  },
  {
    label: 'Save Screen Contents once writes HTML for a .html name',
    keys: 'wait:HELLO TN3270,menu:save-screen',
    screenPath: 'once.html',
    check: ({ screenPath }) => {
      const got = readFileSync(screenPath, 'utf8');
      const problems = [];
      if (!got.startsWith('<!DOCTYPE html>')) problems.push('once.html does not start with <!DOCTYPE html>');
      if (!got.includes('HELLO TN3270')) problems.push('once.html has no HELLO TN3270');
      // NOT A MODEL DISCRIMINATOR -- see the header: every span gets a `color:`, 3278 or 3279.
      if (!/color:#/.test(got)) problems.push('once.html has no color:# anywhere');
      return problems;
    },
  },
  {
    label: 'Save Screen Contents Continuously records the replaced screen and the one showing at stop',
    keys: 'wait:HELLO TN3270,x,menu:save-screen-trace,Enter,wait:SCREEN TWO,menu:save-screen-trace',
    screenPath: 'trace.txt',
    replies: [TRACE_SCREEN_2],
    check: ({ screenPath }) => {
      const got = readFileSync(screenPath, 'utf8');
      // Row 0: the field attribute's leading space, then `HELLO TN3270`. Row 2: the attribute at
      // column 0, then the `x` typed at the IC (column 1) before Enter sent it and the host
      // replaced the screen with TRACE_SCREEN_2 (`SCREEN TWO`, row 0 again).
      const want = expectTrace([[' HELLO TN3270', undefined, ' x'], [' SCREEN TWO']]);
      return got === want ? [] : [`trace.txt: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`];
    },
  },
  {
    label: 'Print Screen from the menu captures the page (seam mode; no real print under Xvfb)',
    keys: 'wait:HELLO TN3270,menu:print-screen',
    printCapture: 'p-menu.html',
    check: ({ out, printCapture }) => {
      const problems = [];
      if (!out.includes('print: captured')) problems.push('no "print: captured" on stdout');
      const got = readFileSync(printCapture, 'utf8');
      if (!got.includes('HELLO TN3270')) problems.push('p-menu.html has no HELLO TN3270');
      return problems;
    },
  },
  {
    label: 'Ctrl+Shift+P reaches Print Screen through the menu accelerator (the page claims nothing)',
    keys: 'wait:HELLO TN3270,Ctrl+Shift+P',
    printCapture: 'p-chord.html',
    check: ({ out, printCapture }) => {
      const problems = [];
      if (!out.includes('print: captured')) problems.push('no "print: captured" on stdout');
      const got = readFileSync(printCapture, 'utf8');
      if (!got.includes('HELLO TN3270')) problems.push('p-chord.html has no HELLO TN3270');
      return problems;
    },
  },
];

async function runCase(kase) {
  const host = await startHost({ replies: kase.replies ?? [] });
  try {
    const screenPath = kase.screenPath === undefined ? '' : join(scratch, kase.screenPath);
    const printCapture = kase.printCapture === undefined ? '' : join(scratch, kase.printCapture);
    const child = spawn(electron, [main, ...ARGV, `127.0.0.1:${host.port}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: guiEnv({
        TN3270_GUI_REPLAY: '', TN3270_GUI_SELECT: '', TN3270_GUI_SHOT: '', TN3270_GUI_CLICKS: '',
        TN3270_GUI_TRANSFER: '', TN3270_GUI_URL: '', TN3270_GUI_CONNECT: '',
        TN3270_GUI_CLICK: '', TN3270_GUI_MIDDLE: '', TN3270_GUI_SELX: '',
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
    if (!out.includes('keys: saw "HELLO TN3270"')) problems.push('the host screen never painted (no keys: saw "HELLO TN3270")');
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
    await host.close();
  }
}

ensureDisplay();
let failures = 0;
for (const kase of CASES) {
  if (!(await runCase(kase))) failures++;
}
rmSync(scratch, { recursive: true, force: true });
console.log(`\n${CASES.length - failures}/${CASES.length} print cases passed`);
process.exit(failures === 0 ? 0 : 1);
