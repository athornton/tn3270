import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { SCHEMES } from '@tn3270/frontend';
import { isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import {
  BANNER, buildSession, connectFirst, effectiveArgv, parseArgs, resolvePositional, run, tuiHostsDir, tuiPrefsPath,
  tuiPrefsToSave, UsageError, USAGE, type TuiHostsSource,
} from '../src/main.js';
import type { HostProcess } from '../src/app.js';
import {
  absoluteForSave, hostsFilePath, parseHostsFile, prefsToArgv, TUI_PREF_KEYS, resolveScheme, type HostEntry,
} from '@tn3270/frontend';
const SCHEME_OF = (n: string): unknown => resolveScheme(n);
const COLORS_OF = (n: string): unknown => parseArgs(['--colors', n, 'vm']).colors;


// Importing this module is safe: the entry point is behind an `isMain(import.meta.url)` guard
// (packaging milestone, 2026-11-05 -- replaced the old `import.meta.url ===
// file://${process.argv[1]}` comparison, which was false through npm's installed symlink and
// never ran at all), so requiring it from a test does not start a session. (The CLI's main.ts
// has no such guard and DOES run on import, which is why the TUI is wired this way and why
// cli/src/index.ts deliberately does not re-export it.)

/** TLS is ON by default, so every parse carries it. See the CLI's own test. */
const TLS = { kind: 'tls', verify: true } as const;

describe('parseArgs', () => {
  it('takes a bare argument as the host', () => {
    expect(parseArgs(['127.0.0.1:3270']))
      .toEqual({ host: '127.0.0.1', hostIndex: 0, port: 3270, lus: [], tls: TLS });
  });

  it('parses the flags the CLI also has, with the same spellings', () => {
    expect(parseArgs(['-model', '3278-2-E', 'vm:3270']))
      .toEqual({ model: '3278-2-E', host: 'vm', hostIndex: 2, port: 3270, lus: [], tls: TLS });
    expect(parseArgs(['--terminal-type', 'IBM-DYNAMIC', 'vm']))
      .toEqual({ terminalType: 'IBM-DYNAMIC', host: 'vm', hostIndex: 2, port: 23, lus: [], tls: TLS });
  });

  it('understands every --colors spelling', () => {
    const cases: readonly [string, number][] = [
      ['0', 0], ['none', 0], ['mono', 0],
      ['8', 8], ['16', 16], ['256', 256],
      ['16m', 16777216], ['truecolor', 16777216], ['24bit', 16777216], ['16777216', 16777216],
    ];
    for (const [word, depth] of cases) {
      expect(parseArgs(['--colors', word, 'h']).colors, word).toBe(depth);
    }
  });

  it('is case-insensitive about --colors', () => {
    expect(parseArgs(['--colors', '16M', 'h']).colors).toBe(16777216);
    expect(parseArgs(['--colors', 'TrueColor', 'h']).colors).toBe(16777216);
  });

  it('leaves colors undefined for auto, which means detect', () => {
    // Distinct from `--colors 0`: absent means ask terminfo, 0 means monochrome
    // because the user said so. Conflating them would make the monochrome path
    // impossible to select on a color terminal, which is how it gets tested.
    expect(parseArgs(['--colors', 'auto', 'h']).colors).toBeUndefined();
    expect(parseArgs(['h']).colors).toBeUndefined();
    expect(parseArgs(['--colors', '0', 'h']).colors).toBe(0);
  });

  it('rejects a --colors value it does not understand', () => {
    expect(() => parseArgs(['--colors', '32', 'h'])).toThrow(UsageError);
    expect(() => parseArgs(['--colors', 'lots', 'h'])).toThrow(/0, 8, 16, 256, 16m or auto/);
  });

  it('rejects a flag with no value', () => {
    expect(() => parseArgs(['-model'])).toThrow(UsageError);
    expect(() => parseArgs(['--terminal-type'])).toThrow(UsageError);
    expect(() => parseArgs(['--colors'])).toThrow(UsageError);
  });

  it('rejects an unrecognized flag rather than ignoring it', () => {
    // Same reasoning as the CLI: a silently skipped flag produces a session that
    // negotiates something nobody asked for, which is very hard to see in a trace.
    expect(() => parseArgs(['--nonesuch', 'h'])).toThrow(UsageError);
    expect(() => parseArgs(['-x'])).toThrow(/unrecognized/);
  });

  it('rejects a second host instead of silently taking one of them', () => {
    expect(() => parseArgs(['a:1', 'b:2'])).toThrow(/more than one host/);
  });

  it('parses -scheme, case-insensitively, and rejects an unknown name by listing them', () => {
    expect(parseArgs(['-scheme', 'green', 'h']).scheme).toBe(SCHEMES.green);
    expect(parseArgs(['-scheme', 'GreenScreen', 'h']).scheme).toBe(SCHEMES.green);
    expect(parseArgs(['h']).scheme).toBeUndefined();
    expect(() => parseArgs(['-scheme', 'solarized', 'h'])).toThrow(UsageError);
    expect(() => parseArgs(['-scheme', 'solarized', 'h'])).toThrow(/default, 3279, x3270, green/);
    expect(() => parseArgs(['-scheme', 'h'])).toThrow(UsageError);
  });
});

describe('the banner', () => {
  it('documents the escape hatch, because Ctrl-C will not quit', () => {
    // Ctrl-C is the Clear AID here. That is correct for a 3270 and surprising for
    // everyone, so the way out has to be on screen before raw mode starts.
    expect(BANNER).toContain('Ctrl-]');
    expect(BANNER.toLowerCase()).toContain('quit');
    expect(BANNER).toContain('Ctrl-C');
    expect(BANNER).toContain('Clear');
  });
});

describe('-tn3270e', () => {
  it('is absent by default, meaning the session default applies', () => {
    expect(parseArgs(['host']).tn3270e).toBeUndefined();
  });

  it('accepts on and off, and does not eat the host', () => {
    // Both parsers, not one. A flag that works in the CLI and not the TUI is worse
    // than a flag that exists in neither, and the two have separate parsers.
    expect(parseArgs(['-tn3270e', 'off', 'host:23'])).toMatchObject({
      tn3270e: false, host: 'host', port: 23,
    });
    expect(parseArgs(['-tn3270e', 'on', 'host']).tn3270e).toBe(true);
  });

  it('rejects a bad or missing value', () => {
    expect(() => parseArgs(['-tn3270e', 'maybe', 'host'])).toThrow(/on or off|takes on or off/i);
    expect(() => parseArgs(['-tn3270e'])).toThrow(/needs a value/i);
  });
});

describe('-bind-image', () => {
  it('off clears the option', () => {
    expect(parseArgs(['-bind-image', 'off', 'h:23']).bindImage).toBe(false);
  });

  it('defaults to on', () => {
    expect(parseArgs(['h:23']).bindImage).not.toBe(false);
  });

  it('rejects a value that is not on or off', () => {
    expect(() => parseArgs(['-bind-image', 'yes', 'h:23'])).toThrow(UsageError);
  });

  it('without a value is a usage error', () => {
    expect(() => parseArgs(['-bind-image'])).toThrow(UsageError);
  });
});

describe('-devname', () => {
  it('sets the device name template', () => {
    expect(parseArgs(['-devname', 'foo===', 'h:23']).devname).toBe('foo===');
  });

  it('has no device name by default', () => {
    expect(parseArgs(['h:23']).devname).toBeUndefined();
  });

  it('without a value is a usage error', () => {
    expect(() => parseArgs(['-devname'])).toThrow(UsageError);
  });
});

describe('-bind-limit', () => {
  it('off lets an out-of-range BIND geometry through', () => {
    expect(parseArgs(['-bind-limit', 'off', 'h:23']).bindLimit).toBe(false);
  });

  it('defaults to on', () => {
    expect(parseArgs(['h:23']).bindLimit).not.toBe(false);
  });

  it('rejects a value that is not on or off', () => {
    expect(() => parseArgs(['-bind-limit', 'yes', 'h:23'])).toThrow(UsageError);
  });

  it('without a value is a usage error', () => {
    expect(() => parseArgs(['-bind-limit'])).toThrow(UsageError);
  });
});

describe('-visualbell', () => {
  it('sets visualBell', () => {
    expect(parseArgs(['-visualbell', 'h']).visualBell).toBe(true);
  });

  it('is absent by default', () => {
    expect(parseArgs(['h']).visualBell).toBeUndefined();
  });
});

describe('-nomouse', () => {
  it('sets mouse false', () => {
    expect(parseArgs(['-nomouse', 'h']).mouse).toBe(false);
  });

  it('is absent by default, which App takes as on', () => {
    expect(parseArgs(['h']).mouse).toBeUndefined();
  });

  it('takes no value: the next token is still the host', () => {
    expect(parseArgs(['-nomouse', 'h']).host).toBe('h');
  });
});

/**
 * The host argument's full shape, `[prefix:][LU,LU@]host[:port]`.
 *
 * The rules themselves are `resolveHostSpec`'s and are tested there; these pin that
 * the TUI actually APPLIES them, which is the half that was missing — `hostspec.ts`
 * was parsed and tested while `splitTarget` was still what ran.
 */
describe('the host argument', () => {
  it('splits the port off and defaults it to 23', () => {
    expect(parseArgs(['host']).port).toBe(23);
    expect(parseArgs(['host:3271'])).toMatchObject({ host: 'host', port: 3271 });
  });

  it('turns the N: prefix into -tn3270e off', () => {
    expect(parseArgs(['N:host'])).toMatchObject({ host: 'host', tn3270e: false });
  });

  it('refuses N: together with -tn3270e on rather than picking one', () => {
    // Same precedent as L: alongside -insecure: an explicit contradiction is an error,
    // because silently resolving it gives the operator a session they did not ask for
    // and cannot see in the trace.
    expect(() => parseArgs(['-tn3270e', 'on', 'N:host'])).toThrow(UsageError);
    expect(() => parseArgs(['-tn3270e', 'on', 'N:host'])).toThrow(/N:/);
    // Order must not matter: the check runs after the whole vector is parsed.
    expect(() => parseArgs(['N:host', '-tn3270e', 'on'])).toThrow(/N:/);
  });

  it('accepts N: with -tn3270e off, which agree', () => {
    expect(parseArgs(['-tn3270e', 'off', 'N:host']).tn3270e).toBe(false);
  });

  it('carries the LU list through in order', () => {
    expect(parseArgs(['LUA,LUB@host:992'])).toMatchObject({
      host: 'host', port: 992, lus: ['LUA', 'LUB'],
    });
  });

  it('still refuses L: alongside -insecure', () => {
    // Pre-existing behavior, re-pinned because the check moved from a regex on the
    // raw argument to the resolved `tlsRequested` flag.
    expect(() => parseArgs(['-insecure', 'L:host'])).toThrow(/L:|TLS/);
    expect(() => parseArgs(['-insecure', 'l:host:992'])).toThrow(/L:|TLS/);
  });

  it('accepts L: on its own and strips it', () => {
    // Without stripping, `L:localhost:3270` becomes a DNS lookup for the host `L`.
    expect(parseArgs(['L:host:992'])).toMatchObject({ host: 'host', port: 992 });
  });

  it('rejects an unusable port instead of connecting to NaN', () => {
    expect(() => parseArgs(['host:abc'])).toThrow(UsageError);
    expect(() => parseArgs(['host:0'])).toThrow(/port/i);
  });

  it('refuses a prefix it does not implement', () => {
    expect(() => parseArgs(['P:host'])).toThrow(UsageError);
    expect(() => parseArgs(['Y:host'])).toThrow(/-noverifycert/);
  });
});

describe('-oversize', () => {
  it('parses auto and a fixed size; the TUI has a window, so auto is allowed', () => {
    expect(parseArgs(['-oversize', 'auto', 'h']).oversize).toEqual({ kind: 'auto' });
    expect(parseArgs(['-oversize', '160x62', 'h']).oversize)
      .toEqual({ kind: 'fixed', rows: 62, cols: 160 });
    expect(parseArgs(['-oversize', 'none', 'h']).oversize).toEqual({ kind: 'none' });
    expect(parseArgs(['h']).oversize).toBeUndefined();
  });

  it('refuses --terminal-type with it, at parse time', () => {
    expect(() => parseArgs(['--terminal-type', 'X', '-oversize', 'auto', 'h']))
      .toThrow(UsageError);
    expect(() => parseArgs(['--terminal-type', 'X', '-oversize', 'auto', 'h']))
      .toThrow(/cannot both be given/);
  });

  it('refuses a model without -E, at parse time, auto included', () => {
    expect(() => parseArgs(['-model', '3278-2', '-oversize', 'auto', 'h'])).toThrow(UsageError);
    expect(() => parseArgs(['-model', '3278-2', '-oversize', 'auto', 'h']))
      .toThrow(/extended model/);
    expect(() => parseArgs(['-model', '3278-2', '-oversize', '160x62', 'h']))
      .toThrow(/extended model/);
  });

  it('refuses a fixed size smaller than the model, and a bad value', () => {
    expect(() => parseArgs(['-model', '3278-4-E', '-oversize', '80x30', 'h'])).toThrow(UsageError);
    expect(() => parseArgs(['-oversize', 'huge', 'h'])).toThrow(UsageError);
    expect(() => parseArgs(['-oversize'])).toThrow(UsageError);
  });

  it('is in the usage line', async () => {
    const host: HostProcess = { on: () => {}, exit: () => {}, stderr: { write: () => {} } };
    await expect(run([], host)).rejects.toThrow(/\[-oversize <cols>x<rows>\|auto\|none\]/);
  });
});

describe('buildSession: what run() actually constructs', () => {
  // Driven through the function `run()` calls, as the CLI's are -- see the CLI's own
  // `buildSession` tests for why a copy of the expression would not do.
  it('no flags: geometry mode, no model, oversize none', () => {
    const session = buildSession(parseArgs(['h']));
    expect(session.geometrySetting).toEqual({ oversize: { kind: 'none' } });
    expect(session.screen.alternateSize).toEqual({ rows: 24, cols: 80 });
  });

  it('-model with -oversize: geometry mode, both carried in the setting', () => {
    const session = buildSession(parseArgs(['-model', '3278-4-E', '-oversize', 'auto', 'h']));
    expect(session.geometrySetting).toEqual({ model: '3278-4-E', oversize: { kind: 'auto' } });
    expect(session.screen.alternateSize).toEqual({ rows: 43, cols: 80 });
  });

  it('--terminal-type: legacy mode, no geometry setting at all', () => {
    const session = buildSession(parseArgs(['--terminal-type', 'IBM-DYNAMIC', 'h']));
    expect(session.geometrySetting).toBeUndefined();
  });

  describe('auto reads the terminal at each connect, not at startup', () => {
    // A REAL connect, to a local socket that says nothing: `Session` does not expose its
    // measure, so the only honest observation is what a connect resolved. `-insecure` keeps
    // it plain TCP.
    // Every accepted socket is destroyed in cleanup: a failed assertion skips the test's own
    // `disconnect()`, and `server.close` would then wait on that socket until the test timed out.
    let server: Server | undefined;
    const sockets: Socket[] = [];
    afterEach(async () => {
      for (const s of sockets.splice(0)) s.destroy();
      await new Promise<void>((r) => { if (server) server.close(() => r()); else r(); });
      server = undefined;
    });

    it('measures the terminal as it is when connect() runs, again on a reconnect', async () => {
      server = createServer((s) => { sockets.push(s); });
      await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
      const port = (server.address() as AddressInfo).port;
      const term = { rows: 25, cols: 80 };
      const session = buildSession(
        parseArgs(['-oversize', 'auto', '-insecure', 'h']), () => ({ ...term }),
      );
      term.rows = 51; term.cols = 132;        // resized AFTER construction
      await session.connect('127.0.0.1', port);
      expect(session.screen.alternateSize).toEqual({ rows: 50, cols: 132 });
      term.rows = 63; term.cols = 160;
      await session.connect('127.0.0.1', port);
      expect(session.screen.alternateSize).toEqual({ rows: 62, cols: 160 });
      session.disconnect();
    });

    it('connectFirst: an auto that fell back says so on stderr, once, before the App exists', async () => {
      server = createServer((s) => { sockets.push(s); });
      await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
      const port = (server.address() as AddressInfo).port;
      const errors: string[] = [];
      const args = parseArgs(['-model', '3278-4-E', '-oversize', 'auto', '-insecure', `127.0.0.1:${port}`]);
      const session = await connectFirst(args, { write: (t) => { errors.push(t); } },
        () => ({ rows: 25, cols: 80 }));
      expect(session.isConnected()).toBe(true);
      expect(session.lastGeometryNotice).toMatch(/less than model 3278-4-E's/);
      expect(errors).toEqual([`${session.lastGeometryNotice}\n`]);
      session.disconnect();
    });

    it('connectFirst: no notice, nothing on stderr', async () => {
      server = createServer((s) => { sockets.push(s); });
      await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
      const port = (server.address() as AddressInfo).port;
      const errors: string[] = [];
      const args = parseArgs(['-oversize', 'auto', '-insecure', `127.0.0.1:${port}`]);
      const session = await connectFirst(args, { write: (t) => { errors.push(t); } },
        () => ({ rows: 51, cols: 132 }));
      expect(session.screen.alternateSize).toEqual({ rows: 50, cols: 132 });
      expect(errors).toEqual([]);
      session.disconnect();
    });
  });
});

describe('run() with no host', () => {
  /** A HostProcess that records exit codes and stderr. */
  function fakeHost() {
    const exits: number[] = [];
    const errors: string[] = [];
    const host = {
      on: () => {}, exit: (c: number) => { exits.push(c); }, stderr: { write: (t: string) => { errors.push(t); return true; } },
    };
    return { host: host as HostProcess, exits, errors };
  }

  it('without a terminal, is the usage error it always was (scripts never meet a prompt)', async () => {
    const { host } = fakeHost();
    await expect(run([], host)).rejects.toThrow(/usage: tn3270/);
  });

  it('at a terminal, prompts instead; EOF at the first question quits with status 1', async () => {
    const { host, exits } = fakeHost();
    const input = new PassThrough();
    const output = new PassThrough();
    let transcript = '';
    output.on('data', (b: Buffer) => { transcript += b.toString(); if (transcript.endsWith('Host: ')) input.end(); });
    expect(await run([], host, { input, output })).toBe(1);
    expect(exits).toEqual([1]);
    expect(transcript).toBe('Host: \n');
  });

  it('at a terminal, the prompt connects through connectFirst: a refused port is reported, then EOF', async () => {
    const closed = createServer();
    await new Promise<void>((r) => closed.listen(0, '127.0.0.1', () => r()));
    const port = (closed.address() as AddressInfo).port;
    await new Promise<void>((r) => closed.close(() => r()));   // nothing listens there now
    const { host, exits } = fakeHost();
    const input = new PassThrough();
    const output = new PassThrough();
    const answers = [`127.0.0.1:${port}`, '', 'n'];
    let transcript = '';
    output.on('data', (b: Buffer) => {
      transcript += b.toString();
      if (!/: $/.test(transcript)) return;
      if (answers.length > 0) input.write(`${answers.shift()!}\n`); else input.end();
    });
    expect(await run([], host, { input, output })).toBe(1);
    expect(exits).toEqual([1]);
    expect(transcript).toContain(`cannot connect to 127.0.0.1:${port}: connection refused (ECONNREFUSED)`);
    expect(transcript).toContain(`Host [127.0.0.1:${port}]: `);
  });
});

describe('-codepage', () => {
  it('-codepage cp037 selects cp037', () => {
    expect(parseArgs(['-codepage', 'cp037', 'vm']).codePage?.name).toBe('cp037');
  });
  it('-charset is an alias, and takes x3270\'s aliases', () => {
    expect(parseArgs(['-charset', 'oldibm', 'vm']).codePage?.name).toBe('bracket');
  });
  it('absent leaves it undefined, for core\'s default', () => {
    expect(parseArgs(['vm']).codePage).toBeUndefined();
  });
  it('an unknown name is a usage error, remedy first', () => {
    expect(() => parseArgs(['-codepage', 'cp9999', 'vm'])).toThrow(UsageError);
    expect(() => parseArgs(['-codepage', 'cp9999', 'vm'])).toThrow("-codepage: use -codepage help to list code pages (got 'cp9999')");
  });
  it('a missing value is a usage error', () => {
    expect(() => parseArgs(['-codepage'])).toThrow(UsageError);
  });
  it('reaches the session, on both buildSession paths', () => {
    const term = () => ({ rows: 24, cols: 80 });
    expect(buildSession(parseArgs(['-codepage', 'cp037', 'vm']), term as never).screen.snapshot().codePage).toBe('cp037');
    expect(buildSession(parseArgs(['--terminal-type', 'IBM-3278-2', '-codepage', 'cp037', 'vm']), term as never)
      .screen.snapshot().codePage).toBe('cp037');
  });
  it('-sbcscgcsgid overrides the page\'s CGCSGID, before or after -codepage', () => {
    for (const argv of [['-sbcscgcsgid', '0x02b70474', '-codepage', 'cp037', 'vm'], ['-codepage', 'cp037', '-sbcscgcsgid', '0x02b70474', 'vm']]) {
      const a = parseArgs(argv);
      expect([a.codePage?.name, a.codePage?.cgcsgid]).toEqual(['cp037', 0x02b70474]);
    }
    expect(parseArgs(['-sbcscgcsgid', '1140', 'vm']).codePage?.name).toBe('bracket');
    expect(() => parseArgs(['-sbcscgcsgid', 'x', 'vm'])).toThrow(/-sbcscgcsgid takes/);
  });
});

describe('usage covers every flag', () => {
  it('every case label in the parser appears in USAGE', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const src = readFileSync(fileURLToPath(new URL('../src/args.ts', import.meta.url)), 'utf8');
    const flags = [...src.matchAll(/case '(-[^']+)':/g)].map((m) => m[1]!);
    expect(flags.length).toBeGreaterThan(5);
    const { USAGE } = await import('../src/main.js');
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
    ['colors', 16, ['--colors', '256'], (a) => a.colors, COLORS_OF('16'), COLORS_OF('256')],
    ['hostsfile', '/file_hosts', ['-hostsfile', '/flag_hosts'], (a) => a.hostsFile, '/file_hosts', '/flag_hosts'],
  ];
  for (const [key, fileValue, flag, read, fromFile, fromFlag] of rows) {
    it(key, () => {
      const file = prefsToArgv({ [key]: fileValue }, TUI_PREF_KEYS).argv;
      expect(read(parseArgs([...file, 'vm']))).toEqual(fromFile);
      expect(read(parseArgs([...file, ...flag, 'vm']))).toEqual(fromFlag);
    });
  }
  it('visualbell from the file (there is no flag to turn it off)', () => {
    expect(parseArgs([...prefsToArgv({ visualbell: true }, TUI_PREF_KEYS).argv, 'vm']).visualBell).toBe(true);
  });
  it('nomouse from the file (there is no flag to turn the mouse back on)', () => {
    expect(parseArgs([...prefsToArgv({ nomouse: true }, TUI_PREF_KEYS).argv, 'vm']).mouse).toBe(false);
    expect(parseArgs([...prefsToArgv({ nomouse: false }, TUI_PREF_KEYS).argv, 'vm']).mouse).toBeUndefined();
  });
});

describe('the preferences file (tui.json)', () => {
  const mem = (files: Record<string, string> = {}) => ({
    files,
    readFile: (p: string) => files[p],
    writeFile: (p: string, t: string) => { files[p] = t; },
    rename: (a: string, b: string) => { files[b] = files[a]!; delete files[a]; },
    mkdir: () => {},
  });
  const err = () => { const out: string[] = []; return { out, write: (t: string) => { out.push(t); } }; };

  it('lives under XDG_CONFIG_HOME, else ~/.config, and under APPDATA on Windows', () => {
    expect(tuiPrefsPath({ XDG_CONFIG_HOME: '/x' }, 'linux', '/h')).toBe('/x/tn3270/tui.json');
    expect(tuiPrefsPath({}, 'linux', '/h')).toBe('/h/.config/tn3270/tui.json');
    expect(tuiPrefsPath({ APPDATA: 'C:\\A' }, 'win32', 'C:\\H')).toBe('C:\\A\\tn3270\\tui.json');
  });
  it('puts the file\'s settings before the typed flags', () => {
    const fs = mem({ '/c/tui.json': '{"model":"3278-4-E","ddm":false}' });
    expect(effectiveArgv(['vm'], err(), { path: '/c/tui.json', fs }))
      .toEqual(['-model', '3278-4-E', '-ddm', 'off', 'vm']);
    expect(parseArgs(effectiveArgv(['vm'], err(), { path: '/c/tui.json', fs })).model).toBe('3278-4-E');
  });
  it('no prefs given: the typed argv alone', () => {
    expect(effectiveArgv(['vm'], err(), undefined)).toEqual(['vm']);
  });
  it('a bad value is reported against the file', () => {
    const fs = mem({ '/c/tui.json': '{"scheme":"nope"}' });
    expect(() => effectiveArgv(['vm'], err(), { path: '/c/tui.json', fs })).toThrow(/^tui\.json: /);
  });
  it('warnings go to stderr', () => {
    const e = err();
    effectiveArgv(['vm'], e, { path: '/c/tui.json', fs: mem({ '/c/tui.json': '{"insecure":true}' }) });
    expect(e.out.join('')).toMatch(/tui\.json: ignoring "insecure"/);
  });
  it('-save writes the run\'s stored settings, without save or the host', async () => {
    const fs = mem();
    const e = err();
    const host = { on: () => {}, exit: () => {}, stderr: e };
    // No host and no interactive prompt: run() saves, then refuses with the usage line.
    await expect(run(['-model', '3278-4-E', '-save'], host, undefined, { path: '/c/tui.json', fs }))
      .rejects.toThrow(UsageError);
    expect(JSON.parse(fs.files['/c/tui.json']!)).toEqual({ model: '3278-4-E' });
    expect(e.out.join('')).toContain('saved 1 setting to /c/tui.json');
  });
  it('-save stores a relative -hostsfile made absolute against the working directory (spec item 19)', async () => {
    const fs = mem();
    const e = err();
    const host = { on: () => {}, exit: () => {}, stderr: e };
    await expect(run(['-hostsfile', 'my_hosts', '-save'], host, undefined, { path: '/c/tui.json', fs }))
      .rejects.toThrow(UsageError);
    const saved = JSON.parse(fs.files['/c/tui.json']!) as Record<string, unknown>;
    expect(saved).toEqual({ hostsfile: absoluteForSave('my_hosts', { cwd: process.cwd(), env: process.env, home: homedir() }) });
    expect(isAbsolute(saved['hostsfile'] as string)).toBe(true);
  });
  it('-save decides by the hosts source\'s env, home and cwd when one is given', async () => {
    const fs = mem();
    const e = err();
    const host = { on: () => {}, exit: () => {}, stderr: e };
    const source: TuiHostsSource = {
      defaultDir: '/c', env: { REL: 'rel' }, home: '/h', cwd: '/w',
      fs: { readFile() { throw Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }); } },
    };
    await expect(run(['-hostsfile', '$REL/h', '-save'], host, undefined, { path: '/c/tui.json', fs }, source))
      .rejects.toThrow(UsageError);
    const saved = JSON.parse(fs.files['/c/tui.json']!) as Record<string, unknown>;
    expect(saved).toEqual({ hostsfile: absoluteForSave('$REL/h', source) });
    expect(saved['hostsfile']).not.toBe('$REL/h');
  });
  it('tuiPrefsToSave: relative made absolute against cwd; a value expanding to absolute kept', () => {
    const W = { cwd: '/w', env: { REL: 'rel' }, home: '/h' };
    const rel = tuiPrefsToSave(['-hostsfile', 'my_hosts', '-model', '3278-2', 'vm'], W);
    expect(rel).toEqual({ hostsfile: absoluteForSave('my_hosts', W), model: '3278-2' });
    expect(rel['hostsfile']).not.toBe('my_hosts');
    expect(tuiPrefsToSave(['-hostsfile', '~/ibm_hosts'], W)).toEqual({ hostsfile: '~/ibm_hosts' });
    expect(tuiPrefsToSave(['-hostsfile', '${XDG_CONFIG_HOME}/h'], W)).toEqual({ hostsfile: '${XDG_CONFIG_HOME}/h' });
    for (const v of ['~bob/x', '$1x', '$REL/x']) {
      expect(tuiPrefsToSave(['-hostsfile', v], W)).toEqual({ hostsfile: absoluteForSave(v, W) });
      expect(tuiPrefsToSave(['-hostsfile', v], W)['hostsfile']).not.toBe(v);
    }
    expect(tuiPrefsToSave(['-save', 'vm'], W)).toEqual({});
  });
  it('noother in tui.json is an unknown key, warned and skipped: c3270 has no menu', () => {
    const e = err();
    expect(effectiveArgv(['vm'], e, { path: '/c/tui.json', fs: mem({ '/c/tui.json': '{"noother":true}' }) }))
      .toEqual(['vm']);
    expect(e.out.join('')).toContain('tui.json: ignoring unknown key "noother"');
  });
  it('an empty hostsfile in tui.json is reported against the file, as the GUI does', () => {
    expect(() => effectiveArgv(['vm'], err(), { path: '/c/tui.json', fs: mem({ '/c/tui.json': '{"hostsfile":""}' }) }))
      .toThrow(new UsageError('tui.json: -hostsfile needs a file name, e.g. -hostsfile ~/ibm_hosts'));
  });
});

