import { readFileSync } from 'node:fs';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { parseHostsFile, summarizeProblems, type HostEntry, type HostsProblem } from './hostsFile.js';

/**
 * The host list's FILE half (spec 2026-12-02-host-list-design.md items 3, 5, 17 and 18): where
 * `ibm_hosts` is, reading it once, and the two lines that report what happened. The rules for what
 * the file MEANS are in `hostsFile.ts`, which stays free of Node so a browser page could import it;
 * this module is the one that touches `node:fs`, through an injected `HostsFs` as `prefs.ts` does.
 */

/** The file x3270 reads from `confDir` (`Common/host.c:140-142`); ours lives in the app's own directory. */
const HOSTS_FILE_NAME = 'ibm_hosts';

/** Where to read, and whether the user named it: only a named file's absence is an error (item 5). */
export interface HostsPath { readonly path: string; readonly explicit: boolean }

/** The expansion inputs: the environment for `$NAME`, the home directory for `~`. */
type Env = Readonly<Record<string, string | undefined>>;

/** C's `isalpha(c) || c == '_'` and `isalnum(c) || c == '_'` in the C locale, as `var_subst` tests. */
const NAME_START = /^[A-Za-z_]$/;
const NAME_CHAR = /^[A-Za-z0-9_]$/;

/**
 * `$NAME` and `${NAME}`, a name being a letter or `_` then letters, digits and `_`: x3270's
 * `var_subst` (`Common/util.c:442-598`), copied as its left-to-right scan, an unset variable
 * becoming nothing. What it does with a `$` that starts no name is part of the rule:
 * - `$` then any other character copies both, so that character starts nothing: `$$H` and
 *   `$${H}` stay as typed, and `$-$H` expands only the second `$H`;
 * - `${` then a character that cannot start a name copies all three: `${$H` and `${}` stay;
 * - an unclosed `${NAME` copies `${NAME` and rescans the character after the name, which may
 *   start a variable: `${H$H` is `${H` and then `$H` expanded;
 * - a trailing `$` or `${` stays.
 * NOT SUPPORTED (item 3): the `\$` escape (a backslash is an ordinary character here, so `\$H`
 * expands), and x3270's `$TIMESTAMP`/`$UNIQUE`, which here are ordinary variables.
 */
function substituteVariables(value: string, env: Env): string {
  let out = '';
  let i = 0;
  while (i < value.length) {
    const c = value[i]!;
    if (c !== '$') { out += c; i += 1; continue; }
    const next = value[i + 1];
    if (next === undefined) { out += c; i += 1; continue; }
    if (next !== '{' && !NAME_START.test(next)) { out += c + next; i += 2; continue; }
    const braced = next === '{';
    const start = braced ? i + 2 : i + 1;
    const first = value[start];
    if (first === undefined) { out += '${'; i = start; continue; }
    if (!NAME_START.test(first)) { out += '${' + first; i = start + 1; continue; }
    let end = start + 1;
    while (end < value.length && NAME_CHAR.test(value[end]!)) end += 1;
    const name = value.slice(start, end);
    if (!braced) { out += env[name] ?? ''; i = end; continue; }
    if (value[end] === '}') { out += env[name] ?? ''; i = end + 1; continue; }
    out += '${' + name; i = end;   // unclosed: the character after the name is rescanned
  }
  return out;
}

/**
 * Item 3's expansion, in x3270's order (`do_subst`, `Common/util.c:678-699`): variables first,
 * THEN a leading `~` (alone, or before `/`; also `\` on Windows, as x3270's Windows
 * `tilde_subst`, `:657-674`). So a variable whose value starts with `~` is a home path, as there.
 * `~user` is not expanded (item 3) and is then an ordinary relative name.
 */
function expand(value: string, env: Env, home: string): string {
  const v = substituteVariables(value, env);
  if (v === '~') return home;
  if (v.startsWith('~/') || (sep === '\\' && v.startsWith('~\\'))) return home + v.slice(1);
  return v;
}

/**
 * The file to read (item 3). With no `-hostsfile`, `ibm_hosts` in `defaultDir` (userData for the
 * GUI, `tui.json`'s directory for the TUI), not expanded. With one, the expanded value taken from
 * `cwd` when relative. An empty `-hostsfile` (or one that expands to nothing) is `cwd` itself, a
 * directory, so the read fails with item 5's error rather than silently reading the default.
 */
export function hostsFilePath(o: {
  explicit?: string | undefined; defaultDir: string;
  env: Env; home: string; cwd: string;
}): HostsPath {
  if (o.explicit === undefined) return { path: join(o.defaultDir, HOSTS_FILE_NAME), explicit: false };
  return { path: resolve(o.cwd, expand(o.explicit, o.env, o.home)), explicit: true };
}

/** The one fs call the loader needs, injected so tests use memory. Throws Node-style errors (`.code`). */
export interface HostsFs { readFile(path: string): string }

/** The real filesystem. Every failure is thrown: `loadHostsFile` decides which ones are silent. */
export const nodeHostsFs: HostsFs = {
  readFile(path) { return readFileSync(path, 'utf8'); },
};

export type HostsLoad =
  | { readonly state: 'read'; readonly path: string; readonly entries: readonly HostEntry[]; readonly problems: readonly HostsProblem[] }
  | { readonly state: 'none'; readonly path: string; readonly entries: readonly []; readonly problems: readonly [] }
  | { readonly state: 'error'; readonly path: string; readonly error: string; readonly entries: readonly []; readonly problems: readonly [] };

