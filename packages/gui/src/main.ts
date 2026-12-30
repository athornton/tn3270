import {
  app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, screen, shell,
} from 'electron';
import { fileURLToPath } from 'node:url';
import { writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import {
  resolve, ConnectCanceledError, OversizeError, TerminalTypeError, KNOWN_MODELS,
  isColorModel, withColorMode,
  type GeometrySetting, type Session, type Size,
} from '@tn3270/core';
import {
  answerInfoFlag, monoModelNotice, versionText, windowTitle, nodePrefsFs, savePrefs, GUI_PREF_KEYS,
  applyAction, describeConnectError, describeTlsError,
  resolveScheme,
  startTransfer, transferCommand, DEFAULT_TLS, DEFAULT_SCHEME, SCHEME_NAMES,
  hostsFilePath, hostsMessage, hostsSeamLine, loadHostsFile, nodeHostsFs,
  newClickState, parseCharClass, DEFAULT_CHAR_CLASS,
  type Action, type GeometryChoice, type HostEntry, type HostsLoad, type PasteModes, type PrintOptions,
  type TlsRemedy,
} from '@tn3270/frontend';
import { nodePrintIo, nodeTransferFiles } from '@tn3270/node-files';
import {
  drawList, blankColumns, extractText, readAtlas, DEFAULT_FONT, FONT_NAMES, NOTICE_BACKGROUND_RGB,
  type FontName,
} from '@tn3270/canvas';
import { buildSession, printGeometryNotices, USAGE, UsageError, type GuiArgs } from './args.js';
import {
  connectModels, dialogLists, modelKey, parseConnectSeam, planStartup, submitConnect, withoutIndex,
  type DialogInit, type SeamForm,
} from './connectDialog.js';
import { readRecent, recordRecent, RECENT_FILE, type RecentHost } from './recentHosts.js';
import { makeConnector, type DialogConnector } from './connectAttempt.js';
import { measureAuto, windowScale } from './measure.js';
import { parseKeySpec, type KeySpec } from './keyspec.js';
import {
  buildMenuTemplate, modelMenuStates, applyChoiceStates, optionsMenuStates, viewMenuStates, fileMenuStates,
  codePageMenuStates, pasteChordRoute,
  type FileMenu, type GeometryMenu, type MenuHandlers, type OptionsMenu, type ViewMenu,
} from './menu.js';
import { currentScale, targetScale, type Appearance } from './viewScale.js';
import { atlasCells, viewStep, type Drawn } from './fontLadder.js';
import { createTransferController, saveDialogOptions, suggestedNameFrom } from './transferWindow.js';
import { layoutFor } from './appRoot.js';
import { userArgv } from './electronSwitches.js';
import { aboutCodePage, aboutFont, aboutModel, aboutText } from './about.js';
import { applyGuarded, isActionShaped } from './actionFunnel.js';
import { handleCut, handleMouseAction, openUrl } from './mouseActions.js';
import { applyMenuGeometry, callRenderer, type RendererCallDeps } from './menuActions.js';
import { handleInsertSelection, pasteFrom, type PasteDeps } from './insertSelection.js';
import {
  guiEffectiveArgv, guiPrefsToSave, menuPickPage, startupAppearance, startupHostsfile, startupModel, startupNoOther,
} from './guiPrefs.js';
import { commandLineTls, loginNotice, resolveStartup } from './startupHosts.js';
import { quitOnChord } from './quitChord.js';
import { probeLine } from './probe.js';
import { describeFileError } from './seamFile.js';
import { printScreen, ScreenSaver } from './screenSave.js';

/**
 * Electron main: the Session, the socket and the window live here.
 *
 * CTRL-] QUITS, AND THAT IS NOT A STYLE CHOICE. Ctrl-C is the Clear AID -- a 3270 user
 * needs it constantly to dismiss VM's MORE... state -- so the usual instinct for escaping
 * cannot be the way out, and an undocumented alternative is no alternative. The TUI has
 * the same binding; `BINDING_INTENT` in `@tn3270/frontend` records it for both.
 *
 * ## THREE THINGS THAT ARE NOT NEGOTIABLE ON THIS BOX
 *
 * Measured 2026-08-28, written up in docs/live-testing.md under *Electron headless
 * re-verification*:
 *
 *  - `--no-sandbox`: Chromium's sandbox wants privileges this box does not grant.
 *  - `--disable-gpu`: there is no GL at all (`GLX is not present`), and WITHOUT this a
 *    `show: false` window HANGS rather than failing -- a stall, not an error, the same shape
 *    as the TLS trap.
 *  - `useContentSize: true`, below: `capturePage()` returns the CONTENT area, so a 400x200
 *    window otherwise yields a 400x173 image and every screenshot golden silently depends on
 *    window chrome height, which will not reproduce on a Mac.
 *
 * ## FAILURES GO IN THE WINDOW, NOT ONLY TO stderr
 *
 * Someone who double-clicked a `.app` never sees a console. `describeTlsError` exists so
 * every TLS failure names the flag that fixes it -- and against Hercules the common case is
 * a plaintext host, where a default-TLS attempt HANGS rather than refusing, so the message
 * pointing at `-insecure` is the difference between a diagnosis and a mystery.
 */
const here = dirname(fileURLToPath(import.meta.url));
/**
 * Where this run's documents, preloads and atlas are. EVERY file this process hands to Electron
 * goes through `layout`, never through `join(here, ...)` -- the unbundled `dist/` and the esbuild
 * bundle `app/` disagree about where the HTML lives, and one call site left on `join` would be a
 * window that loads in the monorepo and is blank in the shipped app. `appRoot.ts` has the rule.
 */
const layout = layoutFor(here);

// `ELECTRON_SWITCHES` and the `--user-data-dir=` rule: electronSwitches.ts.

/**
 * The test seams, read ONCE for the whole process.
 *
 * THREE PLACES ASK "IS THE KEYS SEAM ACTIVE?" -- the action log's privacy gate,
 * `maybeSendKeys` and `quitIfKeysOnly`. When each re-read `process.env` with its own inline
 * emptiness check they agreed only by coincidence: a later edit to what counts as empty
 * (treating `' '` as unset, say) would have moved one gate and left the others, and one of
 * them is the gate that keeps a typed password off stdout. The environment cannot change
 * under a running process, so reading it once is not a cache with an invalidation problem --
 * the action log already relied on exactly that.
 *
 * EMPTY STRING MEANS ABSENT throughout, so `TN3270_GUI_SHOT=` behaves as not setting it.
 */
const SEAM = Object.freeze({
  /** Chord specs for `maybeSendKeys`, comma-separated Accelerator names. */
  keys: process.env['TN3270_GUI_KEYS'] ?? '',
  /** A recorded trace to paint instead of dialling a host. */
  replay: process.env['TN3270_GUI_REPLAY'] ?? '',
  /** Where `maybeCapture` writes its PNG. */
  shot: process.env['TN3270_GUI_SHOT'] ?? '',
  /** How long to let the host paint before capturing. */
  shotMs: Number(process.env['TN3270_GUI_SHOT_MS'] ?? '2500'),
  /** How long to let the host paint before typing -- a FLOOR applies; see `maybeSendKeys`. */
  keysMs: Number(process.env['TN3270_GUI_KEYS_MS'] ?? '1200'),
  /**
   * A FOURTH TEST SEAM: `TN3270_GUI_URL=http://127.0.0.1:PORT/?t=TOKEN` loads a URL instead of
   * this package's own `index.html`, and creates NO `Session` at all.
   *
   * It exists so the WEB gateway's served page can be driven by a real browser with real key
   * events, which is the one thing no test in `packages/web` can reach: vitest has no DOM, and
   * `bridgecore.test.ts` deliberately injects a fake socket. Pointing this Electron shell at the
   * gateway exercises the served `bridge.js`, the WebSocket hop and the renderer's own `keydown`
   * listener in one path.
   *
   * WHY IT SKIPS EVERYTHING ELSE: in this mode the PAGE's bridge owns the protocol. A `Session`
   * here would be a second, unrelated 3270 connection whose frames nothing displays, and the
   * atlas would be sent over an IPC channel the served page does not listen on. So this returns
   * before argv parsing, before `buildSession` and before `readAtlas` -- and takes no host
   * argument, which is also what keeps it unable to dial anything.
   */
  url: process.env['TN3270_GUI_URL'] ?? '',
  /**
   * `TN3270_GUI_SIZE=720x350` sets the CONTENT size, and it is meaningful only alongside `url`.
   *
   * On the normal path the window sizes itself from the first draw list, because main computes that
   * list. In URL mode main sees no frames at all -- the page does -- so the window would stay at its
   * 800x600 default, `renderer.ts` would center a 720x350 drawing inside it, and a capture would
   * differ from the GUI golden by a black border alone. That is a difference in the HARNESS's
   * geometry rather than in anything drawn, which is the least interesting reason for a golden to
   * fail. `browser-shot.mjs` reads the size out of the golden PNG itself, so the golden defines the
   * geometry rather than a constant repeated somewhere else.
   */
  size: process.env['TN3270_GUI_SIZE'] ?? '',
  /**
   * A FIFTH TEST SEAM: `TN3270_GUI_CLICKS='PF1,PA2,SysRq'` clicks keypad buttons by LABEL.
   *
   * Labels, not coordinates. A coordinate list would be a second copy of the layout, and it would
   * pass while the layout was wrong -- which is the one thing this seam exists to catch. Main finds
   * the labeled button in the keypad window's DOM and calls its real `.click()`, so the browser
   * does its own hit testing and the same listener a real press runs is the one that fires; see
   * `maybeSendClicks` below for the mechanism in full.
   *
   * IT DOES NOT IMPLY THE KEYPAD, and the plan for it said it did -- so this is written down rather
   * than left as an omission. `clicks.mjs` shows the keypad with `TN3270_GUI_KEYS=Ctrl+K`, which
   * proves the chord and the click path in one run, and a second on-switch here would be wrong.
   * So the caller opens the keypad; this seam only clicks.
   *
   * REWRITTEN 2026-10-06, when the keypad became a real HTML window: a per-window `showKeypad`
   * flag, a `list.keypad` canvas region and `__tn3270ButtonCenter`'s coordinates for `hitTestAt`
   * are all gone, along with the `sendInputEvent` `mouseDown`/`mouseUp` pair this comment used to
   * describe. `Ctrl-K` now opens a separate `BrowserWindow` of real HTML controls, and a DOM
   * button has no canvas coordinates to aim at.
   */
  clicks: process.env['TN3270_GUI_CLICKS'] ?? '',
  /**
   * AN EIGHTH TEST SEAM: `TN3270_GUI_SELECT='0,0,0,9'` drags from one cell to another and copies.
   *
   * `top,left,bottom,right` in CELLS, NOT PIXELS, for exactly the reason `TN3270_GUI_CLICKS` takes
   * labels: a pixel list would be a second copy of the geometry that would pass while the geometry
   * was wrong. Main asks the RENDERER to turn cells into viewport pixels
   * (`__tn3270CellCenter`, the inverse of the renderer's own `cellAt`), then drives real Chromium
   * mouse events through them -- so `mousedown`, `mousemove`, `cellAt`, the highlight,
   * `__tn3270Copy`, `sendAction`, the IPC hop, `extractText` and `clipboard.writeText` are ALL
   * under test. A seam that called `extractText` directly would skip precisely the plumbing that
   * has never run.
   *
   * THIS IS THE ONLY COVER THE SELECTION GESTURE HAS. `renderer.ts` throws at module load outside
   * a browser and the barrel does not export it, so no vitest file can execute a line of the
   * gesture -- the same argument the chord and click seams won.
   */
  select: process.env['TN3270_GUI_SELECT'] ?? '',
  /**
   * AN ELEVENTH TEST SEAM: `TN3270_GUI_CLICK='row,col,n'` clicks a CELL `n` times (1-3) and copies.
   * NOT `TN3270_GUI_CLICKS` above, which clicks keypad buttons by label; this one is the terminal's
   * own mouse (15d piece A). An optional fourth field, one or more of `frame`, `enter` and
   * `lightpen` joined by `+`: `frame` repaints between the last press and its release, `enter`
   * types Enter after the clicks, `lightpen` holds Ctrl+Shift on every press and release (15d
   * piece B). See `maybeClick` for the mechanism.
   */
  click: process.env['TN3270_GUI_CLICK'] ?? '',
  /**
   * A TWELFTH TEST SEAM: `TN3270_GUI_MIDDLE='row,col[,extras]'` seeds PRIMARY and CLIPBOARD with
   * two different texts, then pastes one of them the way an operator would: a middle press and
   * release on a CELL (the default), a Shift-Insert keystroke (`shiftinsert[,extras]`) or Edit ->
   * Paste's menu item (`menu[,extras]`). 15d piece C1; see `maybeMiddle` for the mechanism. Runs
   * after `TN3270_GUI_CLICK`, so a click there can place the cursor first.
   */
  middle: process.env['TN3270_GUI_MIDDLE'] ?? '',
  /**
   * A SIXTH TEST SEAM: `TN3270_GUI_TRANSFER='localFile=/tmp/f,hostFile=A.B,submit'` drives the transfer
   * window without a mouse.
   *
   * Comma-separated steps, applied in order, so one variable expresses a whole scenario and the
   * harness needs no IPC of its own. Like `TN3270_GUI_CLICKS` it names WHAT to do rather than where
   * to click: a coordinate list would be a second copy of the layout and would pass while the
   * layout was wrong.
   *
   * ITS PRESENCE IS WHAT OPENS THE WINDOW, and the plan for this seam had an `open` STEP instead --
   * which nothing would have consumed. Its loop skipped `open` with "already open" while nothing in
   * this file had opened anything, so the whole scenario would have printed nothing at all. One
   * fact, one place.
   *
   * A STEP THIS FILE DOES NOT RECOGNIZE IS REPORTED, not ignored, the same way `clicks: NO BUTTON`
   * reports a label that is not in the layout: a typo would otherwise present as a field that never
   * got set, which reads as a broken form.
   */
  transfer: process.env['TN3270_GUI_TRANSFER'] ?? '',
  /**
   * What the native file dialog should return, INSTEAD OF SHOWING.
   *
   * Separate from `transfer` above because it substitutes a MODAL, and a modal nobody can click
   * does not fail -- it HANGS, which is the failure shape this project has met in four other
   * places. Empty means show the real dialog.
   *
   * ONE VALUE FOR BOTH DIRECTIONS, which is honest about what it is: a stub for a chooser, not a
   * model of one. A scenario that needed an Open and a Save to answer differently would need two
   * variables, and no scenario does.
   */
  transferPath: process.env['TN3270_GUI_TRANSFER_PATH'] ?? '',
  /**
   * `TN3270_GUI_SCREEN_PATH=/tmp/s.txt`: what Save Screen Contents' save dialog returns (both the
   * one-shot and the continuous item), INSTEAD OF SHOWING (15e piece A), for `transferPath`'s
   * reason: a modal nobody can click hangs the harness. Its own variable rather than
   * `transferPath`, so a scenario can drive a transfer and a screen save in one run. Empty shows
   * the dialog. A seam run does NOT exercise the dialog, its default path, its filters or
   * `chooseFile`'s destroyed-window check.
   */
  screenPath: process.env['TN3270_GUI_SCREEN_PATH'] ?? '',
  /**
   * `TN3270_GUI_PRINT_CAPTURE=/tmp/p.html`: Print Screen writes the page it would print here, says
   * `print: captured N bytes` on stdout, and prints nothing (15e piece A). Electron cannot print
   * under Xvfb with nobody to answer the system dialog. The HTML is half of what decides the
   * page; the print options (`printBackground`) are the other half, and this seam never reaches
   * them. Empty prints for real. A seam run does NOT exercise the hidden BrowserWindow, `loadURL`,
   * the print options or the `printing` one-at-a-time guard.
   */
  printCapture: process.env['TN3270_GUI_PRINT_CAPTURE'] ?? '',
  /**
   * A SEVENTH TEST SEAM: `TN3270_GUI_KEYS='wait:CP READ,l,o,g,o,n,Enter'` makes a `wait:TEXT`
   * step in the KEYS list block until the host has painted TEXT on the screen.
   *
   * ## WHY THE KEYS SEAM COULD NOT DRIVE A LIVE HOST WITHOUT THIS
   *
   * `maybeSendKeys` waits a FIXED `keysMs` and then sends each chord 150ms apart. That is right
   * for a replay, which paints synchronously, and wrong for a host: `docs/live-testing.md`'s own
   * rule is that every step waits for TEXT THE HOST SENT, because the keyboard is locked until
   * the host writes and anything typed early is correctly REFUSED. The failure is a stall rather
   * than an error -- the keys all "succeed", the screen never advances, and the run burns its
   * timeout looking like a broken client. `live-drive.py` has driven the TUI this way since
   * 2026-08-25; the GUI is the one front end that had no equivalent, which is why no transfer had
   * ever been driven from its window against a real host.
   *
   * ## IT IS A STEP IN THE KEYS LIST, NOT A SEPARATE VARIABLE
   *
   * A second variable would have to express WHICH key each wait precedes, i.e. re-encode the
   * ordering the keys list already has. Reusing the list keeps one ordering in one place --
   * the same argument `SEAM.transfer`'s docstring makes for putting a whole scenario in one
   * variable.
   *
   * ## HOW LONG, AND WHAT A TIMEOUT MEANS
   *
   * `TN3270_GUI_WAIT_MS` per wait, default 40000 to match `live-drive.py`'s `STEP_TIMEOUT`.
   * **A WAIT THAT TIMES OUT FAILS THE RUN** -- it does not proceed hopefully. A seam that gave up
   * quietly and typed anyway would produce exactly the stall-dressed-as-success this seam exists
   * to remove, and the subsequent keys would be refused by a locked keyboard with nothing saying
   * why.
   *
   * ## WHAT IT MATCHES ON, AND THE ONE THING IT MUST NOT PRINT
   *
   * The RESOLVED screen text (`resolve(snapshot).map(c => c.text)`), which is what the operator
   * sees -- not the draw list, and not the OIA. Matching is a plain substring on a
   * whitespace-collapsed copy, because a 3270 screen pads with blanks and a phrase can straddle a
   * field boundary.
   *
   * **`|` SEPARATES ALTERNATIVES, and the first one found wins.** `wait:CP READ|VM/370` is needed
   * rather than convenient: VM has TWO legal entry states and which one appears is not under the
   * harness's control. A fresh connection paints the `VM/370` banner; a HELD account **reconnects
   * and lands at `CP READ` with no banner at all** (`docs/live-testing.md`: "a held account
   * reconnects and lands you at `CP READ`"). MEASURED on the first live run of
   * `live-transfer.py`, which timed out on `VM/370` for exactly this reason after its own previous
   * attempt had left CMSUSER held. `live-drive.py` has always passed a LIST of needles per step
   * for the same reason; this is that, in one string.
   *
   * A `|` in a needle is therefore not matchable, which costs nothing: these are host prompts.
   *
   * **THE SEARCH TEXT IS ECHOED; THE SCREEN IS NEVER ECHOED.** A wait for `PASSWORD` is fine to
   * print -- the harness chose it -- but the screen at that moment contains whatever the operator
   * typed, and on the next screen it contains the LOGMSG of a live system. `live-drive.py` writes
   * its panels to `/tmp` with a warning that they may contain the password, and nothing of the
   * kind belongs on this process's stdout.
   */
  waitMs: Number(process.env['TN3270_GUI_WAIT_MS'] ?? '40000'),
  /**
   * A NINTH TEST SEAM: `TN3270_GUI_CONNECT='{"host":"127.0.0.1:3270","model":"3278-2-E","tls":false}'`
   * fills the startup Connect dialog and presses Connect. A JSON LIST of such forms is one press
   * each, in order -- a failed connect leaves the dialog open, so the second form is the retry.
   *
   * THROUGH THE DOM, not through `submitConnect`: main sets the page's own input values and clicks
   * its own Connect button with `executeJavaScript`, so the boot file's real submit listener, the
   * preload and the `connect:submit` handler all run -- a seam that called the handler directly
   * would skip exactly the plumbing that has never run. Read only when the dialog opens, i.e. a
   * launch with no host; with a host it is ignored, which is itself a fact the harness can check.
   *
   * It prints `connect: dialog shown`; once, at load, `connect: host control select (N options)` or
   * `connect: host control input`, and `connect: dialog notice <text>` if main gave the page a
   * notice; per form `connect: tls disabled=true|false checked=true|false` (the box as the page
   * shows it for that host, before the form's `tls` is written), `connect: hint <text>` if the hint
   * line has text, then `connect: submitted`, and `connect: error <text>` if the dialog's error line
   * has text once the submit has settled. `connect: no option <host>` (a select without that host)
   * ends the drive. At the end it prints `connect: dialog closed` or `connect: dialog still open`
   * (or `connect: submit never settled`, which ends it).
   * The text is the parser's or the connect failure's message about the host the harness chose,
   * never anything an operator typed, so it is safe to print.
   *
   * EMPTY MEANS ABSENT. Malformed JSON is refused by name (`parseConnectSeam`).
   */
  connect: process.env['TN3270_GUI_CONNECT'] ?? '',
  /**
   * A THIRTEENTH TEST SEAM: `TN3270_GUI_OPEN_LOG=1` replaces Select URL's `shell.openExternal`
   * with one `open-seam: <url>` line (15d piece C2), so a harness can assert the EXACT URL a double
   * click would open without launching a browser. The URL is printed IN FULL only here: the
   * normal `open:` line gives its length, for the `copy` line's reason. Everything before the
   * call -- the click, `resolveClick`'s URL pass, `handleMouseAction`, the scheme re-check -- runs
   * as it does without the seam. Only `1` turns it on.
   */
  openLog: process.env['TN3270_GUI_OPEN_LOG'] === '1',
  /**
   * A FOURTEENTH TEST SEAM: `TN3270_GUI_SELX='drag:0:31:0:33,right:0:36'` runs selection-extras
   * steps in order (15d piece C2) and prints ONE `selx:` line. Steps: `drag:r1:c1:r2:c2`,
   * `right:r:c`, `key:CHORD`, `menu:ID`, `dbl:r:c`. See `maybeSelectionExtras` for the mechanism
   * and the report. Runs after `TN3270_GUI_MIDDLE`. Replay or fake host only: it prints row 0.
   */
  selx: process.env['TN3270_GUI_SELX'] ?? '',
  /**
   * A FIFTEENTH TEST SEAM: `TN3270_GUI_CHORD_PLATFORM=darwin` makes the `Ctrl-Shift-V` paste chord
   * (`menu.ts` `pasteChordRoute`, `canvas/src/keys.ts` `claimsPasteChord`) behave as on macOS, so
   * `scripts/paste.mjs` can drive the macOS path on Linux. ONLY the chord: the menu, its
   * accelerators and every other platform split keep `process.platform`. Any other value is
   * ignored, so a typo cannot widen it.
   */
  chordPlatform: process.env['TN3270_GUI_CHORD_PLATFORM'] === 'darwin' ? 'darwin' : process.platform,
});

/**
 * TRUE WHEN ANY TEST SEAM IS SET, so the offline bell proof (`SEAM.replay`, driven by `SEAM.keys`
 * or ended by `SEAM.shot`) can see `bell: audible`/`bell: visual` on stdout while a normal run --
 * none of these set -- prints nothing. Not every `SEAM.*` field: `SEAM.size`, `SEAM.url`,
 * `SEAM.connect` and the rest gate their OWN prints already; this is only the three the alarm
 * listener below needs to recognize a harness by.
 */
const SEAM_ACTIVE = SEAM.keys !== '' || SEAM.replay !== '' || SEAM.shot !== '';

/**
 * The id of the checked radio in the same submenu as the item `id`, for the keys seam's readback of a
 * refused radio click. Undefined when no submenu holds `id` or none of its radios is checked.
 */
function checkedRadioBeside(menu: Menu | null, id: string): string | undefined {
  if (menu === null) return undefined;
  if (menu.items.some((i) => i.id === id)) {
    return menu.items.find((i) => i.type === 'radio' && i.checked)?.id;
  }
  for (const i of menu.items) {
    const hit = i.submenu === undefined ? undefined : checkedRadioBeside(i.submenu, id);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/**
 * The labels from `menu` down to the item `id`, each with its index among its siblings, as
 * `File/0 > vm/0 > b/1`; undefined when no item has that id. For the keys seam's `keys: menu path`
 * line (15b host list): `connect.mjs` reads the File tree's shape (one `vm` submenu for
 * non-contiguous `vm>` entries, item 10) and a Recent label resolved against ibm_hosts (item 12)
 * from it, and `getMenuItemById` shows neither. `null` is accepted, as by `checkedRadioBeside`:
 * Electron gives a leaf item `submenu === null`, not `undefined` (MEASURED: without the guard the
 * walk threw on the first leaf it passed, and the keys seam died mid-run).
 */
function menuPathOf(menu: Menu | null, id: string): string | undefined {
  if (menu === null) return undefined;
  for (const [i, item] of menu.items.entries()) {
    if (item.id === id) return `${item.label}/${i}`;
    const below = item.submenu === undefined ? undefined : menuPathOf(item.submenu, id);
    if (below !== undefined) return `${item.label}/${i} > ${below}`;
  }
  return undefined;
}

/** The `wait:` prefix on a `TN3270_GUI_KEYS` step. Exported for the test that pins the seam. */
export const WAIT_PREFIX = 'wait:';

/**
 * The `kbd:` prefix: deliver this chord to the KEYBOARD WINDOW instead of the canvas.
 *
 * WHY THE SEAM NEEDED A SECOND TARGET AT ALL. Every `sendInputEvent` in this file went to the
 * canvas `win`, so no harness could deliver a keystroke to a CHILD window -- and the child windows
 * run a DIFFERENT keydown path: `canvas/src/forwardKeys.ts`'s `forwardKeys`, not `renderer.ts`'s
 * listener. That gap is why `Ctrl-Shift-C` with the keyboard window focused could reach
 * `applyAction` and freeze the main process with every test in the suite green. A guard for that
 * freeze is only real if something can aim the chord where the freeze lives.
 *
 * A STEP PREFIX AND NOT A NEW ENVIRONMENT VARIABLE, following `wait:`: the ORDER matters here --
 * the keyboard window has to be opened by a `Ctrl+B` earlier in the same list -- and two variables
 * cannot express an interleaving. One list, read left to right, is the only shape that can.
 *
 * Exported for the test that pins it, exactly as `WAIT_PREFIX` is.
 */
export const KBD_PREFIX = 'kbd:';

/**
 * How much of the screen a timed-out step prints.
 *
 * **1900, i.e. essentially the whole 24x80 buffer, because 240 WAS NOT ENOUGH AND THAT COST A
 * DIAGNOSIS.** The TSO failure of 2026-10-02 was narrowed to "`X` does not exit this ISPF", and the
 * one thing that would have named the real exit command -- the panel's own option list -- sat PAST
 * THE CUT in every capture. Four TK5 userids were spent on hypotheses that one full panel would have
 * settled, and each failed run strands an account.
 *
 * A screen is 1920 cells and the text is whitespace-collapsed before slicing, so this is almost
 * always the entire panel; the cap stays only so a pathological 43x80 paint cannot dump 3440
 * characters into one log line. **Not unbounded, and not small.** The rule it encodes: a diagnostic
 * that truncates the evidence is a diagnostic that sends the reader guessing.
 */
const SCREEN_DUMP_CHARS = 1900;

/**
 * Set while a `TN3270_GUI_TRANSFER` scenario is mid-flight, so `quitIfKeysOnly` does not cut it off.
 *
 * ## THE RACE THIS CLOSES, MEASURED AGAINST VM/CMS
 *
 * `Ctrl+t` in a KEYS list opens the transfer window through the `action` handler, so
 * `driveTransferWindow` runs INSIDE `maybeSendKeys`'s loop -- and `quitIfKeysOnly` fires as soon as
 * that loop ends. The log showed the ordering plainly: `submit -> ok=true status=transferring`,
 * then `keys: sent ...`, and NO `done ->` line at all. **So a real transfer against a real host was
 * started and then killed by the harness's own quit**, twice, and the byte comparison could never
 * have passed.
 *
 * `driveTransferWindow`'s own docstring predicted a race here and guessed the wrong direction: it
 * reasoned that folding its quit into `quitIfKeysOnly` would let whichever path arrived first quit
 * "with the scenario still running". That is exactly what happened -- but from the OTHER side, with
 * `quitIfKeysOnly` as the one that arrived first. A flag is the smallest thing that orders the two,
 * and it is read ONLY by the quit helpers, so nothing about the product path depends on it.
 */
let transferScenarioRunning = false;
/**
 * TRUE WHILE THE CONNECT SEAM DRIVES A RUNNING DIALOG (15b C), for `transferScenarioRunning`'s
 * reason: a `menu:file-connect` key step opens it and the keys end long before its connect does,
 * so `quitIfKeysOnly` waits for this too.
 */
let runningDialogDriving = false;

/**
 * Set when a seam has decided to END the process, so nothing starts new async work afterwards.
 *
 * ## THE FAILURE THIS REMOVES, MEASURED TWICE ON TK5
 *
 * A timed-out `wait:` step calls `app.exit`, and `Ctrl+t` earlier in the same keys list has already
 * put `openTransferWindow` in flight -- so `loadFile` loses its renderer mid-load and rejects with
 * `ERR_FAILED (-2) loading transfer.html`. Catching at the `action` handler fixed one route;
 * `maybeOpenTransferWindow` then started a SECOND window on the way out and rejected again.
 *
 * **Why it matters beyond tidiness:** that rejection is the last thing in the log, so it buries the
 * `keys: TIMED OUT` line that says what actually went wrong -- and on TSO a run that dies mid-logon
 * never reaches its own logoff, which STRANDS A USERID recoverable only from the MVS operator
 * console. A misleading log is expensive when the diagnosis costs a userid.
 */
let shuttingDown = false;

/**
 * A seam could not read or write the file it was given: one line on stderr, then EXIT 1.
 *
 * FOR `TN3270_GUI_REPLAY`'s read and `TN3270_GUI_SHOT`'s write, which both do synchronous file I/O
 * inside `app.whenReady()`'s promise. Uncaught, that throw is an unhandled rejection: the steps
 * after it -- the capture, `quitIfKeysOnly` -- never run, the terminal window stays open, and so
 * `window-all-closed` never fires either. The process HANGS, which a harness cannot tell from a
 * slow paint. MEASURED in CI on the MAS build (EPERM on the trace, killed at 60 s) and on Linux
 * with ENOENT, EACCES, EISDIR and a shot path in a missing directory.
 *
 * EXITS EVEN WITHOUT THE SHOT SEAM, unlike the startup `fail(...)` paths, which leave a painted
 * error up for a real user. Only an env var somebody deliberately set reaches here -- the rule
 * `maybeSendKeys` states for its own stderr-only refusal -- so there is no double-clicker to
 * strand, and a window left open would be the hang again. 1, not the usage error 2: the spec was
 * well-formed and the file system refused it. DRAINED before exiting, because a write to a pipe is
 * asynchronous and `app.exit` would otherwise be free to drop the one line that says why.
 */
async function exitOnSeamFileError(seam: string, verb: string, path: string, err: unknown): Promise<void> {
  shuttingDown = true;
  await new Promise<void>((r) => {
    process.stderr.write(`${describeFileError(seam, verb, path, err)}\n`, () => { r(); });
  });
  app.exit(1);
}

/** The connect a failure came from, when it came from one. */
interface ConnectTarget {
  readonly host: string;
  readonly port: number;
  /** Whether the session dialled TLS. A plaintext failure is NOT described as a TLS one. */
  readonly tls: boolean;
  readonly remedy: TlsRemedy;
  /** The ibm_hosts entry the target came from, which the `'hostsfile'` remedy names (item 9). */
  readonly entryName?: string;
}

/**
 * Turn any startup failure into something a person can act on.
 *
 * ONLY A TLS SESSION'S FAILURE IS DESCRIBED AS TLS. Node attaches a `code` to socket failures as
 * well as TLS ones, and this once sent every coded error through `describeTlsError` -- so with TLS
 * off, a host that was merely down read "TLS connection to 127.0.0.1:1 failed (ECONNREFUSED)", and a
 * double-clicker went looking for a TLS setting that was not on. `describeConnectError` says what
 * happened instead. And WITH TLS on, a failure before the TCP connection exists (refused, no such
 * host, unreachable) is not TLS's either: `describeTlsError` itself hands those codes to
 * `describeConnectError` (2026-11-09), so this branch needs no list of its own.
 */
function explain(err: unknown, target?: ConnectTarget): string {
  if (err instanceof UsageError) return err.message;
  if (err instanceof TerminalTypeError) return err.message;
  if (err instanceof OversizeError) return err.message;
  // A CANCEL IS NOT A FAILURE (15b C): the operator asked for it, so no `cannot connect`, and no
  // TLS remedy either -- `describeTlsError` would word an unknown code as a handshake problem.
  if (err instanceof ConnectCanceledError) return err.message;
  if (err instanceof Error) {
    const code = (err as { code?: string }).code;
    if (code !== undefined && target !== undefined) {
      return target.tls
        ? describeTlsError(code, target.host, target.port, target.remedy, target.entryName)
        : describeConnectError(code, target.host, target.port, err.message);
    }
    return err.message;
  }
  return String(err);
}

/**
 * A LONE `--help` OR `--version` IS ANSWERED HERE, before `app.whenReady()` creates any window,
 * as x3270 answers it before contacting a server (x3270/x3270.c:497-506). `userArgv` gives the
 * same argv the startup plan sees, packaged or not (`a5aa71e`).
 */
/**
 * THE PREFERENCES FILE (spec 2026-11-24-preferences-store-design.md): `preferences.json` in
 * Electron's per-app data directory, the one place the Store (MSIX) build writes without
 * redirection. `startupArgv` is the file's tokens then the typed ones, set once at startup; File ->
 * Save Changed Options saves from it plus the Model menu's choice.
 */
const prefsPath = (): string => join(app.getPath('userData'), 'preferences.json');
let startupArgv: readonly string[] = [];

/**
 * THE HOST LIST (15b, spec 2026-12-02 items 3-5): read ONCE in `app.whenReady()`, after the
 * preferences merge, and never again (item 4: an edit takes effect at the next launch). The
 * Connect dialog, the File menu and Recent read `hosts.entries`; the startup dialog's notice is
 * `hostsMessage(hosts)`. Before the load, and for a launch that failed before it, it is an empty
 * 'none'.
 */
let hosts: HostsLoad = { state: 'none', path: '', entries: [], problems: [] };
/** The entry names whose login-actions notice this launch has given (item 15). */
const noticedLogins = new Set<string>();
/**
 * Item 15's notice for `entry`, through `say` -- the caller's `fail`, so it reaches the window and
 * stderr like every other notice -- the first time in this launch only. Called once a connect
 * SUCCEEDS, on every path that connects to an entry: the command line here, and the dialogs, the
 * File menu and Recent (`connectHost`, and both dialogs' submits).
 */
function noticeLogin(entry: HostEntry | undefined, say: (message: string) => void): void {
  const notice = loginNotice(entry, noticedLogins);
  if (notice !== undefined) say(notice);
}

const infoExit = answerInfoFlag(userArgv(process.argv, process.defaultApp), 'gui', USAGE,
  (s) => { process.stdout.write(s); });
if (infoExit !== undefined) app.exit(infoExit);

app.whenReady().then(async () => {
  /*
    A TENTH TEST SEAM: `TN3270_GUI_PROBE=1` prints the process's OWN confinement signals -- macOS's
    `APP_SANDBOX_CONTAINER_ID` and Electron's `process.windowsStore` -- as one `probe: ...` stdout
    line that scripts/store-probe.mjs judges (store-probe spec, section 2). It is the very first
    thing app-ready does, before any window work, so the line still appears if a later step throws.
  */
  if (process.env['TN3270_GUI_PROBE'] === '1') {
    process.stdout.write(`${probeLine(process.env, process as unknown as { windowsStore: boolean | undefined; mas: boolean | undefined })}\n`);
  }
  /*
    macOS ignores a window's `icon`: the Dock shows the .app bundle's icon, which electron-builder
    makes from the same PNG. An UNPACKAGED run (`tn3270-gui` from npm, or `electron dist/main.js`)
    has no bundle of ours, so it would show Electron's icon -- set it explicitly there. `app.dock`
    exists only on macOS, which keeps this free of a `process.platform` branch.
  */
  if (!app.isPackaged) app.dock?.setIcon(layout.icon);
  const win = new BrowserWindow({
    icon: layout.icon,
    width: 800,
    height: 600,
    // See the note above: this is what makes capturePage() match the window we asked for.
    useContentSize: true,
    backgroundColor: '#000000',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      /**
       * NO PRELOAD IN URL MODE, and this was MEASURED as a hard failure rather than reasoned.
       *
       * `preload.cts` calls `contextBridge.exposeInMainWorld('tn3270', ...)`, which defines a
       * NON-WRITABLE property on `window`. The gateway's own served `bridge.js` then does
       * `window.tn3270 = createBridge(...)` and dies with "Cannot assign to read only property
       * 'tn3270' of object '#<Window>'" -- so the page loads, receives keys, and does nothing.
       *
       * The two bridges are alternatives, never both: Electron's supplies the four functions over
       * IPC, the gateway's supplies them over a WebSocket. A real browser has no preload at all, so
       * this asymmetry belongs to the test shell and not to the served page.
       */
      // `.cjs`, compiled from preload.cts: an ESM preload cannot load. See that file.
      ...(process.env['TN3270_GUI_URL'] ? {} : { preload: layout.preload('preload.cjs') }),
      // The platform the `Ctrl-Shift-V` paste chord is decided for, read by `preload.cts`'s
      // `platform`; main's `paste-chord` listener uses the same `SEAM.chordPlatform`.
      additionalArguments: [`--tn3270-chord-platform=${SEAM.chordPlatform}`],
    },
  });
  // The title is ours (`windowTitle`, set from the session), so the page's `<title>` must not
  // overwrite it whenever index.html loads, which Electron does unless this is prevented.
  win.on('page-title-updated', (e) => { e.preventDefault(); });
  // Renderer console and load failures forwarded to stdout. Without this a renderer that
  // throws produces a BLANK WINDOW and no explanation anywhere -- which is exactly how the
  // first screenshot came out, and it is indistinguishable from a drawing bug.
  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    process.stdout.write(`renderer[${level}] ${sourceId}:${line} ${message}\n`);
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    process.stdout.write(`renderer failed to load ${url}: ${code} ${desc}\n`);
  });

  // UNBUNDLED, that HTML pulls its renderer from `../canvas/dist/renderer.js`, which ASSUMES `gui`
  // and `canvas` stay siblings on disk: true in the workspace, false in an asar. This comment once
  // predicted that packaging would have to copy or rewrite that path, and 2026-11-06 it did:
  // `scripts/bundle.mjs` builds each page's module self-contained into `app/`, rewrites every
  // `<script src>` to `./<name>.js`, strips the import maps, and REFUSES to write a document that
  // still references `../` or a file `app/` lacks. `layout.document` picks whichever copy this run
  // has. The failure, if either side drifts, is still a blank window with a `did-fail-load` line
  // above it -- which is why the bundle checks and does not leave it to a harness.
  // The URL seam branches HERE, before anything reads argv or builds a Session -- see SEAM.url.
  if (SEAM.url !== '') {
    if (SEAM.size !== '') {
      const [w, h] = SEAM.size.split('x').map(Number);
      if (Number.isInteger(w) && Number.isInteger(h) && w! > 0 && h! > 0) {
        win.setContentSize(w!, h!);
      } else {
        // Refused by name rather than ignored: a silently-dropped size produces a golden mismatch
        // that reads as a rendering change, which is the diagnosis this seam exists to avoid.
        process.stderr.write(`TN3270_GUI_SIZE must be WxH, not ${JSON.stringify(SEAM.size)}\n`);
        app.exit(2);
        return;
      }
    }
    await win.loadURL(SEAM.url);
    await maybeSendKeys(win);
    /**
     * CALLED IN URL MODE NOW, WHICH IT WAS NOT BEFORE, and the reason it could not be is gone.
     *
     * The old `TN3270_GUI_CLICKS` asked the RENDERER for a keypad button's canvas coordinates, and
     * in URL mode the served page owns its own renderer -- main sees no frames, so there was
     * nothing to ask and an untested call site would have been a claim this file had not earned.
     *
     * The seam is a DOM QUERY now, which works identically in both modes: the keypad is an overlay
     * in the page either way. So this is the ONLY cover for the web gateway's keypad actually
     * being clickable -- `browser-clicks.mjs` drives it, and nothing else in the repo loads that
     * overlay in a browser at all.
     */
    await maybeSendClicks(win);
    await maybeCapture(win);
    await quitIfKeysOnly();
    return;
  }

  await win.loadFile(layout.document('index.html'));

  const fail = (message: string): void => {
    process.stderr.write(`${message}\n`);
    // A window closed while a connect was in flight has no renderer to tell; sending to it THROWS,
    // and from a promise's catch that is an unhandled rejection. stderr above still has it.
    if (!win.isDestroyed()) win.webContents.send('error-message', message);
  };

  // `answerInfoFlag` above saw the TYPED argv: `--help` must be the lone argument a person typed,
  // whatever the preferences file holds. Everything from here sees the file's settings too.
  let argv: string[];
  try {
    argv = guiEffectiveArgv(userArgv(process.argv, process.defaultApp), prefsPath(), nodePrefsFs,
      (w) => { process.stdout.write(`${w}\n`); });
  } catch (err) {
    fail(explain(err));
    await maybeCapture(win, 1);
    return;
  }
  startupArgv = argv;
  // THE APPEARANCE BEFORE ANY DIALOG OR SESSION (B2 Part 2b). `themeSource` is process-wide and
  // live, so this one write themes the main window, the Connect dialog and every later window.
  nativeTheme.themeSource = startupAppearance(argv) ?? 'system';
  const plan = planStartup(argv, SEAM);
  // A usage error is reported BEFORE the hosts file is read (spec 2026-12-02, "Resolution").
  if (plan.kind === 'fail') {
    fail(explain(plan.err));
    await maybeCapture(win, 1);
    return;
  }
  // THE HOST LIST, read once (items 3-5), from `-hostsfile` (a flag or the saved key) or the
  // default beside preferences.json. A failure to READ it is a message, never a stop. A THROW here
  // is a bug, CAUGHT as `guiEffectiveArgv`'s is above: out of this callback it would be an
  // unhandled rejection with the window open and the process hung.
  try {
    const explicitHosts = startupHostsfile(argv);
    hosts = loadHostsFile(nodeHostsFs, hostsFilePath({
      ...(explicitHosts !== undefined ? { explicit: explicitHosts } : {}),
      defaultDir: app.getPath('userData'), env: process.env, home: app.getPath('home'), cwd: process.cwd(),
    }), { sandboxed: process.mas === true });
  } catch (err) {
    fail(explain(err));
    await maybeCapture(win, 1);
    return;
  }
  // ITEM 17: one line per launch, here, before the replay (inside `startSession`), session and
  // dialog paths split, so every harness case and the store probe read it from the same place.
  if (SEAM_ACTIVE || SEAM.connect !== '' || process.env['TN3270_GUI_PROBE'] === '1') {
    process.stdout.write(`${hostsSeamLine(hosts)}\n`);
  }
  const hostsNote = hostsMessage(hosts);
  const resolved = resolveStartup(plan, argv, hosts.entries);
  if (resolved.kind === 'fail') {
    // Item 16's order: the file's message first, the failure after it, so the window shows the
    // failure. stderr has both.
    if (hostsNote !== undefined) fail(hostsNote);
    fail(explain(resolved.err));
    await maybeCapture(win, 1);
    return;
  }
  if (resolved.kind === 'session') {
    // A positional entry's TLS failure leads with `Remove L: from NAME in ibm_hosts` (item 9).
    await startSession(win, fail, resolved.args, resolved.entry !== undefined ? 'hostsfile' : 'flag', 'connect', {
      ...(resolved.entry !== undefined ? { entry: resolved.entry } : {}),
      ...(hostsNote !== undefined ? { notice: hostsNote } : {}),
      userTls: commandLineTls(plan),
    });
    return;
  }
  // No host: ask for one. The session, if any, starts from the dialog's submit handler. The file's
  // message goes on the dialog's error line (item 16, `DialogInit.notice`, which Task 7's startup
  // owner takes from `hostsMessage(hosts)`). stderr's lasting copy is written HERE AND ONLY HERE;
  // the dialog must not write it again.
  if (hostsNote !== undefined) process.stderr.write(`${hostsNote}\n`);
  await openConnectDialog(win, fail, argv);
});

