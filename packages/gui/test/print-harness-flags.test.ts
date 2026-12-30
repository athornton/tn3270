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

  it('keeps the three flags without which it hangs, the model, and spreads them into the spawn', () => {
    const argv = /^const ARGV = \[[^\]]*\]/m.exec(print);
    expect(argv, 'no ARGV list found in print.mjs').not.toBeNull();
    expect(argv![0]).toContain("'-insecure'");
    expect(argv![0]).toContain("'--no-sandbox'");
    expect(argv![0]).toContain("'--disable-gpu'");
    expect(argv![0]).toContain("'-model', '3278-2-E'");
    expect(print).toMatch(/spawn\(electron, \[main, \.\.\.ARGV,/);
  });

  it('drives a fake host and clears every seam main.ts reads before setting KEYS', () => {
    expect(print).toContain('startHost({ replies:');
    for (const v of [
      'TN3270_GUI_SELECT', 'TN3270_GUI_SHOT', 'TN3270_GUI_SHOT_MS', 'TN3270_GUI_KEYS_MS',
      'TN3270_GUI_CLICKS', 'TN3270_GUI_SIZE', 'TN3270_GUI_TRANSFER', 'TN3270_GUI_TRANSFER_PATH',
      'TN3270_GUI_URL', 'TN3270_GUI_CONNECT', 'TN3270_GUI_CLICK', 'TN3270_GUI_MIDDLE',
      'TN3270_GUI_SELX', 'TN3270_GUI_CHORD_PLATFORM', 'TN3270_GUI_OPEN_LOG', 'TN3270_GUI_PROBE',
    ]) {
      expect(print, `${v} is not cleared`).toMatch(new RegExp(`${v}: ''`));
    }
    expect(print).toMatch(/TN3270_GUI_KEYS:\s*kase\.keys/);
    expect(print).toMatch(/TN3270_GUI_REPLAY:\s*kase\.replay \?\? ''/);
  });

  it('sets TN3270_GUI_SCREEN_PATH and TN3270_GUI_PRINT_CAPTURE only per case', () => {
    expect(print).toMatch(/TN3270_GUI_SCREEN_PATH:\s*screenPath/);
    expect(print).toMatch(/TN3270_GUI_PRINT_CAPTURE:\s*printCapture/);
    expect(print).toMatch(/kase\.screenPath === undefined \? '' :/);
    expect(print).toMatch(/kase\.printCapture === undefined \? '' :/);
  });

  it('waits for every wait: step, not just the first', () => {
    expect(print).toMatch(/kase\.keys\.split\(','\)\.filter\(\(s\) => s\.startsWith\('wait:'\)\)/);
    expect(print).toMatch(/keys: saw \$\{JSON\.stringify\(w\)\}/);
  });

  it('clicks save-screen, save-screen-trace and print-screen by menu id', () => {
    expect(print).toContain('menu:save-screen');
    expect(print).toContain('menu:save-screen-trace');
    expect(print).toContain('menu:print-screen');
  });

  it('types x before every once/print case, so each proves it captured the current screen', () => {
    expect(print.match(/'wait:HELLO TN3270,x,/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('proves a fresh capture, not a stale one, against a screen the host replaced', () => {
    expect(print).toContain("'wait:HELLO TN3270,x,Enter,wait:SCREEN TWO,menu:save-screen'");
    expect(print).toMatch(/expectText\(\[' SCREEN TWO'\]\)/);
  });

  it('drives BOTH continuous-save loss paths: an Erase/Write and a plain Write (checkLoss)', () => {
    expect(print).toContain('TRACE_SCREEN_2');
    expect(print).toContain('TRACE_WRITE_2');
    expect(print).toMatch(/replies:\s*\[TRACE_SCREEN_2\]/);
    expect(print).toMatch(/replies:\s*\[TRACE_WRITE_2\]/);
    expect(print).toMatch(/keys:\s*'wait:HELLO TN3270,x,menu:save-screen-trace,Enter,wait:SCREEN TWO,menu:save-screen-trace'/);
    expect(print).toMatch(/keys:\s*'wait:HELLO TN3270,x,menu:save-screen-trace,Enter,wait:WRITE TN3270,menu:save-screen-trace'/);
  });

  it('checks the trace and once files by exact equality, not merely substring', () => {
    const exact = print.match(/got === want \? \[\] :/g)?.length ?? 0;
    expect(exact, 'want exact-equality checks for once, once-fresh, both trace cases and replay').toBeGreaterThanOrEqual(5);
  });

  it('drives the chord case with the keys seam\'s own spelling, not a DOM code name', () => {
    expect(print).toContain("'wait:HELLO TN3270,x,Ctrl+Shift+P'");
    expect(print).not.toMatch(/KeyP|ControlLeft/);
  });

  it('asserts exactly one print: captured and, for the chord, no keys: clicked menu line', () => {
    expect(print.match(/print: captured/g)?.length).toBeGreaterThanOrEqual(2);
    expect(print).toMatch(/captures !== 1/);
    expect(print).toContain("out.includes('keys: clicked menu')");
  });

  it('checks every captured/saved HTML file against the same shape: DOCTYPE, HTML_FOOT, <pre, color:#', () => {
    expect(print).toMatch(/const HTML_FOOT = '<\/body>\\n<\/html>\\n'/);
    expect(print).toMatch(/got\.endsWith\(HTML_FOOT\)/);
    expect(print).toMatch(/got\.includes\('<pre'\)/);
    expect(print).toMatch(/function checkHtml/);
  });

  it('has a replay case against the Task 10 golden, satisfying the spec\'s "a replay and a fake host"', () => {
    expect(print).toMatch(/replay:\s*join\(repo, 'packages', 'fixtures', 'traces', 'vm370-logon-logoff\.trace'\)/);
    expect(print).toMatch(/join\(repo, 'packages', 'fixtures', 'print', 'vm370-logon-logoff\.txt'\)/);
    expect(print).toMatch(/kase\.replay === undefined \? await startHost/);
  });

  it('removes its own scratch directory on every path, including a thrown case', () => {
    expect(print).toMatch(/mkdtempSync\(join\(tmpdir\(\), 'tn3270-print-'\)\)/);
    expect(print).toMatch(/try \{\s*for \(const kase of CASES\)/);
    expect(print).toMatch(/\} finally \{[\s\S]*rmSync\(scratch, \{ recursive: true, force: true \}\);/);
  });
});
