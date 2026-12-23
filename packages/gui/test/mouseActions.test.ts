import { describe, it, expect } from 'vitest';
import { Screen, Keyboard, Oia, cp037 } from '@tn3270/core';
import { DEFAULT_CHAR_CLASS, newClickState, parseCharClass, type ClickSession } from '@tn3270/frontend';
import { handleMouseAction, type MouseDeps } from '../src/mouseActions.js';

/** 24x80, "OPTION ===>" at 1..11 on row 0, the cursor at 500, 3270 mode switchable. */
function stub(): ClickSession & { screen: Screen; mode: { in3270: boolean } } {
  const screen = new Screen({ rows: 24, cols: 80 });
  screen.setFieldAttribute(0, 0x00);
  [...cp037.encode('OPTION ===>')].forEach((b, i) => { screen.setChar(1 + i, b); });
  screen.cursor = 500;
  const keyboard = new Keyboard(screen, new Oia());
  const mode = { in3270: true };
  return { screen, keyboard, mode, is3270Mode: () => mode.in3270 };
}

/** Deps that record every call, IN ORDER, in one list: the order is half of what is asserted. */
function deps(over: Partial<MouseDeps> = {}): MouseDeps & { calls: string[]; session: ReturnType<typeof stub> } {
  const calls: string[] = [];
  const session = stub();
  return {
    session,
    clickState: newClickState(),
    charClasses: DEFAULT_CHAR_CLASS,
    send: () => { calls.push('send'); },
    select: (r, gen) => { calls.push(`select ${r.top},${r.left}-${r.bottom},${r.right} gen=${gen}`); },
    primary: (t) => { calls.push(`primary ${JSON.stringify(t)}`); },
    report: (l) => { calls.push(`log ${l}`); },
    calls,
    ...over,
  } as MouseDeps & { calls: string[]; session: ReturnType<typeof stub> };
}

const click = (row: number, col: number, clicks: 1 | 2 | 3, gen = 7) => ({ kind: 'click', row, col, clicks, gen });

