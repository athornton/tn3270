import { describe, it, expect } from 'vitest';
import {
  nameKey, parseHostsFile, summarizeProblems, type HostsProblem,
} from '../src/hostsFile.js';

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
