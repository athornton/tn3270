import { describe, it, expect } from 'vitest';
import {
  bootHint, bootHostState, bootIsBareName, bootMatch, bootNameKey, bootSuggestions, bootUseSelect,
  type BootHost, type BootInit,
} from '../src/connectBoot.js';
import { entryTls, isBareName, lookupHost, nameKey, parseHostsFile } from '../../frontend/src/hostsFile.js';

/**
 * The Connect page's own decisions (spec 2026-12-02-host-list-design items 6, 13, 14): its copy of
 * the host-list match against frontend's, and what it derives from `DialogInit` -- the suggestions,
 * the select mode, the hint and the TLS box.
 *
 * `connectBoot.ts` imports nothing (connect.html has no import map), so it REPEATS `nameKey`,
 * `isBareName` and `lookupHost`. Two copies drift, so every case below is asserted against BOTH
 * copies AND a literal answer: a shared bug in the two copies fails on the literal, and drift fails
 * on whichever copy moved. The page only labels with this copy (the hint and the TLS box); main
 * resolves the submit itself, so drift would mislabel the dialog rather than connect somewhere else.
 *
 * The page's DOM half boots only where there is a `document`, which is why this file can import it
 * under vitest's node environment.
 */
const FILE = [
  '# a comment line, skipped',
  'tso primary mvs',
  'mvs alias L:mvs.example.com:992',
  'vm>VM1 primary L:vm.example.com:2023',
  'Mixed primary 10.0.0.1:23',
  'TSO alias other.example.com:23',
  'tk5 alias tk5.example.com/3270',
  'é alias e.example.com:23',
].join('\n');
const { entries } = parseHostsFile(FILE);
/** What main hands the page as `DialogInit.hosts` (Task 7's `dialogLists`): every entry, in file order. */
const hosts: readonly BootHost[] = entries.map((e) => ({
  name: e.name, hostSpec: e.hostSpec, tls: entryTls(e), primary: e.type === 'primary',
}));

describe('the fixture', () => {
  it('is the seven entries the cases assume', () => {
    expect(hosts).toEqual([
      { name: 'tso', hostSpec: 'mvs', tls: false, primary: true },
      { name: 'mvs', hostSpec: 'L:mvs.example.com:992', tls: true, primary: false },
      { name: 'VM1', hostSpec: 'L:vm.example.com:2023', tls: true, primary: true },
      { name: 'Mixed', hostSpec: '10.0.0.1:23', tls: false, primary: true },
      { name: 'TSO', hostSpec: 'other.example.com:23', tls: false, primary: false },
      { name: 'tk5', hostSpec: 'tk5.example.com:3270', tls: false, primary: false },
      { name: 'é', hostSpec: 'e.example.com:23', tls: false, primary: false },
    ]);
  });
});

describe('the boot copy of nameKey', () => {
  it('folds ASCII A-Z only, as strcasecmp on UTF-8 bytes -- in both copies', () => {
    const table: readonly (readonly [string, string])[] = [
      ['fOOey', 'fooey'],
      ['TSO-1_A', 'tso-1_a'],
      ['É', 'É'],           // toLowerCase() would give 'é'
      ['\u212A', '\u212A'], // KELVIN SIGN: toLowerCase() would give 'k'
      ['İ', 'İ'],
    ];
    for (const [name, key] of table) {
      expect(bootNameKey(name)).toBe(key);
      expect(nameKey(name)).toBe(key);
    }
  });
});

/** [typed, bare?, index of the entry it matches or -1] -- item 6's rules, read from the spec. */
const CASES: readonly (readonly [string, boolean, number])[] = [
  ['tso', true, 0],
  [' tso ', true, 0],          // trimmed
  ['\ttso\t', true, 0],        // C isspace, not x3270's ' '-only trim (critic C1)
  ['\v\ftso\r\n', true, 0],    // all six C isspace characters go
  ['\uFEFFtso', true, -1],     // NOT String.trim(): a typed U+FEFF is part of the name
  ['tso\u00a0', true, -1],     // nor U+00A0, U+2028 or U+3000
  ['\u2028tso', true, -1],
  ['\u3000tso', true, -1],
  ['\u00a0', true, -1],
  ['TSO', true, 0],            // case-insensitive, FIRST match: not line 6's alias TSO
  ['mvs', true, 1],            // an alias matches too
  ['vm1', true, 2],            // the base name, not the path
  ['VM1', true, 2],
  ['vm>VM1', true, -1],        // '>' does not stop a name being bare; no entry is named that
  ['mixed', true, 3],
  ['tk5', true, 5],
  ['é', true, 6],
  ['É', true, -1],             // nameKey folds ASCII only: a toLowerCase() copy would match 6
  ['nosuch', true, -1],
  ['a]', true, -1],            // only '[' is refused, as x3270's bracket split
  ['L:tso', false, -1],
  ['tso:23', false, -1],
  ['lu@tso', false, -1],
  ['tso=foo', false, -1],
  ['a\\b', false, -1],
  ['[::1]', false, -1],
  ['', false, -1],
  ['   ', false, -1],
];

describe('the boot copy of isBareName and lookupHost', () => {
  it.each(CASES)('%j: bare %s, entry %i, in both copies', (typed, bare, index) => {
    expect(bootIsBareName(typed)).toBe(bare);
    expect(isBareName(typed)).toBe(bare);
    const got = bootMatch(hosts, typed);
    expect(got === undefined ? -1 : hosts.indexOf(got)).toBe(index);
    const want = lookupHost(entries, typed);
    expect(want === undefined ? -1 : entries.indexOf(want)).toBe(index);
  });

  it('never chains: tso reaches the host mvs, not the entry mvs', () => {
    expect(bootMatch(hosts, 'tso')?.hostSpec).toBe('mvs');
    expect(bootMatch(hosts, 'tso')?.tls).toBe(false);
  });
});

