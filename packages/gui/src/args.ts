import { APPEARANCES, type Appearance } from './viewScale.js';
import { FONT_NAMES, parseFontName, type FontName } from '@tn3270/canvas';
import {
  resolveGeometry, resolveTerminalType, resolveAlternateSize, OversizeError,
  type CodePage, type GeometrySetting, type Oversize, type Session, type Size,
} from '@tn3270/core';
import {
  codePageFlag, sbcsCgcsgidFlag, withSbcsCgcsgid, defaultSession, parseCharClass, resolveHostSpec, takeTlsFlag, takeOversizeFlag,
  resolveTls, resolveScheme, canonicalSchemeName, SCHEME_NAMES,
  OVERSIZE_USAGE, TLS_USAGE, type TlsFlags, type TlsOptions, type Scheme,
} from '@tn3270/frontend';

/**
 * Parse the GUI's argument vector.
 *
 * THE FLAGS ARE THE TUI'S, AND NOT BY COPYING THEM. Every rule here comes from
 * `@tn3270/frontend` -- `takeTlsFlag`, `resolveTls`, `resolveHostSpec` -- which is the
 * whole reason that package exists. Re-implementing them would be the third copy of one
 * rule, and the two defects fixed on 2026-08-28 were both exactly that.
 *
 * Deliberately NOT the same as the TUI in one respect: there is no `--colors`. A canvas has
 * no terminfo depth to detect; it draws 24-bit RGB straight from the scheme. `-scheme` IS
 * shared, because which palette to draw is not a terminal question.
 */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

/**
 * The ONE usage error that means "no host was given": the GUI was started bare, e.g.
 * double-clicked, and main opens the connect dialog instead of failing. A SUBCLASS, so every
 * existing `instanceof UsageError` still catches it and its message is still the usage line --
 * and so main tells it from every other usage error by type, never by matching text that changes
 * whenever a flag is added.
 *
 * Thrown only AFTER the flag checks above it in `parseGuiArgs` (oversize, TLS): a bad flag with no
 * host is that flag's error, not this one, and fails as it always has.
 */
export class MissingHostError extends UsageError {
  constructor() {
    super(USAGE);
    this.name = 'MissingHostError';
  }
}

