import { describe, it, expect, vi } from 'vitest';
import {
  Session, TYPEAHEAD_DRAIN_MS, type Connection, type SessionOptions,
} from '../src/session.js';
import {
  TelnetCmd as T, TelnetOpt as O, TelnetSubopt as S, SnaCmd, Order, AID, FA,
} from '../src/constants.js';
import { KeyboardState } from '../src/oia.js';

/**
 * `Session.cut`: the core blanking half of x3270's Cut (x3270/select.c:1044-1104).
 *
 * Copied from `lightpen.test.ts`'s `FakeConnection`/`newSession`, per the repo's convention of
 * not exporting test helpers.
 */
class FakeConnection implements Connection {
  sent: number[] = [];
  closed = false;
  onData: ((b: Uint8Array) => void) | undefined;
  onClose: (() => void) | undefined;
  onError: ((e: Error) => void) | undefined;

  write(b: Uint8Array): void { this.sent.push(...b); }
  close(): void { this.closed = true; this.onClose?.(); }

  /** Test helper: pretend the host sent these bytes. */
  host(...bytes: number[]): void { this.onData?.(Uint8Array.from(bytes)); }

  /** Negotiate into 3270 mode the way a real host does. */
  negotiate(): void {
    this.host(T.IAC, T.DO, O.TERMINAL_TYPE);
    this.host(T.IAC, T.SB, O.TERMINAL_TYPE, S.SEND, T.IAC, T.SE);
    this.host(T.IAC, T.DO, O.EOR, T.IAC, T.WILL, O.EOR);
    this.host(T.IAC, T.DO, O.BINARY, T.IAC, T.WILL, O.BINARY);
    this.sent = [];
  }
}

function newSession(opts: Partial<SessionOptions> = {}) {
  const conn = new FakeConnection();
  const session = new Session({ connect: () => conn, ...opts });
  return { session, conn };
}

const PROT = FA.PROTECT;
const UNPROT = 0x00;

/**
 * Row 0 of a 24x80 screen: SF protected at 0, "NOW" at 1-3, SF unprotected at 4, "ABCDEF" at
 * 5-10, SF protected at 11. cp037 bytes, hard-coded: N=0xd5 O=0xd6 W=0xe6, A..F = 0xc1..0xc6.
 */
async function cutScreen() {
  const { session, conn } = newSession();
  await session.connect('localhost', 3270);
  conn.negotiate();
  conn.host(
    SnaCmd.EW, 0xc3,
    Order.SF, PROT, 0xd5, 0xd6, 0xe6,
    Order.SF, UNPROT, 0xc1, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6,
    Order.SF, PROT,
    T.IAC, T.EOR,
  );
  conn.sent = [];
  const alarms: number[] = [];
  session.on('alarm', () => { alarms.push(1); });
  return { session, conn, alarms };
}

