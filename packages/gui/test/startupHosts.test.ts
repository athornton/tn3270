import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseHostsFile, type HostEntry } from '@tn3270/frontend';
import { planStartup, withoutIndex } from '../src/connectDialog.js';
import { UsageError } from '../src/args.js';
import { commandLineTls, loginNotice, resolveStartup } from '../src/startupHosts.js';

/**
 * The positional host through ibm_hosts (spec 2026-12-02 items 6-8, "Resolution"), and the login
 * notice (item 15). main.ts wires these; the Xvfb harness (Task 11) is the witness that it does.
 */
const FILE = [
  'tso primary mvs.example.com:3270',             // 1: plaintext
  'secure primary L:tso.example.com:992',         // 2: TLS
  'chain primary mvs',                            // 3: reaches the HOST mvs, never the entry
  'mvs alias L:other.example.com:992',            // 4
  'refused primary A:host.example.com',           // 5: listed, fails when used (item 2)
  'vm primary vm.example.com String("logon")',    // 6: a login string
].join('\n');
const entries = parseHostsFile(FILE).entries;
const noSeams = { replay: '', shot: '', connect: '' };
const resolved = (argv: string[]) => resolveStartup(planStartup(argv, noSeams), argv, entries);

describe('resolveStartup: no match goes through unchanged (item 6)', () => {
  it('returns the very plan for an unknown bare name', () => {
    const argv = ['-insecure', 'elsewhere'];
    const plan = planStartup(argv, noSeams);
    expect(resolveStartup(plan, argv, entries)).toBe(plan);
  });
  it('returns the very plan for a name that is not bare, even when its host part is an entry', () => {
    const argv = ['-insecure', 'tso:23'];
    const plan = planStartup(argv, noSeams);
    expect(resolveStartup(plan, argv, entries)).toBe(plan);
  });
  it('passes the dialog and fail plans through', () => {
    const dialog = planStartup([], noSeams);
    expect(resolveStartup(dialog, [], entries)).toBe(dialog);
    const fail = planStartup(['--bogus'], noSeams);
    expect(resolveStartup(fail, ['--bogus'], entries)).toBe(fail);
  });
  it('a typed -insecure with a saved -cafile fails in the FIRST parse, before any lookup (as today)', () => {
    // The entry would drop -cafile (item 8), but the first parse refuses the pair before the file
    // is consulted ("Resolution": a usage error in the first parse is reported first).
    const argv = ['-cafile', '/ca.pem', '-insecure', 'tso'];
    const plan = planStartup(argv, noSeams);
    expect(plan.kind).toBe('fail');
    expect(resolveStartup(plan, argv, entries)).toBe(plan);
  });
});

describe('resolveStartup: a match (items 6-8)', () => {
  it('a plaintext entry connects plaintext with no -insecure typed, to its hostSpec', () => {
    const r = resolved(['tso']);
    expect(r.kind).toBe('session');
    if (r.kind !== 'session') return;
    expect(r.entry?.name).toBe('tso');
    expect(r.args.host).toBe('mvs.example.com');
    expect(r.args.port).toBe(3270);
    expect(r.args.tls).toEqual({ kind: 'plaintext' });
  });
  it('matches case-insensitively and keeps the host AS TYPED for the recent list (item 12)', () => {
    const r = resolved(['TSO']);
    expect(r.kind === 'session' && r.entry?.name).toBe('tso');
    expect(r.kind === 'session' && r.args.hostSpec).toBe('TSO');
  });
  it('a plaintext entry drops a saved -cafile, and hostIndex still names the TYPED argv\'s host', () => {
    const argv = ['-cafile', '/ca.pem', 'tso'];   // the preferences file's tokens come first
    const r = resolved(argv);
    expect(r.kind).toBe('session');
    if (r.kind !== 'session') return;
    expect(r.args.tls).toEqual({ kind: 'plaintext' });
    expect(r.args.hostIndex).toBe(2);
    expect(withoutIndex(argv, r.args.hostIndex)).toEqual(['-cafile', '/ca.pem']);
  });
  it('an L: entry keeps a saved -cafile, so it still verifies', () => {
    const r = resolved(['-cafile', '/ca.pem', 'secure']);
    expect(r.kind).toBe('session');
    if (r.kind !== 'session') return;
    expect(r.args.host).toBe('tso.example.com');
    expect(r.args.port).toBe(992);
    expect(r.args.tls).toEqual({ kind: 'tls', verify: true, caFile: '/ca.pem' });
  });
  it('is looked up once: chain -> the host mvs, plaintext, never the entry mvs', () => {
    const r = resolved(['chain']);
    expect(r.kind === 'session' && r.args.host).toBe('mvs');
    expect(r.kind === 'session' && r.args.port).toBe(23);
    expect(r.kind === 'session' && r.args.tls).toEqual({ kind: 'plaintext' });
  });
});

