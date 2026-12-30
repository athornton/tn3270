import { describe, it, expect } from 'vitest';
import { Screen, execute, parseRecord, SnaCmd, type ScreenSnapshot } from '@tn3270/core';
import {
  screenToHtml, screenToText, htmlHead, htmlScreen, HTML_FOOT, SCHEMES,
  type PrintIo, type ScreenLostSource,
} from '@tn3270/frontend';
import { ScreenSaver, formatOfPath, printScreen, type ScreenSaveDeps, type PrintDeps } from '../src/screenSave.js';

function snapOf(...records: number[][]): ScreenSnapshot {
  const screen = new Screen();
  for (const r of records) execute(screen, parseRecord(Uint8Array.from(r)));
  return screen.snapshot();
}
const WCC = 0xc3;
const s1 = snapOf([SnaCmd.EW, WCC, 0xc1]);
const s2 = snapOf([SnaCmd.EW, WCC, 0xc2]);

/** Like Task 4's `handSource`: a source driven by hand. `current` is what `stop()` reads. */
function handSource(
  current: ScreenSnapshot,
  hasData = true,
): { source: ScreenLostSource; lose: (s: ScreenSnapshot) => void } {
  const fns = new Set<(s: ScreenSnapshot) => void>();
  const source: ScreenLostSource = {
    onScreenLost: (fn) => { fns.add(fn); return () => { fns.delete(fn); }; },
    screen: { snapshot: () => current, hasData: () => hasData },
  };
  return { source, lose: (s: ScreenSnapshot) => { for (const f of [...fns]) f(s); } };
}

type Mode = 'truncate' | 'append' | 'exclusive';

/** A memory file system. `failOpen` makes `openFile` throw; `failWriteAt` makes the Nth write (1-based,
 *  across every file) throw `disk full`. */
function memoryIo(opts: { failOpen?: Error; failWriteAt?: number } = {}): {
  io: Pick<PrintIo, 'openFile'>;
  opens: Array<{ path: string; mode: Mode }>;
  files: Map<string, string>;
  closed: Map<string, number>;
} {
  const opens: Array<{ path: string; mode: Mode }> = [];
  const files = new Map<string, string>();
  const closed = new Map<string, number>();
  let writeCalls = 0;
  const io: Pick<PrintIo, 'openFile'> = {
    openFile: (path, mode) => {
      if (opts.failOpen !== undefined) throw opts.failOpen;
      opens.push({ path, mode });
      return {
        write: (s: string) => {
          writeCalls++;
          if (opts.failWriteAt !== undefined && writeCalls === opts.failWriteAt) throw new Error('disk full');
          files.set(path, (files.get(path) ?? '') + s);
        },
        close: async () => { closed.set(path, (closed.get(path) ?? 0) + 1); },
      };
    },
  };
  return { io, opens, files, closed };
}

/** Resolves to the next entry of `answers`, in order; records every `(title, defaultName)` asked. */
function queuedChooser(...answers: Array<string | undefined>): {
  chooseFile: ScreenSaveDeps['chooseFile'];
  calls: Array<{ title: string; defaultName: string }>;
} {
  let i = 0;
  const calls: Array<{ title: string; defaultName: string }> = [];
  return {
    calls,
    chooseFile: (title, defaultName) => {
      calls.push({ title, defaultName });
      return Promise.resolve(answers[i++]);
    },
  };
}

/** A chooser whose promise is resolved by hand, for re-entrancy tests that must control timing. */
function deferredChooser(): {
  chooseFile: ScreenSaveDeps['chooseFile'];
  calls: Array<{ title: string; defaultName: string }>;
  resolve: (v: string | undefined) => void;
} {
  const calls: Array<{ title: string; defaultName: string }> = [];
  let resolve!: (v: string | undefined) => void;
  const chooseFile: ScreenSaveDeps['chooseFile'] = (title, defaultName) => {
    calls.push({ title, defaultName });
    return new Promise((res) => { resolve = res; });
  };
  return { calls, chooseFile, resolve: (v) => { resolve(v); } };
}

function notifier(): { notify: (m: string) => void; notices: string[] } {
  const notices: string[] = [];
  return { notify: (m) => notices.push(m), notices };
}

function changer(): { changed: () => void; count: () => number } {
  let n = 0;
  return { changed: () => { n++; }, count: () => n };
}

describe('formatOfPath', () => {
  it('an html or htm suffix, any case, is html; anything else is text', () => {
    expect(formatOfPath('a.html')).toBe('html');
    expect(formatOfPath('a.HTM')).toBe('html');
    expect(formatOfPath('a.txt')).toBe('text');
    expect(formatOfPath('a')).toBe('text');
    expect(formatOfPath('a.html.txt')).toBe('text');
  });
});

