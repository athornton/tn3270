import { KNOWN_MODELS, resolveTerminalType, TerminalTypeError } from '@tn3270/core';
import { MissingHostError, parseGuiArgs, UsageError, type GuiArgs } from './args.js';
import {
  entryTls, isReachableName, resolveFormArgv, trimSpace, type ConnectForm, type HostEntry,
} from '@tn3270/frontend';

/**
 * The decidable half of the startup Connect dialog: when it opens, what a submit means, and what
 * its test seam says. Spec docs/superpowers/specs/2026-11-05-packaging-design.md section 2.
 *
 * HERE AND NOT IN main.ts for the reason `buildSession` is in args.ts: main.ts imports `electron`,
 * which vitest cannot load, so a decision left there could only be tested by copying it.
 */

/** The model the dialog's dropdown starts on: the GUI's own flagless default. */
export const CONNECT_DEFAULT_MODEL = '3279-2-E';

/** What the dialog's dropdown lists, sent to the renderer by main -- the page imports no core. */
/**
 * The dialog's models and its default. `preferred`, the model the startup argv names (a flag or the
 * preferences file), is the default when it is one of the dialog's models: before 2026-11-24 the
 * default was always CONNECT_DEFAULT_MODEL, which dropped a `-model` given without a host.
 */
export function connectModels(preferred?: string): { readonly models: readonly string[]; readonly default: string } {
  const models = Object.keys(KNOWN_MODELS);
  return { models, default: preferred !== undefined && models.includes(preferred) ? preferred : CONNECT_DEFAULT_MODEL };
}

/**
 * The command line minus the token at `index` -- its positional host (`GuiArgs.hostIndex`), so a
 * mid-run Connect does not give two hosts, which `parseGuiArgs` refuses (15b C). By POSITION, not
 * by value: `tn3270-gui vm -devname vm` has the host first and an equal flag value after it.
 */
export function withoutIndex(argv: readonly string[], index: number | undefined): string[] {
  return index === undefined ? [...argv] : argv.filter((_t, i) => i !== index);
}

/** One ibm_hosts entry as the page sees it: enough to suggest it, match a typed name, and show its TLS. */
export interface DialogHost {
  readonly name: string;
  readonly hostSpec: string;
  readonly tls: boolean;
  readonly primary: boolean;
}

/**
 * What the dialog page is told when it opens (`connect:models`): the models and the default as
 * `connectModels` gives them, which mode it is in, where its TLS box starts, and the recent hosts
 * for its suggestions. 'running' is File -> Connect... (15b C): Cancel instead of Quit.
 *
 * ibm_hosts (spec 2026-12-02-host-list-design.md): `hosts` is every entry in file order, primaries
 * and aliases, so the page can match a typed alias too (item 13). It suggests only the primaries.
 * `recent` carries each recent's stored TLS, for item 14's select. `noOther` is item 14's
 * condition, already evaluated by `dialogLists`. `notice` is the hosts file's launch message,
 * startup dialog only (item 16).
 */
export interface DialogInit {
  readonly models: readonly string[];
  readonly default: string;
  readonly mode: 'startup' | 'running';
  readonly tls: boolean;
  readonly hosts: readonly DialogHost[];
  readonly recent: readonly { readonly host: string; readonly tls: boolean }[];
  readonly noOther: boolean;
  readonly notice?: string;
}

/**
 * `DialogInit`'s host lists, from the file's entries (less any whose name no lookup reaches) and
 * the recent list (times dropped), and
 * item 14's condition: `-noother` hides Other only when there is at least one PRIMARY or recent
 * to choose instead. An alias is never listed, so an alias-only file leaves the field free, as
 * x3270's `any_hosts` does. Evaluated each time a dialog opens, as x3270 rebuilds its menu.
 */
export function dialogLists(
  entries: readonly HostEntry[],
  recent: readonly { readonly host: string; readonly tls: boolean }[],
  noOther: boolean,
): Pick<DialogInit, 'hosts' | 'recent' | 'noOther'> {
  // A name no lookup reaches (item 1.6) is left out: the page could neither suggest it usefully
  // nor match it, and a select option for it would dial the name itself (finding tls-2).
  const listed = entries.filter((e) => isReachableName(e.name));
  return {
    hosts: listed.map((e) => ({ name: e.name, hostSpec: e.hostSpec, tls: entryTls(e), primary: e.type === 'primary' })),
    recent: recent.map((e) => ({ host: e.host, tls: e.tls })),
    noOther: noOther && (recent.length > 0 || listed.some((e) => e.type === 'primary')),
  };
}

