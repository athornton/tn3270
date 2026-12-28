import { describe, it, expect } from 'vitest';
import { resolveGeometry, type GeometrySetting } from '@tn3270/core';
import {
  applyMenuGeometry, callRenderer, type MenuGeometryDeps, type RendererCallDeps,
} from '../src/menuActions.js';

/** Let every pending `.catch` run. */
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('callRenderer', () => {
  const deps = (run: RendererCallDeps['run']) => {
    const warned: string[] = [];
    const reported: string[] = [];
    const ran: string[] = [];
    const d: RendererCallDeps = {
      run: (code) => { ran.push(code); return run(code); },
      warn: (m) => { warned.push(m); },
      report: (l) => { reported.push(l); },
      explain: (err) => (err instanceof Error ? err.message : String(err)),
    };
    return { d, warned, reported, ran };
  };

  it('runs the code and says nothing when the renderer answers', async () => {
    const r = deps(async () => false);
    callRenderer('copy', 'window.__tn3270Copy()', r.d);
    await settle();
    expect(r.ran).toEqual(['window.__tn3270Copy()']);
    expect(r.warned).toEqual([]);
    expect(r.reported).toEqual([]);
  });

  it('catches a rejection: the notice on the status line, the reason on stdout, no code logged', async () => {
    const r = deps(async () => { throw new Error('boom in renderer'); });
    callRenderer('select all', "window.__tn3270SelectionKey('all')", r.d);
    await settle();
    expect(r.warned).toEqual(['select all failed']);
    expect(r.reported).toEqual(['edit: select all failed: boom in renderer']);
    expect(r.reported.join('')).not.toContain('__tn3270');
  });

  it('catches a synchronous throw from run (a destroyed webContents) the same way', async () => {
    const r = deps(() => { throw new Error('Object has been destroyed'); });
    expect(() => { callRenderer('cut', 'x', r.d); }).not.toThrow();
    await settle();
    expect(r.warned).toEqual(['cut failed']);
    expect(r.reported).toEqual(['edit: cut failed: Object has been destroyed']);
  });

  it('leaves no unhandled rejection', async () => {
    const seen: unknown[] = [];
    const on = (e: unknown): void => { seen.push(e); };
    process.on('unhandledRejection', on);
    try {
      callRenderer('unselect', 'x', deps(async () => { throw new Error('no'); }).d);
      await new Promise((r) => setTimeout(r, 20));
    } finally {
      process.off('unhandledRejection', on);
    }
    expect(seen).toEqual([]);
  });
});

/**
 * THE ROUTING, 2026-12-28: a reset or mono NOTICE goes to `notice` (the status line), a REFUSAL to
 * `fail` (the full-screen message). Through `fail()` both went until today.
 */
describe('applyMenuGeometry', () => {
  const RESET_E = 'oversize is now None: model 3278-4 has no extended data stream; pick 3278-4-E for an oversize';
  const run = (current: GeometrySetting, choice: Parameters<typeof applyMenuGeometry>[1],
    modelNotice?: MenuGeometryDeps['modelNotice']) => {
    const notices: string[] = [];
    const fails: string[] = [];
    const set: GeometrySetting[] = [];
    applyMenuGeometry(current, choice, {
      setGeometry: (g) => { resolveGeometry(g, () => undefined); set.push(g); },
      notice: (m) => { notices.push(m); },
      fail: (m) => { fails.push(m); },
      explain: (err) => `explained: ${err instanceof Error ? err.message : String(err)}`,
      ...(modelNotice !== undefined ? { modelNotice } : {}),
    });
    return { notices, fails, set };
  };

  it('a reset is a notice, not a failure, and the model is applied with oversize None', () => {
    const r = run({ model: '3278-2-E', oversize: { kind: 'auto' } }, { model: '3278-4' });
    expect(r.notices).toEqual([RESET_E]);
    expect(r.fails).toEqual([]);
    expect(r.set).toEqual([{ model: '3278-4', oversize: { kind: 'none' } }]);
  });

  it('the mono notice is a notice, and one notice carries both, reset first', () => {
    const mono = (m: string) => `-model ${m} now means a mono 3278`;
    expect(run({ model: '3279-2-E', oversize: { kind: 'none' } }, { model: '3278-2' }, mono))
      .toEqual({ notices: ['-model 3278-2 now means a mono 3278'], fails: [], set: [{ model: '3278-2', oversize: { kind: 'none' } }] });
    const both = run({ model: '3279-2-E', oversize: { kind: 'auto' } }, { model: '3278-4' }, mono);
    expect(both.notices).toEqual([`${RESET_E} -- -model 3278-4 now means a mono 3278`]);
    expect(both.fails).toEqual([]);
  });

  it('a choice that fits says nothing anywhere', () => {
    const r = run({ model: '3279-2-E', oversize: { kind: 'auto' } }, { model: '3279-4-E' }, () => undefined);
    expect(r).toEqual({ notices: [], fails: [], set: [{ model: '3279-4-E', oversize: { kind: 'auto' } }] });
  });

  it('a refusal goes to fail, explained, and asks for no mono notice', () => {
    const asked: string[] = [];
    const notices: string[] = [];
    const fails: string[] = [];
    applyMenuGeometry({ model: '3279-2-E', oversize: { kind: 'none' } }, { model: '3278-2' }, {
      setGeometry: () => { throw new Error('disconnect first'); },
      notice: (m) => { notices.push(m); },
      fail: (m) => { fails.push(m); },
      explain: (err) => `explained: ${(err as Error).message}`,
      modelNotice: (m) => { asked.push(m); return 'mono'; },
    });
    expect(fails).toEqual(['explained: disconnect first']);
    expect(notices).toEqual([]);
    // `monoModelNotice` answers once per run: a refused pick must not spend it.
    expect(asked).toEqual([]);
  });

  it('an oversize below the model, chosen as an oversize, is a refusal', () => {
    const r = run({ model: '3279-5-E', oversize: { kind: 'none' } }, { oversize: { kind: 'fixed', rows: 30, cols: 100 } });
    expect(r.notices).toEqual([]);
    expect(r.fails).toHaveLength(1);
    expect(r.fails[0]).toMatch(/^explained: /);
  });
});
