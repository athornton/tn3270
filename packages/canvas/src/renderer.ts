import type { Rgb } from '@tn3270/core';
import type { AtlasGeometry } from './geometry.js';
import type { DrawList } from './drawlist.js';
import { actionForKey, claimsPasteChord, insertSelectionRelease, isBareModifier, isLightpenPress } from './keys.js';
import { forwardCopy, forwardPaste, isBrowserPage, isEditableTarget } from './forwardKeys.js';
import { blit, bestScale, center, tintKey, type Ctx2D } from './blit.js';
// FROM THE MODULE AND NOT FROM THE BARREL (`./index.js`), which would be the natural reach and
// would BLANK THIS WINDOW WITH NO ERROR: the barrel re-exports `drawlist.js`, which value-imports
// `@tn3270/core`, and a browser has no bundler to resolve a bare specifier.
// `renderer-imports.test.ts` walks this file's built graph to catch exactly that. `selection.ts`
// itself is safe here -- its only workspace import is an `import type`, which erases.
import {
  normalizeRect, movedPastThreshold, extendRect, growRect, allRect, type CellAddr, type CellRect,
} from './selection.js';
// TYPE-ONLY, so it erases: the bare specifier never reaches the built file, which is the rule above.
import type { SelectionOp } from '@tn3270/frontend';
// The same rule as `selection.js` above, and served from `BROWSER_MODULES` for the same reason.
// `copyCache.ts`'s only import is `import type { CellRect }`, which erases.
import { createCopyCache } from './copyCache.js';
// The renderer's SIXTH relative import, 2026-11-17, and like `forwardKeys.js`/`copyCache.js` it is
// INSIDE the graph: `blinker.ts` value-imports nothing (its only import is `import type { DrawList }`,
// which erases), so it is as safe to serve as `selection.js`. Added to `BROWSER_MODULES`
// (`assets.ts`) for the same reason those two were: an omission there 404s and the whole bundle
// fails to evaluate, which `httpstatic.test.ts`'s graph closure over in `web` is what catches it.
import { createBlinker } from './blinker.js';
// The SEVENTH relative import, 2026-12-01 (B3 Task 5), and INSIDE the graph like the three above:
// `tintCache.ts` imports nothing at all, so it is as safe to serve as `blinker.js`. Listed in
// `BROWSER_MODULES` (`assets.ts`) for the same reason, and `httpstatic.test.ts`'s graph closure in
// `web` is what fails on the omission.
import { createTintCache } from './tintCache.js';
// The EIGHTH relative import, 2026-12-22 (15d Task 6), INSIDE the graph like the others:
// `clickCounter.ts` imports nothing at all. Listed in `BROWSER_MODULES` (`assets.ts`) for the
// same reason, and `httpstatic.test.ts`'s graph closure in `web` fails on the omission.
import { createClickCounter } from './clickCounter.js';
// The NINTH relative import, 2026-12-27, INSIDE the graph like the others: `statusNotice.ts`
// imports nothing at all. Listed in `BROWSER_MODULES` (`assets.ts`) for the same reason, and
// `httpstatic.test.ts`'s graph closure in `web` fails on the omission.
import { drawNotice, noticeBand, type NoticeCtx } from './statusNotice.js';

/**
 * The renderer: a canvas, key events, and nothing else.
 *
 * ## EVERY RUNTIME IMPORT HERE IS RELATIVE, AND THAT IS A HARD CONSTRAINT
 *
 * This file is loaded by the browser as a module from `file://`. A browser cannot resolve a
 * bare specifier like `@tn3270/core`, and this project has no bundler -- measured, not
 * assumed: an earlier version imported `drawList` and died with "Failed to resolve module
 * specifier", leaving a blank window and no clue anywhere. So the draw list arrives finished
 * over IPC, the atlas arrives as bytes over IPC, and the only runtime imports are
 * `./blit.js`, `./keys.js`, `./selection.js`, `./forwardKeys.js`, `./copyCache.js`, `./blinker.js`,
 * `./tintCache.js`, `./clickCounter.js` and `./statusNotice.js`, whose own
 * imports are either `import type` and thus erased or (for `forwardKeys.js`) `./keys.js`, already
 * here. EACH ONE IS ALSO LISTED IN `BROWSER_MODULES` (`assets.ts`), without which the web front end
 * serves a 404 for it and the canvas goes black instead -- measured twice now, for
 * `selection.js` and again for `forwardKeys.js` on 2026-10-23. ADDING AN IMPORT HERE IS A CHANGE
 * TO THE WEB GATEWAY, and the test that fails on the omission lives in `web`, so run the whole
 * suite rather than this package's.
 *
 * IF YOU ADD A RUNTIME IMPORT FROM A WORKSPACE PACKAGE HERE, THE WINDOW GOES BLANK.
 * Compute it in main and send the result instead.
 *
 * ## THE TINT CACHE
 *
 * The atlas is coverage, not color. Each color gets one pre-tinted copy, built on first
 * use and kept: a 3279 has sixteen colors, so the cache is bounded by the palette rather
 * than by the screen. Tinting per cell would be 1920 composites a frame.
 *
 * KEPT PER ATLAS, NOT FOR GOOD, since B3 (2026-12-01): a font switch sends a second atlas, and
 * the cache is keyed by color alone, so `onAtlas` must `reset()` it or every color already drawn
 * keeps blitting the OLD font's bitmap with the NEW cell rectangles. The reset also makes a build
 * still in flight from the old atlas unable to store its result. The rule lives in
 * `tintCache.ts`, DOM-free, so `tintCache.test.ts` can drive that race; this file only wires it.
 */

/** What the preload bridge puts on `window`. See preload.cts. */
declare global {
  interface Window {
    tn3270: {
      onAtlas(fn: (atlas: AtlasMessage) => void): void;
      onFrame(fn: (list: DrawList) => void): void;
      onError(fn: (message: string) => void): void;
      sendAction(action: unknown): void;
      /** OPTIONAL: the gateway's bridge has it, Electron's preload does not. See bridgecore.ts. */
      fetchSelection?(rect: CellRect): Promise<string>;
      /** OPTIONAL, the same way: a failed clipboard write, painted as a notice. See bridgecore.ts. */
      onCopyFailed?(fn: (message: string) => void): void;
      /**
       * OPTIONAL: a WARNING for the status line -- a paste that stopped or came up short, a Cut that
       * copied and did not blank -- from main (`status-notice`, `preload.cts`) or the gateway
       * (`{kind:'notice'}`, `bridgecore.ts`). Drawn over the OIA by `paint` and kept across frames;
       * see `notice` below. Optional so a bridge without it still typechecks and loads.
       */
      onNotice?(fn: (message: string) => void): void;
      /** OPTIONAL: the host's alarm with `-visualbell`/the gateway's flash choice. See `flash()` below. */
      onFlash?(fn: () => void): void;
      /**
       * OPTIONAL: a double or triple click's word or line, from main or the gateway. See bridgecore.ts.
       * `url` (15d piece C2) is set when the click was a Select URL: the browser opens it here, and in
       * the GUI main opens it itself, so this file ignores it on `file:`. OPTIONAL so a bridge that
       * never sends it still typechecks.
       */
      onSelect?(fn: (rect: CellRect, gen: number, url?: string) => void): void;
      /**
       * OPTIONAL, GUI ONLY (2026-12-27): the platform main states for this window, and Edit ->
       * Paste's handler on `Ctrl-Shift-V` -- `claimsPasteChord` in `keys.ts` decides when, and
       * `preload.cts` has both. The gateway's bridge has neither, so the browser never claims.
       */
      platform?: string;
      pasteChord?(): void;
    };
  }
}

interface AtlasMessage {
  geometry: AtlasGeometry;
  /** Structured-cloned, so this arrives as a Uint8Array. */
  coverage: Uint8Array;
  blank: number[];
}

const canvas = document.querySelector<HTMLCanvasElement>('#screen');
if (canvas === null) throw new Error('no #screen canvas in the document');
const real = canvas.getContext('2d');
if (real === null) throw new Error('no 2D context: the window cannot draw');
// `Ctx2D` narrows `fillStyle` to string so blit.ts needs no DOM types and stays testable
// with a recorder. Sound because nothing here assigns a gradient or a pattern: a 3270 cell
// is a flat color.
const ctx = real as unknown as Ctx2D;

let atlas: AtlasMessage | undefined;
let blank: ReadonlySet<number> = new Set();
let last: DrawList | undefined;
/**
 * The selection, in CELL coordinates, with `anchor` where the drag began and `focus` where it is
 * now. Both null means no selection.
 *
 * RENDERER-LOCAL AND DELIBERATELY NOT IN THE `DrawList`: the draw list comes from main, and
 * selection is a display concern the renderer owns. Main learns about it only when a copy is asked
 * for, and then only as a RECTANGLE -- it cannot learn the text from here, because a `DrawCell`
 * carries a CG-order atlas glyph and no character. (Contrast the KEYPAD, which IS in the draw
 * list -- because `gui/src/main.ts` sizes the window from `list.height`, so a renderer-owned
 * keypad would be clipped.)
 *
 * `dragging` is separate from "has a selection" ON PURPOSE: the mouse release ends the drag but
 * must KEEP the selection, because the operator presses Copy afterwards. Clearing on release would
 * make every copy impossible.
 *
 * MOVEMENT DECIDES CLICK OR DRAG, 2026-11-03: `moved` latches true once the pointer has gone
 * `movedPastThreshold` from where the button went down (`press.at`, below), and only then is there
 * a selection -- see `selectedRect()`. Before this the rule was the rectangle's SIZE
 * (`isEmptyRect`: 1x1 is a click), which made a single character unselectable.
 */
let anchor: CellAddr | null = null;
let focus: CellAddr | null = null;
let dragging = false;
let moved = false;
/**
 * The primary-button press in progress, or `null`: its cell, where it went down (`clientX`/
 * `clientY`, for the drag threshold), its `pressGen`, and whether it has passed the threshold.
 * 2026-12-22.
 *
 * OWNED BY THE MOUSE ALONE -- set by `mousedown`, ended by `release()` -- and NOT by the selection,
 * which is the point. A host frame between press and release runs `clearSelection()`, which ends
 * `dragging`; when the click was read from the selection state, that frame silently ate the click
 * and skipped `clicks.release`, skewing the next count. Click 1 itself causes such a frame (the
 * cursor moves), so on a slow link a double click's second click was lost. This record survives
 * the frame, so the click still goes out and the count stays honest. It replaced `pressAt`.
 */
let press: { cell: CellAddr; at: { x: number; y: number }; gen: number; dragged: boolean } | null = null;
/** x3270's click count, fed by `mousedown`, `mouseup` and `mousemove` -- see `clickCounter.ts`. */
const clicks = createClickCounter();
/**
 * This page's press number: a `click` carries it, and an `onSelect` answer with any other is
 * dropped, so a late word for an older press cannot replace a newer selection. Not called `gen`,
 * which `prefetchSelection` already uses for the copy cache's own, unrelated generation.
 *
 * BUMPED ONLY BY A PRESS, NEVER BY A FRAME: click 1 moves the cursor, so its own frame arrives
 * between the double click's presses, and a frame that bumped this would drop click 2's answer.
 */
let pressGen = 0;
/**
 * The press that began this gesture started a NEW click sequence while a selection existed, so its
 * release sends no click 1 -- x3270's `click_unselected` (select.c:773-781, cleared at the end of
 * `SelectUp_xaction`). Set in `mousedown`, consumed and reset in `mouseup`.
 */
let pressCleared = false;
/**
 * The right-button extend in progress (15d piece C2), or `null`: x3270's `<Btn3Down>: StartExtend`
 * then `<Btn3Motion>: MoveSelect` (x3270/fb-x3270). `base` is the selection as it was AT THE PRESS
 * (null when there was none) and `cursor` the cursor cell then, so every move re-derives the
 * rectangle from the press-time state with `extendRect` rather than compounding on the last move.
 * `cursor` is read only when `base` is null.
 *
 * SEPARATE FROM `press`, which is the PRIMARY button's and feeds the click count: a right press is
 * never a click. Ended by the right `mouseup`, by `release()` (a `blur`), and by `clearSelection()`
 * -- a frame mid-extend changed the cells, so moving on must not resurrect a rectangle over them,
 * which is the rule `dragging` follows for the left drag.
 */
