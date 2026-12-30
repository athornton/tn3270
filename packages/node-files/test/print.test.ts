import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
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

  it('openFile(path, false) TRUNCATES: a second open starts over', async () => {
    const p = join(dir, 'a.txt');
    const first = nodePrintIo.openFile(p, false);
    first.write('x');
    await first.close();
    const second = nodePrintIo.openFile(p, false);
    second.write('y');
    await second.close();
    expect(readFileSync(p, 'utf8')).toBe('y');
  });

  it('openFile(path, true) APPENDS', async () => {
    const p = join(dir, 'b.txt');
    const first = nodePrintIo.openFile(p, true);
    first.write('x');
    await first.close();
    const second = nodePrintIo.openFile(p, true);
    second.write('y');
    await second.close();
    expect(readFileSync(p, 'utf8')).toBe('xy');
  });

  it('openFile on a missing directory throws synchronously, saying ENOENT', () => {
    // `w.openFile` promises a throw if the file cannot be opened (frontend's screenTrace.ts) --
    // not a rejection later, so `ScreenTraceWriter`'s constructor (which calls it synchronously
    // for an HTML header) sees the failure before it has even returned.
    expect(() => nodePrintIo.openFile(join(dir, 'missing-dir', 'x.txt'), false)).toThrow(/ENOENT/);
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
    // captured. `rev` produces "oops" from "spoo" at RUN time, so only captured stderr has it.
    const sink = nodePrintIo.openCommand('echo spoo | rev >&2; exit 1');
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
   * THIS TEST MUST BE ABLE TO FAIL. Spying on THIS process's `process.stdout.write` would not
   * do that: with stdio 'inherit' (the mutation below), the grandchild `sh -c echo leaked`
   * writes straight to fd 1 at the OS level, never through this process's `process.stdout.write`
   * method, so a spy on it stays silent whether or not the leak happens. Instead, a separate
   * NODE CHILD PROCESS runs `nodePrintIo.openCommand('echo leaked')` and this test captures that
   * child's own stdout: with 'inherit', the grandchild's fd 1 is the Node child's fd 1, which
   * `spawnSync`'s 'pipe' captures right here.
   */
  it('the command\'s stdout does not reach this process -- or, transitively, a parent that spawned it', () => {
    const script = join(dir, 'print-child.mjs');
    const printTs = fileURLToPath(new URL('../src/print.ts', import.meta.url));
    writeFileSync(script, `
      const { nodePrintIo } = await import(${JSON.stringify(printTs)});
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