describe('-hostsfile (15b, spec item 19)', () => {
  it('takes a path, kept AS TYPED (expansion is the loader\'s); absent is no key', () => {
    expect(parseArgs(['-hostsfile', '~/my hosts', 'vm']).hostsFile).toBe('~/my hosts');
    expect('hostsFile' in parseArgs(['vm'])).toBe(false);
  });
  it('with no value, or an empty one, is a usage error', () => {
    for (const argv of [['-hostsfile'], ['-hostsfile', ''], ['-hostsfile', '', 'vm']]) {
      expect(() => parseArgs(argv))
        .toThrow(new UsageError('-hostsfile needs a file name, e.g. -hostsfile ~/ibm_hosts'));
    }
  });
  it('has no -noother: c3270 has no menu to hide', () => {
    expect(() => parseArgs(['-noother', 'on', 'vm'])).toThrow(new UsageError('unrecognized argument "-noother"'));
  });
  it('the usage names it', () => {
    expect(USAGE).toContain('[-hostsfile PATH]');
  });
});

describe('-mono', () => {
  it('makes the session mono', () => {
    const term = () => ({ rows: 24, cols: 80 });
    expect(buildSession(parseArgs(['-mono', 'vm']), term as never).colorMode()).toBe(false);
  });
});

describe('-highlightbold', () => {
  it('sets highlightBold, absent by default, and from the file', () => {
    expect(parseArgs(['-highlightbold', 'vm']).highlightBold).toBe(true);
    expect(parseArgs(['vm']).highlightBold).toBeUndefined();
    expect(parseArgs([...prefsToArgv({ highlightbold: true }, TUI_PREF_KEYS).argv, 'vm']).highlightBold).toBe(true);
  });
  it('has no -cursorcolor: a terminal draws its own cursor', () => {
    expect(() => parseArgs(['-cursorcolor', 'vm'])).toThrow(UsageError);
  });
});

