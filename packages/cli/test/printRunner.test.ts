import { describe, it, expect } from 'vitest';
import {
  Session, SnaCmd, Order, TelnetCmd as T, TelnetOpt as O,
  type Connection,
} from '@tn3270/core';
import { screenToText, type PrintIo, type TraceSink } from '@tn3270/frontend';
import { Runner } from '../src/runner.js';

class FakeConnection implements Connection {
  sent: number[] = [];
  onData: ((b: Uint8Array) => void) | undefined;
  onClose: (() => void) | undefined;
  onError: ((e: Error) => void) | undefined;
  write(b: Uint8Array): void { this.sent.push(...b); }
  close(): void { this.onClose?.(); }
  host(...bytes: number[]): void { this.onData?.(Uint8Array.from(bytes)); }
  negotiate(): void {
    this.host(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR);
    this.host(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY);
    this.sent = [];
  }
}

/** A fake PrintIo, as the task's own draft gives it: files and `sh -c` commands, in memory. */
function fakeIo(existing: string[] = []) {
  const files = new Map<string, string>();
  const commands: { command: string; text: string; exit: number }[] = [];
  let nextExit = 0;
  const io: PrintIo = {
    openFile: (path, append) => {
      if (path.startsWith('/nope/')) throw new Error(`ENOENT: no such file or directory, open '${path}'`);
      if (!append) files.set(path, '');
      return {
        write: (s) => { files.set(path, (files.get(path) ?? '') + s); },
        close: async () => {},
      };
    },
    openCommand: (command) => {
      const rec = { command, text: '', exit: nextExit };
      commands.push(rec);
      return {
        write: (s) => { rec.text += s; },
        close: async () => { if (rec.exit !== 0) throw new Error(`${command} exited ${rec.exit}`); },
      };
    },
    exists: (p) => files.has(p) || existing.includes(p),
    tmpdir: '/tmp',
    pid: 4242,
  };
  return { io, files, commands, failNext: (code: number) => { nextExit = code; } };
}

/**
 * A connected session showing "AB" at the top left, wired to a `Runner` with the given
 * `print` option (a fake by default) and `clock`.
 */
function printRunner(opts: { print?: PrintIo | undefined; clock?: () => number } = {}) {
  const conn = new FakeConnection();
  const session = new Session({ connect: () => conn });
  const runner = new Runner(session, {
    clock: opts.clock ?? (() => 0),
    ...(opts.print !== undefined ? { print: opts.print } : {}),
  });
  return { runner, session, conn };
}

/** Connect, negotiate, and paint "AB" at row 0 with an unprotected field attribute at col 0. */
async function connectWithAb(runner: Runner, conn: FakeConnection): Promise<void> {
  await runner.run('Connect(localhost:3270)');
  conn.negotiate();
  conn.host(SnaCmd.EW, 0xc3, Order.SF, 0x00, 0xc1, 0xc2, T.IAC, T.EOR);
  conn.sent = [];
}

/** Overwrite the screen with "CD", the direct route to firing `onScreenLost`. */
function overwriteWithCd(conn: FakeConnection): void {
  conn.host(SnaCmd.EW, 0xc3, Order.SF, 0x00, 0xc3, 0xc4, T.IAC, T.EOR);
}

function lastLine(reply: string): string {
  return reply.trimEnd().split('\n').pop()!;
}

function dataLines(reply: string): string[] {
  return reply.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice('data: '.length));
}

