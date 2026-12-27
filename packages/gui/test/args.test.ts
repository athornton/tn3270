import { describe, it, expect, afterEach } from 'vitest';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { SCHEMES, type TlsOptions } from '@tn3270/frontend';
import type { GeometrySetting } from '@tn3270/core';
import {
  buildSession, MissingHostError, parseGuiArgs, printGeometryNotices, USAGE, UsageError,
} from '../src/args.js';
import { prefsToArgv, GUI_PREF_KEYS, resolveScheme } from '@tn3270/frontend';
const SCHEME_OF = (n: string): unknown => resolveScheme(n);


/**
 * A throwaway server that opens with IAC DO TERMINAL-TYPE and records the FIRST byte each client
 * sends, then hangs up -- copied from `packages/frontend/test/session.test.ts`'s `firstByteServer`
 * (packages do not import each other's tests). A plaintext client answers IAC WILL TERMINAL-TYPE
 * (ff fb 18); a TLS client sends a ClientHello, whose first byte is the handshake record type
 * 0x16. `close()` destroys every socket it has ever accepted before closing the server, because
 * `srv.close()`'s callback fires only once every connection has ended -- a client that connected
 * but never sent (a bug this exists to catch) would otherwise hang the test's `finally` forever
 * instead of failing it.
 */
