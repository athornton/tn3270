import { describe, it, expect } from 'vitest';
import { answerInfoFlag } from '@tn3270/frontend';
import { buildSession, parseWebArgs, UsageError, USAGE } from '../src/args.js';

/**
 * The gateway's own flags. The HOST-side flags (-insecure, -cafile, -model, -scheme) are
 * `frontend`'s and are parsed by its helpers; these are the ones that exist only because this
 * front end faces a network.
 *
 * THE TWO TLS DIRECTIONS MUST NOT BLUR. `--tls-cert`/`--tls-key` are how the BROWSER verifies US.
 * `-insecure` and friends are how WE verify the MAINFRAME. A test that confuses them would license
 * a flag that silently downgrades one of the two.
 */
describe('parseWebArgs', () => {
  it('requires a host', () => {
    expect(() => parseWebArgs([])).toThrow(UsageError);
  });

  it('takes host and port from the positional argument', () => {
    const a = parseWebArgs(['127.0.0.1:3270']);
    expect(a.host).toBe('127.0.0.1');
    expect(a.port).toBe(3270);
  });

  it('defaults the listen address to loopback, because exposing it must be deliberate', () => {
    expect(parseWebArgs(['vm:3270']).bind).toBe('127.0.0.1');
    expect(parseWebArgs(['--bind', '0.0.0.0', 'vm:3270']).bind).toBe('0.0.0.0');
  });

  it('defaults the listen port to 8270 and accepts --listen', () => {
    expect(parseWebArgs(['vm:3270']).listen).toBe(8270);
    expect(parseWebArgs(['--listen', '9999', 'vm:3270']).listen).toBe(9999);
  });

  // 0 is not a typo here: it means "let the OS pick an ephemeral port", which is what the
  // integration and TLS harnesses (later tasks) rely on to avoid colliding on a fixed port.
  // Do not "tighten" this back to positiveInt.
  it('accepts --listen 0 for an ephemeral port, which the integration harnesses rely on', () => {
    expect(parseWebArgs(['--listen', '0', 'vm:3270']).listen).toBe(0);
  });

  it('leaves auth OFF by default, paired with the loopback bind', () => {
    // The user's call, 2026-09-16, reversing the earlier default. The two are a PAIR: nothing off
    // this machine can reach the port out of the box, so a token would be friction against your own
    // emulator. Both halves are asserted here, because the safety of one depends on the other and a
    // future change to `bind` must fail this test rather than quietly widen the exposure.
    const a = parseWebArgs(['vm:3270']);
    expect(a.auth).toBe(false);
    expect(a.bind).toBe('127.0.0.1');
  });

  it('still generates a token, so --auth on needs no second flag', () => {
    // Generated regardless of `auth`, which keeps `--auth on` a one-flag change and means the token
    // is never an empty string that some comparison might treat as absent.
    expect(parseWebArgs(['vm:3270']).token).toMatch(/^[0-9a-f]{32}$/);
    expect(parseWebArgs(['--auth', 'on', 'vm:3270']).token).toMatch(/^[0-9a-f]{32}$/);
  });

  it('accepts an explicit token, and --auth on or off', () => {
    expect(parseWebArgs(['--token', 'sekrit', 'vm:3270']).token).toBe('sekrit');
    expect(parseWebArgs(['--auth', 'off', 'vm:3270']).auth).toBe(false);
    expect(parseWebArgs(['--auth', 'on', 'vm:3270']).auth).toBe(true);
  });

  it('refuses --tls-cert without --tls-key rather than downgrading silently', () => {
    expect(() => parseWebArgs(['--tls-cert', '/tmp/c.pem', 'vm:3270'])).toThrow(/--tls-key/);
    expect(() => parseWebArgs(['--tls-key', '/tmp/k.pem', 'vm:3270'])).toThrow(/--tls-cert/);
    const a = parseWebArgs(['--tls-cert', '/tmp/c.pem', '--tls-key', '/tmp/k.pem', 'vm:3270']);
    expect(a.tls).toEqual({ cert: '/tmp/c.pem', key: '/tmp/k.pem' });
  });

  it('defaults grace to 60s and the session cap to 16', () => {
    const a = parseWebArgs(['vm:3270']);
    expect(a.graceMs).toBe(60_000);
    expect(a.maxSessions).toBe(16);
  });

  it('takes a replay trace, which is the hostless test seam', () => {
    expect(parseWebArgs(['--replay', '/tmp/t.trace', 'vm:3270']).replay).toBe('/tmp/t.trace');
  });

  /**
   * `--allow-origin` is REPEATABLE, and it exists because nginx's default
   * `proxy_set_header Host $proxy_host` (and Apache's default `ProxyPreserveHost Off`) rewrites Host
   * to the upstream address, which no browser's Origin can match. Without this the Origin check
   * refuses every legitimate browser behind such a proxy. Do not "simplify" it to a single value.
   */
  it('defaults --allow-origin to an empty list and COLLECTS repeats', () => {
    expect(parseWebArgs(['vm:3270']).allowOrigins).toEqual([]);
    expect(parseWebArgs(['--allow-origin', 'https://gw.example', 'vm:3270']).allowOrigins)
      .toEqual(['https://gw.example']);
    const a = parseWebArgs([
      '--allow-origin', 'https://gw.example', '--allow-origin', 'https://alt.example', 'vm:3270',
    ]);
    expect(a.allowOrigins).toEqual(['https://gw.example', 'https://alt.example']);
    // The arithmetic check, as with the TLS flags: the host must survive two value-taking flags.
    expect(a.host).toBe('vm');
    expect(a.port).toBe(3270);
  });

  it('refuses --allow-origin with no value instead of eating the host', () => {
    expect(() => parseWebArgs(['vm:3270', '--allow-origin'])).toThrow(/--allow-origin/);
  });

  it('stores the value verbatim -- no normalizing, so no accidental wildcard support', () => {
    // handshake.ts compares these as exact strings. Parsing must not helpfully strip a trailing
    // slash or lowercase a scheme, or the flag would start matching more than the operator wrote.
    expect(parseWebArgs(['--allow-origin', 'https://*.example', 'vm:3270']).allowOrigins)
      .toEqual(['https://*.example']);
  });

  it('refuses an unknown flag rather than ignoring it', () => {
    expect(() => parseWebArgs(['--wat', 'vm:3270'])).toThrow(UsageError);
  });

  /**
   * The host-side TLS flags (frontend's `takeTlsFlag`) are the one piece of logic in this file
   * most likely to carry an off-by-one in how many argv slots it consumes. These three tests
   * are not really about `-insecure`/`-cafile`/`-model` themselves -- they are about the
   * ARITHMETIC: that the host positional argument is still parsed correctly afterwards, which
   * only happens if `i += eaten` advances past exactly the right number of slots.
   */
  it('parses -insecure (the zero-extra-slot case) without disturbing the host', () => {
    const a = parseWebArgs(['-insecure', 'vm:3270']);
    expect(a.host).toBe('vm');
    expect(a.port).toBe(3270);
  });

  it('parses -cafile FILE (the one-extra-slot case) without disturbing the host', () => {
    const a = parseWebArgs(['-cafile', '/tmp/ca.pem', 'vm:3270']);
    expect(a.host).toBe('vm');
    expect(a.port).toBe(3270);
    expect(a.hostTls.caFile).toBe('/tmp/ca.pem');
  });

  it('parses -model VALUE without disturbing the host', () => {
    const a = parseWebArgs(['-model', '3278-4-E', 'vm:3270']);
    expect(a.model).toBe('3278-4-E');
    expect(a.host).toBe('vm');
    expect(a.port).toBe(3270);
  });

  it('-bind-image off clears the option', () => {
    expect(parseWebArgs(['-bind-image', 'off', 'vm:3270']).bindImage).toBe(false);
  });

  it('-bind-image defaults to on', () => {
    expect(parseWebArgs(['vm:3270']).bindImage).not.toBe(false);
  });

  it('-bind-image rejects a value that is not on or off', () => {
    expect(() => parseWebArgs(['-bind-image', 'yes', 'vm:3270'])).toThrow(UsageError);
  });

  it('-bind-image without a value is a usage error', () => {
    expect(() => parseWebArgs(['-bind-image'])).toThrow(UsageError);
  });

  it('-bind-limit off lets an out-of-range BIND geometry through', () => {
    expect(parseWebArgs(['-bind-limit', 'off', 'vm:3270']).bindLimit).toBe(false);
  });

  it('-bind-limit defaults to on', () => {
    expect(parseWebArgs(['vm:3270']).bindLimit).not.toBe(false);
  });

  it('-devname sets the device name template', () => {
    expect(parseWebArgs(['-devname', 'foo===', 'vm:3270']).devname).toBe('foo===');
  });

  it('has no device name by default', () => {
    expect(parseWebArgs(['vm:3270']).devname).toBeUndefined();
  });

  it('-devname without a value is a usage error', () => {
    expect(() => parseWebArgs(['-devname'])).toThrow(UsageError);
  });

  describe('the parts of a host argument this gateway cannot honor', () => {
    /**
     * MEASURED BEFORE THE FIX: `LUA,LUB@127.0.0.1:3270` started the gateway and served happily,
     * having SILENTLY DROPPED the LU selection. `resolveHostSpec` parses the whole
     * `[prefix:][LU,LU@]host[:port]` shape and this parser used only `host` and `port` from it.
     *
     * That is the same defect stage 2b's Task 12 fixed for the CLI and TUI, reintroduced here, and
     * it breaks the project's own rule: something that changes what goes on the wire but is not
     * implemented is refused BY NAME rather than ignored.
     */
    it('refuses an LU list rather than ignoring it', () => {
      expect(() => parseWebArgs(['LUA,LUB@vm:3270'])).toThrow(/LU list is not supported/);
      expect(() => parseWebArgs(['LUA@vm:3270'])).toThrow(/LU list is not supported/);
    });

    it('refuses the N: prefix rather than ignoring it', () => {
      // `N:` turns TN3270E OFF for a host, so ignoring it would negotiate something the operator
      // explicitly declined.
      expect(() => parseWebArgs(['N:vm:3270'])).toThrow(/N: host prefix is not supported/);
    });

    it('ACCEPTS L: on its own, because TLS to the host is already the default', () => {
      // Not everything unhandled is refused: `L:` asks for what would happen anyway, so refusing it
      // would be noise. The pair below is the case that actually contradicts itself.
      const a = parseWebArgs(['L:vm:3270']);
      expect(a.host).toBe('vm');
      expect(a.port).toBe(3270);
    });

    it('refuses L: together with -insecure, which is a silent downgrade', () => {
      // Obeying one means disobeying the other, and connecting in the clear to a host the operator
      // marked as TLS is the one outcome worth an error -- the same reasoning as `runner.ts`.
      expect(() => parseWebArgs(['-insecure', 'L:vm:3270'])).toThrow(/silent downgrade/);
    });

    it('still refuses an unimplemented prefix by name, through resolveHostSpec', () => {
      // Unchanged behavior, asserted so this file's new checks cannot be read as the only ones.
      expect(() => parseWebArgs(['C:vm:3270'])).toThrow(/C:/);
    });
  });
});

