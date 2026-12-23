#!/usr/bin/env node
/**
 * c3270-style terminal front end.
 *
 * Process wiring only: the command line is parsed in args.ts, the screen lives in app.ts. See
 * docs/superpowers/specs/2026-08-19-tui-and-color-design.md.
 */

import type { Readable, Writable } from 'node:stream';
import {
  resolveTerminalType, resolveAlternateSize, ConnectCanceledError, TerminalTypeError, type Session,
} from '@tn3270/core';
import {
  absoluteForSave, answerInfoFlag, argvToPrefs, monoModelNotice, defaultSession, loadPrefs, nodePrefsFs, savePrefs,
  OVERSIZE_USAGE, TLS_USAGE, TUI_PREF_KEYS, describeTlsError, entryArgv, hostsFilePath, hostsMessage, loadHostsFile,
  lookupHost, nodeHostsFs, type HostEntry, type HostsFs, type HostsLoad, type PrefsFs, type SaveWhere,
} from '@tn3270/frontend';
import { homedir } from 'node:os';
import { basename, join, posix, win32 } from 'node:path';
import { nodeTransferFiles, isMain } from '@tn3270/node-files';
import { App, type HostProcess } from './app.js';
import { layout, measureTerminal, type Geometry } from './render.js';
import { parseArgs, UsageError, type TuiArgs } from './args.js';
import { promptConnect } from './connectPrompt.js';

// The command line lives in args.ts (so the no-host prompt can parse without a cycle through this
// file); re-exported so callers that import it from here keep working.
export { parseArgs, UsageError } from './args.js';
export type { TuiArgs } from './args.js';

/**
 * The banner. It has to say how to get out: Ctrl-C is the Clear AID here, which is
 * what a 3270 user needs but also exactly what everyone reaches for to quit -- so
 * an undocumented Ctrl-] would strand a first-time user in a terminal that ignores
 * every instinct they have.
 *
 * Shown one of TWO ways, never both. Given a spare row the renderer draws it above
 * the screen, where it STAYS; the user asked for that because the transient line
 * "goes by too quickly to see". With no spare row it is printed here instead,
 * before raw mode and before the alternate screen buffer, which is the only way a
 * short terminal learns Ctrl-] at all.
 */
export const BANNER = 'tn3270: Ctrl-] or Ctrl-Q quits, Ctrl-C is Clear, Ctrl-R is Reset';

/** The real terminal's size, read when called -- never captured. 0 for an unknown dimension. */
function processTerminal(): Geometry {
  return { rows: process.stdout.rows ?? 0, cols: process.stdout.columns ?? 0 };
}

/**
 * Builds the session `run()` connects, from a parsed `TuiArgs` -- the CLI's `buildSession`,
 * extracted for the same reason: so a test drives this code rather than a copy of it.
 *
 * Geometry mode unless `--terminal-type` was given (a raw string `resolveGeometry` cannot
 * interpret as a model). The `auto` measure reads the terminal AT CALL TIME, through
 * `terminal`, which `Session` calls at every connect and reconnect: a resize between them is
 * what the next connect sees. `terminal` is injected only so a test can resize a terminal that
 * is not the test runner's.
 */
export function buildSession(args: TuiArgs, terminal: () => Geometry = processTerminal): Session {
  if (args.terminalType !== undefined) {
    // Built once and passed to both resolvers, so the ttype string and the geometry
    // can never come from different readings of the same arguments.
    const typeOpts = {
      ...(args.model !== undefined ? { model: args.model } : {}),
      terminalType: args.terminalType,
    };
    return defaultSession(
      resolveTerminalType(typeOpts), args.tls, resolveAlternateSize(typeOpts),
      args.tn3270e, args.bindImage, args.bindLimit, args.devname, args.ddm, undefined, args.codePage, args.mono,
    );
  }
  return defaultSession(
    undefined, args.tls, undefined, args.tn3270e, args.bindImage, args.bindLimit,
    args.devname, args.ddm,
    {
      setting: {
        ...(args.model !== undefined ? { model: args.model } : {}),
        oversize: args.oversize ?? { kind: 'none' },
      },
      measure: () => measureTerminal(terminal()),
    },
    args.codePage, args.mono,
  );
}

