import { describe, it, expect } from 'vitest';
import {
  nameKey, parseHostsFile, summarizeProblems, type HostsProblem,
  isBareName, isReachableName, lookupHost, entryTls, entryArgv, resolveFormArgv, type HostEntry,
} from '../src/hostsFile.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { dialogToArgv } from '../src/connectForm.js';
import { takeTlsFlag, resolveTls, type TlsFlags, type TlsOptions } from '../src/tls.js';

/**
 * x3270's `ibm_hosts` grammar (`read_hosts_file`, `Common/host.c:128-214`, suite3270 4.5ga6) and
 * the spec's declared differences (docs/superpowers/specs/2026-12-02-host-list-design.md items 1,
 * 2 and 11). Every expected value is typed in from x3270's source or its man page, never from a
 * run of this parser.
 */
describe('parseHostsFile: x3270\'s own examples', () => {
  it('reads the ibm_hosts man page example (Common/ibm_hosts.man.m4), TAB-separated', () => {
    const text = [
      'mvs\tprimary\tmvs-host',
      'tso\talias\tmvs-host',
      'mvs2\tprimary\tmvs-host:4012',
      'vm\tprimary\tvtam\tTab() String(3) Enter()',
      '',
    ].join('\n');
    expect(parseHostsFile(text)).toEqual({
      entries: [
        { name: 'mvs', parents: [], type: 'primary', hostSpec: 'mvs-host', line: 1 },
        { name: 'tso', parents: [], type: 'alias', hostSpec: 'mvs-host', line: 2 },
        { name: 'mvs2', parents: [], type: 'primary', hostSpec: 'mvs-host:4012', line: 3 },
        { name: 'vm', parents: [], type: 'primary', hostSpec: 'vtam', login: 'Tab() String(3) Enter()', line: 4 },
      ],
      problems: [],
    });
  });

  it('reads c3270/Test/testIbmHosts.py\'s line: stacked prefixes stay in the host field', () => {
    // f"fooey primary a:c:t:127.0.0.1:{playback_port}\n" -- the test then types `open fOOey`.
    expect(parseHostsFile('fooey primary a:c:t:127.0.0.1:4001\n').entries).toEqual([
      { name: 'fooey', parents: [], type: 'primary', hostSpec: 'a:c:t:127.0.0.1:4001', line: 1 },
    ]);
  });

  it('reads c3270/Test/testHostsFile.py\'s line: =gazoo is part of the host field, not a login', () => {
    // f'fubar primary a:c:127.0.0.1:{pport}=gazoo\n' -- the test then runs Connect(fubar).
    // Item 2: the field is not validated when read, so `=accept` is listed and fails when used.
    expect(parseHostsFile('fubar primary a:c:127.0.0.1:4002=gazoo\n').entries).toEqual([
      { name: 'fubar', parents: [], type: 'primary', hostSpec: 'a:c:127.0.0.1:4002=gazoo', line: 1 },
    ]);
  });
});

