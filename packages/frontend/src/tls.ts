import { createConnection } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { readFileSync } from 'node:fs';
import { ConnectCancelledError, type Connection } from '@tn3270/core';

/**
 * TLS for the host connection, and the flags that select it.
 *
 * Separate from runner.ts for two reasons: runner.ts is already long and has one
 * job (command semantics), and this file needs `node:fs` to read a CA file,
 * which runner.ts deliberately does without so its commands stay testable with
 * no temp directory.
 *
 * `packages/core` is untouched by all of this. `Session` takes an injected
 * `connect: (host, port) => Connection` (core/src/session.ts), so the protocol
 * layer never learns that TLS exists — it is handed a `Connection` that happens
 * to be encrypted. Design: docs/superpowers/specs/2026-08-25-tls-support-design.md
 */

/**
 * How the socket is made. A discriminated union, so that once flags are
 * resolved, a contradictory combination cannot be represented at all.
 */
export type TlsOptions =
  | { readonly kind: 'plaintext' }
  | { readonly kind: 'tls'; readonly verify: boolean; readonly caFile?: string };

/** TLS on, verified against the system trust store. The product default. */
export const DEFAULT_TLS: TlsOptions = Object.freeze({ kind: 'tls', verify: true });

/**
 * How long the TLS handshake may stall before we give up and say so.
 *
 * NOT optional, and not a nicety. A plaintext 3270 host does not reject a TLS
 * handshake — IT HANGS. Hercules writes `IAC DO TERMINAL-TYPE` (ff fd 18) and
 * waits; OpenSSL reads that leading 0xff as a record content type and blocks for
 * a length that never arrives. Measured 2026-08-25 and pinned by
 * test/tls-harness.test.ts.
 *
 * An earlier version of this comment named the first option TN3270E (40). That
 * was wrong, and remeasuring on 2026-08-27 corrected it: NEITHER Hercules system
 * ever sends option 40 at all — both open with TERMINAL-TYPE (24) and go on to
 * BINARY and EOR. The hang mechanism is unaffected, since it turns on the leading
 * 0xff rather than on which option follows it, but the byte was misreported. See
 * docs/superpowers/specs/2026-08-27-stage2b-tn3270e-design.md for the full
 * negotiation capture from both hosts.
 * Without this deadline, `tn3270 localhost:3270` under a TLS default appears to
 * do nothing whatsoever.
 *
 * 10 s because a handshake is two round trips and these hosts are on a LAN or
 * loopback, while a genuinely slow link should not be called dead too early.
 */
export const HANDSHAKE_TIMEOUT_MS = 10_000;

/**
 * How long a PLAINTEXT connect may take before we give up and say so.
 *
 * Without it, a host that silently drops packets (a firewall, a powered-off LPAR behind a router)
 * leaves the connect to the OS's own SYN retries: measured 2026-11-09 on this Linux box, a connect
 * to TEST-NET 192.0.2.1 was still pending after 3 s and the kernel's `tcp_syn_retries=6` gives up
 * only after ~127 s. Through the GUI's Connect dialog or the TUI's prompt that was two minutes of
 * "Connecting to ..." with only Quit to press. The TLS path has this same deadline on its TCP
 * connect, and arms the handshake deadline above only once that connect succeeds -- until
 * 2026-11-12 it armed the handshake deadline before the connect, so an unanswered SYN under TLS
 * was misreported after 10 s as a host that never completed a handshake.
 *
 * 30 s, longer than the handshake deadline, because a connect has no handshake to blame: a slow first route
 * to a distant host is a real case, and a wrong refusal is worse than a slow one. It is a CONNECT
 * deadline only -- disarmed the moment the socket connects (see `tcpConnect`), never an idle
 * timer, for the same reason the TLS path clears its timeout after the handshake.
 */
export const CONNECT_TIMEOUT_MS = 30_000;

