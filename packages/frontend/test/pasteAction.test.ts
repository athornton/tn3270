import { describe, it, expect } from 'vitest';
import { Session, KeyboardState, type Connection } from '@tn3270/core';
import { applyPaste } from '../src/pasteAction.js';
import { X3270_PASTE_MODES, type PasteModes } from '../src/paste.js';

const OFF: PasteModes = { overlay: false, margined: false };

/**
 * COPIED FROM `actions.test.ts:9-21`, NOT IMPORTED: `newSession` is a local function there, not an
 * exported helper (`test/helpers/` holds only `actionKinds.ts`). Checked before writing this --
 * importing it would not have compiled.
 */
class FakeConnection implements Connection {
  sent: number[] = [];
  onData: ((b: Uint8Array) => void) | undefined;
  onClose: (() => void) | undefined;
  onError: ((e: Error) => void) | undefined;
  write(b: Uint8Array): void { this.sent.push(...b); }
  close(): void { this.onClose?.(); }
}

function newSession() {
  const conn = new FakeConnection();
  const session = new Session({ connect: () => conn });
  return { session, conn };
}

describe('applyPaste', () => {
  it('reports nothing when every character landed', () => {
    const { session } = newSession();
    const r = applyPaste(session, 'AB', OFF);
    expect(r.warning, 'a clean paste must not warn').toBeUndefined();
    expect(r.typed).toBe(2);
  });

  it('reports REMEDY-FIRST when the paste stopped early', () => {
    /*
      AN INHIBITED KEYBOARD IS THE REACHABLE `reason`: `pasteString` checks
      `keyboard.oia.isInhibited()` and returns `reason: 'keyboard locked'` having typed nothing,
      which is what an operator meets by pasting while the host holds the keyboard.
    */
    const { session } = newSession();
    session.keyboard.oia.inhibit(KeyboardState.SystemWait);
    const r = applyPaste(session, 'ABC', OFF);
    expect(r.warning, 'a stopped paste must say so').toMatch(/^paste stopped: keyboard locked/);
    expect(r.warning).toContain('0 of 3 characters');
  });

  it('reports SHORT when characters were dropped without a reason', () => {
    /*
      THE OTHER WARNING ARM, KEPT BECAUSE IT IS REACHABLE: `paste.test.ts:142-149` produces
      exactly this -- a field attribute of 0x20 is PROTECTED, so `keyboard.type()` refuses the
      first character and `pasteString` returns with `dropped > 0` and NO `reason`. The screen
      belongs to the Session here rather than being constructed standalone, because `applyPaste`
      takes the Session and must read the right one off it.
    */
    const { session } = newSession();
    session.screen.setFieldAttribute(0, 0x20);
    session.screen.cursor = 1;
    const r = applyPaste(session, 'ABC', OFF);
    expect(r.warning, 'a short paste must say so').toMatch(/^paste short: /);
    expect(r.warning).toContain('(field full or protected)');
    expect(r.dropped).toBeGreaterThan(0);
  });
});

