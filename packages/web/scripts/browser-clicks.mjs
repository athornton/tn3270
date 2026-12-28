#!/usr/bin/env node
/**
 * Keypad guard for the WEB GATEWAY, under Xvfb: does clicking the overlay reach the host?
 *
 * ## WHAT THIS COVERS THAT NOTHING ELSE CAN
 *
 * The web keypad is a DOM OVERLAY over the canvas, built by the shared `createKeypadUi` and
 * toggled client-side. Three separate things have to work for a press to reach the gateway, and
 * before this harness existed NOTHING exercised any of them in a browser:
 *
 *  1. `Ctrl+K` reaching `bridgecore.ts`'s interception rather than the socket, and the overlay
 *     becoming visible. `browser-keys.mjs` can only assert the ABSENCE of a `toggleKeypad` on the
 *     wire -- which is necessary, and says nothing about whether anything appeared on screen.
 *  2. `index.html`'s IMPORT MAP resolving `@tn3270/canvas` and `@tn3270/frontend`, and
 *     `httpstatic.ts` actually serving all five modules behind them. MEASURED: one missing entry
 *     (`keypadOverlay.js`) made `bridge.js` fail to load entirely, so `window.tn3270` was never
 *     assigned and the error surfaced in RENDERER.JS -- `Cannot read properties of undefined
 *     (reading 'onAtlas')`, naming the wrong file. Unit tests cannot see a 404.
 *  3. A clicked button's action crossing the WebSocket and being applied by the gateway.
 *
 * `clicks.mjs` is the Electron twin of this and covers none of it: that one drives a separate
 * `BrowserWindow` loading from `file://`, where the import map's `../frontend/dist/...` paths are
 * real directories. A SERVED page's `..` is a URL the server must answer, which is the whole
 * difference and exactly where this harness earns its keep.
 *
 * ## AND A SECOND PHASE, FOR THE TRANSFER FORM, BECAUSE FIVE MUTANTS SURVIVED EVERYTHING
 *
 * Task 8's review ran 8 mutants against the full gate AND all three browser harnesses
 * (2026-10-07). **Five survived**, including two that disable the feature outright:
 * `showTransfer: () => {}` (the `Xfer` button wired to nothing), `onTransfer` dropping every
 * message (no progress, no data, no ending), `submit`'s nothing-staged guard returning
 * `{ok:true}` (a DATA-LOSS guard -- see `transferBoot.ts`), a deleted `fileInput.oncancel`, and
 * `position: static` on the overlay. Each was build-clean with every test green, `browser-shot`
 * 1/1 and this harness's own first phase 9/9.
 *
 * What the earlier cover amounted to was LIVENESS, not function: that the modules are served and
 * that `bridge.js` finishes evaluating with every element present. Real, and it closes the
 * blank-window class -- but the entire browser half of the transfer feature could have been
 * reverted to no-ops and nothing in the repository would have noticed. `TRANSFER_CHECKS` below is
 * those five survivors by name, plus the checks the receive's DOWNLOAD added later (2026-11-12):
 * there is no Save button, a receive draws no Local file field and no Browse, a completed receive
 * downloads ONCE under the name derived from the host file with the bytes the gateway sent, and
 * a receive canceled between its last chunk and its ending downloads nothing.
 *
 * ## ALL SIX MUTANTS NOW DIE, AND EACH WAS RE-RUN RATHER THAN REASONED ABOUT
 *
 * Measured 2026-10-07, one mutant at a time, each with `npm run build` CHECKED before the run --
 * because a deleted guard often produces a `TS18048` and a failed build, while `tsc` still emits
 * JavaScript, so a run that ignores the build result scores it against stale `dist/` and reports
 * green. Every mutant below was therefore applied SEMANTICALLY (the guard returns the wrong
 * answer) rather than by deletion, and every build came back 0. Baseline: 9/9 and 7/7.
 *
 *   `bridge.ts  showTransfer: () => {}`                   build 0, 1/7   (overlay FAILED)
 *   `bridge.ts  onTransfer: () => {}`                     build 0, 5/7   (liveRefusal, progress)
 *   `transferBoot.ts  nothing-staged arm -> {ok:true}`    build 0, 4/7   (noFile FAILED)
 *   `transferBoot.ts  fileInput.oncancel deleted`         build 0, 6/7   (browseCancel ONLY)
 *   `ui.css  #transfer-overlay { position: static }`      build 0, 2/7   (viewport FAILED)
 *   `index.html  Save without the `disabled` attribute`   build 0, 6/7   (saveDisabled ONLY)
 *
 * THE LAST ROW IS HISTORY: the Save button was removed on 2026-11-12, when a receive started
 * downloading itself on completion, and `saveDisabled` went with it. `noSave` asserts the button
 * is gone, `localFileByDirection` that a receive draws no Local file and no Browse, and
 * `download` / `cancelRace` cover the route that replaced Save. Each of those four was mutated
 * on 2026-11-12, one at a time with the build checked, and the measurements are in their table
 * entries below; three of the four were surgical (22/23, the named check only).
 *
 * THE COLLATERAL FAILURES ARE EXPECTED AND THEY ARE NOT THE PROOF. `showTransfer` and `position:
 * static` both make the FORM unreachable, so every later check that needs to click it fails too;
 * what proves each mutant is the named check in the right-hand column, which is why those are
 * listed. The two SURGICAL rows are the interesting evidence -- `oncancel` and the `Save`
 * attribute each reddened exactly one check and left the other six green, so neither assertion is
 * passing by accident of some other check's side effects.
 *
 * ## AND IT FOUND A LIVE BUG ON ITS FIRST RUN, WHICH IS NOT ONE OF THE FIVE
 *
 * **IT FOUND A LIVE BUG ON ITS FIRST RUN, AND THAT BUG IS NOW FIXED.** Keystrokes aimed at the
 * transfer form's text fields did not reach them; they went to the HOST. `renderer.ts`'s
 * `window.addEventListener('keydown', ...)` saw events targeted at `#transfer-localFile`,
 * `actionForKey` claimed any single-code-point key as `{kind:'type'}` without knowing what was
 * focused, and the `e.preventDefault()` that followed suppressed the character -- so the field
 * stayed empty and the letter crossed the socket. Proved three ways, including
 * `action: {"kind":"type","text":"a"}` in this harness's own gateway log for a letter typed into a
 * text field.
 *
 * The fix is in `renderer.ts`: the listener now returns early for an INPUT/TEXTAREA/SELECT or
 * contenteditable target, before `actionForKey` is consulted. It is checked THERE rather than in
 * `keys.ts` because `KeyLike` is deliberately DOM-free -- six scalar fields and no target, which
 * is what lets its cases run with no jsdom.
 *
 * AND THE FIX IS WHAT MADE THIS HARNESS HONEST. The first version of `typeChar` needed an explicit
 * CDP `char` event to get a character into a field at all -- an event a physical keyboard would
 * not produce given that `preventDefault`. With the bug fixed these seven checks pass 7/7 on a
 * plain `keyDown`/`keyUp` pair, so what they prove is now what an operator would experience. See
 * `typeChar`.
 *
 * A SEVENTH MUTANT WAS RUN FOR THE OTHER HALF OF THE QUESTION -- not "does a check fail?" but
 * "does this phase diagnose its own inability to run?". `transferBoot.js` removed from
 * `httpstatic.ts`'s served table (build 0) gave phase one's existing `NO BUTTON` bail plus
 * `the served page never assigned window.tn3270, so bridge.js did not load` and `0/7`. That names
 * BRIDGE.JS, which is the file at fault -- where the renderer's own complaint on that mutant is
 * `Cannot read properties of undefined (reading 'onAtlas')`, naming `renderer.js` instead. The
 * misdirection `httpstatic.ts:94-100` records is therefore not repeated here.
 *
 * `transferBoot.ts` is the file this phase exists for. Since 2026-11-12 it has a unit test,
 * `packages/web/test/transferBoot.test.ts`, which drives `bootTransfer` over a small hand-made fake
 * document (vitest's `environment` is `'node'` and jsdom is not a dependency). That test pins the
 * receive's derived name and its single download; it cannot click real elements, lay out a page or
 * reach a real download manager, which is what this phase is for.
 *
 * ## IT CLICKS BY LABEL
 *
 * `TN3270_GUI_CLICKS` takes LABELS and main queries `button[data-label=...]`, so each case says
 * "the button drawn `FldMk` sends `fieldMark`". A coordinate list would be a second copy of the
 * layout that passes while the layout is wrong.
 *
 * Not in `npm test`; run it by hand, like its neighbors:
 *
 *     node packages/web/scripts/browser-clicks.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { electron, guiEnv } from '../../gui/scripts/xvfb.mjs';
import { KNOWN_MODELS, TERMINAL_TYPE } from '../../core/dist/index.js';
import { LIGHTPEN_SCREEN, startHost } from '../../../scripts/smoke-lib.mjs';

/*
  THE PICKER'S EXPECTED RADIOS, DERIVED FROM CORE RATHER THAN WRITTEN DOWN. These were the literals
  10 and `3278-2-E` until 2026-12-18, when both had been stale since core gained the 3279 models
  (7973740: sixteen models, and IBM-3279-2-E as the default), and `picker`/`pickerClosed` had
  failed on `main` ever since with every behavioral part passing. One radio per model, plus None
  and Auto: this gateway has no `-oversize`, so there is no startup size. The checked model is the
  default terminal type without its `IBM-` prefix.
*/
const PICKER_RADIOS = Object.keys(KNOWN_MODELS).length + 2;
const DEFAULT_MODEL = TERMINAL_TYPE.replace(/^IBM-/, '');

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const guiMain = join(repo, 'packages', 'gui', 'dist', 'main.js');
const webMain = join(repo, 'packages', 'web', 'dist', 'main.js');
const trace = join(repo, 'packages', 'fixtures', 'traces', 'synthetic-ispf-like.trace');

/**
 * THE GATEWAY'S OWN ENCODER, imported from `dist/` rather than reimplemented here.
 *
 * Phase two feeds three server messages into the page's socket (see `TRANSFER_CHECKS`), and they
 * must be byte-identical to what `main.ts` would put on the wire: zlib-wrapped deflate of the JSON,
 * with `transferData`'s bytes base64'd the one way `protocol.ts` does it. A hand-rolled copy here
 * would be a second encoder that could pass while the real one was wrong -- the same argument this
 * file's own header makes against a coordinate list standing in for the layout.
 *
 * FROM `dist/`, LIKE EVERYTHING ELSE THIS HARNESS RUNS, and the staleness check below covers it.
 */
const { encodeServerMessage } = await import(join(repo, 'packages', 'web', 'dist', 'protocol.js'));

/**
 * THE STATUS-LINE NOTICE'S AMBER, from the module that draws it (`canvas/src/statusNotice.ts`), so
 * the pixel witness below cannot drift from the painter. 2026-12-27.
 */
const { NOTICE_BACKGROUND_RGB } = await import(join(repo, 'packages', 'canvas', 'dist', 'statusNotice.js'));

/**
 * A PAGE EXPRESSION: where the notice's amber is on the canvas RIGHT NOW, as
 * `{ notice, oia, above, oiaTop }` -- `notice` the page's own `__tn3270Notice()`, `oia` the amber
 * pixels at or below the OIA row's top edge and `above` the amber pixels on the screen region.
 *
 * THE PIXELS ARE THE WITNESS, THE GLOBAL IS NOT ENOUGH: a notice that is set but not drawn (a
 * `paint` that lost its `drawNotice`) satisfies the global and shows the operator nothing. The
 * OIA's top edge is the renderer's own geometry, walked through `__tn3270CellCenter` (null past
 * the last screen row), so this holds no copy of the layout. The canvas sits at the viewport
 * origin and its backing store is 1:1 with CSS pixels (`renderer.ts`'s `paint`), so a cell center
 * is a canvas coordinate.
 */
const NOTICE_PIXELS_JS = `(() => {
  const c = document.querySelector('#screen');
  const at = (r) => window.__tn3270CellCenter(r, 0);
  if (c === null || at(0) === null || at(1) === null) return JSON.stringify({ problem: 'no frame drawn' });
  let r = 0;
  while (at(r + 1) !== null) r += 1;
  const ch = at(1).y - at(0).y;
  const oiaTop = Math.round(at(r).y + ch / 2);
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const [R, G, B] = ${JSON.stringify(NOTICE_BACKGROUND_RGB)};
  let oia = 0;
  let above = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] !== R || d[i + 1] !== G || d[i + 2] !== B) continue;
    if (Math.floor(i / 4 / c.width) >= oiaTop) oia += 1; else above += 1;
  }
  return JSON.stringify({ notice: window.__tn3270Notice(), oia, above, oiaTop });
})()`;

/**
 * A PAGE EXPRESSION: the SCREEN region's pixels RIGHT NOW, as `{ hash, nonBlack, red }` -- every row
 * above the OIA's top edge (found as `NOTICE_PIXELS_JS` finds it), `hash` an FNV-1a over their
 * RGBA, `nonBlack` the pixels that are not pure black, and `red` the pixels in the old full-screen
 * message's `#ff5555`. 2026-12-28, for the "copy failed" notice: a screen still drawn under it
 * hashes as it did before the copy, where the message it replaced blacked the canvas out and
 * wrote red text over it. The selection's inverse video is part of the screen, so an equal hash
 * also says the highlight is unchanged.
 */
const SCREEN_PIXELS_JS = `(() => {
  const c = document.querySelector('#screen');
  const at = (r) => window.__tn3270CellCenter(r, 0);
  if (c === null || at(0) === null || at(1) === null) return JSON.stringify({ problem: 'no frame drawn' });
  let r = 0;
  while (at(r + 1) !== null) r += 1;
  const ch = at(1).y - at(0).y;
  const oiaTop = Math.min(c.height, Math.round(at(r).y + ch / 2));
  const d = c.getContext('2d').getImageData(0, 0, c.width, oiaTop).data;
  let hash = 0x811c9dc5;
  let nonBlack = 0;
  let red = 0;
  for (let i = 0; i < d.length; i += 4) {
    for (let k = 0; k < 4; k += 1) hash = Math.imul(hash ^ d[i + k], 0x01000193) >>> 0;
    if (d[i] !== 0 || d[i + 1] !== 0 || d[i + 2] !== 0) nonBlack += 1;
    if (d[i] === 0xff && d[i + 1] === 0x55 && d[i + 2] === 0x55) red += 1;
  }
  return JSON.stringify({ hash, nonBlack, red, width: c.width, oiaTop });
})()`;

/**
 * The GATEWAY's argv. `--replay` makes the run hostless AND is what permits `--log-actions`,
 * which `parseWebArgs` refuses without it -- a `type` action carries typed text and a gateway's
 * stdout is routinely a log file. `--listen 0` takes an ephemeral port, so a stale listener from a
 * previous run cannot make this one silently test the wrong server.
 */
const SERVER_ARGV = ['--replay', trace, '--listen', '0', '--log-actions', '127.0.0.1:3270'];

/**
 * Electron's argv, identical to `browser-keys.mjs`'s and for its reasons.
 *
 * `--no-proxy-server` IS MANDATORY ON THIS BOX AND ITS ABSENCE IS SILENT: `HTTP_PROXY` is set
 * here, and Chromium sends even a LOOPBACK request to it, ignoring `no_proxy` in a way curl does
 * not. The window opens, `did-fail-load` never fires, and the gateway logs not one HTTP request.
 */
const ELECTRON_ARGV = ['--no-sandbox', '--disable-gpu', '--no-proxy-server'];

/**
 * The chord that SHOWS the overlay, which must happen before a click can land on it.
 *
 * The overlay starts hidden on every page load -- the no-persistence decision -- and main's click
 * seam tests `offsetParent === null`, so a run without this reports `NO BUTTON` for every label
 * rather than silently clicking invisible buttons. Delivered as a REAL CHORD, so this run also
 * proves `Ctrl+K` reaches the client-side interception at all.
 */
const SHOW_KEYPAD = 'Ctrl+K';

/**
 * Each button LABEL and the action clicking it MUST produce.
 *
 * LABELS AS DRAWN, from `frontend/src/keypad.ts` -- `FldMk` and `BkSp`, not `FieldMark`.
 *
 * ONE FROM EVERY BLOCK of `KEYPAD_BLOCKS`, so no block can go dead unseen: both PF rows, the
 * attention cluster, the cursor cluster, the editing cluster and the send trio. `SysRq` and
 * `NewLn` are here because they have NO KEYBOARD CHORD in any front end --
 * `canvas/test/keys.test.ts` sweeps the mapper for that, and `CrSel` is chordless the same way --
 * so for those keys the button is the only route that exists, and a dead button is a lost
 * capability rather than an inconvenience.
 *
 * `Xfer` IS DELIBERATELY ABSENT, AND THE REASON CHANGED UNDER IT -- corrected 2026-10-07.
 *
 * The note here used to say the gateway REJECTS `transferForm` at decode and answers an `error`
 * frame. That was true when it was written and is now false twice over: `protocol.ts` accepted
 * the kind on 2026-10-06 (socket-carried file I/O removed the reason to refuse it, since the
 * bytes travel as `transferChunk`/`transferData` and never touch the gateway's filesystem), and
 * `bridgecore.ts` INTERCEPTS it client-side as of 2026-10-07 to show the DOM overlay -- so it no
 * longer reaches the socket at all.
 *
 * The CONCLUSION survives the correction, which is why the case is still absent rather than
 * added here: clicking `Xfer` produces no `action:` line in the gateway's log, so it cannot be
 * expressed in this table's one-action-per-click shape. It is intercepted, exactly as `Ctrl+K`
 * is, and this harness's own expectation comment below explains why an intercepted press is
 * asserted by its ABSENCE from the log. Phase two below adds the overlay's positive cover --
 * visibility, field rows, button states, a driven transfer -- in a second browser run that does
 * NOT use this table at all, because none of those things is "one click, one logged action".
 */
const CASES = [
  { label: 'PF1', action: { kind: 'pf', n: 1 } },
  { label: 'PF24', action: { kind: 'pf', n: 24 } },
  { label: 'PA2', action: { kind: 'pa', n: 2 } },
  { label: 'SysRq', action: { kind: 'sysreq' } },
  { label: 'Home', action: { kind: 'home' } },
  { label: 'NewLn', action: { kind: 'newline' } },
  { label: 'Dup', action: { kind: 'dup' } },
  { label: 'FldMk', action: { kind: 'fieldMark' } },
  { label: 'Enter', action: { kind: 'enter' } },
];

/** Key order in JSON is an implementation detail; compare canonically. */
const canon = (o) => JSON.stringify(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

const labels = CASES.map((c) => c.label).join(',');
/**
 * ONE PER CLICK, AND NOTHING FOR THE CHORD.
 *
 * `clicks.mjs`'s expectation opens with a `toggleKeypad`, because in Electron that action crosses
 * IPC to main and is logged there. Here it is intercepted CLIENT-SIDE and never reaches the
 * gateway, so the gateway's log must contain the nine clicks and not a tenth entry. That
 * difference between the two harnesses IS the client-side interception, asserted from the far
 * side.
 */
const expected = CASES.map((c) => canon(c.action));

/** A refusal to even start: `bail` reports on a run, and these happen before there is one. */
const refuse = (why, fix) => {
  console.log(`FAIL ${why}`);
  console.log(`     ${fix}`);
  process.exit(1);
};

// An empty CASES would compare zero against zero and print "0 buttons" as a pass -- the same
// zero-length false green its neighbors guard against.
if (CASES.length === 0) {
  refuse('CASES is empty, so this run would click nothing and still compare equal',
    'restore at least one { label, action } case');
}

/**
 * `dist/` IS WHAT RUNS, and nothing here builds it. THREE packages, compared PER PACKAGE: one
 * `max` across all three would let a fresh build of one MASK a stale build of another, which is
 * the measurement recorded in `keys.mjs` when `canvas` was added to it.
 *
 * `canvas` matters most for this harness: `keypadUi.js` lives there, and a stale copy is a run
 * that clicks yesterday's buttons and reports `ok`.
 */
const newest = (dir, ...suffixes) => Math.max(...readdirSync(dir, { recursive: true })
  .filter((f) => suffixes.some((s) => f.endsWith(s)))
  .map((f) => statSync(join(dir, f)).mtimeMs));

const REBUILD = 'run: npm run build';
for (const entry of [guiMain, webMain]) {
  if (!existsSync(entry)) refuse(`there is no ${entry} to run`, REBUILD);
}
for (const pkg of ['gui', 'canvas', 'web', 'frontend']) {
  const root = join(repo, 'packages', pkg);
  if (!existsSync(join(root, 'dist'))) {
    refuse(`there is no packages/${pkg}/dist, so there is nothing built to run`, REBUILD);
  }
  if (newest(join(root, 'dist'), '.js', '.cjs') < newest(join(root, 'src'), '.ts', '.cts')) {
    refuse(`packages/${pkg}/dist is OLDER than packages/${pkg}/src, so this run would test stale code`,
      `${REBUILD}  (if that reports everything up to date, only a timestamp moved: ` +
      `npx tsc --build --force packages/${pkg})`);
  }
}

/*
  ============================================================================================
  PHASE TWO: THE TRANSFER FORM, DRIVEN OVER THE CHROME DEVTOOLS PROTOCOL
  ============================================================================================

  ## WHY CDP AND NOT ANOTHER `TN3270_GUI_*` SEAM

  Phase one's `TN3270_GUI_CLICKS` is "click this label, assert the gateway logged that action",
  and not one of the five survivors has that shape: four of them are about what the FORM did and
  the fifth is about where the form IS. Expressing them as a seam would have meant adding five
  new environment variables to `gui/src/main.ts` -- i.e. writing PRODUCTION CODE to make a test
  possible, which this task was told not to do, and which would also have put the assertions
  themselves inside the thing under test.

  CDP is attached from OUTSIDE instead: `--remote-debugging-port=0` on the same Electron shell,
  `Input.dispatchKeyEvent` / `Input.dispatchMouseEvent` for real input at the top of Chromium's
  pipeline (exactly where `sendInputEvent` enters, which is what `maybeSendKeys` uses), and
  `Runtime.evaluate` to READ the resulting DOM. The page is not modified to be testable; it is
  observed. `gui/src/main.ts` is untouched by this phase.

  ## WHAT IS REAL AND WHAT IS INJECTED -- STATED PLAINLY, PER CHECK

  THE GATEWAY CANNOT REACH 3270 MODE UNDER `--replay`. `Session.replay`
  (`core/src/session.ts:1626`) builds a LOCAL `const telnet: TelnetLayer` at `:1641` and never
  assigns `this.telnet`, while `is3270Mode()` is `this.telnet?.is3270Mode() ?? false`
  (`core/src/session.ts:469-471`) -- so it is false for the life of a replayed session and
  `startTransfer` refuses with `not in 3270 mode` before the host is told anything
  (`frontend/src/transferRun.ts:90-93`, x3270's own `ftUnableNot3270`). MEASURED here
  2026-10-07: a real submit from this form produced exactly that string in `#transfer-status`.

  So the browser half can be driven end to end and the server half only as far as that refusal:

   - `overlay`, `viewport`, `noSave`, `localFileByDirection`, `existByDirection`, `noFile` and
     `browseCancel` are
     ENTIRELY REAL. Real keystrokes, real clicks, a real file chooser opened by Chromium, real DOM
     read back. Nothing is injected and nothing is stubbed.
   - `liveRefusal` is REAL IN BOTH DIRECTIONS: the browser's own `transferStart` crosses the
     socket, the gateway's `startTransfer` refuses it, and the refusal comes back as a
     `transferDone {ok:false}` that this check reads off the status line.
   - `webCopy` AND `webPaste` ARE ENTIRELY REAL TOO, in both directions, and BOTH are now driven
     by a real chord. A real Chromium `Ctrl+V` through `Input.dispatchKeyEvent` fires a `paste`
     event with `isTrusted: true` carrying the real clipboard text (MEASURED 2026-10-26 in this
     page), and a real `Ctrl+Shift+C` through the same command reaches `actionForKey`'s copy branch
     (MEASURED 2026-10-27; it used to call the page's `__tn3270Copy` global, because until that day
     the page bound no copy gesture to substitute for). `webCopy` reads the text back off the REAL
     OS clipboard through `navigator.clipboard.readText()`, over a sentinel it put there first.
     Nothing is synthesized and nothing is instrumented. SINCE THE PREFETCH (2026-11-03) `webCopy`
     and `webPaste`'s read-back copy from the PREFETCHED text and reach neither `onCopyText` nor
     `writeClipboard`; `webCopyFallback` holds the prefetch so that both run, unmodified. The
     checks' own block records what that does and does NOT cover.
   - `progress` IS INJECTED, and this is the one place in this file where something is. Three
     server messages -- `transferProgress`, `transferData`, `transferDone {ok:true}` -- are
     encoded by the GATEWAY'S OWN `encodeServerMessage` and handed to the page's
     `WebSocket.onmessage`. They are byte-identical to what a gateway on a live host would send;
     what is not real is that no host sent them. They are NOT dressed up as a live transfer:
     `liveRefusal` above is what a replay gateway actually answers, and this check is labeled
     `(injected)` in its own `ok` line.
   - `download` AND `cancelRace` ARE INJECTED THE SAME WAY, and they are the replay gateway's
     stand-in for a host: no host is reachable under `--replay`, so the "host" is these encoded
     frames, and what it "sent" is `INJECTED_BYTES`. What is REAL in both is everything after the
     socket -- the page's own `endTransfer`, its `<a download>` click, and CHROMIUM'S OWN DOWNLOAD
     MANAGER, observed from outside over CDP (`Browser.setDownloadBehavior` with `eventsEnabled`,
     then `Browser.downloadWillBegin` / `Browser.downloadProgress` on the browser target). The
     bytes compared are the file Chromium itself wrote, at the `<downloadPath>/<guid>` path that
     `allowAndName` names, read once the browser reports the download `completed` -- not a
     directory watched for whatever appears.

  Driving them in is what kills the `onTransfer` mutant, which is the point: `onTransfer` is the
  function that carries a gateway message to the form, and no replay gateway will ever send it a
  successful one.

  ## HOW THE SOCKET IS REACHED WITHOUT A PRODUCTION HOOK

  `Page.addScriptToEvaluateOnNewDocument` installs a `window.WebSocket` wrapper BEFORE any page
  script runs, which keeps a reference to the one socket `bridge.js` opens and records every
  string it sends. That reference is how a message is fed in, and the send log is how "nothing
  was sent" is asserted rather than assumed -- the nothing-staged guard is a DATA-LOSS guard, so
  "the status line complained" is not sufficient evidence on its own. The wrapper forwards
  everything; it does not change behavior.

  ONE THING IT DOES SUPPRESS, AND ONLY FOR THE INJECTED CHECK: with `hold` set it drops the
  outgoing `transferStart` instead of forwarding it. That is needed because `transferUi.ts` arms
  `isRunning` before the await and `progress()` DROPS a message when `isRunning` is false
  (`canvas/src/transferUi.ts:418-421`), so the gateway's `not in 3270 mode` refusal would clear
  the flag again and the injected progress line would land on a form that had already gone idle.
  Holding the start message leaves the form armed with no host involved -- which is honest for a
  check whose frames are injected anyway.

  AND A SECOND, `holdSelection`, 2026-11-03, FOR `webCopyFallback` ONLY: it drops the page's
  outgoing `{kind:'selection'}` prefetch, so the gateway never answers it and the renderer's copy
  cache stays EMPTY. That is the only way to reach the async `copy` -> `copyText` ->
  `writeClipboard` path in the real product without editing it, because every drag that ends on a
  rectangle prefetches. The held request's promise simply never settles; the next drag's
  `fetchSelection` supersedes it, which is the product's own rule. Cleared straight after the one
  copy that needs it.
*/

/**
 * One phase-two check: a name, what it asserts, and whether it is live or injected.
 *
 * A TABLE RATHER THAN A SCRIPT OF `console.log`s, so a check cannot be silently skipped: the
 * runner below counts what it ran against this length, the same zero-length guard `CASES` has.
 * `mutant` names the mutation each check was PROVED against -- see the measurements in the
 * header -- so a later reader can redo the proof rather than trust the word "covered".
 */
const TRANSFER_CHECKS = [
  /*
    THE `Alt-M` PICKER, 2026-11-04 -- in this table because this is the phase with CDP and the
    socket probe, and FIRST because opening the picker hides the transfer form, which must not be
    holding a receive when it does: a held receive would raise the overlay's `confirm`. (Since
    2026-11-12 a completed receive downloads at once and holds nothing, so this is belt and braces;
    the order is kept because it costs nothing.)
  */
  {
    name: 'picker',
    kind: 'live',
    what: 'Alt+M opens the picker over a closed keypad; clicking 3278-4-E sends setGeometry and the '
      + "gateway's reply checks it (a replay gateway is disconnected, so it is accepted); an arrow "
      + 'key sends NOTHING, Enter then picks; Alt+M closes it with a radio focused; the Disconnect '
      + 'button is first and disabled (a replay gateway never connects)',
    mutant: 'bridge.ts  onGeometryChoices: () => {} (no radios ever drawn); geometryOverlay.ts  a '
      + 'keyboard click counted as a pick (arrowing applies every radio passed)',
  },
  {
    name: 'overlay',
    kind: 'live',
    what: 'the Xfer keypad button SHOWS the transfer overlay, with its field rows drawn',
    mutant: 'bridge.ts  showTransfer: () => {}',
  },
  {
    name: 'viewport',
    kind: 'live',
    what: 'Start is inside the viewport and is what elementFromPoint finds over it',
    mutant: 'ui.css  #transfer-overlay { position: static }',
  },
  {
    name: 'noSave',
    kind: 'live',
    what: 'there is no #transfer-save button: a receive downloads itself on completion',
    mutant: 'index.html  the <button id="transfer-save"> put back (MEASURED 2026-11-12: build 0, '
      + '22/23, this check only)',
  },
  {
    name: 'localFileByDirection',
    kind: 'live',
    what: 'on a SEND the Local file input and Browse are drawn and visible; on a RECEIVE the Local '
      + 'file input is not in the field list and Browse is hidden',
    mutant: 'transferBoot.ts  browserReceive: false (then named deriveLocalFileOnReceive; '
      + 'MEASURED 2026-11-12: build 0, '
      + '20/23 -- this check sees Local file drawn on the receive, and progress and download '
      + 'follow from it, because the receive then downloads under the TYPED `typed.txt`)',
  },
  {
    name: 'existByDirection',
    kind: 'live',
    what: 'on a SEND the Exist select is drawn and offers exactly replace and append (Replace '
      + 'selected); on a RECEIVE it is not in the field list, since the browser\'s own download '
      + 'handling decides about a name clash',
    mutant: 'transferUi.ts  `exist` no longer hidden under `browserReceive` (MEASURED 2026-11-13: '
      + 'build 0, 23/24, this check only)',
  },
  {
    name: 'noFile',
    kind: 'live',
    what: 'Start with nothing staged is refused LOCALLY and sends not one byte',
    mutant: 'transferBoot.ts  the `pending === undefined` arm returning { ok: true }',
  },
  {
    name: 'browseCancel',
    kind: 'live',
    what: 'a dismissed file chooser leaves the typed name and the form still usable',
    mutant: 'transferBoot.ts  `fileInput.oncancel` deleted',
  },
  {
    name: 'liveRefusal',
    kind: 'live',
    what: "a real submit crosses the socket and the gateway's own refusal comes back",
    mutant: 'bridge.ts  onTransfer: () => {}',
  },
  {
    name: 'remap',
    kind: 'live',
    what: 'in ascii mode Remap characters is a visible, CHECKED checkbox; a real mouse click on it '
      + 'unchecks it without the redraw throwing, Start then sends a transferStart carrying '
      + 'Remap=no (read off the socket), and back in binary mode the box is not drawn at all',
    mutant: 'transferForm.ts  `remap` missing from formKeywords\'s map (not measured here; '
      + 'transferForm.test.ts kills it). NOT the focus-restore trap: with `restoreFocus`\'s '
      + '`el.type !== \'text\'` guard removed (MEASURED 2026-12-17: build 0, 22/25 against 23/25 unmutated, the two picker checks failing in both) this check '
      + 'still passes, since focus and the model both move before the throw; what fails is "the '
      + 'renderer logged errors during phase two", with Uncaught InvalidStateError on the checkbox',
  },
  {
    name: 'progress',
    kind: 'injected',
    what: 'the three inbound kinds reach the form: the progress text, then the data (with NO '
      + 'download yet), then the ending, whose status reads `received <n> bytes; downloaded as <name>`',
    mutant: 'bridge.ts  onTransfer: () => {}  OR  transferBridge.ts  endTransfer\'s success status '
      + 'reworded',
  },
  {
    name: 'download',
    kind: 'injected',
    what: 'a completed receive of VM `NAP H A2` makes Chromium start EXACTLY ONE download, '
      + 'suggested as `nap.h`, whose file on disk is byte-identical to the bytes the gateway sent',
    mutant: 'transferBridge.ts  endTransfer\'s `bridge.deliver(end.saveName)` replaced by a '
      + 'success built from `end.bytes` (MEASURED 2026-11-12: build 0, 22/23, this check only, '
      + '"no download": the status line still claims the download, which is why only the '
      + 'browser\'s own account can catch it)',
  },
  {
    name: 'cancelRace',
    kind: 'injected',
    what: 'a receive canceled AFTER its last chunk and BEFORE the gateway\'s transferDone {ok:true} '
      + 'downloads NOTHING and says "transfer canceled; nothing was downloaded"',
    mutant: 'transferBoot.ts  the cancel handler\'s `receiveError = ... ? ... : undefined` as a '
      + 'bare `receiveError = undefined` (MEASURED 2026-11-12: build 0, 22/23, this check only -- '
      + 'status "received 0 bytes; downloaded as nap.h" and 1 download begun: the 0-byte file '
      + 'the guard exists to prevent)',
  },
  {
    name: 'keyboard',
    kind: 'live',
    what: 'Ctrl-B opens the keyboard: regions side by side, reflow when narrow, main block a RECTANGLE, no cap clipped',
    mutant: "ui.css  .keyboard-band { display: block } -- the stacking defect the user's screenshots found",
  },
  /*
    AND THE FUNCTIONAL HALF OF THE KEYBOARD, WHICH NOTHING IN THIS FILE COVERED UNTIL 2026-10-23.

    The `keyboard` entry above measures TEN LAYOUT PROPERTIES AND NOT ONE ACTION, and that is not a
    reading of the code -- it is a MEASUREMENT. `keyboardUi.ts`'s `deps.sendAction(action)` was
    replaced with `void action;`, making every cap dead, and the phase still reported 8/8 green.
    A keyboard can be laid out perfectly and be entirely dead.
  */
  {
    name: 'keyboardCaps',
    kind: 'live',
    what: 'one cap from EVERY region reaches the gateway as the right action',
    mutant: 'keyboardUi.ts  `deps.sendAction(action)` -> `void action;`  (every cap dead)',
  },
  {
    name: 'keyboardInert',
    kind: 'live',
    what: 'an INERT cap sends nothing at all, being disabled rather than merely silent',
    mutant: 'keyboard3279.ts  give the Caps Lock cap an action',
  },
  {
    name: 'keyboardShift',
    kind: 'live',
    what: 'the one-shot Shift sends the shifted legend, then is spent',
    mutant: 'keyboardUi.ts  the `armed = false` in the consuming branch becomes `armed = true`',
  },
  /*
    AND THE BROWSER'S OWN CLIPBOARD, BOTH DIRECTIONS, 2026-10-26.

    Web copy/paste had NO real-browser cover at all before these two. Everything under it was
    covered by unit tests and by `gui/scripts/select.mjs` -- and `select.mjs` drives the ELECTRON
    client, whose copy goes over IPC to `clipboard.writeText` in main. The gateway's route shares
    not one line of that: a `copyText` SERVER MESSAGE, `bridgecore.ts`'s dispatch, `writeClipboard`
    and `navigator.clipboard` in the page. The paste direction has no Electron twin at all -- the
    `PASTE_HOSTS` gate exists precisely to keep the listener OUT of the GUI.

    BOTH ARE `live` AND NEITHER IS INJECTED, which is not what this task's plan expected of the
    paste half; the measurements that earned the label are with the checks themselves.

    THE ONE THAT MATTERS MOST: `bridge.ts`'s `onCopyText: () => {}` left THE WHOLE SUITE GREEN --
    110 files, 2603 tests, not one failure -- while an operator's copy silently did nothing. That
    is the defect shape this pair exists for, and no unit test in this repo reaches it: `bridge.ts`
    touches real browser globals at module load, so no test file imports it, which is the very
    reason `writeClipboard` was extracted out of it. A tested helper and an untested call site.

    AND ONE MUTANT THAT SURVIVES THESE CHECKS, STATED HERE RATHER THAN LEFT TO BE DISCOVERED:
    `selection.ts`'s `cell.hidden ? ' ' : cell.text` -> `cell.text`, the leaked-password line.
    MEASURED: `browser-clicks` still scores 13/13, because the replay fixture has no hidden field
    anywhere on its screen, so this harness has nothing to see. `canvas/test/selection.test.ts`'s
    `A HIDDEN CELL CONTRIBUTES A SPACE, NOT ITS CHARACTER` is what fails, and it is the ONLY thing
    that does. That cover is adequate and the gap is not worth closing here -- a fixture with a
    password field on it would be a trace built to be redacted, and the rule being proved
    (`extractText` substitutes a space) is a pure function's, already pinned on a grid that test
    controls. What this comment buys is that nobody reads 13/13 as cover for redaction.
  */
  {
    name: 'webCopy',
    kind: 'live',
    what: "a real Ctrl+Shift+C over a real drag-select puts the screen's own text on the REAL OS "
      + 'clipboard FROM THE PREFETCH (the gateway logs selection: at drag end, and no copy frame '
      + 'is sent), TWICE over two different sentinels, so the selection is proved to survive',
    mutant: 'SINCE 2026-11-03, THE CACHED PATH, EACH MEASURED: renderer.ts  delete '
      + '`if (ended) prefetchSelection();` in the mouseup listener (13/15: this and webNativeCopy '
      + 'fail, the copy itself WORKS by the fallback)  OR  renderer.ts  copyByChord without its '
      + 'execCommand line (14/15, the fallback clause only)  OR  forwardKeys.ts  forwardCopy\'s '
      + 'cached branch without `e.preventDefault()` (12/15: the default copy of an empty DOM '
      + 'selection wins, the clipboard keeps the sentinel, and webNativeCopy and webPaste fail '
      + 'too)  OR  renderer.ts  the requestCopy arm as `copyByChord(); clearSelection();` (14/15, '
      + 'the survival clause only).  bridge.ts  onCopyText: () => {} MOVED TO webCopyFallback: '
      + 'the cached path never reaches it, and this check stays GREEN on it (measured).  '
      + 'NOT CAUGHT, MEASURED 15/15, AND EQUIVALENT -- NO CHECK CAN KILL IT: renderer.ts  '
      + 'clearSelection() without `copyCache.invalidate()`. `cachedSelection()` returns undefined '
      + 'while `anchor` is null, `clearSelection` nulls it, and the one place `anchor` is set again '
      + '(the mousedown listener) calls `copyCache.invalidate()` first. So a stale cache is never '
      + 'readable; the call stays as defense in depth.  '
      + 'AND, SINCE 2026-10-27, THE GESTURE ITSELF: keys.ts  move the `requestCopy` '
      + 'branch BELOW the case-folded `CTRL[e.key.toLowerCase()]` lookup -- the chord then folds '
      + 'to Clear and the clipboard keeps the sentinel; renderer.ts  move the '
      + '`action.kind === \'requestCopy\'` arm BELOW `clearSelection()` -- the rect is destroyed a '
      + 'moment before it is read, so no copy frame is sent at all; renderer.ts  that arm\'s body '
      + 'as a bare `{ return; }`, KEEPING the dispatch and deleting the copy -- a mutant that was '
      + 'green across the WHOLE REPO before this check drove the chord, since select.mjs calls '
      + '__tn3270Copy directly and never runs the arm.  NOT caught here: '
      + 'selection.ts  `cell.hidden ? \' \' : cell.text` -> `cell.text` -- see the note above',
  },
  /*
    THE ASYNC FALLBACK, 2026-11-03, WHICH THE PREFETCH OTHERWISE HIDES FROM EVERY CHECK HERE.

    Before the prefetch, `webCopy` drove `copySelection` -> `{kind:'copy'}` -> `copyText` ->
    `writeClipboard` on every run. After it, a correct run reaches none of that: both of `webCopy`'s
    presses and `webNativeCopy`'s event are served from the cache. So `bridge.ts`'s
    `onCopyText: () => {}` -- the mutant `webCopy` was written for -- would leave the whole file
    green while every copy with an empty cache (a press before the prefetch lands, or a failed
    prefetch) silently did nothing. This holds the page's `selection`
    frame (`PROBE_SOURCE`'s `holdSelection`) so the cache stays empty, and copies.

    LIVE, NOT INJECTED: the hold drops an outbound frame and feeds nothing in, so every byte the
    check passes on comes from the real gateway and the real clipboard.

    RUNS BETWEEN webCopy AND webNativeCopy, and THE POSITION IS NOT LOAD-BEARING. Task 7's plan
    said it was, because webNativeCopy's Ctrl+C "sends Clear and blanks the screen". IN REPLAY IT
    DOES NOT: `frontend/src/actions.ts` sends `clear` to `reconnectInstead(session)` when the
    session is not connected, and a replayed session never is, so `sendAID(CLEAR)` never runs. The
    proof is in every green run: webPaste, after that Ctrl+C, reads row 1 back as
    " OPTION ===> TN3270-PASTE-PROBE". The order is kept because it works, and because webNativeCopy
    re-drags either way.
  */
  {
    name: 'webCopyFallback',
    kind: 'live',
    what: 'with the prefetch HELD so the cache is empty, Ctrl+Shift+C still copies by the async '
      + 'path: a {kind:copy} frame, the gateway\'s copy: line, and the text on the REAL clipboard',
    mutant: 'bridge.ts  onCopyText: () => {}  (14/15, this check only: the clipboard clause)  '
      + 'OR  renderer.ts  copyByChord without its trailing copySelection() (14/15, this check '
      + 'only: no copy frame)  OR  renderer.ts  copySelection() with a clearSelection() after its '
      + 'send (14/15, this check only: the second press\'s survival clause). That last one SURVIVED '
      + 'at 15/15 until this check pressed twice, 2026-11-03: webCopy\'s two presses are both '
      + 'cached and never call copySelection()',
  },
  /*
    THE BROWSER'S OWN COPY GESTURE, 2026-11-02 -- `forwardCopy`, the `copy` event listener.

    INJECTED AND NOT LIVE, AND THE DIFFERENCE IS ONE FIELD. The keystroke is real CDP input and the
    `copy` event it raises is `isTrusted`, but Linux Chromium binds no editing command to Meta+C, so
    the harness names it with `commands: ['copy']`, which is what macOS's Cmd-C does via the Edit
    menu. Whether a real Mac browser raises the event for Cmd-C is a live-pass question, not this one.

    THE NEGATIVE HALF IS WHAT KEEPS CLEAR SAFE: a plain Ctrl+C must raise NO copy event, because
    `renderer.ts` claims it as Clear and its `preventDefault` suppresses the browser's copy.
  */
  {
    name: 'webCopyRetry',
    kind: 'live',
    what: 'a copy pressed BEFORE the prefetch answered -- whose async write the browser refuses -- '
      + 'puts the gateway\'s "copy failed" text on the STATUS LINE (amber on the OIA row, none on '
      + 'the screen) with the screen\'s pixels UNCHANGED under it (not blacked out) and the '
      + 'selection still drawn; once the prefetch answers, a second Ctrl+Shift+C with NO re-drag '
      + 'copies the selected text to the REAL clipboard from the cache, and the notice is gone',
    mutant: 'EACH MEASURED 2026-11-03: bridgecore.ts  the copyText report back on its old route, '
      + '`dispatch(\'error\', m)` whatever is registered (15/16 with webNativeCopy also failing, '
      + 'this check on the SECOND PRESS: the clipboard keeps its sentinel and nothing is sent, '
      + 'because onError cleared the selection).  MEASURED 2026-12-28, baseline 46/46: renderer.ts  '
      + 'onNotice painting a "copy failed" with paintMessage (37/46: this check names the missing '
      + 'notice and the red, changed screen; eight more fail behind the errored it leaves set)  OR  '
      + 'bridgecore.ts  the report sent to `dispatch(\'error\', m)` again (38/46, the same with the '
      + 'selection lost)  OR  renderer.ts  onNotice clearing the selection for a "copy failed" '
      + '(43/46: this check on the changed screen, the lost rect and the second press, with '
      + 'webCutAfterCopyFailed and webCutStaleNotice)',
  },
  /*
    ONE CHARACTER, AND A CLICK THAT IS NOT A SELECTION, 2026-11-03.

    Until then a 1x1 rectangle was a click by definition (`selection.ts`'s `isEmptyRect`), so the
    minimum selection was TWO cells -- found by the user in Firefox and Safari, not by any check
    here, because every drag in this file spanned several cells. The rule is now MOVEMENT: a press
    is a drag once the pointer has moved 4 CSS px from it (`movedPastThreshold`), within one cell
    or not. These two pin both halves of that rule in the page that shares the renderer with the GUI.
  */
  {
    name: 'webSingleCell',
    kind: 'live',
    what: 'a press and release on ONE cell, with a 5 px move inside it, selects and copies exactly '
      + 'that one character (the fixture\'s "M" at row 0, column 1) to the REAL OS clipboard',
    mutant: 'renderer.ts  selectedRect() gated on the old `isEmptyRect(rect)` again (a 1x1 '
      + 'rectangle is refused, nothing is prefetched, and the clipboard keeps its sentinel)',
  },
  {
    name: 'webClickNoCopy',
    kind: 'live',
    what: 'a press and release on one cell with a 2 px move -- ordinary click jitter, under the '
      + '4 px threshold -- selects NOTHING: no prefetch, no copy frame, and the chord leaves the '
      + 'clipboard holding its sentinel',
    mutant: 'selection.ts  DRAG_THRESHOLD_PX = 0  OR  renderer.ts  selectedRect() without its '
      + '`!moved` term (either way the click selects "M" and the chord copies it)',
  },
  /*
    DOUBLE AND TRIPLE CLICKS, 2026-12-23 (15d). The renderer COUNTS the clicks itself, from its own
    event timestamps against x3270's 300 ms (`canvas/src/clickCounter.ts`), and ignores the
    browser's `detail`; it sends `{kind:'click', clicks: n}` and the gateway resolves it with
    `frontend/src/click.ts`'s `resolveClick`, answering a click 2 or 3 with a REPAINT FIRST and a
    `select` SECOND (`web/src/main.ts`'s click arm). The page then treats that `select` as a
    finished drag: highlight, prefetch, and the real chord copies it. The expected texts are the
    ones `gui/scripts/select.mjs` measured on the same replay.
  */
  {
    name: 'webDoubleClickWord',
    kind: 'live',
    what: 'two press/release pairs on cell (1,3), well inside 300 ms, make the gateway log '
      + '"click 2 at (1,3): selected 1,1-1,6" and answer with a select; the page prefetches it and '
      + 'the real Ctrl+Shift+C puts exactly "OPTION" on the REAL OS clipboard over a sentinel, '
      + 'from the cache',
    mutant: 'EACH MEASURED 2026-12-23, build 0, baseline 28/28: click.ts  `clicks === 2` answered '
      + 'with lineAt as clicks 3 is (27/28, this check only: the gateway logs 1,0-1,79 and the '
      + 'clipboard gets the line)  OR  web/src/main.ts  the click arm sending its `select` BEFORE '
      + 'the repaint (26/28, this and webTripleClickLine: the frame clears the selection and the '
      + 'clipboard keeps its sentinel, though the gateway logged the select and the prefetch)  OR  '
      + 'renderer.ts  the mouseup click branch returning before sendAction (25/28, this, '
      + 'webTripleClickLine and webClickMovesCursor: no click line is logged at all)',
  },
  {
    name: 'webTripleClickLine',
    kind: 'live',
    what: 'three press/release pairs on cell (1,3) make the gateway log "click 3 at (1,3): '
      + 'selected 1,0-1,79", and the real chord puts exactly " OPTION ===>" (the whole row, '
      + 'trailing blanks trimmed) on the REAL OS clipboard over a sentinel, from the cache',
    mutant: 'MEASURED 2026-12-23: web/src/main.ts  the click arm\'s select sent before its repaint '
      + '(26/28, with webDoubleClickWord)  OR  renderer.ts  the mouseup click branch returning '
      + 'before sendAction (25/28, with webDoubleClickWord and webClickMovesCursor).  NOT CAUGHT '
      + 'HERE, MEASURED: click.ts  lineAt for clicks 2 (27/28, webDoubleClickWord only) -- a click '
      + '2 answered with the line is overwritten by click 3\'s line anyway',
  },
  /*
    THE STATUS-LINE NOTICE, 2026-12-27. A browser Cut whose copy was not confirmed, and the
    gateway's `copied, not cut: not connected` (a replay is never connected), were both painted by
    the error painter, which blacked the screen out -- and the gateway's refusal was then wiped by
    the repaint frame right behind it, so it was never on screen long enough to read. Until today
    this file could not see that: `texts` records every string ever painted, so a warning painted
    and erased in the same task still "appeared". The witnesses here are the page's CURRENT state
    after the frame -- `__tn3270Notice()` AND the notice's amber in the canvas pixels.
  */
  {
    name: 'webCutNotice',
    kind: 'live',
    what: 'a Cut pressed before the prefetch answered shows "copied, not cut: press Cut again" on the '
      + 'status line (amber in the OIA row, none on the screen) with the selection STILL DRAWN; once '
      + 'the prefetch answers, Cut again is sent, the gateway answers notice then frame, and AFTER '
      + 'THAT FRAME "copied, not cut: not connected" is still the notice and still amber in the OIA '
      + 'row; a bare Shift leaves it; Escape takes it down (null, no amber)',
    mutant: 'MEASURED 2026-12-27, each alone, 32/34 or 33/34: renderer.ts  onFrame also clearing '
      + '`notice` (null after the frame; with webOverlayPaste)  OR  renderer.ts  paint without its '
      + 'drawNotice (the global is set, 0 amber pixels; with webOverlayPaste)  OR  web main.ts  the '
      + 'cut warning sent as `error` again (inbound ["error","frame"], null after the frame; this '
      + 'check only)',
  },
  /*
    A CUT AFTER A REFUSED COPY, 2026-12-28. Until then "copy failed" covered the canvas and a Cut's
    notice raised under it was stored undrawn (`webCutNoticeUnderCopyFailed`, 2026-12-27, proved it
    was not then dismissed unseen). Now both are status-line notices, and the newer replaces the
    older, drawn at once.
  */
  {
    name: 'webCutAfterCopyFailed',
    kind: 'live',
    what: 'with the prefetch stashed and the clipboard refusing once, Ctrl+Shift+C puts "copy '
      + 'failed" on the status line (amber on the OIA row); a bare Shift leaves it; Ctrl+Shift+X '
      + 'replaces it with "copied, not cut: press Cut again", drawn at once with the selection '
      + 'still drawn; Escape (Unselect) clears it',
    mutant: 'MEASURED 2026-12-28: renderer.ts  onNotice clearing the selection for a "copy failed" '
      + '(43/46, with webCopyRetry and webCutStaleNotice: the Cut finds nothing selected, so no '
      + 'notice)  OR  onNotice painting it with paintMessage (37/46: no notice at all)',
  },
  /*
    A CONFIRMED CUT LEAVES NO STALE "press Cut again", 2026-12-27 (15d C2 review). The notice is
    drawn, the refused copy's "copy failed" then replaces it (until 2026-12-28 a full-screen message
    covered it, undrawn), the prefetch lands, and Cut again is confirmed and sends `cut` -- whose own
    repaint once drew an undrawn "press Cut again" over the cut it denies, and in a connected
    session (no gateway notice behind it) left it there.
  */
  {
    name: 'webCutStaleNotice',
    kind: 'live',
    what: 'prefetch stashed: Cut shows "copied, not cut: press Cut again"; the fallback copy is '
      + 'refused ("copy failed" replaces the notice, drawn); the prefetch is released and Cut again sends '
      + '`cut` carrying the copied text -- with that frame HELD, the notice is null and there is no '
      + 'amber; released, the gateway\'s "copied, not cut: not connected" is the notice',
    mutant: "MEASURED 2026-12-27, this check only: renderer.ts  selectionKey's `if (notice === CUT_NOT_CONFIRMED) notice = null;` removed "
      + '(the held-cut read found "press Cut again", amber on the OIA row). THAT LINE IS GONE since '
      + '2026-12-28: the refused copy now REPLACES the notice instead of covering it undrawn, and the '
      + 'Cut keystroke dismisses whatever is drawn. MEASURED 2026-12-28: renderer.ts  onNotice '
      + 'clearing the selection for a "copy failed" (43/46: no cut is sent)',
  },
  {
    name: 'webNativeCopy',
    kind: 'injected',
    what: "the browser's copy command (Cmd-C on macOS) copies the canvas selection to the REAL OS "
      + 'clipboard from the PREFETCH, sending no copy frame, and a plain Ctrl+C raises no copy event '
      + 'and is sent as Clear',
    mutant: 'renderer.ts  drop the `forwardCopy({...})` call (the clipboard keeps the sentinel).  '
      + 'SINCE 2026-11-03: renderer.ts  delete `if (ended) prefetchSelection();` (the async-'
      + 'fallback clause; measured)  AND  forwardKeys.ts  forwardCopy\'s CACHED branch without '
      + '`e.preventDefault()` (measured: the clipboard keeps the sentinel).  NOT caught here: a '
      + 'preventDefault on forwardCopy\'s FALLBACK branch -- MEASURED 14/14 before the prefetch, '
      + 'because Chromium does not blank the clipboard on a canceled empty copy. '
      + 'forwardKeys.test.ts is that rule\'s only cover',
  },
  {
    name: 'webPaste',
    kind: 'live',
    what: 'a REAL Ctrl+V reaches the gateway as {kind:paste} and its text appears somewhere in the '
      + '3270 buffer (the row is REPORTED, not predicted -- where it lands is pasteString\'s rule '
      + 'and paste.test.ts pins it)',
    mutant: "forwardKeys.ts  delete the `deps.on('paste', ...)` registration, OR renderer.ts drop "
      + "the `forwardPaste({...})` call  (gateway logs nothing).  ALSO KILLS: forwardKeys.ts "
      + "delete `if (text === '') return;` -- the empty clipboard then raises "
      + '{"kind":"paste","text":""}.  COLLATERAL, NOT PROOF -- IF THIS FAILS ALONGSIDE webCopy, '
      + 'SUSPECT ONE COPY-SIDE DEFECT AND NOT TWO: this check\'s screen witness reads the buffer '
      + 'back BY COPYING IT -- on the PREFETCHED path since 2026-11-03, measured, after a retry '
      + 'for the paste\'s repaint -- so it now fails on forwardCopy\'s cached preventDefault '
      + 'deleted (measured) and NO LONGER on bridge.ts onCopyText: () => {} (measured green), '
      + 'which it did before; and (since 2026-10-27, '
      + 'when it started reading back through the real chord) on BOTH copy-GESTURE mutations too '
      + '-- keys.ts\'s branch moved below the CTRL lookup and renderer.ts\'s arm moved below '
      + 'clearSelection(). In every one of those runs the paste itself WORKED and the gateway '
      + 'logged it perfectly. The `action:` line is the half that isolates paste; read it before '
      + 'believing a double failure is two defects',
  },
  /*
    SHIFT-INSERT AND THE MIDDLE BUTTON IN THE BROWSER, 2026-12-24 (15d piece C1). Both raise
    `insertSelection` in the GUI (`file:`); in a served page the renderer leaves both alone, and the
    gateway would refuse the kind at decode anyway -- which is why the page's OWN SENT FRAMES are the
    witness here and not only the gateway's log: a refused frame is never logged as an action. What
    Chromium then does natively (a `paste` event or none) is MEASURED and reported in the `ok` line,
    not asserted as a feature; only "if it pasted, the gateway logged the paste" is asserted.
  */
  {
    name: 'webShiftInsert',
    kind: 'live',
    what: 'a REAL Shift+Insert on the served page arrives (keydown seen), is NOT preventDefault()ed '
      + 'by the renderer, sends no insertSelection frame and the gateway logs none; IF Chromium '
      + 'raised a native paste with text, the gateway logged {kind:paste} with that text',
    mutant: "renderer.ts  delete the keydown listener's `if (action.kind === 'insertSelection' && "
      + 'isBrowserPage(location.protocol)) return;`  (the key is then prevented and the page sends '
      + 'insertSelection, which the gateway refuses with an error frame; MEASURED 2026-12-24, 32/33, '
      + 'this check only, and the gateway\'s log was EMPTY -- the refusal is at decode, before the '
      + '`action:` line, so the page\'s sent frames are the witness that caught it)',
  },
  {
    name: 'webMiddleClick',
    kind: 'live',
    what: 'a REAL middle press/release on a screen cell reaches the canvas (mousedown button 1 seen), '
      + 'sends no insertSelection frame and the gateway logs none; IF Chromium raised a native paste '
      + 'with text (PRIMARY on Linux), the gateway logged {kind:paste} with that text',
    mutant: 'renderer.ts  delete the middle mouseup listener\'s `if (isBrowserPage(location.protocol)) '
      + 'return;`  (MEASURED 2026-12-24, 32/33, this check only: the page sends insertSelection '
      + 'before the native paste, and paints the gateway\'s refusal)',
  },
  /*
    THE PICKER AFTER THE GATEWAY CLOSES THE SOCKET, 2026-11-05 -- LAST IN THE TABLE because nothing
    can be driven over the socket after it. Reported live: the page said the gateway connection
    closed and the picker kept saying "Disconnect first" with every choice disabled, forever.
  */
  {
    name: 'pickerClosed',
    kind: 'live',
    what: 'when the GATEWAY closes the socket (an over-cap frame, which wsserver.ts answers with '
      + 'CLOSE), the open picker says "The connection to the gateway closed; reload to reconnect." '
      + 'and every radio is disabled',
    mutant: 'bridge.ts  onGatewayClosed: () => {} (the picker keeps its last line, empty here, '
      + 'and its radios enabled)',
  },
  /*
    THE OVERLAY PASTE MODE THROUGH A REAL PAGE, 2026-12-24 (15d piece C1): TWO FRESH REPLAY
    GATEWAYS, one with the defaults and one with `-nooverlaypaste`, and the same synthesized
    `paste` event in each. INJECTED, because the clipboard is not what is under test here: the
    gateway's mode is, and `webPaste` already proves the real chord. The text is
    `integration.test.ts`'s: 23 newlines then `AB` from the fresh session's cursor. The replayed
    screen has no protected cell after its cursor field, so a label overlay is out of reach; the
    last row is what differs. A replay is never in 3270 mode, so `-marginedpaste` plays no part.
    AFTER pickerClosed: it navigates the page away from the shared gateway.
  */
  {
    name: 'webOverlayPaste',
    kind: 'injected',
    what: 'with the gateway\'s default overlay on, a paste of 23 newlines + "AB" is logged and the '
      + 'page paints the warning "paste stopped: reached the last row..."; under -nooverlaypaste '
      + 'the same paste is logged and the page paints NO warning.  SINCE 2026-12-27: the default '
      + 'run\'s warning is STILL the status-line notice AFTER the frame that follows it (the page\'s '
      + 'notice and its amber in the OIA row), and a keystroke takes it down',
    mutant: 'web main.ts  pasteModes.overlay forced to X3270_PASTE_MODES.overlay (the '
      + '-nooverlaypaste run then paints the warning)  OR  forced false (the default run paints none)'
      + '  OR  web main.ts  the paste warning sent as `error` again (MEASURED 2026-12-27, 33/34, this '
      + 'check only: inbound ["error","frame"] and no notice after the frame -- while `texts` still '
      + 'held the warning, which is why `texts` alone was never the witness)',
  },
  /*
    THE SELECTION EXTRAS IN A SERVED PAGE, 2026-12-27 (15d piece C2): the right-button extend,
    Shift-arrows, Select All, Unselect, Cut and Select URL, on `synthetic-selection-extras.trace`
    through TWO FRESH REPLAY GATEWAYS (one without `-selecturl`, one with it), as webOverlayPaste
    runs its two -- AFTER pickerClosed, because they navigate the page away. Row 0 is
    " SEE https://example.com/x NOW ABCDEF" (the URL at columns 5-25, ABCDEF at 31-36) and the
    cursor is at address 0. Every gesture is a REAL CDP mouse or key event; `__tn3270SelectedRect()`
    is read back, and where the claim is about the browser's default (the context menu, Escape)
    a window listener the check installs records the event's `defaultPrevented` AFTER the
    renderer's own listener ran. `gui/scripts/select.mjs` drives the same cases in the GUI, where
    the contextmenu prevent is invisible (Electron shows no menu without a handler); here it is
    the event itself that is read, so that listener has a cover.
  */
  {
    name: 'webRightExtend',
    kind: 'live',
    what: 'a drag of (0,31)-(0,33) then a right press/release on (0,36) leaves the selection '
      + '0,31,0,36; a fresh drag then a right DRAG from (0,34) to (1,36) leaves 0,31,0,34 on the press '
      + 'and 0,31,1,36 on the release, which is prefetched; every contextmenu event the right presses '
      + 'raised reached the window default-prevented',
    mutant: 'MEASURED 2026-12-27, build 0, baseline 43/43: renderer.ts  the canvas contextmenu listener '
      + 'without its preventDefault (42/43, this check only: both contextmenu events reached the window '
      + 'un-prevented while the extend itself still worked -- select.mjs passes on this mutant)',
  },
  {
    name: 'webShiftArrow',
    kind: 'live',
    what: 'a drag of (0,31)-(0,33) and two real Shift+Right presses leave 0,31,0,35; after Escape, one '
      + 'Shift+Right with nothing selected selects 0,0,0,1, from the cursor at address 0; each '
      + 'Shift+Right keydown was default-prevented (claimed)',
    mutant: 'NOT MEASURED: keys.ts  the Shift-arrow branch removed (the arrow moves the cursor and '
      + 'nothing grows)',
  },
  {
    name: 'webSelectAll',
    kind: 'live',
    what: 'a real Ctrl+Shift+A selects 0,0,23,79 -- the whole screen, not the OIA -- and is '
      + 'default-prevented',
    mutant: 'NOT MEASURED: keys.ts  the KeyA arm removed (Ctrl+Shift+A folds to Ctrl-A, Attn, and '
      + 'nothing is selected)',
  },
  {
    name: 'webEscape',
    kind: 'live',
    what: 'with the whole screen selected, a real Escape leaves no selection and is default-prevented',
    mutant: "NOT MEASURED: renderer.ts  selectionKey's `none` arm returning before clearSelection()",
  },
  {
    name: 'webEscapeUnclaimed',
    kind: 'live',
    what: "with nothing selected, a real Escape arrives and is NOT default-prevented: the browser's own "
      + 'Escape (leaving full screen, closing a dialog) is not taken for nothing',
    mutant: 'MEASURED 2026-12-27, build 0, baseline 43/43: renderer.ts  the keydown listener\'s '
      + "`if (action.kind === 'selectionKey' && action.op === 'none' && selectedRect() === null) return;` "
      + 'never returning (42/43, this check only)',
  },
  {
    name: 'webCut',
    kind: 'live',
    what: 'a drag of (0,31)-(0,36), its prefetch answered, then a real Ctrl+Shift+X: the copy is '
      + 'confirmed, so `cut` is sent carrying text "ABCDEF"; the replayed session refuses it with the notice "copied, not cut: '
      + 'not connected" (amber on the OIA row, still up after the frame behind it), the REAL OS '
      + 'clipboard holds "ABCDEF" over a sentinel, and the selection is gone. webCutNotice covers the '
      + 'notice; the clipboard half is this check\'s',
    mutant: "NOT MEASURED: renderer.ts  selectionKey('cut') without its copyByChord() (the clipboard "
      + 'keeps the sentinel and nothing is confirmed)',
  },
  {
    name: 'webCutEmpty',
    kind: 'live',
    what: 'a drag over the NON-DISPLAY field (1,1)-(1,23), whose copy is \'\' (hidden cells copy as '
      + 'spaces, trimmed): Ctrl+Shift+X is confirmed and sends `cut` with text "" (not "press Cut '
      + 'again"), and the replay answers "copied, not cut: not connected"',
    mutant: "MEASURED 2026-12-27, this check only: renderer.ts  selectionKey's `copyCache.answeredEmpty(rect) ? '' :` removed (the notice "
      + 'is "press Cut again" and no cut is sent)',
  },
  {
    name: 'webSelectAllMidDrag',
    kind: 'live',
    what: 'a left drag (0,31)->(0,33) still HELD, then Ctrl+Shift+A, then the drag moves to (1,36) '
      + 'and releases: the selection is still 0,0,23,79',
    mutant: 'MEASURED 2026-12-27, this check only: renderer.ts  setSelection without `dragging = false` '
      + '(the move overwrites Select All: 0,0,1,36)',
  },
  {
    name: 'webSelectUrlOff',
    kind: 'injected',
    what: 'without -selecturl, a double click on (0,15) selects the word "example" (0,13,0,19), the '
      + 'gateway logs it, and a recording stub over window.open is never called',
    mutant: 'NOT MEASURED: web main.ts  selectUrl forced true (the URL is selected and opened)',
  },
  {
    name: 'webSelectUrl',
    kind: 'injected',
    what: 'with -selecturl, a double click on (0,15) selects 0,5,0,25 and calls window.open exactly '
      + 'once, with exactly ("https://example.com/x", "_blank"), and sets the returned window\'s '
      + 'opener to null; with the stub returning null instead, the notice "popup blocked: '
      + 'https://example.com/x" is up and amber on the OIA row',
    mutant: 'MEASURED 2026-12-27, build 0, baseline 43/43: renderer.ts  openUrl without '
      + '`w.opener = null` (42/43, this check only: the fake window kept its opener)',
  },
  /*
    CLICK 1 MOVES THE CURSOR, AGAINST A HOST, 2026-12-23 -- AFTER pickerClosed, AND IT DOES NOT
    BREAK THAT CHECK'S "LAST" RULE: it drives no socket of THIS gateway. A replay is never in 3270
    mode (this phase's header), so every click 1 there is dropped; only a host can show one move the
    cursor. So this check starts `scripts/smoke-lib.mjs`'s `startHost()` (127.0.0.1, port 0: a fake
    host that reaches 3270 mode and paints HELLO TN3270 with an unprotected field from address 160),
    a SECOND gateway on it with `-insecure` and no `--replay`, and NAVIGATES this same browser to
    that gateway's URL. The host's own record is the witness, as in select.mjs's host case.
  */
  {
    name: 'webClickMovesCursor',
    kind: 'live',
    what: 'against a fake host in 3270 mode, one press/release on cell (2,20) makes the gateway log '
      + '"click 1 at (2,20): moved cursor=180", and a real Enter then sends the host a last record '
      + 'of EXACTLY 7d c2 f4 (AID Enter, then address 180 = 2*80+20 in 12-bit form, no field data)',
    mutant: 'EACH MEASURED 2026-12-23, build 0: click.ts  resolveClick returning `moved` before '
      + 'moveCursor (27/28, this check only: the gateway still logs moved cursor=180, and the record '
      + 'is 7d c2 61 -- the IC address 161, which also proves the screen had painted before the '
      + 'click)  OR  renderer.ts  the mouseup click branch returning before sendAction (25/28, with '
      + 'webDoubleClickWord and webTripleClickLine)',
  },
  /*
    THE LIGHT PEN AND THE KEYPAD'S CURSOR SELECT, 2026-12-23 (15d piece B), each against its own
    fake host on `LIGHTPEN_SCREEN` (smoke-lib.mjs) for the same reason as webClickMovesCursor. The
    expected records are the ones gui/scripts/select.mjs asserts, and the Cursor Select one is
    s3270's own (scripts/lightpen-s3270.mjs case 1).
  */
  {
    name: 'webLightpen',
    kind: 'live',
    what: 'against a fake host, a Ctrl-Shift press/release on cell (2,1), the SPACE designator of a '
      + 'detectable field, makes the gateway log "lightpen at (2,1): sent select" and no click '
      + 'line, and the host receives EXACTLY one record, 7e c7 61 11 c2 61 (Select AID, cursor at '
      + 'the IC 481, SBA to the field at 161, no data)',
    mutant: 'MEASURED 2026-12-23, build 0, baseline 30/30: renderer.ts  the light-pen branch '
      + 'returning before sendAction (29/30, this check only: no lightpen line, no record)',
  },
  {
    name: 'webCursorSelectKeypad',
    kind: 'live',
    what: 'against a fresh fake host, a plain click on (2,1) logs "click 1 at (2,1): moved '
      + 'cursor=161", and the keypad overlay\'s CrSel button, clicked by label after a real '
      + 'Ctrl+K, sends the host EXACTLY one record, 7e c2 61 11 c2 61 (s3270\'s bytes)',
    mutant: 'MEASURED 2026-12-23, build 0, baseline 30/30: core session.ts  perform\'s '
      + '`cursorSelect` case doing nothing (29/30, this check only: the click still logs, the host '
      + 'receives no record)',
  },
];

if (TRANSFER_CHECKS.length === 0) {
  refuse('TRANSFER_CHECKS is empty, so phase two would assert nothing and still report a pass',
    'restore the five mutants this phase exists to kill');
}

/**
 * Ctrl and Shift as `Input.dispatchKeyEvent` spells them, and the keypad label that opens the form.
 *
 * `CDP_CTRL = 2` AND `CDP_SHIFT = 8` ARE CDP'S OWN BITMASK VALUES (Alt 1, Ctrl 2, Meta 4,
 * Shift 8), which is a different encoding from the Electron `Accelerator` strings
 * `TN3270_GUI_KEYS` takes. `CDP_CTRL` alone builds the same `Ctrl+K` phase one delivers, and it
 * reaches `canvas/src/keys.ts`'s `CTRL` table through the renderer's own `keydown` listener:
 * verified by this run, since the keypad opens and its buttons become clickable. The two ORed
 * together are the Copy chord `webCopy` drives; `press` below is where the rest of the event's
 * fields are justified.
 *
 * `Xfer` IS CLICKED RATHER THAN CHORDED, deliberately, and it is the harder of the two routes:
 * `canvas/src/keys.ts`'s `CTRL` table maps Ctrl-T to `transferForm` too, so a chord would prove the
 * key table and the interception together. The BUTTON proves the key table is not involved at all
 * -- the press goes `keypadUi` click handler -> `bridge.sendAction` -> `bridgecore.ts`'s
 * `transferForm` branch -> `deps.showTransfer()`. That is the exact path the
 * `showTransfer: () => {}` mutant breaks, and `frontend/src/keypad.ts:145` is where the label comes
 * from. (The `keys.ts:97` line citation this paragraph used to carry was stale -- that entry sits
 * at `:154` today -- so it is cited by TABLE now, which cannot drift the same way.)
 */
const CDP_CTRL = 2;
const CDP_SHIFT = 8;
const CDP_META = 4;
const XFER_LABEL = 'Xfer';

/**
 * What the stand-in host "sends" in the injected receives, and what the download must hold.
 *
 * EVERY BYTE VALUE, NOT FIVE ASCII LETTERS. The download is compared byte for byte, and a file of
 * `HELLO` cannot tell a binary download from one that went through a text decode: NUL, CR, LF,
 * 0x80-0xFF and a UTF-8-invalid run are all here. `(i * 37 + 11) & 0xff` visits all 256 values in
 * its first 256 steps, because 37 is odd.
 *
 * TWO CHUNKS, split at `INJECTED_SPLIT`, so the reassembly is exercised rather than one chunk
 * being handed through whole.
 */
const INJECTED_BYTES = Uint8Array.from({ length: 300 }, (_, i) => (i * 37 + 11) & 0xff);
const INJECTED_SPLIT = 200;

/**
 * The receive the injected checks run: a CMS file, so the download name is VM's rule --
 * `defaultLocalName('NAP H A2', 'vm')` is the first two words, dotted and lowercased.
 * The expected name is written out here, NOT computed by importing `defaultLocalName`, so a
 * broken derivation cannot agree with itself.
 */
const RECEIVE_HOST_FILE = 'NAP H A2';
const RECEIVE_NAME = 'nap.h';

/**
 * A minimal CDP client over the page target's own WebSocket.
 *
 * NODE'S BUILT-IN `WebSocket` (node 26 here), so this adds no dependency -- and `ws` is not in
 * this workspace's `node_modules` to borrow. `Runtime.evaluate` with `returnByValue` is the read
 * side; `exceptionDetails` is checked on every call, because a `Runtime.evaluate` that THREW
 * still answers `{result: {}}` and a silently-undefined read is exactly how a harness scores a
 * broken page green.
 */
async function openCdp(port) {
  // The page target, polled rather than slept for: Electron answers `/json/list` before the
  // renderer has a target to list.
  let target;
  for (let waited = 0; waited < 20000 && target === undefined; waited += 200) {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`)
      .then((r) => r.json()).catch(() => []);
    target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl !== undefined);
    if (target === undefined) await new Promise((r) => { setTimeout(r, 200); });
  }
  if (target === undefined) throw new Error('CDP listed no page target within 20s');
  return connectCdp(target.webSocketDebuggerUrl);
}

/**
 * The BROWSER target, which is where Chromium's download manager is reached.
 *
 * `Browser.setDownloadBehavior` and its `Browser.downloadWillBegin` / `Browser.downloadProgress`
 * events belong to the browser session, not the page's: `/json/version`'s
 * `webSocketDebuggerUrl` is that session. A second socket rather than `Target.attachToTarget`
 * flattening, because the page client above already owns its event list and nothing here needs
 * the two interleaved.
 */
async function openBrowserCdp(port) {
  const version = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json());
  if (typeof version.webSocketDebuggerUrl !== 'string') {
    throw new Error(`CDP /json/version named no browser target: ${JSON.stringify(version)}`);
  }
  return connectCdp(version.webSocketDebuggerUrl);
}

/** One CDP session over one DevTools WebSocket: commands, the event log, and `eval`. */
async function connectCdp(wsUrl) {
  const sock = new WebSocket(wsUrl);
  await new Promise((resolveP, rejectP) => {
    const timer = setTimeout(() => rejectP(new Error('the CDP socket never opened')), 20000);
    sock.onopen = () => { clearTimeout(timer); resolveP(); };
    sock.onerror = () => { clearTimeout(timer); rejectP(new Error('the CDP socket errored')); };
  });

  let nextId = 0;
  const pending = new Map();
  const events = [];
  sock.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id === undefined) { events.push(msg); return; }
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  };

  const cmd = (method, params = {}) => new Promise((resolveP, rejectP) => {
    const id = ++nextId;
    // BOUNDED. A mistyped domain never answers at all, and an unbounded await here would hang
    // the whole run until the 120s kill -- which reads as a broken browser rather than a broken
    // harness. Every other wait in this file is bounded for the same reason.
    const timer = setTimeout(() => {
      pending.delete(id);
      rejectP(new Error(`${method} did not answer within 20s`));
    }, 20000);
    pending.set(id, (msg) => {
      clearTimeout(timer);
      if (msg.error !== undefined) rejectP(new Error(`${method}: ${JSON.stringify(msg.error)}`));
      else resolveP(msg.result);
    });
    sock.send(JSON.stringify({ id, method, params }));
  });

  return {
    cmd,
    events,
    close: () => { sock.close(); },
    /** Evaluate in the page and return the value. A THROWN expression is a harness failure. */
    eval: async (expression) => {
      const r = await cmd('Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails !== undefined) {
        throw new Error(`the page threw evaluating ${expression}\n     `
          + `${r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails)}`);
      }
      return r.result.value;
    },
  };
}

/**
 * Installed before any page script runs, so it sees the socket `bridge.js` is about to open.
 *
 * NOT A STUB AND NOT A FAKE SOCKET. `bridgecore.test.ts` injects a fake one and that is right for
 * a unit test; the whole value of THIS harness is that everything is real, so this keeps the real
 * constructor and wraps only `send`. The `hold` and `holdSelection` flags are the only exceptions,
 * and the comment block above says exactly when each is set and why.
 *
 * `feed` IS NOT A PRODUCTION HOOK: it calls the page's own `onmessage` with an `ArrayBuffer`,
 * which is precisely what Chromium hands that handler for a binary frame (`bridge.ts` sets
 * `binaryType = 'arraybuffer'`). The bytes come from `encodeServerMessage`, so `inflate`,
 * `JSON.parse`, the kind dispatch, the `atob` decode of `transferData` and `boot.onMessage` all
 * run unmodified -- and `deps.onTransfer` is on that path, which is what makes the mutant die.
 */
const PROBE_SOURCE = `
(() => {
  const H = {
    sent: [], hold: false, holdSelection: false, stashSelection: false, stashed: [], sock: null,
    stashCut: false, stashedCut: [],
    warns: [], keys: [], texts: [], drawsSinceText: 0, lastDrawAt: 0, inbound: [],
  };
  window.__tn3270Probe = H;
  /*
    WHAT THE RENDERER PAINTS AS TEXT, AND WHETHER THE SCREEN HAS BEEN REDRAWN SINCE, for
    \`webCopyRetry\` only. \`renderer.ts\`'s message painter and its status-line notice
    (\`statusNotice.ts\`, since 2026-12-27) are the page's ONLY \`fillText\` callers (the 3270 screen
    is atlas glyphs, \`drawImage\` per cell through \`blit\`), so \`texts\` is exactly the messages
    and notices painted. \`drawsSinceText > 0\` means \`paint\` -- which clears the whole canvas
    first -- has run since the last one with NO NOTICE UP: the message is GONE. (A paint with a
    notice up ends in the notice's \`fillText\`, which resets it; no check that reads it has one up.) Counted on the prototype, so the
    real drawing still happens. \`lastDrawAt\` is the wall-clock time of the latest draw, for
    \`webClickMovesCursor\`'s readiness wait: the fake host runs in THIS machine's clock too.
  */
  const P2D = CanvasRenderingContext2D.prototype;
  const realFillText = P2D.fillText;
  P2D.fillText = function (...a) { H.texts.push(String(a[0])); H.drawsSinceText = 0; return realFillText.apply(this, a); };
  const realDrawImage = P2D.drawImage;
  P2D.drawImage = function (...a) {
    H.drawsSinceText += 1; H.lastDrawAt = Date.now(); return realDrawImage.apply(this, a);
  };
  /*
    EVERY KEYDOWN AS IT ARRIVES, WHICH IS A DIAGNOSTIC AND DELIBERATELY NOT AN ASSERTION TARGET.

    \`webCopy\` dispatches a CDP \`Ctrl+Shift+C\`, and the branch that claims it matches on
    \`e.code === 'KeyC'\` with \`shiftKey\` -- four fields CDP will happily deliver EMPTY rather than
    reject, which is the \`sendInputEvent\`-with-a-bad-keyCode shape this repo has recorded. So when
    the chord fails, "the event the page received" and "the event the harness meant to send" have
    to be separable, or the failure names the product for a harness bug.

    CAPTURE PHASE, so this runs BEFORE \`renderer.ts\`'s own bubble-phase window listener and
    records the event as it ARRIVED -- not as the renderer left it after \`preventDefault()\`.

    IT PROVES NOTHING ABOUT THE PRODUCT ON ITS OWN and must never be the witness a check passes on:
    it reports what the HARNESS INJECTED, which is the "do not assert on a value you injected" rule.
    The real witnesses stay the gateway's own log line and the real OS clipboard. This is here so a
    red run can be diagnosed, and \`webCopy\` prints it only in its FAILURE message.
  */
  window.addEventListener('keydown', (e) => {
    H.keys.push({
      key: e.key, code: e.code, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey,
      metaKey: e.metaKey, altKey: e.altKey, isTrusted: e.isTrusted,
    });
  }, true);
  /*
    THE PAGE'S OWN WARNINGS, KEPT BECAUSE THE CLIPBOARD'S FAILURES ARRIVE ONLY THAT WAY.

    \`writeClipboard\` reports both of its failure routes through an injected \`warn\`, and
    \`bridge.ts\` passes \`console.warn\` -- so "this browser has no clipboard API" and "the browser
    refused the clipboard: NotAllowedError ..." are console lines and nothing else. Without this
    the \`webCopy\` check below could only say the clipboard did not change, which is the symptom
    of a missing API, a refused permission, an unfocused document AND a broken gateway alike.

    THE REAL \`console.warn\` STILL RUNS, so main's \`console-message\` forwarding is unaffected.
  */
  const realWarn = console.warn.bind(console);
  console.warn = (...args) => { H.warns.push(args.map(String).join(' ')); realWarn(...args); };
  const Real = window.WebSocket;
  const Wrapped = function (...args) {
    const s = new Real(...args);
    H.sock = s;
    /*
      THE KIND OF EVERY INBOUND MESSAGE, IN ARRIVAL ORDER, decoded here independently of the
      bridge (\`encodeServerMessage\` deflates JSON; \`DecompressionStream('deflate')\` is the zlib
      format it writes). For \`webCutNotice\` and \`webOverlayPaste\`: "the frame AFTER the notice
      has arrived" is asserted from the wire, not assumed from a sleep. A slot per message, filled
      when its own decode finishes, so a slow decode cannot reorder the list.
    */
    s.addEventListener('message', (e) => {
      const n = H.inbound.length;
      H.inbound.push('?');
      try {
        new Response(new Blob([e.data]).stream().pipeThrough(new DecompressionStream('deflate')))
          .text().then((t) => { H.inbound[n] = String(JSON.parse(t).kind); })
          .catch(() => { H.inbound[n] = 'unreadable'; });
      } catch { H.inbound[n] = 'unreadable'; }
    });
    const realSend = s.send.bind(s);
    s.send = (data) => {
      const text = typeof data === 'string' ? data : '<binary>';
      H.sent.push(text);
      if (H.hold && text.includes('"transferStart"')) return;
      if (H.holdSelection && text.includes('"kind":"selection"')) return;
      // \`webCopyRetry\`: KEPT, not dropped, so the SAME frame -- same seq, same rect, the waiter
      // the page registered for it -- can be sent late by \`releaseSelection\`.
      if (H.stashSelection && text.includes('"kind":"selection"')) { H.stashed.push(data); return; }
      // \`webCutStaleNotice\`: the cut frame KEPT, so the page's state between sending it and the
      // gateway's answer can be read without racing that answer; \`releaseCut\` sends it.
      if (H.stashCut && text.includes('"kind":"cut"')) { H.stashedCut.push(data); return; }
      realSend(data);
    };
    H.releaseCut = () => {
      H.stashCut = false;
      const out = H.stashedCut.splice(0);
      for (const d of out) realSend(d);
      return out.length;
    };
    H.releaseSelection = () => {
      H.stashSelection = false;
      const out = H.stashed.splice(0);
      for (const d of out) realSend(d);
      return out.length;
    };
    return s;
  };
  Wrapped.prototype = Real.prototype;
  for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) Wrapped[k] = Real[k];
  window.WebSocket = Wrapped;
  H.feed = (b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    H.sock.onmessage({ data: bytes.buffer });
  };
})();
`;

/**
 * PHASE TWO, start to finish: a second browser against the SAME gateway, driven over CDP.
 *
 * A SECOND BROWSER RUN AND NOT A CONTINUATION OF THE FIRST. Phase one's Electron exits when
 * `quitIfKeysOnly` fires -- that is how it reports -- so there is no window left to attach to.
 * Reusing one gateway is deliberate and safe for the reason `browser-shot.mjs` records: a second
 * `hello` with no session id creates a SECOND replayed session, so the two phases cannot see each
 * other's state.
 *
 * SEQUENTIAL WITH PHASE ONE, never concurrent: two Electrons under one Xvfb race for the display,
 * and `xvfb.mjs`'s own docstring says so.
 *
 * Returns the number of checks that FAILED. Every failure is counted and reported rather than
 * thrown, so one broken check still lets the others say something -- the posture
 * `browser-shot.mjs` takes with its per-case `fail`.
 *
 * READS `serverOut`, WHICH IS DECLARED BELOW THIS FUNCTION, and that is safe for the one reason
 * this repository insists on spelling out: `serverOut` is a `let` at the top level and this is a
 * closure over it, so what makes the read legal is WHEN it runs -- the single call site is far
 * below that declaration, after the gateway has been spawned and its pipes wired. The recorded
 * finding elsewhere in this project is that OPTIONAL CHAINING DOES NOT GUARD A TDZ, so the call
 * site's position IS the guard; do not hoist the call above the declaration to "tidy" the flow.
 */
async function runTransferPhase(url) {
  let bad = 0;
  const done = new Set();
  const ok = (check, detail) => {
    done.add(check.name);
    console.log(`ok       ${check.name}${check.kind === 'injected' ? ' (injected)' : ''}: ${detail}`);
  };
  /**
   * A failure prints WHAT WAS SUPPOSED TO BE TRUE as well as what was seen.
   *
   * `check.what` is in the table for exactly this: `why` says how it went wrong and the measured
   * values say in what way, but a reader who has never seen this file still needs the claim
   * itself. `check.mutant` follows, so the first thing a reader can do is reproduce the proof.
   */
  const no = (check, why, detail = '') => {
    bad += 1;
    done.add(check.name);
    console.log(`FAIL     ${check.name}: ${why}`);
    if (detail !== '') console.log(`         ${detail}`);
    console.log(`         what should be true: ${check.what}`);
    console.log(`         the mutant this check exists to kill: ${check.mutant}`);
  };
  const check = (name) => {
    const found = TRANSFER_CHECKS.find((c) => c.name === name);
    // A TYPO IN A NAME MUST NOT SILENTLY SKIP A CHECK. Without this the `done` bookkeeping below
    // would report the check as never run, which is the right answer but names the wrong cause.
    if (found === undefined) throw new Error(`no TRANSFER_CHECKS entry named ${name}`);
    return found;
  };

  /**
   * A PRIVATE `--user-data-dir`, which is what makes `--remote-debugging-port=0` readable.
   *
   * Chromium writes the kernel-chosen port into `DevToolsActivePort` inside the profile directory,
   * and that is the only machine-readable place it appears -- the `DevTools listening on ws://...`
   * line goes to stderr unprefixed and is not part of any contract. Port 0 rather than a fixed
   * number for the reason `--listen 0` is used for the gateway: a stale listener from a previous
   * run must not be able to make this one drive the wrong browser.
   *
   * REMOVED IN THE `finally` BELOW. A left-behind profile is not merely untidy: a stale
   * `DevToolsActivePort` in a REUSED directory would be read before the new browser rewrote it,
   * and a run that attached to nothing would then wait out its timeout.
   */
  const profile = mkdtempSync(join(tmpdir(), 'tn3270-browser-clicks-'));
  /**
   * WHERE CHROMIUM WRITES THE DOWNLOADS, a fresh directory of this run's own, removed in the
   * `finally`. It is never listed or watched: each download's file is found by the GUID the
   * browser's own `downloadWillBegin` event names, which is what `allowAndName` saves it as.
   */
  const downloadDir = mkdtempSync(join(tmpdir(), 'tn3270-browser-clicks-dl-'));
  let browserCdp;
  let cdp;
  let child;
  let childOut = '';
  try {
    child = spawn(electron, [guiMain, ...ELECTRON_ARGV,
      `--user-data-dir=${profile}`, '--remote-debugging-port=0'],
    { env: guiEnv({ TN3270_GUI_URL: url }) });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { childOut += d; });
    child.stderr.on('data', (d) => { childOut += d; });

    const portFile = join(profile, 'DevToolsActivePort');
    let port;
    for (let waited = 0; waited < 30000 && port === undefined; waited += 200) {
      if (existsSync(portFile)) {
        const first = readFileSync(portFile, 'utf8').split('\n')[0]?.trim();
        if (first !== undefined && first !== '') { port = first; break; }
      }
      await new Promise((r) => { setTimeout(r, 200); });
    }
    if (port === undefined) {
      console.log('FAIL     the browser never published a DevTools port, so phase two drove nothing');
      process.stdout.write(childOut);
      return TRANSFER_CHECKS.length;
    }

    cdp = await openCdp(port);
    /**
     * THE DOWNLOAD WITNESS: Chromium's own download manager, over CDP.
     *
     * `allowAndName` saves each download as `<downloadPath>/<guid>` and `eventsEnabled` reports
     * it -- `Browser.downloadWillBegin` carries the `suggestedFilename` the page's `<a download>`
     * gave it, and `Browser.downloadProgress` reaches `completed` when the file is whole. Set on
     * the BROWSER target. Without it Electron applies its own default, and `gui/src/main.ts` has no
     * `will-download` handler: Electron's documentation says that routine "usually prompts a save
     * dialog", which under Xvfb is a modal nobody can click. (Not measured here; this check does
     * not depend on it.)
     *
     * NO PRODUCTION HOOK: `gui/src/main.ts` stays untouched, as this phase's header requires.
     */
    browserCdp = await openBrowserCdp(port);
    await browserCdp.cmd('Browser.setDownloadBehavior',
      { behavior: 'allowAndName', downloadPath: downloadDir, eventsEnabled: true });
    await cdp.cmd('Runtime.enable');
    await cdp.cmd('Page.enable');
    await cdp.cmd('DOM.enable');

    /**
     * INSTALLED, THEN RELOADED, and the order is the whole point.
     *
     * `addScriptToEvaluateOnNewDocument` applies to the NEXT document, not the current one, and
     * by the time CDP is attached `bridge.js` has already opened its socket. Without the reload
     * the wrapper would be installed over a page whose socket predates it, `H.sock` would stay
     * `null`, and the injected check would fail with a null dereference rather than with
     * anything about the product.
     *
     * BUT THE FIRST LOAD MUST FINISH FIRST, AND SKIPPING THAT WAIT PRODUCES A FALSE ALARM --
     * MEASURED 2026-10-07 while writing this. A reload issued while the first document's module
     * graph is still being fetched ABORTS it: `bridge.js`'s request dies with `ERR_ABORTED`, so
     * `window.tn3270` is never assigned, and `renderer.js` -- which reads it in its module body
     * -- threw `Cannot read properties of undefined (reading 'onAtlas')`. That is the exact
     * string this file's own header records for a MISSING SERVED MODULE, so the harness
     * manufactured the most misleading error it knows how to report. Every check still passed,
     * because the reloaded page was fine; only the error scan reddened.
     *
     * `window.tn3270` IS THE THING WAITED ON, not `readyState`: it is the last thing `bridge.js`
     * assigns, so its presence means that module evaluated to completion.
     */
    let firstLoadFinished = false;
    for (let waited = 0; waited < 20000 && !firstLoadFinished; waited += 200) {
      firstLoadFinished = await cdp.eval('typeof window.tn3270') === 'object';
      if (!firstLoadFinished) await new Promise((r) => { setTimeout(r, 200); });
    }
    // REPORTED RATHER THAN RELOADED ANYWAY. Falling through would reload a page that never
    // loaded, and every check below would then fail against a second broken load -- naming the
    // reload as the suspect instead of whatever stopped the first one.
    if (!firstLoadFinished) {
      console.log('FAIL     the served page never assigned window.tn3270, so bridge.js did not load');
      process.stdout.write(childOut);
      console.log('--- gateway output ---');
      process.stdout.write(serverOut);
      return TRANSFER_CHECKS.length;
    }
    await cdp.cmd('Page.addScriptToEvaluateOnNewDocument', { source: PROBE_SOURCE });
    await cdp.cmd('Page.reload');
    // The same generous settle phase one uses, and for its stated reason: the page fetches its
    // modules over HTTP and builds the keypad and the form before anything is clickable.
    await new Promise((r) => { setTimeout(r, 4000); });

    if (await cdp.eval('window.__tn3270Probe.sock === null') === true) {
      console.log('FAIL     the page opened no WebSocket after the reload, so nothing here is driven');
      process.stdout.write(childOut);
      return TRANSFER_CHECKS.length;
    }

    /**
     * One real keystroke pair, entering where `sendInputEvent` does.
     *
     * `code` IS NOT DECORATION AND IS THE FIELD THE COPY CHORD TURNS ON. `actionForKey` matches
     * `Ctrl-Shift-C` on `e.code === 'KeyC'` and not on `e.key`, deliberately -- `e.key` is the
     * shifted, layout-dependent form, and caps lock inverts it -- so an event dispatched without a
     * real `code` reaches the renderer with `code: ''` and the branch cannot fire. CDP is fussy
     * enough about these four fields to deliver a USELESS event rather than an error, which this
     * repo has recorded for `sendInputEvent` and an invalid `keyCode`; so `webCopy` REPORTS what
     * the page's keydown listener actually received -- `PROBE_SOURCE`'s `keys` log, read by
     * `chordCopy` and printed in the failure message -- rather than leaving a reader to assume
     * this call built what it meant to.
     *
     * MEASURED 2026-10-27 with `key:'C'`, `code:'KeyC'`, `keyCode:67` and `CDP_CTRL | CDP_SHIFT`:
     * the page's own capture-phase listener saw
     * `{key:'C', code:'KeyC', shift:true, ctrl:true, meta:false, alt:false, isTrusted:true}` --
     * so the chord arrives as a real, trusted event with the physical key the branch needs.
     */
    const press = async (key, code, keyCode, modifiers = 0) => {
      for (const type of ['keyDown', 'keyUp']) {
        await cdp.cmd('Input.dispatchKeyEvent', {
          type, key, code, modifiers,
          windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode,
        });
      }
    };

    /**
     * N REAL CLICKS ON ONE CELL: press/release pairs at its center with NO move between, so the
     * renderer's 4 px threshold is never crossed and each release is a click, not a drag.
     *
     * BACK TO BACK, NO SLEEPS. The renderer counts from `e.timeStamp` against 300 ms, and CDP's
     * `Input.dispatchMouseEvent` without a `timestamp` stamps each event with the time Chromium
     * receives it, so the gaps are this process's CDP round trips -- a few ms each on this box.
     * `clickCount` is set as a real browser would (1, 2, 3) though the renderer ignores it.
     * FLAKE RISK, STATED: a stall of more than 300 ms (a loaded machine) between two of these
     * round trips would split the sequence, and the gateway's `click N` line -- asserted below --
     * would then name the wrong N, so it fails loudly rather than passing on the wrong count.
     *
     * `modifiers` is CDP's bitmask (`CDP_CTRL | CDP_SHIFT` for the light pen), on the press AND
     * the release, as a held chord is: the renderer reads ctrlKey/shiftKey off the press, and a
     * release without them would test a gesture no operator makes.
     *
     * Returns '' or why it could not click, with `coveredBy`'s rule: a cell under an overlay
     * would be pressed on the OVERLAY.
     */
    const clickCell = async (row, col, n, modifiers = 0) => {
      const a = JSON.parse(await cdp.eval(
        `JSON.stringify(window.__tn3270CellCenter(${row}, ${col}))`));
      if (a === null) return `NO SUCH CELL (${row},${col})`;
      const hit = await cdp.eval(`(() => {
        const h = document.elementFromPoint(${a.x}, ${a.y});
        return h === null ? 'OUTSIDE THE VIEWPORT'
          : (h.id !== '' ? '#' + h.id : h.tagName.toLowerCase());
      })()`);
      if (hit !== '#screen') return `THE SCREEN IS COVERED AT (${row},${col}): ${hit}`;
      for (let i = 1; i <= n; i += 1) {
        await cdp.cmd('Input.dispatchMouseEvent',
          { type: 'mousePressed', x: a.x, y: a.y, button: 'left', clickCount: i, buttons: 1,
            modifiers });
        await cdp.cmd('Input.dispatchMouseEvent',
          { type: 'mouseReleased', x: a.x, y: a.y, button: 'left', clickCount: i, buttons: 0,
            modifiers });
      }
      return '';
    };

    /*
      ONE PRINTABLE CHARACTER -- AND THE `char` EVENT HERE IS A WORKAROUND FOR A REAL BUG IN THE
      PRODUCT, WHICH IS WORTH WRITING DOWN RATHER THAN QUIETLY DEPENDING ON.

      **MEASURED 2026-10-07, AND IT IS A DEFECT IN THE SERVED PAGE, NOT IN THIS HARNESS:
      KEYSTROKES AIMED AT THE TRANSFER FORM'S INPUTS DO NOT REACH THEM, AND ARE SENT TO THE HOST
      INSTEAD.** `renderer.ts:268` registers `window.addEventListener('keydown', ...)`, which sees
      every keystroke in the page -- including one whose target is `#transfer-localFile` -- and
      `actionForKey` claims any single-code-point `key` as `{kind:'type'}`, then calls
      `e.preventDefault()`. Preventing the default on `keydown` is what SUPPRESSES the character,
      so the field stays empty while the letter goes down the socket to the mainframe.

      Proved three ways against the built page, with a faithful `keyDown`(text)/`keyUp` pair and
      the caret in `Local file`:

        1. the field's own `keydown` listener fired with `defaultPrevented` true, and NEITHER
           `beforeinput` NOR `input` fired at all -- `{keydown:2, defaultPrevented:2,
           beforeinput:0, input:0}`, field value `""`;
        2. the gateway's `--log-actions` showed the leak by name:
           `action: {"kind":"type","text":"a"}` and `"b"` for two letters typed into the field,
           and `backspace`, `left`, `home` and `tab` for those four keys pressed in it;
        3. adding `e.stopPropagation()` on `#transfer-overlay`'s `keydown` -- so the window
           listener never sees it -- made the very next keystroke land in the field (`"w"`) and
           sent nothing. That isolates the cause to the window-level listener.

      SO THIS IS A PRODUCT BUG AND THE FIX BELONGS IN PRODUCTION CODE, not here: the page needs
      the overlays to keep keystrokes aimed at their own controls away from `renderer.ts`'s window
      listener, or that listener needs to ignore events whose target is an editable element. It is
      NOT fixed in this commit, which only adds cover; it is reported with the task.

      WHY THE EXTRA `char` EVENT IS STILL THE RIGHT THING FOR THIS HARNESS. Chromium's own
      pipeline derives the character from the OS and suppresses it on a prevented `keydown`; CDP's
      `char` is a SEPARATE injected event that is not suppressed, so sending it puts the letter in
      the field. That is the behavior the form would have once the bug is fixed, which is what
      lets the checks below assert the form's REAL logic -- the nothing-staged guard, the refusal,
      the field applicability -- instead of all failing on the typing bug. The leaked `type`
      actions still happen on the side (visible in this run's own gateway log) and are harmless
      against a replay.

      WHAT THIS COSTS IN HONESTY, STATED PLAINLY: the field values below are entered by a REAL
      Chromium input event, but by one a physical keyboard would not generate on its own in the
      presence of that `preventDefault`. Everything else in these checks -- the clicks, the
      chooser, the socket, the DOM reads -- is unaffected.
    */
    const typeChar = async (ch) => {
      // A PLAIN keyDown/keyUp PAIR, WHICH IS WHAT A PHYSICAL KEYBOARD SENDS.
      //
      // THIS USED TO NEED AN EXPLICIT CDP `char` EVENT AS A WORKAROUND, and the workaround is
      // gone because the bug it worked around is FIXED. `renderer.ts`'s `window` keydown listener
      // claimed every printable key for the 3270 screen and called `preventDefault()` without
      // looking at the event target, so a letter typed into `#transfer-localFile` was sent TO THE
      // MAINFRAME and the field stayed empty. This phase is what found it.
      //
      // MEASURED 2026-10-07: with the listener now ignoring INPUT/TEXTAREA/SELECT targets, these
      // seven checks pass 7/7 on keyDown/keyUp alone. That is the honest version -- the harness no
      // longer sends an event a real keyboard would not produce, so what it proves is what an
      // operator would experience.
      for (const type of ['keyDown', 'keyUp']) {
        await cdp.cmd('Input.dispatchKeyEvent', { type, key: ch, text: ch, unmodifiedText: ch });
      }
    };

    /**
     * A REAL MOUSE CLICK at an element's center, asked of the browser rather than computed here.
     *
     * The rectangle comes from `getBoundingClientRect`, so there is no second copy of the layout
     * -- the property this file's header insists on for the keypad, applied to the form. The
     * click then goes in through `Input.dispatchMouseEvent`, so Chromium does the hit testing: a
     * button that is covered, off screen or `display:none` is NOT clicked, which is exactly what
     * makes this a real check rather than a `.click()` on an invisible node.
     */
    const clickCenter = async (selector) => {
      const at = await cdp.eval(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (el === null) return null;
        const r = el.getBoundingClientRect();
        return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
      })()`);
      if (at === null) throw new Error(`there is no ${selector} to click`);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await cdp.cmd('Input.dispatchMouseEvent', {
          type, x: at.x, y: at.y, button: 'left', clickCount: 1,
          buttons: type === 'mousePressed' ? 1 : 0,
        });
      }
    };

    const statusText = () => cdp.eval('document.getElementById("transfer-status").textContent');
    /**
     * EVERY DOWNLOAD CHROMIUM HAS BEGUN THIS RUN, in order, as its download manager reported them:
     * `{ guid, url, suggestedFilename, frameId }`. Read off the BROWSER session's event log, so a
     * download is counted whether or not the page thinks it made one.
     */
    const downloadsBegun = () => browserCdp.events
      .filter((e) => e.method === 'Browser.downloadWillBegin').map((e) => e.params);
    /**
     * Wait, bounded, for one download to finish, and return its last reported state.
     *
     * `completed` is the browser saying the file at `<downloadDir>/<guid>` is whole; reading it
     * any earlier could compare a partial file. `canceled` and a timeout are returned rather than
     * thrown, so the caller's assertion reports what the browser said.
     */
    const downloadSettled = async (guid, ms = 8000) => {
      let last;
      for (let waited = 0; waited < ms; waited += 100) {
        last = browserCdp.events.filter((e) => e.method === 'Browser.downloadProgress'
          && e.params.guid === guid).at(-1)?.params;
        if (last?.state === 'completed' || last?.state === 'canceled') return last;
        await new Promise((r) => { setTimeout(r, 100); });
      }
      return last ?? { state: 'never reported' };
    };
    /**
     * HOW LONG A DOWNLOAD IS GIVEN TO APPEAR before "none" is believed. The `<a download>` click is
     * synchronous in the page and `downloadWillBegin` followed it within a few hundred ms in every
     * measured run; two seconds is the quiet window both the "exactly one" and the "zero" claims
     * wait out, so neither is decided by reading too early.
     */
    const DOWNLOAD_QUIET_MS = 2000;
    const sentCount = () => cdp.eval('window.__tn3270Probe.sent.length');
    /**
     * Wait for the status line to say something, bounded, rather than sleeping a guess.
     *
     * The form is driven by real events and -- for `liveRefusal` -- by a round trip to the
     * gateway, so a fixed sleep is either a flake or a waste. On a timeout the LAST TEXT SEEN is
     * returned rather than thrown, so the caller's own assertion reports what the line actually
     * said instead of "timed out".
     */
    const waitForStatus = async (matches, ms = 8000) => {
      let last = '';
      for (let waited = 0; waited < ms; waited += 100) {
        last = await statusText();
        if (matches(last)) return last;
        await new Promise((r) => { setTimeout(r, 100); });
      }
      return last;
    };

    // ===== picker: Alt+M, a click, and the gateway's answer ====================================
    //
    // THE KEYPAD FIRST, so "opening the picker closes the others" is observed rather than assumed:
    // Ctrl+K opens it, Alt+M must hide it. `CDP_ALT` is CDP's own Alt bit (Alt 1, Ctrl 2, Meta 4,
    // Shift 8). The WITNESS for the round trip is the PAGE'S OWN STATE AFTER THE REPLY -- the
    // radio is checked and no longer by the browser alone, since `sent` must hold the frame and
    // the gateway's `geometryChoices` is what writes `checked` back. An unwired `onGeometryChoices`
    // draws NO radios at all, so the click cannot even be attempted.
    {
      const CDP_ALT = 1;
      await press('k', 'KeyK', 75, CDP_CTRL);
      await new Promise((r) => { setTimeout(r, 400); });
      const pickerUp = () => cdp.eval('document.getElementById("geometry-overlay").hidden === false');
      await press('m', 'KeyM', 77, CDP_ALT);
      await new Promise((r) => { setTimeout(r, 600); });
      const pickerShown = await pickerUp();
      const keypadHidden = await cdp.eval('document.getElementById("keypad-overlay").hidden === true');
      // Alt+M TOGGLES: closed by the chord, then opened again for the click.
      await press('m', 'KeyM', 77, CDP_ALT);
      await new Promise((r) => { setTimeout(r, 300); });
      const toggledShut = !(await pickerUp());
      await press('m', 'KeyM', 77, CDP_ALT);
      await new Promise((r) => { setTimeout(r, 300); });
      const radios = await cdp.eval('document.querySelectorAll("#geometry-choices input[type=radio]").length');
      // THE DISCONNECT BUTTON (2026-11-05), first in the picker and DISABLED here: a replay gateway
      // never connects, and the button is enabled only while connected (geometryOverlay.test.ts).
      const disconnectBtn = await cdp.eval('(() => { const b = document.querySelector('
        + '"#geometry-choices > button.geometry-disconnect"); return b === null ? null : '
        + '{ text: b.textContent, disabled: b.disabled, first: b === b.parentElement.firstElementChild }; })()');
      const before = await cdp.eval(
        `document.querySelector("#geometry-choices input[value='${DEFAULT_MODEL}']")?.checked ?? null`);
      const sentBefore = await sentCount();
      let after = null;
      let frame = [];
      if (radios > 0) {
        await clickCenter('#geometry-choices input[value="3278-4-E"]');
        for (let waited = 0; waited < 4000; waited += 100) {
          frame = await cdp.eval(
            `window.__tn3270Probe.sent.slice(${sentBefore}).filter((t) => t.includes('setGeometry'))`);
          after = await cdp.eval('(() => { const c = document.querySelector('
            + '"#geometry-choices input:checked[name=geometry-model]"); return c === null ? null : c.value; })()');
          if (frame.length > 0 && after === '3278-4-E') break;
          await new Promise((r) => { setTimeout(r, 100); });
        }
      }
      // AND THE STATUS LINE IS EMPTY: a refusal or reset would have put its notice there.
      const status = await cdp.eval('document.getElementById("geometry-status").textContent');
      /*
        AN ARROW KEY IS MOVEMENT, NOT A PICK (review, 2026-11-05): Chromium moves the check and
        fires `change` and a keyboard click on 3278-5, and none of that may send. Enter then does.
        The focus is on the clicked radio, so these go to it.
      */
      const sentBeforeArrow = await sentCount();
      await press('ArrowDown', 'ArrowDown', 40);
      await new Promise((r) => { setTimeout(r, 500); });
      const arrowed = await cdp.eval('document.activeElement?.value ?? null');
      const arrowSent = await cdp.eval(
        `window.__tn3270Probe.sent.slice(${sentBeforeArrow}).filter((t) => t.includes('setGeometry'))`);
      await press('Enter', 'Enter', 13);
      let enterSent = [];
      for (let waited = 0; waited < 3000 && enterSent.length === 0; waited += 100) {
        enterSent = await cdp.eval(
          `window.__tn3270Probe.sent.slice(${sentBeforeArrow}).filter((t) => t.includes('setGeometry'))`);
        if (enterSent.length === 0) await new Promise((r) => { setTimeout(r, 100); });
      }
      await new Promise((r) => { setTimeout(r, 300); });
      /*
        Alt+M WITH THE RADIO STILL FOCUSED CLOSES IT. `renderer.ts` ignores keydowns aimed at an
        INPUT, so before the overlay's own listener this did nothing (measured 2026-11-04:
        `closed again: false`).
      */
      const focusOnRadio = await cdp.eval('document.activeElement?.type === "radio"');
      await press('m', 'KeyM', 77, CDP_ALT);
      await new Promise((r) => { setTimeout(r, 300); });
      const closed = !(await pickerUp());
      const want = '{"kind":"setGeometry","model":"3278-4-E"}';
      const wantEnter = '{"kind":"setGeometry","model":"3278-5"}';
      // `PICKER_RADIOS` radios, one per model plus None and Auto; see its definition.
      if (pickerShown && keypadHidden && toggledShut && radios === PICKER_RADIOS && before === true
        && frame.length === 1 && frame[0] === want && after === '3278-4-E' && status === ''
        && arrowed === '3278-5' && arrowSent.length === 0
        && enterSent.length === 1 && enterSent[0] === wantEnter && focusOnRadio && closed
        && disconnectBtn?.text === 'Disconnect' && disconnectBtn.disabled === true && disconnectBtn.first === true) {
        ok(check('picker'), `Alt+M showed ${radios} radios with ${DEFAULT_MODEL} checked and closed the keypad, `
          + `and Alt+M shut it; the click sent ${frame[0]}, the gateway's reply checked 3278-4-E with `
          + `no notice; ArrowDown moved to 3278-5 and sent nothing, Enter sent ${enterSent[0]}, and `
          + 'Alt+M closed it with the radio focused; Disconnect sat first, disabled (never connected)');
      } else {
        no(check('picker'), 'the picker did not open, send, or reflect the gateway\'s answer',
          `shown: ${pickerShown}, keypad hidden: ${keypadHidden}, Alt+M shut it: ${toggledShut}, `
          + `radios: ${radios} (want ${PICKER_RADIOS}), `
          + `${DEFAULT_MODEL} checked first: ${before}, sent: ${JSON.stringify(frame)} (want [${want}]), `
          + `checked after: ${JSON.stringify(after)}, status: ${JSON.stringify(status)}, `
          + `arrowed to: ${JSON.stringify(arrowed)} (want "3278-5"), arrow sent: `
          + `${JSON.stringify(arrowSent)} (want []), Enter sent: ${JSON.stringify(enterSent)} `
          + `(want [${wantEnter}]), focus on a radio: ${focusOnRadio}, closed by Alt+M: ${closed}, `
          + `Disconnect button: ${JSON.stringify(disconnectBtn)} (want first, disabled)`);
      }
    }

    // ===== overlay: the Xfer BUTTON opens the form ============================================
    //
    // `Ctrl+K` first, because the keypad starts hidden on every page load (the no-persistence
    // decision) and an invisible button cannot be clicked by a real mouse event.
    await press('k', 'KeyK', 75, CDP_CTRL);
    await new Promise((r) => { setTimeout(r, 600); });
    const keypadUp = await cdp.eval('document.getElementById("keypad-overlay").hidden === false');
    const xferVisible = await cdp.eval(
      `(() => {
         const b = document.querySelector('button[data-label=' + ${JSON.stringify(JSON.stringify(XFER_LABEL))} + ']');
         return b !== null && b.offsetParent !== null;
       })()`);
    if (!keypadUp || !xferVisible) {
      no(check('overlay'), 'the keypad never opened, so the Xfer button could not be clicked',
        `keypad shown: ${keypadUp}, Xfer visible: ${xferVisible}`);
    } else {
      await clickCenter(`button[data-label=${JSON.stringify(XFER_LABEL)}]`);
      await new Promise((r) => { setTimeout(r, 600); });
      const shown = await cdp.eval('document.getElementById("transfer-overlay").hidden === false');
      // THE FIELD ROWS TOO, because a shown but EMPTY overlay would pass a visibility check
      // alone. `#transfer-fields` is empty in `index.html` and filled by `transferBoot.ts`'s
      // `render` from `TRANSFER_FIELDS`, so a row count is cover for that render having run.
      //
      // NOT ALL TEN, and the arithmetic is `applicable()`'s, not this file's: `newTransferForm()`
      // starts at `direction=send, host=tso, mode=binary`, and fields that do not apply to that
      // are withheld (`cr`, for one, is meaningless on a binary transfer). The run prints the
      // real count -- 7 at the time of writing.
      //
      // ASSERTED AS `> 1` RATHER THAN AN EXACT COUNT, deliberately: pinning the number here would make
      // this a SECOND COPY of the applicability rules, which is the one thing this file's header
      // argues against for the keypad layout. What is being covered is that `render` ran at all,
      // and the count is PRINTED so a reader sees the real number either way.
      const rows = await cdp.eval(
        'document.querySelectorAll("#transfer-fields [data-role=value]").length');
      /*
        THE DIRECTION NAMES BOTH ENDPOINTS, read off the SELECTED OPTION'S TEXT in a real browser.

        The bare words `send`/`receive` cost the user their own `PROFILE EXEC A` on 2026-10-07
        (`live-testing.md`), so this is a data-loss guard rather than a cosmetic one. The text
        comes from `frontend`'s `directionLabel` by way of `UiField.optionLabels`, and asserting
        the RENDERED text is what proves the chain reached the DOM -- a `<select>` built from the
        bare `options` would still pass every row count above.

        AND THE VALUE MUST STILL BE THE BARE WORD: `formKeywords` emits `Direction=${value}`, so a
        `<option value>` carrying the label would submit `Direction=send: local to host` and be
        refused by our own validator. Both halves are checked, because only together do they show
        a DISPLAY mapping rather than a renamed value.
      */
      const dirText = await cdp.eval(
        'document.getElementById("transfer-direction").selectedOptions[0].textContent');
      const dirValue = await cdp.eval('document.getElementById("transfer-direction").value');
      if (shown && rows > 1 && dirText.includes('local to host') && dirValue === 'send') {
        ok(check('overlay'),
          `the Xfer button opened the overlay, with ${rows} field rows drawn and the direction `
          + `reading ${JSON.stringify(dirText)} while still submitting ${JSON.stringify(dirValue)}`);
      } else {
        no(check('overlay'), 'clicking Xfer did not produce a populated transfer overlay',
          `overlay shown: ${shown}, field rows: ${rows}, `
          + `direction text: ${JSON.stringify(dirText)}, value: ${JSON.stringify(dirValue)}`);
      }
    }

    // ===== viewport: Start is on screen AND is what the browser finds over it =================
    //
    // NOT A CANVAS-DISPLACEMENT CHECK, and that is a correction rather than a preference.
    // MEASURED 2026-10-07 in Task 8: `#transfer-overlay` FOLLOWS `<canvas id="screen">` in
    // document order, so a `position: static` one lands BELOW the canvas and cannot displace it
    // -- the canvas rect came back byte-identical either way and `browser-shot.mjs` still scored
    // 1/1 with the mutant in place. Re-measured here while writing this check: with the overlay
    // shown, the canvas rect is `x:0 y:0 width:800 height:600` at this harness's default window
    // size, which is the window, so there is nothing for a displacement assertion to see.
    //
    // What `static` actually breaks is the FORM. Measured in Task 8's probe at a 773px viewport:
    // the form's top edge sat at y=773, entirely below the fold, `body.scrollHeight` grew from
    // 773 to 1105, and `elementFromPoint` over Start returned `null`. So containment and
    // hit-testability are what is asserted, which is what the mutation actually moves.
    //
    // REPRODUCED HERE 2026-10-07 at THIS harness's 600px viewport, which is the proof that the
    // assertion below is the one that can fail: with the mutant applied (build 0), this check
    // printed `start top=890.39 bottom=919.39; overlay top=600 bottom=932.39; innerHeight=600
    // scrollHeight=932 elementFromPoint=null`. The overlay's top edge is exactly `innerHeight`,
    // i.e. the first pixel past the fold -- the same shape as the 773/773 reading, because the
    // number that matters is the CANVAS HEIGHT the static overlay is pushed below, and the canvas
    // fills the viewport in both.
    //
    // BOTH HALVES, because either alone is weaker than it looks: a containment check alone passes
    // for a button under an opaque sibling, and a hit test alone passes for a button at the
    // viewport origin with the rest of the form off screen.
    const geom = await cdp.eval(`(() => {
      const el = document.getElementById('transfer-start');
      const r = el.getBoundingClientRect();
      const mid = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      const overlay = document.getElementById('transfer-overlay').getBoundingClientRect();
      return {
        top: r.top, bottom: r.bottom, left: r.left, right: r.right,
        overlayTop: overlay.top, overlayBottom: overlay.bottom,
        innerHeight: window.innerHeight, innerWidth: window.innerWidth,
        scrollHeight: document.body.scrollHeight,
        hit: mid === null ? null : mid.id,
      };
    })()`);
    const inViewport = geom.top >= 0 && geom.bottom <= geom.innerHeight
      && geom.left >= 0 && geom.right <= geom.innerWidth;
    if (inViewport && geom.hit === 'transfer-start') {
      ok(check('viewport'),
        `Start sits at y=${Math.round(geom.top)}..${Math.round(geom.bottom)} `
        + `in a ${geom.innerHeight}px viewport and hit-tests to itself`);
    } else {
      // THE OVERLAY'S OWN RECT IS IN THE DIAGNOSIS, not just Start's, because it is what tells
      // the two causes apart: an overlay top at or past `innerHeight` with a grown `scrollHeight`
      // is `position: static` putting the whole form below the fold (Task 8's measurement:
      // overlay at y=773 in a 773px viewport, `scrollHeight` 773 -> 1105). An overlay that is on
      // screen while Start is not means the form grew past its own `max-height`, which is a
      // different fix in a different file.
      no(check('viewport'), 'the Start button is below the fold or is not hit-testable',
        `start top=${geom.top} bottom=${geom.bottom}; `
        + `overlay top=${geom.overlayTop} bottom=${geom.overlayBottom}; `
        + `innerHeight=${geom.innerHeight} scrollHeight=${geom.scrollHeight} `
        + `elementFromPoint=${geom.hit}`);
    }

    // ===== noSave: there is no Save button =====================================================
    //
    // SINCE 2026-11-12 A RECEIVE DOWNLOADS ITSELF when it completes (`endTransfer` calls the
    // bridge's `deliver`), so the Save button and its picker route were removed. Its absence is
    // asserted rather than assumed, because a button left in `index.html` with no handler is a
    // control that does nothing -- and `bootTransfer` no longer looks it up, so nothing else
    // would notice it.
    const saveButton = await cdp.eval('document.getElementById("transfer-save") === null'
      + ' ? null : document.getElementById("transfer-save").outerHTML');
    if (saveButton === null) {
      ok(check('noSave'), 'there is no #transfer-save: a receive downloads on completion');
    } else {
      no(check('noSave'), 'the Save button is still in the page', `found: ${saveButton}`);
    }

    // ===== localFileByDirection, the SEND half: Local file and Browse are drawn ================
    //
    // READ HERE, on the form's starting direction (`send`, from `newTransferForm()`), and
    // ASSERTED with the receive half once `liveRefusal` below has switched to a receive -- one
    // check, because "absent on a receive" means nothing unless the same page draws them on a send.
    // VISIBLE, not merely present: `offsetParent` is null for a `hidden` or `display:none` element.
    //
    // `exist` IS READ IN THE SAME SNAPSHOT, for `existByDirection`: the `<select>`'s option VALUES
    // (what is submitted) and its selected value, or `absent` when the field isn't drawn.
    const fieldsShown = () => cdp.eval(`(() => {
      const lf = document.getElementById('transfer-localFile');
      const br = document.getElementById('transfer-browse');
      const ex = document.getElementById('transfer-exist');
      return {
        direction: document.getElementById('transfer-direction').value,
        localFile: lf === null ? 'absent' : (lf.offsetParent === null ? 'invisible' : 'shown'),
        browse: br === null ? 'absent' : (br.hidden || br.offsetParent === null ? 'hidden' : 'shown'),
        exist: ex === null ? 'absent' : (ex.offsetParent === null ? 'invisible' : 'shown'),
        existOptions: ex === null ? [] : [...ex.options].map((o) => o.value),
        existValue: ex === null ? null : ex.value,
      };
    })()`);
    const onSend = await fieldsShown();

    // ===== noFile: Start with nothing staged is refused, and NOTHING is sent ==================
    //
    // THE DANGEROUS GUARD IN THIS FEATURE, which is why "nothing was sent" is asserted and not
    // just "the status line complained". `transferBoot.ts` records the hazard: the operator can
    // TYPE a name into `Local file` without ever using Browse, the keywords are then complete,
    // and the gateway has NO BYTES -- and "nothing staged" means "an empty upload" on that side
    // by design, so under `Exist=replace` the host dataset would be overwritten with nothing.
    //
    // EVERY FIELD SET BY REAL INPUT. `direction` moves by TYPE-AHEAD on a focused `<select>` --
    // a real `s` keystroke, which is how a keyboard operator picks `send` -- rather than by
    // assigning `.value`, so `transferBoot.ts`'s `change` listener and `transferUi.ts`'s
    // `cycle` both run. The two text fields are typed character by character, so each keystroke
    // goes through `render`'s focus-and-caret restoration; that rebuild is per keystroke, and a
    // single `insertText` would hide a regression in it.
    await clickCenter('#transfer-localFile');
    for (const ch of 'typed.txt') await typeChar(ch);
    await cdp.eval('document.getElementById("transfer-direction").focus()');
    await typeChar('s');
    await new Promise((r) => { setTimeout(r, 400); });
    const direction = await cdp.eval('document.getElementById("transfer-direction").value');
    await clickCenter('#transfer-hostFile');
    for (const ch of 'A.B') await typeChar(ch);
    await new Promise((r) => { setTimeout(r, 400); });
    const typedFields = await cdp.eval(
      '[document.getElementById("transfer-localFile").value,'
      + ' document.getElementById("transfer-hostFile").value]');
    if (direction !== 'send' || typedFields[0] !== 'typed.txt' || typedFields[1] !== 'A.B') {
      no(check('noFile'), 'the form could not be filled in by real keystrokes',
        `direction=${direction} localFile=${JSON.stringify(typedFields[0])} `
        + `hostFile=${JSON.stringify(typedFields[1])}`);
    } else {
      const before = await sentCount();
      await clickCenter('#transfer-start');
      const said = await waitForStatus((t) => t !== '' && !t.startsWith('Choose a local file'));
      const after = await sentCount();
      // THE SUBSTRING AND NOT THE WHOLE SENTENCE, so rewording the message does not redden this
      // -- `transferBoot.ts`'s refusal is "choose a local file with Browse first".
      const refusedLocally = /Browse/.test(said);
      if (refusedLocally && after === before) {
        ok(check('noFile'),
          `Start with nothing staged was refused locally (${JSON.stringify(said)}) and sent 0 messages`);
      } else {
        no(check('noFile'), 'an unstaged Start was not refused locally, or it sent something',
          `status: ${JSON.stringify(said)}, messages sent: ${after - before}`);
      }
    }

    // ===== browseCancel: a dismissed chooser leaves the form usable ===========================
    //
    // `Page.setInterceptFileChooserDialog` with `cancel: true` makes Chromium DISMISS the chooser
    // instead of showing it, which is what a real operator pressing Escape produces -- and a
    // chooser that actually opened under Xvfb would be a modal nobody can click, i.e. a hang.
    // Verified here 2026-10-07: `Page.fileChooserOpened` fires and no dialog appears.
    //
    // WHAT THIS CHECK CAN AND CANNOT SEE, stated because it is weaker than its neighbors.
    // `transferBoot.ts` assigns `fileInput.oncancel` to resolve the promise `browseLocal` awaits,
    // and without it a dismissed chooser leaves that promise PENDING FOREVER -- Browse unusable
    // for the page's life. This check proves the handler is ASSIGNED and that the form still
    // works after a dismissal; whether Chromium's cancel-intercept fires a `cancel` EVENT at all
    // was measured as NO (2026-10-07: a wrapped `oncancel` setter recorded assigned=1, fired=0
    // after an intercepted dismissal). So the pending-promise consequence is NOT what is being
    // observed here, and this comment says so rather than claiming it.
    await cdp.cmd('Page.setInterceptFileChooserDialog', { enabled: true, cancel: true });
    const eventsBefore = cdp.events.length;
    await clickCenter('#transfer-browse');
    await new Promise((r) => { setTimeout(r, 1200); });
    const sawChooser = cdp.events.slice(eventsBefore)
      .some((e) => e.method === 'Page.fileChooserOpened');
    // READ AFTER the click, because it is assigned inside `browse()` -- which only runs when
    // Browse is pressed. MEASURED 2026-10-07: `null` before any Browse, `function` after one.
    const cancelHandler = await cdp.eval(
      'typeof document.getElementById("transfer-file").oncancel');
    // AND THE TYPED NAME MUST SURVIVE, which is `transferUi.ts`'s own rule: `undefined` from the
    // dialog means "the operator changed their mind", and overwriting the field with it would
    // destroy work for a misclick.
    const keptName = await cdp.eval('document.getElementById("transfer-localFile").value');
    await cdp.cmd('Page.setInterceptFileChooserDialog', { enabled: false });
    if (sawChooser && cancelHandler === 'function' && keptName === 'typed.txt') {
      ok(check('browseCancel'),
        'a dismissed chooser left oncancel assigned and the typed name intact');
    } else {
      no(check('browseCancel'), 'the dismissed-chooser path is not wired as the form needs',
        `chooser opened: ${sawChooser}, oncancel: ${cancelHandler}, `
        + `localFile: ${JSON.stringify(keptName)}`);
    }

    // ===== liveRefusal: a real submit, really sent, really refused ============================
    //
    // A RECEIVE, because a receive is the one direction that needs no staged bytes: `submit`
    // sends `transferStart` and returns, so this reaches the socket with nothing faked. The
    // gateway then refuses it for real -- `--replay` never assigns `this.telnet`, so
    // `is3270Mode()` is false and `startTransfer` answers `not in 3270 mode` before the host is
    // told anything. That refusal travels back as a `transferDone {ok:false}`, through
    // `onTransfer` and `boot.onMessage`, onto the status line. BOTH DIRECTIONS OF THE WIRE AND
    // THE WHOLE INBOUND PATH, with nothing injected.
    //
    // A CMS FILE ON A VM HOST, set first, so the injected receives below download under VM's
    // name rule (`RECEIVE_HOST_FILE` -> `RECEIVE_NAME`). By real input like everything above:
    // `End` and three Backspaces take out `A.B`, the new name is typed, and `v` is type-ahead on
    // the focused Host `<select>`. The gateway refuses this submit for not being in 3270 mode
    // whatever it names, so the change costs `liveRefusal` nothing.
    await clickCenter('#transfer-hostFile');
    await press('End', 'End', 35);
    for (let i = 0; i < 'A.B'.length; i++) await press('Backspace', 'Backspace', 8);
    for (const ch of RECEIVE_HOST_FILE) await typeChar(ch);
    await cdp.eval('document.getElementById("transfer-host").focus()');
    await typeChar('v');
    await new Promise((r) => { setTimeout(r, 400); });
    await cdp.eval('document.getElementById("transfer-direction").focus()');
    await typeChar('r');
    await new Promise((r) => { setTimeout(r, 400); });
    const backToReceive = await cdp.eval('document.getElementById("transfer-direction").value');
    const receiveFor = await cdp.eval('[document.getElementById("transfer-hostFile").value,'
      + ' document.getElementById("transfer-host").value]');

    // ===== localFileByDirection, the RECEIVE half, asserted with the send half read above =====
    //
    // A RECEIVE HAS NO LOCAL FILE in a browser: `transferBoot.ts` turns on
    // `browserReceive`, so `transferUi.ts` leaves `localFile` out of the field list and
    // submits the name derived from the host file; and Browse is HIDDEN, not just disabled.
    const onReceive = await fieldsShown();
    if (onSend.direction === 'send' && onSend.localFile === 'shown' && onSend.browse === 'shown'
      && onReceive.direction === 'receive' && onReceive.localFile === 'absent'
      && onReceive.browse === 'hidden') {
      ok(check('localFileByDirection'),
        'on a send Local file and Browse are drawn and visible; on a receive Local file is absent '
        + 'from the field list and Browse is hidden');
    } else {
      no(check('localFileByDirection'), 'Local file / Browse do not follow the direction',
        `send: ${JSON.stringify(onSend)}, receive: ${JSON.stringify(onReceive)} `
        + '(want localFile and browse "shown" on the send; "absent" and "hidden" on the receive)');
    }

    // ===== existByDirection: the same two snapshots, for the Exist select ===================
    //
    // A SEND OFFERS REPLACE OR APPEND ONLY (spec 2026-11-13): `keep` never reached the host, and
    // IND$FILE replaced the file. A browser's RECEIVE has no Exist at all: `browserReceive`
    // hides it, because the browser's download handling decides about a name clash and the
    // gateway ignores the keyword. Exact equality on the option list, in table order.
    if (onSend.direction === 'send' && onSend.exist === 'shown'
      && JSON.stringify(onSend.existOptions) === JSON.stringify(['replace', 'append'])
      && onSend.existValue === 'replace'
      && onReceive.direction === 'receive' && onReceive.exist === 'absent') {
      ok(check('existByDirection'),
        'on a send Exist offers exactly replace and append, with replace selected; on a receive '
        + 'Exist is absent from the field list');
    } else {
      no(check('existByDirection'), 'Exist does not follow the direction',
        `send: ${JSON.stringify(onSend)}, receive: ${JSON.stringify(onReceive)} (want exist `
        + '"shown" with ["replace","append"] and replace selected on the send; "absent" on the '
        + 'receive)');
    }
    const sentBeforeLive = await cdp.eval('JSON.stringify(window.__tn3270Probe.sent)');
    // READ BEFORE THE CLICK AND REPORTED ON FAILURE, so a status line this check never changed
    // cannot be mistaken for an answer. The previous check leaves `choose a local file with
    // Browse first` on it, which the wait below already declines to accept -- this records it.
    const statusBeforeLive = await statusText();
    await clickCenter('#transfer-start');
    /*
      THE EXACT REFUSAL, AND MATCHING IT EXACTLY IS THE POINT.

      `not in 3270 mode` is x3270's own `ftUnableNot3270` string, produced at
      `frontend/src/transferRun.ts:90-93` -- which runs IN THE GATEWAY. So the status line
      carrying it proves the round trip: the browser's `transferStart` reached `startTransfer`,
      and its answer came back through `transferDone {ok:false}`, `onTransfer` and
      `boot.onMessage`.

      THE PHRASE DOES OCCUR IN A SERVED MODULE, which is worth stating rather than claiming
      otherwise: `frontend/dist/keypadView.js:117` has `does in plain TN3270 mode` inside a
      COMMENT (checked 2026-10-07 across all seven modules `httpstatic.ts` serves from this
      package plus the four mapped ones). It is not a string any browser-side code can put on
      this status line, and the full `not in 3270 mode` appears in none of them -- which is why
      this matches the whole phrase and not a loose `/3270 mode/`.
    */
    const refusal = await waitForStatus((t) => t.includes('not in 3270 mode'));
    const sentAfterLive = JSON.parse(await cdp.eval('JSON.stringify(window.__tn3270Probe.sent)'));
    const started = sentAfterLive.filter((m) => m.includes('"transferStart"'));
    if (backToReceive === 'receive' && started.length === 1
      && refusal.includes('not in 3270 mode')
      && receiveFor[0] === RECEIVE_HOST_FILE && receiveFor[1] === 'vm') {
      ok(check('liveRefusal'),
        `the browser sent transferStart and the gateway answered ${JSON.stringify(refusal)}`);
    } else {
      no(check('liveRefusal'), "a real submit did not produce the gateway's own refusal",
        `status before the click: ${JSON.stringify(statusBeforeLive)}, `
        + `direction: ${backToReceive}, host file and host: ${JSON.stringify(receiveFor)} `
        + `(want ${JSON.stringify([RECEIVE_HOST_FILE, 'vm'])}), `
        + `transferStart messages: ${started.length}, `
        + `status after: ${JSON.stringify(refusal)}, sent before: ${sentBeforeLive}`);
    }

    // ===== remap: the Remap characters checkbox, clicked, and the Remap=no it sends ===========
    //
    // ON THE RECEIVE `liveRefusal` LEFT (VM, `RECEIVE_HOST_FILE`), because a receive needs no
    // staged bytes, so Start really sends. Mode moves by type-ahead on its focused `<select>`, like
    // Direction and Host above. The box is clicked through `clickCenter`, a REAL mouse event, which
    // also FOCUSES it -- and a focused checkbox is what the focus restore's `setSelectionRange` used
    // to throw on, inside `renderFields`, leaving the form unredrawn after the first click. The
    // keywords are read off the probe's send log, the same log `noFile` counts. The gateway refuses
    // the start (`not in 3270 mode`), which leaves the form idle for the next check.
    //
    // MODE IS PUT BACK TO BINARY AFTERWARDS, so `progress` and `download` below run on the same
    // form they always did, and the box must then be ABSENT: hidden, not disabled, in binary mode.
    const remapBox = () => cdp.eval(`(() => {
      const el = document.getElementById('transfer-remap');
      if (el === null) return 'absent';
      return { type: el.type, checked: el.checked, shown: el.offsetParent !== null,
        focused: document.activeElement === el };
    })()`);
    await cdp.eval('document.getElementById("transfer-mode").focus()');
    await typeChar('a');
    await new Promise((r) => { setTimeout(r, 400); });
    const remapMode = await cdp.eval('document.getElementById("transfer-mode").value');
    const remapBefore = await remapBox();
    let remapAfter = 'not clicked';
    let remapStarts = [];
    let remapStatus = '';
    if (remapBefore !== 'absent') {
      await clickCenter('#transfer-remap');
      await new Promise((r) => { setTimeout(r, 400); });
      remapAfter = await remapBox();
      const sentBeforeRemap = await sentCount();
      await clickCenter('#transfer-start');
      remapStatus = await waitForStatus((t) => t.includes('not in 3270 mode'));
      remapStarts = JSON.parse(await cdp.eval('JSON.stringify(window.__tn3270Probe.sent)'))
        .slice(sentBeforeRemap).filter((m) => m.includes('"transferStart"'))
        .map((m) => JSON.parse(m).keywords);
    }
    await cdp.eval('document.getElementById("transfer-mode").focus()');
    await typeChar('b');
    await new Promise((r) => { setTimeout(r, 400); });
    const remapBinary = [await cdp.eval('document.getElementById("transfer-mode").value'),
      await remapBox()];
    const remapKeywords = remapStarts.length === 1 ? remapStarts[0] : [];
    if (remapMode === 'ascii' && remapBefore !== 'absent' && remapBefore.type === 'checkbox'
      && remapBefore.checked === true && remapBefore.shown === true
      && typeof remapAfter === 'object' && remapAfter.checked === false && remapAfter.focused === true
      && remapStarts.length === 1 && remapKeywords.includes('Remap=no')
      && remapKeywords.includes('Mode=ascii') && remapStatus.includes('not in 3270 mode')
      && remapBinary[0] === 'binary' && remapBinary[1] === 'absent') {
      ok(check('remap'),
        `in ascii mode the box was ${JSON.stringify(remapBefore)}; a click left it `
        + `${JSON.stringify(remapAfter)}; Start sent ${JSON.stringify(remapKeywords)} and the gateway `
        + `answered ${JSON.stringify(remapStatus)}; in binary mode the box is absent`);
    } else {
      no(check('remap'), 'the Remap characters checkbox is not drawn, clicked or sent as it must be',
        `mode: ${remapMode}, before: ${JSON.stringify(remapBefore)}, after the click: `
        + `${JSON.stringify(remapAfter)}, transferStarts: ${JSON.stringify(remapStarts)}, status: `
        + `${JSON.stringify(remapStatus)}, back in binary: ${JSON.stringify(remapBinary)} (want `
        + 'ascii; a shown, checked checkbox; unchecked and focused; one start with Remap=no and '
        + 'Mode=ascii; "not in 3270 mode"; binary and absent)');
    }

    // ===== progress: the three inbound kinds each reach the form (INJECTED) ===================
    //
    // INJECTED, and the header's "WHAT IS REAL AND WHAT IS INJECTED" section is the full account.
    // In short: the messages are encoded by the GATEWAY'S OWN `encodeServerMessage` and handed to
    // the page's real `onmessage`, so `inflate`, `JSON.parse`, the kind dispatch,
    // `transferData`'s `atob` decode and `boot.onMessage` all run unmodified -- but no host sent
    // them, and this check's `ok` line says `(injected)`.
    //
    // `hold` IS SET FIRST, and without it this check cannot work: `transferUi.ts`'s `progress()`
    // DROPS its text when `isRunning` is false, and the gateway's `not in 3270 mode` refusal
    // clears that flag the moment it arrives. Holding the outgoing `transferStart` leaves the
    // form armed -- `transferring` on the status line -- with no host involved at all.
    //
    // THE FORM IS A RECEIVE of `RECEIVE_HOST_FILE` on VM, left so by `liveRefusal`, so this Start
    // submits `LocalFile=nap.h` and the ending below downloads under that name.
    const downloadsBeforeReceive = downloadsBegun().length;
    await cdp.eval('window.__tn3270Probe.hold = true');
    await clickCenter('#transfer-start');
    const armed = await waitForStatus((t) => t === 'transferring');
    const feed = async (msg) => {
      const b64 = encodeServerMessage(msg).toString('base64');
      await cdp.eval(`window.__tn3270Probe.feed(${JSON.stringify(b64)})`);
      await new Promise((r) => { setTimeout(r, 400); });
    };
    /** The stand-in host's whole file, as the gateway would chunk it: two `transferData`s. */
    const feedFile = async () => {
      await feed({
        kind: 'transferData', seq: 0, total: INJECTED_BYTES.length,
        bytes: INJECTED_BYTES.subarray(0, INJECTED_SPLIT),
      });
      await feed({
        kind: 'transferData', seq: 1, total: INJECTED_BYTES.length,
        bytes: INJECTED_BYTES.subarray(INJECTED_SPLIT),
      });
    };
    // A DISTINCTIVE STRING, so a status line that merely still says `transferring` cannot pass.
    // `transferGateway.ts` relays progress text verbatim and both emitters are `${n} bytes`.
    await feed({ kind: 'transferProgress', text: '4096 bytes' });
    const sawProgress = await statusText();
    await feedFile();
    // MID-TRANSFER, NOTHING IS DOWNLOADED YET: every byte is staged, but the download belongs to
    // the ENDING -- a receive the gateway then reports as failed must leave nothing behind. A
    // `deliver` moved up to the last chunk would download here.
    const downloadsMidData = downloadsBegun().length - downloadsBeforeReceive;
    await feed({ kind: 'transferDone', ok: true, bytes: INJECTED_BYTES.length });
    const wantDone = `received ${INJECTED_BYTES.length} bytes; downloaded as ${RECEIVE_NAME}`;
    const sawDone = await waitForStatus((t) => t === wantDone);
    /*
      THE STATUS IS `endTransfer`'s, written over `transferUi.ts`'s shared `done: N bytes`, and it
      is pinned EXACTLY: the N is the length the bridge delivered (the injected file's), and the
      name is the derived one. A form that printed a constant, or named the file `download.bin`,
      cannot pass.
    */
    if (armed === 'transferring' && sawProgress === '4096 bytes' && downloadsMidData === 0
      && sawDone === wantDone) {
      ok(check('progress'),
        `progress reached the form (${JSON.stringify(sawProgress)}), both data chunks were staged `
        + `with no download begun, and the ending read ${JSON.stringify(sawDone)}`);
    } else {
      no(check('progress'), 'the three inbound transfer kinds did not all reach the form as they should',
        `armed: ${JSON.stringify(armed)}, after progress: ${JSON.stringify(sawProgress)}, `
        + `downloads begun before transferDone: ${downloadsMidData} (want 0), `
        + `after done: ${JSON.stringify(sawDone)} (want ${JSON.stringify(wantDone)})`);
    }

    // ===== download: exactly ONE download, named from the host file, with the host's bytes ====
    //
    // THE BROWSER'S OWN ACCOUNT, not the page's: `downloadsBegun` is Chromium's download manager
    // reporting over CDP, and the bytes are read from the file IT wrote once it says `completed`.
    // Waited out over `DOWNLOAD_QUIET_MS` after the first one appears, so a second download --
    // a doubled `deliver`, or a sink clicked twice -- is seen rather than raced.
    {
      for (let waited = 0; waited < 8000
        && downloadsBegun().length === downloadsBeforeReceive; waited += 100) {
        await new Promise((r) => { setTimeout(r, 100); });
      }
      await new Promise((r) => { setTimeout(r, DOWNLOAD_QUIET_MS); });
      const begun = downloadsBegun().slice(downloadsBeforeReceive);
      const first = begun[0];
      const settled = first === undefined ? undefined : await downloadSettled(first.guid);
      let onDisk = null;
      if (settled?.state === 'completed') {
        // THE PATH THE BROWSER NAMED: `allowAndName` saves a download as its GUID.
        const file = join(downloadDir, first.guid);
        onDisk = existsSync(file) ? readFileSync(file) : null;
      }
      const sameBytes = onDisk !== null && Buffer.from(INJECTED_BYTES).equals(onDisk);
      if (begun.length === 1 && first.suggestedFilename === RECEIVE_NAME && sameBytes) {
        ok(check('download'),
          `Chromium began exactly 1 download, suggested as ${JSON.stringify(first.suggestedFilename)} `
          + `for host file ${JSON.stringify(RECEIVE_HOST_FILE)} on vm, and its ${onDisk.length}-byte `
          + 'file is byte-identical to the two chunks the gateway sent');
      } else {
        // THE FIRST DIFFERING OFFSET, so a mangled download says where and how.
        let firstDiff = -1;
        if (onDisk !== null) {
          const n = Math.max(onDisk.length, INJECTED_BYTES.length);
          for (let i = 0; i < n && firstDiff < 0; i++) {
            if (onDisk[i] !== INJECTED_BYTES[i]) firstDiff = i;
          }
        }
        no(check('download'),
          begun.length === 0
            ? 'no download: the completed receive never reached the browser\'s download manager'
            : 'the receive did not download exactly once, under the derived name, with the sent bytes',
          `downloads begun: ${begun.length} (want 1) `
          + `${JSON.stringify(begun.map((d) => d.suggestedFilename))}, `
          + `want name ${JSON.stringify(RECEIVE_NAME)}, state: ${JSON.stringify(settled ?? null)}, `
          + `bytes on disk: ${onDisk === null ? 'none' : onDisk.length} `
          + `(want ${INJECTED_BYTES.length}), first differing offset: ${firstDiff}; `
          + 'every event the browser session reported: '
          + `${JSON.stringify(browserCdp.events.map((e) => e.method))}`);
      }
    }

    // ===== cancelRace: a cancel between the last chunk and the ending downloads NOTHING =======
    //
    // THE ORDER IS THE HARNESS'S TO CHOOSE, which is what makes this deterministic: the "host" is
    // the frames fed below, so the race a live gateway would lose by milliseconds -- its
    // `transferDone {ok:true}` already on the wire when the operator's Cancel leaves -- is staged
    // exactly. Every chunk arrives (the reassembler is COMPLETE), then the operator presses the
    // REAL Cancel button, then the ending arrives as if it had crossed the cancel.
    //
    // WHAT IT GUARDS: `bridge.cancel()` drops the staged bytes, so the ending then sees "nothing
    // staged, nothing refused" -- the legal ZERO-BYTE receive -- and `finishEmpty()` would
    // download an empty `nap.h`. `transferBoot.ts`'s cancel handler holds a refusal for a
    // canceled receive to stop that. `transferBoot.test.ts` does not cover the cancel handler, so
    // this is its cover.
    {
      const downloadsBeforeCancel = downloadsBegun().length;
      const sentBeforeCancel = await sentCount();
      await clickCenter('#transfer-start');
      const armedAgain = await waitForStatus((t) => t === 'transferring');
      await feedFile();
      const cancelEnabled = await cdp.eval('document.getElementById("transfer-cancel").disabled === false');
      await clickCenter('#transfer-cancel');
      await new Promise((r) => { setTimeout(r, 300); });
      const cancelSent = (await cdp.eval(
        `window.__tn3270Probe.sent.slice(${sentBeforeCancel}).filter((t) => t.includes('"transferCancel"'))`)).length;
      await feed({ kind: 'transferDone', ok: true, bytes: INJECTED_BYTES.length });
      const wantCanceled = 'transfer canceled; nothing was downloaded';
      const said = await waitForStatus((t) => t === wantCanceled);
      await new Promise((r) => { setTimeout(r, DOWNLOAD_QUIET_MS); });
      const late = downloadsBegun().slice(downloadsBeforeCancel);
      if (armedAgain === 'transferring' && cancelEnabled && cancelSent === 1
        && said === wantCanceled && late.length === 0) {
        ok(check('cancelRace'),
          'all chunks in, a real Cancel click (one transferCancel sent), then transferDone '
          + `{ok:true}: ${JSON.stringify(said)}, and 0 downloads begun over ${DOWNLOAD_QUIET_MS} ms`);
      } else {
        no(check('cancelRace'), 'a receive canceled before its ending still downloaded, or said otherwise',
          `armed: ${JSON.stringify(armedAgain)}, Cancel enabled: ${cancelEnabled}, `
          + `transferCancel frames sent: ${cancelSent} (want 1), status: ${JSON.stringify(said)} `
          + `(want ${JSON.stringify(wantCanceled)}), downloads begun: ${late.length} (want 0) `
          + `${JSON.stringify(late.map((d) => d.suggestedFilename))}`);
      }
    }

    // ===== keyboard: Ctrl-B opens it, and the regions REFLOW rather than stacking ============
    //
    // THE DEFECT THIS EXISTS FOR WAS FOUND BY THE USER'S SCREENSHOTS, not by any test: the five
    // regions were appended as plain divs with NO horizontal layout, so they stacked into a column
    // at every width. A unit test cannot see that -- it has no layout engine -- so the assertion
    // has to be a real browser measuring real boxes.
    //
    // TWO WIDTHS, BECAUSE ONE PROVES NOTHING. Wide: the regions sit side by side, so the main
    // block and the numeric pad share a row (different x, same y). Narrow: the numpad REFLOWS
    // below, so its y increases. A `display: block` regression fails the wide half; a layout that
    // could not reflow at all fails the narrow half.
    {
      // Resize the viewport through CDP rather than the window, so this does not depend on a
      // window manager being present under Xvfb.
      const setWidth = async (width) => {
        await cdp.cmd('Emulation.setDeviceMetricsOverride',
          { width, height: 900, deviceScaleFactor: 1, mobile: false });
        await new Promise((r) => { setTimeout(r, 250); });
      };
      const boxOf = (id) => cdp.eval(
        `(() => { const el = document.getElementById(${JSON.stringify(id)});`
        + ' if (el === null) return null;'
        + ' const r = el.getBoundingClientRect();'
        + ' return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) }; })()');

      // Ctrl-B, the full keyboard. `CDP_CTRL` is CDP's own Control bit, as the keypad phase uses.
      await cdp.cmd('Input.dispatchKeyEvent',
        { type: 'keyDown', modifiers: CDP_CTRL, key: 'b', code: 'KeyB', windowsVirtualKeyCode: 66 });
      await cdp.cmd('Input.dispatchKeyEvent',
        { type: 'keyUp', modifiers: CDP_CTRL, key: 'b', code: 'KeyB', windowsVirtualKeyCode: 66 });
      await new Promise((r) => { setTimeout(r, 400); });

      const shown = await cdp.eval(
        '!document.getElementById("keyboard-overlay").hidden');
      const capCount = await cdp.eval(
        'document.querySelectorAll("#keyboard-overlay button[data-key]").length');

      await setWidth(1400);
      const wideMain = await boxOf('keyboard-main');
      const wideNum = await boxOf('keyboard-numpad');
      await setWidth(520);
      const narrowMain = await boxOf('keyboard-main');
      const narrowNum = await boxOf('keyboard-numpad');
      // Put the viewport back, so later checks in this run are not measuring a 520px window.
      await cdp.cmd('Emulation.clearDeviceMetricsOverride');

      /*
        TWO MORE THINGS ONLY A REAL LAYOUT CAN PROVE, both found by the user on screenshots.

        THE LEFT SPECIAL BAR MUST BE ON THE FAR LEFT. It was ordered LAST, which put Attn/Clear on
        the far RIGHT -- a wrap-priority decision applied to the wrong property, since `order`
        governs position. Asserted as "left of the main block", which is where the hardware has it.

        THE UP ARROW MUST SIT ABOVE THE DOWN ARROW. Its row is offset by one key unit in the table
        and a flex row ignored that, packing it flush left so the inverted-T read as an L. Measured
        on the CAPS rather than on the row, because the cap position is what an operator sees.
      */
      /*
        MEASURE REAL TEXT, BECAUSE TWO ESTIMATES WERE BOTH WRONG.

        `keyboard3279.test.ts` models label width as `chars * ratio * fontSize`, and I guessed that
        ratio twice -- 0.56, then 0.75 -- and the user's screenshots showed clipping both times.
        A unit test cannot do better: there is no font in vitest. THIS harness has a real browser,
        so it reports what the font actually measures, and the unit test's constant is calibrated
        from this number rather than from an average for prose.

        PRINTED EVERY RUN, pass or fail. It is diagnostic rather than an assertion: the assertion
        is `overflowing` below, which asks the browser directly which caps are clipped.
      */
      /*
        DOES THE FONT ACTUALLY HAVE OUR ARROW GLYPHS, OR IS IT FALLING BACK?

        The table uses a dozen glyphs from the Arrows block (U+2190..U+21FF) -- two-headed arrows,
        arrows to bar, white arrows, an arrow with a stroke. A font without them renders a
        TOFU BOX or silently substitutes from another family, and either looks like a bug in the
        keyboard rather than in the font.

        MEASURED BY COMPARING WIDTHS: `measureText` on the glyph against `measureText` on U+FFFD
        (the replacement character) in the SAME font. A missing glyph usually measures identically
        to the fallback notdef box, so an equal width is the signal. Not conclusive on its own --
        a font could coincidentally match -- so the ZERO-width case is checked too, which means
        the glyph produced nothing at all.
      */
      /*
        NO ARROW-GLYPH COVERAGE CHECK, AND THE REASON IS WORTH MORE THAN THE CHECK WOULD HAVE BEEN.

        The table draws a dozen glyphs from Unicode's Arrows block, and a font lacking one renders
        a tofu box -- so a check seemed worthwhile. TWO METHODS WERE TRIED AND BOTH WERE VACUOUS,
        each proved so by inserting a private-use codepoint (U+E000) that no font can render:

         - COMPARING ADVANCE WIDTHS to U+FFFD's, on the theory that a missing glyph falls back to
           the notdef box. Measured: the absent codepoint is 5.40px and U+FFFD is 9.23px, so the
           comparison matched nothing. It passed the absent glyph.
         - `document.fonts.check(font, text)`, which looks like the right API. It reports whether
           the FAMILY is available, not whether it covers the characters, so it returned true for
           the absent glyph too. It passed as well.

        A real check needs per-character coverage, which the DOM does not expose -- it would mean
        rasterising each glyph and comparing pixels, and this harness has no golden for that.

        SO THE COVERAGE IS HANDLED WHERE IT CAN BE: `ui.css` names explicit symbol fallbacks after
        `system-ui` (Segoe UI Symbol, Apple Symbols, Noto Sans Symbols 2, DejaVu Sans), per-glyph
        fallback being something CSS does natively. **A TOFU BOX IS A THING THE USER WILL SEE
        IMMEDIATELY**, which is the honest reason not to spend a third attempt here -- unlike the
        clipped labels, which hid behind `overflow: hidden` for three rounds.
      */

      /*
        THE INSERT CAP'S GLYPH IS OUTSIDE THE ARROWS BLOCK, so it is worth one width check.

        `U+2041 CARET INSERTION POINT` lives in General Punctuation, which the symbol fallbacks in
        `ui.css` were chosen for Arrows coverage rather than for. A WIDTH OF ZERO means the glyph
        produced nothing at all -- the one failure mode a width CAN detect reliably, unlike the
        notdef comparison this harness already recorded as vacuous.
      */
      /*
        COMPARED AGAINST A GLYPH KNOWN TO BE PRESENT, which is what makes this check real.

        A plain `w > 0` passes a near-blank fallback: U+2041 measured 2.3px here against 7.5px for
        U+21E4, and 2.3px is not zero. The RATIO is the signal -- a glyph the font genuinely has
        measures comparably to its neighbors, and a fallback box does not.

        This is the one font question a width CAN answer. Per-character COVERAGE cannot be probed
        from the DOM at all, which the note above this records after two vacuous attempts.
      */
      /*
        THE RETURN KEY IS A PLAIN TWO-ROW RECTANGLE WITH AN OVERSIZED GAP BESIDE IT.

        THE USER'S DECISION, 2026-10-23, AFTER SEEING THE L ON A SCREENSHOT (`vkey10.png`): the
        inverted-L is not wanted. It reads as a key with a vertical bar through it, and the half of
        it that overhangs the backslash cannot be clicked -- the `{` below needs the box to stay
        narrow, so the overhang was PAINT ONLY. "Something that looks like a key but is dead" is
        worse than a wider gap, so the gap is the answer: the cap is a rectangle, and the 0.25-unit
        space between it and the backslash is simply left empty and larger than every other gap.

        THREE THINGS ARE MEASURED, and the first two are the user's words made into numbers:

        1. THE GAP BELOW MATCHES THE ORDINARY ROW GAP. Checked against the SHIFT ROW rather than
           against a constant, because the arithmetic -- 2 caps plus the 1 gap between their rows
           -- is exactly what was once wrong (`4px`, the horizontal gap doubled).

        2. THE GAP TO ITS LEFT IS OVERSIZED, compared against the row's OWN ordinary gap rather
           than a literal. "Oversized compared to all the others" is a comparison, so the check
           is one: the narrowest gap between any other pair of caps in that row is the baseline,
           and the Return's must be several times it.

        3. NOTHING IS PAINTED INTO THAT GAP. The L was a `::before`, so `content` must now be
           `none`.

        ## MUTATION-PROVED, ONE AT A TIME, EACH WITH THE BUILD CHECKED

          `ui.css` height back to `* 4px`            `gap below=0px`   FAIL   (clause 1)
          the `::before` restored                    `paint=""`        FAIL   (clause 3)
          `keyboard3279.ts` Return `width: 1.5`      `gap left=2px`    FAIL   (clause 2)

        AND ONE MUTANT SURVIVED, WHICH IS THE INTERESTING RESULT: moving the Return's table `x`
        from 13.75 to 13.5 changed NOTHING -- `gap left` stayed 10px and every check still passed.
        That is correct behavior, not a hole: `ui.css` positions the tall cap `absolute; right: 0`,
        so its `x` is never read and its WIDTH alone sets its left edge. Worth writing down because
        the `x` is heavily commented in the table as the thing that stops the `{` overlap -- and it
        is not: the width is. A future edit that "fixes" the `x` will do nothing, and the brace
        check cannot see that `x` either.
      */
      const returnShape = await cdp.eval(`(() => {
        const tall = document.querySelector('#keyboard-main button[style*="--kb-h"]');
        if (tall === null) return 'no tall cap';
        const shift = document.querySelector('#keyboard-main button[data-key^="Shift (left"]');
        if (shift === null) return 'no shift cap';
        const t = tall.getBoundingClientRect();
        const sh = shift.getBoundingClientRect();
        const gapBelow = Math.round(sh.top - t.bottom);
        /*
          THE ROW'S OWN GAPS, so "oversized" is relative to the thing it is oversized against.
          The Return is the last cap in its row and every other gap in that row is the ordinary
          one, so the narrowest of those is the baseline a human would compare it to.
        */
        const row = tall.parentElement;
        const caps = [...row.querySelectorAll('button')]
          .map((b) => b.getBoundingClientRect())
          .sort((a, b) => a.left - b.left);
        let ordinary = Infinity;
        for (let i = 1; i < caps.length - 1; i += 1) {
          ordinary = Math.min(ordinary, Math.round(caps[i].left - caps[i - 1].right));
        }
        const last = caps.length - 1;
        const gapLeft = Math.round(caps[last].left - caps[last - 1].right);
        const paint = getComputedStyle(tall, '::before').content;
        return 'gap below=' + gapBelow + 'px gap left=' + gapLeft
          + 'px ordinary=' + ordinary + 'px paint=' + paint;
      })()`);
      /*
        `>= 3 *` RATHER THAN `> `: an oversized gap the user would call oversized is not one pixel
        wider than its neighbors. At this pitch the real numbers are 9px against 2px.
      */
      const returnMeasures = /^gap below=(\d+)px gap left=(\d+)px ordinary=(\d+)px paint=(.*)$/
        .exec(returnShape);
      const returnOk = returnMeasures !== null
        && Number(returnMeasures[1]) === Number(returnMeasures[3])
        && Number(returnMeasures[2]) >= 3 * Number(returnMeasures[3])
        && returnMeasures[4] === 'none';

      const insertGlyph = await cdp.eval(`(() => {
        const el = document.querySelector('#keyboard-cursor button[data-key^="Insert"]');
        if (el === null) return 'no insert cap';
        const style = getComputedStyle(el);
        const c = document.createElement('canvas').getContext('2d');
        c.font = style.fontSize + ' ' + style.fontFamily;
        const w = c.measureText(el.textContent).width;
        // Compared against a glyph KNOWN to be present, so a suspiciously narrow result is
        // visible rather than merely non-zero.
        const ref = c.measureText('\u21E4').width;
        const ok = w > ref * 0.5;
        return (ok ? 'renders at ' : 'TOO NARROW at ')
          + w.toFixed(1) + 'px vs ' + ref.toFixed(1) + 'px for a known glyph';
      })()`);

      const metrics = await cdp.eval(`(() => {
        const c = document.createElement('canvas').getContext('2d');
        const out = [];
        for (const f of [6, 7, 8, 10]) {
          c.font = f + 'px system-ui, sans-serif';
          out.push(f + 'px: PF13=' + c.measureText('PF13').width.toFixed(1)
            + ' per-char=' + (c.measureText('PF13').width / 4 / f).toFixed(2));
        }
        return out.join('  ');
      })()`);

      /*
        AND THE REAL ASSERTION: ASK THE BROWSER WHICH CAPS ARE CLIPPED.

        `scrollWidth > clientWidth` is how an element reports that `overflow: hidden` is eating
        its content -- which is exactly the silent failure the user kept catching on screenshots
        and no test could see. This needs no font metric, no ratio and no estimate: it is the
        browser saying "this did not fit".
      */
      const overflowing = await cdp.eval(`(() => {
        const bad = [];
        for (const b of document.querySelectorAll('#keyboard-overlay button[data-key]')) {
          if (b.scrollWidth > b.clientWidth + 1) {
            bad.push(b.getAttribute('data-key') + ' (' + b.scrollWidth + '>' + b.clientWidth + ')');
          }
        }
        return bad.join(', ');
      })()`);


      /*
        THE NUMERIC PAD'S COLUMNS MUST LINE UP, which is what a multi-unit cap's gap arithmetic
        buys. The user caught this: the double-width `0` was 2px narrow (a width-n cap was
        `n * pitch` with no allowance for the n-1 gaps it spans), so `.` did not sit under `3` and
        `Ent` did not sit under `-`. Measured on left edges, within 2px for sub-pixel rounding.
      */
      const capX = (key) => cdp.eval(
        `(() => { const el = document.querySelector(`
        + `'#keyboard-overlay button[data-key="' + ${JSON.stringify(key)} + '"]');`
        + ' if (el === null) return null;'
        + ' return Math.round(el.getBoundingClientRect().x); })()');
      const xThree = await capX('3');
      const xPeriod = await capX('. (numeric pad)');
      const xMinus = await capX('- (numeric pad)');
      const xEnter = await capX('Enter (numeric pad)');
      const numpadAligned = xThree !== null && xPeriod !== null
        && xMinus !== null && xEnter !== null
        /*
          EXACT, NOT WITHIN 2px -- AND THE TOLERANCE WAS THE BUG IN THIS CHECK.

          It was `<= 2`, and the mutant it exists to kill (dropping the gap absorption from a
          multi-unit cap's width) is off by EXACTLY 2px per extra unit. So the first version of
          this assertion PASSED against the defect, reporting `. at 702 under 3 at 704` as a
          success. Measured, not reasoned: I ran the mutant and watched it go green.

          These are integer pixel positions from `Math.round`, and two caps in the same grid either
          share a column or do not. A tolerance here buys nothing and hides a 2px-per-unit class of
          error -- which is the whole family of defect this check is for.
        */
        && xPeriod === xThree && xEnter === xMinus;

      /*
        THE MAIN BLOCK MUST BE A RECTANGLE, which is what the user asked for and what no unit test
        can confirm: the table's arithmetic says every row is 15 units, but whether the RENDERED
        rows share a right edge depends on the gap absorption, the row-spanning Return and the
        stagger all being right together.

        MEASURED AS THE SPREAD OF ROW RIGHT EDGES. A row's right edge is its last cap's right edge
        -- except for the home row, whose right edge comes from the TALL Return cap positioned
        absolutely against the row above. So the tall cap is counted for every row it covers, which
        is exactly how the table models it.
      */
      const rowEdges = await cdp.eval(`(() => {
        const rows = [...document.querySelectorAll('#keyboard-main .keyboard-row')];
        const tall = document.querySelector('#keyboard-main button[style*="--kb-h"]');
        const tallRight = tall === null ? null : tall.getBoundingClientRect().right;
        return JSON.stringify(rows.map((r, i) => {
          const caps = [...r.querySelectorAll('button')];
          let right = Math.max(...caps.map((c) => c.getBoundingClientRect().right));
          // The row BELOW a tall cap has no cap of its own at that x, so it inherits that edge.
          if (tallRight !== null && tallRight > right) right = tallRight;
          return Math.round(right);
        }));
      })()`);
      const edges = JSON.parse(rowEdges);
      const rectangle = edges.length === 5
        && Math.max(...edges) - Math.min(...edges) <= 2;

      /*
        AND `Z` MUST CENTER BETWEEN `A` AND `S` -- the user's own test for the stagger, and the
        reason the left Shift is 2.25 units rather than 1.25.
      */
      const centerOf = (key) => cdp.eval(
        `(() => { const el = document.querySelector(`
        + `'#keyboard-overlay button[data-key="' + ${JSON.stringify(key)} + '"]');`
        + ' if (el === null) return null; const r = el.getBoundingClientRect();'
        + ' return Math.round(r.x + r.width / 2); })()');
      const cA = await centerOf('A');
      const cS = await centerOf('S');
      const cZ = await centerOf('Z');
      const staggered = cA !== null && cS !== null && cZ !== null
        && Math.abs(cZ - (cA + cS) / 2) <= 2;

      /*
        THE `{` CAP MUST BE CLICKABLE, which is what the Return key's NARROW WIDTH buys.

        The user spotted that the two-row Return overlapped it: the home row's content runs 0.25
        units further right than the QWERTY row's, so a tall cap wide enough to meet the backslash
        above covers 7px of `{`. The Return is sized to the smaller, non-overlapping rectangle
        instead -- see the Return-shape check above, and `keyboard3279.ts` on the geometry.

        GEOMETRY, NOT A HIT TEST -- AND THE HIT TEST WAS THE WRONG TOOL, MEASURED.

        This check first used `elementFromPoint` at the brace cap's right edge, back when a
        `clip-path` was cutting a notch, and a mutant that REMOVED the clip still PASSED:
        hit-testing HONORS a clip-path for pointer events, so the notched and un-notched cases
        both reported the brace. The check proved the clip worked by assuming it worked -- the same
        shape of mistake as the 2px tolerance that let the numpad defect through. The clip is long
        gone; the lesson is why this compares boxes and is kept for that reason.

        SO THIS COMPARES BOXES: the tall Return's left edge must not come left of the brace cap's
        right edge. That is exactly the overlap the user saw, and it is true or false regardless of
        what any cap paints.
      */
      const braceHitTest = await cdp.eval(`(() => {
        const b = document.querySelector('#keyboard-overlay button[data-key="} {"]');
        if (b === null) return 'no brace cap';
        const tall = document.querySelector('#keyboard-main button[style*="--kb-h"]');
        if (tall === null) return 'no tall cap';
        const r = b.getBoundingClientRect();
        const t = tall.getBoundingClientRect();
        const overlap = Math.round(r.right - t.left);
        return overlap > 0
          ? ('OVERLAPS by ' + overlap + 'px; brace right=' + Math.round(r.right)
             + ' tall left=' + Math.round(t.left) + ' tall width=' + Math.round(t.width))
          : 'clear';
      })()`);
      const braceClickable = braceHitTest === 'clear';

      const pfBox = await boxOf('keyboard-pf');
      const barBox = await boxOf('keyboard-special-left');
      const upBox = await cdp.eval(
        '(() => { const el = document.querySelector('
        + '\'#keyboard-cursor button[data-key="Cursor up"]\');'
        + ' if (el === null) return null; const r = el.getBoundingClientRect();'
        + ' return { x: Math.round(r.x), y: Math.round(r.y) }; })()');
      const downBox = await cdp.eval(
        '(() => { const el = document.querySelector('
        + '\'#keyboard-cursor button[data-key="Cursor down"]\');'
        + ' if (el === null) return null; const r = el.getBoundingClientRect();'
        + ' return { x: Math.round(r.x), y: Math.round(r.y) }; })()');

      const barOnLeft = barBox !== null && wideMain !== null && barBox.x < wideMain.x;
      const pfCentered = pfBox !== null && wideMain !== null
        && Math.abs((pfBox.x + pfBox.w / 2) - (wideMain.x + wideMain.w / 2)) <= 20;
      // WITHIN 3px, not exact: sub-pixel rounding on a calc() is normal and not a defect.
      const arrowsAligned = upBox !== null && downBox !== null
        && Math.abs(upBox.x - downBox.x) <= 3 && upBox.y < downBox.y;

      const sideBySide = wideMain !== null && wideNum !== null
        && wideNum.x > wideMain.x && Math.abs(wideNum.y - wideMain.y) < 20
        && barOnLeft && arrowsAligned && overflowing === ''
        // THE PF STRIP IS CENTERED OVER THE MAIN BLOCK, the user's other request. Measured on
        // CENTERS rather than edges, which is what "centered" means, and within 20px because the
        // strip is 12 units against the main block's 15 and the arithmetic is in `calc`.
        && pfCentered && numpadAligned && rectangle && staggered && braceClickable
        && insertGlyph.startsWith('renders') && returnOk;
      const reflowed = narrowMain !== null && narrowNum !== null
        && narrowNum.y > narrowMain.y;

      if (shown === true && capCount > 110 && sideBySide && reflowed) {
        ok(check('keyboard'),
          `Ctrl-B drew ${capCount} caps; at 1400px the numpad sits beside the main block `
          + `(x ${wideMain.x} -> ${wideNum.x}, same row), at 520px it reflows below `
          + `(y ${narrowMain.y} -> ${narrowNum.y}); the special bar is left of it `
          + `(x ${barBox?.x} < ${wideMain.x}) and the arrows form an inverted T `
          + `(up x ${upBox?.x}, down x ${downBox?.x}); the PF strip is centered over it `
          + `(centers ${Math.round((pfBox?.x ?? 0) + (pfBox?.w ?? 0) / 2)} vs `
          + `${Math.round(wideMain.x + wideMain.w / 2)}); the numpad lines up `
          + `(. at ${xPeriod} under 3 at ${xThree}, Ent at ${xEnter} under - at ${xMinus}); `
          + `the main block is a RECTANGLE (row right edges ${edges.join(', ')}) with Z centered `
          + `between A and S (${cZ} vs ${(cA + cS) / 2}); the Return leaves { clickable; `
          + `NO cap is clipped; the Insert glyph ${insertGlyph}; the Return is a plain two-row `
          + `RECTANGLE with an oversized gap beside it and nothing painted into it `
          + `(${returnShape})`);
      } else {
        no(check('keyboard'),
          'the full keyboard did not open, or its regions do not lay out side by side and reflow',
          `shown: ${shown}, caps: ${capCount}, `
          + `wide main: ${JSON.stringify(wideMain)}, wide numpad: ${JSON.stringify(wideNum)}, `
          + `narrow main: ${JSON.stringify(narrowMain)}, narrow numpad: ${JSON.stringify(narrowNum)}, `
          + `special bar: ${JSON.stringify(barBox)} (must be LEFT of main), `
          + `up: ${JSON.stringify(upBox)}, down: ${JSON.stringify(downBox)} (x must match), `
          + `pf: ${JSON.stringify(pfBox)} (center must match main's), `
          + `numpad x: 3=${xThree} .=${xPeriod} -=${xMinus} Ent=${xEnter} (columns must align), `
          + `main row right edges: ${edges.join(', ')} (must be equal), `
          + `A=${cA} S=${cS} Z=${cZ} (Z must center between A and S), `
          + `at the { cap's right edge the browser finds: ${braceHitTest} (must be the { cap, `
          + 'not the Return key), '
          + `CLIPPED CAPS: ${overflowing === '' ? 'none' : overflowing}; `
          + `Insert glyph: ${insertGlyph}; Return shape: ${returnShape} `
          + '(want the gap below EQUAL to the row gap, the gap to its left at least 3x it, '
          + 'and paint=none -- a plain rectangle, not an L). ' + metrics);
      }

      /*
        AND NOW THE FUNCTIONAL HALF, WHICH NO CHECK IN THIS FILE COVERED UNTIL 2026-10-23.

        EVERYTHING ABOVE MEASURES LAYOUT, and that is not a reading of the code -- it is a
        MEASUREMENT. `keyboardUi.ts`'s sole `deps.sendAction(action)` was replaced with
        `void action;`, which makes every cap dead, and this phase still reported 8/8 GREEN with
        all ten layout properties satisfied. A keyboard can be laid out perfectly and be entirely
        dead. The keypad phase's rule applies verbatim: sample one key from EVERY region, "so no
        block can go dead unseen".

        ASSERTED ON TWO INDEPENDENT WITNESSES, both of them real:

         - `window.__tn3270Probe.sent`, the array of every string the page handed to
           `WebSocket.send`, from the wrapper installed before any page script ran. This is the
           BROWSER's side of the wire.
         - THE GATEWAY'S OWN STDOUT. `--log-actions` is in `SERVER_ARGV`, and `web/src/main.ts`
           prints `action: <json>` for every decoded `{kind:'action'}` frame. So the action is read
           back from the process at the FAR END of the socket, after `decodeClientMessage`
           validated it -- not from the page that sent it.

        THE FULL ACTION OBJECT IS COMPARED, NOT ITS `kind`. Matching only `"pf"` would pass a cap
        that sent `{kind:'pf', n:7}`, and a mis-wired cap sending its NEIGHBOR's action is the
        defect this check is most likely to meet. The expected JSON is written out here rather than
        imported, deliberately: importing the table would make this harness agree with the table by
        construction and assert nothing about what crosses the wire.

        ## BOTH WITNESSES EARN THEIR KEEP, AND THAT IS MEASURED RATHER THAN ARGUED

        Two further mutants were run to ask whether either half is decoration:

         - `keyboard3279.ts` `pfRow`'s `n: first + i + 1` -- every cap keeps its own label and name,
           so the keyboard still LOOKS right and `PF3` sends PF4's AID. `keyboardCaps` FAILED,
           reporting `PF3 MISSED (sent {"kind":"pf","n":4})`. A `kind`-only comparison would have
           passed it, which is why the whole object is compared.
         - `bridgecore.ts` `kind: 'action'` -> `kind: 'actin'` in the socket send. The page still
           hands the socket a string containing the right action JSON, so THE BROWSER-SIDE PROBE
           WAS SATISFIED FOR ALL FIVE CAPS -- and the gateway logged nothing, because
           `decodeClientMessage` dropped every frame. Only the far-end witness caught it.
      */
      const sentJson = () => cdp.eval('JSON.stringify(window.__tn3270Probe.sent)');
      const capSelector = (name) => `#keyboard-overlay button[data-key=${JSON.stringify(name)}]`;
      /**
       * WHAT THE BROWSER FINDS AT A CAP'S CENTER, which is what `clickCenter` will actually hit.
       *
       * `clickCenter` computes a point and lets Chromium hit-test it, so a cap covered by another
       * fixed overlay is NOT clicked -- and the transfer form is still open at this point, fixed at
       * the top left, while this overlay is docked at the bottom. If the two ever overlap, the
       * click would land on the form and the cap would look dead. That failure mode must be
       * REPORTED as a covered cap rather than counted as a missing action, so it is measured.
       */
      const coveredBy = (name) => cdp.eval(`(() => {
        const el = document.querySelector(${JSON.stringify(capSelector(name))});
        if (el === null) return 'NO SUCH CAP';
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        if (hit === el) return '';
        return hit === null
          ? 'OUTSIDE THE VIEWPORT'
          : ('COVERED BY ' + (hit.id !== '' ? '#' + hit.id : hit.tagName.toLowerCase()));
      })()`);
      /**
       * Click a cap BY NAME and return only what the page sent as a result.
       *
       * BY NAME AND NOT BY LABEL, because several legends are glyphs, the spacebar's label is
       * empty and two Shift caps share a legend -- `data-key` carries `cap.name`, which
       * `keyboard3279.ts` keeps unique across all 118 caps.
       */
      const clickCap = async (name) => {
        const before = JSON.parse(await sentJson()).length;
        const covered = await coveredBy(name);
        if (covered !== '') return { sent: [], covered };
        await clickCenter(capSelector(name));
        await new Promise((r) => { setTimeout(r, 150); });
        return { sent: JSON.parse(await sentJson()).slice(before), covered: '' };
      };

      // ONE CAP PER REGION -- all five of them, so no region can go dead unseen. The `want` is the
      // EXACT action JSON, as `bridgecore.ts` embeds it in `{"kind":"action","action":...}`.
      const CAP_CASES = [
        { name: 'PF3', want: '{"kind":"pf","n":3}' },                 // region: pf
        { name: 'Enter', want: '{"kind":"enter"}' },                  // region: main
        { name: 'Cursor up', want: '{"kind":"up"}' },                 // region: cursor
        { name: '7', want: '{"kind":"type","text":"7"}' },            // region: numpad
        { name: 'Attention', want: '{"kind":"attn"}' },               // region: special-left
      ];
      const capResults = [];
      // The gateway's log so far, so only lines this block provokes are read back from it below.
      const serverBefore = serverOut.length;
      let capsSentOk = true;
      for (const kase of CAP_CASES) {
        const { sent, covered } = await clickCap(kase.name);
        if (covered !== '') {
          capsSentOk = false;
          capResults.push(`${kase.name} ${covered}`);
          continue;
        }
        const hit = sent.some((s) => s.includes(kase.want));
        if (!hit) capsSentOk = false;
        capResults.push(`${kase.name}${hit ? '' : ` MISSED (sent ${JSON.stringify(sent)})`}`);
      }
      /*
        AND THE SAME FIVE READ BACK OFF THE GATEWAY'S STDOUT, which is the half the page cannot
        fake. A browser-side probe proves the page tried; this proves the frame arrived, decoded
        and was understood as that action at the other end of the socket.

        WAITED FOR RATHER THAN READ STRAIGHT AWAY. `serverOut` is appended by a `'data'` handler on
        a pipe from ANOTHER PROCESS, so the last cap's line may not have been delivered to this
        one yet when the loop ends -- a flake that would read as a missing action. Bounded, and the
        loop exits as soon as all five are present.
      */
      const loggedSince = () => serverOut.slice(serverBefore).split('\n')
        .filter((l) => l.startsWith('action: '))
        .map((l) => l.slice('action: '.length));
      let loggedActions = loggedSince();
      for (let waited = 0; waited < 4000; waited += 100) {
        if (CAP_CASES.every((k) => loggedActions.includes(k.want))) break;
        await new Promise((r) => { setTimeout(r, 100); });
        loggedActions = loggedSince();
      }
      const notLogged = CAP_CASES
        .filter((k) => !loggedActions.includes(k.want))
        .map((k) => k.name);
      const capsOk = capsSentOk && notLogged.length === 0;

      /*
        AN INERT CAP SENDS NOTHING. The inert caps are `disabled` with NO click handler at all --
        deliberately, because `keyboardUi.ts` says a handler that returned early would be a second
        place for the no-op to be wrong. So this asserts the `disabled` attribute is doing its job:
        a cap that lost it would send an action this emulator cannot honor.

        A UNIT TEST CANNOT ASK THIS, AND THE MEASUREMENT IS BLUNTER THAN THE ARGUMENT. Giving the
        Caps Lock cap `action: { kind: 'attn' }` in `keyboard3279.ts` left THE WHOLE SUITE GREEN --
        109 files, 2577 tests, not one failure -- while this check failed with `it sent
        [{"kind":"action","action":{"kind":"attn"}}]`. The table's own test counts inert caps and
        does not pin WHICH caps are inert, so a cap quietly becoming actionable has no unit witness
        at all; whether `disabled` stops a real mouse event at a real cap's center is a question
        only a browser answers.
      */
      const inert = await clickCap('Caps Lock (not implemented: see the header)');
      const inertOk = inert.covered === '' && inert.sent.length === 0;

      /*
        THE ONE-SHOT SHIFT, THROUGH THE REAL DOM, and it is here because a defect in exactly this
        logic reached the user on 2026-10-23: Shift was STICKY for 40 of the 60 character caps,
        because the consuming branch keyed off `shiftLabel !== undefined` -- false for every
        letter, since `A` shifted is still `A`. Every unit test of the day passed.

        THREE CLICKS AND THE THIRD IS THE ONE THAT MATTERS. Shift itself must send NOTHING (it is
        pure surface state, which is why its table entry has no action at all); the `2` cap then
        sends its SHIFTED legend `@`; and the same cap clicked again sends a plain `2`, because the
        arm was spent. Without that third click a LATCH would pass.
      */
      const shiftArmed = await clickCap('Shift (left, one-shot)');
      const shifted = await clickCap('@ 2');
      const after = await clickCap('@ 2');
      const shiftCovered = [shiftArmed, shifted, after].map((r) => r.covered).join('');
      const shiftOk = shiftCovered === ''
        && shiftArmed.sent.length === 0
        && shifted.sent.some((s) => s.includes('{"kind":"type","text":"@"}'))
        && after.sent.some((s) => s.includes('{"kind":"type","text":"2"}'));
      const shiftStory = `Shift sent ${JSON.stringify(shiftArmed.sent)}, `
        + `then ${JSON.stringify(shifted.sent)}, then ${JSON.stringify(after.sent)}`
        + (shiftCovered === '' ? '' : ` [${shiftCovered}]`);

      if (capsOk) {
        ok(check('keyboardCaps'),
          `one cap from every region reached the GATEWAY as its exact action: ${capResults.join(', ')} `
          + `-- logged by the gateway itself as ${loggedActions.join(' ')}`);
      } else {
        no(check('keyboardCaps'), "a region's caps are not reaching the gateway",
          `clicked ${capResults.join(', ')}; the gateway logged ${JSON.stringify(loggedActions)}, `
          + `so these never arrived: ${notLogged.length === 0 ? 'none' : notLogged.join(', ')}`);
      }

      if (inertOk) {
        ok(check('keyboardInert'),
          'an inert cap (Caps Lock) sent nothing at all, as `disabled` must make it');
      } else {
        no(check('keyboardInert'), 'an INERT cap sent an action, so it is not really inert',
          `it sent ${JSON.stringify(inert.sent)}`
          + (inert.covered === '' ? '' : ` and the cap was not clickable: ${inert.covered}`));
      }

      if (shiftOk) {
        ok(check('keyboardShift'),
          `Shift sent nothing itself, then @ then 2 -- armed, spent, back to plain (${shiftStory})`);
      } else {
        no(check('keyboardShift'), 'the one-shot Shift did not arm-then-spend',
          `${shiftStory} (want: nothing sent on Shift, then {"kind":"type","text":"@"}, `
          + 'then {"kind":"type","text":"2"} -- a second @ would mean Shift LATCHED)');
      }
    }

    /*
      ============================================================================================
      ===== webCopy AND webPaste: THE BROWSER'S OWN CLIPBOARD, BOTH DIRECTIONS ===================
      ============================================================================================

      ## WHAT HAD NO REAL-BROWSER COVER AT ALL BEFORE THIS BLOCK

      `gui/scripts/select.mjs` drives a real drag and reads the real clipboard -- in the ELECTRON
      CLIENT, where copy crosses IPC to `clipboard.writeText` in main. The gateway's route shares
      none of that: `main.ts`'s `copy` arm answers with a `copyText` SERVER MESSAGE, `bridgecore.ts`
      dispatches it to `deps.onCopyText`, `bridge.ts` hands it to `writeClipboard`, and
      `navigator.clipboard` is what actually writes. The paste direction has no Electron twin at
      ALL -- `forwardPaste`'s `PASTE_HOSTS` gate exists precisely to keep that listener out of the
      GUI, where `applyAction`'s throw would freeze the main process.

      ## IT RELOADS FIRST, AND ON A FRESH SESSION, FOR TWO SEPARATELY MEASURED REASONS

      Stated where it happens rather than here -- see the comment on the reload below. In short: the
      reload is what clears the two open overlays off the screen the drag needs, and dropping the
      stored session id is what gets a 3270 session whose buffer and cursor the twelve checks above
      have not already written to. The probe's socket wrapper survives either, being installed
      per-document.

      ## THE TWO WITNESSES, AND WHY THE SECOND ONE IS NOT THE HARNESS'S OWN ECHO

      The keyboard phase's rule, applied here. A page-side probe alone was satisfied by a mutant
      there, and the same shape is available here -- `window.__tn3270Probe.sent` would show a
      well-formed `copy` frame however badly the gateway answered it.

       - THE GATEWAY'S OWN STDOUT, for both directions. `--log-actions` prints `action: <json>` for
         every DECODED frame, the `copy` arm additionally prints an UNGATED `copy: sent N chars to the browser`,
         and the `selection` arm (the prefetch, which is not an action) prints `selection: sent N chars ...`.
       - For copy, THE REAL OS CLIPBOARD, read back through `navigator.clipboard.readText()`. This
         is the far end of the whole chain and the harness never wrote the value: a SENTINEL is put
         on the clipboard first, so "the clipboard still holds what we put there" is a failure and
         not a pass. This task's plan expected `onCopyText` to have to be INSTRUMENTED instead,
         because "`navigator.clipboard` cannot be read back in a headless Xvfb Chromium without a
         permission grant" -- MEASURED FALSE HERE (see the measurement note below), so the stronger
         witness is used and nothing is instrumented. The production `onCopyText` runs unmodified
         -- in `webCopyFallback` only, since 2026-11-03: every other copy is served from the prefetch.
       - For paste, THE SCREEN ITSELF, read back by copying it. The pasted text reaches the buffer
         through `applyPaste` -> `pasteString` in the GATEWAY, and the only way to see it from here
         is a second round trip: a repaint, a new draw list, a fresh drag whose `selection`
         prefetch is answered by the gateway's own `extractText`. (A `copy` action until
         2026-11-03; the read-back now copies the prefetched text.) A paste that was logged but
         typed nothing fails this.

      ## WHAT IS MEASURED ABOUT `navigator.clipboard`, WHICH TASK 4 LEFT OPEN

      MEASURED 2026-10-26, this page over `http://127.0.0.1:<port>` under Xvfb Chromium
      (Electron 44.3.0, URL mode):

        window.isSecureContext             true
        typeof navigator.clipboard         'object'
        typeof navigator.clipboard.writeText  'function'
        typeof navigator.clipboard.readText   'function'
        permissions clipboard-read / -write   'granted' / 'granted'
        writeText()                        resolves, and readText() reads the value back

      So Chromium treats `127.0.0.1` as a SECURE CONTEXT on plain `http`, which is why
      `writeClipboard`'s `clip !== undefined` branch is the one that runs here. THE OTHER BRANCH IS
      STILL NOT COVERED BY ANY BROWSER RUN, and cannot be from loopback: it needs a LAN address,
      where `navigator.clipboard` is absent -- which is the asymmetry `bridgecore.ts`'s docstring
      exists for and the deployment this gateway is actually for. `writeClipboard`'s unit tests are
      what cover it. BOTH VALUES ARE ASSERTED BELOW rather than only noted here, because a
      successful clipboard write does not by itself say which branch produced it.

      `execCommand('copy')` RETURNS FALSE HERE WITHOUT A USER GESTURE, AND THE CACHED PATH DEPENDS
      ON IT WITH ONE. This paragraph used to say it "returned FALSE in this page, so a speculative
      fallback would have been a dead path" -- true of the call it measured, from script with no
      activation. RE-MEASURED 2026-11-03 by evaluating it over CDP in this page: it returned
      `false`, raised NO `copy` event, and `navigator.userActivation.isActive` was `false`. Inside
      a keydown it is different, and the product now relies on that: `renderer.ts`'s `copyByChord`
      calls `execCommand('copy')` from the chord's keydown, `forwardCopy` takes the event and sets
      the prefetched text, and deleting that one line FAILS `webCopy` (measured, 14/15). So it is
      not a fallback in `bridgecore.ts` and was not added there; it is the cached path's trigger.

      ## THE MUTATIONS THESE TWO WERE PROVED AGAINST, EACH APPLIED, BUILT, RUN AND REVERTED

       - `bridge.ts` `onCopyText: () => {}`. 110 files and 2603 unit tests ALL PASSED; `webCopy`
         failed with the gateway's own `copy: 18 chars` line present and the clipboard still
         holding the sentinel. This WAS the pair's reason for existing. SINCE THE PREFETCH,
         2026-11-03, `webCopy` is GREEN on it (measured): the cached copy never reaches
         `onCopyText`. `webCopyFallback` is the check that dies on it now, and the only one.
       - `main.ts` with the whole `copy` arm deleted. `webCopy` failed -- and the gateway PROCESS
         DIED on `applyAction does not handle copy`, taking the session with it, which is the
         two-branch rule's hazard caught from the outside.
       - `forwardKeys.ts` with the `deps.on('paste', ...)` registration removed. `webPaste` failed
         with the gateway logging NOTHING and the payload nowhere on the screen; `webCopy` stayed
         GREEN, which is what says the copy check does not depend on the paste one.
       - `forwardKeys.ts` with `if (text === '') return;` deleted. `webPaste` failed at 12/13,
         reporting `the page sent [{"kind":"paste","text":""}]` -- so the empty-clipboard control
         below is a real kill and not decoration. `webCopy` stayed green.
       - `selection.ts`'s `hidden` handling dropped: SURVIVED at 13/13 here. See the table entry.

      ## AND THE THREE THE REAL CHORD ADDED, 2026-10-27, each applied, force-rebuilt and reverted

      These are the mutations `__tn3270Copy()` could not reach, because they are in the GESTURE
      rather than in the path behind it. Each was built with `npx tsc --build --force
      packages/canvas` -- a restored backup has an OLDER mtime, so a plain `tsc --build` sees
      nothing to do and `dist/` silently keeps the mutant, the trap recorded at the focus-emulation
      note below.

       - `keys.ts` with the `requestCopy` branch MOVED BELOW the case-folded
         `CTRL[e.key.toLowerCase()]` lookup. `webCopy` failed at 11/13, reporting
         `the CHORD raised no copy frame at all` with the page having sent
         `{"kind":"action","action":{"kind":"clear"}}` and the gateway having logged
         `action: {"kind":"clear"}` four times -- the fold doing exactly what `keys.ts` says it
         does. The clipboard kept its sentinel.
       - `renderer.ts` with the `action.kind === 'requestCopy'` arm MOVED BELOW
         `clearSelection()`. `webCopy` failed at 11/13 with a DIFFERENT signature, which is what
         makes the two distinguishable: the page sent `[]` -- NOTHING at all -- because
         `copySelection()` found `anchor === null` and returned false. The gateway logged nothing.
       - `renderer.ts` with the arm made `copySelection(); clearSelection(); return;` -- MY OWN
         THIRD MUTATION, aimed at the survival assertion rather than at either plan-named one, and
         the most informative of the three. It is a copy that FULLY SUCCEEDS and then destroys the
         selection, so the first half of this check is entirely green: the right text on the
         clipboard, `action: {"kind":"copy",...}` and `copy: 18 chars` both logged, one drag
         attempt. ONLY the survival clause failed, at 12/13, reporting
         `THE SECOND COPY sent [], left the clipboard reading "...-second"`. **ALL 2614 UNIT TESTS
         IN 110 FILES PASSED ON IT**, `renderer-imports.test.ts`'s order pin INCLUDED -- that test
         asserts `clearSelection()` appears after the arm, and here it does, twice. So this check
         WAS the only witness in the repo for `copySelection`'s "an operator who copies twice gets
         the same text twice" contract. THAT ARM NO LONGER EXISTS (it is now `copyByChord(); return;`)
         and, since 2026-11-03, `webCopy`'s two presses are both CACHED and never call
         `copySelection`. The contract is split: `webCopy`'s pair covers it on the cached path
         (`copyByChord(); clearSelection();` fails it, measured), and `webCopyFallback`'s second
         press covers `copySelection` itself (a `clearSelection()` after its send fails it).

      AND A FOURTH, FOUND BY A REVIEWER OF TASKS 2-3 AS A SURVIVING MUTANT AND CLOSED BY THIS
      CHANGE WITHOUT EITHER PARTY KNOWING, 2026-10-27. The arm body replaced with `{ return; }` --
      KEEPING the dispatch, deleting the copy -- was green across the WHOLE REPOSITORY while the
      chord did nothing at all. Both harnesses that touched copy called `window.__tn3270Copy()`
      directly (`select.mjs` still does), so neither ever ran the arm that INVOKES it, and
      `renderer-imports.test.ts` matches the dispatch rather than the body, by design. VERIFIED
      HERE after the change: 2614 unit tests in 110 files still green on it, `webCopy` FAILS at
      11/13. That is the clearest statement of what this check buys -- it is the only thing in the
      repo that presses the real trigger, so it is the only thing that can tell a dispatch from a
      dispatch that does its job.

      THAT RUN ALSO FOUND A DEFECT IN THIS CHECK'S OWN FAILURE MESSAGE, now fixed: the skipped
      second press left `written` undefined and the message accused the HARNESS of a failed sentinel
      write on a run whose real cause it had already named. See the note on the `copyAgain` fallback.

      BOTH PLAN-NAMED MUTATIONS ALSO FAIL `webPaste`, COLLATERALLY AND NOT AS PROOF, for the reason
      the next section gives: `webPaste`'s screen witness reads back through `copyCells`, which is
      the COPY path and now goes through the chord. The third one does NOT -- `webPaste` stayed
      green on it at 12/13 -- because a copy that works once is all that witness needs.

      ## THE DEPENDENCE RUNS ONE WAY, AND THE COLLATERAL FAILURE IS NOT THE PROOF

      This file's header states the rule for phase two's earlier mutants and it applies here:
      `webPaste` USED TO FAIL on `bridge.ts onCopyText: () => {}` (measured: 11/13, not 12/13),
      because its second witness reads the screen back through `copyCells` -- which is the COPY
      path. SINCE 2026-11-03 IT DOES NOT (measured green, 14/15): the read-back copies the
      prefetched text and never reaches `onCopyText`. It now fails collaterally on cached-path
      defects instead -- `forwardCopy`'s cached `preventDefault` deleted, measured. The failure is honest about itself now (it names the clause, and the clause it names is
      `the payload is NOT on the screen afterwards`), but a reader must not take it as evidence
      about the paste listener: in that run the gateway logged
      `action: {"kind":"paste","text":"TN3270-PASTE-PROBE"}` perfectly and the paste WORKED.

      THAT DEPENDENCE GOT WIDER WHEN `copyCells` STARTED DRIVING THE CHORD, 2026-10-27, and it is
      worth stating rather than leaving to be rediscovered: `webPaste`'s screen witness now needs
      the COPY GESTURE to work as well as the copy path, so BOTH gesture mutations above redden it
      too (measured: 11/13 on each, with `the payload is NOT on the screen afterwards` and a
      perfect `action: {"kind":"paste",...}` line in the log). The alternative was to leave
      `webPaste` calling `__tn3270Copy()` for its read-back, which would have kept the two checks
      independent -- REJECTED, because it would mean this file read the screen back by a route no
      operator has, and the `action:` line already isolates paste by itself.

      SO THE `action:` LINE IS THE HALF THAT ISOLATES PASTE, and the screen read-back is the half
      that proves it did something. The reverse dependence does not exist -- `webCopy` survived
      every paste-side mutation -- so a `webCopy`-only failure means the copy path or the copy
      GESTURE, a `webPaste`-only failure means the paste path, and BOTH failing means one of the
      copy ones. `webCopy`'s own clause list is what then says which.
    */
    {
      /*
        A RELOAD WITH THE STORED SESSION ID REMOVED, SO THIS BLOCK GETS A FRESH 3270 SESSION.

        BOTH HALVES OF THAT ARE LOAD-BEARING AND THE SECOND ONE WAS MEASURED THE HARD WAY.

        THE RELOAD is what clears the overlays. The selection gesture and the paste listener are
        both on `window` and both act on the SCREEN, and at this point two overlays are open: the
        transfer form, fixed at the top left, and the keyboard, docked along the bottom.
        `clickCenter`'s rule applies to a cell exactly as it does to a cap -- Chromium hit-tests the
        point, so a drag starting under the form would press the FORM. Both overlays start hidden on
        every page load (the no-persistence decision), so a reload clears them without this harness
        having to assert anything about a close button. MEASURED after it: `elementFromPoint` at
        cells (0,0) and (23,79) both find `#screen`.

        REMOVING `tn3270.sessionId` IS WHAT MAKES THE SESSION FRESH, and it is why the paste's
        landing place is assertable at all. `bridgecore.ts`'s `onopen` sends `hello` WITH the
        stored id, so a plain reload REATTACHES to the session every check above has been driving
        -- and those checks have typed into the buffer and moved the cursor (the keypad phase's
        `7`, `@` and `2`, plus the `type` actions the transfer form's fields leak through
        `renderer.ts`'s window listener). `browser-shot.mjs` records the mechanism this exploits: a
        `hello` with no session id creates a SECOND replayed session, which cannot see the first's
        state.

        `sessionStorage`, NOT `localStorage`, AND THE DIFFERENCE IS NOT COSMETIC. `bridge.ts` passes
        `storage: sessionStorage` to `createBridge`. Clearing `localStorage` here was MEASURED to
        do exactly nothing: the reload sent `{"kind":"hello","sessionId":"..."}` as before and the
        old session came back. The frame to watch for is the `hello` the page sends -- it must have
        NO `sessionId` member.
      */
      await cdp.eval("window.sessionStorage.removeItem('tn3270.sessionId')");
      await cdp.cmd('Page.reload');
      await new Promise((r) => { setTimeout(r, 4000); });

      /**
       * The screen's own extent, asked of the renderer rather than assumed from the model.
       *
       * `__tn3270CellCenter` returns null past the last column and past the OIA row, so walking
       * out until it does is the renderer's own answer to "how big is the screen" -- and it is
       * reported on failure, because a run whose page never got a frame would otherwise fail with
       * "NO SUCH CELL" and say nothing about why. MEASURED 2026-10-26 on this fixture: rows 0..23,
       * columns 0..79, i.e. a 3278-2 with the OIA excluded, which is what `cellAt` promises.
       */
      let lastRow = -1;
      let lastCol = -1;
      for (let r = 0; r < 100; r += 1) {
        if (await cdp.eval(`window.__tn3270CellCenter(${r}, 0) === null`) === true) break;
        lastRow = r;
      }
      for (let c = 0; c < 300; c += 1) {
        if (await cdp.eval(`window.__tn3270CellCenter(0, ${c}) === null`) === true) break;
        lastCol = c;
      }
      const extent = `the renderer reports rows 0..${lastRow}, columns 0..${lastCol}`;

      /**
       * A REAL DRAG from one CELL to another, by cell and never by pixel.
       *
       * `__tn3270CellCenter` is the renderer's own inverse of `cellAt`, which is why this harness
       * holds no copy of the geometry -- the same argument `select.mjs` makes for the GUI and this
       * file's header makes for the keypad's labels. The intermediate `mouseMoved` is not padding:
       * `mousedown` sets anchor AND focus to the same cell, so without a move the rectangle would
       * never leave the press point, which the renderer calls a CLICK (its 4 px drag threshold,
       * `movedPastThreshold`) -- a drag that never moved would look like a selection that was never
       * made. `end` offsets the last move and the release from the end cell's center, in CSS px:
       * it is how a press and release on ONE cell still moves, by more or less than the threshold.
       */
      const dragCells = async (fromRow, fromCol, toRow, toCol, end = { dx: 0, dy: 0 }) => {
        const a = JSON.parse(await cdp.eval(
          `JSON.stringify(window.__tn3270CellCenter(${fromRow}, ${fromCol}))`));
        const b = JSON.parse(await cdp.eval(
          `JSON.stringify(window.__tn3270CellCenter(${toRow}, ${toCol}))`));
        if (a === null || b === null) return `NO SUCH CELL (${fromRow},${fromCol})-(${toRow},${toCol})`;
        // WHAT THE BROWSER FINDS AT THE PRESS POINT, for the reason `coveredBy` gives above: a
        // cell under an overlay would be pressed on the OVERLAY, and that must be reported as a
        // covered screen rather than counted as a selection that did not happen.
        const hit = await cdp.eval(`(() => {
          const h = document.elementFromPoint(${a.x}, ${a.y});
          return h === null ? 'OUTSIDE THE VIEWPORT'
            : (h.id !== '' ? '#' + h.id : h.tagName.toLowerCase());
        })()`);
        if (hit !== '#screen') return `THE SCREEN IS COVERED AT (${fromRow},${fromCol}): ${hit}`;
        await cdp.cmd('Input.dispatchMouseEvent',
          { type: 'mousePressed', x: a.x, y: a.y, button: 'left', clickCount: 1, buttons: 1 });
        await cdp.cmd('Input.dispatchMouseEvent',
          { type: 'mouseMoved', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, button: 'left', buttons: 1 });
        await cdp.cmd('Input.dispatchMouseEvent',
          { type: 'mouseMoved', x: b.x + end.dx, y: b.y + end.dy, button: 'left', buttons: 1 });
        await cdp.cmd('Input.dispatchMouseEvent',
          { type: 'mouseReleased', x: b.x + end.dx, y: b.y + end.dy, button: 'left', clickCount: 1,
            buttons: 0 });
        await new Promise((r) => { setTimeout(r, 250); });
        return '';
      };

      /**
       * Drag, press the REAL Copy chord, and read the REAL clipboard back.
       *
       * ## A SENTINEL GOES ON THE CLIPBOARD FIRST, AND EVERY COPY GETS ITS OWN
       *
       * It is what makes the read an assertion rather than a coincidence: an unchanged clipboard is
       * indistinguishable from a successful write unless the prior value is known and different.
       * `main.ts` deliberately sends NOTHING for an empty copy -- so "the clipboard was not
       * touched" is a real outcome of this product and has to be told apart from a copy that
       * worked. `sentinel` is a PARAMETER rather than one module constant precisely because the
       * survival check below copies TWICE: a second copy that did nothing would be invisible if the
       * clipboard still held the first copy's text.
       *
       * ## THE REAL CHORD, NOT THE PAGE GLOBAL -- AND THAT IS NEW ON 2026-10-27
       *
       * THIS USED TO CALL `window.__tn3270Copy()`, and its comment said -- correctly, at the time
       * -- that the page bound no copy gesture at all, so only the human's keystroke was being
       * substituted. **THAT IS NO LONGER TRUE.** `canvas/src/keys.ts` now claims `Ctrl-Shift-C`
       * (and `Cmd-Shift-C`) as `{kind:'requestCopy'}`, `renderer.ts` intercepts that kind before
       * `clearSelection()` and calls `copySelection()`, so there IS a keystroke to deliver and it
       * is delivered: a plain `Input.dispatchKeyEvent` pair, the same command `webPaste` uses.
       *
       * STRICTLY STRONGER THAN THE GLOBAL, which is the whole reason to change it. The global
       * entered BELOW the keymap and below the keydown listener, so it covered the rect building,
       * `sendAction`, the socket, the gateway and the clipboard -- and NOTHING about whether an
       * operator could reach any of it. The chord covers the BINDING as well: `actionForKey`'s
       * branch ORDER (it must precede the case-folded `CTRL` lookup, or `Ctrl-Shift-C` folds to
       * Clear) and `renderer.ts`'s arm order (it must precede `clearSelection()`, or the rect is
       * destroyed a moment before it is read). Both of those mutations leave the build green, the
       * types sound and 2614 unit tests passing; both are measured to fail HERE.
       *
       * THE GLOBAL IS NOW UNCOVERED BY THIS FILE, which is a real trade and is stated rather than
       * glossed: `__tn3270Copy` is still the Electron menu's route, and `gui/scripts/select.mjs`
       * is what drives it. `renderer.ts` keeps the global as a one-line delegation to the same
       * `copySelection()` this chord reaches, so the two routes cannot diverge in the rect they
       * build -- only in how they are triggered, and each trigger now has its own harness.
       *
       * ## WHAT A GREEN RUN HERE IS NOT EVIDENCE ABOUT
       *
       * THE ELECTRON COPY ACCELERATOR IS THE SAME CHORD ON LINUX (`gui/src/menu.ts`'s
       * `copyAccelerator`), and this run says nothing about whether the two double-fire. Not
       * because the question is uninteresting but because THIS HARNESS HAS NO MENU TO COLLIDE
       * WITH: `main.ts` returns out of `app.whenReady()` at the end of its `TN3270_GUI_URL` branch,
       * and `Menu.setApplicationMenu` is ~550 lines further down, in the branch that builds a
       * Session. VERIFIED 2026-10-27 in the BUILT `gui/dist/main.js`: the URL-mode `return` is at
       * `:396` and `setApplicationMenu` at `:968`. So the chord this check presses has exactly one
       * claimant, which is why it is a clean test of the page binding -- and why the overlap
       * remains what Task 4 of this feature recorded it as: unmeasurable from this repo, needing a
       * human on a real desktop.
       */
      const SENTINEL = 'tn3270-harness-sentinel-not-a-copy';
      /**
       * What `writeClipboard` said, if it said anything. `console.warn` is one of its two channels.
       *
       * `'copy failed'` AND NOT `'copy: '`: both warnings were reworded remedy-first on
       * 2026-11-02 and the old prefix then matched NOTHING, so `copyWarnings.length === 0` held
       * whatever the page said. Found while rewording the gateway's log line, not by a red run.
       */
      const clipWarns = () => cdp.eval(
        "JSON.stringify(window.__tn3270Probe.warns.filter((w) => w.startsWith('copy failed')))");
      /*
        NO FOCUS EMULATION HERE, AND THE REMOVED LINE IS WORTH A NOTE BECAUSE OF WHY IT WAS ADDED.

        An `Emulation.setFocusEmulationEnabled` call stood here for one commit, on the theory that
        `navigator.clipboard.writeText` -- which rejects with `NotAllowedError: Document is not
        focused` when the page lacks focus -- needed help under an Xvfb with no window manager.
        IT WAS CARGO. REMOVED AND RE-MEASURED 2026-10-26: both checks still pass, `webCopy` on its
        FIRST drag attempt with `writeClipboard` warning about nothing. So focus is not a problem
        this harness has, and the call was prophylaxis against a failure that never happened here.

        IT WAS ALSO ADDED ON A WRONG DIAGNOSIS, which is the durable half of this note. `webCopy`
        had failed on a build whose copy path was untouched, and the focus call looked like the
        cause because the symptom was a clipboard that did not change. It was not: `hasFocus()` was
        already true, nothing had warned, a direct `writeText`/`readText` round trip worked, and the
        page's inflated inbound frames showed `{"kind":"copyText","text":" MENU\n OPTION ===>"}`
        ARRIVING with no clipboard write after it. The real cause was a STALE `dist/` -- this task's
        mutation runner reverted `bridge.ts` by restoring a copy with an OLDER mtime, so
        `tsc --build` saw nothing to do and `dist/bridge.js` still held `onCopyText: () => {}`.
        That is this repo's recorded `tsc`-orphan shape met from the other direction, and the
        staleness guard at the top of this file cannot catch it BECAUSE THE MTIME WENT BACKWARDS.
        `npx tsc --build --force` is what cleared it.

        AND NOT ADDING IT BACK IS THE MORE INFORMATIVE CHOICE, not merely the tidier one: a real
        focus rejection now fails LOUDLY, because `copyWarnings.length === 0` is asserted and
        `writeClipboard` reports exactly that case through the warn channel this probe captures.
        A prophylactic call would hide the one failure it was supposed to guard against.
      */
      /**
       * ONE PRESS OF THE REAL CHORD, over a fresh sentinel, WITHOUT TOUCHING THE SELECTION.
       *
       * SEPARATED FROM THE DRAG ON PURPOSE, and that separation is the survival assertion's whole
       * mechanism: the second copy must press the chord against the selection the FIRST one read,
       * so it cannot re-drag. A helper that dragged again would prove a new selection works and
       * say nothing about whether the old one lived.
       *
       * `copied` IS THE CLIPBOARD LEAVING THE SENTINEL, BY EITHER PATH, AND NOT A RETURN VALUE,
       * which is forced rather than chosen: a keystroke returns nothing, and `copyByChord` returns
       * nothing deliberately (a keystroke has nobody to tell). UNTIL 2026-11-03 IT WAS THE PAGE'S
       * OWN `copy` FRAME, read off the probe's `sent` log -- the socket send `copySelection()`
       * makes. That stopped being a signal of anything when the prefetch landed: with the text
       * cached, `copyByChord` raises the browser's `copy` event with `execCommand('copy')`,
       * `forwardCopy` sets the cached text, and NO FRAME IS SENT AT ALL. A frame-based `copied` then
       * read false on every correct cached copy, and `copyCells` retried a working copy four times.
       *
       * SO THE SIGNAL IS MEASURED ON THE PRODUCT'S EFFECT, NOT ON ONE PATH'S WIRE TRAFFIC, and it is
       * still exactly as narrow as the retry needs: a repaint that cleared the selection under the
       * drag leaves the cache empty AND `anchor` null, so neither path writes and the clipboard
       * keeps the sentinel. `viaFallback` -- a `copy` frame WAS sent -- is returned beside it, so a
       * check can say WHICH path ran; `webCopy` requires the cached one, `webCopyFallback` the other.
       *
       * IT IS STILL NOT THE WITNESS THE CHECK PASSES ON. The gateway's log line and the exact
       * clipboard text are, below; this one decides whether the documented repaint race needs a
       * retry. A `REJECTED ...` read counts as copied, deliberately: a refused read is not the
       * race, and retrying would sleep over it rather than report it.
       */
      const chordCopy = async (sentinel) => {
        const written = await cdp.eval(`navigator.clipboard.writeText(${JSON.stringify(sentinel)})
          .then(() => '').catch((e) => String(e))`);
        const sentBefore = await cdp.eval('window.__tn3270Probe.sent.length');
        const keysBefore = await cdp.eval('window.__tn3270Probe.keys.length');
        // THE CHORD. `KeyC` is the field the branch matches on; see `press`'s own note for why a
        // missing `code` would deliver an event that cannot fire it.
        await press('C', 'KeyC', 67, CDP_CTRL | CDP_SHIFT);
        // ONE BOUNDED LOOP FOR BOTH PATHS, exiting as soon as the sentinel is gone. The cached path
        // writes inside the keystroke, so it exits on the first read; the fallback is a round trip
        // to the gateway and back through a promise, which is what the 6 s bound is for. The frames
        // are re-read on every pass so the last read is the one returned.
        let frames = [];
        let clip = sentinel;
        for (let waited = 0; waited < 6000; waited += 150) {
          frames = JSON.parse(await cdp.eval(
            `JSON.stringify(window.__tn3270Probe.sent.slice(${sentBefore}))`));
          clip = await cdp.eval(
            "navigator.clipboard.readText().then((t) => t).catch((e) => 'REJECTED ' + String(e))");
          if (clip !== sentinel) break;
          await new Promise((r) => { setTimeout(r, 150); });
        }
        // WHAT THE PAGE ACTUALLY RECEIVED, for the diagnosis `PROBE_SOURCE`'s note explains: it
        // separates "the chord did not fire" from "the harness sent the wrong event".
        const keys = JSON.parse(await cdp.eval(
          `JSON.stringify(window.__tn3270Probe.keys.slice(${keysBefore}))`));
        // WHICH PATH RAN: a `copy` frame is `copySelection()`'s send, which only the fallback makes.
        const viaFallback = frames.some((f) => f.includes('"kind":"copy"'));
        // COPIED means the clipboard left the sentinel, by EITHER path. A frame that cleared the
        // selection under the drag leaves it untouched and sends nothing, which is what the retry
        // in `copyCells` is for -- the same narrow signal as before, measured on the product's
        // effect rather than on one path's wire traffic.
        const copied = clip !== sentinel;
        return { written, copied, clip, frames, keys, viaFallback };
      };
      /**
       * WHY A CHORD COPIED NOTHING, NAMED FROM WHAT THE PAGE DID RATHER THAN GUESSED.
       *
       * THREE SIGNATURES, and they point at different files -- the fixed-width-messages lesson,
       * remedy first. A chord that was not delivered as one event with `code:'KeyC'`, Shift and one
       * of Ctrl/Meta is the HARNESS's fault. A `{kind:clear}` frame means `keys.ts` folded the chord
       * to Clear (measured 2026-10-27). And a CORRECT chord that sent NOTHING and left the clipboard
       * alone is, since the prefetch, the cached path failing inside the keystroke --
       * `forwardCopy`'s cached branch (measured: its `preventDefault` deleted gives exactly this) or
       * `copyByChord`'s `execCommand` -- or `renderer.ts`'s arm moved below `clearSelection()`,
       * which empties the selection and sends nothing too. This message used to name `keys.ts` and
       * the arm for all three, which on the first and commonest cached-path failure blamed two
       * files that were fine.
       */
      const chordBlame = (run) => {
        const keys = Array.isArray(run.keys) ? run.keys : [];
        const chordOk = keys.length === 1 && keys[0].code === 'KeyC' && keys[0].shiftKey === true
          && (keys[0].ctrlKey === true) !== (keys[0].metaKey === true);
        const frames = Array.isArray(run.frames) ? run.frames : [];
        if (!chordOk) {
          return 'the CHORD copied nothing, and the page did not receive it as one Ctrl/Meta+Shift+'
            + 'KeyC keydown -- a HARNESS fault, not the product\'s: see `press`';
        }
        if (frames.some((f) => f.includes('"kind":"clear"'))) {
          return 'the CHORD was sent as Clear -- keys.ts does not claim Ctrl-Shift-C before the '
            + 'case-folded CTRL lookup';
        }
        if (frames.length === 0) {
          return 'a correct chord copied NOTHING and sent nothing -- check forwardCopy\'s cached '
            + 'branch (setData + preventDefault) and copyByChord\'s execCommand(\'copy\') in '
            + 'renderer.ts, then that the requestCopy arm still precedes clearSelection()';
        }
        return 'the CHORD copied nothing at all, by either path, though the page sent '
          + `${JSON.stringify(frames)}`;
      };

      /** Every `action:` line the gateway has logged since a mark, and the `copy:` lines too. */
      const logsSince = (mark) => serverOut.slice(mark).split('\n').filter((l) => l !== '');
      /**
       * Wait for a line the gateway should have printed, bounded.
       *
       * `serverOut` is filled by a `'data'` handler on a pipe from ANOTHER PROCESS, so a read
       * taken the instant after an action is sent can legitimately see nothing -- the flake the
       * keyboard phase documents and waits out for the same reason.
       *
       * DECLARED ABOVE `copyOnce`, WHICH CALLS IT, since 2026-11-03. Both are `const` arrows and so
       * in their TDZ until this line runs; `copyOnce` is only CALLED below both, so the old order
       * worked, but only by the call site's position. Now nothing depends on it.
       */
      const waitForLog = async (mark, matches, ms = 6000) => {
        for (let waited = 0; waited < ms; waited += 100) {
          if (logsSince(mark).some(matches)) break;
          await new Promise((r) => { setTimeout(r, 100); });
        }
        return logsSince(mark);
      };

      const copyOnce = async (sentinel, fromRow, fromCol, toRow, toCol, end = undefined) => {
        const mark = serverOut.length;
        const dragged = await dragCells(fromRow, fromCol, toRow, toCol, end);
        if (dragged !== '') return { problem: dragged };
        // THE PREFETCH MUST LAND FIRST, or the chord takes the fallback and the cached path is not
        // what got measured. `dragCells`' 250 ms after the release guarantees nothing about the
        // `selectionText` round trip. Bounded, and a timeout is not a failure: with the prefetch
        // HELD (webCopyFallback) the line never comes, which is that check's whole setup.
        await waitForLog(mark, (l) => l.startsWith('selection: '), 2000);
        // AND ITS ANSWER MUST BE IN THE PAGE: the log line is written just after the answer is sent,
        // so it can precede the page's decode by one inflate. One short beat covers it.
        await new Promise((r) => { setTimeout(r, 100); });
        return { problem: '', ...(await chordCopy(sentinel)) };
      };
      /**
       * `copyOnce`, RETRIED WHEN A REPAINT CLEARED THE SELECTION UNDER THE DRAG.
       *
       * ## THIS IS A REAL RACE IN THE PRODUCT AND NOT A FLAKY HARNESS, WHICH IS WHY IT IS NAMED
       *
       * `renderer.ts`'s `onFrame` handler calls `clearSelection()` on EVERY frame, deliberately: a
       * highlight over text the host has just changed would offer a copy of something the operator
       * never saw. So an inbound frame that lands between the `mouseup` and the chord wipes the
       * selection, and `copySelection()` correctly finds `anchor === null` and sends nothing --
       * nothing was selected by then.
       *
       * MEASURED 2026-10-26: that is EXACTLY what happens to the drag after the paste, every time,
       * because the gateway's `paste` arm calls `repaint()` unconditionally and that frame is in
       * flight while this harness is dragging. The first attempt returned `copied=false` with the
       * sentinel untouched; a second attempt immediately after returned the screen WITH the
       * payload on it. (That run drove `__tn3270Copy()` rather than the chord, and the race is
       * identical either way: both end at the same `copySelection()`, which is the single place
       * that reads `anchor`. Re-measured through the chord on 2026-10-27 -- still 2 attempts for
       * the post-paste drag, still 1 for the plain one.)
       *
       * RETRIED ONLY ON `copied === false` -- i.e. on THE CLIPBOARD STILL HOLDING THE SENTINEL,
       * which is the narrow signal for this one cause: a cleared selection writes nothing by
       * either path -- so a wrong clipboard is NOT retried and a genuinely broken copy still fails
       * rather than being slept over. The attempt count is reported either way. (UNTIL 2026-11-03
       * the signal was "no `copy` FRAME was sent"; the prefetched path sends none on success, so
       * that signal would have retried every correct cached copy. `chordCopy` says why.)
       *
       * A BROKEN COPY THAT WRITES NOTHING IS NOW RETRIED, which the frame signal did not do -- a
       * cost of the change, stated. MEASURED 2026-11-03 on `forwardCopy`'s cached `preventDefault`
       * deleted: 4 attempts in 27332 ms, which is per attempt the drag (~0.3 s), the `selection:`
       * wait (it lands at once), the 100 ms beat, `chordCopy`'s full 6 s clipboard wait, and the
       * 500 ms pause before the next try -- about 6.8 s, times four. It still FAILS, since no
       * attempt can make a broken path write; it just fails slower. And `webCopy` and
       * `webCopyFallback` assert `attempts === 1`, so for them a copy that heals on a retry fails
       * too; only `webPaste`, whose own paste provokes the repaint, relies on the retry.
       *
       * EACH ATTEMPT GETS A FRESH SENTINEL, and it has to: a retry that reused the last one would
       * be unable to tell a successful write from a clipboard nobody touched -- the same reason the
       * survival check below uses two.
       *
       * AN OPERATOR MEETS THIS TOO, AND IT IS NOT HARMLESS FOR THEM -- a claim that it was stood
       * here for one commit and is WITHDRAWN. It said an operator "would press Copy after the
       * screen settled, because they are selecting something they can see", which does not follow:
       * the clear fires on EVERY frame, not only on frames that touch the selected cells, and a
       * live host sends frames nobody can anticipate (an unsolicited Write from a running job, a
       * status-line update, a timed panel refresh). So the operator's sequence is drag, reach for
       * Copy, a host frame arrives, and the selection is silently gone -- with `copySelection()`
       * returning `false`, which `renderer.ts`'s `requestCopy` arm deliberately treats as not worth
       * a message. Silence, repeatedly, on a busy panel. The chord makes this WORSE rather than
       * better for the operator, which is worth naming: the gesture is now reachable, so they will
       * actually meet it.
       *
       * THE RACE IS PRE-EXISTING AND NOT THIS FEATURE'S: the `clearSelection()` on every frame has
       * been there since `07104cb`, 2026-10-05, and the Electron GUI has it identically. So it is
       * not fixed or narrowed here -- that is a design question about the clear POLICY, not about
       * this harness.
       *
       * THIS IS THE WRONG PLACE FOR THAT NOTE AND IT IS DELIBERATELY NOT THE ONLY PLACE. Nobody
       * reading `renderer.ts`'s selection policy will look in a web harness's retry helper, so the
       * operator-facing half belongs beside the clear itself and in `docs/live-testing.md`. RAISED
       * with the task rather than written here, so it lands as one decision instead of a comment
       * that only this file's readers ever see.
       */
      const copyCells = async (fromRow, fromCol, toRow, toCol, end = undefined) => {
        const started = Date.now();
        let last = { problem: 'never attempted' };
        for (let attempt = 1; attempt <= 4; attempt += 1) {
          last = await copyOnce(`${SENTINEL}-try${attempt}`, fromRow, fromCol, toRow, toCol, end);
          last.attempts = attempt;
          last.sentinel = `${SENTINEL}-try${attempt}`;
          // WALL TIME OVER EVERY ATTEMPT, so the retry's cost is a measured number in the failure
          // message rather than an estimate in a comment.
          last.ms = Date.now() - started;
          if (last.problem !== '' || last.copied === true) return last;
          // A frame cleared it. Let the next one arrive before trying again.
          await new Promise((r) => { setTimeout(r, 500); });
        }
        return last;
      };


      // ===== webCopy ===========================================================================
      //
      // THE EXACT TEXT, NOT MERELY THAT SOMETHING WAS COPIED, which is the correction `select.mjs`
      // records against its own plan: a non-empty clipboard passes against an off-by-one
      // rectangle, a transposed row/column or text taken from the wrong row entirely. The fixture
      // is a REPLAY, so the screen is fixed and the strings can be spelled out -- row 0 is
      // `" MENU"` and row 1 is `" OPTION ===>"`, with the trailing blanks trimmed PER LINE, which
      // is `extractText`'s rule and is what makes a copied column paste usefully.
      //
      // THE TWO-ROW RECTANGLE DELIBERATELY, for `select.mjs`'s reason: only a multi-row case
      // proves the rectangle is normalized and joined in the right order, and it is the case where
      // a row/column transposition stops being invisible.
      const COPY_WANT = ' MENU\n OPTION ===>';
      const secure = await cdp.eval('window.isSecureContext');
      const clipApi = await cdp.eval('typeof navigator.clipboard');
      const copyMark = serverOut.length;
      const copyRun = await copyCells(0, 0, 1, 11);
      const copyLogs = copyRun.problem === ''
        ? await waitForLog(copyMark, (l) => l.startsWith('selection: '))
        : [];
      // THE GATEWAY'S WITNESS IS NOW THE PREFETCH LINE, logged at DRAG END, 2026-11-03. It is the
      // gateway's own account of what `extractText` produced from its OWN screen for the rect the
      // drag asked about, and UNGATED in production because it carries a COUNT and never the text.
      // The `action: {"kind":"copy"...}` and `copy:` lines this used to require are GONE on a
      // correct run: the cached copy never reaches the gateway, which is the feature. Those lines
      // are `webCopyFallback`'s witnesses now.
      const copyChars = copyLogs.find((l) => l.startsWith('selection: '));
      /*
        ===== AND THE SELECTION SURVIVED, PROVED BY COPYING A SECOND TIME WITHOUT RE-DRAGGING =====

        THIS IS THE ONLY END-TO-END WITNESS FOR `renderer.ts`'s `clearSelection()` EXEMPTION, and
        no unit test in this repo can reach it: `renderer.ts` touches `window` at module load, so
        nothing imports it, and `renderer-imports.test.ts` can only pin the ORDER OF TWO LINES in
        the built text. That test would still pass on an emit whose arm ran first and whose
        `copySelection` had been broken some other way; this presses the real chord twice and reads
        the real clipboard both times.

        WHAT THE SECOND PRESS DISTINGUISHES, SPELLED OUT BECAUSE THE NAIVE VERSION PROVES NOTHING
        AND BECAUSE THIS TASK'S PLAN GOT IT WRONG. The plan justified this assertion as the witness
        for the Task 3 arm being below `clearSelection()`. IT IS NOT: with the arm below the clear,
        the first press already copies an empty rect, so the FIRST assertion fails and this one is
        moot. (Agreed and withdrawn by the plan's author, 2026-10-27.) The case this one actually
        exists for is subtler -- anything that clears the selection AS A SIDE EFFECT OF A
        SUCCESSFUL COPY. `copySelection()` promises not to ("an operator who copies twice gets the
        same text twice", its own docstring), and the GUI's menu route depends on the same promise.
        A clear added there -- or an arm rewritten to `copySelection(); clearSelection();` --
        leaves press one entirely green and press two sending nothing at all.

        MEASURED, NOT ARGUED: the arm as `copySelection(); clearSelection(); return;` scored 12/13
        here, failing ONLY the survival clause, with the right text on the clipboard and both
        gateway lines present for the first press. **ALL 2614 UNIT TESTS IN 110 FILES PASSED ON IT**
        -- `canvas/test/renderer-imports.test.ts`'s ordering pin INCLUDED, because that test asserts
        `clearSelection()` appears after the arm and in this mutant it does, twice. So these two
        presses WERE the only thing in the repository that could see this defect class. THAT ARM IS
        GONE: since 2026-11-03 it reads `copyByChord(); return;`, and both presses here are served
        from the cache, so neither calls `copySelection()`. What these two now see is a clear after
        a CACHED copy (the arm as `copyByChord(); clearSelection();` fails here, measured, 14/15).
        A clear inside `copySelection()` itself is `webCopyFallback`'s second press's to catch.

        A FRESH SENTINEL BETWEEN THE TWO IS WHAT MAKES IT AN ASSERTION. With one sentinel, a second
        copy that did nothing would leave the first copy's text on the clipboard and read as a
        success -- the "unchanged clipboard is indistinguishable from a successful write" trap this
        file already uses a sentinel for once. So `chordCopy` takes the sentinel as a parameter and
        this call passes a different one.

        NO SECOND DRAG, deliberately, and it is the entire point: re-dragging would build a NEW
        selection and prove only that a second copy works, which is not the question.

        NOT RETRIED, unlike the first copy. The repaint race `copyCells` documents would make a
        retry here ambiguous -- "nothing written" would mean either a cleared-by-us selection (the
        defect) or a cleared-by-a-host-frame one (the race), and a retry cannot tell them apart
        because a retry CANNOT re-drag. The first copy's own retry loop is what absorbs the race:
        this runs immediately after a copy that just succeeded, with no `repaint()` provoked in
        between (the cached copy never reaches the gateway at all, and neither `main.ts`'s
        `selection` nor its `copy` arm repaints), so a frame in that window would have to be unsolicited -- which a REPLAY session
        never sends, having no host. If this ever flakes on a live fixture, the fix is to assert the
        pair atomically, not to retry.
      */
      const againMark = serverOut.length;
      /*
        `written: ''` IN THE NOT-ATTEMPTED CASE, AND THAT FIELD IS NOT COSMETIC -- MEASURED.

        When the FIRST copy never wrote the clipboard there is nothing to re-press against, so the
        second press is skipped and a synthetic result stands in. Its first draft omitted `written`,
        and the `renderer.ts  { return; }` mutant below printed
        `the HARNESS could not put its SECOND sentinel on the clipboard ...: undefined` -- a FALSE
        ACCUSATION AGAINST THE HARNESS on a run whose real cause (no copy frame at all) was named
        correctly two clauses earlier. Exactly the misdirection the split clause was added to
        prevent, reintroduced by the fallback that was supposed to be inert. `''` says "the sentinel
        step did not fail", which is true: it never ran.
      */
      const copyAgain = copyRun.copied === true
        ? await chordCopy(`${SENTINEL}-second`)
        : {
          copied: false, written: '', clip: '(the first copy never happened)', frames: [], keys: [],
        };
      // NO GATEWAY LINE IS WAITED FOR: the second press is cached too, so it sends nothing and the
      // gateway logs nothing. What it DID log is still read, for the failure message -- a `copy:`
      // line here means the second press took the fallback, which a clause below names.
      const againLogs = logsSince(againMark);
      /*
        AND THE SENTINEL WRITE ITSELF IS ASSERTED, which was a gap in the first draft of this check.

        `chordCopy` returns `written` -- `''` or the rejection string from
        `navigator.clipboard.writeText`. Not asserting it would hand the survival check a FALSE PASS
        in the one case the sentinel exists to rule out: if writing `...-second` failed, the
        clipboard would still hold the FIRST copy's text, `clip === COPY_WANT` would be true, and a
        second press that did absolutely nothing would read as a success. The sentinel only
        discriminates if it actually landed. Asserted for BOTH presses, since the first one's
        sentinel has the same job.

        PROVED BY A CONTROL RUN RATHER THAN BY READING IT, 2026-10-27, because a guard nobody has
        seen fail is a guard nobody has tested: the second sentinel's write was replaced with
        `Promise.resolve('CONTROL: refused')`, which does not touch the clipboard. `webCopy` failed
        at 12/13 -- AND ITS FIRST DRAFT BLAMED THE PRODUCT, reporting only
        `the SELECTION DID NOT SURVIVE`. That is why the clause list below names the HARNESS fault
        first and says the survival clause is MEASURELESS rather than failed; re-measured after the
        split, the same control reports the harness's fault first. Control reverted.
      */
      const secondSentinelLanded = copyAgain.written === '';
      // `againChars` -- the gateway's `copy:` line for the second press -- WAS A TERM HERE UNTIL
      // 2026-11-03 and is deleted: the cached second press logs nothing. `copyAgain.clip` over a
      // fresh sentinel is the witness, which it always was; the line only corroborated it.
      const survived = copyAgain.copied === true
        && secondSentinelLanded
        && copyAgain.clip === COPY_WANT;
      // AND `writeClipboard` MUST HAVE WARNED ABOUT NOTHING. Its two failure routes -- no API, and
      // a browser that refused -- are reported only through the injected `warn`, which `bridge.ts`
      // wires to `console.warn`. A clipboard holding the right text while that function complained
      // would mean something other than the route under test put it there. READ AFTER BOTH COPIES,
      // so a second press that warned cannot slip past.
      const copyWarnings = JSON.parse(await clipWarns());
      /*
        WHICH CLAUSE FAILED, NAMED -- the correction `webPaste` below records against its own first
        draft, applied here before it can cost anyone the same wrong diagnosis. This conjunction is
        now a conjunction of several independent things over TWO presses of a chord -- NOT COUNTED
        HERE ON PURPOSE, since a count in prose is the thing that goes stale when a clause is added
        (it went stale once inside this very commit). The list below is its own inventory.

        AND "the clipboard reads X" IS A MEASURED VALUE RATHER THAN A DIAGNOSIS: with the keys.ts
        branch moved after the `CTRL` lookup the clipboard reads the SENTINEL and the gateway logs
        `{"kind":"clear"}`, which names neither the chord nor the fold unless something says so.
      */
      const dragFailed = copyRun.problem !== undefined && copyRun.problem !== '';
      // THE DRAG'S OWN FAILURE SHORT-CIRCUITS THE REST, rather than being listed alongside the
      // consequences of it. A covered screen leaves `copied` undefined and the clipboard holding
      // the sentinel, so every clause below would fire and the reader would have to work out which
      // one was the cause -- the fixed-width/summary-line family again.
      const copyWhy = dragFailed ? [copyRun.problem] : [
        secure === true && clipApi === 'object' ? ''
          : 'this page has NO clipboard API, so nothing below could have worked',
        copyRun.written === '' ? ''
          : 'the HARNESS could not even put its sentinel on the clipboard, so nothing below '
            + `discriminates anything: ${String(copyRun.written)}`,
        copyRun.copied === true ? '' : chordBlame(copyRun),
        // ONE ATTEMPT, NOT "EVENTUALLY": a REPLAY session sends no unsolicited frame and nothing
        // before this copy provokes a repaint, so the race `copyCells` retries for cannot happen
        // here. A copy that needed a second drag is a defect that healed itself on a retry.
        copyRun.copied !== true || copyRun.attempts === 1 ? ''
          : `the copy needed ${copyRun.attempts} drag attempts where a replay needs exactly one, `
            + 'so something cleared the selection or the cache with no host frame to blame',
        // THE GATEWAY'S SIDE OF "NO FALLBACK", beside the probe's frame log: a `copy:` line here
        // means a `{kind:copy}` reached the gateway, whatever the page's send log says.
        !logsSince(copyMark).some((l) => l.startsWith('copy: ')) ? ''
          : 'the gateway logged a copy: line, so a copy reached it by the ASYNC FALLBACK',
        copyChars === `selection: sent ${COPY_WANT.length} chars to the browser` ? ''
          : 'the gateway did not log the selection prefetch for the drag',
        copyRun.viaFallback !== true && copyAgain.viaFallback !== true ? ''
          : 'a copy took the ASYNC FALLBACK, so the prefetched text was not used -- check '
            + 'renderer.ts prefetchSelection and copyByChord',
        copyRun.clip === COPY_WANT ? '' : 'the clipboard does NOT hold the selected text',
        // THE HARNESS'S OWN FAULT FIRST, AND NAMED AS SUCH -- MEASURED, not foreseen. A control run
        // that made the SECOND sentinel write fail reported only `the SELECTION DID NOT SURVIVE`,
        // blaming the product for a broken harness. The survival clause cannot mean anything if
        // the sentinel it discriminates with never landed, so this clause precedes it and says
        // whose fault it is.
        secondSentinelLanded ? ''
          : 'the HARNESS could not put its SECOND sentinel on the clipboard, so the survival '
            + `clause below is meaningless rather than failed: ${String(copyAgain.written)}`,
        survived && secondSentinelLanded ? ''
          : 'the SELECTION DID NOT SURVIVE the first copy: a second chord over a '
            + 'fresh sentinel did not copy the same text again',
        copyWarnings.length === 0 ? '' : 'writeClipboard complained',
      ].filter((s) => s !== '');
      const copyOk = copyWhy.length === 0;
      if (copyOk) {
        ok(check('webCopy'),
          'a REAL Ctrl+Shift+C (nothing synthesized, no page global called) over a real drag of '
          + `cells (0,0)-(1,11) put ${JSON.stringify(copyRun.clip)} on the REAL OS clipboard, over `
          + `${JSON.stringify(copyRun.sentinel)} FROM THE PREFETCH, with no copy frame sent; the `
          + `gateway logged ${JSON.stringify(copyChars)} at drag end. THE SELECTION SURVIVED: a `
          + `second Ctrl+Shift+C with NO new drag, over ${JSON.stringify(`${SENTINEL}-second`)}, `
          + `copied the same text again, cached too. isSecureContext=${secure}, `
          + `navigator.clipboard=${clipApi}, writeClipboard warned about nothing `
          + `(${copyRun.attempts} drag attempt(s))`);
      } else {
        no(check('webCopy'), `the browser's copy path is broken: ${copyWhy.join('; ')}`,
          dragFailed ? `${copyRun.problem}; ${extent}`
            : `after ${copyRun.attempts} attempt(s) and ${copyRun.ms} ms the chord sent `
              + `${JSON.stringify(copyRun.frames)} (want NO {"kind":"copy"...} frame: that is the `
              + `fallback) and the page's `
              + `keydown listener saw ${JSON.stringify(copyRun.keys)} (want one event with `
              + 'code:"KeyC", shiftKey:true and exactly one of ctrlKey/metaKey -- anything else '
              + 'here is a HARNESS fault, not the product\'s); the clipboard reads '
              + `${JSON.stringify(copyRun.clip)} (want ${JSON.stringify(COPY_WANT)}; `
              + `${JSON.stringify(copyRun.sentinel)} means it was never written), the gateway `
              + `logged ${JSON.stringify(copyLogs)} (want "selection: sent ${COPY_WANT.length} `
              + 'chars to the browser" and no copy: line). THE SECOND COPY sent '
              + `${JSON.stringify(copyAgain.frames)}, left the clipboard reading `
              + `${JSON.stringify(copyAgain.clip)} and the gateway logged `
              + `${JSON.stringify(againLogs)}. isSecureContext=${secure}, `
              + `navigator.clipboard=${clipApi}; writeClipboard warned `
              + `${await clipWarns()}; ${extent}`);
      }

      // ===== webCopyFallback ==================================================================
      //
      // THE ASYNC PATH, WHICH THE CACHED ONE NOW HIDES. Every copy above was served from the
      // prefetch, so `copySelection` -> `copy` -> `copyText` -> `writeClipboard` ran nowhere. This
      // holds the page's `selection` frame so the cache stays empty, then copies a DIFFERENT
      // rectangle (row 0 only) so nothing cached from webCopy could answer for it.
      //
      // HERE, BEFORE webNativeCopy, though the order is NOT load-bearing: webNativeCopy's Ctrl+C
      // does not change a REPLAYED screen (its Clear goes to `reconnectInstead`; see the table
      // entry). What IS true is that this REPLACES webCopy's selection, so webNativeCopy re-drags.
      //
      // AND A SECOND PRESS, NO RE-DRAG, OVER A FRESH SENTINEL -- `webCopy`'s survival pair, here on
      // the path that calls `copySelection()`. Since the prefetch, `webCopy`'s two presses are both
      // cached and never reach that function, so a `clearSelection()` added after its send was
      // MEASURED to leave the whole file green (15/15). The cache is still empty for this press:
      // the held prefetch was never answered, and the hold stays on across both presses.
      //
      // THE HOLD IS RELEASED IN A `finally`, so a throw in either press cannot leave every later
      // drag unprefetched and every later check measuring the wrong path.
      const fbMark = serverOut.length;
      let fbRun;
      let fbAgain;
      let fbAgainLogs = [];
      await cdp.eval('window.__tn3270Probe.holdSelection = true;');
      try {
        fbRun = await copyCells(0, 0, 0, 11);
        if (fbRun.problem === '') {
          await waitForLog(fbMark, (l) => l.startsWith('copy: '));
        }
        const fbAgainMark = serverOut.length;
        fbAgain = fbRun.copied === true
          ? await chordCopy(`${SENTINEL}-fallback-second`)
          : { copied: false, written: '', clip: '(the first copy never happened)', frames: [],
            keys: [], viaFallback: false };
        if (fbRun.copied === true) {
          fbAgainLogs = await waitForLog(fbAgainMark, (l) => l.startsWith('copy: '));
        }
      } finally {
        await cdp.eval('window.__tn3270Probe.holdSelection = false;');
      }
      const fbLogs = logsSince(fbMark);
      const fbCopyLines = fbLogs.filter((l) => l.startsWith('copy: '));
      // ROW 0 OF COPY_WANT, which is the fixture's own text: cells (0,0)-(0,11) are " MENU" and
      // seven blanks, and `extractText` trims trailing blanks per line.
      const FB_WANT = ' MENU';
      // THE HOLD IS ONLY A SETUP IF IT HELD, so its own clause comes first: a `selection:` line in
      // this window means the cache may have been filled after all, and every clause after it would
      // be measuring the wrong path. `frames` still records the held frame, since the probe logs a
      // send before deciding to drop it -- so the gateway's log is the witness, not the probe's.
      const fbLeaked = logsSince(fbMark).some((l) => l.startsWith('selection: '));
      const fbWhy = fbRun.problem !== '' ? [fbRun.problem] : [
        fbLeaked ? 'the HELD prefetch reached the gateway anyway, so the cache may not have been '
          + 'empty and this proves nothing -- a HARNESS fault: check PROBE_SOURCE\'s holdSelection' : '',
        fbRun.written === '' ? ''
          : `the HARNESS could not put its sentinel on the clipboard: ${String(fbRun.written)}`,
        fbRun.viaFallback === true ? ''
          : 'no {kind:copy} frame was sent, so the fallback did not run -- check renderer.ts '
            + 'copyByChord still ends in copySelection()',
        fbCopyLines.length >= 1 && fbCopyLines[0] === `copy: sent ${FB_WANT.length} chars to the browser` ? ''
          : 'the gateway did not log the fallback copy',
        fbRun.copied !== true || fbRun.attempts === 1 ? ''
          : `the copy needed ${fbRun.attempts} drag attempts where a replay needs exactly one`,
        // THE REMEDY ONLY WHEN IT FOLLOWS: measured on `copyByChord` without its fallback, an
        // unconditional "with a copy frame sent" here contradicted the clause two lines up.
        fbRun.clip === FB_WANT ? '' : 'the clipboard does NOT hold the selected text'
          + (fbRun.viaFallback === true
            ? ' -- a copy frame WAS sent, so suspect bridge.ts onCopyText or writeClipboard' : ''),
        // THE SECOND PRESS. Its sentinel first, for `webCopy`'s reason: a sentinel that never
        // landed would leave the first copy's text in place and pass a press that did nothing.
        fbAgain.written === '' ? ''
          : 'the HARNESS could not put its SECOND sentinel on the clipboard, so the survival '
            + `clause below is meaningless rather than failed: ${String(fbAgain.written)}`,
        fbAgain.viaFallback === true && fbAgain.clip === FB_WANT
          && fbAgainLogs.some((l) => l === `copy: sent ${FB_WANT.length} chars to the browser`)
          ? '' : 'the SELECTION DID NOT SURVIVE a fallback copy: a second chord, no re-drag, did '
            + 'not send a copy frame, log a second copy: line and copy the same text -- check '
            + 'copySelection() in renderer.ts does not clear the selection',
      ].filter((w) => w !== '');
      if (fbWhy.length === 0) {
        ok(check('webCopyFallback'), 'with the prefetch held, Ctrl+Shift+C sent a copy frame, the '
          + `gateway logged copy: sent ${FB_WANT.length} chars, and the clipboard reads `
          + `${JSON.stringify(fbRun.clip)} over ${JSON.stringify(fbRun.sentinel)} `
          + `(${fbRun.attempts} drag attempt(s)). THE SELECTION SURVIVED IT: a second chord with no `
          + `re-drag sent a copy frame again, the gateway logged ${JSON.stringify(fbAgainLogs.find((l) => l.startsWith('copy: ')))}, `
          + `and the clipboard read ${JSON.stringify(fbAgain.clip)} over `
          + `${JSON.stringify(`${SENTINEL}-fallback-second`)}`);
      } else {
        no(check('webCopyFallback'), `the async copy fallback is broken: ${fbWhy.join('; ')}`,
          fbRun.problem !== '' ? `${fbRun.problem}; ${extent}`
            : `after ${fbRun.attempts} attempt(s) the page sent ${JSON.stringify(fbRun.frames)}, `
              + `the clipboard reads ${JSON.stringify(fbRun.clip)} (want ${JSON.stringify(FB_WANT)}; `
              + `${JSON.stringify(fbRun.sentinel)} means it was never written) after `
              + `${fbRun.ms} ms, the gateway logged ${JSON.stringify(fbLogs)}; THE SECOND PRESS `
              + `sent ${JSON.stringify(fbAgain.frames)} and left the clipboard reading `
              + `${JSON.stringify(fbAgain.clip)}; writeClipboard warned ${await clipWarns()}; `
              + `${extent}`);
      }

      // THE STATUS-LINE NOTICE'S WITNESSES, shared by webCopyRetry and the webCut* checks below.
      const noticePixels = async () => JSON.parse(await cdp.eval(NOTICE_PIXELS_JS));
      /** The share of pure-white pixels over cells (r0,c0)-(r1,c1): the selection's inverse video. */
      const whiteShare = async (r0, c0, r1, c1) => cdp.eval(`(() => {
        const at = window.__tn3270CellCenter;
        const a = at(${r0}, ${c0}), b = at(${r1}, ${c1}), n = at(${r0}, ${c0 + 1}), m = at(${r0 + 1}, ${c0});
        if (a === null || b === null || n === null || m === null) return -1;
        const hw = (n.x - a.x) / 2, hh = (m.y - a.y) / 2;
        const x0 = Math.ceil(a.x - hw), y0 = Math.ceil(a.y - hh);
        const w = Math.floor(b.x + hw) - x0, h = Math.floor(b.y + hh) - y0;
        const d = document.querySelector('#screen').getContext('2d').getImageData(x0, y0, w, h).data;
        let white = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] === 255 && d[i + 1] === 255 && d[i + 2] === 255) white += 1;
        return white / (w * h);
      })()`);
      const screenPixels = async () => JSON.parse(await cdp.eval(SCREEN_PIXELS_JS));

      // ===== webCopyRetry ======================================================================
      //
      // THE DOCUMENTED REMEDY, DRIVEN: press copy before the prefetch has answered, see it fail,
      // press AGAIN on the SAME selection once it has, and get the text. 2026-11-03. Until then the
      // failure went to `onError`, whose `clearSelection()` also invalidated the cache, so the
      // second press found no selection and did nothing.
      //
      // ONE DRAG FOR BOTH PRESSES, AND THAT IS THE WHOLE POINT: the operator's complaint is that
      // pressing again must work WITHOUT re-dragging. So the prefetch cannot be dropped (the page
      // sends `selection` once, at mouseup, and never again) and cannot be re-provoked by a drag.
      // It is STASHED instead -- `PROBE_SOURCE`'s `stashSelection` keeps the outbound frame -- and
      // SENT LATE by `releaseSelection()`: the gateway then answers the same seq, the page's own
      // waiter resolves, and the cache fills for the rectangle still selected. On the old route the
      // first notice had already bumped the cache's generation, so that late answer is discarded.
      //
      // THE FIRST WRITE FAILS DETERMINISTICALLY: `navigator.clipboard.writeText` is replaced, AFTER
      // the harness's sentinel is written, by a function that rejects ONCE with `NotAllowedError`
      // and restores the real one on that call -- the refusal Firefox gives an Edit > Copy made
      // before the prefetch lands. A secure `localhost` page has the API, so this is how the LAN
      // failure is reached here; `browser-lan-copy` covers the real plain-`http` page.
      //
      // THE NOTICE IS WITNESSED ON THE CANVAS, NOT THE CONSOLE, since 2026-12-28 a STATUS-LINE
      // NOTICE: the page's `__tn3270Notice()` and the notice's amber on the OIA row
      // (`NOTICE_PIXELS_JS`), and the SCREEN region's pixels (`SCREEN_PIXELS_JS`) hashing as they
      // did before the press -- the screen and the selection's highlight still drawn under it, where
      // the full-screen message it replaced blacked the canvas out in red.
      const RETRY_WANT = COPY_WANT;
      const retrySentinel1 = `${SENTINEL}-retry-first`;
      const retrySentinel2 = `${SENTINEL}-retry-second`;
      const retryMark = serverOut.length;
      let retry = { problem: '' };
      try {
        await cdp.eval('window.__tn3270Probe.stashSelection = true; window.__tn3270Probe.stashed = [];');
        const dragged = await dragCells(0, 0, 1, 11);
        if (dragged !== '') {
          retry = { problem: dragged };
        } else {
          const written = await cdp.eval(`navigator.clipboard.writeText(${JSON.stringify(retrySentinel1)})
            .then(() => '').catch((e) => String(e))`);
          await cdp.eval(`(() => {
            const clip = navigator.clipboard;
            const realWrite = clip.writeText.bind(clip);
            window.__tn3270RealWriteText = realWrite;
            clip.writeText = () => {
              clip.writeText = realWrite;
              return Promise.reject(new DOMException('refused once by the harness', 'NotAllowedError'));
            };
          })()`);
          const screenBefore = await screenPixels();
          const whiteBefore = await whiteShare(0, 0, 1, 11);
          const warnsBefore = await cdp.eval('window.__tn3270Probe.warns.length');
          const sentBefore = await cdp.eval('window.__tn3270Probe.sent.length');
          await press('C', 'KeyC', 67, CDP_CTRL | CDP_SHIFT);
          let failed = await noticePixels();
          for (let waited = 0; waited < 6000; waited += 150) {
            if (typeof failed.notice === 'string' && failed.notice.startsWith('copy failed')) break;
            await new Promise((r) => { setTimeout(r, 150); });
            failed = await noticePixels();
          }
          // Read AFTER the notice is up: one more paint has run by then, the notice's own.
          const screenUp = await screenPixels();
          const whileUp = await whiteShare(0, 0, 1, 11);
          const rectUp = JSON.parse(await cdp.eval('JSON.stringify(window.__tn3270SelectedRect())'));
          const firstFrames = JSON.parse(await cdp.eval(
            `JSON.stringify(window.__tn3270Probe.sent.slice(${sentBefore}))`));
          const firstWarns = JSON.parse(await cdp.eval(
            `JSON.stringify(window.__tn3270Probe.warns.slice(${warnsBefore}))`));
          const firstClip = await cdp.eval(
            "navigator.clipboard.readText().then((t) => t).catch((e) => 'REJECTED ' + String(e))");
          const stubSpent = await cdp.eval(
            'navigator.clipboard.writeText === window.__tn3270RealWriteText');
          // THE PREFETCH ANSWERS NOW, for the rectangle still selected.
          const releaseMark = serverOut.length;
          const released = await cdp.eval('window.__tn3270Probe.releaseSelection()');
          const releaseLogs = await waitForLog(releaseMark, (l) => l.startsWith('selection: '), 3000);
          await new Promise((r) => { setTimeout(r, 150); });
          const beforeSecond = await noticePixels();
          const secondMark = serverOut.length;
          const second = await chordCopy(retrySentinel2);
          await new Promise((r) => { setTimeout(r, 300); });
          const secondCopyLines = logsSince(secondMark).filter((l) => l.startsWith('copy: '));
          const afterSecond = await noticePixels();
          retry = {
            problem: '', written, screenBefore, whiteBefore, failed, screenUp, whileUp, rectUp,
            firstFrames, firstWarns, firstClip, stubSpent, released, releaseLogs, beforeSecond, second,
            secondCopyLines, afterSecond,
          };
        }
      } finally {
        // EVERY HOLD AND STUB UNDONE whatever happened, so no later check runs on a doctored page.
        await cdp.eval(`(() => {
          const H = window.__tn3270Probe;
          if (H.stashSelection || H.stashed.length > 0) H.releaseSelection();
          if (window.__tn3270RealWriteText !== undefined) {
            navigator.clipboard.writeText = window.__tn3270RealWriteText;
          }
        })()`);
      }
      const retryLogs = logsSince(retryMark);
      const retryFailedText = retry.problem === '' && typeof retry.failed.notice === 'string'
        && retry.failed.notice.startsWith('copy failed') ? retry.failed.notice : undefined;
      const retryWhy = retry.problem !== '' ? [retry.problem] : [
        retry.written === '' ? ''
          : `the HARNESS could not put its first sentinel on the clipboard: ${String(retry.written)}`,
        retry.firstFrames.some((f) => f.includes('"kind":"copy"')) ? ''
          : 'the first press sent no {kind:copy} frame, so it did not take the async path this '
            + 'check needs -- was the prefetch stashed? (PROBE_SOURCE stashSelection)',
        retry.stubSpent === true ? ''
          : 'the harness\'s one-shot refusing writeText was never called, so the async write did not '
            + 'run and nothing was refused -- check bridge.ts onCopyText',
        retryFailedText !== undefined ? ''
          : `the refused copy put no "copy failed" notice on the status line (__tn3270Notice() is `
            + `${JSON.stringify(retry.failed.notice)}) -- check bridgecore.ts routes onCopyText's report to onNotice`,
        retryFailedText === undefined || (retry.failed.oia > 0 && retry.failed.above === 0) ? ''
          : `the "copy failed" notice is not drawn on the OIA row (${retry.failed.oia} amber pixels there, `
            + `${retry.failed.above} on the screen)`,
        retry.screenUp.problem === undefined && retry.screenUp.red === 0 && retry.screenUp.nonBlack > 0
          && retry.screenUp.hash === retry.screenBefore.hash ? ''
          : `THE SCREEN IS NOT STILL DRAWN under the notice: its pixels hash ${retry.screenUp.hash} `
            + `(${retry.screenBefore.hash} before the press), ${retry.screenUp.nonBlack} not black `
            + `(${retry.screenBefore.nonBlack} before), ${retry.screenUp.red} in the error painter's red `
            + '-- red means renderer.ts painted the copy report with paintMessage again; none, that the '
            + 'screen under it changed (the selection lost?)',
        retry.rectUp !== null && retry.whileUp > 0.3 ? ''
          : `the selection is not still drawn under the notice (rect ${JSON.stringify(retry.rectUp)}, `
            + `${retry.whileUp} of its cells' pixels white, ${retry.whiteBefore} before)`,
        retry.firstClip === retrySentinel1 ? ''
          : `the refused copy changed the clipboard anyway, to ${JSON.stringify(retry.firstClip)}`,
        retry.released === 1 && retry.releaseLogs.some((l) => l.startsWith('selection: ')) ? ''
          : `the stashed prefetch was not answered (released ${retry.released} frame(s)) -- a `
            + 'HARNESS fault, or the mouseup no longer prefetches',
        retryFailedText === undefined || retry.beforeSecond.notice === retryFailedText ? ''
          : `the notice was gone BEFORE the second press (${JSON.stringify(retry.beforeSecond)}), so its `
            + 'removal proves nothing',
        retry.second.written === '' ? ''
          : `the HARNESS could not put its second sentinel on the clipboard: ${String(retry.second.written)}`,
        retry.second.clip === RETRY_WANT && retry.second.viaFallback === false
          && retry.secondCopyLines.length === 0 ? ''
          : 'THE SECOND PRESS, NO RE-DRAG, DID NOT COPY FROM THE CACHE: the clipboard reads '
            + `${JSON.stringify(retry.second.clip)} (want ${JSON.stringify(RETRY_WANT)}), the page sent `
            + `${JSON.stringify(retry.second.frames)} -- check that the copy report keeps the selection `
            + '(bridgecore.ts routes it to onNotice, not onError; renderer.ts showNotice clears nothing)',
        // ONLY WHEN THE SECOND COPY WORKED: otherwise the clause above is the diagnosis, and a
        // notice still up is its consequence rather than a second defect.
        (retry.afterSecond.notice === null && retry.afterSecond.oia === 0) || retry.second.clip !== RETRY_WANT ? ''
          : `the second copy worked but the notice is STILL UP (${JSON.stringify(retry.afterSecond)}) -- `
            + 'check renderer.ts dismisses it on the keystroke',
      ].filter((w) => w !== '');
      if (retryWhy.length === 0) {
        ok(check('webCopyRetry'), 'with the prefetch stashed, the first Ctrl+Shift+C took the async '
          + `path, its refused write put ${JSON.stringify(retryFailedText)} on the status line `
          + `(${retry.failed.oia} amber pixels on the OIA row, none above), the screen's pixels `
          + `unchanged under it (hash ${retry.screenUp.hash}, ${retry.screenUp.nonBlack} not black) and the `
          + `selection still drawn (${retry.whileUp.toFixed(2)} of its pixels white), and the clipboard kept its `
          + 'sentinel; once the SAME prefetch frame was released and answered '
          + `(${JSON.stringify(retry.releaseLogs.find((l) => l.startsWith('selection: ')))}), a `
          + 'second press with NO re-drag copied from the cache -- no copy frame -- putting '
          + `${JSON.stringify(retry.second.clip)} on the clipboard over ${JSON.stringify(retrySentinel2)}, `
          + `and the notice was gone (null, ${retry.afterSecond.oia} amber pixels)`);
      } else {
        no(check('webCopyRetry'), `a copy after a failed copy is broken: ${retryWhy.join('; ')}`,
          `the gateway logged ${JSON.stringify(retryLogs)}; the page warned `
          + `${JSON.stringify(retry.firstWarns ?? [])}; ${extent}`);
      }

      // ===== webSingleCell =====================================================================
      //
      // ONE CELL, PRESSED AND RELEASED IN IT, WITH A 5 PX MOVE BETWEEN: a drag by the renderer's
      // rule (4 px), though anchor and focus are the same cell. Cell (0,1) is the fixture's "M" --
      // `synthetic-ispf-like.trace` puts a field attribute at address 0 and " MENU" from there, and
      // `fixtures/screens/synthetic-ispf-like.txt` shows row 0 as " MENU". 5 px DOWN stays inside
      // the cell: the press is at its center and a cell is 14 px tall at scale 1 (the BDF's
      // `FONTBOUNDINGBOX 9 14`), and taller at any larger scale.
      //
      // BEFORE webNativeCopy, AND HERE THE POSITION IS LOAD-BEARING -- MEASURED. Placed after it,
      // this needed 2 drag attempts: webNativeCopy ends on a plain Ctrl+C, i.e. Clear, and the
      // gateway's action handler repaints UNCONDITIONALLY after `applyAction`, so that frame lands
      // during the next drag and `onFrame`'s `clearSelection()` drops it -- `copyCells`' documented
      // race, provoked by the previous check. Nothing between webCopyRetry and here repaints.
      //
      // Through `copyCells`, so it is the same drag, prefetch wait and real chord `webCopy` uses,
      // and it must take the CACHED path: the prefetch for a one-cell drag is the half that the old
      // `isEmptyRect` gate refused first.
      const SINGLE_WANT = 'M';
      const singleMark = serverOut.length;
      const singleRun = await copyCells(0, 1, 0, 1, { dx: 0, dy: 5 });
      const singleLogs = logsSince(singleMark);
      const singlePrefetch = singleLogs.find((l) => l.startsWith('selection: '));
      const singleWhy = singleRun.problem !== '' ? [singleRun.problem] : [
        singleRun.written === '' ? ''
          : `the HARNESS could not put its sentinel on the clipboard: ${String(singleRun.written)}`,
        singlePrefetch === `selection: sent ${SINGLE_WANT.length} chars to the browser` ? ''
          : 'the gateway did not log a one-character prefetch, so the drag was not taken as a '
            + 'selection -- check renderer.ts selectedRect() and the mousemove threshold',
        singleRun.clip === SINGLE_WANT ? '' : 'the clipboard does NOT hold the one selected character',
        singleRun.viaFallback !== true ? ''
          : 'the copy took the ASYNC FALLBACK, so the prefetched text was not used',
        singleRun.copied !== true || singleRun.attempts === 1 ? ''
          : `the copy needed ${singleRun.attempts} drag attempts where a replay needs exactly one`,
      ].filter((w) => w !== '');
      if (singleWhy.length === 0) {
        ok(check('webSingleCell'), 'a press and release on cell (0,1) with a 5 px move inside it '
          + `put ${JSON.stringify(singleRun.clip)} on the REAL OS clipboard over `
          + `${JSON.stringify(singleRun.sentinel)}, from the prefetch the gateway logged as `
          + `${JSON.stringify(singlePrefetch)}`);
      } else {
        no(check('webSingleCell'), `a one-character selection is broken: ${singleWhy.join('; ')}`,
          singleRun.problem !== '' ? `${singleRun.problem}; ${extent}`
            : `after ${singleRun.attempts} attempt(s) the clipboard reads `
              + `${JSON.stringify(singleRun.clip)} (want ${JSON.stringify(SINGLE_WANT)}; `
              + `${JSON.stringify(singleRun.sentinel)} means it was never written), the page sent `
              + `${JSON.stringify(singleRun.frames)}, the gateway logged ${JSON.stringify(singleLogs)}; `
              + `${extent}`);
      }

      // ===== webClickNoCopy ====================================================================
      //
      // THE SAME CELL WITH A 2 PX MOVE, UNDER THE THRESHOLD: a click with ordinary jitter, which
      // must select nothing. The clipboard keeping its sentinel is the witness, and so is the
      // gateway logging no `selection:` line, which means the release asked for nothing.
      //
      // IMMEDIATELY AFTER webSingleCell, AND THAT ORDER IS WHAT KEEPS THIS FROM PASSING VACUOUSLY.
      // That check leaves "M" selected (a copy keeps the selection), so a press that never reached
      // the canvas would leave it in place and the chord would copy "M" -- a failure here, not a
      // silent pass. Only a press that REPLACED the selection with nothing keeps the sentinel.
      // NOT RETRIED: a replay sends no unsolicited frame, and a retry could not distinguish a
      // working click from a broken one anyway, since both outcomes are "nothing".
      const clickMark = serverOut.length;
      const clicked = await dragCells(0, 1, 0, 1, { dx: 0, dy: 2 });
      // Long enough for a prefetch that SHOULD NOT come to arrive if it is coming at all; the
      // positive checks above see theirs well inside this.
      const clickDragLogs = clicked === ''
        ? await waitForLog(clickMark, (l) => l.startsWith('selection: '), 1500)
        : [];
      const clickRun = clicked === '' ? await chordCopy(`${SENTINEL}-click`) : undefined;
      // READ AFTER chordCopy's full wait, so a fallback's `copy:` line would have had time to land.
      const clickLogs = logsSince(clickMark);
      const clickWhy = clicked !== '' ? [clicked] : [
        clickRun.written === '' ? ''
          : `the HARNESS could not put its sentinel on the clipboard: ${String(clickRun.written)}`,
        !clickDragLogs.some((l) => l.startsWith('selection: ')) ? ''
          : 'the gateway logged a selection prefetch, so the 2 px click was taken as a DRAG -- '
            + 'check selection.ts DRAG_THRESHOLD_PX and renderer.ts selectedRect()\'s `moved` term',
        clickRun.clip === `${SENTINEL}-click` ? ''
          : `the chord after a CLICK changed the clipboard to ${JSON.stringify(clickRun.clip)}, so `
            + 'the click selected something'
            + (clickRun.clip === SINGLE_WANT ? ' (or the press never reached the canvas and '
              + 'webSingleCell\'s selection survived it)' : ''),
        !clickRun.frames.some((f) => f.includes('"kind":"copy"')) ? ''
          : 'the chord after a click sent a copy frame, so copySelection() found a selection',
        !clickLogs.some((l) => l.startsWith('copy: ')) ? ''
          : 'the gateway logged a copy: line after a click',
      ].filter((w) => w !== '');
      if (clickWhy.length === 0) {
        ok(check('webClickNoCopy'), 'a press and release on cell (0,1) with a 2 px move selected '
          + 'nothing: no prefetch was asked for, the chord sent no copy frame, and the clipboard '
          + `kept ${JSON.stringify(`${SENTINEL}-click`)} -- replacing webSingleCell's "M"`);
      } else {
        no(check('webClickNoCopy'), `a click is being taken as a selection: ${clickWhy.join('; ')}`,
          clicked !== '' ? `${clicked}; ${extent}`
            : `the clipboard reads ${JSON.stringify(clickRun.clip)}, the page sent `
              + `${JSON.stringify(clickRun.frames)}, the gateway logged ${JSON.stringify(clickLogs)}; `
              + `${extent}`);
      }

      /**
       * Click N times, wait for the gateway's answer and the page's prefetch, then copy by the real
       * chord over a fresh sentinel. NOT RETRIED: a replay sends no unsolicited frame, so the only
       * frames are the gateway's own answers to these clicks -- and a frame that cleared the
       * selection is exactly the ordering defect `webDoubleClickWord` exists to catch, so a retry
       * would hide it.
       *
       * THE 300 MS BEAT AFTER THE PREFETCH is for that ordering: the gateway writes its repaint and
       * its `select` back to back on one socket, so if they were swapped the clearing frame is
       * already in flight when `selection:` is logged; the beat lets it land before the chord.
       */
      const multiClickCopy = async (row, col, n, sentinel) => {
        const mark = serverOut.length;
        const problem = await clickCell(row, col, n);
        if (problem !== '') return { problem, logs: logsSince(mark) };
        await waitForLog(mark, (l) => l.startsWith('selection: '), 3000);
        await new Promise((r) => { setTimeout(r, 300); });
        const run = await chordCopy(sentinel);
        return { problem: '', ...run, sentinel, logs: logsSince(mark) };
      };
      /** Why a multi-click copy failed, named clause by clause. */
      const multiWhy = (run, clickLine, prefetchLine, want) => (run.problem !== '' ? [run.problem] : [
        run.written === '' ? ''
          : `the HARNESS could not put its sentinel on the clipboard: ${String(run.written)}`,
        run.logs.includes(clickLine) ? ''
          : `the gateway did not log ${JSON.stringify(clickLine)} -- check the renderer's click count `
            + '(clickCounter.ts, renderer.ts mouseup) and resolveClick in frontend/src/click.ts',
        run.logs.includes(prefetchLine) ? ''
          : `the gateway did not log ${JSON.stringify(prefetchLine)}, so the page prefetched no `
            + 'selection of that length (a different rect, or none -- then check renderer.ts onSelect)',
        run.clip === want ? ''
          : `the clipboard does NOT hold ${JSON.stringify(want)}`
            + (run.clip === run.sentinel ? ' (it kept the sentinel: nothing was selected when the chord '
              + 'was pressed -- a frame after the select clears it; check the click arm\'s order in '
              + 'web/src/main.ts)' : ''),
        run.viaFallback !== true ? ''
          : 'the copy took the ASYNC FALLBACK, so the prefetched text was not used',
      ].filter((w) => w !== ''));

      // ===== webDoubleClickWord ================================================================
      //
      // AFTER webClickNoCopy, WHOSE PRESS LEFT NO SELECTION: a first press over a selection would
      // set `pressCleared` and send no click 1 -- harmless here, since a replay drops click 1 anyway,
      // but this keeps the sequence the plain one. Cell (1,3) is the "T" of " OPTION ===>"; the
      // word is columns 1-6.
      const DOUBLE_WANT = 'OPTION';
      const doubleRun = await multiClickCopy(1, 3, 2, `${SENTINEL}-double`);
      const doubleWhy = multiWhy(doubleRun, 'click 2 at (1,3): selected 1,1-1,6',
        `selection: sent ${DOUBLE_WANT.length} chars to the browser`, DOUBLE_WANT);
      if (doubleWhy.length === 0) {
        ok(check('webDoubleClickWord'), 'two clicks on cell (1,3) were resolved by the gateway as '
          + '"click 2 at (1,3): selected 1,1-1,6", and the real chord put '
          + `${JSON.stringify(doubleRun.clip)} on the REAL OS clipboard over `
          + `${JSON.stringify(doubleRun.sentinel)}, from the prefetch`);
      } else {
        no(check('webDoubleClickWord'), `a double-click does not select its word: ${doubleWhy.join('; ')}`,
          `the clipboard reads ${JSON.stringify(doubleRun.clip)}, the page sent `
          + `${JSON.stringify(doubleRun.frames)}, the gateway logged ${JSON.stringify(doubleRun.logs)}; `
          + `${extent}`);
      }

      // ===== webTripleClickLine ================================================================
      //
      // Seconds after the double-click, so its first press starts a FRESH sequence (more than
      // 300 ms since the last press). If that press finds the word still selected it sends no
      // click 1 (`pressCleared`), and if not, a replay drops click 1 anyway -- either way clicks 2
      // and 3 still count, and click 3's answer is the whole row. Click 2's own `select` carries an
      // older `gen` than press 3 and is dropped by the page. (Not asserted: whether click 1 went.)
      const TRIPLE_WANT = ' OPTION ===>';
      const tripleRun = await multiClickCopy(1, 3, 3, `${SENTINEL}-triple`);
      const tripleWhy = multiWhy(tripleRun, 'click 3 at (1,3): selected 1,0-1,79',
        `selection: sent ${TRIPLE_WANT.length} chars to the browser`, TRIPLE_WANT);
      if (tripleWhy.length === 0) {
        ok(check('webTripleClickLine'), 'three clicks on cell (1,3) were resolved by the gateway as '
          + '"click 3 at (1,3): selected 1,0-1,79", and the real chord put '
          + `${JSON.stringify(tripleRun.clip)} on the REAL OS clipboard over `
          + `${JSON.stringify(tripleRun.sentinel)}, from the prefetch`);
      } else {
        no(check('webTripleClickLine'), `a triple-click does not select its line: ${tripleWhy.join('; ')}`,
          `the clipboard reads ${JSON.stringify(tripleRun.clip)}, the page sent `
          + `${JSON.stringify(tripleRun.frames)}, the gateway logged ${JSON.stringify(tripleRun.logs)}; `
          + `${extent}`);
      }

      // ===== webCutNotice ======================================================================
      //
      // THE STATUS-LINE NOTICE, BOTH KINDS, ON ONE SELECTION. 2026-12-27.
      //
      //  1. The prefetch STASHED (`webCopyRetry`'s mechanism), so Ctrl+Shift+X finds nothing cached:
      //     the copy is not confirmed and the renderer shows `CUT_NOT_CONFIRMED` itself. The
      //     selection must still be DRAWN under it -- that is why it moved off the error painter,
      //     which blacked the screen out -- so the selected cells' pixels are read: inverse video
      //     over black is white.
      //  2. The SAME prefetch released and answered, then Ctrl+Shift+X again: confirmed, so `cut` is
      //     sent, and the replayed (never connected) session refuses it -- the gateway answers a
      //     `notice` and then the repaint `frame`, read off the wire in that order by the probe's
      //     `inbound`. The notice must STILL BE UP after that frame: the page's own global AND the
      //     amber on the OIA row.
      //  3. A bare Shift leaves it; Escape (nothing selected after a cut, so unclaimed and sent
      //     nowhere) takes it down.
      //
      // AFTER webTripleClickLine and BEFORE webNativeCopy, which starts from its own fresh drag.
      // Ends with every frame it provoked already arrived, so nothing lands in the next drag.
      const CUT_AGAIN = 'copied, not cut: press Cut again';
      const CUT_REFUSED = 'copied, not cut: not connected';
      const cutMark = serverOut.length;
      let cut = { problem: '' };
      try {
        await cdp.eval('window.__tn3270Probe.stashSelection = true; window.__tn3270Probe.stashed = [];');
        const dragged = await dragCells(0, 0, 1, 11);
        if (dragged !== '') {
          cut = { problem: dragged };
        } else {
          const whiteBefore = await whiteShare(0, 0, 1, 11);
          await press('X', 'KeyX', 88, CDP_CTRL | CDP_SHIFT);
          await new Promise((r) => { setTimeout(r, 300); });
          const first = await noticePixels();
          const firstRect = JSON.parse(await cdp.eval('JSON.stringify(window.__tn3270SelectedRect())'));
          const whileUp = await whiteShare(0, 0, 1, 11);
          const firstCutSent = logsSince(cutMark).some((l) => l.startsWith('action: {"kind":"cut"'));
          // THE PREFETCH ANSWERS NOW, for the rectangle still selected.
          const releaseMark = serverOut.length;
          const released = await cdp.eval('window.__tn3270Probe.releaseSelection()');
          await waitForLog(releaseMark, (l) => l.startsWith('selection: '), 3000);
          await new Promise((r) => { setTimeout(r, 200); });
          const inboundMark = await cdp.eval('window.__tn3270Probe.inbound.length');
          const secondMark = serverOut.length;
          await press('X', 'KeyX', 88, CDP_CTRL | CDP_SHIFT);
          await waitForLog(secondMark, (l) => l.startsWith('action: {"kind":"cut"'), 3000);
          // THE NOTICE AND THEN THE FRAME, from the wire, before anything is read.
          let inbound = [];
          for (let waited = 0; waited < 4000; waited += 100) {
            inbound = JSON.parse(await cdp.eval(
              `JSON.stringify(window.__tn3270Probe.inbound.slice(${inboundMark}))`));
            const n = inbound.indexOf('notice');
            if (n >= 0 && inbound.indexOf('frame', n) > n) break;
            await new Promise((r) => { setTimeout(r, 100); });
          }
          // The bridge handles in arrival order; this is time for it to reach the frame and paint.
          await new Promise((r) => { setTimeout(r, 400); });
          const afterFrame = await noticePixels();
          const secondCutSent = logsSince(secondMark).some((l) => l.startsWith('action: {"kind":"cut"'));
          await press('Shift', 'ShiftLeft', 16, CDP_SHIFT);
          await new Promise((r) => { setTimeout(r, 200); });
          const afterShift = await noticePixels();
          await press('Escape', 'Escape', 27);
          await new Promise((r) => { setTimeout(r, 200); });
          const afterKey = await noticePixels();
          cut = {
            problem: '', whiteBefore, first, firstRect, whileUp, firstCutSent, released, inbound,
            afterFrame, secondCutSent, afterShift, afterKey,
          };
        }
      } finally {
        await cdp.eval(`(() => {
          const H = window.__tn3270Probe;
          if (H.stashSelection || H.stashed.length > 0) H.releaseSelection();
        })()`);
      }
      const cutWhy = cut.problem !== '' ? [cut.problem] : [
        cut.first.notice === CUT_AGAIN ? ''
          : `the unconfirmed Cut's notice is ${JSON.stringify(cut.first.notice)}, not ${JSON.stringify(CUT_AGAIN)}`,
        cut.first.oia > 0 && cut.first.above === 0 ? ''
          : `the unconfirmed Cut's notice is not drawn on the OIA row (${cut.first.oia} amber pixels `
            + `there, ${cut.first.above} on the screen) -- check renderer.ts paint's drawNotice`,
        cut.firstRect !== null ? '' : 'the unconfirmed Cut LOST THE SELECTION it asks you to Cut again',
        cut.whileUp > 0.3 ? ''
          : `the selection is not drawn under the notice (${cut.whileUp} of its cells' pixels white, `
            + `${cut.whiteBefore} before the press) -- is it still painted by paintMessage?`,
        !cut.firstCutSent ? '' : 'the UNCONFIRMED Cut sent `cut` anyway, so the text could be lost',
        cut.released === 1 ? '' : `the stashed prefetch was not released (${cut.released} frame(s))`,
        cut.secondCutSent ? '' : 'the second Cut, after the prefetch answered, sent no `cut`',
        cut.inbound.indexOf('notice') >= 0 && cut.inbound.indexOf('frame', cut.inbound.indexOf('notice')) > 0 ? ''
          : `the gateway did not answer the cut with a notice and then a frame (inbound ${JSON.stringify(cut.inbound)}) `
            + '-- check web main.ts sends the cut warning as {kind:notice}',
        cut.afterFrame.notice === CUT_REFUSED ? ''
          : `AFTER THE FRAME the notice is ${JSON.stringify(cut.afterFrame.notice)}, not `
            + `${JSON.stringify(CUT_REFUSED)} -- a frame must not clear it (renderer.ts onFrame)`,
        cut.afterFrame.oia > 0 && cut.afterFrame.above === 0 ? ''
          : `AFTER THE FRAME the notice is not on the OIA row (${cut.afterFrame.oia} amber pixels there, `
            + `${cut.afterFrame.above} on the screen) -- check renderer.ts paint's drawNotice`,
        // Only where the frame's own read found the notice (and its pixel half only where it found
        // amber), so a defect above is reported once and not again here as a modifier one.
        cut.afterFrame.notice !== CUT_REFUSED
          || (cut.afterShift.notice === CUT_REFUSED && (cut.afterFrame.oia === 0 || cut.afterShift.oia > 0)) ? ''
          : `a bare Shift took the notice down (${JSON.stringify(cut.afterShift)}) -- check isBareModifier`,
        cut.afterKey.notice === null && cut.afterKey.oia === 0 ? ''
          : `Escape did not take the notice down (${JSON.stringify(cut.afterKey)})`,
      ].filter((w) => w !== '');
      if (cutWhy.length === 0) {
        ok(check('webCutNotice'), `an unconfirmed Cut showed ${JSON.stringify(cut.first.notice)} with `
          + `${cut.first.oia} amber pixels on the OIA row and none above, the selection still drawn `
          + `(${cut.whileUp.toFixed(2)} of its pixels white, ${cut.whiteBefore.toFixed(2)} before); once the `
          + `prefetch answered, Cut again sent cut, the wire brought ${JSON.stringify(cut.inbound)}, and `
          + `AFTER THAT FRAME the notice was ${JSON.stringify(cut.afterFrame.notice)} with `
          + `${cut.afterFrame.oia} amber pixels on the OIA row; Shift left it, Escape cleared it `
          + `(notice null, ${cut.afterKey.oia} amber pixels)`);
      } else {
        no(check('webCutNotice'), `the status-line notice is broken: ${cutWhy.join('; ')}`,
          cut.problem !== '' ? `${cut.problem}; ${extent}`
            : `first ${JSON.stringify(cut.first)}, after the frame ${JSON.stringify(cut.afterFrame)}, `
              + `after Shift ${JSON.stringify(cut.afterShift)}, after Escape ${JSON.stringify(cut.afterKey)}; `
              + `the gateway logged ${JSON.stringify(logsSince(cutMark))}; ${extent}`);
      }

      // ===== webCutAfterCopyFailed ============================================================
      //
      // `webCopyRetry`'s refusal (prefetch stashed, `writeText` rejecting once) puts "copy failed" on
      // the status line. Until 2026-12-28 it was a full-screen message, and a Cut under it stored
      // its notice UNDRAWN (`webCutNoticeUnderCopyFailed` measured that it was not then lost). Now
      // nothing covers a notice: a bare Shift leaves "copy failed" up; the Cut keystroke takes it
      // down and, with nothing cached, puts "press Cut again" up IN ITS PLACE, drawn at once over
      // the OIA with the selection still drawn; Escape (Unselect) clears it. Read on the canvas as
      // well as the global.
      let under = { problem: '' };
      try {
        await cdp.eval('window.__tn3270Probe.stashSelection = true; window.__tn3270Probe.stashed = [];');
        const dragged = await dragCells(0, 0, 1, 11);
        if (dragged !== '') {
          under = { problem: dragged };
        } else {
          await cdp.eval(`(() => {
            const clip = navigator.clipboard;
            const realWrite = clip.writeText.bind(clip);
            window.__tn3270RealWriteText = realWrite;
            clip.writeText = () => {
              clip.writeText = realWrite;
              return Promise.reject(new DOMException('refused once by the harness', 'NotAllowedError'));
            };
          })()`);
          await press('C', 'KeyC', 67, CDP_CTRL | CDP_SHIFT);
          let failed = await noticePixels();
          for (let waited = 0; waited < 6000; waited += 150) {
            if (typeof failed.notice === 'string' && failed.notice.startsWith('copy failed')) break;
            await new Promise((r) => { setTimeout(r, 150); });
            failed = await noticePixels();
          }
          await press('Shift', 'ShiftLeft', 16, CDP_SHIFT);
          await new Promise((r) => { setTimeout(r, 200); });
          const afterShift = await noticePixels();
          await press('X', 'KeyX', 88, CDP_CTRL | CDP_SHIFT);
          // The Cut's own fallback copy round-trips (and now succeeds); give it time to land.
          await new Promise((r) => { setTimeout(r, 500); });
          const shown = await noticePixels();
          const shownWhite = await whiteShare(0, 0, 1, 11);
          await press('Escape', 'Escape', 27);
          await new Promise((r) => { setTimeout(r, 200); });
          const gone = await noticePixels();
          under = { problem: '', failed, afterShift, shown, shownWhite, gone };
        }
      } finally {
        await cdp.eval(`(() => {
          const H = window.__tn3270Probe;
          if (H.stashSelection || H.stashed.length > 0) H.releaseSelection();
          if (window.__tn3270RealWriteText !== undefined) {
            navigator.clipboard.writeText = window.__tn3270RealWriteText;
          }
        })()`);
        // The released prefetch's answer, so it cannot land in the next check's drag.
        await new Promise((r) => { setTimeout(r, 300); });
      }
      const underFailed = under.problem === '' && typeof under.failed.notice === 'string'
        && under.failed.notice.startsWith('copy failed');
      const underWhy = under.problem !== '' ? [under.problem] : [
        underFailed && under.failed.oia > 0 && under.failed.above === 0 ? ''
          : `the refused copy did not put a drawn "copy failed" notice on the OIA row (${JSON.stringify(under.failed)})`,
        !underFailed || (under.afterShift.notice === under.failed.notice && under.afterShift.oia > 0) ? ''
          : `a bare Shift took the "copy failed" notice down (${JSON.stringify(under.afterShift)}) -- check isBareModifier`,
        under.shown.notice === CUT_AGAIN && under.shown.oia > 0 && under.shown.above === 0 ? ''
          : `the Cut did not put ${JSON.stringify(CUT_AGAIN)} on the status line, drawn, in place of "copy failed" `
            + `(${JSON.stringify(under.shown)})`,
        under.shownWhite > 0.3 ? ''
          : `the selection is not drawn under ${JSON.stringify(CUT_AGAIN)} (${under.shownWhite} of its cells' pixels white)`,
        under.gone.notice === null && under.gone.oia === 0 ? ''
          : `Escape did not clear the notice (${JSON.stringify(under.gone)})`,
      ].filter((w) => w !== '');
      if (underWhy.length === 0) {
        ok(check('webCutAfterCopyFailed'), `a refused copy put ${JSON.stringify(under.failed.notice)} on the `
          + `status line (${under.failed.oia} amber pixels on the OIA row, none above); a bare Shift left it; `
          + `the Cut replaced it with ${JSON.stringify(under.shown.notice)}, drawn at once (${under.shown.oia} `
          + `amber pixels, the selection ${under.shownWhite.toFixed(2)} white); Escape cleared it `
          + `(${JSON.stringify(under.gone.notice)}, ${under.gone.oia} amber)`);
      } else {
        no(check('webCutAfterCopyFailed'), `a notice after a refused copy is wrong: ${underWhy.join('; ')}`,
          under.problem !== '' ? `${under.problem}; ${extent}` : extent);
      }

      // ===== webCutStaleNotice ==================================================================
      //
      // The review's sequence (15d C2): prefetch STASHED, so Cut is unconfirmed and DRAWS "press
      // Cut again"; its fallback copy is REFUSED once -- which until 2026-12-28 covered that notice
      // with a full-screen message, undrawn, and now REPLACES it on the status line with "copy
      // failed"; the prefetch is released and lands; Cut again is CONFIRMED and sends `cut`, which
      // is HELD here (`stashCut`) so the page is read before the gateway's own notice can replace
      // anything. Then released: under `--replay` the answer is "not connected".
      let stale = { problem: '' };
      try {
        await cdp.eval('window.__tn3270Probe.stashSelection = true; window.__tn3270Probe.stashed = [];');
        const dragged = await dragCells(0, 0, 1, 11);
        if (dragged !== '') {
          stale = { problem: dragged };
        } else {
          await cdp.eval(`(() => {
            const clip = navigator.clipboard;
            const realWrite = clip.writeText.bind(clip);
            window.__tn3270RealWriteText = realWrite;
            clip.writeText = () => {
              clip.writeText = realWrite;
              return Promise.reject(new DOMException('refused once by the harness', 'NotAllowedError'));
            };
          })()`);
          const textsBefore = await cdp.eval('window.__tn3270Probe.texts.length');
          await press('X', 'KeyX', 88, CDP_CTRL | CDP_SHIFT);
          let texts = [];
          for (let waited = 0; waited < 6000; waited += 150) {
            texts = JSON.parse(await cdp.eval(
              `JSON.stringify(window.__tn3270Probe.texts.slice(${textsBefore}))`));
            if (texts.some((t) => t.startsWith('copy failed'))) break;
            await new Promise((r) => { setTimeout(r, 150); });
          }
          const drewNotice = texts.includes(CUT_AGAIN);
          const failed = texts.some((t) => t.startsWith('copy failed'));
          await new Promise((r) => { setTimeout(r, 150); });
          const replaced = await noticePixels();
          const releaseMark = serverOut.length;
          const released = await cdp.eval('window.__tn3270Probe.releaseSelection()');
          await waitForLog(releaseMark, (l) => l.startsWith('selection: '), 3000);
          await new Promise((r) => { setTimeout(r, 200); });
          await cdp.eval('window.__tn3270Probe.stashCut = true; window.__tn3270Probe.stashedCut = [];');
          await press('X', 'KeyX', 88, CDP_CTRL | CDP_SHIFT);
          await new Promise((r) => { setTimeout(r, 300); });
          const held = await noticePixels();
          const heldFrames = JSON.parse(await cdp.eval('JSON.stringify(window.__tn3270Probe.stashedCut)'));
          const inboundMark = await cdp.eval('window.__tn3270Probe.inbound.length');
          const cutMark2 = serverOut.length;
          const sentCut = await cdp.eval('window.__tn3270Probe.releaseCut()');
          await waitForLog(cutMark2, (l) => l.startsWith('action: {"kind":"cut"'), 3000);
          let inbound = [];
          for (let waited = 0; waited < 4000; waited += 100) {
            inbound = JSON.parse(await cdp.eval(
              `JSON.stringify(window.__tn3270Probe.inbound.slice(${inboundMark}))`));
            const n = inbound.indexOf('notice');
            if (n >= 0 && inbound.indexOf('frame', n) > n) break;
            await new Promise((r) => { setTimeout(r, 100); });
          }
          await new Promise((r) => { setTimeout(r, 400); });
          const after = await noticePixels();
          await press('Escape', 'Escape', 27);
          await new Promise((r) => { setTimeout(r, 200); });
          stale = { problem: '', drewNotice, failed, replaced, texts, released, held, heldFrames, sentCut, inbound, after };
        }
      } finally {
        await cdp.eval(`(() => {
          const H = window.__tn3270Probe;
          if (H.stashSelection || H.stashed.length > 0) H.releaseSelection();
          if (H.stashCut || H.stashedCut.length > 0) H.releaseCut();
          if (window.__tn3270RealWriteText !== undefined) {
            navigator.clipboard.writeText = window.__tn3270RealWriteText;
          }
        })()`);
        await new Promise((r) => { setTimeout(r, 300); });
      }
      const heldCut = stale.problem === '' && stale.heldFrames.length === 1
        ? JSON.parse(stale.heldFrames[0]).action : undefined;
      const staleWhy = stale.problem !== '' ? [stale.problem] : [
        stale.drewNotice ? '' : `the first Cut never drew ${JSON.stringify(CUT_AGAIN)} (painted ${JSON.stringify(stale.texts)}) -- a HARNESS setup failure`,
        stale.failed ? '' : `the refused copy painted no "copy failed" notice (painted ${JSON.stringify(stale.texts)}) -- a HARNESS setup failure`,
        !stale.failed || (typeof stale.replaced.notice === 'string' && stale.replaced.notice.startsWith('copy failed')
          && stale.replaced.oia > 0 && stale.replaced.above === 0) ? ''
          : `the refused copy's "copy failed" did not replace ${JSON.stringify(CUT_AGAIN)} on the status line, drawn `
            + `(${JSON.stringify(stale.replaced)})`,
        stale.released === 1 ? '' : `the stashed prefetch was not released (${stale.released} frame(s))`,
        heldCut !== undefined ? '' : `the confirmed Cut sent ${stale.heldFrames.length} cut frame(s), want 1`,
        heldCut === undefined || typeof heldCut.text === 'string' ? ''
          : `the browser's cut carries no text (${JSON.stringify(heldCut)}) -- the gateway cannot check the screen`,
        stale.held.notice === null && stale.held.oia === 0 ? ''
          : `with the cut sent and not yet answered the notice is ${JSON.stringify(stale.held)}: a stale `
            + `${JSON.stringify(CUT_AGAIN)} drawn over a cut that went through -- check selectionKey's cut arm`,
        stale.after.notice === CUT_REFUSED && stale.after.oia > 0 ? ''
          : `after the gateway answered the notice is ${JSON.stringify(stale.after)}, want ${JSON.stringify(CUT_REFUSED)}`,
      ].filter((w) => w !== '');
      if (staleWhy.length === 0) {
        ok(check('webCutStaleNotice'), `a drawn ${JSON.stringify(CUT_AGAIN)} replaced by ${JSON.stringify(stale.replaced.notice)}, then a `
          + `confirmed Cut: with its cut frame held (text ${JSON.stringify(heldCut.text)}) the notice was `
          + `${JSON.stringify(stale.held.notice)} with ${stale.held.oia} amber pixels; released, the wire brought `
          + `${JSON.stringify(stale.inbound)} and the notice is ${JSON.stringify(stale.after.notice)}`);
      } else {
        no(check('webCutStaleNotice'), `a confirmed Cut left a stale notice: ${staleWhy.join('; ')}`,
          stale.problem !== '' ? `${stale.problem}; ${extent}`
            : `painted ${JSON.stringify(stale.texts)}, held ${JSON.stringify(stale.heldFrames)}; ${extent}`);
      }

      // ===== webNativeCopy =====================================================================
      //
      // ITS OWN FRESH DRAG OF webCopy's RECTANGLE, since 2026-11-03. It used to run against the
      // selection webCopy left, but webCopyFallback above has REPLACED that with row 0, so without
      // this it would copy " MENU" and fail on COPY_WANT. Then the same `selection:` wait
      // `copyOnce` makes, so the copy event finds the text cached -- and it must: the clause below
      // requires that no copy frame is sent. A third sentinel, so this copy cannot be confused with
      // either of webCopy's, and the clipboard is the witness.
      //
      // NOT RETRIED, unlike `copyCells`: a REPLAY session sends no unsolicited frame, and nothing
      // here provokes a repaint between the drag and the keystroke. If the drag's selection were
      // cleared, the clipboard clause would fail and say so.
      const nativeDragMark = serverOut.length;
      const nativeDragged = await dragCells(0, 0, 1, 11);
      const nativeDragLogs = nativeDragged === ''
        ? await waitForLog(nativeDragMark, (l) => l.startsWith('selection: '), 2000)
        : [];
      await new Promise((r) => { setTimeout(r, 100); });
      const nativePrefetch = nativeDragLogs.find((l) => l.startsWith('selection: '));
      const NATIVE_SENTINEL = `${SENTINEL}-native`;
      const nativeWritten = await cdp.eval(`navigator.clipboard.writeText(${JSON.stringify(NATIVE_SENTINEL)})
        .then(() => '').catch((e) => String(e))`);
      await cdp.eval("window.__tn3270CopyEvents = 0; window.addEventListener('copy', "
        + '() => { window.__tn3270CopyEvents += 1; }, true); document.body.focus(); window.focus();');
      const nativeMark = serverOut.length;
      const sentBeforeNative = await cdp.eval('window.__tn3270Probe.sent.length');
      for (const type of ['rawKeyDown', 'keyUp']) {
        await cdp.cmd('Input.dispatchKeyEvent', {
          type, key: 'c', code: 'KeyC', modifiers: CDP_META,
          windowsVirtualKeyCode: 67, nativeVirtualKeyCode: 67,
          ...(type === 'rawKeyDown' ? { commands: ['copy'] } : {}),
        });
      }
      let nativeClip = NATIVE_SENTINEL;
      for (let waited = 0; waited < 6000 && nativeClip === NATIVE_SENTINEL; waited += 150) {
        await new Promise((r) => { setTimeout(r, 150); });
        nativeClip = await cdp.eval(
          "navigator.clipboard.readText().then((t) => t).catch((e) => 'REJECTED ' + String(e))");
      }
      const nativeFrames = JSON.parse(await cdp.eval(
        `JSON.stringify(window.__tn3270Probe.sent.slice(${sentBeforeNative}))`));
      const nativeEvents = await cdp.eval('window.__tn3270CopyEvents');
      // THE NEGATIVE: Ctrl+C. Last in this block by habit, NOT because Clear changes the screen:
      // on a REPLAYED session it does not. `frontend/src/actions.ts` routes `clear` to
      // `reconnectInstead(session)` when not connected, and a replay never is, so no CLEAR AID is
      // sent and the screen stays as it was -- webPaste below reads " OPTION ===>" back on row 1.
      // Against a live host it WOULD clear, and webPaste's anywhere-on-screen search tolerates that.
      const CTRLC_SENTINEL = `${SENTINEL}-ctrl-c`;
      await cdp.eval(`navigator.clipboard.writeText(${JSON.stringify(CTRLC_SENTINEL)})
        .then(() => '').catch((e) => String(e))`);
      await cdp.eval('window.__tn3270CopyEvents = 0;');
      const ctrlcMark = serverOut.length;
      await press('c', 'KeyC', 67, CDP_CTRL);
      const ctrlcLogs = await waitForLog(ctrlcMark, (l) => l.startsWith('action: {"kind":"clear"'));
      const ctrlcEvents = await cdp.eval('window.__tn3270CopyEvents');
      const ctrlcClip = await cdp.eval(
        "navigator.clipboard.readText().then((t) => t).catch((e) => 'REJECTED ' + String(e))");
      // READ AFTER THE CLIPBOARD SETTLED, so a fallback's `copy:` line would have had time to come.
      const nativeLogs = logsSince(nativeMark);
      const nativeWhy = nativeDragged !== '' ? [nativeDragged] : [
        nativeWritten === '' ? '' : `the HARNESS could not put its sentinel on the clipboard: ${nativeWritten}`,
        nativePrefetch === `selection: sent ${COPY_WANT.length} chars to the browser` ? ''
          : 'the gateway did not log the selection prefetch for the fresh drag',
        nativeEvents >= 1 ? '' : 'the copy command raised NO copy event in the page, so the harness '
          + 'drove nothing and the rest is measureless',
        !nativeFrames.some((f) => f.includes('"kind":"copy"')) ? ''
          : 'the native copy took the async fallback, not the prefetched text',
        nativeClip === COPY_WANT ? ''
          : 'the clipboard does NOT hold the selected text',
        ctrlcEvents === 0 ? '' : 'a plain Ctrl+C raised a copy event, so Clear is no longer claimed',
        ctrlcLogs.some((l) => l.startsWith('action: {"kind":"clear"')) ? ''
          : 'a plain Ctrl+C was not sent as Clear',
        ctrlcClip === CTRLC_SENTINEL ? '' : 'a plain Ctrl+C changed the clipboard',
      ].filter((w) => w !== '');
      if (nativeWhy.length === 0) {
        ok(check('webNativeCopy'),
          `the browser's copy command (Meta+C with commands:['copy']) raised ${nativeEvents} copy `
          + `event(s) and put ${JSON.stringify(nativeClip)} on the REAL OS clipboard over `
          + `${JSON.stringify(NATIVE_SENTINEL)} FROM THE PREFETCH, sending no copy frame, after a `
          + `fresh drag the gateway answered with ${JSON.stringify(nativePrefetch)}. `
          + 'A plain Ctrl+C raised NO copy event, left the clipboard alone, and was sent as Clear');
      } else {
        no(check('webNativeCopy'), `the native copy gesture is broken: ${nativeWhy.join('; ')}`,
          nativeDragged !== '' ? `${nativeDragged}; ${extent}`
            : `the drag's prefetch logged ${JSON.stringify(nativeDragLogs)}, `
          + `copy events ${nativeEvents}, the page sent ${JSON.stringify(nativeFrames)}, the clipboard `
          + `reads ${JSON.stringify(nativeClip)}, the gateway logged ${JSON.stringify(nativeLogs)}; `
          + `on Ctrl+C: ${ctrlcEvents} copy event(s), clipboard ${JSON.stringify(ctrlcClip)}, `
          + `gateway ${JSON.stringify(ctrlcLogs)}; ${extent}`);
      }

      // ===== webPaste ==========================================================================
      //
      // A REAL `Ctrl+V`, AND THAT IS THE LABEL IT EARNED. This task's plan allowed for a
      // synthesized `ClipboardEvent` labeled `injected` if a real chord could not be driven, and
      // listed `Input.insertText` as the thing that does not work. MEASURED 2026-10-26, in this
      // page: a plain `Input.dispatchKeyEvent` Ctrl+V pair DOES fire a `paste` event with
      // `isTrusted: true` carrying the real clipboard text, and the gateway logs the action. So
      // nothing here is synthesized and the check is `live`. (A synthesized `ClipboardEvent` was
      // measured too and also reaches the gateway -- with `isTrusted: false`, which is exactly why
      // it is not what is used: it would pass against a build whose real chord was broken.)
      //
      // `Ctrl+V` IS UNCLAIMED BY `keys.ts`, which is why this works at all and is worth writing
      // down: `actionForKey`'s CTRL table has no `v`, so the renderer's `keydown` listener does not
      // `preventDefault()` it, and Chromium's own pipeline goes on to produce the paste. Binding
      // Ctrl-V in that table would silently take this capability away -- and this check is what
      // would notice.
      const PASTE_PAYLOAD = 'TN3270-PASTE-PROBE';
      const pasteMark = serverOut.length;
      const clipWrite = await cdp.eval(`navigator.clipboard.writeText(${JSON.stringify(PASTE_PAYLOAD)})
        .then(() => '').catch((e) => String(e))`);
      await new Promise((r) => { setTimeout(r, 300); });
      // The focus goes to the document body, so the paste's target is not a form control --
      // `forwardPaste` skips INPUT/TEXTAREA/SELECT by design, and the transfer form has those.
      await cdp.eval('document.body.focus(); window.focus();');
      await press('v', 'KeyV', 86, CDP_CTRL);
      const pasteLogs = await waitForLog(pasteMark, (l) => l.startsWith('action: {"kind":"paste"'));
      const pasteAction = pasteLogs.find((l) => l.startsWith('action: {"kind":"paste"'));
      /*
        AND THE SECOND WITNESS: THE TEXT IS ON THE SCREEN, read back by copying it.

        This is the half the page cannot fake and the half a logged action does not prove. The
        gateway's `paste` arm calls `applyPaste` -> `pasteString`, which writes into the SESSION's
        buffer; an arm that logged the action and typed nothing -- or typed it somewhere else --
        satisfies the log line above completely. Seeing it requires the whole return path: the
        repaint, a new frame over the socket, a new draw list, a fresh real drag, and the gateway's
        own `extractText` over its own screen.

        THE WHOLE SCREEN IS COPIED AND NOT A PREDICTED ROW, and the reason is a division of
        labor rather than an unknown. The session IS fresh by the time this runs -- the reload
        above drops `tn3270.sessionId`, so the page sends a bare `hello` and the gateway builds a
        new replayed session, which is exactly what makes the fixture's screen deterministic again.
        (An earlier draft of this paragraph said the opposite, blaming a SHARED session for an
        unpredictable cursor. That described the state before the `sessionStorage` fix two comments
        up, and it survived the fix -- the summary-line-outlives-its-correction shape this project
        has recorded. Corrected 2026-10-26.)

        SO: CONTAINMENT ANYWHERE ON THE SCREEN, AND THE ROW IS REPORTED RATHER THAN ASSERTED,
        because WHERE a paste lands is `pasteString`'s rule and not this harness's claim.
        `paste.test.ts` pins the cursor behavior on a screen it controls, which is where that
        belongs; what cannot be tested there is whether a real browser's clipboard reaches the
        buffer at all, and that is the only thing asserted here. The payload is a distinctive
        string, so containment cannot be satisfied by anything the fixture paints -- and the row it
        was found on is printed in the `ok` line, so a future change of cursor rules is VISIBLE
        here without this check having to be rewritten to care.
      */
      const pasteCopy = await copyCells(0, 0, lastRow, lastCol);
      const landed = pasteCopy.problem === '' && typeof pasteCopy.clip === 'string'
        && pasteCopy.clip.includes(PASTE_PAYLOAD);
      const landedRow = landed
        ? pasteCopy.clip.split('\n').findIndex((l) => l.includes(PASTE_PAYLOAD))
        : -1;
      /*
        AND THE EMPTY CLIPBOARD, WHICH IS ONLY MEANINGFUL BECAUSE THE POSITIVE CASE PASSED FIRST.

        `forwardPaste` declines an empty clipboard before any action is sent, deliberately -- a
        paste that would type nothing must not cost the operator their selection. On its own that
        is an ASSERTION THAT PROVES NOTHING: "no action was raised" is satisfied just as well by a
        build with no paste listener at all. It earns its place only as the second half of a pair
        whose first half is a positive control in the SAME RUN on the SAME chord, which is why
        `pasteOk` below requires both and why this is not a check of its own.
      */
      const emptyMark = serverOut.length;
      const sentBeforeEmpty = await cdp.eval('window.__tn3270Probe.sent.length');
      await cdp.eval("navigator.clipboard.writeText('').then(() => '').catch((e) => String(e))");
      await new Promise((r) => { setTimeout(r, 300); });
      await cdp.eval('document.body.focus(); window.focus();');
      await press('v', 'KeyV', 86, CDP_CTRL);
      await new Promise((r) => { setTimeout(r, 1200); });
      const sentOnEmpty = JSON.parse(await cdp.eval(
        `JSON.stringify(window.__tn3270Probe.sent.slice(${sentBeforeEmpty}))`));
      const loggedOnEmpty = logsSince(emptyMark).filter((l) => l.includes('"paste"'));
      const emptyQuiet = sentOnEmpty.length === 0 && loggedOnEmpty.length === 0;

      /*
        WHICH CLAUSE FAILED, NAMED -- BECAUSE THE UNNAMED VERSION MISREPORTED A REAL KILL.

        `pasteOk` is a conjunction of four independent things, and the failure message used to
        print all four values and let the reader work it out. MEASURED while re-running the
        mutations for review: with `forwardKeys.ts`'s `if (text === '') return;` guard deleted, the
        message read `the screen after the paste reads "... TN3270-PASTE-PROBE ..." (want it to
        contain "TN3270-PASTE-PROBE" somewhere)` -- quoting text that plainly DID contain it, while
        the actual failure was the empty-clipboard clause four lines further on. A reader would have
        chased the wrong half. This is the fixed-width/summary-line family: the remedy has to be
        first, and the measured value is not a diagnosis.
      */
      const pasteWhy = [
        clipWrite === '' ? '' : 'the harness could not even write the clipboard',
        pasteAction === undefined ? 'the gateway never logged a paste action' : '',
        landed ? '' : 'the payload is NOT on the screen afterwards',
        emptyQuiet ? '' : 'an EMPTY clipboard still raised a paste, so the empty guard is gone',
      ].filter((s) => s !== '');
      const pasteOk = pasteWhy.length === 0;
      if (pasteOk) {
        ok(check('webPaste'),
          'a REAL Ctrl+V (isTrusted, nothing synthesized) reached the gateway as '
          + `${JSON.stringify(pasteAction)}, and the text is ON THE SCREEN afterwards -- copying `
          + `the whole screen back finds ${JSON.stringify(PASTE_PAYLOAD)} on row ${landedRow}, `
          + `which reads ${JSON.stringify(pasteCopy.clip.split('\n')[landedRow])} `
          + `(${pasteCopy.attempts} drag attempt(s), read back by the `
          + `${pasteCopy.viaFallback === true ? 'ASYNC FALLBACK' : 'PREFETCHED'} path); an EMPTY `
          + 'clipboard then raised nothing at all, which that positive control is what makes '
          + 'meaningful');
      } else {
        no(check('webPaste'), `the browser's paste path is broken: ${pasteWhy.join('; ')}`,
          `clipboard write: ${clipWrite === '' ? 'ok' : clipWrite}, `
          + `the gateway logged ${JSON.stringify(pasteLogs)}, `
          + `the screen after the paste reads ${JSON.stringify(pasteCopy.clip ?? pasteCopy.problem)} `
          + `(want it to contain ${JSON.stringify(PASTE_PAYLOAD)} somewhere), `
          + `and on an EMPTY clipboard the page sent ${JSON.stringify(sentOnEmpty)} with the `
          + `gateway logging ${JSON.stringify(loggedOnEmpty)} (want both empty); ${extent}`);
      }

      // ===== webShiftInsert and webMiddleClick: the GUI's insertSelection gestures, in a browser =
      //
      // The page's OWN account, installed now rather than in the probe because only these two
      // checks read it. `keydown` in the CAPTURE phase on `window`, so it runs before the
      // renderer's bubble listener; `defaultPrevented` is read in a `setTimeout(0)`, after the
      // whole dispatch, which is the renderer's final answer. `paste` in the capture phase too,
      // so a native paste is counted (with its text) whether or not `forwardPaste` claims it.
      await cdp.eval(`(() => {
        const G = { insert: [], pastes: [], middleDown: 0, auxclick: 0 };
        window.__tn3270Gesture = G;
        window.addEventListener('keydown', (e) => {
          if (e.key !== 'Insert') return;
          setTimeout(() => { G.insert.push({ shift: e.shiftKey, prevented: e.defaultPrevented }); }, 0);
        }, true);
        window.addEventListener('paste', (e) => {
          G.pastes.push({ text: e.clipboardData?.getData('text/plain') ?? null, trusted: e.isTrusted });
        }, true);
        document.getElementById('screen').addEventListener('mousedown', (e) => {
          if (e.button === 1) G.middleDown += 1;
        }, true);
        window.addEventListener('auxclick', () => { G.auxclick += 1; }, true);
      })()`);
      const gesture = async () => JSON.parse(await cdp.eval('JSON.stringify(window.__tn3270Gesture)'));
      /**
       * Run one gesture and report what it did: the page's sent frames since, the gateway's lines
       * since, the native pastes it raised, and the `why` list that is empty on a pass. `fired`
       * is the positive control, the event that proves the gesture ARRIVED -- without it, "no
       * insertSelection" is satisfied by a gesture that was never delivered.
       */
      const insertSelectionCase = async (drive, fired, firedWhy) => {
        const before = await gesture();
        const sentMark = await cdp.eval('window.__tn3270Probe.sent.length');
        const logMark = serverOut.length;
        const textsMark = await cdp.eval('window.__tn3270Probe.texts.length');
        await cdp.eval('document.body.focus(); window.focus();');
        const drove = await drive();
        await new Promise((r) => { setTimeout(r, 1500); });
        const after = await gesture();
        const pastes = after.pastes.slice(before.pastes.length);
        const withText = pastes.filter((p) => typeof p.text === 'string' && p.text !== '');
        if (withText.length > 0) {
          await waitForLog(logMark, (l) => l.startsWith('action: {"kind":"paste"'));
        }
        const sent = JSON.parse(await cdp.eval(
          `JSON.stringify(window.__tn3270Probe.sent.slice(${sentMark}))`));
        const logs = logsSince(logMark);
        const painted = JSON.parse(await cdp.eval(
          `JSON.stringify(window.__tn3270Probe.texts.slice(${textsMark}))`));
        const loggedPastes = logs.filter((l) => l.startsWith('action: {"kind":"paste"'));
        const why = [
          drove,
          fired(before, after) ? '' : firedWhy,
          sent.some((f) => f.includes('insertSelection'))
            ? `the page SENT insertSelection: ${JSON.stringify(sent)}` : '',
          logs.some((l) => l.includes('insertSelection'))
            ? 'the gateway logged insertSelection' : '',
          painted.some((t) => t.includes('insertSelection'))
            ? 'the page painted the gateway\'s insertSelection refusal' : '',
          ...withText.map((p) => (loggedPastes.some((l) => l === `action: ${JSON.stringify({ kind: 'paste', text: p.text })}`)
            ? '' : `Chromium raised a native paste of ${JSON.stringify(p.text)} and the gateway `
              + 'logged no paste action with that text')),
        ].filter((w) => w !== '');
        return { why, after, before, pastes, sent, logs, loggedPastes };
      };
      const describePastes = (pastes, loggedPastes) => (pastes.length === 0
        ? 'Chromium raised NO native paste'
        : `Chromium raised ${pastes.length} native paste(s) `
          + `${JSON.stringify(pastes)}, and the gateway logged ${JSON.stringify(loggedPastes)}`);

      const SHIFT_INSERT_CLIP = 'TN3270-SHIFT-INSERT';
      await cdp.eval(`navigator.clipboard.writeText(${JSON.stringify(SHIFT_INSERT_CLIP)})
        .then(() => '').catch((e) => String(e))`);
      await new Promise((r) => { setTimeout(r, 300); });
      const si = await insertSelectionCase(
        async () => { await press('Insert', 'Insert', 45, CDP_SHIFT); return ''; },
        (b, a) => a.insert.length > b.insert.length,
        'no Insert keydown reached the page, so the chord was never delivered');
      const siKey = si.after.insert.slice(si.before.insert.length);
      if (siKey.some((k) => k.prevented)) si.why.unshift('the renderer preventDefault()ed Shift+Insert');
      if (siKey.length > 0 && !siKey.every((k) => k.shift)) si.why.unshift('the Insert keydown arrived without Shift');
      if (si.why.length === 0) {
        ok(check('webShiftInsert'), `a real Shift+Insert arrived (${JSON.stringify(siKey)}), was not `
          + 'prevented, and no insertSelection was sent or logged. MEASURED: '
          + `${describePastes(si.pastes, si.loggedPastes)} (clipboard held ${JSON.stringify(SHIFT_INSERT_CLIP)})`);
      } else {
        no(check('webShiftInsert'), `Shift+Insert in the browser is wrong: ${si.why.join('; ')}`,
          `keydown ${JSON.stringify(siKey)}, the page sent ${JSON.stringify(si.sent)}, the gateway `
          + `logged ${JSON.stringify(si.logs)}; ${describePastes(si.pastes, si.loggedPastes)}`);
      }

      // A DIFFERENT CLIPBOARD TEXT FROM SHIFT-INSERT'S, so the `ok` line can say which buffer a
      // native middle paste carried: this text means CLIPBOARD, anything else PRIMARY (or stale).
      const MIDDLE_CLIP = 'TN3270-MIDDLE-CLIPBOARD';
      await cdp.eval(`navigator.clipboard.writeText(${JSON.stringify(MIDDLE_CLIP)})
        .then(() => '').catch((e) => String(e))`);
      await new Promise((r) => { setTimeout(r, 300); });
      const MIDDLE_CELL = { row: 5, col: 10 };
      const mc = await insertSelectionCase(async () => {
        const a = JSON.parse(await cdp.eval(
          `JSON.stringify(window.__tn3270CellCenter(${MIDDLE_CELL.row}, ${MIDDLE_CELL.col}))`));
        if (a === null) return `NO SUCH CELL (${MIDDLE_CELL.row},${MIDDLE_CELL.col}); ${extent}`;
        const hit = await cdp.eval(`(() => {
          const h = document.elementFromPoint(${a.x}, ${a.y});
          return h === null ? 'OUTSIDE THE VIEWPORT' : (h.id !== '' ? '#' + h.id : h.tagName.toLowerCase());
        })()`);
        if (hit !== '#screen') return `THE SCREEN IS COVERED AT the middle-click cell: ${hit}`;
        await cdp.cmd('Input.dispatchMouseEvent',
          { type: 'mousePressed', x: a.x, y: a.y, button: 'middle', clickCount: 1, buttons: 4 });
        await cdp.cmd('Input.dispatchMouseEvent',
          { type: 'mouseReleased', x: a.x, y: a.y, button: 'middle', clickCount: 1, buttons: 0 });
        return '';
      }, (b, a) => a.middleDown > b.middleDown, 'no middle mousedown reached the canvas');
      const aux = mc.after.auxclick - mc.before.auxclick;
      if (mc.why.length === 0) {
        ok(check('webMiddleClick'), `a real middle press/release on (${MIDDLE_CELL.row},`
          + `${MIDDLE_CELL.col}) reached the canvas and sent or logged no insertSelection. MEASURED: `
          + `${describePastes(mc.pastes, mc.loggedPastes)}; ${aux} auxclick(s) (the clipboard held `
          + `${JSON.stringify(MIDDLE_CLIP)})`);
      } else {
        no(check('webMiddleClick'), `the middle button in the browser is wrong: ${mc.why.join('; ')}`,
          `the page sent ${JSON.stringify(mc.sent)}, the gateway logged ${JSON.stringify(mc.logs)}; `
          + `${describePastes(mc.pastes, mc.loggedPastes)}; ${aux} auxclick(s)`);
      }
    }

    // ===== pickerClosed: the GATEWAY closes the socket under an open picker ====================
    //
    // LAST, because the socket is gone afterwards. THE GATEWAY SIDE CLOSES, not the page: a text
    // frame over `MAX_MESSAGE_BYTES` (8192, wsserver.ts) is a frame the gateway refuses by sending
    // CLOSE and ending the TCP connection, so the browser's `onclose` runs exactly as it would on a
    // gateway that went away. The witness is the picker's own DOM: its line and its radios.
    {
      const CDP_ALT = 1;
      const pickerUp = () => cdp.eval('document.getElementById("geometry-overlay").hidden === false');
      if (!(await pickerUp())) {
        await press('m', 'KeyM', 77, CDP_ALT);
        await new Promise((r) => { setTimeout(r, 400); });
      }
      const shown = await pickerUp();
      const lineBefore = await cdp.eval('document.getElementById("geometry-status").textContent');
      const sockClosed = () => cdp.eval('window.__tn3270Probe.sock.readyState === 3');
      await cdp.eval("window.__tn3270Probe.sock.send('x'.repeat(9000))");
      for (let waited = 0; waited < 4000 && !(await sockClosed()); waited += 100) {
        await new Promise((r) => { setTimeout(r, 100); });
      }
      await new Promise((r) => { setTimeout(r, 300); });
      const closedNow = await sockClosed();
      const line = await cdp.eval('document.getElementById("geometry-status").textContent');
      const radios = await cdp.eval('document.querySelectorAll("#geometry-choices input[type=radio]").length');
      const disabled = await cdp.eval(
        'document.querySelectorAll("#geometry-choices input[type=radio]:disabled").length');
      const btnDisabled = await cdp.eval(
        'document.querySelector("#geometry-choices > button.geometry-disconnect")?.disabled ?? null');
      const want = 'The connection to the gateway closed; reload to reconnect.';
      if (shown && closedNow && line === want && radios === PICKER_RADIOS && disabled === PICKER_RADIOS && btnDisabled === true) {
        ok(check('pickerClosed'), `the gateway closed the socket and the open picker's line went from `
          + `${JSON.stringify(lineBefore)} to ${JSON.stringify(line)}, with all ${radios} radios disabled`);
      } else {
        no(check('pickerClosed'), 'the picker did not say the gateway closed, or left a choice enabled',
          `picker shown: ${shown}, socket closed: ${closedNow}, line before: `
          + `${JSON.stringify(lineBefore)}, line after: ${JSON.stringify(line)} (want `
          + `${JSON.stringify(want)}), radios: ${radios} (want ${PICKER_RADIOS}), disabled: ${disabled} (want ${PICKER_RADIOS}), `
          + `Disconnect disabled: ${btnDisabled} (want true)`);
      }
    }

    // ===== webOverlayPaste: the gateway's paste mode, default and -nooverlaypaste ===============
    //
    // AFTER pickerClosed, because it navigates away from the shared gateway. One FRESH replay
    // gateway per mode, so each paste starts on the replay's own fresh session and cursor -- the
    // state `integration.test.ts` measured this text against. The warning travels as a `notice`
    // (2026-12-27; an `error` before), which the page draws on the status line. `texts` says it was
    // painted at all; since `texts` keeps everything ever painted, a warning erased by the next
    // frame passed that too, so the default run also reads the page's notice AND its amber pixels
    // AFTER the frame that follows the warning (the probe's `inbound`), then presses Escape.
    {
      const OVERLAY_TEXT = `${'\n'.repeat(23)}AB`;
      const OVERLAY_WARNING = 'paste stopped: reached the last row';
      const replayPaste = async (flags) => {
        let gw;
        let gwOut = '';
        let gwError;
        try {
          gw = spawn(process.execPath, [webMain, '--replay', trace, '--listen', '0', '--log-actions',
            ...flags, '127.0.0.1:3270'], { encoding: 'utf8' });
          gw.on('error', (e) => { gwError = e; });
          gw.stdout.setEncoding('utf8');
          gw.stderr.setEncoding('utf8');
          gw.stdout.on('data', (d) => { gwOut += d; });
          gw.stderr.on('data', (d) => { gwOut += d; });
          let gwUrl;
          for (let waited = 0; waited < 20000 && gwUrl === undefined && gwError === undefined;
            waited += 100) {
            gwUrl = /(https?:\/\/\S+)/.exec(gwOut)?.[1];
            if (gwUrl === undefined) await new Promise((r) => { setTimeout(r, 100); });
          }
          if (gwUrl === undefined) {
            return { why: [`the ${flags.join(' ') || 'default'} replay gateway printed no URL`
              + `${gwError === undefined ? '' : ` (spawn failed: ${gwError.message})`}`], gwOut };
          }
          await cdp.cmd('Page.navigate', { url: gwUrl });
          let ready = false;
          for (let waited = 0; waited < 20000 && !ready; waited += 200) {
            ready = await cdp.eval("typeof window.tn3270 === 'object' "
              + '&& window.__tn3270Probe?.sock?.readyState === 1 '
              + '&& window.__tn3270Probe.lastDrawAt > 0').catch(() => false) === true;
            if (!ready) await new Promise((r) => { setTimeout(r, 200); });
          }
          if (!ready) return { why: ['the page never loaded and drew from the replay gateway'], gwOut };
          // The replay's own frames settle first, as integration.test.ts's `settle()` waits.
          await new Promise((r) => { setTimeout(r, 1500); });
          const textsMark = await cdp.eval('window.__tn3270Probe.texts.length');
          const inboundMark = await cdp.eval('window.__tn3270Probe.inbound.length');
          const logMark = gwOut.length;
          await cdp.eval(`(() => {
            document.body.focus();
            const dt = new DataTransfer();
            dt.setData('text/plain', ${JSON.stringify(OVERLAY_TEXT)});
            document.body.dispatchEvent(new ClipboardEvent('paste',
              { clipboardData: dt, bubbles: true, cancelable: true }));
          })()`);
          const want = `action: ${JSON.stringify({ kind: 'paste', text: OVERLAY_TEXT })}`;
          for (let waited = 0; waited < 4000 && !gwOut.slice(logMark).split('\n').includes(want);
            waited += 100) {
            await new Promise((r) => { setTimeout(r, 100); });
          }
          // The frame after the warning, and the warning itself, have time to arrive and paint.
          await new Promise((r) => { setTimeout(r, 1000); });
          const painted = JSON.parse(await cdp.eval(
            `JSON.stringify(window.__tn3270Probe.texts.slice(${textsMark}))`));
          const inbound = JSON.parse(await cdp.eval(
            `JSON.stringify(window.__tn3270Probe.inbound.slice(${inboundMark}))`));
          const afterFrame = JSON.parse(await cdp.eval(NOTICE_PIXELS_JS));
          await press('Escape', 'Escape', 27);
          await new Promise((r) => { setTimeout(r, 200); });
          const afterKey = JSON.parse(await cdp.eval(NOTICE_PIXELS_JS));
          const logged = gwOut.slice(logMark).split('\n').includes(want);
          return {
            why: logged ? [] : ['the gateway logged no paste action with the text'],
            // WARNED ON THE WIRE OR ON THE CANVAS, either: `painted` is what `fillText` drew (the
            // notice's own draw since 2026-12-27), so a notice that is sent but never drawn must
            // still count as "overlay on" here and fail below as a drawing defect, not as a mode one.
            warned: inbound.includes('notice') || inbound.includes('error')
              || painted.some((t) => t.startsWith(OVERLAY_WARNING)),
            painted, inbound, afterFrame, afterKey, gwOut,
          };
        } finally {
          if (gw !== undefined) {
            gw.kill('SIGKILL');
            if (gw.exitCode === null && gw.signalCode === null) {
              await new Promise((r) => { gw.once('close', r); setTimeout(r, 5000); });
            }
          }
        }
      };
      const on = await replayPaste([]);
      const off = await replayPaste(['-nooverlaypaste']);
      const why = [
        ...on.why.map((w) => `defaults: ${w}`),
        ...off.why.map((w) => `-nooverlaypaste: ${w}`),
        on.why.length > 0 || on.warned ? ''
          : `defaults: the gateway sent and the page painted no ${JSON.stringify(OVERLAY_WARNING)} warning, so overlay is off`,
        off.why.length > 0 || !off.warned ? ''
          : '-nooverlaypaste: the page painted the overlay warning, so the flag did not reach the paste arm',
        // THE WARNING OUTLIVES THE FRAME BEHIND IT (2026-12-27), read only where it was painted.
        on.why.length > 0 || !on.warned
          || (on.inbound.indexOf('notice') >= 0 && on.inbound.indexOf('frame', on.inbound.indexOf('notice')) > 0) ? ''
          : `defaults: the gateway did not send the warning as a notice followed by a frame (inbound ${JSON.stringify(on.inbound)})`,
        on.why.length > 0 || !on.warned
          || (String(on.afterFrame.notice).startsWith(OVERLAY_WARNING) && on.afterFrame.oia > 0 && on.afterFrame.above === 0) ? ''
          : `defaults: AFTER THE FRAME the warning is not on the status line (${JSON.stringify(on.afterFrame)})`,
        on.why.length > 0 || !on.warned || (on.afterKey.notice === null && on.afterKey.oia === 0) ? ''
          : `defaults: a keystroke did not take the warning down (${JSON.stringify(on.afterKey)})`,
        off.why.length > 0 || (off.afterFrame.notice === null && off.afterFrame.oia === 0) ? ''
          : `-nooverlaypaste: a notice is up with no warning (${JSON.stringify(off.afterFrame)})`,
      ].filter((w) => w !== '');
      if (why.length === 0) {
        ok(check('webOverlayPaste'), `a paste of 23 newlines + "AB" was logged by both gateways; `
          + `with the defaults the page painted ${JSON.stringify(on.painted)}, under -nooverlaypaste `
          + `it painted ${JSON.stringify(off.painted)}; with the defaults the wire brought `
          + `${JSON.stringify(on.inbound)} and AFTER THE FRAME the notice was `
          + `${JSON.stringify(on.afterFrame.notice)} with ${on.afterFrame.oia} amber pixels on the OIA `
          + `row, none above; Escape cleared it (${JSON.stringify(on.afterKey.notice)}, ${on.afterKey.oia} amber)`);
      } else {
        no(check('webOverlayPaste'), `the paste mode or its warning did not reach the page: ${why.join('; ')}`,
          `defaults painted ${JSON.stringify(on.painted)}, -nooverlaypaste painted `
          + `${JSON.stringify(off.painted)}; the -nooverlaypaste gateway said ${JSON.stringify(off.gwOut)}`);
      }
    }

    // ===== THE SELECTION EXTRAS: webRightExtend .. webSelectUrl, on their own fixture ==========
    //
    // AFTER pickerClosed, because each run navigates the page to a FRESH replay gateway on
    // `synthetic-selection-extras.trace` (webOverlayPaste's mechanism): one without `-selecturl` for
    // everything but the URL, and one with it. The table's comment says what row 0 holds.
    //
    // THE ACTIVATION MEASUREMENT AT THE END IS RECORDED, NOT ASSERTED: whether Electron's Chromium
    // lets the REAL `window.open` through after the gateway round trip (a popup target appears on
    // the BROWSER session) or blocks it (`popup blocked:` on the status line). It is printed as a
    // `measured` line either way.
    {
      const selxTrace = join(repo, 'packages', 'fixtures', 'traces', 'synthetic-selection-extras.trace');
      const URL_WANT = 'https://example.com/x';
      const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
      /** Run `body` on a page served by a fresh replay gateway of the extras fixture with `flags`. */
      const onExtrasPage = async (flags, body) => {
        let gw;
        let gwOut = '';
        let gwError;
        try {
          gw = spawn(process.execPath, [webMain, '--replay', selxTrace, '--listen', '0', '--log-actions',
            ...flags, '127.0.0.1:3270'], { encoding: 'utf8' });
          gw.on('error', (e) => { gwError = e; });
          gw.stdout.setEncoding('utf8');
          gw.stderr.setEncoding('utf8');
          gw.stdout.on('data', (d) => { gwOut += d; });
          gw.stderr.on('data', (d) => { gwOut += d; });
          let gwUrl;
          for (let waited = 0; waited < 20000 && gwUrl === undefined && gwError === undefined;
            waited += 100) {
            gwUrl = /(https?:\/\/\S+)/.exec(gwOut)?.[1];
            if (gwUrl === undefined) await sleep(100);
          }
          const setup = [];
          if (gwUrl === undefined) {
            setup.push(`the ${flags.join(' ') || 'default'} extras gateway printed no URL`
              + `${gwError === undefined ? '' : ` (spawn failed: ${gwError.message})`}`);
          } else {
            await cdp.cmd('Page.navigate', { url: gwUrl });
            let ready = false;
            for (let waited = 0; waited < 20000 && !ready; waited += 200) {
              ready = await cdp.eval("typeof window.tn3270 === 'object' "
                + '&& window.__tn3270Probe?.sock?.readyState === 1 '
                + '&& window.__tn3270Probe.lastDrawAt > 0').catch(() => false) === true;
              if (!ready) await sleep(200);
            }
            if (!ready) setup.push('the page never loaded and drew from the extras gateway');
            // The replay's own frames settle first, as webOverlayPaste waits.
            await sleep(1500);
          }
          const logs = (mark) => gwOut.slice(mark).split('\n').filter((l) => l !== '');
          const waitLog = async (mark, matches, ms = 3000) => {
            for (let waited = 0; waited < ms && !logs(mark).some(matches); waited += 100) await sleep(100);
            return logs(mark);
          };
          await body({ setup, mark: () => gwOut.length, logs, waitLog });
        } finally {
          if (gw !== undefined) {
            gw.kill('SIGKILL');
            if (gw.exitCode === null && gw.signalCode === null) {
              await new Promise((r) => { gw.once('close', r); setTimeout(r, 5000); });
            }
          }
        }
      };
      /** The selection as `top,left,bottom,right`, or `none`: select.mjs's spelling. */
      const rectNow = async () => {
        const r = JSON.parse(await cdp.eval('JSON.stringify(window.__tn3270SelectedRect())'));
        return r === null ? 'none' : `${r.top},${r.left},${r.bottom},${r.right}`;
      };
      const center = async (row, col) => JSON.parse(await cdp.eval(
        `JSON.stringify(window.__tn3270CellCenter(${row}, ${col}))`));
      const mouse = (type, at, button, buttons, clickCount = 1) => cdp.cmd('Input.dispatchMouseEvent',
        { type, x: at.x, y: at.y, button, buttons, ...(type === 'mouseMoved' ? {} : { clickCount }) });
      /** A real left drag, cell to cell, through a midpoint so the 4 px threshold is passed. */
      const drag = async (r0, c0, r1, c1) => {
        const a = await center(r0, c0);
        const b = await center(r1, c1);
        if (a === null || b === null) return `NO SUCH CELL (${r0},${c0})-(${r1},${c1})`;
        await mouse('mousePressed', a, 'left', 1);
        await mouse('mouseMoved', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 'left', 1);
        await mouse('mouseMoved', b, 'left', 1);
        await mouse('mouseReleased', b, 'left', 0);
        await sleep(250);
        return '';
      };
      /**
       * EVERY keydown AND contextmenu AS THE WINDOW SAW IT AFTER THE RENDERER: a BUBBLE-phase window
       * listener registered after the renderer's (keydown is on `window` too, and same-target
       * listeners run in registration order; the contextmenu prevent is on the canvas, below).
       * So `prevented` is the renderer's decision, not the event as injected.
       */
      const installEventLog = () => cdp.eval(`(() => {
        if (window.__selxEvents !== undefined) return;
        window.__selxEvents = [];
        for (const type of ['keydown', 'contextmenu']) {
          window.addEventListener(type, (e) => {
            window.__selxEvents.push({ type, key: e.key ?? null, button: e.button ?? null, prevented: e.defaultPrevented });
          });
        }
      })()`);
      const eventsSince = async (n) => JSON.parse(await cdp.eval(
        `JSON.stringify(window.__selxEvents.slice(${n}))`));
      const eventCount = () => cdp.eval('window.__selxEvents.length');
      /** Install a recording stub over window.open, returning `fake` (`'null'` for null). */
      const stubOpen = (returns) => cdp.eval(`(() => {
        if (window.__selxRealOpen === undefined) window.__selxRealOpen = window.open;
        window.__selxOpenCalls = [];
        window.__selxFake = ${returns === 'null' ? 'null' : "{ opener: 'harness-opener' }"};
        window.open = (...args) => { window.__selxOpenCalls.push(args); return window.__selxFake; };
      })()`);
      const openState = async () => JSON.parse(await cdp.eval(`JSON.stringify({
        calls: window.__selxOpenCalls,
        fakeOpener: window.__selxFake === null ? 'n/a' : window.__selxFake.opener,
      })`));
      /** Two real clicks on a cell, back to back (well inside 300 ms). */
      const doubleClick = async (row, col) => {
        const a = await center(row, col);
        if (a === null) return `NO SUCH CELL (${row},${col})`;
        for (let i = 1; i <= 2; i += 1) {
          await mouse('mousePressed', a, 'left', 1, i);
          await mouse('mouseReleased', a, 'left', 0, i);
        }
        return '';
      };
      const CUT_REFUSED_X = 'copied, not cut: not connected';
      const SHIFT_RIGHT = () => press('ArrowRight', 'ArrowRight', 39, CDP_SHIFT);
      const ESCAPE = () => press('Escape', 'Escape', 27);

      // ===== the run WITHOUT -selecturl ========================================================
      await onExtrasPage([], async (page) => {
        await installEventLog();

        // ===== webRightExtend ====================================================================
        {
          const why = [...page.setup];
          let first = 'none'; let afterPress = 'none'; let onPress = 'none'; let afterDrag = 'none';
          let prefetched = false; let menus = [];
          if (why.length === 0) {
            const n0 = await eventCount();
            const dragged = await drag(0, 31, 0, 33);
            if (dragged !== '') why.push(dragged);
            first = await rectNow();
            const p = await center(0, 36);
            await mouse('mousePressed', p, 'right', 2);
            await mouse('mouseReleased', p, 'right', 0);
            await sleep(250);
            afterPress = await rectNow();
            // THE RIGHT DRAG, from a fresh left drag: press on (0,34), move to (1,36), release.
            const d2 = await drag(0, 31, 0, 33);
            if (d2 !== '') why.push(d2);
            const mark = page.mark();
            const q = await center(0, 34);
            const q2 = await center(1, 36);
            await mouse('mousePressed', q, 'right', 2);
            await sleep(100);
            onPress = await rectNow();
            await mouse('mouseMoved', { x: (q.x + q2.x) / 2, y: (q.y + q2.y) / 2 }, 'right', 2);
            await mouse('mouseMoved', q2, 'right', 2);
            await mouse('mouseReleased', q2, 'right', 0);
            prefetched = (await page.waitLog(mark, (l) => l.startsWith('selection: '))).some((l) => l.startsWith('selection: '));
            afterDrag = await rectNow();
            menus = (await eventsSince(n0)).filter((e) => e.type === 'contextmenu');
          }
          if (page.setup.length === 0) {
            why.push(...[
              first === '0,31,0,33' ? '' : `the drag left ${first}, not 0,31,0,33 -- a HARNESS setup failure`,
              afterPress === '0,31,0,36' ? '' : `the right press on (0,36) left ${afterPress}, want 0,31,0,36 -- check renderer.ts rightPress`,
              onPress === '0,31,0,34' ? '' : `the right PRESS on (0,34) left ${onPress}, want 0,31,0,34`,
              afterDrag === '0,31,1,36' ? '' : `the right DRAG to (1,36) left ${afterDrag}, want 0,31,1,36 -- check the mousemove listener's right extend`,
              prefetched ? '' : 'the right release asked the gateway for no selection text (no `selection:` line)',
              menus.length >= 2 ? '' : `the two right presses raised ${menus.length} contextmenu event(s), want at least 2 -- nothing to read the prevent from`,
              menus.every((e) => e.prevented) ? ''
                : `a contextmenu event reached the window NOT default-prevented (${JSON.stringify(menus)}) -- check renderer.ts's canvas contextmenu listener`,
            ].filter((w) => w !== ''));
          }
          if (why.length === 0) {
            ok(check('webRightExtend'), `a drag 0,31,0,33 then a right press on (0,36) left ${afterPress}; `
              + `a right drag from (0,34) (${onPress} on the press) to (1,36) left ${afterDrag} and was `
              + `prefetched; all ${menus.length} contextmenu events were default-prevented`);
          } else {
            no(check('webRightExtend'), `the right button does not extend, or the menu is not suppressed: ${why.join('; ')}`,
              `contextmenu events ${JSON.stringify(menus)}`);
          }
        }

        // ===== webShiftArrow =====================================================================
        {
          const why = [...page.setup];
          let grown = 'none'; let cleared = 'none'; let fromCursor = 'none'; let keys = [];
          if (why.length === 0) {
            await ESCAPE();
            const dragged = await drag(0, 31, 0, 33);
            if (dragged !== '') why.push(dragged);
            const n0 = await eventCount();
            await SHIFT_RIGHT();
            await SHIFT_RIGHT();
            await sleep(150);
            grown = await rectNow();
            await ESCAPE();
            await sleep(150);
            cleared = await rectNow();
            await SHIFT_RIGHT();
            await sleep(150);
            fromCursor = await rectNow();
            keys = (await eventsSince(n0)).filter((e) => e.type === 'keydown' && e.key === 'ArrowRight');
            await ESCAPE();
            await sleep(150);
            why.push(...[
              grown === '0,31,0,35' ? '' : `two Shift+Right left ${grown}, want 0,31,0,35`,
              cleared === 'none' ? '' : `Escape left ${cleared} between the two halves -- a HARNESS setup failure`,
              fromCursor === '0,0,0,1' ? '' : `Shift+Right with nothing selected left ${fromCursor}, want 0,0,0,1 (from the cursor at address 0)`,
              keys.length === 3 && keys.every((e) => e.prevented) ? ''
                : `the Shift+Right keydowns were ${JSON.stringify(keys)}, want three, each default-prevented`,
            ].filter((w) => w !== ''));
          }
          if (why.length === 0) {
            ok(check('webShiftArrow'), `two real Shift+Right on the drag 0,31,0,33 left ${grown}; with nothing `
              + `selected one Shift+Right left ${fromCursor}; all three keydowns were claimed`);
          } else {
            no(check('webShiftArrow'), `Shift-arrow growth is wrong: ${why.join('; ')}`);
          }
        }

        // ===== webSelectAll, webEscape, webEscapeUnclaimed =======================================
        {
          const why = { all: [...page.setup], esc: [...page.setup], unclaimed: [...page.setup] };
          let all = 'none'; let afterEsc = 'none'; let afterSecond = 'none';
          let allKey; let escKey; let unclaimedKey;
          if (page.setup.length === 0) {
            const n0 = await eventCount();
            await press('A', 'KeyA', 65, CDP_CTRL | CDP_SHIFT);
            await sleep(150);
            all = await rectNow();
            const n1 = await eventCount();
            await ESCAPE();
            await sleep(150);
            afterEsc = await rectNow();
            const n2 = await eventCount();
            await ESCAPE();
            await sleep(150);
            afterSecond = await rectNow();
            allKey = (await eventsSince(n0)).slice(0, n1 - n0).find((e) => e.type === 'keydown' && e.key === 'A');
            escKey = (await eventsSince(n1)).slice(0, n2 - n1).find((e) => e.type === 'keydown' && e.key === 'Escape');
            unclaimedKey = (await eventsSince(n2)).find((e) => e.type === 'keydown' && e.key === 'Escape');
            why.all.push(...[
              all === '0,0,23,79' ? '' : `Ctrl+Shift+A left ${all}, want 0,0,23,79`,
              allKey?.prevented === true ? '' : `the Ctrl+Shift+A keydown was ${JSON.stringify(allKey)}, want default-prevented`,
            ].filter((w) => w !== ''));
            why.esc.push(...[
              all === '0,0,23,79' ? '' : `there was no whole-screen selection to unselect (${all})`,
              afterEsc === 'none' ? '' : `Escape left ${afterEsc}, want none`,
              escKey?.prevented === true ? '' : `the Escape keydown over a selection was ${JSON.stringify(escKey)}, want default-prevented (claimed)`,
            ].filter((w) => w !== ''));
            why.unclaimed.push(...[
              afterEsc === 'none' ? '' : `the first Escape left ${afterEsc}, so the second did not find nothing selected`,
              afterSecond === 'none' ? '' : `the second Escape left ${afterSecond}`,
              unclaimedKey === undefined ? 'the second Escape never reached the window listener -- a HARNESS fault'
                : (unclaimedKey.prevented === false ? ''
                  : 'Escape with nothing selected was default-prevented -- check the keydown listener\'s '
                    + 'unclaimed-Unselect return above its preventDefault()'),
            ].filter((w) => w !== ''));
          }
          if (why.all.length === 0) {
            ok(check('webSelectAll'), `a real Ctrl+Shift+A selected ${all} and was claimed`);
          } else {
            no(check('webSelectAll'), `Select All is wrong: ${why.all.join('; ')}`);
          }
          if (why.esc.length === 0) {
            ok(check('webEscape'), `a real Escape over ${all} left ${afterEsc} and was claimed`);
          } else {
            no(check('webEscape'), `Unselect is wrong: ${why.esc.join('; ')}`);
          }
          if (why.unclaimed.length === 0) {
            ok(check('webEscapeUnclaimed'), `a real Escape with nothing selected arrived `
              + `(${JSON.stringify(unclaimedKey)}) and was NOT default-prevented`);
          } else {
            no(check('webEscapeUnclaimed'), `Escape with nothing selected is claimed: ${why.unclaimed.join('; ')}`);
          }
        }

        // ===== webCut ============================================================================
        //
        // CONFIRMED: the prefetch is waited for, so `copyByChord` takes the cached path inside the
        // keystroke and `cut` is sent. webCutNotice already reads the refusal's notice after its frame;
        // the half nothing in this file read before is the CLIPBOARD, which is what "a Cut never loses
        // text" means when the cut is refused.
        {
          const why = [...page.setup];
          let r = {};
          if (why.length === 0) {
            const sentinel = 'tn3270-harness-sentinel-cut';
            const written = await cdp.eval(`navigator.clipboard.writeText(${JSON.stringify(sentinel)})
              .then(() => '').catch((e) => String(e))`);
            const mark = page.mark();
            const dragged = await drag(0, 31, 0, 36);
            if (dragged !== '') why.push(dragged);
            await page.waitLog(mark, (l) => l.startsWith('selection: '));
            await sleep(150);
            const inboundMark = await cdp.eval('window.__tn3270Probe.inbound.length');
            const cutMark = page.mark();
            await press('X', 'KeyX', 88, CDP_CTRL | CDP_SHIFT);
            const cutLogs = await page.waitLog(cutMark, (l) => l.startsWith('action: {"kind":"cut"'));
            let inbound = [];
            for (let waited = 0; waited < 4000; waited += 100) {
              inbound = JSON.parse(await cdp.eval(
                `JSON.stringify(window.__tn3270Probe.inbound.slice(${inboundMark}))`));
              const n = inbound.indexOf('notice');
              if (n >= 0 && inbound.indexOf('frame', n) > n) break;
              await sleep(100);
            }
            await sleep(400);
            const pixels = JSON.parse(await cdp.eval(NOTICE_PIXELS_JS));
            const clip = await cdp.eval(
              "navigator.clipboard.readText().then((t) => t).catch((e) => 'REJECTED ' + String(e))");
            const rect = await rectNow();
            r = { written, sentinel, cutLogs, inbound, pixels, clip, rect };
            await ESCAPE();
            await sleep(150);
            why.push(...[
              written === '' ? '' : `the HARNESS could not put its sentinel on the clipboard: ${written}`,
              cutLogs.some((l) => l.startsWith('action: {"kind":"cut"')) ? ''
                : 'the confirmed Cut sent no `cut` (the gateway logged none)',
              // 15d C2 review: the cut carries what was copied, so the gateway can refuse a changed screen.
              cutLogs.some((l) => l.startsWith('action: {"kind":"cut"') && l.includes('"text":"ABCDEF"')) ? ''
                : `the cut does not carry the copied text "ABCDEF" (${JSON.stringify(cutLogs.filter((l) => l.startsWith('action: ')))})`,
              clip === 'ABCDEF' ? '' : `the clipboard holds ${JSON.stringify(clip)}, not "ABCDEF"`
                + (clip === sentinel ? ' (the sentinel: nothing was copied)' : ''),
              pixels.notice === CUT_REFUSED_X && pixels.oia > 0 && pixels.above === 0 ? ''
                : `after the frame the notice is ${JSON.stringify(pixels)}, want ${JSON.stringify(CUT_REFUSED_X)} amber on the OIA row`,
              rect === 'none' ? '' : `the selection survived the Cut (${rect})`,
            ].filter((w) => w !== ''));
          }
          if (why.length === 0) {
            ok(check('webCut'), `a confirmed Ctrl+Shift+X on 0,31,0,36 sent cut, the wire brought `
              + `${JSON.stringify(r.inbound)}, the notice is ${JSON.stringify(r.pixels.notice)} with `
              + `${r.pixels.oia} amber pixels on the OIA row, and the REAL clipboard holds `
              + `${JSON.stringify(r.clip)} over ${JSON.stringify(r.sentinel)}`);
          } else {
            no(check('webCut'), `a refused Cut lost its copy or its notice: ${why.join('; ')}`,
              `inbound ${JSON.stringify(r.inbound)}, the gateway logged ${JSON.stringify(r.cutLogs)}`);
          }
        }

        // ===== webCutEmpty =======================================================================
        //
        // 15d C2 review: a selection that copies as '' -- here the NON-DISPLAY field, whose cells copy
        // as spaces and trim away -- has nothing to lose, so its Cut is confirmed and sends `cut` with
        // text "" rather than asking for "press Cut again" forever. The replay refuses the blanking.
        {
          const why = [...page.setup];
          let r = {};
          if (why.length === 0) {
            const mark = page.mark();
            const dragged = await drag(1, 1, 1, 23);
            if (dragged !== '') why.push(dragged);
            const selLogs = await page.waitLog(mark, (l) => l.startsWith('selection: '));
            await sleep(150);
            const cutMark = page.mark();
            await press('X', 'KeyX', 88, CDP_CTRL | CDP_SHIFT);
            const cutLogs = await page.waitLog(cutMark, (l) => l.startsWith('action: {"kind":"cut"'));
            await sleep(400);
            const notice = await cdp.eval('window.__tn3270Notice()');
            r = { selLogs, cutLogs, notice };
            await ESCAPE();
            await sleep(150);
            why.push(...[
              selLogs.some((l) => l === 'selection: sent 0 chars to the browser') ? ''
                : `the hidden field's prefetch was not '' (${JSON.stringify(selLogs.filter((l) => l.startsWith('selection: ')))}) -- a HARNESS setup failure, or hidden cells leak`,
              cutLogs.some((l) => l.startsWith('action: {"kind":"cut"') && l.includes('"text":""')) ? ''
                : `the empty copy's Cut sent no \`cut\` with text "" (${JSON.stringify(cutLogs.filter((l) => l.startsWith('action: ')))})`,
              notice === CUT_REFUSED_X ? '' : `the notice is ${JSON.stringify(notice)}, want ${JSON.stringify(CUT_REFUSED_X)}`,
            ].filter((w) => w !== ''));
          }
          if (why.length === 0) {
            ok(check('webCutEmpty'), `a Cut over the hidden field (prefetch '') sent cut with text "" and the `
              + `notice is ${JSON.stringify(r.notice)}`);
          } else {
            no(check('webCutEmpty'), `an empty copy cannot be Cut: ${why.join('; ')}`);
          }
        }

        // ===== webSelectAllMidDrag ================================================================
        //
        // 15d C2 review: Select All during a HELD left drag replaces the drag, so the drag's next move
        // must not overwrite it.
        {
          const why = [...page.setup];
          let after = 'none'; let mid = 'none';
          if (why.length === 0) {
            const a = await center(0, 31);
            const b = await center(0, 33);
            const c = await center(1, 36);
            await mouse('mousePressed', a, 'left', 1);
            await mouse('mouseMoved', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 'left', 1);
            await mouse('mouseMoved', b, 'left', 1);
            await sleep(100);
            await press('A', 'KeyA', 65, CDP_CTRL | CDP_SHIFT);
            await sleep(150);
            mid = await rectNow();
            await mouse('mouseMoved', { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 }, 'left', 1);
            await mouse('mouseMoved', c, 'left', 1);
            await mouse('mouseReleased', c, 'left', 0);
            await sleep(250);
            after = await rectNow();
            await ESCAPE();
            await sleep(150);
            why.push(...[
              mid === '0,0,23,79' ? '' : `Ctrl+Shift+A mid-drag left ${mid}, want 0,0,23,79`,
              after === '0,0,23,79' ? '' : `the held drag's next move overwrote Select All: ${after} -- check renderer.ts setSelection ends \`dragging\``,
            ].filter((w) => w !== ''));
          }
          if (why.length === 0) {
            ok(check('webSelectAllMidDrag'), `Select All during a held drag left ${mid}, and after the drag moved and released, ${after}`);
          } else {
            no(check('webSelectAllMidDrag'), `a held drag overrides Select All: ${why.join('; ')}`);
          }
        }

        // ===== webSelectUrlOff ===================================================================
        {
          const why = [...page.setup];
          let st = { calls: [] }; let rect = 'none'; let lines = [];
          if (why.length === 0) {
            await stubOpen('fake');
            await sleep(400);
            const mark = page.mark();
            const clicked = await doubleClick(0, 15);
            if (clicked !== '') why.push(clicked);
            lines = await page.waitLog(mark, (l) => l.startsWith('click 2 at (0,15)'));
            await sleep(500);
            st = await openState();
            rect = await rectNow();
            why.push(...[
              lines.includes('click 2 at (0,15): selected 0,13-0,19') ? ''
                : `the gateway did not log "click 2 at (0,15): selected 0,13-0,19" (logged ${JSON.stringify(lines)})`,
              rect === '0,13,0,19' ? '' : `the double click left ${rect}, want 0,13,0,19 (the word "example")`,
              st.calls.length === 0 ? '' : `window.open was called without -selecturl: ${JSON.stringify(st.calls)}`,
            ].filter((w) => w !== ''));
          }
          if (why.length === 0) {
            ok(check('webSelectUrlOff'), `without -selecturl a double click on (0,15) selected ${rect} and `
              + 'window.open was never called');
          } else {
            no(check('webSelectUrlOff'), `Select URL is not off by default: ${why.join('; ')}`);
          }
        }
      });

      // ===== the run WITH -selecturl ===========================================================
      await onExtrasPage(['-selecturl'], async (page) => {
        const why = [...page.setup];
        let a = { calls: [] }; let aRect = 'none'; let aLines = []; let blocked = {};
        if (why.length === 0) {
          await stubOpen('fake');
          await sleep(400);
          const mark = page.mark();
          const clicked = await doubleClick(0, 15);
          if (clicked !== '') why.push(clicked);
          aLines = await page.waitLog(mark, (l) => l.startsWith('click 2 at (0,15)'));
          await sleep(500);
          a = await openState();
          aRect = await rectNow();
          // THE STUB RETURNING NULL: a popup blocker's answer. A fresh sequence (more than 300 ms on).
          await stubOpen('null');
          await sleep(400);
          const mark2 = page.mark();
          const again = await doubleClick(0, 15);
          if (again !== '') why.push(again);
          await page.waitLog(mark2, (l) => l.startsWith('click 2 at (0,15)'));
          await sleep(500);
          blocked = { ...(await openState()), pixels: JSON.parse(await cdp.eval(NOTICE_PIXELS_JS)) };
          why.push(...[
            aLines.includes('click 2 at (0,15): selected 0,5-0,25') ? ''
              : `the gateway did not log "click 2 at (0,15): selected 0,5-0,25" (logged ${JSON.stringify(aLines)})`,
            aRect === '0,5,0,25' ? '' : `the double click left ${aRect}, want 0,5,0,25 (the URL)`,
            JSON.stringify(a.calls) === JSON.stringify([[URL_WANT, '_blank']]) ? ''
              : `window.open was called ${JSON.stringify(a.calls)}, want exactly [["${URL_WANT}","_blank"]]`,
            a.fakeOpener === null ? ''
              : `the opened window's opener is ${JSON.stringify(a.fakeOpener)}, not null -- check renderer.ts openUrl`,
            JSON.stringify(blocked.calls) === JSON.stringify([[URL_WANT, '_blank']]) ? ''
              : `with the stub returning null window.open was called ${JSON.stringify(blocked.calls)}`,
            blocked.pixels.notice === `popup blocked: ${URL_WANT}` && blocked.pixels.oia > 0 && blocked.pixels.above === 0 ? ''
              : `a null window.open left the notice ${JSON.stringify(blocked.pixels)}, want "popup blocked: ${URL_WANT}" amber on the OIA row`,
          ].filter((w) => w !== ''));
        }
        if (why.length === 0) {
          ok(check('webSelectUrl'), `with -selecturl a double click on (0,15) selected ${aRect}, called `
            + `window.open ${JSON.stringify(a.calls)} and set the returned window's opener to null; `
            + `returning null, it showed ${JSON.stringify(blocked.pixels.notice)} with ${blocked.pixels.oia} `
            + 'amber pixels on the OIA row');
        } else {
          no(check('webSelectUrl'), `Select URL does not open its URL safely: ${why.join('; ')}`);
        }

        // ===== THE ACTIVATION MEASUREMENT: the REAL window.open, no stub ===========================
        //
        // A double click is a real user gesture, and the open runs only after the gateway's `select`
        // comes back -- one WebSocket round trip later. Whether that is still within the gesture's
        // transient activation is what is measured: a new PAGE target on the BROWSER session (seen by
        // `Target.getTargets` before and after) means a window opened; `popup blocked:` means it did
        // not. Any popup is closed again and this page brought back to the front.
        //
        // MEASURED 2026-12-27, twice: the double click OPENED a window (one new page target at
        // https://example.com/x, its openerId this page's, and no notice) -- BUT THE NO-GESTURE
        // CONTROL OPENED ONE TOO. Electron's shell (no `setWindowOpenHandler` in gui/src/main.ts's URL
        // mode) has no popup blocker, so this run cannot say whether a real browser's blocker would let
        // the post-round-trip open through. That question needs Chrome or Firefox, by hand.
        if (page.setup.length === 0) {
          await cdp.eval('window.open = window.__selxRealOpen;');
          await press('Escape', 'Escape', 27);
          await sleep(400);
          const pages = async () => (await browserCdp.cmd('Target.getTargets')).targetInfos
            .filter((t) => t.type === 'page');
          const before = await pages();
          const mark = page.mark();
          const clicked = await doubleClick(0, 15);
          await page.waitLog(mark, (l) => l.startsWith('click 2 at (0,15)'));
          await sleep(2500);
          const after = await pages();
          const opened = after.filter((t) => !before.some((b) => b.targetId === t.targetId));
          const notice = await cdp.eval('window.__tn3270Notice()');
          // THE CONTROL: the same real `window.open` with NO gesture at all (`Runtime.evaluate`'s
          // `userGesture` defaults to false). If THAT opens too, this shell enforces no activation and
          // the line above says nothing about a browser's popup blocker.
          const ungestured = await cdp.eval(`(() => {
            const w = window.open('about:blank#tn3270-no-gesture', '_blank');
            return w === null ? 'null' : 'a window';
          })()`);
          await sleep(1000);
          const afterControl = await pages();
          const controlOpened = afterControl.filter((t) => !after.some((b) => b.targetId === t.targetId)
            && !before.some((b) => b.targetId === t.targetId));
          opened.push(...controlOpened);
          console.log(`measured activation: with the REAL window.open (no stub) a double click on (0,15) `
            + `${clicked === '' ? '' : `(NOT CLICKED: ${clicked}) `}opened ${opened.length - controlOpened.length} new page target(s) `
            + `${JSON.stringify(opened.slice(0, opened.length - controlOpened.length).map((t) => ({ url: t.url, openerId: t.openerId ?? null })))}; `
            + `the page's notice is ${JSON.stringify(notice)}. CONTROL, no gesture: window.open returned `
            + `${ungestured} and ${controlOpened.length} page target(s) appeared`);
          for (const t of opened) {
            await browserCdp.cmd('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
          }
          await cdp.cmd('Page.bringToFront').catch(() => {});
          await sleep(300);
        }
      });
    }

    // ===== THE HOST CHECKS: each its own fake host and SECOND gateway ==========================
    //
    // AFTER pickerClosed, because these navigate the page away from the replay gateway for good.
    // A replay is never in 3270 mode, so only a host can show a click 1, a light pen or a Cursor
    // Select reach the wire.
    const hex = (rec) => (rec === undefined ? '(none)'
      : [...rec].map((b) => b.toString(16).padStart(2, '0')).join(' '));
    /**
     * Start a fake host on `screen`, a gateway on it, navigate this page there and wait for the
     * host's screen to paint; then run `body` and tear both down, whatever `body` did.
     *
     * ONE HOST AND GATEWAY PER CHECK, so no check inherits another's records or keyboard state:
     * an AID locks the keyboard, and a later keypad Cursor Select would then be QUEUED rather
     * than sent, failing the second check for the first one's reason.
     *
     * `body` gets `{ host, ready, why, gwOut, gwSince }`: `ready` is whether a click can be
     * trusted at all, `why` the setup's own failures, already worded, for `body` to report first.
     */
    const onHostPage = async (screen, body) => {
      let host;
      let gw;
      let gwOut = '';
      let gwError;
      // INSIDE THE `try`, both of them, so a throw from either still reaches the `finally` that
      // closes the host and kills the gateway.
      try {
        host = await startHost(screen === undefined ? {} : { screen });
        gw = spawn(process.execPath,
          [webMain, '-insecure', '--listen', '0', `127.0.0.1:${host.port}`], { encoding: 'utf8' });
        // A SPAWN FAILURE EMITS `error` AND MAYBE NEVER `exit`; without a listener it is thrown as
        // an uncaught exception and takes the whole harness down. Recorded and reported instead.
        gw.on('error', (e) => { gwError = e; });
        gw.stdout.setEncoding('utf8');
        gw.stderr.setEncoding('utf8');
        gw.stdout.on('data', (d) => { gwOut += d; });
        gw.stderr.on('data', (d) => { gwOut += d; });
        let gwUrl;
        for (let waited = 0; waited < 20000 && gwUrl === undefined && gwError === undefined;
          waited += 100) {
          gwUrl = /(https?:\/\/\S+)/.exec(gwOut)?.[1];
          if (gwUrl === undefined) await new Promise((r) => { setTimeout(r, 100); });
        }
        if (gwUrl === undefined) {
          throw new Error(`the host gateway printed no URL${gwError === undefined ? ''
            : ` (spawn failed: ${gwError.message})`}:\n${gwOut}`);
        }
        await cdp.cmd('Page.navigate', { url: gwUrl });
        let loaded = false;
        for (let waited = 0; waited < 20000 && !loaded; waited += 200) {
          loaded = await cdp.eval("typeof window.tn3270 === 'object' "
            + '&& window.__tn3270Probe?.sock?.readyState === 1').catch(() => false) === true;
          if (!loaded) await new Promise((r) => { setTimeout(r, 200); });
        }
        // READY MEANS THE HOST'S SCREEN HAS PAINTED, waited on rather than slept for. The host's
        // witness is `screenSentAt()`, when its Erase/Write went to the socket; the page's is the
        // probe's `lastDrawAt`, its latest canvas draw. Both are `Date.now()` on this one machine,
        // so a draw LATER than the send is a paint of that screen's frame or a later one, however
        // late this loop looks -- which a draw COUNT could not say: measured, the screen had often
        // painted before the count was first read, and it then never rose. A short margin covers a
        // second frame from the same write. If a stray repaint (a resize, a blink tick) between the
        // send and the screen's own frame satisfied this early, the screen would land after the
        // click and reset the cursor to its IC, and the record would carry the IC's address -- a
        // FAIL in webClickMovesCursor, never a false pass.
        let sentAt;
        let drewAt = 0;
        let painted = false;
        for (let waited = 0; waited < 10000 && loaded && !painted; waited += 50) {
          sentAt = host.screenSentAt();
          drewAt = await cdp.eval('window.__tn3270Probe.lastDrawAt');
          painted = sentAt !== undefined && drewAt > sentAt;
          if (!painted) await new Promise((r) => { setTimeout(r, 50); });
        }
        const negotiated = sentAt !== undefined;
        if (painted) await new Promise((r) => { setTimeout(r, 200); });
        const why = [
          loaded ? '' : 'the page never loaded from the host gateway with an open socket',
          negotiated ? '' : 'the fake host never sent its screen, so the gateway never negotiated',
          !negotiated || !loaded || painted ? ''
            : `the page painted nothing after the host sent its screen (sent at ${sentAt}, last `
              + `draw at ${drewAt}), so nothing was clicked`,
        ].filter((w) => w !== '');
        const gwSince = (mark) => gwOut.slice(mark).split('\n').filter((l) => l !== '');
        await body({
          host, ready: loaded && negotiated && painted, why, gwOut: () => gwOut, gwSince,
        });
      } finally {
        if (gw !== undefined) {
          gw.kill('SIGKILL');
          if (gw.exitCode === null && gw.signalCode === null) {
            await new Promise((r) => { gw.once('close', r); setTimeout(r, 5000); });
          }
        }
        await host?.close();
      }
    };
    /** Wait, bounded, for `line` in the gateway's output after `mark`. */
    const waitGwLine = async (page, mark, line) => {
      for (let waited = 0; waited < 4000 && !page.gwSince(mark).includes(line); waited += 100) {
        await new Promise((r) => { setTimeout(r, 100); });
      }
    };
    /**
     * Wait, bounded, for the host to hold more than `before` records, then a SETTLE of 500 ms so a
     * second, unwanted record would land too: these checks assert the records EXACTLY, and an
     * extra one sent a moment after the first is a defect they exist to see.
     */
    const waitRecords = async (host, before) => {
      for (let waited = 0; waited < 4000 && host.records().length <= before; waited += 100) {
        await new Promise((r) => { setTimeout(r, 100); });
      }
      await new Promise((r) => { setTimeout(r, 500); });
    };

    // ===== webClickMovesCursor ==================================================================
    await onHostPage(undefined, async (page) => {
      const me = check('webClickMovesCursor');
      const { host } = page;
      const gwMark = page.gwOut().length;
      const clicked = page.ready ? await clickCell(2, 20, 1) : 'NOT CLICKED';
      const CLICK_LINE = 'click 1 at (2,20): moved cursor=180';
      await waitGwLine(page, gwMark, CLICK_LINE);
      const recsBefore = host.records().length;
      if (clicked === '') await press('Enter', 'Enter', 13);
      for (let waited = 0; waited < 4000 && host.records().length <= recsBefore; waited += 100) {
        await new Promise((r) => { setTimeout(r, 100); });
      }
      const gwLines = page.gwSince(gwMark);
      const lastRec = hex(host.records().at(-1));
      const why = [
        ...page.why,
        clicked === '' || clicked === 'NOT CLICKED' ? '' : clicked,
        gwLines.includes(CLICK_LINE) ? ''
          : `the gateway did not log ${JSON.stringify(CLICK_LINE)} -- check resolveClick's click-1 `
            + 'branch in frontend/src/click.ts and the renderer\'s mouseup',
        lastRec === '7d c2 f4' ? ''
          : `the host's last record is ${lastRec}, want 7d c2 f4 (AID Enter at address 180)`,
      ].filter((w) => w !== '');
      if (why.length === 0) {
        ok(me, `against a fake host, a click on (2,20) logged ${JSON.stringify(CLICK_LINE)} and a `
          + `real Enter sent the host a last record of EXACTLY ${lastRec}`);
      } else {
        no(me, `a click does not move the cursor: ${why.join('; ')}`,
          `the host gateway logged ${JSON.stringify(gwLines)}; the host holds `
          + `${host.records().length} record(s), last ${lastRec}`);
      }
    });

    // ===== webLightpen: Ctrl-Shift-click on a SPACE designator sends Select ====================
    //
    // The renderer's own modifier test (`isLightpenPress`) sees the press's ctrlKey and shiftKey,
    // which CDP sets from `modifiers`. The cursor stays at the IC, 481 (`c7 61`): a light pen does
    // not move it, which is also why this record differs from select.mjs's s3270 one only there.
    await onHostPage(LIGHTPEN_SCREEN, async (page) => {
      const me = check('webLightpen');
      const { host } = page;
      const gwMark = page.gwOut().length;
      const recsBefore = host.records().length;
      const clicked = page.ready ? await clickCell(2, 1, 1, CDP_CTRL | CDP_SHIFT) : 'NOT CLICKED';
      const PEN_LINE = 'lightpen at (2,1): sent select';
      const WANT = ['7e c7 61 11 c2 61'];
      if (clicked === '') {
        await waitGwLine(page, gwMark, PEN_LINE);
        await waitRecords(host, recsBefore);
      }
      const gwLines = page.gwSince(gwMark);
      const recs = host.records().map(hex);
      const clickLines = gwLines.filter((l) => l.startsWith('click '));
      const why = [
        ...page.why,
        clicked === '' || clicked === 'NOT CLICKED' ? '' : clicked,
        gwLines.includes(PEN_LINE) ? ''
          : `the gateway did not log ${JSON.stringify(PEN_LINE)} -- check the renderer's `
            + 'light-pen branch (canvas/src/renderer.ts isLightpenPress) and resolveLightpen',
        JSON.stringify(recs) === JSON.stringify(WANT) ? ''
          : `the host's records are ${JSON.stringify(recs)}, want EXACTLY ${JSON.stringify(WANT)} `
            + '(Select AID, cursor at the IC 481, SBA to the field at 161, no data)',
        clickLines.length === 0 ? ''
          : `the gateway ALSO logged ${JSON.stringify(clickLines)}, so the light pen's press or `
            + 'release was taken as an ordinary click as well',
      ].filter((w) => w !== '');
      if (why.length === 0) {
        ok(me, `a Ctrl-Shift-click on (2,1) logged ${JSON.stringify(PEN_LINE)}, no click line, and `
          + `the host received EXACTLY ${JSON.stringify(recs)}`);
      } else {
        no(me, `the light pen did not select: ${why.join('; ')}`,
          `the host gateway logged ${JSON.stringify(gwLines)}; the host holds `
          + `${JSON.stringify(recs)}`);
      }
    });

    // ===== webCursorSelectKeypad: the keypad's CrSel at a cursor a click put there =============
    //
    // A FRESH host and gateway rather than webLightpen's: its Select AID left the keyboard locked,
    // and a locked keyboard QUEUES a Cursor Select instead of sending it. The plain click first,
    // while the keypad is still hidden -- the overlay could otherwise cover the cell.
    await onHostPage(LIGHTPEN_SCREEN, async (page) => {
      const me = check('webCursorSelectKeypad');
      const { host } = page;
      const gwMark = page.gwOut().length;
      const recsBefore = host.records().length;
      const clicked = page.ready ? await clickCell(2, 1, 1) : 'NOT CLICKED';
      const CLICK_LINE = 'click 1 at (2,1): moved cursor=161';
      const CRSEL = 'CrSel';
      const WANT = ['7e c2 61 11 c2 61'];
      let crselVisible = false;
      if (clicked === '') {
        await waitGwLine(page, gwMark, CLICK_LINE);
        await press('k', 'KeyK', 75, CDP_CTRL);
        await new Promise((r) => { setTimeout(r, 600); });
        crselVisible = await cdp.eval(`(() => {
          const b = document.querySelector(${JSON.stringify(`button[data-label="${CRSEL}"]`)});
          return b !== null && b.offsetParent !== null;
        })()`);
        if (crselVisible) {
          await clickCenter(`button[data-label="${CRSEL}"]`);
          await waitRecords(host, recsBefore);
        }
      }
      const gwLines = page.gwSince(gwMark);
      const recs = host.records().map(hex);
      const why = [
        ...page.why,
        clicked === '' || clicked === 'NOT CLICKED' ? '' : clicked,
        gwLines.includes(CLICK_LINE) ? ''
          : `the gateway did not log ${JSON.stringify(CLICK_LINE)}, so the cursor was not put on `
            + 'the field first',
        clicked !== '' || crselVisible ? ''
          : `Ctrl+K did not show a clickable ${CRSEL} button on the keypad`,
        JSON.stringify(recs) === JSON.stringify(WANT) ? ''
          : `the host's records are ${JSON.stringify(recs)}, want EXACTLY ${JSON.stringify(WANT)} `
            + '(Select AID, cursor 161, SBA to the field at 161, no data) -- check core '
            + 'session.ts perform\'s cursorSelect case',
      ].filter((w) => w !== '');
      if (why.length === 0) {
        ok(me, `a click on (2,1) logged ${JSON.stringify(CLICK_LINE)}, and the keypad's ${CRSEL} `
          + `sent the host EXACTLY ${JSON.stringify(recs)}`);
      } else {
        no(me, `the keypad's Cursor Select did not select: ${why.join('; ')}`,
          `the host gateway logged ${JSON.stringify(gwLines)}; the host holds `
          + `${JSON.stringify(recs)}`);
      }
    });

    /**
     * A RENDERER EXCEPTION IS A FAILURE EVEN IF EVERY CHECK ABOVE PASSED.
     *
     * `browser-shot.mjs` makes this part of its pass condition and for the same reason: a
     * module that threw halfway can leave enough of the page working to satisfy a specific
     * assertion. `renderer[3]` is main's forwarding of a console ERROR
     * (`gui/src/main.ts`'s `console-message` hook).
     *
     * ONE EXCLUSION, AND IT IS NOT THE PRODUCT'S. Electron's own sandbox bundle logs
     * `startupData is null` on every URL-mode run in this environment, because there is no
     * preload in that mode -- measured on every probe written for this task, and present in
     * phase one's runs too. Matched narrowly by its own text so a real renderer error cannot hide
     * behind it.
     */
    const rendererErrors = childOut.split('\n')
      .filter((l) => l.startsWith('renderer[3]'))
      .filter((l) => !l.includes('sandboxed_renderer.bundle.js script failed to run')
        && !l.includes("Cannot destructure property 'preloadScripts'"));
    if (rendererErrors.length > 0) {
      bad += 1;
      console.log('FAIL     the renderer logged errors during phase two');
      for (const l of rendererErrors) console.log(`         ${l}`);
    }
  } catch (err) {
    bad += 1;
    console.log(`FAIL     phase two could not be driven: ${err.message}`);
    process.stdout.write(childOut);
  } finally {
    cdp?.close();
    browserCdp?.close();
    child?.kill('SIGKILL');
    // WAITED FOR, bounded, as `browser-lan-copy.mjs`'s cleanup is. MEASURED 2026-11-03: a leak
    // count taken right after this harness exited still saw 2 `electron` processes on their way
    // out, gone a moment later. Waiting for `close` makes "nothing left" true when the totals print,
    // and stops the browser writing into `profile` after it is removed.
    if (child !== undefined && child.exitCode === null && child.signalCode === null) {
      await new Promise((r) => { child.once('close', r); setTimeout(r, 5000); });
    }
    rmSync(profile, { recursive: true, force: true });
    rmSync(downloadDir, { recursive: true, force: true });
  }

  /**
   * EVERY CHECK IN THE TABLE MUST HAVE REPORTED. Without this, a `throw` partway through -- or an
   * early `return` added later -- would leave the untouched checks counted as neither pass nor
   * fail, and the total below would read as a pass on a run that stopped early. The same
   * zero-length false-green family `CASES` guards against.
   */
  for (const c of TRANSFER_CHECKS) {
    if (!done.has(c.name)) {
      bad += 1;
      console.log(`FAIL     ${c.name}: never ran, so it proves nothing`);
      console.log(`         what it should have checked: ${c.what}`);
      console.log(`         the mutant it exists to kill: ${c.mutant}`);
    }
  }
  return bad;
}

/** The gateway, started here and torn down in the `finally` below whatever happens. */
const server = spawn(process.execPath, [webMain, ...SERVER_ARGV], { encoding: 'utf8' });
let serverOut = '';
server.stdout.setEncoding('utf8');
server.stderr.setEncoding('utf8');
server.stdout.on('data', (d) => { serverOut += d; });
server.stderr.on('data', (d) => { serverOut += d; });

let failed = 0;
/**
 * Phase two's tally, and whether it ran at all.
 *
 * TWO VARIABLES AND NOT ONE, because `0` is ambiguous: it is both "every check passed" and "the
 * phase never started". The second reading is reachable -- anything thrown above reaches the
 * `finally` and skips the call -- and a run that printed `7/7` for a phase that did nothing is
 * precisely the stale-zero false green the rest of this file guards against.
 */
let transferFailures = 0;
let transferRan = false;
try {
  /**
   * Wait for the URL the gateway prints rather than sleeping: a fixed sleep is either a flake or a
   * waste, and the line carries the kernel-chosen PORT and the token, neither predictable.
   */
  const url = await new Promise((resolveP, rejectP) => {
    const timer = setTimeout(
      () => rejectP(new Error(`the gateway printed no URL:\n${serverOut}`)), 20000);
    server.on('exit', (code) => {
      clearTimeout(timer);
      rejectP(new Error(`the gateway exited ${code} before serving:\n${serverOut}`));
    });
    const check = () => {
      const m = /(https?:\/\/\S+)/.exec(serverOut);
      if (m !== null) { clearTimeout(timer); resolveP(m[1]); }
    };
    server.stdout.on('data', check);
    check();
  });

  /**
   * ASYNC `spawn`, NOT `spawnSync`, AND THAT IS WHAT MAKES THIS HARNESS WORK AT ALL.
   *
   * MEASURED on `browser-keys.mjs` and it cost an hour there: `spawnSync` BLOCKS THE EVENT LOOP,
   * so while the browser runs this process cannot service the `data` events carrying the
   * gateway's output. The bytes sit in the pipe, `spawnSync` returns, and the code below reads
   * `serverOut` seeing only what was written before the browser started -- reporting the product
   * broken while it was fine. ANY harness that reads one child's pipe while synchronously
   * spawning another has this bug.
   */
  let timedOut = false;
  const result = await new Promise((resolveP) => {
    const child = spawn(electron, [guiMain, ...ELECTRON_ARGV], {
      env: guiEnv({
        TN3270_GUI_URL: url,
        TN3270_GUI_KEYS: SHOW_KEYPAD,
        TN3270_GUI_CLICKS: labels,
        // The settle before the first click, and it is also what `maybeSendKeys` waits before the
        // chord. Generous because the page has to fetch five modules over HTTP and build 48
        // buttons before anything is clickable.
        TN3270_GUI_KEYS_MS: '2500',
      }),
    });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 120000);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolveP({ error, stdout: out, stderr: err, status: null, signal: null });
    });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolveP({
        stdout: out, stderr: err, status, signal,
        ...(timedOut ? { error: new Error('the browser did not finish within 120s') } : {}),
      });
    });
  });

  /**
   * Then WAIT for the gateway's own account to arrive, bounded. Even with the loop free, the
   * server's last writes land on a later turn than the browser's exit -- two processes, two pipes,
   * no ordering between them.
   */
  const actionLines = () => serverOut.split('\n').filter((l) => l.startsWith('action: '));
  for (let waited = 0; waited < 4000 && actionLines().length < expected.length; waited += 50) {
    await new Promise((r) => { setTimeout(r, 50); });
  }

  const stdout = result.stdout ?? '';
  const bail = (why) => {
    console.log(`FAIL ${why}`);
    // MEASURED in the GUI harness: a missing `electron` gives ENOENT with BOTH streams empty, so
    // without this line a failed launch's whole account of itself is the headline above.
    if (result.error !== undefined) console.log(`     ${result.error.message}`);
    process.stdout.write(stdout);
    process.stderr.write(result.stderr ?? '');
    console.log('--- gateway output ---');
    process.stdout.write(serverOut);
    failed = 1;
  };

  // THREE ORDERED BAILS -- error, then signal, then status -- because a SIGSEGV gives
  // `status=null, signal='SIGSEGV'` with stdout INTACT, and a bare `status !== 0` check once let a
  // crashed client score a pass in this repo.
  if (result.error !== undefined) bail('the browser did not run');
  else if (result.signal !== null) bail(`the browser died on ${result.signal}`);
  else if (result.status !== 0) bail(`the browser exited ${result.status}`);
  else if (/clicks: NO KEYPAD WINDOW/.test(stdout)) {
    bail('the click seam found no keypad window at all');
  } else if (/clicks: NO BUTTON/.test(stdout)) {
    // ITS OWN BAIL, because the diagnosis is specific: the overlay was not VISIBLE (so `Ctrl+K`
    // never reached the client-side interception, or the page failed to load it) or the label is
    // not in the table. Either is a different failure from a wrong action.
    bail('the overlay had no clickable button -- did Ctrl+K open it?');
  } else if (/clicks: PROBE FAILED/.test(stdout)) {
    bail('the click probe threw, which means the page did not build its keypad');
  } else if (!stdout.includes('clicks: sent')) {
    // THE SEAM-RAN CHECK. Without it a run in which `TN3270_GUI_CLICKS` was ignored entirely --
    // which is exactly what URL mode did before this feature -- would compare zero against zero
    // somewhere and look green.
    bail('the client never ran the clicks seam, so nothing was clicked');
  } else {
    const actual = actionLines().map((l) => canon(JSON.parse(l.slice('action: '.length))));
    const want = expected.join('\n');
    const got = actual.join('\n');
    if (want === got) {
      console.log(`ok       ${CASES.length} buttons, ${actual.length} actions in order, over a WebSocket`);
      console.log(`         labels clicked: ${labels}`);
    } else {
      console.log('FAIL the gateway applied a different sequence than the clicks should produce');
      for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
        if (expected[i] !== actual[i]) {
          console.log(`     position ${i}`);
          console.log(`     expected ${expected[i] ?? '(nothing)'}`);
          console.log(`     actual   ${actual[i] ?? '(nothing)'}`);
        }
      }
      process.stdout.write(stdout);
      console.log('--- gateway output ---');
      process.stdout.write(serverOut);
      failed = 1;
    }
  }

  /**
   * PHASE TWO, ALWAYS RUN, even when phase one failed.
   *
   * Not short-circuited on `failed`, deliberately: the two phases drive different things -- one
   * the keypad's clicks over the wire, the other the transfer form's own behavior -- and a
   * reader diagnosing a broken page is better served by both accounts than by the first one and
   * silence. It also keeps the final count honest about how many checks EXIST.
   */
  transferFailures = await runTransferPhase(url);
  transferRan = true;
} finally {
  server.kill('SIGKILL');
}

/**
 * THE COUNT, WITH BOTH PHASES NAMED SEPARATELY.
 *
 * Phase one is one assertion over nine clicks -- the whole ordered sequence compared at once --
 * so it is not nine out of nine of anything and is not reported as a fraction. Phase two is a
 * table, so it is. A single blended number would hide which half regressed.
 */
const transferPassed = TRANSFER_CHECKS.length - transferFailures;
console.log(`\nkeypad clicks: ${failed === 0 ? 'ok' : 'FAILED'} (${CASES.length} buttons, one ordered sequence)`);
console.log(`transfer form: ${transferPassed}/${TRANSFER_CHECKS.length} checks`
  + `${transferRan ? '' : '  (PHASE TWO NEVER RAN)'}`);
// `!transferRan` IS ITS OWN FAILURE. A `throw` above reaches the `finally` and skips the call, so
// without this the line above would print `7/7` for a phase that never started -- `transferFailures`
// is 0 until it is assigned, which is the stale-zero shape this repo has recorded before.
process.exit(failed !== 0 || transferFailures > 0 || !transferRan ? 1 : 0);