/** Raw flag state, before conflicts are resolved. */
export interface TlsFlags {
  insecure?: boolean;
  /** Undefined means "not mentioned", which resolves to verifying. */
  verify?: boolean;
  caFile?: string;
}

/** Usage text for the TLS flags, shared so the two front ends cannot drift. */
export const TLS_USAGE = '[-insecure] [-noverifycert] [-verifycert] [-cafile FILE]';

/**
 * Consumes a TLS flag if `flag` is one, returning how many extra argv entries it
 * ate; returns undefined if the flag is none of ours, so the caller's switch can
 * fall through to its own handling.
 *
 * Both front ends delegate here rather than each spelling the flags out, because
 * two copies of these rules is two things to keep in step. `resolveHostSpec` exists
 * for the same reason, on the other half of the same argument.
 */
export function takeTlsFlag(
  flags: TlsFlags,
  flag: string,
  value: string | undefined,
  usageError: (message: string) => Error,
): number | undefined {
  switch (flag) {
    case '-insecure':
      flags.insecure = true;
      return 0;
    // s3270's spelling is `-noverifycert` (include/resources.h:583), which we
    // adopt for free compatibility; `-no-verify` is accepted because it is what
    // a person guesses.
    case '-noverifycert':
    case '-no-verify':
      flags.verify = false;
      return 0;
    case '-verifycert':
      flags.verify = true;
      return 0;
    case '-cafile':
      if (value === undefined) {
        throw usageError('-cafile needs a PEM file, e.g. -cafile /etc/ssl/host.pem');
      }
      flags.caFile = value;
      return 1;
    default:
      return undefined;
  }
}

/**
 * Turns raw flags into a `TlsOptions`, rejecting contradictions.
 *
 * Contradictions are usage errors rather than precedence rules on purpose. If
 * `-insecure -cafile x.pem` quietly picked a winner, half the people who typed
 * it would get the opposite of what they meant, and one of those two outcomes is
 * an unencrypted connection. Better to refuse.
 *
 * `usageError` is injected because each front end has its own `UsageError` class
 * and each maps it to exit status 2; throwing our own would need both catch
 * blocks widened.
 */
export function resolveTls(flags: TlsFlags, usageError: (message: string) => Error): TlsOptions {
  if (flags.insecure === true) {
    if (flags.verify !== undefined || flags.caFile !== undefined) {
      throw usageError(
        '-insecure disables TLS, so it cannot be combined with -verifycert, -noverifycert or -cafile',
      );
    }
    return { kind: 'plaintext' };
  }
  if (flags.verify === false && flags.caFile !== undefined) {
    throw usageError(
      '-noverifycert and -cafile contradict each other: -cafile verifies against that PEM, -noverifycert verifies nothing',
    );
  }
  const verify = flags.verify !== false;
  return flags.caFile !== undefined
    ? { kind: 'tls', verify, caFile: flags.caFile }
    : { kind: 'tls', verify };
}

/**
 * How the session was started, which decides how a TLS remedy is worded. `'flag'` is a command
 * line, where `-insecure` is the fix; `'dialog'` is the GUI's Connect dialog, where there is no
 * command line to add a flag to and the fix is its TLS checkbox (spec
 * 2026-11-05-packaging-design.md section 2, "TLS hang"). `'prompt'` is the TUI's no-host prompt,
 * whose fix is answering `n` to its TLS question. `'hostsfile'` is a target that came from an
 * `ibm_hosts` entry, on any path: the entry's `L:` decides its TLS and nothing else overrides it,
 * so the only fix is the file (spec 2026-12-02-host-list-design.md items 8-9).
 */
export type TlsRemedy = 'flag' | 'dialog' | 'prompt' | 'hostsfile';

/**
 * The remedy-first lead for the two plaintext-host cases in `describeTlsError`, keyed by
 * `TlsRemedy` so a new remedy that forgot an entry here is a compile error rather than a
 * silently `undefined` one. `'flag'`'s `undefined` keeps the plain command-line wording. A
 * function, not a string, because `'hostsfile'`'s names the entry; the others ignore the name.
 */
