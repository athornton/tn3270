import { describe, it, expect } from 'vitest';
import { pasteString, X3270_PASTE_MODES, type PasteOptions } from '../src/paste.js';
import { Screen, Keyboard, Oia, KeyboardState, resolve, DEFAULT_CODE_PAGE } from '@tn3270/core';

/** Both modes off: the rules this file had before the modes existed, pinned unchanged. */
const OFF: PasteOptions = { modes: { overlay: false, margined: false }, in3270: true };

/**
 * A 24x80 screen with one big unprotected field, which is what a command prompt looks like.
 * `pasteString` takes the keyboard injected, so no Session and no Electron is involved.
 */
function keyboardAt(cursor = 0): { k: Keyboard; s: Screen } {
  const s = new Screen({ rows: 24, cols: 80 });
  s.setFieldAttribute(0, 0x00);
  s.cursor = cursor === 0 ? 1 : cursor;
  const k = new Keyboard(s, new Oia());
  return { k, s };
}

/**
 * One row of the screen as text, for asserting what landed.
 *
 * VIA `resolve()`, WHICH IS THE ESTABLISHED PATTERN IN THIS REPO
 * (`tui/test/transferRun.test.ts:93-95` does exactly this). The first draft of the plan behind this
 * file decoded `snapshot().cells[].ebcdic` by hand with `String.fromCharCode`, which returns EBCDIC
 * CODE POINTS -- so every assertion against an ASCII literal would have failed while looking like a
 * paste bug. `ResolvedCell.text` is already the character, and it is also what `extractText` reads.
 */
function rowText(s: Screen, row: number): string {
  const snap = s.snapshot();
  const cells = resolve(snap, {});
  return cells.slice(row * snap.cols, (row + 1) * snap.cols).map((c) => c.text).join('');
}

describe('pasteString: printable text', () => {
  it('types the characters and reports them all consumed', () => {
    const { k, s } = keyboardAt();
    const r = pasteString(k, s, 'HELLO', OFF);
    expect(r.typed).toBe(5);
    expect(r.dropped).toBe(0);
    expect(r.reason).toBeUndefined();
  });

  it('puts the characters where the cursor was', () => {
    // The counter above would be satisfied by a paste that typed into the wrong place, so the
    // SCREEN is asserted too -- compare the buffer, not the tally.
    const { k, s } = keyboardAt();
    pasteString(k, s, 'HELLO', OFF);
    expect(rowText(s, 0).slice(1, 6)).toBe('HELLO');
  });
});

describe('pasteString: the control characters, from kybd.c', () => {
  it('\\f TYPES A SPACE, where outside pasting it would be CLEAR', () => {
    /**
     * THE RULE THAT WOULD HAVE BITTEN. Outside pasting `\f` is Clear -- an AID that WIPES THE
     * SCREEN (`kybd.c:3920`). A form feed in pasted text sending Clear mid-paste would destroy
     * the panel being filled. Pasting changes its meaning (`:3918`), and that asymmetry is
     * explicit in the source.
     */
    const { k, s } = keyboardAt();
    pasteString(k, s, 'A\fB', OFF);
    expect(rowText(s, 0).slice(1, 4)).toBe('A B');
  });

  it('\\b moves the cursor LEFT', () => {
    const { k, s } = keyboardAt();
    const before = s.cursor;
    pasteString(k, s, 'AB\b', OFF);
    expect(s.cursor).toBe(before + 1);
  });

  it('\\r is DROPPED, so CRLF text does not gain a stray character per line', () => {
    // `kybd.c:3963-3967` runs Newline for `\r` only when NOT pasting. The `\n` that follows
    // carries the meaning, so typing anything here would corrupt every line of Windows-style text.
    const { k, s } = keyboardAt();
    const r = pasteString(k, s, 'AB\r', OFF);
    expect(r.typed).toBe(2);
    expect(rowText(s, 0).slice(1, 4)).toBe('AB ');
  });

  it('NEVER synthesizes Enter: \\n is Newline, not an AID', () => {
    /**
     * The reference makes exactly this distinction -- `\n` becomes `Enter_action` ONLY WHEN NOT
     * PASTING (`kybd.c:3957`). Conflating them would submit a half-filled panel to a live host.
     * Asserted as an ABSENCE through a spy, because "no AID was sent" is the property.
     */
    const { k, s } = keyboardAt();
    const aids: number[] = [];
    pasteString(k, s, 'A\nB', { ...OFF, onAid: (a) => aids.push(a) });
    expect(aids).toEqual([]);
  });
});