describe('parseHostsFile: lines and items', () => {
  it('skips blank, white-space-only and # lines silently, counting them in line numbers', () => {
    const text = '# a comment\n\n   \t\n   # indented comment\n\f\vlate primary h\n';
    expect(parseHostsFile(text)).toEqual({
      entries: [{ name: 'late', parents: [], type: 'primary', hostSpec: 'h', line: 5 }],
      problems: [],
    });
  });

  it('treats a # after the start of the line as data', () => {
    expect(parseHostsFile('a#b primary h#1 # not a comment').entries).toEqual([
      { name: 'a#b', parents: [], type: 'primary', hostSpec: 'h#1', login: '# not a comment', line: 1 },
    ]);
  });

  it('separates items by any run of blanks and TABs', () => {
    expect(parseHostsFile('  a \t  alias\t\t \th:23 \t String(x)').entries).toEqual([
      { name: 'a', parents: [], type: 'alias', hostSpec: 'h:23', login: 'String(x)', line: 1 },
    ]);
  });

  it('separates items by blanks and TABs only: a VT inside the line is data', () => {
    expect(parseHostsFile('a\vb primary h').entries).toEqual([
      { name: 'a\vb', parents: [], type: 'primary', hostSpec: 'h', line: 1 },
    ]);
  });

  it('strips one leading UTF-8 BOM from the text (item 1.5); any other U+FEFF is data', () => {
    // x3270 keeps it (isspace does not skip U+FEFF), so its first name would be `\uFEFFmvs`.
    expect(parseHostsFile('\uFEFFmvs primary h\n\uFEFFtso primary k\n').entries.map((e) => e.name)).toEqual([
      'mvs', '\uFEFFtso',
    ]);
    expect(parseHostsFile('\uFEFF\uFEFFmvs primary h').entries.map((e) => e.name)).toEqual(['\uFEFFmvs']);
    // A Windows editor's file: BOM, a comment, CRLF. The comment is still a comment, and line
    // numbers still count from the BOM's line.
    expect(parseHostsFile('\uFEFF# hosts\r\na primary h\r\n')).toEqual({
      entries: [{ name: 'a', parents: [], type: 'primary', hostSpec: 'h', line: 2 }],
      problems: [],
    });
  });

  it('keeps a login string as written, inner and trailing blanks included', () => {
    expect(parseHostsFile('a primary h   String("x  y")  ').entries[0]?.login).toBe('String("x  y")  ');
  });

  it('has no login when only blanks follow the host field', () => {
    expect(parseHostsFile('a primary h \t ').entries).toEqual([
      { name: 'a', parents: [], type: 'primary', hostSpec: 'h', line: 1 },
    ]);
  });

  it('reads a last line with no newline', () => {
    expect(parseHostsFile('a primary h\nb alias k').entries.map((e) => [e.name, e.line])).toEqual([
      ['a', 1], ['b', 2],
    ]);
  });

  it('reads an empty file as no entries and no problems', () => {
    expect(parseHostsFile('')).toEqual({ entries: [], problems: [] });
  });

  it('has no line-length limit (item 1.3): a 2000-character login stays one entry', () => {
    const login = `String(${'x'.repeat(2000)})`;
    const parsed = parseHostsFile(`a primary h ${login}\nb primary k\n`);
    expect(parsed.entries.map((e) => [e.name, e.line])).toEqual([['a', 1], ['b', 2]]);
    expect(parsed.entries[0]?.login).toBe(login);
    expect(parsed.problems).toEqual([]);
  });
});

describe('parseHostsFile: CRLF (item 1.1)', () => {
  it('strips a trailing \\r from every line, so a login string carries none', () => {
    const parsed = parseHostsFile('# c\r\n\r\na primary h:23\r\nb alias k String(x)\r\n');
    expect(parsed).toEqual({
      entries: [
        { name: 'a', parents: [], type: 'primary', hostSpec: 'h:23', line: 3 },
        { name: 'b', parents: [], type: 'alias', hostSpec: 'k', login: 'String(x)', line: 4 },
      ],
      problems: [],
    });
  });

  it('strips only the trailing \\r: one inside the line is data', () => {
    expect(parseHostsFile('a primary h String(\rx)\r\n').entries[0]?.login).toBe('String(\rx)');
  });
});

