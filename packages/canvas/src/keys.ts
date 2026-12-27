import type { Action, SelectionOp } from '@tn3270/frontend';

/**
 * Chromium `KeyboardEvent` to a named 3270 action.
 *
 * The GUI's counterpart to the terminal keymap, and deliberately NOT derived from it: that
 * table is measured byte sequences and this one matches `key` names, so a shared
 * abstraction over both would be an untested third thing. What IS shared is the `Action`
 * vocabulary from `@tn3270/frontend`, and `BINDING_INTENT` there records which key is meant
 * to do what -- `keys.test.ts` checks this mapper against it, so a key added to one front
 * end is visibly missing from the other.
 *
 * ## RETURNS null RATHER THAN GUESSING
 *
 * An unknown key must do nothing. Falling through to `type` would put the literal string
 * "AudioVolumeUp" into a field, and a bare `Shift` would type "Shift" -- both worse than
 * ignoring the key. An unmapped Ctrl chord is likewise dropped rather than typing its
 * letter: Ctrl-Z has no 3270 meaning, and inserting a bare "z" is not a reasonable guess.
 *
 * ## Ctrl-C IS CLEAR, Ctrl-] QUITS
 *
 * Correct for a 3270 and surprising to everyone: Clear is an AID a user needs constantly to
 * dismiss VM's `MORE...` state, so the usual instinct for escaping cannot be the way out.
 * The window says so at startup, as the TUI's banner does.
 */
export interface KeyLike {
  readonly key: string;
  /**
   * The PHYSICAL key. Load-bearing for Alt chords: on macOS, Option-1 reports
   * `key === '¡'`, so an `e.key` binding works on Linux and fails on a Mac.
   */
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  /**
   * `KeyboardEvent.getModifierState`. OPTIONAL, and the optionality is the point: a real
   * event always has it, but `Electron.sendInputEvent` synthesizes events that do not, and
   * `keyspec.ts` documents that an unrecognized spelling arrives as `key: ''` with no
   * methods at all. Code here must therefore treat its absence as "no AltGraph", never
   * call it unguarded.
   */
  readonly getModifierState?: (modifier: string) => boolean;
}

/**
 * Does this event carry a LAYOUT CHARACTER -- a character reachable only through a
 * layout-shift modifier?
 *
 * ## THE BUG THIS FIXES
 *
 * On a German, Spanish or Nordic layout the C programmer's characters live behind AltGr:
 * `{` is AltGr+7, `}` is AltGr+0, and `[`, `]`, `@`, `\` and `~` are AltGr chords too. Those
 * arrive with `altKey` set, so the Alt branch below dropped every one of them and a whole
 * class of keyboard could not type a brace into a field at all.
 *
 * `getModifierState('AltGraph')` is the portable signal (MDN,
 * `KeyboardEvent.getModifierState`): true for **Windows AltGr**, for **macOS Option**, and
 * for the **GTK level-3/5 shift** on Linux. Plain `altKey` cannot stand in for it, because
 * Windows reports AltGr AS ctrlKey+altKey -- so a `ctrlKey && altKey` test would swallow
 * genuine Ctrl-Alt chords, and an `altKey` test would steal Alt+digit from the PA keys.
 *
 * ## WHY THIS IS A FALLBACK AND NOT A BRANCH TAKEN FIRST
 *
 * MEASURED, and the first version of this fix got it wrong: on **macOS, Option sets
 * AltGraph too**, so checking it before the bindings made Option-1 type `¡` instead of
 * sending PA1 and Option-K type `˚` instead of toggling the keypad. That is precisely the
 * defect the notes on `KeyLike.code` and the PA tests already warn about -- a change that
 * works on Linux and silently breaks a Mac -- and the existing tests passed through it
 * because none of them set `getModifierState`.
 *
 * So the order is: **every binding gets its chance first**, and only a keystroke that no
 * binding claimed is reconsidered as a layout character. Option-1 still reaches PA1,
 * AltGr+7 still types `{`, because `Digit7` is in no table.
 *
 * NOT DRIVEN BY THE Xvfb HARNESS, and `keys.mjs` cannot be extended to cover it:
 * `sendInputEvent`'s modifier list (`electron.d.ts:8961`) has no `altgr`, so there is no way
 * to synthesize one of these events from the harness. `keys.test.ts` is the whole of the
 * cover, which is why it states both platforms' shapes explicitly.
 */