describe('pasteString: just_wrapped, the detail that makes multi-line paste land right', () => {
  it('SUPPRESSES a newline when filling a field already wrapped the cursor to the next ROW', () => {
    /**
     * THE TEST THAT NEEDS A FIELD THAT FILLS TO THE END OF A ROW -- and the fixture here is NOT
     * the one the plan specified, because that one cannot see this property at all.
     *
     * THE PLAN'S FIXTURE WAS TWO 5-CELL FIELDS ON ROW 0, pasting `'ABCDE\nXY'`. Traced against
     * real core: typing 5 characters auto-skips the cursor from 1 to 7, which is STILL ROW 0. The
     * reference keys `just_wrapped` on `BA_TO_ROW(cursor_addr)` (`kybd.c:3898-3906`) -- the ROW,
     * not the field -- so no row changed, nothing is suppressed, and the test would have been
     * asserting the behavior of the ordinary un-suppressed path while claiming to pin the
     * suppression. It would have passed with `justWrapped` deleted entirely.
     *
     * SO: ONE field spanning rows 0 and 1 (attribute at 0, next at 160), filled to the end of row
     * 0. Traced: after 79 characters the cursor is at 80, i.e. ROW 1 -- the wrap has already done
     * a newline's job. A newline from there would move it to 161, ROW 2, which is the
     * ONE-FIELD-LATE defect this suppression exists to prevent and what presents as a core
     * keyboard fault rather than a paste bug.
     */
    const s = new Screen({ rows: 24, cols: 80 });
    s.setFieldAttribute(0, 0x00);
    s.setFieldAttribute(160, 0x00);
    s.cursor = 1;
    const k = new Keyboard(s, new Oia());

    pasteString(k, s, `${'A'.repeat(79)}\nXY`, OFF);
    // XY lands at the START OF ROW 1, where the wrap already put the cursor. If the newline were
    // not suppressed it would be on ROW 2 instead, and row 1 would be blank.
    expect(rowText(s, 1).slice(0, 2)).toBe('XY');
    expect(rowText(s, 2).slice(0, 2)).not.toBe('XY');
  });
});

describe('pasteString: the two abort conditions', () => {
  it('DROPS THE REMAINDER when the keyboard is locked, and says how much', () => {
    // The reference calls this fatal: a string cannot unlock a keyboard (`kybd.c:3874-3880`).
    // Reported rather than silent, because a half-applied paste the operator cannot see is worse
    // than a refusal they can.
    const { k, s } = keyboardAt();
    // VERIFIED SIGNATURES: `Keyboard` exposes `readonly oia: Oia` (`core/src/keyboard.ts:19`), and
    // `Oia.inhibit` TAKES A `KeyboardState` (`core/src/oia.ts:85`) -- a bare `inhibit()` does not
    // compile. `SystemWait` is the state a host-busy screen is in.
    k.oia.inhibit(KeyboardState.SystemWait);
    const r = pasteString(k, s, 'HELLO', OFF);
    expect(r.typed).toBe(0);
    expect(r.dropped).toBe(5);
    expect(r.reason).toBe('keyboard locked');
  });

  it('reports a SHORT paste when a field refuses mid-string', () => {
    // A numeric field refusing a letter, or a field filling up, stops the paste. What got in is
    // reported -- compare bytes, not the status line, is this project's standing rule.
    const s = new Screen({ rows: 24, cols: 80 });
    s.setFieldAttribute(0, 0x20);         // PROTECTED: nothing can be typed
    s.cursor = 1;
    const k = new Keyboard(s, new Oia());
    const r = pasteString(k, s, 'HELLO', OFF);
    expect(r.typed).toBeLessThan(5);
    expect(r.dropped).toBeGreaterThan(0);
  });
});

