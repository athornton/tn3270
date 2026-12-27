#!/usr/bin/env node
/**
 * Middle-click paste, Shift-Insert and the two paste modes under Xvfb, against a fake host: does
 * a real gesture paste the RIGHT selection, and do the modes differ on a real window?
 *
 * ## WHAT THIS COVERS THAT NOTHING ELSE CAN
 *
 * The renderer's middle `mouseup` listener and Shift-Insert's `keydown` (`renderer.ts` throws
 * outside a browser, so no vitest file can run a line of it), the IPC hop, main's
 * `insertSelection` arm and the real clipboard reads (`main.ts` cannot be imported, and vitest
 * cannot load electron), and Edit -> Paste's menu handler. `insertSelection.test.ts` covers
 * `handleInsertSelection` against a fake clipboard; this is the only run of it against
 * Electron's.
 *
 * ## HOW
 *
 * main's `TN3270_GUI_MIDDLE` seam (`maybeMiddle`) seeds PRIMARY (Linux) and CLIPBOARD with two
 * texts that start with different letters -- `PRIMARY\nSELECTION` and `CLIPBOARD\nTEXT`, so P
 * (`d7`) or C (`c3`) after the first SBA says which was pasted -- then presses, keys or clicks
 * the menu, and types Enter. The host's records are the evidence: each `want` below is s3270's
 * record for the same text at the same cursor, from `scripts/paste-s3270.mjs`'s `gui harness`
 * cases (2026-12-24, ours SAME), and Edit -> Paste's are its case 1 and case 2. A record that
 * equals ANOTHER seed's is named as that seed, so a paste from the wrong selection says which
 * one it got.
 *
 * MUTATION TO PROVE IT, run 2026-12-24: make `insertSelection.ts`'s Linux branch read
 * `clipboard.readText()`. The press, Alt and Shift-Insert cases fail naming `CLIPBOARD's seed`
 * (`insertSelection.test.ts` fails 4 of its 12 too, against its fake clipboard; this is the run
 * against Electron's).
 *
 * A HOST, NOT A REPLAY: a replayed Session is never in 3270 mode, and only an AID record shows
 * what reached the fields. `startHost` is 127.0.0.1 port 0; the keys seam's `wait:` holds the
 * gestures until `HELLO TN3270` is painted, and every case checks the `keys: saw` line, so the
 * case expecting NO record cannot pass on a client that never painted.
 */
import { spawn } from 'node:child_process';
import { PASTE_SCREEN, startHost } from '../../../scripts/smoke-lib.mjs';
import { electron, ensureDisplay, guiEnv, guiMain, guiMainLabel, staleness } from './xvfb.mjs';

const main = guiMain();
console.log(`entry: ${guiMainLabel()}`);

/** `select.mjs`'s staleness check, for `keys.mjs`'s reason: nothing here builds dist/ or app/. */
{
  const problem = staleness(main, ['gui', 'canvas']);
  if (problem !== undefined) {
    console.log(`FAIL ${problem.why}`);
    console.log(`     ${problem.fix}`);
    process.exit(1);
  }
}

/** `select.mjs`'s argv, for its reasons: without `-insecure` a run HANGS on TLS; no GL here. */
const ARGV = ['--no-sandbox', '--disable-gpu', '-insecure', '-model', '3278-2-E'];

/** PRIMARY exists on Linux alone; elsewhere the press and Shift-Insert paste CLIPBOARD. */
const linux = process.platform === 'linux';

/**
 * s3270's records (paste-s3270.mjs, `MoveCursor(3,11)` = PASTE_SCREEN's IC for the seeds,
 * `MoveCursor(3,1)` for the form), keyed by what was pasted. Margined: line 2 lands at (4,11),
 * `11 c5 4b`. `-nomargin`: the `\n` goes to (4,0), a protected attribute, and line 2 is lost.
 */
const RECORDS = {
  "PRIMARY's seed": '7d c5 d4 11 c3 7b d7 d9 c9 d4 c1 d9 e8 11 c5 4b e2 c5 d3 c5 c3 e3 c9 d6 d5',
  "PRIMARY's seed, -nomargin": '7d c5 c9 11 c3 7b d7 d9 c9 d4 c1 d9 e8',
  "CLIPBOARD's seed": '7d c5 4f 11 c3 7b c3 d3 c9 d7 c2 d6 c1 d9 c4 11 c5 4b e3 c5 e7 e3',
  "CLIPBOARD's seed, -nomargin": '7d c5 c4 11 c3 7b c3 d3 c9 d7 c2 d6 c1 d9 c4',
  'the form, overlay on': '7d c5 4e 11 c3 7b c1 c2 c3 11 c5 4b c4 c5 c6',
};
const nameOf = (hex) => Object.entries(RECORDS).find(([, h]) => h === hex)?.[0];
const SELECTION = linux ? "PRIMARY's seed" : "CLIPBOARD's seed";
/** (10,40) = 840 in 12-bit form: 840>>6 = 13 is `4d`, 840&63 = 8 is `c8`. */
const PRESSED_CURSOR = '4d c8';

