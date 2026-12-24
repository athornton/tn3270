import type { Session } from '@tn3270/core';
import { applyPaste, checkMouseAction, type PasteModes } from '@tn3270/frontend';
import { applyGuarded } from './actionFunnel.js';

/**
 * The slice of Electron 44's `clipboard` this needs, in the shape `electron.d.ts` gives it:
 * `readText(): Promise<string>` on the module and on `selection`. The typings declare `selection`
 * non-optional, but its doc says "`undefined` on all other platforms" than Linux, so it is read
 * ONLY when `platform === 'linux'` (as main.ts's `clipboard.selection` calls are gated).
 */
export interface PasteClipboard {
  readText(): Promise<string>;
  readonly selection: { readText(): Promise<string> };
}

/** What a paste needs of main.ts; everything Electron-shaped is injected. */
export interface PasteDeps {
  readonly session: Session;
  /** READ AFTER THE CLIPBOARD READ, as `onPaste` always has: the Options menu's state then. */
  readonly modes: () => PasteModes;
  /** Show `applyPaste`'s warning on the status line (main: the `error-message` send). */
  readonly warn: (message: string) => void;
  /** main.ts's `send`: the repaint. */
  readonly send: () => void;
  readonly report: (line: string) => void;
}

/**
 * ONE COPY OF THE GUI'S PASTE RULES, for Edit -> Paste (`onPaste`) and `insertSelection` alike:
 * read, an empty read does nothing, `applyPaste` with the current modes, its warning (if any) to
 * the status line, and the repaint UNCONDITIONALLY -- a paste is a local action and emits no
 * `screen` event, so without it the window shows nothing until the host next speaks.
 *
 * NEVER REJECTS (given a `report` that does not throw). Anything that fails -- a clipboard the OS
 * refuses (no X selection owner, a declined Wayland portal), or a throw further on -- is printed
 * as `paste failed: ...` and goes no further, exactly as `onPaste`'s `.catch` always did. A
 * rejection reaching main's action listener is the freeze `actionFunnel.ts` records. Nothing is
 * shown on the status line for it, as `onPaste` never showed one: the catch also covers a throw
 * from `warn`/`send` themselves, which touch the window, and a second touch there could throw out
 * of the handler.
 */
export async function pasteFrom(
  read: () => Promise<string>, deps: PasteDeps, opts: { readonly margin?: boolean } = {},
): Promise<void> {
  try {
    const text = await read();
    if (text === '') return;
    const r = applyPaste(deps.session, text, deps.modes(), opts);
    if (r.warning !== undefined) deps.warn(r.warning);
    deps.send();
  } catch (err) {
    deps.report(`paste failed: ${String(err)}`);
  }
}

/** What `handleInsertSelection` needs beyond a paste's deps. */
export interface InsertSelectionDeps extends PasteDeps {
  readonly platform: NodeJS.Platform;
  readonly clipboard: PasteClipboard;
}

/**
 * x3270's insert-selection (fb-x3270:200-209), raised by the renderer on Shift-Insert and on a
 * middle release over the screen: PRIMARY on Linux, CLIPBOARD on macOS and Windows (spec decision
 * 3: beyond x3270 there, by choice -- they have no PRIMARY). `margin` false is `-nomargin`.
 *
 * Returns null for any other kind, which main then handles; a promise when it was an
 * `insertSelection`, pasted or dropped. NEVER THROWS on a malformed one, for `handleMouseAction`'s
 * reason: `isActionShaped` checks only `kind`, so `margin` goes through the same
 * `checkMouseAction` under `applyGuarded`, and a bad one is reported as
 * `action dropped: insertSelection: insertSelection margin must be a boolean` and goes no
 * further. NOT OPTIONAL: `applyAction` throws on the kind. The promise never rejects
 * (`pasteFrom`), so main may leave it detached; it is returned for tests to await.
 */
export function handleInsertSelection(
  action: { readonly kind: string }, deps: InsertSelectionDeps,
): Promise<void> | null {
  if (action.kind !== 'insertSelection') return null;
  if (!applyGuarded(checkMouseAction, action, deps.report)) return Promise.resolve();
  const { margin } = action as unknown as { margin: boolean };
  const { clipboard } = deps;
  const read = deps.platform === 'linux'
    ? () => clipboard.selection.readText()
    : () => clipboard.readText();
  return pasteFrom(read, deps, { margin });
}