// ---- the paste modes ----------------------------------------------------------------------------

const OVERLAY: PasteOptions = { modes: X3270_PASTE_MODES, in3270: true };
const MARGINED: PasteOptions = { modes: { overlay: false, margined: true }, in3270: true };
const COLS = 80;
/** Row and column, both 0-based (core's `fromRowCol` is 1-based, so it is not used here). */
const rc = (row: number, col: number): number => row * COLS + col;
const PROT = 0x20;
const UNPROT = 0x00;

function label(s: Screen, addr: number, text: string): void {
  [...text].forEach((ch, i) => s.setChar(addr + i, DEFAULT_CODE_PAGE.fromUnicode(ch)));
}

/**
 * A form: two labelled input rows and an input field on the last row.
 *
 * - row 3: protected attribute at (3,0), `NAME ===>` at 1-9, unprotected attribute at (3,10),
 *   data 11-30, protected attribute at (3,31) governing 32-79 and on to row 4's attribute;
 * - row 4: the same with `ADDR ===>`; its protected (4,31) governs rows 4-22 after col 31;
 * - row 23: unprotected attribute at (23,0), data 1-40, protected attribute at (23,41), which
 *   governs the rest of row 23 and, wrapping, rows 0-2.
 */
function formScreen(cursor: number): { k: Keyboard; s: Screen } {
  const s = new Screen({ rows: 24, cols: COLS });
  for (const [row, text] of [[3, 'NAME ===>'], [4, 'ADDR ===>']] as const) {
    s.setFieldAttribute(rc(row, 0), PROT);
    label(s, rc(row, 1), text);
    s.setFieldAttribute(rc(row, 10), UNPROT);
    s.setFieldAttribute(rc(row, 31), PROT);
  }
  s.setFieldAttribute(rc(23, 0), UNPROT);
  s.setFieldAttribute(rc(23, 41), PROT);
  s.cursor = cursor;
  return { k: new Keyboard(s, new Oia()), s };
}

