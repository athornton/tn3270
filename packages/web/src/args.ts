import { randomBytes } from 'node:crypto';
import {
  resolveGeometry, OversizeError, TerminalTypeError, type CodePage, type Oversize, type Session,
} from '@tn3270/core';
import {
  codePageFlag, sbcsCgcsgidFlag, withSbcsCgcsgid, defaultSession, parseCharClass, resolveHostSpec, takeOversizeFlag, takeTlsFlag,
  OVERSIZE_USAGE, TLS_USAGE,
  type TlsFlags, type TlsOptions,
} from '@tn3270/frontend';
import { FONT_NAMES, parseFontName, type FontName } from '@tn3270/canvas';
import { measureViewport } from './viewport.js';

/**
 * The gateway's arguments.
 *
 * ## TWO TLS DIRECTIONS, DELIBERATELY DIFFERENT SPELLINGS
 *
 * `--tls-cert` and `--tls-key` are how THE BROWSER VERIFIES US. `-insecure`, `-cafile`,
 * `-noverifycert` and the `L:` prefix are `frontend`'s and are how WE VERIFY THE MAINFRAME. The
 * long `--tls-` prefix versus s3270's short flags is the whole point: a reader must not be able to
 * mistake one direction for the other. Treat any new flag that could be read either way as a
 * defect.
 *
 * ## AUTH IS OFF BY DEFAULT, AND THE LOOPBACK BIND IS WHAT MAKES THAT DEFENSIBLE
 *
 * The user's call, 2026-09-16, having previously had it the other way. The two defaults are a
 * PAIR and must be read together: the gateway binds `127.0.0.1`, so out of the box only a process
 * on this machine can reach it, and requiring a token from a local operator against their own
 * emulator is friction that buys nothing. `--auth on` generates a token, prints it once in the
 * startup URL, and thereafter carries it in an `HttpOnly` cookie.
 *
 * **THE DANGEROUS COMBINATION IS `--bind` OFF LOOPBACK WITH AUTH OFF**, and that is not a warning
 * about a flag someone typed -- it is now the DEFAULT half of it. `main.ts` therefore warns on
 * exactly that pair rather than on `--auth off` alone, which would otherwise print on every single
 * run and be learned as noise. Note also what a token is and is not: `--tls-cert` protects the
 * traffic, the token protects ACCESS, and neither substitutes for the other.
 *
 * ## `hostTls` IS RAW, NOT RESOLVED
 *
 * `takeTlsFlag` only records what was typed (`-insecure`, `-cafile FILE`, ...); it does not
 * decide anything. Turning that into an actual `TlsOptions` is `resolveTls`'s job, and it is
 * deliberately left to whichever later task opens the connection to the mainframe -- this file
 * is argument parsing only, per the plan for this task.
 *
 * ## `--allow-origin` EXISTS BECAUSE THE COMMON PROXY DEFAULT BREAKS THE HOST COMPARISON
 *
 * It is REPEATABLE and it is NOT redundant with `handshake.ts`'s Origin-versus-Host check.
 * MEASURED: nginx's default `proxy_set_header Host $proxy_host` and Apache's default
 * `ProxyPreserveHost Off` rewrite Host to the upstream address, so a browser at `https://gw.example`
 * reaches us as `Host: 127.0.0.1:8270` and no legitimate browser can ever match. Exact strings
 * only -- see the note in `handshake.ts` for why no wildcard form is accepted.
 */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export interface WebArgs {
  readonly host: string;
  readonly port: number;
  readonly bind: string;
  readonly listen: number;
  readonly auth: boolean;
  readonly token: string;
  readonly graceMs: number;
  readonly maxSessions: number;
  /** Extra Origins the upgrade check accepts verbatim, in the order given. Empty by default. */
  readonly allowOrigins: readonly string[];
  readonly tls?: { cert: string; key: string; chain?: string };
  readonly replay?: string;
  /**
   * Print every action applied, for `browser-keys.mjs`.
   *
   * REFUSED WITHOUT `--replay`, and that is a privacy control rather than tidiness. A `type`
   * action carries the text typed, so on a live gateway this would put an operator's PASSWORD on
   * stdout -- and unlike the GUI's equivalent seam, a gateway is a long-lived server whose stdout
   * is routinely a log file. Replay can reach no host, which is what makes a logged keystroke safe.
   * The GUI gates its own action log the same way (`gui/src/main.ts`, `logActions`).
   */
  readonly logActions: boolean;
  readonly hostTls: TlsFlags;
  readonly model?: string;
  readonly scheme?: string;
  /** Request BIND-IMAGE. Absent means the default, which is on. */
  readonly bindImage?: boolean;
  /**
   * Advertise Query Reply (DDM), enabling DFT file transfer. Absent means the
   * default, which is ON as of 2026-09-29 -- see SessionOptions.ddm; `-ddm off`
   * clears it.
   */
  readonly ddm?: boolean;
  /** Range-check a BIND's geometry. Absent means the default, which is on. */
  readonly bindLimit?: boolean;
  /**
   * Device-name template for NEW-ENVIRON's DEVNAME uservar. Absent means we refuse
   * telnet option 39 entirely -- see `SessionOptions.devname`. Single-dashed like
   * `-model` and `-bind-image`: a flag inherited from the mainframe-client vocabulary,
   * not one of the gateway's own (`--bind`, `--listen`, ...).
   */
  readonly devname?: string;
  /** `-codepage NAME` / `-charset NAME`: the host code page for every session this gateway serves. Absent means core's default, `bracket`. */
  readonly codePage?: CodePage;
  /** `-mono`: every session this gateway serves is a mono 3278. */
  readonly mono?: boolean;
  /** `-highlightbold`: intensified fields bold in 3279 mode, every session (x3270's highlightBold). */
  readonly highlightBold?: boolean;
  /** `-cursorcolor`: a fixed red cursor, every session (x3270's useCursorColor). */
  readonly cursorColor?: boolean;
  /** `-nooverlaypaste`: x3270's overlayPaste off (on by default, `Common/glue.c:482`), every session. */
  readonly noOverlayPaste?: boolean;
  /** `-marginedpaste`: x3270's marginedPaste on (off by default, `x3270/resources.c:387-388`), every session. */
  readonly marginedPaste?: boolean;
  /**
   * `-selecturl`: x3270's selectUrl on (15d piece C2): a double click on a URL selects the whole
   * URL rather than one word (`resolveClick`'s `selectUrl` option), every session. Off by default
   * here, ON by default in x3270 (`x3270/resources.c:411-412`) -- spec Decision 3, the same
   * reason the GUI's `-selecturl` (`gui/src/args.ts`) defaults off. The gateway itself never opens
   * the URL; that is the browser's job, on `main.ts:729`'s `outcome.url`.
   */
  readonly selectUrl?: boolean;
  /**
   * `-oversize <cols>x<rows>|auto|none`. Absent means `none`. `auto` is allowed: the gateway's
   * window is each BROWSER's viewport, sent in `hello` and on every resize and measured at scale 1
   * at each connect (`viewport.ts`). A combination a connect would refuse is refused at parse time.
   */
  readonly oversize?: Oversize;
  /**
   * `-visualbell`: ring the host's alarm (core's `'alarm'` event) as a flash in the browser
   * instead of the default WebAudio tone -- x3270's `visualBell` resource (`screen.c:5457`), and
   * the SAME SPELLING the GUI's `-visualbell` uses (`gui/src/args.ts`), since the spec calls for
   * one flag across every front end. Absent means the default, which is the audible tone.
   *
   * ONE SETTING FOR THE WHOLE GATEWAY PROCESS, not a per-browser choice: every session this
   * process serves rings the same way, because there is no per-connection equivalent of the GUI's
   * own window to flash instead of beeping -- `main.ts` reads this once per alarm and sends it as
   * the `visual` field of the `alarm` server message (`protocol.ts`).
   */
  readonly visualBell?: boolean;
  /**
   * `-efont NAME`: the emulator font, one of canvas's `FONT_NAMES` (x3270's `-efont`, the same
   * spelling the GUI takes). Absent means `DEFAULT_FONT`, `3270`, which is what the gateway drew
   * before the flag existed.
   *
   * ONE FONT FOR THE WHOLE GATEWAY PROCESS, like `-codepage`: `buildServer` reads this atlas once
   * at startup and sends it to every browser in its `atlas` message, and `-oversize auto` measures
   * every browser's viewport with this font's cell. The page has no font control; that is the
   * GUI's View menu only (spec Decision 3).
   */
  readonly efont?: FontName;
  /**
   * `-cc SPEC`: x3270's `charClass` resource, the character classes a double-click's word is
   * made of (`frontend/src/charClass.ts`). Absent means `DEFAULT_CHAR_CLASS`. ONE TABLE FOR THE
   * WHOLE GATEWAY PROCESS, like `-visualbell`: `buildServer` parses it once.
   *
   * KEPT AS THE RAW STRING, already proven to parse here, so a bad value is a usage error at
   * startup naming `-cc`; `buildServer` parses it again into the table. STRICT, NO TRIMMING, like
   * x3270's own command-line `-cc`.
   */
  readonly charClass?: string;
}

