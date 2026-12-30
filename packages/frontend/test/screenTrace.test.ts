import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Screen, Session, execute, parseRecord, SnaCmd, type ScreenSnapshot } from '@tn3270/core';
import { ScreenTraceWriter, type TraceSink, type ScreenLostSource } from '../src/screenTrace.js';
import { screenToText, HTML_FOOT } from '../src/printScreen.js';

function snapOf(...records: number[][]): ScreenSnapshot {
  const screen = new Screen();
  for (const r of records) execute(screen, parseRecord(Uint8Array.from(r)));
  return screen.snapshot();
}
/** Like `snapOf`, but at a non-default size, for the separator-width test. */
function wideSnapOf(rows: number, cols: number, ...records: number[][]): ScreenSnapshot {
  const screen = new Screen({ rows, cols });
  for (const r of records) execute(screen, parseRecord(Uint8Array.from(r)));
  return screen.snapshot();
}
const WCC = 0xc3;

/** A sink that keeps what it was given; `failAt` makes the Nth write throw. */
function memorySink(failAt?: number): { sink: TraceSink; text: () => string; closed: () => number } {
  const parts: string[] = [];
  let closed = 0;
  const sink: TraceSink = {
    write: (s) => { if (failAt !== undefined && parts.length + 1 === failAt) throw new Error('disk full'); parts.push(s); },
    close: async () => { closed++; },
  };
  return { sink, text: () => parts.join(''), closed: () => closed };
}

/** A source driven by hand: `lose(snap)` is a screenLost; `current` is what stop() reads. */
function handSource(
  current: ScreenSnapshot,
  hasData = true,
): { source: ScreenLostSource; lose: (s: ScreenSnapshot) => void; listeners: () => number } {
  const fns = new Set<(s: ScreenSnapshot) => void>();
  const source: ScreenLostSource = {
    onScreenLost: (fn) => { fns.add(fn); return () => { fns.delete(fn); }; },
    screen: { snapshot: () => current, hasData: () => hasData },
  };
  return { source, lose: (s: ScreenSnapshot) => { for (const f of [...fns]) f(s); }, listeners: () => fns.size };
}

// Two snapshots, EW with 'A' then EW with 'B' (Task 3's own style).
const s1 = snapOf([SnaCmd.EW, WCC, 0xc1]);
const s2 = snapOf([SnaCmd.EW, WCC, 0xc2]);

describe('ScreenTraceWriter, text', () => {
  it('two losses then stop: separators between, closed once, no listener leak', async () => {
    const { sink, text, closed } = memorySink();
    const { source, lose, listeners } = handSource(s2);
    const w = new ScreenTraceWriter(source, { format: 'text', sink, separator: 'rule' });
    lose(s1);
    lose(s2);
    await w.stop();
    const rule = `${'='.repeat(s1.cols)}\n`;
    expect(text()).toBe(screenToText(s1) + rule + screenToText(s2) + rule + screenToText(s2));
    expect(closed()).toBe(1);
    expect(listeners()).toBe(0);
    expect(w.count).toBe(3);
  });

  it('stop() with an empty screen writes no final screen', async () => {
    const { sink, text } = memorySink();
    const { source, lose } = handSource(s2, false);
    const w = new ScreenTraceWriter(source, { format: 'text', sink, separator: 'rule' });
    lose(s1);
    await w.stop();
    expect(text()).toBe(screenToText(s1));
    expect(w.count).toBe(1);
  });

  it('formfeed separator', async () => {
    const { sink, text } = memorySink();
    const { source, lose } = handSource(s2, false);
    const w = new ScreenTraceWriter(source, { format: 'text', sink, separator: 'formfeed' });
    lose(s1);
    lose(s2);
    await w.stop();
    expect(text()).toBe(screenToText(s1) + '\f' + screenToText(s2));
  });

  it('a rule separator is as wide as the (non-80-column) screen', async () => {
    const wide1 = wideSnapOf(27, 132, [SnaCmd.EW, WCC, 0xc1]);
    const wide2 = wideSnapOf(27, 132, [SnaCmd.EW, WCC, 0xc2]);
    const { sink, text } = memorySink();
    const { source, lose } = handSource(wide2, false);
    const w = new ScreenTraceWriter(source, { format: 'text', sink, separator: 'rule' });
    lose(wide1);
    lose(wide2);
    await w.stop();
    expect(text()).toBe(screenToText(wide1) + `${'='.repeat(132)}\n` + screenToText(wide2));
  });

  it('stop() without awaiting still writes the final screen and closes, synchronously', () => {
    const { sink, text, closed } = memorySink();
    const { source } = handSource(s1);
    const w = new ScreenTraceWriter(source, { format: 'text', sink, separator: 'rule' });
    void w.stop();
    expect(text()).toBe(screenToText(s1));
    expect(closed()).toBe(1);
  });
});