const REMEDY_LEAD: Readonly<Record<TlsRemedy, (entryName: string | undefined) => string | undefined>> = {
  flag: () => undefined,
  dialog: () => 'Untick TLS in the Connect dialog',
  prompt: () => 'Answer n to TLS',
  // `the entry` only if a caller forgot the name: still the file, never a remedy that cannot work.
  hostsfile: (entryName) => `Remove L: from ${entryName ?? 'the entry'} in ibm_hosts`,
};

/**
 * Explains a TLS failure in terms of the flag that would change it.
 *
 * This mapping is most of the feature's usability. A TLS failure against a
 * plaintext host is otherwise indistinguishable from a host being down, and the
 * fix — one flag — is not guessable from `ECONNRESET`.
 *
 * `remedy: 'dialog'`, `'prompt'` and `'hostsfile'` reword only the two plaintext-host cases, the
 * only ones whose fix each has a control for -- the GUI's Connect dialog a TLS checkbox, the TUI's
 * prompt a yes/no question, an `ibm_hosts` entry its `L:` prefix, named by `entryName`: the entry's
 * `HostEntry.name` as spelled in the file (lookup is case-insensitive, so not necessarily what was
 * typed), not the host it resolved to. The certificate cases name flags none of them can set, which
 * is still the truth about how to fix them. `entryName` is read only by `'hostsfile'`. EVERY
 * REWORDING PUTS THE REMEDY FIRST, because a message is read by someone who may see only its start
 * (memory note *fixed-width-messages-lose-their-point*). The `'flag'` wording is left exactly as
 * it shipped.
 */
export function describeTlsError(
  code: string | undefined, host: string, port: number, remedy: TlsRemedy = 'flag',
  entryName?: string,
): string {
  // A failure BEFORE the TCP connection exists is not TLS's, even with TLS on: "TLS connection to
  // typo:23 failed (ENOTFOUND)" sends the reader to the TLS setting for a typo, and the Connect
  // dialog's and the TUI prompt's retry loops made it the message people see most (2026-11-09).
  // ECONNRESET is NOT in this set: it arrives after the connect, mid-handshake, and is TLS's.
  if (code !== undefined && Object.prototype.hasOwnProperty.call(CONNECT_WORDS, code)) {
    return describeConnectError(code, host, port);
  }
  const lead = REMEDY_LEAD[remedy](entryName);
  switch (code) {
    case 'HANDSHAKE_TIMEOUT':
      return lead !== undefined
        ? `${lead}: ${host}:${port} accepted the connection but never `
          + 'completed a TLS handshake, so it probably does not speak TLS — a Hercules or other '
          + 'vintage system.'
        : `${host}:${port} accepted the connection but never completed a TLS handshake. `
          + 'If it does not speak TLS — a Hercules or other vintage system — use -insecure.';
    case 'ERR_SSL_WRONG_VERSION_NUMBER':
    case 'ERR_SSL_PACKET_LENGTH_TOO_LONG':
      return lead !== undefined
        ? `${lead}: ${host}:${port} answered with something that is not `
          + 'TLS, so it is almost certainly a plaintext host.'
        : `${host}:${port} answered with something that is not TLS. `
          + 'It is almost certainly a plaintext host: use -insecure.';
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
      return `${host}:${port} presented a certificate that no trusted CA vouches for. `
        + 'Prefer -cafile FILE with a copy of its certificate, which still authenticates the '
        + 'host; -noverifycert also connects but authenticates nothing.';
    case 'ERR_TLS_CERT_ALTNAME_INVALID':
      return `${host}:${port} presented a valid certificate issued for a different name. `
        + 'Connect using the name on the certificate, or -noverifycert to ignore the mismatch.';
    case 'CERT_HAS_EXPIRED':
      return `${host}:${port} presented an expired certificate. `
        + 'Use -cafile with a current copy, or -noverifycert to ignore the expiry.';
    default:
      return `TLS connection to ${host}:${port} failed${code !== undefined ? ` (${code})` : ''}.`;
  }
}