/**
 * THE STARTUP CONNECT DIALOG, for a launch with no host -- a double-clicked app, typically. Specs
 * docs/superpowers/specs/2026-11-05-packaging-design.md section 2, and
 * docs/superpowers/specs/2026-11-08-connect-dialog-retry-design.md for the retry.
 *
 * MODAL OVER THE TERMINAL WINDOW, which stays up behind it. THE DIALOG STAYS OPEN UNTIL A CONNECT
 * SUCCEEDS: each press of Connect is one attempt, a failure is shown on the dialog's own error
 * line (beside the TLS checkbox that `Untick TLS in the Connect dialog` names) and on stderr, NOT
 * on the window's status line, and the next press retries the SAME session with whatever the user
 * changed. Once connected the dialog closes and is never used again: drops go through the
 * ordinary reconnect path, and switching host mid-session is File > Connect... (15b C).
 * A SETUP failure (no atlas, args the session cannot be built from) is the exception: there is
 * nothing to retry, so it goes to the window, as for a command-line launch, and the dialog closes.
 *
 * ## THE HANDLERS ARE SHARED SINCE 15b C
 *
 * The `connect:` handlers are registered once (`registerConnectHandlers`) and dispatch to the
 * dialog open now -- this one, the 'startup' owner, or File -> Connect...'s 'running' one in
 * `startSession`. This function still runs at most once per process, from `app.whenReady()`.
 *
 * `start` IS THE ONE-SESSION GUARD. `startSession` registers handlers and an `app.on('before-quit')`
 * hook and must run once, however many presses it takes to connect: the first press that parses
 * starts it, and every press after reuses what it returned. The page disables Connect while a
 * submit is in flight, but a page is not where a once-only rule should live, so main refuses a
 * second start itself -- and `makeConnector` refuses a second attempt in flight the same way.
 *
 * ## QUIT, ESCAPE, CLOSE ALL QUIT THE APP -- UNTIL A CONNECT HAS SUCCEEDED
 *
 * Closing the dialog leaves the terminal window open with nothing in it and nothing to connect it
 * to, so `closed` quits -- during an attempt too: the in-flight connect dies with the process. A
 * SUCCESSFUL connect closes the dialog as well, and that close must NOT quit: `handedOver` is set
 * before `close()` and the `closed` handler checks it. A quitting close sets `quitting`, so an
 * attempt that succeeds after it does not go live and run the post-connect seams on the way out.
 *
 * ## THE DIALOG HAS NO MENU, AND THE SESSION'S CONTROLS ARE OFF WHILE IT IS UP
 *
 * The session exists from the first press, but the dialog stays up for retries, so nothing may
 * route user input into it until a connect has succeeded: `startSession` defers the application
 * menu and gates its `action` channel until `afterConnect` (see `live` there). `cw.setMenu(null)`
 * keeps the dialog from inheriting a menu bar on Linux and Windows.
 */
async function openConnectDialog(
  win: BrowserWindow, fail: (message: string) => void, commandLine: readonly string[],
): Promise<void> {
  let seamForms;
  try {
    seamForms = parseConnectSeam(SEAM.connect);
  } catch (err) {
    fail(explain(err));
    await maybeCapture(win, 1);
    return;
  }

  // Set when the terminal window takes over -- a connect succeeded, or setup failed and the window
  // shows why. Until then, closing the dialog quits.
  let handedOver = false;
  // Set when closing the dialog quit the app: an attempt that succeeds afterwards must not go live.
  let quitting = false;
  // Set when `startSession` REJECTED (our bug): nothing can be retried, and starting it again would
  // re-register its handlers, which throws.
  let startFailed = false;
  // The ONE `startSession`, begun by the first press that parses and never again: a second call
  // would re-register its `ipcMain.handle` channels, which throws. While it is pending, a press is
  // `already connecting`; if it rejects, `startFailed` answers every later press.
  let start: Promise<SessionHooks | undefined> | undefined;
  let started: SessionHooks | undefined;
  // eslint-disable-next-line prefer-const -- assigned once below, read by the owner's closures
  let cw: BrowserWindow;
  const owner: DialogOwner = {
    mode: 'startup',
    // The hosts file's launch message (bad-lines summary and/or read error) goes on this dialog's
    // error line, where the page shows it until the first submit (spec item 16): at a launch with
    // no host there is no screen behind the dialog to draw it on. `app.whenReady()` writes stderr's
    // copy; this is only the dialog's, never routed through `fail`.
    init: () => {
      const notice = hostsMessage(hosts);
      return {
        ...connectModels(startupModel(commandLine)), mode: 'startup', tls: true,
        ...dialogLists(hosts.entries, readRecent(recentPath(), nodePrefsFs), startupNoOther(commandLine)),
        ...(notice !== undefined ? { notice } : {}),
      };
    },
    submit: async (form) => {
      if (handedOver) return { error: 'already connected' };
      if (startFailed) return { error: 'the session could not start; see stderr -- quit and relaunch' };
      const r = submitConnect(form, commandLine, hosts.entries);
      if (!r.ok) return { error: r.error };
      if (started === undefined) {
        if (start !== undefined) return { error: 'already connecting' };
        // The terminal window can be gone by now: nothing to start a session in, and the app is
        // quitting (closing it closes this modal child, whose `closed` quits).
        if (win.isDestroyed()) return { error: 'the terminal window has closed' };
        // `remedy: 'dialog'`: a plaintext host reached with TLS ticked reads `Untick TLS in the
        // Connect dialog: ...`, shown in this dialog beside the checkbox it names.
        start = startSession(win, fail, r.args, 'dialog', 'dialog');
        try {
          started = await start;
        } catch (err) {
          startFailed = true;
          process.stderr.write(`the session could not start: ${explain(err)}\n`);
          throw err;   // a rejected `invoke`: the page shows it
        }
        if (started === undefined) {
          // A setup failure (no atlas, a session the args cannot build): fail() put it in the
          // window, as for a command-line launch; there is nothing to retry, so the dialog goes.
          handedOver = true;   // so this close does not quit
          setImmediate(() => { if (!cw.isDestroyed()) cw.close(); });
          return { ok: true };
        }
      }
      // What a success records in the recent list (15b C): the host as typed, with the TLS this
      // attempt uses -- an entry's own, never the box's (host list, item 12).
      nextHost = r.recent;
      const result = await started.connector.attempt(r.args, r.entry?.name);
      nextHost = undefined;
      if (!result.ok) {
        // stderr, as for every failure; the dialog's error line, NOT the window's status line, is
        // where the user sees it -- `fail()` is not called (spec, "The behavior").
        process.stderr.write(`${result.error}\n`);
        return { error: result.error, modelLocked: result.modelLocked };
      }
      if (quitting) return { ok: true };   // the dialog was closed mid-attempt: the app is going
      handedOver = true;
      // AFTER the reply, not before it: closing the window that is awaiting this `invoke` would
      // leave its promise to a destroyed renderer. `setImmediate` lets the reply go out first.
      // Then the session goes live and the post-connect seams run, once -- unless the terminal
      // window closed in the gap.
      const { afterConnect, fail: failInSession } = started;
      setImmediate(() => {
        if (!cw.isDestroyed()) cw.close();
        if (quitting || win.isDestroyed()) return;
        // Item 15: an entry's login actions are not run; say so once the connect has succeeded,
        // through the session's `fail`, so `messageUp` keeps the notice visible as it does others.
        noticeLogin(r.entry, failInSession);
        afterConnect().catch((err: unknown) => { fail(explain(err)); });
      });
      return { ok: true };
    },
    // The startup page has no Cancel: its button is Quit (`connect:quit`).
    cancel: () => {},
  };
  cw = connectWindow(win, owner, () => {
    if (handedOver) return;
    quitting = true;
    app.quit();
  });
  await cw.loadFile(layout.document('connect.html'));
  process.stdout.write('connect: dialog shown\n');
  if (seamForms !== undefined) await driveConnectDialog(cw, seamForms);
}

/**
 * What `startSession` hands back: the dialog's connector, the post-connect seams, and its own
 * `fail`, which sets `messageUp` -- the startup dialog's login notice goes through it (item 15).
 */
interface SessionHooks {
  readonly connector: DialogConnector;
  readonly afterConnect: () => Promise<void>;
  readonly fail: (message: string) => void;
}

/**
 * What a command-line launch knows about ibm_hosts when its session starts (spec 2026-12-02):
 * `entry`, the entry its positional host resolved to (`resolveStartup`), for the remedy's name
 * (item 9) and the login notice (item 15); and `notice`, the file's message (item 16), shown
 * before the connect so that a connect failure replaces it. `userTls`, the user's TLS default
 * (`commandLineTls`: the command line's own `-insecure`, read before the entry resolved); absent
 * is on, the startup dialog's default, for a dialog launch.
 */
interface LaunchHosts { readonly entry?: HostEntry; readonly notice?: string; readonly userTls?: boolean }

/**
 * THE HOST THE SESSION'S TARGET IS FOR, as typed, with its TLS choice (15b C), recorded in the
 * recent list by the session's 'connect' event -- reconnects included, since `reconnect()` replays
 * that target (core `session.ts`, `this.target`): Enter or Clear after an attempt to B dials B,
 * and must record B, not A.
 *
 * TWO STEPS, because an attempt can be refused BEFORE it commits a target (a `setGeometry` or a
 * geometry the session cannot resolve -- the review of 2026-11-30 found it): each path sets
 * `nextHost` just before its attempt and clears it after, and only core's 'connecting' event,
 * which fires once the target is committed, promotes it to `attemptHost`. A refused attempt then
 * leaves `attemptHost` naming the target `reconnect()` will really dial.
 */
let attemptHost: { host: string; tls: boolean } | undefined;
let nextHost: { host: string; tls: boolean } | undefined;

const recentPath = (): string => join(app.getPath('userData'), RECENT_FILE);

/**
 * WHOEVER OWNS THE CONNECT DIALOG THAT IS OPEN (15b C): the startup dialog (`openConnectDialog`),
 * or File -> Connect... over a running window (`startSession`). At most one at a time -- each is
 * modal over the terminal window, and File -> Connect... focuses an open one.
 */
interface DialogOwner {
  readonly mode: 'startup' | 'running';
  init(): DialogInit;
  submit(form: unknown): Promise<{ ok?: true; error?: string; modelLocked?: boolean }>;
  /** 'running' mode's Cancel and Escape: cancel an attempt in flight, then close. */
  cancel(): void;
}
let dialogOwner: DialogOwner | undefined;
let connectHandlersRegistered = false;

/**
 * THE `connect:` HANDLERS, REGISTERED ONCE and dispatching to the dialog open now. Before 15b C
 * they were registered by the startup dialog, which ran at most once per process, and
 * `ipcMain.handle` THROWS on a second registration -- so a second dialog could not exist.
 */
function registerConnectHandlers(): void {
  if (connectHandlersRegistered) return;
  connectHandlersRegistered = true;
  ipcMain.handle('connect:models', () => {
    if (dialogOwner === undefined) throw new Error('no Connect dialog is open');
    return dialogOwner.init();
  });
  ipcMain.handle('connect:submit', async (_e, form: unknown) => {
    if (dialogOwner === undefined) return { error: 'no Connect dialog is open' };
    return dialogOwner.submit(form);
  });
  // Quit only from the startup dialog: a running window's dialog never quits (its page sends
  // `connect:cancel`; this guards a page that has not had its mode yet).
  ipcMain.on('connect:quit', () => { if (dialogOwner?.mode === 'startup') app.quit(); });
  ipcMain.on('connect:cancel', () => { dialogOwner?.cancel(); });
}

/**
 * The Connect dialog's window, modal over the terminal window, owned by `owner` until it closes;
 * `onClosed` runs after the owner is released. The caller loads the page (so it can await it).
 */
function connectWindow(win: BrowserWindow, owner: DialogOwner, onClosed: () => void): BrowserWindow {
  registerConnectHandlers();
  const cw = new BrowserWindow({
    icon: layout.icon,
    width: 420,
    height: 240,
    useContentSize: true,
    title: 'Connect',
    parent: win,
    modal: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      // `.cjs`, compiled from connectPreload.cts: an ESM preload cannot load.
      preload: layout.preload('connectPreload.cjs'),
    },
  });
  // The deprecated five-argument form, matching the other windows -- see the keypad's note.
  cw.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    process.stdout.write(`connect[${level}] ${sourceId}:${line} ${message}\n`);
  });
  cw.webContents.on('did-fail-load', (_e, code, desc, url) => {
    process.stdout.write(`connect window failed to load ${url}: ${code} ${desc}\n`);
  });
  cw.setMenu(null);
  dialogOwner = owner;
  cw.on('closed', () => {
    if (dialogOwner === owner) dialogOwner = undefined;
    onClosed();
  });
  return cw;
}

/**
 * `TN3270_GUI_CONNECT`'s driver: for each form in turn, type it into the dialog's own controls and
 * press its own Connect, then report what the dialog's error line says. See `SEAM.connect`. One
 * form per attempt: a failed attempt leaves the dialog open, and the next form is the user's retry.
 *
 * WAITS FOR CONNECT TO BE ENABLED first, because the page disables it until the model list has
 * arrived -- clicking a disabled button does nothing at all, which would read as a broken dialog.
 * And then for the submit to settle: either the window closes (connected) or Connect is enabled
 * again (refused or failed, with the reason in the error line). The settle wait allows 45 s: a
 * submit now resolves only after its connect attempt, which can take the whole 30-second connect
 * deadline (`CONNECT_TIMEOUT_MS`) and then, with TLS on, the 10-second handshake deadline
 * (`HANDSHAKE_TIMEOUT_MS`) that starts only once TCP connects. A submit that has not settled
 * past both prints `connect: submit never settled` and ends the drive, rather than reporting the
 * in-flight `Connecting to ...` as an error.
 *
 * ENDS BY SAYING WHERE THE DIALOG IS -- `connect: dialog closed` or `connect: dialog still open` --
 * because the harness asserts on it: a failure that closed the dialog is the defect this retry
 * fixes.
 *
 * THE HOST LIST'S REPORTS (15b, spec 2026-12-02-host-list-design, Testing): at load, which Host
 * control the page built and any notice on its error line; per form, after setting the host and
 * DISPATCHING `input` (assigning `.value` fires no event, and the page's hint listens for one), the
 * TLS box's disabled AND checked state -- read before the form's `tls` is written, so a case can
 * prove the box returns to the user's last value when the text stops matching (item 13). The form's
 * `tls` is then written like a user's click: on an enabled box with a `change` event, so the page
 * records it as the user's choice; on a DISABLED box with no event (a click there does nothing) but
 * written all the same, so a seam form that contradicts an entry reaches main as such -- harness
 * case 3 proves main's resolution (item 8), not the page's display.
 *
 * A THROW HERE WOULD BE A HANG, so it is caught: this runs inside `app.whenReady()`'s promise.
 */
async function driveConnectDialog(cw: BrowserWindow, forms: readonly SeamForm[]): Promise<void> {
  /**
   * `executeJavaScript` IN A WINDOW THAT CLOSES ITSELF. A successful connect closes the dialog, and
   * a call in flight when it goes can stay pending forever: the drive then never prints its last
   * line and the harness reports a hang as a failure. MEASURED in CI (run 46776046828, 2026-12-02):
   * `connect.mjs`'s `--terminal-type` Connect... case got `connect: submitted`, its server got the
   * connection, and neither `dialog closed` nor `dialog still open` ever came; the re-run passed.
   * So every call here is raced against `closed`, which answers `undefined`, and the listener is
   * removed either way so a long drive does not pile them up.
   */
  const js = async (code: string): Promise<unknown> => {
    if (cw.isDestroyed()) return undefined;
    let onClosed: (() => void) | undefined;
    const closed = new Promise<undefined>((r) => { onClosed = () => { r(undefined); }; cw.once('closed', onClosed); });
    try {
      return await Promise.race([cw.webContents.executeJavaScript(code) as Promise<unknown>, closed]);
    } finally {
      if (onClosed !== undefined && !cw.isDestroyed()) cw.removeListener('closed', onClosed);
    }
  };
  const until = async (expr: string, ms: number): Promise<boolean> => {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      if (cw.isDestroyed()) return false;
      if (await js(expr) === true) return true;
      await new Promise((r) => setTimeout(r, 50));
    }
    return false;
  };
  try {
    let loaded = false;
    for (const form of forms) {
      if (cw.isDestroyed()) break;
      if (!await until("document.querySelector('#connect').disabled === false", 10_000)) {
        if (cw.isDestroyed()) break;
        process.stdout.write('connect: Connect never became enabled\n');
        return;
      }
      if (!loaded) {
        loaded = true;
        // `undefined` = the window closed under the call (see `js`).
        const at = await js(`(() => {
          const h = document.querySelector('#host');
          const sel = h instanceof HTMLSelectElement;
          return { select: sel, options: sel ? h.options.length : 0,
            notice: document.querySelector('#connect-error').textContent ?? '' };
        })()`) as { select: boolean; options: number; notice: string } | undefined;
        if (at === undefined) break;
        process.stdout.write(at.select
          ? `connect: host control select (${at.options} options)\n` : 'connect: host control input\n');
        if (at.notice !== '') process.stdout.write(`connect: dialog notice ${at.notice}\n`);
      }
      const shown = await js(`(() => {
        const f = ${JSON.stringify(form)};
        const h = document.querySelector('#host');
        if (h instanceof HTMLSelectElement && ![...h.options].some((o) => o.value === f.host)) {
          return { missing: true, disabled: false, checked: false, hint: '' };
        }
        h.value = f.host;
        h.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('#model').value = f.model;
        const t = document.querySelector('#tls');
        return { missing: false, disabled: t.disabled, checked: t.checked,
          hint: document.querySelector('#host-hint')?.textContent ?? '' };
      })()`) as { missing: boolean; disabled: boolean; checked: boolean; hint: string } | undefined;
      if (shown === undefined) break;
      if (shown.missing) {
        process.stdout.write(`connect: no option ${form.host}\n`);
        break;
      }
      process.stdout.write(`connect: tls disabled=${String(shown.disabled)} checked=${String(shown.checked)}\n`);
      if (shown.hint !== '') process.stdout.write(`connect: hint ${shown.hint}\n`);
      await js(`(() => {
        const t = document.querySelector('#tls');
        // 'as-shown': the box as the dialog set it, untouched (finding tls-1's witness).
        if (${JSON.stringify(form.tls !== 'as-shown')}) {
          t.checked = ${JSON.stringify(form.tls === true)};
          if (!t.disabled) t.dispatchEvent(new Event('change', { bubbles: true }));
        }
        document.querySelector('#connect').click();
      })()`);
      process.stdout.write('connect: submitted\n');
      // `cancelAfterMs` (15b C): press Cancel (or Quit) mid-attempt, then say whether it closed.
      if (form.cancelAfterMs !== undefined) {
        await new Promise((r) => setTimeout(r, form.cancelAfterMs));
        if (cw.isDestroyed()) break;
        const pressed = Date.now();
        await js("document.querySelector('#quit').click()");
        process.stdout.write('connect: cancel pressed\n');
        const deadline = Date.now() + 10_000;
        while (!cw.isDestroyed() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 25));
        process.stdout.write(cw.isDestroyed()
          ? `connect: closed ${Date.now() - pressed} ms after cancel\n` : 'connect: still open after cancel\n');
        break;
      }
      // Settled = the window closed (connected) or Connect came back (refused or failed).
      const settled = await until("document.querySelector('#connect').disabled === false", 45_000);
      if (cw.isDestroyed()) break;
      if (!settled) {
        process.stdout.write('connect: submit never settled\n');
        return;
      }
      const text = await js("document.querySelector('#connect-error').textContent");
      if (cw.isDestroyed()) break;
      if (typeof text === 'string' && text !== '') process.stdout.write(`connect: error ${text}\n`);
    }
    process.stdout.write(cw.isDestroyed() ? 'connect: dialog closed\n' : 'connect: dialog still open\n');
  } catch (err) {
    if (!cw.isDestroyed()) process.stdout.write(`connect: DRIVE FAILED ${explain(err)}\n`);
  }
}

/**
 * Everything after the arguments are known: the session, the atlas, the windows, the menus, the IPC
 * handlers, and the connect (or the replay). ONE PATH for a host given on the command line and one
 * typed into the startup Connect dialog -- so the dialog cannot build a session the command line
 * would not.
 *
 * ## `mode`: WHO CONNECTS
 *
 * `'connect'` (the command line) connects here, as its last step, and a failure goes to the
 * window's status line via `fail()`. `'dialog'` does everything EXCEPT that connect and the
 * post-connect seams, and returns them instead: a `connector` the Connect dialog calls once per
 * press, retrying the SAME session with each press's choices, and `afterConnect`, the seams, for
 * the dialog to run once its connect has succeeded (spec 2026-11-08-connect-dialog-retry-design,
 * "Design" 2). `undefined` means setup failed and `fail()` has already said why -- or, in
 * `'connect'` mode, that there is nothing more for the caller to do.
 *
 * CALLED AT MOST ONCE PER PROCESS, and that is load-bearing: it registers `ipcMain.handle` channels
 * and an `app.on('before-quit')` hook, and the first would THROW on a second call (see the note at
 * `transferWin`). Moved out of `app.whenReady()` verbatim; the module-level indentation is the same.
 */
