import { describe, it, expect } from 'vitest';
import { KNOWN_MODELS } from '@tn3270/core';
import {
  CONNECT_DEFAULT_MODEL, connectModels, dialogLists, parseConnectSeam, planStartup, submitConnect, withoutIndex,
  modelKey,
} from '../src/connectDialog.js';
import { MissingHostError, parseGuiArgs, USAGE, UsageError } from '../src/args.js';
import { dialogToArgv, parseHostsFile } from '@tn3270/frontend';
import type { RecentHost } from '../src/recentHosts.js';

/**
 * The decidable half of the startup Connect dialog (spec 2026-11-05-packaging-design.md section 2).
 * main.ts imports `electron`, which vitest cannot load, so everything here is pulled out of it and
 * main only wires windows to these answers.
 */
describe('planStartup', () => {
  const noSeams = { replay: '', shot: '', connect: '' };

  it('a host on the command line starts the session, no dialog', () => {
    const plan = planStartup(['-insecure', 'vm:3270'], noSeams);
    expect(plan.kind).toBe('session');
    expect(plan.kind === 'session' && plan.args.host).toBe('vm');
  });

  it('no arguments at all opens the dialog', () => {
    expect(planStartup([], noSeams)).toEqual({ kind: 'dialog' });
  });

  it('flags without a host open the dialog too; they reach it through dialogToArgv', () => {
    expect(planStartup(['-scheme', 'green'], noSeams)).toEqual({ kind: 'dialog' });
  });

  it('a bad flag fails as it always has, host or no host', () => {
    const plan = planStartup(['--bogus'], noSeams);
    expect(plan.kind).toBe('fail');
    expect(plan.kind === 'fail' && plan.err).toBeInstanceOf(UsageError);
    expect(plan.kind === 'fail' && plan.err).not.toBeInstanceOf(MissingHostError);
  });

  it('a TLS contradiction, checked before the host, fails rather than opening the dialog', () => {
    expect(planStartup(['-insecure', '-cafile', 'x.pem'], noSeams).kind).toBe('fail');
  });

  it('under the replay seam a missing host fails as before, never a dialog nobody can answer', () => {
    const plan = planStartup([], { ...noSeams, replay: '/tmp/trace' });
    expect(plan.kind).toBe('fail');
    expect(plan.kind === 'fail' && plan.err).toBeInstanceOf(MissingHostError);
  });

  /**
   * a87a3fd made a startup failure under the shot seam a FAST exit. A dialog nobody fills in would
   * undo that by hanging the harness -- unless the connect seam is there to fill it.
   */
  it('under the shot seam a missing host still fails fast, unless the connect seam will answer', () => {
    expect(planStartup([], { ...noSeams, shot: '/tmp/x.png' }).kind).toBe('fail');
    expect(planStartup([], { ...noSeams, shot: '/tmp/x.png', connect: '{}' })).toEqual({ kind: 'dialog' });
  });

  it('rethrows nothing: a non-usage failure is a fail plan too', () => {
    const plan = planStartup(['vm'], noSeams, () => { throw new RangeError('boom'); });
    expect(plan).toEqual({ kind: 'fail', err: new RangeError('boom') });
  });
});

describe('submitConnect', () => {
  it('a good form is the parsed args of the argv the user would have typed', () => {
    const r = submitConnect({ host: '127.0.0.1:3270', model: '3278-4-E', tls: false }, ['-scheme', 'green']);
    expect(r.ok).toBe(true);
    expect(r.ok && r.args).toMatchObject({
      host: '127.0.0.1', port: 3270, model: '3278-4-E', tls: { kind: 'plaintext' },
    });
    // The command line's own -scheme survives the trip through the form.
    expect(r.ok && r.args.scheme).toEqual(parseGuiArgs(['-scheme', 'green', 'h']).scheme);
  });

  it('an empty host is the parser s usage line, shown in the dialog', () => {
    expect(submitConnect({ host: '  ', model: '3278-2-E', tls: true }, [])).toEqual({ ok: false, error: USAGE });
  });

  it('a host the parser refuses is the parser s own words', () => {
    const r = submitConnect({ host: 'L:host', model: '3278-2-E', tls: false }, []);
    expect(r.ok === false && r.error).toMatch(/-insecure disables TLS/);
  });

  it('a bad port is the parser s own words', () => {
    const r = submitConnect({ host: 'vm:99999', model: '3278-2-E', tls: true }, []);
    expect(r.ok).toBe(false);
  });

  /**
   * The form arrives over IPC, so its SHAPE is checked before any field is read: a renderer bug
   * that sent `tls: "false"` would otherwise be truthy and quietly dial TLS.
   */
  it.each([
    [undefined],
    [null],
    ['vm'],
    [{ host: 'vm', model: '3278-2-E' }],
    [{ host: 'vm', model: '3278-2-E', tls: 'false' }],
    [{ host: 7, model: '3278-2-E', tls: true }],
    [{ host: 'vm', model: 2, tls: true }],
  ])('refuses a malformed form %j without throwing', (form) => {
    const r = submitConnect(form, []);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toMatch(/malformed/);
  });

  it('refuses a model the dialog never offered, rather than failing later in the window', () => {
    const r = submitConnect({ host: 'vm', model: '3279-9', tls: true }, []);
    expect(r.ok === false && r.error).toMatch(/unknown model "3279-9"/);
  });

  it('rethrows a failure that is not a usage error: that is a bug, not a typo', () => {
    expect(() => submitConnect({ host: 'vm', model: '3278-2-E', tls: true }, [], [],
      () => { throw new RangeError('boom'); })).toThrow(RangeError);
  });

  it('records the host as typed, trimmed, with the box s TLS, when no file is given', () => {
    const r = submitConnect({ host: ' vm:3270 ', model: '3278-2-E', tls: false }, []);
    expect(r.ok && r.recent).toEqual({ host: 'vm:3270', tls: false });
    expect(r.ok && 'entry' in r).toBe(false);
  });
});