describe('ScreenTraceWriter, html', () => {
  it('one document: DOCTYPE once, three <pre> blocks', async () => {
    const { sink, text } = memorySink();
    const { source, lose } = handSource(s2);
    const w = new ScreenTraceWriter(source, { format: 'html', sink, separator: 'rule' });
    lose(s1);
    lose(s2);
    await w.stop();
    const out = text();
    expect(out.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(out.endsWith('</html>\n')).toBe(true);
    expect(out.match(/<pre>/g)?.length).toBe(3);
    expect(out.match(/<!DOCTYPE/g)?.length).toBe(1);
  });

  it('stop() without awaiting still writes the final screen and the footer, synchronously', () => {
    const { sink, text, closed } = memorySink();
    const { source } = handSource(s1);
    const w = new ScreenTraceWriter(source, { format: 'html', sink, separator: 'rule' });
    void w.stop();
    const out = text();
    expect(out.match(/<pre>/g)?.length).toBe(1);
    expect(out.endsWith(HTML_FOOT)).toBe(true);
    expect(closed()).toBe(1);
  });
});

describe('ScreenTraceWriter, errors', () => {
  it('a write that throws stops listening and reports once; stop() still closes once', async () => {
    const { sink, closed } = memorySink(2); // the 2nd write (the separator before s2's rendering) fails
    const { source, lose, listeners } = handSource(s2);
    const errors: string[] = [];
    const w = new ScreenTraceWriter(source, {
      format: 'text', sink, separator: 'rule', onError: (reason) => { errors.push(reason); },
    });
    lose(s1);
    lose(s2); // triggers the failing write
    expect(errors).toEqual(['disk full']);
    expect(w.error).toBe('disk full');
    expect(listeners()).toBe(0);
    const before = w.count;
    lose(s1); // a later loss writes nothing
    expect(w.count).toBe(before);
    expect(errors).toEqual(['disk full']); // reported once
    await w.stop();
    expect(closed()).toBe(1);
  });

  it('stop() twice: closes once, records once', async () => {
    const { sink, closed, text } = memorySink();
    const { source } = handSource(s2);
    const w = new ScreenTraceWriter(source, { format: 'text', sink, separator: 'rule' });
    await w.stop();
    const once = text();
    await w.stop();
    expect(text()).toBe(once);
    expect(closed()).toBe(1);
  });

  it('html: a write that throws never writes the footer; a later stop() does not call onError again', async () => {
    // A one-shot failure, unlike `memorySink`: call #2 (s1's content) throws and is not kept, but
    // every OTHER call -- including a later attempt at the footer, if the writer wrongly tried one
    // -- succeeds and IS kept. `memorySink`'s own "throw if this would be the Nth push" rule would
    // throw on every call after the first failure (the array never grows past call #1), which
    // would hide a writer that keeps trying to write after it failed.
    let calls = 0;
    const parts: string[] = [];
    let closed = 0;
    const sink: TraceSink = {
      write: (s) => { calls++; if (calls === 2) throw new Error('disk full'); parts.push(s); },
      close: async () => { closed++; },
    };
    const { source, lose } = handSource(s2);
    const errors: string[] = [];
    const w = new ScreenTraceWriter(source, {
      format: 'html', sink, separator: 'rule', onError: (reason) => { errors.push(reason); },
    });
    lose(s1); // triggers the failing write (call #2)
    expect(errors).toEqual(['disk full']);
    lose(s2); // a later loss writes nothing (no call #3 here)
    await w.stop(); // if the footer were written despite the failure, that would be call #3
    const text = parts.join('');
    expect(text).not.toContain('</html>');
    expect(text).not.toContain('<pre>'); // the failing write's content never landed either
    await w.stop(); // idempotent
    expect(errors).toEqual(['disk full']); // never called a second time
    expect(closed).toBe(1);
  });

  it('close() rejecting is reported through onError once and sets .error', async () => {
    const sink: TraceSink = { write: () => {}, close: async () => { throw new Error('exit 1'); } };
    const { source } = handSource(s1, false);
    const errors: string[] = [];
    const w = new ScreenTraceWriter(source, {
      format: 'text', sink, separator: 'rule', onError: (reason) => { errors.push(reason); },
    });
    await w.stop();
    expect(errors).toEqual(['exit 1']);
    expect(w.error).toBe('exit 1');
  });

  it('close() rejecting after an earlier write failure keeps the first reason and does not call onError again', async () => {
    const sink: TraceSink = {
      write: () => { throw new Error('disk full'); },
      close: async () => { throw new Error('exit 1'); },
    };
    const { source, lose } = handSource(s1, false);
    const errors: string[] = [];
    const w = new ScreenTraceWriter(source, {
      format: 'text', sink, separator: 'rule', onError: (reason) => { errors.push(reason); },
    });
    lose(s1);
    expect(errors).toEqual(['disk full']);
    await w.stop(); // close() also rejects now, but the writer already failed
    expect(errors).toEqual(['disk full']); // not called again for close()'s rejection
    expect(w.error).toBe('disk full'); // kept the FIRST reason, not close()'s
  });

  it('a re-entrant stop() from onError, during stop() s own final write, closes exactly once', async () => {
    const { sink, closed } = memorySink(1); // the only write is the final record's content
    const { source } = handSource(s1); // hasData defaults true, so stop() records s1
    const errors: string[] = [];
    let w!: ScreenTraceWriter;
    w = new ScreenTraceWriter(source, {
      format: 'text', sink, separator: 'rule',
      onError: (reason) => { errors.push(reason); void w.stop(); },
    });
    await w.stop();
    expect(errors).toEqual(['disk full']);
    expect(closed()).toBe(1);
  });

  it('a failing HTML head write does not call onError during construction; a later stop() still closes once', async () => {
    const { sink, closed } = memorySink(1); // the head write is the very first write
    const { source } = handSource(s1, false);
    const errors: string[] = [];
    const w = new ScreenTraceWriter(source, {
      format: 'html', sink, separator: 'rule', onError: (reason) => { errors.push(reason); },
    });
    // The constructor did not throw (we got here), and did not call onError even though the
    // head write failed: `w` is not yet bound in the caller's scope while the constructor runs,
    // so an `onError` that touched `w` would throw "Cannot access 'w' before initialization".
    expect(errors).toEqual([]);
    expect(w.error).toBe('disk full');
    await w.stop();
    expect(closed()).toBe(1);
    expect(errors).toEqual([]); // still never called
  });
});

describe('ScreenTraceWriter, over a real VM/370 recording', () => {
  it('replays vm370-logon-logoff.trace and pins the screen order', async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const tracePath = join(here, '..', '..', 'fixtures', 'traces', 'vm370-logon-logoff.trace');
    const trace = readFileSync(tracePath, 'utf8');
    const session = new Session({ connect: () => { throw new Error('replay must not open a socket'); } });
    const { sink, text } = memorySink();
    const w = new ScreenTraceWriter(session, { format: 'text', sink, separator: 'rule' });
    session.replay(trace);
    await w.stop();
    const rule = new RegExp(`^={80}\\n`, 'm');
    const screens = text().split(rule);
    const firstNonBlank = screens.map((s) => s.split('\n').find((l) => l.trim() !== '') ?? '(blank)');

    // Measured and checked by hand on 2026-12-30, then independently re-checked by decoding all
    // 48 records of the trace and applying x3270's rule record by record. The mechanism is the
    // CLEAR rule, not the overwrite rule, for the first two screens: records 1 and 3 are both
    // 0xF5 Erase/Write, so the Hercules/Aethra emulator banner is lost when the SECOND EW (the
    // VM/370 logo) clears the screen out from under it, and the logo itself is lost when the
    // next EW (dismissing it, after the first Enter) clears the screen again. RUNNING/CP READ
    // then alternate across the two dismissing Enters; the six LOGON CMSUSER screens are CP's
    // status-area flips (CP READ/RUNNING/VM READ/MORE...) -- plain Writes over the non-blank
    // status cells, which lose each flip under the OVERWRITE rule while "LOGON CMSUSER" itself,
    // elsewhere on the screen, is untouched and so stays the first non-blank line every time;
    // "Ready;" is CMS's own prompt once QUERY TERMINAL confirms CMS is up; LOGOFF is the last
    // command the session still holds data for when replay ends, recorded by stop()'s own
    // "has data" check.
    expect(w.count).toBe(14);
    expect(firstNonBlank).toEqual([
      ' Hercules Version  : 4.6.0.10954-Aethra-g8424c6a0',
      'VM/370 Online',
      '                                                            RUNNING   VM370CE',
      '                                                            CP READ   VM370CE',
      '                                                            RUNNING   VM370CE',
      '                                                            CP READ   VM370CE',
      'LOGON CMSUSER',
      'LOGON CMSUSER',
      'LOGON CMSUSER',
      'LOGON CMSUSER',
      'LOGON CMSUSER',
      'LOGON CMSUSER',
      'Ready; T=0.01/0.01 21:48:26',
      'LOGOFF',
    ]);
  });
});
