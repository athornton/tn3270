/**
 * `PrintIo` over `node:fs` and `sh -c`, for the CLI's PrintText/ScreenTrace and the GUI's Save
 * Screen Contents. Here, not in `frontend`, for `nodeTransferFiles`'s reason (index.ts): no
 * `node:` import may reach a browser bundle.
 *
 * THE COMMAND'S STDOUT IS DISCARDED, where s3270's popen lets it inherit: the CLI's stdout IS the
 * s3270 reply stream, and a print command that echoes would corrupt it. Its stderr is kept for
 * the failure message.
 */
import { openSync, writeSync, closeSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import type { PrintIo, TraceSink } from '@tn3270/frontend';

function fileSink(path: string, append: boolean): TraceSink {
  // `openSync` throws synchronously (ENOENT for a missing directory, among others) -- exactly
  // the contract `PrintIo.openFile` promises, with no try/catch needed here.
  const fd = openSync(path, append ? 'a' : 'w');
  let open = true;
  return {
    write: (text) => {
      // Once closed, `fd` is a dead number that the OS is free to hand straight back out to the
      // next thing that opens a file -- writing through it then would land in THAT file, not
      // throw, and not touch this one at all. Guarded rather than left to that silent corruption.
      if (!open) throw new Error('write after close');
      writeSync(fd, text);
    },
    close: async () => { if (open) { open = false; closeSync(fd); } },
  };
}

/** Kept in the failure message, but capped: a runaway command must not grow this without bound. */
const STDERR_CAP = 4096;

function commandSink(command: string): TraceSink {
  // stdout 'ignore': see the module doc. stdin 'pipe' carries the trace; stderr 'pipe' is kept
  // only for the failure message below.
  //
  // THREE THINGS NOT HANDLED HERE, and why that is fine:
  // - `write` below never checks `child.stdin.write`'s backpressure (its boolean return), so
  //   writes can buffer in the process without bound. Accepted: `write` is synchronous (the
  //   `TraceSink` contract), so there is nowhere to apply backpressure from, and a trace is a
  //   few KB per screen -- nothing like the pathological volume that would matter.
  // - A write after the child has died is silently dropped (the `writable` check below) rather
  //   than thrown: the failure still surfaces, just later, when `close()` awaits `exited` and
  //   sees the non-zero exit or the "cannot run" error.
  // - A sink that is never `close()`d leaves this child process's pipes open, which keeps the
  //   event loop alive. Callers must close every sink they open; `ScreenTraceWriter.stop()`
  //   (frontend/src/screenTrace.ts) already does.
  const child = spawn('sh', ['-c', command], { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d: string) => { stderr = (stderr + d).slice(-STDERR_CAP); });
  // A command that exits (or never starts reading) before `close()` ends its stdin raises EPIPE
  // here. Node's EventEmitter THROWS an unhandled 'error' with no listener -- this swallows it,
  // since it is `close()`'s wait on the exit code, not this event, that judges success.
  child.stdin.on('error', () => { /* judged by the exit status, not this */ });
  const exited = new Promise<void>((resolve, reject) => {
    // 'error': the command could not even start (e.g. `sh` missing).
    child.on('error', (e) => { reject(new Error(`cannot run ${command}: ${e.message}`)); });
    // 'close', not 'exit': 'exit' can fire before the stderr pipe has delivered its last
    // 'data', which would lose the tail of the failure message below.
    child.on('close', (code, signal) => {
      if (code === 0) { resolve(); return; }
      const why = stderr.trim();
      reject(new Error(`${command} exited ${code ?? signal}${why === '' ? '' : `: ${why}`}`));
    });
  });
  // The command can exit (and `exited` settle, possibly rejected) before anyone calls `close()`
  // -- a fast failure like `exit 3`, below. With no listener yet attached, Node would report that
  // as an unhandled rejection and tear the process down. This listener is purely to keep the
  // promise "handled"; the rejection itself is still reported, by `close()` awaiting `exited`.
  exited.catch(() => { /* reported by close(), not here */ });
  return {
    write: (text) => { if (child.stdin.writable) child.stdin.write(text); },
    close: async () => { child.stdin.end(); await exited; },
  };
}

export const nodePrintIo: PrintIo = {
  openFile: fileSink,
  openCommand: commandSink,
  exists: (path) => existsSync(path),
  // `os.tmpdir()`, not `/tmp`: x3270's default trace directory is `/tmp`, and `tmpdir()` is that
  // on Linux unless `TMPDIR` is set -- but on macOS it is the per-user directory, which is the
  // better answer there.
  tmpdir: tmpdir(),
  pid: process.pid,
};
