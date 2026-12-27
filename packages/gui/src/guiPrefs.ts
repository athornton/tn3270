import { homedir } from 'node:os';
import { basename } from 'node:path';
import { DEFAULT_CODE_PAGE, resolveCodePage, type CodePage, type GeometrySetting } from '@tn3270/core';
import {
  absoluteForSave, argvToPrefs, loadPrefs, oversizeFlagValue, withSbcsCgcsgid, DEFAULT_SCHEME, GUI_PREF_KEYS,
  type PrefsFs, type SaveWhere,
} from '@tn3270/frontend';
import { MissingHostError, parseGuiArgs, UsageError, type GuiArgs } from './args.js';
import type { Appearance } from './viewScale.js';
import { DEFAULT_FONT, type FontName } from '@tn3270/canvas';

/**
 * `parseGuiArgs` for an argv that may have no host (a preferences file never has one; a dialog
 * launch has none): a `MissingHostError` alone is retried with a placeholder host, so every flag
 * is still checked. Any other error is the argv's own.
 */
function parseHostless(argv: readonly string[]): GuiArgs {
  try {
    return parseGuiArgs(argv);
  } catch (e) {
    if (!(e instanceof MissingHostError)) throw e;
    return parseGuiArgs([...argv, 'placeholder.invalid']);
  }
}

/**
 * The GUI's startup argv: `preferences.json`'s tokens, then the typed ones (defaults < file <
 * flags; spec 2026-11-24-preferences-store-design.md). The file's tokens are parsed ON THEIR OWN
 * first, so a bad value is reported against the file. Warnings go to `warn`.
 */