describe('PrintText()', () => {
  it('string: the data lines are screenToText(snap), and the reply is ok', async () => {
    const { runner, session, conn } = printRunner();
    await connectWithAb(runner, conn);
    const snap = session.screen.snapshot();
    const reply = await runner.run('PrintText(string)');
    expect(dataLines(reply)).toEqual(screenToText(snap).replace(/\n$/, '').split('\n'));
    expect(lastLine(reply)).toBe('ok');
  });

  it('html,string: the first data line is the doctype', async () => {
    const { runner, conn } = printRunner();
    await connectWithAb(runner, conn);
    const reply = await runner.run('PrintText(html,string)');
    expect(dataLines(reply)[0]).toBe('<!DOCTYPE html>');
    expect(lastLine(reply)).toBe('ok');
  });

  it('file,NAME twice appends by default; replace holds it once', async () => {
    const { io, files } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    await runner.run('PrintText(file,/x/a.txt)');
    await runner.run('PrintText(file,/x/a.txt)');
    const text = files.get('/x/a.txt')!;
    const once = text.length / 2;
    expect(text.slice(0, once)).toBe(text.slice(once));

    await runner.run('PrintText(replace,file,/x/a.txt)');
    expect(files.get('/x/a.txt')).toBe(text.slice(0, once));
  });

  it('with no mode at all: one command, lpr, given the text', async () => {
    const { io, commands } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    const reply = await runner.run('PrintText()');
    expect(lastLine(reply)).toBe('ok');
    expect(commands).toHaveLength(1);
    expect(commands[0]!.command).toBe('lpr');
    expect(commands[0]!.text.length).toBeGreaterThan(0);
  });

  it('command that exits non-zero fails the action, naming the exit code', async () => {
    const { io, failNext } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    failNext(2);
    const reply = await runner.run('PrintText(command,"cat > /dev/null")');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('exited 2');
  });

  it('a file that cannot be opened fails with PrintText(): NAME: reason', async () => {
    const { io } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    const reply = await runner.run('PrintText(file,/nope/a)');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('PrintText(): /nope/a: ENOENT');
  });

  it('%E% in an explicit command expands to the program name, tn3270-cli', async () => {
    // s3270's own substitution (print_screen.c:477-484), applied to whatever command ends up
    // running -- explicit or the 'lpr' default (test above) -- since the C reads it from the
    // same `name` variable either way.
    const { io, commands } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    await runner.run('PrintText(command,"echo %E% >/dev/null")');
    expect(commands[0]!.command).toBe('echo tn3270-cli >/dev/null');
  });

  it('caption with %T% is expanded from the injected clock, as the first data line', async () => {
    const { runner, conn } = printRunner({ clock: () => new Date(2026, 11, 30, 9, 5, 7).getTime() });
    await connectWithAb(runner, conn);
    const reply = await runner.run('PrintText(caption,"at %T%",string)');
    expect(dataLines(reply)[0]).toBe('at 2026-12-30 09:05:07');
  });

  it('oia: the last data line is the session OIA text', async () => {
    const { runner, session, conn } = printRunner();
    await connectWithAb(runner, conn);
    const reply = await runner.run('PrintText(oia,string)');
    const lines = dataLines(reply);
    expect(lines[lines.length - 1]).toBe(session.oia.toText());
  });

  it('fails without a print option, mirroring Transfer()\'s no-files wording', async () => {
    const conn = new FakeConnection();
    const session = new Session({ connect: () => conn });
    const runner = new Runner(session, { clock: () => 0 });
    await runner.run('Connect(localhost:3270)');
    conn.negotiate();
    const reply = await runner.run('PrintText()');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('requires the file system');
  });
});