let right: { base: CellRect | null; cursor: CellAddr } | null = null;
/**
 * The selection's prefetched text, 2026-11-02 -- see `copyCache.ts`. Invalidated exactly where the
 * selection dies, which is `clearSelection()` below and a new press on the screen, so a frame from
 * the host (whose `onFrame` calls `clearSelection()`) can never leave text for a vanished screen.
 *
 * ONLY EVER FILLED ON THE GATEWAY'S PAGE: `prefetchSelection` returns at once when the bridge has
 * no `fetchSelection`, which is the Electron GUI's normal `file:` window, so there it stays empty
 * and every copy gesture takes the path it took before this existed. Electron's `TN3270_GUI_URL`
 * mode is NOT that case: it loads the gateway's page with the gateway's bridge (no preload), so
 * the cache fills and `copyByChord` runs `execCommand` there. That is web behavior by design --
 * the window is a browser on the gateway, and its copy reaches the gateway's `selection` arm.
 */
const copyCache = createCopyCache();
/**
 * Set by `forwardCopy`'s `onHandled` whenever its listener took a copy event. Read only by
 * `copyByChord`, to learn whether its `execCommand('copy')` reached that listener.
 *
 * DECLARED HERE, ABOVE EVERY CLOSURE THAT TOUCHES IT, so it has no temporal dead zone to reason
 * about: a `let` does not hoist the way the function declarations that read it do.
 */
let copyHandled = false;
/**
 * Set by `forwardCopy`'s `onCopied`, which runs ONLY after its listener set the cached text with
 * `setData` and called `preventDefault` -- the synchronous write itself. Read only by `copyByChord`,
 * whose return it is. 15d piece C2 review: `copyHandled` is NOT that signal, because `forwardCopy`
 * sets it BEFORE checking `clipboardData` and the text, and a listener that then finds no
 * `clipboardData` (or `''`) takes the async fallback with `copyHandled` already true. Declared here
 * for `copyHandled`'s TDZ reason.
 */
let copyConfirmed = false;
/**
 * The notice a browser Cut shows when its copy could not be CONFIRMED, so nothing was blanked (see
 * `selectionKey`'s `cut` arm). A named constant so the browser harness (`web/scripts/
 * browser-clicks.mjs`) can assert this exact text. 15d piece C2. A STATUS-LINE NOTICE since
 * 2026-12-27 (`showNotice`), so the selection it asks you to Cut again stays visible under it;
 * `paintMessage` used to black the screen out to show it. 32 characters, inside any model's line.
 */
const CUT_NOT_CONFIRMED = 'copied, not cut: press Cut again';

/**
 * Forget the selection. One function and not two assignments at four call sites, so a later edit
 * cannot clear one half and leave the other -- this project has been bitten five times by
 * one-path-clears-and-another-doesn't, most recently when closing a parent window skipped the
 * child's close handler.
 */
function clearSelection(): void {
  anchor = null;
  focus = null;
  dragging = false;
  moved = false;
  copyCache.invalidate();
  right = null;
  // NOT `press`: a frame clears the selection, but the button is still down -- see `press`.
}

/**
 * The current selection's rectangle, or `null` when there is none.
 *
 * THE ONE PREDICATE FOR "IS THERE A SELECTION", read by the highlight in `paint`, by
 * `prefetchSelection`, by `copySelection` and by `cachedSelection`, so the four can never disagree
 * -- a highlight with nothing to copy, or a copy of a rectangle nobody can see. Until 2026-11-03
 * three of them each called `isEmptyRect` on their own `normalizeRect`, and `cachedSelection` did
 * not, which was harmless only because the cache is never filled for an empty rect.
 *
 * `moved` IS PART OF IT, and that is the whole fix: a press that has not left the threshold is a
 * click, whatever the rectangle, and a press that has is a selection even when it never left its
 * cell. A function and not a cached value, so it cannot go stale against the three variables.
 */
function selectedRect(): CellRect | null {
  if (anchor === null || focus === null || !moved) return null;
  return normalizeRect(anchor, focus);
}
/**
 * True while the canvas holds an ERROR MESSAGE rather than a screen.
 *
 * `onError` repaints the canvas as text but leaves `last` alone, so without this a click at a
 * button's former position still passed the keypad guard: it sent the action into a session that is
 * failing or already gone, and its `paint(last)` WIPED THE ONLY EXPLANATION OF THE FAILURE off the
 * screen, restoring a stale one. Someone who double-clicked a `.app` has no console to recover it
 * from -- the same argument `onError` itself is written on.
 */
let errored = false;
/**
 * True while what `errored` covers is only a COPY NOTICE (`onCopyFailed`), not a real error.
 * 2026-11-03.
 *
 * A notice keeps the selection and its cached text -- nothing on the screen changed -- so three
 * things may lift it that must never lift a real error: a later copy that succeeds repaints the
 * screen with its highlight, a press on the canvas dismisses it and starts a drag, and a drag's
 * prefetch is not refused. A real error (`onError`) always sets this false, so a socket-closed
 * message is never painted over by a copy or a click.
 */
let noticeOnly = false;
/**
 * The text `paintMessage` last drew, so a window resize can repaint THE MESSAGE, re-wrapped to the
 * new size, instead of the screen under it. 2026-12-01 (B3 final review): the `resize` listener
 * used to `paint(last)` unconditionally, which erased a message while `errored` stayed set -- and
 * the GUI's main process, which refuses View commands while it believes a message is shown (spec
 * item 10, `messageUp`), kept refusing them with nothing left on screen to say why. Only read while
 * `errored` is true, and every path that clears `errored` paints the screen, so a stale value here
 * is never drawn.
 */
let messageText: string | undefined;
/**
 * THE STATUS-LINE NOTICE, or `null`: a WARNING, drawn by `paint` over the OIA row (`statusNotice.ts`)
 * AFTER the OIA blit. 2026-12-27.
 *
 * NOT `errored`, NOT `paintMessage`, and that is the whole point. Until today a paste or cut
 * warning came through `onError`, which blacked out the canvas, cleared the selection and set
 * `errored` -- and the frame that always follows a paste or a cut cleared `errored` and repainted
 * at once, so the warning was gone before anyone could read it. A notice changes nothing else: the
 * screen stays drawn under it, the selection stays, clicks and keys act as normal.
 *
 * ITS LIFETIME: set by `showNotice` (`onNotice`, a browser Cut that was not confirmed, a blocked
 * popup), a new one replacing the old; cleared by `dismissNotice` on the operator's next keystroke
 * that is not a bare modifier and on the next mouse press on the canvas; and cleared by a REAL
 * error (`onError`), whose painter owns the screen. NEVER CLEARED BY A FRAME: `onFrame` must not
 * touch it, which `test/renderer-imports.test.ts` pins and the browser harness measures in pixels.
 */
let notice: string | null = null;
/**
 * True while `notice` IS ON SCREEN: set where `paint` draws it, reset by `showNotice` (a new notice
 * has not been drawn yet) and by `paintMessage` (a message now covers it). `dismissNotice` refuses
 * while it is false, so A NOTICE IS NEVER DISMISSED BEFORE THE OPERATOR HAS SEEN IT. Review finding,
 * 2026-12-27: a Cut pressed under a "copy failed" message stores its notice without drawing it
 * (`showNotice`), and the keystroke that then lifts the message ran `dismissNotice` FIRST and threw
 * the notice away unseen. Now that keystroke's own repaint shows it, and the next one clears it.
 */
let noticeDrawn = false;

/**
 * The tinted atlases, one per color, for the CURRENT atlas only -- `onAtlas` resets it. See
 * "THE TINT CACHE" above and `tintCache.ts`.
 *
 * A color arriving late must not leave a hole: the callback repaints once a bitmap is stored.
 * A build from a replaced atlas stores nothing and does not call it.
 *
 * NOT OVER A MESSAGE: like the blink tick and the resize listener, a tint landing while `errored`
 * is set must not paint `last` over the message (it would leave `errored` set under a visible
 * screen, and main's View refusal with nothing to explain it). The bitmap is still stored, so the
 * frame that clears the message draws with it. Found in the B3 final review, 2026-12-01.
 */
const tints = createTintCache<ImageBitmap>(() => { if (!errored && last !== undefined) paint(last); });

/** One tinted atlas per color: coverage written into the alpha channel. */
function tintOf(color: Rgb): ImageBitmap | undefined {
  // `a`, not `atlas`: TypeScript does not carry a module `let`'s narrowing into the builder closure,
  // and the snapshot also names the atlas this paint drew with (`get` calls the builder
  // synchronously on a miss).
  const a = atlas;
  if (a === undefined) return undefined;
  return tints.get(tintKey(color), () => {
    const w = a.geometry.cols * a.geometry.cellWidth;
    const h = a.geometry.cellHeight;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < a.coverage.length; i++) {
      data[i * 4] = color[0];
      data[i * 4 + 1] = color[1];
      data[i * 4 + 2] = color[2];
      data[i * 4 + 3] = a.coverage[i]!;
    }
    return createImageBitmap(new ImageData(data, w, h));
  });
}

/**
 * The 500 ms blink phase (x3270's `text_blink_it`), driven from `paint` below. `createBlinker`
 * is pure and timer-injected (see `blinker.ts`); here it is wired to the DOM's own `setInterval`
 * (the default) and to a repaint.
 *
 * GATED ON `!errored`, as the `resize` listener below now is too (it repaints the MESSAGE while one
 * is up, 2026-12-01; before that it painted `last` over it). `paint(last)` draws the
 * SCREEN, which is `last` -- and `onError`/`onCopyFailed` paint their message over the canvas
 * WITHOUT touching `last` (see `errored`'s own docstring above, and `paintMessage`), so a tick that
 * fires while one is up would paint the stale screen right back over it, on a two-per-second clock,
 * for as long as that screen had a blinking cell. `errored` alone is the right gate and not
 * `errored && !noticeOnly`: a copy notice is ALSO painted by `paintMessage` over the canvas
 * (`noticeOnly` only distinguishes which message, for the click and prefetch guards elsewhere), so
 * either one up must hold off this repaint the same way.
 *
 * NOT RESET HERE: `onFrame` and `onAtlas` already clear `errored`/`noticeOnly` before their own
 * `paint(...)`, and `copiedFromCache` does the same before its repaint, so the very next of those
 * un-gates the tick's future repaints too -- the blink resumes being drawn once any of them run,
 * with no separate wiring needed here.
 */
const blinker = createBlinker({
  repaint: () => { if (!errored && last !== undefined) paint(last); },
});