describe('Session.cut', () => {
  it('blanks the unprotected cells in the rectangle and sets their MDT', async () => {
    const { session } = await cutScreen();
    const r = session.cut({ top: 0, left: 1, bottom: 0, right: 10 });
    expect(r).toEqual({ kind: 'cut', blanked: 6 });
    for (let a = 5; a <= 10; a++) expect(session.screen.cellAt(a).ebcdic).toBe(0x40);
    expect(session.screen.fieldAt(5)!.modified).toBe(true);
  });

  it('leaves protected cells and field attributes alone', async () => {
    const { session } = await cutScreen();
    session.cut({ top: 0, left: 0, bottom: 0, right: 11 });
    expect([1, 2, 3].map((a) => session.screen.cellAt(a).ebcdic)).toEqual([0xd5, 0xd6, 0xe6]);
    expect(session.screen.isFieldAttribute(0)).toBe(true);
    expect(session.screen.isFieldAttribute(4)).toBe(true);
    expect(session.screen.isFieldAttribute(11)).toBe(true);
    expect(session.screen.fieldAt(1)!.modified).toBe(false);
  });

  it('sets MDT even when every cut cell was already blank, as x3270 does', async () => {
    const { session } = await cutScreen();
    session.cut({ top: 0, left: 5, bottom: 0, right: 10 });
    session.screen.clearMDT(4);
    const r = session.cut({ top: 0, left: 5, bottom: 0, right: 10 });
    expect(r).toEqual({ kind: 'cut', blanked: 6 });
    expect(session.screen.fieldAt(5)!.modified).toBe(true);
  });

  it('does not move the cursor', async () => {
    const { session } = await cutScreen();
    const cursor = session.screen.cursor;
    session.cut({ top: 0, left: 1, bottom: 0, right: 10 });
    expect(session.screen.cursor).toBe(cursor);
  });

  it('clips a rectangle that runs off the screen', async () => {
    const { session } = await cutScreen();
    const r = session.cut({ top: 0, left: 5, bottom: 99, right: 999 });
    expect(r.kind).toBe('cut');
  });

  it('refuses while the keyboard is inhibited, changes nothing and sounds the alarm', async () => {
    const { session, alarms } = await cutScreen();
    session.oia.inhibit(KeyboardState.SystemWait);
    expect(session.cut({ top: 0, left: 5, bottom: 0, right: 10 }))
      .toEqual({ kind: 'refused', reason: 'keyboard locked' });
    expect(session.screen.cellAt(5).ebcdic).toBe(0xc1);
    expect(alarms).toEqual([1]);
  });

  it('refuses during a file transfer', async () => {
    const { session, alarms } = await cutScreen();
    session.transferring = true;
    expect(session.cut({ top: 0, left: 5, bottom: 0, right: 10 }))
      .toEqual({ kind: 'refused', reason: 'keyboard locked' });
    expect(session.screen.cellAt(5).ebcdic).toBe(0xc1);
    expect(alarms).toEqual([1]);
  });

  it('refuses with pending type-ahead', async () => {
    vi.useFakeTimers();
    try {
      const { session, conn, alarms } = await cutScreen();
      session.keyboard.moveCursor(5);
      session.sendAID(AID.ENTER); // locks the keyboard
      expect(session.run({ kind: 'cursorSelect' })).toBe('queued'); // parks a typeahead entry
      conn.host(SnaCmd.W, 0x02, T.IAC, T.EOR); // WCC keyboard-restore
      expect(session.oia.isInhibited()).toBe(false); // unlocked, but the queue still waits to drain

      expect(session.cut({ top: 0, left: 5, bottom: 0, right: 10 }))
        .toEqual({ kind: 'refused', reason: 'keyboard locked' });
      expect(session.screen.cellAt(5).ebcdic).toBe(0xc1);
      // Only cut's own alarm: the queued cursorSelect has not run yet, so it has sounded none.
      expect(alarms).toEqual([1]);
    } finally {
      vi.advanceTimersByTime(TYPEAHEAD_DRAIN_MS);
      vi.useRealTimers();
    }
  });

  it('refuses when not connected, without the alarm', () => {
    const { session } = newSession();
    const alarms: number[] = [];
    session.on('alarm', () => { alarms.push(1); });
    expect(session.cut({ top: 0, left: 0, bottom: 0, right: 0 }))
      .toEqual({ kind: 'refused', reason: 'not connected' });
    expect(alarms).toEqual([]);
  });

  it('blanks every selected cell of an unformatted screen', async () => {
    const { session, conn } = newSession();
    await session.connect('localhost', 3270);
    conn.negotiate();
    conn.host(SnaCmd.EW, 0xc3, 0xc1, 0xc2, T.IAC, T.EOR);
    conn.sent = [];
    expect(session.screen.isFormatted()).toBe(false);
    const r = session.cut({ top: 0, left: 0, bottom: 0, right: 1 });
    expect(r).toEqual({ kind: 'cut', blanked: 2 });
    expect(session.screen.cellAt(0).ebcdic).toBe(0x40);
    expect(session.screen.cellAt(1).ebcdic).toBe(0x40);
  });
});