function layoutCharacter(e: KeyLike): Action | null {
  if (e.getModifierState?.('AltGraph') !== true) return null;
  // The same single-code-point rule the printable path uses, so a dead key (`key: 'Dead'`)
  // or an F-key with AltGr held still types nothing.
  if ([...e.key].length === 1) return { kind: 'type', text: e.key };
  return null;
}

/** Keys whose `key` value is a name rather than a character. */
const NAMED: Readonly<Record<string, Action>> = Object.freeze({
  Enter: { kind: 'enter' },
  ArrowLeft: { kind: 'left' },
  ArrowRight: { kind: 'right' },
  ArrowUp: { kind: 'up' },
  ArrowDown: { kind: 'down' },
  Home: { kind: 'home' },
  Backspace: { kind: 'backspace' },
  Delete: { kind: 'delete' },
  // vt220 Select/End bound to EraseEOF, following c3270 -- a CHOICE, not a derivation.
  End: { kind: 'eraseEOF' },
  // x3270's Toggle(insertMode), fb-x3270:210.
  Insert: { kind: 'toggleInsert' },
  // UNSELECT (15d piece C2). x3270 binds this Alt-U/Meta-U (fb-x3270:324-325), moved to Escape
  // because Option-U is a dead key on a Mac keyboard (it composes an accent) and so never
  // reaches the page as a plain keystroke there.
  Escape: { kind: 'selectionKey', op: 'none' },
});

/**
 * Shift-arrow growth (15d piece C2), x3270's `KybdSelect` (fb-x3270:211-214: `Shift<Key>Up:
 * KybdSelect(Up,PRIMARY)` and the same for Down/Left/Right).
 *
 * A `Map`, NOT a plain object indexed by `e.key`: `e.key` is a string this function does not
 * control, and a plain `{ArrowUp: ...}[key]` lookup answers from `Object.prototype` for a key
 * like `'constructor'` -- an inherited, non-`undefined` value the `named !== undefined` style
 * check elsewhere in this file would wrongly accept. A `Map` has no prototype chain to leak.
 */
const ARROW_OPS: ReadonlyMap<string, SelectionOp> = new Map([
  ['ArrowUp', 'up'], ['ArrowDown', 'down'], ['ArrowLeft', 'left'], ['ArrowRight', 'right'],
]);

/**
 * Modifier keys arrive as key events in their own right and mean nothing alone.
 * Without this, holding Shift types "Shift" into the field.
 */
const MODIFIERS: ReadonlySet<string> = new Set([
  'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph', 'NumLock', 'ScrollLock',
]);

/**
 * True for a key that is ONLY a modifier (`MODIFIERS` above). The renderer's status-line notice
 * (`statusNotice.ts`) is dismissed by the operator's next keystroke, and reaching for Shift or Ctrl
 * on the way to a chord is not one: the notice must survive the first half of `Ctrl-Shift-X`.
 */
export function isBareModifier(key: string): boolean {
  return MODIFIERS.has(key);
}

/**
 * The Ctrl chords a 3270 uses. Anything else with Ctrl held is dropped.
 *
 * `d`, `f` and `k` are c3270's own, from the keymap a terminal build reads:
 * `Ctrl<Key>d: Dup()`, `Ctrl<Key>f: FieldMark()`, `Ctrl<Key>k: Keypad()`
 * (Common/fb-c3270:186-187, :191). Matching the terminal keymap here is the point -- an
 * operator moving between the TUI and a window should not have to learn two sets.
 */
