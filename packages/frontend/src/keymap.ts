/**
 * Terminal byte sequences to NAMED 3270 actions.
 *
 * This module decides nothing about 3270 semantics. It answers one question --
 * "which named action did the user just press?" -- and `Keyboard` in core owns
 * everything that follows: field-aware typing, tab, EraseEOF, insert mode, and
 * the keyboard-lock rules. So the action names here are deliberately the same
 * ones the CLI's command table uses, and adding a key is a table entry.
 *
 * ## WHERE THESE SEQUENCES CAME FROM
 *
 * All of them were measured with `tput -T xterm-256color <cap>` on the
 * development box rather than taken from memory or from the plan. Two
 * corrections to the plan came out of that, both the same shape:
 *
 * **The arrow keys and Home have TWO encodings each, and terminfo reports the
 * one the plan did not.** `tput kcuu1` gives `\x1bOA` (SS3) and `tput khome`
 * gives `\x1bOH`, while the plan's tests used `\x1b[A` and `\x1b[H` (CSI). Both
 * are correct: xterm sends CSI in normal cursor mode and SS3 once DECCKM is set,
 * and `smkx` is exactly `\x1b[?1h\x1b=`. terminfo documents the application-mode
 * form because it assumes `smkx` has been sent. Since any layer -- us, tmux,
 * screen -- can flip that mode, BOTH are in the table. Supporting one would lose
 * the arrow keys outright, depending on the terminal.
 *
 * The function keys needed no correction: `kf1`-`kf24` matched the plan exactly,
 * including the irregularity worth knowing about -- F7-F11 are `18/19/20/21/23~`,
 * with **no `22~`** -- and shifted Fn is `;2` with PF(n+12), the c3270
 * convention.
 *
 * ## PARTIAL VERSUS NULL IS THE INTERESTING PART
 *
 * A lone ESC is both a legal keypress and the first byte of every function key,
 * so it cannot be resolved from the buffer alone. This module reports that fact
 * and refuses to guess; `app.ts` owns what happens next -- arming a timer for a
 * lone ESC just as it does for a genuinely unfinished multi-byte sequence like
 * `\x1b[`, but PROMOTING it to a Meta prefix for PA1/PA2/PA3 on expiry rather
 * than discarding it. Guessing here would either eat the following keystroke
 * or emit a spurious PA.
 */

import { PF_AIDS, type KeyAction } from '@tn3270/core';

/**
 * Every KEYBOARD-AND-AID kind -- `type`, `enter`/`clear`, `pf`/`pa`, `reset`, the four arrows,
 * `home`, `tab`, `backTab`, `newline`, `backspace`, `delete`, `eraseEOF`, `eraseInput`, `dup`,
 * `fieldMark`, `insert`, `toggleInsert`, `attn`, `sysreq` -- is `@tn3270/core`'s own `KeyAction`,
 * reused here rather than redeclared so the two unions cannot drift (keyboard-semantics spec,
 * section A, "One way in"). `Session.run` is the only route by which one of these reaches the
 * keyboard or the host; see `applyAction`. Field names (`text` on `type`, `n` on `pf`/`pa`) are
 * `KeyAction`'s own, chosen there to match what this file used to spell out by hand.
 *
 * Two notes that used to sit beside the `dup`/`fieldMark` and `newline` members of THIS union,
 * before it reused `KeyAction` instead of declaring them itself -- kept here, rather than moved
 * into `KeyAction` (core, which has no front-end concerns and no terminal keymap to reference):
 *
 * DUP AND FIELD MARK ARE TYPED CHARACTERS, NOT AIDS -- see `applyAction` and
 * `Keyboard.dup`/`Keyboard.fieldMark` in core.
 *
 * NEWLINE HAS NO CHORD, IN EITHER FRONT END, AND THAT IS A MEASURED DECISION RATHER THAN AN
 * OVERSIGHT. c3270 binds Newline to Ctrl-J in BOTH its keymaps -- `Ctrl<Key>j: Newline()` at
 * Common/fb-c3270:190 in the non-Windows table a terminal build reads, and `Ctrl <Key>j:
 * Newline()` at :100 in the _WIN32 one -- but Ctrl-J IS `\n` (0x0a), which `buildTable` below
 * already maps to `enter` for terminals that send LF for Return. ONE BYTE CANNOT BE BOTH, and
 * Enter is the AID that submits the screen; quietly turning Return into a cursor move is not a
 * trade this feature gets to make. x3270's Shift-Return is no help either: terminals do not
 * report modifiers on Return. Recorded as the user's call on 2026-09-14 --
 * "leave SysReq and Newline to the keypad, where a button has no spelling problem" --
 * and `newline` is the other half of that decision, not a reversal of it: the keypad button
 * and the TUI overlay are Newline's routes, exactly as they are Sys Req's.
 */