function paint(list: DrawList): void {
  last = list;
  if (atlas === undefined || canvas === null) return;   // nothing to draw with yet

  // Tell the blinker about this frame BEFORE blitting, so `blinker.off` reflects this frame's
  // blink phase in the `options` built just below, and so a frame with no blinkers stops the
  // timer before the first paint that no longer needs it.
  blinker.frame(list);

  const within = { width: window.innerWidth, height: window.innerHeight };
  const scale = bestScale(list, within);
  const at = center(list, within, scale);

  /**
   * THE CANVAS IS AT LEAST AS BIG AS THE DRAWING, NEVER JUST THE VIEWPORT.
   *
   * MEASURED against live VM/370 through the web gateway, 2026-09-16: a model-4 screen is 43 rows,
   * which with the OIA is 44 x 14 = 616px, and in an 800x600 viewport the OIA row was **entirely off
   * the bottom of the capture** -- the whole operator status line gone, silently, with no error
   * anywhere. That is the same bug the Electron GUI hit on ITS first live run, and there main can fix
   * it by resizing the window. A BROWSER PAGE CANNOT RESIZE ITS WINDOW, so the renderer has to stop
   * losing the data instead: sizing the canvas to the drawing lets the page scroll to reach it.
   *
   * `bestScale` floors at 1 and `center` clamps its offsets at 0, so neither of them saves this.
   *
   * NO EFFECT ON ELECTRON, which is why it is safe to change a file both front ends share: main sets
   * the content size to exactly `list.width * scale` by `list.height * scale`, so the `max` picks the
   * viewport and this line does what it always did. Both GUI goldens still match byte for byte.
   */
  canvas.width = Math.max(within.width, list.width * scale);
  canvas.height = Math.max(within.height, list.height * scale);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const options = {
    atlas: atlas.geometry,
    scale,
    offsetX: at.x,
    offsetY: at.y,
    blank,
    blinkOff: blinker.off,
    // undefined skips the glyph this frame; tintOf repaints when the bitmap is ready.
    tinted: (color: Rgb): unknown | undefined => tintOf(color),
  };
  blit(ctx, list, options);

  // The OIA goes through the SAME blitter and atlas -- see the note on DrawList.oia. Passed
  // as a one-row list so the blitter's only job stays "draw these cells".
  if (list.oia !== undefined) {
    blit(ctx, { cells: list.oia.cells, width: list.width, height: list.height }, options);
  }

  // THE STATUS-LINE NOTICE, AFTER THE OIA BLIT so it sits over the row it replaces, and IN `paint`
  // so every repaint -- a frame, the blink tick, a tint landing, a resize, the bell's restore --
  // draws it again. Over the drawing's last row when the list has no OIA (`noticeBand`).
  if (notice !== null) {
    drawNotice(real as unknown as NoticeCtx, notice, noticeBand(list, atlas.geometry.cellHeight, scale, at));
    noticeDrawn = true;
  }

  // THE KEYPAD'S BLIT AND ITS PRESS HIGHLIGHT WERE HERE AND ARE GONE, 2026-10-06. Neither front
  // end draws a keypad into the canvas now -- Electron opens a window of real HTML controls, the
  // browser shows an overlay -- so `DrawList` has no `keypad` region to blit and there is no
  // `pressed` button to wash over. The zero-latency press feedback that block existed for is now
  // the browser's own `:active` styling, which costs no round trip either.
  //
  // What went with it: a `KeypadButton | undefined` module-local, an identity check against the
  // current frame's buttons (so a model switch mid-press could not highlight a stale rectangle),
  // and the `rgba(0,0,0,0.35)` wash that had to be re-derived once already when `keypad.ts` moved
  // to inverse video. None of it has a consumer; see the note in `index.ts`.

  /**
   * THE SELECTION HIGHLIGHT, inverse video over the selected cells.
   *
   * `difference` COMPOSITION RATHER THAN A FIXED INVERSE COLOR, which is what makes one line work
   * for every palette scheme: it inverts whatever is already under it, so there is no per-scheme
   * inverse table to keep in step with `palette.ts`. Drawn as an OVERLAY and not by re-blitting the
   * glyphs, so a selection can never change which character is on screen.
   *
   * GATED ON `selectedRect()`, so a plain click -- a press the pointer did not move past
   * `movedPastThreshold` -- draws nothing. Without that every click would flash a one-cell block.
   * A drag that moved but stayed in one cell DOES draw its cell: that is a one-character selection.
   *
   * THE GOLDENS MUST NOT MOVE because of this. `shot.mjs`'s three cases have no selection, so this
   * block cannot execute in them; if a golden does move, that is a real failure meaning the
   * highlight draws when nothing is selected, and NOT a golden to regenerate.
   *
   * LAST, after the keypad and its press wash, for the same reason the press highlight is last
   * among those: it sits over what it marks. It cannot stray onto the keypad or the OIA anyway --
   * `cellAt` bounds every cell it returns to the screen region.
   */
  const rect = selectedRect();
  if (rect !== null && atlas !== undefined) {
    const g = atlas.geometry;
    ctx.save();
    ctx.globalCompositeOperation = 'difference';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(
      at.x + rect.left * g.cellWidth * scale,
      at.y + rect.top * g.cellHeight * scale,
      (rect.right - rect.left + 1) * g.cellWidth * scale,
      (rect.bottom - rect.top + 1) * g.cellHeight * scale,
    );
    ctx.restore();
  }
}

/*
  A NEW ATLAS MAY BE A NEW FONT, 2026-12-01 (B3). The GUI sends one on every font switch (B3
  Task 9). The tints built from the previous atlas go, BEFORE the repaint below, so that repaint
  cannot blit an old-font bitmap: it starts the new atlas's builds instead and `tintCache`'s
  callback repaints as they land.

  THE REPAINT USES `last`, laid out by main in the OLD atlas's cell size, so on a font switch it is
  wrong until main's fresh frame arrives (B3 Task 9). BEFORE B3 THIS BRANCH NEVER RAN: the GUI sends
  its atlas once per process (startSession) and the gateway once per page (one WebSocket per page
  load), both before any frame. A font switch is the first thing to run it, and like the fresh
  frame after it (onFrame), it paints over an error message that is up and lifts the click guard.
*/
window.tn3270.onAtlas((message) => {
  atlas = message;
  blank = new Set(message.blank);
  tints.reset();
  // This repaint also PAINTS OVER an error message, so the click guard lifts with it -- inside the
  // `if`, because with no frame yet there is nothing to paint and the message stays up.
  if (last !== undefined) { errored = false; noticeOnly = false; paint(last); }
});

// A frame means the session is drawing again, so whatever `onError` put up is both gone and stale.
//
// AND IT INVALIDATES THE SELECTION, because a new frame means the cells those coordinates named
// now hold different text. Keeping the highlight across a repaint would offer the operator a copy
// of text that is no longer there -- and main extracts from the CURRENT snapshot, so the rectangle
// would silently pick up whatever replaced it.
//
// IT DOES NOT TOUCH `notice`, and must not: a paste or a cut ALWAYS answers with a frame right after
// its warning, so a frame that cleared the notice would take it down unread, which is the defect
// the notice was built to fix. `paint` draws it again over the new OIA.
window.tn3270.onFrame((list) => { errored = false; noticeOnly = false; clearSelection(); paint(list); });

/**
 * Paint `message` in red over the whole canvas. The ONE painter for both `onError` and
 * `onCopyFailed`, so the two cannot drift in how a message looks.
 *
 * Failures must be VISIBLE: someone who double-clicked a .app has no console. This is the
 * one place canvas text is used, deliberately -- an error message is our own chrome, is
 * never compared against a golden, and must stay readable at any window size.
 *
 * Sets `errored`, so stray clicks cannot act on a screen the operator cannot see; the caller
 * decides `noticeOnly` and the selection.
 */
function paintMessage(message: string): void {
  if (canvas === null || real === null) return;
  errored = true;
  messageText = message;
  // A message covers the whole canvas, a notice included: it is no longer seen (`noticeDrawn`).
  noticeDrawn = false;
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  real.fillStyle = '#000';
  real.fillRect(0, 0, canvas.width, canvas.height);
  real.fillStyle = '#ff5555';
  real.font = '15px monospace';
  let y = 40;
  for (const line of wrap(message, Math.max(20, Math.floor(canvas.width / 9)))) {
    real.fillText(line, 20, y);
    y += 21;
  }
}

window.tn3270.onError((message) => {
  // A REAL ERROR: the screen the operator was looking at is gone or failing.
  noticeOnly = false;
  // AND IT SUPERSEDES A STATUS-LINE NOTICE: the error painter owns the screen, and a warning about
  // a paste into a session that has since failed is not worth bringing back with the next frame.
  notice = null;
  // THE SELECTION DIES WITH THE SCREEN IT DESCRIBED, and its prefetched text with it (`941949d`).
  // The message paints over the whole canvas, so the highlight is no longer visible -- yet without
  // this, Cmd-C or the chord after a socket close would copy cached text from a screen the
  // operator can no longer see. Nothing needs the selection to survive: the mousedown guard
  // refuses new drags while a real error is up, and the next frame would clear it anyway.
  //
  // THIS RUNS IN THE ELECTRON GUI TOO, which registers `onError` through `preload.cts` and paints
  // its own failures here; there it clears a selection that `__tn3270Copy` (the Edit menu) could
  // otherwise still read. UNCHANGED for real errors by 2026-11-03's fix, which moved only the
  // web gateway's "copy failed" reports off this path, onto `onCopyFailed` below.
  clearSelection();
  paintMessage(message);
});

/*
  A FAILED COPY IS A NOTICE, NOT A SCREEN FAILURE, 2026-11-03. Only the web gateway's bridge has
  this (`bridgecore.ts`'s `onCopyFailed`); Electron copies through IPC and never reports this way.

  IT KEEPS THE SELECTION AND ITS CACHED TEXT, and that is the fix. A copy pressed before the
  prefetch answered takes the async fallback, which on a plain-`http` LAN page has no clipboard
  API -- and Firefox's Edit > Copy made then is refused with `NotAllowedError` the same way. The
  remedy is to press copy again once the prefetch has landed, when the cached path needs no secure
  context. Through `onError` the second press found `clearSelection()` had run: no selection, no
  text, nothing copied, and a re-drag refused while `errored`.

  WHAT STILL INVALIDATES THE SELECTION is everything that really changes the screen, none of
  which is touched here: every frame (`onFrame`), every claimed key, a paste, a new press.
*/
window.tn3270.onCopyFailed?.((message) => {
  // AN ERROR ALREADY UP STAYS THE STORY: a copy notice must not downgrade a socket-closed message
  // into something a click dismisses. Unreachable today (a closed socket answers no copy), kept so
  // the invariant does not rest on that.
  if (errored && !noticeOnly) return;
  noticeOnly = true;
  paintMessage(message);
});

/**
 * Put `message` on the status line (see `notice`). A new notice REPLACES the old one.
 *
 * DROPPED WHILE A REAL ERROR IS UP: the error owns the screen and the session it warns about is
 * failing or gone; `onError` cleared any notice for the same reason. Kept but NOT PAINTED while a
 * copy notice (`noticeOnly`) is up, because `paint` would draw the screen over that message with
 * `errored` still set: it appears when whatever lifts the copy notice repaints.
 */
function showNotice(message: string): void {
  if (errored && !noticeOnly) return;
  notice = message;
  noticeDrawn = false;
  if (!errored && last !== undefined) paint(last);
}

/**
 * Take the status-line notice down and repaint, if there is one AND IT HAS BEEN DRAWN (`noticeDrawn`).
 * The operator's next keystroke
 * (not a bare modifier) and next press on the canvas call this, FIRST, before anything they do --
 * so a key that then raises a new notice (Cut pressed again, unconfirmed again) shows the new one.
 * Not while a message is up: `paint` would draw over it.
 */
function dismissNotice(): void {
  // NOT ONE THE OPERATOR HAS NOT SEEN: under a copy notice it is pending, and whatever lifts that
  // notice (this same keystroke or press, further down its handler) repaints and shows it.
  if (notice === null || !noticeDrawn) return;
  notice = null;
  if (!errored && last !== undefined) paint(last);
}

/*
  A WARNING FOR THE STATUS LINE, 2026-12-27: from main over `status-notice` in the GUI and from
  the gateway's `{kind:'notice'}` in the browser. OPTIONAL, like `onFlash`, so a bridge without it
  still loads. Registered at module load, below `notice`, `showNotice` and everything they read.
*/
window.tn3270.onNotice?.((message) => { showNotice(message); });

/**
 * THE VISUAL BELL: the whole canvas inverted for ~100 ms, then repainted, as x3270's `ring_bell`
 * flashes with `visualBell` set (x3270/screen.c:5457). `difference` against white is an inversion,
 * the same composition the selection highlight uses (above, in `paint`) -- `ctx.save()`/
 * `ctx.restore()` around it rather than setting `globalCompositeOperation` back by hand, following
 * that block.
 *
 * GATED ON `!errored`, the SAME REASONING the blink tick's `repaint` is gated on (see `blinker`
 * above): `errored` covers a real error AND a copy notice (`paintMessage`, not `paint`), and either
 * one up means the canvas is NOT showing `last` -- inverting it would flash whatever message is on
 * screen, and the plain `canvas === null` check the draft plan had would not catch that. Skipping
 * the flash entirely (rather than flashing and then skipping only the repaint) avoids leaving that
 * message inverted with nothing to flip it back. The repaint after the timeout re-checks `!errored`
 * too, for the error that can arrive during the 100 ms the flash is up.
 */
function flash(): void {
  if (canvas === null || errored) return;
  ctx.save();
  ctx.globalCompositeOperation = 'difference';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();
  setTimeout(() => { if (!errored && last !== undefined) paint(last); }, 100);
}
window.tn3270.onFlash?.(() => { flash(); });