describe('both copies trim the same white space (finding resolution-trim-mismatch)', () => {
  // Names String.trim() strips but the parser keeps: each must reach its own entry in both copies,
  // and the C isspace edges must reach the trimmed name's.
  const odd = parseHostsFile('tso\u00a0 primary a\nx\uFEFF alias b\nq\u2028 primary c\n\u3000r primary d\nplain primary e').entries;
  const oddHosts: readonly BootHost[] = odd.map((e) => ({
    name: e.name, hostSpec: e.hostSpec, tls: entryTls(e), primary: e.type === 'primary',
  }));
  it.each([
    ['tso\u00a0', 0], ['x\uFEFF', 1], ['q\u2028', 2], ['\u3000r', 3], ['tso', -1], ['x', -1], ['q', -1], ['r', -1],
    [' \tplain\v\f\r\n', 4], ['\u00a0plain', -1],
  ] as const)('%j reaches entry %i in both copies', (typed, index) => {
    const got = bootMatch(oddHosts, typed);
    expect(got === undefined ? -1 : oddHosts.indexOf(got)).toBe(index);
    const want = lookupHost(odd, typed);
    expect(want === undefined ? -1 : odd.indexOf(want)).toBe(index);
  });
});

describe('bootSuggestions (item 13)', () => {
  it("is the primaries' names in file order, then the recents, without case-insensitive repeats", () => {
    const recent = [
      { host: 'MIXED', tls: false },             // repeats the primary Mixed
      { host: 'vm.example.com:2023', tls: true },
      { host: 'tso', tls: true },                // repeats the primary tso
      { host: 'VM.example.com:2023', tls: false }, // repeats the recent above
    ];
    expect(bootSuggestions(hosts, recent)).toEqual(['tso', 'VM1', 'Mixed', 'vm.example.com:2023']);
  });

  it('leaves the aliases out, and a repeated primary name appears once, first spelling', () => {
    const two: BootHost[] = [
      { name: 'tso', hostSpec: 'a', tls: false, primary: true },
      { name: 'x', hostSpec: 'b', tls: false, primary: false },
      { name: 'Tso', hostSpec: 'c', tls: true, primary: true },
    ];
    expect(bootSuggestions(two, [])).toEqual(['tso']);
  });
});

describe('bootHint (item 13)', () => {
  it("names the entry, its host field and its TLS", () => {
    expect(bootHint(hosts[1]!)).toBe('mvs → L:mvs.example.com:992 (TLS, from ibm_hosts)');
    expect(bootHint(hosts[0]!)).toBe('tso → mvs (no TLS, from ibm_hosts)');
  });
});

const init = (over: Partial<BootInit> = {}): BootInit => ({
  models: ['3279-2-E'], default: '3279-2-E', hosts, recent: [], noOther: false, ...over,
});

describe('bootUseSelect (item 14)', () => {
  it('is on only under noOther with at least one primary or recent', () => {
    expect(bootUseSelect(init())).toBe(false);
    expect(bootUseSelect(init({ noOther: true }))).toBe(true);
    expect(bootUseSelect(init({ noOther: true, hosts: [] }))).toBe(false);
    expect(bootUseSelect(init({ noOther: true, hosts: hosts.filter((h) => !h.primary) }))).toBe(false);
    expect(bootUseSelect(init({ noOther: true, hosts: [], recent: [{ host: 'h:23', tls: false }] }))).toBe(true);
    // An older main sends none of the new fields.
    expect(bootUseSelect({ models: [], default: '' })).toBe(false);
  });
});

describe('bootHostState: the hint and the TLS box (items 13, 14)', () => {
  const recent = [{ host: 'vm.example.com:2023', tls: false }];

  it("a typed entry name shows the hint and the entry's TLS, disabled, whatever the user chose", () => {
    expect(bootHostState(init(), 'TSO', true, false))
      .toEqual({ hint: 'tso → mvs (no TLS, from ibm_hosts)', tls: false, tlsDisabled: true });
    expect(bootHostState(init(), 'mvs', false, false))
      .toEqual({ hint: 'mvs → L:mvs.example.com:992 (TLS, from ibm_hosts)', tls: true, tlsDisabled: true });
  });

  it("text that matches no entry gives the box back with the user's last value", () => {
    expect(bootHostState(init(), 'tsox', true, false)).toEqual({ hint: '', tls: true, tlsDisabled: false });
    expect(bootHostState(init(), 'tsox', false, false)).toEqual({ hint: '', tls: false, tlsDisabled: false });
  });

  it("a recent in the text field leaves the box alone, as today", () => {
    expect(bootHostState(init({ recent }), 'vm.example.com:2023', true, false))
      .toEqual({ hint: '', tls: true, tlsDisabled: false });
  });

  it("in the select, a recent matching no entry shows its stored TLS, disabled", () => {
    expect(bootHostState(init({ recent, noOther: true }), 'vm.example.com:2023', true, true))
      .toEqual({ hint: '', tls: false, tlsDisabled: true });
  });

  it("in the select, an entry is its own TLS, and a recent named like an entry is the entry", () => {
    const r = [{ host: 'tso', tls: true }];
    expect(bootHostState(init({ recent: r, noOther: true }), 'tso', true, true))
      .toEqual({ hint: 'tso → mvs (no TLS, from ibm_hosts)', tls: false, tlsDisabled: true });
  });

  it("an older main's answer (no hosts, no recent) changes nothing", () => {
    expect(bootHostState({ models: [], default: '' }, 'tso', true, false))
      .toEqual({ hint: '', tls: true, tlsDisabled: false });
  });
});