const CASES = [
  /*
    The press at (10,40), off every field, with the cursor at the IC (3,11): the paste goes to
    the CURSOR, and the press does not move it (x3270's insert-selection moves nothing). On Linux
    PRIMARY, and NOT the clipboard: the two seeds differ from their first byte.
  */
  {
    label: `a middle press pastes ${SELECTION} at the cursor`,
    middle: '10,40,enter', gesture: 'press', records: [RECORDS[SELECTION]],
  },
  /* Alt on the press and release: `margin: false`, x3270's `-nomargin` (fb-x3270:204). */
  {
    label: `an Alt-middle press pastes ${SELECTION} with -nomargin`,
    middle: '10,40,alt+enter', gesture: 'press', records: [RECORDS[`${SELECTION}, -nomargin`]],
  },
  /*
    Edit -> Paste (`onPaste`) of the region `NAME ===> ABC\nADDR ===> DEF` with the cursor at
    (3,1), placed by click 1: overlay (the default) skips the protected labels and fills the two
    fields; with `-nooverlaypaste` the first character lands on a protected cell, the paste is
    refused and the keyboard locks, so Enter sends nothing (b3270 -clear overlayPaste: no
    record). The pair proves the modes differ on a real window.
  */
  {
    label: 'Edit -> Paste, overlay on, fills the fields around the labels',
    click: '3,1,1', middle: 'menu,form+enter', gesture: 'menu', records: [RECORDS['the form, overlay on']],
  },
  {
    label: 'Edit -> Paste under -nooverlaypaste is refused at the protected label',
    click: '3,1,1', middle: 'menu,form+enter', gesture: 'menu', argv: ['-nooverlaypaste'], records: [],
  },
  /*
    Ctrl-Shift-V (2026-12-27): Edit -> Paste on macOS, through the renderer's `claimsPasteChord`,
    the `paste-chord` message and the menu's own `onPaste`. `TN3270_GUI_CHORD_PLATFORM=darwin`
    states macOS for the chord alone, so this runs on Linux. The same pair as the menu's, so the
    modes are proved to be Edit -> Paste's: the form fills around the labels with overlay on, and
    `-nooverlaypaste` refuses it. Then the chord WITHOUT the seam, the Linux GUI, where Edit ->
    Paste's accelerator IS `Ctrl+Shift+V`: the page leaves the keystroke unclaimed and the
    accelerator pastes it, ONCE. MEASURED 2026-12-27 (Electron 44, Xvfb): a sendInputEvent'd
    `Ctrl+Shift+V` the page does not `preventDefault()` DOES reach the menu accelerator, and one the
    page claims does not -- so a renderer that wrongly claimed the chord here would cancel the
    accelerator, main's `pasteChordRoute` would drop the `paste-chord` off darwin, and this case
    would see no record. (The native `paste` event it also raises is inert: no listener on `file:`.)
  */
  {
    label: 'Ctrl-Shift-V as on macOS is Edit -> Paste, overlay on',
    click: '3,1,1', middle: 'ctrlshiftv,form+enter', gesture: 'ctrlshiftv',
    env: { TN3270_GUI_CHORD_PLATFORM: 'darwin' }, records: [RECORDS['the form, overlay on']],
  },
  {
    label: 'Ctrl-Shift-V as on macOS, under -nooverlaypaste, is refused at the protected label',
    click: '3,1,1', middle: 'ctrlshiftv,form+enter', gesture: 'ctrlshiftv',
    env: { TN3270_GUI_CHORD_PLATFORM: 'darwin' }, argv: ['-nooverlaypaste'], records: [],
  },
  {
    label: `Ctrl-Shift-V on ${process.platform} as it is pastes once (off macOS: the menu accelerator, not the page)`,
    click: '3,1,1', middle: 'ctrlshiftv,form+enter', gesture: 'ctrlshiftv',
    env: { TN3270_GUI_CHORD_PLATFORM: '' }, records: [RECORDS['the form, overlay on']],
  },
  /*
    Shift-Insert: the press's paste through the keyboard, and NOT plain Insert's insert-mode
    toggle (the seam reads the OIA's insert indicator after it).
  */
  {
    label: `Shift-Insert pastes ${SELECTION}, and insert mode stays off`,
    middle: 'shiftinsert,enter', gesture: 'shiftinsert', records: [RECORDS[SELECTION]],
  },
];

