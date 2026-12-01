import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { CASES } from '../scripts/goldens.mjs';

/**
 * Guards the screenshot harness's invocation, which `npm test` cannot run.
 *
 * `pty-smoke.py` sat at 1 of 12 for two days when TLS went on by default, because a harness
 * outside the fast gate is exempt from every change until somebody remembers it. The lesson
 * generalises, so this reads the script as TEXT and pins the things whose absence would
 * disable it silently. `packages/tui/test/harness-flags.test.ts` does the same for the two
 * older harnesses; keep them together in spirit if not in file.
 */
const guiDir = dirname(dirname(fileURLToPath(import.meta.url)));
const shot = readFileSync(join(guiDir, 'scripts', 'shot.mjs'), 'utf8');

describe('the screenshot harness', () => {
  it('runs guiMain() and prints which entry it tested, and refuses a stale dist/ or app/', () => {
    // Without the print, a run against the bundle and a run against dist would look identical
    // in the log, and a typo in TN3270_GUI_MAIN that silently fell back to dist would report the
    // bundle as proven. `xvfb.mjs`'s `staleness()` is the shared check `keys.mjs`, `clicks.mjs`
    // and `transfer.mjs` also use; `xvfbStaleness.test.ts` pins its own mechanics.
    expect(shot).toMatch(/const main = guiMain\(\)/);
    expect(shot).toContain('console.log(`entry: ${guiMainLabel()}`)');
    expect(shot).toContain("staleness(main, ['gui', 'canvas'])");
  });

  it('keeps -insecure in the argv it runs the client with', () => {
    // Mandatory even though these runs replay a trace and open no socket: the moment anyone
    // points this at a real host, default-on TLS against plaintext Hercules does not fail,
    // it HANGS.
    const argv = /^const ARGV = \[[^\]]*\]/m.exec(shot);
    expect(argv, 'no ARGV list found in shot.mjs').not.toBeNull();
    expect(argv![0]).toContain("'-insecure'");
  });

  it('keeps --disable-gpu, without which a headless capture HANGS', () => {
    const argv = /^const ARGV = \[[^\]]*\]/m.exec(shot);
    expect(argv![0]).toContain("'--disable-gpu'");
    expect(argv![0]).toContain("'--no-sandbox'");
  });

  it('actually spreads that argv into the process it spawns', () => {
    // Without this half, ARGV could keep saying -insecure while nothing passed it, and the
    // test above would stay green over a harness that hangs.
    expect(shot).toMatch(/spawnSync\(electron, \[main, \.\.\.ARGV/);
  });

  it('takes its goldens from a REPLAYED TRACE, never from a live logon', () => {
    // Goldens live in git forever. A live capture can contain a typed password, and cannot
    // be reproducible if the host paints a clock -- TK5's VTAM panel does exactly that.
    expect(shot).toContain('TN3270_GUI_REPLAY: kase.trace');
    // The trace paths moved with CASES into goldens.mjs (B3 Task 12); goldens.test.ts pins that each
    // one is a committed file under packages/fixtures/traces.
    expect(CASES.length).toBeGreaterThan(0);
    expect(CASES.every((k) => k.trace.endsWith('.trace'))).toBe(true);
  });

  it('refuses to accept a blank capture as a pass', () => {
    // A renderer that throws still produces a perfectly valid, perfectly black PNG, which
    // would then match itself forever. Both guards must stay.
    expect(shot).toMatch(/rendererErrors\.length > 0/);
    expect(shot).toMatch(/looks blank/);
  });

  it('compares the RAW BITMAP hash, not the encoded PNG', () => {
    // The PNG encoder is not covered by the determinism argument and can change between
    // Electron versions; comparing the file would break on an upgrade and train people to
    // run --update without looking.
    expect(shot).toContain('.sha256');
    expect(shot).not.toMatch(/readFileSync\([^)]*\.png[^)]*\)\s*\.equals/);
  });

  it('does not re-enable image smoothing anywhere', () => {
    // That single line would make every golden unreproducible.
    expect(shot).not.toContain('imageSmoothingEnabled = true');
  });

  it("threads a case's extraArgv into the process it spawns", () => {
    // Without this, the green golden would be captured with the DEFAULT scheme and would
    // quietly re-baseline to the wrong palette on the next --update. `npm test` cannot see
    // that; this file is the only thing standing between it and a silent wrong baseline.
    expect(shot).toMatch(/\.\.\.\(kase\.extraArgv \?\? \[\]\)/);
    // The cases moved to goldens.mjs (B3 Task 12), so this reads the green case's argv from the
    // module itself rather than matching text.
    expect(CASES.find((k) => k.name === 'synthetic-ispf-green')?.extraArgv).toEqual(['-scheme', 'green']);
  });

  it('defaults a case s keys to empty rather than inheriting the shell s', () => {
    /**
     * `?? ''` IS A PRIVACY GUARD, not a tidiness one: this env is inherited from the operator's
     * shell, and a stray `TN3270_GUI_KEYS` there would type into every golden that did not ask for
     * keys -- silently changing what the baseline photographs.
     *
     * THE SECOND HALF OF THIS TEST WAS DELETED WITH THE KEYPAD GOLDEN, 2026-10-06. It asserted
     * that some case set `keys: 'Ctrl+K'`, because the keypad golden showed a keypad ONLY by
     * asking for that chord -- hardcoding `''` would have let the next `--update` re-baseline it to
     * a keypad-less screen identical to the first case's, passing forever while checking nothing.
     * That golden is gone: `Ctrl+K` now opens a separate window, which `capturePage()` here does
     * not photograph, so no surviving case uses `keys` at all.
     *
     * THE THREADING IS STILL PINNED, through `kase.keys` rather than a literal, so a case that
     * needs keys in future gets them -- and the privacy half, which was always the more important
     * of the two, is unchanged.
     */
    expect(shot).toMatch(/TN3270_GUI_KEYS:\s*kase\.keys \?\? ''/);
  });

  it('gives every run a fresh private --user-data-dir, and removes it', () => {
    // MEASURED 2026-12-01: a preferences.json of {"scheme":"green"} in the profile turned the
    // default case's hash into the green golden's. Without a private profile, the operator's own
    // saved scheme, scale or efont would be photographed into every golden on --update.
    expect(shot).toContain('const profile = mkdtempSync(join(tmpdir(), `tn3270-shot-${kase.name}-`));');
    expect(shot).toMatch(/spawnSync\(electron, \[main, \.\.\.ARGV, `--user-data-dir=\$\{profile\}`,/);
    // Retried and caught: Chromium helpers can still be writing into the profile just after
    // spawnSync returns, and a cleanup race must not crash the harness instead of printing FAIL.
    expect(shot).toMatch(/rmSync\(profile, \{ recursive: true, force: true/);
    expect(shot).toContain('note: could not remove ${profile}');
  });

  it('FAILS on a missing golden instead of writing it, unless --update', () => {
    // It used to write a missing golden and report `updated`, so a golden left uncommitted was
    // written fresh on the CI runner and passed without comparing anything.
    expect(shot).not.toMatch(/update \|\| !existsSync/);
    expect(shot).toContain('no golden at ${goldenHash}');
    expect(shot.match(/copyFileSync\(shot, goldenPng\)/g)).toHaveLength(1);
    expect(shot).toMatch(/if \(update\) \{\s*copyFileSync\(shot, goldenPng\);/);
  });

  it('judges blankness and size from the decoded PNG, not from its byte count', () => {
    // MEASURED: blank captures are 723 bytes at 400x200 and 5,210 at 1440x800; the real 3270gt8
    // screen is 1,114. No byte floor separates those; one colour versus several does.
    expect(shot).toContain('pngShape(shot)');
    expect(shot).toContain('shape.colours < 2');
    expect(shot).toContain('!== kase.size');
    expect(shot).not.toMatch(/statSync\(shot\)\.size/);
  });
});
