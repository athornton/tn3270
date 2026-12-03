import { describe, it, expect } from 'vitest';
import type { GeometrySetting } from '@tn3270/core';
import { DEFAULT_TLS, type TlsOptions } from '@tn3270/frontend';
import { makeConnector, userTlsAfter, type AttemptSession } from '../src/connectAttempt.js';
import { parseGuiArgs } from '../src/args.js';

/**
 * A session double recording what the connector did to it, in order. Each attempt consumes one
 * outcome: `'ok'` resolves, an `Error` rejects, and `'hang'` is the one DELIBERATE wait -- used
 * only by the in-flight test, which releases it with `release()`. Running OUT of outcomes is a
 * test bug, not a hang to wait out: it throws, so a mutant that calls `connect()` an extra time
 * (e.g. the in-flight guard removed) fails on a clean assertion instead of timing out.
 *
 * LIKE CORE, every connect that gets as far as dialling emits `connecting` first (that is where
 * `connectNow` records the target). `{ early }` is the exception: a refusal BEFORE the target is
 * recorded, as core's own geometry resolve would be, so it throws WITHOUT emitting.
 */
type Outcome = Error | 'ok' | 'hang' | { early: Error };
function fakeSession(geometry: GeometrySetting | undefined, outcomes: Outcome[]) {
  const log: string[] = [];
  const tls = { current: DEFAULT_TLS as TlsOptions };
  let pending: (() => void) | undefined;
  const onConnecting: Array<() => void> = [];
  const session: AttemptSession & { setting: GeometrySetting | undefined } = {
    setting: geometry,
    get geometrySetting() { return this.setting; },
    setGeometry(next) { log.push(`setGeometry ${next.model}`); this.setting = next; },
    on(_event, fn) { onConnecting.push(fn); },
    async connect(host, port, per) {
      log.push(
        `connect ${host}:${port} ${tls.current.kind} tn3270e=${per?.tn3270e} lus=${(per?.lus ?? []).join(',')}`,
      );
      const o = outcomes.shift();
      if (o === undefined) throw new Error('unexpected connect');
      if (typeof o === 'object' && 'early' in o) throw o.early;
      for (const fn of onConnecting) fn();
      if (o === 'hang') { await new Promise<void>((r) => { pending = r; }); return; }
      if (o !== 'ok') throw o;
    },
  };
  return { session, tls, log, release: () => pending?.() };
}

const describeAs = (err: unknown, t: { host: string; port: number; tls: boolean }) =>
  `${t.tls ? 'TLS' : 'plain'} ${t.host}:${t.port} ${(err as Error).message}`;

const geo: GeometrySetting = { model: '3278-2-E', oversize: { kind: 'none' } };