describe('-visualbell', () => {
  it('sets visualBell', () => {
    expect(parseWebArgs(['-visualbell', 'vm:3270']).visualBell).toBe(true);
  });

  it('is absent by default', () => {
    expect(parseWebArgs(['vm:3270']).visualBell).toBeUndefined();
  });
});

describe('-cc', () => {
  it('keeps a well-formed class table as given, and is absent by default', () => {
    expect(parseWebArgs(['-cc', '33-47:48', 'vm:3270']).charClass).toBe('33-47:48');
    expect(parseWebArgs(['vm:3270']).charClass).toBeUndefined();
  });

  it('refuses a malformed one at startup as a UsageError naming -cc, with no trimming', () => {
    for (const bad of ['33-47', ' 33:48', '300:1']) {
      expect(() => parseWebArgs(['-cc', bad, 'vm:3270'])).toThrow(UsageError);
      expect(() => parseWebArgs(['-cc', bad, 'vm:3270'])).toThrow(/^-cc: cannot parse/);
    }
    expect(() => parseWebArgs(['vm:3270', '-cc'])).toThrow(/-cc needs a value/);
  });
});

describe('-oversize', () => {
  it('parses each form, and is absent by default', () => {
    expect(parseWebArgs(['-oversize', '160x62', 'vm:3270']).oversize)
      .toEqual({ kind: 'fixed', rows: 62, cols: 160 });
    expect(parseWebArgs(['-oversize', 'auto', 'vm:3270']).oversize).toEqual({ kind: 'auto' });
    expect(parseWebArgs(['-oversize', 'none', 'vm:3270']).oversize).toEqual({ kind: 'none' });
    expect(parseWebArgs(['vm:3270']).oversize).toBeUndefined();
  });

  it('refuses at parse time what a connect would refuse, as a UsageError', () => {
    expect(() => parseWebArgs(['-model', '3278-2', '-oversize', 'auto', 'vm:3270'])).toThrow(UsageError);
    expect(() => parseWebArgs(['-model', '3278-2', '-oversize', 'auto', 'vm:3270']))
      .toThrow(/use -model 3278-2-E/);
    expect(() => parseWebArgs(['-model', '3278-4-E', '-oversize', '80x30', 'vm:3270']))
      .toThrow(/use at least 80x43/);
    expect(() => parseWebArgs(['-oversize', '200x200', 'vm:3270'])).toThrow(/at most 16383 cells/);
    expect(() => parseWebArgs(['-oversize', 'big', 'vm:3270'])).toThrow(UsageError);
    expect(() => parseWebArgs(['-oversize'])).toThrow(/-oversize needs a value/);
  });

  it('reports an unknown model with -oversize as a UsageError, so run() prints the message alone', () => {
    // `resolveGeometry` throws TerminalTypeError for the model before any oversize rule; unmapped,
    // `run()` would print `TerminalTypeError: ...` instead of the message, exit 2.
    expect(() => parseWebArgs(['-model', 'bogus', '-oversize', 'auto', 'vm:3270'])).toThrow(UsageError);
    expect(() => parseWebArgs(['-model', 'bogus', '-oversize', 'auto', 'vm:3270']))
      .toThrow(/unknown model "bogus"/);
  });

  it('ACCEPTS auto, because the gateway has a window to measure: the browser\'s', () => {
    expect(() => parseWebArgs(['-model', '3278-4-E', '-oversize', 'auto', 'vm:3270'])).not.toThrow();
  });
});