/**
 * Build the session and make the FIRST connect, saying any geometry notice on `stderr` -- split
 * out of `run()` so a test can see that write happen, with an injected stream, rather than trust
 * it. Requires `args.host`.
 *
 * The notice (an `auto` that fell back to the model) is written HERE, before `App.start()` opens
 * the alternate screen, so it stays in the normal buffer -- there on quitting and in scrollback.
 * The App flashes it on screen too, and handles every later reconnect's itself.
 *
 * `entry` is the ibm_hosts entry `args` was resolved through, if any (spec
 * 2026-12-02-host-list-design.md). The connect is then that entry's in two ways:
 * - a TLS failure is reworded with the `'hostsfile'` remedy (item 9). The error from `tcpConnect`
 *   carries the command-line wording ("use -insecure"), which an entry does not obey. The code is
 *   kept, so the prompt can describe it again. A cancel is not a failure and passes through.
 * - a login string gets item 15's notice, written here beside the geometry notice and for the same
 *   reason (item 19). Every later connect is the App's reconnect to the same host, so it is said
 *   once per launch.
 */
export async function connectFirst(
  args: TuiArgs, stderr: { write(text: string): unknown }, terminal: () => Geometry = processTerminal,
  entry?: HostEntry,
): Promise<Session> {
  if (args.host === undefined) throw new UsageError('connectFirst needs a host');
  const session = buildSession(args, terminal);
  const port = args.port ?? 23;
  // The LU list travels with the CONNECTION, not the session: it came from the host
  // argument, and `ConnectOptions` is where a per-host setting belongs. `tn3270e` went
  // to the constructor because it is a process-wide flag here — the TUI takes
  // one host for its lifetime, so the two routes cannot disagree.
  try {
    await session.connect(args.host, port,
      args.lus !== undefined && args.lus.length > 0 ? { lus: args.lus } : {});
  } catch (err) {
    const code = err instanceof Error ? (err as { code?: unknown }).code : undefined;
    if (entry === undefined || args.tls?.kind !== 'tls' || typeof code !== 'string'
      || err instanceof ConnectCanceledError) throw err;
    throw Object.assign(
      new Error(describeTlsError(code, args.host, port, 'hostsfile', entry.name), { cause: err }), { code });
  }
  if (session.lastGeometryNotice !== undefined) {
    stderr.write(`${session.lastGeometryNotice}\n`);
  }
  if (entry?.login !== undefined) {
    stderr.write(`ibm_hosts: login actions for ${entry.name} not run (not supported yet)\n`);
  }
  return session;
}

/**
 * `interactive` is the terminal to prompt on when no host was given -- passed only when stdin and
 * stdout are BOTH terminals (the `isMain` block), so a script or a pipe with no host still gets the
 * usage error and exit 2, and never meets a prompt. It is a parameter of `run`, not a field of
 * `HostProcess`: the App never needs it. Spec 2026-11-08-tui-connect-prompt-design.md.
 *
 * Resolves 1 (after `host.exit(1)`) when the user quits the prompt: nothing was connected.
 */
/** The TUI's usage line: every flag `parseArgs` accepts (a test checks it). */
export const USAGE = `usage: tn3270 [-model M] [--terminal-type T] [--colors N] [-scheme S] `
  + `[-tn3270e on|off] [-bind-image on|off] [-bind-limit on|off] [-ddm on|off] [-devname NAME] `
  + `[-codepage|-charset NAME] [-sbcscgcsgid N] [-mono] [-highlightbold] [-visualbell] [-nomouse] [-hostsfile PATH] [-save] `
  + `${OVERSIZE_USAGE} ${TLS_USAGE} [prefix:][LU,LU@]host[:port]`;