const CTRL: Readonly<Record<string, Action>> = Object.freeze({
  c: { kind: 'clear' },
  r: { kind: 'reset' },
  u: { kind: 'eraseInput' },
  ']': { kind: 'quit' },
  // Ctrl-Q quits too, because Ctrl-] needs AltGr on German and French layouts (BINDING_INTENT).
  // In the GUI the main process's per-window hook takes it first (gui/src/quitChord.ts); in a
  // browser it ends the session exactly as Ctrl-] does -- unless the browser itself owns Ctrl-Q
  // (Firefox on Linux quits), which no page can override.
  q: { kind: 'quit' },
  a: { kind: 'attn' },
  d: { kind: 'dup' },
  f: { kind: 'fieldMark' },
  k: { kind: 'toggleKeypad' },
  // The full 122-key keyboard, 2026-10-22. Free in both mappers -- the taken chords are
  // C R U ] Q A D F K T -- and claiming it also suppresses Firefox's bookmarks sidebar, which is
  // correct: `renderer.ts` calls `preventDefault` only for keys we claimed, so claiming it is
  // what makes it ours. Intercepted CLIENT-SIDE in both DOM front ends, exactly as `toggleKeypad`
  // is, and the gateway returns before `applyAction` for it -- see `web/src/main.ts`.
  b: { kind: 'toggleKeyboard' },
  /**
   * Ctrl-T, the transfer form -- `BINDING_INTENT`'s own spelling, now that the GUI has a dialog.
   *
   * THE GUI HAD THIS CHORD DEAD WHILE THE WINDOW WORKED, which is how this was found: a real
   * Electron run with `TN3270_GUI_KEYS=Ctrl+T` printed `keys: sent Ctrl+T` and NO `action:` line
   * at all, where a click on the `Xfer` keypad button opened the window fine. The keypad route
   * went through `KEYPAD_KEYS` and never through this table, so the one that was missing was also
   * the one no harness drove.
   *
   * ACCEPTED BY THE WEB FRONT END TOO, since this mapper is shared, and that is safe rather than
   * merely tolerable: `protocol.ts` now ACCEPTS the kind at decode, 2026-10-06 (`:382` and
   * following), and `web/src/transferGateway.ts` is the gateway half that runs a real transfer over
   * the socket -- file I/O against the OPERATOR's filesystem, not the gateway's. The browser could
   * already produce this kind from the `Xfer` button it draws today, so this entry needs no change:
   * it was already routing to an answer that exists, and that answer is now a real transfer rather
   * than a refusal.
   */
  t: { kind: 'transferForm' },
});

/** Physical digit keys that carry the PA keys when Alt is held. Same shape as CTRL. */
const PA_CODES: Readonly<Record<string, Action>> = Object.freeze({
  Digit1: { kind: 'pa', n: 1 },
  Digit2: { kind: 'pa', n: 2 },
  Digit3: { kind: 'pa', n: 3 },
});

