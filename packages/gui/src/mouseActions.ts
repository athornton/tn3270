import { resolve } from '@tn3270/core';
import {
  applyCut, checkMouseAction, describeClick, describeLightpen, resolveClick, resolveLightpen,
  type CharClasses, type ClickSession, type ClickState, type LightpenSession,
} from '@tn3270/frontend';
import type { Session } from '@tn3270/core';
import { extractText } from '@tn3270/canvas';
import { applyGuarded } from './actionFunnel.js';

/** What `handleMouseAction` needs of main.ts: everything Electron-shaped is injected. */
export interface MouseDeps {
  readonly session: ClickSession & LightpenSession;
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
  /**
   * Options -> Select URLs (15d piece C2), READ PER CLICK so the toggle takes effect at once. Off,
   * a double click on a URL selects only the word under the pointer, as with any word.
   */
  readonly selectUrl: () => boolean;
  /**
   * Open a `selected` outcome's `url` (main: `shell.openExternal`, which re-checks the scheme).
   * MAIN OPENS IT, NEVER THE RENDERER: the `select` answer carries the rect and gen only.
   */
  readonly open: (url: string) => void;
}

/**
 * THE GUI'S MOUSE ARMS: `click` and `selected` (15d piece A, Task 8), and `lightpen` (15d piece
 * B), pure and out of main.ts because vitest cannot load `electron`. Returns false for any other
 * kind, which main then handles; true when the action was a mouse kind, handled or dropped.
 * NEVER THROWS on a malformed one: a throw in main's `ipcMain.on('action')` froze the process
 * (actionFunnel.ts), and `isActionShaped` checks only `kind`. So the fields go through the SAME
 * `checkMouseAction` the web gateway's `decodeClientMessage` uses, under `applyGuarded`, and a
 * bad one is reported as `action dropped: click: click row must be a non-negative integer` and
 * goes no further. NOT OPTIONAL for any of the three: `applyAction` throws on each.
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
 *   - A `selected` outcome with a `url` (Options -> Select URLs on, a double click on an
 *     `http://` or `https://` word: `resolveClick`'s rule) then goes to `open`, ONCE, in main;
 *     the renderer is never sent it. The gateway, which has no main process, sends it to the page.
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
  if (action.kind !== 'click' && action.kind !== 'selected' && action.kind !== 'lightpen') {
    return false;
  }
  if (!applyGuarded(checkMouseAction, action, deps.report)) return true;
  if (action.kind === 'click') {
    const a = action as unknown as { row: number; col: number; clicks: 1 | 2 | 3; gen: number };
    const { session } = deps;
    const outcome = resolveClick(session, deps.clickState, a, deps.charClasses, { selectUrl: deps.selectUrl() });
    const size = { rows: session.screen.rows, cols: session.screen.cols };
    deps.report(describeClick(a, outcome, size));
    if (outcome.kind === 'dropped') return true;
    deps.send();
    if (outcome.kind === 'selected') {
      deps.select(outcome.rect, a.gen);
      // AFTER the answer, so the URL is highlighted as the browser opens. Main's `open` catches its own failure.
      if (outcome.url !== undefined) deps.open(outcome.url);
    }
    return true;
  }
  /*
    `lightpen`, a Ctrl-Shift press: x3270's `MouseSelect` (x3270/xkybd.c:106), bound to
    `:Ctrl Shift<Btn1Down>` (x3270/fb-x3270:289). It mirrors the gateway's arm: the rules are
    `lightpenSelect`'s behind `resolveLightpen`'s off-screen drop, the line is `describeLightpen`'s
    (ungated for `describeClick`'s reason: it prints no screen text). A REPAINT ON EVERY OUTCOME
    THAT REACHED THE SCREEN -- `sent`, `toggled`, `bell` -- as `click` repaints on every outcome
    but `dropped`. `toggled` is the one that needs it: the designator was rewritten, and a local
    edit emits no 'screen' event (`lightpenSelect`'s doc says the caller owes the frame).
    `dropped` and `refused` touched nothing, so they only log.
  */
  if (action.kind === 'lightpen') {
    const a = action as unknown as { row: number; col: number };
    const outcome = resolveLightpen(deps.session, a);
    const size = { rows: deps.session.screen.rows, cols: deps.session.screen.cols };
    deps.report(describeLightpen(a, outcome, size));
    if (outcome.kind !== 'dropped' && outcome.kind !== 'refused') deps.send();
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

/** What `openUrl` needs of main.ts: Electron's `shell.openExternal` and the window, injected. */
export interface OpenUrlDeps {
  /** `SEAM.openLog`: print `open-seam: <url>` instead of opening it. */
  readonly openLog: boolean;
  readonly openExternal: (url: string) => Promise<void>;
  /** Show a failure on the status line (main: the `status-notice` send, a notice and not an error). */
  readonly warn: (message: string) => void;
  readonly report: (line: string) => void;
  readonly explain: (err: unknown) => string;
}

/**
 * SELECT URL'S OPEN (15d piece C2), main's `open` dep for `handleMouseAction`, here so vitest can
 * reach it. The scheme is RE-CHECKED at the point of use rather than trusted from `resolveClick`:
 * only `http:` and `https:` reach the OS's opener, whatever a later change upstream lets through.
 * THE URL'S LENGTH, NEVER ITS TEXT, on the normal line, for the `copy` line's reason: anything on
 * a screen could be a credential. Only the test seam prints it in full, and opens nothing.
 * NEVER THROWS OR REJECTS (given deps that do not throw): a failed open is reported and shown.
 */
export function openUrl(url: string, deps: OpenUrlDeps): void {
  if (!/^https?:\/\//i.test(url)) return;
  if (deps.openLog) { deps.report(`open-seam: ${url}`); return; }
  deps.report(`open: ${url.length} chars`);
  deps.openExternal(url).catch((err: unknown) => {
    deps.warn('could not open URL');
    deps.report(`open: failed: ${deps.explain(err)}`);
  });
}

type CutRect = { top: number; left: number; bottom: number; right: number };

/** What `handleCut` needs of main.ts. */
export interface CutDeps {
  readonly session: Pick<Session, 'cut'>;
  /** The renderer's last `copy` as main extracted it, or undefined (main's `lastCopy`). */
  readonly lastCopy: () => { readonly rect: CutRect; readonly text: string } | undefined;
  /** A copy of `rect` NOW, by the function main's `copy` arm uses. */
  readonly copyNow: (rect: CutRect) => string;
  /** Show `applyCut`'s warning on the status line (main: the `status-notice` send paste uses). */
  readonly warn: (message: string) => void;
  /** main.ts's `send`: the repaint. */
  readonly send: () => void;
  readonly report: (line: string) => void;
}

/**
 * THE GUI'S `cut` ARM (15d piece C2), Cut's blanking half, here for `handleMouseAction`'s reason:
 * vitest cannot load main.ts. NOT OPTIONAL in main: `applyAction` throws on the kind. Only the
 * main window's renderer sends it, right after the selection's `copy` on the same channel, so the
 * text is on the clipboard before anything here blanks it. Returns false for any other kind.
 *
 * NEVER THROWS on a malformed one: the rect is shape-checked by `checkMouseAction`
 * (`checkRect(rect, 'cut')`) under `applyGuarded`, as the mouse kinds are, so a bad one is reported
 * as `action dropped: cut: ...` and goes no further -- `Session.cut` indexes cells with it.
 *
 * THE WARNING THEN THE FRAME, `pasteFrom`'s order (`insertSelection.ts`) and the gateway's `cut`
 * arm's: `applyCut`'s `copied, not cut: ...` to the status line, then `send()` UNCONDITIONALLY,
 * because `Session.cut` emits no `screen` event and a cut that blanked would otherwise show
 * nothing. The line says `blanked` or `refused` and carries NO SCREEN TEXT.
 *
 * AND ONLY THE SCREEN MAIN COPIED (15d C2 review): `applyCut` compares main's last copy of this rect
 * (`lastCopy`) with a copy of it now (`copyNow`), refusing `copied, not cut: screen changed`.
 */
export function handleCut(action: { readonly kind: string }, deps: CutDeps): boolean {
  if (action.kind !== 'cut') return false;
  if (!applyGuarded(checkMouseAction, action, deps.report)) return true;
  const rect = (action as unknown as { rect: { top: number; left: number; bottom: number; right: number } }).rect;
  // THE SCREEN CHECK (15d C2 review), the gateway's, with the text from main's own copy: the
  // renderer's Cut sends `copy` then `cut` for the same rect, and host data handled between the two
  // would otherwise be blanked unseen. No copy of THIS rect remembered means undefined, which
  // `applyCut` refuses (`screen changed`): no path cuts without copying first.
  const last = deps.lastCopy();
  const same = last !== undefined && last.rect.top === rect.top && last.rect.left === rect.left
    && last.rect.bottom === rect.bottom && last.rect.right === rect.right;
  const r = applyCut(deps.session, rect, { text: same ? last.text : undefined, copyNow: deps.copyNow });
  if (r.warning !== undefined) deps.warn(r.warning);
  deps.send();
  deps.report(`cut: ${r.warning === undefined ? 'blanked' : 'refused'}`);
  return true;
}