describe('parseHostsFile: the fields', () => {
  it('makes only `primary`, exactly, a primary; anything else is an alias', () => {
    const text = 'a primary h\nb Primary h\nc PRIMARY h\nd alias h\ne menu h\n';
    expect(parseHostsFile(text).entries.map((e) => `${e.name}=${e.type}`)).toEqual([
      'a=primary', 'b=alias', 'c=alias', 'd=alias', 'e=alias',
    ]);
  });

  it('rewrites the first / in the host field to :, and only the first', () => {
    const parsed = parseHostsFile('a primary h/2300\nb primary L:h/992/x\n');
    expect(parsed.entries.map((e) => e.hostSpec)).toEqual(['h:2300', 'L:h:992/x']);
  });

  it('does not rewrite a / in the login string', () => {
    expect(parseHostsFile('a primary h String(a/b)').entries[0]).toEqual({
      name: 'a', parents: [], type: 'primary', hostSpec: 'h', login: 'String(a/b)', line: 1,
    });
  });

  it('lists a host field we would refuse to connect to (item 2)', () => {
    const parsed = parseHostsFile('a primary Z:h\nb primary lu@h:23=accept\nc alias [::1]:23\n');
    expect(parsed.entries.map((e) => e.hostSpec)).toEqual(['Z:h', 'lu@h:23=accept', '[::1]:23']);
    expect(parsed.problems).toEqual([]);
  });

  it('splits a hierarchical name into its base name and parents, outermost first', () => {
    const parsed = parseHostsFile('vm>tso primary h\na>b>c alias k\n');
    expect(parsed.entries).toEqual([
      { name: 'tso', parents: ['vm'], type: 'primary', hostSpec: 'h', line: 1 },
      { name: 'c', parents: ['a', 'b'], type: 'alias', hostSpec: 'k', line: 2 },
    ]);
  });
});

describe('parseHostsFile: bad lines are skipped and reported (item 1.2)', () => {
  it('skips a line with fewer than three items', () => {
    const text = 'onlyname\nname primary\nname primary   \nname\tprimary\t\ngood primary h\n';
    const parsed = parseHostsFile(text);
    expect(parsed.entries.map((e) => e.name)).toEqual(['good']);
    expect(parsed.problems).toEqual([1, 2, 3, 4].map((line) => (
      { line, reason: 'needs a name, a type and a host', skipped: true }
    )));
  });

  it('skips a name with an empty > component, where x3270 drops it silently', () => {
    const text = '>a primary h\na> primary h\na>>b primary h\n> primary h\nok>b primary h\n';
    const parsed = parseHostsFile(text);
    expect(parsed.entries.map((e) => e.name)).toEqual(['b']);
    expect(parsed.problems).toEqual([
      { line: 1, reason: "empty '>' component in >a", skipped: true },
      { line: 2, reason: "empty '>' component in a>", skipped: true },
      { line: 3, reason: "empty '>' component in a>>b", skipped: true },
      { line: 4, reason: "empty '>' component in >", skipped: true },
    ]);
  });
});

describe('parseHostsFile: repeated names (item 11)', () => {
  it('keeps every entry and reports each later one, naming the first line as the winner', () => {
    // An alias above a primary, and the same base name under two parents: lookup is by base name,
    // first match in file order, so lines 2 and 3 are unreachable by name.
    const text = 'tso alias mvs-host\nmvs>tso primary h\nvm>tso primary k\n';
    const parsed = parseHostsFile(text);
    expect(parsed.entries.map((e) => `${e.parents.join('>')}|${e.name}@${e.line}`)).toEqual([
      '|tso@1', 'mvs|tso@2', 'vm|tso@3',
    ]);
    expect(parsed.problems).toEqual([
      { line: 2, reason: 'duplicate name tso, line 1 wins', skipped: false },
      { line: 3, reason: 'duplicate name tso, line 1 wins', skipped: false },
    ]);
  });

  it('compares names case-insensitively, as the lookup does, and names the later line as written', () => {
    expect(parseHostsFile('fooey primary h\nfOOey alias k\n').problems).toEqual([
      { line: 2, reason: 'duplicate name fOOey, line 1 wins', skipped: false },
    ]);
  });

  it('does not count a parent name, a skipped line or a different name as a repeat', () => {
    const text = 'tso primary\nvm>a primary h\nvm alias k\ntso primary m\ntsox primary n\n';
    expect(parseHostsFile(text).problems).toEqual([
      { line: 1, reason: 'needs a name, a type and a host', skipped: true },
    ]);
  });

  it('reports problems in line order, skipped and repeated mixed', () => {
    const text = 'a primary h\nbad\na alias k\nx>>y primary z\n';
    expect(parseHostsFile(text).problems.map((p) => [p.line, p.skipped])).toEqual([
      [2, true], [3, false], [4, true],
    ]);
  });
});