/**
 * Where the TUI's preferences live (spec 2026-11-24-preferences-store-design.md section 1):
 * `$XDG_CONFIG_HOME/tn3270/tui.json`, else `~/.config/tn3270/tui.json`; `%APPDATA%\tn3270` on Windows.
 */
export function tuiPrefsPath(
  env: Readonly<Record<string, string | undefined>>, platform: string, home: string,
): string {
  // THE PATH RULES OF `platform`, NOT OF THE HOST: `node:path`'s `join` is the host's, so on a
  // Windows runner the Linux case came out `\\x\\tn3270\\tui.json` (CI, red since 2026-11-24).
  if (platform === 'win32') {
    return win32.join(env['APPDATA'] ?? win32.join(home, 'AppData', 'Roaming'), 'tn3270', 'tui.json');
  }
  const xdg = env['XDG_CONFIG_HOME'];
  return posix.join(xdg !== undefined && xdg !== '' ? xdg : posix.join(home, '.config'), 'tn3270', 'tui.json');
}

/** The real preferences file, for the entry point. Tests pass their own or none. */
export function realTuiPrefs(): { readonly path: string; readonly fs: PrefsFs } {
  return { path: tuiPrefsPath(process.env, process.platform, homedir()), fs: nodePrefsFs };
}

/**
 * Where `hostsFilePath` looks for `ibm_hosts` and how it reads it (spec 2026-12-02-host-list-design.md
 * item 3): the default directory, the expansion inputs and the filesystem, all injected so a test
 * never reads a developer's own file.
 */
export interface TuiHostsSource {
  readonly defaultDir: string;
  readonly fs: HostsFs;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
  readonly cwd: string;
}

/** The directory `tui.json` is in, which is where the default `ibm_hosts` lives (item 3). */
export function tuiHostsDir(
  env: Readonly<Record<string, string | undefined>>, platform: string, home: string,
): string {
  // `platform`'s path rules, as `tuiPrefsPath` itself uses, not the host's.
  const file = tuiPrefsPath(env, platform, home);
  return platform === 'win32' ? win32.dirname(file) : posix.dirname(file);
}

/** The real hosts file, for the entry point. Tests pass their own or none. */
export function realTuiHosts(): TuiHostsSource {
  const home = homedir();
  return {
    defaultDir: tuiHostsDir(process.env, process.platform, home), fs: nodeHostsFs,
    env: process.env, home, cwd: process.cwd(),
  };
}

/**
 * Reads the hosts file once (item 4): `-hostsfile` if given, else the default. With no source,
 * nothing is read and there is no list. `undefined` means the same thing as an empty list.
 */
export function loadTuiHosts(
  hostsFile: string | undefined, source: TuiHostsSource | undefined,
): HostsLoad | undefined {
  if (source === undefined) return undefined;
  return loadHostsFile(source.fs, hostsFilePath({
    ...(hostsFile !== undefined ? { explicit: hostsFile } : {}),
    defaultDir: source.defaultDir, env: source.env, home: source.home, cwd: source.cwd,
  }));
}

/**
 * The positional host, resolved through ibm_hosts once (items 6 and 8; spec "Resolution").
 * - With no host, or a host that is not bare or matches nothing, returns `parsed` itself.
 * - On a match, re-parses `entryArgv(argv, entry, parsed.hostIndex)`. A plaintext entry then needs
 *   no `-insecure`, and its TLS-verification flags are dropped. An `L:` entry under the command
 *   line's `-insecure` meets the parser's existing refusal.
 * - A refusal is prefixed by the entry's name (item 2), because the user typed the name and not
 *   its target.
 */
export function resolvePositional(
  argv: readonly string[], parsed: TuiArgs, entries: readonly HostEntry[],
): { readonly args: TuiArgs; readonly entry?: HostEntry } {
  if (parsed.hostIndex === undefined) return { args: parsed };
  const entry = lookupHost(entries, argv[parsed.hostIndex]!);
  if (entry === undefined) return { args: parsed };
  try {
    return { args: parseArgs(entryArgv(argv, entry, parsed.hostIndex)), entry };
  } catch (e) {
    if (e instanceof UsageError) throw new UsageError(`${entry.name}: ${e.message}`);
    throw e;
  }
}