describe('overlay paste: protected cells and attributes are overlaid (kybd.c:1215-1227)', () => {
  it('case 1: pasting a screen region back over its labels fills only the fields', () => {
    /*
      From (3,1), margin column 1. `NAME ===>` lands on the 9 protected label cells and the space on
      the field attribute at (3,10): 10 overlaid, each moving the cursor one cell. `ABC` types at
      11-13. `\n` goes to (4,0) (kybd.c:3945-3952); the margin pulls it to (4,1) before `A`
      (kybd.c:3890), and row 4 repeats: 10 overlaid, `DEF` at 11-13. Cursor ends at (4,14).
    */
    const { k, s } = formScreen(rc(3, 1));
    const r = pasteString(k, s, 'NAME ===> ABC\nADDR ===> DEF', OVERLAY);
    expect(r).toEqual({ typed: 6, overlaid: 20, dropped: 0 });
    expect(rowText(s, 3).slice(0, 15)).toBe(' NAME ===> ABC ');
    expect(rowText(s, 4).slice(0, 15)).toBe(' ADDR ===> DEF ');
    expect(s.cursor).toBe(rc(4, 14));
  });

  it('case 2: with both modes off the same paste is refused at the first, protected, character', () => {
    const { k, s } = formScreen(rc(3, 1));
    const text = 'NAME ===> ABC\nADDR ===> DEF';
    const r = pasteString(k, s, text, OFF);
    expect(r).toEqual({ typed: 0, overlaid: 0, dropped: text.length });
    expect(rowText(s, 3).slice(0, 15)).toBe(' NAME ===>     ');
    expect(s.cursor).toBe(rc(3, 1));
  });

  it('case 3: a full field does not auto-skip; the overflow is overlaid (kybd.c:1435-1446)', () => {
    /*
      25 characters from (3,11): 20 fill 11-30 (no skip, so the cursor reaches the attribute at
      31); `U` is overlaid there, `VWXY` on the protected cells 32-35. Cursor (3,36).
    */
    const { k, s } = formScreen(rc(3, 11));
    const r = pasteString(k, s, 'ABCDEFGHIJKLMNOPQRSTUVWXY', OVERLAY);
    expect(r).toEqual({ typed: 20, overlaid: 5, dropped: 0 });
    expect(rowText(s, 3).slice(11, 40)).toBe(`ABCDEFGHIJKLMNOPQRST${' '.repeat(9)}`);
    expect(rowText(s, 4).slice(11, 16)).toBe('     ');
    expect(s.cursor).toBe(rc(3, 36));
  });

  it('case 3, overlay off: the auto-skip carries the 21st character into the next field', () => {
    const { k, s } = formScreen(rc(3, 11));
    const r = pasteString(k, s, 'ABCDEFGHIJKLMNOPQRSTUVWXY', OFF);
    expect(r).toEqual({ typed: 25, overlaid: 0, dropped: 0 });
    expect(rowText(s, 3).slice(11, 31)).toBe('ABCDEFGHIJKLMNOPQRST');
    expect(rowText(s, 4).slice(11, 16)).toBe('UVWXY');
    expect(s.cursor).toBe(rc(4, 16));
  });

  it('case 12: \\f on a protected cell is overlaid like any character (kybd.c:3918)', () => {
    /*
      From (3,30): `A` types at 30; `B` is overlaid on the attribute at 31; `\f`'s space is
      overlaid on the protected cell at 32, which holds a `Q` so that a space written there would
      show. (With overlay off all three land: `A` fills the field and auto-skips to (4,11), where
      `B` and the space go.)
    */
    const { k, s } = formScreen(rc(3, 30));
    label(s, rc(3, 32), 'Q');
    const r = pasteString(k, s, 'AB\f', OVERLAY);
    expect(r).toEqual({ typed: 1, overlaid: 2, dropped: 0 });
    expect(rowText(s, 3).slice(30, 34)).toBe('A Q ');
    expect(s.isFieldAttribute(rc(3, 31))).toBe(true);
    expect(rowText(s, 4).slice(11, 14)).toBe('   ');
    expect(s.cursor).toBe(rc(3, 33));
    expect(k.oia.isInhibited()).toBe(false);
  });

  it('case 12, overlay off: the same paste lands all three characters', () => {
    const { k, s } = formScreen(rc(3, 30));
    label(s, rc(3, 32), 'Q');
    const r = pasteString(k, s, 'AB\f', OFF);
    expect(r).toEqual({ typed: 3, overlaid: 0, dropped: 0 });
    expect(rowText(s, 3).slice(30, 34)).toBe('A Q ');
    expect(rowText(s, 4).slice(11, 14)).toBe('B  ');
    expect(s.cursor).toBe(rc(4, 13));
  });
});