export interface GuiArgs {
  model?: string;
  terminalType?: string;
  /** The bare hostname: prefixes and the LU list are stripped by `resolveHostSpec`. */
  host?: string;
  /**
   * The positional host argument AS TYPED -- prefixes, LUs and port -- for the recent-host list
   * (15b C). Absent only when no host was given.
   */
  hostSpec?: string;
  /** Where in the argv that was parsed the host argument sat, for `withoutIndex` (15b C). */
  hostIndex?: number;
  /** Resolved and range-checked. Absent only when no host was given at all. */
  port?: number;
  /** LU names from the host argument, in the order written. Empty if none. */
  lus?: readonly string[];
  /** How the socket is made. Absent only before `resolveTls` has run. */
  tls?: TlsOptions;
  /** Offer TN3270E. Absent means the default, which is on. */
  tn3270e?: boolean;
  /** `-scheme`. Absent means the readable default. */
  scheme?: Scheme;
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
  /** `-scheme`'s canonical name (`canonicalSchemeName`), kept for About and saving. */
  schemeName?: string;
  /** `-highlightbold`: draw intensified fields bold in 3279 mode (x3270's highlightBold). */
  highlightBold?: boolean;
  /** `-cursorcolor`: a fixed red cursor (x3270's useCursorColor). */
  cursorColor?: boolean;
  /**
   * `-scale N`: draw at this whole-number scale (the View menu's Bigger and Smaller, saved as
   * `scale`). Absent means Fit: the largest scale that fits 80% of the work area (`measure.ts`).
   */
  scale?: number;
  /** `-appearance`: the GUI's own windows' theme (`nativeTheme.themeSource`). Absent means system. */
  appearance?: Appearance;
  /**
   * `-efont NAME`: the emulator font, one of canvas's `FONT_NAMES` (x3270's `-efont`). Saved as
   * `efont`. Absent means `DEFAULT_FONT`, `3270`, drawn as before B3.
   */
  efont?: FontName;
  /**
   * `-oversize <cols>x<rows>|auto|none`. Absent means `none`: the model's own alternate size.
   * `auto` is allowed, as in the TUI: the display is measured at every connect (`measure.ts`).
   * A combination `resolveGeometry` would refuse at connect is refused here instead.
   */
  oversize?: Oversize;
  /**
   * `-visualbell`: ring the host's alarm (core's `'alarm'` event) as a ~100 ms inverted flash of
   * the window instead of `shell.beep()` -- x3270's `visualBell` resource (`screen.c:5457`).
   * Absent means the default, which is the audible beep.
   */
  visualBell?: boolean;
  /**
   * `-cc SPEC`: x3270's `charClass` resource, the character classes a double-click's word is made
   * of (`frontend/src/charClass.ts`). Absent means `DEFAULT_CHAR_CLASS`. Saved as `cc`. KEPT AS THE
   * RAW STRING, already proven to parse here, so a bad value is a usage error at startup naming
   * `-cc`; `startSession` parses it once more into the table, as the gateway's `buildServer` does.
   * STRICT, NO TRIMMING, like x3270's own command-line `-cc`.
   */
  charClass?: string;
  /**
   * `-hostsfile PATH`: the `ibm_hosts` file to read instead of the default beside
   * `preferences.json` (15b, spec item 3). AS TYPED: `~` and `$NAME` are expanded when the file is
   * loaded (`hostsFilePath`), not here, and a relative path is made absolute only when saved (spec
   * item 18). Saved as `hostsfile`. Absent means the default location.
   */
  hostsFile?: string;
  /**
   * `-noother on|off`: x3270's `noOther` (15b, spec item 14): with something to list, hide
   * File -> Connect... and make the dialog's host field a drop-down. Saved as `noother`. Absent
   * means the default, which is off.
   */
  noOther?: boolean;
  /** `-nooverlaypaste`: x3270's overlayPaste off (on by default, `Common/glue.c:482`). Saved as `nooverlaypaste`. */
  noOverlayPaste?: boolean;
  /** `-marginedpaste`: x3270's marginedPaste on (off by default, `x3270/resources.c:387-388`). Saved as `marginedpaste`. */
  marginedPaste?: boolean;
  /**
   * `-selecturl`: x3270's selectUrl on (15d piece C2): a double click on a URL selects the whole URL
   * and opens it in the browser. OFF BY DEFAULT, a deliberate departure from x3270's on
   * (`x3270/resources.c:411-412`): with it on, the host decides what a double click opens. Saved as `selecturl`.
   */
  selectUrl?: boolean;
}

export const USAGE =
  `usage: tn3270-gui [-model M] [--terminal-type T] [-scheme S] [-tn3270e on|off] `
  + `[-bind-image on|off] [-bind-limit on|off] [-ddm on|off] [-devname NAME] [-codepage|-charset NAME] `
  + `[-sbcscgcsgid N] [-mono] [-highlightbold] [-cursorcolor] [-visualbell] [-cc SPEC] `
  + `[-nooverlaypaste] [-marginedpaste] [-selecturl] `
  + `[-scale N] [-efont NAME] [-appearance system|light|dark] [-hostsfile PATH] [-noother on|off] `
  + `${OVERSIZE_USAGE} ${TLS_USAGE} [prefix:][LU,LU@]host[:port]`;