/** One flag that takes a value, or throw naming the flag rather than the index. */
function value(argv: string[], i: number, flag: string): string {
  const v = argv[i + 1];
  if (v === undefined) throw new UsageError(`${flag} needs a value`);
  return v;
}

function positiveInt(raw: string, flag: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new UsageError(`${flag} needs a positive integer`);
  return n;
}

/**
 * Like `positiveInt`, but for `--listen` only: 0 is a real value there, not a typo. Port 0 means
 * "let the OS pick an ephemeral port", which the integration and TLS harnesses rely on to avoid
 * colliding on a fixed port. `--grace 0` and `--max-sessions 0` are still nonsense -- a zero-length
 * grace window and a zero-session cap describe a gateway that can do nothing -- so they keep using
 * `positiveInt` and must keep throwing.
 */
function nonNegativeInt(raw: string, flag: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new UsageError(`${flag} needs a non-negative integer`);
  return n;
}

/** The gateway's usage line: every flag `parseWebArgs` accepts (a test checks it). */
export const USAGE = 'usage: tn3270-web [--bind ADDR] [--listen PORT] [--token TOKEN] [--auth on|off] '
  + '[--allow-origin ORIGIN]... [--grace SECONDS] [--max-sessions N] [--tls-cert FILE --tls-key FILE '
  + '[--tls-chain FILE]] [--replay TRACE] [--log-actions] [-model M] [-scheme S] [-bind-image on|off] '
  + '[-bind-limit on|off] [-ddm on|off] [-devname NAME] [-codepage|-charset NAME] [-sbcscgcsgid N] [-efont NAME] '
  + '[-mono] [-highlightbold] [-cursorcolor] [-visualbell] [-nooverlaypaste] [-marginedpaste] [-selecturl] [-cc SPEC] '
  + `${OVERSIZE_USAGE} ${TLS_USAGE} [prefix:][LU,LU@]host[:port]`;

