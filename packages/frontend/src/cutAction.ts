import type { Session } from '@tn3270/core';

/**
 * Cut's blanking, and the status-line warning when it refused (15d piece C2). The copy happened
 * before this: the renderer sends the selection's `copy` first and this action second, on the
 * same ordered channel, so a refusal here means the text is on the clipboard and still on the
 * screen -- which is what the warning says, and short for `applyPaste`'s reason: the status line
 * truncates.
 *
 * IT DOES NOT REPAINT, AND THE CALLER MUST, for `applyPaste`'s reason: `Session.cut` is a local
 * edit and emits no `screen` event. Unconditionally, so a cut that blanked shows it and a refused
 * one's `error` is followed by the frame that dismisses it.
 *
 * NOT IN `applyAction`, which throws on `cut`: its void, swallowing `try` would discard the
 * refusal this returns.
 */
export function applyCut(
  session: Pick<Session, 'cut'>,
  rect: { top: number; left: number; bottom: number; right: number },
): { warning?: string } {
  const r = session.cut(rect);
  if (r.kind === 'cut') return {};
  return { warning: `copied, not cut: ${r.reason}` };
}
