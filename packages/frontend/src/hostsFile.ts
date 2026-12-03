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
 * match wins) makes unreachable.
 */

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
    if (winner === undefined) {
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
