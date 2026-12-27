import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');

/*
  THE GUI'S WARNINGS GO TO THE STATUS LINE, NOT THE ERROR PAINTER, 2026-12-27. Paste and cut
  warnings (and a URL that would not open) were sent over `error-message`: the renderer's `onError`
  blacked the screen out and cleared the selection, and the frame `send()` posts right after them
  cleared it again at once, so nobody could read one. They now go over `status-notice`, which the
  preload hands to the renderer's `onNotice`. A SOURCE PIN because vitest cannot load `main.ts`
  (it imports Electron); `mouseActions.test.ts` and `insertSelection.test.ts` cover that the
  `warn` dep is called, and this is what that dep does in main.
*/
describe('the GUI routes warnings to status-notice', () => {
  it('every warn: callback in main sends status-notice, and none sends error-message', () => {
    const main = code('../src/main.ts');
    const warns = [...main.matchAll(/warn:\s*\(m\)\s*=>\s*\{\s*win\.webContents\.send\('([\w-]+)',\s*m\);\s*\}/g)]
      .map((m) => m[1]);
    // pasteDeps (both pastes), handleCut, openUrl.
    expect(warns).toEqual(['status-notice', 'status-notice', 'status-notice']);
    expect(main, 'no warn: may route to the error painter').not.toMatch(/warn:[^\n]*'error-message'/);
  });
  it('the paste and cut paths are the ones that use it', () => {
    const main = code('../src/main.ts');
    expect(main).toMatch(/const pasteDeps = \(\): PasteDeps => \(\{[\s\S]{0,200}warn:\s*\(m\)\s*=>\s*\{\s*win\.webContents\.send\('status-notice'/);
    expect(main).toMatch(/handleCut\(action, \{[\s\S]{0,100}warn:\s*\(m\)\s*=>\s*\{\s*win\.webContents\.send\('status-notice'/);
  });
  it('the preload exposes onNotice on status-notice, and the renderer subscribes it', () => {
    expect(code('../src/preload.cts')).toMatch(/onNotice:[\s\S]{0,200}ipcRenderer\.on\('status-notice'/);
    expect(code('../../canvas/src/renderer.ts')).toMatch(/window\.tn3270\.onNotice\?\.\(/);
  });
});