describe('applyPaste with the paste modes', () => {
  /** A protected label at (3,0)-(3,9), an unprotected field 11-30, protected from (3,31). */
  function form(session: Session): void {
    const s = session.screen;
    for (const row of [3, 4]) {
      s.setFieldAttribute(row * 80, 0x20);
      s.setFieldAttribute(row * 80 + 10, 0x00);
      s.setFieldAttribute(row * 80 + 31, 0x20);
    }
  }

  it('does NOT warn about characters overlay mode drops on protected cells', () => {
    // Spec decision 5: x3270 is silent about them, and they are by design, not lost.
    const { session } = newSession();
    form(session);
    session.screen.cursor = 3 * 80 + 5;          // inside the protected label
    const r = applyPaste(session, 'ABCDEFG', X3270_PASTE_MODES);
    expect(r.warning, 'an overlaid character is not a lost one').toBeUndefined();
    // A-E on the label cells 5-9 and F on the attribute at 10 are overlaid; G types at 11.
    expect(r).toEqual({ typed: 1, dropped: 0 });
    expect(session.screen.cursor).toBe(3 * 80 + 12);
  });

  it('the same paste with both modes off is refused and warns SHORT', () => {
    const { session } = newSession();
    form(session);
    session.screen.cursor = 3 * 80 + 5;
    const r = applyPaste(session, 'ABCDEFG', OFF);
    expect(r.warning).toMatch(/^paste short: 0 of 7 characters/);
  });

  it('warns REMEDY-FIRST when overlay stops at the last row', () => {
    const { session } = newSession();
    session.screen.setFieldAttribute(23 * 80, 0x00);
    session.screen.cursor = 23 * 80 + 1;
    const r = applyPaste(session, 'X\nY', X3270_PASTE_MODES);
    expect(r.warning).toMatch(/^paste stopped: reached the last row/);
    // Counted in code points of the text: `X` and the `\n` were processed, `Y` was not.
    expect(r.warning).toContain('after 2 of 3 characters');
    expect(r.dropped).toBe(1);
  });

  it('counts OVERLAID characters as processed in the stop message', () => {
    // `X` is overlaid on the protected cell at (23,1): processed, not lost, so "after 1".
    const { session } = newSession();
    session.screen.setFieldAttribute(23 * 80, 0x20);
    session.screen.cursor = 23 * 80 + 1;
    const r = applyPaste(session, 'X\nY', X3270_PASTE_MODES);
    expect(r.typed).toBe(0);
    expect(r.warning).toBe('paste stopped: reached the last row after 2 of 3 characters');
  });

  it('counts the WHOLE text, control characters included, in "paste short: N of M"', () => {
    // `A\nB` into a protected field with both modes off: `A` is refused at once, so 0 of 3.
    const { session } = newSession();
    session.screen.setFieldAttribute(0, 0x20);
    session.screen.cursor = 1;
    const r = applyPaste(session, 'A\nB', OFF);
    expect(r.warning).toBe('paste short: 0 of 3 characters (field full or protected)');
  });

  it('says nothing when the only thing a last-row stop leaves behind is line ends', () => {
    const { session } = newSession();
    session.screen.setFieldAttribute(23 * 80, 0x00);
    session.screen.cursor = 23 * 80 + 1;
    const r = applyPaste(session, 'X\n\r\n', X3270_PASTE_MODES);
    expect(r).toEqual({ typed: 1, dropped: 0 });
  });

  it('under overlay a short paste is NOT blamed on protection, which overlay never refuses', () => {
    /*
      Overlay moves over protected cells and attributes (kybd.c:1219-1227); what can still refuse
      a character is insert mode with no room (or a numeric field under numericLock). A full
      field in insert mode: the first character overflows.
    */
    const { session } = newSession();
    session.screen.setFieldAttribute(0, 0x00);
    session.screen.setFieldAttribute(4, 0x20);
    for (const a of [1, 2, 3]) session.screen.setChar(a, 0xc1);
    session.screen.cursor = 1;
    session.keyboard.setInsertMode(true);
    const r = applyPaste(session, 'XY', X3270_PASTE_MODES);
    expect(r.warning).toBe('paste short: 0 of 2 characters (no room to insert, or a numeric field)');
  });

  it('wires is3270Mode() through: the margin applies only in 3270 mode, and margin:false disables it', () => {
    /*
      `newSession()` is not connected, so `is3270Mode()` is false and no margin applies: `\n`
      puts the cursor on (4,0), the attribute, and `C`, `D` are overlaid. A session whose
      `is3270Mode()` says true gets the margin: `CD` at (4,11). With `margin: false` it is
      column 0 again.
    */
    const plain = newSession().session;
    form(plain);
    plain.screen.cursor = 3 * 80 + 11;
    applyPaste(plain, 'AB\nCD', X3270_PASTE_MODES);
    expect(plain.screen.cursor).toBe(4 * 80 + 2);

    const in3270 = (): Session => {
      const base = newSession().session;
      const s = Object.create(base, { is3270Mode: { value: () => true } }) as Session;
      form(s);
      s.screen.cursor = 3 * 80 + 11;
      return s;
    };
    const s1 = in3270();
    const r1 = applyPaste(s1, 'AB\nCD', X3270_PASTE_MODES);
    expect(r1).toEqual({ typed: 4, dropped: 0 });
    expect(s1.screen.cursor).toBe(4 * 80 + 13);

    const s2 = in3270();
    applyPaste(s2, 'AB\nCD', X3270_PASTE_MODES, { margin: false });
    expect(s2.screen.cursor).toBe(4 * 80 + 2);
  });
});
