import type { GeometrySetting } from '@tn3270/core';
import { DEFAULT_TLS, type TlsOptions } from '@tn3270/frontend';
import type { GuiArgs } from './args.js';

/**
 * The Connect dialog's retry loop, pulled out of main.ts (which imports electron, so vitest cannot
 * load it). Spec: docs/superpowers/specs/2026-11-08-connect-dialog-retry-design.md, "Design" 2.
 *
 * ONE SESSION, ALREADY WIRED. Each attempt changes only what the dialog owns -- the TLS choice the
 * session's socket factory reads at connect time, the model (geometry mode only), and the target --
 * and connects. Every attempt RESOLVES: a failure is an answer for the dialog's error line.
 *
 * A host that accepts the TCP connection and then just hangs up still reports `{ ok: true }` here:
 * a plaintext `connect()` resolves on the TCP connect, before any 3270 negotiation, and a drop
 * right after is the terminal window's ordinary reconnect path (spec, behaviour rule 2) -- not
 * this module's problem, deliberately.
 *
 * Nothing else can start a connect while `attempt` is running: the Connect dialog is modal over
 * the terminal window (`main.ts`), so the dialog's own Connect button is the only thing that could
 * call `attempt` again, and it is disabled while one is in flight. That is what makes the
 * `inFlight` flag below sufficient -- it is not guarding against real concurrency, only against
 * a second press racing the first's answer back from the page.
 */
export interface AttemptSession {
  readonly geometrySetting: GeometrySetting | undefined;
  setGeometry(next: GeometrySetting): void;
  connect(host: string, port: number, per?: { tn3270e?: boolean; lus?: readonly string[] }): Promise<void>;
  /**
   * Core emits `connecting` at the moment `connect()` RECORDS ITS TARGET (`connectNow`, after the
   * geometry resolve and the teardown, before the dial). The connector listens so it can tell a
   * failure that happened after that point -- the new target and the new TLS choice now belong
   * together -- from one that happened before it, when the target is still the OLD one.
   */
  on(event: 'connecting', fn: () => void): void;
}

export type AttemptResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string; readonly modelLocked: boolean };

export interface DialogConnector {
  /**
   * One attempt with these args. RESOLVES with the answer for the dialog, connect failure or not;
   * it REJECTS only for our own bug -- args without a host, which `parseGuiArgs` never returns.
   * `entryName`: the ibm_hosts entry the host came from, passed on to `describe` so the failure's
   * remedy names the file (spec 2026-12-02-host-list-design.md, item 9).
   */
  attempt(args: GuiArgs, entryName?: string): Promise<AttemptResult>;
}

/**
 * What a failure is described against: the target and the TLS choice of THIS attempt, and the
 * ibm_hosts entry it came from, when it came from one.
 */
export interface AttemptTarget {
  readonly host: string;
  readonly port: number;
  readonly tls: boolean;
  readonly entryName?: string;
}

/**
 * THE USER'S TLS DEFAULT after one attempt: what the running Connect dialog's box starts at and what
 * a File-menu host entry's non-bare name falls back to (main.ts). An attempt from an ibm_hosts entry
 * (`entryName` set) leaves it alone -- the entry's `L:` or its absence decided that attempt's TLS,
 * not the user -- and any other attempt (the box, a non-entry recent) sets it to its own choice.
 *
 * DISTINCT FROM `tls.current` on purpose (review finding tls-1): that one follows EVERY attempt,
 * an entry's included, because the socket factory and `reconnect()` need the last attempt's real
 * TLS. Read for the box instead, it turned one plaintext entry into a plaintext default for every
 * host typed after it.
 */
export function userTlsAfter(previous: boolean, args: GuiArgs, entryName: string | undefined): boolean {
  if (entryName !== undefined) return previous;
  return (args.tls ?? DEFAULT_TLS).kind !== 'plaintext';
}