window.addEventListener('keydown', (e) => {
  // THE NEXT KEYSTROKE DISMISSES A STATUS-LINE NOTICE, whatever it is aimed at and whether or not
  // it is claimed below -- the operator has read it and moved on. NOT A BARE MODIFIER: Shift or Ctrl
  // is the first half of a chord, and the notice must survive reaching for `Ctrl-Shift-X`. FIRST, so
  // a key that raises a new notice (a Cut still unconfirmed) shows the new one and not nothing.
  if (!isBareModifier(e.key)) dismissNotice();
  /**
   * A KEYSTROKE AIMED AT A REAL FORM CONTROL IS NOT FOR THE 3270 SCREEN.
   *
   * MEASURED 2026-10-07 by the `browser-clicks.mjs` transfer phase, which found this as a live
   * bug: typing into the web gateway's transfer form sent every character TO THE MAINFRAME and
   * left the field empty. This listener is on `window`, so it sees events whose target is
   * `#transfer-localFile`; `actionForKey` claims any single-code-point key as `{kind:'type'}`
   * without knowing what was focused; and the `preventDefault()` below then suppressed the
   * character the operator was trying to type. Proved three ways -- no `input` event at all, the
   * gateway's own action log showing `{"kind":"type","text":"a"}` for a letter typed into a text
   * field, and the character arriving correctly once propagation stopped at the overlay.
   *
   * NOT A WEB-ONLY FIX. `renderer.js` is loaded by `gui/index.html` too, and the Electron GUI's
   * windows are separate `BrowserWindow`s only by luck of this feature's design -- the keypad
   * overlay already puts real `<button>`s in the SAME document as the canvas, and a future
   * in-window control would have hit this immediately.
   *
   * CHECKED BEFORE `actionForKey` RATHER THAN INSIDE IT, because `keys.ts` is deliberately
   * DOM-free: `KeyLike` carries six scalar fields and no target, which is what lets its 26 cases
   * run under `environment: 'node'` with no jsdom. The target is a property of the EVENT, so the
   * code that owns real events owns this question.
   *
   * The predicate counts `isContentEditable` for completeness; nothing here uses it today.
   */
  // THE PREDICATE NOW LIVES IN `forwardKeys.ts` and is shared with the GUI's child windows, which
  // need the identical rule. The long note above is why it exists; this is now the only copy.
  if (isEditableTarget(e.target as { tagName?: unknown; isContentEditable?: unknown } | null)) {
    return;
  }
  // CTRL-SHIFT-V IN THE macOS GUI IS EDIT -> PASTE (2026-12-27), and nowhere else (`pasteByChord`,
  // below the listener; `claimsPasteChord` has the rule and why): Linux and Windows already have it
  // as the menu's accelerator, which a claim could cancel or double, and the browser pastes it
  // through its own `paste` event, which claiming would cancel. Main runs the menu's own `onPaste`.
  // The selection is left alone, as Edit -> Paste leaves it; the repaint the paste sends clears it,
  // as every frame does. BEFORE `actionForKey`, which returns null for the chord and would end this
  // listener unclaimed.
  if (pasteByChord(e)) return;
  const action = actionForKey(e);
  if (action === null) return;
  // SHIFT-INSERT IS THE GUI'S, NOT THE BROWSER'S (15d piece C1). A browser cannot read PRIMARY and
  // the gateway refuses `insertSelection` at decode with an `error` frame, which would blank the
  // canvas to show it. So in the browser the key is returned UNCLAIMED, BEFORE `preventDefault()`,
  // and the browser's own Shift-Insert behavior survives -- a `paste` event where it gives one,
  // which `forwardPaste` answers. The selection survives too, as for any unclaimed key. In the GUI
  // (`file:`) it is claimed and prevented, and then sent by its own arm below, ABOVE
  // `clearSelection()`. `test/renderer-imports.test.ts` pins this line above the `preventDefault()`.
  if (action.kind === 'insertSelection' && isBrowserPage(location.protocol)) return;
  // ESCAPE WITH NOTHING SELECTED IS NOT OURS (15d piece C2). `actionForKey` raises Unselect for it
  // knowing nothing of the selection; with none there is nothing to do, and claiming it would take
  // the browser's own Escape (leaving full screen, closing a dialog) for nothing. So it returns
  // UNCLAIMED, here, BEFORE `preventDefault()`. A real error or no frame yet has no selection either
  // (`onError` clears it), so both fall out here too. `test/renderer-imports.test.ts` pins the order.
  if (action.kind === 'selectionKey' && action.op === 'none' && selectedRect() === null) return;
  // preventDefault only for keys we CLAIMED, so shortcuts we do not use keep working and
  // Tab does not move focus out of the canvas.
  e.preventDefault();
  /*
    COPY IS INTERCEPTED HERE AND MUST NOT FALL THROUGH TO `clearSelection()`.

    `requestCopy` is an INTENT and not a wire action: `actionForKey` raises it from
    `Ctrl-Shift-C` / `Cmd-Shift-C` knowing only that keys were pressed, and this file is the only
    place that knows WHICH CELLS are selected. `copyByChord` consumes it, so the kind never reaches
    `sendAction`: with the selection's text prefetched it raises the browser's own `copy` event and
    `forwardCopy` sets the text synchronously (2026-11-02), and otherwise it falls back to
    `copySelection`, which turns it into the real `{kind:'copy', rect}` as before.

    THE ORDER OF THESE LINES IS THE BEHAVIOR. Every other claimed key clears the selection, because
    the screen is about to change and a highlight over changed text would offer a copy of something
    never seen. A copy changes NOTHING and is the one claimed kind that READS the selection -- so
    clearing first would destroy the rectangle a moment before building it, and the prefetched
    text with it (`clearSelection()` invalidates the cache). `copyByChord` would find nothing
    cached, and `copySelection` would find `anchor === null`, return false and copy nothing.
    Both paths read the selection, so the argument is unchanged by the cache. Moving this arm below
    `clearSelection()` STILL COMPILES AND STILL TYPECHECKS while silently breaking the gesture,
    which is why `test/renderer-imports.test.ts` pins the order in the built artifact.

    NO RESULT IS KEPT, unlike the global's boolean: `copyByChord`'s return (whether the copy was
    confirmed written, which only Cut needs) is dropped. A chord pressed with nothing selected is
    not worth a message -- the menu item needs to tell that from "copied" because a harness asserts
    on it; a keystroke has nobody to tell.

    A FRONT END THAT FORGOT THIS ARM FAILS LOUDLY RATHER THAN BEING SILENTLY INERT, which is why
    the kind has no handler downstream: `applyAction` THROWS on `requestCopy` and the web gateway
    refuses it at decode with a per-client `error` frame. The two-step shape here is the one
    `transferForm` already uses -- a renderer-side intent that becomes a different action -- and
    NOT `toggleKeypad`, which is a single kind terminally intercepted in main.
  */
  if (action.kind === 'requestCopy') { copyByChord(); return; }
  // SHIFT-INSERT IN THE GUI LEAVES THE SELECTION TOO, as x3270's insert-selection leaves it and as
  // the middle release (`mouseup` below) already does: it pastes at the cursor and reads nothing on
  // screen, so the frame the paste produces clears the highlight as every frame does, and a paste
  // that produces none (an empty PRIMARY, a refusal) leaves it and its prefetched copy text intact.
  // Sent here, ABOVE `clearSelection()`, for the same order-is-the-behavior reason as the copy arm;
  // `test/renderer-imports.test.ts` pins it.
  if (action.kind === 'insertSelection') { window.tn3270.sendAction(action); return; }
  // THE SELECTION KEYS (15d piece C2) -- Select All, Unselect, Shift-arrow growth and Cut -- are an
  // INTENT like `requestCopy`: the renderer owns the selection, so `selectionKey` consumes the kind
  // and only Cut's `cut` reaches `sendAction`. ABOVE `clearSelection()` for the copy arm's reason:
  // every one of them reads or keeps the selection, and clearing first would leave growth nothing
  // to grow and Cut nothing to copy. `test/renderer-imports.test.ts` pins it.
  if (action.kind === 'selectionKey') { selectionKey(action.op); return; }
  // ANY OTHER KEYSTROKE THAT DOES SOMETHING INVALIDATES THE SELECTION, for the reason above
  // (the three arms above are the exemptions: copy reads the selection, insert-selection leaves it,
  // and the selection keys are about it).
  //
  // AFTER the `action === null` return above, so a key we did NOT claim leaves the selection alone:
  // the Copy accelerator itself arrives as a keystroke, and clearing on unclaimed keys would wipe
  // the selection a moment before main asked for it. On macOS the Electron menu consumes that
  // accelerator before the page sees it, so it never reaches this listener at all; a browser has no
  // menu, and there `Ctrl-Shift-C` is CLAIMED and handled by the arm above. (Before 2026-10-27 it
  // was unclaimed on Linux and survived by not being in `actionForKey`'s table. It is in the table
  // now, so the selection survives a copy by the explicit exemption above and not by accident.)
  clearSelection();
  window.tn3270.sendAction(action);
});

/**
 * Claim `Ctrl-Shift-V` and ask main for Edit -> Paste, when `claimsPasteChord` says this is the
 * macOS GUI; false, touching nothing, otherwise. OUT OF THE LISTENER so that the listener's one
 * `e.preventDefault()` -- the claim every `actionForKey` result shares -- stays the first in its
 * text, which `test/renderer-imports.test.ts`'s order checks rely on; that file pins this call.
 */
function pasteByChord(e: KeyboardEvent): boolean {
  if (!claimsPasteChord(e, { browserPage: isBrowserPage(location.protocol), platform: window.tn3270.platform })) {
    return false;
  }
  e.preventDefault();
  window.tn3270.pasteChord?.();
  return true;
}

/*
  THE BROWSER'S OWN `Ctrl-V`, 2026-10-26.

  THE RULES AND THE SAFETY GATE ARE IN `forwardKeys.ts`, not here, and the gate is the reason this
  is a call rather than an inline `window.addEventListener('paste', ...)`. THIS FILE IS LOADED BY
  TWO FRONT ENDS -- `gui/index.html`'s `<script src="../canvas/dist/renderer.js">` tag pulls this
  same file into the Electron GUI, cited by tag because that document is five lines long -- and
  an ungated listener would raise `{kind:'paste'}` there, where nothing intercepts it and
  `applyAction` throws: MEASURED to FREEZE the main process event loop, not merely log. The
  injected `protocol` is what confines it to the web gateway. Read `forwardPaste`'s docstring
  before changing either side; it records what was measured and the invariant that keeps it true.

  `location.protocol` IS READ HERE AND PASSED IN, because this is the file that owns real browser
  globals -- the same division that keeps `forwardKeys.ts` testable under `environment: 'node'`.
*/
forwardPaste({
  on: (type, handler) => { window.addEventListener(type, handler as (e: Event) => void); },
  sendAction: (action) => { window.tn3270.sendAction(action); },
  protocol: location.protocol,
  clearSelection,
});

// THE BROWSER'S OWN COPY EVENT, `Cmd-C` on macOS, Edit > Copy, and `copyByChord`'s
// `execCommand('copy')`, 2026-11-02. It sets the prefetched text when there is some and falls back
// to `copySelection` when not. Same gate as paste; `forwardCopy`'s docstring says why it cancels
// the event only when text was set, and why `Ctrl-C` cannot reach it and so stays Clear.
// `cachedSelection` and `copySelection` are function declarations further down, and hoist;
// `copyHandled` is declared above, beside the selection, so nothing here touches a TDZ.
forwardCopy({
  on: (type, handler) => { window.addEventListener(type, handler as (e: Event) => void); },
  protocol: location.protocol,
  cached: cachedSelection,
  copySelection,
  onHandled: () => { copyHandled = true; },
  onCopied: () => { copyConfirmed = true; copiedFromCache(); },
});

/**
 * A copy just succeeded from the cache. If only a copy NOTICE is up, take it down and repaint the
 * screen -- the selection is still set, so its highlight draws -- so the operator can SEE that this
 * press worked where the last one failed. 2026-11-03. A real error is never painted over.
 *
 * CALLED INSIDE THE `copy` EVENT, after `setData` and `preventDefault`, and painting there is safe:
 * `paint` is plain synchronous canvas drawing that touches neither the event nor the selection
 * nor the cache, so the clipboard write the browser performs after the handler returns is
 * unaffected by it. Synchronous enough, too: the canvas commits at the next rendering
 * opportunity like any other paint. A glyph whose tint is not built yet is repainted by
 * `tintOf`'s own callback, but every tint was built when the screen was first drawn under the
 * current atlas (`onAtlas` drops them all, and the next paint rebuilds them).
 */
function copiedFromCache(): void {
  if (!errored || !noticeOnly || last === undefined) return;
  errored = false;
  noticeOnly = false;
  paint(last);
}