describe('resolveStartup: a match that cannot be used fails, named for the entry (items 2, 8)', () => {
  it('an L: entry under the command line\'s -insecure is refused by the existing check', () => {
    const r = resolved(['-insecure', 'secure']);
    expect(r.kind).toBe('fail');
    if (r.kind !== 'fail') return;
    expect(r.err).toBeInstanceOf(UsageError);
    expect((r.err as Error).message).toBe(
      'secure: L:tso.example.com:992 asks for TLS with the L: prefix, but -insecure disables TLS');
  });
  it('a refused prefix fails when used, prefixed by the entry\'s name', () => {
    const r = resolved(['refused']);
    expect(r.kind === 'fail' && (r.err as Error).message).toMatch(/^refused: the A: host prefix /);
  });
  it('an error that is not a usage error is passed through as it is', () => {
    const boom = new Error('boom');
    const plan = planStartup(['tso'], noSeams);
    const r = resolveStartup(plan, ['tso'], entries, () => { throw boom; });
    expect(r).toEqual({ kind: 'fail', err: boom });
    expect(r.kind === 'fail' && r.err).toBe(boom);
  });
});

describe('loginNotice (item 15)', () => {
  const vm = entries.find((e) => e.name === 'vm') as HostEntry;
  const tso = entries.find((e) => e.name === 'tso') as HostEntry;
  it('says nothing for no entry, or an entry without a login string', () => {
    const seen = new Set<string>();
    expect(loginNotice(undefined, seen)).toBeUndefined();
    expect(loginNotice(tso, seen)).toBeUndefined();
    expect(seen.size).toBe(0);
  });
  it('says it once per entry per launch', () => {
    const seen = new Set<string>();
    expect(loginNotice(vm, seen)).toBe('ibm_hosts: login actions for vm not run (not supported yet)');
    expect(loginNotice(vm, seen)).toBeUndefined();
    expect(loginNotice(vm, new Set())).toBe('ibm_hosts: login actions for vm not run (not supported yet)');
  });
});

describe('main.ts wiring: a SOURCE SCAN that pins order and the call shapes; the harness (Task 11) witnesses behaviour', () => {
  const main = readFileSync(fileURLToPath(new URL('../src/main.ts', import.meta.url)), 'utf8');
  const at = (s: string): number => {
    const i = main.indexOf(s);
    expect(i, s).toBeGreaterThan(-1);
    return i;
  };
  it('reports a usage error before reading, prints the seam line once, before the split (item 17)', () => {
    expect(main.match(/hostsSeamLine\(/g) ?? []).toHaveLength(1);
    const failCheck = at("if (plan.kind === 'fail') {");
    const load = at('hosts = loadHostsFile(');
    const seam = at('hostsSeamLine(hosts)');
    const resolve = at('resolveStartup(plan, argv, hosts.entries)');
    const dialog = at('await openConnectDialog(win, fail, argv);');
    expect([failCheck < load, load < seam, seam < resolve, resolve < dialog]).toEqual([true, true, true, true]);
  });
  it('starts the session from the RESOLVED plan with the hostsfile remedy, and threads the entry (items 9, 15)', () => {
    expect(main).not.toContain('startSession(win, fail, plan.args');
    at("startSession(win, fail, resolved.args, resolved.entry !== undefined ? 'hostsfile' : 'flag'");
    const connect = at('await session.connect(args.host!');
    const notice = at('noticeLogin(launch.entry, fail)');
    expect(notice).toBeGreaterThan(connect);
    at('entryName: launch.entry.name');
    at('describeTlsError(code, target.host, target.port, target.remedy, target.entryName)');
  });
});

/**
 * THE USER'S TLS DEFAULT AT LAUNCH (review finding tls-1): the command line's own `-insecure`, read
 * from the plan BEFORE entry resolution, so a plaintext positional entry does not make the running
 * Connect dialog's box start unticked.
 */
describe('commandLineTls', () => {
  it('is the typed command line\'s TLS, not a plaintext entry\'s', () => {
    const plan = planStartup(['tso'], noSeams);
    const r = resolveStartup(plan, ['tso'], entries);
    expect(r.kind === 'session' && r.args.tls).toEqual({ kind: 'plaintext' });
    expect(commandLineTls(plan)).toBe(true);
  });
  it('is off for a typed -insecure, entry or not', () => {
    expect(commandLineTls(planStartup(['-insecure', 'vm.example.com'], noSeams))).toBe(false);
    expect(commandLineTls(planStartup(['-insecure', 'tso'], noSeams))).toBe(false);
  });
  it('is the startup dialog\'s own default, on, for a launch with no host', () => {
    const plan = planStartup(['-insecure'], noSeams);
    expect(plan.kind).toBe('dialog');
    expect(commandLineTls(plan)).toBe(true);
  });
});
