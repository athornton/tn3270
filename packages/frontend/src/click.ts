import { resolve, type ScreenSnapshot } from '@tn3270/core';
import { DEFAULT_CHAR_CLASS, URL_CHAR_CLASS, type CharClasses } from './charClass.js';
import { lineAt, wordAt, wordText } from './wordSelect.js';

/** What `resolveClick` needs of a session. `Session` satisfies it; tests stub it. */
export interface ClickSession {
  is3270Mode(): boolean;
  readonly screen: { readonly rows: number; readonly cols: number; readonly cursor: number; snapshot(): ScreenSnapshot };
  readonly keyboard: { moveCursor(addr: number): void };
}

/** Per session: the cursor click 1 moved from, which clicks 2 and 3 put back (x3270's `saved_cursor_addr`). */
export interface ClickState { saved: number | undefined }
export function newClickState(): ClickState { return { saved: undefined }; }

export type ClickOutcome =
  | { kind: 'moved'; cursor: number }
  // The rect shape, not a named `CellRect`: wordSelect.ts's own `WordRect` is unexported for the
  // same reason (canvas owns that name across the frontend/canvas boundary -- see its comment),
  // so this takes the shape of what `wordAt`/`lineAt` actually return rather than declaring a
  // second rectangle type here.
  | { kind: 'selected'; rect: ReturnType<typeof wordAt>; url?: string }
  | { kind: 'dropped'; reason: 'not in 3270 mode' | 'off the screen' };

/**
 * x3270's `SelectUp_xaction` (x3270/select.c), the part after the click count: click 1 moves the
 * cursor in 3270 mode, clicks 2 and 3 put it back and select a word or a line in any mode.
 *
 * CHECKED AGAINST THE CURRENT SCREEN: a host write or a size change can land between the frame the
 * operator clicked and this action.
 */
export function resolveClick(
  session: ClickSession, state: ClickState,
  action: { readonly row: number; readonly col: number; readonly clicks: 1 | 2 | 3 },
  classes: CharClasses = DEFAULT_CHAR_CLASS,
  opts: { readonly selectUrl?: boolean } = {},
): ClickOutcome {
  const { rows, cols } = session.screen;
  const { row, col } = action;
  // DELIBERATE DEPARTURE FROM x3270, covering both `state.saved = undefined` lines below:
  // `SelectUp_xaction`'s case 1 (x3270/select.c:972-977) touches `cursor_moved`/`saved_cursor_addr`
  // only inside its `else if (IN_3270)` branch, so a click 1 outside 3270 mode leaves an earlier
  // saved cursor untouched, and x3270 never clears it on an off-screen click at all. We clear
  // `state.saved` on every path here that is not itself a successful cursor move -- an off-screen
  // drop, a mode-refused click 1 -- rather than only where x3270 does: it is safer to lose a
  // pending restore than to let a later click move the cursor to an address saved before a
  // resize, a mode change or a disconnect, since `moveCursor`'s wraparound can land that address
  // anywhere on the CURRENT screen. (Without the off-screen clear, a click 2 dropped by a resize
  // would leave a click 3 on the new, smaller screen free to restore a cursor from the old one.)
  //
  // x3270's case 1 ALSO leaves `cursor_moved` alone on its `saw_motion` (drag) and
  // `click_unselected` paths, earlier in the same case -- but neither reaches `resolveClick` at
  // all: a drag zeroes the click count (`mousemove` calls `clicks.dragged()`) and its release
  // sends `selected`, not `click`; and a press that started a new click sequence over a selection
  // sets the renderer's `pressCleared`, so its release sends no click 1 (`canvas/src/renderer.ts`'s
  // `mouseup`). So there is nothing in this function that "fixes" those two paths to match x3270,
  // because there is nothing here that reaches them either.
  if (row < 0 || row >= rows || col < 0 || col >= cols) {
    state.saved = undefined;
    return { kind: 'dropped', reason: 'off the screen' };
  }
  if (action.clicks === 1) {
    state.saved = undefined;
    if (!session.is3270Mode()) return { kind: 'dropped', reason: 'not in 3270 mode' };
    state.saved = session.screen.cursor;
    const addr = row * cols + col;
    session.keyboard.moveCursor(addr);
    return { kind: 'moved', cursor: addr };
  }
  if (state.saved !== undefined) {
    session.keyboard.moveCursor(state.saved);
    state.saved = undefined;
  }
  if (action.clicks === 3) return { kind: 'selected', rect: lineAt(cols, row) };
  const snap = session.screen.snapshot();
  // `resolve(snap)` with no options, matching the GUI's `copy` arm (`gui/src/main.ts`'s
  // `resolve(snapshot)`), so the word is found over the same resolved text a copy would give.
  // Called once and shared by both the URL pass below and the ordinary one, so it is resolved
  // only once per click either way.
  const cells = resolve(snap);
  // x3270's `select_word` (select.c:420-431): try the URL pass first (`select_word_x(..., true)`,
  // gated by the `selectUrl` toggle inside `grab_sel`, select.c:1828); only on its failure --
  // here, no `http(s)://` prefix -- fall back to the ordinary word (`select_word_x(..., false)`).
  if (opts.selectUrl === true) {
    const urlRect = wordAt(cells, snap.cols, row, col, URL_CHAR_CLASS);
    const text = wordText(cells, snap.cols, urlRect);
    if (/^https?:\/\//.test(text)) return { kind: 'selected', rect: urlRect, url: text };
  }
  return { kind: 'selected', rect: wordAt(cells, snap.cols, row, col, classes) };
}

/**
 * One log line per outcome, shared by the gateway (`web/src/main.ts`) and the GUI
 * (`gui/src/mouseActions.ts`) rather than each inventing its own wording. The TUI logs nothing,
 * since its stdout is the terminal it draws on (`tui/src/app.ts`):
 *
 *   click 1 at (2,20): moved cursor=180
 *   click 2 at (3,10): selected 3,1-3,6
 *   click 1 at (24,0): dropped, off the screen (24x80)
 *
 * `size` is the screen geometry at the time of the click -- the same `{ rows, cols }` passed to
 * (or read from) `resolveClick`'s session -- needed only to word the off-screen case; it is a
 * separate argument rather than a field on the `dropped` outcome so `resolveClick`'s existing
 * `toEqual({ kind: 'dropped', reason: 'off the screen' })` shape does not grow a second field
 * every caller would then have to repeat.
 *
 * `reason` stays the stable discriminant for the `dropped` case; `(${size.rows}x${size.cols})` is
 * appended wording, not a second branch to switch on.
 *
 * NEVER INCLUDES SCREEN TEXT: a coordinate, a count or a rectangle, never a character -- the same
 * discipline `copy`'s log line keeps (`gui/src/main.ts`'s `copy: ${text.length} chars`), because
 * this can run against a live host and the rectangle can cover a password field.
 */
export function describeClick(
  action: { readonly row: number; readonly col: number; readonly clicks: 1 | 2 | 3 },
  outcome: ClickOutcome,
  size: { readonly rows: number; readonly cols: number },
): string {
  const where = `click ${action.clicks} at (${action.row},${action.col})`;
  switch (outcome.kind) {
    case 'moved':
      return `${where}: moved cursor=${outcome.cursor}`;
    case 'selected': {
      const { top, left, bottom, right } = outcome.rect;
      return `${where}: selected ${top},${left}-${bottom},${right}`;
    }
    case 'dropped': {
      const suffix = outcome.reason === 'off the screen' ? ` (${size.rows}x${size.cols})` : '';
      return `${where}: dropped, ${outcome.reason}${suffix}`;
    }
  }
}
