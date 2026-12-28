#!/usr/bin/env node
/**
 * Selection and copy under Xvfb: does a real drag put the right text on the clipboard?
 *
 * ## WHAT THIS COVERS THAT NOTHING ELSE CAN
 *
 * `renderer.ts` is a browser entry point that throws at module load, so the barrel deliberately
 * does not export it (`canvas/src/index.ts`) and NO vitest file can execute a line of it. The whole
 * selection gesture lives there: `mousedown`'s selection branch, `mousemove`, `cellAt`, the
 * inverse-video highlight and `__tn3270Copy`. Same argument as `clicks.mjs`, and the same answer.
 *
 * The path under test runs end to end: a real Chromium `mouseDown`/`mouseMove`/`mouseUp` through
 * `sendInputEvent`, the renderer's own `cellAt`, `sendAction({kind:'copy', rect})`, the IPC hop,
 * main's `extractText` over `resolve(snapshot)`, and `clipboard.writeText` into the real OS
 * clipboard -- which is then READ BACK through Electron. Nothing short of that read is honest:
 * every earlier step could pass while the text never reached the clipboard.
 *
 * MUTATION TO PROVE IT, and run it before trusting this harness: make the `mousedown` selection
 * branch return before it sets `anchor`. `npm run build`, `npm run typecheck` and `npx vitest run`
 * all stay clean while this reports `copied=false` and an empty clipboard.
 *
 * ## IT ASSERTS THE EXACT TEXT, NOT MERELY THAT SOMETHING WAS COPIED
 *
 * The plan for this task checked only `copied=true` and a non-empty clipboard, which would pass
 * against an off-by-one rectangle, a transposed row/column, a missing centering offset or text taken
 * from the wrong row entirely -- i.e. against most of the ways this can actually break. The fixture
 * is a REPLAY, so its screen is fixed and the expected strings can be spelled out: row 0 is
 * `" MENU"` and row 1 is `" OPTION ===>"`. A wrong rectangle now names what it got.
 *
 * REPLAY MODE AND NOT A LIVE HOST, for two reasons: the expected text has to be deterministic (TK5's
 * panel paints a live clock), and no password can reach the clipboard during a test.
 *
 * THE CLICK CASES (15d piece A) follow the drags: double and triple clicks through
 * `TN3270_GUI_CLICK`, a hidden field's click (`synthetic-hidden-field.trace`), a frame mid-press,
 * and cases against a LOCAL fake host (`startHost`, 127.0.0.1, port 0), the only way to see
 * click 1 move the cursor or the light pen (15d piece B, a Ctrl-Shift press) send an AID. Their
 * own comments, below, say what each asserts and why.
 *
 * THE SELECTION-EXTRAS CASES (15d piece C2) come last, through `TN3270_GUI_SELX`: the right-button
 * extend, Shift-arrows, Select All, Unselect, Cut (refused on a replay, blanking on a fake host) and
 * Select URL, each by its key and by its Edit/Options menu item. `SELX_CASES` says what each asserts.
 */
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CUT_SCREEN, LIGHTPEN_SCREEN, startHost } from '../../../scripts/smoke-lib.mjs';
import { electron, ensureDisplay, guiEnv, guiMain, guiMainLabel, staleness } from './xvfb.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const main = guiMain();
console.log(`entry: ${guiMainLabel()}`);

/**
 * `dist/` OR `app/` IS WHAT RUNS, and nothing in this harness builds either. See `keys.mjs` for
 * the whole argument; `xvfb.mjs`'s `staleness()` is that same check, shared across the five
 * harnesses, extended to refuse a bundle `app/BUNDLED` predates.
 */
{
  const problem = staleness(main, ['gui', 'canvas']);
  if (problem !== undefined) {
    console.log(`FAIL ${problem.why}`);
    console.log(`     ${problem.fix}`);
    process.exit(1);
  }
}
const trace = join(repo, 'packages', 'fixtures', 'traces', 'synthetic-ispf-like.trace');
/** A non-display field holding SECRET at row 0, columns 1-6 (the trace's own header says how). */
const hiddenTrace = join(repo, 'packages', 'fixtures', 'traces', 'synthetic-hidden-field.trace');
/** Select URL's screen: row 0 `SEE https://example.com/x NOW` then `ABCDEF`; a hidden URL on row 1. */
const selxTrace = join(repo, 'packages', 'fixtures', 'traces', 'synthetic-selection-extras.trace');

/**
 * The client's argv, as one constant so the guard test has a single thing to pin.
 *
 * `-insecure` IS MANDATORY even though this replays a trace and opens no socket: point it at a real
 * host and default-on TLS against plaintext Hercules does not fail, it HANGS.
 * `--no-sandbox --disable-gpu` are Electron's; there is no GL on this box, and without
 * `--disable-gpu` a window HANGS rather than failing. All three are `clicks.mjs`'s, for its reasons.
 */
const ARGV = ['--no-sandbox', '--disable-gpu', '-insecure', '-model', '3278-2-E'];