/**
 * What a `selectionKey` asks the renderer to do (15d piece C2): Select All, Unselect, grow the
 * selection one cell in a direction (x3270's Shift-arrow `KybdSelect`), or Cut.
 */
export type SelectionOp = 'all' | 'none' | 'up' | 'down' | 'left' | 'right' | 'cut';

export type Action =
  | KeyAction
  // Not a 3270 key at all: it shows or hides the front end's own virtual keypad, and
  // `applyAction` throws on it exactly as it does on `quit`. It lives in this union because
  // the chord that opens the keypad, the GUI's Alt-K and the `BINDING_INTENT` row must all
  // name it the way every other action is named.
  //
  // NOT because a keypad BUTTON needs it: `KEYPAD_KEYS` must contain neither this nor
  // `quit`, since a drawn button for either would be a button whose only effect is to throw.
  | { kind: 'toggleKeypad' }
  // The front end's own FULL 122-KEY KEYBOARD surface, `Ctrl-B`, added 2026-10-22. `applyAction`
  // throws on it exactly as it does on `toggleKeypad` and `quit`: what a surface looks like is the
  // front end's business. It lives in this union so the chord, the GUI's menu item and the
  // browser's key mapper can all name it the way every other action is named.
  //
  // TWO OF THE FOUR FRONT ENDS IMPLEMENT IT, and that asymmetry is the design rather than an
  // omission: the TUI renders `KEYPAD_KEYS` as a 29-column name-and-chord LIST because it cannot
  // draw a keyboard -- c3270's own keypad is 78 columns wide and that front end refuses to draw
  // below 24x80 -- so `buildTable` below deliberately does NOT map `0x02`. The CLI has no
  // interactive surface at all.
  //
  // NEITHER `KEYPAD_KEYS` NOR `KEYBOARD_3279` MAY CONTAIN IT, for a sharper version of the reason
  // `toggleKeypad` gives: a drawn button for this would be a button that toggles the surface it is
  // drawn on. Both tables' tests pin that.
  | { kind: 'toggleKeyboard' }
  // The front end's MODEL/OVERSIZE CHOOSER, `Alt-M`, added 2026-11-04: the GUI's Model menu and the
  // web page's picker overlay, each choosing the geometry the NEXT connect uses. `applyAction`
  // throws on it exactly as it does on `toggleKeyboard`: what a menu or an overlay looks like is the
  // front end's business. It lives in this union so the chord, both DOM front ends and the GUI's
  // child-window funnel can name it the way every other action is named.
  //
  // THE CHOICE DOES NOT TRAVEL AS THIS ACTION. This only OPENS the chooser; what the operator picks
  // is a separate message per front end (the web page's `setGeometry`), because a model is not a
  // keystroke and this union carries no field for one.
  //
  // TWO OF THE FOUR FRONT ENDS IMPLEMENT IT, as with `toggleKeyboard`, and for a different reason:
  // the TUI changes SIZE by being resized and changes MODEL only by flag, so it has no chooser and
  // `buildTable` below maps no sequence to this kind. The CLI has `Set(model,...)` instead.
  //
  // NEITHER `KEYPAD_KEYS` NOR `KEYBOARD_3279` MAY CONTAIN IT: a 3279 had no model key, and a button
  // for it would be a button whose only effect is to throw.
  | { kind: 'geometryMenu' }
  // Opens the front end's file-transfer dialog, and `applyAction` throws on it for the same
  // reason it throws on `toggleKeypad`: what a dialog looks like is the front end's business.
  //
  // THE ONE ACTION THAT CANNOT BE COMPLETED BY THE KEY THAT STARTS IT. Every other member of
  // this union is self-contained -- an AID, a cursor move, a character -- but a transfer needs
  // a local path, a direction and a host file name, which is why it opens a form instead of
  // doing something. That is also why it is the first member `KEYPAD_KEYS` carries despite
  // `applyAction` throwing on it: unlike `toggleKeypad`, whose button would be a button that
  // toggles the surface it is drawn on, a transfer button is a perfectly sensible thing to
  // click -- the front end intercepts it exactly as it intercepts the chord. See the note on
  // `KeypadKey.action`.
  | { kind: 'transferForm' }
  // THE RECTANGLE, NOT THE TEXT, and that is forced rather than chosen: the renderer only ever
  // receives a `DrawList`, whose `DrawCell` carries a CG-order atlas glyph and NO character
  // (`canvas/src/drawlist.ts:111-121`). So the front end that holds the `Session` extracts the
  // text from `resolve(snapshot)`, where `text` and `hidden` both live. Sending coordinates is
  // also the discipline `keypadButtonCenter` already documents -- it keeps the seam honest.
  //
  // `applyAction` THROWS on this, like `quit`, `toggleKeypad` and `transferForm`: what a clipboard
  // is belongs to the front end, and the GUI has an OS clipboard where the gateway has the
  // operator's browser.
  //
  // SPELLED INLINE AND NOT IMPORTED AS `CellRect`, WHICH IS NOT AN OVERSIGHT: `CellRect` lives in
  // `@tn3270/canvas`, and the graph is `core <- frontend <- { cli, tui, canvas, gui, web }` --
  // `frontend` importing from `canvas` would INVERT it and create a cycle (verified from the
  // package.json files: `canvas` depends on `frontend`, not the reverse). The four fields are
  // structurally identical, so `extractText(cells, cols, action.rect)` typechecks without a cast.
  // Do not "tidy" this into an import.
  | { kind: 'copy'; rect: { top: number; left: number; bottom: number; right: number } }
  /**
   * A mouse click on a screen cell (15d piece A), raised by `canvas/src/renderer.ts` and the TUI.
   * `clicks` is the count within x3270's 300 ms (1 moves the cursor, 2 a word, 3 a line).
   *
   * `gen` is the renderer's press number, incremented on every press, per renderer. The answer to
   * a word or line click travels back as a gateway `select` frame or an IPC `select` message and
   * reaches the renderer through `onSelect`, and the renderer ignores any answer whose `gen` is
   * not its latest. A producer with no `onSelect` (the TUI) may send any integer.
   *
   * Resolved by `resolveClick` (`frontend/src/click.ts`, Task 4) in each front end, and
   * `applyAction` refuses it.
   *
   * RAISED BY `renderer.ts` SINCE 2026-12-22, and so is `selected`: a release that was not a drag
   * sends `click`, and a finished drag or `onSelect` answer sends `selected`. The gateway
   * (`web/src/main.ts`) resolves `click` and answers a word or line with `select`, and swallows
   * `selected`. The GUI's main (`gui/src/mouseActions.ts`) resolves `click` the same way and
   * writes PRIMARY from `selected` on Linux.
   * The TUI (`tui/src/app.ts`'s `onMouse`) builds a `click` from an xterm SGR or X10 mouse report
   * since 2026-12-23 and hands it straight to `resolveClick` -- always click 1 and `gen` 0, since
   * c3270 has no word or line select -- so it never sends `selected`.
   *
   * NO SEMICOLONS AT THE ENDS OF LINES IN THIS COMMENT OR THE NEXT: `frontend/test/helpers/
   * actionKinds.ts` reads this union up to the first semicolon-newline, so one here would cut
   * the scan short.
   */
  | { kind: 'click'; row: number; col: number; clicks: 1 | 2 | 3; gen: number }
  /**
   * A selection was finished (a drag, or an `onSelect` answer). The Linux GUI writes PRIMARY from
   * it, and everyone else ignores it. `applyAction` refuses it. The rect is spelled inline for the
   * reason `copy`'s is: `CellRect` is `canvas`'s, and `frontend` must not import from `canvas`.
   */
  | { kind: 'selected'; rect: { top: number; left: number; bottom: number; right: number } }
  /**
   * A light-pen selection at a screen cell (15d piece B), x3270's `MouseSelect` on a Ctrl-Shift
   * primary press (x3270/fb-x3270:289, `:Ctrl Shift<Btn1Down>: MouseSelect()`). Raised by
   * `canvas/src/renderer.ts`'s `mousedown` at the press (`isLightpenPress`, `canvas/src/keys.ts`),
   * and resolved by `resolveLightpen` (`frontend/src/lightpen.ts`) in the GUI's main and the
   * gateway, which re-check the cell against the current screen. The TUI never raises it: c3270
   * has no light-pen gesture, and its keypad's Cursor Select is the `cursorSelect` key action
   * instead. `applyAction` refuses it.
   */
  | { kind: 'lightpen'; row: number; col: number }
  /**
   * PASTE FROM THE SELECTION, x3270's `insert-selection` (15d C1). Raised by the GUI's renderer on
   * a middle-button release and by Shift-Insert. Main reads PRIMARY on Linux and CLIPBOARD
   * elsewhere, then pastes at the CURSOR, not the pointer (x3270's `<Btn2Up>` and
   * `Shift<Key>Insert`, x3270/fb-x3270:200-209). `margin: false` is `-nomargin` (Alt/Meta).
   * Front-end owned: `applyAction` throws on it, and the gateway refuses it at decode, because a
   * browser cannot read PRIMARY and pastes through its own `paste` event instead.
   */
  | { kind: 'insertSelection'; margin: boolean }
  /**
   * THE OPERATOR ASKED TO COPY, CARRYING NO RECT. 2026-10-27, for the web copy gesture.
   *
   * SEPARATE FROM `copy` BECAUSE A KEY MAPPER CANNOT SEE A SELECTION. The spec for this feature
   * first said the chord should raise `{kind:'copy', rect}` straight from `canvas/src/keys.ts`, and
   * that is not implementable: `copy` above requires the four rect fields, while `actionForKey(e:
   * KeyLike)` (`canvas/src/keys.ts:164`) is a pure function of one key event, and the selection
   * lives in `canvas/src/renderer.ts`'s module-level `anchor`/`focus` (`:88-89`). So the keymap
   * raises the INTENT and the renderer -- the one place that holds the rectangle -- turns it into a
   * real `copy`.
   *
   * BOTH HALVES NOW EXIST, and this paragraph used to say the opposite. Written in `7f2f52e` --
   * which added this member, `applyAction`'s throw and the gateway's refusal, but NOTHING that
   * produces the kind -- it read "That conversion is a LATER TASK of this feature; this member is
   * the vocabulary it needs, and nothing raises the kind yet". True for exactly two commits.
   * `9e14d86` made `actionForKey` RAISE it from `Ctrl-Shift-C` / `Cmd-Shift-C`
   * (`canvas/src/keys.ts`, the branch above the case-folded `CTRL` lookup), and `9a6e53e` made
   * `canvas/src/renderer.ts`'s keydown listener CONVERT it, intercepting the kind before
   * `clearSelection()` and calling `copySelection()`. `4d56edb` then added the Electron GUI's
   * `requestCopy` drop, which is what keeps the kind out of `applyAction` in a child window.
   *
   * CITED BY COMMIT AND BY NAME RATHER THAN BY LINE, because the line numbers in the paragraph
   * above this one have already been falsified once on this branch -- see the note on
   * `renderer.ts`'s `__tn3270Copy` global, where two citations drifted within one commit of being
   * written. A "not yet" is the shape that rots fastest: nothing fails when it comes true.
   *
   * THE SEVENTH KIND `applyAction` THROWS ON, so the front end that raises it must own it, and a
   * front end that forgot gets a loud failure instead of a chord that silently does nothing.
   *
   * THAT IS THE ONLY RESPECT IN WHICH IT RESEMBLES `toggleKeypad`, and the distinction is worth
   * drawing because the spec and the plan both got it wrong: the two-step CONVERSION above is
   * `transferForm`'s shape, not `toggleKeypad`'s. `toggleKeypad` is terminally intercepted --
   * `web/src/bridgecore.ts` calls `deps.toggleKeypad?.()` and returns, converting it to nothing --
   * whereas `transferForm` opens an overlay that LATER emits different messages, which is exactly
   * what `requestCopy` does in becoming a `copy`.
   *
   * IT MUST NEVER REACH A `Session`, AND THE GATEWAY REFUSES IT AT DECODE for a reason that does
   * not expire the way `copy`'s and `paste`'s did (`web/src/protocol.ts`): the server does not know
   * which cells the operator dragged, so there is no message it could send back that would make
   * this kind actionable there. `copy` carries the rectangle and is answered with `copyText`; this
   * carries nothing, and the browser is the only party that can supply what is missing. So it takes
   * `quit`'s branch of that file's two-branch rule -- a REJECTION -- rather than the interception
   * branch. (`toggleKeypad` was itself rejected there once, in `c94979f`, before `2fb921c`
   * replaced that stop-gap with the interception it has now; so "rejection" and "interception" are
   * branches a kind can move between, not permanent labels. What makes this one permanent is that
   * the server can never acquire the rectangle.)
   *
   * NO FIELDS MEANS NOTHING TO SHAPE-CHECK, which is the one way it is easier than `copy`: the
   * refusal is unconditional, so there is no malformed-field path to bound.
   */
  | { kind: 'requestCopy' }
  /**
   * THE SELECTION KEYS (15d piece C2): Select All, Unselect, Shift-arrow growth and Cut, raised by
   * the key mapper and consumed by `canvas/src/renderer.ts`. An INTENT, like `requestCopy` above
   * and for its reason: only the renderer holds the selection, so it must never reach a `Session`.
   * `applyAction` throws on it, the gateway refuses it at decode, and the GUI's main drops it.
   *
   * ONE KIND WITH AN `op` RATHER THAN SEVEN KINDS, because each intent kind costs a throw in
   * `applyAction`, a refusal in the gateway's decoder and a drop in the GUI's main. `op` is
   * shape-checked by `checkMouseAction` (`frontend/src/actionShape.ts`).
   */
  | { kind: 'selectionKey'; op: SelectionOp }
  /**
   * CUT'S BLANKING HALF (15d piece C2): `Session.cut` over `rect`, through `applyCut`
   * (`frontend/src/cutAction.ts`). A WIRE ACTION, unlike `selectionKey`: the renderer sends it
   * AFTER the selection's `copy`, on the same ordered channel, so the copy reads the cells before
   * they are blanked. It only blanks, in the GUI and the gateway alike. `applyAction` throws on it
   * because the refusal is a warning only the front end can show. The rect is spelled inline for
   * `copy`'s reason.
   *
   * `text` IS WHAT THE BROWSER CONFIRMED IT COPIED (15d piece C2 review), and the gateway REQUIRES
   * it (`web/src/protocol.ts`): the browser's copy came from text prefetched earlier, so a host
   * write landing before the gateway reads this frame would otherwise be blanked unseen and
   * uncopied. `applyCut` refuses (`screen changed`) unless a copy of `rect` NOW is exactly this.
   * OPTIONAL HERE because the GUI's renderer omits it, and honestly: there main copies and cuts the
   * same current screen on one channel, so main has nothing to compare it with.
   */
  | { kind: 'cut'; rect: { top: number; left: number; bottom: number; right: number }; text?: string }
  /**
   * PASTE, 2026-10-23, AND IT IS DELIBERATELY NOT `type` (`KeyAction`'s member, reused above) --
   * BUT NOT FOR THE REASON THE PLAN GAVE.
   *
   * The plan for this feature said that carrying a paste as `type` would send every `\n` as
   * **Enter, an AID that submits a half-filled panel to a live host** and every `\f` as **Clear,
   * which wipes the screen**. THAT IS TRUE OF x3270 AND FALSE OF THIS CODE, and the difference was
   * MEASURED rather than reasoned: `applyAction` dispatches `type` to `Keyboard.typeString`, which
   * is a bare loop over `type(ch)`; `Keyboard` contains no reference to `AID` or `sendAID` at all,
   * and `type` routes every character through `CodePage.fromUnicode`. Driven directly,
   * `typeString('AB\nC\fD')` leaves cells `c1 c2 25 c3 0c c4` -- the `\n` and `\f` land as the
   * EBCDIC bytes 0x25 and 0x0c IN THE BUFFER, and nothing reaches the wire.
   *
   * SO THE REAL DEFECT IS CORRUPTION, NOT SUBMISSION, and it is still a defect worth a separate
   * kind. Those two control bytes are written into fields as though they were characters, the MDT
   * is set on each field they touch, and the next AID the operator does send carries them to the
   * host as field data. `pasteString` instead gives `\n` a newline (suppressed after a wrap), `\f`
   * a SPACE, drops `\r` so CRLF text gains no stray character per line, aborts on a keyboard lock
   * or a wrap past the start, and returns `{typed, dropped, reason?}` -- none of which `typeString`
   * has. Those rules are measured from x3270's `Common/kybd.c`; the line numbers are tabulated in
   * `paste.ts`'s header and are deliberately NOT repeated here, there being no second copy to keep
   * in step and no reference checkout in this repo to re-verify them against.
   *
   * SO THE TEXT IS THE SAME AND THE SEMANTICS ARE NOT, which is what earns a separate kind.
   *
   * `applyAction` THROWS on this, like `copy` and the four before it: a clipboard belongs to the
   * front end, and for `paste` the text comes from the OPERATOR's machine -- the OS clipboard in
   * the GUI, a browser `paste` event at the far end of a socket in the gateway.
   */
  | { kind: 'paste'; text: string }
  | { kind: 'quit' };

