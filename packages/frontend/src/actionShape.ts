import type { SelectionOp } from './keymap.js';

/**
 * THE MOUSE ACTIONS' FIELD CHECKS, ONE COPY FOR EVERY FRONT END THAT RECEIVES THEM FROM A RENDERER
 * (15d piece A, Task 8). The web gateway calls this from `decodeClientMessage`
 * (`web/src/protocol.ts`), where a throw refuses the message; the GUI calls it from
 * `handleMouseAction` (`gui/src/mouseActions.ts`), which the `ipcMain.on('action')` listener in
 * `gui/src/main.ts` calls, through `applyGuarded`, where a throw is caught and reported as
 * `action dropped: KIND: message`, because an uncaught throw there freezes Electron's main
 * process. Both front ends then trust the fields, so the rules cannot drift apart.
 *
 * WHY EACH FIELD IS CHECKED. `resolveClick` does arithmetic on `row`/`col` (`row * cols + col`,
 * handed to `moveCursor`) and `wordAt` indexes the resolved grid with them, so a string or a
 * fraction would reach the session's cursor; `clicks` picks the branch, and anything but 1, 2 or 3
 * would fall through to the word case; `gen` is echoed back in `select`, where the renderer
 * compares it. RANGE IS NOT CHECKED beyond non-negative: `resolveClick` drops an off-screen click
 * itself, against the CURRENT screen, which is the only place the size is known.
 *
 * THE MESSAGES ARE ASSERTED by `web/test/protocol.test.ts` (`/click row/`, `/selected needs a
 * rect/`, ...) and by `frontend/test/actionShape.test.ts`.
 */

/**
 * THE FOUR RECT FIELDS, CHECKED ONCE FOR EVERY KIND THAT CARRIES ONE (`copy`, `selection` and
 * `selected` in the gateway, `selected` in the GUI). Each reaches `extractText` somewhere, and a
 * missing rect throws there while a FRACTIONAL one silently extracts nothing (measured:
 * `{top:0.5,left:0.5,bottom:1.5,right:3.5}` gives the empty string). `Number.isInteger` rejects
 * NaN and the string "0" in the same stroke. `what` keeps each kind's error naming itself.
 *
 * `typeof r[k] !== 'number'` is redundant at runtime next to `Number.isInteger`, and for types: TS
 * does not narrow `r[k]` through a `for...of` loop variable, so the `as number` casts below are
 * what type the return. It is kept only as the clearer phrasing.
 *
 * Returns a fresh object with only the four fields, so a caller that stores it carries no stray
 * field nobody vouched for.
 */
export function checkRect(rect: unknown, what: string): {
  top: number; left: number; bottom: number; right: number;
} {
  if (typeof rect !== 'object' || rect === null) throw new Error(`${what} needs a rect object`);
  const r = rect as Record<string, unknown>;
  for (const k of ['top', 'left', 'bottom', 'right']) {
    if (typeof r[k] !== 'number' || !Number.isInteger(r[k])) {
      throw new Error(`${what} rect ${k} must be an integer`);
    }
  }
  return {
    top: r['top'] as number, left: r['left'] as number,
    bottom: r['bottom'] as number, right: r['right'] as number,
  };
}

/**
 * Throw if `action` is a `click`, `selected`, `lightpen`, `insertSelection`, `cut` or
 * `selectionKey` with a malformed field; any other kind passes untouched (its own checks live with
 * its own consumer).
 */
export function checkMouseAction(action: { readonly kind: string }): void {
  if (action.kind === 'click') {
    const a = action as unknown as Record<string, unknown>;
    for (const k of ['row', 'col', 'gen'] as const) {
      const v = a[k];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
        throw new Error(`click ${k} must be a non-negative integer`);
      }
    }
    if (a['clicks'] !== 1 && a['clicks'] !== 2 && a['clicks'] !== 3) {
      throw new Error('click clicks must be 1, 2 or 3');
    }
  }
  if (action.kind === 'selected') {
    checkRect((action as { rect?: unknown }).rect, 'selected');
  }
  if (action.kind === 'lightpen') {
    // `resolveLightpen` computes `row * cols + col` and hands it to `lightpenSelect`, which reads
    // the field there and may rewrite its designator, so a fraction or a string must not get in.
    const a = action as unknown as Record<string, unknown>;
    for (const k of ['row', 'col'] as const) {
      const v = a[k];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
        throw new Error(`lightpen ${k} must be a non-negative integer`);
      }
    }
  }
  if (action.kind === 'insertSelection') {
    // `margin` becomes `applyPaste`'s `opts.margin`, where only `false` means `-nomargin`: a
    // string or a missing field would quietly paste WITH the margin, so only a boolean gets in.
    // The gateway never gets this far for the kind -- `decodeClientMessage` refuses it first --
    // so the GUI's action listener is the caller this check is for.
    if (typeof (action as { margin?: unknown }).margin !== 'boolean') {
      throw new Error('insertSelection margin must be a boolean');
    }
  }
  if (action.kind === 'cut') {
    // The rect reaches `Session.cut`, which clamps it to the screen and then indexes cells with
    // it: a missing rect throws there -- in the gateway's socket handler, ending the process --
    // and a fractional one computes fractional addresses. The gateway ACCEPTS this kind, so this
    // check, which `decodeClientMessage` runs, is what bounds it there.
    checkRect((action as { rect?: unknown }).rect, 'cut');
    // `text`, when present, is compared with a copy of the rect (`applyCut`): only a string may
    // get in. OPTIONAL here, which the GUI needs; the gateway requires it (`web/src/protocol.ts`).
    const text = (action as { text?: unknown }).text;
    if (text !== undefined && typeof text !== 'string') throw new Error('cut text must be a string');
  }
  if (action.kind === 'selectionKey') {
    // The renderer dispatches on `op`, so an unknown one would be an inert key. The gateway never
    // gets this far for the kind -- `decodeClientMessage` refuses it first -- and the GUI's main
    // drops it; the check is for a renderer, or anything else, that reads one from a channel.
    const op = (action as { op?: unknown }).op;
    if (typeof op !== 'string' || !(SELECTION_OPS as readonly string[]).includes(op)) {
      throw new Error(`selectionKey op must be one of ${SELECTION_OPS.join(', ')}`);
    }
  }
}

/** Every `SelectionOp`, as a value. `satisfies` keeps it in step with the type in one direction,
 *  and the type-level check below in the other. */
const SELECTION_OPS = ['all', 'none', 'up', 'down', 'left', 'right', 'cut'] as const satisfies
  readonly SelectionOp[];
// A `SelectionOp` missing from the array above makes this `false`, and the assignment fails.
const SELECTION_OPS_COMPLETE: SelectionOp extends (typeof SELECTION_OPS)[number] ? true : false = true;
void SELECTION_OPS_COMPLETE;