export function parseGuiArgs(argv: readonly string[]): GuiArgs {
  const args: GuiArgs = {};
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
      case '-scheme': {
        if (value === undefined) {
          throw new UsageError(`-scheme needs a value: ${SCHEME_NAMES.join(', ')}`);
        }
        // resolveScheme throws RangeError listing the valid names; rethrow as a UsageError
        // so the front end reports it the same way it reports every other bad flag.
        try {
          args.scheme = resolveScheme(value);
          args.schemeName = canonicalSchemeName(value);
        } catch (err) {
          throw new UsageError(err instanceof Error ? err.message : String(err));
        }
        i++;
        break;
      }
      case '--terminal-type':
        if (value === undefined) {
          throw new UsageError('--terminal-type needs a value, e.g. --terminal-type IBM-DYNAMIC');
        }
        args.terminalType = value;
        i++;
        break;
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
      case '-cursorcolor':
        args.cursorColor = true;
        break;
      case '-nooverlaypaste':
        args.noOverlayPaste = true;
        break;
      case '-marginedpaste':
        args.marginedPaste = true;
        break;
      case '-selecturl':
        args.selectUrl = true;
        break;
      case '-scale':
        if (value === undefined) throw new UsageError('-scale needs a value, a whole number, 1 or more');
        if (!/^[1-9][0-9]*$/.test(value)) {
          throw new UsageError(`-scale takes a whole number, 1 or more, not ${JSON.stringify(value)}`);
        }
        args.scale = Number(value);
        i++;
        break;
      case '-appearance':
        if (value === undefined) throw new UsageError('-appearance needs a value: system, light or dark');
        if (!(APPEARANCES as readonly string[]).includes(value)) {
          throw new UsageError(`-appearance takes system, light or dark, not ${JSON.stringify(value)}`);
        }
        args.appearance = value as Appearance;
        i++;
        break;
      case '-efont':
        if (value === undefined) throw new UsageError(`-efont needs a value: ${FONT_NAMES.join(', ')}`);
        // parseFontName throws a plain Error naming the seven; rethrow it as a UsageError so the
        // front end reports it the way it reports every other bad flag (main's `explain`).
        try {
          args.efont = parseFontName(value, flag);
        } catch (err) {
          throw new UsageError(err instanceof Error ? err.message : String(err));
        }
        i++;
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
      case '-visualbell':
        args.visualBell = true;
        break;
      case '-cc':
        if (value === undefined) throw new UsageError('-cc needs a value, e.g. -cc 33-47:48');
        // `parseCharClass` throws a plain Error naming `-cc`; rethrown as a UsageError for
        // `-efont`'s reason above.
        try {
          parseCharClass(value);
        } catch (err) {
          throw new UsageError(err instanceof Error ? err.message : String(err));
        }
        args.charClass = value;
        i++;
        break;
      case '-hostsfile':
        // Empty is refused, not taken as "the default": `-hostsfile ''` (or `"hostsfile": ""` in the
        // file) would otherwise resolve to the working directory and fail as a directory.
        if (value === undefined || value === '') {
          throw new UsageError('-hostsfile needs a file name, e.g. -hostsfile ~/ibm_hosts');
        }
        args.hostsFile = value;
        i++;
        break;
      case '-noother': {
        if (value === undefined) throw new UsageError('-noother needs a value, on or off');
        if (value !== 'on' && value !== 'off') {
          throw new UsageError(`-noother takes on or off, not ${JSON.stringify(value)}`);
        }
        args.noOther = value === 'on';
        i++;
        break;
      }
      default:
        if (flag.startsWith('-')) {
          throw new UsageError(`unrecognized argument ${JSON.stringify(flag)}`);
        }
        if (args.host !== undefined) {
          throw new UsageError(
            `more than one host given: ${JSON.stringify(args.host)} and ${JSON.stringify(flag)}`);
        }
        args.host = flag;
        args.hostIndex = i;
        break;
    }
  }

  // Refuse at PARSE time whatever `resolveGeometry` would refuse at connect -- the TUI's and the
  // CLI's check, one call, because those are exactly the checks it makes. The measure is a
  // STAND-IN reporting no window, so `auto` passes every rule it can break and then takes the
  // "no window size known" fallback without the display being read: there is no atlas yet, and
  // the real measure belongs to connect (spec, "Why auto is measured at connect").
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

  if (args.host === undefined) throw new MissingHostError();

  const raw = args.host;
  args.hostSpec = raw;
  const spec = resolveHostSpec(raw, (m) => new UsageError(m));
  args.host = spec.host;
  args.port = spec.port;
  args.lus = spec.lus;

  // Both the host and the flags are in argv here, so these contradictions are caught before
  // a socket is opened -- the same checks the TUI makes, for the same reasons.
  if (spec.tlsRequested && args.tls.kind === 'plaintext') {
    throw new UsageError(`${raw} asks for TLS with the L: prefix, but -insecure disables TLS`);
  }
  if (spec.tn3270e === false) {
    if (args.tn3270e === true) {
      throw new UsageError(
        `${raw} has the N: prefix, which means no TN3270E, but -tn3270e on asks for it. `
        + 'Drop one of them rather than leaving it ambiguous.');
    }
    args.tn3270e = false;
  }

  // args.sbcsCgcsgid itself is kept on the parsed args (the CLI and TUI keep theirs too): a
  // future part 3 menu would read it to know whether a page picked there should carry the
  // override too.
  const page = withSbcsCgcsgid(args.codePage, args.sbcsCgcsgid);
  if (page !== undefined) args.codePage = page;
  return args;
}