/**
 * A click on a keypad button.
 *
 * THE INVERSE OF THE DRAWING ARITHMETIC: the draw list is in scale-1 pixels and `paint` multiplies
 * by `scale` and adds the centering offset, so a click subtracts that offset and divides by the
 * scale. Getting it backwards puts the hit some multiple of the scale away from the finger, and at
 * scale 1 it would look correct -- which is why `browser-shot.mjs` runs at a size where the scale is
 * 1 and the click harness must not.
 *
 * `mousedown`, not `click`: the press highlight should appear under the finger, and a `click` only
 * arrives after release.
 *
 * `offsetX`/`offsetY` and NOT `clientX - getBoundingClientRect().left`, and the reason is NOT that
 * one is element-relative and the other is not: it is that `offsetX` and `at` are measured from the
 * SAME ORIGIN, the canvas's own box, so the expression has NO SCROLL TERM AT ALL to get wrong. The
 * web page really does scroll -- `paint` sizes the canvas to the drawing and
 * `web/static/index.html:10` is `overflow:auto` -- and the rect form would reach the same number
 * only because the rect moves with the scroll.
 *
 * Two things a reader will suspect, neither of which is a problem here. `devicePixelRatio`: the
 * backing store and the CSS box are 1:1 at any dpr, because `paint` assigns `canvas.width` from
 * `window.innerWidth`, which is already CSS pixels. A CSS `width`/`height` on the canvas WOULD break
 * this -- `offsetX` would be in CSS pixels of a stretched box and would need a
 * `canvas.width / rect.width` factor, as would the rect form -- and both pages style the canvas
 * `display:block` and nothing else. A `transform: scale()` is NOT that case: `offsetX` stays in the
 * element's own untransformed space, where the rect form does not, so there it is the better API
 * rather than an equally wrong one.
 *
 * Primary button only. `mousedown` fires for the right and middle buttons too, and a keypad that
 * sent `clear` or a PF key to a live host on a right-click -- while the context menu opened over
 * it -- would be a misfire the operator never asked for.
 */
/**
 * A mouse position in the canvas's own space to a SCREEN cell, or `null` if it is not on one.
 *
 * ## THE ARITHMETIC IS `hitTestAt`'s INVERSE, OFFSET AND ALL
 *
 * `paint` multiplies the scale-1 draw list by `scale` and adds the centering offset `at`, so going
 * back subtracts `at` and divides by `scale` -- exactly what `hitTestAt` did for a keypad button,
 * before the canvas keypad (and `hitTestAt` with it) was deleted in favor of a real HTML window.
 * The plan for this feature omitted the offset and divided only by the scale, which is correct ONLY
 * when the drawing exactly fills the viewport: `center` clamps at 0, so in a window wider than the
 * screen every selected cell would be shifted left by the margin, and at scale 1 in a tight window
 * it would look perfect -- the same trap `browser-shot.mjs` runs at scale 1 to expose.
 *
 * `offsetX`/`offsetY` for the reason the `mousedown` handler below documents at length: they and
 * the draw list's `at` are measured from the SAME origin, the canvas's own box, so the expression
 * has no scroll term at all to get wrong.
 *
 * ## THE BOUNDS COME FROM THE DRAW LIST'S REGIONS, NOT FROM A ROW COUNT
 *
 * A selection must cover the 3270 SCREEN and not the OIA or the keypad -- copying the operator
 * status line as if it were host data would be a lie about what is on the screen. The screen's
 * bottom edge is therefore whichever region starts first below it (`oia.y`, else `keypad.y`, else
 * the drawing's full height), which is how `drawlist.ts` computes them in the first place; deriving
 * it from `list.height` alone would include both. Columns come from `list.width`, which IS
 * `cols * cellWidth` by construction.
 */
function cellAt(offsetX: number, offsetY: number, list: DrawList): CellAddr | null {
  const size = screenSize(list);
  if (atlas === undefined || size === null) return null;
  const g = atlas.geometry;
  const within = { width: window.innerWidth, height: window.innerHeight };
  const scale = bestScale(list, within);
  const at = center(list, within, scale);
  const x = (offsetX - at.x) / scale;
  const y = (offsetY - at.y) / scale;
  if (x < 0 || y < 0) return null;
  const col = Math.floor(x / g.cellWidth);
  const row = Math.floor(y / g.cellHeight);
  if (col >= size.cols || row >= size.rows) return null;
  return { row, col };
}

/**
 * The SCREEN's size in cells, or `null` before an atlas. THE ONE COPY of the bound `cellAt`,
 * `__tn3270CellCenter` and the selection keys (Select All, growth's edges) share, so a selection
 * can never reach a cell a press could not. 15d piece C2.
 *
 * THE OIA IS STILL EXCLUDED, which is why the rows are not simply `list.height`: copying the
 * operator status line as if it were host data would be a lie about what is on the screen.
 * The keypad was a THIRD term here until 2026-10-06, so a selection drag could not run onto
 * it; it left the canvas, and a `?? list.keypad?.y` that can never fire is a reader trap.
 * `select.mjs` is what proves this simplification did not move the bound.
 */
function screenSize(list: DrawList): { rows: number; cols: number } | null {
  if (atlas === undefined) return null;
  const g = atlas.geometry;
  const screenBottom = list.oia?.y ?? list.height;
  return { rows: Math.floor(screenBottom / g.cellHeight), cols: Math.floor(list.width / g.cellWidth) };
}

/**
 * The cell the cursor is in, or `null` (no atlas, or no cell carries `cursor` -- a cursor address
 * off the screen). `drawList` marks exactly one SCREEN cell (the OIA's cells are all `cursor:
 * false`) and lays each out at `col * cellWidth`, `row * cellHeight`, so the division recovers it.
 * The same atlas-dependence as `cellAt`: between a font switch's atlas and its fresh frame `last`
 * is laid out in the old cell size, and both are wrong together until that frame lands.
 */
function cursorCell(list: DrawList): CellAddr | null {
  if (atlas === undefined) return null;
  const g = atlas.geometry;
  const c = list.cells.find((cell) => cell.cursor);
  if (c === undefined) return null;
  return { row: Math.round(c.y / g.cellHeight), col: Math.round(c.x / g.cellWidth) };
}

canvas.addEventListener('mousedown', (e) => {
  // ANY PRESS ON THE CANVAS DISMISSES A STATUS-LINE NOTICE, any button, before the refusals below:
  // a press the screen refuses (the OIA, past the last column) still says the operator moved on.
  dismissNotice();
  if (e.button === 2) { rightPress(e); return; }
  if (e.button !== 0) return;
  // Before the early returns: a refused press must not leave an older `press` for its release.
  press = null;
  // A LEFT PRESS ENDS A RIGHT EXTEND: one gesture at a time, and the press below replaces the
  // selection the extend was building anyway.
  right = null;
  // Read the module state ONCE: everything below must agree about which frame was clicked.
  const list = last;
  // A COPY NOTICE DOES NOT BLOCK A PRESS, A REAL ERROR DOES: the notice changed nothing on the
  // screen, so a press on it dismisses it and starts a drag as normal (`paint(list)` below, or the
  // returns, which leave the notice up only for a press off the screen region); a real error
  // still refuses, so the click cannot act on a session that is failing or gone.
  if ((errored && !noticeOnly) || list === undefined) return;
  // A SELECTION DRAG STARTS WHEN THE PRESS IS ON THE SCREEN. The keypad gets first refusal below,
  // so a press on a button is a button press and not the start of a selection -- and this cannot
  // be a separate listener for exactly that reason: two listeners would both act on one press.
  //
  // A PRESS OFF THE SCREEN REGION NOW DOES NOTHING, where it used to fall through to a keypad
  // hit test. `cellAt` returns null for the OIA row and for anything past the last column, and
  // there is no longer a second claimant for those pixels: the keypad left the canvas on
  // 2026-10-06. Nothing to send, so nothing to do.
  const cell = cellAt(e.offsetX, e.offsetY, list);
  if (cell === null) return;
  // THE LIGHT PEN TAKES THE PRESS WHOLE (15d piece B), sent on the PRESS as x3270's `<Btn1Down>`
  // binding is (x3270/fb-x3270:289). After the refusals above, so a real error refuses it like any
  // press. A press on the OIA (`cell === null`) is nothing here, where x3270 CLAMPS it to the last
  // row (`mouse_baddr`'s `BOUNDED_COL_ROW`, x3270/select.c:1033): the OIA is not host data, and a
  // click or a selection started there is nothing too.
  //
  // NO CLICK COUNT, NO SELECTION, NO RELEASE CLICK. `MouseSelect` is a separate action from
  // `SelectDown`, so x3270's count never sees this press, and its release does not reach
  // `SelectUp` either: that is bound `~Shift<Btn1Up>` (x3270/fb-x3270:207), and Shift is held.
  // Here `press` is already null (above), so the `mouseup` listener returns before
  // `clicks.release` and sends no click, and `mousemove` starts no drag; `clicks.press` is never
  // called, so a plain click soon after counts against the press BEFORE the light pen, as
  // x3270's `down_time` does. The selection is left alone, as `MouseSelect` leaves it.
  //
  // ONE DELIBERATE DIFFERENCE: release Shift before the button and x3270's `~Shift<Btn1Up>` DOES
  // run `SelectUp` -- a click, and a cursor move -- after the light pen. Ours sends nothing on that
  // release, whatever is held by then: one gesture, one action.
  //
  // NO `preventDefault`, so focus moves exactly as an ordinary press moves it. The canvas has no
  // `tabindex`, so a press on it blurs whatever was focused (a web transfer-form input, say) and
  // later keys reach the terminal; preventing the default kept the input focused. Nothing else
  // needed it: an ordinary press does not prevent it either, and the macOS menu is the
  // `contextmenu` listener's.
  //
  // A COPY NOTICE IS LIFTED, as any press on the screen lifts it: the operator must see the field
  // they are selecting, and a dropped or refused light pen sends back no frame to repaint it.
  if (isLightpenPress(e)) {
    if (errored) { errored = false; noticeOnly = false; paint(list); }
    window.tn3270.sendAction({ kind: 'lightpen', row: cell.row, col: cell.col });
    return;
  }
  // THE CLICK COUNT'S PRESS LEG, after the `cell === null` return because x3270's `SelectDown`
  // ignores a press off the screen widget too. `pressCleared` is read from the selection BEFORE
  // the lines below replace it, and only for a press that starts a new sequence -- x3270 unselects
  // and sets `click_unselected` only when `num_clicks == 0` (select.c:773-781), so the second press
  // of a double click on a selected word still counts. The highlight itself is still replaced by
  // every press, as it was before; only the click-1 suppression follows x3270.
  const first = clicks.press(e.timeStamp);
  pressCleared = first && selectedRect() !== null;
  pressGen += 1;
  // A NEW PRESS ON THE SCREEN REPLACES THE SELECTION, so its prefetched text dies with it. After
  // the `cell === null` return, matching the selection: a press on the OIA leaves both alone.
  copyCache.invalidate();
  anchor = cell;
  focus = cell;
  dragging = true;
  // `press.at` IS IN CLIENT COORDINATES FOR THE THRESHOLD, NOT `offsetX`, and the asymmetry with
  // `cellAt` above is deliberate. `offsetX` is relative to the EVENT'S TARGET, and the `mousemove`
  // that compares against this point is on the WINDOW: over the canvas its target is the canvas,
  // but over an overlay or the page margin it is that element, and the two `offsetX`s would be from
  // different origins. `clientX`/`clientY` are viewport-relative whatever the target, so the press
  // and every move are measured from one origin. (A scroll mid-drag would shift them by the scroll;
  // a drag of a few pixels does not scroll the page, and a drag long enough to is past the
  // threshold anyway.)
  press = { cell, at: { x: e.clientX, y: e.clientY }, gen: pressGen, dragged: false };
  moved = false;
  errored = false;
  noticeOnly = false;
  paint(list);
});

/**
 * The RIGHT press: x3270's `<Btn3Down>: StartExtend` (15d piece C2), in BOTH front ends by the
 * user's decision. The selection grows to the pressed cell, each axis by `extendRect`'s nearer-end
 * rule, from the selection as it is or, with none, from the cursor cell. The `mousemove` listener
 * keeps extending while the button is held, and the right `mouseup` prefetches and announces it,
 * as a finished left drag does.
 *
 * THE SAME REFUSALS AS A LEFT PRESS: a real error, no frame yet, or a press off the screen region.
 * A copy notice is lifted (`showSelection` repaints over it). Also refused while a LEFT press is in
 * progress, which owns the gesture until its release.
 *
 * NOT A CLICK: `clicks.press` is never called and `pressCleared` is not touched, so x3270's count
 * goes on as if the right button had not been pressed, as `StartExtend` leaves `num_clicks` alone.
 *
 * BUT IT BUMPS `pressGen`, deliberately: a double click's `onSelect` answer that is still in flight
 * would otherwise land after this press and REPLACE the extended selection with the word. This press
 * is newer than that click, so its answer is the stale one -- which is exactly what `pressGen` is
 * for. Nothing else reads it: a left click carries the CURRENT value when it is sent, so the next
 * left press simply bumps from here.
 */