export function actionForKey(e: KeyLike): Action | null {
  if (MODIFIERS.has(e.key)) return null;

  /**
   * COPY, on `Ctrl-Shift-C` (Linux, Windows) and `Cmd-Shift-C` (macOS). 2026-10-27.
   *
   * ## BEFORE THE `CTRL` LOOKUP, AND THAT ORDER IS THE WHOLE TRICK
   *
   * That lookup is case-folded, so `Ctrl-Shift-C` used to mean Clear just as `Ctrl-C` does --
   * DRIVEN, not assumed: both returned `{kind:'clear'}` before this branch existed. Taking the
   * shifted form for copy therefore requires getting in first; a `copy` entry in `CTRL` could not
   * work at all. Plain `Ctrl-C` is untouched and still Clear, which is the property the fold
   * exists to protect, and the comment on the lookup now says which of the two jobs it still has.
   *
   * ## WHY NOT THE NATIVE `copy` EVENT, WHICH IS HOW PASTE WORKS
   *
   * MEASURED, Electron 44.3.0 under Xvfb, in a real Chromium window with NO text selected in the
   * document -- our case, since the canvas selection is `renderer.ts`'s module-level
   * `anchor`/`focus` (`:88-89`) and not a DOM Range; there is no `getSelection` or `createRange`
   * CALL anywhere in `packages/canvas` or `packages/web` -- a claim about calls and not about
   * mentions, which matters because grepping for it finds only this sentence:
   *
   *     Ctrl-C        -> copy event FIRES, clipboardData present
   *     Cmd-C         -> no copy event
   *     Ctrl-Shift-C  -> no copy event
   *
   * So the native copy gesture on Linux is `Ctrl-C` -- the Clear AID -- and adopting it the way
   * paste adopted the native `paste` event would collide with the one binding this project has
   * decided must stay Clear on every platform. `menu.ts:56-72` records that decision AND records
   * rejecting the conditional form, "Ctrl-C copies when a selection exists and Clears when it does
   * not", because it makes a DESTRUCTIVE AID depend on invisible state. Paste got a free ride
   * because `keys.ts` never claimed `Ctrl-V`; copy gets none, so it needs an explicit chord.
   *
   * The same measurement is why macOS needs a binding rather than the browser default: `Cmd-C`
   * copies NOTHING from a canvas. A `null` from this mapper means "we declined it", never "the
   * platform handles it" -- the reading that made an earlier claim in this feature wrong.
   *
   * (2026-11-02: THAT `Cmd-C` ROW WAS MEASURED ON LINUX CHROMIUM, which binds no copy command to
   * Meta+C. On macOS the Edit menu's Copy command does raise the event, and since 2026-11-02
   * `forwardKeys.ts`'s `forwardCopy` listens for it. So `Cmd-C` now copies in the web gateway, but
   * through the event and not through this mapper. `Ctrl-C` still cannot reach it: the Clear claim
   * below cancels the keystroke, and that cancellation suppresses the copy event.)
   *
   * ## `requestCopy`, NOT `copy`
   *
   * `copy` carries a rect and this function is a pure function of one key event, so it cannot
   * see a selection -- the union member's own note in `frontend/src/keymap.ts` has the detail.
   * The renderer, which holds the rectangle, is what turns the intent into a real `copy`.
   *
   * ## `e.code`, AND NEITHER SPELLING OF `e.key` WOULD DO
   *
   * `e.key.toLowerCase()` is the fold itself: it is what makes `Ctrl-Shift-C` indistinguishable
   * from `Ctrl-C`, so the one chord whose discriminator IS Shift cannot be matched through it.
   * Raw `e.key === 'C'` fails differently -- `e.key` is the shifted, LAYOUT-DEPENDENT form, the
   * hazard `KeyLike.code`'s note records, and Shift inverts caps lock, so an operator with caps
   * lock on reports `key: 'c'` with `shiftKey` set. Matching the physical key is what `Alt-K`
   * above does, and for the same reason.
   *
   * ## THE MODIFIER GUARDS
   *
   * `!altKey` leaves `Ctrl-Alt-Shift-C` with the window manager, following this file's rule that
   * an Alt or Meta chord is the OS's. It is also what keeps the Windows AltGr path intact: Windows
   * reports AltGr as ctrlKey+altKey, so an AltGr chord over `KeyC` must fall through to
   * `layoutCharacter` below rather than be eaten here.
   *
   * `ctrlKey !== e.metaKey` IS AN EXCLUSIVE OR AND NOT A LOOSE `(ctrlKey || metaKey)`, which is
   * the form the plan for this task proposed. It demands EXACTLY ONE of the two, so it rejects
   * both edges a disjunction would admit: `Ctrl-Cmd-Shift-C`, a chord belonging to the OS by the
   * same rule the bail below states -- and NEITHER modifier, where a bare `Shift-C` must stay
   * typed text. The Alt-K branch spells the same exclusion `!ctrlKey && !metaKey`, because no
   * branch here may claim a chord another one half-matches.
   */
  if (e.shiftKey && !e.altKey && e.ctrlKey !== e.metaKey && e.code === 'KeyC') {
    return { kind: 'requestCopy' };
  }

  /**
   * SELECT ALL AND CUT (15d piece C2), on `Ctrl-Shift-A`/`Ctrl-Shift-X` and their Cmd-Shift
   * pair -- the copy branch's own rule, over `KeyA`/`KeyX` instead of `KeyC`, and for the same
   * reasons: `e.code` because `e.key` is the shifted, layout-dependent form; the `!altKey` and
   * `ctrlKey !== metaKey` guards so an AltGr chord and a triple-modifier chord both fall through
   * to the window rather than being half-claimed here.
   *
   * SHIFTED, EXACTLY AS COPY IS, because the unshifted chords are already taken: x3270 binds
   * plain `Ctrl-A` to `SelectAll` (fb-x3270:326) and plain `Ctrl-X` to `Cut` (:333), but `Ctrl-A`
   * is c3270's Attn (Common/fb-c3270:83, the `CTRL` table below) and `Ctrl-X` stays unbound --
   * this project's own choice, kept rather than reassigned. So both move to the shifted form,
   * matching this file's own Ctrl-Shift-C convention for the identical collision.
   *
   * PLUS A PLAIN `Cmd-A`/`Cmd-X`, metaKey alone with no Shift, Ctrl or Alt -- for a macOS
   * BROWSER, which draws no app menu to carry an accelerator. In the Electron GUI the Edit
   * menu's own Cmd-X/Cmd-A accelerators (Task 7) intercept those keys before the page ever sees
   * them, so this half of the branch only matters there in a browser tab. On Linux and Windows
   * the GUI's menu accelerators are `Ctrl+Shift+X`/`Ctrl+Shift+A`, which may fire ALONGSIDE this
   * keydown handler -- unmeasured here, see the note above `copyAccelerator` in
   * `gui/src/menu.ts` for why -- so the renderer (Task 6) makes a doubled Cut harmless by
   * clearing the selection right after the first one.
   */
  if (e.shiftKey && !e.altKey && e.ctrlKey !== e.metaKey) {
    if (e.code === 'KeyX') return { kind: 'selectionKey', op: 'cut' };
    if (e.code === 'KeyA') return { kind: 'selectionKey', op: 'all' };
  }
  if (e.metaKey && !e.shiftKey && !e.ctrlKey && !e.altKey) {
    if (e.code === 'KeyX') return { kind: 'selectionKey', op: 'cut' };
    if (e.code === 'KeyA') return { kind: 'selectionKey', op: 'all' };
  }

  if (e.ctrlKey && !e.altKey && !e.metaKey) {
    // Case-folded so that Ctrl-Shift-R, Ctrl-Shift-U and every other entry here reach their
    // unshifted meaning -- caps lock, or a held shift, must not make a chord inert. `Ctrl-Shift-C`
    // is now the ONE exception and is claimed by the copy branch above, which is why that branch
    // has to run first; plain `Ctrl-C` is still Clear. `?? null` is what drops Ctrl-Z rather than
    // typing "z".
    return CTRL[e.key.toLowerCase()] ?? null;
  }
  // The PA keys, on Alt+digit as x3270 and c3270 both have them (Common/fb-c3270:43-45).
  // Matched on e.code and not e.key: see the note on KeyLike.code. Checked BEFORE the bail
  // below, which is what used to make every PA key unreachable in this front end. The
  // `!ctrlKey && !metaKey` guard leaves Ctrl-Alt-digit and Cmd-Alt-digit falling through to
  // that bail, where they are `null` unless AltGraph says the keystroke is a layout
  // character -- which is how Windows AltGr+7, reported as ctrlKey+altKey, reaches `{`.
  if (e.altKey && !e.ctrlKey && !e.metaKey) {
    // Alt-K is how c3270's _WIN32 keymap spells `Keypad()` (Common/fb-c3270:48-49, which binds
    // both `k` and `K`), so it is honored here alongside the Ctrl-K its terminal keymap uses
    // (:191). A terminal cannot have both -- Alt-K arrives there as `ESC k` and this project
    // keeps new bindings off the ESC path -- but a real KeyboardEvent carries no such ambiguity.
    //
    // `e.code`, NOT `e.key.toLowerCase()`, and for the reason the note on `KeyLike.code` gives:
    // Option-K on macOS reports `key === '˚'`, exactly as Option-1 reports `'¡'`. A `key`-based
    // test here would work on Linux, fail on a Mac and pass every test written on Linux --
    // the same defect that once made the PA keys unreachable. Matching the physical key also
    // makes Alt-Shift-K work, as c3270's pair of `k`/`K` bindings does.
    //
    // Checked BEFORE PA_CODES so a future Alt entry in that table cannot shadow it silently.
    if (e.code === 'KeyK') return { kind: 'toggleKeypad' };
    // Alt-M, the model/oversize chooser, 2026-11-04 -- `e.code` for the reason Alt-K gives just
    // above: Option-M on macOS reports `key === 'µ'`, so a `key` test would pass on Linux and fail
    // on a Mac. Shadows nothing: `KeyM` is in no other Alt entry, PA_CODES holds only digits, and
    // the Ctrl and Meta branches never reach here. The cost is that Option-M no longer types `µ`,
    // the trade Option-K already makes. Not `Ctrl-Shift-M`, which both browsers keep for themselves.
    if (e.code === 'KeyM') return { kind: 'geometryMenu' };
    // `??` and not `return ... ?? null`: a key no PA entry claims may still be a layout
    // character. This is the macOS Option path -- Option-1 matched `Digit1` above and never
    // reaches here, while Option-8 on a German Mac has no binding and types `{`.
    return PA_CODES[e.code] ?? layoutCharacter(e);
  }

  // A Meta or Alt chord belongs to the window or the OS, never to the field. Cmd-digit is
  // deliberately NOT a PA: that is where menu accelerators live.
  //
  // THE WINDOWS AltGr PATH ENDS HERE, because Windows reports AltGr as ctrlKey+altKey and so
  // misses both branches above. A genuine Ctrl-Alt chord has no AltGraph state and still
  // returns null, which is what keeps Ctrl-Alt-K with the window manager.
  if (e.metaKey || e.altKey) return layoutCharacter(e);

  // Shift-arrow growth (15d piece C2). AFTER the Ctrl/Alt/Meta returns above, so Ctrl-Shift-,
  // Alt-Shift- and Cmd-Shift-arrow keep whatever those chords meant before this branch existed
  // (nothing, today) rather than being reinterpreted here. `e.shiftKey` gates it, so a plain
  // arrow still falls through to NAMED and moves the cursor.
  if (e.shiftKey) {
    const op = ARROW_OPS.get(e.key);
    if (op !== undefined) return { kind: 'selectionKey', op };
  }

  if (e.key === 'Tab') return e.shiftKey ? { kind: 'backTab' } : { kind: 'tab' };
  // macOS names the Insert key Help (Apple keyboards put Help in that position), so Chromium
  // reports a PC keyboard's Insert as `key: 'Help'`, `code: 'Insert'`. Measured on an IBM
  // Model M over USB; `code` is the physical key, so it decides.
  const key = e.key === 'Help' && e.code === 'Insert' ? 'Insert' : e.key;
  // Shift-Insert pastes the selection, x3270's `Shift<Key>Insert: insert-selection(PRIMARY)`
  // (x3270/fb-x3270:209), matched before the NAMED table's plain Insert, `Toggle(insertMode)`
  // (:210), exactly as x3270 orders the two. Ctrl, Alt and Meta have all returned above.
  if (key === 'Insert' && e.shiftKey) return { kind: 'insertSelection', margin: true };

  const fn = /^F(\d{1,2})$/.exec(e.key);
  if (fn !== null) {
    const n = Number(fn[1]);
    if (n < 1 || n > 12) return null;          // F13+ is not a 3270 key
    // Shifted Fn is PF(n+12), the c3270 convention the terminal keymap also follows.
    return { kind: 'pf', n: e.shiftKey ? n + 12 : n };
  }

  const named = NAMED[key];
  if (named !== undefined) return named;

  // Exactly one code point means a printable key; `key` is already the shifted form.
  if ([...e.key].length === 1) return { kind: 'type', text: e.key };
  return null;
}

