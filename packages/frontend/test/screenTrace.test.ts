import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Screen, Session, execute, parseRecord, SnaCmd, type ScreenSnapshot } from '@tn3270/core';
import { ScreenTraceWriter, type TraceSink, type ScreenLostSource } from '../src/screenTrace.js';
import { screenToText } from '../src/printScreen.js';

function snapOf(...records: number[][]): ScreenSnapshot {
  const screen = new Screen();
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

    // Measured and checked by hand on 2026-12-30: ran this test with a console.log of each
    // screen's first non-blank line as it was recorded, and read the trace's own commentary
    // (packages/cli/scripts/record-vm.txt) against it. That script's own header explains the
    // first two screens: this host sends the Hercules/Aethra emulator banner, then an input
    // field, then the VM/370 logo drawn OVER the banner within 5ms of connecting -- so the
    // banner (non-blank) is lost first, under the overwrite rule, and the logo is lost second
    // when the first Enter's dismissal overwrites it. RUNNING/CP READ then alternate across the
    // two dismissing Enters; LOGON CMSUSER stays the visible command line across CP's several
    // internal screen rewrites while it processes the (redacted) password and IPLs CMS; "Ready;"
    // is CMS's own prompt once QUERY TERMINAL confirms CMS is up; LOGOFF is the last command the
    // session still holds data for when replay ends, recorded by stop()'s own "has data" check.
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