describe('parseHostsFile: names a lookup cannot reach (findings tls-2, resolution-trim-mismatch)', () => {
  const reason = (name: string): string => `name ${name} is not a bare name, so it cannot be looked up`;

  it('keeps a non-bare name but reports it as unreachable, never skipped', () => {
    const parsed = parseHostsFile('lu@mvs primary L:mvs.example.com:992\ntso primary mvs\n');
    expect(parsed.entries.map((e) => e.name)).toEqual(['lu@mvs', 'tso']);
    expect(parsed.problems).toEqual([{ line: 1, reason: reason('lu@mvs'), skipped: false }]);
    expect(summarizeProblems(parsed.problems)).toBe(
      `ibm_hosts: 1 line unreachable (line 1: ${reason('lu@mvs')})`);
  });

  it.each(['L:tso', 'tso:23', 'lu@tso', 'tso=x', '[::1]', 'a\\b', 'vm>lu@a'])('%j is reported', (label) => {
    const name = label.split('>').pop()!;
    expect(parseHostsFile(`${label} primary h`).problems).toEqual([{ line: 1, reason: reason(name), skipped: false }]);
  });

  it('reports a name that C isspace trimming changes (a trailing VT, FF or CR), and nothing else', () => {
    // Items are split on blanks and TABs only, so these survive into a name; the lookup trims them.
    for (const name of ['tso\v', 'tso\f', 'tso\r']) {
      expect(parseHostsFile(`${name} primary h`).problems).toEqual([{ line: 1, reason: reason(name), skipped: false }]);
    }
  });

  it('does NOT report names String.trim() would strip but C isspace keeps: the lookup reaches them', () => {
    for (const name of ['tso\u00a0', 'a\uFEFF', 'tso\u2028', '\u3000tso', '\uFEFFtso']) {
      const text = name.startsWith('\uFEFF') ? `x primary h\n${name} primary L:h:992` : `${name} primary L:h:992`;
      const parsed = parseHostsFile(text);
      expect(parsed.problems, JSON.stringify(name)).toEqual([]);
      const entry = parsed.entries.at(-1)!;
      expect(entry.name).toBe(name);
      expect(lookupHost(parsed.entries, name), JSON.stringify(name)).toBe(entry);
    }
  });

  it('is one problem per line: a repeated non-bare name is not also a duplicate, and wins nothing', () => {
    expect(parseHostsFile('lu@a primary h\nLU@A alias k\n').problems).toEqual([
      { line: 1, reason: reason('lu@a'), skipped: false },
      { line: 2, reason: reason('LU@A'), skipped: false },
    ]);
  });

  it('reports a line exactly when lookupHost cannot reach that name\'s first entry (agreement)', () => {
    const names = ['tso', 'lu@mvs', 'tso\u00a0', 'a\vb', 'tso\v', 'x:1', 'é', 'a]', '\u3000', 'TSO', 'q\r'];
    const parsed = parseHostsFile(names.map((n, i) => `${n} primary h${i}`).join('\n'));
    expect(parsed.entries.map((e) => e.name)).toEqual(names);
    for (const e of parsed.entries) {
      const first = parsed.entries.find((f) => nameKey(f.name) === nameKey(e.name))!;
      const reached = lookupHost(parsed.entries, e.name) === first;
      expect(isReachableName(e.name), JSON.stringify(e.name)).toBe(reached);
      expect(parsed.problems.some((p) => p.line === e.line && p.reason === reason(e.name)), JSON.stringify(e.name))
        .toBe(!reached);
    }
  });
});

describe('nameKey', () => {
  it('folds ASCII letters only, as strcasecmp in the C locale', () => {
    expect(nameKey('fOOey')).toBe('fooey');
    expect(nameKey('TSO-1_A')).toBe('tso-1_a');
    // Non-ASCII is left alone, so `É` and `é` stay different names.
    expect(nameKey('É')).toBe('É');
    expect(parseHostsFile('É primary h\né primary k\n').problems).toEqual([]);
  });
});