describe('overlay paste: the newline (kybd.c:3937-3955)', () => {
  it('case 4: \\n goes to column 0 of the next row, and the margin pulls it back (kybd.c:3890)', () => {
    const { k, s } = formScreen(rc(3, 11));
    const r = pasteString(k, s, 'AB\nCD', OVERLAY);
    expect(r).toEqual({ typed: 4, overlaid: 0, dropped: 0 });
    expect(rowText(s, 3).slice(11, 14)).toBe('AB ');
    expect(rowText(s, 4).slice(11, 14)).toBe('CD ');
    expect(s.cursor).toBe(rc(4, 13));
  });

  it('case 5: margin false (-nomargin) leaves it at column 0: C on the attribute, D on the label', () => {
    const { k, s } = formScreen(rc(3, 11));
    const r = pasteString(k, s, 'AB\nCD', { ...OVERLAY, margin: false });
    expect(r).toEqual({ typed: 2, overlaid: 2, dropped: 0 });
    expect(rowText(s, 4).slice(0, 15)).toBe(' ADDR ===>     ');
    expect(s.cursor).toBe(rc(4, 2));
  });

  it('case 6: a trailing \\n is ignored (kybd.c:3942 `xlen == 1`)', () => {
    const { k, s } = formScreen(rc(3, 11));
    const r = pasteString(k, s, 'ABC\n', OVERLAY);
    expect(r).toEqual({ typed: 3, overlaid: 0, dropped: 0 });
    expect(s.cursor).toBe(rc(3, 14));
  });

  it('case 7: \\n on the last row stops the paste (kybd.c:3947-3948)', () => {
    const { k, s } = formScreen(rc(23, 1));
    const r = pasteString(k, s, 'X\nY', OVERLAY);
    expect(r).toEqual({ typed: 1, overlaid: 0, dropped: 1, reason: 'reached the last row' });
    expect(rowText(s, 23).slice(1, 3)).toBe('X ');
    expect(rowText(s, 0).slice(0, 3)).toBe('   ');
    expect(s.cursor).toBe(rc(23, 2));
  });

  it('case 8: \\n right after a wrap is suppressed (kybd.c:3945)', () => {
    /*
      69 characters from (3,11): 20 typed into 11-30, 49 overlaid on 31-79, so the cursor wraps
      to (4,0) on its own. Before the `\n` the margin moves it to (4,11) and the row change sets
      just_wrapped, so the `\n` does nothing and `Z` types at (4,11). Unsuppressed, the `\n` would
      go to (5,0), the margin to (5,11), protected, and `Z` would be overlaid.
    */
    const { k, s } = formScreen(rc(3, 11));
    const r = pasteString(k, s, `${'A'.repeat(69)}\nZ`, OVERLAY);
    expect(r).toEqual({ typed: 21, overlaid: 49, dropped: 0 });
    expect(rowText(s, 4).slice(11, 13)).toBe('Z ');
    expect(s.cursor).toBe(rc(4, 12));
  });

  it('case 11: out of 3270 mode no margin applies (MarginedPaste(), kybd.c:80)', () => {
    const { k, s } = formScreen(rc(3, 11));
    const r = pasteString(k, s, 'AB\nCD', { ...OVERLAY, in3270: false });
    expect(r).toEqual({ typed: 2, overlaid: 2, dropped: 0 });
    expect(rowText(s, 4).slice(0, 15)).toBe(' ADDR ===>     ');
    expect(s.cursor).toBe(rc(4, 2));
  });

  it('case 11, margined only: out of 3270 mode the margin does not apply either', () => {
    // Case 9's paste with in3270 false: Newline goes to (4,11) and nothing moves it to (4,12).
    const { k, s } = formScreen(rc(3, 12));
    const r = pasteString(k, s, 'AB\nCD', { ...MARGINED, in3270: false });
    expect(r).toEqual({ typed: 4, overlaid: 0, dropped: 0 });
    expect(rowText(s, 4).slice(11, 14)).toBe('CD ');
  });
});

