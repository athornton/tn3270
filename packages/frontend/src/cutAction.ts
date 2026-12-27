import type { Session } from '@tn3270/core';

type Rect = { top: number; left: number; bottom: number; right: number };

/**
 * What the cut must still match (15d piece C2 review): `text` is what the front end copied, and
 * `copyNow` is what a copy of `rect` produces NOW -- THE SAME FUNCTION the caller's `copy` uses,
 * so trimming and the hidden-cell rule cannot differ between the two. An UNDEFINED `text` never
 * matches: a caller that checks and was not told what was copied must not blank.
 */
export interface CutCheck {
  readonly text: string | undefined;
  readonly copyNow: (rect: Rect) => string;
}

/**
 * Cut's blanking, and the status-line warning when it refused (15d piece C2). The copy happened
 * before this: the renderer sends the selection's `copy` first and this action second, on the
 * same ordered channel, so a refusal here means the text is on the clipboard and still on the
 * screen -- which is what the warning says, and short for `applyPaste`'s reason: the status line
 * truncates.
 *
 * `check` (the gateway's): THE SCREEN MUST STILL SAY WHAT WAS COPIED. The browser copies from text
 * prefetched when the selection was made, so an unsolicited host write between that copy and this
 * frame would otherwise be blanked -- text on neither the screen nor the clipboard. A mismatch
 * refuses BEFORE `Session.cut` is asked, so nothing is blanked: `copied, not cut: screen changed`.
 * The GUI passes none: its main copies and cuts the same current screen.
 *
 * IT DOES NOT REPAINT, AND THE CALLER MUST, for `applyPaste`'s reason: `Session.cut` is a local
 * edit and emits no `screen` event. Unconditionally, so a cut that blanked shows it and the
 * characters a refused one left are redrawn. The refusal's warning is a status-line notice in both
 * front ends (`status-notice`, `{kind:'notice'}`), which that frame does NOT dismiss.
 *
 * NOT IN `applyAction`, which throws on `cut`: its void, swallowing `try` would discard the
 * refusal this returns.
 */
export function applyCut(
  session: Pick<Session, 'cut'>,
  rect: Rect,
  check?: CutCheck,
): { warning?: string } {
  if (check !== undefined && check.text !== check.copyNow(rect)) {
    return { warning: 'copied, not cut: screen changed' };
  }
  const r = session.cut(rect);
  if (r.kind === 'cut') return {};
  return { warning: `copied, not cut: ${r.reason}` };
}
