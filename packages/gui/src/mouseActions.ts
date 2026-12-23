import { resolve } from '@tn3270/core';
import {
  checkMouseAction, describeClick, resolveClick,
  type CharClasses, type ClickSession, type ClickState,
} from '@tn3270/frontend';
import { extractText } from '@tn3270/canvas';
import { applyGuarded } from './actionFunnel.js';

/** What `handleMouseAction` needs of main.ts: everything Electron-shaped is injected. */
export interface MouseDeps {
  readonly session: ClickSession;
  /** ONE PER SESSION (main.ts says why); `resolveClick` keeps x3270's saved cursor in it. */
  readonly clickState: ClickState;
  readonly charClasses: CharClasses;
  /** main.ts's `send`: builds the draw list and posts the `frame` SYNCHRONOUSLY. */
  readonly send: () => void;
  /** Post the `select` answer to the main window's renderer. */
  readonly select: (rect: { top: number; left: number; bottom: number; right: number }, gen: number) => void;
  /** Write the X PRIMARY selection, or `undefined` where there is none (anything but Linux). */
  readonly primary: ((text: string) => void) | undefined;
  readonly report: (line: string) => void;
}

/**
 * THE GUI'S `click` AND `selected` ARMS (15d piece A, Task 8), pure and out of main.ts because
 * vitest cannot load `electron`. Returns false for any other kind, which main then handles; true
 * when the action was a mouse kind, handled or dropped. NEVER THROWS on a malformed one: a throw
 * in main's `ipcMain.on('action')` froze the process (actionFunnel.ts), and `isActionShaped`
 * checks only `kind`. So the fields go through the SAME `checkMouseAction` the web gateway's
 * `decodeClientMessage` uses, under `applyGuarded`, and a bad one is reported as
 * `action dropped: click: click row must be a non-negative integer` and goes no further.
 *
 * `click` mirrors the gateway's arm (`web/src/main.ts`):
 *   - `dropped` (not in 3270 mode, off the screen): the log line and nothing else. Under replay
 *     every click 1 is one, since a replayed `Session` is never in 3270 mode.
 *   - `moved`: a repaint, because a cursor move emits no session event.
 *   - `selected`: REPAINT FIRST, ANSWER SECOND, and the order is the point. A click 2 or 3 may
 *     have restored the cursor, which needs a frame, and the renderer's `onFrame` calls
 *     `clearSelection()` (`canvas/src/renderer.ts`), so a frame arriving AFTER the `select` would
 *     wipe the very word it paints. `send` posts its `frame` synchronously and `select` posts on
 *     the same `webContents` right after, and Electron delivers one sender's messages to one
 *     renderer in order. The answer is a message, never an `invoke` return value: this project
 *     measured an `invoke` reply losing the race to an event sent inside its own handler.
 * The log line is `describeClick`'s, shared with the gateway (the TUI logs nothing: its stdout is
 * the terminal, `tui/src/app.ts`), UNGATED because it
 * prints coordinates, a count and a rectangle, NEVER SCREEN TEXT; nor can the rectangle reveal a
 * hidden field's extent, since `wordAt` reads a hidden cell as a blank
 * (`frontend/src/wordSelect.ts`). The size is the CURRENT screen's, the one `resolveClick` judged.
 *
 * `selected` (a finished drag, or the renderer's echo of an `onSelect` answer) writes PRIMARY on
 * Linux, x3270's own behavior, from `extractText` over `resolve(snapshot)` exactly as `copy` does,
 * so `hidden` is honored the same way. An empty result leaves PRIMARY alone, for `copy`'s reason.
 * Logged as a LENGTH, never the text. Elsewhere it is ignored silently: there is no PRIMARY.
 */
export function handleMouseAction(action: { readonly kind: string }, deps: MouseDeps): boolean {
  if (action.kind !== 'click' && action.kind !== 'selected') return false;
  if (!applyGuarded(checkMouseAction, action, deps.report)) return true;
  if (action.kind === 'click') {
    const a = action as unknown as { row: number; col: number; clicks: 1 | 2 | 3; gen: number };
    const { session } = deps;
    const outcome = resolveClick(session, deps.clickState, a, deps.charClasses);
    const size = { rows: session.screen.rows, cols: session.screen.cols };
    deps.report(describeClick(a, outcome, size));
    if (outcome.kind === 'dropped') return true;
    deps.send();
    if (outcome.kind === 'selected') deps.select(outcome.rect, a.gen);
    return true;
  }
  if (deps.primary === undefined) return true;
  const rect = (action as unknown as { rect: { top: number; left: number; bottom: number; right: number } }).rect;
  const snapshot = deps.session.screen.snapshot();
  const text = extractText(resolve(snapshot), snapshot.cols, rect);
  if (text !== '') deps.primary(text);
  deps.report(`primary: ${text.length} chars`);
  return true;
}