describe('margined paste without overlay: remargin (kybd.c:3774-3810)', () => {
  it('case 9: Newline lands left of the margin and remargin moves it right', () => {
    /*
      HAND DERIVATION. Start (3,12), so orig_col = 12. `A` types at (3,12), `B` at (3,13); cursor
      (3,14). `\n`, auto_skip on: Newline_action -> first unprotected cell from (4,0): (4,0) is an
      attribute, 1-9 protected, (4,10) an attribute, so (4,11). Before `C` (kybd.c:3891), col 11 <
      12, so remargin(12) without overlay: baddr = (4,11); loop, col 11 < 12: baddr =
      ROWCOL_TO_BA(4, 12) = (4,12), b0 = (4,12); find_field_attribute((4,12)) = (4,10), not baddr,
      unprotected, so no next_unprotected; loop test col 12 < 12 fails; cursor_move((4,12)). `C`
      types at (4,12), `D` at (4,13), cursor (4,14); the final check (kybd.c:4248) sees col 14.
      (4,11) is left blank.
    */
    const { k, s } = formScreen(rc(3, 12));
    const r = pasteString(k, s, 'AB\nCD', MARGINED);
    expect(r).toEqual({ typed: 4, overlaid: 0, dropped: 0 });
    expect(rowText(s, 3).slice(11, 15)).toBe(' AB ');
    expect(rowText(s, 4).slice(11, 15)).toBe(' CD ');
    expect(s.cursor).toBe(rc(4, 14));
  });

  it('case 10: no unprotected cell at or right of the margin ahead: no room at the margin', () => {
    /*
      HAND DERIVATION. A dedicated screen: unprotected attribute at (3,10), data 11-30, protected
      attribute at (3,31); unprotected attribute at (4,0), data 1-5, protected attribute at (4,6),
      which governs everything from (4,7) to the end of the buffer and, wrapping, rows 0-2.
      Start (3,20), orig_col 20. `A`, `B` type at 20, 21; cursor (3,22). `\n`: Newline -> first
      unprotected cell from (4,0) is (4,1). Before `C`: col 1 < 20, remargin(20): baddr = (4,20) =
      340, b0 = 340; its field attribute is (4,6), protected, so next_unprotected(340): scanning
      forward for an unprotected attribute followed by a non-attribute, (4,6) is behind and
      nothing follows to the end; wrapping, (3,10) at 250 qualifies and returns 251 = (3,11).
      251 <= b0 (340), so remargin returns false and emulate_uinput returns (kybd.c:3892-3894):
      `C` and `D` are not typed. The cursor stays at (4,1).
    */
    const s = new Screen({ rows: 24, cols: COLS });
    s.setFieldAttribute(rc(3, 10), UNPROT);
    s.setFieldAttribute(rc(3, 31), PROT);
    s.setFieldAttribute(rc(4, 0), UNPROT);
    s.setFieldAttribute(rc(4, 6), PROT);
    s.cursor = rc(3, 20);
    const k = new Keyboard(s, new Oia());
    const r = pasteString(k, s, 'AB\nCD', MARGINED);
    expect(r).toEqual({ typed: 2, overlaid: 0, dropped: 2, reason: 'no room at the margin' });
    expect(rowText(s, 3).slice(20, 23)).toBe('AB ');
    expect(rowText(s, 4).slice(0, 7)).toBe('       ');
    expect(s.cursor).toBe(rc(4, 1));
  });
});

describe('Tab from the attribute byte overlay leaves the cursor on (kybd.c:1943)', () => {
  it('enters the field whose attribute the cursor is on, as next_unprotected does', () => {
    /*
      Unprotected attributes at 0, 4 and 8; paste `ABC\tX` from 1 with overlay. `ABC` fill 1-3
      and, with no auto-skip, leave the cursor ON the attribute at 4. Tab is
      `next_unprotected(cursor_addr)`, which tests the cell it starts on (ctlr.c:524-539): 4 is
      an unprotected attribute followed by a data cell, so the cursor goes to 5, and `X` lands
      there -- not at 9.
    */
    const s = new Screen({ rows: 24, cols: 80 });
    s.setFieldAttribute(0, UNPROT);
    s.setFieldAttribute(4, UNPROT);
    s.setFieldAttribute(8, UNPROT);
    s.cursor = 1;
    const k = new Keyboard(s, new Oia());
    const r = pasteString(k, s, 'ABC\tX', OVERLAY);
    expect(r).toEqual({ typed: 4, overlaid: 0, dropped: 0 });
    expect(rowText(s, 0).slice(0, 10)).toBe(' ABC X    ');
    expect(s.cursor).toBe(6);
  });
});

