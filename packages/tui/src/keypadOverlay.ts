/**
 * The special-keys overlay: the keypad table as a navigable list.
 *
 * PURE. Every function here is a total function of its arguments; nothing draws, nothing holds
 * state and nothing reads the terminal. `app.ts` owns the selection index AND the scroll window
 * (`overlayWindow`, which follows the selection), and `render.ts` draws the lines it is handed --
 * over the top-left of the screen region, with the marked line in reverse video. (This paragraph
 * gave the window to `render.ts` until Task 12 wired it up: the renderer is handed lines and has no
 * selection index to scroll towards, so the window could only live with the state.)
 *
 * ## WHY A LIST AND NOT c3270'S KEYPAD
 *
 * c3270's keypad is 16 rows tall and 78 columns wide (`Common/c3270/keypad.outline`, measured: 16
 * lines, longest 78). This TUI refuses to draw below 24 rows (`tooSmall` in `render.ts`) and
 * centers the screen above that, so a faithful keypad would have to hide two thirds of the 3270
 * display in order to show itself. A list overlays a corner instead, and can refuse to open at
 * all.
 *
 * ## THE CHORDS COME FROM THE TERMINAL KEYMAP ITSELF, NOT FROM A SECOND LIST
 *
 * `TERMINAL_BINDINGS` (`frontend/src/keymap.ts`) is the table `lookup` is built from -- the
 * decoder `app.ts`'s `pump()` runs every keystroke through -- and every row carries the name of the
 * key that sends it. Reading it here means the on-screen help cannot claim a chord the decoder does
 * not honor, nor omit one it does. `app.test.ts` keeps that promise by pressing: it feeds each
 * shown chord's bytes through `onInput` and demands the line's own action.
 *
 * THIS USED TO READ `BINDING_INTENT`, AND THAT WAS THE BUG. That table states cross-front-end
 * INTENT with prose notes and names representative keys only -- F1, F3, F12 and Shift-F1 -- so 22
 * of the then 48 lines were blank, and 20 of those (PF2, PF4-PF11, PF14-PF24) were keys the TUI
 * binds. MEASURED 2026-12-23, 4 of the 50 are blank, the keys no sequence reaches: Insert mode
 * (the keypad's `insert`; the Insert KEY is `toggleInsert`), Sys Req, Cursor Select and Newline.
 * `bindings.test.ts` holds the two tables' spellings together, so `End` here is `End` in a canvas
 * tooltip too.
 *
 * Several sequences can share an action (CSI and SS3 arrows; `\r` and `\n` for Enter). The FIRST
 * row in table order is the one shown, which the keymap documents as the canonical chord.
 *
 * Sys Req's blank is the whole reason this module exists. c3270 defines no chord for it in either
 * of its keymaps, so the overlay is its only keyboard route; a blank there is correct rather than
 * missing. NEWLINE'S BLANK IS THE SAME AND FOR A DIFFERENT REASON: c3270 does bind it, to Ctrl-J
 * (`Common/fb-c3270:190`), but Ctrl-J is `\n` and the terminal keymap already reads that as `enter`
 * -- one byte cannot be both, and Enter is the AID that submits. See the note on the union member
 * in `frontend/src/keymap.ts`. (The keymap's `\n` row is NAMED Ctrl-J; it is never shown, because
 * it is Enter's second row and Newline's action is not `enter`.)
 *
 * CURSOR SELECT'S BLANK IS SYS REQ'S REASON AGAIN: it is on c3270's keypad
 * (`Common/c3270/keypad.labels:6-7`) and x3270's (`x3270/keypad.c:168`), and neither has a default
 * keymap binding for it -- x3270 reaches it from a key only through the 3270 keysym
 * (`x3270/xkybd.c:444`) -- so this project binds none (15d piece B) and the overlay is its TUI
 * route.
 */

import { KEYPAD_KEYS, TERMINAL_BINDINGS, type Action } from '@tn3270/frontend';
import type { Geometry } from './render.js';

/**
 * The smallest terminal this overlay will open in.
 *
 * `cols` is the line width (27: mark, space, the 14-character `System Request`, two spaces and the
 * 9-character `Shift-Tab`) plus one cell of frame on each side. Every line is that wide -- see
 * `LINE_WIDTH`, which is why this is "the line width" and not "the widest line" -- and no single
 * key contributes both halves: Sys Req is the longest name and has no chord at all.
 *
 * Written down rather than derived from `overlayLines`, so that the two can DISAGREE -- deriving it
 * would make it correct by construction and unable to catch a change in either.
 * `keypadOverlay.test.ts` recomputes it, which is also what pins `LINE_WIDTH` from above.
 *
 * `rows` is a judgment, not a derivation: 12 terminal rows leave 10 lines of list inside a frame,
 * and below that a window onto 50 entries shows so little that scrolling is worse than nothing.
 *
 * NO FRAME IS ACTUALLY DRAWN as of Task 12 -- the list is written straight over the screen's
 * top-left corner -- so the frame cells both figures allow for are slack in a floor that is already
 * unreachable (below). Keeping them costs nothing and leaves room for a frame; shrinking the
 * constant to 27x11 would only make an unreachable check marginally less conservative.
 *
 * Both are deliberately BELOW the 24x80 floor that `tooSmall` (`render.ts:43`) already imposes on
 * the session, so this never refuses a terminal the session itself accepted. That does mean
 * `overlayFits` cannot return `false` for any terminal a live session is running in; it is a floor
 * against a future caller passing a sub-window rather than the whole terminal, not a live check.
 */
export const OVERLAY_MIN: Geometry = { rows: 12, cols: 29 };

