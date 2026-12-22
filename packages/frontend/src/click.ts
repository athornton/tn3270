import { resolve, type ScreenSnapshot } from '@tn3270/core';
import { DEFAULT_CHAR_CLASS, type CharClasses } from './charClass.js';
import { lineAt, wordAt } from './wordSelect.js';

/** What `resolveClick` needs of a session. `Session` satisfies it; tests stub it. */
export interface ClickSession {
  is3270Mode(): boolean;
  readonly screen: { readonly rows: number; readonly cols: number; cursor: number; snapshot(): ScreenSnapshot };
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
  | { kind: 'selected'; rect: ReturnType<typeof wordAt> }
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
): ClickOutcome {
  const { rows, cols } = session.screen;
  const { row, col } = action;
  if (row < 0 || row >= rows || col < 0 || col >= cols) return { kind: 'dropped', reason: 'off the screen' };
  if (action.clicks === 1) {
    // DELIBERATE DEPARTURE FROM x3270: its `SelectUp_xaction` (x3270/select.c:972-977) only
    // touches `cursor_moved`/`saved_cursor_addr` inside the `else if (IN_3270)` branch, so a
    // click 1 outside 3270 mode leaves whatever was saved by an earlier click untouched -- a
    // later click 2 can then restore a cursor address saved before the mode changed. We clear
    // `state.saved` unconditionally instead, before the mode check: it is safer to lose a
    // pending restore than to let click 2 move the cursor back to an address from before a
    // disconnect or other mode change, which could by then belong to a different screen.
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
  return { kind: 'selected', rect: wordAt(resolve(snap), snap.cols, row, col, classes) };
}
