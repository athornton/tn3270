import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * Guards the PASTE harness's invocation, which `npm test` cannot run -- `select-harness-flags.test.ts`'s
 * reasoning: a harness outside the fast gate is exempt from every change until somebody remembers
 * it, so the things whose absence would disable it SILENTLY are pinned here, as text.
 */
const guiDir = dirname(dirname(fileURLToPath(import.meta.url)));
const paste = readFileSync(join(guiDir, 'scripts', 'paste.mjs'), 'utf8');
const main = readFileSync(join(guiDir, 'src', 'main.ts'), 'utf8');
const seam = /async function maybeMiddle[\s\S]*?\n}\n/.exec(main)?.[0] ?? '';

describe('the paste harness', () => {
  it('prints its entry and refuses a stale dist/ or app/', () => {
    expect(paste).toMatch(/const main = guiMain\(\)/);
    expect(paste).toContain('console.log(`entry: ${guiMainLabel()}`)');
    expect(paste).toContain("staleness(main, ['gui', 'canvas'])");
  });

  it('keeps the three flags without which it hangs, and spreads them into the spawn', () => {
    const argv = /^const ARGV = \[[^\]]*\]/m.exec(paste);
    expect(argv, 'no ARGV list found in paste.mjs').not.toBeNull();
    expect(argv![0]).toContain("'-insecure'");
    expect(argv![0]).toContain("'--no-sandbox'");
    expect(argv![0]).toContain("'--disable-gpu'");
    expect(paste).toMatch(/spawn\(electron, \[main, \.\.\.ARGV, \.\.\.\(kase\.argv \?\? \[\]\)/);
  });

  it('drives the paste fake host and wires each case to the seam', () => {
    expect(paste).toContain('startHost({ screen: PASTE_SCREEN })');
    expect(paste).toMatch(/TN3270_GUI_MIDDLE:\s*kase\.middle/);
    expect(paste).toContain('keys: saw "HELLO TN3270"');
  });

  it('judges the host\'s records, and the overlay-off case expects none', () => {
    expect(paste).toMatch(/JSON\.stringify\(recs\) !== JSON\.stringify\(kase\.records\)/);
    expect(paste).toMatch(/argv: \['-nooverlaypaste'\], records: \[\]/);
  });

  it('lets a middle-only run quit', () => {
    // `quitIfKeysOnly`'s hang, for this seam: without it the run sits until the harness's timeout.
    expect(main).toMatch(/SEAM\.middle === '' && SEAM\.click === ''/);
  });

  it('presses with REAL middle-button events, and seeds CLIPBOARD before PRIMARY', () => {
    // A seam that sent `insertSelection` itself would skip the renderer's `mouseup` listener,
    // which nothing else reaches. The seed order: Electron's `writeText` writes PRIMARY too on
    // Linux, so the other order leaves both holding CLIPBOARD's text.
    expect(seam, 'no maybeMiddle in main.ts').not.toBe('');
    expect(seam).toMatch(/button: 'middle'/);
    expect(seam).toMatch(/type: 'mouseDown'[\s\S]*type: 'mouseUp'/);
    expect(seam).not.toContain('handleInsertSelection');
    const clip = seam.indexOf('clipboard.writeText(');
    const primary = seam.indexOf('clipboard.selection.writeText(MIDDLE_PRIMARY)');
    expect(clip).toBeGreaterThan(-1);
    expect(primary).toBeGreaterThan(clip);
    expect(primary).toBeLessThan(seam.indexOf("type: 'mouseDown'"));
  });

  it('drives Ctrl-Shift-V as a real keystroke, with the chord platform stated per case (2026-12-27)', () => {
    // The seam must type the chord, not send `paste-chord` itself: the renderer's `claimsPasteChord`
    // is what the cases judge. Blanked by default, so an inherited TN3270_GUI_CHORD_PLATFORM cannot
    // turn the Linux case into the macOS one.
    expect(seam).toMatch(/keyCode: 'V', modifiers: \['control', 'shift'\]/);
    expect(seam).not.toContain('paste-chord');
    expect(paste).toMatch(/TN3270_GUI_CHORD_PLATFORM: '',\s*\.\.\.\(kase\.env \?\? \{\}\)/);
    expect(paste.match(/env: \{ TN3270_GUI_CHORD_PLATFORM: 'darwin' \}/g)?.length).toBe(2);
    expect(main).toContain("process.env['TN3270_GUI_CHORD_PLATFORM'] === 'darwin' ? 'darwin' : process.platform");
  });
});