describe('makeConnector', () => {
  it('sets the TLS choice BEFORE connecting, from the args of this attempt', async () => {
    const f = fakeSession(geo, [new Error('no'), 'ok']);
    const c = makeConnector(f.session, f.tls, describeAs);
    expect(await c.attempt(parseGuiArgs(['-model', '3278-2-E', 'herc:3270']))).toEqual(
      { ok: false, error: 'TLS herc:3270 no', modelLocked: false });
    expect(await c.attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'herc:3270']))).toEqual({ ok: true });
    expect(f.log.filter((l) => l.startsWith('connect'))).toEqual([
      'connect herc:3270 tls tn3270e=true lus=',
      'connect herc:3270 plaintext tn3270e=true lus=',
    ]);
  });

  it('applies the model in geometry mode, keeping the rest of the setting', async () => {
    const f = fakeSession({ model: '3278-2-E', oversize: { kind: 'auto' } }, ['ok']);
    await makeConnector(f.session, f.tls, describeAs)
      .attempt(parseGuiArgs(['-insecure', '-model', '3279-4-E', 'vm']));
    expect(f.log[0]).toBe('setGeometry 3279-4-E');
    expect(f.session.setting).toEqual({ model: '3279-4-E', oversize: { kind: 'auto' } });
  });

  it('leaves the model alone and says so in terminal-type mode', async () => {
    const f = fakeSession(undefined, [new Error('down')]);
    const r = await makeConnector(f.session, f.tls, describeAs)
      .attempt(parseGuiArgs(['-insecure', '-model', '3279-4-E', 'vm']));
    expect(r).toEqual({ ok: false, error: 'plain vm:23 down', modelLocked: true });
    expect(f.log.some((l) => l.startsWith('setGeometry'))).toBe(false);
  });

  it('passes the LU list and the port', async () => {
    const f = fakeSession(geo, ['ok']);
    await makeConnector(f.session, f.tls, describeAs)
      .attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'LU1,LU2@vm:3270']));
    expect(f.log.at(-1)).toBe('connect vm:3270 plaintext tn3270e=true lus=LU1,LU2');
  });

  // The session is built ONCE, from the first press's args (main.ts), so its CONSTRUCTOR-level
  // `tn3270e` is frozen at that first choice. `tn3270e` is a core `ConnectOptions` override --
  // per-CONNECTION, not per-session -- so every attempt, including a later `reconnect()`, must
  // pass its OWN `tn3270e` rather than relying on the session's constructor value.
  it('passes tn3270e: false for an N: host prefix', async () => {
    const f = fakeSession(geo, ['ok']);
    await makeConnector(f.session, f.tls, describeAs)
      .attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'N:vm']));
    expect(f.log.at(-1)).toBe('connect vm:23 plaintext tn3270e=false lus=');
  });

  it('passes tn3270e: true for a plain host with no flag', async () => {
    const f = fakeSession(geo, ['ok']);
    await makeConnector(f.session, f.tls, describeAs)
      .attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'vm']));
    expect(f.log.at(-1)).toBe('connect vm:23 plaintext tn3270e=true lus=');
  });

  it('passes tn3270e: false for -tn3270e off on a plain host', async () => {
    const f = fakeSession(geo, ['ok']);
    await makeConnector(f.session, f.tls, describeAs)
      .attempt(parseGuiArgs(['-insecure', '-tn3270e', 'off', '-model', '3278-2-E', 'vm']));
    expect(f.log.at(-1)).toBe('connect vm:23 plaintext tn3270e=false lus=');
  });

  it('a later attempt\'s tn3270e does not inherit an earlier attempt\'s N: prefix', async () => {
    const f = fakeSession(geo, [new Error('no'), 'ok']);
    const c = makeConnector(f.session, f.tls, describeAs);
    expect(await c.attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'N:host1'])))
      .toEqual({ ok: false, error: 'plain host1:23 no', modelLocked: false });
    expect(await c.attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'host2'])))
      .toEqual({ ok: true });
    expect(f.log.filter((l) => l.startsWith('connect'))).toEqual([
      'connect host1:23 plaintext tn3270e=false lus=',
      'connect host2:23 plaintext tn3270e=true lus=',
    ]);
  });

  it('refuses a second attempt while one is in flight', async () => {
    const f = fakeSession(geo, ['hang']);
    const c = makeConnector(f.session, f.tls, describeAs);
    const first = c.attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'vm']));
    expect(await c.attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'vm'])))
      .toEqual({ ok: false, error: 'already connecting', modelLocked: false });
    // The refusal never touched the session: only the first attempt's connect() ran.
    expect(f.log.filter((l) => l.startsWith('connect'))).toHaveLength(1);
    f.release();
    expect(await first).toEqual({ ok: true });
  });

  it('turns a setGeometry refusal into an answer, not a throw, worded for THIS attempt\'s TLS', async () => {
    const f = fakeSession(geo, ['ok']);
    f.session.setGeometry = () => { throw new Error('auto needs an -E model'); };
    const r = await makeConnector(f.session, f.tls, describeAs)
      .attempt(parseGuiArgs(['-insecure', '-model', '3278-2', 'vm']));
    // `-insecure` makes THIS attempt's choice plaintext, while `f.tls.current` is still the
    // fake's initial TLS default (the write never ran: setGeometry threw first) -- so "plain"
    // here can only come from this attempt's own args, not from `tls.current`.
    expect(r).toEqual({ ok: false, error: 'plain vm:23 auto needs an -E model', modelLocked: false });
  });

  // THE TLS TRAP (core `session.ts`'s `reconnect()`): a new TLS choice may be written only
  // immediately before a `connect()` to the target it belongs to, after anything that can throw
  // first -- so when `setGeometry` throws, `tls.current` must be left UNCHANGED.
  it('leaves the previous TLS choice in force when setGeometry throws before the write', async () => {
    const f = fakeSession(geo, []);
    f.tls.current = { kind: 'plaintext' };
    f.session.setGeometry = () => { throw new Error('auto needs an -E model'); };
    // No -insecure: this attempt's own choice is TLS, but it must never reach tls.current.
    const r = await makeConnector(f.session, f.tls, describeAs)
      .attempt(parseGuiArgs(['-model', '3278-2-E', 'vm']));
    expect(r.ok).toBe(false);
    expect(f.tls.current).toEqual({ kind: 'plaintext' });
    expect(f.log.some((l) => l.startsWith('connect'))).toBe(false);
  });

  // THE OTHER HALF OF THE TRAP: `connect()` resolves its geometry BEFORE recording the target,
  // so a throw there leaves `reconnect()` aimed at the OLD host. The choice written for the new
  // host must be taken back, or the old host is redialled with it -- and a plaintext Hercules
  // hangs on a TLS handshake rather than refusing it.
  it('puts the previous TLS choice back when connect() refuses before recording its target', async () => {
    const f = fakeSession(geo, [{ early: new Error('oversize refused') }]);
    f.tls.current = { kind: 'plaintext' };
    const r = await makeConnector(f.session, f.tls, describeAs)
      .attempt(parseGuiArgs(['-model', '3278-2-E', 'other:992']));
    // Worded for THIS attempt's choice, which was TLS...
    expect(r).toEqual({ ok: false, error: 'TLS other:992 oversize refused', modelLocked: false });
    // ...but that choice is not left in force for the old target.
    expect(f.tls.current).toEqual({ kind: 'plaintext' });
  });

  it('judges each attempt by its own connect: an earlier attempt\'s recorded target does not count', async () => {
    // First press reaches the dial (target recorded, then refused); the second is refused early.
    // Without a per-attempt reset the first press's `connecting` would vouch for the second.
    const f = fakeSession(geo, [new Error('refused'), { early: new Error('oversize refused') }]);
    const c = makeConnector(f.session, f.tls, describeAs);
    await c.attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'herc:3270']));
    expect(f.tls.current).toEqual({ kind: 'plaintext' });
    await c.attempt(parseGuiArgs(['-model', '3278-2-E', 'other:992']));
    expect(f.tls.current).toEqual({ kind: 'plaintext' });
  });

  it('keeps the new TLS choice when connect() fails AFTER recording its target', async () => {
    // A refused socket: the target IS the new host now, so reconnect retries it with its choice.
    const f = fakeSession(geo, [new Error('refused')]);
    f.tls.current = { kind: 'plaintext' };
    const r = await makeConnector(f.session, f.tls, describeAs)
      .attempt(parseGuiArgs(['-model', '3278-2-E', 'other:992']));
    expect(r.ok).toBe(false);
    expect(f.tls.current).toEqual(DEFAULT_TLS);
  });

  it('REJECTS for args without a host -- our bug, not an answer -- and leaves no in-flight flag', async () => {
    const f = fakeSession(geo, ['ok']);
    const c = makeConnector(f.session, f.tls, describeAs);
    const { host: _dropped, ...hostless } = parseGuiArgs(['-insecure', '-model', '3278-2-E', 'vm']);
    await expect(c.attempt(hostless)).rejects.toThrow(/args without a host/);
    expect(f.log).toEqual([]);
    // The next, valid attempt is NOT refused as `already connecting`.
    expect(await c.attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'vm']))).toEqual({ ok: true });
  });
});