/** Where a keystroke landed, for `claimsPasteChord`: the renderer reads both and passes them in. */
export interface ChordContext {
  /** `forwardKeys.ts`'s `isBrowserPage(location.protocol)`: the web gateway's page, not the GUI. */
  readonly browserPage: boolean;
  /**
   * The GUI's platform as main states it (`preload.cts`'s `platform`, from the window's
   * `additionalArguments`). UNDEFINED in the browser, whose bridge (`web/src/bridgecore.ts`) has
   * no such field -- a second reason, beside `browserPage`, that the browser never claims.
   */
  readonly platform: string | undefined;
}

/**
 * Does the renderer claim `Ctrl-Shift-V` as a PASTE (2026-12-27)? Only in the GUI on macOS.
 *
 * WHY macOS ALONE. There Edit -> Paste is `Cmd+V` (`gui/src/menu.ts` `pasteAccelerator`), so
 * `Ctrl-Shift-V` reached nothing, while `Ctrl-Shift-C`/`X`/`A` worked on every platform. Claimed,
 * it asks main to run Edit -> Paste's own handler (`preload.cts` `pasteChord`, main's
 * `paste-chord` listener, `menu.ts` `pasteChordRoute`), so the clipboard, the modes and the status
 * notice are Edit -> Paste's by construction.
 *
 * NOT ON LINUX OR WINDOWS, where `Ctrl+Shift+V` IS Edit -> Paste's accelerator, so there is
 * nothing to add and a claim could only do harm: if a real keystroke fires both the accelerator and
 * the page (`forwardKeys.ts` `forwardPaste`'s docstring measured that for the `paste` EVENT), it
 * would paste twice; under `sendInputEvent` the keydown's `preventDefault()` instead CANCELS the
 * accelerator (`gui/src/menu.ts`, the 2026-12-27 note above `copyAccelerator`). `paste.mjs`'s
 * unclaimed case is the witness that the Linux GUI still pastes once, by the accelerator.
 *
 * NEVER IN THE BROWSER, on any platform: Chromium raises a native `paste` event for the chord,
 * which `forwardPaste` answers, and claiming it means `preventDefault()`, which cancels that event
 * (README, *Copy and paste*).
 *
 * NOT AN `actionForKey` RESULT, and so no `Action` kind: the decision depends on the front end and
 * the platform, which a pure function of one key event cannot see, and a kind would reach the
 * keypad and keyboard windows' `forwardKeys` (which forward `actionForKey` unfiltered) and the web
 * gateway's decode. `actionForKey` still returns null for the chord. `e.code`, for the copy
 * branch's reason: `e.key` is the shifted, layout-dependent form. EXACTLY Ctrl and Shift: Cmd,
 * Option or both modifiers held is another chord, and stays the OS's.
 */