describe('ScreenSaver.saveOnce', () => {
  it('a .txt choice opens truncate and writes screenToText', async () => {
    const { source } = handSource(s1);
    const { io, opens, files } = memoryIo();
    const { chooseFile } = queuedChooser('/x/s.txt');
    const { notify, notices } = notifier();
    const { changed } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    await new ScreenSaver(deps).saveOnce();
    expect(opens).toEqual([{ path: '/x/s.txt', mode: 'truncate' }]);
    expect(files.get('/x/s.txt')).toBe(screenToText(s1));
    expect(notices).toEqual([]);
  });

  it('an .html choice writes screenToHtml, with the current print options applied', async () => {
    const { source } = handSource(s1);
    const { io, files } = memoryIo();
    const { chooseFile } = queuedChooser('/x/s.html');
    const { notify } = notifier();
    const { changed } = changer();
    const opts = { scheme: SCHEMES.green! };
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => opts, notify, changed };
    await new ScreenSaver(deps).saveOnce();
    expect(files.get('/x/s.html')).toBe(screenToHtml(s1, opts));
  });

  it('snapshots the screen before the dialog, not after: a later redraw is not what gets saved', async () => {
    let current = s1;
    const source: ScreenLostSource = {
      onScreenLost: () => () => {},
      screen: { snapshot: () => current, hasData: () => true },
    };
    const { io, files } = memoryIo();
    const chooser = deferredChooser();
    const { notify } = notifier();
    const { changed } = changer();
    const deps: ScreenSaveDeps = {
      source, io, chooseFile: chooser.chooseFile, printOptions: () => ({}), notify, changed,
    };
    const p = new ScreenSaver(deps).saveOnce();
    current = s2; // the host redraws while the save dialog is still open
    chooser.resolve('/x/s.txt');
    await p;
    expect(files.get('/x/s.txt')).toBe(screenToText(s1));
  });

  it('canceled: nothing opened, no notice', async () => {
    const { source } = handSource(s1);
    const { io, opens } = memoryIo();
    const { chooseFile } = queuedChooser(undefined);
    const { notify, notices } = notifier();
    const { changed, count } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    await new ScreenSaver(deps).saveOnce();
    expect(opens).toEqual([]);
    expect(notices).toEqual([]);
    expect(count()).toBe(0);
  });

  it('openFile throwing EACCES is reported as a save failure', async () => {
    const { source } = handSource(s1);
    const failOpen = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    const { io } = memoryIo({ failOpen });
    const { chooseFile } = queuedChooser('/x/s.txt');
    const { notify, notices } = notifier();
    const { changed } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    await new ScreenSaver(deps).saveOnce();
    expect(notices).toEqual(['screen save failed: EACCES: permission denied']);
  });

  it('a write failure wins over a close failure: the write reason is reported', async () => {
    const { source } = handSource(s1);
    const io: Pick<PrintIo, 'openFile'> = {
      openFile: () => ({
        write: () => { throw new Error('disk full'); },
        close: () => Promise.reject(new Error('close boom')),
      }),
    };
    const { chooseFile } = queuedChooser('/x/s.txt');
    const { notify, notices } = notifier();
    const { changed } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    await new ScreenSaver(deps).saveOnce();
    expect(notices).toEqual(['screen save failed: disk full']);
  });

  it('a close failure is reported only when the write itself succeeded', async () => {
    const { source } = handSource(s1);
    const io: Pick<PrintIo, 'openFile'> = {
      openFile: () => ({
        write: () => {},
        close: () => Promise.reject(new Error('close boom')),
      }),
    };
    const { chooseFile } = queuedChooser('/x/s.txt');
    const { notify, notices } = notifier();
    const { changed } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    await new ScreenSaver(deps).saveOnce();
    expect(notices).toEqual(['screen save failed: close boom']);
  });
});