async function startSession(
  win: BrowserWindow, failInWindow: (message: string) => void, args: GuiArgs, remedy: TlsRemedy,
  mode: 'connect' | 'dialog' = 'connect', launch: LaunchHosts = {},
): Promise<SessionHooks | undefined> {
  // Resolved once here and again only when Options -> Color Scheme picks one (B2 Part 2a):
  // re-resolving per frame would put a string lookup in the paint path. These four are the
  // Options menu's live settings; `send()` reads them, and Save writes them.
  let scheme = args.scheme ?? resolveScheme();
  let schemeName = args.schemeName ?? DEFAULT_SCHEME;
  let highlightBold = args.highlightBold === true;
  let cursorColor = args.cursorColor === true;
  // Edit -> Paste's modes (15d piece C1): x3270's defaults, overlay on (`Common/glue.c:482`) and
  // margined off, unless a flag or the saved file said otherwise; Options flips them.
  let pasteModes: PasteModes = { overlay: args.noOverlayPaste !== true, margined: args.marginedPaste === true };
  // Options -> Select URLs (15d piece C2): OFF unless `-selecturl` or the saved file turned it on,
  // unlike x3270's default; `handleMouseAction` reads it per click, so a toggle applies at once.
  let selectUrl = args.selectUrl === true;
  // THE VIEW MENU'S STATE (B2 Part 2b). `chosenScale` undefined is Fit. `appearance` is read back
  // from `nativeTheme`, which the startup argv set before this session existed.
  let chosenScale = args.scale;
  let appearance: Appearance = nativeTheme.themeSource;
  let lastList: { width: number; height: number } | undefined;
  // THE FONT BEING DRAWN (B3): `-efont` (or the saved `efont`, which arrives as argv), else
  // `3270`. Changed only by `switchFont` below, which replaces `atlas` and `geometry` and draws a
  // fresh frame in the same step, so it is always the font of `atlas` and of `lastList`.
  let chosenFont: FontName = args.efont ?? DEFAULT_FONT;
  /**
   * TRUE WHILE THE WINDOW SHOWS A MESSAGE INSTEAD OF THE SCREEN (B3): set by `fail` just below,
   * cleared by `send()` with the frame that paints over it, at the moment the renderer's
   * `onFrame` clears its own `errored`. `applyView` refuses every View command while it is set.
   * A font switch would erase the message twice (the renderer's `onAtlas` and the fresh frame
   * both repaint `last`). A resize does NOT erase it: the renderer's `resize` listener repaints the
   * message, re-wrapped, while its `errored` is set (2026-12-01; it used to paint `last` over it and
   * leave this flag claiming a message nobody could see). So this flag and the window agree until
   * the next frame. Notices that come through `fail` (Save's `saved N settings`) set it too, and
   * that is the rule: while one is visible, View is refused so it stays visible. The model and
   * oversize-reset notices do NOT (since 2026-12-28): they go on the status line (`notify`), which
   * survives a frame, a font switch and a resize, so there is nothing for View to protect.
   * Someone who double-clicked a `.app` has no console, so that message is the only explanation.
   */
  let messageUp = false;
  /** `startSession`'s every failure and notice: shown in the window, and remembered as up. */
  const fail = (message: string): void => {
    messageUp = true;
    failInWindow(message);
  };
  /**
   * A NOTICE, NOT A FAILURE (2026-12-28): the model and oversize-reset notices, on the status line
   * over `status-notice` (`preload.cts`'s `onNotice`), where the renderer keeps it across frames
   * until the next key or click, and on stderr as `fail` writes them, for a run with a console.
   * Before the first frame the renderer holds it and that frame draws it (`noticeDrawn`); a real
   * error up at the time (`showNotice` drops one while `errored`) leaves stderr's copy only. The
   * destroyed-window guard is `failInWindow`'s, for its reason.
   */
  const notify = (message: string): void => {
    process.stderr.write(`${message}\n`);
    if (!win.isDestroyed()) win.webContents.send('status-notice', message);
  };
  // THE HOSTS FILE'S MESSAGE at a launch with a host (item 16), FIRST, before anything below can
  // fail: a setup failure (`buildSession`, the atlas) or a connect failure later replaces it in the
  // window, so a remedy is never hidden, and stderr keeps both.
  if (launch.notice !== undefined) fail(launch.notice);

  /**
   * `-oversize auto`'s measure, which the session calls at EVERY connect and never before
   * (`buildSession`, args.ts): the display's work area at the scale `fit()` below would pick for
   * the model (`measure.ts`). Both inputs are read when called. The atlas is read further down,
   * after the session exists (the spec's "Why auto is measured at connect"), and before the
   * connect at the end of this function -- a failed read returns from here first -- but the
   * measure does not rely on that ordering: no atlas, or a display Electron cannot report, is
   * no measurement, which `resolveGeometry` turns into the model and a notice. Never a throw,
   * which would fail the connect over a window size.
   */
  // THE CURRENT FONT'S ATLAS, replaced by `switchFont`. This measure reads it at each CONNECT, so a
  // font switched mid-session sizes `-oversize auto` from the next connect on. The live screen is
  // never re-measured: a switch does not touch the session (spec §2, "Switching").
  let atlas: ReturnType<typeof readAtlas> | undefined;
  const measure = (setting: GeometrySetting | undefined): Size | undefined => {
    let area;
    try {
      area = screen.getPrimaryDisplay().workAreaSize;
    } catch {
      area = undefined;
    }
    return measureAuto(setting, area, atlas === undefined
      ? undefined
      : { width: atlas.geometry.cellWidth, height: atlas.geometry.cellHeight });
  };

  // The TLS choice the session's socket factory reads at each connect. Only the Connect dialog's
  // retry writes it (connectAttempt.ts); reconnect replays whatever it last held -- the LAST
  // EXPLICIT choice, which is the TLS trap's rule (core `session.ts`, `reconnect()`).
  const tlsChoice = { current: args.tls ?? DEFAULT_TLS };
  /**
   * THE USER'S TLS DEFAULT (review finding tls-1), NOT `tlsChoice`: what the running Connect
   * dialog's box starts at and what `onHost` falls back to. `tlsChoice` follows every attempt, an
   * ibm_hosts entry's included -- reconnect and the socket factory need the last attempt's real TLS
   * -- so reading it for the box made one plaintext entry the default for every host typed after
   * it. This one starts at the command line's own `-insecure` (before the entry resolved) and
   * only a non-entry attempt moves it (`userTlsAfter`, connectAttempt.ts).
   */
  const userTls = { current: launch.userTls ?? true };
  /**
   * WHETHER USER INPUT MAY REACH THE SESSION. True from the start for a command-line launch; in
   * 'dialog' mode false until the first successful connect (`goLive`), because the Connect dialog
   * stays up for retries AFTER this function has built the session. Without it the app menu's
   * accelerators were live behind the dialog: Ctrl+K opened a keypad whose Enter went through
   * `reconnectInstead` to the FAILED host with the old TLS choice, connecting behind an open
   * dialog with `afterConnect` never run; the Model menu changed geometry mid-dialog; and on macOS
   * Cmd+V in the Host field pasted into the session instead. So the menu is not installed until
   * then, and the `action` channel and every menu handler check this as a backstop.
   */
  let live = mode === 'connect';
  const ifLive = <A extends unknown[]>(f: (...a: A) => void) => (...a: A): void => { if (live) f(...a); };
  let session: Session;
  try {
    session = buildSession(args, measure, () => tlsChoice.current);
  } catch (err) {
    fail(explain(err));
    await maybeCapture(win, 1);
    return;
  }
  /*
    ONE `ClickState` FOR THE SESSION (15d piece A, Task 8). `saved` is x3270's `saved_cursor_addr`,
    the cursor a click 1 moved FROM, which a click 2 or 3 puts back. Its lifetime is the
    `Session`'s, as in the gateway (`web/src/main.ts`, one per `Session`): `startSession` runs once
    per process and builds this one `session`, and a reconnect (File -> Connect..., Recent, the
    dialog's retries) reuses that same object through the connector rather than building another.
    A state carried across a reconnect is never read stale either: a click 2 or 3 after a resize
    or a mode change is judged against the CURRENT screen, and the next click 1 overwrites it.
  */
  const clickState = newClickState();
  // `-cc`'s table, parsed ONCE like `-visualbell` is read once. `parseGuiArgs` already proved it
  // parses, so this cannot throw.
  const charClasses = args.charClass !== undefined ? parseCharClass(args.charClass) : DEFAULT_CHAR_CLASS;
  // THE CONNECTOR, IN BOTH MODES since 15b C: the dialog's presses, and File -> Connect... and
  // Recent in a running window, all go through it (`connectAttempt.ts`), so the model, the TLS
  // trap's ordering and the failure wording are one path.
  // An attempt whose host came from an ibm_hosts entry (`attempt(args, entryName)`) is worded
  // 'hostsfile' whichever connector made it: `Remove L: from NAME in ibm_hosts`, since the entry
  // ignores the box, the prompt and -insecure alike (spec 2026-12-02-host-list-design.md, item 9).
  const connector = makeConnector(session, tlsChoice,
    (err, target) => explain(err, { ...target, remedy: target.entryName !== undefined ? 'hostsfile' : remedy }), userTls);
  /**
   * FILE -> CONNECT... AND RECENT'S CONNECTOR: the same session, worded for the dialog whatever
   * started the run -- a TLS failure there says `Untick TLS in the Connect dialog`, not `use
   * -insecure`, which names a command line the user is not looking at (review, 2026-11-30).
   */
  const runningConnector = remedy === 'dialog' ? connector
    : makeConnector(session, tlsChoice,
      (err, target) => explain(err, { ...target, remedy: target.entryName !== undefined ? 'hostsfile' : 'dialog' }),
      userTls);
  // Before any connect, so the first connect's notice is printed too -- see the function.
  printGeometryNotices(session, process.stderr);
  // A NOTICE, on the status line and stderr (`notify`), not `fail`'s full-screen message, which
  // the first frame wiped. The renderer is loaded (`loadFile` was awaited) and holds it until that
  // frame draws it. A hosts-file message `fail` put up above wins the window: `showNotice` drops a
  // notice under a real message, and stderr keeps this one -- until today this one replaced it.
  const modelNote = monoModelNotice(args.model);
  if (modelNote !== undefined) notify(modelNote);

  /**
   * The atlas is read HERE and shipped over IPC, not fetched by the renderer.
   *
   * Two reasons, both found by running it: `fetch` on a `file://` URL is blocked in
   * Chromium, and a packaged app's resources live inside an asar archive that only the main
   * process can read. Sending it from here (at startup, and again at each font switch) avoids
   * both and keeps the renderer with no filesystem access at all.
   */
  /**
   * ALL SEVEN ATLASES, READ HERE AND ONCE (B3). The font ladder needs every font's cell before the
   * first Bigger. Reading the coverage with it is not worth deferring: 649,086 bytes for the
   * seven (431 glyphs x 1,506 pixels of cells) plus seven 4 KB JSON files, measured at about
   * 1.3 ms warm on 2026-12-01. Reading them here also keeps a broken install's failure where it
   * has always been: this guarded startup read, with its message. A lazy read could throw
   * inside a View -> Font click instead. The bundle copies and verifies all seven (Task 4).
   */
  const atlases = new Map<FontName, ReturnType<typeof readAtlas>>();
  /**
   * GUARDED like the two startup failures above, because a missing atlas is a REAL user's
   * broken install and not only a developer's half-built tree.
   *
   * `readAtlas` throws synchronously, and this runs inside `app.whenReady().then(async ...)`
   * where an uncaught throw is an unhandled rejection: MEASURED, that produced a warning on
   * stderr and then a BLANK WINDOW that sat until the harness timeout -- console-only
   * diagnosis, which is exactly what the rule at the top of this file forbids. A scoped
   * `npm run build -w @tn3270/gui` is enough to reach it; `assets.ts` records why.
   */
  try {
    // `layout.atlasDir` is undefined unbundled (canvas's own `assetDir()`), and `app/` in the bundle
    // -- stated, not left to `assetDir()` landing there by coincidence. See `appRoot.ts`.
    for (const name of FONT_NAMES) atlases.set(name, readAtlas(name, layout.atlasDir));
  } catch (err) {
    fail(explain(err));
    await maybeCapture(win, 1);
    return;
  }
  const atlasOf = (name: FontName): ReturnType<typeof readAtlas> => atlases.get(name)!;
  /** Every font's cell at scale 1, for the ladder. Fixed: the atlases are. */
  const fontCells = atlasCells((name) => atlasOf(name).geometry);
  atlas = atlasOf(chosenFont);
  // MUTABLE since B3: `send()` lays every frame out in this, and `switchFont` replaces it.
  let geometry = atlas.geometry;
  /** Ship one atlas to the renderer, with the blank columns of ITS OWN coverage. */
  const shipAtlas = (a: ReturnType<typeof readAtlas>): void => {
    win.webContents.send('atlas', {
      geometry: a.geometry, coverage: a.coverage, blank: [...blankColumns(a.coverage, a.geometry)],
    });
  };
  shipAtlas(atlas);

  /**
   * The KEYPAD window, created on first request and reused after that.
   *
   * ## IT REPLACED A `showKeypad` BOOLEAN AND A DRAW-LIST REGION
   *
   * Until 2026-10-06 the keypad was drawn INTO the canvas: a per-window flag here, a `keypad`
   * region in the `DrawList`, and `fit()` growing the window to make room. The user judged that
   * version "ugly" (3270 glyphs blitted through x3270's own atlas, so the buttons were characters
   * rather than buttons) and "modal in an annoying way" -- and explicitly NOT a problem for
   * taking up screen space, which is what ruled out merely shrinking it. The medium was the
   * problem, so it is real HTML controls now. Task 9 deletes the canvas side.
   *
   * ## NON-MODAL BY CONSTRUCTION, WHICH IS THE COMPLAINT ANSWERED STRUCTURALLY
   *
   * A separate window has no reason to steal the terminal's keyboard, so it can simply be left
   * open beside the screen. An in-canvas overlay had to own the display it was drawn on.
   *
   * ## NO PERSISTENCE, CONFIRMED ON ITS MERITS AND NOT AS A HOLDING POSITION
   *
   * x3270 remembers through its `keypadOn` resource ("Turn on pop-up keypad at start-up",
   * `x3270/x3270.c:264`) and we deliberately do not. The user's words: "making the user reopen
   * the keypad on each new application start, if they need it, is fine." **This is explicitly NOT
   * on the list of things a future preferences store should bring** -- reopening is one keystroke,
   * and a keypad that reappears unbidden costs window space to an operator who may not want it
   * this session. Recorded so the weaker reading ("wait for preferences") cannot invite someone to
   * add it the moment a preferences store exists.
   *
   * The transfer window below is this one's precedent in every structural respect; read it first.
   */
  let keypadWin: BrowserWindow | undefined;
  const openKeypadWindow = async (): Promise<void> => {
    // SHOW AND FOCUS AN EXISTING ONE rather than building a second. Same as the transfer window,
    // and here it is also what makes `Ctrl-K` idempotent: the chord OPENS, it does not toggle, so
    // pressing it twice must not stack two windows.
    if (keypadWin !== undefined && !keypadWin.isDestroyed()) {
      keypadWin.show();
      keypadWin.focus();
      return;
    }
    const kw = new BrowserWindow({
      icon: layout.icon,
      width: 560,
      height: 480,
      // As the terminal window does, so the content area is the size asked for.
      useContentSize: true,
      title: 'Keypad',
      // A CHILD of the terminal window so it travels with it, but NOT modal -- the whole point is
      // that it can be left up while the operator works on the screen behind it.
      parent: win,
      modal: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        // `.cjs`, compiled from keypadPreload.cts: an ESM preload cannot load, and when it fails
        // the bridge silently never appears -- a window whose 49 buttons all do nothing.
        preload: layout.preload('keypadPreload.cjs'),
      },
    });
    keypadWin = kw;
    // THE DEPRECATED FIVE-ARGUMENT FORM, matching the other two windows rather than
    // electron.d.ts's preferred shape. Electron 44 declares both; `level` is a NUMBER here and a
    // STRING in the new form, and the harnesses filter stdout on the literal `renderer[3]`. One
    // spelling across all three windows, one upgrade to do when the level finally moves.
    kw.webContents.on('console-message', (_e, level, message, line, sourceId) => {
      process.stdout.write(`keypad[${level}] ${sourceId}:${line} ${message}\n`);
    });
    // WITHOUT THIS A FAILED LOAD IS A BLANK WINDOW AND NOTHING ELSE. Measured on the transfer
    // window, where `ERR_FAILED (-2) loading transfer.html` was the line that explained it.
    kw.webContents.on('did-fail-load', (_e, code, desc, url) => {
      process.stdout.write(`keypad window failed to load ${url}: ${code} ${desc}\n`);
    });
    // CLEARED ON CLOSE, so the next `Ctrl-K` builds a fresh one instead of calling `show()` on a
    // destroyed object. The transfer window learned this the hard way -- see the recorded
    // closing-a-parent-skips-the-child-close finding.
    kw.on('closed', () => { keypadWin = undefined; });
    await kw.loadFile(layout.document('keypad.html'));
    /**
     * REPORT WHAT THE WINDOW ACTUALLY CONTAINS, once, after the load resolves.
     *
     * THE ONLY THING THAT CAN SEE A BLANK KEYPAD. `loadFile` resolving means the document
     * parsed; it says nothing about whether the module graph resolved, whether the preload
     * installed its bridge, or whether `createKeypadUi` ran -- and all three failures produce the
     * SAME window: a title, a heading, and no buttons. `did-fail-load` above catches a 404 on the
     * document itself and nothing deeper.
     *
     * So this counts the buttons in the DOM and prints the number. `clicks.mjs` reads the line to
     * bail early with a diagnosis instead of reporting 49 mysterious `NO BUTTON`s, and it is also
     * how this window was first proved to work at all.
     *
     * UNGATED, deliberately. It carries a COUNT and no screen content, so unlike the action log
     * it cannot leak what an operator typed -- which is the test every ungated write in this file
     * has to pass. One line per window open is not noise worth gating.
     *
     * A THROW HERE WOULD BE A HANG, so it is caught: this runs inside `app.whenReady()`'s promise
     * chain, where an unhandled rejection means `quitIfKeysOnly` never fires and the client sits
     * until the harness's timeout -- which reads as a broken client rather than a broken probe.
     */
    try {
      const count = await kw.webContents.executeJavaScript(
        'document.querySelectorAll(\'button[data-label]\').length');
      process.stdout.write(`keypad: buttons=${String(count)}\n`);
    } catch (err) {
      process.stdout.write(`keypad: PROBE FAILED ${explain(err)}\n`);
    }
  };

  /**
   * HELP -> ABOUT TN3270 (spec 2026-11-24-gui-identity-and-help-design.md section 3), built like
   * the Keypad window above: one window, focused if already open. The text is `aboutText`, rebuilt
   * on each send, and sent on load, on each 'connection' event and once a second while open, so the
   * counters stay live. Copy is done HERE, from the same function, so the copied text is exactly
   * the shown text. The Configuration values main does not hold as names are worded rather than
   * guessed: the scheme (a `Scheme` carries no name) is `default` or `set by -scheme`.
   */
  let aboutWin: BrowserWindow | undefined;
  const aboutNow = (): string => {
    const tls = tlsChoice.current.kind === 'plaintext'
      ? 'off'
      : `on (${tlsChoice.current.verify ? 'certificate verified' : 'certificate NOT verified'})`;
    // WHICH page this reads -- session.currentCodePage(), so About follows a Code Page menu pick
    // without a reconnect -- is the one piece of mutation 11 (Task 9) that stays witnessed only by
    // the Xvfb drive: main.ts has no unit tests, so a mutation to `args.codePage ?? DEFAULT_CODE_PAGE`
    // here would survive vitest. aboutCodePage's own shape (about.ts) is unit-tested.
    return aboutText(versionText('gui', process.versions), {
      model: aboutModel(session.geometrySetting, args.model),
      colorMode: session.colorMode() ? '3279 color' : '3278 mono',
      codePage: aboutCodePage(session.currentCodePage()),
      font: aboutFont(chosenFont),
      scheme: schemeName,
      keymap: 'built in',
    }, session.connectionInfo(), tls);
  };
  // THE MODEL LINE, LOGGED UNDER A SEAM when it changes, so a harness can read what About shows
  // after a Model-menu or Color Mode change without reading the window's DOM. Model only: the
  // rest of the text carries connection details that an ungated run must not print.
  let aboutModelLogged = '';
  // THE CODE PAGE LINE, logged the same gated way (15c Task 5): a harness driving Options ->
  // Code Page needs a witness that About followed the switch. openAboutWindow's `about: window
  // shows N chars` dump below does read the window's DOM, but only once, when the window opens;
  // this line also fires when About is ALREADY OPEN during a pick (pushAbout from onCodePage).
  let aboutCodePageLogged = '';
  const pushAbout = (): void => {
    if (aboutWin === undefined || aboutWin.isDestroyed()) return;
    const text = aboutNow();
    aboutWin.webContents.send('about:text', text);
    const line = text.split('\n').find((l) => l.startsWith('  Model: '))?.trim() ?? '';
    if (SEAM_ACTIVE && line !== aboutModelLogged) {
      aboutModelLogged = line;
      process.stdout.write(`about: ${line}\n`);
    }
    const codePageLine = text.split('\n').find((l) => l.startsWith('  Host EBCDIC code page: '))?.trim() ?? '';
    if (SEAM_ACTIVE && codePageLine !== aboutCodePageLogged) {
      aboutCodePageLogged = codePageLine;
      process.stdout.write(`about: ${codePageLine}\n`);
    }
  };
  ipcMain.on('about:copy', (e) => {
    if (aboutWin === undefined || aboutWin.isDestroyed() || e.sender !== aboutWin.webContents) return;
    clipboard.writeText(aboutNow()).catch((err: unknown) => {
      process.stdout.write(`about: copy failed: ${explain(err)}\n`);
    });
  });
  const openAboutWindow = async (): Promise<void> => {
    if (aboutWin !== undefined && !aboutWin.isDestroyed()) {
      aboutWin.show();
      aboutWin.focus();
      return;
    }
    const aw = new BrowserWindow({
      icon: layout.icon,
      width: 560,
      height: 460,
      useContentSize: true,
      title: 'About TN3270',
      parent: win,
      modal: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        preload: layout.preload('aboutPreload.cjs'),
      },
    });
    aboutWin = aw;
    const timer = setInterval(pushAbout, 1000);
    aw.on('closed', () => { clearInterval(timer); aboutWin = undefined; });
    aw.webContents.on('did-finish-load', pushAbout);
    await aw.loadFile(layout.document('about.html'));
    // REPORT WHAT THE WINDOW SHOWS, read back from its own DOM rather than what main sent, as the
    // Keypad window's load report does: a preload or boot failure leaves the <pre> empty.
    await new Promise((r) => setTimeout(r, 500));
    if (aw.isDestroyed()) return;
    const shown = String(await aw.webContents.executeJavaScript(
      "document.getElementById('about-text')?.textContent ?? ''"));
    process.stdout.write(`about: window shows ${shown.length} chars\n${shown}\n`);
  };

  /**
   * The FULL-KEYBOARD window, `Ctrl-B`, a second surface beside the keypad.
   *
   * ## THE SAME SHAPE AS `openKeypadWindow` ABOVE, DELIBERATELY AND ALMOST LINE FOR LINE
   *
   * Read that one first: every structural decision here is its, for its reasons -- lazy, reused,
   * a non-modal child of the terminal window, `closed` clearing the handle, a `console-message`
   * forward, a `did-fail-load` forward, and a button-count probe after the load resolves. Only
   * the differences are commented below, so that a reader can diff the two and find them.
   *
   * ## WHY A SECOND WINDOW RATHER THAN ONE SURFACE WITH TWO MODES
   *
   * The user asked for BOTH -- *"I like Ctrl-K for the quick special-keys overlay like we have
   * now. Maybe Ctrl-B for the full keyboard?"* -- and may later keep only one. Two windows means
   * dropping either is a deletion rather than an untangling, and neither depends on the other
   * existing. The web gateway makes the same call for the same reason (`web/src/bridge.ts`).
   *
   * ## THE SIZE IS MEASURED IN A REAL WINDOW, AND MY ARITHMETIC WAS WRONG
   *
   * I first wrote 760x300 from `ui.css`'s own note that the lower band is 24 key units at a 28px
   * pitch, so ~672px. **BOTH NUMBERS WERE WRONG**, and loading the document said so (2026-10-23,
   * content widths swept 700..900 against the rendered boxes):
   *
   *   content 760 -> the numpad REFLOWS BELOW the main block; root is 732x350
   *   content 780 -> the numpad sits BESIDE it;               root is 752x222
   *
   * THE REFLOW THRESHOLD IS BETWEEN 760 AND 780, so 760 opened the window in the narrow layout --
   * the tall stacked one the container query exists to provide for a cramped browser tab, not the
   * arrangement this keyboard is supposed to show. And the HEIGHT I picked was 300 against a real
   * 350 for the layout I accidentally selected: too short for either.
   *
   * 820x280 IS THE SHIPPED PAIR, with ~40px of margin over the 780 threshold rather than sitting
   * on it -- the threshold is a container query against THIS element's width, and the padding and
   * scrollbar between the window and that element are exactly the kind of thing that differs by
   * platform. 280 clears the measured 222 plus the `h1` and the page padding.
   *
   * `useContentSize` MAKES THESE THE CONTENT BOX rather than the frame, so the numbers mean what
   * they say on every platform's window decorations. A window the operator then shrinks merely
   * reflows and scrolls, which is correct -- this is a starting size, not a constraint.
   *
   * ## NOT RESIZED TO FIT AND NOT REMEMBERED, BOTH ON PURPOSE
   *
   * The keypad window's note settles persistence for this surface too, on the user's own words:
   * reopening is one keystroke, and a window that reappears unbidden costs screen space to an
   * operator who may not want it this session. Explicitly NOT on the list for a future
   * preferences store.
   */
  let keyboardWin: BrowserWindow | undefined;
  const openKeyboardWindow = async (): Promise<void> => {
    // SHOW AND FOCUS AN EXISTING ONE rather than building a second, which is what makes `Ctrl-B`
    // idempotent: the chord OPENS, it does not toggle, so pressing it twice must not stack two.
    if (keyboardWin !== undefined && !keyboardWin.isDestroyed()) {
      keyboardWin.show();
      keyboardWin.focus();
      return;
    }
    const kbw = new BrowserWindow({
      icon: layout.icon,
      width: 820,
      height: 280,
      useContentSize: true,
      title: 'Keyboard',
      parent: win,
      modal: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        // `.cjs`, compiled from keyboardPreload.cts: an ESM preload cannot load, and when it fails
        // the bridge silently never appears -- a window whose 118 caps all do nothing.
        preload: layout.preload('keyboardPreload.cjs'),
      },
    });
    keyboardWin = kbw;
    // THE DEPRECATED FIVE-ARGUMENT FORM, matching the other three windows rather than
    // electron.d.ts's preferred shape -- see the keypad window's note. One spelling across all
    // four windows, one upgrade to do when the level finally moves.
    kbw.webContents.on('console-message', (_e, level, message, line, sourceId) => {
      process.stdout.write(`keyboard[${level}] ${sourceId}:${line} ${message}\n`);
    });
    kbw.webContents.on('did-fail-load', (_e, code, desc, url) => {
      process.stdout.write(`keyboard window failed to load ${url}: ${code} ${desc}\n`);
    });
    kbw.on('closed', () => { keyboardWin = undefined; });
    await kbw.loadFile(layout.document('keyboard.html'));
    /**
     * REPORT WHAT THE WINDOW ACTUALLY CONTAINS, once, after the load resolves.
     *
     * THE ONLY THING THAT CAN SEE AN EMPTY KEYBOARD, and this surface has MORE ways to be empty
     * than the keypad does: `loadFile` resolving means the document parsed, and says nothing
     * about whether the import map answered all four specifiers, whether the preload installed
     * its bridge, or whether `createKeyboardUi` ran. All of those produce the SAME window -- a
     * title, a heading, and nothing else.
     *
     * `button[data-key]` AND NOT `button[data-label]`, which is the keypad's attribute:
     * `keyboardUi.ts` sets `data-key` to the cap's NAME, because several caps' legends are glyphs
     * and one is the spacebar whose label is empty. Counting the wrong attribute would report 0
     * on a perfectly good window.
     *
     * UNGATED, like the keypad's: it carries a COUNT and no screen content, so it cannot leak
     * what an operator typed.
     *
     * A THROW HERE WOULD BE A HANG, so it is caught -- this runs inside `app.whenReady()`'s
     * promise chain, where an unhandled rejection means `quitIfKeysOnly` never fires and the
     * client sits until the harness's timeout.
     */
    try {
      const count = await kbw.webContents.executeJavaScript(
        'document.querySelectorAll(\'button[data-key]\').length');
      process.stdout.write(`keyboard: buttons=${String(count)}\n`);
    } catch (err) {
      process.stdout.write(`keyboard: PROBE FAILED ${explain(err)}\n`);
    }
  };

  /**
   * The transfer window, created on first request and reused after that.
   *
   * LAZY because most sessions never transfer a file, and an Electron window costs a renderer
   * process. Reused rather than recreated so that reopening mid-transfer shows the RUNNING
   * state instead of a fresh form -- two submits would interleave two machines' frames on one
   * screen.
   *
   * ## ONE PER PROCESS, WHICH IS WHY THE HANDLERS BELOW ARE SAFE
   *
   * Everything in this block runs inside `app.whenReady().then(...)`, and that callback is
   * registered exactly ONCE at module scope (line 151). There is no `second-instance` or
   * `activate` handler in this file, so nothing re-enters it -- which matters because
   * `ipcMain.handle` THROWS on a second registration for the same channel ("Attempted to
   * register a second handler for 'transfer:browse'") and `app.on('before-quit')` would
   * accumulate a listener per entry. Both are therefore correct HERE and would be bugs if this
   * callback ever became re-entrant; a second window per process needs the three handlers and
   * the quit hook hoisted to module scope, keyed on which window asked.
   */
  let transferWin: BrowserWindow | undefined;
  let transfer: ReturnType<typeof createTransferController> | undefined;

  const openTransferWindow = async (): Promise<void> => {
    if (transferWin !== undefined && !transferWin.isDestroyed()) {
      transferWin.show();
      transferWin.focus();
      return;
    }
    const tw = new BrowserWindow({
      icon: layout.icon,
      width: 460,
      // 480, NOT THE 420 IT WAS, since `Remap characters` joined (2026-12-17). Its label wraps to two
      // lines in the 90px label column, and with every field shown (an ascii send with a Recfm on
      // TSO: eleven rows) the content MEASURED 449-450px under Xvfb (scrollHeight 449 in a 420px
      // window; Start's bottom at y=437, the button row's bottom plus body margin at 450), putting
      // Start and Cancel below the fold. 480 leaves 30px of slack over that.
      height: 480,
      useContentSize: true,
      title: 'File Transfer',
      // A CHILD of the terminal window so it travels with it, but NOT modal: the operator may
      // want to look at the screen behind it, and a 3270 transfer is typed at a command prompt
      // they may need to see.
      parent: win,
      modal: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        // `.cjs`, compiled from transferPreload.cts: an ESM preload cannot load.
        preload: layout.preload('transferPreload.cjs'),
      },
    });
    transferWin = tw;
    // Same forwarding as the main window: a renderer that throws otherwise produces a window
    // that does nothing with no explanation anywhere.
    //
    // THE DEPRECATED FIVE-ARGUMENT FORM, MATCHING THE MAIN WINDOW'S HANDLER ABOVE RATHER THAN
    // electron.d.ts's preferred shape. Electron 44 still declares both -- `(details, level,
    // message, line, sourceId)` with the last four marked `@deprecated` -- and `level` is a
    // NUMBER there, where the `details.level` of the new form is a STRING ('info' | 'warning' |
    // 'error' | 'debug'). That difference is not cosmetic for the harnesses: `shot.mjs`,
    // `keys.mjs` and `clicks.mjs` all filter stdout on the literal `renderer[3]`, and each
    // records that the numeric level is deprecated and will drift silently on an upgrade. Using
    // the new shape here would print `transfer[error]` while the main window printed
    // `renderer[3]` -- two spellings of one thing in one stream, for a window whose log nothing
    // greps yet. One spelling, one upgrade to do when the level finally moves.
    tw.webContents.on('console-message', (_e, level, message, line, sourceId) => {
      process.stdout.write(`transfer[${level}] ${sourceId}:${line} ${message}\n`);
    });
    tw.webContents.on('did-fail-load', (_e, code, desc, url) => {
      process.stdout.write(`transfer window failed to load ${url}: ${code} ${desc}\n`);
    });

    transfer = createTransferController({
      send: (channel, payload) => {
        if (!tw.isDestroyed()) tw.webContents.send(channel, payload);
      },
      // THE WINDOW, NOT THE BUTTON, and the dep is named `focusWindow` for that reason -- see its
      // docstring. `webContents.focus()` moves focus to no particular control; the form's only
      // enabled control while a transfer runs IS Cancel, because `setRunning(true)` disables
      // everything else, so bringing the window forward is the whole of the remedy. `show()`
      // first, because a close attempt can come from a window that is behind the terminal.
      focusWindow: () => { tw.show(); tw.focus(); },
      openDialog: async () => {
        // THE STUB SUBSTITUTES THE WHOLE DIALOG, never merely its default. A real modal under Xvfb
        // has nobody to click it and would HANG the harness -- a stall, not an error.
        if (SEAM.transferPath !== '') return SEAM.transferPath;
        // `tw` AS THE FIRST ARGUMENT IS WHAT MAKES THIS WINDOW-MODAL (the `showOpenDialog(window,
        // options)` overload, electron.d.ts:7850), which is what closes the interleaving recorded
        // in the AS BUILT notes: a parentless dialog leaves Start clickable while it is open, and
        // a late resolution then lands mid-transfer. `transferUi.ts`'s post-await `isRunning`
        // check is the primary guard for that and stays -- this is the half that stops the race
        // being reachable at all.
        const r = await dialog.showOpenDialog(tw, {
          title: 'Send which file?',
          properties: ['openFile'],
        });
        return r.canceled ? undefined : r.filePaths[0];
      },
      saveDialog: async (suggestedName) => {
        // Same stub, same reason as `openDialog` above.
        if (SEAM.transferPath !== '') return SEAM.transferPath;
        const r = await dialog.showSaveDialog(tw, saveDialogOptions(suggestedName));
        // `filePath`, SINGULAR, and a STRING rather than an optional one: `SaveDialogReturnValue`
        // (electron.d.ts:23629-23637) gives '' when the dialog was canceled, where
        // `OpenDialogReturnValue` gives a `filePaths` array. So the `canceled` check is what
        // distinguishes them, and returning '' would put an empty path in the form's Local file
        // field -- erasing whatever the operator had typed, which `browseLocal` treats `undefined`
        // as specifically meaning it must not do.
        return r.canceled ? undefined : r.filePath;
      },
      startTransfer: (opts) => startTransfer({ ...opts, session, files: nodeTransferFiles }),
      buildCommand: (keywords) => transferCommand(keywords),
    });

    // THE CLOSE GUARD. `preventDefault` on `close` is what makes an accidental Cmd-W or red
    // button unable to abandon a running transfer; Cancel is the only route out.
    tw.on('close', (e) => {
      if (transfer?.shouldPreventClose() === true) {
        e.preventDefault();
        transfer.onCloseAttempt();
      }
    });
    tw.on('closed', () => {
      // GUARDED ON IDENTITY, because `closed` can arrive after a replacement window has already
      // been built: `openTransferWindow` only reuses a window that is not destroyed, so a
      // destroyed-but-not-yet-notified window would otherwise clear the NEW window's controller
      // and leave `transfer` undefined while a form sat on screen -- every submit answered 'the
      // transfer window is not open'. Nothing reaches `transfer = undefined` in that case now.
      if (transferWin !== tw) return;
      /**
       * CANCEL BEFORE CLEARING -- THE FOURTH INSTANCE OF THE TEARDOWN BUG, AND IT IS REACHABLE.
       *
       * `closed` can mean "the window was destroyed out from under a LIVE transfer", not only
       * "nothing was running". MEASURED in real Electron: closing a child window's PARENT destroys
       * the child and fires the child's `closed` WITHOUT EVER FIRING ITS `close`. So an operator
       * who closes the terminal window mid-transfer never reaches the close guard above at all.
       *
       * WHY `before-quit` IS NOT SUFFICIENT ON ITS OWN, which is the non-obvious part: the order
       * is `closed` -> this handler -> `window-all-closed` -> `app.quit()` -> `before-quit`. So by
       * the time the quit hook runs, `transfer` is ALREADY `undefined` and it has nothing left to
       * cancel. Observed: `cancel() was called 0 time(s)`, with `session.dft` still set and the
       * host waiting for a frame that never comes -- the spec's "session.dft set with the window
       * gone", reached by a different door than the identity guard above is watching.
       *
       * NOT A DOUBLE CANCEL on the ordinary paths. A `closed` that follows a REFUSED close can
       * only happen after the transfer ended -- `onDone` cleared `run` -- so `shutdown` finds
       * nothing and does nothing. Cmd-Q genuinely does reach `before-quit` first (verified order:
       * `before-quit` -> child `close` -> PREVENTED -> `closed`), and `shutdown` is idempotent, so
       * the two hooks overlapping costs nothing. `TransferRun.cancel` is itself idempotent too
       * (`transferRun.ts:388`).
       */
      // `'windowGone'` AND NOT `'sessionLost'`: the form this reason decides about has already been
      // destroyed, so there is nothing on screen to tell. `shutdown`'s own docstring has the split.
      transfer?.shutdown('windowGone');
      transferWin = undefined;
      transfer = undefined;
    });

    await tw.loadFile(layout.document('transfer.html'));
    await driveTransferWindow(tw, win, session);
  };

  /**
   * THE SIXTH SEAM'S ENTRY POINT: open the transfer window because `TN3270_GUI_TRANSFER` is set.
   *
   * A WRAPPER RATHER THAN A CALL AT EACH SITE, so the "is the seam active?" question is asked in one
   * place. `main.ts`'s own `SEAM` docstring records why that matters: three places once asked "is
   * the keys seam active?" with their own inline emptiness checks, agreed only by coincidence, and
   * one of them was the gate keeping a typed password off stdout.
   *
   * CALLED FROM THE REPLAY AND LIVE PATHS, after the input seams and before `maybeCapture`. Not from
   * the URL branch: there is no `Session` there, no `openTransferWindow` in scope, and
   * `TN3270_GUI_CLICKS` is ignored in that mode for the same reason -- an untested call site is a
   * claim this file has not earned.
   *
   * AFTER the keys, which matters for composition rather than for this seam alone: `keys.mjs` sends
   * a real Ctrl+T, and that opens the window through the `action` handler. Reaching here afterwards
   * finds the window already open, `openTransferWindow` shows and focuses it, and `driveTransferWindow`
   * is NOT re-entered -- it runs from the `loadFile` path only. A chord run therefore cannot be
   * driven by this seam, which is correct: `keys.mjs` sets no `TN3270_GUI_TRANSFER`.
   */
  const maybeOpenTransferWindow = async (): Promise<void> => {
    if (SEAM.transfer === '') return;
    // NOTHING NEW ONCE A SEAM HAS GIVEN UP: see `shuttingDown`. Opening a window while the process
    // is exiting produces an ERR_FAILED rejection that buries the line explaining the real failure.
    if (shuttingDown) return;
    await openTransferWindow();
  };

  /**
   * ONE REGISTRATION PER PROCESS, for the reason given at `transferWin` above.
   *
   * Registered OUT HERE rather than inside `openTransferWindow`, which is the difference between
   * working and crashing: `ipcMain.handle` throws on a second handler for the same channel, so
   * registering them per window would die the second time the operator closed the form and
   * pressed Ctrl-T again -- and that throw would come out of `openTransferWindow`'s promise,
   * i.e. as an unhandled rejection with no window, which is this file's worst failure shape.
   *
   * They tolerate a MISSING controller rather than assuming one, because these channels outlive
   * any particular window: the preload is only loaded by the transfer window, so in practice
   * nothing can call them while it is closed, but a handler that threw on the way to finding out
   * would reject the renderer's `invoke` with a stack trace instead of an answer.
   */
  ipcMain.handle('transfer:browse', async (_e, direction: string, suggestedName: unknown) =>
    transfer === undefined
      ? undefined
      : transfer.browse(direction, suggestedNameFrom(suggestedName)));
  ipcMain.handle('transfer:submit', async (_e, keywords: readonly string[]) =>
    transfer === undefined
      ? { ok: false, error: 'the transfer window is not open' }
      : transfer.submit(keywords));
  ipcMain.on('transfer:cancel', () => { transfer?.requestCancel(); });

  /**
   * A QUIT CANCELS A RUNNING TRANSFER RATHER THAN BEING BLOCKED BY IT.
   *
   * The window refuses a close while running; it must not make the application unquittable.
   * Canceling here is what tells the host to leave transfer mode -- walking away leaves its
   * program waiting for a frame that never comes.
   *
   * ONE LISTENER, for the same scope reason as the handlers above: `app.on` accumulates, and a
   * per-window registration would cancel the same transfer once per window ever opened.
   * `shutdown` is safe to reach with nothing running, and swallows a `cancel` that throws --
   * which it can, on a dropped session -- because a throw here would be the unquittable app this
   * hook exists to prevent.
   */
  app.on('before-quit', () => { transfer?.shutdown('quit'); });

  /**
   * Compute the DRAW LIST here and send that, rather than sending the snapshot.
   *
   * `drawList` needs core's palette and code page, and a browser cannot resolve a bare
   * specifier like `@tn3270/core` without a bundler -- measured: the renderer failed with
   * "Failed to resolve module specifier". Doing it in main means the renderer imports only
   * its own relative modules, which is also less for it to know. It already owns no
   * protocol state, so a dropped or coalesced frame costs a repaint and never correctness.
   */
  /**
   * Grow the window to hold the whole screen, once we know how big the screen is.
   *
   * NOT COSMETIC. The screen geometry is not known until the host has spoken -- VM sends
   * Erase/Write Alternate and a model 4 becomes 43 rows -- and 44 rows of 14px is 616px,
   * which does not fit the 600px default. The first live run against VM CLIPPED the bottom
   * 16px, losing the entire OIA row: the host's own data and our status line, silently.
   *
   * The TUI refuses to draw rather than clip, because it cannot resize a terminal. A window
   * CAN resize, so it does -- and the scale follows the design's rule: the largest integer
   * multiple whose screen fits within 80% of the display work area, minimum 1.
   *
   * The rule itself is `windowScale` in measure.ts, which `-oversize auto`'s `measureDisplay` also
   * calls, so an auto-sized screen is drawn at the scale the model would have been; there is one
   * copy of the 0.8, and `measure.test.ts` tests it.
   */
  let sized = '';
  /*
    THE VIEW MENU'S SCALE (B2 Part 2b) goes through here: `targetScale` is Fit's `windowScale` when
    nothing is chosen, else the choice clamped to the work area, so a geometry change keeps the
    chosen scale. `force` is a View command, which must resize though the list is the same size.
  */
  const fit = (list: { width: number; height: number }, force = false): void => {
    const key = `${list.width}x${list.height}`;
    if (key === sized && !force) return;             // most frames change nothing
    sized = key;
    const scale = targetScale(chosenScale, list, screen.getPrimaryDisplay().workAreaSize);
    win.setContentSize(list.width * scale, list.height * scale);
    if (force && SEAM_ACTIVE) {
      const [w, h] = win.getContentSize();
      // ONE LINE PER VIEW COMMAND, read back from the window. B3 added the font, so a step that
      // crosses a font is visible to a harness (Task 13's font-ladder.mjs).
      process.stdout.write(`view: font=${chosenFont} scale=${scale} content=${w}x${h}\n`);
    }
    refreshViewMenu();
  };

  const send = (): void => {
    const snapshot = session.screen.snapshot();
    const oia = session.oia.toText();
    const list = drawList(
      snapshot, resolve(snapshot, { highlightBold }), geometry, scheme, oia === '' ? undefined : oia,
      { cursorColor },
    );
    lastList = list;
    fit(list);
    win.webContents.send('frame', list);
    // This frame paints over any message the renderer showed (its `onFrame` clears `errored`).
    messageUp = false;
  };
  /**
   * What the Edit menu's renderer calls hand `callRenderer` (`menuActions.ts`): a failure to the
   * status line, as the paste warnings below, and a line on stdout. The send is guarded: a window
   * gone when the call rejected has no renderer, and sending to it throws inside the catch.
   */
  const rendererCallDeps = (): RendererCallDeps => ({
    run: (code) => win.webContents.executeJavaScript(code) as Promise<unknown>,
    warn: (m) => { if (!win.isDestroyed()) win.webContents.send('status-notice', m); },
    report: (l) => { process.stdout.write(`${l}\n`); },
    explain: (err) => explain(err),
  });
  /**
   * What both pastes -- Edit -> Paste (`onPaste`) and `insertSelection` -- hand `pasteFrom`
   * (`insertSelection.ts`): the modes READ LATE, as Options has them when the read resolves; the
   * warning to the status line over `status-notice` (`preload.cts`'s `onNotice`), which the
   * renderer draws over the OIA and keeps across the frame `pasteFrom` sends after it. It went over
   * `error-message` until 2026-12-27, which blacked the screen out and was wiped by that frame.
   */
  const pasteDeps = (): PasteDeps => ({
    session,
    modes: () => pasteModes,
    warn: (m) => { win.webContents.send('status-notice', m); },
    send,
    report: (l) => { process.stdout.write(`${l}\n`); },
  });
  /**
   * SWITCH THE FONT (B3). THE ORDER IS THE POINT:
   *  1. `atlas` and `geometry` first, so the measure and every later frame use the new cell.
   *  2. The new atlas to the renderer. Its `onAtlas` (Task 5) resets the tint cache, which also
   *     drops any tint build in flight from the old atlas. Then it clears `errored` and repaints its
   *     `last`, which is still laid out in the OLD cell size. With no tint built yet that repaint
   *     draws backgrounds only, and each tint that lands repaints `last` with the NEW font's bitmaps.
   *  3. A FRESH FRAME at once (`send()`), laid out in the new cell size, so the renderer's `last`,
   *     `lastList` and the window move together. Without it the renderer keeps drawing the
   *     old-layout `last` in the new font's bitmaps, and the window keeps the old size, until the
   *     host next speaks. In replay the host never speaks again.
   *  4. A forced fit, which resizes to the chosen scale and prints the one `view:` line.
   * The session and the connection are not touched. NEVER CALLED WHILE A MESSAGE IS UP: steps 2
   * and 3 would both paint over it, which is why `applyView`, the only caller, checks `messageUp`.
   */
  const switchFont = (font: FontName): void => {
    const next = atlasOf(font);
    chosenFont = font;
    atlas = next;
    geometry = next.geometry;
    shipAtlas(next);
    send();
    pushAbout();
    if (lastList !== undefined) fit(lastList, true);
  };
  session.on('screen', send);
  session.on('connect', send);
  session.on('disconnect', send);
  const retitle = (): void => {
    if (win.isDestroyed()) return;
    win.setTitle(windowTitle(session.connectionInfo()));
    // Read back from the window, so the log shows what the title bar holds, not what was asked.
    process.stdout.write(`title: ${win.getTitle()}\n`);
  };
  session.on('connection', retitle);
  retitle();
  session.on('connection', pushAbout);

  // THE HOST'S ALARM (WCC bit; core emits 'alarm'), rung as x3270's ring_bell does: the system
  // beep, or with -visualbell a flash of the window instead (x3270/screen.c:5457).
  session.on('alarm', () => {
    if (args.visualBell) win.webContents.send('flash'); else shell.beep();
    if (SEAM_ACTIVE) process.stdout.write(`bell: ${args.visualBell ? 'visual' : 'audible'}\n`);
  });

  /**
   * THE APPLICATION MENU, and the app's first -- `setApplicationMenu` was never called before
   * copy/paste needed somewhere to live. Built HERE, after `send` exists, because Paste needs it
   * to repaint -- and installed here too on the command line, but only once connected when the
   * Connect dialog is up (`live`, `goLive`).
   *
   * ## ITS ITEMS ARE INERT WHILE THE TRANSFER WINDOW HAS FOCUS
   *
   * AN ACCELERATOR REGISTERED HERE FIRES REGARDLESS OF WHICH WINDOW IS FOCUSED, so with the
   * transfer window open a `Cmd-V` would paste into the SESSION BEHIND IT -- the operator would
   * watch their clipboard land in a 3270 field while typing into an HTML form. That window's
   * fields are HTML inputs and get Chromium's native clipboard behavior for free, so the right
   * answer is to DECLINE rather than to forward. Same family as the recorded
   * closing-a-parent-skips-the-child-close finding: two windows, one global mechanism, and the
   * second window is the one nobody remembers.
   *
   * `isDestroyed()` BEFORE `isFocused()`, in that order: calling a method on a destroyed
   * BrowserWindow throws, and a closed transfer window leaves `transferWin` set.
   */
  const transferHasFocus = (): boolean => {
    const tw = transferWin;
    return tw !== undefined && !tw.isDestroyed() && tw.isFocused();
  };
  // `[...]` AND NOT A CAST, AND NO CAST AT ALL BEYOND IT: `buildMenuTemplate` returns a `readonly`
  // array and `buildFromTemplate` wants a mutable one, which is a real difference rather than a
  // nuisance -- Electron is free to sort or splice the array it is handed. A spread gives it its
  // own copy and keeps the template immutable on our side.
  //
  // THE REST TYPECHECKS STRUCTURALLY, which is the point of `menu.ts` not importing Electron:
  // `MenuItemTemplate` is assignable to `MenuItemConstructorOptions` because its `role` is a
  // LITERAL union rather than `string`. It was `string` first, and that does not overlap with
  // Electron's 40-name union at all -- TypeScript refuses even an `as` between them -- so the
  // alternative was an `as unknown as` double cast right here, which would have switched off
  // checking on the whole template to paper over one field.
  /**
   * THE MODEL MENU'S INPUTS, read off the session every time rather than cached: the setting
   * changes on every accepted choice and `connected` on every connect and disconnect.
   *
   * UNDEFINED FOR A LEGACY SESSION (`--terminal-type`), which therefore gets NO Model menu at all:
   * its terminal type was fixed at construction, `setGeometry` refuses it outright, and a menu of
   * eight models that all refuse would be eight controls that cannot work. `geometrySetting` is
   * the test, the same one the CLI's `Set()` makes.
   *
   * `startupFixed` is the `-oversize <cols>x<rows>` from argv, if that is what was given: the
   * only fixed size the menu can offer, because its choices are picked, never typed (the spec).
   */
  const startupOversize = args.oversize;
  const startupFixed: Size | undefined = startupOversize?.kind === 'fixed'
    ? { rows: startupOversize.rows, cols: startupOversize.cols } : undefined;
  const geometryMenu = (): GeometryMenu | undefined => {
    const current = session.geometrySetting;
    if (current === undefined) return undefined;
    return {
      // CONNECTING TOO: `setGeometry` refuses during an attempt in flight (`isConnecting`), which
      // has already resolved the setting it will advertise.
      models: Object.keys(KNOWN_MODELS), current,
      connected: session.isConnected() || session.isConnecting(),
      ...(startupFixed !== undefined ? { startupFixed } : {}),
    };
  };
  /**
   * THE MENU IS MUTATED BY ID, NEVER REBUILT. `MenuItem.checked` and `.enabled` are writable
   * ("This property can be dynamically changed", electron.d.ts), and rebuilding the application
   * menu to change two booleans would re-create the macOS app menu and every accelerator in it.
   *
   * CALLED AFTER EVERY CLICK, ACCEPTED OR REFUSED: Electron checks a clicked radio item itself,
   * before our handler runs, so a refused choice would otherwise be left looking chosen.
   * `enabled` is written on EVERY item; `checked` only on the one true item of each group, which
   * clears the rest -- `applyChoiceStates` (menu.ts) records the measurement: assigning `false`
   * to a radio item's `checked` CHECKS it. `modelMenuStates` is the same function the template
   * was built from, so the menu cannot drift from the session.
   *
   * ON FOUR EVENTS. 'geometry' is the first thing `connect()` emits, before its socket opens and
   * with `isConnecting()` already true, so it disables the items for an attempt in flight;
   * 'connectSettled' re-enables them when an attempt FAILS, which emits nothing else; 'connect'
   * and 'disconnect' cover the rest.
   */
  const refreshModelMenu = (): void => {
    const g = geometryMenu();
    const menu = Menu.getApplicationMenu();
    if (g === undefined || menu === null) return;
    applyChoiceStates(modelMenuStates(g), (id) => menu.getMenuItemById(id));
  };
  for (const ev of ['geometry', 'connecting', 'connect', 'connectSettled', 'disconnect'] as const) {
    session.on(ev, refreshModelMenu);
  }
  /**
   * THE OPTIONS MENU (B2 Part 2a), read off the live settings and the session, and refreshed by id
   * on the same four events and after every click, for the reasons `refreshModelMenu` gives.
   * `colorModeChoice` is absent under `-mono` (x3270 omits the items, `menubar.c:2313`) and for a
   * `--terminal-type` session, which has no model prefix to swap.
   */
  const optionsMenu = (): OptionsMenu => {
    const g = session.geometrySetting;
    return {
      schemes: SCHEME_NAMES, scheme: schemeName, mode3279: session.colorMode(),
      ...(args.mono !== true && g !== undefined ? { colorModeChoice: isColorModel(g) } : {}),
      connected: session.isConnected() || session.isConnecting(),
      highlightBold, cursorColor, overlayPaste: pasteModes.overlay, marginedPaste: pasteModes.margined,
      selectUrl, codePage: session.currentCodePage().name,
    };
  };
  // A FUNCTION DECLARATION, hoisted, because `fit` and the window's 'resize' call it and a `const`
  // read before its line throws (TDZ; memory: optional chaining does not guard it).
  function refreshViewMenu(): void {
    const menu = Menu.getApplicationMenu();
    if (menu === null || win.isDestroyed()) return;
    applyChoiceStates(viewMenuStates(viewMenu()), (id) => menu.getMenuItemById(id));
  }
  const refreshOptionsMenu = (): void => {
    const menu = Menu.getApplicationMenu();
    if (menu === null) return;
    applyChoiceStates(optionsMenuStates(optionsMenu()), (id) => menu.getMenuItemById(id));
  };
  for (const ev of ['geometry', 'connecting', 'connect', 'connectSettled', 'disconnect'] as const) {
    session.on(ev, refreshOptionsMenu);
  }
  /**
   * WHAT THE WINDOW DRAWS NOW: the font, its scale-1 list and the content size. The scale is read
   * off the window (`viewStep` -> `currentScale`), so a resize by hand moves it, as in B2 Part 2b.
   * Undefined before the first frame, when Bigger and Smaller are both disabled. A DESTROYED
   * window reads the same way, as nothing drawn: `getContentSize` throws on it, and a View click
   * can still arrive from the macOS app menu during teardown (`applyView` has the same guard).
   */
  const drawnNow = (): Drawn | undefined => {
    if (lastList === undefined || win.isDestroyed()) return undefined;
    const [w, h] = win.getContentSize();
    return { font: chosenFont, list: lastList, content: { width: w!, height: h! } };
  };
  /** One ladder step from what is drawn, bounded by the whole work area; undefined at an end. */
  const ladderStep = (dir: 1 | -1): ReturnType<typeof viewStep> =>
    viewStep(fontCells, drawnNow(), screen.getPrimaryDisplay().workAreaSize, dir);
  /** THE VIEW MENU (B3): Bigger and Smaller enabled while the ladder has a step that way. */
  const viewMenu = (): ViewMenu => ({
    canBigger: ladderStep(1) !== undefined, canSmaller: ladderStep(-1) !== undefined,
    font: chosenFont, appearance,
  });
  /**
   * A View command: draw `font` at `scale` (undefined is Fit). It switches the font only if it
   * changed, and either way ends in exactly one forced fit, so one command prints one `view:` line.
   *
   * REFUSED WHILE A MESSAGE IS UP (`messageUp`): nothing changes, neither the font nor the scale
   * nor the window, and the message stays where it is. A font switch paints the stale screen over
   * the message (see `messageUp`); a size change alone would only re-wrap it, but the rule (spec
   * item 10) is one rule for all five commands, so the operator reads the message first. The next
   * frame takes the message down, and the command works again from then on. Not deferred: a click
   * that waited for a reconnect and then resized the window would come as a surprise. Under the
   * seams it prints one `view-refused:` line instead of a `view:` line. The prefix is different, so
   * a harness counting `view:` lines is not affected. `refreshViewMenu` puts Electron's own radio
   * check back on the font still drawn, because a Font click has already moved it.
   */
  const applyView = (font: FontName, scale: number | undefined): void => {
    if (win.isDestroyed()) return;
    if (messageUp) {
      if (SEAM_ACTIVE) process.stdout.write('view-refused: a message is shown\n');
      refreshViewMenu();
      return;
    }
    chosenScale = scale;
    if (font !== chosenFont) switchFont(font);
    else if (lastList !== undefined) fit(lastList, true);
  };
  /** Bigger (1) or Smaller (-1). At an end there is no step, and nothing happens. */
  const ladderMove = (dir: 1 | -1): void => {
    const next = ladderStep(dir);
    if (next !== undefined) applyView(next.font, next.scale);
  };
  win.on('resize', () => { refreshViewMenu(); });
  /** An Options change that only redraws: set, repaint, refresh the menu. */
  const restyle = (change: () => void): void => {
    change();
    send();
    refreshOptionsMenu();
  };
  // BUILT HERE, INSTALLED BY `goLive` -- at once in 'connect' mode, so the command line's order is
  // unchanged; after the first successful connect in 'dialog' mode. Building a menu has no effect
  // until it is installed: its accelerators are registered by `setApplicationMenu`. Every handler
  // is also `ifLive`-gated, as a backstop -- see `live`.
  /**
   * THE FILE MENU'S CONNECTION ITEMS (15b C), read off the session and the recent list, refreshed by
   * id on the same four events as the other menus.
   */
  let recentList: RecentHost[] = readRecent(recentPath(), nodePrefsFs);
  // `hosts` is the launch's one read (item 4); `noOther` is evaluated per build in menu.ts (item 14),
  // and the 'connect' handler below rebuilds the menu once a recent is added.
  const fileMenu = (): FileMenu => ({
    connected: session.isConnected(), connecting: session.isConnecting(), recent: recentList,
    hosts: hosts.entries, noOther: args.noOther === true,
  });
  // A FUNCTION DECLARATION, hoisted, for the reason `refreshViewMenu` gives.
  function refreshFileMenu(): void {
    const menu = Menu.getApplicationMenu();
    if (menu === null) return;
    const f = fileMenu();
    applyChoiceStates(fileMenuStates(f, f.recent.length), (id) => menu.getMenuItemById(id));
  }
  for (const ev of ['geometry', 'connecting', 'connect', 'connectSettled', 'disconnect'] as const) {
    session.on(ev, refreshFileMenu);
  }
  /**
   * RECORD A SUCCESS in the recent list (15b C, spec "The behavior" 6-7): the host the last attempt
   * was for (`attemptHost`), whichever path made it, reconnects included. A failed write is said on
   * stderr and changes nothing else. The menu is rebuilt only once live.
   */
  session.on('connecting', () => {
    if (nextHost !== undefined) attemptHost = nextHost;
    nextHost = undefined;
  });
  session.on('connect', () => {
    const h = attemptHost;
    if (h === undefined || h.host === '') return;
    const r = recordRecent(recentPath(), { ...h, time: Date.now() }, nodePrefsFs);
    recentList = r.recent;
    if (r.error !== undefined) process.stderr.write(`recent hosts: could not save ${recentPath()}: ${r.error}\n`);
    if (SEAM_ACTIVE || SEAM.connect !== '') process.stdout.write(`recent: ${h.host}\n`);
    if (live) installMenu();
  });

  /** The model the running dialog's dropdown starts on, and a Recent pick connects with. */
  const currentModel = (): string => connectModels(modelKey(session.geometrySetting?.model)).default;
  /**
   * A mid-run form is parsed against the startup command line WITHOUT ITS HOST, by the host's own
   * position (`GuiArgs.hostIndex`): a command-line launch's argv has it, and the form brings its
   * own. A dialog launch's argv never had one (its host came from `dialogToArgv`), so it is whole.
   */
  const runningArgv = mode === 'connect' ? withoutIndex(startupArgv, args.hostIndex) : [...startupArgv];
  const parseForm = (form: unknown) => submitConnect(form, runningArgv, hosts.entries);

  /**
   * A MENU CONNECT -- File -> Recent, and the host list's entries (Task 9's `onHost`): one attempt
   * at `host` as if typed into the dialog with the TLS box at `tls`, its failure through `fail()`
   * (stderr, and the notice over the window), as a command-line connect's is. A host matching an
   * ibm_hosts entry ignores `tls` and uses the entry's (host list, items 7, 8, 12); the recent it
   * records carries the TLS used.
   */
  const connectHost = async (host: string, tls: boolean): Promise<void> => {
    if (session.isConnected() || session.isConnecting()) return;
    const r = parseForm({ host, model: currentModel(), tls });
    if (!r.ok) { fail(r.error); return; }
    nextHost = r.recent;
    const result = await runningConnector.attempt(r.args, r.entry?.name);
    nextHost = undefined;
    if (!result.ok) fail(result.error);
    else noticeLogin(r.entry, fail);
  };

  /**
   * FILE -> CONNECT... (15b C): the Connect dialog over this window, in 'running' mode -- Cancel, not
   * Quit, and closing it never quits. Cancel, Escape or the close box during an attempt cancel the
   * attempt (`Session.disconnect()`); the dialog is modal, so File -> Disconnect cannot be reached
   * while it is up. A second Connect... focuses the open one.
   *
   * THE CONNECT SEAM drives it too, on a command-line launch, where no startup dialog consumed the
   * forms: the first running dialog types them (Task 8's witness).
   */
  let runningDialog: BrowserWindow | undefined;
  let seamForRunning = mode === 'connect' ? SEAM.connect : '';
  function openRunningDialog(): void {
    if (runningDialog !== undefined && !runningDialog.isDestroyed()) { runningDialog.focus(); return; }
    if (win.isDestroyed() || session.isConnected() || session.isConnecting()) return;
    let inFlight = false;
    let closeAfter = false;
    const close = (): void => { setImmediate(() => { if (cw !== undefined && !cw.isDestroyed()) cw.close(); }); };
    const owner: DialogOwner = {
      mode: 'running',
      // No `notice`: the hosts file's launch message is the startup dialog's (spec item 16).
      init: () => ({
        ...connectModels(modelKey(session.geometrySetting?.model)), mode: 'running',
        tls: userTls.current,
        ...dialogLists(hosts.entries, recentList, args.noOther === true),
      }),
      submit: async (form) => {
        const r = parseForm(form);
        if (!r.ok) return { error: r.error };
        if (session.isConnected() || session.isConnecting()) return { error: 'already connected; disconnect first' };
        nextHost = r.recent;
        inFlight = true;
        let result;
        try {
          result = await runningConnector.attempt(r.args, r.entry?.name);
        } finally {
          inFlight = false;
          nextHost = undefined;
        }
        // stderr for every failure, a cancel included, as the startup dialog does.
        if (!result.ok) process.stderr.write(`${result.error}\n`);
        // Item 15, mid-run: through `fail()`, connected however the dialog then closes.
        else noticeLogin(r.entry, fail);
        if (closeAfter) { close(); return { error: result.ok ? 'connected' : result.error }; }
        if (!result.ok) return { error: result.error, modelLocked: result.modelLocked };
        close();   // after the reply goes out, as the startup dialog does
        return { ok: true };
      },
      cancel: () => {
        // An attempt in flight: cancel it, and close once its answer is back (closing first would
        // leave the page's `invoke` to a destroyed renderer). Otherwise just close.
        if (inFlight) { closeAfter = true; session.disconnect(); return; }
        close();
      },
    };
    const cw: BrowserWindow = connectWindow(win, owner, () => {
      runningDialog = undefined;
      // The close box during an attempt: the attempt goes too.
      if (inFlight) session.disconnect();
    });
    runningDialog = cw;
    const forms = seamForRunning;
    seamForRunning = '';
    if (forms !== '') runningDialogDriving = true;
    cw.loadFile(layout.document('connect.html')).then(async () => {
      process.stdout.write('connect: running dialog shown\n');
      if (forms !== '') await driveConnectDialog(cw, parseConnectSeam(forms) ?? []);
    }).catch((err: unknown) => {
      process.stdout.write(`connect window failed to open: ${explain(err)}\n`);
    }).finally(() => { runningDialogDriving = false; });
  }

  /**
   * FILE -> SAVE SCREEN CONTENTS AND PRINT SCREEN (15e piece A). `screenSave.ts` holds the logic;
   * this is the Electron half: the save dialog (or its seam), the file system, the print window.
   * `scheme` and `highlightBold` are read per use, so an Options change applies to the next save
   * or print; a continuous save takes them once, when it starts.
   *
   * `notify` IS THE ONE ABOVE: stderr AND the status line, which is the spec's "the reason also on
   * stderr" for `screen save stopped: <reason>`. Its destroyed-window guard is what makes a
   * `stop()` from the window's `closed` handler below safe to notify.
   */
  const printOptions = (): PrintOptions => ({ scheme, ...(highlightBold ? { highlightBold: true } : {}) });
  /**
   * THE DIALOG'S DEFAULT IS A FULL PATH, Documents plus the name. A bare `screen.txt` resolves
   * against the process's cwd, which for a packaged app launched from the Finder or a desktop
   * entry is `/` -- a directory the user cannot write and never meant. Nothing in this app keeps
   * a last-used directory (the transfer window's `saveDialogOptions` passes the host file's bare
   * name and nothing else), so there is none to reuse.
   */
  const screenDefaultPath = (name: string): string => {
    // UNDER THE MAS SANDBOX, THE BARE NAME: a sandboxed app's `getPath('documents')` most likely
    // names a folder inside its own container, not the user's Documents -- UNVERIFIED here, and
    // owed to the live macOS check. With no directory in `defaultPath`, macOS's save panel opens
    // its own last-used folder, and the cwd problem above is a Finder/desktop-launch one that the
    // panel does not have.
    if (process.mas === true) return name;
    try {
      return join(app.getPath('documents'), name);
    } catch {
      // `getPath` throws on failure (electron.d.ts:1385-1386, `app.getPath`); home, then.
      return join(app.getPath('home'), name);
    }
  };
  const screenSaver = new ScreenSaver({
    source: session,
    io: nodePrintIo,
    chooseFile: async (title, defaultName) => {
      // THE STUB SUBSTITUTES THE WHOLE DIALOG, as `SEAM.transferPath` does, for its reason.
      if (SEAM.screenPath !== '') return SEAM.screenPath;
      if (win.isDestroyed()) return undefined;
      // `win` FIRST, the `showSaveDialog(window, options)` overload: the dialog belongs to the
      // terminal, as the transfer window's belong to it. `filePath` is '' on cancel
      // (`SaveDialogReturnValue`), hence the `canceled` check, as the transfer window's.
      // NEVER REJECTS. `ScreenSaver` awaits this inside `try/finally` with no `catch`, so a
      // rejection would escape `saveOnce`/`toggleContinuous` -- an unhandled rejection from the
      // menu's `void`, and the continuous checkbox left checked with nothing running, because the
      // cancel path's `changed()` is skipped. Treated as a cancel, with the reason said.
      try {
        const r = await dialog.showSaveDialog(win, {
          title, defaultPath: screenDefaultPath(defaultName),
          filters: [{ name: 'Text', extensions: ['txt'] }, { name: 'HTML', extensions: ['html', 'htm'] }],
        });
        return r.canceled ? undefined : r.filePath;
      } catch (err) {
        notify(`screen save failed: ${explain(err)}`);
        return undefined;
      }
    },
    printOptions,
    notify,
    /**
     * HARMLESS DURING QUIT AND CLOSE, which is where `stop()` calls it from as well as the menu.
     * `installMenu` builds and installs the application menu and writes item states; it opens no
     * window and touches `win` only through `refreshViewMenu`/`drawnNow`, which guard on
     * `isDestroyed`. The guard here skips even that once the window is gone, when there is no
     * menu worth rebuilding, and `live` keeps it from installing the menu the startup dialog
     * deliberately lacks (no trace can start before `live`: the items are `ifLive`).
     */
    changed: () => { if (live && !win.isDestroyed()) installMenu(); },
  });
  /*
    QUIT AND WINDOW CLOSE BOTH STOP A CONTINUOUS SAVE (the spec: the last screen, the HTML footer,
    the file closed). TWO HOOKS, for the lesson `tw.on('closed')` above records ("closing a parent
    skips the child close"): one teardown path is not every teardown path. A Quit (Cmd-Q, Ctrl-],
    File -> Quit) reaches `before-quit` first. A window close reaches `closed`, and only reaches
    `before-quit` if `window-all-closed` follows -- which another window still open would prevent,
    leaving the trace running with no terminal. `stop()` is idempotent (the second hook finds
    nothing) and writes synchronously before its first await, so the process exiting right after
    loses nothing. Never rejects: `ScreenTraceWriter.stop()` catches everything.

    REGISTERED HERE, NOT BESIDE THE TRANSFER WINDOW'S `before-quit` ABOVE: a listener there would
    name `screenSaver` before this line, and a quit after an early `return` from this function
    would throw a ReferenceError (TDZ) out of the quit.

    A DISCONNECT DOES NOT STOP IT -- see the `session.on('disconnect')` listener below.
  */
  app.on('before-quit', () => { void screenSaver.stop(); });
  win.on('closed', () => { void screenSaver.stop(); });
  /**
   * The page, printed from a HIDDEN window through the system print dialog. Never shown, and
   * destroyed on EVERY path -- a `loadURL` rejection, a failed print, a cancel -- by the `finally`.
   * JavaScript off: the page is ours, but there is nothing in it to run.
   *
   * ONE AT A TIME: a second Print Screen while the first's dialog is up is declined, not stacked
   * behind it as a second hidden window and a second dialog.
   */
  let printing = false;
  const printHtml = async (html: string): Promise<void> => {
    // A gone terminal has nothing to print from, and is no parent for the print window.
    if (SEAM.printCapture === '' && win.isDestroyed()) return;
    if (SEAM.printCapture !== '') {
      // A throw here (a missing directory) reaches `printScreen`'s catch: `print failed: ...` on
      // stderr and the status line, as a real print failure would.
      writeFileSync(SEAM.printCapture, html);
      process.stdout.write(`print: captured ${Buffer.byteLength(html)} bytes\n`);
      return;
    }
    if (printing) return;
    printing = true;
    // CONSTRUCTED INSIDE THE `try`, so a throw from the constructor still reaches the `finally`
    // and clears `printing`; otherwise one failure would decline every Print Screen after it.
    let pw: BrowserWindow | undefined;
    try {
      // `parent: win`, as every other window here: it cannot outlive the terminal. Closing the
      // parent destroys it; the `closed` listener below is what settles a print still pending
      // then. `icon` on a window never shown, for `icon.test.ts`'s rule that every
      // `new BrowserWindow` here has it: one rule with no exception to remember.
      pw = new BrowserWindow({
        parent: win,
        show: false,
        icon: layout.icon,
        webPreferences: { javascript: false, sandbox: true },
      });
      const w = pw;
      await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      await new Promise<void>((resolveP, reject) => {
        // THE PARENT CLOSED MID-PRINT: settle as a cancel. Electron does not promise the print
        // callback for a destroyed `webContents`, and a promise left pending would hold
        // `printing` -- harmless only because the app is going too. `resolveP` after the callback
        // already settled it is a no-op. MEASURED (2026-12-30, Xvfb): `win.close()` just after
        // `print()` fired this `closed` FIRST and the callback (a failure) after it, so the
        // failure was not reported; `win.close()` before `loadURL` left the load unsettled or
        // rejected with `pw` destroyed, and the `catch` below said nothing. No unhandled
        // rejection either way. (`win.destroy()` does NOT take this child with it; `close()` does.)
        w.once('closed', () => { resolveP(); });
        /*
          THE CALLBACK'S REASONS (electron.d.ts:19057-19061, Electron 44.10.2): "Invalid printer
          settings", "Print job canceled", "Print job failed". ONE SPELLING ON EVERY PLATFORM: they
          come from one function, `PrintReasonFromPrintStatus`, in Electron's shared
          `patches/chromium/printing.patch` (print_view_manager_base.cc), not from per-platform
          code -- and it is "canceled", one l, and the whole phrase, not a bare "cancelled".
          A cancel is not a failure and says nothing. The same function returns '' for an unknown
          status, which would otherwise be a `print failed: ` with no reason. The d.ts list is
          "some possible" reasons, not all: MEASURED on this Linux box with no CUPS printer, the
          callback gave `false, "Failed to enumerate printers"` (printing_utils.cc), which is
          reported like any other failure.
        */
        /*
          `printBackground: true`: Electron's default is false (electron.d.ts:25146-25148), which
          drops the black page and every span's background -- and reverse video is marked by
          background alone, so it would print as plain text. The printout is the page we render
          (the spec: a monospace <pre> on black), at the cost of ink; Save Screen Contents' text
          format is the plain-paper choice.
        */
        w.webContents.print({ printBackground: true }, (ok, reason) => {
          if (ok || reason === 'Print job canceled') resolveP();
          else reject(new Error(reason === '' ? 'unknown reason' : reason));
        });
      });
    } catch (err) {
      // Destroyed under us -- the terminal closed during `loadURL` or the print -- is the app
      // going away, not a print failure to report. Anything else is `printScreen`'s to report.
      if (pw?.isDestroyed() === true) return;
      throw err;
    } finally {
      printing = false;
      if (pw !== undefined && !pw.isDestroyed()) pw.destroy();
    }
  };

  const menuHandlers: MenuHandlers = {
      /** File -> Connect... (15b C): the Connect dialog over this running window. */
      onConnect: ifLive(() => { openRunningDialog(); }),
      /** File -> Recent (15b C): connect at once, as the dialog would with that host and TLS. */
      onRecent: ifLive((e: RecentHost) => {
        connectHost(e.host, e.tls).catch((err: unknown) => { fail(explain(err)); });
      }),
      /**
       * A File-menu host entry (15b host list, item 11): its base name, as if typed, at once,
       * through the same `connectHost` as Recent, so it resolves, records, words a failure and
       * gives the login notice exactly as the dialogs do (Task 7). The TLS passed is the running
       * dialog's default, `userTls` -- never `tlsChoice`, which may be the last entry's. It
       * matters only for a name that is not bare, which never looks itself up; a bare one always
       * matches an entry, and the entry's TLS decides.
       */
      onHost: ifLive((name: string) => {
        connectHost(name, userTls.current).catch((err: unknown) => { fail(explain(err)); });
      }),
      /**
       * ONE MODEL-MENU CHOICE, applied at the next connect. NOT gated on focus: it changes a
       * setting, not the screen, so it is the same harmless request from any window.
       *
       * `applyGeometryChoice` (`@tn3270/frontend`, shared with the web gateway) owns the
       * order-dependence rule -- a model the current oversize refuses is applied with oversize
       * None, and the returned notice says so. Every other refusal (`disconnect first`; `wait for
       * the connection attempt to finish`; an oversize below the model) throws, and goes where
       * every other failure in this window goes: `fail()`.
       *
       * THE RESET NOTICE AND THE MONO NOTICE ARE NOT FAILURES, AND GO ON THE STATUS LINE (`notify`,
       * since 2026-12-28; through `fail()` until then, where the red painter blacked the screen out
       * and the next frame wiped them). `applyMenuGeometry` (`menuActions.ts`) does the routing,
       * so vitest can pin it.
       */
      onGeometry: ifLive((choice: GeometryChoice) => {
        const current = session.geometrySetting;
        if (current === undefined) return;
        applyMenuGeometry(current, choice, {
          setGeometry: (next) => { session.setGeometry(next); },
          notice: notify, fail, explain: (err) => explain(err), modelNotice: monoModelNotice,
        });
        refreshModelMenu();
      }),
      /**
       * FILE -> DISCONNECT (15b C; the Model menu's from 2026-11-05 until then), in every mode:
       * drop the host session, or CANCEL AN ATTEMPT IN FLIGHT (core `disconnect()` aborts it). The
       * 'disconnect' it emits refreshes the menus and repaints, like a host-side close; Enter or
       * Clear then reconnects (`reconnectInstead`), and File -> Connect... picks another host.
       */
      onDisconnect: ifLive(() => { session.disconnect(); }),
      /** OPTIONS -> COLOR SCHEME, live: the next frame is drawn with it. */
      onScheme: ifLive((name: string) => {
        restyle(() => { scheme = resolveScheme(name); schemeName = name; });
      }),
      /**
       * OPTIONS -> COLOR MODE: swap the model's prefix, applied at the next connect through the
       * Model menu's own path, which refuses while connected. No `monoModelNotice`: the user chose
       * mono here, so there is nothing to warn about. A reset notice goes on the status line and
       * a refusal to `fail()`, as in `onGeometry`.
       */
      onColorMode: ifLive((color: boolean) => {
        const current = session.geometrySetting;
        if (current !== undefined) {
          applyMenuGeometry(current, { model: withColorMode(current.model, color) }, {
            setGeometry: (next) => { session.setGeometry(next); },
            notice: notify, fail, explain: (err) => explain(err),
          });
        }
        refreshModelMenu();
        restyle(() => {});
      }),
      /**
       * OPTIONS -> CODE PAGE (15c): the session reads its screen through the page from now on,
       * typing encodes through it, and the next Query reply carries its CGCSGID. `-sbcscgcsgid`,
       * if given, still applies (x3270 reapplies sbcsCgcsgid on every codepage_init,
       * codepage.c:152-154). NEW-ENVIRON keeps the values from connect time, as x3270's do.
       *
       * NO try/catch: `name` comes only from a Code Page menu click (`codePageItems`, menu.ts),
       * whose ids and labels are built from `CODE_PAGE_MENU`'s own entries, so `menuPickPage`'s
       * `resolveCodePage` cannot refuse a name this handler is ever called with -- the same
       * reasoning that leaves `onScheme`'s `resolveScheme(name)` unguarded, since its names come
       * from `SCHEME_NAMES`. A throw here would be a bug in the menu, not a runtime refusal like
       * `onGeometry`'s or `onHost`'s, which guard against host- or model-dependent failures that
       * are possible even with well-formed input.
       *
       * The resolve-and-override step is `menuPickPage` (guiPrefs.ts), pulled out so it can be
       * unit-tested: this call site, and the mutation on it, are witnessed only by the Xvfb drive
       * (Task 5's `about: Host EBCDIC code page: ...` line after a menu pick) -- `main.ts` itself
       * has no unit tests (Task 9, mutation 8).
       *
       * `setCodePage` emits 'screen', and `session.on('screen', send)` (above) repaints the main
       * window from it already; no explicit `send()` or `restyle()` is needed here. The Keypad and
       * About windows draw no screen text, so neither needs a repaint -- About is pushed below
       * because it shows the page itself, not the screen.
       */
      onCodePage: ifLive((name: string) => {
        const page = menuPickPage(name, args.sbcsCgcsgid);
        session.setCodePage(page);
        refreshOptionsMenu();
        pushAbout();
        if (SEAM_ACTIVE) {
          const marked = codePageMenuStates({ codePage: page.name }).filter((s) => s.checked).map((s) => s.id);
          process.stdout.write(`codepage: ${page.name} marked ${marked.join(',')}\n`);
        }
      }),
      onHighlightBold: ifLive(() => { restyle(() => { highlightBold = !highlightBold; }); }),
      onCursorColor: ifLive(() => { restyle(() => { cursorColor = !cursorColor; }); }),
      // The paste modes change nothing on screen, so no restyle: only the menu's checked state.
      onOverlayPaste: ifLive(() => { pasteModes = { ...pasteModes, overlay: !pasteModes.overlay }; refreshOptionsMenu(); }),
      onMarginedPaste: ifLive(() => { pasteModes = { ...pasteModes, margined: !pasteModes.margined }; refreshOptionsMenu(); }),
      onSelectUrl: ifLive(() => { selectUrl = !selectUrl; refreshOptionsMenu(); }),
      // BIGGER AND SMALLER WALK THE FONT LADDER (B3): one step from the cell the window draws,
      // switching the font when the step does. AT AN END NOTHING HAPPENS, not even a resize. The
      // item is disabled then, but the keys seam's `click()` runs a disabled item's handler anyway,
      // so a harness sees `(DISABLED)` and no `view:` line. (B2's version clamped and re-fitted
      // here instead, which also recorded the scale as a side effect.)
      onBigger: ifLive(() => { ladderMove(1); }),
      onSmaller: ifLive(() => { ladderMove(-1); }),
      // FIT keeps the font and clears the scale: that font at Fit's 80% rule.
      onFit: ifLive(() => { applyView(chosenFont, undefined); }),
      // SNAP RECORDS THE SCALE, so a resize by hand followed by Snap is what Save writes. The font
      // stays: a window dragged to some size is still drawn in the font it was.
      onSnap: ifLive(() => {
        const d = drawnNow();
        if (d !== undefined) applyView(d.font, currentScale(d.list, d.content));
      }),
      // VIEW -> FONT: that font at its Fit (x3270 resizes on every font entry, fb-x3270:151-158).
      // Electron has already checked the clicked radio. The forced fit's refreshViewMenu writes
      // the true item only (menu.ts, applyChoiceStates), and so does applyView's own call when it
      // refuses the click because a message is up. All five View commands refuse then.
      onFont: ifLive((font: FontName) => { applyView(font, undefined); }),
      onAppearance: ifLive((a: Appearance) => {
        appearance = a;
        nativeTheme.themeSource = a;
        if (SEAM_ACTIVE) process.stdout.write(`appearance: ${a}\n`);
        refreshViewMenu();
      }),
      /**
       * OPEN THE KEYPAD, and NOT gated on which window has focus -- unlike Copy and Paste below.
       *
       * The gate exists for those two because they act on the SESSION, so firing one while the
       * transfer window has focus would paste into the 3270 screen behind an HTML form. Opening a
       * window is not that: it is the same harmless thing to ask for from anywhere, and an
       * operator who has the transfer window up and wants the keypad should get it rather than
       * silent nothing.
       *
       * `openKeypadWindow` shows-and-focuses an existing window, so a second invocation brings it
       * forward rather than stacking one. Rejection CAUGHT for the measured reason given at the
       * `toggleKeypad` intercept: `void` on a rejecting promise is what creates an unhandled one.
       */
      onSaveOptions: ifLive(() => {
        const path = prefsPath();
        try {
          const n = savePrefs(path, guiPrefsToSave(startupArgv, session.geometrySetting,
            {
              scheme: schemeName, highlightBold, cursorColor, scale: chosenScale, appearance, efont: chosenFont,
              codepage: session.currentCodePage().name,
              overlayPaste: pasteModes.overlay, marginedPaste: pasteModes.margined, selectUrl,
            },
            // The expansion inputs the host list was read with (`hostsFilePath` above).
            { cwd: process.cwd(), env: process.env, home: app.getPath('home') }),
          GUI_PREF_KEYS, nodePrefsFs);
          const msg = `saved ${n} setting${n === 1 ? '' : 's'} to ${path}`;
          process.stdout.write(`prefs: ${msg}\n`);
          fail(msg);
        } catch (err) {
          process.stdout.write(`prefs: could not save ${path}: ${explain(err)}\n`);
          fail(`could not save ${path}: ${explain(err)}`);
        }
      }),
      onAbout: ifLive(() => {
        openAboutWindow().catch((err: unknown) => {
          process.stdout.write(`about window failed to open: ${explain(err)}\n`);
        });
      }),
      onKeypad: ifLive(() => {
        openKeypadWindow().catch((err: unknown) => {
          process.stdout.write(`keypad window failed to open: ${explain(err)}\n`);
        });
      }),
      /**
       * OPEN THE FULL KEYBOARD, and ungated on focus for the reason given just above: opening a
       * window is the same harmless request from anywhere, unlike Copy and Paste which act on the
       * SESSION and are gated so they cannot fire into the 3270 screen behind an HTML form.
       *
       * Rejection CAUGHT, not voided -- `void` on a rejecting promise is what creates an unhandled
       * one, measured on the transfer window.
       */
      onKeyboard: ifLive(() => {
        openKeyboardWindow().catch((err: unknown) => {
          process.stdout.write(`keyboard window failed to open: ${explain(err)}\n`);
        });
      }),
      onCopy: ifLive(() => {
        if (transferHasFocus()) return;
        // THROUGH THE RENDERER, because the SELECTION lives there -- main knows the screen but not
        // what is selected on it. The global returns false when nothing is selected, which is not
        // an error worth reporting: the operator pressed Copy with no selection. A REJECTION is
        // (a renderer-side exception): `callRenderer` catches, shows and logs it.
        callRenderer('copy', 'window.__tn3270Copy && window.__tn3270Copy()', rendererCallDeps());
      }),
      /*
        EDIT -> CUT, SELECT ALL AND UNSELECT (15d piece C2): through the renderer for Copy's reason,
        the selection lives there, and gated on the transfer window's focus as Copy is. Cut there
        is the key's own path: the `copy` it sends, then `cut` (the arm in the action listener),
        then the selection cleared. Nothing selected is no error: each simply does nothing. Each
        call CAUGHT, as Copy's is (`callRenderer`): `void` made a renderer exception unhandled.
      */
      onCut: ifLive(() => {
        if (transferHasFocus()) return;
        callRenderer('cut', "window.__tn3270SelectionKey && window.__tn3270SelectionKey('cut')", rendererCallDeps());
      }),
      onSelectAll: ifLive(() => {
        if (transferHasFocus()) return;
        callRenderer('select all', "window.__tn3270SelectionKey && window.__tn3270SelectionKey('all')", rendererCallDeps());
      }),
      onUnselect: ifLive(() => {
        if (transferHasFocus()) return;
        callRenderer('unselect', "window.__tn3270SelectionKey && window.__tn3270SelectionKey('none')", rendererCallDeps());
      }),
      /**
       * ASYNC, BECAUSE ELECTRON 44's CLIPBOARD IS PROMISE-BASED AND THERE IS NO SYNC ALTERNATIVE.
       * `clipboard.readText(): Promise<string>` and `writeText(): Promise<void>`, modeled on the
       * W3C `navigator.clipboard` API (`electron.d.ts:7002`, `:7012`); the old synchronous forms
       * this feature's plan assumed are gone from the typings entirely. Nothing is lost -- a menu
       * click is already asynchronous from the session's point of view -- but it must be AWAITED
       * rather than voided, or a paste would read an empty string and silently do nothing.
       *
       * The `catch` is what keeps a clipboard failure from becoming an unhandled rejection:
       * measured on this project's transfer window, `void` on a rejecting promise is what CREATES
       * one. A clipboard the OS refuses (no X selection owner, a locked Wayland portal) must
       * report and leave the session alone.
       */
      onPaste: ifLive(() => {
        if (transferHasFocus()) return;
        /*
          THE READ, THE RULES AND THE CATCH NOW LIVE IN `insertSelection.ts`'s `pasteFrom`
          (2026-12-24, 15d piece C1), shared with the `insertSelection` arm so the two pastes cannot
          drift. Unchanged by the move: the read is AWAITED (above), an empty clipboard does
          nothing, the modes are `pasteModes` as Options -> Overlay Paste and Margined Paste have
          them AFTER the read, `applyPaste`'s warning goes to the status line (the shared helper in
          `frontend/src/pasteAction.ts` owns the wording: remedy first, because the status line
          TRUNCATES), the repaint is UNCONDITIONAL (a paste is a LOCAL action and emits no `screen`
          event; measured on the same path for `tab` in the web gateway, where it cost a 5-second
          test timeout), and anything that fails -- a clipboard the OS refuses, no X selection
          owner, a Wayland portal that declined -- prints `paste failed: ...` and goes no further.
          That line carries no path, so it is safe on an ungated run. `pasteFrom` never rejects,
          so `void` here creates no unhandled rejection.
        */
        void pasteFrom(() => clipboard.readText(), pasteDeps());
      }),
      /*
        FILE -> PRINT SCREEN AND SAVE SCREEN CONTENTS (15e piece A). None of the three rejects, so
        `void` creates no unhandled rejection: `printScreen` catches everything `print` throws;
        `saveOnce` catches its write and close; `toggleContinuous` and `stop` catch the open and
        `ScreenTraceWriter.stop()` never rejects; and `chooseFile` above never rejects, which is
        the one await in them outside a `catch`.
      */
      onPrintScreen: ifLive(() => { void printScreen({ source: session, printOptions, print: printHtml, notify }); }),
      onSaveScreen: ifLive(() => { void screenSaver.saveOnce(); }),
      onSaveScreenTrace: ifLive(() => { void screenSaver.toggleContinuous(); }),
    };
  /*
    CTRL-SHIFT-V, the macOS GUI's second spelling of Edit -> Paste (2026-12-27). The renderer claims
    the chord only there (`canvas/src/keys.ts` `claimsPasteChord`) and sends `paste-chord`
    (`preload.cts`); `pasteChordRoute` gives back `menuHandlers.onPaste` itself on darwin and
    nothing elsewhere, so this is Edit -> Paste exactly -- `ifLive`, the transfer-focus check,
    CLIPBOARD, `pasteFrom`'s modes and its status notice -- and on Linux and Windows, where the
    menu's accelerator already is `Ctrl+Shift+V`, it does nothing, so it cannot paste twice.
    A MESSAGE AND NOT AN ACTION, so it never reaches the action listener's `applyAction` (which
    would throw, the freeze `actionFunnel.ts` records) nor the web gateway, whose bridge has no
    such method. ONLY THE MAIN WINDOW: the other windows' preloads do not expose it, and the
    sender check says so. `onPaste` cannot throw: `pasteFrom` never rejects.
  */
  const pasteChord = pasteChordRoute(SEAM.chordPlatform, menuHandlers);
  ipcMain.on('paste-chord', (e) => {
    if (win.isDestroyed() || e.sender !== win.webContents) return;
    pasteChord?.();
  });
  /** The template with every menu's state as it is now. Rebuilt when the recent list changes. */
  const buildAppMenu = (): Menu => Menu.buildFromTemplate(
    [...buildMenuTemplate(
      process.platform, menuHandlers, geometryMenu(), optionsMenu(), viewMenu(), fileMenu(),
      { tracing: screenSaver.tracing },
    )],
  );
  let appMenu = buildAppMenu();
  /**
   * INSTALL A FRESH MENU, for a recent-list change: Electron cannot relabel a built item, so File ->
   * Recent's entries need a rebuild. The by-id refreshes then write the live states, as at goLive.
   * Never while the startup dialog is up (`live`): its menu is deliberately absent.
   */
  const installMenu = (): void => {
    appMenu = buildAppMenu();
    Menu.setApplicationMenu(appMenu);
    refreshModelMenu();
    refreshOptionsMenu();
    refreshViewMenu();
    refreshFileMenu();
  };
  /**
   * THE SESSION'S CONTROLS GO LIVE: the application menu (and its accelerators) installed, and the
   * `action` channel opened. Once, idempotent.
   */
  const goLive = (): void => {
    if (live) return;
    live = true;
    // Rebuilt, not the one built at startup: the first connect recorded a recent host since.
    // The by-id refreshes inside write the states the connect changed.
    installMenu();
  };
  if (mode === 'connect') Menu.setApplicationMenu(appMenu);
  /**
   * THE SESSION GOING AWAY UNDERNEATH, which is the fourth of the paths `transferWindow.ts`'s
   * docstring names and the one nothing handled.
   *
   * A repaint alone is not enough, and the gap is not a leak in core: `Session.handleClose` clears
   * its own `dft`, so nothing is left registered down there. It is the CONTROLLER that keeps
   * `run !== undefined` forever, which makes `shouldPreventClose()` permanently true -- so the
   * transfer window refuses EVERY close on a session that is already dead. The only control left is
   * Cancel, and that throws `not connected` (`core/src/session.ts:1513`), which `cancelRun`
   * swallows and reports: an escape by error message rather than by a working control.
   *
   * A SEPARATE LISTENER rather than a line inside `send`, because `send` is the paint path and runs
   * on every frame -- putting teardown in it would mean re-deciding this on each of them. The TUI
   * does the equivalent from its own close path (`tui/src/app.ts:899-900`, `closeTransfer`), so
   * this makes the two front ends agree rather than inventing a rule for this one.
   *
   * `shutdown` and not `requestCancel`: this is the same "cancel rather than block" case as a quit,
   * and it must not throw out of an event listener -- `shutdown` swallows a failed cancel, which on
   * a dropped socket is the expected outcome rather than a surprise.
   *
   * ## `'sessionLost'` IS THE ONE REASON THAT STILL HAS SOMEBODY TO TELL
   *
   * AND THE ONE THING CANCELING DOES NOT ACHIEVE BY ITSELF, which cost this branch a defect: at
   * 24x80 the cancel THROWS on its way to the driver's `finish` (`transferRun.ts:438` ->
   * `session.sendAID` -> `not connected`), so `onDone` never fires and the form was left showing
   * 'transferring' with a dead Cancel and a dead Start -- then 30 seconds later the driver's own
   * frame timer said `press Attn or Clear: host may still be transferring`, at a host that was gone.
   * Geometry-dependent, and 24x80 is the broken one. Naming the reason is what lets `shutdown` send
   * an honest ending instead, and bump the generation so that stale timeout cannot contradict it.
   */
  session.on('disconnect', () => { transfer?.shutdown('sessionLost'); });
  // A DISCONNECT DOES NOT STOP A CONTINUOUS SCREEN SAVE (15e piece A, the spec's "While
  // continuous"), so there is no `screenSaver` listener here: the file stays open and a reconnect
  // keeps appending to it. Only the checkbox, a write failure, Quit and window close stop it (see
  // `screenSaver`'s `before-quit` and `closed` hooks).

  /**
   * Every action the renderer sends, logged for the chord harness -- and ONLY while BOTH
   * the keys seam and replay mode are active.
   *
   * THE GATE IS A PRIVACY REQUIREMENT, NOT TIDINESS. A `type` action carries the text
   * typed, so logging unconditionally would put a password on stdout in a live session --
   * the same hazard that keeps goldens away from live logons.
   *
   * SEAM PRESENCE ALONE IS NOT ENOUGH -- do not "simplify" this back to one variable.
   * `TN3270_GUI_KEYS` has been set against a LIVE host before (docs/live-testing.md,
   * "Typed input, proved end to end"), and `keys.ts` builds a `type` action carrying the
   * text for any printable keypress, seam-driven or not -- so the seam variable alone says
   * nothing about what is on screen. REPLAY mode is what actually makes a logged keystroke
   * safe: it cannot reach a host, so nothing typed while it is active can be a live
   * credential. Both variables must be set together, which is how the Task 5 harness and
   * the Task 3 manual smoke test already use them, so this costs no coverage.
   *
   * This is the ONE funnel every renderer action passes through, which is why the harness
   * asserts here rather than on pixels: in replay mode nothing is connected, `sendAID`
   * throws 'not connected', and `applyAction` swallows it, so a PA key has no other
   * observable consequence.
   *
   * Key order in `JSON.stringify(action)` is insertion order, not a stable contract -- a
   * consumer of this log should parse and compare canonically rather than string-diffing
   * the raw line.
   */
  const logActions = SEAM.keys !== '' && SEAM.replay !== '';
  /**
   * The renderer's LAST `copy`, as `{rect, text}` (15d C2 review): `handleCut` blanks only if a
   * copy of the cut's rect now still gives this text. `copy` and `cut` are two IPC messages, and
   * host data handled between them would otherwise be blanked unseen and uncopied -- the copy held
   * the old screen. The renderer's Cut always sends its `copy` first, for the same rect.
   */
  let lastCopy: { rect: { top: number; left: number; bottom: number; right: number }; text: string } | undefined;
  /** What a copy of `rect` gives NOW: the `copy` arm's extraction, and `handleCut`'s check. */
  const copyOf = (rect: { top: number; left: number; bottom: number; right: number }): string => {
    const snapshot = session.screen.snapshot();
    return extractText(resolve(snapshot), snapshot.cols, rect);
  };

  ipcMain.on('action', (_e, raw: unknown) => {
    // THE SHAPE FIRST (two-branch rule, memory: validate the fields too): `action.kind` on a
    // malformed payload would throw right here, in the listener whose throws froze the process.
    if (!isActionShaped(raw)) {
      process.stdout.write('action dropped: malformed payload\n');
      return;
    }
    const action = raw as Action;
    // Nothing reaches the session before it is live (see `live`); `quit` still quits.
    if (!live && action.kind !== 'quit') return;
    if (logActions) process.stdout.write(`action: ${JSON.stringify(action)}\n`);
    // `quit` is THIS front end's business: applyAction throws on it rather than ignoring
    // it, so a front end that forgot this check fails loudly instead of being unquittable.
    if (action.kind === 'quit') { app.quit(); return; }
    /**
     * `Ctrl-K` NOW OPENS A WINDOW instead of toggling a region of the canvas.
     *
     * STILL INTERCEPTED HERE, because `applyAction` still throws on it: showing a keypad is a
     * display decision and this is the front end that owns this display. The ACTION'S NAME is
     * unchanged, which is what lets `canvas/src/keys.ts`, the keypad's own `Ctrl-K` and
     * `keys.mjs` all keep working with no edit -- the kind is the seam, not the mechanism.
     *
     * OPEN, NOT TOGGLE, and that is the user's decision rather than a simplification: the
     * complaint was that the keypad was MODAL and awkward to leave up. Closing it is the window's
     * own close button. A chord that closed it again would rebuild exactly the toggle this work
     * exists to remove -- and `openKeypadWindow` shows-and-focuses an existing window, so pressing
     * the chord twice brings it forward rather than stacking a second one.
     *
     * NO `send()` ANY MORE. The old arm repainted because the keypad lived in the draw list and
     * `fit()` resized the window from it. Nothing about a separate window touches the frame, so a
     * repaint here would be work with no visible effect.
     *
     * THE REJECTION IS CAUGHT, NOT VOIDED. Measured on the transfer window: `void` on a rejecting
     * promise is what CREATES an unhandled rejection, and there it buried a `keys: TIMED OUT` line
     * that said what had actually gone wrong.
     */
    if (action.kind === 'toggleKeypad') {
      openKeypadWindow().catch((err: unknown) => {
        process.stdout.write(`keypad window failed to open: ${explain(err)}\n`);
      });
      return;
    }
    /**
     * `Ctrl-B`, THE FULL KEYBOARD, intercepted for exactly the reason `toggleKeypad` is:
     * `applyAction` THROWS on it (`frontend/src/actions.ts:75-78`, "the front end owns its own
     * display"), so a front end that forgot this arm would die on the keystroke rather than being
     * silently inert -- which is the property that throw exists to give.
     *
     * OPEN, NOT TOGGLE, like the keypad's: the window's own close button closes it, and
     * `openKeyboardWindow` shows-and-focuses an existing one so the chord cannot stack two.
     *
     * ## IT DOES NOT CLOSE THE KEYPAD, AND THAT IS A DELIBERATE DIVERGENCE FROM THE WEB GATEWAY
     *
     * `web/src/bridge.ts` makes opening one surface HIDE the other, and gives the reason: two
     * overlapping OPAQUE overlays over one canvas would be unreadable. **That reason does not
     * exist here.** These are two separate windows the operator can place side by side, and an
     * operator who wants both -- the quick keypad for AIDs and the full keyboard for characters --
     * should get both. Closing one because the other opened would be the MODAL behavior this
     * whole feature was built to remove, and the user's complaint about the old canvas keypad was
     * precisely that.
     *
     * So the divergence is not an omission: the web rule is a constraint of its medium, and
     * copying it into a medium without that constraint would be copying the symptom.
     *
     * THE REJECTION IS CAUGHT, NOT VOIDED. Measured on the transfer window: `void` on a rejecting
     * promise is what CREATES an unhandled rejection, and there it buried the line that said what
     * had actually gone wrong.
     */
    if (action.kind === 'toggleKeyboard') {
      openKeyboardWindow().catch((err: unknown) => {
        process.stdout.write(`keyboard window failed to open: ${explain(err)}\n`);
      });
      return;
    }
    /*
      `Alt-M`, THE MODEL/OVERSIZE CHOOSER, 2026-11-04 -- INTERCEPTED NOW, BEFORE IT DOES ANYTHING,
      AND THE ORDER OF THOSE TWO IS THE POINT.

      `applyAction` THROWS on `geometryMenu` (the eighth guard in `frontend/src/actions.ts`), and a
      throw in this listener FREEZES THE MAIN PROCESS -- the `requestCopy` note below has the
      measurement. And the kind can arrive from windows this file does not draw the canvas in:
      `canvas/src/forwardKeys.ts`'s `forwardKeys` forwards whatever `actionForKey` returns from the
      KEYPAD AND KEYBOARD WINDOWS with no kind filtering, and `actionForKey` raises this on `Alt-M`
      the moment `keys.ts` binds it. So the arm had to land in the same commit as the binding, and
      `keys.mjs`'s `kbd:Alt+M` case followed by its liveness probe is the witness for that path.

      EVERY WINDOW GETS THE SAME ANSWER, deliberately not `requestCopy`'s child-window drop. That
      kind is dropped because a child window holds no selection; a menu needs nothing a child
      window lacks, and `forwardKeys` records the user's rule that ALL CHORDS WORK EVERYWHERE. The
      Model menu is the APPLICATION's, so popping it from the keypad window is as correct as from
      the canvas, and the sender is not consulted.

      IT POPS UP THE MODEL MENU'S SUBMENU (Task 13), RELATIVE TO THE MAIN WINDOW `win` and never
      the sender: a popup over the keypad window would be a menu about the session drawn over a
      window that is not the session. `getMenuItemById('model')` finds nothing for a legacy
      (`--terminal-type`) session, which has no Model menu, so the chord does nothing there --
      silently, because there is no remedy to offer short of a restart, and the menu's absence is
      already the statement. Still a `return` before `applyAction` either way.
    */
    if (action.kind === 'geometryMenu') {
      const model = Menu.getApplicationMenu()?.getMenuItemById('model')?.submenu;
      if (model !== undefined && !win.isDestroyed()) {
        model.popup({ window: win });
        // FOR `keys.mjs` AND `connect.mjs`. In a replay run (`keys.mjs`) the logged kind above
        // proves the chord ARRIVED, not that a menu opened, and without this line deleting the
        // popup passes every gate. In a run against a host (`connect.mjs`) nothing is logged
        // above -- `logActions` needs replay -- so this line is the ONLY evidence that the chord
        // arrived at all, and that a dialog connect installed the app menu. `popup` returns at
        // once on Linux (measured: the next chord's action is logged while the menu is still
        // up), so this line is not a promise that it was dismissed. GATED ON THE KEYS SEAM ALONE,
        // not on `logActions`: that gate's replay half exists because a `type` action carries
        // typed text, and this line carries none.
        if (SEAM.keys !== '') process.stdout.write('menu: popup model\n');
      }
      return;
    }
    /**
     * INTERCEPTED HERE for the same reason as the three above: `applyAction` THROWS on `copy`,
     * because what a clipboard IS belongs to the front end. This one has an OS clipboard; the
     * gateway has the operator's browser, and refuses the action outright for that reason.
     *
     * THE EXTRACTION HAPPENS ON THIS SIDE AND NOT IN THE RENDERER, and that is forced rather than
     * chosen: a `DrawCell` carries a CG-order atlas glyph and NO character
     * (`canvas/src/drawlist.ts:111-121`), so the renderer has no text to send and sends the
     * RECTANGLE. This side already calls `resolve(snapshot)` every frame in `send` above, which is
     * where `text` and `hidden` both live.
     *
     * `hidden` IS HONORED INSIDE `extractText`, which is the one line in this feature whose
     * failure mode is a leaked credential -- `ResolvedCell.text` is still the real character in a
     * password field. Mutation-verified in `canvas/test/selection.test.ts`.
     *
     * AN EMPTY RESULT DOES NOT TOUCH THE CLIPBOARD. Copying a blank region must not silently wipe
     * whatever the operator had copied from somewhere else; doing nothing is the lesser surprise.
     */
    if (action.kind === 'copy') {
      const text = copyOf(action.rect);
      lastCopy = { rect: { ...action.rect }, text };
      if (text !== '') clipboard.writeText(text);
      // THE LENGTH AND NEVER THE TEXT. The action log above is gated behind `--log-actions`
      // precisely because a `type` action carries typed characters; this line is UNGATED and runs
      // against a live host, and a copied rectangle can contain anything on the screen. A count is
      // enough for `select.mjs` to assert against and cannot leak a field.
      process.stdout.write(`copy: ${text.length} chars\n`);
      return;
    }
    // `cut` (15d piece C2), Cut's blanking half, NOT OPTIONAL: `applyAction` throws on it.
    // `handleCut` (`mouseActions.ts`) has the rules: the shape check, the warning then the frame.
    // The warning is a status-line notice (`status-notice`), not an error: nothing was lost.
    if (handleCut(action, {
      session,
      lastCopy: () => lastCopy,
      copyNow: copyOf,
      warn: (m) => { win.webContents.send('status-notice', m); },
      send,
      report: (l) => { process.stdout.write(`${l}\n`); },
    })) return;
    /*
      `click` AND `selected` ARE RESOLVED HERE (15d piece A, Task 8), AND `lightpen` (15d piece B),
      and these arms are not optional: `applyAction` throws on all three. The arms themselves
      live in `mouseActions.ts`, where vitest can reach them, and that file's comment has the
      reasoning: the field checks shared with the gateway (`checkMouseAction`), a malformed one
      dropped with a line rather than thrown, `describeClick`'s log line, and `send()` BEFORE the
      `select` answer, because the renderer's `onFrame` clears the selection. `send` (above) is
      synchronous: it builds the list and calls `win.webContents.send('frame', ...)` before it
      returns, so the `select` posted after it reaches the renderer second. A `lightpen` answers
      with `send()` alone, on every outcome but a drop or a refusal (`mouseActions.ts` says why).

      ONLY THE MAIN WINDOW RAISES EITHER, so the `select` answer goes to `win`, never the sender.
      The keypad and keyboard windows reach this listener by TWO routes, and neither can raise
      `click` or `selected`: their keystrokes go through `forwardKeys` (`canvas/src/forwardKeys.ts`),
      which forwards `actionForKey`'s results, and no key binds either kind; and their BUTTONS send
      `action` directly (`canvas/src/keypadUi.ts`'s `sendAction(key.action)`, `keyboardUi.ts`'s
      `sendAction(action)` and its shifted `type`), and no button's action is either kind (nor
      `lightpen`, which no key or button binds) -- the tables are `frontend/src/keypad.ts`'s
      `KEYPAD_BLOCKS` and `keyboard3279.ts`'s caps. The only producers are `renderer.ts`'s mouse
      handlers (its `sendAction({ kind: 'click', ... })`, `sendAction({ kind: 'selected', rect })`
      and, on a Ctrl-Shift press, `sendAction({ kind: 'lightpen', ... })`), and only the main
      window runs that renderer.

      `select` IS UNGUARDED, LIKE EVERY REPAINT IN THIS LISTENER: it runs only after `send()`, and
      `send()` touches `win` unguarded (`fit`'s `setContentSize`, then `win.webContents.send`).
      Measured 2026-12-22 under Xvfb: on a destroyed `BrowserWindow` both throw "Object has been
      destroyed", so a guard placed after `send()` could never be reached. The window's own
      renderer is the sender of every `click`, and closing that window quits the app.

      PRIMARY IS LINUX'S ALONE (`process.platform === 'linux'`): X's selection, which x3270 owns
      on every finished selection. macOS and Windows have no PRIMARY: Electron 44's
      `clipboard.selection` (`electron.d.ts`, "`undefined` on all other platforms") is Linux-only,
      and the old `writeText(text, 'selection')` form is gone from the typings. So `primary` is
      undefined there and `selected` is ignored silently. The write is a PROMISE in Electron 44
      (the `onPaste` note below), CAUGHT rather than voided so a refused selection (no X owner)
      reports instead of becoming an unhandled rejection.
    */
    if (handleMouseAction(action, {
      session, clickState, charClasses, send,
      select: (rect, gen) => { win.webContents.send('select', rect, gen); },
      primary: process.platform === 'linux'
        ? (text) => {
          clipboard.selection.writeText(text).catch((err: unknown) => {
            process.stdout.write(`primary: write failed: ${explain(err)}\n`);
          });
        }
        : undefined,
      report: (l) => { process.stdout.write(`${l}\n`); },
      selectUrl: () => selectUrl,
      // SELECT URL'S OPEN (15d piece C2), in main and never the renderer: the `select` answer
      // above carries no url. `openUrl` (`mouseActions.ts`) re-checks the scheme and logs a length.
      open: (url) => {
        openUrl(url, {
          openLog: SEAM.openLog,
          openExternal: (u) => shell.openExternal(u),
          // A notice, not an error: the screen and the selection are as they were.
          warn: (m) => { win.webContents.send('status-notice', m); },
          report: (l) => { process.stdout.write(`${l}\n`); },
          explain: (err) => explain(err),
        });
      },
    })) return;
    /*
      `insertSelection` (15d piece C1): x3270's insert-selection, raised by `renderer.ts` on
      Shift-Insert and on a middle release over the screen, and NOT OPTIONAL: `applyAction` throws
      on it. `insertSelection.ts` has the rules -- PRIMARY on Linux, CLIPBOARD elsewhere, `margin`
      through `checkMouseAction` under `applyGuarded` so a malformed one is reported and dropped
      rather than thrown, and the paste itself is `onPaste`'s `pasteFrom`, which never rejects.
      `transferHasFocus()` is `onPaste`'s check, kept for parity with it: a paste must not land in
      the 3270 screen while the operator is typing into the transfer window. Shift-Insert cannot
      trip it -- a keydown reaches the canvas, or the keyboard and keypad windows' `forwardKeys`,
      only when THAT window has focus, and the transfer window forwards no keys at all. The
      route it guards is the MIDDLE RELEASE: a pointer event goes to the window under the pointer,
      focused or not, so a middle click on the main window with the transfer window focused (a
      window manager whose middle button does not move focus) would otherwise paste behind the form.
    */
    if (action.kind === 'insertSelection') {
      if (transferHasFocus()) return;
      void handleInsertSelection(action, {
        ...pasteDeps(), platform: process.platform, clipboard,
      });
      return;
    }
    /*
      `requestCopy` IS DROPPED HERE, AND THIS ARM IS REACHABLE -- DO NOT DELETE IT AS DEAD CODE.

      WHO ACTUALLY SENDS IT. `canvas/src/renderer.ts` consumes the kind in its own keydown listener
      and turns it into the `copy` above, so the CANVAS window never raises it. The senders are the
      KEYBOARD AND KEYPAD WINDOWS: `canvas/src/forwardKeys.ts`'s `forwardKeys` calls
      `actionForKey(e)` and forwards whatever comes back with NO kind filtering, and
      `keyboardBoot.ts` / `keypadBoot.ts` install it with `sendAction` wired straight to
      `ipcRenderer.send('action', ...)`. Those documents load `keyboardBoot.js` / `keypadBoot.js`
      and NOT `renderer.js`, so the renderer's interception does not cover them. `Ctrl-Shift-C` with
      either window focused reached `applyAction` before this arm existed, which THROWS on the kind
      -- and a throw in this listener does not merely log, it FREEZES THE MAIN PROCESS EVENT LOOP,
      with no `uncaughtException` handler anywhere in this file. Measured as a freeze in the
      previous feature; see the `paste` note below, which carries the same severity for the same
      reason.

      A BARE `return` AND NOT A FORWARD TO THE CANVAS WINDOW'S `__tn3270Copy`. A child window holds
      no selection -- the rectangle lives in the canvas renderer's module state -- so there is
      nothing here to copy, and an arm that claimed to copy would be lying. Making the chord work
      from a child window (as `Ctrl-B` self-focuses) is a FEATURE and not part of closing a freeze;
      `web/src/protocol.ts:324` already records that this kind's interception can only be a bare
      return.

      THE KIND CANNOT BE SHAPE-CHECKED, which is why the two-branch rule is satisfied differently
      here than for `copy` above: `requestCopy` carries NO FIELDS, so there is nothing to validate
      and a malformed one is indistinguishable from a well-formed one. The two branches are per
      FRONT END rather than per field -- this front end INTERCEPTS the kind, and the web gateway
      REJECTS it at decode (`web/src/protocol.ts:232`) with a per-client `error` frame, because
      there the sender is a remote browser rather than one of our own windows. Both DOM front ends
      are covered, by different mechanisms chosen to suit who can send.

      NOTHING IS LOGGED. The action log at the top of this listener already records the kind when
      `--log-actions` is on, which is what the harness asserts against; a second unconditional line
      would say nothing the operator can act on, since the chord's only honest effect in a child
      window is nothing at all.
    */
    if (action.kind === 'requestCopy') return;
    /*
      `selectionKey` (15d piece C2) IS DROPPED HERE TOO, by `requestCopy`'s reasoning above: it is
      an intent whose only owner is the selection, and only the MAIN window's renderer has one --
      that renderer consumes the kind before anything is sent. So it arrives here only from the
      keypad and keyboard windows, whose keystrokes `forwardKeys` forwards unfiltered, and a child
      window's Select All or Shift-arrow has nothing to act on. `applyAction` throws on it. Nothing
      is logged, for `requestCopy`'s reason.
    */
    if (action.kind === 'selectionKey') return;
    /*
      THERE IS DELIBERATELY NO `paste` ARM HERE, AND ADDING ONE IS NOT THE SAFE CHANGE IT LOOKS
      LIKE. 2026-10-26.

      `paste` is the ONE kind `applyAction` throws on that this front end deliberately does not
      intercept, so a reader who has just read the arms above -- `quit`, `toggleKeypad`,
      `toggleKeyboard`, `geometryMenu`, `copy`, `cut`, the mouse kinds (`click`, `selected`, `lightpen`),
      `insertSelection`, `requestCopy` and `selectionKey` -- will notice the gap and reach for one
      more. (`transferForm` is the remaining one and it is BELOW this comment, so a reader counting
      upward from here finds one fewer than the listener has.)

      THE ARMS ARE NAMED AND NOT COUNTED, deliberately, and the previous version of this paragraph
      is why: it said "the FOUR arms above" and then defended the number -- "`transferForm` is the
      fifth and it is BELOW this comment, which is why the count here is four and not five." Four
      was right until `4d56edb` inserted the `requestCopy` arm directly above this comment, and a
      self-justifying count is worse than a bare one, because a reader who counts five distrusts
      the whole comment. The LIST goes stale loudly -- a missing name is visible -- where a numeral
      goes stale silently.

      What makes the gap survivable is that nothing in this app RAISES the kind: Paste is a menu
      item (`menu.ts`) wired to `onPaste` -> `pasteFrom` -> `applyPaste` above, which never goes
      through here.

      THE GAP IS GUARDED ON THE OTHER SIDE, by `forwardPaste` in `canvas/src/forwardKeys.ts`
      refusing to install its `paste` listener on `file:` -- this window's own scheme. The one
      consequence worth carrying here is the severity: the throw would land in THIS listener, and
      it does not merely log -- it FREEZES THE MAIN PROCESS EVENT LOOP, with no
      `uncaughtException` handler anywhere in this file to soften it.

      AND AN ARM HERE WOULD NOT MERELY BE REDUNDANT, IT WOULD DOUBLE-PASTE, because the Paste
      accelerator and the page's `paste` event both fire for one keystroke. If you want the GUI's
      native `Ctrl+V` to work, the two have to be reconciled first -- see `pasteAccelerator` in
      `menu.ts`, which is where that decision belongs.

      **`forwardPaste`'S DOCSTRING IS THE SINGLE HOME FOR BOTH MEASUREMENTS** and for the Electron
      version they were taken on. Cited rather than restated: they were briefly copied into this
      comment and two others, which would have let one Electron upgrade falsify three files at
      once -- the duplication `d4fce66` exists to stop.
    */
    // INTERCEPTED HERE for the same reason as `quit` and `toggleKeypad`: `applyAction` THROWS on
    // it (`frontend/src/actions.ts:57-58`), because a transfer dialog is the front end's own
    // business. A front end that forgot this arm would die on the keystroke rather than being
    // silently inert -- which is the property that throw exists to give.
    //
    /**
     * NOT AWAITED -- this is a fire-and-forget UI action and the listener is deliberately not
     * `async` -- but the rejection IS CAUGHT, and the difference is not cosmetic.
     *
     * MEASURED 2026-10-01, on the first live run of `live-transfer.py`: a bare
     * `void openTransferWindow()` printed
     * `UnhandledPromiseRejectionWarning: Error: ERR_FAILED (-2) loading transfer.html`. The trigger
     * is any failure inside that promise, and the one that fired is worth knowing: the wait seam
     * called `app.exit(1)` on a timed-out `wait:` step while `loadFile` was in flight, so the load
     * was aborted by the shutdown it was racing. An earlier version of this comment claimed `void`
     * AVOIDED an unhandled rejection; `void` on a rejecting promise is what CREATES one, and the
     * `did-fail-load` forwarding it pointed at reports the failure without settling the promise.
     *
     * `catch` and not `await`, because awaiting would make the listener async and delay every
     * other action behind a window load. The handler reports and continues: a transfer window that
     * failed to open must not take the session down with it, and this is the one action whose
     * failure is recoverable by pressing the key again.
     */
    if (action.kind === 'transferForm') {
      openTransferWindow().catch((err: unknown) => {
        /**
         * NOT PREFIXED `transfer window:`, deliberately, and the guard test is what forced the
         * question. That prefix is the SEAM's reporting vocabulary and every line carrying it is
         * required to live inside the gated function -- because those lines carry paths. This one
         * is a real user-facing diagnosis on an UNGATED path: it must print on a normal run, since
         * a window that failed to open is something the operator needs told. Keeping the prefix
         * would have put an ungated write into the census the gate is proved by, which is the leak
         * that test exists to catch; borrowing the vocabulary of a gated channel for an ungated
         * line is how a privacy rule gets quietly widened.
         *
         * It carries no path -- only Electron's own load error -- which is what makes it safe to
         * print unconditionally.
         */
        process.stdout.write(`transfer window failed to open: ${explain(err)}\n`);
      });
      return;
    }
    // GUARDED, so the next kind `applyAction` throws on is reported and dropped instead of freezing
    // the main process (actionFunnel.ts). Every kind known to throw today has its arm above.
    if (applyGuarded((a) => { applyAction(session, a); }, action, (l) => { process.stdout.write(`${l}\n`); })) {
      send();
    }
  });

  /**
   * A SECOND TEST SEAM: `TN3270_GUI_REPLAY=<trace>` paints a recorded trace instead of
   * connecting.
   *
   * This is how screenshot goldens are made, and the reason is not convenience. A golden
   * taken from a live logon can contain a typed password -- and goldens live in git
   * forever. It also cannot be byte-reproducible if the host paints a clock, which TK5's
   * VTAM logon panel does. A synthetic trace has neither problem and is identical on every
   * run. `docs/live-testing.md` already warns that traces carry passwords in EBCDIC, so
   * the trace CHOSEN matters as much as the mechanism.
   */
  if (SEAM.replay !== '') {
    // `planStartup` never opens the dialog under the replay seam; a replay reached from it would
    // return `undefined`, which the submit handler would take for a setup failure.
    if (mode === 'dialog') throw new Error('startSession: replay is not reachable from the Connect dialog');
    // NO GEOMETRY IS RESOLVED HERE: only `connect()` resolves it, so `-oversize` (and `auto`'s
    // measure) does not apply under TN3270_GUI_REPLAY -- the session keeps the model's sizes.
    // CAUGHT HERE, AT THE SEAM, because nothing above catches it: this runs inside
    // `app.whenReady()`'s promise, so a throw from `readFileSync` was an unhandled rejection with
    // the terminal window still open -- and the process SAT. MEASURED in CI (run 43115293433): an
    // App-Sandboxed MAS build could not read the trace, logged `UnhandledPromiseRejectionWarning:
    // Error: EPERM` and hung until the job killed it at 60 s. `scripts/seam-errors.mjs` pins it.
    let trace: string;
    try {
      trace = readFileSync(SEAM.replay, 'utf8');
    } catch (err) {
      await exitOnSeamFileError('replay', 'read', SEAM.replay, err);
      return;
    }
    // CAUGHT FOR THE SAME REASON as the read above: `parseTrace` throws on a readable trace it
    // cannot parse (bad hex, a `+` line with nothing before it), and uncaught that was the same
    // unhandled rejection and the same hang. MEASURED: `0.000 < zz` sat until seam-errors.mjs
    // killed it at 10 s. A trace is a test input, so it fails like one: one line, exit 1.
    try {
      session.replay(trace);
    } catch (err) {
      await exitOnSeamFileError('replay', 'parse', SEAM.replay, err);
      return;
    }
    send();
    // The session is passed so a `wait:` step works here too -- a replay paints synchronously, so
    // every wait in a replay run matches on its first poll. That is what makes the seam's own
    // guard test runnable without a host.
    //
    // The keyboard-window getter is passed so a `kbd:` step can reach the child window opened by a
    // `Ctrl+B` earlier in the same list -- the path `forwardKeys` runs, which no other seam reaches.
    await maybeSendKeys(win, session, () => keyboardWin);
    // AFTER the keys, always: `clicks.mjs` shows the keypad with a real Ctrl+K, and there is no
    // keypad to click before that chord has been delivered and repainted.
    await maybeSendClicks(win, () => keypadWin);
    // AFTER the clicks and the keys: a selection is cleared by any claimed keystroke and by every
    // host frame, so a drag delivered before them would be wiped before it could be copied.
    await maybeSelect(win);
    // After the drag, for the drag's reason: a frame or a claimed key would clear its selection.
    await maybeClick(win, send);
    // After the click, so `TN3270_GUI_CLICK` can place the cursor a paste then starts from.
    await maybeMiddle(win, session);
    // After the paste seam, which no case combines with it; a selection is cleared by any frame.
    await maybeSelectionExtras(win, session);
    await maybeOpenTransferWindow();
    await maybeCapture(win);
    await quitIfKeysOnly();
    return;
  }

  // THE LIVE PATH, and the only one where a `wait:` step earns its keep: this is the branch a
  // real host is on, and the one `live-transfer.py` drives. Run ONCE, after the first connect --
  // here for the command line, from the dialog's submit handler once a press has connected.
  const afterConnect = async (): Promise<void> => {
    goLive();   // a no-op on the command line, which went live at the menu install
    await maybeSendKeys(win, session, () => keyboardWin);
    await maybeSendClicks(win, () => keypadWin);  // after the keys, for the reason the replay branch gives
    await maybeSelect(win);                // and after both, for the reason given there too
    await maybeClick(win, send);           // after the drag, as in the replay branch
    await maybeMiddle(win, session);       // after the click, as in the replay branch
    await maybeSelectionExtras(win, session);   // after the paste, as in the replay branch
    await maybeOpenTransferWindow();
    await maybeCapture(win);
    await quitIfKeysOnly();
  };

  if (mode === 'dialog') {
    // The Connect dialog connects, as often as it takes (spec 2026-11-08-connect-dialog-retry).
    // Every listener above is already registered, so the first attempt's `geometry` event and
    // first frames are seen exactly as a command-line connect's are.
    return { connector, afterConnect, fail };
  }

  nextHost = args.hostSpec !== undefined
    ? { host: args.hostSpec, tls: tlsChoice.current.kind !== 'plaintext' } : undefined;
  try {
    await session.connect(args.host!, args.port ?? 23,
      args.lus !== undefined && args.lus.length > 0 ? { lus: args.lus } : {});
    noticeLogin(launch.entry, fail);   // item 15: once the connect succeeds
  } catch (err) {
    // Host and port passed in, so a TLS or socket failure names the actual target rather
    // than a placeholder -- 'vm:3270 accepted the connection but never completed a TLS
    // handshake ... use -insecure' is the message that matters against Hercules.
    fail(explain(err, {
      host: args.host!, port: args.port ?? 23,
      tls: tlsChoice.current.kind !== 'plaintext', remedy,
      ...(launch.entry !== undefined ? { entryName: launch.entry.name } : {}),
    }));
  }
  await afterConnect();
  return undefined;
}