describe('-codepage', () => {
  it('-codepage cp037 selects cp037', () => {
    expect(parseWebArgs(['-codepage', 'cp037', '127.0.0.1:3270']).codePage?.name).toBe('cp037');
  });
  it('-charset is an alias, and takes x3270\'s aliases', () => {
    expect(parseWebArgs(['-charset', 'oldibm', '127.0.0.1:3270']).codePage?.name).toBe('bracket');
  });
  it('absent leaves it undefined, for core\'s default', () => {
    expect(parseWebArgs(['127.0.0.1:3270']).codePage).toBeUndefined();
  });
  it('an unknown name is a usage error, remedy first', () => {
    expect(() => parseWebArgs(['-codepage', 'cp9999', '127.0.0.1:3270'])).toThrow(UsageError);
    expect(() => parseWebArgs(['-codepage', 'cp9999', '127.0.0.1:3270'])).toThrow("-codepage: use -codepage help to list code pages (got 'cp9999')");
  });
  it('a missing value is a usage error', () => {
    expect(() => parseWebArgs(['-codepage'])).toThrow(UsageError);
  });
  it('reaches the gateway\'s sessions', () => {
    const a = parseWebArgs(['-codepage', 'cp037', '127.0.0.1:3270']);
    const { session } = buildSession(a, { kind: 'plain' } as never, { width: 8, height: 16 }, undefined);
    expect(session.screen.snapshot().codePage).toBe('cp037');
  });
  it('-sbcscgcsgid overrides the page\'s CGCSGID, before or after -codepage', () => {
    for (const argv of [
      ['-sbcscgcsgid', '0x02b70474', '-codepage', 'cp037', '127.0.0.1:3270'],
      ['-codepage', 'cp037', '-sbcscgcsgid', '0x02b70474', '127.0.0.1:3270'],
    ]) {
      const a = parseWebArgs(argv);
      expect([a.codePage?.name, a.codePage?.cgcsgid]).toEqual(['cp037', 0x02b70474]);
    }
    expect(parseWebArgs(['-sbcscgcsgid', '1140', '127.0.0.1:3270']).codePage?.name).toBe('bracket');
    expect(() => parseWebArgs(['-sbcscgcsgid', 'x', '127.0.0.1:3270'])).toThrow(/-sbcscgcsgid takes/);
  });
});