/**
 * Sentinel: these bytes are a valid PREFIX of a longer sequence, so the caller
 * must wait for more input rather than acting or discarding.
 *
 * Returning `null` instead would conflate "wait" with "impossible", and the
 * caller's two correct responses to those are opposite: keep buffering, versus
 * throw the bytes away. A bare ESC is the case that matters -- it is a legal key
 * AND the start of every function key, and this module cannot tell them apart
 * from bytes alone. app.ts owns what happens next -- timing it out the same as
 * an unfinished sequence, but promoting it to a Meta prefix on expiry rather
 * than discarding it; this module stays pure.
 */
export const PARTIAL = Symbol('partial');

/**
 * The PF sequences, `tput kf1`..`kf24`. PF(n) for F(n), PF(n+12) for Shift+F(n).
 * Note the gap: there is no `22~`.
 */
const PF_KEYS: readonly (readonly [string, number])[] = [
  ['\x1bOP', 1], ['\x1bOQ', 2], ['\x1bOR', 3], ['\x1bOS', 4],
  ['\x1b[15~', 5], ['\x1b[17~', 6], ['\x1b[18~', 7], ['\x1b[19~', 8],
  ['\x1b[20~', 9], ['\x1b[21~', 10], ['\x1b[23~', 11], ['\x1b[24~', 12],
  ['\x1b[1;2P', 13], ['\x1b[1;2Q', 14], ['\x1b[1;2R', 15], ['\x1b[1;2S', 16],
  ['\x1b[15;2~', 17], ['\x1b[17;2~', 18], ['\x1b[18;2~', 19], ['\x1b[19;2~', 20],
  ['\x1b[20;2~', 21], ['\x1b[21;2~', 22], ['\x1b[23;2~', 23], ['\x1b[24;2~', 24],
];