/**
 * Each drag and the text it MUST put on the clipboard.
 *
 * `top,left,bottom,right` INCLUSIVE, in cells. The expected strings come from the fixture's own
 * screen, and the trailing-space trimming is visible in them: row 0 is `" MENU"` padded to 80, so
 * selecting columns 0-11 yields `" MENU"` and not `" MENU      "`. That is per-LINE trimming, which
 * is what makes a copied column paste usefully, and asserting it here means the rule is proved on a
 * real screen and not only in a unit test's synthetic grid.
 *
 * THE TWO-ROW CASE IS THE ONE THAT MATTERS MOST. A single row passes against a renderer whose
 * `mousemove` never fires -- the anchor alone would be a press that never moved, which the renderer
 * calls a click (`movedPastThreshold`), so a one-row drag at least proves the move happened. But only a MULTI-row case proves the
 * rectangle is normalized and joined in the right order, and it is the case where a row/column
 * transposition in `cellAt` stops being invisible.
 */
const CASES = [
  {
    label: 'one row, trailing blanks trimmed',
    select: '0,0,0,11',
    want: ' MENU',
  },
  {
    label: 'two rows, joined with a newline',
    select: '0,0,1,11',
    want: ' MENU\n OPTION ===>',
  },
  {
    label: 'a column out of the middle of a row',
    select: '1,1,1,6',
    want: 'OPTION',
  },
  /*
    ONE CHARACTER, 2026-11-03: press and release on the SAME cell, with a move of 5 px down inside
    it (`dx,dy` = `0,5`, the seam's optional fifth and sixth fields). The renderer calls a press a
    drag once the pointer has moved 4 px (`movedPastThreshold`), so this is a selection of exactly
    that cell. Until then it was refused as a 1x1 "click" (`isEmptyRect`), and the minimum
    selection was two cells. Cell (0,1) is the fixture's "M": row 0 is " MENU", column 0 holding the
    field attribute. A cell is 14 px tall at scale 1 (`FONTBOUNDINGBOX 9 14`), so 5 px from its
    center stays inside it. The copy-NOTHING half of this rule -- a 2 px move -- is
    `browser-clicks.mjs`'s `webClickNoCopy`, since this seam's line says `copied=false` for it and
    that check can also prove the clipboard was not touched.
  */
  {
    label: 'one cell, a 5 px move inside it',
    select: '0,1,0,1,0,5',
    want: 'M',
  },
];

ensureDisplay();

