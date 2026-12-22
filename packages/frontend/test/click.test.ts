import { describe, it, expect } from 'vitest';
import { Screen, Keyboard, KeyboardState, Oia, cp037, type Session } from '@tn3270/core';
import { newClickState, resolveClick, describeClick, type ClickSession } from '../src/click.js';

// A real `Session` structurally satisfies `ClickSession` -- Tasks 7, 8 and 10 pass one. This line
// has no runtime effect; its only job is to fail `tsc` if the two interfaces drift apart.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _sessionIsClickSession: ClickSession = {} as Session;

/** A 24x80 screen with "OPTION ===>" on row 0 and the cursor parked at 500. `mode.in3270` is
 * mutable so a test can flip 3270 mode between clicks without rebuilding the session. */
function stub(): ClickSession & { screen: Screen; mode: { in3270: boolean } } {
  const screen = new Screen({ rows: 24, cols: 80 });
  screen.setFieldAttribute(0, 0x00);
  [...cp037.encode('OPTION ===>')].forEach((b, i) => { screen.setChar(1 + i, b); });
  screen.cursor = 500;
  const keyboard = new Keyboard(screen, new Oia());
  const mode = { in3270: true };
  return { screen, keyboard, mode, is3270Mode: () => mode.in3270 };
}
const click = (row: number, col: number, clicks: 1 | 2 | 3) =>
  ({ kind: 'click' as const, row, col, clicks, gen: 1 });

describe('resolveClick', () => {
  it('click 1 moves the cursor in 3270 mode', () => {
    const s = stub();
    expect(resolveClick(s, newClickState(), click(1, 10, 1))).toEqual({ kind: 'moved', cursor: 90 });
    expect(s.screen.cursor).toBe(90);
  });
  it('click 1 is dropped outside 3270 mode, and the cursor stays', () => {
    const s = stub();
    s.mode.in3270 = false;
    expect(resolveClick(s, newClickState(), click(1, 10, 1))).toEqual({ kind: 'dropped', reason: 'not in 3270 mode' });
    expect(s.screen.cursor).toBe(500);
  });
  it('clicks 2 and 3 select in ANY mode, as x3270 tests IN_3270 only for click 1', () => {
    const s = stub();
    s.mode.in3270 = false;
    expect(resolveClick(s, newClickState(), click(0, 3, 2))).toEqual({ kind: 'selected', rect: { top: 0, left: 1, bottom: 0, right: 6 } });
    // Nothing was saved (no click 1 preceded it), so click 2 leaves the cursor exactly where it was.
    expect(s.screen.cursor).toBe(500);
    expect(resolveClick(s, newClickState(), click(0, 3, 3))).toEqual({ kind: 'selected', rect: { top: 0, left: 0, bottom: 0, right: 79 } });
  });
  it('click 2 puts back the cursor click 1 moved, then selects', () => {
    const s = stub();
    const st = newClickState();
    resolveClick(s, st, click(0, 3, 1));
    expect(s.screen.cursor).toBe(3);
    expect(resolveClick(s, st, click(0, 3, 2))).toEqual({ kind: 'selected', rect: { top: 0, left: 1, bottom: 0, right: 6 } });
    expect(s.screen.cursor).toBe(500);
  });
  it('click 3 directly after click 1 also restores the cursor', () => {
    const s = stub();
    const st = newClickState();
    resolveClick(s, st, click(0, 3, 1));
    expect(s.screen.cursor).toBe(3);
    resolveClick(s, st, click(0, 3, 3));
    expect(s.screen.cursor).toBe(500);
  });
  it('click 3 after click 2 does not restore a second time', () => {
    const s = stub();
    const st = newClickState();
    resolveClick(s, st, click(0, 3, 1));
    resolveClick(s, st, click(0, 3, 2));
    s.screen.cursor = 700;            // the operator typed or tabbed in between
    resolveClick(s, st, click(0, 3, 3));
    expect(s.screen.cursor).toBe(700);
  });
  it('click 1 outside 3270 mode does not leave an earlier saved cursor for click 2 to restore', () => {
    const s = stub();
    const st = newClickState();
    expect(resolveClick(s, st, click(0, 3, 1))).toEqual({ kind: 'moved', cursor: 3 });
    expect(s.screen.cursor).toBe(3);
    s.mode.in3270 = false;
    expect(resolveClick(s, st, click(0, 3, 1))).toEqual({ kind: 'dropped', reason: 'not in 3270 mode' });
    resolveClick(s, st, click(0, 3, 2));
    expect(s.screen.cursor).toBe(3);
  });
  it('an off-screen drop clears a pending restore, so a later click 3 does not revive it', () => {
    const s = stub();
    const st = newClickState();
    resolveClick(s, st, click(0, 3, 1));
    expect(s.screen.cursor).toBe(3);
    resolveClick(s, st, click(24, 0, 2));
    resolveClick(s, st, click(0, 3, 3));
    expect(s.screen.cursor).toBe(3);
  });
  it('moves while the keyboard is locked, as x3270\'s cursor_move does', () => {
    const screen = new Screen({ rows: 24, cols: 80 });
    const oia = new Oia();
    oia.inhibit(KeyboardState.AwaitingFirstWrite);
    const s: ClickSession = { screen, keyboard: new Keyboard(screen, oia), is3270Mode: () => true };
    expect(resolveClick(s, newClickState(), click(2, 0, 1))).toEqual({ kind: 'moved', cursor: 160 });
    expect(screen.cursor).toBe(160);
  });
  it.each([[24, 0], [0, 80], [-1, 0], [0, -1]])('drops a click at (%i, %i), outside the current screen', (row, col) => {
    const s = stub();
    expect(resolveClick(s, newClickState(), click(row, col, 1))).toEqual({ kind: 'dropped', reason: 'off the screen' });
    expect(resolveClick(s, newClickState(), click(row, col, 2))).toEqual({ kind: 'dropped', reason: 'off the screen' });
  });
});

describe('describeClick', () => {
  const size = { rows: 24, cols: 80 };
  it('formats a moved outcome', () => {
    expect(describeClick(click(2, 20, 1), { kind: 'moved', cursor: 180 }, size))
      .toBe('click 1 at (2,20): moved cursor=180');
  });
  it('formats a selected outcome', () => {
    expect(describeClick(click(3, 10, 2), { kind: 'selected', rect: { top: 3, left: 1, bottom: 3, right: 6 } }, size))
      .toBe('click 2 at (3,10): selected 3,1-3,6');
  });
  it('formats a dropped-off-the-screen outcome, with the screen size', () => {
    expect(describeClick(click(24, 0, 1), { kind: 'dropped', reason: 'off the screen' }, size))
      .toBe('click 1 at (24,0): dropped, off the screen (24x80)');
  });
  it('formats a dropped-not-in-3270-mode outcome, with no screen size', () => {
    expect(describeClick(click(1, 10, 1), { kind: 'dropped', reason: 'not in 3270 mode' }, size))
      .toBe('click 1 at (1,10): dropped, not in 3270 mode');
  });
});