export function claimsPasteChord(e: KeyLike, where: ChordContext): boolean {
  return !where.browserPage && where.platform === 'darwin'
    && e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === 'KeyV';
}

/** The button and modifier fields of a `MouseEvent`, so vitest can drive this without a DOM. */
export interface PressLike {
  readonly button: number;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/**
 * Is this mouse press the LIGHT PEN? x3270's gesture, `:Ctrl Shift<Btn1Down>: MouseSelect()`
 * (x3270/fb-x3270:289): the primary button with Ctrl and Shift held. On every OS, chosen
 * 2026-12-23 over wc3270's Alt-click.
 *
 * REFUSING ALT AND META IS A DIVERGENCE FROM x3270, which accepts them. The leading `:` does not
 * make the binding exclusive -- that is `!` (`!:` together). In libXt a `<Btn1Down>` entry keeps
 * the default matcher, `_XtRegularMatch` (libXt src/TMparse.c `nullEvent`, src/TMstate.c), which
 * compares only the modifiers the entry lists, so real x3270 fires `MouseSelect` on
 * Ctrl+Shift+Alt+Btn1 too. Refused here for two reasons: Windows reports AltGr as
 * ctrlKey+altKey (see `layoutCharacter` above), so an AltGr-Shift-click would otherwise be a light
 * pen; and Cmd/Alt chords stay free for the OS and the window.
 *
 * macOS, MEASURED BY HAND 2026-12-24 (the user): Ctrl-click there is a secondary click, yet the
 * press arrives as button 0 with both modifiers in the Electron GUI, Chrome and Safari, and the
 * light pen works. FIREFOX ON macOS NEVER DELIVERS IT: the press does not reach the page at all
 * and Firefox opens its own context menu, so no light pen there -- the Cursor Select key is the
 * route (README *The light pen*). The user chose Ctrl-Shift; it stands.
 */
export function isLightpenPress(e: PressLike): boolean {
  return e.button === 0 && e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey;
}

/**
 * A middle-button RELEASE that pastes the selection: x3270's `<Btn2Up>: insert-selection(PRIMARY)`
 * (x3270/fb-x3270:204), with `Alt` or `Meta` held being `-nomargin` (`Meta<Btn2Up>` and
 * `Alt<Btn2Up>`, :202-203). Ctrl or Shift held is nothing: x3270's `Ctrl<Btn2Down>` is a menu this
 * client lacks, and Shift has no Btn2 binding. Null for any other button.
 *
 * ON THE RELEASE AND NOT THE PRESS, as x3270 binds it. Only the GUI raises the action (the browser
 * pastes through its own `paste` event); `renderer.ts` applies that gate, since this stays DOM-free.
 */
export function insertSelectionRelease(e: PressLike): { readonly margin: boolean } | null {
  if (e.button !== 1 || e.ctrlKey || e.shiftKey) return null;
  return { margin: !(e.altKey || e.metaKey) };
}
