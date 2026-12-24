import { describe, it, expect } from 'vitest';
import type { LightpenOutcome } from '@tn3270/core';
import { resolveLightpen, describeLightpen, type LightpenResult } from '../src/lightpen.js';

function stub(rows: number, cols: number, outcome: LightpenOutcome) {
  const calls: number[] = [];
  const session = {
    screen: { rows, cols },
    lightpenSelect(addr: number): LightpenOutcome { calls.push(addr); return outcome; },
  };
  return { session, calls };
}

describe('resolveLightpen', () => {
  it('selects row * cols + col and returns the session outcome', () => {
    const outcome: LightpenOutcome = { kind: 'toggled', designator: '>' };
    const { session, calls } = stub(24, 80, outcome);
    expect(resolveLightpen(session, { row: 2, col: 1 })).toBe(outcome);
    expect(calls).toEqual([161]);
  });

  it.each([
    [43, 80, 42, 79, 42 * 80 + 79],
    [27, 132, 3, 5, 3 * 132 + 5],
  ])('uses the column count on a %ix%i screen', (rows, cols, row, col, addr) => {
    const { session, calls } = stub(rows, cols, { kind: 'sent', aid: 'select' });
    resolveLightpen(session, { row, col });
    expect(calls).toEqual([addr]);
  });

  it.each([
    [24, 0], [0, 80], [-1, 0], [0, -1],
  ])('drops (%i,%i) on 24x80 without calling the session', (row, col) => {
    const { session, calls } = stub(24, 80, { kind: 'sent', aid: 'select' });
    expect(resolveLightpen(session, { row, col }))
      .toEqual({ kind: 'dropped', reason: 'off the screen' });
    expect(calls).toEqual([]);
  });

  it('drops a cell a larger frame had, against the CURRENT screen', () => {
    const { session, calls } = stub(24, 80, { kind: 'sent', aid: 'select' });
    expect(resolveLightpen(session, { row: 30, col: 100 }).kind).toBe('dropped');
    expect(calls).toEqual([]);
  });
});

describe('describeLightpen', () => {
  const at = { row: 2, col: 1 };
  const size = { rows: 24, cols: 80 };
  it.each<[LightpenResult, string]>([
    [{ kind: 'sent', aid: 'select' }, 'lightpen at (2,1): sent select'],
    [{ kind: 'sent', aid: 'enter' }, 'lightpen at (2,1): sent enter'],
    [{ kind: 'toggled', designator: '>' }, 'lightpen at (2,1): toggled to >'],
    [{ kind: 'toggled', designator: '?' }, 'lightpen at (2,1): toggled to ?'],
    [{ kind: 'bell', reason: 'not selectable' }, 'lightpen at (2,1): bell, not selectable'],
    [{ kind: 'bell', reason: 'bad designator' }, 'lightpen at (2,1): bell, bad designator'],
    [{ kind: 'refused', reason: 'not connected' }, 'lightpen at (2,1): refused, not connected'],
    [{ kind: 'refused', reason: 'not in 3270 mode' },
      'lightpen at (2,1): refused, not in 3270 mode'],
    [{ kind: 'refused', reason: 'keyboard locked' }, 'lightpen at (2,1): refused, keyboard locked'],
    [{ kind: 'dropped', reason: 'off the screen' },
      'lightpen at (2,1): dropped, off the screen (24x80)'],
  ])('words %j', (outcome, line) => {
    expect(describeLightpen(at, outcome, size)).toBe(line);
  });
});