describe('handleMouseAction', () => {
  it('leaves every other kind to main', () => {
    const d = deps();
    expect(handleMouseAction({ kind: 'enter' }, d)).toBe(false);
    expect(handleMouseAction({ kind: 'copy' }, d)).toBe(false);
    expect(d.calls).toEqual([]);
  });

  it('click 1 moves the cursor, logs, and repaints, with no select', () => {
    const d = deps();
    expect(handleMouseAction(click(2, 20, 1), d)).toBe(true);
    expect(d.session.screen.cursor).toBe(180);
    expect(d.calls).toEqual(['log click 1 at (2,20): moved cursor=180', 'send']);
  });

  it('a double-click REPAINTS FIRST, THEN answers select with the click\'s gen (onFrame clears the selection)', () => {
    const d = deps();
    handleMouseAction(click(0, 3, 2, 41), d);
    expect(d.calls).toEqual(['log click 2 at (0,3): selected 0,1-0,6', 'send', 'select 0,1-0,6 gen=41']);
  });

  it('a triple-click selects the line, in the same order', () => {
    const d = deps();
    handleMouseAction(click(5, 9, 3, 2), d);
    expect(d.calls).toEqual(['log click 3 at (5,9): selected 5,0-5,79', 'send', 'select 5,0-5,79 gen=2']);
  });

  it('a dropped click only logs: off the screen, or click 1 outside 3270 mode', () => {
    const d = deps();
    handleMouseAction(click(24, 0, 1), d);
    d.session.mode.in3270 = false;
    handleMouseAction(click(1, 1, 1), d);
    expect(d.calls).toEqual([
      'log click 1 at (24,0): dropped, off the screen (24x80)',
      'log click 1 at (1,1): dropped, not in 3270 mode',
    ]);
    expect(d.session.screen.cursor).toBe(500);
  });

  it('words an off-screen drop with the CURRENT screen size, not a 24x80 assumption', () => {
    const session = stub();
    const big = new Screen({ rows: 32, cols: 80 });
    const d = deps({ session: { ...session, screen: big, keyboard: new Keyboard(big, new Oia()) } });
    handleMouseAction(click(32, 0, 1), d);
    expect(d.calls).toEqual(['log click 1 at (32,0): dropped, off the screen (32x80)']);
  });

  it('uses the charClasses it is given (-cc)', () => {
    // `===>` at 8..11: by default `===` is a word and `>` is not; `-cc 61-62:48` joins them.
    const plain = deps();
    handleMouseAction(click(0, 9, 2), plain);
    expect(plain.calls[0]).toBe('log click 2 at (0,9): selected 0,8-0,10');
    const d = deps({ charClasses: parseCharClass('61-62:48') });
    handleMouseAction(click(0, 9, 2), d);
    expect(d.calls[0]).toBe('log click 2 at (0,9): selected 0,8-0,11');
  });

  it('keeps ONE ClickState across clicks: click 2 puts back the cursor click 1 moved', () => {
    const d = deps();
    handleMouseAction(click(0, 3, 1), d);
    expect(d.session.screen.cursor).toBe(3);
    handleMouseAction(click(0, 3, 2), d);
    expect(d.session.screen.cursor).toBe(500);
  });

  it.each([
    [{ row: 1.5, col: 0, clicks: 1, gen: 1 }, 'click row must be a non-negative integer'],
    [{ row: 0, col: '3', clicks: 1, gen: 1 }, 'click col must be a non-negative integer'],
    [{ row: 0, col: 0, clicks: 4, gen: 1 }, 'click clicks must be 1, 2 or 3'],
    [{ row: 0, col: 0, clicks: 1 }, 'click gen must be a non-negative integer'],
  ])('DROPS a malformed click %j with a line, and never throws or touches the session', (fields, msg) => {
    const d = deps();
    expect(handleMouseAction({ kind: 'click', ...fields }, d)).toBe(true);
    expect(d.calls).toEqual([`log action dropped: click: ${msg}`]);
    expect(d.session.screen.cursor).toBe(500);
  });

  it('selected writes PRIMARY with the rect\'s text and logs only the length', () => {
    const d = deps();
    handleMouseAction({ kind: 'selected', rect: { top: 0, left: 1, bottom: 0, right: 6 } } as never, d);
    expect(d.calls).toEqual(['primary "OPTION"', 'log primary: 6 chars']);
  });

  it('selected over blanks leaves PRIMARY alone and logs 0', () => {
    const d = deps();
    handleMouseAction({ kind: 'selected', rect: { top: 3, left: 0, bottom: 3, right: 0 } } as never, d);
    expect(d.calls).toEqual(['log primary: 0 chars']);
  });

  it('PRIMARY NEVER CARRIES HIDDEN TEXT: a whole row over a password field writes nothing', () => {
    const d = deps();
    // 0x0C: a non-display (hidden) field attribute at 0, "SECRET" typed into it from 1.
    d.session.screen.setFieldAttribute(0, 0x0c);
    [...cp037.encode('SECRET')].forEach((b, i) => { d.session.screen.setChar(1 + i, b); });
    handleMouseAction({ kind: 'selected', rect: { top: 0, left: 0, bottom: 0, right: 79 } } as never, d);
    expect(d.calls).toEqual(['log primary: 0 chars']);
  });

  it('selected with no PRIMARY (not Linux) is ignored silently', () => {
    const d = deps({ primary: undefined });
    expect(handleMouseAction({ kind: 'selected', rect: { top: 0, left: 1, bottom: 0, right: 6 } } as never, d)).toBe(true);
    expect(d.calls).toEqual([]);
  });

  it('DROPS a selected with a malformed rect', () => {
    const d = deps();
    handleMouseAction({ kind: 'selected', rect: { top: 0, left: 0, bottom: 0, right: 4.5 } } as never, d);
    handleMouseAction({ kind: 'selected' }, d);
    expect(d.calls).toEqual([
      'log action dropped: selected: selected rect right must be an integer',
      'log action dropped: selected: selected needs a rect object',
    ]);
  });
});