/** Spec 2026-12-02-host-list-design.md items 3, 5, 6, 8, 9, 15 and 19 in the TUI's `run()`. */
describe('the host list (ibm_hosts)', () => {
  const FILE = 'tso primary L:127.0.0.1:992\nherc alias 127.0.0.1/3270\nbad primary P:127.0.0.1\n';
  const entries = (text = FILE): readonly HostEntry[] => parseHostsFile(text).entries;

  function recordingHost() {
    const exits: number[] = [];
    const errors: string[] = [];
    const host = {
      on: () => {}, exit: (c: number) => { exits.push(c); }, stderr: { write: (t: string) => { errors.push(t); return true; } },
    };
    return { host: host as HostProcess, exits, errors };
  }
  /** An in-memory hosts source whose `readFile` is `read`, recording every path asked for. */
  function source(read: (path: string) => string): TuiHostsSource & { reads: string[] } {
    const reads: string[] = [];
    return {
      defaultDir: '/c', env: {}, home: '/h', cwd: '/w', reads,
      fs: { readFile: (p: string) => { reads.push(p); return read(p); } },
    };
  }
  const failing = (code: string) => (): string => { throw Object.assign(new Error(`${code}: test`), { code }); };
  // Host-native paths (Task 3's rule): on Windows hostsFilePath gives `\\c\\ibm_hosts` and `C:\\h\\hosts`.
  const DEFAULT = hostsFilePath({ defaultDir: '/c', env: {}, home: '/h', cwd: '/w' }).path;
  const NAMED = hostsFilePath({ explicit: '/h/hosts', defaultDir: '/c', env: {}, home: '/h', cwd: '/w' }).path;

  let servers: Server[] = [];
  const sockets: Socket[] = [];
  afterEach(async () => {
    for (const s of sockets.splice(0)) s.destroy();
    await Promise.all(servers.map((s) => new Promise<void>((r) => s.close(() => r()))));
    servers = [];
  });
  async function listen(onSocket: (s: Socket) => void = () => {}): Promise<number> {
    const server = createServer((s) => { sockets.push(s); onSocket(s); });
    servers.push(server);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    return (server.address() as AddressInfo).port;
  }

  it('the default file lives beside tui.json, by the platform\'s path rules (item 3)', () => {
    expect(tuiHostsDir({ XDG_CONFIG_HOME: '/x' }, 'linux', '/h')).toBe('/x/tn3270');
    expect(tuiHostsDir({}, 'linux', '/h')).toBe('/h/.config/tn3270');
    expect(tuiHostsDir({ APPDATA: 'C:\\A' }, 'win32', 'C:\\H')).toBe('C:\\A\\tn3270');
  });

  it('parseArgs records where the host was, wherever it sits', () => {
    expect(parseArgs(['-model', '3278-4-E', 'vm', '-mono']).hostIndex).toBe(2);
    expect(parseArgs(['-mono']).hostIndex).toBeUndefined();
  });

  describe('resolvePositional (items 6 and 8)', () => {
    const resolve = (argv: string[]) => resolvePositional(argv, parseArgs(argv), entries());

    it('a plaintext entry: its target, plaintext, the other flags kept, TLS-verification flags dropped', () => {
      const r = resolve(['-cafile', '/ca.pem', '-verifycert', 'HERC', '-model', '3278-4-E']);
      expect(r.entry?.name).toBe('herc');
      expect(r.args.host).toBe('127.0.0.1');
      expect(r.args.port).toBe(3270);
      expect(r.args.tls).toEqual({ kind: 'plaintext' });
      expect(r.args.model).toBe('3278-4-E');
    });

    it('a plaintext entry drops -noverifycert too', () => {
      expect(resolve(['-noverifycert', 'herc']).args.tls).toEqual({ kind: 'plaintext' });
    });

    it('a plaintext entry under -insecure: no contradiction', () => {
      expect(resolve(['-insecure', 'herc']).args.tls).toEqual({ kind: 'plaintext' });
    });

    it('an L: entry keeps -cafile', () => {
      const r = resolve(['-cafile', '/ca.pem', 'tso']);
      expect(r.args.port).toBe(992);
      expect(r.args.tls).toEqual({ kind: 'tls', verify: true, caFile: '/ca.pem' });
    });

    it('an L: entry under the command line\'s -insecure is refused as a typed L: host is, named', () => {
      expect(() => resolve(['-insecure', 'tso'])).toThrow(UsageError);
      expect(() => resolve(['-insecure', 'tso']))
        .toThrow(/^tso: L:127\.0\.0\.1:992 asks for TLS with the L: prefix, but -insecure disables TLS$/);
    });

    it('an entry whose host the parser refuses is named (item 2)', () => {
      expect(() => resolve(['bad'])).toThrow(/^bad: the P: host prefix /);
    });

    it('not bare, no match, or no host: the first parse, unchanged', () => {
      for (const argv of [['tso:23'], ['vm'], ['-model', '3278-4-E']]) {
        const parsed = parseArgs(argv);
        const r = resolvePositional(argv, parsed, entries());
        expect(r.args, argv.join(' ')).toBe(parsed);
        expect(r.entry, argv.join(' ')).toBeUndefined();
      }
    });

    it('the entry\'s host is not looked up again', () => {
      const argv = ['tso'];
      const r = resolvePositional(argv, parseArgs(argv), entries('tso primary mvs\nmvs alias L:x.example:992\n'));
      expect(r.args.host).toBe('mvs');
      expect(r.args.tls).toEqual({ kind: 'plaintext' });   // a plaintext entry: mvs has no L:
      expect(r.args.port).toBe(23);
    });
  });

  it('a usage error is reported before the file is read', async () => {
    const { host } = recordingHost();
    const s = source(() => FILE);
    await expect(run(['-model'], host, undefined, undefined, s)).rejects.toThrow(UsageError);
    expect(s.reads).toEqual([]);
  });

  it('an unreadable -hostsfile goes to stderr first, and the run goes on with no list (item 5)', async () => {
    const { host, errors } = recordingHost();
    const s = source(failing('EACCES'));
    // No host and no terminal: the run gets as far as the usage error, past the file's.
    await expect(run(['-hostsfile', '/h/hosts'], host, undefined, undefined, s)).rejects.toThrow(/usage: tn3270/);
    expect(s.reads).toEqual([NAMED]);
    expect(errors[0]!.startsWith(`cannot read hosts file ${NAMED}: `)).toBe(true);
  });

  it('with no -hostsfile the default beside tui.json is read, and a missing one says nothing (item 3)', async () => {
    const { host, errors } = recordingHost();
    const s = source(failing('ENOENT'));
    await expect(run([], host, undefined, undefined, s)).rejects.toThrow(/usage: tn3270/);
    expect(s.reads).toEqual([DEFAULT]);
    expect(errors).toEqual([]);
  });

  it('the bad-lines summary goes to stderr (item 1.2)', async () => {
    const { host, errors } = recordingHost();
    await expect(run([], host, undefined, undefined, source(() => 'only two\n'))).rejects.toThrow(/usage: tn3270/);
    expect(errors[0]).toMatch(/^ibm_hosts: 1 line/);
  });

  it('no source: nothing is read, even with -hostsfile', async () => {
    const { host, errors } = recordingHost();
    await expect(run(['-hostsfile', '/nope'], host)).rejects.toThrow(/usage: tn3270/);
    expect(errors).toEqual([]);
  });

  it('item 9: a positional entry\'s TLS failure says to edit the file, code kept', async () => {
    // Talks first and keeps answering, so the handshake fails at once rather than hanging
    // (cli/test/tls-harness.test.ts: "errors cleanly only when the host keeps talking").
    const port = await listen((s) => {
      s.write(Buffer.from([0xff, 0xfd, 0x28]));
      s.on('data', () => s.write(Buffer.from([0xff, 0xfb, 0x19])));
    });
    const { host } = recordingHost();
    const err = await run(['tso'], host, undefined, undefined, source(() => `tso primary L:127.0.0.1:${port}\n`))
      .then(() => undefined, (e: unknown) => e as Error & { code?: unknown });
    expect(err?.message).toMatch(new RegExp(`^Remove L: from tso in ibm_hosts: 127\\.0\\.0\\.1:${port} `));
    expect(typeof err?.code).toBe('string');
  });

  it('item 15: connectFirst says once that an entry\'s login actions were not run; none, nothing', async () => {
    const port = await listen();
    const [withLogin, without] = entries(
      `tso primary 127.0.0.1:${port} String("logon")\nvm primary 127.0.0.1:${port}\n`);
    for (const [entry, expected] of [
      [withLogin!, ['ibm_hosts: login actions for tso not run (not supported yet)\n']],
      [without!, []],
    ] as const) {
      const errors: string[] = [];
      const args = parseArgs(['-insecure', `127.0.0.1:${port}`]);
      const session = await connectFirst(args, { write: (t) => { errors.push(t); } },
        () => ({ rows: 24, cols: 80 }), entry);
      expect(errors, entry.name).toEqual(expected);
      session.disconnect();
    }
  });

  it('the prompt gets the list: a plaintext entry is not asked about TLS', async () => {
    const port = await listen();
    await new Promise<void>((r) => servers.pop()!.close(() => r()));   // nothing listens there now
    const { host, exits } = recordingHost();
    const input = new PassThrough();
    const output = new PassThrough();
    const answers = ['herc', ''];
    let transcript = '';
    output.on('data', (b: Buffer) => {
      transcript += b.toString();
      if (!/: $/.test(transcript)) return;
      if (answers.length > 0) input.write(`${answers.shift()!}\n`); else input.end();
    });
    const s = source(() => `herc alias 127.0.0.1:${port}\n`);
    expect(await run([], host, { input, output }, undefined, s)).toBe(1);
    expect(exits).toEqual([1]);
    expect(transcript).not.toContain('TLS [');
    expect(transcript).toContain(`herc → 127.0.0.1:${port} (no TLS, from ibm_hosts)`);
    expect(transcript).toContain(`cannot connect to 127.0.0.1:${port}: connection refused (ECONNREFUSED)`);
  });
});
