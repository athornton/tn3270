import { describe, it, expect } from 'vitest';
import type { Session } from '@tn3270/core';
import { applyCut } from '../src/cutAction.js';

type CutOutcome = ReturnType<Session['cut']>;

/** A stub with only `cut`, recording what it was asked to blank. */
function stub(outcome: CutOutcome): { session: Pick<Session, 'cut'>; rects: unknown[] } {
  const rects: unknown[] = [];
  return { session: { cut: (rect) => { rects.push(rect); return outcome; } }, rects };
}

const RECT = { top: 1, left: 2, bottom: 3, right: 4 };

describe('applyCut (15d piece C2)', () => {
  it('passes the rect to Session.cut and warns about nothing when it blanked', () => {
    const { session, rects } = stub({ kind: 'cut', blanked: 12 });
    const r = applyCut(session, RECT);
    expect(r).toEqual({});
    expect('warning' in r, 'a cut that blanked must carry no warning key at all').toBe(false);
    expect(rects).toEqual([RECT]);
  });

  it('does not warn when the cut blanked nothing: that is not a refusal', () => {
    // `blanked: 0` is an all-protected rect: `Session.cut` accepted it and found nothing to blank.
    expect(applyCut(stub({ kind: 'cut', blanked: 0 }).session, RECT)).toEqual({});
  });

  it.each([
    ['keyboard locked', 'copied, not cut: keyboard locked'],
    ['not connected', 'copied, not cut: not connected'],
  ] as const)('warns, exactly, when the cut was refused: %s', (reason, warning) => {
    const { session, rects } = stub({ kind: 'refused', reason });
    expect(applyCut(session, RECT)).toEqual({ warning });
    expect(rects).toEqual([RECT]);
  });
});