let failures = 0;
/** PRIMARY exists on Linux alone; the drag and click cases both gate on this. */
const linux = process.platform === 'linux';
for (const kase of CASES) {
  const env = guiEnv({
    TN3270_GUI_REPLAY: trace,
    TN3270_GUI_SELECT: kase.select,
    TN3270_GUI_CLICK: '', TN3270_GUI_MIDDLE: '', TN3270_GUI_SELX: '',
  });
  const r = spawnSync(electron, [main, ...ARGV, '127.0.0.1:1'],
    // SIGKILL ON TIMEOUT: a frozen Electron main never runs its SIGTERM handler, so the default
    // signal would hang this harness instead of failing the case (measured, keys.mjs).
    { env, encoding: 'utf8', timeout: 90_000, killSignal: 'SIGKILL' });
  // THREE ORDERED BAILS -- error, then signal, then status -- because a SIGSEGV gives
  // `status=null, signal='SIGSEGV'` with stdout INTACT, and a bare `status !== 0` check let a
  // crashed client score a pass in this repo before.
  if (r.error) { console.log(`FAIL ${kase.label}: ${r.error.message}`); failures++; continue; }
  if (r.signal) { console.log(`FAIL ${kase.label}: died on ${r.signal}`); failures++; continue; }
  if (r.status !== 0) { console.log(`FAIL ${kase.label}: exited ${r.status}`); failures++; continue; }
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const line = out.split('\n').find((l) => l.startsWith('select:'));
  if (line === undefined) {
    // THE SEAM DID NOT RUN AT ALL, which is a different failure from a wrong selection and is
    // reported as one: a seam that silently never fires would otherwise look like an empty
    // clipboard. `clicks.mjs` has the same bail for the same reason.
    console.log(`FAIL ${kase.label}: no select: line (seam never ran)`);
    console.log(out.split('\n').filter((l) => l !== '').slice(-6).join('\n'));
    failures++;
    continue;
  }
  // The client prints the clipboard JSON-encoded, so the comparison is against the same encoding
  // rather than against a parse of its own output. PRIMARY, on Linux only, is the drag's own write
  // (`renderer.ts`'s mouseup calls `announceSelected`, main's `selected` arm writes it), read by
  // main BEFORE the copy and seeded with a sentinel before the drag -- `maybeSelect` says why both
  // matter. A drag writes the same `extractText` as the copy, so it is the same `want`. Elsewhere
  // there is no PRIMARY and the client prints `(none)`, as `judgeClick` expects for the clicks.
  const wantPrimary = linux ? JSON.stringify(kase.want) : '(none)';
  const wantLine = `select: copied=true clipboard=${JSON.stringify(kase.want)} primary=${wantPrimary}`;
  const ok = line.trim() === wantLine;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${kase.label}`);
  if (!ok) {
    console.log(`       want: ${wantLine}`);
    console.log(`       got:  ${line.trim()}`);
    failures++;
  }
}
const selectPassed = CASES.length - failures;
console.log(`\n${selectPassed}/${CASES.length} selection cases passed`);

/**
 * ## CLICKS: `TN3270_GUI_CLICK`, x3270's double and triple click (15d piece A)
 *
 * Real `mouseDown`/`mouseUp` pairs through `sendInputEvent`, so the RENDERER counts them
 * (`clickCounter.ts`), sends `click`, and main resolves it (`mouseActions.ts`) and answers with
 * `select`; the seam then copies and prints the clipboard and, on Linux, PRIMARY. They are seeded
 * with `SENTINEL` and `PRIMARY_SENTINEL` first (main's `CLICK_SENTINEL`, `PRIMARY_SENTINEL`), so
 * "nothing was copied" is an assertion and not an empty string a broken path would also produce.
 * PRIMARY is read BEFORE the seam's copy, because on Linux Electron's `clipboard.writeText` writes
 * PRIMARY too: read after it, PRIMARY said `OPTION` with main's PRIMARY write disabled (measured;
 * main's `maybeClick` has the detail).
 *
 * EACH CASE ASSERTS THREE THINGS, all exact: the `click:` line; the `click N at ...` lines
 * (`describeClick`'s, which carry the RECTANGLE `resolveClick` chose) in order; and the
 * `primary: N chars` lines (Linux only: elsewhere there is no PRIMARY, `primary` is undefined in
 * main and `selected` is ignored silently, so neither the lines nor the value exist).
 *
 * THE EXPECTED TEXT, worked from the fixture rather than pasted from a run:
 *  - `(1,3)` is the T of row 1, ` OPTION ===>`: column 0 is the field attribute (a blank), OPTION
 *    is columns 1-6, a blank at 7. x3270's word rule (`select_word_x`, `wordAt`) widens while the
 *    character class is unchanged -- letters are one class, the blank another -- so the word is
 *    `1,1-1,6`, `OPTION`.
 *  - A triple click is the whole row, `1,0-1,79` (`select_line`), and `extractText` trims each
 *    line's trailing blanks, so the copy is ` OPTION ===>` with its leading attribute blank kept.
 *  - THE HIDDEN FIELD. `(0,3)` is inside SECRET (columns 1-6, non-display). `wordAt` reads a hidden
 *    cell as a blank, so the word is the blank run `0,0-0,7` -- the attribute at 0, the six hidden
 *    cells, the attribute at 7 -- and NOT `0,1-0,6`, which would show where the secret ends.
 *    `extractText` redacts the hidden cells too, so that run extracts to `''`, and an empty result
 *    touches neither the clipboard nor PRIMARY: both keep their sentinels, and PRIMARY logs 0 chars.
 *    THE RECTANGLE IS THE ONLY PART THAT SEES `wordAt`'s HIDDEN RULE: with it removed the word is
 *    `0,1-0,6`, which `extractText` still redacts to `''`, so clipboard and PRIMARY are unchanged --
 *    measured. The `click 2` line is what fails then.
 *  - Click 1 is always `dropped, not in 3270 mode` on a replay: a replayed Session is never in 3270
 *    mode. The fake-host case below is the one where click 1 moves the cursor.
 *
 *  - `-cc 61-62:48` (the case's own `argv`, appended to `ARGV`) puts `=` and `>` in class 48, the
 *    alphanumerics', so a double click at `(1,9)` takes `===>`, `1,8-1,11`. Without the flag `=`
 *    and `>` are classes of their own and the word is `===`, `1,8-1,10`. This is the only witness
 *    that main parses `-cc` at all: with main's parse replaced by `DEFAULT_CHAR_CLASS`, every other
 *    check stays green (measured).
 *
 * `frame` REPAINTS BETWEEN THE LAST PRESS AND ITS RELEASE, standing in for a host frame: the
 * renderer's `onFrame` clears the selection, and the press record must survive it or the double
 * click is lost (`renderer.ts`'s `press`). Same expectations as the plain double click.
 */
const SENTINEL = 'tn3270-click-sentinel';
const PRIMARY_SENTINEL = 'tn3270-primary-sentinel';
const CLICK_CASES = [
  {
    label: 'double-click copies the word',
    trace, click: '1,3,2', want: 'OPTION', primary: 'OPTION',
    log: ['click 1 at (1,3): dropped, not in 3270 mode', 'click 2 at (1,3): selected 1,1-1,6',
      'primary: 6 chars'],
  },
  {
    label: 'triple-click copies the line, trailing blanks trimmed',
    trace, click: '1,3,3', want: ' OPTION ===>', primary: ' OPTION ===>',
    log: ['click 1 at (1,3): dropped, not in 3270 mode', 'click 2 at (1,3): selected 1,1-1,6',
      'primary: 6 chars', 'click 3 at (1,3): selected 1,0-1,79', 'primary: 12 chars'],
  },
  {
    label: 'double-click in a hidden field copies nothing and hides its extent',
    trace: hiddenTrace, click: '0,3,2', want: SENTINEL, primary: PRIMARY_SENTINEL,
    log: ['click 1 at (0,3): dropped, not in 3270 mode', 'click 2 at (0,3): selected 0,0-0,7',
      'primary: 0 chars'],
  },
  {
    label: 'double-click with a frame mid-press still copies the word',
    trace, click: '1,3,2,frame', want: 'OPTION', primary: 'OPTION',
    log: ['click 1 at (1,3): dropped, not in 3270 mode', 'click 2 at (1,3): selected 1,1-1,6',
      'primary: 6 chars'],
  },
  {
    label: '-cc 61-62:48 makes ===> one word',
    trace, click: '1,9,2', argv: ['-cc', '61-62:48'], want: '===>', primary: '===>',
    log: ['click 1 at (1,9): dropped, not in 3270 mode', 'click 2 at (1,9): selected 1,8-1,11',
      'primary: 4 chars'],
  },
];

/** Compares one run's output with a click case; returns the failure lines, empty for a pass. */
function judgeClick(out, kase) {
  const line = out.split('\n').find((l) => l.startsWith('click:'));
  if (line === undefined) {
    return ['no click: line (seam never ran)', ...out.split('\n').filter((l) => l !== '').slice(-6)];
  }
  const primary = linux ? JSON.stringify(kase.primary) : '(none)';
  const wantLine = `click: copied=true clipboard=${JSON.stringify(kase.want)} primary=${primary}`;
  const wantLog = kase.log.filter((l) => linux || !l.startsWith('primary:'));
  const gotLog = out.split('\n').filter((l) => /^click \d at |^primary: /.test(l));
  const problems = [];
  if (line.trim() !== wantLine) problems.push(`want: ${wantLine}`, `got:  ${line.trim()}`);
  if (JSON.stringify(gotLog) !== JSON.stringify(wantLog)) {
    problems.push(`want log: ${JSON.stringify(wantLog)}`, `got log:  ${JSON.stringify(gotLog)}`);
  }
  return problems;
}

let clickFailures = 0;
for (const kase of CLICK_CASES) {
  const env = guiEnv({ TN3270_GUI_REPLAY: kase.trace, TN3270_GUI_CLICK: kase.click, TN3270_GUI_SELECT: '', TN3270_GUI_MIDDLE: '', TN3270_GUI_SELX: '' });
  const r = spawnSync(electron, [main, ...ARGV, ...(kase.argv ?? []), '127.0.0.1:1'],
    { env, encoding: 'utf8', timeout: 90_000, killSignal: 'SIGKILL' });
  // `CASES`'s SIGKILL and three ordered bails, for their reasons.
  if (r.error) { console.log(`FAIL ${kase.label}: ${r.error.message}`); clickFailures++; continue; }
  if (r.signal) { console.log(`FAIL ${kase.label}: died on ${r.signal}`); clickFailures++; continue; }
  if (r.status !== 0) { console.log(`FAIL ${kase.label}: exited ${r.status}`); clickFailures++; continue; }
  const problems = judgeClick(`${r.stdout ?? ''}${r.stderr ?? ''}`, kase);
  console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${kase.label}`);
  for (const p of problems) console.log(`       ${p}`);
  if (problems.length > 0) clickFailures++;
}

