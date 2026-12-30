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
    write: (text) => { writeSync(fd, text); },
    close: async () => { if (open) { open = false; closeSync(fd); } },
  };
}

function commandSink(command: string): TraceSink {
  // stdout 'ignore': see the module doc. stdin 'pipe' carries the trace; stderr 'pipe' is kept
  // only for the failure message below.
  const child = spawn('sh', ['-c', command], { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d: string) => { stderr += d; });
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
  // `os.tmpdir()`, not `/tmp`: x3270's default trace directory is `/tmp`, but `tmpdir()` is that
  // on Linux only up to `TMPDIR`, which is the better answer on macOS.
  tmpdir: tmpdir(),
  pid: process.pid,
};