/**
 * Builds the session main.ts connects, from a parsed `GuiArgs` -- the CLI's and the TUI's
 * `buildSession`, and HERE rather than in main.ts for the reason theirs were extracted: main.ts
 * imports `electron`, which vitest cannot load, so a session built there could only be tested by
 * copying its expression -- the copy the CLI's review caught passing a hardcoded-model mutant.
 * This file already imports `@tn3270/frontend`, and `defaultSession` touches no socket until
 * `connect()`.
 *
 * Geometry mode unless `--terminal-type` was given (a raw string `resolveGeometry` cannot
 * interpret as a model). `measure` is called by the session AT EVERY CONNECT, never here, and is
 * handed the setting the session holds at that moment -- so a model changed between connects is
 * the one measured against. It is required, not defaulted: a GUI session without the display's
 * measure would make `auto` fall back silently, which is exactly the bug it would hide.
 *
 * `tls`, when given, replaces `args.tls` and is read at each connect -- the Connect dialog's
 * retry (see `connectAttempt.ts`).
 */
export function buildSession(
  args: GuiArgs, measure: (setting: GeometrySetting | undefined) => Size | undefined,
  tls?: () => TlsOptions,
): Session {
  if (args.terminalType !== undefined) {
    // Built once and passed to both resolvers, so the terminal-type string and the geometry
    // can never come from different readings of the same arguments.
    const typeOpts = {
      ...(args.model !== undefined ? { model: args.model } : {}),
      terminalType: args.terminalType,
    };
    return defaultSession(
      resolveTerminalType(typeOpts), tls ?? args.tls, resolveAlternateSize(typeOpts), args.tn3270e,
      args.bindImage, args.bindLimit, args.devname, args.ddm, undefined, args.codePage, args.mono,
    );
  }
  // `session` is read only when connect() calls the measure, by which time it is assigned.
  const session: Session = defaultSession(
    undefined, tls ?? args.tls, undefined, args.tn3270e, args.bindImage, args.bindLimit,
    args.devname, args.ddm,
    {
      setting: {
        ...(args.model !== undefined ? { model: args.model } : {}),
        oversize: args.oversize ?? { kind: 'none' },
      },
      measure: () => measure(session.geometrySetting),
    },
    args.codePage, args.mono,
  );
  return session;
}

/**
 * Every `lastGeometryNotice` -- an `auto` that fell back to the model -- on stderr, the first
 * connect's and every reconnect's, as the spec's "Data flow on a connect" item 2 asks. Written
 * AT ONCE, unlike the TUI's: the GUI's stderr is a terminal or a log, not the alternate screen
 * the TUI has to wait to leave. Nothing on the canvas: the GUI's only on-canvas painter is the
 * red error painter, which the next frame wipes.
 *
 * On the 'geometry' event, which `connect()` emits after resolving and before any socket I/O, so
 * one listener registered before the first connect covers that connect too.
 */
export function printGeometryNotices(session: Session, stderr: { write(text: string): unknown }): void {
  session.on('geometry', () => {
    const notice = session.lastGeometryNotice;
    if (notice !== undefined) stderr.write(`${notice}\n`);
  });
}