/** Socket codes worth saying in words; anything else keeps Node's own message. */
const CONNECT_WORDS: Readonly<Record<string, string>> = {
  ECONNREFUSED: 'connection refused',
  ENOTFOUND: 'no such host',
  ETIMEDOUT: 'timed out',
  ENETUNREACH: 'network unreachable',
  EAI_AGAIN: 'name lookup failed, try again',
  // Our own code, from `tcpConnect`'s connect deadline (both paths); Node has none for a connect.
  CONNECT_TIMEOUT: `no answer within ${CONNECT_TIMEOUT_MS / 1000} s`,
  EHOSTUNREACH: 'host unreachable',
};

/**
 * Explains a PLAINTEXT connect failure -- one where TLS was never involved, so `describeTlsError`'s
 * "TLS connection to ... failed" would send the reader to a setting that was not on.
 *
 * The action and the target come first (`cannot connect to host:port`), for the same truncation
 * reason the dialog's and the prompt's TLS wording lead with their remedy. A code this does not
 * know keeps the underlying message when there is one, rather than inventing words for it.
 */
export function describeConnectError(
  code: string | undefined, host: string, port: number, message?: string,
): string {
  const target = `cannot connect to ${host}:${port}`;
  const words = code !== undefined ? CONNECT_WORDS[code] : undefined;
  if (words !== undefined) return `${target}: ${words} (${code})`;
  if (message !== undefined && message !== '') return `${target}: ${message}`;
  return code !== undefined ? `${target} (${code})` : target;
}

/** Wraps a socket as the `Connection` the core session consumes. */
function adapt(sock: import('node:net').Socket): Connection {
  const conn: Connection = {
    write: (b) => { sock.write(b); },
    close: () => { sock.destroy(); },
    onData: undefined,
    onClose: undefined,
    onError: undefined,
  };
  sock.on('data', (b: Buffer) => conn.onData?.(new Uint8Array(b)));
  sock.on('close', () => conn.onClose?.());
  return conn;
}

/**
 * Opens a connection to the host, encrypted or not.
 *
 * The plaintext path is byte-for-byte the behavior that shipped before TLS
 * existed, so `-insecure` is a true escape hatch rather than a differently
 * configured TLS path.
 */