export function guiEffectiveArgv(
  typed: readonly string[], path: string, fs: PrefsFs, warn: (w: string) => void,
): string[] {
  let loaded;
  try {
    loaded = loadPrefs(path, GUI_PREF_KEYS, fs);
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  for (const w of loaded.warnings) warn(w);
  try {
    parseHostless(loaded.argv);
  } catch (e) {
    throw new UsageError(`${basename(path)}: ${(e as Error).message}`);
  }
  return [...loaded.argv, ...typed];
}

/**
 * What File -> Save Changed Options writes: the stored settings the startup argv sets (file and
 * flags), then the Model and Oversize menus' current choice, which `geometrySetting` holds.
 */
/** The Options menu's settings as they are now (B2 Part 2a). They replace argv's. */
export interface RuntimeOptions {
  /** The canonical scheme name. */
  readonly scheme: string;
  readonly highlightBold: boolean;
  readonly cursorColor: boolean;
  /** View -> Bigger/Smaller/Snap's scale (B2 Part 2b); undefined is Fit, saved as no key. */
  readonly scale?: number | undefined;
  /** View -> Appearance. Absent is treated as not set by the menu. */
  readonly appearance?: Appearance;
  /** View -> Font and Bigger/Smaller's current font (B3). Absent is treated as not set by the menu. */
  readonly efont?: FontName;
  /** Options -> Code Page's current page name (15c). Absent is treated as not set by the menu. */
  readonly codepage?: string;
  /** Options -> Overlay Paste (15d piece C1). Absent is treated as not set by the menu. */
  readonly overlayPaste?: boolean;
  /** Options -> Margined Paste (15d piece C1). Absent is treated as not set by the menu. */
  readonly marginedPaste?: boolean;
  /** Options -> Select URLs (15d piece C2). Absent is treated as not set by the menu. */
  readonly selectUrl?: boolean;
}

export function guiPrefsToSave(
  startupArgv: readonly string[], geometry: GeometrySetting | undefined, runtime?: RuntimeOptions,
  where: SaveWhere = { cwd: process.cwd(), env: process.env, home: homedir() },
): Record<string, unknown> {
  const prefs = argvToPrefs(startupArgv, GUI_PREF_KEYS);
  if (runtime !== undefined) {
    // The scheme only once it is not the built-in default, or argv had set one: a menu choice back
    // to the default must replace a saved `green`, not leave it.
    if (runtime.scheme !== DEFAULT_SCHEME || 'scheme' in prefs) prefs['scheme'] = runtime.scheme;
    // A bare key off is ABSENT, not false: there is no flag to turn it off, so absence is off.
    for (const [key, on] of [['highlightbold', runtime.highlightBold], ['cursorcolor', runtime.cursorColor]] as const) {
      if (on) prefs[key] = true;
      else delete prefs[key];
    }
    // The paste modes and Select URLs by the same rule. Overlay is saved INVERTED, as `nooverlaypaste`, because it
    // defaults on: the menu turning it back on must delete a saved key, not leave it.
    for (const [key, on] of [
      ['nooverlaypaste', runtime.overlayPaste === undefined ? undefined : !runtime.overlayPaste],
      ['marginedpaste', runtime.marginedPaste],
      ['selecturl', runtime.selectUrl],
    ] as const) {
      if (on === undefined) continue;
      if (on) prefs[key] = true;
      else delete prefs[key];
    }
  }
  if (runtime !== undefined) {
    // Fit is NO key, not `scale: undefined`: a `-scale 2` that Fit Window cleared must not come back.
    if (runtime.scale !== undefined) prefs['scale'] = runtime.scale;
    else delete prefs['scale'];
    if (runtime.appearance !== undefined && (runtime.appearance !== 'system' || 'appearance' in prefs)) {
      prefs['appearance'] = runtime.appearance;
    }
    // The font by the scheme's rule: only once it is not the built-in default, or argv had set one,
    // so a menu choice back to 3270 replaces a saved `3270gt16` instead of leaving it.
    if (runtime.efont !== undefined && (runtime.efont !== DEFAULT_FONT || 'efont' in prefs)) {
      prefs['efont'] = runtime.efont;
    }
    // The code page by the scheme's rule: only once it is not the built-in default, or argv (or
    // its `-charset` alias, folded into `codepage` by `argvToPrefs`) had set one, so a menu choice
    // back to bracket replaces a saved page instead of leaving it.
    if (runtime.codepage !== undefined && (runtime.codepage !== DEFAULT_CODE_PAGE.name || 'codepage' in prefs)) {
      prefs['codepage'] = runtime.codepage;
    }
  }
  if (geometry !== undefined) {
    if (geometry.model !== undefined) prefs['model'] = geometry.model;
    prefs['oversize'] = oversizeFlagValue(geometry.oversize);
    if (prefs['oversize'] === 'none' && !('oversize' in argvToPrefs(startupArgv, GUI_PREF_KEYS))) {
      delete prefs['oversize'];   // still the built-in default, and never set: leave it out
    }
  }
  // A relative `-hostsfile` is saved ABSOLUTE, against the saving launch's working directory (15b,
  // spec item 18): a later launch from Finder or the Start menu starts in another directory and
  // would look for a different file. A value whose expansion (with `where`'s env and home) is
  // absolute, such as `~/x` or `$HOME/x`, is kept as typed (`absoluteForSave`).
  const hostsFile = prefs['hostsfile'];
  if (typeof hostsFile === 'string') prefs['hostsfile'] = absoluteForSave(hostsFile, where);
  return prefs;
}

/** The model the startup argv names, for the Connect dialog's default; undefined if none or unparseable. */
export function startupModel(argv: readonly string[]): string | undefined {
  try {
    return parseHostless(argv).model;
  } catch {
    return undefined;   // the dialog's own submit reports a bad command line
  }
}

/**
 * `-noother` from the startup argv, for the startup Connect dialog, which opens before any
 * `GuiArgs` exists (spec 2026-12-02-host-list-design.md, item 14). Off when absent or the argv
 * does not parse, as `startupModel`.
 */
export function startupNoOther(argv: readonly string[]): boolean {
  try {
    return parseHostless(argv).noOther === true;
  } catch {
    return false;
  }
}

/**
 * Options -> Code Page's pick (15c): the clicked name resolved against the registry, with
 * `-sbcscgcsgid`'s override folded in the same way `-codepage`'s own startup value gets it
 * (`buildSession`, args.ts) -- x3270 reapplies sbcsCgcsgid on every codepage_init
 * (codepage.c:152-154). Pulled out of `main.ts`'s `onCodePage` (mutation 8, Task 9) so this piece
 * of it can be unit-tested: `main.ts` itself has no unit tests, and the menu click's `name` is
 * never a bad one (it comes only from `codePageItems`'s own `CODE_PAGE_MENU` entries).
 */
export function menuPickPage(name: string, sbcsCgcsgid: number | undefined): CodePage {
  return withSbcsCgcsgid(resolveCodePage(name), sbcsCgcsgid)!;
}

/**
 * The appearance the startup argv names, for the Connect dialog, which is shown before any session
 * exists; undefined if none or unparseable, as `startupModel`.
 */
export function startupAppearance(argv: readonly string[]): Appearance | undefined {
  try {
    return parseHostless(argv).appearance;
  } catch {
    return undefined;
  }
}

/**
 * The `-hostsfile` the startup argv names (spec 2026-12-02 item 3), from a launch with a host or
 * without one: `parseGuiArgs` gives no args for a hostless argv, so this goes through
 * `parseHostless`, as `startupModel` does.
 *
 * UNLIKE `startupModel` IT DOES NOT SWALLOW A PARSE ERROR. main calls it only after `planStartup`
 * answered 'session' or 'dialog', so the argv parses; were it ever to fail, `undefined` would read
 * the DEFAULT file in place of the one the user named, with no word said. main's caller catches the
 * throw and reports it through `fail` (a throw left to propagate out of `app.whenReady()` is an
 * unhandled rejection that leaves the window open and the process hung).
 */
export function startupHostsfile(argv: readonly string[]): string | undefined {
  return parseHostless(argv).hostsFile;
}