/**
 * The argv the parser sees: the preferences file's tokens, then the typed ones (defaults < file <
 * flags). Warnings go to `stderr`; a bad file is a UsageError naming it. Exported for tests.
 */
export function effectiveArgv(
  typed: readonly string[], stderr: { write(t: string): unknown },
  prefs: { readonly path: string; readonly fs: PrefsFs } | undefined,
): string[] {
  if (prefs === undefined) return [...typed];
  let loaded;
  try {
    loaded = loadPrefs(prefs.path, TUI_PREF_KEYS, prefs.fs);
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  for (const w of loaded.warnings) stderr.write(`${w}\n`);
  // The file's tokens parsed ON THEIR OWN first, so a bad value is reported against the file
  // rather than against the command line it is prepended to.
  try {
    parseArgs(loaded.argv);
  } catch (e) {
    throw new UsageError(`${basename(prefs.path)}: ${(e as Error).message}`);
  }
  return [...loaded.argv, ...typed];
}

/**
 * What `-save` writes: the run's stored settings (file and flags), with a relative `-hostsfile`
 * made ABSOLUTE against `where.cwd` (15b, spec item 19, by the GUI's item 18 rule), so a later
 * run from another directory reads the same file. A value whose expansion (with `where`'s env and
 * home) is absolute, such as `~/x` or `$HOME/x`, is kept as typed. Exported for tests.
 */
export function tuiPrefsToSave(argv: readonly string[], where: SaveWhere): Record<string, unknown> {
  const prefs = argvToPrefs(argv, TUI_PREF_KEYS);
  const hostsFile = prefs['hostsfile'];
  if (typeof hostsFile === 'string') prefs['hostsfile'] = absoluteForSave(hostsFile, where);
  return prefs;
}

export async function run(
  typed: readonly string[], host: HostProcess, interactive?: { input: Readable; output: Writable },
  /**
   * The preferences file. ABSENT MEANS NONE, deliberately: only the entry point passes the real
   * one (`realTuiPrefs()`), so no test can read a developer's own `tui.json`.
   */
  prefs?: { readonly path: string; readonly fs: PrefsFs },
  /** The hosts file, absent meaning none, for the same reason (`realTuiHosts()`). */
  hostsSource?: TuiHostsSource,
): Promise<number> {
  const argv = effectiveArgv(typed, host.stderr, prefs);
  // Parsed BEFORE the hosts file is read. A usage error is then reported with no file touched,
  // and this parse is what names `-hostsfile` (spec 2026-12-02-host-list-design.md, "Resolution").
  const parsed = parseArgs(argv);
  const hostsLoad = loadTuiHosts(parsed.hostsFile, hostsSource);
  // Item 19: on stderr before the prompt or the screen, so it stays in the normal buffer.
  const hostsNote = hostsLoad === undefined ? undefined : hostsMessage(hostsLoad);
  if (hostsNote !== undefined) host.stderr.write(`${hostsNote}\n`);
  const entries = hostsLoad?.entries ?? [];
  // `args` is the resolved parse. `argv` stays as typed, for `-save` below and for the prompt's
  // command line: a stored setting and the prompt's flags never carry an entry's target.
  const { args, entry } = resolvePositional(argv, parsed, entries);
  const modelNote = monoModelNotice(args.model);
  if (modelNote !== undefined) host.stderr.write(`${modelNote}\n`);
  if (args.save === true && prefs !== undefined) {
    try {
      // The same cwd, env and home the file was read with, so the saved value names that file.
      const n = savePrefs(prefs.path, tuiPrefsToSave(argv,
        hostsSource ?? { cwd: process.cwd(), env: process.env, home: homedir() }), TUI_PREF_KEYS, prefs.fs);
      host.stderr.write(`saved ${n} setting${n === 1 ? '' : 's'} to ${prefs.path}\n`);
    } catch (e) {
      host.stderr.write(`could not save ${prefs.path}: ${(e as Error).message}\n`);
    }
  }
  let session: Session;
  if (args.host === undefined) {
    if (interactive === undefined) {
      throw new UsageError(USAGE);
    }
    // The prompt closes its readline before resolving, which pauses stdin and takes it out of raw
    // mode; `App.start()` below sets raw mode and resumes stdin itself, so nothing is needed here.
    const prompted = await promptConnect(
      argv, interactive, (a, e) => connectFirst(a, host.stderr, undefined, e), entries);
    if (prompted === undefined) { host.exit(1); return 1; }
    session = prompted;
  } else {
    session = await connectFirst(args, host.stderr, undefined, entry);
  }
  // `args` (not the prompt's) still supplies `colors` and `scheme` below: those come only from the
  // command line, which the prompt's argv kept unchanged.

  // Printed here ONLY when the persistent hint has nowhere to go. The transient
  // line exists because the message used to vanish the instant the alternate
  // screen buffer opened; where the terminal has a spare row, the renderer now
  // keeps it on screen and printing it as well would just scroll the shell.
  //
  // Computed AFTER connect deliberately: the host can hand us an alternate screen
  // size, so the screen geometry is only final once negotiation has finished, and
  // asking a row too early could print the banner for a layout that has room.
  const screen = { rows: session.screen.rows, cols: session.screen.cols };
  const place = layout(
    { rows: process.stdout.rows ?? 0, cols: process.stdout.columns ?? 0 },
    screen,
  );
  if (place.hintRow === undefined) process.stdout.write(`${BANNER}\n`);

  const app = new App({
    session,
    stdin: process.stdin,
    stdout: process.stdout,
    host,
    hint: BANNER,
    // The real filesystem, injected exactly as the CLI's Runner takes it: `app.ts` imports no
    // `node:fs`, so a test supplies an in-memory `TransferFiles` instead.
    files: nodeTransferFiles,
    ...(args.colors !== undefined ? { depth: args.colors } : {}),
    ...(args.scheme !== undefined ? { scheme: args.scheme } : {}),
    ...(args.highlightBold === true ? { highlightBold: true } : {}),
    ...(args.visualBell !== undefined ? { visualBell: args.visualBell } : {}),
    ...(args.mouse !== undefined ? { mouse: args.mouse } : {}),
  });
  app.start();
  return 0;
}

/** The real process, adapted to the narrow interface `App` asks for. */
const realHost: HostProcess = {
  on: (event, listener) => { process.on(event as NodeJS.Signals, () => listener()); },
  exit: (code) => process.exit(code),
  stderr: process.stderr,
};

// `isMain`, not `import.meta.url === \`file://${process.argv[1]}\``: npm installs this bin as a
// POSIX symlink (or a Windows `.cmd` shim), so `argv[1]` names the link, not this file, and the
// old string comparison was FALSE for every installed copy -- the program exited 0 having done
// nothing. Measured 2026-11-05 through a symlink. `isMain` compares real paths instead.
if (isMain(import.meta.url)) {
  // Prompt for a host only at a terminal, BOTH ends: a pipe on either side is a script.
  const interactive = process.stdin.isTTY && process.stdout.isTTY
    ? { input: process.stdin, output: process.stdout } : undefined;
  const infoExit = answerInfoFlag(process.argv.slice(2), 'tui', USAGE, (s) => { process.stdout.write(s); });
  if (infoExit !== undefined) process.exit(infoExit);
  run(process.argv.slice(2), realHost, interactive, realTuiPrefs(), realTuiHosts()).catch((err: unknown) => {
    // A bad command line is the operator's mistake, not a crash: print the
    // message alone. Exit 2 is the conventional usage-error status, matching the
    // CLI, and keeps it distinguishable from a real failure's 1.
    if (err instanceof UsageError || err instanceof TerminalTypeError) {
      process.stderr.write(`${err.message}\n`);
      process.exit(2);
    }
    process.stderr.write(`fatal: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