/**
 * A THIRD TEST SEAM: `TN3270_GUI_KEYS='Alt+1,Ctrl+A,Enter'` delivers REAL key events.
 *
 * `webContents.sendInputEvent` goes in at the top of Chromium's input pipeline, so this
 * exercises the ONE link nothing else can reach: the renderer's own `keydown` listener,
 * `actionForKey`, the IPC hop and `applyAction`. A seam that injected actions at `ipcMain`
 * instead would skip exactly the part that had never run.
 *
 * SPELLINGS ARE ELECTRON ACCELERATOR NAMES, NOT DOM CODE NAMES -- `1` and `Up`, never
 * `Digit1` or `ArrowUp`, which are delivered as EMPTY events, as is any name Electron does not
 * know (`BackTab`, `Help`). `parseKeySpec` refuses both; see `keyspec.ts` for the measurements.
 *
 * Note that a spelling's CASE IS IGNORED by Chromium: both `A` and `a` deliver `key: 'a'`,
 * so this seam types lowercase unless `Shift+` is given.
 *
 * THE MAC BEHAVIOR HERE IS REASONED, NOT MEASURED. Accelerator names are Chromium's own
 * vocabulary and ought to be platform-independent, but this seam has only ever run on Linux
 * under Xvfb. Treat a Mac disagreement as likely rather than surprising: `Option-1` reports
 * `key === '¡'` there, which is the whole reason `keys.ts` matches the PA keys on `e.code`,
 * and this is the first place to look if a chord goes missing on a laptop.
 *
 * THE COMMITTED HARNESSES deliberately do not type a logon: on VM a completed logon arms the
 * reconnect trap for the next run (docs/live-testing.md), and a golden of a logged-on screen can
 * contain a password. **That is a property of `keys.mjs` and `clicks.mjs`, not a limit of this
 * function** -- `live-transfer.py` DOES log on, because a live transfer cannot happen anywhere but
 * at a logged-on command prompt. It logs off again at the end for the reconnect-trap reason, and
 * it prints no screen text for the password one. The `wait:` step is what makes that possible; see
 * `SEAM.waitMs`.
 *
 * `session` is optional because the `TN3270_GUI_URL` branch has none at all -- in that mode the
 * served page owns the protocol. A `wait:` step there is refused rather than silently skipped,
 * since a wait nobody can satisfy is the stall this seam exists to remove.
 */
