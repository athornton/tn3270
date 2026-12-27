import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Guards the SELECTION harness's invocation, which `npm test` cannot run.
 *
 * Same reasoning as `clicks-harness-flags.test.ts`, `keys-harness-flags.test.ts` and
 * `shot-flags.test.ts`: a harness outside the fast gate is exempt from every change until somebody
 * remembers it, and `pty-smoke.py` sat at 1 of 12 for two days proving it. This reads the files as
 * TEXT and pins the things whose absence would disable the run SILENTLY.
 *
 * Silence is the specific hazard here, and more so than for the click harness: `select.mjs` is the
 * ONLY cover anywhere for the selection gesture. Measured -- comment out the `mousedown` selection
 * branch and `npm run build`, `npm run typecheck` and all 2302 unit tests stay green while every
 * selection case fails.
 */
const guiDir = dirname(dirname(fileURLToPath(import.meta.url)));
const select = readFileSync(join(guiDir, 'scripts', 'select.mjs'), 'utf8');
const main = readFileSync(join(guiDir, 'src', 'main.ts'), 'utf8');

describe('the selection harness', () => {
  it('runs guiMain() and prints which entry it tested, and refuses a stale dist/ or app/', () => {
    // Without the print, a run against the bundle and a run against dist would look identical
    // in the log, and a typo in TN3270_GUI_MAIN that silently fell back to dist would report the
    // bundle as proven. `xvfb.mjs`'s `staleness()` is the shared check `keys.mjs`, `clicks.mjs`
    // and `transfer.mjs` also use; `xvfbStaleness.test.ts` pins its own mechanics.
    expect(select).toMatch(/const main = guiMain\(\)/);
    expect(select).toContain('console.log(`entry: ${guiMainLabel()}`)');
    expect(select).toContain("staleness(main, ['gui', 'canvas'])");
  });

  it('keeps the three flags without which it hangs or lies', () => {
    // Without `-insecure` a run pointed at a real host does not fail, it HANGS -- default-on TLS
    // against plaintext Hercules. Without `--no-sandbox` and `--disable-gpu` there is no window at
    // all on this box: no GL, and `show: false` stalls rather than erroring.
    const argv = /^const ARGV = \[[^\]]*\]/m.exec(select);
    expect(argv, 'no ARGV list found in select.mjs').not.toBeNull();
    expect(argv![0]).toContain("'-insecure'");
    expect(argv![0]).toContain("'--no-sandbox'");
    expect(argv![0]).toContain("'--disable-gpu'");
  });

  it('actually spreads that argv into the process it spawns', () => {
    // Without this half, ARGV could keep saying -insecure while nothing passed it: the constant
    // above would still pass its own test and the run would be flagless.
    expect(select).toMatch(/spawnSync\(electron, \[main, \.\.\.ARGV/);
  });

  it('drives a replayed trace, never a live host', () => {
    // TWO reasons, and the second is this feature's own. A replay makes the expected text
    // DETERMINISTIC -- TK5's panel paints a live clock, so no exact assertion is possible against
    // it. And a live screen can hold a password: a copy harness is exactly the thing that would put
    // one on the developer's clipboard.
    //
    // The WIRING and the trace, not just the names, which would still pass from a comment.
    expect(select).toContain('TN3270_GUI_REPLAY');
    expect(select).toMatch(/TN3270_GUI_REPLAY:\s*trace/);
    expect(select).toContain('synthetic-ispf-like.trace');
  });

  it('passes each case\'s rectangle to the seam it exists to drive', () => {
    // Without the wiring the client would launch with no selection seam, print no `select:` line,
    // and fail the seam-ran bail -- loudly, but the diagnosis would point at the client.
    expect(select).toMatch(/TN3270_GUI_SELECT:\s*kase\.select/);
  });

  it('ASSERTS THE EXACT CLIPBOARD TEXT, not merely that something was copied', () => {
    // THE PLAN FOR THIS HARNESS CHECKED `copied=true` AND A NON-EMPTY CLIPBOARD, which passes
    // against an off-by-one rectangle, a transposed row/column, a dropped centering offset, or text
    // taken from the wrong row entirely -- most of the ways this actually breaks. Every case
    // therefore carries a `want` string, and the comparison is an equality against the client's own
    // JSON encoding.
    expect(select).toMatch(/want:\s*'/);
    expect(select).toMatch(/line\.trim\(\) === wantLine/);
    // And the expectations are the fixture's real screen, so a case cannot quietly become vacuous.
    expect(select).toContain(' MENU');
    expect(select).toContain(' OPTION ===>');
  });

  it('keeps a MULTI-ROW case, which is the one a single row cannot replace', () => {
    // A one-row drag proves the move happened at all (the anchor alone is a press that never
    // moved, which the renderer's drag threshold calls a click). Only a multi-row case proves the rectangle is normalized and the lines
    // joined in order, and it is where a row/column transposition in `cellAt` stops being invisible.
    // Pinned by the NEWLINE in an expected string, which is what a multi-row copy produces.
    expect(select).toMatch(/want:\s*'[^']*\\n[^']*'/);
  });

  it('BAILS ON A SIGNAL BEFORE READING STATUS, so a crash cannot pass', () => {
    // Measured in this repo: a SIGSEGV gives `status=null, signal='SIGSEGV'` with stdout intact, so
    // a `status !== 0` check alone scored a crashed client as a pass.
    const sigAt = select.indexOf('r.signal');
    const compareAt = select.indexOf('line.trim() === wantLine');
    expect(sigAt).toBeGreaterThan(-1);
    expect(sigAt).toBeLessThan(compareAt);
  });

  it('distinguishes a seam that never ran from a wrong selection', () => {
    // An absent `select:` line means the seam did not fire -- a different failure from a wrong
    // rectangle, and one that would otherwise read as an empty clipboard.
    expect(select).toContain('seam never ran');
  });

  it('sends a mouseMove BETWEEN the press and the release, in MAIN', () => {
    /**
     * A press and a release at two points is NOT a drag: `mousemove` is what advances `focus`, so
     * without it the harness would pass against a renderer that never tracked the drag -- the
     * anchor alone, a press that never moved -- a click by the renderer's 4 px drag threshold --
     * leaving the feature inert.
     *
     * ASSERTED AGAINST `main.ts` AND NOT `select.mjs`, which is where the plan for this task
     * pointed it. The `sendInputEvent` calls live in main's `maybeSelect`; the harness only sets an
     * environment variable. A regex pointed at the harness would have matched nothing and passed
     * VACUOUSLY FOREVER -- the plan flagged this as a soft spot and said to check, so it was
     * checked.
     */
    expect(main).toMatch(/mouseDown[\s\S]*mouseMove[\s\S]*mouseUp/);
    // `button: 'left'` on the MOVE too: a move with no button held is not a drag either.
    expect(main).toMatch(/type: 'mouseMove'[^}]*button: 'left'/);
  });

  it('lets a selection-only run QUIT, which no other seam would do for it', () => {
    // `quitIfKeysOnly` keys on which seams are set. Before `select` was added to that condition a
    // selection-only invocation drove the drag, printed its line and then SAT until the harness's
    // 90s timeout -- reading as a hung client rather than as a seam nobody taught to quit.
    expect(main).toMatch(/SEAM\.select === ''\)\s*\|\|\s*SEAM\.shot/);
  });

  it('lets a click-only run quit too, and wires each click case to the click seam', () => {
    // The same hang as above, for `TN3270_GUI_CLICK`; and without the wiring every click case
    // would fail the seam-ran bail with nothing pointing at the harness.
    expect(main).toMatch(/SEAM\.click === '' && SEAM\.select === ''\)/);
    expect(select).toMatch(/TN3270_GUI_CLICK:\s*kase\.click/);
    expect(select).toContain('synthetic-hidden-field.trace');
  });

  it('asserts the drag\'s PRIMARY, seeded before the drag and read before the copy', () => {
    // A drag writes PRIMARY through `announceSelected`, and only this seam watches it. Seeded after
    // the drag, a write that never happened would read as the previous run's; read after
    // `__tn3270Copy()`, Electron 44's `clipboard.writeText` would already have written PRIMARY on
    // Linux, so the check would pass with `announceSelected` deleted.
    const seam = /async function maybeSelect[\s\S]*?\n}\n/.exec(main);
    expect(seam, 'no maybeSelect in main.ts').not.toBeNull();
    const body = seam![0];
    const seedAt = body.indexOf('clipboard.selection.writeText(PRIMARY_SENTINEL)');
    const readAt = body.indexOf('clipboard.selection.readText()');
    expect(seedAt).toBeGreaterThan(-1);
    expect(seedAt).toBeLessThan(body.indexOf("type: 'mouseDown'"));
    expect(readAt).toBeGreaterThan(-1);
    expect(readAt).toBeLessThan(body.indexOf("executeJavaScript('window.__tn3270Copy()')"));
    expect(body).toContain('primary=${primary}');
    expect(select).toMatch(/clipboard=\$\{JSON\.stringify\(kase\.want\)\} primary=\$\{wantPrimary\}/);
  });

  it('passes a click case\'s own argv, so -cc has a witness', () => {
    // Without the spread, the `-cc` case would run with the default table and fail -- loudly, but
    // pointing at the parse rather than at the harness.
    expect(select).toMatch(/\[main, \.\.\.ARGV, \.\.\.\(kase\.argv \?\? \[\]\)/);
    expect(select).toMatch(/argv: \['-cc', '61-62:48'\]/);
  });

  it('drives the selection extras through TN3270_GUI_SELX, gated and taught to quit', () => {
    // 15d piece C2. Without the wiring every selx case fails the seam-ran bail; without the gate a
    // normal run would print row 0 and the clipboard; without the quit a selx-only run SITS.
    expect(select).toMatch(/TN3270_GUI_SELX:\s*kase\.steps/);
    expect(select).toContain('synthetic-selection-extras.trace');
    expect(select).toContain('startHost({ screen: CUT_SCREEN })');
    const seam = /async function maybeSelectionExtras[\s\S]*?\n}\n/.exec(main);
    expect(seam, 'no maybeSelectionExtras in main.ts').not.toBeNull();
    expect(seam![0]).toMatch(/^async function maybeSelectionExtras\([^)]*\): Promise<void> \{\n  if \(SEAM\.selx === ''\) return;/);
    expect(main).toContain("selx: process.env['TN3270_GUI_SELX'] ?? ''");
    expect(main).toMatch(/SEAM\.selx === '' && SEAM\.middle === ''/);
    // Called on both paths, the replay and the live one, as the other seams are.
    expect(main.match(/await maybeSelectionExtras\(win, session\);/g)?.length).toBe(2);
  });

  it('never lets a selx case open a real browser, and counts the opens exactly', () => {
    // Without OPEN_LOG an open that should not happen would launch a browser rather than print the
    // `open-seam:` line the URL-off and hidden-field cases assert the absence of.
    expect(select).toMatch(/TN3270_GUI_SELX: kase\.steps, TN3270_GUI_OPEN_LOG: '1'/);
    expect(select).toMatch(/\^\(cut\|open-seam\): /);
    expect(select).toContain("logs: ['open-seam: https://example.com/x']");
  });

  it('reads the replay cut\'s notice AFTER its frame, and counts its amber', () => {
    // The notice then the frame, in the page's own arrival order; a report taken between them would
    // see the notice's first paint and miss a frame that wiped it.
    const seam = /async function maybeSelectionExtras[\s\S]*?\n}\n/.exec(main)![0];
    expect(seam).toContain("window.tn3270.onFrame(() => { log.push('frame'); })");
    expect(seam).toContain("indexOf('frame', n) > n");
    expect(seam).toContain('NOTICE_BACKGROUND_RGB');
    expect(select).toContain("events: 'notice,frame', logs: ['cut: refused']");
    expect(select).toContain('amber: true');
  });

  it('clicks with REAL mouse events, so the renderer does the counting', () => {
    // A seam that called `handleMouseAction` (or sent a `click` action) itself would skip the
    // renderer's click counter and its `mouseup` branch, which nothing else under test reaches.
    const seam = /async function maybeClick[\s\S]*?\n}\n/.exec(main);
    expect(seam, 'no maybeClick in main.ts').not.toBeNull();
    expect(seam![0]).toMatch(/type: 'mouseDown'[^}]*clickCount: i/);
    expect(seam![0]).toMatch(/type: 'mouseUp'[^}]*clickCount: i/);
    expect(seam![0]).not.toContain('handleMouseAction');
  });
});