/**
 * One row of the terminal keymap: the bytes, the action they decode to, and what a person would
 * call the key that sends them.
 *
 * THE NAME LIVES ON THE ROW so that anything showing a chord to an operator -- the TUI's
 * special-keys overlay -- reads it from the table the decoder itself is built from, and cannot
 * claim a key the decoder does not honor. It used to read `BINDING_INTENT` instead, which names
 * REPRESENTATIVE keys only (F1, F3, F12, Shift-F1), so 20 PF keys the TUI binds showed no chord.
 * `bindings.test.ts` holds the two tables' spellings together.
 *
 * Several rows may share an action (CSI and SS3 arrows; `\r` and `\n` for Enter). Rows are in
 * table order and the FIRST row for an action is its canonical chord.
 */
export interface TerminalBinding {
  readonly sequence: string;
  readonly action: Action;
  /** How a user would describe the key: `F2`, `Shift-F2`, `Ctrl-A`. */
  readonly chord: string;
}

/** `F(n)` for PF1-12, `Shift-F(n-12)` for PF13-24: the convention `PF_KEYS` is laid out in. */
const pfChord = (n: number): string => (n <= 12 ? `F${n}` : `Shift-F${n - 12}`);

function buildBindings(): readonly TerminalBinding[] {
  const rows: TerminalBinding[] = [];
  const bind = (sequence: string, action: Action, chord: string): void => {
    rows.push(Object.freeze({ sequence, action, chord }));
  };
  for (const [seq, n] of PF_KEYS) bind(seq, { kind: 'pf', n }, pfChord(n));

  // Cursor keys and Home, BOTH encodings -- see the header note on DECCKM.
  bind('\x1b[A', { kind: 'up' }, 'Up');
  bind('\x1b[B', { kind: 'down' }, 'Down');
  bind('\x1b[C', { kind: 'right' }, 'Right');
  bind('\x1b[D', { kind: 'left' }, 'Left');
  bind('\x1bOA', { kind: 'up' }, 'Up');
  bind('\x1bOB', { kind: 'down' }, 'Down');
  bind('\x1bOC', { kind: 'right' }, 'Right');
  bind('\x1bOD', { kind: 'left' }, 'Left');
  bind('\x1b[H', { kind: 'home' }, 'Home');
  bind('\x1bOH', { kind: 'home' }, 'Home');

  bind('\x1b[Z', { kind: 'backTab' }, 'Shift-Tab'); // tput kcbt
  bind('\x1b[3~', { kind: 'delete' }, 'Delete');   // tput kdch1
  bind('\x7f', { kind: 'backspace' }, 'Backspace');   // tput kbs
  bind('\t', { kind: 'tab' }, 'Tab');
  bind('\r', { kind: 'enter' }, 'Enter');
  // Some terminals send LF for Return. NAMED Ctrl-J, which is the key that sends LF everywhere,
  // and never shown: `\r` comes first, so Enter's canonical chord is `Enter`.
  bind('\n', { kind: 'enter' }, 'Ctrl-J');

  // `\x1b[4~` is vt220 Select/End. Bound to EraseEOF as a deliberate CHOICE,
  // following c3270; it is not a terminfo-derived mapping.
  bind('\x1b[4~', { kind: 'eraseEOF' }, 'End');

  // The Insert key toggles insert mode, as x3270 does (fb-x3270:210). MEASURED:
  // `tput kich1` is `\x1b[2~` on the development box.
  bind('\x1b[2~', { kind: 'toggleInsert' }, 'Insert');

  // Control keys. Ctrl-C is Clear, not interrupt: Clear is an AID a 3270 user
  // needs constantly (it dismisses MORE...), and Ctrl-] is the way out.
  // Attn is c3270's Ctrl-A (Common/fb-c3270:83). NOT AN AID, but not unconditionally a Telnet
  // BREAK either -- `Session.sendAttn` (core/src/session.ts) sends IAC IP on a bound TN3270E
  // session, sets the OIA's `X -f` with nothing on the wire on an unbound one, and BREAK only
  // on a classic session. See packages/core/test/tn3270e-session.test.ts for all three.
  bind('\x01', { kind: 'attn' }, 'Ctrl-A');
  bind('\x03', { kind: 'clear' }, 'Ctrl-C');
  bind('\x12', { kind: 'reset' }, 'Ctrl-R');
  bind('\x15', { kind: 'eraseInput' }, 'Ctrl-U');
  bind('\x1d', { kind: 'quit' }, 'Ctrl-]');
  // Ctrl-Q quits too: Ctrl-] needs AltGr on German and French layouts, and whether a terminal then
  // sends 0x1d is up to the terminal. A letter chord every layout can type; raw mode turns IXON off,
  // so 0x11 reaches us rather than being eaten as XON. Listed AFTER Ctrl-], which stays the chord
  // the Ctrl-K list shows (the first row for an action is the canonical one).
  bind('\x11', { kind: 'quit' }, 'Ctrl-Q');

  // Dup and Field Mark are c3270's own Ctrl-D and Ctrl-F, and BOTH of its keymaps agree:
  // `Ctrl<Key>d: Dup()` / `Ctrl<Key>f: FieldMark()` at Common/fb-c3270:186-187 (the
  // non-Windows table, which a terminal build reads) and the same pair at :88 and :93 in the
  // _WIN32 one. They are TYPED CHARACTERS, not AIDs -- see the note on the Action union.
  bind('\x04', { kind: 'dup' }, 'Ctrl-D');
  bind('\x06', { kind: 'fieldMark' }, 'Ctrl-F');
  // The keypad/overlay toggle, ALSO c3270's own: `Ctrl<Key>k: Keypad()`, fb-c3270:191. Its
  // _WIN32 keymap spells the same command Alt-K (:48), which would arrive here as `ESC k` --
  // and new bindings do not go down the ESC path, whose two regressions are recorded in
  // app.ts. The canvas front ends, which read a real KeyboardEvent and so have no ESC
  // ambiguity, accept both. Sys Req gets NO chord: c3270 defines none in either keymap, which
  // is why the TUI's overlay is its only keyboard route.
  bind('\x0b', { kind: 'toggleKeypad' }, 'Ctrl-K');
  // The transfer form. NOT c3270's -- it binds no transfer key at all, in either half of
  // fb-c3270, so there is no reference spelling to match and the choice is ours. `0x14` is free
  // in both of its keymaps and was free here: the control bytes this table already takes are
  // 01 03 04 06 0b 12 15 1d 7f.
  bind('\x14', { kind: 'transferForm' }, 'Ctrl-T');

  // The PA keys have no terminal equivalent, so ESC-digit, as c3270 does.
  bind('\x1b1', { kind: 'pa', n: 1 }, 'Alt-1');
  bind('\x1b2', { kind: 'pa', n: 2 }, 'Alt-2');
  bind('\x1b3', { kind: 'pa', n: 3 }, 'Alt-3');
  return Object.freeze(rows);
}