export function tcpConnect(
  host: string,
  port: number,
  options: TlsOptions = DEFAULT_TLS,
  handshakeMs: number = HANDSHAKE_TIMEOUT_MS,
  connectMs: number = CONNECT_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<Connection> {
  // CANCELLABLE (15b C): the session aborts `signal` when `disconnect()` ends this attempt. Until
  // the promise settles, an abort destroys the socket, clears every deadline and rejects with
  // core's `ConnectCancelledError`; after it, the socket is the session's and the abort is ignored.
  // `conn.onError` is NOT called for a cancel: nothing failed, the operator asked for it.
  if (signal?.aborted === true) return Promise.reject(new ConnectCancelledError());
  if (options.kind === 'plaintext') {
    return new Promise((resolve, reject) => {
      const sock = createConnection({ host, port });
      const conn = adapt(sock);
      let settled = false;
      const onAbort = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        sock.destroy();
        reject(new ConnectCancelledError());
      };
      const done = (): void => { settled = true; signal?.removeEventListener('abort', onAbort); };
      signal?.addEventListener('abort', onAbort, { once: true });
      // AN EXPLICIT TIMER, NOT the socket's `timeout` option: that one is an INACTIVITY timer and
      // would have to be cleared on connect by hand (the TLS path below does exactly that). This
      // timer is cleared on connect and on error, so it can never fire on a live, idle session.
      const deadline = setTimeout(() => {
        const e: Error & { code?: string } =
          new Error(describeConnectError('CONNECT_TIMEOUT', host, port));
        e.code = 'CONNECT_TIMEOUT';
        done();
        sock.destroy();
        reject(e);
      }, connectMs);
      sock.on('error', (e: Error) => { clearTimeout(deadline); done(); conn.onError?.(e); reject(e); });
      sock.on('connect', () => { clearTimeout(deadline); done(); resolve(conn); });
    });
  }

  let ca: Buffer | undefined;
  if (options.caFile !== undefined) {
    try {
      ca = readFileSync(options.caFile);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return Promise.reject(new Error(`-cafile ${options.caFile} cannot be read: ${msg}`));
    }
  }

  return new Promise((resolve, reject) => {
    const sock = tlsConnect({
      host,
      port,
      rejectUnauthorized: options.verify,
      ...(ca !== undefined ? { ca: [ca] } : {}),
      // NO `timeout` OPTION HERE. Node arms it the moment the socket is created, BEFORE the TCP
      // connect, so it was a deadline on the connect as much as on the handshake: a host that never
      // answered the SYN was reported after 10 s as having "accepted the connection but never
      // completed a TLS handshake", where `-insecure` said "cannot connect ... no answer within
      // 30 s" (README audit, 2026-11-12). The two deadlines are armed separately below.
    });
    const conn = adapt(sock);
    let settled = false;
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(connectDeadline);
      sock.setTimeout(0);
      sock.destroy();
      reject(new ConnectCancelledError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    // THE SAME CONNECT DEADLINE AS THE PLAINTEXT PATH, an explicit timer for the reason given
    // there. `fail('CONNECT_TIMEOUT')` words it through `describeTlsError`, which hands every
    // connect-stage code to `describeConnectError`, so the message is the plaintext one exactly.
    const connectDeadline = setTimeout(() => { fail('CONNECT_TIMEOUT'); }, connectMs);
    const fail = (code: string | undefined, err?: Error) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      clearTimeout(connectDeadline);
      const e: Error & { code?: string } = new Error(describeTlsError(code, host, port), { cause: err });
      // THE CODE RIDES ALONG so a front end can re-word the remedy for how the session was started
      // (`describeTlsError`'s `remedy`); the message above is the command-line wording. Our own
      // HANDSHAKE_TIMEOUT has no underlying error, so `code` itself is it; otherwise only a real
      // library code is copied -- `fail` is also handed a bare message when there is none, and that
      // is not a code.
      const realCode = err !== undefined ? (err as NodeJS.ErrnoException).code : code;
      if (realCode !== undefined) e.code = realCode;
      conn.onError?.(e);
      sock.destroy();
      reject(e);
    };

    // The handshake deadline starts only once TCP is up: from here on the host HAS accepted the
    // connection, which is what HANDSHAKE_TIMEOUT's words say. The socket's own `timeout` is the
    // handshake deadline (measured to fire on a stalled handshake, test/tls-harness.test.ts).
    sock.on('connect', () => {
      clearTimeout(connectDeadline);
      if (!settled) sock.setTimeout(handshakeMs);
    });
    sock.on('timeout', () => { fail('HANDSHAKE_TIMEOUT'); });
    sock.on('error', (e: NodeJS.ErrnoException) => {
      // After a successful handshake this is an ordinary mid-session socket
      // error, which belongs to the session, not to connect().
      if (settled) { conn.onError?.(e); return; }
      fail(e.code ?? e.message, e);
    });
    sock.on('secureConnect', () => {
      // MANDATORY. `timeout` is an INACTIVITY timer, not a handshake timer: a
      // 3270 session is idle for as long as the user is reading the screen, so
      // leaving it armed would drop live sessions at think-time. There is a
      // regression test for exactly this, because it is the line an implementer
      // would naturally omit.
      sock.setTimeout(0);
      clearTimeout(connectDeadline);   // already cleared by `connect`; this keeps it unconditional
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve(conn);
    });
  });
}