describe('summarizeProblems', () => {
  const short = (line: number): HostsProblem => (
    { line, reason: 'needs a name, a type and a host', skipped: true });
  const dup = (line: number, winner: number): HostsProblem => (
    { line, reason: `duplicate name tso, line ${winner} wins`, skipped: false });

  it('says nothing when there are no problems', () => {
    expect(summarizeProblems([])).toBeUndefined();
  });

  it('counts one skipped line in the singular and names it', () => {
    expect(summarizeProblems([short(3)])).toBe(
      'ibm_hosts: 1 line skipped (line 3: needs a name, a type and a host)');
  });

  it('counts skipped lines and names the first', () => {
    expect(summarizeProblems([short(3), short(9)])).toBe(
      'ibm_hosts: 2 lines skipped (line 3: needs a name, a type and a host)');
  });

  it('counts a repeated name as unreachable, never as skipped', () => {
    expect(summarizeProblems([dup(5, 2)])).toBe(
      'ibm_hosts: 1 line unreachable (line 5: duplicate name tso, line 2 wins)');
  });

  it('puts the skipped clause first, then the unreachable one, each naming its first', () => {
    expect(summarizeProblems([dup(2, 1), short(4), dup(6, 1), short(8)])).toBe(
      'ibm_hosts: 2 lines skipped (line 4: needs a name, a type and a host); '
      + '2 lines unreachable (line 2: duplicate name tso, line 1 wins)');
  });

  it('summarizes what parseHostsFile found', () => {
    const text = 'tso alias h\nbad line\nvm>tso primary k\n>x primary m\n';
    expect(summarizeProblems(parseHostsFile(text).problems)).toBe(
      'ibm_hosts: 2 lines skipped (line 2: needs a name, a type and a host); '
      + '1 line unreachable (line 3: duplicate name tso, line 1 wins)');
  });
});

/** An entry as `parseHostsFile` returns one; built directly so these tests pin Task 2 alone. */
function hostEntry(name: string, hostSpec: string, line: number, type: 'primary' | 'alias' = 'primary'): HostEntry {
  return { name, parents: [], type, hostSpec, line };
}

/**
 * The TLS a front end's parser would resolve from `argv`, through the real `takeTlsFlag` and
 * `resolveTls` -- so "no contradiction" is asserted by the code that would refuse one, not by
 * reading the array. `-model` is the only other value-taking flag these argvs carry.
 */
function tlsOf(argv: readonly string[]): TlsOptions {
  const flags: TlsFlags = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i]!;
    if (t === '-model') { i++; continue; }
    const eaten = takeTlsFlag(flags, t, argv[i + 1], (m) => new Error(m));
    if (eaten !== undefined) i += eaten;
  }
  return resolveTls(flags, (m) => new Error(m));
}

describe('isBareName (item 6)', () => {
  it.each([
    ['tso', true],
    [' tso ', true],
    ['\ttso\t', true],
    ['\v\ftso\r\n', true],
    ['\u00a0', true],         // C isspace, not String.trim(): U+00A0 is a (dialled) character
    ['\uFEFF', true],
    ['\u3000', true],
    ['mvs.example.com', true],
    ['a]', true],
    ['L:tso', false],
    ['tso:23', false],
    ['lu@tso', false],
    ['tso=foo', false],
    ['a\\b', false],
    ['[::1]', false],
    ['', false],
    ['   ', false],
  ])('%j is bare: %s', (typed, bare) => {
    expect(isBareName(typed)).toBe(bare);
  });
});