export function parseWebArgs(argv: readonly string[]): WebArgs {
  const rest: string[] = [];
  const hostTls: TlsFlags = {};
  // Repeatable, so it accumulates rather than being overwritten by the last occurrence.
  const allowOrigins: string[] = [];
  let bind = '127.0.0.1';
  let listen = 8270;
  // OFF by default; see the note above on why the loopback bind is the other half of this.
  let auth = false;
  let token: string | undefined;
  let graceMs = 60_000;
  let maxSessions = 16;
  let cert: string | undefined;
  let key: string | undefined;
  let chain: string | undefined;
  let logActions = false;
  let replay: string | undefined;
  let model: string | undefined;
  let scheme: string | undefined;
  let bindImage: boolean | undefined;
  let ddm: boolean | undefined;
  let bindLimit: boolean | undefined;
  let devname: string | undefined;
  let codePage: CodePage | undefined;
  let sbcsCgcsgid: number | undefined;
  let mono: boolean | undefined;
  let highlightBold: boolean | undefined;
  let cursorColor: boolean | undefined;
  let noOverlayPaste: boolean | undefined;
  let marginedPaste: boolean | undefined;
  let selectUrl: boolean | undefined;
  let visualBell: boolean | undefined;
  let efont: FontName | undefined;
  let charClass: string | undefined;
  const geometry: { oversize?: Oversize } = {};

  const args = [...argv];
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    // The host-side TLS flags belong to frontend; it consumes what it recognizes and
    // reports, via `eaten`, how many EXTRA argv entries (beyond the flag itself) it ate --
    // 0 for a bare flag like `-insecure`, 1 for one that takes a value like `-cafile FILE`.
    // `undefined` means "not one of mine", so the switch below still gets a turn.
    const eaten = takeTlsFlag(hostTls, a, args[i + 1], (m) => new UsageError(m));
    if (eaten !== undefined) { i += eaten; continue; }
    const oversizeEaten = takeOversizeFlag(geometry, a, args[i + 1], (m) => new UsageError(m));
    if (oversizeEaten !== undefined) { i += oversizeEaten; continue; }
    switch (a) {
      case '--bind': bind = value(args, i, a); i += 1; continue;
      case '--listen': listen = nonNegativeInt(value(args, i, a), a); i += 1; continue;
      case '--token': token = value(args, i, a); i += 1; continue;
      case '--auth': {
        const v = value(args, i, a); i += 1;
        if (v !== 'on' && v !== 'off') throw new UsageError('--auth takes on or off');
        auth = v === 'on';
        continue;
      }
      case '--allow-origin': allowOrigins.push(value(args, i, a)); i += 1; continue;
      case '--grace': graceMs = positiveInt(value(args, i, a), a) * 1000; i += 1; continue;
      case '--max-sessions': maxSessions = positiveInt(value(args, i, a), a); i += 1; continue;
      case '--tls-cert': cert = value(args, i, a); i += 1; continue;
      case '--tls-key': key = value(args, i, a); i += 1; continue;
      case '--tls-chain': chain = value(args, i, a); i += 1; continue;
      case '--replay': replay = value(args, i, a); i += 1; continue;
      case '--log-actions': logActions = true; continue;
      case '-model': model = value(args, i, a); i += 1; continue;
      case '-scheme': scheme = value(args, i, a); i += 1; continue;
      case '-bind-image': {
        const v = value(args, i, a); i += 1;
        if (v !== 'on' && v !== 'off') {
          throw new UsageError(`-bind-image takes on or off, not ${JSON.stringify(v)}`);
        }
        bindImage = v === 'on';
        continue;
      }
      case '-ddm': {
        const v = value(args, i, a); i += 1;
        if (v !== 'on' && v !== 'off') {
          throw new UsageError(`-ddm takes on or off, not ${JSON.stringify(v)}`);
        }
        ddm = v === 'on';
        continue;
      }
      case '-bind-limit': {
        const v = value(args, i, a); i += 1;
        if (v !== 'on' && v !== 'off') {
          throw new UsageError(`-bind-limit takes on or off, not ${JSON.stringify(v)}`);
        }
        bindLimit = v === 'on';
        continue;
      }
      case '-devname': devname = value(args, i, a); i += 1; continue;
      case '-mono': mono = true; continue;
      case '-highlightbold': highlightBold = true; continue;
      case '-cursorcolor': cursorColor = true; continue;
      case '-nooverlaypaste': noOverlayPaste = true; continue;
      case '-marginedpaste': marginedPaste = true; continue;
      case '-selecturl': selectUrl = true; continue;
      case '-codepage':
      case '-charset':
        codePage = codePageFlag(a, args[i + 1], (m) => new UsageError(m)); i += 1; continue;
      case '-sbcscgcsgid':
        sbcsCgcsgid = sbcsCgcsgidFlag(a, args[i + 1], (m) => new UsageError(m)); i += 1; continue;
      case '-efont': {
        // The missing-value message names the seven, as `-codepage`'s does (codePageFlag) and the
        // GUI's `-efont` does, rather than `value()`'s bare "needs a value".
        const v = args[i + 1];
        if (v === undefined) throw new UsageError(`-efont needs a value: ${FONT_NAMES.join(', ')}`);
        i += 1;
        // parseFontName throws a plain Error naming the seven. Rethrown as a UsageError, so `run()`
        // prints the message alone and exits 2, as for every other bad flag. A plain Error would
        // print as `Error: -efont takes ...` (`run()`'s `String(err)`).
        try {
          efont = parseFontName(v, a);
        } catch (err) {
          throw new UsageError(err instanceof Error ? err.message : String(err));
        }
        continue;
      }
      // Bare, like the GUI's own `-visualbell` -- no `on`/`off` value, unlike the mainframe-client
      // flags just above. See `WebArgs.visualBell` for why this is one flag across every front end.
      case '-visualbell': visualBell = true; continue;
      case '-cc': {
        const v = value(args, i, a); i += 1;
        // `parseCharClass` throws a plain Error naming `-cc`; rethrown as a UsageError for
        // `-efont`'s reason above, so `run()` prints the message alone and exits 2.
        try { parseCharClass(v); } catch (err) {
          throw new UsageError(err instanceof Error ? err.message : String(err));
        }
        charClass = v;
        continue;
      }
      default:
        if (a.startsWith('-')) throw new UsageError(`unknown flag ${a}`);
        rest.push(a);
    }
  }

  if (rest.length === 0) throw new UsageError('a host is required, as HOST:PORT');
  if (rest.length > 1) throw new UsageError(`unexpected argument ${rest[1]}`);
  // One TLS half without the other would otherwise start a PLAINTEXT gateway that the operator
  // believes is encrypted, which is worse than refusing.
  if (cert !== undefined && key === undefined) throw new UsageError('--tls-cert needs --tls-key');
  if (key !== undefined && cert === undefined) throw new UsageError('--tls-key needs --tls-cert');

  // `resolveHostSpec` takes the raw argument and an error constructor -- not the TLS flags,
  // which it never consults -- and returns the LU list and TN3270E preference alongside host
  // and port. Only host/port are surfaced here; threading LUs and TN3270E through is for
  // whichever later task actually opens the mainframe connection.
  // See `WebArgs.logActions`: the log carries typed text, so it is refused unless the session can
  // reach no host at all.
  if (logActions && replay === undefined) {
    throw new UsageError('--log-actions needs --replay: it prints typed text, including passwords');
  }

  const resolved = resolveHostSpec(rest[0]!, (m) => new UsageError(m));

  // Refuse at PARSE time whatever `resolveGeometry` would refuse at connect -- the CLI's, TUI's
  // and GUI's check, one call. The measure is a STAND-IN reporting no window, so `auto` passes
  // every rule it can break and then takes the "no window size known" fallback without any browser
  // having said anything. Without this, a bad `-oversize` would surface only on the first
  // browser's `hello`, as a failed session, rather than to the operator who typed it.
  const oversize = geometry.oversize;
  if (oversize !== undefined) {
    try {
      resolveGeometry({ ...(model !== undefined ? { model } : {}), oversize }, () => undefined);
    } catch (e) {
      // An unknown `-model` is refused here too, before any oversize rule, as TerminalTypeError --
      // mapped like OversizeError, so `run()` prints the message alone and exits 2.
      if (e instanceof OversizeError || e instanceof TerminalTypeError) throw new UsageError(e.message);
      throw e;
    }
  }

  /**
   * WHAT THIS GATEWAY CANNOT HONOR IN A HOST ARGUMENT, REFUSED BY NAME.
   *
   * `resolveHostSpec` parses the full `[prefix:][LU,LU@]host[:port]` shape, and this file used only
   * `host` and `port` from it — so an LU list and `N:` were accepted and SILENTLY IGNORED. Measured:
   * `LUA,LUB@127.0.0.1:3270` started the gateway and served happily, having quietly dropped the LU
   * selection an operator had asked for. That is exactly the defect stage 2b's Task 12 fixed for the
   * CLI and TUI, reintroduced here, and it breaks this project's own stated rule: a prefix that
   * changes what goes on the wire but is not implemented is refused by name rather than ignored.
   *
   * Both are per-CONNECTION properties, and this gateway opens one connection per session from a
   * single command line, so honoring them would mean deciding what an LU list even means across
   * sixteen concurrent sessions. Refusing is honest until that question has an answer.
   *
   * `L:` is NOT refused: it asks for TLS to the host, which is already this client's default. It is
   * refused only alongside `-insecure`, where obeying one means disobeying the other — the same
   * silent-downgrade reasoning as `runner.ts`.
   */
  if (resolved.lus.length > 0) {
    throw new UsageError(
      'an LU list is not supported by the gateway: an LU is a property of one connection, and this '
      + 'serves many sessions from one command line',
    );
  }
  if (resolved.tn3270e === false) {
    throw new UsageError('the N: host prefix is not supported by the gateway');
  }
  if (resolved.tlsRequested && hostTls.insecure === true) {
    throw new UsageError(
      'the L: host prefix asks for TLS to the host, but -insecure disables it; connecting in the '
      + 'clear would be a silent downgrade',
    );
  }

  return {
    host: resolved.host,
    port: resolved.port,
    bind, listen, auth,
    token: token ?? randomBytes(16).toString('hex'),
    graceMs, maxSessions, allowOrigins,
    ...(cert !== undefined && key !== undefined
      ? { tls: { cert, key, ...(chain !== undefined ? { chain } : {}) } } : {}),
    ...(replay !== undefined ? { replay } : {}),
    logActions,
    hostTls,
    ...(model !== undefined ? { model } : {}),
    ...(scheme !== undefined ? { scheme } : {}),
    ...(bindImage === undefined ? {} : { bindImage }),
    ...(ddm === undefined ? {} : { ddm }),
    ...(bindLimit === undefined ? {} : { bindLimit }),
    ...(devname === undefined ? {} : { devname }),
    ...(codePage === undefined && sbcsCgcsgid === undefined ? {} : { codePage: withSbcsCgcsgid(codePage, sbcsCgcsgid)! }),
    ...(mono === undefined ? {} : { mono }),
    ...(highlightBold === undefined ? {} : { highlightBold }),
    ...(cursorColor === undefined ? {} : { cursorColor }),
    ...(noOverlayPaste === undefined ? {} : { noOverlayPaste }),
    ...(marginedPaste === undefined ? {} : { marginedPaste }),
    ...(selectUrl === undefined ? {} : { selectUrl }),
    ...(oversize === undefined ? {} : { oversize }),
    ...(visualBell === undefined ? {} : { visualBell }),
    ...(efont === undefined ? {} : { efont }),
    ...(charClass === undefined ? {} : { charClass }),
  };
}