/**
 * Collapse a 3270 screen to something a substring match can be written against.
 *
 * A formatted screen PADS WITH BLANKS and a phrase can straddle a field boundary, so
 * `CP READ` on screen may be `CP   READ` in cells. Runs of whitespace become one space and the
 * ends are trimmed, which is the same normalization `live-drive.py`'s `plain()` applies before its
 * own `wait_for`. Exported for the test, which cannot otherwise reach it.
 */
export function screenNeedleText(cells: readonly { readonly text: string }[]): string {
  return cells.map((c) => c.text).join('').replace(/\s+/g, ' ').trim();
}

/**
 * Block until the host has painted `text`, or `SEAM.waitMs` elapses.
 *
 * Returns whether it matched; the CALLER ends the run on false, because only it can drain stdout
 * and pick an exit code.
 *
 * ## IT POLLS RATHER THAN LISTENING, DELIBERATELY
 *
 * `session.on('screen')` would be the event-driven form and is the wrong one here: the text may
 * ALREADY be on screen when the wait begins -- the common case for the first step of a scenario,
 * and for any wait that follows a key the host answered quickly -- and a listener-only wait would
 * then block until the next unrelated repaint, or forever. Polling asks the question the scenario
 * is actually asking ("is it there yet?") and answers it immediately when it already is.
 *
 * The 200ms interval is well under any human-visible delay and far above the cost of one
 * `snapshot()` + `resolve()`, which is what the renderer already does on every frame.
 */