function rightPress(e: MouseEvent): void {
  const list = last;
  if ((errored && !noticeOnly) || list === undefined || press !== null) return;
  const cell = cellAt(e.offsetX, e.offsetY, list);
  if (cell === null) return;
  const base = selectedRect();
  const cursor = cursorCell(list);
  if (base === null && cursor === null) return;
  pressGen += 1;
  // `cursor ?? cell` only satisfies the type: `extendRect` reads the cursor only when `base` is null,
  // and then `cursor` is non-null by the return above.
  right = { base, cursor: cursor ?? cell };
  showSelection(extendRect(base, cell, right.cursor));
}

/*
  THE CONTEXT MENU IS SUPPRESSED ON THE SCREEN CANVAS, ALWAYS (15d piece C2): the right button now
  extends the selection in both front ends (user decision, `rightPress` above), and a menu opening
  over the cells being extended -- on the press in Linux and macOS browsers -- would take the pointer
  and the release. This subsumes the Ctrl-Shift case it used to be limited to: a macOS Ctrl-click is
  a secondary click, and Chromium fires `contextmenu` for it, which would have opened a menu over
  the light pen's selection. MEASURED by hand on macOS 2026-12-24 for that case: with the prevent,
  no menu opens in the GUI, Chrome or Safari; Firefox shows its own menu and never delivers the
  press, which no listener here can change. (Firefox forces its menu whenever Shift is held, which
  is likely the cause; a plain right-click there is unmeasured.) Only the canvas:
  the page around it (the web overlay, the transfer form) keeps its menu. The only `contextmenu`
  listener in the renderer and the GUI.
*/
canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); });

/**
 * End a drag, and the press with it.
 *
 * `mouseup` ON THE WINDOW covers a release outside the canvas, and outside the window too:
 * Chromium takes native mouse capture on `mousedown`, so the release is still delivered here.
 * `blur` covers what capture cannot -- focus lost mid-drag by Alt+Tab, an X grab, a lock screen or
 * a native context menu. Without both, `dragging` would latch on and every later `mousemove` would
 * keep extending a selection with no button held. `press` ends here too, so a `blur` mid-press
 * cancels the click as well as the drag: the release that follows finds no press and sends nothing.
 *
 * THE SELECTION ITSELF SURVIVES, deliberately: the operator presses Copy after releasing the
 * mouse, so clearing it here would make every copy impossible. Only the drag ends.
 *
 * IT USED TO CLEAR A KEYPAD PRESS HIGHLIGHT TOO, which is why it was called `release` and why it
 * returned early when no button was held -- a shape that once made `dragging = false` dead code
 * when it was appended after that guard. The keypad left the canvas on 2026-10-06 and the guard
 * went with it, leaving `dragging = false` -- and, since 2026-12-22, `press = null`.
 */
function release(): void {
  dragging = false;
  press = null;
  // The right extend too (15d piece C2): a `blur` mid-extend must not leave every later move
  // extending with no button held. Its selection survives, as the left drag's does.
  right = null;
}

/**
 * A drag that ENDED ON A REAL RECTANGLE asks the gateway for its text, so a later copy event can
 * set it synchronously. 2026-11-02. Only on `mouseup`: `blur` also releases, but nobody selected
 * anything by switching windows, and a drag cut short that way just leaves the cache empty -- every
 * gesture then falls back. A plain click (a press that never passed the drag threshold) asks for
 * nothing; a drag within one cell asks for that one character.
 *
 * RETURNS AT ONCE WHERE THE BRIDGE HAS NO `fetchSelection`, which is the Electron GUI: its preload
 * supplies only the four required functions, so there nothing is ever asked for or cached.
 *
 * THE `catch` IS LOAD-BEARING. `fetchSelection` rejects when the socket closes and when a newer
 * request supersedes it, and an unhandled rejection is this repo's most-recorded silent failure.
 * A failed prefetch leaves the cache empty, and every gesture then falls back -- so nothing is
 * painted here.
 */
function prefetchSelection(): void {
  const fetchSelection = window.tn3270.fetchSelection;
  // NOT WHILE A REAL ERROR IS UP: `onError` cleared the selection, and nothing on screen to copy.
  // A copy NOTICE does not block it -- it keeps the selection, and the mousedown that began this
  // drag has already dismissed it.
  if ((errored && !noticeOnly) || fetchSelection === undefined) return;
  const rect = selectedRect();
  if (rect === null) return;
  const gen = copyCache.begin(rect);
  fetchSelection.call(window.tn3270, rect)
    .then((text) => { copyCache.accept(gen, text); })
    // `reject` ends `pending`, so the browser's unconfirmed Cut knows to ask again (15d piece C2).
    .catch(() => { copyCache.reject(gen); /* the cache stays empty; every gesture falls back */ });
}

// PRIMARY BUTTON ONLY, FIRST: a right- or middle-button release must not end a left press.
//
// `press`, `dragging` AND `moved` ARE READ BEFORE `release()` CLEARS THEM. Only a release that ends
// a press THIS PAGE started does anything: a press off the screen region, on an overlay or outside
// the window never set `press`, and a stray `mouseup` after a `blur` finds it null.
//
// A DRAG prefetches and announces its selection only if the selection is still there (`dragging`
// and `moved`): a frame mid-drag cleared it, and then there is nothing to select. Either way a
// drag is never a click.
//
// ANYTHING ELSE IS A CLICK, even when a frame cleared the selection mid-press -- `press` is the
// mouse's own record and survives it. AT THE PRESS CELL: x3270's `SelectUp` reads the RELEASE
// position, but without a drag the pointer stayed within the threshold of the press, a few pixels,
// so the press cell is the same cell or its neighbor across a boundary the operator straddled, and
// it is the one the operator aimed at. NOT OVER A REAL ERROR: `onError`'s `clearSelection()` used to
// stop a click reaching a failing session by ending `dragging`; `press` survives that, so the guard
// is explicit. `e.timeStamp` is milliseconds and monotonic within the page, which is all the 300 ms
// interval needs. `pressCleared` is consumed whatever the outcome, as x3270 clears
// `click_unselected` at the end of `SelectUp`.
window.addEventListener('mouseup', (e) => {
  // THE RIGHT RELEASE ENDS AN EXTEND and finishes it as a left drag is finished (15d piece C2).
  // `right` is null when a frame, a blur or a left press already ended it: nothing to announce.
  if (e.button === 2) {
    const r = right;
    right = null;
    if (r !== null) { prefetchSelection(); announceSelected(); }
    return;
  }
  if (e.button !== 0) return;
  const p = press;
  const ended = dragging;
  const wasDrag = moved;
  const cleared = pressCleared;
  pressCleared = false;
  release();
  if (p === null) return;
  if (p.dragged) {
    if (ended && wasDrag) { prefetchSelection(); announceSelected(); }
    return;
  }
  const n = clicks.release(e.timeStamp);
  if (n === 1 && cleared) return;
  if (errored && !noticeOnly) return;
  window.tn3270.sendAction({ kind: 'click', row: p.cell.row, col: p.cell.col, clicks: n, gen: p.gen });
});

/*
  THE MIDDLE RELEASE PASTES THE SELECTION, IN THE GUI ONLY (15d piece C1): x3270's
  `<Btn2Up>: insert-selection(PRIMARY)` (x3270/fb-x3270:204), Alt or Meta for `-nomargin`
  (`insertSelectionRelease`). In the browser nothing is registered to act: the gateway refuses the
  action, and the browser's own middle-click paste (Linux), where it gives one, reaches
  `forwardPaste` as a `paste` event. Gated per event rather than by not registering, which would
  be no different here: `location.protocol` cannot change under a loaded document.

  ON THE CANVAS, not the window like the primary `mouseup` above: there is no press to end and no
  capture to follow, so a release elsewhere is simply not a paste. `offsetX` is the canvas's own,
  as `cellAt` needs. THE SAME REFUSALS AS A PRESS: a real error, no frame yet, or a release off the
  screen region (the OIA is not where anything goes).

  THE SELECTION IS LEFT ALONE, as x3270's insert-selection leaves it; the frame the paste produces
  clears it, as every frame does. A COPY NOTICE IS LIFTED, as the light pen lifts it: an empty
  PRIMARY or a refused paste sends back no frame to repaint over it.

  NO `preventDefault` ON THE MIDDLE `mousedown`, deliberately, until a harness measures a need. The
  one native act a middle press could raise in Electron is a `paste` event (measured 2026-10-26,
  `forwardPaste`'s docstring), and the GUI installs no `paste` listener at all. Chromium's
  middle-click autoscroll (Windows) starts only over something scrollable, and `gui/index.html`
  sets `overflow:hidden` on `html,body`. MEASURED on Linux, 2026-12-24 (`gui/scripts/paste.mjs`,
  Electron 44 under Xvfb): the press raises ONE native `paste` event on the document (and an
  `auxclick`), no scroll and no DOM selection, and the host's record holds the paste exactly once
  -- the `paste` is inert because nothing listens. Widening `forwardPaste`'s `file:` gate would
  give it a listener (not measured); rerun that harness then, whose record check sees a double.
*/
canvas.addEventListener('mouseup', (e) => {
  if (isBrowserPage(location.protocol)) return;
  const r = insertSelectionRelease(e);
  if (r === null) return;
  const list = last;
  if ((errored && !noticeOnly) || list === undefined) return;
  if (cellAt(e.offsetX, e.offsetY, list) === null) return;
  if (errored) { errored = false; noticeOnly = false; paint(list); }
  window.tn3270.sendAction({ kind: 'insertSelection', margin: r.margin });
});

/**
 * Make `rect` the selection and draw it, WITHOUT prefetching or announcing it: a right extend in
 * progress is not finished yet. The left drag's `mousedown` sets its own state; everything that
 * selects a whole rectangle at once goes through here. 15d piece C2.
 *
 * A COPY NOTICE IS LIFTED, as a press or a new atlas lifts it: the screen is repainted over it, and
 * `errored` left set under a visible screen would refuse the next click and prefetch. Every caller
 * has already refused a REAL error.
 */
function showSelection(rect: CellRect): void {
  anchor = { row: rect.top, col: rect.left };
  focus = { row: rect.bottom, col: rect.right };
  moved = true;
  copyCache.invalidate();
  errored = false;
  noticeOnly = false;
  if (last !== undefined) paint(last);
}

/**
 * A FINISHED selection of `rect`: drawn, prefetched and announced, exactly as a finished drag is.
 * `onSelect`'s answer, Select All and Shift-arrow growth. 15d piece C2, factored out of `onSelect`.
 */
function setSelection(rect: CellRect): void {
  // A FINISHED selection ends any right extend, so the extend's next move cannot overwrite a Select
  // All or a Shift-arrow made while the button was held. Here and not in `showSelection`, which the
  // extend itself uses on every move.
  right = null;
  // AND ANY HELD LEFT DRAG, for the same reason (15d C2 review): a Select All, a Shift-arrow or a
  // double-click's answer made while the left button is down replaces the drag, so its next move
  // must not overwrite the selection. `press` is left alone: the release still ends the press,
  // and finds `dragging` false, so it neither re-prefetches nor re-announces.
  dragging = false;
  showSelection(rect);
  prefetchSelection();
  announceSelected();
}

/** A finished selection, for PRIMARY on the Linux GUI. Every other front end ignores the action. */
function announceSelected(): void {
  const rect = selectedRect();
  if (rect !== null) window.tn3270.sendAction({ kind: 'selected', rect });
}

/**
 * A double- or triple-click's answer, treated exactly as a finished drag: highlighted, prefetched
 * and announced. Dropped when it answers an older press than the latest (`pressGen`), when a real
 * error is up, or before any frame.
 *
 * REGISTERED AT MODULE LOAD, BELOW EVERYTHING IT READS: `copyCache`, `pressGen`, `errored`,
 * `noticeOnly` and `last` are declared above this line, and `paint`, `prefetchSelection` and
 * `announceSelected` are hoisted function declarations, so even a bridge that answered during
 * registration would find no binding in its temporal dead zone. (Optional chaining guards only a
 * missing `onSelect`, never a TDZ.) OPTIONAL, like `onFlash`, so a bridge without it still loads
 * the page and simply never selects a word.
 */
window.tn3270.onSelect?.((rect, forGen, url) => {
  if (forGen !== pressGen || (errored && !noticeOnly) || last === undefined) return;
  setSelection(rect);
  // SELECT URL, IN THE BROWSER ONLY (15d piece C2). In the GUI main opens the URL itself, so one
  // arriving on `file:` is ignored. AFTER the guards above, so a stale answer opens nothing.
  if (url !== undefined && isBrowserPage(location.protocol)) openUrl(url);
});