/**
 * ## AGAINST A HOST: CLICK 1 MOVES THE CURSOR, AND THE LIGHT PEN
 *
 * A replay is never in 3270 mode, so click 1 there is always dropped and the light pen refused;
 * only a host can show either act. `startHost()` (`scripts/smoke-lib.mjs`, connect.mjs's fake
 * host, ported from `pty-smoke.py`) reaches 3270 mode on 127.0.0.1 port 0 -- no network -- and
 * paints its `screen`. The keys seam's `wait:` holds the click until `HELLO TN3270` is up, and
 * every case checks the `keys: saw` line, so a case expecting NO record cannot pass on a client
 * that never painted. The case's `click` is the click seam's spec.
 *
 * EACH CASE ASSERTS: a clean exit; the painted screen; the `click N at`/`lightpen at` log lines,
 * EXACTLY and in order, so a light-pen press that also counted as a click fails; and the host's
 * records after the screen -- either the whole list (`records`, empty meaning "sent nothing") or,
 * for the first case as written in 15d piece A, the last one (`last`).
 *
 * ASYNC `spawn`, NOT `spawnSync`: the host lives in THIS process, and a blocked event loop could
 * not answer the client's negotiation. Killed by PID if it overruns.
 *
 * THE LIGHT-PEN BYTES ARE s3270's SHAPE WITH THE GUI's CURSOR. `scripts/lightpen-s3270.mjs`
 * checks the AIDs against s3270, but there the cursor is wherever MoveCursor put it, and s3270 has
 * no mouse. A light pen leaves the cursor alone (x3270's `MouseSelect`, xkybd.c:106-124, calls
 * `lightpen_select` at the MOUSE address and moves nothing), so here it stays at LIGHTPEN_SCREEN's
 * IC, 481 (6*80+1): 481>>6 = 7 is `c7`, 481&63 = 33 is `61`. The AID's cursor bytes are therefore
 * `c7 61` in every light-pen case, NOT the `c2 61`/`c3 f1` of the s3270 runs; the field after the
 * SBA is unchanged. The toggle case's bytes are s3270's own: its "cursor back at the IC" case
 * moves to (6,1) before Enter and gets `7d c7 61 11 c5 c1 6e e3 d6 c7 c7 d3 c5` (measured,
 * 2026-12-23, ours SAME).
 */