async function waitForScreen(session: Session, text: string): Promise<string | undefined> {
  // ALTERNATIVES, and an empty one is dropped rather than matching everything: `a|` would
  // otherwise succeed against any screen including a blank one, which is the vacuous-wait failure
  // the whole seam is built to avoid.
  const needles = text.split('|').map((n) => n.replace(/\s+/g, ' ').trim()).filter((n) => n !== '');
  const deadline = Date.now() + SEAM.waitMs;
  for (;;) {
    const seen = screenNeedleText(resolve(session.screen.snapshot(), {}));
    // RETURNS WHICH ONE MATCHED, so the caller can log it: on VM the difference between seeing
    // `VM/370` and `CP READ` is the difference between a fresh session and a reconnect to a held
    // one, and a run that cannot tell them apart cannot explain its own result afterwards.
    const hit = needles.find((n) => seen.includes(n));
    if (hit !== undefined) return hit;
    if (Date.now() >= deadline) return undefined;
    await new Promise((r) => setTimeout(r, 200));
  }
}

async function maybeSendKeys(
  win: BrowserWindow,
  session?: Session,
  /**
   * WHICH WINDOW A `kbd:` STEP TARGETS, for the reason `KBD_PREFIX` and `maybeSendClicks` both
   * give. A GETTER, because the window is opened by a chord earlier in the same list.
   *
   * DEFAULTS TO "NO SUCH WINDOW" rather than to `win`: in `TN3270_GUI_URL` mode there is no
   * Electron keyboard window at all (the browser's keyboard is an overlay in the page), so a
   * `kbd:` step there must report its absence rather than quietly become a canvas chord.
   */
  keyboardTarget: () => BrowserWindow | undefined = () => undefined,
): Promise<void> {
  if (SEAM.keys === '') return;
  /**
   * EVERY spec is parsed before ANY key is delivered, and a refusal EXITS rather than throws.
   *
   * `parseKeySpec` throws by design, and this runs inside `app.whenReady()`'s promise, where
   * a throw is an unhandled rejection: the steps after it -- including `quitIfKeysOnly` --
   * never run. MEASURED: `TN3270_GUI_KEYS=Digit1` printed the refusal and then SAT until the
   * harness timeout killed it, which reads as a broken client rather than as the typo it is.
   * A non-zero exit keeps the diagnosis and loses the hang. Parsing the whole list up front
   * also means a bad third spec cannot half-deliver the first two, which would leave the
   * action log looking like a mapping bug.
   */
  /**
   * A `wait:` STEP IS NOT PARSED AS A CHORD, and it is validated in this same up-front pass so a
   * wait with no session fails before any key goes in -- the whole point of parsing everything
   * first.
   */
  /**
   * A `kbd:` STEP IS A CHORD WITH A DIFFERENT TARGET, so it carries the same parsed `KeySpec` and
   * is validated in this same up-front pass -- `kbd:Digit1` must be refused by name before any key
   * is delivered, exactly as a bare `Digit1` is.
   */
  type Step =
    | { readonly kind: 'chord'; readonly spec: KeySpec; readonly toKeyboard: boolean }
    | { readonly kind: 'wait'; readonly text: string }
    /**
     * `menu:ID` clicks the application menu item with that id (e.g. `menu:about`), the same
     * `click` a person's click calls. Added 2026-11-24 for the About window's live witness; there
     * was no other way to reach a menu item from a harness. An unknown id is refused at run time
     * with its name, not skipped.
     */
    | { readonly kind: 'menu'; readonly id: string };
  let steps: Step[];
  try {
    steps = SEAM.keys.split(',').map((spec): Step => {
      if (spec.startsWith('menu:')) {
        const id = spec.slice('menu:'.length);
        if (id.trim() === '') throw new Error(`empty menu: id in ${JSON.stringify(spec)}`);
        return { kind: 'menu', id };
      }
      if (spec.startsWith(KBD_PREFIX)) {
        const chord = spec.slice(KBD_PREFIX.length);
        // REFUSED RATHER THAN TREATED AS A BARE `kbd:`, for the reason the empty wait is: a step
        // that names no key cannot be anything but a typo, and silently sending nothing would make
        // the run report a delivery it never made.
        if (chord.trim() === '') {
          throw new Error(`empty ${KBD_PREFIX} chord in ${JSON.stringify(spec)}`);
        }
        return { kind: 'chord', spec: parseKeySpec(chord), toKeyboard: true };
      }
      if (!spec.startsWith(WAIT_PREFIX)) {
        return { kind: 'chord', spec: parseKeySpec(spec), toKeyboard: false };
      }
      const text = spec.slice(WAIT_PREFIX.length);
      // AN EMPTY WAIT MATCHES EVERY SCREEN INCLUDING A BLANK ONE, so it is a typo rather than a
      // no-op and is refused the way `parseKeySpec` refuses an empty chord.
      if (text.trim() === '') throw new Error(`empty ${WAIT_PREFIX} text in ${JSON.stringify(spec)}`);
      if (session === undefined) {
        throw new Error(
          `${WAIT_PREFIX}${text} needs a session, and TN3270_GUI_URL mode has none: in that mode `
          + 'the served page owns the protocol and this process never sees the screen',
        );
      }
      return { kind: 'wait', text };
    });
  } catch (err) {
    // Drained before exiting, for the reason quitIfKeysOnly spells out: a write to a PIPE is
    // asynchronous, and app.exit would otherwise be free to discard the one line that says
    // what was wrong.
    await new Promise<void>((r) => { process.stderr.write(`${explain(err)}\n`, () => { r(); }); });
    // 2 is this repo's usage-error code, as cli/src/main.ts and tui/src/main.ts both use it
    // for a bad argument: a misspelled spec is the same kind of mistake, so it exits the same
    // way. And this is the ONE failure that goes to stderr only, against the rule at the top
    // of this file, because the only route to it is an env var somebody deliberately set --
    // nobody who double-clicked a `.app` can reach it, so there is no console-less user to
    // strand.
    app.exit(2);
    return;
  }
  /**
   * Let the paint settle first: typing into a screen that has no field yet proves nothing,
   * and the OIA would rightly refuse the input.
   *
   * `TN3270_GUI_SHOT_MS` IS A FLOOR WHEN A SCREENSHOT IS ALSO BEING TAKEN. Keys used to be
   * sent from inside `maybeCapture`, i.e. always after that deliberately generous wait, and
   * making the seam independent would otherwise have quietly cut a shot run's settle from
   * 2500ms to 1200ms -- a REGRESSION dressed as a refactor, and invisible to a replay smoke
   * test because a replay paints synchronously. `Math.max` also means an explicit
   * `TN3270_GUI_KEYS_MS` still wins whenever it is the larger number.
   *
   * The 1200ms default therefore only has to cover a synchronous replay paint plus startup.
   * A LIVE OR SLOW HOST SHOULD RAISE `TN3270_GUI_KEYS_MS` EXPLICITLY: against VM the first
   * screen can take seconds to arrive, and a chord delivered before it does is an input
   * inhibit, not a failed mapping -- which is a confusing thing to debug from a log.
   */
  const settleMs = SEAM.shot !== '' ? Math.max(SEAM.keysMs, SEAM.shotMs) : SEAM.keysMs;
  await new Promise((r) => setTimeout(r, settleMs));
  for (const step of steps) {
    if (step.kind === 'menu') {
      const top = Menu.getApplicationMenu();
      const item = top?.getMenuItemById(step.id);
      if (item === null || item === undefined) {
        process.stdout.write(`keys: NO MENU ITEM ${JSON.stringify(step.id)}\n`);
        return;
      }
      // WHERE A HOST OR RECENT ITEM SITS AND WHAT IT SAYS (15b host list), read before the click,
      // whose refresh may rebuild the menu. Only these ids, so no other harness's stdout changes.
      if (/^file-(host|recent):/.test(step.id)) {
        process.stdout.write(`keys: menu path ${step.id} ${menuPathOf(top, step.id) ?? '?'}\n`);
      }
      // READ BEFORE THE CLICK, whose handler may change it. `click()` RUNS A DISABLED ITEM'S
      // HANDLER TOO, so the log says when it was disabled: a witness for the File menu's enabling
      // rule (15b C), which a user could not click past.
      const disabled = item.enabled ? '' : ' (DISABLED)';
      item.click();
      // A checkbox's or radio's state AFTER our handler's refresh wrote it: the witness for the
      // Electron checked-write quirk (`menu.ts` `applyChoiceStates`), and for what a click left.
      let state = item.type === 'checkbox' || item.type === 'radio' ? ` checked=${String(item.checked)}` : '';
      // A RADIO LEFT UNCHECKED (a refused View -> Font, B3) also names the radio of its group that
      // IS checked, so a harness reads which font the menu went back to, not only that it moved off.
      if (item.type === 'radio' && !item.checked) {
        state += ` (${checkedRadioBeside(Menu.getApplicationMenu(), step.id) ?? 'none'} checked)`;
      }
      process.stdout.write(`keys: clicked menu ${step.id}${disabled}${state}\n`);
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    if (step.kind === 'wait') {
      const hit = await waitForScreen(session!, step.text);
      if (hit === undefined) {
        /**
         * A TIMED-OUT WAIT ENDS THE RUN, and this is the single most important line in the seam.
         *
         * Proceeding would type into a keyboard the host still has locked, so every remaining
         * key would be correctly refused and the run would report that it sent them all -- a
         * stall dressed as success, which is the shape this seam exists to remove rather than to
         * reproduce one layer up.
         *
         * THE SEARCH TEXT IS NAMED AND THE SCREEN IS NOT. What the harness asked for is the
         * harness's own string; what is on screen at that moment may be a LOGMSG or a password
         * the previous step typed. `live-drive.py` keeps its panels in /tmp behind a warning for
         * exactly this reason, and stdout is not /tmp.
         */
        await new Promise<void>((r) => {
          process.stderr.write(
            `keys: TIMED OUT after ${SEAM.waitMs}ms waiting for ${JSON.stringify(step.text)}\n`,
            () => { r(); },
          );
        });
        shuttingDown = true;
        app.exit(1);
        return;
      }
      // WHICH alternative matched, not the whole spec: for an alternation that is the informative
      // half, and for a single needle the two are the same string.
      process.stdout.write(`keys: saw ${JSON.stringify(hit)}\n`);
      continue;
    }
    const { keyCode, modifiers } = step.spec;
    // Spread conditionally: an empty `modifiers` array is not the same as absent under
    // exactOptionalPropertyTypes, and the rest of this file builds options the same way.
    const chord = { keyCode, ...(modifiers.length > 0 ? { modifiers: [...modifiers] } : {}) };
    /**
     * WHICH WINDOW THIS CHORD GOES TO, defaulting to the canvas.
     *
     * A `kbd:` step with NO KEYBOARD WINDOW is REPORTED AND SKIPPED rather than silently
     * retargeted at the canvas, and that choice is the whole value of the step: the canvas runs a
     * DIFFERENT keydown path, so a fallback would deliver the chord to the one place that already
     * handles it and the run would pass while proving nothing about the child window. The line is
     * the same shape as `clicks: NO KEYPAD WINDOW` above and exists for the same reason.
     *
     * THE GETTER IS EVALUATED HERE AND NOT AT CALL TIME, matching `maybeSendClicks`: the keyboard
     * window is created by a `Ctrl+B` EARLIER IN THIS SAME LIST, so a window captured when the
     * function was called would always be `undefined`.
     */
    let target = win;
    if (step.toKeyboard) {
      const kbw = keyboardTarget();
      if (kbw === undefined || kbw.isDestroyed()) {
        process.stdout.write(`keys: NO KEYBOARD WINDOW for ${KBD_PREFIX}${keyCode}\n`);
        continue;
      }
      target = kbw;
      // FOCUSED FIRST, because `forwardKeys` listens on that window's own `window` object: an
      // unfocused window still receives `sendInputEvent` (it goes to the webContents, not through
      // the OS), but focusing it makes the delivery match what an operator does and keeps the
      // chord's own self-focus behavior honest.
      kbw.focus();
    }
    target.webContents.sendInputEvent({ type: 'keyDown', ...chord });
    // `char` is the event that carries a TYPED CHARACTER, so it is sent for a bare key --
    // that is what a printable keystroke does, and `keys.ts` turns it into a `type` action.
    // A real Ctrl- or Alt-held keystroke produces NO char event, so sending one here would
    // simulate a keyboard that does not exist. Harmless today (the renderer listens on
    // `keydown` and the page has no editable node) and live the moment one appears.
    if (modifiers.length === 0) target.webContents.sendInputEvent({ type: 'char', ...chord });
    target.webContents.sendInputEvent({ type: 'keyUp', ...chord });
    await new Promise((r) => setTimeout(r, 150));
  }
  // A COUNT, NEVER THE SPEC. The spec is what was TYPED, and a logon types the password: the line
  // used to be `keys: sent ${SEAM.keys}`, which printed it as `Shift+` chords on every live run
  // (VM/370 and TK5, 2026-12-23). A harness that wants to know every step went out compares this
  // count with its own spec's, split on `,` as `steps` is above (`font-ladder.mjs`, `browser-shot.mjs`).
  process.stdout.write(`keys: sent ${steps.length} steps\n`);
}

/**
 * A FIFTH TEST SEAM: `TN3270_GUI_CLICKS='PF1,PA2,SysRq'` clicks keypad buttons by LABEL.
 *
 * The click path -- a DOM `click` on a real button in the keypad `BrowserWindow`, the listener
 * `createKeypadUi` attaches, the keypad preload's `contextBridge`, the IPC hop, `applyAction` -- is
 * plumbing no unit test can reach past `createKeypadUi` itself: `keypadBoot.ts` reads `document` in
 * its module body, `vitest.config.ts` runs with `environment: 'node'`, and no vitest file can
 * execute a line of it, nor of the preload, nor of the IPC hop into this file. `createKeypadUi`'s
 * own label-to-action wiring IS unit-tested, against an injected fake DOM
 * (`canvas/test/keypadUi.test.ts`), so what this seam adds is everything downstream of that: the
 * real window, the real preload, the real IPC call, and the real `.click()` that a label resolves
 * to in `maybeSendClicks` below.
 *
 * NO COORDINATES ANYWHERE. Until 2026-10-06 this seam asked the renderer for a button's center and
 * delivered a real `mouseDown`/`mouseUp` pair through `sendInputEvent`, because the keypad was a
 * region blitted into the terminal's own canvas. It is a separate HTML window now, the browser does
 * its own hit testing, and `.click()` runs the same listener a real press does -- see
 * `maybeSendClicks` for why that is the right call and `sendInputEvent` is not.
 *
 * THE SETTLE IS NOT DECORATION. Opening the keypad window is asynchronous relative to the `Ctrl+K`
 * that triggers it -- a `BrowserWindow` is created, `keypad.html` is loaded, and the preload and
 * `createKeypadUi` have to run before a single button exists in its DOM -- so a click dispatched
 * immediately could run before the window, or its buttons, exist. `maybeSendKeys` has already
 * waited `keysMs` before its own first chord; this waits again because the chord that matters is
 * the LAST one, and because a clicks-only run gets no settle from `maybeSendKeys` at all.
 *
 * NOT CALLED FROM THE URL BRANCH, unlike `maybeSendKeys`. In that mode the served page owns the
 * keypad as an overlay in its own document and main sees no frames at all, so nothing here would be
 * wrong on its own terms -- but no harness drives it that way and an untested call site is a claim
 * this file has not earned. `TN3270_GUI_CLICKS` is therefore IGNORED alongside `TN3270_GUI_URL`,
 * which fails loudly rather than quietly: no `clicks: sent` line is printed, and `clicks.mjs`'s
 * seam-ran bail is exactly the check for that.
 */
async function maybeSendClicks(
  win: BrowserWindow,
  /**
   * WHICH WINDOW HOLDS THE KEYPAD, because the two front ends differ and this is the one seam
   * that has to know.
   *
   * In the BROWSER (`TN3270_GUI_URL` mode) the keypad is an OVERLAY inside the page `win` already
   * shows, so the default -- `win` itself -- is right. In ELECTRON it is a SEPARATE
   * `BrowserWindow` opened by `Ctrl+K`, and querying `win`'s document would find no buttons and
   * report 49 `NO BUTTON` lines while the real keypad sat beside it, fully working.
   *
   * A GETTER AND NOT A WINDOW, because the keypad window does not exist when this function is
   * called: it is created by the `Ctrl+K` that `maybeSendKeys` delivers moments earlier, and a
   * value captured at call time would always be `undefined`. The getter is evaluated after the
   * settle below, by which point the window exists.
   */
  keypadTarget: () => BrowserWindow | undefined = () => win,
): Promise<void> {
  if (SEAM.clicks === '') return;
  await new Promise((r) => setTimeout(r, SEAM.keysMs));
  const target = keypadTarget() ?? win;
  if (target.isDestroyed()) {
    // REPORTED, not crashed: calling into a destroyed window throws, and the reachable cause is a
    // keypad window that failed to open -- which `keypad window failed to load` already named.
    process.stdout.write('clicks: NO KEYPAD WINDOW\n');
    return;
  }
  for (const label of SEAM.clicks.split(',')) {
    /**
     * ONE ATOMIC SNIPPET, not a find-then-click round trip: `executeJavaScript` already pays for
     * a context switch into the page, and splitting the query from the click would let the DOM
     * change between the two (the keypad closing, say) and strand a result that no longer means
     * anything. The visibility check travels with it for the same reason -- see the `!clicked`
     * branch below for what `offsetParent === null` is covering.
     */
    let clicked;
    try {
      /**
       * A DOM QUERY BY LABEL, which replaced canvas coordinates on 2026-10-06.
       *
       * The keypad used to be blitted into the canvas, so clicking a button meant asking the
       * renderer where it was (`__tn3270ButtonCenter`) and delivering a real `mouseDown`/`mouseUp`
       * pair at that point -- the hit-test arithmetic WAS the thing under test. It is real HTML
       * now, so the browser does the hit testing and there are no coordinates to compute.
       *
       * STILL BY LABEL, which is the property worth preserving: a coordinate list would be a
       * second copy of the layout that passes while the layout is wrong. `data-label` carries it,
       * separate from the visible text so that giving the arrows real icons later cannot break
       * this query.
       *
       * `.click()` AND NOT `sendInputEvent`: a DOM button's own `click()` runs the same listener a
       * real press does, through the same `addEventListener('click', ...)` that
       * `keypadUi.test.ts` asserts against. `sendInputEvent` would need the element's viewport
       * rectangle -- reintroducing exactly the geometry this change removes, and with it the
       * possibility of aiming at the wrong place.
       *
       * WHICH DOCUMENT IS SEARCHED DIFFERS BY FRONT END, and the SAME `executeJavaScript` call
       * below serves both, because it runs against `target` rather than `win`: in the browser the
       * keypad is an OVERLAY in this window's own page, so `keypadTarget` defaults to `win` and
       * `document` finds it there; in Electron it is a SEPARATE WINDOW, and `keypadTarget` returns
       * that one instead. No second function is needed because only the target differs.
       */
      clicked = await target.webContents.executeJavaScript(
        `(() => {
           const b = document.querySelector('button[data-label=' + JSON.stringify(${JSON.stringify(label)}) + ']');
           if (b === null || b.offsetParent === null) return false;
           b.click();
           return true;
         })()`,
      ) as boolean;
    } catch (err) {
      /**
       * A REJECTION HERE WOULD OTHERWISE HANG THE PROCESS, which is the exact trap `maybeSendKeys`
       * measured for `parseKeySpec`: a throw inside `app.whenReady()`'s promise is an unhandled
       * rejection, so `quitIfKeysOnly` never runs and the client SITS until the harness's 120s
       * timeout -- which reads as a broken client rather than as the broken page it is.
       *
       * The reachable cause is now a page that threw before building the keypad -- `bridge.js`
       * failing to load, say, which is a 404 away and takes `window.tn3270` with it. Exiting 2
       * keeps the diagnosis and loses the hang.
       */
      await new Promise<void>((r) => {
        process.stdout.write(`clicks: PROBE FAILED ${label}: ${explain(err)}\n`, () => { r(); });
      });
      app.exit(2);
      return;
    }
    if (!clicked) {
      /**
       * NOT a plumbing failure and reported as its own thing: either the keypad is not SHOWING --
       * `offsetParent` is null for a hidden overlay, which is the common case and means the caller
       * forgot `Ctrl+K` -- or the label is not in the table.
       *
       * `offsetParent === null` IS THE VISIBILITY TEST, deliberately, and it is why a hidden
       * overlay reports rather than silently succeeding: `querySelector` finds buttons inside a
       * `hidden` container perfectly well, and `.click()` on one would fire the handler and send
       * the action with nothing on screen. That would be a harness proving the keypad works while
       * it was invisible.
       */
      process.stdout.write(`clicks: NO BUTTON ${label}\n`);
      continue;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  process.stdout.write(`clicks: sent ${SEAM.clicks}\n`);
}

/**
 * AN EIGHTH TEST SEAM: `TN3270_GUI_SELECT='0,0,0,9'` drags across cells and copies.
 * `'0,1,0,1,0,5'` adds a pixel offset `dx,dy` to the move and release, for a drag inside one cell.
 *
 * ## WHAT IT COVERS THAT NOTHING ELSE CAN
 *
 * The whole selection gesture lives in `renderer.ts` -- `mousedown`'s selection branch,
 * `mousemove`, `cellAt`, the inverse-video highlight and `__tn3270Copy` -- and NO vitest file can
 * execute a line of it: that module throws at load outside a browser, so `canvas/src/index.ts`
 * deliberately does not export it. Same argument as the chord and click seams, and the same
 * answer.
 *
 * ## IT ASKS THE RENDERER WHERE THE CELL IS
 *
 * `__tn3270CellCenter(row, col)` is the inverse of the renderer's own `cellAt`, so the two must
 * agree or this fails -- a harness carrying its own pixel arithmetic would be testing itself.
 * Cells rather than pixels for the reason `TN3270_GUI_CLICKS` takes labels.
 *
 * ## THE MOVE BETWEEN PRESS AND RELEASE IS THE POINT
 *
 * A press and a release at two points is NOT a drag: `mousemove` is what advances `focus`, so
 * without it this would pass against a renderer that never tracked the drag at all and selected
 * only the anchor cell -- a press that never moved, which the renderer calls a click (its 4 px
 * drag threshold, `movedPastThreshold`), making the whole feature inert. The
 * `mouseMove` carries `button: 'left'` because a move with no button held is not a drag either.
 *
 * REPORTS THE CLIPBOARD ITSELF, read back through Electron, which is the only honest end of this
 * path: everything short of it could pass while the text never reached the OS. And, on Linux,
 * PRIMARY, which a finished drag writes (`renderer.ts`'s `announceSelected`, then `selected` in
 * `mouseActions.ts`): `select: copied=B clipboard="..." primary="..."`, `primary=(none)` elsewhere.
 */
async function maybeSelect(win: BrowserWindow): Promise<void> {
  if (SEAM.select === '') return;
  // The same settle as `maybeSendClicks`, and for the same reason: a frame has to have been
  // painted before the renderer has a `last` to measure cells against.
  await new Promise((r) => setTimeout(r, SEAM.keysMs));
  const parts = SEAM.select.split(',').map((n) => Number(n));
  if ((parts.length !== 4 && parts.length !== 6) || parts.some((n) => !Number.isInteger(n))) {
    // REPORTED, not ignored, the same way `clicks: NO BUTTON` is: a typo'd seam value must not
    // read as a failure of the path under test.
    process.stdout.write(`select: BAD SPEC ${SEAM.select}\n`);
    return;
  }
  const [top, left, bottom, right] = parts as [number, number, number, number];
  // AN OPTIONAL PIXEL OFFSET for the move and the release, from the end cell's center, 2026-11-03.
  // It is what lets a ONE-CELL case drag at all: with `0,1,0,1` the move would land on the press
  // point, which is a click and selects nothing -- correctly. `0,1,0,1,0,5` moves 5 px down,
  // inside the cell, past the renderer's 4 px drag threshold.
  const dx = parts[4] ?? 0;
  const dy = parts[5] ?? 0;
  let from: { x: number; y: number } | null;
  let to: { x: number; y: number } | null;
  try {
    from = await win.webContents.executeJavaScript(
      `window.__tn3270CellCenter(${top}, ${left})`) as { x: number; y: number } | null;
    to = await win.webContents.executeJavaScript(
      `window.__tn3270CellCenter(${bottom}, ${right})`) as { x: number; y: number } | null;
  } catch (err) {
    // A REJECTION HERE WOULD HANG THE PROCESS, measured on the click seam: a throw inside
    // `app.whenReady()`'s promise is an unhandled rejection, so the quit never runs and the client
    // sits until the harness's timeout -- reading as a broken client rather than a broken
    // renderer. The reachable cause is a renderer that threw before installing the global.
    await new Promise<void>((r) => {
      process.stdout.write(`select: PROBE FAILED ${explain(err)}\n`, () => { r(); });
    });
    app.exit(2);
    return;
  }
  if (from === null || to === null) {
    process.stdout.write(`select: NO CELL ${SEAM.select}\n`);
    return;
  }
  // PRIMARY IS SEEDED BEFORE THE DRAG AND READ BEFORE THE COPY, for `maybeClick`'s reasons: the
  // sentinel makes "the drag never wrote PRIMARY" a visible value, and on Linux Electron 44's
  // `clipboard.writeText` writes PRIMARY too, so a read after `__tn3270Copy()` would hold the
  // copied text whether or not the renderer's mouseup ever sent `selected` (`announceSelected`).
  const linux = process.platform === 'linux';
  if (linux) await clipboard.selection.writeText(PRIMARY_SENTINEL);
  win.webContents.sendInputEvent(
    { type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1 });
  win.webContents.sendInputEvent(
    { type: 'mouseMove', x: to.x + dx, y: to.y + dy, button: 'left' });
  win.webContents.sendInputEvent(
    { type: 'mouseUp', x: to.x + dx, y: to.y + dy, button: 'left', clickCount: 1 });
  await new Promise((r) => setTimeout(r, 200));
  const primary = linux ? JSON.stringify(await clipboard.selection.readText()) : '(none)';
  const copied = await win.webContents.executeJavaScript('window.__tn3270Copy()') as boolean;
  // The copy crosses IPC to main, which extracts and writes the clipboard, so the read below must
  // not race it.
  await new Promise((r) => setTimeout(r, 300));
  const text = await clipboard.readText();
  process.stdout.write(`select: copied=${copied} clipboard=${JSON.stringify(text)} primary=${primary}\n`);
}

/**
 * What `maybeClick` puts on the clipboard and, on Linux, in PRIMARY BEFORE it clicks, so a click
 * that copies nothing is told apart from one that copied: an empty or stale clipboard would
 * otherwise read the same either way, and the hidden-field case's whole claim is "nothing". Two
 * different strings, so neither read can be satisfied by the other's write. `maybeSelect` seeds
 * PRIMARY with the same `PRIMARY_SENTINEL` before its drag, so a drag that never wrote PRIMARY
 * prints the sentinel and not an empty string.
 */
const CLICK_SENTINEL = 'tn3270-click-sentinel';
const PRIMARY_SENTINEL = 'tn3270-primary-sentinel';

/**
 * AN ELEVENTH TEST SEAM: `TN3270_GUI_CLICK='row,col,n[,extras]'` presses and releases on one
 * cell `n` times (1-3), then copies. 15d piece A, Task 11; `lightpen` is 15d piece B's.
 *
 * ## THE RENDERER COUNTS, NOT THIS
 *
 * `n` real `mouseDown`/`mouseUp` pairs through `sendInputEvent`, 50 ms apart, NO MOTION, at the
 * cell's center from `__tn3270CellCenter` (`maybeSelect`'s reasoning). The `clickCount` field
 * rises 1..n as a real double click's would, but the renderer ignores it: `clickCounter.ts`
 * counts from the events' own times against x3270's 300 ms, and every gap here is well inside
 * that. So `mousedown`, the click counter, `mouseup`'s `sendAction({ kind: 'click' })`, the IPC
 * hop, `handleMouseAction`, `resolveClick`, `send()`, the `select` answer, `onSelect`, the
 * `selected` echo and the PRIMARY write all run. Calling `handleMouseAction` from here would skip
 * every one of them that has never run under test.
 *
 * ## THE OPTIONAL FOURTH FIELD
 *
 * One or more of these tokens, joined by `+` (`lightpen+enter`), each at most once:
 *
 * `frame`: `send()` -- a repaint, standing in for a host frame -- 50 ms after the LAST press and
 * 50 ms before its release. The renderer's `onFrame` clears the selection; its `press` record must
 * survive that or the click is lost (`renderer.ts`, `press`). `enter`: after the clicks, a
 * `keyDown`/`keyUp` of Return, so a harness against a host sees where click 1 put the cursor in
 * the AID record. `lightpen`: every press and release carries `modifiers: ['control', 'shift']`,
 * the chord the renderer's `isLightpenPress` reads off the real `MouseEvent`, so the light pen is
 * driven through the same `mousedown` a person's Ctrl-Shift-click reaches. Modifiers on the event
 * and NOT a held key: a `keyDown` of Control would go to the renderer's keyboard mapper first.
 * `lightpen+enter` is the `?` designator's case: the press toggles it locally and sends nothing,
 * so only the Enter after it shows the toggle on the wire.
 *
 * ## WHAT IT PRINTS
 *
 * `click: copied=B clipboard="..." primary="..."`, both read back through Electron, seeded with
 * `CLICK_SENTINEL` and `PRIMARY_SENTINEL` first. `primary=(none)` on platforms other than Linux,
 * which have no PRIMARY (`clipboard.selection` is undefined there; see the `primary` dep in the
 * action listener).
 *
 * PRIMARY IS READ BEFORE THE COPY, AND IT MUST BE. On Linux, Electron 44's `clipboard.writeText`
 * writes PRIMARY as well as CLIPBOARD -- MEASURED under Xvfb: after `selection.writeText('P0')`,
 * `writeText('C0')` read back `C0` from both. So a PRIMARY read after `__tn3270Copy()` would hold
 * the copied text whether or not the `selected` arm ever wrote it, and it did: with main's
 * `primary` dep forced to `undefined`, that read still said `OPTION`. Read before the copy, it is
 * the `selected` arm's write and nothing else's. For the same reason the clipboard is seeded
 * FIRST and PRIMARY second, or the clipboard seed would overwrite the PRIMARY one.
 * The text printed is whatever the clipboard holds, so this seam belongs on a replay or a fake
 * host only -- never a live one, whose screen could put a password on stdout.
 */
async function maybeClick(win: BrowserWindow, send: () => void): Promise<void> {
  if (SEAM.click === '') return;
  // `maybeSelect`'s settle, for its reason: the renderer needs a `last` frame to measure against.
  await new Promise((r) => setTimeout(r, SEAM.keysMs));
  const fields = SEAM.click.split(',');
  const [row, col, n] = fields.slice(0, 3).map((f) => Number(f)) as [number, number, number];
  const extras = fields[3] === undefined ? [] : fields[3].split('+');
  const known = ['frame', 'enter', 'lightpen'];
  if ((fields.length !== 3 && fields.length !== 4)
    || ![row, col, n].every((v) => Number.isInteger(v)) || n < 1 || n > 3
    // A typo'd or doubled token is refused rather than ignored: a `lightpn` that ran as a plain
    // click would make a light-pen case judge the click path and could pass for the wrong reason.
    || !extras.every((x, i) => known.includes(x) && extras.indexOf(x) === i)) {
    process.stdout.write(`click: BAD SPEC ${SEAM.click}\n`);
    return;
  }
  const linux = process.platform === 'linux';
  await clipboard.writeText(CLICK_SENTINEL);
  if (linux) await clipboard.selection.writeText(PRIMARY_SENTINEL);
  let at: { x: number; y: number } | null;
  try {
    at = await win.webContents.executeJavaScript(
      `window.__tn3270CellCenter(${row}, ${col})`) as { x: number; y: number } | null;
  } catch (err) {
    // `maybeSelect`'s hang: a rejection here would leave the process sitting.
    await new Promise<void>((r) => {
      process.stdout.write(`click: PROBE FAILED ${explain(err)}\n`, () => { r(); });
    });
    app.exit(2);
    return;
  }
  if (at === null) {
    process.stdout.write(`click: NO CELL ${SEAM.click}\n`);
    return;
  }
  const pause = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
  const modifiers: Array<'control' | 'shift'> =
    extras.includes('lightpen') ? ['control', 'shift'] : [];
  const mouse = { x: at.x, y: at.y, button: 'left', modifiers } as const;
  for (let i = 1; i <= n; i++) {
    if (i > 1) await pause(50);
    win.webContents.sendInputEvent({ ...mouse, type: 'mouseDown', clickCount: i });
    if (i === n && extras.includes('frame')) {
      await pause(50);
      send();
      await pause(50);
    }
    win.webContents.sendInputEvent({ ...mouse, type: 'mouseUp', clickCount: i });
  }
  // The last click's IPC round trip -- `click` to main, `frame` and `select` back, `selected` to
  // main again -- must land before the copy reads the renderer's selection.
  await pause(300);
  if (extras.includes('enter')) {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await pause(300);
  }
  const primary = linux ? JSON.stringify(await clipboard.selection.readText()) : '(none)';
  const copied = await win.webContents.executeJavaScript('window.__tn3270Copy()') as boolean;
  await pause(300);
  const text = await clipboard.readText();
  process.stdout.write(`click: copied=${copied} clipboard=${JSON.stringify(text)} primary=${primary}\n`);
}

/**
 * What `maybeMiddle` seeds BEFORE the gesture: PRIMARY (Linux only) and CLIPBOARD, two texts
 * that differ in their first byte, so the host's record names which one was pasted. NOT
 * `PRIMARY_SENTINEL`/`CLICK_SENTINEL` above, deliberately: those are one line each, and a
 * one-line paste is the same with and without `-nomargin` (`paste-s3270.mjs`'s case 5 is the
 * difference: a margin only matters at a `\n`), so the Alt case could not tell `margin: false`
 * from `true`. Each of these has a `\n` and both lines fit PASTE_SCREEN's 20-cell fields, so no
 * truncation hides anything: P is `d7`, C is `c3` in cp037. `MIDDLE_FORM` replaces CLIPBOARD's
 * seed with `form`: paste-s3270.mjs's case 1, the region pasted back over its labels, the text
 * on which overlay on and off differ.
 */
const MIDDLE_PRIMARY = 'PRIMARY\nSELECTION';
const MIDDLE_CLIPBOARD = 'CLIPBOARD\nTEXT';
const MIDDLE_FORM = 'NAME ===> ABC\nADDR ===> DEF';

/**
 * A TWELFTH TEST SEAM: `TN3270_GUI_MIDDLE` seeds both selections, pastes one, and reports what
 * the gesture did beyond the paste. 15d piece C1, Task 12; `scripts/paste.mjs` drives it.
 *
 * ## THE SPEC
 *
 * `row,col[,extras]`: a REAL `mouseDown`/`mouseUp` with `button: 'middle'` through
 * `sendInputEvent`, at `__tn3270CellCenter(row,col)`, so the renderer's own `mouseup` listener,
 * `insertSelectionRelease`, `cellAt`, the `insertSelection` send, main's action listener,
 * `handleInsertSelection`, the clipboard read and `pasteFrom` all run -- none of which any vitest
 * file can reach (`renderer.ts` throws outside a browser; `main.ts` cannot be imported).
 * `shiftinsert[,extras]`: a Shift-Insert keystroke instead, through the renderer's `keydown` and
 * `actionForKey`. `menu[,extras]`: Edit -> Paste's menu item clicked, `onPaste`, the same
 * `item.click()` the keys seam's `menu:` step makes, so the menu item is driven whatever the
 * accelerators do (`menu.ts`'s note above `copyAccelerator` has what was measured about those).
 * `ctrlshiftv[,extras]`: a `Ctrl+Shift+V`
 * keystroke through the renderer's `keydown` and `claimsPasteChord` -- with
 * `TN3270_GUI_CHORD_PLATFORM=darwin`, the macOS chord's `paste-chord` to `onPaste`; without it on
 * Linux, unclaimed, and Edit -> Paste's own `Ctrl+Shift+V` accelerator pastes (`paste.mjs`).
 *
 * `extras`, `+`-joined, each at most once: `alt` holds Alt on the press and release (x3270's
 * `-nomargin`; the press only); `enter` types Enter after the paste, so a harness against a host
 * sees the result in the AID record; `form` seeds CLIPBOARD with `MIDDLE_FORM`.
 *
 * NO CURSOR MOVE OF ITS OWN: a paste goes where the cursor is. `TN3270_GUI_CLICK` runs first
 * (`maybeClick`), so a click there places it.
 *
 * ## WHAT IT PRINTS
 *
 * `middle: sent GESTURE insert=on|off native=JSON`. `insert` is the OIA's insert indicator after
 * the gesture: Shift-Insert must paste and NOT toggle insert mode, as plain Insert does. `native`
 * is what the page saw besides our own listener -- `paste` and `auxclick` events counted by
 * capture listeners this seam installs before the gesture, the scroll offsets, and the DOM
 * selection's text -- the witness for whether a middle press does anything natively (autoscroll,
 * a second paste, a selection change). No screen text: the seeds are this seam's own strings,
 * but nothing else is printed, so it is safe on a fake host. Not for a live one regardless: the
 * Enter it types is an AID into whatever is on screen.
 */
async function maybeMiddle(win: BrowserWindow, session: Session): Promise<void> {
  if (SEAM.middle === '') return;
  // `maybeSelect`'s settle, for its reason: the renderer needs a `last` frame to measure against.
  await new Promise((r) => setTimeout(r, SEAM.keysMs));
  const fields = SEAM.middle.split(',');
  const keyed = fields[0] === 'shiftinsert' || fields[0] === 'menu' || fields[0] === 'ctrlshiftv';
  const gesture = keyed ? fields[0]! : 'press';
  const cell = keyed ? [] : fields.slice(0, 2).map((f) => Number(f));
  const extrasField = keyed ? fields[1] : fields[2];
  const extras = extrasField === undefined ? [] : extrasField.split('+');
  const known = keyed ? ['enter', 'form'] : ['alt', 'enter', 'form'];
  if (fields.length !== (keyed ? 1 : 2) + (extrasField === undefined ? 0 : 1)
    || !cell.every((v) => Number.isInteger(v) && v >= 0)
    // Refused rather than ignored, `maybeClick`'s reason: an `atl` that ran as a plain press would
    // let the Alt case judge the margined path and pass for the wrong reason.
    || !extras.every((x, i) => known.includes(x) && extras.indexOf(x) === i)) {
    process.stdout.write(`middle: BAD SPEC ${SEAM.middle}\n`);
    return;
  }
  // CLIPBOARD FIRST, then PRIMARY: on Linux `clipboard.writeText` writes PRIMARY too (measured,
  // `maybeClick`), so the other order would leave both holding CLIPBOARD's text.
  const linux = process.platform === 'linux';
  await clipboard.writeText(extras.includes('form') ? MIDDLE_FORM : MIDDLE_CLIPBOARD);
  if (linux) await clipboard.selection.writeText(MIDDLE_PRIMARY);
  const pause = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
  let at: { x: number; y: number } | null = null;
  try {
    // The probe's listeners: on `document`, capturing, so nothing in the page can stop them.
    await win.webContents.executeJavaScript(`(() => {
      const o = { paste: 0, auxclick: 0 };
      window.__tn3270MiddleProbe = o;
      document.addEventListener('paste', () => { o.paste++; }, true);
      document.addEventListener('auxclick', () => { o.auxclick++; }, true);
      return true;
    })()`);
    if (!keyed) {
      at = await win.webContents.executeJavaScript(
        `window.__tn3270CellCenter(${cell[0]}, ${cell[1]})`) as { x: number; y: number } | null;
    }
  } catch (err) {
    // `maybeClick`'s hang: a rejection here would leave the process sitting.
    await new Promise<void>((r) => {
      process.stdout.write(`middle: PROBE FAILED ${explain(err)}\n`, () => { r(); });
    });
    app.exit(2);
    return;
  }
  if (gesture === 'press') {
    if (at === null) {
      process.stdout.write(`middle: NO CELL ${SEAM.middle}\n`);
      return;
    }
    const modifiers: Array<'alt'> = extras.includes('alt') ? ['alt'] : [];
    const mouse = { x: at.x, y: at.y, button: 'middle', modifiers, clickCount: 1 } as const;
    win.webContents.sendInputEvent({ ...mouse, type: 'mouseDown' });
    await pause(50);
    win.webContents.sendInputEvent({ ...mouse, type: 'mouseUp' });
  } else if (gesture === 'shiftinsert') {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Insert', modifiers: ['shift'] });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Insert', modifiers: ['shift'] });
  } else if (gesture === 'ctrlshiftv') {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'V', modifiers: ['control', 'shift'] });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'V', modifiers: ['control', 'shift'] });
  } else {
    const item = Menu.getApplicationMenu()?.getMenuItemById('paste');
    if (item === null || item === undefined) {
      process.stdout.write('middle: NO MENU ITEM "paste"\n');
      return;
    }
    item.click();
  }
  // The paste's round trip -- `insertSelection` to main, the clipboard read, `applyPaste`, the
  // repaint -- must land before Enter reads the fields.
  await pause(500);
  const insert = session.oia.insertMode ? 'on' : 'off';
  if (extras.includes('enter')) {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await pause(300);
  }
  const native = await win.webContents.executeJavaScript(`JSON.stringify({
    ...window.__tn3270MiddleProbe,
    scroll: [window.scrollX, window.scrollY, document.scrollingElement?.scrollTop ?? 0],
    selection: String(window.getSelection()),
  })`) as string;
  process.stdout.write(`middle: sent ${gesture} insert=${insert} native=${native}\n`);
}