describe('connectModels', () => {
  it('is every known model, in the table s order', () => {
    expect(connectModels().models).toEqual(Object.keys(KNOWN_MODELS));
  });

  it('defaults to 3279-2-E (x3270 color model 2), which is one of them, listed first', () => {
    expect(CONNECT_DEFAULT_MODEL).toBe('3279-2-E');
    expect(connectModels()).toMatchObject({ default: '3279-2-E' });
    expect(connectModels().models).toContain(CONNECT_DEFAULT_MODEL);
    expect(connectModels().models[0]).toBe('3279-2');
  });
});

describe('parseConnectSeam', () => {
  it('empty means absent', () => {
    expect(parseConnectSeam('')).toBeUndefined();
  });

  it('reads the three fields', () => {
    expect(parseConnectSeam('{"host":"127.0.0.1:3270","model":"3278-2-E","tls":false}'))
      .toEqual([{ host: '127.0.0.1:3270', model: '3278-2-E', tls: false }]);
  });

  it('keeps an empty host, which is a scenario: the usage error in the dialog', () => {
    expect(parseConnectSeam('{"host":"","model":"3278-2-E","tls":true}'))
      .toEqual([{ host: '', model: '3278-2-E', tls: true }]);
  });

  it('reads a LIST of forms, one per Connect press', () => {
    expect(parseConnectSeam('[{"host":"a","model":"3278-2-E","tls":true},{"host":"a","model":"3278-2-E","tls":false}]'))
      .toEqual([{ host: 'a', model: '3278-2-E', tls: true }, { host: 'a', model: '3278-2-E', tls: false }]);
  });

  it('a single form is a list of one', () => {
    expect(parseConnectSeam('{"host":"a","model":"3278-2-E","tls":true}'))
      .toEqual([{ host: 'a', model: '3278-2-E', tls: true }]);
  });

  it('keeps only the three fields', () => {
    expect(parseConnectSeam('[{"host":"a","model":"3278-2-E","tls":true,"extra":1}]'))
      .toEqual([{ host: 'a', model: '3278-2-E', tls: true }]);
  });

  it('keeps "tls": "as-shown", which presses Connect with the box as the dialog set it (finding tls-1)', () => {
    expect(parseConnectSeam('{"host":"a","model":"3278-2-E","tls":"as-shown"}'))
      .toEqual([{ host: 'a', model: '3278-2-E', tls: 'as-shown' }]);
  });

  it.each([
    ['not json'],
    ['[]'],
    ['{"host":"h","model":"3278-2-E","tls":"as shown"}'],
    ['{"host":"h","model":"3278-2-E"}'],
    ['{"host":"h","model":"3278-2-E","tls":"no"}'],
    ['[{"host":"a"}]'],
    ['[{"host":"a","model":"3278-2-E","tls":true},"x"]'],
  ])('refuses %s by name rather than driving a half-filled form', (raw) => {
    expect(() => parseConnectSeam(raw)).toThrow(/TN3270_GUI_CONNECT/);
  });
});

