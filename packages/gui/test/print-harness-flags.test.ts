import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Guards the PRINT harness's invocation, which `npm test` cannot run -- `paste-harness-flags.test.ts`'s
 * reasoning: a harness outside the fast gate is exempt from every change until somebody remembers
 * it, so the things whose absence would disable it SILENTLY are pinned here, as text.
 */
const guiDir = dirname(dirname(fileURLToPath(import.meta.url)));
const print = readFileSync(join(guiDir, 'scripts', 'print.mjs'), 'utf8');

describe('the print harness', () => {
  it('prints its entry and refuses a stale dist/ or app/', () => {
    expect(print).toMatch(/const main = guiMain\(\)/);
    expect(print).toContain('console.log(`entry: ${guiMainLabel()}`)');
    expect(print).toContain("staleness(main, ['gui', 'canvas'])");
  });

  it('keeps the three flags without which it hangs, and spreads them into the spawn', () => {
    const argv = /^const ARGV = \[[^\]]*\]/m.exec(print);
    expect(argv, 'no ARGV list found in print.mjs').not.toBeNull();
    expect(argv![0]).toContain("'-insecure'");
    expect(argv![0]).toContain("'--no-sandbox'");
    expect(argv![0]).toContain("'--disable-gpu'");
    expect(print).toMatch(/spawn\(electron, \[main, \.\.\.ARGV,/);
  });

  it('drives a fake host and clears every other seam before setting KEYS', () => {
    expect(print).toContain('startHost({ replies:');
    expect(print).toContain('keys: saw "HELLO TN3270"');
    expect(print).toMatch(/TN3270_GUI_REPLAY: '',\s*TN3270_GUI_SELECT: '',\s*TN3270_GUI_SHOT: '',\s*TN3270_GUI_CLICKS: ''/);
    expect(print).toMatch(/TN3270_GUI_TRANSFER: '',\s*TN3270_GUI_URL: '',\s*TN3270_GUI_CONNECT: ''/);
    expect(print).toMatch(/TN3270_GUI_CLICK: '',\s*TN3270_GUI_MIDDLE: '',\s*TN3270_GUI_SELX: ''/);
    expect(print).toMatch(/TN3270_GUI_KEYS:\s*kase\.keys/);
  });

  it('sets TN3270_GUI_SCREEN_PATH and TN3270_GUI_PRINT_CAPTURE only per case', () => {
    expect(print).toMatch(/TN3270_GUI_SCREEN_PATH:\s*screenPath/);
    expect(print).toMatch(/TN3270_GUI_PRINT_CAPTURE:\s*printCapture/);
    expect(print).toMatch(/kase\.screenPath === undefined \? '' :/);
    expect(print).toMatch(/kase\.printCapture === undefined \? '' :/);
  });

  it('clicks save-screen, save-screen-trace and print-screen by menu id', () => {
    expect(print).toContain('menu:save-screen');
    expect(print).toContain('menu:save-screen-trace');
    expect(print).toContain('menu:print-screen');
  });

  it('has the continuous case driving the host with a second reply screen', () => {
    const continuous = /label: 'Save Screen Contents Continuously[^']*'[\s\S]*?replies: \[TRACE_SCREEN_2\]/.exec(print);
    expect(continuous, 'no continuous case with replies: [TRACE_SCREEN_2]').not.toBeNull();
    expect(print).toMatch(/keys:\s*'wait:HELLO TN3270,x,menu:save-screen-trace,Enter,wait:SCREEN TWO,menu:save-screen-trace'/);
  });

  it('drives the chord case with the keys seam\'s own spelling, not a DOM code name', () => {
    expect(print).toContain("'wait:HELLO TN3270,Ctrl+Shift+P'");
    expect(print).not.toMatch(/KeyP|ControlLeft/);
  });

  it('removes its own scratch directory at the end', () => {
    expect(print).toMatch(/mkdtempSync\(join\(tmpdir\(\), 'tn3270-print-'\)\)/);
    expect(print).toMatch(/rmSync\(scratch, \{ recursive: true, force: true \}\)/);
  });
});
