import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Session, KeyboardState } from '@tn3270/core';
import type { Action, PasteModes } from '@tn3270/frontend';

/*
  A SPY THAT CALLS THROUGH: the real `applyPaste` runs against a real `Session`, so its warnings
  are its own, and the spy records exactly what text, modes and options reached it.
*/
const applyPasteSpy = vi.hoisted(() => ({ fn: undefined as unknown as ReturnType<typeof vi.fn> }));
vi.mock('@tn3270/frontend', async (importOriginal) => {
  const real = await importOriginal<typeof import('@tn3270/frontend')>();
  applyPasteSpy.fn = vi.fn(real.applyPaste);
  return { ...real, applyPaste: applyPasteSpy.fn };
});

const { handleInsertSelection, pasteFrom } = await import('../src/insertSelection.js');
type Deps = Parameters<typeof handleInsertSelection>[1];

const WITH: Action = { kind: 'insertSelection', margin: true };
const WITHOUT: Action = { kind: 'insertSelection', margin: false };
const MODES: PasteModes = { overlay: true, margined: false };

function deps(platform: NodeJS.Platform, over: { clip?: () => Promise<string>; primary?: () => Promise<string> } = {}) {
  const calls: string[] = [];
  const session = new Session({ connect: () => { throw new Error('this test never connects'); } });
  const d: Deps = {
    platform,
    session,
    modes: () => MODES,
    clipboard: {
      readText: over.clip ?? (() => { calls.push('read clipboard'); return Promise.resolve('CLIP'); }),
      selection: {
        readText: over.primary ?? (() => { calls.push('read primary'); return Promise.resolve('PRIM'); }),
      },
    },
    warn: (m) => { calls.push(`warn ${m}`); },
    send: () => { calls.push('send'); },
    report: (l) => { calls.push(`report ${l}`); },
  };
  return { d, calls, session };
}

beforeEach(() => { applyPasteSpy.fn.mockClear(); });

describe('handleInsertSelection', () => {
  it('Linux pastes PRIMARY, never the clipboard', async () => {
    const { d, calls, session } = deps('linux');
    await handleInsertSelection(WITH, d);
    expect(calls).toEqual(['read primary', 'send']);
    expect(applyPasteSpy.fn).toHaveBeenCalledTimes(1);
    expect(applyPasteSpy.fn).toHaveBeenCalledWith(session, 'PRIM', MODES, { margin: true });
  });

  for (const platform of ['darwin', 'win32'] as const) {
    it(`${platform} pastes the clipboard (it has no PRIMARY)`, async () => {
      const { d, calls } = deps(platform);
      await handleInsertSelection(WITH, d);
      expect(calls).toEqual(['read clipboard', 'send']);
      expect(applyPasteSpy.fn.mock.calls[0]?.[1]).toBe('CLIP');
    });
  }

  it('the pasted text reaches the real screen', async () => {
    const { d, session } = deps('linux');
    const before = session.screen.cursor;
    await handleInsertSelection(WITH, d);
    expect(session.screen.cursor).toBe(before + 'PRIM'.length);
  });

  it('margin false reaches applyPaste', async () => {
    const { d } = deps('linux');
    await handleInsertSelection(WITHOUT, d);
    expect(applyPasteSpy.fn.mock.calls[0]?.[3]).toEqual({ margin: false });
  });

  it('a rejecting read is reported, not thrown, and nothing is sent', async () => {
    const { d, calls } = deps('linux', { primary: () => Promise.reject(new Error('no owner')) });
    await expect(handleInsertSelection(WITH, d)).resolves.toBeUndefined();
    expect(calls).toEqual(['report paste failed: Error: no owner']);
    expect(applyPasteSpy.fn).not.toHaveBeenCalled();
  });

  it('an empty selection does nothing at all', async () => {
    const { d, calls } = deps('linux', { primary: () => Promise.resolve('') });
    await handleInsertSelection(WITH, d);
    expect(calls).toEqual([]);
    expect(applyPasteSpy.fn).not.toHaveBeenCalled();
  });

  it("applyPaste's warning is shown and the repaint still runs", async () => {
    const { d, calls, session } = deps('linux');
    session.keyboard.oia.inhibit(KeyboardState.SystemWait);
    await handleInsertSelection(WITH, d);
    expect(calls).toEqual(['read primary', 'warn paste stopped: keyboard locked after 0 of 4 characters', 'send']);
  });

  it('a malformed margin is reported and dropped: nothing read, nothing thrown', async () => {
    for (const bad of [{ kind: 'insertSelection' }, { kind: 'insertSelection', margin: 'yes' }]) {
      const { d, calls } = deps('linux');
      let p: Promise<void> | null = null;
      expect(() => { p = handleInsertSelection(bad, d); }).not.toThrow();
      await p;
      expect(calls).toEqual(['report action dropped: insertSelection: insertSelection margin must be a boolean']);
    }
    expect(applyPasteSpy.fn).not.toHaveBeenCalled();
  });

  it('any other kind is not its business', () => {
    const { d, calls } = deps('linux');
    expect(handleInsertSelection({ kind: 'paste' }, d)).toBeNull();
    expect(handleInsertSelection({ kind: 'click' }, d)).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe('pasteFrom (shared with Edit -> Paste)', () => {
  it('omits the margin option when given none, and reads the modes after the read', async () => {
    const { d, session } = deps('linux');
    let modes: PasteModes = { overlay: false, margined: false };
    const read = (): Promise<string> => { modes = MODES; return Promise.resolve('AB'); };
    await pasteFrom(read, { ...d, modes: () => modes });
    expect(applyPasteSpy.fn).toHaveBeenCalledWith(session, 'AB', MODES, {});
  });

  it('a throw after the read (a destroyed window in send) is reported, never a rejection', async () => {
    const { d, calls } = deps('linux');
    const failing = { ...d, send: () => { throw new Error('Object has been destroyed'); } };
    await expect(pasteFrom(() => Promise.resolve('AB'), failing)).resolves.toBeUndefined();
    expect(calls).toEqual(['report paste failed: Error: Object has been destroyed']);
  });
});