/** "Does not exist", which is silent for the default file only (item 5). */
const ABSENT = new Set(['ENOENT', 'ENOTDIR']);
/** The codes a Mac App Store sandbox gives for a path outside the container (item 5). */
const DENIED = new Set(['EPERM', 'EACCES']);

/**
 * Read and parse the file once (items 4-5). A default that does not exist is `none`; every other
 * failure -- of the default or of a named file -- is `error`, with
 * `cannot read hosts file PATH: <CODE> <text>` and, when `sandboxed` (the caller passes
 * `process.mas`) and the code is EPERM/EACCES, ` (outside the app's sandbox)`. Never throws: the
 * session goes on with no list.
 */
export function loadHostsFile(fs: HostsFs, p: HostsPath, opts: { sandboxed?: boolean | undefined } = {}): HostsLoad {
  let text: string;
  try {
    text = fs.readFile(p.path);
  } catch (err) {
    const code = errorCode(err);
    if (!p.explicit && code !== undefined && ABSENT.has(code)) {
      return { state: 'none', path: p.path, entries: [], problems: [] };
    }
    const sandbox = opts.sandboxed === true && code !== undefined && DENIED.has(code)
      ? ' (outside the app\'s sandbox)' : '';
    return {
      state: 'error', path: p.path, entries: [], problems: [],
      error: `cannot read hosts file ${p.path}: ${errorDetail(err)}${sandbox}`,
    };
  }
  const parsed = parseHostsFile(text);
  return { state: 'read', path: p.path, entries: parsed.entries, problems: parsed.problems };
}

function errorCode(err: unknown): string | undefined {
  const code = err instanceof Error ? (err as NodeJS.ErrnoException).code : undefined;
  return typeof code === 'string' ? code : undefined;
}

/**
 * `ENOENT no such file or directory`: the code and Node's text, without the `, open '/x'` Node
 * appends, since the path is already in the line. The same trimming as the GUI's
 * `describeFileError` (`packages/gui/src/seamFile.ts`), which this package cannot import. An
 * error with no code is passed through whole; a thrown non-Error is stringified.
 */
function errorDetail(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const { code, syscall } = err as { code?: unknown; syscall?: unknown };
  if (typeof code !== 'string') return err.message;
  let text = err.message;
  if (text.startsWith(`${code}: `)) text = text.slice(code.length + 2);
  if (typeof syscall === 'string') text = text.replace(new RegExp(`, ${syscall}( '.*')?$`), '');
  return `${code} ${text}`;
}

/**
 * Item 17's seam line, exactly one per launch: `hosts: N entries from PATH (M problems)` (N is
 * primaries plus aliases, M every problem, skipped or not, both always printed and never
 * singularised, so a harness matches one pattern), `hosts: none (PATH)`, `hosts: error (PATH)`.
 */
export function hostsSeamLine(load: HostsLoad): string {
  switch (load.state) {
    case 'read': return `hosts: ${load.entries.length} entries from ${load.path} (${load.problems.length} problems)`;
    case 'none': return `hosts: none (${load.path})`;
    case 'error': return `hosts: error (${load.path})`;
  }
}

/**
 * What to tell the user about the file (item 16, item 19): the read error, or the bad-lines
 * summary (item 1.2), or nothing. A load is one or the other -- an unread file has no lines.
 */
export function hostsMessage(load: HostsLoad): string | undefined {
  switch (load.state) {
    case 'error': return load.error;
    case 'none': return undefined;
    case 'read': return summarizeProblems(load.problems);
  }
}

/** Where a save is made from: the working directory and item 3's expansion inputs, as `hostsFilePath` takes them. */
export interface SaveWhere { readonly cwd: string; readonly env: Env; readonly home: string }

/**
 * The `hostsfile` value Save Changed Options and the TUI's `-save` write (item 18): a value
 * `hostsFilePath` would read from `cwd` is made absolute against the saving launch's `cwd`, so a
 * later launch from Finder or the Start menu (another working directory) reads the same file.
 * Decided by the EXPANSION, with the saving launch's `env` and `home`: a value is kept as typed
 * when it is empty or expands to an absolute path (`~/x`, `$HOME/x`, `/etc/x`), so a variable
 * stays a variable; anything else (`x`, `~bob/x`, `$1x`, a variable holding a relative path) is
 * prefixed with `cwd`, variables and all, so it expands later to the path read today:
 * - `resolve(cwd, value)`, normalised, when that still names today's file;
 * - else `cwd` + separator + `value`, unnormalised: `resolve` would let `$R/../x` drop the `$R`
 *   segment before `R` (`sub/dir`, say, or `..`) is expanded, so the `..` waits for the read.
 * The separator ends any name or unclosed `${`, so the joined value expands to `cwd` + separator +
 * today's expansion -- unless `cwd` itself holds a `$NAME`, which `var_subst` (no escapes) cannot
 * write literally; that one case is saved joined and names the directory the name expands to.
 */
export function absoluteForSave(value: string, where: SaveWhere): string {
  const { cwd, env, home } = where;
  const expanded = expand(value, env, home);
  if (value === '' || isAbsolute(expanded)) return value;
  const normalised = resolve(cwd, value);
  if (resolve(expand(normalised, env, home)) === resolve(cwd, expanded)) return normalised;
  const base = resolve(cwd);
  return base.endsWith(sep) ? base + value : base + sep + value;
}