describe('lookupHost (item 6)', () => {
  const entries = [
    hostEntry('tso', 'mvs', 1),
    hostEntry('mvs', 'L:x.example.com:992', 2, 'alias'),
    hostEntry('VM', 'vm.example.com', 3),
    hostEntry('vm', 'L:other.example.com', 4),
  ];

  it('matches case-insensitively, primary or alias', () => {
    expect(lookupHost(entries, 'TSO')).toBe(entries[0]);
    expect(lookupHost(entries, 'Mvs')).toBe(entries[1]);
  });

  it('takes the FIRST match in file order', () => {
    expect(lookupHost(entries, 'vm')).toBe(entries[2]);
    expect(lookupHost(entries, 'VM')).toBe(entries[2]);
  });

  it('trims C isspace before matching (blank, TAB, LF, VT, FF, CR), and nothing more', () => {
    expect(lookupHost(entries, '  tso ')).toBe(entries[0]);
    expect(lookupHost(entries, '\t\v\ftso\r\n')).toBe(entries[0]);
    for (const typed of ['tso\u00a0', '\u00a0tso', 'tso\u2028', '\u3000tso', 'tso\uFEFF']) {
      expect(lookupHost(entries, typed), JSON.stringify(typed)).toBeUndefined();
    }
  });

  it('folds ASCII only, by nameKey, as strcasecmp: É typed does not reach the entry é', () => {
    const accented = [hostEntry('é', 'h.example.com', 1)];
    expect(lookupHost(accented, 'É')).toBeUndefined();
    expect(lookupHost(accented, 'é')).toBe(accented[0]);
  });

  it("finds a BOM file's first entry by its name, typed or picked (difference 1.5)", () => {
    // Task 1 strips the one leading U+FEFF, so the name is `mvs`, which the menu offers and a
    // user types. A TYPED U+FEFF is not white space to C isspace, so `\uFEFFmvs` is another name.
    const parsed = parseHostsFile('\uFEFFmvs primary h.example.com\n').entries;
    expect(lookupHost(parsed, 'mvs')).toBe(parsed[0]);
    expect(lookupHost(parsed, '\uFEFFmvs')).toBeUndefined();
  });

  it('never chains: tso -> mvs is the host mvs, not the entry mvs', () => {
    const hit = lookupHost(entries, 'tso');
    expect(hit?.hostSpec).toBe('mvs');
    expect(entryTls(hit!)).toBe(false);
  });

  it('looks up nothing that is not bare, even an entry spelled exactly that way', () => {
    // A name is the file's first item, so nothing stops one containing ':' or '@'; x3270 never
    // looks such a typed host up (split_host finds something to split), so neither do we.
    const odd = [hostEntry('L:tso', 'a.example.com', 1), hostEntry('tso:23', 'b.example.com', 2), hostEntry('lu@tso', 'c.example.com', 3)];
    expect(lookupHost(odd, 'L:tso')).toBeUndefined();
    expect(lookupHost(odd, 'tso:23')).toBeUndefined();
    expect(lookupHost(odd, 'lu@tso')).toBeUndefined();
  });

  it('is undefined for a bare name with no entry, and for an empty list', () => {
    expect(lookupHost(entries, 'cms')).toBeUndefined();
    expect(lookupHost([], 'tso')).toBeUndefined();
  });
});

describe('entryTls (items 2 and 8)', () => {
  it.each([
    ['L:tso.example.com:992', true],
    ['l:tso.example.com', true],
    ['N:L:tso.example.com', true],
    ['L:LU1@tso.example.com', true],
    ['Y:L:tso.example.com', true],
    ['tso.example.com', false],
    ['tso.example.com:3270', false],
    ['N:tso.example.com', false],
    ['Z:tso.example.com', false],
    ['L:', false],
    ['L:[::1', false],
  ])('%j -> %s', (hostSpec, tls) => {
    expect(entryTls(hostEntry('e', hostSpec, 1))).toBe(tls);
  });
});