/**
 * A FOURTEENTH TEST SEAM: `TN3270_GUI_SELX` drives the selection extras (15d piece C2) and reports
 * what they left. `scripts/select.mjs` drives it.
 *
 * ## THE STEPS, COMMA-SEPARATED, IN ORDER
 *
 * Each through the same input path an operator's gesture takes, reusing the other seams' probes:
 * `drag:r1:c1:r2:c2` is `maybeSelect`'s drag (press, a `button: 'left'` move, release, at
 * `__tn3270CellCenter`s); `right:r:c` a right press and release at a cell (the renderer's
 * right-button extend); `key:CHORD` the keys seam's `keyDown`/`char`/`keyUp` of a `parseKeySpec`
 * chord (`char` only for a bare key, for that seam's reason), so the renderer's `keydown` and
 * `actionForKey` run. **NOT "a `sendInputEvent`'d chord reaches no menu accelerator" -- that was
 * this note's claim through 2026-12-27 and is now measured FALSE in general** (`menu.ts`'s
 * `copyAccelerator` doc, 2026-12-27 and 2026-12-30: an UNCLAIMED chord delivered this way does
 * reach `Menu`'s accelerator matching, twice measured with a control). What this step actually
 * proves is narrower: Ctrl+Shift+X is CLAIMED by the renderer (`canvas/src/keys.ts`'s Cut
 * binding), so the renderer's own arm runs regardless of whether Edit -> Cut's accelerator ALSO
 * fires -- which remains unmeasured, exactly as `copyAccelerator`'s note says, and harmless either
 * way (a doubled Cut finds nothing selected the second time); `menu:ID`
 * the keys seam's `item.click()` on the application menu's item with that id; `dbl:r:c`
 * `maybeClick`'s two press/release pairs at one cell, so the renderer's click counter, main's
 * `resolveClick` and its URL pass run. EVERY spec is parsed before any step runs, and a bad one is
 * reported (`selx: BAD STEP`) and ends the seam, as the other seams refuse a typo.
 *
 * CLIPBOARD AND PRIMARY ARE SEEDED FIRST, with `maybeClick`'s sentinels and in its order
 * (CLIPBOARD, then PRIMARY: on Linux `clipboard.writeText` writes both), so "nothing was copied"
 * is a value and not an empty string a broken path would also give.
 *
 * ## WHAT IT PRINTS
 *
 * `selx: rect=T,L,B,R|none clipboard="..." primary="..."|(none) row0="..." mdt=[...]
 * notice="..."|none amber=N` -- `__tn3270SelectedRect()`; the clipboard and PRIMARY read back
 * through Electron (`(none)` off Linux); row 0 of the session's resolved screen, trailing blanks
 * trimmed; the attribute addresses of the fields whose MDT is set; `__tn3270Notice()`; and the
 * count of the notice's amber (`NOTICE_BACKGROUND_RGB`) in the canvas's pixels at or below the OIA
 * row's top edge, which is the only on-screen witness that the notice was DRAWN (the global alone
 * passes against a `paint` that lost its `drawNotice`). The OIA edge is walked through
 * `__tn3270CellCenter`, as `web/scripts/browser-clicks.mjs`'s `NOTICE_PIXELS_JS` does.
 *
 * ## THE REPORT WAITS FOR THE FRAME
 *
 * A probe on the preload's own `onFrame` and `onNotice` logs `frame` and `notice` in the page, in
 * arrival order. It is registered after the renderer's listeners, so when it logs, the renderer's
 * handler (which repaints synchronously) has already run. After each step, if a `notice` arrived
 * during it, the seam waits (up to 3 s) until a `frame` has arrived AFTER that notice -- the frame
 * `handleCut` sends after its `status-notice` -- and after the last step two animation frames,
 * and only then samples. So a notice that the frame wiped, or that `paint` stopped drawing, is read
 * after that frame. `selx: events=notice,frame|none` precedes the report: what the page received
 * during the steps, so a harness can check the order it was read after.
 *
 * Prints row 0 and the clipboard, so a replay or a fake host only -- never a live one.
 */
async function maybeSelectionExtras(win: BrowserWindow, session: Session): Promise<void> {
  if (SEAM.selx === '') return;
  // `maybeSelect`'s settle, for its reason: the renderer needs a `last` frame to measure against.
  await new Promise((r) => setTimeout(r, SEAM.keysMs));
  type Step =
    | { readonly kind: 'drag'; readonly cells: readonly [number, number, number, number] }
    | { readonly kind: 'right'; readonly cell: readonly [number, number] }
    | { readonly kind: 'dbl'; readonly cell: readonly [number, number] }
    | { readonly kind: 'key'; readonly spec: KeySpec }
    | { readonly kind: 'menu'; readonly id: string };
  const ints = (fields: string[], n: number): number[] | undefined => {
    const v = fields.map((f) => Number(f));
    return v.length === n && v.every((x, i) => fields[i] !== '' && Number.isInteger(x) && x >= 0) ? v : undefined;
  };
  const steps: Step[] = [];
  for (const raw of SEAM.selx.split(',')) {
    const colon = raw.indexOf(':');
    const kind = colon < 0 ? raw : raw.slice(0, colon);
    const rest = colon < 0 ? '' : raw.slice(colon + 1);
    let step: Step | undefined;
    if (kind === 'drag') {
      const v = ints(rest.split(':'), 4);
      if (v !== undefined) step = { kind, cells: [v[0]!, v[1]!, v[2]!, v[3]!] };
    } else if (kind === 'right' || kind === 'dbl') {
      const v = ints(rest.split(':'), 2);
      if (v !== undefined) step = kind === 'right' ? { kind, cell: [v[0]!, v[1]!] } : { kind, cell: [v[0]!, v[1]!] };
    } else if (kind === 'key' && rest !== '') {
      try { step = { kind, spec: parseKeySpec(rest) }; } catch { step = undefined; }
    } else if (kind === 'menu' && rest.trim() !== '') {
      step = { kind, id: rest };
    }
    if (step === undefined) {
      process.stdout.write(`selx: BAD STEP ${JSON.stringify(raw)}\n`);
      return;
    }
    steps.push(step);
  }
  const pause = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
  const js = async <T>(code: string): Promise<T> => await win.webContents.executeJavaScript(code) as T;
  const linux = process.platform === 'linux';
  await clipboard.writeText(CLICK_SENTINEL);
  if (linux) await clipboard.selection.writeText(PRIMARY_SENTINEL);
  const center = async (row: number, col: number): Promise<{ x: number; y: number } | null> =>
    js(`window.__tn3270CellCenter(${row}, ${col})`);
  const events: string[] = [];
  try {
    // THE EVENT PROBE: see "THE REPORT WAITS FOR THE FRAME" above. Idempotent per page.
    await js(`(() => {
      if (window.__tn3270SelxEvents === undefined) {
        const log = [];
        window.__tn3270SelxEvents = log;
        window.tn3270.onFrame(() => { log.push('frame'); });
        window.tn3270.onNotice?.(() => { log.push('notice'); });
      }
      return true;
    })()`);
    for (const step of steps) {
      const before = await js<number>('window.__tn3270SelxEvents.length');
      if (step.kind === 'drag') {
        const [top, left, bottom, right] = step.cells;
        const from = await center(top, left);
        const to = await center(bottom, right);
        if (from === null || to === null) { process.stdout.write(`selx: NO CELL drag:${step.cells.join(':')}\n`); return; }
        win.webContents.sendInputEvent({ type: 'mouseDown', x: from.x, y: from.y, button: 'left', clickCount: 1 });
        win.webContents.sendInputEvent({ type: 'mouseMove', x: to.x, y: to.y, button: 'left' });
        win.webContents.sendInputEvent({ type: 'mouseUp', x: to.x, y: to.y, button: 'left', clickCount: 1 });
        await pause(200);
      } else if (step.kind === 'right' || step.kind === 'dbl') {
        const at = await center(step.cell[0], step.cell[1]);
        if (at === null) { process.stdout.write(`selx: NO CELL ${step.kind}:${step.cell.join(':')}\n`); return; }
        const button = step.kind === 'right' ? 'right' : 'left';
        const n = step.kind === 'right' ? 1 : 2;
        for (let i = 1; i <= n; i++) {
          if (i > 1) await pause(50);
          win.webContents.sendInputEvent({ type: 'mouseDown', x: at.x, y: at.y, button, clickCount: i });
          win.webContents.sendInputEvent({ type: 'mouseUp', x: at.x, y: at.y, button, clickCount: i });
        }
        // `maybeClick`'s round trip: `click` to main, `frame` and `select` back, `selected` again.
        await pause(300);
      } else if (step.kind === 'key') {
        const { keyCode, modifiers } = step.spec;
        const chord = { keyCode, ...(modifiers.length > 0 ? { modifiers: [...modifiers] } : {}) };
        win.webContents.sendInputEvent({ type: 'keyDown', ...chord });
        if (modifiers.length === 0) win.webContents.sendInputEvent({ type: 'char', ...chord });
        win.webContents.sendInputEvent({ type: 'keyUp', ...chord });
        await pause(300);
      } else {
        const item = Menu.getApplicationMenu()?.getMenuItemById(step.id);
        if (item === null || item === undefined) {
          process.stdout.write(`selx: NO MENU ITEM ${JSON.stringify(step.id)}\n`);
          return;
        }
        item.click();
        // The handler's own `executeJavaScript` into the page, and whatever that sends back.
        await pause(500);
      }
      // A NOTICE IS FOLLOWED BY A FRAME on every path that raises one here (`handleCut`: warn, then
      // `send()`); wait for that frame, so the report is read after the repaint and not between.
      const deadline = Date.now() + 3000;
      const frameAfterNotice = `(() => { const e = window.__tn3270SelxEvents.slice(${before});
        const n = e.indexOf('notice'); return n < 0 || e.indexOf('frame', n) > n; })()`;
      while (!await js<boolean>(frameAfterNotice) && Date.now() < deadline) await pause(50);
      events.push(...await js<string[]>(`window.__tn3270SelxEvents.slice(${before})`));
    }
    // Two animation frames, so anything the last frame scheduled has been composited too.
    await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
  } catch (err) {
    // `maybeSelect`'s hang: a rejection here would leave the process sitting.
    await new Promise<void>((r) => {
      process.stdout.write(`selx: PROBE FAILED ${explain(err)}\n`, () => { r(); });
    });
    app.exit(2);
    return;
  }
  const page = await js<string>(`(() => {
    const rect = window.__tn3270SelectedRect();
    const notice = window.__tn3270Notice();
    const c = document.querySelector('#screen');
    const at = (r) => window.__tn3270CellCenter(r, 0);
    let amber = -1;
    if (c !== null && at(0) !== null && at(1) !== null) {
      let r = 0;
      while (at(r + 1) !== null) r += 1;
      const oiaTop = Math.round(at(r).y + (at(1).y - at(0).y) / 2);
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const [R, G, B] = ${JSON.stringify(NOTICE_BACKGROUND_RGB)};
      amber = 0;
      for (let i = Math.max(0, oiaTop) * c.width * 4; i < d.length; i += 4) {
        if (d[i] === R && d[i + 1] === G && d[i + 2] === B) amber += 1;
      }
    }
    return JSON.stringify({ rect, notice, amber });
  })()`);
  const { rect, notice, amber } = JSON.parse(page) as {
    rect: { top: number; left: number; bottom: number; right: number } | null;
    notice: string | null; amber: number;
  };
  const primary = linux ? JSON.stringify(await clipboard.selection.readText()) : '(none)';
  const text = await clipboard.readText();
  const snapshot = session.screen.snapshot();
  const row0 = resolve(snapshot, {}).slice(0, snapshot.cols).map((c) => c.text).join('').trimEnd();
  const mdt = snapshot.fields.filter((f) => f.modified).map((f) => f.attrAddr);
  const rectText = rect === null ? 'none' : `${rect.top},${rect.left},${rect.bottom},${rect.right}`;
  process.stdout.write(`selx: events=${events.length === 0 ? 'none' : events.join(',')}\n`);
  process.stdout.write(`selx: rect=${rectText} clipboard=${JSON.stringify(text)} primary=${primary} `
    + `row0=${JSON.stringify(row0)} mdt=${JSON.stringify(mdt)} `
    + `notice=${notice === null ? 'none' : JSON.stringify(notice)} amber=${amber}\n`);
}

/**
 * A SIXTH TEST SEAM: `TN3270_GUI_TRANSFER='localFile=/tmp/f,hostFile=A.B,submit'` drives the transfer
 * window, and reports what it did.
 *
 * ## WHAT IT COVERS THAT NOTHING ELSE CAN
 *
 * A second `BrowserWindow`, its own preload bridge, `transfer.html`'s IMPORT MAP, every line of
 * `transferBoot.ts`, and the `transfer:submit` hop into the controller. None of that is reachable
 * from vitest: `transferBoot.ts` needs a `document` and there is none under `environment: 'node'`,
 * this file cannot be imported at all, and no fake DOM can fail to resolve a module specifier.
 * `transferUi.ts`'s docstring names this seam's harness as the only thing that can see a
 * blank-window-with-no-error -- which this branch shipped once already, as a TDZ read in
 * `transferBoot.ts`.
 *
 * ## STEPS, NOT COORDINATES, AND THE ECHO IS THE MODEL'S OWN VALUE
 *
 * Each step names a FIELD BY ID and goes through `window.__tn3270SetField`, which calls the same
 * `ui.type` a keystroke does. The line printed back carries `ui.values()[id]` rather than the
 * string this function handed over, so a value the MODEL REFUSED cannot be reported as set -- a
 * non-digit into `Lrecl`, a cycle field, an id that is not in the table. A seam that echoed its own
 * input would pass while the form ignored it.
 *
 * ## EVERY LINE HERE IS GATED, AND THAT IS A PRIVACY RULE RATHER THAN TIDINESS
 *
 * A `localFile=` line carries a PATH, in a window opened in front of a live logged-on session. The
 * same argument gates the action log (see `logActions`) and keeps goldens away from live logons.
 *
 * THE GATE IS THE EARLY RETURN BELOW AND NOTHING ELSE -- one `if` ahead of every write, rather than
 * a condition on each. That is deliberate: a per-line gate is a thing each new line has to
 * remember, and the one that forgets is the one that prints a path. A whole FUNCTION that is not
 * entered is structural. `transferSeam.test.ts` pins it by reading this file as text, since nothing
 * can import it.
 *
 * NOT GATED ON REPLAY MODE, unlike `logActions`, and the asymmetry is reasoned. That gate exists
 * because `TN3270_GUI_KEYS` is used against live hosts and `keys.ts` builds a `type` action
 * carrying typed text for every printable keypress -- so the seam variable alone says nothing about
 * what is on screen. This seam has no such life: it is set by a harness, the paths it prints are
 * the harness's own, and requiring replay would make it unable to ever drive a real transfer by
 * hand -- which is the thing a human would most want it for.
 */
async function driveTransferWindow(
  tw: BrowserWindow, win: BrowserWindow, session: Session,
): Promise<void> {
  if (SEAM.transfer === '') return;
  /**
   * THE WHOLE BODY STAYS IN THIS FUNCTION, deliberately, and an earlier attempt at the
   * `transferScenarioRunning` flag split it into a wrapper plus a `runTransferScenario`. **Five
   * tests in `transferSeam.test.ts` reddened**, and they were right to: they read THIS function's
   * body as text to prove the privacy gate is its first statement and that every
   * `transfer window:` line lives inside it. A wrapper moved every one of those lines outside the
   * function the test inspects, so the gate it checks would have been guarding an empty shell while
   * the printing happened elsewhere. The guard test did its job; the flag is set inline instead.
   */
  transferScenarioRunning = true;
  try {
    await driveSteps(tw, win, session);
  } finally {
    // CLEARED IN A `finally`, so a scenario that throws cannot leave the process unquittable --
    // which would turn one failure mode into a worse one.
    transferScenarioRunning = false;
  }
  /**
   * THE RUN HAS TO END ITSELF, and `quitIfKeysOnly` will not do it: it returns early unless the
   * keys or clicks seam is set, so a transfer-only run reaches the end of `app.whenReady()`'s
   * callback with two windows open and SITS THERE until something kills it. Measured before this
   * line existed: the harness burned its full 120-second timeout, which is the stall-rather-than-
   * fail shape this file keeps writing comments about.
   *
   * NOT FOLDED INTO `quitIfKeysOnly`, and THAT FUNCTION NOW WAITS FOR THIS ONE. It is reached
   * from three places on the main window's paths, all AFTER `maybeCapture`, while this seam runs
   * inside `openTransferWindow` -- from the `action` handler and from Ctrl-T. This paragraph used
   * to warn that folding the two would let whichever arrived first quit "with the scenario still
   * running". **That race was real and it fired from the OTHER side:** `quitIfKeysOnly` arrived
   * first and killed a live transfer against VM/CMS mid-flight, so no run could ever print a
   * `done ->` line. Hence `transferScenarioRunning`, which that function spins on.
   *
   * THE DRAIN IS NOT OPTIONAL, and `quitIfKeysOnly` has the measurement: writing to a PIPE is
   * asynchronous, and with no drain output stops at one 64000-byte buffer with the last line GONE,
   * three runs out of three. Everything `driveSteps` prints is what the harness scores, and the
   * `submit ->` line is the LAST of them.
   *
   * A SHOT RUN IS LEFT ALONE, so the two seams compose rather than racing: `maybeCapture` quits
   * when it has its picture, and quitting here first would leave a zero-byte PNG. That is also what
   * makes the privacy check in the AS BUILT notes runnable -- a `TN3270_GUI_SHOT` run with this
   * variable unset prints nothing and exits on its own.
   */
  if (SEAM.shot !== '') return;
  await new Promise<void>((r) => { process.stdout.write('', () => { r(); }); });
  app.quit();
}

/**
 * Every step of the scenario, and every line it prints.
 *
 * REACHED ONLY FROM `driveTransferWindow`, i.e. only behind that function's seam gate -- which is
 * what keeps the privacy property structural: this function has no gate of its own because it has
 * exactly one caller that does. `transferSeam.test.ts` pins both halves.
 */