/** What one gateway session needs beyond its `Session`: the box its `auto` measure reads. */
export interface GatewaySession {
  readonly session: Session;
  /** Replace the browser viewport the next connect measures. `undefined`: no window size known. */
  setViewport(viewport: { readonly width: number; readonly height: number } | undefined): void;
}

/**
 * Builds one gateway session, from the parsed arguments -- the other front ends' `buildSession`,
 * HERE rather than inline in `main.ts`'s factory so a test drives this code and not a copy of it.
 *
 * ALWAYS GEOMETRY MODE: the gateway has no `--terminal-type`, so the model and the oversize are the
 * whole setting, and `-model` alone with `oversize: none` resolves to exactly the model's own
 * terminal type and alternate, as `resolveTerminalType`/`resolveAlternateSize` gave before.
 *
 * THE VIEWPORT IS A PER-SESSION MUTABLE BOX, captured by the measure and replaced through
 * `setViewport`. The measure reads it WHEN `connect()` CALLS IT -- every connect and reconnect --
 * so whatever the tab attached at that moment last said is what the host is sized from. `initial`
 * is the creating hello's, set before this returns and so before the factory's connect.
 */
export function buildSession(
  args: WebArgs,
  hostTls: TlsOptions,
  cell: { readonly width: number; readonly height: number },
  initial: { readonly width: number; readonly height: number } | undefined,
): GatewaySession {
  let viewport = initial;
  const session = defaultSession(
    undefined, hostTls, undefined, undefined, args.bindImage, args.bindLimit, args.devname, args.ddm,
    {
      setting: {
        ...(args.model !== undefined ? { model: args.model } : {}),
        oversize: args.oversize ?? { kind: 'none' },
      },
      measure: () => measureViewport(viewport, cell),
    },
    args.codePage, args.mono,
  );
  return { session, setViewport: (v) => { viewport = v; } };
}

/**
 * Every `lastGeometryNotice` -- an `auto` that fell back to the model -- on stderr, beside the
 * `host ... unreachable` line, as the spec's "Data flow on a connect" item 2 asks. PREFIXED WITH
 * THE SESSION ID'S FIRST 8 CHARACTERS, because one gateway serves many sessions and each falls back
 * on its own browser's window. Registered before the first connect; `connect()` emits 'geometry'
 * after resolving and before any socket I/O, so that first connect is covered too.
 */
export function printGeometryNotices(
  session: Session, id: string, stderr: { write(text: string): unknown },
): void {
  session.on('geometry', () => {
    const notice = session.lastGeometryNotice;
    if (notice !== undefined) stderr.write(`${id.slice(0, 8)}: ${notice}\n`);
  });
}