/**
 * The list's lines: every keypad key, then QUIT, which only this list has.
 *
 * `KEYPAD_KEYS` is shared with the GUI and web keypads, whose buttons go through `applyAction` --
 * which throws on `quit` -- so it must never hold one. The TUI's list fires `quit` through its own
 * quit path instead (`app.ts`, `fireOverlay`). Selecting a line needs no chord, so this is the way
 * out on a keyboard that cannot type Ctrl-].
 */
export const OVERLAY_KEYS: readonly { readonly name: string; readonly action: Action }[] = Object.freeze([
  ...KEYPAD_KEYS.map((k) => ({ name: k.name, action: k.action })),
  { name: 'Quit', action: { kind: 'quit' } },
]);

/** Longest name in the list, for column alignment. Computed, never hardcoded. */
const NAME_WIDTH = Math.max(...OVERLAY_KEYS.map((k) => k.name.length));

/**
 * Do these describe the same action?
 *
 * Structural, and NOT `JSON.stringify(a) === JSON.stringify(b)`: that compares SERIALIZATIONS, so
 * writing `{ n: 1, kind: 'pf' }` in either table would silently stop matching. The failure mode
 * would be a blank chord, which this overlay renders as "no chord exists" -- a wrong answer that
 * looks exactly like a right one. `pf`/`pa` carry `n` and `type` carries `text`; every other
 * member of the union is its `kind` alone (`frontend/src/keymap.ts:43-88`).
 */
const sameAction = (a: Action, b: Action): boolean =>
  a.kind === b.kind
  && ('n' in a ? 'n' in b && a.n === b.n : !('n' in b))
  && ('text' in a ? 'text' in b && a.text === b.text : !('text' in b));

/** How a user would describe the key that fires `action`, or `''` if nothing is bound to it. */
const chordFor = (action: Action): string =>
  TERMINAL_BINDINGS.find((b) => sameAction(b.action, action))?.chord ?? '';

/**
 * Widest chord any key in the table has, so the chord column has a width of its own.
 *
 * Over the chords of `KEYPAD_KEYS` and not over all of `TERMINAL_BINDINGS`: a chord bound to an
 * action no key in the table names would widen every line for nothing. (Both give 9 today --
 * `Shift-Tab`, `Backspace` and `Shift-F10`-`Shift-F12` -- so no test can tell them apart; recorded
 * as intent, not as measured.)
 */
const CHORD_WIDTH = Math.max(...KEYPAD_KEYS.map((k) => chordFor(k.action).length));

/**
 * The width of EVERY line, which is what makes the list OPAQUE.
 *
 * Mark and space (2), the name column, the two-space gap, and the chord column. Lines used to be
 * `trimEnd()`ed to their natural length, and the keys with no chord therefore ended at the name
 * -- so the host's own cells stayed visible to the right of them, LANDING IN THE CHORD COLUMN and
 * reading as a chord the key has not got. Measured over a real pty against a host whose screen row 1
 * read `HELLO TN3270`: the PF16 row rendered as `  PF16 TN3270`.
 *
 * PADDED HERE AND NOT IN `render.ts`, although opacity is a drawing concern: the renderer is handed
 * a WINDOW of these lines (`app.ts`'s `overlayWindow`), so the widest line it can see is not the
 * widest line in the list -- a screenful of short lines would pad to a narrower rectangle and
 * bleed again. This module is the only place that knows all 50.
 *
 * Never truncates: `padEnd` alone, so a chord longer than `CHORD_WIDTH` could not silently lose its
 * tail. It cannot happen -- the width is derived from the same chords -- and if the derivation broke,
 * the lines would differ in length and the uniform-width test would redden rather than the overlay
 * lying about a chord.
 */
const LINE_WIDTH = 2 + NAME_WIDTH + 2 + CHORD_WIDTH;

/**
 * One line per key, in table order: a selection mark, the name, then the chord.
 *
 * Returns all 50, which is taller than `OVERLAY_MIN.rows`. SCROLLING IS THE CALLER'S JOB -- the
 * caller takes a window of these. Keeping the window out of here is what lets the whole list be
 * asserted without a terminal.
 *
 * A `selected` outside the list marks nothing, so a caller with no selection yet can render the
 * list unmarked rather than having to fake an index.
 *
 * EVERY LINE IS `LINE_WIDTH` WIDE, padding included -- see that constant for why. One visible
 * consequence: the selected line is a full-width reverse-video bar rather than a highlighted
 * fragment, which is what a selection in a list should look like anyway.
 */
export function overlayLines(selected: number): readonly string[] {
  return OVERLAY_KEYS.map((k, i) => {
    const mark = i === selected ? '>' : ' ';
    return `${mark} ${k.name.padEnd(NAME_WIDTH)}  ${chordFor(k.action)}`.padEnd(LINE_WIDTH);
  });
}

/** Clamped, never wrapped: see the test for why. */
export function moveSelection(selected: number, delta: number): number {
  return Math.min(OVERLAY_KEYS.length - 1, Math.max(0, selected + delta));
}

export function overlayFits(terminal: Geometry): boolean {
  return terminal.rows >= OVERLAY_MIN.rows && terminal.cols >= OVERLAY_MIN.cols;
}

/**
 * The action the selected line fires.
 *
 * Clamped with the same rule as `moveSelection`, so an out-of-range index cannot return
 * `undefined` and crash `applyAction` on a keystroke.
 */
export function selectedAction(selected: number): Action {
  return OVERLAY_KEYS[Math.min(OVERLAY_KEYS.length - 1, Math.max(0, selected))]!.action;
}
