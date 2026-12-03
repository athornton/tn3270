/**
 * x3270's host list, `ibm_hosts`, as pure functions: the file's grammar here, the name lookup and
 * the argv rewrite beside it. No Node imports, so this module is as safe for browser-loaded code as
 * `connectForm.ts` -- finding and reading the file is `hostsFileIo.ts`'s job (a later task).
 *
 * THE GRAMMAR IS x3270's (`read_hosts_file`, `Common/host.c:128-214`, 4.5ga6), line for line:
 *   name type [prefix:]...[lu@]host[:port] [actions]
 * - Leading white space (C `isspace`: blank, TAB, LF, VT, FF, CR) is skipped; a line that is then
 *   empty or starts with `#` is skipped silently. A `#` anywhere later is data.
 * - Items are separated by blanks and TABs ONLY (`stoken`, `host.c:101-122`), any number of them.
 * - `name` may be hierarchical, `a>b>c` (`split_hier`, `Common/util.c:863-893`).
 * - `type` is `primary` exactly (case-sensitive `strcmp`); anything else is an alias.
 * - The FIRST `/` in the host field becomes `:` (the old `host/port` form).
 * - Whatever follows the host field's trailing blanks is the login string, kept as written
 *   (including trailing blanks), and NOT run here (spec item 15).
 * - The host field is NOT validated (spec item 2): a prefix we refuse or an `=accept` fails when
 *   the entry is USED, with the connect path's own error.
 * - U+FEFF is not white space to `isspace`, so a U+FEFF anywhere but the very start of the text
 *   is data, as in x3270. (JS `\s` WOULD strip it -- hence the explicit class below.)
 *
 * DECLARED DIFFERENCES (spec item 1): a trailing `\r` is stripped from every line, so a CRLF file's
 * login strings carry none; there is no 1024-byte line limit (x3270's `fgets` splits a long line
 * into two "lines"); bad lines are REPORTED as problems where x3270 pops up one error per short
 * line and drops an empty `>` component silently; and (1.5) ONE leading U+FEFF -- a UTF-8 BOM --
 * is dropped from the start of the text, where x3270 keeps it in the first name, so that name can
 * be typed. Item 11 adds a problem x3270 never reports: a repeated name, which the lookup (first
 * match wins) makes unreachable. Item 1.6 adds another: a name the lookup cannot reach because it
 * is not a bare name (`lu@mvs`, or `tso` followed by a VT), which x3270 lists and dials as a host
 * spec; here it is reported, kept in `entries`, and left out of every list a user picks from.
 */

import { dialogToArgv, type ConnectForm } from './connectForm.js';
import { parseHostSpec } from './hostspec.js';

export interface HostEntry {
  /** The last `>` component: what a lookup matches and a menu item is labelled with. */
  readonly name: string;
  /** The earlier `>` components, outermost first; empty for a flat name. */
  readonly parents: readonly string[];
  readonly type: 'primary' | 'alias';
  /** The host field, first `/` rewritten to `:`, otherwise exactly as written. */
  readonly hostSpec: string;
  /** The rest of the line after the host field's trailing blanks; absent when there is none. */
  readonly login?: string;
  /** 1-based, counting every line of the file (comments and blank lines included). */
  readonly line: number;
}

/**
 * One thing wrong with one line. `skipped` says whether the line produced an entry: a short line or
 * an empty `>` component is skipped (`true`); a repeated name is listed but unreachable by name
 * (`false`).
 */
export interface HostsProblem {
  readonly line: number;
  readonly reason: string;
  readonly skipped: boolean;
}

export interface ParsedHosts {
  readonly entries: readonly HostEntry[];
  readonly problems: readonly HostsProblem[];
}

/** C `isspace` in the C locale: what `read_hosts_file` skips before a line's first item. */
const LEADING_SPACE = /^[ \t\n\v\f\r]+/;

/**
 * One item and the blanks/TABs after it, as `stoken` takes them. The input never starts with a
 * blank or TAB (leading space and each item's trailing separators are consumed), so a non-empty
 * input always matches.
 */
const ITEM = /^([^ \t]+)[ \t]*/;

const SHORT_LINE = 'needs a name, a type and a host';

/**
 * The key two names are compared by: ASCII letters folded, nothing else, as x3270's `strcasecmp`
 * does (`hostfile_lookup`, `host.c:417-438`). NOT `toLowerCase()`, which folds non-ASCII letters
 * x3270 would treat as different. The duplicate check here and `lookupHost` must use this same
 * key, or the summary would call a name "duplicate" that the lookup still reaches (or the reverse).
 */