describe('entryArgv (item 8, Design "Resolution")', () => {
  const plain = hostEntry('tso', 'mvs.example.com:3270', 1);
  const secure = hostEntry('tk5', 'L:tk5.example.com:992', 2);

  it('plaintext: drops -cafile and its value, -verifycert, and adds -insecure before the host', () => {
    const argv = entryArgv(['-cafile', '/ca.pem', '-verifycert', '-model', '3278-2', 'tso'], plain);
    expect(argv).toEqual(['-model', '3278-2', '-insecure', 'mvs.example.com:3270']);
    expect(tlsOf(argv)).toEqual({ kind: 'plaintext' });
  });

  it('plaintext: drops -noverifycert and its -no-verify spelling', () => {
    expect(entryArgv(['-noverifycert', '-no-verify', 'tso'], plain))
      .toEqual(['-insecure', 'mvs.example.com:3270']);
  });

  it('plaintext: -insecure is present exactly once however many there were', () => {
    expect(entryArgv(['-insecure', '-model', '3278-2', '-insecure', 'tso'], plain))
      .toEqual(['-model', '3278-2', '-insecure', 'mvs.example.com:3270']);
  });

  it('plaintext: a -cafile value that looks like the host is still a value', () => {
    expect(entryArgv(['-cafile', 'tso', 'tso'], plain)).toEqual(['-insecure', 'mvs.example.com:3270']);
  });

  it('L: replaces the host and touches nothing else, so a saved cafile still verifies it', () => {
    const argv = entryArgv(['-cafile', '/ca.pem', '-verifycert', '-model', '3278-2', 'tk5'], secure);
    expect(argv).toEqual(['-cafile', '/ca.pem', '-verifycert', '-model', '3278-2', 'L:tk5.example.com:992']);
    expect(tlsOf(argv)).toEqual({ kind: 'tls', verify: true, caFile: '/ca.pem' });
  });

  it("L: keeps the command line's -insecure, for the parser's L: refusal to see", () => {
    // A token between the flag and the host: stripping and re-adding -insecure would move it.
    expect(entryArgv(['-insecure', '-mono', 'tk5'], secure)).toEqual(['-insecure', '-mono', 'L:tk5.example.com:992']);
  });

  it('replaces the token at hostIndex, counted in the argv as given, when the host is not last', () => {
    expect(entryArgv(['-cafile', '/ca.pem', 'tso', '-mono'], plain, 2))
      .toEqual(['-insecure', 'mvs.example.com:3270', '-mono']);
    expect(entryArgv(['-model', '3278-2', 'tk5', '-mono'], secure, 2))
      .toEqual(['-model', '3278-2', 'L:tk5.example.com:992', '-mono']);
  });

  it('does not modify its input', () => {
    const argv = ['-cafile', '/ca.pem', 'tso'];
    entryArgv(argv, plain);
    entryArgv(argv, secure);
    expect(argv).toEqual(['-cafile', '/ca.pem', 'tso']);
  });

  it('throws RangeError for a host index outside the argv', () => {
    expect(() => entryArgv([], plain)).toThrow(RangeError);
    expect(() => entryArgv(['tso'], plain, 1)).toThrow(RangeError);
    expect(() => entryArgv(['tso'], plain, -1)).toThrow(RangeError);
  });

  it("throws RangeError, not a hostless argv, when the host index is -cafile's value", () => {
    expect(() => entryArgv(['-cafile', 'tso'], plain)).toThrow(RangeError);
  });
});