async function driveSteps(
  tw: BrowserWindow, win: BrowserWindow, session: Session,
): Promise<void> {
  process.stdout.write('transfer window: opened\n');
  /**
   * THE FIELD COUNT FIRST, BEFORE ANY STEP RUNS.
   *
   * This is the blank-window check, and it describes the form AS FIRST DRAWN, which is what "did it
   * render" means. The plan for this seam printed it LAST, after the submit, where the number
   * describes whatever the submit left behind and a reader has to know which -- and where a
   * scenario that crashed mid-way would print no count at all, losing the one line that says the
   * window is not blank.
   */
  const rows = await tw.webContents.executeJavaScript(
    'document.querySelectorAll("#fields .row").length',
  ) as number;
  process.stdout.write(`transfer window: fields=${rows}\n`);

  for (const step of SEAM.transfer.split(',')) {
    /**
     * SPLIT ON THE FIRST `=` ONLY, KEEPING THE REMAINDER -- and `split('=', 2)` DOES NOT DO THAT.
     *
     * The plan for this seam used it. JavaScript's second argument is a LIMIT ON THE OUTPUT, not
     * Python's maxsplit: `'path=/tmp/a=b'.split('=', 2)` is `['path', '/tmp/a']`, silently
     * discarding `=b`. Verified under node. So a Windows path, or any value containing `=`, would
     * have been TRUNCATED and the field set to a prefix -- and the echoed line would have agreed
     * with the truncation, because it reports what the model holds. `indexOf` plus `slice` keeps
     * the remainder whole.
     */
    const at = step.indexOf('=');
    const name = at < 0 ? step : step.slice(0, at);
    const value = at < 0 ? undefined : step.slice(at + 1);

    if (name === 'submit') {
      const r = await tw.webContents.executeJavaScript('window.__tn3270Submit()') as
        { ok: boolean; status: string };
      // THE FORM'S OWN STATUS LINE, which is what a user would see and what distinguishes a
      // validator complaint from `not in 3270 mode` from 'the transfer window is not open'. `ok`
      // alone is satisfied by all three, i.e. by the form never having been filled in.
      process.stdout.write(`transfer window: submit -> ok=${r.ok} status=${r.status}\n`);
      continue;
    }
    /**
     * `done` WAITS FOR A RUNNING TRANSFER TO END, and without it no scenario could ever see one.
     *
     * MEASURED against VM/CMS: `submit` returns as soon as the submit was ACCEPTED, so the seam
     * printed `ok=true status=transferring` and then the quit below tore the process down MID
     * TRANSFER. The send had genuinely started -- that was the first transfer this window ever
     * drove against a real host -- and the harness killed it. **Replay mode could not have found
     * this**, because there a submit is always refused and there is nothing to wait for; that is
     * the same blind spot that let the synchronous-completion bug through.
     *
     * Optional rather than implied by `submit`, because a scenario that WANTS to leave a transfer
     * running is the one that tests the close guard -- and that is the whole of roadmap item 3.
     */
    if (name === 'done') {
      const budget = value === undefined ? 120000 : Number(value);
      const r = await tw.webContents.executeJavaScript(
        `window.__tn3270AwaitDone(${JSON.stringify(budget)})`,
      ) as { running: boolean; status: string; timedOut: boolean };
      process.stdout.write(
        `transfer window: done -> running=${r.running} timedOut=${r.timedOut} status=${r.status}\n`,
      );
      continue;
    }
    /**
     * `host:CMD|AWAIT` TYPES A COMMAND INTO THE SESSION, after the transfers, and it exists for
     * ONE job: **logging off without stranding the account.**
     *
     * ## WHY NOTHING ELSE COULD DO IT
     *
     * `maybeSendKeys` runs to COMPLETION before the transfer window opens, so a `LOGOFF` at the end
     * of the keys list executes before the transfer has started. A separate logoff PROCESS does not
     * work either, because it has no session: it must log on first, and **a held TSO userid is
     * REFUSED** (`IKJ56425I ... IN USE`), so the one case that needs recovering is the one case it
     * cannot reach. Three TK5 userids were stranded exactly this way in 2026-08, and the only
     * recovery is `/c u=<userid>` at the MVS operator console -- Hercules' controlling terminal,
     * which an agent cannot read or type into.
     *
     * So this types into the ALREADY LOGGED-ON session, at the prompt the transfers left it at.
     *
     * ## IT WAITS ON HOST TEXT, LIKE EVERY OTHER STEP HERE
     *
     * `host:logoff|LOGGED OFF` types `logoff`, sends Enter, and waits for `LOGGED OFF` (alternatives
     * with `|` as `wait:` takes them). A logoff that did not take must be VISIBLE, because the cost
     * of missing it is a stranded userid and a manual console step.
     */
    /**
     * SPLIT ON `:` AND NOT `=`, which is why this arm comes BEFORE the `value === undefined` guard
     * and tests `step` rather than `name`. The step parser above splits on the first `=`, so
     * `host:logoff|LOGGED OFF` arrives with `name` holding the whole thing and `value` undefined --
     * measured, it printed `UNKNOWN STEP host:test`. A `:` separator is also what keeps a command
     * containing `=` expressible, which a host command may well be.
     *
     * AND IT CANNOT COLLIDE WITH THE `host` FIELD, whose steps are `host=vm`: one uses `=`, this
     * one `:`, and the field arm below never sees a step starting `host:`.
     */
    /**
     * `drain:TEXT` PRESSES ENTER UNTIL `TEXT` IS GONE FROM THE SCREEN.
     *
     * **`drain:TEXT>TARGET` presses until `TARGET` ARRIVES instead, and that is the form a slow host
     * needs** -- an absent `TEXT` cannot be told apart from a `TEXT` that has not been painted yet,
     * which is what broke every TSO run on 2026-10-02. The implementation below carries the
     * measurement; the short version is that the stopping rule must be the arrival of what you are
     * waiting for, not the absence of what you are dismissing.
     *
     * ## WHY A COUNT OF ENTERS CANNOT WORK, AND THIS COST A STRANDED USERID
     *
     * TSO shows an indeterminate number of more-output prompts after logon -- a welcome banner, then
     * a FORTUNE COOKIE, then the fortune's own `***`. `live-drive.py` has a `DRAIN***` step for
     * exactly this and says why in as many words: *"A fixed settle then one Enter was not enough:
     * the count is not fixed ... and a settle can fire the Enter before the next screen has even
     * arrived."*
     *
     * The GUI harness guessed two Enters, which was not enough: the run timed out waiting for the
     * ISPF panel, died before the transfer window opened, and so never reached its own logoff --
     * **stranding HERC01 with `IKJ56425I LOGON REJECTED, USERID HERC01 IN USE`, recoverable only
     * from the MVS operator console.** A loop that asks the screen is the only form that does not
     * depend on counting.
     *
     * Bounded, because an unbounded loop against a host that never clears the prompt is a hang.
     */
    /**
     * `wait:TEXT` HERE TOO, with the same meaning and the same implementation as in the keys seam.
     *
     * The scenario needs it because the steps that follow type into the SESSION (`host:`, `drain:`),
     * and those must not run before the host is ready -- the same rule that made `wait:` necessary
     * for the keys list. Measured: without it, `host x` typed while the OIA still showed `X Wait`
     * and the ISPF panel had not arrived.
     *
     * A TIMEOUT HERE DOES NOT END THE PROCESS, unlike the keys seam's, and the asymmetry is
     * deliberate: by this point a transfer may be mid-flight and a `app.exit` would abandon it
     * rather than let the scenario's own logoff step run. It REPORTS and continues, and the
     * subsequent steps report their own failures -- which is how the stranded-userid diagnosis
     * stayed legible.
     */
    /**
     * `sample:MS` WATCHES THE STATUS LINE CLIMB, which is the whole of the progress item.
     *
     * Prints each DISTINCT line seen, so the harness can assert the byte counts are monotonic and
     * that the last one is the whole file. A single reading cannot show a count climbing, and the
     * runbook names what that misses: *"a progress report that silently stops is the failure this
     * window would hide best"*.
     *
     * **249 BYTES CANNOT EXERCISE THIS** -- it completes in one frame, so there is exactly one line
     * to see. `cancel-transfer.py` measured the sizing for the TUI's equivalent: CUT runs ~15 ms a
     * frame against local Hercules and the codec expands random data 1.727x, so 200 KB is ~185
     * frames and ~2.8 s per direction.
     */
    if (step.startsWith('sample:')) {
      const budget = Number(step.slice('sample:'.length));
      const seen = await tw.webContents.executeJavaScript(
        `window.__tn3270SampleStatus(${JSON.stringify(budget)}, 100)`,
      ) as string[];
      for (const line of seen) process.stdout.write(`transfer window: status ${line}\n`);
      process.stdout.write(`transfer window: sampled ${seen.length} distinct status line(s)\n`);
      continue;
    }
    /**
     * `toggle:ID` FOCUSES AND CLICKS A TOGGLE FIELD'S REAL CHECKBOX, and prints what it drew.
     *
     * Through the checkbox and not `__tn3270CycleField`, for `__tn3270ClickToggle`'s reasons: the
     * point is that the control IS a checkbox, that its listener reaches the model, and that the
     * redraw of a FOCUSED checkbox does not throw. `kind`, the box before and after, focus and the
     * model's value are all printed, so the harness can check each rather than trust one.
     */
    if (step.startsWith('toggle:')) {
      const id = step.slice('toggle:'.length);
      const r = await tw.webContents.executeJavaScript(
        `window.__tn3270ClickToggle(${JSON.stringify(id)})`,
      ) as { kind: string; before: boolean | null; after: boolean | null; focused: boolean; value: string };
      process.stdout.write(
        `transfer window: toggle ${id} kind=${r.kind} checked=${r.before} -> checked=${r.after} `
          + `focused=${r.focused} value=${JSON.stringify(r.value)}\n`,
      );
      continue;
    }
    /**
     * `cancel` CLICKS THE REAL BUTTON, mid-flight, and says what it interrupted.
     *
     * Through the button and not through `requestCancel()`, because the button IS the operator's
     * only route out of a running transfer -- the window refuses to close -- so a test that bypassed
     * it would pass while the control was disabled or wired to nothing.
     *
     * `enabled` is reported separately because `click()` on a disabled button is a SILENT no-op, and
     * `statusBefore` because that byte count is the evidence the transfer was genuinely under way.
     * `cancel-transfer.py`: *"A canceled 200KB transfer that reports 204800 bytes was not
     * canceled."*
     */
    if (step === 'cancel') {
      const r = await tw.webContents.executeJavaScript('window.__tn3270ClickCancel()') as
        { enabled: boolean; statusBefore: string };
      process.stdout.write(
        `transfer window: cancel -> enabled=${r.enabled} at ${r.statusBefore}\n`,
      );
      continue;
    }
    /**
     * `close` ASKS THE WINDOW TO CLOSE AND REPORTS WHETHER IT SURVIVED.
     *
     * Survival is the close guard's whole observable: `tw.on('close')` calls `preventDefault` while
     * `shouldPreventClose()` is true, so a window still alive afterwards is the guard working and a
     * destroyed one is a transfer abandoned mid-frame.
     *
     * **THIS DRIVES ONLY THE WINDOW'S OWN `close`.** The other paths that end this window are
     * caught elsewhere and by different mechanisms -- closing the TERMINAL window never fires this
     * event at all (measured: a parent's destruction fires only `closed`), and Cmd-Q goes through
     * `before-quit`. Both of those END THE PROCESS, so neither can be observed from inside a
     * scenario that has to report afterwards; they stay by-hand items rather than being
     * half-claimed here.
     */
    if (step === 'close') {
      tw.close();
      await new Promise((r) => { setTimeout(r, 700); });
      const alive = !tw.isDestroyed();
      process.stdout.write(`transfer window: close -> survived=${alive}\n`);
      continue;
    }
    if (step.startsWith(WAIT_PREFIX)) {
      const hit = await waitForScreen(session, step.slice(WAIT_PREFIX.length));
      if (hit === undefined) {
        /**
         * SAY WHAT WAS ON SCREEN INSTEAD, because a timeout that does not is nearly undiagnosable
         * here -- and that cost a whole misdirected diagnosis.
         *
         * A timeout on this path REPORTS AND CONTINUES (deliberately, see above), so every later
         * step runs against whatever screen the host is actually showing. On TSO 2026-10-02 that
         * meant the ISPF wait expired, `drain:***` pressed two blind Enters into a panel that was
         * not the one it was written for, `host x` never reached `READY`, and `IND$FILE` was typed
         * somewhere it does not exist -- producing a transfer with ZERO DFT frames that was recorded
         * as "no DFT frames are arriving" at the protocol layer. The whole chain is visible in one
         * line of screen text and was invisible in three lines of `TIMED OUT`.
         *
         * ## IT REDACTS, AND THAT IS NOT PRECAUTIONARY -- THE FIRST RUN PRINTED A REAL PASSWORD
         *
         * My first version of this printed the leading 200 characters on the reasoning that a
         * scenario step runs after the logon, so the screen could only be a host panel. **MEASURED
         * 2026-10-02, and it was wrong: the screen at the timeout was TSO's logon panel with
         * `ENTER CURRENT PASSWORD FOR HERC01- <password>` on it** -- the password ECHOED IN PLAIN TEXT,
         * because that is exactly the failure being diagnosed (the wait expired while the logon was
         * still in progress). The one state a timeout here is most likely to catch is the state the
         * assumption ruled out.
         *
         * So the text after TSO's own prompt is replaced. Matched on the HOST'S WORDING rather than
         * on a field attribute, because the panel echoes it as ordinary text: there is no
         * `hidden` cell to honor here, which is what makes a structural fix unavailable.
         * `docs/live-testing.md` already warns the /tmp log may carry a password; this keeps the one
         * line that is MEANT to be read from being the thing that puts it there.
         */
        const seen = screenNeedleText(resolve(session.screen.snapshot(), {}))
          .replace(/(ENTER CURRENT PASSWORD FOR \S+)[^!+]*/i, '$1 <redacted> ');
        process.stdout.write(
          `transfer window: wait TIMED OUT for ${JSON.stringify(step.slice(WAIT_PREFIX.length))}`
          + ` -- screen was ${JSON.stringify(seen.slice(0, SCREEN_DUMP_CHARS))}\n`,
        );
      } else {
        process.stdout.write(`transfer window: saw ${JSON.stringify(hit)}\n`);
      }
      continue;
    }
    if (step.startsWith('drain:')) {
      /**
       * `drain:PROMPT` or `drain:PROMPT>TARGET` -- press Enter until the host gets somewhere.
       *
       * ## WHY `>TARGET` EXISTS, AND IT IS A MEASURED FIX RATHER THAN A GENERALIZATION
       *
       * The one-needle form stops when `PROMPT` is ABSENT, and that is the wrong stopping rule
       * whenever the host has not caught up yet: an absent prompt is indistinguishable from a prompt
       * that has not arrived. **Measured on TK5 2026-10-02, three runs, at both payload sizes:** the
       * screen after the TSO password was the PASSWORD PANEL with `LOGON IN PROGRESS` appended and a
       * box border -- **no `***` anywhere on it** -- so `drain:***` broke on its first poll
       * (`drained "***" after 0 Enter(s)`), pressed nothing, and the welcome banner it should have
       * dismissed arrived afterwards with nobody left to press past it. Every later step then ran
       * against the logon: `host x` never reached `READY` and `IND$FILE` was typed at a screen with
       * no such command, producing a transfer with ZERO DFT frames that was recorded as a
       * protocol-layer fault and blamed on the 200 KB size. It was neither.
       *
       * With `>TARGET` the stopping rule becomes the ARRIVAL of what the scenario is waiting for,
       * which is the question actually being asked. `PROMPT` keeps its job -- it is what makes a
       * press WORTHWHILE -- but a screen showing neither now means "wait longer", not "done".
       * `live-drive.py` gets this right by accident of shape: its `DRAIN***` settles 3s per check and
       * loops 8 times, so it is still pressing when the banner shows up.
       *
       * The one-needle spelling is kept working and unchanged, because `drain:` is a seam other
       * scenarios may use and silently redefining it would break them: with no `>`, `TARGET` is empty
       * and the old absence rule applies exactly as before.
       */
      const spec = step.slice('drain:'.length);
      const gt = spec.indexOf('>');
      const needle = gt < 0 ? spec : spec.slice(0, gt);
      const target = gt < 0 ? '' : spec.slice(gt + 1);
      // SPLIT AND EMPTIES DROPPED, exactly as `waitForScreen` does it: an empty alternative would
      // match every screen including a blank one, which is the vacuous-wait failure this whole seam
      // is built to avoid.
      const targetNeedles = target.split('|')
        .map((n) => n.replace(/\s+/g, ' ').trim()).filter((n) => n !== '');
      win.show();
      win.focus();
      let pressed = 0;
      let arrived = false;
      for (let poll = 0; poll < 20; poll++) {
        await new Promise((r) => { setTimeout(r, 1500); });
        const seen = screenNeedleText(resolve(session.screen.snapshot(), {}));
        // THE TARGET WINS, and it is tested FIRST: once the panel is up, a further Enter would type
        // into it -- on ISPF that selects an option and navigates away from the panel the next step
        // needs. Checked before the prompt because a screen can carry both while repainting.
        //
        // **`|` ALTERNATIVES, as `wait:` takes them, and the first version's absence of them was a
        // REAL defect rather than a missing nicety.** With a bare substring target the live run
        // reported `NEVER REACHED "Primary Option"` while the very next step `saw "USERID"` -- the
        // panel HAD arrived, under one of the other names the scenario already lists for it
        // (`Primary Option|USERID|BROWSE`). A one-name target therefore drains to its full 20 polls
        // on a host that is finished, which is a 30-second stall and a log line that contradicts the
        // step after it. The needle and the target must be able to say the same thing.
        if (target !== '' && targetNeedles.some((n) => seen.includes(n))) { arrived = true; break; }
        if (seen.includes(needle)) {
          for (const t of ['keyDown', 'char', 'keyUp'] as const) {
            win.webContents.sendInputEvent({ type: t, keyCode: 'Enter' });
          }
          pressed++;
          continue;
        }
        // NEITHER ON SCREEN. With no target this is the ORIGINAL stopping rule and must stay one, or
        // every existing `drain:` spends 30s before continuing. With a target it means the host is
        // still working, which is the whole case this form exists for -- so keep polling.
        if (target === '') break;
      }
      process.stdout.write(
        `transfer window: drained ${JSON.stringify(needle)} after ${pressed} Enter(s)`
        + (target === '' ? '' : ` -- ${arrived ? 'reached' : 'NEVER REACHED'} ${JSON.stringify(target)}`)
        + '\n',
      );
      continue;
    }
    if (step.startsWith('host:')) {
      const spec = step.slice('host:'.length);
      const bar = spec.indexOf('|');
      const cmd = bar < 0 ? spec : spec.slice(0, bar);
      const expect = bar < 0 ? '' : spec.slice(bar + 1);
      // FOCUSED FIRST: the transfer window has the keyboard, and `sendInputEvent` goes to the
      // window it is called on -- but a background window's renderer may not be the one Chromium
      // routes to. Showing the main window is what makes the typing land on the session.
      win.show();
      win.focus();
      await new Promise((r) => { setTimeout(r, 400); });
      /**
       * CLEAR BEFORE TYPING, and this is not belt-and-braces -- it is the difference between a
       * command running and vanishing.
       *
       * VM's `MORE...` state silently EATS input, which this project has already recorded as what
       * once swallowed a LOGOFF and left an account logged on. An ABORTED TRANSFER lands there:
       * measured 2026-10-02, a canceled 200 KB send left the screen mid-page and `#cp logoff` typed
       * into it did nothing at all, so the run reported the host had not left transfer mode when in
       * fact the question had never been asked. The account stayed logged on and the next run met
       * the reconnect trap.
       *
       * Ctrl-C is the CLEAR AID here, not an interrupt -- which is the whole reason Ctrl-] is this
       * app's quit binding.
       */
      /**
       * **CLEAR ONLY WHERE IT IS NEEDED, AND THAT CONDITION IS WHY THE TSO STEPS TYPED INTO NOTHING.**
       *
       * Clear is an AID: it erases the screen and the HOST REPAINTS. On VM's `MORE...` that is the
       * whole point (the state eats input, and this step existed because `#cp logoff` typed into it
       * vanished). **On a panel that is already accepting input it is actively harmful** -- measured
       * on TK5 2026-10-03: ISPF's menu was up and unlocked, Clear wiped it, and the characters went
       * out while ISPF was still rebuilding its fields, so `Option ===>` came back EMPTY. The
       * contrast proves it: the FORM's own `IND$FILE` text lands in that same field reliably, and
       * `primeAndType` does it with purely LOCAL operations -- `home()`, `eraseEOF()`, `typeString()`
       * -- sending NO AID and so racing no repaint.
       *
       * So: skip the Clear when the keyboard is free and the screen already has an unprotected field
       * to type into, which is exactly the "already at a prompt" case. A locked or unformatted screen
       * still gets it, which keeps the VM `MORE...` behavior this step was built for.
       */
      const needsClear = session.oia.isInhibited() || !session.screen.isFormatted();
      if (needsClear) {
        for (const t of ['keyDown', 'char', 'keyUp'] as const) {
          win.webContents.sendInputEvent({ type: t, keyCode: 'c', modifiers: ['control'] });
        }
      }
      process.stdout.write(`transfer window: host ${cmd} clear=${needsClear}\n`);
      /**
       * **WAIT FOR THE KEYBOARD, NOT A FIXED 600ms -- AND THE FIXED WAIT IS WHY EVERY TSO `host:`
       * STEP SILENTLY TYPED NOTHING.**
       *
       * Clear is an AID: it erases the screen AND LOCKS THE KEYBOARD (`X Wait`) until the host
       * repaints. On VM's `MORE...` the answer is instant, which is why 600ms was never caught there.
       * **On TK5's ISPF it is not:** the host has to redraw a full 1900-character panel, and the
       * typing went out while the keyboard was still inhibited -- so `keyboardLock` swallowed every
       * character and the panel came back with `Option ===>` EMPTY. Measured 2026-10-02: the step
       * reported `TIMED OUT waiting for "READY"` with the keyboard showing `4 A` and `inhibited=false`
       * BY THE TIME IT GAVE UP, which is the signature of a lock that has since cleared -- the state
       * at the moment of typing is the one that mattered and the one nothing recorded.
       *
       * This is the same fixed-delay-versus-condition mistake `live-drive.py` names
       * (*"a settle can fire the Enter before the next screen has even arrived"*) and that `drain:`
       * was just fixed for. A deadline rather than an unbounded wait, because a host that never
       * unlocks must still reach the report instead of hanging the scenario.
       */
      const unlockBy = Date.now() + 20_000;
      while (session.oia.isInhibited() && Date.now() < unlockBy) {
        await new Promise((r) => { setTimeout(r, 200); });
      }
      // A beat after the unlock: the keyboard frees on the host's write, and the FIELDS land with
      // that same write -- typing into the very first tick has no margin for the repaint's own
      // ordering, and this step is typing into a field the panel must already have drawn.
      await new Promise((r) => { setTimeout(r, 400); });
      for (const ch of [...cmd, '\r']) {
        const keyCode = ch === '\r' ? 'Enter' : ch === ' ' ? 'Space' : ch;
        /**
         * **UPPERCASE NEEDS `Shift` AND THE `char` EVENT KEPT -- BOTH, AND THAT PAIR IS THE WHOLE FIX.**
         *
         * `sendInputEvent` FOLDS CASE, so a bare `keyCode: 'X'` arrives as `x`. **PROVED OFFLINE, no
         * host and no userid**, by replaying a trace with the action log on: `host:X` printed
         * `action: {"kind":"type","text":"x"}`. Nothing was lost -- every character arrived -- they
         * simply arrived LOWERCASE, which is invisible against any host whose fields fold (VM/CP
         * does) and fatal against one whose do not (TSO's ISPF `Option ===>`, measured, came back
         * empty because `x` is not its `X EXIT`).
         *
         * **MY FIRST ATTEMPT AT THIS FAILED FOR A DIFFERENT REASON AND THAT IS WHY IT IS SPELLED OUT.**
         * It added `modifiers: ['shift']` AND suppressed the `char` event, copying `sendKeys`'s rule
         * that a real Ctrl-/Alt-held keystroke produces no `char`. Live result: the field came back
         * EMPTY with no host complaint at all, i.e. delivery stopped entirely -- strictly worse than
         * the folding it was meant to fix, so it was reverted. **Shift is NOT like Ctrl/Alt here: a
         * real Shift-held letter DOES produce a `char` event**, which is exactly how a keyboard types
         * a capital. Sending the modifier while withholding the `char` simulates a keyboard that
         * cannot.
         *
         * So: modifier for the keyDown/keyUp, and the `char` kept unconditionally. Verified offline
         * the same way the fold was found -- `host:X` must print `text":"X"`.
         */
        const shifted = /^[A-Z]$/.test(ch);
        const chord = { keyCode, ...(shifted ? { modifiers: ['shift' as const] } : {}) };
        win.webContents.sendInputEvent({ type: 'keyDown', ...chord });
        // THE `char` CARRIES THE CHARACTER and is sent for every key, shifted or not. Withholding it
        // on a shifted letter is what broke delivery outright; see above.
        win.webContents.sendInputEvent({ type: 'char', ...chord });
        win.webContents.sendInputEvent({ type: 'keyUp', ...chord });
        await new Promise((r) => { setTimeout(r, 90); });
      }
      if (expect === '') { process.stdout.write(`transfer window: host ${cmd} (no wait)\n`); continue; }
      const hit = await waitForScreen(session, expect);
      if (hit === undefined) {
        // THE SCREEN HERE TOO, for the reason the `wait:` arm gives: this step also reports and
        // continues, so a `host:` that went nowhere leaves every later step typing into the wrong
        // panel -- and a bare `TIMED OUT waiting for "READY"` cannot say whether the command was
        // refused, swallowed, or typed into a screen that has no such command. REDACTED identically;
        // a `host:` step runs after the logon, but that was exactly the assumption that printed a
        // live password from the `wait:` arm, so the same guard applies rather than being re-argued.
        const seen = screenNeedleText(resolve(session.screen.snapshot(), {}))
          .replace(/(ENTER CURRENT PASSWORD FOR \S+)[^!+]*/i, '$1 <redacted> ');
        // **AND THE OIA, because the screen alone cannot say whether the command was even ACCEPTED.**
        // This step types BLIND -- it checks no keyboard state -- and `drain:`'s own comment records
        // the failure once already ("`host x` typed while the OIA still showed `X Wait`"). A panel
        // that looks untouched is produced equally by a command the host ignored and by a keystroke
        // the KEYBOARD refused, and those want opposite fixes: the first is the wrong command, the
        // second is the wrong moment. The OIA is the only thing that tells them apart.
        process.stdout.write(
          `transfer window: host ${cmd} -> TIMED OUT waiting for ${JSON.stringify(expect)}`
          + ` -- OIA ${JSON.stringify(session.oia.toText())}`
          + ` inhibited=${session.oia.isInhibited()}`
          + ` -- screen was ${JSON.stringify(seen.slice(0, SCREEN_DUMP_CHARS))}\n`,
        );
      } else {
        process.stdout.write(`transfer window: host ${cmd} -> saw ${JSON.stringify(hit)}\n`);
      }
      continue;
    }
    if (value === undefined) {
      // REPORTED, not ignored, for the reason `SEAM.transfer`'s docstring gives.
      process.stdout.write(`transfer window: UNKNOWN STEP ${step}\n`);
      continue;
    }
    /**
     * THE FIELD ID IS NOT VALIDATED HERE, and that is the renderer's job rather than an omission.
     * The hooks return what the model holds afterwards, so an id outside `TransferFieldId` comes
     * back as the empty string and the echo below says so -- a line reading `localFil=` is a
     * visible failure, where a list of legal ids in this file would be a second copy of
     * `TRANSFER_FIELDS` that could agree with itself while the form disagreed.
     *
     * ## WHICH HOOK IS CHOSEN BY THE MODEL, NOT BY A LIST KEPT HERE
     *
     * A CYCLE FIELD CANNOT BE SET AS TEXT, and this seam shipped not knowing it: `setFieldText` is
     * a documented no-op on `kind === 'cycle'`, so `direction=send,host=vm` echoed
     * `direction=receive,host=tso`. The echo was honest and the scenario was still wrong -- a
     * RECEIVE sent to a TSO host while the harness believed it had set both. Found by running it
     * against a real host, which is the only thing that could have found it.
     *
     * So the kind is asked of `TRANSFER_FIELDS` -- the model's own table, already in the renderer
     * -- rather than listed here. A second list is exactly the drift that produced the bug: it
     * would agree with itself while the form disagreed, and a field changing kind would break the
     * seam silently.
     */
    const kind = await tw.webContents.executeJavaScript(
      `window.__tn3270FieldKind(${JSON.stringify(name)})`,
    ) as string;
    // A TOGGLE IS A TWO-VALUE CYCLE to the model, so it is set the same way (`toggle:` above is the
    // step that clicks its checkbox instead).
    const hook = kind === 'cycle' || kind === 'toggle' ? '__tn3270CycleField' : '__tn3270SetField';
    const held = await tw.webContents.executeJavaScript(
      `window.${hook}(${JSON.stringify(name)}, ${JSON.stringify(value)})`,
    ) as string;
    /**
     * THE ECHO IS CHECKED, not merely printed, and only here -- a text field legitimately holds
     * what it was given, so a mismatch is a REFUSAL (a non-digit into `Lrecl`) and worth seeing;
     * for a cycle field a mismatch means the value is not one the field offers, which a scenario
     * cannot recover from and should not proceed past. Printed either way so the log shows what
     * the form really holds.
     */
    process.stdout.write(`transfer window: ${name}=${held}\n`);
    if (held !== value) {
      process.stdout.write(
        `transfer window: REFUSED ${name}: asked ${JSON.stringify(value)}, holds ${JSON.stringify(held)}\n`,
      );
    }
  }

}

/**
 * A keys-only run has to quit itself.
 *
 * `maybeCapture` quits when it has taken its picture, but a chord run takes none -- and
 * without this the process hangs, which reads as a broken client rather than a missing exit.
 *
 * A CLICKS-ONLY RUN IS THE SAME RUN, hence the second half of the condition rather than a second
 * quit path: it also produces only stdout, and `clicks.mjs` reads that stdout with a 120s timeout,
 * so a client that did not quit would burn the timeout and arrive as `error`/SIGTERM -- diagnosable,
 * but as "the client never ran to completion" rather than as the missing exit it is. The NAME still
 * says keys because `keys.mjs` and the docs cite it, and a rename would invalidate those citations
 * for no gain; read it as "an input-seam-only run".
 *
 * ## THE DRAIN, AND WHY THERE IS NO SLEEP BESIDE IT
 *
 * MEASURED 2026-09-15, because a fixed sleep here would have been exactly the kind of
 * unjustified number this file otherwise refuses. Writing ~5MB to a PIPE and exiting:
 *
 *  - with no drain at all, output stops at 64000 bytes -- one pipe buffer -- and the last
 *    line is GONE, three runs out of three. So the hazard is real, not folklore.
 *  - with `write('', cb)` and exit from the callback, all 5000005 bytes arrive, three out of
 *    three. An EMPTY chunk still queues behind the pending ones, which is the property being
 *    relied on here.
 *
 * A 200ms sleep after that callback was also tried and removed: the full chord sequence ran
 * 20 times with the callback alone and all 20 kept every `action:` line and the trailing
 * `keys:` line. The callback is the mechanism; the sleep only made it look like one.
 *
 * The seam's own output is a few hundred bytes and would fit the buffer regardless -- the
 * drain earns its place for the run that adds a longer chord list or a slower reader.
 */
async function quitIfKeysOnly(): Promise<void> {
  // `select` COUNTS AS A DRIVEN RUN TOO. Without it a selection-only invocation drives the drag,
  // prints its line and then SITS until the harness's 90s timeout -- which reads as a hung client
  // rather than as a seam nobody taught to quit.
  // `click` too, for `select`'s reason.
  // `middle` too, for the same reason. And `selx`.
  if ((SEAM.keys === '' && SEAM.clicks === '' && SEAM.selx === '' && SEAM.middle === '' && SEAM.click === '' && SEAM.select === '')
    || SEAM.shot !== '') return;
  /**
   * A TRANSFER SCENARIO STILL RUNNING OUTRANKS THIS QUIT, and the measurement is at
   * `transferScenarioRunning`: a `Ctrl+t` in the keys list makes `driveTransferWindow` run inside
   * `maybeSendKeys`, so without this the quit arrived while a REAL TRANSFER was mid-flight and the
   * `done ->` line never printed. `driveTransferWindow` does its own quit when it finishes, which
   * is why waiting here is enough and no second quit is needed.
   */
  while (transferScenarioRunning || runningDialogDriving) await new Promise((r) => { setTimeout(r, 200); });
  await new Promise<void>((resolve) => { process.stdout.write('', () => { resolve(); }); });
  app.quit();
}

/**
 * A TEST SEAM, not a feature: `TN3270_GUI_SHOT=<path>` captures the window and exits.
 *
 * `capturePage()` is a main-process API, so a screenshot harness cannot reach it from
 * outside -- something in here has to take the picture. This is the same instinct as
 * `app.ts` injecting its streams rather than reaching for `process`: the alternative is a
 * renderer nothing can check without a human looking at it.
 *
 * `TN3270_GUI_SHOT_MS` is how long to let the host finish painting first. It defaults
 * generously because a missed frame produces a blank golden, which looks like a rendering
 * bug rather than a timing one. It runs AFTER `maybeSendKeys`, so a run with both seams set
 * still gets its full settle before the capture -- and the keys are in the picture.
 * `maybeSendKeys` ALSO applies this value as a floor on its own wait, so making the keys seam
 * independent did not shorten the settle a screenshot run used to get; the reasoning is
 * there rather than here, next to the `Math.max` that does it.
 *
 * `failExitCode`, WHEN GIVEN, MEANS THIS CAPTURE IS A STARTUP FAILURE'S, not a normal run's:
 * every `fail(...)` call site on the startup path (argv, session, atlas) passes one after
 * painting the error, so a harness running under the shot seam sees the failure as a FAST
 * non-zero exit with the error visible in the PNG, rather than the window sitting open for a
 * real user -- which is correct there -- until the harness's own ~120s timeout expires and
 * reports "no capture produced" with no clue why. `app.exit(code)` is used instead of this
 * function's normal `app.quit()` for exactly that reason: `quit()` is graceful and exits 0,
 * which would make a harness that only checks the exit code call a painted-error golden a
 * pass. Never set outside the startup failure paths, so the ordinary success exit (0, via
 * `quit()`) is completely unchanged.
 */
async function maybeCapture(win: BrowserWindow, failExitCode?: number): Promise<void> {
  const path = SEAM.shot;
  if (path === '') return;
  await new Promise((r) => setTimeout(r, SEAM.shotMs));
  const image = await win.webContents.capturePage();
  // The file being written, for the error line if a write throws -- the PNG or its hash.
  let writing = path;
  try {
    writeFileSync(writing, image.toPNG());

    /**
     * The hash is of the RAW BITMAP, not of the PNG.
     *
     * Rendering is deterministic -- bitmap glyphs at integer scale with smoothing off have no
     * hinting and no subpixel antialiasing -- but the PNG ENCODER is not part of that promise
     * and can change between Electron versions. Hashing `toBitmap()` compares what was drawn;
     * hashing the file would compare what was drawn AND how it was compressed, and a goldens
     * suite that breaks on an Electron upgrade teaches people to run --update without looking.
     *
     * The PNG is still written, for a human to look at when a hash does differ.
     */
    writing = `${path}.sha256`;
    writeFileSync(writing, createHash('sha256').update(image.toBitmap()).digest('hex'));
  } catch (err) {
    // CAUGHT, for the reason at `exitOnSeamFileError`: a throw here is an unhandled rejection with
    // the terminal window still open, and the run hangs instead of failing. MEASURED: a shot path
    // in a missing directory sat until the harness killed it.
    await exitOnSeamFileError('shot', 'write', writing, err);
    return;
  }
  const { width, height } = image.getSize();
  process.stdout.write(`shot: ${path} ${width}x${height}\n`);
  if (failExitCode !== undefined) {
    app.exit(failExitCode);
    return;
  }
  app.quit();
}

/**
 * Ctrl-] quits from EVERY window this app opens (the terminal, the Connect dialog, the keypad,
 * keyboard and transfer windows) and from no other application's. See `quitChord.ts` for why this
 * replaced a system-wide `globalShortcut`. `browser-window-created` fires for each BrowserWindow,
 * so a window added later cannot be left out. preventDefault keeps the terminal's renderer from
 * also sending its `quit` action; both would only call app.quit(), and once is enough.
 */
app.on('browser-window-created', (_e, created) => {
  created.webContents.on('before-input-event', quitOnChord(() => { app.quit(); }));
});

app.on('window-all-closed', () => { app.quit(); });