/** The terminal keymap, row by row. `TABLE` below is built from this and nothing else. */
export const TERMINAL_BINDINGS: readonly TerminalBinding[] = buildBindings();

const TABLE: ReadonlyMap<string, Action> =
  new Map(TERMINAL_BINDINGS.map((b) => [b.sequence, b.action]));

/** Every prefix of every table key, so PARTIAL is a lookup and not a scan. */
const PREFIXES: ReadonlySet<string> = (() => {
  const s = new Set<string>();
  for (const key of TABLE.keys()) {
    for (let i = 1; i < key.length; i++) s.add(key.slice(0, i));
  }
  return s;
})();

/** Printable ASCII, the only thing a 3270 field accepts as typed text. */
function isPrintable(b: number): boolean {
  return b >= 0x20 && b <= 0x7e;
}

/**
 * How many leading bytes are printable ASCII; 0 if the first one is not.
 *
 * Exported so `app.ts` can consume a typed run in one pass instead of probing
 * prefix by prefix, which is O(n^2) on a paste. The printability rule stays here,
 * with the table, rather than being restated by the caller.
 */
export function printableRun(bytes: Uint8Array): number {
  let n = 0;
  while (n < bytes.length && isPrintable(bytes[n]!)) n++;
  return n;
}

/**
 * The longest sequence in the table, so a caller can bound its prefix scan.
 *
 * DERIVED, not written down: a longer key added below raises this automatically,
 * where a literal 7 would silently stop matching the new key's last byte.
 */