describe('the final remargin, after the last character (kybd.c:4248-4250)', () => {
  it('margined only: a paste ending in \\n is pulled back to the margin', () => {
    // Case 9 without `CD`: Newline puts the cursor at (4,11); the final check moves it to (4,12).
    const { k, s } = formScreen(rc(3, 12));
    const r = pasteString(k, s, 'AB\n', MARGINED);
    expect(r).toEqual({ typed: 2, overlaid: 0, dropped: 0 });
    expect(s.cursor).toBe(rc(4, 12));
  });

  it('overlay: a paste whose last character wraps the cursor is pulled back to the margin', () => {
    // Case 8 without the `\nZ`: 69 characters from (3,11) leave the cursor at (4,0); the final
    // check moves it to (4,11).
    const { k, s } = formScreen(rc(3, 11));
    pasteString(k, s, 'A'.repeat(69), OVERLAY);
    expect(s.cursor).toBe(rc(4, 11));
  });

  it('a remargin search that wraps behind its own candidate fails instead of looping forever', () => {
    /*
      HAND DERIVATION, and a DELIBERATE DIFFERENCE FROM x3270. Protected attribute at (0,0); the
      only unprotected field has its attribute at (5,0), data (5,1)-(5,3), then a protected
      attribute at (5,4). Paste `\b` margined-only from (2,16): `\b` moves to (2,15), and the
      loop ends, so the wrap check (kybd.c:3886) never sees it; the final remargin(16) runs.
      Candidate (2,16) = 176 = b0, protected, next_unprotected -> (5,1) = 401 > b0; col 1 < 16 so
      the loop goes on: candidate (5,16) = 416, protected, next_unprotected wraps all the way
      round and finds (5,1) = 401 again. x3270 compares that with b0 (176), passes, and loops
      forever. Ours compares it with the candidate it searched from (416) and fails; the final
      remargin's result is ignored, so the cursor stays at (2,15).
    */
    const s = new Screen({ rows: 24, cols: COLS });
    s.setFieldAttribute(rc(0, 0), PROT);
    s.setFieldAttribute(rc(5, 0), UNPROT);
    s.setFieldAttribute(rc(5, 4), PROT);
    s.cursor = rc(2, 16);
    const k = new Keyboard(s, new Oia());
    const r = pasteString(k, s, '\b', MARGINED);
    expect(r).toEqual({ typed: 0, overlaid: 0, dropped: 0 });
    expect(s.cursor).toBe(rc(2, 15));
  });
});

describe('a blank line: the row tracking resets after every \\n (kybd.c:3954-3955)', () => {
  it('overlay: A\\n\\nB puts B two rows down, not one', () => {
    /*
      From (3,11). `A` at (3,11). The first `\n` goes to (4,0) and records row 4. Before the
      second, the margin moves the cursor to (4,11): same row as recorded, so not just_wrapped,
      and the `\n` goes to (5,0). Before `B` the margin moves it to (5,11), protected: overlaid.
      Without the reset the second `\n` would look like a wrap and be swallowed, and `B` would
      type at (4,11).
    */
    const { k, s } = formScreen(rc(3, 11));
    const r = pasteString(k, s, 'A\n\nB', OVERLAY);
    expect(r).toEqual({ typed: 1, overlaid: 1, dropped: 0 });
    expect(rowText(s, 4).slice(11, 13)).toBe('  ');
    expect(s.cursor).toBe(rc(5, 12));
  });

  it('both modes off: A\\n\\nB skips a whole input field', () => {
    // `A` at (3,11); Newline to (4,11); the second Newline from row 5 finds (23,1); `B` there.
    const { k, s } = formScreen(rc(3, 11));
    const r = pasteString(k, s, 'A\n\nB', OFF);
    expect(r).toEqual({ typed: 2, overlaid: 0, dropped: 0 });
    expect(rowText(s, 4).slice(11, 13)).toBe('  ');
    expect(rowText(s, 23).slice(1, 3)).toBe('B ');
  });
});