describe('ScreenTrace()', () => {
  it('with no arguments while off: Screen tracing is disabled.', async () => {
    const { runner, conn } = printRunner();
    await connectWithAb(runner, conn);
    const reply = await runner.run('ScreenTrace()');
    expect(dataLines(reply)[0]).toBe('Screen tracing is disabled.');
    expect(lastLine(reply)).toBe('ok');
  });

  it('on,NAME then off: two screens separated by a rule of =, and the right replies', async () => {
    const { io, files } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);

    const onReply = await runner.run('ScreenTrace(on,/x/t.txt)');
    expect(dataLines(onReply)[0]).toBe('Screen tracing is enabled, file: /x/t.txt.');
    expect(lastLine(onReply)).toBe('ok');

    overwriteWithCd(conn);

    const offReply = await runner.run('ScreenTrace(off)');
    expect(dataLines(offReply)[0]).toBe('Screen tracing complete. Trace file is /x/t.txt.');
    expect(lastLine(offReply)).toBe('ok');

    const text = files.get('/x/t.txt')!;
    const rule = `${'='.repeat(80)}\n`;
    expect(text).toContain(rule);
    const [first, second] = text.split(rule);
    expect(first).toContain('AB');
    expect(second).toContain('CD');
  });

  it('on with no name defaults to /tmp/x3scr.PID.txt, or -1 if that exists', async () => {
    const { io: io1 } = fakeIo();
    const { runner: runner1, conn: conn1 } = printRunner({ print: io1 });
    await connectWithAb(runner1, conn1);
    const reply1 = await runner1.run('ScreenTrace(on)');
    expect(dataLines(reply1)[0]).toBe('Screen tracing is enabled, file: /tmp/x3scr.4242.txt.');

    const { io: io2 } = fakeIo(['/tmp/x3scr.4242.txt']);
    const { runner: runner2, conn: conn2 } = printRunner({ print: io2 });
    await connectWithAb(runner2, conn2);
    const reply2 = await runner2.run('ScreenTrace(on)');
    expect(dataLines(reply2)[0]).toBe('Screen tracing is enabled, file: /tmp/x3scr.4242-1.txt.');
  });

  it('on,printer: a command, lpr, screens separated by \\f, and the right off reply', async () => {
    const { io, commands } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);

    const onReply = await runner.run('ScreenTrace(on,printer)');
    expect(dataLines(onReply)[0]).toBe('Screen tracing is enabled, with print command: lpr.');

    overwriteWithCd(conn);

    const offReply = await runner.run('ScreenTrace(off)');
    expect(dataLines(offReply)[0]).toBe('Screen tracing to printer complete.');

    expect(commands).toHaveLength(1);
    expect(commands[0]!.command).toBe('lpr');
    expect(commands[0]!.text).toContain('\f');
    const [first, second] = commands[0]!.text.split('\f');
    expect(first).toContain('AB');
    expect(second).toContain('CD');
  });

  it('%E% in an explicit printer command expands to the program name too', async () => {
    const { io, commands } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    await runner.run('ScreenTrace(on,printer,"lp -T %E%")');
    expect(commands[0]!.command).toBe('lp -T tn3270-cli');
  });

  it('starting twice fails the second with "already enabled"', async () => {
    const { io } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    await runner.run('ScreenTrace(on,x)');
    const reply = await runner.run('ScreenTrace(on,x)');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('ScreenTrace(): Screen tracing is already enabled.');
  });

  it('off while off fails with "already disabled", unprefixed as s3270 has it', async () => {
    const { runner, conn } = printRunner();
    await connectWithAb(runner, conn);
    const reply = await runner.run('ScreenTrace(off)');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('Screen tracing is already disabled.');
    expect(reply).not.toContain('ScreenTrace():');
  });

  it('a printer command that exits non-zero fails on, and fails the next off', async () => {
    const { io, failNext } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    failNext(1);
    await runner.run('ScreenTrace(on,printer)');
    const reply = await runner.run('ScreenTrace(off)');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('exited 1');
    // The failure was already reported BY this very off() reply -- it must not also be
    // recorded as a self-inflicted abort that a later ScreenTrace() repeats. That is what the
    // `this.trace === entry` guard in the writer's `onError` is for: `off` has already cleared
    // `this.trace` before awaiting `stop()`, so the re-entrant `onError` from `stop()`'s own
    // failing close() must see itself as stale and do nothing.
    const showReply = await runner.run('ScreenTrace()');
    expect(dataLines(showReply)[0]).toBe('Screen tracing is disabled.');
  });

  it("runner.close() with a trace on writes the trace's final screen", async () => {
    const { io, files } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    await runner.run('ScreenTrace(on,/x/close.txt)');
    await runner.close();
    expect(files.get('/x/close.txt')).toContain('AB');
  });

  it('fails without a print option, mirroring Transfer()\'s no-files wording', async () => {
    const conn = new FakeConnection();
    const session = new Session({ connect: () => conn });
    const runner = new Runner(session, { clock: () => 0 });
    await runner.run('Connect(localhost:3270)');
    conn.negotiate();
    const reply = await runner.run('ScreenTrace(on)');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('requires the file system');
  });

  it('a failure writing the HTML head fails the action and still closes the sink', async () => {
    // ScreenTraceWriter's own contract (frontend/src/screenTrace.ts): a construction failure
    // is visible only as `.error`, never through `onError` -- so the runner must check `.error`
    // right after constructing, not rely on the callback, and must still close the sink itself
    // (nothing else will) before failing the action.
    let closed = false;
    const io: PrintIo = {
      openFile: () => ({
        write: () => { throw new Error('ENOSPC: no space left on device'); },
        close: async () => { closed = true; },
      }),
      openCommand: () => { throw new Error('not used'); },
      exists: () => false,
      tmpdir: '/tmp',
      pid: 4242,
    };
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    const reply = await runner.run('ScreenTrace(on,html,/x/head.html)');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('ScreenTrace(): /x/head.html: ENOSPC');
    expect(closed).toBe(true);
    // The failed attempt must not have left a trace running.
    const showReply = await runner.run('ScreenTrace()');
    expect(dataLines(showReply)[0]).toBe('Screen tracing is disabled.');
  });
});