/**
 * A session's model as a `KNOWN_MODELS` key, for the mid-run dialog's default (15b C): core's own
 * resolution, so `ibm-3278-5-e` is `3278-5-E` and an absent model is the product default.
 * Undefined for a model core refuses, which `connectModels` then answers with its own default.
 */
export function modelKey(model: string | undefined): string | undefined {
  try {
    return resolveTerminalType(model !== undefined ? { model } : {}).replace(/^IBM-/, '');
  } catch {
    return undefined;
  }
}

/** What startup does with the command line it was given. */
export type StartupPlan =
  | { readonly kind: 'session'; readonly args: GuiArgs }
  | { readonly kind: 'dialog' }
  | { readonly kind: 'fail'; readonly err: unknown };

/**
 * Session, dialog or failure, from the command line and the seams that stand in for a host.
 *
 * THE DIALOG OPENS ONLY FOR `MissingHostError`, never for a usage error in general: a bad flag with
 * no host is that flag's error, as it always was, and `parseGuiArgs` checks oversize and TLS BEFORE
 * the host so those are bad-flag errors too.
 *
 * TWO SEAMS KEEP THE OLD FAILURE, because a dialog nobody can answer under a harness is a HANG,
 * not a failure:
 *  - `TN3270_GUI_REPLAY`: a replay never dials, so a host it was not given is still the usage
 *    error it always was.
 *  - `TN3270_GUI_SHOT` WITHOUT `TN3270_GUI_CONNECT`: a87a3fd made every startup failure under the
 *    shot seam a fast non-zero exit, and a bare launch under it is one of those. With the connect
 *    seam set the dialog WILL be answered, so it opens.
 * `TN3270_GUI_URL` never gets here: main returns before argv is read in URL mode.
 *
 * `parse` is injectable only so a test can make it throw something that is not a usage error.
 */
export function planStartup(
  argv: readonly string[],
  seams: { readonly replay: string; readonly shot: string; readonly connect: string },
  parse: (argv: readonly string[]) => GuiArgs = parseGuiArgs,
): StartupPlan {
  try {
    return { kind: 'session', args: parse(argv) };
  } catch (err) {
    const unanswerable = seams.replay !== '' || (seams.shot !== '' && seams.connect === '');
    if (err instanceof MissingHostError && !unanswerable) return { kind: 'dialog' };
    return { kind: 'fail', err };
  }
}

/**
 * The answer to one press of Connect. On success, `recent` is what a successful connect records
 * (item 12): the host as typed, trimmed as the lookup trims (`trimSpace`), with the TLS this attempt uses. For an entry that is the
 * entry's TLS, never the box's. `entry` is the ibm_hosts entry the host resolved to, if any: the
 * caller uses it for the 'hostsfile' remedy (item 9) and the login notice (item 15).
 */
export type SubmitResult =
  | { readonly ok: true; readonly args: GuiArgs; readonly recent: { host: string; tls: boolean }; readonly entry?: HostEntry }
  | { readonly ok: false; readonly error: string };

/** The form's shape, checked: it arrived over IPC, so nothing about it is a type yet. */
/**
 * One `TN3270_GUI_CONNECT` form: the dialog's three fields, and optionally `cancelAfterMs`, which
 * presses the dialog's Cancel (or Quit) that long after Connect -- the witness for cancelling an
 * attempt in flight (15b C). `tls: 'as-shown'` leaves the box as the dialog set it, so the press
 * uses the dialog's own default -- the witness for finding tls-1. A NAMED value, not an absent
 * field: a missing or misspelt `tls` is still refused.
 */
export interface SeamForm extends Omit<ConnectForm, 'tls'> {
  readonly tls: boolean | 'as-shown';
  readonly cancelAfterMs?: number;
}

function isConnectForm(form: unknown): form is ConnectForm {
  if (typeof form !== 'object' || form === null) return false;
  const f = form as Record<string, unknown>;
  return typeof f['host'] === 'string' && typeof f['model'] === 'string' && typeof f['tls'] === 'boolean';
}