/**
 * Open a Select URL's URL in a new tab, or say it was blocked.
 *
 * NOT `window.open(url, '_blank', 'noopener')`, whose `null` would mean nothing: the HTML standard's
 * window open steps RETURN NULL WHENEVER `noopener` IS SET (steps 17-18 of "window open steps",
 * html.spec.whatwg.org), opened or not, so a blocked popup could not be told from an opened one.
 * Without it the return is the new window's `WindowProxy`, or `null` when the browser failed to open
 * one -- "for example because it was blocked by a browser popup blocker" (MDN, `Window.open`). The
 * opener is then severed by hand: the `opener` setter, given null, sets the new browsing context's
 * opener to null (HTML standard, `dom-opener`), so the opened page cannot reach or navigate this one.
 * It is still the initial same-origin `about:blank` at this moment, so the setter is allowed.
 *
 * THIS RUNS FROM A SOCKET MESSAGE, not an input event, so it relies on the click's TRANSIENT USER
 * ACTIVATION still being live when the answer lands (Chromium's lasts a few seconds). A slow answer,
 * or a browser that requires the call inside the event itself, gets the notice -- which names the
 * URL, so the operator can still copy it by hand.
 *
 * THE NOTICE IS A STATUS-LINE NOTICE (`showNotice`), since 2026-12-27: nothing on the screen
 * changed, so the selection stays visible beside it and the next press or keystroke dismisses it.
 * It was a copy notice (`paintMessage`) before, which covered the selection it left intact. A long
 * URL is truncated at its end on one line (`fitNotice`); the selection still names the whole URL,
 * so the operator can copy it by hand.
 */