describe('ScreenSaver.toggleContinuous', () => {
  it('starts tracing, records a loss, and stop() writes the loss and the final screen', async () => {
    const { source, lose } = handSource(s2); // s2 is "current" at stop() time
    const { io, files, closed } = memoryIo();
    const { chooseFile } = queuedChooser('/x/t.txt');
    const { notify } = notifier();
    const { changed, count } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    const saver = new ScreenSaver(deps);

    await saver.toggleContinuous();
    expect(saver.tracing).toBe('/x/t.txt');
    expect(count()).toBe(1);

    lose(s1); // the loss
    expect(files.get('/x/t.txt')).toBe(screenToText(s1));

    await saver.toggleContinuous(); // stop
    expect(saver.tracing).toBeUndefined();
    expect(count()).toBe(2);
    const rule = `${'='.repeat(s1.cols)}\n`;
    expect(files.get('/x/t.txt')).toBe(screenToText(s1) + rule + screenToText(s2));
    expect(closed.get('/x/t.txt')).toBe(1);
  });

  it('continuous html: one head, two screens in loss order, one footer', async () => {
    const { source, lose } = handSource(s2, true); // s2 is "current", recorded by stop()
    const { io, files } = memoryIo();
    const { chooseFile } = queuedChooser('/x/t.html');
    const { notify } = notifier();
    const { changed } = changer();
    const scheme = SCHEMES.green!;
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({ scheme }), notify, changed };
    const saver = new ScreenSaver(deps);
    await saver.toggleContinuous();
    lose(s1); // the loss
    await saver.toggleContinuous(); // stop: records s2
    const o = { scheme };
    // 'Screen trace' is ScreenTraceWriter's own title (packages/frontend/src/screenTrace.ts), not
    // chosen here -- read from the source rather than invented for this test.
    expect(files.get('/x/t.html')).toBe(
      htmlHead('Screen trace', scheme) + htmlScreen(s1, o) + htmlScreen(s2, o) + HTML_FOOT,
    );
  });

  it('a failing open notifies once, rebuilds once, and never traces', async () => {
    const { source } = handSource(s1);
    const failOpen = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    const { io } = memoryIo({ failOpen });
    const { chooseFile } = queuedChooser('/x/t.txt');
    const { notify, notices } = notifier();
    const { changed, count } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    const saver = new ScreenSaver(deps);
    await saver.toggleContinuous();
    expect(notices).toEqual(['screen save failed: EACCES: permission denied']);
    expect(count()).toBe(1);
    expect(saver.tracing).toBeUndefined();
  });

  it('a failing html head notifies once, rebuilds once, never traces, and closes once', async () => {
    const { source } = handSource(s1, false);
    const { io, closed } = memoryIo({ failWriteAt: 1 }); // the head write is the very first write
    const { chooseFile } = queuedChooser('/x/t.html');
    const { notify, notices } = notifier();
    const { changed, count } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    const saver = new ScreenSaver(deps);
    await saver.toggleContinuous();
    expect(notices).toEqual(['screen save failed: disk full']);
    expect(count()).toBe(1);
    expect(saver.tracing).toBeUndefined();
    expect(closed.get('/x/t.html')).toBe(1);
  });

  it('canceled: tracing stays undefined, but changed() IS called (undo the checkbox)', async () => {
    const { source } = handSource(s1);
    const { io } = memoryIo();
    const { chooseFile } = queuedChooser(undefined);
    const { notify } = notifier();
    const { changed, count } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    const saver = new ScreenSaver(deps);
    await saver.toggleContinuous();
    expect(saver.tracing).toBeUndefined();
    expect(count()).toBe(1);
  });

  it('a second click while the first dialog is open asks only once and yields one trace', async () => {
    const { source } = handSource(s1);
    const { io } = memoryIo();
    const chooser = deferredChooser();
    const { notify } = notifier();
    const { changed, count } = changer();
    const deps: ScreenSaveDeps = {
      source, io, chooseFile: chooser.chooseFile, printOptions: () => ({}), notify, changed,
    };
    const saver = new ScreenSaver(deps);
    const p1 = saver.toggleContinuous();
    const p2 = saver.toggleContinuous();
    expect(chooser.calls.length).toBe(1); // only one dialog asked for
    chooser.resolve('/x/t.txt');
    await Promise.all([p1, p2]);
    expect(saver.tracing).toBe('/x/t.txt'); // one trace resulted
    expect(count()).toBe(2); // p2's own contribution is exactly one changed(), plus p1's start
  });

  it('a sink write that throws mid-trace stops, notifies once, rebuilds the menu once', async () => {
    const { source, lose } = handSource(s2, false);
    const { io } = memoryIo({ failWriteAt: 1 });
    const { chooseFile } = queuedChooser('/x/t.txt');
    const { notify, notices } = notifier();
    const { changed, count } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    const saver = new ScreenSaver(deps);
    await saver.toggleContinuous();
    expect(count()).toBe(1);

    lose(s1); // triggers the failing write
    expect(notices).toEqual(['screen save stopped: disk full']);
    expect(saver.tracing).toBeUndefined();
    expect(count()).toBe(2);

    // A later stop() does nothing more.
    await saver.stop();
    expect(notices).toEqual(['screen save stopped: disk full']);
    expect(count()).toBe(2);
  });

  it('onError firing during stop()\'s own final write: no double notice, no double changed()', async () => {
    const { source } = handSource(s1, true); // hasData true: stop() records a final screen
    const { io } = memoryIo({ failWriteAt: 1 }); // the very first write is stop()'s final record (no losses happen)
    const { chooseFile } = queuedChooser('/x/t.txt');
    const { notify, notices } = notifier();
    const { changed, count } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    const saver = new ScreenSaver(deps);
    await saver.toggleContinuous();
    expect(count()).toBe(1);

    await saver.toggleContinuous(); // stop(): final write throws inside it
    expect(notices).toEqual(['screen save stopped: disk full']); // exactly one notice
    expect(count()).toBe(2); // exactly one more changed(), from stop() itself, not from onError
  });

  it('stop() with no trace is a no-op: no changed()', async () => {
    const { source } = handSource(s1);
    const { io } = memoryIo();
    const { notify } = notifier();
    const { changed, count } = changer();
    const deps: ScreenSaveDeps = {
      source, io, chooseFile: () => Promise.resolve(undefined), printOptions: () => ({}), notify, changed,
    };
    await new ScreenSaver(deps).stop();
    expect(count()).toBe(0);
  });

  it('stop() without awaiting still writes the final screen at once (before-quit relies on this)', async () => {
    const { source } = handSource(s1, true);
    const { io, files } = memoryIo();
    const { chooseFile } = queuedChooser('/x/t.txt');
    const { notify } = notifier();
    const { changed } = changer();
    const deps: ScreenSaveDeps = { source, io, chooseFile, printOptions: () => ({}), notify, changed };
    const saver = new ScreenSaver(deps);
    await saver.toggleContinuous();
    void saver.stop();
    expect(files.get('/x/t.txt')).toBe(screenToText(s1));
  });

  it('saveOnce while a toggleContinuous dialog is open returns silently', async () => {
    const { source } = handSource(s1);
    const { io, opens } = memoryIo();
    const chooser = deferredChooser();
    const { notify, notices } = notifier();
    const { changed, count } = changer();
    const deps: ScreenSaveDeps = {
      source, io, chooseFile: chooser.chooseFile, printOptions: () => ({}), notify, changed,
    };
    const saver = new ScreenSaver(deps);
    const p1 = saver.toggleContinuous(); // dialog open, not yet resolved
    await saver.saveOnce(); // must return immediately, asking no dialog of its own
    expect(chooser.calls.length).toBe(1); // only toggleContinuous's own dialog
    expect(opens).toEqual([]); // saveOnce never opened a file
    expect(notices).toEqual([]);
    expect(count()).toBe(0); // saveOnce touches nothing that needs undoing
    chooser.resolve(undefined); // clean up
    await p1;
  });

  it('toggleContinuous while a saveOnce dialog is open calls changed() to undo the checkbox', async () => {
    const { source } = handSource(s1);
    const { io } = memoryIo();
    const chooser = deferredChooser();
    const { notify } = notifier();
    const { changed, count } = changer();
    const deps: ScreenSaveDeps = {
      source, io, chooseFile: chooser.chooseFile, printOptions: () => ({}), notify, changed,
    };
    const saver = new ScreenSaver(deps);
    const p1 = saver.saveOnce(); // dialog open, not yet resolved
    await saver.toggleContinuous(); // must not open a second dialog
    expect(chooser.calls.length).toBe(1); // only saveOnce's own dialog
    expect(count()).toBe(1); // the checkbox Electron flipped is rebuilt back
    expect(saver.tracing).toBeUndefined();
    chooser.resolve(undefined); // clean up
    await p1;
  });
});

describe('printScreen', () => {
  it('print() receives screenToHtml(current, opts)', async () => {
    const { source } = handSource(s1);
    const received: string[] = [];
    const { notify, notices } = notifier();
    const opts = { scheme: SCHEMES.green! };
    const deps: PrintDeps = {
      source, printOptions: () => opts, print: (html) => { received.push(html); return Promise.resolve(); }, notify,
    };
    await printScreen(deps);
    expect(received).toEqual([screenToHtml(s1, opts)]);
    expect(notices).toEqual([]);
  });

  it('a rejecting print() is reported as a print failure', async () => {
    const { source } = handSource(s1);
    const { notify, notices } = notifier();
    const deps: PrintDeps = {
      source, printOptions: () => ({}), print: () => Promise.reject(new Error('failed')), notify,
    };
    await printScreen(deps);
    expect(notices).toEqual(['print failed: failed']);
  });
});
