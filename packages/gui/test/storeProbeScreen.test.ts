/**
 * The screen-save checks' expectations (scripts/package-checks.mjs `savesScreen`,
 * `saveOutsideSandbox`) against the app's OWN save path: the real `ScreenSaver` over a real
 * `Session` replaying the checks' trace, writing through the real `nodePrintIo`. A check that
 * compared against a file or waited for a line the app never produces would fail only on CI,
 * after a whole package run (storeProbeHosts.test.ts's reasoning, for the host list).
 */
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Session } from '@tn3270/core';
import { nodePrintIo } from '@tn3270/node-files';
import { ScreenSaver, type ScreenSaveDeps } from '../src/screenSave.js';
import {
  SCREEN_FILE, SCREEN_GOLDEN, SCREEN_KEYS, TRACE, screenRefusedRe,
} from '../../../scripts/package-checks.mjs';

const replayed = (): Session => {
  const session = new Session({ connect: () => { throw new Error('replay must not open a socket'); } });
  session.replay(readFileSync(TRACE, 'utf8'));
  return session;
};

const saver = (session: Session, path: string, io: ScreenSaveDeps['io'], notices: string[]): ScreenSaver =>
  new ScreenSaver({
    source: session, io, chooseFile: async () => path, printOptions: () => ({}),
    notify: (m) => { notices.push(m); }, changed: () => {},
  });

describe('the screen-save checks expect what the app really writes and says', () => {
  it('SCREEN_GOLDEN is the text golden of the checks\' trace, and shows the wait: needle', () => {
    expect(basename(SCREEN_GOLDEN)).toBe(basename(TRACE).replace(/\.trace$/, '.txt'));
    const needle = /^wait:([^,]+),menu:save-screen$/.exec(SCREEN_KEYS)?.[1];
    expect(needle).toBeDefined();
    // The app's wait matches a whitespace-collapsed copy of the screen (main.ts waitForScreen).
    expect(readFileSync(SCREEN_GOLDEN, 'utf8').replace(/\s+/g, ' ')).toContain(needle!);
  });

  it('savesScreen: the app\'s save of the replayed trace, to a .txt, is SCREEN_GOLDEN byte for byte', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'probe-screen-'));
    try {
      const path = join(dir, 'user-data', SCREEN_FILE);
      mkdirSync(join(dir, 'user-data'));
      const notices: string[] = [];
      await saver(replayed(), path, nodePrintIo, notices).saveOnce();
      expect(notices).toEqual([]);
      expect(readFileSync(path, 'utf8')).toBe(readFileSync(SCREEN_GOLDEN, 'utf8'));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('saveOutsideSandbox: the sandbox\'s refusal is the notice the check waits for; another failure is not', async () => {
    const out = '/Users/runner/work/_temp/tn3270-store-probe-AbC123/screen-outside-XyZ789/screen.txt';
    for (const code of ['EPERM', 'EACCES']) {
      // A FAKE `openFile` with a HAND-WRITTEN message in Node's shape for a refused open
      // (`<CODE>: <text>, open '<path>'`). This pins ScreenSaver's notice prefix and the regex,
      // NOT which errno the macOS App Sandbox returns for the write: only the CI mac-sandbox
      // route measures that. (A real EACCES from a read-only directory was matched by the
      // packaged app on Linux, 2026-12-31, by hand; that is not the sandbox either.)
      const io: ScreenSaveDeps['io'] = {
        openFile: (p) => { throw Object.assign(new Error(`${code}: operation not permitted, open '${p}'`), { code }); },
      };
      const notices: string[] = [];
      await saver(replayed(), out, io, notices).saveOnce();
      expect(notices, code).toHaveLength(1);
      // main.ts's notify writes the message as its own stderr line.
      expect(`${notices[0]}\n`).toMatch(screenRefusedRe(out));
    }
    // A REAL failure that is not a refusal: the directory does not exist (ENOENT). It must not pass.
    const dir = mkdtempSync(join(tmpdir(), 'probe-screen-'));
    try {
      const missing = join(dir, 'no such dir', SCREEN_FILE);
      const notices: string[] = [];
      await saver(replayed(), missing, nodePrintIo, notices).saveOnce();
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatch(/^screen save failed: ENOENT/);
      expect(`${notices[0]}\n`).not.toMatch(screenRefusedRe(missing));
    } finally { rmSync(dir, { recursive: true, force: true }); }
    // `.` in the path is literal.
    expect("screen save failed: EPERM: operation not permitted, open '/aXb/screen.txt'\n").not.toMatch(screenRefusedRe('/a.b/screen.txt'));
  });
});