export const MAX_SEQUENCE_LENGTH: number =
  Math.max(...[...TABLE.keys()].map((k) => k.length));

/**
 * The action for a buffer of terminal input.
 *
 * `PARTIAL` means "a longer sequence may still arrive"; `null` means "discard".
 * The caller must treat those differently -- see the note on PARTIAL.
 */
export function lookup(bytes: Uint8Array): Action | typeof PARTIAL | null {
  // An empty buffer is not a prefix of anything; returning PARTIAL here would
  // park the reader in a waiting state that only a timeout could leave.
  if (bytes.length === 0) return null;

  const seq = String.fromCharCode(...bytes);
  const exact = TABLE.get(seq);
  if (exact !== undefined) return exact;

  // A complete match is checked FIRST, so a key that is also a live prefix
  // resolves rather than waits.
  //
  // NO TEST CAN CURRENTLY PIN THIS ORDER, verified by mutation: swapping these
  // two blocks leaves all 25 tests green, because no key in TABLE is a proper
  // prefix of another one. (The near misses are not prefixes: `\x1b[15~` and
  // `\x1b[15;2~` diverge at `~` versus `;`, and PA1's `\x1b1` differs from
  // `\x1b[1;2P` at the second byte.) The order is kept because it becomes
  // load-bearing the moment a terminal needs a key that IS a prefix of another
  // -- then exact-first is the difference between acting and hanging until the
  // ESC timer fires. Do not write a test claiming to pin it as it stands.
  if (PREFIXES.has(seq)) return PARTIAL;

  // A run of printable bytes is typed text. Handling the whole run rather than
  // one byte keeps paste working without the caller re-entering per byte.
  let printable = true;
  for (const b of bytes) {
    if (!isPrintable(b)) { printable = false; break; }
  }
  if (printable) return { kind: 'type', text: seq };

  return null;
}

/**
 * Is this a PF number the architecture defines? Guards a hand-built action.
 *
 * The upper bound is `PF_AIDS.length`, NOT a literal 24: core's table of AID
 * bytes is the authority on how many PF keys exist, and a second hardcoded 24
 * here would be a copy to keep in step for no benefit.
 */
export function isValidPf(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= PF_AIDS.length;
}
