import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASES as GUI_CASES } from '../../gui/scripts/goldens.mjs';

/**
 * `browser-shot.mjs` is NOT in `npm test` or CI: it needs Xvfb, the gateway and a browser. This
 * reads it as TEXT and pins what makes its comparison mean something, as `browser-harness-flags`
 * does for `browser-keys.mjs`.
 */
const harness = readFileSync(
  join(dirname(dirname(fileURLToPath(import.meta.url))), 'scripts', 'browser-shot.mjs'), 'utf8');

describe('browser-shot.mjs', () => {
  it("keeps the first case's gateway argv exactly as it was before cases had their own", () => {
    // Before B3 it was ['--replay', trace, '--listen', '0', '127.0.0.1:3270'], one gateway for all.
    // The same argv still serves synthetic-ispf, so its comparison measures what it always did.
    expect(harness).toContain("const SERVER_ARGV = ['--replay', trace, '--listen', '0'];");
    expect(harness).toContain("const GATEWAY_HOST = '127.0.0.1:3270';");
    expect(harness).toContain("{ golden: 'synthetic-ispf', keys: '', serverArgv: [] },");
  });

  it("starts one gateway per case, with that case's flags before the host, and stops it", () => {
    // The gateway serves ONE font to every browser (-efont is a startup flag), so a case with its
    // own font cannot share the other case's gateway.
    expect(harness).toContain('spawn(process.execPath, [webMain, ...SERVER_ARGV, ...kase.serverArgv, GATEWAY_HOST])');
    expect(harness).toMatch(/for \(const kase of CASES\) \{\s*const gateway = startGateway\(kase\);/);
    expect(harness).toMatch(/finally \{\s*gateway\.server\.kill\(\);/);
    expect(harness).not.toMatch(/^const server = spawn/m);
  });

  it('has one -efont case, compared against a GUI golden drawn in the same font', () => {
    const efont = [...harness.matchAll(/\{ golden: '([^']+)', keys: '', serverArgv: \['-efont', '([^']+)'\] \}/g)]
      .map((m) => [m[1]!, m[2]!] as const);
    expect(efont).toEqual([['synthetic-ispf-font-3270-20', '3270-20']]);
    for (const [golden, font] of efont) {
      const gui = GUI_CASES.find((k) => k.name === golden);
      expect(gui, `no GUI case ${golden}`).toBeDefined();
      const argv = gui!.extraArgv ?? [];
      expect(argv[argv.indexOf('-efont') + 1], golden).toBe(font);
    }
  });

  it('judges a blank capture by its colours, not its byte count', () => {
    expect(harness).toContain("import { pngShape } from '../../gui/scripts/goldens.mjs';");
    expect(harness).toContain('shape.colours < 2');
    expect(harness).not.toMatch(/statSync\(shot\)\.size/);
  });
});