describe('remargin\'s search, without overlay (kybd.c:3797-3807, ctlr.c:524-539)', () => {
  /** Row 3: input 11-30. Row 4: input 1-5, then `row4` from (4,6). Start (3,20), margin 20. */
  function marginScreen(row4: (s: Screen) => void): { k: Keyboard; s: Screen } {
    const s = new Screen({ rows: 24, cols: COLS });
    s.setFieldAttribute(rc(3, 10), UNPROT);
    s.setFieldAttribute(rc(3, 31), PROT);
    s.setFieldAttribute(rc(4, 0), UNPROT);
    s.setFieldAttribute(rc(4, 6), PROT);
    row4(s);
    s.cursor = rc(3, 20);
    return { k: new Keyboard(s, new Oia()), s };
  }

  it('a margin cell that is an unprotected ATTRIBUTE is not typable: on to its first data cell', () => {
    /*
      Unprotected attribute at (4,20), data 21-30, protected at (4,31). `AB` at (3,20-21); Newline
      to (4,1); before `C`, remargin(20): candidate (4,20) IS an attribute (`faddr == baddr`), so
      next_unprotected -> (4,21) > b0, col 21 >= 20: `CD` at (4,21-22).
    */
    const { k, s } = marginScreen((sc) => {
      sc.setFieldAttribute(rc(4, 20), UNPROT);
      sc.setFieldAttribute(rc(4, 31), PROT);
    });
    const r = pasteString(k, s, 'AB\nCD', MARGINED);
    expect(r).toEqual({ typed: 4, overlaid: 0, dropped: 0 });
    expect(rowText(s, 4).slice(20, 24)).toBe(' CD ');
    expect(s.isFieldAttribute(rc(4, 20))).toBe(true);
  });

  it('next_unprotected skips a zero-width unprotected field', () => {
    /*
      Protected from (4,6) to (4,21); an unprotected attribute at (4,22) IMMEDIATELY followed by
      another at (4,23), data 24-30, protected at (4,31). Before `C`, candidate (4,20) is
      protected; next_unprotected passes (4,22), whose next cell is an attribute
      (`!ea_buf[nbaddr].fa` fails), and returns (4,24): `CD` at (4,24-25).
    */
    const { k, s } = marginScreen((sc) => {
      sc.setFieldAttribute(rc(4, 22), UNPROT);
      sc.setFieldAttribute(rc(4, 23), UNPROT);
      sc.setFieldAttribute(rc(4, 31), PROT);
    });
    const r = pasteString(k, s, 'AB\nCD', MARGINED);
    expect(r).toEqual({ typed: 4, overlaid: 0, dropped: 0 });
    expect(rowText(s, 4).slice(24, 26)).toBe('CD');
    expect(s.isFieldAttribute(rc(4, 23))).toBe(true);
  });
});

describe('control characters are dropped without moving the cursor (kybd.c:1846-1849)', () => {
  it('both modes off: a control character other than \\b \\f \\n \\r \\t types nothing', () => {
    // key_UCharacter: `if (ucs4 < 0x20) { "dropped (control char)"; return; }`. Before this
    // change ours typed the code page's substitute for each one.
    const { k, s } = keyboardAt();
    const r = pasteString(k, s, 'A\u0001\u000b\u001bB', OFF);
    expect(r).toEqual({ typed: 2, overlaid: 0, dropped: 0 });
    expect(rowText(s, 0).slice(1, 4)).toBe('AB ');
    expect(s.cursor).toBe(3);
  });

  it('overlay: a control character on a protected cell does not move the cursor either', () => {
    const { k, s } = formScreen(rc(3, 5));
    const r = pasteString(k, s, '\u0007\u0007', OVERLAY);
    expect(r).toEqual({ typed: 0, overlaid: 0, dropped: 0 });
    expect(s.cursor).toBe(rc(3, 5));
  });
});

describe('a stop that leaves only \\r and \\n behind loses nothing printable', () => {
  it('overlay, last row: X\\n\\r\\n stops with nothing to report', () => {
    const { k, s } = formScreen(rc(23, 1));
    const r = pasteString(k, s, 'X\n\r\n', OVERLAY);
    expect(r).toEqual({ typed: 1, overlaid: 0, dropped: 0 });
    expect(s.cursor).toBe(rc(23, 2));
  });

  it('a locked keyboard and a paste of only line ends: nothing to report', () => {
    const { k, s } = keyboardAt();
    k.oia.inhibit(KeyboardState.SystemWait);
    expect(pasteString(k, s, '\r\n', OFF)).toEqual({ typed: 0, overlaid: 0, dropped: 0 });
  });

  it('but a printable character after the line ends is still reported', () => {
    const { k, s } = formScreen(rc(23, 1));
    const r = pasteString(k, s, 'X\n\nY', OVERLAY);
    expect(r).toEqual({ typed: 1, overlaid: 0, dropped: 2, reason: 'reached the last row' });
  });
});