export function makeConnector(
  session: AttemptSession,
  tls: { current: TlsOptions },
  describe: (err: unknown, target: AttemptTarget) => string,
  /** The user's TLS default (`userTlsAfter`), moved at the start of each attempt that runs. */
  userTls?: { current: boolean },
): DialogConnector {
  // Terminal-type mode has no geometry setting, and setGeometry would throw: the model is fixed.
  const modelLocked = session.geometrySetting === undefined;
  let inFlight = false;
  // Set by core's `connecting`, cleared before each attempt's connect: whether THIS attempt got as
  // far as recording its target. Only one attempt runs at a time (`inFlight`), and the dialog is
  // the only connect path while one is running (see the module comment), so the flag is this
  // attempt's.
  let targetRecorded = false;
  session.on('connecting', () => { targetRecorded = true; });
  return {
    async attempt(args, entryName) {
      if (inFlight) return { ok: false, error: 'already connecting', modelLocked };
      // `parseGuiArgs` guarantees a host: it throws `MissingHostError` otherwise (args.ts, the
      // host check just before the host spec is resolved). This is that contract's enforcement
      // point -- if it is ever broken, fail loudly rather than quietly dialling localhost:23.
      // OUTSIDE the `try`, and before `inFlight` is set: a broken contract is OUR bug, not an
      // answer for the dialog's error line, so it THROWS -- main's handler turns that into a
      // rejected `invoke` (spec, "Error handling") -- and it leaves no flag behind to refuse the
      // next attempt as `already connecting`.
      if (args.host === undefined) throw new Error('attempt: args without a host');
      const host = args.host;
      inFlight = true;
      // At the START, whatever the outcome: the user pressed Connect with this box, and a failure
      // leaves the dialog showing it -- the next one opened should agree.
      if (userTls !== undefined) userTls.current = userTlsAfter(userTls.current, args, entryName);
      const port = args.port ?? 23;
      // This attempt's own choice, read once -- used below both to describe a failure (so the
      // wording is right even if the write below never happens) and, if we get that far, to
      // write `tls.current`.
      const chosenTls = args.tls ?? DEFAULT_TLS;
      // What was in force before this attempt: put back if the attempt fails before `connect()`
      // records its target (see the `catch`).
      const previousTls = tls.current;
      try {
        const now = session.geometrySetting;
        if (now !== undefined && args.model !== undefined) session.setGeometry({ ...now, model: args.model });
        // THE RULE (core `session.ts`'s `reconnect()`, "THE TLS TRAP"): write a new TLS choice
        // only immediately before a `connect()` to the target that choice belongs to, after
        // anything that can throw first, or a new choice ends up paired with the OLD target --
        // `connect()` records its target before dialling, and `reconnect()` later replays that
        // target through whichever choice is in force. `setGeometry` is the one thing above that
        // can throw, so the write happens here, after it.
        tls.current = chosenTls;
        targetRecorded = false;
        // `tn3270e` is a CONNECTION override (core `ConnectOptions`), not a session-wide one: the
        // session is built ONCE, from the first press's args, so its constructor-level
        // `tn3270e` is that first press's choice. Without passing it here too, every later
        // attempt -- and every `reconnect()` after -- would fall through to that stale
        // constructor value instead of THIS attempt's own (`args.tn3270e` from `-tn3270e` or an
        // `N:` host prefix; `?? true` is the product default, matching `defaultSession`'s "absent
        // means ON" and `cli/src/runner.ts`'s `Connect()` handler, which overrides the
        // process-wide flag with the host spec's `tn3270e` the same way).
        await session.connect(host, port, {
          tn3270e: args.tn3270e ?? true,
          ...(args.lus !== undefined && args.lus.length > 0 ? { lus: args.lus } : {}),
        });
        return { ok: true };
      } catch (err) {
        // THE OTHER HALF OF THE RULE: a `connect()` that throws BEFORE recording its target (its
        // own geometry resolve runs first) leaves `reconnect()` aimed at the OLD target, so the
        // new choice is taken back -- otherwise the old host is redialled with a choice made for
        // a different one, and a plaintext Hercules does not refuse a TLS handshake, it hangs.
        // Not reachable today (that resolve repeats rules `setGeometry` and the constructor have
        // already checked, and the GUI's measure cannot throw), so this does not rely on it.
        if (!targetRecorded) tls.current = previousTls;
        return {
          ok: false,
          error: describe(err, {
            host, port, tls: chosenTls.kind !== 'plaintext', ...(entryName !== undefined ? { entryName } : {}),
          }),
          modelLocked,
        };
      } finally {
        inFlight = false;
      }
    },
  };
}
