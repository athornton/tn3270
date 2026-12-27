import { describe, it, expect } from 'vitest';
import { Session } from '@tn3270/core';
import { applyAction, type Action } from '@tn3270/frontend';
import { applyGuarded, isActionShaped } from '../src/actionFunnel.js';

describe('the action funnel', () => {
  it('applies a good action and reports nothing', () => {
    const seen: unknown[] = []; const lines: string[] = [];
    expect(applyGuarded((a) => { seen.push(a); }, { kind: 'enter' }, (l) => lines.push(l))).toBe(true);
    expect(seen).toEqual([{ kind: 'enter' }]);
    expect(lines).toEqual([]);
  });
  it('a throw is REPORTED BY KIND AND DROPPED, not propagated (it froze the main process)', () => {
    const lines: string[] = [];
    const ok = applyGuarded(() => { throw new Error('applyAction does not handle paste: x'); },
      { kind: 'paste' }, (l) => lines.push(l));
    expect(ok).toBe(false);
    expect(lines).toEqual(['action dropped: paste: applyAction does not handle paste: x']);
  });
  it('would drop insertSelection with a report if its arm were ever bypassed (15d piece C1)', () => {
    // `main.ts`'s listener now resolves the kind in its own arm (`handleInsertSelection`, pinned in
    // insertSelection.test.ts), so in the app it never reaches this guard. This pins the backstop:
    // the REAL `applyAction` still throws on it, and the guard must catch that or main freezes.
    const session = new Session({ connect: () => { throw new Error('this test never connects'); } });
    const lines: string[] = [];
    const action: Action = { kind: 'insertSelection', margin: true };
    expect(applyGuarded((a) => { applyAction(session, a); }, action, (l) => lines.push(l))).toBe(false);
    expect(lines).toEqual([
      'action dropped: insertSelection: applyAction does not handle insertSelection: '
        + 'the front end owns its own clipboard',
    ]);
  });
  it('drops cut with a report while main has no cut arm (15d piece C2)', () => {
    // Until the GUI task gives `cut` its arm, a `cut` reaching main's listener falls through to
    // this guard, and the REAL `applyAction` throws on it. Reported and dropped, not frozen.
    const session = new Session({ connect: () => { throw new Error('this test never connects'); } });
    const lines: string[] = [];
    const action: Action = { kind: 'cut', rect: { top: 0, left: 0, bottom: 0, right: 3 } };
    expect(applyGuarded((a) => { applyAction(session, a); }, action, (l) => lines.push(l))).toBe(false);
    expect(lines).toEqual([
      'action dropped: cut: applyAction does not handle cut: the front end reports the refusal',
    ]);
  });
  it('a non-Error throw is reported too', () => {
    const lines: string[] = [];
    applyGuarded(() => { throw 'boom'; }, { kind: 'attn' }, (l) => lines.push(l));
    expect(lines).toEqual(['action dropped: attn: boom']);
  });
  it('shape: an object with a string kind, and nothing else', () => {
    expect(isActionShaped({ kind: 'enter' })).toBe(true);
    for (const bad of [undefined, null, 'enter', 3, {}, { kind: 7 }, { kind: '' }, []]) {
      expect(isActionShaped(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});