describe('withoutIndex and the host spec (15b C)', () => {
  it('parseGuiArgs keeps the host as typed', () => {
    const a = parseGuiArgs(['-model', '3279-2-E', 'N:LU1@vm.example:3270']);
    expect(a.hostSpec).toBe('N:LU1@vm.example:3270');
    expect(a.host).toBe('vm.example');
  });

  it('withoutIndex removes the host by POSITION, even with an equal flag value after it', () => {
    const argv = ['vm', '-devname', 'vm'];
    const a = parseGuiArgs(argv);
    expect(a.hostIndex).toBe(0);
    expect(withoutIndex(argv, a.hostIndex)).toEqual(['-devname', 'vm']);
    expect(withoutIndex(['-model', '3279-2-E', 'vm:3270', '-mono'], 2)).toEqual(['-model', '3279-2-E', '-mono']);
  });

  it('withoutIndex leaves the argv alone without an index, and does not alias it', () => {
    const argv = ['-mono'];
    const out = withoutIndex(argv, undefined);
    expect(out).toEqual(['-mono']);
    expect(out).not.toBe(argv);
  });

  it('lets a mid-run Connect parse against a command line that had a host', () => {
    const argv = ['-insecure', 'vm:3270'];
    const at = parseGuiArgs(argv).hostIndex;
    expect(() => parseGuiArgs(dialogToArgv({ host: 'tk5:3271', model: '3279-2-E', tls: false }, argv)))
      .toThrow(/more than one host/);
    const r = submitConnect({ host: 'tk5:3271', model: '3279-2-E', tls: false }, withoutIndex(argv, at));
    expect(r.ok && r.args.host).toBe('tk5');
    expect(r.ok && r.args.port).toBe(3271);
  });
});

describe('modelKey and the seam\'s cancelAfterMs (15b C)', () => {
  it('modelKey is the KNOWN_MODELS key core resolves to', () => {
    expect(modelKey('3279-2-E')).toBe('3279-2-E');
    expect(modelKey('ibm-3278-5-e')).toBe('3278-5-E');
    expect(Object.keys(KNOWN_MODELS)).toContain(modelKey(undefined));
    expect(modelKey('9999-1')).toBeUndefined();
  });

  it('parseConnectSeam keeps cancelAfterMs and refuses a bad one', () => {
    expect(parseConnectSeam('{"host":"h","model":"3279-2-E","tls":false,"cancelAfterMs":500}'))
      .toEqual([{ host: 'h', model: '3279-2-E', tls: false, cancelAfterMs: 500 }]);
    expect(parseConnectSeam('{"host":"h","model":"3279-2-E","tls":false}'))
      .toEqual([{ host: 'h', model: '3279-2-E', tls: false }]);
    expect(() => parseConnectSeam('{"host":"h","model":"3279-2-E","tls":false,"cancelAfterMs":"soon"}'))
      .toThrow(/cancelAfterMs/);
    expect(() => parseConnectSeam('{"host":"h","model":"3279-2-E","tls":false,"cancelAfterMs":-1}'))
      .toThrow(/TN3270_GUI_CONNECT/);
  });
});

/**
 * ibm_hosts in the dialog (spec 2026-12-02-host-list-design.md, items 2, 6, 8, 12): one lookup
 * per submit through `resolveFormArgv`, the entry's TLS over the box's, the recent recording the
 * TLS the attempt used, and an entry's parse failure prefixed by its name.
 */
const HOSTS = parseHostsFile([
  'tso primary mvs.example:3270',
  'sec primary L:sec.example:992',
  'vm>cms primary vm.example',
  'chain primary mvs',
  'mvs alias L:x.example:992',
  'bad primary A:x.example',
].join('\n')).entries;
const form = (host: string, tls: boolean) => ({ host, model: '3278-2-E', tls });

