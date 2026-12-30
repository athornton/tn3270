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

/**
 * A fake PrintIo: files and `sh -c` commands, in memory. `existing` pre-seeds the file map, for
 * an 'exclusive' open to collide with.
 */
function fakeIo(existing: string[] = []) {
  const files = new Map<string, string>();
  for (const p of existing) files.set(p, '');
  const commands: { command: string; text: string; exit: number }[] = [];
  let nextExit = 0;
  const io: PrintIo = {
    openFile: (path, mode) => {
      if (path.startsWith('/nope/')) throw new Error(`ENOENT: no such file or directory, open '${path}'`);
      if (mode === 'exclusive' && files.has(path)) {
        const e = new Error(`EEXIST: file already exists, open '${path}'`) as NodeJS.ErrnoException;
        e.code = 'EEXIST';
        throw e;
      }
      if (mode !== 'append') files.set(path, '');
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
    tmpdir: '/tmp',
    pid: 4242,
    homedir: '/home/fake',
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
  paintAb(conn);
  conn.sent = [];
}

/** Erase/Write "AB" over whatever is there, the direct route to firing `onScreenLost`. */
function paintAb(conn: FakeConnection): void {
  conn.host(SnaCmd.EW, 0xc3, Order.SF, 0x00, 0xc1, 0xc2, T.IAC, T.EOR);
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

/** A PrintIo whose file sink fails on its SECOND write() call -- the second screen of a trace,
 * since the first screen's record() is one write (no separator yet) and the second's is two
 * (separator, then body). Used for the self-stop tests. */
function selfStoppingIo() {
  const files = new Map<string, string>();
  let closed = false;
  let writeCount = 0;
  const io: PrintIo = {
    openFile: (path, mode) => {
      if (mode !== 'append') files.set(path, '');
      return {
        write: (s) => {
          writeCount++;
          if (writeCount === 2) throw new Error('ENOSPC: no space left on device');
          files.set(path, (files.get(path) ?? '') + s);
        },
        close: async () => { closed = true; },
      };
    },
    openCommand: () => { throw new Error('not used'); },
    tmpdir: '/tmp',
    pid: 4242,
    homedir: '/home/fake',
  };
  return { io, files, closed: () => closed };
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

  it('file,NAME twice appends by default (exactly the text twice); replace holds it once', async () => {
    const { io, files } = fakeIo();
    const { runner, session, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    const once = screenToText(session.screen.snapshot());

    const reply1 = await runner.run('PrintText(file,/x/a.txt)');
    expect(lastLine(reply1)).toBe('ok');
    const reply2 = await runner.run('PrintText(file,/x/a.txt)');
    expect(lastLine(reply2)).toBe('ok');
    expect(files.get('/x/a.txt')).toBe(once.repeat(2));

    const reply3 = await runner.run('PrintText(replace,file,/x/a.txt)');
    expect(lastLine(reply3)).toBe('ok');
    expect(files.get('/x/a.txt')).toBe(once);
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

  it('a multi-line close() failure becomes one data: line per line, not one malformed line', async () => {
    const io: PrintIo = {
      openFile: () => { throw new Error('not used'); },
      openCommand: () => ({
        write: () => {},
        close: async () => { throw new Error('cat exited 1: line one\nline two'); },
      }),
      tmpdir: '/tmp', pid: 4242, homedir: '/home/fake',
    };
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    const reply = await runner.run('PrintText(command,"cat > /dev/null")');
    const lines = reply.split('\n');
    expect(lines).toContain('data: cat exited 1: line one');
    expect(lines).toContain('data: line two');
    expect(lastLine(reply)).toBe('error');
  });

  it('a file that cannot be opened fails with PrintText(): NAME: reason', async () => {
    const { io } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    const reply = await runner.run('PrintText(file,/nope/a)');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('PrintText(): /nope/a: ENOENT');
  });

  it('a command that cannot be opened names the UNEXPANDED command, as s3270 does', async () => {
    // print_screen.c:466-501: the open call itself runs on the %E%-expanded string, but the
    // one message this path can fail with reads back `name`, the argument as given -- not
    // what was actually opened. Apparently by omission rather than design (its file-target
    // counterpart has no such distinction to get wrong), but s3270's wording nonetheless.
    const io: PrintIo = {
      openFile: () => { throw new Error('not used'); },
      openCommand: () => { throw new Error('ENXIO: no such device or address'); },
      tmpdir: '/tmp', pid: 4242, homedir: '/home/fake',
    };
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    const reply = await runner.run('PrintText(command,"doit %E%")');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('PrintText(): doit %E%: ENXIO');
    expect(reply).not.toContain('tn3270-cli');
  });

  it('a sink write failure still closes the sink, and fails the action', async () => {
    let closed = false;
    const io: PrintIo = {
      openFile: () => ({
        write: () => { throw new Error('ENOSPC: no space left on device'); },
        close: async () => { closed = true; },
      }),
      openCommand: () => { throw new Error('not used'); },
      tmpdir: '/tmp', pid: 4242, homedir: '/home/fake',
    };
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    const reply = await runner.run('PrintText(file,/x/t.txt)');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('ENOSPC');
    expect(closed).toBe(true);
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

  it('a leading ~/ in an explicit file name expands to the home directory', async () => {
    const { io, files } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    const reply = await runner.run('ScreenTrace(on,~/t.txt)');
    expect(dataLines(reply)[0]).toBe('Screen tracing is enabled, file: /home/fake/t.txt.');
    overwriteWithCd(conn);
    await runner.run('ScreenTrace(off)');
    expect(files.get('/home/fake/t.txt')).toContain('AB');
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

  it('a trace file that cannot be opened fails with NAME: reason, no prefix', async () => {
    const { io } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    const reply = await runner.run('ScreenTrace(on,/nope/t.txt)');
    expect(lastLine(reply)).toBe('error');
    expect(reply).toContain('/nope/t.txt: ENOENT');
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

  it(
    'a sink that fails writing the second screen self-stops: off (right after) says plain '
    + '"already disabled", the next ScreenTrace() says why once, then plain "disabled"; the '
    + 'sink is closed either way',
    async () => {
      const { io, closed } = selfStoppingIo();
      const { runner, conn } = printRunner({ print: io });
      await connectWithAb(runner, conn);

      await runner.run('ScreenTrace(on,/x/t.txt)');
      overwriteWithCd(conn); // "AB" lost -> first record, ONE write (no separator yet): ok.
      paintAb(conn); // "CD" lost -> second record: the separator is the SECOND write: throws.
      conn.sent = [];

      const offReply = await runner.run('ScreenTrace(off)');
      expect(lastLine(offReply)).toBe('error');
      expect(dataLines(offReply)[0]).toBe('Screen tracing is already disabled.');

      const show1 = await runner.run('ScreenTrace()');
      expect(dataLines(show1)[0]).toBe(
        'Screen tracing is disabled (it stopped: ENOSPC: no space left on device).',
      );
      const show2 = await runner.run('ScreenTrace()');
      expect(dataLines(show2)[0]).toBe('Screen tracing is disabled.');

      expect(closed()).toBe(true);
    },
  );

  it('a new trace started after a self-stop does not leak the old stop reason', async () => {
    const { io, closed } = selfStoppingIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);

    await runner.run('ScreenTrace(on,/x/bad.txt)');
    overwriteWithCd(conn); // write #1: ok
    paintAb(conn); // write #2 (separator): throws -> self-stop, traceStopped set
    conn.sent = [];
    expect(closed()).toBe(true);

    // A second trace, on a DIFFERENT name so its own first write (the only one it needs) is
    // the FIRST write the fake sees for THAT name's own sink -- selfStoppingIo's failure
    // counter is global across all opened files, matching only the SECOND write overall, so
    // this one trace's single write succeeds.
    const onReply = await runner.run('ScreenTrace(on,/x/good.txt)');
    expect(lastLine(onReply)).toBe('ok');
    const offReply = await runner.run('ScreenTrace(off)');
    expect(lastLine(offReply)).toBe('ok');
    expect(dataLines(offReply)[0]).toBe('Screen tracing complete. Trace file is /x/good.txt.');

    // The next bare ScreenTrace() must not resurrect the FIRST trace's stop reason.
    const showReply = await runner.run('ScreenTrace()');
    expect(dataLines(showReply)[0]).toBe('Screen tracing is disabled.');
  });

  it("runner.close() with a trace on writes the trace's final screen, and reports no failure", async () => {
    const { io, files } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    await runner.run('ScreenTrace(on,/x/close.txt)');
    const closeError = await runner.close();
    expect(files.get('/x/close.txt')).toContain('AB');
    expect(closeError).toBeUndefined();
  });

  it('runner.close() returns the failure closing a trace, if closing it failed', async () => {
    const { io, failNext } = fakeIo();
    failNext(4); // BEFORE opening: fakeIo's command sink captures the exit code at open time.
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    await runner.run('ScreenTrace(on,printer)');
    const closeError = await runner.close();
    expect(closeError).toContain('exited 4');
  });

  it('runner.close() returns undefined when nothing is running', async () => {
    const { runner } = printRunner();
    expect(await runner.close()).toBeUndefined();
  });

  it(
    'two concurrent runner.close() calls share one in-flight close, rather than the second ' +
    'seeing the trace already claimed and resolving early: a real bug caught live by a ' +
    "process surviving the CLI's own exit (main.ts's EPIPE handler racing its end-of-input " +
    'finally block), fixed by Runner tracking its own in-flight close() promise.',
    async () => {
      let closeCalls = 0;
      let resolveSinkClose: (() => void) | undefined;
      const io: PrintIo = {
        openFile: () => { throw new Error('not used'); },
        openCommand: () => ({
          write: () => {},
          close: async () => new Promise<void>((resolve) => {
            closeCalls++;
            resolveSinkClose = resolve;
          }),
        }),
        tmpdir: '/tmp',
        pid: 4242,
        homedir: '/home/fake',
      };
      const { runner, conn } = printRunner({ print: io });
      await connectWithAb(runner, conn);
      await runner.run('ScreenTrace(on,printer)');

      const first = runner.close();
      const second = runner.close();
      // Give both calls a chance to run their synchronous prelude before the sink's close()
      // settles. If the second call did not share the first's in-flight promise, it would
      // already have resolved to `undefined` by now -- WITHOUT waiting for the sink at all.
      await Promise.resolve();
      await Promise.resolve();
      expect(closeCalls).toBe(1); // the sink's close() ran exactly once, not twice.

      let secondSettledEarly = false;
      void second.then(() => { secondSettledEarly = true; });
      await Promise.resolve();
      await Promise.resolve();
      expect(secondSettledEarly).toBe(false); // still waiting on the real close, not bogus-done.

      resolveSinkClose?.();
      const [firstResult, secondResult] = await Promise.all([first, second]);
      expect(firstResult).toBeUndefined();
      expect(secondResult).toBeUndefined();
    },
  );

  it(
    "runner.kill() reaches the sink a currently-running close() is waiting on -- main.ts's EPIPE " +
    'handler calls this once its own 2 s bound on close() has run out, since close() itself stays ' +
    'unbounded (see its own doc); kill() does not itself finish close(), only cuts its wait short',
    async () => {
      let killCalls = 0;
      let resolveSinkClose: (() => void) | undefined;
      const io: PrintIo = {
        openFile: () => { throw new Error('not used'); },
        openCommand: () => ({
          write: () => {},
          close: async () => new Promise<void>((resolve) => { resolveSinkClose = resolve; }),
          kill: () => { killCalls++; },
        }),
        tmpdir: '/tmp',
        pid: 4242,
        homedir: '/home/fake',
      };
      const { runner, conn } = printRunner({ print: io });
      await connectWithAb(runner, conn);
      await runner.run('ScreenTrace(on,printer)');

      const closing = runner.close();
      await Promise.resolve(); // let close()'s synchronous prelude run and record `closingTrace`.
      runner.kill();
      expect(killCalls).toBe(1);

      let closingSettled = false;
      void closing.then(() => { closingSettled = true; });
      await Promise.resolve();
      expect(closingSettled).toBe(false); // kill() signaled the child; it has not exited yet.

      resolveSinkClose?.(); // the sink settling, as if the signaled child had now actually exited.
      await closing;
    },
  );

  it('runner.kill() is a harmless no-op with nothing in-flight to kill, or no kill() on the sink', async () => {
    const { runner: idleRunner } = printRunner();
    expect(() => { idleRunner.kill(); }).not.toThrow(); // nothing running, let alone closing.

    const { io, files } = fakeIo();
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    await runner.run('ScreenTrace(on,/x/k.txt)'); // a FILE sink: fakeIo's never defines kill().
    const closing = runner.close();
    expect(() => { runner.kill(); }).not.toThrow();
    await closing;
    expect(files.get('/x/k.txt')).toContain('AB');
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
      tmpdir: '/tmp', pid: 4242, homedir: '/home/fake',
    };
    const { runner, conn } = printRunner({ print: io });
    await connectWithAb(runner, conn);
    const reply = await runner.run('ScreenTrace(on,html,/x/head.html)');
    expect(lastLine(reply)).toBe('error');
    // s3270's own wording, bare (screentrace.c:367-368): "Screen trace start failed", with no
    // name and no "ScreenTrace():" prefix. This port appends ": reason" -- a kept deviation,
    // documented in the design spec's CLI section.
    expect(reply).toContain('Screen trace start failed: ENOSPC');
    expect(reply).not.toContain('/x/head.html');
    expect(reply).not.toContain('ScreenTrace():');
    expect(closed).toBe(true);
    // The failed attempt must not have left a trace running.
    const showReply = await runner.run('ScreenTrace()');
    expect(dataLines(showReply)[0]).toBe('Screen tracing is disabled.');
  });
});
