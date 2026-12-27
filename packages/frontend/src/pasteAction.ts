import type { Session } from '@tn3270/core';
import { pasteString, type PasteModes } from './paste.js';

/** What a paste did, plus the one line an operator should be shown about it. */
export interface PasteOutcome {
  readonly typed: number;
  readonly dropped: number;
  /** Present only when something was lost. At most one, and it is already operator-facing text. */
  readonly warning?: string;
}

/**
 * Apply a clipboard paste to a session, and decide what to tell the operator about it.
 *
 * ## ONE COPY OF THE RULES, BECAUSE TWO FRONT ENDS NEED THE SAME DECISIONS
 *
 * `pasteString` already owns the x3270 semantics -- which control character means what while
 * pasting. What it does NOT own is the policy on top: which outcome deserves a warning, and in
 * which words. Those lived inline in the Electron GUI's `onPaste` menu handler, and the web
 * gateway's browser half is about to need them identically. Two copies of a message that must
 * agree is how they diverge: this project has already watched a fix reach the prose body of a
 * message and never the heading that summarized it. So the GUI now calls this, and the browser
 * will call this, and there is exactly one place where the wording can be changed.
 *
 * ## THE WARNING IS REMEDY-FIRST, AND THAT IS NOT A STYLE PREFERENCE
 *
 * The status line TRUNCATES, and this project has already shipped a message whose only actionable
 * phrase fell past the cut. `paste stopped: keyboard locked ...` tells the operator the thing they
 * can act on -- the host holds the keyboard, wait or reset -- before the arithmetic. The counts
 * come second because they are diagnosis, not remedy.
 *
 * A silently half-applied paste is the worst outcome available here: the operator cannot see how
 * much of a dataset name arrived, and a SHORT one may be a VALID DIFFERENT NAME. That is why the
 * `dropped > 0` arm warns at all, rather than treating a partial paste as success.
 *
 * ## IT DOES NOT REPAINT, AND THE CALLER MUST
 *
 * A paste is a LOCAL action: it emits no `screen` event, so a caller that does not repaint shows
 * nothing until the host next speaks. Measured on the same path for `tab` in the web gateway,
 * where the missing repaint cost a 5-second test timeout. The GUI's `send()` after this call is
 * that repaint and is deliberately UNCONDITIONAL -- the characters that did land must be visible
 * even on the warning paths.
 *
 * THE WARNING IS A STATUS-LINE NOTICE in both front ends since 2026-12-27 (`status-notice` in the
 * GUI, `{kind:'notice'}` from the gateway), which the renderer draws over the OIA and KEEPS across
 * frames until the operator's next key or press. Until then it went as an ERROR, whose painter
 * blanked the canvas -- and the frame after it, which `onFrame` uses to clear that state, wiped
 * the warning at once. Returning the string instead of sending it keeps the transport the
 * caller's, since only the caller knows its own.
 *
 * ## WHY THIS IS NOT IN `applyAction`
 *
 * `applyAction` deliberately THROWS on `{kind:'paste'}` -- the clipboard is owned by whoever has
 * one, and in the browser reading it is async and permissioned while `applyAction` is neither.
 * Each front end intercepts the kind before dispatch, reads its own clipboard, and calls this.
 *
 * ## THE MODES ARE THE CALLER'S, THE 3270 STATE IS THE SESSION'S
 *
 * `modes` is x3270's two toggles (`X3270_PASTE_MODES` is its default: overlay on), passed in
 * because they are a front end's setting. Whether the margin can apply at all is read here from
 * `session.is3270Mode()`, x3270's `IN_3270` in `MarginedPaste()` (`kybd.c:80`). `opts.margin`
 * false is `insert-selection(-nomargin, ...)`.
 */
export function applyPaste(
  session: Session, text: string, modes: PasteModes, opts: { readonly margin?: boolean } = {},
): PasteOutcome {
  const r = pasteString(session.keyboard, session.screen, text, {
    modes, in3270: session.is3270Mode(), ...(opts.margin !== undefined ? { margin: opts.margin } : {}),
  });
  // N OF M IS IN CODE POINTS OF THE TEXT, the unit `pasteString` iterates in: M is the whole
  // paste, N everything processed before it stopped -- typed, overlaid (by design, not lost: spec
  // decision 5), and the control characters that did their job or were dropped as x3270 drops
  // them. Only `dropped` was not reached.
  const total = [...text].length;
  const through = total - r.dropped;
  if (r.reason !== undefined) {
    return {
      typed: r.typed, dropped: r.dropped,
      warning: `paste stopped: ${r.reason} after ${through} of ${total} characters`,
    };
  }
  if (r.dropped > 0) {
    // What can refuse a character differs by mode. Overlay moves over attributes and protected
    // cells without refusing (kybd.c:1219-1227), so only insert mode with no room, or a numeric
    // field under numericLock, is left.
    const why = modes.overlay ? 'no room to insert, or a numeric field' : 'field full or protected';
    return {
      typed: r.typed, dropped: r.dropped,
      warning: `paste short: ${through} of ${total} characters (${why})`,
    };
  }
  return { typed: r.typed, dropped: r.dropped };
}