/**
 * One Connect press: the form, as the argv the user would have typed, through the real parser.
 *
 * A `UsageError` -- an empty host's `MissingHostError` included -- is an ANSWER, shown in the
 * dialog, which stays open. Anything else is rethrown: it is a bug, and main's handler turning it
 * into a rejected `invoke` is the visible failure it deserves.
 *
 * THE MODEL IS CHECKED HERE TOO, by core's own `resolveTerminalType`, because `parseGuiArgs` takes
 * any string for `-model` and leaves it to `buildSession` -- whose failure is a SETUP failure, shown
 * in the terminal window after the dialog has gone, with no dialog left to fix it in (main.ts,
 * `openConnectDialog`). The dropdown offers only known models, so this is reached only by a page
 * that sent something it never listed.
 *
 * `entries` is the launch's ibm_hosts list (spec 2026-12-02-host-list-design.md, items 6 and 8).
 * A bare host matching an entry is dialled as that entry, with the entry's own TLS.
 */
export function submitConnect(
  form: unknown,
  commandLine: readonly string[],
  entries: readonly HostEntry[] = [],
  parse: (argv: readonly string[]) => GuiArgs = parseGuiArgs,
): SubmitResult {
  if (!isConnectForm(form)) {
    return { ok: false, error: `malformed connect form ${JSON.stringify(form) ?? String(form)}` };
  }
  // ONE LOOKUP, HERE, before the parser (spec "Resolution"). A match parses
  // `entryArgv(dialogToArgv({...form, tls: entryTls(entry)}, ...), entry)`; no match is
  // `dialogToArgv(form, commandLine)` as before.
  const { argv, entry } = resolveFormArgv(form, commandLine, entries);
  try {
    resolveTerminalType({ model: form.model });
    const args = parse(argv);
    // `trimSpace`, the lookup's own trim, so a pick of this recent resolves to the same entry
    // (`tso\u00a0` stays `tso\u00a0`; `.trim()` would make it `tso`, another name).
    const recent = { host: trimSpace(form.host), tls: entry !== undefined ? entryTls(entry) : form.tls };
    return entry !== undefined ? { ok: true, args, recent, entry } : { ok: true, args, recent };
  } catch (err) {
    // Item 2: the file does not validate a host field, so an entry with a refused prefix fails
    // here, in today's words, prefixed by the entry's name.
    if (err instanceof UsageError) return { ok: false, error: entry !== undefined ? `${entry.name}: ${err.message}` : err.message };
    if (err instanceof TerminalTypeError) return { ok: false, error: err.message };
    throw err;
  }
}

/**
 * `TN3270_GUI_CONNECT`, the dialog's test seam: a LIST of `{"host": ..., "model": ..., "tls": ...}`
 * forms, one per press of Connect, which main types into the dialog's own controls in turn -- a
 * failed attempt leaves the dialog open for the next (spec 2026-11-08-connect-dialog-retry-design).
 * A single form is a list of one. EMPTY MEANS ABSENT, as for every seam in main.ts.
 *
 * Refused by name when malformed, rather than driving a half-filled form: a typo would otherwise
 * read as a dialog that ignores its input. An empty list is malformed too: it would open a dialog
 * nobody answers, which under a harness is a hang.
 */
export function parseConnectSeam(raw: string): readonly SeamForm[] | undefined {
  if (raw === '') return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    value = undefined;
  }
  const isSeamForm = (f: unknown): f is SeamForm => {
    if (typeof f !== 'object' || f === null) return false;
    // 'as-shown' is checked as if it were a boolean; anything else goes to `isConnectForm` as is.
    const asShown = (f as Record<string, unknown>)['tls'] === 'as-shown';
    if (!isConnectForm(asShown ? { ...f, tls: true } : f)) return false;
    const after = (f as Record<string, unknown>)['cancelAfterMs'];
    return !('cancelAfterMs' in f) || (typeof after === 'number' && after >= 0);
  };
  const forms: readonly unknown[] | undefined = isSeamForm(value) ? [value]
    : Array.isArray(value) && value.length > 0 ? value : undefined;
  if (forms === undefined || !forms.every(isSeamForm)) {
    throw new Error('TN3270_GUI_CONNECT must be JSON {"host": string, "model": string, "tls": boolean | "as-shown"'
      + ', "cancelAfterMs"?: number} or a non-empty list of them, not ' + JSON.stringify(raw));
  }
  return forms.map((f) => ({
    host: f.host, model: f.model, tls: f.tls,
    ...(f.cancelAfterMs !== undefined ? { cancelAfterMs: f.cancelAfterMs } : {}),
  }));
}