function openUrl(url: string): void {
  // Defense in depth: the gateway sends only http(s), but a `javascript:` URL would run as this page.
  if (!/^https?:\/\//i.test(url)) return;
  const w = window.open(url, '_blank');
  if (w === null) {
    showNotice(`popup blocked: ${url}`);
  } else {
    w.opener = null;
  }
}
window.addEventListener('blur', release);

/**
 * Extend the selection while the button is held.
 *
 * ON THE WINDOW AND NOT THE CANVAS, matching `mouseup` above: Chromium takes native mouse capture
 * on `mousedown`, so a drag that leaves the canvas still reports here, and a selection that stopped
 * growing at the canvas edge would be a surprise. `cellAt` returns null off the screen region, and
 * the null is IGNORED rather than ending the drag -- dragging out over the keypad and back must
 * keep the selection the operator was building.
 */
window.addEventListener('mousemove', (e) => {
  // THE RIGHT EXTEND (15d piece C2), re-derived from the press-time state on every move, so moving
  // back shrinks it again as x3270's `MoveSelect` does. Off the screen region it holds, as a left
  // drag does; it repaints only when the rectangle changed. A left press cannot be in progress here:
  // `rightPress` refuses during one, and a left press ends the extend.
  const r = right;
  if (r !== null) {
    // A RELEASE WE NEVER SAW (outside the window, with no `blur` -- capture does not always follow):
    // no right button is held any more, so the extend ends here, FINISHED as the release would have
    // finished it, prefetched and announced -- the operator let go, and the rectangle on screen is
    // the one they chose. The left drag is not changed by this.
    if ((e.buttons & 2) === 0) {
      right = null;
      prefetchSelection();
      announceSelected();
      return;
    }
    const list = last;
    if (list === undefined) return;
    const cell = cellAt(e.offsetX, e.offsetY, list);
    if (cell === null) return;
    const next = extendRect(r.base, cell, r.cursor);
    const now = selectedRect();
    if (now !== null && now.top === next.top && now.left === next.left
      && now.bottom === next.bottom && now.right === next.right) return;
    showSelection(next);
    return;
  }
  const p = press;
  if (p === null) return;
  // THE THRESHOLD FIRST, BEFORE EVERY RETURN BELOW, because each would skip it: the same-cell
  // return is exactly the case a one-character drag lives in, the off-screen one is a drag that has
  // plainly moved, and `!dragging` is a press whose selection a frame cleared, which is still a drag
  // and not a click. Latched -- moving back to the press point does not undo a drag, as it does not
  // in a browser's own text selection. `clientX`/`clientY`, matching `press.at`.
  let crossed = false;
  if (!p.dragged && movedPastThreshold(p.at, { x: e.clientX, y: e.clientY })) {
    p.dragged = true;
    // x3270's `SelectMotion` zeroes the click count: a drag is never part of a double click.
    clicks.dragged();
    if (dragging) { moved = true; crossed = true; }
  }
  if (!dragging) return;
  const list = last;
  if (list === undefined) return;
  const cell = cellAt(e.offsetX, e.offsetY, list);
  if (cell === null) { if (crossed) paint(list); return; }
  // Repaint ONLY when the cell actually changed -- or when this move is the one that turned the
  // press into a drag, which is what makes a one-cell selection's highlight appear. A mousemove
  // fires per pixel, and repainting the whole canvas 14 times per cell crossed is work the
  // highlight cannot show.
  if (!crossed && focus !== null && focus.row === cell.row && focus.col === cell.col) return;
  focus = cell;
  paint(list);
});

// A RESIZE REDRAWS WHAT IS SHOWN. While a message is up (`errored`) that is the MESSAGE, re-wrapped
// to the new size, and `noticeOnly` is left as it was (`paintMessage` does not touch it), so a copy
// notice stays a notice and a real error stays an error. Painting `last` here instead erased the
// message with `errored` still set: the click guard stayed up over a visible screen, and the GUI's
// main kept refusing View commands (`messageUp`) with no message left to explain it. 2026-12-01.
window.addEventListener('resize', () => {
  if (errored && messageText !== undefined) paintMessage(messageText);
  else if (last !== undefined) paint(last);
});

/**
 * Copy the current selection, or do nothing and say so.
 *
 * THE ONLY PLACE IN THIS FILE THAT BUILDS A COPY ACTION'S RECTANGLE, and it must stay that way.
 * There are now THREE callers -- the `window.__tn3270Copy` global below, `copyByChord` (the keydown
 * listener's `requestCopy` arm, as its fallback) and `forwardCopy`'s `copy` listener (also as its
 * fallback) -- and the empty-selection rule, the normalization and the action's shape are one
 * decision each. (`prefetchSelection` and `cachedSelection` normalize too, but to key the cache,
 * not to send a copy.) A second copy of this body is a second place for them to drift.
 *
 * NAMED AND HOISTED rather than assigned to a `const`: the keydown listener's arm sits ~200 lines
 * ABOVE this declaration, which a `const` arrow would put in its temporal dead zone at module
 * load. Nothing calls it at load today, so the arrow would also work -- it is declared this way so
 * that it keeps working, matching `clearSelection` above.
 *
 * IT SENDS THE RECTANGLE AND NOT THE TEXT, which is forced rather than chosen: this file only ever
 * sees a `DrawList`, whose cells carry a CG-order atlas glyph and NO character. Main holds
 * `resolve(snapshot)`, where `text` and `hidden` both live, so main extracts.
 *
 * RETURNS A BOOLEAN so the harness and the menu can tell "nothing was selected" from "copied",
 * rather than both looking like silence. Main's Copy handler calls this through
 * `executeJavaScript`; a false means the operator pressed Copy with no selection, which is not an
 * error worth a message.
 *
 * IT DOES NOT CLEAR THE SELECTION, which is the contract the keydown arm depends on -- see that
 * arm's comment. A copy leaves the screen untouched, so the highlight it just read is still an
 * honest description of what is on it, and an operator who copies twice gets the same text twice.
 *
 * THAT LAST SENTENCE WAS MACHINE-CHECKED FROM 2026-10-27 UNTIL THE PREFETCH LANDED, 2026-11-02:
 * `web/scripts/browser-clicks.mjs`'s `webCopy` presses the real chord TWICE over two different
 * clipboard sentinels with no second drag. MEASURED then on the mutant that adds a
 * `clearSelection()` AFTER this call inside the arm: all 2614 unit tests passed and `webCopy` was
 * the only failure. IT NO LONGER EXERCISES THIS FUNCTION: with the text prefetched, both presses
 * take `copyByChord`'s synchronous path and never call `copySelection()`, so what `webCopy` now
 * checks is that the CACHED path keeps the selection. `webCopyFallback` covers THIS function: it
 * holds the prefetch so the cache is empty and presses the chord twice with no re-drag. MEASURED
 * 2026-11-03 on a `clearSelection()` added after the `sendAction` below: `webCopyFallback` fails
 * on its second press, and it is the only check that does. NO UNIT TEST CAN REACH IT -- this file touches `window` at module load, so nothing
 * imports it -- and `test/renderer-imports.test.ts`'s order pin does not cover it either.
 */
function copySelection(): boolean {
  const rect = selectedRect();
  if (rect === null) return false;
  window.tn3270.sendAction({ kind: 'copy', rect });
  return true;
}

/** The prefetched text for the CURRENT selection, or `undefined`. */
function cachedSelection(): string | undefined {
  const rect = selectedRect();
  return rect === null ? undefined : copyCache.take(rect);
}

/**
 * `Ctrl-Shift-C` / `Cmd-Shift-C`. 2026-11-02.
 *
 * WITH TEXT CACHED, raise the browser's own `copy` event with `execCommand('copy')`, inside this
 * keystroke's activation, so `forwardCopy` can set the text synchronously -- which is what makes
 * the chord work at a plain-`http` LAN address. MEASURED in a non-secure Chromium page (Electron
 * 44): the event fires `isTrusted` and its data lands on the OS clipboard; without a user gesture
 * `execCommand('copy')` returns false and nothing happens. `execCommand` is deprecated but has no
 * replacement for raising a copy event from script.
 *
 * FALLS BACK to `copySelection()` -- the async path -- when nothing is cached, when `execCommand`
 * throws or is ignored, or when the event never reached `forwardCopy`'s listener. So a browser
 * that ignores the call still copies, exactly as it did before this. THE SIGNAL IS `copyHandled`,
 * NOT `execCommand`'s RETURN VALUE: that says whether a copy command ran, not whether our listener
 * took it.
 *
 * ONLY WITH TEXT CACHED, and that is not an optimization. The cache is filled only where the bridge
 * has `fetchSelection` (the web gateway), so in the Electron GUI this never calls `execCommand` at
 * all, and the page's default copy of an empty DOM selection never runs there.
 *
 * THE RESIDUAL RISK, NOT YET MEASURED. `copyHandled` says the `copy` EVENT reached our listener,
 * not that the browser then honored the data it set. A browser that dispatches the event but
 * refuses the clipboard write -- Firefox and Safari are unmeasured -- leaves `copyHandled` true, so
 * this returns without falling back and that copy is lost SILENTLY. The live pass is what will
 * tell; if it happens, the fix belongs here, not in `forwardCopy`.
 *
 * RETURNS THE TEXT ONLY WHEN IT WAS CONFIRMED WRITTEN -- `forwardCopy` set it with `setData` and
 * canceled the event, inside this call (`copyConfirmed`, from its `onCopied`) -- and `undefined`
 * otherwise (the text, not `true`, since the 15d C2 review: the browser's `cut` carries it, so the
 * gateway can refuse to blank a screen that no longer says it):
 * when it fell back here, when nothing was selected, and when the listener took the event
 * (`copyHandled`) but itself fell back because there was no `clipboardData` or no text. A fallback's
 * result is not known here: it arrives later, and on a plain-`http` page it may be a failure. Read
 * by the browser's Cut, which must not blank what it cannot be sure it copied; the chord ignores it.
 * `copyHandled` keeps its own meaning -- "do not run a SECOND fallback" -- for both.
 */
function copyByChord(): string | undefined {
  const cached = cachedSelection();
  if (cached !== undefined) {
    copyHandled = false;
    copyConfirmed = false;
    try { document.execCommand('copy'); } catch { /* fall through to the fallback */ }
    if (copyHandled) return copyConfirmed ? cached : undefined;
  }
  copySelection();
  return undefined;
}

/**
 * A selection key (15d piece C2): the keydown listener's `selectionKey` arm and
 * `__tn3270SelectionKey` (the GUI's Edit menu) both end here, so the menu does what the key does.
 *
 * THE SAME REFUSALS AS A PRESS: nothing while a real error is up or before any frame. A copy notice
 * is lifted by whatever repaints.
 *
 * `none` (Escape, x3270's Unselect): with nothing selected nothing happens -- the keydown listener
 * has already returned that key UNCLAIMED before reaching here. `all`: the whole screen, not the OIA.
 * `up`/`down`/`left`/`right` (Shift-arrows, x3270's KybdSelect): one cell, from the cursor cell when
 * nothing is selected; `growRect`'s null (nothing selected and at an edge) changes nothing.
 *
 * `cut` (x3270's Cut): COPY FIRST, THEN BLANK, on the one ordered channel. `copyByChord` reads the
 * selection SYNCHRONOUSLY on both its paths -- the cached path's `execCommand('copy')` dispatches the
 * `copy` event and `forwardCopy` sets the cached text before `execCommand` returns, and the fallback
 * `copySelection()` sends `{kind:'copy', rect}` before `cut` -- so the copy has taken what it needs
 * before the `clearSelection()` below invalidates the cache. `cut` itself ONLY blanks
 * (`Session.cut`), in main or the gateway.
 *
 * CUT MUST NEVER LOSE TEXT, SO IN THE BROWSER IT BLANKS ONLY AFTER A CONFIRMED COPY (user rule).
 * The browser's copy is confirmed only on `copyByChord`'s cached path, which sets the text inside
 * the keystroke. Its fallback is asynchronous, and on a plain-`http` page the clipboard write can
 * FAIL AFTER THE FACT (`onCopyFailed`) -- by which time a `cut` sent alongside would already have
 * blanked the cells, and the operator's text would be on neither the screen nor the clipboard. So
 * without the cached path the copy still runs (the clipboard gets the text if it can), but `cut` is
 * NOT sent, the selection is KEPT (so the prefetch in flight can land and a second press takes the
 * cached path), and `CUT_NOT_CONFIRMED` goes on the status line (`showNotice`), the screen and the
 * selection still drawn under it. A prefetch answered with '' also confirms (15d C2 review: nothing
 * to lose), with no copy made. A confirmed browser `cut` CARRIES THE TEXT COPIED (`text`), and the
 * gateway blanks only if the screen still copies as exactly that (`applyCut`'s `screen changed`):
 * the prefetch is older than the keystroke, and a host write can land in between. In the
 * GUI (`file:`) nothing is withheld: its cache is never filled, so `copyByChord` always falls back,
 * and main's `clipboard.writeText` is synchronous in main and cannot fail after the fact -- the GUI
 * always copies, cuts and clears. Pinned in `test/renderer-imports.test.ts`.
 *
 * THE `clearSelection()` AFTER THE SEND IS A REQUIRED GUARD, NOT TIDINESS. On Linux and Windows the
 * GUI's Edit-menu accelerator Ctrl+Shift+X will probably fire ALONGSIDE this keydown (see the
 * comment above `copyAccelerator` in `gui/src/menu.ts`: unmeasurable here, and the analogous paste
 * chord was measured to fire both). A second cut while the first's cells are being blanked would
 * copy those BLANKS over the clipboard that just received the text. With the selection cleared, the
 * second one finds nothing selected and does nothing. The frame the blanking produces would clear it
 * anyway; this makes it not wait for that frame. Pinned in `test/renderer-imports.test.ts`.
 */
function selectionKey(op: SelectionOp): void {
  const list = last;
  if ((errored && !noticeOnly) || list === undefined) return;
  const size = screenSize(list);
  if (size === null) return;
  if (op === 'none') {
    if (selectedRect() === null) return;
    clearSelection();
    errored = false;
    noticeOnly = false;
    paint(list);
    return;
  }
  if (op === 'all') { setSelection(allRect(size.rows, size.cols)); return; }
  if (op === 'cut') {
    const rect = selectedRect();
    if (rect === null) return;
    // AN EMPTY COPY IS CONFIRMED (15d C2 review): a selection that copies as '' -- blanks, or
    // hidden cells, which copy as spaces and trim away -- loses nothing when blanked, and the GUI
    // cuts it too (its copy of '' leaves the clipboard alone, as the gateway's does). The cache does
    // not hold '', so without this every press here said "press Cut again". No copy is made.
    const copied = copyCache.answeredEmpty(rect) ? '' : copyByChord();
    if (isBrowserPage(location.protocol) && copied === undefined) {
      // ASK AGAIN unless an answer is still coming: a rejected or never-made prefetch would
      // otherwise leave every later press unconfirmed, and "press Cut again" a loop.
      if (!copyCache.pending(rect)) prefetchSelection();
      showNotice(CUT_NOT_CONFIRMED);
      return;
    }
    // A PENDING "press Cut again" IS NOW FALSE, so it goes (15d C2 review). It is normally gone
    // already -- this keystroke's `dismissNotice` took it down -- but not when it was never drawn,
    // or was covered by a "copy failed" message since (`noticeDrawn` false): `paint` below would
    // then draw it over the cut it denies. ONLY THIS NOTICE: any other is still a true report of
    // something that happened, unseen, and the gateway's own answer to this cut replaces it anyway.
    if (notice === CUT_NOT_CONFIRMED) notice = null;
    // `text` ONLY WHEN THE BROWSER COPIED IT: the gateway refuses to blank unless the screen still
    // says it. The GUI's renderer has none to send (main copies, and cuts, the current screen).
    window.tn3270.sendAction(copied === undefined ? { kind: 'cut', rect } : { kind: 'cut', rect, text: copied });
    clearSelection();
    errored = false;
    noticeOnly = false;
    paint(list);
    return;
  }
  const cursor = cursorCell(list);
  if (cursor === null) return;
  const next = growRect(selectedRect(), op, cursor, size.rows, size.cols);
  if (next !== null) setSelection(next);
}

/**
 * The global, unchanged in NAME, SIGNATURE and BEHAVIOR.
 *
 * A `window` GLOBAL, NOT A FIFTH BRIDGE FUNCTION -- `bridgecore.ts` records that a fifth function
 * means the renderer has stopped being shared between Electron and the browser, and both hosts get
 * a global for free because both load this file. Same mechanism `__tn3270ButtonCenter` used,
 * before it was deleted (see the note below).
 *
 * TWO CALL SITES DEPEND ON IT, BOTH IN ELECTRON, and it is a one-line delegation precisely so
 * that the extraction above cannot change what either observes. CITED BY NAME AND NEVER BY LINE,
 * for the reason `test/keys.test.ts` gives where it does the same ("Cited by its words and not by
 * a line number, which the new branch above would have shifted anyway") -- and the reason is not
 * hypothetical here, it is this file's own history: these two were written as `gui/src/main.ts:1020`
 * and `:1747` in `9a6e53e`, and `4d56edb` -- the VERY NEXT COMMIT in the same series -- inserted 41
 * lines above both and silently made them `:1038` and `:1861`. A citation that cannot survive its
 * own feature branch should not be written as a number.
 *
 *  - `gui/src/main.ts`'s menu Copy handler, the `onCopy:` arm of its `buildMenuTemplate` call,
 *    which invokes this through `executeJavaScript('window.__tn3270Copy && window.__tn3270Copy()')`.
 *  - `gui/src/main.ts`'s `TN3270_GUI_SELECT` test seam, the `const copied = await
 *    win.webContents.executeJavaScript('window.__tn3270Copy()')` line -- the route
 *    `gui/scripts/select.mjs` drives, which is NOT the menu.
 *
 * IT WAS THREE UNTIL 2026-10-27, and the third leaving is the point rather than a tidy-up.
 * `web/scripts/browser-clicks.mjs` used to evaluate this global, because the browser had no copy
 * gesture to drive; its `webCopy` check now presses the real `Ctrl-Shift-C` instead, so it covers
 * the keydown arm above and `actionForKey`'s branch as well as this body.
 *
 * SO THIS GLOBAL'S ONLY HARNESS IS NOW `select.mjs`, which is adequate but is a narrower claim
 * than it used to be: nothing in a BROWSER exercises it any more. That is correct -- a browser has
 * no Edit menu to reach it from -- but it means a change to this line is covered by the Electron
 * harness alone.
 */
(window as unknown as { __tn3270Copy: () => boolean }).__tn3270Copy = (): boolean => copySelection();

/**
 * The selection keys' global, beside `__tn3270Copy` and for its reason (15d piece C2): main's Edit
 * menu (Select All, Unselect, Cut) calls it through `executeJavaScript`, as Edit > Copy calls
 * `__tn3270Copy`, and a `window` global is not a fifth bridge function. It does exactly what the key
 * does -- `selectionKey` is that arm's body -- less the claim question, which a menu has no browser
 * default to lose: an Unselect with nothing selected simply does nothing.
 */
(window as unknown as { __tn3270SelectionKey: (op: SelectionOp) => void }).__tn3270SelectionKey =
  (op: SelectionOp): void => { selectionKey(op); };

/**
 * TEST SEAM: the current selection's rectangle, or `null` -- `selectedRect()`, the one predicate.
 * Like `__tn3270CellCenter` below, a probe and not a control: the GUI harness drives the real keys
 * and buttons and reads the result here, rather than setting a selection it then claims to test.
 */
(window as unknown as { __tn3270SelectedRect: () => CellRect | null }).__tn3270SelectedRect =
  (): CellRect | null => selectedRect();

/**
 * TEST SEAM: the status-line notice, or `null` -- `notice` itself. A probe like
 * `__tn3270SelectedRect`, and NOT ENOUGH ALONE: the browser harness reads it AND samples the OIA
 * row's pixels for the notice's amber (`NOTICE_BACKGROUND`), because a notice that is set but not
 * drawn (a `paint` that lost its draw) would satisfy this and show the operator nothing.
 */
(window as unknown as { __tn3270Notice: () => string | null }).__tn3270Notice =
  (): string | null => notice;

/**
 * TEST SEAM: the viewport-pixel center of a SCREEN CELL, or `null`.
 *
 * The twin of the now-deleted `__tn3270ButtonCenter` (see the note below), and it exists for the
 * same reason: `select.mjs` drives a real drag through Chromium's input pipeline, and it must name
 * CELLS rather than pixels, because a pixel list in the harness would be a second copy of the
 * geometry that would pass while the geometry was wrong. Returning coordinates rather than setting
 * `anchor`/`focus` directly is what keeps `mousedown`, `mousemove`, `cellAt` and the highlight all
 * under test.
 *
 * THE INVERSE OF `cellAt`, so the two must agree: this adds the offset and multiplies by the
 * scale where `cellAt` subtracts and divides. A harness built on a different expression would be
 * testing its own arithmetic.
 */
(window as unknown as {
  __tn3270CellCenter: (row: number, col: number) => { x: number; y: number } | null;
}).__tn3270CellCenter = (row, col) => {
  const list = last;
  if (list === undefined || atlas === undefined) return null;
  const size = screenSize(list);
  if (size === null) return null;
  const g = atlas.geometry;
  const within = { width: window.innerWidth, height: window.innerHeight };
  const scale = bestScale(list, within);
  const at = center(list, within, scale);
  // The bound is `screenSize`'s, which `cellAt` shares: the OIA is excluded there.
  if (row < 0 || col < 0) return null;
  if (col >= size.cols || row >= size.rows) return null;
  return {
    x: at.x + (col + 0.5) * g.cellWidth * scale,
    y: at.y + (row + 0.5) * g.cellHeight * scale,
  };
};

/*
  `__tn3270ButtonCenter` WAS HERE AND IS GONE, 2026-10-06.

  It returned the viewport-pixel center of a named keypad button so `clicks.mjs` could click it
  without knowing the layout, the scale or the offset -- and it was the model for
  `__tn3270CellCenter` above, which survives it. Both front ends' keypads are real HTML controls
  now, so `clicks.mjs` queries `button[data-label=...]` and calls the element's own `click()`:
  the browser does the hit testing, and there are no coordinates to compute or get wrong.

  WORTH KEEPING FROM ITS DOCSTRING, because the properties outlived the function: a test seam
  should return COORDINATES rather than fire the action, so the real input pipeline stays under
  test; a `window` global is NOT a fifth bridge function, which is what let both hosts have it for
  free; and viewport pixels only work because both pages put the canvas box at the viewport origin
  (`margin:0`, `display:block`) -- the constraint `ui.css` had to be scoped around when the web
  overlay landed, having shifted the whole screen 15px by styling `body`.
*/

/** Break a message at word boundaries so an error is readable rather than clipped. */
function wrap(text: string, cols: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line !== '' && `${line} ${word}`.length > cols) { out.push(line); line = word; }
    else line = line === '' ? word : `${line} ${word}`;
  }
  if (line !== '') out.push(line);
  return out;
}
