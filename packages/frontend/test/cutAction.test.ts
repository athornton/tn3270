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

  describe('the screen check (15d piece C2 review)', () => {
    /** A `copyNow` that answers `now` and records the rect it was asked about. */
    const copier = (now: string): { copyNow: (r: typeof RECT) => string; asked: unknown[] } => {
      const asked: unknown[] = [];
      return { copyNow: (r) => { asked.push(r); return now; }, asked };
    };

    it('blanks when a copy of the rect now is exactly the text copied', () => {
      const { session, rects } = stub({ kind: 'cut', blanked: 4 });
      const { copyNow, asked } = copier('AB\nCD');
      expect(applyCut(session, RECT, { text: 'AB\nCD', copyNow })).toEqual({});
      expect(asked).toEqual([RECT]);
      expect(rects).toEqual([RECT]);
    });

    it('matches an empty copy too: a blank or hidden selection can still be Cut', () => {
      const { session, rects } = stub({ kind: 'cut', blanked: 4 });
      expect(applyCut(session, RECT, { text: '', copyNow: copier('').copyNow })).toEqual({});
      expect(rects).toEqual([RECT]);
    });

    it.each([
      ['a different screen', 'AB\nCD', 'AB\nCX'],
      ['text the copy did not have', 'AB', 'AB\nCD'],
      ['an empty copy over a screen that now has text', '', 'X'],
    ])('refuses WITHOUT asking Session.cut when the screen changed: %s', (_what, copied, now) => {
      const { session, rects } = stub({ kind: 'cut', blanked: 4 });
      expect(applyCut(session, RECT, { text: copied, copyNow: copier(now).copyNow }))
        .toEqual({ warning: 'copied, not cut: screen changed' });
      expect(rects, 'nothing may be blanked').toEqual([]);
    });

    it('refuses a check that was not told what was copied', () => {
      const { session, rects } = stub({ kind: 'cut', blanked: 4 });
      expect(applyCut(session, RECT, { text: undefined, copyNow: copier('').copyNow }))
        .toEqual({ warning: 'copied, not cut: screen changed' });
      expect(rects).toEqual([]);
    });

    it('a matching cut still reports the session\'s own refusal', () => {
      const { session } = stub({ kind: 'refused', reason: 'keyboard locked' });
      expect(applyCut(session, RECT, { text: 'T', copyNow: copier('T').copyNow }))
        .toEqual({ warning: 'copied, not cut: keyboard locked' });
    });
  });
});