describe('-efont', () => {
  it('-efont 3270gt16 selects 3270gt16', () => {
    expect(parseWebArgs(['-efont', '3270gt16', '127.0.0.1:3270']).efont).toBe('3270gt16');
  });
  it('takes every one of the seven names', () => {
    for (const name of ['3270', '3270gt8', '3270-12', '3270gt16', '3270-20', '3270gt24', '3270gt32']) {
      expect(parseWebArgs(['-efont', name, '127.0.0.1:3270']).efont).toBe(name);
    }
  });
  it('absent leaves it undefined, so the gateway reads the default font', () => {
    expect(parseWebArgs(['127.0.0.1:3270']).efont).toBeUndefined();
    expect('efont' in parseWebArgs(['127.0.0.1:3270'])).toBe(false);
  });
  it('an unknown name is a usage error naming the seven', () => {
    const argv = ['-efont', '3270gt99', '127.0.0.1:3270'];
    expect(() => parseWebArgs(argv)).toThrow(UsageError);
    expect(() => parseWebArgs(argv)).toThrow(
      '-efont takes one of 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32, not "3270gt99"');
  });
  it('a case-changed name is refused, not folded', () => {
    expect(() => parseWebArgs(['-efont', '3270GT16', '127.0.0.1:3270'])).toThrow(UsageError);
  });
  it('a missing value is a usage error naming the seven', () => {
    expect(() => parseWebArgs(['-efont'])).toThrow(UsageError);
    expect(() => parseWebArgs(['-efont'])).toThrow(
      '-efont needs a value: 3270, 3270gt8, 3270-12, 3270gt16, 3270-20, 3270gt24, 3270gt32');
  });
  it('--help lists it', () => {
    const out: string[] = [];
    expect(answerInfoFlag(['--help'], 'web', USAGE, (s) => { out.push(s); })).toBe(0);
    expect(out.join('')).toContain('[-efont NAME]');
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

describe('-mono', () => {
  it('makes every gateway session mono', () => {
    const { session } = buildSession(parseWebArgs(['-mono', '127.0.0.1:3270']), { kind: 'plain' } as never, { width: 8, height: 16 }, undefined);
    expect(session.colorMode()).toBe(false);
  });
});

describe('-nooverlaypaste and -marginedpaste', () => {
  it('sets each for every gateway session, absent by default', () => {
    const a = parseWebArgs(['-nooverlaypaste', '-marginedpaste', '127.0.0.1:3270']);
    expect([a.noOverlayPaste, a.marginedPaste]).toEqual([true, true]);
    const b = parseWebArgs(['127.0.0.1:3270']);
    expect([b.noOverlayPaste, b.marginedPaste]).toEqual([undefined, undefined]);
  });
  it('the usage line names both', () => {
    expect(USAGE).toContain('[-nooverlaypaste]');
    expect(USAGE).toContain('[-marginedpaste]');
  });
});

describe('-selecturl', () => {
  it('sets it for every gateway session, absent by default', () => {
    const a = parseWebArgs(['-selecturl', '127.0.0.1:3270']);
    expect(a.selectUrl).toBe(true);
    const b = parseWebArgs(['127.0.0.1:3270']);
    expect(b.selectUrl).toBeUndefined();
  });
  it('the usage line names it', () => {
    expect(USAGE).toContain('[-selecturl]');
  });
});

describe('-highlightbold and -cursorcolor', () => {
  it('sets each for every gateway session, absent by default', () => {
    const a = parseWebArgs(['-highlightbold', '-cursorcolor', '127.0.0.1:3270']);
    expect([a.highlightBold, a.cursorColor]).toEqual([true, true]);
    const b = parseWebArgs(['127.0.0.1:3270']);
    expect([b.highlightBold, b.cursorColor]).toEqual([undefined, undefined]);
  });
});
