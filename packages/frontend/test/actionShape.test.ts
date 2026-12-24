import { describe, it, expect } from 'vitest';
import { checkMouseAction, checkRect } from '../src/actionShape.js';

// The one copy of these checks: `web/test/protocol.test.ts` asserts the same messages through
// `decodeClientMessage`, and the GUI's action listener drops on the same throws.
describe('checkMouseAction', () => {
  it('passes a well-formed click and selected, and any other kind untouched', () => {
    expect(() => { checkMouseAction({ kind: 'click', row: 0, col: 0, clicks: 3, gen: 0 } as never); }).not.toThrow();
    expect(() => { checkMouseAction({ kind: 'selected', rect: { top: 0, left: 1, bottom: 2, right: 3 } } as never); }).not.toThrow();
    expect(() => { checkMouseAction({ kind: 'enter' }); }).not.toThrow();
    expect(() => { checkMouseAction({ kind: 'copy' }); }).not.toThrow();
  });

  it.each([
    [{ row: 1.5, col: 0, clicks: 1, gen: 1 }, 'click row must be a non-negative integer'],
    [{ row: -1, col: 0, clicks: 1, gen: 1 }, 'click row must be a non-negative integer'],
    [{ col: 0, clicks: 1, gen: 1 }, 'click row must be a non-negative integer'],
    [{ row: 0, col: '3', clicks: 1, gen: 1 }, 'click col must be a non-negative integer'],
    [{ row: 0, col: 0, clicks: 4, gen: 1 }, 'click clicks must be 1, 2 or 3'],
    [{ row: 0, col: 0, clicks: 0, gen: 1 }, 'click clicks must be 1, 2 or 3'],
    [{ row: 0, col: 0, clicks: '2', gen: 1 }, 'click clicks must be 1, 2 or 3'],
    [{ row: 0, col: 0, clicks: 1 }, 'click gen must be a non-negative integer'],
    [{ row: 0, col: 0, clicks: 1, gen: 0.5 }, 'click gen must be a non-negative integer'],
  ])('refuses a malformed click %j', (fields, msg) => {
    expect(() => { checkMouseAction({ kind: 'click', ...fields }); }).toThrow(msg);
  });

  it('refuses selected without a rect, or with a bad field', () => {
    expect(() => { checkMouseAction({ kind: 'selected' }); }).toThrow('selected needs a rect object');
    expect(() => { checkMouseAction({ kind: 'selected', rect: null } as never); }).toThrow('selected needs a rect object');
    expect(() => { checkMouseAction({ kind: 'selected', rect: { top: 0, left: 0, bottom: 0, right: 4.5 } } as never); })
      .toThrow('selected rect right must be an integer');
    expect(() => { checkMouseAction({ kind: 'selected', rect: { top: '0', left: 0, bottom: 0, right: 0 } } as never); })
      .toThrow('selected rect top must be an integer');
  });
});

describe('checkMouseAction: lightpen', () => {
  it('passes a well-formed lightpen', () => {
    expect(() => { checkMouseAction({ kind: 'lightpen', row: 0, col: 79 } as never); }).not.toThrow();
  });
  it.each([
    [{ row: -1, col: 0 }, 'lightpen row must be a non-negative integer'],
    [{ row: 0.5, col: 0 }, 'lightpen row must be a non-negative integer'],
    [{ row: '1', col: 0 }, 'lightpen row must be a non-negative integer'],
    [{ col: 0 }, 'lightpen row must be a non-negative integer'],
    [{ row: 0, col: -1 }, 'lightpen col must be a non-negative integer'],
    [{ row: 0, col: 1.5 }, 'lightpen col must be a non-negative integer'],
    [{ row: 0, col: '3' }, 'lightpen col must be a non-negative integer'],
    [{ row: 0 }, 'lightpen col must be a non-negative integer'],
  ])('refuses a malformed lightpen %j', (fields, msg) => {
    expect(() => { checkMouseAction({ kind: 'lightpen', ...fields }); }).toThrow(msg);
  });
});

describe('checkMouseAction: insertSelection', () => {
  it('passes either margin', () => {
    for (const margin of [true, false]) {
      expect(() => { checkMouseAction({ kind: 'insertSelection', margin } as never); }).not.toThrow();
    }
  });
  it.each([[{}], [{ margin: 'false' }], [{ margin: 0 }], [{ margin: null }]])(
    'refuses a malformed insertSelection %j', (fields) => {
      expect(() => { checkMouseAction({ kind: 'insertSelection', ...fields }); })
        .toThrow('insertSelection margin must be a boolean');
    });
});

describe('checkRect', () => {
  it('returns a fresh object with only the four fields', () => {
    const rect = { top: 1, left: 2, bottom: 3, right: 4, extra: 'x' };
    const out = checkRect(rect, 'copy');
    expect(out).toEqual({ top: 1, left: 2, bottom: 3, right: 4 });
    expect(out).not.toBe(rect);
  });
  it('names the kind it was given', () => {
    expect(() => checkRect(undefined, 'copy')).toThrow('copy needs a rect object');
    expect(() => checkRect({ top: 0, left: 0, bottom: NaN, right: 0 }, 'selection')).toThrow('selection rect bottom must be an integer');
  });
});