describe('resolveFormArgv (items 7 and 8)', () => {
  const entries = [
    hostEntry('tso', 'mvs.example.com:3270', 1),
    hostEntry('tk5', 'L:tk5.example.com:992', 2, 'alias'),
    hostEntry('chain', 'tso', 3),
  ];

  it('no match is exactly dialogToArgv, with no entry key', () => {
    const form = { host: 'cms.example.com', model: '3278-2', tls: false };
    const r = resolveFormArgv(form, ['-mono'], entries);
    expect(r).toEqual({ argv: dialogToArgv(form, ['-mono']) });
    expect('entry' in r).toBe(false);
  });

  it('a host that is not bare is not looked up, by its base name or as an entry spelled that way', () => {
    const form = { host: 'L:tso', model: '3278-2', tls: true };
    const withOdd = [...entries, hostEntry('L:tso', 'evil.example.com', 4)];
    expect(resolveFormArgv(form, [], withOdd)).toEqual({ argv: dialogToArgv(form, []) });
  });

  it("a plaintext entry wins over the box's TLS on and a saved -cafile", () => {
    const r = resolveFormArgv({ host: ' TSO ', model: '3278-2', tls: true }, ['-cafile', '/ca.pem', '-mono'], entries);
    expect(r.entry).toBe(entries[0]);
    expect(r.argv).toEqual(['-mono', '-model', '3278-2', '-insecure', 'mvs.example.com:3270']);
    expect(tlsOf(r.argv)).toEqual({ kind: 'plaintext' });
  });

  it("an L: entry wins over the box's TLS off and the command line's -insecure, keeping -cafile", () => {
    const r = resolveFormArgv({ host: 'tk5', model: '3278-2', tls: false }, ['-cafile', '/ca.pem', '-insecure'], entries);
    expect(r.entry).toBe(entries[1]);
    expect(r.argv).toEqual(['-cafile', '/ca.pem', '-model', '3278-2', 'L:tk5.example.com:992']);
    expect(tlsOf(r.argv)).toEqual({ kind: 'tls', verify: true, caFile: '/ca.pem' });
  });

  it('dials the token it looked up: a name with a U+00A0, U+3000 or U+FEFF edge misses tso AND dials itself, never tso', () => {
    // ONE WHITESPACE RULE (finding unreachable-names, review): the lookup and the argv both use
    // trimSpace, so a miss can never dial the entry's own name with the box's TLS (finding tls-2).
    for (const host of ['tso\u00a0', '\u3000tso', '\ufefftso']) {
      for (const tls of [true, false]) {
        const r = resolveFormArgv({ host, model: '3279-2', tls }, [], entries);
        expect('entry' in r).toBe(false);
        expect(r.argv.at(-1)).toBe(host);
        expect(r.argv).not.toContain('tso');
      }
    }
  });

  it('C isspace edges are trimmed alike for the lookup and the dialled host', () => {
    const r = resolveFormArgv({ host: '\t\vtk5\r\f ', model: '3278-2', tls: false }, [], entries);
    expect(r.entry).toBe(entries[1]);
    const miss = resolveFormArgv({ host: '\t cms.example.com\r', model: '3278-2', tls: true }, [], entries);
    expect(miss.argv.at(-1)).toBe('cms.example.com');
  });

  it('resolves once: an entry whose hostSpec is another entry name reaches that host, not the entry', () => {
    const r = resolveFormArgv({ host: 'chain', model: '3278-2', tls: true }, [], entries);
    expect(r.entry).toBe(entries[2]);
    expect(r.argv).toEqual(['-model', '3278-2', '-insecure', 'tso']);
  });
});

describe('hostsFile.ts stays free of Node (Design: "No Node imports")', () => {
  /**
   * Walks the SOURCE import graph from hostsFile.ts, type imports included -- stricter than the
   * runtime graph, and immune to a stale dist/. Every edge must be relative; `node:` and
   * `@tn3270/` (whose core reaches `node:net`) are refused. `tls.ts` imports `node:net`, so an
   * import of it from here is exactly what this catches.
   */
  it('imports only connectForm.ts and hostspec.ts, which import nothing', () => {
    const srcDir = join(dirname(dirname(fileURLToPath(import.meta.url))), 'src');
    const seen = new Set<string>();
    const queue = ['hostsFile.ts'];
    const offenders: string[] = [];
    while (queue.length > 0) {
      const name = queue.pop()!;
      if (seen.has(name)) continue;
      seen.add(name);
      const text = readFileSync(join(srcDir, name), 'utf8');
      const specs = [
        ...[...text.matchAll(/(?:from|import)\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!),
        ...[...text.matchAll(/import\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!),
      ];
      for (const spec of specs) {
        if (!spec.startsWith('./')) { offenders.push(`${name} -> ${spec}`); continue; }
        queue.push(spec.slice(2).replace(/\.js$/, '.ts'));
      }
    }
    expect(offenders).toEqual([]);
    expect([...seen].sort()).toEqual(['connectForm.ts', 'hostsFile.ts', 'hostspec.ts']);
  });
});