const HOST_CASES = [
  /*
    The host paints `HELLO TN3270` with an unprotected field from row 2 (address 160, cursor 161);
    the click seam clicks (2,20) once and types Enter. The host's last record must be EXACTLY
    `7d c2 f4`: AID Enter, then address 180 (2*80+20) in 12-bit form -- 180>>6 = 2 is `c2`,
    180&63 = 52 is `f4` (`pty-smoke.py`'s `addr12`) -- and no field data, since nothing was typed.
    Validated against real s3270 (MoveCursor(2,20), Enter()) when this was written: the same
    three bytes.
  */
  {
    label: 'click 1 against a host moves the cursor, and Enter sends it',
    screen: undefined, click: '2,20,1,enter',
    log: ['click 1 at (2,20): moved cursor=180'], last: '7d c2 f4',
  },
  /*
    Ctrl-Shift-click on the SPACE designator: Select AID `7e`, the cursor at the IC, then SBA to
    the field's first cell (161, `c2 61`) and NO data: a Read Modified after a Select AID sends
    the modified fields' addresses only (Common/ctlr.c:788-790, `send_data = false`). s3270's
    bytes were `7e c2 61 11 c2 61`; only the cursor differs.

    MUTATIONS, MEASURED 2026-12-23, each failing all three light-pen cases while the control and
    the piece-A host case stay green: (a) renderer.ts's light-pen branch returning before
    `sendAction` -- no `lightpen at` line, no record (the toggle case: only Enter's `7d c7 61`, no
    field, so no toggle happened); (b) the branch removed, so Ctrl-Shift is an ordinary click --
    `click 1 at (2,1): moved cursor=161` (and 241, 321 for the others), no record, and the toggle
    case's Enter sends `7d c5 c1`, the cursor the click moved and no field.
  */
  {
    label: 'lightpen: Ctrl-Shift-click on a space designator sends Select',
    screen: LIGHTPEN_SCREEN, click: '2,1,1,lightpen',
    log: ['lightpen at (2,1): sent select'], records: ['7e c7 61 11 c2 61'],
  },
  /*
    Ctrl-Shift-click on `&`: Enter AID `7d`, the cursor at the IC, then the field with its MDT
    now set -- SBA 241 (`c3 f1`) and `&ENTER` (`50 c5 d5 e3 c5 d9`). The mutations above fail it
    the same way.
  */
  {
    label: 'lightpen: Ctrl-Shift-click on & sends Enter with the field',
    screen: LIGHTPEN_SCREEN, click: '3,1,1,lightpen',
    log: ['lightpen at (3,1): sent enter'], records: ['7d c7 61 11 c3 f1 50 c5 d5 e3 c5 d9'],
  },
  /*
    Ctrl-Shift-click on `?` toggles it to `>` and sets the MDT, sending nothing; the Enter after
    it sends the field as `>TOGGLE`. One record, so the toggle itself put nothing on the wire.
  */
  {
    label: 'lightpen: ? toggles to >, then Enter sends the field',
    screen: LIGHTPEN_SCREEN, click: '4,1,1,lightpen+enter',
    log: ['lightpen at (4,1): toggled to >'],
    records: ['7d c7 61 11 c5 c1 6e e3 d6 c7 c7 d3 c5'],
  },
  /*
    THE CONTROL: the same cell without the chord is an ordinary click, which moves the cursor
    locally and sends the host nothing. The seam types nothing without `enter`, and the screen
    check above every case keeps "nothing" from being a client that never connected. Green under
    both mutations above, as it should be: neither touches a press without the chord.
  */
  {
    label: 'control: a plain click on the space designator sends nothing',
    screen: LIGHTPEN_SCREEN, click: '2,1,1',
    log: ['click 1 at (2,1): moved cursor=161'], records: [],
  },
];