async function runCase(kase) {
  const host = await startHost({ screen: PASTE_SCREEN });
  try {
    const child = spawn(electron, [main, ...ARGV, ...(kase.argv ?? []), `127.0.0.1:${host.port}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: guiEnv({
        TN3270_GUI_REPLAY: '', TN3270_GUI_SELECT: '', TN3270_GUI_SHOT: '', TN3270_GUI_CLICKS: '',
        TN3270_GUI_TRANSFER: '', TN3270_GUI_URL: '', TN3270_GUI_CONNECT: '',
        TN3270_GUI_KEYS: 'wait:HELLO TN3270', TN3270_GUI_WAIT_MS: '10000',
        TN3270_GUI_CLICK: kase.click ?? '',
        TN3270_GUI_MIDDLE: kase.middle,
        TN3270_GUI_CHORD_PLATFORM: '',
        ...(kase.env ?? {}),
      }),
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    // `select.mjs`'s host cases: async spawn so this process's host can answer, killed BY PID on
    // overrun, and a spawn error resolves so the `finally` still closes the host.
    const exit = await new Promise((resolve) => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({ code: null, signal: 'timeout' }); }, 60_000);
      child.on('exit', (code, signal) => { clearTimeout(timer); resolve({ code, signal }); });
      child.on('error', (e) => { clearTimeout(timer); resolve({ code: null, signal: `spawn error: ${e.message}` }); });
    });
    const recs = host.records()
      .map((r) => [...r].map((b) => b.toString(16).padStart(2, '0')).join(' '));
    const problems = [];
    if (exit.signal !== null) problems.push(`died on ${exit.signal}`);
    else if (exit.code !== 0) problems.push(`exited ${exit.code}`);
    if (!out.includes('keys: saw "HELLO TN3270"')) problems.push('the host screen never painted (no keys: saw "HELLO TN3270")');
    const line = out.split('\n').find((l) => l.startsWith('middle:'));
    const m = line === undefined ? null : /^middle: sent (\S+) insert=(on|off) native=(.*)$/.exec(line.trim());
    if (m === null) {
      problems.push(`no middle: sent line (the seam never ran, or refused the spec): ${line ?? '(none)'}`);
    } else {
      if (m[1] !== kase.gesture) problems.push(`gesture: want ${kase.gesture}, got ${m[1]}`);
      if (m[2] !== 'off') problems.push('the OIA insert indicator is ON after the gesture');
      const native = JSON.parse(m[3]);
      // NATIVE `paste` EVENTS ARE PRINTED, NOT JUDGED. MEASURED 2026-12-24 under Xvfb (Electron
      // 44): a middle press raises ONE native `paste` on the document on Linux (Chromium's own
      // middle-click paste), and Shift-Insert none. It is inert: the GUI installs no `paste`
      // listener (`forwardPaste` refuses `file:`), and the record check below is what would see a
      // second paste -- doubled text in the fields. A pass here with `paste: 1` is that proof.
      // Widening `forwardPaste`'s gate would give that event a listener: rerun this then.
      if (native.scroll.some((v) => v !== 0)) problems.push(`the page scrolled: ${JSON.stringify(native.scroll)}`);
      if (native.selection !== '') problems.push(`a DOM selection appeared: ${JSON.stringify(native.selection)}`);
      console.log(`     native: ${m[3]}`);
    }
    if (out.includes('paste failed:')) problems.push(out.split('\n').find((l) => l.startsWith('paste failed:')));
    if (JSON.stringify(recs) !== JSON.stringify(kase.records)) {
      problems.push(`host's records: want ${JSON.stringify(kase.records.map((r) => nameOf(r) ?? r))}`,
        `got ${JSON.stringify(recs.map((r) => nameOf(r) ?? r))}`);
    }
    // THE CURSOR IS NOT WHERE THE PRESS WAS: said by name, though the record check above covers it.
    if (kase.gesture === 'press' && recs.some((r) => r.startsWith(`7d ${PRESSED_CURSOR}`))) {
      problems.push('the press moved the cursor to (10,40)');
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
console.log(`\n${CASES.length - failures}/${CASES.length} paste cases passed`);
process.exit(failures === 0 ? 0 : 1);