describe('makeConnector and the hosts-file remedy (spec item 9)', () => {
  it('passes the entry name to describe only when the attempt came from an entry', async () => {
    const seen: object[] = [];
    const f = fakeSession(geo, [new Error('a'), new Error('b')]);
    const c = makeConnector(f.session, f.tls, (_err, t) => { seen.push(t); return 'x'; });
    await c.attempt(parseGuiArgs(['-model', '3278-2-E', 'L:sec.example:992']), 'sec');
    await c.attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'vm']));
    expect(seen[0]).toEqual({ host: 'sec.example', port: 992, tls: true, entryName: 'sec' });
    expect(seen[1]).toEqual({ host: 'vm', port: 23, tls: false });
    expect(seen[1]).not.toHaveProperty('entryName');
  });
});

/**
 * THE USER'S TLS DEFAULT (review finding tls-1): what the running Connect dialog's box starts at and
 * what a File-menu host entry's non-bare name falls back to. Only an attempt the USER's TLS choice
 * decided moves it -- the box, a non-entry recent -- never an ibm_hosts entry's, whose TLS the
 * user did not choose. `tls.current` (the socket factory's, and reconnect's) still follows every
 * attempt.
 */
describe('userTlsAfter', () => {
  const plain = parseGuiArgs(['-insecure', '-model', '3278-2-E', 'vm']);
  const secure = parseGuiArgs(['-model', '3278-2-E', 'vm']);
  it('takes a non-entry attempt\'s TLS', () => {
    expect(userTlsAfter(true, plain, undefined)).toBe(false);
    expect(userTlsAfter(false, secure, undefined)).toBe(true);
  });
  it('ignores an entry attempt\'s TLS, whichever way it goes', () => {
    expect(userTlsAfter(true, plain, 'herc')).toBe(true);
    expect(userTlsAfter(false, secure, 'sec')).toBe(false);
  });
});

describe('makeConnector and the user\'s TLS default', () => {
  it('moves the default for a non-entry attempt, not for an entry\'s, while tls.current follows both', async () => {
    const f = fakeSession(geo, ['ok', 'ok', new Error('down')]);
    const userTls = { current: true };
    const c = makeConnector(f.session, f.tls, describeAs, userTls);
    await c.attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'herc']), 'herc');
    expect(f.tls.current.kind).toBe('plaintext');
    expect(userTls.current).toBe(true);
    await c.attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'vm']));
    expect(userTls.current).toBe(false);
    // A failed non-entry attempt still records the box the user pressed Connect with.
    await c.attempt(parseGuiArgs(['-model', '3278-2-E', 'vm']));
    expect(userTls.current).toBe(true);
  });
  it('leaves the default alone for an attempt refused as already connecting', async () => {
    const f = fakeSession(geo, ['hang']);
    const userTls = { current: true };
    const c = makeConnector(f.session, f.tls, describeAs, userTls);
    const first = c.attempt(parseGuiArgs(['-model', '3278-2-E', 'vm']));
    expect(await c.attempt(parseGuiArgs(['-insecure', '-model', '3278-2-E', 'vm'])))
      .toEqual({ ok: false, error: 'already connecting', modelLocked: false });
    expect(userTls.current).toBe(true);
    f.release();
    await first;
  });
});