async function hostCase(kase) {
  const host = await startHost({ screen: kase.screen });
  try {
    const child = spawn(electron, [main, ...ARGV, `127.0.0.1:${host.port}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: guiEnv({
        TN3270_GUI_REPLAY: '', TN3270_GUI_SELECT: '', TN3270_GUI_SHOT: '', TN3270_GUI_CLICKS: '',
        TN3270_GUI_TRANSFER: '', TN3270_GUI_URL: '', TN3270_GUI_CONNECT: '',
        TN3270_GUI_KEYS: 'wait:HELLO TN3270', TN3270_GUI_WAIT_MS: '10000',
        TN3270_GUI_CLICK: kase.click, TN3270_GUI_MIDDLE: '', TN3270_GUI_SELX: '',
      }),
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const exit = await new Promise((resolve) => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({ code: null, signal: 'timeout' }); }, 60_000);
      child.on('exit', (code, signal) => { clearTimeout(timer); resolve({ code, signal }); });
      // A spawn failure emits `error` and maybe never `exit`: resolve as a failure, so the host's
      // `finally` below still closes it.
      child.on('error', (e) => { clearTimeout(timer); resolve({ code: null, signal: `spawn error: ${e.message}` }); });
    });
    const recs = host.records()
      .map((r) => [...r].map((b) => b.toString(16).padStart(2, '0')).join(' '));
    const problems = [];
    if (exit.signal !== null) problems.push(`died on ${exit.signal}`);
    else if (exit.code !== 0) problems.push(`exited ${exit.code}`);
    if (!out.includes('keys: saw "HELLO TN3270"')) problems.push('the host screen never painted (no keys: saw "HELLO TN3270")');
    if (!out.includes('click: copied=')) {
      problems.push('no click: line (the seam never ran, or refused the spec)');
    }
    const gotLog = out.split('\n').filter((l) => /^(click \d|lightpen) at /.test(l));
    if (JSON.stringify(gotLog) !== JSON.stringify(kase.log)) {
      problems.push(`want log: ${JSON.stringify(kase.log)}`, `got log:  ${JSON.stringify(gotLog)}`);
    }
    if (kase.last !== undefined) {
      const hex = recs.at(-1) ?? '(none)';
      if (hex !== kase.last) {
        problems.push(`host's last record: want ${kase.last}, got ${hex} (${recs.length} records)`);
      }
    } else if (JSON.stringify(recs) !== JSON.stringify(kase.records)) {
      problems.push(`host's records: want ${JSON.stringify(kase.records)}`,
        `got ${JSON.stringify(recs)}`);
    }
    console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${kase.label}`);
    for (const p of problems) console.log(`       ${p}`);
    return problems.length === 0;
  } finally {
    await host.close();
  }
}
for (const kase of HOST_CASES) {
  if (!(await hostCase(kase))) clickFailures++;
}

const clickTotal = CLICK_CASES.length + HOST_CASES.length;
console.log(`${clickTotal - clickFailures}/${clickTotal} click cases passed`);

/**
 * ## THE SELECTION EXTRAS: `TN3270_GUI_SELX` (15d piece C2)
 *
 * Each case is a step list for main's `maybeSelectionExtras` and the report it must produce. The
 * seam seeds CLIPBOARD and PRIMARY with `SENTINEL`/`PRIMARY_SENTINEL` first, so a case that copies
 * nothing asserts the sentinel, and prints `selx: events=...` (what the page received, in order)
 * then `selx: rect=... clipboard=... primary=... row0=... mdt=[...] notice=... amber=N`.
 *
 * WHAT IS COMPARED: `rect`, `clipboard`, `row0`, `mdt` and `notice` exactly in every case; `primary`
 * exactly where the case gives one, on Linux (elsewhere it must be `(none)`); `amber` as > 0 where
 * the case expects the notice DRAWN and 0 elsewhere; `events` where given; `logs` -- main's
 * `cut:` and `open-seam:` lines -- EXACTLY, in order, in every case, so "no open-seam: line" is an
 * assertion and not an omission.
 *
 * `TN3270_GUI_OPEN_LOG=1` IN EVERY CASE, Select URL off included: without it an open that should
 * not happen would launch a real browser rather than print a line this can count.
 *
 * THE FIXTURE, worked from its header and read back by running: row 0 is a protected
 * `SEE https://example.com/x NOW` at addresses 1-29 (the URL at columns 5-25), an unprotected
 * attribute at 30, `ABCDEF` at 31-36 and a protected attribute at 37; row 1 a hidden unprotected
 * field holding `https://hidden.example/`. It has no IC, so the cursor is address 0, which is
 * where a Shift-arrow with nothing selected starts. A replay is never connected, so its Cut COPIES
 * and refuses to blank: `copied, not cut: not connected`, the cells unchanged and no MDT. The
 * blanking cut needs a host: `CUT_SCREEN` (`scripts/smoke-lib.mjs`), `CUTME` at (0,21)-(0,25) in
 * an unprotected field whose attribute is address 20.
 *
 * THE NOTICE'S PIXELS ARE READ AFTER THE FRAME THAT FOLLOWS IT. Main's `handleCut` sends the
 * `status-notice` and then a frame; the seam waits until the page has received a frame after the
 * notice (its `events` probe, registered after the renderer's own listeners), then two animation
 * frames, and only then samples. The replay cut cases assert `events=notice,frame`, so a report
 * taken between the two would fail here rather than pass on the notice's own first paint.
 *
 * MUTATIONS, MEASURED 2026-12-27, each against the rest green: (a) the renderer's contextmenu
 * listener without its `preventDefault` -- ALL STILL PASS, the right-press case included (Electron
 * shows no menu without a handler, so the press reaches the extend either way; that listener's
 * cover is not this harness); (b) `selectionKey('cut')` skipping its `copyByChord()` -- the four
 * cut cases fail on the clipboard (the sentinel); (c) main's `open` dep a no-op -- the URL-on case
 * fails on its `open-seam:` line; (d) `paint` not drawing the notice -- the two replay cut cases
 * fail on `amber=0`, the global still set.
 *
 * MEASURED 2026-12-28, the two geometry-notice cases: main's startup `notify(modelNote)` and
 * `onGeometry`'s `notice: notify` both routed back to `fail` -- both cases fail (`notice ... got
 * none`, `amber ... got 0`; the Model case also `events ... got none`, its font switch refused
 * under `messageUp`), the other 14 still pass.
 */
const ROW0 = ' SEE https://example.com/x NOW ABCDEF';
/**
 * THE MODEL A SELX CASE RUNS (`kase.model`, else this), 2026-12-28: a COLOR one, unlike `ARGV`'s
 * `3278-2-E`. An explicit `3278-` model's one-per-run notice now goes on the status line, where it
 * stays until a key or a press, so `Edit -> Select All` (no key, no press) read it as its notice.
 * The two geometry-notice cases at the end ask for the mono ones they need.
 */
const SELX_MODEL = '3279-2-E';
const MONO_NOTICE = '-model 3278-2-E now means a mono 3278, as in x3270; for color use 3279-2-E';
const RESET_NOTICE = 'oversize is now None: model 3278-4 has no extended data stream; pick 3278-4-E for an oversize'
  + ' -- -model 3278-4 now means a mono 3278, as in x3270; for color use 3279-4';
const HOST_ROW0 = ' HELLO TN3270';
const NOT_CONNECTED = 'copied, not cut: not connected';
const SELX_CASES = [
  {
    label: 'a right press extends the drag to its cell, and PRIMARY gets the extended text',
    steps: 'drag:0:31:0:33,right:0:36',
    want: { rect: '0,31,0,36', clipboard: SENTINEL, primary: 'ABCDEF', row0: ROW0, mdt: [], notice: null },
  },
  {
    label: 'Shift+Right twice grows the drag by two cells',
    steps: 'drag:0:31:0:33,key:Shift+Right,key:Shift+Right',
    want: { rect: '0,31,0,35', clipboard: SENTINEL, primary: 'ABCDE', row0: ROW0, mdt: [], notice: null },
  },
  {
    label: 'Shift+Right with nothing selected starts from the cursor (address 0)',
    steps: 'key:Shift+Right',
    want: { rect: '0,0,0,1', clipboard: SENTINEL, primary: ' S', row0: ROW0, mdt: [], notice: null },
  },
  {
    label: 'Ctrl+Shift+A selects the whole screen, not the OIA',
    steps: 'key:Ctrl+Shift+A',
    want: { rect: '0,0,23,79', clipboard: SENTINEL, row0: ROW0, mdt: [], notice: null },
  },
  {
    label: 'Edit -> Select All does the same',
    steps: 'menu:select-all',
    want: { rect: '0,0,23,79', clipboard: SENTINEL, row0: ROW0, mdt: [], notice: null },
  },
  {
    label: 'Escape unselects',
    steps: 'key:Ctrl+Shift+A,key:Escape',
    want: { rect: 'none', clipboard: SENTINEL, row0: ROW0, mdt: [], notice: null },
  },
  {
    label: 'Edit -> Unselect does the same',
    steps: 'key:Ctrl+Shift+A,menu:unselect',
    want: { rect: 'none', clipboard: SENTINEL, row0: ROW0, mdt: [], notice: null },
  },
  {
    label: 'Ctrl+Shift+X on a replay copies, refuses to blank, and the notice is drawn after the frame',
    steps: 'drag:0:31:0:36,key:Ctrl+Shift+X',
    want: { rect: 'none', clipboard: 'ABCDEF', row0: ROW0, mdt: [], notice: NOT_CONNECTED, amber: true },
    events: 'notice,frame', logs: ['cut: refused'],
  },
  {
    label: 'Edit -> Cut on a replay does the same',
    steps: 'drag:0:31:0:36,menu:cut',
    want: { rect: 'none', clipboard: 'ABCDEF', row0: ROW0, mdt: [], notice: NOT_CONNECTED, amber: true },
    events: 'notice,frame', logs: ['cut: refused'],
  },
  {
    label: 'Ctrl+Shift+X against a host copies, blanks the field and sets its MDT',
    host: true, steps: 'drag:0:21:0:25,key:Ctrl+Shift+X',
    want: { rect: 'none', clipboard: 'CUTME', row0: HOST_ROW0, mdt: [20], notice: null },
    events: 'frame', logs: ['cut: blanked'],
  },
  {
    label: 'Edit -> Cut against a host does the same',
    host: true, steps: 'drag:0:21:0:25,menu:cut',
    want: { rect: 'none', clipboard: 'CUTME', row0: HOST_ROW0, mdt: [20], notice: null },
    events: 'frame', logs: ['cut: blanked'],
  },
  {
    label: 'Select URL off: a double click on the URL takes the word and opens nothing',
    steps: 'dbl:0:15',
    want: { rect: '0,13,0,19', clipboard: SENTINEL, primary: 'example', row0: ROW0, mdt: [], notice: null },
    logs: [],
  },
  {
    label: 'Select URL on: a double click on the URL takes all of it and opens it once',
    steps: 'dbl:0:15', argv: ['-selecturl'],
    want: { rect: '0,5,0,25', clipboard: SENTINEL, primary: 'https://example.com/x', row0: ROW0, mdt: [], notice: null },
    logs: ['open-seam: https://example.com/x'],
  },
  {
    label: 'Select URL on: a double click in a hidden field opens nothing',
    steps: 'dbl:1:10', argv: ['-selecturl'],
    want: { rect: '1,0,1,79', clipboard: SENTINEL, primary: PRIMARY_SENTINEL, row0: ROW0, mdt: [], notice: null },
    logs: [],
  },
  /*
    THE GEOMETRY NOTICES ON THE STATUS LINE, 2026-12-28: through `fail()` until then, the red
    full-screen message the next frame wiped. Each ends with a View -> Font switch, which sends a
    new atlas and a FRAME and is neither a key nor a press, so the amber is read after a frame the
    notice had to survive. (A `fail()` route also sets `messageUp`, which refuses that View step.)
  */
  {
    label: 'the startup mono-model notice is on the status line, through the first frame and a font switch',
    model: '3278-2-E', steps: 'menu:font:3270-20',
    want: { rect: 'none', clipboard: SENTINEL, row0: ROW0, mdt: [], notice: MONO_NOTICE, amber: true },
    events: 'frame',
  },
  {
    label: 'Model -> 3278-4 under -oversize auto: the reset (and mono) notice is on the status line after a frame',
    argv: ['-oversize', 'auto'], steps: 'menu:model:3278-4,menu:font:3270-20',
    want: { rect: 'none', clipboard: SENTINEL, row0: ROW0, mdt: [], notice: RESET_NOTICE, amber: true },
    events: 'notice,frame',
  },
];

/** A JSON string in the report: quotes and backslash escapes included, so a `"` inside cannot end it. */
const JSTR = '"(?:[^"\\\\]|\\\\.)*"';
const SELX_LINE = new RegExp(`^selx: rect=(\\S+) clipboard=(${JSTR}) primary=(${JSTR}|\\(none\\)) `
  + `row0=(${JSTR}) mdt=(\\[[0-9,]*\\]) notice=(none|${JSTR}) amber=(-?\\d+)$`);

/** Compares one run's output with a selx case; returns the failure lines, empty for a pass. */
function judgeSelx(out, kase) {
  const lines = out.split('\n');
  const line = lines.find((l) => l.startsWith('selx: rect='));
  if (line === undefined) {
    return ['no selx: rect= line (seam never ran)', ...lines.filter((l) => l !== '').slice(-6)];
  }
  const m = SELX_LINE.exec(line.trim());
  if (m === null) return [`unparsed: ${line.trim()}`];
  const [, rect, clipboard, primary, row0, mdt, notice, amber] = m;
  const w = kase.want;
  const problems = [];
  const eq = (name, got, want) => { if (got !== want) problems.push(`${name}: want ${want}, got ${got}`); };
  eq('rect', rect, w.rect);
  eq('clipboard', clipboard, JSON.stringify(w.clipboard));
  if (!linux) eq('primary', primary, '(none)');
  else if (w.primary !== undefined) eq('primary', primary, JSON.stringify(w.primary));
  eq('row0', row0, JSON.stringify(w.row0));
  eq('mdt', mdt, JSON.stringify(w.mdt));
  eq('notice', notice, w.notice === null ? 'none' : JSON.stringify(w.notice));
  if (w.amber === true ? !(Number(amber) > 0) : amber !== '0') {
    problems.push(`amber: want ${w.amber === true ? '> 0 (the notice drawn on the OIA row)' : '0'}, got ${amber}`);
  }
  if (kase.events !== undefined) {
    const ev = lines.find((l) => l.startsWith('selx: events='))?.slice('selx: events='.length).trim();
    eq('events', ev, kase.events);
  }
  const gotLogs = lines.filter((l) => /^(cut|open-seam): /.test(l)).map((l) => l.trim());
  const wantLogs = kase.logs ?? [];
  if (JSON.stringify(gotLogs) !== JSON.stringify(wantLogs)) {
    problems.push(`want log: ${JSON.stringify(wantLogs)}`, `got log:  ${JSON.stringify(gotLogs)}`);
  }
  return problems;
}

/**
 * One selx case. ASYNC `spawn` for both kinds, for `hostCase`'s reason: the host lives in this
 * process. A host case waits for `HELLO TN3270` through the keys seam, which also makes the run quit.
 */
async function selxCase(kase) {
  const host = kase.host ? await startHost({ screen: CUT_SCREEN }) : undefined;
  try {
    const env = guiEnv({
      TN3270_GUI_REPLAY: host === undefined ? selxTrace : '',
      TN3270_GUI_KEYS: host === undefined ? '' : 'wait:HELLO TN3270', TN3270_GUI_WAIT_MS: '10000',
      TN3270_GUI_SELECT: '', TN3270_GUI_CLICK: '', TN3270_GUI_MIDDLE: '', TN3270_GUI_SHOT: '',
      TN3270_GUI_CLICKS: '', TN3270_GUI_TRANSFER: '', TN3270_GUI_URL: '', TN3270_GUI_CONNECT: '',
      TN3270_GUI_SELX: kase.steps, TN3270_GUI_OPEN_LOG: '1',
    });
    const target = host === undefined ? '127.0.0.1:1' : `127.0.0.1:${host.port}`;
    const argv = [...ARGV.slice(0, -1), kase.model ?? SELX_MODEL];
    const child = spawn(electron, [main, ...argv, ...(kase.argv ?? []), target],
      { stdio: ['ignore', 'pipe', 'pipe'], env });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const exit = await new Promise((resolve) => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({ code: null, signal: 'timeout' }); }, 90_000);
      child.on('exit', (code, signal) => { clearTimeout(timer); resolve({ code, signal }); });
      child.on('error', (e) => { clearTimeout(timer); resolve({ code: null, signal: `spawn error: ${e.message}` }); });
    });
    // `CASES`'s ordered bails: a signal before a status, so a crash cannot pass on intact stdout.
    const problems = [];
    if (exit.signal !== null) problems.push(`died on ${exit.signal}`);
    else if (exit.code !== 0) problems.push(`exited ${exit.code}`);
    if (host !== undefined && !out.includes('keys: saw "HELLO TN3270"')) {
      problems.push('the host screen never painted (no keys: saw "HELLO TN3270")');
    }
    problems.push(...judgeSelx(out, kase));
    console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'} ${kase.label}`);
    for (const p of problems) console.log(`       ${p}`);
    return problems.length === 0;
  } finally {
    await host?.close();
  }
}
let selxFailures = 0;
for (const kase of SELX_CASES) {
  if (!(await selxCase(kase))) selxFailures++;
}
console.log(`${SELX_CASES.length - selxFailures}/${SELX_CASES.length} selection-extras cases passed`);
process.exit(failures === 0 && clickFailures === 0 && selxFailures === 0 ? 0 : 1);
