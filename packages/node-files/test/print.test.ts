import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { transformSync } from 'esbuild';
import { nodePrintIo } from '../src/index.js';

/** Single-quotes for `sh`, the same escaping the CLI (Task 7) needs for a path with spaces. */
const q = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * Real files and a real `sh`, in a real temp directory -- like `nodeFiles.test.ts`, an in-memory
 * double would test nothing but itself: this package's only content is the coupling to `node:fs`
 * and `child_process`.
 */
describe('nodePrintIo', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'tn3270-print-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  it("openFile(path, 'truncate') TRUNCATES: a second, shorter write starts over rather than overwriting a prefix", async () => {
    const p = join(dir, 'a.txt');
    // 'xyz' then 'y' -- 'y' alone would still read back as 'y' even WITHOUT truncation (it
    // overwrites the file's first byte at offset 0 either way), which would prove nothing. The
    // first write must be LONGER than the second for a missing O_TRUNC to leave a 'yz' tail.
    const first = nodePrintIo.openFile(p, 'truncate');
    first.write('xyz');
    await first.close();
    const second = nodePrintIo.openFile(p, 'truncate');
    second.write('y');
    await second.close();
    expect(readFileSync(p, 'utf8')).toBe('y');
  });

  it("openFile(path, 'append') APPENDS", async () => {
    const p = join(dir, 'b.txt');
    const first = nodePrintIo.openFile(p, 'append');
    first.write('x');
    await first.close();
    const second = nodePrintIo.openFile(p, 'append');
    second.write('y');
    await second.close();
    expect(readFileSync(p, 'utf8')).toBe('xy');
  });

  it('openFile: write after close() throws, rather than silently landing in whatever file has since reused that fd', async () => {
    const p = join(dir, 'closed.txt');
    const sink = nodePrintIo.openFile(p, 'truncate');
    sink.write('x');
    await sink.close();
    expect(() => sink.write('y')).toThrow(/write after close/);
  });

  it('openFile on a missing directory throws synchronously, saying ENOENT', () => {
    // `w.openFile` promises a throw if the file cannot be opened (frontend's screenTrace.ts) --
    // not a rejection later, so `ScreenTraceWriter`'s constructor (which calls it synchronously
    // for an HTML header) sees the failure before it has even returned.
    expect(() => nodePrintIo.openFile(join(dir, 'missing-dir', 'x.txt'), 'truncate')).toThrow(/ENOENT/);
  });

  it("openFile(path, 'exclusive') succeeds, mode 0o600, when the path is new", async () => {
    const p = join(dir, 'excl.txt');
    const sink = nodePrintIo.openFile(p, 'exclusive');
    sink.write('z');
    await sink.close();
    expect(readFileSync(p, 'utf8')).toBe('z');
    // x3270's own mode for its default trace file (Common/util.c:581): 0600, not whatever
    // umask would otherwise leave 'w'/'wx' at. NOT ON WINDOWS: Node maps a mode only to the
    // read-only attribute there, so a writable file stats as 0o666 (CI run 52866889583).
    if (process.platform !== 'win32') expect(statSync(p).mode & 0o777).toBe(0o600);
  });

  it("openFile(path, 'exclusive') throws EEXIST against a path that already exists, atomically", async () => {
    // This is x3270's own default-trace-file retry loop's termination condition
    // (Common/util.c:578-591): `open(... O_EXCL ...)` failing with EEXIST, not a separate
    // existence check races could get wrong, is what tells the caller to try the next name.
    const p = join(dir, 'taken.txt');
    writeFileSync(p, 'already here');
    expect(() => nodePrintIo.openFile(p, 'exclusive')).toThrow(
      expect.objectContaining({ code: 'EEXIST' }),
    );
    // The existing file must be untouched.
    expect(readFileSync(p, 'utf8')).toBe('already here');
  });

  it('openCommand pipes writes to the command\'s stdin, in order, and close() waits for it to finish', async () => {
    const out = join(dir, 'piped.txt');
    const sink = nodePrintIo.openCommand(`cat > ${q(out)}`);
    sink.write('a');
    sink.write('b');
    await sink.close();
    expect(readFileSync(out, 'utf8')).toBe('ab');
  });

  it('a non-zero exit rejects close(), naming the exit code', async () => {
    const sink = nodePrintIo.openCommand('exit 3');
    await expect(sink.close()).rejects.toThrow(/exited 3/);
  });

  it('a failure message carries the command\'s stderr', async () => {
    // The command text itself must not contain "oops" -- it is echoed into the failure message
    // too (naming the command that failed), which would let this pass even if stderr were never
    // captured. `printf 'o%s\n' ops` assembles "oops" at RUN time, so only captured stderr has
    // it; unlike `rev`, `printf` is a POSIX shell builtin, so this also runs on windows-latest's
    // `sh` without depending on an external binary being on PATH there.
    const sink = nodePrintIo.openCommand("printf 'o%s\\n' ops >&2; exit 1");
    await expect(sink.close()).rejects.toThrow(/oops/);
  });

  it('a large write to a command that exits immediately neither hangs nor rejects: EPIPE at exit 0 is not a failure', async () => {
    const sink = nodePrintIo.openCommand('true');
    // 64 KiB chunks, 1 MiB total -- `true` exits (and its stdin pipe closes) long before these
    // land; each late write's EPIPE must be swallowed, not thrown or left to crash the process
    // as an unhandled 'error' event.
    const chunk = 'x'.repeat(64 * 1024);
    for (let i = 0; i < 16; i++) sink.write(chunk);
    await expect(sink.close()).resolves.toBeUndefined();
  });

  /**
   * SKIPPED ON WINDOWS: process GROUPS (the negative-PID form of `kill()`) are a POSIX concept
   * with no real equivalent there -- `detached`/`kill()` fall back to signaling just the direct
   * child on Windows (print.ts's own comments), so this test's whole premise (a grandchild `sh`
   * itself cannot reach) does not apply.
   *
   * `sh -c command` is the direct child Node spawns; `sleep` here is a GRANDCHILD, started by
   * `sh`'s own `&`, with a PID `sh` never hands back to Node -- exactly the shape `kill()` exists
   * for (print.ts's own comments on `detached`). Both PIDs are written out by the shell itself,
   * so this test can check them directly rather than waiting out a long sleep to see if it ends.
   */
  it.skipIf(process.platform === 'win32')(
    "kill() SIGTERMs the whole process group, reaching a grandchild sh's own PID cannot see",
    async () => {
      const alive = (pid: number): boolean => {
        try { process.kill(pid, 0); return true; } catch { return false; }
      };
      const pidFile = join(dir, 'pids.txt');
      const sink = nodePrintIo.openCommand(
        `sleep 5 & echo $! > ${q(pidFile)}; echo $$ >> ${q(pidFile)}; wait`,
      );
      for (
        let i = 0;
        i < 100 && (!existsSync(pidFile) || readFileSync(pidFile, 'utf8').trim().split('\n').length < 2);
        i++
      ) {
        await new Promise((r) => { setTimeout(r, 20); });
      }
      const [sleepPid, shPid] = readFileSync(pidFile, 'utf8').trim().split('\n').map(Number) as [number, number];
      expect(alive(sleepPid)).toBe(true); // sanity: it really did start, as its own process.

      sink.kill?.();
      for (let i = 0; i < 100 && (alive(shPid) || alive(sleepPid)); i++) {
        await new Promise((r) => { setTimeout(r, 20); });
      }
      expect(alive(shPid)).toBe(false);
      expect(alive(sleepPid)).toBe(false);
    },
  );

  /**
   * THIS TEST MUST BE ABLE TO FAIL. Spying on THIS process's `process.stdout.write` would not
   * do that: with stdio 'inherit' (the mutation below), the grandchild `sh -c echo leaked`
   * writes straight to fd 1 at the OS level, never through this process's `process.stdout.write`
   * method, so a spy on it stays silent whether or not the leak happens. Instead, a separate
   * NODE CHILD PROCESS runs `nodePrintIo.openCommand('echo leaked')` and this test captures that
   * child's own stdout: with 'inherit', the grandchild's fd 1 is the Node child's fd 1, which
   * `spawnSync`'s 'pipe' captures right here.
   *
   * The child runs plain JS, transpiled from print.ts with `esbuild` (a root devDependency) --
   * not the `.ts` source directly. Node's own type stripping is not on every CI job's Node (the
   * 20.19 floor in engines has none, and fails with ERR_UNKNOWN_FILE_EXTENSION), so relying on it
   * here would break that job. `print.ts`'s only non-`node:` import is `import type` (`PrintIo`,
   * `TraceSink` from `@tn3270/frontend`), which `esbuild`'s TS loader erases on sight, so the
   * output needs nothing beyond `node:` modules to run. The compiled file is imported by a
   * `pathToFileURL(...).href`, never a raw path: a raw Windows path like `D:\...` is not a valid
   * module specifier (ERR_UNSUPPORTED_ESM_URL_SCHEME on windows-latest).
   */
  it('the command\'s stdout does not reach this process -- or, transitively, a parent that spawned it', () => {
    const printSrc = readFileSync(fileURLToPath(new URL('../src/print.ts', import.meta.url)), 'utf8');
    const { code } = transformSync(printSrc, { loader: 'ts', format: 'esm' });
    const compiled = join(dir, 'print.compiled.mjs');
    writeFileSync(compiled, code);
    const script = join(dir, 'print-child.mjs');
    writeFileSync(script, `
      const { nodePrintIo } = await import(${JSON.stringify(pathToFileURL(compiled).href)});
      const sink = nodePrintIo.openCommand('echo leaked');
      sink.write('irrelevant to stdout');
      await sink.close();
      process.stdout.write('child done\\n');
    `);
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).not.toContain('leaked');
    expect(r.stdout).toContain('child done');
  });
});
