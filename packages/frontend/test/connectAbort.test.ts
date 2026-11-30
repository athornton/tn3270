import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { ConnectCancelledError } from '@tn3270/core';

/**
 * `tcpConnect`'s abort signal (15b C, spec 2026-11-30-connect-from-running-window): the GUI's
 * File -> Disconnect and the Connect dialog's Cancel end an attempt in flight through it. Sockets
 * are fakes that connect only when told to, as in plainConnectTimeout.test.ts and for its reason.
 */
class FakeSocket extends EventEmitter {
  destroyed = false;
  private idle: ReturnType<typeof setTimeout> | undefined;
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.setTimeout(0);
    this.emit('close');
  }
  write(): boolean { return true; }
  setTimeout(ms: number): this {
    if (this.idle !== undefined) clearTimeout(this.idle);
    this.idle = ms > 0 ? setTimeout(() => this.emit('timeout'), ms) : undefined;
    return this;
  }
}

let sockets: FakeSocket[] = [];
const make = (): FakeSocket => { const s = new FakeSocket(); sockets.push(s); return s; };
vi.mock('node:net', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:net')>();
  return { ...real, createConnection: vi.fn(() => make()) };
});
vi.mock('node:tls', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:tls')>();
  return { ...real, connect: vi.fn(() => make()) };
});

const { tcpConnect } = await import('../src/tls.js');

beforeEach(() => { sockets = []; vi.useRealTimers(); });

const PLAIN = { kind: 'plaintext' } as const;
const TLS = { kind: 'tls', verify: true } as const;

describe.each([['plaintext', PLAIN], ['tls', TLS]] as const)('tcpConnect abort, %s', (_name, opts) => {
  it('an already-aborted signal rejects without making a socket', async () => {
    await expect(tcpConnect('herc', 3270, opts, undefined, undefined, AbortSignal.abort()))
      .rejects.toBeInstanceOf(ConnectCancelledError);
    expect(sockets).toHaveLength(0);
  });

  it('an abort before the TCP connect destroys the socket and rejects at once', async () => {
    const ac = new AbortController();
    const p = tcpConnect('herc', 3270, opts, undefined, undefined, ac.signal);
    ac.abort();
    await expect(p).rejects.toBeInstanceOf(ConnectCancelledError);
    expect(sockets[0]!.destroyed).toBe(true);
  });

  it('the deadline is cleared by the abort: no late timeout fires', async () => {
    vi.useFakeTimers();
    const ac = new AbortController();
    const p = tcpConnect('herc', 3270, opts, 10_000, 30_000, ac.signal).then(() => 'resolved', (e: unknown) => e);
    ac.abort();
    const err = await p;
    expect(err).toBeInstanceOf(ConnectCancelledError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an abort after the connect has resolved leaves the session its socket', async () => {
    const ac = new AbortController();
    const p = tcpConnect('herc', 3270, opts, undefined, undefined, ac.signal);
    sockets[0]!.emit('connect');
    if (opts.kind === 'tls') sockets[0]!.emit('secureConnect');
    const conn = await p;
    ac.abort();
    expect(sockets[0]!.destroyed).toBe(false);
    conn.close();
    expect(sockets[0]!.destroyed).toBe(true);
  });
});

describe('tcpConnect abort during the TLS handshake', () => {
  it('after TCP is up and before secureConnect, destroys the socket and rejects as cancelled', async () => {
    vi.useFakeTimers();
    const ac = new AbortController();
    const p = tcpConnect('herc', 3270, TLS, 10_000, 30_000, ac.signal).then(() => 'resolved', (e: unknown) => e);
    sockets[0]!.emit('connect');
    await vi.advanceTimersByTimeAsync(5_000);
    ac.abort();
    expect(await p).toBeInstanceOf(ConnectCancelledError);
    expect(sockets[0]!.destroyed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