export function nameKey(name: string): string {
  return name.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

export function parseHostsFile(text: string): ParsedHosts {
  const entries: HostEntry[] = [];
  const problems: HostsProblem[] = [];
  // The line of the FIRST entry with each name key: the one a lookup reaches.
  const winners = new Map<string, number>();
  // Item 1.5: ONE leading U+FEFF (a UTF-8 BOM, as Notepad writes) is dropped before the lines are
  // split, so the first entry's name is the name a user types. Only at the start of the text.
  const body = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    let rest = lines[i]!;
    if (rest.endsWith('\r')) rest = rest.slice(0, -1); // item 1.1
    rest = rest.replace(LEADING_SPACE, '');
    if (rest === '' || rest.startsWith('#')) continue;

    const items: string[] = [];
    while (items.length < 3 && rest !== '') {
      const m = ITEM.exec(rest)!;
      items.push(m[1]!);
      rest = rest.slice(m[0].length);
    }
    const [label, type, field] = items;
    if (label === undefined || type === undefined || field === undefined) {
      problems.push({ line, reason: SHORT_LINE, skipped: true });
      continue;
    }

    const parents = label.split('>');
    if (parents.includes('')) {
      problems.push({ line, reason: `empty '>' component in ${label}`, skipped: true });
      continue;
    }
    const name = parents.pop()!;

    const key = nameKey(name);
    const winner = winners.get(key);
    if (!isReachableName(name)) {
      // Item 1.6. One problem per line, and the name wins nothing: no lookup reaches it, so a
      // later spelling of it is no more (or less) reachable for coming second.
      problems.push({ line, reason: `name ${name} is not a bare name, so it cannot be looked up`, skipped: false });
    } else if (winner === undefined) {
      winners.set(key, line);
    } else {
      problems.push({ line, reason: `duplicate name ${name}, line ${winner} wins`, skipped: false });
    }

    entries.push({
      name,
      parents,
      type: type === 'primary' ? 'primary' : 'alias',
      hostSpec: field.replace('/', ':'),
      ...(rest === '' ? {} : { login: rest }),
      line,
    });
  }
  return { entries, problems };
}

/** `1 line`, `2 lines`. */
function lineCount(n: number): string {
  return `${n} line${n === 1 ? '' : 's'}`;
}

/**
 * Item 1.2's one line per launch, or `undefined` when there is nothing to say.
 *
 * Skipped lines and listed-but-unreachable lines are counted SEPARATELY, because they mean
 * different things to the reader: `N lines skipped` is exactly the lines that produced no entry
 * (`skipped: true`), and a line with a repeated name -- which still produced an entry, and a menu
 * item -- is counted as `unreachable`, never as skipped (item 11: "without skipping the line").
 * Each clause names its first problem in file order, so the remedy for at least one line is always
 * on screen:
 *
 *   ibm_hosts: 2 lines skipped (line 3: needs a name, a type and a host); 1 line unreachable (line 7: duplicate name tso, line 2 wins)
 *
 * The skipped clause comes first: it is the one that loses an entry.
 */
export function summarizeProblems(problems: readonly HostsProblem[]): string | undefined {
  const skipped = problems.filter((p) => p.skipped);
  const listed = problems.filter((p) => !p.skipped);
  const clauses: string[] = [];
  const first = skipped[0];
  if (first !== undefined) {
    clauses.push(`${lineCount(skipped.length)} skipped (line ${first.line}: ${first.reason})`);
  }
  const firstListed = listed[0];
  if (firstListed !== undefined) {
    clauses.push(`${lineCount(listed.length)} unreachable (line ${firstListed.line}: ${firstListed.reason})`);
  }
  return clauses.length === 0 ? undefined : `ibm_hosts: ${clauses.join('; ')}`;
}

// ---------------------------------------------------------------------------------------------
// Resolving a typed name (spec items 6-8, and Design "Resolution").
// ---------------------------------------------------------------------------------------------

/**
 * The characters that make a typed host NOT a bare name (item 6): `:` (a prefix or a port), `@`
 * (an LU list), `=` (x3270's `=accept`), `[` (a bracketed IPv6 literal) and `\` (x3270's quote).
 * Each is something `new_split_host` would split off, which is x3270's test for "needed"
 * (`Common/host.c:589-601`, `Common/split_host.c`). A `]` alone splits nothing, so `a]` is bare.
 */
