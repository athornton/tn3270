import { DEFAULT_TLS, entryArgv, lookupHost, type HostEntry } from '@tn3270/frontend';
import { parseGuiArgs, UsageError, type GuiArgs } from './args.js';
import type { StartupPlan } from './connectDialog.js';

/**
 * The startup half of the host list (spec 2026-12-02 items 6-8, 15, and "Resolution"). HERE AND
 * NOT IN main.ts for `connectDialog.ts`'s reason: main.ts imports `electron`, which vitest cannot
 * load.
 */

/** `planStartup`'s answer once the positional host has been looked up. */
export type ResolvedStartup =
  | { readonly kind: 'session'; readonly args: GuiArgs; readonly entry?: HostEntry }
  | { readonly kind: 'dialog' }
  | { readonly kind: 'fail'; readonly err: unknown };

/**
 * THE POSITIONAL HOST THROUGH ibm_hosts, ONCE. `plan` is `planStartup(argv, ...)`: the argv was
 * parsed as today, which gave the raw host without touching the network. A bare name matching an
 * entry (item 6; `lookupHost` trims and case-folds with Task 1's `nameKey`) re-parses
 * `entryArgv(argv, entry, hostIndex)`, so the entry's TLS decides (item 8) and `L:` under the
 * command line's `-insecure` is refused by `parseGuiArgs`'s existing check. Anything else, a dialog
 * plan and a failed plan are returned as they came.
 *
 * THE RESULT'S `hostSpec` AND `hostIndex` DESCRIBE THE COMMAND LINE AS TYPED, not the rewritten
 * argv. `hostSpec` is what the recent list records (item 12: the name, not its target). `hostIndex`
 * is what `withoutIndex(startupArgv, ...)` removes for a mid-run Connect. `entryArgv` drops
 * `-cafile VALUE` for a plaintext entry, and a saved `cafile` comes BEFORE the typed host, so the
 * re-parse's own index would be two short and remove the wrong token.
 *
 * A USAGE ERROR FROM THE ENTRY is prefixed with its name (item 2: `refused: the A: host prefix
 * ...`), because the text the user typed (`refused`) appears nowhere in the message otherwise.
 * Anything else is passed through as it is: it is a bug, not an answer.
 */
export function resolveStartup(
  plan: StartupPlan, argv: readonly string[], entries: readonly HostEntry[],
  parse: (argv: readonly string[]) => GuiArgs = parseGuiArgs,
): ResolvedStartup {
  if (plan.kind !== 'session') return plan;
  const { hostSpec: typed, hostIndex } = plan.args;
  if (typed === undefined || hostIndex === undefined) return plan;
  const entry = lookupHost(entries, typed);
  if (entry === undefined) return plan;
  let args: GuiArgs;
  try {
    args = parse(entryArgv(argv, entry, hostIndex));
  } catch (err) {
    if (err instanceof UsageError) return { kind: 'fail', err: new UsageError(`${entry.name}: ${err.message}`) };
    return { kind: 'fail', err };
  }
  return { kind: 'session', entry, args: { ...args, hostSpec: typed, hostIndex } };
}

/**
 * THE USER'S TLS DEFAULT AT LAUNCH (review finding tls-1): what the running Connect dialog's box
 * starts at until the user connects with a choice of their own (`userTlsAfter`, connectAttempt.ts).
 * Read from `plan`, BEFORE `resolveStartup`: a positional entry's re-parsed args carry the ENTRY'S
 * TLS, which the user did not choose, so `-insecure` as typed is the only command-line input. A
 * launch with no host is the startup dialog's own default, on (its `DialogInit.tls`), which ignores
 * `-insecure` too: the dialog's box owns it (`dialogToArgv`).
 */
export function commandLineTls(plan: StartupPlan): boolean {
  return plan.kind !== 'session' || (plan.args.tls ?? DEFAULT_TLS).kind !== 'plaintext';
}

/**
 * Item 15's notice, the first time `entry` is connected to in this launch; undefined otherwise, and
 * for no entry or an entry with no login string. `noticed` is the launch's set of entry NAMES:
 * a lookup always returns the first match, so a name stands for one entry.
 */
export function loginNotice(entry: HostEntry | undefined, noticed: Set<string>): string | undefined {
  if (entry === undefined || entry.login === undefined || noticed.has(entry.name)) return undefined;
  noticed.add(entry.name);
  return `ibm_hosts: login actions for ${entry.name} not run (not supported yet)`;
}
