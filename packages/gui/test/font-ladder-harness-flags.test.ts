import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Guards the FONT-LADDER harness's invocation, which `npm test` cannot run.
 *
 * Same reasoning as its siblings (`transfer-harness-flags.test.ts` has the whole argument): a
 * harness outside the fast gate is exempt from every change until somebody remembers it. This reads
 * `font-ladder.mjs` as TEXT and pins the things whose absence would make it pass while proving
 * nothing: an argv the goldens were not taken with, the operator's own preferences, the operator's
 * screen instead of the one its expected lines are worked for, a golden it wrote itself, or a
 * process left behind.
 */
const guiDir = dirname(dirname(fileURLToPath(import.meta.url)));
const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const harness = readFileSync(join(guiDir, 'scripts', 'font-ladder.mjs'), 'utf8');
/** Comments stripped, for the absences: the harness's prose names what it must not do. */
const code = strip(harness);
const shot = readFileSync(join(guiDir, 'scripts', 'shot.mjs'), 'utf8');
const xvfbCode = strip(readFileSync(join(guiDir, 'scripts', 'xvfb.mjs'), 'utf8'));
/** The inside of a script's `const ARGV = [...]` line. */
const argvOf = (src: string): string | undefined => /^const ARGV = \[([^\]]*)\]/m.exec(src)?.[1];

describe('the font-ladder harness', () => {
  it('runs guiMain(), prints which entry it tested, and refuses a stale dist/ or app/', () => {
    expect(harness).toMatch(/const main = guiMain\(\)/);
    expect(harness).toContain('console.log(`entry: ${guiMainLabel()}`)');
    expect(harness).toContain("staleness(main, ['gui', 'canvas'])");
  });

  it("launches with shot.mjs's argv exactly, because the goldens it compares are shot.mjs's", () => {
    const mine = argvOf(harness);
    expect(mine, 'no ARGV list found in font-ladder.mjs').toBeDefined();
    expect(mine).toBe(argvOf(shot));
    expect(code).toMatch(/spawn\(electron, \[main, \.\.\.ARGV, `--user-data-dir=\$\{userData\}`, HOST\]/);
  });

  it('gives every launch its own throwaway userData directory', () => {
    // A saved `efont` or `scale` in the operator's own preferences would move every expected line.
    expect(code).toMatch(/const userData = mkdtempSync\(join\(tmpdir\(\), 'tn3270-font-ladder-'\)\)/);
  });

  it("replays each case's trace with its keys, and clears the seams a shell could leak in", () => {
    expect(code).toMatch(/TN3270_GUI_REPLAY: kase\.trace/);
    expect(code).toContain("'synthetic-ispf-like.trace'");
    expect(code).toContain("'synthetic-apl-glyphs.trace'");
    expect(code).toMatch(/TN3270_GUI_KEYS: kase\.keys/);
    for (const seam of ['CLICKS', 'SELECT', 'TRANSFER', 'URL', 'SIZE', 'CONNECT']) {
      expect(code).toContain(`TN3270_GUI_${seam}: ''`);
    }
  });

  it('runs on its own 1280x1024 Xvfb, the screen its hand-worked ladder is for', () => {
    expect(code).toContain("const SCREEN = '1280x1024x24'");
    expect(code).toMatch(/await privateDisplay\(SCREEN\)/);
    expect(code).toMatch(/process\.env\.DISPLAY = x\.display/);
    expect(xvfbCode).toMatch(/export async function privateDisplay\(screen\)/);
    expect(xvfbCode).toContain("'-displayfd', '3'");
  });

  it('compares with committed goldens of the font switched to, and never writes one', () => {
    // The goldens are Task 12's, named and sized there: imported, never copied.
    expect(code).toContain("import { CASES as GOLDENS, GOLDEN_DIR, pngShape } from './goldens.mjs';");
    expect(code).toContain("golden: 'synthetic-ispf-font-3270gt16'");
    expect(code).toContain("golden: 'synthetic-ispf-font-3270-20'");
    // APL in a font without it, after a switch: the filled atlas reached through GE cells.
    expect(code).toContain("golden: 'synthetic-apl-font-3270gt24'");
    // The golden's trace is the case's, so an APL golden is never judged against the ISPF replay.
    expect(code).toContain('golden.trace !== kase.trace');
    expect(code).not.toMatch(/copyFileSync|writeFileSync/);
    expect(code).toContain('this harness never creates one');
  });

  it('witnesses spec item 10: a message up refuses the View commands, and Save writes the chosen font', () => {
    expect(code).toContain("'menu:save-options'");
    expect(code).toContain("'view-refused: a message is shown'");
    expect(code).toContain("'keys: clicked menu font:3270gt16 checked=false (font:3270-20 checked)'");
    // The refusal line is in the compared transcript, not only echoed.
    expect(code).toContain('/^(view|view-refused|keys|prefs): /');
    expect(code).toContain("prefs: { efont: '3270-20' }");
  });

  it('kills by process group and checks it is empty, never by name', () => {
    expect(code).toMatch(/detached: true/);
    expect(code).toMatch(/process\.kill\(-child\.pid, 'SIGKILL'\)/);
    expect(code).toMatch(/groupEmpty\(child\.pid\)/);
    expect(code).toMatch(/await x\.stop\(\)/);
    expect(code).not.toMatch(/pkill|killall/);
  });
});