describe('submitConnect with ibm_hosts entries', () => {
  it('looks a bare name up case-insensitively after trimming; a plaintext entry overrides a ticked box (items 6, 8)', () => {
    const r = submitConnect(form('  TSO ', true), [], HOSTS);
    expect(r.ok && r.args).toMatchObject({ host: 'mvs.example', port: 3270, tls: { kind: 'plaintext' } });
    expect(r.ok && r.entry?.name).toBe('tso');
  });

  it('records the typed name with the entry s TLS, never the box s (item 12)', () => {
    expect(submitConnect(form('  TSO ', true), [], HOSTS)).toMatchObject({ ok: true, recent: { host: 'TSO', tls: false } });
    expect(submitConnect(form('sec', false), [], HOSTS)).toMatchObject({ ok: true, recent: { host: 'sec', tls: true } });
  });

  it('dials an L: entry with TLS even with the box unticked (item 8)', () => {
    const r = submitConnect(form('sec', false), [], HOSTS);
    expect(r.ok && r.args).toMatchObject({ host: 'sec.example', port: 992, tls: { kind: 'tls' } });
  });

  it('drops -cafile, -verifycert and -noverifycert for a plaintext entry (item 8)', () => {
    for (const flags of [['-cafile', '/ca.pem'], ['-verifycert'], ['-noverifycert']]) {
      const r = submitConnect(form('tso', true), flags, HOSTS);
      expect(r.ok && r.args.tls).toEqual({ kind: 'plaintext' });
    }
    // The control: the same flags with a host matching no entry and the box unticked are still
    // the parser's contradiction, as today.
    expect(submitConnect(form('mvs.example:3270', false), ['-cafile', '/ca.pem'], HOSTS).ok).toBe(false);
  });

  it('keeps a saved -cafile for an L: entry, so it still verifies (item 8)', () => {
    const r = submitConnect(form('sec', false), ['-cafile', '/ca.pem'], HOSTS);
    expect(r.ok && r.args.tls).toEqual({ kind: 'tls', verify: true, caFile: '/ca.pem' });
  });

  it('never applies the command line s -insecure to an entry, even with the box unticked (item 8)', () => {
    // Box unticked: without the lookup this is host `sec`, plaintext, so the assertion fails.
    const r = submitConnect(form('sec', false), ['-insecure'], HOSTS);
    expect(r.ok && r.args).toMatchObject({ host: 'sec.example', port: 992, tls: { kind: 'tls' } });
  });

  it('looks up once and never chains: chain -> mvs is the host mvs, not the entry mvs (item 6)', () => {
    const r = submitConnect(form('chain', true), [], HOSTS);
    expect(r.ok && r.args).toMatchObject({ host: 'mvs', port: 23, tls: { kind: 'plaintext' } });
    expect(r.ok && r.entry?.name).toBe('chain');
  });

  it('does not look up a name that is not bare (item 6)', () => {
    const r = submitConnect(form('tso:23', false), [], HOSTS);
    expect(r.ok && r.args).toMatchObject({ host: 'tso', port: 23, tls: { kind: 'plaintext' } });
    expect(r.ok && 'entry' in r).toBe(false);
  });

  it('passes a bare name with no match through unchanged, with the box s TLS', () => {
    const r = submitConnect(form('other', false), [], HOSTS);
    expect(r.ok && r.args).toMatchObject({ host: 'other', tls: { kind: 'plaintext' } });
    expect(r.ok && r.recent).toEqual({ host: 'other', tls: false });
    expect(r.ok && 'entry' in r).toBe(false);
  });

  it('records a recent a later pick resolves to the same entry: trimmed by C isspace, not String.trim()', () => {
    const odd = parseHostsFile('tso primary plain.example\ntso\u00a0 primary L:sec.example:992').entries;
    const r = submitConnect(form(' tso\u00a0\t', false), [], odd);
    expect(r.ok && r.args).toMatchObject({ host: 'sec.example', port: 992 });
    expect(r.ok && r.recent).toEqual({ host: 'tso\u00a0', tls: true });
  });

  it('fails a refused prefix in an entry with today s error, prefixed by the entry s name (item 2)', () => {
    const r = submitConnect(form('bad', true), [], HOSTS);
    expect(r.ok === false && r.error).toMatch(/^bad: the A: host prefix /);
  });
});

describe('dialogLists (items 13, 14)', () => {
  const recent: RecentHost[] = [{ host: 'old:3270', tls: false, time: 1 }];

  it('lists every entry in file order with its TLS and whether it is a primary, and the recents without times', () => {
    expect(dialogLists(HOSTS, recent, false)).toEqual({
      hosts: [
        { name: 'tso', hostSpec: 'mvs.example:3270', tls: false, primary: true },
        { name: 'sec', hostSpec: 'L:sec.example:992', tls: true, primary: true },
        { name: 'cms', hostSpec: 'vm.example', tls: false, primary: true },
        { name: 'chain', hostSpec: 'mvs', tls: false, primary: true },
        { name: 'mvs', hostSpec: 'L:x.example:992', tls: true, primary: false },
        { name: 'bad', hostSpec: 'A:x.example', tls: false, primary: true },
      ],
      recent: [{ host: 'old:3270', tls: false }],
      noOther: false,
    });
  });

  it('turns noOther on only with at least one primary or recent; aliases alone do not count', () => {
    const aliasOnly = parseHostsFile('mvs alias L:x.example:992').entries;
    expect(dialogLists(HOSTS, [], true).noOther).toBe(true);
    expect(dialogLists([], recent, true).noOther).toBe(true);
    expect(dialogLists(aliasOnly, [], true).noOther).toBe(false);
    expect(dialogLists([], [], true).noOther).toBe(false);
    expect(dialogLists(HOSTS, recent, false).noOther).toBe(false);
  });

  it('leaves out an entry no lookup reaches, and does not count it for noOther (finding tls-2)', () => {
    const odd = parseHostsFile('lu@mvs primary L:mvs.example:992\ntso\u00a0 primary L:n.example:992\nq\f alias k').entries;
    expect(dialogLists(odd, [], false).hosts.map((h) => h.name)).toEqual(['tso\u00a0']);
    expect(dialogLists(odd.slice(0, 1), [], true)).toEqual({ hosts: [], recent: [], noOther: false });
  });
});