async function firstByteServer(): Promise<{ port: number; firsts: number[]; close(): Promise<void> }> {
  const firsts: number[] = [];
  const socks: Socket[] = [];
  const srv = createServer((sock) => {
    socks.push(sock);
    sock.write(Buffer.from([0xff, 0xfd, 0x18]));
    sock.once('data', (b: Buffer) => { firsts.push(b[0]!); sock.destroy(); });
    sock.on('error', () => { /* the client may reset first */ });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  return {
    port: (srv.address() as AddressInfo).port,
    firsts,
    close: () => {
      for (const sock of socks) sock.destroy();
      return new Promise((r) => srv.close(() => r()));
    },
  };
}

/**
 * Polls `cond` instead of hanging on it -- copied from the same source as `firstByteServer`.
 * THROWS, naming what it waited for, rather than letting a regression surface as vitest's own
 * "Test timed out", which would not say which `until` call was the one still waiting. 2000 ms is
 * comfortably under vitest's default 5000 ms test timeout, so a hang is this error, not that one.
 */
const until = async (what: string, cond: () => boolean, ms = 2000): Promise<void> => {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  if (!cond()) throw new Error(`timed out waiting for ${what}`);
};

/**
 * The flags must be the TUI's, and the way that is guaranteed is by parsing with the same
 * shared helpers rather than by keeping two lists in step. These tests pin the BEHAVIOR
 * a user sees; `packages/frontend/test` owns the rules themselves.
 */
describe('parseGuiArgs', () => {
  it('takes the same host shape as the other front ends', () => {
    expect(parseGuiArgs(['N:LUA@vm:3270'])).toMatchObject({
      host: 'vm', port: 3270, lus: ['LUA'], tn3270e: false,
    });
  });

  it('defaults the port to 23', () => {
    expect(parseGuiArgs(['vm']).port).toBe(23);
  });

  it('accepts -model, --terminal-type, -tn3270e and the TLS flags', () => {
    expect(parseGuiArgs(['-model', '3278-4-E', '-insecure', 'vm:3270']))
      .toMatchObject({ model: '3278-4-E', tls: { kind: 'plaintext' } });
    expect(parseGuiArgs(['--terminal-type', 'IBM-3278-4-E@MOD4', 'vm']))
      .toMatchObject({ terminalType: 'IBM-3278-4-E@MOD4' });
    expect(parseGuiArgs(['-tn3270e', 'off', 'vm']).tn3270e).toBe(false);
  });

  it('parses -scheme, case-insensitively, and rejects an unknown name by listing them', () => {
    expect(parseGuiArgs(['-scheme', 'green', 'vm']).scheme).toBe(SCHEMES.green);
    expect(parseGuiArgs(['-scheme', 'GreenScreen', 'vm']).scheme).toBe(SCHEMES.green);
    expect(parseGuiArgs(['vm']).scheme).toBeUndefined();
    // A bare `-scheme` with nothing after it -- the flag's own "needs a value" check,
    // not resolveScheme's unknown-name path.
    expect(() => parseGuiArgs(['-scheme'])).toThrow(UsageError);
    expect(() => parseGuiArgs(['-scheme'])).toThrow(/-scheme needs a value/);
    expect(() => parseGuiArgs(['-scheme', 'solarized', 'vm'])).toThrow(UsageError);
    expect(() => parseGuiArgs(['-scheme', 'solarized', 'vm'])).toThrow(/default, 3279, x3270, green/);
  });

  it('refuses L: together with -insecure, as the others do', () => {
    expect(() => parseGuiArgs(['-insecure', 'L:vm:992'])).toThrow(UsageError);
    expect(() => parseGuiArgs(['-insecure', 'L:vm:992'])).toThrow(/-insecure disables TLS/);
  });

  it('refuses N: together with -tn3270e on', () => {
    expect(() => parseGuiArgs(['-tn3270e', 'on', 'N:vm'])).toThrow(/N:/);
  });

  it('requires a host', () => {
    expect(() => parseGuiArgs([])).toThrow(UsageError);
    expect(() => parseGuiArgs([])).toThrow(/usage/i);
  });

  it('refuses an unrecognized flag rather than ignoring it', () => {
    // Same reasoning as both other front ends: a silently skipped flag produces a session
    // that negotiates something nobody asked for, which is very hard to see in a trace.
    expect(() => parseGuiArgs(['--nonesuch', 'vm'])).toThrow(UsageError);
    expect(() => parseGuiArgs(['-x', 'vm'])).toThrow(/unrecognized/);
  });

  it('rejects an unusable port instead of connecting to NaN', () => {
    expect(() => parseGuiArgs(['vm:abc'])).toThrow(/port/i);
    expect(() => parseGuiArgs(['vm:0'])).toThrow(/port/i);
  });

  it('refuses a host prefix it does not implement', () => {
    expect(() => parseGuiArgs(['P:vm'])).toThrow(/P:/);
    expect(() => parseGuiArgs(['Y:vm'])).toThrow(/-noverifycert/);
  });

  it('rejects a second host instead of silently taking one', () => {
    expect(() => parseGuiArgs(['a:1', 'b:2'])).toThrow(/more than one host/);
  });

  it('names the GUI binary in its usage line, not the TUI s', () => {
    // A usage message that says `tn3270` when the user typed `tn3270-gui` sends them to
    // the wrong manual page.
    expect(() => parseGuiArgs([])).toThrow(/tn3270-gui/);
  });
});

/**
 * The connect dialog opens ONLY when the host is missing, so main has to tell that one usage error
 * from every other. A subclass rather than a message match: the usage text changes whenever a flag
 * is added, and a dialog that silently stopped opening would be the result.
 */
describe('MissingHostError', () => {
  it('is what no arguments at all throws', () => {
    expect(() => parseGuiArgs([])).toThrow(MissingHostError);
  });

  it('is what flags without a host throw', () => {
    expect(() => parseGuiArgs(['-insecure'])).toThrow(MissingHostError);
  });

  it('is still a UsageError carrying the usage line, so every existing catch is unchanged', () => {
    let caught: unknown;
    try { parseGuiArgs([]); } catch (err) { caught = err; }
    expect(caught).toBeInstanceOf(UsageError);
    expect((caught as Error).message).toBe(USAGE);
    expect((caught as Error).name).toBe('MissingHostError');
  });

  it('is NOT what a bad flag throws, even with no host', () => {
    let caught: unknown;
    try { parseGuiArgs(['--bogus']); } catch (err) { caught = err; }
    expect(caught).toBeInstanceOf(UsageError);
    expect(caught).not.toBeInstanceOf(MissingHostError);
  });

  it('is NOT what a TLS contradiction throws, which is checked before the host', () => {
    expect(() => parseGuiArgs(['-insecure', '-cafile', 'x.pem'])).not.toThrow(MissingHostError);
    expect(() => parseGuiArgs(['-insecure', '-cafile', 'x.pem'])).toThrow(UsageError);
  });

  it('is NOT what a host with a bad port throws', () => {
    expect(() => parseGuiArgs(['vm:99999'])).not.toThrow(MissingHostError);
    expect(() => parseGuiArgs(['vm:99999'])).toThrow(UsageError);
  });
});

describe('-bind-image', () => {
  it('off clears the option', () => {
    expect(parseGuiArgs(['-bind-image', 'off', 'vm']).bindImage).toBe(false);
  });

  it('defaults to on', () => {
    expect(parseGuiArgs(['vm']).bindImage).not.toBe(false);
  });

  it('rejects a value that is not on or off', () => {
    expect(() => parseGuiArgs(['-bind-image', 'yes', 'vm'])).toThrow(UsageError);
  });

  it('without a value is a usage error', () => {
    expect(() => parseGuiArgs(['-bind-image'])).toThrow(UsageError);
  });
});

describe('-devname', () => {
  it('sets the device name template', () => {
    expect(parseGuiArgs(['-devname', 'foo===', 'vm']).devname).toBe('foo===');
  });

  it('has no device name by default', () => {
    expect(parseGuiArgs(['vm']).devname).toBeUndefined();
  });

  it('without a value is a usage error', () => {
    expect(() => parseGuiArgs(['-devname'])).toThrow(UsageError);
  });
});

describe('-bind-limit', () => {
  it('off lets an out-of-range BIND geometry through', () => {
    expect(parseGuiArgs(['-bind-limit', 'off', 'vm']).bindLimit).toBe(false);
  });

  it('defaults to on', () => {
    expect(parseGuiArgs(['vm']).bindLimit).not.toBe(false);
  });

  it('rejects a value that is not on or off', () => {
    expect(() => parseGuiArgs(['-bind-limit', 'yes', 'vm'])).toThrow(UsageError);
  });

  it('without a value is a usage error', () => {
    expect(() => parseGuiArgs(['-bind-limit'])).toThrow(UsageError);
  });
});

describe('-visualbell', () => {
  it('sets visualBell', () => {
    expect(parseGuiArgs(['-visualbell', 'vm']).visualBell).toBe(true);
  });

  it('is absent by default', () => {
    expect(parseGuiArgs(['vm']).visualBell).toBeUndefined();
  });
});

describe('-oversize', () => {
  it('parses a fixed size and auto', () => {
    expect(parseGuiArgs(['-oversize', '160x62', 'vm']).oversize)
      .toEqual({ kind: 'fixed', rows: 62, cols: 160 });
    expect(parseGuiArgs(['-oversize', 'auto', 'vm']).oversize).toEqual({ kind: 'auto' });
    expect(parseGuiArgs(['-oversize', 'none', 'vm']).oversize).toEqual({ kind: 'none' });
    expect(parseGuiArgs(['vm']).oversize).toBeUndefined();
  });

  it('refuses it with --terminal-type, at parse time, as a UsageError naming both', () => {
    expect(() => parseGuiArgs(['-oversize', 'auto', '--terminal-type', 'IBM-DYNAMIC', 'vm']))
      .toThrow(UsageError);
    expect(() => parseGuiArgs(['-oversize', '160x62', '--terminal-type', 'IBM-DYNAMIC', 'vm']))
      .toThrow(/-oversize and --terminal-type/);
  });

  it('refuses it on a model without -E, naming the -E model', () => {
    expect(() => parseGuiArgs(['-model', '3278-2', '-oversize', 'auto', 'vm']))
      .toThrow(UsageError);
    expect(() => parseGuiArgs(['-model', '3278-2', '-oversize', 'auto', 'vm']))
      .toThrow(/use -model 3278-2-E/);
  });

  it('refuses a fixed size smaller than the model at parse time', () => {
    expect(() => parseGuiArgs(['-model', '3278-4-E', '-oversize', '80x30', 'vm']))
      .toThrow(/use at least 80x43/);
  });

  it('is in the usage line', () => {
    expect(() => parseGuiArgs([])).toThrow(/-oversize <cols>x<rows>\|auto\|none/);
  });
});

/**
 * `buildSession` is what main.ts constructs, driven here rather than copied (the CLI's lesson:
 * a test of a copied expression passed a mutant that hardcoded the model).
 */
describe('buildSession', () => {
  const none = (): undefined => undefined;

  it('geometry mode by default, with the model and the oversize from argv', () => {
    const session = buildSession(parseGuiArgs(['-model', '3278-4-E', '-oversize', '160x62', 'vm']), none);
    expect(session.geometrySetting).toEqual({ model: '3278-4-E', oversize: { kind: 'fixed', rows: 62, cols: 160 } });
    // Before a connect the session holds the MODEL's geometry, never the oversize's.
    expect(session.screen.alternateSize).toEqual({ rows: 43, cols: 80 });
  });

  it('no flags: geometry mode with no model and oversize none', () => {
    expect(buildSession(parseGuiArgs(['vm']), none).geometrySetting).toEqual({ oversize: { kind: 'none' } });
  });

  // Both of `buildSession`'s branches -- geometry mode (no flag) and terminal-type mode
  // (`--terminal-type`, args.ts's actual flag spelling) -- must pass `tls ?? args.tls` through to
  // `defaultSession`; the getter test originally covered only the geometry branch.
  it.each([
    { label: 'geometry mode', argv: ['vm'] },
    { label: 'terminal-type mode', argv: ['--terminal-type', 'IBM-3278-2', 'vm'] },
  ])('with a TLS getter, each connect dials the getter\'s current choice ($label)', async ({ argv }) => {
    const srv = await firstByteServer();
    let session: ReturnType<typeof buildSession> | undefined;
    try {
      let choice: TlsOptions = { kind: 'plaintext' };
      session = buildSession(parseGuiArgs(argv), none, () => choice);
      await session.connect('127.0.0.1', srv.port);
      await until('the plaintext connect\'s first byte', () => srv.firsts.length === 1);
      choice = { kind: 'tls', verify: false };
      // The server destroys the socket the instant it sees the ClientHello, mid-handshake, so
      // this TLS connect reliably rejects -- there is no path where it instead completes or hangs.
      await expect(session.connect('127.0.0.1', srv.port)).rejects.toThrow();
      await until('the TLS connect\'s first byte', () => srv.firsts.length === 2);
      expect(srv.firsts).toEqual([0xff, 0x16]);
    } finally {
      session?.disconnect();
      await srv.close();
    }
  });

  describe('against a local socket', () => {
    let server: Server | undefined;
    const sockets: Socket[] = [];
    afterEach(async () => {
      for (const s of sockets.splice(0)) s.destroy();
      await new Promise<void>((r) => { if (server) server.close(() => r()); else r(); });
      server = undefined;
    });
    const listen = async (): Promise<number> => {
      server = createServer((s) => { sockets.push(s); });
      await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
      return (server.address() as AddressInfo).port;
    };

    it('legacy mode with --terminal-type: no setting, and the type string as given on the wire', async () => {
      // The server asks for TERMINAL-TYPE (IAC DO TTYPE, then IAC SB TTYPE SEND IAC SE) and the
      // test reads the IS reply, so what is checked is what the host would be told.
      const received: number[] = [];
      let gotIs!: () => void;
      const isDone = new Promise<void>((r) => { gotIs = r; });
      server = createServer((s) => {
        sockets.push(s);
        s.write(Uint8Array.from([0xff, 0xfd, 0x18, 0xff, 0xfa, 0x18, 0x01, 0xff, 0xf0]));
        s.on('data', (d: Buffer) => {
          received.push(...d);
          if (Buffer.from(received).includes(Buffer.from([0xff, 0xf0]))) gotIs();
        });
      });
      await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
      const port = (server.address() as AddressInfo).port;
      const session = buildSession(
        parseGuiArgs(['-model', '3278-4-E', '--terminal-type', 'IBM-3278-4-E@MOD4', '-insecure', 'h']),
        none);
      expect(session.geometrySetting).toBeUndefined();
      // 24x80, NOT the model's 43x80: `resolveAlternateSize` declines to guess a geometry from a
      // raw terminal-type string (core/src/geometry.ts), exactly as the GUI's code did before
      // geometry mode -- legacy behavior, unchanged.
      expect(session.screen.alternateSize).toEqual({ rows: 24, cols: 80 });
      await session.connect('127.0.0.1', port);
      await isDone;
      const bytes = Buffer.from(received);
      const sb = bytes.indexOf(Buffer.from([0xff, 0xfa, 0x18, 0x00]));
      expect(sb).toBeGreaterThanOrEqual(0);
      const name = bytes.subarray(sb + 4, bytes.indexOf(Buffer.from([0xff, 0xf0]), sb)).toString('latin1');
      expect(name).toBe('IBM-3278-4-E@MOD4');
      expect(session.resolvedGeometry).toBeUndefined();
      session.disconnect();
    });

    it('auto is measured when connect() runs, with the setting the session holds THEN', async () => {
      const port = await listen();
      const seen: (GeometrySetting | undefined)[] = [];
      let fits = { rows: 50, cols: 132 };
      const session = buildSession(parseGuiArgs(['-oversize', 'auto', '-insecure', 'h']),
        (setting) => { seen.push(setting); return fits; });
      expect(seen).toEqual([]);                       // never at construction
      await session.connect('127.0.0.1', port);
      expect(session.screen.alternateSize).toEqual({ rows: 50, cols: 132 });
      expect(seen).toEqual([{ oversize: { kind: 'auto' } }]);
      session.disconnect();
      session.setGeometry({ model: '3278-4-E', oversize: { kind: 'auto' } });
      fits = { rows: 62, cols: 160 };
      await session.connect('127.0.0.1', port);
      expect(session.screen.alternateSize).toEqual({ rows: 62, cols: 160 });
      expect(seen[1]).toEqual({ model: '3278-4-E', oversize: { kind: 'auto' } });
      session.disconnect();
    });

    it('printGeometryNotices: the first connect\'s notice and every later one, on stderr', async () => {
      const port = await listen();
      const errors: string[] = [];
      let fits: { rows: number; cols: number } | undefined = { rows: 20, cols: 80 };
      const session = buildSession(
        parseGuiArgs(['-oversize', 'auto', '-insecure', 'h']), () => fits);
      printGeometryNotices(session, { write: (t) => { errors.push(t); } });
      await session.connect('127.0.0.1', port);
      expect(errors).toEqual([
        "oversize auto: window fits 20 rows by 80 columns, less than model 3279-2-E's 24 rows by 80 columns; using the model\n",
      ]);
      fits = { rows: 50, cols: 132 };                  // a fit: no notice, nothing printed
      await session.connect('127.0.0.1', port);
      expect(errors).toHaveLength(1);
      fits = undefined;
      await session.connect('127.0.0.1', port);
      expect(errors[1]).toBe('oversize auto: no window size known; using the model\n');
      session.disconnect();
    });
  });
});

describe('-codepage', () => {
  it('-codepage cp037 selects cp037', () => {
    expect(parseGuiArgs(['-codepage', 'cp037', 'vm']).codePage?.name).toBe('cp037');
  });
  it('-charset is an alias, and takes x3270\'s aliases', () => {
    expect(parseGuiArgs(['-charset', 'oldibm', 'vm']).codePage?.name).toBe('bracket');
  });
  it('absent leaves it undefined, for core\'s default', () => {
    expect(parseGuiArgs(['vm']).codePage).toBeUndefined();
  });
  it('an unknown name is a usage error, remedy first', () => {
    expect(() => parseGuiArgs(['-codepage', 'cp9999', 'vm'])).toThrow(UsageError);
    expect(() => parseGuiArgs(['-codepage', 'cp9999', 'vm'])).toThrow("-codepage: use -codepage help to list code pages (got 'cp9999')");
  });
  it('a missing value is a usage error', () => {
    expect(() => parseGuiArgs(['-codepage'])).toThrow(UsageError);
  });
  it('reaches the session, on both buildSession paths', () => {
    const none = (): undefined => undefined;
    expect(buildSession(parseGuiArgs(['-codepage', 'cp037', 'vm']), none).screen.snapshot().codePage).toBe('cp037');
    expect(buildSession(parseGuiArgs(['--terminal-type', 'IBM-3278-2', '-codepage', 'cp037', 'vm']), none)
      .screen.snapshot().codePage).toBe('cp037');
    expect(buildSession(parseGuiArgs(['vm']), none).screen.snapshot().codePage).toBe('bracket');
  });
  it('is in the usage line', () => {
    expect(USAGE).toContain('[-codepage|-charset NAME]');
  });
  it('-sbcscgcsgid overrides the page\'s CGCSGID, before or after -codepage', () => {
    for (const argv of [['-sbcscgcsgid', '0x02b70474', '-codepage', 'cp037', 'vm'], ['-codepage', 'cp037', '-sbcscgcsgid', '0x02b70474', 'vm']]) {
      const a = parseGuiArgs(argv);
      expect([a.codePage?.name, a.codePage?.cgcsgid]).toEqual(['cp037', 0x02b70474]);
    }
    expect(parseGuiArgs(['-sbcscgcsgid', '1140', 'vm']).codePage?.name).toBe('bracket');
    expect(() => parseGuiArgs(['-sbcscgcsgid', 'x', 'vm'])).toThrow(/-sbcscgcsgid takes/);
  });
  it('keeps args.sbcsCgcsgid after folding it into codePage, for the menu', () => {
    expect(parseGuiArgs(['-sbcscgcsgid', '0x02b70474', '-codepage', 'cp037', 'vm']).sbcsCgcsgid).toBe(0x02b70474);
  });
});

describe('-cc', () => {
  it('keeps a well-formed class table as given, and is absent by default', () => {
    expect(parseGuiArgs(['-cc', '46:48', 'host']).charClass).toBe('46:48');
    expect(parseGuiArgs(['host']).charClass).toBeUndefined();
  });
  it('refuses a malformed one as a usage error naming -cc, with no trimming', () => {
    for (const bad of ['1:256', '33-47', ' 33:48']) {
      expect(() => parseGuiArgs(['-cc', bad, 'host'])).toThrow(UsageError);
      expect(() => parseGuiArgs(['-cc', bad, 'host'])).toThrow(/^-cc: cannot parse/);
    }
    expect(() => parseGuiArgs(['host', '-cc'])).toThrow(UsageError);
    expect(() => parseGuiArgs(['host', '-cc'])).toThrow(/-cc needs a value/);
  });
  it('is in the usage line', () => {
    expect(USAGE).toContain('[-cc SPEC]');
  });
});

describe('usage covers every flag', () => {
  it('every case label in the parser appears in USAGE', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const src = readFileSync(fileURLToPath(new URL('../src/args.ts', import.meta.url)), 'utf8');
    const flags = [...src.matchAll(/case '(-[^']+)':/g)].map((m) => m[1]!);
    expect(flags.length).toBeGreaterThan(5);
    const { USAGE } = await import('../src/args.js');
    expect(flags.filter((f) => !(USAGE as string).includes(f))).toEqual([]);
  });
});

describe('a flag beats the preferences file, for every stored key', () => {
  // [key, file value, flag tokens, read the parsed setting, the file's expected reading, the flag's]
  const rows: Array<[string, unknown, string[], (a: any) => unknown, unknown, unknown]> = [
    ['model', '3278-2', ['-model', '3278-4-E'], (a) => a.model, '3278-2', '3278-4-E'],
    ['oversize', 'auto', ['-oversize', 'none'], (a) => a.oversize?.kind, 'auto', 'none'],
    ['scheme', 'green', ['-scheme', 'default'], (a) => a.scheme, SCHEME_OF('green'), SCHEME_OF('default')],
    ['codepage', 'cp037', ['-charset', 'bracket'], (a) => a.codePage?.name, 'cp037', 'bracket'],
    ['sbcscgcsgid', '0x02b70474', ['-sbcscgcsgid', '1140'], (a) => a.codePage?.cgcsgid, 0x02b70474, 0x02b90474],
    ['tn3270e', true, ['-tn3270e', 'off'], (a) => a.tn3270e, true, false],
    ['bind-image', false, ['-bind-image', 'on'], (a) => a.bindImage, false, true],
    ['bind-limit', false, ['-bind-limit', 'on'], (a) => a.bindLimit, false, true],
    ['ddm', false, ['-ddm', 'on'], (a) => a.ddm, false, true],
    ['cafile', '/file.pem', ['-cafile', '/flag.pem'], (a) => (a.tls as { caFile?: string } | undefined)?.caFile, '/file.pem', '/flag.pem'],
    ['efont', '3270gt16', ['-efont', '3270'], (a) => a.efont, '3270gt16', '3270'],
    ['hostsfile', '/file_hosts', ['-hostsfile', '/flag_hosts'], (a) => a.hostsFile, '/file_hosts', '/flag_hosts'],
    ['noother', true, ['-noother', 'off'], (a) => a.noOther, true, false],
    ['cc', '46:48', ['-cc', '33-47:48'], (a) => a.charClass, '46:48', '33-47:48'],
  ];
  for (const [key, fileValue, flag, read, fromFile, fromFlag] of rows) {
    it(key, () => {
      const file = prefsToArgv({ [key]: fileValue }, GUI_PREF_KEYS).argv;
      expect(read(parseGuiArgs([...file, 'vm']))).toEqual(fromFile);
      expect(read(parseGuiArgs([...file, ...flag, 'vm']))).toEqual(fromFlag);
    });
  }
  it('visualbell from the file (there is no flag to turn it off)', () => {
    expect(parseGuiArgs([...prefsToArgv({ visualbell: true }, GUI_PREF_KEYS).argv, 'vm']).visualBell).toBe(true);
  });
});

describe('-mono', () => {
  it('makes the session a mono 3278, advertised and drawn', () => {
    const none = (): undefined => undefined;
    const s = buildSession(parseGuiArgs(['-mono', 'vm']), none);
    expect(s.colorMode()).toBe(false);
    expect(s.connectionInfo().terminalType).toBe('IBM-3278-2-E');
    expect(buildSession(parseGuiArgs(['vm']), none).colorMode()).toBe(true);
  });
});

describe('-highlightbold, -cursorcolor and the scheme name', () => {
  it('sets each, absent by default', () => {
    const a = parseGuiArgs(['-highlightbold', '-cursorcolor', 'vm']);
    expect([a.highlightBold, a.cursorColor]).toEqual([true, true]);
    const b = parseGuiArgs(['vm']);
    expect([b.highlightBold, b.cursorColor, b.schemeName]).toEqual([undefined, undefined, undefined]);
  });
  it('-scheme records the canonical name beside the scheme', () => {
    expect(parseGuiArgs(['-scheme', 'GreenScreen', 'vm']).schemeName).toBe('green');
  });
  it('both from the file', () => {
    const file = prefsToArgv({ highlightbold: true, cursorcolor: true }, GUI_PREF_KEYS).argv;
    const a = parseGuiArgs([...file, 'vm']);
    expect([a.highlightBold, a.cursorColor]).toEqual([true, true]);
  });
});

describe('-nooverlaypaste and -marginedpaste (15d piece C1)', () => {
  it('sets each, absent by default', () => {
    const a = parseGuiArgs(['-nooverlaypaste', '-marginedpaste', 'vm']);
    expect([a.noOverlayPaste, a.marginedPaste]).toEqual([true, true]);
    const b = parseGuiArgs(['vm']);
    expect([b.noOverlayPaste, b.marginedPaste]).toEqual([undefined, undefined]);
  });
  it('both from the file', () => {
    const file = prefsToArgv({ nooverlaypaste: true, marginedpaste: true }, GUI_PREF_KEYS).argv;
    const a = parseGuiArgs([...file, 'vm']);
    expect([a.noOverlayPaste, a.marginedPaste]).toEqual([true, true]);
  });
  it('both are in the usage line', () => {
    expect(USAGE).toContain('[-nooverlaypaste] [-marginedpaste]');
  });
});

describe('-selecturl (15d piece C2)', () => {
  it('sets it, absent (off) by default', () => {
    expect(parseGuiArgs(['-selecturl', 'vm']).selectUrl).toBe(true);
    expect(parseGuiArgs(['vm']).selectUrl).toBeUndefined();
  });
  it('from the file', () => {
    const file = prefsToArgv({ selecturl: true }, GUI_PREF_KEYS).argv;
    expect(parseGuiArgs([...file, 'vm']).selectUrl).toBe(true);
  });
  it('is in the usage line', () => {
    expect(USAGE).toContain('[-selecturl]');
  });
});

describe('-scale and -appearance (B2 Part 2b)', () => {
  it('-scale takes a whole number, 1 or more; absent means fit', () => {
    expect(parseGuiArgs(['-scale', '3', 'vm']).scale).toBe(3);
    expect(parseGuiArgs(['vm']).scale).toBeUndefined();
    for (const bad of ['0', '1.5', 'x', '-2', '']) {
      expect(() => parseGuiArgs(['-scale', bad, 'vm'])).toThrow(/-scale takes a whole number, 1 or more/);
    }
    expect(() => parseGuiArgs(['-scale'])).toThrow(/-scale needs a value/);
  });
  it('-appearance takes system, light or dark; absent means system', () => {
    for (const a of ['system', 'light', 'dark'] as const) {
      expect(parseGuiArgs(['-appearance', a, 'vm']).appearance).toBe(a);
    }
    expect(parseGuiArgs(['vm']).appearance).toBeUndefined();
    expect(() => parseGuiArgs(['-appearance', 'Dark', 'vm'])).toThrow(/system, light or dark/);
    expect(() => parseGuiArgs(['-appearance'])).toThrow(/-appearance needs a value/);
  });
  it('both from the file', () => {
    const file = prefsToArgv({ scale: 2, appearance: 'light' }, GUI_PREF_KEYS).argv;
    expect(file).toEqual(['-scale', '2', '-appearance', 'light']);
    const a = parseGuiArgs([...file, 'vm']);
    expect([a.scale, a.appearance]).toEqual([2, 'light']);
  });
  it('the usage names both', () => {
    expect(USAGE).toContain('[-scale N]');
    expect(USAGE).toContain('[-appearance system|light|dark]');
  });
});

describe('-efont (B3)', () => {
  it('takes each of the seven font names; absent is no key (the default, 3270)', () => {
    for (const f of ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32']) {
      expect(parseGuiArgs(['-efont', f, 'vm']).efont).toBe(f);
    }
    expect('efont' in parseGuiArgs(['vm'])).toBe(false);
  });
  it('the last one wins, as every flag does', () => {
    expect(parseGuiArgs(['-efont', '3270gt8', '-efont', '3270gt32', 'vm']).efont).toBe('3270gt32');
  });
  it('refuses any other name with a UsageError naming all seven, remedy first', () => {
    let caught: unknown;
    try { parseGuiArgs(['-efont', '3270GT8', 'vm']); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(UsageError);
    expect((caught as Error).message).toBe(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "3270GT8"');
    expect(() => parseGuiArgs(['-efont', 'atlas', 'vm'])).toThrow(new UsageError(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "atlas"'));
    expect(() => parseGuiArgs(['-efont', '', 'vm'])).toThrow(new UsageError(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not ""'));
  });
  it('a missing value is its own usage error, before the missing host', () => {
    let caught: unknown;
    try { parseGuiArgs(['-efont']); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(UsageError);
    expect(caught).not.toBeInstanceOf(MissingHostError);
    expect((caught as Error).message).toBe(
      '-efont needs a value: 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32');
  });
  it('from the file', () => {
    const file = prefsToArgv({ efont: '3270gt16' }, GUI_PREF_KEYS).argv;
    expect(file).toEqual(['-efont', '3270gt16']);
    expect(parseGuiArgs([...file, 'vm']).efont).toBe('3270gt16');
  });
  it('the usage names it', () => {
    expect(USAGE).toContain('[-efont NAME]');
  });
});

describe('-hostsfile and -noother (15b, spec items 3 and 14)', () => {
  it('-hostsfile takes a path, kept AS TYPED (expansion is the loader\'s); absent is no key', () => {
    expect(parseGuiArgs(['-hostsfile', '~/my hosts', 'vm']).hostsFile).toBe('~/my hosts');
    expect(parseGuiArgs(['-hostsfile', '$HOME/x', 'vm']).hostsFile).toBe('$HOME/x');
    expect('hostsFile' in parseGuiArgs(['vm'])).toBe(false);
  });
  it('the last -hostsfile wins, as every flag does', () => {
    expect(parseGuiArgs(['-hostsfile', '/a', '-hostsfile', '/b', 'vm']).hostsFile).toBe('/b');
  });
  it('-hostsfile with no value, or an empty one, is its own usage error, before the missing host', () => {
    for (const argv of [['-hostsfile'], ['-hostsfile', '']]) {
      let caught: unknown;
      try { parseGuiArgs(argv); } catch (e) { caught = e; }
      expect(caught).toBeInstanceOf(UsageError);
      expect(caught).not.toBeInstanceOf(MissingHostError);
      expect((caught as Error).message).toBe('-hostsfile needs a file name, e.g. -hostsfile ~/ibm_hosts');
    }
  });
  it('-noother takes on or off; absent is no key (the default, off)', () => {
    expect(parseGuiArgs(['-noother', 'on', 'vm']).noOther).toBe(true);
    expect(parseGuiArgs(['-noother', 'off', 'vm']).noOther).toBe(false);
    expect('noOther' in parseGuiArgs(['vm'])).toBe(false);
  });
  it('-noother refuses any other value, and a missing one, before the missing host', () => {
    expect(() => parseGuiArgs(['-noother', 'yes', 'vm']))
      .toThrow(new UsageError('-noother takes on or off, not "yes"'));
    let caught: unknown;
    try { parseGuiArgs(['-noother']); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(UsageError);
    expect(caught).not.toBeInstanceOf(MissingHostError);
    expect((caught as Error).message).toBe('-noother needs a value, on or off');
  });
  it('neither is a host: a hostless argv with both still ends in MissingHostError (the dialog launch)', () => {
    expect(() => parseGuiArgs(['-hostsfile', '/h/ibm_hosts', '-noother', 'on'])).toThrow(MissingHostError);
  });
  it('both from the file', () => {
    const file = prefsToArgv({ hostsfile: '/h/ibm_hosts', noother: true }, GUI_PREF_KEYS).argv;
    expect(file).toEqual(['-hostsfile', '/h/ibm_hosts', '-noother', 'on']);
    const a = parseGuiArgs([...file, 'vm']);
    expect([a.hostsFile, a.noOther]).toEqual(['/h/ibm_hosts', true]);
  });
  it('the usage names both', () => {
    expect(USAGE).toContain('[-hostsfile PATH]');
    expect(USAGE).toContain('[-noother on|off]');
  });
});
