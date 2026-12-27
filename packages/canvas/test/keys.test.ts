import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { BINDING_INTENT } from '@tn3270/frontend';
import { actionForKey, claimsPasteChord, insertSelectionRelease, isLightpenPress, type KeyLike } from '../src/keys.js';

/** The subset of KeyboardEvent this maps on. Constructing a real one needs a DOM. */
const ev = (init: Partial<KeyLike> & { key: string }): KeyLike =>
  ({ code: '', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...init });

describe('actionForKey', () => {
  it('maps Enter, Tab and the arrows', () => {
    expect(actionForKey(ev({ key: 'Enter' }))).toEqual({ kind: 'enter' });
    expect(actionForKey(ev({ key: 'Tab' }))).toEqual({ kind: 'tab' });
    expect(actionForKey(ev({ key: 'ArrowLeft' }))).toEqual({ kind: 'left' });
    expect(actionForKey(ev({ key: 'ArrowUp' }))).toEqual({ kind: 'up' });
  });

  it('maps Ctrl-C to CLEAR, not to an interrupt', () => {
    // The binding that surprises everyone and is nonetheless correct: a 3270 user needs
    // Clear constantly to dismiss VM's MORE... state.
    expect(actionForKey(ev({ key: 'c', ctrlKey: true }))).toEqual({ kind: 'clear' });
    expect(actionForKey(ev({ key: 'C', ctrlKey: true }))).toEqual({ kind: 'clear' });
  });

  it('maps Ctrl-] to quit, which is the way out', () => {
    expect(actionForKey(ev({ key: ']', ctrlKey: true }))).toEqual({ kind: 'quit' });
  });

  it('maps F1-F12 to PF1-PF12 and shifted to PF13-PF24', () => {
    expect(actionForKey(ev({ key: 'F3' }))).toEqual({ kind: 'pf', n: 3 });
    expect(actionForKey(ev({ key: 'F12' }))).toEqual({ kind: 'pf', n: 12 });
    expect(actionForKey(ev({ key: 'F1', shiftKey: true }))).toEqual({ kind: 'pf', n: 13 });
    expect(actionForKey(ev({ key: 'F12', shiftKey: true }))).toEqual({ kind: 'pf', n: 24 });
  });

  it('maps a printable character to a type action, preserving case', () => {
    expect(actionForKey(ev({ key: 'A' }))).toEqual({ kind: 'type', text: 'A' });
    expect(actionForKey(ev({ key: 'a' }))).toEqual({ kind: 'type', text: 'a' });
    expect(actionForKey(ev({ key: ' ' }))).toEqual({ kind: 'type', text: ' ' });
  });

  it('returns null for a bare modifier, rather than typing its name', () => {
    // Without this, holding Shift types the string "Shift" into the field.
    for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph']) {
      expect(actionForKey(ev({ key })), key).toBeNull();
    }
  });

  it('returns null for a key it does not know, rather than guessing', () => {
    expect(actionForKey(ev({ key: 'F13' }))).toBeNull();
    expect(actionForKey(ev({ key: 'AudioVolumeUp' }))).toBeNull();
    expect(actionForKey(ev({ key: 'ScrollLock' }))).toBeNull();
  });

  it('does not turn a Meta or Alt chord into typed text', () => {
    // Cmd-Q must not type "q" into the field on the way to quitting, and Alt chords
    // belong to the window manager.
    expect(actionForKey(ev({ key: 'q', metaKey: true }))).toBeNull();
    expect(actionForKey(ev({ key: 'f', altKey: true }))).toBeNull();
  });

  it('maps Ctrl-Shift-C and Cmd-Shift-C to a copy REQUEST, on e.code', () => {
    // Two chords, no platform detection, because neither is ambiguous on either platform --
    // and MEASURED is why Cmd gets a binding at all rather than being left to the browser:
    // in a real Chromium window with NO DOM selection (our case, since the canvas selection is
    // `renderer.ts` module state and not a Range), Ctrl-C fires a native `copy` event and Cmd-C
    // fires NONE -- on LINUX Chromium; see the 2026-11-02 note on that branch in `keys.ts`,
    // where the measurement is recorded once, for what macOS's Edit-menu copy changes.
    //
    // `requestCopy` and NOT `copy`: `copy` carries a rect and this function is pure. See that
    // union member's own note.
    expect(actionForKey(ev({ key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'requestCopy' });
    expect(actionForKey(ev({ key: 'C', code: 'KeyC', metaKey: true, shiftKey: true })))
      .toEqual({ kind: 'requestCopy' });
  });

  it('keeps plain Ctrl-C as CLEAR, which is the property the fold protected', () => {
    // A REGRESSION GUARD, AND IT PASSED BEFORE THE BRANCH EXISTED -- stated so, because a test
    // that was already green proves nothing about the change and everything about what the
    // change must not break. The CTRL lookup is case-folded so that Ctrl-Shift-C ALSO meant
    // Clear; this takes the shifted form for copy and must leave the unshifted one alone. Clear
    // is an AID a 3270 operator needs constantly, and `menu.ts:58-69` records REJECTING any
    // binding that makes it conditional on invisible state.
    expect(actionForKey(ev({ key: 'c', ctrlKey: true }))).toEqual({ kind: 'clear' });
    expect(actionForKey(ev({ key: 'C', code: 'KeyC', ctrlKey: true }))).toEqual({ kind: 'clear' });
  });

  it('leaves Ctrl-Shift-R and Ctrl-Shift-U folded, so copy is the ONE exception', () => {
    // The other half of the fold's job, and the half the rewritten comment at the lookup now
    // claims outright. Without this, "Ctrl-Shift-C is the only shifted chord that is not its
    // unshifted self" is an assertion nothing checks -- a branch that matched `KeyR` as well
    // would redden here and nowhere else.
    expect(actionForKey(ev({ key: 'R', code: 'KeyR', ctrlKey: true }))).toEqual({ kind: 'reset' });
    expect(actionForKey(ev({ key: 'R', code: 'KeyR', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'reset' });
    expect(actionForKey(ev({ key: 'U', code: 'KeyU', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'eraseInput' });
  });

  it('does NOT claim Shift-V in either spelling, because paste is the native event', () => {
    // A REGRESSION GUARD, AND IT ALSO PASSED BEFORE THE BRANCH EXISTED. Claiming it would make
    // `renderer.ts` call preventDefault -- it calls it only for keys this mapper claimed -- and
    // that is the whole of the web front end's paste: `forwardPaste` listens for the native
    // `paste` EVENT, which exists because `keys.ts` never claimed Ctrl-V. So the new branch must
    // be narrow enough not to drag the V key in with the C key.
    expect(actionForKey(ev({ key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(actionForKey(ev({ key: 'V', code: 'KeyV', metaKey: true, shiftKey: true }))).toBeNull();
  });

  it('matches the PHYSICAL key, so a layout or a caps lock cannot break it', () => {
    // NEITHER SPELLING OF `e.key` WOULD DO, which is why this is on `e.code`:
    //
    //  - `e.key.toLowerCase()`, as the CTRL table uses, is the fold itself -- it is what makes
    //    Ctrl-Shift-C indistinguishable from Ctrl-C, so the one chord that needs Shift as its
    //    discriminator cannot be matched through it.
    //  - raw `e.key === 'C'` assumes Shift+KeyC yields 'C'. Shift INVERTS caps lock, so an
    //    operator with caps lock on reports `key: 'c'` with `shiftKey: true` -- the same hazard
    //    `tui/src/app.ts:91-94` records for its own case-folded list -- and `e.key` is the
    //    layout-dependent shifted form besides (`KeyLike.code`'s note: macOS Option-1 reports
    //    '¡', which is how an e.key binding works on Linux and fails on a Mac).
    //
    // A bogus `key` with the right `code` must still map:
    expect(actionForKey(ev({ key: 'Ç', code: 'KeyC', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'requestCopy' });
    // The caps-lock shape specifically -- lowercase `key`, Shift held:
    expect(actionForKey(ev({ key: 'c', code: 'KeyC', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'requestCopy' });
    // THE CONVERSE -- the right letter on the WRONG physical key -- AND THE PLAN FOR THIS TASK
    // EXPECTED `null` FOR IT, WHICH IS WRONG AND WAS MEASURED SO. The copy branch does decline
    // it, but declining means falling through to the case-folded CTRL lookup, which reads
    // `e.key.toLowerCase()` and so still answers Clear -- exactly as it did before this branch
    // existed. That is the right answer and not a leak: the physical key is what this branch
    // matches on, and what the fold does afterwards is the fold's pre-existing behavior.
    //
    // So the Cmd spelling is the one that isolates the branch, since a Meta chord reaches no
    // table at all. Both are asserted: together they say the branch keyed off `code` and nothing
    // downstream of it changed.
    //
    // `KeyZ`, NOT `KeyX` as this test used before the selection keys (15d piece C2): `KeyX` is
    // now Cut's own physical key under Ctrl-Shift/Cmd-Shift, so it would no longer isolate
    // anything -- it would demonstrate the NEW branch instead of the copy branch's `code` guard,
    // which is a different claim than this test makes. `KeyZ` is bound nowhere.
    expect(actionForKey(ev({ key: 'C', code: 'KeyZ', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'clear' });
    expect(actionForKey(ev({ key: 'C', code: 'KeyZ', metaKey: true, shiftKey: true })))
      .toBeNull();
  });

  it('leaves Ctrl-Alt-Shift-C and Ctrl-Cmd-Shift-C to the window', () => {
    // THE FILE'S OWN RULE -- "a Meta or Alt chord belongs to the window or the OS, never to the
    // field", on the bail below the Alt branch -- and already asserted for the keypad toggle in
    // 'leaves Cmd-K and Ctrl-Alt-K to the window, as it does every other chord'. Cited by its
    // words and not by a line number, which the new branch above would have shifted anyway.
    // The Alt-K branch spells it `!ctrlKey && !metaKey`
    // for exactly this reason, so the copy branch excludes Alt AND excludes the ctrl+meta
    // overlap rather than taking any chord that half-matches.
    //
    // `!altKey` is also what keeps the Windows AltGr path intact: Windows reports AltGr as
    // ctrlKey+altKey, so an AltGr chord over KeyC must fall through to `layoutCharacter` and not
    // be eaten here.
    expect(actionForKey(ev({ key: 'C', code: 'KeyC', ctrlKey: true, altKey: true, shiftKey: true })))
      .toBeNull();
    expect(actionForKey(ev({ key: 'C', code: 'KeyC', ctrlKey: true, metaKey: true, shiftKey: true })))
      .toBeNull();
    // And a bare Shift-C is still typed text, not a copy: the chord needs one of Ctrl or Cmd.
    expect(actionForKey(ev({ key: 'C', code: 'KeyC', shiftKey: true })))
      .toEqual({ kind: 'type', text: 'C' });
  });

  it('ignores an unmapped Ctrl chord instead of typing the letter', () => {
    // Ctrl-Z has no 3270 meaning here. Falling through to `type` would put a bare "z"
    // in the field, which is worse than doing nothing.
    expect(actionForKey(ev({ key: 'z', ctrlKey: true }))).toBeNull();
  });

  it('satisfies the shared BINDING_INTENT table for every key it names', () => {
    // The point of that table: the terminal keymap and this mapper are checked against one
    // written-down intent, so a key added to one front end is visibly missing from the
    // other.
    const named: Record<string, KeyLike> = {
      Enter: ev({ key: 'Enter' }),
      'Ctrl-C': ev({ key: 'c', ctrlKey: true }),
      'Ctrl-]': ev({ key: ']', ctrlKey: true }),
      'Ctrl-Q': ev({ key: 'q', code: 'KeyQ', ctrlKey: true }),
      'Ctrl-R': ev({ key: 'r', ctrlKey: true }),
      'Ctrl-U': ev({ key: 'u', ctrlKey: true }),
      Tab: ev({ key: 'Tab' }),
      'Shift-Tab': ev({ key: 'Tab', shiftKey: true }),
      Backspace: ev({ key: 'Backspace' }),
      Delete: ev({ key: 'Delete' }),
      End: ev({ key: 'End' }),
      F1: ev({ key: 'F1' }),
      F3: ev({ key: 'F3' }),
      F12: ev({ key: 'F12' }),
      'Shift-F1': ev({ key: 'F1', shiftKey: true }),
      Up: ev({ key: 'ArrowUp' }),
      Down: ev({ key: 'ArrowDown' }),
      Left: ev({ key: 'ArrowLeft' }),
      Right: ev({ key: 'ArrowRight' }),
      Home: ev({ key: 'Home' }),
      'Alt-1': ev({ key: '1', code: 'Digit1', altKey: true }),
      'Alt-2': ev({ key: '2', code: 'Digit2', altKey: true }),
      'Alt-3': ev({ key: '3', code: 'Digit3', altKey: true }),
      'Ctrl-A': ev({ key: 'a', code: 'KeyA', ctrlKey: true }),
      Insert: ev({ key: 'Insert', code: 'Insert' }),
      // The keypad-era three. Spelled as the CTRL chord in every case, including Ctrl-K: the
      // table names ONE key per action, and the canvas front ends' extra Alt-K is an addition
      // this loop cannot express. It is asserted directly in 'the keypad toggle' below.
      'Ctrl-D': ev({ key: 'd', code: 'KeyD', ctrlKey: true }),
      'Ctrl-F': ev({ key: 'f', code: 'KeyF', ctrlKey: true }),
      'Ctrl-K': ev({ key: 'k', code: 'KeyK', ctrlKey: true }),
      // Ctrl-B, the full keyboard, 2026-10-22. Its BINDING_INTENT row gives NO `terminal`
      // sequence, because the TUI has no such surface -- but this mapper is a CANVAS front end's
      // and must name it, which is exactly what this loop is for.
      'Ctrl-B': ev({ key: 'b', code: 'KeyB', ctrlKey: true }),
      // Ctrl-T joins them: the GUI now HAS the dialog, so the exemption below is gone and this
      // chord is checked against `BINDING_INTENT` like every other.
      'Ctrl-T': ev({ key: 't', code: 'KeyT', ctrlKey: true }),
      // Ctrl-Shift-C, the copy gesture, 2026-10-27. Spelled with SHIFT and on `code`, which is
      // what distinguishes it from the 'Ctrl-C' row above: both rows would otherwise be the same
      // keystroke, since the CTRL lookup is case-folded. Its macOS pair Cmd-Shift-C is the extra
      // this loop cannot express -- the table names one key per action -- and is asserted in
      // 'maps Ctrl-Shift-C and Cmd-Shift-C to a copy REQUEST', exactly as Alt-K is.
      'Ctrl-Shift-C': ev({ key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true }),
      // Alt-M, the model/oversize chooser, 2026-11-04. Like Ctrl-B its row gives NO `terminal`
      // sequence -- the TUI changes size by being resized -- and like Ctrl-B this canvas mapper
      // must name it, which is what this loop checks.
      'Alt-M': ev({ key: 'm', code: 'KeyM', altKey: true }),
      // Shift-Insert, the selection paste (15d piece C1). Like Ctrl-Shift-C its row gives NO
      // `terminal` sequence -- the TUI has no paste -- and this canvas mapper must name it.
      'Shift-Insert': ev({ key: 'Insert', code: 'Insert', shiftKey: true }),
      // The selection keys (15d piece C2). Like Ctrl-Shift-C and Shift-Insert, none of these rows
      // gives a `terminal` sequence -- the TUI has no selection to extend -- and this canvas
      // mapper must name all four. Their macOS/Cmd pairs are the extra this loop cannot express,
      // asserted in 'the selection keys (15d piece C2)' above, exactly as Cmd-Shift-C is.
      'Ctrl-Shift-A': ev({ key: 'A', code: 'KeyA', ctrlKey: true, shiftKey: true }),
      'Ctrl-Shift-X': ev({ key: 'X', code: 'KeyX', ctrlKey: true, shiftKey: true }),
      Escape: ev({ key: 'Escape', code: 'Escape' }),
      'Shift-Up': ev({ key: 'ArrowUp', code: 'ArrowUp', shiftKey: true }),
    };
    // key -> why the GUI cannot express it. A RECORD, not a list, so an exemption without a
    // written reason does not type-check. The hole this replaced was exactly an unexamined
    // one-line dismissal ("Alt-1, a terminal-only spelling" -- it is not), so "you must say
    // why" is enforced by the shape rather than by a comment asking nicely. NO LONGER EMPTY.
    // NOW EMPTY AGAIN, and `Ctrl-T` is why. Its exemption said in as many words that it "SHOULD BE
    // DELETED when that lands", so this is that deletion: the GUI has a transfer window, `keys.ts`
    // maps the chord, and `checked` goes back up by one -- which is the mechanism that stopped the
    // exemption being forgotten silently. The entry had become actively WRONG rather than merely
    // stale: it claimed the canvas front ends had nowhere to put the form, and for one commit
    // between Task 7's window and this fix the GUI had the window and not the keystroke.
    const TERMINAL_ONLY: Readonly<Record<string, string>> = {};
    let checked = 0;
    for (const b of BINDING_INTENT) {
      const key = named[b.key];
      if (key === undefined) {
        expect(Object.hasOwn(TERMINAL_ONLY, b.key), `BINDING_INTENT has ${b.key} and the GUI does not`)
          .toBe(true);
        continue;
      }
      expect(actionForKey(key), b.key).toEqual(b.action);
      checked++;
    }
    // NOT redundant with the allowlist above: that check only runs when named[b.key] is
    // undefined, so it can never notice a STALE TERMINAL_ONLY entry -- one that claims a key
    // is unmappable when `named` actually has it, which the loop would otherwise validate and
    // count without complaint. This line catches exactly that mismatch (verified by mutation:
    // listing an already-mapped key as exempt makes `checked` come in one HIGHER than this
    // formula expects, and the allowlist check never even looks at it, since named[b.key] is
    // defined). It does NOT catch a key vanishing from BINDING_INTENT itself -- also verified
    // by mutation -- because the loop walks that same array, so both sides shrink together;
    // that is not this test's job. Still exact rather than a floor: with TERMINAL_ONLY empty,
    // every entry must be checked, and a floor would silently tolerate a wrongly-exempted one.
    expect(checked).toBe(BINDING_INTENT.length - Object.keys(TERMINAL_ONLY).length);
  });
});

describe('the selection keys (15d piece C2)', () => {
  it('Ctrl-Shift-A, Cmd-Shift-A and Cmd-A select all; the same over X cut', () => {
    // Mirrors the copy branch: Ctrl-Shift or Cmd-Shift over the physical key, PLUS a plain
    // Cmd chord for a macOS BROWSER, which has no app menu to put an accelerator on. See the
    // branch in `keys.ts` for why the Electron GUI's Edit menu (Task 7) makes the plain-Cmd
    // half moot there.
    expect(actionForKey(ev({ key: 'A', code: 'KeyA', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'all' });
    expect(actionForKey(ev({ key: 'A', code: 'KeyA', metaKey: true, shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'all' });
    expect(actionForKey(ev({ key: 'a', code: 'KeyA', metaKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'all' });
    expect(actionForKey(ev({ key: 'X', code: 'KeyX', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'cut' });
    expect(actionForKey(ev({ key: 'X', code: 'KeyX', metaKey: true, shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'cut' });
    expect(actionForKey(ev({ key: 'x', code: 'KeyX', metaKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'cut' });
  });

  it('matches the physical key, so caps lock and non-Latin layouts still work', () => {
    // The caps-lock shape: lowercase `key`, Shift held -- Shift inverts caps lock.
    expect(actionForKey(ev({ key: 'a', code: 'KeyA', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'all' });
    // A Cyrillic layout's physical A key reports `key: 'ф'`.
    expect(actionForKey(ev({ key: 'ф', code: 'KeyA', ctrlKey: true, shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'all' });
  });

  it('Ctrl-A is still Attn and Ctrl-X is still nothing', () => {
    expect(actionForKey(ev({ key: 'a', code: 'KeyA', ctrlKey: true }))).toEqual({ kind: 'attn' });
    expect(actionForKey(ev({ key: 'x', code: 'KeyX', ctrlKey: true }))).toBeNull();
  });

  it('leaves Ctrl-Alt-Shift-X, Ctrl-Cmd-Shift-X and Cmd-Alt-X to the OS', () => {
    // The copy branch's exact rule: !altKey, and ctrlKey XOR metaKey, not OR.
    expect(actionForKey(ev({ key: 'X', code: 'KeyX', ctrlKey: true, altKey: true, shiftKey: true })))
      .not.toMatchObject({ kind: 'selectionKey' });
    expect(actionForKey(ev({ key: 'X', code: 'KeyX', ctrlKey: true, metaKey: true, shiftKey: true })))
      .not.toMatchObject({ kind: 'selectionKey' });
    expect(actionForKey(ev({ key: 'x', code: 'KeyX', metaKey: true, altKey: true })))
      .not.toMatchObject({ kind: 'selectionKey' });
  });

  it('Escape unselects', () => {
    expect(actionForKey(ev({ key: 'Escape', code: 'Escape' })))
      .toEqual({ kind: 'selectionKey', op: 'none' });
  });

  it('Shift-arrows grow the selection; plain arrows still move the cursor', () => {
    // x3270's KybdSelect (fb-x3270:211-214).
    expect(actionForKey(ev({ key: 'ArrowUp', code: 'ArrowUp', shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'up' });
    expect(actionForKey(ev({ key: 'ArrowDown', code: 'ArrowDown', shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'down' });
    expect(actionForKey(ev({ key: 'ArrowLeft', code: 'ArrowLeft', shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'left' });
    expect(actionForKey(ev({ key: 'ArrowRight', code: 'ArrowRight', shiftKey: true })))
      .toEqual({ kind: 'selectionKey', op: 'right' });
    expect(actionForKey(ev({ key: 'ArrowUp', code: 'ArrowUp' }))).toEqual({ kind: 'up' });
    expect(actionForKey(ev({ key: 'ArrowDown', code: 'ArrowDown' }))).toEqual({ kind: 'down' });
    expect(actionForKey(ev({ key: 'ArrowLeft', code: 'ArrowLeft' }))).toEqual({ kind: 'left' });
    expect(actionForKey(ev({ key: 'ArrowRight', code: 'ArrowRight' }))).toEqual({ kind: 'right' });
  });

  it('leaves Ctrl-, Alt- or Meta-Shift-arrows alone, exactly as before this change', () => {
    // None of these chords are selection keys, and the Ctrl/Alt/Meta branches above the
    // Shift-arrow check return their OWN answer for them first -- here, null, since no Ctrl,
    // Alt or Meta table binds an arrow. A REGRESSION GUARD: these three all pre-date this task.
    const ctrlShiftUp = ev({ key: 'ArrowUp', code: 'ArrowUp', ctrlKey: true, shiftKey: true });
    const altShiftUp = ev({ key: 'ArrowUp', code: 'ArrowUp', altKey: true, shiftKey: true });
    const metaShiftUp = ev({ key: 'ArrowUp', code: 'ArrowUp', metaKey: true, shiftKey: true });
    expect(actionForKey(ctrlShiftUp)).not.toMatchObject({ kind: 'selectionKey' });
    expect(actionForKey(altShiftUp)).not.toMatchObject({ kind: 'selectionKey' });
    expect(actionForKey(metaShiftUp)).not.toMatchObject({ kind: 'selectionKey' });
    expect(actionForKey(ctrlShiftUp)).toBeNull();
    expect(actionForKey(altShiftUp)).toBeNull();
    expect(actionForKey(metaShiftUp)).toBeNull();
  });
});

describe('the keys the GUI could not reach at all', () => {
  it('maps Alt+digit to PA1-3', () => {
    expect(actionForKey(ev({ key: '1', code: 'Digit1', altKey: true })))
      .toEqual({ kind: 'pa', n: 1 });
    expect(actionForKey(ev({ key: '2', code: 'Digit2', altKey: true })))
      .toEqual({ kind: 'pa', n: 2 });
    expect(actionForKey(ev({ key: '3', code: 'Digit3', altKey: true })))
      .toEqual({ kind: 'pa', n: 3 });
  });

  it('matches on e.code, because macOS Option-1 reports key "¡"', () => {
    // THE trap on the reporter's machine. An e.key-based binding works on Linux and
    // silently fails on a Mac, which is the worst of both.
    expect(actionForKey(ev({ key: '¡', code: 'Digit1', altKey: true })))
      .toEqual({ kind: 'pa', n: 1 });
    expect(actionForKey(ev({ key: '™', code: 'Digit2', altKey: true })))
      .toEqual({ kind: 'pa', n: 2 });
  });

  it('does not turn Alt+other into a PA or into text', () => {
    expect(actionForKey(ev({ key: '4', code: 'Digit4', altKey: true }))).toBeNull();
    expect(actionForKey(ev({ key: 'f', code: 'KeyF', altKey: true }))).toBeNull();
  });

  it('types the character an AltGr layout puts behind an Alt chord', () => {
    // THE BUG THIS DESCRIBES: on a German, Spanish or Nordic layout `{` is AltGr+7 and `}`
    // is AltGr+0 -- and `[`, `]`, `@`, `\`, `~` are AltGr chords too. The Alt branch above
    // returned null for every one of them, so a whole class of layout could not type a
    // brace into a field at all. Invisible to every test here before this one, because they
    // were all written on a US layout where `{` is Shift+[.
    //
    // AltGraph is the discriminator, NOT altKey: `getModifierState('AltGraph')` is true for
    // Windows AltGr and for macOS Option (MDN, KeyboardEvent.getModifierState), which is
    // exactly the set of events that carry a layout character. Windows reports AltGr as
    // ctrlKey+altKey, so the plain `altKey` test cannot tell it from a real Ctrl-Alt chord.
    const altGraph = (init: Partial<KeyLike> & { key: string }): KeyLike =>
      ({ ...ev(init), getModifierState: (m: string) => m === 'AltGraph' });

    // Windows DE: AltGr reports as ctrlKey + altKey.
    expect(actionForKey(altGraph({ key: '{', code: 'Digit7', altKey: true, ctrlKey: true })))
      .toEqual({ kind: 'type', text: '{' });
    expect(actionForKey(altGraph({ key: '}', code: 'Digit0', altKey: true, ctrlKey: true })))
      .toEqual({ kind: 'type', text: '}' });
    expect(actionForKey(altGraph({ key: '@', code: 'KeyQ', altKey: true, ctrlKey: true })))
      .toEqual({ kind: 'type', text: '@' });
    // macOS DE: Option alone.
    expect(actionForKey(altGraph({ key: '{', code: 'Digit8', altKey: true })))
      .toEqual({ kind: 'type', text: '{' });
    expect(actionForKey(altGraph({ key: '}', code: 'Digit9', altKey: true })))
      .toEqual({ kind: 'type', text: '}' });
  });

  it('still sends PA1 and the keypad toggle on a MAC, where Option sets AltGraph too', () => {
    // THE REGRESSION THE FIRST VERSION OF THIS FIX SHIPPED, caught by driving the built
    // module rather than by this file: macOS sets AltGraph for Option (MDN), so an
    // AltGraph-first branch made Option-1 type "¡" instead of sending PA1, and Option-K type
    // "˚" instead of toggling the keypad. Exactly the Linux-passes/Mac-breaks shape that the
    // note on KeyLike.code exists to warn about.
    //
    // This is why layoutCharacter is a FALLBACK: bindings are matched first, and only a
    // keystroke no binding claimed is reconsidered as a character.
    const macOption = (init: Partial<KeyLike> & { key: string }): KeyLike =>
      ({ ...ev(init), getModifierState: (m: string) => m === 'AltGraph' });

    expect(actionForKey(macOption({ key: '¡', code: 'Digit1', altKey: true })))
      .toEqual({ kind: 'pa', n: 1 });
    expect(actionForKey(macOption({ key: '™', code: 'Digit2', altKey: true })))
      .toEqual({ kind: 'pa', n: 2 });
    expect(actionForKey(macOption({ key: '˚', code: 'KeyK', altKey: true })))
      .toEqual({ kind: 'toggleKeypad' });
    // Option-Shift-K as well, since c3270 binds both cases.
    expect(actionForKey(macOption({ key: '', code: 'KeyK', altKey: true, shiftKey: true })))
      .toEqual({ kind: 'toggleKeypad' });
  });

  it('still honors the PA keys and Alt-K when AltGraph is NOT set', () => {
    // The regression this guards: AltGr is a layout shift, Alt+digit is a PA key, and both
    // arrive with altKey set. Only AltGraph separates them, so the PA keys must keep working
    // for a plain Alt chord -- these are the same assertions as above, restated here because
    // the AltGraph branch is new code in front of them.
    expect(actionForKey(ev({ key: '1', code: 'Digit1', altKey: true })))
      .toEqual({ kind: 'pa', n: 1 });
    expect(actionForKey(ev({ key: 'k', code: 'KeyK', altKey: true })))
      .toEqual({ kind: 'toggleKeypad' });
  });

  it('does not type a multi-character key name just because AltGraph is set', () => {
    // A dead key reports `key: 'Dead'` and a function key `key: 'F5'`; with AltGraph held
    // those must not become typed text. The single-code-point rule is what prevents it.
    const altGraph = (init: Partial<KeyLike> & { key: string }): KeyLike =>
      ({ ...ev(init), getModifierState: (m: string) => m === 'AltGraph' });
    expect(actionForKey(altGraph({ key: 'Dead', code: 'BracketLeft', altKey: true }))).toBeNull();
    expect(actionForKey(altGraph({ key: 'F5', code: 'F5', altKey: true }))).toBeNull();
    // A bare AltGraph keypress is still a modifier and still types nothing.
    expect(actionForKey(altGraph({ key: 'AltGraph', code: 'AltRight', altKey: true }))).toBeNull();
  });

  it('keeps Ctrl chords working, and does not let a Ctrl-Alt chord type a letter', () => {
    // Without AltGraph set, Ctrl+Alt is not a layout shift. It must stay null rather than
    // typing, which is what the pre-existing Alt bail did for it.
    expect(actionForKey(ev({ key: 'f', code: 'KeyF', altKey: true, ctrlKey: true }))).toBeNull();
    // And a plain Ctrl chord is untouched by any of this.
    expect(actionForKey(ev({ key: 'c', code: 'KeyC', ctrlKey: true }))).toEqual({ kind: 'clear' });
  });

  it('leaves Cmd-digit alone, because that is where menu accelerators live', () => {
    // The reporter has left-Option mapped to Command at the OS level, so this arrives as a
    // metaKey chord. Binding it would collide with the menus on the roadmap.
    expect(actionForKey(ev({ key: '1', code: 'Digit1', metaKey: true }))).toBeNull();
  });

  it('maps Ctrl-A to Attn and Insert to the insert toggle', () => {
    expect(actionForKey(ev({ key: 'a', code: 'KeyA', ctrlKey: true })))
      .toEqual({ kind: 'attn' });
    expect(actionForKey(ev({ key: 'Insert', code: 'Insert' })))
      .toEqual({ kind: 'toggleInsert' });
  });

  it('maps Shift-Insert to the selection paste, and only Shift-Insert', () => {
    // x3270/fb-x3270:209-210: `Shift<Key>Insert` pastes, plain `Insert` still toggles insert mode.
    expect(actionForKey(ev({ key: 'Insert', code: 'Insert', shiftKey: true })))
      .toEqual({ kind: 'insertSelection', margin: true });
    expect(actionForKey(ev({ key: 'Insert', code: 'Insert', shiftKey: true, ctrlKey: true }))).toBeNull();
    // Alt and Meta return through `layoutCharacter` above the Shift-Insert line; `Insert` is no
    // layout character, so neither chord pastes.
    expect(actionForKey(ev({ key: 'Insert', code: 'Insert', shiftKey: true, altKey: true }))).toBeNull();
    expect(actionForKey(ev({ key: 'Insert', code: 'Insert', shiftKey: true, metaKey: true }))).toBeNull();
  });

  it('treats the Mac Insert key, which Chromium reports as Help, as Insert', () => {
    // Measured on macOS with an IBM Model M over USB (HID page 7, usage 73): Chromium's
    // keydown is `key: 'Help'`, `code: 'Insert'`, keyCode 45. Apple keyboards put Help where
    // Insert sits, so the OS names the key Help; `code` still says which physical key it is.
    expect(actionForKey(ev({ key: 'Help', code: 'Insert' })))
      .toEqual({ kind: 'toggleInsert' });
    expect(actionForKey(ev({ key: 'Help', code: 'Insert', shiftKey: true })))
      .toEqual({ kind: 'insertSelection', margin: true });
    // A Help key that is not the Insert key stays unbound.
    expect(actionForKey(ev({ key: 'Help', code: 'Help' }))).toBeNull();
  });
});

describe('the keypad toggle', () => {
  it('is Ctrl-K', () => {
    // c3270's own terminal binding (Common/fb-c3270:191), and the one the TUI uses too.
    expect(actionForKey({ key: 'k', code: 'KeyK', ctrlKey: true, altKey: false, metaKey: false, shiftKey: false }))
      .toEqual({ kind: 'toggleKeypad' });
  });

  it('is ALSO Alt-K, which is what c3270 uses on Windows', () => {
    // Common/fb-c3270:48-49. A terminal could not honor that without going down the ESC
    // path; a real KeyboardEvent carries no such ambiguity, so both work here.
    expect(actionForKey({ key: 'k', code: 'KeyK', ctrlKey: false, altKey: true, metaKey: false, shiftKey: false }))
      .toEqual({ kind: 'toggleKeypad' });
    // Alt-Shift-K too, as c3270 binds both `k` and `K`.
    expect(actionForKey({ key: 'K', code: 'KeyK', ctrlKey: false, altKey: true, metaKey: false, shiftKey: true }))
      .toEqual({ kind: 'toggleKeypad' });
  });

  it('matches Alt-K on e.code, because macOS Option-K reports key "˚"', () => {
    // THE SAME TRAP as Option-1 reporting "¡", one row up in this file. The plan for this task
    // asked for `e.key.toLowerCase() === 'k'`, which works on Linux, fails on a Mac and passes
    // every test written on Linux -- the precise defect that left the PA keys unreachable.
    expect(actionForKey({ key: '˚', code: 'KeyK', ctrlKey: false, altKey: true, metaKey: false, shiftKey: false }))
      .toEqual({ kind: 'toggleKeypad' });
  });

  it('does not fire on Alt+digit, which is still a PA key', () => {
    // The Alt branch gained a case; the keys already in it must be untouched by it.
    expect(actionForKey({ key: '1', code: 'Digit1', ctrlKey: false, altKey: true, metaKey: false, shiftKey: false }))
      .toEqual({ kind: 'pa', n: 1 });
  });

  it('leaves Cmd-K and Ctrl-Alt-K to the window, as it does every other chord', () => {
    // The `!metaKey`/`!ctrlKey` guards on both branches. Cmd-K is where menu accelerators
    // live, and neither branch may claim a chord the other half-matches.
    expect(actionForKey({ key: 'k', code: 'KeyK', ctrlKey: false, altKey: false, metaKey: true, shiftKey: false }))
      .toBeNull();
    expect(actionForKey({ key: 'k', code: 'KeyK', ctrlKey: true, altKey: true, metaKey: false, shiftKey: false }))
      .toBeNull();
  });

  it('maps Ctrl-D and Ctrl-F the same way the terminal does', () => {
    // Common/fb-c3270:186-187. Written out one per line, not looped over a pair table, so a
    // dup/fieldMark transposition in `CTRL` reddens both with the key named.
    expect(actionForKey({ key: 'd', code: 'KeyD', ctrlKey: true, altKey: false, metaKey: false, shiftKey: false }))
      .toEqual({ kind: 'dup' });
    expect(actionForKey({ key: 'f', code: 'KeyF', ctrlKey: true, altKey: false, metaKey: false, shiftKey: false }))
      .toEqual({ kind: 'fieldMark' });
  });
});

describe('the model/oversize chooser, Alt-M', () => {
  // `geometryMenu`, 2026-11-04: the GUI's Model menu and the web page's picker overlay. On the
  // PHYSICAL key, as Alt-K is, and for the same trap: Option-M on a Mac reports `key === 'µ'`.
  it('is Alt-M, and Alt-Shift-M', () => {
    expect(actionForKey(ev({ key: 'm', code: 'KeyM', altKey: true })))
      .toEqual({ kind: 'geometryMenu' });
    expect(actionForKey(ev({ key: 'M', code: 'KeyM', altKey: true, shiftKey: true })))
      .toEqual({ kind: 'geometryMenu' });
  });

  it('matches on e.code, because macOS Option-M reports key "µ"', () => {
    expect(actionForKey(ev({ key: 'µ', code: 'KeyM', altKey: true })))
      .toEqual({ kind: 'geometryMenu' });
  });

  it('leaves Ctrl-Alt-M and Cmd-Alt-M to the window, as Alt-K does', () => {
    expect(actionForKey(ev({ key: 'm', code: 'KeyM', altKey: true, ctrlKey: true })))
      .not.toEqual({ kind: 'geometryMenu' });
    expect(actionForKey(ev({ key: 'm', code: 'KeyM', altKey: true, metaKey: true })))
      .not.toEqual({ kind: 'geometryMenu' });
  });

  it('is not raised by a plain m, Ctrl-M or Cmd-M', () => {
    expect(actionForKey(ev({ key: 'm', code: 'KeyM' }))).toEqual({ kind: 'type', text: 'm' });
    expect(actionForKey(ev({ key: 'm', code: 'KeyM', ctrlKey: true }))).toBeNull();
    expect(actionForKey(ev({ key: 'm', code: 'KeyM', metaKey: true }))).toBeNull();
  });

  it('does not shadow the Alt keys already bound', () => {
    expect(actionForKey(ev({ key: 'k', code: 'KeyK', altKey: true }))).toEqual({ kind: 'toggleKeypad' });
    expect(actionForKey(ev({ key: '1', code: 'Digit1', altKey: true }))).toEqual({ kind: 'pa', n: 1 });
  });
});

describe('the keys with NO chord in the GUI/web mapper', () => {
  /*
    Cursor Select, Sys Req and Newline have no chord in ANY front end, and the keypad comments
    say so (`frontend/src/keypad.ts`, `keypadView.ts`). The TUI side is pinned by
    `tui/test/keypadOverlay.test.ts`; this is the other side, the mapper the GUI and the gateway
    share. Neither x3270 nor c3270 has a DEFAULT keymap binding for any of the three in a
    window -- c3270's Ctrl-J Newline is a terminal byte, and x3270/xkybd.c:444 maps Cursor
    Select only from the 3270 keysym on a keyboard that has one.

    The tables are private, so this is a black-box sweep: every key name and physical code the
    mapper distinguishes, under every modifier combination, with and without AltGraph. The sweep
    is only as good as its corpus, so the second half checks the corpus REACHES every action
    kind the source spells -- an entry added under a key name the corpus lacks then fails there,
    even though the sweep itself never visits it.
  */
  const NAMES = [
    'Enter', 'Tab', 'Escape', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp',
    'PageDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Select', 'Execute',
    'ContextMenu', 'Pause', 'PrintScreen', 'Clear', 'Help', 'Attn', 'CrSel', 'ExSel',
    'Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'Dead', '',
    ...Array.from({ length: 24 }, (_, i) => `F${i + 1}`),
    ...Array.from({ length: 95 }, (_, i) => String.fromCharCode(0x20 + i)),
  ];
  const CODES = [
    '',
    ...Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(0x41 + i)}`),
    ...Array.from({ length: 10 }, (_, i) => `Digit${i}`),
  ];
  const events = function* (): Generator<KeyLike> {
    for (const key of NAMES) {
      for (const code of CODES) {
        for (let m = 0; m < 32; m += 1) {
          yield {
            key, code,
            ctrlKey: (m & 1) !== 0, altKey: (m & 2) !== 0,
            metaKey: (m & 4) !== 0, shiftKey: (m & 8) !== 0,
            getModifierState: (s: string) => s === 'AltGraph' && (m & 16) !== 0,
          };
        }
      }
    }
  };

  it('never maps any key event to cursorSelect, sysreq or newline', () => {
    // ONE `expect` FOR THE WHOLE SWEEP, NOT ONE PER EVENT: the corpus is ~180,000 events, and an
    // `expect` per event took 1.7 s here and over vitest's 5 s on CI's macos-26-intel (run
    // 51497841039). The offenders are collected and asserted once, so the same events are checked
    // and a failure still names each offending event.
    const CHORDLESS = new Set(['cursorSelect', 'sysreq', 'newline']);
    const reached = new Set<string>();
    const offenders: string[] = [];
    for (const e of events()) {
      const a = actionForKey(e);
      if (a === null) continue;
      reached.add(a.kind);
      if (CHORDLESS.has(a.kind)) offenders.push(`${a.kind} from ${JSON.stringify(e)}`);
    }
    expect(offenders, 'key events that map to a chordless keypad action').toEqual([]);

    // THE CORPUS CHECK. Every `kind: '...'` literal in the mapper's source must be reached, or
    // the sweep above has a blind spot and its silence proves nothing.
    const source = readFileSync(new URL('../src/keys.ts', import.meta.url), 'utf8');
    const spelled = new Set([...source.matchAll(/kind: '([A-Za-z]+)'/g)].map((m) => m[1]!));
    expect(spelled.size, 'the source scan found nothing').toBeGreaterThan(10);
    expect([...spelled].filter((k) => !reached.has(k)), 'kinds the corpus never reached')
      .toEqual([]);
  });
});

describe('isLightpenPress (x3270/fb-x3270:289)', () => {
  const press = (over = {}) =>
    ({ button: 0, ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, ...over });
  it('is a primary press with Ctrl and Shift only', () => {
    expect(isLightpenPress(press())).toBe(true);
  });
  it.each([
    ['plain', { ctrlKey: false, shiftKey: false }], ['Shift only', { ctrlKey: false }],
    ['Ctrl only', { shiftKey: false }], ['with Alt', { altKey: true }], ['with Meta', { metaKey: true }],
    ['right button', { button: 2 }], ['middle button', { button: 1 }],
  ])('not %s', (_, over) => { expect(isLightpenPress(press(over))).toBe(false); });
});

describe('insertSelectionRelease (x3270/fb-x3270:202-204)', () => {
  const up = (over = {}) =>
    ({ button: 1, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...over });
  it('is a plain middle release, with the margin', () => {
    expect(insertSelectionRelease(up())).toEqual({ margin: true });
  });
  it.each([
    ['Alt', { altKey: true }], ['Meta', { metaKey: true }], ['Alt and Meta', { altKey: true, metaKey: true }],
  ])('drops the margin with %s (-nomargin)', (_, over) => {
    expect(insertSelectionRelease(up(over))).toEqual({ margin: false });
  });
  it.each([
    ['primary button', { button: 0 }], ['right button', { button: 2 }],
    ['Ctrl', { ctrlKey: true }], ['Shift', { shiftKey: true }],
    ['Ctrl and Alt', { ctrlKey: true, altKey: true }], ['Shift and Meta', { shiftKey: true, metaKey: true }],
    ['primary with Alt', { button: 0, altKey: true }],
  ])('is nothing for %s', (_, over) => { expect(insertSelectionRelease(up(over))).toBeNull(); });
});

describe('claimsPasteChord: Ctrl-Shift-V is Edit -> Paste in the macOS GUI only (2026-12-27)', () => {
  const chord = ev({ key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true });
  const gui = (platform: string | undefined) => ({ browserPage: false, platform });

  it('claims it in the GUI on macOS', () => {
    expect(claimsPasteChord(chord, gui('darwin'))).toBe(true);
    // Caps lock inverts the reported `key`; the physical key decides.
    expect(claimsPasteChord(ev({ key: 'v', code: 'KeyV', ctrlKey: true, shiftKey: true }), gui('darwin'))).toBe(true);
  });

  it('does not claim it in the GUI on Linux or Windows, where the menu accelerator already is the chord', () => {
    expect(claimsPasteChord(chord, gui('linux'))).toBe(false);
    expect(claimsPasteChord(chord, gui('win32'))).toBe(false);
    expect(claimsPasteChord(chord, gui(undefined))).toBe(false);
  });

  it('never claims it in the browser, whatever the platform: Chromium pastes it natively', () => {
    for (const platform of ['darwin', 'linux', 'win32', undefined]) {
      expect(claimsPasteChord(chord, { browserPage: true, platform }), String(platform)).toBe(false);
    }
  });

  it('claims exactly Ctrl-Shift-V, not its neighbors', () => {
    const mac = gui('darwin');
    expect(claimsPasteChord(ev({ key: 'v', code: 'KeyV', ctrlKey: true }), mac)).toBe(false);
    expect(claimsPasteChord(ev({ key: 'V', code: 'KeyV', metaKey: true, shiftKey: true }), mac)).toBe(false);
    expect(claimsPasteChord(ev({ key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true, altKey: true }), mac)).toBe(false);
    expect(claimsPasteChord(ev({ key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true, metaKey: true }), mac)).toBe(false);
    expect(claimsPasteChord(ev({ key: 'V', code: 'KeyV', shiftKey: true }), mac)).toBe(false);
    expect(claimsPasteChord(ev({ key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true }), mac)).toBe(false);
  });

  it('leaves actionForKey unchanged: the chord is still no action, so the keypad and keyboard windows forward nothing', () => {
    expect(actionForKey(chord)).toBeNull();
  });
});
