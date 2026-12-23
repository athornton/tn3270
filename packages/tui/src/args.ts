/**
 * The TUI's command line: `parseArgs`, its result `TuiArgs`, and `UsageError`.
 *
 * Its own module, not main.ts, so the no-host prompt (connectPrompt.ts) can run its answers
 * through the same parser without importing main.ts -- which imports the prompt, and would make
 * the two a cycle. main.ts re-exports all three, so `import { parseArgs } from './main.js'` still
 * works.
 */

import { resolveGeometry, OversizeError, type CodePage, type Oversize } from '@tn3270/core';
import {
  codePageFlag, sbcsCgcsgidFlag, withSbcsCgcsgid, resolveHostSpec, resolveScheme, SCHEME_NAMES, takeTlsFlag,
  takeOversizeFlag, resolveTls,
  type Scheme, type TlsFlags, type TlsOptions,
} from '@tn3270/frontend';
import type { Depth } from './colors.js';

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export interface TuiArgs {
  model?: string;
  terminalType?: string;
  /** Absent means detect from terminfo. */
  colors?: Depth;
  /** `-scheme`. Absent means the readable default. */
  scheme?: Scheme;
  /** The bare hostname: prefixes and the LU list are stripped by `resolveHostSpec`. */
  host?: string;
  /**
   * The index in argv of the positional host token, as typed: the token an ibm_hosts lookup
   * replaces (`resolvePositional` in main.ts; GuiArgs.hostIndex is the GUI's). Absent with no host.
   */
  hostIndex?: number;
  /** Resolved and range-checked. Absent only when no host was given at all. */
  port?: number;
  /** LU names from the host argument, in the order written. Empty if none. */
  lus?: readonly string[];
  /** How the socket is made. Absent only before `resolveTls` has run. */
  tls?: TlsOptions;
  /** Offer TN3270E. Absent means the default, which is on. */
  tn3270e?: boolean;
  /** Request BIND-IMAGE. Absent means the default, which is on. */
  bindImage?: boolean;
  /**
   * Advertise Query Reply (DDM), which lets a host choose DFT file transfer
   * instead of CUT. Absent means the default, which is ON as of 2026-09-29,
   * same as the other capability flags here; `-ddm off` clears it. See
   * `SessionOptions.ddm`.
   */
  ddm?: boolean;
  /** Range-check a BIND's geometry. Absent means the default, which is on. */
  bindLimit?: boolean;
  /**
   * Device-name template for NEW-ENVIRON's DEVNAME uservar. Absent means we refuse
   * telnet option 39 entirely -- see `SessionOptions.devname`.
   */
  devname?: string;
  /** `-codepage NAME` / `-charset NAME`: the host code page. Absent means core's default, `bracket`. */
  codePage?: CodePage;
  /** -sbcscgcsgid N: x3270's sbcsCgcsgid; folded into codePage by withSbcsCgcsgid at the end of parsing. */
  sbcsCgcsgid?: number;
  /** `-mono`: every model is a mono 3278 (x3270's -mono). */
  mono?: boolean;
  /** `-highlightbold`: intensified fields in SGR bold in 3279 mode (x3270's highlightBold). */
  highlightBold?: boolean;
  /**
   * `-oversize <cols>x<rows>|auto|none`. Absent means `none`: the model's own alternate size.
   * Unlike the CLI's, `auto` is allowed -- there is a terminal to measure, at every connect and
   * reconnect (see `buildSession`). A combination `resolveGeometry` would refuse at connect is
   * refused at parse time instead; see `parseArgs`'s check after the flag loop.
   */
  oversize?: Oversize;
  /**
   * `-visualbell`: ring the host's alarm (core's `'alarm'` event) as a reverse-screen flash
   * (`ESC [ ? 5 h` then `ESC [ ? 5 l`, as xterm's own visual bell does) instead of writing BEL --
   * the same spelling the GUI's and the web gateway's `-visualbell` use, since the spec calls for
   * one flag across every front end. Absent means the default, which is BEL.
   */
  visualBell?: boolean;
  /**
   * `-nomouse`: `false` leaves the terminal's mouse alone (no xterm mouse reporting), so the
   * terminal's own selection works unmodified. OUR flag: c3270 has no `-nomouse`, only its `mouse`
   * resource (Common/c3270/c3270.c:2206, :2394), settable by `-xrm` or a profile. Absent means on:
   * a release of button 1 on a screen cell moves the cursor.
   */
  mouse?: boolean;
  /**
   * `-hostsfile PATH`: the `ibm_hosts` file to read instead of the default beside `tui.json` (15b,
   * spec items 3 and 19). AS TYPED: `~` and `$NAME` are expanded when the file is loaded
   * (`hostsFilePath`), and a relative path is made absolute only by `-save`. Absent means the
   * default location.
   */
  hostsFile?: string;
  /** `-save`: write this run's stored settings (file and flags) to `tui.json`. Not itself stored. */
  save?: boolean;
}

