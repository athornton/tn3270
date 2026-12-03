/**
 * A connect form -- the GUI's Connect dialog, the TUI's no-host prompt -- turned into the argv
 * the user would have typed.
 *
 * ONE PARSER: the result goes through the front end's own parser -- `parseGuiArgs` for the GUI,
 * `parseArgs` for the TUI -- exactly as a real command line does, so the form cannot accept a
 * host the command line refuses or refuse one it accepts. This function validates NOTHING -- an
 * empty host becomes no host argument, and the front end's parser says what is wrong in the
 * words it always uses. See docs/superpowers/specs/2026-11-05-packaging-design.md section 2.
 */
export interface ConnectForm {
  readonly host: string;
  readonly model: string;
  readonly tls: boolean;
}

/**
 * Flags the form owns outright. A copy on the real command line is dropped so the form's own
 * answers -- the model, whether TLS is on -- are the ones the front end's parser sees, never a
 * stale value left over from how the front end happened to be launched.
 *
 * `-insecure` is the ONLY TLS flag the form owns. `-cafile`, `-noverifycert` and `-verifycert`
 * are not: the form has no field for them, so a command line that set one is left alone, and
 * stays exactly as liable to the parser's own TLS contradictions (e.g. `-cafile` plus the form's
 * TLS answer saying off, which becomes `-insecure` alongside `-cafile` -- `resolveTls`'s
 * contradiction, not a second one invented here).
 */
const OWNED_WITH_VALUE = new Set(['-model']);
const OWNED_BARE = new Set(['-insecure']);

/**
 * Drops the command line's copies of the flags the form owns.
 *
 * Walks `commandLine` left to right rather than searching for `-model` and splicing: a flag's
 * value is identified by POSITION (the token right after it), the same way the front end's
 * parser itself reads argv, so this can never mistake an unrelated token for one flag's value or
 * vice versa.
 *
 * A `-model` with no value cannot reach here: the front end's parser throws "-model needs a
 * value" before it looks for a host, so that command line fails at startup and the dialog or
 * prompt never opens.
 */
function dropOwned(commandLine: readonly string[]): string[] {
  const kept: string[] = [];
  for (let i = 0; i < commandLine.length; i++) {
    const flag = commandLine[i]!;
    if (OWNED_BARE.has(flag)) continue;
    if (OWNED_WITH_VALUE.has(flag)) {
      i++; // also drop the value that goes with it
      continue;
    }
    kept.push(flag);
  }
  return kept;
}

/** C `isspace` at either end: the ONE trim a typed host gets before the bare test and the match. */
const EDGE_SPACE = /^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g;

/**
 * `typed` with C `isspace` (blank, TAB, LF, VT, FF, CR) trimmed from both ends -- the white space
 * the hosts-file parser itself skips (`LEADING_SPACE` in hostsFile.ts). NOT `String.trim()`, which
 * also strips U+00A0, U+FEFF, U+2028, U+3000 and more: the parser keeps those in a name, so a
 * `.trim()` lookup could never reach a name ending in one (finding resolution-trim-mismatch).
 * x3270 trims only blanks (`host.c:548-565`); TABs and the rest go too here (declared difference).
 *
 * ONE WHITESPACE RULE: `lookupHost` and `dialogToArgv` both use this, so the token the lookup
 * tested is the token that gets dialled. Were they to differ, `tso` plus a trailing U+00A0 would
 * miss the entry `tso` and then dial `tso` itself through DNS with the box's TLS (finding tls-2).
 * Defined here, not in hostsFile.ts, because hostsFile.ts imports this module. `connectBoot.ts`
 * repeats this class.
 */
export function trimSpace(typed: string): string {
  return typed.replace(EDGE_SPACE, '');
}

export function dialogToArgv(form: ConnectForm, commandLine: readonly string[]): string[] {
  const kept = dropOwned(commandLine);
  const host = trimSpace(form.host);
  return [
    ...kept,
    ...(form.tls ? [] : ['-insecure']),
    '-model', form.model,
    ...(host === '' ? [] : [host]),
  ];
}