const NOT_BARE = /[:@=[\\]/;

/** C `isspace` at either end: the ONE trim a typed host gets before the bare test and the match. */
const EDGE_SPACE = /^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g;

/**
 * `typed` with C `isspace` (blank, TAB, LF, VT, FF, CR) trimmed from both ends -- the white space
 * the parser itself skips (`LEADING_SPACE`). NOT `String.trim()`, which also strips U+00A0,
 * U+FEFF, U+2028, U+3000 and more: the parser keeps those in a name, so a `.trim()` lookup could
 * never reach a name ending in one (finding resolution-trim-mismatch). x3270 trims only blanks
 * (`host.c:548-565`); TABs and the rest go too here (declared difference). `connectBoot.ts`
 * repeats this class.
 */
export function trimSpace(typed: string): string {
  return typed.replace(EDGE_SPACE, '');
}

/**
 * Whether `typed` is a name to look up in the file (item 6): `trimSpace`d, non-empty, and none of
 * `NOT_BARE`'s characters.
 */
export function isBareName(typed: string): boolean {
  const t = trimSpace(typed);
  return t !== '' && !NOT_BARE.test(t);
}

/**
 * Whether an entry NAMED `name` can be reached by that name (item 1.6): it is bare, and trimming
 * leaves it as it is -- so `lookupHost(entries, name)` compares `name` itself. The parser reports
 * every other name, and the File menu and the Connect dialog leave it out, because picking it
 * would dial the name as a host spec with the running TLS default (finding tls-2).
 */
export function isReachableName(name: string): boolean {
  return isBareName(name) && trimSpace(name) === name;
}

/**
 * The entry a typed host names, or `undefined` (item 6): the bare test, then the FIRST entry in
 * file order -- primary or alias -- whose `nameKey` equals the `trimSpace`d typed text's (ASCII
 * letters folded, as `hostfile_lookup`'s `strcasecmp`, `host.c:417-438`; the same key the
 * duplicate report uses). ONE lookup: the entry's `hostSpec` is never looked up again, so
 * `tso primary mvs` reaches the host `mvs` even when `mvs` is itself an entry.
 */
export function lookupHost(entries: readonly HostEntry[], typed: string): HostEntry | undefined {
  if (!isBareName(typed)) return undefined;
  const key = nameKey(trimSpace(typed));
  return entries.find((e) => nameKey(e.name) === key);
}

/**
 * Whether an entry asks for TLS (items 2 and 8): an `L:` among `hostSpec`'s prefixes, found by
 * the same prefix split every connect uses (`parseHostSpec`). A `hostSpec` that does not parse
 * counts as no `L:`; it is listed anyway (item 2) and fails at connect with the parser's error.
 */
export function entryTls(entry: HostEntry): boolean {
  try {
    return parseHostSpec(entry.hostSpec).prefixes.includes('L');
  } catch {
    return false;
  }
}

/**
 * Flags that only configure TLS, dropped for a plaintext entry (item 8), and `-insecure`, which
 * is dropped too and then put back exactly once. `-no-verify` is `takeTlsFlag`'s second spelling
 * of `-noverifycert` (`tls.ts`), so it goes with it.
 */
const TLS_ONLY_BARE = new Set(['-verifycert', '-noverifycert', '-no-verify', '-insecure']);

/**
 * `argv` with the host token at `hostIndex` (default: the last) replaced by `entry.hostSpec`
 * (Design "Resolution"). For a plaintext entry, `-cafile` and its value, `-verifycert`,
 * `-noverifycert`/`-no-verify` and every `-insecure` are removed, and one `-insecure` goes
 * immediately before the host: the entry chose no TLS, so a saved `cafile` must not turn that
 * into `resolveTls`'s `-insecure`/`-cafile` contradiction (item 8). An `L:` entry's argv is
 * otherwise untouched, so a saved `cafile` still verifies it, and a command line's `-insecure`
 * still meets the parser's `L:` refusal (item 8, third bullet).
 *
 * `argv` is one a front end's parser has accepted (or `dialogToArgv` built), and `hostIndex`
 * is where that parser found the host. Values are found BY POSITION, as the parsers and
 * `connectForm.ts`'s `dropOwned` read them: the token after `-cafile` is its value. Like
 * `dropOwned`, this does not know other flags' values, so `-devname -insecure` would lose its
 * value; no parser-accepted argv the front ends build has that shape. A `-cafile` right before
 * `hostIndex` would make the host its value, so that throws rather than return an argv with
 * no host.
 */
export function entryArgv(argv: readonly string[], entry: HostEntry, hostIndex = argv.length - 1): string[] {
  if (!Number.isInteger(hostIndex) || hostIndex < 0 || hostIndex >= argv.length) {
    throw new RangeError(`entryArgv: host index ${hostIndex} is outside an argv of ${argv.length} tokens`);
  }
  if (entryTls(entry)) return argv.map((t, i) => (i === hostIndex ? entry.hostSpec : t));
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (i === hostIndex) {
      out.push('-insecure', entry.hostSpec);
      continue;
    }
    const t = argv[i]!;
    if (TLS_ONLY_BARE.has(t)) continue;
    if (t === '-cafile') {
      if (i + 1 === hostIndex) {
        throw new RangeError(`entryArgv: host index ${hostIndex} is the value of -cafile`);
      }
      i++; // and its value
      continue;
    }
    out.push(t);
  }
  return out;
}

/**
 * The Connect dialog's, a File-menu entry's, File -> Recent's and the TUI prompt's argv (item 7):
 * one lookup of the form's host; on a match, `dialogToArgv` with the form's TLS replaced by the
 * entry's (item 8: the box, a recent's stored TLS and the prompt's answer do not override an
 * entry), then `entryArgv` on the host `dialogToArgv` put last. No match is exactly today's
 * `dialogToArgv(form, commandLine)`, and the result then has no `entry` key.
 */
export function resolveFormArgv(
  form: ConnectForm, commandLine: readonly string[], entries: readonly HostEntry[],
): { argv: string[]; entry?: HostEntry } {
  const entry = lookupHost(entries, form.host);
  if (entry === undefined) return { argv: dialogToArgv(form, commandLine) };
  return { argv: entryArgv(dialogToArgv({ ...form, tls: entryTls(entry) }, commandLine), entry), entry };
}
