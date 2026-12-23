import type { LightpenOutcome } from '@tn3270/core';

/** What `resolveLightpen` needs of a session. `Session` satisfies it; tests stub it. */
export interface LightpenSession {
  readonly screen: { readonly rows: number; readonly cols: number };
  lightpenSelect(addr: number): LightpenOutcome;
}

/** `lightpenSelect`'s outcome, or the one drop this module decides for itself. */
export type LightpenResult =
  | LightpenOutcome
  | { kind: 'dropped'; reason: 'off the screen' };

/**
 * A Ctrl-Shift press on a screen cell: x3270's `MouseSelect` (x3270/xkybd.c:106-124), bound to
 * `:Ctrl Shift<Btn1Down>` in its 3270-mode keymap (x3270/fb-x3270:289).
 *
 * CHECKED AGAINST THE CURRENT SCREEN, as `resolveClick` is: a host write or a size change can
 * land between the frame the operator pressed on and this action. An out-of-range cell is
 * DROPPED, where x3270's `mouse_baddr` clamps the pointer to the screen (x3270/select.c:1033,
 * `BOUNDED_COL_ROW`). x3270 clamps a pixel position on a widget that is the screen, so a clamp
 * there is a pointer on the border; here a row or column past the edge means the renderer's frame
 * was of a larger screen, and the nearest cell of the new one is not what the operator aimed at.
 *
 * Every other gate -- connected, 3270 mode, keyboard locked -- is `lightpenSelect`'s, which
 * returns them as `refused`, so there is one copy of each.
 */
export function resolveLightpen(
  session: LightpenSession,
  action: { readonly row: number; readonly col: number },
): LightpenResult {
  const { rows, cols } = session.screen;
  const { row, col } = action;
  if (row < 0 || row >= rows || col < 0 || col >= cols) {
    return { kind: 'dropped', reason: 'off the screen' };
  }
  return session.lightpenSelect(row * cols + col);
}

/**
 * One log line per outcome, shared by the gateway and the GUI rather than each inventing its own
 * wording, as `describeClick` is:
 *
 *   lightpen at (2,1): sent select
 *   lightpen at (2,1): toggled to >
 *   lightpen at (2,1): bell, not selectable
 *   lightpen at (2,1): refused, keyboard locked
 *   lightpen at (24,0): dropped, off the screen (24x80)
 *
 * `size` is the screen geometry at the time of the press, needed only to word the off-screen
 * case, and a separate argument for the reason `describeClick` gives for its own.
 *
 * NEVER INCLUDES SCREEN TEXT. The `toggled` designator is the one character it prints, and it is
 * not operator data: `>` and `?` are the protocol's selector-pen markers, the only two values
 * `LightpenOutcome` allows, which the selection itself just wrote into the field's first cell.
 */
export function describeLightpen(
  action: { readonly row: number; readonly col: number },
  outcome: LightpenResult,
  size: { readonly rows: number; readonly cols: number },
): string {
  const where = `lightpen at (${action.row},${action.col})`;
  switch (outcome.kind) {
    case 'sent':
      return `${where}: sent ${outcome.aid}`;
    case 'toggled':
      return `${where}: toggled to ${outcome.designator}`;
    case 'bell':
      return `${where}: bell, ${outcome.reason}`;
    case 'refused':
      return `${where}: refused, ${outcome.reason}`;
    case 'dropped':
      return `${where}: dropped, ${outcome.reason} (${size.rows}x${size.cols})`;
  }
}