/**
 * `--colors` accepts what a user would think to type, including `16m`.
 *
 * `auto` is spelled out rather than being only the default, so a keymap or shell
 * alias can pass it explicitly and get detection back.
 */
const COLOR_WORDS: Readonly<Record<string, Depth>> = Object.freeze({
  '0': 0, 'none': 0, 'mono': 0,
  '8': 8,
  '16': 16,
  '256': 256,
  '16m': 16777216, 'truecolor': 16777216, '24bit': 16777216, '16777216': 16777216,
});

/**
 * Parse the argument vector.
 *
 * The flag spellings match the CLI's (`-model`, `--terminal-type`) so the two
 * front ends stay legible side by side, and an unrecognized flag is an error for
 * the same reason it is there: silently ignoring one produces a session that
 * negotiates something nobody asked for.
 *
 * The one difference is that a bare argument is the HOST here, since a TUI with
 * no host has nothing to draw.
 */
export function parseArgs(argv: readonly string[]): TuiArgs {
  const args: TuiArgs = {};
  const tlsFlags: TlsFlags = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]!;
    const value = argv[i + 1];
    const eaten = takeTlsFlag(tlsFlags, flag, value, (m) => new UsageError(m));
    if (eaten !== undefined) {
      i += eaten;
      continue;
    }
    const oversizeEaten = takeOversizeFlag(args, flag, value, (m) => new UsageError(m));
    if (oversizeEaten !== undefined) {
      i += oversizeEaten;
      continue;
    }
    switch (flag) {
      case '-tn3270e': {
        // Positive form on the user's call. TN3270E is ON by default, matching x3270,
        // and safe because the negotiation backs off to traditional tn3270 on a
        // reject. Against the two Hercules hosts the code never fires -- neither
        // offers option 40 -- so `off` exists for a host that mishandles it rather
        // than for them.
        if (value === undefined) throw new UsageError('-tn3270e needs a value, on or off');
        if (value !== 'on' && value !== 'off') {
          throw new UsageError(`-tn3270e takes on or off, not ${JSON.stringify(value)}`);
        }
        args.tn3270e = value === 'on';
        i++;
        break;
      }
      case '-model':
        if (value === undefined) throw new UsageError('-model needs a value, e.g. -model 3278-2-E');
        args.model = value;
        i++;
        break;
      case '--terminal-type':
        if (value === undefined) throw new UsageError('--terminal-type needs a value, e.g. --terminal-type IBM-DYNAMIC');
        args.terminalType = value;
        i++;
        break;
      case '--colors': {
        if (value === undefined) {
          throw new UsageError('--colors needs a value: 0, 8, 16, 256, 16m or auto');
        }
        i++;
        if (value.toLowerCase() === 'auto') break;   // leave it undefined: detect
        const depth = COLOR_WORDS[value.toLowerCase()];
        if (depth === undefined) {
          throw new UsageError(`--colors does not understand ${JSON.stringify(value)}; use 0, 8, 16, 256, 16m or auto`);
        }
        args.colors = depth;
        break;
      }
      case '-scheme': {
        if (value === undefined) {
          throw new UsageError(`-scheme needs a value: ${SCHEME_NAMES.join(', ')}`);
        }
        // resolveScheme throws RangeError listing the valid names; rethrow as a UsageError
        // so the front end reports it the same way it reports every other bad flag.
        try {
          args.scheme = resolveScheme(value);
        } catch (err) {
          throw new UsageError(err instanceof Error ? err.message : String(err));
        }
        i++;
        break;
      }
      case '-bind-image': {
        if (value === undefined) throw new UsageError('-bind-image needs a value, on or off');
        if (value !== 'on' && value !== 'off') {
          throw new UsageError(`-bind-image takes on or off, not ${JSON.stringify(value)}`);
        }
        args.bindImage = value === 'on';
        i++;
        break;
      }
      case '-ddm': {
        if (value === undefined) throw new UsageError('-ddm needs a value, on or off');
        if (value !== 'on' && value !== 'off') {
          throw new UsageError(`-ddm takes on or off, not ${JSON.stringify(value)}`);
        }
        args.ddm = value === 'on';
        i++;
        break;
      }
      case '-bind-limit': {
        if (value === undefined) throw new UsageError('-bind-limit needs a value, on or off');
        if (value !== 'on' && value !== 'off') {
          throw new UsageError(`-bind-limit takes on or off, not ${JSON.stringify(value)}`);
        }
        args.bindLimit = value === 'on';
        i++;
        break;
      }
      case '-mono':
        args.mono = true;
        break;
      case '-highlightbold':
        args.highlightBold = true;
        break;
      case '-codepage':
      case '-charset':
        args.codePage = codePageFlag(flag, value, (m) => new UsageError(m));
        i++;
        break;
      case '-sbcscgcsgid':
        args.sbcsCgcsgid = sbcsCgcsgidFlag(flag, value, (m) => new UsageError(m));
        i++;
        break;
      case '-devname':
        if (value === undefined) throw new UsageError('-devname needs a value, e.g. -devname foo===');
        args.devname = value;
        i++;
        break;
      // Bare, like the GUI's and the web gateway's own `-visualbell` -- no `on`/`off` value,
      // unlike the mainframe-client flags just above.
      case '-visualbell':
        args.visualBell = true;
        break;
      // Bare (ours; c3270 has only the `mouse` resource). There is no flag to turn the mouse back on: it is
      // the default, so only a `nomouse` in tui.json needs undoing, by editing the file.
      case '-nomouse':
        args.mouse = false;
        break;
      case '-hostsfile':
        // Empty is refused, not taken as "the default": it would resolve to the working directory.
        if (value === undefined || value === '') {
          throw new UsageError('-hostsfile needs a file name, e.g. -hostsfile ~/ibm_hosts');
        }
        args.hostsFile = value;
        i++;
        break;
      case '-save':
        args.save = true;
        break;
      default:
        if (flag.startsWith('-')) {
          throw new UsageError(`unrecognized argument ${JSON.stringify(flag)}`);
        }
        if (args.host !== undefined) {
          throw new UsageError(`more than one host given: ${JSON.stringify(args.host)} and ${JSON.stringify(flag)}`);
        }
        args.host = flag;
        args.hostIndex = i;
        break;
    }
  }
  // Refuse at PARSE time whatever `resolveGeometry` would refuse at connect: an oversize with
  // --terminal-type, or on a model that cannot carry it. One call, as in the CLI, because those
  // are exactly the checks it makes. The measure is a STAND-IN reporting no window, so `auto`
  // passes every rule it can break and then takes geometry.ts's "no window size known" fallback
  // without the real terminal being read -- that happens at connect, not here.
  if (args.oversize !== undefined) {
    try {
      resolveGeometry({
        ...(args.model !== undefined ? { model: args.model } : {}),
        ...(args.terminalType !== undefined ? { terminalType: args.terminalType } : {}),
        oversize: args.oversize,
      }, () => undefined);
    } catch (e) {
      if (e instanceof OversizeError) throw new UsageError(e.message);
      throw e;
    }
  }
  args.tls = resolveTls(tlsFlags, (m) => new UsageError(m));

  if (args.host !== undefined) {
    // The whole `[prefix:][LU,LU@]host[:port]` shape, by the shared rules — not a
    // regex here and a different one in the CLI. `splitTarget` handled only `L:` and
    // an unvalidated port, so `N:` and an LU list were parsed by hostspec.ts and then
    // never applied to anything.
    const raw = args.host;
    const spec = resolveHostSpec(raw, (m) => new UsageError(m));
    args.host = spec.host;
    args.port = spec.port;
    args.lus = spec.lus;

    // Both the host and the flags are in argv here, so these contradictions can be
    // caught before a socket is opened — unlike the CLI, whose host arrives later via
    // `Connect()` and which therefore checks the same things in the runner.
    if (spec.tlsRequested && args.tls.kind === 'plaintext') {
      throw new UsageError(
        `${raw} asks for TLS with the L: prefix, but -insecure disables TLS`,
      );
    }
    if (spec.tn3270e === false) {
      // An explicit `-tn3270e on` is a contradiction, not something to resolve
      // silently — the same precedent as `L:` against `-insecure`. Tested `=== true`
      // rather than truthily, so "the flag was absent" stays distinguishable from
      // "the flag said on".
      if (args.tn3270e === true) {
        throw new UsageError(
          `${raw} has the N: prefix, which means no TN3270E, but -tn3270e on asks for `
          + 'it. Drop one of them rather than leaving it ambiguous.',
        );
      }
      args.tn3270e = false;
    }
  }
  const page = withSbcsCgcsgid(args.codePage, args.sbcsCgcsgid);
  if (page !== undefined) args.codePage = page;
  return args;
}
